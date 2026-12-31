//! Atomic Markdown + YAML frontmatter file brain (`~/.vigill/brain/`) with JIT-on-write
//! scrubbing/labeling/dedupe/linking, JIT-on-read LRU strengthening, passive cold archival,
//! and a disposable SQLite FTS5 + semantic vector accelerator.
//!
//! Files are natively readable and editable in Obsidian and VS Code with strict deterministic
//! YAML frontmatter and zero repo/branch/vault silos.

use crate::embed::tokenize_and_stem;
use crate::error::{Result, VigillError};
use crate::graph::{
    GraphNodeInput, QueryRoute, classify_query_route, compute_graph_modified_vectors,
    extract_entities,
};
use crate::neural::{
    Embedder, EmbedderConfig, cosine_similarity_slice, decode_vec, encode_vec, l2_normalize_slice,
};
use crate::security::{DlpPolicy, OperatorKey, PqcKeyPair, SecretScrubber, append_audit_event};
use chrono::{DateTime, Duration, NaiveDate, NaiveDateTime, Utc};
use rusqlite::{Connection, OptionalExtension, Transaction, TransactionBehavior, params};
use serde::{Deserialize, Serialize};
use std::cell::RefCell;
use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet};
use std::fmt;
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::str::FromStr;
use std::sync::Arc;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{Duration as StdDuration, SystemTime};

/// Maximum byte size of auto-generated `_index.yaml`.
pub const MAX_INDEX_YAML_BYTES: usize = 2048;

/// Maximum content labels persisted on a single brain note.
pub const MAX_NOTE_LABELS: usize = 8;

/// Maximum outgoing `links:` persisted on a single brain note.
pub const MAX_NOTE_LINKS: usize = 8;

/// Maximum `open_to_general` or `open_to_specialized` hints persisted per scope on a note.
pub const MAX_OPEN_TO_HINTS: usize = 6;

/// Maximum byte size of auto-generated `_hints.yaml`.
pub const MAX_HINTS_YAML_BYTES: usize = 8192;

/// Active idle days before a non-pinned note with `access_count <= 1` cools to `archive/`.
pub const COLD_IDLE_DAYS: i64 = 45;

/// Active idle days before an unprocessed `inbox/` note cools to `archive/`.
pub const INBOX_COLD_IDLE_DAYS: i64 = 14;

/// Active idle days before an `episodes/` leaf note cools to `archive/`.
pub const EPISODIC_COLD_IDLE_DAYS: i64 = 21;

/// Active idle days before a `dream-processed` `episodes/` note cools to `archive/`.
pub const EPISODIC_PROCESSED_COLD_IDLE_DAYS: i64 = 14;

/// Active idle days before an uncorroborated `latent/` hypothesis cools to `archive/`.
pub const LATENT_COLD_IDLE_DAYS: i64 = 30;

/// Days past `valid_until` before an expired `temporal/` note cools to `archive/`.
pub const TEMPORAL_EXPIRED_GRACE_DAYS: i64 = 14;

const BRAIN_DIR_NAME: &str = "brain";
const INDEX_YAML_FILE: &str = "_index.yaml";
const HINTS_YAML_FILE: &str = "_hints.yaml";
const INDEX_DB_FILE: &str = "brain_index.sqlite";
const LOCAL_WIP_FILE: &str = "local_wip.md";
const OPERATOR_KEY_FILE: &str = "key.ed25519";
const PQC_KEY_FILE: &str = "key.mlkem768";
const DLP_POLICY_FILE: &str = "dlp_policy.json";
const AUDIT_LOG_FILE: &str = "audit.jsonl";
const RRF_K: f64 = 60.0;
/// Weight of how strongly a note's words match, on top of its rank. Rank alone scores a perfect
/// match and a passing mention almost the same. Tuned on `LoCoMo` conversations 0-6.
const KEYWORD_STRENGTH_WEIGHT: f64 = 4.0;
const NEAR_DUPE_SIM_THRESHOLD: f32 = 0.84;
const AUTO_LINK_SIM_THRESHOLD: f32 = 0.35;
/// Longest a search or read may wait to record its own usage while another process is writing.
const USAGE_WRITE_WAIT: StdDuration = StdDuration::from_millis(100);
const WRITE_WAIT: StdDuration = StdDuration::from_secs(10);
/// A file this fresh can change again without its timestamp moving, so it is not cached yet.
const CACHE_SETTLE: StdDuration = StdDuration::from_secs(2);
const MAX_BRIEF_RULES: usize = 12;
/// Label the transcript tap puts on failures it recorded by itself.
pub(crate) const AUTO_CAPTURE_LABEL: &str = "tap";

/// Shallow semantic role folder inside `~/.vigill/brain/`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum BrainKind {
    /// Foundational verified axiom or architectural hub (`core/`).
    Core,
    /// Immutable sanitized session transcript snapshot (`episodes/`).
    Episodic,
    /// Open hypothesis or tentative cross-session signal (`latent/`).
    Latent,
    /// Bridge/pointer hub linking 2+ previously separate memories (`synaptic/`).
    Synaptic,
    /// Time-bounded state or evolving fact with `valid_until` (`temporal/`).
    Temporal,
    /// Architectural, design, or product decision (`decisions/`).
    Decision,
    /// Verified failed approach so future agents never repeat it (`dead-ends/`).
    DeadEnd,
    /// Durable factual observation (`facts/`).
    Fact,
    /// User preference or convention (`preferences/`).
    Preference,
    /// Repeatable workflow or runbook (`procedures/`).
    Procedure,
    /// Periodic milestone rollup (`milestones/`).
    Milestone,
    /// Unprocessed capture awaiting Dream distillation (`inbox/`).
    Inbox,
}

impl BrainKind {
    /// All semantic role kinds in canonical display order.
    pub const ALL: [Self; 12] = [
        Self::Core,
        Self::Episodic,
        Self::Latent,
        Self::Synaptic,
        Self::Temporal,
        Self::Decision,
        Self::DeadEnd,
        Self::Fact,
        Self::Preference,
        Self::Procedure,
        Self::Milestone,
        Self::Inbox,
    ];

    /// Canonical folder name inside `brain/`.
    #[must_use]
    pub const fn folder(self) -> &'static str {
        match self {
            Self::Core => "core",
            Self::Episodic => "episodes",
            Self::Latent => "latent",
            Self::Synaptic => "synaptic",
            Self::Temporal => "temporal",
            Self::Decision => "decisions",
            Self::DeadEnd => "dead-ends",
            Self::Fact => "facts",
            Self::Preference => "preferences",
            Self::Procedure => "procedures",
            Self::Milestone => "milestones",
            Self::Inbox => "inbox",
        }
    }

    /// Short ID prefix used when minting note IDs.
    #[must_use]
    pub const fn id_prefix(self) -> &'static str {
        match self {
            Self::Core => "core",
            Self::Episodic => "ep",
            Self::Latent => "lat",
            Self::Synaptic => "syn",
            Self::Temporal => "tmp",
            Self::Decision => "dec",
            Self::DeadEnd => "de",
            Self::Fact => "fact",
            Self::Preference => "pref",
            Self::Procedure => "proc",
            Self::Milestone => "ms",
            Self::Inbox => "inb",
        }
    }

    /// Canonical lowercase kebab-case wire name.
    #[must_use]
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Core => "core",
            Self::Episodic => "episodic",
            Self::Latent => "latent",
            Self::Synaptic => "synaptic",
            Self::Temporal => "temporal",
            Self::Decision => "decision",
            Self::DeadEnd => "dead-end",
            Self::Fact => "fact",
            Self::Preference => "preference",
            Self::Procedure => "procedure",
            Self::Milestone => "milestone",
            Self::Inbox => "inbox",
        }
    }
}

impl fmt::Display for BrainKind {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(self.as_str())
    }
}

impl FromStr for BrainKind {
    type Err = VigillError;

    fn from_str(s: &str) -> Result<Self> {
        match s.trim().to_ascii_lowercase().as_str() {
            "core" => Ok(Self::Core),
            "episodic" | "episode" | "episodes" | "ep" => Ok(Self::Episodic),
            "latent" | "lat" | "hypothesis" => Ok(Self::Latent),
            "synaptic" | "syn" | "bridge" => Ok(Self::Synaptic),
            "temporal" | "tmp" => Ok(Self::Temporal),
            "decision" | "decisions" | "dec" => Ok(Self::Decision),
            "dead-end" | "dead_end" | "dead-ends" | "deadend" | "de" => Ok(Self::DeadEnd),
            "fact" | "facts" => Ok(Self::Fact),
            "preference" | "preferences" | "pref" | "rule" => Ok(Self::Preference),
            "procedure" | "procedures" | "proc" | "runbook" => Ok(Self::Procedure),
            "milestone" | "milestones" | "ms" => Ok(Self::Milestone),
            "inbox" | "inb" | "note" => Ok(Self::Inbox),
            other => Err(VigillError::Validation {
                field: "kind",
                reason: format!(
                    "unknown brain kind `{other}` (expected core, episodic, latent, synaptic, temporal, decision, dead-end, fact, preference, procedure, milestone, or inbox)"
                ),
            }),
        }
    }
}

/// Scope distinguishing general cross-project associations from specialized context associations.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum LinkScope {
    /// Cross-project ruling, pattern, or generalizable insight.
    General,
    /// Specific to a repo, endpoint, incident, symbol, or service context.
    Specialized,
}

impl LinkScope {
    /// Canonical lowercase scope string.
    #[must_use]
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::General => "general",
            Self::Specialized => "specialized",
        }
    }
}

impl fmt::Display for LinkScope {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(self.as_str())
    }
}

impl FromStr for LinkScope {
    type Err = VigillError;

    fn from_str(s: &str) -> Result<Self> {
        match s.trim().to_ascii_lowercase().as_str() {
            "general" | "gen" | "cross-project" => Ok(Self::General),
            "specialized" | "spec" | "context" | "local" => Ok(Self::Specialized),
            other => Err(VigillError::Validation {
                field: "link_scope",
                reason: format!("unknown scope `{other}` (expected general or specialized)"),
            }),
        }
    }
}

/// Validity lifecycle state for temporal memories (or any note carrying `valid_until`).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum TemporalState {
    /// Currently valid.
    Active,
    /// Approaching `valid_until`.
    Expiring,
    /// Past `valid_until` and awaiting Dream re-evaluation.
    Expired,
    /// Replaced by a follow-on temporal state.
    Superseded,
    /// Preserved strictly as historical context.
    Historical,
}

impl TemporalState {
    /// Canonical lowercase representation.
    #[must_use]
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Active => "active",
            Self::Expiring => "expiring",
            Self::Expired => "expired",
            Self::Superseded => "superseded",
            Self::Historical => "historical",
        }
    }
}

impl fmt::Display for TemporalState {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(self.as_str())
    }
}

impl FromStr for TemporalState {
    type Err = VigillError;

    fn from_str(s: &str) -> Result<Self> {
        match s.trim().to_ascii_lowercase().as_str() {
            "active" => Ok(Self::Active),
            "expiring" => Ok(Self::Expiring),
            "expired" => Ok(Self::Expired),
            "superseded" => Ok(Self::Superseded),
            "historical" | "history" => Ok(Self::Historical),
            other => Err(VigillError::Validation {
                field: "temporal_state",
                reason: format!(
                    "unknown temporal_state `{other}` (expected active, expiring, expired, superseded, or historical)"
                ),
            }),
        }
    }
}

/// Lifecycle state stored in YAML frontmatter.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum NoteStatus {
    /// Live note stored in its role folder.
    Active,
    /// Replaced by a newer note and moved to `archive/`.
    Superseded,
    /// Passively cooled or manually archived and moved to `archive/`.
    Cold,
}

impl NoteStatus {
    /// Canonical lowercase string representation.
    #[must_use]
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Active => "active",
            Self::Superseded => "superseded",
            Self::Cold => "cold",
        }
    }
}

impl fmt::Display for NoteStatus {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(self.as_str())
    }
}

impl FromStr for NoteStatus {
    type Err = VigillError;

    fn from_str(s: &str) -> Result<Self> {
        match s.trim().to_ascii_lowercase().as_str() {
            "active" => Ok(Self::Active),
            "superseded" => Ok(Self::Superseded),
            "cold" | "archived" | "archive" => Ok(Self::Cold),
            other => Err(VigillError::Validation {
                field: "status",
                reason: format!(
                    "unknown note status `{other}` (expected active, superseded, or cold)"
                ),
            }),
        }
    }
}

/// Optional attribution metadata captured when a note was written.
/// Never acts as a repository, branch, or device silo.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct NoteOrigin {
    /// Optional device label that created the note.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub device: Option<String>,
    /// Optional AI tool / harness slug (e.g. `claude-code`, `cursor`, `antigravity`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub tool: Option<String>,
    /// Optional soft project hint used purely for ranking boost and attribution.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub project_hint: Option<String>,
    /// Optional branch hint captured at write time.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub branch_hint: Option<String>,
}

impl NoteOrigin {
    /// Returns `true` when all origin attribution fields are empty.
    #[must_use]
    pub fn is_empty(&self) -> bool {
        self.device.as_deref().is_none_or(str::is_empty)
            && self.tool.as_deref().is_none_or(str::is_empty)
            && self.project_hint.as_deref().is_none_or(str::is_empty)
            && self.branch_hint.as_deref().is_none_or(str::is_empty)
    }
}

/// Single atomic memory note persisted as Markdown with deterministic YAML frontmatter.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct BrainNote {
    /// Immutable identifier matching the filename stem (e.g. `dec-use-adk-e2ee-a1b2c3`).
    pub id: String,
    /// Semantic role folder (`decision`, `dead-end`, `fact`, `preference`, `procedure`, `milestone`, `inbox`).
    pub kind: BrainKind,
    /// Concise human-readable title.
    pub title: String,
    /// Lifecycle status (`active`, `superseded`, or `cold`).
    pub status: NoteStatus,
    /// Pinned notes are protected from automatic Dream contradiction/archival and passive cooling.
    pub pinned: bool,
    /// Confidence score in `[0.0, 1.0]`.
    pub confidence: f32,
    /// Content-based lowercase kebab-case labels (max 8).
    pub labels: Vec<String>,
    /// Published general association hints for cross-project rulings/patterns (max 6).
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub open_to_general: Vec<String>,
    /// Published specialized association hints specific to this repo/service/context (max 6).
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub open_to_specialized: Vec<String>,
    /// Outgoing general cross-project links.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub links_general: Vec<String>,
    /// Outgoing specialized context-specific links.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub links_specialized: Vec<String>,
    /// Deduplicated union of `links_general` + `links_specialized` (plus legacy `links:`).
    pub links: Vec<String>,
    /// Source note IDs grounding this memory's claims.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub evidence: Vec<String>,
    /// Note IDs or relative paths superseded by this note.
    pub supersedes: Vec<String>,
    /// Optional observation timestamp for temporal or episodic notes.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub observed_at: Option<DateTime<Utc>>,
    /// Optional validity window start timestamp.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub valid_from: Option<DateTime<Utc>>,
    /// Optional validity window end timestamp.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub valid_until: Option<DateTime<Utc>>,
    /// Optional lifecycle state for time-bounded facts.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub temporal_state: Option<TemporalState>,
    /// Optional preceding temporal note path/ID this note continues from.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub follows: Option<String>,
    /// UTC creation timestamp.
    pub created_at: DateTime<Utc>,
    /// UTC timestamp of the last content or metadata update.
    pub updated_at: DateTime<Utc>,
    /// UTC timestamp of the most recent read/recall/corroboration.
    pub last_accessed_at: DateTime<Utc>,
    /// Cumulative access and corroboration counter.
    pub access_count: u64,
    /// Optional non-isolating attribution metadata.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub origin: Option<NoteOrigin>,
    /// Markdown note body (preserved verbatim including code fences and `[[wikilinks]]`).
    pub body: String,
    /// Where the note was read from, and frontmatter Vigill does not manage.
    #[serde(skip)]
    pub source: NoteSource,
}

/// The on-disk details of a [`BrainNote`] that belong to the person editing it, not to Vigill.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct NoteSource {
    /// Path inside `brain/` the note was read from (`None` until it is first written).
    pub file: Option<String>,
    /// Frontmatter lines (custom properties, comments) written back unchanged on every save.
    pub extra: Vec<String>,
}

impl BrainNote {
    /// Path of this note inside `brain/`. A note stays in the file it was read from, whatever that
    /// file is called, and only changes folder when it enters or leaves `archive/`.
    #[must_use]
    pub fn rel_path(&self) -> String {
        match &self.source.file {
            Some(file) if file.starts_with("archive/") == (self.status != NoteStatus::Active) => {
                file.clone()
            }
            _ => self.home_path(),
        }
    }

    /// Path in the standard folder for this note's status and kind, keeping its file name.
    fn home_path(&self) -> String {
        let folder = if self.status == NoteStatus::Active {
            self.kind.folder()
        } else {
            "archive"
        };
        let file = self.source.file.as_deref();
        match file.and_then(|f| f.rsplit('/').next()) {
            Some(name) => format!("{folder}/{name}"),
            None => format!("{folder}/{}.md", self.id),
        }
    }

    /// Computes a deterministic BLAKE3 hex content hash over the serialized Markdown note.
    #[must_use]
    pub fn content_hash(&self) -> String {
        let md = serialize_brain_note(self);
        blake3::hash(md.as_bytes()).to_hex().to_string()
    }
}

/// Input payload for [`BrainStore::save`].
#[derive(Debug, Clone)]
pub struct SaveNoteInput {
    /// Target semantic kind (`inbox` for raw background captures).
    pub kind: BrainKind,
    /// Short note title.
    pub title: String,
    /// Markdown note body.
    pub body: String,
    /// Optional explicit labels merged with auto-extracted content labels.
    pub labels: Vec<String>,
    /// Optional published general association hints (`open_to_general`, max 6).
    pub open_to_general: Vec<String>,
    /// Optional published specialized association hints (`open_to_specialized`, max 6).
    pub open_to_specialized: Vec<String>,
    /// Optional explicit general cross-project links.
    pub links_general: Vec<String>,
    /// Optional explicit specialized context-specific links.
    pub links_specialized: Vec<String>,
    /// Optional explicit legacy unscoped note IDs or relative paths (stored as specialized).
    pub links: Vec<String>,
    /// Optional grounding evidence node IDs.
    pub evidence: Vec<String>,
    /// Optional explicit note IDs or relative paths superseded by this note.
    pub supersedes: Vec<String>,
    /// Optional observation timestamp.
    pub observed_at: Option<DateTime<Utc>>,
    /// Optional validity window start timestamp.
    pub valid_from: Option<DateTime<Utc>>,
    /// Optional validity window end timestamp.
    pub valid_until: Option<DateTime<Utc>>,
    /// Optional temporal lifecycle state.
    pub temporal_state: Option<TemporalState>,
    /// Optional predecessor temporal note ID or path.
    pub follows: Option<String>,
    /// Whether to pin the note immediately.
    pub pinned: bool,
    /// Initial confidence score (defaults to `0.75` if `None`).
    pub confidence: Option<f32>,
    /// Optional attribution metadata.
    pub origin: Option<NoteOrigin>,
    /// Optional explicit timestamp preserving original capture/event time (`None` = now).
    pub timestamp: Option<DateTime<Utc>>,
    /// Allow superseding a pinned note when explicitly confirmed by the user.
    pub force_override_pinned: bool,
}

impl Default for SaveNoteInput {
    fn default() -> Self {
        Self {
            kind: BrainKind::Fact,
            title: String::new(),
            body: String::new(),
            labels: Vec::new(),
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
            pinned: false,
            confidence: None,
            origin: None,
            timestamp: None,
            force_override_pinned: false,
        }
    }
}

/// Input payload for evolving an existing non-pinned note in place via [`BrainStore::evolve_note`].
#[derive(Debug, Clone, Default)]
pub struct EvolveNoteInput {
    /// Optional kind graduation (e.g. `Latent -> Synaptic` or `Latent -> Core`).
    pub new_kind: Option<BrainKind>,
    /// Dated evolution note appended as `## Evolution (YYYY-MM-DD)`.
    pub append_body: String,
    /// Optional updated confidence score.
    pub confidence: Option<f32>,
    /// General association hints to merge into `open_to_general`.
    pub add_open_to_general: Vec<String>,
    /// Specialized association hints to merge into `open_to_specialized`.
    pub add_open_to_specialized: Vec<String>,
    /// General cross-project links to merge into `links_general`.
    pub add_links_general: Vec<String>,
    /// Specialized context-specific links to merge into `links_specialized`.
    pub add_links_specialized: Vec<String>,
    /// Grounding evidence note IDs to append.
    pub evidence: Vec<String>,
    /// Optional updated temporal lifecycle state.
    pub temporal_state: Option<TemporalState>,
    /// Optional updated validity window end timestamp.
    pub valid_until: Option<DateTime<Utc>>,
}

/// Compact hot hint index entry mapping a published hint to a specific brain node.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HintIndexEntry {
    /// Normalized canonical hint string.
    pub hint: String,
    /// Scope of the hint (`general` or `specialized`).
    pub scope: LinkScope,
    /// Target note ID.
    pub note_id: String,
    /// Target note kind.
    pub note_kind: String,
    /// Target note title.
    pub title: String,
    /// Target note confidence.
    pub confidence: f32,
}

/// Scoped outgoing edge returned by [`BrainStore::open_note`].
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScopedLink {
    /// Relative path inside `brain/`.
    pub target: String,
    /// Edge association scope (`general` or `specialized`).
    pub scope: LinkScope,
}

/// Narrowed neighborhood resolved from the Hot Hint Index for a seed note.
#[derive(Debug, Clone, Default)]
pub struct HintNeighborhood {
    /// Active notes matching `general` hints plus cross-project semantic neighbors.
    pub general_matches: Vec<BrainNote>,
    /// Active notes matching `specialized` hints plus shared rare entities.
    pub specialized_matches: Vec<BrainNote>,
    /// Active `latent/` hypotheses matching topic or entities.
    pub latent_candidates: Vec<BrainNote>,
    /// Topic-matched or expired `temporal/` notes needing re-evaluation.
    pub temporal_candidates: Vec<BrainNote>,
    /// Immediate 1-hop pointer targets of matched notes.
    pub pointer_neighbors: Vec<BrainNote>,
    /// Compact hot-hint summary fed to the Dream Navigator.
    pub hint_brief: Vec<HintIndexEntry>,
}

/// Default active durable memory cap on Starter (local-only, `$0` forever).
pub const STARTER_MAX_ACTIVE_MEMORIES: usize = 100;

/// Direct upgrade URL surfaced when Starter hits its active memory cap.
pub const UPGRADE_PRICING_URL: &str = "https://vigill.dev/pricing?ref=cli-cap";

/// Rich outcome returned by [`BrainStore::save_detailed`], exposing structured write metadata
/// and non-destructive potential-conflict hints back to the calling agent.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveReport {
    /// Whether a new note was created or an existing one corroborated.
    pub outcome: SaveOutcome,
    /// Note IDs actually moved to `archive/` due to explicit `supersedes:`.
    pub superseded_ids: Vec<String>,
    /// Existing active same-kind notes that look contradictory or strongly overlapping
    /// (never mutated automatically; calling agent can pass `supersedes: ["<id>"]` if intended).
    pub potential_conflicts: Vec<BrainNoteSummary>,
    /// Active notes linked to or based on what this save replaced; they may now be wrong.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub needs_review: Vec<BrainNoteSummary>,
    /// Optional non-blocking warning when approaching Starter's active memory cap (>= 80%).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub quota_warning: Option<String>,
}

/// Outcome returned by [`BrainStore::save`].
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "outcome", content = "note", rename_all = "snake_case")]
pub enum SaveOutcome {
    /// A new atomic `.md` file was written.
    Created(BrainNote),
    /// An existing active note matched and was corroborated in place.
    Corroborated(BrainNote),
}

impl SaveOutcome {
    /// Returns a reference to the created or corroborated [`BrainNote`].
    #[must_use]
    pub const fn note(&self) -> &BrainNote {
        match self {
            Self::Created(n) | Self::Corroborated(n) => n,
        }
    }
}

/// Compact summary item used in `_index.yaml` and search results.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BrainNoteSummary {
    /// Immutable note ID.
    pub id: String,
    /// Relative path inside `brain/`.
    pub rel_path: String,
    /// Semantic role folder.
    pub kind: BrainKind,
    /// Human-readable title.
    pub title: String,
    /// Lifecycle status.
    pub status: NoteStatus,
    /// Whether note is pinned.
    pub pinned: bool,
    /// Confidence score `[0.0, 1.0]`.
    pub confidence: f32,
    /// Content labels.
    pub labels: Vec<String>,
    /// Outgoing link count.
    pub link_count: usize,
    /// Short body preview line.
    pub summary: String,
    /// Optional project hint from origin metadata.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub project_hint: Option<String>,
    /// Optional tool slug from origin metadata.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub tool: Option<String>,
    /// UTC update timestamp.
    pub updated_at: DateTime<Utc>,
    /// Cumulative access count.
    pub access_count: u64,
}

/// Memory quota snapshot returned inside [`BrainMap`].
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MemoryQuotaInfo {
    /// Active durable (non-archived, non-inbox) memory count.
    pub used: usize,
    /// Limit on current plan (`None` = unlimited).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub limit: Option<usize>,
    /// Whether the current plan allows unlimited active memories.
    pub unlimited: bool,
    /// Effective plan slug (`free`, `pro`, `plus`, `team`).
    pub plan: String,
    /// Whether the current plan allows cross-device E2EE cloud sync.
    pub cloud_sync: bool,
    /// Direct upgrade URL.
    pub upgrade_url: String,
    /// Optional warning when near or at the Starter cap.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub warning: Option<String>,
}

/// Level 0 brain map returned by [`BrainStore::map`].
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BrainMap {
    /// Compact `_index.yaml` table of contents (`<= 2048` bytes).
    pub index_yaml: String,
    /// Active note counts grouped by role folder name.
    pub folder_counts: BTreeMap<String, usize>,
    /// Number of archived (`superseded` + `cold`) notes.
    pub archive_count: usize,
    /// Most frequent labels across active notes.
    pub top_labels: Vec<(String, usize)>,
    /// Preferences and decisions that apply here: this project's, plus those tied to no project.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub rules: Vec<BrainNoteSummary>,
    /// Pinned note summaries.
    pub pinned: Vec<BrainNoteSummary>,
    /// Recently updated knowledge (raw session captures are left out).
    pub recent: Vec<BrainNoteSummary>,
    /// Optional machine-local ephemeral WIP preview (never synced to cloud).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub local_wip: Option<String>,
    /// Total active (non-archived) notes.
    pub total_active: usize,
    /// Total notes including `archive/`.
    pub total_all: usize,
    /// Optional cloud sync note filled by MCP.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub cloud_sync_status: Option<String>,
    /// Optional proactive rule, decision, and dead-end alerts for active edited symbols/files.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub active_context_alerts: Option<Vec<BrainSearchHit>>,
    /// Plan memory quota snapshot (Starter 100 active durable memories / Pro+ unlimited).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub memory_quota: Option<MemoryQuotaInfo>,
}

/// Level 2 note view returned by [`BrainStore::open_note`].
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenedNote {
    /// Full note with verbatim Markdown body.
    pub note: BrainNote,
    /// Relative path inside `brain/`.
    pub rel_path: String,
    /// Outgoing 1-hop linked neighbor summaries.
    pub linked_neighbors: Vec<BrainNoteSummary>,
    /// Typed outgoing 1-hop edges carrying `general` vs `specialized` scope.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub scoped_links: Vec<ScopedLink>,
    /// Incoming 1-hop backlink summaries from other notes linking here.
    pub backlinks: Vec<BrainNoteSummary>,
    /// Replaced notes this one is linked to or based on: check it before relying on it.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub outdated_links: Vec<OutdatedLink>,
}

