//! Machine-wide event-driven OS-native filesystem watcher (`inotify` / `kqueue` / `ReadDirectoryChangesW`).
//!
//! Watches ALL local AI tool transcript directories across the machine plus `~/.vigill/brain/`
//! itself (so direct edits in Obsidian or VS Code immediately re-index, refresh `_index.yaml`,
//! and sync encrypted deltas to Vigill Cloud) with zero mandatory workspace binding.

use crate::brain::BrainStore;
use crate::bridge::{BridgeConfig, start_bridge_server};
use crate::cloud::{cloud_sync_brain, load_cloud_session, send_brain_heartbeat};
use crate::daemon::{DaemonPlatform, activate_daemon, daemon_status, is_daemon_running};
use crate::dream::{
    DreamSchedule, load_dream_config, spawn_background_inbox_micro_dream,
    spawn_background_periodic_dream,
};
use crate::error::{Result, VigillError};
use crate::presence::send_desktop_notification;
use crate::tap::{auto_tap_machine_wide, known_transcript_dirs};
use crate::update::maybe_run_background_ota_update;
use chrono::Utc;
use notify::{Event, EventKind, RecursiveMode, Watcher};
use std::collections::HashSet;
use std::fs;
use std::path::{Component, Path, PathBuf};
use std::sync::mpsc::{self, RecvTimeoutError};
use std::time::{Duration, Instant, SystemTime};

/// Configuration for [`run_watch`].
#[derive(Debug, Clone)]
pub struct WatchOptions {
    /// Optional home directory override (defaults to OS home directory).
    pub home: Option<PathBuf>,
    /// Debounce window for collapsing rapid bursts of filesystem writes into one cycle.
    pub debounce: Duration,
    /// Safety periodic fallback interval so Dream schedule and cooling run even while quiet.
    pub fallback_interval: Duration,
    /// Maximum sync cycles before returning (`0` = run indefinitely).
    pub max_cycles: u64,
    /// Automatically sync encrypted brain files to Vigill Cloud when `cloud_auth.json` exists.
    pub auto_cloud_sync: bool,
    /// Optional loopback port for the local companion HTTP bridge (`None` disables it).
    pub bridge_port: Option<u16>,
    /// Emit throttled desktop notifications for secret scrubs and updates. Routine captures are silent.
    pub notify: bool,
    /// Periodically check for and install verified OTA CLI updates when running indefinitely.
    pub auto_update: bool,
}

impl Default for WatchOptions {
    fn default() -> Self {
        Self {
            home: None,
            debounce: Duration::from_millis(250),
            fallback_interval: Duration::from_secs(60),
            max_cycles: 0,
            auto_cloud_sync: true,
            bridge_port: None,
            notify: false,
            auto_update: true,
        }
    }
}

/// Summary statistics returned when [`run_watch`] exits (e.g. after `max_cycles`).
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct WatchSummary {
    /// Total autonomous sync cycles executed (including startup cycle).
    pub cycles_run: u64,
    /// Number of cycles triggered immediately by OS filesystem events.
    pub fs_triggered_cycles: u64,
    /// Number of cycles triggered by the periodic fallback tick.
    pub periodic_cycles: u64,
    /// Total brain notes captured from transcripts across all cycles.
    pub total_capsules_ingested: usize,
    /// Number of successful background Vigill Cloud encrypted file syncs completed.
    pub cloud_syncs_completed: u64,
}

