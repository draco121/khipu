//! Read-only external stdio MCP federation bridge with strict `T3` taint isolation and RRF fusion.
//!
//! Configured optionally via `<store_dir>/federation.json`. External servers are strictly read-only:
//! Vigill only invokes their configured search/recall tool, never writes remote data into local
//! planes, scrubs credentials, neutralizes prompt injections, tags every external hit as
//! [`TrustTier::T3UntrustedExternal`], and fuses results with local recall via score-independent
//! [`crate::ledger::rrf_fuse`].

use crate::error::Result;
use crate::ledger::{MemoryLedger, RecallQuery, rrf_fuse};
use crate::model::{
    BranchName, CapsuleId, DriftStatus, HarnessKind, HarnessOrigin, MemoryCapsule, MemoryKind,
    Plane, RecallHit, RepoId, TrustTier,
};
use crate::security::{InjectionSanitizer, SecretScrubber};
use chrono::Utc;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::fs;
use std::io::{BufRead, BufReader, Write};
use std::path::Path;
use std::process::{Command, Stdio};

/// Configuration for a single read-only external stdio MCP knowledge server.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FederatedServerConfig {
    /// Human-readable server label (attached as a tag on federated hits).
    pub name: String,
    /// Executable command to spawn over stdio.
    pub command: String,
    /// Command-line arguments passed to `command`.
    #[serde(default)]
    pub args: Vec<String>,
    /// MCP tool name to invoke via `tools/call` (e.g. `vigill_recall`, `search_memory`).
    pub tool: String,
    /// JSON argument key carrying the query string (defaults to `"query"`).
    #[serde(default = "default_query_arg")]
    pub query_arg: String,
    /// Optional JSON argument key carrying the max result count (e.g. `"limit"`).
    #[serde(default)]
    pub limit_arg: Option<String>,
    /// Whether this server is active during federated recall.
    #[serde(default = "default_enabled")]
    pub enabled: bool,
}

fn default_query_arg() -> String {
    "query".to_owned()
}

const fn default_enabled() -> bool {
    true
}

/// Top-level federation configuration stored at `<store_dir>/federation.json`.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct FederationConfig {
    /// Read-only external stdio MCP servers to query during federated recall.
    #[serde(default)]
    pub servers: Vec<FederatedServerConfig>,
}

/// Loads `<store_dir>/federation.json` if present, returning an empty config when absent.
///
/// # Errors
///
/// Returns [`crate::error::VigillError`] if the file exists but cannot be read or parsed.
pub fn load_federation_config(store_dir: &Path) -> Result<FederationConfig> {
    let path = store_dir.join("federation.json");
    if !path.exists() {
        return Ok(FederationConfig::default());
    }
    let raw = fs::read_to_string(path)?;
    Ok(serde_json::from_str(&raw)?)
}

/// Queries all enabled external read-only MCP servers configured in `<store_dir>/federation.json`
/// without re-running local recall, applying `ledger.dlp_policy()` to all external snippets.
pub fn query_external_federation(
    ledger: &MemoryLedger,
    req: &RecallQuery<'_>,
) -> Result<Vec<Vec<RecallHit>>> {
    let config = load_federation_config(ledger.store_dir())?;
    let enabled: Vec<&FederatedServerConfig> =
        config.servers.iter().filter(|s| s.enabled).collect();
    if enabled.is_empty() || req.query.trim().is_empty() {
        return Ok(Vec::new());
    }

    let mut lists = Vec::with_capacity(enabled.len());
    for server in enabled {
        match query_federated_server_with_policy(
            server,
            req.repo_id,
            req.branch,
            req.query,
            req.limit,
            ledger.dlp_policy(),
        ) {
            Ok(hits) if !hits.is_empty() => lists.push(hits),
            Ok(_) => {}
            Err(err) => {
                tracing::warn!(
                    server = server.name,
                    error = %err,
                    "federated MCP server unavailable; continuing with local hits"
                );
            }
        }
    }
    Ok(lists)
}

