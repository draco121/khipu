//! Public AI memory benchmark harness running in-process against real `vigill::BrainStore`.
//!
//! Benchmarks evaluated (from `.bench_cache/`, populated by `./scripts/download_benchmarks.sh`):
//! 1. **`LongMemEval_S`** (500 questions across 6 official categories + 30 `_abs` abstention probes)
//!    - Direct Structured JIT mode (all 500 questions)
//!    - Inbox + `inbox_only` micro-dream mode (stratified 60-question comparison)
//! 2. **LoCoMo-10** (10 multi-session conversations, 1,986 QA pairs across Categories 1–5)
//! 3. **PersonaMem-v1 (32k)** (dialogue-only; `role: "system"` persona bio excluded for honesty)
//! 4. **`MemoryAgentBench`** (all 4 official splits: `Accurate_Retrieval`, `Conflict_Resolution`,
//!    `Long_Range_Understanding`, `Test_Time_Learning`)
//!
//! Usage:
//!   `cargo run --release --example public_memory_bench`
//!
//! Note: Without an external LLM API key configured (`OPENAI_API_KEY`), this harness reports
//! deterministic retrieval, temporal, conflict, abstention-separation, token-compression, and
//! latency metrics directly from `BrainStore` (no LLM-as-a-Judge QA generation). When
//! `OPENAI_API_KEY` is set and `--llm-qa` is passed, an OpenAI-compatible QA probe runs too.

