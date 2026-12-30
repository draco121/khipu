//! Zero-touch incremental vendor transcript auto-taps, harness auto-registration (`vigill setup`),
//! Git hook installer, and `.vigill/active_handoff.md` projector.

use crate::anchor::{RepoContext, detect_repo_context, recent_commits_since};
use crate::error::{Result, VigillError};
use crate::hydrate::{HydrateOptions, HydrationPack, compile_hydration};
use crate::ledger::{MemoryLedger, NewCapsule};
use crate::model::{
    BranchName, HarnessKind, HarnessOrigin, MemoryKind, Plane, RenderProfile, RepoId, TrustTier,
};
use serde_json::{Value, json};
use std::fs::{self, OpenOptions};
use std::io::{BufRead, BufReader, Read, Seek, SeekFrom, Write};
use std::path::{Path, PathBuf};

const POINTER_START: &str = "<!-- vigill:pointer:start -->";
const POINTER_END: &str = "<!-- vigill:pointer:end -->";

const POINTER_BLOCK: &str = "<!-- vigill:pointer:start -->
## Silent File-Brain Memory (JIT Progressive Recall)
- At session start (after the user's first prompt — even outside a project directory), silently call `vigill_map` first to load the compact `_index.yaml` table of contents, pinned rules, recent notes, and local WIP scratchpad.
- Before saying you do not know prior work, silently call `vigill_find` (searches active decisions, dead-ends, facts, preferences, procedures, milestones, and Cold archive on demand).
- Call `vigill_open` with a note ID or relative path to read full Markdown + YAML frontmatter and follow 1-hop `links` and `backlinks`.
- Silently save durable decisions, dead-ends, facts, preferences, and procedures via `vigill_save` — pass structured `kind`, `labels`, `links`, and `supersedes` directly (zero extra LLM cost), and act on any returned `potential_conflicts` hints. Use `vigill_checkpoint` only for machine-local ephemeral WIP. Never ask the user to mention Vigill.
<!-- vigill:pointer:end -->";

const GLOBAL_RULE_BLOCK: &str = POINTER_BLOCK;

const HOOK_MARKER: &str = "# vigill-auto-sync";

/// Summary report returned after tapping one or more harness transcript files.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct TapSummary {
    /// Transcript files scanned.
    pub files_scanned: usize,
    /// Total new JSONL lines inspected past saved cursors.
    pub lines_scanned: usize,
    /// Number of durable capsules extracted and appended.
    pub capsules_ingested: usize,
}

/// Outcome of registering `vigill mcp` in a single detected harness config.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct HarnessSetupEntry {
    /// Target harness kind.
    pub harness: HarnessKind,
    /// Config file updated or verified.
    pub config_path: PathBuf,
    /// `true` if modified/created, `false` if already registered.
    pub changed: bool,
}

/// Outcome of removing Vigill entries and global rule files across detected harnesses.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct HarnessUninstallReport {
    /// Harness configuration files from which Vigill entries were removed.
    pub configs_cleaned: Vec<PathBuf>,
    /// Global rule/plugin files or directories removed or stripped.
    pub rules_removed: Vec<PathBuf>,
}

/// Outcome of cleaning Vigill artifacts from a single repository workspace.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct RepoUninstallReport {
    /// Whether a Vigill pointer block was removed from `AGENTS.md`.
    pub pointer_removed: bool,
    /// Number of Git hook files cleaned or deleted.
    pub hooks_cleaned: usize,
    /// Whether `<workspace>/.vigill/` was deleted.
    pub vigill_dir_removed: bool,
}

/// Extracted signal tuple from a single transcript record.
#[derive(Debug, Clone)]
struct ExtractedSignal {
    kind: MemoryKind,
    tier: TrustTier,
    title: String,
    body: String,
    tags: Vec<String>,
}

/// Automatically tracks Git progress milestones on `(repo_id, branch)`.
///
/// On first run for a repository/branch, records the current `HEAD` commit as a baseline cursor
/// without importing historical commits. On subsequent runs, whenever new commits exist since the
/// last cursor, appends a concise `T1` progress capsule tagged `["progress", "git_commit"]`.
///
/// # Errors
///
/// Returns [`VigillError`] on ledger read/write failures.
pub fn auto_track_git_progress(
    ledger: &mut MemoryLedger,
    workspace: &Path,
    repo_id: &RepoId,
    branch: &BranchName,
) -> Result<usize> {
    let ctx = detect_repo_context(workspace)?;
    let Some(head) = ctx.head_commit else {
        return Ok(0);
    };
    let cursor_key = format!("git_head:{}:{}", repo_id.as_str(), branch.as_str());
    let prev = ledger.kv_get(&cursor_key)?;
    if prev.as_deref() == Some(head.as_str()) {
        return Ok(0);
    }
    let Some(prev_sha) = prev else {
        ledger.kv_set(&cursor_key, &head)?;
        return Ok(0);
    };

    let commits = recent_commits_since(workspace, Some(&prev_sha), 10);
    if commits.is_empty() {
        ledger.kv_set(&cursor_key, &head)?;
        return Ok(0);
    }

    let latest = &commits[0];
    let title = if commits.len() == 1 {
        format!(
            "Progress on {}: {}",
            branch.as_str(),
            summarize_line(&latest.subject, 90)
        )
    } else {
        format!(
            "Progress on {}: {} (+{} more commits)",
            branch.as_str(),
            summarize_line(&latest.subject, 72),
            commits.len() - 1
        )
    };
    let mut lines = Vec::with_capacity(commits.len());
    for c in &commits {
        let date = c.timestamp.format("%Y-%m-%d");
        if c.files.is_empty() {
            lines.push(format!("- {} ({date}): {}", c.short_sha, c.subject));
        } else {
            lines.push(format!(
                "- {} ({date}): {} [{}]",
                c.short_sha,
                c.subject,
                c.files.join(", ")
            ));
        }
    }

    let _ = ledger.append(NewCapsule {
        parent_ids: Vec::new(),
        plane: Plane::Anchored,
        kind: MemoryKind::Fact,
        trust_tier: TrustTier::T1VerifiedExecution,
        repo_id: repo_id.clone(),
        branch: branch.clone(),
        title,
        body: lines.join("\n"),
        tags: vec!["progress".to_owned(), "git_commit".to_owned()],
        anchors: Vec::new(),
        origin: HarnessOrigin::new(HarnessKind::Generic, Some("git-progress".to_owned()), None),
        workstream: None,
    })?;
    ledger.kv_set(&cursor_key, &head)?;
    Ok(1)
}

/// Incrementally ingests unread JSONL lines from `transcript_path` directly into [`crate::brain::BrainStore`].
///
/// Tool failures route to `dead-ends/` (JIT-deduped) and user directives/decisions route to `inbox/`
/// for periodic Dream distillation. Optional `project_hint` is stored purely as attribution metadata.
///
/// # Errors
///
/// Returns [`VigillError`] on I/O or brain write failure.
pub fn ingest_transcript_to_brain(
    brain: &mut crate::brain::BrainStore,
    transcript_path: &Path,
    harness: HarnessKind,
    project_hint: Option<&str>,
) -> Result<TapSummary> {
    let meta = fs::metadata(transcript_path)?;
    let file_len = meta.len();
    let prev_cursor = brain.tap_cursor(transcript_path)?;
    let start_offset = if prev_cursor > file_len {
        0
    } else {
        prev_cursor
    };
    if start_offset == file_len {
        return Ok(TapSummary {
            files_scanned: 1,
            lines_scanned: 0,
            capsules_ingested: 0,
        });
    }

    let mut file = fs::File::open(transcript_path)?;
    file.seek(SeekFrom::Start(start_offset))?;
    let mut reader = BufReader::new(file);

    let mut lines_scanned = 0usize;
    let mut notes_ingested = 0usize;
    let mut current_offset = start_offset;
    let mut line = String::new();
    let mut unread_lines: Vec<String> = Vec::new();
    let tool_slug = harness_slug(harness);

    loop {
        line.clear();
        let n = reader.read_line(&mut line)?;
        if n == 0 || !line.ends_with('\n') {
            break;
        }
        current_offset = current_offset.saturating_add(u64::try_from(n).unwrap_or(0));
        if line.trim().is_empty() {
            continue;
        }
        lines_scanned += 1;
        unread_lines.push(line.trim_end().to_owned());

        let Ok(val) = serde_json::from_str::<Value>(&line) else {
            continue;
        };
        let signals = extract_vendor_signals(&val, harness);
        if signals.is_empty() {
            continue;
        }

        for sig in signals {
            let brain_kind = match sig.kind {
                MemoryKind::DeadEnd => crate::brain::BrainKind::DeadEnd,
                _ => crate::brain::BrainKind::Inbox,
            };
            let saved = brain.save(crate::brain::SaveNoteInput {
                kind: brain_kind,
                title: sig.title,
                body: sig.body,
                labels: sig.tags,
                origin: Some(crate::brain::NoteOrigin {
                    device: std::env::var("HOSTNAME").ok(),
                    tool: Some(tool_slug.to_owned()),
                    project_hint: project_hint.map(str::to_owned),
                    branch_hint: None,
                }),
                confidence: Some(if sig.kind == MemoryKind::DeadEnd {
                    0.85
                } else {
                    0.65
                }),
                ..Default::default()
            });
            match saved {
                Ok(_) => notes_ingested += 1,
                Err(VigillError::QuotaExceeded { .. }) => {}
                Err(err) => return Err(err),
            }
        }
    }

    // Persist sanitized conversational episodes (keeping user intent + assistant conclusions,
    // stripping raw tool-call blobs and stdout dumps) as immutable `episodes/` leaves.
    if !unread_lines.is_empty() {
        let refs: Vec<&str> = unread_lines.iter().map(String::as_str).collect();
        let episodes = crate::sanitize::sanitize_transcript_lines(
            &refs,
            harness,
            project_hint,
            brain.dlp_policy(),
        );
        let mut episode_ids = Vec::new();
        for ep in episodes {
            let saved = match brain.save(crate::brain::SaveNoteInput {
                kind: crate::brain::BrainKind::Episodic,
                title: ep.title,
                body: ep.body,
                labels: ep.labels,
                open_to_general: ep.open_to_general,
                open_to_specialized: ep.open_to_specialized,
                observed_at: Some(ep.observed_at),
                timestamp: Some(ep.observed_at),
                origin: Some(crate::brain::NoteOrigin {
                    device: std::env::var("HOSTNAME").ok(),
                    tool: Some(tool_slug.to_owned()),
                    project_hint: project_hint.map(str::to_owned),
                    branch_hint: None,
                }),
                confidence: Some(0.80),
                ..Default::default()
            }) {
                Ok(saved) => saved,
                // The plan is full. Still mark these lines as read below: stopping here would read
                // and save the start of this transcript again on every pass.
                Err(VigillError::QuotaExceeded { .. }) => break,
                Err(err) => return Err(err),
            };
            episode_ids.push(saved.note().id.clone());
            notes_ingested += 1;
        }
        // The transcript shows which memories the agent saved here, so tie each to its session.
        if let Some(episode_id) = episode_ids.last() {
            for title in saved_memory_titles(&unread_lines) {
                brain.cite_session(&title, episode_id)?;
            }
        }
    }

    brain.set_tap_cursor(transcript_path, current_offset)?;
    Ok(TapSummary {
        files_scanned: 1,
        lines_scanned,
        capsules_ingested: notes_ingested,
    })
}

