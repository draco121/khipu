//! End-to-end integration tests for Vigill v0.3.0:
//! atomic Markdown+YAML file brain, JIT-on-write/read/cooling, machine-wide watcher,
//! periodic & inbox-threshold Dream with cloud lease, and single-account PQC ADK multi-device sync.

use chrono::{Duration as ChronoDuration, Utc};
use serde_json::{Value, json};
use std::collections::HashMap;
use std::fs;
use std::io::{Read, Write};
use std::net::TcpListener;
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};
use tempfile::tempdir;
use vigill::{
    AccountDataKey, AdkResolution, BrainKind, BrainStore, CloudAuthSession, DreamMode,
    DreamOptions, DreamSchedule, EnsureAdkRequest, FindQuery, MAX_INDEX_YAML_BYTES, NoteOrigin,
    NoteStatus, PQC_ALGORITHM, SaveNoteInput, SaveOutcome, WatchOptions, cloud_pull_brain,
    cloud_push_brain, ensure_local_adk, parse_brain_note, register_device_after_handoff,
    run_brain_dream, run_watch, save_dream_config, serialize_brain_note,
};

#[test]
fn yaml_markdown_roundtrip_jit_scrub_corroborate_link_supersede_and_pinned() {
    let store = tempdir().expect("store");
    let mut brain = BrainStore::open(store.path()).expect("open");

    // 1. Secret scrubbing + auto-labeling on write
    let first = brain
        .save(SaveNoteInput {
            kind: BrainKind::Decision,
            title: "Use PostgreSQL port 5432 for billing".to_owned(),
            body: "Configure DATABASE_URL with token sk-ant-api03-1234567890abcdefghijklmnop for billing service migrations.".to_owned(),
            labels: vec!["postgres".to_owned()],
            pinned: true,
            origin: Some(NoteOrigin {
                device: Some("laptop-a".to_owned()),
                tool: Some("claude-code".to_owned()),
                project_hint: Some("billing-api".to_owned()),
                branch_hint: Some("main".to_owned()),
            }),
            ..Default::default()
        })
        .expect("save first");
    assert!(matches!(first, SaveOutcome::Created(_)));
    let n1 = first.note().clone();
    assert!(!n1.body.contains("sk-ant-api03-1234567890abcdefghijklmnop"));
    assert!(n1.labels.contains(&"postgres".to_owned()));

    // Verify raw file on disk roundtrips strictly (Obsidian native)
    let raw_md = fs::read_to_string(brain.brain_dir().join(n1.rel_path())).expect("read md");
    assert!(raw_md.starts_with("---\n"));
    let serialized = serialize_brain_note(&n1);
    let reparsed = parse_brain_note(&serialized, &n1.rel_path(), n1.kind).expect("reparse");
    assert_eq!(reparsed.id, n1.id);
    assert!(reparsed.pinned);
    assert_eq!(reparsed.origin, n1.origin);

    // 2. Polarity guard: contradictory decision must NOT collapse into n1
    let negated = brain
        .save(SaveNoteInput {
            kind: BrainKind::Decision,
            title: "Do not use PostgreSQL port 5432 for billing".to_owned(),
            body: "Switch billing queue off PostgreSQL port 5432 because write amplification stalled checkpoints.".to_owned(),
            labels: vec!["postgres".to_owned()],
            ..Default::default()
        })
        .expect("save negated");
    assert!(matches!(negated, SaveOutcome::Created(_)));
    assert_ne!(negated.note().id, n1.id);

    // 3. Numeric guard: port 5433 must NOT collapse into port 5432
    let port_5433 = brain
        .save(SaveNoteInput {
            kind: BrainKind::Decision,
            title: "Use PostgreSQL port 5433 for billing".to_owned(),
            body: "Read replica listens on PostgreSQL port 5433 for analytics queries.".to_owned(),
            labels: vec!["postgres".to_owned()],
            ..Default::default()
        })
        .expect("save 5433");
    assert!(matches!(port_5433, SaveOutcome::Created(_)));
    assert_ne!(port_5433.note().id, n1.id);

    // 4. Duplicate corroborates cleanly
    let dup = brain
        .save(SaveNoteInput {
            kind: BrainKind::Decision,
            title: "Use PostgreSQL port 5433 for billing".to_owned(),
            body: "Confirmed analytics read replica listens on PostgreSQL port 5433.".to_owned(),
            labels: vec!["postgres".to_owned()],
            origin: Some(NoteOrigin {
                device: Some("desktop-b".to_owned()),
                tool: Some("codex".to_owned()),
                project_hint: Some("analytics".to_owned()),
                branch_hint: None,
            }),
            ..Default::default()
        })
        .expect("save dup");
    assert!(matches!(dup, SaveOutcome::Corroborated(_)));
    assert_eq!(dup.note().id, port_5433.note().id);

    // 5. Auto-linking & supersedes protection on pinned note
    let unpinned = brain
        .save(SaveNoteInput {
            kind: BrainKind::Fact,
            title: "Old cache TTL is 60 seconds".to_owned(),
            body: "Redis session cache TTL was 60 seconds during initial beta.".to_owned(),
            labels: vec!["redis".to_owned()],
            ..Default::default()
        })
        .expect("save unpinned");
    let unpinned_id = unpinned.note().id.clone();

    let replacement = brain
        .save(SaveNoteInput {
            kind: BrainKind::Fact,
            title: "New cache TTL is 300 seconds".to_owned(),
            body: "Redis session cache TTL bumped to 300 seconds after hit-rate analysis."
                .to_owned(),
            labels: vec!["redis".to_owned()],
            supersedes: vec![unpinned_id.clone(), n1.id.clone()],
            ..Default::default()
        })
        .expect("save replacement");
    assert_ne!(replacement.note().id, unpinned_id);
    // Unpinned target was archived (`superseded`), pinned target remains active!
    assert_eq!(
        brain.open_note(&unpinned_id).expect("open old").note.status,
        NoteStatus::Superseded
    );
    assert_eq!(
        brain.open_note(&n1.id).expect("open pinned").note.status,
        NoteStatus::Active
    );

    // 6. _index.yaml stays strictly <= 2048 bytes even with many notes
    for i in 0..30 {
        brain
            .save(SaveNoteInput {
                kind: BrainKind::Fact,
                title: format!("Service metric invariant #{i}: latency budget {}ms", 50 + i),
                body: format!(
                    "Distinct subsystem #{i} verifies latency budget {}ms.",
                    50 + i
                ),
                labels: vec![format!("svc-{i}")],
                ..Default::default()
            })
            .expect("save bulk");
    }
    let map = brain.map().expect("map");
    assert!(map.index_yaml.len() <= MAX_INDEX_YAML_BYTES);
}

