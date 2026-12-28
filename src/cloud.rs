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
use crate::security::{PQC_ALGORITHM, encrypt_at_rest_pqc};
use crate::sync::{
    EncryptedBundle, PqcPeerPublicKey, RemoteSyncReport, decrypt_events_pqc, encrypt_events,
    encrypt_events_pqc,
};
use crate::tap::detect_registered_harnesses;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::collections::BTreeSet;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Mutex, MutexGuard, OnceLock, PoisonError};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

const DEFAULT_HTTP_TIMEOUT: Duration = Duration::from_secs(15);
const BACKGROUND_PUSH_TIMEOUT: Duration = Duration::from_secs(5);
const CLOUD_AUTH_LOCK_FILE: &str = "cloud_auth.lock";
const CLOUD_AUTH_BACKOFF_FILE: &str = "cloud_auth_backoff.json";
const AUTH_LOCK_WAIT_TIMEOUT: Duration = Duration::from_secs(6);
const AUTH_LOCK_STALE_SECS: u64 = 30;
const AUTH_PERM_401_BACKOFF_SECS: u64 = 600;
static PUSH_IN_FLIGHT: AtomicBool = AtomicBool::new(false);
static TMP_FILE_COUNTER: AtomicU64 = AtomicU64::new(0);
static AUTH_REFRESH_MUTEX: OnceLock<Mutex<()>> = OnceLock::new();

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

pub(crate) fn constant_time_eq(a: &[u8], b: &[u8]) -> bool {
    if a.len() != b.len() {
        return false;
    }
    let mut diff = 0u8;
    for (x, y) in a.iter().zip(b.iter()) {
        diff |= x ^ y;
    }
    diff == 0
}

fn is_allowed_loopback_host(host: &str) -> bool {
    let lower = host.trim().to_ascii_lowercase();
    if lower.is_empty() {
        return false;
    }
    if lower == "127.0.0.1" || lower == "localhost" || lower == "[::1]" {
        return true;
    }
    if let Some(port_str) = lower
        .strip_prefix("127.0.0.1:")
        .or_else(|| lower.strip_prefix("localhost:"))
        .or_else(|| lower.strip_prefix("[::1]:"))
    {
        return !port_str.is_empty() && port_str.bytes().all(|b| b.is_ascii_digit());
    }
    false
}

/// Validates that a Vigill Cloud server URL uses HTTPS, allowing plaintext HTTP strictly for
/// loopback addresses (`127.0.0.1`, `localhost`, `[::1]`) used in local development and tests.
///
/// # Errors
///
/// Returns [`VigillError::Crypto`] when a non-loopback URL does not use `https://`.
pub fn validate_cloud_server_url(server_url: &str) -> Result<String> {
    let base = server_url.trim().trim_end_matches('/');
    if base.is_empty() {
        return Err(VigillError::Crypto(
            "Vigill Cloud server URL cannot be empty".to_owned(),
        ));
    }
    let lower = base.to_ascii_lowercase();
    if lower.starts_with("https://") {
        return Ok(base.to_owned());
    }
    if let Some(rest) = lower.strip_prefix("http://") {
        let host = rest.split('/').next().unwrap_or("");
        if is_allowed_loopback_host(host) {
            return Ok(base.to_owned());
        }
        return Err(VigillError::Crypto(format!(
            "refusing insecure plaintext HTTP URL `{base}` — use HTTPS for remote Vigill Cloud servers"
        )));
    }
    Err(VigillError::Crypto(format!(
        "unsupported server URL scheme in `{base}` — expected https://"
    )))
}

// Pure-Rust RFC 6234 SHA-256 (zero extra crate dependencies, zero unsafe).
pub(crate) fn sha256_bytes(data: &[u8]) -> [u8; 32] {
    const K: [u32; 64] = [
        0x428a_2f98,
        0x7137_4491,
        0xb5c0_fbcf,
        0xe9b5_dba5,
        0x3956_c25b,
        0x59f1_11f1,
        0x923f_82a4,
        0xab1c_5ed5,
        0xd807_aa98,
        0x1283_5b01,
        0x2431_85be,
        0x550c_7dc3,
        0x72be_5d74,
        0x80de_b1fe,
        0x9bdc_06a7,
        0xc19b_f174,
        0xe49b_69c1,
        0xefbe_4786,
        0x0fc1_9dc6,
        0x240c_a1cc,
        0x2de9_2c6f,
        0x4a74_84aa,
        0x5cb0_a9dc,
        0x76f9_88da,
        0x983e_5152,
        0xa831_c66d,
        0xb003_27c8,
        0xbf59_7fc7,
        0xc6e0_0bf3,
        0xd5a7_9147,
        0x06ca_6351,
        0x1429_2967,
        0x27b7_0a85,
        0x2e1b_2138,
        0x4d2c_6dfc,
        0x5338_0d13,
        0x650a_7354,
        0x766a_0abb,
        0x81c2_c92e,
        0x9272_2c85,
        0xa2bf_e8a1,
        0xa81a_664b,
        0xc24b_8b70,
        0xc76c_51a3,
        0xd192_e819,
        0xd699_0624,
        0xf40e_3585,
        0x106a_a070,
        0x19a4_c116,
        0x1e37_6c08,
        0x2748_774c,
        0x34b0_bcb5,
        0x391c_0cb3,
        0x4ed8_aa4a,
        0x5b9c_ca4f,
        0x682e_6ff3,
        0x748f_82ee,
        0x78a5_636f,
        0x84c8_7814,
        0x8cc7_0208,
        0x90be_fffa,
        0xa450_6ceb,
        0xbef9_a3f7,
        0xc671_78f2,
    ];
    let mut h: [u32; 8] = [
        0x6a09_e667,
        0xbb67_ae85,
        0x3c6e_f372,
        0xa54f_f53a,
        0x510e_527f,
        0x9b05_688c,
        0x1f83_d9ab,
        0x5be0_cd19,
    ];
    let bit_len = (data.len() as u64).wrapping_mul(8);
    let mut msg = Vec::with_capacity(data.len() + 72);
    msg.extend_from_slice(data);
    msg.push(0x80);
    while (msg.len() % 64) != 56 {
        msg.push(0);
    }
    msg.extend_from_slice(&bit_len.to_be_bytes());

    for chunk in msg.chunks_exact(64) {
        let mut w = [0u32; 64];
        for (i, slot) in w.iter_mut().enumerate().take(16) {
            let j = i * 4;
            *slot = u32::from_be_bytes([chunk[j], chunk[j + 1], chunk[j + 2], chunk[j + 3]]);
        }
        for i in 16..64 {
            let s0 = w[i - 15].rotate_right(7) ^ w[i - 15].rotate_right(18) ^ (w[i - 15] >> 3);
            let s1 = w[i - 2].rotate_right(17) ^ w[i - 2].rotate_right(19) ^ (w[i - 2] >> 10);
            w[i] = w[i - 16]
                .wrapping_add(s0)
                .wrapping_add(w[i - 7])
                .wrapping_add(s1);
        }
        let [mut a, mut b, mut c, mut d, mut e, mut f, mut g, mut hh] = h;
        for i in 0..64 {
            let s1 = e.rotate_right(6) ^ e.rotate_right(11) ^ e.rotate_right(25);
            let ch = (e & f) ^ ((!e) & g);
            let temp1 = hh
                .wrapping_add(s1)
                .wrapping_add(ch)
                .wrapping_add(K[i])
                .wrapping_add(w[i]);
            let s0 = a.rotate_right(2) ^ a.rotate_right(13) ^ a.rotate_right(22);
            let maj = (a & b) ^ (a & c) ^ (b & c);
            let temp2 = s0.wrapping_add(maj);
            hh = g;
            g = f;
            f = e;
            e = d.wrapping_add(temp1);
            d = c;
            c = b;
            b = a;
            a = temp1.wrapping_add(temp2);
        }
        h[0] = h[0].wrapping_add(a);
        h[1] = h[1].wrapping_add(b);
        h[2] = h[2].wrapping_add(c);
        h[3] = h[3].wrapping_add(d);
        h[4] = h[4].wrapping_add(e);
        h[5] = h[5].wrapping_add(f);
        h[6] = h[6].wrapping_add(g);
        h[7] = h[7].wrapping_add(hh);
    }

    let mut out = [0u8; 32];
    for (i, word) in h.iter().enumerate() {
        let bytes = word.to_be_bytes();
        out[i * 4..i * 4 + 4].copy_from_slice(&bytes);
    }
    out
}

fn base64url_encode(bytes: &[u8]) -> String {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
    let mut out = String::with_capacity((bytes.len() * 4).div_ceil(3));
    let mut i = 0;
    while i < bytes.len() {
        let b0 = bytes[i];
        let b1 = if i + 1 < bytes.len() { bytes[i + 1] } else { 0 };
        let b2 = if i + 2 < bytes.len() { bytes[i + 2] } else { 0 };
        out.push(TABLE[(b0 >> 2) as usize] as char);
        out.push(TABLE[(((b0 & 0x03) << 4) | (b1 >> 4)) as usize] as char);
        if i + 1 < bytes.len() {
            out.push(TABLE[(((b1 & 0x0f) << 2) | (b2 >> 6)) as usize] as char);
        }
        if i + 2 < bytes.len() {
            out.push(TABLE[(b2 & 0x3f) as usize] as char);
        }
        i += 3;
    }
    out
}

fn generate_pkce_pair() -> (String, String) {
    use rand_core::{OsRng, RngCore};
    let mut bytes = [0u8; 32];
    OsRng.fill_bytes(&mut bytes);
    let verifier = base64url_encode(&bytes);
    let challenge = base64url_encode(&sha256_bytes(verifier.as_bytes()));
    (verifier, challenge)
}

const CLOUD_AUTH_FILE: &str = "cloud_auth.json";

/// Persisted Vigill Cloud session stored with `0600` permissions under `<store_dir>/cloud_auth.json`.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CloudAuthSession {
    /// Base URL of the Vigill Cloud relay (e.g. `https://vigill.dev`).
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
    /// Bound encrypted vault ID (one device -> one vault).
    #[serde(default)]
    pub vault_id: String,
    /// Bound encrypted vault display name.
    #[serde(default)]
    pub vault_name: String,
    /// Account subscription tier (`free`, `pro`, `team`).
    #[serde(default)]
    pub plan: String,
    /// Maximum vaults permitted on the current plan (`1` free, `10` pro, `50` team).
    #[serde(default)]
    pub max_vaults: u64,
    /// Active post-quantum cipher suite identifier.
    #[serde(default)]
    pub pqc_algorithm: String,
    /// Local device `ML-KEM-768` public key fingerprint.
    #[serde(default)]
    pub pqc_fingerprint: String,
    /// Active peer devices sharing the bound vault (for multi-device PQC DEK wrapping).
    #[serde(default)]
    pub vault_peers: Vec<PqcPeerPublicKey>,
}

/// Summary of a user-owned encrypted vault returned by Vigill Cloud.
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct CloudVaultSummary {
    /// Vault identifier (e.g. `vlt_...`).
    pub vault_id: String,
    /// Human-readable vault name (e.g. `Personal`, `Work`).
    pub name: String,
    /// URL-safe slug.
    #[serde(default)]
    pub slug: String,
    /// Post-quantum cipher suite tag.
    #[serde(default)]
    pub pqc_algorithm: String,
    /// Number of active devices attached to this vault.
    #[serde(default)]
    pub device_count: u64,
}

/// Response returned by `GET /api/v1/vaults`.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CloudVaultsResponse {
    /// Active subscription plan (`free`, `pro`, `team`).
    pub plan: String,
    /// Maximum vaults allowed on `plan`.
    pub max_vaults: u64,
    /// Existing vaults owned by the authenticated user.
    pub vaults: Vec<CloudVaultSummary>,
}

/// Minimal one-time authorization code posted to the CLI loopback callback (zero tokens sent over localhost HTTP).
#[derive(Debug, Clone, Deserialize)]
pub struct CliCallbackCode {
    /// CSRF nonce verified in constant time against the CLI listener.
    pub state: String,
    /// Single-use PKCE-bound authorization code exchanged over HTTPS at `/api/v1/auth/cli-exchange`.
    pub code: String,
}

/// Seamless browser-to-CLI session handoff payload returned over HTTPS by `POST /api/v1/auth/cli-exchange`.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CliHandoffPayload {
    /// CSRF nonce (optional for HTTPS exchange responses).
    #[serde(default)]
    pub state: String,
    /// Authenticated user UID.
    pub uid: String,
    /// Authenticated user email.
    pub email: String,
    /// Account subscription tier.
    #[serde(default)]
    pub plan: String,
    /// Maximum allowed vaults for this account.
    #[serde(default)]
    pub max_vaults: u64,
    /// Short-lived JWT access token.
    pub id_token: String,
    /// Rotatable refresh token.
    pub refresh_token: String,
    /// Relay API tag.
    #[serde(default)]
    pub api_key: String,
    /// User's existing vaults.
    #[serde(default)]
    pub vaults: Vec<CloudVaultSummary>,
}

/// Response returned by `POST /api/v1/vaults/:vaultId/attach`.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VaultAttachResponse {
    /// Registered/reactivated device ID.
    pub device_id: String,
    /// Device name stored on Vigill Cloud.
    pub device_name: String,
    /// Bound vault metadata.
    pub vault: CloudVaultSummary,
    /// Account plan tier.
    #[serde(default)]
    pub plan: String,
    /// Maximum vaults permitted on the current plan.
    #[serde(default)]
    pub max_vaults: u64,
    /// Active peer devices sharing the vault (including their PQC public keys).
    #[serde(default)]
    pub peer_keys: Vec<PqcPeerPublicKey>,
    /// Device-scoped JWT access token.
    pub id_token: String,
    /// Device-scoped refresh token.
    pub refresh_token: String,
    /// Relay API tag.
    #[serde(default)]
    pub api_key: String,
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

/// Result of verifying whether the locally saved cloud session and device are still registered and active.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum CloudSessionHealth {
    /// Device is registered, active, and accepted a fresh heartbeat.
    Active,
    /// Access token is valid, but this `device_id` no longer exists on Vigill Cloud (HTTP 404).
    DeviceMissing {
        /// Human-readable server response summary.
        reason: String,
    },
    /// Access token is valid, but this device is revoked on Vigill Cloud (HTTP 403).
    DeviceRevoked {
        /// Human-readable server response summary.
        reason: String,
    },
    /// Session access and refresh tokens are expired or revoked (HTTP 401 / refresh failed).
    AuthExpired {
        /// Human-readable error summary.
        reason: String,
    },
    /// Could not reach Vigill Cloud (network/timeout/5xx); preserve saved session for offline use.
    Unreachable {
        /// Human-readable error summary.
        reason: String,
    },
}

