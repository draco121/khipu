//! Pure-Rust ASCII branding, Perplexity-CLI-style animations, interactive vault selector,
//! and inline semi-TUI command deck for `vigill`.
//!
//! Automatically respects `NO_COLOR`, `TERM=dumb`, and non-TTY stdout so piped scripts,
//! MCP stdio transport, and `--json` commands stay completely clean.

use crate::anchor::detect_repo_context;
use crate::auto_sync_workspace;
use crate::cloud::{
    CloudAuthSession, CloudVaultSummary, attach_device_to_vault, cloud_sync, create_cloud_vault,
    current_platform_label, fetch_cloud_vaults, load_cloud_session, save_cloud_session,
};
use crate::dream::{DreamOptions, run_dream};
use crate::error::Result;
use crate::ledger::{MemoryLedger, RecallQuery};
use crate::model::RenderProfile;
use crate::presence::{collect_presence_snapshot, render_impact_report};
use crate::security::PQC_ALGORITHM;
use std::io::{self, IsTerminal, Write};
use std::path::Path;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::thread::{self, JoinHandle};
use std::time::Duration;

/// Official 4-color Gemini spark icon palette used for gradient animations.
const GEMINI_STOPS: [(u8, u8, u8); 4] = [
    (0x42, 0x85, 0xF4), // Blue
    (0x34, 0xA8, 0x53), // Green
    (0xFB, 0xBC, 0x04), // Yellow
    (0xEA, 0x43, 0x35), // Red
];

const BRAILLE_FRAMES: [&str; 10] = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];
const DOT_WAVE_FRAMES: [&str; 8] = [
    "⣀⣤⣶⣿⣶⣤⣀",
    "⣤⣶⣿⣶⣤⣀⡀",
    "⣶⣿⣶⣤⣀⡀⣀",
    "⣿⣶⣤⣀⡀⣀⣤",
    "⣶⣤⣀⡀⣀⣤⣶",
    "⣤⣀⡀⣀⣤⣶⣿",
    "⣀⡀⣀⣤⣶⣿⣶",
    "⡀⣀⣤⣶⣿⣶⣤",
];

/// Primary brand blue accent used for CLI prompts, borders, and watchpoint mark.
const PRIMARY_BLUE_RGB: (u8, u8, u8) = (0x42, 0x85, 0xF4);

const ASCII_LOGO_LINES: [&str; 5] = [
    r" ╭───╮  █   █  █   ███   █  █     █   ",
    r" ╱   ╲  █   █  █  █      █  █     █   ",
    r"   ●     █ █   █  █  ██  █  █     █   ",
    r" ╲   ╱   █ █   █  █   █  █  █     █   ",
    r"   V      █    █   ███   █  ████  ████",
];

/// Returns `true` if stdout is a TTY that supports ANSI color output.
#[must_use]
pub fn supports_color() -> bool {
    if !io::stdout().is_terminal() {
        return false;
    }
    if std::env::var_os("NO_COLOR").is_some_and(|v| !v.is_empty()) {
        return false;
    }
    !matches!(std::env::var("TERM").ok().as_deref(), Some("dumb"))
}

/// Interpolates the 4-color Gemini spark palette at normalized cyclic position `t`.
#[must_use]
pub fn gemini_rgb(t: f32) -> (u8, u8, u8) {
    let wrapped = t.rem_euclid(1.0);
    let scaled = wrapped * 4.0;
    let idx = (scaled.floor() as usize) % 4;
    let next = (idx + 1) % 4;
    let frac = scaled - scaled.floor();
    let (r1, g1, b1) = GEMINI_STOPS[idx];
    let (r2, g2, b2) = GEMINI_STOPS[next];
    let lerp = |a: u8, b: u8| -> u8 {
        let af = f32::from(a);
        let bf = f32::from(b);
        (af + (bf - af) * frac).round().clamp(0.0, 255.0) as u8
    };
    (lerp(r1, r2), lerp(g1, g2), lerp(b1, b2))
}

fn colorize_fg(text: &str, rgb: (u8, u8, u8), enabled: bool) -> String {
    if !enabled {
        return text.to_owned();
    }
    format!("\x1b[38;2;{};{};{}m{text}\x1b[0m", rgb.0, rgb.1, rgb.2)
}