#[test]
fn jit_read_lru_soft_project_boost_passive_cooling_and_obsidian_watch() {
    let store = tempdir().expect("store");
    let fake_home = tempdir().expect("home");
    let mut brain = BrainStore::open(store.path()).expect("open");

    let n_alpha = brain
        .save(SaveNoteInput {
            kind: BrainKind::Procedure,
            title: "Rotate webhook signing secrets safely".to_owned(),
            body: "Use dual-key grace window when rotating webhook HMAC signing secrets."
                .to_owned(),
            labels: vec!["webhooks".to_owned(), "security".to_owned()],
            origin: Some(NoteOrigin {
                device: None,
                tool: Some("claude-code".to_owned()),
                project_hint: Some("alpha-service".to_owned()),
                branch_hint: None,
            }),
            ..Default::default()
        })
        .expect("alpha")
        .note()
        .clone();

    let n_beta = brain
        .save(SaveNoteInput {
            kind: BrainKind::Procedure,
            title: "Verify webhook signature timestamps".to_owned(),
            body: "Reject incoming webhook signatures older than five minutes to block replay attacks.".to_owned(),
            labels: vec!["webhooks".to_owned(), "security".to_owned()],
            origin: Some(NoteOrigin {
                device: None,
                tool: Some("codex".to_owned()),
                project_hint: Some("beta-service".to_owned()),
                branch_hint: None,
            }),
            ..Default::default()
        })
        .expect("beta")
        .note()
        .clone();

    // Non-isolating soft project boost: searching from beta-service returns BOTH notes, beta first
    let hits = brain
        .find(&FindQuery {
            query: "webhook signature".to_owned(),
            project_hint: Some("beta-service".to_owned()),
            limit: 5,
            ..Default::default()
        })
        .expect("find");
    assert_eq!(hits.len(), 2);
    assert_eq!(hits[0].note.id, n_beta.id);

    // LRU bump on open_note
    let before = brain
        .open_note(&n_alpha.id)
        .expect("open 1")
        .note
        .access_count;
    let after = brain
        .open_note(&n_alpha.id)
        .expect("open 2")
        .note
        .access_count;
    assert_eq!(after, before + 1);

    // Passive cooling: inbox notes cool after 14d, active notes after 45d
    let old_inbox = brain
        .save(SaveNoteInput {
            kind: BrainKind::Inbox,
            title: "Transient debug clue".to_owned(),
            body: "Investigate flaky DNS lookup during integration startup.".to_owned(),
            ..Default::default()
        })
        .expect("inbox")
        .note()
        .clone();
    let maint = brain
        .jit_maintain(Utc::now() + ChronoDuration::days(16))
        .expect("cool inbox");
    assert!(maint.cooled_to_archive >= 1);
    assert_eq!(
        brain
            .open_note(&old_inbox.id)
            .expect("open cooled")
            .note
            .status,
        NoteStatus::Cold
    );
    assert_eq!(
        brain
            .open_note(&n_alpha.id)
            .expect("alpha still warm")
            .note
            .status,
        NoteStatus::Active
    );

    // External Obsidian .md edit dropped directly into brain/facts/ is picked up by run_watch
    let obsidian_note = brain.brain_dir().join("facts").join("obsidian-manual.md");
    fs::write(
        &obsidian_note,
        "---\nid: \"obsidian-manual\"\nkind: fact\ntitle: \"Manual Obsidian note\"\nstatus: active\nlabels: [obsidian, manual]\n---\n\nEdited directly in Obsidian without running any CLI command.\n",
    )
    .expect("write obsidian note");
    let _ws = run_watch(
        &mut brain,
        &WatchOptions {
            home: Some(fake_home.path().to_path_buf()),
            debounce: Duration::from_millis(10),
            fallback_interval: Duration::from_secs(1),
            max_cycles: 1,
            auto_cloud_sync: false,
            bridge_port: None,
            notify: false,
            auto_update: false,
        },
    )
    .expect("watch cycle");
    let opened = brain
        .open_note("obsidian-manual")
        .expect("find obsidian note");
    assert!(opened.note.body.contains("Edited directly in Obsidian"));
}

#[test]
fn periodic_dream_respects_pinned_notes_and_cloud_lease() {
    let store = tempdir().expect("store");
    let mut brain = BrainStore::open(store.path()).expect("open");

    // Seed one pinned note + some inbox notes
    let pinned = brain
        .save(SaveNoteInput {
            kind: BrainKind::Decision,
            title: "Never delete production audit rows".to_owned(),
            body: "Compliance requires retaining audit rows for 7 years.".to_owned(),
            pinned: true,
            ..Default::default()
        })
        .expect("pinned")
        .note()
        .clone();

    for i in 0..3 {
        brain
            .save(SaveNoteInput {
                kind: BrainKind::Inbox,
                title: format!("Inbox note {i}: cargo clippy tip"),
                body: format!("Fix warning {i} cleanly without #[allow] suppressions."),
                labels: vec!["rust".to_owned()],
                ..Default::default()
            })
            .expect("inbox");
    }

    // The daily run is due, so only the cloud lease held by another device can stop it.
    let mut cfg = vigill::load_dream_config(store.path()).expect("load cfg");
    cfg.enabled = true;
    cfg.mode = DreamMode::Managed;
    cfg.schedule = DreamSchedule::Daily;
    save_dream_config(store.path(), &cfg).expect("save cfg");
    let mut st = vigill::load_dream_state(store.path()).expect("load state");
    st.last_run_at = Some(Utc::now() - ChronoDuration::hours(25));
    vigill::save_dream_state(store.path(), &st).expect("save state");

    // Mock cloud server denying the 15-min Dream lease -> periodic Dream MUST skip!
    let listener = TcpListener::bind("127.0.0.1:0").expect("bind lease mock");
    let addr = listener.local_addr().expect("addr");
    let lease_url = format!("http://{addr}");
    thread::spawn(move || {
        if let Ok((mut stream, _)) = listener.accept() {
            let mut buf = [0u8; 2048];
            let _ = stream.read(&mut buf);
            let body = r#"{"granted":false,"heldByDeviceId":"dev_other"}"#;
            let resp = format!(
                "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                body.len()
            );
            let _ = stream.write_all(resp.as_bytes());
        }
    });
    fs::write(
        store.path().join("cloud_auth.json"),
        json!({
            "server_url": lease_url,
            "uid": "u_test",
            "email": "test@vigill.dev",
            "device_id": "dev_local",
            "id_token": "tok",
            "refresh_token": "ref",
            "api_key": "vigill-edge",
            "key_fingerprint": "0123456789abcdef",
            "last_pull_seq": 0,
            "pushed_event_keys": []
        })
        .to_string(),
    )
    .expect("seed auth");
    let skipped = run_brain_dream(&mut brain, &DreamOptions::default()).expect("periodic leased");
    assert!(
        skipped
            .skipped_reason
            .as_deref()
            .is_some_and(|r| r.contains("lease")),
        "expected lease skip, got {skipped:?}"
    );

    // Zero-LLM local Dreaming is cleanly retired and must never pollute durable folders.
    let retired = run_brain_dream(
        &mut brain,
        &DreamOptions {
            mode: Some(DreamMode::Local),
            force: true,
            ..Default::default()
        },
    )
    .expect("local retired");
    assert!(
        retired
            .skipped_reason
            .as_deref()
            .is_some_and(|r| r.contains("retired")),
        "expected retired local dream message, got {retired:?}"
    );
    assert_eq!(
        brain
            .open_note(&pinned.id)
            .expect("pinned still active")
            .note
            .status,
        NoteStatus::Active
    );
    let _ = fs::remove_file(store.path().join("cloud_auth.json"));
}