/// Runs local hybrid recall on `ledger` and fuses read-only hits from all enabled external MCP
/// servers configured in `<store_dir>/federation.json` via score-independent [`rrf_fuse`].
///
/// External server failures are logged as warnings and never fail local recall.
///
/// # Errors
///
/// Returns [`crate::error::VigillError`] if local recall or federation config loading fails.
pub fn recall_federated(ledger: &MemoryLedger, req: &RecallQuery<'_>) -> Result<Vec<RecallHit>> {
    let local_hits = ledger.recall(req)?;
    let ext_lists = query_external_federation(ledger, req)?;
    if ext_lists.is_empty() {
        return Ok(local_hits);
    }

    let mut ranked_lists = Vec::with_capacity(ext_lists.len() + 1);
    ranked_lists.push(local_hits);
    ranked_lists.extend(ext_lists);
    Ok(rrf_fuse(&ranked_lists, req.limit))
}

/// Queries a single external read-only stdio MCP server via JSON-RPC 2.0 (`initialize` + `tools/call`),
/// wrapping every returned snippet as a scrubbed, injection-sanitized [`TrustTier::T3UntrustedExternal`] hit.
///
/// # Errors
///
/// Returns [`crate::error::VigillError`] if spawning the subprocess or parsing JSON-RPC fails.
pub fn query_federated_server(
    server: &FederatedServerConfig,
    repo_id: &RepoId,
    branch: &BranchName,
    query: &str,
    limit: usize,
) -> Result<Vec<RecallHit>> {
    let policy = crate::security::DlpPolicy::default();
    query_federated_server_with_policy(server, repo_id, branch, query, limit, &policy)
}

fn query_federated_server_with_policy(
    server: &FederatedServerConfig,
    repo_id: &RepoId,
    branch: &BranchName,
    query: &str,
    limit: usize,
    dlp_policy: &crate::security::DlpPolicy,
) -> Result<Vec<RecallHit>> {
    const FEDERATED_TIMEOUT: std::time::Duration = std::time::Duration::from_secs(5);
    let mut child = Command::new(&server.command)
        .args(&server.args)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()?;

    let mut call_args = serde_json::Map::new();
    call_args.insert(server.query_arg.clone(), json!(query));
    if let Some(ref limit_key) = server.limit_arg {
        call_args.insert(limit_key.clone(), json!(limit));
    }

    let init_req = json!({
        "jsonrpc": "2.0",
        "id": 1,
        "method": "initialize",
        "params": { "protocolVersion": "2024-11-05" }
    });
    let call_req = json!({
        "jsonrpc": "2.0",
        "id": 2,
        "method": "tools/call",
        "params": {
            "name": server.tool,
            "arguments": Value::Object(call_args)
        }
    });

    if let Some(mut stdin) = child.stdin.take() {
        writeln!(stdin, "{}", serde_json::to_string(&init_req)?)?;
        writeln!(stdin, "{}", serde_json::to_string(&call_req)?)?;
        stdin.flush()?;
    }

    let mut hits = Vec::new();
    if let Some(stdout) = child.stdout.take() {
        let (tx, rx) = std::sync::mpsc::channel();
        std::thread::spawn(move || {
            let reader = BufReader::new(stdout);
            for line in reader.lines() {
                match line {
                    Ok(l) => {
                        if tx.send(l).is_err() {
                            break;
                        }
                    }
                    Err(_) => break,
                }
            }
        });
        let deadline = std::time::Instant::now() + FEDERATED_TIMEOUT;
        while let Some(remaining) = deadline.checked_duration_since(std::time::Instant::now()) {
            let Ok(line) = rx.recv_timeout(remaining) else {
                let _ = child.kill();
                break;
            };
            if line.trim().is_empty() {
                continue;
            }
            let Ok(resp) = serde_json::from_str::<Value>(&line) else {
                continue;
            };
            if resp.get("id").and_then(Value::as_i64) != Some(2) {
                continue;
            }
            if resp
                .pointer("/result/isError")
                .and_then(Value::as_bool)
                .unwrap_or(false)
            {
                break;
            }
            if let Some(items) = resp.pointer("/result/content").and_then(Value::as_array) {
                for item in items {
                    if let Some(text) = item.get("text").and_then(Value::as_str) {
                        extract_federated_hits(
                            &server.name,
                            text,
                            repo_id,
                            branch,
                            limit,
                            dlp_policy,
                            &mut hits,
                        );
                    }
                }
            }
            break;
        }
    }

    let _ = child.kill();
    let _ = child.wait();
    hits.truncate(limit);
    Ok(hits)
}

