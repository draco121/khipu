//! Zero-dependency pure-Rust local semantic embeddings for hybrid RRF recall and deduplication.
//!
//! Combines `camelCase`/`snake_case` splitting, lightweight suffix stemming, engineering domain
//! concept projection, character 3-grams, and BLAKE3 signed random feature hashing into a compact
//! 256-dimensional L2-normalized vector (`1 KB` per capsule in SQLite).

/// Fixed dimensionality of local semantic vectors.
pub const EMBEDDING_DIMS: usize = 256;

/// L2-normalized local semantic embedding vector.
pub type Embedding = [f32; EMBEDDING_DIMS];

const STOP_WORDS: &[&str] = &[
    "an", "as", "at", "be", "by", "if", "in", "is", "it", "of", "on", "or", "so", "to", "us", "we",
    "the", "and", "for", "with", "this", "that", "from", "into", "have", "been", "will", "when",
    "what", "where", "which", "there", "their", "about", "should", "would", "could", "also",
    "only", "just", "very", "more", "some", "such", "than", "then", "them", "they", "your", "ours",
    "does", "done", "make", "made", "used", "using", "are", "was", "were", "has", "had", "can",
    "may", "all", "any", "but", "our", "out", "you", "its", "via", "per",
];

/// Domain concept clusters enabling cross-terminology recall (e.g. "Stripe webhook duplicate"
/// matching "idempotent payment callback") without external model downloads.
const CONCEPT_GROUPS: &[(&str, &[&str])] = &[
    (
        "concept:idempotency",
        &[
            "idempot", "duplicat", "dedup", "retri", "retry", "replay", "twice", "once", "repeat",
        ],
    ),
    (
        "concept:payment",
        &[
            "stripe",
            "payment",
            "pay",
            "bill",
            "checkout",
            "invoic",
            "charg",
            "refund",
            "payout",
            "subscript",
        ],
    ),
    (
        "concept:webhook",
        &[
            "webhook", "callback", "hook", "event", "notif", "dispatch", "payload", "signatur",
        ],
    ),
    (
        "concept:auth",
        &[
            "auth", "oauth", "jwt", "token", "session", "login", "signin", "bearer", "credenti",
            "secret", "apikey", "password", "sso",
        ],
    ),
    (
        "concept:database",
        &[
            "sql", "sqlite", "postgres", "mysql", "mariadb", "databas", "db", "queri", "query",
            "schema", "migrat", "index", "tabl", "transact", "wal",
        ],
    ),
    (
        "concept:cache",
        &[
            "cach", "redis", "valkey", "memcach", "memoiz", "ttl", "evict", "invalid", "prefix",
        ],
    ),
    (
        "concept:error",
        &[
            "error", "fail", "crash", "panic", "except", "bug", "regress", "broken", "deadend",
            "timeout", "refus", "fault",
        ],
    ),
    (
        "concept:concurrency",
        &[
            "lock", "mutex", "deadlock", "race", "concurr", "parallel", "async", "thread",
            "atomic", "channel", "queue", "busy",
        ],
    ),
    (
        "concept:packaging",
        &[
            "pnpm", "npm", "yarn", "bun", "cargo", "crate", "pip", "uv", "poetry", "packag",
            "depend", "lockfil", "monorepo",
        ],
    ),
    (
        "concept:testing",
        &[
            "test", "spec", "assert", "mock", "fixtur", "ci", "lint", "clippi", "check", "verifi",
        ],
    ),
    (
        "concept:git",
        &[
            "git", "branch", "merg", "rebas", "commit", "checkout", "worktre", "diff", "cherri",
        ],
    ),
    (
        "concept:ast",
        &[
            "ast", "treesitt", "symbol", "parser", "syntax", "anchor", "drift", "orphan",
            "refactor",
        ],
    ),
    (
        "concept:network",
        &[
            "http", "https", "grpc", "tcp", "tls", "ssl", "socket", "proxi", "cors", "endpoint",
            "rout", "api", "rest",
        ],
    ),
    (
        "concept:deploy",
        &[
            "deploy", "docker", "contain", "kubernet", "k8s", "helm", "cloud", "releas", "build",
            "compil", "binari",
        ],
    ),
    (
        "concept:perf",
        &[
            "perf",
            "slow",
            "latenc",
            "throughput",
            "memori",
            "alloc",
            "profil",
            "bench",
            "optim",
            "bottleneck",
        ],
    ),
];