/// Runs the machine-wide background Vigill watcher for `brain`.
///
/// # Errors
///
/// Returns [`VigillError::Watch`] if the OS watcher cannot be initialized, or propagates I/O errors.
pub fn run_watch(brain: &mut BrainStore, opts: &WatchOptions) -> Result<WatchSummary> {
    let home = opts.home.clone().or_else(dirs::home_dir);
    let mut summary = WatchSummary::default();
    let brain_dir = brain.brain_dir().to_path_buf();

    let _bridge_guard = opts.bridge_port.filter(|&p| p > 0).and_then(|port| {
        let cfg = BridgeConfig {
            store_dir: brain.store_dir().to_path_buf(),
            workspace: std::env::current_dir().unwrap_or_else(|_| brain.store_dir().to_path_buf()),
            home: home.clone(),
            port,
            static_dir: None,
            allowed_cloud_origin: None,
        };
        match start_bridge_server(cfg) {
            Ok(handle) => {
                tracing::info!(
                    port = handle.port(),
                    "vigill local bridge listening on 127.0.0.1"
                );
                Some(handle)
            }
            Err(err) => {
                tracing::warn!(port, error = %err, "vigill local bridge skipped");
                None
            }
        }
    });

    let (tx, rx) = mpsc::channel::<notify::Result<Event>>();
    let mut watcher = notify::recommended_watcher(move |res| {
        let _ = tx.send(res);
    })
    .map_err(|e| VigillError::Watch(e.to_string()))?;

    // Watch ~/.vigill/brain/ so direct edits in Obsidian/VS Code re-index and sync automatically.
    let canonical_brain = brain_dir
        .canonicalize()
        .unwrap_or_else(|_| brain_dir.clone());
    if let Err(err) = watcher.watch(&canonical_brain, RecursiveMode::Recursive) {
        tracing::warn!(path = %canonical_brain.display(), error = %err, "could not watch brain dir");
    }

    if let Some(ref home_dir) = home {
        for dir in known_transcript_dirs(home_dir) {
            if let Err(err) = watcher.watch(&dir, RecursiveMode::Recursive) {
                tracing::warn!(path = %dir.display(), error = %err, "could not watch transcript dir");
            }
        }
    }

    // Initial startup pass: pick up offline Obsidian/VS Code edits and unread AI transcripts.
    let _ = brain.rebuild_index();
    let initial_tap = match home.as_deref() {
        Some(h) => auto_tap_machine_wide(brain, h)?,
        None => crate::tap::TapSummary::default(),
    };
    let _ = brain.jit_maintain(Utc::now())?;
    summary.cycles_run += 1;
    summary.total_capsules_ingested += initial_tap.capsules_ingested;
    let mut last_heartbeat: Option<Instant> = None;
    let mut cloud_backoff_until: Option<Instant> = None;
    let mut cloud_failures: u32 = 0;
    let mut last_auth_mtime = cloud_auth_mtime(brain.store_dir());
    if opts.auto_cloud_sync {
        match maybe_auto_cloud_sync(brain) {
            CloudSyncOutcome::Synced => {
                summary.cloud_syncs_completed += 1;
                maybe_send_cloud_heartbeat(brain, home.as_deref());
                last_heartbeat = Some(Instant::now());
            }
            CloudSyncOutcome::NoSession => {}
            CloudSyncOutcome::TransientError => {
                cloud_failures = cloud_failures.saturating_add(1);
                cloud_backoff_until =
                    Some(Instant::now() + cloud_backoff_duration(cloud_failures, false));
            }
            CloudSyncOutcome::AuthError => {
                cloud_failures = cloud_failures.saturating_add(1);
                cloud_backoff_until =
                    Some(Instant::now() + cloud_backoff_duration(cloud_failures, true));
            }
        }
    }

    if opts.max_cycles > 0 && summary.cycles_run >= opts.max_cycles {
        return Ok(summary);
    }

    // Drain any events caused by our own initial `_index.yaml` write.
    while rx.try_recv().is_ok() {}

    let fallback = opts.fallback_interval.max(Duration::from_millis(50));
    let debounce = opts.debounce.max(Duration::from_millis(10));
    let mut last_notified: Option<Instant> = None;
    let mut last_ota_probe: Option<Instant> = None;
    let mut prev_scrubbed = brain.telemetry_counts().secrets_scrubbed;

    loop {
        let woke = wait_for_relevant_event(&rx, &canonical_brain, fallback, debounce);
        let triggered_by_fs = woke.by_event;
        if woke.missed_events {
            let _ = brain.rebuild_index();
        } else if !woke.changed_notes.is_empty() {
            // Vigill's own saves arrive here too, so this must stay cheap.
            let changed: Vec<PathBuf> = woke
                .changed_notes
                .iter()
                .filter_map(|p| p.strip_prefix(&canonical_brain).ok())
                .map(|rel| brain.brain_dir().join(rel))
                .collect();
            let _ = brain.sync_changed_files(&changed);
        }
        let tapped = match home.as_deref() {
            Some(h) => auto_tap_machine_wide(brain, h)?,
            None => crate::tap::TapSummary::default(),
        };
        let _ = brain.jit_maintain(Utc::now())?;

        summary.cycles_run += 1;
        if triggered_by_fs {
            summary.fs_triggered_cycles += 1;
        } else {
            summary.periodic_cycles += 1;
        }
        summary.total_capsules_ingested += tapped.capsules_ingested;

        if opts.auto_cloud_sync {
            let cur_auth_mtime = cloud_auth_mtime(brain.store_dir());
            if cur_auth_mtime != last_auth_mtime {
                last_auth_mtime = cur_auth_mtime;
                cloud_backoff_until = None;
                cloud_failures = 0;
            }
            let backed_off = cloud_backoff_until.is_some_and(|until| Instant::now() < until);
            if !backed_off {
                match maybe_auto_cloud_sync(brain) {
                    CloudSyncOutcome::Synced => {
                        summary.cloud_syncs_completed += 1;
                        cloud_failures = 0;
                        cloud_backoff_until = None;
                        let due = last_heartbeat
                            .is_none_or(|prev| prev.elapsed() >= Duration::from_secs(5 * 60));
                        if due {
                            maybe_send_cloud_heartbeat(brain, home.as_deref());
                            last_heartbeat = Some(Instant::now());
                        }
                    }
                    CloudSyncOutcome::NoSession => {
                        cloud_failures = 0;
                        cloud_backoff_until = None;
                    }
                    CloudSyncOutcome::TransientError => {
                        cloud_failures = cloud_failures.saturating_add(1);
                        cloud_backoff_until =
                            Some(Instant::now() + cloud_backoff_duration(cloud_failures, false));
                    }
                    CloudSyncOutcome::AuthError => {
                        cloud_failures = cloud_failures.saturating_add(1);
                        cloud_backoff_until =
                            Some(Instant::now() + cloud_backoff_duration(cloud_failures, true));
                    }
                }
            }
        }

        if let Ok(cfg) = load_dream_config(brain.store_dir())
            && cfg.enabled
            && cfg.schedule != DreamSchedule::Manual
            && brain.telemetry_counts().inbox_notes >= cfg.micro_dream_threshold.max(1) as u64
        {
            let _ = spawn_background_inbox_micro_dream(brain.store_dir().to_path_buf());
        }

        if let Ok(cfg) = load_dream_config(brain.store_dir())
            && cfg.enabled
            && cfg.schedule != DreamSchedule::Manual
        {
            let _ = spawn_background_periodic_dream(brain.store_dir().to_path_buf());
        }

        if opts.notify && last_notified.is_none_or(|t| t.elapsed() >= Duration::from_secs(60)) {
            let cur_scrubbed = brain.telemetry_counts().secrets_scrubbed;
            if cur_scrubbed > prev_scrubbed {
                let _ = send_desktop_notification(
                    "Vigill scrubbed a secret",
                    &format!(
                        "Redacted {} credential span(s) before saving.",
                        cur_scrubbed - prev_scrubbed
                    ),
                );
                last_notified = Some(Instant::now());
            }
            prev_scrubbed = cur_scrubbed;
        }

        if opts.auto_update
            && opts.max_cycles == 0
            && last_ota_probe.is_none_or(|t| t.elapsed() >= Duration::from_secs(30 * 60))
        {
            last_ota_probe = Some(Instant::now());
            match maybe_run_background_ota_update(brain.store_dir(), home.as_deref()) {
                Ok(Some(rep)) if rep.updated => {
                    tracing::info!(
                        from = %rep.previous_version,
                        to = %rep.new_version,
                        "vigill OTA auto-update installed"
                    );
                    if opts.notify {
                        let _ = send_desktop_notification(
                            "Vigill updated",
                            &format!("Auto-updated to {} in the background.", rep.new_version),
                        );
                    }
                    if let Some(ref h) = home {
                        let platform = DaemonPlatform::current();
                        let st = daemon_status(h, platform);
                        if st.installed && is_daemon_running(platform) {
                            match platform {
                                DaemonPlatform::LinuxSystemd => {
                                    let _ = activate_daemon(platform, &st.service_path);
                                }
                                DaemonPlatform::MacOsLaunchd => {
                                    // launchd KeepAlive=true respawns the newly replaced binary.
                                    break;
                                }
                                DaemonPlatform::WindowsStartup => {}
                            }
                        }
                    }
                }
                Ok(_) => {}
                Err(err) => {
                    tracing::debug!(error = %err, "vigill OTA auto-update skipped");
                }
            }
        }

        if opts.max_cycles > 0 && summary.cycles_run >= opts.max_cycles {
            break;
        }
    }

    Ok(summary)
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum CloudSyncOutcome {
    NoSession,
    Synced,
    TransientError,
    AuthError,
}

fn cloud_auth_mtime(store_dir: &Path) -> Option<SystemTime> {
    fs::metadata(store_dir.join("cloud_auth.json"))
        .ok()?
        .modified()
        .ok()
}

fn cloud_backoff_duration(failures: u32, auth_error: bool) -> Duration {
    let shift = failures.saturating_sub(1).min(5);
    let secs = 30_u64.saturating_mul(1_u64 << shift).min(900);
    let effective = if auth_error { secs.max(300) } else { secs };
    Duration::from_secs(effective)
}

fn is_auth_or_limit_error(message: &str) -> bool {
    let lower = message.to_ascii_lowercase();
    lower.contains("token refresh failed")
        || lower.contains("401")
        || lower.contains("403")
        || lower.contains("429")
        || lower.contains("expired")
        || lower.contains("revoked")
}

fn maybe_auto_cloud_sync(brain: &mut BrainStore) -> CloudSyncOutcome {
    let Ok(Some(mut session)) = load_cloud_session(brain.store_dir()) else {
        return CloudSyncOutcome::NoSession;
    };
    if !crate::cloud::plan_allows_cloud_sync(&session.plan) {
        return CloudSyncOutcome::NoSession;
    }
    match cloud_sync_brain(brain, &mut session) {
        Ok(report) => {
            if report.events_imported > 0 || report.events_exported > 0 {
                tracing::info!(
                    imported = report.events_imported,
                    exported = report.events_exported,
                    "vigill watch cloud brain sync complete"
                );
            }
            CloudSyncOutcome::Synced
        }
        Err(err) => {
            let msg = err.to_string();
            let outcome = if is_auth_or_limit_error(&msg) {
                CloudSyncOutcome::AuthError
            } else {
                CloudSyncOutcome::TransientError
            };
            tracing::debug!(error = %msg, ?outcome, "vigill watch cloud brain sync skipped");
            outcome
        }
    }
}

fn maybe_send_cloud_heartbeat(brain: &BrainStore, home: Option<&Path>) {
    let Ok(Some(mut session)) = load_cloud_session(brain.store_dir()) else {
        return;
    };
    let _ = send_brain_heartbeat(brain, &mut session, home, Duration::from_secs(5));
}

/// What ended a wait for filesystem activity.
#[derive(Debug, Default)]
struct WakeUp {
    by_event: bool,
    /// Note files written, moved or deleted.
    changed_notes: HashSet<PathBuf>,
    /// The OS dropped events, so any note may have changed.
    missed_events: bool,
}

impl WakeUp {
    fn add(&mut self, event: &Event, brain_dir: &Path) {
        self.missed_events |= event.need_rescan();
        if is_relevant_event(event, brain_dir) {
            self.changed_notes.extend(
                event
                    .paths
                    .iter()
                    .filter(|p| p.starts_with(brain_dir) && is_relevant_path(p, brain_dir))
                    .cloned(),
            );
        }
    }
}

fn wait_for_relevant_event(
    rx: &mpsc::Receiver<notify::Result<Event>>,
    brain_dir: &Path,
    fallback: Duration,
    debounce: Duration,
) -> WakeUp {
    let deadline = Instant::now() + fallback;
    loop {
        let now = Instant::now();
        if now >= deadline {
            return WakeUp::default();
        }
        let remaining = deadline.saturating_duration_since(now);
        match rx.recv_timeout(remaining) {
            Ok(Ok(event)) if event.need_rescan() || is_relevant_event(&event, brain_dir) => {
                let mut woke = WakeUp {
                    by_event: true,
                    ..Default::default()
                };
                woke.add(&event, brain_dir);
                let settle_until = Instant::now() + debounce;
                while Instant::now() < settle_until {
                    let left = settle_until.saturating_duration_since(Instant::now());
                    match rx.recv_timeout(left) {
                        Ok(Ok(ev)) => woke.add(&ev, brain_dir),
                        Ok(Err(_)) => {}
                        Err(RecvTimeoutError::Timeout | RecvTimeoutError::Disconnected) => break,
                    }
                }
                return woke;
            }
            Ok(Ok(_) | Err(_)) => continue,
            Err(RecvTimeoutError::Timeout | RecvTimeoutError::Disconnected) => {
                return WakeUp::default();
            }
        }
    }
}

/// Returns `true` when `event` represents a transcript append or an external `.md` brain edit,
/// ignoring Vigill's own `_index.yaml`, temp files, and lock files.
#[must_use]
pub fn is_relevant_event(event: &Event, brain_dir: &Path) -> bool {
    if matches!(event.kind, EventKind::Access(_)) {
        return false;
    }
    event.paths.iter().any(|p| is_relevant_path(p, brain_dir))
}

fn is_relevant_path(path: &Path, brain_dir: &Path) -> bool {
    let Some(file_name) = path.file_name().and_then(|n| n.to_str()) else {
        return false;
    };
    if file_name == "_index.yaml"
        || file_name.starts_with('.')
        || file_name.contains(".tmp.")
        || file_name.ends_with(".tmp")
        || file_name.ends_with(".lock")
        || file_name.ends_with('~')
    {
        return false;
    }
    if path.starts_with(brain_dir) {
        return path.extension().and_then(|e| e.to_str()) == Some("md");
    }
    for comp in path.components() {
        if let Component::Normal(os) = comp
            && let Some(name) = os.to_str()
            && matches!(name, "target" | "node_modules" | "__pycache__")
        {
            return false;
        }
    }
    path.extension().and_then(|e| e.to_str()) == Some("jsonl")
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use std::thread;
    use tempfile::tempdir;

    #[test]
    fn relevant_path_filter_allows_transcripts_and_obsidian_md_but_blocks_index_yaml() {
        let brain = Path::new("/home/dev/.vigill/brain");
        assert!(!is_relevant_path(&brain.join("_index.yaml"), brain));
        assert!(!is_relevant_path(
            &brain.join("decisions/a.md.tmp.1234"),
            brain
        ));
        assert!(is_relevant_path(&brain.join("decisions/a.md"), brain));
        assert!(is_relevant_path(
            Path::new("/home/dev/.claude/projects/any-repo/session.jsonl"),
            brain
        ));
    }

    #[test]
    fn machine_wide_watch_reacts_to_any_transcript_and_external_brain_edit() {
        let store = tempdir().expect("store");
        let fake_home = tempdir().expect("home");
        let claude_proj = fake_home
            .path()
            .join(".claude")
            .join("projects")
            .join("-tmp-random-unrelated-repo");
        fs::create_dir_all(&claude_proj).expect("claude proj");
        let transcript = claude_proj.join("session.jsonl");
        fs::write(&transcript, "").expect("touch transcript");

        let mut brain = BrainStore::open(store.path()).expect("open");
        let writer_path = transcript.clone();
        let handle = thread::spawn(move || {
            thread::sleep(Duration::from_millis(150));
            fs::write(
                &writer_path,
                "{\"type\":\"user\",\"message\":{\"role\":\"user\",\"content\":[{\"type\":\"tool_result\",\"is_error\":true,\"content\":\"watch event detected postgres port 5432 closed\"}]}}\n",
            )
            .expect("append");
        });

        let summary = run_watch(
            &mut brain,
            &WatchOptions {
                home: Some(fake_home.path().to_path_buf()),
                debounce: Duration::from_millis(80),
                fallback_interval: Duration::from_secs(15),
                max_cycles: 2,
                auto_cloud_sync: false,
                bridge_port: None,
                notify: false,
                auto_update: false,
            },
        )
        .expect("watch");
        handle.join().expect("join");

        assert_eq!(summary.cycles_run, 2);
        assert_eq!(summary.fs_triggered_cycles, 1);
        assert_eq!(summary.total_capsules_ingested, 1);
        assert_eq!(brain.telemetry_counts().dead_ends_count, 1);
    }

    #[test]
    fn cloud_backoff_caps_and_floors_auth_errors() {
        assert_eq!(cloud_backoff_duration(1, false), Duration::from_secs(30));
        assert_eq!(cloud_backoff_duration(2, false), Duration::from_secs(60));
        assert_eq!(cloud_backoff_duration(5, false), Duration::from_secs(480));
        assert_eq!(cloud_backoff_duration(6, false), Duration::from_secs(900));
        assert_eq!(cloud_backoff_duration(20, false), Duration::from_secs(900));

        assert_eq!(cloud_backoff_duration(1, true), Duration::from_secs(300));
        assert_eq!(cloud_backoff_duration(4, true), Duration::from_secs(300));
        assert_eq!(cloud_backoff_duration(5, true), Duration::from_secs(480));
        assert_eq!(cloud_backoff_duration(10, true), Duration::from_secs(900));

        assert!(is_auth_or_limit_error("token refresh failed: HTTP 401"));
        assert!(is_auth_or_limit_error("status code 429 Too Many Requests"));
        assert!(is_auth_or_limit_error("session revoked"));
        assert!(!is_auth_or_limit_error("dns lookup failed"));
    }
}