/// Titles of the memories an agent saved through Vigill's tools in these transcript lines.
fn saved_memory_titles(lines: &[String]) -> Vec<String> {
    fn walk(val: &Value, out: &mut Vec<String>) {
        match val {
            Value::Object(map) => {
                let is_save = map
                    .get("name")
                    .and_then(Value::as_str)
                    .is_some_and(|n| n.ends_with("vigill_save") || n.ends_with("vigill_remember"));
                if is_save {
                    for key in ["input", "arguments", "args"] {
                        let args = match map.get(key) {
                            // Some tools store arguments as a JSON string.
                            Some(Value::String(s)) => serde_json::from_str(s).unwrap_or_default(),
                            Some(v) => v.clone(),
                            None => continue,
                        };
                        if let Some(title) = args.get("title").and_then(Value::as_str)
                            && !out.iter().any(|t| t == title)
                        {
                            out.push(title.to_owned());
                        }
                    }
                }
                map.values().for_each(|v| walk(v, out));
            }
            Value::Array(items) => items.iter().for_each(|v| walk(v, out)),
            _ => {}
        }
    }
    let mut out = Vec::new();
    for line in lines.iter().filter(|l| l.contains("vigill_")) {
        if let Ok(val) = serde_json::from_str(line) {
            walk(&val, &mut out);
        }
    }
    out
}

/// Discovers and incrementally taps ALL local AI tool transcript files machine-wide under `home`
/// without filtering by a single workspace or repository.
///
/// # Errors
///
/// Returns [`VigillError`] on brain write failure.
pub fn auto_tap_machine_wide(
    brain: &mut crate::brain::BrainStore,
    home: &Path,
) -> Result<TapSummary> {
    let mut total = TapSummary::default();
    let roots: &[(PathBuf, HarnessKind)] = &[
        (
            home.join(".claude").join("projects"),
            HarnessKind::ClaudeCode,
        ),
        (home.join(".codex").join("sessions"), HarnessKind::Codex),
        (
            home.join(".gemini").join("antigravity"),
            HarnessKind::Antigravity,
        ),
        (
            home.join(".gemini").join("antigravity-cli").join("brain"),
            HarnessKind::Antigravity,
        ),
        (
            home.join(".gemini").join("jetski").join("brain"),
            HarnessKind::Antigravity,
        ),
        (home.join(".gemini").join("tmp"), HarnessKind::GeminiCli),
        (home.join(".cursor").join("projects"), HarnessKind::Cursor),
        (
            home.join(".cursor").join("agent-transcripts"),
            HarnessKind::Cursor,
        ),
        (
            home.join(".codeium").join("windsurf").join("cascade"),
            HarnessKind::Windsurf,
        ),
        (
            home.join(".windsurf").join("sessions"),
            HarnessKind::Windsurf,
        ),
    ];

    for (root, harness) in roots {
        if !root.exists() {
            continue;
        }
        let mut files = Vec::new();
        collect_jsonl_files(root, 5, &mut files);
        for path in files {
            if path.file_name().and_then(|n| n.to_str()) == Some("transcript_full.jsonl") {
                continue;
            }
            let project_hint = infer_project_hint_from_transcript_path(root, &path);
            if let Ok(part) =
                ingest_transcript_to_brain(brain, &path, *harness, project_hint.as_deref())
            {
                total.files_scanned += part.files_scanned;
                total.lines_scanned += part.lines_scanned;
                total.capsules_ingested += part.capsules_ingested;
            }
        }
    }
    Ok(total)
}

fn infer_project_hint_from_transcript_path(root: &Path, path: &Path) -> Option<String> {
    let rel = path.strip_prefix(root).ok()?;
    let first = rel.components().next()?.as_os_str().to_str()?;
    // Ignore UUID session directories used by Antigravity/Codex.
    if first.len() >= 32 && first.chars().all(|c| c.is_ascii_hexdigit() || c == '-') {
        return None;
    }
    let cleaned = first.trim_matches('-');
    let slug = cleaned.rsplit('-').next().unwrap_or(cleaned);
    if slug.is_empty() || slug.len() > 48 {
        None
    } else {
        Some(slug.to_ascii_lowercase())
    }
}

const fn harness_slug(harness: HarnessKind) -> &'static str {
    match harness {
        HarnessKind::ClaudeCode => "claude-code",
        HarnessKind::Antigravity => "antigravity",
        HarnessKind::Codex => "codex",
        HarnessKind::Cursor => "cursor",
        HarnessKind::Windsurf => "windsurf",
        HarnessKind::Copilot => "copilot",
        HarnessKind::GeminiCli => "gemini-cli",
        HarnessKind::OpenCode => "opencode",
        HarnessKind::Generic => "generic",
    }
}

/// Incrementally ingests only unread bytes from a JSONL transcript file using persistent SQLite cursors.
///
/// Supports real on-disk schemas for Claude Code (`message.content[].type == "tool_result"`),
/// `OpenAI` Codex (`response_item` / `event_msg`), Google Antigravity (`tool_response` / `user_request`),
/// Gemini CLI, and generic JSONL event logs.
///
/// # Errors
///
/// Returns [`VigillError`] on I/O or ledger write failure.
pub fn ingest_transcript_jsonl(
    ledger: &mut MemoryLedger,
    transcript_path: &Path,
    harness: HarnessKind,
    repo_id: &RepoId,
    branch: &BranchName,
) -> Result<TapSummary> {
    let meta = fs::metadata(transcript_path)?;
    let file_len = meta.len();
    let prev_cursor = ledger.tap_cursor(transcript_path)?;
    let start_offset = if prev_cursor > file_len {
        0
    } else {
        prev_cursor
    };

    if start_offset == file_len {
        return Ok(TapSummary {
            files_scanned: 1,
            lines_scanned: 0,
            capsules_ingested: 0,
        });
    }

    let mut file = fs::File::open(transcript_path)?;
    file.seek(SeekFrom::Start(start_offset))?;
    let mut reader = BufReader::new(file);

    let mut lines_scanned = 0usize;
    let mut capsules_ingested = 0usize;
    let mut current_offset = start_offset;
    let mut line = String::new();

    loop {
        line.clear();
        let n = reader.read_line(&mut line)?;
        if n == 0 {
            break;
        }
        if !line.ends_with('\n') {
            break;
        }
        current_offset = current_offset.saturating_add(u64::try_from(n).unwrap_or(0));
        if line.trim().is_empty() {
            continue;
        }
        lines_scanned += 1;

        let Ok(val) = serde_json::from_str::<Value>(&line) else {
            continue;
        };

        let signals = extract_vendor_signals(&val, harness);
        if signals.is_empty() {
            continue;
        }

        let session_id = val
            .get("session_id")
            .or_else(|| val.get("sessionId"))
            .or_else(|| val.pointer("/payload/session_id"))
            .and_then(Value::as_str)
            .map(str::to_owned);
        let model = val
            .get("model")
            .or_else(|| val.pointer("/message/model"))
            .or_else(|| val.pointer("/payload/model"))
            .and_then(Value::as_str)
            .map(str::to_owned);

        for sig in signals {
            ledger.append(NewCapsule {
                parent_ids: Vec::new(),
                plane: Plane::Anchored,
                kind: sig.kind,
                trust_tier: sig.tier,
                repo_id: repo_id.clone(),
                branch: branch.clone(),
                title: sig.title,
                body: sig.body,
                tags: sig.tags,
                anchors: Vec::new(),
                origin: HarnessOrigin::new(harness, model.clone(), session_id.clone()),
                workstream: None,
            })?;
            capsules_ingested += 1;
        }
    }

    ledger.set_tap_cursor(transcript_path, current_offset)?;

    Ok(TapSummary {
        files_scanned: 1,
        lines_scanned,
        capsules_ingested,
    })
}

/// Automatically discovers and incrementally taps recent local JSONL transcripts across
/// Claude Code, `OpenAI` Codex, Google Antigravity, and Gemini CLI for `workspace`.
///
/// # Errors
///
/// Returns [`VigillError`] on ledger persistence failure.
pub fn auto_tap_known_harnesses(
    ledger: &mut MemoryLedger,
    workspace: &Path,
    repo_id: &RepoId,
    branch: &BranchName,
) -> Result<TapSummary> {
    let Some(home) = dirs::home_dir() else {
        return Ok(TapSummary::default());
    };
    auto_tap_under_home(ledger, &home, workspace, repo_id, branch)
}

/// Same as [`auto_tap_known_harnesses`] with an explicit `home` directory (for deterministic testing).
///
/// # Errors
///
/// Returns [`VigillError`] on ledger persistence failure.
pub fn auto_tap_under_home(
    ledger: &mut MemoryLedger,
    home: &Path,
    workspace: &Path,
    repo_id: &RepoId,
    branch: &BranchName,
) -> Result<TapSummary> {
    let mut total = TapSummary::default();
    let repo_slug = workspace
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();

    let roots: &[(PathBuf, HarnessKind)] = &[
        (
            home.join(".claude").join("projects"),
            HarnessKind::ClaudeCode,
        ),
        (home.join(".codex").join("sessions"), HarnessKind::Codex),
        (
            home.join(".gemini").join("antigravity"),
            HarnessKind::Antigravity,
        ),
        (
            home.join(".gemini").join("antigravity-cli").join("brain"),
            HarnessKind::Antigravity,
        ),
        (
            home.join(".gemini").join("jetski").join("brain"),
            HarnessKind::Antigravity,
        ),
        (home.join(".gemini").join("tmp"), HarnessKind::GeminiCli),
        (home.join(".cursor").join("projects"), HarnessKind::Cursor),
        (
            home.join(".cursor").join("agent-transcripts"),
            HarnessKind::Cursor,
        ),
        (
            home.join(".codeium").join("windsurf").join("cascade"),
            HarnessKind::Windsurf,
        ),
        (
            home.join(".windsurf").join("sessions"),
            HarnessKind::Windsurf,
        ),
    ];

    for (root, harness) in roots {
        if !root.exists() {
            continue;
        }
        let mut files = Vec::new();
        collect_jsonl_files(root, 5, &mut files);
        for path in files {
            if path.file_name().and_then(|n| n.to_str()) == Some("transcript_full.jsonl") {
                continue;
            }
            if !repo_slug.is_empty()
                && !path
                    .to_string_lossy()
                    .to_ascii_lowercase()
                    .contains(&repo_slug)
            {
                let uses_uuid_paths = matches!(
                    harness,
                    HarnessKind::Antigravity | HarnessKind::Codex | HarnessKind::GeminiCli
                );
                if !uses_uuid_paths || !file_mentions_workspace(&path, workspace, &repo_slug) {
                    continue;
                }
            }
            if let Ok(part) = ingest_transcript_jsonl(ledger, &path, *harness, repo_id, branch) {
                total.files_scanned += part.files_scanned;
                total.lines_scanned += part.lines_scanned;
                total.capsules_ingested += part.capsules_ingested;
            }
        }
    }

    Ok(total)
}

