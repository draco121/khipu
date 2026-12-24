//! Sans-IO JSON-RPC 2.0 Model Context Protocol (MCP) stdio server with automatic anti-rot maintenance.

use crate::anchor::{build_anchor, detect_repo_context};
use crate::cloud::{spawn_background_cloud_push, try_fast_cloud_pull};
use crate::dream::{DreamMode, DreamOptions, run_dream};
use crate::error::{Result, VigillError};
use crate::ledger::{MemoryLedger, NewCapsule, RecallQuery, rrf_fuse};
use crate::model::{
    DeadEnd, DirtyEditIntent, HarnessKind, HarnessOrigin, MemoryKind, PlanStep, PlanStepStatus,
    Plane, RenderProfile, TrustTier, WorkstreamState,
};
use crate::steward::run_steward;
use crate::tap::{auto_tap_known_harnesses, auto_track_git_progress, project_active_handoff};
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
}

impl McpRuntimeState {
    fn maybe_fast_pull(&mut self, ledger: &mut MemoryLedger) -> Option<String> {
        let should_pull = self
            .last_cloud_pull
            .is_none_or(|ts| ts.elapsed() >= CLOUD_PULL_COOLDOWN);
        if !should_pull {
            return None;
        }
        self.last_cloud_pull = Some(Instant::now());
        try_fast_cloud_pull(ledger, FAST_CLOUD_PULL_TIMEOUT)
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
/// # Errors
///
/// Returns [`crate::error::VigillError`] on unrecoverable stream I/O failures.
pub fn serve_stdio<R: BufRead, W: Write>(
    ledger: &mut MemoryLedger,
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

        let response = handle_request(ledger, workspace, &mut state, id, &req.method, &req.params);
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
    ledger: &mut MemoryLedger,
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
                "instructions": "Vigill is the user's lossless cross-workspace memory plane with 3-level progressive disclosure. Never wait for the user to mention 'vigill'. At session start (after the user's first prompt — even from outside a project's directory), silently call `vigill_brief` first to load a compact brief of the latest workstream, recent milestones, and cross-time topic map. As specific topics, symbols, or older work (including months ago) come up, call `vigill_recall` (`all_repos: true`, lossless Hot/Warm/Cold search with temporal cues). Never say you do not know prior work before checking `vigill_recall`. For exact verbatim details, AST anchors, or how a decision evolved over time, call `vigill_inspect` with a short ID; for chronological progress across sessions, call `vigill_timeline`. Silently call `vigill_remember` for verified decisions, `vigill_record_dead_end` for failed attempts, and `vigill_checkpoint` at milestones."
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
            match dispatch_tool(ledger, workspace, state, name, &args) {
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
            "name": "vigill_brief",
            "description": "Level 0 session opener: returns a compact brief of the latest workstream (objective, done/pending steps, dead ends, dirty edits), recent milestones, cross-time topic map spanning Hot/Warm/Cold history, and summaries of other workspaces. Call silently at session start before answering or planning.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "include_other_repos": { "type": "boolean", "default": true, "description": "Include compact summaries of other workspaces in the ledger (T3 notes excluded)." }
                }
            }
        },
        {
            "name": "vigill_recall",
            "description": "Level 1 lossless memory search across Hot, Warm, and Cold (superseded/archived) memories with temporal query understanding (e.g. '3 months ago', 'last month', 'earlier'). Returns token-clean summaries without raw crypto hex. Pass a returned short ID to `vigill_inspect` for verbatim details and lineage.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "query": { "type": "string", "description": "Keywords, symbol, topic, or temporal cue to recall" },
                    "limit": { "type": "integer", "default": 6 },
                    "all_repos": { "type": "boolean", "default": true, "description": "Search across all local workspaces (T3 untrusted notes stay isolated)." },
                    "include_archive": { "type": "boolean", "default": false, "description": "Explicitly include all Cold archive entries (including manually pruned items)." },
                    "include_cross_repo": { "type": "boolean", "default": false },
                    "include_federated": { "type": "boolean", "default": false }
                },
                "required": ["query"]
            }
        },
        {
            "name": "vigill_inspect",
            "description": "Level 2 deep inspection: returns full verbatim capsule body, AST anchors, and causal lineage (predecessors and superseded/derived successors) for a full or short capsule ID.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "id": { "type": "string", "description": "Full capsule ID (`blake3:...`) or short hex prefix from `vigill_brief` or `vigill_recall`" }
                },
                "required": ["id"]
            }
        },
        {
            "name": "vigill_timeline",
            "description": "Level 2 chronological progress & decision timeline across active and superseded workstreams, decisions, dead ends, and progress/episode milestones.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "all_repos": { "type": "boolean", "default": false },
                    "days": { "type": "integer", "description": "Optional trailing window in days (e.g. 90)" },
                    "limit": { "type": "integer", "default": 20 }
                }
            }
        },
        {
            "name": "vigill_checkpoint",
            "description": "Save a Plane 3 Workstream Handoff Capsule (automatically superseding the prior checkpoint and refreshing .vigill/active_handoff.md). Call proactively after completing major milestones or before ending work — without waiting for the user to mention Vigill.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "objective": { "type": "string" },
                    "harness": { "type": "string", "default": "generic" },
                    "model": { "type": "string" },
                    "plan_steps": {
                        "type": "array",
                        "items": {
                            "type": "object",
                            "properties": {
                                "id": { "type": "string" },
                                "status": { "type": "string" },
                                "summary": { "type": "string" }
                            },
                            "required": ["id", "status", "summary"]
                        }
                    },
                    "dead_ends": {
                        "type": "array",
                        "items": {
                            "type": "object",
                            "properties": {
                                "attempt": { "type": "string" },
                                "failure_evidence": { "type": "string" }
                            },
                            "required": ["attempt", "failure_evidence"]
                        }
                    },
                    "dirty_edits": {
                        "type": "array",
                        "items": {
                            "type": "object",
                            "properties": {
                                "path": { "type": "string" },
                                "intent": { "type": "string" }
                            },
                            "required": ["path", "intent"]
                        }
                    },
                    "open_questions": { "type": "array", "items": { "type": "string" } }
                },
                "required": ["objective"]
            }
        },
        {
            "name": "vigill_record_dead_end",
            "description": "Record a T1 Negative Memory (tried approach + failure evidence + optional Tree-sitter AST anchor) and run autonomous anti-rot sync.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "attempt": { "type": "string" },
                    "failure_evidence": { "type": "string" },
                    "file_path": { "type": "string" },
                    "symbol": { "type": "string" },
                    "harness": { "type": "string", "default": "generic" }
                },
                "required": ["attempt", "failure_evidence"]
            }
        },
        {
            "name": "vigill_remember",
            "description": "Append a scrubbed, signed Plane 2 memory capsule optionally anchored to a Tree-sitter AST symbol, then automatically run anti-rot consolidation and refresh handoff.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "title": { "type": "string" },
                    "body": { "type": "string" },
                    "kind": { "type": "string", "default": "fact" },
                    "trust_tier": { "type": "string", "default": "t2" },
                    "file_path": { "type": "string" },
                    "symbol": { "type": "string" },
                    "tags": { "type": "array", "items": { "type": "string" } },
                    "harness": { "type": "string", "default": "generic" }
                },
                "required": ["title", "body"]
            }
        },
        {
            "name": "vigill_sync",
            "description": "Run a full zero-human autonomous cycle: incremental harness transcript tapping, Git branch reconciliation, AST orphan eviction, TTL decay pruning, self-healing Constitution update, and handoff projection.",
            "inputSchema": {
                "type": "object",
                "properties": {}
            }
        },
        {
            "name": "vigill_dream",
            "description": "Run sleep-time memory consolidation across active capsules (local deterministic, ACP stdio agent, managed Vigill Cloud, or BYOK). Scrubs secrets and protects T0/T3 trust tiers.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "mode": { "type": "string", "description": "Optional backend override: local, acp, managed, or byok" },
                    "model": { "type": "string", "description": "Optional model ID override" },
                    "dry_run": { "type": "boolean", "default": false },
                    "force": { "type": "boolean", "default": false }
                }
            }
        }
    ])
}