/// Computes a deterministic 256-dimensional L2-normalized semantic vector for `text`.
#[must_use]
pub fn embed_text(text: &str) -> Embedding {
    let mut vec = [0.0f32; EMBEDDING_DIMS];
    let stems = tokenize_and_stem(text);
    if stems.is_empty() {
        return vec;
    }

    for (idx, stem) in stems.iter().enumerate() {
        // 1. Stemmed token feature
        project_feature(&mut vec, &format!("tok:{stem}"), 2.0);

        // 2. Character 3-grams for morphological/typo resilience
        let bytes = stem.as_bytes();
        if bytes.len() >= 4 {
            for win in bytes.windows(3) {
                if let Ok(gram) = std::str::from_utf8(win) {
                    project_feature(&mut vec, &format!("g3:{gram}"), 0.45);
                }
            }
        }

        // 3. Domain concept cluster projection
        for &(concept, members) in CONCEPT_GROUPS {
            if members
                .iter()
                .any(|m| stem == *m || (m.len() >= 4 && stem.starts_with(m)))
            {
                project_feature(&mut vec, concept, 1.65);
            }
        }

        // 4. Adjacent token bigrams
        if let Some(next) = stems.get(idx + 1) {
            project_feature(&mut vec, &format!("bi:{stem}_{next}"), 0.85);
        }
    }

    normalize(&mut vec);
    vec
}

/// Computes cosine similarity between two embeddings in `[-1.0, 1.0]`.
#[must_use]
pub fn cosine_similarity(a: &Embedding, b: &Embedding) -> f32 {
    let mut dot = 0.0f32;
    let mut na = 0.0f32;
    let mut nb = 0.0f32;
    for i in 0..EMBEDDING_DIMS {
        dot += a[i] * b[i];
        na += a[i] * a[i];
        nb += b[i] * b[i];
    }
    let denom = na.sqrt() * nb.sqrt();
    if denom <= f32::EPSILON {
        0.0
    } else {
        (dot / denom).clamp(-1.0, 1.0)
    }
}

/// Encodes an [`Embedding`] into little-endian bytes (`1024` bytes) for SQLite BLOB storage.
#[must_use]
pub fn encode_embedding(vec: &Embedding) -> Vec<u8> {
    let mut out = Vec::with_capacity(EMBEDDING_DIMS * 4);
    for &v in vec {
        out.extend_from_slice(&v.to_le_bytes());
    }
    out
}

/// Decodes little-endian SQLite BLOB bytes back into an [`Embedding`].
#[must_use]
pub fn decode_embedding(bytes: &[u8]) -> Option<Embedding> {
    if bytes.len() != EMBEDDING_DIMS * 4 {
        return None;
    }
    let mut out = [0.0f32; EMBEDDING_DIMS];
    for (i, chunk) in bytes.chunks_exact(4).enumerate() {
        let arr: [u8; 4] = chunk.try_into().ok()?;
        out[i] = f32::from_le_bytes(arr);
    }
    Some(out)
}

/// Tokenizes identifiers (`camelCase`, `snake_case`, punctuation), strips stop words while
/// preserving negation terms (`not`, `never`, `no`, `avoid`), and applies conservative suffix stemming.
#[must_use]
pub fn tokenize_and_stem(text: &str) -> Vec<String> {
    let mut tokens = Vec::new();
    let mut current = String::new();
    let mut prev_lower = false;

    for ch in text.chars() {
        if ch.is_ascii_alphanumeric() {
            if prev_lower && ch.is_ascii_uppercase() && !current.is_empty() {
                push_if_kept(&mut tokens, &current);
                current.clear();
            }
            prev_lower = ch.is_ascii_lowercase();
            current.push(ch.to_ascii_lowercase());
        } else {
            if !current.is_empty() {
                push_if_kept(&mut tokens, &current);
                current.clear();
            }
            prev_lower = false;
        }
    }
    if !current.is_empty() {
        push_if_kept(&mut tokens, &current);
    }
    tokens
}