/// Renders the custom Vigill knotted-cord ASCII logo with optional 24-bit gradient sweep.
#[must_use]
pub fn render_ascii_logo(phase: f32, color: bool) -> String {
    let mut out = String::new();
    for (row_idx, line) in ASCII_LOGO_LINES.iter().enumerate() {
        if !color {
            out.push_str(line);
            out.push('\n');
            continue;
        }
        let width = line.chars().count().max(1) as f32;
        for (col_idx, ch) in line.chars().enumerate() {
            if ch == ' ' {
                out.push(' ');
            } else {
                let t = phase + (col_idx as f32 / width) * 0.72 + (row_idx as f32) * 0.08;
                let (r, g, b) = gemini_rgb(t);
                out.push_str(&format!("\x1b[38;2;{r};{g};{b}m{ch}"));
            }
        }
        out.push_str("\x1b[0m\n");
    }
    if color {
        out.push_str("  \x1b[2mVIGILL · Local-First AI Memory · ML-KEM-768 PQC\x1b[0m\n");
    } else {
        out.push_str("  VIGILL · Local-First AI Memory · ML-KEM-768 PQC\n");
    }
    out
}

/// Plays a crisp ~360ms gradient sweep across the ASCII logo on interactive color TTYs.
///
/// Falls back immediately to a static logo on non-TTY stdout or when `NO_COLOR` is set.
pub fn play_logo_intro() {
    let color = supports_color();
    if !color {
        print!("{}", render_ascii_logo(0.0, false));
        let _ = io::stdout().flush();
        return;
    }
    let frames = 6usize;
    let lines_drawn = ASCII_LOGO_LINES.len() + 1;
    let mut stdout = io::stdout();
    let _ = write!(stdout, "\x1b[?25l");
    for i in 0..frames {
        let phase = (i as f32) / (frames as f32);
        if i > 0 {
            let _ = write!(stdout, "\x1b[{lines_drawn}A");
        }
        let _ = write!(stdout, "{}", render_ascii_logo(phase, true));
        let _ = stdout.flush();
        if i + 1 < frames {
            thread::sleep(Duration::from_millis(60));
        }
    }
    let _ = write!(stdout, "\x1b[?25h");
    let _ = stdout.flush();
}

/// Perplexity-CLI-style animated spinner with shimmering dot-matrix wave and 4-color gradient.
pub struct Spinner {
    stop: Arc<AtomicBool>,
    handle: Option<JoinHandle<()>>,
    interactive: bool,
    label: String,
}

impl Spinner {
    /// Starts an animated spinner on interactive TTYs (or prints a static status line when piped).
    #[must_use]
    pub fn start(label: &str) -> Self {
        let interactive = supports_color();
        let stop = Arc::new(AtomicBool::new(false));
        if !interactive {
            println!("• {label}");
            return Self {
                stop,
                handle: None,
                interactive: false,
                label: label.to_owned(),
            };
        }
        let stop_bg = Arc::clone(&stop);
        let text = label.to_owned();
        let handle = thread::spawn(move || {
            let mut stdout = io::stdout();
            let _ = write!(stdout, "\x1b[?25l");
            let mut tick = 0usize;
            while !stop_bg.load(Ordering::Acquire) {
                let braille = BRAILLE_FRAMES[tick % BRAILLE_FRAMES.len()];
                let wave = DOT_WAVE_FRAMES[tick % DOT_WAVE_FRAMES.len()];
                let phase = (tick as f32) * 0.06;
                let (r, g, b) = gemini_rgb(phase);
                let (r2, g2, b2) = gemini_rgb(phase + 0.35);
                let _ = write!(
                    stdout,
                    "\r\x1b[2K\x1b[38;2;{r};{g};{b}m{braille}\x1b[0m {text} \x1b[38;2;{r2};{g2};{b2}m{wave}\x1b[0m"
                );
                let _ = stdout.flush();
                tick = tick.wrapping_add(1);
                thread::sleep(Duration::from_millis(75));
            }
            let _ = write!(stdout, "\r\x1b[2K\x1b[?25h");
            let _ = stdout.flush();
        });
        Self {
            stop,
            handle: Some(handle),
            interactive: true,
            label: label.to_owned(),
        }
    }

