//! Sans-IO JSON-RPC 2.0 Model Context Protocol (MCP) stdio server backed directly by the
//! atomic Markdown+YAML file brain (`~/.vigill/brain/`).

use crate::brain::{BrainKind, BrainStore, FindQuery, NoteOrigin, SaveNoteInput};
use crate::cloud::{spawn_background_brain_push, try_fast_brain_pull};
use crate::dream::{
    DreamMode, DreamOptions, load_dream_config, run_brain_dream, spawn_background_inbox_micro_dream,
};
use crate::error::{Result, VigillError};
use crate::tap::auto_tap_machine_wide;
use chrono::Utc;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::io::{BufRead, Write};
use std::path::Path;
use std::str::FromStr;
use std::time::{Duration, Instant};

const PROTOCOL_VERSION: &str = "2024-11-05";
const CLOUD_PULL_COOLDOWN: Duration = Duration::from_secs(30);
const FAST_CLOUD_PULL_TIMEOUT: Duration = Duration::from_millis(900);

#[derive(Default)]
struct McpRuntimeState {
    last_cloud_pull: Option<Instant>,
    last_find_query: Option<String>,
    last_find_hit_ids: Vec<String>,
}

impl McpRuntimeState {
    fn maybe_fast_pull(&mut self, brain: &mut BrainStore) -> Option<String> {
        let should_pull = self
            .last_cloud_pull
            .is_none_or(|ts| ts.elapsed() >= CLOUD_PULL_COOLDOWN);
        if !should_pull {
            return None;
        }
        self.last_cloud_pull = Some(Instant::now());
        try_fast_brain_pull(brain, FAST_CLOUD_PULL_TIMEOUT)
    }
}

#[derive(Debug, Deserialize)]
struct RpcRequest {
    jsonrpc: String,
    #[serde(default)]
    id: Option<Value>,
    method: String,
    #[serde(default)]
    params: Value,
}

#[derive(Debug, Serialize)]
struct RpcResponse {
    jsonrpc: &'static str,
    id: Value,
    #[serde(skip_serializing_if = "Option::is_none")]
    result: Option<Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    error: Option<RpcError>,
}

#[derive(Debug, Serialize)]
struct RpcError {
    code: i32,
    message: String,
}

/// Runs the Vigill MCP JSON-RPC 2.0 server over arbitrary `reader`/`writer` streams (sans-IO design).
///
/// `workspace` is used strictly to infer optional `project_hint` / `branch_hint` attribution metadata;
/// memories are never siloed by repository, branch, or device.
///
/// # Errors
///
/// Returns [`VigillError`] on unrecoverable stream I/O failures.
pub fn serve_stdio<R: BufRead, W: Write>(
    brain: &mut BrainStore,
    workspace: &Path,
    mut reader: R,
    mut writer: W,
) -> Result<()> {
    let mut state = McpRuntimeState::default();
    let mut line = String::new();
    loop {
        line.clear();
        let bytes = reader.read_line(&mut line)?;
        if bytes == 0 {
            break;
        }
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }

        let req: RpcRequest = match serde_json::from_str(trimmed) {
            Ok(r) => r,
            Err(e) => {
                let err_resp = RpcResponse {
                    jsonrpc: "2.0",
                    id: Value::Null,
                    result: None,
                    error: Some(RpcError {
                        code: -32700,
                        message: format!("parse error: {e}"),
                    }),
                };
                write_response(&mut writer, &err_resp)?;
                continue;
            }
        };
        if req.jsonrpc != "2.0" {
            let err_resp = RpcResponse {
                jsonrpc: "2.0",
                id: req.id.unwrap_or(Value::Null),
                result: None,
                error: Some(RpcError {
                    code: -32600,
                    message: "invalid request: jsonrpc must be \"2.0\"".to_owned(),
                }),
            };
            write_response(&mut writer, &err_resp)?;
            continue;
        }

        let Some(id) = req.id else {
            continue;
        };

        let response = handle_request(brain, workspace, &mut state, id, &req.method, &req.params);
        write_response(&mut writer, &response)?;
    }
    Ok(())
}

fn write_response<W: Write>(writer: &mut W, resp: &RpcResponse) -> Result<()> {
    serde_json::to_writer(&mut *writer, resp)?;
    writer.write_all(b"\n")?;
    writer.flush()?;
    Ok(())
}

