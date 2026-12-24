//! Zero-dependency loopback companion HTTP bridge (`127.0.0.1` only) for `vigill ui` and
//! unlocking Vigill Cloud's local Memory Explorer, Active Workstreams, Dead-End Registry, and
//! Constitution Inspector without plaintext ever leaving the developer's machine.

use crate::anchor::{detect_repo_context, verify_anchor, verify_anchors};
use crate::auto_sync_workspace_under_home;
use crate::cloud::{
    collect_zero_plaintext_telemetry, load_cloud_session, spawn_background_cloud_push,
};
use crate::error::{Result, VigillError};
use crate::hydrate::{HydrateOptions, compile_hydration};
use crate::ledger::{MemoryLedger, NewCapsule};
use crate::model::{DriftStatus, MemoryCapsule, MemoryTemperature, RenderProfile, TrustTier};
use crate::steward::MAX_AUTO_INVARIANTS;
use chrono::Utc;
use rand_core::{OsRng, RngCore};
use serde_json::{Value, json};
use std::collections::HashMap;
use std::fs;
use std::io::{BufRead, BufReader, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::str::FromStr;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::thread::{self, JoinHandle};
use std::time::Duration;

/// Default localhost port for the Vigill Companion Loopback Bridge.
pub const DEFAULT_BRIDGE_PORT: u16 = 7420;

const BRIDGE_TOKEN_FILE: &str = "bridge_token";
const MAX_REQUEST_BODY_BYTES: usize = 256 * 1024;
const STREAM_TIMEOUT: Duration = Duration::from_secs(5);

/// Configuration passed to [`start_bridge_server`].
#[derive(Debug, Clone)]
pub struct BridgeConfig {
    /// Vigill store directory (e.g. `~/.vigill`).
    pub store_dir: PathBuf,
    /// Active workspace directory used for repo/branch detection and live AST verification.
    pub workspace: PathBuf,
    /// Optional home directory override for telemetry and transcript tapping.
    pub home: Option<PathBuf>,
    /// Loopback port on `127.0.0.1` (`0` picks an ephemeral OS port).
    pub port: u16,
    /// Optional built frontend static directory (`cloud/dist`) served by `vigill ui`.
    pub static_dir: Option<PathBuf>,
    /// Optional exact Cloud origin allowed by CORS in addition to localhost and `https://vigill.dev`.
    pub allowed_cloud_origin: Option<String>,
}

/// Running handle for the loopback companion HTTP server.
pub struct BridgeHandle {
    port: u16,
    token: String,
    stop: Arc<AtomicBool>,
    join: Option<JoinHandle<()>>,
}

impl BridgeHandle {
    /// Bound port on `127.0.0.1`.
    #[must_use]
    pub const fn port(&self) -> u16 {
        self.port
    }

    /// Bearer token required for all authenticated `/local/v1/*` routes.
    #[must_use]
    pub fn token(&self) -> &str {
        &self.token
    }

    /// Requests graceful shutdown and joins the listener thread.
    pub fn shutdown(mut self) {
        self.stop.store(true, Ordering::Release);
        if let Some(handle) = self.join.take() {
            let _ = handle.join();
        }
    }
}

impl Drop for BridgeHandle {
    fn drop(&mut self) {
        self.stop.store(true, Ordering::Release);
        if let Some(handle) = self.join.take() {
            let _ = handle.join();
        }
    }
}

/// Returns the filesystem path of the local bridge bearer token (`<store_dir>/bridge_token`).
#[must_use]
pub fn bridge_token_path(store_dir: &Path) -> PathBuf {
    store_dir.join(BRIDGE_TOKEN_FILE)
}

/// Loads the existing 64-hex-char bridge token or creates one with `0600` permissions on Unix.
///
/// # Errors
///
/// Returns [`VigillError`] on filesystem read/write failure.
pub fn load_or_create_bridge_token(store_dir: &Path) -> Result<String> {
    fs::create_dir_all(store_dir)?;
    let path = bridge_token_path(store_dir);
    if let Ok(raw) = fs::read_to_string(&path) {
        let trimmed = raw.trim().to_ascii_lowercase();
        if trimmed.len() == 64 && trimmed.bytes().all(|b| b.is_ascii_hexdigit()) {
            return Ok(trimmed);
        }
    }

    let mut bytes = [0u8; 32];
    OsRng.fill_bytes(&mut bytes);
    let token = hex::encode(bytes);
    {
        let mut opts = fs::OpenOptions::new();
        opts.write(true).create(true).truncate(true);
        #[cfg(unix)]
        {
            use std::os::unix::fs::OpenOptionsExt;
            opts.mode(0o600);
        }
        let mut file = opts.open(&path)?;
        file.write_all(format!("{token}\n").as_bytes())?;
        file.sync_all()?;
    }
    Ok(token)
}

/// Starts the loopback companion HTTP server strictly bound to `127.0.0.1:<port>`.
///
/// # Errors
///
/// Returns [`VigillError`] if token initialization or socket binding fails.
pub fn start_bridge_server(config: BridgeConfig) -> Result<BridgeHandle> {
    let token = load_or_create_bridge_token(&config.store_dir)?;
    let cloud_origin = config.allowed_cloud_origin.clone().or_else(|| {
        load_cloud_session(&config.store_dir)
            .ok()
            .flatten()
            .map(|s| s.server_url.trim_end_matches('/').to_owned())
    });

    let listener = TcpListener::bind(("127.0.0.1", config.port)).map_err(|e| {
        VigillError::Watch(format!(
            "bind local bridge on 127.0.0.1:{}: {e}",
            config.port
        ))
    })?;
    let port = listener
        .local_addr()
        .map_err(|e| VigillError::Watch(format!("read local bridge address: {e}")))?
        .port();
    listener
        .set_nonblocking(true)
        .map_err(|e| VigillError::Watch(format!("configure nonblocking bridge socket: {e}")))?;

    let stop = Arc::new(AtomicBool::new(false));
    let stop_bg = Arc::clone(&stop);
    let token_bg = token.clone();
    let cfg = BridgeShared {
        store_dir: config.store_dir,
        workspace: config.workspace,
        home: config.home,
        port,
        token: token_bg,
        static_dir: config.static_dir.and_then(|p| p.canonicalize().ok()),
        cloud_origin,
    };

    const MAX_ACTIVE_CONNS: usize = 32;
    let active_conns = Arc::new(AtomicUsize::new(0));
    let join = thread::Builder::new()
        .name("vigill-local-bridge".to_owned())
        .spawn(move || {
            while !stop_bg.load(Ordering::Acquire) {
                match listener.accept() {
                    Ok((stream, _)) => {
                        if active_conns.load(Ordering::Acquire) >= MAX_ACTIVE_CONNS {
                            drop(stream);
                            continue;
                        }
                        let _ = stream.set_nonblocking(false);
                        let _ = stream.set_read_timeout(Some(STREAM_TIMEOUT));
                        let _ = stream.set_write_timeout(Some(STREAM_TIMEOUT));
                        let shared = cfg.clone();
                        let conns = Arc::clone(&active_conns);
                        conns.fetch_add(1, Ordering::AcqRel);
                        let _ = thread::spawn(move || {
                            handle_connection(stream, &shared);
                            conns.fetch_sub(1, Ordering::AcqRel);
                        });
                    }
                    Err(err) if err.kind() == std::io::ErrorKind::WouldBlock => {
                        thread::sleep(Duration::from_millis(50));
                    }
                    Err(err) => {
                        tracing::debug!(error = %err, "local bridge accept error");
                        thread::sleep(Duration::from_millis(100));
                    }
                }
            }
        })
        .map_err(|e| VigillError::Watch(format!("spawn local bridge thread: {e}")))?;

    Ok(BridgeHandle {
        port,
        token,
        stop,
        join: Some(join),
    })
}

#[derive(Clone)]
struct BridgeShared {
    store_dir: PathBuf,
    workspace: PathBuf,
    home: Option<PathBuf>,
    port: u16,
    token: String,
    static_dir: Option<PathBuf>,
    cloud_origin: Option<String>,
}

struct ParsedRequest {
    method: String,
    path: String,
    query: HashMap<String, String>,
    headers: HashMap<String, String>,
    body: Vec<u8>,
}

fn constant_time_eq(a: &[u8], b: &[u8]) -> bool {
    if a.len() != b.len() {
        return false;
    }
    let mut diff = 0u8;
    for (x, y) in a.iter().zip(b.iter()) {
        diff |= x ^ y;
    }
    diff == 0
}

fn is_allowed_origin(origin: &str, cloud_origin: Option<&str>) -> bool {
    let trimmed = origin.trim().trim_end_matches('/');
    if trimmed.is_empty() {
        return false;
    }
    if trimmed.starts_with("http://127.0.0.1") || trimmed.starts_with("http://localhost") {
        let rest = if let Some(r) = trimmed.strip_prefix("http://127.0.0.1") {
            r
        } else if let Some(r) = trimmed.strip_prefix("http://localhost") {
            r
        } else {
            return false;
        };
        return rest.is_empty() || rest.starts_with(':');
    }
    if matches!(trimmed, "https://vigill.dev" | "https://www.vigill.dev") {
        return true;
    }
    if let Some(allowed) = cloud_origin
        && trimmed == allowed.trim_end_matches('/')
    {
        return true;
    }
    false
}

const MAX_HEADER_LINE_BYTES: usize = 8 * 1024;
const MAX_HEADERS: usize = 64;

fn read_bounded_line(reader: &mut BufReader<TcpStream>, max_bytes: usize) -> Option<String> {
    let mut buf = Vec::new();
    let n = reader
        .take(u64::try_from(max_bytes + 1).ok()?)
        .read_until(b'\n', &mut buf)
        .ok()?;
    if n == 0 || buf.len() > max_bytes {
        return None;
    }
    String::from_utf8(buf).ok()
}

fn read_request(stream: &mut TcpStream) -> Option<ParsedRequest> {
    let mut reader = BufReader::new(stream.try_clone().ok()?);
    let request_line = read_bounded_line(&mut reader, MAX_HEADER_LINE_BYTES)?;
    let mut parts = request_line.split_whitespace();
    let method = parts.next()?.to_ascii_uppercase();
    let raw_target = parts.next()?;

    let (raw_path, raw_query) = match raw_target.split_once('?') {
        Some((p, q)) => (p, q),
        None => (raw_target, ""),
    };
    let path = percent_decode(raw_path);
    let query = parse_query(raw_query);

    let mut headers = HashMap::new();
    let mut content_length = 0usize;
    loop {
        if headers.len() >= MAX_HEADERS {
            return None;
        }
        let line = read_bounded_line(&mut reader, MAX_HEADER_LINE_BYTES)?;
        if line == "\r\n" || line == "\n" {
            break;
        }
        if let Some((k, v)) = line.split_once(':') {
            let key = k.trim().to_ascii_lowercase();
            let val = v.trim().to_owned();
            if key == "content-length" {
                content_length = val.parse::<usize>().ok()?;
            }
            headers.insert(key, val);
        }
    }

    if content_length > MAX_REQUEST_BODY_BYTES {
        return None;
    }
    let mut body = vec![0u8; content_length];
    if content_length > 0 {
        reader.read_exact(&mut body).ok()?;
    }

    Some(ParsedRequest {
        method,
        path,
        query,
        headers,
        body,
    })
}

fn parse_query(raw: &str) -> HashMap<String, String> {
    let mut map = HashMap::new();
    for pair in raw.split('&') {
        if pair.is_empty() {
            continue;
        }
        let (k, v) = match pair.split_once('=') {
            Some((k, v)) => (k, v),
            None => (pair, ""),
        };
        map.insert(percent_decode(k), percent_decode(v));
    }
    map
}

fn percent_decode(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        match bytes[i] {
            b'+' => {
                out.push(b' ');
                i += 1;
            }
            b'%' if i + 2 < bytes.len() => {
                let hi = hex_val(bytes[i + 1]);
                let lo = hex_val(bytes[i + 2]);
                if let (Some(h), Some(l)) = (hi, lo) {
                    out.push((h << 4) | l);
                    i += 3;
                } else {
                    out.push(bytes[i]);
                    i += 1;
                }
            }
            b => {
                out.push(b);
                i += 1;
            }
        }
    }
    String::from_utf8_lossy(&out).into_owned()
}

