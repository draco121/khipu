//! Transcript sanitizer converting noisy vendor AI session JSONL into clean, compact,
//! secret-scrubbed [`SanitizedEpisode`] leaves for `episodes/*.md`.
//!
//! Design:
//! - Strips raw `tool_use` / `function_call` argument JSON, non-error `tool_result` stdout/file
//!   dumps, ANSI escape sequences, base64 blobs, XML harness wrappers, oversized diffs/code blocks,
//!   and trivial filler acknowledgments.
//! - Retains `[USER]` intent/corrections/constraints, compressed `[ASSISTANT]` decisions,
//!   conclusions & trade-offs, and 1-line `[ERROR]` signatures across Claude Code, Codex,
//!   Antigravity, Gemini CLI, Cursor, and Windsurf.
//! - Runs [`SecretScrubber::scrub_with_policy`] on every retained turn.

use crate::model::HarnessKind;
use crate::security::{DlpPolicy, SecretScrubber};
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use serde_json::Value;

/// Safety limit on one message. Real messages stay whole: what is cut here can never be learned.
const MAX_TURN_CHARS: usize = 16_000;
const MAX_EPISODE_CHARS: usize = 8_000;
const MAX_CODE_BLOCK_CHARS: usize = 400;
const MAX_BASE64_RUN: usize = 80;

/// Conversational role preserved in a sanitized session episode.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TurnRole {
    /// Human directive, correction, constraint, or question.
    User,
    /// Assistant conclusion, decision, trade-off, or plan summary.
    Assistant,
    /// Concise 1-line signature of a failed tool or command.
    ToolError,
}

impl TurnRole {
    /// Label printed in episode Markdown lines.
    #[must_use]
    pub const fn tag(self) -> &'static str {
        match self {
            Self::User => "USER",
            Self::Assistant => "ASSISTANT",
            Self::ToolError => "ERROR",
        }
    }
}

/// Single scrubbed turn extracted from a vendor transcript.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SanitizedTurn {
    /// Role of this turn.
    pub role: TurnRole,
    /// Scrubbed, compressed text content.
    pub text: String,
    /// Optional timestamp from the transcript record.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub timestamp: Option<DateTime<Utc>>,
}

/// Compact immutable episode ready to persist into `~/.vigill/brain/episodes/`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SanitizedEpisode {
    /// Concise human-readable title derived from the lead user intent or conclusion.
    pub title: String,
    /// Formatted `[USER]` / `[ASSISTANT]` / `[ERROR]` Markdown body.
    pub body: String,
    /// Seed topic labels extracted from the episode.
    pub labels: Vec<String>,
    /// Seed cross-project conceptual hints (`open_to_general`).
    pub open_to_general: Vec<String>,
    /// Seed context-specific hints (`open_to_specialized`: paths, endpoints, project hint).
    pub open_to_specialized: Vec<String>,
    /// Timestamp of the last turn in the episode.
    pub observed_at: DateTime<Utc>,
    /// Number of retained turns in this episode.
    pub turn_count: usize,
}

/// Parses raw vendor JSONL transcript lines into clean, chunked [`SanitizedEpisode`] leaves.
#[must_use]
pub fn sanitize_transcript_lines(
    lines: &[&str],
    harness: HarnessKind,
    project_hint: Option<&str>,
    dlp: &DlpPolicy,
) -> Vec<SanitizedEpisode> {
    let mut turns: Vec<SanitizedTurn> = Vec::new();
    for line in lines {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        let Ok(val) = serde_json::from_str::<Value>(trimmed) else {
            continue;
        };
        let ts = parse_record_timestamp(&val);
        let mut extracted = extract_turns(&val, harness);
        for (role, raw_text) in extracted.drain(..) {
            let cleaned = clean_turn_text(&raw_text, role, dlp);
            if cleaned.is_empty() || is_trivial_filler(&cleaned, role) {
                continue;
            }
            if let Some(last) = turns.last()
                && last.role == role
                && last.text == cleaned
            {
                continue;
            }
            turns.push(SanitizedTurn {
                role,
                text: cleaned,
                timestamp: ts,
            });
        }
    }

    if turns.is_empty() {
        return Vec::new();
    }

    // Avoid emitting redundant episode leaves containing only a single short error line
    // (already captured as `dead-ends/` by `extract_vendor_signals`).
    if turns.len() == 1 && turns[0].role == TurnRole::ToolError && turns[0].text.len() < 160 {
        return Vec::new();
    }

    let mut episodes = Vec::new();
    let mut chunk: Vec<SanitizedTurn> = Vec::new();
    let mut chunk_chars = 0usize;
    for turn in turns {
        let line_len = turn.text.len() + 12;
        if !chunk.is_empty() && chunk_chars + line_len > MAX_EPISODE_CHARS {
            episodes.push(build_episode(&chunk, project_hint));
            chunk.clear();
            chunk_chars = 0;
        }
        chunk_chars += line_len;
        chunk.push(turn);
    }
    if !chunk.is_empty() {
        episodes.push(build_episode(&chunk, project_hint));
    }
    episodes
}

