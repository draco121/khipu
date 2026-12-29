//! Verified OTA update checker and background auto-updater for the Vigill CLI.
//!
//! Fetches release metadata from `https://vigill.dev/releases/latest` (or `VIGILL_DOWNLOAD_URL`),
//! validates release tags and target archives, verifies mandatory RFC 6234 `SHA256SUMS` digests
//! in constant time, smoke-tests the extracted binary (`--version`), and atomically replaces the
//! installed executable while keeping background checks rate-limited (`update_state.json`).

use crate::cloud::{constant_time_eq, sha256_bytes, validate_cloud_server_url};
use crate::daemon::{DaemonPlatform, activate_daemon, daemon_status};
use crate::error::{Result, VigillError};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::BTreeMap;
use std::fs;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Mutex, MutexGuard, OnceLock, PoisonError};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

/// Current compiled crate version (`CARGO_PKG_VERSION`).
pub const CURRENT_VERSION: &str = env!("CARGO_PKG_VERSION");
/// Default release mirror base URL served by Vigill Cloud / Cloudflare R2.
pub const DEFAULT_RELEASE_BASE_URL: &str = "https://vigill.dev/releases";
/// Minimum interval between automatic background update checks (6 hours).
pub const UPDATE_CHECK_INTERVAL_SECS: u64 = 6 * 3600;
/// Persisted update checker state file under `<store_dir>/`.
pub const UPDATE_STATE_FILE: &str = "update_state.json";
/// Cross-process lock file guarding OTA downloads and binary replacement.
pub const UPDATE_LOCK_FILE: &str = "update.lock";

const CHECK_HTTP_TIMEOUT: Duration = Duration::from_secs(3);
const DOWNLOAD_HTTP_TIMEOUT: Duration = Duration::from_secs(60);
const MAX_ARCHIVE_BYTES: u64 = 100 * 1024 * 1024;
const MAX_MANIFEST_BYTES: u64 = 1024 * 1024;
const UPDATE_LOCK_WAIT_TIMEOUT: Duration = Duration::from_secs(30);
const UPDATE_LOCK_STALE_SECS: u64 = 120;

static UPDATE_MUTEX: OnceLock<Mutex<()>> = OnceLock::new();
static TMP_COUNTER: AtomicU64 = AtomicU64::new(0);

/// Persisted OTA update preferences and check history stored in `<store_dir>/update_state.json`.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(default)]
pub struct UpdateState {
    /// Whether automatic background OTA updates are enabled (`true` by default).
    pub auto_update: bool,
    /// Unix epoch seconds of the most recent update check attempt.
    pub last_checked_unix: u64,
    /// Most recently discovered release tag (e.g. `v0.5.1`).
    pub latest_tag: String,
    /// Most recent release tag successfully installed by the updater.
    pub last_updated_tag: String,
    /// Unix epoch seconds of the most recent successful OTA install.
    pub last_updated_unix: u64,
    /// Last error recorded during a background update attempt, if any.
    pub last_error: String,
}

impl Default for UpdateState {
    fn default() -> Self {
        Self {
            auto_update: true,
            last_checked_unix: 0,
            latest_tag: String::new(),
            last_updated_tag: String::new(),
            last_updated_unix: 0,
            last_error: String::new(),
        }
    }
}

/// Result returned by [`check_for_update`].
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct UpdateCheckResult {
    /// Current compiled version (without leading `v`).
    pub current_version: String,
    /// Latest validated release tag reported by the release server.
    pub latest_tag: String,
    /// Whether `latest_tag` is strictly newer than `current_version`.
    pub update_available: bool,
    /// Effective release base URL queried.
    pub release_base_url: String,
    /// Effective auto-update setting after environment overrides.
    pub auto_update: bool,
}

/// Options controlling [`install_update`].
#[derive(Debug, Clone, Default)]
pub struct UpdateInstallOptions {
    /// Explicit release tag (e.g. `v0.5.1`); `None` queries `latest`.
    pub target_version: Option<String>,
    /// Reinstall even when the resolved tag matches or is older than [`CURRENT_VERSION`].
    pub force: bool,
    /// Optional release base URL override (defaults to `VIGILL_DOWNLOAD_URL` or [`DEFAULT_RELEASE_BASE_URL`]).
    pub release_base_url: Option<String>,
    /// Optional destination binary override (defaults to `std::env::current_exe()`).
    pub target_binary: Option<PathBuf>,
    /// Background mode skips overwriting binaries inside local Cargo `target/debug/` or `target/release/` directories.
    pub background: bool,
    /// Restart an installed OS background daemon (`systemd`/`launchd`) after updating.
    pub restart_daemon: bool,
    /// Optional home directory override used when restarting the daemon.
    pub home: Option<PathBuf>,
}

/// Summary returned by [`install_update`] and [`maybe_run_background_ota_update`].
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct UpdateInstallReport {
    /// Whether a new binary was downloaded, verified, and installed.
    pub updated: bool,
    /// Whether the installed version was already up to date.
    pub already_up_to_date: bool,
    /// Previous compiled version string.
    pub previous_version: String,
    /// Newly installed (or current) release tag/version.
    pub new_version: String,
    /// Target triple selected for the installed archive.
    pub target_triple: String,
    /// Path to the updated executable on disk.
    pub binary_path: PathBuf,
    /// Verified lowercase hex SHA-256 digest of the downloaded archive.
    pub sha256: String,
    /// Whether an installed background daemon was restarted cleanly.
    pub daemon_restarted: bool,
    /// Human-readable status summary.
    pub detail: String,
}