fn push_if_kept(out: &mut Vec<String>, raw: &str) {
    if raw.len() < 2 || STOP_WORDS.contains(&raw) {
        return;
    }
    out.push(stem_token(raw));
}

fn stem_token(tok: &str) -> String {
    if tok.len() <= 3 {
        return tok.to_owned();
    }
    if let Some(base) = tok.strip_suffix("ies")
        && base.len() >= 2
    {
        return format!("{base}y");
    }
    for suffix in [
        "ation", "ition", "ingly", "edly", "ment", "ness", "able", "ible", "tion", "sion", "ency",
        "ancy", "ing", "ed", "es", "ly", "er", "or",
    ] {
        if let Some(base) = tok.strip_suffix(suffix)
            && base.len() >= 4
        {
            return base.to_owned();
        }
    }
    if let Some(base) = tok.strip_suffix('s')
        && base.len() >= 3
        && !base.ends_with('s')
    {
        return base.to_owned();
    }
    tok.to_owned()
}

fn project_feature(vec: &mut Embedding, feature: &str, weight: f32) {
    let digest = blake3::hash(feature.as_bytes());
    let b = digest.as_bytes();
    let idx1 = usize::from(b[0]);
    let sign1 = if b[1] & 1 == 0 { 1.0 } else { -1.0 };
    let idx2 = usize::from(b[2]);
    let sign2 = if b[3] & 1 == 0 { 1.0 } else { -1.0 };

    vec[idx1] += sign1 * weight;
    vec[idx2] += sign2 * weight;
}

fn normalize(vec: &mut Embedding) {
    let norm = vec.iter().map(|v| v * v).sum::<f32>().sqrt();
    if norm > f32::EPSILON {
        for v in vec.iter_mut() {
            *v /= norm;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn synonymous_engineering_queries_score_high_without_exact_keyword_overlap() {
        let q = embed_text("Stripe webhook duplicate");
        let doc_related = embed_text("Idempotent payment callback handling");
        let doc_unrelated = embed_text("Configure Docker Kubernetes helm chart");

        let sim_related = cosine_similarity(&q, &doc_related);
        let sim_unrelated = cosine_similarity(&q, &doc_unrelated);
        assert!(
            sim_related > 0.30,
            "expected semantic match > 0.30, got {sim_related:.3}"
        );
        assert!(
            sim_related > sim_unrelated + 0.20,
            "related ({sim_related:.3}) should clearly outrank unrelated ({sim_unrelated:.3})"
        );
    }

    #[test]
    fn camel_case_and_stemming_normalize_identifiers() {
        let a = embed_text("verifyWebhookSignature");
        let b = embed_text("verifying webhook signatures");
        let sim = cosine_similarity(&a, &b);
        assert!(
            sim > 0.55,
            "expected camelCase & stemmed phrases to align closely, got {sim:.3}"
        );
    }

    #[test]
    fn encode_decode_roundtrip_is_exact() {
        let v = embed_text("Use pnpm in this monorepo");
        let bytes = encode_embedding(&v);
        assert_eq!(bytes.len(), EMBEDDING_DIMS * 4);
        let decoded = decode_embedding(&bytes).expect("decode");
        assert_eq!(v, decoded);
    }

    #[test]
    fn edge_cases_empty_zero_vectors_and_short_blob() {
        let empty = embed_text("the a of");
        assert!(empty.iter().all(|&x| x == 0.0));
        assert_eq!(cosine_similarity(&empty, &empty), 0.0);
        assert!(decode_embedding(&[0u8; 8]).is_none());

        let stems = tokenize_and_stem("queries databases processes cats");
        assert!(stems.contains(&"query".to_owned()));
        assert!(stems.contains(&"cat".to_owned()));
    }
}
