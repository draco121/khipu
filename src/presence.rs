//! Machine-side visual presence: compact `vigill statusline`, `vigill impact` digest,
//! live `vigill top` terminal instrument, and high-signal throttled desktop notifications.

use crate::anchor::detect_repo_context;
use crate::cloud::{collect_zero_plaintext_telemetry, load_cloud_session};
use crate::error::Result;
use crate::ledger::MemoryLedger;
use crate::model::PlanStepStatus;
use crate::security::AuditEvent;
use crate::steward::MAX_AUTO_INVARIANTS;
use serde::{Deserialize, Serialize};
use std::fmt::Write as _;
use std::net::{SocketAddr, TcpStream};
use std::path::Path;
use std::time::Duration;

/// Output encoding for `vigill statusline`.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum StatuslineFormat {
    /// Plain UTF-8 text suitable for tmux, Starship, editors, or shell prompts.
    Plain,
    /// ANSI color-coded output aligned with Vigill's Machined Panel palette.
    Ansi,
    /// Compact structured JSON suitable for `SwiftBar`, Waybar, or scripts.
    Json,
}

/// Snapshot of local Vigill presence metrics rendered across statusline, impact, and top views.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct PresenceSnapshot {
    /// Active repository identifier.
    pub repo_id: String,
    /// Active Git branch.
    pub branch: String,
    /// Active (non-superseded, non-archived) memory capsules.
    pub active_capsules: u64,
    /// Cold (superseded or archived) memory capsules.
    pub cold_capsules: u64,
    /// Active negative-memory (`dead_end`) capsules.
    pub dead_ends_count: u64,
    /// Active AST-anchored capsules currently verified green.
    pub ast_green: u64,
    /// Active AST-anchored capsules currently flagged drifted.
    pub ast_drifted: u64,
    /// Capsules automatically evicted due to orphaned AST anchors.
    pub ast_orphaned: u64,
    /// Total DLP credential spans scrubbed before persistence.
    pub secrets_scrubbed: u64,
    /// Active Plane 1 constitution invariants.
    pub auto_invariants: u64,
    /// Total recall operations logged locally.
    pub recalls_total: u64,
    /// Registered AI coding harness slugs detected under `home`.
    pub harnesses: Vec<String>,
    /// Whether this device has a paired Vigill Cloud session.
    pub cloud_linked: bool,
    /// Whether the OS-native background watcher daemon is installed.
    pub daemon_installed: bool,
    /// Whether the local companion loopback bridge (`127.0.0.1:<port>`) responds.
    pub bridge_live: bool,
    /// Objective of the active Plane 3 workstream on `(repo_id, branch)`, if any.
    pub workstream_objective: Option<String>,
    /// Number of completed steps in the active workstream.
    pub workstream_done: usize,
    /// Number of incomplete steps in the active workstream.
    pub workstream_pending: usize,
}

/// Collects a fast local [`PresenceSnapshot`] directly from [`crate::brain::BrainStore`].
///
/// # Errors
///
/// Returns [`crate::error::VigillError`] if brain queries fail.
pub fn collect_brain_presence_snapshot(
    brain: &crate::brain::BrainStore,
    home: Option<&Path>,
    bridge_port: u16,
) -> Result<PresenceSnapshot> {
    let tel = crate::cloud::collect_brain_telemetry(brain, home, false);
    let cloud_linked = load_cloud_session(brain.store_dir())
        .ok()
        .flatten()
        .is_some();
    let bridge_live = probe_bridge_tcp(bridge_port);

    Ok(PresenceSnapshot {
        repo_id: "brain".to_owned(),
        branch: format!("{} inbox", tel.ast_drifted),
        active_capsules: tel.active_capsules,
        cold_capsules: tel.cold_capsules,
        dead_ends_count: tel.dead_ends_count,
        ast_green: tel.ast_green,
        ast_drifted: tel.ast_drifted,
        ast_orphaned: tel.ast_orphaned,
        secrets_scrubbed: tel.secrets_scrubbed,
        auto_invariants: tel.auto_invariants,
        recalls_total: tel.recalls_total,
        harnesses: tel.harnesses,
        cloud_linked,
        daemon_installed: tel.daemon_running,
        bridge_live,
        workstream_objective: brain
            .load_local_wip()?
            .and_then(|s| s.lines().nth(2).map(str::to_owned)),
        workstream_done: 0,
        workstream_pending: 0,
    })
}

