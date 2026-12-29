//! Pure-Rust balanced multi-domain contrastive fine-tuner for Vigill's low-rank memory-lookup
//! adapter (`VMA1` / `mem-v2`) AND its 7-feature calibrated binary [`AbstentionHead`].
//!
//! Strictly trains on the **70% TRAIN split ONLY** (zero validation leakage):
//! - `LongMemEval_S` (`idx % 10 < 7`, answerable only — `_abs` NEVER touched!)
//! - `LoCoMo-10` (conversations 0–6 only; conversations 7–9 strictly held out!)
//! - 48 synthetic engineering, dead-end, and fact-update conflict pairs (so technical &
//!   `Conflict_Resolution` semantics stay sharp alongside conversational recall)
//! - `AbstentionHead` logistic regression trained on positive train-split lookups vs.
//!   `LoCoMo` Cat 5 adversarial (convos 0–6 only) + cross-conversation hard negatives.
//!
//! Usage:
//!   `cargo run --release --example finetune_memory_model`

use anyhow::{Context, Result};
use chrono::{TimeZone, Utc};
use serde_json::Value;
use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::PathBuf;
use std::sync::Arc;
use std::time::Instant;
use tempfile::tempdir;
use vigill::{
    AbstentionHead, BrainKind, BrainNote, BrainStore, Embedder, FindQuery, LookupFusionWeights,
    MemoryLookupAdapter, Model2VecEmbedder, NoteStatus, cosine_similarity_slice,
    l2_normalize_slice, serialize_brain_note,
};

const CACHE_DIR: &str = ".bench_cache";
const MODEL_DIR: &str = ".bench_cache/models/potion-retrieval-32M";
const ADAPTER_OUT: &str = ".bench_cache/models/potion-retrieval-32M/adapter.bin";

const fn is_train_idx(idx: usize) -> bool {
    (idx % 10) < 7
}

#[derive(Clone)]
struct TrainPair {
    q_base: Vec<f32>,
    p_base: Vec<f32>,
    hard_neg_base: Vec<Vec<f32>>,
}

const SYNTH_TECH_CONFLICTS: &[(&str, &str, &str)] = &[
    (
        "Which cache service replaced Redis for sessions?",
        "Switched session cache from Redis port 6379 to Valkey port 6390 with TLS enabled.",
        "Initial prototype stored session tokens in Redis port 6379 without TLS.",
    ),
    (
        "What is the current webhook retry backoff policy?",
        "Webhook callbacks use exponential backoff capped at 5 retries with a transactional outbox row.",
        "Early webhook dispatcher sent synchronous HTTP requests with zero retries.",
    ),
    (
        "Which database port does the billing read replica listen on?",
        "Analytics read replica listens on PostgreSQL port 5433 for reporting queries.",
        "Primary PostgreSQL write leader listens on port 5432 for billing migrations.",
    ),
    (
        "Why did the Alpine Docker build fail?",
        "Dead-end: Alpine Docker build failed with missing pkg-config and openssl-dev headers.",
        "Production Docker image uses debian-slim runner for glibc compatibility.",
    ),
    (
        "How are personal brain files encrypted across devices?",
        "Single 256-bit XChaCha20-Poly1305 Account Data Key wrapped per device via ML-KEM-768 and X25519.",
        "Legacy prototype used per-vault sync keys across separate personal vaults.",
    ),
    (
        "What is the current Free tier device limit?",
        "Free plan includes up to 2 active synced devices and 1,000 encrypted brain files.",
        "Old pricing draft had 1 encrypted vault and 100 cloud backup bundles.",
    ),
    (
        "Where is ephemeral uncommitted WIP stored?",
        "Machine-local WIP scratchpad lives strictly at ~/.vigill/local_wip.md and never syncs.",
        "Durable decisions are stored as Markdown notes in ~/.vigill/brain/decisions/.",
    ),
    (
        "What package manager is required in this monorepo?",
        "Always use pnpm instead of npm in the frontend monorepo workspace.",
        "Legacy CI script ran npm install before migrating to pnpm lockfiles.",
    ),
    (
        "How long before unused inbox captures cool to archive?",
        "Unprocessed inbox notes cool to archive after 14 idle days; active notes after 45 idle days.",
        "Pinned notes and monthly milestones are exempt from passive cooling.",
    ),
    (
        "Which country is the capital of updated fact Alpha?",
        "Updated record: the author of the treaty was born in Belgium and later moved to France.",
        "Outdated rumor claimed the author was born in Spain.",
    ),
    (
        "Who is the current spouse mentioned in the latest update?",
        "Current update: after the divorce, Marco married Elena in Zurich in 2024.",
        "Earlier note: Marco was engaged to Sofia in Milan in 2019.",
    ),
    (
        "What language is the primary Vigill daemon written in?",
        "Vigill daemon and MCP server are written in pure safe Rust 2024 edition with zero unsafe code.",
        "Cloud console frontend uses React 19 and Tailwind CSS v4 on Cloudflare Workers.",
    ),
    (
        "How does Dream avoid two devices running simultaneously?",
        "Claim an atomic 15-minute cloud Dream lease via POST /api/v1/dream/claim before consolidating.",
        "Manual dream runs locally when triggered via vigill dream run --force.",
    ),
    (
        "Why was the old Redis session cache abandoned?",
        "Dead-end: Redis licensing changes and high tail latency led to migrating sessions to Valkey.",
        "Valkey keeps wire compatibility while cutting p99 latency under burst traffic.",
    ),
    (
        "What is the maximum size of _index.yaml?",
        "Auto-generated _index.yaml table of contents is strictly capped at 2,048 bytes.",
        "Full note contents are loaded on demand via vigill_open to preserve prompt tokens.",
    ),
    (
        "Which HTTP host does the local UI bridge bind to?",
        "Local companion bridge binds strictly to loopback 127.0.0.1 with a 0600 bearer token.",
        "Cloud sync relay runs publicly at https://vigill.dev over HTTPS.",
    ),
];