    fn stop_thread(&mut self) {
        self.stop.store(true, Ordering::Release);
        if let Some(h) = self.handle.take() {
            let _ = h.join();
        }
    }

    /// Stops the spinner and prints a green success line.
    pub fn finish_ok(mut self, message: &str) {
        self.stop_thread();
        let mark = colorize_fg("✓", (0x34, 0xA8, 0x53), self.interactive);
        println!("{mark} {message}");
    }

    /// Stops the spinner and prints a red error line.
    pub fn finish_err(mut self, message: &str) {
        self.stop_thread();
        let mark = colorize_fg("✗", (0xEA, 0x43, 0x35), self.interactive);
        println!("{mark} {message}");
    }

    /// Returns the original label associated with this spinner.
    #[must_use]
    pub fn label(&self) -> &str {
        &self.label
    }
}

impl Drop for Spinner {
    fn drop(&mut self) {
        self.stop_thread();
    }
}

/// Choice returned by [`prompt_vault_choice`].
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum VaultSelection {
    /// Attach this machine to an existing cloud vault by ID.
    Existing(String),
    /// Create a brand-new vault (enforced by server quota: Free=1, Pro/Team=multi).
    CreateNew(String),
}

/// Interactively prompts the user to select an existing vault or create a new one.
///
/// # Errors
///
/// Returns [`crate::error::VigillError::Io`] on stdin read error.
pub fn prompt_vault_choice(
    vaults: &[CloudVaultSummary],
    plan: &str,
    max_vaults: u64,
) -> Result<VaultSelection> {
    let color = supports_color();
    let label_plan = if plan.is_empty() { "free" } else { plan };
    let cap = max_vaults.max(1);
    let can_create = (vaults.len() as u64) < cap;

    println!();
    println!(
        "{}",
        colorize_fg(
            &format!(
                "Select an encrypted vault for this device ({}/{} used · {label_plan}):",
                vaults.len(),
                cap
            ),
            PRIMARY_BLUE_RGB,
            color
        )
    );
    for (i, v) in vaults.iter().enumerate() {
        let count_lbl = if v.device_count == 1 {
            "1 device".to_owned()
        } else {
            format!("{} devices", v.device_count)
        };
        println!("  [{}] {} ({count_lbl} · ML-KEM-768)", i + 1, v.name);
    }
    let create_idx = vaults.len() + 1;
    if can_create {
        println!("  [{create_idx}] + Create new vault");
    } else {
        println!("  [{create_idx}] + Create new vault (requires Pro or Team)");
    }

    print!("Choose [1-{create_idx}] (default 1): ");
    io::stdout().flush()?;
    let mut input = String::new();
    io::stdin().read_line(&mut input)?;
    let trimmed = input.trim();

    if trimmed.is_empty()
        && let Some(first) = vaults.first()
    {
        return Ok(VaultSelection::Existing(first.vault_id.clone()));
    }
    if let Ok(num) = trimmed.parse::<usize>() {
        if num >= 1 && num <= vaults.len() {
            return Ok(VaultSelection::Existing(vaults[num - 1].vault_id.clone()));
        }
        if num == create_idx {
            if !can_create {
                println!(
                    "Free plan is limited to {cap} vault. Attaching to `{}` — upgrade to Pro or Team for multiple vaults.",
                    vaults.first().map_or("Personal", |v| v.name.as_str())
                );
                if let Some(first) = vaults.first() {
                    return Ok(VaultSelection::Existing(first.vault_id.clone()));
                }
            }
            print!("New vault name: ");
            io::stdout().flush()?;
            let mut name_buf = String::new();
            io::stdin().read_line(&mut name_buf)?;
            let name = name_buf.trim();
            if !name.is_empty() {
                return Ok(VaultSelection::CreateNew(name.to_owned()));
            }
        }
    }
    if let Some(first) = vaults.first() {
        Ok(VaultSelection::Existing(first.vault_id.clone()))
    } else {
        Ok(VaultSelection::CreateNew("Personal".to_owned()))
    }
}

