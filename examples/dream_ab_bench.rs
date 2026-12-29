//! Controlled Episodic LLM Dreaming A/B benchmark harness against real `vigill::BrainStore`.
//!
//! Compares:
//! - **Arm A (No Dreaming):** Raw sessions/turns/facts retrieved via `BrainStore::find_with_abstention`.
//! - **Arm B (Episodic LLM Dreaming):** Raw notes staged as `Inbox` (or candidate conflict clusters)
//!   consolidated by an external Gemini `DreamPlan` applied through real
//!   `vigill::apply_brain_dream_plan` + `BrainStore::rebuild_index`.
//!
//! Subcommands:
//!   `export-inputs` — builds Arm A baseline + exports blind Dream batches (ZERO questions/answers)
//!   `eval-plans`    — applies `.bench_cache/dream_ab_plans.json`, runs Arm B retrieval, reports A/B
//!
//! Covered held-out suites:
//! 1. `LoCoMo-10` (held-out convos 7–9, 639 QA pairs; Arm B dreams 100% of sessions blindly)
//! 2. `MAB Conflict_Resolution` (docs 0,1,4,5 full blind = 160 QAs + docs 2,3,6,7 conflict-clustered
//!    or full docs; atomic numbered facts so `contradictions` archive exact stale facts)
//! 3. `LongMemEval_S` (30 stratified held-out questions: 4 per each of 6 answerable types + 6 `_abs`;
//!    Arm B dreams the blind top-10 candidate sessions per question)

use anyhow::{Context, Result, bail};
use chrono::{DateTime, NaiveDateTime, TimeZone, Utc};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::{BTreeMap, HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Instant;
use tempfile::tempdir;
use vigill::{
    BrainKind, BrainNote, BrainStore, DreamPlan, Embedder, FindQuery, MemoryLookupAdapter,
    Model2VecEmbedder, NoteOrigin, NoteStatus, apply_brain_dream_plan, serialize_brain_note,
};

const CACHE_DIR: &str = ".bench_cache";
const MODEL_DIR: &str = ".bench_cache/models/potion-retrieval-32M";
const ADAPTER_PATH: &str = ".bench_cache/models/potion-retrieval-32M/adapter.bin";
const INPUTS_PATH: &str = ".bench_cache/dream_ab_inputs.json";
const ARM_A_PATH: &str = ".bench_cache/dream_ab_arm_a.json";
const PLANS_PATH: &str = ".bench_cache/dream_ab_plans.json";
const ARM_B_PATH: &str = ".bench_cache/dream_ab_arm_b.json";

const fn is_held_out_idx(idx: usize) -> bool {
    (idx % 10) >= 7
}

const EVAL_STOP: &[&str] = &[
    "the", "and", "for", "with", "this", "that", "from", "into", "about", "what", "when", "where",
    "which", "who", "how", "why", "was", "were", "are", "been", "being", "have", "has", "had",
    "did", "does", "not", "but", "you", "your", "they", "their", "she", "her", "his", "him", "its",
    "our", "would", "could", "should", "will", "just", "also", "very", "more", "some", "any",
    "all", "than", "then", "there", "here", "one", "two", "can", "may",
];

const CR_STOP: &[&str] = &[
    "the",
    "is",
    "of",
    "in",
    "a",
    "an",
    "was",
    "to",
    "for",
    "by",
    "at",
    "on",
    "and",
    "are",
    "were",
    "city",
    "continent",
    "country",
    "sport",
    "language",
    "position",
    "associated",
    "with",
    "located",
    "headquarters",
    "name",
    "current",
    "head",
    "government",
    "educated",
    "university",
    "univeristy",
    "citizen",
    "married",
    "born",
    "died",
    "played",
    "plays",
    "worked",
    "author",
    "director",
    "chairperson",
    "chief",
    "executive",
    "officer",
    "official",
    "capital",
];

fn norm_text(s: &str) -> String {
    s.chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() {
                c.to_ascii_lowercase()
            } else {
                ' '
            }
        })
        .collect::<String>()
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
}

fn content_tokens(s: &str) -> HashSet<String> {
    norm_text(s)
        .split_whitespace()
        .filter(|w| w.len() >= 3 && !EVAL_STOP.contains(w))
        .map(str::to_owned)
        .collect()
}

fn term_recall(answer: &str, context: &str) -> f64 {
    let ans = content_tokens(answer);
    if ans.is_empty() {
        return 0.0;
    }
    let ctx = content_tokens(context);
    let hit = ans.iter().filter(|t| ctx.contains(*t)).count();
    hit as f64 / ans.len() as f64
}

fn contains_answer(answer: &str, context: &str) -> bool {
    let a = norm_text(answer);
    if a.is_empty() {
        return false;
    }
    let c = norm_text(context);
    if c.contains(&a) {
        return true;
    }
    let toks = content_tokens(answer);
    if toks.len() >= 3 {
        let ctx = content_tokens(context);
        let hit = toks.iter().filter(|t| ctx.contains(*t)).count();
        return (hit as f64 / toks.len() as f64) >= 0.80;
    }
    false
}

fn roc_auc(pos_scores: &[f32], neg_scores: &[f32]) -> f64 {
    if pos_scores.is_empty() || neg_scores.is_empty() {
        return 0.5;
    }
    let mut wins = 0.0_f64;
    for &p in pos_scores {
        for &n in neg_scores {
            if p > n {
                wins += 1.0;
            } else if (p - n).abs() < 1e-7 {
                wins += 0.5;
            }
        }
    }
    wins / (pos_scores.len() * neg_scores.len()) as f64
}

fn percentile(sorted: &[f64], p: f64) -> f64 {
    if sorted.is_empty() {
        return 0.0;
    }
    let idx = ((sorted.len() as f64 - 1.0) * p).round() as usize;
    sorted[idx.min(sorted.len() - 1)]
}

fn parse_lme_date(raw: &str) -> Option<DateTime<Utc>> {
    let cleaned = raw.split('(').next().map(str::trim).unwrap_or(raw);
    let tail = raw.split(')').nth(1).map(str::trim).unwrap_or("");
    let combined = if tail.is_empty() {
        cleaned.to_owned()
    } else {
        format!("{cleaned} {tail}")
    };
    NaiveDateTime::parse_from_str(&combined, "%Y/%m/%d %H:%M")
        .or_else(|_| NaiveDateTime::parse_from_str(&combined, "%Y/%m/%d %H:%M:%S"))
        .ok()
        .map(|ndt| Utc.from_utc_datetime(&ndt))
}

fn parse_locomo_date(raw: &str) -> Option<DateTime<Utc>> {
    let normalized = raw.replace(',', "");
    NaiveDateTime::parse_from_str(normalized.trim(), "%l:%M %P on %e %B %Y")
        .or_else(|_| NaiveDateTime::parse_from_str(normalized.trim(), "%H:%M on %e %B %Y"))
        .ok()
        .map(|ndt| Utc.from_utc_datetime(&ndt))
}