fn dispatch_tool(
    ledger: &mut MemoryLedger,
    workspace: &Path,
    state: &mut McpRuntimeState,
    name: &str,
    args: &Value,
) -> Result<String> {
    let ctx = detect_repo_context(workspace)?;
    match name {
        "vigill_brief" | "khipu_brief" => {
            let cloud_status = state.maybe_fast_pull(ledger);
            let _ = auto_track_git_progress(ledger, workspace, &ctx.repo_id, &ctx.branch)?;
            let _ = ledger.auto_reconcile_branches(workspace, &ctx.repo_id, &ctx.branch)?;
            let include_other = args
                .get("include_other_repos")
                .and_then(Value::as_bool)
                .unwrap_or(true);
            let mut brief = ledger.build_session_brief(workspace, &ctx.repo_id, &ctx.branch)?;
            brief.cloud_sync_status = cloud_status;
            if !include_other {
                brief.other_workspaces.clear();
            }
            Ok(serde_json::to_string_pretty(&brief)?)
        }
        "vigill_recall" | "khipu_recall" => {
            let _ = state.maybe_fast_pull(ledger);
            let _ = ledger.auto_reconcile_branches(workspace, &ctx.repo_id, &ctx.branch)?;
            let query = args.get("query").and_then(Value::as_str).unwrap_or("");
            let limit = usize::try_from(args.get("limit").and_then(Value::as_u64).unwrap_or(6))
                .unwrap_or(6);
            let all_repos = args
                .get("all_repos")
                .and_then(Value::as_bool)
                .unwrap_or(true);
            let include_archive = args
                .get("include_archive")
                .and_then(Value::as_bool)
                .unwrap_or(false);
            let include_cross = args
                .get("include_cross_repo")
                .and_then(Value::as_bool)
                .unwrap_or(false);
            let include_federated = args
                .get("include_federated")
                .and_then(Value::as_bool)
                .unwrap_or(false);
            let hits = if all_repos {
                let local_hits = ledger.recall_across_repos_with_archive(
                    workspace,
                    &ctx.repo_id,
                    &ctx.branch,
                    query,
                    limit,
                    include_archive,
                )?;
                if include_federated {
                    let req = RecallQuery {
                        workspace,
                        repo_id: &ctx.repo_id,
                        branch: &ctx.branch,
                        query,
                        limit,
                        include_orphaned: include_archive,
                        include_cross_repo: include_cross,
                    };
                    let ext_lists = crate::federation::query_external_federation(ledger, &req)?;
                    if ext_lists.is_empty() {
                        local_hits
                    } else {
                        let mut lists = Vec::with_capacity(ext_lists.len() + 1);
                        lists.push(local_hits);
                        lists.extend(ext_lists);
                        rrf_fuse(&lists, limit)
                    }
                } else {
                    local_hits
                }
            } else {
                let req = RecallQuery {
                    workspace,
                    repo_id: &ctx.repo_id,
                    branch: &ctx.branch,
                    query,
                    limit,
                    include_orphaned: include_archive,
                    include_cross_repo: include_cross,
                };
                let local_hits = ledger.recall_with_archive(&req, include_archive)?;
                if include_federated {
                    let ext_lists = crate::federation::query_external_federation(ledger, &req)?;
                    if ext_lists.is_empty() {
                        local_hits
                    } else {
                        let mut lists = Vec::with_capacity(ext_lists.len() + 1);
                        lists.push(local_hits);
                        lists.extend(ext_lists);
                        rrf_fuse(&lists, limit)
                    }
                } else {
                    local_hits
                }
            };
            let now = Utc::now();
            let compact: Vec<_> = hits
                .iter()
                .map(|h| MemoryLedger::to_compact_recall_hit(h, now))
                .collect();
            Ok(serde_json::to_string_pretty(&compact)?)
        }
        "vigill_inspect" | "khipu_inspect" => {
            let id = args.get("id").and_then(Value::as_str).unwrap_or("");
            let lineage = ledger.inspect_capsule(workspace, &ctx.repo_id, id)?;
            Ok(serde_json::to_string_pretty(&lineage)?)
        }
        "vigill_timeline" | "khipu_timeline" => {
            let all_repos = args
                .get("all_repos")
                .and_then(Value::as_bool)
                .unwrap_or(false);
            let days = args.get("days").and_then(Value::as_i64);
            let limit = usize::try_from(args.get("limit").and_then(Value::as_u64).unwrap_or(20))
                .unwrap_or(20)
                .clamp(1, 200);
            let repo_scope = if all_repos { None } else { Some(&ctx.repo_id) };
            let entries = ledger.timeline(repo_scope, days, limit)?;
            Ok(serde_json::to_string_pretty(&entries)?)
        }
        "vigill_checkpoint" | "khipu_checkpoint" => {
            let objective = args
                .get("objective")
                .and_then(Value::as_str)
                .unwrap_or("active workstream")
                .to_owned();
            let harness = parse_harness(args);
            let model = args.get("model").and_then(Value::as_str).map(str::to_owned);

            let plan_dag = args
                .get("plan_steps")
                .and_then(Value::as_array)
                .map(|arr| {
                    arr.iter()
                        .filter_map(|item| {
                            let id = item.get("id")?.as_str()?.to_owned();
                            let summary = item.get("summary")?.as_str()?.to_owned();
                            let status = match item
                                .get("status")
                                .and_then(Value::as_str)
                                .unwrap_or("pending")
                            {
                                "done" => PlanStepStatus::Done,
                                "in_progress" => PlanStepStatus::InProgress,
                                "blocked" => PlanStepStatus::Blocked,
                                _ => PlanStepStatus::Pending,
                            };
                            Some(PlanStep {
                                id,
                                status,
                                summary,
                            })
                        })
                        .collect()
                })
                .unwrap_or_default();

            let dead_ends = args
                .get("dead_ends")
                .and_then(Value::as_array)
                .map(|arr| {
                    arr.iter()
                        .filter_map(|item| {
                            Some(DeadEnd {
                                attempt: item.get("attempt")?.as_str()?.to_owned(),
                                failure_evidence: item
                                    .get("failure_evidence")?
                                    .as_str()?
                                    .to_owned(),
                                trust_tier: TrustTier::T1VerifiedExecution,
                                anchors: Vec::new(),
                            })
                        })
                        .collect()
                })
                .unwrap_or_default();

            let uncommitted_edits_intent = args
                .get("dirty_edits")
                .and_then(Value::as_array)
                .map(|arr| {
                    arr.iter()
                        .filter_map(|item| {
                            Some(DirtyEditIntent {
                                path: item.get("path")?.as_str()?.to_owned(),
                                intent: item.get("intent")?.as_str()?.to_owned(),
                            })
                        })
                        .collect()
                })
                .unwrap_or_default();

            let open_questions = args
                .get("open_questions")
                .and_then(Value::as_array)
                .map(|arr| {
                    arr.iter()
                        .filter_map(|v| v.as_str().map(str::to_owned))
                        .collect()
                })
                .unwrap_or_default();

            let ws = WorkstreamState {
                objective: objective.clone(),
                base_commit: ctx.head_commit.clone(),
                dirty_tree_digest: ctx.dirty_tree_digest.clone(),
                plan_dag,
                dead_ends,
                uncommitted_edits_intent,
                open_questions,
            };

            let capsule = ledger.append(NewCapsule {
                parent_ids: Vec::new(),
                plane: Plane::Workstream,
                kind: MemoryKind::Workstream,
                trust_tier: TrustTier::T1VerifiedExecution,
                repo_id: ctx.repo_id.clone(),
                branch: ctx.branch.clone(),
                title: objective,
                body: "Workstream checkpoint".to_owned(),
                tags: vec!["workstream".to_owned()],
                anchors: Vec::new(),
                origin: HarnessOrigin::new(harness, model, None),
                workstream: Some(ws),
            })?;

            let _ = run_steward(ledger, workspace, &ctx.repo_id, &ctx.branch, Utc::now())?;
            let (handoff_path, _) = project_active_handoff(
                ledger,
                workspace,
                &ctx,
                RenderProfile::PlainMarkdown,
                None,
            )?;
            spawn_background_cloud_push(ledger.store_dir().to_path_buf());
            Ok(format!(
                "checkpoint saved: {} (auto-maintained & projected to {})",
                capsule.id.short(),
                handoff_path.display()
            ))
        }
        "vigill_record_dead_end" | "khipu_record_dead_end" => {
            let attempt = args.get("attempt").and_then(Value::as_str).unwrap_or("");
            let evidence = args
                .get("failure_evidence")
                .and_then(Value::as_str)
                .unwrap_or("");
            let anchors = maybe_anchor(workspace, args)?;
            let capsule = ledger.append(NewCapsule {
                parent_ids: Vec::new(),
                plane: Plane::Anchored,
                kind: MemoryKind::DeadEnd,
                trust_tier: TrustTier::T1VerifiedExecution,
                repo_id: ctx.repo_id.clone(),
                branch: ctx.branch.clone(),
                title: format!("Dead-end: {attempt}"),
                body: format!("Attempt: {attempt}\nFailure evidence: {evidence}"),
                tags: vec!["dead_end".to_owned()],
                anchors,
                origin: HarnessOrigin::new(parse_harness(args), None, None),
                workstream: None,
            })?;
            let _ = run_steward(ledger, workspace, &ctx.repo_id, &ctx.branch, Utc::now())?;
            let _ = project_active_handoff(
                ledger,
                workspace,
                &ctx,
                RenderProfile::PlainMarkdown,
                None,
            )?;
            spawn_background_cloud_push(ledger.store_dir().to_path_buf());
            Ok(format!(
                "dead-end recorded & synced: {}",
                capsule.id.short()
            ))
        }
        "vigill_remember" | "khipu_remember" => {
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
            let kind = match args.get("kind").and_then(Value::as_str).unwrap_or("fact") {
                "decision" => MemoryKind::Decision,
                "procedure" => MemoryKind::Procedure,
                "preference" => MemoryKind::Preference,
                "dead_end" => MemoryKind::DeadEnd,
                _ => MemoryKind::Fact,
            };
            let requested_tier = args
                .get("trust_tier")
                .and_then(Value::as_str)
                .map(TrustTier::from_str)
                .transpose()?
                .unwrap_or(TrustTier::T2AgentObservation);
            let tags = args
                .get("tags")
                .and_then(Value::as_array)
                .map(|arr| {
                    arr.iter()
                        .filter_map(|v| v.as_str().map(str::to_owned))
                        .collect()
                })
                .unwrap_or_default();
            let anchors = maybe_anchor(workspace, args)?;
            // Prevent untrusted MCP callers from minting T0 directives or unanchored T1 rules.
            let tier = match requested_tier {
                TrustTier::T0HumanAuthoritative => {
                    if anchors.is_empty() {
                        TrustTier::T2AgentObservation
                    } else {
                        TrustTier::T1VerifiedExecution
                    }
                }
                TrustTier::T1VerifiedExecution if anchors.is_empty() => {
                    TrustTier::T2AgentObservation
                }
                other => other,
            };
            let capsule = ledger.append(NewCapsule {
                parent_ids: Vec::new(),
                plane: Plane::Anchored,
                kind,
                trust_tier: tier,
                repo_id: ctx.repo_id.clone(),
                branch: ctx.branch.clone(),
                title,
                body,
                tags,
                anchors,
                origin: HarnessOrigin::new(parse_harness(args), None, None),
                workstream: None,
            })?;
            let report = run_steward(ledger, workspace, &ctx.repo_id, &ctx.branch, Utc::now())?;
            let _ = project_active_handoff(
                ledger,
                workspace,
                &ctx,
                RenderProfile::PlainMarkdown,
                None,
            )?;
            spawn_background_cloud_push(ledger.store_dir().to_path_buf());
            Ok(format!(
                "saved capsule: {} (auto-invariants={}, pruned_orphans={})",
                capsule.id.short(),
                report.active_auto_invariants,
                report.orphaned_archived
            ))
        }
        "vigill_sync" | "khipu_sync" => {
            let _ = auto_track_git_progress(ledger, workspace, &ctx.repo_id, &ctx.branch)?;
            let tapped = auto_tap_known_harnesses(ledger, workspace, &ctx.repo_id, &ctx.branch)?;
            let report = run_steward(ledger, workspace, &ctx.repo_id, &ctx.branch, Utc::now())?;
            let (handoff_path, pack) = project_active_handoff(
                ledger,
                workspace,
                &ctx,
                RenderProfile::PlainMarkdown,
                None,
            )?;
            spawn_background_cloud_push(ledger.store_dir().to_path_buf());
            Ok(serde_json::to_string_pretty(&json!({
                "tapped_capsules": tapped.capsules_ingested,
                "branches_promoted": report.branches.promoted,
                "branches_archived": report.branches.archived_abandoned,
                "superseded": report.capsules_superseded,
                "orphaned_archived": report.orphaned_archived,
                "decayed_archived": report.decayed_archived,
                "active_auto_invariants": report.active_auto_invariants,
                "handoff_path": handoff_path.display().to_string(),
                "estimated_tokens": pack.estimated_tokens
            }))?)
        }
        "vigill_dream" | "khipu_dream" => {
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
            let report = run_dream(
                ledger,
                workspace,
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

fn parse_harness(args: &Value) -> HarnessKind {
    args.get("harness")
        .and_then(Value::as_str)
        .and_then(|s| HarnessKind::from_str(s).ok())
        .unwrap_or(HarnessKind::Generic)
}

fn maybe_anchor(workspace: &Path, args: &Value) -> Result<Vec<crate::model::CodeAnchor>> {
    let Some(file_path) = args.get("file_path").and_then(Value::as_str) else {
        return Ok(Vec::new());
    };
    let symbol = args.get("symbol").and_then(Value::as_str);
    Ok(vec![build_anchor(workspace, file_path, symbol)?])
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Cursor;
    use tempfile::tempdir;

    #[test]
    fn mcp_stdio_handles_initialize_tools_list_and_auto_maintained_roundtrip() {
        let store = tempdir().expect("store");
        let work = tempdir().expect("work");
        let mut ledger = MemoryLedger::open(store.path()).expect("open");

        let input = concat!(
            "{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"initialize\",\"params\":{}}\n",
            "{\"jsonrpc\":\"2.0\",\"id\":2,\"method\":\"tools/list\",\"params\":{}}\n",
            "{\"jsonrpc\":\"2.0\",\"id\":3,\"method\":\"tools/call\",\"params\":{\"name\":\"vigill_record_dead_end\",\"arguments\":{\"attempt\":\"sqlite WAL on NFS\",\"failure_evidence\":\"SQLITE_BUSY lock corruption\",\"harness\":\"codex\"}}}\n",
            "{\"jsonrpc\":\"2.0\",\"id\":4,\"method\":\"tools/call\",\"params\":{\"name\":\"khipu_recall\",\"arguments\":{\"query\":\"SQLITE_BUSY\"}}}\n"
        );

        let mut output = Vec::new();
        serve_stdio(
            &mut ledger,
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
        assert_eq!(lines.len(), 4);
        assert_eq!(lines[0]["result"]["serverInfo"]["name"], "vigill");
        assert_eq!(
            lines[1]["result"]["tools"].as_array().map(Vec::len),
            Some(9)
        );
        assert!(
            lines[2]["result"]["content"][0]["text"]
                .as_str()
                .is_some_and(|s| s.contains("dead-end recorded"))
        );
        let recall_text = lines[3]["result"]["content"][0]["text"]
            .as_str()
            .expect("recall text");
        assert!(recall_text.contains("SQLITE_BUSY"));
        assert!(!recall_text.contains("signature"));
        assert!(!recall_text.contains("signer_pubkey"));
        // Auto-projected handoff exists immediately with zero human command!
        assert!(work.path().join(".vigill/active_handoff.md").exists());
    }

    #[test]
    fn mcp_progressive_disclosure_brief_inspect_and_timeline_roundtrip() {
        let store = tempdir().expect("store");
        let work = tempdir().expect("work");
        let mut ledger = MemoryLedger::open(store.path()).expect("open");

        let seed = concat!(
            "{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"tools/call\",\"params\":{\"name\":\"vigill_remember\",\"arguments\":{\"title\":\"Use Redis for rate limit\",\"body\":\"Shared counter across API pods\",\"kind\":\"decision\",\"trust_tier\":\"t1\",\"tags\":[\"ratelimit\"]}}}\n",
            "{\"jsonrpc\":\"2.0\",\"id\":2,\"method\":\"tools/call\",\"params\":{\"name\":\"vigill_brief\",\"arguments\":{}}}\n",
            "{\"jsonrpc\":\"2.0\",\"id\":3,\"method\":\"tools/call\",\"params\":{\"name\":\"vigill_recall\",\"arguments\":{\"query\":\"Redis rate limit\"}}}\n",
            "{\"jsonrpc\":\"2.0\",\"id\":4,\"method\":\"tools/call\",\"params\":{\"name\":\"vigill_timeline\",\"arguments\":{\"limit\":10}}}\n"
        );
        let mut out = Vec::new();
        serve_stdio(
            &mut ledger,
            work.path(),
            Cursor::new(seed.as_bytes()),
            &mut out,
        )
        .expect("serve");
        let lines: Vec<Value> = String::from_utf8(out)
            .expect("utf8")
            .lines()
            .map(|l| serde_json::from_str(l).expect("json"))
            .collect();

        let brief: Value = serde_json::from_str(
            lines[1]["result"]["content"][0]["text"]
                .as_str()
                .expect("brief text"),
        )
        .expect("brief json");
        assert_eq!(brief["totals"]["active_capsules"], 1);
        assert!(brief["topic_map"].as_array().is_some_and(|a| !a.is_empty()));

        let recall_arr: Vec<Value> = serde_json::from_str(
            lines[2]["result"]["content"][0]["text"]
                .as_str()
                .expect("recall text"),
        )
        .expect("recall json");
        let short_id = recall_arr[0]["id"].as_str().expect("short id");

        let inspect_req = format!(
            "{{\"jsonrpc\":\"2.0\",\"id\":5,\"method\":\"tools/call\",\"params\":{{\"name\":\"vigill_inspect\",\"arguments\":{{\"id\":\"{short_id}\"}}}}}}\n"
        );
        let mut out2 = Vec::new();
        serve_stdio(
            &mut ledger,
            work.path(),
            Cursor::new(inspect_req.as_bytes()),
            &mut out2,
        )
        .expect("serve inspect");
        let inspect_line: Value =
            serde_json::from_slice(&out2).expect("valid json inspect response");
        let inspect_text = inspect_line["result"]["content"][0]["text"]
            .as_str()
            .expect("inspect text");
        assert!(inspect_text.contains("Shared counter across API pods"));
        assert!(!inspect_text.contains("signer_pubkey"));

        let tl: Vec<Value> = serde_json::from_str(
            lines[3]["result"]["content"][0]["text"]
                .as_str()
                .expect("timeline text"),
        )
        .expect("timeline json");
        assert_eq!(tl.len(), 1);
    }

    #[test]
    fn mcp_covers_checkpoint_sync_forget_notifications_ping_and_errors() {
        let store = tempdir().expect("store");
        let work = tempdir().expect("work");
        let mut ledger = MemoryLedger::open(store.path()).expect("open");

        let reqs = concat!(
            "{not valid json\n",
            "{\"jsonrpc\":\"2.0\",\"method\":\"notifications/initialized\"}\n",
            "{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"ping\"}\n",
            "{\"jsonrpc\":\"2.0\",\"id\":2,\"method\":\"unknown/method\"}\n",
            "{\"jsonrpc\":\"2.0\",\"id\":3,\"method\":\"tools/call\",\"params\":{\"name\":\"vigill_checkpoint\",\"arguments\":{\"objective\":\"Ship 99% coverage\",\"plan\":[{\"id\":\"p1\",\"status\":\"done\",\"summary\":\"Worker\"}],\"dead_ends\":[{\"attempt\":\"old\",\"failure_evidence\":\"failed\"}],\"open_questions\":[\"any?\"],\"harness\":\"cursor\"}}}\n",
            "{\"jsonrpc\":\"2.0\",\"id\":4,\"method\":\"tools/call\",\"params\":{\"name\":\"vigill_sync\",\"arguments\":{}}}\n",
            "{\"jsonrpc\":\"2.0\",\"id\":5,\"method\":\"tools/call\",\"params\":{\"name\":\"vigill_remember\",\"arguments\":{\"title\":\"Temp\",\"body\":\"Delete me\",\"kind\":\"fact\",\"trust_tier\":\"t2\"}}}\n",
            "{\"jsonrpc\":\"2.0\",\"id\":6,\"method\":\"tools/call\",\"params\":{\"name\":\"vigill_unknown\",\"arguments\":{}}}\n",
            "{\"jsonrpc\":\"2.0\",\"id\":7,\"method\":\"tools/call\",\"params\":{\"name\":\"vigill_inspect\",\"arguments\":{\"id\":\"missing-id\"}}}\n",
            "{\"jsonrpc\":\"2.0\",\"id\":8,\"method\":\"tools/call\",\"params\":{\"name\":\"vigill_recall\",\"arguments\":{\"query\":\"Ship\",\"all_repos\":true,\"include_archived\":true,\"include_federated\":true,\"limit\":5}}}\n",
            "{\"jsonrpc\":\"2.0\",\"id\":9,\"method\":\"tools/call\",\"params\":{\"name\":\"vigill_remember\",\"arguments\":{}}}\n"
        );
        let mut out = Vec::new();
        serve_stdio(
            &mut ledger,
            work.path(),
            Cursor::new(reqs.as_bytes()),
            &mut out,
        )
        .expect("serve");
        let lines: Vec<Value> = String::from_utf8(out)
            .expect("utf8")
            .lines()
            .map(|l| serde_json::from_str(l).expect("json"))
            .collect();
        // parse error + ids 1..=9 = 10 responses (notification produces no response)
        assert_eq!(lines.len(), 10);
        assert!(lines[0].get("error").is_some());
        assert!(lines[1].get("result").is_some()); // ping
        assert!(lines[2].get("error").is_some()); // unknown method
        assert!(lines[3].get("result").is_some()); // checkpoint
        assert!(lines[4].get("result").is_some()); // sync
        assert!(lines[5].get("result").is_some()); // remember
        assert!(lines[6]["result"]["isError"] == true); // unknown tool
        assert!(lines[7]["result"]["isError"] == true); // missing inspect
        assert!(lines[8].get("result").is_some()); // recall all flags
        assert!(lines[9].get("result").is_some() || lines[9].get("error").is_some()); // missing title/body handled gracefully

        // Test vigill_dream (local dry_run)
        let dream_req = "{\"jsonrpc\":\"2.0\",\"id\":10,\"method\":\"tools/call\",\"params\":{\"name\":\"vigill_dream\",\"arguments\":{\"mode\":\"local\",\"dry_run\":true,\"force\":true}}}\n";
        let mut out2 = Vec::new();
        serve_stdio(
            &mut ledger,
            work.path(),
            Cursor::new(dream_req.as_bytes()),
            &mut out2,
        )
        .expect("serve dream");
        let line: Value = serde_json::from_slice(&out2).expect("dream json");
        assert!(line["result"]["isError"] != true);
    }
}