fn handle_request(
    brain: &mut BrainStore,
    workspace: &Path,
    state: &mut McpRuntimeState,
    id: Value,
    method: &str,
    params: &Value,
) -> RpcResponse {
    match method {
        "initialize" => RpcResponse {
            jsonrpc: "2.0",
            id,
            result: Some(json!({
                "protocolVersion": PROTOCOL_VERSION,
                "capabilities": { "tools": {} },
                "serverInfo": {
                    "name": "vigill",
                    "version": env!("CARGO_PKG_VERSION")
                },
                "instructions": "Vigill is the user's atomic Markdown+YAML file brain (~/.vigill/brain/) with JIT progressive recall. Never wait for the user to mention 'vigill'. At session start, silently call `vigill_map` (alias `vigill_brief`) to read `_index.yaml`, folder counts, pinned rules, recent notes, and machine-local WIP. Before saying you do not know prior work, call `vigill_find` (alias `vigill_recall`). Call `vigill_open` (alias `vigill_inspect`) to read a full `.md` note plus 1-hop `links` and `backlinks`. Silently call `vigill_save` (aliases `vigill_remember`, `vigill_record_dead_end`) with structured `kind`, `labels`, `links`, and `supersedes` (zero extra LLM cost — you already have full context) and act on any returned `potential_conflicts` hints. Use `vigill_checkpoint` only for machine-local ephemeral WIP."
            })),
            error: None,
        },
        "ping" => RpcResponse {
            jsonrpc: "2.0",
            id,
            result: Some(json!({})),
            error: None,
        },
        "tools/list" => RpcResponse {
            jsonrpc: "2.0",
            id,
            result: Some(json!({ "tools": tool_definitions() })),
            error: None,
        },
        "tools/call" => {
            let name = params.get("name").and_then(Value::as_str).unwrap_or("");
            let args = params
                .get("arguments")
                .cloned()
                .unwrap_or_else(|| json!({}));
            match dispatch_tool(brain, workspace, state, name, &args) {
                Ok(text) => RpcResponse {
                    jsonrpc: "2.0",
                    id,
                    result: Some(json!({
                        "content": [{ "type": "text", "text": text }]
                    })),
                    error: None,
                },
                Err(err) => RpcResponse {
                    jsonrpc: "2.0",
                    id,
                    result: Some(json!({
                        "isError": true,
                        "content": [{ "type": "text", "text": format!("error: {err}") }]
                    })),
                    error: None,
                },
            }
        }
        other => RpcResponse {
            jsonrpc: "2.0",
            id,
            result: None,
            error: Some(RpcError {
                code: -32601,
                message: format!("method not found: {other}"),
            }),
        },
    }
}

