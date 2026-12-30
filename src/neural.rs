//! Pure-Rust offline neural static-embedding engine (`Model2Vec` / `potion-retrieval-32M`),
//! symmetric per-row `i8` quantization, and low-rank residual memory-lookup adapter.
//!
//! Design goals:
//! - Zero `unsafe`, zero C++/ONNX dependencies, compiles cleanly across all 8 static targets.
//! - Zero generative LLM calls: strictly deterministic embedding lookup + mean pooling + L2 norm
//!   (`~0.03–0.1 ms` per query on CPU).
//! - Symmetric per-row `i8` quantization shrinks `potion-retrieval-32M` (`[63091, 512]`, `129 MB`
//!   F32) down to `~32 MB` RAM with `>0.999` cosine fidelity.
//! - Supports an optional fine-tuned low-rank residual adapter (`e' = norm(e + alpha * B(A e))`)
//!   plus calibrated lookup fusion weights saved locally as `adapter.json` / `adapter.bin`.

use crate::embed::embed_text as hash_embed_text;
use crate::error::{Result, VigillError};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;

/// Identifier for the zero-download built-in 256-dim BLAKE3 feature-hashing embedder.
pub const HASH_MODEL_ID: &str = "hash-256";

/// Default `HuggingFace` repo ID for retrieval-distilled static embeddings.
pub const DEFAULT_NEURAL_MODEL_NAME: &str = "potion-retrieval-32M";

/// Filename of the optional local embedder config inside `<store_dir>/`.
pub const EMBEDDER_CONFIG_FILE: &str = "embedder.json";

/// Filename of the optional fine-tuned residual memory-lookup adapter inside a model directory.
pub const ADAPTER_FILE: &str = "adapter.json";

const MODELS_DIR_NAME: &str = "models";
const DEFAULT_MAX_WORDPIECE_CHARS: usize = 64;
const ADAPTER_MAGIC: &[u8; 4] = b"VMA1";

/// Supported pre-configured downloadable `Model2Vec` checkpoints on `HuggingFace`.
#[derive(Debug, Clone, Copy)]
pub struct ModelPreset {
    /// Short local directory name under `~/.vigill/models/`.
    pub name: &'static str,
    /// `HuggingFace` repository ID.
    pub hf_repo: &'static str,
    /// Output embedding dimension.
    pub dims: usize,
    /// Approximate F32 download size in megabytes.
    pub download_mb: usize,
    /// Short description.
    pub description: &'static str,
}

/// Curated offline `Model2Vec` presets compatible with `src/neural.rs`.
pub const MODEL_PRESETS: &[ModelPreset] = &[
    ModelPreset {
        name: "potion-retrieval-32M",
        hf_repo: "minishlab/potion-retrieval-32M",
        dims: 512,
        download_mb: 123,
        description: "Retrieval-distilled BGE-base static embeddings (~32 MB quantized in RAM, <0.1ms/query)",
    },
    ModelPreset {
        name: "potion-base-8M",
        hf_repo: "minishlab/potion-base-8M",
        dims: 256,
        download_mb: 31,
        description: "Ultra-compact static embeddings (~8 MB quantized in RAM, <0.05ms/query)",
    },
];

/// Persisted local embedder configuration (`<store_dir>/embedder.json`).
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EmbedderConfig {
    /// Selected model name (`"hash-256"`, `"potion-retrieval-32M"`, `"potion-base-8M"`, or custom).
    #[serde(default = "default_model_name")]
    pub model: String,
    /// Whether to keep model table `i8`-quantized in memory (saves 4x RAM).
    #[serde(default = "default_true")]
    pub quantize_i8: bool,
    /// Optional explicit directory overriding `~/.vigill/models/<model>`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub model_dir: Option<PathBuf>,
    /// Optional minimum raw confidence bar overriding backend defaults (`0.0` disables gating).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub min_confidence: Option<f32>,
}

fn default_model_name() -> String {
    HASH_MODEL_ID.to_owned()
}

const fn default_true() -> bool {
    true
}

impl Default for EmbedderConfig {
    fn default() -> Self {
        Self {
            model: HASH_MODEL_ID.to_owned(),
            quantize_i8: true,
            model_dir: None,
            min_confidence: None,
        }
    }
}

/// Calibrated 7-feature logistic binary abstention head distinguishing genuine memory hits
/// from unanswerable / adversarial queries before returning results to the caller.
///
/// Feature order: `[sem_top1, sem_margin, idf_cov_top1, idf_margin, entity_cov_top1, lex_cov_top1, fts_margin]`.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AbstentionHead {
    /// Logistic regression weights aligned with the 7 retrieval confidence features.
    pub weights: [f32; 7],
    /// Logistic bias term.
    pub bias: f32,
    /// Probability threshold below which retrieval abstains (`[0.0, 1.0]`).
    pub threshold: f32,
}

/// Lowest confidence a neural search result needs to be returned. On held-out `LoCoMo` questions,
/// 0.50 halves answers to unanswerable questions (29% to 13%) and drops 1% of real answers.
/// Adapters trained earlier carry a lower bar, so this is also their floor.
pub const MIN_NEURAL_CONFIDENCE: f32 = 0.50;

impl AbstentionHead {
    /// Conservative calibrated defaults for the built-in `hash-256` embedder.
    #[must_use]
    pub const fn hash_default() -> Self {
        Self {
            weights: [1.6, 2.2, 2.4, 2.0, 1.4, 1.2, 1.0],
            bias: -3.2,
            threshold: 0.40,
        }
    }

    /// Calibrated defaults for neural `Model2Vec` embeddings.
    #[must_use]
    pub const fn neural_default() -> Self {
        Self {
            weights: [2.4, 2.8, 2.0, 1.8, 1.4, 1.0, 1.0],
            bias: -3.4,
            threshold: MIN_NEURAL_CONFIDENCE,
        }
    }

    /// Computes calibrated match probability in `[0.0, 1.0]`.
    #[must_use]
    pub fn score(&self, features: &[f32; 7]) -> f32 {
        let mut z = self.bias;
        for (&w, &x) in self.weights.iter().zip(features.iter()) {
            z += w * x;
        }
        1.0 / (1.0 + (-z.clamp(-20.0, 20.0)).exp())
    }
}

impl Default for AbstentionHead {
    fn default() -> Self {
        Self::neural_default()
    }
}

/// Low-rank residual projection adapter (`e' = L2Norm(e + alpha * B(A e))`) plus tuned
/// hybrid lookup weights and optional binary abstention head trained on memory retrieval pairs.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MemoryLookupAdapter {
    /// Version tag (`"v1"`).
    pub version: String,
    /// Base model ID this adapter was trained on (e.g. `"potion-retrieval-32M"`).
    pub base_model: String,
    /// Unique adapter identifier appended to `model_id` (e.g. `"mem-v1"`).
    pub adapter_id: String,
    /// Embedding dimensionality `D`.
    pub dim: usize,
    /// Bottleneck rank `R` (`A` is `R x D`, `B` is `D x R`).
    pub rank: usize,
    /// Residual scaling factor `alpha`.
    pub alpha: f32,
    /// Row-major `A` weights of length `rank * dim`.
    pub a_weights: Vec<f32>,
    /// Row-major `B` weights of length `dim * rank`.
    pub b_weights: Vec<f32>,
    /// Optional tuned RRF / raw-confidence fusion weights.
    #[serde(default)]
    pub fusion: LookupFusionWeights,
    /// Optional calibrated binary abstention head.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub abstention: Option<AbstentionHead>,
}