#[test]
fn parallel_navigator_judge_dream_enforces_citations_staging_pinned_and_scoped_links() {
    let store = tempdir().expect("store");
    let mut brain = BrainStore::open(store.path()).expect("open");

    let pinned = brain
        .save(SaveNoteInput {
            kind: BrainKind::Core,
            title: "Never expose plaintext tokens in logs".to_owned(),
            body: "Mandatory security axiom.".to_owned(),
            pinned: true,
            open_to_general: vec!["secret redaction policy".to_owned()],
            ..Default::default()
        })
        .expect("pinned")
        .note()
        .clone();

    let ep_a = brain
        .save(SaveNoteInput {
            kind: BrainKind::Episodic,
            title: "Session A: Auth refresh rate limit".to_owned(),
            body: "[USER] Fix 429 loop\n[ASSISTANT] Back off daemon refresh on 429.".to_owned(),
            open_to_general: vec![
                "retry backoff on 429".to_owned(),
                "secret redaction policy".to_owned(),
            ],
            open_to_specialized: vec!["cloud-auth-refresh".to_owned()],
            ..Default::default()
        })
        .expect("ep_a")
        .note()
        .clone();

    let ep_b = brain
        .save(SaveNoteInput {
            kind: BrainKind::Episodic,
            title: "Session B: Quantum lattice key wrapping".to_owned(),
            body: "[USER] Wrap ADK keys\n[ASSISTANT] Use ML-KEM-768 plus X25519 hybrid wrapping."
                .to_owned(),
            open_to_general: vec!["hybrid post-quantum key wrap".to_owned()],
            open_to_specialized: vec!["adk-wrapping-module".to_owned()],
            ..Default::default()
        })
        .expect("ep_b")
        .note()
        .clone();

    let expired_tmp = brain
        .save(SaveNoteInput {
            kind: BrainKind::Temporal,
            title: "Temporary staging cap is 5 req/min".to_owned(),
            body: "Expires after benchmark run.".to_owned(),
            valid_until: Some(Utc::now() + ChronoDuration::hours(1)),
            open_to_specialized: vec!["cloud-auth-refresh".to_owned()],
            ..Default::default()
        })
        .expect("expired_tmp")
        .note()
        .clone();

    let maint = brain
        .jit_maintain(Utc::now() + ChronoDuration::hours(2))
        .expect("jit maintain");
    assert_eq!(maint.temporal_expired, 1);

    let captured_run_ids: Arc<Mutex<Vec<String>>> = Arc::new(Mutex::new(Vec::new()));
    let cap_bg = Arc::clone(&captured_run_ids);
    let ep_a_id = ep_a.id.clone();
    let ep_b_id = ep_b.id.clone();
    let pinned_id = pinned.id.clone();
    let tmp_id = expired_tmp.id.clone();

    let listener = TcpListener::bind("127.0.0.1:0").expect("bind mock dream");
    listener.set_nonblocking(true).expect("nb");
    let mock_url = format!("http://{}", listener.local_addr().expect("addr"));
    let stop = Arc::new(std::sync::atomic::AtomicBool::new(false));
    let stop_bg = Arc::clone(&stop);

    let srv = thread::spawn(move || {
        while !stop_bg.load(std::sync::atomic::Ordering::Acquire) {
            match listener.accept() {
                Ok((mut stream, _)) => {
                    let _ = stream.set_read_timeout(Some(std::time::Duration::from_secs(2)));
                    let mut raw = Vec::new();
                    let mut buf = [0u8; 4096];
                    loop {
                        match stream.read(&mut buf) {
                            Ok(0) => break,
                            Ok(n) => {
                                raw.extend_from_slice(&buf[..n]);
                                if let Some(pos) = raw.windows(4).position(|w| w == b"\r\n\r\n") {
                                    let hdr = String::from_utf8_lossy(&raw[..pos]);
                                    let cl = hdr
                                        .lines()
                                        .find_map(|l| {
                                            l.to_ascii_lowercase()
                                                .strip_prefix("content-length:")
                                                .and_then(|v| v.trim().parse::<usize>().ok())
                                        })
                                        .unwrap_or(0);
                                    if raw.len() >= pos + 4 + cl {
                                        break;
                                    }
                                }
                            }
                            Err(_) => break,
                        }
                    }
                    let req_str = String::from_utf8_lossy(&raw);
                    if req_str.starts_with("GET ") && req_str.contains("/__stop") {
                        break;
                    }
                    let body_json: Value = req_str
                        .split_once("\r\n\r\n")
                        .and_then(|(_, b)| serde_json::from_str(b).ok())
                        .unwrap_or_default();
                    if req_str.contains("/api/v1/dream/runs") {
                        let resp_b = r#"{"ok":true,"deduplicated":true}"#;
                        let resp = format!(
                            "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{resp_b}",
                            resp_b.len()
                        );
                        let _ = stream.write_all(resp.as_bytes());
                        continue;
                    }
                    if let Some(rid) = body_json.get("runId").and_then(Value::as_str) {
                        cap_bg.lock().expect("lock").push(rid.to_owned());
                    }
                    let cand_str = body_json.to_string();
                    let plan = if cand_str.contains(&ep_a_id) {
                        json!({
                            "summary": "cluster-a",
                            "create_nodes": [
                                {
                                    "kind": "core",
                                    "title": "Single source hunch about retries",
                                    "body": "Should be downgraded to latent.",
                                    "confidence": 0.95,
                                    "open_to_general": ["retry backoff on 429"],
                                    "evidence": [ep_a_id]
                                },
                                {
                                    "kind": "fact",
                                    "title": "Hallucinated uncited claim",
                                    "body": "Must be dropped completely.",
                                    "evidence": ["nonexistent_id_xyz"]
                                }
                            ],
                            "evolve_nodes": [
                                {
                                    "target_id": tmp_id,
                                    "append_body": "Cap was lifted after testing.",
                                    "temporal_state": "historical",
                                    "evidence": [ep_a_id]
                                }
                            ],
                            "typed_links": [
                                {
                                    "from_id": ep_a_id,
                                    "to_id": pinned_id,
                                    "scope": "general",
                                    "reason": "shared security discipline"
                                }
                            ],
                            "contradictions": [
                                {
                                    "winner_id": ep_a_id,
                                    "loser_ids": [pinned_id],
                                    "reason": "claims conflict"
                                }
                            ]
                        })
                    } else if cand_str.contains(&ep_b_id) {
                        json!({
                            "summary": "cluster-b",
                            "create_nodes": [
                                {
                                    "kind": "latent",
                                    "title": "Hybrid wrapping pattern candidate",
                                    "body": "Observed ML-KEM-768 + X25519.",
                                    "open_to_general": ["hybrid post-quantum key wrap"],
                                    "evidence": [ep_b_id]
                                }
                            ],
                            "typed_links": [
                                {
                                    "from_id": ep_b_id,
                                    "to_id": pinned_id,
                                    "scope": "specialized",
                                    "reason": "token key protection"
                                }
                            ]
                        })
                    } else {
                        json!({ "summary": "stitch", "typed_links": [] })
                    };
                    let resp_b = json!({
                        "model": "@cf/meta/llama-3.3-70b-instruct-fp8-fast",
                        "plan": plan,
                        "tokensUsed": 25
                    })
                    .to_string();
                    let resp = format!(
                        "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{resp_b}",
                        resp_b.len()
                    );
                    let _ = stream.write_all(resp.as_bytes());
                }
                Err(e) if e.kind() == std::io::ErrorKind::WouldBlock => {
                    thread::sleep(std::time::Duration::from_millis(10));
                }
                Err(_) => break,
            }
        }
    });

    fs::write(
        store.path().join("cloud_auth.json"),
        json!({
            "server_url": mock_url,
            "uid": "u_par",
            "email": "par@vigill.dev",
            "device_id": "dev_par",
            "id_token": "tok",
            "refresh_token": "ref",
            "api_key": "vigill-edge",
            "key_fingerprint": "0123456789abcdef",
            "last_pull_seq": 0,
            "pushed_event_keys": []
        })
        .to_string(),
    )
    .expect("seed auth");

    let rep = run_brain_dream(
        &mut brain,
        &DreamOptions {
            mode: Some(DreamMode::Managed),
            force: true,
            ..Default::default()
        },
    )
    .expect("parallel dream");
    stop.store(true, std::sync::atomic::Ordering::Release);
    let _ = srv.join();

    assert!(rep.skipped_reason.is_none());
    let run_ids = captured_run_ids.lock().expect("lock").clone();
    assert!(
        run_ids.len() >= 2,
        "expected multi-cluster parallel calls, got {run_ids:?}"
    );
    assert!(
        run_ids.iter().all(|r| r == &run_ids[0]),
        "all shards must share one runId"
    );

    let active = brain
        .list_notes_filtered(None, Some(NoteStatus::Active), 100)
        .expect("list active");
    assert!(
        !active
            .iter()
            .any(|n| n.title.contains("Hallucinated uncited claim")),
        "uncited claim must be rejected"
    );
    let hunch = active
        .iter()
        .find(|n| n.title.contains("Single source hunch"))
        .expect("downgraded hunch");
    assert_eq!(
        hunch.kind,
        BrainKind::Latent,
        "single-source core must downgrade to latent"
    );
    assert!(hunch.confidence <= 0.70);

    assert_eq!(
        brain.read_note_by_ref(&pinned.id).expect("pinned").status,
        NoteStatus::Active
    );
    assert!(
        active
            .iter()
            .any(|n| n.kind == BrainKind::Latent && n.title.contains("Review conflict with pinned")),
        "contradiction against pinned note must emit latent review node"
    );

    let evolved_tmp = brain.read_note_by_ref(&expired_tmp.id).expect("tmp");
    assert_eq!(
        evolved_tmp.temporal_state,
        Some(vigill::TemporalState::Historical)
    );
    assert!(evolved_tmp.body.contains("## Evolution ("));

    let ep_a_after = brain.read_note_by_ref(&ep_a.id).expect("ep_a");
    assert!(ep_a_after.labels.iter().any(|l| l == "dream-processed"));
    assert!(ep_a_after.links_general.contains(&pinned.rel_path()));
}

