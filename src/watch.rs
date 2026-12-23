//! Event-driven OS-native filesystem watcher (`inotify` / `kqueue` / `ReadDirectoryChangesW`)
//! replacing blind polling in `khipu watch`.
//!
//! Watches the workspace (source files + `.git/HEAD` / `.git/refs`) and local harness transcript
//! directories with burst debouncing, while filtering out Khipu's own projected `.khipu/` outputs
//! to prevent self-trigger loops.

use crate::auto_sync_workspace_under_home;
use crate::cloud::{cloud_sync, load_cloud_session};
use crate::dream::maybe_run_idle_dream;
use crate::error::{KhipuError, Result};
use crate::ledger::MemoryLedger;
use crate::model::RenderProfile;
use crate::tap::known_transcript_dirs;
use notify::{Event, EventKind, RecursiveMode, Watcher};
use std::path::{Component, Path, PathBuf};
use std::sync::mpsc::{self, RecvTimeoutError};
use std::time::{Duration, Instant};

/// Configuration for [`run_watch`].
#[derive(Debug, Clone)]
pub struct WatchOptions {
    /// Optional home directory override (defaults to OS home directory).
    pub home: Option<PathBuf>,
    /// Debounce window for collapsing rapid bursts of filesystem writes into one sync cycle.
    pub debounce: Duration,
    /// Safety periodic fallback interval so TTL decay advances even when no files change.
    pub fallback_interval: Duration,
    /// Maximum sync cycles before returning (`0` = run indefinitely).
    pub max_cycles: u64,
    /// Target hydration profile for `.khipu/active_handoff.md`.
    pub profile: RenderProfile,
    /// Automatically sync encrypted deltas to Khipu Cloud whenever a saved `cloud_auth.json` exists.
    pub auto_cloud_sync: bool,
}

impl Default for WatchOptions {
    fn default() -> Self {
        Self {
            home: None,
            debounce: Duration::from_millis(250),
            fallback_interval: Duration::from_secs(30),
            max_cycles: 0,
            profile: RenderProfile::PlainMarkdown,
            auto_cloud_sync: true,
        }
    }
}

/// Summary statistics returned when [`run_watch`] exits (e.g. after `max_cycles`).
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct WatchSummary {
    /// Total autonomous sync cycles executed (including the initial startup cycle).
    pub cycles_run: u64,
    /// Number of cycles triggered immediately by OS filesystem notifications.
    pub fs_triggered_cycles: u64,
    /// Number of cycles triggered by the periodic safety tick.
    pub periodic_cycles: u64,
    /// Total durable capsules ingested from transcripts across all cycles.
    pub total_capsules_ingested: usize,
    /// Number of successful background Khipu Cloud encrypted delta syncs completed.
    pub cloud_syncs_completed: u64,
}

