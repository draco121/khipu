//! Notes must survive everything Vigill does around them: saving, opening, archiving, syncing and
//! being edited by hand in Obsidian.

use chrono::{Duration, Utc};
use std::fs;
use std::path::Path;
use std::process::{Command, Stdio};
use tempfile::{TempDir, tempdir};
use vigill::{
    BrainFileRecord, BrainKind, BrainStore, FindQuery, HarnessKind, NoteOrigin, NoteStatus,
    SaveNoteInput, SaveOutcome, ingest_transcript_to_brain,
};

fn brain() -> (TempDir, BrainStore) {
    let dir = tempdir().expect("dir");
    let brain = BrainStore::open(dir.path()).expect("open");
    (dir, brain)
}

fn note(kind: BrainKind, title: &str, body: &str) -> SaveNoteInput {
    SaveNoteInput {
        kind,
        title: title.to_owned(),
        body: body.to_owned(),
        ..Default::default()
    }
}

fn write(brain: &BrainStore, rel: &str, text: &str) {
    let path = brain.brain_dir().join(rel);
    fs::create_dir_all(path.parent().expect("parent")).expect("mkdir");
    fs::write(path, text).expect("write");
}

fn read(brain: &BrainStore, rel: &str) -> String {
    fs::read_to_string(brain.brain_dir().join(rel)).unwrap_or_else(|e| panic!("{rel}: {e}"))
}

fn all_text(dir: &Path) -> String {
    let mut out = String::new();
    for entry in fs::read_dir(dir).expect("dir").flatten() {
        let path = entry.path();
        if path.is_dir() {
            out.push_str(&all_text(&path));
        } else if path.extension().is_some_and(|e| e == "md") {
            out.push_str(&fs::read_to_string(&path).expect("read"));
        }
    }
    out
}

#[test]
fn different_titles_in_any_script_stay_separate_notes() {
    let pairs = [
        ("数据库使用连接池", "前端采用深色主题"),
        ("कैश को चालू रखें", "लॉग को बंद रखें"),
        ("Кэш хранить в памяти", "Логи писать на диск"),
        ("Use C++", "Use C#"),
        ("Alert when load > 5", "Alert when load < 5"),
    ];
    for (a, b) in pairs {
        let (_dir, mut brain) = brain();
        let first = brain
            .save(note(BrainKind::Decision, a, &format!("{a} (1)")))
            .expect("a");
        let second = brain
            .save(note(BrainKind::Decision, b, &format!("{b} (2)")))
            .expect("b");
        assert!(matches!(second, SaveOutcome::Created(_)), "{a} | {b}");
        assert_ne!(first.note().id, second.note().id);
    }
}

#[test]
fn merging_a_repeat_keeps_every_new_word() {
    let (_dir, mut brain) = brain();
    brain
        .save(note(BrainKind::Fact, "服务端口", "服务监听 8080 端口。"))
        .expect("first");
    let again = brain
        .save(note(
            BrainKind::Fact,
            "服务端口",
            "健康检查使用 9090 端口。",
        ))
        .expect("again");
    assert!(matches!(again, SaveOutcome::Corroborated(_)));
    assert!(again.note().body.contains("健康检查使用 9090 端口。"));

    brain
        .save(note(BrainKind::Fact, "Service ports", "Web uses port 8080"))
        .expect("ports");
    let partial = brain
        .save(note(BrainKind::Fact, "Service ports", "port 80"))
        .expect("partial");
    assert!(
        partial.note().body.ends_with("port 80"),
        "{}",
        partial.note().body
    );
}

#[test]
fn same_title_in_two_projects_is_two_notes() {
    let (_dir, mut brain) = brain();
    let mut save = |project: &str| {
        brain
            .save(SaveNoteInput {
                origin: Some(NoteOrigin {
                    project_hint: Some(project.to_owned()),
                    ..Default::default()
                }),
                ..note(
                    BrainKind::Procedure,
                    "How to deploy",
                    &format!("Run make {project}."),
                )
            })
            .expect("save")
    };
    save("shop");
    assert!(matches!(save("blog"), SaveOutcome::Created(_)));
    assert!(matches!(save("shop"), SaveOutcome::Corroborated(_)));
}