/// Query parameters for [`BrainStore::find`].
#[derive(Debug, Clone, Default)]
pub struct FindQuery {
    /// Free-text keywords or temporal cue (`"last month"`, `"earlier"`, etc.).
    pub query: String,
    /// Optional role kind filter.
    pub kind: Option<BrainKind>,
    /// Optional exact content label filter.
    pub label: Option<String>,
    /// Optional status filter (`None` searches active; `Some(Cold)` searches archive).
    pub status: Option<NoteStatus>,
    /// Include `archive/` entries even without a temporal cue.
    pub include_archive: bool,
    /// Optional project hint used strictly for a soft `+10%` ranking boost (never a filter).
    pub project_hint: Option<String>,
    /// Optional minimum raw confidence bar in `[0.0, 1.0]` applied before RRF normalization
    /// (`None` uses the active embedder's calibrated default; `Some(0.0)` disables abstention gating).
    pub min_confidence: Option<f32>,
    /// Maximum number of hits to return.
    pub limit: usize,
}

/// Single search hit returned by [`BrainStore::find`].
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BrainSearchHit {
    /// Compact summary of the matching note.
    pub note: BrainNoteSummary,
    /// Fused hybrid relevance score (higher is better).
    pub score: f64,
    /// Pre-RRF absolute match confidence in `[0.0, 1.0]` used for abstention gating.
    #[serde(default)]
    pub raw_confidence: f32,
    /// Calibrated 7-feature vector fed to [`AbstentionHead`] (not serialized over MCP/JSON).
    #[serde(skip)]
    pub confidence_features: [f32; 7],
    /// Human-readable reason(s) this note matched (e.g. `["fts", "label", "semantic"]`).
    pub match_reasons: Vec<String>,
    /// Replaced notes this one is linked to or based on: check it before relying on it.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub outdated_links: Vec<OutdatedLink>,
}

/// A linked or cited note that has since been replaced.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OutdatedLink {
    /// ID of the replaced note.
    pub id: String,
    /// Title of the replaced note.
    pub title: String,
    /// ID of the note that replaced it, when known.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub replaced_by: Option<String>,
}

/// Rich response returned by [`BrainStore::find_with_abstention`].
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BrainSearchResponse {
    /// Matching hits passing the minimum confidence bar, ordered by fused score descending.
    pub hits: Vec<BrainSearchHit>,
    /// `true` when no candidate cleared the minimum confidence bar (safe to say "not in memory").
    pub abstained: bool,
    /// Highest pre-RRF raw confidence observed across all candidates before gating.
    pub top_raw_confidence: f32,
    /// Effective minimum confidence bar applied to this query.
    pub min_confidence_used: f32,
    /// Deterministic query route selected by the zero-LLM router.
    #[serde(default)]
    pub query_route: String,
}

/// Maintenance statistics returned by [`BrainStore::jit_maintain`].
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct JitMaintainReport {
    /// Notes passively cooled from active folders into `archive/`.
    pub cooled_to_archive: usize,
    /// Inbox notes cooled into `archive/`.
    pub inbox_cooled: usize,
    /// Temporal notes transitioned to `temporal_state: expired`.
    pub temporal_expired: usize,
    /// Whether `_index.yaml` was updated.
    pub index_refreshed: bool,
}

/// Aggregate zero-plaintext telemetry counts read from `BrainStore`.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BrainTelemetryCounts {
    /// Active non-inbox, non-archived notes.
    pub active_notes: u64,
    /// Unprocessed `inbox/` notes awaiting Dream distillation.
    pub inbox_notes: u64,
    /// Archived (`superseded` + `cold`) notes.
    pub archive_notes: u64,
    /// Active `dead-ends/` notes guarding against repeat errors.
    pub dead_ends_count: u64,
    /// Pinned notes protected from decay and contradictions.
    pub pinned_count: u64,
    /// Total credential/DLP spans redacted before writing.
    pub secrets_scrubbed: u64,
    /// Total search recalls served.
    pub recalls_total: u64,
    /// Active notes grouped by folder name.
    pub folder_counts: BTreeMap<String, u64>,
}

/// Raw synced file entry read from or applied to `BrainStore`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct BrainFileRecord {
    /// Note ID matching the filename stem.
    pub note_id: String,
    /// Canonical relative path inside `brain/` (e.g. `decisions/dec-foo-a1b2c3.md`).
    pub rel_path: String,
    /// Full serialized Markdown + YAML content.
    pub markdown: String,
    /// BLAKE3 hex content hash of `markdown`.
    pub content_hash: String,
    /// Last updated UTC timestamp extracted from frontmatter.
    pub updated_at: DateTime<Utc>,
    /// Whether this record represents a deleted tombstone.
    pub deleted: bool,
}

/// Result of calling [`BrainStore::apply_synced_file`].
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SyncApplyOutcome {
    /// Incoming file was newer and written to disk.
    Applied,
    /// Existing local file was newer or identical.
    SkippedStaleOrSame,
}

/// Index rebuild summary returned by [`BrainStore::rebuild_index`].
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct BrainRebuildReport {
    /// Number of valid `.md` notes indexed.
    pub notes_indexed: usize,
    /// Number of unreadable/malformed `.md` files skipped.
    pub files_skipped: usize,
}

/// Pure-Rust atomic Markdown + YAML frontmatter memory store rooted at `<store_dir>/brain/`.
pub struct BrainStore {
    store_dir: PathBuf,
    brain_dir: PathBuf,
    db: Connection,
    operator_key: OperatorKey,
    pqc_key: PqcKeyPair,
    dlp_policy: DlpPolicy,
    embedder: Embedder,
    embedder_cfg: EmbedderConfig,
    memory_cap: Option<usize>,
    plan_slug: String,
    cloud_sync_allowed: bool,
    /// Parsed notes by path, valid while the file's timestamp and size are unchanged.
    note_cache: RefCell<HashMap<String, CachedNote>>,
    /// Decoded search data, dropped when this or another process changes the index.
    search_cache: RefCell<Option<SearchCache>>,
}

/// What a search needs from the index for every note.
struct SearchCache {
    /// SQLite's `data_version`, which moves when another connection commits.
    data_version: i64,
    model_id: String,
    rows: Arc<Vec<IndexedNote>>,
}

struct IndexedNote {
    id: String,
    vector: Option<Vec<f32>>,
    graph_vector: Option<Vec<f32>>,
    entities: Vec<String>,
}

struct CachedNote {
    modified: SystemTime,
    len: u64,
    note: Arc<BrainNote>,
}

impl BrainStore {
    /// Opens (or initializes) a [`BrainStore`] rooted at `store_dir`.
    ///
    /// # Errors
    ///
    /// Returns [`VigillError`] on filesystem, SQLite, or key initialization failure.
    pub fn open(store_dir: &Path) -> Result<Self> {
        fs::create_dir_all(store_dir)?;
        let brain_dir = store_dir.join(BRAIN_DIR_NAME);
        ensure_brain_dirs(&brain_dir)?;

        let operator_key = OperatorKey::load_or_create(&store_dir.join(OPERATOR_KEY_FILE))?;
        let pqc_key = PqcKeyPair::load_or_create(&store_dir.join(PQC_KEY_FILE))?;
        let dlp_policy = DlpPolicy::load_or_empty(&store_dir.join(DLP_POLICY_FILE))?;
        let (embedder, embedder_cfg) = Embedder::load_for_store(store_dir);

        let db_path = store_dir.join(INDEX_DB_FILE);
        let db = Connection::open(&db_path)?;
        enable_wal(&db)?;
        init_schema(&db)?;

        let (plan_slug, cloud_sync_allowed, default_cap) = resolve_store_entitlements(store_dir);
        let mut store = Self {
            store_dir: store_dir.to_path_buf(),
            brain_dir,
            db,
            operator_key,
            pqc_key,
            dlp_policy,
            embedder,
            embedder_cfg,
            memory_cap: default_cap,
            plan_slug,
            cloud_sync_allowed,
            note_cache: RefCell::default(),
            search_cache: RefCell::default(),
        };

        let existing_count: i64 = store
            .db
            .query_row("SELECT COUNT(*) FROM notes", [], |r| r.get(0))
            .unwrap_or(0);
        let model_mismatch: i64 = if existing_count > 0 {
            let mm: i64 = store
                .db
                .query_row(
                    "SELECT COUNT(*) FROM note_vectors WHERE model_id != ?1 OR graph_vector IS NULL",
                    params![store.embedder.model_id()],
                    |r| r.get(0),
                )
                .unwrap_or(0);
            let vc: i64 = store
                .db
                .query_row("SELECT COUNT(*) FROM note_vectors", [], |r| r.get(0))
                .unwrap_or(0);
            mm + i64::from(vc < existing_count)
        } else {
            0
        };
        if existing_count == 0 || model_mismatch > 0 {
            let _ = store.rebuild_index()?;
        } else {
            if !store.brain_dir.join(INDEX_YAML_FILE).exists() {
                store.refresh_index_yaml()?;
            }
            if !store.brain_dir.join(HINTS_YAML_FILE).exists() {
                store.refresh_hints_yaml()?;
            }
        }

        Ok(store)
    }

    /// Returns the active [`Embedder`] used for indexing and recall.
    #[must_use]
    pub const fn embedder(&self) -> &Embedder {
        &self.embedder
    }

    /// Returns the active durable memory cap (`None` = unlimited).
    #[must_use]
    pub const fn memory_cap(&self) -> Option<usize> {
        self.memory_cap
    }

    /// Overrides the active durable memory cap (`None` = unlimited).
    pub const fn set_memory_cap(&mut self, cap: Option<usize>) {
        self.memory_cap = cap;
    }

    /// Returns the active durable (non-archived, non-inbox) memory count.
    ///
    /// # Errors
    ///
    /// Returns [`VigillError`] on SQLite query failure.
    pub fn active_durable_memory_count(&self) -> Result<usize> {
        let count: i64 = self.db.query_row(
            "SELECT COUNT(*) FROM notes
             WHERE status = 'active' AND kind NOT IN ('inbox', 'episodic', 'latent')
               AND NOT (kind = 'dead-end' AND labels_json LIKE ?1)",
            [format!("%\"{AUTO_CAPTURE_LABEL}\"%")],
            |r| r.get(0),
        )?;
        Ok(usize::try_from(count.max(0)).unwrap_or(0))
    }

    /// Returns the current plan memory quota snapshot for CLI/MCP responses.
    ///
    /// # Errors
    ///
    /// Returns [`VigillError`] on SQLite query failure.
    pub fn memory_quota(&self) -> Result<MemoryQuotaInfo> {
        let used = self.active_durable_memory_count()?;
        let warning = self.memory_cap.and_then(|limit| {
            if used >= limit {
                Some(format!(
                    "Starter memory limit reached ({used}/{limit}). Upgrade to Pro for unlimited memories and E2EE sync: {UPGRADE_PRICING_URL}"
                ))
            } else if used >= (limit.saturating_mul(80)) / 100 {
                Some(format!(
                    "Approaching Starter memory limit ({used}/{limit}). Upgrade to Pro anytime: {UPGRADE_PRICING_URL}"
                ))
            } else {
                None
            }
        });
        Ok(MemoryQuotaInfo {
            used,
            limit: self.memory_cap,
            unlimited: self.memory_cap.is_none(),
            plan: self.plan_slug.clone(),
            cloud_sync: self.cloud_sync_allowed,
            upgrade_url: UPGRADE_PRICING_URL.to_owned(),
            warning,
        })
    }

    /// Replaces the active [`Embedder`], automatically rebuilding `note_vectors` if stored
    /// vectors belong to a different model space.
    ///
    /// # Errors
    ///
    /// Returns [`VigillError`] if index rebuild fails.
    pub fn set_embedder(&mut self, embedder: Embedder) -> Result<()> {
        let model_id = embedder.model_id().to_owned();
        self.embedder = embedder;
        let mismatch: i64 = self
            .db
            .query_row(
                "SELECT COUNT(*) FROM note_vectors WHERE model_id != ?1",
                params![model_id],
                |r| r.get(0),
            )
            .unwrap_or(0);
        let notes_count: i64 = self
            .db
            .query_row("SELECT COUNT(*) FROM notes", [], |r| r.get(0))
            .unwrap_or(0);
        let vec_count: i64 = self
            .db
            .query_row("SELECT COUNT(*) FROM note_vectors", [], |r| r.get(0))
            .unwrap_or(0);
        if mismatch > 0 || (notes_count > 0 && vec_count < notes_count) {
            let _ = self.rebuild_index()?;
        }
        Ok(())
    }

    /// Overrides the default minimum raw-confidence threshold used by [`BrainStore::find`].
    pub fn set_min_confidence(&mut self, threshold: Option<f32>) {
        self.embedder_cfg.min_confidence = threshold;
    }

    /// Root store directory (e.g. `~/.vigill`).
    #[must_use]
    pub fn store_dir(&self) -> &Path {
        &self.store_dir
    }

    /// Brain Markdown directory (`<store_dir>/brain`).
    #[must_use]
    pub fn brain_dir(&self) -> &Path {
        &self.brain_dir
    }

    /// Operator Ed25519 key used to sign outgoing encrypted sync records.
    #[must_use]
    pub fn operator_key(&self) -> &OperatorKey {
        &self.operator_key
    }

    /// Machine-local NIST FIPS 203 `ML-KEM-768` post-quantum keypair.
    #[must_use]
    pub fn pqc_key(&self) -> &PqcKeyPair {
        &self.pqc_key
    }

    /// 16-hex-char operator Ed25519 verifying key fingerprint.
    #[must_use]
    pub fn key_fingerprint(&self) -> String {
        self.operator_key.key_fingerprint()
    }

    /// 64-hex-char Ed25519 public verifying key.
    #[must_use]
    pub fn verifying_key_hex(&self) -> String {
        self.operator_key.verifying_key_hex()
    }

    /// 64-hex-char X25519 public key derived from the local Ed25519 key.
    #[must_use]
    pub fn x25519_public_hex(&self) -> String {
        self.operator_key.x25519_public_hex()
    }

    /// 16-hex-char `ML-KEM-768` encapsulation key fingerprint.
    #[must_use]
    pub fn pqc_fingerprint(&self) -> String {
        self.pqc_key.pqc_fingerprint()
    }

    /// Loaded organization DLP scrubbing policy.
    #[must_use]
    pub fn dlp_policy(&self) -> &DlpPolicy {
        &self.dlp_policy
    }

    /// Reloads `<store_dir>/dlp_policy.json` from disk.
    ///
    /// # Errors
    ///
    /// Returns [`VigillError`] if reading or parsing fails.
    pub fn reload_dlp_policy(&mut self) -> Result<()> {
        self.dlp_policy = DlpPolicy::load_or_empty(&self.store_dir.join(DLP_POLICY_FILE))?;
        Ok(())
    }

    /// Reads recent audit log events (newest first).
    #[must_use]
    pub fn recent_audit_events(&self, limit: usize) -> Vec<crate::security::AuditEvent> {
        let path = self.store_dir.join(AUDIT_LOG_FILE);
        let Ok(raw) = fs::read_to_string(path) else {
            return Vec::new();
        };
        let mut events: Vec<crate::security::AuditEvent> = raw
            .lines()
            .filter_map(|line| serde_json::from_str(line).ok())
            .collect();
        events.reverse();
        events.truncate(limit);
        events
    }

    /// Rebuilds the disposable SQLite FTS5 + Dual-Vector Graph-Modified embedding index
    /// from all `.md` files in `brain/`.
    ///
    /// # Errors
    ///
    /// Returns [`VigillError`] on filesystem or SQLite failure.
    pub fn rebuild_index(&mut self) -> Result<BrainRebuildReport> {
        ensure_brain_dirs(&self.brain_dir)?;
        let mut report = BrainRebuildReport::default();
        let mut notes = Vec::new();
        for path in collect_markdown_files(&self.brain_dir) {
            match read_note_file(&self.brain_dir, &self.rel_of(&path)) {
                Ok(note) => notes.push(note),
                Err(_) => report.files_skipped += 1,
            }
        }
        assign_unique_ids(&mut notes);

        let loaded: Vec<(BrainNote, String, Vec<String>, Vec<f32>)> = notes
            .into_iter()
            .map(|note| {
                let entities = extract_entities(&note.title, &note.body, &note.labels);
                let vec = self.embedder.embed(&embedding_text(&note));
                let rel = note.source.file.clone().unwrap_or_default();
                (note, rel, entities, vec)
            })
            .collect();

        // Compute offline dual-vector Graph-Modified Embeddings (`g_i`, arXiv:2610.18410).
        let graph_nodes: Vec<GraphNodeInput<'_>> = loaded
            .iter()
            .map(|(note, rel, entities, vec)| GraphNodeInput {
                id: note.id.as_str(),
                rel_path: rel.as_str(),
                links: &note.links,
                entities,
                updated_at_secs: note.updated_at.timestamp(),
                tool: note
                    .origin
                    .as_ref()
                    .and_then(|o| o.tool.as_deref())
                    .unwrap_or(""),
                vec,
            })
            .collect();
        let graph_out = compute_graph_modified_vectors(&graph_nodes, self.embedder.dim(), 0.30);

        let tx = self
            .db
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        // Opens are counted only in the index, so carry the counts over.
        let accesses = load_accesses(&tx)?;
        tx.execute("DELETE FROM notes", [])?;
        tx.execute("DELETE FROM notes_fts", [])?;
        tx.execute("DELETE FROM note_vectors", [])?;
        tx.execute("DELETE FROM brain_hints", [])?;

        let mut seen_files = HashSet::new();
        let mut seen_ids = HashSet::new();
        for (mut note, rel, entities, vec) in loaded {
            seen_files.insert(rel.clone());
            // Moved or deleted by someone else while this index was being computed.
            if !self.brain_dir.join(&rel).exists() {
                continue;
            }
            seen_ids.insert(note.id.clone());
            if let Some((at, count)) = accesses.get(&note.id) {
                note.merge_access(*at, *count);
            }
            let gvec = graph_out.graph_vectors.get(&note.id).map(Vec::as_slice);
            upsert_note_tx(
                &tx,
                &note,
                &rel,
                &self.embedder,
                Some(vec.as_slice()),
                gvec,
                Some(entities.as_slice()),
            )?;
            report.notes_indexed += 1;
        }
        // Another process may have saved notes since the files were listed; index those too.
        for path in collect_markdown_files(&self.brain_dir) {
            let rel = normalize_rel_path(path.strip_prefix(&self.brain_dir).unwrap_or(&path));
            if seen_files.contains(&rel) {
                continue;
            }
            let Ok(mut note) = read_note_file(&self.brain_dir, &rel) else {
                continue;
            };
            if !seen_ids.insert(note.id.clone()) {
                note.id = suffixed(&note.id, &rel, 12);
                seen_ids.insert(note.id.clone());
            }
            upsert_note_tx(&tx, &note, &rel, &self.embedder, None, None, None)?;
            report.notes_indexed += 1;
        }
        tx.commit()?;
        self.search_cache.take();

        self.refresh_index_yaml()?;
        self.refresh_hints_yaml()?;
        Ok(report)
    }