/// Runs the event-driven Khipu background watcher for `workspace`.
///
/// 1. Executes one startup sync cycle immediately.
/// 2. Registers OS-native filesystem watches on `workspace` and all existing harness transcript
///    directories under `home`.
/// 3. Debounces incoming relevant events and runs [`auto_sync_workspace_under_home`], with a
///    periodic fallback safety tick when idle.
/// 4. When `opts.auto_cloud_sync` is enabled and a `cloud_auth.json` session exists, performs
///    graceful two-way incremental encrypted cloud sync without interrupting local operation if offline.
///
/// # Errors
///
/// Returns [`KhipuError::Watch`] if the OS watcher cannot be initialized, or propagates ledger/I/O errors.
pub fn run_watch(
    ledger: &mut MemoryLedger,
    workspace: &Path,
    opts: &WatchOptions,
) -> Result<WatchSummary> {
    let home = opts.home.clone().or_else(dirs::home_dir);
    let mut summary = WatchSummary::default();

    // Register the OS watcher BEFORE the initial sync so no events written during startup are lost.
    let (tx, rx) = mpsc::channel::<notify::Result<Event>>();
    let mut watcher = notify::recommended_watcher(move |res| {
        let _ = tx.send(res);
    })
    .map_err(|e| KhipuError::Watch(e.to_string()))?;

    let canonical_ws = workspace
        .canonicalize()
        .unwrap_or_else(|_| workspace.to_path_buf());
    watcher
        .watch(&canonical_ws, RecursiveMode::Recursive)
        .map_err(|e| KhipuError::Watch(format!("watch workspace: {e}")))?;

    if let Some(ref home_dir) = home {
        for dir in known_transcript_dirs(home_dir) {
            if let Err(err) = watcher.watch(&dir, RecursiveMode::Recursive) {
                tracing::warn!(path = %dir.display(), error = %err, "could not watch transcript dir");
            }
        }
    }

    // Initial startup cycle
    let initial = auto_sync_workspace_under_home(ledger, home.as_deref(), workspace, opts.profile)?;
    summary.cycles_run += 1;
    summary.total_capsules_ingested += initial.tapped.capsules_ingested;
    if opts.auto_cloud_sync && maybe_auto_cloud_sync(ledger) {
        summary.cloud_syncs_completed += 1;
    }
    tracing::info!(
        cycle = summary.cycles_run,
        tapped = initial.tapped.capsules_ingested,
        orphaned = initial.steward.orphaned_archived,
        decayed = initial.steward.decayed_archived,
        auto_invariants = initial.steward.active_auto_invariants,
        cloud_syncs = summary.cloud_syncs_completed,
        "khipu watch initial sync complete"
    );

    if opts.max_cycles > 0 && summary.cycles_run >= opts.max_cycles {
        return Ok(summary);
    }

    // Drain any self-generated events emitted by the initial sync's `.khipu/` write.
    while rx.try_recv().is_ok() {}

    let fallback = opts.fallback_interval.max(Duration::from_millis(50));
    let debounce = opts.debounce.max(Duration::from_millis(10));

    loop {
        let triggered_by_fs = wait_for_relevant_event(&rx, &canonical_ws, fallback, debounce);
        let sync =
            auto_sync_workspace_under_home(ledger, home.as_deref(), workspace, opts.profile)?;
        summary.cycles_run += 1;
        if triggered_by_fs {
            summary.fs_triggered_cycles += 1;
        } else {
            summary.periodic_cycles += 1;
        }
        summary.total_capsules_ingested += sync.tapped.capsules_ingested;
        if opts.auto_cloud_sync && maybe_auto_cloud_sync(ledger) {
            summary.cloud_syncs_completed += 1;
        }
        if !triggered_by_fs && let Ok(Some(dream)) = maybe_run_idle_dream(ledger, workspace) {
            tracing::info!(
                mode = %dream.mode,
                model = %dream.model,
                synthesized = dream.synthesized_created,
                resolved = dream.contradictions_resolved,
                archived = dream.stale_archived,
                "khipu watch idle dream complete"
            );
        }

        tracing::info!(
            cycle = summary.cycles_run,
            trigger = if triggered_by_fs {
                "fs_event"
            } else {
                "periodic"
            },
            tapped = sync.tapped.capsules_ingested,
            orphaned = sync.steward.orphaned_archived,
            decayed = sync.steward.decayed_archived,
            auto_invariants = sync.steward.active_auto_invariants,
            cloud_syncs = summary.cloud_syncs_completed,
            "khipu watch cycle complete"
        );

        if opts.max_cycles > 0 && summary.cycles_run >= opts.max_cycles {
            break;
        }
    }

    Ok(summary)
}

fn maybe_auto_cloud_sync(ledger: &mut MemoryLedger) -> bool {
    let Ok(Some(mut session)) = load_cloud_session(ledger.store_dir()) else {
        return false;
    };
    match cloud_sync(ledger, &mut session) {
        Ok(report) => {
            if report.events_imported > 0 || report.events_exported > 0 {
                tracing::info!(
                    imported = report.events_imported,
                    exported = report.events_exported,
                    "khipu watch auto cloud sync complete"
                );
            }
            true
        }
        Err(err) => {
            tracing::warn!(error = %err, "khipu watch auto cloud sync skipped (offline or auth error)");
            false
        }
    }
}

/// Blocks until either a relevant filesystem event arrives (and settles for `debounce`),
/// returning `true`, or `fallback` elapses without relevant events, returning `false`.
fn wait_for_relevant_event(
    rx: &mpsc::Receiver<notify::Result<Event>>,
    workspace: &Path,
    fallback: Duration,
    debounce: Duration,
) -> bool {
    let deadline = Instant::now() + fallback;
    loop {
        let now = Instant::now();
        if now >= deadline {
            return false;
        }
        let remaining = deadline.saturating_duration_since(now);
        match rx.recv_timeout(remaining) {
            Ok(Ok(event)) if is_relevant_event(&event, workspace) => {
                // Coalesce burst edits within the debounce window
                let settle_until = Instant::now() + debounce;
                while Instant::now() < settle_until {
                    let left = settle_until.saturating_duration_since(Instant::now());
                    match rx.recv_timeout(left) {
                        Ok(_) => {}
                        Err(RecvTimeoutError::Timeout | RecvTimeoutError::Disconnected) => break,
                    }
                }
                return true;
            }
            Ok(Ok(_) | Err(_)) => continue,
            Err(RecvTimeoutError::Timeout | RecvTimeoutError::Disconnected) => return false,
        }
    }
}