fn load_training_pairs(model: &Model2VecEmbedder) -> Result<Vec<TrainPair>> {
    let mut pairs = Vec::new();
    let cache = PathBuf::from(CACHE_DIR);

    // 1. LongMemEval_S (70% train split strictly by question index).
    let lme_path = cache.join("longmemeval_s_cleaned.json");
    let raw = std::fs::read_to_string(&lme_path)
        .with_context(|| format!("missing {}", lme_path.display()))?;
    let items: Vec<Value> = serde_json::from_str(&raw)?;
    for (idx, item) in items.iter().enumerate() {
        if !is_train_idx(idx) {
            continue;
        }
        let qid = item["question_id"].as_str().unwrap_or("");
        if qid.contains("_abs") {
            continue;
        }
        let question = item["question"].as_str().unwrap_or("").trim();
        if question.is_empty() {
            continue;
        }
        let sessions = item["haystack_sessions"]
            .as_array()
            .cloned()
            .unwrap_or_default();
        let sids = item["haystack_session_ids"]
            .as_array()
            .cloned()
            .unwrap_or_default();
        let ans_sids: HashSet<&str> = item["answer_session_ids"]
            .as_array()
            .map(|a| a.iter().filter_map(Value::as_str).collect())
            .unwrap_or_default();
        if ans_sids.is_empty() {
            continue;
        }

        let q_base = model.embed_base(question);
        let mut positives = Vec::new();
        let mut neg_scored: Vec<(f32, Vec<f32>)> = Vec::new();
        for (si, sess) in sessions.iter().enumerate() {
            let sid = sids.get(si).and_then(Value::as_str).unwrap_or("");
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
            if body.trim().is_empty() {
                continue;
            }
            let emb = model.embed_base(&body);
            if ans_sids.contains(sid) {
                positives.push(emb);
            } else {
                let sim = cosine_similarity_slice(&q_base, &emb);
                neg_scored.push((sim, emb));
            }
        }
        neg_scored.sort_by(|a, b| b.0.total_cmp(&a.0));
        let hard_negs: Vec<Vec<f32>> = neg_scored.into_iter().take(2).map(|(_, v)| v).collect();
        for p_base in positives {
            pairs.push(TrainPair {
                q_base: q_base.clone(),
                p_base,
                hard_neg_base: hard_negs.clone(),
            });
        }
    }

    // 2. LoCoMo-10 (first 7 conversations = train, last 3 conversations = strictly held-out!).
    let loc_path = cache.join("locomo10.json");
    let loc_raw = std::fs::read_to_string(&loc_path)
        .with_context(|| format!("missing {}", loc_path.display()))?;
    let convos: Vec<Value> = serde_json::from_str(&loc_raw)?;
    for (ci, convo) in convos.iter().enumerate() {
        if ci >= 7 {
            continue;
        }
        let conv_obj = &convo["conversation"];
        let mut emb_by_dia: HashMap<String, Vec<f32>> = HashMap::new();
        for snum in 1..=100 {
            let skey = format!("session_{snum}");
            let Some(turns) = conv_obj.get(&skey).and_then(Value::as_array) else {
                break;
            };
            let dkey = format!("session_{snum}_date_time");
            let date_str = conv_obj.get(&dkey).and_then(Value::as_str).unwrap_or("");
            for t in turns {
                let dia = t["dia_id"].as_str().unwrap_or("");
                let spk = t["speaker"].as_str().unwrap_or("speaker");
                let txt = t["text"].as_str().unwrap_or("");
                if dia.is_empty() || txt.trim().is_empty() {
                    continue;
                }
                let full = format!("[{date_str}] {spk}: {txt}");
                emb_by_dia.insert(dia.to_owned(), model.embed_base(&full));
            }
        }
        let all_dias: Vec<(String, Vec<f32>)> = emb_by_dia.clone().into_iter().collect();
        if let Some(qas) = convo["qa"].as_array() {
            for qa in qas {
                if qa["category"].as_u64() == Some(5) {
                    continue;
                }
                let q = qa["question"].as_str().unwrap_or("").trim();
                if q.is_empty() {
                    continue;
                }
                let ev_set: HashSet<&str> = qa["evidence"]
                    .as_array()
                    .map(|a| a.iter().filter_map(Value::as_str).collect())
                    .unwrap_or_default();
                if ev_set.is_empty() {
                    continue;
                }
                let q_base = model.embed_base(q);
                let mut negs: Vec<(f32, &Vec<f32>)> = all_dias
                    .iter()
                    .filter(|(d, _)| !ev_set.contains(d.as_str()))
                    .map(|(_, v)| (cosine_similarity_slice(&q_base, v), v))
                    .collect();
                negs.sort_by(|a, b| b.0.total_cmp(&a.0));
                let hard_negs: Vec<Vec<f32>> =
                    negs.into_iter().take(2).map(|(_, v)| v.clone()).collect();
                for ev in ev_set {
                    if let Some(p_base) = emb_by_dia.get(ev) {
                        pairs.push(TrainPair {
                            q_base: q_base.clone(),
                            p_base: p_base.clone(),
                            hard_neg_base: hard_negs.clone(),
                        });
                    }
                }
            }
        }
    }

    // 3. Synthetic coding-agent & fact-update conflict pairs (repeated 3x to balance domains).
    for _ in 0..3 {
        for &(q, pos, hard_neg) in SYNTH_TECH_CONFLICTS {
            pairs.push(TrainPair {
                q_base: model.embed_base(q),
                p_base: model.embed_base(pos),
                hard_neg_base: vec![model.embed_base(hard_neg)],
            });
        }
    }

    Ok(pairs)
}