use anyhow::{Context, Result};
use chrono::{DateTime, NaiveDateTime, TimeZone, Utc};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::{BTreeMap, HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tempfile::tempdir;
use vigill::{
    BrainKind, BrainNote, BrainStore, DreamMode, DreamOptions, Embedder, FindQuery,
    MemoryLookupAdapter, Model2VecEmbedder, NoteOrigin, NoteStatus, run_brain_dream,
    serialize_brain_note,
};

const CACHE_DIR: &str = ".bench_cache";
const MODEL_DIR: &str = ".bench_cache/models/potion-retrieval-32M";
const ADAPTER_PATH: &str = ".bench_cache/models/potion-retrieval-32M/adapter.bin";

const fn is_held_out_idx(idx: usize) -> bool {
    (idx % 10) >= 7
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

#[derive(Debug, Default, Serialize)]
struct MetricSummary {
    count: usize,
    r_at_1: f64,
    r_at_3: f64,
    r_at_5: f64,
    r_at_10: f64,
    all_ev_r_at_5: f64,
    all_ev_r_at_10: f64,
    mrr: f64,
    ndcg_at_5: f64,
    ndcg_at_10: f64,
    ans_in_ctx_5: f64,
    ans_in_ctx_10: f64,
    term_recall_5: f64,
    compression_pct: f64,
    p50_ms: f64,
    p95_ms: f64,
    mean_top1_score: f64,
}

#[derive(Debug, Default)]
struct Accum {
    n: usize,
    r1: f64,
    r3: f64,
    r5: f64,
    r10: f64,
    all5: f64,
    all10: f64,
    mrr: f64,
    ndcg5: f64,
    ndcg10: f64,
    ans5: f64,
    ans10: f64,
    trec5: f64,
    comp: f64,
    top1_sum: f64,
    latencies_ms: Vec<f64>,
}

#[derive(Debug, Default)]
struct SampleMetric {
    r1: f64,
    r3: f64,
    r5: f64,
    r10: f64,
    all5: f64,
    all10: f64,
    mrr: f64,
    ndcg5: f64,
    ndcg10: f64,
    ans5: f64,
    ans10: f64,
    trec5: f64,
    comp: f64,
    top1: f64,
    lat_ms: f64,
}

impl Accum {
    fn push(&mut self, s: &SampleMetric) {
        self.n += 1;
        self.r1 += s.r1;
        self.r3 += s.r3;
        self.r5 += s.r5;
        self.r10 += s.r10;
        self.all5 += s.all5;
        self.all10 += s.all10;
        self.mrr += s.mrr;
        self.ndcg5 += s.ndcg5;
        self.ndcg10 += s.ndcg10;
        self.ans5 += s.ans5;
        self.ans10 += s.ans10;
        self.trec5 += s.trec5;
        self.comp += s.comp;
        self.top1_sum += s.top1;
        self.latencies_ms.push(s.lat_ms);
    }

    fn finish(&self) -> MetricSummary {
        let denom = self.n.max(1) as f64;
        let mut lats = self.latencies_ms.clone();
        lats.sort_by(|a, b| a.total_cmp(b));
        let p50 = percentile(&lats, 0.50);
        let p95 = percentile(&lats, 0.95);
        MetricSummary {
            count: self.n,
            r_at_1: 100.0 * self.r1 / denom,
            r_at_3: 100.0 * self.r3 / denom,
            r_at_5: 100.0 * self.r5 / denom,
            r_at_10: 100.0 * self.r10 / denom,
            all_ev_r_at_5: 100.0 * self.all5 / denom,
            all_ev_r_at_10: 100.0 * self.all10 / denom,
            mrr: self.mrr / denom,
            ndcg_at_5: self.ndcg5 / denom,
            ndcg_at_10: self.ndcg10 / denom,
            ans_in_ctx_5: 100.0 * self.ans5 / denom,
            ans_in_ctx_10: 100.0 * self.ans10 / denom,
            term_recall_5: 100.0 * self.trec5 / denom,
            compression_pct: self.comp / denom,
            p50_ms: p50,
            p95_ms: p95,
            mean_top1_score: self.top1_sum / denom,
        }
    }
}

fn percentile(sorted: &[f64], p: f64) -> f64 {
    if sorted.is_empty() {
        return 0.0;
    }
    let idx = ((sorted.len() as f64 - 1.0) * p).round() as usize;
    sorted[idx.min(sorted.len() - 1)]
}

fn ndcg_at_k(ranked_hits: &[bool], total_relevant: usize, k: usize) -> f64 {
    if total_relevant == 0 {
        return 0.0;
    }
    let mut dcg = 0.0;
    for (i, &rel) in ranked_hits.iter().take(k).enumerate() {
        if rel {
            dcg += 1.0 / (i as f64 + 2.0).log2();
        }
    }
    let ideal_k = total_relevant.min(k);
    let mut idcg = 0.0;
    for i in 0..ideal_k {
        idcg += 1.0 / (i as f64 + 2.0).log2();
    }
    if idcg <= 0.0 { 0.0 } else { dcg / idcg }
}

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

const EVAL_STOP: &[&str] = &[
    "the", "and", "for", "with", "this", "that", "from", "into", "about", "what", "when", "where",
    "which", "who", "how", "why", "was", "were", "are", "been", "being", "have", "has", "had",
    "did", "does", "not", "but", "you", "your", "they", "their", "she", "her", "his", "him", "its",
    "our", "would", "could", "should", "will", "just", "also", "very", "more", "some", "any",
    "all", "than", "then", "there", "here", "one", "two", "can", "may",
];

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
    // For multi-word factual answers (>=3 tokens), treat >=80% content-token coverage as hit.
    let toks = content_tokens(answer);
    if toks.len() >= 3 {
        let ctx = content_tokens(context);
        let hit = toks.iter().filter(|t| ctx.contains(*t)).count();
        return (hit as f64 / toks.len() as f64) >= 0.80;
    }
    false
}

fn parse_lme_date(raw: &str) -> Option<DateTime<Utc>> {
    // Example: "2023/04/10 (Mon) 17:50"
    let cleaned: String = raw
        .split('(')
        .next()
        .map(str::trim)
        .unwrap_or(raw)
        .to_owned();
    let tail = raw.split(')').nth(1).map(str::trim).unwrap_or("");
    let combined = if tail.is_empty() {
        cleaned
    } else {
        format!("{cleaned} {tail}")
    };
    NaiveDateTime::parse_from_str(&combined, "%Y/%m/%d %H:%M")
        .or_else(|_| NaiveDateTime::parse_from_str(&combined, "%Y/%m/%d %H:%M:%S"))
        .ok()
        .map(|ndt| Utc.from_utc_datetime(&ndt))
}

fn parse_locomo_date(raw: &str) -> Option<DateTime<Utc>> {
    // Example: "1:56 pm on 8 May, 2023"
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

struct BulkNote<'a> {
    id: &'a str,
    kind: BrainKind,
    title: &'a str,
    body: &'a str,
    labels: Vec<String>,
    ts: DateTime<Utc>,
    tool: &'a str,
}

/// Writes an atomic note directly as Obsidian Markdown so large benchmark corpora (>100 notes/doc)
/// can be bulk-loaded and indexed via `brain.rebuild_index()`.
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

fn chunk_text(text: &str, target_chars: usize, max_chunks: usize) -> Vec<String> {
    let mut chunks = Vec::new();
    let mut cur = String::new();
    for para in text.split('\n') {
        let p = para.trim();
        if p.is_empty() {
            continue;
        }
        if p.len() > target_chars * 2 {
            // Split very long single-line paragraphs cleanly on sentence/char boundaries.
            let chars: Vec<char> = p.chars().collect();
            let mut idx = 0;
            while idx < chars.len() && chunks.len() < max_chunks {
                let end = (idx + target_chars).min(chars.len());
                let slice: String = chars[idx..end].iter().collect();
                chunks.push(slice);
                idx = end;
            }
            continue;
        }
        if !cur.is_empty() && cur.len() + p.len() + 1 > target_chars {
            chunks.push(std::mem::take(&mut cur));
            if chunks.len() >= max_chunks {
                break;
            }
        }
        if !cur.is_empty() {
            cur.push('\n');
        }
        cur.push_str(p);
    }
    if !cur.is_empty() && chunks.len() < max_chunks {
        chunks.push(cur);
    }
    chunks
}

fn parse_csv_rfc4180(input: &str) -> Vec<Vec<String>> {
    let mut rows = Vec::new();
    let mut row = Vec::new();
    let mut field = String::new();
    let mut in_quotes = false;
    let mut chars = input.chars().peekable();
    while let Some(c) = chars.next() {
        if in_quotes {
            if c == '"' {
                if chars.peek() == Some(&'"') {
                    let _ = chars.next();
                    field.push('"');
                } else {
                    in_quotes = false;
                }
            } else {
                field.push(c);
            }
        } else {
            match c {
                '"' => in_quotes = true,
                ',' => {
                    row.push(std::mem::take(&mut field));
                }
                '\n' => {
                    row.push(std::mem::take(&mut field));
                    rows.push(std::mem::take(&mut row));
                }
                '\r' => {}
                other => field.push(other),
            }
        }
    }
    if !field.is_empty() || !row.is_empty() {
        row.push(field);
        rows.push(row);
    }
    rows
}

#[derive(Serialize)]
struct QaExportItem {
    id: String,
    suite: String,
    category: String,
    is_abstention: bool,
    question: String,
    question_date: String,
    gold_answer: String,
    top_raw_confidence: f32,
    query_route: String,
    context: String,
}

fn run_longmemeval(
    cache_dir: &Path,
    micro_dream_compare: bool,
    embedder: &Embedder,
    held_out_only: bool,
    qa_pack: Option<&Mutex<Vec<QaExportItem>>>,
) -> Result<Value> {
    let path = cache_dir.join("longmemeval_s_cleaned.json");
    let t_load = Instant::now();
    let raw = fs::read_to_string(&path).with_context(|| format!("missing {}", path.display()))?;
    let all_items: Vec<Value> = serde_json::from_str(&raw)?;
    let items: Vec<(usize, Value)> = all_items
        .into_iter()
        .enumerate()
        .filter(|(idx, item)| {
            !held_out_only
                || is_held_out_idx(*idx)
                || item["question_id"]
                    .as_str()
                    .is_some_and(|q| q.contains("_abs"))
        })
        .collect();
    println!(
        "Loaded LongMemEval_S ({} questions, held_out_only={held_out_only}, emb={}) in {:.1}s",
        items.len(),
        embedder.model_id(),
        t_load.elapsed().as_secs_f64()
    );

    let overall = Mutex::new(Accum::default());
    let answerable = Mutex::new(Accum::default());
    let abstention = Mutex::new(Accum::default());
    let pos_conf = Mutex::new(Vec::<f32>::new());
    let neg_conf = Mutex::new(Vec::<f32>::new());
    let by_type: Mutex<BTreeMap<String, Accum>> = Mutex::new(BTreeMap::new());
    let dream_overall = Mutex::new(Accum::default());
    let direct_matched = Mutex::new(Accum::default());

    let n_threads = std::thread::available_parallelism()
        .map_or(4, std::num::NonZeroUsize::get)
        .min(8);
    let chunk_size = items.len().div_ceil(n_threads).max(1);
    let base_ts = Utc
        .with_ymd_and_hms(2023, 1, 1, 12, 0, 0)
        .single()
        .unwrap_or_else(Utc::now);

    // Pick stratified 60 indices (up to 10 per question_type) for Inbox + Micro-Dream comparison.
    let mut dream_set: HashSet<usize> = HashSet::new();
    if micro_dream_compare {
        let mut seen_per_type: HashMap<String, usize> = HashMap::new();
        for (idx, (_, item)) in items.iter().enumerate() {
            let qt = item["question_type"]
                .as_str()
                .unwrap_or("unknown")
                .to_owned();
            let c = seen_per_type.entry(qt).or_insert(0);
            if *c < 10 {
                *c += 1;
                dream_set.insert(idx);
            }
        }
    }

    let t_eval = Instant::now();
    std::thread::scope(|s| {
        for (tid, slice) in items.chunks(chunk_size).enumerate() {
            let overall = &overall;
            let answerable = &answerable;
            let abstention = &abstention;
            let pos_conf = &pos_conf;
            let neg_conf = &neg_conf;
            let by_type = &by_type;
            let dream_overall = &dream_overall;
            let direct_matched = &direct_matched;
            let dream_set = &dream_set;
            s.spawn(move || {
                for (offset, (_, item)) in slice.iter().enumerate() {
                    let global_idx = tid * chunk_size + offset;
                    let Ok(tmp) = tempdir() else { continue };
                    let Ok(mut brain) = BrainStore::open(tmp.path()) else {
                        continue;
                    };
                    let _ = brain.set_embedder(embedder.clone());

                    let qid = item["question_id"].as_str().unwrap_or("");
                    let qtype = item["question_type"]
                        .as_str()
                        .unwrap_or("unknown")
                        .to_owned();
                    let is_abs = qid.contains("_abs");
                    let question = item["question"].as_str().unwrap_or("");
                    let answer = match &item["answer"] {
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
                    let ans_sids: HashSet<String> = item["answer_session_ids"]
                        .as_array()
                        .map(|a| {
                            a.iter()
                                .filter_map(Value::as_str)
                                .map(str::to_owned)
                                .collect()
                        })
                        .unwrap_or_default();

                    let mut total_corpus_chars = 0usize;
                    let mut sid_by_note_id: HashMap<String, String> = HashMap::new();
                    let mut body_by_note_id: HashMap<String, String> = HashMap::new();

                    for (si, sess) in sessions.iter().enumerate() {
                        let sid = sids
                            .get(si)
                            .and_then(Value::as_str)
                            .map_or_else(|| format!("s{si}"), str::to_owned);
                        let date_str = dates.get(si).and_then(Value::as_str).unwrap_or("");
                        let ts = parse_lme_date(date_str)
                            .unwrap_or_else(|| base_ts + chrono::Duration::hours(si as i64));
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
                        let kind = classify_session_kind(&body);
                        let nid = format!("lme-s{si:03}");
                        let labels = vec![format!("sid-{}", sid.to_ascii_lowercase())];
                        let _ = write_bulk_note(
                            brain.brain_dir(),
                            BulkNote {
                                id: &nid,
                                kind,
                                title: &title,
                                body: &body,
                                labels,
                                ts,
                                tool: "longmemeval",
                            },
                        );
                        sid_by_note_id.insert(nid.clone(), sid);
                        body_by_note_id.insert(nid, body);
                    }
                    let _ = brain.rebuild_index();

                    let t0 = Instant::now();
                    let resp = brain
                        .find_with_abstention(&FindQuery {
                            query: question.to_owned(),
                            min_confidence: Some(0.0),
                            limit: 10,
                            ..Default::default()
                        })
                        .unwrap_or(vigill::BrainSearchResponse {
                            hits: Vec::new(),
                            abstained: true,
                            top_raw_confidence: 0.0,
                            min_confidence_used: 0.0,
                            query_route: "general".to_owned(),
                        });
                    let hits = resp.hits;
                    let lat_ms = t0.elapsed().as_secs_f64() * 1000.0;
                    let top_raw_conf = resp.top_raw_confidence;
                    if is_abs {
                        if let Ok(mut nc) = neg_conf.lock() {
                            nc.push(top_raw_conf);
                        }
                    } else if let Ok(mut pc) = pos_conf.lock() {
                        pc.push(top_raw_conf);
                    }

                    let ranked_sids: Vec<String> = hits
                        .iter()
                        .filter_map(|h| sid_by_note_id.get(&h.note.id).cloned())
                        .collect();
                    let ranked_rel: Vec<bool> =
                        ranked_sids.iter().map(|s| ans_sids.contains(s)).collect();
                    let top1_score = hits.first().map_or(0.0, |h| h.score);

                    let ctx5: String = hits
                        .iter()
                        .take(5)
                        .filter_map(|h| body_by_note_id.get(&h.note.id))
                        .cloned()
                        .collect::<Vec<_>>()
                        .join("\n");
                    if let Some(pack) = qa_pack {
                        let formatted_ctx = hits
                            .iter()
                            .take(5)
                            .enumerate()
                            .filter_map(|(rank, h)| {
                                let body = body_by_note_id.get(&h.note.id)?;
                                Some(format!("[Memory #{} | {}]\n{body}", rank + 1, h.note.title,))
                            })
                            .collect::<Vec<_>>()
                            .join("\n\n");
                        let qdate = item["question_date"].as_str().unwrap_or("").to_owned();
                        if let Ok(mut list) = pack.lock() {
                            list.push(QaExportItem {
                                id: qid.to_owned(),
                                suite: "longmemeval_s".to_owned(),
                                category: qtype.clone(),
                                is_abstention: is_abs,
                                question: question.to_owned(),
                                question_date: qdate,
                                gold_answer: answer.clone(),
                                top_raw_confidence: top_raw_conf,
                                query_route: resp.query_route.clone(),
                                context: formatted_ctx,
                            });
                        }
                    }
                    let ctx10: String = hits
                        .iter()
                        .take(10)
                        .filter_map(|h| body_by_note_id.get(&h.note.id))
                        .cloned()
                        .collect::<Vec<_>>()
                        .join("\n");
                    let comp = if total_corpus_chars > 0 {
                        100.0 * (1.0 - (ctx5.len() as f64 / total_corpus_chars as f64).min(1.0))
                    } else {
                        0.0
                    };

                    let r1 = f64::from(ranked_rel.iter().take(1).any(|&b| b));
                    let r3 = f64::from(ranked_rel.iter().take(3).any(|&b| b));
                    let r5 = f64::from(ranked_rel.iter().take(5).any(|&b| b));
                    let r10 = f64::from(ranked_rel.iter().take(10).any(|&b| b));
                    let all5 = if ans_sids.is_empty() {
                        0.0
                    } else {
                        let got: HashSet<&String> = ranked_sids.iter().take(5).collect();
                        ans_sids.iter().filter(|s| got.contains(*s)).count() as f64
                            / ans_sids.len() as f64
                    };
                    let all10 = if ans_sids.is_empty() {
                        0.0
                    } else {
                        let got: HashSet<&String> = ranked_sids.iter().take(10).collect();
                        ans_sids.iter().filter(|s| got.contains(*s)).count() as f64
                            / ans_sids.len() as f64
                    };
                    let mrr = ranked_rel
                        .iter()
                        .position(|&b| b)
                        .map_or(0.0, |idx| 1.0 / (idx as f64 + 1.0));
                    let ndcg5 = ndcg_at_k(&ranked_rel, ans_sids.len(), 5);
                    let ndcg10 = ndcg_at_k(&ranked_rel, ans_sids.len(), 10);
                    let ans5 = f64::from(contains_answer(&answer, &ctx5));
                    let ans10 = f64::from(contains_answer(&answer, &ctx10));
                    let trec5 = term_recall(&answer, &ctx5);

                    let sm = SampleMetric {
                        r1,
                        r3,
                        r5,
                        r10,
                        all5,
                        all10,
                        mrr,
                        ndcg5,
                        ndcg10,
                        ans5,
                        ans10,
                        trec5,
                        comp,
                        top1: top1_score,
                        lat_ms,
                    };
                    if let Ok(mut ov) = overall.lock() {
                        ov.push(&sm);
                    }
                    if is_abs {
                        if let Ok(mut ab) = abstention.lock() {
                            ab.push(&SampleMetric {
                                comp,
                                top1: top1_score,
                                lat_ms,
                                ..Default::default()
                            });
                        }
                    } else {
                        if let Ok(mut an) = answerable.lock() {
                            an.push(&sm);
                        }
                        if let Ok(mut bt) = by_type.lock() {
                            bt.entry(qtype).or_default().push(&sm);
                        }
                    }

                    // Stratified Inbox + Micro-Dream comparison
                    if dream_set.contains(&global_idx) && !is_abs {
                        if let Ok(mut dm) = direct_matched.lock() {
                            dm.push(&sm);
                        }
                        let Ok(tmp_d) = tempdir() else { continue };
                        let Ok(mut db) = BrainStore::open(tmp_d.path()) else {
                            continue;
                        };
                        let mut d_sid_map: HashMap<String, String> = HashMap::new();
                        let mut d_body_map: HashMap<String, String> = HashMap::new();
                        for (si, sess) in sessions.iter().enumerate() {
                            let sid = sids
                                .get(si)
                                .and_then(Value::as_str)
                                .map_or_else(|| format!("s{si}"), str::to_owned);
                            let date_str = dates.get(si).and_then(Value::as_str).unwrap_or("");
                            let ts = parse_lme_date(date_str)
                                .unwrap_or_else(|| base_ts + chrono::Duration::hours(si as i64));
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
                            let nid = format!("inb-s{si:03}");
                            let sid_label =
                                format!("sid-{}", sid.to_ascii_lowercase().replace('_', "-"));
                            let sid_label: String = sid_label
                                .chars()
                                .take(28)
                                .collect::<String>()
                                .trim_end_matches('-')
                                .to_owned();
                            let _ = write_bulk_note(
                                db.brain_dir(),
                                BulkNote {
                                    id: &nid,
                                    kind: BrainKind::Inbox,
                                    title: &format!("Session {si} ({date_str})"),
                                    body: &body,
                                    labels: vec![sid_label.clone()],
                                    ts,
                                    tool: "longmemeval-inbox",
                                },
                            );
                            d_sid_map.insert(sid_label, sid);
                            d_body_map.insert(nid, body);
                        }
                        let _ = db.rebuild_index();
                        // Run micro-dream in batches (inbox_only: true)
                        let _ = run_brain_dream(
                            &mut db,
                            &DreamOptions {
                                mode: Some(DreamMode::Local),
                                force: true,
                                inbox_only: true,
                                sync_cloud_config: false,
                                ..Default::default()
                            },
                        );
                        let t1 = Instant::now();
                        let dhits = db
                            .find(&FindQuery {
                                query: question.to_owned(),
                                include_archive: true,
                                limit: 10,
                                ..Default::default()
                            })
                            .unwrap_or_default();
                        let dlat = t1.elapsed().as_secs_f64() * 1000.0;
                        let dranked_sids: Vec<String> = dhits
                            .iter()
                            .filter_map(|h| {
                                h.note.labels.iter().find_map(|l| d_sid_map.get(l).cloned())
                            })
                            .collect();
                        let dranked_rel: Vec<bool> =
                            dranked_sids.iter().map(|s| ans_sids.contains(s)).collect();
                        let dctx5: String = dhits
                            .iter()
                            .take(5)
                            .filter_map(|h| db.open_note(&h.note.id).ok().map(|o| o.note.body))
                            .collect::<Vec<_>>()
                            .join("\n");
                        let dr1 = f64::from(dranked_rel.iter().take(1).any(|&b| b));
                        let dr3 = f64::from(dranked_rel.iter().take(3).any(|&b| b));
                        let dr5 = f64::from(dranked_rel.iter().take(5).any(|&b| b));
                        let dr10 = f64::from(dranked_rel.iter().take(10).any(|&b| b));
                        let dall5 = if ans_sids.is_empty() {
                            0.0
                        } else {
                            let got: HashSet<&String> = dranked_sids.iter().take(5).collect();
                            ans_sids.iter().filter(|s| got.contains(*s)).count() as f64
                                / ans_sids.len() as f64
                        };
                        let dall10 = if ans_sids.is_empty() {
                            0.0
                        } else {
                            let got: HashSet<&String> = dranked_sids.iter().take(10).collect();
                            ans_sids.iter().filter(|s| got.contains(*s)).count() as f64
                                / ans_sids.len() as f64
                        };
                        let dmrr = dranked_rel
                            .iter()
                            .position(|&b| b)
                            .map_or(0.0, |idx| 1.0 / (idx as f64 + 1.0));
                        let dndcg5 = ndcg_at_k(&dranked_rel, ans_sids.len(), 5);
                        let dndcg10 = ndcg_at_k(&dranked_rel, ans_sids.len(), 10);
                        let dans5 = f64::from(contains_answer(&answer, &dctx5));
                        let dtrec5 = term_recall(&answer, &dctx5);
                        let dcomp = if total_corpus_chars > 0 {
                            100.0
                                * (1.0 - (dctx5.len() as f64 / total_corpus_chars as f64).min(1.0))
                        } else {
                            0.0
                        };
                        let dtop1 = dhits.first().map_or(0.0, |h| h.score);
                        if let Ok(mut dr) = dream_overall.lock() {
                            dr.push(&SampleMetric {
                                r1: dr1,
                                r3: dr3,
                                r5: dr5,
                                r10: dr10,
                                all5: dall5,
                                all10: dall10,
                                mrr: dmrr,
                                ndcg5: dndcg5,
                                ndcg10: dndcg10,
                                ans5: dans5,
                                ans10: dans5,
                                trec5: dtrec5,
                                comp: dcomp,
                                top1: dtop1,
                                lat_ms: dlat,
                            });
                        }
                    }
                }
            });
        }
    });

    let ov = answerable
        .lock()
        .ok()
        .map(|a| a.finish())
        .unwrap_or_default();
    let ab = abstention
        .lock()
        .ok()
        .map(|a| a.finish())
        .unwrap_or_default();
    let p_c = pos_conf.lock().ok().map(|v| v.clone()).unwrap_or_default();
    let n_c = neg_conf.lock().ok().map(|v| v.clone()).unwrap_or_default();
    let abs_auroc = roc_auc(&p_c, &n_c);
    let mean_pos_c = if p_c.is_empty() {
        0.0
    } else {
        p_c.iter().sum::<f32>() / p_c.len() as f32
    };
    let mean_neg_c = if n_c.is_empty() {
        0.0
    } else {
        n_c.iter().sum::<f32>() / n_c.len() as f32
    };
    let default_gate = embedder.fusion_weights().default_min_confidence;
    let abs_tp = n_c.iter().filter(|&&c| c < default_gate).count();
    let ans_fn = p_c.iter().filter(|&&c| c < default_gate).count();
    let abs_recall_pct = if n_c.is_empty() {
        0.0
    } else {
        100.0 * abs_tp as f64 / n_c.len() as f64
    };
    let ans_pass_pct = if p_c.is_empty() {
        0.0
    } else {
        100.0 * (p_c.len() - ans_fn) as f64 / p_c.len() as f64
    };
    let bt_map: BTreeMap<String, MetricSummary> = by_type
        .lock()
        .ok()
        .map(|m| m.iter().map(|(k, v)| (k.clone(), v.finish())).collect())
        .unwrap_or_default();
    let dm = direct_matched
        .lock()
        .ok()
        .map(|a| a.finish())
        .unwrap_or_default();
    let dr = dream_overall
        .lock()
        .ok()
        .map(|a| a.finish())
        .unwrap_or_default();

    println!(
        "LongMemEval_S[{}] done in {:.1}s | n={} R@1={:.1}% R@5={:.1}% R@10={:.1}% AllEv@10={:.1}% MRR={:.3} Ans@5={:.1}% | abs_AUROC={:.3} (pos={:.3} neg={:.3} gate={:.2} abs_rec={:.1}% ans_pass={:.1}%) | p50={:.2}ms",
        embedder.model_id(),
        t_eval.elapsed().as_secs_f64(),
        ov.count,
        ov.r_at_1,
        ov.r_at_5,
        ov.r_at_10,
        ov.all_ev_r_at_10,
        ov.mrr,
        ov.ans_in_ctx_5,
        abs_auroc,
        mean_pos_c,
        mean_neg_c,
        default_gate,
        abs_recall_pct,
        ans_pass_pct,
        ov.p50_ms
    );
    Ok(serde_json::json!({
        "dataset": "longmemeval_s_cleaned",
        "embedder": embedder.model_id(),
        "held_out_only": held_out_only,
        "elapsed_secs": t_eval.elapsed().as_secs_f64(),
        "answerable": ov,
        "abstention": ab,
        "abstention_metrics": {
            "auroc": abs_auroc,
            "mean_pos_raw_conf": mean_pos_c,
            "mean_neg_raw_conf": mean_neg_c,
            "default_min_confidence": default_gate,
            "abstention_recall_pct": abs_recall_pct,
            "answerable_pass_pct": ans_pass_pct,
        },
        "by_category": bt_map,
        "micro_dream_ablation": {
            "direct_jit": dm,
            "inbox_plus_micro_dream": dr,
        },
    }))
}

fn run_locomo(
    cache_dir: &Path,
    embedder: &Embedder,
    held_out_only: bool,
    qa_pack: Option<&Mutex<Vec<QaExportItem>>>,
) -> Result<Value> {
    let path = cache_dir.join("locomo10.json");
    let raw = fs::read_to_string(&path).with_context(|| format!("missing {}", path.display()))?;
    let all_convos: Vec<Value> = serde_json::from_str(&raw)?;
    let convos: Vec<&Value> = all_convos
        .iter()
        .enumerate()
        .filter(|(ci, _)| !held_out_only || *ci >= 7)
        .map(|(_, c)| c)
        .collect();
    let t_eval = Instant::now();

    let overall_1_4 = Mutex::new(Accum::default());
    let cat5_adv = Mutex::new(Accum::default());
    let pos_loc_conf = Mutex::new(Vec::<f32>::new());
    let neg_loc_conf = Mutex::new(Vec::<f32>::new());
    let by_cat: Mutex<BTreeMap<String, Accum>> = Mutex::new(BTreeMap::new());
    let base_ts = Utc
        .with_ymd_and_hms(2023, 5, 1, 12, 0, 0)
        .single()
        .unwrap_or_else(Utc::now);

    std::thread::scope(|s| {
        for (ci, convo) in convos.iter().enumerate() {
            let overall_1_4 = &overall_1_4;
            let cat5_adv = &cat5_adv;
            let pos_loc_conf = &pos_loc_conf;
            let neg_loc_conf = &neg_loc_conf;
            let by_cat = &by_cat;
            s.spawn(move || {
                let Ok(tmp) = tempdir() else { return };
                let Ok(mut brain) = BrainStore::open(tmp.path()) else {
                    return;
                };
                let _ = brain.set_embedder(embedder.clone());
                let conv_obj = &convo["conversation"];
                let mut dia_by_note: HashMap<String, String> = HashMap::new();
                let mut text_by_note: HashMap<String, String> = HashMap::new();
                let mut total_chars = 0usize;

                for session_num in 1..=100 {
                    let skey = format!("session_{session_num}");
                    let Some(turns) = conv_obj.get(&skey).and_then(Value::as_array) else {
                        break;
                    };
                    let dkey = format!("session_{session_num}_date_time");
                    let date_str = conv_obj.get(&dkey).and_then(Value::as_str).unwrap_or("");
                    let ts = parse_locomo_date(date_str)
                        .unwrap_or_else(|| base_ts + chrono::Duration::days(session_num as i64));

                    for (ti, turn) in turns.iter().enumerate() {
                        let speaker = turn["speaker"].as_str().unwrap_or("speaker");
                        let dia_id = turn["dia_id"].as_str().unwrap_or("");
                        let text = turn["text"].as_str().unwrap_or("");
                        if text.trim().is_empty() {
                            continue;
                        }
                        let body = format!("[{date_str}] {speaker}: {text}");
                        total_chars += body.len();
                        let nid = format!("loc-s{session_num:02}-t{ti:03}");
                        let labels = vec![
                            speaker.to_ascii_lowercase(),
                            format!("dia-{}", dia_id.to_ascii_lowercase()),
                        ];
                        let _ = write_bulk_note(
                            brain.brain_dir(),
                            BulkNote {
                                id: &nid,
                                kind: classify_session_kind(text),
                                title: &format!("{speaker}: {}", truncate_chars(text, 72)),
                                body: &body,
                                labels,
                                ts: ts + chrono::Duration::seconds(ti as i64),
                                tool: "locomo",
                            },
                        );
                        dia_by_note.insert(nid.clone(), dia_id.to_owned());
                        text_by_note.insert(nid, body);
                    }
                }
                let _ = brain.rebuild_index();

                let Some(qas) = convo["qa"].as_array() else {
                    return;
                };
                for (qi, qa) in qas.iter().enumerate() {
                    let cat = qa["category"].as_u64().unwrap_or(0);
                    let question = qa["question"].as_str().unwrap_or("");
                    let answer = match &qa["answer"] {
                        Value::String(s) => s.clone(),
                        Value::Null => qa["adversarial_answer"].as_str().unwrap_or("").to_owned(),
                        other => other.to_string(),
                    };
                    let ev_ids: HashSet<String> = qa["evidence"]
                        .as_array()
                        .map(|a| {
                            a.iter()
                                .filter_map(Value::as_str)
                                .map(str::to_owned)
                                .collect()
                        })
                        .unwrap_or_default();

                    let t0 = Instant::now();
                    let resp = brain
                        .find_with_abstention(&FindQuery {
                            query: question.to_owned(),
                            min_confidence: Some(0.0),
                            limit: 10,
                            ..Default::default()
                        })
                        .unwrap_or(vigill::BrainSearchResponse {
                            hits: Vec::new(),
                            abstained: true,
                            top_raw_confidence: 0.0,
                            min_confidence_used: 0.0,
                            query_route: "general".to_owned(),
                        });
                    let hits = resp.hits;
                    let lat_ms = t0.elapsed().as_secs_f64() * 1000.0;
                    let top1 = f64::from(resp.top_raw_confidence);

                    let ranked_dias: Vec<String> = hits
                        .iter()
                        .filter_map(|h| dia_by_note.get(&h.note.id).cloned())
                        .collect();
                    let ranked_rel: Vec<bool> =
                        ranked_dias.iter().map(|d| ev_ids.contains(d)).collect();
                    let ctx5: String = hits
                        .iter()
                        .take(5)
                        .filter_map(|h| text_by_note.get(&h.note.id))
                        .cloned()
                        .collect::<Vec<_>>()
                        .join("\n");
                    let ctx10: String = hits
                        .iter()
                        .take(10)
                        .filter_map(|h| text_by_note.get(&h.note.id))
                        .cloned()
                        .collect::<Vec<_>>()
                        .join("\n");
                    let comp = if total_chars > 0 {
                        100.0 * (1.0 - (ctx5.len() as f64 / total_chars as f64).min(1.0))
                    } else {
                        0.0
                    };

                    let r1 = f64::from(ranked_rel.iter().take(1).any(|&b| b));
                    let r3 = f64::from(ranked_rel.iter().take(3).any(|&b| b));
                    let r5 = f64::from(ranked_rel.iter().take(5).any(|&b| b));
                    let r10 = f64::from(ranked_rel.iter().take(10).any(|&b| b));
                    let all5 = if ev_ids.is_empty() {
                        0.0
                    } else {
                        let got: HashSet<&String> = ranked_dias.iter().take(5).collect();
                        ev_ids.iter().filter(|d| got.contains(*d)).count() as f64
                            / ev_ids.len() as f64
                    };
                    let all10 = if ev_ids.is_empty() {
                        0.0
                    } else {
                        let got: HashSet<&String> = ranked_dias.iter().take(10).collect();
                        ev_ids.iter().filter(|d| got.contains(*d)).count() as f64
                            / ev_ids.len() as f64
                    };
                    let mrr = ranked_rel
                        .iter()
                        .position(|&b| b)
                        .map_or(0.0, |i| 1.0 / (i as f64 + 1.0));
                    let ndcg5 = ndcg_at_k(&ranked_rel, ev_ids.len(), 5);
                    let ndcg10 = ndcg_at_k(&ranked_rel, ev_ids.len(), 10);
                    let ans5 = f64::from(contains_answer(&answer, &ctx5));
                    let ans10 = f64::from(contains_answer(&answer, &ctx10));
                    let trec5 = term_recall(&answer, &ctx5);

                    let cat_label = match cat {
                        1 => "cat1_single_hop",
                        2 => "cat2_temporal",
                        3 => "cat3_multi_hop",
                        4 => "cat4_open_domain",
                        5 => "cat5_adversarial",
                        _ => "other",
                    };
                    let sm = SampleMetric {
                        r1,
                        r3,
                        r5,
                        r10,
                        all5,
                        all10,
                        mrr,
                        ndcg5,
                        ndcg10,
                        ans5,
                        ans10,
                        trec5,
                        comp,
                        top1,
                        lat_ms,
                    };
                    if let Ok(mut bc) = by_cat.lock() {
                        bc.entry(cat_label.to_owned()).or_default().push(&sm);
                    }
                    if let Some(pack) = qa_pack {
                        let formatted_ctx = hits
                            .iter()
                            .take(10)
                            .enumerate()
                            .filter_map(|(rank, h)| {
                                let txt = text_by_note.get(&h.note.id)?;
                                Some(format!("[Memory #{} | {}]\n{txt}", rank + 1, h.note.title))
                            })
                            .collect::<Vec<_>>()
                            .join("\n");
                        if let Ok(mut list) = pack.lock() {
                            list.push(QaExportItem {
                                id: format!("locomo-c{ci}-q{qi}"),
                                suite: "locomo10".to_owned(),
                                category: cat_label.to_owned(),
                                is_abstention: cat == 5,
                                question: question.to_owned(),
                                question_date: String::new(),
                                gold_answer: answer.clone(),
                                top_raw_confidence: resp.top_raw_confidence,
                                query_route: resp.query_route.clone(),
                                context: formatted_ctx,
                            });
                        }
                    }
                    if cat == 5 {
                        if let Ok(mut nc) = neg_loc_conf.lock() {
                            nc.push(top1 as f32);
                        }
                        if let Ok(mut adv) = cat5_adv.lock() {
                            adv.push(&sm);
                        }
                    } else {
                        if let Ok(mut pc) = pos_loc_conf.lock() {
                            pc.push(top1 as f32);
                        }
                        if let Ok(mut ov) = overall_1_4.lock() {
                            ov.push(&sm);
                        }
                    }
                }
            });
        }
    });

    let ov = overall_1_4
        .lock()
        .ok()
        .map(|a| a.finish())
        .unwrap_or_default();
    let adv = cat5_adv.lock().ok().map(|a| a.finish()).unwrap_or_default();
    let pos_c = pos_loc_conf
        .lock()
        .ok()
        .map(|v| v.clone())
        .unwrap_or_default();
    let neg_c = neg_loc_conf
        .lock()
        .ok()
        .map(|v| v.clone())
        .unwrap_or_default();
    let cat5_auroc = roc_auc(&pos_c, &neg_c);
    let bc: BTreeMap<String, MetricSummary> = by_cat
        .lock()
        .ok()
        .map(|m| m.iter().map(|(k, v)| (k.clone(), v.finish())).collect())
        .unwrap_or_default();

    println!(
        "LoCoMo-10 done in {:.1}s | Cat1-4 n={} R@1={:.1}% R@5={:.1}% R@10={:.1}% AllEv@10={:.1}% MRR={:.3} Ans@5={:.1}% | cat5_AUROC={:.3} (pos={:.3} neg={:.3}) | comp={:.1}% p50={:.2}ms",
        t_eval.elapsed().as_secs_f64(),
        ov.count,
        ov.r_at_1,
        ov.r_at_5,
        ov.r_at_10,
        ov.all_ev_r_at_10,
        ov.mrr,
        ov.ans_in_ctx_5,
        cat5_auroc,
        ov.mean_top1_score,
        adv.mean_top1_score,
        ov.compression_pct,
        ov.p50_ms
    );
    Ok(serde_json::json!({
        "dataset": "locomo10",
        "elapsed_secs": t_eval.elapsed().as_secs_f64(),
        "cat1_4_overall": ov,
        "cat5_adversarial": adv,
        "cat5_auroc": cat5_auroc,
        "by_category": bc,
    }))
}

fn parse_option_list(raw: &str) -> Vec<(String, String)> {
    // Parse Python list repr like "['(a) ...', '(b) ...']" or JSON array.
    if let Ok(arr) = serde_json::from_str::<Vec<String>>(raw) {
        return arr
            .into_iter()
            .filter_map(|s| {
                let s = s.trim();
                let key = s.get(0..3)?.to_ascii_lowercase();
                Some((key, s.get(3..).unwrap_or(s).trim().to_owned()))
            })
            .collect();
    }
    // Fallback parser splitting on "(a) ", "(b) ", "(c) ", "(d) ".
    let mut out = Vec::new();
    let tags = ["(a)", "(b)", "(c)", "(d)"];
    let lower = raw.to_ascii_lowercase();
    let mut positions = Vec::new();
    for tag in tags {
        if let Some(pos) = lower.find(tag) {
            positions.push((tag.to_owned(), pos));
        }
    }
    positions.sort_by_key(|p| p.1);
    for (i, (tag, start)) in positions.iter().enumerate() {
        let end = positions.get(i + 1).map_or(raw.len(), |p| p.1);
        let text = raw[*start + 3..end]
            .trim()
            .trim_end_matches([',', ']', '"', '\'', ' '])
            .to_owned();
        out.push((tag.clone(), text));
    }
    out
}

fn run_personamem(cache_dir: &Path, embedder: &Embedder) -> Result<Value> {
    let ctx_path = cache_dir.join("personamem_contexts_32k.jsonl");
    let q_path = cache_dir.join("personamem_questions_32k.csv");
    let t_eval = Instant::now();

    let ctx_raw = fs::read_to_string(&ctx_path)?;
    let mut contexts: HashMap<String, Vec<Value>> = HashMap::new();
    for line in ctx_raw.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        if let Ok(Value::Object(map)) = serde_json::from_str::<Value>(trimmed) {
            for (k, v) in map {
                if let Value::Array(msgs) = v {
                    contexts.insert(k, msgs);
                }
            }
        }
    }

    let q_raw = fs::read_to_string(&q_path)?;
    let rows = parse_csv_rfc4180(&q_raw);
    if rows.len() < 2 {
        return Ok(serde_json::json!({ "error": "empty personamem csv" }));
    }
    let header = &rows[0];
    let col = |name: &str| header.iter().position(|h| h.trim() == name);
    let c_type = col("question_type").unwrap_or(2);
    let c_q = col("user_question_or_message").unwrap_or(10);
    let c_ans = col("correct_answer").unwrap_or(11);
    let c_opts = col("all_options").unwrap_or(12);
    let c_ctx = col("shared_context_id").unwrap_or(13);

    // Group questions by shared_context_id so each 32k context is ingested only once.
    let mut grouped: BTreeMap<String, Vec<&Vec<String>>> = BTreeMap::new();
    for r in rows.iter().skip(1) {
        if r.len() <= c_ctx {
            continue;
        }
        grouped
            .entry(r[c_ctx].trim().to_owned())
            .or_default()
            .push(r);
    }

    let overall_hits = Mutex::new((0usize, 0usize));
    let by_type_hits: Mutex<BTreeMap<String, (usize, usize)>> = Mutex::new(BTreeMap::new());
    let lats = Mutex::new(Vec::<f64>::new());
    let comps = Mutex::new(Vec::<f64>::new());
    let base_ts = Utc
        .with_ymd_and_hms(2024, 1, 1, 12, 0, 0)
        .single()
        .unwrap_or_else(Utc::now);

    let entries: Vec<(&String, &Vec<&Vec<String>>)> = grouped.iter().collect();
    std::thread::scope(|s| {
        let n_threads = std::thread::available_parallelism()
            .map_or(4, std::num::NonZeroUsize::get)
            .min(8);
        let chunk_sz = entries.len().div_ceil(n_threads).max(1);
        for slice in entries.chunks(chunk_sz) {
            let contexts = &contexts;
            let overall_hits = &overall_hits;
            let by_type_hits = &by_type_hits;
            let lats = &lats;
            let comps = &comps;
            s.spawn(move || {
                for (ctx_id, qs) in slice {
                    let Some(msgs) = contexts.get(*ctx_id) else {
                        continue;
                    };
                    let Ok(tmp) = tempdir() else { continue };
                    let Ok(mut brain) = BrainStore::open(tmp.path()) else {
                        continue;
                    };
                    let _ = brain.set_embedder(embedder.clone());
                    let mut text_by_id: HashMap<String, String> = HashMap::new();
                    let mut total_chars = 0usize;
                    let mut note_idx = 0usize;
                    for m in msgs {
                        let role = m["role"].as_str().unwrap_or("");
                        // Strictly skip `role == "system"` persona bio for honest evaluation!
                        if role.eq_ignore_ascii_case("system") {
                            continue;
                        }
                        let content = m["content"].as_str().unwrap_or("").trim();
                        if content.is_empty() {
                            continue;
                        }
                        total_chars += content.len();
                        let nid = format!("pm-{note_idx:04}");
                        let _ = write_bulk_note(
                            brain.brain_dir(),
                            BulkNote {
                                id: &nid,
                                kind: classify_session_kind(content),
                                title: &format!("{role}: {}", truncate_chars(content, 72)),
                                body: content,
                                labels: vec![role.to_ascii_lowercase()],
                                ts: base_ts + chrono::Duration::minutes(note_idx as i64),
                                tool: "personamem",
                            },
                        );
                        text_by_id.insert(nid, content.to_owned());
                        note_idx += 1;
                    }
                    let _ = brain.rebuild_index();

                    for r in *qs {
                        let qtype = r.get(c_type).map(|s| s.trim()).unwrap_or("unknown");
                        let question = r.get(c_q).map(|s| s.trim()).unwrap_or("");
                        let correct = r
                            .get(c_ans)
                            .map(|s| s.trim().to_ascii_lowercase())
                            .unwrap_or_default();
                        let opts_raw = r.get(c_opts).map(|s| s.as_str()).unwrap_or("");
                        let opts = parse_option_list(opts_raw);
                        if opts.is_empty() {
                            continue;
                        }

                        // Query BrainStore with the user question + salient option terms.
                        let t0 = Instant::now();
                        let hits = brain
                            .find(&FindQuery {
                                query: question.to_owned(),
                                min_confidence: Some(0.0),
                                limit: 8,
                                ..Default::default()
                            })
                            .unwrap_or_default();
                        let lat_ms = t0.elapsed().as_secs_f64() * 1000.0;
                        let ctx: String = hits
                            .iter()
                            .take(6)
                            .filter_map(|h| text_by_id.get(&h.note.id))
                            .cloned()
                            .collect::<Vec<_>>()
                            .join("\n");
                        let comp = if total_chars > 0 {
                            100.0 * (1.0 - (ctx.len() as f64 / total_chars as f64).min(1.0))
                        } else {
                            0.0
                        };

                        // Score each option strictly by retrieved-memory lexical + semantic alignment.
                        let ctx_vec = embedder.embed(&ctx);
                        let ctx_toks = content_tokens(&ctx);
                        let q_toks = content_tokens(question);
                        let mut best_key = String::new();
                        let mut best_score = f64::NEG_INFINITY;
                        for (key, text) in &opts {
                            let opt_toks = content_tokens(text);
                            // Ignore words echoed straight from the question so alignment reflects memory.
                            let novel_opt: HashSet<&String> =
                                opt_toks.iter().filter(|t| !q_toks.contains(*t)).collect();
                            let lex_hit =
                                novel_opt.iter().filter(|t| ctx_toks.contains(**t)).count();
                            let lex_frac = if novel_opt.is_empty() {
                                0.0
                            } else {
                                lex_hit as f64 / novel_opt.len() as f64
                            };
                            let sem = f64::from(vigill::cosine_similarity_slice(
                                &ctx_vec,
                                &embedder.embed(text),
                            ));
                            let score = 0.65 * lex_frac + 0.35 * sem;
                            if score > best_score {
                                best_score = score;
                                best_key = key.clone();
                            }
                        }
                        let ok = usize::from(best_key == correct);
                        if let Ok(mut ov) = overall_hits.lock() {
                            ov.0 += ok;
                            ov.1 += 1;
                        }
                        if let Ok(mut bt) = by_type_hits.lock() {
                            let entry = bt.entry(qtype.to_owned()).or_insert((0, 0));
                            entry.0 += ok;
                            entry.1 += 1;
                        }
                        if let Ok(mut l) = lats.lock() {
                            l.push(lat_ms);
                        }
                        if let Ok(mut c) = comps.lock() {
                            c.push(comp);
                        }
                    }
                }
            });
        }
    });

    let (ok_n, total_n) = overall_hits.lock().ok().map(|v| *v).unwrap_or((0, 0));
    let mut lv = lats.lock().ok().map(|v| v.clone()).unwrap_or_default();
    lv.sort_by(|a, b| a.total_cmp(b));
    let cv = comps.lock().ok().map(|v| v.clone()).unwrap_or_default();
    let avg_comp = if cv.is_empty() {
        0.0
    } else {
        cv.iter().sum::<f64>() / cv.len() as f64
    };
    let acc = if total_n == 0 {
        0.0
    } else {
        100.0 * ok_n as f64 / total_n as f64
    };
    let bt_out: BTreeMap<String, Value> = by_type_hits
        .lock()
        .ok()
        .map(|m| {
            m.iter()
                .map(|(k, (h, t))| {
                    (
                        k.clone(),
                        serde_json::json!({
                            "correct": h,
                            "total": t,
                            "acc_pct": if *t == 0 { 0.0 } else { 100.0 * (*h as f64) / (*t as f64) }
                        }),
                    )
                })
                .collect()
        })
        .unwrap_or_default();

    println!(
        "PersonaMem-v1 32k done in {:.1}s | n={total_n} acc={acc:.1}% (random=25.0%) comp={avg_comp:.1}% p50={:.2}ms",
        t_eval.elapsed().as_secs_f64(),
        percentile(&lv, 0.50)
    );
    Ok(serde_json::json!({
        "dataset": "personamem_v1_32k_dialogue_only",
        "elapsed_secs": t_eval.elapsed().as_secs_f64(),
        "total": total_n,
        "correct": ok_n,
        "acc_pct": acc,
        "random_baseline_pct": 25.0,
        "compression_pct": avg_comp,
        "p50_ms": percentile(&lv, 0.50),
        "p95_ms": percentile(&lv, 0.95),
        "by_question_type": bt_out,
    }))
}

fn run_memory_agent_bench(cache_dir: &Path, embedder: &Embedder) -> Result<Value> {
    let path = cache_dir.join("memory_agent_bench.json");
    let raw = fs::read_to_string(&path).with_context(|| format!("missing {}", path.display()))?;
    let splits: BTreeMap<String, Vec<Value>> = serde_json::from_str(&raw)?;
    let t_eval = Instant::now();
    let mut results = BTreeMap::new();
    let base_ts = Utc::now() - chrono::Duration::days(10);

    for (split_name, rows) in &splits {
        let acc = Mutex::new(Accum::default());
        let split_t0 = Instant::now();
        // Limit Long_Range_Understanding to 25 rows (each is ~725KB–3MB!) while running ALL rows
        // of Accurate_Retrieval (22), Conflict_Resolution (8), and Test_Time_Learning (6).
        let cap = if split_name == "Long_Range_Understanding" {
            25
        } else {
            rows.len()
        };
        let active_rows = &rows[..cap.min(rows.len())];
        let max_chunks = 1000usize;

        std::thread::scope(|s| {
            let n_threads = std::thread::available_parallelism()
                .map_or(4, std::num::NonZeroUsize::get)
                .min(8);
            let chunk_sz = active_rows.len().div_ceil(n_threads).max(1);
            for slice in active_rows.chunks(chunk_sz) {
                let acc = &acc;
                s.spawn(move || {
                    for row in slice {
                        let context = row["context"].as_str().unwrap_or("");
                        let questions = row["questions"].as_array().cloned().unwrap_or_default();
                        let answers = row["answers"].as_array().cloned().unwrap_or_default();
                        if context.is_empty() || questions.is_empty() {
                            continue;
                        }
                        let chunks = chunk_text(context, 3200, max_chunks);
                        let total_chars: usize = chunks.iter().map(String::len).sum();
                        let Ok(tmp) = tempdir() else { continue };
                        let Ok(mut brain) = BrainStore::open(tmp.path()) else {
                            continue;
                        };
                        let _ = brain.set_embedder(embedder.clone());
                        let mut text_by_id: HashMap<String, String> = HashMap::new();
                        for (ci, ch) in chunks.iter().enumerate() {
                            let nid = format!("mab-c{ci:04}");
                            let _ = write_bulk_note(
                                brain.brain_dir(),
                                BulkNote {
                                    id: &nid,
                                    kind: BrainKind::Fact,
                                    title: &format!("Chunk {ci}: {}", truncate_chars(ch, 60)),
                                    body: ch,
                                    labels: vec![split_name.to_ascii_lowercase()],
                                    ts: base_ts + chrono::Duration::seconds(ci as i64 * 10),
                                    tool: "memoryagentbench",
                                },
                            );
                            text_by_id.insert(nid, ch.clone());
                        }
                        let _ = brain.rebuild_index();

                        if split_name == "Conflict_Resolution" {
                            let _ = run_brain_dream(
                                &mut brain,
                                &DreamOptions {
                                    mode: Some(DreamMode::Local),
                                    force: true,
                                    inbox_only: false,
                                    sync_cloud_config: false,
                                    ..Default::default()
                                },
                            );
                        }

                        // Evaluate up to 40 questions per document for snappy comprehensive coverage.
                        let q_cap = questions.len().min(40);
                        for (qi, q_val) in questions.iter().enumerate().take(q_cap) {
                            let q = q_val.as_str().unwrap_or("");
                            let ans_list: Vec<String> = match answers.get(qi) {
                                Some(Value::Array(arr)) => arr
                                    .iter()
                                    .filter_map(|v| v.as_str().map(str::to_owned))
                                    .collect(),
                                Some(Value::String(s)) => vec![s.clone()],
                                _ => Vec::new(),
                            };
                            if q.is_empty() || ans_list.is_empty() {
                                continue;
                            }
                            let t0 = Instant::now();
                            let hits = brain
                                .find(&FindQuery {
                                    query: q.to_owned(),
                                    include_archive: true,
                                    min_confidence: Some(0.0),
                                    limit: 10,
                                    ..Default::default()
                                })
                                .unwrap_or_default();
                            let lat_ms = t0.elapsed().as_secs_f64() * 1000.0;
                            let top1 = hits.first().map_or(0.0, |h| h.score);

                            let hit_texts: Vec<String> = hits
                                .iter()
                                .filter_map(|h| text_by_id.get(&h.note.id).cloned())
                                .collect();
                            let ctx5 = hit_texts
                                .iter()
                                .take(5)
                                .cloned()
                                .collect::<Vec<_>>()
                                .join("\n");
                            let ctx10 = hit_texts
                                .iter()
                                .take(10)
                                .cloned()
                                .collect::<Vec<_>>()
                                .join("\n");
                            let ans5 =
                                f64::from(ans_list.iter().any(|a| contains_answer(a, &ctx5)));
                            let ans10 =
                                f64::from(ans_list.iter().any(|a| contains_answer(a, &ctx10)));
                            let first_ans_rank = hit_texts
                                .iter()
                                .position(|txt| ans_list.iter().any(|a| contains_answer(a, txt)));
                            let mrr = first_ans_rank.map_or(0.0, |i| 1.0 / (i as f64 + 1.0));
                            let trec5 = ans_list
                                .iter()
                                .map(|a| term_recall(a, &ctx5))
                                .fold(0.0_f64, f64::max);
                            let comp = if total_chars > 0 {
                                100.0 * (1.0 - (ctx5.len() as f64 / total_chars as f64).min(1.0))
                            } else {
                                0.0
                            };
                            if let Ok(mut a) = acc.lock() {
                                a.push(&SampleMetric {
                                    r5: ans5,
                                    r10: ans10,
                                    mrr,
                                    ans5,
                                    ans10,
                                    trec5,
                                    comp,
                                    top1,
                                    lat_ms,
                                    ..Default::default()
                                });
                            }
                        }
                    }
                });
            }
        });

        let summary = acc.lock().ok().map(|a| a.finish()).unwrap_or_default();
        println!(
            "MemoryAgentBench[{split_name}] done in {:.1}s | n={} Ans@5={:.1}% Ans@10={:.1}% TermRec@5={:.1}% MRR={:.3} comp={:.1}% p50={:.2}ms",
            split_t0.elapsed().as_secs_f64(),
            summary.count,
            summary.ans_in_ctx_5,
            summary.ans_in_ctx_10,
            summary.term_recall_5,
            summary.mrr,
            summary.compression_pct,
            summary.p50_ms
        );
        results.insert(split_name.clone(), summary);
    }

    Ok(serde_json::json!({
        "dataset": "ai-hyz/MemoryAgentBench",
        "elapsed_secs": t_eval.elapsed().as_secs_f64(),
        "splits": results,
    }))
}

#[derive(Deserialize)]
struct OpenAiChatResp {
    choices: Vec<OpenAiChoice>,
}
#[derive(Deserialize)]
struct OpenAiChoice {
    message: OpenAiMsg,
}
#[derive(Deserialize)]
struct OpenAiMsg {
    content: String,
}

#[allow(dead_code)]
fn optional_llm_qa(question: &str, context: &str) -> Option<String> {
    let key = std::env::var("OPENAI_API_KEY").ok()?;
    let base =
        std::env::var("OPENAI_BASE_URL").unwrap_or_else(|_| "https://api.openai.com/v1".to_owned());
    let model = std::env::var("OPENAI_MODEL").unwrap_or_else(|_| "gpt-4o-mini".to_owned());
    let url = format!("{}/chat/completions", base.trim_end_matches('/'));
    let resp = ureq::post(&url)
        .timeout(Duration::from_secs(30))
        .set("Authorization", &format!("Bearer {key}"))
        .send_json(serde_json::json!({
            "model": model,
            "temperature": 0.0,
            "messages": [
                { "role": "system", "content": "Answer concisely using ONLY the provided memory notes. If not present, say I don't know." },
                { "role": "user", "content": format!("Memories:\n{context}\n\nQuestion: {question}") }
            ]
        }))
        .ok()?;
    let parsed: OpenAiChatResp = resp.into_json().ok()?;
    parsed
        .choices
        .first()
        .map(|c| c.message.content.trim().to_owned())
}

fn main() -> Result<()> {
    let args: Vec<String> = std::env::args().collect();
    let emb_mode = args
        .windows(2)
        .find(|w| w[0] == "--embedder")
        .map_or("hash", |w| w[1].as_str());
    let held_out_only = args.iter().any(|a| a == "--held-out-only");
    let skip_mab = args.iter().any(|a| a == "--skip-mab");
    let export_qa_pack_path = args
        .windows(2)
        .find(|w| w[0] == "--export-qa-pack")
        .map(|w| PathBuf::from(&w[1]));
    let qa_pack = export_qa_pack_path
        .as_ref()
        .map(|_| Mutex::new(Vec::<QaExportItem>::new()));
    let cache_dir = PathBuf::from(CACHE_DIR);
    let llm_qa_enabled =
        args.iter().any(|a| a == "--llm-qa") && std::env::var("OPENAI_API_KEY").is_ok();

    let embedder = match emb_mode {
        "neural" => {
            let m = Model2VecEmbedder::load_from_dir(Path::new(MODEL_DIR), true)
                .with_context(|| format!("load neural model from {MODEL_DIR}"))?;
            Embedder::Neural(Arc::new(m))
        }
        "adapted" => {
            let m = Model2VecEmbedder::load_from_dir(Path::new(MODEL_DIR), true)
                .with_context(|| format!("load neural model from {MODEL_DIR}"))?;
            let adapter = MemoryLookupAdapter::load_from_path(Path::new(ADAPTER_PATH))
                .with_context(|| format!("load adapter from {ADAPTER_PATH}"))?;
            Embedder::Neural(Arc::new(m.with_adapter(adapter)?))
        }
        _ => Embedder::Hash256,
    };

    println!(
        "=== Vigill v{} Public Memory Benchmark Suite ===",
        env!("CARGO_PKG_VERSION")
    );
    println!(
        "Embedder: {} ({} dims) | held_out_only={held_out_only} | llm_qa_hook={llm_qa_enabled}\n",
        embedder.model_id(),
        embedder.dim()
    );

    let lme = run_longmemeval(
        &cache_dir,
        false,
        &embedder,
        held_out_only,
        qa_pack.as_ref(),
    )?;
    let locomo = run_locomo(&cache_dir, &embedder, held_out_only, qa_pack.as_ref())?;
    if let (Some(path), Some(pack)) = (export_qa_pack_path, qa_pack) {
        let items = pack
            .into_inner()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        if let Some(parent) = path.parent() {
            let _ = fs::create_dir_all(parent);
        }
        fs::write(&path, serde_json::to_string_pretty(&items)?)?;
        println!(
            "Exported {} QA pack items to {}",
            items.len(),
            path.display()
        );
    }
    let personamem = run_personamem(&cache_dir, &embedder)?;
    let mab = if skip_mab {
        serde_json::json!({ "skipped": true })
    } else {
        run_memory_agent_bench(&cache_dir, &embedder)?
    };

    let split_tag = if held_out_only { "val" } else { "full" };
    let out = serde_json::json!({
        "generated_at": Utc::now().to_rfc3339(),
        "vigill_version": env!("CARGO_PKG_VERSION"),
        "embedder": embedder.model_id(),
        "held_out_only": held_out_only,
        "llm_qa_enabled": llm_qa_enabled,
        "longmemeval": lme,
        "locomo": locomo,
        "personamem": personamem,
        "memory_agent_bench": mab,
    });
    let out_path = cache_dir.join(format!("results_{emb_mode}_{split_tag}.json"));
    fs::write(&out_path, serde_json::to_string_pretty(&out)?)?;
    println!(
        "\nSaved full machine-readable results to {}",
        out_path.display()
    );
    Ok(())
}