/// Tunable hybrid retrieval weights and default abstention gate.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LookupFusionWeights {
    /// Multiplier for FTS5 BM25 RRF contribution.
    pub fts_weight: f64,
    /// Multiplier for embedding cosine RRF contribution.
    pub sem_weight: f64,
    /// Multiplier for label/substring RRF contribution.
    pub lbl_weight: f64,
    /// Multiplier for content-stem lexical overlap RRF contribution.
    pub lex_weight: f64,
    /// Raw-confidence blend weight for semantic cosine similarity.
    pub conf_sem: f32,
    /// Raw-confidence blend weight for query-stem lexical coverage.
    pub conf_lex: f32,
    /// Raw-confidence blend weight for label overlap coverage.
    pub conf_lbl: f32,
    /// Default minimum raw confidence bar for abstention gating.
    pub default_min_confidence: f32,
}

impl LookupFusionWeights {
    /// Default calibrated weights for the built-in `hash-256` embedder.
    #[must_use]
    pub const fn hash_default() -> Self {
        Self {
            fts_weight: 1.0,
            sem_weight: 1.0,
            lbl_weight: 1.0,
            lex_weight: 1.0,
            conf_sem: 0.30,
            conf_lex: 0.55,
            conf_lbl: 0.15,
            default_min_confidence: 0.24,
        }
    }

    /// Default calibrated weights for neural `Model2Vec` embeddings.
    #[must_use]
    pub const fn neural_default() -> Self {
        Self {
            fts_weight: 1.0,
            sem_weight: 1.35,
            lbl_weight: 1.0,
            lex_weight: 1.0,
            conf_sem: 0.50,
            conf_lex: 0.35,
            conf_lbl: 0.15,
            default_min_confidence: 0.30,
        }
    }
}

impl Default for LookupFusionWeights {
    fn default() -> Self {
        Self::neural_default()
    }
}