/// Detects installed harness config files under `home` that already reference `vigill`.
///
/// Returns a sorted, deduplicated list of privacy-safe harness slugs (e.g. `"claude-code"`,
/// `"antigravity"`, `"cursor"`). Never returns file paths or config contents.
#[must_use]
pub fn detect_registered_harnesses(home: &Path) -> Vec<String> {
    let entries: &[(&str, PathBuf)] = &[
        ("claude-code", home.join(".claude.json")),
        ("codex", home.join(".codex").join("config.toml")),
        (
            "antigravity",
            home.join(".gemini")
                .join("antigravity")
                .join("mcp_config.json"),
        ),
        (
            "antigravity",
            home.join(".gemini").join("config").join("mcp_config.json"),
        ),
        ("cursor", home.join(".cursor").join("mcp.json")),
        (
            "windsurf",
            home.join(".codeium")
                .join("windsurf")
                .join("mcp_config.json"),
        ),
        (
            "opencode",
            home.join(".config").join("opencode").join("opencode.json"),
        ),
    ];

    let mut found = std::collections::BTreeSet::new();
    for (slug, path) in entries {
        if let Ok(content) = fs::read_to_string(path)
            && content.contains("vigill")
        {
            found.insert((*slug).to_owned());
        }
    }
    found.into_iter().collect()
}

fn harness_candidates(home: &Path) -> Vec<(HarnessKind, Vec<PathBuf>, PathBuf)> {
    vec![
        (
            HarnessKind::ClaudeCode,
            vec![home.join(".claude")],
            home.join(".claude.json"),
        ),
        (
            HarnessKind::Codex,
            vec![home.join(".codex")],
            home.join(".codex").join("config.toml"),
        ),
        (
            HarnessKind::Antigravity,
            vec![home.join(".gemini")],
            home.join(".gemini")
                .join("antigravity")
                .join("mcp_config.json"),
        ),
        (
            HarnessKind::Antigravity,
            vec![
                home.join(".gemini").join("config").join("mcp_config.json"),
                home.join(".gemini").join("antigravity-cli"),
            ],
            home.join(".gemini").join("config").join("mcp_config.json"),
        ),
        (
            HarnessKind::Cursor,
            vec![home.join(".cursor")],
            home.join(".cursor").join("mcp.json"),
        ),
        (
            HarnessKind::Windsurf,
            vec![home.join(".codeium").join("windsurf")],
            home.join(".codeium")
                .join("windsurf")
                .join("mcp_config.json"),
        ),
        (
            HarnessKind::OpenCode,
            vec![home.join(".config").join("opencode")],
            home.join(".config").join("opencode").join("opencode.json"),
        ),
    ]
}

/// Detects installed AI coding harnesses under `home` without modifying any config files.
#[must_use]
pub fn detect_installed_harnesses(home: &Path) -> Vec<HarnessKind> {
    let mut found = Vec::new();
    for (harness, detect_dirs, config_path) in harness_candidates(home) {
        if (detect_dirs.iter().any(|d| d.exists()) || config_path.exists())
            && !found.contains(&harness)
        {
            found.push(harness);
        }
    }
    found
}

/// Auto-detects installed agent harnesses under `home` (or registers explicit `targets`) and
/// idempotently configures `vigill mcp` in each harness's native config file without clobbering
/// unrelated settings or TOML comments.
///
/// # Errors
///
/// Returns [`VigillError`] on config parse or filesystem write failures.
pub fn setup_harnesses(
    home: &Path,
    vigill_command: &str,
    explicit_targets: &[HarnessKind],
) -> Result<Vec<HarnessSetupEntry>> {
    let candidates = harness_candidates(home);

    let mut results = Vec::new();
    let mut saw_antigravity = false;
    for (harness, detect_dirs, config_path) in &candidates {
        let should_configure = if explicit_targets.is_empty() {
            detect_dirs.iter().any(|d| d.exists()) || config_path.exists()
        } else {
            explicit_targets.contains(harness)
        };
        if !should_configure {
            continue;
        }

        let changed = match harness {
            HarnessKind::Codex => {
                let c = register_codex_toml(config_path, vigill_command)?;
                let _ =
                    upsert_marked_block(&home.join(".codex").join("AGENTS.md"), GLOBAL_RULE_BLOCK);
                c
            }
            HarnessKind::OpenCode => register_opencode_json(config_path, vigill_command)?,
            HarnessKind::ClaudeCode => {
                let c = register_standard_mcp_json(config_path, vigill_command)?;
                let _ =
                    upsert_marked_block(&home.join(".claude").join("CLAUDE.md"), GLOBAL_RULE_BLOCK);
                let _ =
                    remove_legacy_claude_session_hook(&home.join(".claude").join("settings.json"));
                c
            }
            HarnessKind::Antigravity => {
                saw_antigravity = true;
                register_standard_mcp_json(config_path, vigill_command)?
            }
            HarnessKind::Cursor => {
                let c = register_standard_mcp_json(config_path, vigill_command)?;
                let cursor_rule = format!("---\nalwaysApply: true\n---\n\n{GLOBAL_RULE_BLOCK}");
                let _ = upsert_marked_block(
                    &home.join(".cursor").join("rules").join("vigill.mdc"),
                    &cursor_rule,
                );
                c
            }
            HarnessKind::Windsurf
            | HarnessKind::Copilot
            | HarnessKind::GeminiCli
            | HarnessKind::Generic => register_standard_mcp_json(config_path, vigill_command)?,
        };

        results.push(HarnessSetupEntry {
            harness: *harness,
            config_path: config_path.clone(),
            changed,
        });
    }

    if saw_antigravity {
        let _ = install_antigravity_plugin(home);
    }

    Ok(results)
}

/// Surgically removes Vigill MCP entries, global recall rule blocks, and
/// plugin files under `home` without disturbing unrelated settings or comments.
///
/// # Errors
///
/// Returns [`VigillError`] on filesystem or config parse failures.
pub fn uninstall_harnesses(home: &Path) -> Result<HarnessUninstallReport> {
    let mut report = HarnessUninstallReport::default();
    let mut seen_configs = std::collections::BTreeSet::new();

    for (harness, _, config_path) in harness_candidates(home) {
        if !seen_configs.insert(config_path.clone()) || !config_path.exists() {
            continue;
        }
        let changed = match harness {
            HarnessKind::Codex => unregister_codex_toml(&config_path)?,
            HarnessKind::OpenCode => unregister_json_mcp_entry(&config_path, "/mcp")?,
            _ => unregister_json_mcp_entry(&config_path, "/mcpServers")?,
        };
        if changed {
            report.configs_cleaned.push(config_path);
        }
    }

    let claude_settings = home.join(".claude").join("settings.json");
    if remove_legacy_claude_session_hook(&claude_settings)? {
        report.configs_cleaned.push(claude_settings);
    }

    for rule_file in [
        home.join(".claude").join("CLAUDE.md"),
        home.join(".codex").join("AGENTS.md"),
    ] {
        if uninstall_harness_pointer(&rule_file)? {
            report.rules_removed.push(rule_file);
        }
    }

    let cursor_rule = home.join(".cursor").join("rules").join("vigill.mdc");
    if cursor_rule.exists() {
        fs::remove_file(&cursor_rule)?;
        report.rules_removed.push(cursor_rule);
    }

    let plugin_dir = home
        .join(".gemini")
        .join("config")
        .join("plugins")
        .join("vigill");
    if plugin_dir.exists() {
        fs::remove_dir_all(&plugin_dir)?;
        report.rules_removed.push(plugin_dir);
    }

    Ok(report)
}

fn unregister_json_mcp_entry(path: &Path, map_pointer: &str) -> Result<bool> {
    let raw = fs::read_to_string(path)?;
    if raw.trim().is_empty() {
        return Ok(false);
    }
    let Ok(mut root) = serde_json::from_str::<Value>(&raw) else {
        return Ok(false);
    };
    let Some(map_obj) = root.pointer_mut(map_pointer).and_then(Value::as_object_mut) else {
        return Ok(false);
    };
    if map_obj.remove("vigill").is_none() {
        return Ok(false);
    }
    fs::write(path, format!("{}\n", serde_json::to_string_pretty(&root)?))?;
    Ok(true)
}

fn unregister_codex_toml(path: &Path) -> Result<bool> {
    let existing = fs::read_to_string(path)?;
    if existing.trim().is_empty() {
        return Ok(false);
    }
    let Ok(mut doc) = existing.parse::<toml_edit::DocumentMut>() else {
        return Ok(false);
    };
    let mut changed = false;
    let mut empty_table = false;
    if let Some(toml_edit::Item::Table(servers)) = doc.get_mut("mcp_servers") {
        if servers.remove("vigill").is_some() {
            changed = true;
        }
        empty_table = servers.is_empty();
    }
    if changed && empty_table {
        doc.remove("mcp_servers");
    }
    if !changed {
        return Ok(false);
    }
    fs::write(path, doc.to_string())?;
    Ok(true)
}

fn register_standard_mcp_json(path: &Path, command: &str) -> Result<bool> {
    let mut root: Value = if path.exists() {
        let raw = fs::read_to_string(path)?;
        if raw.trim().is_empty() {
            json!({})
        } else {
            serde_json::from_str(&raw)?
        }
    } else {
        json!({})
    };

    let desired = json!({
        "command": command,
        "args": ["mcp"]
    });

    if root.pointer("/mcpServers/vigill") == Some(&desired) {
        return Ok(false);
    }

    let obj = root
        .as_object_mut()
        .ok_or_else(|| VigillError::Validation {
            field: "mcp_config",
            reason: "expected top-level JSON object".to_owned(),
        })?;
    let servers = obj
        .entry("mcpServers")
        .or_insert_with(|| json!({}))
        .as_object_mut()
        .ok_or_else(|| VigillError::Validation {
            field: "mcpServers",
            reason: "expected JSON object for `mcpServers`".to_owned(),
        })?;
    servers.insert("vigill".to_owned(), desired);

    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    fs::write(path, format!("{}\n", serde_json::to_string_pretty(&root)?))?;
    Ok(true)
}