struct UpdateLockGuard {
    _mem: MutexGuard<'static, ()>,
    path: PathBuf,
}

impl Drop for UpdateLockGuard {
    fn drop(&mut self) {
        let _ = fs::remove_file(&self.path);
    }
}

struct TempDirGuard {
    path: PathBuf,
}

impl Drop for TempDirGuard {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.path);
    }
}

fn now_unix_secs() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| d.as_secs())
}

fn build_ureq_agent(timeout: Duration) -> ureq::Agent {
    ureq::AgentBuilder::new()
        .timeout_connect(Duration::from_secs(timeout.as_secs().clamp(1, 10)))
        .timeout(timeout)
        .build()
}

fn acquire_update_lock(store_dir: &Path) -> Result<UpdateLockGuard> {
    let mem = UPDATE_MUTEX
        .get_or_init(|| Mutex::new(()))
        .lock()
        .unwrap_or_else(PoisonError::into_inner);
    fs::create_dir_all(store_dir)?;
    let lock_path = store_dir.join(UPDATE_LOCK_FILE);
    let deadline = Instant::now() + UPDATE_LOCK_WAIT_TIMEOUT;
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
                let _ = writeln!(file, "{}", std::process::id());
                return Ok(UpdateLockGuard {
                    _mem: mem,
                    path: lock_path,
                });
            }
            Err(err) if err.kind() == std::io::ErrorKind::AlreadyExists => {
                if let Ok(meta) = fs::metadata(&lock_path)
                    && let Ok(modified) = meta.modified()
                    && let Ok(age) = SystemTime::now().duration_since(modified)
                    && age.as_secs() >= UPDATE_LOCK_STALE_SECS
                {
                    let _ = fs::remove_file(&lock_path);
                    continue;
                }
                if Instant::now() >= deadline {
                    return Err(VigillError::Crypto(
                        "timed out waiting for Vigill update lock".to_owned(),
                    ));
                }
                std::thread::sleep(Duration::from_millis(50));
            }
            Err(err) => return Err(VigillError::Io(err)),
        }
    }
}

/// Parses a `MAJOR.MINOR.PATCH` semantic version (with optional leading `v`, `-prerelease`, `+build`).
///
/// Returns `(major, minor, patch, is_stable)` where `is_stable` is `true` when there is no
/// `-prerelease` suffix.
#[must_use]
pub fn parse_semver(raw: &str) -> Option<(u64, u64, u64, bool)> {
    let trimmed = raw.trim();
    let without_v = trimmed
        .strip_prefix('v')
        .or_else(|| trimmed.strip_prefix('V'))
        .unwrap_or(trimmed);
    let without_build = without_v
        .split_once('+')
        .map_or(without_v, |(core, _)| core);
    let (core, is_stable) = match without_build.split_once('-') {
        Some((c, pre)) if !pre.is_empty() => (c, false),
        Some(_) => return None,
        None => (without_build, true),
    };
    let mut parts = core.split('.');
    let major = parts.next()?.parse::<u64>().ok()?;
    let minor = parts.next()?.parse::<u64>().ok()?;
    let patch = parts.next()?.parse::<u64>().ok()?;
    if parts.next().is_some() {
        return None;
    }
    Some((major, minor, patch, is_stable))
}

/// Returns `true` when `candidate` is strictly newer than `current` according to semver precedence.
#[must_use]
pub fn is_newer_version(current: &str, candidate: &str) -> bool {
    let (Some(cur), Some(cand)) = (parse_semver(current), parse_semver(candidate)) else {
        return false;
    };
    cand > cur
}

/// Validates a release tag string (requires leading `v`, valid semver, and safe path characters).
///
/// # Errors
///
/// Returns [`VigillError::InvalidInput`] if the tag is malformed or contains unsafe characters.
pub fn validate_release_tag(raw: &str) -> Result<String> {
    let trimmed = raw.trim();
    if trimmed.is_empty()
        || !trimmed.starts_with('v')
        || trimmed.contains("..")
        || !trimmed
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'_' | b'-'))
        || parse_semver(trimmed).is_none()
    {
        return Err(VigillError::Validation {
            field: "release_tag",
            reason: format!("invalid release tag `{trimmed}` (expected e.g. `v0.5.1`)"),
        });
    }
    Ok(trimmed.to_owned())
}

/// Resolves and validates the release download base URL.
///
/// Precedence: explicit `override_url` -> `VIGILL_DOWNLOAD_URL` env var -> [`DEFAULT_RELEASE_BASE_URL`].
///
/// # Errors
///
/// Returns [`VigillError::Crypto`] if the URL uses an insecure non-loopback scheme.
pub fn resolve_release_base_url(override_url: Option<&str>) -> Result<String> {
    let raw = override_url
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_owned)
        .or_else(|| {
            std::env::var("VIGILL_DOWNLOAD_URL")
                .ok()
                .map(|s| s.trim().to_owned())
                .filter(|s| !s.is_empty())
        })
        .unwrap_or_else(|| DEFAULT_RELEASE_BASE_URL.to_owned());
    validate_cloud_server_url(&raw)
}