#[derive(Default)]
struct MockRelayState {
    next_seq: u64,
    devices_by_machine: HashMap<String, String>,
    devices: HashMap<String, Value>,
    files: Vec<Value>,
    recovery_adk_json: String,
    password_adk_json: String,
}

#[test]
fn two_device_machine_dedupe_pqc_adk_wrap_and_cross_device_signature_sync() {
    let state = Arc::new(Mutex::new(MockRelayState {
        next_seq: 1,
        ..Default::default()
    }));
    let listener = TcpListener::bind("127.0.0.1:0").expect("bind relay");
    listener.set_nonblocking(true).expect("nonblocking");
    let server_url = format!("http://{}", listener.local_addr().expect("addr"));
    let st_bg = Arc::clone(&state);

    let _srv = thread::spawn(move || {
        let deadline = Instant::now() + Duration::from_secs(12);
        while Instant::now() < deadline {
            let Ok((mut stream, _)) = listener.accept() else {
                thread::sleep(Duration::from_millis(10));
                continue;
            };
            let _ = stream.set_read_timeout(Some(Duration::from_secs(2)));
            let mut buf = Vec::new();
            let mut tmp = [0u8; 4096];
            let mut header_end = None;
            let mut content_len = 0usize;
            while let Ok(n) = stream.read(&mut tmp) {
                if n == 0 {
                    break;
                }
                buf.extend_from_slice(&tmp[..n]);
                if header_end.is_none()
                    && let Some(pos) = buf.windows(4).position(|w| w == b"\r\n\r\n")
                {
                    header_end = Some(pos + 4);
                    for line in String::from_utf8_lossy(&buf[..pos]).lines() {
                        if let Some((k, v)) = line.split_once(':')
                            && k.eq_ignore_ascii_case("content-length")
                        {
                            content_len = v.trim().parse().unwrap_or(0);
                        }
                    }
                }
                if let Some(end) = header_end
                    && buf.len() >= end + content_len
                {
                    break;
                }
            }
            let head = String::from_utf8_lossy(&buf);
            let req_line = head.lines().next().unwrap_or_default().to_owned();
            let body: Value = header_end
                .and_then(|end| serde_json::from_slice(&buf[end..]).ok())
                .unwrap_or(Value::Null);

            let mut st = st_bg.lock().expect("lock");
            let peer_list = |s: &MockRelayState| -> Vec<Value> {
                s.devices
                    .iter()
                    .map(|(id, d)| {
                        json!({
                            "deviceId": id,
                            "deviceName": d["deviceName"],
                            "keyFingerprint": d["keyFingerprint"],
                            "ed25519PubkeyHex": d["ed25519PubkeyHex"],
                            "pqcPubkeyHex": d["pqcPubkeyHex"],
                            "x25519PubkeyHex": d["x25519PubkeyHex"],
                            "needsAdkWrap": d["wrappedAdkJson"].as_str().unwrap_or("").is_empty(),
                        })
                    })
                    .collect()
            };

            let resp_val = if req_line.starts_with("POST /api/v1/devices/register ") {
                let mhash = body["machineIdHash"].as_str().unwrap_or("").to_owned();
                let dev_id = if let Some(existing) = st.devices_by_machine.get(&mhash) {
                    existing.clone()
                } else {
                    let id = format!("dev_{}", st.devices.len() + 1);
                    st.devices_by_machine.insert(mhash, id.clone());
                    id
                };
                let existing_wrap = st
                    .devices
                    .get(&dev_id)
                    .and_then(|d| d["wrappedAdkJson"].as_str())
                    .unwrap_or("")
                    .to_owned();
                st.devices.insert(
                    dev_id.clone(),
                    json!({
                        "deviceName": body["deviceName"],
                        "keyFingerprint": body["keyFingerprint"],
                        "ed25519PubkeyHex": body["ed25519PubkeyHex"],
                        "pqcPubkeyHex": body["pqcPubkeyHex"],
                        "x25519PubkeyHex": body["x25519PubkeyHex"],
                        "wrappedAdkJson": existing_wrap,
                    }),
                );
                json!({
                    "uid": "u_single",
                    "email": "solo@vigill.dev",
                    "deviceId": dev_id,
                    "deviceName": body["deviceName"],
                    "plan": "pro",
                    "maxDevices": 10,
                    "idToken": "tok",
                    "refreshToken": "ref",
                    "apiKey": "vigill-edge",
                    "peerDevices": peer_list(&st),
                    "wrappedAdkJson": existing_wrap,
                    "recoveryAdkJson": st.recovery_adk_json,
                    "passwordAdkJson": st.password_adk_json,
                })
            } else if req_line.starts_with("PUT /api/v1/account/adk ") {
                if let Some(r) = body["recoveryAdkJson"].as_str() {
                    st.recovery_adk_json = r.to_owned();
                }
                if let Some(p) = body["passwordAdkJson"].as_str() {
                    st.password_adk_json = p.to_owned();
                }
                if let (Some(did), Some(sw)) = (
                    body["deviceId"].as_str(),
                    body["selfWrappedAdkJson"].as_str(),
                ) && let Some(dev) = st.devices.get_mut(did)
                {
                    dev["wrappedAdkJson"] = Value::String(sw.to_owned());
                }
                json!({ "ok": true })
            } else if req_line.starts_with("POST /api/v1/devices/")
                && req_line.contains("/wrap-adk ")
            {
                let parts: Vec<&str> = req_line.split('/').collect();
                let did = parts.get(4).copied().unwrap_or("");
                if let Some(dev) = st.devices.get_mut(did)
                    && let Some(wj) = body["wrappedAdkJson"].as_str()
                {
                    dev["wrappedAdkJson"] = Value::String(wj.to_owned());
                }
                json!({ "ok": true })
            } else if req_line.starts_with("POST /api/v1/sync/push ") {
                if let Some(arr) = body["files"].as_array() {
                    for f in arr {
                        let mut f_obj = f.clone();
                        f_obj["seq"] = json!(st.next_seq);
                        st.next_seq += 1;
                        let fid = f_obj["fileId"].as_str().unwrap_or("").to_owned();
                        st.files.retain(|x| x["fileId"].as_str() != Some(&fid));
                        st.files.push(f_obj);
                    }
                }
                json!({
                    "ok": true,
                    "latestSeq": st.next_seq.saturating_sub(1),
                    "peerDevices": peer_list(&st),
                })
            } else if req_line.starts_with("GET /api/v1/sync/pull") {
                let did = req_line
                    .split("deviceId=")
                    .nth(1)
                    .and_then(|s| s.split(['&', ' ']).next())
                    .unwrap_or("");
                let wrap = st
                    .devices
                    .get(did)
                    .and_then(|d| d["wrappedAdkJson"].as_str())
                    .unwrap_or("")
                    .to_owned();
                json!({
                    "files": st.files,
                    "latestSeq": st.next_seq.saturating_sub(1),
                    "peerDevices": peer_list(&st),
                    "wrappedAdkJson": wrap,
                    "recoveryAdkJson": st.recovery_adk_json,
                    "passwordAdkJson": st.password_adk_json,
                })
            } else {
                json!({ "ok": true })
            };

            let resp_s = resp_val.to_string();
            let resp = format!(
                "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{resp_s}",
                resp_s.len()
            );
            let _ = stream.write_all(resp.as_bytes());
        }
    });

    // Device A logs in & saves a note
    let store_a = tempdir().expect("store a");
    let mut brain_a = BrainStore::open(store_a.path()).expect("open a");
    // Simulate deterministic machine hash per device using distinct store dirs via post-handoff registration:
    let mut sess_a = CloudAuthSession {
        server_url: server_url.clone(),
        uid: "u_solo".to_owned(),
        email: "solo@vigill.dev".to_owned(),
        device_id: "cli".to_owned(),
        id_token: "tok_a".to_owned(),
        refresh_token: "ref_a".to_owned(),
        api_key: "vigill-edge".to_owned(),
        key_fingerprint: brain_a.key_fingerprint(),
        last_pull_seq: 0,
        pushed_event_keys: std::collections::BTreeSet::new(),
        vault_id: String::new(),
        vault_name: String::new(),
        plan: "free".to_owned(),
        max_vaults: 2,
        pqc_algorithm: PQC_ALGORITHM.to_owned(),
        pqc_fingerprint: brain_a.pqc_fingerprint(),
        vault_peers: Vec::new(),
    };
    let resp_a = register_device_after_handoff(&brain_a, &mut sess_a, "Laptop A", "linux-x86_64")
        .expect("register a");
    let res_a = ensure_local_adk(
        &brain_a,
        &mut sess_a,
        EnsureAdkRequest {
            wrapped_adk_json: &resp_a.wrapped_adk_json,
            recovery_adk_json: &resp_a.recovery_adk_json,
            password_adk_json: &resp_a.password_adk_json,
            password: Some("StrongPass!1"),
            recovery_key: None,
            reset_cloud_key: false,
        },
    )
    .expect("adk a");
    let adk_a = match res_a {
        AdkResolution::Ready { adk, .. } => adk,
        AdkResolution::PendingPeerWrap => panic!("first device must mint ADK immediately"),
    };

    // Note saved on Device A and pushed to relay
    let note_a = brain_a
        .save(SaveNoteInput {
            kind: BrainKind::Decision,
            title: "Use XChaCha20-Poly1305 ADK".to_owned(),
            body: "All personal brain files share one account data key wrapped per device."
                .to_owned(),
            labels: vec!["crypto".to_owned()],
            ..Default::default()
        })
        .expect("save note a")
        .note()
        .clone();
    let pushed = cloud_push_brain(&brain_a, &mut sess_a, Duration::from_secs(5)).expect("push a");
    assert_eq!(pushed.events_exported, 1);

    // Device B (independent Ed25519 + ML-KEM-768 keys) gets wrapped via PQC, pulls, verifies signature!
    let store_b = tempdir().expect("store b");
    let mut brain_b = BrainStore::open(store_b.path()).expect("open b");
    let wrapped_for_b = adk_a
        .wrap_for_device_pqc(
            &brain_b.pqc_key().encaps_key_hex(),
            &brain_b.x25519_public_hex(),
            "u_single",
        )
        .expect("wrap for b");
    let unwrapped_b = AccountDataKey::unwrap_for_device_pqc(
        brain_b.pqc_key(),
        brain_b.operator_key(),
        &wrapped_for_b,
        "u_single",
    )
    .expect("unwrap on b");
    assert_eq!(adk_a.as_bytes(), unwrapped_b.as_bytes());
    unwrapped_b
        .save(&store_b.path().join(vigill::ACCOUNT_ADK_FILE))
        .expect("save b adk");

    // Register Device B directly into mock relay as dev_2 with its own Ed25519 pubkey
    {
        let mut st = state.lock().expect("lock");
        st.devices.insert(
            "dev_2".to_owned(),
            json!({
                "deviceName": "Workstation B",
                "keyFingerprint": brain_b.key_fingerprint(),
                "ed25519PubkeyHex": brain_b.verifying_key_hex(),
                "pqcPubkeyHex": brain_b.pqc_key().encaps_key_hex(),
                "x25519PubkeyHex": brain_b.x25519_public_hex(),
                "wrappedAdkJson": serde_json::to_string(&wrapped_for_b).expect("ser wrap"),
            }),
        );
    }
    let mut sess_b = vigill::CloudAuthSession {
        server_url: server_url.clone(),
        uid: "u_single".to_owned(),
        email: "solo@vigill.dev".to_owned(),
        device_id: "dev_2".to_owned(),
        id_token: "tok".to_owned(),
        refresh_token: "ref".to_owned(),
        api_key: "vigill-edge".to_owned(),
        key_fingerprint: brain_b.key_fingerprint(),
        last_pull_seq: 0,
        pushed_event_keys: std::collections::BTreeSet::new(),
        vault_id: String::new(),
        vault_name: String::new(),
        plan: "pro".to_owned(),
        max_vaults: 10,
        pqc_algorithm: vigill::PQC_ALGORITHM.to_owned(),
        pqc_fingerprint: brain_b.pqc_fingerprint(),
        vault_peers: Vec::new(),
    };
    let pulled_b =
        cloud_pull_brain(&mut brain_b, &mut sess_b, Duration::from_secs(5)).expect("pull b");
    assert_eq!(pulled_b.events_imported, 1);
    let opened_b = brain_b
        .open_note(&note_a.id)
        .expect("open synced note on b");
    assert_eq!(opened_b.note.title, "Use XChaCha20-Poly1305 ADK");

    // Re-registering from the same physical machine (same machine_id_hash) deduplicates to dev_1!
    let mut relogin_sess = sess_a.clone();
    register_device_after_handoff(
        &brain_a,
        &mut relogin_sess,
        "Laptop A Reinstalled",
        "linux-x86_64",
    )
    .expect("re-register a");
    assert_eq!(relogin_sess.device_id, sess_a.device_id);
}

