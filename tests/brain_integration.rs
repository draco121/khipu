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
    AccountDataKey, AdkResolution, BrainKind, BrainStore, DreamMode, DreamOptions, DreamSchedule,
    EnsureAdkRequest, FindQuery, MAX_INDEX_YAML_BYTES, NoteOrigin, NoteStatus, SaveNoteInput,
    SaveOutcome, WatchOptions, cloud_pull_brain, cloud_push_brain, ensure_local_adk,
    login_with_password_single, parse_brain_note, run_brain_dream, run_watch, save_dream_config,
    serialize_brain_note,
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
        },
    )
    .expect("watch cycle");
    let opened = brain
        .open_note("obsidian-manual")
        .expect("find obsidian note");
    assert!(opened.note.body.contains("Edited directly in Obsidian"));
}

#[test]
fn periodic_dream_respects_pinned_notes_inbox_threshold_and_cloud_lease() {
    let store = tempdir().expect("store");
    let mut brain = BrainStore::open(store.path()).expect("open");

    // Seed one pinned note + enough inbox notes to trigger threshold Dream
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

    // Configure threshold = 2 and schedule = daily with a recent last_run_at (3h ago) so
    // schedule is NOT due yet, only inbox_threshold triggers Dream -> cloud lease must block it!
    let mut cfg = vigill::load_dream_config(store.path()).expect("load cfg");
    cfg.enabled = true;
    cfg.mode = DreamMode::Local;
    cfg.schedule = DreamSchedule::Daily;
    cfg.inbox_threshold = 2;
    save_dream_config(store.path(), &cfg).expect("save cfg");
    let mut st = vigill::load_dream_state(store.path()).expect("load state");
    st.last_run_at = Some(Utc::now() - ChronoDuration::hours(3));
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

    // Clear auth and run Dream directly -> executes & preserves pinned note!
    let _ = fs::remove_file(store.path().join("cloud_auth.json"));
    let rep = run_brain_dream(
        &mut brain,
        &DreamOptions {
            mode: Some(DreamMode::Local),
            force: true,
            ..Default::default()
        },
    )
    .expect("run dream");
    assert!(rep.skipped_reason.is_none());
    assert_eq!(
        brain
            .open_note(&pinned.id)
            .expect("pinned still active")
            .note
            .status,
        NoteStatus::Active
    );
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

            let resp_val = if req_line.starts_with("POST /api/v1/auth/cli-login ") {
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
                    "email": body["email"],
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
    // Simulate deterministic machine hash per device using distinct store dirs via direct API:
    let (mut sess_a, resp_a) = login_with_password_single(
        &brain_a,
        &server_url,
        "solo@vigill.dev",
        "StrongPass!1",
        "Laptop A",
        "linux-x86_64",
    )
    .expect("login a");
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

    // Re-logging in from the same physical machine (same machine_id_hash) deduplicates to dev_1!
    let (relogin_sess, _) = login_with_password_single(
        &brain_a,
        &server_url,
        "solo@vigill.dev",
        "StrongPass!1",
        "Laptop A Reinstalled",
        "linux-x86_64",
    )
    .expect("relogin a");
    assert_eq!(relogin_sess.device_id, sess_a.device_id);
}
