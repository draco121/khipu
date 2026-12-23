//! Vigill Cloud zero-knowledge HTTPS delta sync & CLI device login client.
//!
//! Authenticates via Vigill Cloud browser device pairing (`vigill login`) and syncs strictly
//! client-side `XChaCha20-Poly1305` encrypted bundles over HTTPS (`/api/v1/sync/*`) so plaintext
//! never leaves the developer's machine.

use crate::anchor::{detect_repo_context, verify_anchors};
use crate::daemon::{DaemonPlatform, daemon_status};
use crate::error::{Result, VigillError};
use crate::ledger::{LedgerEvent, MemoryLedger};
use crate::model::DriftStatus;
use crate::sync::{EncryptedBundle, RemoteSyncReport, decrypt_events, encrypt_events};
use crate::tap::detect_registered_harnesses;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::collections::BTreeSet;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

const DEFAULT_HTTP_TIMEOUT: Duration = Duration::from_secs(15);
const BACKGROUND_PUSH_TIMEOUT: Duration = Duration::from_secs(5);
static PUSH_IN_FLIGHT: AtomicBool = AtomicBool::new(false);

struct PushFlightGuard;

impl Drop for PushFlightGuard {
    fn drop(&mut self) {
        PUSH_IN_FLIGHT.store(false, Ordering::Release);
    }
}

fn build_ureq_agent(timeout: Duration) -> ureq::Agent {
    ureq::AgentBuilder::new()
        .timeout_connect(timeout)
        .timeout(timeout)
        .build()
}

const CLOUD_AUTH_FILE: &str = "cloud_auth.json";

/// Persisted Vigill Cloud session stored with `0600` permissions under `<store_dir>/cloud_auth.json`.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CloudAuthSession {
    /// Base URL of the Vigill Cloud relay (e.g. `https://khipu-cloud.<subdomain>.workers.dev`).
    pub server_url: String,
    /// Authenticated user UID.
    pub uid: String,
    /// Authenticated user email.
    pub email: String,
    /// Registered device ID on Vigill Cloud.
    pub device_id: String,
    /// Short-lived Vigill Cloud JWT access token sent as `Authorization: Bearer <id_token>`.
    pub id_token: String,
    /// Rotatable Vigill Cloud refresh token used to renew `id_token` automatically.
    pub refresh_token: String,
    /// Relay auth provider tag (e.g. `"vigill-edge"`).
    pub api_key: String,
    /// Local operator verifying key 16-hex-char fingerprint.
    pub key_fingerprint: String,
    /// Last monotonic cloud delta sequence pulled by this device.
    #[serde(default)]
    pub last_pull_seq: u64,
    /// Canonical keys of CRDT events already uploaded or pulled from Vigill Cloud,
    /// enabling compact incremental delta pushes instead of re-uploading the full ledger.
    #[serde(default)]
    pub pushed_event_keys: BTreeSet<String>,
}

/// Response returned by `POST /api/v1/cli-auth/start`.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CliAuthStartResponse {
    /// 8-character pairing code (`XXXX-YYYY`).
    pub code: String,
    /// High-entropy secret retained only by the CLI for polling.
    pub poll_secret: String,
    /// Browser URL the user opens to sign in with Google and approve the device.
    pub verification_url: String,
    /// Expiration window in seconds.
    pub expires_in_seconds: u64,
}

/// Response returned by `POST /api/v1/cli-auth/poll`.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CliAuthPollResponse {
    /// Either `"pending"` or `"approved"`.
    pub status: String,
    /// Authenticated user UID (present when `"approved"`).
    pub uid: Option<String>,
    /// Authenticated user email.
    pub email: Option<String>,
    /// Registered cloud device ID.
    pub device_id: Option<String>,
    /// Vigill Cloud JWT access token.
    pub id_token: Option<String>,
    /// Vigill Cloud refresh token.
    pub refresh_token: Option<String>,
    /// Relay auth provider tag.
    pub api_key: Option<String>,
}

/// Strictly non-sensitive aggregate telemetry sent to Vigill Cloud during sync/heartbeat.
///
/// Contains only integer counters, allowlisted harness slugs, daemon status, and CLI version —
/// never capsule titles, bodies, tags, file paths, or repository names.
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ZeroPlaintextTelemetry {
    /// Host Vigill CLI package version.
    pub cli_version: String,
    /// Whether the background watcher daemon is installed or actively running on this device.
    pub daemon_running: bool,
    /// Sorted list of harness slugs configured with `vigill mcp` on this machine.
    pub harnesses: Vec<String>,
    /// Active (non-superseded, non-archived) memory capsules.
    pub active_capsules: u64,
    /// Cold (superseded or archived) memory capsules.
    pub cold_capsules: u64,
    /// Active negative-memory (`dead_end`) capsules.
    pub dead_ends_count: u64,
    /// Active AST-anchored capsules currently verified green (or anchored when no workspace is passed).
    pub ast_green: u64,
    /// Active AST-anchored capsules currently flagged drifted.
    pub ast_drifted: u64,
    /// Capsules auto-archived due to orphaned AST anchors.
    pub ast_orphaned: u64,
    /// Total credential/DLP spans redacted before persistence.
    pub secrets_scrubbed: u64,
    /// Active Plane 1 constitution invariants.
    pub auto_invariants: u64,
    /// Total recall operations recorded locally.
    pub recalls_total: u64,
}