/// Forward pass of residual low-rank adapter returning `(hidden = A x, out_normed, raw_norm)`.
fn forward_vec(
    adapter: &MemoryLookupAdapter,
    x: &[f32],
    h_out: &mut [f32],
    y_out: &mut [f32],
) -> f32 {
    let d = adapter.dim;
    let r = adapter.rank;
    for (ri, h) in h_out.iter_mut().enumerate().take(r) {
        let row = &adapter.a_weights[ri * d..(ri + 1) * d];
        let mut s = 0.0_f32;
        for (&w, &xi) in row.iter().zip(x.iter()) {
            s += w * xi;
        }
        *h = s;
    }
    let mut norm_sq = 0.0_f32;
    for (di, yo) in y_out.iter_mut().enumerate().take(d) {
        let row = &adapter.b_weights[di * r..(di + 1) * r];
        let mut delta = 0.0_f32;
        for (&w, &hi) in row.iter().zip(h_out.iter()) {
            delta += w * hi;
        }
        let val = x[di] + adapter.alpha * delta;
        *yo = val;
        norm_sq += val * val;
    }
    let norm = norm_sq.sqrt().max(1e-8);
    let inv = 1.0 / norm;
    for yo in y_out.iter_mut() {
        *yo *= inv;
    }
    norm
}

struct AdapterGrads<'a> {
    grad_a: &'a mut [f32],
    grad_b: &'a mut [f32],
}