#[test]
fn structured_jit_write_wires_bidirectional_links_and_flags_potential_conflicts() {
    let store = tempdir().expect("store");
    let mut brain = BrainStore::open(store.path()).expect("open");

    let base = brain
        .save_detailed(SaveNoteInput {
            kind: BrainKind::Decision,
            title: "Use Redis port 6379 for session cache".to_owned(),
            body: "Primary session store uses Redis on port 6379 with TLS enabled.".to_owned(),
            labels: vec!["redis".to_owned(), "sessions".to_owned()],
            ..Default::default()
        })
        .expect("save base");
    let base_id = base.outcome.note().id.clone();

    // Conflicting numeric decision WITHOUT supersedes -> non-destructive potential_conflicts hint!
    let conflict = brain
        .save_detailed(SaveNoteInput {
            kind: BrainKind::Decision,
            title: "Use Redis port 6380 for session cache".to_owned(),
            body: "Testing alternate Redis instance on port 6380 for session cache.".to_owned(),
            labels: vec!["redis".to_owned()],
            links: vec![base_id.clone()],
            ..Default::default()
        })
        .expect("save conflict");
    assert!(matches!(conflict.outcome, SaveOutcome::Created(_)));
    assert!(
        conflict.potential_conflicts.iter().any(|c| c.id == base_id),
        "expected base decision in potential_conflicts, got {:?}",
        conflict.potential_conflicts
    );
    assert!(conflict.superseded_ids.is_empty());
    // Old note remains active AND has reverse backlink wired bidirectionally!
    let opened_base = brain.open_note(&base_id).expect("open base");
    assert_eq!(opened_base.note.status, NoteStatus::Active);
    let conflict_rel = conflict.outcome.note().rel_path();
    assert!(opened_base.note.links.contains(&conflict_rel));

    // Explicit agent-structured supersedes archives target and reports superseded_ids.
    let replaced = brain
        .save_detailed(SaveNoteInput {
            kind: BrainKind::Decision,
            title: "Switch session cache to Valkey port 6390".to_owned(),
            body: "Final migration to Valkey port 6390 replacing Redis port 6379.".to_owned(),
            labels: vec!["valkey".to_owned(), "sessions".to_owned()],
            supersedes: vec![base_id.clone()],
            ..Default::default()
        })
        .expect("save replacement");
    assert_eq!(replaced.superseded_ids, vec![base_id.clone()]);
    assert_eq!(
        brain
            .open_note(&base_id)
            .expect("open superseded")
            .note
            .status,
        NoteStatus::Superseded
    );
}

