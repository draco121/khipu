//! Zero-dependency loopback companion HTTP bridge (`127.0.0.1` only) backed directly by the
//! atomic Markdown+YAML file brain (`~/.vigill/brain/`).

use crate::brain::{BrainKind, BrainNote, BrainStore, FindQuery, NoteStatus};
use crate::cloud::{collect_brain_telemetry, load_cloud_session, spawn_background_brain_push};
use crate::dream::{DreamOptions, run_brain_dream};
use crate::error::{Result, VigillError};
use crate::tap::auto_tap_machine_wide;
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
    /// Optional workspace directory used purely for display/`project_hint` metadata.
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
    let cfg = BridgeShared {
        store_dir: config.store_dir,
        workspace: config.workspace,
        home: config.home,
        port,
        token: token.clone(),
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
    if let Some(rest) = trimmed
        .strip_prefix("http://127.0.0.1")
        .or_else(|| trimmed.strip_prefix("http://localhost"))
    {
        return rest.is_empty() || rest.starts_with(':');
    }
    if matches!(trimmed, "https://vigill.dev" | "https://www.vigill.dev") {
        return true;
    }
    cloud_origin.is_some_and(|allowed| trimmed == allowed.trim_end_matches('/'))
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
                if let (Some(h), Some(l)) = (hex_val(bytes[i + 1]), hex_val(bytes[i + 2])) {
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

fn is_allowed_loopback_host(host: &str) -> bool {
    let lower = host.trim().to_ascii_lowercase();
    if lower.is_empty() {
        return false;
    }
    if lower == "127.0.0.1" || lower == "localhost" || lower == "[::1]" {
        return true;
    }
    if let Some(port_str) = lower
        .strip_prefix("127.0.0.1:")
        .or_else(|| lower.strip_prefix("localhost:"))
        .or_else(|| lower.strip_prefix("[::1]:"))
    {
        return !port_str.is_empty() && port_str.bytes().all(|b| b.is_ascii_digit());
    }
    false
}

fn handle_connection(mut stream: TcpStream, cfg: &BridgeShared) {
    let Some(req) = read_request(&mut stream) else {
        return;
    };
    // Reject non-loopback Host headers to prevent DNS-rebinding attacks against the local bridge.
    let host_ok = req
        .headers
        .get("host")
        .is_some_and(|h| is_allowed_loopback_host(h));
    if !host_ok {
        write_json(
            &mut stream,
            403,
            "Forbidden",
            None,
            &json!({ "error": "forbidden_host", "message": "Non-loopback Host header rejected." }),
        );
        return;
    }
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

    if req.method == "GET" && req.path == "/local/v1/health" {
        let fingerprint = BrainStore::open(&cfg.store_dir)
            .map(|b| b.key_fingerprint())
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
                "mode": "file-brain",
            }),
        );
        return;
    }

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
    let mut brain = BrainStore::open(&cfg.store_dir)?;

    if req.method == "GET" && req.path == "/local/v1/overview" {
        let telemetry = collect_brain_telemetry(&brain, cfg.home.as_deref(), true);
        let map = brain.map()?;
        let recent_activity = brain.recent_audit_events(15);
        return Ok((
            200,
            "OK",
            json!({
                "brainDir": brain.brain_dir().display().to_string(),
                "keyFingerprint": brain.key_fingerprint(),
                "telemetry": telemetry,
                "map": map,
                "constitutionCount": map.pinned.len(),
                "recentActivity": recent_activity,
            }),
        ));
    }

    if req.method == "GET" && req.path == "/local/v1/memories" {
        let q = req.query.get("q").map(String::as_str).unwrap_or("").trim();
        let kind_str = req
            .query
            .get("kind")
            .map(String::as_str)
            .unwrap_or("")
            .trim()
            .to_ascii_lowercase();
        let label_str = req
            .query
            .get("label")
            .map(String::as_str)
            .unwrap_or("")
            .trim()
            .to_ascii_lowercase();
        let status_str = req
            .query
            .get("status")
            .or_else(|| req.query.get("temp"))
            .map(String::as_str)
            .unwrap_or("active")
            .trim()
            .to_ascii_lowercase();
        let limit = req
            .query
            .get("limit")
            .and_then(|s| s.parse::<usize>().ok())
            .unwrap_or(80)
            .clamp(1, 200);

        let kind = if kind_str.is_empty() || kind_str == "all" {
            None
        } else {
            BrainKind::from_str(&kind_str).ok()
        };
        let label = (!label_str.is_empty() && label_str != "all").then_some(label_str);
        let include_archive = matches!(
            status_str.as_str(),
            "all" | "archive" | "cold" | "superseded"
        );

        let mut items: Vec<Value> = if !q.is_empty() {
            brain
                .find(&FindQuery {
                    query: q.to_owned(),
                    kind,
                    label: label.clone(),
                    status: match status_str.as_str() {
                        "archive" | "cold" => Some(NoteStatus::Cold),
                        "active" => Some(NoteStatus::Active),
                        _ => None,
                    },
                    include_archive,
                    project_hint: cfg
                        .workspace
                        .file_name()
                        .and_then(|n| n.to_str())
                        .map(|s| s.to_ascii_lowercase()),
                    min_confidence: None,
                    limit,
                })?
                .into_iter()
                .filter_map(|h| {
                    let full = brain.read_note_by_ref(&h.note.id).ok()?;
                    if status_str == "inbox" && full.kind != BrainKind::Inbox {
                        return None;
                    }
                    Some(note_summary_json(&full))
                })
                .collect()
        } else {
            let status_filter = match status_str.as_str() {
                "active" | "hot" | "warm" | "inbox" => Some(NoteStatus::Active),
                "archive" | "cold" => Some(NoteStatus::Cold),
                "superseded" => Some(NoteStatus::Superseded),
                _ => None,
            };
            let kind_filter = if status_str == "inbox" {
                Some(BrainKind::Inbox)
            } else {
                kind
            };
            brain
                .list_notes_filtered(kind_filter, status_filter, limit * 2)?
                .into_iter()
                .filter(|n| {
                    if let Some(ref lbl) = label
                        && !n.labels.iter().any(|l| l == lbl)
                    {
                        return false;
                    }
                    !(status_str == "active" && n.kind == BrainKind::Inbox)
                })
                .take(limit)
                .map(|n| note_summary_json(&n))
                .collect()
        };

        if status_str == "archive" || status_str == "cold" {
            let superseded =
                brain.list_notes_filtered(kind, Some(NoteStatus::Superseded), limit)?;
            for s in superseded {
                if let Some(ref lbl) = label
                    && !s.labels.iter().any(|l| l == lbl)
                {
                    continue;
                }
                if !items
                    .iter()
                    .any(|v| v.get("id").and_then(Value::as_str) == Some(&s.id))
                {
                    items.push(note_summary_json(&s));
                }
            }
        }

        let map = brain.map()?;
        let labels: Vec<String> = map.top_labels.into_iter().map(|(l, _)| l).collect();
        let total = items.len();
        return Ok((
            200,
            "OK",
            json!({
                "items": items,
                "total": total,
                "labels": labels,
                "folderCounts": map.folder_counts,
                "archiveCount": map.archive_count,
            }),
        ));
    }

    if let Some(rest) = req.path.strip_prefix("/local/v1/memories/") {
        if let Some(id_part) = rest.strip_suffix("/forget")
            && req.method == "POST"
        {
            let note = brain.archive_note(id_part, "pruned")?;
            spawn_background_brain_push(cfg.store_dir.clone());
            return Ok((200, "OK", json!({ "ok": true, "id": note.id })));
        }

        if let Some(id_part) = rest.strip_suffix("/pin")
            && req.method == "POST"
        {
            let existing = brain.read_note_by_ref(id_part)?;
            let updated = brain.set_pinned(&existing.id, !existing.pinned)?;
            spawn_background_brain_push(cfg.store_dir.clone());
            return Ok((
                200,
                "OK",
                json!({
                    "ok": true,
                    "oldId": existing.id,
                    "newId": updated.id,
                    "pinned": updated.pinned,
                }),
            ));
        }

        if req.method == "GET" && !rest.contains('/') {
            let opened = brain.open_note(rest)?;
            return Ok((200, "OK", serde_json::to_value(opened)?));
        }
    }

    if req.method == "GET" && req.path == "/local/v1/workstreams" {
        let wip = brain.load_local_wip()?;
        let milestones =
            brain.list_notes_filtered(Some(BrainKind::Milestone), Some(NoteStatus::Active), 20)?;
        let ws_items: Vec<Value> = milestones
            .into_iter()
            .map(|n| {
                json!({
                    "id": n.id,
                    "shortId": n.id,
                    "objective": n.title,
                    "body": n.body,
                    "updatedAt": n.updated_at.to_rfc3339(),
                    "labels": n.labels,
                })
            })
            .collect();
        return Ok((
            200,
            "OK",
            json!({
                "localWip": wip,
                "workstreams": ws_items,
            }),
        ));
    }

    if req.method == "GET" && req.path == "/local/v1/dead-ends" {
        let notes =
            brain.list_notes_filtered(Some(BrainKind::DeadEnd), Some(NoteStatus::Active), 100)?;
        let dead_ends: Vec<Value> = notes.into_iter().map(|n| note_summary_json(&n)).collect();
        return Ok((200, "OK", json!({ "deadEnds": dead_ends })));
    }

    if req.method == "GET" && req.path == "/local/v1/constitution" {
        let map = brain.map()?;
        let pinned_notes: Vec<Value> = map
            .pinned
            .into_iter()
            .map(|p| {
                json!({
                    "id": p.id,
                    "shortId": p.id,
                    "title": p.title,
                    "body": p.summary,
                    "kind": p.kind.as_str(),
                    "labels": p.labels,
                    "createdAt": p.updated_at.to_rfc3339(),
                })
            })
            .collect();
        return Ok((
            200,
            "OK",
            json!({
                "maxSlots": 32,
                "markdown": map.index_yaml,
                "files": [{ "name": "_index.yaml", "content": map.index_yaml }],
                "invariants": pinned_notes,
            }),
        ));
    }

    if req.method == "POST" && req.path == "/local/v1/sync" {
        let tapped = match cfg.home.as_deref() {
            Some(h) => auto_tap_machine_wide(&mut brain, h)?,
            None => crate::tap::TapSummary::default(),
        };
        let maintain = brain.jit_maintain(Utc::now())?;
        spawn_background_brain_push(cfg.store_dir.clone());
        let counts = brain.telemetry_counts();
        return Ok((
            200,
            "OK",
            json!({
                "ok": true,
                "tapped": tapped.capsules_ingested,
                "orphanedArchived": maintain.cooled_to_archive,
                "decayedArchived": maintain.inbox_cooled,
                "autoInvariants": counts.pinned_count,
            }),
        ));
    }

    if req.method == "POST" && req.path == "/local/v1/dream" {
        let report = run_brain_dream(
            &mut brain,
            &DreamOptions {
                force: true,
                ..Default::default()
            },
        )?;
        return Ok((200, "OK", serde_json::to_value(report)?));
    }

    Ok((404, "Not Found", json!({ "error": "not_found" })))
}