/// Collects a fast local [`PresenceSnapshot`] for statusline, impact digest, and `vigill top`.
///
/// # Errors
///
/// Returns [`crate::error::VigillError`] if repository detection or ledger queries fail.
pub fn collect_presence_snapshot(
    ledger: &MemoryLedger,
    workspace: &Path,
    home: Option<&Path>,
    bridge_port: u16,
) -> Result<PresenceSnapshot> {
    let ctx = detect_repo_context(workspace)?;
    let tel = collect_zero_plaintext_telemetry(ledger, home, Some(workspace), false);
    let cloud_linked = load_cloud_session(ledger.store_dir())
        .ok()
        .flatten()
        .is_some();
    let bridge_live = probe_bridge_tcp(bridge_port);

    let (workstream_objective, workstream_done, workstream_pending) =
        match ledger.latest_workstream(&ctx.repo_id, &ctx.branch)? {
            Some(cap) => match cap.workstream {
                Some(ws) => {
                    let done = ws
                        .plan_dag
                        .iter()
                        .filter(|s| s.status == PlanStepStatus::Done)
                        .count();
                    let pending = ws.plan_dag.len().saturating_sub(done);
                    (Some(ws.objective), done, pending)
                }
                None => (None, 0, 0),
            },
            None => (None, 0, 0),
        };

    Ok(PresenceSnapshot {
        repo_id: ctx.repo_id.as_str().to_owned(),
        branch: ctx.branch.as_str().to_owned(),
        active_capsules: tel.active_capsules,
        cold_capsules: tel.cold_capsules,
        dead_ends_count: tel.dead_ends_count,
        ast_green: tel.ast_green,
        ast_drifted: tel.ast_drifted,
        ast_orphaned: tel.ast_orphaned,
        secrets_scrubbed: tel.secrets_scrubbed,
        auto_invariants: tel.auto_invariants,
        recalls_total: tel.recalls_total,
        harnesses: tel.harnesses,
        cloud_linked,
        daemon_installed: tel.daemon_running,
        bridge_live,
        workstream_objective,
        workstream_done,
        workstream_pending,
    })
}

fn probe_bridge_tcp(port: u16) -> bool {
    if port == 0 {
        return false;
    }
    let addr = SocketAddr::from(([127, 0, 0, 1], port));
    TcpStream::connect_timeout(&addr, Duration::from_millis(60)).is_ok()
}

/// Formats a [`PresenceSnapshot`] as a compact one-line statusline segment.
#[must_use]
pub fn format_statusline(snap: &PresenceSnapshot, format: StatuslineFormat) -> String {
    match format {
        StatuslineFormat::Json => serde_json::to_string(snap).unwrap_or_else(|_| "{}".to_owned()),
        StatuslineFormat::Plain => {
            let mut parts = vec![
                format!("vigill {}", snap.active_capsules),
                format!("AST {}✓", snap.ast_green),
            ];
            if snap.ast_drifted > 0 {
                parts.push(format!("{}⚠", snap.ast_drifted));
            }
            if snap.dead_ends_count > 0 {
                parts.push(format!("{} dead-ends", snap.dead_ends_count));
            }
            parts.push(if snap.cloud_linked {
                "cloud".to_owned()
            } else {
                "local".to_owned()
            });
            parts.join(" · ")
        }
        StatuslineFormat::Ansi => {
            let mut out = format!(
                "\x1b[38;5;166m◈\x1b[0m \x1b[1m{}\x1b[0m \x1b[2m·\x1b[0m AST \x1b[32m{}✓\x1b[0m",
                snap.active_capsules, snap.ast_green
            );
            if snap.ast_drifted > 0 {
                let _ = write!(out, " \x1b[33m{}⚠\x1b[0m", snap.ast_drifted);
            }
            if snap.dead_ends_count > 0 {
                let _ = write!(
                    out,
                    " \x1b[2m·\x1b[0m \x1b[31m{} dead-ends\x1b[0m",
                    snap.dead_ends_count
                );
            }
            let sync = if snap.cloud_linked {
                "\x1b[32mcloud\x1b[0m"
            } else {
                "\x1b[2mlocal\x1b[0m"
            };
            let _ = write!(out, " \x1b[2m·\x1b[0m {sync}");
            out
        }
    }
}