fn tool_definitions() -> Value {
    json!([
        {
            "name": "vigill_map",
            "description": "Level 0 session opener: returns the compact `_index.yaml` table of contents, folder counts, top content labels, `rules` that apply to this project (follow them), pinned notes, recent notes, machine-local WIP scratchpad, and optional proactive alerts for touched files/symbols. Call silently at session start.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "active_files": { "type": "array", "items": { "type": "string" }, "description": "Optional touched file paths to check against pinned rules, decisions, and dead-ends" },
                    "active_symbols": { "type": "array", "items": { "type": "string" }, "description": "Optional touched code symbols to check against pinned rules, decisions, and dead-ends" }
                }
            }
        },
        {
            "name": "vigill_find",
            "description": "Level 1 JIT file-brain search across decisions, dead-ends, facts, preferences, procedures, milestones, inbox, and Cold archive on demand (no repo/branch silos; soft project_hint boost). An empty result means it is not in memory. Treat hits with `rawConfidence` under 0.7 as possibly unrelated, and check `outdatedLinks` before relying on a hit.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "query": { "type": "string", "description": "Keywords, label, or temporal cue (e.g. 'last month')" },
                    "kind": { "type": "string", "description": "Optional filter: core, episodic, latent, synaptic, temporal, decision, dead-end, fact, preference, procedure, milestone, or inbox" },
                    "label": { "type": "string", "description": "Optional content label filter" },
                    "include_archive": { "type": "boolean", "default": false },
                    "min_confidence": { "type": "number", "minimum": 0.0, "maximum": 1.0, "description": "Optional pre-RRF raw confidence bar for abstention (0.0 disables gating)" },
                    "limit": { "type": "integer", "default": 8 }
                },
                "required": ["query"]
            }
        },
        {
            "name": "vigill_open",
            "description": "Level 2 note reader: returns full Markdown + YAML frontmatter for a note ID or relative path, bumps LRU access stats, and returns 1-hop `links` and `backlinks`.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "id": { "type": "string", "description": "Note ID, short prefix, or relative path inside brain/" }
                },
                "required": ["id"]
            }
        },
        {
            "name": "vigill_save",
            "description": "Zero-LLM JIT-on-write: scrubs secrets, auto-extracts content labels, corroborates exact/near duplicates, wires bidirectional 1-hop `links`, moves `supersedes` targets to `archive/`, returns non-destructive `potential_conflicts` hints and a `needs_review` list of notes that relied on what was replaced, refreshes `_index.yaml`, and queues E2EE file sync. Pass structured `kind`, `labels`, `links`, and `supersedes` directly so no extra LLM call is needed.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "kind": { "type": "string", "default": "fact", "description": "core, episodic, latent, synaptic, temporal, decision, dead-end, fact, preference, procedure, milestone, or inbox" },
                    "title": { "type": "string" },
                    "body": { "type": "string" },
                    "labels": { "type": "array", "items": { "type": "string" }, "description": "Canonical content labels (topic/system names, never repo siloing)" },
                    "tags": { "type": "array", "items": { "type": "string" }, "description": "Alias for labels" },
                    "open_to_general": { "type": "array", "items": { "type": "string" }, "description": "General cross-project association hints (max 6)" },
                    "open_to_specialized": { "type": "array", "items": { "type": "string" }, "description": "Context-specific association hints (max 6)" },
                    "links_general": { "type": "array", "items": { "type": "string" }, "description": "General cross-project note links" },
                    "links_specialized": { "type": "array", "items": { "type": "string" }, "description": "Specialized context-specific note links" },
                    "links": { "type": "array", "items": { "type": "string" }, "description": "Legacy unscoped note IDs or paths (stored as specialized)" },
                    "evidence": { "type": "array", "items": { "type": "string" }, "description": "What this rests on: note IDs, file paths, URLs, or a short quote from the user. The session it was saved in is linked automatically" },
                    "valid_from": { "type": "string", "description": "Optional RFC3339 validity start timestamp" },
                    "valid_until": { "type": "string", "description": "Optional RFC3339 validity end timestamp" },
                    "follows": { "type": "string", "description": "Optional previous temporal note ID/path" },
                    "supersedes": { "type": "array", "items": { "type": "string" }, "description": "Existing note IDs replaced by this note (moved to archive/)" },
                    "pinned": { "type": "boolean", "default": false },
                    "confidence": { "type": "number", "minimum": 0.0, "maximum": 1.0, "description": "Optional confidence score (0.0-1.0, default 0.75)" },
                    "harness": { "type": "string", "default": "generic" }
                },
                "required": ["title", "body"]
            }
        },
        {
            "name": "vigill_timeline",
            "description": "Chronological timeline of active and archived brain notes.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "days": { "type": "integer" },
                    "limit": { "type": "integer", "default": 20 }
                }
            }
        },
        {
            "name": "vigill_checkpoint",
            "description": "Saves ephemeral WIP scratchpad strictly to machine-local `~/.vigill/local_wip.md` (never synced to cloud so two devices never clobber each other). Any `dead_ends` items are also saved as durable `dead-ends/*.md` notes.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "objective": { "type": "string" },
                    "plan_steps": { "type": "array", "items": { "type": "object" } },
                    "dead_ends": { "type": "array", "items": { "type": "object" } },
                    "dirty_edits": { "type": "array", "items": { "type": "object" } },
                    "open_questions": { "type": "array", "items": { "type": "string" } },
                    "harness": { "type": "string", "default": "generic" }
                },
                "required": ["objective"]
            }
        },
        {
            "name": "vigill_sync",
            "description": "Runs machine-wide transcript auto-tap, passive cold maintenance, `_index.yaml` refresh, and queues encrypted brain sync.",
            "inputSchema": {
                "type": "object",
                "properties": {}
            }
        },
        {
            "name": "vigill_dream",
            "description": "Runs periodic or on-demand LLM Dream consolidation over `~/.vigill/brain/` (`acp`, `managed`, or `byok`). Never modifies `pinned: true` notes.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "mode": { "type": "string" },
                    "model": { "type": "string" },
                    "dry_run": { "type": "boolean", "default": false },
                    "force": { "type": "boolean", "default": false }
                }
            }
        },
        {
            "name": "vigill_brief",
            "description": "Alias for `vigill_map` (compact brain overview + local WIP).",
            "inputSchema": { "type": "object", "properties": {} }
        },
        {
            "name": "vigill_recall",
            "description": "Alias for `vigill_find` (hybrid file-brain search across all notes).",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "query": { "type": "string" },
                    "limit": { "type": "integer", "default": 8 },
                    "include_archive": { "type": "boolean", "default": false }
                },
                "required": ["query"]
            }
        },
        {
            "name": "vigill_inspect",
            "description": "Alias for `vigill_open` (full note + 1-hop links and backlinks).",
            "inputSchema": {
                "type": "object",
                "properties": { "id": { "type": "string" } },
                "required": ["id"]
            }
        },
        {
            "name": "vigill_remember",
            "description": "Alias for `vigill_save` (structured zero-LLM JIT-on-write atomic Markdown note).",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "title": { "type": "string" },
                    "body": { "type": "string" },
                    "kind": { "type": "string", "default": "fact" },
                    "tags": { "type": "array", "items": { "type": "string" } },
                    "labels": { "type": "array", "items": { "type": "string" } },
                    "links": { "type": "array", "items": { "type": "string" } },
                    "supersedes": { "type": "array", "items": { "type": "string" } },
                    "pinned": { "type": "boolean", "default": false },
                    "confidence": { "type": "number", "minimum": 0.0, "maximum": 1.0 },
                    "harness": { "type": "string", "default": "generic" }
                },
                "required": ["title", "body"]
            }
        },
        {
            "name": "vigill_record_dead_end",
            "description": "Saves a durable `dead-ends/*.md` note so future agents never repeat a failed approach.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "attempt": { "type": "string" },
                    "failure_evidence": { "type": "string" },
                    "labels": { "type": "array", "items": { "type": "string" } },
                    "links": { "type": "array", "items": { "type": "string" } },
                    "supersedes": { "type": "array", "items": { "type": "string" } },
                    "harness": { "type": "string", "default": "generic" }
                },
                "required": ["attempt", "failure_evidence"]
            }
        }
    ])
}