/// Parsed action from a line entered in the semi-TUI REPL prompt.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum TuiCommand {
    /// Run full local + cloud sync.
    Sync,
    /// Print compact session brief.
    Brief,
    /// Hybrid semantic + lexical recall.
    Recall(String),
    /// Show vaults and optionally switch/create.
    Vaults,
    /// Print impact report.
    Impact,
    /// Run dream consolidation pass.
    Dream,
    /// Redraw command deck card.
    Status,
    /// Show command reference.
    Help,
    /// Exit the semi-TUI cleanly.
    Quit,
}

/// Parses a user line from the semi-TUI prompt into a typed [`TuiCommand`].
#[must_use]
pub fn parse_tui_command(line: &str) -> Option<TuiCommand> {
    let trimmed = line.trim();
    if trimmed.is_empty() {
        return None;
    }
    if matches!(trimmed, "/quit" | "/exit" | "quit" | "exit" | "q") {
        return Some(TuiCommand::Quit);
    }
    if matches!(trimmed, "/help" | "help" | "?") {
        return Some(TuiCommand::Help);
    }
    if trimmed == "/sync" {
        return Some(TuiCommand::Sync);
    }
    if trimmed == "/brief" {
        return Some(TuiCommand::Brief);
    }
    if trimmed == "/vaults" || trimmed == "/vault" {
        return Some(TuiCommand::Vaults);
    }
    if trimmed == "/impact" {
        return Some(TuiCommand::Impact);
    }
    if trimmed == "/dream" {
        return Some(TuiCommand::Dream);
    }
    if trimmed == "/status" || trimmed == "/clear" {
        return Some(TuiCommand::Status);
    }
    if let Some(rest) = trimmed.strip_prefix("/recall ") {
        let q = rest.trim();
        if !q.is_empty() {
            return Some(TuiCommand::Recall(q.to_owned()));
        }
        return Some(TuiCommand::Help);
    }
    if trimmed.starts_with('/') {
        return Some(TuiCommand::Help);
    }
    Some(TuiCommand::Recall(trimmed.to_owned()))
}

fn render_deck_card(ledger: &MemoryLedger, workspace: &Path) {
    let color = supports_color();
    let ctx = detect_repo_context(workspace).ok();
    let home = dirs::home_dir();
    let snap = collect_presence_snapshot(
        ledger,
        workspace,
        home.as_deref(),
        crate::bridge::DEFAULT_BRIDGE_PORT,
    )
    .ok();
    let session = load_cloud_session(ledger.store_dir()).ok().flatten();

    let repo_line = match ctx {
        Some(c) => format!("{} @ {}", c.repo_id, c.branch),
        None => workspace.display().to_string(),
    };
    let cloud_line = match session {
        Some(s) => {
            let vname = if s.vault_name.is_empty() {
                "Personal"
            } else {
                &s.vault_name
            };
            let plan = if s.plan.is_empty() { "free" } else { &s.plan };
            format!("{} · vault `{vname}` ({plan})", s.email)
        }
        None => "Offline local-first (run `vigill login` to sync)".to_owned(),
    };
    let pqc_line = format!(
        "ML-KEM-768 + X25519 · pqc:{} · ed:{}",
        ledger.pqc_fingerprint(),
        ledger.key_fingerprint()
    );
    let health_line = match snap {
        Some(s) => format!(
            "{} active · {} AST green · {} dead-ends · {} invariants",
            s.active_capsules, s.ast_green, s.dead_ends_count, s.auto_invariants
        ),
        None => "Local ledger ready".to_owned(),
    };

    let border = colorize_fg("─", PRIMARY_BLUE_RGB, color);
    let top_l = colorize_fg("╭─", PRIMARY_BLUE_RGB, color);
    let top_r = colorize_fg("╮", (0x34, 0xA8, 0x53), color);
    let bot_l = colorize_fg("╰", (0xFB, 0xBC, 0x04), color);
    let bot_r = colorize_fg("╯", (0xEA, 0x43, 0x35), color);

    println!("{top_l} Vigill Command Deck {}{top_r}", border.repeat(40));
    println!("  Workspace  {repo_line}");
    println!("  Cloud      {cloud_line}");
    println!("  PQC        {pqc_line}");
    println!("  Health     {health_line}");
    println!("{bot_l}{}{bot_r}", border.repeat(62));
    println!("  /sync  /brief  /recall <q>  /vaults  /impact  /dream  /status  /help  /quit");
    println!();
}