fn extract_turns(val: &Value, harness: HarnessKind) -> Vec<(TurnRole, String)> {
    let mut out = Vec::new();
    match harness {
        HarnessKind::ClaudeCode => extract_claude_turns(val, &mut out),
        HarnessKind::Codex => extract_codex_turns(val, &mut out),
        HarnessKind::Antigravity | HarnessKind::GeminiCli => {
            extract_antigravity_turns(val, &mut out);
        }
        HarnessKind::Cursor | HarnessKind::Windsurf => {
            extract_generic_turns(val, &mut out);
        }
        _ => extract_generic_turns(val, &mut out),
    }
    out
}

fn extract_claude_turns(val: &Value, out: &mut Vec<(TurnRole, String)>) {
    let Some(msg) = val.get("message") else {
        return;
    };
    let role = msg.get("role").and_then(Value::as_str).unwrap_or("");
    let is_user = role.eq_ignore_ascii_case("user");
    let is_assistant = role.eq_ignore_ascii_case("assistant");
    if !is_user && !is_assistant {
        return;
    }
    match msg.get("content") {
        Some(Value::String(s)) => {
            let r = if is_user {
                TurnRole::User
            } else {
                TurnRole::Assistant
            };
            out.push((r, s.clone()));
        }
        Some(Value::Array(blocks)) => {
            for block in blocks {
                let btype = block.get("type").and_then(Value::as_str).unwrap_or("");
                match btype {
                    "text" => {
                        if let Some(t) = block.get("text").and_then(Value::as_str) {
                            let r = if is_user {
                                TurnRole::User
                            } else {
                                TurnRole::Assistant
                            };
                            out.push((r, t.to_owned()));
                        }
                    }
                    "tool_result"
                        if block
                            .get("is_error")
                            .and_then(Value::as_bool)
                            .unwrap_or(false) =>
                    {
                        if let Some(detail) = block.get("content").and_then(Value::as_str) {
                            out.push((TurnRole::ToolError, first_meaningful_line(detail, 220)));
                        }
                    }
                    // Explicitly strip `tool_use`, non-error `tool_result`, thinking blobs, images.
                    _ => {}
                }
            }
        }
        _ => {}
    }
}

fn extract_codex_turns(val: &Value, out: &mut Vec<(TurnRole, String)>) {
    let rec_type = val.get("type").and_then(Value::as_str).unwrap_or("");
    let Some(payload) = val.get("payload") else {
        extract_generic_turns(val, out);
        return;
    };
    let ptype = payload.get("type").and_then(Value::as_str).unwrap_or("");
    if rec_type == "event_msg" && ptype == "user_message" {
        if let Some(msg) = payload.get("message").and_then(Value::as_str) {
            out.push((TurnRole::User, msg.to_owned()));
        }
    } else if rec_type == "event_msg" && (ptype == "agent_message" || ptype == "assistant_message")
    {
        if let Some(msg) = payload.get("message").and_then(Value::as_str) {
            out.push((TurnRole::Assistant, msg.to_owned()));
        }
    } else if rec_type == "response_item" && ptype == "message" {
        let role = payload.get("role").and_then(Value::as_str).unwrap_or("");
        let target = if role.eq_ignore_ascii_case("user") {
            Some(TurnRole::User)
        } else if role.eq_ignore_ascii_case("assistant") {
            Some(TurnRole::Assistant)
        } else {
            None
        };
        if let Some(r) = target
            && let Some(items) = payload.get("content").and_then(Value::as_array)
        {
            for item in items {
                let itype = item.get("type").and_then(Value::as_str).unwrap_or("");
                if matches!(itype, "input_text" | "output_text" | "text")
                    && let Some(t) = item.get("text").and_then(Value::as_str)
                {
                    out.push((r, t.to_owned()));
                }
            }
        }
    } else if rec_type == "response_item" && ptype == "function_call_output" {
        let output = payload.get("output").and_then(Value::as_str).unwrap_or("");
        let failed = (output.contains("Exit code: ") && !output.contains("Exit code: 0"))
            || output
                .trim_start()
                .to_ascii_lowercase()
                .starts_with("error:");
        if failed {
            out.push((TurnRole::ToolError, first_meaningful_line(output, 220)));
        }
    }
}

