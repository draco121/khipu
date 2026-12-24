//! Zero-LLM deterministic entity extraction, sub-millisecond query routing, and offline
//! dual-vector Graph-Modified Embeddings (inspired by Santi et al., arXiv:2610.18410).
//!
//! Keeps original semantic vectors (`e_i`) intact alongside graph-smoothed vectors
//! (`g_i = L2Norm((1 - beta) * e_i + beta * weighted_mean(e_neighbors))`), recovering
//! multi-hop and entity-connected evidence without running a graph database or LLM on write.

use crate::neural::l2_normalize_slice;
use std::collections::{BTreeSet, HashMap};

/// Maximum canonical entities persisted on a single brain note.
pub const MAX_NOTE_ENTITIES: usize = 24;

/// Maximum undirected neighbors aggregated per node during graph smoothing.
const MAX_GRAPH_NEIGHBORS: usize = 12;

/// Maximum temporal adjacency window in seconds for same-tool sequential notes (10 minutes).
const TEMPORAL_ADJ_WINDOW_SECS: i64 = 600;

/// Maximum document frequency for an entity to create graph edges (prevents ubiquitous hub noise).
const MAX_ENTITY_DF: usize = 15;

/// Deterministic query route classifying retrieval intent in `< 0.1 ms` (zero LLM).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum QueryRoute {
    /// Standard factual or general lookup.
    General,
    /// Time-, date-, or ordering-sensitive query (`when`, `before`, `after`, `last week`, years).
    Temporal,
    /// User preference, rule, convention, or recommendation query.
    Preference,
    /// Code-symbol, debugging, error, or dead-end query.
    Troubleshooting,
    /// Relational, multi-entity, or cross-session aggregation query.
    MultiHop,
}

impl QueryRoute {
    /// Canonical lowercase wire name.
    #[must_use]
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::General => "general",
            Self::Temporal => "temporal",
            Self::Preference => "preference",
            Self::Troubleshooting => "troubleshooting",
            Self::MultiHop => "multi-hop",
        }
    }
}

const ENTITY_STOPWORDS: &[&str] = &[
    "the",
    "what",
    "when",
    "where",
    "who",
    "whom",
    "whose",
    "which",
    "how",
    "why",
    "session",
    "user",
    "assistant",
    "speaker",
    "chunk",
    "today",
    "yesterday",
    "tomorrow",
    "yes",
    "no",
    "yeah",
    "yep",
    "nope",
    "hey",
    "hi",
    "hello",
    "well",
    "just",
    "also",
    "then",
    "that",
    "this",
    "these",
    "those",
    "here",
    "there",
    "some",
    "many",
    "most",
    "very",
    "good",
    "great",
    "nice",
    "sure",
    "okay",
    "ok",
    "thanks",
    "thank",
    "please",
    "maybe",
    "actually",
    "really",
    "probably",
    "definitely",
    "now",
    "after",
    "before",
    "during",
    "because",
    "however",
    "while",
    "since",
    "until",
    "would",
    "could",
    "should",
    "can",
    "will",
    "let",
    "got",
    "wow",
    "oh",
    "ah",
    "and",
    "but",
    "for",
    "with",
    "from",
    "about",
    "into",
    "have",
    "has",
    "had",
    "are",
    "was",
    "were",
    "did",
    "does",
    "not",
    "you",
    "your",
    "she",
    "her",
    "his",
    "him",
    "they",
    "their",
    "our",
    "its",
];

const STRUCTURAL_LABELS: &[&str] = &[
    "user",
    "assistant",
    "fact",
    "decision",
    "dead-end",
    "preference",
    "procedure",
    "milestone",
    "inbox",
    "locomo",
    "longmemeval",
    "longmemeval-inbox",
    "personamem",
    "memoryagentbench",
];

const MONTHS: &[&str] = &[
    "january",
    "february",
    "march",
    "april",
    "may",
    "june",
    "july",
    "august",
    "september",
    "october",
    "november",
    "december",
];

