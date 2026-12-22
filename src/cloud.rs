//! Khipu Cloud zero-knowledge HTTPS delta sync & CLI device login client.
//!
//! Authenticates via Firebase Auth Google Sign-In pairing (`khipu login`) and syncs strictly
//! client-side `XChaCha20-Poly1305` encrypted bundles over HTTPS (`/api/v1/sync/*`) so plaintext
//! never leaves the developer's machine.

use crate::error::{KhipuError, Result};
use crate::ledger::MemoryLedger;
use crate::sync::{EncryptedBundle, RemoteSyncReport, decrypt_events, encrypt_events};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::fs;
use std::path::{Path, PathBuf};

const CLOUD_AUTH_FILE: &str = "cloud_auth.json";

/// Persisted Khipu Cloud session stored with `0600` permissions under `<store_dir>/cloud_auth.json`.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CloudAuthSession {
    /// Base URL of the Khipu Cloud relay (e.g. `https://khipu-cloud-....run.app`).
    pub server_url: String,
    /// Authenticated user UID.
    pub uid: String,
    /// Authenticated user email.
    pub email: String,
    /// Registered device ID on Khipu Cloud.
    pub device_id: String,
    /// Short-lived Firebase Auth ID token sent as `Authorization: Bearer <id_token>`.
    pub id_token: String,
    /// Firebase Auth refresh token used to renew `id_token` automatically.
    pub refresh_token: String,
    /// Firebase Web API key used for Google's Secure Token refresh endpoint.
    pub api_key: String,
    /// Local operator verifying key 16-hex-char fingerprint.
    pub key_fingerprint: String,
    /// Last monotonic cloud delta sequence pulled by this device.
    #[serde(default)]
    pub last_pull_seq: u64,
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
    /// Firebase ID token.
    pub id_token: Option<String>,
    /// Firebase refresh token.
    pub refresh_token: Option<String>,
    /// Firebase Web API key.
    pub api_key: Option<String>,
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
/// Returns [`KhipuError`] if reading or parsing fails.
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
/// Returns [`KhipuError`] on I/O or serialization failure.
pub fn save_cloud_session(store_dir: &Path, session: &CloudAuthSession) -> Result<()> {
    fs::create_dir_all(store_dir)?;
    let path = cloud_session_path(store_dir);
    let data = serde_json::to_string_pretty(session)?;
    fs::write(&path, format!("{data}\n"))?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        fs::set_permissions(&path, fs::Permissions::from_mode(0o600))?;
    }
    Ok(())
}

/// Removes `cloud_auth.json` from `store_dir`, returning `true` if a session existed.
///
/// # Errors
///
/// Returns [`KhipuError::Io`] on removal failure.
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
/// Returns [`KhipuError::Crypto`] on HTTP or protocol failure.
pub fn start_cli_login(
    server_url: &str,
    device_name: &str,
    platform: &str,
    key_fingerprint: &str,
) -> Result<CliAuthStartResponse> {
    let base = server_url.trim_end_matches('/');
    let url = format!("{base}/api/v1/cli-auth/start");
    let resp = ureq::post(&url)
        .send_json(json!({
            "deviceName": device_name,
            "platform": platform,
            "keyFingerprint": key_fingerprint,
        }))
        .map_err(|e| KhipuError::Crypto(format!("cloud login start failed: {e}")))?;
    resp.into_json()
        .map_err(|e| KhipuError::Crypto(format!("invalid login start response: {e}")))
}

/// Polls a pending CLI device pairing session once.
///
/// # Errors
///
/// Returns [`KhipuError::Crypto`] on HTTP or protocol failure.
pub fn poll_cli_login(
    server_url: &str,
    code: &str,
    poll_secret: &str,
) -> Result<CliAuthPollResponse> {
    let base = server_url.trim_end_matches('/');
    let url = format!("{base}/api/v1/cli-auth/poll");
    let resp = ureq::post(&url)
        .send_json(json!({
            "code": code,
            "pollSecret": poll_secret,
        }))
        .map_err(|e| KhipuError::Crypto(format!("cloud login poll failed: {e}")))?;
    resp.into_json()
        .map_err(|e| KhipuError::Crypto(format!("invalid login poll response: {e}")))
}