fn extract_antigravity_turns(val: &Value, out: &mut Vec<(TurnRole, String)>) {
    let event = val
        .get("event")
        .or_else(|| val.get("type"))
        .and_then(Value::as_str)
        .unwrap_or("");
    match event {
        "user_request" | "user" => {
            if let Some(c) = val
                .get("content")
                .or_else(|| val.get("text"))
                .and_then(Value::as_str)
            {
                out.push((TurnRole::User, c.to_owned()));
            }
        }
        "assistant_response" | "assistant" | "model" | "model_response" => {
            if let Some(c) = val
                .get("content")
                .or_else(|| val.get("text"))
                .and_then(Value::as_str)
            {
                out.push((TurnRole::Assistant, c.to_owned()));
            }
        }
        "tool_response" => {
            let is_err = val.get("status").and_then(Value::as_str).is_some_and(|s| {
                s.eq_ignore_ascii_case("error") || s.eq_ignore_ascii_case("failed")
            });
            if is_err {
                let text = val
                    .get("output")
                    .or_else(|| val.get("error"))
                    .or_else(|| val.get("stderr"))
                    .and_then(Value::as_str)
                    .unwrap_or("");
                if !text.trim().is_empty() {
                    out.push((TurnRole::ToolError, first_meaningful_line(text, 220)));
                }
            }
        }
        _ => {
            if let Some(exit_code) = val.get("exit_code").and_then(Value::as_i64)
                && exit_code != 0
            {
                let stderr = val
                    .get("stderr")
                    .or_else(|| val.get("output"))
                    .and_then(Value::as_str)
                    .unwrap_or("");
                if !stderr.trim().is_empty() {
                    out.push((TurnRole::ToolError, first_meaningful_line(stderr, 220)));
                }
            } else {
                extract_generic_turns(val, out);
            }
        }
    }
}

fn extract_generic_turns(val: &Value, out: &mut Vec<(TurnRole, String)>) {
    let role = val.get("role").and_then(Value::as_str).unwrap_or("");
    let content = val
        .get("content")
        .or_else(|| val.get("text"))
        .or_else(|| val.get("message"));
    if role.eq_ignore_ascii_case("user") || role.eq_ignore_ascii_case("human") {
        if let Some(s) = content.and_then(Value::as_str) {
            out.push((TurnRole::User, s.to_owned()));
        }
    } else if role.eq_ignore_ascii_case("assistant") || role.eq_ignore_ascii_case("model") {
        if let Some(s) = content.and_then(Value::as_str) {
            out.push((TurnRole::Assistant, s.to_owned()));
        }
    } else if val
        .get("is_error")
        .and_then(Value::as_bool)
        .unwrap_or(false)
        && let Some(s) = content.and_then(Value::as_str)
    {
        out.push((TurnRole::ToolError, first_meaningful_line(s, 220)));
    }
}

fn parse_record_timestamp(val: &Value) -> Option<DateTime<Utc>> {
    val.get("timestamp")
        .or_else(|| val.get("created_at"))
        .or_else(|| val.get("ts"))
        .and_then(Value::as_str)
        .and_then(|s| DateTime::parse_from_rfc3339(s).ok())
        .map(|dt| dt.with_timezone(&Utc))
}

fn clean_turn_text(raw: &str, role: TurnRole, dlp: &DlpPolicy) -> String {
    let no_ansi = strip_ansi_codes(raw);
    let no_xml = strip_xml_blocks(&no_ansi);
    let no_big_code = collapse_oversized_code_blocks(&no_xml);
    let no_b64 = strip_base64_blobs(&no_big_code);
    let scrubbed = SecretScrubber::scrub_with_policy(&no_b64, dlp).sanitized;
    let collapsed = scrubbed
        .lines()
        .map(str::trim)
        .filter(|l| !l.is_empty())
        .collect::<Vec<_>>()
        .join(" ");
    let max_len = match role {
        TurnRole::ToolError => 220,
        TurnRole::User | TurnRole::Assistant => MAX_TURN_CHARS,
    };
    truncate_chars(collapsed.trim(), max_len)
}

fn strip_ansi_codes(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    let mut chars = input.chars();
    while let Some(ch) = chars.next() {
        if ch == '\x1b' {
            if let Some(next) = chars.next()
                && next == '['
            {
                for c in chars.by_ref() {
                    if ('@'..='~').contains(&c) {
                        break;
                    }
                }
            }
            continue;
        }
        out.push(ch);
    }
    out
}