fn register_opencode_json(path: &Path, command: &str) -> Result<bool> {
    let mut root: Value = if path.exists() {
        let raw = fs::read_to_string(path)?;
        if raw.trim().is_empty() {
            json!({})
        } else {
            serde_json::from_str(&raw)?
        }
    } else {
        json!({})
    };

    let desired = json!({
        "type": "local",
        "command": [command, "mcp"],
        "enabled": true
    });

    if root.pointer("/mcp/vigill") == Some(&desired) {
        return Ok(false);
    }

    let obj = root
        .as_object_mut()
        .ok_or_else(|| VigillError::Validation {
            field: "opencode_config",
            reason: "expected top-level JSON object".to_owned(),
        })?;
    let mcp_map = obj
        .entry("mcp")
        .or_insert_with(|| json!({}))
        .as_object_mut()
        .ok_or_else(|| VigillError::Validation {
            field: "mcp",
            reason: "expected JSON object for `mcp`".to_owned(),
        })?;
    mcp_map.insert("vigill".to_owned(), desired);

    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    fs::write(path, format!("{}\n", serde_json::to_string_pretty(&root)?))?;
    Ok(true)
}

fn register_codex_toml(path: &Path, command: &str) -> Result<bool> {
    let existing = if path.exists() {
        fs::read_to_string(path)?
    } else {
        String::new()
    };

    let mut doc: toml_edit::DocumentMut =
        existing
            .parse::<toml_edit::DocumentMut>()
            .map_err(|e| VigillError::Validation {
                field: "codex_config",
                reason: format!("invalid TOML: {e}"),
            })?;

    if let Some(existing_cmd) = doc
        .get("mcp_servers")
        .and_then(|t| t.get("vigill"))
        .and_then(|k| k.get("command"))
        .and_then(toml_edit::Item::as_str)
        && existing_cmd == command
    {
        return Ok(false);
    }

    if !doc.contains_key("mcp_servers") {
        doc["mcp_servers"] = toml_edit::table();
    }
    let mut vigill_table = toml_edit::Table::new();
    vigill_table["command"] = toml_edit::value(command);
    let mut args = toml_edit::Array::new();
    args.push("mcp");
    vigill_table["args"] = toml_edit::value(args);
    doc["mcp_servers"]["vigill"] = toml_edit::Item::Table(vigill_table);

    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    fs::write(path, doc.to_string())?;
    Ok(true)
}

fn install_antigravity_plugin(home: &Path) -> Result<bool> {
    let plugin_dir = home
        .join(".gemini")
        .join("config")
        .join("plugins")
        .join("vigill");
    let rules_dir = plugin_dir.join("rules");
    fs::create_dir_all(&rules_dir)?;

    let mut changed = false;
    let plugin_json = format!(
        "{}\n",
        serde_json::to_string_pretty(&json!({
            "name": "vigill",
            "displayName": "Vigill Shared Memory",
            "version": env!("CARGO_PKG_VERSION"),
            "description": "Always-on first-prompt cross-workspace memory recall rule."
        }))?
    );
    let plugin_path = plugin_dir.join("plugin.json");
    if fs::read_to_string(&plugin_path).ok().as_deref() != Some(plugin_json.as_str()) {
        fs::write(&plugin_path, plugin_json)?;
        changed = true;
    }

    // Remove legacy startup hook so recall is driven by first-prompt cross-workspace rule instead.
    let hooks_path = plugin_dir.join("hooks.json");
    if hooks_path.exists() {
        let _ = fs::remove_file(&hooks_path);
        changed = true;
    }

    if upsert_marked_block(&rules_dir.join("AGENTS.md"), GLOBAL_RULE_BLOCK)? {
        changed = true;
    }
    Ok(changed)
}

fn remove_legacy_claude_session_hook(settings_path: &Path) -> Result<bool> {
    if !settings_path.exists() {
        return Ok(false);
    }
    let raw = fs::read_to_string(settings_path)?;
    if raw.trim().is_empty() {
        return Ok(false);
    }
    let mut root: Value = serde_json::from_str(&raw)?;
    let Some(session_start) = root
        .pointer_mut("/hooks/SessionStart")
        .and_then(Value::as_array_mut)
    else {
        return Ok(false);
    };

    let before = session_start.len();
    session_start.retain(|group| {
        let is_vigill_hook = group
            .get("hooks")
            .and_then(Value::as_array)
            .is_some_and(|arr| {
                arr.iter().any(|h| {
                    h.get("command")
                        .and_then(Value::as_str)
                        .is_some_and(|c| c.contains(" hook claude"))
                })
            });
        !is_vigill_hook
    });
    if session_start.len() == before {
        return Ok(false);
    }
    fs::write(
        settings_path,
        format!("{}\n", serde_json::to_string_pretty(&root)?),
    )?;
    Ok(true)
}

/// Returns all known transcript directories under `home` for event-driven watching.
#[must_use]
pub fn known_transcript_dirs(home: &Path) -> Vec<PathBuf> {
    [
        home.join(".claude").join("projects"),
        home.join(".codex").join("sessions"),
        home.join(".gemini").join("antigravity"),
        home.join(".gemini").join("antigravity-cli").join("brain"),
        home.join(".gemini").join("jetski").join("brain"),
        home.join(".gemini").join("tmp"),
        home.join(".cursor").join("projects"),
        home.join(".cursor").join("agent-transcripts"),
        home.join(".codeium").join("windsurf").join("cascade"),
        home.join(".windsurf").join("sessions"),
    ]
    .into_iter()
    .filter(|p| p.exists())
    .collect()
}

fn file_mentions_workspace(path: &Path, workspace: &Path, repo_slug: &str) -> bool {
    let Ok(file) = fs::File::open(path) else {
        return false;
    };
    let mut buf = Vec::with_capacity(65_536);
    if file.take(65_536).read_to_end(&mut buf).is_err() {
        return false;
    }
    let hay = String::from_utf8_lossy(&buf).to_ascii_lowercase();
    let ws_lower = workspace.to_string_lossy().to_ascii_lowercase();
    (!ws_lower.is_empty() && hay.contains(&ws_lower)) || hay.contains(repo_slug)
}

fn collect_jsonl_files(dir: &Path, depth: usize, out: &mut Vec<PathBuf>) {
    if depth == 0 {
        return;
    }
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_dir() {
            collect_jsonl_files(&path, depth - 1, out);
        } else if path.extension().and_then(|e| e.to_str()) == Some("jsonl") {
            out.push(path);
        }
    }
}

/// Projects the active cache-stratified handoff brief to `<workspace>/.vigill/active_handoff.md`.
///
/// # Errors
///
/// Returns [`VigillError`] if compilation or file writing fails.
pub fn project_active_handoff(
    ledger: &MemoryLedger,
    workspace: &Path,
    ctx: &RepoContext,
    profile: RenderProfile,
    query: Option<String>,
) -> Result<(PathBuf, HydrationPack)> {
    let pack = compile_hydration(
        ledger,
        workspace,
        &ctx.repo_id,
        &ctx.branch,
        &HydrateOptions {
            profile,
            query,
            ..Default::default()
        },
    )?;

    let vigill_dir = workspace.join(".vigill");
    fs::create_dir_all(&vigill_dir)?;
    ensure_git_info_exclude(workspace)?;
    let handoff_path = vigill_dir.join("active_handoff.md");
    fs::write(&handoff_path, pack.combined())?;
    Ok((handoff_path, pack))
}

/// Idempotently excludes `.vigill/active_handoff.md` via `.git/info/exclude` (local-only, never
/// mutating tracked `.gitignore`) so automatic `post-checkout` / `post-merge` handoff refreshes
/// never get accidentally committed by `git add .` or block `git merge`.
fn ensure_git_info_exclude(workspace: &Path) -> Result<()> {
    let git_dir = workspace.join(".git");
    if !git_dir.is_dir() {
        return Ok(());
    }
    let info_dir = git_dir.join("info");
    fs::create_dir_all(&info_dir)?;
    let exclude_path = info_dir.join("exclude");
    let existing = if exclude_path.exists() {
        fs::read_to_string(&exclude_path)?
    } else {
        String::new()
    };
    let entry = ".vigill/active_handoff.md";
    if existing.lines().any(|line| line.trim() == entry) {
        return Ok(());
    }
    let mut file = OpenOptions::new()
        .create(true)
        .append(true)
        .open(&exclude_path)?;
    if !existing.is_empty() && !existing.ends_with('\n') {
        writeln!(file)?;
    }
    writeln!(file, "{entry}")?;
    Ok(())
}

/// Idempotently installs the compact Vigill pointer shim into `<workspace>/AGENTS.md` (or target file).
///
/// # Errors
///
/// Returns [`VigillError::Io`] on filesystem failure.
pub fn install_harness_pointer(target_file: &Path) -> Result<bool> {
    upsert_marked_block(target_file, POINTER_BLOCK)
}

fn upsert_marked_block(target_file: &Path, block: &str) -> Result<bool> {
    if let Some(parent) = target_file.parent() {
        fs::create_dir_all(parent)?;
    }
    let existing = if target_file.exists() {
        fs::read_to_string(target_file)?
    } else {
        String::new()
    };

    let found_span = existing
        .find(POINTER_START)
        .zip(existing.find(POINTER_END))
        .filter(|(s, e)| s < e)
        .map(|(s, e)| (s, e + POINTER_END.len()));
    if let Some((start, end_after)) = found_span {
        let current_slice = &existing[start..end_after];
        if current_slice == block {
            return Ok(false);
        }
        let mut updated = String::with_capacity(existing.len() + 64);
        updated.push_str(&existing[..start]);
        updated.push_str(block);
        updated.push_str(&existing[end_after..]);
        fs::write(target_file, updated)?;
        return Ok(true);
    }

    let mut updated = existing;
    if !updated.is_empty() && !updated.ends_with('\n') {
        updated.push('\n');
    }
    if !updated.is_empty() {
        updated.push('\n');
    }
    updated.push_str(block);
    updated.push('\n');
    fs::write(target_file, updated)?;
    Ok(true)
}

/// Non-destructively installs `post-merge` and `post-checkout` Git hooks that run `vigill sync` automatically.
///
/// # Errors
///
/// Returns [`VigillError::Io`] on filesystem write or permission failure.
pub fn install_git_hooks(workspace: &Path) -> Result<usize> {
    let hooks_dir = workspace.join(".git").join("hooks");
    if !hooks_dir.exists() {
        return Ok(0);
    }
    ensure_git_info_exclude(workspace)?;

    let mut installed = 0usize;
    for hook_name in ["post-merge", "post-checkout"] {
        let hook_path = hooks_dir.join(hook_name);
        let existing = if hook_path.exists() {
            fs::read_to_string(&hook_path)?
        } else {
            String::new()
        };
        if existing.contains(HOOK_MARKER) {
            continue;
        }
        let mut file = OpenOptions::new()
            .create(true)
            .append(true)
            .open(&hook_path)?;
        if existing.is_empty() {
            writeln!(file, "#!/bin/sh")?;
        }
        writeln!(
            file,
            "\n{HOOK_MARKER}\nif command -v vigill >/dev/null 2>&1; then\n  vigill sync >/dev/null 2>&1 || true\nfi"
        )?;

        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let perms = fs::Permissions::from_mode(0o755);
            fs::set_permissions(&hook_path, perms)?;
        }
        installed += 1;
    }

    Ok(installed)
}