/// Deterministically extracts up to [`MAX_NOTE_ENTITIES`] canonical lowercase entities
/// (proper nouns, code symbols, file paths, years/months, config numbers, and non-generic labels).
#[must_use]
pub fn extract_entities(title: &str, body: &str, labels: &[String]) -> Vec<String> {
    let mut out: BTreeSet<String> = BTreeSet::new();

    // 1. Non-generic explicit labels.
    for lbl in labels {
        let low = lbl.trim().to_ascii_lowercase();
        if low.len() < 3
            || STRUCTURAL_LABELS.contains(&low.as_str())
            || low.starts_with("sid-")
            || low.starts_with("dia-")
        {
            continue;
        }
        out.insert(low);
    }

    // 2. Scan title + bounded body prefix so ingestion stays fast on huge notes.
    let combined = if body.len() > 2400 {
        let mut end = 2400;
        while end > 0 && !body.is_char_boundary(end) {
            end -= 1;
        }
        format!("{title}\n{}", &body[..end])
    } else {
        format!("{title}\n{body}")
    };

    let raw_tokens: Vec<&str> = combined.split_whitespace().collect();
    let mut prev_proper: Option<String> = None;

    for (idx, raw) in raw_tokens.iter().enumerate() {
        let tok = raw.trim_matches(|c: char| {
            !c.is_ascii_alphanumeric() && c != '_' && c != ':' && c != '.' && c != '/' && c != '-'
        });
        if tok.is_empty() {
            prev_proper = None;
            continue;
        }
        let low = tok.to_ascii_lowercase();

        // Code paths, scoped symbols, snake_case, camelCase, PascalCase, versions/ports.
        let is_file = [
            ".rs", ".ts", ".tsx", ".js", ".jsx", ".py", ".go", ".sql", ".md", ".json", ".toml",
            ".yaml", ".yml",
        ]
        .iter()
        .any(|ext| low.ends_with(ext));
        let is_code_sym = tok.contains('_')
            || tok.contains("::")
            || is_file
            || has_internal_uppercase(tok)
            || (tok.starts_with('v')
                && tok.len() >= 3
                && tok.as_bytes().get(1).is_some_and(u8::is_ascii_digit));

        if is_code_sym && low.len() >= 3 {
            let cleaned = low.trim_matches(|c: char| c == '.' || c == ':' || c == '-');
            if !cleaned.is_empty() {
                out.insert(cleaned.to_owned());
            }
            prev_proper = None;
            continue;
        }

        // Years (1990..=2035) and standalone config numbers (e.g. port 5432.).
        let num_tok = tok.trim_end_matches('.');
        if num_tok.len() == 4
            && num_tok.chars().all(|c| c.is_ascii_digit())
            && let Ok(yr) = num_tok.parse::<u32>()
            && (1990..=2035).contains(&yr)
        {
            out.insert(num_tok.to_owned());
            prev_proper = None;
            continue;
        }
        if (3..=6).contains(&num_tok.len())
            && num_tok.chars().all(|c| c.is_ascii_digit())
            && idx > 0
            && raw_tokens[idx - 1]
                .to_ascii_lowercase()
                .trim_matches(':')
                .eq_ignore_ascii_case("port")
        {
            out.insert(format!("port:{num_tok}"));
            prev_proper = None;
            continue;
        }

        // Month names.
        if MONTHS.contains(&low.as_str()) {
            out.insert(low);
            prev_proper = None;
            continue;
        }

        // Proper nouns (capitalized alphabetic words not in sentence-start stopword list).
        let starts_upper = tok.chars().next().is_some_and(char::is_uppercase);
        let mostly_alpha = tok.chars().filter(|c| c.is_ascii_alphabetic()).count() >= 3;
        let clean_prop = low.trim_matches(|c: char| !c.is_ascii_alphanumeric());
        if starts_upper
            && mostly_alpha
            && !ENTITY_STOPWORDS.contains(&clean_prop)
            && !tok.chars().all(|c| c.is_uppercase() || !c.is_alphabetic())
        {
            if let Some(ref prev) = prev_proper {
                // Capture 2-word proper noun phrases like "elm studio" or "our mutual".
                let phrase = format!("{prev} {clean_prop}");
                if phrase.len() <= 36 {
                    out.insert(phrase);
                }
            }
            out.insert(clean_prop.to_owned());
            prev_proper = Some(clean_prop.to_owned());
        } else {
            prev_proper = None;
        }

        if out.len() >= MAX_NOTE_ENTITIES * 2 {
            break;
        }
    }

    let mut result: Vec<String> = out.into_iter().collect();
    // Prefer longer/more specific entities (symbols, multi-word names, rare terms) first.
    result.sort_by(|a, b| {
        let sa = entity_specificity(a);
        let sb = entity_specificity(b);
        sb.cmp(&sa).then_with(|| a.cmp(b))
    });
    result.truncate(MAX_NOTE_ENTITIES);
    result
}

fn entity_specificity(ent: &str) -> usize {
    let mut score = ent.len();
    if ent.contains('_') || ent.contains("::") || ent.contains('.') || ent.contains(':') {
        score += 12;
    }
    if ent.contains(' ') {
        score += 6;
    }
    score
}

