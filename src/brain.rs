//! Atomic Markdown + YAML frontmatter file brain (`~/.vigill/brain/`) with JIT-on-write
//! scrubbing/labeling/dedupe/linking, JIT-on-read LRU strengthening, passive cold archival,
//! and a disposable SQLite FTS5 + semantic vector accelerator.
//!
//! Files are natively readable and editable in Obsidian and VS Code with strict deterministic
//! YAML frontmatter and zero repo/branch/vault silos.

use crate::embed::{decode_embedding, embed_text, encode_embedding, tokenize_and_stem};
use crate::error::{Result, VigillError};
use crate::security::{DlpPolicy, OperatorKey, PqcKeyPair, SecretScrubber, append_audit_event};
use chrono::{DateTime, Duration, Utc};
use rusqlite::{Connection, OptionalExtension, params};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet};
use std::fmt;
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::str::FromStr;

/// Maximum byte size of auto-generated `_index.yaml`.
pub const MAX_INDEX_YAML_BYTES: usize = 2048;

/// Maximum content labels persisted on a single brain note.
pub const MAX_NOTE_LABELS: usize = 8;

/// Maximum outgoing `links:` persisted on a single brain note.
pub const MAX_NOTE_LINKS: usize = 8;

/// Active idle days before a non-pinned note with `access_count <= 1` cools to `archive/`.
pub const COLD_IDLE_DAYS: i64 = 45;

/// Active idle days before an unprocessed `inbox/` note cools to `archive/`.
pub const INBOX_COLD_IDLE_DAYS: i64 = 14;

const BRAIN_DIR_NAME: &str = "brain";
const INDEX_YAML_FILE: &str = "_index.yaml";
const INDEX_DB_FILE: &str = "brain_index.sqlite";
const LOCAL_WIP_FILE: &str = "local_wip.md";
const OPERATOR_KEY_FILE: &str = "key.ed25519";
const PQC_KEY_FILE: &str = "key.mlkem768";
const DLP_POLICY_FILE: &str = "dlp_policy.json";
const AUDIT_LOG_FILE: &str = "audit.jsonl";
const RRF_K: f64 = 60.0;
const NEAR_DUPE_SIM_THRESHOLD: f32 = 0.84;
const AUTO_LINK_SIM_THRESHOLD: f32 = 0.35;