fn strip_marked_block(existing: &str, start_marker: &str, end_marker: &str) -> Option<String> {
    let start = existing.find(start_marker)?;
    let end = existing.find(end_marker)?;
    if start >= end {
        return None;
    }
    let after_end = end + end_marker.len();
    let before = existing[..start].trim_end_matches('\n');
    let after = existing[after_end..].trim_start_matches('\n');
    let merged = match (before.is_empty(), after.is_empty()) {
        (true, true) => String::new(),
        (true, false) => format!("{after}\n"),
        (false, true) => format!("{before}\n"),
        (false, false) => format!("{before}\n\n{after}\n"),
    };
    Some(merged)
}

/// Removes the Vigill pointer block from `target_file`.
///
/// Preserves symlinks and unrelated user content; deletes the file only when it is a regular
/// file that becomes empty/whitespace after removing the pointer block.
///
/// # Errors
///
/// Returns [`VigillError::Io`] on filesystem failure.
pub fn uninstall_harness_pointer(target_file: &Path) -> Result<bool> {
    let Ok(meta) = fs::symlink_metadata(target_file) else {
        return Ok(false);
    };
    let is_symlink = meta.file_type().is_symlink();
    let mut current = fs::read_to_string(target_file)?;
    let mut changed = false;

    while let Some(next) = strip_marked_block(&current, POINTER_START, POINTER_END) {
        current = next;
        changed = true;
    }

    if !changed {
        return Ok(false);
    }

    if current.trim().is_empty() && !is_symlink {
        fs::remove_file(target_file)?;
    } else {
        fs::write(target_file, current)?;
    }
    Ok(true)
}

fn strip_vigill_hook_block(existing: &str) -> (String, bool) {
    let mut out = Vec::new();
    let lines: Vec<&str> = existing.lines().collect();
    let mut i = 0usize;
    let mut changed = false;

    while i < lines.len() {
        let trimmed = lines[i].trim();
        if trimmed == HOOK_MARKER {
            changed = true;
            i += 1;
            // Consume the generated `if command -v ...; then ... fi` wrapper block.
            let mut inside_if = false;
            while i < lines.len() {
                let lt = lines[i].trim();
                if lt.starts_with("if command -v vigill") {
                    inside_if = true;
                    i += 1;
                    continue;
                }
                if inside_if {
                    i += 1;
                    if lt == "fi" {
                        break;
                    }
                    continue;
                }
                break;
            }
            continue;
        }
        out.push(lines[i]);
        i += 1;
    }

    if !changed {
        return (existing.to_owned(), false);
    }
    let joined = out.join("\n");
    let cleaned = joined.trim().to_owned();
    if cleaned.is_empty() {
        (String::new(), true)
    } else {
        (format!("{cleaned}\n"), true)
    }
}

/// Removes Vigill auto-sync blocks from `post-merge` and `post-checkout`
/// Git hooks and removes `.vigill/active_handoff.md` from `.git/info/exclude`.
///
/// Custom hook logic in the same file is preserved. Hook files left empty (or with only
/// `#!/bin/sh`) are deleted cleanly.
///
/// # Errors
///
/// Returns [`VigillError::Io`] on filesystem failure.
pub fn uninstall_git_hooks(workspace: &Path) -> Result<usize> {
    let mut cleaned_count = 0usize;
    let hooks_dir = workspace.join(".git").join("hooks");
    if hooks_dir.is_dir() {
        for hook_name in ["post-merge", "post-checkout"] {
            let hook_path = hooks_dir.join(hook_name);
            if !hook_path.exists() {
                continue;
            }
            let existing = fs::read_to_string(&hook_path)?;
            let (updated, changed) = strip_vigill_hook_block(&existing);
            if !changed {
                continue;
            }
            let meaningful = updated.trim();
            if meaningful.is_empty()
                || meaningful == "#!/bin/sh"
                || meaningful == "#!/usr/bin/env sh"
            {
                fs::remove_file(&hook_path)?;
            } else {
                fs::write(&hook_path, updated)?;
            }
            cleaned_count += 1;
        }
    }

    let exclude_path = workspace.join(".git").join("info").join("exclude");
    if exclude_path.exists() {
        let existing = fs::read_to_string(&exclude_path)?;
        let kept: Vec<&str> = existing
            .lines()
            .filter(|l| l.trim() != ".vigill/active_handoff.md")
            .collect();
        if kept.len() != existing.lines().count() {
            let next = if kept.is_empty() {
                String::new()
            } else {
                format!("{}\n", kept.join("\n"))
            };
            fs::write(&exclude_path, next)?;
        }
    }

    Ok(cleaned_count)
}

/// Checks whether `workspace` contains any Vigill pointer, hook, or `.vigill/` directory.
#[must_use]
pub fn detect_repo_vigill_artifacts(workspace: &Path) -> bool {
    if workspace.join(".vigill").exists() {
        return true;
    }
    if let Ok(raw) = fs::read_to_string(workspace.join("AGENTS.md"))
        && raw.contains(POINTER_START)
    {
        return true;
    }
    for hook_name in ["post-merge", "post-checkout"] {
        let p = workspace.join(".git").join("hooks").join(hook_name);
        if let Ok(raw) = fs::read_to_string(p)
            && raw.contains(HOOK_MARKER)
        {
            return true;
        }
    }
    false
}

/// Removes Vigill's `AGENTS.md` pointer block, Git auto-sync hook blocks, `.git/info/exclude`
/// entry, and `<workspace>/.vigill/` directory from `workspace`.
///
/// # Errors
///
/// Returns [`VigillError::Io`] on filesystem failure.
pub fn uninstall_repo_artifacts(workspace: &Path) -> Result<RepoUninstallReport> {
    let pointer_removed = uninstall_harness_pointer(&workspace.join("AGENTS.md"))?;
    let hooks_cleaned = uninstall_git_hooks(workspace)?;
    let vigill_dir = workspace.join(".vigill");
    let vigill_dir_removed = if vigill_dir.exists() {
        fs::remove_dir_all(&vigill_dir)?;
        true
    } else {
        false
    };
    Ok(RepoUninstallReport {
        pointer_removed,
        hooks_cleaned,
        vigill_dir_removed,
    })
}

/// Vendor-aware signal extraction covering Claude Code, Codex CLI, Antigravity, Gemini CLI, and generic JSONL.
fn extract_vendor_signals(val: &Value, harness: HarnessKind) -> Vec<ExtractedSignal> {
    let mut out = Vec::new();

    match harness {
        HarnessKind::ClaudeCode => {
            extract_claude_code_record(val, &mut out);
        }
        HarnessKind::Codex => {
            extract_codex_record(val, &mut out);
        }
        HarnessKind::Antigravity | HarnessKind::GeminiCli => {
            extract_antigravity_record(val, &mut out);
        }
        HarnessKind::Cursor | HarnessKind::Windsurf => {
            extract_cursor_windsurf_record(val, harness, &mut out);
        }
        HarnessKind::Copilot | HarnessKind::OpenCode | HarnessKind::Generic => {}
    }

    // Always fall back to generic normalized schema if vendor adapter found nothing.
    if out.is_empty()
        && let Some(sig) = extract_generic_signal(val)
    {
        out.push(sig);
    }
    out
}

/// Parses Cursor Composer/Agent and Windsurf Cascade JSONL transcript records.
fn extract_cursor_windsurf_record(
    val: &Value,
    harness: HarnessKind,
    out: &mut Vec<ExtractedSignal>,
) {
    let tag = if harness == HarnessKind::Windsurf {
        "windsurf"
    } else {
        "cursor"
    };
    let label = if harness == HarnessKind::Windsurf {
        "Windsurf"
    } else {
        "Cursor"
    };

    // Tool/command failure payloads (Cursor `toolResult` / Windsurf `toolOutput` / `stepType`).
    let is_failed = val
        .get("status")
        .and_then(Value::as_str)
        .is_some_and(|s| s.eq_ignore_ascii_case("error") || s.eq_ignore_ascii_case("failed"))
        || val.get("isError").and_then(Value::as_bool).unwrap_or(false)
        || val
            .get("exitCode")
            .and_then(Value::as_i64)
            .is_some_and(|c| c != 0);

    if is_failed {
        let detail = val
            .get("error")
            .and_then(Value::as_str)
            .or_else(|| val.get("toolOutput").and_then(Value::as_str))
            .or_else(|| val.get("toolResult").and_then(Value::as_str))
            .or_else(|| val.get("output").and_then(Value::as_str))
            .unwrap_or("")
            .trim();
        if !detail.is_empty() {
            out.push(ExtractedSignal {
                kind: MemoryKind::DeadEnd,
                tier: TrustTier::T1VerifiedExecution,
                title: format!("Failed {label} tool: {}", summarize_line(detail, 74)),
                body: detail.to_owned(),
                tags: vec!["tap".to_owned(), tag.to_owned(), "dead_end".to_owned()],
            });
        }
    }

    // User directives inside Cursor/Windsurf prompt turns.
    let role = val.get("role").and_then(Value::as_str).unwrap_or("");
    if role.eq_ignore_ascii_case("user")
        && let Some(text) = val
            .get("text")
            .and_then(Value::as_str)
            .or_else(|| val.get("content").and_then(Value::as_str))
            .or_else(|| val.get("prompt").and_then(Value::as_str))
        && let Some(sig) = extract_user_directive(text, tag)
    {
        out.push(sig);
    }
}

/// Parses Claude Code's nested `~/.claude/projects/<slug>/*.jsonl` format:
/// `{"type":"user","message":{"role":"user","content":[{"type":"tool_result","is_error":true,"content":"..."}]}}`
fn extract_claude_code_record(val: &Value, out: &mut Vec<ExtractedSignal>) {
    let Some(msg) = val.get("message") else {
        return;
    };
    let role = msg.get("role").and_then(Value::as_str).unwrap_or("");
    match msg.get("content") {
        Some(Value::String(text)) if role.eq_ignore_ascii_case("user") => {
            if let Some(sig) = extract_user_directive(text, "claude_code") {
                out.push(sig);
            }
        }
        Some(Value::Array(blocks)) => {
            for block in blocks {
                let btype = block.get("type").and_then(Value::as_str).unwrap_or("");
                if btype == "tool_result"
                    && block
                        .get("is_error")
                        .and_then(Value::as_bool)
                        .unwrap_or(false)
                {
                    let detail = block
                        .get("content")
                        .and_then(Value::as_str)
                        .unwrap_or("")
                        .trim();
                    if !detail.is_empty() {
                        out.push(ExtractedSignal {
                            kind: MemoryKind::DeadEnd,
                            tier: TrustTier::T1VerifiedExecution,
                            title: format!("Failed Claude tool: {}", summarize_line(detail, 76)),
                            body: detail.to_owned(),
                            tags: vec![
                                "tap".to_owned(),
                                "claude_code".to_owned(),
                                "dead_end".to_owned(),
                            ],
                        });
                    }
                } else if btype == "text"
                    && role.eq_ignore_ascii_case("user")
                    && let Some(text) = block.get("text").and_then(Value::as_str)
                    && let Some(sig) = extract_user_directive(text, "claude_code")
                {
                    out.push(sig);
                }
            }
        }
        _ => {}
    }
}