fn classify_heartbeat_error(err: ureq::Error) -> CloudSessionHealth {
    match err {
        ureq::Error::Status(404, resp) => {
            let reason = resp
                .into_json::<Value>()
                .ok()
                .and_then(|v| {
                    v.get("message")
                        .or_else(|| v.get("error"))
                        .and_then(Value::as_str)
                        .map(str::to_owned)
                })
                .unwrap_or_else(|| "device_not_found".to_owned());
            CloudSessionHealth::DeviceMissing { reason }
        }
        ureq::Error::Status(403, resp) => {
            let reason = resp
                .into_json::<Value>()
                .ok()
                .and_then(|v| {
                    v.get("message")
                        .or_else(|| v.get("error"))
                        .and_then(Value::as_str)
                        .map(str::to_owned)
                })
                .unwrap_or_else(|| "device_revoked".to_owned());
            CloudSessionHealth::DeviceRevoked { reason }
        }
        ureq::Error::Status(401, _) => CloudSessionHealth::AuthExpired {
            reason: "session token expired or revoked".to_owned(),
        },
        ureq::Error::Status(code, _) => CloudSessionHealth::Unreachable {
            reason: format!("cloud relay returned HTTP {code}"),
        },
        ureq::Error::Transport(t) => CloudSessionHealth::Unreachable {
            reason: t.to_string(),
        },
    }
}