fn strip_xml_blocks(input: &str) -> String {
    let mut current = input.to_owned();
    for tag in [
        "system-reminder",
        "SYSTEM_MESSAGE",
        "CONTEXT_SUMMARY",
        "ADDITIONAL_METADATA",
        "tool_call",
        "function_calls",
        "USER_REQUEST",
    ] {
        let open = format!("<{tag}>");
        let close = format!("</{tag}>");
        while let Some(start) = current.find(&open) {
            if let Some(rel_end) = current[start..].find(&close) {
                let end = start + rel_end + close.len();
                if tag == "USER_REQUEST" {
                    let inner = current[(start + open.len())..(start + rel_end)].to_owned();
                    current.replace_range(start..end, &inner);
                } else {
                    current.replace_range(start..end, " ");
                }
            } else {
                break;
            }
        }
    }
    current
}

fn collapse_oversized_code_blocks(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    let mut rest = input;
    while let Some(start) = rest.find("```") {
        out.push_str(&rest[..start]);
        let after_open = &rest[start + 3..];
        if let Some(end) = after_open.find("```") {
            let block = &after_open[..end];
            if block.len() > MAX_CODE_BLOCK_CHARS {
                out.push_str(" [omitted output] ");
            } else {
                out.push_str("```");
                out.push_str(block);
                out.push_str("```");
            }
            rest = &after_open[end + 3..];
        } else {
            out.push_str(" [omitted output] ");
            return out;
        }
    }
    out.push_str(rest);
    out
}

fn strip_base64_blobs(input: &str) -> String {
    let mut words = Vec::new();
    for tok in input.split_whitespace() {
        let is_b64_like = tok.len() >= MAX_BASE64_RUN
            && tok
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || c == '+' || c == '/' || c == '=' || c == '-');
        if is_b64_like {
            words.push("[omitted blob]");
        } else {
            words.push(tok);
        }
    }
    words.join(" ")
}

fn is_trivial_filler(text: &str, role: TurnRole) -> bool {
    if role == TurnRole::ToolError {
        return false;
    }
    let lower = text
        .trim()
        .trim_end_matches(['.', '!', '?'])
        .to_ascii_lowercase();
    if lower.len() < 8 {
        return true;
    }
    matches!(
        lower.as_str(),
        "ok" | "okay"
            | "yes"
            | "yep"
            | "sure"
            | "thanks"
            | "thank you"
            | "sounds good"
            | "got it"
            | "continue"
            | "proceed"
            | "lgtm"
    )
}

fn first_meaningful_line(text: &str, max_chars: usize) -> String {
    let line = text
        .lines()
        .map(str::trim)
        .find(|l| !l.is_empty())
        .unwrap_or("");
    truncate_chars(line, max_chars)
}

fn build_episode(turns: &[SanitizedTurn], project_hint: Option<&str>) -> SanitizedEpisode {
    let observed_at = turns
        .iter()
        .filter_map(|t| t.timestamp)
        .max()
        .unwrap_or_else(Utc::now);
    let lead = turns
        .iter()
        .find(|t| t.role == TurnRole::User)
        .or_else(|| turns.iter().find(|t| t.role == TurnRole::Assistant))
        .unwrap_or(&turns[0]);
    let title = format!("Session: {}", truncate_chars(&lead.text, 72));
    let body = turns
        .iter()
        .map(|t| format!("[{}] {}", t.role.tag(), t.text))
        .collect::<Vec<_>>()
        .join("\n\n");

    let mut labels = vec!["episode".to_owned()];
    if turns.iter().any(|t| t.role == TurnRole::ToolError) {
        labels.push("has-error".to_owned());
    }

    let mut open_to_specialized = Vec::new();
    if let Some(proj) = project_hint
        && !proj.trim().is_empty()
    {
        open_to_specialized.push(proj.trim().to_ascii_lowercase());
    }
    for tok in body.split_whitespace() {
        let cleaned = tok.trim_matches(|c: char| {
            matches!(c, '`' | '\'' | '"' | ',' | ';' | '(' | ')' | '[' | ']')
        });
        if (cleaned.contains('/') && cleaned.len() >= 5 && !cleaned.starts_with("http"))
            || (cleaned.contains("::") && cleaned.len() >= 5)
            || cleaned.starts_with("/api/")
        {
            let lower = cleaned.to_ascii_lowercase();
            if !open_to_specialized.contains(&lower) && open_to_specialized.len() < 6 {
                open_to_specialized.push(lower);
            }
        }
    }

    let mut open_to_general = Vec::new();
    for ent in crate::graph::extract_entities(&title, &body, &[]) {
        if !open_to_specialized.iter().any(|s| s.contains(&ent))
            && ent.len() >= 4
            && !open_to_general.contains(&ent)
        {
            open_to_general.push(ent);
        }
        if open_to_general.len() >= 6 {
            break;
        }
    }

    SanitizedEpisode {
        title,
        body,
        labels,
        open_to_general,
        open_to_specialized,
        observed_at,
        turn_count: turns.len(),
    }
}