    /// Brings the index up to date with only the note files at `paths`, which may have been
    /// written, moved or deleted. Falls back to [`Self::rebuild_index`] when two files claim one ID.
    ///
    /// # Errors
    ///
    /// Returns [`VigillError`] on SQLite or filesystem failure.
    pub fn sync_changed_files<'a>(
        &mut self,
        paths: impl IntoIterator<Item = &'a PathBuf>,
    ) -> Result<()> {
        let rels: BTreeSet<String> = paths
            .into_iter()
            .filter(|p| {
                p.extension().is_some_and(|e| e == "md")
                    && !p
                        .file_name()
                        .is_some_and(|n| n.to_string_lossy().starts_with(['.', '_']))
            })
            .map(|p| self.rel_of(p))
            .filter(|rel| !rel.is_empty())
            .collect();
        if rels.is_empty() {
            return Ok(());
        }

        let mut changed = Vec::new();
        for rel in &rels {
            // A file that is missing, or half-written and unreadable, has nothing to index yet.
            let Ok(mut note) = read_note_file(&self.brain_dir, rel) else {
                continue;
            };
            let id_here: Option<String> = self
                .db
                .query_row("SELECT id FROM notes WHERE rel_path = ?1", [rel], |r| {
                    r.get(0)
                })
                .optional()?;
            let indexed: Option<(String, String, u64)> = self
                .db
                .query_row(
                    "SELECT rel_path, last_accessed_at, access_count FROM notes WHERE id = ?1",
                    [&note.id],
                    |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
                )
                .optional()?;
            let id_changed = id_here.is_some_and(|id| id != note.id);
            let id_shared = indexed
                .as_ref()
                .is_some_and(|(at, ..)| at != rel && self.brain_dir.join(at).exists());
            if id_changed || id_shared {
                self.rebuild_index()?;
                return Ok(());
            }
            if let Some((_, at, count)) = indexed {
                let at = DateTime::parse_from_rfc3339(&at)
                    .ok()
                    .map(|t| t.with_timezone(&Utc));
                note.merge_access(at, count);
            }
            let vec = self.embedder.embed(&embedding_text(&note));
            // The graph vector still holds while the text it came from is the same.
            let graph_vec: Option<Vec<u8>> = self
                .db
                .query_row(
                    "SELECT graph_vector FROM note_vectors
                     WHERE id = ?1 AND vector = ?2 AND model_id = ?3",
                    params![note.id, encode_vec(&vec), self.embedder.model_id()],
                    |r| r.get(0),
                )
                .optional()?
                .flatten();
            let graph_vec = graph_vec.and_then(|b| decode_vec(&b, vec.len()));
            changed.push((note, rel, vec, graph_vec));
        }

        let tx = self
            .db
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        for (note, rel, vec, graph_vec) in &changed {
            upsert_note_tx(
                &tx,
                note,
                rel,
                &self.embedder,
                Some(vec),
                graph_vec.as_deref(),
                None,
            )?;
        }
        for rel in &rels {
            if self.brain_dir.join(rel).exists() {
                continue;
            }
            // A moved note was given its new path above, so only deleted ones are left here.
            let gone: Option<String> = tx
                .query_row("SELECT id FROM notes WHERE rel_path = ?1", [rel], |r| {
                    r.get(0)
                })
                .optional()?;
            if let Some(id) = gone {
                delete_note_tx(&tx, &id)?;
            }
        }
        tx.commit()?;
        self.search_cache.take();
        Ok(())
    }

    fn rel_of(&self, path: &Path) -> String {
        path.strip_prefix(&self.brain_dir)
            .map(normalize_rel_path)
            .unwrap_or_default()
    }

    /// Saves a new atomic memory note with full JIT-on-write processing:
    /// secret scrubbing, content labeling, polarity/numeric-safe duplicate corroboration,
    /// bidirectional 1-hop linking, explicit `supersedes:` archival, SQLite indexing, and `_index.yaml` refresh.
    ///
    /// # Errors
    ///
    /// Returns [`VigillError`] on validation, filesystem, or SQLite failure.
    pub fn save(&mut self, input: SaveNoteInput) -> Result<SaveOutcome> {
        self.save_detailed(input).map(|r| r.outcome)
    }

    /// Saves a new atomic memory note and returns a [`SaveReport`] containing any superseded note
    /// IDs and non-destructive `potential_conflicts` hints for the calling agent.
    ///
    /// # Errors
    ///
    /// Returns [`VigillError`] on validation, filesystem, or SQLite failure.
    pub fn save_detailed(&mut self, input: SaveNoteInput) -> Result<SaveReport> {
        let now = input.timestamp.unwrap_or_else(Utc::now);
        let scrubbed_title =
            SecretScrubber::scrub_with_policy(input.title.trim(), &self.dlp_policy);
        let scrubbed_body = SecretScrubber::scrub_with_policy(input.body.trim(), &self.dlp_policy);
        let total_redactions = scrubbed_title.redactions + scrubbed_body.redactions;
        if total_redactions > 0 {
            self.bump_counter("secrets_scrubbed", total_redactions as u64)?;
            let _ = append_audit_event(
                &self.store_dir.join(AUDIT_LOG_FILE),
                "dlp_redaction",
                &format!("redacted {total_redactions} credential span(s) on brain save"),
            );
        }

        let title = if scrubbed_title.sanitized.is_empty() {
            summarize_first_line(&scrubbed_body.sanitized, 96)
        } else {
            scrubbed_title.sanitized
        };
        if title.is_empty() {
            return Err(VigillError::Validation {
                field: "title",
                reason: "note title or body must not be empty".to_owned(),
            });
        }
        let body = scrubbed_body.sanitized;

        let given_labels: Vec<String> = input
            .labels
            .iter()
            .map(|l| SecretScrubber::scrub_with_policy(l, &self.dlp_policy).sanitized)
            .collect();
        let labels = extract_content_labels(&title, &body, &given_labels);
        let open_to_general = normalize_hint_list(&input.open_to_general, MAX_OPEN_TO_HINTS);
        let open_to_specialized =
            normalize_hint_list(&input.open_to_specialized, MAX_OPEN_TO_HINTS);
        let given_evidence: Vec<String> = input
            .evidence
            .iter()
            .map(|e| SecretScrubber::scrub_with_policy(e, &self.dlp_policy).sanitized)
            .collect();
        let evidence = normalize_id_list(&given_evidence, 16);
        let confidence = input.confidence.unwrap_or(0.75).clamp(0.0, 1.0);
        let explicit_supersedes: Vec<String> = input
            .supersedes
            .iter()
            .map(|s| s.trim().to_owned())
            .filter(|s| !s.is_empty())
            .collect();
        let temporal_state = input.temporal_state.or_else(|| {
            if input.kind == BrainKind::Temporal || input.valid_until.is_some() {
                Some(if input.valid_until.is_some_and(|vu| now > vu) {
                    TemporalState::Expired
                } else {
                    TemporalState::Active
                })
            } else {
                None
            }
        });
        let observed_at = input.observed_at.or(
            if matches!(input.kind, BrainKind::Episodic | BrainKind::Temporal) {
                Some(now)
            } else {
                None
            },
        );

        // 1. Load cached vectors once from SQLite `note_vectors` so save_detailed never re-embeds
        //    existing notes during duplicate/conflict and auto-link scans.
        let cached_vecs = self.load_cached_vectors();
        let candidate_vec = self
            .embedder
            .embed(&format!("{title}\n{}\n{body}", labels.join(" ")));
        let mut conflict_candidates: Vec<(f32, BrainNoteSummary)> = Vec::new();
        if explicit_supersedes.is_empty()
            && !matches!(input.kind, BrainKind::Milestone | BrainKind::Episodic)
        {
            let norm_title = normalize_cmp_text(&title);
            let (cand_pos, cand_neg) = split_polarity(&title);
            let cand_nums = extract_numeric_tokens(&title);
            let cand_marks = distinctive_tokens(&title);
            let cand_project = project_of(input.origin.as_ref());
            let mut active_same_kind =
                self.list_notes_filtered(Some(input.kind), Some(NoteStatus::Active), 200)?;
            // Several notes can share a title; a true repeat belongs with the one that already says it.
            active_same_kind.sort_by_key(|n| {
                !(normalize_cmp_text(&n.title) == norm_title && contains_text(&n.body, &body))
            });

            for mut existing in active_same_kind {
                let exact = normalize_cmp_text(&existing.title) == norm_title;
                let (near, sim, polarity_conflict, numbers_conflict) = if exact {
                    (true, 1.0_f32, false, false)
                } else {
                    let sim = if let Some(ev) = cached_vecs.get(&existing.id) {
                        cosine_similarity_slice(&candidate_vec, ev)
                    } else {
                        let ev = self.embedder.embed(&format!(
                            "{}\n{}\n{}",
                            existing.title,
                            existing.labels.join(" "),
                            existing.body
                        ));
                        cosine_similarity_slice(&candidate_vec, &ev)
                    };
                    let (epos, eneg) = split_polarity(&existing.title);
                    let enums = extract_numeric_tokens(&existing.title);
                    let polarity_conflict =
                        !eneg.is_disjoint(&cand_pos) || !cand_neg.is_disjoint(&epos);
                    let numbers_conflict =
                        !enums.is_empty() && !cand_nums.is_empty() && enums != cand_nums;
                    let near = sim >= NEAR_DUPE_SIM_THRESHOLD
                        && !polarity_conflict
                        && !numbers_conflict
                        && distinctive_tokens(&existing.title) == cand_marks;
                    (near, sim, polarity_conflict, numbers_conflict)
                };

                let already_said = contains_text(&existing.body, &body)
                    && (exact || contains_text(&existing.body, &title));
                let other_project = matches!(
                    (cand_project, project_of(existing.origin.as_ref())),
                    (Some(a), Some(b)) if !a.eq_ignore_ascii_case(b)
                );
                // New words never go into a pinned note or into another project's note.
                let may_merge = already_said || !(existing.pinned || other_project);

                if (exact || near) && may_merge {
                    if existing.pinned {
                        self.record_access(&mut existing, now)?;
                        return Ok(SaveReport {
                            outcome: SaveOutcome::Corroborated(existing),
                            superseded_ids: Vec::new(),
                            potential_conflicts: Vec::new(),
                            needs_review: Vec::new(),
                            quota_warning: None,
                        });
                    }
                    existing.labels = merge_labels(&existing.labels, &labels);
                    if input.pinned {
                        existing.pinned = true;
                    }
                    // A near match has its own title, which can carry facts the body leaves out.
                    let title_part = (!exact).then_some(title.as_str());
                    for part in title_part.into_iter().chain([body.trim()]) {
                        if !contains_text(&existing.body, part) {
                            if !existing.body.trim().is_empty() {
                                existing.body.push_str("\n\n");
                            }
                            existing.body.push_str(part);
                        }
                    }
                    let existing_rel = existing.rel_path();
                    for raw_link in &input.links_general {
                        if let Ok(resolved) = self.resolve_note_rel_path(raw_link)
                            && resolved != existing_rel
                        {
                            push_unique_capped(
                                &mut existing.links_general,
                                resolved,
                                MAX_NOTE_LINKS,
                            );
                        }
                    }
                    for raw_link in input.links_specialized.iter().chain(input.links.iter()) {
                        if let Ok(resolved) = self.resolve_note_rel_path(raw_link)
                            && resolved != existing_rel
                            && !existing.links_general.contains(&resolved)
                        {
                            push_unique_capped(
                                &mut existing.links_specialized,
                                resolved,
                                MAX_NOTE_LINKS,
                            );
                        }
                    }
                    existing.links =
                        merge_link_union(&existing.links_general, &existing.links_specialized);
                    existing.open_to_general = merge_hint_list(
                        &existing.open_to_general,
                        &open_to_general,
                        MAX_OPEN_TO_HINTS,
                    );
                    existing.open_to_specialized = merge_hint_list(
                        &existing.open_to_specialized,
                        &open_to_specialized,
                        MAX_OPEN_TO_HINTS,
                    );
                    for ev in &evidence {
                        push_unique_capped(&mut existing.evidence, ev.clone(), 16);
                    }
                    existing.confidence = existing.confidence.max(confidence).min(1.0);
                    existing.confidence = (existing.confidence + 0.05).min(1.0);
                    existing.updated_at = now;
                    existing.last_accessed_at = now;
                    existing.access_count = existing.access_count.saturating_add(1);
                    if existing.origin.is_none() && input.origin.is_some() {
                        existing.origin = input.origin.filter(|o| !o.is_empty());
                    }

                    self.write_and_index_note(&mut existing)?;
                    self.refresh_index_yaml()?;
                    self.refresh_hints_yaml()?;
                    return Ok(SaveReport {
                        outcome: SaveOutcome::Corroborated(existing),
                        superseded_ids: Vec::new(),
                        potential_conflicts: Vec::new(),
                        needs_review: Vec::new(),
                        quota_warning: None,
                    });
                }

                if input.kind != BrainKind::Inbox
                    && ((sim >= 0.45 && (polarity_conflict || numbers_conflict)) || sim >= 0.72)
                {
                    conflict_candidates.push((sim, note_to_summary(&existing)));
                }
            }
        }
        conflict_candidates.sort_by(|a, b| b.0.total_cmp(&a.0));
        let potential_conflicts: Vec<BrainNoteSummary> = conflict_candidates
            .into_iter()
            .take(3)
            .map(|(_, summary)| summary)
            .collect();

        // 1b. Enforce the Starter cap only when creating a new note that counts toward it.
        // Corroborating existing notes (above), reading, searching, and Obsidian editing stay unlocked forever.
        let mut quota_warning = None;
        if counts_toward_cap(input.kind, &labels)
            && let Some(limit) = self.memory_cap
        {
            let used = self.active_durable_memory_count()?;
            if used >= limit {
                return Err(VigillError::QuotaExceeded {
                    used,
                    limit,
                    upgrade_url: UPGRADE_PRICING_URL.to_owned(),
                    message: format!(
                        "Starter memory limit reached ({used}/{limit} active memories). Existing notes stay readable and editable forever. Upgrade to Pro for unlimited memories and post-quantum E2EE sync"
                    ),
                });
            }
            let next_used = used.saturating_add(1);
            if next_used >= (limit.saturating_mul(80)) / 100 {
                quota_warning = Some(format!(
                    "Starter memory usage: {next_used}/{limit}. Upgrade to Pro for unlimited memories and E2EE sync: {UPGRADE_PRICING_URL}"
                ));
            }
        }

        // 2. Mint immutable note ID and construct new note.
        let id = mint_note_id(input.kind, &title, &body, now);
        let origin = input.origin.filter(|o| !o.is_empty());
        let mut links_general: Vec<String> = Vec::new();
        let mut links_specialized: Vec<String> = Vec::new();
        let mut explicit_link_targets: Vec<(String, LinkScope)> = Vec::new();
        for raw_link in &input.links_general {
            if let Ok(resolved) = self.resolve_note_rel_path(raw_link)
                && push_unique_capped(&mut links_general, resolved.clone(), MAX_NOTE_LINKS)
            {
                explicit_link_targets.push((resolved, LinkScope::General));
            }
        }
        for raw_link in input.links_specialized.iter().chain(input.links.iter()) {
            if let Ok(resolved) = self.resolve_note_rel_path(raw_link)
                && !links_general.contains(&resolved)
                && push_unique_capped(&mut links_specialized, resolved.clone(), MAX_NOTE_LINKS)
            {
                explicit_link_targets.push((resolved, LinkScope::Specialized));
            }
        }
        let links = merge_link_union(&links_general, &links_specialized);

        let mut note = BrainNote {
            id: id.clone(),
            kind: input.kind,
            title,
            status: NoteStatus::Active,
            pinned: input.pinned,
            confidence,
            labels,
            open_to_general,
            open_to_specialized,
            links_general,
            links_specialized,
            links,
            evidence,
            supersedes: explicit_supersedes.clone(),
            observed_at,
            valid_from: input.valid_from,
            valid_until: input.valid_until,
            temporal_state,
            follows: input
                .follows
                .map(|s| s.trim().to_owned())
                .filter(|s| !s.is_empty()),
            created_at: now,
            updated_at: now,
            last_accessed_at: now,
            access_count: 1,
            origin,
            body,
            source: NoteSource::default(),
        };
        let new_rel = note.rel_path();

        // Wire bidirectional backlinks for explicit agent-supplied scoped links.
        for (target_rel, scope) in explicit_link_targets {
            if let Ok(mut neighbor) = self.read_note_by_ref(&target_rel)
                && neighbor.id != note.id
                && insert_scoped_link(&mut neighbor, new_rel.clone(), scope)
            {
                self.write_and_index_note(&mut neighbor)?;
            }
        }

        // 3. Auto-wire top 1-hop neighbor links across active non-inbox/non-episodic notes.
        let mut linked_neighbor_ids: Vec<String> = Vec::new();
        if !matches!(note.kind, BrainKind::Inbox | BrainKind::Episodic) {
            let label_set: HashSet<&str> = note.labels.iter().map(String::as_str).collect();
            let active_all = self.list_notes_filtered(None, Some(NoteStatus::Active), 250)?;
            let mut scored: Vec<(f32, BrainNote)> = Vec::new();
            for cand in active_all {
                if cand.id == note.id || matches!(cand.kind, BrainKind::Inbox | BrainKind::Episodic)
                {
                    continue;
                }
                if explicit_supersedes
                    .iter()
                    .any(|s| s == &cand.id || s == &cand.rel_path() || cand.id.starts_with(s))
                {
                    continue;
                }
                let shared_labels = cand
                    .labels
                    .iter()
                    .filter(|l| label_set.contains(l.as_str()))
                    .count();
                let sim = if let Some(cand_vec) = cached_vecs.get(&cand.id) {
                    cosine_similarity_slice(&candidate_vec, cand_vec)
                } else {
                    let cand_vec = self.embedder.embed(&format!(
                        "{}\n{}\n{}",
                        cand.title,
                        cand.labels.join(" "),
                        cand.body
                    ));
                    cosine_similarity_slice(&candidate_vec, &cand_vec)
                };
                let combo = sim + (shared_labels as f32) * 0.14;
                if sim >= AUTO_LINK_SIM_THRESHOLD || shared_labels >= 2 {
                    scored.push((combo, cand));
                }
            }
            scored.sort_by(|a, b| b.0.total_cmp(&a.0));
            for (_, mut neighbor) in scored.into_iter().take(3) {
                let n_rel = neighbor.rel_path();
                if note.links.len() < MAX_NOTE_LINKS && !note.links.contains(&n_rel) {
                    let same_proj = match (
                        note.origin.as_ref().and_then(|o| o.project_hint.as_deref()),
                        neighbor
                            .origin
                            .as_ref()
                            .and_then(|o| o.project_hint.as_deref()),
                    ) {
                        (Some(a), Some(b)) => a.eq_ignore_ascii_case(b),
                        _ => true,
                    };
                    let scope = if same_proj {
                        LinkScope::Specialized
                    } else {
                        LinkScope::General
                    };
                    insert_scoped_link(&mut note, n_rel, scope);
                    if insert_scoped_link(&mut neighbor, new_rel.clone(), scope) {
                        let n_vec = cached_vecs.get(&neighbor.id).map(Vec::as_slice);
                        self.write_and_index_note_with_vec(&mut neighbor, n_vec)?;
                        linked_neighbor_ids.push(neighbor.id);
                    }
                }
            }
        }
        let _ = linked_neighbor_ids;

        // 4. Persist new note first reusing precomputed embedding + incremental graph vector.
        let note_entities = extract_entities(&note.title, &note.body, &note.labels);
        let inc_graph_vec = compute_incremental_graph_vec(
            &candidate_vec,
            &note.links,
            &cached_vecs,
            self.embedder.dim(),
            0.30,
        );
        self.write_and_index_note_with_vecs(
            &mut note,
            Some(&candidate_vec),
            Some(&inc_graph_vec),
            Some(&note_entities),
        )?;

        // 5. Apply explicit `supersedes:` targets (protecting pinned notes unless overridden).
        let mut superseded_ids = Vec::new();
        for target in &explicit_supersedes {
            if let Ok(mut old) = self.read_note_by_ref(target) {
                if old.id == note.id || old.status != NoteStatus::Active {
                    continue;
                }
                if old.pinned && !input.force_override_pinned {
                    continue;
                }
                old.status = NoteStatus::Superseded;
                old.updated_at = now;
                self.write_and_index_note(&mut old)?;
                superseded_ids.push(old.id);
            }
        }

        let mut needs_review = Vec::new();
        if !superseded_ids.is_empty() {
            let all = self.list_notes_filtered(None, None, 10_000)?;
            let replacements = Replacements::new(&all);
            needs_review = all
                .iter()
                .filter(|n| n.status == NoteStatus::Active && n.id != note.id)
                .filter(|n| !matches!(n.kind, BrainKind::Episodic | BrainKind::Inbox))
                .filter(|n| {
                    replacements
                        .affecting(n)
                        .iter()
                        .any(|o| superseded_ids.contains(&o.id))
                })
                .map(note_to_summary)
                .collect();
        }

        // 5b. Transition temporal predecessor (`follows:`) to `temporal_state: superseded` when unpinned.
        if let Some(ref prev_ref) = note.follows
            && let Ok(mut prev) = self.read_note_by_ref(prev_ref)
            && prev.id != note.id
            && prev.status == NoteStatus::Active
            && !prev.pinned
        {
            prev.temporal_state = Some(TemporalState::Superseded);
            prev.updated_at = now;
            self.write_and_index_note(&mut prev)?;
        }

        let _ = append_audit_event(
            &self.store_dir.join(AUDIT_LOG_FILE),
            "note_saved",
            &format!("{} ({})", note.id, note.kind),
        );
        self.refresh_index_yaml()?;
        self.refresh_hints_yaml()?;
        Ok(SaveReport {
            outcome: SaveOutcome::Created(note),
            superseded_ids,
            potential_conflicts,
            needs_review,
            quota_warning,
        })
    }

    /// Returns the compact Level 0 brain map (`_index.yaml`, folder counts, labels, pinned, recent, local WIP).
    ///
    /// # Errors
    ///
    /// Returns [`VigillError`] on filesystem or SQLite failure.
    pub fn map(&self) -> Result<BrainMap> {
        self.map_for_project(None)
    }

    /// Like [`BrainStore::map`], with `rules` chosen for `project`.
    ///
    /// # Errors
    ///
    /// Returns [`VigillError`] on filesystem or SQLite failure.
    pub fn map_for_project(&self, project: Option<&str>) -> Result<BrainMap> {
        let index_path = self.brain_dir.join(INDEX_YAML_FILE);
        let index_yaml = if index_path.exists() {
            fs::read_to_string(&index_path)?
        } else {
            self.render_index_yaml()?
        };

        let all_notes = self.list_notes_filtered(None, None, 10_000)?;
        let mut folder_counts: BTreeMap<String, usize> = BTreeMap::new();
        for kind in BrainKind::ALL {
            folder_counts.insert(kind.folder().to_owned(), 0);
        }
        let mut archive_count = 0usize;
        let mut label_freq: HashMap<String, usize> = HashMap::new();
        let mut pinned = Vec::new();
        let mut active = Vec::new();
        let mut rules = Vec::new();

        for note in all_notes {
            if note.status == NoteStatus::Active {
                *folder_counts
                    .entry(note.kind.folder().to_owned())
                    .or_insert(0) += 1;
                for label in &note.labels {
                    *label_freq.entry(label.clone()).or_insert(0) += 1;
                }
                let summary = note_to_summary(&note);
                if note.pinned {
                    pinned.push(summary.clone());
                }
                let applies_here = project_of(note.origin.as_ref())
                    .is_none_or(|p| project.is_some_and(|here| here.eq_ignore_ascii_case(p)));
                if applies_here && matches!(note.kind, BrainKind::Preference | BrainKind::Decision)
                {
                    rules.push(summary.clone());
                }
                if !matches!(note.kind, BrainKind::Inbox | BrainKind::Episodic) {
                    active.push(summary);
                }
            } else {
                archive_count += 1;
            }
        }

        let mut top_labels: Vec<(String, usize)> = label_freq.into_iter().collect();
        top_labels.sort_by(|a, b| b.1.cmp(&a.1).then_with(|| a.0.cmp(&b.0)));
        top_labels.truncate(12);

        active.sort_by_key(|a| std::cmp::Reverse(a.updated_at));
        pinned.sort_by_key(|a| std::cmp::Reverse(a.updated_at));
        rules.sort_by_key(|r| {
            (
                r.kind != BrainKind::Preference,
                std::cmp::Reverse(r.updated_at),
            )
        });
        rules.truncate(MAX_BRIEF_RULES);
        let recent: Vec<BrainNoteSummary> = active.into_iter().take(8).collect();

        let total_active: usize = folder_counts.values().sum();
        let total_all = total_active + archive_count;
        let local_wip = self.load_local_wip()?;
        let memory_quota = self.memory_quota().ok();

        Ok(BrainMap {
            index_yaml,
            folder_counts,
            archive_count,
            top_labels,
            rules,
            pinned,
            recent,
            local_wip,
            total_active,
            total_all,
            cloud_sync_status: None,
            active_context_alerts: None,
            memory_quota,
        })
    }

    /// Opens a note verbatim by relative path, exact ID, or unique ID prefix, bumping LRU access stats
    /// and returning 1-hop outgoing `linked_neighbors` and incoming `backlinks`.
    ///
    /// # Errors
    ///
    /// Returns [`VigillError::Validation`] if the note cannot be found or prefix is ambiguous.
    pub fn open_note(&mut self, id_or_path: &str) -> Result<OpenedNote> {
        let mut note = self.read_note_by_ref(id_or_path)?;
        self.record_usage(|s| s.record_access(&mut note, Utc::now()));

        let rel_path = note.rel_path();
        let mut linked_neighbors = Vec::new();
        for link in &note.links {
            if let Ok(target) = self.read_note_by_ref(link) {
                linked_neighbors.push(note_to_summary(&target));
            }
        }
        let mut scoped_links = Vec::with_capacity(note.links.len());
        for target in &note.links_general {
            scoped_links.push(ScopedLink {
                target: target.clone(),
                scope: LinkScope::General,
            });
        }
        for target in &note.links_specialized {
            if !note.links_general.contains(target) {
                scoped_links.push(ScopedLink {
                    target: target.clone(),
                    scope: LinkScope::Specialized,
                });
            }
        }

        let all_notes = self.list_notes_filtered(None, None, 10_000)?;
        let outdated_links = Replacements::new(&all_notes).affecting(&note);
        let mut backlinks = Vec::new();
        for cand in all_notes {
            if cand.id == note.id {
                continue;
            }
            if cand.links.iter().any(|l| {
                l == &rel_path || l == &note.id || l.ends_with(&format!("/{}.md", note.id))
            }) {
                backlinks.push(note_to_summary(&cand));
            }
        }

        Ok(OpenedNote {
            note,
            rel_path,
            linked_neighbors,
            scoped_links,
            backlinks,
            outdated_links,
        })
    }

    /// Searches notes via hybrid FTS5 BM25 + label overlap + embedding RRF (`k = 60`),
    /// gated by a pre-RRF absolute raw-confidence threshold so unanswerable queries abstain cleanly.
    ///
    /// # Errors
    ///
    /// Returns [`VigillError`] on SQLite or parsing failure.
    pub fn find(&mut self, req: &FindQuery) -> Result<Vec<BrainSearchHit>> {
        self.find_with_abstention(req).map(|r| r.hits)
    }

    /// Searches notes via a fast two-stage query-routed hybrid pipeline:
    /// - **Stage 1:** FTS5 BM25 + original semantic vector `e_i` + offline Graph-Modified vector
    ///   `g_i` + IDF-weighted entity overlap + label overlap (zero full-corpus body re-stemming).
    /// - **Stage 2:** Precision IDF-weighted stem overlap + exact-phrase bonus + 1-hop graph
    ///   expansion (on `MultiHop` / `Temporal` routes) strictly over the top-80 Stage-1 union.
    /// - **Abstention:** 7-feature calibrated logistic [`crate::neural::AbstentionHead`].
    ///
    /// # Errors
    ///
    /// Returns [`VigillError`] on SQLite or parsing failure.
    pub fn find_with_abstention(&mut self, req: &FindQuery) -> Result<BrainSearchResponse> {
        let fusion = self.embedder.fusion_weights();
        let abs_head = self.embedder.abstention_head();
        let min_conf = req
            .min_confidence
            .or(self.embedder_cfg.min_confidence)
            .unwrap_or(abs_head.threshold)
            .clamp(0.0, 1.0);
        let limit = req.limit.clamp(1, 200);
        let q_trimmed = req.query.trim();
        let route = classify_query_route(q_trimmed);
        let temporal = crate::ledger::parse_temporal_query(q_trimmed, Utc::now());
        let search_archive = req.include_archive
            || temporal.historical_intent
            || matches!(req.status, Some(NoteStatus::Cold | NoteStatus::Superseded));

        let all_notes = self.list_shared(req.kind, req.status, 10_000)?;
        let candidates: Vec<Arc<BrainNote>> = all_notes
            .into_iter()
            .filter(|n| {
                if !search_archive && req.status.is_none() && n.status != NoteStatus::Active {
                    return false;
                }
                if let Some(ref lbl) = req.label {
                    let target = normalize_label(lbl);
                    if !n.labels.iter().any(|l| l == &target) {
                        return false;
                    }
                }
                true
            })
            .collect();

        if candidates.is_empty() {
            return Ok(BrainSearchResponse {
                hits: Vec::new(),
                abstained: true,
                top_raw_confidence: 0.0,
                min_confidence_used: min_conf,
                query_route: route.as_str().to_owned(),
            });
        }

        self.record_usage(|s| s.bump_counter("recalls_total", 1));

        let clean_q = q_trimmed;
        if clean_q.is_empty() {
            let mut sorted = candidates;
            sorted.sort_by(|a, b| {
                b.pinned
                    .cmp(&a.pinned)
                    .then_with(|| b.updated_at.cmp(&a.updated_at))
            });
            let hits: Vec<BrainSearchHit> = sorted
                .into_iter()
                .take(limit)
                .map(|n| BrainSearchHit {
                    note: note_to_summary(&n),
                    score: if n.pinned { 1.1 } else { 1.0 },
                    raw_confidence: 1.0,
                    confidence_features: [1.0; 7],
                    match_reasons: vec!["recent".to_owned()],
                    outdated_links: Vec::new(),
                })
                .collect();
            return Ok(BrainSearchResponse {
                abstained: hits.is_empty(),
                top_raw_confidence: if hits.is_empty() { 0.0 } else { 1.0 },
                hits,
                min_confidence_used: min_conf,
                query_route: route.as_str().to_owned(),
            });
        }

        // Route-specific hybrid weights (zero LLM): keep direct `e_i` at full strength while
        // `g_i` and `ent` act as clean complementary signals.
        let base_fts = fusion.fts_weight;
        let base_sem = fusion.sem_weight;
        let lbl_w = fusion.lbl_weight;
        let mut lex_w = fusion.lex_weight;
        let (fts_w, sem_w, graph_w, ent_w) = match route {
            QueryRoute::Troubleshooting => {
                lex_w *= 1.15;
                (base_fts * 1.25, base_sem * 0.95, base_sem * 0.15, 0.50)
            }
            QueryRoute::Temporal => (base_fts * 1.05, base_sem * 0.95, base_sem * 0.30, 0.45),
            QueryRoute::Preference => (base_fts, base_sem * 1.10, base_sem * 0.20, 0.20),
            QueryRoute::MultiHop => (base_fts, base_sem * 0.95, base_sem * 0.45, 0.50),
            QueryRoute::General => (base_fts, base_sem, base_sem * 0.20, 0.25),
        };

        let by_id: HashMap<String, Arc<BrainNote>> = candidates
            .iter()
            .map(|n| (n.id.clone(), Arc::clone(n)))
            .collect();
        let mut scores: HashMap<String, f64> = HashMap::new();
        let mut reasons: HashMap<String, BTreeSet<String>> = HashMap::new();
        let mut sem_sim_by_id: HashMap<String, f32> = HashMap::new();
        let mut fts_norm_by_id: HashMap<String, f32> = HashMap::new();
        let mut ent_cov_by_id: HashMap<String, f32> = HashMap::new();

        // === STAGE 1: Fast Candidate Generation (no full-corpus body re-stemming) ===
        // 1a. FTS5 BM25 ranking
        let fts_query = build_fts_query(clean_q);
        if !fts_query.is_empty() {
            let mut stmt = self.db.prepare(
                "SELECT id, -bm25(notes_fts) FROM notes_fts WHERE notes_fts MATCH ?1 ORDER BY bm25(notes_fts) LIMIT 150",
            )?;
            let mut fts_rows: Vec<(String, f32)> = Vec::new();
            if let Ok(rows) = stmt.query_map(params![fts_query], |r| {
                Ok((r.get::<_, String>(0)?, r.get::<_, f64>(1)? as f32))
            }) {
                for row in rows.flatten() {
                    if by_id.contains_key(&row.0) {
                        fts_rows.push(row);
                    }
                }
            }
            let max_bm25 = fts_rows
                .iter()
                .map(|(_, s)| *s)
                .fold(0.0_f32, f32::max)
                .max(1e-4);
            for (rank, (id, bm)) in fts_rows.into_iter().enumerate() {
                fts_norm_by_id.insert(id.clone(), (bm / max_bm25).clamp(0.0, 1.0));
                *scores.entry(id.clone()).or_insert(0.0) += fts_w / (RRF_K + rank as f64 + 1.0)
                    + KEYWORD_STRENGTH_WEIGHT * f64::from(bm / max_bm25) / RRF_K;
                reasons.entry(id).or_default().insert("fts".to_owned());
            }
        }

        // 1b. Dual-vector semantic (`e_i`) + offline Graph-Modified (`g_i`) cosine ranking
        let q_vec = self.embedder.embed(clean_q);
        let indexed = self.indexed_notes()?;
        let q_stems: HashSet<String> = tokenize_and_stem(clean_q).into_iter().collect();
        let mut sem_ranked: Vec<(String, f32)> = Vec::new();
        let mut graph_ranked: Vec<(String, f32)> = Vec::new();
        for row in indexed.iter().filter(|r| by_id.contains_key(&r.id)) {
            if let Some(vec) = &row.vector {
                let sim = cosine_similarity_slice(&q_vec, vec);
                if sim > 0.0 {
                    sem_sim_by_id.insert(row.id.clone(), sim);
                }
                if sim >= 0.16 {
                    sem_ranked.push((row.id.clone(), sim));
                }
            }
            if let Some(vec) = &row.graph_vector {
                let sim = cosine_similarity_slice(&q_vec, vec);
                if sim >= 0.16 {
                    graph_ranked.push((row.id.clone(), sim));
                }
            }
        }
        sem_ranked.sort_by(|a, b| b.1.total_cmp(&a.1));
        for (rank, (id, _)) in sem_ranked.iter().take(60).enumerate() {
            *scores.entry(id.clone()).or_insert(0.0) += sem_w / (RRF_K + rank as f64 + 1.0);
            reasons
                .entry(id.clone())
                .or_default()
                .insert("semantic".to_owned());
        }
        graph_ranked.sort_by(|a, b| b.1.total_cmp(&a.1));
        for (rank, (id, _)) in graph_ranked.iter().take(60).enumerate() {
            *scores.entry(id.clone()).or_insert(0.0) += graph_w / (RRF_K + rank as f64 + 1.0);
            reasons
                .entry(id.clone())
                .or_default()
                .insert("graph".to_owned());
        }

        // 1c. IDF-weighted entity overlap using precomputed `notes.entities_json`.
        let q_entities = extract_entities(clean_q, "", &[]);
        if !q_entities.is_empty() {
            let mut ent_df: HashMap<&str, usize> = HashMap::new();
            let searched = || indexed.iter().filter(|r| by_id.contains_key(&r.id));
            for entity in searched().flat_map(|r| &r.entities) {
                *ent_df.entry(entity).or_insert(0) += 1;
            }
            let n_docs = candidates.len().max(1) as f32;
            let q_ent_set: HashSet<&str> = q_entities.iter().map(String::as_str).collect();
            let skip_ubiq = candidates.len() > 20;
            let is_discriminative = |e: &str| -> bool {
                if !skip_ubiq {
                    return true;
                }
                let df = ent_df.get(e).copied().unwrap_or(0);
                df * 2 <= candidates.len()
            };
            let total_q_idf: f32 = q_ent_set
                .iter()
                .filter(|e| is_discriminative(e))
                .map(|e| {
                    let df = ent_df.get(*e).copied().unwrap_or(1) as f32;
                    ((n_docs + 1.0) / (df + 1.0)).ln() + 1.0
                })
                .sum::<f32>()
                .max(1e-4);
            let mut ent_ranked: Vec<(String, f32)> = Vec::new();
            for row in searched() {
                let mut hit_idf = 0.0_f32;
                for e in &row.entities {
                    if q_ent_set.contains(e.as_str()) && is_discriminative(e) {
                        let df = ent_df.get(e.as_str()).copied().unwrap_or(1) as f32;
                        hit_idf += ((n_docs + 1.0) / (df + 1.0)).ln() + 1.0;
                    }
                }
                if hit_idf > 0.0 {
                    let cov = (hit_idf / total_q_idf).clamp(0.0, 1.0);
                    ent_cov_by_id.insert(row.id.clone(), cov);
                    ent_ranked.push((row.id.clone(), cov));
                }
            }
            ent_ranked.sort_by(|a, b| b.1.total_cmp(&a.1));
            for (rank, (id, _)) in ent_ranked.into_iter().take(60).enumerate() {
                *scores.entry(id.clone()).or_insert(0.0) += ent_w / (RRF_K + rank as f64 + 1.0);
                reasons.entry(id).or_default().insert("entity".to_owned());
            }
        }

        // 1d. Fast metadata-only label overlap (no full body scan).
        let q_lower = clean_q.to_ascii_lowercase();
        let mut lbl_ranked: Vec<(String, usize)> = Vec::new();
        for note in &candidates {
            let label_hits = note
                .labels
                .iter()
                .filter(|l| {
                    l.contains(&q_lower)
                        || q_lower.contains(l.as_str())
                        || tokenize_and_stem(l).iter().any(|st| q_stems.contains(st))
                })
                .count();
            let title_hit = usize::from(note.title.to_ascii_lowercase().contains(&q_lower));
            let total_hit = label_hits * 2 + title_hit;
            if total_hit > 0 {
                lbl_ranked.push((note.id.clone(), total_hit));
            }
        }
        lbl_ranked.sort_by_key(|a| std::cmp::Reverse(a.1));
        for (rank, (id, _)) in lbl_ranked.into_iter().take(60).enumerate() {
            *scores.entry(id.clone()).or_insert(0.0) += lbl_w / (RRF_K + rank as f64 + 1.0);
            reasons.entry(id).or_default().insert("label".to_owned());
        }

        // === STAGE 2: Precision Rerank + 1-Hop Expansion strictly on top-160 Stage-1 union ===
        let mut stage1_order: Vec<(String, f64)> =
            scores.iter().map(|(k, &v)| (k.clone(), v)).collect();
        stage1_order.sort_by(|a, b| b.1.total_cmp(&a.1));
        let stage2_ids: Vec<String> = stage1_order
            .iter()
            .take(160)
            .map(|(id, _)| id.clone())
            .collect();

        let mut lex_cov_by_id: HashMap<String, f32> = HashMap::new();
        let mut idf_cov_by_id: HashMap<String, f32> = HashMap::new();
        if !q_stems.is_empty() && !stage2_ids.is_empty() {
            let mut note_stem_sets: Vec<(String, HashSet<String>)> =
                Vec::with_capacity(stage2_ids.len());
            let mut stem_df: HashMap<&str, usize> = HashMap::new();
            for id in &stage2_ids {
                if let Some(note) = by_id.get(id) {
                    let sset: HashSet<String> =
                        tokenize_and_stem(&format!("{} {}", note.title, note.body))
                            .into_iter()
                            .collect();
                    for qs in &q_stems {
                        if sset.contains(qs) {
                            *stem_df.entry(qs.as_str()).or_insert(0) += 1;
                        }
                    }
                    note_stem_sets.push((id.clone(), sset));
                }
            }
            let s2_n = stage2_ids.len().max(1) as f32;
            let total_stem_idf: f32 = q_stems
                .iter()
                .map(|qs| {
                    let df = stem_df.get(qs.as_str()).copied().unwrap_or(1) as f32;
                    ((s2_n + 1.0) / (df + 1.0)).ln() + 1.0
                })
                .sum::<f32>()
                .max(1e-4);
            let mut lex_ranked: Vec<(String, f32)> = Vec::new();
            for (id, sset) in note_stem_sets {
                let mut raw_hits = 0usize;
                let mut hit_idf = 0.0_f32;
                for qs in &q_stems {
                    if sset.contains(qs) {
                        raw_hits += 1;
                        let df = stem_df.get(qs.as_str()).copied().unwrap_or(1) as f32;
                        hit_idf += ((s2_n + 1.0) / (df + 1.0)).ln() + 1.0;
                    }
                }
                if raw_hits > 0 {
                    lex_cov_by_id.insert(id.clone(), raw_hits as f32 / q_stems.len() as f32);
                    let idf_cov = (hit_idf / total_stem_idf).clamp(0.0, 1.0);
                    idf_cov_by_id.insert(id.clone(), idf_cov);
                    lex_ranked.push((id, idf_cov));
                }
            }
            lex_ranked.sort_by(|a, b| b.1.total_cmp(&a.1));
            for (rank, (id, _)) in lex_ranked.into_iter().take(60).enumerate() {
                *scores.entry(id.clone()).or_insert(0.0) += lex_w / (RRF_K + rank as f64 + 1.0);
                reasons.entry(id).or_default().insert("lexical".to_owned());
            }
        }

        // Stage-2 ColBERT-style token MaxSim reranking on top-25 neural candidates (0 extra RAM).
        if matches!(self.embedder, Embedder::Neural(_)) && !stage2_ids.is_empty() {
            let doc_pairs: Vec<(&str, String)> = stage2_ids
                .iter()
                .take(25)
                .filter_map(|id| {
                    let note = by_id.get(id)?;
                    Some((id.as_str(), format!("{} {}", note.title, note.body)))
                })
                .collect();
            let doc_refs: Vec<(&str, &str)> = doc_pairs
                .iter()
                .map(|(id, txt)| (*id, txt.as_str()))
                .collect();
            let mut maxsim_ranked: Vec<(String, f32)> = self
                .embedder
                .batch_token_maxsim(clean_q, &doc_refs)
                .into_iter()
                .filter(|(_, s)| *s > 0.05)
                .collect();
            maxsim_ranked.sort_by(|a, b| b.1.total_cmp(&a.1));
            for (rank, (id, _)) in maxsim_ranked.into_iter().take(25).enumerate() {
                *scores.entry(id.clone()).or_insert(0.0) += 0.70 / (RRF_K + rank as f64 + 1.0);
                reasons.entry(id).or_default().insert("maxsim".to_owned());
            }
        }

        // 1-hop graph expansion on MultiHop and Temporal routes from top-3 Stage-1 seeds.
        if matches!(route, QueryRoute::MultiHop | QueryRoute::Temporal) && !stage1_order.is_empty()
        {
            let mut id_by_rel: HashMap<String, String> = HashMap::new();
            for n in &candidates {
                id_by_rel.insert(n.rel_path(), n.id.clone());
            }
            for (seed_id, seed_score) in stage1_order.iter().take(3) {
                let Some(seed) = by_id.get(seed_id) else {
                    continue;
                };
                let boost = 0.45 * (*seed_score) / 3.0;
                for link in &seed.links {
                    let target_id = id_by_rel.get(link).cloned().or_else(|| {
                        let stem = link
                            .trim_end_matches(".md")
                            .rsplit('/')
                            .next()
                            .unwrap_or("");
                        by_id.contains_key(stem).then(|| stem.to_owned())
                    });
                    if let Some(tid) = target_id
                        && tid != *seed_id
                    {
                        *scores.entry(tid.clone()).or_insert(0.0) += boost;
                        reasons.entry(tid).or_default().insert("1hop".to_owned());
                    }
                }
            }
        }

        // === Calibrated 7-feature Binary Abstention Head ===
        let mut sem_vals: Vec<f32> = stage2_ids
            .iter()
            .filter_map(|id| sem_sim_by_id.get(id).copied())
            .collect();
        sem_vals.sort_by(|a, b| b.total_cmp(a));
        let sem_ref5 = sem_vals.get(4).copied().unwrap_or(0.0);

        let mut idf_vals: Vec<f32> = stage2_ids
            .iter()
            .filter_map(|id| idf_cov_by_id.get(id).copied())
            .collect();
        idf_vals.sort_by(|a, b| b.total_cmp(a));
        let idf_ref5 = idf_vals.get(4).copied().unwrap_or(0.0);

        let proj_hint = req
            .project_hint
            .as_deref()
            .map(|s| s.trim().to_ascii_lowercase())
            .filter(|s| !s.is_empty());

        let mut all_hits: Vec<BrainSearchHit> = scores
            .into_iter()
            .filter_map(|(id, base_score)| {
                let note = by_id.get(&id)?;
                let sem_sim = sem_sim_by_id
                    .get(&id)
                    .copied()
                    .unwrap_or(0.0)
                    .clamp(0.0, 1.0);
                let sem_margin = (sem_sim - sem_ref5).max(0.0);
                let idf_cov = idf_cov_by_id
                    .get(&id)
                    .copied()
                    .unwrap_or(0.0)
                    .clamp(0.0, 1.0);
                let idf_margin = (idf_cov - idf_ref5).max(0.0);
                let ent_cov = ent_cov_by_id
                    .get(&id)
                    .copied()
                    .unwrap_or(0.0)
                    .clamp(0.0, 1.0);
                let lex_cov = lex_cov_by_id
                    .get(&id)
                    .copied()
                    .unwrap_or(0.0)
                    .clamp(0.0, 1.0);
                let fts_norm = fts_norm_by_id
                    .get(&id)
                    .copied()
                    .unwrap_or(0.0)
                    .clamp(0.0, 1.0);
                let feats = [
                    sem_sim, sem_margin, idf_cov, idf_margin, ent_cov, lex_cov, fts_norm,
                ];
                let raw_confidence = abs_head.score(&feats);

                let mut mult = 1.0_f64 + f64::from(note.confidence) * 0.15;
                if note.pinned {
                    mult *= 1.15;
                }
                match route {
                    QueryRoute::Troubleshooting
                        if matches!(note.kind, BrainKind::DeadEnd | BrainKind::Procedure) =>
                    {
                        mult *= 1.18;
                    }
                    QueryRoute::Preference
                        if matches!(note.kind, BrainKind::Preference | BrainKind::Decision) =>
                    {
                        mult *= 1.18;
                    }
                    _ => {}
                }
                if temporal.start.is_some() || temporal.end.is_some() {
                    let after_ok = temporal.start.is_none_or(|after| note.updated_at >= after);
                    let before_ok = temporal.end.is_none_or(|before| note.updated_at <= before);
                    if after_ok && before_ok {
                        mult *= 1.15;
                        reasons
                            .entry(id.clone())
                            .or_default()
                            .insert("temporal_window".to_owned());
                    }
                }
                if let Some(ref ph) = proj_hint
                    && note
                        .origin
                        .as_ref()
                        .and_then(|o| o.project_hint.as_deref())
                        .is_some_and(|nph| nph.eq_ignore_ascii_case(ph))
                {
                    mult *= 1.10;
                    reasons
                        .entry(id.clone())
                        .or_default()
                        .insert("project_hint".to_owned());
                }
                match note.status {
                    NoteStatus::Superseded => mult *= 0.60,
                    NoteStatus::Cold => mult *= 0.85,
                    NoteStatus::Active => {}
                }
                if note.temporal_state == Some(TemporalState::Expired)
                    && route != QueryRoute::Temporal
                {
                    mult *= 0.55;
                    reasons
                        .entry(id.clone())
                        .or_default()
                        .insert("temporal_expired".to_owned());
                }
                let match_reasons: Vec<String> = reasons
                    .remove(&id)
                    .map(|s| s.into_iter().collect())
                    .unwrap_or_default();
                Some(BrainSearchHit {
                    note: note_to_summary(note),
                    score: base_score * mult,
                    raw_confidence,
                    confidence_features: feats,
                    match_reasons,
                    outdated_links: Vec::new(),
                })
            })
            .collect();

        all_hits.sort_by(|a, b| b.score.total_cmp(&a.score));
        let top_raw_confidence = all_hits
            .iter()
            .take(3)
            .map(|h| h.raw_confidence)
            .fold(0.0_f32, f32::max);
        let mut hits: Vec<BrainSearchHit> = all_hits
            .into_iter()
            .filter(|h| min_conf <= 0.0 || h.raw_confidence >= min_conf)
            .collect();
        hits.truncate(limit);
        self.flag_outdated(&mut hits, &by_id)?;
        let abstained = hits.is_empty();
        Ok(BrainSearchResponse {
            hits,
            abstained,
            top_raw_confidence,
            min_confidence_used: min_conf,
            query_route: route.as_str().to_owned(),
        })
    }

    /// Marks hits that link to or cite a note which has since been replaced.
    fn flag_outdated(
        &self,
        hits: &mut [BrainSearchHit],
        by_id: &HashMap<String, Arc<BrainNote>>,
    ) -> Result<()> {
        if hits.is_empty() {
            return Ok(());
        }
        let replaced = self.list_shared(None, Some(NoteStatus::Superseded), 10_000)?;
        if replaced.is_empty() {
            return Ok(());
        }
        let active = self.list_shared(None, Some(NoteStatus::Active), 10_000)?;
        let replacements = Replacements::new(
            replaced
                .iter()
                .chain(&active)
                .map(std::convert::AsRef::as_ref),
        );
        for hit in hits {
            if let Some(note) = by_id.get(&hit.note.id) {
                hit.outdated_links = replacements.affecting(note);
            }
        }
        Ok(())
    }

    /// Records implicit agent lookup feedback when a user/agent opens a lower-ranked search hit
    /// (used to self-improve the local `VMA` neural adapter during periodic Dreaming).
    ///
    /// # Errors
    ///
    /// Returns [`VigillError`] on SQLite or serialization failure.
    pub fn record_lookup_feedback(
        &self,
        query: &str,
        opened_note_id: &str,
        skipped_note_ids: &[String],
    ) -> Result<()> {
        if query.trim().is_empty()
            || opened_note_id.trim().is_empty()
            || skipped_note_ids.is_empty()
        {
            return Ok(());
        }
        let skipped_json = serde_json::to_string(skipped_note_ids)?;
        self.db.execute(
            "INSERT INTO lookup_feedback (query, opened_note_id, skipped_note_ids_json, created_at)
             VALUES (?1, ?2, ?3, ?4)",
            params![
                query.trim(),
                opened_note_id.trim(),
                skipped_json,
                Utc::now().to_rfc3339()
            ],
        )?;
        Ok(())
    }

    /// Loads queued implicit lookup feedback triplets `(query, opened_text, skipped_texts)`.
    ///
    /// # Errors
    ///
    /// Returns [`VigillError`] on SQLite failure.
    pub fn pending_lookup_feedback(
        &self,
        limit: usize,
    ) -> Result<Vec<(String, String, Vec<String>)>> {
        let mut stmt = self.db.prepare(
            "SELECT query, opened_note_id, skipped_note_ids_json FROM lookup_feedback ORDER BY id DESC LIMIT ?1",
        )?;
        let rows: Vec<(String, String, String)> = stmt
            .query_map(params![limit as i64], |r| {
                Ok((r.get(0)?, r.get(1)?, r.get(2)?))
            })?
            .collect::<std::result::Result<Vec<_>, _>>()?;
        let mut out = Vec::new();
        for (q, oid, sjson) in rows {
            let Ok(pos_note) = self.read_note_by_ref(&oid) else {
                continue;
            };
            let skipped_ids: Vec<String> = serde_json::from_str(&sjson).unwrap_or_default();
            let mut neg_texts = Vec::new();
            for sid in skipped_ids.into_iter().take(4) {
                if let Ok(nn) = self.read_note_by_ref(&sid) {
                    neg_texts.push(format!("{}\n{}", nn.title, nn.body));
                }
            }
            if !neg_texts.is_empty() {
                out.push((
                    q,
                    format!("{}\n{}", pos_note.title, pos_note.body),
                    neg_texts,
                ));
            }
        }
        Ok(out)
    }

    /// Clears consumed implicit lookup feedback rows after an adapter update.
    ///
    /// # Errors
    ///
    /// Returns [`VigillError`] on SQLite failure.
    pub fn clear_lookup_feedback(&self) -> Result<()> {
        self.db.execute("DELETE FROM lookup_feedback", [])?;
        Ok(())
    }

    /// Proactively checks active `pinned` rules, `decisions/`, and `dead-ends/` matching
    /// touched code symbols or file paths (zero LLM, `< 10 ms`).
    ///
    /// # Errors
    ///
    /// Returns [`VigillError`] on SQLite or query failure.
    pub fn check_active_context(
        &mut self,
        symbols: &[String],
        files: &[String],
    ) -> Result<Vec<BrainSearchHit>> {
        let mut terms: Vec<String> = Vec::new();
        for s in symbols.iter().chain(files.iter()) {
            let t = s.trim();
            if !t.is_empty() {
                terms.push(t.to_owned());
            }
        }
        if terms.is_empty() {
            return Ok(Vec::new());
        }
        let query = terms.join(" ");
        let mut hits = self.find(&FindQuery {
            query,
            min_confidence: Some(0.0),
            limit: 12,
            ..Default::default()
        })?;
        hits.retain(|h| {
            h.note.pinned
                || matches!(
                    h.note.kind,
                    BrainKind::Decision | BrainKind::DeadEnd | BrainKind::Preference
                )
        });
        hits.truncate(6);
        Ok(hits)
    }

    /// Runs passive JIT maintenance: cools idle raw captures (inbox, episodes, hunches, expired
    /// facts, auto-recorded failures) to `archive/` (`status: cold`) and refreshes `_index.yaml`.
    /// Decisions, facts, preferences and procedures are never archived for being unread. Never evicts notes based on local Git branches or AST files.
    ///
    /// # Errors
    ///
    /// Returns [`VigillError`] on filesystem or SQLite failure.
    pub fn jit_maintain(&mut self, now: DateTime<Utc>) -> Result<JitMaintainReport> {
        let active = self.list_notes_filtered(None, Some(NoteStatus::Active), 1000)?;
        let mut report = JitMaintainReport::default();

        for mut note in active {
            if let Some(vu) = note.valid_until
                && now > vu
                && !matches!(
                    note.temporal_state,
                    Some(
                        TemporalState::Expired
                            | TemporalState::Superseded
                            | TemporalState::Historical
                    )
                )
            {
                note.temporal_state = Some(TemporalState::Expired);
                note.updated_at = now;
                self.write_and_index_note(&mut note)?;
                report.temporal_expired += 1;
            }

            let idle_days = (now - note.last_accessed_at).num_days();
            let should_cool = match note.kind {
                _ if note.pinned => false,
                BrainKind::Inbox => idle_days >= INBOX_COLD_IDLE_DAYS,
                BrainKind::Episodic => {
                    let processed = note.labels.iter().any(|l| l == "dream-processed");
                    let limit = if processed {
                        EPISODIC_PROCESSED_COLD_IDLE_DAYS
                    } else {
                        EPISODIC_COLD_IDLE_DAYS
                    };
                    idle_days >= limit
                }
                BrainKind::Latent => idle_days >= LATENT_COLD_IDLE_DAYS && note.access_count <= 1,
                BrainKind::Temporal if note.temporal_state == Some(TemporalState::Expired) => note
                    .valid_until
                    .is_some_and(|vu| (now - vu).num_days() >= TEMPORAL_EXPIRED_GRACE_DAYS),
                // A failure nobody wrote down on purpose is an event, not knowledge.
                BrainKind::DeadEnd if note.labels.iter().any(|l| l == AUTO_CAPTURE_LABEL) => {
                    idle_days >= COLD_IDLE_DAYS && note.access_count <= 1
                }
                // Knowledge stays until something replaces it. Not having been opened says
                // nothing about whether it is still true or will be needed.
                _ => false,
            };
            if should_cool {
                note.status = NoteStatus::Cold;
                note.updated_at = now;
                self.write_and_index_note(&mut note)?;
                report.cooled_to_archive += 1;
                if note.kind == BrainKind::Inbox {
                    report.inbox_cooled += 1;
                }
            }
        }

        self.refresh_index_yaml()?;
        self.refresh_hints_yaml()?;
        report.index_refreshed = true;
        Ok(report)
    }

    /// Moves a note to `archive/` with `status: cold` (or `superseded` when `reason == "superseded"`).
    ///
    /// # Errors
    ///
    /// Returns [`VigillError`] if the note does not exist or filesystem writes fail.
    pub fn archive_note(&mut self, id_or_path: &str, reason: &str) -> Result<BrainNote> {
        let mut note = self.read_note_by_ref(id_or_path)?;
        note.status = if reason.eq_ignore_ascii_case("superseded") {
            NoteStatus::Superseded
        } else {
            NoteStatus::Cold
        };
        note.updated_at = Utc::now();
        self.write_and_index_note(&mut note)?;
        self.refresh_index_yaml()?;
        self.refresh_hints_yaml()?;
        let _ = append_audit_event(
            &self.store_dir.join(AUDIT_LOG_FILE),
            "note_archived",
            &format!("{} ({reason})", note.id),
        );
        Ok(note)
    }

    /// Toggles `pinned` on a note (restoring it to its active folder when pinned if currently cold).
    ///
    /// # Errors
    ///
    /// Returns [`VigillError`] if the note is missing or I/O fails.
    pub fn set_pinned(&mut self, id_or_path: &str, pinned: bool) -> Result<BrainNote> {
        let mut note = self.read_note_by_ref(id_or_path)?;
        note.pinned = pinned;
        if pinned && note.status != NoteStatus::Active {
            note.status = NoteStatus::Active;
        }
        note.updated_at = Utc::now();
        self.write_and_index_note(&mut note)?;
        self.refresh_index_yaml()?;
        self.refresh_hints_yaml()?;
        Ok(note)
    }

    /// Evolves an existing non-pinned note in place with dated evidence, hint updates,
    /// scoped link additions, temporal state transitions, or kind graduation (e.g. `latent -> synaptic`).
    ///
    /// # Errors
    ///
    /// Returns [`VigillError::Validation`] if the note is pinned or missing, or on I/O failure.
    pub fn evolve_note(&mut self, id_or_path: &str, evo: EvolveNoteInput) -> Result<BrainNote> {
        let mut note = self.read_note_by_ref(id_or_path)?;
        if note.pinned {
            return Err(VigillError::Validation {
                field: "pinned",
                reason: format!("cannot auto-evolve pinned note `{}`", note.id),
            });
        }
        let now = Utc::now();
        let old_path = note.source.file.clone();
        if let Some(new_kind) = evo.new_kind
            && new_kind != note.kind
        {
            note.kind = new_kind;
            // Graduating to another kind is the one change that moves an active note's file.
            note.source.file = Some(note.home_path());
        }
        let append_scrubbed =
            SecretScrubber::scrub_with_policy(evo.append_body.trim(), &self.dlp_policy);
        if append_scrubbed.redactions > 0 {
            self.bump_counter("secrets_scrubbed", append_scrubbed.redactions as u64)?;
        }
        if !append_scrubbed.sanitized.is_empty() {
            let date = now.format("%Y-%m-%d");
            if !note.body.trim().is_empty() {
                note.body.push_str("\n\n");
            }
            note.body.push_str(&format!(
                "## Evolution ({date})\n\n{}",
                append_scrubbed.sanitized
            ));
        }
        if let Some(conf) = evo.confidence {
            note.confidence = conf.clamp(0.0, 1.0);
        }
        note.open_to_general = merge_hint_list(
            &note.open_to_general,
            &normalize_hint_list(&evo.add_open_to_general, MAX_OPEN_TO_HINTS),
            MAX_OPEN_TO_HINTS,
        );
        note.open_to_specialized = merge_hint_list(
            &note.open_to_specialized,
            &normalize_hint_list(&evo.add_open_to_specialized, MAX_OPEN_TO_HINTS),
            MAX_OPEN_TO_HINTS,
        );
        for raw in &evo.add_links_general {
            if let Ok(resolved) = self.resolve_note_rel_path(raw)
                && resolved != note.rel_path()
            {
                insert_scoped_link(&mut note, resolved, LinkScope::General);
            }
        }
        for raw in &evo.add_links_specialized {
            if let Ok(resolved) = self.resolve_note_rel_path(raw)
                && resolved != note.rel_path()
            {
                insert_scoped_link(&mut note, resolved, LinkScope::Specialized);
            }
        }
        for ev in normalize_id_list(&evo.evidence, 16) {
            push_unique_capped(&mut note.evidence, ev, 16);
        }
        if let Some(ts) = evo.temporal_state {
            note.temporal_state = Some(ts);
        }
        if let Some(vu) = evo.valid_until {
            note.valid_until = Some(vu);
        }
        note.updated_at = now;
        note.last_accessed_at = now;
        let target = note.rel_path();
        note.source.file = old_path;
        self.persist_note(&mut note, target, None, None, None)?;
        self.refresh_index_yaml()?;
        self.refresh_hints_yaml()?;
        Ok(note)
    }

    /// Records `episode_id` as evidence on the active note saved under `title` in that session.
    /// Returns whether a note was found and changed.
    ///
    /// # Errors
    ///
    /// Returns [`VigillError`] if the note cannot be read or written.
    pub fn cite_session(&mut self, title: &str, episode_id: &str) -> Result<bool> {
        let title = SecretScrubber::scrub_with_policy(title.trim(), &self.dlp_policy).sanitized;
        let matches: Vec<String> = self
            .db
            .prepare(
                "SELECT rel_path FROM notes WHERE title = ?1 AND status = 'active'
                 AND kind NOT IN ('episodic', 'inbox') LIMIT 2",
            )?
            .query_map(params![title], |r| r.get(0))?
            .collect::<std::result::Result<_, _>>()?;
        // Two notes with one title: the session could belong to either, so claim neither.
        let [rel] = matches.as_slice() else {
            return Ok(false);
        };
        let mut note = self.load_note(rel)?;
        if !push_unique_capped(&mut note.evidence, episode_id.to_owned(), 16) {
            return Ok(false);
        }
        self.write_and_index_note(&mut note)?;
        Ok(true)
    }

    /// Adds a content label to an existing note without modifying its body or timestamps drastically.
    ///
    /// # Errors
    ///
    /// Returns [`VigillError`] if the note cannot be found or saved.
    pub fn add_label(&mut self, id_or_path: &str, raw_label: &str) -> Result<bool> {
        let mut note = self.read_note_by_ref(id_or_path)?;
        let norm = normalize_label(raw_label);
        if norm.is_empty() || note.labels.contains(&norm) {
            return Ok(false);
        }
        if note.labels.len() >= MAX_NOTE_LABELS {
            note.labels.pop();
        }
        note.labels.push(norm);
        self.write_and_index_note(&mut note)?;
        Ok(true)
    }

    /// Lists notes ordered newest-first with optional kind and status filters.
    ///
    /// # Errors
    ///
    /// Returns [`VigillError`] on SQLite or parse error.
    pub fn list_notes_filtered(
        &self,
        kind: Option<BrainKind>,
        status: Option<NoteStatus>,
        limit: usize,
    ) -> Result<Vec<BrainNote>> {
        let notes = self.list_shared(kind, status, limit)?;
        Ok(notes.into_iter().map(Arc::unwrap_or_clone).collect())
    }

    /// [`Self::list_notes_filtered`] without copying notes that are already in memory.
    fn list_shared(
        &self,
        kind: Option<BrainKind>,
        status: Option<NoteStatus>,
        limit: usize,
    ) -> Result<Vec<Arc<BrainNote>>> {
        let mut sql = String::from(
            "SELECT rel_path, id, last_accessed_at, access_count FROM notes WHERE 1=1",
        );
        let mut binds: Vec<String> = Vec::new();
        if let Some(k) = kind {
            sql.push_str(&format!(" AND kind = ?{}", binds.len() + 1));
            binds.push(k.as_str().to_owned());
        }
        if let Some(s) = status {
            sql.push_str(&format!(" AND status = ?{}", binds.len() + 1));
            binds.push(s.as_str().to_owned());
        }
        sql.push_str(&format!(
            " ORDER BY updated_at DESC LIMIT ?{}",
            binds.len() + 1
        ));

        let mut stmt = self.db.prepare(&sql)?;
        let params_refs: Vec<rusqlite::types::Value> = binds
            .into_iter()
            .map(rusqlite::types::Value::Text)
            .chain(std::iter::once(rusqlite::types::Value::Integer(
                i64::try_from(limit.max(1)).unwrap_or(1000),
            )))
            .collect();
        let mut out = Vec::new();
        let mut rows = stmt.query(rusqlite::params_from_iter(params_refs))?;
        while let Some(row) = rows.next()? {
            let Ok(mut note) = self.read_cached(&row.get::<_, String>(0)?) else {
                continue;
            };
            let id: String = row.get(1)?;
            let at = parse_note_date(&row.get::<_, String>(2)?);
            let count: u64 = row.get(3)?;
            if note.id != id
                || count > note.access_count
                || at.is_some_and(|at| at > note.last_accessed_at)
            {
                let own = Arc::make_mut(&mut note);
                own.id = id;
                own.merge_access(at, count);
            }
            out.push(note);
        }
        Ok(out)
    }

    /// Reads a single note by relative path, exact `id`, or unique ID prefix.
    ///
    /// # Errors
    ///
    /// Returns [`VigillError::Validation`] if no note matches or prefix is ambiguous.
    pub fn read_note_by_ref(&self, id_or_path: &str) -> Result<BrainNote> {
        let rel = self.resolve_note_rel_path(id_or_path)?;
        self.load_note(&rel)
    }

    /// Reads one file, reusing the last parse while the file is unchanged on disk.
    fn read_cached(&self, rel: &str) -> Result<Arc<BrainNote>> {
        let meta = fs::metadata(self.brain_dir.join(rel))?;
        let modified = meta.modified()?;
        if let Some(hit) = self.note_cache.borrow().get(rel)
            && hit.modified == modified
            && hit.len == meta.len()
        {
            return Ok(Arc::clone(&hit.note));
        }
        let note = Arc::new(read_note_file(&self.brain_dir, rel)?);
        let mut cache = self.note_cache.borrow_mut();
        if modified.elapsed().is_ok_and(|age| age > CACHE_SETTLE) {
            cache.insert(
                rel.to_owned(),
                CachedNote {
                    modified,
                    len: meta.len(),
                    note: Arc::clone(&note),
                },
            );
        } else {
            cache.remove(rel);
        }
        Ok(note)
    }

    /// Vectors and entities of every note, re-read only after the index has changed.
    fn indexed_notes(&self) -> Result<Arc<Vec<IndexedNote>>> {
        let model_id = self.embedder.model_id();
        let data_version: i64 = self.db.query_row("PRAGMA data_version", [], |r| r.get(0))?;
        if let Some(cache) = self.search_cache.borrow().as_ref()
            && cache.data_version == data_version
            && cache.model_id == model_id
        {
            return Ok(Arc::clone(&cache.rows));
        }
        let dim = self.embedder.dim();
        let mut stmt = self.db.prepare(
            "SELECT n.id, v.vector, v.graph_vector, n.entities_json FROM notes n
             LEFT JOIN note_vectors v ON v.id = n.id AND v.model_id = ?1",
        )?;
        let rows = stmt
            .query_map(params![model_id], |r| {
                let decode = |col| -> rusqlite::Result<Option<Vec<f32>>> {
                    let bytes: Option<Vec<u8>> = r.get(col)?;
                    Ok(bytes.and_then(|b| decode_vec(&b, dim)))
                };
                Ok(IndexedNote {
                    id: r.get(0)?,
                    vector: decode(1)?,
                    graph_vector: decode(2)?,
                    entities: serde_json::from_str(&r.get::<_, String>(3)?).unwrap_or_default(),
                })
            })?
            .collect::<std::result::Result<Vec<_>, _>>()?;
        let rows = Arc::new(rows);
        *self.search_cache.borrow_mut() = Some(SearchCache {
            data_version,
            model_id: model_id.to_owned(),
            rows: Arc::clone(&rows),
        });
        Ok(rows)
    }

    /// Records usage without ever holding up or failing the read it belongs to.
    fn record_usage(&self, write: impl FnOnce(&Self) -> Result<()>) {
        let _ = self.db.busy_timeout(USAGE_WRITE_WAIT);
        let _ = write(self);
        let _ = self.db.busy_timeout(WRITE_WAIT);
    }

    /// Reads one file, using the ID and open count the index holds for it.
    fn load_note(&self, rel: &str) -> Result<BrainNote> {
        let mut note = Arc::unwrap_or_clone(self.read_cached(rel)?);
        let indexed = self
            .db
            .prepare_cached(
                "SELECT id, last_accessed_at, access_count FROM notes WHERE rel_path = ?1",
            )?
            .query_row(params![rel], |r| {
                Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?, r.get(2)?))
            })
            .optional()?;
        if let Some((id, at, count)) = indexed {
            note.id = id;
            note.merge_access(parse_note_date(&at), count);
        }
        Ok(note)
    }

    /// Counts one read of a note in the index only; the note's file is left alone.
    fn record_access(&self, note: &mut BrainNote, now: DateTime<Utc>) -> Result<()> {
        note.last_accessed_at = now;
        note.access_count = note.access_count.saturating_add(1);
        self.db.execute(
            "UPDATE notes SET last_accessed_at = ?2, access_count = ?3 WHERE id = ?1",
            params![
                note.id,
                now.to_rfc3339(),
                i64::try_from(note.access_count).unwrap_or(i64::MAX)
            ],
        )?;
        Ok(())
    }

    /// Returns chronological summaries across active and archived notes.
    ///
    /// # Errors
    ///
    /// Returns [`VigillError`] on SQLite or filesystem failure.
    pub fn timeline(&self, days: Option<i64>, limit: usize) -> Result<Vec<BrainNoteSummary>> {
        let cutoff = days.map(|d| Utc::now() - Duration::days(d.max(1)));
        let notes = self.list_notes_filtered(None, None, 500)?;
        let mut out: Vec<BrainNoteSummary> = notes
            .into_iter()
            .filter(|n| cutoff.is_none_or(|c| n.updated_at >= c))
            .map(|n| note_to_summary(&n))
            .collect();
        out.sort_by_key(|a| std::cmp::Reverse(a.updated_at));
        out.truncate(limit.clamp(1, 200));
        Ok(out)
    }

    /// Count of unprocessed active notes inside `inbox/`.
    #[must_use]
    pub fn inbox_count(&self) -> usize {
        self.db
            .query_row(
                "SELECT COUNT(*) FROM notes WHERE kind = 'inbox' AND status = 'active'",
                [],
                |r| r.get::<_, i64>(0),
            )
            .ok()
            .and_then(|n| usize::try_from(n).ok())
            .unwrap_or(0)
    }

    /// Collects zero-plaintext aggregate counters for telemetry and UI dashboards.
    #[must_use]
    pub fn telemetry_counts(&self) -> BrainTelemetryCounts {
        let mut counts = BrainTelemetryCounts::default();
        for kind in BrainKind::ALL {
            counts.folder_counts.insert(kind.folder().to_owned(), 0);
        }
        if let Ok(mut stmt) = self.db.prepare(
            "SELECT kind, status, pinned, COUNT(*) FROM notes GROUP BY kind, status, pinned",
        ) && let Ok(rows) = stmt.query_map([], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, i64>(2)?,
                r.get::<_, i64>(3)?,
            ))
        }) {
            for (kind_s, status_s, pinned_i, cnt_i) in rows.flatten() {
                let cnt = u64::try_from(cnt_i.max(0)).unwrap_or(0);
                if status_s == "active" {
                    if let Ok(k) = BrainKind::from_str(&kind_s) {
                        *counts
                            .folder_counts
                            .entry(k.folder().to_owned())
                            .or_insert(0) += cnt;
                        if k == BrainKind::Inbox {
                            counts.inbox_notes += cnt;
                        } else {
                            counts.active_notes += cnt;
                        }
                        if k == BrainKind::DeadEnd {
                            counts.dead_ends_count += cnt;
                        }
                    }
                    if pinned_i != 0 {
                        counts.pinned_count += cnt;
                    }
                } else {
                    counts.archive_notes += cnt;
                }
            }
        }
        counts.secrets_scrubbed = self.get_counter("secrets_scrubbed");
        counts.recalls_total = self.get_counter("recalls_total");
        counts
    }

    /// Saves strictly machine-local ephemeral WIP scratchpad (`<store_dir>/local_wip.md`).
    /// Never stored inside `brain/` and never synced to Vigill Cloud.
    ///
    /// # Errors
    ///
    /// Returns [`VigillError`] on filesystem error.
    pub fn save_local_wip(&self, markdown: &str) -> Result<PathBuf> {
        let scrubbed = SecretScrubber::scrub_with_policy(markdown.trim(), &self.dlp_policy);
        let path = self.store_dir.join(LOCAL_WIP_FILE);
        atomic_write_text(&path, &format!("{}\n", scrubbed.sanitized))?;
        Ok(path)
    }

    /// Loads `<store_dir>/local_wip.md` if present.
    ///
    /// # Errors
    ///
    /// Returns [`VigillError::Io`] on read failure.
    pub fn load_local_wip(&self) -> Result<Option<String>> {
        let path = self.store_dir.join(LOCAL_WIP_FILE);
        if !path.exists() {
            return Ok(None);
        }
        let raw = fs::read_to_string(path)?;
        let trimmed = raw.trim();
        if trimmed.is_empty() {
            Ok(None)
        } else {
            Ok(Some(trimmed.to_owned()))
        }
    }

    /// Returns the persistent transcript byte cursor for `path`.
    ///
    /// # Errors
    ///
    /// Returns [`VigillError`] on SQLite failure.
    pub fn tap_cursor(&self, path: &Path) -> Result<u64> {
        let key = path.to_string_lossy();
        let val: Option<i64> = self
            .db
            .query_row(
                "SELECT offset FROM tap_cursors WHERE path = ?1",
                params![key.as_ref()],
                |r| r.get(0),
            )
            .optional()?;
        Ok(val.and_then(|v| u64::try_from(v).ok()).unwrap_or(0))
    }

    /// Persists the transcript byte cursor for `path`.
    ///
    /// # Errors
    ///
    /// Returns [`VigillError`] on SQLite failure.
    pub fn set_tap_cursor(&self, path: &Path, offset: u64) -> Result<()> {
        let key = path.to_string_lossy();
        let off = i64::try_from(offset).unwrap_or(i64::MAX);
        self.db.execute(
            "INSERT INTO tap_cursors (path, offset) VALUES (?1, ?2)
             ON CONFLICT(path) DO UPDATE SET offset = excluded.offset",
            params![key.as_ref(), off],
        )?;
        Ok(())
    }

    /// Reads an arbitrary string value from the disposable local KV table.
    ///
    /// # Errors
    ///
    /// Returns [`VigillError`] on SQLite failure.
    pub fn kv_get(&self, key: &str) -> Result<Option<String>> {
        let val = self
            .db
            .query_row("SELECT value FROM kv WHERE key = ?1", params![key], |r| {
                r.get(0)
            })
            .optional()?;
        Ok(val)
    }

    /// Writes an arbitrary string value to the disposable local KV table.
    ///
    /// # Errors
    ///
    /// Returns [`VigillError`] on SQLite failure.
    pub fn kv_set(&self, key: &str, value: &str) -> Result<()> {
        self.db.execute(
            "INSERT INTO kv (key, value) VALUES (?1, ?2)
             ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            params![key, value],
        )?;
        Ok(())
    }

    /// Returns all `.md` note files currently inside `brain/` for encrypted sync.
    ///
    /// # Errors
    ///
    /// Returns [`VigillError`] on filesystem error.
    pub fn all_note_files(&self) -> Result<Vec<BrainFileRecord>> {
        let mut notes = Vec::new();
        let mut texts = HashMap::new();
        for path in collect_markdown_files(&self.brain_dir) {
            let rel = self.rel_of(&path);
            if let Ok(raw) = fs::read_to_string(&path)
                && let Ok(note) = parse_note_file(&self.brain_dir, &rel, &raw)
            {
                texts.insert(rel, raw);
                notes.push(note);
            }
        }
        assign_unique_ids(&mut notes);
        let mut records: Vec<BrainFileRecord> = notes
            .into_iter()
            .filter_map(|note| {
                let rel_path = note.source.file?;
                let markdown = texts.remove(&rel_path)?;
                Some(BrainFileRecord {
                    note_id: note.id,
                    content_hash: blake3::hash(markdown.as_bytes()).to_hex().to_string(),
                    rel_path,
                    markdown,
                    updated_at: note.updated_at,
                    deleted: false,
                })
            })
            .collect();
        records.sort_by(|a, b| a.note_id.cmp(&b.note_id));
        Ok(records)
    }

    /// Applies an incoming decrypted synced file using deterministic LWW on `(updated_at, content_hash)`.
    /// Moves the file if its relative folder changed (e.g. active -> `archive/`) and updates SQLite + `_index.yaml`.
    ///
    /// # Errors
    ///
    /// Returns [`VigillError`] on invalid paths, filesystem, or SQLite failure.
    pub fn apply_synced_file(&mut self, incoming: &BrainFileRecord) -> Result<SyncApplyOutcome> {
        let safe_rel = validate_sync_rel_path(&incoming.rel_path)?;
        if !is_safe_note_id(&incoming.note_id) {
            return Err(VigillError::Validation {
                field: "note_id",
                reason: format!("invalid synced note id `{}`", incoming.note_id),
            });
        }
        let mut note_id = incoming.note_id.clone();
        let mut existing_rel = self.indexed_path(&note_id)?;
        if existing_rel.is_none() && !incoming.deleted {
            // Older versions named a synced note after its file even when the note has its own ID.
            let own_id = parse_note_file(&self.brain_dir, &safe_rel, &incoming.markdown)?.id;
            if let Some(rel) = self.indexed_path(&own_id)?
                && rel == safe_rel
            {
                note_id = own_id;
                existing_rel = Some(rel);
            }
        }

        if let Some(ref cur_rel) = existing_rel {
            let cur_path = self.brain_dir.join(cur_rel);
            if let Ok(cur_raw) = fs::read_to_string(&cur_path) {
                let cur_hash = blake3::hash(cur_raw.as_bytes()).to_hex().to_string();
                if cur_hash == incoming.content_hash && !incoming.deleted {
                    return Ok(SyncApplyOutcome::SkippedStaleOrSame);
                }
                if let Ok(cur_note) = parse_note_file(&self.brain_dir, cur_rel, &cur_raw)
                    && (cur_note.updated_at > incoming.updated_at
                        || (cur_note.updated_at == incoming.updated_at
                            && cur_hash > incoming.content_hash))
                {
                    return Ok(SyncApplyOutcome::SkippedStaleOrSame);
                }
            }
        }

        if incoming.deleted {
            if let Some(ref cur_rel) = existing_rel {
                let p = self.brain_dir.join(cur_rel);
                if p.exists() {
                    let _ = fs::remove_file(p);
                }
                let tx = self
                    .db
                    .transaction_with_behavior(TransactionBehavior::Immediate)?;
                delete_note_tx(&tx, &incoming.note_id)?;
                tx.commit()?;
                self.search_cache.take();
                self.refresh_index_yaml()?;
                return Ok(SyncApplyOutcome::Applied);
            }
            return Ok(SyncApplyOutcome::SkippedStaleOrSame);
        }

        let target = self.free_path(&safe_rel, &note_id, existing_rel.as_deref());
        let mut note = parse_note_file(&self.brain_dir, &target, &incoming.markdown)?;
        let mut markdown = incoming.markdown.clone();
        if note.id != note_id {
            note.id = note_id;
            if target != safe_rel {
                // The ID came from the original file name, so it has to be written down now.
                markdown = serialize_brain_note(&note);
            }
        }
        let safe_rel = target;
        atomic_write_text(&self.brain_dir.join(&safe_rel), &markdown)?;
        if let Some(ref cur_rel) = existing_rel
            && cur_rel != &safe_rel
        {
            let old_path = self.brain_dir.join(cur_rel);
            if old_path.exists() {
                let _ = fs::remove_file(old_path);
            }
        }
        let tx = self
            .db
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        upsert_note_tx(&tx, &note, &safe_rel, &self.embedder, None, None, None)?;
        tx.commit()?;
        self.search_cache.take();
        self.refresh_index_yaml()?;
        Ok(SyncApplyOutcome::Applied)
    }

    fn indexed_path(&self, id: &str) -> Result<Option<String>> {
        Ok(self
            .db
            .query_row("SELECT rel_path FROM notes WHERE id = ?1", [id], |r| {
                r.get(0)
            })
            .optional()?)
    }

    /// Returns `wanted`, or a variation of it when that file already holds a different note.
    fn free_path(&self, wanted: &str, id: &str, current: Option<&str>) -> String {
        let usable = |rel: &str| {
            current == Some(rel)
                || !self.brain_dir.join(rel).exists()
                || (current.is_none() && self.load_note(rel).is_ok_and(|n| n.id == id))
        };
        if usable(wanted) {
            return wanted.to_owned();
        }
        let stem = wanted.trim_end_matches(".md");
        let first = format!("{}.md", suffixed(stem, id, 6));
        if usable(&first) {
            return first;
        }
        (2_u32..)
            .map(|n| format!("{}-{n}.md", suffixed(stem, id, 6)))
            .find(|rel| usable(rel))
            .unwrap_or(first)
    }

    /// Adds a bidirectional link between two existing notes with specialized scope.
    ///
    /// # Errors
    ///
    /// Returns [`VigillError`] if either note is missing or I/O fails.
    pub fn link_notes(&mut self, a_ref: &str, b_ref: &str) -> Result<bool> {
        self.link_notes_scoped(a_ref, b_ref, LinkScope::Specialized)
    }

    /// Adds a bidirectional link between two existing notes tagged with `general` or `specialized` scope.
    ///
    /// # Errors
    ///
    /// Returns [`VigillError`] if either note is missing or I/O fails.
    pub fn link_notes_scoped(
        &mut self,
        a_ref: &str,
        b_ref: &str,
        scope: LinkScope,
    ) -> Result<bool> {
        let mut a = self.read_note_by_ref(a_ref)?;
        let mut b = self.read_note_by_ref(b_ref)?;
        if a.id == b.id {
            return Ok(false);
        }
        let a_rel = a.rel_path();
        let b_rel = b.rel_path();
        let mut changed = false;
        if insert_scoped_link(&mut a, b_rel, scope) {
            a.updated_at = Utc::now();
            self.write_and_index_note(&mut a)?;
            changed = true;
        }
        if insert_scoped_link(&mut b, a_rel, scope) {
            b.updated_at = Utc::now();
            self.write_and_index_note(&mut b)?;
            changed = true;
        }
        Ok(changed)
    }

    /// Regenerates `<store_dir>/brain/_hints.yaml` mapping normalized published hints
    /// (`general` and `specialized`) directly to active note IDs.
    ///
    /// # Errors
    ///
    /// Returns [`VigillError`] on SQLite or filesystem failure.
    pub fn refresh_hints_yaml(&self) -> Result<()> {
        let yaml = self.render_hints_yaml()?;
        atomic_write_text(&self.brain_dir.join(HINTS_YAML_FILE), &yaml)
    }

    fn render_hints_yaml(&self) -> Result<String> {
        let mut out = String::new();
        out.push_str("# Vigill Hot Hint Index (auto-generated)\n");
        out.push_str(&format!(
            "updated_at: {}\n",
            yaml_quote(&Utc::now().to_rfc3339())
        ));
        for scope in ["general", "specialized"] {
            let mut stmt = self.db.prepare(
                "SELECT hint_norm, note_id FROM brain_hints
                 WHERE scope = ?1
                 ORDER BY updated_at DESC, hint_norm ASC
                 LIMIT 240",
            )?;
            let mut grouped: BTreeMap<String, Vec<String>> = BTreeMap::new();
            let rows = stmt.query_map(params![scope], |r| {
                Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?))
            })?;
            for row in rows.flatten() {
                let entry = grouped.entry(row.0).or_default();
                if entry.len() < 6 && !entry.contains(&row.1) {
                    entry.push(row.1);
                }
            }
            out.push_str(&format!("{scope}:\n"));
            for (hint, ids) in grouped {
                let line = format!(
                    "  {}: [{}]\n",
                    yaml_quote(&hint),
                    ids.iter()
                        .map(|i| yaml_quote(i))
                        .collect::<Vec<_>>()
                        .join(", ")
                );
                if out.len() + line.len() > MAX_HINTS_YAML_BYTES {
                    break;
                }
                out.push_str(&line);
            }
        }
        Ok(out)
    }

    /// Resolves the narrowed Hot Hint neighborhood for `seed` across general hints,
    /// cross-project semantic similarity, specialized hints/entities, latent hypotheses,
    /// expired temporal notes, and 1-hop pointer targets.
    ///
    /// # Errors
    ///
    /// Returns [`VigillError`] on SQLite or filesystem read error.
    pub fn resolve_hint_neighborhood(
        &self,
        seed: &BrainNote,
        max_nodes: usize,
    ) -> Result<HintNeighborhood> {
        let cap = max_nodes.clamp(4, 32);
        let mut out = HintNeighborhood::default();
        let mut seen_ids: HashSet<String> = HashSet::new();
        seen_ids.insert(seed.id.clone());

        let seed_gen_terms = collect_seed_hint_terms(&seed.open_to_general, &seed.labels, &[]);
        let seed_entities = extract_entities(&seed.title, &seed.body, &seed.labels);
        let seed_proj = seed
            .origin
            .as_ref()
            .and_then(|o| o.project_hint.as_deref())
            .filter(|s| !s.is_empty());
        let mut spec_extra = seed_entities.clone();
        if let Some(p) = seed_proj {
            spec_extra.push(p.to_owned());
        }
        let seed_spec_terms = collect_seed_hint_terms(&seed.open_to_specialized, &[], &spec_extra);

        let query_hints = |scope: &str, terms: &[String]| -> Vec<HintIndexEntry> {
            let mut entries = Vec::new();
            let Ok(mut stmt) = self.db.prepare(
                "SELECT hint_norm, note_id, note_kind, title, confidence
                 FROM brain_hints WHERE scope = ?1 ORDER BY updated_at DESC LIMIT 400",
            ) else {
                return entries;
            };
            let Ok(rows) = stmt.query_map(params![scope], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, String>(2)?,
                    r.get::<_, String>(3)?,
                    r.get::<_, f64>(4)?,
                ))
            }) else {
                return entries;
            };
            let parsed_scope = if scope == "general" {
                LinkScope::General
            } else {
                LinkScope::Specialized
            };
            for row in rows.flatten() {
                if row.1 == seed.id {
                    continue;
                }
                let hint_norm = row.0;
                let matched = terms.iter().any(|t| {
                    hint_norm == *t
                        || (t.len() >= 4 && hint_norm.contains(t.as_str()))
                        || (hint_norm.len() >= 4 && t.contains(hint_norm.as_str()))
                });
                if matched {
                    entries.push(HintIndexEntry {
                        hint: hint_norm,
                        scope: parsed_scope,
                        note_id: row.1,
                        note_kind: row.2,
                        title: row.3,
                        confidence: row.4 as f32,
                    });
                }
            }
            entries
        };

        let gen_hints = query_hints("general", &seed_gen_terms);
        let spec_hints = query_hints("specialized", &seed_spec_terms);

        for entry in gen_hints.iter().take(cap / 2) {
            if seen_ids.len() >= cap {
                break;
            }
            if seen_ids.insert(entry.note_id.clone())
                && let Ok(note) = self.read_note_by_ref(&entry.note_id)
            {
                if note.kind == BrainKind::Latent {
                    out.latent_candidates.push(note);
                } else if note.kind == BrainKind::Temporal {
                    out.temporal_candidates.push(note);
                } else {
                    out.general_matches.push(note);
                }
            }
        }
        for entry in spec_hints.iter().take(cap / 2) {
            if seen_ids.len() >= cap {
                break;
            }
            if seen_ids.insert(entry.note_id.clone())
                && let Ok(note) = self.read_note_by_ref(&entry.note_id)
            {
                if note.kind == BrainKind::Latent {
                    out.latent_candidates.push(note);
                } else if note.kind == BrainKind::Temporal {
                    out.temporal_candidates.push(note);
                } else {
                    out.specialized_matches.push(note);
                }
            }
        }

        // Cross-project semantic safety net (catches emergent similarity even without shared hints).
        let cached_vecs = self.load_cached_vectors();
        let seed_vec = self.embedder.embed(&format!(
            "{}\n{}\n{}",
            seed.title,
            seed.labels.join(" "),
            truncate_chars(&seed.body, 500)
        ));
        let mut sem_ranked: Vec<(f32, String)> = cached_vecs
            .iter()
            .filter(|(id, _)| !seen_ids.contains(*id))
            .map(|(id, v)| (cosine_similarity_slice(&seed_vec, v), id.clone()))
            .filter(|(sim, _)| *sim >= 0.38)
            .collect();
        sem_ranked.sort_by(|a, b| b.0.total_cmp(&a.0));
        for (_, id) in sem_ranked.into_iter().take(6) {
            if seen_ids.len() >= cap {
                break;
            }
            if let Ok(note) = self.read_note_by_ref(&id)
                && note.status == NoteStatus::Active
                && seen_ids.insert(id)
            {
                if note.kind == BrainKind::Latent {
                    out.latent_candidates.push(note);
                } else if note.kind == BrainKind::Temporal {
                    out.temporal_candidates.push(note);
                } else {
                    out.general_matches.push(note);
                }
            }
        }

        // Pull expired temporal notes that relate to `seed` (linked or hint/label/entity overlap)
        // so Dream re-evaluates them without merging unrelated topic clusters.
        if let Ok(temporals) =
            self.list_notes_filtered(Some(BrainKind::Temporal), Some(NoteStatus::Active), 20)
        {
            for t in temporals {
                if seen_ids.len() >= cap {
                    break;
                }
                if t.temporal_state != Some(TemporalState::Expired) {
                    continue;
                }
                let t_rel = t.rel_path();
                let linked_to_seed = seed.links.contains(&t_rel)
                    || seed.links.contains(&t.id)
                    || t.links.contains(&seed.rel_path());
                let t_terms =
                    collect_seed_hint_terms(&t.open_to_specialized, &t.labels, &t.open_to_general);
                let term_overlap = t_terms.iter().any(|tt| {
                    seed_spec_terms
                        .iter()
                        .chain(seed_gen_terms.iter())
                        .any(|st| st == tt || (st.len() >= 4 && tt.contains(st.as_str())))
                });
                if (linked_to_seed || term_overlap) && seen_ids.insert(t.id.clone()) {
                    out.temporal_candidates.push(t);
                }
            }
        }

        // Follow 1-hop pointer targets from matched hub nodes (`core` / `synaptic` / `latent`).
        let mut pointer_targets = Vec::new();
        for n in out
            .general_matches
            .iter()
            .chain(out.specialized_matches.iter())
            .chain(out.latent_candidates.iter())
        {
            if matches!(
                n.kind,
                BrainKind::Core | BrainKind::Synaptic | BrainKind::Latent
            ) {
                for l in &n.links {
                    pointer_targets.push(l.clone());
                }
            }
        }
        for target in pointer_targets.into_iter().take(6) {
            if seen_ids.len() >= cap {
                break;
            }
            if let Ok(note) = self.read_note_by_ref(&target)
                && note.status == NoteStatus::Active
                && seen_ids.insert(note.id.clone())
            {
                out.pointer_neighbors.push(note);
            }
        }

        out.hint_brief = gen_hints
            .into_iter()
            .take(10)
            .chain(spec_hints.into_iter().take(10))
            .collect();
        Ok(out)
    }

    /// Regenerates `<store_dir>/brain/_index.yaml` capped strictly at [`MAX_INDEX_YAML_BYTES`].
    ///
    /// # Errors
    ///
    /// Returns [`VigillError`] on SQLite or filesystem failure.
    pub fn refresh_index_yaml(&self) -> Result<()> {
        let yaml = self.render_index_yaml()?;
        atomic_write_text(&self.brain_dir.join(INDEX_YAML_FILE), &yaml)
    }

    fn render_index_yaml(&self) -> Result<String> {
        let counts = self.telemetry_counts();
        let active = self.list_notes_filtered(None, Some(NoteStatus::Active), 500)?;
        let mut label_freq: HashMap<String, usize> = HashMap::new();
        let mut pinned = Vec::new();
        let mut recent = Vec::new();
        for n in &active {
            for l in &n.labels {
                *label_freq.entry(l.clone()).or_insert(0) += 1;
            }
            if n.pinned {
                pinned.push(n);
            }
            if !matches!(n.kind, BrainKind::Inbox | BrainKind::Episodic) {
                recent.push(n);
            }
        }
        let mut top_labels: Vec<(String, usize)> = label_freq.into_iter().collect();
        top_labels.sort_by(|a, b| b.1.cmp(&a.1).then_with(|| a.0.cmp(&b.0)));
        top_labels.truncate(12);

        let mut out = String::new();
        out.push_str("# Vigill Brain Index (auto-generated)\n");
        out.push_str(&format!(
            "updated_at: {}\n",
            yaml_quote(&Utc::now().to_rfc3339())
        ));
        out.push_str("counts:\n");
        for kind in BrainKind::ALL {
            let c = counts
                .folder_counts
                .get(kind.folder())
                .copied()
                .unwrap_or(0);
            out.push_str(&format!("  {}: {c}\n", kind.folder()));
        }
        out.push_str(&format!("  archive: {}\n", counts.archive_notes));

        if !top_labels.is_empty() {
            out.push_str("top_labels:\n");
            for (lbl, cnt) in &top_labels {
                out.push_str(&format!("  {lbl}: {cnt}\n"));
            }
        }

        if !pinned.is_empty() {
            out.push_str("pinned:\n");
            for n in pinned.iter().take(6) {
                let line = format!(
                    "  - {} ({})\n",
                    n.id,
                    yaml_quote(&truncate_chars(&n.title, 56))
                );
                if out.len() + line.len() > MAX_INDEX_YAML_BYTES - 128 {
                    break;
                }
                out.push_str(&line);
            }
        }

        if !recent.is_empty() {
            out.push_str("recent:\n");
            for n in recent.iter().take(8) {
                let line = format!(
                    "  - {} [{}] {}\n",
                    n.id,
                    n.kind.as_str(),
                    yaml_quote(&truncate_chars(&n.title, 52))
                );
                if out.len() + line.len() > MAX_INDEX_YAML_BYTES {
                    break;
                }
                out.push_str(&line);
            }
        }

        if out.len() > MAX_INDEX_YAML_BYTES {
            let mut cut = MAX_INDEX_YAML_BYTES;
            while cut > 0 && !out.is_char_boundary(cut) {
                cut -= 1;
            }
            out.truncate(cut);
            if let Some(last_nl) = out.rfind('\n') {
                out.truncate(last_nl + 1);
            }
        }
        Ok(out)
    }

    fn resolve_note_rel_path(&self, id_or_path: &str) -> Result<String> {
        let trimmed = normalize_rel_path(id_or_path.trim());
        if trimmed.is_empty() {
            return Err(VigillError::Validation {
                field: "id",
                reason: "note id or path must not be empty".to_owned(),
            });
        }
        let stem = trimmed
            .trim_end_matches(".md")
            .rsplit('/')
            .next()
            .unwrap_or(&trimmed);

        if let Some(found) = self
            .db
            .query_row(
                "SELECT rel_path FROM notes WHERE rel_path = ?1 OR id = ?2
                 ORDER BY rel_path = ?1 DESC LIMIT 1",
                params![trimmed, stem],
                |r| r.get::<_, String>(0),
            )
            .optional()?
        {
            return Ok(found);
        }

        let mut stmt = self
            .db
            .prepare("SELECT id, rel_path FROM notes ORDER BY updated_at DESC")?;
        let all: Vec<(String, String)> = stmt
            .query_map([], |r| Ok((r.get(0)?, r.get(1)?)))?
            .collect::<std::result::Result<Vec<_>, _>>()?;
        // A link can outlive a move to another folder, so try the file name before an ID prefix.
        let file_name = format!("/{stem}.md");
        let prefix = stem.to_ascii_lowercase();
        let mut matches: Vec<(String, String)> = all
            .iter()
            .filter(|(_, rel)| rel.ends_with(&file_name))
            .cloned()
            .collect();
        if matches.is_empty() {
            matches = all
                .into_iter()
                .filter(|(id, _)| id.to_ascii_lowercase().starts_with(&prefix))
                .collect();
        }

        match matches.as_slice() {
            [] => Err(VigillError::Validation {
                field: "id",
                reason: format!("no brain note matched `{id_or_path}`"),
            }),
            [(_, rel)] => Ok(rel.clone()),
            many => {
                let ids: Vec<&str> = many.iter().map(|(i, _)| i.as_str()).take(5).collect();
                Err(VigillError::Validation {
                    field: "id",
                    reason: format!(
                        "prefix `{id_or_path}` matched multiple notes: {}",
                        ids.join(", ")
                    ),
                })
            }
        }
    }

    fn load_cached_vectors(&self) -> HashMap<String, Vec<f32>> {
        let model_id = self.embedder.model_id();
        let dim = self.embedder.dim();
        let mut map = HashMap::new();
        let Ok(mut stmt) = self
            .db
            .prepare("SELECT id, vector FROM note_vectors WHERE model_id = ?1")
        else {
            return map;
        };
        if let Ok(rows) = stmt.query_map(params![model_id], |r| {
            Ok((r.get::<_, String>(0)?, r.get::<_, Vec<u8>>(1)?))
        }) {
            for row in rows.flatten() {
                if let Some(vec) = decode_vec(&row.1, dim) {
                    map.insert(row.0, vec);
                }
            }
        }
        map
    }

    fn write_and_index_note(&mut self, note: &mut BrainNote) -> Result<()> {
        self.write_and_index_note_with_vecs(note, None, None, None)
    }

    fn write_and_index_note_with_vec(
        &mut self,
        note: &mut BrainNote,
        precomputed_vec: Option<&[f32]>,
    ) -> Result<()> {
        self.write_and_index_note_with_vecs(note, precomputed_vec, None, None)
    }

    fn write_and_index_note_with_vecs(
        &mut self,
        note: &mut BrainNote,
        precomputed_vec: Option<&[f32]>,
        precomputed_graph_vec: Option<&[f32]>,
        precomputed_entities: Option<&[String]>,
    ) -> Result<()> {
        let target = note.rel_path();
        self.persist_note(
            note,
            target,
            precomputed_vec,
            precomputed_graph_vec,
            precomputed_entities,
        )
    }

    /// The only way a note reaches disk: writes it to `target` (or a free name next to it),
    /// indexes it there, and then removes the file it moved from.
    fn persist_note(
        &mut self,
        note: &mut BrainNote,
        target: String,
        precomputed_vec: Option<&[f32]>,
        precomputed_graph_vec: Option<&[f32]>,
        precomputed_entities: Option<&[String]>,
    ) -> Result<()> {
        let rel_path = self.free_path(&target, &note.id, note.source.file.as_deref());
        atomic_write_text(&self.brain_dir.join(&rel_path), &serialize_brain_note(note))?;
        let moved_from = note
            .source
            .file
            .replace(rel_path.clone())
            .filter(|old| *old != rel_path);
        let tx = self
            .db
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        upsert_note_tx(
            &tx,
            note,
            &rel_path,
            &self.embedder,
            precomputed_vec,
            precomputed_graph_vec,
            precomputed_entities,
        )?;
        tx.commit()?;
        self.search_cache.take();
        if let Some(old) = moved_from {
            let _ = fs::remove_file(self.brain_dir.join(old));
        }
        Ok(())
    }

    fn bump_counter(&self, key: &str, delta: u64) -> Result<()> {
        let d = i64::try_from(delta).unwrap_or(1);
        self.db.execute(
            "INSERT INTO telemetry_counters (key, count) VALUES (?1, ?2)
             ON CONFLICT(key) DO UPDATE SET count = count + excluded.count",
            params![key, d],
        )?;
        Ok(())
    }

    fn get_counter(&self, key: &str) -> u64 {
        self.db
            .query_row(
                "SELECT count FROM telemetry_counters WHERE key = ?1",
                params![key],
                |r| r.get::<_, i64>(0),
            )
            .ok()
            .and_then(|v| u64::try_from(v.max(0)).ok())
            .unwrap_or(0)
    }
}