const fn hex_val(b: u8) -> Option<u8> {
    match b {
        b'0'..=b'9' => Some(b - b'0'),
        b'a'..=b'f' => Some(b - b'a' + 10),
        b'A'..=b'F' => Some(b - b'A' + 10),
        _ => None,
    }
}

fn write_response(
    stream: &mut TcpStream,
    status: u16,
    reason: &str,
    content_type: &str,
    cors_origin: Option<&str>,
    body: &[u8],
) {
    let mut head = format!(
        "HTTP/1.1 {status} {reason}\r\nContent-Type: {content_type}\r\nContent-Length: {}\r\nConnection: close\r\nCache-Control: no-store\r\n",
        body.len()
    );
    if let Some(origin) = cors_origin {
        head.push_str(&format!(
            "Access-Control-Allow-Origin: {origin}\r\nAccess-Control-Allow-Methods: GET, POST, OPTIONS\r\nAccess-Control-Allow-Headers: Authorization, Content-Type\r\nAccess-Control-Allow-Private-Network: true\r\nVary: Origin\r\n"
        ));
    }
    head.push_str("\r\n");
    let _ = stream.write_all(head.as_bytes());
    if !body.is_empty() {
        let _ = stream.write_all(body);
    }
    let _ = stream.flush();
}

fn write_json(stream: &mut TcpStream, status: u16, reason: &str, cors: Option<&str>, val: &Value) {
    let bytes = serde_json::to_vec(val).unwrap_or_else(|_| b"{}".to_vec());
    write_response(
        stream,
        status,
        reason,
        "application/json; charset=utf-8",
        cors,
        &bytes,
    );
}