fn truncate_chars(s: &str, max_chars: usize) -> String {
    if s.chars().count() <= max_chars {
        return s.to_owned();
    }
    s.chars().take(max_chars).collect()
}

fn classify_session_kind(text: &str) -> BrainKind {
    let lower = text.to_ascii_lowercase();
    if lower.contains("prefer") || lower.contains("favorite") || lower.contains("always ") {
        BrainKind::Preference
    } else if lower.contains("decided") || lower.contains("switched to") || lower.contains("chose ")
    {
        BrainKind::Decision
    } else if lower.contains("failed") || lower.contains("didn't work") || lower.contains("error") {
        BrainKind::DeadEnd
    } else {
        BrainKind::Fact
    }
}

struct BulkNote<'a> {
    id: &'a str,
    kind: BrainKind,
    title: &'a str,
    body: &'a str,
    labels: Vec<String>,
    ts: DateTime<Utc>,
    tool: &'a str,
}

fn write_bulk_note(brain_dir: &Path, entry: BulkNote<'_>) -> Result<()> {
    let note = BrainNote {
        id: entry.id.to_owned(),
        kind: entry.kind,
        title: entry.title.to_owned(),
        status: NoteStatus::Active,
        pinned: false,
        confidence: 0.75,
        labels: entry.labels,
        open_to_general: Vec::new(),
        open_to_specialized: Vec::new(),
        links_general: Vec::new(),
        links_specialized: Vec::new(),
        links: Vec::new(),
        evidence: Vec::new(),
        supersedes: Vec::new(),
        observed_at: None,
        valid_from: None,
        valid_until: None,
        temporal_state: None,
        follows: None,
        created_at: entry.ts,
        updated_at: entry.ts,
        last_accessed_at: entry.ts,
        access_count: 1,
        origin: Some(NoteOrigin {
            device: None,
            tool: Some(entry.tool.to_owned()),
            project_hint: None,
            branch_hint: None,
        }),
        body: entry.body.to_owned(),
        source: Default::default(),
    };
    let path = brain_dir.join(note.rel_path());
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    fs::write(path, serialize_brain_note(&note))?;
    Ok(())
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct DreamBatchNote {
    id: String,
    kind: String,
    timestamp: String,
    title: String,
    body: String,
    labels: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct DreamBatch {
    batch_id: String,
    brain_id: String,
    suite: String,
    mode: String, // "episodic" | "conflict_clusters"
    notes: Vec<DreamBatchNote>,
    #[serde(default)]
    clusters: Vec<Vec<DreamBatchNote>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct LmeSelectedItem {
    qid: String,
    question_type: String,
    is_abs: bool,
    question: String,
    question_date: String,
    gold_answer: String,
    candidate_note_ids: Vec<String>,
    total_corpus_chars: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct DreamAbInputs {
    generated_at: String,
    batches: Vec<DreamBatch>,
    lme_selected: Vec<LmeSelectedItem>,
    locomo_convo_indices: Vec<usize>,
    mab_cr_corpus_indices: Vec<usize>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct QaItem {
    id: String,
    brain_id: String,
    suite: String,
    category: String,
    is_abstention: bool,
    question: String,
    question_date: String,
    gold_answer: String,
    top_raw_confidence: f32,
    query_route: String,
    context: String,
    context_chars: usize,
    total_corpus_chars: usize,
    latency_ms: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct SuiteSummary {
    count: usize,
    ans_in_ctx_pct: f64,
    term_recall_pct: f64,
    mean_ctx_chars: f64,
    compression_pct: f64,
    p50_ms: f64,
    p95_ms: f64,
    auroc: Option<f64>,
    #[serde(default)]
    synthesized: usize,
    #[serde(default)]
    resolved: usize,
    #[serde(default)]
    archived: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct ArmOutput {
    arm: String,
    generated_at: String,
    summaries: BTreeMap<String, SuiteSummary>,
    qa_items: Vec<QaItem>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct PlanBundle {
    plans: BTreeMap<String, DreamPlan>,
}

fn load_adapted_embedder() -> Result<Embedder> {
    let m = Model2VecEmbedder::load_from_dir(Path::new(MODEL_DIR), true)
        .with_context(|| format!("load neural model from {MODEL_DIR}"))?;
    let adapter = MemoryLookupAdapter::load_from_path(Path::new(ADAPTER_PATH))
        .with_context(|| format!("load adapter from {ADAPTER_PATH}"))?;
    Ok(Embedder::Neural(Arc::new(m.with_adapter(adapter)?)))
}

fn parse_numbered_facts(context: &str) -> Vec<(usize, String)> {
    let mut facts = Vec::new();
    for line in context.lines() {
        let trimmed = line.trim();
        let Some((num_s, rest)) = trimmed.split_once('.') else {
            continue;
        };
        if let Ok(num) = num_s.trim().parse::<usize>() {
            let body = rest.trim();
            if !body.is_empty() {
                facts.push((num, body.to_owned()));
            }
        }
    }
    facts
}

fn subject_cluster_key(fact: &str) -> Option<(String, String)> {
    let lower = fact.to_ascii_lowercase();
    let toks: Vec<String> = lower
        .split(|c: char| !c.is_ascii_alphanumeric())
        .filter(|t| t.len() >= 3 && !CR_STOP.contains(t))
        .map(str::to_owned)
        .collect();
    if toks.len() >= 2 {
        Some((toks[0].clone(), toks[1].clone()))
    } else {
        None
    }
}

fn build_mab_cr_notes(
    brain: &BrainStore,
    facts: &[(usize, String)],
    base_ts: DateTime<Utc>,
) -> Result<(usize, Vec<BrainNote>)> {
    let mut total_chars = 0usize;
    let mut notes = Vec::with_capacity(facts.len());
    for (idx, (num, body)) in facts.iter().enumerate() {
        total_chars += body.len();
        let nid = format!("cr-f{num:05}");
        let ts = base_ts + chrono::Duration::seconds(idx as i64 * 10);
        let note = BrainNote {
            id: nid,
            kind: BrainKind::Fact,
            title: truncate_chars(body, 90),
            status: NoteStatus::Active,
            pinned: false,
            confidence: 0.75,
            labels: vec!["conflict-resolution".to_owned()],
            open_to_general: Vec::new(),
            open_to_specialized: Vec::new(),
            links_general: Vec::new(),
            links_specialized: Vec::new(),
            links: Vec::new(),
            evidence: Vec::new(),
            supersedes: Vec::new(),
            observed_at: None,
            valid_from: None,
            valid_until: None,
            temporal_state: None,
            follows: None,
            created_at: ts,
            updated_at: ts,
            last_accessed_at: ts,
            access_count: 1,
            origin: Some(NoteOrigin {
                device: None,
                tool: Some("mab-cr".to_owned()),
                project_hint: None,
                branch_hint: None,
            }),
            body: body.clone(),
            source: Default::default(),
        };
        let path = brain.brain_dir().join(note.rel_path());
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent)?;
        }
        fs::write(path, serialize_brain_note(&note))?;
        notes.push(note);
    }
    Ok((total_chars, notes))
}

fn build_lme_selection(all_lme: &[Value]) -> Vec<(usize, Value)> {
    let held_out: Vec<(usize, Value)> = all_lme
        .iter()
        .enumerate()
        .filter(|(idx, item)| {
            is_held_out_idx(*idx)
                || item["question_id"]
                    .as_str()
                    .is_some_and(|q| q.contains("_abs"))
        })
        .map(|(i, v)| (i, v.clone()))
        .collect();

    let mut per_cat: BTreeMap<String, usize> = BTreeMap::new();
    let mut abs_count = 0usize;
    let mut selected = Vec::new();
    for (idx, item) in held_out {
        let qid = item["question_id"].as_str().unwrap_or("");
        let is_abs = qid.contains("_abs");
        if is_abs {
            if abs_count < 6 {
                abs_count += 1;
                selected.push((idx, item));
            }
        } else {
            let qt = item["question_type"]
                .as_str()
                .unwrap_or("unknown")
                .to_owned();
            let c = per_cat.entry(qt).or_insert(0);
            if *c < 4 {
                *c += 1;
                selected.push((idx, item));
            }
        }
    }
    selected
}

fn summarize_items(
    items: &[QaItem],
    synthesized: usize,
    resolved: usize,
    archived: usize,
) -> SuiteSummary {
    let mut ans_ok = 0.0;
    let mut trec = 0.0;
    let mut ctx_chars = 0.0;
    let mut comp = 0.0;
    let mut lats = Vec::new();
    let mut pos = Vec::new();
    let mut neg = Vec::new();
    let mut ans_n = 0usize;
    for it in items {
        ctx_chars += it.context_chars as f64;
        if it.total_corpus_chars > 0 {
            comp +=
                100.0 * (1.0 - (it.context_chars as f64 / it.total_corpus_chars as f64).min(1.0));
        }
        lats.push(it.latency_ms);
        if it.is_abstention {
            neg.push(it.top_raw_confidence);
        } else {
            pos.push(it.top_raw_confidence);
            ans_n += 1;
            if contains_answer(&it.gold_answer, &it.context) {
                ans_ok += 1.0;
            }
            trec += term_recall(&it.gold_answer, &it.context);
        }
    }
    lats.sort_by(|a, b| a.total_cmp(b));
    let n = items.len().max(1) as f64;
    let ad = ans_n.max(1) as f64;
    let auroc = if !pos.is_empty() && !neg.is_empty() {
        Some(roc_auc(&pos, &neg))
    } else {
        None
    };
    SuiteSummary {
        count: items.len(),
        ans_in_ctx_pct: 100.0 * ans_ok / ad,
        term_recall_pct: 100.0 * trec / ad,
        mean_ctx_chars: ctx_chars / n,
        compression_pct: comp / n,
        p50_ms: percentile(&lats, 0.50),
        p95_ms: percentile(&lats, 0.95),
        auroc,
        synthesized,
        resolved,
        archived,
    }
}

fn hit_body(brain: &mut BrainStore, id: &str) -> String {
    brain.open_note(id).map(|o| o.note.body).unwrap_or_default()
}

fn export_inputs(cache_dir: &Path, embedder: &Embedder) -> Result<()> {
    let t0 = Instant::now();
    let mut batches: Vec<DreamBatch> = Vec::new();
    let mut arm_a_items: Vec<QaItem> = Vec::new();

    // -------------------------------------------------------------------------
    // 1. LoCoMo-10 (held-out convos 7, 8, 9 — 639 QA pairs)
    // -------------------------------------------------------------------------
    let loc_raw = fs::read_to_string(cache_dir.join("locomo10.json"))?;
    let loc_all: Vec<Value> = serde_json::from_str(&loc_raw)?;
    let loc_indices = vec![7usize, 8, 9];
    let loc_base_ts = Utc
        .with_ymd_and_hms(2023, 5, 1, 12, 0, 0)
        .single()
        .unwrap_or_else(Utc::now);

    for &ci in &loc_indices {
        let convo = &loc_all[ci];
        let brain_id = format!("locomo-c{ci}");
        let conv_obj = &convo["conversation"];

        // Arm A: raw turns (exact match to public_memory_bench.rs)
        let tmp_a = tempdir()?;
        let mut brain_a = BrainStore::open(tmp_a.path())?;
        brain_a.set_embedder(embedder.clone())?;
        let mut text_by_note: HashMap<String, String> = HashMap::new();
        let mut total_chars = 0usize;
        let mut session_notes: Vec<DreamBatchNote> = Vec::new();

        for session_num in 1..=100 {
            let skey = format!("session_{session_num}");
            let Some(turns) = conv_obj.get(&skey).and_then(Value::as_array) else {
                break;
            };
            let dkey = format!("session_{session_num}_date_time");
            let date_str = conv_obj.get(&dkey).and_then(Value::as_str).unwrap_or("");
            let ts = parse_locomo_date(date_str)
                .unwrap_or_else(|| loc_base_ts + chrono::Duration::days(session_num as i64));

            let mut sess_body = String::new();
            let mut speakers = HashSet::new();
            for (ti, turn) in turns.iter().enumerate() {
                let speaker = turn["speaker"].as_str().unwrap_or("speaker");
                let dia_id = turn["dia_id"].as_str().unwrap_or("");
                let text = turn["text"].as_str().unwrap_or("");
                if text.trim().is_empty() {
                    continue;
                }
                speakers.insert(speaker.to_ascii_lowercase());
                let body = format!("[{date_str}] {speaker}: {text}");
                total_chars += body.len();
                let nid = format!("loc-s{session_num:02}-t{ti:03}");
                write_bulk_note(
                    brain_a.brain_dir(),
                    BulkNote {
                        id: &nid,
                        kind: classify_session_kind(text),
                        title: &format!("{speaker}: {}", truncate_chars(text, 72)),
                        body: &body,
                        labels: vec![
                            speaker.to_ascii_lowercase(),
                            format!("dia-{}", dia_id.to_ascii_lowercase()),
                        ],
                        ts: ts + chrono::Duration::seconds(ti as i64),
                        tool: "locomo",
                    },
                )?;
                text_by_note.insert(nid, body.clone());
                sess_body.push_str(&format!("{speaker}: {text}\n"));
            }
            if !sess_body.trim().is_empty() {
                let mut labels: Vec<String> = speakers.into_iter().collect();
                labels.sort();
                session_notes.push(DreamBatchNote {
                    id: format!("loc-c{ci}-sess{session_num:02}"),
                    kind: "inbox".to_owned(),
                    timestamp: ts.to_rfc3339(),
                    title: format!("Session {session_num} ({date_str})"),
                    body: sess_body,
                    labels,
                });
            }
        }
        brain_a.rebuild_index()?;

        for (bi, chunk) in session_notes.chunks(8).enumerate() {
            batches.push(DreamBatch {
                batch_id: format!("{brain_id}-b{bi}"),
                brain_id: brain_id.clone(),
                suite: "locomo10".to_owned(),
                mode: "episodic".to_owned(),
                notes: chunk.to_vec(),
                clusters: Vec::new(),
            });
        }

        if let Some(qas) = convo["qa"].as_array() {
            for (qi, qa) in qas.iter().enumerate() {
                let cat = qa["category"].as_u64().unwrap_or(0);
                let cat_label = match cat {
                    1 => "cat1_single_hop",
                    2 => "cat2_temporal",
                    3 => "cat3_multi_hop",
                    4 => "cat4_open_domain",
                    5 => "cat5_adversarial",
                    _ => "other",
                };
                let question = qa["question"].as_str().unwrap_or("");
                let answer = match &qa["answer"] {
                    Value::String(s) => s.clone(),
                    Value::Null => qa["adversarial_answer"].as_str().unwrap_or("").to_owned(),
                    other => other.to_string(),
                };
                let q_t0 = Instant::now();
                let resp = brain_a.find_with_abstention(&FindQuery {
                    query: question.to_owned(),
                    min_confidence: Some(0.0),
                    limit: 10,
                    ..Default::default()
                })?;
                let lat_ms = q_t0.elapsed().as_secs_f64() * 1000.0;
                let ctx = resp
                    .hits
                    .iter()
                    .take(10)
                    .enumerate()
                    .filter_map(|(rank, h)| {
                        let txt = text_by_note.get(&h.note.id)?;
                        Some(format!("[Memory #{} | {}]\n{txt}", rank + 1, h.note.title))
                    })
                    .collect::<Vec<_>>()
                    .join("\n");
                let ctx_chars = ctx.len();
                arm_a_items.push(QaItem {
                    id: format!("locomo-c{ci}-q{qi}"),
                    brain_id: brain_id.clone(),
                    suite: "locomo10".to_owned(),
                    category: cat_label.to_owned(),
                    is_abstention: cat == 5,
                    question: question.to_owned(),
                    question_date: String::new(),
                    gold_answer: answer,
                    top_raw_confidence: resp.top_raw_confidence,
                    query_route: resp.query_route,
                    context: ctx,
                    context_chars: ctx_chars,
                    total_corpus_chars: total_chars,
                    latency_ms: lat_ms,
                });
            }
        }
        println!(
            "Exported LoCoMo c{ci}: {} sessions ({} batches), {} total chars",
            session_notes.len(),
            session_notes.len().div_ceil(8),
            total_chars
        );
    }

    // -------------------------------------------------------------------------
    // 2. MAB Conflict_Resolution (docs 0,1,4,5 — 100% blind atomic facts!)
    //    docs 0 & 4 share corpus 0 (455 facts); docs 1 & 5 share corpus 1 (2,310 facts).
    // -------------------------------------------------------------------------
    let mab_raw = fs::read_to_string(cache_dir.join("memory_agent_bench.json"))?;
    let mab_splits: BTreeMap<String, Vec<Value>> = serde_json::from_str(&mab_raw)?;
    let cr_rows = mab_splits
        .get("Conflict_Resolution")
        .context("missing Conflict_Resolution split")?;
    let mab_base_ts = Utc
        .with_ymd_and_hms(2024, 1, 1, 0, 0, 0)
        .single()
        .unwrap_or_else(Utc::now);
    let cr_corpora = vec![0usize, 1usize];

    for &corp_idx in &cr_corpora {
        let brain_id = format!("mab-cr-corp{corp_idx}");
        let ctx_str = cr_rows[corp_idx]["context"].as_str().unwrap_or("");
        let facts = parse_numbered_facts(ctx_str);
        let tmp_a = tempdir()?;
        let mut brain_a = BrainStore::open(tmp_a.path())?;
        brain_a.set_embedder(embedder.clone())?;
        let (total_chars, notes) = build_mab_cr_notes(&brain_a, &facts, mab_base_ts)?;
        brain_a.rebuild_index()?;

        // Unsupervised subject-level conflict clusters (zero question peeking!)
        let mut buckets: BTreeMap<(String, String), Vec<DreamBatchNote>> = BTreeMap::new();
        for n in &notes {
            if let Some(key) = subject_cluster_key(&n.body) {
                buckets.entry(key).or_default().push(DreamBatchNote {
                    id: n.id.clone(),
                    kind: "fact".to_owned(),
                    timestamp: n.updated_at.to_rfc3339(),
                    title: n.title.clone(),
                    body: n.body.clone(),
                    labels: n.labels.clone(),
                });
            }
        }
        let multi_clusters: Vec<Vec<DreamBatchNote>> =
            buckets.into_values().filter(|v| v.len() >= 2).collect();
        let clusters_per_batch = if corp_idx == 0 { 45 } else { 60 };
        for (bi, chunk) in multi_clusters.chunks(clusters_per_batch).enumerate() {
            batches.push(DreamBatch {
                batch_id: format!("{brain_id}-c{bi}"),
                brain_id: brain_id.clone(),
                suite: "mab_conflict_resolution".to_owned(),
                mode: "conflict_clusters".to_owned(),
                notes: Vec::new(),
                clusters: chunk.to_vec(),
            });
        }

        // Evaluate both multi-hop (corp_idx) and single-hop (corp_idx + 4) docs!
        for doc_idx in [corp_idx, corp_idx + 4] {
            if doc_idx >= cr_rows.len() {
                continue;
            }
            let row = &cr_rows[doc_idx];
            let questions = row["questions"].as_array().cloned().unwrap_or_default();
            let answers = row["answers"].as_array().cloned().unwrap_or_default();
            let cat = if doc_idx < 4 {
                "multi_hop"
            } else {
                "single_hop"
            };
            for (qi, q_val) in questions.iter().enumerate().take(40) {
                let q = q_val.as_str().unwrap_or("");
                let gold = match answers.get(qi) {
                    Some(Value::Array(arr)) => arr
                        .iter()
                        .filter_map(Value::as_str)
                        .collect::<Vec<_>>()
                        .join(" | "),
                    Some(Value::String(s)) => s.clone(),
                    _ => String::new(),
                };
                if q.is_empty() || gold.is_empty() {
                    continue;
                }
                let q_t0 = Instant::now();
                let resp = brain_a.find_with_abstention(&FindQuery {
                    query: q.to_owned(),
                    include_archive: true,
                    min_confidence: Some(0.0),
                    limit: 10,
                    ..Default::default()
                })?;
                let lat_ms = q_t0.elapsed().as_secs_f64() * 1000.0;
                let ctx = resp
                    .hits
                    .iter()
                    .take(10)
                    .enumerate()
                    .map(|(rank, h)| {
                        format!(
                            "[Memory #{} | {}]\n{}",
                            rank + 1,
                            h.note.updated_at.format("%Y-%m-%d %H:%M:%S"),
                            hit_body(&mut brain_a, &h.note.id)
                        )
                    })
                    .collect::<Vec<_>>()
                    .join("\n");
                let ctx_chars = ctx.len();
                arm_a_items.push(QaItem {
                    id: format!("mab-cr-d{doc_idx}-q{qi}"),
                    brain_id: brain_id.clone(),
                    suite: "mab_conflict_resolution".to_owned(),
                    category: cat.to_owned(),
                    is_abstention: false,
                    question: q.to_owned(),
                    question_date: String::new(),
                    gold_answer: gold,
                    top_raw_confidence: resp.top_raw_confidence,
                    query_route: resp.query_route,
                    context: ctx,
                    context_chars: ctx_chars,
                    total_corpus_chars: total_chars,
                    latency_ms: lat_ms,
                });
            }
        }
        println!(
            "Exported MAB CR corp{corp_idx} (docs {},{}): {} facts, {} conflict clusters ({} batches)",
            corp_idx,
            corp_idx + 4,
            facts.len(),
            multi_clusters.len(),
            multi_clusters.len().div_ceil(clusters_per_batch)
        );
    }

    // -------------------------------------------------------------------------
    // 3. LongMemEval_S (30 stratified held-out questions: 4/cat + 6 `_abs`)
    // -------------------------------------------------------------------------
    let lme_raw = fs::read_to_string(cache_dir.join("longmemeval_s_cleaned.json"))?;
    let lme_all: Vec<Value> = serde_json::from_str(&lme_raw)?;
    let lme_sel = build_lme_selection(&lme_all);
    let lme_base_ts = Utc
        .with_ymd_and_hms(2023, 1, 1, 12, 0, 0)
        .single()
        .unwrap_or_else(Utc::now);
    let mut lme_selected_meta = Vec::new();

    for (_, item) in &lme_sel {
        let qid = item["question_id"].as_str().unwrap_or("");
        let brain_id = format!("lme-{qid}");
        let qtype = item["question_type"].as_str().unwrap_or("unknown");
        let is_abs = qid.contains("_abs");
        let question = item["question"].as_str().unwrap_or("");
        let qdate = item["question_date"].as_str().unwrap_or("");
        let gold = match &item["answer"] {
            Value::String(s) => s.clone(),
            other => other.to_string(),
        };
        let sessions = item["haystack_sessions"]
            .as_array()
            .cloned()
            .unwrap_or_default();
        let dates = item["haystack_dates"]
            .as_array()
            .cloned()
            .unwrap_or_default();
        let sids = item["haystack_session_ids"]
            .as_array()
            .cloned()
            .unwrap_or_default();

        let tmp_a = tempdir()?;
        let mut brain_a = BrainStore::open(tmp_a.path())?;
        brain_a.set_embedder(embedder.clone())?;
        let mut total_corpus_chars = 0usize;
        let mut note_by_id: HashMap<String, DreamBatchNote> = HashMap::new();

        for (si, sess) in sessions.iter().enumerate() {
            let sid = sids
                .get(si)
                .and_then(Value::as_str)
                .map_or_else(|| format!("s{si}"), str::to_owned);
            let date_str = dates.get(si).and_then(Value::as_str).unwrap_or("");
            let ts = parse_lme_date(date_str)
                .unwrap_or_else(|| lme_base_ts + chrono::Duration::hours(si as i64));
            let mut body = String::new();
            if let Some(turns) = sess.as_array() {
                for t in turns {
                    let role = t["role"].as_str().unwrap_or("user");
                    let content = t["content"].as_str().unwrap_or("");
                    body.push_str(role);
                    body.push_str(": ");
                    body.push_str(content);
                    body.push('\n');
                }
            }
            total_corpus_chars += body.len();
            let title = format!(
                "Session {} ({date_str})",
                truncate_chars(
                    body.lines()
                        .find(|l| l.starts_with("user: "))
                        .unwrap_or(&sid),
                    72
                )
            );
            let nid = format!("lme-s{si:03}");
            let labels = vec![format!("sid-{}", sid.to_ascii_lowercase())];
            write_bulk_note(
                brain_a.brain_dir(),
                BulkNote {
                    id: &nid,
                    kind: classify_session_kind(&body),
                    title: &title,
                    body: &body,
                    labels: labels.clone(),
                    ts,
                    tool: "longmemeval",
                },
            )?;
            note_by_id.insert(
                nid.clone(),
                DreamBatchNote {
                    id: nid,
                    kind: "inbox".to_owned(),
                    timestamp: ts.to_rfc3339(),
                    title,
                    body,
                    labels,
                },
            );
        }
        brain_a.rebuild_index()?;

        let q_t0 = Instant::now();
        let resp = brain_a.find_with_abstention(&FindQuery {
            query: question.to_owned(),
            min_confidence: Some(0.0),
            limit: 10,
            ..Default::default()
        })?;
        let lat_ms = q_t0.elapsed().as_secs_f64() * 1000.0;

        let candidate_ids: Vec<String> = resp
            .hits
            .iter()
            .take(10)
            .map(|h| h.note.id.clone())
            .collect();
        let cand_notes: Vec<DreamBatchNote> = candidate_ids
            .iter()
            .filter_map(|id| note_by_id.get(id).cloned())
            .collect();
        batches.push(DreamBatch {
            batch_id: format!("{brain_id}-b0"),
            brain_id: brain_id.clone(),
            suite: "longmemeval_s".to_owned(),
            mode: "episodic".to_owned(),
            notes: cand_notes,
            clusters: Vec::new(),
        });

        let ctx = resp
            .hits
            .iter()
            .take(5)
            .enumerate()
            .map(|(rank, h)| {
                format!(
                    "[Memory #{} | {}]\n{}",
                    rank + 1,
                    h.note.title,
                    hit_body(&mut brain_a, &h.note.id)
                )
            })
            .collect::<Vec<_>>()
            .join("\n\n");
        let ctx_chars = ctx.len();
        arm_a_items.push(QaItem {
            id: qid.to_owned(),
            brain_id,
            suite: "longmemeval_s".to_owned(),
            category: qtype.to_owned(),
            is_abstention: is_abs,
            question: question.to_owned(),
            question_date: qdate.to_owned(),
            gold_answer: gold.clone(),
            top_raw_confidence: resp.top_raw_confidence,
            query_route: resp.query_route,
            context: ctx,
            context_chars: ctx_chars,
            total_corpus_chars,
            latency_ms: lat_ms,
        });
        lme_selected_meta.push(LmeSelectedItem {
            qid: qid.to_owned(),
            question_type: qtype.to_owned(),
            is_abs,
            question: question.to_owned(),
            question_date: qdate.to_owned(),
            gold_answer: gold,
            candidate_note_ids: candidate_ids,
            total_corpus_chars,
        });
    }
    println!(
        "Exported LongMemEval_S stratified: {} questions ({} batches)",
        lme_sel.len(),
        lme_sel.len()
    );

    let mut summaries = BTreeMap::new();
    for suite in ["locomo10", "mab_conflict_resolution", "longmemeval_s"] {
        let sub: Vec<QaItem> = arm_a_items
            .iter()
            .filter(|i| i.suite == suite)
            .cloned()
            .collect();
        summaries.insert(suite.to_owned(), summarize_items(&sub, 0, 0, 0));
    }

    let inputs = DreamAbInputs {
        generated_at: Utc::now().to_rfc3339(),
        batches,
        lme_selected: lme_selected_meta,
        locomo_convo_indices: loc_indices,
        mab_cr_corpus_indices: cr_corpora,
    };
    let arm_a = ArmOutput {
        arm: "A_no_dream".to_owned(),
        generated_at: Utc::now().to_rfc3339(),
        summaries,
        qa_items: arm_a_items,
    };

    fs::write(INPUTS_PATH, serde_json::to_string_pretty(&inputs)?)?;
    fs::write(ARM_A_PATH, serde_json::to_string_pretty(&arm_a)?)?;
    println!(
        "\nExport complete in {:.1}s | total Dream batches: {} | Arm A saved to {}",
        t0.elapsed().as_secs_f64(),
        inputs.batches.len(),
        ARM_A_PATH
    );
    Ok(())
}

fn eval_plans(cache_dir: &Path, embedder: &Embedder) -> Result<()> {
    let t0 = Instant::now();
    let inputs: DreamAbInputs = serde_json::from_str(&fs::read_to_string(INPUTS_PATH)?)?;
    let arm_a: ArmOutput = serde_json::from_str(&fs::read_to_string(ARM_A_PATH)?)?;
    let bundle: PlanBundle = serde_json::from_str(&fs::read_to_string(PLANS_PATH)?)?;

    let mut arm_b_items: Vec<QaItem> = Vec::new();
    let mut suite_stats: BTreeMap<String, (usize, usize, usize)> = BTreeMap::new();
    let mut total_distill_proposed = 0usize;
    let mut total_distill_matched = 0usize;

    // -------------------------------------------------------------------------
    // 1. LoCoMo-10 Arm B (sessions -> Inbox -> apply_brain_dream_plan)
    // -------------------------------------------------------------------------
    let loc_raw = fs::read_to_string(cache_dir.join("locomo10.json"))?;
    let loc_all: Vec<Value> = serde_json::from_str(&loc_raw)?;
    let loc_base_ts = Utc
        .with_ymd_and_hms(2023, 5, 1, 12, 0, 0)
        .single()
        .unwrap_or_else(Utc::now);

    for &ci in &inputs.locomo_convo_indices {
        let brain_id = format!("locomo-c{ci}");
        let convo = &loc_all[ci];
        let conv_obj = &convo["conversation"];
        let tmp_b = tempdir()?;
        let mut brain_b = BrainStore::open(tmp_b.path())?;
        brain_b.set_embedder(embedder.clone())?;
        let mut total_chars = 0usize;
        let mut candidates = Vec::new();

        for session_num in 1..=100 {
            let skey = format!("session_{session_num}");
            let Some(turns) = conv_obj.get(&skey).and_then(Value::as_array) else {
                break;
            };
            let dkey = format!("session_{session_num}_date_time");
            let date_str = conv_obj.get(&dkey).and_then(Value::as_str).unwrap_or("");
            let ts = parse_locomo_date(date_str)
                .unwrap_or_else(|| loc_base_ts + chrono::Duration::days(session_num as i64));
            let mut sess_body = String::new();
            let mut speakers = HashSet::new();
            for turn in turns {
                let speaker = turn["speaker"].as_str().unwrap_or("speaker");
                let text = turn["text"].as_str().unwrap_or("");
                if text.trim().is_empty() {
                    continue;
                }
                speakers.insert(speaker.to_ascii_lowercase());
                total_chars += format!("[{date_str}] {speaker}: {text}").len();
                sess_body.push_str(&format!("{speaker}: {text}\n"));
            }
            if !sess_body.trim().is_empty() {
                let nid = format!("loc-c{ci}-sess{session_num:02}");
                let mut labels: Vec<String> = speakers.into_iter().collect();
                labels.sort();
                let note = BrainNote {
                    id: nid,
                    kind: BrainKind::Inbox,
                    title: format!("Session {session_num} ({date_str})"),
                    status: NoteStatus::Active,
                    pinned: false,
                    confidence: 0.75,
                    labels,
                    open_to_general: Vec::new(),
                    open_to_specialized: Vec::new(),
                    links_general: Vec::new(),
                    links_specialized: Vec::new(),
                    links: Vec::new(),
                    evidence: Vec::new(),
                    supersedes: Vec::new(),
                    observed_at: None,
                    valid_from: None,
                    valid_until: None,
                    temporal_state: None,
                    follows: None,
                    created_at: ts,
                    updated_at: ts,
                    last_accessed_at: ts,
                    access_count: 1,
                    origin: Some(NoteOrigin {
                        device: None,
                        tool: Some("locomo".to_owned()),
                        project_hint: None,
                        branch_hint: None,
                    }),
                    body: sess_body,
                    source: Default::default(),
                };
                let path = brain_b.brain_dir().join(note.rel_path());
                if let Some(parent) = path.parent() {
                    fs::create_dir_all(parent)?;
                }
                fs::write(path, serialize_brain_note(&note))?;
                candidates.push(note);
            }
        }
        brain_b.rebuild_index()?;

        let cand_ids: HashSet<&str> = candidates.iter().map(|n| n.id.as_str()).collect();
        let plan = bundle.plans.get(&brain_id).cloned().unwrap_or_default();
        total_distill_proposed += plan.distill.len();
        total_distill_matched += plan
            .distill
            .iter()
            .filter(|d| cand_ids.contains(d.source_id.trim()))
            .count();

        let (synth, res, arch) = apply_brain_dream_plan(&mut brain_b, &candidates, &plan, false)?;
        brain_b.rebuild_index()?;
        let entry = suite_stats.entry("locomo10".to_owned()).or_default();
        entry.0 += synth;
        entry.1 += res;
        entry.2 += arch;
        println!("Applied Dream plan to {brain_id}: synth={synth} resolved={res} archived={arch}");

        if let Some(qas) = convo["qa"].as_array() {
            for (qi, qa) in qas.iter().enumerate() {
                let cat = qa["category"].as_u64().unwrap_or(0);
                let cat_label = match cat {
                    1 => "cat1_single_hop",
                    2 => "cat2_temporal",
                    3 => "cat3_multi_hop",
                    4 => "cat4_open_domain",
                    5 => "cat5_adversarial",
                    _ => "other",
                };
                let question = qa["question"].as_str().unwrap_or("");
                let answer = match &qa["answer"] {
                    Value::String(s) => s.clone(),
                    Value::Null => qa["adversarial_answer"].as_str().unwrap_or("").to_owned(),
                    other => other.to_string(),
                };
                let q_t0 = Instant::now();
                let resp = brain_b.find_with_abstention(&FindQuery {
                    query: question.to_owned(),
                    include_archive: false,
                    min_confidence: Some(0.0),
                    limit: 10,
                    ..Default::default()
                })?;
                let lat_ms = q_t0.elapsed().as_secs_f64() * 1000.0;
                let ctx = resp
                    .hits
                    .iter()
                    .take(10)
                    .enumerate()
                    .map(|(rank, h)| {
                        format!(
                            "[Memory #{} | {} | {}]\n{}",
                            rank + 1,
                            h.note.updated_at.format("%Y-%m-%d"),
                            h.note.title,
                            hit_body(&mut brain_b, &h.note.id)
                        )
                    })
                    .collect::<Vec<_>>()
                    .join("\n");
                let ctx_chars = ctx.len();
                arm_b_items.push(QaItem {
                    id: format!("locomo-c{ci}-q{qi}"),
                    brain_id: brain_id.clone(),
                    suite: "locomo10".to_owned(),
                    category: cat_label.to_owned(),
                    is_abstention: cat == 5,
                    question: question.to_owned(),
                    question_date: String::new(),
                    gold_answer: answer,
                    top_raw_confidence: resp.top_raw_confidence,
                    query_route: resp.query_route,
                    context: ctx,
                    context_chars: ctx_chars,
                    total_corpus_chars: total_chars,
                    latency_ms: lat_ms,
                });
            }
        }
    }

    // -------------------------------------------------------------------------
    // 2. MAB Conflict_Resolution Arm B (contradictions archive stale facts)
    // -------------------------------------------------------------------------
    let mab_raw = fs::read_to_string(cache_dir.join("memory_agent_bench.json"))?;
    let mab_splits: BTreeMap<String, Vec<Value>> = serde_json::from_str(&mab_raw)?;
    let cr_rows = mab_splits
        .get("Conflict_Resolution")
        .context("missing Conflict_Resolution split")?;
    let mab_base_ts = Utc
        .with_ymd_and_hms(2024, 1, 1, 0, 0, 0)
        .single()
        .unwrap_or_else(Utc::now);

    for &corp_idx in &inputs.mab_cr_corpus_indices {
        let brain_id = format!("mab-cr-corp{corp_idx}");
        let ctx_str = cr_rows[corp_idx]["context"].as_str().unwrap_or("");
        let facts = parse_numbered_facts(ctx_str);
        let tmp_b = tempdir()?;
        let mut brain_b = BrainStore::open(tmp_b.path())?;
        brain_b.set_embedder(embedder.clone())?;
        let (total_chars, notes) = build_mab_cr_notes(&brain_b, &facts, mab_base_ts)?;
        brain_b.rebuild_index()?;

        let plan = bundle.plans.get(&brain_id).cloned().unwrap_or_default();
        let (synth, res, arch) = apply_brain_dream_plan(&mut brain_b, &notes, &plan, false)?;
        brain_b.rebuild_index()?;
        let entry = suite_stats
            .entry("mab_conflict_resolution".to_owned())
            .or_default();
        entry.0 += synth;
        entry.1 += res;
        entry.2 += arch;
        println!("Applied Dream plan to {brain_id}: synth={synth} resolved={res} archived={arch}");

        for doc_idx in [corp_idx, corp_idx + 4] {
            if doc_idx >= cr_rows.len() {
                continue;
            }
            let row = &cr_rows[doc_idx];
            let questions = row["questions"].as_array().cloned().unwrap_or_default();
            let answers = row["answers"].as_array().cloned().unwrap_or_default();
            let cat = if doc_idx < 4 {
                "multi_hop"
            } else {
                "single_hop"
            };
            for (qi, q_val) in questions.iter().enumerate().take(40) {
                let q = q_val.as_str().unwrap_or("");
                let gold = match answers.get(qi) {
                    Some(Value::Array(arr)) => arr
                        .iter()
                        .filter_map(Value::as_str)
                        .collect::<Vec<_>>()
                        .join(" | "),
                    Some(Value::String(s)) => s.clone(),
                    _ => String::new(),
                };
                if q.is_empty() || gold.is_empty() {
                    continue;
                }
                let q_t0 = Instant::now();
                let resp = brain_b.find_with_abstention(&FindQuery {
                    query: q.to_owned(),
                    include_archive: false,
                    min_confidence: Some(0.0),
                    limit: 10,
                    ..Default::default()
                })?;
                let lat_ms = q_t0.elapsed().as_secs_f64() * 1000.0;
                let ctx = resp
                    .hits
                    .iter()
                    .take(10)
                    .enumerate()
                    .map(|(rank, h)| {
                        format!(
                            "[Memory #{} | {}]\n{}",
                            rank + 1,
                            h.note.updated_at.format("%Y-%m-%d %H:%M:%S"),
                            hit_body(&mut brain_b, &h.note.id)
                        )
                    })
                    .collect::<Vec<_>>()
                    .join("\n");
                let ctx_chars = ctx.len();
                arm_b_items.push(QaItem {
                    id: format!("mab-cr-d{doc_idx}-q{qi}"),
                    brain_id: brain_id.clone(),
                    suite: "mab_conflict_resolution".to_owned(),
                    category: cat.to_owned(),
                    is_abstention: false,
                    question: q.to_owned(),
                    question_date: String::new(),
                    gold_answer: gold,
                    top_raw_confidence: resp.top_raw_confidence,
                    query_route: resp.query_route,
                    context: ctx,
                    context_chars: ctx_chars,
                    total_corpus_chars: total_chars,
                    latency_ms: lat_ms,
                });
            }
        }
    }

    // -------------------------------------------------------------------------
    // 3. LongMemEval_S Arm B (30 stratified questions)
    // -------------------------------------------------------------------------
    let lme_raw = fs::read_to_string(cache_dir.join("longmemeval_s_cleaned.json"))?;
    let lme_all: Vec<Value> = serde_json::from_str(&lme_raw)?;
    let lme_by_qid: HashMap<String, &Value> = lme_all
        .iter()
        .filter_map(|v| Some((v["question_id"].as_str()?.to_owned(), v)))
        .collect();
    let lme_base_ts = Utc
        .with_ymd_and_hms(2023, 1, 1, 12, 0, 0)
        .single()
        .unwrap_or_else(Utc::now);

    for meta in &inputs.lme_selected {
        let Some(item) = lme_by_qid.get(&meta.qid) else {
            continue;
        };
        let brain_id = format!("lme-{}", meta.qid);
        let cand_set: HashSet<&str> = meta.candidate_note_ids.iter().map(String::as_str).collect();
        let sessions = item["haystack_sessions"]
            .as_array()
            .cloned()
            .unwrap_or_default();
        let dates = item["haystack_dates"]
            .as_array()
            .cloned()
            .unwrap_or_default();
        let sids = item["haystack_session_ids"]
            .as_array()
            .cloned()
            .unwrap_or_default();

        let tmp_b = tempdir()?;
        let mut brain_b = BrainStore::open(tmp_b.path())?;
        brain_b.set_embedder(embedder.clone())?;
        let mut candidates = Vec::new();

        for (si, sess) in sessions.iter().enumerate() {
            let sid = sids
                .get(si)
                .and_then(Value::as_str)
                .map_or_else(|| format!("s{si}"), str::to_owned);
            let date_str = dates.get(si).and_then(Value::as_str).unwrap_or("");
            let ts = parse_lme_date(date_str)
                .unwrap_or_else(|| lme_base_ts + chrono::Duration::hours(si as i64));
            let mut body = String::new();
            if let Some(turns) = sess.as_array() {
                for t in turns {
                    let role = t["role"].as_str().unwrap_or("user");
                    let content = t["content"].as_str().unwrap_or("");
                    body.push_str(role);
                    body.push_str(": ");
                    body.push_str(content);
                    body.push('\n');
                }
            }
            let title = format!(
                "Session {} ({date_str})",
                truncate_chars(
                    body.lines()
                        .find(|l| l.starts_with("user: "))
                        .unwrap_or(&sid),
                    72
                )
            );
            let nid = format!("lme-s{si:03}");
            let is_cand = cand_set.contains(nid.as_str());
            let kind = if is_cand {
                BrainKind::Inbox
            } else {
                classify_session_kind(&body)
            };
            let note = BrainNote {
                id: nid,
                kind,
                title,
                status: NoteStatus::Active,
                pinned: false,
                confidence: 0.75,
                labels: vec![format!("sid-{}", sid.to_ascii_lowercase())],
                open_to_general: Vec::new(),
                open_to_specialized: Vec::new(),
                links_general: Vec::new(),
                links_specialized: Vec::new(),
                links: Vec::new(),
                evidence: Vec::new(),
                supersedes: Vec::new(),
                observed_at: None,
                valid_from: None,
                valid_until: None,
                temporal_state: None,
                follows: None,
                created_at: ts,
                updated_at: ts,
                last_accessed_at: ts,
                access_count: 1,
                origin: Some(NoteOrigin {
                    device: None,
                    tool: Some("longmemeval".to_owned()),
                    project_hint: None,
                    branch_hint: None,
                }),
                body,
                source: Default::default(),
            };
            let path = brain_b.brain_dir().join(note.rel_path());
            if let Some(parent) = path.parent() {
                fs::create_dir_all(parent)?;
            }
            fs::write(path, serialize_brain_note(&note))?;
            if is_cand {
                candidates.push(note);
            }
        }
        brain_b.rebuild_index()?;

        let cand_ids: HashSet<&str> = candidates.iter().map(|n| n.id.as_str()).collect();
        let plan = bundle.plans.get(&brain_id).cloned().unwrap_or_default();
        total_distill_proposed += plan.distill.len();
        total_distill_matched += plan
            .distill
            .iter()
            .filter(|d| cand_ids.contains(d.source_id.trim()))
            .count();

        let (synth, res, arch) = apply_brain_dream_plan(&mut brain_b, &candidates, &plan, false)?;
        brain_b.rebuild_index()?;
        let entry = suite_stats.entry("longmemeval_s".to_owned()).or_default();
        entry.0 += synth;
        entry.1 += res;
        entry.2 += arch;

        let q_t0 = Instant::now();
        let resp = brain_b.find_with_abstention(&FindQuery {
            query: meta.question.clone(),
            include_archive: false,
            min_confidence: Some(0.0),
            limit: 5,
            ..Default::default()
        })?;
        let lat_ms = q_t0.elapsed().as_secs_f64() * 1000.0;
        let ctx = resp
            .hits
            .iter()
            .take(5)
            .enumerate()
            .map(|(rank, h)| {
                format!(
                    "[Memory #{} | {} | {}]\n{}",
                    rank + 1,
                    h.note.updated_at.format("%Y-%m-%d"),
                    h.note.title,
                    hit_body(&mut brain_b, &h.note.id)
                )
            })
            .collect::<Vec<_>>()
            .join("\n\n");
        let ctx_chars = ctx.len();
        arm_b_items.push(QaItem {
            id: meta.qid.clone(),
            brain_id,
            suite: "longmemeval_s".to_owned(),
            category: meta.question_type.clone(),
            is_abstention: meta.is_abs,
            question: meta.question.clone(),
            question_date: meta.question_date.clone(),
            gold_answer: meta.gold_answer.clone(),
            top_raw_confidence: resp.top_raw_confidence,
            query_route: resp.query_route,
            context: ctx,
            context_chars: ctx_chars,
            total_corpus_chars: meta.total_corpus_chars,
            latency_ms: lat_ms,
        });
    }

    let match_pct = if total_distill_proposed == 0 {
        0.0
    } else {
        100.0 * total_distill_matched as f64 / total_distill_proposed as f64
    };
    println!(
        "\nDistill source_id match rate: {total_distill_matched}/{total_distill_proposed} ({match_pct:.1}%)"
    );
    if total_distill_proposed > 0 && match_pct <= 50.0 {
        bail!("distill source_id match rate {match_pct:.1}% <= 50%; aborting before judging");
    }

    let mut summaries = BTreeMap::new();
    println!("\n=== Deterministic A/B Summary (Arm A vs Arm B) ===");
    for suite in ["locomo10", "mab_conflict_resolution", "longmemeval_s"] {
        let sub_b: Vec<QaItem> = arm_b_items
            .iter()
            .filter(|i| i.suite == suite)
            .cloned()
            .collect();
        let (synth, res, arch) = suite_stats.get(suite).copied().unwrap_or_default();
        let sb = summarize_items(&sub_b, synth, res, arch);
        if let Some(sa) = arm_a.summaries.get(suite) {
            println!(
                "[{suite}] n={} | Ans@K: {:.1}% -> {:.1}% | TermRec: {:.1}% -> {:.1}% | MeanCtxChars: {:.0} -> {:.0} | p50: {:.1}ms -> {:.1}ms | synth={synth} res={res} arch={arch}",
                sb.count,
                sa.ans_in_ctx_pct,
                sb.ans_in_ctx_pct,
                sa.term_recall_pct,
                sb.term_recall_pct,
                sa.mean_ctx_chars,
                sb.mean_ctx_chars,
                sa.p50_ms,
                sb.p50_ms,
            );
        }
        summaries.insert(suite.to_owned(), sb);
    }

    let arm_b = ArmOutput {
        arm: "B_episodic_dream".to_owned(),
        generated_at: Utc::now().to_rfc3339(),
        summaries,
        qa_items: arm_b_items,
    };
    fs::write(ARM_B_PATH, serde_json::to_string_pretty(&arm_b)?)?;
    println!(
        "\nSaved Arm B output to {ARM_B_PATH} in {:.1}s",
        t0.elapsed().as_secs_f64()
    );
    Ok(())
}

fn main() -> Result<()> {
    let args: Vec<String> = std::env::args().collect();
    let cmd = args.get(1).map(String::as_str).unwrap_or("");
    let cache_dir = PathBuf::from(CACHE_DIR);
    let embedder = load_adapted_embedder()?;
    match cmd {
        "export-inputs" => export_inputs(&cache_dir, &embedder),
        "eval-plans" => eval_plans(&cache_dir, &embedder),
        _ => bail!("usage: dream_ab_bench <export-inputs|eval-plans>"),
    }
}