/// Refreshes the Firebase Auth ID token using the official Google Secure Token endpoint.
///
/// # Errors
///
/// Returns [`KhipuError::Crypto`] if token refresh fails.
pub fn refresh_id_token(session: &mut CloudAuthSession) -> Result<()> {
    let url = format!(
        "https://securetoken.googleapis.com/v1/token?key={}",
        session.api_key
    );
    let resp = ureq::post(&url)
        .send_form(&[
            ("grant_type", "refresh_token"),
            ("refresh_token", session.refresh_token.as_str()),
        ])
        .map_err(|e| KhipuError::Crypto(format!("token refresh failed: {e}")))?;
    let val: Value = resp
        .into_json()
        .map_err(|e| KhipuError::Crypto(format!("invalid token refresh response: {e}")))?;
    let new_id = val
        .get("id_token")
        .and_then(Value::as_str)
        .ok_or_else(|| KhipuError::Crypto("missing id_token in refresh response".to_owned()))?;
    session.id_token = new_id.to_owned();
    if let Some(new_ref) = val.get("refresh_token").and_then(Value::as_str) {
        session.refresh_token = new_ref.to_owned();
    }
    Ok(())
}

/// Fetches account plan and quota info from Khipu Cloud (auto-refreshing expired tokens once).
///
/// # Errors
///
/// Returns [`KhipuError::Crypto`] on authentication or network failure.
pub fn fetch_cloud_account(
    store_dir: &Path,
    session: &mut CloudAuthSession,
) -> Result<CloudAccountInfo> {
    let base = session.server_url.trim_end_matches('/');
    let url = format!("{base}/api/v1/account");
    let val = authed_get_json(store_dir, session, &url)?;
    serde_json::from_value(val).map_err(KhipuError::Json)
}

/// Encrypts local ledger events client-side with `XChaCha20-Poly1305` and pushes the ciphertext
/// delta to Khipu Cloud (`POST /api/v1/sync/push`).
///
/// # Errors
///
/// Returns [`KhipuError`] on encryption, authentication, quota, or network failure.
pub fn cloud_push(
    ledger: &MemoryLedger,
    session: &mut CloudAuthSession,
) -> Result<(RemoteSyncReport, String)> {
    let events = ledger.read_all_events()?;
    let bundle = encrypt_events(ledger.operator_key(), &events)?;
    let serialized = serde_json::to_string(&bundle)?;
    let bundle_digest = blake3::hash(serialized.as_bytes()).to_hex()[..32].to_owned();

    let base = session.server_url.trim_end_matches('/');
    let url = format!("{base}/api/v1/sync/push");
    let body = json!({
        "deviceId": session.device_id,
        "eventCount": events.len(),
        "bundleDigest": bundle_digest,
        "bundle": bundle,
    });
    let _ = authed_post_json(ledger.store_dir(), session, &url, &body)?;

    Ok((
        RemoteSyncReport {
            bundles_read: 0,
            events_imported: 0,
            events_exported: events.len(),
            bundle_written: None,
        },
        bundle_digest,
    ))
}

/// Pulls encrypted deltas newer than `session.last_pull_seq` from Khipu Cloud, verifies &
/// decrypts them locally with `XChaCha20-Poly1305`, and merges novel CRDT events into `ledger`.
///
/// # Errors
///
/// Returns [`KhipuError`] on network, decryption, or signature verification failure.
pub fn cloud_pull(
    ledger: &mut MemoryLedger,
    session: &mut CloudAuthSession,
) -> Result<RemoteSyncReport> {
    let base = session.server_url.trim_end_matches('/');
    let url = format!("{base}/api/v1/sync/pull?since={}", session.last_pull_seq);
    let val = authed_get_json(ledger.store_dir(), session, &url)?;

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

    let imported = ledger.merge_events(all_incoming)?;
    if let Some(latest_seq) = val.get("latestSeq").and_then(Value::as_u64)
        && latest_seq > session.last_pull_seq
    {
        session.last_pull_seq = latest_seq;
        save_cloud_session(ledger.store_dir(), session)?;
    }

    Ok(RemoteSyncReport {
        bundles_read: bundles_arr.len(),
        events_imported: imported,
        events_exported: 0,
        bundle_written: None,
    })
}