#[test]
fn inbox_micro_dream_distills_only_inbox_and_preserves_full_schedule() {
    let store = tempdir().expect("store");
    let mut brain = BrainStore::open(store.path()).expect("open");

    let pinned = brain
        .save(SaveNoteInput {
            kind: BrainKind::Decision,
            title: "Always require Ed25519 signatures on synced files".to_owned(),
            body: "Core security invariant across all synced devices.".to_owned(),
            pinned: true,
            ..Default::default()
        })
        .expect("pinned")
        .note()
        .clone();

    let unrelated = brain
        .save(SaveNoteInput {
            kind: BrainKind::Fact,
            title: "CI runner uses Ubuntu 24.04".to_owned(),
            body: "GitHub Actions release pipeline builds linux-gnu on Ubuntu 24.04.".to_owned(),
            ..Default::default()
        })
        .expect("unrelated")
        .note()
        .clone();

    let mut cfg = vigill::load_dream_config(store.path()).expect("cfg");
    cfg.enabled = true;
    cfg.schedule = DreamSchedule::Daily;
    cfg.mode = DreamMode::Byok;
    cfg.byok_provider = Some(vigill::ByokProvider::OpenAi);
    cfg.byok_api_key = Some("sk-mock".to_owned());
    cfg.model = Some("mock-mini".to_owned());
    // Two saved notes and two captures are worth 14 points, just under the 15 this asks for.
    cfg.inbox_threshold = 5;
    cfg.early_quiet_minutes = 0;
    cfg.early_gap_hours = 0;

    // Seed 2 inbox notes -> below threshold, should NOT trigger micro-dream.
    let mut inbox_ids = Vec::new();
    for i in 0..2 {
        let n = brain
            .save(SaveNoteInput {
                kind: BrainKind::Inbox,
                title: format!("Quick capture {i}: switched to pnpm workspace"),
                body: format!("Observed repo uses pnpm workspace #{i}."),
                ..Default::default()
            })
            .expect("inbox")
            .note()
            .clone();
        inbox_ids.push(n.id);
    }

    let listener = TcpListener::bind("127.0.0.1:0").expect("bind micro mock");
    listener.set_nonblocking(true).expect("nb");
    cfg.byok_base_url = Some(format!("http://{}", listener.local_addr().expect("addr")));
    save_dream_config(store.path(), &cfg).expect("save cfg");

    assert!(
        vigill::maybe_run_inbox_micro_dream(&mut brain)
            .expect("below threshold")
            .is_none()
    );

    // Add 3rd inbox note -> hits threshold, distills ONLY inbox notes!
    let n3 = brain
        .save(SaveNoteInput {
            kind: BrainKind::Inbox,
            title: "Quick capture 2: docker build failed due to missing pkg-config".to_owned(),
            body: "Build failed with error: missing pkg-config in alpine stage.".to_owned(),
            ..Default::default()
        })
        .expect("inbox 3")
        .note()
        .clone();
    inbox_ids.push(n3.id);

    let stop = Arc::new(std::sync::atomic::AtomicBool::new(false));
    let stop_bg = Arc::clone(&stop);
    let srv = thread::spawn(move || {
        while !stop_bg.load(std::sync::atomic::Ordering::Acquire) {
            match listener.accept() {
                Ok((mut stream, _)) => {
                    let _ = stream.set_read_timeout(Some(std::time::Duration::from_secs(2)));
                    let mut raw = Vec::new();
                    let mut buf = [0u8; 4096];
                    loop {
                        match stream.read(&mut buf) {
                            Ok(0) => break,
                            Ok(n) => {
                                raw.extend_from_slice(&buf[..n]);
                                if let Some(pos) = raw.windows(4).position(|w| w == b"\r\n\r\n") {
                                    let hdr = String::from_utf8_lossy(&raw[..pos]);
                                    let cl = hdr
                                        .lines()
                                        .find_map(|l| {
                                            l.to_ascii_lowercase()
                                                .strip_prefix("content-length:")
                                                .and_then(|v| v.trim().parse::<usize>().ok())
                                        })
                                        .unwrap_or(0);
                                    if raw.len() >= pos + 4 + cl {
                                        break;
                                    }
                                }
                            }
                            Err(_) => break,
                        }
                    }
                    let req_str = String::from_utf8_lossy(&raw);
                    let parsed_body: Value = req_str
                        .split_once("\r\n\r\n")
                        .and_then(|(_, b)| serde_json::from_str(b).ok())
                        .unwrap_or_default();
                    let user_msg = parsed_body
                        .pointer("/messages/1/content")
                        .and_then(Value::as_str)
                        .unwrap_or("");
                    let distills: Vec<Value> = user_msg
                        .split_once("Consolidate these active memories:\n\n")
                        .and_then(|(_, j)| serde_json::from_str::<Vec<Value>>(j).ok())
                        .unwrap_or_default()
                        .into_iter()
                        .filter(|c| c.get("kind").and_then(Value::as_str) == Some("inbox"))
                        .filter_map(|c| c.get("id").and_then(Value::as_str).map(str::to_owned))
                        .map(|id| {
                            json!({
                                "source_id": id,
                                "target_kind": "fact",
                                "title": format!("Distilled {id}"),
                                "body": "Grounded distilled summary.",
                                "labels": ["distilled"],
                                "links": []
                            })
                        })
                        .collect();
                    let content = json!({
                        "summary": "micro-distill",
                        "distill": distills
                    })
                    .to_string();
                    let resp_b = json!({
                        "choices": [{ "message": { "content": content } }],
                        "usage": { "total_tokens": 30 }
                    })
                    .to_string();
                    let resp = format!(
                        "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{resp_b}",
                        resp_b.len()
                    );
                    let _ = stream.write_all(resp.as_bytes());
                }
                Err(e) if e.kind() == std::io::ErrorKind::WouldBlock => {
                    thread::sleep(std::time::Duration::from_millis(10));
                }
                Err(_) => break,
            }
        }
    });

    let rep = vigill::maybe_run_inbox_micro_dream(&mut brain)
        .expect("micro run")
        .expect("should execute");
    assert!(rep.skipped_reason.is_none());
    assert_eq!(rep.plan.distill.len(), 3);
    assert_eq!(brain.telemetry_counts().inbox_notes, 0);
    assert_eq!(
        brain.open_note(&pinned.id).expect("pinned").note.status,
        NoteStatus::Active
    );
    assert_eq!(
        brain
            .open_note(&unrelated.id)
            .expect("unrelated")
            .note
            .status,
        NoteStatus::Active
    );

    // Full Dream schedule timestamp must remain untouched!
    let state = vigill::load_dream_state(store.path()).expect("state");
    assert!(state.last_run_at.is_none());
    assert!(state.last_micro_dream_at.is_some());

    // Verify async background helper runs cleanly too.
    for i in 3..7 {
        brain
            .save(SaveNoteInput {
                kind: BrainKind::Inbox,
                title: format!("Async inbox {i}: prefer structured logging"),
                body: format!("Always use tracing structured fields #{i}."),
                ..Default::default()
            })
            .expect("inbox async");
    }
    assert!(vigill::spawn_background_inbox_micro_dream(
        store.path().to_path_buf()
    ));
    let deadline = Instant::now() + Duration::from_secs(5);
    while Instant::now() < deadline {
        if brain.telemetry_counts().inbox_notes == 0 {
            break;
        }
        thread::sleep(Duration::from_millis(25));
    }
    // Wait briefly if SQLite sees updated disk state only via reopen.
    let reopened = BrainStore::open(store.path()).expect("reopen");
    let deadline2 = Instant::now() + Duration::from_secs(5);
    while Instant::now() < deadline2 && reopened.telemetry_counts().inbox_notes > 0 {
        thread::sleep(Duration::from_millis(25));
    }
    assert_eq!(reopened.telemetry_counts().inbox_notes, 0);
    stop.store(true, std::sync::atomic::Ordering::Release);
    let _ = srv.join();
}