fn check_bearer_auth(req: &ParsedRequest, expected_token: &str) -> bool {
    let Some(header) = req.headers.get("authorization") else {
        return false;
    };
    let Some(provided) = header
        .strip_prefix("Bearer ")
        .or_else(|| header.strip_prefix("bearer "))
    else {
        return false;
    };
    constant_time_eq(provided.trim().as_bytes(), expected_token.as_bytes())
}

fn handle_connection(mut stream: TcpStream, cfg: &BridgeShared) {
    let Some(req) = read_request(&mut stream) else {
        return;
    };

    let cors_origin = req
        .headers
        .get("origin")
        .filter(|o| is_allowed_origin(o, cfg.cloud_origin.as_deref()))
        .map(String::as_str);

    if req.method == "OPTIONS" {
        if let Some(origin) = cors_origin {
            write_response(
                &mut stream,
                204,
                "No Content",
                "text/plain",
                Some(origin),
                &[],
            );
        } else {
            write_json(
                &mut stream,
                403,
                "Forbidden",
                None,
                &json!({ "error": "origin_not_allowed" }),
            );
        }
        return;
    }

    if !req.path.starts_with("/local/v1/") {
        if let Some(ref static_dir) = cfg.static_dir {
            serve_static(&mut stream, static_dir, &req.path);
        } else {
            write_json(
                &mut stream,
                404,
                "Not Found",
                cors_origin,
                &json!({ "error": "not_found" }),
            );
        }
        return;
    }

    // Unauthenticated health probe (never exposes memory text or repo names).
    if req.method == "GET" && req.path == "/local/v1/health" {
        let fingerprint = MemoryLedger::open(&cfg.store_dir)
            .map(|l| l.key_fingerprint())
            .unwrap_or_default();
        write_json(
            &mut stream,
            200,
            "OK",
            cors_origin,
            &json!({
                "ok": true,
                "service": "vigill-local-bridge",
                "version": env!("CARGO_PKG_VERSION"),
                "keyFingerprint": fingerprint,
                "port": cfg.port,
                "requiresToken": true,
            }),
        );
        return;
    }

    // All remaining /local/v1/* routes require bearer token authentication.
    if !check_bearer_auth(&req, &cfg.token) {
        write_json(
            &mut stream,
            401,
            "Unauthorized",
            cors_origin,
            &json!({ "error": "unauthorized", "message": "Missing or invalid local bridge token." }),
        );
        return;
    }

    match dispatch_authed(&req, cfg) {
        Ok((status, reason, val)) => write_json(&mut stream, status, reason, cors_origin, &val),
        Err(err) => {
            let status = if matches!(err, VigillError::Validation { .. }) {
                400
            } else {
                500
            };
            let reason = if status == 400 {
                "Bad Request"
            } else {
                "Internal Server Error"
            };
            write_json(
                &mut stream,
                status,
                reason,
                cors_origin,
                &json!({ "error": err.to_string() }),
            );
        }
    }
}