/// Returns `true` if `event` represents a meaningful workspace, Git ref, or transcript change,
/// filtering out Khipu's own `.khipu/` projections, build artifacts, and transient lock files.
#[must_use]
pub fn is_relevant_event(event: &Event, workspace: &Path) -> bool {
    if matches!(event.kind, EventKind::Access(_)) {
        return false;
    }
    event.paths.iter().any(|p| is_relevant_path(p, workspace))
}

fn is_relevant_path(path: &Path, workspace: &Path) -> bool {
    let rel = path.strip_prefix(workspace).unwrap_or(path);
    let mut saw_git = false;

    for comp in rel.components() {
        let Component::Normal(os) = comp else {
            continue;
        };
        let Some(name) = os.to_str() else {
            continue;
        };
        // Ignore Khipu's own generated handoff/constitution files and noisy build caches.
        if matches!(
            name,
            ".khipu" | "target" | "node_modules" | ".venv" | "__pycache__"
        ) {
            return false;
        }
        if name == ".git" {
            saw_git = true;
            continue;
        }
        if saw_git {
            // Only watch branch/commit transitions (HEAD, refs, MERGE_HEAD), ignore objects/index.lock.
            return matches!(name, "HEAD" | "refs" | "MERGE_HEAD" | "packed-refs");
        }
    }

    if let Some(file_name) = path.file_name().and_then(|n| n.to_str())
        && (file_name.ends_with(".lock") || file_name.ends_with(".tmp") || file_name.ends_with('~'))
    {
        return false;
    }

    true
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use std::thread;
    use tempfile::tempdir;

    #[test]
    fn relevant_path_filter_blocks_self_triggers_and_allows_git_head_and_source() {
        let ws = Path::new("/tmp/my-repo");
        assert!(!is_relevant_path(&ws.join(".khipu/active_handoff.md"), ws));
        assert!(!is_relevant_path(
            &ws.join(".khipu/constitution/auto_invariants.md"),
            ws
        ));
        assert!(!is_relevant_path(&ws.join("target/debug/khipu"), ws));
        assert!(!is_relevant_path(&ws.join(".git/objects/ab/1234"), ws));
        assert!(!is_relevant_path(&ws.join(".git/index.lock"), ws));

        assert!(is_relevant_path(&ws.join(".git/HEAD"), ws));
        assert!(is_relevant_path(&ws.join(".git/refs/heads/main"), ws));
        assert!(is_relevant_path(&ws.join("src/lib.rs"), ws));
        assert!(is_relevant_path(
            Path::new("/home/dev/.claude/projects/my-repo/session.jsonl"),
            ws
        ));
    }

    #[test]
    fn event_driven_watch_reacts_immediately_to_transcript_append_without_polling() {
        let store = tempdir().expect("store");
        let fake_home = tempdir().expect("fake home");
        let ws = fake_home.path().join("event-watch-app");
        fs::create_dir_all(&ws).expect("ws");

        let claude_proj = fake_home
            .path()
            .join(".claude")
            .join("projects")
            .join("-tmp-event-watch-app");
        fs::create_dir_all(&claude_proj).expect("claude proj");
        let transcript = claude_proj.join("session.jsonl");
        fs::write(&transcript, "").expect("touch transcript");

        let mut ledger = MemoryLedger::open(store.path()).expect("open");

        // Spawn a thread that appends a real Claude error record after 150ms.
        let transcript_writer = transcript.clone();
        let handle = thread::spawn(move || {
            thread::sleep(Duration::from_millis(150));
            fs::write(
                &transcript_writer,
                "{\"type\":\"user\",\"message\":{\"role\":\"user\",\"content\":[{\"type\":\"tool_result\",\"is_error\":true,\"content\":\"watch event detected postgres port 5432 closed\"}]}}\n",
            )
            .expect("append transcript");
        });

        let started = Instant::now();
        let summary = run_watch(
            &mut ledger,
            &ws,
            &WatchOptions {
                home: Some(fake_home.path().to_path_buf()),
                debounce: Duration::from_millis(80),
                // Very long fallback proves the 2nd cycle came from OS inotify, NOT polling!
                fallback_interval: Duration::from_secs(20),
                max_cycles: 2,
                profile: RenderProfile::PlainMarkdown,
                auto_cloud_sync: false,
            },
        )
        .expect("run watch");
        let elapsed = started.elapsed();
        handle.join().expect("join writer");

        assert_eq!(summary.cycles_run, 2);
        assert_eq!(summary.fs_triggered_cycles, 1);
        assert_eq!(summary.periodic_cycles, 0);
        assert_eq!(summary.total_capsules_ingested, 1);
        assert!(
            elapsed < Duration::from_secs(5),
            "expected fast event-driven reaction (<5s), took {elapsed:?}"
        );
    }
}