fn env_flag_truthy(name: &str) -> bool {
    std::env::var(name).is_ok_and(|v| {
        matches!(
            v.trim().to_ascii_lowercase().as_str(),
            "1" | "true" | "yes" | "on"
        )
    })
}

fn env_flag_falsy(name: &str) -> bool {
    std::env::var(name).is_ok_and(|v| {
        matches!(
            v.trim().to_ascii_lowercase().as_str(),
            "0" | "false" | "no" | "off"
        )
    })
}

/// Computes whether automatic OTA updates are effectively enabled after env overrides.
#[must_use]
pub fn auto_update_enabled(state: &UpdateState) -> bool {
    if env_flag_truthy("VIGILL_NO_AUTO_UPDATE")
        || env_flag_falsy("VIGILL_AUTO_UPDATE")
        || env_flag_truthy("CI")
    {
        return false;
    }
    state.auto_update
}

/// Loads [`UpdateState`] from `<store_dir>/update_state.json`, returning defaults if absent or corrupt.
#[must_use]
pub fn load_update_state(store_dir: &Path) -> UpdateState {
    let path = store_dir.join(UPDATE_STATE_FILE);
    let Ok(raw) = fs::read_to_string(path) else {
        return UpdateState::default();
    };
    serde_json::from_str(&raw).unwrap_or_default()
}

/// Atomically persists [`UpdateState`] to `<store_dir>/update_state.json` (`0600` on Unix).
///
/// # Errors
///
/// Returns [`VigillError`] on I/O or JSON serialization failure.
pub fn save_update_state(store_dir: &Path, state: &UpdateState) -> Result<()> {
    fs::create_dir_all(store_dir)?;
    let path = store_dir.join(UPDATE_STATE_FILE);
    let tmp = store_dir.join(format!(
        "{UPDATE_STATE_FILE}.{}.{}.tmp",
        std::process::id(),
        TMP_COUNTER.fetch_add(1, Ordering::Relaxed)
    ));
    let data = serde_json::to_string_pretty(state)?;
    let mut opts = fs::OpenOptions::new();
    opts.write(true).create(true).truncate(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        opts.mode(0o600);
    }
    {
        let mut file = opts.open(&tmp)?;
        file.write_all(format!("{data}\n").as_bytes())?;
        file.sync_all()?;
    }
    fs::rename(&tmp, &path)?;
    Ok(())
}

/// Updates the `auto_update` preference in `<store_dir>/update_state.json` and returns the saved state.
///
/// # Errors
///
/// Returns [`VigillError`] if writing the state file fails.
pub fn set_auto_update_enabled(store_dir: &Path, enabled: bool) -> Result<UpdateState> {
    let mut state = load_update_state(store_dir);
    state.auto_update = enabled;
    save_update_state(store_dir, &state)?;
    Ok(state)
}

/// Returns the cached newer release tag from `update_state.json` with zero network I/O.
#[must_use]
pub fn cached_available_update(store_dir: &Path) -> Option<String> {
    if env_flag_truthy("VIGILL_NO_UPDATE_CHECK") || env_flag_truthy("CI") {
        return None;
    }
    newer_cached_tag(load_update_state(store_dir))
}

fn newer_cached_tag(state: UpdateState) -> Option<String> {
    (!state.latest_tag.is_empty() && is_newer_version(CURRENT_VERSION, &state.latest_tag))
        .then_some(state.latest_tag)
}

/// Returns `true` when background auto-update is enabled and the check interval has elapsed.
#[must_use]
pub fn should_check_for_update(store_dir: &Path) -> bool {
    let state = load_update_state(store_dir);
    auto_update_enabled(&state) && check_interval_elapsed(&state)
}

fn check_interval_elapsed(state: &UpdateState) -> bool {
    now_unix_secs().saturating_sub(state.last_checked_unix) >= UPDATE_CHECK_INTERVAL_SECS
}

#[cfg(all(target_os = "macos", target_arch = "x86_64"))]
fn is_macos_rosetta() -> bool {
    std::process::Command::new("sysctl")
        .args(["-n", "sysctl.proc_translated"])
        .output()
        .is_ok_and(|out| out.status.success() && String::from_utf8_lossy(&out.stdout).trim() == "1")
}

/// Returns ordered prebuilt Rust target triples compatible with the current host OS and CPU.
#[must_use]
pub fn candidate_targets() -> Vec<&'static str> {
    #[cfg(all(target_os = "macos", target_arch = "aarch64"))]
    {
        vec!["aarch64-apple-darwin"]
    }
    #[cfg(all(target_os = "macos", target_arch = "x86_64"))]
    {
        if is_macos_rosetta() {
            vec!["aarch64-apple-darwin", "x86_64-apple-darwin"]
        } else {
            vec!["x86_64-apple-darwin"]
        }
    }
    #[cfg(all(target_os = "linux", target_arch = "x86_64"))]
    {
        if cfg!(target_env = "musl") {
            vec!["x86_64-unknown-linux-musl", "x86_64-unknown-linux-gnu"]
        } else {
            vec!["x86_64-unknown-linux-gnu", "x86_64-unknown-linux-musl"]
        }
    }
    #[cfg(all(target_os = "linux", target_arch = "aarch64"))]
    {
        if cfg!(target_env = "musl") {
            vec!["aarch64-unknown-linux-musl", "aarch64-unknown-linux-gnu"]
        } else {
            vec!["aarch64-unknown-linux-gnu", "aarch64-unknown-linux-musl"]
        }
    }
    #[cfg(all(target_os = "windows", target_arch = "x86_64"))]
    {
        vec!["x86_64-pc-windows-msvc"]
    }
    #[cfg(all(target_os = "windows", target_arch = "aarch64"))]
    {
        vec!["aarch64-pc-windows-msvc"]
    }
    #[cfg(not(any(
        all(
            target_os = "macos",
            any(target_arch = "aarch64", target_arch = "x86_64")
        ),
        all(
            target_os = "linux",
            any(target_arch = "aarch64", target_arch = "x86_64")
        ),
        all(
            target_os = "windows",
            any(target_arch = "aarch64", target_arch = "x86_64")
        ),
    )))]
    {
        Vec::new()
    }
}