/// Renders a readable value digest for `vigill impact`.
#[must_use]
pub fn render_impact_report(snap: &PresenceSnapshot, recent_activity: &[AuditEvent]) -> String {
    let mut out = String::new();
    let _ = writeln!(out, "Vigill Impact — {} @ {}", snap.repo_id, snap.branch);
    let _ = writeln!(out, "--------------------------------------------------");
    let _ = writeln!(
        out,
        "Memories:         {} active / {} cold archive",
        snap.active_capsules, snap.cold_capsules
    );
    let _ = writeln!(out, "Recalls served:   {}", snap.recalls_total);
    let _ = writeln!(
        out,
        "Dead ends active: {} (preventing repeated failures)",
        snap.dead_ends_count
    );
    let _ = writeln!(
        out,
        "AST anchors:      {} green · {} drifted · {} auto-evicted",
        snap.ast_green, snap.ast_drifted, snap.ast_orphaned
    );
    let _ = writeln!(
        out,
        "Secrets scrubbed: {} redacted before persistence",
        snap.secrets_scrubbed
    );
    let _ = writeln!(
        out,
        "Constitution:     {} / {} auto-promoted invariants",
        snap.auto_invariants, MAX_AUTO_INVARIANTS
    );
    let tools = if snap.harnesses.is_empty() {
        "none detected (run `vigill setup`)".to_owned()
    } else {
        snap.harnesses.join(", ")
    };
    let _ = writeln!(out, "Connected tools:  {tools}");
    let _ = writeln!(
        out,
        "Runtime:          cloud={} · daemon={} · bridge={}",
        if snap.cloud_linked { "linked" } else { "local" },
        if snap.daemon_installed {
            "installed"
        } else {
            "manual"
        },
        if snap.bridge_live { "live" } else { "stopped" }
    );
    if let Some(ref obj) = snap.workstream_objective {
        let total = snap.workstream_done + snap.workstream_pending;
        let _ = writeln!(
            out,
            "Active objective: {obj} ({}/{total} steps done)",
            snap.workstream_done
        );
    }
    let _ = writeln!(out, "Recent events:    {}", recent_activity.len());
    out
}

/// Renders one ANSI frame for the live `vigill top` terminal instrument.
#[must_use]
pub fn render_top_frame(
    snap: &PresenceSnapshot,
    recent_activity: &[AuditEvent],
    bridge_port: u16,
) -> String {
    let mut out = String::new();
    let bridge_tag = if snap.bridge_live {
        format!("\x1b[32mLIVE\x1b[0m (127.0.0.1:{bridge_port})")
    } else {
        "\x1b[2mOFF\x1b[0m".to_owned()
    };
    let cloud_tag = if snap.cloud_linked {
        "\x1b[36mLINKED\x1b[0m"
    } else {
        "\x1b[2mLOCAL\x1b[0m"
    };

    let _ = writeln!(
        out,
        "\x1b[38;5;166m◈\x1b[0m \x1b[1mVIGILL // LIVE INSTRUMENT\x1b[0m   {} @ {}",
        snap.repo_id, snap.branch
    );
    let _ = writeln!(
        out,
        "\x1b[2m────────────────────────────────────────────────────────────────────────\x1b[0m"
    );
    let _ = writeln!(
        out,
        "  Bridge: {bridge_tag}    Cloud: {cloud_tag}    Daemon: {}",
        if snap.daemon_installed {
            "\x1b[32mINSTALLED\x1b[0m"
        } else {
            "\x1b[2mMANUAL\x1b[0m"
        }
    );
    let _ = writeln!(out);
    let _ = writeln!(
        out,
        "  \x1b[2mMEMORIES\x1b[0m       \x1b[2mAST ANCHORS\x1b[0m       \x1b[2mDEAD ENDS\x1b[0m    \x1b[2mSCRUBBED\x1b[0m    \x1b[2mINVARIANTS\x1b[0m"
    );
    let _ = writeln!(
        out,
        "  \x1b[1m{:<14}\x1b[0m \x1b[32m{:<4}\x1b[0m\x1b[2m/\x1b[0m\x1b[33m{:<12}\x1b[0m \x1b[31m{:<12}\x1b[0m \x1b[32m{:<11}\x1b[0m {}/{}",
        format!("{} ({} cold)", snap.active_capsules, snap.cold_capsules),
        snap.ast_green,
        snap.ast_drifted,
        snap.dead_ends_count,
        snap.secrets_scrubbed,
        snap.auto_invariants,
        MAX_AUTO_INVARIANTS
    );
    let _ = writeln!(out);

    let tools = if snap.harnesses.is_empty() {
        "none (run `vigill setup`)".to_owned()
    } else {
        snap.harnesses.join("  ·  ")
    };
    let _ = writeln!(out, "  \x1b[2mTOOLS:\x1b[0m {tools}");

    if let Some(ref obj) = snap.workstream_objective {
        let total = snap.workstream_done + snap.workstream_pending;
        let _ = writeln!(
            out,
            "  \x1b[2mWORKSTREAM:\x1b[0m {obj}  \x1b[32m({}/{total} done)\x1b[0m",
            snap.workstream_done
        );
    }

    let _ = writeln!(out);
    let _ = writeln!(out, "  \x1b[2mRECENT ACTIVITY\x1b[0m");
    if recent_activity.is_empty() {
        let _ = writeln!(out, "  \x1b[2m  (no events recorded yet)\x1b[0m");
    } else {
        for ev in recent_activity.iter().take(10) {
            let short_ts = ev.timestamp.get(11..19).unwrap_or(&ev.timestamp);
            let detail: String = ev.detail.chars().take(58).collect();
            let _ = writeln!(
                out,
                "    \x1b[2m{short_ts}\x1b[0m  \x1b[36m{:<16}\x1b[0m  {detail}",
                ev.action
            );
        }
    }

    let _ = writeln!(
        out,
        "\x1b[2m────────────────────────────────────────────────────────────────────────\x1b[0m"
    );
    let _ = writeln!(
        out,
        "  \x1b[2mvigill ui  ·  vigill statusline  ·  vigill impact  ·  Ctrl+C to exit\x1b[0m"
    );
    out
}