#[test]
fn fts_natural_language_question_ignores_stopwords_and_ranks_target() {
    let store = tempdir().expect("store");
    let mut brain = BrainStore::open(store.path()).expect("open");

    let target = brain
        .save(SaveNoteInput {
            kind: BrainKind::Fact,
            title: "Ceramic pottery workshop on Tuesdays".to_owned(),
            body: "Joined the neighborhood ceramic pottery workshop meeting every Tuesday at Elm Studio.".to_owned(),
            labels: vec!["pottery".to_owned(), "workshop".to_owned()],
            ..Default::default()
        })
        .expect("target")
        .note()
        .clone();

    for i in 0..25 {
        brain
            .save(SaveNoteInput {
                kind: BrainKind::Fact,
                title: format!("Generic daily update #{i}"),
                body: format!(
                    "What did you tell me about my general weekend plans #{i}? Nothing special to mention here."
                ),
                ..Default::default()
            })
            .expect("filler");
    }

    let hits = brain
        .find(&FindQuery {
            query:
                "What did I tell you about when the ceramic pottery workshop meets at Elm Studio?"
                    .to_owned(),
            limit: 5,
            ..Default::default()
        })
        .expect("find");
    assert!(!hits.is_empty());
    assert_eq!(hits[0].note.id, target.id);
}

#[test]
fn confidence_bar_abstains_on_unrelated_queries_and_passes_real_matches() {
    let store = tempdir().expect("store");
    let mut brain = BrainStore::open(store.path()).expect("open");

    brain
        .save(SaveNoteInput {
            kind: BrainKind::Decision,
            title: "Use PostgreSQL WAL archiving for point-in-time recovery".to_owned(),
            body: "Configure archive_command to ship WAL segments to object storage every 60s."
                .to_owned(),
            labels: vec!["postgres".to_owned(), "backup".to_owned()],
            ..Default::default()
        })
        .expect("save");

    // Unrelated query -> cleanly abstains under default minimum confidence bar.
    let unrelated = brain
        .find_with_abstention(&FindQuery {
            query: "Where did I buy my ticket to Mars?".to_owned(),
            limit: 5,
            ..Default::default()
        })
        .expect("find unrelated");
    assert!(
        unrelated.abstained,
        "expected abstention on unrelated query, got top_raw_confidence={}",
        unrelated.top_raw_confidence
    );
    assert!(unrelated.hits.is_empty());

    // Genuine query -> passes bar with high raw_confidence.
    let valid = brain
        .find_with_abstention(&FindQuery {
            query: "PostgreSQL WAL archiving recovery".to_owned(),
            limit: 5,
            ..Default::default()
        })
        .expect("find valid");
    assert!(!valid.abstained);
    assert!(valid.top_raw_confidence >= 0.45);
    assert_eq!(valid.hits[0].raw_confidence, valid.top_raw_confidence);
}

#[test]
fn neural_embedder_switch_auto_rebuilds_vectors_without_mixing_spaces() {
    let store = tempdir().expect("store");
    let model_dir = tempdir().expect("model_dir");

    // Build a tiny synthetic Model2Vec checkpoint (dim=8, rows=12).
    let tok = json!({
        "normalizer": { "lowercase": true },
        "model": {
            "type": "WordPiece",
            "unk_token": "[UNK]",
            "vocab": {
                "[UNK]": 0, "postgres": 1, "wal": 2, "backup": 3, "redis": 4, "cache": 5
            }
        }
    });
    fs::write(model_dir.path().join("tokenizer.json"), tok.to_string()).expect("tok");
    let rows = 8usize;
    let dim = 8usize;
    let mut raw = Vec::with_capacity(rows * dim * 4);
    for r in 0..rows {
        for c in 0..dim {
            let v = if r == c { 1.0_f32 } else { 0.0_f32 };
            raw.extend_from_slice(&v.to_le_bytes());
        }
    }
    let header = json!({
        "embeddings": {
            "dtype": "F32",
            "shape": [rows, dim],
            "data_offsets": [0, raw.len()]
        }
    });
    let hbytes = header.to_string().into_bytes();
    let mut st = Vec::new();
    st.extend_from_slice(&(hbytes.len() as u64).to_le_bytes());
    st.extend_from_slice(&hbytes);
    st.extend_from_slice(&raw);
    fs::write(model_dir.path().join("model.safetensors"), st).expect("st");

    let mut brain = BrainStore::open(store.path()).expect("open");
    brain
        .save(SaveNoteInput {
            kind: BrainKind::Fact,
            title: "Postgres WAL backup".to_owned(),
            body: "WAL archiving keeps postgres backup safe.".to_owned(),
            labels: vec!["postgres".to_owned()],
            ..Default::default()
        })
        .expect("save hash");

    // Switch to synthetic neural embedder -> auto-rebuilds vector space cleanly.
    let model = vigill::Model2VecEmbedder::load_from_dir(model_dir.path(), true).expect("load");
    brain
        .set_embedder(vigill::Embedder::Neural(std::sync::Arc::new(model)))
        .expect("switch embedder");
    assert_eq!(brain.embedder().dim(), 8);

    // Follow-up save & recall succeed seamlessly in the new 8-dim vector space.
    brain
        .save(SaveNoteInput {
            kind: BrainKind::Fact,
            title: "Redis cache".to_owned(),
            body: "Redis cache uses TTL.".to_owned(),
            labels: vec!["redis".to_owned()],
            ..Default::default()
        })
        .expect("save neural");

    let res = brain
        .find_with_abstention(&FindQuery {
            query: "postgres backup".to_owned(),
            limit: 5,
            ..Default::default()
        })
        .expect("recall neural");
    assert!(!res.abstained);
    assert!(res.hits[0].note.title.contains("Postgres"));
}

#[test]
fn entity_extraction_and_query_routing_classify_all_routes() {
    let ents = vigill::extract_entities(
        "Stripe webhook verifySignature failed in src/webhooks.rs",
        "On March 2024 Elena deployed port 8443.",
        &["decision".to_owned(), "payments".to_owned()],
    );
    assert!(ents.contains(&"verifysignature".to_owned()));
    assert!(ents.contains(&"src/webhooks.rs".to_owned()));
    assert!(ents.contains(&"elena".to_owned()));
    assert!(ents.contains(&"2024".to_owned()));
    assert!(ents.contains(&"port:8443".to_owned()));
    assert!(ents.contains(&"payments".to_owned()));
    assert!(!ents.contains(&"decision".to_owned()));

    assert_eq!(
        vigill::classify_query_route("Why did auth_login fail with error?"),
        vigill::QueryRoute::Troubleshooting
    );
    assert_eq!(
        vigill::classify_query_route("When did Elena deploy port 8443?"),
        vigill::QueryRoute::Temporal
    );
    assert_eq!(
        vigill::classify_query_route("What editor theme does the user prefer?"),
        vigill::QueryRoute::Preference
    );
    assert_eq!(
        vigill::classify_query_route("What do Elena and Marco both work on?"),
        vigill::QueryRoute::MultiHop
    );
    assert_eq!(
        vigill::classify_query_route("Architecture overview"),
        vigill::QueryRoute::General
    );
}