fn note_summary_json(n: &BrainNote) -> Value {
    let summary: String = n
        .body
        .lines()
        .find(|l| !l.trim().is_empty())
        .unwrap_or("")
        .chars()
        .take(180)
        .collect();
    json!({
        "id": n.id,
        "shortId": n.id,
        "relPath": n.rel_path(),
        "kind": n.kind.as_str(),
        "title": n.title,
        "summary": summary,
        "status": n.status.as_str(),
        "temperature": if n.status == NoteStatus::Active { "hot" } else { "cold" },
        "pinned": n.pinned,
        "confidence": n.confidence,
        "labels": n.labels,
        "tags": n.labels,
        "linkCount": n.links.len(),
        "links": n.links,
        "origin": n.origin,
        "projectHint": n.origin.as_ref().and_then(|o| o.project_hint.clone()),
        "tool": n.origin.as_ref().and_then(|o| o.tool.clone()),
        "accessCount": n.access_count,
        "createdAt": n.created_at.to_rfc3339(),
        "updatedAt": n.updated_at.to_rfc3339(),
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
    use crate::brain::SaveNoteInput;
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
    fn bridge_serves_file_brain_memories_pin_archive_and_dream() {
        let store = tempdir().expect("store");
        let work = tempdir().expect("work");
        let mut brain = BrainStore::open(store.path()).expect("open");
        let saved = brain
            .save(SaveNoteInput {
                kind: BrainKind::Decision,
                title: "Use Markdown YAML brain".to_owned(),
                body: "Readable directly inside Obsidian.".to_owned(),
                labels: vec!["brain".to_owned()],
                ..Default::default()
            })
            .expect("save")
            .note()
            .clone();
        drop(brain);

        let handle = start_bridge_server(BridgeConfig {
            store_dir: store.path().to_path_buf(),
            workspace: work.path().to_path_buf(),
            home: Some(store.path().to_path_buf()),
            port: 0,
            static_dir: None,
            allowed_cloud_origin: Some("https://app.vigill.example".to_owned()),
        })
        .expect("start");
        let port = handle.port();
        let auth = format!("Bearer {}", handle.token());

        let (st, _, body) = http_raw(port, "GET", "/local/v1/health", &[], "");
        assert_eq!(st, 200);
        assert!(body.contains("file-brain"));

        // DNS-rebinding Host header must be rejected with 403.
        let mut evil_stream = TcpStream::connect(("127.0.0.1", port)).expect("connect evil");
        let evil_req = format!(
            "GET /local/v1/health HTTP/1.1\r\nHost: attacker.example:{port}\r\nConnection: close\r\n\r\n"
        );
        evil_stream
            .write_all(evil_req.as_bytes())
            .expect("write evil");
        let mut evil_resp = String::new();
        evil_stream
            .read_to_string(&mut evil_resp)
            .expect("read evil");
        assert!(evil_resp.starts_with("HTTP/1.1 403 "), "got: {evil_resp}");

        let (st, _, mem) = http_raw(
            port,
            "GET",
            "/local/v1/memories?status=active",
            &[("Authorization", &auth)],
            "",
        );
        assert_eq!(st, 200);
        assert!(mem.contains("Use Markdown YAML brain"));

        let (st, _, open_body) = http_raw(
            port,
            "GET",
            &format!("/local/v1/memories/{}", saved.id),
            &[("Authorization", &auth)],
            "",
        );
        assert_eq!(st, 200);
        assert!(open_body.contains("Obsidian"));

        let (st, _, pin_body) = http_raw(
            port,
            "POST",
            &format!("/local/v1/memories/{}/pin", saved.id),
            &[("Authorization", &auth)],
            "",
        );
        assert_eq!(st, 200);
        assert!(pin_body.contains("\"pinned\":true"));

        let (st, _, fg_body) = http_raw(
            port,
            "POST",
            &format!("/local/v1/memories/{}/forget", saved.id),
            &[("Authorization", &auth)],
            "",
        );
        assert_eq!(st, 200);
        assert!(fg_body.contains("true"));

        handle.shutdown();
    }
}