/// Sends a non-blocking, high-signal OS desktop notification if supported and not disabled.
///
/// Honors `VIGILL_NO_NOTIFY=1` and is a strict no-op during unit tests.
pub fn send_desktop_notification(title: &str, body: &str) -> bool {
    if cfg!(test) {
        return false;
    }
    if std::env::var("VIGILL_NO_NOTIFY").is_ok_and(|v| v == "1" || v.eq_ignore_ascii_case("true")) {
        return false;
    }
    let clean_title = sanitize_notification_text(title, 80);
    let clean_body = sanitize_notification_text(body, 200);

    #[cfg(target_os = "linux")]
    {
        if let Ok(mut child) = std::process::Command::new("notify-send")
            .args(["-a", "Vigill", "-u", "normal", &clean_title, &clean_body])
            .spawn()
        {
            std::thread::spawn(move || {
                let _ = child.wait();
            });
            true
        } else {
            false
        }
    }
    #[cfg(target_os = "macos")]
    {
        let escaped_title = clean_title.replace('\\', "\\\\").replace('"', "\\\"");
        let escaped_body = clean_body.replace('\\', "\\\\").replace('"', "\\\"");
        let script =
            format!("display notification \"{escaped_body}\" with title \"{escaped_title}\"");
        if let Ok(mut child) = std::process::Command::new("osascript")
            .args(["-e", &script])
            .spawn()
        {
            std::thread::spawn(move || {
                let _ = child.wait();
            });
            true
        } else {
            false
        }
    }
    #[cfg(not(any(target_os = "linux", target_os = "macos")))]
    {
        let _ = (clean_title, clean_body);
        false
    }
}