/// Returns the release archive filename for `target` matching `.github/workflows/release.yml`.
#[must_use]
pub fn archive_filename(target: &str) -> String {
    if target.contains("windows") {
        format!("vigill-{target}.zip")
    } else {
        format!("vigill-{target}.tar.gz")
    }
}

fn read_body_capped(resp: ureq::Response, max_bytes: u64, label: &str) -> Result<Vec<u8>> {
    let mut reader = resp.into_reader().take(max_bytes.saturating_add(1));
    let mut bytes = Vec::new();
    reader
        .read_to_end(&mut bytes)
        .map_err(|e| VigillError::Crypto(format!("failed reading {label}: {e}")))?;
    if bytes.len() as u64 > max_bytes {
        return Err(VigillError::Crypto(format!(
            "{label} exceeded maximum allowed size ({max_bytes} bytes)"
        )));
    }
    Ok(bytes)
}

fn parse_sha256sums(manifest: &str) -> BTreeMap<String, String> {
    let mut out = BTreeMap::new();
    for line in manifest.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() || trimmed.starts_with('#') {
            continue;
        }
        let mut parts = trimmed.split_whitespace();
        let (Some(digest), Some(raw_name)) = (parts.next(), parts.next()) else {
            continue;
        };
        if digest.len() == 64 && digest.bytes().all(|b| b.is_ascii_hexdigit()) {
            let name = raw_name.trim_start_matches('*');
            if !name.is_empty() {
                out.insert(name.to_owned(), digest.to_ascii_lowercase());
            }
        }
    }
    out
}

fn parse_latest_tag_response(body: &str) -> Result<String> {
    let trimmed = body.trim();
    if trimmed.starts_with('{') {
        let val: Value = serde_json::from_str(trimmed)?;
        let tag = val
            .get("tag")
            .or_else(|| val.get("tag_name"))
            .and_then(Value::as_str)
            .ok_or_else(|| {
                VigillError::Crypto("missing `tag` field in release metadata".to_owned())
            })?;
        return validate_release_tag(tag);
    }
    let first_line = trimmed.lines().next().unwrap_or_default();
    validate_release_tag(first_line)
}

/// Checks the release server for a newer Vigill CLI version and updates `update_state.json`.
///
/// # Errors
///
/// Returns [`VigillError`] on invalid release URL, network failure, or malformed tag response.
pub fn check_for_update(
    store_dir: &Path,
    release_base_url: Option<&str>,
) -> Result<UpdateCheckResult> {
    let base = resolve_release_base_url(release_base_url)?;
    let url = format!("{base}/latest");
    let resp = build_ureq_agent(CHECK_HTTP_TIMEOUT)
        .get(&url)
        .call()
        .map_err(|e| VigillError::Crypto(format!("update check failed: {e}")))?;
    let bytes = read_body_capped(resp, 64 * 1024, "release metadata")?;
    let body = String::from_utf8_lossy(&bytes);
    let latest_tag = parse_latest_tag_response(&body)?;

    let mut state = load_update_state(store_dir);
    state.last_checked_unix = now_unix_secs();
    state.latest_tag.clone_from(&latest_tag);
    state.last_error.clear();
    let _ = save_update_state(store_dir, &state);

    Ok(UpdateCheckResult {
        current_version: CURRENT_VERSION.to_owned(),
        update_available: is_newer_version(CURRENT_VERSION, &latest_tag),
        latest_tag,
        release_base_url: base,
        auto_update: auto_update_enabled(&state),
    })
}

fn is_local_cargo_build_path(path: &Path) -> bool {
    let s = path.to_string_lossy().replace('\\', "/");
    s.contains("/target/debug/") || s.contains("/target/release/")
}

fn extract_archive(archive_path: &Path, dest_dir: &Path) -> Result<()> {
    let name = archive_path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or_default();
    if name.ends_with(".tar.gz") || name.ends_with(".tgz") {
        let status = std::process::Command::new("tar")
            .arg("-xzf")
            .arg(archive_path)
            .arg("-C")
            .arg(dest_dir)
            .status()
            .map_err(|e| VigillError::Crypto(format!("failed to invoke tar: {e}")))?;
        if !status.success() {
            return Err(VigillError::Crypto(format!(
                "tar extraction failed for {name} (exit {status})"
            )));
        }
        return Ok(());
    }
    if name.ends_with(".zip") {
        let tar_ok = std::process::Command::new("tar")
            .arg("-xf")
            .arg(archive_path)
            .arg("-C")
            .arg(dest_dir)
            .status()
            .is_ok_and(|s| s.success());
        if tar_ok {
            return Ok(());
        }
        let unzip_ok = std::process::Command::new("unzip")
            .arg("-oq")
            .arg(archive_path)
            .arg("-d")
            .arg(dest_dir)
            .status()
            .is_ok_and(|s| s.success());
        if unzip_ok {
            return Ok(());
        }
        #[cfg(target_os = "windows")]
        {
            let cmd = format!(
                "Expand-Archive -LiteralPath '{}' -DestinationPath '{}' -Force",
                archive_path.display().to_string().replace('\'', "''"),
                dest_dir.display().to_string().replace('\'', "''"),
            );
            let ps_ok = std::process::Command::new("powershell")
                .args(["-NoProfile", "-NonInteractive", "-Command", &cmd])
                .status()
                .is_ok_and(|s| s.success());
            if ps_ok {
                return Ok(());
            }
        }
        return Err(VigillError::Crypto(format!(
            "failed to extract zip archive {name}"
        )));
    }
    Err(VigillError::Crypto(format!(
        "unsupported archive format: {name}"
    )))
}