#[test]
fn graph_modified_embeddings_surface_linked_neighbor_with_zero_keyword_overlap() {
    let store = tempdir().expect("store");
    let mut brain = BrainStore::open(store.path()).expect("open");

    let n1 = brain
        .save(SaveNoteInput {
            kind: BrainKind::Decision,
            title: "Project Phoenix uses Aurora serverless".to_owned(),
            body: "Primary data plane runs on Aurora serverless in eu-west-1.".to_owned(),
            labels: vec!["phoenix".to_owned()],
            ..Default::default()
        })
        .expect("n1")
        .note()
        .clone();

    let n2 = brain
        .save(SaveNoteInput {
            kind: BrainKind::Fact,
            title: "Failover cutover window is 90 seconds".to_owned(),
            body: "Regional DNS shift completes inside 90 seconds during maintenance.".to_owned(),
            links: vec![n1.id.clone()],
            ..Default::default()
        })
        .expect("n2")
        .note()
        .clone();

    brain.rebuild_index().expect("rebuild with graph vectors");

    // Multi-hop query names Phoenix and Aurora AND asks about failover window —
    // n2 has zero overlap with "Phoenix" / "Aurora" yet surfaces via graph_vector + 1-hop!
    let res = brain
        .find_with_abstention(&FindQuery {
            query: "What connects Project Phoenix and Aurora failover?".to_owned(),
            min_confidence: Some(0.0),
            limit: 5,
            ..Default::default()
        })
        .expect("multihop find");
    assert_eq!(res.query_route, "multi-hop");
    assert!(
        res.hits.iter().any(|h| h.note.id == n2.id),
        "expected linked neighbor {} in hits {:?}",
        n2.id,
        res.hits
            .iter()
            .map(|h| (&h.note.id, &h.match_reasons))
            .collect::<Vec<_>>()
    );
}

#[test]
fn implicit_lookup_feedback_and_active_context_alerts_work() {
    let store = tempdir().expect("store");
    let mut brain = BrainStore::open(store.path()).expect("open");

    let rule = brain
        .save(SaveNoteInput {
            kind: BrainKind::Decision,
            title: "Never bypass Ed25519 verification in sync.rs".to_owned(),
            body: "All synced envelopes in src/sync.rs must verify Ed25519 signatures.".to_owned(),
            pinned: true,
            ..Default::default()
        })
        .expect("rule")
        .note()
        .clone();

    let other = brain
        .save(SaveNoteInput {
            kind: BrainKind::Fact,
            title: "UI uses Tailwind v4 tokens".to_owned(),
            body: "Frontend styling uses Tailwind v4 custom CSS properties.".to_owned(),
            ..Default::default()
        })
        .expect("other")
        .note()
        .clone();

    brain
        .record_lookup_feedback(
            "signature verify sync",
            &rule.id,
            std::slice::from_ref(&other.id),
        )
        .expect("record feedback");
    let pending = brain.pending_lookup_feedback(10).expect("pending");
    assert_eq!(pending.len(), 1);
    assert!(pending[0].1.contains("Ed25519"));
    brain.clear_lookup_feedback().expect("clear");
    assert!(brain.pending_lookup_feedback(10).expect("empty").is_empty());

    let alerts = brain
        .check_active_context(&["Ed25519".to_owned()], &["src/sync.rs".to_owned()])
        .expect("alerts");
    assert!(!alerts.is_empty());
    assert_eq!(alerts[0].note.id, rule.id);
}

#[test]
fn starter_memory_cap_enforces_limit_keeps_reads_and_corroboration_open_and_pro_unlocks() {
    let dir = tempfile::tempdir().expect("tempdir");
    let mut brain = BrainStore::open(dir.path()).expect("open starter brain");
    assert_eq!(
        brain.memory_cap(),
        Some(vigill::STARTER_MAX_ACTIVE_MEMORIES)
    );
    assert!(!vigill::plan_allows_cloud_sync("free"));
    assert!(vigill::plan_allows_cloud_sync("pro"));
    assert!(vigill::plan_allows_cloud_sync("plus"));

    // Use a small explicit cap (3) so the test stays fast and deterministic.
    brain.set_memory_cap(Some(3));
    for i in 0..3 {
        brain
            .save(SaveNoteInput {
                kind: BrainKind::Fact,
                title: format!("Distinct architecture invariant number {i}"),
                body: format!("Verified detail {i} for local invariant check."),
                labels: vec![format!("inv-{i}")],
                ..Default::default()
            })
            .expect("save under cap");
    }

    // Corroborating an existing note still works at cap (3/3).
    let corr = brain
        .save(SaveNoteInput {
            kind: BrainKind::Fact,
            title: "Distinct architecture invariant number 0".to_owned(),
            body: "Additional evidence corroborating invariant 0.".to_owned(),
            labels: vec!["inv-0".to_owned()],
            ..Default::default()
        })
        .expect("corroboration allowed at cap");
    assert!(matches!(corr, SaveOutcome::Corroborated(_)));

    // What Vigill records by itself neither uses the allowance nor is stopped by it.
    for (kind, label) in [
        (BrainKind::Episodic, "episode"),
        (BrainKind::Inbox, "tap"),
        (BrainKind::DeadEnd, "tap"),
    ] {
        brain
            .save(SaveNoteInput {
                kind,
                title: format!("Recorded automatically as {kind:?}"),
                body: format!("Something seen while watching a session, {kind:?}."),
                labels: vec![label.to_owned()],
                ..Default::default()
            })
            .expect("automatic capture at cap");
    }
    assert_eq!(brain.active_durable_memory_count().expect("count"), 3);

    // Reading/searching remains 100% unlocked at cap.
    let hits = brain
        .find(&FindQuery {
            query: "invariant".to_owned(),
            limit: 5,
            ..Default::default()
        })
        .expect("search at cap");
    assert!(!hits.is_empty());

    // New durable note #4 hits QuotaExceeded paywall.
    let err = brain
        .save(SaveNoteInput {
            kind: BrainKind::Decision,
            title: "Completely novel database sharding policy".to_owned(),
            body: "Should be blocked by Starter active memory cap.".to_owned(),
            labels: vec!["sharding".to_owned()],
            ..Default::default()
        })
        .expect_err("new durable note beyond cap must fail");
    assert!(
        matches!(
            err,
            vigill::VigillError::QuotaExceeded {
                used: 3,
                limit: 3,
                ..
            }
        ),
        "expected QuotaExceeded(3/3), got {err:?}"
    );

    // Pro session unlocks unlimited saves automatically on reopen.
    brain.set_memory_cap(None);
    brain
        .save(SaveNoteInput {
            kind: BrainKind::Decision,
            title: "Completely novel database sharding policy".to_owned(),
            body: "Allowed after upgrade to Pro.".to_owned(),
            labels: vec!["sharding".to_owned()],
            ..Default::default()
        })
        .expect("pro unlimited save");
    assert_eq!(brain.active_durable_memory_count().expect("count"), 4);

    // Verify cloud_auth.json plan resolution on fresh open.
    let pro_dir = tempfile::tempdir().expect("pro dir");
    let pro_session = vigill::CloudAuthSession {
        server_url: "https://vigill.dev".to_owned(),
        uid: "u1".to_owned(),
        email: "a@b.dev".to_owned(),
        device_id: "d1".to_owned(),
        id_token: "t".to_owned(),
        refresh_token: "r".to_owned(),
        api_key: "vigill-edge".to_owned(),
        key_fingerprint: "fp1".to_owned(),
        last_pull_seq: 0,
        pushed_event_keys: std::collections::BTreeSet::new(),
        vault_id: String::new(),
        vault_name: String::new(),
        plan: "pro".to_owned(),
        max_vaults: 0,
        pqc_algorithm: String::new(),
        pqc_fingerprint: String::new(),
        vault_peers: Vec::new(),
    };
    vigill::save_cloud_session(pro_dir.path(), &pro_session).expect("save pro session");
    let pro_brain = BrainStore::open(pro_dir.path()).expect("open pro brain");
    assert_eq!(pro_brain.memory_cap(), None);
}