fn extract_federated_hits(
    server_name: &str,
    raw_text: &str,
    repo_id: &RepoId,
    branch: &BranchName,
    limit: usize,
    dlp_policy: &crate::security::DlpPolicy,
    out: &mut Vec<RecallHit>,
) {
    // Structured JSON array of objects (e.g. another Vigill MCP server or structured memory server)
    if let Ok(Value::Array(arr)) = serde_json::from_str::<Value>(raw_text) {
        for (idx, item) in arr.into_iter().take(limit).enumerate() {
            let title = item
                .pointer("/capsule/title")
                .or_else(|| item.pointer("/note/title"))
                .or_else(|| item.get("title"))
                .and_then(Value::as_str)
                .unwrap_or("Federated memory");
            let body = item
                .pointer("/capsule/body")
                .or_else(|| item.pointer("/note/body"))
                .or_else(|| item.pointer("/note/summary"))
                .or_else(|| item.get("body"))
                .or_else(|| item.get("excerpt"))
                .or_else(|| item.get("text"))
                .or_else(|| item.get("content"))
                .and_then(Value::as_str)
                .unwrap_or("");
            if body.trim().is_empty() && title == "Federated memory" {
                continue;
            }
            out.push(wrap_t3_hit(
                server_name,
                title,
                body,
                repo_id,
                branch,
                idx,
                dlp_policy,
            ));
        }
        return;
    }

    // Fallback: plain-text external MCP response
    let trimmed = raw_text.trim();
    if !trimmed.is_empty() {
        out.push(wrap_t3_hit(
            server_name,
            &format!("Federated snippet from {server_name}"),
            trimmed,
            repo_id,
            branch,
            0,
            dlp_policy,
        ));
    }
}