fn find_extracted_binary(dir: &Path, expected_name: &str) -> Option<PathBuf> {
    let entries = fs::read_dir(dir).ok()?;
    for entry in entries.flatten() {
        let path = entry.path();
        let Ok(meta) = fs::symlink_metadata(&path) else {
            continue;
        };
        if meta.file_type().is_symlink() {
            continue;
        }
        if meta.is_file() && path.file_name().and_then(|n| n.to_str()) == Some(expected_name) {
            return Some(path);
        }
        if meta.is_dir()
            && let Some(found) = find_extracted_binary(&path, expected_name)
        {
            return Some(found);
        }
    }
    None
}

fn smoke_test_binary(path: &Path) -> Result<()> {
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let mut perms = fs::metadata(path)?.permissions();
        perms.set_mode(0o755);
        fs::set_permissions(path, perms)?;
    }
    let out = std::process::Command::new(path)
        .arg("--version")
        .output()
        .map_err(|e| VigillError::Crypto(format!("failed running extracted binary: {e}")))?;
    if !out.status.success() {
        return Err(VigillError::Crypto(format!(
            "extracted binary failed `--version` check (exit {})",
            out.status
        )));
    }
    let combined = format!(
        "{}{}",
        String::from_utf8_lossy(&out.stdout),
        String::from_utf8_lossy(&out.stderr)
    );
    if !combined.to_ascii_lowercase().contains("vigill") {
        return Err(VigillError::Crypto(
            "extracted binary `--version` output did not identify as vigill".to_owned(),
        ));
    }
    Ok(())
}

fn replace_binary_atomically(extracted: &Path, target: &Path) -> Result<()> {
    let parent = target.parent().ok_or_else(|| VigillError::Validation {
        field: "target_binary",
        reason: format!("target binary has no parent: {}", target.display()),
    })?;
    fs::create_dir_all(parent)?;

    #[cfg(windows)]
    {
        let old_path = target.with_extension("exe.old");
        if old_path.exists() {
            let _ = fs::remove_file(&old_path);
        }
        if target.exists() {
            let _ = fs::rename(target, &old_path);
        }
        fs::copy(extracted, target)?;
        return Ok(());
    }

    #[cfg(not(windows))]
    {
        use std::os::unix::fs::PermissionsExt;
        let tmp_name = format!(
            ".vigill.update.{}.{}.tmp",
            std::process::id(),
            TMP_COUNTER.fetch_add(1, Ordering::Relaxed)
        );
        let tmp_path = parent.join(tmp_name);
        fs::copy(extracted, &tmp_path)?;
        let mut perms = fs::metadata(&tmp_path)?.permissions();
        perms.set_mode(0o755);
        fs::set_permissions(&tmp_path, perms)?;
        if let Ok(file) = fs::OpenOptions::new().read(true).open(&tmp_path) {
            let _ = file.sync_all();
        }
        if let Err(err) = fs::rename(&tmp_path, target) {
            let _ = fs::remove_file(&tmp_path);
            return Err(VigillError::Io(err));
        }
        Ok(())
    }
}