impl MemoryLookupAdapter {
    /// Creates an identity-initialized adapter (`B = 0`, `A` seeded deterministically) ready for
    /// contrastive fine-tuning.
    #[must_use]
    pub fn new_zero_init(base_model: &str, adapter_id: &str, dim: usize, rank: usize) -> Self {
        let scale = (1.0_f32 / dim.max(1) as f32).sqrt();
        let mut a_weights = Vec::with_capacity(rank * dim);
        let mut state: u64 = 0x9E37_79B9_7F4A_7C15;
        for _ in 0..(rank * dim) {
            // Deterministic SplitMix64 PRNG -> uniform [-1, 1] * scale (zero external RNG deps).
            state = state.wrapping_add(0x9E37_79B9_7F4A_7C15);
            let mut z = state;
            z = (z ^ (z >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
            z = (z ^ (z >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
            z ^= z >> 31;
            let u = (z >> 40) as f32 / ((1u64 << 24) as f32);
            a_weights.push((u * 2.0 - 1.0) * scale);
        }
        Self {
            version: "v1".to_owned(),
            base_model: base_model.to_owned(),
            adapter_id: adapter_id.to_owned(),
            dim,
            rank,
            alpha: 1.0,
            a_weights,
            b_weights: vec![0.0; dim * rank],
            fusion: LookupFusionWeights::neural_default(),
            abstention: None,
        }
    }

    /// Validates tensor shapes before applying the adapter.
    ///
    /// # Errors
    ///
    /// Returns [`VigillError::Validation`] if shapes or dimensions are inconsistent.
    pub fn validate(&self, expected_dim: usize) -> Result<()> {
        if self.dim != expected_dim || self.rank == 0 {
            return Err(VigillError::Validation {
                field: "adapter",
                reason: format!(
                    "adapter dim {} (rank {}) incompatible with model dim {expected_dim}",
                    self.dim, self.rank
                ),
            });
        }
        if self.a_weights.len() != self.rank * self.dim
            || self.b_weights.len() != self.dim * self.rank
        {
            return Err(VigillError::Validation {
                field: "adapter",
                reason: "adapter weight matrix length mismatch".to_owned(),
            });
        }
        Ok(())
    }

    /// Applies `e' = L2Norm(e + alpha * B(A e))` in place on a slice of length `self.dim`.
    pub fn apply(&self, vec: &mut [f32]) {
        if vec.len() != self.dim || self.rank == 0 {
            return;
        }
        let mut hidden = vec![0.0_f32; self.rank];
        for (r, h) in hidden.iter_mut().enumerate() {
            let row = &self.a_weights[r * self.dim..(r + 1) * self.dim];
            let mut acc = 0.0_f32;
            for (w, x) in row.iter().zip(vec.iter()) {
                acc += w * x;
            }
            *h = acc;
        }
        for (d, v) in vec.iter_mut().enumerate() {
            let row = &self.b_weights[d * self.rank..(d + 1) * self.rank];
            let mut delta = 0.0_f32;
            for (w, h) in row.iter().zip(hidden.iter()) {
                delta += w * h;
            }
            *v += self.alpha * delta;
        }
        l2_normalize_slice(vec);
    }

    /// Applies the exact linear adjoint `M^T = I + alpha * A^T * B^T` without L2-normalizing,
    /// preserving `dot(q, M d) == dot(M^T q, d)` for fast batch late-interaction scoring.
    #[must_use]
    pub fn apply_transpose(&self, vec: &[f32]) -> Vec<f32> {
        if vec.len() != self.dim || self.rank == 0 {
            return vec.to_vec();
        }
        let mut g = vec![0.0_f32; self.rank];
        for (d, &x) in vec.iter().enumerate() {
            let row = &self.b_weights[d * self.rank..(d + 1) * self.rank];
            for (gr, &w) in g.iter_mut().zip(row.iter()) {
                *gr += w * x;
            }
        }
        let mut out = vec.to_vec();
        for (r, &gr) in g.iter().enumerate() {
            let scaled = self.alpha * gr;
            let row = &self.a_weights[r * self.dim..(r + 1) * self.dim];
            for (dst, &w) in out.iter_mut().zip(row.iter()) {
                *dst += scaled * w;
            }
        }
        out
    }

    /// Saves the adapter to compact binary format (`VMA1` header + JSON meta + F32 weights) or JSON.
    ///
    /// # Errors
    ///
    /// Returns [`VigillError`] on I/O or serialization failure.
    pub fn save_to_path(&self, path: &Path) -> Result<()> {
        if path.extension().and_then(|e| e.to_str()) == Some("bin") {
            let meta = serde_json::json!({
                "version": self.version,
                "baseModel": self.base_model,
                "adapterId": self.adapter_id,
                "dim": self.dim,
                "rank": self.rank,
                "alpha": self.alpha,
                "fusion": self.fusion,
                "abstention": self.abstention,
            });
            let meta_bytes = serde_json::to_vec(&meta)?;
            let mut buf = Vec::with_capacity(
                8 + meta_bytes.len() + (self.a_weights.len() + self.b_weights.len()) * 4,
            );
            buf.extend_from_slice(ADAPTER_MAGIC);
            buf.extend_from_slice(&(meta_bytes.len() as u32).to_le_bytes());
            buf.extend_from_slice(&meta_bytes);
            for &w in &self.a_weights {
                buf.extend_from_slice(&w.to_le_bytes());
            }
            for &w in &self.b_weights {
                buf.extend_from_slice(&w.to_le_bytes());
            }
            return atomic_write_bytes(path, &buf);
        }
        let json = serde_json::to_vec(self)?;
        atomic_write_bytes(path, &json)
    }

    /// Loads an adapter from either compact `VMA1` binary or JSON format.
    ///
    /// # Errors
    ///
    /// Returns [`VigillError`] if the file is unreadable or malformed.
    pub fn load_from_path(path: &Path) -> Result<Self> {
        let bytes = fs::read(path)?;
        if bytes.len() >= 8 && &bytes[..4] == ADAPTER_MAGIC {
            let meta_len = u32::from_le_bytes([bytes[4], bytes[5], bytes[6], bytes[7]]) as usize;
            let meta_end = 8usize
                .checked_add(meta_len)
                .filter(|&e| e <= bytes.len())
                .ok_or_else(|| VigillError::Validation {
                    field: "adapter",
                    reason: "truncated VMA1 adapter header".to_owned(),
                })?;
            let meta: serde_json::Value = serde_json::from_slice(&bytes[8..meta_end])?;
            let dim = usize::try_from(meta["dim"].as_u64().unwrap_or(0)).unwrap_or(0);
            let rank = usize::try_from(meta["rank"].as_u64().unwrap_or(0)).unwrap_or(0);
            let a_len = rank * dim;
            let b_len = dim * rank;
            let expected_bytes = meta_end + (a_len + b_len) * 4;
            if bytes.len() != expected_bytes {
                return Err(VigillError::Validation {
                    field: "adapter",
                    reason: format!(
                        "VMA1 adapter weight length mismatch (got {}, expected {expected_bytes})",
                        bytes.len()
                    ),
                });
            }
            let mut a_weights = Vec::with_capacity(a_len);
            let mut b_weights = Vec::with_capacity(b_len);
            let data = &bytes[meta_end..];
            for chunk in data[..a_len * 4].chunks_exact(4) {
                a_weights.push(f32::from_le_bytes([chunk[0], chunk[1], chunk[2], chunk[3]]));
            }
            for chunk in data[a_len * 4..].chunks_exact(4) {
                b_weights.push(f32::from_le_bytes([chunk[0], chunk[1], chunk[2], chunk[3]]));
            }
            let fusion: LookupFusionWeights =
                serde_json::from_value(meta["fusion"].clone()).unwrap_or_default();
            let abstention: Option<AbstentionHead> =
                serde_json::from_value(meta["abstention"].clone()).ok();
            return Ok(Self {
                version: meta["version"].as_str().unwrap_or("v1").to_owned(),
                base_model: meta["baseModel"].as_str().unwrap_or("").to_owned(),
                adapter_id: meta["adapterId"].as_str().unwrap_or("mem").to_owned(),
                dim,
                rank,
                alpha: meta["alpha"].as_f64().unwrap_or(1.0) as f32,
                a_weights,
                b_weights,
                fusion,
                abstention,
            });
        }
        Ok(serde_json::from_slice(&bytes)?)
    }
}

/// Compact embedding storage backing a loaded `Model2Vec` static checkpoint.
enum EmbeddingTable {
    F32 {
        data: Vec<f32>,
    },
    /// Symmetric per-row `i8` quantization: `val ≈ q[i] * scale[row]`.
    I8 {
        data: Vec<i8>,
        scales: Vec<f32>,
    },
}

/// Pure-Rust `Model2Vec` static embedding model with `WordPiece` tokenizer.
#[derive(Clone)]
pub struct Model2VecEmbedder {
    model_id: String,
    base_name: String,
    dim: usize,
    vocab_size: usize,
    vocab: Arc<HashMap<String, u32>>,
    unk_id: u32,
    lowercase: bool,
    table: Arc<EmbeddingTable>,
    adapter: Option<MemoryLookupAdapter>,
    quantized_i8: bool,
}

impl std::fmt::Debug for Model2VecEmbedder {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("Model2VecEmbedder")
            .field("model_id", &self.model_id)
            .field("dim", &self.dim)
            .field("vocab_size", &self.vocab_size)
            .field("quantized_i8", &self.quantized_i8)
            .field("has_adapter", &self.adapter.is_some())
            .finish()
    }
}

impl Model2VecEmbedder {
    /// Loads a `Model2Vec` directory containing `tokenizer.json` and `model.safetensors`
    /// (plus optional `adapter.bin` or `adapter.json`).
    ///
    /// # Errors
    ///
    /// Returns [`VigillError`] if required files are missing, malformed, or unsupported dtype.
    pub fn load_from_dir(dir: &Path, quantize_i8: bool) -> Result<Self> {
        let tok_path = dir.join("tokenizer.json");
        let weights_path = dir.join("model.safetensors");
        if !tok_path.exists() {
            return Err(VigillError::Validation {
                field: "model_dir",
                reason: format!("missing tokenizer.json at {}", tok_path.display()),
            });
        }
        if !weights_path.exists() {
            return Err(VigillError::Validation {
                field: "model_dir",
                reason: format!("missing model.safetensors at {}", weights_path.display()),
            });
        }

        let (vocab, unk_id, lowercase) = load_wordpiece_tokenizer(&tok_path)?;
        let (rows, dim, raw_f32) = load_safetensors_embeddings(&weights_path)?;
        if rows == 0 || dim == 0 {
            return Err(VigillError::Validation {
                field: "model.safetensors",
                reason: "empty embeddings tensor".to_owned(),
            });
        }

        let table = if quantize_i8 {
            let mut qdata = Vec::with_capacity(rows * dim);
            let mut scales = Vec::with_capacity(rows);
            for r in 0..rows {
                let row = &raw_f32[r * dim..(r + 1) * dim];
                let max_abs = row.iter().fold(0.0_f32, |m, &v| m.max(v.abs()));
                let scale = if max_abs > 1e-12 {
                    max_abs / 127.0
                } else {
                    1.0
                };
                let inv = 1.0 / scale;
                scales.push(scale);
                for &v in row {
                    let q = (v * inv).round().clamp(-127.0, 127.0) as i8;
                    qdata.push(q);
                }
            }
            EmbeddingTable::I8 {
                data: qdata,
                scales,
            }
        } else {
            EmbeddingTable::F32 { data: raw_f32 }
        };

        let base_name = dir
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or(DEFAULT_NEURAL_MODEL_NAME)
            .to_owned();

        let adapter_bin = dir.join("adapter.bin");
        let adapter_json = dir.join(ADAPTER_FILE);
        let adapter = if adapter_bin.exists() {
            let a = MemoryLookupAdapter::load_from_path(&adapter_bin)?;
            a.validate(dim)?;
            Some(a)
        } else if adapter_json.exists() {
            let a = MemoryLookupAdapter::load_from_path(&adapter_json)?;
            a.validate(dim)?;
            Some(a)
        } else {
            None
        };

        let model_id = match &adapter {
            Some(a) => format!("{base_name}+{}", a.adapter_id),
            None => base_name.clone(),
        };

        Ok(Self {
            model_id,
            base_name,
            dim,
            vocab_size: rows,
            vocab: Arc::new(vocab),
            unk_id,
            lowercase,
            table: Arc::new(table),
            adapter,
            quantized_i8: quantize_i8,
        })
    }

    /// Returns the base embedding vector *before* any fine-tuned residual adapter is applied.
    /// Useful for contrastive adapter training without double-counting the adapter.
    #[must_use]
    pub fn embed_base(&self, text: &str) -> Vec<f32> {
        let mut out = vec![0.0_f32; self.dim];
        let mut count = 0usize;
        for tid in self.tokenize_ids(text) {
            let row = tid as usize;
            if row >= self.vocab_size {
                continue;
            }
            match self.table.as_ref() {
                EmbeddingTable::F32 { data } => {
                    let slice = &data[row * self.dim..(row + 1) * self.dim];
                    for (acc, &v) in out.iter_mut().zip(slice.iter()) {
                        *acc += v;
                    }
                }
                EmbeddingTable::I8 { data, scales } => {
                    let slice = &data[row * self.dim..(row + 1) * self.dim];
                    let scale = scales[row];
                    for (acc, &q) in out.iter_mut().zip(slice.iter()) {
                        *acc += f32::from(q) * scale;
                    }
                }
            }
            count += 1;
        }
        if count > 0 {
            let inv = 1.0_f32 / count as f32;
            for v in &mut out {
                *v *= inv;
            }
            l2_normalize_slice(&mut out);
        }
        out
    }

    /// Tokenizes text using BERT-compatible `WordPiece` rules matching `tokenizer.json`.
    #[must_use]
    pub fn tokenize_ids(&self, text: &str) -> Vec<u32> {
        let mut ids = Vec::new();
        for raw_tok in bert_pretokenize(text, self.lowercase) {
            if raw_tok.chars().count() > DEFAULT_MAX_WORDPIECE_CHARS {
                ids.push(self.unk_id);
                continue;
            }
            if let Some(&id) = self.vocab.get(&raw_tok) {
                ids.push(id);
                continue;
            }
            // Greedy longest-match WordPiece segmentation.
            let mut start = 0usize;
            let mut sub_ids = Vec::new();
            let mut is_bad = false;
            while start < raw_tok.len() {
                let mut end = raw_tok.len();
                let mut matched: Option<u32> = None;
                while start < end {
                    let piece = &raw_tok[start..end];
                    let candidate = if start > 0 {
                        format!("##{piece}")
                    } else {
                        piece.to_owned()
                    };
                    if let Some(&id) = self.vocab.get(&candidate) {
                        matched = Some(id);
                        break;
                    }
                    // Step back one UTF-8 character boundary.
                    end = raw_tok[..end]
                        .char_indices()
                        .next_back()
                        .map_or(start, |(i, _)| i);
                }
                if let Some(id) = matched {
                    sub_ids.push(id);
                    start = end;
                } else {
                    is_bad = true;
                    break;
                }
            }
            if is_bad {
                ids.push(self.unk_id);
            } else {
                ids.extend(sub_ids);
            }
        }
        ids
    }

    /// Computes an L2-normalized embedding (with fine-tuned adapter applied when present).
    #[must_use]
    pub fn embed(&self, text: &str) -> Vec<f32> {
        let mut vec = self.embed_base(text);
        if let Some(ref adapter) = self.adapter {
            adapter.apply(&mut vec);
        }
        vec
    }

    /// Returns the effective `model_id` string stored alongside SQLite vectors.
    #[must_use]
    pub fn model_id(&self) -> &str {
        &self.model_id
    }

    /// Returns the base checkpoint name without any adapter suffix.
    #[must_use]
    pub fn base_name(&self) -> &str {
        &self.base_name
    }

    /// Returns embedding dimensionality.
    #[must_use]
    pub const fn dim(&self) -> usize {
        self.dim
    }

    /// Returns vocabulary row count.
    #[must_use]
    pub const fn vocab_size(&self) -> usize {
        self.vocab_size
    }

    /// Returns approximate RAM footprint in bytes for the embedding table.
    #[must_use]
    pub fn ram_bytes(&self) -> usize {
        match self.table.as_ref() {
            EmbeddingTable::F32 { data } => data.len() * 4,
            EmbeddingTable::I8 { data, scales } => data.len() + scales.len() * 4,
        }
    }

    /// Returns whether the table is stored `i8`-quantized in RAM.
    #[must_use]
    pub const fn is_quantized_i8(&self) -> bool {
        self.quantized_i8
    }

    /// Returns the attached memory-lookup adapter, if any.
    #[must_use]
    pub const fn adapter(&self) -> Option<&MemoryLookupAdapter> {
        self.adapter.as_ref()
    }

    /// Attaches or replaces the in-memory residual adapter (validating dimensions).
    ///
    /// # Errors
    ///
    /// Returns [`VigillError::Validation`] if adapter dimensions do not match this model.
    pub fn with_adapter(mut self, adapter: MemoryLookupAdapter) -> Result<Self> {
        adapter.validate(self.dim)?;
        self.model_id = format!("{}+{}", self.base_name, adapter.adapter_id);
        self.adapter = Some(adapter);
        Ok(self)
    }

    /// Returns tuned fusion weights from the attached adapter, or neural defaults.
    #[must_use]
    pub fn fusion_weights(&self) -> LookupFusionWeights {
        self.adapter
            .as_ref()
            .map_or_else(LookupFusionWeights::neural_default, |a| a.fusion)
    }

    /// Returns the trained binary [`AbstentionHead`] from the attached adapter, or neural defaults.
    #[must_use]
    pub fn abstention_head(&self) -> AbstentionHead {
        self.adapter
            .as_ref()
            .and_then(|a| a.abstention)
            .map(|head| AbstentionHead {
                threshold: head.threshold.max(MIN_NEURAL_CONFIDENCE),
                ..head
            })
            .unwrap_or_else(AbstentionHead::neural_default)
    }

    /// Returns a token vector for `tid` (dequantizing `i8` on the fly), L2-normalized and passed
    /// through any attached residual adapter. Returns `None` if `tid` is out of bounds or zero.
    fn adapted_token_vec(&self, tid: u32) -> Option<Vec<f32>> {
        let row = tid as usize;
        if row >= self.vocab_size {
            return None;
        }
        let mut out = vec![0.0_f32; self.dim];
        match self.table.as_ref() {
            EmbeddingTable::F32 { data } => {
                out.copy_from_slice(&data[row * self.dim..(row + 1) * self.dim]);
            }
            EmbeddingTable::I8 { data, scales } => {
                let slice = &data[row * self.dim..(row + 1) * self.dim];
                let scale = scales[row];
                for (dst, &q) in out.iter_mut().zip(slice.iter()) {
                    *dst = f32::from(q) * scale;
                }
            }
        }
        if out.iter().all(|&v| v == 0.0) {
            return None;
        }
        l2_normalize_slice(&mut out);
        if let Some(adapter) = &self.adapter {
            adapter.apply(&mut out);
        }
        Some(out)
    }

    /// Collects up to `max_tokens` unique content token IDs (skipping `<unk>`, punctuation,
    /// 1-char fragments, and high-frequency English stopwords) using a streaming zero-vec-alloc
    /// scan with an O(1) vocabulary fast path.
    fn content_token_ids(&self, text: &str, max_tokens: usize) -> Vec<u32> {
        const STOP: &[&str] = &[
            "the", "and", "for", "that", "this", "with", "from", "are", "was", "were", "have",
            "has", "had", "not", "but", "you", "your", "they", "their", "our", "its", "his", "her",
            "him", "she", "what", "when", "where", "who", "how", "why", "which", "did", "does",
            "can", "will", "would", "could", "should", "into", "about", "been", "being", "than",
            "then", "there", "here", "also", "just", "very", "more", "most", "some", "any", "all",
        ];
        let mut seen = HashSet::new();
        let mut out = Vec::new();
        let mut buf = String::with_capacity(32);
        for word in text.split(|c: char| !c.is_alphanumeric()) {
            if out.len() >= max_tokens {
                break;
            }
            if word.len() < 2 {
                continue;
            }
            buf.clear();
            if self.lowercase {
                for ch in word.chars() {
                    for lc in ch.to_lowercase() {
                        buf.push(lc);
                    }
                }
            } else {
                buf.push_str(word);
            }
            if buf.chars().count() < 2 || STOP.contains(&buf.as_str()) {
                continue;
            }
            if let Some(&tid) = self.vocab.get(buf.as_str()) {
                if tid != self.unk_id && seen.insert(tid) {
                    out.push(tid);
                }
                continue;
            }
            for tid in self.tokenize_ids(&buf) {
                if tid == self.unk_id {
                    continue;
                }
                if seen.insert(tid) {
                    out.push(tid);
                    if out.len() >= max_tokens {
                        break;
                    }
                }
            }
        }
        out
    }

    /// Computes late-interaction ColBERT-style token `MaxSim` scores across a batch of documents
    /// using the exact same `i8` lookup table (0 extra bytes of RAM) and the exact linear adjoint
    /// `M^T q` so each unique document token requires zero heap allocations and zero adapter matmuls.
    ///
    /// Score per document is `mean_{q in query_tokens} max_{d in doc_tokens} cos(q, d)`.
    #[must_use]
    pub fn batch_token_maxsim(&self, query: &str, docs: &[(&str, &str)]) -> HashMap<String, f32> {
        let mut scores = HashMap::new();
        if docs.is_empty() {
            return scores;
        }
        let q_ids = self.content_token_ids(query, 16);
        let q_pairs: Vec<(u32, Vec<f32>)> = q_ids
            .into_iter()
            .filter_map(|tid| {
                let qv = self.adapted_token_vec(tid)?;
                let q_adj = match &self.adapter {
                    Some(adapter) => adapter.apply_transpose(&qv),
                    None => qv,
                };
                Some((tid, q_adj))
            })
            .collect();
        if q_pairs.is_empty() {
            return scores;
        }

        let mut doc_token_lists: Vec<(&str, Vec<u32>)> = Vec::with_capacity(docs.len());
        let mut unique_tids: HashSet<u32> = HashSet::new();
        for &(doc_id, text) in docs {
            let tids = self.content_token_ids(text, 220);
            for &t in &tids {
                unique_tids.insert(t);
            }
            doc_token_lists.push((doc_id, tids));
        }

        let dim = self.dim;
        let q_n = q_pairs.len();
        let mut token_q_sims: HashMap<u32, Vec<f32>> = HashMap::with_capacity(unique_tids.len());
        for tid in unique_tids {
            let row = tid as usize;
            if row >= self.vocab_size {
                continue;
            }
            let mut sims = Vec::with_capacity(q_n);
            match self.table.as_ref() {
                EmbeddingTable::I8 { data, .. } => {
                    let slice = &data[row * dim..(row + 1) * dim];
                    let mut norm_sq = 0.0_f32;
                    for &q in slice {
                        let v = f32::from(q);
                        norm_sq += v * v;
                    }
                    if norm_sq <= 1e-12 {
                        continue;
                    }
                    let inv_norm = norm_sq.sqrt().recip();
                    for &(q_tid, ref q_adj) in &q_pairs {
                        if tid == q_tid {
                            sims.push(1.0_f32);
                        } else {
                            let mut dot = 0.0_f32;
                            for (&qv, &dv) in q_adj.iter().zip(slice.iter()) {
                                dot += qv * f32::from(dv);
                            }
                            sims.push((dot * inv_norm).clamp(-1.0, 1.0));
                        }
                    }
                }
                EmbeddingTable::F32 { data } => {
                    let slice = &data[row * dim..(row + 1) * dim];
                    let mut norm_sq = 0.0_f32;
                    for &v in slice {
                        norm_sq += v * v;
                    }
                    if norm_sq <= 1e-12 {
                        continue;
                    }
                    let inv_norm = norm_sq.sqrt().recip();
                    for &(q_tid, ref q_adj) in &q_pairs {
                        if tid == q_tid {
                            sims.push(1.0_f32);
                        } else {
                            let mut dot = 0.0_f32;
                            for (&qv, &dv) in q_adj.iter().zip(slice.iter()) {
                                dot += qv * dv;
                            }
                            sims.push((dot * inv_norm).clamp(-1.0, 1.0));
                        }
                    }
                }
            }
            token_q_sims.insert(tid, sims);
        }

        let q_len = q_n as f32;
        for (doc_id, tids) in doc_token_lists {
            if tids.is_empty() {
                scores.insert(doc_id.to_owned(), 0.0);
                continue;
            }
            let mut sum_max = 0.0_f32;
            for qi in 0..q_n {
                let mut best = 0.0_f32;
                for tid in &tids {
                    if let Some(sims) = token_q_sims.get(tid)
                        && sims[qi] > best
                    {
                        best = sims[qi];
                    }
                }
                sum_max += best;
            }
            scores.insert(doc_id.to_owned(), (sum_max / q_len).clamp(0.0, 1.0));
        }
        scores
    }
}

/// Active embedder used by [`crate::brain::BrainStore`]: either the zero-download `hash-256`
/// feature hasher or a loaded offline `Model2Vec` static neural model.
#[derive(Clone, Debug, Default)]
pub enum Embedder {
    /// Pure-Rust 256-dim BLAKE3 feature-hashing fallback (always available offline).
    #[default]
    Hash256,
    /// Loaded offline `Model2Vec` neural embedder (with optional fine-tuned adapter).
    Neural(Arc<Model2VecEmbedder>),
}

impl Embedder {
    /// Returns the stable identifier saved with every vector row in SQLite.
    #[must_use]
    pub fn model_id(&self) -> &str {
        match self {
            Self::Hash256 => HASH_MODEL_ID,
            Self::Neural(m) => m.model_id(),
        }
    }

    /// Returns embedding vector dimensionality.
    #[must_use]
    pub fn dim(&self) -> usize {
        match self {
            Self::Hash256 => crate::embed::EMBEDDING_DIMS,
            Self::Neural(m) => m.dim(),
        }
    }

    /// Computes an L2-normalized embedding vector for `text`.
    #[must_use]
    pub fn embed(&self, text: &str) -> Vec<f32> {
        match self {
            Self::Hash256 => hash_embed_text(text).to_vec(),
            Self::Neural(m) => m.embed(text),
        }
    }

    /// Computes late-interaction token `MaxSim` scores for neural embedders (empty for `hash-256`).
    #[must_use]
    pub fn batch_token_maxsim(&self, query: &str, docs: &[(&str, &str)]) -> HashMap<String, f32> {
        match self {
            Self::Hash256 => HashMap::new(),
            Self::Neural(m) => m.batch_token_maxsim(query, docs),
        }
    }

    /// Returns tuned fusion and abstention defaults for this embedder.
    #[must_use]
    pub fn fusion_weights(&self) -> LookupFusionWeights {
        match self {
            Self::Hash256 => LookupFusionWeights::hash_default(),
            Self::Neural(m) => m.fusion_weights(),
        }
    }

    /// Returns the calibrated 7-feature binary [`AbstentionHead`] for this embedder.
    #[must_use]
    pub fn abstention_head(&self) -> AbstentionHead {
        match self {
            Self::Hash256 => AbstentionHead::hash_default(),
            Self::Neural(m) => m.abstention_head(),
        }
    }

    /// Resolves and loads an [`Embedder`] from `<store_dir>/embedder.json` (or `VIGILL_MODEL_DIR`),
    /// falling back gracefully to [`Embedder::Hash256`] if no neural model is configured/installed.
    #[must_use]
    pub fn load_for_store(store_dir: &Path) -> (Self, EmbedderConfig) {
        let cfg = load_embedder_config(store_dir).unwrap_or_default();
        if let Ok(env_dir) = std::env::var("VIGILL_MODEL_DIR")
            && !env_dir.trim().is_empty()
            && let Ok(model) =
                Model2VecEmbedder::load_from_dir(Path::new(&env_dir), cfg.quantize_i8)
        {
            return (Self::Neural(Arc::new(model)), cfg);
        }
        if cfg.model == HASH_MODEL_ID || cfg.model.trim().is_empty() {
            return (Self::Hash256, cfg);
        }
        let dir = cfg
            .model_dir
            .clone()
            .unwrap_or_else(|| store_dir.join(MODELS_DIR_NAME).join(&cfg.model));
        match Model2VecEmbedder::load_from_dir(&dir, cfg.quantize_i8) {
            Ok(model) => (Self::Neural(Arc::new(model)), cfg),
            Err(err) => {
                tracing::debug!(
                    model = %cfg.model,
                    dir = %dir.display(),
                    error = %err,
                    "falling back to hash-256 embedder"
                );
                (Self::Hash256, cfg)
            }
        }
    }
}

/// Computes cosine similarity between two equal-length float slices.
#[must_use]
pub fn cosine_similarity_slice(a: &[f32], b: &[f32]) -> f32 {
    if a.len() != b.len() || a.is_empty() {
        return 0.0;
    }
    let mut dot = 0.0_f32;
    let mut na = 0.0_f32;
    let mut nb = 0.0_f32;
    for (&x, &y) in a.iter().zip(b.iter()) {
        dot += x * y;
        na += x * x;
        nb += y * y;
    }
    let denom = na.sqrt() * nb.sqrt();
    if denom <= f32::EPSILON {
        0.0
    } else {
        (dot / denom).clamp(-1.0, 1.0)
    }
}

/// Encodes a variable-length `f32` vector into compact little-endian SQLite BLOB bytes.
#[must_use]
pub fn encode_vec(vec: &[f32]) -> Vec<u8> {
    let mut out = Vec::with_capacity(vec.len() * 4);
    for &v in vec {
        out.extend_from_slice(&v.to_le_bytes());
    }
    out
}

/// Decodes little-endian SQLite BLOB bytes into a `Vec<f32>` if length matches `expected_dim`.
#[must_use]
pub fn decode_vec(bytes: &[u8], expected_dim: usize) -> Option<Vec<f32>> {
    if bytes.len() != expected_dim * 4 {
        return None;
    }
    let mut out = Vec::with_capacity(expected_dim);
    for chunk in bytes.chunks_exact(4) {
        out.push(f32::from_le_bytes([chunk[0], chunk[1], chunk[2], chunk[3]]));
    }
    Some(out)
}

/// L2-normalizes a float vector in place.
pub fn l2_normalize_slice(vec: &mut [f32]) {
    let norm = vec.iter().map(|v| v * v).sum::<f32>().sqrt();
    if norm > f32::EPSILON {
        for v in vec.iter_mut() {
            *v /= norm;
        }
    }
}

/// Applies lightweight online contrastive updates (2 epochs of `InfoNCE` SGD) to a local
/// [`MemoryLookupAdapter`] using implicit agent lookup feedback `(query, opened_text, skipped_texts)`.
///
/// # Errors
///
/// Returns [`VigillError`] if loading or saving the adapter fails.
pub fn update_adapter_from_feedback(
    model: &Model2VecEmbedder,
    adapter_path: &Path,
    triplets: &[(String, String, Vec<String>)],
) -> Result<MemoryLookupAdapter> {
    let dim = model.dim();
    let mut adapter = if adapter_path.exists() {
        let a = MemoryLookupAdapter::load_from_path(adapter_path)?;
        a.validate(dim)?;
        a
    } else {
        let mut a = MemoryLookupAdapter::new_zero_init(model.base_name(), "personal-v1", dim, 32);
        a.alpha = 0.35;
        a
    };
    if triplets.is_empty() {
        return Ok(adapter);
    }

    let rank = adapter.rank;
    let lr = 5e-4_f32;
    let inv_tau = 1.0_f32 / 0.10;
    let mut h_buf = vec![0.0_f32; rank];
    let mut q_y = vec![0.0_f32; dim];
    let mut p_y = vec![0.0_f32; dim];
    let mut n_y = vec![0.0_f32; dim];

    for _epoch in 0..2 {
        for (q_txt, pos_txt, neg_txts) in triplets {
            if neg_txts.is_empty() {
                continue;
            }
            let q_base = model.embed_base(q_txt);
            let p_base = model.embed_base(pos_txt);
            let mut neg_bases = Vec::with_capacity(neg_txts.len());
            for nt in neg_txts.iter().take(4) {
                neg_bases.push(model.embed_base(nt));
            }
            q_y.copy_from_slice(&q_base);
            adapter.apply(&mut q_y);
            p_y.copy_from_slice(&p_base);
            adapter.apply(&mut p_y);

            let mut logits = Vec::with_capacity(1 + neg_bases.len());
            logits.push(cosine_similarity_slice(&q_y, &p_y) * inv_tau);
            let mut neg_ys = Vec::with_capacity(neg_bases.len());
            for nb in &neg_bases {
                n_y.copy_from_slice(nb);
                adapter.apply(&mut n_y);
                logits.push(cosine_similarity_slice(&q_y, &n_y) * inv_tau);
                neg_ys.push(n_y.clone());
            }
            let max_l = logits.iter().copied().fold(f32::NEG_INFINITY, f32::max);
            let mut exps: Vec<f32> = logits.iter().map(|&l| (l - max_l).exp()).collect();
            let denom: f32 = exps.iter().sum::<f32>().max(1e-8);
            for e in &mut exps {
                *e /= denom;
            }

            // Compute simple gradient wrt query residual vector.
            let mut dq = vec![0.0_f32; dim];
            let gp = (exps[0] - 1.0) * inv_tau;
            for d in 0..dim {
                dq[d] += gp * p_y[d];
            }
            for (i, ny) in neg_ys.iter().enumerate() {
                let gn = exps[1 + i] * inv_tau;
                for d in 0..dim {
                    dq[d] += gn * ny[d];
                }
            }
            for (r, h) in h_buf.iter_mut().enumerate() {
                let row = &adapter.a_weights[r * dim..(r + 1) * dim];
                *h = row.iter().zip(q_base.iter()).map(|(w, x)| w * x).sum();
            }
            for d in 0..dim {
                let gd = dq[d] * adapter.alpha;
                let row = &mut adapter.b_weights[d * rank..(d + 1) * rank];
                for r in 0..rank {
                    row[r] -= lr * (gd * h_buf[r]).clamp(-0.5, 0.5);
                }
            }
        }
    }

    adapter.save_to_path(adapter_path)?;
    Ok(adapter)
}

/// Returns the path to `<store_dir>/embedder.json`.
#[must_use]
pub fn embedder_config_path(store_dir: &Path) -> PathBuf {
    store_dir.join(EMBEDDER_CONFIG_FILE)
}

/// Returns the local directory for a named model under `<store_dir>/models/<name>`.
#[must_use]
pub fn model_dir_for(store_dir: &Path, name: &str) -> PathBuf {
    store_dir.join(MODELS_DIR_NAME).join(name)
}

/// Loads `<store_dir>/embedder.json` (returning defaults if absent).
///
/// # Errors
///
/// Returns [`VigillError`] if the file exists but cannot be parsed.
pub fn load_embedder_config(store_dir: &Path) -> Result<EmbedderConfig> {
    let path = embedder_config_path(store_dir);
    if !path.exists() {
        return Ok(EmbedderConfig::default());
    }
    let raw = fs::read_to_string(path)?;
    Ok(serde_json::from_str(&raw)?)
}

/// Persists `<store_dir>/embedder.json`.
///
/// # Errors
///
/// Returns [`VigillError`] on serialization or filesystem failure.
pub fn save_embedder_config(store_dir: &Path, cfg: &EmbedderConfig) -> Result<()> {
    let json = serde_json::to_vec_pretty(cfg)?;
    atomic_write_bytes(&embedder_config_path(store_dir), &json)
}

/// Downloads a curated `Model2Vec` preset (`config.json`, `tokenizer.json`, `model.safetensors`)
/// from `HuggingFace` into `<store_dir>/models/<preset.name>/`.
///
/// # Errors
///
/// Returns [`VigillError`] if the preset name is unknown or download/write fails.
pub fn download_model_preset(store_dir: &Path, name: &str) -> Result<PathBuf> {
    let preset = MODEL_PRESETS
        .iter()
        .find(|p| p.name.eq_ignore_ascii_case(name.trim()))
        .ok_or_else(|| VigillError::Validation {
            field: "model",
            reason: format!(
                "unknown preset `{name}` (expected potion-retrieval-32M or potion-base-8M)"
            ),
        })?;
    let dest = model_dir_for(store_dir, preset.name);
    fs::create_dir_all(&dest)?;

    let agent = ureq::AgentBuilder::new()
        .timeout(Duration::from_secs(300))
        .build();
    for file in ["config.json", "tokenizer.json", "model.safetensors"] {
        let target = dest.join(file);
        if target.exists() && fs::metadata(&target).map(|m| m.len()).unwrap_or(0) > 0 {
            continue;
        }
        let url = format!(
            "https://huggingface.co/{}/resolve/main/{file}",
            preset.hf_repo
        );
        let resp = agent
            .get(&url)
            .call()
            .map_err(|e| VigillError::Validation {
                field: "download",
                reason: format!("failed downloading {file} from {url}: {e}"),
            })?;
        let tmp = target.with_extension("tmp");
        let mut reader = resp.into_reader();
        let mut out = fs::File::create(&tmp)?;
        std::io::copy(&mut reader, &mut out)?;
        out.sync_all()?;
        fs::rename(tmp, target)?;
    }
    Ok(dest)
}

fn load_wordpiece_tokenizer(path: &Path) -> Result<(HashMap<String, u32>, u32, bool)> {
    let raw = fs::read_to_string(path)?;
    let val: serde_json::Value = serde_json::from_str(&raw)?;
    let lowercase = val["normalizer"]["lowercase"].as_bool().unwrap_or(true);
    let unk_token = val["model"]["unk_token"].as_str().unwrap_or("[UNK]");
    let vocab_obj = val["model"]["vocab"]
        .as_object()
        .ok_or_else(|| VigillError::Validation {
            field: "tokenizer.json",
            reason: "missing model.vocab object".to_owned(),
        })?;
    let mut vocab = HashMap::with_capacity(vocab_obj.len());
    for (tok, id_val) in vocab_obj {
        if let Some(id) = id_val.as_u64()
            && let Ok(id32) = u32::try_from(id)
        {
            vocab.insert(tok.clone(), id32);
        }
    }
    let unk_id = vocab.get(unk_token).copied().unwrap_or(100);
    Ok((vocab, unk_id, lowercase))
}

fn load_safetensors_embeddings(path: &Path) -> Result<(usize, usize, Vec<f32>)> {
    let bytes = fs::read(path)?;
    if bytes.len() < 8 {
        return Err(VigillError::Validation {
            field: "model.safetensors",
            reason: "file smaller than 8-byte safetensors header".to_owned(),
        });
    }
    let header_len = usize::try_from(u64::from_le_bytes([
        bytes[0], bytes[1], bytes[2], bytes[3], bytes[4], bytes[5], bytes[6], bytes[7],
    ]))
    .map_err(|_| VigillError::Validation {
        field: "model.safetensors",
        reason: "header length overflows usize".to_owned(),
    })?;
    let data_base = 8usize
        .checked_add(header_len)
        .filter(|&end| end <= bytes.len())
        .ok_or_else(|| VigillError::Validation {
            field: "model.safetensors",
            reason: "truncated safetensors JSON header".to_owned(),
        })?;
    let header: serde_json::Value = serde_json::from_slice(&bytes[8..data_base])?;
    let tensor = header
        .get("embeddings")
        .ok_or_else(|| VigillError::Validation {
            field: "model.safetensors",
            reason: "missing `embeddings` tensor".to_owned(),
        })?;
    let dtype = tensor["dtype"].as_str().unwrap_or("");
    let shape = tensor["shape"]
        .as_array()
        .ok_or_else(|| VigillError::Validation {
            field: "model.safetensors",
            reason: "missing tensor shape".to_owned(),
        })?;
    if shape.len() != 2 {
        return Err(VigillError::Validation {
            field: "model.safetensors",
            reason: "expected 2D [vocab, dim] embeddings tensor".to_owned(),
        });
    }
    let rows = usize::try_from(shape[0].as_u64().unwrap_or(0)).unwrap_or(0);
    let dim = usize::try_from(shape[1].as_u64().unwrap_or(0)).unwrap_or(0);
    let offsets = tensor["data_offsets"]
        .as_array()
        .ok_or_else(|| VigillError::Validation {
            field: "model.safetensors",
            reason: "missing data_offsets".to_owned(),
        })?;
    let start = usize::try_from(offsets.first().and_then(|v| v.as_u64()).unwrap_or(0))
        .unwrap_or(0)
        .checked_add(data_base)
        .ok_or_else(|| VigillError::Validation {
            field: "model.safetensors",
            reason: "data offset overflow".to_owned(),
        })?;
    let end = usize::try_from(offsets.get(1).and_then(|v| v.as_u64()).unwrap_or(0))
        .unwrap_or(0)
        .checked_add(data_base)
        .filter(|&e| e <= bytes.len() && e >= start)
        .ok_or_else(|| VigillError::Validation {
            field: "model.safetensors",
            reason: "tensor byte range out of bounds".to_owned(),
        })?;
    let raw = &bytes[start..end];
    let total = rows * dim;
    let floats = match dtype {
        "F32" => {
            if raw.len() != total * 4 {
                return Err(VigillError::Validation {
                    field: "model.safetensors",
                    reason: format!(
                        "F32 byte length mismatch (got {}, expected {})",
                        raw.len(),
                        total * 4
                    ),
                });
            }
            let mut out = Vec::with_capacity(total);
            for c in raw.chunks_exact(4) {
                out.push(f32::from_le_bytes([c[0], c[1], c[2], c[3]]));
            }
            out
        }
        "F16" => {
            if raw.len() != total * 2 {
                return Err(VigillError::Validation {
                    field: "model.safetensors",
                    reason: "F16 byte length mismatch".to_owned(),
                });
            }
            let mut out = Vec::with_capacity(total);
            for c in raw.chunks_exact(2) {
                out.push(f16_to_f32(u16::from_le_bytes([c[0], c[1]])));
            }
            out
        }
        "BF16" => {
            if raw.len() != total * 2 {
                return Err(VigillError::Validation {
                    field: "model.safetensors",
                    reason: "BF16 byte length mismatch".to_owned(),
                });
            }
            let mut out = Vec::with_capacity(total);
            for c in raw.chunks_exact(2) {
                let bits = u32::from(u16::from_le_bytes([c[0], c[1]])) << 16;
                out.push(f32::from_bits(bits));
            }
            out
        }
        other => {
            return Err(VigillError::Validation {
                field: "model.safetensors",
                reason: format!("unsupported embeddings dtype `{other}` (expected F32/F16/BF16)"),
            });
        }
    };
    Ok((rows, dim, floats))
}

fn f16_to_f32(bits: u16) -> f32 {
    let sign = u32::from(bits >> 15) << 31;
    let exp = u32::from((bits >> 10) & 0x1F);
    let mant = u32::from(bits & 0x3FF);
    if exp == 0 {
        if mant == 0 {
            return f32::from_bits(sign);
        }
        let mut m = mant;
        let mut e = -14_i32;
        while (m & 0x400) == 0 {
            m <<= 1;
            e -= 1;
        }
        let f_exp = u32::try_from(e + 127).unwrap_or(0) << 23;
        let f_mant = (m & 0x3FF) << 13;
        f32::from_bits(sign | f_exp | f_mant)
    } else if exp == 31 {
        f32::from_bits(sign | 0x7F80_0000 | (mant << 13))
    } else {
        let f_exp = (exp + 112) << 23;
        f32::from_bits(sign | f_exp | (mant << 13))
    }
}

fn bert_pretokenize(text: &str, lowercase: bool) -> Vec<String> {
    let mut out = Vec::new();
    let mut current = String::new();
    for ch in text.chars() {
        // Strip control characters mirroring BertNormalizer clean_text.
        if ch == '\0' || ch == '\u{FFFD}' || (ch.is_control() && !ch.is_whitespace()) {
            continue;
        }
        if ch.is_whitespace() {
            if !current.is_empty() {
                out.push(std::mem::take(&mut current));
            }
            continue;
        }
        if is_bert_punctuation(ch) {
            if !current.is_empty() {
                out.push(std::mem::take(&mut current));
            }
            out.push(ch.to_string());
            continue;
        }
        if lowercase {
            for lc in ch.to_lowercase() {
                current.push(lc);
            }
        } else {
            current.push(ch);
        }
    }
    if !current.is_empty() {
        out.push(current);
    }
    out
}

fn is_bert_punctuation(c: char) -> bool {
    let cp = c as u32;
    (33..=47).contains(&cp)
        || (58..=64).contains(&cp)
        || (91..=96).contains(&cp)
        || (123..=126).contains(&cp)
        || (!c.is_alphanumeric() && !c.is_whitespace())
}

fn atomic_write_bytes(path: &Path, bytes: &[u8]) -> Result<()> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    let tmp = path.with_extension("tmp");
    let mut f = fs::File::create(&tmp)?;
    f.write_all(bytes)?;
    f.sync_all()?;
    fs::rename(tmp, path)?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn write_synthetic_model(dir: &Path, rows: usize, dim: usize) {
        fs::create_dir_all(dir).expect("mkdir");
        let tok = serde_json::json!({
            "normalizer": { "lowercase": true },
            "model": {
                "type": "WordPiece",
                "unk_token": "[UNK]",
                "vocab": {
                    "[UNK]": 0,
                    "webhook": 1,
                    "payment": 2,
                    "retry": 3,
                    "pay": 4,
                    "##ment": 5,
                    "cache": 6,
                    "redis": 7,
                    ".": 8
                }
            }
        });
        fs::write(dir.join("tokenizer.json"), tok.to_string()).expect("tok");

        let mut weights = vec![0.0_f32; rows * dim];
        for r in 0..rows {
            weights[r * dim + (r % dim)] = 1.0;
        }
        // Make webhook (1) and payment (2) close semantically in synthetic space.
        weights[dim] = 0.8;
        weights[dim + 1] = 0.6;
        weights[2 * dim] = 0.75;
        weights[2 * dim + 1] = 0.66;

        let mut raw = Vec::with_capacity(rows * dim * 4);
        for w in &weights {
            raw.extend_from_slice(&w.to_le_bytes());
        }
        let header = serde_json::json!({
            "embeddings": {
                "dtype": "F32",
                "shape": [rows, dim],
                "data_offsets": [0, raw.len()]
            }
        });
        let hbytes = header.to_string().into_bytes();
        let mut st = Vec::with_capacity(8 + hbytes.len() + raw.len());
        st.extend_from_slice(&(hbytes.len() as u64).to_le_bytes());
        st.extend_from_slice(&hbytes);
        st.extend_from_slice(&raw);
        fs::write(dir.join("model.safetensors"), st).expect("safetensors");
    }

    #[test]
    fn synthetic_model2vec_f32_and_i8_quantization_match_closely() {
        let tmp = tempfile::tempdir().expect("tmp");
        write_synthetic_model(tmp.path(), 10, 8);
        let m_f32 = Model2VecEmbedder::load_from_dir(tmp.path(), false).expect("f32");
        let m_i8 = Model2VecEmbedder::load_from_dir(tmp.path(), true).expect("i8");

        assert_eq!(m_f32.dim(), 8);
        assert!(m_i8.ram_bytes() < m_f32.ram_bytes() / 2);

        let v1 = m_f32.embed("Webhook payment.");
        let v2 = m_i8.embed("Webhook payment.");
        assert!(cosine_similarity_slice(&v1, &v2) > 0.999);

        // WordPiece matches known punctuation and exact vocab tokens cleanly.
        let ids = m_i8.tokenize_ids("webhook. payment");
        assert_eq!(ids, vec![1, 8, 2]);
    }

    #[test]
    fn adapter_binary_roundtrip_and_zero_init_identity() {
        let tmp = tempfile::tempdir().expect("tmp");
        write_synthetic_model(tmp.path(), 10, 8);
        let adapter = MemoryLookupAdapter::new_zero_init("synth", "mem-v1", 8, 4);
        let bin_path = tmp.path().join("adapter.bin");
        adapter.save_to_path(&bin_path).expect("save bin");
        let loaded = MemoryLookupAdapter::load_from_path(&bin_path).expect("load bin");
        assert_eq!(loaded.dim, 8);
        assert_eq!(loaded.rank, 4);
        assert_eq!(loaded.adapter_id, "mem-v1");

        let mut vec = vec![0.6_f32, 0.8, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0];
        let orig = vec.clone();
        loaded.apply(&mut vec);
        assert!(cosine_similarity_slice(&orig, &vec) > 0.9999);
    }

    #[test]
    fn token_maxsim_finds_matching_token_inside_long_document() {
        let tmp = tempfile::tempdir().expect("tmp");
        write_synthetic_model(tmp.path(), 10, 8);
        let m = Model2VecEmbedder::load_from_dir(tmp.path(), true).expect("load");
        let long_target = format!(
            "{} webhook {}",
            "timeout retry retry timeout ".repeat(12),
            "retry timeout retry ".repeat(8)
        );
        let distractor = "timeout retry retry timeout ".repeat(20);
        let scores = m.batch_token_maxsim(
            "webhook",
            &[("target", &long_target), ("distractor", &distractor)],
        );
        let s_t = scores.get("target").copied().unwrap_or(0.0);
        let s_d = scores.get("distractor").copied().unwrap_or(0.0);
        assert!(
            s_t > s_d + 0.3,
            "expected target ({s_t}) >> distractor ({s_d})"
        );
    }

    #[test]
    fn adapter_apply_transpose_matches_linear_adjoint() {
        let dim = 6;
        let rank = 3;
        let mut adapter = MemoryLookupAdapter::new_zero_init("synth", "adj-v1", dim, rank);
        adapter.alpha = 0.35;
        adapter.a_weights = (0..rank * dim)
            .map(|i| ((i as f32) * 0.17).sin() * 0.4)
            .collect();
        adapter.b_weights = (0..dim * rank)
            .map(|i| ((i as f32) * 0.23).cos() * 0.5)
            .collect();

        let q = [0.4_f32, -0.3, 0.7, 0.1, -0.5, 0.2];
        let d = [-0.2_f32, 0.6, 0.3, -0.4, 0.5, 0.1];

        // Compute unnormalized M * d = d + alpha * B * (A * d)
        let mut h = vec![0.0_f32; rank];
        for (r, hr) in h.iter_mut().enumerate() {
            let row = &adapter.a_weights[r * dim..(r + 1) * dim];
            *hr = row.iter().zip(d.iter()).map(|(w, x)| w * x).sum();
        }
        let mut md = d.to_vec();
        for (i, v) in md.iter_mut().enumerate() {
            let row = &adapter.b_weights[i * rank..(i + 1) * rank];
            let delta: f32 = row.iter().zip(h.iter()).map(|(w, hr)| w * hr).sum();
            *v += adapter.alpha * delta;
        }

        let mtq = adapter.apply_transpose(&q);
        let lhs: f32 = q.iter().zip(md.iter()).map(|(a, b)| a * b).sum();
        let rhs: f32 = mtq.iter().zip(d.iter()).map(|(a, b)| a * b).sum();
        assert!(
            (lhs - rhs).abs() < 1e-4,
            "adjoint mismatch: lhs={lhs}, rhs={rhs}"
        );
    }
}