fn sanitize_notification_text(input: &str, max_chars: usize) -> String {
    input
        .chars()
        .map(|c| if c.is_control() { ' ' } else { c })
        .take(max_chars)
        .collect::<String>()
        .trim()
        .to_owned()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::ledger::NewCapsule;
    use crate::model::{
        HarnessKind, HarnessOrigin, MemoryKind, PlanStep, Plane, TrustTier, WorkstreamState,
    };
    use tempfile::tempdir;

    #[test]
    fn presence_snapshot_statusline_impact_and_top_render_cleanly() {
        let store = tempdir().expect("store");
        let work = tempdir().expect("work");
        let fake_home = tempdir().expect("home");
        let mut ledger = MemoryLedger::open(store.path()).expect("open");
        let ctx = detect_repo_context(work.path()).expect("ctx");

        ledger
            .append(NewCapsule {
                parent_ids: Vec::new(),
                plane: Plane::Anchored,
                kind: MemoryKind::DeadEnd,
                trust_tier: TrustTier::T1VerifiedExecution,
                repo_id: ctx.repo_id.clone(),
                branch: ctx.branch.clone(),
                origin: HarnessOrigin::new(HarnessKind::ClaudeCode, None, None),
                title: "Do not retry broken migration".to_owned(),
                body: "Fails with duplicate column".to_owned(),
                anchors: Vec::new(),
                tags: Vec::new(),
                workstream: None,
            })
            .expect("dead end");

        ledger
            .append(NewCapsule {
                parent_ids: Vec::new(),
                plane: Plane::Workstream,
                kind: MemoryKind::Workstream,
                trust_tier: TrustTier::T1VerifiedExecution,
                repo_id: ctx.repo_id,
                branch: ctx.branch,
                origin: HarnessOrigin::new(HarnessKind::Antigravity, None, None),
                title: "Ship Phase 3 presence".to_owned(),
                body: "Workstream".to_owned(),
                anchors: Vec::new(),
                tags: Vec::new(),
                workstream: Some(WorkstreamState {
                    objective: "Ship Phase 3 presence".to_owned(),
                    base_commit: None,
                    dirty_tree_digest: None,
                    plan_dag: vec![
                        PlanStep {
                            id: "s1".to_owned(),
                            status: PlanStepStatus::Done,
                            summary: "Statusline".to_owned(),
                        },
                        PlanStep {
                            id: "s2".to_owned(),
                            status: PlanStepStatus::Pending,
                            summary: "IDE extension".to_owned(),
                        },
                    ],
                    dead_ends: Vec::new(),
                    uncommitted_edits_intent: Vec::new(),
                    open_questions: Vec::new(),
                }),
            })
            .expect("ws");

        let snap = collect_presence_snapshot(&ledger, work.path(), Some(fake_home.path()), 0)
            .expect("snapshot");
        assert_eq!(snap.active_capsules, 2);
        assert_eq!(snap.dead_ends_count, 1);
        assert_eq!(snap.workstream_done, 1);
        assert_eq!(snap.workstream_pending, 1);
        assert!(!snap.bridge_live);

        let plain = format_statusline(&snap, StatuslineFormat::Plain);
        assert!(plain.contains("vigill 2"));
        assert!(plain.contains("1 dead-ends"));
        assert!(plain.contains("local"));

        let ansi = format_statusline(&snap, StatuslineFormat::Ansi);
        assert!(ansi.contains('\x1b'));

        let json_str = format_statusline(&snap, StatuslineFormat::Json);
        let parsed: PresenceSnapshot = serde_json::from_str(&json_str).expect("parse json");
        assert_eq!(parsed.active_capsules, 2);

        let activity = ledger.recent_audit_events(5);
        let impact = render_impact_report(&snap, &activity);
        assert!(impact.contains("Vigill Impact"));
        assert!(impact.contains("Ship Phase 3 presence"));

        let top = render_top_frame(&snap, &activity, 7420);
        assert!(top.contains("VIGILL // LIVE INSTRUMENT"));
        assert!(top.contains("Ship Phase 3 presence"));

        // Exercise drifted + cloud-linked + bridge-live branches + empty activity + notification sanitizer
        let mut snap2 = snap;
        snap2.ast_drifted = 3;
        snap2.cloud_linked = true;
        snap2.bridge_live = true;
        snap2.daemon_installed = true;
        snap2.harnesses = Vec::new();
        assert!(format_statusline(&snap2, StatuslineFormat::Plain).contains("3⚠"));
        assert!(format_statusline(&snap2, StatuslineFormat::Plain).contains("cloud"));
        assert!(format_statusline(&snap2, StatuslineFormat::Ansi).contains("3⚠"));
        assert!(format_statusline(&snap2, StatuslineFormat::Ansi).contains("cloud"));
        assert!(render_impact_report(&snap2, &[]).contains("none detected"));
        assert!(render_top_frame(&snap2, &[], 7420).contains("no events recorded yet"));
        assert_eq!(sanitize_notification_text("hi\nthere\t!", 10), "hi there !");
        assert!(!send_desktop_notification("t", "b"));
        assert!(!probe_bridge_tcp(0));
    }
}