/// Probes whether `session` and its `device_id` are still registered and active on Vigill Cloud
/// using a zero-plaintext heartbeat. Automatically refreshes an expired access token once before
/// declaring [`CloudSessionHealth::AuthExpired`].
pub fn check_cloud_session_health(
    ledger: &MemoryLedger,
    session: &mut CloudAuthSession,
    home: Option<&Path>,
    workspace: Option<&Path>,
    timeout: Duration,
) -> CloudSessionHealth {
    let telemetry = collect_zero_plaintext_telemetry(ledger, home, workspace, true);
    let base = session.server_url.trim_end_matches('/').to_owned();
    let url = format!("{base}/api/v1/devices/{}/heartbeat", session.device_id);
    let body = json!({ "telemetry": telemetry });
    let agent = build_ureq_agent(timeout);

    let first = agent
        .post(&url)
        .set("Authorization", &format!("Bearer {}", session.id_token))
        .send_json(body.clone());

    match first {
        Ok(_) => CloudSessionHealth::Active,
        Err(ureq::Error::Status(401, _)) => {
            if let Err(err) = refresh_session_locked(ledger.store_dir(), session, timeout) {
                return CloudSessionHealth::AuthExpired {
                    reason: err.to_string(),
                };
            }
            match agent
                .post(&url)
                .set("Authorization", &format!("Bearer {}", session.id_token))
                .send_json(body)
            {
                Ok(_) => CloudSessionHealth::Active,
                Err(e) => classify_heartbeat_error(e),
            }
        }
        Err(e) => classify_heartbeat_error(e),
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
    let base = session.server_url.trim_end_matches('/').to_owned();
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

/// Canonical Vigill sign-in URL shown when an unauthenticated user invokes Vigill.
pub const SIGN_IN_URL: &str = "https://vigill.dev/login";

/// Returns the path to `cloud_auth.json` inside `store_dir`.
#[must_use]
pub fn cloud_session_path(store_dir: &Path) -> PathBuf {
    store_dir.join(CLOUD_AUTH_FILE)
}

/// Returns `true` when `store_dir` contains a valid saved Vigill account session.
#[must_use]
pub fn has_cloud_session(store_dir: &Path) -> bool {
    load_cloud_session(store_dir).ok().flatten().is_some()
}

/// Requires an active saved Vigill account session (mandatory for all plans, including Starter `$0`).
///
/// # Errors
///
/// Returns [`VigillError::AuthRequired`] if no valid `cloud_auth.json` exists.
pub fn require_cloud_session(store_dir: &Path) -> Result<CloudAuthSession> {
    if let Some(session) = load_cloud_session(store_dir)? {
        return Ok(session);
    }
    Err(VigillError::AuthRequired {
        login_url: SIGN_IN_URL.to_owned(),
        message: "Sign in to your free Vigill account to use Vigill (required for all plans, including Starter $0). Run `vigill login` or `vigill setup`.".to_owned(),
    })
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

struct AuthLockGuard {
    _mem: MutexGuard<'static, ()>,
    path: PathBuf,
}

impl Drop for AuthLockGuard {
    fn drop(&mut self) {
        let _ = fs::remove_file(&self.path);
    }
}

fn acquire_auth_lock(store_dir: &Path) -> Result<AuthLockGuard> {
    let mem = AUTH_REFRESH_MUTEX
        .get_or_init(|| Mutex::new(()))
        .lock()
        .unwrap_or_else(PoisonError::into_inner);
    fs::create_dir_all(store_dir)?;
    let lock_path = store_dir.join(CLOUD_AUTH_LOCK_FILE);
    let deadline = Instant::now() + AUTH_LOCK_WAIT_TIMEOUT;
    loop {
        let mut opts = fs::OpenOptions::new();
        opts.write(true).create_new(true);
        #[cfg(unix)]
        {
            use std::os::unix::fs::OpenOptionsExt;
            opts.mode(0o600);
        }
        match opts.open(&lock_path) {
            Ok(mut file) => {
                use std::io::Write;
                let _ = writeln!(file, "{}", std::process::id());
                return Ok(AuthLockGuard {
                    _mem: mem,
                    path: lock_path,
                });
            }
            Err(err) if err.kind() == std::io::ErrorKind::AlreadyExists => {
                if let Ok(meta) = fs::metadata(&lock_path)
                    && let Ok(modified) = meta.modified()
                    && let Ok(age) = SystemTime::now().duration_since(modified)
                    && age.as_secs() >= AUTH_LOCK_STALE_SECS
                {
                    let _ = fs::remove_file(&lock_path);
                    continue;
                }
                if Instant::now() >= deadline {
                    return Err(VigillError::Crypto(
                        "timed out waiting for cloud auth lock".to_owned(),
                    ));
                }
                std::thread::sleep(Duration::from_millis(25));
            }
            Err(err) => return Err(VigillError::Io(err)),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct RefreshTokenBackoff {
    token_hash: String,
    until_unix_secs: u64,
}

fn now_unix_secs() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| d.as_secs())
}

fn refresh_token_hash_prefix(refresh_token: &str) -> String {
    let hex = blake3::hash(refresh_token.as_bytes()).to_hex().to_string();
    hex.chars().take(16).collect()
}

fn is_refresh_token_backed_off(store_dir: &Path, refresh_token: &str) -> bool {
    if refresh_token.is_empty() {
        return false;
    }
    let path = store_dir.join(CLOUD_AUTH_BACKOFF_FILE);
    let Ok(raw) = fs::read_to_string(path) else {
        return false;
    };
    let Ok(entry) = serde_json::from_str::<RefreshTokenBackoff>(&raw) else {
        return false;
    };
    entry.token_hash == refresh_token_hash_prefix(refresh_token)
        && now_unix_secs() < entry.until_unix_secs
}

fn record_refresh_token_backoff(store_dir: &Path, refresh_token: &str) {
    if refresh_token.is_empty() {
        return;
    }
    let _ = fs::create_dir_all(store_dir);
    let entry = RefreshTokenBackoff {
        token_hash: refresh_token_hash_prefix(refresh_token),
        until_unix_secs: now_unix_secs().saturating_add(AUTH_PERM_401_BACKOFF_SECS),
    };
    let Ok(data) = serde_json::to_string(&entry) else {
        return;
    };
    let path = store_dir.join(CLOUD_AUTH_BACKOFF_FILE);
    let tmp = store_dir.join(format!(
        "{CLOUD_AUTH_BACKOFF_FILE}.{}.{}.tmp",
        std::process::id(),
        TMP_FILE_COUNTER.fetch_add(1, Ordering::Relaxed)
    ));
    let mut opts = fs::OpenOptions::new();
    opts.write(true).create(true).truncate(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        opts.mode(0o600);
    }
    if let Ok(mut file) = opts.open(&tmp) {
        use std::io::Write;
        if file.write_all(data.as_bytes()).is_ok() && file.sync_all().is_ok() {
            let _ = fs::rename(&tmp, &path);
        } else {
            let _ = fs::remove_file(&tmp);
        }
    }
}

fn clear_refresh_token_backoff(store_dir: &Path) {
    let path = store_dir.join(CLOUD_AUTH_BACKOFF_FILE);
    if path.exists() {
        let _ = fs::remove_file(path);
    }
}

fn save_cloud_session_inner(
    store_dir: &Path,
    session: &mut CloudAuthSession,
    preserve_newer_disk_tokens: bool,
    already_locked: bool,
) -> Result<()> {
    const MAX_TRACKED_EVENT_KEYS: usize = 50_000;
    let _lock = if already_locked {
        None
    } else {
        Some(acquire_auth_lock(store_dir)?)
    };
    fs::create_dir_all(store_dir)?;
    let path = cloud_session_path(store_dir);
    if preserve_newer_disk_tokens
        && let Ok(Some(disk)) = load_cloud_session(store_dir)
        && disk.uid == session.uid
    {
        if !disk.refresh_token.is_empty() && disk.refresh_token != session.refresh_token {
            session.id_token = disk.id_token;
            session.refresh_token = disk.refresh_token;
        }
        session.last_pull_seq = session.last_pull_seq.max(disk.last_pull_seq);
        session.pushed_event_keys.extend(disk.pushed_event_keys);
    }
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
    let tmp_path = store_dir.join(format!(
        "{CLOUD_AUTH_FILE}.{}.{}.tmp",
        std::process::id(),
        TMP_FILE_COUNTER.fetch_add(1, Ordering::Relaxed)
    ));
    {
        use std::io::Write;
        let mut file = opts.open(&tmp_path)?;
        file.write_all(format!("{data}\n").as_bytes())?;
        file.sync_all()?;
    }
    fs::rename(&tmp_path, &path)?;
    if !preserve_newer_disk_tokens {
        clear_refresh_token_backoff(store_dir);
    }
    Ok(())
}

/// Saves a [`CloudAuthSession`] with private `0600` permissions on Unix.
///
/// # Errors
///
/// Returns [`VigillError`] on I/O or serialization failure.
pub fn save_cloud_session(store_dir: &Path, session: &CloudAuthSession) -> Result<()> {
    let mut copy = session.clone();
    save_cloud_session_inner(store_dir, &mut copy, false, false)
}

fn save_cloud_session_sync_state(store_dir: &Path, session: &mut CloudAuthSession) -> Result<()> {
    save_cloud_session_inner(store_dir, session, true, false)
}

/// Removes `cloud_auth.json` from `store_dir`, returning `true` if a session existed.
///
/// # Errors
///
/// Returns [`VigillError::Io`] on removal failure.
pub fn clear_cloud_session(store_dir: &Path) -> Result<bool> {
    clear_refresh_token_backoff(store_dir);
    let path = cloud_session_path(store_dir);
    if path.exists() {
        fs::remove_file(path)?;
        return Ok(true);
    }
    Ok(false)
}

fn percent_encode_query(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    for byte in input.bytes() {
        match byte {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                out.push(byte as char);
            }
            _ => {
                out.push('%');
                let hi = b"0123456789ABCDEF"[(byte >> 4) as usize];
                let lo = b"0123456789ABCDEF"[(byte & 0x0F) as usize];
                out.push(hi as char);
                out.push(lo as char);
            }
        }
    }
    out
}

/// Appends optional loopback callback metadata, PKCE S256 challenge, device info, and account-switch hint onto a Vigill Cloud auth URL.
#[must_use]
pub fn build_browser_auth_url(
    verification_url: &str,
    callback_url: Option<&str>,
    state: Option<&str>,
    code_challenge: Option<&str>,
    device_name: &str,
    platform: &str,
    switch_account: bool,
) -> String {
    let mut url = verification_url.to_owned();
    let mut sep = if url.contains('?') { '&' } else { '?' };
    let mut push_param = |k: &str, v: &str| {
        if v.is_empty() {
            return;
        }
        url.push(sep);
        sep = '&';
        url.push_str(k);
        url.push('=');
        url.push_str(&percent_encode_query(v));
    };
    if let Some(cb) = callback_url {
        push_param("callback", cb);
    }
    if let Some(st) = state {
        push_param("state", st);
    }
    if let Some(ch) = code_challenge {
        push_param("code_challenge", ch);
        push_param("code_challenge_method", "S256");
    }
    push_param("device", device_name);
    push_param("platform", platform);
    if switch_account {
        push_param("switch", "1");
    }
    url
}

/// Attempts to open `url` in the user's default browser without blocking.
///
/// Returns `true` if a platform launcher spawned successfully.
#[must_use]
pub fn open_browser_url(url: &str) -> bool {
    use std::process::{Command, Stdio};

    #[cfg(target_os = "macos")]
    {
        Command::new("open")
            .arg(url)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()
            .is_ok()
    }
    #[cfg(target_os = "windows")]
    {
        Command::new("cmd")
            .args(["/C", "start", "", url])
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()
            .is_ok()
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        let has_gui = std::env::var_os("DISPLAY").is_some_and(|v| !v.is_empty())
            || std::env::var_os("WAYLAND_DISPLAY").is_some_and(|v| !v.is_empty());
        if !has_gui {
            return false;
        }
        Command::new("xdg-open")
            .arg(url)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()
            .is_ok()
    }
}

/// Ephemeral non-blocking `127.0.0.1:0` loopback listener that lets the browser auth page wake up
/// the CLI instantly after approval (no tokens are ever sent in the callback URL).
pub struct LoopbackAuthCallback {
    listener: std::net::TcpListener,
    port: u16,
    state: String,
    allowed_origin: String,
}

fn extract_origin_from_url(url: &str) -> String {
    let trimmed = url.trim().trim_end_matches('/');
    if let Some((scheme, rest)) = trimmed.split_once("://") {
        let host = rest.split('/').next().unwrap_or("");
        if !host.is_empty() {
            return format!(
                "{}://{}",
                scheme.to_ascii_lowercase(),
                host.to_ascii_lowercase()
            );
        }
    }
    "https://vigill.dev".to_owned()
}

fn is_trusted_loopback_cors_origin(origin: &str, allowed_origin: &str) -> bool {
    let trimmed = origin.trim().trim_end_matches('/').to_ascii_lowercase();
    if trimmed.is_empty() {
        return false;
    }
    if trimmed == allowed_origin.trim_end_matches('/').to_ascii_lowercase() {
        return true;
    }
    if matches!(
        trimmed.as_str(),
        "https://vigill.dev" | "https://www.vigill.dev"
    ) {
        return true;
    }
    if let Some(rest) = trimmed
        .strip_prefix("http://127.0.0.1")
        .or_else(|| trimmed.strip_prefix("http://localhost"))
    {
        return rest.is_empty() || rest.starts_with(':');
    }
    false
}

fn extract_header_value(headers: &str, target: &str) -> Option<String> {
    for line in headers.lines() {
        if let Some((k, v)) = line.split_once(':')
            && k.trim().eq_ignore_ascii_case(target)
        {
            return Some(v.trim().to_owned());
        }
    }
    None
}

impl LoopbackAuthCallback {
    /// Binds a random localhost port allowing browser callbacks from `https://vigill.dev` and localhost.
    ///
    /// # Errors
    ///
    /// Returns [`VigillError::Io`] if binding `127.0.0.1:0` fails.
    pub fn bind() -> Result<Self> {
        Self::bind_for_origin("https://vigill.dev")
    }

    /// Binds a random localhost port and restricts browser CORS callbacks to `server_url`'s origin.
    ///
    /// # Errors
    ///
    /// Returns [`VigillError::Io`] if binding `127.0.0.1:0` fails.
    pub fn bind_for_origin(server_url: &str) -> Result<Self> {
        use rand_core::{OsRng, RngCore};
        let listener = std::net::TcpListener::bind("127.0.0.1:0")?;
        listener.set_nonblocking(true)?;
        let port = listener.local_addr()?.port();
        let mut bytes = [0u8; 16];
        OsRng.fill_bytes(&mut bytes);
        Ok(Self {
            listener,
            port,
            state: hex::encode(bytes),
            allowed_origin: extract_origin_from_url(server_url),
        })
    }

    /// Loopback callback URL passed to the browser auth page.
    #[must_use]
    pub fn callback_url(&self) -> String {
        format!("http://127.0.0.1:{}/callback", self.port)
    }

    /// Random CSRF `state` string expected on the callback query parameter.
    #[must_use]
    pub fn state(&self) -> &str {
        &self.state
    }

    /// Non-blocking check for a matching browser approval ping (`GET /callback?state=...`).
    #[must_use]
    pub fn check_notified(&self) -> bool {
        use std::io::{Read, Write};
        let Ok((mut stream, _)) = self.listener.accept() else {
            return false;
        };
        let _ = stream.set_nonblocking(false);
        let _ = stream.set_read_timeout(Some(Duration::from_millis(250)));
        let mut buf = [0u8; 2048];
        let n = stream.read(&mut buf).unwrap_or(0);
        let req = String::from_utf8_lossy(&buf[..n]);
        // Reject non-loopback Host headers (DNS-rebinding protection).
        let host_ok =
            extract_header_value(&req, "host").is_some_and(|h| is_allowed_loopback_host(&h));
        if !host_ok {
            let body = "Forbidden host";
            let resp = format!(
                "HTTP/1.1 403 Forbidden\r\nContent-Type: text/plain; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                body.len()
            );
            let _ = stream.write_all(resp.as_bytes());
            let _ = stream.flush();
            return false;
        }
        let origin_hdr = extract_header_value(&req, "origin");
        let cors_header = match origin_hdr.as_deref() {
            Some(o) if is_trusted_loopback_cors_origin(o, &self.allowed_origin) => {
                format!("Access-Control-Allow-Origin: {o}\r\nVary: Origin\r\n")
            }
            Some(_) => {
                let body = "Forbidden origin";
                let resp = format!(
                    "HTTP/1.1 403 Forbidden\r\nContent-Type: text/plain; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                    body.len()
                );
                let _ = stream.write_all(resp.as_bytes());
                let _ = stream.flush();
                return false;
            }
            None => String::new(),
        };
        let first_line = req.lines().next().unwrap_or_default();
        let target = first_line.split_whitespace().nth(1).unwrap_or_default();
        let query = target.split_once('?').map_or("", |(_, q)| q);
        let state_match = query.split('&').any(|pair| {
            pair.split_once('=').is_some_and(|(k, v)| {
                k == "state" && constant_time_eq(v.as_bytes(), self.state.as_bytes())
            })
        });
        let (status, body) = if state_match {
            (
                "200 OK",
                "<!doctype html><title>Vigill Connected</title><p>Device connected. You can close this tab.</p>",
            )
        } else {
            ("400 Bad Request", "Invalid state")
        };
        let resp = format!(
            "HTTP/1.1 {status}\r\nContent-Type: text/html; charset=utf-8\r\n{cors_header}Content-Length: {}\r\nConnection: close\r\n\r\n{body}",
            body.len()
        );
        let _ = stream.write_all(resp.as_bytes());
        let _ = stream.flush();
        state_match
    }

    /// Non-blocking accept that handles CORS preflight `OPTIONS` and receives the one-time
    /// PKCE authorization code (`CliCallbackCode`) posted by `/cli-connect` with constant-time
    /// CSRF `state` and loopback `Host` validation. Zero tokens are transmitted over localhost HTTP.
    #[must_use]
    pub fn poll_handoff(&self) -> Option<CliCallbackCode> {
        use std::io::{Read, Write};
        let Ok((mut stream, _)) = self.listener.accept() else {
            return None;
        };
        let _ = stream.set_nonblocking(false);
        let _ = stream.set_read_timeout(Some(Duration::from_millis(1000)));
        let _ = stream.set_write_timeout(Some(Duration::from_millis(1000)));
        let mut buf = Vec::new();
        let mut tmp = [0u8; 4096];
        let mut header_end = None;
        let mut content_len = 0usize;
        for _ in 0..8 {
            match stream.read(&mut tmp) {
                Ok(0) => break,
                Ok(n) => {
                    buf.extend_from_slice(&tmp[..n]);
                    if header_end.is_none()
                        && let Some(pos) = buf.windows(4).position(|w| w == b"\r\n\r\n")
                    {
                        header_end = Some(pos + 4);
                        let headers = String::from_utf8_lossy(&buf[..pos]);
                        for line in headers.lines() {
                            if let Some((k, v)) = line.split_once(':')
                                && k.trim().eq_ignore_ascii_case("content-length")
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
                Err(e) if e.kind() == std::io::ErrorKind::WouldBlock => continue,
                Err(_) => break,
            }
        }
        let req = String::from_utf8_lossy(&buf);
        // Reject non-loopback Host headers (DNS-rebinding protection).
        let host_ok =
            extract_header_value(&req, "host").is_some_and(|h| is_allowed_loopback_host(&h));
        if !host_ok {
            let body = "{\"error\":\"forbidden_host\"}";
            let resp = format!(
                "HTTP/1.1 403 Forbidden\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                body.len()
            );
            let _ = stream.write_all(resp.as_bytes());
            let _ = stream.flush();
            return None;
        }
        let origin_hdr = extract_header_value(&req, "origin");
        let cors_header = match origin_hdr.as_deref() {
            Some(o) if is_trusted_loopback_cors_origin(o, &self.allowed_origin) => {
                format!(
                    "Access-Control-Allow-Origin: {o}\r\nAccess-Control-Allow-Private-Network: true\r\nVary: Origin\r\n"
                )
            }
            Some(_) => {
                let body = "{\"error\":\"forbidden_origin\"}";
                let resp = format!(
                    "HTTP/1.1 403 Forbidden\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                    body.len()
                );
                let _ = stream.write_all(resp.as_bytes());
                let _ = stream.flush();
                return None;
            }
            None => String::new(),
        };
        let first_line = req.lines().next().unwrap_or_default();
        if first_line.starts_with("OPTIONS ") {
            let cors_resp = format!(
                "HTTP/1.1 204 No Content\r\n{cors_header}Access-Control-Allow-Methods: POST, GET, OPTIONS\r\nAccess-Control-Allow-Headers: Content-Type\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"
            );
            let _ = stream.write_all(cors_resp.as_bytes());
            let _ = stream.flush();
            return None;
        }

        if first_line.starts_with("POST ")
            && let Some(end) = header_end
        {
            let body_slice = &buf[end..buf.len().min(end + content_len)];
            if let Ok(payload) = serde_json::from_slice::<CliCallbackCode>(body_slice)
                && constant_time_eq(payload.state.as_bytes(), self.state.as_bytes())
                && payload.code.starts_with("vgc_")
            {
                let body = "{\"ok\":true}";
                let resp = format!(
                    "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\n{cors_header}Content-Length: {}\r\nConnection: close\r\n\r\n{body}",
                    body.len()
                );
                let _ = stream.write_all(resp.as_bytes());
                let _ = stream.flush();
                return Some(payload);
            }
        }

        let body = "{\"error\":\"invalid_handoff\"}";
        let resp = format!(
            "HTTP/1.1 400 Bad Request\r\nContent-Type: application/json\r\n{cors_header}Content-Length: {}\r\nConnection: close\r\n\r\n{body}",
            body.len()
        );
        let _ = stream.write_all(resp.as_bytes());
        let _ = stream.flush();
        None
    }
}

/// Exchanges a single-use PKCE authorization code for session tokens directly over HTTPS.
///
/// # Errors
///
/// Returns [`VigillError::Crypto`] when the server URL is insecure or the exchange fails.
pub fn exchange_cli_handoff_code(
    server_url: &str,
    code: &str,
    code_verifier: &str,
) -> Result<CliHandoffPayload> {
    let base = validate_cloud_server_url(server_url)?;
    let url = format!("{base}/api/v1/auth/cli-exchange");
    let resp = build_ureq_agent(DEFAULT_HTTP_TIMEOUT)
        .post(&url)
        .send_json(json!({
            "code": code,
            "codeVerifier": code_verifier,
        }))
        .map_err(|e| format_ureq_error("CLI authorization code exchange failed", e))?;
    resp.into_json()
        .map_err(|e| VigillError::Crypto(format!("invalid CLI exchange response: {e}")))
}

/// Opens `/cli-connect` in the user's browser for web-only authentication with PKCE S256,
/// awaits the one-time authorization code on loopback, and exchanges it over HTTPS.
///
/// # Errors
///
/// Returns [`VigillError::Crypto`] if the server URL is insecure, binding localhost fails,
/// browser sign-in times out, or the PKCE code exchange fails.
pub fn authenticate_via_browser(
    server_url: &str,
    device_name: &str,
    platform: &str,
    timeout_secs: u64,
    open_browser: bool,
    switch_account: bool,
) -> Result<CliHandoffPayload> {
    let base = validate_cloud_server_url(server_url)?;
    let callback = LoopbackAuthCallback::bind_for_origin(&base)
        .map_err(|e| VigillError::Crypto(format!("failed to start local auth callback: {e}")))?;
    let (code_verifier, code_challenge) = generate_pkce_pair();
    let connect_base = format!("{base}/cli-connect");
    let auth_url = build_browser_auth_url(
        &connect_base,
        Some(&callback.callback_url()),
        Some(callback.state()),
        Some(&code_challenge),
        device_name,
        platform,
        switch_account,
    );

    let opened = open_browser && open_browser_url(&auth_url);
    if opened {
        println!(
            "Opened your browser to sign in (no device code required).\nIf it did not open, visit:\n  {auth_url}"
        );
    } else {
        println!(
            "Open this URL in your browser to sign in (no device code required):\n  {auth_url}"
        );
    }

    let wait_secs = timeout_secs.max(10);
    let wait_label = if wait_secs % 60 == 0 {
        format!("{} min", wait_secs / 60)
    } else {
        format!("{wait_secs}s")
    };
    println!("Waiting up to {wait_label} for browser sign-in (Ctrl+C to cancel)...");

    let deadline = std::time::Instant::now() + Duration::from_secs(wait_secs);
    loop {
        if let Some(cb) = callback.poll_handoff() {
            return exchange_cli_handoff_code(&base, &cb.code, &code_verifier);
        }
        if std::time::Instant::now() >= deadline {
            return Err(VigillError::Crypto(
                "timed out waiting for browser sign-in".to_owned(),
            ));
        }
        std::thread::sleep(Duration::from_millis(80));
    }
}

/// Lists all vaults owned by the signed-in user along with plan vault quota.
///
/// # Errors
///
/// Returns [`VigillError`] on authentication or network failure.
pub fn fetch_cloud_vaults(
    store_dir: &Path,
    session: &mut CloudAuthSession,
) -> Result<CloudVaultsResponse> {
    let base = session.server_url.trim_end_matches('/').to_owned();
    let url = format!("{base}/api/v1/vaults");
    let val = authed_get_json(store_dir, session, &url)?;
    serde_json::from_value(val).map_err(VigillError::Json)
}

/// Creates a new encrypted vault on Vigill Cloud (enforces Free 1-vault limit -> 402 error).
///
/// # Errors
///
/// Returns [`VigillError`] on quota limit, invalid name, or network failure.
pub fn create_cloud_vault(
    store_dir: &Path,
    session: &mut CloudAuthSession,
    name: &str,
) -> Result<CloudVaultSummary> {
    let base = session.server_url.trim_end_matches('/').to_owned();
    let url = format!("{base}/api/v1/vaults");
    let body = json!({ "name": name.trim() });
    let val = authed_post_json_with_timeout(store_dir, session, &url, &body, DEFAULT_HTTP_TIMEOUT)?;
    let vault_val = val
        .get("vault")
        .cloned()
        .ok_or_else(|| VigillError::Crypto("missing vault object in response".to_owned()))?;
    serde_json::from_value(vault_val).map_err(VigillError::Json)
}

/// Deletes an encrypted vault on Vigill Cloud (cannot delete the user's last remaining vault).
///
/// # Errors
///
/// Returns [`VigillError`] on missing vault, last-vault guard, auth, or network failure.
pub fn delete_cloud_vault(
    store_dir: &Path,
    session: &mut CloudAuthSession,
    vault_id: &str,
) -> Result<Value> {
    let base = session.server_url.trim_end_matches('/').to_owned();
    let url = format!("{base}/api/v1/vaults/{}", percent_encode_query(vault_id));
    authed_delete_json(store_dir, session, &url)
}

/// Binds this device (1:1) and registers its `ML-KEM-768` + `X25519` public keys with `vault_id`.
///
/// # Errors
///
/// Returns [`VigillError`] on quota, missing vault, or network failure.
pub fn attach_device_to_vault(
    ledger: &MemoryLedger,
    session: &mut CloudAuthSession,
    vault_id: &str,
    device_name: &str,
    platform: &str,
) -> Result<VaultAttachResponse> {
    let base = session.server_url.trim_end_matches('/').to_owned();
    let url = format!(
        "{base}/api/v1/vaults/{}/attach",
        percent_encode_query(vault_id)
    );
    let body = json!({
        "deviceName": device_name,
        "platform": platform,
        "keyFingerprint": ledger.key_fingerprint(),
        "pqcAlgorithm": PQC_ALGORITHM,
        "pqcPubkeyHex": ledger.pqc_key().encaps_key_hex(),
        "x25519PubkeyHex": ledger.x25519_public_hex(),
    });
    let val = authed_post_json_with_timeout(
        ledger.store_dir(),
        session,
        &url,
        &body,
        DEFAULT_HTTP_TIMEOUT,
    )?;
    let parsed: VaultAttachResponse = serde_json::from_value(val)?;
    session.device_id.clone_from(&parsed.device_id);
    session.id_token.clone_from(&parsed.id_token);
    session.refresh_token.clone_from(&parsed.refresh_token);
    if !parsed.api_key.is_empty() {
        session.api_key.clone_from(&parsed.api_key);
    }
    session.vault_id.clone_from(&parsed.vault.vault_id);
    session.vault_name.clone_from(&parsed.vault.name);
    if !parsed.plan.is_empty() {
        session.plan.clone_from(&parsed.plan);
    }
    if parsed.max_vaults > 0 {
        session.max_vaults = parsed.max_vaults;
    }
    session.pqc_algorithm = PQC_ALGORITHM.to_owned();
    session.pqc_fingerprint = ledger.pqc_fingerprint();
    session.vault_peers.clone_from(&parsed.peer_keys);
    Ok(parsed)
}

/// Persists a PQC-encrypted at-rest snapshot of the bound vault under `<store_dir>/vaults/<vault_id>.pqc.enc`.
///
/// # Errors
///
/// Returns [`VigillError`] on encryption or filesystem I/O error.
pub fn write_vault_at_rest_snapshot(
    ledger: &MemoryLedger,
    vault_id: &str,
    payload: &[u8],
) -> Result<PathBuf> {
    let dir = ledger.store_dir().join("vaults");
    fs::create_dir_all(&dir)?;
    let safe_id: String = vault_id
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '_' || *c == '-')
        .collect();
    let filename = if safe_id.is_empty() {
        "default.pqc.enc".to_owned()
    } else {
        format!("{safe_id}.pqc.enc")
    };
    let path = dir.join(filename);
    let context = format!("vault:{vault_id}");
    let envelope = encrypt_at_rest_pqc(ledger.pqc_key(), ledger.operator_key(), &context, payload)?;
    let data = serde_json::to_string_pretty(&envelope)?;
    let mut opts = fs::OpenOptions::new();
    opts.write(true).create(true).truncate(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        opts.mode(0o600);
    }
    use std::io::Write;
    let mut file = opts.open(&path)?;
    file.write_all(data.as_bytes())?;
    file.sync_all()?;
    Ok(path)
}

/// Runs the seamless zero-code browser login flow (opens `/cli-connect` and awaits loopback POST).
///
/// # Errors
///
/// Returns [`VigillError::Crypto`] on HTTP, protocol, or timeout failure.
pub fn login_via_browser(
    server_url: &str,
    device_name: &str,
    platform: &str,
    key_fingerprint: &str,
    timeout_secs: u64,
    open_browser: bool,
    switch_account: bool,
) -> Result<CloudAuthSession> {
    let handoff = authenticate_via_browser(
        server_url,
        device_name,
        platform,
        timeout_secs,
        open_browser,
        switch_account,
    )?;
    let (vault_id, vault_name) = handoff
        .vaults
        .first()
        .map(|v| (v.vault_id.clone(), v.name.clone()))
        .unwrap_or_default();
    Ok(CloudAuthSession {
        server_url: server_url.trim_end_matches('/').to_owned(),
        uid: handoff.uid,
        email: handoff.email,
        device_id: "cli".to_owned(),
        id_token: handoff.id_token,
        refresh_token: handoff.refresh_token,
        api_key: if handoff.api_key.is_empty() {
            "vigill-edge".to_owned()
        } else {
            handoff.api_key
        },
        key_fingerprint: key_fingerprint.to_owned(),
        last_pull_seq: 0,
        pushed_event_keys: BTreeSet::new(),
        vault_id,
        vault_name,
        plan: handoff.plan,
        max_vaults: handoff.max_vaults,
        pqc_algorithm: PQC_ALGORITHM.to_owned(),
        pqc_fingerprint: String::new(),
        vault_peers: Vec::new(),
    })
}

enum RefreshFailure {
    InProgress409,
    Permanent401(String),
    Other(VigillError),
}

/// Refreshes the Vigill Cloud access token via `POST <server_url>/api/v1/auth/refresh`.
///
/// # Errors
///
/// Returns [`VigillError::Crypto`] if token refresh fails.
pub fn refresh_id_token(session: &mut CloudAuthSession) -> Result<()> {
    match refresh_id_token_classified(session, DEFAULT_HTTP_TIMEOUT) {
        Ok(()) => Ok(()),
        Err(RefreshFailure::InProgress409) => Err(VigillError::Crypto(
            "token refresh failed: concurrent refresh in progress (409)".to_owned(),
        )),
        Err(RefreshFailure::Permanent401(msg)) => Err(VigillError::Crypto(msg)),
        Err(RefreshFailure::Other(err)) => Err(err),
    }
}

fn refresh_id_token_classified(
    session: &mut CloudAuthSession,
    timeout: Duration,
) -> std::result::Result<(), RefreshFailure> {
    let base = validate_cloud_server_url(&session.server_url).map_err(RefreshFailure::Other)?;
    let url = format!("{base}/api/v1/auth/refresh");
    let resp = match build_ureq_agent(timeout).post(&url).send_json(json!({
        "refreshToken": session.refresh_token.as_str(),
    })) {
        Ok(resp) => resp,
        Err(ureq::Error::Status(409, _)) => return Err(RefreshFailure::InProgress409),
        Err(ureq::Error::Status(401, resp)) => {
            let detail = resp.into_string().unwrap_or_default();
            let msg = if detail.is_empty() {
                "token refresh failed: 401 Unauthorized".to_owned()
            } else {
                format!("token refresh failed: 401 {detail}")
            };
            return Err(RefreshFailure::Permanent401(msg));
        }
        Err(e) => {
            return Err(RefreshFailure::Other(VigillError::Crypto(format!(
                "token refresh failed: {e}"
            ))));
        }
    };
    let val: Value = resp.into_json().map_err(|e| {
        RefreshFailure::Other(VigillError::Crypto(format!(
            "invalid token refresh response: {e}"
        )))
    })?;
    let new_id = val
        .get("idToken")
        .or_else(|| val.get("id_token"))
        .and_then(Value::as_str)
        .ok_or_else(|| {
            RefreshFailure::Other(VigillError::Crypto(
                "missing id_token in refresh response".to_owned(),
            ))
        })?;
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

fn refresh_session_locked(
    store_dir: &Path,
    session: &mut CloudAuthSession,
    timeout: Duration,
) -> Result<()> {
    if is_refresh_token_backed_off(store_dir, &session.refresh_token) {
        return Err(VigillError::Crypto(
            "token refresh failed: refresh token previously rejected (401); sign in again with `vigill login`".to_owned(),
        ));
    }
    let stale_id = session.id_token.clone();
    let stale_ref = session.refresh_token.clone();
    let _lock = acquire_auth_lock(store_dir)?;
    if let Ok(Some(disk)) = load_cloud_session(store_dir)
        && disk.uid == session.uid
        && (disk.refresh_token != stale_ref || disk.id_token != stale_id)
    {
        session.id_token = disk.id_token;
        session.refresh_token = disk.refresh_token;
        return Ok(());
    }
    if is_refresh_token_backed_off(store_dir, &session.refresh_token) {
        return Err(VigillError::Crypto(
            "token refresh failed: refresh token previously rejected (401); sign in again with `vigill login`".to_owned(),
        ));
    }
    match refresh_id_token_classified(session, timeout) {
        Ok(()) => {
            save_cloud_session_inner(store_dir, session, false, true)?;
            Ok(())
        }
        Err(RefreshFailure::InProgress409) => {
            std::thread::sleep(Duration::from_millis(200));
            if let Ok(Some(disk)) = load_cloud_session(store_dir)
                && disk.uid == session.uid
                && (disk.refresh_token != stale_ref || disk.id_token != stale_id)
            {
                session.id_token = disk.id_token;
                session.refresh_token = disk.refresh_token;
                return Ok(());
            }
            Err(VigillError::Crypto(
                "concurrent token refresh in progress".to_owned(),
            ))
        }
        Err(RefreshFailure::Permanent401(msg)) => {
            record_refresh_token_backoff(store_dir, &stale_ref);
            Err(VigillError::Crypto(msg))
        }
        Err(RefreshFailure::Other(err)) => Err(err),
    }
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
    let base = session.server_url.trim_end_matches('/').to_owned();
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

    let bundle = if !session.vault_id.is_empty() {
        encrypt_events_pqc(
            ledger.operator_key(),
            ledger.pqc_key(),
            &session.vault_id,
            &session.vault_peers,
            &pending,
        )?
    } else {
        encrypt_events(ledger.operator_key(), &pending)?
    };
    let serialized = serde_json::to_string(&bundle)?;
    let bundle_digest = blake3::hash(serialized.as_bytes()).to_hex()[..32].to_owned();

    if !session.vault_id.is_empty() {
        let _ = write_vault_at_rest_snapshot(ledger, &session.vault_id, serialized.as_bytes());
    }

    let telemetry =
        collect_zero_plaintext_telemetry(ledger, dirs::home_dir().as_deref(), None, false);
    let base = session.server_url.trim_end_matches('/').to_owned();
    let url = format!("{base}/api/v1/sync/push");
    let mut body = json!({
        "deviceId": session.device_id,
        "eventCount": pending.len(),
        "bundleDigest": bundle_digest,
        "bundle": bundle,
        "telemetry": telemetry,
    });
    if !session.vault_id.is_empty() {
        body["vaultId"] = Value::String(session.vault_id.clone());
    }
    let resp_val =
        authed_post_json_with_timeout(ledger.store_dir(), session, &url, &body, timeout)?;
    if let Some(peers_val) = resp_val.get("peerKeys")
        && let Ok(peers) = serde_json::from_value::<Vec<PqcPeerPublicKey>>(peers_val.clone())
    {
        session.vault_peers = peers;
    }

    for ev in &pending {
        session.pushed_event_keys.insert(ev.canonical_key());
    }
    save_cloud_session_sync_state(ledger.store_dir(), session)?;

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
    let base = session.server_url.trim_end_matches('/').to_owned();
    let mut url = format!("{base}/api/v1/sync/pull?since={}", session.last_pull_seq);
    if !session.device_id.is_empty() {
        url.push_str(&format!("&deviceId={}", session.device_id));
    }
    if !session.vault_id.is_empty() {
        url.push_str(&format!(
            "&vaultId={}",
            percent_encode_query(&session.vault_id)
        ));
    }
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
            let mut events = decrypt_events_pqc(ledger.operator_key(), ledger.pqc_key(), &bundle)?;
            all_incoming.append(&mut events);
        }
    }

    let mut session_dirty = false;
    if let Some(peers_val) = val.get("peerKeys")
        && let Ok(peers) = serde_json::from_value::<Vec<PqcPeerPublicKey>>(peers_val.clone())
        && peers != session.vault_peers
    {
        session.vault_peers = peers;
        session_dirty = true;
    }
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
        save_cloud_session_sync_state(ledger.store_dir(), session)?;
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
        .name("vigill-cloud-push".to_owned())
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
        ureq::Error::Status(402, resp) => {
            if let Ok(val) = resp.into_json::<Value>() {
                let msg = val
                    .get("message")
                    .or_else(|| val.get("error"))
                    .and_then(Value::as_str)
                    .unwrap_or(
                        "Upgrade to Pro to unlock cross-device E2EE sync and unlimited memories.",
                    );
                let upgrade_url = val
                    .get("upgradeUrl")
                    .and_then(Value::as_str)
                    .unwrap_or("https://vigill.dev/pricing?ref=cli-sync")
                    .to_owned();
                let limit =
                    usize::try_from(val.get("maxBundles").and_then(Value::as_u64).unwrap_or(100))
                        .unwrap_or(100);
                return VigillError::QuotaExceeded {
                    used: limit,
                    limit,
                    upgrade_url,
                    message: msg.to_owned(),
                };
            }
            VigillError::QuotaExceeded {
                used: 100,
                limit: 100,
                upgrade_url: "https://vigill.dev/pricing?ref=cli-sync".to_owned(),
                message: "Upgrade to Pro to unlock cross-device E2EE sync and unlimited memories."
                    .to_owned(),
            }
        }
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

/// Returns `true` when the account plan permits cross-device post-quantum E2EE cloud sync.
#[must_use]
pub fn plan_allows_cloud_sync(plan: &str) -> bool {
    matches!(
        plan.trim().to_ascii_lowercase().as_str(),
        "pro" | "plus" | "team"
    )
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
    validate_cloud_server_url(url)?;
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
            refresh_session_locked(store_dir, session, timeout)?;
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
    validate_cloud_server_url(url)?;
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
            refresh_session_locked(store_dir, session, timeout)?;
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

fn authed_delete_json(
    store_dir: &Path,
    session: &mut CloudAuthSession,
    url: &str,
) -> Result<Value> {
    authed_delete_json_with_timeout(store_dir, session, url, DEFAULT_HTTP_TIMEOUT)
}

fn authed_delete_json_with_timeout(
    store_dir: &Path,
    session: &mut CloudAuthSession,
    url: &str,
    timeout: Duration,
) -> Result<Value> {
    validate_cloud_server_url(url)?;
    let agent = build_ureq_agent(timeout);
    let first = agent
        .delete(url)
        .set("Authorization", &format!("Bearer {}", session.id_token))
        .call();
    match first {
        Ok(resp) => resp
            .into_json()
            .map_err(|e| VigillError::Crypto(format!("invalid JSON from {url}: {e}"))),
        Err(ureq::Error::Status(401, _)) => {
            refresh_session_locked(store_dir, session, timeout)?;
            let retry = agent
                .delete(url)
                .set("Authorization", &format!("Bearer {}", session.id_token))
                .call()
                .map_err(|e| format_ureq_error("cloud DELETE failed", e))?;
            retry
                .into_json()
                .map_err(|e| VigillError::Crypto(format!("invalid JSON from {url}: {e}")))
        }
        Err(e) => Err(format_ureq_error("cloud DELETE failed", e)),
    }
}

/// Peer device public keys & ADK wrap status returned by Vigill Cloud single-account endpoints.
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct CloudPeerDevice {
    /// Cloud device identifier (`dev_...`).
    #[serde(default)]
    pub device_id: String,
    /// Human-readable device label.
    #[serde(default)]
    pub device_name: String,
    /// 16-hex-char Ed25519 verifying key fingerprint.
    #[serde(default)]
    pub key_fingerprint: String,
    /// 64-hex-char Ed25519 public verifying key used to authenticate synced file signatures.
    #[serde(default)]
    pub ed25519_pubkey_hex: String,
    /// 2368-hex-char `ML-KEM-768` encapsulation key.
    #[serde(default)]
    pub pqc_pubkey_hex: String,
    /// 64-hex-char `X25519` static public key.
    #[serde(default)]
    pub x25519_pubkey_hex: String,
    /// `true` when this active peer device needs an `ML-KEM-768` wrapped ADK from an existing device.
    #[serde(default)]
    pub needs_adk_wrap: bool,
}

/// Response returned by single-account device registration / CLI login / CLI register.
#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BrainDeviceAuthResponse {
    /// User UID (present on direct login/register).
    #[serde(default)]
    pub uid: String,
    /// User email (present on direct login/register).
    #[serde(default)]
    pub email: String,
    /// Registered/updated cloud device ID.
    pub device_id: String,
    /// Registered device name.
    pub device_name: String,
    /// Active plan tier (`free`, `pro`, `team`).
    #[serde(default)]
    pub plan: String,
    /// Maximum active devices allowed on `plan`.
    #[serde(default)]
    pub max_devices: u64,
    /// Short-lived JWT access token.
    pub id_token: String,
    /// Rotatable refresh token bound to `device_id`.
    pub refresh_token: String,
    /// Relay provider tag.
    #[serde(default)]
    pub api_key: String,
    /// Active peer devices on this single account.
    #[serde(default)]
    pub peer_devices: Vec<CloudPeerDevice>,
    /// `ML-KEM-768 + X25519` wrapped Account Data Key for this device, if present.
    #[serde(default)]
    pub wrapped_adk_json: String,
    /// Printable recovery-key wrapped Account Data Key, if uploaded.
    #[serde(default)]
    pub recovery_adk_json: String,
    /// Password wrapped Account Data Key, if uploaded.
    #[serde(default)]
    pub password_adk_json: String,
}

/// Registers or reactivates this physical machine (deduplicated by `machine_id_hash`) after
/// seamless browser sign-in.
///
/// # Errors
///
/// Returns [`VigillError`] on device cap, auth, or network failure.
pub fn register_device_after_handoff(
    brain: &crate::brain::BrainStore,
    session: &mut CloudAuthSession,
    device_name: &str,
    platform: &str,
) -> Result<BrainDeviceAuthResponse> {
    let machine_id_hash = crate::security::compute_machine_id_hash();
    let base = validate_cloud_server_url(&session.server_url)?;
    let url = format!("{base}/api/v1/devices/register");
    let body = json!({
        "deviceName": device_name,
        "platform": platform,
        "machineIdHash": machine_id_hash,
        "keyFingerprint": brain.key_fingerprint(),
        "ed25519PubkeyHex": brain.verifying_key_hex(),
        "pqcAlgorithm": PQC_ALGORITHM,
        "pqcPubkeyHex": brain.pqc_key().encaps_key_hex(),
        "x25519PubkeyHex": brain.x25519_public_hex(),
    });
    let val = authed_post_json_with_timeout(
        brain.store_dir(),
        session,
        &url,
        &body,
        DEFAULT_HTTP_TIMEOUT,
    )?;
    let parsed: BrainDeviceAuthResponse = serde_json::from_value(val)?;
    apply_brain_auth_to_session(brain, session, &parsed, &machine_id_hash);
    Ok(parsed)
}

fn apply_brain_auth_to_session(
    brain: &crate::brain::BrainStore,
    session: &mut CloudAuthSession,
    resp: &BrainDeviceAuthResponse,
    _machine_id_hash: &str,
) {
    session.device_id.clone_from(&resp.device_id);
    session.id_token.clone_from(&resp.id_token);
    session.refresh_token.clone_from(&resp.refresh_token);
    if !resp.api_key.is_empty() {
        session.api_key.clone_from(&resp.api_key);
    }
    if !resp.plan.is_empty() {
        session.plan.clone_from(&resp.plan);
    }
    if resp.max_devices > 0 {
        session.max_vaults = resp.max_devices;
    }
    session.key_fingerprint = brain.key_fingerprint();
    session.pqc_algorithm = PQC_ALGORITHM.to_owned();
    session.pqc_fingerprint = brain.pqc_fingerprint();
    session.vault_peers = resp
        .peer_devices
        .iter()
        .map(|p| PqcPeerPublicKey {
            device_id: p.device_id.clone(),
            device_name: p.device_name.clone(),
            device_fingerprint: if p.ed25519_pubkey_hex.is_empty() {
                p.key_fingerprint.clone()
            } else {
                p.ed25519_pubkey_hex.clone()
            },
            pqc_algorithm: if p.needs_adk_wrap {
                "needs-wrap".to_owned()
            } else {
                PQC_ALGORITHM.to_owned()
            },
            pqc_pubkey_hex: p.pqc_pubkey_hex.clone(),
            x25519_pubkey_hex: p.x25519_pubkey_hex.clone(),
        })
        .collect();
}

/// Inputs for [`ensure_local_adk`] resolving or initializing the account's single E2EE key.
#[derive(Debug, Clone, Copy, Default)]
pub struct EnsureAdkRequest<'a> {
    /// Device-specific `ML-KEM-768 + X25519` wrapped ADK returned by the server, if any.
    pub wrapped_adk_json: &'a str,
    /// Printable recovery-key wrapped ADK returned by the server, if any.
    pub recovery_adk_json: &'a str,
    /// Password-wrapped ADK returned by the server, if any.
    pub password_adk_json: &'a str,
    /// Login/signup password (used to unwrap or create `password_adk_json`).
    pub password: Option<&'a str>,
    /// User-supplied printable recovery key (`VGL-...`), if any.
    pub recovery_key: Option<&'a str>,
    /// Force-generate a fresh ADK and wipe remote ciphertext.
    pub reset_cloud_key: bool,
}

/// Result returned by [`ensure_local_adk`].
#[derive(Debug)]
pub enum AdkResolution {
    /// Account Data Key is saved locally at `<store_dir>/account_adk.key` and ready for sync.
    Ready {
        /// Unlocked 256-bit account data key.
        adk: crate::security::AccountDataKey,
        /// Newly generated printable recovery key to display once to the user, if minted.
        new_recovery_key: Option<String>,
    },
    /// Account already has an ADK, but this 2nd device logged in via browser without a password
    /// or recovery key and awaits automatic peer `ML-KEM-768` wrap from an online device.
    PendingPeerWrap,
}

fn self_wrap_and_upload_adk(
    brain: &crate::brain::BrainStore,
    session: &mut CloudAuthSession,
    adk: &crate::security::AccountDataKey,
) {
    if session.device_id.is_empty() || session.device_id == "cli" {
        return;
    }
    let Ok(wrapped) = adk.wrap_for_device_pqc(
        &brain.pqc_key().encaps_key_hex(),
        &brain.x25519_public_hex(),
        &session.uid,
    ) else {
        return;
    };
    let Ok(wrapped_json) = serde_json::to_string(&wrapped) else {
        return;
    };
    let base = session.server_url.trim_end_matches('/').to_owned();
    let url = format!(
        "{base}/api/v1/devices/{}/wrap-adk",
        percent_encode_query(&session.device_id)
    );
    let _ = authed_post_json_with_timeout(
        brain.store_dir(),
        session,
        &url,
        &json!({ "wrappedAdkJson": wrapped_json }),
        Duration::from_secs(5),
    );
}

/// Ensures this machine has the account's single [`crate::security::AccountDataKey`] saved locally
/// at `<store_dir>/account_adk.key`, self-wraps it for this device when missing on the server,
/// and returns [`AdkResolution::PendingPeerWrap`] for 2nd-device browser logins awaiting peer wrap.
///
/// # Errors
///
/// Returns [`VigillError::Crypto`] when a provided password/recovery key fails to unwrap the ADK
/// or key persistence fails.
pub fn ensure_local_adk(
    brain: &crate::brain::BrainStore,
    session: &mut CloudAuthSession,
    req: EnsureAdkRequest<'_>,
) -> Result<AdkResolution> {
    let adk_path = brain.store_dir().join(crate::security::ACCOUNT_ADK_FILE);
    let make_self_wrap_json = |adk: &crate::security::AccountDataKey| -> Option<String> {
        let wrapped = adk
            .wrap_for_device_pqc(
                &brain.pqc_key().encaps_key_hex(),
                &brain.x25519_public_hex(),
                &session.uid,
            )
            .ok()?;
        serde_json::to_string(&wrapped).ok()
    };

    if !req.reset_cloud_key
        && let Some(existing) = crate::security::AccountDataKey::load(&adk_path)?
    {
        if req.recovery_adk_json.is_empty()
            || (req.password.is_some() && req.password_adk_json.is_empty())
        {
            let rec_key = crate::security::AccountDataKey::generate_recovery_key();
            let norm = crate::security::AccountDataKey::normalize_recovery_key(&rec_key);
            let rec_env = existing.wrap_with_secret(&norm, &session.uid)?;
            let pw_env = match req.password.filter(|p| !p.is_empty()) {
                Some(p) if req.password_adk_json.is_empty() => {
                    Some(existing.wrap_with_secret(p, &session.uid)?)
                }
                _ => None,
            };
            let self_wrapped = req
                .wrapped_adk_json
                .trim()
                .is_empty()
                .then(|| make_self_wrap_json(&existing))
                .flatten();
            let _ = upload_account_adk(
                brain.store_dir(),
                session,
                req.recovery_adk_json.is_empty().then_some(&rec_env),
                pw_env.as_ref(),
                self_wrapped.as_deref(),
                false,
            );
            if req.wrapped_adk_json.trim().is_empty() {
                self_wrap_and_upload_adk(brain, session, &existing);
            }
            return Ok(AdkResolution::Ready {
                adk: existing,
                new_recovery_key: req.recovery_adk_json.is_empty().then_some(rec_key),
            });
        }
        if req.wrapped_adk_json.trim().is_empty() {
            self_wrap_and_upload_adk(brain, session, &existing);
        }
        return Ok(AdkResolution::Ready {
            adk: existing,
            new_recovery_key: None,
        });
    }

    if !req.reset_cloud_key && !req.wrapped_adk_json.trim().is_empty() {
        let wrapped: crate::security::PqcWrappedAdk = serde_json::from_str(req.wrapped_adk_json)?;
        let adk = crate::security::AccountDataKey::unwrap_for_device_pqc(
            brain.pqc_key(),
            brain.operator_key(),
            &wrapped,
            &session.uid,
        )?;
        adk.save(&adk_path)?;
        return Ok(AdkResolution::Ready {
            adk,
            new_recovery_key: None,
        });
    }

    if !req.reset_cloud_key
        && let Some(pw) = req.password.filter(|p| !p.is_empty())
        && !req.password_adk_json.trim().is_empty()
    {
        let wrapped: crate::security::SecretWrappedAdk =
            serde_json::from_str(req.password_adk_json)?;
        let adk = crate::security::AccountDataKey::unwrap_with_secret(pw, &session.uid, &wrapped)?;
        adk.save(&adk_path)?;
        self_wrap_and_upload_adk(brain, session, &adk);
        return Ok(AdkResolution::Ready {
            adk,
            new_recovery_key: None,
        });
    }

    if !req.reset_cloud_key
        && let Some(rk) = req.recovery_key.filter(|k| !k.trim().is_empty())
        && !req.recovery_adk_json.trim().is_empty()
    {
        let wrapped: crate::security::SecretWrappedAdk =
            serde_json::from_str(req.recovery_adk_json)?;
        let norm = crate::security::AccountDataKey::normalize_recovery_key(rk);
        let adk =
            crate::security::AccountDataKey::unwrap_with_secret(&norm, &session.uid, &wrapped)?;
        adk.save(&adk_path)?;
        self_wrap_and_upload_adk(brain, session, &adk);
        return Ok(AdkResolution::Ready {
            adk,
            new_recovery_key: None,
        });
    }

    let server_has_adk = !req.recovery_adk_json.trim().is_empty()
        || !req.password_adk_json.trim().is_empty()
        || !req.wrapped_adk_json.trim().is_empty();
    if !req.reset_cloud_key && server_has_adk {
        if req.recovery_key.is_some_and(|k| !k.trim().is_empty())
            || req.password.is_some_and(|p| !p.is_empty())
        {
            return Err(VigillError::Crypto(
                "could not unlock the account encryption key with the provided credentials. Verify your recovery key or password, keep another synced device online to auto-wrap this device, or pass --reset-cloud-key to start fresh."
                    .to_owned(),
            ));
        }
        return Ok(AdkResolution::PendingPeerWrap);
    }

    // Fresh account (or explicit --reset-cloud-key): generate ADK, wrap recovery + optional password + self device.
    let adk = crate::security::AccountDataKey::generate();
    let rec_key = crate::security::AccountDataKey::generate_recovery_key();
    let norm = crate::security::AccountDataKey::normalize_recovery_key(&rec_key);
    let rec_env = adk.wrap_with_secret(&norm, &session.uid)?;
    let pw_env = match req.password.filter(|p| !p.is_empty()) {
        Some(p) => Some(adk.wrap_with_secret(p, &session.uid)?),
        None => None,
    };
    let self_wrapped = make_self_wrap_json(&adk);
    upload_account_adk(
        brain.store_dir(),
        session,
        Some(&rec_env),
        pw_env.as_ref(),
        self_wrapped.as_deref(),
        req.reset_cloud_key,
    )?;
    self_wrap_and_upload_adk(brain, session, &adk);
    adk.save(&adk_path)?;
    Ok(AdkResolution::Ready {
        adk,
        new_recovery_key: Some(rec_key),
    })
}

fn upload_account_adk(
    store_dir: &Path,
    session: &mut CloudAuthSession,
    recovery_adk: Option<&crate::security::SecretWrappedAdk>,
    password_adk: Option<&crate::security::SecretWrappedAdk>,
    self_wrapped_adk_json: Option<&str>,
    force: bool,
) -> Result<()> {
    let base = session.server_url.trim_end_matches('/').to_owned();
    let url = format!("{base}/api/v1/account/adk");
    let mut body = json!({ "force": force });
    if let Some(r) = recovery_adk {
        body["recoveryAdkJson"] = Value::String(serde_json::to_string(r)?);
    }
    if let Some(p) = password_adk {
        body["passwordAdkJson"] = Value::String(serde_json::to_string(p)?);
    }
    if let Some(sw) = self_wrapped_adk_json
        && !session.device_id.is_empty()
        && session.device_id != "cli"
    {
        body["deviceId"] = Value::String(session.device_id.clone());
        body["selfWrappedAdkJson"] = Value::String(sw.to_owned());
    }
    let agent = build_ureq_agent(DEFAULT_HTTP_TIMEOUT);
    let first = agent
        .put(&url)
        .set("Authorization", &format!("Bearer {}", session.id_token))
        .send_json(body.clone());
    match first {
        Ok(_) => Ok(()),
        Err(ureq::Error::Status(401, _)) => {
            refresh_session_locked(store_dir, session, DEFAULT_HTTP_TIMEOUT)?;
            agent
                .put(&url)
                .set("Authorization", &format!("Bearer {}", session.id_token))
                .send_json(body)
                .map_err(|e| format_ureq_error("upload ADK backup failed", e))?;
            Ok(())
        }
        Err(e) => Err(format_ureq_error("upload ADK backup failed", e)),
    }
}

/// Automatically wraps our local ADK for any active peer device that lacks `wrapped_adk_json`.
fn maybe_wrap_pending_peers(
    store_dir: &Path,
    session: &mut CloudAuthSession,
    adk: &crate::security::AccountDataKey,
    peers: &[CloudPeerDevice],
) {
    let base = session.server_url.trim_end_matches('/').to_owned();
    for peer in peers {
        if !peer.needs_adk_wrap
            || peer.device_id.is_empty()
            || peer.device_id == session.device_id
            || peer.pqc_pubkey_hex.is_empty()
            || peer.x25519_pubkey_hex.is_empty()
        {
            continue;
        }
        let Ok(wrapped) =
            adk.wrap_for_device_pqc(&peer.pqc_pubkey_hex, &peer.x25519_pubkey_hex, &session.uid)
        else {
            continue;
        };
        let Ok(wrapped_json) = serde_json::to_string(&wrapped) else {
            continue;
        };
        let url = format!(
            "{base}/api/v1/devices/{}/wrap-adk",
            percent_encode_query(&peer.device_id)
        );
        let _ = authed_post_json_with_timeout(
            store_dir,
            session,
            &url,
            &json!({ "wrappedAdkJson": wrapped_json }),
            Duration::from_secs(5),
        );
    }
}

/// Collects zero-plaintext aggregate counters from [`crate::brain::BrainStore`].
#[must_use]
pub fn collect_brain_telemetry(
    brain: &crate::brain::BrainStore,
    home: Option<&Path>,
    force_daemon_running: bool,
) -> ZeroPlaintextTelemetry {
    let counts = brain.telemetry_counts();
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

    ZeroPlaintextTelemetry {
        cli_version: env!("CARGO_PKG_VERSION").to_owned(),
        daemon_running,
        harnesses,
        active_capsules: counts.active_notes,
        cold_capsules: counts.archive_notes,
        dead_ends_count: counts.dead_ends_count,
        ast_green: counts.pinned_count,
        ast_drifted: counts.inbox_notes,
        ast_orphaned: 0,
        secrets_scrubbed: counts.secrets_scrubbed,
        auto_invariants: counts.pinned_count,
        recalls_total: counts.recalls_total,
    }
}

/// Sends a zero-plaintext heartbeat from [`crate::brain::BrainStore`] to Vigill Cloud.
///
/// # Errors
///
/// Returns [`VigillError`] on HTTP, auth, or timeout failure.
pub fn send_brain_heartbeat(
    brain: &crate::brain::BrainStore,
    session: &mut CloudAuthSession,
    home: Option<&Path>,
    timeout: Duration,
) -> Result<()> {
    let telemetry = collect_brain_telemetry(brain, home, true);
    let base = session.server_url.trim_end_matches('/').to_owned();
    let url = format!("{base}/api/v1/devices/{}/heartbeat", session.device_id);
    let _ = authed_post_json_with_timeout(
        brain.store_dir(),
        session,
        &url,
        &json!({ "telemetry": telemetry }),
        timeout,
    )?;
    Ok(())
}

/// Probes whether `session` and its `device_id` remain registered and active on Vigill Cloud.
pub fn check_brain_session_health(
    brain: &crate::brain::BrainStore,
    session: &mut CloudAuthSession,
    home: Option<&Path>,
    timeout: Duration,
) -> CloudSessionHealth {
    let telemetry = collect_brain_telemetry(brain, home, true);
    let base = session.server_url.trim_end_matches('/').to_owned();
    let url = format!("{base}/api/v1/devices/{}/heartbeat", session.device_id);
    let body = json!({ "telemetry": telemetry });
    let agent = build_ureq_agent(timeout);
    match agent
        .post(&url)
        .set("Authorization", &format!("Bearer {}", session.id_token))
        .send_json(body.clone())
    {
        Ok(_) => CloudSessionHealth::Active,
        Err(ureq::Error::Status(401, _)) => {
            if let Err(err) = refresh_session_locked(brain.store_dir(), session, timeout) {
                return CloudSessionHealth::AuthExpired {
                    reason: err.to_string(),
                };
            }
            match agent
                .post(&url)
                .set("Authorization", &format!("Bearer {}", session.id_token))
                .send_json(body)
            {
                Ok(_) => CloudSessionHealth::Active,
                Err(e) => classify_heartbeat_error(e),
            }
        }
        Err(e) => classify_heartbeat_error(e),
    }
}

/// Deregisters this device from Vigill Cloud before local uninstall wipes `~/.vigill/`.
/// Best-effort bounded call so offline uninstalls still succeed cleanly.
pub fn deregister_cloud_device(store_dir: &Path, timeout: Duration) -> bool {
    let Ok(Some(mut session)) = load_cloud_session(store_dir) else {
        return false;
    };
    if session.device_id.is_empty() || session.device_id == "cli" {
        return false;
    }
    let base = session.server_url.trim_end_matches('/').to_owned();
    let url = format!(
        "{base}/api/v1/devices/{}",
        percent_encode_query(&session.device_id)
    );
    authed_delete_json_with_timeout(store_dir, &mut session, &url, timeout).is_ok()
}

/// Claims a 15-minute account-level Dream lease so two online devices do not run Dream concurrently.
///
/// # Errors
///
/// Returns [`VigillError`] on HTTP or auth failure.
pub fn claim_cloud_dream_lease(
    store_dir: &Path,
    session: &mut CloudAuthSession,
    ttl_seconds: u64,
) -> Result<bool> {
    let base = session.server_url.trim_end_matches('/').to_owned();
    let url = format!("{base}/api/v1/dream/claim");
    let val = authed_post_json_with_timeout(
        store_dir,
        session,
        &url,
        &json!({
            "deviceId": session.device_id,
            "ttlSeconds": ttl_seconds.clamp(60, 3600),
        }),
        Duration::from_secs(5),
    )?;
    Ok(val.get("granted").and_then(Value::as_bool).unwrap_or(false))
}

/// Encrypts changed local brain `.md` files with ADK + Ed25519 signature and uploads them to Vigill Cloud.
///
/// # Errors
///
/// Returns [`VigillError`] on missing ADK, encryption, quota, or network error.
pub fn cloud_push_brain(
    brain: &crate::brain::BrainStore,
    session: &mut CloudAuthSession,
    timeout: Duration,
) -> Result<RemoteSyncReport> {
    let Some(adk) = crate::security::AccountDataKey::load(
        &brain.store_dir().join(crate::security::ACCOUNT_ADK_FILE),
    )?
    else {
        return Err(VigillError::Crypto(
            "local account_adk.key missing; sign in with `vigill login` first".to_owned(),
        ));
    };
    let all_files = brain.all_note_files()?;
    let pending: Vec<crate::brain::BrainFileRecord> = all_files
        .into_iter()
        .filter(|rec| {
            let key = format!("bf:{}:{}", rec.note_id, rec.content_hash);
            !session.pushed_event_keys.contains(&key)
        })
        .collect();

    if pending.is_empty() {
        return Ok(RemoteSyncReport::default());
    }

    let mut envelopes = Vec::with_capacity(pending.len());
    for rec in &pending {
        envelopes.push(crate::sync::encrypt_brain_file(
            &adk,
            brain.operator_key(),
            rec,
        )?);
    }

    let telemetry = collect_brain_telemetry(brain, dirs::home_dir().as_deref(), false);
    let base = session.server_url.trim_end_matches('/').to_owned();
    let url = format!("{base}/api/v1/sync/push");
    let mut exported = 0usize;
    for chunk in envelopes.chunks(25) {
        let resp = authed_post_json_with_timeout(
            brain.store_dir(),
            session,
            &url,
            &json!({
                "deviceId": session.device_id,
                "files": chunk,
                "telemetry": telemetry,
            }),
            timeout,
        )?;
        if let Some(peers_val) = resp.get("peerDevices")
            && let Ok(peers) = serde_json::from_value::<Vec<CloudPeerDevice>>(peers_val.clone())
        {
            maybe_wrap_pending_peers(brain.store_dir(), session, &adk, &peers);
        }
        exported += chunk.len();
    }

    for rec in &pending {
        let key = format!("bf:{}:{}", rec.note_id, rec.content_hash);
        session.pushed_event_keys.insert(key);
    }
    save_cloud_session_sync_state(brain.store_dir(), session)?;

    Ok(RemoteSyncReport {
        bundles_read: 0,
        events_imported: 0,
        events_exported: exported,
        bundle_written: None,
    })
}

/// Pulls encrypted brain files newer than `session.last_pull_seq`, verifies peer device Ed25519
/// signatures against the account's active device roster, and applies LWW updates into `brain`.
///
/// # Errors
///
/// Returns [`VigillError`] on decryption, signature, auth, or network failure.
pub fn cloud_pull_brain(
    brain: &mut crate::brain::BrainStore,
    session: &mut CloudAuthSession,
    timeout: Duration,
) -> Result<RemoteSyncReport> {
    let base = session.server_url.trim_end_matches('/').to_owned();
    let url = format!(
        "{base}/api/v1/sync/pull?since={}&deviceId={}",
        session.last_pull_seq,
        percent_encode_query(&session.device_id)
    );
    let val = authed_get_json_with_timeout(brain.store_dir(), session, &url, timeout)?;

    let peers: Vec<CloudPeerDevice> = val
        .get("peerDevices")
        .and_then(|v| serde_json::from_value(v.clone()).ok())
        .unwrap_or_default();

    let adk_path = brain.store_dir().join(crate::security::ACCOUNT_ADK_FILE);
    let mut adk_opt = crate::security::AccountDataKey::load(&adk_path)?;
    if adk_opt.is_none()
        && let Some(wrapped_str) = val
            .get("wrappedAdkJson")
            .and_then(Value::as_str)
            .filter(|s| !s.trim().is_empty())
        && let Ok(wrapped) = serde_json::from_str::<crate::security::PqcWrappedAdk>(wrapped_str)
        && let Ok(unwrapped) = crate::security::AccountDataKey::unwrap_for_device_pqc(
            brain.pqc_key(),
            brain.operator_key(),
            &wrapped,
            &session.uid,
        )
    {
        let _ = unwrapped.save(&adk_path);
        adk_opt = Some(unwrapped);
    }

    let Some(adk) = adk_opt else {
        return Err(VigillError::Crypto(
            "waiting for Account Data Key (run `vigill login --recovery-key <VGL-...>` or keep a synced device online)"
                .to_owned(),
        ));
    };

    maybe_wrap_pending_peers(brain.store_dir(), session, &adk, &peers);

    let mut trusted_pks = vec![brain.operator_key().verifying_key()];
    for p in &peers {
        if !p.ed25519_pubkey_hex.is_empty()
            && let Ok(vk) = crate::security::parse_ed25519_pubkey(&p.ed25519_pubkey_hex)
            && !trusted_pks.iter().any(|x| x.as_bytes() == vk.as_bytes())
        {
            trusted_pks.push(vk);
        }
    }

    let files_arr = val
        .get("files")
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default();
    let mut imported = 0usize;
    let mut dirty = false;
    for item in &files_arr {
        let Ok(env) = serde_json::from_value::<crate::sync::EncryptedBrainFile>(item.clone())
        else {
            continue;
        };
        let rec = crate::sync::decrypt_and_verify_brain_file(&adk, &trusted_pks, &env)?;
        let key = format!("bf:{}:{}", rec.note_id, rec.content_hash);
        if session.pushed_event_keys.insert(key) {
            dirty = true;
        }
        if brain.apply_synced_file(&rec)? == crate::brain::SyncApplyOutcome::Applied {
            imported += 1;
        }
    }

    if let Some(latest_seq) = val.get("latestSeq").and_then(Value::as_u64)
        && latest_seq > session.last_pull_seq
    {
        session.last_pull_seq = latest_seq;
        dirty = true;
    }
    if dirty {
        save_cloud_session_sync_state(brain.store_dir(), session)?;
    }

    Ok(RemoteSyncReport {
        bundles_read: files_arr.len(),
        events_imported: imported,
        events_exported: 0,
        bundle_written: None,
    })
}

/// Performs two-way encrypted brain file sync against Vigill Cloud.
///
/// # Errors
///
/// Returns [`VigillError`] on crypto, signature, auth, or network failure.
pub fn cloud_sync_brain(
    brain: &mut crate::brain::BrainStore,
    session: &mut CloudAuthSession,
) -> Result<RemoteSyncReport> {
    let pull = cloud_pull_brain(brain, session, DEFAULT_HTTP_TIMEOUT)?;
    let push = cloud_push_brain(brain, session, DEFAULT_HTTP_TIMEOUT)?;
    Ok(RemoteSyncReport {
        bundles_read: pull.bundles_read,
        events_imported: pull.events_imported,
        events_exported: push.events_exported,
        bundle_written: None,
    })
}

/// Fast timeout-bounded pull for MCP session startup.
pub fn try_fast_brain_pull(
    brain: &mut crate::brain::BrainStore,
    timeout: Duration,
) -> Option<String> {
    if !cloud_session_path(brain.store_dir()).exists() {
        return None;
    }
    let mut session = load_cloud_session(brain.store_dir()).ok().flatten()?;
    if !plan_allows_cloud_sync(&session.plan) {
        return Some("local-only (Starter — upgrade to Pro for E2EE sync)".to_owned());
    }
    if is_refresh_token_backed_off(brain.store_dir(), &session.refresh_token) {
        return Some("auth expired (run `vigill login`)".to_owned());
    }
    match cloud_pull_brain(brain, &mut session, timeout) {
        Ok(rep) if rep.events_imported > 0 => {
            Some(format!("pulled {} updated note(s)", rep.events_imported))
        }
        Ok(_) => Some("up to date".to_owned()),
        Err(_) => Some("offline (local brain)".to_owned()),
    }
}

/// Non-blocking single-flight background push for brain notes after MCP or Dream writes.
pub fn spawn_background_brain_push(store_dir: PathBuf) {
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
        .name("vigill-brain-push".to_owned())
        .spawn(move || {
            let _guard = PushFlightGuard;
            let Ok(brain) = crate::brain::BrainStore::open(&store_dir) else {
                return;
            };
            let Ok(Some(mut session)) = load_cloud_session(&store_dir) else {
                return;
            };
            if !plan_allows_cloud_sync(&session.plan) {
                return;
            }
            if is_refresh_token_backed_off(&store_dir, &session.refresh_token) {
                return;
            }
            let _ = cloud_push_brain(&brain, &mut session, BACKGROUND_PUSH_TIMEOUT);
        });
    if spawn_res.is_err() {
        PUSH_IN_FLIGHT.store(false, Ordering::Release);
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
            server_url: "https://vigill-cloud.example".to_owned(),
            uid: "uid-1".to_owned(),
            email: "dev@example.com".to_owned(),
            device_id: "dev-1".to_owned(),
            id_token: "id-tok".to_owned(),
            refresh_token: "ref-tok".to_owned(),
            api_key: "api-key".to_owned(),
            key_fingerprint: ledger.operator_key().key_fingerprint(),
            last_pull_seq: 42,
            pushed_event_keys: pushed,
            vault_id: String::new(),
            vault_name: String::new(),
            plan: String::new(),
            max_vaults: 0,
            pqc_algorithm: PQC_ALGORITHM.to_owned(),
            pqc_fingerprint: ledger.pqc_fingerprint(),
            vault_peers: Vec::new(),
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
            vault_id: String::new(),
            vault_name: String::new(),
            plan: String::new(),
            max_vaults: 0,
            pqc_algorithm: PQC_ALGORITHM.to_owned(),
            pqc_fingerprint: ledger.pqc_fingerprint(),
            vault_peers: Vec::new(),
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
            vault_id: String::new(),
            vault_name: String::new(),
            plan: String::new(),
            max_vaults: 0,
            pqc_algorithm: PQC_ALGORITHM.to_owned(),
            pqc_fingerprint: ledger_a.pqc_fingerprint(),
            vault_peers: Vec::new(),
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

    #[test]
    fn cloud_vault_auth_refresh_heartbeat_handoff_and_error_paths_work_with_mock_relay() {
        use std::io::{Read, Write};
        use std::net::TcpListener;

        let store = tempdir().expect("store");
        let work = tempdir().expect("work");
        let ledger = MemoryLedger::open(store.path()).expect("open");
        let fp = ledger.key_fingerprint();
        let pqc_fp = ledger.pqc_fingerprint();
        let pqc_ek = ledger.pqc_key().encaps_key_hex();
        let x25519_pk = ledger.operator_key().x25519_public_hex();

        let listener = TcpListener::bind("127.0.0.1:0").expect("bind");
        let addr = listener.local_addr().expect("addr");
        let server_url = format!("http://{addr}");

        let srv = std::thread::spawn(move || {
            let mut saw_401 = false;
            while let Ok((mut stream, _)) = listener.accept() {
                let mut buf = Vec::new();
                let mut tmp = [0u8; 4096];
                let mut header_end = None;
                let mut content_len = 0usize;
                loop {
                    let n = match stream.read(&mut tmp) {
                        Ok(0) | Err(_) => break,
                        Ok(n) => n,
                    };
                    buf.extend_from_slice(&tmp[..n]);
                    if header_end.is_none()
                        && let Some(pos) = buf.windows(4).position(|w| w == b"\r\n\r\n")
                    {
                        header_end = Some(pos + 4);
                        for line in String::from_utf8_lossy(&buf[..pos]).lines() {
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
                let first_line = head.lines().next().unwrap_or("");
                if first_line.contains("/__stop") {
                    let _ = stream.write_all(
                        b"HTTP/1.1 200 OK\r\nContent-Length: 2\r\nConnection: close\r\n\r\n{}",
                    );
                    break;
                }
                let (status, body) = if first_line.starts_with("POST /api/v1/auth/cli-exchange ") {
                    (
                        "200 OK",
                        json!({
                            "uid": "u1", "email": "dev@acme.io",
                            "plan": "pro", "maxVaults": 10,
                            "idToken": "tok1", "refreshToken": "ref1", "apiKey": "vigill-edge",
                            "vaults": []
                        }),
                    )
                } else if first_line.starts_with("GET /api/v1/vaults ") {
                    if !saw_401 {
                        saw_401 = true;
                        ("401 Unauthorized", json!({"error": "token_expired"}))
                    } else {
                        (
                            "200 OK",
                            json!({
                                "plan": "pro", "maxVaults": 10,
                                "vaults": [{"vaultId": "v1", "name": "Personal", "slug": "personal", "pqcAlgorithm": PQC_ALGORITHM, "deviceCount": 1}]
                            }),
                        )
                    }
                } else if first_line.starts_with("POST /api/v1/auth/refresh ") {
                    (
                        "200 OK",
                        json!({"idToken": "tok_refreshed", "refreshToken": "ref_new"}),
                    )
                } else if first_line.starts_with("POST /api/v1/vaults ") {
                    (
                        "201 Created",
                        json!({"vault": {"vaultId": "v_work", "name": "Work", "slug": "work", "pqcAlgorithm": PQC_ALGORITHM, "deviceCount": 0}}),
                    )
                } else if first_line.starts_with("DELETE /api/v1/vaults/") {
                    (
                        "200 OK",
                        json!({"ok": true, "deletedVaultId": "v_work", "deletedDeltas": 0, "detachedDevices": 0}),
                    )
                } else if first_line.contains("/attach ") {
                    (
                        "200 OK",
                        json!({
                            "deviceId": "d1", "deviceName": "Box",
                            "vault": {"vaultId": "v_work", "name": "Work", "slug": "work", "pqcAlgorithm": PQC_ALGORITHM, "deviceCount": 1},
                            "plan": "pro", "maxVaults": 10, "peerKeys": [],
                            "idToken": "tok_att", "refreshToken": "ref_att", "apiKey": "vigill-edge"
                        }),
                    )
                } else if first_line.starts_with("GET /api/v1/account ") {
                    (
                        "200 OK",
                        json!({"uid": "u1", "email": "dev@acme.io", "plan": "pro", "maxDevices": 10, "activeDevices": 1, "maxBundles": 5000, "bundleCount": 2}),
                    )
                } else if first_line.contains("/heartbeat ") {
                    ("200 OK", json!({"ok": true}))
                } else if first_line.starts_with("POST /api/v1/cli-auth/start ") {
                    (
                        "200 OK",
                        json!({"code": "ABCD-1234", "pollSecret": "sec", "verificationUrl": "https://vigill.dev/cli", "expiresInSeconds": 600}),
                    )
                } else if first_line.starts_with("POST /api/v1/cli-auth/poll ") {
                    ("200 OK", json!({"status": "pending"}))
                } else {
                    (
                        "404 Not Found",
                        json!({"error": "not_found", "message": "missing"}),
                    )
                };
                let body_str = body.to_string();
                let resp = format!(
                    "HTTP/1.1 {status}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body_str}",
                    body_str.len()
                );
                let _ = stream.write_all(resp.as_bytes());
            }
        });

        let handoff = exchange_cli_handoff_code(
            &server_url,
            &format!("vgc_{}", "a".repeat(64)),
            &"b".repeat(43),
        )
        .expect("pkce exchange");
        let mut sess = CloudAuthSession {
            server_url: server_url.clone(),
            uid: handoff.uid,
            email: handoff.email,
            device_id: "d1".to_owned(),
            id_token: handoff.id_token,
            refresh_token: handoff.refresh_token,
            api_key: "vigill-edge".to_owned(),
            key_fingerprint: fp.clone(),
            last_pull_seq: 0,
            pushed_event_keys: BTreeSet::new(),
            vault_id: "v1".to_owned(),
            vault_name: "Personal".to_owned(),
            plan: handoff.plan,
            max_vaults: handoff.max_vaults,
            pqc_algorithm: PQC_ALGORITHM.to_owned(),
            pqc_fingerprint: pqc_fp.clone(),
            vault_peers: Vec::new(),
        };
        let _ = (&pqc_ek, &x25519_pk);
        save_cloud_session(store.path(), &sess).expect("save");

        // fetch_cloud_vaults hits 401 -> refreshes token -> retries 200
        let vaults = fetch_cloud_vaults(store.path(), &mut sess).expect("vaults");
        assert_eq!(vaults.vaults.len(), 1);
        assert_eq!(sess.id_token, "tok_refreshed");

        let created = create_cloud_vault(store.path(), &mut sess, "Work").expect("create vault");
        assert_eq!(created.vault_id, "v_work");

        let deleted = delete_cloud_vault(store.path(), &mut sess, "v_work").expect("delete vault");
        assert_eq!(deleted["ok"], true);
        assert_eq!(deleted["deletedVaultId"], "v_work");

        let attached = attach_device_to_vault(&ledger, &mut sess, "v_work", "Box", "linux-x86_64")
            .expect("attach");
        assert_eq!(attached.vault.name, "Work");

        let acct = fetch_cloud_account(store.path(), &mut sess).expect("account");
        assert_eq!(acct.plan, "pro");

        send_cloud_heartbeat(
            &ledger,
            &mut sess,
            Some(store.path()),
            Some(work.path()),
            Duration::from_secs(2),
        )
        .expect("heartbeat");

        let snap_path =
            write_vault_at_rest_snapshot(&ledger, "v_work", b"encrypted-state").expect("snapshot");
        assert!(snap_path.exists());

        let url = build_browser_auth_url(
            "https://vigill.dev/cli-connect",
            Some("http://127.0.0.1:9999/callback"),
            Some("st 1"),
            Some("challenge12345678901234567890123456789012345"),
            "My Box",
            "linux",
            true,
        );
        assert!(url.contains("switch=1"));
        assert!(url.contains("st%201"));
        assert!(url.contains("code_challenge_method=S256"));

        // Verify SHA-256 NIST "abc" test vector & RFC 7636 PKCE S256 vector
        assert_eq!(
            hex::encode(sha256_bytes(b"abc")),
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
        );
        let rfc_verifier = b"dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
        assert_eq!(
            base64url_encode(&sha256_bytes(rfc_verifier)),
            "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM"
        );

        // Verify HTTPS-only enforcement on non-loopback servers
        assert!(validate_cloud_server_url("https://vigill.dev").is_ok());
        assert!(validate_cloud_server_url("http://127.0.0.1:8787").is_ok());
        assert!(validate_cloud_server_url("http://localhost:8787").is_ok());
        assert!(validate_cloud_server_url("http://vigill.dev").is_err());
        assert!(validate_cloud_server_url("http://evil.example.com").is_err());

        // check_cloud_session_health handles 200, 404, 403, 401+refresh->404, and 401+fail
        let health_listener = TcpListener::bind("127.0.0.1:0").expect("bind health");
        let health_addr = health_listener.local_addr().expect("health addr");
        let health_url = format!("http://{health_addr}");
        let health_srv = std::thread::spawn(move || {
            let responses: &[(&str, &str)] = &[
                ("200 OK", r#"{"ok":true}"#),
                ("404 Not Found", r#"{"error":"device_not_found"}"#),
                ("403 Forbidden", r#"{"error":"device_revoked"}"#),
                ("401 Unauthorized", r#"{"error":"unauthorized"}"#),
                ("401 Unauthorized", r#"{"error":"unauthorized"}"#),
                ("401 Unauthorized", r#"{"error":"unauthorized"}"#),
                ("200 OK", r#"{"idToken":"tok_h2","refreshToken":"ref_h2"}"#),
                ("404 Not Found", r#"{"error":"device_not_found"}"#),
            ];
            for (status, body) in responses {
                let Ok((mut stream, _)) = health_listener.accept() else {
                    break;
                };
                let mut buf = [0u8; 4096];
                let _ = stream.read(&mut buf);
                let resp = format!(
                    "HTTP/1.1 {status}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                    body.len()
                );
                let _ = stream.write_all(resp.as_bytes());
            }
        });

        let mut h_sess = sess.clone();
        h_sess.server_url = health_url;
        assert_eq!(
            check_cloud_session_health(&ledger, &mut h_sess, None, None, Duration::from_secs(2)),
            CloudSessionHealth::Active
        );
        assert!(matches!(
            check_cloud_session_health(&ledger, &mut h_sess, None, None, Duration::from_secs(2)),
            CloudSessionHealth::DeviceMissing { .. }
        ));
        assert!(matches!(
            check_cloud_session_health(&ledger, &mut h_sess, None, None, Duration::from_secs(2)),
            CloudSessionHealth::DeviceRevoked { .. }
        ));
        assert!(matches!(
            check_cloud_session_health(&ledger, &mut h_sess, None, None, Duration::from_secs(2)),
            CloudSessionHealth::AuthExpired { .. }
        ));
        assert!(matches!(
            check_cloud_session_health(&ledger, &mut h_sess, None, None, Duration::from_secs(2)),
            CloudSessionHealth::DeviceMissing { .. }
        ));
        assert_eq!(h_sess.id_token, "tok_h2");
        let _ = health_srv.join();

        // Loopback POST /callback JSON handoff (must post from a separate thread so poll_handoff accepts cleanly)
        let cb = LoopbackAuthCallback::bind().expect("bind cb");
        let cb_url = cb.callback_url();
        let state = cb.state().to_owned();
        let poster = std::thread::spawn(move || {
            let agent = ureq::AgentBuilder::new()
                .timeout(Duration::from_secs(3))
                .build();
            agent
                .post(&cb_url)
                .send_json(json!({
                    "state": state,
                    "code": format!("vgc_{}", "c".repeat(64))
                }))
                .expect("post cb")
                .status()
        });
        let mut handoff = None;
        for _ in 0..50 {
            if let Some(h) = cb.poll_handoff() {
                handoff = Some(h);
                break;
            }
            std::thread::sleep(Duration::from_millis(20));
        }
        assert_eq!(poster.join().expect("poster join"), 200);
        let handoff = handoff.expect("handoff");
        assert!(handoff.code.starts_with("vgc_"));

        // DNS-rebinding Host header is rejected with 403
        let cb_host =
            LoopbackAuthCallback::bind_for_origin("https://vigill.dev").expect("bind cb_host");
        let cb_host_url = cb_host.callback_url();
        let host_evil = std::thread::spawn(move || {
            use std::io::{Read, Write};
            let port: u16 = cb_host_url
                .trim_start_matches("http://127.0.0.1:")
                .split('/')
                .next()
                .expect("port")
                .parse()
                .expect("u16");
            let mut stream = std::net::TcpStream::connect(("127.0.0.1", port)).expect("conn");
            stream
                .write_all(b"POST /callback HTTP/1.1\r\nHost: attacker.example\r\nContent-Length: 2\r\nConnection: close\r\n\r\n{}")
                .expect("write");
            let mut resp = String::new();
            let _ = stream.read_to_string(&mut resp);
            resp
        });
        for _ in 0..30 {
            let _ = cb_host.poll_handoff();
            std::thread::sleep(Duration::from_millis(15));
        }
        assert!(
            host_evil
                .join()
                .expect("host join")
                .starts_with("HTTP/1.1 403")
        );

        // Untrusted Origin is rejected with 403 (no wildcard ACAO)
        let cb2 = LoopbackAuthCallback::bind_for_origin("https://vigill.dev").expect("bind cb2");
        let cb2_url = cb2.callback_url();
        let evil_poster = std::thread::spawn(move || {
            use std::io::{Read, Write};
            let port: u16 = cb2_url
                .trim_start_matches("http://127.0.0.1:")
                .split('/')
                .next()
                .expect("port")
                .parse()
                .expect("u16");
            let mut stream = std::net::TcpStream::connect(("127.0.0.1", port)).expect("conn");
            stream
                .write_all(b"OPTIONS /callback HTTP/1.1\r\nHost: 127.0.0.1\r\nOrigin: https://evil.example\r\nConnection: close\r\n\r\n")
                .expect("write");
            let mut resp = String::new();
            let _ = stream.read_to_string(&mut resp);
            resp
        });
        for _ in 0..30 {
            let _ = cb2.poll_handoff();
            std::thread::sleep(Duration::from_millis(15));
        }
        let evil_resp = evil_poster.join().expect("evil join");
        assert!(evil_resp.starts_with("HTTP/1.1 403"));
        assert!(!evil_resp.contains("Access-Control-Allow-Origin: *"));

        assert!(clear_cloud_session(store.path()).expect("clear"));
        assert!(!clear_cloud_session(store.path()).expect("clear again"));

        // Error path (404)
        assert!(
            authed_cloud_get_json(
                store.path(),
                &mut sess,
                &format!("{server_url}/api/v1/nope")
            )
            .is_err()
        );

        let _ = ureq::get(&format!("{server_url}/__stop")).call();
        srv.join().expect("srv join");
    }

    #[test]
    fn concurrent_refresh_is_serialized_and_issues_single_http_call() {
        use std::io::{Read, Write};
        use std::net::TcpListener;
        use std::sync::Arc;
        use std::sync::atomic::AtomicUsize;

        let store = tempdir().expect("store");
        let listener = TcpListener::bind("127.0.0.1:0").expect("bind");
        let port = listener.local_addr().expect("addr").port();
        let server_url = format!("http://127.0.0.1:{port}");
        let refresh_hits = Arc::new(AtomicUsize::new(0));
        let hits_bg = Arc::clone(&refresh_hits);

        let srv = std::thread::spawn(move || {
            for stream in listener.incoming() {
                let Ok(mut stream) = stream else {
                    break;
                };
                let _ = stream.set_read_timeout(Some(Duration::from_secs(2)));
                let mut buf = [0u8; 4096];
                let _ = stream.read(&mut buf);
                let head = String::from_utf8_lossy(&buf);
                let first_line = head.lines().next().unwrap_or("");
                if first_line.contains("/__stop") {
                    let _ = stream.write_all(
                        b"HTTP/1.1 200 OK\r\nContent-Length: 2\r\nConnection: close\r\n\r\n{}",
                    );
                    break;
                }
                if first_line.starts_with("POST /api/v1/auth/refresh ") {
                    let n = hits_bg.fetch_add(1, Ordering::SeqCst) + 1;
                    std::thread::sleep(Duration::from_millis(80));
                    let body = json!({
                        "idToken": format!("tok_new_{n}"),
                        "refreshToken": format!("ref_new_{n}")
                    })
                    .to_string();
                    let resp = format!(
                        "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                        body.len()
                    );
                    let _ = stream.write_all(resp.as_bytes());
                }
            }
        });

        let initial = CloudAuthSession {
            server_url: server_url.clone(),
            uid: "u_conc".to_owned(),
            email: "conc@example.com".to_owned(),
            device_id: "d1".to_owned(),
            id_token: "tok_old".to_owned(),
            refresh_token: "ref_old".to_owned(),
            api_key: "vigill-edge".to_owned(),
            key_fingerprint: "fp1".to_owned(),
            last_pull_seq: 1,
            pushed_event_keys: BTreeSet::new(),
            vault_id: String::new(),
            vault_name: String::new(),
            plan: "free".to_owned(),
            max_vaults: 2,
            pqc_algorithm: PQC_ALGORITHM.to_owned(),
            pqc_fingerprint: String::new(),
            vault_peers: Vec::new(),
        };
        save_cloud_session(store.path(), &initial).expect("save initial");

        let mut handles = Vec::new();
        for _ in 0..4 {
            let dir = store.path().to_path_buf();
            let mut s = initial.clone();
            handles.push(std::thread::spawn(move || {
                refresh_session_locked(&dir, &mut s, Duration::from_secs(3)).expect("refresh");
                s
            }));
        }
        for h in handles {
            let s = h.join().expect("join");
            assert_eq!(s.id_token, "tok_new_1");
            assert_eq!(s.refresh_token, "ref_new_1");
        }
        assert_eq!(refresh_hits.load(Ordering::SeqCst), 1);

        let _ = ureq::get(&format!("{server_url}/__stop")).call();
        srv.join().expect("srv join");
    }

    #[test]
    fn refresh_409_adopts_disk_tokens_and_permanent_401_backs_off() {
        use std::io::{Read, Write};
        use std::net::TcpListener;
        use std::sync::Arc;
        use std::sync::atomic::AtomicUsize;

        let store = tempdir().expect("store");
        let listener = TcpListener::bind("127.0.0.1:0").expect("bind");
        let port = listener.local_addr().expect("addr").port();
        let server_url = format!("http://127.0.0.1:{port}");
        let refresh_hits = Arc::new(AtomicUsize::new(0));
        let hits_bg = Arc::clone(&refresh_hits);
        let store_bg = store.path().to_path_buf();

        let srv = std::thread::spawn(move || {
            for stream in listener.incoming() {
                let Ok(mut stream) = stream else {
                    break;
                };
                let _ = stream.set_read_timeout(Some(Duration::from_secs(2)));
                let mut buf = [0u8; 4096];
                let _ = stream.read(&mut buf);
                let head = String::from_utf8_lossy(&buf);
                let first_line = head.lines().next().unwrap_or("");
                if first_line.contains("/__stop") {
                    let _ = stream.write_all(
                        b"HTTP/1.1 200 OK\r\nContent-Length: 2\r\nConnection: close\r\n\r\n{}",
                    );
                    break;
                }
                if first_line.starts_with("POST /api/v1/auth/refresh ") {
                    let n = hits_bg.fetch_add(1, Ordering::SeqCst) + 1;
                    if n == 1 {
                        // Simulate another process updating cloud_auth.json while server returns 409
                        let disk_sess = CloudAuthSession {
                            server_url: format!("http://127.0.0.1:{port}"),
                            uid: "u_409".to_owned(),
                            email: "u409@example.com".to_owned(),
                            device_id: "d1".to_owned(),
                            id_token: "tok_fresh_from_peer".to_owned(),
                            refresh_token: "ref_fresh_from_peer".to_owned(),
                            api_key: "vigill-edge".to_owned(),
                            key_fingerprint: "fp1".to_owned(),
                            last_pull_seq: 5,
                            pushed_event_keys: BTreeSet::new(),
                            vault_id: String::new(),
                            vault_name: String::new(),
                            plan: "free".to_owned(),
                            max_vaults: 2,
                            pqc_algorithm: PQC_ALGORITHM.to_owned(),
                            pqc_fingerprint: String::new(),
                            vault_peers: Vec::new(),
                        };
                        let raw = serde_json::to_string_pretty(&disk_sess).expect("json");
                        fs::write(store_bg.join(CLOUD_AUTH_FILE), raw).expect("write disk");
                        let body = json!({"error": "refresh_in_progress"}).to_string();
                        let resp = format!(
                            "HTTP/1.1 409 Conflict\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                            body.len()
                        );
                        let _ = stream.write_all(resp.as_bytes());
                    } else {
                        let body = json!({"error": "refresh_token_reused"}).to_string();
                        let resp = format!(
                            "HTTP/1.1 401 Unauthorized\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                            body.len()
                        );
                        let _ = stream.write_all(resp.as_bytes());
                    }
                }
            }
        });

        let mut sess = CloudAuthSession {
            server_url: server_url.clone(),
            uid: "u_409".to_owned(),
            email: "u409@example.com".to_owned(),
            device_id: "d1".to_owned(),
            id_token: "tok_stale".to_owned(),
            refresh_token: "ref_stale".to_owned(),
            api_key: "vigill-edge".to_owned(),
            key_fingerprint: "fp1".to_owned(),
            last_pull_seq: 1,
            pushed_event_keys: BTreeSet::new(),
            vault_id: String::new(),
            vault_name: String::new(),
            plan: "free".to_owned(),
            max_vaults: 2,
            pqc_algorithm: PQC_ALGORITHM.to_owned(),
            pqc_fingerprint: String::new(),
            vault_peers: Vec::new(),
        };
        save_cloud_session(store.path(), &sess).expect("save");

        refresh_session_locked(store.path(), &mut sess, Duration::from_secs(3))
            .expect("409 recovers from disk");
        assert_eq!(sess.id_token, "tok_fresh_from_peer");
        assert_eq!(sess.refresh_token, "ref_fresh_from_peer");
        assert_eq!(refresh_hits.load(Ordering::SeqCst), 1);

        // Next refresh gets permanent 401 -> writes backoff -> subsequent call makes NO HTTP hit
        assert!(refresh_session_locked(store.path(), &mut sess, Duration::from_secs(3)).is_err());
        assert_eq!(refresh_hits.load(Ordering::SeqCst), 2);
        assert!(is_refresh_token_backed_off(
            store.path(),
            "ref_fresh_from_peer"
        ));
        assert!(refresh_session_locked(store.path(), &mut sess, Duration::from_secs(3)).is_err());
        assert_eq!(refresh_hits.load(Ordering::SeqCst), 2);

        // Saving a brand-new login session clears the backoff
        let mut relogin = sess.clone();
        relogin.refresh_token = "ref_relogin".to_owned();
        save_cloud_session(store.path(), &relogin).expect("save relogin");
        assert!(!is_refresh_token_backed_off(
            store.path(),
            "ref_fresh_from_peer"
        ));

        let _ = ureq::get(&format!("{server_url}/__stop")).call();
        srv.join().expect("srv join");
    }

    #[test]
    fn save_cloud_session_sync_state_preserves_newer_disk_tokens() {
        let store = tempdir().expect("store");
        let mut stale = CloudAuthSession {
            server_url: "https://vigill.dev".to_owned(),
            uid: "u_sync".to_owned(),
            email: "sync@example.com".to_owned(),
            device_id: "d1".to_owned(),
            id_token: "tok_v1".to_owned(),
            refresh_token: "ref_v1".to_owned(),
            api_key: "vigill-edge".to_owned(),
            key_fingerprint: "fp1".to_owned(),
            last_pull_seq: 10,
            pushed_event_keys: BTreeSet::from(["k_local".to_owned()]),
            vault_id: String::new(),
            vault_name: String::new(),
            plan: "free".to_owned(),
            max_vaults: 2,
            pqc_algorithm: PQC_ALGORITHM.to_owned(),
            pqc_fingerprint: String::new(),
            vault_peers: Vec::new(),
        };
        let mut newer_disk = stale.clone();
        newer_disk.id_token = "tok_v2".to_owned();
        newer_disk.refresh_token = "ref_v2".to_owned();
        newer_disk.last_pull_seq = 25;
        newer_disk.pushed_event_keys = BTreeSet::from(["k_disk".to_owned()]);
        save_cloud_session(store.path(), &newer_disk).expect("save disk");

        save_cloud_session_sync_state(store.path(), &mut stale).expect("save sync state");
        assert_eq!(stale.id_token, "tok_v2");
        assert_eq!(stale.refresh_token, "ref_v2");
        assert_eq!(stale.last_pull_seq, 25);
        assert!(stale.pushed_event_keys.contains("k_local"));
        assert!(stale.pushed_event_keys.contains("k_disk"));

        let loaded = load_cloud_session(store.path())
            .expect("load")
            .expect("present");
        assert_eq!(loaded.refresh_token, "ref_v2");
        assert_eq!(loaded.last_pull_seq, 25);
        assert!(loaded.pushed_event_keys.contains("k_local"));
        assert!(loaded.pushed_event_keys.contains("k_disk"));
    }
}