/// Collects zero-plaintext aggregate telemetry from `ledger` and optional `home` / `workspace`.
#[must_use]
pub fn collect_zero_plaintext_telemetry(
    ledger: &MemoryLedger,
    home: Option<&Path>,
    workspace: Option<&Path>,
    force_daemon_running: bool,
) -> ZeroPlaintextTelemetry {
    let counts = ledger.aggregate_telemetry_counts().unwrap_or_default();
    let (daemon_running, harnesses) = match home {
        Some(h) => {
            let platform = DaemonPlatform::current();
            let running =
                daemon_status(h, platform).installed && crate::daemon::is_daemon_running(platform);
            (
                force_daemon_running || running,
                detect_registered_harnesses(h),
            )
        }
        None => (force_daemon_running, Vec::new()),
    };

    let (ast_green, ast_drifted, extra_orphaned) = match workspace {
        Some(ws) => {
            let mut green = 0u64;
            let mut drifted = 0u64;
            let mut orphaned = 0u64;
            if let Ok(ctx) = detect_repo_context(ws)
                && let Ok(active) = ledger.list_active(&ctx.repo_id, &ctx.branch, false)
            {
                for cap in active {
                    if cap.anchors.is_empty() {
                        continue;
                    }
                    match verify_anchors(ws, &cap.anchors) {
                        DriftStatus::ValidGreen => green += 1,
                        DriftStatus::DriftedAmber => drifted += 1,
                        DriftStatus::OrphanedRed => orphaned += 1,
                        DriftStatus::Unanchored => {}
                    }
                }
            }
            (green, drifted, orphaned)
        }
        None => (counts.anchored_active, 0, 0),
    };

    ZeroPlaintextTelemetry {
        cli_version: env!("CARGO_PKG_VERSION").to_owned(),
        daemon_running,
        harnesses,
        active_capsules: counts.active_capsules,
        cold_capsules: counts.cold_capsules,
        dead_ends_count: counts.dead_ends_count,
        ast_green,
        ast_drifted,
        ast_orphaned: counts.ast_orphaned.saturating_add(extra_orphaned),
        secrets_scrubbed: counts.secrets_scrubbed,
        auto_invariants: counts.auto_invariants,
        recalls_total: counts.recalls_total,
    }
}

/// Posts a zero-plaintext heartbeat payload to `POST /api/v1/devices/:id/heartbeat`.
///
/// # Errors
///
/// Returns [`VigillError`] on HTTP, auth, or timeout failure.
pub fn send_cloud_heartbeat(
    ledger: &MemoryLedger,
    session: &mut CloudAuthSession,
    home: Option<&Path>,
    workspace: Option<&Path>,
    timeout: Duration,
) -> Result<()> {
    let telemetry = collect_zero_plaintext_telemetry(ledger, home, workspace, true);
    let base = session.server_url.trim_end_matches('/');
    let url = format!("{base}/api/v1/devices/{}/heartbeat", session.device_id);
    let body = json!({ "telemetry": telemetry });
    let _ = authed_post_json_with_timeout(ledger.store_dir(), session, &url, &body, timeout)?;
    Ok(())
}

/// Account entitlement status returned by `GET /api/v1/account`.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CloudAccountInfo {
    /// User UID.
    pub uid: String,
    /// User email.
    pub email: String,
    /// Current plan tier (`free`, `pro`, `team`).
    pub plan: String,
    /// Maximum active linked devices.
    pub max_devices: u64,
    /// Currently active linked devices.
    pub active_devices: u64,
    /// Maximum stored encrypted bundles.
    pub max_bundles: u64,
    /// Currently stored encrypted bundles.
    pub bundle_count: u64,
}

/// Returns the path to `cloud_auth.json` inside `store_dir`.
#[must_use]
pub fn cloud_session_path(store_dir: &Path) -> PathBuf {
    store_dir.join(CLOUD_AUTH_FILE)
}

/// Loads the saved [`CloudAuthSession`] from `store_dir` if present.
///
/// # Errors
///
/// Returns [`VigillError`] if reading or parsing fails.
pub fn load_cloud_session(store_dir: &Path) -> Result<Option<CloudAuthSession>> {
    let path = cloud_session_path(store_dir);
    if !path.exists() {
        return Ok(None);
    }
    let raw = fs::read_to_string(path)?;
    Ok(Some(serde_json::from_str(&raw)?))
}