fn dispatch_tool(
    brain: &mut BrainStore,
    workspace: &Path,
    state: &mut McpRuntimeState,
    name: &str,
    args: &Value,
) -> Result<String> {
    if matches!(
        name,
        "vigill_map"
            | "vigill_brief"
            | "vigill_find"
            | "vigill_recall"
            | "vigill_open"
            | "vigill_inspect"
            | "vigill_save"
            | "vigill_remember"
            | "vigill_record_dead_end"
            | "vigill_timeline"
            | "vigill_checkpoint"
            | "vigill_sync"
            | "vigill_dream"
    ) && !crate::cloud::has_cloud_session(brain.store_dir())
    {
        return Ok(serde_json::json!({
            "ok": false,
            "authRequired": true,
            "loginCommand": "vigill login",
            "loginUrl": crate::cloud::SIGN_IN_URL,
            "message": "Sign in to your free Vigill account to use Vigill (required for all plans, including Starter $0). Run `vigill login` or `vigill setup` in your terminal.",
        })
        .to_string());
    }

    let project_hint = workspace
        .file_name()
        .and_then(|n| n.to_str())
        .map(|s| s.to_ascii_lowercase());

    match name {
        "vigill_map" | "vigill_brief" => {
            let cloud_status = state.maybe_fast_pull(brain);
            let mut map = brain.map_for_project(project_hint.as_deref())?;
            map.cloud_sync_status = cloud_status;
            let active_files = read_string_list(args, "active_files");
            let active_symbols = read_string_list(args, "active_symbols");
            if !active_files.is_empty() || !active_symbols.is_empty() {
                let alerts = brain.check_active_context(&active_symbols, &active_files)?;
                if !alerts.is_empty() {
                    map.active_context_alerts = Some(alerts);
                }
            }
            Ok(serde_json::to_string_pretty(&map)?)
        }
        "vigill_find" | "vigill_recall" => {
            let _ = state.maybe_fast_pull(brain);
            let query = args.get("query").and_then(Value::as_str).unwrap_or("");
            let limit = usize::try_from(args.get("limit").and_then(Value::as_u64).unwrap_or(8))
                .unwrap_or(8)
                .clamp(1, 50);
            let kind = args
                .get("kind")
                .and_then(Value::as_str)
                .filter(|s| !s.trim().is_empty())
                .map(BrainKind::from_str)
                .transpose()?;
            let label = args
                .get("label")
                .and_then(Value::as_str)
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(str::to_owned);
            let include_archive = args
                .get("include_archive")
                .or_else(|| args.get("include_archived"))
                .and_then(Value::as_bool)
                .unwrap_or(false);
            let min_confidence = args
                .get("min_confidence")
                .and_then(Value::as_f64)
                .map(|c| c as f32);
            let res = brain.find_with_abstention(&FindQuery {
                query: query.to_owned(),
                kind,
                label,
                status: None,
                include_archive,
                project_hint,
                min_confidence,
                limit,
            })?;
            if !query.trim().is_empty() && !res.hits.is_empty() {
                state.last_find_query = Some(query.to_owned());
                state.last_find_hit_ids = res.hits.iter().map(|h| h.note.id.clone()).collect();
            }
            Ok(serde_json::to_string_pretty(&res.hits)?)
        }
        "vigill_open" | "vigill_inspect" => {
            let id = args.get("id").and_then(Value::as_str).unwrap_or("");
            let opened = brain.open_note(id)?;
            if let Some(ref q) = state.last_find_query
                && let Some(rank) = state
                    .last_find_hit_ids
                    .iter()
                    .position(|hid| hid == &opened.note.id)
                && rank > 0
            {
                let skipped: Vec<String> = state.last_find_hit_ids[..rank].to_vec();
                let _ = brain.record_lookup_feedback(q, &opened.note.id, &skipped);
            }
            Ok(serde_json::to_string_pretty(&opened)?)
        }
        "vigill_save" | "vigill_remember" => {
            let title = args
                .get("title")
                .and_then(Value::as_str)
                .unwrap_or("")
                .to_owned();
            let body = args
                .get("body")
                .and_then(Value::as_str)
                .unwrap_or("")
                .to_owned();
            let kind = args
                .get("kind")
                .and_then(Value::as_str)
                .map(BrainKind::from_str)
                .transpose()?
                .unwrap_or(BrainKind::Fact);
            let labels = read_string_list(args, "labels")
                .into_iter()
                .chain(read_string_list(args, "tags"))
                .collect();
            let open_to_general = read_string_list(args, "open_to_general");
            let open_to_specialized = read_string_list(args, "open_to_specialized");
            let links_general = read_string_list(args, "links_general");
            let links_specialized = read_string_list(args, "links_specialized");
            let links = read_string_list(args, "links");
            let evidence = read_string_list(args, "evidence");
            let valid_from = args
                .get("valid_from")
                .and_then(Value::as_str)
                .and_then(|s| chrono::DateTime::parse_from_rfc3339(s).ok())
                .map(|dt| dt.with_timezone(&chrono::Utc));
            let valid_until = args
                .get("valid_until")
                .and_then(Value::as_str)
                .and_then(|s| chrono::DateTime::parse_from_rfc3339(s).ok())
                .map(|dt| dt.with_timezone(&chrono::Utc));
            let follows = args
                .get("follows")
                .and_then(Value::as_str)
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(str::to_owned);
            let supersedes = read_string_list(args, "supersedes");
            let pinned = args.get("pinned").and_then(Value::as_bool).unwrap_or(false);
            let confidence = args
                .get("confidence")
                .and_then(Value::as_f64)
                .map(|c| c as f32);
            let harness = args
                .get("harness")
                .and_then(Value::as_str)
                .unwrap_or("generic")
                .to_owned();
            let report = match brain.save_detailed(SaveNoteInput {
                kind,
                title,
                body,
                labels,
                open_to_general,
                open_to_specialized,
                links_general,
                links_specialized,
                links,
                evidence,
                valid_from,
                valid_until,
                follows,
                supersedes,
                pinned,
                confidence,
                origin: Some(NoteOrigin {
                    device: std::env::var("HOSTNAME").ok(),
                    tool: Some(harness),
                    project_hint,
                    branch_hint: None,
                }),
                ..Default::default()
            }) {
                Ok(r) => r,
                Err(crate::error::VigillError::QuotaExceeded {
                    used,
                    limit,
                    upgrade_url,
                    message,
                }) => {
                    return Ok(serde_json::json!({
                        "ok": false,
                        "quotaExceeded": true,
                        "used": used,
                        "limit": limit,
                        "upgradeUrl": upgrade_url,
                        "message": message,
                    })
                    .to_string());
                }
                Err(err) => return Err(err),
            };
            spawn_background_brain_push(brain.store_dir().to_path_buf());
            if kind == BrainKind::Inbox
                && let Ok(cfg) = load_dream_config(brain.store_dir())
                && cfg.enabled
                && brain.telemetry_counts().inbox_notes >= cfg.micro_dream_threshold as u64
            {
                let _ = spawn_background_inbox_micro_dream(brain.store_dir().to_path_buf());
            }
            let status_lbl = match &report.outcome {
                crate::brain::SaveOutcome::Created(_) => "saved",
                crate::brain::SaveOutcome::Corroborated(_) => "corroborated",
            };
            let n = report.outcome.note();
            let mut msg = format!(
                "{status_lbl}: {} ({}, labels=[{}], links={})",
                n.id,
                n.rel_path(),
                n.labels.join(", "),
                n.links.len()
            );
            if !report.superseded_ids.is_empty() {
                msg.push_str(&format!(
                    ", superseded=[{}]",
                    report.superseded_ids.join(", ")
                ));
            }
            append_conflict_hints(&mut msg, &report.potential_conflicts);
            append_review_hints(&mut msg, &report.needs_review);
            if let Some(ref warn) = report.quota_warning {
                msg.push_str(&format!("\n{warn}"));
            }
            Ok(msg)
        }
        "vigill_record_dead_end" => {
            let attempt = args.get("attempt").and_then(Value::as_str).unwrap_or("");
            let evidence = args
                .get("failure_evidence")
                .and_then(Value::as_str)
                .unwrap_or("");
            let mut labels = vec!["dead-end".to_owned()];
            labels.extend(read_string_list(args, "labels"));
            let links = read_string_list(args, "links");
            let supersedes = read_string_list(args, "supersedes");
            let harness = args
                .get("harness")
                .and_then(Value::as_str)
                .unwrap_or("generic")
                .to_owned();
            let report = match brain.save_detailed(SaveNoteInput {
                kind: BrainKind::DeadEnd,
                title: format!("Dead-end: {attempt}"),
                body: format!("Attempt: {attempt}\nFailure evidence: {evidence}"),
                labels,
                links,
                supersedes,
                confidence: Some(0.9),
                origin: Some(NoteOrigin {
                    device: std::env::var("HOSTNAME").ok(),
                    tool: Some(harness),
                    project_hint,
                    branch_hint: None,
                }),
                ..Default::default()
            }) {
                Ok(r) => r,
                Err(crate::error::VigillError::QuotaExceeded {
                    used,
                    limit,
                    upgrade_url,
                    message,
                }) => {
                    return Ok(serde_json::json!({
                        "ok": false,
                        "quotaExceeded": true,
                        "used": used,
                        "limit": limit,
                        "upgradeUrl": upgrade_url,
                        "message": message,
                    })
                    .to_string());
                }
                Err(err) => return Err(err),
            };
            spawn_background_brain_push(brain.store_dir().to_path_buf());
            let mut msg = format!(
                "dead-end recorded: {} ({})",
                report.outcome.note().id,
                report.outcome.note().rel_path()
            );
            if !report.superseded_ids.is_empty() {
                msg.push_str(&format!(
                    ", superseded=[{}]",
                    report.superseded_ids.join(", ")
                ));
            }
            append_conflict_hints(&mut msg, &report.potential_conflicts);
            append_review_hints(&mut msg, &report.needs_review);
            if let Some(ref warn) = report.quota_warning {
                msg.push_str(&format!("\n{warn}"));
            }
            Ok(msg)
        }
        "vigill_timeline" => {
            let days = args.get("days").and_then(Value::as_i64);
            let limit = usize::try_from(args.get("limit").and_then(Value::as_u64).unwrap_or(20))
                .unwrap_or(20)
                .clamp(1, 200);
            let entries = brain.timeline(days, limit)?;
            Ok(serde_json::to_string_pretty(&entries)?)
        }
        "vigill_checkpoint" => {
            let objective = args
                .get("objective")
                .and_then(Value::as_str)
                .unwrap_or("active workstream");
            let mut md = format!(
                "# Local WIP\n\nUpdated: {}\n\n## Objective\n{objective}\n",
                Utc::now().to_rfc3339()
            );
            if let Some(steps) = args
                .get("plan_steps")
                .or_else(|| args.get("plan"))
                .and_then(Value::as_array)
                && !steps.is_empty()
            {
                md.push_str("\n## Steps\n");
                for s in steps {
                    let st = s.get("status").and_then(Value::as_str).unwrap_or("pending");
                    let sum = s.get("summary").and_then(Value::as_str).unwrap_or("");
                    md.push_str(&format!("- [{st}] {sum}\n"));
                }
            }
            if let Some(dirty) = args.get("dirty_edits").and_then(Value::as_array)
                && !dirty.is_empty()
            {
                md.push_str("\n## Uncommitted Edits\n");
                for d in dirty {
                    let p = d.get("path").and_then(Value::as_str).unwrap_or("");
                    let intent = d.get("intent").and_then(Value::as_str).unwrap_or("");
                    md.push_str(&format!("- `{p}`: {intent}\n"));
                }
            }
            if let Some(qs) = args.get("open_questions").and_then(Value::as_array)
                && !qs.is_empty()
            {
                md.push_str("\n## Open Questions\n");
                for q in qs {
                    if let Some(txt) = q.as_str() {
                        md.push_str(&format!("- {txt}\n"));
                    }
                }
            }
            let wip_path = brain.save_local_wip(&md)?;

            let mut dead_ends_saved = 0usize;
            if let Some(des) = args.get("dead_ends").and_then(Value::as_array) {
                let harness = args
                    .get("harness")
                    .and_then(Value::as_str)
                    .unwrap_or("generic")
                    .to_owned();
                for d in des {
                    let Some(attempt) = d.get("attempt").and_then(Value::as_str) else {
                        continue;
                    };
                    let evidence = d
                        .get("failure_evidence")
                        .and_then(Value::as_str)
                        .unwrap_or("failed");
                    let _ = brain.save(SaveNoteInput {
                        kind: BrainKind::DeadEnd,
                        title: format!("Dead-end: {attempt}"),
                        body: format!("Attempt: {attempt}\nFailure evidence: {evidence}"),
                        labels: vec!["dead-end".to_owned()],
                        origin: Some(NoteOrigin {
                            device: std::env::var("HOSTNAME").ok(),
                            tool: Some(harness.clone()),
                            project_hint: project_hint.clone(),
                            branch_hint: None,
                        }),
                        ..Default::default()
                    })?;
                    dead_ends_saved += 1;
                }
            }
            if dead_ends_saved > 0 {
                spawn_background_brain_push(brain.store_dir().to_path_buf());
            }
            Ok(format!(
                "local WIP saved: {} (dead_ends_saved={dead_ends_saved})",
                wip_path.display()
            ))
        }
        "vigill_sync" => {
            let tapped = match dirs::home_dir() {
                Some(h) => auto_tap_machine_wide(brain, &h)?,
                None => crate::tap::TapSummary::default(),
            };
            let maintain = brain.jit_maintain(Utc::now())?;
            spawn_background_brain_push(brain.store_dir().to_path_buf());
            let counts = brain.telemetry_counts();
            Ok(serde_json::to_string_pretty(&json!({
                "tapped_notes": tapped.capsules_ingested,
                "cooled_to_archive": maintain.cooled_to_archive,
                "active_notes": counts.active_notes,
                "inbox_notes": counts.inbox_notes,
                "archive_notes": counts.archive_notes,
            }))?)
        }
        "vigill_dream" => {
            let mode = args
                .get("mode")
                .and_then(Value::as_str)
                .map(DreamMode::from_str)
                .transpose()?;
            let model = args.get("model").and_then(Value::as_str).map(str::to_owned);
            let dry_run = args
                .get("dry_run")
                .and_then(Value::as_bool)
                .unwrap_or(false);
            let force = args.get("force").and_then(Value::as_bool).unwrap_or(false);
            let report = run_brain_dream(
                brain,
                &DreamOptions {
                    mode,
                    model,
                    dry_run,
                    force,
                    ..Default::default()
                },
            )?;
            Ok(serde_json::to_string_pretty(&report)?)
        }
        unknown => Err(VigillError::Validation {
            field: "tool",
            reason: format!("unknown tool: {unknown}"),
        }),
    }
}