/// Downloads, verifies (`SHA256SUMS`), smoke-tests, and atomically installs a Vigill CLI release.
///
/// # Errors
///
/// Returns [`VigillError`] on lock contention, invalid URL/tag, missing/mismatched SHA-256 digest,
/// archive extraction failure, smoke-test failure, or filesystem replacement error.
pub fn install_update(
    store_dir: &Path,
    opts: &UpdateInstallOptions,
) -> Result<UpdateInstallReport> {
    let _lock = acquire_update_lock(store_dir)?;
    let base = resolve_release_base_url(opts.release_base_url.as_deref())?;

    let target_tag = match opts.target_version.as_deref() {
        Some(v) => validate_release_tag(v)?,
        None => {
            let url = format!("{base}/latest");
            let resp = build_ureq_agent(CHECK_HTTP_TIMEOUT)
                .get(&url)
                .call()
                .map_err(|e| VigillError::Crypto(format!("update check failed: {e}")))?;
            let bytes = read_body_capped(resp, 64 * 1024, "release metadata")?;
            parse_latest_tag_response(&String::from_utf8_lossy(&bytes))?
        }
    };

    let target_binary = match &opts.target_binary {
        Some(p) => p.clone(),
        None => {
            let exe = std::env::current_exe()?;
            exe.canonicalize().unwrap_or(exe)
        }
    };

    if !opts.force
        && opts.target_version.is_none()
        && !is_newer_version(CURRENT_VERSION, &target_tag)
    {
        let mut state = load_update_state(store_dir);
        state.last_checked_unix = now_unix_secs();
        state.latest_tag.clone_from(&target_tag);
        state.last_error.clear();
        let _ = save_update_state(store_dir, &state);
        return Ok(UpdateInstallReport {
            updated: false,
            already_up_to_date: true,
            previous_version: CURRENT_VERSION.to_owned(),
            new_version: target_tag,
            target_triple: String::new(),
            binary_path: target_binary,
            sha256: String::new(),
            daemon_restarted: false,
            detail: format!("vigill v{CURRENT_VERSION} is already up to date."),
        });
    }

    if opts.background && is_local_cargo_build_path(&target_binary) {
        return Ok(UpdateInstallReport {
            updated: false,
            already_up_to_date: false,
            previous_version: CURRENT_VERSION.to_owned(),
            new_version: target_tag,
            target_triple: String::new(),
            binary_path: target_binary,
            sha256: String::new(),
            daemon_restarted: false,
            detail: "Skipping background OTA overwrite for local Cargo build binary.".to_owned(),
        });
    }

    let targets = candidate_targets();
    if targets.is_empty() {
        return Err(VigillError::Crypto(
            "no prebuilt Vigill release target matches this platform".to_owned(),
        ));
    }

    let tag_base = format!("{base}/download/{target_tag}");
    let sums_url = format!("{tag_base}/SHA256SUMS");
    let sums_resp = build_ureq_agent(DOWNLOAD_HTTP_TIMEOUT)
        .get(&sums_url)
        .call()
        .map_err(|e| VigillError::Crypto(format!("failed fetching SHA256SUMS: {e}")))?;
    let sums_bytes = read_body_capped(sums_resp, MAX_MANIFEST_BYTES, "SHA256SUMS")?;
    let sums_text = String::from_utf8_lossy(&sums_bytes);
    let checksums = parse_sha256sums(&sums_text);
    if checksums.is_empty() {
        return Err(VigillError::Crypto(
            "SHA256SUMS manifest is missing or contains no valid SHA-256 entries".to_owned(),
        ));
    }

    let bin_name = if cfg!(windows) {
        "vigill.exe"
    } else {
        "vigill"
    };
    let mut last_err = String::new();

    for target in targets {
        let archive = archive_filename(target);
        let Some(expected_sha) = checksums.get(&archive) else {
            last_err = format!("archive {archive} not listed in SHA256SUMS");
            continue;
        };
        let archive_url = format!("{tag_base}/{archive}");
        let resp = match build_ureq_agent(DOWNLOAD_HTTP_TIMEOUT)
            .get(&archive_url)
            .call()
        {
            Ok(r) => r,
            Err(e) => {
                last_err = format!("failed downloading {archive}: {e}");
                continue;
            }
        };
        let archive_bytes = read_body_capped(resp, MAX_ARCHIVE_BYTES, &archive)?;
        let actual_sha = hex::encode(sha256_bytes(&archive_bytes));
        if !constant_time_eq(actual_sha.as_bytes(), expected_sha.as_bytes()) {
            return Err(VigillError::Crypto(format!(
                "SHA-256 checksum mismatch for {archive} (expected {expected_sha}, got {actual_sha})"
            )));
        }

        let work_dir = store_dir.join(format!(
            "tmp-update-{}-{}",
            std::process::id(),
            TMP_COUNTER.fetch_add(1, Ordering::Relaxed)
        ));
        let extract_dir = work_dir.join("extract");
        fs::create_dir_all(&extract_dir)?;
        let _cleanup = TempDirGuard {
            path: work_dir.clone(),
        };

        let archive_path = work_dir.join(&archive);
        fs::write(&archive_path, &archive_bytes)?;
        extract_archive(&archive_path, &extract_dir)?;
        let Some(extracted_bin) = find_extracted_binary(&extract_dir, bin_name) else {
            last_err = format!("could not locate {bin_name} inside {archive}");
            continue;
        };

        if let Err(err) = smoke_test_binary(&extracted_bin) {
            if cfg!(target_os = "linux") && target.ends_with("-gnu") {
                last_err = format!("{target} failed smoke test ({err}); trying fallback");
                continue;
            }
            return Err(err);
        }

        replace_binary_atomically(&extracted_bin, &target_binary)?;

        let mut state = load_update_state(store_dir);
        let now = now_unix_secs();
        state.latest_tag.clone_from(&target_tag);
        state.last_checked_unix = now;
        state.last_updated_tag.clone_from(&target_tag);
        state.last_updated_unix = now;
        state.last_error.clear();
        let _ = save_update_state(store_dir, &state);

        let daemon_restarted = if opts.restart_daemon {
            if let Some(home_dir) = opts.home.clone().or_else(dirs::home_dir) {
                let platform = DaemonPlatform::current();
                let st = daemon_status(&home_dir, platform);
                if st.installed {
                    activate_daemon(platform, &st.service_path).started
                } else {
                    false
                }
            } else {
                false
            }
        } else {
            false
        };

        return Ok(UpdateInstallReport {
            updated: true,
            already_up_to_date: false,
            previous_version: CURRENT_VERSION.to_owned(),
            new_version: target_tag.clone(),
            target_triple: target.to_owned(),
            binary_path: target_binary.clone(),
            sha256: actual_sha,
            daemon_restarted,
            detail: format!(
                "Updated vigill v{CURRENT_VERSION} -> {target_tag} ({target}) at {}",
                target_binary.display()
            ),
        });
    }

    Err(VigillError::Crypto(if last_err.is_empty() {
        format!("no installable archive found for {target_tag}")
    } else {
        last_err
    }))
}