/// Saves a [`CloudAuthSession`] with private `0600` permissions on Unix.
///
/// # Errors
///
/// Returns [`VigillError`] on I/O or serialization failure.
pub fn save_cloud_session(store_dir: &Path, session: &CloudAuthSession) -> Result<()> {
    const MAX_TRACKED_EVENT_KEYS: usize = 50_000;
    fs::create_dir_all(store_dir)?;
    let path = cloud_session_path(store_dir);
    let mut to_save = session.clone();
    if to_save.pushed_event_keys.len() > MAX_TRACKED_EVENT_KEYS {
        let excess = to_save.pushed_event_keys.len() - MAX_TRACKED_EVENT_KEYS;
        let drop_keys: Vec<String> = to_save
            .pushed_event_keys
            .iter()
            .take(excess)
            .cloned()
            .collect();
        for k in drop_keys {
            to_save.pushed_event_keys.remove(&k);
        }
    }
    let data = serde_json::to_string_pretty(&to_save)?;
    let mut opts = fs::OpenOptions::new();
    opts.write(true).create(true).truncate(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        opts.mode(0o600);
    }
    let tmp_path = path.with_extension("json.tmp");
    {
        use std::io::Write;
        let mut file = opts.open(&tmp_path)?;
        file.write_all(format!("{data}\n").as_bytes())?;
        file.sync_all()?;
    }
    fs::rename(&tmp_path, &path)?;
    Ok(())
}

/// Removes `cloud_auth.json` from `store_dir`, returning `true` if a session existed.
///
/// # Errors
///
/// Returns [`VigillError::Io`] on removal failure.
pub fn clear_cloud_session(store_dir: &Path) -> Result<bool> {
    let path = cloud_session_path(store_dir);
    if path.exists() {
        fs::remove_file(path)?;
        return Ok(true);
    }
    Ok(false)
}

/// Starts a CLI device pairing session on `server_url`.
///
/// # Errors
///
/// Returns [`VigillError::Crypto`] on HTTP or protocol failure.
pub fn start_cli_login(
    server_url: &str,
    device_name: &str,
    platform: &str,
    key_fingerprint: &str,
) -> Result<CliAuthStartResponse> {
    let base = server_url.trim_end_matches('/');
    let url = format!("{base}/api/v1/cli-auth/start");
    let agent = ureq::AgentBuilder::new()
        .timeout(DEFAULT_HTTP_TIMEOUT)
        .build();
    let resp = agent
        .post(&url)
        .send_json(json!({
            "deviceName": device_name,
            "platform": platform,
            "keyFingerprint": key_fingerprint,
        }))
        .map_err(|e| VigillError::Crypto(format!("cloud login start failed: {e}")))?;
    resp.into_json()
        .map_err(|e| VigillError::Crypto(format!("invalid login start response: {e}")))
}

/// Polls a pending CLI device pairing session once.
///
/// # Errors
///
/// Returns [`VigillError::Crypto`] on HTTP or protocol failure.
pub fn poll_cli_login(
    server_url: &str,
    code: &str,
    poll_secret: &str,
) -> Result<CliAuthPollResponse> {
    let base = server_url.trim_end_matches('/');
    let url = format!("{base}/api/v1/cli-auth/poll");
    let agent = ureq::AgentBuilder::new()
        .timeout(DEFAULT_HTTP_TIMEOUT)
        .build();
    let resp = agent
        .post(&url)
        .send_json(json!({
            "code": code,
            "pollSecret": poll_secret,
        }))
        .map_err(|e| VigillError::Crypto(format!("cloud login poll failed: {e}")))?;
    resp.into_json()
        .map_err(|e| VigillError::Crypto(format!("invalid login poll response: {e}")))
}

/// Refreshes the Vigill Cloud access token via `POST <server_url>/api/v1/auth/refresh`.
///
/// # Errors
///
/// Returns [`VigillError::Crypto`] if token refresh fails.
pub fn refresh_id_token(session: &mut CloudAuthSession) -> Result<()> {
    refresh_id_token_with_timeout(session, DEFAULT_HTTP_TIMEOUT)
}

fn refresh_id_token_with_timeout(session: &mut CloudAuthSession, timeout: Duration) -> Result<()> {
    let base = session.server_url.trim_end_matches('/');
    let url = format!("{base}/api/v1/auth/refresh");
    let resp = build_ureq_agent(timeout)
        .post(&url)
        .send_json(json!({
            "refreshToken": session.refresh_token.as_str(),
        }))
        .map_err(|e| VigillError::Crypto(format!("token refresh failed: {e}")))?;
    let val: Value = resp
        .into_json()
        .map_err(|e| VigillError::Crypto(format!("invalid token refresh response: {e}")))?;
    let new_id = val
        .get("idToken")
        .or_else(|| val.get("id_token"))
        .and_then(Value::as_str)
        .ok_or_else(|| VigillError::Crypto("missing id_token in refresh response".to_owned()))?;
    session.id_token = new_id.to_owned();
    if let Some(new_ref) = val
        .get("refreshToken")
        .or_else(|| val.get("refresh_token"))
        .and_then(Value::as_str)
    {
        session.refresh_token = new_ref.to_owned();
    }
    Ok(())
}

/// Fetches account plan and quota info from Vigill Cloud (auto-refreshing expired tokens once).
///
/// # Errors
///
/// Returns [`VigillError::Crypto`] on authentication or network failure.
pub fn fetch_cloud_account(
    store_dir: &Path,
    session: &mut CloudAuthSession,
) -> Result<CloudAccountInfo> {
    let base = session.server_url.trim_end_matches('/');
    let url = format!("{base}/api/v1/account");
    let val = authed_get_json(store_dir, session, &url)?;
    serde_json::from_value(val).map_err(VigillError::Json)
}