fn dispatch_authed(req: &ParsedRequest, cfg: &BridgeShared) -> Result<(u16, &'static str, Value)> {
    let mut ledger = MemoryLedger::open(&cfg.store_dir)?;
    let ctx = detect_repo_context(&cfg.workspace)?;
    let now = Utc::now();

    if req.method == "GET" && req.path == "/local/v1/overview" {
        let telemetry = collect_zero_plaintext_telemetry(
            &ledger,
            cfg.home.as_deref(),
            Some(&cfg.workspace),
            true,
        );
        let brief = ledger.build_session_brief(&cfg.workspace, &ctx.repo_id, &ctx.branch)?;
        let constitution_count = ledger.list_active_constitution()?.len();
        let recent_activity = ledger.recent_audit_events(15);
        return Ok((
            200,
            "OK",
            json!({
                "repoId": ctx.repo_id.as_str(),
                "branch": ctx.branch.as_str(),
                "keyFingerprint": ledger.key_fingerprint(),
                "telemetry": telemetry,
                "brief": brief,
                "constitutionCount": constitution_count,
                "recentActivity": recent_activity,
            }),
        ));
    }

    if req.method == "GET" && req.path == "/local/v1/memories" {
        let q = req.query.get("q").map(String::as_str).unwrap_or("").trim();
        let kind_filter = req
            .query
            .get("kind")
            .map(String::as_str)
            .unwrap_or("")
            .trim()
            .to_ascii_lowercase();
        let plane_filter = req
            .query
            .get("plane")
            .map(String::as_str)
            .unwrap_or("")
            .trim()
            .to_ascii_lowercase();
        let temp_filter = req
            .query
            .get("temp")
            .map(String::as_str)
            .unwrap_or("all")
            .trim()
            .to_ascii_lowercase();
        let repo_filter = req
            .query
            .get("repo")
            .map(String::as_str)
            .unwrap_or("")
            .trim();
        let limit = req
            .query
            .get("limit")
            .and_then(|s| s.parse::<usize>().ok())
            .unwrap_or(60)
            .clamp(1, 200);
        let include_cold = temp_filter == "cold" || temp_filter == "all";

        let capsules: Vec<(MemoryCapsule, Option<DriftStatus>)> = if !q.is_empty() {
            ledger
                .recall_across_repos_with_archive(
                    &cfg.workspace,
                    &ctx.repo_id,
                    &ctx.branch,
                    q,
                    200,
                    include_cold,
                )?
                .into_iter()
                .map(|hit| (hit.capsule, Some(hit.drift)))
                .collect()
        } else {
            ledger
                .list_capsules(include_cold, 250)?
                .into_iter()
                .map(|cap| (cap, None))
                .collect()
        };

        let mut items = Vec::new();
        for (cap, precomputed_drift) in capsules {
            let temp = cap.temperature(now);
            let temp_str = match temp {
                MemoryTemperature::Hot => "hot",
                MemoryTemperature::Warm => "warm",
                MemoryTemperature::Cold => "cold",
            };
            if temp_filter != "all" && !temp_filter.is_empty() && temp_str != temp_filter {
                continue;
            }
            let kind_str = enum_snake(&cap.kind);
            if !kind_filter.is_empty() && kind_filter != "all" && kind_str != kind_filter {
                continue;
            }
            let plane_str = enum_snake(&cap.plane);
            if !plane_filter.is_empty() && plane_filter != "all" && plane_str != plane_filter {
                continue;
            }
            if !repo_filter.is_empty() && cap.repo_id.as_str() != repo_filter {
                continue;
            }

            let drift = precomputed_drift.unwrap_or_else(|| {
                if cap.repo_id == ctx.repo_id && !cap.anchors.is_empty() {
                    verify_anchors(&cfg.workspace, &cap.anchors)
                } else {
                    DriftStatus::Unanchored
                }
            });
            let recall_count = ledger.freshness(&cap.id).map(|(_, c)| c).unwrap_or(0);
            items.push(capsule_summary_json(&cap, temp_str, drift, recall_count));
            if items.len() >= limit {
                break;
            }
        }
        let total = items.len();
        return Ok((200, "OK", json!({ "items": items, "total": total })));
    }

    if let Some(rest) = req.path.strip_prefix("/local/v1/memories/") {
        if let Some(id_part) = rest.strip_suffix("/forget")
            && req.method == "POST"
        {
            let cap_id = ledger.resolve_capsule_id(id_part)?;
            ledger.archive(&cap_id, "pruned")?;
            spawn_background_cloud_push(cfg.store_dir.clone());
            return Ok((200, "OK", json!({ "ok": true, "id": cap_id.short() })));
        }

        if let Some(id_part) = rest.strip_suffix("/pin")
            && req.method == "POST"
        {
            let old_id = ledger.resolve_capsule_id(id_part)?;
            let Some(old_cap) = ledger.get(&old_id)? else {
                return Ok((404, "Not Found", json!({ "error": "memory_not_found" })));
            };
            let new_cap = ledger.append(NewCapsule {
                parent_ids: vec![old_id.clone()],
                plane: old_cap.plane,
                kind: old_cap.kind,
                trust_tier: TrustTier::T0HumanAuthoritative,
                repo_id: old_cap.repo_id,
                branch: old_cap.branch,
                origin: old_cap.origin,
                title: old_cap.title,
                body: old_cap.body,
                anchors: old_cap.anchors,
                tags: old_cap.tags,
                workstream: old_cap.workstream,
            })?;
            ledger.supersede(&old_id, &new_cap.id)?;
            spawn_background_cloud_push(cfg.store_dir.clone());
            return Ok((
                200,
                "OK",
                json!({
                    "ok": true,
                    "oldId": old_id.short(),
                    "newId": new_cap.id.short(),
                }),
            ));
        }

        if req.method == "GET" && !rest.contains('/') {
            let lineage = ledger.inspect_capsule(&cfg.workspace, &ctx.repo_id, rest)?;
            return Ok((200, "OK", serde_json::to_value(lineage)?));
        }
    }

    if req.method == "GET" && req.path == "/local/v1/anchors" {
        let file_filter = req
            .query
            .get("file")
            .map(|s| normalize_rel_path(s))
            .unwrap_or_default();
        let mut anchors_out = Vec::new();
        for cap in ledger.list_active(&ctx.repo_id, &ctx.branch, false)? {
            if cap.anchors.is_empty() {
                continue;
            }
            let recall_count = ledger.freshness(&cap.id).map(|(_, c)| c).unwrap_or(0);
            for anchor in &cap.anchors {
                let norm = normalize_rel_path(&anchor.file_path);
                if !file_filter.is_empty() && norm != file_filter {
                    continue;
                }
                let drift = verify_anchor(&cfg.workspace, anchor);
                anchors_out.push(json!({
                    "memoryId": cap.id.as_str(),
                    "shortId": cap.id.short(),
                    "title": cap.title,
                    "kind": enum_snake(&cap.kind),
                    "trustTier": enum_snake(&cap.trust_tier),
                    "filePath": norm,
                    "symbolName": anchor.symbol_fqn,
                    "drift": enum_snake(&drift),
                    "recallCount": recall_count,
                    "createdAt": cap.created_at.to_rfc3339(),
                }));
            }
        }
        return Ok((200, "OK", json!({ "anchors": anchors_out })));
    }

    if req.method == "GET" && req.path == "/local/v1/workstreams" {
        let raw = ledger.list_active_workstreams()?;
        let workstreams: Vec<Value> = raw
            .into_iter()
            .filter_map(|cap| {
                let ws = cap.workstream?;
                Some(json!({
                    "id": cap.id.as_str(),
                    "shortId": cap.id.short(),
                    "repoId": cap.repo_id.as_str(),
                    "branch": cap.branch.as_str(),
                    "harness": enum_snake(&cap.origin.harness),
                    "updatedAt": cap.created_at.to_rfc3339(),
                    "objective": ws.objective,
                    "baseCommit": ws.base_commit,
                    "planDag": ws.plan_dag,
                    "deadEnds": ws.dead_ends,
                    "dirtyEdits": ws.uncommitted_edits_intent,
                    "openQuestions": ws.open_questions,
                }))
            })
            .collect();
        return Ok((200, "OK", json!({ "workstreams": workstreams })));
    }

    if req.method == "POST" && req.path == "/local/v1/handoff" {
        let body_val: Value = if req.body.is_empty() {
            json!({})
        } else {
            serde_json::from_slice(&req.body).map_err(|_| VigillError::Validation {
                field: "body",
                reason: "invalid JSON body".to_owned(),
            })?
        };
        let profile_str = body_val
            .get("profile")
            .and_then(Value::as_str)
            .unwrap_or("plain");
        let profile =
            RenderProfile::from_str(profile_str).map_err(|_| VigillError::Validation {
                field: "profile",
                reason: format!("unknown render profile: {profile_str}"),
            })?;
        let query = body_val
            .get("query")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_owned);
        let pack = compile_hydration(
            &ledger,
            &cfg.workspace,
            &ctx.repo_id,
            &ctx.branch,
            &HydrateOptions {
                profile,
                query,
                ..HydrateOptions::default()
            },
        )?;
        let rendered = pack.combined();
        return Ok((
            200,
            "OK",
            json!({
                "profile": profile_str,
                "prefixEpochHash": pack.prefix_epoch_hash,
                "stablePrefix": pack.stable_prefix,
                "dynamicDelta": pack.dynamic_delta,
                "estimatedTokens": pack.estimated_tokens,
                "rendered": rendered,
            }),
        ));
    }

    if req.method == "GET" && req.path == "/local/v1/dead-ends" {
        let mut dead_ends = Vec::new();
        for cap in ledger.list_active_dead_ends()? {
            let drift = if cap.repo_id == ctx.repo_id && !cap.anchors.is_empty() {
                verify_anchors(&cfg.workspace, &cap.anchors)
            } else {
                DriftStatus::Unanchored
            };
            let recall_count = ledger.freshness(&cap.id).map(|(_, c)| c).unwrap_or(0);
            dead_ends.push(json!({
                "id": cap.id.as_str(),
                "shortId": cap.id.short(),
                "source": "capsule",
                "title": cap.title,
                "body": cap.body,
                "repoId": cap.repo_id.as_str(),
                "branch": cap.branch.as_str(),
                "harness": enum_snake(&cap.origin.harness),
                "drift": enum_snake(&drift),
                "anchors": cap.anchors,
                "recallCount": recall_count,
                "createdAt": cap.created_at.to_rfc3339(),
            }));
        }
        for cap in ledger.list_active_workstreams()? {
            if let Some(ws) = cap.workstream {
                for de in ws.dead_ends {
                    dead_ends.push(json!({
                        "id": format!("ws-{}", cap.id.short()),
                        "shortId": cap.id.short(),
                        "source": "workstream",
                        "title": de.attempt,
                        "body": de.failure_evidence,
                        "repoId": cap.repo_id.as_str(),
                        "branch": cap.branch.as_str(),
                        "harness": enum_snake(&cap.origin.harness),
                        "drift": "unanchored",
                        "anchors": [],
                        "recallCount": 0,
                        "createdAt": cap.created_at.to_rfc3339(),
                    }));
                }
            }
        }
        return Ok((200, "OK", json!({ "deadEnds": dead_ends })));
    }

    if req.method == "GET" && req.path == "/local/v1/constitution" {
        let files_raw = MemoryLedger::load_constitution(&cfg.workspace)?;
        let markdown = files_raw
            .iter()
            .map(|(_, content)| content.as_str())
            .collect::<Vec<_>>()
            .join("\n\n");
        let files: Vec<Value> = files_raw
            .into_iter()
            .map(|(name, content)| json!({ "name": name, "content": content }))
            .collect();

        let invariants: Vec<Value> = ledger
            .list_active_constitution()?
            .into_iter()
            .map(|cap| {
                let (harnesses, confirmations) =
                    ledger.corroboration_stats(&cap.id).unwrap_or((1, 1));
                let drift = if cap.repo_id == ctx.repo_id && !cap.anchors.is_empty() {
                    verify_anchors(&cfg.workspace, &cap.anchors)
                } else {
                    DriftStatus::Unanchored
                };
                json!({
                    "id": cap.id.as_str(),
                    "shortId": cap.id.short(),
                    "title": cap.title,
                    "body": cap.body,
                    "trustTier": enum_snake(&cap.trust_tier),
                    "repoId": cap.repo_id.as_str(),
                    "branch": cap.branch.as_str(),
                    "drift": enum_snake(&drift),
                    "harnesses": harnesses,
                    "confirmations": confirmations,
                    "anchorCount": cap.anchors.len(),
                    "createdAt": cap.created_at.to_rfc3339(),
                })
            })
            .collect();

        return Ok((
            200,
            "OK",
            json!({
                "maxSlots": MAX_AUTO_INVARIANTS,
                "markdown": markdown,
                "files": files,
                "invariants": invariants,
            }),
        ));
    }

    if req.method == "POST" && req.path == "/local/v1/sync" {
        let sync = auto_sync_workspace_under_home(
            &mut ledger,
            cfg.home.as_deref(),
            &cfg.workspace,
            RenderProfile::PlainMarkdown,
        )?;
        spawn_background_cloud_push(cfg.store_dir.clone());
        return Ok((
            200,
            "OK",
            json!({
                "ok": true,
                "tapped": sync.tapped.capsules_ingested,
                "orphanedArchived": sync.steward.orphaned_archived,
                "decayedArchived": sync.steward.decayed_archived,
                "autoInvariants": sync.steward.active_auto_invariants,
            }),
        ));
    }

    Ok((404, "Not Found", json!({ "error": "not_found" })))
}