fn truncate_chars(text: &str, max: usize) -> String {
    if text.chars().count() <= max {
        text.to_owned()
    } else {
        let mut out: String = text.chars().take(max.saturating_sub(1)).collect();
        out.push('…');
        out
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn claude_sanitizer_strips_tool_calls_and_secrets_while_keeping_conclusions() {
        let dlp = DlpPolicy::default();
        let big_dump = "x".repeat(600);
        let lines = [
            r#"{"type":"user","timestamp":"2026-12-25T10:00:00Z","message":{"role":"user","content":"Fix the 429 retry loop in cloud/worker/index.js token=sk-live-1234567890abcdefghijklmnop"}}"#.to_owned(),
            r#"{"type":"assistant","timestamp":"2026-12-25T10:00:05Z","message":{"role":"assistant","content":[{"type":"tool_use","id":"tu_1","name":"read_file","input":{"path":"secret.rs"}},{"type":"text","text":"Adding exponential backoff with jitter prevents synchronized retry storms across devices."}]}}"#.to_owned(),
            format!(
                r#"{{"type":"user","message":{{"role":"user","content":[{{"type":"tool_result","tool_use_id":"tu_1","is_error":false,"content":"{big_dump}"}}]}}}}"#
            ),
            r#"{"type":"user","message":{"role":"user","content":[{"type":"tool_result","is_error":true,"content":"Error: rate limit exceeded on /api/v1/auth/refresh\nstack frame"}]}}"#.to_owned(),
            r#"{"type":"user","message":{"role":"user","content":"ok"}}"#.to_owned(),
        ];
        let refs: Vec<&str> = lines.iter().map(String::as_str).collect();
        let eps = sanitize_transcript_lines(&refs, HarnessKind::ClaudeCode, Some("vigill"), &dlp);
        assert_eq!(eps.len(), 1);
        let ep = &eps[0];
        assert!(ep.body.contains("[USER] Fix the 429 retry loop"));
        assert!(
            ep.body
                .contains("[ASSISTANT] Adding exponential backoff with jitter")
        );
        assert!(ep.body.contains("[ERROR] Error: rate limit exceeded"));
        assert!(!ep.body.contains("sk-live-1234567890"));
        assert!(ep.body.contains("[REDACTED:"));
        assert!(!ep.body.contains("read_file"));
        assert!(!ep.body.contains(&big_dump));
        assert!(
            ep.open_to_specialized
                .iter()
                .any(|s| s.contains("cloud/worker/index.js"))
        );
    }

    #[test]
    fn codex_and_antigravity_sanitizers_preserve_assistant_decisions() {
        let dlp = DlpPolicy::default();
        let codex_lines = [
            r#"{"type":"event_msg","payload":{"type":"user_message","message":"Should we use SQLite WAL mode for local index?"}}"#,
            r#"{"type":"event_msg","payload":{"type":"agent_message","message":"Yes, SQLite WAL allows concurrent readers while Dream runs asynchronously."}}"#,
        ];
        let codex_eps = sanitize_transcript_lines(&codex_lines, HarnessKind::Codex, None, &dlp);
        assert_eq!(codex_eps.len(), 1);
        assert!(
            codex_eps[0]
                .body
                .contains("[ASSISTANT] Yes, SQLite WAL allows concurrent readers")
        );

        let agy_lines = [
            r#"{"event":"user_request","content":"Switch plan names to Starter Pro and Plus."}"#,
            r#"{"event":"assistant_response","content":"Keeping maxBundles=0 preserves CLI v0.4.5 compatibility while removing memory caps."}"#,
        ];
        let agy_eps = sanitize_transcript_lines(&agy_lines, HarnessKind::Antigravity, None, &dlp);
        assert_eq!(agy_eps.len(), 1);
        assert!(agy_eps[0].body.contains("maxBundles=0"));
    }
}