/// Filters `events` to only those whose canonical CRDT key has not yet been synced to Vigill Cloud.
pub(crate) fn select_unpushed_events(
    events: &[LedgerEvent],
    pushed_keys: &BTreeSet<String>,
) -> Vec<LedgerEvent> {
    events
        .iter()
        .filter(|ev| !pushed_keys.contains(&ev.canonical_key()))
        .cloned()
        .collect()
}

/// Encrypts only novel (unpushed) local ledger events client-side with `XChaCha20-Poly1305` and
/// pushes the compact incremental delta to Vigill Cloud (`POST /api/v1/sync/push`).
///
/// If all local events have already been pushed or pulled, skips network I/O and returns
/// `events_exported = 0` with an empty digest.
///
/// # Errors
///
/// Returns [`VigillError`] on encryption, authentication, quota, or network failure.
pub fn cloud_push(
    ledger: &MemoryLedger,
    session: &mut CloudAuthSession,
) -> Result<(RemoteSyncReport, String)> {
    cloud_push_with_timeout(ledger, session, DEFAULT_HTTP_TIMEOUT)
}

/// Timeout-bounded variant of [`cloud_push`] used for non-blocking background delta pushes.
///
/// # Errors
///
/// Returns [`VigillError`] on encryption, authentication, quota, timeout, or network failure.
pub fn cloud_push_with_timeout(
    ledger: &MemoryLedger,
    session: &mut CloudAuthSession,
    timeout: Duration,
) -> Result<(RemoteSyncReport, String)> {
    let all_events = ledger.read_all_events()?;
    let pending = select_unpushed_events(&all_events, &session.pushed_event_keys);
    if pending.is_empty() {
        return Ok((
            RemoteSyncReport {
                bundles_read: 0,
                events_imported: 0,
                events_exported: 0,
                bundle_written: None,
            },
            String::new(),
        ));
    }

    let bundle = encrypt_events(ledger.operator_key(), &pending)?;
    let serialized = serde_json::to_string(&bundle)?;
    let bundle_digest = blake3::hash(serialized.as_bytes()).to_hex()[..32].to_owned();

    let telemetry =
        collect_zero_plaintext_telemetry(ledger, dirs::home_dir().as_deref(), None, false);
    let base = session.server_url.trim_end_matches('/');
    let url = format!("{base}/api/v1/sync/push");
    let body = json!({
        "deviceId": session.device_id,
        "eventCount": pending.len(),
        "bundleDigest": bundle_digest,
        "bundle": bundle,
        "telemetry": telemetry,
    });
    let _ = authed_post_json_with_timeout(ledger.store_dir(), session, &url, &body, timeout)?;

    for ev in &pending {
        session.pushed_event_keys.insert(ev.canonical_key());
    }
    save_cloud_session(ledger.store_dir(), session)?;

    Ok((
        RemoteSyncReport {
            bundles_read: 0,
            events_imported: 0,
            events_exported: pending.len(),
            bundle_written: None,
        },
        bundle_digest,
    ))
}

/// Pulls encrypted deltas newer than `session.last_pull_seq` from Vigill Cloud, verifies &
/// decrypts them locally with `XChaCha20-Poly1305`, and merges novel CRDT events into `ledger`.
///
/// # Errors
///
/// Returns [`VigillError`] on network, decryption, or signature verification failure.
pub fn cloud_pull(
    ledger: &mut MemoryLedger,
    session: &mut CloudAuthSession,
) -> Result<RemoteSyncReport> {
    cloud_pull_with_timeout(ledger, session, DEFAULT_HTTP_TIMEOUT)
}

/// Timeout-bounded variant of [`cloud_pull`] used on session start so offline machines fail fast.
///
/// # Errors
///
/// Returns [`VigillError`] on network, timeout, decryption, or signature verification failure.
pub fn cloud_pull_with_timeout(
    ledger: &mut MemoryLedger,
    session: &mut CloudAuthSession,
    timeout: Duration,
) -> Result<RemoteSyncReport> {
    let base = session.server_url.trim_end_matches('/');
    let url = if session.device_id.is_empty() {
        format!("{base}/api/v1/sync/pull?since={}", session.last_pull_seq)
    } else {
        format!(
            "{base}/api/v1/sync/pull?since={}&deviceId={}",
            session.last_pull_seq, session.device_id
        )
    };
    let val = authed_get_json_with_timeout(ledger.store_dir(), session, &url, timeout)?;

    let bundles_arr = val
        .get("bundles")
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default();

    let mut all_incoming = Vec::new();
    for item in &bundles_arr {
        if let Some(bundle_val) = item.get("bundle") {
            let bundle: EncryptedBundle = serde_json::from_value(bundle_val.clone())?;
            let mut events = decrypt_events(ledger.operator_key(), &bundle)?;
            all_incoming.append(&mut events);
        }
    }

    let mut session_dirty = false;
    for ev in &all_incoming {
        if session.pushed_event_keys.insert(ev.canonical_key()) {
            session_dirty = true;
        }
    }

    let imported = ledger.merge_events(all_incoming)?;
    if let Some(latest_seq) = val.get("latestSeq").and_then(Value::as_u64)
        && latest_seq > session.last_pull_seq
    {
        session.last_pull_seq = latest_seq;
        session_dirty = true;
    }
    if session_dirty {
        save_cloud_session(ledger.store_dir(), session)?;
    }

    Ok(RemoteSyncReport {
        bundles_read: bundles_arr.len(),
        events_imported: imported,
        events_exported: 0,
        bundle_written: None,
    })
}