fn has_internal_uppercase(tok: &str) -> bool {
    let mut saw_lower = false;
    for ch in tok.chars() {
        if ch.is_ascii_lowercase() {
            saw_lower = true;
        } else if ch.is_ascii_uppercase() && saw_lower {
            return true;
        }
    }
    false
}

/// Classifies a user or agent query into a [`QueryRoute`] in `< 0.1 ms` (zero LLM).
#[must_use]
pub fn classify_query_route(query: &str) -> QueryRoute {
    let trimmed = query.trim();
    let lower = trimmed.to_ascii_lowercase();

    // 1. Troubleshooting / code-symbol lookups.
    let has_code_punct = lower.contains('_')
        || lower.contains("::")
        || [
            ".rs", ".ts", ".tsx", ".js", ".py", ".go", ".sql", ".toml", ".yaml",
        ]
        .iter()
        .any(|ext| lower.contains(ext));
    let words: Vec<&str> = lower
        .split(|c: char| !c.is_ascii_alphanumeric() && c != '-')
        .filter(|w| !w.is_empty())
        .collect();
    let has_err_cue = [
        "error",
        "fail",
        "failed",
        "failure",
        "crash",
        "crashed",
        "panic",
        "bug",
        "broken",
        "dead-end",
        "timeout",
        "regression",
        "exception",
    ]
    .iter()
    .any(|kw| words.contains(kw))
        || lower.contains("dead end")
        || lower.contains("why did");
    if has_code_punct || has_err_cue {
        return QueryRoute::Troubleshooting;
    }

    // 2. Temporal / ordering queries.
    let has_year = trimmed
        .split(|c: char| !c.is_ascii_digit())
        .any(|tok| tok.len() == 4 && tok.parse::<u32>().is_ok_and(|y| (1990..=2035).contains(&y)));
    let has_month = MONTHS.iter().any(|m| words.contains(m));
    let has_time_cue = [
        "when ",
        "when?",
        "what date",
        "which date",
        "before ",
        "after ",
        "earlier",
        "ago",
        "last week",
        "last month",
        "last year",
        "first time",
        "how long",
        "since ",
        "until ",
        "how many days",
        "how many weeks",
        "how many months",
    ]
    .iter()
    .any(|kw| lower.contains(kw))
        || lower.starts_with("when ");
    if has_time_cue || has_year || has_month {
        return QueryRoute::Temporal;
    }

    // 3. Preference / rule / style / recommendation queries.
    let has_pref_cue = [
        "prefer",
        "favorite",
        "favourite",
        "dislike",
        "style",
        "always ",
        "never ",
        "convention",
        "recommend",
        "suggest",
        "hobby",
        "hobbies",
        "taste",
        "like to ",
    ]
    .iter()
    .any(|kw| lower.contains(kw));
    if has_pref_cue {
        return QueryRoute::Preference;
    }

    // 4. Multi-hop / relational / aggregation queries.
    let has_multihop_cue = [
        "both ",
        "total ",
        "how many ",
        "compare ",
        "between ",
        "friend",
        "spouse",
        "partner",
        "author of",
        "related to",
        "connected to",
        "who else",
        "together",
    ]
    .iter()
    .any(|kw| lower.contains(kw));
    let q_entities = extract_entities(trimmed, "", &[]);
    let multiword_tokens: BTreeSet<&str> = q_entities
        .iter()
        .filter(|e| e.contains(' '))
        .flat_map(|e| e.split_whitespace())
        .collect();
    let independent_entities = q_entities
        .iter()
        .filter(|e| {
            let es = e.as_str();
            if MONTHS.contains(&es)
                || (es.len() == 4 && es.parse::<u32>().is_ok_and(|y| (1990..=2035).contains(&y)))
            {
                return false;
            }
            es.contains(' ') || !multiword_tokens.contains(es)
        })
        .count();
    if has_multihop_cue || independent_entities >= 2 {
        return QueryRoute::MultiHop;
    }

    QueryRoute::General
}

/// Node metadata passed to [`compute_graph_modified_vectors`].
#[derive(Debug, Clone, Copy)]
pub struct GraphNodeInput<'a> {
    /// Immutable note ID.
    pub id: &'a str,
    /// Relative path inside `brain/`.
    pub rel_path: &'a str,
    /// Explicit outgoing `links:` paths or IDs.
    pub links: &'a [String],
    /// Extracted canonical entities.
    pub entities: &'a [String],
    /// Last updated UNIX timestamp in seconds.
    pub updated_at_secs: i64,
    /// Origin tool slug (`""` if absent).
    pub tool: &'a str,
    /// Original L2-normalized semantic embedding `e_i`.
    pub vec: &'a [f32],
}