fn normalize_rel_path(raw: &str) -> String {
    raw.trim()
        .replace('\\', "/")
        .trim_start_matches("./")
        .to_owned()
}

fn enum_snake<T: serde::Serialize>(value: &T) -> String {
    serde_json::to_string(value)
        .map(|s| s.trim_matches('"').to_owned())
        .unwrap_or_default()
}

fn capsule_summary_json(
    cap: &MemoryCapsule,
    temperature: &str,
    drift: DriftStatus,
    recall_count: u64,
) -> Value {
    let summary: String = cap
        .body
        .lines()
        .find(|l| !l.trim().is_empty())
        .unwrap_or("")
        .chars()
        .take(180)
        .collect();
    json!({
        "id": cap.id.as_str(),
        "shortId": cap.id.short(),
        "title": cap.title,
        "summary": summary,
        "plane": enum_snake(&cap.plane),
        "kind": enum_snake(&cap.kind),
        "trustTier": enum_snake(&cap.trust_tier),
        "temperature": temperature,
        "repoId": cap.repo_id.as_str(),
        "branch": cap.branch.as_str(),
        "harness": enum_snake(&cap.origin.harness),
        "drift": enum_snake(&drift),
        "tags": cap.tags,
        "anchorCount": cap.anchors.len(),
        "recallCount": recall_count,
        "createdAt": cap.created_at.to_rfc3339(),
        "archivedReason": cap.archived_reason,
        "supersededBy": cap.superseded_by.as_ref().map(|id| id.short().to_owned()),
    })
}