/// Whether a note uses up a Starter plan's allowance. Only knowledge does: what Vigill records by
/// itself while watching (session snippets, failed commands, guesses) would fill it within a day.
fn counts_toward_cap(kind: BrainKind, labels: &[String]) -> bool {
    match kind {
        BrainKind::Inbox | BrainKind::Episodic | BrainKind::Latent => false,
        BrainKind::DeadEnd => !labels.iter().any(|l| l == AUTO_CAPTURE_LABEL),
        _ => true,
    }
}

/// Computes an opaque 32-hex-char BLAKE3 identifier for a synced note so plaintext slugs and paths
/// never appear in Vigill Cloud D1 tables.
#[must_use]
pub fn opaque_cloud_file_id(note_id: &str) -> String {
    let mut hasher = blake3::Hasher::new();
    hasher.update(b"vigill-brain-file-id-v1:");
    hasher.update(note_id.as_bytes());
    hasher.finalize().to_hex()[..32].to_owned()
}

/// Serializes a [`BrainNote`] into deterministic Obsidian-compatible Markdown with YAML frontmatter.
#[must_use]
pub fn serialize_brain_note(note: &BrainNote) -> String {
    let mut out = String::new();
    out.push_str("---\n");
    out.push_str(&format!("id: {}\n", yaml_quote(&note.id)));
    out.push_str(&format!("kind: {}\n", note.kind.as_str()));
    out.push_str(&format!("title: {}\n", yaml_quote(&note.title)));
    out.push_str(&format!("status: {}\n", note.status.as_str()));
    out.push_str(&format!("pinned: {}\n", note.pinned));
    out.push_str(&format!(
        "confidence: {:.2}\n",
        note.confidence.clamp(0.0, 1.0)
    ));
    push_yaml_list(&mut out, "labels", &note.labels);
    if !note.open_to_general.is_empty() {
        push_yaml_list(&mut out, "open_to_general", &note.open_to_general);
    }
    if !note.open_to_specialized.is_empty() {
        push_yaml_list(&mut out, "open_to_specialized", &note.open_to_specialized);
    }
    if !note.links_general.is_empty() {
        push_yaml_list(&mut out, "links_general", &note.links_general);
    }
    if !note.links_specialized.is_empty() {
        push_yaml_list(&mut out, "links_specialized", &note.links_specialized);
    }
    if note.links_general.is_empty() && note.links_specialized.is_empty() {
        push_yaml_list(&mut out, "links", &note.links);
    }
    if !note.evidence.is_empty() {
        push_yaml_list(&mut out, "evidence", &note.evidence);
    }
    push_yaml_list(&mut out, "supersedes", &note.supersedes);
    if let Some(ts) = note.observed_at {
        out.push_str(&format!("observed_at: {}\n", yaml_quote(&ts.to_rfc3339())));
    }
    if let Some(ts) = note.valid_from {
        out.push_str(&format!("valid_from: {}\n", yaml_quote(&ts.to_rfc3339())));
    }
    if let Some(ts) = note.valid_until {
        out.push_str(&format!("valid_until: {}\n", yaml_quote(&ts.to_rfc3339())));
    }
    if let Some(st) = note.temporal_state {
        out.push_str(&format!("temporal_state: {}\n", st.as_str()));
    }
    if let Some(ref f) = note.follows
        && !f.is_empty()
    {
        out.push_str(&format!("follows: {}\n", yaml_quote(f)));
    }
    out.push_str(&format!(
        "created_at: {}\n",
        yaml_quote(&note.created_at.to_rfc3339())
    ));
    out.push_str(&format!(
        "updated_at: {}\n",
        yaml_quote(&note.updated_at.to_rfc3339())
    ));
    out.push_str(&format!(
        "last_accessed_at: {}\n",
        yaml_quote(&note.last_accessed_at.to_rfc3339())
    ));
    out.push_str(&format!("access_count: {}\n", note.access_count));
    if let Some(ref origin) = note.origin
        && !origin.is_empty()
    {
        out.push_str("origin:\n");
        if let Some(ref d) = origin.device
            && !d.is_empty()
        {
            out.push_str(&format!("  device: {}\n", yaml_quote(d)));
        }
        if let Some(ref t) = origin.tool
            && !t.is_empty()
        {
            out.push_str(&format!("  tool: {}\n", yaml_quote(t)));
        }
        if let Some(ref p) = origin.project_hint
            && !p.is_empty()
        {
            out.push_str(&format!("  project_hint: {}\n", yaml_quote(p)));
        }
        if let Some(ref b) = origin.branch_hint
            && !b.is_empty()
        {
            out.push_str(&format!("  branch_hint: {}\n", yaml_quote(b)));
        }
    }
    for line in &note.source.extra {
        out.push_str(line);
        out.push('\n');
    }
    out.push_str("---\n\n");
    out.push_str(note.body.trim_end());
    out.push('\n');
    out
}