/// Attempts a fast, timeout-bounded cloud delta pull if `cloud_auth.json` exists.
///
/// Returns `None` immediately when no cloud account is paired, or a concise human-readable
/// status string (`"pulled N new event(s)"`, `"up to date"`, or `"offline (local ledger)"`).
pub fn try_fast_cloud_pull(ledger: &mut MemoryLedger, timeout: Duration) -> Option<String> {
    if !cloud_session_path(ledger.store_dir()).exists() {
        return None;
    }
    let mut session = match load_cloud_session(ledger.store_dir()) {
        Ok(Some(s)) => s,
        Ok(None) => return None,
        Err(err) => {
            tracing::debug!(error = %err, "failed to load cloud session for fast pull");
            return Some("offline (local ledger)".to_owned());
        }
    };
    match cloud_pull_with_timeout(ledger, &mut session, timeout) {
        Ok(rep) if rep.events_imported > 0 => {
            Some(format!("pulled {} new event(s)", rep.events_imported))
        }
        Ok(_) => Some("up to date".to_owned()),
        Err(err) => {
            tracing::debug!(error = %err, "fast cloud pull failed; continuing with local ledger");
            Some("offline (local ledger)".to_owned())
        }
    }
}

/// Spawns a non-blocking background encrypted delta push when `cloud_auth.json` is present.
///
/// Uses an atomic single-flight guard so rapid successive writes never spawn overlapping push threads.
pub fn spawn_background_cloud_push(store_dir: PathBuf) {
    if !cloud_session_path(&store_dir).exists() {
        return;
    }
    if PUSH_IN_FLIGHT
        .compare_exchange(false, true, Ordering::AcqRel, Ordering::Acquire)
        .is_err()
    {
        return;
    }
    let spawn_res = std::thread::Builder::new()
        .name("khipu-cloud-push".to_owned())
        .spawn(move || {
            let _guard = PushFlightGuard;
            let Ok(ledger) = MemoryLedger::open(&store_dir) else {
                return;
            };
            let Ok(Some(mut session)) = load_cloud_session(&store_dir) else {
                return;
            };
            if let Err(err) =
                cloud_push_with_timeout(&ledger, &mut session, BACKGROUND_PUSH_TIMEOUT)
            {
                tracing::debug!(error = %err, "background cloud push failed; will retry on next write or sync");
            }
        });
    if spawn_res.is_err() {
        PUSH_IN_FLIGHT.store(false, Ordering::Release);
    }
}

/// Runs a complete two-way zero-knowledge incremental cloud CRDT sync:
/// pull remote deltas -> local CRDT merge -> push only newly created local events.
///
/// # Errors
///
/// Returns [`VigillError`] on network, decryption, or signature verification failure.
pub fn cloud_sync(
    ledger: &mut MemoryLedger,
    session: &mut CloudAuthSession,
) -> Result<RemoteSyncReport> {
    let pull_rep = cloud_pull(ledger, session)?;
    let (push_rep, _digest) = cloud_push(ledger, session)?;

    Ok(RemoteSyncReport {
        bundles_read: pull_rep.bundles_read,
        events_imported: pull_rep.events_imported,
        events_exported: push_rep.events_exported,
        bundle_written: None,
    })
}

/// Performs an authenticated GET request to Vigill Cloud (auto-refreshing expired tokens once).
///
/// # Errors
///
/// Returns [`VigillError::Crypto`] on authentication, HTTP, or JSON decoding failure.
pub fn authed_cloud_get_json(
    store_dir: &Path,
    session: &mut CloudAuthSession,
    url: &str,
) -> Result<Value> {
    authed_get_json(store_dir, session, url)
}

/// Performs an authenticated POST JSON request to Vigill Cloud (auto-refreshing expired tokens once).
///
/// # Errors
///
/// Returns [`VigillError::Crypto`] on authentication, HTTP, or JSON decoding failure.
pub fn authed_cloud_post_json(
    store_dir: &Path,
    session: &mut CloudAuthSession,
    url: &str,
    body: &Value,
) -> Result<Value> {
    authed_post_json(store_dir, session, url, body)
}

fn format_ureq_error(prefix: &str, err: ureq::Error) -> VigillError {
    match err {
        ureq::Error::Status(code, resp) => {
            if let Ok(val) = resp.into_json::<Value>()
                && let Some(msg) = val
                    .get("message")
                    .or_else(|| val.get("error"))
                    .and_then(Value::as_str)
            {
                return VigillError::Crypto(format!("{prefix} (HTTP {code}): {msg}"));
            }
            VigillError::Crypto(format!("{prefix} (HTTP {code})"))
        }
        other @ ureq::Error::Transport(_) => VigillError::Crypto(format!("{prefix}: {other}")),
    }
}