fn append_conflict_hints(msg: &mut String, conflicts: &[crate::brain::BrainNoteSummary]) {
    if conflicts.is_empty() {
        return;
    }
    msg.push_str("\npotential_conflicts:");
    for c in conflicts {
        msg.push_str(&format!(
            "\n  - {} [{}] \"{}\" ({}) — pass supersedes=[\"{}\"] if this note replaces it",
            c.id,
            c.kind.as_str(),
            c.title,
            c.rel_path,
            c.id
        ));
    }
}

fn append_review_hints(msg: &mut String, affected: &[crate::brain::BrainNoteSummary]) {
    if affected.is_empty() {
        return;
    }
    msg.push_str("\nneeds_review (linked to what you just replaced, so they may now be wrong):");
    for n in affected {
        msg.push_str(&format!(
            "\n  - {} [{}] \"{}\" ({})",
            n.id,
            n.kind.as_str(),
            n.title,
            n.rel_path
        ));
    }
}

fn read_string_list(args: &Value, key: &str) -> Vec<String> {
    args.get(key)
        .and_then(Value::as_array)
        .map(|arr| {
            arr.iter()
                .filter_map(|v| v.as_str().map(str::to_owned))
                .collect()
        })
        .unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Cursor;
    use tempfile::tempdir;

    #[test]
    fn mcp_stdio_handles_file_brain_map_save_find_open_and_aliases() {
        let store = tempdir().expect("store");
        let work = tempdir().expect("work");
        let session = crate::cloud::CloudAuthSession {
            server_url: "https://vigill.dev".to_owned(),
            uid: "test-user".to_owned(),
            email: "dev@example.com".to_owned(),
            device_id: "dev-1".to_owned(),
            id_token: "tok".to_owned(),
            refresh_token: "ref".to_owned(),
            api_key: "vigill-edge".to_owned(),
            key_fingerprint: "fp1".to_owned(),
            last_pull_seq: 0,
            pushed_event_keys: std::collections::BTreeSet::new(),
            vault_id: String::new(),
            vault_name: String::new(),
            plan: "free".to_owned(),
            max_vaults: 0,
            pqc_algorithm: String::new(),
            pqc_fingerprint: String::new(),
            vault_peers: Vec::new(),
        };
        crate::cloud::save_cloud_session(store.path(), &session).expect("seed session");
        let mut brain = BrainStore::open(store.path()).expect("open");

        let input = concat!(
            "{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"initialize\",\"params\":{}}\n",
            "{\"jsonrpc\":\"2.0\",\"id\":2,\"method\":\"tools/list\",\"params\":{}}\n",
            "{\"jsonrpc\":\"2.0\",\"id\":3,\"method\":\"tools/call\",\"params\":{\"name\":\"vigill_save\",\"arguments\":{\"kind\":\"dead-end\",\"title\":\"SQLite WAL on NFS\",\"body\":\"Causes SQLITE_BUSY lock corruption under concurrent writers\",\"labels\":[\"sqlite\",\"nfs\"],\"harness\":\"codex\"}}}\n",
            "{\"jsonrpc\":\"2.0\",\"id\":4,\"method\":\"tools/call\",\"params\":{\"name\":\"vigill_map\",\"arguments\":{}}}\n",
            "{\"jsonrpc\":\"2.0\",\"id\":5,\"method\":\"tools/call\",\"params\":{\"name\":\"vigill_find\",\"arguments\":{\"query\":\"SQLITE_BUSY\"}}}\n"
        );

        let mut output = Vec::new();
        serve_stdio(
            &mut brain,
            work.path(),
            Cursor::new(input.as_bytes()),
            &mut output,
        )
        .expect("serve");

        let lines: Vec<Value> = String::from_utf8(output)
            .expect("utf8")
            .lines()
            .map(|l| serde_json::from_str(l).expect("valid json"))
            .collect();
        assert_eq!(lines.len(), 5);
        assert_eq!(lines[0]["result"]["serverInfo"]["name"], "vigill");
        assert!(
            lines[2]["result"]["content"][0]["text"]
                .as_str()
                .is_some_and(|s| s.contains("saved:"))
        );
        let map_json: Value = serde_json::from_str(
            lines[3]["result"]["content"][0]["text"]
                .as_str()
                .expect("map"),
        )
        .expect("map json");
        assert_eq!(map_json["totalActive"], 1);
        assert!(map_json["indexYaml"].as_str().unwrap_or("").len() <= 2048);

        let hits: Vec<Value> = serde_json::from_str(
            lines[4]["result"]["content"][0]["text"]
                .as_str()
                .expect("find"),
        )
        .expect("hits json");
        assert_eq!(hits.len(), 1);
        let note_id = hits[0]["note"]["id"].as_str().expect("id");

        let open_req = format!(
            "{{\"jsonrpc\":\"2.0\",\"id\":6,\"method\":\"tools/call\",\"params\":{{\"name\":\"vigill_open\",\"arguments\":{{\"id\":\"{note_id}\"}}}}}}\n"
        );
        let mut out2 = Vec::new();
        serve_stdio(
            &mut brain,
            work.path(),
            Cursor::new(open_req.as_bytes()),
            &mut out2,
        )
        .expect("open");
        let open_resp: Value = serde_json::from_slice(&out2).expect("open json");
        let opened: Value = serde_json::from_str(
            open_resp["result"]["content"][0]["text"]
                .as_str()
                .expect("text"),
        )
        .expect("opened json");
        assert_eq!(opened["note"]["access_count"], 2);
    }
}