/// Parses Markdown with YAML frontmatter (supporting both inline flow lists and Obsidian bullet
/// lists) into a [`BrainNote`].
///
/// # Errors
///
/// Returns [`VigillError::Validation`] if frontmatter cannot be parsed cleanly.
pub fn parse_brain_note(
    raw: &str,
    fallback_id: &str,
    fallback_kind: BrainKind,
) -> Result<BrainNote> {
    parse_note_dated(raw, fallback_id, fallback_kind, Utc::now())
}

/// [`parse_brain_note`] with `written_at` standing in for dates the frontmatter does not give.
fn parse_note_dated(
    raw: &str,
    fallback_id: &str,
    fallback_kind: BrainKind,
    written_at: DateTime<Utc>,
) -> Result<BrainNote> {
    let normalized = raw.trim_start_matches('\u{feff}').replace("\r\n", "\n");
    let (front, body) = split_frontmatter(&normalized);

    let mut id = fallback_id.to_owned();
    let mut kind = fallback_kind;
    let mut title = String::new();
    let mut status = NoteStatus::Active;
    let mut pinned = false;
    let mut confidence = 0.75_f32;
    let mut labels = Vec::new();
    let mut open_to_general = Vec::new();
    let mut open_to_specialized = Vec::new();
    let mut links_general = Vec::new();
    let mut links_specialized = Vec::new();
    let mut legacy_links = Vec::new();
    let mut evidence = Vec::new();
    let mut supersedes = Vec::new();
    let mut observed_at = None;
    let mut valid_from = None;
    let mut valid_until = None;
    let mut temporal_state = None;
    let mut follows = None;
    let mut created_at = None;
    let mut updated_at = None;
    let mut last_accessed_at = None;
    let mut access_count = 0_u64;
    let mut origin = NoteOrigin::default();
    let mut extra: Vec<String> = Vec::new();
    let mut not_understood: Vec<FrontEntry<'_>> = Vec::new();

    for entry in split_front_entries(front.unwrap_or("")) {
        let paths = |e: &FrontEntry<'_>| -> Vec<String> {
            e.items().iter().map(normalize_rel_path).collect()
        };
        let hints = |e: &FrontEntry<'_>| -> Vec<String> {
            e.items().iter().map(|s| normalize_hint_phrase(s)).collect()
        };
        // Each arm says whether it understood the value; anything else is kept as written.
        let understood = match entry.key.as_str() {
            "id" => {
                let v = entry.text();
                let safe = is_safe_note_id(&v);
                if safe {
                    id = v;
                }
                safe
            }
            "kind" => set(&mut kind, BrainKind::from_str(&entry.word()).ok()),
            "title" => {
                title = entry.text();
                true
            }
            "status" => set(&mut status, NoteStatus::from_str(&entry.word()).ok()),
            "pinned" => {
                let v = entry.word().to_ascii_lowercase();
                pinned = matches!(v.as_str(), "true" | "yes" | "1");
                pinned || matches!(v.as_str(), "false" | "no" | "0" | "")
            }
            "confidence" => set(
                &mut confidence,
                entry
                    .word()
                    .parse::<f32>()
                    .ok()
                    .filter(|c| c.is_finite())
                    .map(|c| c.clamp(0.0, 1.0)),
            ),
            "labels" => {
                labels = entry.items().iter().map(|s| normalize_label(s)).collect();
                entry.is_list_like()
            }
            "open_to_general" => {
                open_to_general = hints(&entry);
                entry.is_list_like()
            }
            "open_to_specialized" => {
                open_to_specialized = hints(&entry);
                entry.is_list_like()
            }
            "links_general" => {
                links_general = paths(&entry);
                entry.is_list_like()
            }
            "links_specialized" => {
                links_specialized = paths(&entry);
                entry.is_list_like()
            }
            "links" => {
                legacy_links = paths(&entry);
                entry.is_list_like()
            }
            "evidence" => {
                evidence = entry.items();
                entry.is_list_like()
            }
            "supersedes" => {
                supersedes = entry.items();
                entry.is_list_like()
            }
            "observed_at" => entry.date_into(&mut observed_at),
            "valid_from" => entry.date_into(&mut valid_from),
            "valid_until" => entry.date_into(&mut valid_until),
            "created_at" => entry.date_into(&mut created_at),
            "updated_at" => entry.date_into(&mut updated_at),
            "last_accessed_at" => entry.date_into(&mut last_accessed_at),
            "temporal_state" => {
                temporal_state = TemporalState::from_str(&entry.word()).ok();
                temporal_state.is_some() || entry.word().is_empty()
            }
            "follows" => {
                follows = Some(entry.text()).filter(|v| !v.is_empty());
                true
            }
            "access_count" => set(&mut access_count, entry.word().parse().ok()),
            "origin" => {
                let mut all_known = entry.value.is_empty();
                for line in &entry.rest {
                    let (k, v) = line.trim().split_once(':').unwrap_or((line.trim(), ""));
                    let val = Some(yaml_unquote(v)).filter(|v| !v.is_empty());
                    match k.trim() {
                        "device" => origin.device = val,
                        "tool" => origin.tool = val,
                        "project_hint" => origin.project_hint = val,
                        "branch_hint" => origin.branch_hint = val,
                        _ => all_known = false,
                    }
                }
                all_known
            }
            _ => {
                extra.extend(entry.raw.iter().map(|l| (*l).to_owned()));
                continue;
            }
        };
        extra.extend(entry.comments());
        if !understood {
            not_understood.push(entry);
        }
    }
    // Vigill writes its own value for these keys, so the person's value moves to `original_<key>`.
    for entry in not_understood {
        let mut key = format!("original_{}", entry.key);
        while extra.iter().any(|l| l.starts_with(&format!("{key}:"))) {
            key.push('_');
        }
        extra.push(format!("{key}: {}", entry.value).trim_end().to_owned());
        extra.extend(entry.rest.iter().map(|l| (*l).to_owned()));
    }

    let clean_body = body.trim_start_matches('\n').trim_end().to_owned();
    if title.is_empty() {
        title = summarize_first_line(
            clean_body
                .lines()
                .find(|l| !l.trim().is_empty())
                .map(|l| l.trim().trim_start_matches('#').trim())
                .unwrap_or(&id),
            96,
        );
    }

    for list in [&mut labels, &mut links_general, &mut links_specialized] {
        list.retain(|item: &String| !item.is_empty());
        list.dedup();
    }

    let open_to_general = normalize_hint_list(&open_to_general, MAX_OPEN_TO_HINTS);
    let open_to_specialized = normalize_hint_list(&open_to_specialized, MAX_OPEN_TO_HINTS);
    for l in legacy_links {
        if !l.is_empty() && !links_general.contains(&l) && !links_specialized.contains(&l) {
            links_specialized.push(l);
        }
    }
    let links = merge_link_union(&links_general, &links_specialized);

    Ok(BrainNote {
        id,
        kind,
        title,
        status,
        pinned,
        confidence,
        labels,
        open_to_general,
        open_to_specialized,
        links_general,
        links_specialized,
        links,
        evidence: normalize_id_list(&evidence, 16),
        supersedes,
        observed_at,
        valid_from,
        valid_until,
        temporal_state,
        follows,
        created_at: created_at.unwrap_or(written_at),
        updated_at: updated_at.unwrap_or(written_at),
        last_accessed_at: last_accessed_at.unwrap_or_else(Utc::now),
        access_count,
        origin: (!origin.is_empty()).then_some(origin),
        body: clean_body,
        source: NoteSource { file: None, extra },
    })
}