fn authed_get_json(store_dir: &Path, session: &mut CloudAuthSession, url: &str) -> Result<Value> {
    authed_get_json_with_timeout(store_dir, session, url, DEFAULT_HTTP_TIMEOUT)
}

fn authed_get_json_with_timeout(
    store_dir: &Path,
    session: &mut CloudAuthSession,
    url: &str,
    timeout: Duration,
) -> Result<Value> {
    let agent = build_ureq_agent(timeout);
    let first = agent
        .get(url)
        .set("Authorization", &format!("Bearer {}", session.id_token))
        .call();
    match first {
        Ok(resp) => resp
            .into_json()
            .map_err(|e| VigillError::Crypto(format!("invalid JSON from {url}: {e}"))),
        Err(ureq::Error::Status(401, _)) => {
            refresh_id_token_with_timeout(session, timeout)?;
            save_cloud_session(store_dir, session)?;
            let retry = agent
                .get(url)
                .set("Authorization", &format!("Bearer {}", session.id_token))
                .call()
                .map_err(|e| format_ureq_error("cloud GET failed", e))?;
            retry
                .into_json()
                .map_err(|e| VigillError::Crypto(format!("invalid JSON from {url}: {e}")))
        }
        Err(e) => Err(format_ureq_error("cloud GET failed", e)),
    }
}

fn authed_post_json(
    store_dir: &Path,
    session: &mut CloudAuthSession,
    url: &str,
    body: &Value,
) -> Result<Value> {
    authed_post_json_with_timeout(store_dir, session, url, body, DEFAULT_HTTP_TIMEOUT)
}

fn authed_post_json_with_timeout(
    store_dir: &Path,
    session: &mut CloudAuthSession,
    url: &str,
    body: &Value,
    timeout: Duration,
) -> Result<Value> {
    let agent = build_ureq_agent(timeout);
    let first = agent
        .post(url)
        .set("Authorization", &format!("Bearer {}", session.id_token))
        .send_json(body.clone());
    match first {
        Ok(resp) => resp
            .into_json()
            .map_err(|e| VigillError::Crypto(format!("invalid JSON from {url}: {e}"))),
        Err(ureq::Error::Status(401, _)) => {
            refresh_id_token_with_timeout(session, timeout)?;
            save_cloud_session(store_dir, session)?;
            let retry = agent
                .post(url)
                .set("Authorization", &format!("Bearer {}", session.id_token))
                .send_json(body.clone())
                .map_err(|e| format_ureq_error("cloud POST failed", e))?;
            retry
                .into_json()
                .map_err(|e| VigillError::Crypto(format!("invalid JSON from {url}: {e}")))
        }
        Err(e) => Err(format_ureq_error("cloud POST failed", e)),
    }
}