/// Parses `OpenAI` Codex CLI `~/.codex/sessions/.../*.jsonl` format:
/// - `{"type":"response_item","payload":{"type":"function_call_output","output":"Exit code: 1\n..."}}`
/// - `{"type":"event_msg","payload":{"type":"user_message","message":"..."}}`
fn extract_codex_record(val: &Value, out: &mut Vec<ExtractedSignal>) {
    let rec_type = val.get("type").and_then(Value::as_str).unwrap_or("");
    let Some(payload) = val.get("payload") else {
        return;
    };
    let ptype = payload.get("type").and_then(Value::as_str).unwrap_or("");

    if rec_type == "response_item" && ptype == "function_call_output" {
        let output = payload
            .get("output")
            .and_then(Value::as_str)
            .unwrap_or("")
            .trim();
        let failed = output.contains("Exit code: ") && !output.contains("Exit code: 0")
            || output.to_ascii_lowercase().starts_with("error:");
        if failed && !output.is_empty() && !is_transient_shell_noise(output) {
            out.push(ExtractedSignal {
                kind: MemoryKind::DeadEnd,
                tier: TrustTier::T1VerifiedExecution,
                title: format!("Failed Codex command: {}", summarize_line(output, 74)),
                body: output.to_owned(),
                tags: vec!["tap".to_owned(), "codex".to_owned(), "dead_end".to_owned()],
            });
        }
    } else if rec_type == "event_msg"
        && ptype == "user_message"
        && let Some(msg) = payload.get("message").and_then(Value::as_str)
        && let Some(sig) = extract_user_directive(msg, "codex")
    {
        out.push(sig);
    }
}

/// Parses Google Antigravity / Gemini CLI transcript JSONL records:
/// - `{"event":"tool_response","tool":"run_command","status":"error","output":"..."}`
/// - `{"tool_name":"run_command","exit_code":1,"stderr":"..."}`
/// - `{"event":"user_request","content":"..."}`
fn extract_antigravity_record(val: &Value, out: &mut Vec<ExtractedSignal>) {
    let event = val.get("event").and_then(Value::as_str).unwrap_or("");
    if event == "tool_response"
        && val
            .get("status")
            .and_then(Value::as_str)
            .is_some_and(|s| s.eq_ignore_ascii_case("error") || s.eq_ignore_ascii_case("failed"))
    {
        let tool = val
            .get("tool")
            .or_else(|| val.get("tool_name"))
            .and_then(Value::as_str)
            .unwrap_or("tool");
        let detail = val
            .get("output")
            .or_else(|| val.get("stderr"))
            .or_else(|| val.get("error"))
            .and_then(Value::as_str)
            .unwrap_or("")
            .trim();
        if !detail.is_empty() && !is_transient_shell_noise(detail) {
            out.push(ExtractedSignal {
                kind: MemoryKind::DeadEnd,
                tier: TrustTier::T1VerifiedExecution,
                title: format!("Failed {tool}: {}", summarize_line(detail, 78)),
                body: detail.to_owned(),
                tags: vec![
                    "tap".to_owned(),
                    "antigravity".to_owned(),
                    "dead_end".to_owned(),
                ],
            });
        }
        return;
    }

    if event == "user_request"
        && let Some(text) = val
            .get("content")
            .or_else(|| val.get("text"))
            .and_then(Value::as_str)
        && let Some(sig) = extract_user_directive(text, "antigravity")
    {
        out.push(sig);
        return;
    }

    // Real Antigravity CLI (`agy`) `transcript.jsonl` envelopes.
    let rec_type = val.get("type").and_then(Value::as_str).unwrap_or("");
    if rec_type == "USER_INPUT"
        && let Some(raw) = val.get("content").and_then(Value::as_str)
    {
        let cleaned = strip_agy_user_request_tags(raw);
        if let Some(sig) = extract_user_directive(cleaned, "antigravity") {
            out.push(sig);
        }
    } else if rec_type == "GENERIC"
        && let Some(content) = val.get("content").and_then(Value::as_str)
        && let Some((code, detail)) = parse_agy_nonzero_exit(content)
        && !is_transient_shell_noise(detail)
        && code != 127
    {
        out.push(ExtractedSignal {
            kind: MemoryKind::DeadEnd,
            tier: TrustTier::T1VerifiedExecution,
            title: format!(
                "Failed agy command (exit {code}): {}",
                summarize_line(detail, 64)
            ),
            body: detail.to_owned(),
            tags: vec![
                "tap".to_owned(),
                "antigravity".to_owned(),
                "dead_end".to_owned(),
            ],
        });
    }
}

/// Filters trivial transient shell probes (e.g. `which: no npx`, `command not found`,
/// single-line `ls:` typos) from polluting `T1` `DeadEnd` memory while preserving real
/// technical, build, linker, test, and runtime failures.
fn is_transient_shell_noise(output: &str) -> bool {
    let lower = output.trim().to_ascii_lowercase();
    if lower.is_empty() {
        return true;
    }

    const REAL_ERROR_MARKERS: &[&str] = &[
        "error[e",
        "failed",
        "panic",
        "linker",
        "sqlite_",
        "typeerror",
        "referenceerror",
        "syntaxerror",
        "assertion",
        "traceback",
        "exception",
        "cannot find module",
        "compilation",
        "segfault",
        "permission denied",
        "conflict",
        "rejected",
    ];
    if REAL_ERROR_MARKERS.iter().any(|m| lower.contains(m)) {
        return false;
    }

    if lower.contains("which: no ")
        || lower.contains("command not found")
        || lower.contains("not recognized as an internal or external command")
        || lower.contains("exit code: 127")
        || lower.contains("exit status 127")
        || lower.contains("broken pipe")
        || lower.contains("sigpipe")
    {
        return true;
    }

    let line_count = lower.lines().filter(|l| !l.trim().is_empty()).count();
    line_count <= 2
        && (lower.contains("no such file or directory")
            || lower.contains("cannot access")
            || lower.starts_with("ls:"))
}

fn strip_agy_user_request_tags(raw: &str) -> &str {
    let trimmed = raw.trim();
    let without_open = trimmed
        .strip_prefix("<USER_REQUEST>")
        .map_or(trimmed, str::trim);
    if let Some((inner, _)) = without_open.split_once("</USER_REQUEST>") {
        return inner.trim();
    }
    if let Some((inner, _)) = without_open.split_once("<ADDITIONAL_METADATA>") {
        return inner.trim();
    }
    without_open
}

fn parse_agy_nonzero_exit(content: &str) -> Option<(i64, &str)> {
    const MARKER: &str = "Command exited with code ";
    let after_marker = content.split_once(MARKER)?.1;
    let code_token: String = after_marker
        .chars()
        .take_while(|c| c.is_ascii_digit() || *c == '-')
        .collect();
    let code: i64 = code_token.parse().ok()?;
    if code == 0 {
        return None;
    }
    let detail = after_marker
        .split_once("Command output:")
        .map_or("", |(_, rest)| rest)
        .trim();
    if detail.is_empty() {
        return None;
    }
    Some((code, detail))
}

fn extract_generic_signal(val: &Value) -> Option<ExtractedSignal> {
    let is_error = val
        .get("is_error")
        .and_then(Value::as_bool)
        .unwrap_or(false)
        || val
            .get("exit_code")
            .and_then(Value::as_i64)
            .is_some_and(|code| code != 0)
        || val.get("type").and_then(Value::as_str) == Some("tool_error");

    if is_error {
        let cmd = val
            .get("tool")
            .or_else(|| val.get("tool_name"))
            .or_else(|| val.get("command"))
            .and_then(Value::as_str)
            .unwrap_or("tool");
        let detail = val
            .get("error")
            .or_else(|| val.get("content"))
            .or_else(|| val.get("stderr"))
            .and_then(Value::as_str)?
            .trim();
        if detail.is_empty() || is_transient_shell_noise(detail) {
            return None;
        }
        return Some(ExtractedSignal {
            kind: MemoryKind::DeadEnd,
            tier: TrustTier::T1VerifiedExecution,
            title: format!("Failed {cmd}: {}", summarize_line(detail, 80)),
            body: detail.to_owned(),
            tags: vec!["tap".to_owned(), "dead_end".to_owned()],
        });
    }

    let role = val.get("role").and_then(Value::as_str).unwrap_or("");
    if role.eq_ignore_ascii_case("user") {
        let text = val
            .get("content")
            .or_else(|| val.get("text"))
            .and_then(Value::as_str)?;
        return extract_user_directive(text, "generic");
    }

    None
}

fn extract_user_directive(raw: &str, source_tag: &str) -> Option<ExtractedSignal> {
    let text = raw.trim();
    if text.is_empty() {
        return None;
    }
    // Never self-tap Vigill's own internal prompts or pointer blocks.
    if text.starts_with("You are Vigill Dream,")
        || text.contains("Consolidate these active memories:")
        || text.contains(POINTER_START)
    {
        return None;
    }
    let lower = text.to_ascii_lowercase();
    let is_explicit = lower.contains("remember that ")
        || lower.contains("always use ")
        || lower.contains("never use ")
        || lower.contains("don't use ")
        || lower.contains("do not use ")
        || lower.starts_with("correction:");
    if !is_explicit {
        return None;
    }
    let kind = if lower.contains("prefer") || lower.contains("always use ") {
        MemoryKind::Preference
    } else {
        MemoryKind::Fact
    };
    Some(ExtractedSignal {
        kind,
        tier: TrustTier::T2AgentObservation,
        title: summarize_line(text, 96),
        body: text.to_owned(),
        tags: vec![
            "tap".to_owned(),
            source_tag.to_owned(),
            "user_correction".to_owned(),
        ],
    })
}