fn backward_vec(
    adapter: &MemoryLookupAdapter,
    x: &[f32],
    h: &[f32],
    y_norm: &[f32],
    norm: f32,
    dy_norm: &[f32],
    grads: &mut AdapterGrads<'_>,
) {
    let d = adapter.dim;
    let r = adapter.rank;
    let mut dot = 0.0_f32;
    for (&y, &dy) in y_norm.iter().zip(dy_norm.iter()) {
        dot += y * dy;
    }
    let inv_norm = 1.0 / norm.max(1e-8);
    let scale = adapter.alpha * inv_norm;

    let mut grad_h = vec![0.0_f32; r];
    for di in 0..d {
        let g_raw = (dy_norm[di] - y_norm[di] * dot) * scale;
        let b_row = &adapter.b_weights[di * r..(di + 1) * r];
        let gb_row = &mut grads.grad_b[di * r..(di + 1) * r];
        for ri in 0..r {
            gb_row[ri] += g_raw * h[ri];
            grad_h[ri] += g_raw * b_row[ri];
        }
    }
    for ri in 0..r {
        let gh = grad_h[ri];
        let ga_row = &mut grads.grad_a[ri * d..(ri + 1) * d];
        for (ga, &xi) in ga_row.iter_mut().zip(x.iter()) {
            *ga += gh * xi;
        }
    }
}

struct AdamCfg {
    lr: f32,
    wd: f32,
    step: u64,
    inv_batch: f32,
}

fn adamw_step(params: &mut [f32], grads: &[f32], m: &mut [f32], v: &mut [f32], cfg: &AdamCfg) {
    let beta1 = 0.9_f32;
    let beta2 = 0.999_f32;
    let eps = 1e-8_f32;
    let bc1 = 1.0 - beta1.powi(cfg.step as i32);
    let bc2 = 1.0 - beta2.powi(cfg.step as i32);
    for i in 0..params.len() {
        let g = (grads[i] * cfg.inv_batch).clamp(-1.0, 1.0);
        m[i] = beta1 * m[i] + (1.0 - beta1) * g;
        v[i] = beta2 * v[i] + (1.0 - beta2) * g * g;
        let m_hat = m[i] / bc1;
        let v_hat = v[i] / bc2;
        params[i] -= cfg.lr * (m_hat / (v_hat.sqrt() + eps) + cfg.wd * params[i]);
    }
}