/// Checks for and installs an OTA update in the background when due (`UPDATE_CHECK_INTERVAL_SECS`).
///
/// Errors are recorded in `update_state.json` and advance `last_checked_unix` so failures back off
/// instead of retrying aggressively.
///
/// # Errors
///
/// Returns [`VigillError`] if the update check or verified install fails.
pub fn maybe_run_background_ota_update(
    store_dir: &Path,
    home: Option<&Path>,
) -> Result<Option<UpdateInstallReport>> {
    if !should_check_for_update(store_dir) {
        return Ok(None);
    }
    let check = match check_for_update(store_dir, None) {
        Ok(c) => c,
        Err(err) => {
            let mut state = load_update_state(store_dir);
            state.last_checked_unix = now_unix_secs();
            state.last_error = err.to_string();
            let _ = save_update_state(store_dir, &state);
            return Err(err);
        }
    };
    if !check.update_available {
        return Ok(None);
    }
    let opts = UpdateInstallOptions {
        background: true,
        restart_daemon: false,
        home: home.map(Path::to_path_buf),
        ..Default::default()
    };
    match install_update(store_dir, &opts) {
        Ok(rep) => Ok(Some(rep)),
        Err(err) => {
            let mut state = load_update_state(store_dir);
            state.last_checked_unix = now_unix_secs();
            state.last_error = err.to_string();
            let _ = save_update_state(store_dir, &state);
            Err(err)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::net::TcpListener;
    use std::sync::Arc;
    use std::sync::atomic::AtomicBool;
    use tempfile::tempdir;

    #[test]
    fn semver_parsing_and_comparison_work_across_channels() {
        assert_eq!(parse_semver("v0.5.1"), Some((0, 5, 1, true)));
        assert_eq!(parse_semver("0.5.1"), Some((0, 5, 1, true)));
        assert_eq!(parse_semver("v1.2.3-beta.1+meta"), Some((1, 2, 3, false)));
        assert_eq!(parse_semver("not-a-version"), None);
        assert_eq!(parse_semver("v1.2"), None);

        assert!(is_newer_version("0.5.0", "v0.5.1"));
        assert!(is_newer_version("0.5.0", "v0.6.0"));
        assert!(is_newer_version("0.5.0", "v1.0.0"));
        assert!(is_newer_version("0.5.1-rc.1", "v0.5.1"));
        assert!(!is_newer_version("0.5.1", "v0.5.1"));
        assert!(!is_newer_version("0.5.1", "v0.5.0"));
        assert!(!is_newer_version("0.5.1", "v0.5.1-rc.1"));
    }

    #[test]
    fn release_tag_validation_rejects_traversal_and_invalid_tags() {
        assert_eq!(validate_release_tag("v0.5.1").expect("valid"), "v0.5.1");
        assert_eq!(
            validate_release_tag("v1.2.3-rc.1").expect("valid rc"),
            "v1.2.3-rc.1"
        );
        assert!(validate_release_tag("latest").is_err());
        assert!(validate_release_tag("0.5.1").is_err());
        assert!(validate_release_tag("../v1.0.0").is_err());
        assert!(validate_release_tag("v1.0.0/evil").is_err());
        assert!(validate_release_tag("v1.0.0\nrm -rf").is_err());
    }

    #[test]
    fn sha256sums_parser_handles_text_and_binary_modes() {
        let digest_a = "a".repeat(64);
        let digest_b = "B".repeat(64);
        let manifest = format!(
            "# comment\n{digest_a}  vigill-x86_64-unknown-linux-gnu.tar.gz\n{digest_b} *vigill-aarch64-apple-darwin.tar.gz\nbadline\n"
        );
        let parsed = parse_sha256sums(&manifest);
        assert_eq!(
            parsed.get("vigill-x86_64-unknown-linux-gnu.tar.gz"),
            Some(&digest_a)
        );
        assert_eq!(
            parsed.get("vigill-aarch64-apple-darwin.tar.gz"),
            Some(&"b".repeat(64))
        );
        assert_eq!(parsed.len(), 2);
    }

    #[test]
    fn update_state_persistence_toggle_and_cached_hint() {
        // Checks the saved state only: CI and user settings switch update checks off by environment.
        let store = tempdir().expect("store");
        let initial = load_update_state(store.path());
        assert!(initial.auto_update);
        assert!(check_interval_elapsed(&initial));
        assert_eq!(newer_cached_tag(initial), None);

        let off = set_auto_update_enabled(store.path(), false).expect("disable");
        assert!(!off.auto_update);
        assert!(!should_check_for_update(store.path()));

        let mut on = set_auto_update_enabled(store.path(), true).expect("enable");
        on.latest_tag = "v99.0.0".to_owned();
        on.last_checked_unix = now_unix_secs();
        save_update_state(store.path(), &on).expect("save");
        let saved = load_update_state(store.path());
        assert!(saved.auto_update);
        assert!(!check_interval_elapsed(&saved));
        assert_eq!(newer_cached_tag(saved).as_deref(), Some("v99.0.0"));
    }

    #[cfg(unix)]
    #[test]
    fn ota_check_verified_install_tamper_rejection_and_dev_guard() {
        use std::os::unix::fs::PermissionsExt;

        let store = tempdir().expect("store");
        let pkg_dir = tempdir().expect("pkg");
        let install_dir = tempdir().expect("install");
        let target_triple = candidate_targets()[0];
        let archive_name = archive_filename(target_triple);

        let fake_bin = pkg_dir.path().join("vigill");
        fs::write(&fake_bin, "#!/bin/sh\necho \"vigill 9.9.9\"\n").expect("write fake bin");
        let mut perms = fs::metadata(&fake_bin).expect("meta").permissions();
        perms.set_mode(0o755);
        fs::set_permissions(&fake_bin, perms).expect("chmod");

        let archive_path = pkg_dir.path().join(&archive_name);
        let tar_status = std::process::Command::new("tar")
            .arg("-czf")
            .arg(&archive_path)
            .arg("-C")
            .arg(pkg_dir.path())
            .arg("vigill")
            .status()
            .expect("tar pack");
        assert!(tar_status.success());

        let archive_bytes = fs::read(&archive_path).expect("read archive");
        let real_sha = hex::encode(sha256_bytes(&archive_bytes));
        let manifest = format!("{real_sha}  {archive_name}\n");

        let listener = TcpListener::bind("127.0.0.1:0").expect("bind");
        let port = listener.local_addr().expect("addr").port();
        let base_url = format!("http://127.0.0.1:{port}");
        let tamper = Arc::new(AtomicBool::new(false));
        let tamper_bg = Arc::clone(&tamper);
        let archive_bg = archive_bytes.clone();
        let manifest_bg = manifest.clone();
        let archive_name_bg = archive_name.clone();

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
                let target = first_line.split_whitespace().nth(1).unwrap_or("");
                if target == "/__stop" {
                    let _ = stream.write_all(
                        b"HTTP/1.1 200 OK\r\nContent-Length: 2\r\nConnection: close\r\n\r\n{}",
                    );
                    break;
                }
                let (status, ct, body) = if target == "/latest" {
                    (
                        "200 OK",
                        "application/json",
                        r#"{"tag":"v9.9.9"}"#.as_bytes().to_vec(),
                    )
                } else if target == "/download/v9.9.9/SHA256SUMS" {
                    ("200 OK", "text/plain", manifest_bg.as_bytes().to_vec())
                } else if target == format!("/download/v9.9.9/{archive_name_bg}") {
                    let mut bytes = archive_bg.clone();
                    if tamper_bg.load(Ordering::SeqCst)
                        && let Some(last) = bytes.last_mut()
                    {
                        *last ^= 0xFF;
                    }
                    ("200 OK", "application/gzip", bytes)
                } else {
                    ("404 Not Found", "text/plain", b"not found".to_vec())
                };
                let header = format!(
                    "HTTP/1.1 {status}\r\nContent-Type: {ct}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                    body.len()
                );
                let _ = stream.write_all(header.as_bytes());
                let _ = stream.write_all(&body);
            }
        });

        let checked = check_for_update(store.path(), Some(&base_url)).expect("check");
        assert!(checked.update_available);
        assert_eq!(checked.latest_tag, "v9.9.9");

        // Background mode refuses to overwrite a local Cargo build path
        let dev_bin = install_dir.path().join("target/debug/vigill");
        let dev_rep = install_update(
            store.path(),
            &UpdateInstallOptions {
                release_base_url: Some(base_url.clone()),
                target_binary: Some(dev_bin.clone()),
                background: true,
                ..Default::default()
            },
        )
        .expect("dev guard");
        assert!(!dev_rep.updated);
        assert!(!dev_bin.exists());

        // Tampered archive is rejected and leaves existing binary intact
        let target_bin = install_dir.path().join("vigill");
        fs::write(&target_bin, b"ORIGINAL").expect("write original");
        tamper.store(true, Ordering::SeqCst);
        let err = install_update(
            store.path(),
            &UpdateInstallOptions {
                release_base_url: Some(base_url.clone()),
                target_binary: Some(target_bin.clone()),
                ..Default::default()
            },
        )
        .expect_err("tamper must fail");
        assert!(err.to_string().contains("checksum mismatch"));
        assert_eq!(fs::read(&target_bin).expect("read orig"), b"ORIGINAL");

        // Authentic archive verifies SHA-256, smoke-tests, replaces atomically, and updates state
        tamper.store(false, Ordering::SeqCst);
        let rep = install_update(
            store.path(),
            &UpdateInstallOptions {
                release_base_url: Some(base_url.clone()),
                target_binary: Some(target_bin.clone()),
                ..Default::default()
            },
        )
        .expect("install");
        assert!(rep.updated);
        assert_eq!(rep.new_version, "v9.9.9");
        assert_eq!(rep.sha256, real_sha);
        let out = std::process::Command::new(&target_bin)
            .arg("--version")
            .output()
            .expect("exec new");
        assert!(String::from_utf8_lossy(&out.stdout).contains("9.9.9"));
        let saved = load_update_state(store.path());
        assert_eq!(saved.last_updated_tag, "v9.9.9");
        assert!(saved.last_error.is_empty());

        let _ = ureq::get(&format!("{base_url}/__stop")).call();
        srv.join().expect("srv join");
    }
}