/// Runs a complete two-way zero-knowledge cloud CRDT sync:
/// pull -> local CRDT merge -> encrypted push -> compact superseded remote deltas.
///
/// # Errors
///
/// Returns [`KhipuError`] on network, decryption, or signature verification failure.
pub fn cloud_sync(
    ledger: &mut MemoryLedger,
    session: &mut CloudAuthSession,
) -> Result<RemoteSyncReport> {
    let pull_rep = cloud_pull(ledger, session)?;
    let (push_rep, keep_digest) = cloud_push(ledger, session)?;

    let base = session.server_url.trim_end_matches('/');
    let compact_url = format!("{base}/api/v1/sync/compact");
    let _ = authed_post_json(
        ledger.store_dir(),
        session,
        &compact_url,
        &json!({ "keepDigest": keep_digest }),
    );

    Ok(RemoteSyncReport {
        bundles_read: pull_rep.bundles_read,
        events_imported: pull_rep.events_imported,
        events_exported: push_rep.events_exported,
        bundle_written: None,
    })
}

fn authed_get_json(store_dir: &Path, session: &mut CloudAuthSession, url: &str) -> Result<Value> {
    let first = ureq::get(url)
        .set("Authorization", &format!("Bearer {}", session.id_token))
        .call();
    match first {
        Ok(resp) => resp
            .into_json()
            .map_err(|e| KhipuError::Crypto(format!("invalid JSON from {url}: {e}"))),
        Err(ureq::Error::Status(401, _)) => {
            refresh_id_token(session)?;
            save_cloud_session(store_dir, session)?;
            let retry = ureq::get(url)
                .set("Authorization", &format!("Bearer {}", session.id_token))
                .call()
                .map_err(|e| KhipuError::Crypto(format!("cloud GET failed: {e}")))?;
            retry
                .into_json()
                .map_err(|e| KhipuError::Crypto(format!("invalid JSON from {url}: {e}")))
        }
        Err(e) => Err(KhipuError::Crypto(format!("cloud GET failed: {e}"))),
    }
}

fn authed_post_json(
    store_dir: &Path,
    session: &mut CloudAuthSession,
    url: &str,
    body: &Value,
) -> Result<Value> {
    let first = ureq::post(url)
        .set("Authorization", &format!("Bearer {}", session.id_token))
        .send_json(body.clone());
    match first {
        Ok(resp) => resp
            .into_json()
            .map_err(|e| KhipuError::Crypto(format!("invalid JSON from {url}: {e}"))),
        Err(ureq::Error::Status(401, _)) => {
            refresh_id_token(session)?;
            save_cloud_session(store_dir, session)?;
            let retry = ureq::post(url)
                .set("Authorization", &format!("Bearer {}", session.id_token))
                .send_json(body.clone())
                .map_err(|e| KhipuError::Crypto(format!("cloud POST failed: {e}")))?;
            retry
                .into_json()
                .map_err(|e| KhipuError::Crypto(format!("invalid JSON from {url}: {e}")))
        }
        Err(e) => Err(KhipuError::Crypto(format!("cloud POST failed: {e}"))),
    }
}

/// Returns the current host OS + architecture identifier (e.g. `linux-x86_64`).
#[must_use]
pub fn current_platform_label() -> String {
    format!("{}-{}", std::env::consts::OS, std::env::consts::ARCH)
}