/// Stores a parsed value, reporting whether there was one.
fn set<T>(slot: &mut T, value: Option<T>) -> bool {
    let found = value.is_some();
    if let Some(v) = value {
        *slot = v;
    }
    found
}

/// One top-level frontmatter property with every line that belongs to it.
struct FrontEntry<'a> {
    key: String,
    value: &'a str,
    /// Continuation lines that hold values (no comments or blank lines).
    rest: Vec<&'a str>,
    /// Every line exactly as written.
    raw: Vec<&'a str>,
}

impl FrontEntry<'_> {
    /// The value as text, including YAML block (`|`, `>`) and wrapped strings.
    fn text(&self) -> String {
        if self.rest.is_empty() {
            return yaml_unquote(self.value);
        }
        let first = Some(self.value).filter(|v| !v.starts_with(['|', '>']));
        let joined = first
            .into_iter()
            .chain(self.rest.iter().map(|l| l.trim()))
            .filter(|l| !l.is_empty())
            .collect::<Vec<_>>()
            .join(" ");
        yaml_unquote(&joined)
    }

    /// The value without a trailing `# comment`.
    fn word(&self) -> String {
        yaml_unquote(self.value.split(" #").next().unwrap_or(""))
    }

    fn items(&self) -> Vec<String> {
        if self.value.is_empty() {
            return self
                .rest
                .iter()
                .filter_map(|l| l.trim().strip_prefix("- "))
                .map(yaml_unquote)
                .filter(|v| !v.is_empty())
                .collect();
        }
        let mut flow = self.value.to_owned();
        for line in &self.rest {
            flow.push(' ');
            flow.push_str(line.trim());
        }
        let mut items = parse_yaml_flow_list(&flow);
        items.retain(|v| !v.is_empty());
        items
    }

    fn is_list_like(&self) -> bool {
        !self.value.is_empty() || self.rest.iter().all(|l| l.trim().starts_with('-'))
    }

    fn date_into(&self, slot: &mut Option<DateTime<Utc>>) -> bool {
        *slot = parse_note_date(&self.word());
        slot.is_some() || self.word().is_empty()
    }

    /// Comments written beside or below a property Vigill rewrites.
    fn comments(&self) -> Vec<String> {
        let beside = (!matches!(self.key.as_str(), "id" | "title" | "follows")
            && !self.value.starts_with(['"', '\'', '[']))
        .then(|| self.value.split_once(" #"))
        .flatten()
        .map(|(_, c)| format!("#{c}"));
        let below = self.raw.iter().skip(1).map(|l| l.trim());
        beside
            .into_iter()
            .chain(below.filter(|l| l.starts_with('#')).map(str::to_owned))
            .collect()
    }
}

fn split_front_entries(yaml: &str) -> Vec<FrontEntry<'_>> {
    let mut entries: Vec<FrontEntry<'_>> = Vec::new();
    // Comments and stray lines get their own keyless entry; list items after one still belong
    // to the property above it.
    let mut open: Option<usize> = None;
    for line in yaml.lines() {
        let continues = line.trim().is_empty() || line.starts_with([' ', '\t', '-']);
        if continues && let Some(entry) = open.and_then(|i| entries.get_mut(i)) {
            entry.raw.push(line);
            if !line.trim().is_empty() && !line.trim().starts_with('#') {
                entry.rest.push(line);
            }
            continue;
        }
        if line.trim().is_empty() {
            continue;
        }
        let pair = line.split_once(':').filter(|_| !line.starts_with('#'));
        if pair.is_some() {
            open = Some(entries.len());
        }
        entries.push(FrontEntry {
            key: pair.map(|(k, _)| yaml_unquote(k)).unwrap_or_default(),
            value: pair.map_or("", |(_, v)| v.trim()),
            rest: Vec::new(),
            raw: vec![line],
        });
    }
    for entry in &mut entries {
        while entry.raw.last().is_some_and(|l| l.trim().is_empty()) {
            entry.raw.pop();
        }
    }
    entries
}

/// Parses full timestamps and the shorter dates people write by hand (taken as UTC).
fn parse_note_date(text: &str) -> Option<DateTime<Utc>> {
    let text = text.trim();
    if let Ok(dt) = DateTime::parse_from_rfc3339(text) {
        return Some(dt.with_timezone(&Utc));
    }
    let with_time = [
        "%Y-%m-%dT%H:%M:%S%.f",
        "%Y-%m-%d %H:%M:%S%.f",
        "%Y-%m-%dT%H:%M",
        "%Y-%m-%d %H:%M",
    ]
    .iter()
    .find_map(|f| NaiveDateTime::parse_from_str(text, f).ok());
    with_time
        .or_else(|| {
            NaiveDate::parse_from_str(text, "%Y-%m-%d")
                .ok()?
                .and_hms_opt(0, 0, 0)
        })
        .map(|dt| dt.and_utc())
}

/// IDs become file names, so one that could name another folder is refused.
fn is_safe_note_id(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= 200
        && !id.starts_with('.')
        && !id.contains("..")
        && !id.contains(['/', '\\'])
        && !id.chars().any(char::is_control)
}

fn read_note_file(brain_dir: &Path, rel: &str) -> Result<BrainNote> {
    let raw = fs::read_to_string(brain_dir.join(rel))?;
    parse_note_file(brain_dir, rel, &raw)
}

/// Parses `raw` as the contents of the file at `rel`.
fn parse_note_file(brain_dir: &Path, rel: &str, raw: &str) -> Result<BrainNote> {
    let stem = Path::new(rel)
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("note");
    let written_at = fs::metadata(brain_dir.join(rel))
        .and_then(|m| m.modified())
        .map_or_else(|_| Utc::now(), DateTime::<Utc>::from);
    let mut note = parse_note_dated(raw, stem, infer_kind_from_rel_path(rel), written_at)?;
    if rel.starts_with("archive/") && note.status == NoteStatus::Active {
        note.status = NoteStatus::Cold;
    }
    note.source.file = Some(rel.to_owned());
    Ok(note)
}

/// File stem of a link or path, which is what survives a note moving to `archive/`.
fn ref_stem(reference: &str) -> &str {
    let name = reference.rsplit('/').next().unwrap_or(reference);
    name.strip_suffix(".md").unwrap_or(name)
}

/// Which notes have been replaced, and by what.
struct Replacements<'a> {
    /// Replaced notes by ID and by file stem.
    replaced: HashMap<&'a str, &'a BrainNote>,
    /// Active replacement's ID by the reference it named in `supersedes`.
    successor: HashMap<&'a str, &'a str>,
}