fn handle_vaults_deck(ledger: &MemoryLedger, workspace: &Path) {
    let Some(mut session) = load_cloud_session(ledger.store_dir()).ok().flatten() else {
        println!(
            "Not signed in to Vigill Cloud. Run `vigill login` in your terminal to attach a vault."
        );
        return;
    };
    let spin = Spinner::start("Loading encrypted vaults");
    match fetch_cloud_vaults(ledger.store_dir(), &mut session) {
        Ok(resp) => {
            spin.finish_ok(&format!(
                "{}/{} vaults on {} plan",
                resp.vaults.len(),
                resp.max_vaults,
                resp.plan
            ));
            for v in &resp.vaults {
                let active_mark = if v.vault_id == session.vault_id {
                    " (bound to this device)"
                } else {
                    ""
                };
                println!(
                    "  • {} [{}] — {} device(s){active_mark}",
                    v.name, v.vault_id, v.device_count
                );
            }
            if io::stdin().is_terminal() {
                println!("  Press Enter to keep current vault, or type `switch` / `new <name>`:");
                print!("  vault › ");
                let _ = io::stdout().flush();
                let mut buf = String::new();
                if io::stdin().read_line(&mut buf).is_ok() {
                    let cmd = buf.trim();
                    if let Some(name) = cmd.strip_prefix("new ") {
                        let spin_c = Spinner::start("Creating encrypted vault");
                        match create_cloud_vault(ledger.store_dir(), &mut session, name) {
                            Ok(created) => {
                                spin_c.finish_ok(&format!("Created vault `{}`", created.name));
                                let _ = reattach_session_vault(
                                    ledger,
                                    &mut session,
                                    &created.vault_id,
                                    workspace,
                                );
                            }
                            Err(e) => spin_c.finish_err(&e.to_string()),
                        }
                    } else if cmd == "switch"
                        && let Ok(sel) =
                            prompt_vault_choice(&resp.vaults, &resp.plan, resp.max_vaults)
                    {
                        match sel {
                            VaultSelection::Existing(vid) => {
                                let _ =
                                    reattach_session_vault(ledger, &mut session, &vid, workspace);
                            }
                            VaultSelection::CreateNew(name) => {
                                if let Ok(created) =
                                    create_cloud_vault(ledger.store_dir(), &mut session, &name)
                                {
                                    let _ = reattach_session_vault(
                                        ledger,
                                        &mut session,
                                        &created.vault_id,
                                        workspace,
                                    );
                                }
                            }
                        }
                    }
                }
            }
        }
        Err(e) => spin.finish_err(&format!("Could not load vaults: {e}")),
    }
}

fn reattach_session_vault(
    ledger: &MemoryLedger,
    session: &mut CloudAuthSession,
    vault_id: &str,
    _workspace: &Path,
) -> Result<()> {
    let dev_name = std::env::var("HOSTNAME")
        .or_else(|_| std::env::var("COMPUTERNAME"))
        .unwrap_or_else(|_| "Developer Machine".to_owned());
    let platform = current_platform_label();
    let spin = Spinner::start("Attaching device with ML-KEM-768 keys");
    match attach_device_to_vault(ledger, session, vault_id, &dev_name, &platform) {
        Ok(res) => {
            session.pqc_algorithm = PQC_ALGORITHM.to_owned();
            session.pqc_fingerprint = ledger.pqc_fingerprint();
            save_cloud_session(ledger.store_dir(), session)?;
            spin.finish_ok(&format!(
                "Device attached to vault `{}` (ML-KEM-768)",
                res.vault.name
            ));
            Ok(())
        }
        Err(e) => {
            spin.finish_err(&format!("Failed to attach vault: {e}"));
            Err(e)
        }
    }
}