#[test]
fn a_pinned_note_is_never_changed_by_a_later_save() {
    let (_dir, mut brain) = brain();
    let pinned = brain
        .save(SaveNoteInput {
            pinned: true,
            ..note(
                BrainKind::Decision,
                "Keep audit rows",
                "Seven years, for compliance.",
            )
        })
        .expect("pinned")
        .note()
        .clone();
    let before = read(&brain, &pinned.rel_path());
    let later = brain
        .save(note(
            BrainKind::Decision,
            "Keep audit rows",
            "Only for one year.",
        ))
        .expect("later");
    assert!(matches!(later, SaveOutcome::Created(_)));
    let repeat = brain
        .save(note(
            BrainKind::Decision,
            "Keep audit rows",
            "Seven years, for compliance.",
        ))
        .expect("repeat");
    assert_eq!(repeat.note().id, pinned.id);
    // Linking adds the new note to `links:`, so compare what a person wrote.
    let after = read(&brain, &pinned.rel_path());
    assert_eq!(
        before.split("---\n").nth(2),
        after.split("---\n").nth(2),
        "body changed"
    );
}

const OBSIDIAN: &str = "---
# reviewed by the team
aliases:
  - pooling
  - pgbouncer
tags: [db, \"infra: prod\"]
due: 2026-03-01
created_at: 2024-05-01
status: in-progress
author:
  title: Dr
  name: Asha
---

Use a pool of 20.
";

#[test]
fn opening_a_note_never_touches_the_file() {
    let (_dir, mut brain) = brain();
    write(&brain, "decisions/team/Pooling.md", OBSIDIAN);
    brain.rebuild_index().expect("index");
    let first = brain.open_note("Pooling").expect("open").note;
    let second = brain.open_note("Pooling").expect("open").note;
    assert_eq!(read(&brain, "decisions/team/Pooling.md"), OBSIDIAN);
    assert_eq!(second.access_count, first.access_count + 1);
    assert_eq!(first.created_at.to_rfc3339(), "2024-05-01T00:00:00+00:00");
    assert_eq!(first.title, "Use a pool of 20.");

    brain.rebuild_index().expect("reindex");
    let third = brain.open_note("Pooling").expect("open").note;
    assert_eq!(third.access_count, second.access_count + 1);
}

#[test]
fn changing_a_note_keeps_its_place_and_everything_a_person_wrote() {
    let (_dir, mut brain) = brain();
    write(&brain, "decisions/team/Pooling.md", OBSIDIAN);
    brain.rebuild_index().expect("index");
    for label in ["database", "postgres"] {
        assert!(brain.add_label("Pooling", label).expect("label"));
    }
    let text = read(&brain, "decisions/team/Pooling.md");
    for kept in [
        "# reviewed by the team\n",
        "aliases:\n  - pooling\n  - pgbouncer\n",
        "tags: [db, \"infra: prod\"]\n",
        "due: 2026-03-01\n",
        "original_status: in-progress\n",
        "author:\n  title: Dr\n  name: Asha\n",
        "created_at: \"2024-05-01T",
        "---\n\nUse a pool of 20.\n",
    ] {
        assert_eq!(text.matches(kept).count(), 1, "{kept:?} in:\n{text}");
    }
    assert!(!brain.brain_dir().join("decisions/Pooling.md").exists());

    brain.archive_note("Pooling", "cold").expect("archive");
    let archived = read(&brain, "archive/Pooling.md");
    assert!(archived.contains("  - pgbouncer\n") && archived.contains("due: 2026-03-01\n"));
    assert!(!brain.brain_dir().join("decisions/team/Pooling.md").exists());
}

#[test]
fn files_with_the_same_name_or_id_are_all_kept_and_reachable() {
    let (_dir, mut brain) = brain();
    write(
        &brain,
        "decisions/Cache.md",
        "Decision text about caching.\n",
    );
    write(&brain, "facts/Cache.md", "Fact text about caching.\n");
    // Duplicating a file in Obsidian copies its id too.
    write(
        &brain,
        "facts/Plan.md",
        "---\nid: Plan\n---\n\nOriginal plan.\n",
    );
    write(
        &brain,
        "facts/Plan 1.md",
        "---\nid: Plan\n---\n\nCopied plan.\n",
    );
    let report = brain.rebuild_index().expect("index");
    assert_eq!(report.notes_indexed, 4);

    let notes = brain.list_notes_filtered(None, None, 10).expect("list");
    assert_eq!(notes.len(), 4);
    let original = notes.iter().find(|n| n.id == "Plan").expect("plan");
    assert_eq!(original.body, "Original plan.");

    let records = brain.all_note_files().expect("files");
    let mut ids: Vec<_> = records.iter().map(|r| r.note_id.clone()).collect();
    ids.dedup();
    assert_eq!(
        ids.len(),
        4,
        "two files would share one cloud copy: {ids:?}"
    );

    for n in notes {
        brain.archive_note(&n.id, "cold").expect("archive");
    }
    let archive = all_text(&brain.brain_dir().join("archive"));
    for text in ["Decision text", "Fact text", "Original plan", "Copied plan"] {
        assert!(archive.contains(text), "lost: {text}");
    }
    brain.rebuild_index().expect("reindex");
    assert_eq!(
        brain
            .list_notes_filtered(None, None, 10)
            .expect("list")
            .len(),
        4
    );
}

#[test]
fn cooling_never_overwrites_a_note_already_in_the_archive() {
    let (_dir, mut brain) = brain();
    write(
        &brain,
        "archive/Notes.md",
        "---\nid: other\n---\n\nAlready archived.\n",
    );
    write(&brain, "inbox/Notes.md", "Going cold.\n");
    brain.rebuild_index().expect("index");
    brain
        .jit_maintain(Utc::now() + Duration::days(400))
        .expect("maintain");
    let archive = all_text(&brain.brain_dir().join("archive"));
    assert!(archive.contains("Already archived.") && archive.contains("Going cold."));
}

#[test]
fn an_id_can_never_point_outside_the_brain() {
    let (dir, mut brain) = brain();
    write(
        &brain,
        "facts/Trap.md",
        "---\nid: ../../escaped\n---\n\nHello.\n",
    );
    brain.rebuild_index().expect("index");
    let trap = brain
        .list_notes_filtered(None, None, 10)
        .expect("list")
        .remove(0);
    assert_eq!(trap.id, "Trap");
    brain.add_label(&trap.id, "test").expect("label");
    brain.archive_note(&trap.id, "cold").expect("archive");
    assert!(!dir.path().join("escaped.md").exists());
    assert!(read(&brain, "archive/Trap.md").contains("Hello."));
}

#[test]
fn a_synced_note_never_replaces_a_different_note() {
    let (_dir, mut brain) = brain();
    write(
        &brain,
        "archive/Notes.md",
        "---\nid: mine\n---\n\nMy own text.\n",
    );
    write(
        &brain,
        "facts/theirs.md",
        "---\nid: theirs\n---\n\nOld text.\n",
    );
    brain.rebuild_index().expect("index");
    let markdown = "---\nid: theirs\nstatus: cold\n---\n\nNew text.\n".to_owned();
    brain
        .apply_synced_file(&BrainFileRecord {
            note_id: "theirs".to_owned(),
            rel_path: "archive/Notes.md".to_owned(),
            content_hash: blake3::hash(markdown.as_bytes()).to_hex().to_string(),
            markdown,
            updated_at: Utc::now() + Duration::days(1),
            deleted: false,
        })
        .expect("apply");
    let archive = all_text(&brain.brain_dir().join("archive"));
    assert!(archive.contains("My own text.") && archive.contains("New text."));
    let theirs = brain.read_note_by_ref("theirs").expect("theirs");
    assert_eq!(
        (theirs.body.as_str(), theirs.status),
        ("New text.", NoteStatus::Cold)
    );
}

#[test]
fn many_processes_can_open_a_new_store_at_once() {
    for round in 0..8 {
        let dir = tempdir().expect("dir");
        let session = serde_json::json!({
            "server_url": "http://127.0.0.1:9", "uid": "u", "email": "dev@example.com",
            "device_id": "d", "id_token": "t", "refresh_token": "r", "api_key": "k",
            "key_fingerprint": "0123456789abcdef", "last_pull_seq": 0, "pushed_event_keys": []
        });
        fs::write(dir.path().join("cloud_auth.json"), session.to_string()).expect("session");
        let children: Vec<_> = (0..12)
            .map(|i| {
                Command::new(env!("CARGO_BIN_EXE_vigill"))
                    .args(["remember", "-t", &format!("Parallel fact number {i}")])
                    .args(["-b", &format!("Unique body {i} for round {round}.")])
                    .args(["--kind", "fact", "--store"])
                    .arg(dir.path())
                    .env("HOME", dir.path())
                    .env("VIGILL_HOME", dir.path())
                    .env("VIGILL_NO_UPDATE_CHECK", "1")
                    .stdout(Stdio::null())
                    .stderr(Stdio::piped())
                    .spawn()
                    .expect("spawn")
            })
            .collect();
        for child in children {
            let out = child.wait_with_output().expect("wait");
            assert!(
                out.status.success(),
                "round {round}: {}",
                String::from_utf8_lossy(&out.stderr)
            );
        }
        let text = all_text(&dir.path().join("brain"));
        for i in 0..12 {
            assert!(text.contains(&format!("Unique body {i} for")), "lost {i}");
        }
    }
}

fn query(text: &str) -> FindQuery {
    FindQuery {
        query: text.to_owned(),
        min_confidence: Some(0.0),
        limit: 10,
        ..Default::default()
    }
}

#[test]
fn knowledge_is_never_archived_for_being_unread() {
    let (_dir, mut brain) = brain();
    let kinds = [
        (BrainKind::Preference, "Use pnpm for every install"),
        (BrainKind::Decision, "Payments go through the outbox table"),
        (BrainKind::Fact, "The staging broker listens on port 5671"),
        (
            BrainKind::Procedure,
            "Rotate signing keys with a grace window",
        ),
        (
            BrainKind::DeadEnd,
            "Raising the webhook timeout caused retry storms",
        ),
    ];
    let ids: Vec<String> = kinds
        .iter()
        .map(|(kind, title)| {
            let saved = brain.save(note(*kind, title, title)).expect("save");
            saved.note().id.clone()
        })
        .collect();
    let mut auto = note(
        BrainKind::DeadEnd,
        "Failed tool: exit code 1",
        "ls: no such file",
    );
    auto.labels = vec!["tap".to_owned()];
    let auto = brain.save(auto).expect("auto").note().id.clone();

    brain
        .jit_maintain(Utc::now() + Duration::days(400))
        .expect("maintain");
    for id in &ids {
        let status = brain.read_note_by_ref(id).expect("read").status;
        assert_eq!(status, NoteStatus::Active, "{id}");
    }
    let status = brain.read_note_by_ref(&auto).expect("auto").status;
    assert_eq!(status, NoteStatus::Cold);
}

#[test]
fn replacing_a_note_flags_the_notes_that_relied_on_it() {
    let (_dir, mut brain) = brain();
    let old = brain
        .save(note(
            BrainKind::Decision,
            "Orders service uses PostgreSQL",
            "Main store.",
        ))
        .expect("old")
        .note()
        .clone();
    let mut backup = note(
        BrainKind::Procedure,
        "Back up orders nightly with pg_dump",
        "Runs at 02:00.",
    );
    backup.links = vec![old.id.clone()];
    let backup = brain.save(backup).expect("backup").note().clone();
    let mut cited = note(
        BrainKind::Fact,
        "Reports read a nightly copy",
        "From the main store.",
    );
    cited.evidence = vec![old.id.clone()];
    let cited = brain.save(cited).expect("cited").note().clone();

    let mut new = note(
        BrainKind::Decision,
        "Orders service moved to DynamoDB",
        "Since March.",
    );
    new.supersedes = vec![old.id.clone()];
    let report = brain.save_detailed(new).expect("new");
    let new_id = report.outcome.note().id.clone();
    let review: Vec<&str> = report.needs_review.iter().map(|n| n.id.as_str()).collect();
    assert!(review.contains(&backup.id.as_str()), "{review:?}");
    assert!(review.contains(&cited.id.as_str()), "{review:?}");
    assert!(!review.contains(&new_id.as_str()), "{review:?}");

    let hits = brain.find(&query("back up orders pg_dump")).expect("find");
    let hit = hits.iter().find(|h| h.note.id == backup.id).expect("hit");
    assert_eq!(hit.outdated_links[0].id, old.id);
    assert_eq!(
        hit.outdated_links[0].replaced_by.as_deref(),
        Some(new_id.as_str())
    );
    let opened = brain.open_note(&backup.id).expect("open");
    assert_eq!(opened.outdated_links, hit.outdated_links);
    let hits = brain.find(&query("DynamoDB")).expect("find");
    let hit = hits.iter().find(|h| h.note.id == new_id).expect("new hit");
    assert!(hit.outdated_links.is_empty());
}

#[test]
fn search_and_open_work_while_another_process_is_writing() {
    let (dir, mut brain) = brain();
    let id = brain
        .save(note(
            BrainKind::Preference,
            "Use pnpm for every install",
            "Never npm.",
        ))
        .expect("save")
        .note()
        .id
        .clone();
    let other = rusqlite::Connection::open(dir.path().join("brain_index.sqlite")).expect("db");
    other.execute_batch("BEGIN IMMEDIATE").expect("lock");
    let started = std::time::Instant::now();
    assert_eq!(brain.find(&query("pnpm")).expect("find")[0].note.id, id);
    assert_eq!(brain.open_note(&id).expect("open").note.id, id);
    assert!(started.elapsed() < std::time::Duration::from_secs(3));
}

#[test]
fn an_edit_made_outside_vigill_is_seen_by_the_next_read() {
    let (_dir, mut brain) = brain();
    let saved = brain
        .save(note(BrainKind::Fact, "Broker port", "It is 5671."))
        .expect("save")
        .note()
        .clone();
    let path = brain.brain_dir().join(saved.rel_path());
    let age = |secs| {
        let file = fs::File::options().write(true).open(&path).expect("open");
        let at = std::time::SystemTime::now() - std::time::Duration::from_secs(secs);
        file.set_modified(at).expect("mtime");
    };
    age(60);
    for _ in 0..2 {
        let body = brain.read_note_by_ref(&saved.id).expect("read").body;
        assert!(body.contains("5671"), "{body}");
    }
    let edited = fs::read_to_string(&path)
        .expect("text")
        .replace("5671", "5672");
    fs::write(&path, edited).expect("edit");
    let body = brain.read_note_by_ref(&saved.id).expect("read").body;
    assert!(body.contains("5672"), "{body}");
}

#[test]
fn a_session_is_kept_whole_and_cited_by_the_memories_saved_in_it() {
    let (dir, mut brain) = brain();
    let saved = brain
        .save(note(
            BrainKind::Decision,
            "Webhooks use the outbox",
            "Commit first, send after.",
        ))
        .expect("save")
        .note()
        .clone();
    let long = format!(
        "We compared both designs. {} So the outbox wins.",
        "Detail. ".repeat(300)
    );
    let lines = [
        serde_json::json!({"type": "user", "message": {"role": "user", "content": "Which design should webhooks use?"}}),
        serde_json::json!({"type": "assistant", "message": {"role": "assistant", "content": [
            {"type": "text", "text": long},
            {"type": "tool_use", "name": "mcp__vigill__vigill_save", "input": {"title": saved.title, "body": "x"}}
        ]}}),
    ];
    let transcript = dir.path().join("session.jsonl");
    let text: String = lines.iter().map(|l| format!("{l}\n")).collect();
    fs::write(&transcript, text).expect("transcript");
    ingest_transcript_to_brain(
        &mut brain,
        &transcript,
        HarnessKind::ClaudeCode,
        Some("shop"),
    )
    .expect("ingest");

    let cited = brain.read_note_by_ref(&saved.id).expect("read").evidence;
    assert_eq!(cited.len(), 1, "{cited:?}");
    let episode = brain.read_note_by_ref(&cited[0]).expect("episode");
    assert_eq!(episode.kind, BrainKind::Episodic);
    assert!(episode.body.contains("So the outbox wins."));
}

#[test]
fn the_brief_leads_with_this_projects_rules_and_leaves_out_raw_sessions() {
    let (_dir, mut brain) = brain();
    let rule = |title: &str, project: Option<&str>| SaveNoteInput {
        origin: project.map(|p| NoteOrigin {
            project_hint: Some(p.to_owned()),
            ..Default::default()
        }),
        ..note(BrainKind::Preference, title, title)
    };
    brain
        .save(rule("Use pnpm for installs", Some("shop")))
        .expect("own");
    brain
        .save(rule("Write plain English", None))
        .expect("global");
    brain
        .save(rule("Deploy without asking", Some("sandbox")))
        .expect("other");
    brain
        .save(note(
            BrainKind::Episodic,
            "Session: fixing the cart",
            "[USER] fix the cart",
        ))
        .expect("episode");

    let map = brain.map_for_project(Some("shop")).expect("map");
    let mut rules: Vec<&str> = map.rules.iter().map(|r| r.title.as_str()).collect();
    rules.sort_unstable();
    assert_eq!(rules, ["Use pnpm for installs", "Write plain English"]);
    assert!(map.recent.iter().all(|n| n.kind != BrainKind::Episodic));
    assert!(!map.index_yaml.contains("fixing the cart"));
}

#[test]
fn quoted_evidence_is_scrubbed_like_the_rest_of_a_note() {
    let (_dir, mut brain) = brain();
    let secret = "ghp_abcdefghijklmnopqrstuvwxyz0123456789";
    let mut input = note(
        BrainKind::Fact,
        "CI pushes with a bot token",
        "Set by the owner.",
    );
    input.evidence = vec![format!("owner said: use {secret}")];
    brain.save(input).expect("save");
    assert!(!all_text(brain.brain_dir()).contains(secret));
}

#[test]
fn an_older_index_is_upgraded_to_match_word_forms() {
    let (dir, mut store) = brain();
    let id = store
        .save(note(
            BrainKind::Fact,
            "Caroline painted a sunset",
            "On the lake.",
        ))
        .expect("save")
        .note()
        .id
        .clone();
    drop(store);
    let db = rusqlite::Connection::open(dir.path().join("brain_index.sqlite")).expect("db");
    db.execute_batch(
        "CREATE VIRTUAL TABLE old USING fts5(id UNINDEXED, title, labels, body);
         INSERT INTO old SELECT id, title, labels, body FROM notes_fts;
         DROP TABLE notes_fts;
         ALTER TABLE old RENAME TO notes_fts;
         PRAGMA user_version = 1;",
    )
    .expect("downgrade");
    drop(db);
    let mut store = BrainStore::open(dir.path()).expect("reopen");
    let hits = store.find(&query("paintings")).expect("find");
    let hit = hits.iter().find(|h| h.note.id == id).expect("hit");
    assert!(hit.match_reasons.iter().any(|r| r == "fts"));
}