/// Output of [`compute_graph_modified_vectors`].
#[derive(Debug, Clone, Default)]
pub struct GraphBuildOutput {
    /// Offline graph-smoothed embedding `g_i` per note ID (`dim` floats each).
    pub graph_vectors: HashMap<String, Vec<f32>>,
    /// Top weighted neighbor IDs per note ID (up to 8).
    pub neighbors: HashMap<String, Vec<(String, f32)>>,
}

/// Computes offline Dual-Vector Graph-Modified Embeddings (`g_i = L2Norm((1 - beta) * e_i + beta * mean(e_neighbors))`).
///
/// Builds bounded undirected edges from:
/// 1. Explicit `links:` (weight `1.0`).
/// 2. Shared rare entities appearing in `2..=15` notes (weight `0.65 / sqrt(df)`).
/// 3. Temporal session adjacency within `600s` on the same non-empty `tool` (`0.55` for ±1, `0.30` for ±2).
#[must_use]
pub fn compute_graph_modified_vectors(
    nodes: &[GraphNodeInput<'_>],
    dim: usize,
    beta: f32,
) -> GraphBuildOutput {
    let mut out = GraphBuildOutput::default();
    if nodes.is_empty() || dim == 0 {
        return out;
    }
    let beta = beta.clamp(0.0, 0.7);
    let mut idx_by_id: HashMap<&str, usize> = HashMap::with_capacity(nodes.len());
    let mut idx_by_rel: HashMap<&str, usize> = HashMap::with_capacity(nodes.len());
    let mut ent_postings: HashMap<&str, Vec<usize>> = HashMap::new();

    for (i, n) in nodes.iter().enumerate() {
        idx_by_id.insert(n.id, i);
        idx_by_rel.insert(n.rel_path, i);
        for e in n.entities {
            ent_postings.entry(e.as_str()).or_default().push(i);
        }
    }

    let mut adj: Vec<HashMap<usize, f32>> = vec![HashMap::new(); nodes.len()];
    let mut add_edge = |a: usize, b: usize, w: f32| {
        if a == b || w <= 0.0 {
            return;
        }
        let ea = adj[a].entry(b).or_insert(0.0);
        if w > *ea {
            *ea = w;
        }
        let eb = adj[b].entry(a).or_insert(0.0);
        if w > *eb {
            *eb = w;
        }
    };

    // 1. Explicit bidirectional links (weight 1.0).
    for (i, n) in nodes.iter().enumerate() {
        for link in n.links {
            if let Some(&j) = idx_by_rel.get(link.as_str()).or_else(|| {
                let stem = link
                    .trim_end_matches(".md")
                    .rsplit('/')
                    .next()
                    .unwrap_or("");
                idx_by_id.get(stem)
            }) {
                add_edge(i, j, 1.0);
            }
        }
    }

    // 2. Shared rare entities (2 <= df <= MAX_ENTITY_DF).
    for posting in ent_postings.values() {
        let df = posting.len();
        if !(2..=MAX_ENTITY_DF).contains(&df) {
            continue;
        }
        let w = 0.65 / (df as f32).sqrt();
        for a in 0..posting.len() {
            for b in (a + 1)..posting.len() {
                add_edge(posting[a], posting[b], w);
            }
        }
    }

    // 3. Temporal session adjacency grouped by non-empty tool slug.
    let mut by_tool: HashMap<&str, Vec<(i64, usize)>> = HashMap::new();
    for (i, n) in nodes.iter().enumerate() {
        if !n.tool.is_empty() {
            by_tool
                .entry(n.tool)
                .or_default()
                .push((n.updated_at_secs, i));
        }
    }
    for mut seq in by_tool.into_values() {
        seq.sort_unstable();
        for pos in 0..seq.len() {
            let (t0, i) = seq[pos];
            for off in 1..=2usize {
                if let Some(&(t1, j)) = seq.get(pos + off) {
                    if (t1 - t0).abs() <= TEMPORAL_ADJ_WINDOW_SECS {
                        let w = if off == 1 { 0.55 } else { 0.30 };
                        add_edge(i, j, w);
                    }
                }
            }
        }
    }

    // Aggregate top-MAX_GRAPH_NEIGHBORS into g_i = L2Norm((1 - beta) * e_i + beta * weighted_mean(neighbors)).
    for (i, n) in nodes.iter().enumerate() {
        if n.vec.len() != dim {
            continue;
        }
        let mut ranked: Vec<(usize, f32)> = adj[i].iter().map(|(&j, &w)| (j, w)).collect();
        ranked.sort_by(|a, b| b.1.total_cmp(&a.1));
        ranked.truncate(MAX_GRAPH_NEIGHBORS);

        if ranked.is_empty() {
            out.graph_vectors.insert(n.id.to_owned(), n.vec.to_vec());
            continue;
        }

        let mut g = vec![0.0_f32; dim];
        let mut w_sum = 0.0_f32;
        let mut n_list = Vec::with_capacity(ranked.len().min(8));
        for (j, w) in &ranked {
            let nb = &nodes[*j];
            if nb.vec.len() != dim {
                continue;
            }
            for (acc, &nv) in g.iter_mut().zip(nb.vec.iter()) {
                *acc += nv * *w;
            }
            w_sum += *w;
            if n_list.len() < 8 {
                n_list.push((nb.id.to_owned(), *w));
            }
        }
        if w_sum > 1e-6 {
            let inv_w = beta / w_sum;
            let self_w = 1.0 - beta;
            for (gv, &ev) in g.iter_mut().zip(n.vec.iter()) {
                *gv = self_w * ev + *gv * inv_w;
            }
            l2_normalize_slice(&mut g);
        } else {
            g.copy_from_slice(n.vec);
        }

        out.graph_vectors.insert(n.id.to_owned(), g);
        out.neighbors.insert(n.id.to_owned(), n_list);
    }

    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn entity_extraction_captures_symbols_names_dates_and_filters_noise() {
        let ents = extract_entities(
            "Fixed verifyWebhookSignature timeout in src/bridge.rs",
            "On May 2023 Caroline switched billing to port 5432 with Elm Studio.",
            &[
                "fact".to_owned(),
                "payments".to_owned(),
                "sid-abc".to_owned(),
            ],
        );
        assert!(ents.contains(&"verifywebhooksignature".to_owned()));
        assert!(ents.contains(&"src/bridge.rs".to_owned()));
        assert!(ents.contains(&"caroline".to_owned()));
        assert!(ents.contains(&"elm studio".to_owned()));
        assert!(ents.contains(&"2023".to_owned()));
        assert!(ents.contains(&"port:5432".to_owned()));
        assert!(ents.contains(&"payments".to_owned()));
        assert!(!ents.contains(&"fact".to_owned()));
        assert!(!ents.contains(&"sid-abc".to_owned()));
    }

    #[test]
    fn query_router_classifies_all_five_routes() {
        assert_eq!(
            classify_query_route("Why did verify_webhook fail with timeout?"),
            QueryRoute::Troubleshooting
        );
        assert_eq!(
            classify_query_route("When did Caroline visit Elm Studio in May 2023?"),
            QueryRoute::Temporal
        );
        assert_eq!(
            classify_query_route("What coding style does the user prefer?"),
            QueryRoute::Preference
        );
        assert_eq!(
            classify_query_route("What do Caroline and Melanie both enjoy?"),
            QueryRoute::MultiHop
        );
        assert_eq!(
            classify_query_route("Overview of caching"),
            QueryRoute::General
        );
    }

    #[test]
    fn graph_modified_embeddings_pull_linked_neighbors_closer() {
        let v_a = [1.0_f32, 0.0, 0.0, 0.0];
        let v_b = [0.0_f32, 1.0, 0.0, 0.0];
        let ent = vec!["valkey".to_owned()];
        let l1 = ["facts/n2.md".to_owned()];
        let nodes = vec![
            GraphNodeInput {
                id: "n1",
                rel_path: "facts/n1.md",
                links: &l1,
                entities: &ent,
                updated_at_secs: 1000,
                tool: "cli",
                vec: &v_a,
            },
            GraphNodeInput {
                id: "n2",
                rel_path: "facts/n2.md",
                links: &[],
                entities: &ent,
                updated_at_secs: 1060,
                tool: "cli",
                vec: &v_b,
            },
        ];
        let out = compute_graph_modified_vectors(&nodes, 4, 0.30);
        let g1 = out.graph_vectors.get("n1").expect("g1");
        let sim_orig: f32 = v_a.iter().zip(v_b.iter()).map(|(a, b)| a * b).sum();
        let sim_graph: f32 = g1.iter().zip(v_b.iter()).map(|(a, b)| a * b).sum();
        assert_eq!(sim_orig, 0.0);
        assert!(
            sim_graph > 0.30,
            "expected graph smoothing boost, got {sim_graph}"
        );
    }
}
