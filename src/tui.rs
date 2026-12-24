//! Pure-Rust ASCII branding, animated spinners, and inline semi-TUI command deck for `vigill`.
//!
//! Automatically respects `NO_COLOR`, `TERM=dumb`, and non-TTY stdout so piped scripts,
//! MCP stdio transport, and `--json` commands stay completely clean.

use crate::brain::{BrainStore, FindQuery};
use crate::cloud::{cloud_sync_brain, load_cloud_session};
use crate::dream::{DreamOptions, run_brain_dream};
use crate::error::Result;
use crate::presence::{collect_brain_presence_snapshot, render_impact_report};
use crate::tap::auto_tap_machine_wide;
use chrono::Utc;
use std::io::{self, IsTerminal, Write};
use std::path::Path;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::thread::{self, JoinHandle};
use std::time::Duration;

const GEMINI_STOPS: [(u8, u8, u8); 4] = [
    (0x42, 0x85, 0xF4),
    (0x34, 0xA8, 0x53),
    (0xFB, 0xBC, 0x04),
    (0xEA, 0x43, 0x35),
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
        out.push_str("  \x1b[2mVIGILL · Atomic File Brain · ML-KEM-768 PQC\x1b[0m\n");
    } else {
        out.push_str("  VIGILL · Atomic File Brain · ML-KEM-768 PQC\n");
    }
    out
}

/// Plays a crisp gradient sweep across the ASCII logo on interactive color TTYs.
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

/// Animated spinner with shimmering dot-matrix wave and 4-color gradient.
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

/// Parsed action from a line entered in the semi-TUI REPL prompt.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum TuiCommand {
    /// Run machine-wide tap + JIT maintenance + encrypted cloud sync.
    Sync,
    /// Print compact `_index.yaml` brain map.
    Map,
    /// Hybrid semantic + lexical + label search across the brain.
    Find(String),
    /// Print impact report.
    Impact,
    /// Run periodic Dream consolidation pass.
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
    if matches!(trimmed, "/map" | "/brief") {
        return Some(TuiCommand::Map);
    }
    if trimmed == "/impact" {
        return Some(TuiCommand::Impact);
    }
    if trimmed == "/dream" {
        return Some(TuiCommand::Dream);
    }
    if matches!(trimmed, "/status" | "/clear") {
        return Some(TuiCommand::Status);
    }
    if let Some(rest) = trimmed
        .strip_prefix("/find ")
        .or_else(|| trimmed.strip_prefix("/recall "))
    {
        let q = rest.trim();
        if !q.is_empty() {
            return Some(TuiCommand::Find(q.to_owned()));
        }
        return Some(TuiCommand::Help);
    }
    if trimmed.starts_with('/') {
        return Some(TuiCommand::Help);
    }
    Some(TuiCommand::Find(trimmed.to_owned()))
}

fn render_deck_card(brain: &BrainStore, _workspace: &Path) {
    let color = supports_color();
    let counts = brain.telemetry_counts();
    let session = load_cloud_session(brain.store_dir()).ok().flatten();
    let cloud_line = match session {
        Some(s) => {
            let plan = if s.plan.is_empty() { "free" } else { &s.plan };
            format!("{} ({plan} · {})", s.email, s.device_id)
        }
        None => "Offline local-first (run `vigill login` to sync)".to_owned(),
    };
    let pqc_line = format!(
        "ML-KEM-768 + X25519 · pqc:{} · ed:{}",
        brain.pqc_fingerprint(),
        brain.key_fingerprint()
    );
    let health_line = format!(
        "{} active · {} inbox · {} archive · {} pinned · {} dead-ends",
        counts.active_notes,
        counts.inbox_notes,
        counts.archive_notes,
        counts.pinned_count,
        counts.dead_ends_count
    );

    let border = colorize_fg("─", PRIMARY_BLUE_RGB, color);
    let top_l = colorize_fg("╭─", PRIMARY_BLUE_RGB, color);
    let top_r = colorize_fg("╮", (0x34, 0xA8, 0x53), color);
    let bot_l = colorize_fg("╰", (0xFB, 0xBC, 0x04), color);
    let bot_r = colorize_fg("╯", (0xEA, 0x43, 0x35), color);

    println!(
        "{top_l} Vigill File Brain Deck {}{top_r}",
        border.repeat(37)
    );
    println!("  Brain      {}", brain.brain_dir().display());
    println!("  Cloud      {cloud_line}");
    println!("  PQC        {pqc_line}");
    println!("  Health     {health_line}");
    println!("{bot_l}{}{bot_r}", border.repeat(62));
    println!("  /sync  /map  /find <q>  /impact  /dream  /status  /help  /quit");
    println!();
}