/// Returns the current host OS + architecture identifier (e.g. `linux-x86_64`).
#[must_use]
pub fn current_platform_label() -> String {
    format!("{}-{}", std::env::consts::OS, std::env::consts::ARCH)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::ledger::NewCapsule;
    use crate::model::{
        BranchName, HarnessKind, HarnessOrigin, MemoryKind, Plane, RepoId, TrustTier,
    };
    use tempfile::tempdir;

    #[test]
    fn zero_plaintext_telemetry_collects_counts_and_harnesses_without_leaking_text() {
        let store = tempdir().expect("store");
        let fake_home = tempdir().expect("home");
        fs::write(
            fake_home.path().join(".claude.json"),
            r#"{"mcpServers":{"vigill":{"command":"vigill"}}}"#,
        )
        .expect("claude config");
        let cursor_dir = fake_home.path().join(".cursor");
        fs::create_dir_all(&cursor_dir).expect("cursor dir");
        fs::write(
            cursor_dir.join("mcp.json"),
            r#"{"mcpServers":{"vigill":{"command":"vigill"}}}"#,
        )
        .expect("cursor config");

        let mut ledger = MemoryLedger::open(store.path()).expect("open");
        let repo = RepoId::new("git:github.com/acme/secret-repo").expect("repo");
        let branch = BranchName::new("main").expect("branch");

        ledger
            .append(NewCapsule {
                parent_ids: Vec::new(),
                plane: Plane::Anchored,
                kind: MemoryKind::DeadEnd,
                trust_tier: TrustTier::T1VerifiedExecution,
                repo_id: repo,
                branch,
                origin: HarnessOrigin::new(HarnessKind::ClaudeCode, None, None),
                title: "SUPER_SECRET_TITLE_DO_NOT_LEAK".to_owned(),
                body: "Body with fake key sk-ant-api03-1234567890abcdefghijklmnop".to_owned(),
                anchors: Vec::new(),
                tags: vec!["private".to_owned()],
                workstream: None,
            })
            .expect("append");

        let tel = collect_zero_plaintext_telemetry(&ledger, Some(fake_home.path()), None, true);
        assert!(tel.daemon_running);
        assert_eq!(tel.active_capsules, 1);
        assert_eq!(tel.cold_capsules, 0);
        assert_eq!(tel.dead_ends_count, 1);
        assert!(tel.secrets_scrubbed >= 1);
        assert_eq!(
            tel.harnesses,
            vec!["claude-code".to_owned(), "cursor".to_owned()]
        );

        let serialized = serde_json::to_string(&tel).expect("serialize");
        assert!(!serialized.contains("SUPER_SECRET_TITLE_DO_NOT_LEAK"));
        assert!(!serialized.contains("secret-repo"));
        assert!(!serialized.contains("sk-ant"));
    }

    #[test]
    fn incremental_push_selects_only_novel_events_and_persists_session() {
        let store = tempdir().expect("store");
        let mut ledger = MemoryLedger::open(store.path()).expect("open");

        let c1 = ledger
            .append(NewCapsule {
                parent_ids: Vec::new(),
                plane: Plane::Anchored,
                kind: MemoryKind::Fact,
                trust_tier: TrustTier::T1VerifiedExecution,
                repo_id: RepoId::new("repo/cloud-test").expect("repo id"),
                branch: BranchName::new("main").expect("branch"),
                origin: HarnessOrigin::new(HarnessKind::ClaudeCode, None, None),
                title: "First delta".to_owned(),
                body: "First incremental sync capsule".to_owned(),
                anchors: Vec::new(),
                tags: Vec::new(),
                workstream: None,
            })
            .expect("append c1");

        let events_1 = ledger.read_all_events().expect("events 1");
        let mut pushed = BTreeSet::new();
        let pending_1 = select_unpushed_events(&events_1, &pushed);
        assert_eq!(pending_1.len(), 1);
        for ev in &pending_1 {
            pushed.insert(ev.canonical_key());
        }

        // Second selection with no new events must be empty (zero network push).
        assert!(select_unpushed_events(&events_1, &pushed).is_empty());

        // Appending a second capsule yields only the new event in the next delta.
        let c2 = ledger
            .append(NewCapsule {
                parent_ids: vec![c1.id],
                plane: Plane::Anchored,
                kind: MemoryKind::Decision,
                trust_tier: TrustTier::T1VerifiedExecution,
                repo_id: RepoId::new("repo/cloud-test").expect("repo id"),
                branch: BranchName::new("main").expect("branch"),
                origin: HarnessOrigin::new(HarnessKind::Antigravity, None, None),
                title: "Second delta".to_owned(),
                body: "Second incremental sync capsule".to_owned(),
                anchors: Vec::new(),
                tags: Vec::new(),
                workstream: None,
            })
            .expect("append c2");

        let events_2 = ledger.read_all_events().expect("events 2");
        let pending_2 = select_unpushed_events(&events_2, &pushed);
        assert_eq!(pending_2.len(), 1);
        assert_eq!(pending_2[0].canonical_key(), format!("append:{}", c2.id));

        // Verify CloudAuthSession save/load preserves pushed_event_keys cleanly.
        let session = CloudAuthSession {
            server_url: "https://khipu-cloud.example".to_owned(),
            uid: "uid-1".to_owned(),
            email: "dev@example.com".to_owned(),
            device_id: "dev-1".to_owned(),
            id_token: "id-tok".to_owned(),
            refresh_token: "ref-tok".to_owned(),
            api_key: "api-key".to_owned(),
            key_fingerprint: ledger.operator_key().key_fingerprint(),
            last_pull_seq: 42,
            pushed_event_keys: pushed,
        };
        save_cloud_session(store.path(), &session).expect("save session");
        let loaded = load_cloud_session(store.path())
            .expect("load session")
            .expect("session exists");
        assert_eq!(loaded.last_pull_seq, 42);
        assert_eq!(loaded.pushed_event_keys.len(), 1);
    }

    #[test]
    fn try_fast_cloud_pull_returns_none_when_unpaired_and_fails_fast_on_stalled_relay() {
        use std::net::TcpListener;
        use std::time::Instant;

        let store = tempdir().expect("store");
        let mut ledger = MemoryLedger::open(store.path()).expect("open");
        assert!(try_fast_cloud_pull(&mut ledger, Duration::from_millis(250)).is_none());

        // Bind a TCP listener that accepts and holds the socket open without replying.
        let listener = TcpListener::bind("127.0.0.1:0").expect("bind");
        let addr = listener.local_addr().expect("addr");
        let _server = std::thread::spawn(move || {
            if let Ok((stream, _)) = listener.accept() {
                std::thread::sleep(Duration::from_secs(2));
                drop(stream);
            }
        });

        let session = CloudAuthSession {
            server_url: format!("http://{addr}"),
            uid: "uid-timeout".to_owned(),
            email: "dev@example.com".to_owned(),
            device_id: "dev-timeout".to_owned(),
            id_token: "tok".to_owned(),
            refresh_token: "ref".to_owned(),
            api_key: "key".to_owned(),
            key_fingerprint: ledger.operator_key().key_fingerprint(),
            last_pull_seq: 0,
            pushed_event_keys: BTreeSet::new(),
        };
        save_cloud_session(store.path(), &session).expect("save");

        let started = Instant::now();
        let status = try_fast_cloud_pull(&mut ledger, Duration::from_millis(250));
        assert_eq!(status.as_deref(), Some("offline (local ledger)"));
        assert!(started.elapsed() < Duration::from_millis(1500));
    }

    #[test]
    fn two_device_encrypted_push_and_fast_pull_converge_via_http_relay() {
        use std::io::{Read, Write};
        use std::net::TcpListener;
        use std::sync::{Arc, Mutex};

        let store_a = tempdir().expect("store a");
        let store_b = tempdir().expect("store b");
        let work = tempdir().expect("work");

        // Share identical operator key (paired multi-device account).
        let mut ledger_a = MemoryLedger::open(store_a.path()).expect("open a");
        fs::copy(
            store_a.path().join("key.ed25519"),
            store_b.path().join("key.ed25519"),
        )
        .expect("copy key");
        let mut ledger_b = MemoryLedger::open(store_b.path()).expect("open b");

        let repo = RepoId::new("git:github.com/acme/cross-device").expect("repo");
        let main = BranchName::new("main").expect("main");
        let cap = ledger_a
            .append(NewCapsule {
                parent_ids: Vec::new(),
                plane: Plane::Anchored,
                kind: MemoryKind::Decision,
                trust_tier: TrustTier::T1VerifiedExecution,
                repo_id: repo.clone(),
                branch: main.clone(),
                origin: HarnessOrigin::new(HarnessKind::ClaudeCode, None, None),
                title: "Use PostgreSQL advisory locks".to_owned(),
                body: "Pushed from laptop A and recalled on laptop B".to_owned(),
                anchors: Vec::new(),
                tags: vec!["db".to_owned()],
                workstream: None,
            })
            .expect("append a");

        let stored_bundles: Arc<Mutex<Vec<Value>>> = Arc::new(Mutex::new(Vec::new()));
        let bundles_srv = Arc::clone(&stored_bundles);
        let listener = TcpListener::bind("127.0.0.1:0").expect("bind");
        let addr = listener.local_addr().expect("addr");
        let server_thread = std::thread::spawn(move || {
            for _ in 0..2 {
                let (mut stream, _) = listener.accept().expect("accept");
                let mut buf = Vec::new();
                let mut tmp = [0u8; 4096];
                let mut header_end = None;
                let mut content_len = 0usize;
                loop {
                    let n = stream.read(&mut tmp).expect("read");
                    if n == 0 {
                        break;
                    }
                    buf.extend_from_slice(&tmp[..n]);
                    if header_end.is_none()
                        && let Some(pos) = buf.windows(4).position(|w| w == b"\r\n\r\n")
                    {
                        header_end = Some(pos + 4);
                        let headers = String::from_utf8_lossy(&buf[..pos]);
                        for line in headers.lines() {
                            if let Some((k, v)) = line.split_once(':')
                                && k.eq_ignore_ascii_case("content-length")
                            {
                                content_len = v.trim().parse().unwrap_or(0);
                            }
                        }
                    }
                    if let Some(end) = header_end
                        && buf.len() >= end + content_len
                    {
                        break;
                    }
                }
                let head = String::from_utf8_lossy(&buf);
                let resp_json = if head.starts_with("POST /api/v1/sync/push ") {
                    let end = header_end.unwrap_or(0);
                    let body: Value =
                        serde_json::from_slice(&buf[end..end + content_len]).expect("push json");
                    let bundle = body.get("bundle").cloned().expect("bundle");
                    bundles_srv.lock().expect("lock").push(bundle);
                    json!({ "ok": true, "seq": 1 }).to_string()
                } else {
                    let list = bundles_srv.lock().expect("lock");
                    let items: Vec<Value> = list
                        .iter()
                        .enumerate()
                        .map(|(i, b)| json!({ "seq": i + 1, "bundle": b }))
                        .collect();
                    json!({ "bundles": items, "latestSeq": items.len() }).to_string()
                };
                let resp = format!(
                    "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{resp_json}",
                    resp_json.len()
                );
                stream.write_all(resp.as_bytes()).expect("write resp");
            }
        });

        let make_session = |device: &str| CloudAuthSession {
            server_url: format!("http://{addr}"),
            uid: "uid-pair".to_owned(),
            email: "dev@example.com".to_owned(),
            device_id: device.to_owned(),
            id_token: "tok".to_owned(),
            refresh_token: "ref".to_owned(),
            api_key: "key".to_owned(),
            key_fingerprint: ledger_a.operator_key().key_fingerprint(),
            last_pull_seq: 0,
            pushed_event_keys: BTreeSet::new(),
        };

        let mut session_a = make_session("laptop-a");
        let (push_rep, _) =
            cloud_push_with_timeout(&ledger_a, &mut session_a, Duration::from_secs(3))
                .expect("push a");
        assert_eq!(push_rep.events_exported, 1);

        let session_b = make_session("laptop-b");
        save_cloud_session(store_b.path(), &session_b).expect("save b");
        let status = try_fast_cloud_pull(&mut ledger_b, Duration::from_secs(3));
        assert_eq!(status.as_deref(), Some("pulled 1 new event(s)"));

        server_thread.join().expect("server join");

        let brief = ledger_b
            .build_session_brief(work.path(), &repo, &main)
            .expect("brief b");
        assert_eq!(brief.totals.active_capsules, 1);
        assert!(
            ledger_b
                .get(&cap.id)
                .expect("get b")
                .is_some_and(|c| c.title == "Use PostgreSQL advisory locks")
        );
    }
}