/// Launches the interactive inline semi-TUI command deck (`vigill` on a TTY or `vigill tui`).
///
/// # Errors
///
/// Returns [`crate::error::VigillError`] on terminal I/O or ledger errors.
pub fn run_semi_tui(ledger: &mut MemoryLedger, workspace: &Path) -> Result<()> {
    play_logo_intro();
    println!();
    render_deck_card(ledger, workspace);

    let color = supports_color();
    let prompt = colorize_fg("vigill › ", PRIMARY_BLUE_RGB, color);
    let mut line = String::new();

    loop {
        print!("{prompt}");
        io::stdout().flush()?;
        line.clear();
        if io::stdin().read_line(&mut line)? == 0 {
            println!();
            break;
        }
        let Some(cmd) = parse_tui_command(&line) else {
            continue;
        };
        match cmd {
            TuiCommand::Quit => {
                println!("Bye.");
                break;
            }
            TuiCommand::Status => {
                render_deck_card(ledger, workspace);
            }
            TuiCommand::Help => {
                println!("  /sync           Run local anti-rot sync + cloud PQC delta sync");
                println!("  /brief          Show compact workstream & cross-time topic brief");
                println!(
                    "  /recall <query> Hybrid semantic + lexical recall (or just type a query)"
                );
                println!("  /vaults         List, switch, or create encrypted vaults");
                println!("  /impact         Show memory hygiene & AST anchor impact report");
                println!("  /dream          Run sleep-time memory consolidation");
                println!("  /status         Refresh the Vigill Command Deck card");
                println!("  /quit           Exit");
            }
            TuiCommand::Sync => {
                let spin = Spinner::start("Syncing local ledger & AST anchors");
                match auto_sync_workspace(ledger, workspace, RenderProfile::PlainMarkdown) {
                    Ok(rep) => {
                        spin.finish_ok(&format!(
                            "Local sync complete (tapped={}, invariants={}, evicted={})",
                            rep.tapped.capsules_ingested,
                            rep.steward.active_auto_invariants,
                            rep.steward.orphaned_archived
                        ));
                    }
                    Err(e) => spin.finish_err(&format!("Local sync failed: {e}")),
                }
                if let Ok(Some(mut session)) = load_cloud_session(ledger.store_dir()) {
                    let cspin = Spinner::start("Syncing ML-KEM-768 vault deltas");
                    match cloud_sync(ledger, &mut session) {
                        Ok(crep) => cspin.finish_ok(&format!(
                            "Vault `{}` synced (pulled={}, pushed={})",
                            if session.vault_name.is_empty() {
                                "Personal"
                            } else {
                                &session.vault_name
                            },
                            crep.events_imported,
                            crep.events_exported
                        )),
                        Err(e) => cspin.finish_err(&format!("Cloud sync failed: {e}")),
                    }
                }
            }
            TuiCommand::Brief => {
                let ctx = detect_repo_context(workspace)?;
                match ledger.build_session_brief(workspace, &ctx.repo_id, &ctx.branch) {
                    Ok(brief) => {
                        println!(
                            "  {} @ {} — {} active / {} cold",
                            brief.repo_id,
                            brief.branch,
                            brief.totals.active_capsules,
                            brief.totals.cold_capsules
                        );
                        if let Some(ws) = brief.latest_workstream {
                            println!("  Active workstream: {}", ws.objective);
                        }
                        for m in brief.recent_milestones.iter().take(5) {
                            println!("  • [{}] {} ({})", m.date, m.title, m.id);
                        }
                    }
                    Err(e) => println!("  Error building brief: {e}"),
                }
            }
            TuiCommand::Recall(query) => {
                let ctx = detect_repo_context(workspace)?;
                let spin = Spinner::start(&format!("Searching \"{query}\""));
                let q = RecallQuery {
                    query: &query,
                    repo_id: &ctx.repo_id,
                    branch: &ctx.branch,
                    workspace,
                    limit: 6,
                    include_orphaned: false,
                    include_cross_repo: true,
                };
                match ledger.recall(&q) {
                    Ok(hits) => {
                        spin.finish_ok(&format!("{} match(es)", hits.len()));
                        for hit in hits {
                            println!(
                                "  • {} [{}] {} ({:.3})",
                                hit.capsule.id.short(),
                                hit.capsule.trust_tier.badge(),
                                hit.capsule.title,
                                hit.score
                            );
                        }
                    }
                    Err(e) => spin.finish_err(&format!("Recall failed: {e}")),
                }
            }
            TuiCommand::Vaults => {
                handle_vaults_deck(ledger, workspace);
            }
            TuiCommand::Impact => {
                let home = dirs::home_dir();
                match collect_presence_snapshot(
                    ledger,
                    workspace,
                    home.as_deref(),
                    crate::bridge::DEFAULT_BRIDGE_PORT,
                ) {
                    Ok(snap) => {
                        let events = ledger.recent_audit_events(6);
                        println!("{}", render_impact_report(&snap, &events));
                    }
                    Err(e) => println!("  Error building impact report: {e}"),
                }
            }
            TuiCommand::Dream => {
                let spin = Spinner::start("Running sleep-time dream consolidation");
                match run_dream(ledger, workspace, &DreamOptions::default()) {
                    Ok(rep) => spin.finish_ok(&format!(
                        "Dream complete (synthesized={}, archived={})",
                        rep.synthesized_created, rep.stale_archived
                    )),
                    Err(e) => spin.finish_err(&format!("Dream failed: {e}")),
                }
            }
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ascii_logo_renders_in_plain_and_color_modes() {
        let plain = render_ascii_logo(0.0, false);
        assert!(plain.contains("VIGILL"));
        assert!(!plain.contains("\x1b["));

        let colored = render_ascii_logo(0.25, true);
        assert!(colored.contains("\x1b[38;2;"));
        assert!(colored.contains("ML-KEM-768"));
    }

    #[test]
    fn gemini_rgb_wraps_cleanly() {
        let a = gemini_rgb(0.0);
        let b = gemini_rgb(1.0);
        assert_eq!(a, b);
    }

    #[test]
    fn parse_tui_command_handles_slash_and_bare_queries() {
        assert_eq!(parse_tui_command(""), None);
        assert_eq!(parse_tui_command("/sync"), Some(TuiCommand::Sync));
        assert_eq!(parse_tui_command("/brief"), Some(TuiCommand::Brief));
        assert_eq!(parse_tui_command("/vaults"), Some(TuiCommand::Vaults));
        assert_eq!(parse_tui_command("/quit"), Some(TuiCommand::Quit));
        assert_eq!(
            parse_tui_command("/recall webhook idempotency"),
            Some(TuiCommand::Recall("webhook idempotency".to_owned()))
        );
        assert_eq!(
            parse_tui_command("auth flow"),
            Some(TuiCommand::Recall("auth flow".to_owned()))
        );
        assert_eq!(parse_tui_command("/help"), Some(TuiCommand::Help));
        assert_eq!(parse_tui_command("?"), Some(TuiCommand::Help));
        assert_eq!(parse_tui_command("/impact"), Some(TuiCommand::Impact));
        assert_eq!(parse_tui_command("/dream"), Some(TuiCommand::Dream));
        assert_eq!(parse_tui_command("/status"), Some(TuiCommand::Status));
        assert_eq!(parse_tui_command("/clear"), Some(TuiCommand::Status));
        assert_eq!(parse_tui_command("/recall   "), Some(TuiCommand::Help));
        assert_eq!(parse_tui_command("/unknown"), Some(TuiCommand::Help));
        assert_eq!(parse_tui_command("quit"), Some(TuiCommand::Quit));
        assert_eq!(parse_tui_command("q"), Some(TuiCommand::Quit));
    }

    #[test]
    fn spinner_deck_card_and_vaults_deck_run_cleanly_non_interactively() {
        let store = tempfile::tempdir().expect("store");
        let work = tempfile::tempdir().expect("work");
        let ledger = MemoryLedger::open(store.path()).expect("open");

        let s1 = Spinner::start("Working");
        s1.finish_ok("Done");
        let s2 = Spinner::start("Failing");
        s2.finish_err("Oops");
        let s3 = Spinner::start("Dropped");
        drop(s3);

        play_logo_intro();
        render_deck_card(&ledger, work.path());
        handle_vaults_deck(&ledger, work.path());
        assert!(!current_platform_label().is_empty());
        assert_eq!(colorize_fg("hi", PRIMARY_BLUE_RGB, false), "hi");
        assert!(colorize_fg("hi", PRIMARY_BLUE_RGB, true).contains("\x1b[38;2;"));
    }
}