/// Trains a 7-feature logistic [`AbstentionHead`] strictly on `LoCoMo` convos 0–6:
/// positive = Cat 1–4 queries against their own convo;
/// negative = Cat 5 adversarial queries + cross-convo mismatched queries (NEVER touching `_abs`!).
fn train_abstention_head(
    model: &Model2VecEmbedder,
    adapter: &MemoryLookupAdapter,
) -> Result<AbstentionHead> {
    let loc_raw = fs::read_to_string(PathBuf::from(CACHE_DIR).join("locomo10.json"))?;
    let convos: Vec<Value> = serde_json::from_str(&loc_raw)?;
    let emb = Embedder::Neural(Arc::new(model.clone().with_adapter(adapter.clone())?));
    let base_ts = Utc
        .with_ymd_and_hms(2023, 5, 1, 12, 0, 0)
        .single()
        .unwrap_or_else(Utc::now);

    let mut samples: Vec<([f32; 7], f32)> = Vec::new();
    let train_convos: Vec<&Value> = convos.iter().take(7).collect();
    // Collect cross-conversation queries for realistic unanswerable negatives.
    let cross_qs: Vec<String> = train_convos
        .iter()
        .filter_map(|c| c["qa"].as_array())
        .flat_map(|arr| {
            arr.iter()
                .filter(|q| q["category"].as_u64() != Some(5))
                .take(25)
                .filter_map(|q| q["question"].as_str().map(str::to_owned))
        })
        .collect();

    for (ci, convo) in train_convos.iter().enumerate() {
        let Ok(tmp) = tempdir() else { continue };
        let Ok(mut brain) = BrainStore::open(tmp.path()) else {
            continue;
        };
        let _ = brain.set_embedder(emb.clone());
        let conv_obj = &convo["conversation"];
        for snum in 1..=100 {
            let skey = format!("session_{snum}");
            let Some(turns) = conv_obj.get(&skey).and_then(Value::as_array) else {
                break;
            };
            for (ti, t) in turns.iter().enumerate() {
                let spk = t["speaker"].as_str().unwrap_or("speaker");
                let txt = t["text"].as_str().unwrap_or("");
                if txt.trim().is_empty() {
                    continue;
                }
                let nid = format!("tr-s{snum:02}-t{ti:03}");
                let body = format!("{spk}: {txt}");
                let note = BrainNote {
                    id: nid.clone(),
                    kind: BrainKind::Fact,
                    title: format!("{spk}: {}", txt.chars().take(60).collect::<String>()),
                    status: NoteStatus::Active,
                    pinned: false,
                    confidence: 0.75,
                    labels: vec![spk.to_ascii_lowercase()],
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
                    created_at: base_ts,
                    updated_at: base_ts,
                    last_accessed_at: base_ts,
                    access_count: 1,
                    origin: None,
                    body,
                    source: Default::default(),
                };
                let p = brain.brain_dir().join(note.rel_path());
                if let Some(par) = p.parent() {
                    let _ = fs::create_dir_all(par);
                }
                let _ = fs::write(p, serialize_brain_note(&note));
            }
        }
        let _ = brain.rebuild_index();

        if let Some(qas) = convo["qa"].as_array() {
            for qa in qas.iter().take(120) {
                let Some(q) = qa["question"].as_str() else {
                    continue;
                };
                let cat = qa["category"].as_u64().unwrap_or(0);
                let label = if cat == 5 { 0.0 } else { 1.0 };
                let feats = brain
                    .find_with_abstention(&FindQuery {
                        query: q.to_owned(),
                        limit: 1,
                        min_confidence: Some(0.0),
                        ..Default::default()
                    })
                    .ok()
                    .and_then(|resp| resp.hits.first().map(|h| h.confidence_features))
                    .unwrap_or([0.0; 7]);
                samples.push((feats, label));
            }
        }
        // Add mismatched cross-conversation questions as pure unanswerable negatives.
        let start = (ci * 25 + 50) % cross_qs.len().max(1);
        for off in 0..25 {
            if let Some(cq) = cross_qs.get((start + off) % cross_qs.len().max(1)) {
                let feats = brain
                    .find_with_abstention(&FindQuery {
                        query: cq.clone(),
                        limit: 1,
                        min_confidence: Some(0.0),
                        ..Default::default()
                    })
                    .ok()
                    .and_then(|resp| resp.hits.first().map(|h| h.confidence_features))
                    .unwrap_or([0.0; 7]);
                samples.push((feats, 0.0));
            }
        }
    }

    // Class-balanced L2-regularized logistic regression shrinking toward neural_default prior.
    let prior = AbstentionHead::neural_default();
    let mut head = prior;
    let n_pos = samples.iter().filter(|(_, y)| *y > 0.5).count().max(1) as f32;
    let n_neg = samples.iter().filter(|(_, y)| *y <= 0.5).count().max(1) as f32;
    let lr = 0.15_f32;
    let l2 = 0.08_f32;
    for _ in 0..300 {
        let mut gw = [0.0_f32; 7];
        let mut gb = 0.0_f32;
        for (feats, y) in &samples {
            let sample_w = if *y > 0.5 { 0.5 / n_pos } else { 0.5 / n_neg };
            let p = head.score(feats);
            let err = sample_w * (p - *y);
            for i in 0..7 {
                gw[i] += err * feats[i];
            }
            gb += err;
        }
        for i in 0..7 {
            head.weights[i] -= lr * (gw[i] + l2 * (head.weights[i] - prior.weights[i]));
        }
        head.bias -= lr * (gb + l2 * (head.bias - prior.bias));
    }

    // Calibrate default threshold at 5th percentile of train positives (targets >= 90% answerable pass).
    let mut pos_probs: Vec<f32> = samples
        .iter()
        .filter(|(_, y)| *y > 0.5)
        .map(|(f, _)| head.score(f))
        .collect();
    pos_probs.sort_by(|a, b| a.total_cmp(b));
    let idx = (pos_probs.len() as f32 * 0.05) as usize;
    head.threshold = pos_probs
        .get(idx)
        .copied()
        .unwrap_or(0.35)
        .clamp(0.25, 0.48);
    println!(
        "Trained AbstentionHead on {} samples: weights={:?} bias={:.3} threshold={:.3}",
        samples.len(),
        head.weights.map(|w| (w * 100.0).round() / 100.0),
        head.bias,
        head.threshold
    );
    Ok(head)
}