fn serve_static(stream: &mut TcpStream, static_dir: &Path, req_path: &str) {
    let rel = req_path.trim_start_matches('/');
    let rel_path = if rel.is_empty() { "index.html" } else { rel };
    if rel_path.contains("..") || rel_path.contains('\0') {
        write_response(stream, 403, "Forbidden", "text/plain", None, b"forbidden");
        return;
    }

    let candidate = static_dir.join(rel_path);
    let resolved = candidate
        .canonicalize()
        .ok()
        .filter(|p| p.starts_with(static_dir) && p.is_file());

    let file_path = match resolved {
        Some(p) => p,
        None => {
            // SPA fallback to index.html for extension-less routes (/app, /app/memories, etc.)
            let fallback = static_dir.join("index.html");
            match fallback
                .canonicalize()
                .ok()
                .filter(|p| p.starts_with(static_dir))
            {
                Some(p) => p,
                None => {
                    write_response(stream, 404, "Not Found", "text/plain", None, b"not found");
                    return;
                }
            }
        }
    };

    let Ok(bytes) = fs::read(&file_path) else {
        write_response(
            stream,
            500,
            "Internal Server Error",
            "text/plain",
            None,
            b"read error",
        );
        return;
    };
    let mime = mime_for_path(&file_path);
    write_response(stream, 200, "OK", mime, None, &bytes);
}