/// Launches the interactive inline semi-TUI command deck (`vigill` on a TTY or `vigill tui`).
///
/// # Errors
///
/// Returns [`crate::error::VigillError`] on terminal I/O or brain errors.
pub fn run_semi_tui(brain: &mut BrainStore, workspace: &Path) -> Result<()> {
    play_logo_intro();
    println!();
    render_deck_card(brain, workspace);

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
            TuiCommand::Status => render_deck_card(brain, workspace),
            TuiCommand::Help => {
                println!("  /sync         Machine-wide tap, JIT maintenance & cloud brain sync");
                println!("  /map          Show compact _index.yaml brain map");
                println!("  /find <query> Hybrid FTS + label + semantic search");
                println!("  /impact       Show brain health & anti-rot counters");
                println!("  /dream        Run Dream consolidation pass now");
                println!("  /status       Refresh deck card");
                println!("  /quit         Exit");
            }
            TuiCommand::Sync => {
                let spin = Spinner::start("Running machine-wide tap & JIT maintenance");
                let tapped = match dirs::home_dir() {
                    Some(h) => auto_tap_machine_wide(brain, &h).unwrap_or_default(),
                    None => crate::tap::TapSummary::default(),
                };
                match brain.jit_maintain(Utc::now()) {
                    Ok(m) => spin.finish_ok(&format!(
                        "Local brain synced (tapped={}, cooled={})",
                        tapped.capsules_ingested, m.cooled_to_archive
                    )),
                    Err(e) => spin.finish_err(&format!("Local sync failed: {e}")),
                }
                if let Ok(Some(mut session)) = load_cloud_session(brain.store_dir()) {
                    let cspin = Spinner::start("Syncing ADK-encrypted brain files");
                    match cloud_sync_brain(brain, &mut session) {
                        Ok(crep) => cspin.finish_ok(&format!(
                            "Cloud brain synced (pulled={}, pushed={})",
                            crep.events_imported, crep.events_exported
                        )),
                        Err(e) => cspin.finish_err(&format!("Cloud sync deferred: {e}")),
                    }
                }
            }
            TuiCommand::Map => match brain.map() {
                Ok(map) => println!("{}", map.index_yaml),
                Err(e) => println!("  Error reading brain map: {e}"),
            },
            TuiCommand::Find(query) => {
                let spin = Spinner::start(&format!("Searching \"{query}\""));
                let q = FindQuery {
                    query,
                    limit: 8,
                    project_hint: workspace
                        .file_name()
                        .and_then(|n| n.to_str())
                        .map(|s| s.to_ascii_lowercase()),
                    ..Default::default()
                };
                match brain.find(&q) {
                    Ok(hits) => {
                        spin.finish_ok(&format!("{} match(es)", hits.len()));
                        for hit in hits {
                            println!(
                                "  • {} [{}] {} ({:.3})",
                                hit.note.id,
                                hit.note.kind.as_str(),
                                hit.note.title,
                                hit.score
                            );
                        }
                    }
                    Err(e) => spin.finish_err(&format!("Search failed: {e}")),
                }
            }
            TuiCommand::Impact => {
                let home = dirs::home_dir();
                match collect_brain_presence_snapshot(
                    brain,
                    home.as_deref(),
                    crate::bridge::DEFAULT_BRIDGE_PORT,
                ) {
                    Ok(snap) => {
                        let events = brain.recent_audit_events(6);
                        println!("{}", render_impact_report(&snap, &events));
                    }
                    Err(e) => println!("  Error building impact report: {e}"),
                }
            }
            TuiCommand::Dream => {
                let spin = Spinner::start("Running Dream consolidation on brain");
                match run_brain_dream(
                    brain,
                    &DreamOptions {
                        force: true,
                        ..Default::default()
                    },
                ) {
                    Ok(rep) => spin.finish_ok(&format!(
                        "Dream complete (synthesized={}, resolved={}, archived={})",
                        rep.synthesized_created, rep.contradictions_resolved, rep.stale_archived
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
    fn ascii_logo_and_tui_commands_work() {
        let plain = render_ascii_logo(0.0, false);
        assert!(plain.contains("VIGILL"));
        assert!(!plain.contains("\x1b["));

        let colored = render_ascii_logo(0.25, true);
        assert!(colored.contains("\x1b[38;2;"));

        assert_eq!(parse_tui_command(""), None);
        assert_eq!(parse_tui_command("/sync"), Some(TuiCommand::Sync));
        assert_eq!(parse_tui_command("/map"), Some(TuiCommand::Map));
        assert_eq!(parse_tui_command("/brief"), Some(TuiCommand::Map));
        assert_eq!(
            parse_tui_command("/find adk sync"),
            Some(TuiCommand::Find("adk sync".to_owned()))
        );
        assert_eq!(
            parse_tui_command("auth flow"),
            Some(TuiCommand::Find("auth flow".to_owned()))
        );
        assert_eq!(parse_tui_command("/quit"), Some(TuiCommand::Quit));
    }
}