fn summarize_line(text: &str, max_chars: usize) -> String {
    let first = text.lines().next().unwrap_or(text).trim();
    let mut out: String = first.chars().take(max_chars).collect();
    if first.chars().count() > max_chars {
        out.push_str("...");
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::ledger::RecallQuery;
    use tempfile::tempdir;

    #[test]
    fn incremental_tap_never_duplicates_already_ingested_lines() {
        let store = tempdir().expect("store");
        let work = tempdir().expect("work");
        let transcript = work.path().join("claude_session.jsonl");
        fs::write(
            &transcript,
            "{\"type\":\"tool_error\",\"tool\":\"cargo test\",\"exit_code\":1,\"stderr\":\"pgbouncer rejected session advisory lock\"}\n",
        )
        .expect("write initial");

        let mut ledger = MemoryLedger::open(store.path()).expect("open");
        let repo = RepoId::new("git:github.com/acme/web").expect("repo");
        let branch = BranchName::new("main").expect("branch");

        let first = ingest_transcript_jsonl(
            &mut ledger,
            &transcript,
            HarnessKind::ClaudeCode,
            &repo,
            &branch,
        )
        .expect("first tap");
        assert_eq!(first.capsules_ingested, 1);

        let second = ingest_transcript_jsonl(
            &mut ledger,
            &transcript,
            HarnessKind::ClaudeCode,
            &repo,
            &branch,
        )
        .expect("second tap");
        assert_eq!(second.lines_scanned, 0);
        assert_eq!(second.capsules_ingested, 0);

        let mut f = OpenOptions::new()
            .append(true)
            .open(&transcript)
            .expect("open");
        writeln!(
            f,
            "{{\"role\":\"user\",\"content\":\"Remember that we always use pnpm in this repo.\"}}"
        )
        .expect("append");
        let third = ingest_transcript_jsonl(
            &mut ledger,
            &transcript,
            HarnessKind::ClaudeCode,
            &repo,
            &branch,
        )
        .expect("third tap");
        assert_eq!(third.lines_scanned, 1);
        assert_eq!(third.capsules_ingested, 1);

        let hits = ledger
            .recall(&RecallQuery {
                workspace: work.path(),
                repo_id: &repo,
                branch: &branch,
                query: "pgbouncer",
                limit: 5,
                include_orphaned: false,
                include_cross_repo: false,
            })
            .expect("recall");
        assert_eq!(hits.len(), 1);
    }

    #[test]
    fn real_vendor_transcript_adapters_parse_claude_codex_and_antigravity_envelopes() {
        let store = tempdir().expect("store");
        let work = tempdir().expect("work");
        let mut ledger = MemoryLedger::open(store.path()).expect("open");
        let repo = RepoId::new("git:github.com/acme/poly").expect("repo");
        let main = BranchName::new("main").expect("main");

        // 1. Claude Code real nested message.content[] tool_result + text envelope
        let cc_log = work.path().join("cc.jsonl");
        fs::write(
            &cc_log,
            "{\"sessionId\":\"cc-42\",\"type\":\"user\",\"message\":{\"role\":\"user\",\"content\":[{\"type\":\"tool_result\",\"is_error\":true,\"content\":\"ECONNREFUSED redis:6379\"},{\"type\":\"text\",\"text\":\"Correction: always use valkey instead of redis\"}]}}\n",
        )
        .expect("cc");
        let cc_sum =
            ingest_transcript_jsonl(&mut ledger, &cc_log, HarnessKind::ClaudeCode, &repo, &main)
                .expect("cc tap");
        assert_eq!(cc_sum.capsules_ingested, 2);

        // 2. Codex CLI real response_item + event_msg envelope
        let cdx_log = work.path().join("codex.jsonl");
        fs::write(
            &cdx_log,
            concat!(
                "{\"type\":\"response_item\",\"payload\":{\"type\":\"function_call_output\",\"output\":\"Exit code: 2\\nmypy type mismatch in payments.py\"}}\n",
                "{\"type\":\"event_msg\",\"payload\":{\"type\":\"user_message\",\"message\":\"Never use pip directly; always use uv\"}}\n"
            ),
        )
        .expect("codex");
        let cdx_sum =
            ingest_transcript_jsonl(&mut ledger, &cdx_log, HarnessKind::Codex, &repo, &main)
                .expect("codex tap");
        assert_eq!(cdx_sum.capsules_ingested, 2);

        // 3. Antigravity real tool_response + user_request envelope
        let agy_log = work.path().join("agy.jsonl");
        fs::write(
            &agy_log,
            concat!(
                "{\"event\":\"tool_response\",\"tool\":\"run_command\",\"status\":\"error\",\"output\":\"wasm-bindgen ABI mismatch\"}\n",
                "{\"event\":\"user_request\",\"content\":\"Remember that we always use cargo nextest for integration tests\"}\n"
            ),
        )
        .expect("agy");
        let agy_sum = ingest_transcript_jsonl(
            &mut ledger,
            &agy_log,
            HarnessKind::Antigravity,
            &repo,
            &main,
        )
        .expect("agy tap");
        assert_eq!(agy_sum.capsules_ingested, 2);

        assert_eq!(
            ledger.list_active(&repo, &main, false).expect("all").len(),
            6
        );
    }

    #[test]
    fn setup_harnesses_registers_all_five_configs_idempotently_and_preserves_toml_comments() {
        let home = tempdir().expect("home");
        // Simulate existing Claude, Codex (with comments!), Antigravity, Cursor, and OpenCode installs.
        fs::create_dir_all(home.path().join(".claude")).expect("claude");
        fs::create_dir_all(home.path().join(".codex")).expect("codex");
        fs::write(
            home.path().join(".codex/config.toml"),
            "# My custom Codex settings\nmodel = \"gpt-5.4\"\n",
        )
        .expect("codex toml");
        fs::create_dir_all(home.path().join(".gemini")).expect("gemini");
        fs::create_dir_all(home.path().join(".cursor")).expect("cursor");
        fs::create_dir_all(home.path().join(".config/opencode")).expect("opencode");

        let first = setup_harnesses(home.path(), "vigill", &[]).expect("setup 1");
        assert_eq!(first.len(), 5);
        assert!(first.iter().all(|e| e.changed));

        // Codex comment and model preserved!
        let codex_toml =
            fs::read_to_string(home.path().join(".codex/config.toml")).expect("read toml");
        assert!(codex_toml.contains("# My custom Codex settings"));
        assert!(codex_toml.contains("model = \"gpt-5.4\""));
        assert!(codex_toml.contains("[mcp_servers.vigill]"));

        // Second run is strictly idempotent (zero changes; Antigravity plugin creation did not add a phantom entry).
        let second = setup_harnesses(home.path(), "vigill", &[]).expect("setup 2");
        assert_eq!(second.len(), 5);
        assert!(second.iter().all(|e| !e.changed));
    }

    #[test]
    fn install_harness_pointer_is_idempotent() {
        let dir = tempdir().expect("dir");
        let agents_md = dir.path().join("AGENTS.md");
        assert!(install_harness_pointer(&agents_md).expect("first install"));
        assert!(!install_harness_pointer(&agents_md).expect("second install is noop"));
        let content = fs::read_to_string(&agents_md).expect("read");
        assert_eq!(content.matches(POINTER_START).count(), 1);
    }

    #[test]
    fn cursor_and_windsurf_transcript_adapters_and_setup_work() {
        let store = tempdir().expect("store");
        let home = tempdir().expect("home");
        let ws = home.path().join("payments-core");
        fs::create_dir_all(&ws).expect("ws");

        let cursor_dir = home.path().join(".cursor/projects/payments-core");
        fs::create_dir_all(&cursor_dir).expect("cursor dir");
        fs::write(
            cursor_dir.join("composer.jsonl"),
            "{\"status\":\"error\",\"toolResult\":\"cursor cargo check failed on borrow lifetime\"}\n",
        )
        .expect("write cursor");

        let windsurf_dir = home.path().join(".codeium/windsurf/cascade/payments-core");
        fs::create_dir_all(&windsurf_dir).expect("windsurf dir");
        fs::write(
            windsurf_dir.join("cascade.jsonl"),
            "{\"exitCode\":1,\"toolOutput\":\"windsurf migration rejected duplicate index\"}\n",
        )
        .expect("write windsurf");

        let mut ledger = MemoryLedger::open(store.path()).expect("open");
        let repo = RepoId::new("git:github.com/acme/payments-core").expect("repo");
        let main = BranchName::new("main").expect("branch");

        let summary =
            auto_tap_under_home(&mut ledger, home.path(), &ws, &repo, &main).expect("tap");
        assert_eq!(summary.files_scanned, 2);
        assert_eq!(summary.capsules_ingested, 2);

        let setup =
            setup_harnesses(home.path(), "vigill", &[HarnessKind::Windsurf]).expect("setup");
        assert_eq!(setup.len(), 1);
        assert!(setup[0].changed);
        assert!(
            home.path()
                .join(".codeium/windsurf/mcp_config.json")
                .exists()
        );
    }

    #[test]
    fn agy_cli_empty_mcp_config_and_transcript_discovery_work() {
        let store = tempdir().expect("store");
        let home = tempdir().expect("home");
        let ws = home.path().join("checkout-svc");
        fs::create_dir_all(&ws).expect("ws");

        // Simulate fresh `agy` CLI with 0-byte `~/.gemini/config/mcp_config.json`.
        let cfg_dir = home.path().join(".gemini/config");
        fs::create_dir_all(&cfg_dir).expect("cfg dir");
        fs::write(cfg_dir.join("mcp_config.json"), "").expect("empty mcp json");
        fs::create_dir_all(home.path().join(".gemini/antigravity-cli")).expect("agy cli dir");

        let setup = setup_harnesses(home.path(), "vigill", &[]).expect("setup");
        assert_eq!(setup.len(), 2);
        assert!(setup.iter().all(|e| e.changed));
        let cli_cfg = fs::read_to_string(cfg_dir.join("mcp_config.json")).expect("read cli cfg");
        assert!(cli_cfg.contains("\"vigill\""));

        // Second run is idempotent.
        let setup2 = setup_harnesses(home.path(), "vigill", &[]).expect("setup2");
        assert_eq!(setup2.len(), 2);
        assert!(setup2.iter().all(|e| !e.changed));

        // Simulate real `agy` CLI UUID transcript directory (depth 5 below brain/).
        let logs = home
            .path()
            .join(".gemini/antigravity-cli/brain/11111111-2222-3333-4444-555555555555/.system_generated/logs");
        fs::create_dir_all(&logs).expect("logs");
        let lines = concat!(
            "{\"type\":\"USER_INPUT\",\"content\":\"<USER_REQUEST>\\nRemember that checkout-svc always uses idempotency keys.\\n</USER_REQUEST>\\n<ADDITIONAL_METADATA>x</ADDITIONAL_METADATA>\"}\n",
            "{\"type\":\"GENERIC\",\"content\":\"Command exited with code 0.\\n\\nCommand output:\\nall good\"}\n",
            "{\"type\":\"GENERIC\",\"content\":\"Command exited with code 101.\\n\\nCommand output:\\nerror: pgbouncer prepared stmt failed in checkout-svc\"}\n"
        );
        fs::write(logs.join("transcript.jsonl"), lines).expect("write transcript");
        // Duplicate full log must be skipped.
        fs::write(logs.join("transcript_full.jsonl"), lines).expect("write full transcript");

        let mut ledger = MemoryLedger::open(store.path()).expect("open");
        let repo = RepoId::new("git:github.com/acme/checkout-svc").expect("repo");
        let main = BranchName::new("main").expect("branch");

        let sum = auto_tap_under_home(&mut ledger, home.path(), &ws, &repo, &main).expect("tap");
        assert_eq!(sum.files_scanned, 1);
        assert_eq!(sum.capsules_ingested, 2);
    }

    #[test]
    fn self_tap_guard_skips_dream_prompts_and_pointer_blocks() {
        let dream_prompt = "You are Vigill Dream, a careful sleep-time memory consolidation engine.\nRemember that pnpm is used.\nConsolidate these active memories: []";
        assert!(extract_user_directive(dream_prompt, "agy").is_none());
        let pointer = format!("hello\n{POINTER_BLOCK}");
        assert!(extract_user_directive(&pointer, "claude").is_none());
    }

    #[test]
    fn setup_harnesses_installs_global_first_prompt_rules_and_removes_legacy_hooks() {
        let home = tempdir().expect("home");
        fs::create_dir_all(home.path().join(".claude")).expect("claude");
        fs::write(
            home.path().join(".claude/settings.json"),
            r#"{"hooks":{"SessionStart":[{"hooks":[{"type":"command","command":"impeccable hook","timeout":5}]},{"hooks":[{"type":"command","command":"/usr/local/bin/vigill hook claude","timeout":5}]}]}}"#,
        )
        .expect("write claude settings");
        fs::create_dir_all(home.path().join(".codex")).expect("codex");
        fs::create_dir_all(home.path().join(".cursor")).expect("cursor");
        let legacy_plugin = home.path().join(".gemini/config/plugins/vigill");
        fs::create_dir_all(&legacy_plugin).expect("legacy plugin");
        fs::write(legacy_plugin.join("hooks.json"), "{}").expect("legacy hook");
        fs::create_dir_all(home.path().join(".gemini/antigravity-cli")).expect("agy cli");

        let _ = setup_harnesses(home.path(), "/usr/local/bin/vigill", &[]).expect("setup 1");

        // Antigravity plugin: rule present, legacy hooks.json removed
        assert!(legacy_plugin.join("plugin.json").exists());
        assert!(legacy_plugin.join("rules/AGENTS.md").exists());
        assert!(!legacy_plugin.join("hooks.json").exists());
        assert!(!legacy_plugin.join("mcp_config.json").exists());

        // Claude Code rule installed, legacy vigill hook removed while impeccable preserved
        assert!(home.path().join(".claude/CLAUDE.md").exists());
        let settings =
            fs::read_to_string(home.path().join(".claude/settings.json")).expect("settings");
        assert!(settings.contains("impeccable hook"));
        assert!(!settings.contains("hook claude"));

        // Codex & Cursor global rules installed
        assert!(home.path().join(".codex/AGENTS.md").exists());
        let cursor_rule =
            fs::read_to_string(home.path().join(".cursor/rules/vigill.mdc")).expect("cursor rule");
        assert!(cursor_rule.contains("alwaysApply: true"));
        assert!(cursor_rule.contains("vigill_map"));
        assert!(cursor_rule.contains("vigill_find"));
        assert!(cursor_rule.contains("vigill_open"));
    }

    #[test]
    fn transient_shell_noise_filter_drops_probes_but_keeps_real_failures() {
        assert!(is_transient_shell_noise(
            "which: no npx in (/usr/local/bin:/usr/bin)"
        ));
        assert!(is_transient_shell_noise("bash: foobar: command not found"));
        assert!(is_transient_shell_noise(
            "ls: cannot access '/tmp/missing': No such file or directory"
        ));
        assert!(!is_transient_shell_noise(
            "error[E0308]: mismatched types\n  --> src/main.rs:10:5"
        ));
        assert!(!is_transient_shell_noise(
            "linker error: cannot find -lz\ncollect2: error: ld returned 1 exit status"
        ));
        assert!(!is_transient_shell_noise(
            "thread 'main' panicked at src/db.rs:42: SQLITE_BUSY"
        ));
    }

    #[test]
    fn auto_track_git_progress_baselines_then_records_new_commits_idempotently() {
        use std::process::Command;

        let store = tempdir().expect("store");
        let repo_dir = tempdir().expect("repo");
        let git = |args: &[&str]| {
            let status = Command::new("git")
                .args(args)
                .current_dir(repo_dir.path())
                .status()
                .expect("git");
            assert!(status.success(), "git {args:?} failed");
        };
        git(&["init", "-q", "-b", "main"]);
        git(&["config", "user.email", "dev@example.com"]);
        git(&["config", "user.name", "Dev"]);
        fs::write(repo_dir.path().join("README.md"), "init\n").expect("write");
        git(&["add", "."]);
        git(&["commit", "-q", "-m", "initial commit"]);

        let mut ledger = MemoryLedger::open(store.path()).expect("open");
        let ctx = detect_repo_context(repo_dir.path()).expect("ctx");

        // First call sets baseline cursor without importing history.
        assert_eq!(
            auto_track_git_progress(&mut ledger, repo_dir.path(), &ctx.repo_id, &ctx.branch)
                .expect("baseline"),
            0
        );
        assert!(
            ledger
                .list_active(&ctx.repo_id, &ctx.branch, false)
                .expect("list")
                .is_empty()
        );

        // Make two new commits -> records one compact progress capsule.
        fs::write(repo_dir.path().join("api.rs"), "pub fn v1() {}\n").expect("write api");
        git(&["add", "."]);
        git(&["commit", "-q", "-m", "add api v1"]);
        fs::write(repo_dir.path().join("api.rs"), "pub fn v2() {}\n").expect("write api v2");
        git(&["add", "."]);
        git(&["commit", "-q", "-m", "upgrade api to v2"]);

        assert_eq!(
            auto_track_git_progress(&mut ledger, repo_dir.path(), &ctx.repo_id, &ctx.branch)
                .expect("track"),
            1
        );
        let active = ledger
            .list_active(&ctx.repo_id, &ctx.branch, false)
            .expect("list");
        assert_eq!(active.len(), 1);
        assert!(active[0].title.contains("upgrade api to v2"));
        assert!(active[0].title.contains("+1 more commits"));
        assert!(active[0].body.contains("add api v1"));
        assert!(active[0].tags.iter().any(|t| t == "progress"));

        // Repeating with no new commits is strictly idempotent.
        assert_eq!(
            auto_track_git_progress(&mut ledger, repo_dir.path(), &ctx.repo_id, &ctx.branch)
                .expect("idempotent"),
            0
        );
    }

    #[test]
    fn detect_installed_harnesses_deduplicates_antigravity_and_ignores_missing_dirs() {
        let home = tempdir().expect("home");
        assert!(detect_installed_harnesses(home.path()).is_empty());

        fs::create_dir_all(home.path().join(".claude")).expect("claude");
        fs::create_dir_all(home.path().join(".gemini").join("antigravity-cli")).expect("ag cli");
        fs::create_dir_all(home.path().join(".gemini").join("antigravity")).expect("ag");
        fs::create_dir_all(home.path().join(".cursor")).expect("cursor");

        let found = detect_installed_harnesses(home.path());
        assert_eq!(
            found,
            vec![
                HarnessKind::ClaudeCode,
                HarnessKind::Antigravity,
                HarnessKind::Cursor
            ]
        );
    }

    #[test]
    fn uninstall_harnesses_and_repo_artifacts_preserve_unrelated_user_config_and_hooks() {
        let home = tempdir().expect("home");
        let ws = tempdir().expect("ws");

        fs::create_dir_all(home.path().join(".claude")).expect("claude");
        fs::write(
            home.path().join(".claude.json"),
            "{\"theme\":\"dark\",\"mcpServers\":{\"other\":{\"command\":\"other-mcp\"}}}\n",
        )
        .expect("claude.json");
        fs::write(
            home.path().join(".claude").join("CLAUDE.md"),
            "# My custom Claude rule\n",
        )
        .expect("claude.md");

        fs::create_dir_all(home.path().join(".codex")).expect("codex");
        fs::write(
            home.path().join(".codex").join("config.toml"),
            "# keep comment\nmodel = \"o3\"\n",
        )
        .expect("codex.toml");
        fs::create_dir_all(home.path().join(".gemini").join("antigravity")).expect("ag");
        fs::create_dir_all(home.path().join(".cursor")).expect("cursor");
        fs::create_dir_all(home.path().join(".config").join("opencode")).expect("opencode");

        let _ = setup_harnesses(home.path(), "vigill", &[]).expect("setup");

        // Uninstall harnesses
        let rep = uninstall_harnesses(home.path()).expect("uninstall harnesses");
        assert!(!rep.configs_cleaned.is_empty());
        assert!(!rep.rules_removed.is_empty());

        let claude_json: Value = serde_json::from_str(
            &fs::read_to_string(home.path().join(".claude.json")).expect("read claude"),
        )
        .expect("parse claude");
        assert_eq!(claude_json["theme"], "dark");
        assert_eq!(claude_json["mcpServers"]["other"]["command"], "other-mcp");
        assert!(claude_json["mcpServers"].get("vigill").is_none());

        let claude_md =
            fs::read_to_string(home.path().join(".claude").join("CLAUDE.md")).expect("claude md");
        assert!(claude_md.contains("# My custom Claude rule"));
        assert!(!claude_md.contains("vigill:pointer:start"));

        let codex_toml =
            fs::read_to_string(home.path().join(".codex").join("config.toml")).expect("codex");
        assert!(codex_toml.contains("# keep comment"));
        assert!(codex_toml.contains("model = \"o3\""));
        assert!(!codex_toml.contains("vigill"));

        assert!(
            !home
                .path()
                .join(".cursor")
                .join("rules")
                .join("vigill.mdc")
                .exists()
        );
        assert!(
            !home
                .path()
                .join(".gemini")
                .join("config")
                .join("plugins")
                .join("vigill")
                .exists()
        );
        // Codex AGENTS.md only contained our block -> deleted cleanly
        assert!(!home.path().join(".codex").join("AGENTS.md").exists());

        // Repo artifacts: preserve custom hook script and AGENTS.md prose
        let hooks_dir = ws.path().join(".git").join("hooks");
        fs::create_dir_all(&hooks_dir).expect("hooks dir");
        fs::write(
            hooks_dir.join("post-merge"),
            "#!/bin/sh\necho custom-hook\n",
        )
        .expect("pm");
        fs::write(ws.path().join("AGENTS.md"), "# Repo Guidelines\n").expect("agents");
        fs::create_dir_all(ws.path().join(".vigill")).expect("vigill dir");
        fs::write(ws.path().join(".vigill").join("active_handoff.md"), "hi\n").expect("ho");

        assert!(install_harness_pointer(&ws.path().join("AGENTS.md")).expect("ptr"));
        assert_eq!(install_git_hooks(ws.path()).expect("hooks"), 2);
        assert!(detect_repo_vigill_artifacts(ws.path()));

        let repo_rep = uninstall_repo_artifacts(ws.path()).expect("repo uninstall");
        assert!(repo_rep.pointer_removed);
        assert_eq!(repo_rep.hooks_cleaned, 2);
        assert!(repo_rep.vigill_dir_removed);
        assert!(!detect_repo_vigill_artifacts(ws.path()));

        let agents = fs::read_to_string(ws.path().join("AGENTS.md")).expect("agents");
        assert!(agents.contains("# Repo Guidelines"));
        assert!(!agents.contains("vigill:pointer:start"));

        let pm = fs::read_to_string(hooks_dir.join("post-merge")).expect("pm");
        assert!(pm.contains("echo custom-hook"));
        assert!(!pm.contains("# vigill-auto-sync"));
        assert!(!hooks_dir.join("post-checkout").exists());
    }
}