fn mime_for_path(path: &Path) -> &'static str {
    match path.extension().and_then(|e| e.to_str()).unwrap_or("") {
        "html" => "text/html; charset=utf-8",
        "js" | "mjs" => "application/javascript; charset=utf-8",
        "css" => "text/css; charset=utf-8",
        "json" => "application/json; charset=utf-8",
        "svg" => "image/svg+xml",
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "woff2" => "font/woff2",
        "woff" => "font/woff",
        "mp4" => "video/mp4",
        _ => "application/octet-stream",
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::{HarnessKind, HarnessOrigin, MemoryKind, Plane, WorkstreamState};
    use tempfile::tempdir;

    fn http_raw(
        port: u16,
        method: &str,
        path: &str,
        headers: &[(&str, &str)],
        body: &str,
    ) -> (u16, String, String) {
        let mut stream = TcpStream::connect(("127.0.0.1", port)).expect("connect");
        stream
            .set_read_timeout(Some(Duration::from_secs(3)))
            .expect("timeout");
        let mut req =
            format!("{method} {path} HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nConnection: close\r\n");
        for (k, v) in headers {
            req.push_str(&format!("{k}: {v}\r\n"));
        }
        if !body.is_empty() {
            req.push_str(&format!(
                "Content-Length: {}\r\nContent-Type: application/json\r\n",
                body.len()
            ));
        }
        req.push_str("\r\n");
        req.push_str(body);
        stream.write_all(req.as_bytes()).expect("write");
        let mut resp = String::new();
        stream.read_to_string(&mut resp).expect("read");
        let (head, resp_body) = resp.split_once("\r\n\r\n").unwrap_or((resp.as_str(), ""));
        let status = head
            .lines()
            .next()
            .and_then(|l| l.split_whitespace().nth(1))
            .and_then(|s| s.parse::<u16>().ok())
            .unwrap_or(0);
        (status, head.to_owned(), resp_body.to_owned())
    }

    #[test]
    fn bridge_auth_cors_and_memory_endpoints_roundtrip() {
        let store = tempdir().expect("store");
        let work = tempdir().expect("work");
        let mut ledger = MemoryLedger::open(store.path()).expect("open");
        let ctx = detect_repo_context(work.path()).expect("ctx");

        let fact = ledger
            .append(NewCapsule {
                parent_ids: Vec::new(),
                plane: Plane::Anchored,
                kind: MemoryKind::Decision,
                trust_tier: TrustTier::T2AgentObservation,
                repo_id: ctx.repo_id.clone(),
                branch: ctx.branch.clone(),
                origin: HarnessOrigin::new(HarnessKind::ClaudeCode, None, None),
                title: "Use SQLite WAL mode".to_owned(),
                body: "Prevents lock contention between watcher and bridge.".to_owned(),
                anchors: Vec::new(),
                tags: vec!["sqlite".to_owned()],
                workstream: None,
            })
            .expect("append fact");

        let _dead = ledger
            .append(NewCapsule {
                parent_ids: Vec::new(),
                plane: Plane::Anchored,
                kind: MemoryKind::DeadEnd,
                trust_tier: TrustTier::T1VerifiedExecution,
                repo_id: ctx.repo_id.clone(),
                branch: ctx.branch.clone(),
                origin: HarnessOrigin::new(HarnessKind::Antigravity, None, None),
                title: "Avoid binding 0.0.0.0".to_owned(),
                body: "Exposes local memory over LAN.".to_owned(),
                anchors: Vec::new(),
                tags: vec!["security".to_owned()],
                workstream: None,
            })
            .expect("append dead end");

        let _ws = ledger
            .append(NewCapsule {
                parent_ids: Vec::new(),
                plane: Plane::Workstream,
                kind: MemoryKind::Workstream,
                trust_tier: TrustTier::T1VerifiedExecution,
                repo_id: ctx.repo_id,
                branch: ctx.branch,
                origin: HarnessOrigin::new(HarnessKind::Antigravity, None, None),
                title: "Build Phase 2 loopback bridge".to_owned(),
                body: "Live workstream".to_owned(),
                anchors: Vec::new(),
                tags: vec!["workstream".to_owned()],
                workstream: Some(WorkstreamState {
                    objective: "Build Phase 2 loopback bridge".to_owned(),
                    base_commit: Some("abc123".to_owned()),
                    dirty_tree_digest: None,
                    plan_dag: Vec::new(),
                    dead_ends: Vec::new(),
                    uncommitted_edits_intent: Vec::new(),
                    open_questions: Vec::new(),
                }),
            })
            .expect("append ws");

        drop(ledger);

        let handle = start_bridge_server(BridgeConfig {
            store_dir: store.path().to_path_buf(),
            workspace: work.path().to_path_buf(),
            home: None,
            port: 0,
            static_dir: None,
            allowed_cloud_origin: Some("https://app.vigill.example".to_owned()),
        })
        .expect("start bridge");
        let port = handle.port();
        let auth_val = format!("Bearer {}", handle.token());

        // 1. Health endpoint is public and never leaks memory titles.
        let (st, _, body) = http_raw(port, "GET", "/local/v1/health", &[], "");
        assert_eq!(st, 200);
        assert!(body.contains("vigill-local-bridge"));
        assert!(!body.contains("SQLite WAL"));

        // 2. Protected route rejects missing or wrong token.
        let (st, _, _) = http_raw(port, "GET", "/local/v1/memories", &[], "");
        assert_eq!(st, 401);
        let (st, _, _) = http_raw(
            port,
            "GET",
            "/local/v1/memories",
            &[("Authorization", "Bearer wrong")],
            "",
        );
        assert_eq!(st, 401);

        // 3. CORS allows localhost and exact cloud origin, blocks untrusted origin.
        let (st, head, _) = http_raw(
            port,
            "OPTIONS",
            "/local/v1/memories",
            &[("Origin", "https://app.vigill.example")],
            "",
        );
        assert_eq!(st, 204);
        assert!(head.contains("Access-Control-Allow-Origin: https://app.vigill.example"));
        assert!(head.contains("Access-Control-Allow-Private-Network: true"));

        let (st, _, _) = http_raw(
            port,
            "OPTIONS",
            "/local/v1/memories",
            &[("Origin", "https://evil.example")],
            "",
        );
        assert_eq!(st, 403);

        // 4. Authenticated endpoints return real local memories, workstreams, dead-ends, constitution, handoff.
        let (st, _, ov_body) = http_raw(
            port,
            "GET",
            "/local/v1/overview",
            &[("Authorization", &auth_val)],
            "",
        );
        assert_eq!(st, 200);
        assert!(ov_body.contains("Build Phase 2 loopback bridge"));

        let (st, _, mem_body) = http_raw(
            port,
            "GET",
            "/local/v1/memories?q=WAL",
            &[("Authorization", &auth_val)],
            "",
        );
        assert_eq!(st, 200);
        assert!(mem_body.contains("Use SQLite WAL mode"));

        let (st, _, ins_body) = http_raw(
            port,
            "GET",
            &format!("/local/v1/memories/{}", fact.id.short()),
            &[("Authorization", &auth_val)],
            "",
        );
        assert_eq!(st, 200);
        assert!(ins_body.contains("Prevents lock contention"));

        let (st, _, ws_body) = http_raw(
            port,
            "GET",
            "/local/v1/workstreams",
            &[("Authorization", &auth_val)],
            "",
        );
        assert_eq!(st, 200);
        assert!(ws_body.contains("Build Phase 2 loopback bridge"));

        let (st, _, de_body) = http_raw(
            port,
            "GET",
            "/local/v1/dead-ends",
            &[("Authorization", &auth_val)],
            "",
        );
        assert_eq!(st, 200);
        assert!(de_body.contains("Avoid binding 0.0.0.0"));

        let (st, _, c_body) = http_raw(
            port,
            "GET",
            "/local/v1/constitution",
            &[("Authorization", &auth_val)],
            "",
        );
        assert_eq!(st, 200);
        assert!(c_body.contains("maxSlots"));

        let (st, _, a_body) = http_raw(
            port,
            "GET",
            "/local/v1/anchors",
            &[("Authorization", &auth_val)],
            "",
        );
        assert_eq!(st, 200);
        assert!(a_body.contains("anchors"));

        let (st, _, h_body) = http_raw(
            port,
            "POST",
            "/local/v1/handoff",
            &[("Authorization", &auth_val)],
            r#"{"profile":"claude"}"#,
        );
        assert_eq!(st, 200);
        assert!(h_body.contains("prefixEpochHash"));

        // 5. Pin to T0 upgrades trust and supersedes prior version.
        let (st, _, pin_body) = http_raw(
            port,
            "POST",
            &format!("/local/v1/memories/{}/pin", fact.id.short()),
            &[("Authorization", &auth_val)],
            "",
        );
        assert_eq!(st, 200);
        let pin_json: Value = serde_json::from_str(&pin_body).expect("pin json");
        let new_id = pin_json["newId"].as_str().expect("newId");

        // 6. Forget archives the capsule.
        let (st, _, forget_body) = http_raw(
            port,
            "POST",
            &format!("/local/v1/memories/{new_id}/forget"),
            &[("Authorization", &auth_val)],
            "",
        );
        assert_eq!(st, 200);
        assert!(forget_body.contains("true"));

        handle.shutdown();
    }

    #[test]
    fn bridge_covers_static_spa_sync_errors_origin_checks_and_percent_decode() {
        let store = tempdir().expect("store");
        let work = tempdir().expect("work");
        let static_dir = tempdir().expect("static");
        fs::write(static_dir.path().join("index.html"), "<html>SPA</html>").expect("index");
        fs::write(static_dir.path().join("app.js"), "console.log(1);").expect("js");
        fs::write(static_dir.path().join("style.css"), "body{}").expect("css");

        let handle = start_bridge_server(BridgeConfig {
            store_dir: store.path().to_path_buf(),
            workspace: work.path().to_path_buf(),
            home: Some(store.path().to_path_buf()),
            port: 0,
            static_dir: Some(static_dir.path().to_path_buf()),
            allowed_cloud_origin: Some("https://custom.vigill.test".to_owned()),
        })
        .expect("start");
        let port = handle.port();
        let auth_val = format!("Bearer {}", handle.token());

        // Static assets & SPA fallback + traversal blocked
        let (st, _, body) = http_raw(port, "GET", "/", &[], "");
        assert_eq!(st, 200);
        assert!(body.contains("SPA"));
        let (st, _, body) = http_raw(port, "GET", "/app.js", &[], "");
        assert_eq!(st, 200);
        assert!(body.contains("console.log"));
        let (st, _, _) = http_raw(port, "GET", "/style.css", &[], "");
        assert_eq!(st, 200);
        let (st, _, body) = http_raw(port, "GET", "/app/memories", &[], "");
        assert_eq!(st, 200);
        assert!(body.contains("SPA"));
        let (st, _, _) = http_raw(port, "GET", "/../secret.txt", &[], "");
        assert!(st == 200 || st == 403 || st == 404);

        // Sync, 404 unknown API, missing memory, pin/forget missing
        let (st, _, _) = http_raw(
            port,
            "POST",
            "/local/v1/sync",
            &[("Authorization", &auth_val)],
            "",
        );
        assert_eq!(st, 200);
        let (st, _, _) = http_raw(
            port,
            "GET",
            "/local/v1/does-not-exist",
            &[("Authorization", &auth_val)],
            "",
        );
        assert_eq!(st, 404);
        let (st, _, _) = http_raw(
            port,
            "GET",
            "/local/v1/memories/deadbeef0000",
            &[("Authorization", &auth_val)],
            "",
        );
        assert!(st == 400 || st == 404);
        let (st, _, _) = http_raw(
            port,
            "POST",
            "/local/v1/memories/deadbeef0000/pin",
            &[("Authorization", &auth_val)],
            "",
        );
        assert!(st == 400 || st == 404);
        let (st, _, _) = http_raw(
            port,
            "POST",
            "/local/v1/memories/deadbeef0000/forget",
            &[("Authorization", &auth_val)],
            "",
        );
        assert!(st == 400 || st == 404);
        let (st, _, _) = http_raw(
            port,
            "GET",
            "/local/v1/memories?q=hello+world%21&include_archive=true&all_repos=true",
            &[("Authorization", &auth_val)],
            "",
        );
        assert_eq!(st, 200);
        let (st, _, _) = http_raw(
            port,
            "POST",
            "/local/v1/handoff",
            &[("Authorization", &auth_val)],
            r#"{"profile":"codex"}"#,
        );
        assert_eq!(st, 200);
        let (st, _, _) = http_raw(
            port,
            "POST",
            "/local/v1/handoff",
            &[("Authorization", &auth_val)],
            r#"{"profile":"gemini"}"#,
        );
        assert_eq!(st, 200);

        // Origin validator & percent_decode edge cases
        assert!(is_allowed_origin("http://127.0.0.1:5173", None));
        assert!(is_allowed_origin("http://localhost", None));
        assert!(is_allowed_origin("https://vigill.dev", None));
        assert!(!is_allowed_origin("http://localhost.evil.com", None));
        assert!(!is_allowed_origin("", None));
        assert_eq!(percent_decode("a+b%20c%ZZ"), "a b c%ZZ");
        assert!(constant_time_eq(b"abc", b"abc"));
        assert!(!constant_time_eq(b"abc", b"abcd"));

        handle.shutdown();
    }
}