impl<'a> Replacements<'a> {
    fn new(notes: impl IntoIterator<Item = &'a BrainNote>) -> Self {
        let mut replaced = HashMap::new();
        let mut successor = HashMap::new();
        for note in notes {
            if note.status == NoteStatus::Superseded {
                replaced.insert(note.id.as_str(), note);
                if let Some(file) = note.source.file.as_deref() {
                    replaced.insert(ref_stem(file), note);
                }
            }
            for target in &note.supersedes {
                successor.insert(ref_stem(target), note.id.as_str());
            }
        }
        Self {
            replaced,
            successor,
        }
    }

    /// Replaced notes that `note` links to or cites, leaving out the ones it replaced itself.
    fn affecting(&self, note: &BrainNote) -> Vec<OutdatedLink> {
        let mut out: Vec<OutdatedLink> = Vec::new();
        if note.status == NoteStatus::Superseded {
            return out;
        }
        for reference in note.links.iter().chain(&note.evidence) {
            let Some(old) = self.replaced.get(ref_stem(reference)) else {
                continue;
            };
            let replaced_by = self
                .successor
                .get(old.id.as_str())
                .or_else(|| {
                    old.source
                        .file
                        .as_deref()
                        .and_then(|f| self.successor.get(ref_stem(f)))
                })
                .map(|id| (*id).to_owned());
            if replaced_by.as_ref() == Some(&note.id) || out.iter().any(|o| o.id == old.id) {
                continue;
            }
            out.push(OutdatedLink {
                id: old.id.clone(),
                title: old.title.clone(),
                replaced_by,
            });
        }
        out
    }
}

fn suffixed(base: &str, seed: &str, len: usize) -> String {
    format!(
        "{base}-{}",
        &blake3::hash(seed.as_bytes()).to_hex()[..len.min(64)]
    )
}

/// Gives every note its own ID when files claim the same one (copies, or equal names in two
/// folders). The file named after the ID keeps it; the result depends only on the files.
fn assign_unique_ids(notes: &mut [BrainNote]) {
    let mut order: Vec<usize> = (0..notes.len()).collect();
    order.sort_by_cached_key(|&i| {
        let rel = notes[i].source.file.clone().unwrap_or_default();
        let named_after_id = rel.ends_with(&format!("/{}.md", notes[i].id));
        (!named_after_id, rel.starts_with("archive/"), rel)
    });
    let mut taken = HashSet::new();
    for i in order {
        let rel = notes[i].source.file.clone().unwrap_or_default();
        let base = notes[i].id.clone();
        for len in [0, 6, 12, 64] {
            if len > 0 {
                notes[i].id = suffixed(&base, &rel, len);
            }
            if taken.insert(notes[i].id.clone()) {
                break;
            }
        }
    }
}

fn embedding_text(note: &BrainNote) -> String {
    format!("{}\n{}\n{}", note.title, note.labels.join(" "), note.body)
}

type Accesses = HashMap<String, (Option<DateTime<Utc>>, u64)>;

fn load_accesses(tx: &Transaction<'_>) -> Result<Accesses> {
    let mut stmt = tx.prepare("SELECT id, last_accessed_at, access_count FROM notes")?;
    let rows = stmt.query_map([], |r| Ok((r.get(0)?, (r.get::<_, String>(1)?, r.get(2)?))))?;
    let mut out = HashMap::new();
    for row in rows {
        let (id, (at, count)) = row?;
        out.insert(id, (parse_note_date(&at), count));
    }
    Ok(out)
}

impl BrainNote {
    /// Combines the file's access record with the index's. The index wins a tie: a file without a
    /// date reads as "just now" every time.
    fn merge_access(&mut self, at: Option<DateTime<Utc>>, count: u64) {
        self.access_count = self.access_count.max(count);
        if let Some(at) = at {
            self.last_accessed_at = if self.access_count == count {
                at
            } else {
                self.last_accessed_at.max(at)
            };
        }
    }
}

/// Sets up a database several Vigill processes can share. Switching a new database to WAL needs
/// it exclusively and SQLite does not wait for that on its own, so this does.
pub(crate) fn enable_wal(db: &Connection) -> Result<()> {
    db.busy_timeout(WRITE_WAIT)?;
    let mut tries = 0;
    loop {
        match db.query_row("PRAGMA journal_mode = WAL", [], |r| r.get::<_, String>(0)) {
            Err(e)
                if tries < 200
                    && matches!(
                        e.sqlite_error_code(),
                        Some(
                            rusqlite::ErrorCode::DatabaseBusy | rusqlite::ErrorCode::DatabaseLocked
                        )
                    ) =>
            {
                tries += 1;
                std::thread::sleep(std::time::Duration::from_millis(25));
            }
            other => {
                other?;
                break;
            }
        }
    }
    db.execute_batch("PRAGMA synchronous = NORMAL;")?;
    Ok(())
}

fn ensure_brain_dirs(brain_dir: &Path) -> Result<()> {
    fs::create_dir_all(brain_dir)?;
    for kind in BrainKind::ALL {
        fs::create_dir_all(brain_dir.join(kind.folder()))?;
    }
    fs::create_dir_all(brain_dir.join("archive"))?;
    Ok(())
}

/// Raise this whenever `init_schema` changes so existing databases are upgraded once.
const INDEX_SCHEMA_VERSION: i64 = 2;

fn init_schema(db: &Connection) -> Result<()> {
    let version = |c: &Connection| c.query_row("PRAGMA user_version", [], |r| r.get::<_, i64>(0));
    if version(db)? >= INDEX_SCHEMA_VERSION {
        return Ok(());
    }
    let db = Transaction::new_unchecked(db, TransactionBehavior::Immediate)?;
    db.execute_batch(
        "CREATE TABLE IF NOT EXISTS notes (
            id TEXT PRIMARY KEY,
            rel_path TEXT NOT NULL,
            kind TEXT NOT NULL,
            title TEXT NOT NULL,
            status TEXT NOT NULL,
            pinned INTEGER NOT NULL DEFAULT 0,
            confidence REAL NOT NULL DEFAULT 0.75,
            labels_json TEXT NOT NULL DEFAULT '[]',
            links_json TEXT NOT NULL DEFAULT '[]',
            updated_at TEXT NOT NULL,
            last_accessed_at TEXT NOT NULL,
            access_count INTEGER NOT NULL DEFAULT 0,
            project_hint TEXT NOT NULL DEFAULT '',
            tool TEXT NOT NULL DEFAULT '',
            entities_json TEXT NOT NULL DEFAULT '[]',
            temporal_state TEXT NOT NULL DEFAULT '',
            valid_until TEXT NOT NULL DEFAULT ''
        );
        CREATE INDEX IF NOT EXISTS idx_notes_kind_status ON notes(kind, status, updated_at);
        CREATE INDEX IF NOT EXISTS idx_notes_rel_path ON notes(rel_path);
        CREATE TABLE IF NOT EXISTS brain_hints (
            hint_norm TEXT NOT NULL,
            scope TEXT NOT NULL,
            note_id TEXT NOT NULL,
            note_kind TEXT NOT NULL,
            title TEXT NOT NULL,
            confidence REAL NOT NULL DEFAULT 0.75,
            updated_at TEXT NOT NULL,
            PRIMARY KEY (hint_norm, scope, note_id)
        );
        CREATE INDEX IF NOT EXISTS idx_brain_hints_scope_hint ON brain_hints(scope, hint_norm);
        CREATE INDEX IF NOT EXISTS idx_brain_hints_note ON brain_hints(note_id);
        CREATE VIRTUAL TABLE IF NOT EXISTS notes_fts USING fts5(
            id UNINDEXED,
            title,
            labels,
            body,
            tokenize = 'porter unicode61'
        );
        CREATE TABLE IF NOT EXISTS note_vectors (
            id TEXT PRIMARY KEY,
            vector BLOB NOT NULL,
            model_id TEXT NOT NULL DEFAULT 'hash-256',
            graph_vector BLOB
        );
        CREATE TABLE IF NOT EXISTS lookup_feedback (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            query TEXT NOT NULL,
            opened_note_id TEXT NOT NULL,
            skipped_note_ids_json TEXT NOT NULL,
            created_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS tap_cursors (
            path TEXT PRIMARY KEY,
            offset INTEGER NOT NULL DEFAULT 0
        );
        CREATE TABLE IF NOT EXISTS kv (
            key TEXT PRIMARY KEY,
            value TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS telemetry_counters (
            key TEXT PRIMARY KEY,
            count INTEGER NOT NULL DEFAULT 0
        );",
    )?;
    // Indexes from before version 2 match exact word forms only: "painted" misses "painting".
    let stems: bool = db.query_row(
        "SELECT sql LIKE '%porter%' FROM sqlite_master WHERE name = 'notes_fts'",
        [],
        |r| r.get(0),
    )?;
    if !stems {
        db.execute_batch(
            "CREATE VIRTUAL TABLE notes_fts_stemmed USING fts5(
                id UNINDEXED, title, labels, body, tokenize = 'porter unicode61'
            );
            INSERT INTO notes_fts_stemmed (id, title, labels, body)
                SELECT id, title, labels, body FROM notes_fts;
            DROP TABLE notes_fts;
            ALTER TABLE notes_fts_stemmed RENAME TO notes_fts;",
        )?;
    }
    // Upgrade pre-existing brain_index.sqlite files non-destructively.
    let _ = db.execute(
        "ALTER TABLE notes ADD COLUMN temporal_state TEXT NOT NULL DEFAULT ''",
        [],
    );
    let _ = db.execute(
        "ALTER TABLE notes ADD COLUMN valid_until TEXT NOT NULL DEFAULT ''",
        [],
    );
    db.pragma_update(None, "user_version", INDEX_SCHEMA_VERSION)?;
    db.commit()?;
    Ok(())
}

fn compute_incremental_graph_vec(
    self_vec: &[f32],
    links: &[String],
    cached_vecs: &HashMap<String, Vec<f32>>,
    dim: usize,
    beta: f32,
) -> Vec<f32> {
    if links.is_empty() || self_vec.len() != dim {
        return self_vec.to_vec();
    }
    let mut sum = vec![0.0_f32; dim];
    let mut count = 0usize;
    for link in links {
        let stem = link
            .trim_end_matches(".md")
            .rsplit('/')
            .next()
            .unwrap_or(link);
        if let Some(nv) = cached_vecs.get(stem).or_else(|| cached_vecs.get(link))
            && nv.len() == dim
        {
            for (a, &v) in sum.iter_mut().zip(nv.iter()) {
                *a += v;
            }
            count += 1;
        }
    }
    if count == 0 {
        return self_vec.to_vec();
    }
    let inv = beta / count as f32;
    let sw = 1.0 - beta;
    for (g, &e) in sum.iter_mut().zip(self_vec.iter()) {
        *g = sw * e + *g * inv;
    }
    l2_normalize_slice(&mut sum);
    sum
}

fn upsert_note_tx(
    tx: &rusqlite::Transaction<'_>,
    note: &BrainNote,
    rel_path: &str,
    embedder: &Embedder,
    precomputed_vec: Option<&[f32]>,
    precomputed_graph_vec: Option<&[f32]>,
    precomputed_entities: Option<&[String]>,
) -> Result<()> {
    let labels_json = serde_json::to_string(&note.labels)?;
    let links_json = serde_json::to_string(&note.links)?;
    let owned_entities;
    let entities_slice = match precomputed_entities {
        Some(e) => e,
        None => {
            owned_entities = extract_entities(&note.title, &note.body, &note.labels);
            &owned_entities
        }
    };
    let entities_json = serde_json::to_string(entities_slice)?;
    let project_hint = note
        .origin
        .as_ref()
        .and_then(|o| o.project_hint.as_deref())
        .unwrap_or("");
    let tool = note
        .origin
        .as_ref()
        .and_then(|o| o.tool.as_deref())
        .unwrap_or("");
    let temporal_state_s = note.temporal_state.map_or("", TemporalState::as_str);
    let valid_until_s = note
        .valid_until
        .map(|dt| dt.to_rfc3339())
        .unwrap_or_default();

    // Finding a note's old search text reads that whole table, so skip it for new notes: a
    // rebuild adds every note to empty tables.
    let already_indexed = tx
        .query_row(
            "SELECT 1 FROM notes WHERE id = ?1",
            params![note.id],
            |_| Ok(()),
        )
        .optional()?
        .is_some();

    tx.execute(
        "INSERT INTO notes (
            id, rel_path, kind, title, status, pinned, confidence,
            labels_json, links_json, updated_at, last_accessed_at,
            access_count, project_hint, tool, entities_json,
            temporal_state, valid_until
        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17)
        ON CONFLICT(id) DO UPDATE SET
            rel_path = excluded.rel_path,
            kind = excluded.kind,
            title = excluded.title,
            status = excluded.status,
            pinned = excluded.pinned,
            confidence = excluded.confidence,
            labels_json = excluded.labels_json,
            links_json = excluded.links_json,
            updated_at = excluded.updated_at,
            last_accessed_at = excluded.last_accessed_at,
            access_count = excluded.access_count,
            project_hint = excluded.project_hint,
            tool = excluded.tool,
            entities_json = excluded.entities_json,
            temporal_state = excluded.temporal_state,
            valid_until = excluded.valid_until",
        params![
            note.id,
            rel_path,
            note.kind.as_str(),
            note.title,
            note.status.as_str(),
            i64::from(note.pinned),
            f64::from(note.confidence),
            labels_json,
            links_json,
            note.updated_at.to_rfc3339(),
            note.last_accessed_at.to_rfc3339(),
            i64::try_from(note.access_count).unwrap_or(i64::MAX),
            project_hint,
            tool,
            entities_json,
            temporal_state_s,
            valid_until_s,
        ],
    )?;

    tx.execute(
        "DELETE FROM brain_hints WHERE note_id = ?1",
        params![note.id],
    )?;
    if note.status == NoteStatus::Active {
        let updated_s = note.updated_at.to_rfc3339();
        let gen_hints: Vec<String> = if !note.open_to_general.is_empty() {
            note.open_to_general.clone()
        } else {
            note.labels.iter().take(4).cloned().collect()
        };
        for h in gen_hints {
            let norm = normalize_hint_phrase(&h);
            if !norm.is_empty() {
                tx.execute(
                    "INSERT OR REPLACE INTO brain_hints (hint_norm, scope, note_id, note_kind, title, confidence, updated_at)
                     VALUES (?1, 'general', ?2, ?3, ?4, ?5, ?6)",
                    params![norm, note.id, note.kind.as_str(), note.title, f64::from(note.confidence), updated_s],
                )?;
            }
        }
        let spec_hints: Vec<String> = if !note.open_to_specialized.is_empty() {
            note.open_to_specialized.clone()
        } else {
            let mut fb: Vec<String> = entities_slice.iter().take(4).cloned().collect();
            if !project_hint.is_empty() {
                fb.push(project_hint.to_owned());
            }
            fb
        };
        for h in spec_hints {
            let norm = normalize_hint_phrase(&h);
            if !norm.is_empty() {
                tx.execute(
                    "INSERT OR REPLACE INTO brain_hints (hint_norm, scope, note_id, note_kind, title, confidence, updated_at)
                     VALUES (?1, 'specialized', ?2, ?3, ?4, ?5, ?6)",
                    params![norm, note.id, note.kind.as_str(), note.title, f64::from(note.confidence), updated_s],
                )?;
            }
        }
    }

    if already_indexed {
        tx.execute("DELETE FROM notes_fts WHERE id = ?1", params![note.id])?;
    }
    tx.execute(
        "INSERT INTO notes_fts (id, title, labels, body) VALUES (?1, ?2, ?3, ?4)",
        params![note.id, note.title, note.labels.join(" "), note.body],
    )?;

    let owned_vec;
    let vec_slice = match precomputed_vec {
        Some(v) => v,
        None => {
            owned_vec = embedder.embed(&format!(
                "{}\n{}\n{}",
                note.title,
                note.labels.join(" "),
                note.body
            ));
            &owned_vec
        }
    };
    let blob = encode_vec(vec_slice);
    let gblob = encode_vec(precomputed_graph_vec.unwrap_or(vec_slice));
    tx.execute(
        "INSERT INTO note_vectors (id, vector, model_id, graph_vector) VALUES (?1, ?2, ?3, ?4)
         ON CONFLICT(id) DO UPDATE SET
             vector = excluded.vector,
             model_id = excluded.model_id,
             graph_vector = COALESCE(excluded.graph_vector, note_vectors.graph_vector)",
        params![note.id, blob, embedder.model_id(), gblob],
    )?;
    Ok(())
}

fn delete_note_tx(tx: &rusqlite::Transaction<'_>, id: &str) -> Result<()> {
    tx.execute("DELETE FROM notes WHERE id = ?1", params![id])?;
    tx.execute("DELETE FROM notes_fts WHERE id = ?1", params![id])?;
    tx.execute("DELETE FROM note_vectors WHERE id = ?1", params![id])?;
    tx.execute("DELETE FROM brain_hints WHERE note_id = ?1", params![id])?;
    Ok(())
}

fn collect_markdown_files(dir: &Path) -> Vec<PathBuf> {
    let mut out = Vec::new();
    collect_md_rec(dir, 0, &mut out);
    out.sort();
    out
}

fn collect_md_rec(dir: &Path, depth: usize, out: &mut Vec<PathBuf>) {
    if depth > 4 {
        return;
    }
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        let name = path.file_name().and_then(|n| n.to_str()).unwrap_or("");
        if name.starts_with('.') || name.starts_with('_') {
            continue;
        }
        if path.is_dir() {
            collect_md_rec(&path, depth + 1, out);
        } else if path.extension().and_then(|e| e.to_str()) == Some("md") {
            out.push(path);
        }
    }
}

fn atomic_write_text(path: &Path, content: &str) -> Result<()> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    // Unique per write, so two processes saving the same text cannot take each other's file.
    static WRITES: AtomicU64 = AtomicU64::new(0);
    let tmp = path.with_extension(format!(
        "tmp.{}-{}",
        std::process::id(),
        WRITES.fetch_add(1, Ordering::Relaxed)
    ));
    {
        let mut opts = fs::OpenOptions::new();
        opts.write(true).create(true).truncate(true);
        #[cfg(unix)]
        {
            use std::os::unix::fs::OpenOptionsExt;
            opts.mode(0o600);
        }
        let mut file = opts.open(&tmp)?;
        file.write_all(content.as_bytes())?;
        file.sync_all()?;
    }
    fs::rename(&tmp, path)?;
    Ok(())
}

fn note_to_summary(note: &BrainNote) -> BrainNoteSummary {
    let first_line = note
        .body
        .lines()
        .map(str::trim)
        .find(|l| !l.is_empty())
        .unwrap_or("");
    BrainNoteSummary {
        id: note.id.clone(),
        rel_path: note.rel_path(),
        kind: note.kind,
        title: note.title.clone(),
        status: note.status,
        pinned: note.pinned,
        confidence: note.confidence,
        labels: note.labels.clone(),
        link_count: note.links.len(),
        summary: truncate_chars(first_line, 140),
        project_hint: note.origin.as_ref().and_then(|o| o.project_hint.clone()),
        tool: note.origin.as_ref().and_then(|o| o.tool.clone()),
        updated_at: note.updated_at,
        access_count: note.access_count,
    }
}

fn mint_note_id(kind: BrainKind, title: &str, body: &str, now: DateTime<Utc>) -> String {
    let slug = slugify(title, 32);
    let mut hasher = blake3::Hasher::new();
    hasher.update(kind.as_str().as_bytes());
    hasher.update(b"|");
    hasher.update(title.as_bytes());
    hasher.update(b"|");
    hasher.update(body.as_bytes());
    hasher.update(b"|");
    hasher.update(now.to_rfc3339().as_bytes());
    let short_hash = &hasher.finalize().to_hex()[..6];
    if slug.is_empty() {
        format!("{}-{short_hash}", kind.id_prefix())
    } else {
        format!("{}-{slug}-{short_hash}", kind.id_prefix())
    }
}

fn slugify(text: &str, max_len: usize) -> String {
    let mut out = String::new();
    let mut last_dash = true;
    for ch in text.chars() {
        if ch.is_ascii_alphanumeric() {
            out.push(ch.to_ascii_lowercase());
            last_dash = false;
        } else if !last_dash && !out.is_empty() {
            out.push('-');
            last_dash = true;
        }
        if out.len() >= max_len {
            break;
        }
    }
    out.trim_end_matches('-').to_owned()
}

fn normalize_label(raw: &str) -> String {
    let mut out = String::new();
    for ch in raw.trim().chars().flat_map(char::to_lowercase).take(28) {
        // Letters of any script, including the combining marks Hindi, Thai and others need.
        if ch.is_ascii_alphanumeric() || (!ch.is_ascii() && !is_separator(ch)) {
            out.push(ch);
        } else if !out.is_empty() && !out.ends_with('-') {
            out.push('-');
        }
    }
    out.trim_end_matches('-').to_owned()
}

/// Spaces and Unicode punctuation outside ASCII.
fn is_separator(ch: char) -> bool {
    ch.is_whitespace()
        || ch.is_control()
        || matches!(ch, '\u{a1}'..='\u{bf}' | '\u{2000}'..='\u{206f}' | '\u{3000}'..='\u{303f}' | '\u{ff00}'..='\u{ff0f}')
}

fn merge_labels(existing: &[String], incoming: &[String]) -> Vec<String> {
    let mut out = Vec::new();
    for l in existing.iter().chain(incoming.iter()) {
        let norm = normalize_label(l);
        if !norm.is_empty() && !out.contains(&norm) {
            out.push(norm);
        }
        if out.len() >= MAX_NOTE_LABELS {
            break;
        }
    }
    out
}

fn extract_content_labels(title: &str, body: &str, explicit: &[String]) -> Vec<String> {
    let mut out = Vec::new();
    for l in explicit {
        let norm = normalize_label(l);
        if !norm.is_empty() && !out.contains(&norm) {
            out.push(norm);
        }
        if out.len() >= MAX_NOTE_LABELS {
            return out;
        }
    }
    let combined = format!("{title} {}", truncate_chars(body, 320));
    let mut freq: HashMap<String, usize> = HashMap::new();
    for tok in tokenize_and_stem(&combined) {
        if tok.len() >= 3
            && !matches!(
                tok.as_str(),
                "not" | "never" | "avoid" | "use" | "new" | "one" | "two" | "set" | "get" | "run"
            )
        {
            *freq.entry(tok).or_insert(0) += 1;
        }
    }
    let mut ranked: Vec<(String, usize)> = freq.into_iter().collect();
    ranked.sort_by(|a, b| b.1.cmp(&a.1).then_with(|| a.0.cmp(&b.0)));
    for (tok, _) in ranked {
        let lbl = normalize_label(&tok);
        if lbl.len() >= 3 && !out.contains(&lbl) {
            out.push(lbl);
        }
        if out.len() >= MAX_NOTE_LABELS {
            break;
        }
    }
    out
}

fn push_unique_capped(list: &mut Vec<String>, item: String, max_len: usize) -> bool {
    if item.is_empty() || list.contains(&item) || list.len() >= max_len {
        return false;
    }
    list.push(item);
    true
}

fn normalize_hint_phrase(raw: &str) -> String {
    raw.split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .trim()
        .to_ascii_lowercase()
        .chars()
        .take(72)
        .collect()
}

fn normalize_hint_list(raw: &[String], max_len: usize) -> Vec<String> {
    let mut out = Vec::new();
    for item in raw {
        let norm = normalize_hint_phrase(item);
        if norm.len() >= 2 && !out.contains(&norm) {
            out.push(norm);
        }
        if out.len() >= max_len {
            break;
        }
    }
    out
}

fn merge_hint_list(existing: &[String], incoming: &[String], max_len: usize) -> Vec<String> {
    let mut out = Vec::new();
    for item in existing.iter().chain(incoming.iter()) {
        let norm = normalize_hint_phrase(item);
        if norm.len() >= 2 && !out.contains(&norm) {
            out.push(norm);
        }
        if out.len() >= max_len {
            break;
        }
    }
    out
}

fn normalize_id_list(raw: &[String], max_len: usize) -> Vec<String> {
    let mut out = Vec::new();
    for item in raw {
        let trimmed = item.trim();
        if !trimmed.is_empty() && !out.iter().any(|x| x == trimmed) {
            out.push(trimmed.to_owned());
        }
        if out.len() >= max_len {
            break;
        }
    }
    out
}

fn merge_link_union(general: &[String], specialized: &[String]) -> Vec<String> {
    let mut out = Vec::new();
    for item in general.iter().chain(specialized.iter()) {
        if !item.is_empty() && !out.contains(item) {
            out.push(item.clone());
        }
    }
    out
}

fn insert_scoped_link(note: &mut BrainNote, target_rel: String, scope: LinkScope) -> bool {
    if target_rel.is_empty() {
        return false;
    }
    let changed = match scope {
        LinkScope::General => {
            let added =
                push_unique_capped(&mut note.links_general, target_rel.clone(), MAX_NOTE_LINKS);
            if added {
                note.links_specialized.retain(|x| x != &target_rel);
            }
            added
        }
        LinkScope::Specialized => {
            if note.links_general.contains(&target_rel) {
                false
            } else {
                push_unique_capped(&mut note.links_specialized, target_rel, MAX_NOTE_LINKS)
            }
        }
    };
    if changed {
        note.links = merge_link_union(&note.links_general, &note.links_specialized);
    }
    changed
}

fn collect_seed_hint_terms(hints: &[String], labels: &[String], extra: &[String]) -> Vec<String> {
    let mut out = Vec::new();
    for item in hints.iter().chain(labels.iter()).chain(extra.iter()) {
        let norm = normalize_hint_phrase(item);
        if norm.len() >= 3 && !out.contains(&norm) {
            out.push(norm);
        }
        if out.len() >= 18 {
            break;
        }
    }
    out
}

/// Text reduced to what two notes must share to count as saying the same thing. Only case, spacing,
/// quoting and sentence punctuation are ignored: `C++`, `C#`, `> 5` and every script stay distinct.
fn normalize_cmp_text(text: &str) -> String {
    const WRAPPERS: [char; 9] = ['"', '\'', '`', '(', ')', '[', ']', '*', '_'];
    text.split_whitespace()
        .map(|w| {
            w.trim_matches(WRAPPERS)
                .trim_end_matches(['.', ',', ';', ':', '!', '?'])
                .trim_matches(WRAPPERS)
                .to_lowercase()
        })
        .filter(|w| !w.is_empty())
        .collect::<Vec<_>>()
        .join(" ")
}

/// Whether `text` already contains `part` as whole words.
fn contains_text(text: &str, part: &str) -> bool {
    let norm = normalize_cmp_text(part);
    if norm.is_empty() {
        return text.contains(part.trim());
    }
    format!(" {} ", normalize_cmp_text(text)).contains(&format!(" {norm} "))
}

/// Words the embedder cannot be trusted to tell apart: other scripts, and names or comparisons
/// that hinge on a symbol.
fn distinctive_tokens(title: &str) -> BTreeSet<String> {
    normalize_cmp_text(title)
        .split(' ')
        .filter(|w| {
            w.chars().any(|c| {
                (!c.is_ascii() && !is_separator(c))
                    || matches!(
                        c,
                        '+' | '#' | '<' | '>' | '=' | '%' | '$' | '@' | '&' | '|' | '~' | '^'
                    )
            })
        })
        .map(str::to_owned)
        .collect()
}

fn project_of(origin: Option<&NoteOrigin>) -> Option<&str> {
    origin?.project_hint.as_deref().filter(|p| !p.is_empty())
}

