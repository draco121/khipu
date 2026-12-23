//! Sans-IO JSON-RPC 2.0 Model Context Protocol (MCP) stdio server with automatic anti-rot maintenance.

use crate::anchor::{build_anchor, detect_repo_context};
use crate::dream::{DreamMode, DreamOptions, run_dream};
use crate::error::Result;
use crate::federation::recall_federated;
use crate::ledger::{MemoryLedger, NewCapsule, RecallQuery, rrf_fuse};
use crate::model::{
    DeadEnd, DirtyEditIntent, HarnessKind, HarnessOrigin, MemoryKind, PlanStep, PlanStepStatus,
    Plane, RenderProfile, TrustTier, WorkstreamState,
};
use crate::steward::run_steward;
use crate::tap::{auto_tap_known_harnesses, project_active_handoff};
use chrono::Utc;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::io::{BufRead, Write};
use std::path::Path;
use std::str::FromStr;

const PROTOCOL_VERSION: &str = "2024-11-05";

#[derive(Debug, Deserialize)]
struct RpcRequest {
    #[expect(dead_code, reason = "validated as JSON-RPC 2.0 envelope field")]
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

/// Runs the Khipu MCP JSON-RPC 2.0 server over arbitrary `reader`/`writer` streams (sans-IO design).
///
/// # Errors
///
/// Returns [`crate::error::KhipuError`] on unrecoverable stream I/O failures.
pub fn serve_stdio<R: BufRead, W: Write>(
    ledger: &mut MemoryLedger,
    workspace: &Path,
    mut reader: R,
    mut writer: W,
) -> Result<()> {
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

        let Some(id) = req.id else {
            continue;
        };

        let response = handle_request(ledger, workspace, id, &req.method, &req.params);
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
                    "name": "khipu",
                    "version": env!("CARGO_PKG_VERSION")
                },
                "instructions": "Khipu is the user's cross-workspace memory plane. Never wait for the user to mention 'khipu'. After receiving the user's first prompt in a session (and whenever they ask about prior work, project status, decisions, 'where are we on X', or 'pull up work on X' — even if the current directory is outside that project's workspace), call `khipu_recall` (`all_repos: true`) with project/topic keywords from the prompt before answering or planning. Silently call `khipu_remember` for verified decisions, `khipu_record_dead_end` for failed attempts, and `khipu_checkpoint` at milestones."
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
            match dispatch_tool(ledger, workspace, name, &args) {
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
            "name": "khipu_recall",
            "description": "Search Khipu memories across the current repo and all local workspaces (`all_repos: true` by default, enforcing T3 taint isolation). Call automatically after the user's first prompt or whenever they ask 'where are we on X', 'pull up work on X', or reference prior work — even from outside that project's directory.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "query": { "type": "string", "description": "Keywords or module/symbol topic to recall" },
                    "limit": { "type": "integer", "default": 6 },
                    "all_repos": { "type": "boolean", "default": true, "description": "Search across all local workspaces (T3 untrusted notes stay isolated)." },
                    "include_cross_repo": { "type": "boolean", "default": false },
                    "include_federated": { "type": "boolean", "default": false }
                },
                "required": ["query"]
            }
        },
        {
            "name": "khipu_checkpoint",
            "description": "Save a Plane 3 Workstream Handoff Capsule (automatically superseding the prior checkpoint and refreshing .khipu/active_handoff.md). Call proactively after completing major milestones or before ending work — without waiting for the user to mention Khipu.",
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
            "name": "khipu_record_dead_end",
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
            "name": "khipu_remember",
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
            "name": "khipu_sync",
            "description": "Run a full zero-human autonomous cycle: incremental harness transcript tapping, Git branch reconciliation, AST orphan eviction, TTL decay pruning, self-healing Constitution update, and handoff projection.",
            "inputSchema": {
                "type": "object",
                "properties": {}
            }
        },
        {
            "name": "khipu_dream",
            "description": "Run sleep-time memory consolidation across active capsules (local deterministic, ACP stdio agent, managed Khipu Cloud, or BYOK). Scrubs secrets and protects T0/T3 trust tiers.",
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
    name: &str,
    args: &Value,
) -> Result<String> {
    let ctx = detect_repo_context(workspace)?;
    match name {
        "khipu_recall" => {
            let _ = ledger.auto_reconcile_branches(workspace, &ctx.repo_id, &ctx.branch)?;
            let query = args.get("query").and_then(Value::as_str).unwrap_or("");
            let limit = usize::try_from(args.get("limit").and_then(Value::as_u64).unwrap_or(6))
                .unwrap_or(6);
            let all_repos = args
                .get("all_repos")
                .and_then(Value::as_bool)
                .unwrap_or(true);
            let include_cross = args
                .get("include_cross_repo")
                .and_then(Value::as_bool)
                .unwrap_or(false);
            let include_federated = args
                .get("include_federated")
                .and_then(Value::as_bool)
                .unwrap_or(false);
            let hits = if all_repos {
                let local_hits = ledger.recall_across_repos(
                    workspace,
                    &ctx.repo_id,
                    &ctx.branch,
                    query,
                    limit,
                )?;
                if include_federated {
                    let req = RecallQuery {
                        workspace,
                        repo_id: &ctx.repo_id,
                        branch: &ctx.branch,
                        query,
                        limit,
                        include_orphaned: false,
                        include_cross_repo: include_cross,
                    };
                    let fed_hits = recall_federated(ledger, &req)?;
                    rrf_fuse(&[local_hits, fed_hits], limit)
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
                    include_orphaned: false,
                    include_cross_repo: include_cross,
                };
                if include_federated {
                    recall_federated(ledger, &req)?
                } else {
                    ledger.recall(&req)?
                }
            };
            Ok(serde_json::to_string_pretty(&hits)?)
        }
        "khipu_checkpoint" => {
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
            Ok(format!(
                "checkpoint saved: {} (auto-maintained & projected to {})",
                capsule.id.short(),
                handoff_path.display()
            ))
        }
        "khipu_record_dead_end" => {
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
            Ok(format!(
                "dead-end recorded & synced: {}",
                capsule.id.short()
            ))
        }
        "khipu_remember" => {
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
            let tier = args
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
            Ok(format!(
                "saved capsule: {} (auto-invariants={}, pruned_orphans={})",
                capsule.id.short(),
                report.active_auto_invariants,
                report.orphaned_archived
            ))
        }
        "khipu_sync" => {
            let tapped = auto_tap_known_harnesses(ledger, workspace, &ctx.repo_id, &ctx.branch)?;
            let report = run_steward(ledger, workspace, &ctx.repo_id, &ctx.branch, Utc::now())?;
            let (handoff_path, pack) = project_active_handoff(
                ledger,
                workspace,
                &ctx,
                RenderProfile::PlainMarkdown,
                None,
            )?;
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
        "khipu_dream" => {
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
        unknown => Ok(format!("unknown tool: {unknown}")),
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
            "{\"jsonrpc\":\"2.0\",\"id\":3,\"method\":\"tools/call\",\"params\":{\"name\":\"khipu_record_dead_end\",\"arguments\":{\"attempt\":\"sqlite WAL on NFS\",\"failure_evidence\":\"SQLITE_BUSY lock corruption\",\"harness\":\"codex\"}}}\n",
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
        assert_eq!(lines[0]["result"]["serverInfo"]["name"], "khipu");
        assert_eq!(
            lines[1]["result"]["tools"].as_array().map(Vec::len),
            Some(6)
        );
        assert!(
            lines[2]["result"]["content"][0]["text"]
                .as_str()
                .is_some_and(|s| s.contains("dead-end recorded"))
        );
        assert!(
            lines[3]["result"]["content"][0]["text"]
                .as_str()
                .is_some_and(|s| s.contains("SQLITE_BUSY"))
        );
        // Auto-projected handoff exists immediately with zero human command!
        assert!(work.path().join(".khipu/active_handoff.md").exists());
    }
}