/// Shallow semantic role folder inside `~/.vigill/brain/`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum BrainKind {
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
    pub const ALL: [Self; 7] = [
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
            "decision" | "decisions" | "dec" => Ok(Self::Decision),
            "dead-end" | "dead_end" | "dead-ends" | "deadend" | "de" => Ok(Self::DeadEnd),
            "fact" | "facts" => Ok(Self::Fact),
            "preference" | "preferences" | "pref" | "rule" => Ok(Self::Preference),
            "procedure" | "procedures" | "proc" | "runbook" => Ok(Self::Procedure),
            "milestone" | "milestones" | "episode" | "ms" => Ok(Self::Milestone),
            "inbox" | "inb" | "note" => Ok(Self::Inbox),
            other => Err(VigillError::Validation {
                field: "kind",
                reason: format!(
                    "unknown brain kind `{other}` (expected decision, dead-end, fact, preference, procedure, milestone, or inbox)"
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
    /// Relative paths inside `brain/` to related 1-hop notes (max 8).
    pub links: Vec<String>,
    /// Note IDs or relative paths superseded by this note.
    pub supersedes: Vec<String>,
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
}

impl BrainNote {
    /// Computes the canonical relative path inside `brain/` for this note's current status and kind.
    #[must_use]
    pub fn rel_path(&self) -> String {
        if self.status == NoteStatus::Active {
            format!("{}/{}.md", self.kind.folder(), self.id)
        } else {
            format!("archive/{}.md", self.id)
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
    /// Optional explicit note IDs or relative paths to link.
    pub links: Vec<String>,
    /// Optional explicit note IDs or relative paths superseded by this note.
    pub supersedes: Vec<String>,
    /// Whether to pin the note immediately.
    pub pinned: bool,
    /// Initial confidence score (defaults to `0.75` if `None`).
    pub confidence: Option<f32>,
    /// Optional attribution metadata.
    pub origin: Option<NoteOrigin>,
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
            links: Vec::new(),
            supersedes: Vec::new(),
            pinned: false,
            confidence: None,
            origin: None,
            force_override_pinned: false,
        }
    }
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
    /// Pinned note summaries.
    pub pinned: Vec<BrainNoteSummary>,
    /// Recently updated active note summaries.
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
    /// Incoming 1-hop backlink summaries from other notes linking here.
    pub backlinks: Vec<BrainNoteSummary>,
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
    /// Human-readable reason(s) this note matched (e.g. `["fts", "label", "semantic"]`).
    pub match_reasons: Vec<String>,
}

/// Maintenance statistics returned by [`BrainStore::jit_maintain`].
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct JitMaintainReport {
    /// Notes passively cooled from active folders into `archive/`.
    pub cooled_to_archive: usize,
    /// Inbox notes cooled into `archive/`.
    pub inbox_cooled: usize,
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

        let db_path = store_dir.join(INDEX_DB_FILE);
        let db = Connection::open(&db_path)?;
        db.execute_batch(
            "PRAGMA journal_mode = WAL;
             PRAGMA synchronous = NORMAL;
             PRAGMA busy_timeout = 5000;",
        )?;
        init_schema(&db)?;

        let mut store = Self {
            store_dir: store_dir.to_path_buf(),
            brain_dir,
            db,
            operator_key,
            pqc_key,
            dlp_policy,
        };

        let existing_count: i64 = store
            .db
            .query_row("SELECT COUNT(*) FROM notes", [], |r| r.get(0))
            .unwrap_or(0);
        if existing_count == 0 {
            let _ = store.rebuild_index()?;
        } else if !store.brain_dir.join(INDEX_YAML_FILE).exists() {
            store.refresh_index_yaml()?;
        }

        Ok(store)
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

    /// Rebuilds the disposable SQLite FTS5 + semantic vector index from all `.md` files in `brain/`.
    ///
    /// # Errors
    ///
    /// Returns [`VigillError`] on filesystem or SQLite failure.
    pub fn rebuild_index(&mut self) -> Result<BrainRebuildReport> {
        ensure_brain_dirs(&self.brain_dir)?;
        let files = collect_markdown_files(&self.brain_dir);

        let tx = self.db.transaction()?;
        tx.execute("DELETE FROM notes", [])?;
        tx.execute("DELETE FROM notes_fts", [])?;
        tx.execute("DELETE FROM note_vectors", [])?;

        let mut report = BrainRebuildReport::default();
        for path in files {
            let Ok(raw) = fs::read_to_string(&path) else {
                report.files_skipped += 1;
                continue;
            };
            let rel_path = path
                .strip_prefix(&self.brain_dir)
                .map(normalize_rel_path)
                .unwrap_or_default();
            let fallback_id = path
                .file_stem()
                .and_then(|s| s.to_str())
                .unwrap_or("note")
                .to_owned();
            let fallback_kind = infer_kind_from_rel_path(&rel_path);
            let Ok(mut note) = parse_brain_note(&raw, &fallback_id, fallback_kind) else {
                report.files_skipped += 1;
                continue;
            };
            if rel_path.starts_with("archive/") && note.status == NoteStatus::Active {
                note.status = NoteStatus::Cold;
            }
            let effective_rel = if rel_path.is_empty() {
                note.rel_path()
            } else {
                rel_path
            };
            upsert_note_tx(&tx, &note, &effective_rel)?;
            report.notes_indexed += 1;
        }
        tx.commit()?;

        self.refresh_index_yaml()?;
        Ok(report)
    }

    /// Saves a new atomic memory note with full JIT-on-write processing:
    /// secret scrubbing, content labeling, polarity/numeric-safe duplicate corroboration,
    /// top 1-hop auto-linking, explicit `supersedes:` archival, SQLite indexing, and `_index.yaml` refresh.
    ///
    /// # Errors
    ///
    /// Returns [`VigillError`] on validation, filesystem, or SQLite failure.
    pub fn save(&mut self, input: SaveNoteInput) -> Result<SaveOutcome> {
        let now = Utc::now();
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

        let labels = extract_content_labels(&title, &body, &input.labels);
        let confidence = input.confidence.unwrap_or(0.75).clamp(0.0, 1.0);
        let explicit_supersedes: Vec<String> = input
            .supersedes
            .iter()
            .map(|s| s.trim().to_owned())
            .filter(|s| !s.is_empty())
            .collect();

        // 1. Check active notes of the same kind for exact or polarity/numeric-safe near duplicates.
        if explicit_supersedes.is_empty() && input.kind != BrainKind::Milestone {
            let candidate_vec = embed_text(&format!("{title}\n{body}"));
            let norm_title = normalize_cmp_text(&title);
            let (cand_pos, cand_neg) = split_polarity(&title);
            let cand_nums = extract_numeric_tokens(&title);
            let active_same_kind =
                self.list_notes_filtered(Some(input.kind), Some(NoteStatus::Active), 200)?;

            for mut existing in active_same_kind {
                let exact = normalize_cmp_text(&existing.title) == norm_title;
                let near = if exact {
                    true
                } else {
                    let ev = embed_text(&format!("{}\n{}", existing.title, existing.body));
                    let sim = crate::embed::cosine_similarity(&candidate_vec, &ev);
                    if sim < NEAR_DUPE_SIM_THRESHOLD {
                        false
                    } else {
                        let (epos, eneg) = split_polarity(&existing.title);
                        let enums = extract_numeric_tokens(&existing.title);
                        let polarity_conflict =
                            !eneg.is_disjoint(&cand_pos) || !cand_neg.is_disjoint(&epos);
                        let numbers_conflict =
                            !enums.is_empty() && !cand_nums.is_empty() && enums != cand_nums;
                        !polarity_conflict && !numbers_conflict
                    }
                };

                if exact || near {
                    existing.labels = merge_labels(&existing.labels, &labels);
                    if input.pinned {
                        existing.pinned = true;
                    }
                    let trimmed_body = body.trim();
                    if !trimmed_body.is_empty()
                        && !existing.body.contains(trimmed_body)
                        && !normalize_cmp_text(&existing.body)
                            .contains(&normalize_cmp_text(trimmed_body))
                    {
                        if !existing.body.trim().is_empty() {
                            existing.body.push_str("\n\n");
                        }
                        existing.body.push_str(trimmed_body);
                    }
                    for raw_link in &input.links {
                        if let Ok(resolved) = self.resolve_note_rel_path(raw_link)
                            && resolved != existing.rel_path()
                        {
                            push_unique_capped(&mut existing.links, resolved, MAX_NOTE_LINKS);
                        }
                    }
                    existing.confidence = existing.confidence.max(confidence).min(1.0);
                    existing.confidence = (existing.confidence + 0.05).min(1.0);
                    existing.updated_at = now;
                    existing.last_accessed_at = now;
                    existing.access_count = existing.access_count.saturating_add(1);
                    if existing.origin.is_none() && input.origin.is_some() {
                        existing.origin = input.origin.filter(|o| !o.is_empty());
                    }

                    self.write_and_index_note(&existing)?;
                    self.refresh_index_yaml()?;
                    return Ok(SaveOutcome::Corroborated(existing));
                }
            }
        }

        // 2. Mint immutable note ID and construct new note.
        let id = mint_note_id(input.kind, &title, &body, now);
        let origin = input.origin.filter(|o| !o.is_empty());
        let mut links: Vec<String> = Vec::new();
        for raw_link in &input.links {
            if let Ok(resolved) = self.resolve_note_rel_path(raw_link) {
                push_unique_capped(&mut links, resolved, MAX_NOTE_LINKS);
            }
        }

        let mut note = BrainNote {
            id: id.clone(),
            kind: input.kind,
            title,
            status: NoteStatus::Active,
            pinned: input.pinned,
            confidence,
            labels,
            links,
            supersedes: explicit_supersedes.clone(),
            created_at: now,
            updated_at: now,
            last_accessed_at: now,
            access_count: 1,
            origin,
            body,
        };
        let new_rel = note.rel_path();

        // 3. Auto-wire top 1-hop neighbor links across active non-inbox notes.
        let mut linked_neighbor_ids: Vec<String> = Vec::new();
        if note.kind != BrainKind::Inbox {
            let note_vec = embed_text(&format!("{}\n{}", note.title, note.body));
            let label_set: HashSet<&str> = note.labels.iter().map(String::as_str).collect();
            let active_all = self.list_notes_filtered(None, Some(NoteStatus::Active), 250)?;
            let mut scored: Vec<(f32, BrainNote)> = Vec::new();
            for cand in active_all {
                if cand.id == note.id || cand.kind == BrainKind::Inbox {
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
                let cand_vec = embed_text(&format!("{}\n{}", cand.title, cand.body));
                let sim = crate::embed::cosine_similarity(&note_vec, &cand_vec);
                let combo = sim + (shared_labels as f32) * 0.14;
                if sim >= AUTO_LINK_SIM_THRESHOLD || shared_labels >= 2 {
                    scored.push((combo, cand));
                }
            }
            scored.sort_by(|a, b| b.0.total_cmp(&a.0));
            for (_, mut neighbor) in scored.into_iter().take(3) {
                let n_rel = neighbor.rel_path();
                if note.links.len() < MAX_NOTE_LINKS && !note.links.contains(&n_rel) {
                    note.links.push(n_rel);
                    if neighbor.links.len() < MAX_NOTE_LINKS && !neighbor.links.contains(&new_rel) {
                        neighbor.links.push(new_rel.clone());
                        neighbor.updated_at = now;
                        self.write_and_index_note(&neighbor)?;
                        linked_neighbor_ids.push(neighbor.id);
                    }
                }
            }
        }
        let _ = linked_neighbor_ids;

        // 4. Persist new note first so superseding is never destructive if disk write fails.
        self.write_and_index_note(&note)?;

        // 5. Apply explicit `supersedes:` targets (protecting pinned notes unless overridden).
        for target in &explicit_supersedes {
            if let Ok(mut old) = self.read_note_by_ref(target) {
                if old.id == note.id || old.status != NoteStatus::Active {
                    continue;
                }
                if old.pinned && !input.force_override_pinned {
                    continue;
                }
                let old_rel = old.rel_path();
                old.status = NoteStatus::Superseded;
                old.updated_at = now;
                self.move_and_index_note(&old, &old_rel)?;
            }
        }

        let _ = append_audit_event(
            &self.store_dir.join(AUDIT_LOG_FILE),
            "note_saved",
            &format!("{} ({})", note.id, note.kind),
        );
        self.refresh_index_yaml()?;
        Ok(SaveOutcome::Created(note))
    }

    /// Returns the compact Level 0 brain map (`_index.yaml`, folder counts, labels, pinned, recent, local WIP).
    ///
    /// # Errors
    ///
    /// Returns [`VigillError`] on filesystem or SQLite failure.
    pub fn map(&self) -> Result<BrainMap> {
        let index_path = self.brain_dir.join(INDEX_YAML_FILE);
        let index_yaml = if index_path.exists() {
            fs::read_to_string(&index_path)?
        } else {
            self.render_index_yaml()?
        };

        let all_notes = self.list_notes_filtered(None, None, 1000)?;
        let mut folder_counts: BTreeMap<String, usize> = BTreeMap::new();
        for kind in BrainKind::ALL {
            folder_counts.insert(kind.folder().to_owned(), 0);
        }
        let mut archive_count = 0usize;
        let mut label_freq: HashMap<String, usize> = HashMap::new();
        let mut pinned = Vec::new();
        let mut active = Vec::new();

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
                if note.kind != BrainKind::Inbox {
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
        let recent: Vec<BrainNoteSummary> = active.into_iter().take(8).collect();

        let total_active: usize = folder_counts.values().sum();
        let total_all = total_active + archive_count;
        let local_wip = self.load_local_wip()?;

        Ok(BrainMap {
            index_yaml,
            folder_counts,
            archive_count,
            top_labels,
            pinned,
            recent,
            local_wip,
            total_active,
            total_all,
            cloud_sync_status: None,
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
        note.last_accessed_at = Utc::now();
        note.access_count = note.access_count.saturating_add(1);
        self.write_and_index_note(&note)?;

        let rel_path = note.rel_path();
        let mut linked_neighbors = Vec::new();
        for link in &note.links {
            if let Ok(target) = self.read_note_by_ref(link) {
                linked_neighbors.push(note_to_summary(&target));
            }
        }

        let all_notes = self.list_notes_filtered(None, None, 1000)?;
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
            backlinks,
        })
    }

    /// Searches notes via hybrid FTS5 BM25 + label overlap + 256d embedding RRF (`k = 60`),
    /// applying only a soft `+10%` boost when `origin.project_hint` matches (never a wall).
    ///
    /// # Errors
    ///
    /// Returns [`VigillError`] on SQLite or parsing failure.
    pub fn find(&mut self, req: &FindQuery) -> Result<Vec<BrainSearchHit>> {
        let limit = req.limit.clamp(1, 200);
        let q_trimmed = req.query.trim();
        let temporal = crate::ledger::parse_temporal_query(q_trimmed, Utc::now());
        let search_archive = req.include_archive
            || temporal.historical_intent
            || matches!(req.status, Some(NoteStatus::Cold | NoteStatus::Superseded));

        let all_notes = self.list_notes_filtered(req.kind, req.status, 1000)?;
        let candidates: Vec<BrainNote> = all_notes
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
                if let Some(after) = temporal.start
                    && n.updated_at < after
                {
                    return false;
                }
                if let Some(before) = temporal.end
                    && n.updated_at > before
                {
                    return false;
                }
                true
            })
            .collect();

        if candidates.is_empty() {
            return Ok(Vec::new());
        }

        self.bump_counter("recalls_total", 1)?;

        let clean_q = q_trimmed;
        if clean_q.is_empty() {
            let mut sorted = candidates;
            sorted.sort_by(|a, b| {
                b.pinned
                    .cmp(&a.pinned)
                    .then_with(|| b.updated_at.cmp(&a.updated_at))
            });
            return Ok(sorted
                .into_iter()
                .take(limit)
                .map(|n| BrainSearchHit {
                    note: note_to_summary(&n),
                    score: if n.pinned { 1.1 } else { 1.0 },
                    match_reasons: vec!["recent".to_owned()],
                })
                .collect());
        }

        let by_id: HashMap<String, BrainNote> = candidates
            .iter()
            .map(|n| (n.id.clone(), n.clone()))
            .collect();
        let mut scores: HashMap<String, f64> = HashMap::new();
        let mut reasons: HashMap<String, BTreeSet<String>> = HashMap::new();

        // 1. FTS5 lexical ranking
        let fts_query = build_fts_query(clean_q);
        if !fts_query.is_empty() {
            let mut stmt = self.db.prepare(
                "SELECT id FROM notes_fts WHERE notes_fts MATCH ?1 ORDER BY bm25(notes_fts) LIMIT 100",
            )?;
            if let Ok(rows) = stmt.query_map(params![fts_query], |r| r.get::<_, String>(0)) {
                let mut rank = 0usize;
                for id in rows.flatten() {
                    if !by_id.contains_key(&id) {
                        continue;
                    }
                    *scores.entry(id.clone()).or_insert(0.0) += 1.0 / (RRF_K + rank as f64 + 1.0);
                    reasons.entry(id).or_default().insert("fts".to_owned());
                    rank += 1;
                }
            }
        }

        // 2. Semantic embedding cosine ranking
        let q_vec = embed_text(clean_q);
        let q_stems: HashSet<String> = tokenize_and_stem(clean_q).into_iter().collect();
        let mut sem_ranked: Vec<(String, f32)> = Vec::new();
        let mut vec_stmt = self.db.prepare("SELECT id, vector FROM note_vectors")?;
        if let Ok(rows) = vec_stmt.query_map([], |r| {
            Ok((r.get::<_, String>(0)?, r.get::<_, Vec<u8>>(1)?))
        }) {
            for row in rows.flatten() {
                if !by_id.contains_key(&row.0) {
                    continue;
                }
                if let Some(vec) = decode_embedding(&row.1) {
                    let sim = crate::embed::cosine_similarity(&q_vec, &vec);
                    if sim >= 0.16 {
                        sem_ranked.push((row.0, sim));
                    }
                }
            }
        }
        sem_ranked.sort_by(|a, b| b.1.total_cmp(&a.1));
        for (rank, (id, _)) in sem_ranked.into_iter().take(60).enumerate() {
            *scores.entry(id.clone()).or_insert(0.0) += 1.0 / (RRF_K + rank as f64 + 1.0);
            reasons.entry(id).or_default().insert("semantic".to_owned());
        }

        // 3. Direct label / substring overlap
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
            let text_hit = usize::from(
                note.title.to_ascii_lowercase().contains(&q_lower)
                    || note.body.to_ascii_lowercase().contains(&q_lower),
            );
            let total_hit = label_hits * 2 + text_hit;
            if total_hit > 0 {
                lbl_ranked.push((note.id.clone(), total_hit));
            }
        }
        lbl_ranked.sort_by_key(|a| std::cmp::Reverse(a.1));
        for (rank, (id, _)) in lbl_ranked.into_iter().take(60).enumerate() {
            *scores.entry(id.clone()).or_insert(0.0) += 1.0 / (RRF_K + rank as f64 + 1.0);
            reasons.entry(id).or_default().insert("label".to_owned());
        }

        // 4. Soft non-isolating multipliers (pinned, confidence, project_hint +10%, archive slight demotion).
        let proj_hint = req
            .project_hint
            .as_deref()
            .map(|s| s.trim().to_ascii_lowercase())
            .filter(|s| !s.is_empty());

        let mut hits: Vec<BrainSearchHit> = scores
            .into_iter()
            .filter_map(|(id, base_score)| {
                let note = by_id.get(&id)?;
                let mut mult = 1.0_f64 + f64::from(note.confidence) * 0.15;
                if note.pinned {
                    mult *= 1.15;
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
                if note.status != NoteStatus::Active {
                    mult *= 0.85;
                }
                let match_reasons: Vec<String> = reasons
                    .remove(&id)
                    .map(|s| s.into_iter().collect())
                    .unwrap_or_default();
                Some(BrainSearchHit {
                    note: note_to_summary(note),
                    score: base_score * mult,
                    match_reasons,
                })
            })
            .collect();

        hits.sort_by(|a, b| b.score.total_cmp(&a.score));
        hits.truncate(limit);
        Ok(hits)
    }

    /// Runs passive JIT maintenance: cools unused non-pinned notes to `archive/` (`status: cold`)
    /// and refreshes `_index.yaml`. Never evicts notes based on local Git branches or AST files.
    ///
    /// # Errors
    ///
    /// Returns [`VigillError`] on filesystem or SQLite failure.
    pub fn jit_maintain(&mut self, now: DateTime<Utc>) -> Result<JitMaintainReport> {
        let active = self.list_notes_filtered(None, Some(NoteStatus::Active), 1000)?;
        let mut report = JitMaintainReport::default();

        for mut note in active {
            if note.pinned || note.kind == BrainKind::Milestone {
                continue;
            }
            let idle_days = (now - note.last_accessed_at).num_days();
            let should_cool = if note.kind == BrainKind::Inbox {
                idle_days >= INBOX_COLD_IDLE_DAYS
            } else {
                idle_days >= COLD_IDLE_DAYS && note.access_count <= 1
            };
            if should_cool {
                let old_rel = note.rel_path();
                note.status = NoteStatus::Cold;
                note.updated_at = now;
                self.move_and_index_note(&note, &old_rel)?;
                report.cooled_to_archive += 1;
                if note.kind == BrainKind::Inbox {
                    report.inbox_cooled += 1;
                }
            }
        }

        self.refresh_index_yaml()?;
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
        let old_rel = note.rel_path();
        note.status = if reason.eq_ignore_ascii_case("superseded") {
            NoteStatus::Superseded
        } else {
            NoteStatus::Cold
        };
        note.updated_at = Utc::now();
        self.move_and_index_note(&note, &old_rel)?;
        self.refresh_index_yaml()?;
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
        let old_rel = note.rel_path();
        note.pinned = pinned;
        if pinned && note.status != NoteStatus::Active {
            note.status = NoteStatus::Active;
        }
        note.updated_at = Utc::now();
        self.move_and_index_note(&note, &old_rel)?;
        self.refresh_index_yaml()?;
        Ok(note)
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
        let mut sql = String::from("SELECT rel_path FROM notes WHERE 1=1");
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
        let mut rel_paths = Vec::new();
        let params_refs: Vec<rusqlite::types::Value> = binds
            .into_iter()
            .map(rusqlite::types::Value::Text)
            .chain(std::iter::once(rusqlite::types::Value::Integer(
                i64::try_from(limit.max(1)).unwrap_or(1000),
            )))
            .collect();
        let rows = stmt.query_map(rusqlite::params_from_iter(params_refs), |r| {
            r.get::<_, String>(0)
        })?;
        for r in rows {
            rel_paths.push(r?);
        }

        let mut out = Vec::with_capacity(rel_paths.len());
        for rel in rel_paths {
            let full = self.brain_dir.join(&rel);
            if let Ok(raw) = fs::read_to_string(&full) {
                let stem = Path::new(&rel)
                    .file_stem()
                    .and_then(|s| s.to_str())
                    .unwrap_or("note");
                if let Ok(note) = parse_brain_note(&raw, stem, infer_kind_from_rel_path(&rel)) {
                    out.push(note);
                }
            }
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
        let full = self.brain_dir.join(&rel);
        let raw = fs::read_to_string(&full)?;
        let stem = Path::new(&rel)
            .file_stem()
            .and_then(|s| s.to_str())
            .unwrap_or("note");
        parse_brain_note(&raw, stem, infer_kind_from_rel_path(&rel))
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
        let mut records = Vec::new();
        for path in collect_markdown_files(&self.brain_dir) {
            let Ok(raw) = fs::read_to_string(&path) else {
                continue;
            };
            let rel_path = path
                .strip_prefix(&self.brain_dir)
                .map(normalize_rel_path)
                .unwrap_or_default();
            let stem = path
                .file_stem()
                .and_then(|s| s.to_str())
                .unwrap_or("note")
                .to_owned();
            let kind = infer_kind_from_rel_path(&rel_path);
            let updated_at = parse_brain_note(&raw, &stem, kind)
                .map(|n| n.updated_at)
                .unwrap_or_else(|_| Utc::now());
            let content_hash = blake3::hash(raw.as_bytes()).to_hex().to_string();
            records.push(BrainFileRecord {
                note_id: stem,
                rel_path,
                markdown: raw,
                content_hash,
                updated_at,
                deleted: false,
            });
        }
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
        let existing_rel: Option<String> = self
            .db
            .query_row(
                "SELECT rel_path FROM notes WHERE id = ?1",
                params![incoming.note_id],
                |r| r.get(0),
            )
            .optional()?;

        if let Some(ref cur_rel) = existing_rel {
            let cur_path = self.brain_dir.join(cur_rel);
            if let Ok(cur_raw) = fs::read_to_string(&cur_path) {
                let cur_hash = blake3::hash(cur_raw.as_bytes()).to_hex().to_string();
                if cur_hash == incoming.content_hash && !incoming.deleted {
                    return Ok(SyncApplyOutcome::SkippedStaleOrSame);
                }
                if let Ok(cur_note) = parse_brain_note(
                    &cur_raw,
                    &incoming.note_id,
                    infer_kind_from_rel_path(cur_rel),
                ) && (cur_note.updated_at > incoming.updated_at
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
                let tx = self.db.transaction()?;
                delete_note_tx(&tx, &incoming.note_id)?;
                tx.commit()?;
                self.refresh_index_yaml()?;
                return Ok(SyncApplyOutcome::Applied);
            }
            return Ok(SyncApplyOutcome::SkippedStaleOrSame);
        }

        let note = parse_brain_note(
            &incoming.markdown,
            &incoming.note_id,
            infer_kind_from_rel_path(&safe_rel),
        )?;
        let target_path = self.brain_dir.join(&safe_rel);
        if let Some(parent) = target_path.parent() {
            fs::create_dir_all(parent)?;
        }
        atomic_write_text(&target_path, &incoming.markdown)?;
        if let Some(ref cur_rel) = existing_rel
            && cur_rel != &safe_rel
        {
            let old_path = self.brain_dir.join(cur_rel);
            if old_path.exists() {
                let _ = fs::remove_file(old_path);
            }
        }
        let tx = self.db.transaction()?;
        upsert_note_tx(&tx, &note, &safe_rel)?;
        tx.commit()?;
        self.refresh_index_yaml()?;
        Ok(SyncApplyOutcome::Applied)
    }

    /// Adds a link between two existing notes bidirectionally if room remains.
    ///
    /// # Errors
    ///
    /// Returns [`VigillError`] if either note is missing or I/O fails.
    pub fn link_notes(&mut self, a_ref: &str, b_ref: &str) -> Result<bool> {
        let mut a = self.read_note_by_ref(a_ref)?;
        let mut b = self.read_note_by_ref(b_ref)?;
        if a.id == b.id {
            return Ok(false);
        }
        let a_rel = a.rel_path();
        let b_rel = b.rel_path();
        let mut changed = false;
        if push_unique_capped(&mut a.links, b_rel, MAX_NOTE_LINKS) {
            a.updated_at = Utc::now();
            self.write_and_index_note(&a)?;
            changed = true;
        }
        if push_unique_capped(&mut b.links, a_rel, MAX_NOTE_LINKS) {
            b.updated_at = Utc::now();
            self.write_and_index_note(&b)?;
            changed = true;
        }
        Ok(changed)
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
            if n.kind != BrainKind::Inbox {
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
                "SELECT rel_path FROM notes WHERE rel_path = ?1 OR id = ?2",
                params![trimmed, stem],
                |r| r.get::<_, String>(0),
            )
            .optional()?
        {
            return Ok(found);
        }

        let mut stmt = self
            .db
            .prepare("SELECT id, rel_path FROM notes WHERE id LIKE ?1 ORDER BY updated_at DESC")?;
        let pattern = format!("{stem}%");
        let matches: Vec<(String, String)> = stmt
            .query_map(params![pattern], |r| Ok((r.get(0)?, r.get(1)?)))?
            .collect::<std::result::Result<Vec<_>, _>>()?;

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

    fn write_and_index_note(&mut self, note: &BrainNote) -> Result<()> {
        let rel_path = note.rel_path();
        let full_path = self.brain_dir.join(&rel_path);
        if let Some(parent) = full_path.parent() {
            fs::create_dir_all(parent)?;
        }
        let serialized = serialize_brain_note(note);
        atomic_write_text(&full_path, &serialized)?;
        let tx = self.db.transaction()?;
        upsert_note_tx(&tx, note, &rel_path)?;
        tx.commit()?;
        Ok(())
    }

    fn move_and_index_note(&mut self, note: &BrainNote, old_rel_path: &str) -> Result<()> {
        let new_rel = note.rel_path();
        self.write_and_index_note(note)?;
        if old_rel_path != new_rel {
            let old_path = self.brain_dir.join(old_rel_path);
            if old_path.exists() {
                let _ = fs::remove_file(old_path);
            }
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
    push_yaml_list(&mut out, "links", &note.links);
    push_yaml_list(&mut out, "supersedes", &note.supersedes);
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
    let normalized = raw.replace("\r\n", "\n");
    let (front, body) = split_frontmatter(&normalized);
    let now = Utc::now();

    let mut id = fallback_id.to_owned();
    let mut kind = fallback_kind;
    let mut title = String::new();
    let mut status = NoteStatus::Active;
    let mut pinned = false;
    let mut confidence = 0.75_f32;
    let mut labels = Vec::new();
    let mut links = Vec::new();
    let mut supersedes = Vec::new();
    let mut created_at = now;
    let mut updated_at = now;
    let mut last_accessed_at = now;
    let mut access_count = 0_u64;
    let mut origin = NoteOrigin::default();

    if let Some(yaml) = front {
        let mut active_list: Option<&str> = None;
        let mut in_origin = false;
        for line in yaml.lines() {
            let trimmed_end = line.trim_end();
            let trimmed = trimmed_end.trim();
            if trimmed.is_empty() || trimmed.starts_with('#') {
                continue;
            }
            let indent = line.len() - line.trim_start().len();
            if indent >= 2 && in_origin {
                if let Some((k, v)) = trimmed.split_once(':') {
                    let val = yaml_unquote(v.trim());
                    if !val.is_empty() {
                        match k.trim() {
                            "device" => origin.device = Some(val),
                            "tool" => origin.tool = Some(val),
                            "project_hint" => origin.project_hint = Some(val),
                            "branch_hint" => origin.branch_hint = Some(val),
                            _ => {}
                        }
                    }
                }
                continue;
            }
            if let Some(item) = trimmed.strip_prefix("- ")
                && let Some(list_key) = active_list
            {
                let val = yaml_unquote(item.trim());
                if !val.is_empty() {
                    match list_key {
                        "labels" => labels.push(normalize_label(&val)),
                        "links" => links.push(normalize_rel_path(&val)),
                        "supersedes" => supersedes.push(val),
                        _ => {}
                    }
                }
                continue;
            }
            if indent == 0 {
                active_list = None;
                in_origin = false;
            }
            let Some((raw_k, raw_v)) = trimmed_end.split_once(':') else {
                continue;
            };
            let key = raw_k.trim();
            let val_raw = raw_v.trim();
            match key {
                "id" => {
                    let v = yaml_unquote(val_raw);
                    if !v.is_empty() {
                        id = v;
                    }
                }
                "kind" => {
                    let v = yaml_unquote(val_raw);
                    if let Ok(parsed) = BrainKind::from_str(&v) {
                        kind = parsed;
                    }
                }
                "title" => title = yaml_unquote(val_raw),
                "status" => {
                    let v = yaml_unquote(val_raw);
                    if let Ok(parsed) = NoteStatus::from_str(&v) {
                        status = parsed;
                    }
                }
                "pinned" => {
                    pinned = matches!(
                        yaml_unquote(val_raw).to_ascii_lowercase().as_str(),
                        "true" | "yes" | "1"
                    );
                }
                "confidence" => {
                    if let Ok(c) = yaml_unquote(val_raw).parse::<f32>() {
                        confidence = c.clamp(0.0, 1.0);
                    }
                }
                "labels" => {
                    if val_raw.is_empty() {
                        active_list = Some("labels");
                    } else {
                        labels = parse_yaml_flow_list(val_raw)
                            .into_iter()
                            .map(|s| normalize_label(&s))
                            .filter(|s| !s.is_empty())
                            .collect();
                    }
                }
                "links" => {
                    if val_raw.is_empty() {
                        active_list = Some("links");
                    } else {
                        links = parse_yaml_flow_list(val_raw)
                            .into_iter()
                            .map(|s| normalize_rel_path(&s))
                            .filter(|s| !s.is_empty())
                            .collect();
                    }
                }
                "supersedes" => {
                    if val_raw.is_empty() {
                        active_list = Some("supersedes");
                    } else {
                        supersedes = parse_yaml_flow_list(val_raw)
                            .into_iter()
                            .filter(|s| !s.is_empty())
                            .collect();
                    }
                }
                "created_at" => {
                    if let Ok(dt) = DateTime::parse_from_rfc3339(&yaml_unquote(val_raw)) {
                        created_at = dt.with_timezone(&Utc);
                    }
                }
                "updated_at" => {
                    if let Ok(dt) = DateTime::parse_from_rfc3339(&yaml_unquote(val_raw)) {
                        updated_at = dt.with_timezone(&Utc);
                    }
                }
                "last_accessed_at" => {
                    if let Ok(dt) = DateTime::parse_from_rfc3339(&yaml_unquote(val_raw)) {
                        last_accessed_at = dt.with_timezone(&Utc);
                    }
                }
                "access_count" => {
                    if let Ok(n) = yaml_unquote(val_raw).parse::<u64>() {
                        access_count = n;
                    }
                }
                "origin" => {
                    in_origin = true;
                }
                _ => {}
            }
        }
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

    labels.dedup();
    labels.truncate(MAX_NOTE_LABELS);
    links.dedup();
    links.truncate(MAX_NOTE_LINKS);

    Ok(BrainNote {
        id,
        kind,
        title,
        status,
        pinned,
        confidence,
        labels,
        links,
        supersedes,
        created_at,
        updated_at,
        last_accessed_at,
        access_count,
        origin: (!origin.is_empty()).then_some(origin),
        body: clean_body,
    })
}

fn ensure_brain_dirs(brain_dir: &Path) -> Result<()> {
    fs::create_dir_all(brain_dir)?;
    for kind in BrainKind::ALL {
        fs::create_dir_all(brain_dir.join(kind.folder()))?;
    }
    fs::create_dir_all(brain_dir.join("archive"))?;
    Ok(())
}

fn init_schema(db: &Connection) -> Result<()> {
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
            tool TEXT NOT NULL DEFAULT ''
        );
        CREATE INDEX IF NOT EXISTS idx_notes_kind_status ON notes(kind, status, updated_at);
        CREATE VIRTUAL TABLE IF NOT EXISTS notes_fts USING fts5(
            id UNINDEXED,
            title,
            labels,
            body
        );
        CREATE TABLE IF NOT EXISTS note_vectors (
            id TEXT PRIMARY KEY,
            vector BLOB NOT NULL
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
    Ok(())
}

fn upsert_note_tx(tx: &rusqlite::Transaction<'_>, note: &BrainNote, rel_path: &str) -> Result<()> {
    let labels_json = serde_json::to_string(&note.labels)?;
    let links_json = serde_json::to_string(&note.links)?;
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

    tx.execute(
        "INSERT INTO notes (
            id, rel_path, kind, title, status, pinned, confidence,
            labels_json, links_json, updated_at, last_accessed_at,
            access_count, project_hint, tool
        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14)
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
            tool = excluded.tool",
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
        ],
    )?;

    tx.execute("DELETE FROM notes_fts WHERE id = ?1", params![note.id])?;
    tx.execute(
        "INSERT INTO notes_fts (id, title, labels, body) VALUES (?1, ?2, ?3, ?4)",
        params![note.id, note.title, note.labels.join(" "), note.body],
    )?;

    let vec = embed_text(&format!(
        "{}\n{}\n{}",
        note.title,
        note.labels.join(" "),
        note.body
    ));
    let blob = encode_embedding(&vec);
    tx.execute(
        "INSERT INTO note_vectors (id, vector) VALUES (?1, ?2)
         ON CONFLICT(id) DO UPDATE SET vector = excluded.vector",
        params![note.id, blob],
    )?;
    Ok(())
}

fn delete_note_tx(tx: &rusqlite::Transaction<'_>, id: &str) -> Result<()> {
    tx.execute("DELETE FROM notes WHERE id = ?1", params![id])?;
    tx.execute("DELETE FROM notes_fts WHERE id = ?1", params![id])?;
    tx.execute("DELETE FROM note_vectors WHERE id = ?1", params![id])?;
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
    let tmp = path.with_extension(format!(
        "tmp.{}",
        &blake3::hash(content.as_bytes()).to_hex()[..8]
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
    slugify(raw.trim(), 28)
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

fn normalize_cmp_text(text: &str) -> String {
    text.chars()
        .filter(|c| c.is_ascii_alphanumeric() || c.is_whitespace())
        .collect::<String>()
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .to_ascii_lowercase()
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

fn build_fts_query(raw: &str) -> String {
    let terms: Vec<String> = raw
        .split(|c: char| !c.is_ascii_alphanumeric() && c != '_')
        .filter(|t| t.len() >= 2)
        .take(10)
        .map(|t| format!("\"{}\"*", t.replace('"', "")))
        .collect();
    terms.join(" OR ")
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
    if let Some(pos) = after_open.find("\n---\n") {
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

        // Cooling 60 days later cools beta (access_count == 1) but keeps alpha (access_count == 2)
        let future = Utc::now() + Duration::days(60);
        let rep = brain.jit_maintain(future).expect("maintain");
        assert_eq!(rep.cooled_to_archive, 1);
        assert_eq!(
            brain.read_note_by_ref(&beta.id).expect("beta").status,
            NoteStatus::Cold
        );
        assert_eq!(
            brain.read_note_by_ref(&alpha.id).expect("alpha").status,
            NoteStatus::Active
        );
    }
}