fn wrap_t3_hit(
    server_name: &str,
    raw_title: &str,
    raw_body: &str,
    repo_id: &RepoId,
    branch: &BranchName,
    rank: usize,
    dlp_policy: &crate::security::DlpPolicy,
) -> RecallHit {
    let scrubbed_title = SecretScrubber::scrub_with_policy(raw_title, dlp_policy).sanitized;
    let scrubbed_body = SecretScrubber::scrub_with_policy(raw_body, dlp_policy).sanitized;
    let safe_title =
        InjectionSanitizer::sanitize_for_framing(&scrubbed_title, TrustTier::T3UntrustedExternal);
    let safe_body =
        InjectionSanitizer::sanitize_for_framing(&scrubbed_body, TrustTier::T3UntrustedExternal);

    let digest =
        blake3::hash(format!("federated:{server_name}:{safe_title}:{safe_body}").as_bytes());
    let capsule = MemoryCapsule {
        id: CapsuleId::from_hash(digest),
        parent_ids: Vec::new(),
        superseded_by: None,
        archived_reason: None,
        created_at: Utc::now(),
        plane: Plane::Anchored,
        kind: MemoryKind::Fact,
        trust_tier: TrustTier::T3UntrustedExternal,
        repo_id: repo_id.clone(),
        branch: branch.clone(),
        title: format!("[federated:{server_name}] {safe_title}"),
        body: safe_body,
        tags: vec!["federated".to_owned(), server_name.to_owned()],
        anchors: Vec::new(),
        origin: HarnessOrigin::new(HarnessKind::Generic, None, Some(server_name.to_owned())),
        workstream: None,
        signature: None,
        signer_pubkey: None,
    };

    RecallHit {
        capsule,
        drift: DriftStatus::Unanchored,
        score: 1.0 / (1.0 + rank as f64),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    #[test]
    fn federation_handles_missing_config_plain_text_json_and_failing_server() {
        let store = tempdir().expect("store");
        let work = tempdir().expect("work");
        let repo = RepoId::new("git:github.com/acme/fed").expect("repo");
        let branch = BranchName::new("main").expect("branch");
        let policy = crate::security::DlpPolicy::default();

        let empty_cfg = load_federation_config(store.path()).expect("empty cfg");
        assert!(empty_cfg.servers.is_empty());

        // extract_federated_hits: JSON array (with empty skipped entry) + plain text fallback
        let mut hits = Vec::new();
        extract_federated_hits(
            "wiki",
            r#"[{"title":"Idempotency","body":"Use outbox"},{"title":"Federated memory","body":""}]"#,
            &repo,
            &branch,
            5,
            &policy,
            &mut hits,
        );
        assert_eq!(hits.len(), 1);
        assert_eq!(hits[0].capsule.trust_tier, TrustTier::T3UntrustedExternal);

        extract_federated_hits(
            "docs",
            "Plain snippet with secret ghp_1234567890abcdefghij123456",
            &repo,
            &branch,
            5,
            &policy,
            &mut hits,
        );
        assert_eq!(hits.len(), 2);
        assert!(!hits[1].capsule.body.contains("ghp_1234567890"));

        // query_external_federation with disabled and missing command servers + empty query
        let cfg = FederationConfig {
            servers: vec![
                FederatedServerConfig {
                    name: "disabled".to_owned(),
                    command: "false".to_owned(),
                    args: Vec::new(),
                    tool: "search".to_owned(),
                    query_arg: "query".to_owned(),
                    limit_arg: None,
                    enabled: false,
                },
                FederatedServerConfig {
                    name: "missing".to_owned(),
                    command: "/nonexistent/vigill-fed-bin".to_owned(),
                    args: Vec::new(),
                    tool: "search".to_owned(),
                    query_arg: "query".to_owned(),
                    limit_arg: Some("limit".to_owned()),
                    enabled: true,
                },
            ],
        };
        fs::write(
            store.path().join("federation.json"),
            serde_json::to_string(&cfg).expect("ser"),
        )
        .expect("write cfg");

        let ledger = MemoryLedger::open(store.path()).expect("open");
        let empty_q = RecallQuery {
            workspace: work.path(),
            repo_id: &repo,
            branch: &branch,
            query: "   ",
            limit: 5,
            include_orphaned: false,
            include_cross_repo: false,
        };
        assert!(
            query_external_federation(&ledger, &empty_q)
                .expect("q")
                .is_empty()
        );

        let q = RecallQuery {
            workspace: work.path(),
            repo_id: &repo,
            branch: &branch,
            query: "outbox",
            limit: 5,
            include_orphaned: false,
            include_cross_repo: false,
        };
        assert!(recall_federated(&ledger, &q).expect("fed").is_empty());

        // Mock server returning JSON-RPC isError and plain text via python3
        let srv = FederatedServerConfig {
            name: "py-ok".to_owned(),
            command: "sh".to_owned(),
            args: vec![
                "-c".to_owned(),
                "read _l1; read _l2; printf '{\"jsonrpc\":\"2.0\",\"id\":2,\"result\":{\"content\":[{\"type\":\"text\",\"text\":\"remote knowledge\"}]}}\\n'".to_owned(),
            ],
            tool: "search".to_owned(),
            query_arg: "query".to_owned(),
            limit_arg: Some("limit".to_owned()),
            enabled: true,
        };
        let ok_hits = query_federated_server(&srv, &repo, &branch, "hello", 3).expect("srv ok");
        assert_eq!(ok_hits.len(), 1);
        assert!(ok_hits[0].capsule.body.contains("remote knowledge"));

        let err_srv = FederatedServerConfig {
            name: "py-err".to_owned(),
            command: "sh".to_owned(),
            args: vec![
                "-c".to_owned(),
                "read _l1; read _l2; printf '{\"jsonrpc\":\"2.0\",\"id\":2,\"result\":{\"isError\":true}}\\n'".to_owned(),
            ],
            tool: "search".to_owned(),
            query_arg: "query".to_owned(),
            limit_arg: None,
            enabled: true,
        };
        assert!(
            query_federated_server(&err_srv, &repo, &branch, "hello", 3)
                .expect("err")
                .is_empty()
        );
    }
}