fn split_polarity(title: &str) -> (HashSet<String>, HashSet<String>) {
    let words: Vec<String> = title
        .split(|c: char| !c.is_ascii_alphanumeric())
        .filter(|w| !w.is_empty())
        .map(|w| w.to_ascii_lowercase())
        .collect();
    let mut pos = HashSet::new();
    let mut neg = HashSet::new();
    let mut negated = false;
    for w in words {
        if matches!(
            w.as_str(),
            "not" | "never" | "no" | "dont" | "don" | "avoid" | "disable" | "forbid" | "ban"
        ) {
            negated = true;
            continue;
        }
        if w.len() <= 2 || matches!(w.as_str(), "the" | "and" | "for" | "with" | "this" | "that") {
            continue;
        }
        if negated {
            neg.insert(w);
        } else {
            pos.insert(w);
        }
    }
    (pos, neg)
}

fn extract_numeric_tokens(text: &str) -> BTreeSet<String> {
    text.split(|c: char| !c.is_ascii_alphanumeric())
        .filter(|w| !w.is_empty() && w.chars().any(|c| c.is_ascii_digit()))
        .map(str::to_ascii_lowercase)
        .collect()
}

const FTS_STOP_WORDS: &[&str] = &[
    "what",
    "when",
    "where",
    "which",
    "who",
    "whom",
    "whose",
    "why",
    "how",
    "did",
    "does",
    "doing",
    "done",
    "was",
    "were",
    "is",
    "are",
    "am",
    "be",
    "been",
    "being",
    "have",
    "has",
    "had",
    "the",
    "and",
    "for",
    "with",
    "this",
    "that",
    "these",
    "those",
    "from",
    "into",
    "about",
    "your",
    "my",
    "our",
    "their",
    "his",
    "her",
    "its",
    "you",
    "me",
    "we",
    "they",
    "she",
    "he",
    "it",
    "to",
    "of",
    "in",
    "on",
    "at",
    "by",
    "as",
    "or",
    "an",
    "if",
    "so",
    "but",
    "not",
    "can",
    "could",
    "would",
    "should",
    "will",
    "just",
    "also",
    "very",
    "some",
    "any",
    "all",
    "more",
    "most",
    "than",
    "then",
    "there",
    "here",
    "said",
    "say",
    "told",
    "tell",
    "ask",
    "asked",
    "talk",
    "talked",
    "mention",
    "mentioned",
    "remember",
    "know",
];

fn build_fts_query(raw: &str) -> String {
    let raw_tokens: Vec<String> = raw
        .split(|c: char| !c.is_ascii_alphanumeric() && c != '_')
        .filter(|t| t.len() >= 2)
        .map(str::to_ascii_lowercase)
        .collect();
    let mut seen = HashSet::new();
    let mut content: Vec<String> = Vec::new();
    for tok in &raw_tokens {
        if FTS_STOP_WORDS.contains(&tok.as_str()) {
            continue;
        }
        if seen.insert(tok.clone()) {
            content.push(format!("\"{}\"*", tok.replace('"', "")));
        }
        if content.len() >= 18 {
            break;
        }
    }
    if content.is_empty() {
        let mut fallback_seen = HashSet::new();
        for tok in raw_tokens {
            if fallback_seen.insert(tok.clone()) {
                content.push(format!("\"{}\"*", tok.replace('"', "")));
            }
            if content.len() >= 18 {
                break;
            }
        }
    }
    content.join(" OR ")
}

fn normalize_rel_path(path: impl AsRef<Path>) -> String {
    path.as_ref()
        .to_string_lossy()
        .replace('\\', "/")
        .trim_start_matches("./")
        .trim_start_matches('/')
        .to_owned()
}

fn validate_sync_rel_path(raw: &str) -> Result<String> {
    let norm = normalize_rel_path(raw);
    if norm.is_empty()
        || !norm.ends_with(".md")
        || norm.contains("..")
        || norm.starts_with('/')
        || norm.contains('\0')
    {
        return Err(VigillError::Validation {
            field: "rel_path",
            reason: format!("invalid synced brain path `{raw}`"),
        });
    }
    let allowed_roots = [
        "core/",
        "episodes/",
        "latent/",
        "synaptic/",
        "temporal/",
        "decisions/",
        "dead-ends/",
        "facts/",
        "preferences/",
        "procedures/",
        "milestones/",
        "inbox/",
        "archive/",
    ];
    if !allowed_roots.iter().any(|r| norm.starts_with(r)) {
        return Err(VigillError::Validation {
            field: "rel_path",
            reason: format!("synced brain path outside allowed role folders: `{raw}`"),
        });
    }
    Ok(norm)
}

fn infer_kind_from_rel_path(rel_path: &str) -> BrainKind {
    let first = rel_path.split('/').next().unwrap_or("");
    match first {
        "core" => BrainKind::Core,
        "episodes" => BrainKind::Episodic,
        "latent" => BrainKind::Latent,
        "synaptic" => BrainKind::Synaptic,
        "temporal" => BrainKind::Temporal,
        "decisions" => BrainKind::Decision,
        "dead-ends" => BrainKind::DeadEnd,
        "preferences" => BrainKind::Preference,
        "procedures" => BrainKind::Procedure,
        "milestones" => BrainKind::Milestone,
        "inbox" => BrainKind::Inbox,
        _ => BrainKind::Fact,
    }
}

fn split_frontmatter(text: &str) -> (Option<&str>, &str) {
    let Some(after_open) = text.strip_prefix("---\n") else {
        return (None, text);
    };
    if let Some(body) = after_open.strip_prefix("---\n") {
        (Some(""), body)
    } else if let Some(pos) = after_open.find("\n---\n") {
        let yaml = &after_open[..pos];
        let body = &after_open[(pos + 5)..];
        (Some(yaml), body)
    } else if let Some(yaml) = after_open.strip_suffix("\n---") {
        (Some(yaml), "")
    } else {
        (None, text)
    }
}

fn needs_yaml_quotes(s: &str) -> bool {
    if s.is_empty() {
        return true;
    }
    let lower = s.to_ascii_lowercase();
    if matches!(
        lower.as_str(),
        "true" | "false" | "null" | "yes" | "no" | "on" | "off" | "~"
    ) {
        return true;
    }
    if s.parse::<f64>().is_ok() {
        return true;
    }
    s.starts_with(' ')
        || s.ends_with(' ')
        || s.contains(':')
        || s.contains('#')
        || s.contains('"')
        || s.contains('\'')
        || s.contains('\n')
        || s.contains('[')
        || s.contains(']')
        || s.contains('{')
        || s.contains('}')
        || s.contains(',')
        || s.starts_with('-')
        || s.starts_with('*')
        || s.starts_with('&')
        || s.starts_with('!')
        || s.starts_with('|')
        || s.starts_with('>')
        || s.starts_with('%')
        || s.starts_with('@')
        || s.starts_with('`')
}

fn yaml_quote(s: &str) -> String {
    if needs_yaml_quotes(s) {
        let escaped = s
            .replace('\\', "\\\\")
            .replace('"', "\\\"")
            .replace('\n', "\\n");
        format!("\"{escaped}\"")
    } else {
        s.to_owned()
    }
}

fn yaml_unquote(s: &str) -> String {
    let trimmed = s.trim();
    if trimmed.len() >= 2 && trimmed.starts_with('"') && trimmed.ends_with('"') {
        let inner = &trimmed[1..trimmed.len() - 1];
        let mut out = String::with_capacity(inner.len());
        let mut chars = inner.chars();
        while let Some(ch) = chars.next() {
            if ch == '\\' {
                match chars.next() {
                    Some('n') => out.push('\n'),
                    Some('"') => out.push('"'),
                    Some('\\') => out.push('\\'),
                    Some(other) => {
                        out.push('\\');
                        out.push(other);
                    }
                    None => out.push('\\'),
                }
            } else {
                out.push(ch);
            }
        }
        out
    } else if trimmed.len() >= 2 && trimmed.starts_with('\'') && trimmed.ends_with('\'') {
        trimmed[1..trimmed.len() - 1].replace("''", "'")
    } else {
        trimmed.to_owned()
    }
}

fn push_yaml_list(out: &mut String, key: &str, items: &[String]) {
    if items.is_empty() {
        out.push_str(&format!("{key}: []\n"));
    } else {
        let joined: Vec<String> = items.iter().map(|s| yaml_quote(s)).collect();
        out.push_str(&format!("{key}: [{}]\n", joined.join(", ")));
    }
}

fn parse_yaml_flow_list(raw: &str) -> Vec<String> {
    let trimmed = raw.trim();
    let inner = trimmed
        .strip_prefix('[')
        .and_then(|s| s.strip_suffix(']'))
        .unwrap_or(trimmed)
        .trim();
    if inner.is_empty() {
        return Vec::new();
    }
    let mut items = Vec::new();
    let mut current = String::new();
    let mut quote: Option<char> = None;
    let mut escaped = false;
    for ch in inner.chars() {
        if escaped {
            current.push(ch);
            escaped = false;
            continue;
        }
        if ch == '\\' && quote == Some('"') {
            current.push(ch);
            escaped = true;
            continue;
        }
        if let Some(q) = quote {
            current.push(ch);
            if ch == q {
                quote = None;
            }
        } else if ch == '"' || ch == '\'' {
            quote = Some(ch);
            current.push(ch);
        } else if ch == ',' {
            let v = yaml_unquote(&current);
            if !v.is_empty() {
                items.push(v);
            }
            current.clear();
        } else {
            current.push(ch);
        }
    }
    let last = yaml_unquote(&current);
    if !last.is_empty() {
        items.push(last);
    }
    items
}

fn summarize_first_line(text: &str, max_chars: usize) -> String {
    let line = text.lines().next().unwrap_or("").trim();
    truncate_chars(line, max_chars)
}

fn truncate_chars(text: &str, max: usize) -> String {
    let count = text.chars().count();
    if count <= max {
        text.to_owned()
    } else {
        let mut out: String = text.chars().take(max.saturating_sub(1)).collect();
        out.push('…');
        out
    }
}

fn resolve_store_entitlements(store_dir: &Path) -> (String, bool, Option<usize>) {
    let raw_plan = crate::cloud::load_cloud_session(store_dir)
        .ok()
        .flatten()
        .map(|s| s.plan)
        .unwrap_or_default();
    let trimmed = raw_plan.trim().to_ascii_lowercase();
    let plan = if trimmed.is_empty() || trimmed == "starter" {
        "free".to_owned()
    } else {
        trimmed
    };
    let cloud_sync = crate::cloud::plan_allows_cloud_sync(&plan);
    let cap = match std::env::var("VIGILL_MEMORY_CAP")
        .ok()
        .and_then(|v| v.trim().parse::<usize>().ok())
    {
        Some(0) => None,
        Some(n) => Some(n),
        None if cloud_sync => None,
        None => Some(STARTER_MAX_ACTIVE_MEMORIES),
    };
    (plan, cloud_sync, cap)
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    #[test]
    fn yaml_frontmatter_roundtrips_obsidian_lists_and_special_chars() {
        let raw = r#"---
id: "dec-special-123456"
kind: decision
title: "Use XChaCha20: ADK & #1 rule"
status: active
pinned: true
confidence: 0.90
labels:
  - crypto
  - adk-sync
links:
  - dead-ends/de-legacy-vault-abc123.md
created_at: "2026-12-24T10:00:00Z"
updated_at: "2026-12-24T10:00:00Z"
last_accessed_at: "2026-12-24T10:00:00Z"
access_count: 3
origin:
  device: "laptop"
  tool: claude-code
  project_hint: khipu
---

Keep plaintext off D1.
See [[de-legacy-vault-abc123]].
"#;

        let parsed = parse_brain_note(raw, "fallback", BrainKind::Fact).expect("parse");
        assert_eq!(parsed.id, "dec-special-123456");
        assert_eq!(parsed.kind, BrainKind::Decision);
        assert_eq!(parsed.title, "Use XChaCha20: ADK & #1 rule");
        assert!(parsed.pinned);
        assert_eq!(parsed.labels, vec!["crypto", "adk-sync"]);
        assert_eq!(parsed.links, vec!["dead-ends/de-legacy-vault-abc123.md"]);
        assert_eq!(
            parsed
                .origin
                .as_ref()
                .and_then(|o| o.project_hint.as_deref()),
            Some("khipu")
        );
        assert!(parsed.body.contains("[[de-legacy-vault-abc123]]"));

        let dumped = serialize_brain_note(&parsed);
        let reparsed = parse_brain_note(&dumped, "fallback", BrainKind::Fact).expect("reparse");
        assert_eq!(reparsed.title, parsed.title);
        assert_eq!(reparsed.labels, parsed.labels);
        assert_eq!(reparsed.links, parsed.links);
        assert_eq!(reparsed.body, parsed.body);
    }

    #[test]
    fn jit_save_scrubs_labels_corroborates_links_and_supersedes() {
        let dir = tempdir().expect("store");
        let mut brain = BrainStore::open(dir.path()).expect("open brain");

        // Secret scrubbing on save
        let first = brain
            .save(SaveNoteInput {
                kind: BrainKind::Decision,
                title: "Use PostgreSQL port 5432 for billing".to_owned(),
                body: "Verified locally. token=sk-live-1234567890abcdefghijklmnop".to_owned(),
                labels: vec!["billing".to_owned()],
                origin: Some(NoteOrigin {
                    device: Some("dev-a".to_owned()),
                    tool: Some("claude-code".to_owned()),
                    project_hint: Some("payments".to_owned()),
                    branch_hint: None,
                }),
                ..Default::default()
            })
            .expect("save first");
        let first_note = first.note().clone();
        assert!(!first_note.body.contains("sk-live-1234567890"));
        assert!(first_note.body.contains("[REDACTED:api-secret-key]"));
        assert_eq!(brain.telemetry_counts().secrets_scrubbed, 1);

        // Near duplicate corroborates instead of multiplying files
        let dup = brain
            .save(SaveNoteInput {
                kind: BrainKind::Decision,
                title: "Use PostgreSQL port 5432 for billing".to_owned(),
                body: "Confirmed in staging as well.".to_owned(),
                ..Default::default()
            })
            .expect("save dup");
        assert!(matches!(dup, SaveOutcome::Corroborated(_)));
        assert_eq!(dup.note().id, first_note.id);
        assert!(dup.note().body.contains("Confirmed in staging"));

        // Numeric difference (5433) must NOT collapse into 5432
        let port_5433 = brain
            .save(SaveNoteInput {
                kind: BrainKind::Decision,
                title: "Use PostgreSQL port 5433 for billing".to_owned(),
                body: "Replica port for analytics reads.".to_owned(),
                ..Default::default()
            })
            .expect("save 5433");
        assert!(matches!(port_5433, SaveOutcome::Created(_)));
        assert!(port_5433.note().links.contains(&first_note.rel_path()));

        // Polarity difference must NOT collapse into original
        let negated = brain
            .save(SaveNoteInput {
                kind: BrainKind::Decision,
                title: "Do not use PostgreSQL port 5432 for billing".to_owned(),
                body: "Moved to managed pooler.".to_owned(),
                supersedes: vec![first_note.id.clone()],
                ..Default::default()
            })
            .expect("save negated");
        assert!(matches!(negated, SaveOutcome::Created(_)));
        let old_after = brain.read_note_by_ref(&first_note.id).expect("read old");
        assert_eq!(old_after.status, NoteStatus::Superseded);
        assert!(old_after.rel_path().starts_with("archive/"));

        let map = brain.map().expect("map");
        assert!(map.index_yaml.len() <= MAX_INDEX_YAML_BYTES);
        assert_eq!(map.archive_count, 1);
    }

    #[test]
    fn jit_read_bumps_lru_soft_boosts_project_and_cools_unused() {
        let dir = tempdir().expect("store");
        let mut brain = BrainStore::open(dir.path()).expect("open");

        let alpha = brain
            .save(SaveNoteInput {
                kind: BrainKind::Fact,
                title: "Webhook retry backoff uses exponential jitter".to_owned(),
                body: "Prevents synchronized thundering herds hitting Stripe invoice endpoints."
                    .to_owned(),
                origin: Some(NoteOrigin {
                    project_hint: Some("alpha".to_owned()),
                    ..Default::default()
                }),
                ..Default::default()
            })
            .expect("alpha")
            .note()
            .clone();

        let beta = brain
            .save(SaveNoteInput {
                kind: BrainKind::Fact,
                title: "Webhook retry backoff caps ceiling at 60 seconds".to_owned(),
                body: "Queue worker enforces maximum delay before moving payloads to dead letter storage.".to_owned(),
                origin: Some(NoteOrigin {
                    project_hint: Some("beta".to_owned()),
                    ..Default::default()
                }),
                ..Default::default()
            })
            .expect("beta")
            .note()
            .clone();

        // Both visible regardless of project_hint; beta gets soft boost
        let hits = brain
            .find(&FindQuery {
                query: "webhook retry backoff".to_owned(),
                project_hint: Some("beta".to_owned()),
                limit: 10,
                ..Default::default()
            })
            .expect("find");
        assert_eq!(hits.len(), 2);
        assert_eq!(hits[0].note.id, beta.id);

        let opened = brain.open_note(&alpha.id).expect("open alpha");
        assert_eq!(opened.note.access_count, 2);

        // Knowledge stays however long it goes unread; a raw capture does not.
        let capture = brain
            .save(SaveNoteInput {
                kind: BrainKind::Inbox,
                title: "Flaky DNS lookup seen once".to_owned(),
                body: "Integration startup stalled resolving the broker host.".to_owned(),
                ..Default::default()
            })
            .expect("capture")
            .note()
            .clone();
        let future = Utc::now() + Duration::days(60);
        let rep = brain.jit_maintain(future).expect("maintain");
        assert_eq!(rep.cooled_to_archive, 1);
        assert_eq!(
            brain.read_note_by_ref(&capture.id).expect("capture").status,
            NoteStatus::Cold
        );
        assert_eq!(
            brain.read_note_by_ref(&beta.id).expect("beta").status,
            NoteStatus::Active
        );
        assert_eq!(
            brain.read_note_by_ref(&alpha.id).expect("alpha").status,
            NoteStatus::Active
        );
    }

    #[test]
    fn dual_scope_hints_scoped_links_temporal_lifecycle_and_evolution_roundtrip() {
        let dir = tempdir().expect("store");
        let mut brain = BrainStore::open(dir.path()).expect("open");

        let core = brain
            .save(SaveNoteInput {
                kind: BrainKind::Core,
                title: "Exponential backoff on rate-limited token refreshes".to_owned(),
                body: "Always add jittered backoff when auth endpoints return 429.".to_owned(),
                open_to_general: vec![
                    "rate-limit backoff on auth refresh".to_owned(),
                    "daemon polling retry jitter".to_owned(),
                ],
                open_to_specialized: vec!["vigill watch auth loop".to_owned()],
                pinned: true,
                confidence: Some(0.95),
                ..Default::default()
            })
            .expect("save core")
            .note()
            .clone();

        let past_due = Utc::now() - Duration::days(2);
        let temp = brain
            .save(SaveNoteInput {
                kind: BrainKind::Temporal,
                title: "Staging gateway uses temporary 5 req/min cap".to_owned(),
                body: "Will be raised after load testing finishes.".to_owned(),
                valid_from: Some(Utc::now() - Duration::days(10)),
                valid_until: Some(past_due),
                open_to_specialized: vec!["staging gateway rate cap".to_owned()],
                ..Default::default()
            })
            .expect("save temporal")
            .note()
            .clone();

        let lat = brain
            .save(SaveNoteInput {
                kind: BrainKind::Latent,
                title: "Retry storms might share root cause across sync clients".to_owned(),
                body: "Tentative pattern observed in one session.".to_owned(),
                open_to_general: vec!["rate-limit backoff on auth refresh".to_owned()],
                links_general: vec![core.rel_path()],
                links_specialized: vec![temp.rel_path()],
                evidence: vec![core.id.clone()],
                confidence: Some(0.65),
                ..Default::default()
            })
            .expect("save latent")
            .note()
            .clone();

        // YAML round-trip preserves flat Obsidian properties cleanly
        let raw = serialize_brain_note(&lat);
        let reparsed = parse_brain_note(&raw, "fb", BrainKind::Fact).expect("reparse");
        assert_eq!(reparsed.kind, BrainKind::Latent);
        assert_eq!(reparsed.open_to_general, lat.open_to_general);
        assert_eq!(reparsed.links_general, vec![core.rel_path()]);
        assert_eq!(reparsed.links_specialized, vec![temp.rel_path()]);
        assert_eq!(reparsed.evidence, vec![core.id.clone()]);

        // `open_note` returns scoped_links
        let opened = brain.open_note(&lat.id).expect("open latent");
        assert!(
            opened
                .scoped_links
                .iter()
                .any(|l| l.target == core.rel_path() && l.scope == LinkScope::General)
        );
        assert!(
            opened
                .scoped_links
                .iter()
                .any(|l| l.target == temp.rel_path() && l.scope == LinkScope::Specialized)
        );

        // Hot Hint Index resolves neighborhood via general hint + expired temporal
        let nb = brain
            .resolve_hint_neighborhood(&lat, 12)
            .expect("resolve neighborhood");
        assert!(
            nb.general_matches.iter().any(|n| n.id == core.id)
                || nb.pointer_neighbors.iter().any(|n| n.id == core.id)
        );
        assert!(nb.temporal_candidates.iter().any(|n| n.id == temp.id));
        assert!(brain.brain_dir().join(HINTS_YAML_FILE).exists());

        // `evolve_note` refuses pinned `core`, allows graduating `latent -> synaptic`
        assert!(
            brain
                .evolve_note(
                    &core.id,
                    EvolveNoteInput {
                        append_body: "Should fail".to_owned(),
                        ..Default::default()
                    }
                )
                .is_err()
        );

        let evolved = brain
            .evolve_note(
                &lat.id,
                EvolveNoteInput {
                    new_kind: Some(BrainKind::Synaptic),
                    append_body: "Confirmed in a second client session.".to_owned(),
                    confidence: Some(0.88),
                    add_open_to_general: vec!["cross-client retry coordination".to_owned()],
                    evidence: vec![temp.id.clone()],
                    ..Default::default()
                },
            )
            .expect("evolve");
        assert_eq!(evolved.kind, BrainKind::Synaptic);
        assert!(evolved.rel_path().starts_with("synaptic/"));
        assert!(evolved.body.contains("## Evolution ("));
        assert!(!brain.brain_dir().join(lat.rel_path()).exists());
    }

    /// What the index holds for one note: its path, body, opens and whether its graph vector is kept.
    fn indexed(brain: &BrainStore, id: &str) -> Option<(String, String, u64, bool)> {
        brain
            .db
            .query_row(
                "SELECT n.rel_path, f.body, n.access_count, v.graph_vector != v.vector
                 FROM notes n JOIN notes_fts f ON f.id = n.id JOIN note_vectors v ON v.id = n.id
                 WHERE n.id = ?1",
                [id],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
            )
            .optional()
            .expect("query")
    }

    #[test]
    fn changed_files_are_indexed_without_touching_other_notes() {
        let dir = tempfile::tempdir().expect("dir");
        let mut brain = BrainStore::open(dir.path()).expect("open");
        let mut ids = Vec::new();
        for (title, body) in [
            ("Payments use Stripe", "Stripe retries webhooks."),
            ("Search uses SQLite", "SQLite stores the index."),
            ("Deploys run at noon", "Deploys need two reviewers."),
        ] {
            let saved = brain
                .save(SaveNoteInput {
                    kind: BrainKind::Fact,
                    title: title.to_owned(),
                    body: body.to_owned(),
                    ..Default::default()
                })
                .expect("save");
            ids.push(saved.note().id.clone());
        }
        // Give the first note a graph vector of its own and a mark on the second one's index row.
        brain
            .db
            .execute_batch(&format!(
                "UPDATE note_vectors SET graph_vector = zeroblob(length(vector)) WHERE id = '{}';
                 UPDATE notes SET access_count = 7 WHERE id IN ('{}', '{}');
                 UPDATE notes_fts SET body = 'marker' WHERE id = '{}';",
                ids[0], ids[0], ids[2], ids[1]
            ))
            .expect("mark");
        let file = |brain: &BrainStore, id: &str| {
            brain.brain_dir.join(indexed(brain, id).expect("indexed").0)
        };

        // The event for Vigill's own save: nothing about the note is lost.
        let own = file(&brain, &ids[0]);
        brain.sync_changed_files([&own]).expect("own save");
        let (_, body, opens, graph_kept) = indexed(&brain, &ids[0]).expect("first");
        assert!(body.contains("Stripe retries"));
        assert_eq!((opens, graph_kept), (7, true));

        // An edit made in Obsidian.
        let text = fs::read_to_string(&own).expect("read");
        fs::write(&own, text.replace("Stripe retries", "Paddle retries")).expect("edit");
        brain.sync_changed_files([&own]).expect("edit");
        assert!(
            indexed(&brain, &ids[0])
                .expect("first")
                .1
                .contains("Paddle")
        );

        // A move keeps the note and its opens.
        let from = file(&brain, &ids[2]);
        let to = brain.brain_dir.join("facts/moved-by-hand.md");
        fs::rename(&from, &to).expect("move");
        brain.sync_changed_files([&from, &to]).expect("move");
        let (rel, _, opens, _) = indexed(&brain, &ids[2]).expect("third");
        assert_eq!((rel.as_str(), opens), ("facts/moved-by-hand.md", 7));

        fs::remove_file(&own).expect("delete");
        brain.sync_changed_files([&own]).expect("delete");
        assert_eq!(indexed(&brain, &ids[0]), None);

        assert_eq!(indexed(&brain, &ids[1]).expect("second").1, "marker");
    }

    #[test]
    fn a_copied_note_is_indexed_next_to_the_original() {
        let dir = tempfile::tempdir().expect("dir");
        let mut brain = BrainStore::open(dir.path()).expect("open");
        let saved = brain
            .save(SaveNoteInput {
                kind: BrainKind::Fact,
                title: "Payments use Stripe".to_owned(),
                body: "Stripe retries webhooks.".to_owned(),
                ..Default::default()
            })
            .expect("save");
        let original = brain.brain_dir.join(saved.note().rel_path());
        let copy = brain.brain_dir.join("facts/a-copy.md");
        fs::copy(&original, &copy).expect("copy");
        brain.sync_changed_files([&copy]).expect("sync");
        let notes: i64 = brain
            .db
            .query_row("SELECT COUNT(*) FROM notes", [], |r| r.get(0))
            .expect("count");
        assert_eq!(notes, 2);
    }

    #[test]
    fn removing_a_notes_hints_uses_an_index() {
        let dir = tempfile::tempdir().expect("dir");
        let brain = BrainStore::open(dir.path()).expect("open");
        let plan: String = brain
            .db
            .query_row(
                "EXPLAIN QUERY PLAN DELETE FROM brain_hints WHERE note_id = 'x'",
                [],
                |r| r.get(3),
            )
            .expect("plan");
        assert!(plan.contains("idx_brain_hints_note"), "{plan}");
    }

    #[test]
    fn a_full_plan_does_not_read_the_same_transcript_forever() {
        let dir = tempfile::tempdir().expect("dir");
        let mut brain = BrainStore::open(dir.path()).expect("open");
        brain.memory_cap = Some(0);
        let transcript = dir.path().join("session.jsonl");
        let line = |role: &str, content: &str| {
            format!(
                "{{\"type\":\"{role}\",\"message\":{{\"role\":\"{role}\",\"content\":{content}}}}}\n"
            )
        };
        let failure =
            r#"[{"type":"tool_result","is_error":true,"content":"postgres port 5432 is closed"}]"#;
        let text = line("user", failure)
            + &line(
                "user",
                r#""Please remember that payments use the zebra database""#,
            );
        fs::write(&transcript, &text).expect("write");

        let read = |brain: &mut BrainStore| {
            crate::tap::ingest_transcript_to_brain(
                brain,
                &transcript,
                crate::HarnessKind::ClaudeCode,
                None,
            )
            .expect("ingest")
            .lines_scanned
        };
        assert_eq!(read(&mut brain), 2);
        assert_eq!(read(&mut brain), 0);
    }
}