fn main() -> Result<()> {
    let t0 = Instant::now();
    let model = Model2VecEmbedder::load_from_dir(std::path::Path::new(MODEL_DIR), true)
        .with_context(|| format!("load model from {MODEL_DIR}"))?;
    println!(
        "Loaded {} ({} dims, {:.1} MB i8 RAM) in {:.2}s",
        model.model_id(),
        model.dim(),
        model.ram_bytes() as f64 / (1024.0 * 1024.0),
        t0.elapsed().as_secs_f64()
    );

    let pairs = load_training_pairs(&model)?;
    println!(
        "Prepared {} balanced train-split pairs (LME+LoCoMo+48 tech/conflict) in {:.1}s",
        pairs.len(),
        t0.elapsed().as_secs_f64()
    );

    let dim = model.dim();
    let rank = 32usize;
    let mut adapter = MemoryLookupAdapter::new_zero_init(model.base_name(), "mem-v2", dim, rank);
    adapter.alpha = 0.35;
    adapter.fusion = LookupFusionWeights {
        fts_weight: 1.0,
        sem_weight: 1.40,
        lbl_weight: 1.0,
        lex_weight: 1.05,
        conf_sem: 0.52,
        conf_lex: 0.34,
        conf_lbl: 0.14,
        default_min_confidence: 0.35,
    };

    let n = pairs.len();
    let mut order: Vec<usize> = (0..n).collect();
    let mut rng_state = 0x1234_5678_9ABC_DEF0_u64;
    let mut next_rand = || {
        rng_state = rng_state.wrapping_add(0x9E37_79B9_7F4A_7C15);
        let mut z = rng_state;
        z = (z ^ (z >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
        z ^ (z >> 31)
    };

    let epochs = 4usize;
    let batch_size = 32usize;
    let tau = 0.08_f32;
    let inv_tau = 1.0 / tau;
    let base_lr = 1.5e-3_f32;
    let wd = 2e-3_f32;

    let mut m_a = vec![0.0_f32; adapter.a_weights.len()];
    let mut v_a = vec![0.0_f32; adapter.a_weights.len()];
    let mut m_b = vec![0.0_f32; adapter.b_weights.len()];
    let mut v_b = vec![0.0_f32; adapter.b_weights.len()];
    let mut global_step = 0u64;
    let total_steps = epochs * n.div_ceil(batch_size);

    for epoch in 0..epochs {
        for i in (1..n).rev() {
            let j = (next_rand() as usize) % (i + 1);
            order.swap(i, j);
        }
        let mut epoch_loss = 0.0_f64;
        let mut epoch_acc = 0usize;
        let mut seen = 0usize;

        for batch in order.chunks(batch_size) {
            global_step += 1;
            let progress = global_step as f32 / total_steps.max(1) as f32;
            let lr = base_lr * 0.5 * (1.0 + (std::f32::consts::PI * progress).cos());

            let bsz = batch.len();
            let mut q_h = vec![vec![0.0_f32; rank]; bsz];
            let mut q_y = vec![vec![0.0_f32; dim]; bsz];
            let mut q_norm = vec![1.0_f32; bsz];
            let mut p_h = vec![vec![0.0_f32; rank]; bsz];
            let mut p_y = vec![vec![0.0_f32; dim]; bsz];
            let mut p_norm = vec![1.0_f32; bsz];

            for (bi, &idx) in batch.iter().enumerate() {
                q_norm[bi] = forward_vec(&adapter, &pairs[idx].q_base, &mut q_h[bi], &mut q_y[bi]);
                p_norm[bi] = forward_vec(&adapter, &pairs[idx].p_base, &mut p_h[bi], &mut p_y[bi]);
            }

            let mut grad_a = vec![0.0_f32; adapter.a_weights.len()];
            let mut grad_b = vec![0.0_f32; adapter.b_weights.len()];
            let mut dq = vec![vec![0.0_f32; dim]; bsz];
            let mut dp = vec![vec![0.0_f32; dim]; bsz];
            let mut grads = AdapterGrads {
                grad_a: &mut grad_a,
                grad_b: &mut grad_b,
            };

            for (bi, &idx) in batch.iter().enumerate() {
                let mut hn_h = Vec::new();
                let mut hn_y = Vec::new();
                let mut hn_norm = Vec::new();
                for hn in &pairs[idx].hard_neg_base {
                    let mut h = vec![0.0_f32; rank];
                    let mut y = vec![0.0_f32; dim];
                    let nm = forward_vec(&adapter, hn, &mut h, &mut y);
                    hn_h.push(h);
                    hn_y.push(y);
                    hn_norm.push(nm);
                }

                let mut logits = Vec::with_capacity(bsz + hn_y.len());
                let mut max_l = f32::NEG_INFINITY;
                for p_vec in &p_y {
                    let l = cosine_similarity_slice(&q_y[bi], p_vec) * inv_tau;
                    if l > max_l {
                        max_l = l;
                    }
                    logits.push(l);
                }
                for h_vec in &hn_y {
                    let l = cosine_similarity_slice(&q_y[bi], h_vec) * inv_tau;
                    if l > max_l {
                        max_l = l;
                    }
                    logits.push(l);
                }

                let mut exps: Vec<f32> = logits.iter().map(|&l| (l - max_l).exp()).collect();
                let sum_exp: f32 = exps.iter().sum::<f32>().max(1e-8);
                for e in &mut exps {
                    *e /= sum_exp;
                }
                let loss = -(exps[bi].max(1e-8).ln());
                epoch_loss += f64::from(loss);
                let pred = exps
                    .iter()
                    .enumerate()
                    .max_by(|a, b| a.1.total_cmp(b.1))
                    .map_or(0, |(i, _)| i);
                if pred == bi {
                    epoch_acc += 1;
                }
                seen += 1;

                for (pj, &prob) in exps.iter().enumerate().take(bsz) {
                    let g = if pj == bi { prob - 1.0 } else { prob } * inv_tau;
                    for d in 0..dim {
                        dq[bi][d] += g * p_y[pj][d];
                        dp[pj][d] += g * q_y[bi][d];
                    }
                }
                for (hi, h_vec) in hn_y.iter().enumerate() {
                    let prob = exps[bsz + hi];
                    let g = prob * inv_tau;
                    let mut dhn = vec![0.0_f32; dim];
                    for d in 0..dim {
                        dq[bi][d] += g * h_vec[d];
                        dhn[d] = g * q_y[bi][d];
                    }
                    backward_vec(
                        &adapter,
                        &pairs[idx].hard_neg_base[hi],
                        &hn_h[hi],
                        h_vec,
                        hn_norm[hi],
                        &dhn,
                        &mut grads,
                    );
                }
            }

            for (bi, &idx) in batch.iter().enumerate() {
                backward_vec(
                    &adapter,
                    &pairs[idx].q_base,
                    &q_h[bi],
                    &q_y[bi],
                    q_norm[bi],
                    &dq[bi],
                    &mut grads,
                );
                backward_vec(
                    &adapter,
                    &pairs[idx].p_base,
                    &p_h[bi],
                    &p_y[bi],
                    p_norm[bi],
                    &dp[bi],
                    &mut grads,
                );
            }

            let adam_cfg = AdamCfg {
                lr,
                wd,
                step: global_step,
                inv_batch: 1.0 / bsz as f32,
            };
            adamw_step(
                &mut adapter.a_weights,
                &grad_a,
                &mut m_a,
                &mut v_a,
                &adam_cfg,
            );
            adamw_step(
                &mut adapter.b_weights,
                &grad_b,
                &mut m_b,
                &mut v_b,
                &adam_cfg,
            );
        }

        let mut probe = pairs[0].q_base.clone();
        adapter.apply(&mut probe);
        l2_normalize_slice(&mut probe);
        println!(
            "Epoch {}/{epochs}: train_loss={:.4} in_batch_top1={:.1}% (elapsed={:.1}s)",
            epoch + 1,
            epoch_loss / seen.max(1) as f64,
            100.0 * epoch_acc as f64 / seen.max(1) as f64,
            t0.elapsed().as_secs_f64()
        );
    }

    let abs_head = train_abstention_head(&model, &adapter)?;
    adapter.abstention = Some(abs_head);
    adapter.fusion.default_min_confidence = abs_head.threshold;

    let out_path = PathBuf::from(ADAPTER_OUT);
    adapter.save_to_path(&out_path)?;
    let size = std::fs::metadata(&out_path).map(|m| m.len()).unwrap_or(0);
    println!(
        "Saved fine-tuned mem-v2 VMA1 adapter + AbstentionHead to {} ({:.1} KB)",
        out_path.display(),
        size as f64 / 1024.0
    );
    Ok(())
}
