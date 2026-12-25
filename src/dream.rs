//! Vigill Dream: sleep-time memory consolidation across 4 backends.
//!
//! Supported modes:
//! - [`DreamMode::Local`]: zero-LLM deterministic clustering, contradiction resolution, and synthesis.
//! - [`DreamMode::Acp`]: live Agent Client Protocol v1 over stdio (e.g. `agy acp --stdio`, `claude`).
//! - [`DreamMode::Managed`]: Vigill Cloud stateless managed inference (zero memory text stored in D1).
//! - [`DreamMode::Byok`]: direct local calls to `OpenAI`, Anthropic, Gemini, `OpenRouter`, Ollama, or custom endpoints.
//!
//! Security invariants enforced across every backend:
//! - Every candidate title and body is scrubbed via [`SecretScrubber::scrub_with_policy`] before prompt construction.
//! - `T0HumanAuthoritative` capsules are never archived or superseded by Dream.
//! - `T3UntrustedExternal` inputs can never synthesize higher-trust capsules; output trust is conservatively bounded.
//! - Every referenced source ID is validated against the candidate snapshot before mutating the ledger.
//! - BYOK API keys remain strictly local (`0600` permissions in `<store_dir>/dream.json`) and are never sent to Vigill Cloud.

use crate::anchor::detect_repo_context;
use crate::cloud::{authed_cloud_get_json, authed_cloud_post_json, load_cloud_session};
use crate::embed::{cosine_similarity, embed_text, tokenize_and_stem};
use crate::error::{Result, VigillError};
use crate::ledger::{MemoryLedger, NewCapsule};
use crate::model::{
    BranchName, CapsuleId, HarnessKind, HarnessOrigin, MemoryCapsule, MemoryKind, Plane, RepoId,
    TrustTier,
};
use crate::security::SecretScrubber;
use crate::steward::run_steward;
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::collections::{BTreeMap, HashMap, HashSet};
use std::fmt;
use std::fs::{self, OpenOptions};
use std::io::{BufRead, BufReader, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::str::FromStr;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};

static MICRO_DREAM_IN_FLIGHT: AtomicBool = AtomicBool::new(false);

struct MicroDreamFlightGuard;

impl Drop for MicroDreamFlightGuard {
    fn drop(&mut self) {
        MICRO_DREAM_IN_FLIGHT.store(false, Ordering::Release);
    }
}

const DREAM_CONFIG_FILE: &str = "dream.json";
const DREAM_STATE_FILE: &str = "dream_state.json";
const DREAM_LOCK_FILE: &str = "dream.lock";
const LOCK_STALE_SECS: u64 = 15 * 60;
const MAX_RECENT_RUNS: usize = 25;
const MAX_PROMPT_BYTES: usize = 48 * 1024;
const DEFAULT_MANAGED_MODEL: &str = "@cf/meta/llama-3.3-70b-instruct-fp8-fast";
const DEFAULT_LOCAL_MODEL: &str = "vigill-local-v1";
const DEFAULT_ACP_COMMAND: &str = "agy acp --stdio";

const DREAM_SYSTEM_PROMPT: &str = "\
You are Vigill Dream, a careful sleep-time memory consolidation engine for a software project.\n\
Given a JSON array of active engineering memories (each with id, kind, trust, title, body, createdAt, tags, anchors):\n\
1. Distill raw `inbox` captures into one or more atomic `distill` entries per `source_id` (copy `source_id` verbatim). Resolve pronouns to explicit names and anchor relative dates to explicit calendar dates using the source timestamp. For `preference` notes, preserve nuanced tone, phrasing, and workflow context rather than over-compressing them.\n\
2. Merge genuinely complementary memories into concise, durable `syntheses` (referencing >=2 source_ids). Keep `milestone` syntheses link-only — do not mark granular non-conflicting facts as superseded losers.\n\
3. Identify direct contradictions and resolve them in `contradictions` (keep newer or higher-trust winner_id; list loser_ids). Never pick a T0 or pinned note as a loser.\n\
4. Flag obsolete or redundant low-trust notes in `archive_stale` (never T0 or pinned notes).\n\
5. Respond ONLY with valid JSON matching this exact schema (no prose outside JSON):\n\
{\n\
  \"summary\": \"one short sentence\",\n\
  \"distill\": [{\"source_id\": \"...\", \"target_kind\": \"fact|decision|procedure|preference|dead-end\", \"title\": \"...\", \"body\": \"...\", \"labels\": [\"...\"], \"links\": [\"...\"]}],\n\
  \"syntheses\": [{\"source_ids\": [\"...\"], \"title\": \"...\", \"body\": \"...\", \"kind\": \"fact|decision|procedure|preference|dead_end|milestone\", \"trust_tier\": \"t1|t2|t3\", \"tags\": [\"...\"]}],\n\
  \"contradictions\": [{\"winner_id\": \"...\", \"loser_ids\": [\"...\"], \"reason\": \"...\"}],\n\
  \"archive_stale\": [{\"id\": \"...\", \"reason\": \"...\"}]\n\
}\n\
If nothing needs consolidation, return empty arrays.";

/// Execution backend for Vigill Dream consolidation.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum DreamMode {
    /// Zero-LLM deterministic clustering and contradiction cleanup.
    #[default]
    Local,
    /// Local Agent Client Protocol v1 agent subprocess over stdio.
    Acp,
    /// Vigill Cloud stateless managed inference relay.
    Managed,
    /// Direct local calls using user-supplied API keys or Ollama.
    Byok,
}

impl DreamMode {
    /// Canonical lowercase identifier.
    #[must_use]
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Local => "local",
            Self::Acp => "acp",
            Self::Managed => "managed",
            Self::Byok => "byok",
        }
    }
}

impl fmt::Display for DreamMode {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(self.as_str())
    }
}

impl FromStr for DreamMode {
    type Err = VigillError;

    fn from_str(s: &str) -> Result<Self> {
        match s.trim().to_ascii_lowercase().as_str() {
            "local" | "deterministic" => Ok(Self::Local),
            "acp" => Ok(Self::Acp),
            "managed" | "cloud" => Ok(Self::Managed),
            "byok" | "api" => Ok(Self::Byok),
            other => Err(VigillError::Validation {
                field: "dream_mode",
                reason: format!("unknown mode `{other}` (expected local, acp, managed, or byok)"),
            }),
        }
    }
}

/// Supported providers for [`DreamMode::Byok`].
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ByokProvider {
    /// `OpenAI` Chat Completions API.
    OpenAi,
    /// Anthropic Messages API.
    Anthropic,
    /// Google Gemini `generateContent` API.
    Gemini,
    /// `OpenRouter` OpenAI-compatible router.
    OpenRouter,
    /// Local Ollama OpenAI-compatible endpoint.
    Ollama,
    /// Custom OpenAI-compatible endpoint URL.
    Custom,
}

impl ByokProvider {
    /// Canonical lowercase identifier.
    #[must_use]
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::OpenAi => "openai",
            Self::Anthropic => "anthropic",
            Self::Gemini => "gemini",
            Self::OpenRouter => "openrouter",
            Self::Ollama => "ollama",
            Self::Custom => "custom",
        }
    }

    /// Default OpenAI-compatible or native API base URL.
    #[must_use]
    pub const fn default_base_url(self) -> &'static str {
        match self {
            Self::OpenAi => "https://api.openai.com/v1",
            Self::Anthropic => "https://api.anthropic.com",
            Self::Gemini => "https://generativelanguage.googleapis.com",
            Self::OpenRouter => "https://openrouter.ai/api/v1",
            Self::Ollama => "http://127.0.0.1:11434/v1",
            Self::Custom => "",
        }
    }

    /// Default recommended model ID for this provider.
    #[must_use]
    pub const fn default_model(self) -> &'static str {
        match self {
            Self::OpenAi => "gpt-4.1-mini",
            Self::Anthropic => "claude-3-5-sonnet-latest",
            Self::Gemini => "gemini-2.5-flash",
            Self::OpenRouter => "anthropic/claude-3.5-sonnet",
            Self::Ollama => "qwen2.5-coder:14b",
            Self::Custom => "default",
        }
    }

    fn env_var_names(self) -> &'static [&'static str] {
        match self {
            Self::OpenAi => &["OPENAI_API_KEY", "VIGILL_DREAM_API_KEY"],
            Self::Anthropic => &["ANTHROPIC_API_KEY", "VIGILL_DREAM_API_KEY"],
            Self::Gemini => &["GEMINI_API_KEY", "GOOGLE_API_KEY", "VIGILL_DREAM_API_KEY"],
            Self::OpenRouter => &["OPENROUTER_API_KEY", "VIGILL_DREAM_API_KEY"],
            Self::Ollama => &["OLLAMA_API_KEY", "VIGILL_DREAM_API_KEY"],
            Self::Custom => &["VIGILL_DREAM_API_KEY", "OPENAI_API_KEY"],
        }
    }
}

impl fmt::Display for ByokProvider {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(self.as_str())
    }
}

impl FromStr for ByokProvider {
    type Err = VigillError;

    fn from_str(s: &str) -> Result<Self> {
        match s.trim().to_ascii_lowercase().as_str() {
            "openai" => Ok(Self::OpenAi),
            "anthropic" | "claude" => Ok(Self::Anthropic),
            "gemini" | "google" => Ok(Self::Gemini),
            "openrouter" => Ok(Self::OpenRouter),
            "ollama" => Ok(Self::Ollama),
            "custom" => Ok(Self::Custom),
            other => Err(VigillError::Validation {
                field: "byok_provider",
                reason: format!(
                    "unknown provider `{other}` (expected openai, anthropic, gemini, openrouter, ollama, or custom)"
                ),
            }),
        }
    }
}

/// Cadence governing automatic periodic Dream consolidation when the machine is awake.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum DreamSchedule {
    /// Run automatically once per 24 hours (or early when inbox reaches `inbox_threshold`).
    #[default]
    Daily,
    /// Run automatically once per 7 days (or early when inbox reaches `inbox_threshold`).
    Weekly,
    /// Only run when invoked manually via `vigill dream run` or MCP `vigill_dream`.
    Manual,
}

impl DreamSchedule {
    /// Canonical lowercase identifier.
    #[must_use]
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Daily => "daily",
            Self::Weekly => "weekly",
            Self::Manual => "manual",
        }
    }
}

impl fmt::Display for DreamSchedule {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(self.as_str())
    }
}

impl FromStr for DreamSchedule {
    type Err = VigillError;

    fn from_str(s: &str) -> Result<Self> {
        match s.trim().to_ascii_lowercase().as_str() {
            "daily" | "day" => Ok(Self::Daily),
            "weekly" | "week" => Ok(Self::Weekly),
            "manual" | "off" => Ok(Self::Manual),
            other => Err(VigillError::Validation {
                field: "dream_schedule",
                reason: format!("unknown schedule `{other}` (expected daily, weekly, or manual)"),
            }),
        }
    }
}

/// Persisted local Dream configuration (`<store_dir>/dream.json`, mode `0600`).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DreamConfig {
    /// Whether automatic background dreaming is enabled.
    #[serde(default = "default_true")]
    pub enabled: bool,
    /// Periodic trigger cadence (`daily`, `weekly`, or `manual`).
    #[serde(default)]
    pub schedule: DreamSchedule,
    /// Unprocessed `inbox/` count that triggers an early full Dream pass (default 12).
    #[serde(default = "default_inbox_threshold")]
    pub inbox_threshold: usize,
    /// Unprocessed `inbox/` count that triggers a non-blocking background micro-dream (default 4).
    #[serde(default = "default_micro_dream_threshold")]
    pub micro_dream_threshold: usize,
    /// Minimum cooldown seconds between automatic background micro-dream passes (default 300s).
    #[serde(default = "default_micro_dream_cooldown_secs")]
    pub micro_dream_cooldown_secs: u64,
    /// Active Dream backend mode.
    #[serde(default)]
    pub mode: DreamMode,
    /// Selected model ID (or `None` to use the mode's default).
    #[serde(default)]
    pub model: Option<String>,
    /// ACP subprocess command line (e.g. `"agy acp --stdio"`).
    #[serde(default)]
    pub acp_command: Option<String>,
    /// ACP agent preset name (e.g. `"agy"`, `"claude"`, `"codex"`).
    #[serde(default)]
    pub acp_agent: Option<String>,
    /// Provider for [`DreamMode::Byok`].
    #[serde(default)]
    pub byok_provider: Option<ByokProvider>,
    /// Optional custom base URL for [`DreamMode::Byok`].
    #[serde(default)]
    pub byok_base_url: Option<String>,
    /// Local-only API key for [`DreamMode::Byok`]. Never synced to Vigill Cloud.
    #[serde(default)]
    pub byok_api_key: Option<String>,
    /// Legacy idle quiet minutes field preserved for backwards compatibility.
    #[serde(default = "default_idle_minutes")]
    pub idle_minutes: u64,
    /// Minimum hours between automatic idle Dream runs.
    #[serde(default = "default_min_hours")]
    pub min_hours_between_runs: u64,
    /// Minimum new active capsules required before automatic idle Dream triggers.
    #[serde(default = "default_min_new_capsules")]
    pub min_new_capsules: usize,
    /// Maximum active candidate capsules included in one consolidation pass.
    #[serde(default = "default_max_candidates")]
    pub max_candidates: usize,
}

const fn default_true() -> bool {
    true
}
const fn default_inbox_threshold() -> usize {
    12
}
const fn default_micro_dream_threshold() -> usize {
    4
}
const fn default_micro_dream_cooldown_secs() -> u64 {
    300
}
const fn default_idle_minutes() -> u64 {
    60
}
const fn default_min_hours() -> u64 {
    12
}
const fn default_min_new_capsules() -> usize {
    4
}
const fn default_max_candidates() -> usize {
    40
}

impl Default for DreamConfig {
    fn default() -> Self {
        Self {
            enabled: true,
            schedule: DreamSchedule::Daily,
            inbox_threshold: default_inbox_threshold(),
            micro_dream_threshold: default_micro_dream_threshold(),
            micro_dream_cooldown_secs: default_micro_dream_cooldown_secs(),
            mode: DreamMode::Local,
            model: None,
            acp_command: None,
            acp_agent: Some("agy".to_owned()),
            byok_provider: Some(ByokProvider::OpenAi),
            byok_base_url: None,
            byok_api_key: None,
            idle_minutes: default_idle_minutes(),
            min_hours_between_runs: default_min_hours(),
            min_new_capsules: default_min_new_capsules(),
            max_candidates: default_max_candidates(),
        }
    }
}

/// Model entry returned by [`list_dream_models`] for CLI, MCP, and UI pickers.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct DreamModelInfo {
    /// Wire model identifier passed to the backend.
    pub id: String,
    /// Human-friendly display label.
    pub label: String,
    /// Dream mode that supports this model.
    pub mode: DreamMode,
    /// Provider or agent label (e.g. `"managed"`, `"openai"`, `"agy"`).
    pub provider: String,
    /// Concise plain-English description.
    pub description: String,
    /// Whether this model is recommended as the default for its mode.
    #[serde(default)]
    pub recommended: bool,
    /// Whether the model is currently usable in this environment.
    #[serde(default = "default_true")]
    pub available: bool,
}

/// Recorded metrics for a completed Dream pass.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DreamRunRecord {
    /// UTC timestamp when the run completed.
    pub timestamp: DateTime<Utc>,
    /// Backend mode executed.
    pub mode: DreamMode,
    /// Effective model identifier used.
    pub model: String,
    /// Number of candidate memories inspected.
    pub candidates_seen: usize,
    /// Number of new synthesized capsules written.
    pub synthesized_created: usize,
    /// Number of contradictory loser capsules superseded.
    pub contradictions_resolved: usize,
    /// Number of stale capsules archived.
    pub stale_archived: usize,
    /// Total tokens reported by the backend (0 for local mode).
    pub tokens_used: u64,
    /// End-to-end runtime in milliseconds.
    pub duration_ms: u64,
    /// Whether mutations were skipped (`--dry-run`).
    pub dry_run: bool,
    /// Short one-line summary of the consolidation pass.
    pub summary: String,
}

/// Persisted Dream execution state (`<store_dir>/dream_state.json`).
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct DreamState {
    /// Timestamp of the last completed non-dry-run Dream pass.
    #[serde(default)]
    pub last_run_at: Option<DateTime<Utc>>,
    /// Timestamp of the last completed non-dry-run `inbox/` micro-dream pass.
    #[serde(default)]
    pub last_micro_dream_at: Option<DateTime<Utc>>,
    /// Active capsule count recorded at the end of the last run.
    #[serde(default)]
    pub last_run_capsule_count: usize,
    /// Most recent runs (newest first, capped at 25).
    #[serde(default)]
    pub recent_runs: Vec<DreamRunRecord>,
}

/// Proposed merged memory generated by a Dream backend.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct DreamSynthesis {
    /// Candidate capsule IDs (full or short) combined into this synthesis.
    #[serde(default)]
    pub source_ids: Vec<String>,
    /// Concise L0 index title.
    pub title: String,
    /// Consolidated L2 body.
    pub body: String,
    /// Target memory kind (`fact`, `decision`, `procedure`, `preference`, `dead_end`).
    #[serde(default = "default_fact_kind")]
    pub kind: String,
    /// Requested trust tier (`t1`, `t2`, `t3`), strictly capped against sources.
    #[serde(default)]
    pub trust_tier: Option<String>,
    /// Optional classification tags.
    #[serde(default)]
    pub tags: Vec<String>,
}

fn default_fact_kind() -> String {
    "fact".to_owned()
}

/// Proposed contradiction resolution between competing capsules.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct DreamContradiction {
    /// Surviving capsule ID.
    pub winner_id: String,
    /// Superseded capsule IDs.
    #[serde(default)]
    pub loser_ids: Vec<String>,
    /// Brief rationale.
    #[serde(default)]
    pub reason: String,
}

/// Proposed archival of an obsolete or low-value capsule.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct DreamArchiveItem {
    /// Candidate capsule ID to archive.
    pub id: String,
    /// Brief archival rationale.
    #[serde(default)]
    pub reason: String,
}

/// Proposed distillation of an `inbox/` capture into a clean atomic role note.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct DreamDistill {
    /// Source `inbox/` note ID.
    pub source_id: String,
    /// Target semantic kind (`decision`, `dead-end`, `fact`, `preference`, `procedure`, `milestone`).
    #[serde(default = "default_fact_kind")]
    pub target_kind: String,
    /// Clean atomic note title.
    pub title: String,
    /// Clean distilled Markdown body.
    pub body: String,
    /// Content labels to attach.
    #[serde(default)]
    pub labels: Vec<String>,
    /// Optional related note IDs or paths to link.
    #[serde(default)]
    pub links: Vec<String>,
}

/// Proposed bidirectional link between two related brain notes.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct DreamLink {
    /// First note ID or relative path.
    pub from_id: String,
    /// Second note ID or relative path.
    pub to_id: String,
}

/// Structured consolidation plan returned by any Dream backend.
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
pub struct DreamPlan {
    /// Short summary of changes proposed.
    #[serde(default)]
    pub summary: String,
    /// Inbox notes distilled into clean role folders.
    #[serde(default)]
    pub distill: Vec<DreamDistill>,
    /// Merged/synthesized capsules to create.
    #[serde(default)]
    pub syntheses: Vec<DreamSynthesis>,
    /// Contradiction resolutions to apply.
    #[serde(default)]
    pub contradictions: Vec<DreamContradiction>,
    /// Bidirectional 1-hop links to add between related notes.
    #[serde(default)]
    pub links: Vec<DreamLink>,
    /// Stale low-trust capsules to archive.
    #[serde(default)]
    pub archive_stale: Vec<DreamArchiveItem>,
}

/// Per-invocation overrides for [`run_dream`].
#[derive(Debug, Clone, Default)]
pub struct DreamOptions {
    /// Override configured backend mode.
    pub mode: Option<DreamMode>,
    /// Override configured model ID.
    pub model: Option<String>,
    /// Override configured ACP command line.
    pub acp_command: Option<String>,
    /// Preview proposed consolidation plan without modifying the ledger.
    pub dry_run: bool,
    /// Ignore cooldown and minimum-new-capsule gates.
    pub force: bool,
    /// Consolidate only `inbox/` captures (using recent active notes strictly as read-only context)
    /// without advancing `last_run_at` or writing monthly milestones.
    pub inbox_only: bool,
    /// Pull non-secret Dream settings from Vigill Cloud before running if signed in.
    pub sync_cloud_config: bool,
}

/// Report returned by [`run_dream`].
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DreamReport {
    /// Backend mode used.
    pub mode: DreamMode,
    /// Effective model identifier used.
    pub model: String,
    /// Present when Dream skipped execution (e.g. cooldown, lock held, or too few memories).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub skipped_reason: Option<String>,
    /// Number of candidate memories passed to the backend.
    pub candidates_seen: usize,
    /// Number of synthesized capsules written (or planned in `dry_run`).
    pub synthesized_created: usize,
    /// Number of contradictory loser capsules superseded (or planned in `dry_run`).
    pub contradictions_resolved: usize,
    /// Number of stale capsules archived (or planned in `dry_run`).
    pub stale_archived: usize,
    /// Token usage reported by the backend.
    pub tokens_used: u64,
    /// Wall-clock duration in milliseconds.
    pub duration_ms: u64,
    /// Whether no ledger mutations were committed.
    pub dry_run: bool,
    /// Plain-English run summary.
    pub summary: String,
    /// Parsed plan produced by the backend.
    pub plan: DreamPlan,
    /// Whether numeric run metrics were reported back to Vigill Cloud.
    pub cloud_reported: bool,
}

/// Redacted candidate snapshot scrubbed prior to leaving the local ledger.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct ScrubbedCandidate {
    id: String,
    kind: String,
    trust: String,
    title: String,
    body: String,
    created_at: String,
    tags: Vec<String>,
    anchors: Vec<String>,
}

/// Returns the path to `<store_dir>/dream.json`.
#[must_use]
pub fn dream_config_path(store_dir: &Path) -> PathBuf {
    store_dir.join(DREAM_CONFIG_FILE)
}

/// Returns the path to `<store_dir>/dream_state.json`.
#[must_use]
pub fn dream_state_path(store_dir: &Path) -> PathBuf {
    store_dir.join(DREAM_STATE_FILE)
}

/// Loads [`DreamConfig`] from `store_dir`, returning defaults if absent.
///
/// # Errors
///
/// Returns [`VigillError`] on I/O or JSON parse failure.
pub fn load_dream_config(store_dir: &Path) -> Result<DreamConfig> {
    let path = dream_config_path(store_dir);
    if !path.exists() {
        return Ok(DreamConfig::default());
    }
    let raw = fs::read_to_string(path)?;
    Ok(serde_json::from_str(&raw)?)
}

/// Persists [`DreamConfig`] with private `0600` permissions on Unix.
///
/// # Errors
///
/// Returns [`VigillError`] on I/O or JSON serialization failure.
pub fn save_dream_config(store_dir: &Path, cfg: &DreamConfig) -> Result<()> {
    fs::create_dir_all(store_dir)?;
    let path = dream_config_path(store_dir);
    let data = serde_json::to_string_pretty(cfg)?;
    let mut opts = fs::OpenOptions::new();
    opts.write(true).create(true).truncate(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        opts.mode(0o600);
    }
    let tmp_path = path.with_extension("json.tmp");
    {
        use std::io::Write;
        let mut file = opts.open(&tmp_path)?;
        file.write_all(format!("{data}\n").as_bytes())?;
        file.sync_all()?;
    }
    fs::rename(&tmp_path, &path)?;
    Ok(())
}

/// Loads [`DreamState`] from `store_dir`, returning defaults if absent.
///
/// # Errors
///
/// Returns [`VigillError`] on I/O or JSON parse failure.
pub fn load_dream_state(store_dir: &Path) -> Result<DreamState> {
    let path = dream_state_path(store_dir);
    if !path.exists() {
        return Ok(DreamState::default());
    }
    let raw = fs::read_to_string(path)?;
    Ok(serde_json::from_str(&raw)?)
}

/// Persists [`DreamState`] cleanly to `store_dir`.
///
/// # Errors
///
/// Returns [`VigillError`] on I/O or serialization failure.
pub fn save_dream_state(store_dir: &Path, state: &DreamState) -> Result<()> {
    fs::create_dir_all(store_dir)?;
    let path = dream_state_path(store_dir);
    let data = serde_json::to_string_pretty(state)?;
    fs::write(&path, format!("{data}\n"))?;
    Ok(())
}

struct LockGuard {
    path: PathBuf,
}

impl LockGuard {
    fn acquire(store_dir: &Path) -> Result<Option<Self>> {
        fs::create_dir_all(store_dir)?;
        let path = store_dir.join(DREAM_LOCK_FILE);
        if path.exists() {
            let stale = fs::metadata(&path)
                .and_then(|m| m.modified())
                .ok()
                .and_then(|t| t.elapsed().ok())
                .is_some_and(|age| age >= Duration::from_secs(LOCK_STALE_SECS));
            if stale {
                let _ = fs::remove_file(&path);
            } else {
                return Ok(None);
            }
        }
        match OpenOptions::new().write(true).create_new(true).open(&path) {
            Ok(mut f) => {
                let _ = writeln!(
                    f,
                    "pid={} at={}",
                    std::process::id(),
                    Utc::now().to_rfc3339()
                );
                Ok(Some(Self { path }))
            }
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => Ok(None),
            Err(e) => Err(VigillError::Io(e)),
        }
    }
}

impl Drop for LockGuard {
    fn drop(&mut self) {
        let _ = fs::remove_file(&self.path);
    }
}

/// Built-in allowlisted managed models matching Vigill Cloud Workers AI bindings.
#[must_use]
pub fn default_managed_models() -> Vec<DreamModelInfo> {
    vec![
        DreamModelInfo {
            id: "@cf/meta/llama-3.3-70b-instruct-fp8-fast".to_owned(),
            label: "Llama 3.3 70B Fast".to_owned(),
            mode: DreamMode::Managed,
            provider: "managed".to_owned(),
            description: "Balanced quality and speed for daily consolidation.".to_owned(),
            recommended: true,
            available: true,
        },
        DreamModelInfo {
            id: "@cf/qwen/qwen2.5-coder-32b-instruct".to_owned(),
            label: "Qwen 2.5 Coder 32B".to_owned(),
            mode: DreamMode::Managed,
            provider: "managed".to_owned(),
            description: "Strong code-symbol and architecture understanding.".to_owned(),
            recommended: false,
            available: true,
        },
        DreamModelInfo {
            id: "@cf/openai/gpt-oss-120b".to_owned(),
            label: "GPT-OSS 120B".to_owned(),
            mode: DreamMode::Managed,
            provider: "managed".to_owned(),
            description: "Deep reasoning for large messy memory graphs.".to_owned(),
            recommended: false,
            available: true,
        },
        DreamModelInfo {
            id: "@cf/openai/gpt-oss-20b".to_owned(),
            label: "GPT-OSS 20B".to_owned(),
            mode: DreamMode::Managed,
            provider: "managed".to_owned(),
            description: "Fast lightweight cleanup with minimal token use.".to_owned(),
            recommended: false,
            available: true,
        },
    ]
}

/// Curated BYOK model catalog grouped by provider.
#[must_use]
pub fn curated_byok_models() -> Vec<DreamModelInfo> {
    vec![
        DreamModelInfo {
            id: "gpt-4.1-mini".to_owned(),
            label: "GPT-4.1 mini".to_owned(),
            mode: DreamMode::Byok,
            provider: "openai".to_owned(),
            description: "Fast and inexpensive structured JSON output.".to_owned(),
            recommended: true,
            available: true,
        },
        DreamModelInfo {
            id: "gpt-4.1".to_owned(),
            label: "GPT-4.1".to_owned(),
            mode: DreamMode::Byok,
            provider: "openai".to_owned(),
            description: "Higher precision for large repo consolidations.".to_owned(),
            recommended: false,
            available: true,
        },
        DreamModelInfo {
            id: "claude-3-5-sonnet-latest".to_owned(),
            label: "Claude 3.5 Sonnet".to_owned(),
            mode: DreamMode::Byok,
            provider: "anthropic".to_owned(),
            description: "Nuanced contradiction handling and clear summaries.".to_owned(),
            recommended: true,
            available: true,
        },
        DreamModelInfo {
            id: "claude-3-5-haiku-latest".to_owned(),
            label: "Claude 3.5 Haiku".to_owned(),
            mode: DreamMode::Byok,
            provider: "anthropic".to_owned(),
            description: "Quick low-cost nightly memory sweeps.".to_owned(),
            recommended: false,
            available: true,
        },
        DreamModelInfo {
            id: "gemini-2.5-flash".to_owned(),
            label: "Gemini 2.5 Flash".to_owned(),
            mode: DreamMode::Byok,
            provider: "gemini".to_owned(),
            description: "Very fast with large context window.".to_owned(),
            recommended: true,
            available: true,
        },
        DreamModelInfo {
            id: "gemini-2.5-pro".to_owned(),
            label: "Gemini 2.5 Pro".to_owned(),
            mode: DreamMode::Byok,
            provider: "gemini".to_owned(),
            description: "Deep reasoning for complex engineering notes.".to_owned(),
            recommended: false,
            available: true,
        },
        DreamModelInfo {
            id: "anthropic/claude-3.5-sonnet".to_owned(),
            label: "Claude 3.5 Sonnet (OpenRouter)".to_owned(),
            mode: DreamMode::Byok,
            provider: "openrouter".to_owned(),
            description: "Via OpenRouter single API key.".to_owned(),
            recommended: true,
            available: true,
        },
        DreamModelInfo {
            id: "qwen2.5-coder:14b".to_owned(),
            label: "Qwen 2.5 Coder 14B (Ollama)".to_owned(),
            mode: DreamMode::Byok,
            provider: "ollama".to_owned(),
            description: "100% local private inference via Ollama.".to_owned(),
            recommended: true,
            available: true,
        },
    ]
}

/// Lists available models for `mode` (or all modes if `mode` is `None`).
///
/// For [`DreamMode::Acp`], probes the configured ACP agent live via `initialize` -> `session/new` -> `session/close`.
/// For [`DreamMode::Managed`], fetches the live catalog from Vigill Cloud when signed in, falling back to built-ins.
///
/// # Errors
///
/// Returns [`VigillError`] if ACP probing is explicitly requested and fails to launch.
pub fn list_dream_models(
    store_dir: &Path,
    mode: Option<DreamMode>,
    acp_command_override: Option<&str>,
) -> Result<Vec<DreamModelInfo>> {
    let cfg = load_dream_config(store_dir)?;
    let mut out = Vec::new();

    let include_local = mode.is_none() || mode == Some(DreamMode::Local);
    let include_managed = mode.is_none() || mode == Some(DreamMode::Managed);
    let include_byok = mode.is_none() || mode == Some(DreamMode::Byok);
    let include_acp = mode.is_none() || mode == Some(DreamMode::Acp);

    if include_local {
        out.push(DreamModelInfo {
            id: DEFAULT_LOCAL_MODEL.to_owned(),
            label: "Local deterministic".to_owned(),
            mode: DreamMode::Local,
            provider: "local".to_owned(),
            description: "Offline rule-based dedupe, contradiction check, and grouping.".to_owned(),
            recommended: true,
            available: true,
        });
    }

    if include_managed {
        out.extend(fetch_managed_models(store_dir).unwrap_or_else(|_| default_managed_models()));
    }

    if include_byok {
        out.extend(curated_byok_models());
    }

    if include_acp {
        let cmd = acp_command_override
            .or(cfg.acp_command.as_deref())
            .unwrap_or_else(|| default_acp_command(cfg.acp_agent.as_deref()));
        match probe_acp_models(cmd) {
            Ok(models) => out.extend(models),
            Err(err) => {
                if mode == Some(DreamMode::Acp) {
                    return Err(err);
                }
                tracing::debug!(error = %err, "ACP model probe skipped in combined listing");
            }
        }
    }

    Ok(out)
}

fn fetch_managed_models(store_dir: &Path) -> Result<Vec<DreamModelInfo>> {
    let Some(mut session) = load_cloud_session(store_dir)? else {
        return Ok(default_managed_models());
    };
    let base = session.server_url.trim_end_matches('/');
    let url = format!("{base}/api/v1/dream/config");
    let val = authed_cloud_get_json(store_dir, &mut session, &url)?;
    let Some(arr) = val.get("availableModels").and_then(Value::as_array) else {
        return Ok(default_managed_models());
    };
    let models: Vec<DreamModelInfo> = arr
        .iter()
        .filter_map(|m| {
            let id = m.get("id")?.as_str()?.to_owned();
            let label = m
                .get("label")
                .and_then(Value::as_str)
                .unwrap_or(&id)
                .to_owned();
            let description = m
                .get("description")
                .and_then(Value::as_str)
                .unwrap_or("Managed cloud inference model.")
                .to_owned();
            let recommended = m
                .get("recommended")
                .and_then(Value::as_bool)
                .unwrap_or(false);
            Some(DreamModelInfo {
                id,
                label,
                mode: DreamMode::Managed,
                provider: "managed".to_owned(),
                description,
                recommended,
                available: true,
            })
        })
        .collect();
    if models.is_empty() {
        Ok(default_managed_models())
    } else {
        Ok(models)
    }
}

/// Pulls non-secret Dream settings from Vigill Cloud into local `dream.json`.
///
/// Local `byok_api_key` and `byok_base_url` are NEVER modified or transmitted.
///
/// # Errors
///
/// Returns [`VigillError`] on authentication, HTTP, or filesystem failure.
pub fn sync_cloud_dream_config(store_dir: &Path) -> Result<bool> {
    let Some(mut session) = load_cloud_session(store_dir)? else {
        return Ok(false);
    };
    let base = session.server_url.trim_end_matches('/');
    let url = format!("{base}/api/v1/dream/config");
    let val = authed_cloud_get_json(store_dir, &mut session, &url)?;
    let Some(cloud_cfg) = val.get("config") else {
        return Ok(false);
    };

    let mut local = load_dream_config(store_dir)?;
    if let Some(enabled) = cloud_cfg.get("enabled").and_then(Value::as_bool) {
        local.enabled = enabled;
    }
    if let Some(mode_str) = cloud_cfg.get("mode").and_then(Value::as_str)
        && let Ok(parsed) = DreamMode::from_str(mode_str)
    {
        local.mode = parsed;
    }
    if let Some(model) = cloud_cfg.get("model").and_then(Value::as_str) {
        local.model = if model.trim().is_empty() {
            None
        } else {
            Some(model.trim().to_owned())
        };
    }
    if let Some(agent) = cloud_cfg.get("acpAgent").and_then(Value::as_str)
        && !agent.trim().is_empty()
    {
        local.acp_agent = Some(agent.trim().to_owned());
    }
    if let Some(prov) = cloud_cfg.get("byokProvider").and_then(Value::as_str)
        && let Ok(parsed) = ByokProvider::from_str(prov)
    {
        local.byok_provider = Some(parsed);
    }
    if let Some(sched_str) = cloud_cfg.get("schedule").and_then(Value::as_str)
        && let Ok(parsed) = DreamSchedule::from_str(sched_str)
    {
        local.schedule = parsed;
    }
    if let Some(thresh) = cloud_cfg.get("inboxThreshold").and_then(Value::as_u64) {
        local.inbox_threshold = usize::try_from(thresh).unwrap_or(12).clamp(1, 200);
    }
    if let Some(mins) = cloud_cfg.get("idleMinutes").and_then(Value::as_u64) {
        local.idle_minutes = mins.max(5);
    }
    if let Some(hours) = cloud_cfg.get("minHoursBetweenRuns").and_then(Value::as_u64) {
        local.min_hours_between_runs = hours.max(1);
    }
    if let Some(min_new) = cloud_cfg.get("minNewCapsules").and_then(Value::as_u64) {
        local.min_new_capsules = usize::try_from(min_new).unwrap_or(4).max(1);
    }
    save_dream_config(store_dir, &local)?;
    Ok(true)
}

/// Runs a complete Dream consolidation pass for the repository in `workspace`.
///
/// # Errors
///
/// Returns [`VigillError`] on ledger, configuration, backend, or filesystem failure.
pub fn run_dream(
    ledger: &mut MemoryLedger,
    workspace: &Path,
    opts: &DreamOptions,
) -> Result<DreamReport> {
    let ctx = detect_repo_context(workspace)?;
    run_dream_for_repo(ledger, workspace, &ctx.repo_id, &ctx.branch, opts)
}

/// Runs Dream consolidation for an explicit `(repo_id, branch)` scope.
///
/// # Errors
///
/// Returns [`VigillError`] on ledger, configuration, backend, or filesystem failure.
pub fn run_dream_for_repo(
    ledger: &mut MemoryLedger,
    workspace: &Path,
    repo_id: &RepoId,
    branch: &BranchName,
    opts: &DreamOptions,
) -> Result<DreamReport> {
    let start = Instant::now();
    let store_dir = ledger.store_dir().to_path_buf();

    if opts.sync_cloud_config
        && let Err(err) = sync_cloud_dream_config(&store_dir)
    {
        tracing::debug!(error = %err, "could not refresh cloud dream config; using local");
    }

    let cfg = load_dream_config(&store_dir)?;
    let mode = opts.mode.unwrap_or(cfg.mode);
    let model = opts
        .model
        .clone()
        .or_else(|| cfg.model.clone())
        .unwrap_or_else(|| default_model_for(mode, cfg.byok_provider));

    let Some(_lock) = LockGuard::acquire(&store_dir)? else {
        return Ok(skipped_report(
            mode,
            model,
            "another dream pass is currently running",
            opts.dry_run,
        ));
    };

    let mut state = load_dream_state(&store_dir)?;
    let active_all = ledger.list_active(repo_id, branch, false)?;
    let mut candidates: Vec<MemoryCapsule> = active_all
        .into_iter()
        .filter(|c| c.plane != Plane::Workstream)
        .collect();

    // Sort newest first and cap candidate count so prompts remain bounded.
    candidates.sort_by_key(|a| std::cmp::Reverse(a.created_at));
    candidates.truncate(cfg.max_candidates.clamp(2, 40));

    if !opts.force {
        if !cfg.enabled {
            return Ok(skipped_report(
                mode,
                model,
                "dream is disabled in dream.json",
                opts.dry_run,
            ));
        }
        if let Some(last) = state.last_run_at {
            let elapsed_hours = (Utc::now() - last).num_hours();
            if elapsed_hours < i64::try_from(cfg.min_hours_between_runs).unwrap_or(i64::MAX) {
                return Ok(skipped_report(
                    mode,
                    model,
                    "cooldown window has not elapsed yet",
                    opts.dry_run,
                ));
            }
        }
        let delta = candidates
            .len()
            .saturating_sub(state.last_run_capsule_count);
        if delta < cfg.min_new_capsules || candidates.len() < cfg.min_new_capsules {
            return Ok(skipped_report(
                mode,
                model,
                "not enough new memories since last dream run",
                opts.dry_run,
            ));
        }
    }

    if candidates.is_empty() {
        return Ok(skipped_report(
            mode,
            model,
            "no active memories available to consolidate",
            opts.dry_run,
        ));
    }

    let scrubbed = build_scrubbed_candidates(ledger, &candidates);
    let acp_cmd = opts
        .acp_command
        .as_deref()
        .or(cfg.acp_command.as_deref())
        .unwrap_or_else(|| default_acp_command(cfg.acp_agent.as_deref()));

    let (plan, effective_model, tokens_used) = match mode {
        DreamMode::Local => (run_local_dream(&candidates), model, 0),
        DreamMode::Acp => run_acp_dream(&scrubbed, acp_cmd, Some(&model))?,
        DreamMode::Managed => run_managed_dream(&store_dir, &scrubbed, &model)?,
        DreamMode::Byok => run_byok_dream(&cfg, &scrubbed, &model)?,
    };

    let (synthesized_created, contradictions_resolved, stale_archived) =
        apply_dream_plan(ledger, &candidates, repo_id, branch, &plan, opts.dry_run)?;

    if !opts.dry_run
        && (synthesized_created > 0 || contradictions_resolved > 0 || stale_archived > 0)
    {
        let _ = run_steward(ledger, workspace, repo_id, branch, Utc::now())?;
    }

    let duration_ms = u64::try_from(start.elapsed().as_millis()).unwrap_or(u64::MAX);
    let summary = if !plan.summary.trim().is_empty() {
        plan.summary.trim().to_owned()
    } else {
        format!(
            "synthesized={synthesized_created} resolved={contradictions_resolved} archived={stale_archived}"
        )
    };

    let record = DreamRunRecord {
        timestamp: Utc::now(),
        mode,
        model: effective_model.clone(),
        candidates_seen: candidates.len(),
        synthesized_created,
        contradictions_resolved,
        stale_archived,
        tokens_used,
        duration_ms,
        dry_run: opts.dry_run,
        summary: summary.clone(),
    };

    if !opts.dry_run {
        state.last_run_at = Some(record.timestamp);
        state.last_run_capsule_count = ledger
            .list_active(repo_id, branch, false)?
            .into_iter()
            .filter(|c| c.plane != Plane::Workstream)
            .count();
    }
    state.recent_runs.insert(0, record.clone());
    state.recent_runs.truncate(MAX_RECENT_RUNS);
    let _ = save_dream_state(&store_dir, &state);

    let cloud_reported = report_run_to_cloud(&store_dir, &record);

    Ok(DreamReport {
        mode,
        model: effective_model,
        skipped_reason: None,
        candidates_seen: candidates.len(),
        synthesized_created,
        contradictions_resolved,
        stale_archived,
        tokens_used,
        duration_ms,
        dry_run: opts.dry_run,
        summary,
        plan,
        cloud_reported,
    })
}

/// Runs a complete Dream consolidation pass directly on [`crate::brain::BrainStore`],
/// distilling `inbox/` items, synthesizing overlapping notes, resolving distant contradictions
/// (never touching `pinned: true` notes), adding bidirectional `links:`, synthesizing monthly
/// `milestones/YYYY-MM.md` rollups, and refreshing `_index.yaml`.
///
/// # Errors
///
/// Returns [`VigillError`] on configuration, backend, or filesystem failure.
pub fn run_brain_dream(
    brain: &mut crate::brain::BrainStore,
    opts: &DreamOptions,
) -> Result<DreamReport> {
    let start = Instant::now();
    let store_dir = brain.store_dir().to_path_buf();

    if opts.sync_cloud_config
        && let Err(err) = sync_cloud_dream_config(&store_dir)
    {
        tracing::debug!(error = %err, "could not refresh cloud dream config; using local");
    }

    let cfg = load_dream_config(&store_dir)?;
    let mode = opts.mode.unwrap_or(cfg.mode);
    let model = opts
        .model
        .clone()
        .or_else(|| cfg.model.clone())
        .unwrap_or_else(|| default_model_for(mode, cfg.byok_provider));

    let Some(_lock) = LockGuard::acquire(&store_dir)? else {
        return Ok(skipped_report(
            mode,
            model,
            "another dream pass is currently running",
            opts.dry_run,
        ));
    };

    let mut state = load_dream_state(&store_dir)?;
    let active_notes =
        brain.list_notes_filtered(None, Some(crate::brain::NoteStatus::Active), 500)?;
    let inbox_count = active_notes
        .iter()
        .filter(|n| n.kind == crate::brain::BrainKind::Inbox)
        .count();

    if opts.inbox_only {
        if !opts.force {
            if !cfg.enabled || cfg.schedule == DreamSchedule::Manual {
                return Ok(skipped_report(
                    mode,
                    model,
                    "automatic dream is paused or set to manual",
                    opts.dry_run,
                ));
            }
            if inbox_count < cfg.micro_dream_threshold.max(1) {
                return Ok(skipped_report(
                    mode,
                    model,
                    "inbox micro-dream threshold not yet reached",
                    opts.dry_run,
                ));
            }
            let elapsed_secs = state.last_micro_dream_at.map_or(u64::MAX, |last| {
                u64::try_from((Utc::now() - last).num_seconds().max(0)).unwrap_or(0)
            });
            if elapsed_secs < cfg.micro_dream_cooldown_secs {
                return Ok(skipped_report(
                    mode,
                    model,
                    "inbox micro-dream cooldown active",
                    opts.dry_run,
                ));
            }
            if !opts.dry_run
                && let Ok(Some(mut session)) = load_cloud_session(&store_dir)
                && let Ok(false) =
                    crate::cloud::claim_cloud_dream_lease(&store_dir, &mut session, 900)
            {
                return Ok(skipped_report(
                    mode,
                    model,
                    "another device holds the 15-min cloud dream lease",
                    false,
                ));
            }
        }
        if inbox_count == 0 {
            return Ok(skipped_report(
                mode,
                model,
                "no inbox notes to micro-dream",
                opts.dry_run,
            ));
        }
    } else if !opts.force {
        if !cfg.enabled || cfg.schedule == DreamSchedule::Manual {
            return Ok(skipped_report(
                mode,
                model,
                "automatic dream is paused or set to manual",
                opts.dry_run,
            ));
        }
        let elapsed_hours = state
            .last_run_at
            .map_or(i64::MAX, |last| (Utc::now() - last).num_hours());
        let schedule_due = match cfg.schedule {
            DreamSchedule::Daily => elapsed_hours >= 24,
            DreamSchedule::Weekly => elapsed_hours >= 168,
            DreamSchedule::Manual => false,
        };
        let inbox_due = inbox_count >= cfg.inbox_threshold.max(1) && elapsed_hours >= 2;
        if !schedule_due && !inbox_due {
            return Ok(skipped_report(
                mode,
                model,
                "periodic schedule and inbox threshold not yet due",
                opts.dry_run,
            ));
        }
        if !opts.dry_run
            && let Ok(Some(mut session)) = load_cloud_session(&store_dir)
            && let Ok(false) = crate::cloud::claim_cloud_dream_lease(&store_dir, &mut session, 900)
        {
            return Ok(skipped_report(
                mode,
                model,
                "another device holds the 15-min cloud dream lease",
                false,
            ));
        }
    }

    if active_notes.is_empty() {
        return Ok(skipped_report(
            mode,
            model,
            "no active brain notes to consolidate",
            opts.dry_run,
        ));
    }

    let candidates = if opts.inbox_only {
        let mut inbox: Vec<crate::brain::BrainNote> = active_notes
            .iter()
            .filter(|n| n.kind == crate::brain::BrainKind::Inbox)
            .cloned()
            .collect();
        inbox.sort_by_key(|a| std::cmp::Reverse(a.updated_at));
        inbox.truncate(cfg.max_candidates.clamp(2, 40));
        let mut ctx: Vec<crate::brain::BrainNote> = active_notes
            .into_iter()
            .filter(|n| n.kind != crate::brain::BrainKind::Inbox)
            .collect();
        ctx.sort_by_key(|a| std::cmp::Reverse(a.updated_at));
        ctx.truncate(16);
        inbox.extend(ctx);
        inbox
    } else {
        let mut all = active_notes;
        all.sort_by_key(|a| std::cmp::Reverse(a.updated_at));
        all.truncate(cfg.max_candidates.clamp(2, 40));
        all
    };

    let scrubbed = build_scrubbed_brain_candidates(brain, &candidates);
    let acp_cmd = opts
        .acp_command
        .as_deref()
        .or(cfg.acp_command.as_deref())
        .unwrap_or_else(|| default_acp_command(cfg.acp_agent.as_deref()));

    let (mut plan, effective_model, tokens_used) = match mode {
        DreamMode::Local => (
            run_local_brain_dream_scoped(&candidates, opts.inbox_only),
            model,
            0,
        ),
        DreamMode::Acp => run_acp_dream(&scrubbed, acp_cmd, Some(&model))?,
        DreamMode::Managed => run_managed_dream(&store_dir, &scrubbed, &model)?,
        DreamMode::Byok => run_byok_dream(&cfg, &scrubbed, &model)?,
    };

    // Enforce inbox-only scope strictly even for remote LLM backends: never archive or supersede
    // untouched non-inbox notes during micro-dreaming.
    if opts.inbox_only {
        let inbox_ids: HashSet<&str> = candidates
            .iter()
            .filter(|n| n.kind == crate::brain::BrainKind::Inbox)
            .map(|n| n.id.as_str())
            .collect();
        plan.archive_stale
            .retain(|item| inbox_ids.contains(item.id.trim()));
        plan.contradictions
            .retain(|c| c.loser_ids.iter().all(|lid| inbox_ids.contains(lid.trim())));
        plan.syntheses.retain(|s| {
            s.source_ids
                .iter()
                .any(|sid| inbox_ids.contains(sid.trim()))
        });
    }

    let (mut synthesized_created, contradictions_resolved, stale_archived) =
        apply_brain_dream_plan(brain, &candidates, &plan, opts.dry_run)?;

    // Ensure local periodic rollup generates/refreshes monthly milestone when >=3 active notes exist.
    if mode == DreamMode::Local && !opts.dry_run && !opts.inbox_only {
        synthesized_created += maybe_write_monthly_milestone(brain, &candidates)?;
    }

    if !opts.dry_run {
        let _ = brain.jit_maintain(Utc::now())?;
        crate::cloud::spawn_background_brain_push(store_dir.clone());
    }

    let duration_ms = u64::try_from(start.elapsed().as_millis()).unwrap_or(u64::MAX);
    let summary = if !plan.summary.trim().is_empty() {
        plan.summary.trim().to_owned()
    } else {
        format!(
            "distilled={} synthesized={synthesized_created} resolved={contradictions_resolved} archived={stale_archived}",
            plan.distill.len()
        )
    };

    let record = DreamRunRecord {
        timestamp: Utc::now(),
        mode,
        model: effective_model.clone(),
        candidates_seen: candidates.len(),
        synthesized_created,
        contradictions_resolved,
        stale_archived,
        tokens_used,
        duration_ms,
        dry_run: opts.dry_run,
        summary: summary.clone(),
    };

    if !opts.dry_run {
        if opts.inbox_only {
            state.last_micro_dream_at = Some(record.timestamp);
        } else {
            state.last_run_at = Some(record.timestamp);
            state.last_run_capsule_count = brain
                .list_notes_filtered(None, Some(crate::brain::NoteStatus::Active), 500)?
                .len();
            // Self-improve local neural adapter from implicit agent lookup feedback (skipped if <5).
            if let crate::neural::Embedder::Neural(model) = brain.embedder().clone()
                && let Ok(feedback) = brain.pending_lookup_feedback(64)
                && feedback.len() >= 5
            {
                let adapter_path =
                    crate::neural::model_dir_for(&store_dir, model.base_name()).join("adapter.bin");
                if crate::neural::update_adapter_from_feedback(&model, &adapter_path, &feedback)
                    .is_ok()
                {
                    let _ = brain.clear_lookup_feedback();
                }
            }
        }
    }
    state.recent_runs.insert(0, record.clone());
    state.recent_runs.truncate(MAX_RECENT_RUNS);
    let _ = save_dream_state(&store_dir, &state);
    let cloud_reported = report_run_to_cloud(&store_dir, &record);

    Ok(DreamReport {
        mode,
        model: effective_model,
        skipped_reason: None,
        candidates_seen: candidates.len(),
        synthesized_created,
        contradictions_resolved,
        stale_archived,
        tokens_used,
        duration_ms,
        dry_run: opts.dry_run,
        summary,
        plan,
        cloud_reported,
    })
}

/// Checks whether a periodic or inbox-threshold Dream pass is due for `brain`.
///
/// # Errors
///
/// Returns [`VigillError`] if config/state reads or backend execution fails.
pub fn maybe_run_periodic_dream(
    brain: &mut crate::brain::BrainStore,
) -> Result<Option<DreamReport>> {
    let report = run_brain_dream(
        brain,
        &DreamOptions {
            sync_cloud_config: true,
            ..Default::default()
        },
    )?;
    if report.skipped_reason.is_some() {
        Ok(None)
    } else {
        Ok(Some(report))
    }
}

/// Runs a scoped `inbox/`-only micro-dream when `micro_dream_threshold` and cooldown are met.
///
/// # Errors
///
/// Returns [`VigillError`] if config/state reads or backend execution fails.
pub fn maybe_run_inbox_micro_dream(
    brain: &mut crate::brain::BrainStore,
) -> Result<Option<DreamReport>> {
    let report = run_brain_dream(
        brain,
        &DreamOptions {
            inbox_only: true,
            sync_cloud_config: false,
            ..Default::default()
        },
    )?;
    if report.skipped_reason.is_some() {
        Ok(None)
    } else {
        Ok(Some(report))
    }
}

/// Spawns a non-blocking detached background thread to run [`maybe_run_inbox_micro_dream`].
///
/// Returns `true` if a worker thread was started, or `false` if one is already in flight.
#[must_use]
pub fn spawn_background_inbox_micro_dream(store_dir: PathBuf) -> bool {
    if MICRO_DREAM_IN_FLIGHT
        .compare_exchange(false, true, Ordering::AcqRel, Ordering::Acquire)
        .is_err()
    {
        return false;
    }
    let spawned = std::thread::Builder::new()
        .name("vigill-micro-dream".to_owned())
        .spawn(move || {
            let _guard = MicroDreamFlightGuard;
            let Ok(mut brain) = crate::brain::BrainStore::open(&store_dir) else {
                return;
            };
            match maybe_run_inbox_micro_dream(&mut brain) {
                Ok(Some(report)) => {
                    tracing::info!(
                        mode = %report.mode,
                        distilled = report.plan.distill.len(),
                        archived = report.stale_archived,
                        duration_ms = report.duration_ms,
                        "vigill background inbox micro-dream complete"
                    );
                }
                Ok(None) => {}
                Err(err) => {
                    tracing::debug!(error = %err, "vigill background inbox micro-dream skipped");
                }
            }
        });
    if spawned.is_err() {
        MICRO_DREAM_IN_FLIGHT.store(false, Ordering::Release);
        return false;
    }
    true
}

fn build_scrubbed_brain_candidates(
    brain: &crate::brain::BrainStore,
    candidates: &[crate::brain::BrainNote],
) -> Vec<ScrubbedCandidate> {
    let policy = brain.dlp_policy();
    candidates
        .iter()
        .map(|n| ScrubbedCandidate {
            id: n.id.clone(),
            kind: n.kind.as_str().to_owned(),
            trust: if n.pinned {
                "t0".to_owned()
            } else {
                "t2".to_owned()
            },
            title: truncate_chars(
                &SecretScrubber::scrub_with_policy(&n.title, policy).sanitized,
                180,
            ),
            body: truncate_chars(
                &SecretScrubber::scrub_with_policy(&n.body, policy).sanitized,
                700,
            ),
            created_at: n.created_at.to_rfc3339(),
            tags: n.labels.clone(),
            anchors: n.links.clone(),
        })
        .collect()
}

fn run_local_brain_dream_scoped(
    candidates: &[crate::brain::BrainNote],
    inbox_only: bool,
) -> DreamPlan {
    let mut plan = DreamPlan::default();
    let mut handled: HashSet<String> = HashSet::new();

    // 1. Distill unprocessed inbox notes into semantic role folders.
    for n in candidates {
        if n.kind != crate::brain::BrainKind::Inbox {
            continue;
        }
        let lower = format!("{} {}", n.title, n.body).to_ascii_lowercase();
        let target_kind =
            if lower.contains("failed") || lower.contains("error") || lower.contains("dead end") {
                "dead-end"
            } else if lower.contains("always use")
                || lower.contains("never use")
                || lower.contains("prefer")
            {
                "preference"
            } else if lower.contains("decided")
                || lower.contains("switched to")
                || lower.contains("use ")
            {
                "decision"
            } else if lower.contains("step") || lower.contains("run ") || lower.contains("deploy") {
                "procedure"
            } else {
                "fact"
            };
        plan.distill.push(DreamDistill {
            source_id: n.id.clone(),
            target_kind: target_kind.to_owned(),
            title: n.title.clone(),
            body: n.body.clone(),
            labels: n.labels.clone(),
            links: n.links.clone(),
        });
        handled.insert(n.id.clone());
    }

    if inbox_only {
        plan.summary = format!("Local inbox micro-dream: {} distilled.", plan.distill.len());
        return plan;
    }

    // 2. Detect polarity contradictions among non-inbox active notes (never targeting pinned notes).
    let non_inbox: Vec<&crate::brain::BrainNote> = candidates
        .iter()
        .filter(|n| !handled.contains(&n.id) && n.kind != crate::brain::BrainKind::Milestone)
        .collect();
    for i in 0..non_inbox.len() {
        for j in (i + 1)..non_inbox.len() {
            let a = non_inbox[i];
            let b = non_inbox[j];
            if handled.contains(&a.id) || handled.contains(&b.id) || a.kind != b.kind {
                continue;
            }
            let na = extract_nums(&a.title);
            let nb = extract_nums(&b.title);
            if !na.is_empty() && !nb.is_empty() && na != nb {
                continue;
            }
            let (pa, nega) = split_polarity(&a.title);
            let (pb, negb) = split_polarity(&b.title);
            let conflict = !nega.is_disjoint(&pb) || !negb.is_disjoint(&pa);
            let va = embed_text(&format!("{} {}", a.title, a.body));
            let vb = embed_text(&format!("{} {}", b.title, b.body));
            if conflict && cosine_similarity(&va, &vb) >= 0.30 {
                let (winner, loser) = if a.pinned && !b.pinned {
                    (a, b)
                } else if b.pinned && !a.pinned {
                    (b, a)
                } else if a.updated_at >= b.updated_at {
                    (a, b)
                } else {
                    (b, a)
                };
                if loser.pinned {
                    continue;
                }
                plan.contradictions.push(DreamContradiction {
                    winner_id: winner.id.clone(),
                    loser_ids: vec![loser.id.clone()],
                    reason: format!("contradicts `{}`", winner.title),
                });
                handled.insert(loser.id.clone());
            }
        }
    }

    // 3. Discover bidirectional 1-hop links by shared label/semantic overlap.
    for i in 0..non_inbox.len() {
        for j in (i + 1)..non_inbox.len() {
            let a = non_inbox[i];
            let b = non_inbox[j];
            if handled.contains(&a.id) || handled.contains(&b.id) {
                continue;
            }
            if a.links
                .iter()
                .any(|l| l.ends_with(&format!("/{}.md", b.id)))
            {
                continue;
            }
            let va = embed_text(&format!("{} {}", a.title, a.body));
            let vb = embed_text(&format!("{} {}", b.title, b.body));
            if cosine_similarity(&va, &vb) >= 0.48 && plan.links.len() < 12 {
                plan.links.push(DreamLink {
                    from_id: a.id.clone(),
                    to_id: b.id.clone(),
                });
            }
        }
    }

    plan.summary = format!(
        "Local brain dream: {} distilled, {} conflict(s), {} link(s).",
        plan.distill.len(),
        plan.contradictions.len(),
        plan.links.len()
    );
    plan
}

/// Applies a [`DreamPlan`] to a [`crate::brain::BrainStore`].
///
/// Multiple [`DreamDistill`] items sharing the same `source_id` are all saved before the source
/// note is archived once; distilled notes inherit the source timestamp, and `Milestone`
/// syntheses link to sources without superseding granular facts.
///
/// # Errors
///
/// Returns [`VigillError`] on filesystem or SQLite write failure.
pub fn apply_brain_dream_plan(
    brain: &mut crate::brain::BrainStore,
    candidates: &[crate::brain::BrainNote],
    plan: &DreamPlan,
    dry_run: bool,
) -> Result<(usize, usize, usize)> {
    let by_id: HashMap<&str, &crate::brain::BrainNote> =
        candidates.iter().map(|n| (n.id.as_str(), n)).collect();
    let mut synthesized = 0usize;
    let mut resolved = 0usize;
    let mut archived = 0usize;
    let mut retired: HashSet<String> = HashSet::new();
    let mut to_archive_distilled: Vec<String> = Vec::new();
    let mut queued_distill: HashSet<String> = HashSet::new();

    for d in &plan.distill {
        let Some(src) = by_id.get(d.source_id.trim()) else {
            continue;
        };
        if retired.contains(&src.id) {
            continue;
        }
        if !dry_run {
            let kind = crate::brain::BrainKind::from_str(&d.target_kind)
                .unwrap_or(crate::brain::BrainKind::Fact);
            let _ = brain.save(crate::brain::SaveNoteInput {
                kind,
                title: d.title.clone(),
                body: d.body.clone(),
                labels: d.labels.clone(),
                links: d.links.clone(),
                origin: src.origin.clone(),
                timestamp: Some(src.updated_at),
                ..Default::default()
            })?;
        }
        if queued_distill.insert(src.id.clone()) {
            to_archive_distilled.push(src.id.clone());
        }
        synthesized += 1;
    }

    for src_id in to_archive_distilled {
        if !dry_run {
            let _ = brain.archive_note(&src_id, "dream_distilled")?;
        }
        retired.insert(src_id);
        archived += 1;
    }

    for syn in &plan.syntheses {
        let title = syn.title.trim();
        let body = syn.body.trim();
        if title.is_empty() || body.is_empty() {
            continue;
        }
        let valid_sources: Vec<&crate::brain::BrainNote> = syn
            .source_ids
            .iter()
            .filter_map(|id| by_id.get(id.trim()).copied())
            .collect();
        if valid_sources.len() < 2 {
            continue;
        }
        let kind =
            crate::brain::BrainKind::from_str(&syn.kind).unwrap_or(crate::brain::BrainKind::Fact);
        let supersedes = if kind == crate::brain::BrainKind::Milestone {
            Vec::new()
        } else {
            valid_sources
                .iter()
                .filter(|s| !s.pinned)
                .map(|s| s.id.clone())
                .collect()
        };
        if !dry_run {
            let latest_ts = valid_sources.iter().map(|s| s.updated_at).max();
            let _ = brain.save(crate::brain::SaveNoteInput {
                kind,
                title: title.to_owned(),
                body: body.to_owned(),
                labels: syn.tags.clone(),
                links: valid_sources.iter().map(|s| s.rel_path()).collect(),
                supersedes,
                timestamp: latest_ts,
                ..Default::default()
            })?;
        }
        synthesized += 1;
    }

    for con in &plan.contradictions {
        let Some(winner) = by_id.get(con.winner_id.trim()) else {
            continue;
        };
        for lid in &con.loser_ids {
            let Some(loser) = by_id.get(lid.trim()) else {
                continue;
            };
            if loser.id == winner.id || loser.pinned || retired.contains(&loser.id) {
                continue;
            }
            if !dry_run {
                let _ = brain.archive_note(&loser.id, "superseded")?;
            }
            retired.insert(loser.id.clone());
            resolved += 1;
        }
    }

    for link in &plan.links {
        if !dry_run {
            let _ = brain.link_notes(&link.from_id, &link.to_id);
        }
    }

    for item in &plan.archive_stale {
        let Some(target) = by_id.get(item.id.trim()) else {
            continue;
        };
        if target.pinned || retired.contains(&target.id) {
            continue;
        }
        if !dry_run {
            let _ = brain.archive_note(&target.id, "dream_stale")?;
        }
        retired.insert(target.id.clone());
        archived += 1;
    }

    Ok((synthesized, resolved, archived))
}

fn maybe_write_monthly_milestone(
    brain: &mut crate::brain::BrainStore,
    candidates: &[crate::brain::BrainNote],
) -> Result<usize> {
    let month = Utc::now().format("%Y-%m").to_string();
    let non_inbox: Vec<&crate::brain::BrainNote> = candidates
        .iter()
        .filter(|n| {
            n.kind != crate::brain::BrainKind::Inbox
                && n.kind != crate::brain::BrainKind::Milestone
                && n.created_at.format("%Y-%m").to_string() == month
        })
        .collect();
    if non_inbox.len() < 3 {
        return Ok(0);
    }
    let bullets: Vec<String> = non_inbox
        .iter()
        .take(12)
        .map(|n| format!("- [{}] [[{}]]: {}", n.kind.as_str(), n.id, n.title))
        .collect();
    let body = format!(
        "Monthly summary of {} active notes captured in {month}:\n\n{}",
        non_inbox.len(),
        bullets.join("\n")
    );
    let _ = brain.save(crate::brain::SaveNoteInput {
        kind: crate::brain::BrainKind::Milestone,
        title: format!("Monthly Milestone {month}"),
        body,
        labels: vec!["milestone".to_owned(), month],
        links: non_inbox.iter().take(6).map(|n| n.rel_path()).collect(),
        ..Default::default()
    })?;
    Ok(1)
}

/// Checks whether an automatic idle Dream run is due (used by `vigill watch` on periodic ticks).
///
/// Errors are handled gracefully by the caller so background watching never stalls.
///
/// # Errors
///
/// Returns [`VigillError`] if config/state reads fail or the backend run errors.
pub fn maybe_run_idle_dream(
    ledger: &mut MemoryLedger,
    workspace: &Path,
) -> Result<Option<DreamReport>> {
    let store_dir = ledger.store_dir().to_path_buf();
    let cfg = load_dream_config(&store_dir)?;
    if !cfg.enabled {
        return Ok(None);
    }
    let state = load_dream_state(&store_dir)?;
    if let Some(last) = state.last_run_at {
        let elapsed_hours = (Utc::now() - last).num_hours();
        if elapsed_hours < i64::try_from(cfg.min_hours_between_runs).unwrap_or(i64::MAX) {
            return Ok(None);
        }
    }
    let report = run_dream(
        ledger,
        workspace,
        &DreamOptions {
            sync_cloud_config: true,
            ..Default::default()
        },
    )?;
    if report.skipped_reason.is_some() {
        Ok(None)
    } else {
        Ok(Some(report))
    }
}

fn skipped_report(mode: DreamMode, model: String, reason: &str, dry_run: bool) -> DreamReport {
    DreamReport {
        mode,
        model,
        skipped_reason: Some(reason.to_owned()),
        candidates_seen: 0,
        synthesized_created: 0,
        contradictions_resolved: 0,
        stale_archived: 0,
        tokens_used: 0,
        duration_ms: 0,
        dry_run,
        summary: reason.to_owned(),
        plan: DreamPlan::default(),
        cloud_reported: false,
    }
}

fn default_model_for(mode: DreamMode, provider: Option<ByokProvider>) -> String {
    match mode {
        DreamMode::Local => DEFAULT_LOCAL_MODEL.to_owned(),
        DreamMode::Managed => DEFAULT_MANAGED_MODEL.to_owned(),
        DreamMode::Byok => provider
            .unwrap_or(ByokProvider::OpenAi)
            .default_model()
            .to_owned(),
        DreamMode::Acp => "default".to_owned(),
    }
}

fn default_acp_command(agent: Option<&str>) -> &'static str {
    match agent.map(|s| s.to_ascii_lowercase()).as_deref() {
        Some("claude" | "claude-code") => "claude acp --stdio",
        Some("codex") => "codex acp --stdio",
        _ => DEFAULT_ACP_COMMAND,
    }
}

fn build_scrubbed_candidates(
    ledger: &MemoryLedger,
    candidates: &[MemoryCapsule],
) -> Vec<ScrubbedCandidate> {
    let policy = ledger.dlp_policy();
    candidates
        .iter()
        .map(|c| {
            let title = SecretScrubber::scrub_with_policy(&c.title, policy).sanitized;
            let body = SecretScrubber::scrub_with_policy(&c.body, policy).sanitized;
            let anchors = c
                .anchors
                .iter()
                .map(|a| match &a.symbol_fqn {
                    Some(sym) => format!("{}::{sym}", a.file_path),
                    None => a.file_path.clone(),
                })
                .collect();
            ScrubbedCandidate {
                id: c.id.to_string(),
                kind: format!("{:?}", c.kind).to_ascii_lowercase(),
                trust: match c.trust_tier {
                    TrustTier::T0HumanAuthoritative => "t0".to_owned(),
                    TrustTier::T1VerifiedExecution => "t1".to_owned(),
                    TrustTier::T2AgentObservation => "t2".to_owned(),
                    TrustTier::T3UntrustedExternal => "t3".to_owned(),
                },
                title: truncate_chars(&title, 180),
                body: truncate_chars(&body, 700),
                created_at: c.created_at.to_rfc3339(),
                tags: c.tags.clone(),
                anchors,
            }
        })
        .collect()
}

fn build_user_prompt(candidates: &[ScrubbedCandidate]) -> Result<String> {
    let mut json_str = serde_json::to_string_pretty(candidates)?;
    if json_str.len() > MAX_PROMPT_BYTES {
        let mut trimmed = candidates.to_vec();
        while !trimmed.is_empty() {
            trimmed.pop();
            let attempt = serde_json::to_string_pretty(&trimmed)?;
            if attempt.len() <= MAX_PROMPT_BYTES {
                json_str = attempt;
                break;
            }
        }
    }
    Ok(format!("Consolidate these active memories:\n\n{json_str}"))
}

fn truncate_chars(text: &str, max: usize) -> String {
    let mut out: String = text.chars().take(max).collect();
    if text.chars().count() > max {
        out.push_str("...");
    }
    out
}

/// Deterministic zero-LLM consolidation backend.
fn run_local_dream(candidates: &[MemoryCapsule]) -> DreamPlan {
    let mut plan = DreamPlan::default();
    let mut handled: HashSet<CapsuleId> = HashSet::new();

    // 1. Detect direct polarity contradictions (same anchor scope & high semantic similarity).
    let embeddings: Vec<_> = candidates
        .iter()
        .map(|c| {
            let text = format!("{} {}", c.title, c.body);
            let vec = embed_text(&text);
            let (pos, neg) = split_polarity(&c.title);
            let nums = extract_nums(&c.title);
            let scope = c
                .anchors
                .first()
                .map(|a| (a.file_path.as_str(), a.symbol_fqn.as_deref()));
            (c, vec, pos, neg, nums, scope)
        })
        .collect();

    for i in 0..embeddings.len() {
        for j in (i + 1)..embeddings.len() {
            let (a, va, pos_a, neg_a, num_a, scope_a) = &embeddings[i];
            let (b, vb, pos_b, neg_b, num_b, scope_b) = &embeddings[j];
            if handled.contains(&a.id) || handled.contains(&b.id) {
                continue;
            }
            if scope_a != scope_b || a.kind != b.kind {
                continue;
            }
            if !num_a.is_empty() && !num_b.is_empty() && num_a != num_b {
                continue;
            }
            let sim = cosine_similarity(va, vb);
            let polarity_conflict = !neg_a.is_disjoint(pos_b) || !neg_b.is_disjoint(pos_a);
            if polarity_conflict && sim >= 0.30 {
                let (winner, loser) = pick_winner(a, b);
                if loser.trust_tier == TrustTier::T0HumanAuthoritative {
                    continue;
                }
                plan.contradictions.push(DreamContradiction {
                    winner_id: winner.id.to_string(),
                    loser_ids: vec![loser.id.to_string()],
                    reason: format!("contradicts `{}` on the same topic", winner.title),
                });
                handled.insert(loser.id.clone());
            }
        }
    }

    // 2. Group complementary non-dream capsules sharing an anchor or strong semantic similarity.
    let mut groups: BTreeMap<String, Vec<&MemoryCapsule>> = BTreeMap::new();
    for c in candidates {
        if handled.contains(&c.id)
            || c.tags
                .iter()
                .any(|t| matches!(t.as_str(), "dream" | "progress" | "episode"))
        {
            continue;
        }
        let key = if let Some(anchor) = c.anchors.first() {
            format!(
                "anchor:{}:{}",
                anchor.file_path,
                anchor.symbol_fqn.as_deref().unwrap_or("")
            )
        } else {
            let stem_key = tokenize_and_stem(&c.title)
                .into_iter()
                .take(2)
                .collect::<Vec<_>>()
                .join("-");
            if stem_key.is_empty() {
                continue;
            }
            format!("topic:{:?}:{stem_key}", c.kind).to_ascii_lowercase()
        };
        groups.entry(key).or_default().push(c);
    }

    for (_key, members) in groups {
        if members.len() < 2 {
            continue;
        }
        // Only merge if there is meaningful lexical/semantic overlap.
        let v0 = embed_text(&format!("{} {}", members[0].title, members[0].body));
        let related: Vec<&MemoryCapsule> = members
            .into_iter()
            .filter(|m| {
                let vm = embed_text(&format!("{} {}", m.title, m.body));
                cosine_similarity(&v0, &vm) >= 0.35
            })
            .collect();
        if related.len() < 2 {
            continue;
        }

        let mut sorted_ids: Vec<String> = related.iter().map(|c| c.id.to_string()).collect();
        sorted_ids.sort();
        let already_synthesized = candidates.iter().any(|existing| {
            if !existing.tags.iter().any(|t| t == "dream") {
                return false;
            }
            let mut pids: Vec<String> = existing
                .parent_ids
                .iter()
                .map(ToString::to_string)
                .collect();
            pids.sort();
            pids == sorted_ids
        });
        if already_synthesized {
            continue;
        }

        let source_ids: Vec<String> = related.iter().map(|c| c.id.to_string()).collect();
        let worst_tier = related
            .iter()
            .map(|c| c.trust_tier)
            .max()
            .unwrap_or(TrustTier::T2AgentObservation);
        let tier_str = match worst_tier {
            TrustTier::T0HumanAuthoritative | TrustTier::T1VerifiedExecution => "t1",
            TrustTier::T2AgentObservation => "t2",
            TrustTier::T3UntrustedExternal => "t3",
        };
        let bullets: Vec<String> = related
            .iter()
            .map(|c| {
                format!(
                    "- {}: {}",
                    c.title.trim(),
                    truncate_chars(c.body.trim(), 160)
                )
            })
            .collect();
        let mut tags = vec!["dream".to_owned(), "consolidated".to_owned()];
        for c in &related {
            for t in &c.tags {
                if !tags.contains(t) && tags.len() < 8 {
                    tags.push(t.clone());
                }
            }
        }
        let title = format!("Consolidated: {}", truncate_chars(&related[0].title, 90));
        for c in &related {
            handled.insert(c.id.clone());
        }
        plan.syntheses.push(DreamSynthesis {
            source_ids,
            title,
            body: bullets.join("\n"),
            kind: kind_to_str(related[0].kind).to_owned(),
            trust_tier: Some(tier_str.to_owned()),
            tags,
        });
    }

    // 3. Lossless episodic rollups: collapse >= 3 progress-tagged or older (>= 14d) active
    //    non-T0/non-episode capsules within the same calendar month into one Episode summary
    //    whose `parent_ids` link straight back to every raw source capsule.
    let now = Utc::now();
    let mut monthly_buckets: BTreeMap<String, Vec<&MemoryCapsule>> = BTreeMap::new();
    for c in candidates {
        if handled.contains(&c.id)
            || c.plane == Plane::Workstream
            || c.trust_tier == TrustTier::T0HumanAuthoritative
            || c.tags.iter().any(|t| t == "episode")
        {
            continue;
        }
        let is_progress = c.tags.iter().any(|t| t == "progress");
        let is_older = (now - c.created_at).num_days() >= 14;
        if is_progress || is_older {
            let month = c.created_at.format("%Y-%m").to_string();
            monthly_buckets.entry(month).or_default().push(c);
        }
    }

    for (month, mut members) in monthly_buckets {
        if members.len() < 3 {
            continue;
        }
        members.sort_by_key(|c| c.created_at);
        let source_ids: Vec<String> = members.iter().map(|c| c.id.to_string()).collect();
        let worst_tier = members
            .iter()
            .map(|c| c.trust_tier)
            .max()
            .unwrap_or(TrustTier::T2AgentObservation);
        let tier_str = match worst_tier {
            TrustTier::T0HumanAuthoritative | TrustTier::T1VerifiedExecution => "t1",
            TrustTier::T2AgentObservation => "t2",
            TrustTier::T3UntrustedExternal => "t3",
        };
        let bullets: Vec<String> = members
            .iter()
            .map(|c| {
                let date = c.created_at.format("%Y-%m-%d");
                format!(
                    "- [{date}] {}: {}",
                    c.title.trim(),
                    truncate_chars(c.body.trim().replace('\n', " ").as_str(), 140)
                )
            })
            .collect();
        let mut tags = vec![
            "dream".to_owned(),
            "episode".to_owned(),
            "consolidated".to_owned(),
        ];
        for c in &members {
            for t in &c.tags {
                if !matches!(t.as_str(), "progress" | "git_commit" | "tap")
                    && !tags.contains(t)
                    && tags.len() < 8
                {
                    tags.push(t.clone());
                }
            }
        }
        let latest_title = members.last().map_or("milestones", |c| c.title.as_str());
        let title = format!("Episode ({month}): {}", truncate_chars(latest_title, 80));
        plan.syntheses.push(DreamSynthesis {
            source_ids,
            title,
            body: bullets.join("\n"),
            kind: "fact".to_owned(),
            trust_tier: Some(tier_str.to_owned()),
            tags,
        });
    }

    plan.summary = format!(
        "Local pass found {} synthesis group(s) and {} contradiction(s).",
        plan.syntheses.len(),
        plan.contradictions.len()
    );
    plan
}

fn pick_winner<'a>(
    a: &'a MemoryCapsule,
    b: &'a MemoryCapsule,
) -> (&'a MemoryCapsule, &'a MemoryCapsule) {
    if a.trust_tier < b.trust_tier {
        (a, b)
    } else if b.trust_tier < a.trust_tier {
        (b, a)
    } else if a.created_at >= b.created_at {
        (a, b)
    } else {
        (b, a)
    }
}

fn split_polarity(text: &str) -> (HashSet<String>, HashSet<String>) {
    let mut pos = HashSet::new();
    let mut neg = HashSet::new();
    let mut neg_window = 0usize;
    for stem in tokenize_and_stem(text) {
        if matches!(
            stem.as_str(),
            "not" | "never" | "don" | "dont" | "no" | "avoid" | "without" | "forbid" | "disable"
        ) {
            neg_window = 1;
            continue;
        }
        if matches!(stem.as_str(), "always" | "use" | "do" | "prefer" | "must") {
            continue;
        }
        if neg_window > 0 {
            neg.insert(stem);
            neg_window -= 1;
        } else {
            pos.insert(stem);
        }
    }
    (pos, neg)
}

fn extract_nums(text: &str) -> HashSet<String> {
    text.split(|c: char| !c.is_ascii_alphanumeric())
        .filter(|tok| !tok.is_empty() && tok.chars().any(|c| c.is_ascii_digit()))
        .map(str::to_ascii_lowercase)
        .collect()
}

fn kind_to_str(kind: MemoryKind) -> &'static str {
    match kind {
        MemoryKind::Rule => "rule",
        MemoryKind::Fact => "fact",
        MemoryKind::Decision => "decision",
        MemoryKind::Procedure => "procedure",
        MemoryKind::DeadEnd => "dead_end",
        MemoryKind::Preference => "preference",
        MemoryKind::Workstream => "workstream",
    }
}

fn parse_kind_safe(raw: &str) -> MemoryKind {
    match raw.trim().to_ascii_lowercase().as_str() {
        "decision" => MemoryKind::Decision,
        "procedure" => MemoryKind::Procedure,
        "preference" => MemoryKind::Preference,
        "dead_end" | "dead-end" => MemoryKind::DeadEnd,
        _ => MemoryKind::Fact,
    }
}

/// Validates and applies a [`DreamPlan`] to the ledger under strict taint and T0 safety guards.
fn apply_dream_plan(
    ledger: &mut MemoryLedger,
    candidates: &[MemoryCapsule],
    repo_id: &RepoId,
    branch: &BranchName,
    plan: &DreamPlan,
    dry_run: bool,
) -> Result<(usize, usize, usize)> {
    let mut by_full: HashMap<String, &MemoryCapsule> = HashMap::new();
    let mut by_short: HashMap<String, &MemoryCapsule> = HashMap::new();
    for c in candidates {
        by_full.insert(c.id.to_string(), c);
        by_short.insert(c.id.short().to_owned(), c);
    }
    let resolve = |raw: &str| -> Option<&MemoryCapsule> {
        let trimmed = raw.trim();
        by_full
            .get(trimmed)
            .copied()
            .or_else(|| by_short.get(trimmed).copied())
    };

    let mut synthesized = 0usize;
    let mut resolved = 0usize;
    let mut archived = 0usize;
    let mut retired: HashSet<CapsuleId> = HashSet::new();

    for syn in &plan.syntheses {
        let title = syn.title.trim();
        let body = syn.body.trim();
        if title.is_empty() || body.is_empty() {
            continue;
        }
        let mut sources = Vec::new();
        let mut seen_src = HashSet::new();
        for sid in &syn.source_ids {
            if let Some(c) = resolve(sid)
                && seen_src.insert(c.id.clone())
            {
                sources.push(c);
            }
        }
        if sources.len() < 2 {
            continue;
        }

        // Conservative trust ceiling:
        // - Worst (highest enum discriminant = lowest trust) source caps the output trust.
        // - Dream NEVER mints T0HumanAuthoritative rules on its own (ceiling is T1).
        let source_floor = sources
            .iter()
            .map(|c| c.trust_tier)
            .max()
            .unwrap_or(TrustTier::T2AgentObservation);
        let ceiling = if source_floor == TrustTier::T0HumanAuthoritative {
            TrustTier::T1VerifiedExecution
        } else {
            source_floor
        };
        let requested = syn
            .trust_tier
            .as_deref()
            .and_then(|s| TrustTier::from_str(s).ok())
            .unwrap_or(ceiling);
        let final_tier = requested.max(ceiling);

        let parent_ids: Vec<CapsuleId> = sources.iter().map(|c| c.id.clone()).collect();
        let mut tags: Vec<String> = syn
            .tags
            .iter()
            .map(|t| t.trim().to_owned())
            .filter(|t| !t.is_empty())
            .collect();
        if !tags.iter().any(|t| t == "dream") {
            tags.push("dream".to_owned());
        }

        let mut anchors = Vec::new();
        let mut seen_anchors = HashSet::new();
        for c in &sources {
            for a in &c.anchors {
                let key = format!("{}::{}", a.file_path, a.symbol_fqn.as_deref().unwrap_or(""));
                if seen_anchors.insert(key) && anchors.len() < 4 {
                    anchors.push(a.clone());
                }
            }
        }

        let is_episode = tags.iter().any(|t| t == "episode");

        if !dry_run {
            let _ = ledger.append(NewCapsule {
                parent_ids,
                plane: Plane::Anchored,
                kind: parse_kind_safe(&syn.kind),
                trust_tier: final_tier,
                repo_id: repo_id.clone(),
                branch: branch.clone(),
                title: title.to_owned(),
                body: body.to_owned(),
                tags,
                anchors,
                origin: HarnessOrigin::new(
                    HarnessKind::Generic,
                    Some("vigill-dream".to_owned()),
                    None,
                ),
                workstream: None,
            })?;
            // For lossless episodic rollups, cold-archive raw non-T0 source capsules while
            // keeping them 1-hop reachable via the Episode's `parent_ids` and Cold recall.
            if is_episode {
                for src in &sources {
                    if src.trust_tier != TrustTier::T0HumanAuthoritative
                        && !retired.contains(&src.id)
                    {
                        ledger.archive(&src.id, "dream_consolidated")?;
                        retired.insert(src.id.clone());
                        archived += 1;
                    }
                }
            }
        }
        synthesized += 1;
    }

    for con in &plan.contradictions {
        let Some(winner) = resolve(&con.winner_id) else {
            continue;
        };
        for lid in &con.loser_ids {
            let Some(loser) = resolve(lid) else {
                continue;
            };
            if loser.id == winner.id || retired.contains(&loser.id) {
                continue;
            }
            if loser.trust_tier == TrustTier::T0HumanAuthoritative {
                tracing::warn!(id = %loser.id.short(), "dream skipped superseding T0 authoritative capsule");
                continue;
            }
            if !dry_run {
                ledger.supersede(&loser.id, &winner.id)?;
            }
            retired.insert(loser.id.clone());
            resolved += 1;
        }
    }

    for item in &plan.archive_stale {
        let Some(target) = resolve(&item.id) else {
            continue;
        };
        if retired.contains(&target.id) {
            continue;
        }
        if target.trust_tier == TrustTier::T0HumanAuthoritative {
            tracing::warn!(id = %target.id.short(), "dream skipped archiving T0 authoritative capsule");
            continue;
        }
        let reason = if item.reason.trim().is_empty() {
            "dream_stale".to_owned()
        } else {
            format!("dream_stale: {}", truncate_chars(item.reason.trim(), 120))
        };
        if !dry_run {
            ledger.archive(&target.id, &reason)?;
        }
        retired.insert(target.id.clone());
        archived += 1;
    }

    Ok((synthesized, resolved, archived))
}

/// Extracts a [`DreamPlan`] from raw LLM text, accepting pure JSON, ```` ```json ```` fences, or the first `{...}` object.
///
/// # Errors
///
/// Returns [`VigillError::Crypto`] if no valid JSON plan object can be parsed.
pub fn extract_json_plan(raw: &str) -> Result<DreamPlan> {
    let trimmed = raw.trim();
    if let Ok(plan) = serde_json::from_str::<DreamPlan>(trimmed) {
        return Ok(plan);
    }

    if let Some(start_fence) = trimmed.find("```") {
        let after_fence = &trimmed[start_fence + 3..];
        let body = after_fence
            .strip_prefix("json")
            .or_else(|| after_fence.strip_prefix("JSON"))
            .unwrap_or(after_fence);
        if let Some(end_fence) = body.find("```") {
            let candidate = body[..end_fence].trim();
            if let Ok(plan) = serde_json::from_str::<DreamPlan>(candidate) {
                return Ok(plan);
            }
        }
    }

    let first_brace = trimmed.find('{');
    let last_brace = trimmed.rfind('}');
    if let (Some(start), Some(end)) = (first_brace, last_brace)
        && end > start
    {
        let slice = &trimmed[start..=end];
        if let Ok(plan) = serde_json::from_str::<DreamPlan>(slice) {
            return Ok(plan);
        }
    }

    Err(VigillError::Crypto(format!(
        "dream backend returned unparseable JSON plan: {}",
        truncate_chars(trimmed, 240)
    )))
}

// ---------------------------------------------------------------------------
// Managed Dreaming (Vigill Cloud stateless Workers AI proxy)
// ---------------------------------------------------------------------------

fn run_managed_dream(
    store_dir: &Path,
    candidates: &[ScrubbedCandidate],
    model: &str,
) -> Result<(DreamPlan, String, u64)> {
    let mut session = load_cloud_session(store_dir)?.ok_or_else(|| {
        VigillError::Crypto("not signed in to Vigill Cloud; run `vigill login` first".to_owned())
    })?;
    let base = session.server_url.trim_end_matches('/');
    let url = format!("{base}/api/v1/dream/synthesize");
    let body = json!({
        "model": model,
        "candidates": candidates,
    });
    let resp = authed_cloud_post_json(store_dir, &mut session, &url, &body)?;
    let effective_model = resp
        .get("model")
        .and_then(Value::as_str)
        .unwrap_or(model)
        .to_owned();
    let tokens_used = resp.get("tokensUsed").and_then(Value::as_u64).unwrap_or(0);

    let plan = if let Some(plan_val) = resp.get("plan") {
        serde_json::from_value(plan_val.clone())?
    } else if let Some(raw_text) = resp.get("rawText").and_then(Value::as_str) {
        extract_json_plan(raw_text)?
    } else {
        return Err(VigillError::Crypto(
            "managed dream response missing `plan` and `rawText`".to_owned(),
        ));
    };

    Ok((plan, effective_model, tokens_used))
}

fn report_run_to_cloud(store_dir: &Path, record: &DreamRunRecord) -> bool {
    let Ok(Some(mut session)) = load_cloud_session(store_dir) else {
        return false;
    };
    let base = session.server_url.trim_end_matches('/');
    let url = format!("{base}/api/v1/dream/runs");
    let payload = json!({
        "mode": record.mode.as_str(),
        "model": record.model,
        "candidatesSeen": record.candidates_seen,
        "synthesizedCreated": record.synthesized_created,
        "contradictionsResolved": record.contradictions_resolved,
        "staleArchived": record.stale_archived,
        "tokensUsed": record.tokens_used,
        "durationMs": record.duration_ms,
        "dryRun": record.dry_run,
    });
    authed_cloud_post_json(store_dir, &mut session, &url, &payload).is_ok()
}

// ---------------------------------------------------------------------------
// BYOK Backend (Direct local HTTPS calls — keys never leave machine)
// ---------------------------------------------------------------------------

fn resolve_byok_key(cfg: &DreamConfig, provider: ByokProvider) -> Option<String> {
    if let Some(ref k) = cfg.byok_api_key
        && !k.trim().is_empty()
    {
        return Some(k.trim().to_owned());
    }
    for var in provider.env_var_names() {
        if let Ok(val) = std::env::var(var)
            && !val.trim().is_empty()
        {
            return Some(val.trim().to_owned());
        }
    }
    None
}

fn run_byok_dream(
    cfg: &DreamConfig,
    candidates: &[ScrubbedCandidate],
    model: &str,
) -> Result<(DreamPlan, String, u64)> {
    let provider = cfg.byok_provider.unwrap_or(ByokProvider::OpenAi);
    let api_key = resolve_byok_key(cfg, provider);
    if api_key.is_none() && provider != ByokProvider::Ollama {
        return Err(VigillError::Crypto(format!(
            "missing API key for BYOK provider `{provider}`; set it via `vigill dream config` or {}",
            provider.env_var_names().join(" / ")
        )));
    }
    let base_url = cfg
        .byok_base_url
        .as_deref()
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| provider.default_base_url())
        .trim_end_matches('/');
    if base_url.is_empty() {
        return Err(VigillError::Validation {
            field: "byok_base_url",
            reason: "custom BYOK provider requires --base-url".to_owned(),
        });
    }

    let user_prompt = build_user_prompt(candidates)?;
    let (raw_text, tokens) = match provider {
        ByokProvider::Anthropic => call_anthropic(
            base_url,
            api_key.as_deref().unwrap_or(""),
            model,
            &user_prompt,
        )?,
        ByokProvider::Gemini => call_gemini(
            base_url,
            api_key.as_deref().unwrap_or(""),
            model,
            &user_prompt,
        )?,
        ByokProvider::OpenAi
        | ByokProvider::OpenRouter
        | ByokProvider::Ollama
        | ByokProvider::Custom => call_openai_compat(
            base_url,
            api_key.as_deref(),
            model,
            &user_prompt,
            provider == ByokProvider::OpenAi || provider == ByokProvider::Ollama,
        )?,
    };

    let plan = extract_json_plan(&raw_text)?;
    Ok((plan, model.to_owned(), tokens))
}

fn call_openai_compat(
    base_url: &str,
    api_key: Option<&str>,
    model: &str,
    user_prompt: &str,
    force_json_format: bool,
) -> Result<(String, u64)> {
    let url = format!("{base_url}/chat/completions");
    let mut payload = json!({
        "model": model,
        "temperature": 0.1,
        "messages": [
            { "role": "system", "content": DREAM_SYSTEM_PROMPT },
            { "role": "user", "content": user_prompt }
        ]
    });
    if force_json_format {
        payload["response_format"] = json!({ "type": "json_object" });
    }
    let agent = ureq::AgentBuilder::new()
        .timeout(std::time::Duration::from_secs(45))
        .build();
    let mut req = agent.post(&url).set("Content-Type", "application/json");
    if let Some(key) = api_key
        && !key.is_empty()
    {
        req = req.set("Authorization", &format!("Bearer {key}"));
    }
    let resp: Value = req
        .send_json(payload)
        .map_err(|e| VigillError::Crypto(format!("BYOK request failed ({url}): {e}")))?
        .into_json()
        .map_err(|e| VigillError::Crypto(format!("invalid BYOK JSON response: {e}")))?;

    let text = resp
        .pointer("/choices/0/message/content")
        .and_then(Value::as_str)
        .ok_or_else(|| VigillError::Crypto("BYOK response missing message content".to_owned()))?
        .to_owned();
    let tokens = resp
        .pointer("/usage/total_tokens")
        .and_then(Value::as_u64)
        .unwrap_or(0);
    Ok((text, tokens))
}

fn call_anthropic(
    base_url: &str,
    api_key: &str,
    model: &str,
    user_prompt: &str,
) -> Result<(String, u64)> {
    let url = format!("{base_url}/v1/messages");
    let payload = json!({
        "model": model,
        "max_tokens": 2048,
        "temperature": 0.1,
        "system": DREAM_SYSTEM_PROMPT,
        "messages": [
            { "role": "user", "content": user_prompt }
        ]
    });
    let agent = ureq::AgentBuilder::new()
        .timeout(std::time::Duration::from_secs(45))
        .build();
    let resp: Value = agent
        .post(&url)
        .set("x-api-key", api_key)
        .set("anthropic-version", "2023-06-01")
        .set("Content-Type", "application/json")
        .send_json(payload)
        .map_err(|e| VigillError::Crypto(format!("Anthropic request failed: {e}")))?
        .into_json()
        .map_err(|e| VigillError::Crypto(format!("invalid Anthropic response: {e}")))?;

    let text = resp
        .pointer("/content/0/text")
        .and_then(Value::as_str)
        .ok_or_else(|| VigillError::Crypto("Anthropic response missing text block".to_owned()))?
        .to_owned();
    let in_tok = resp
        .pointer("/usage/input_tokens")
        .and_then(Value::as_u64)
        .unwrap_or(0);
    let out_tok = resp
        .pointer("/usage/output_tokens")
        .and_then(Value::as_u64)
        .unwrap_or(0);
    Ok((text, in_tok.saturating_add(out_tok)))
}

fn call_gemini(
    base_url: &str,
    api_key: &str,
    model: &str,
    user_prompt: &str,
) -> Result<(String, u64)> {
    let url = format!("{base_url}/v1beta/models/{model}:generateContent");
    let payload = json!({
        "systemInstruction": {
            "parts": [{ "text": DREAM_SYSTEM_PROMPT }]
        },
        "contents": [{
            "role": "user",
            "parts": [{ "text": user_prompt }]
        }],
        "generationConfig": {
            "temperature": 0.1,
            "responseMimeType": "application/json"
        }
    });
    let agent = ureq::AgentBuilder::new()
        .timeout(std::time::Duration::from_secs(45))
        .build();
    let resp: Value = agent
        .post(&url)
        .set("Content-Type", "application/json")
        .set("x-goog-api-key", api_key)
        .send_json(payload)
        .map_err(|e| {
            let status = match e {
                ureq::Error::Status(code, _) => format!("HTTP {code}"),
                ureq::Error::Transport(_) => "transport error".to_owned(),
            };
            VigillError::Crypto(format!("Gemini request failed: {status}"))
        })?
        .into_json()
        .map_err(|e| VigillError::Crypto(format!("invalid Gemini response: {e}")))?;

    let text = resp
        .pointer("/candidates/0/content/parts/0/text")
        .and_then(Value::as_str)
        .ok_or_else(|| VigillError::Crypto("Gemini response missing text part".to_owned()))?
        .to_owned();
    let tokens = resp
        .pointer("/usageMetadata/totalTokenCount")
        .and_then(Value::as_u64)
        .unwrap_or(0);
    Ok((text, tokens))
}

// ---------------------------------------------------------------------------
// ACP v1 Stdio Client (Agent Client Protocol — verified live with `agy acp --stdio`)
// ---------------------------------------------------------------------------

struct ChildGuard(Child);

impl Drop for ChildGuard {
    fn drop(&mut self) {
        let _ = self.0.kill();
        let _ = self.0.wait();
    }
}

fn spawn_acp_process(command_line: &str) -> Result<ChildGuard> {
    let parts: Vec<&str> = command_line.split_whitespace().collect();
    let Some((program, args)) = parts.split_first() else {
        return Err(VigillError::Validation {
            field: "acp_command",
            reason: "ACP command cannot be empty".to_owned(),
        });
    };
    let child = Command::new(program)
        .args(args)
        .env("VIGILL_INTERNAL_SUBPROCESS", "1")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|e| VigillError::Crypto(format!("failed to start ACP agent `{program}`: {e}")))?;
    Ok(ChildGuard(child))
}

fn send_acp_json<W: Write>(writer: &mut W, msg: &Value) -> Result<()> {
    serde_json::to_writer(&mut *writer, msg)?;
    writer.write_all(b"\n")?;
    writer.flush()?;
    Ok(())
}

fn read_acp_until_id<R: BufRead>(
    reader: &mut R,
    expected_id: u64,
    chunk_sink: Option<&mut String>,
) -> Result<Value> {
    let mut sink = chunk_sink;
    let mut line = String::new();
    loop {
        line.clear();
        let bytes = reader.read_line(&mut line)?;
        if bytes == 0 {
            return Err(VigillError::Crypto(
                "ACP agent closed stdout unexpectedly".to_owned(),
            ));
        }
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        let Ok(msg) = serde_json::from_str::<Value>(trimmed) else {
            continue;
        };

        // Streamed session/update chunks (supports both `sessionUpdate` and spec `type` field).
        if msg.get("method").and_then(Value::as_str) == Some("session/update")
            && let Some(ref mut buf) = sink
            && let Some(update) = msg.pointer("/params/update")
        {
            let kind = update
                .get("sessionUpdate")
                .or_else(|| update.get("type"))
                .and_then(Value::as_str);
            if kind == Some("agent_message_chunk") {
                if let Some(text) = update.pointer("/content/text").and_then(Value::as_str) {
                    buf.push_str(text);
                } else if let Some(arr) = update.get("content").and_then(Value::as_array) {
                    for item in arr {
                        if let Some(t) = item.get("text").and_then(Value::as_str) {
                            buf.push_str(t);
                        }
                    }
                }
            }
            continue;
        }

        if msg.get("id").and_then(Value::as_u64) == Some(expected_id) {
            if let Some(err) = msg.get("error") {
                return Err(VigillError::Crypto(format!("ACP RPC error: {err}")));
            }
            return Ok(msg.get("result").cloned().unwrap_or(Value::Null));
        }
    }
}

/// Sans-IO ACP v1 session exchange for both model probing (`prompt: None`) and Dream inference.
fn acp_exchange<R: BufRead, W: Write>(
    reader: &mut R,
    writer: &mut W,
    cwd: &Path,
    model: Option<&str>,
    prompt: Option<&str>,
    provider_label: &str,
) -> Result<(Vec<DreamModelInfo>, String, String, u64)> {
    send_acp_json(
        writer,
        &json!({
            "jsonrpc": "2.0",
            "id": 1,
            "method": "initialize",
            "params": {
                "protocolVersion": 1,
                "clientCapabilities": {},
                "clientInfo": {
                    "name": "vigill-dream",
                    "version": env!("CARGO_PKG_VERSION")
                }
            }
        }),
    )?;
    let _init = read_acp_until_id(reader, 1, None)?;

    send_acp_json(
        writer,
        &json!({
            "jsonrpc": "2.0",
            "id": 2,
            "method": "session/new",
            "params": {
                "cwd": cwd.display().to_string(),
                "mcpServers": []
            }
        }),
    )?;
    let session_res = read_acp_until_id(reader, 2, None)?;
    let session_id = session_res
        .get("sessionId")
        .and_then(Value::as_str)
        .ok_or_else(|| VigillError::Crypto("ACP session/new missing sessionId".to_owned()))?
        .to_owned();

    let mut models = Vec::new();
    if let Some(arr) = session_res
        .pointer("/models/availableModels")
        .and_then(Value::as_array)
    {
        for (idx, item) in arr.iter().enumerate() {
            if let Some(id) = item.get("modelId").and_then(Value::as_str) {
                let label = item
                    .get("name")
                    .and_then(Value::as_str)
                    .unwrap_or(id)
                    .to_owned();
                models.push(DreamModelInfo {
                    id: id.to_owned(),
                    label,
                    mode: DreamMode::Acp,
                    provider: provider_label.to_owned(),
                    description: "Available via local ACP agent.".to_owned(),
                    recommended: idx == 0,
                    available: true,
                });
            }
        }
    }

    let mut effective_model = model.unwrap_or("default").to_owned();
    let mut next_id = 3u64;
    if let Some(chosen) = model
        && !chosen.is_empty()
        && chosen != "default"
    {
        send_acp_json(
            writer,
            &json!({
                "jsonrpc": "2.0",
                "id": next_id,
                "method": "session/set_model",
                "params": {
                    "sessionId": session_id,
                    "modelId": chosen
                }
            }),
        )?;
        let _ = read_acp_until_id(reader, next_id, None)?;
        effective_model = chosen.to_owned();
        next_id += 1;
    }

    let mut collected = String::new();
    let mut tokens_used = 0u64;
    if let Some(text) = prompt {
        send_acp_json(
            writer,
            &json!({
                "jsonrpc": "2.0",
                "id": next_id,
                "method": "session/prompt",
                "params": {
                    "sessionId": session_id,
                    "prompt": [{ "type": "text", "text": text }]
                }
            }),
        )?;
        let prompt_res = read_acp_until_id(reader, next_id, Some(&mut collected))?;
        tokens_used = prompt_res
            .pointer("/usage/totalTokens")
            .and_then(Value::as_u64)
            .unwrap_or(0);
        next_id += 1;
    }

    // Best-effort graceful session/close.
    let _ = send_acp_json(
        writer,
        &json!({
            "jsonrpc": "2.0",
            "id": next_id,
            "method": "session/close",
            "params": { "sessionId": session_id }
        }),
    );

    Ok((models, collected, effective_model, tokens_used))
}

fn probe_acp_models(command_line: &str) -> Result<Vec<DreamModelInfo>> {
    let provider_label = command_line
        .split_whitespace()
        .next()
        .unwrap_or("acp")
        .to_owned();
    let mut guard = spawn_acp_process(command_line)?;
    let stdin = guard
        .0
        .stdin
        .take()
        .ok_or_else(|| VigillError::Crypto("ACP stdin unavailable".to_owned()))?;
    let stdout = guard
        .0
        .stdout
        .take()
        .ok_or_else(|| VigillError::Crypto("ACP stdout unavailable".to_owned()))?;
    let mut writer = std::io::BufWriter::new(stdin);
    let mut reader = BufReader::new(stdout);
    let temp = std::env::temp_dir();
    let (models, _, _, _) =
        acp_exchange(&mut reader, &mut writer, &temp, None, None, &provider_label)?;
    Ok(models)
}

fn run_acp_dream(
    candidates: &[ScrubbedCandidate],
    command_line: &str,
    model: Option<&str>,
) -> Result<(DreamPlan, String, u64)> {
    let provider_label = command_line
        .split_whitespace()
        .next()
        .unwrap_or("acp")
        .to_owned();
    let user_prompt = build_user_prompt(candidates)?;
    let full_prompt = format!("{DREAM_SYSTEM_PROMPT}\n\n{user_prompt}");

    let mut guard = spawn_acp_process(command_line)?;
    let stdin = guard
        .0
        .stdin
        .take()
        .ok_or_else(|| VigillError::Crypto("ACP stdin unavailable".to_owned()))?;
    let stdout = guard
        .0
        .stdout
        .take()
        .ok_or_else(|| VigillError::Crypto("ACP stdout unavailable".to_owned()))?;
    let mut writer = std::io::BufWriter::new(stdin);
    let mut reader = BufReader::new(stdout);
    let temp = std::env::temp_dir();

    let (_, raw_text, effective_model, tokens) = acp_exchange(
        &mut reader,
        &mut writer,
        &temp,
        model,
        Some(&full_prompt),
        &provider_label,
    )?;
    let plan = extract_json_plan(&raw_text)?;
    Ok((plan, effective_model, tokens))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Cursor;
    use tempfile::tempdir;

    fn sample_capsule(
        ledger: &mut MemoryLedger,
        repo: &RepoId,
        branch: &BranchName,
        tier: TrustTier,
        title: &str,
        body: &str,
    ) -> MemoryCapsule {
        ledger
            .append(NewCapsule {
                parent_ids: Vec::new(),
                plane: Plane::Anchored,
                kind: MemoryKind::Preference,
                trust_tier: tier,
                repo_id: repo.clone(),
                branch: branch.clone(),
                title: title.to_owned(),
                body: body.to_owned(),
                tags: Vec::new(),
                anchors: Vec::new(),
                origin: HarnessOrigin::new(HarnessKind::ClaudeCode, None, None),
                workstream: None,
            })
            .expect("append")
    }

    #[test]
    fn dream_config_persists_with_0600_on_unix() {
        let dir = tempdir().expect("dir");
        let cfg = DreamConfig {
            enabled: true,
            mode: DreamMode::Byok,
            model: Some("gpt-4.1-mini".to_owned()),
            byok_api_key: Some("sk-local-test-secret".to_owned()),
            ..Default::default()
        };
        save_dream_config(dir.path(), &cfg).expect("save");
        let loaded = load_dream_config(dir.path()).expect("load");
        assert_eq!(loaded.mode, DreamMode::Byok);
        assert_eq!(loaded.byok_api_key.as_deref(), Some("sk-local-test-secret"));
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let mode = fs::metadata(dream_config_path(dir.path()))
                .expect("meta")
                .permissions()
                .mode()
                & 0o777;
            assert_eq!(mode, 0o600);
        }
    }

    #[test]
    fn secret_scrubber_runs_before_prompt_construction() {
        let store = tempdir().expect("store");
        let mut ledger = MemoryLedger::open(store.path()).expect("open");
        let repo = RepoId::new("git:github.com/acme/app").expect("repo");
        let branch = BranchName::new("main").expect("branch");
        let fake_key = ["sk-proj-", "ABCDEFGHIJKLMNOPQRSTUVWXYZ123456"].concat();
        let cap = sample_capsule(
            &mut ledger,
            &repo,
            &branch,
            TrustTier::T2AgentObservation,
            "Deploy key note",
            &format!("Never commit {fake_key}"),
        );
        let scrubbed = build_scrubbed_candidates(&ledger, &[cap]);
        assert!(!scrubbed[0].body.contains(&fake_key));
        assert!(scrubbed[0].body.contains("REDACTED"));
    }

    #[test]
    fn extract_json_plan_accepts_plain_fenced_and_wrapped_output() {
        let plain = r#"{"summary":"ok","syntheses":[],"contradictions":[],"archive_stale":[]}"#;
        assert_eq!(extract_json_plan(plain).expect("plain").summary, "ok");

        let fenced = "Here you go:\n```json\n{\"summary\":\"fenced\",\"syntheses\":[],\"contradictions\":[],\"archive_stale\":[]}\n```\n";
        assert_eq!(extract_json_plan(fenced).expect("fenced").summary, "fenced");

        let wrapped = "Thinking...\n{\"summary\":\"wrapped\",\"syntheses\":[],\"contradictions\":[],\"archive_stale\":[]}\nDone.";
        assert_eq!(
            extract_json_plan(wrapped).expect("wrapped").summary,
            "wrapped"
        );
    }

    #[test]
    fn apply_dream_plan_protects_t0_and_caps_t3_trust() {
        let store = tempdir().expect("store");
        let mut ledger = MemoryLedger::open(store.path()).expect("open");
        let repo = RepoId::new("git:github.com/acme/guard").expect("repo");
        let branch = BranchName::new("main").expect("branch");

        let t0 = sample_capsule(
            &mut ledger,
            &repo,
            &branch,
            TrustTier::T0HumanAuthoritative,
            "Never drop production tables",
            "Authoritative rule",
        );
        let t1 = sample_capsule(
            &mut ledger,
            &repo,
            &branch,
            TrustTier::T1VerifiedExecution,
            "Use pgpool",
            "Verified",
        );
        let t3 = sample_capsule(
            &mut ledger,
            &repo,
            &branch,
            TrustTier::T3UntrustedExternal,
            "External blog note",
            "From web",
        );

        let plan = DreamPlan {
            summary: "test safety".to_owned(),
            distill: Vec::new(),
            syntheses: vec![DreamSynthesis {
                source_ids: vec![t1.id.to_string(), t3.id.to_string()],
                title: "Combined note".to_owned(),
                body: "Should stay T3".to_owned(),
                kind: "fact".to_owned(),
                trust_tier: Some("t1".to_owned()),
                tags: Vec::new(),
            }],
            contradictions: vec![DreamContradiction {
                winner_id: t1.id.to_string(),
                loser_ids: vec![t0.id.to_string()],
                reason: "bad attempt to kill T0".to_owned(),
            }],
            links: Vec::new(),
            archive_stale: vec![DreamArchiveItem {
                id: t0.id.to_string(),
                reason: "bad archive".to_owned(),
            }],
        };

        let (syn, con, arc) = apply_dream_plan(
            &mut ledger,
            &[t0.clone(), t1, t3],
            &repo,
            &branch,
            &plan,
            false,
        )
        .expect("apply");
        assert_eq!(syn, 1);
        assert_eq!(con, 0, "T0 must never be superseded");
        assert_eq!(arc, 0, "T0 must never be archived");

        let active = ledger.list_active(&repo, &branch, false).expect("active");
        let combined = active
            .iter()
            .find(|c| c.title == "Combined note")
            .expect("synthesized present");
        assert_eq!(
            combined.trust_tier,
            TrustTier::T3UntrustedExternal,
            "T3 source must cap synthesized trust at T3"
        );
        assert!(active.iter().any(|c| c.id == t0.id));
    }

    #[test]
    fn local_dream_resolves_contradictions_and_synthesizes_related() {
        let store = tempdir().expect("store");
        let work = tempdir().expect("work");
        let mut ledger = MemoryLedger::open(store.path()).expect("open");
        let repo = RepoId::new("git:github.com/acme/local").expect("repo");
        let branch = BranchName::new("main").expect("branch");

        sample_capsule(
            &mut ledger,
            &repo,
            &branch,
            TrustTier::T2AgentObservation,
            "Do not use pnpm in monorepo",
            "Old note",
        );
        sample_capsule(
            &mut ledger,
            &repo,
            &branch,
            TrustTier::T1VerifiedExecution,
            "Use pnpm in monorepo",
            "Verified with workspace lockfile",
        );
        sample_capsule(
            &mut ledger,
            &repo,
            &branch,
            TrustTier::T1VerifiedExecution,
            "Use pnpm in monorepo builds",
            "Faster installs on CI runners",
        );

        let report = run_dream_for_repo(
            &mut ledger,
            work.path(),
            &repo,
            &branch,
            &DreamOptions {
                mode: Some(DreamMode::Local),
                force: true,
                ..Default::default()
            },
        )
        .expect("run local dream");
        assert!(report.skipped_reason.is_none());
        assert_eq!(report.contradictions_resolved, 1);
        assert_eq!(report.synthesized_created, 1);
    }

    #[test]
    fn acp_exchange_handles_agy_wire_format_and_streams_chunks() {
        let transcript = concat!(
            "{\"jsonrpc\":\"2.0\",\"id\":1,\"result\":{\"protocolVersion\":1}}\n",
            "{\"jsonrpc\":\"2.0\",\"id\":2,\"result\":{\"sessionId\":\"s1\",\"models\":{\"availableModels\":[{\"modelId\":\"gemini-4-hydrogen-low\",\"name\":\"Gemini Hydrogen (Low)\"}]}}}\n",
            "{\"jsonrpc\":\"2.0\",\"id\":3,\"result\":{}}\n",
            "{\"jsonrpc\":\"2.0\",\"method\":\"session/update\",\"params\":{\"update\":{\"sessionUpdate\":\"agent_message_chunk\",\"content\":{\"text\":\"{\\\"summary\\\":\\\"acp ok\\\",\"}}}}\n",
            "{\"jsonrpc\":\"2.0\",\"method\":\"session/update\",\"params\":{\"update\":{\"sessionUpdate\":\"agent_message_chunk\",\"content\":{\"text\":\"\\\"syntheses\\\":[],\\\"contradictions\\\":[],\\\"archive_stale\\\":[]}\"}}}}\n",
            "{\"jsonrpc\":\"2.0\",\"id\":4,\"result\":{\"stopReason\":\"end_turn\",\"usage\":{\"totalTokens\":42}}}\n"
        );
        let mut reader = Cursor::new(transcript.as_bytes());
        let mut writer = Vec::new();
        let (models, text, eff_model, tokens) = acp_exchange(
            &mut reader,
            &mut writer,
            Path::new("/tmp"),
            Some("gemini-4-hydrogen-low"),
            Some("consolidate"),
            "agy",
        )
        .expect("acp exchange");
        assert_eq!(models.len(), 1);
        assert_eq!(models[0].id, "gemini-4-hydrogen-low");
        assert_eq!(eff_model, "gemini-4-hydrogen-low");
        assert_eq!(tokens, 42);
        assert_eq!(extract_json_plan(&text).expect("plan").summary, "acp ok");
    }

    #[test]
    fn local_dream_rolls_up_progress_capsules_into_lossless_episode_linked_by_parents() {
        let store = tempdir().expect("store");
        let work = tempdir().expect("work");
        let mut ledger = MemoryLedger::open(store.path()).expect("open");
        let repo = RepoId::new("git:github.com/acme/episode").expect("repo");
        let branch = BranchName::new("main").expect("main");

        let mut raw_ids = Vec::new();
        for (title, body) in [
            ("Progress: added auth middleware", "abc1111: jwt check"),
            (
                "Progress: wired session cookies",
                "abc2222: httpOnly cookie",
            ),
            ("Progress: added logout revocation", "abc3333: token table"),
        ] {
            let cap = ledger
                .append(NewCapsule {
                    parent_ids: Vec::new(),
                    plane: Plane::Anchored,
                    kind: MemoryKind::Fact,
                    trust_tier: TrustTier::T1VerifiedExecution,
                    repo_id: repo.clone(),
                    branch: branch.clone(),
                    title: title.to_owned(),
                    body: body.to_owned(),
                    tags: vec![
                        "progress".to_owned(),
                        "git_commit".to_owned(),
                        "auth".to_owned(),
                    ],
                    anchors: Vec::new(),
                    origin: HarnessOrigin::new(HarnessKind::Generic, None, None),
                    workstream: None,
                })
                .expect("append progress");
            raw_ids.push(cap.id);
        }

        let report = run_dream_for_repo(
            &mut ledger,
            work.path(),
            &repo,
            &branch,
            &DreamOptions {
                mode: Some(DreamMode::Local),
                force: true,
                ..Default::default()
            },
        )
        .expect("run dream");
        assert!(report.synthesized_created >= 1);
        assert_eq!(report.stale_archived, 3);

        let active = ledger.list_active(&repo, &branch, false).expect("active");
        let episode = active
            .iter()
            .find(|c| c.tags.iter().any(|t| t == "episode"))
            .expect("episode capsule created");
        assert_eq!(episode.parent_ids.len(), 3);

        // Lossless drill-down via inspect_capsule recovers all 3 raw sources.
        let lineage = ledger
            .inspect_capsule(work.path(), &repo, episode.id.short())
            .expect("inspect episode");
        assert_eq!(lineage.predecessors.len(), 3);

        // Raw detail remains recallable losslessly from Cold memory.
        let hits = ledger
            .recall(&crate::ledger::RecallQuery {
                workspace: work.path(),
                repo_id: &repo,
                branch: &branch,
                query: "abc2222 httpOnly cookie",
                limit: 5,
                include_orphaned: false,
                include_cross_repo: false,
            })
            .expect("recall raw");
        assert!(hits.iter().any(|h| h.capsule.id == raw_ids[1]));
    }

    #[test]
    fn dream_covers_config_state_models_extract_json_lock_and_mock_providers() {
        use std::io::{Read, Write};
        use std::net::TcpListener;

        let store = tempdir().expect("store");
        let work = tempdir().expect("work");
        let mut ledger = MemoryLedger::open(store.path()).expect("open");
        let repo = RepoId::new("git:github.com/acme/dream-all").expect("repo");
        let branch = BranchName::new("main").expect("main");

        // Config & state persistence
        let mut cfg = load_dream_config(store.path()).expect("def cfg");
        cfg.min_new_capsules = 1;
        cfg.min_hours_between_runs = 1;
        save_dream_config(store.path(), &cfg).expect("save cfg");
        assert_eq!(
            load_dream_config(store.path())
                .expect("reload")
                .min_new_capsules,
            1
        );

        let st = load_dream_state(store.path()).expect("def state");
        save_dream_state(store.path(), &st).expect("save state");
        assert!(!default_managed_models().is_empty());
        assert!(!curated_byok_models().is_empty());

        let local_models =
            list_dream_models(store.path(), Some(DreamMode::Local), None).expect("local models");
        assert_eq!(local_models.len(), 1);
        let byok_models =
            list_dream_models(store.path(), Some(DreamMode::Byok), None).expect("byok models");
        assert!(!byok_models.is_empty());
        let managed_models = list_dream_models(store.path(), Some(DreamMode::Managed), None)
            .expect("managed models");
        assert!(!managed_models.is_empty());

        // extract_json_plan variations
        let fenced = "note\n```json\n{\"summary\":\"f\",\"syntheses\":[],\"contradictions\":[],\"archive_stale\":[]}\n```";
        assert_eq!(extract_json_plan(fenced).expect("fenced").summary, "f");
        let wrapped = "preamble {\"summary\":\"w\",\"syntheses\":[],\"contradictions\":[],\"archive_stale\":[]} post";
        assert_eq!(extract_json_plan(wrapped).expect("wrapped").summary, "w");
        assert!(extract_json_plan("totally invalid text").is_err());

        // LockGuard contention & stale lock cleanup
        let lock1 = LockGuard::acquire(store.path())
            .expect("l1")
            .expect("acquired");
        assert!(LockGuard::acquire(store.path()).expect("l2").is_none());
        drop(lock1);

        // Maybe idle dream skips when disabled or below threshold
        let mut disabled = cfg.clone();
        disabled.enabled = false;
        save_dream_config(store.path(), &disabled).expect("save disabled");
        assert!(
            maybe_run_idle_dream(&mut ledger, work.path())
                .expect("idle")
                .is_none()
        );

        save_dream_config(store.path(), &cfg).expect("restore");
        for i in 0..2 {
            sample_capsule(
                &mut ledger,
                &repo,
                &branch,
                TrustTier::T1VerifiedExecution,
                &format!("Use WAL mode {i}"),
                "Concurrent reads work well",
            );
        }

        // Mock HTTP server for Managed & BYOK (OpenAI, Anthropic, Gemini)
        let listener = TcpListener::bind("127.0.0.1:0").expect("bind");
        let addr = listener.local_addr().expect("addr");
        let base_url = format!("http://{addr}");
        let srv = std::thread::spawn(move || {
            while let Ok((mut stream, _)) = listener.accept() {
                let mut buf = [0u8; 8192];
                let n = stream.read(&mut buf).unwrap_or(0);
                if n == 0 {
                    continue;
                }
                let head = String::from_utf8_lossy(&buf[..n]);
                if head.contains("/__stop") {
                    let _ = stream.write_all(
                        b"HTTP/1.1 200 OK\r\nContent-Length: 2\r\nConnection: close\r\n\r\n{}",
                    );
                    break;
                }
                let plan_str = "{\"summary\":\"mock ok\",\"syntheses\":[],\"contradictions\":[],\"archive_stale\":[]}";
                let body = if head.starts_with("GET /api/v1/dream/config ") {
                    json!({
                        "config": {"enabled": true, "mode": "managed", "model": "@cf/meta/llama-3.3-70b-instruct-fp8-fast", "acpAgent": "claude", "byokProvider": "anthropic", "idleMinutes": 30, "minHoursBetweenRuns": 4, "minNewCapsules": 2},
                        "availableModels": [{"id": "@cf/meta/llama-3.3-70b-instruct-fp8-fast", "label": "Llama 3.3", "description": "fast", "recommended": true}]
                    })
                } else if head.starts_with("POST /api/v1/dream/synthesize ") {
                    json!({"model": "@cf/meta/llama-3.3-70b-instruct-fp8-fast", "plan": {"summary": "managed ok", "syntheses": [], "contradictions": [], "archive_stale": []}, "tokensUsed": 55})
                } else if head.starts_with("POST /api/v1/dream/runs ") {
                    json!({"ok": true})
                } else if head.contains("/messages") {
                    json!({"content": [{"text": plan_str}], "usage": {"input_tokens": 10, "output_tokens": 5}})
                } else if head.contains("generateContent") {
                    json!({"candidates": [{"content": {"parts": [{"text": plan_str}]}}], "usageMetadata": {"totalTokenCount": 18}})
                } else {
                    json!({"choices": [{"message": {"content": plan_str}}], "usage": {"total_tokens": 12}})
                };
                let bs = body.to_string();
                let resp = format!(
                    "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{bs}",
                    bs.len()
                );
                let _ = stream.write_all(resp.as_bytes());
            }
        });

        let session = crate::cloud::CloudAuthSession {
            server_url: base_url.clone(),
            uid: "u1".to_owned(),
            email: "d@acme.io".to_owned(),
            device_id: "dev1".to_owned(),
            id_token: "tok".to_owned(),
            refresh_token: "ref".to_owned(),
            api_key: "key".to_owned(),
            key_fingerprint: ledger.key_fingerprint(),
            last_pull_seq: 0,
            pushed_event_keys: std::collections::BTreeSet::new(),
            vault_id: String::new(),
            vault_name: String::new(),
            plan: "pro".to_owned(),
            max_vaults: 10,
            pqc_algorithm: crate::security::PQC_ALGORITHM.to_owned(),
            pqc_fingerprint: ledger.pqc_fingerprint(),
            vault_peers: Vec::new(),
        };
        crate::cloud::save_cloud_session(store.path(), &session).expect("save session");

        assert!(sync_cloud_dream_config(store.path()).expect("sync cfg"));
        let managed = run_dream_for_repo(
            &mut ledger,
            work.path(),
            &repo,
            &branch,
            &DreamOptions {
                mode: Some(DreamMode::Managed),
                force: true,
                dry_run: true,
                ..Default::default()
            },
        )
        .expect("managed dream");
        assert_eq!(managed.mode, DreamMode::Managed);

        // BYOK OpenAI / Anthropic / Gemini dry runs
        for prov in [
            ByokProvider::OpenAi,
            ByokProvider::Anthropic,
            ByokProvider::Gemini,
        ] {
            let bcfg = DreamConfig {
                enabled: true,
                mode: DreamMode::Byok,
                model: Some("test-model".to_owned()),
                acp_command: None,
                acp_agent: None,
                byok_provider: Some(prov),
                byok_base_url: Some(base_url.clone()),
                byok_api_key: Some("test-key".to_owned()),
                schedule: DreamSchedule::Daily,
                inbox_threshold: 12,
                micro_dream_threshold: 4,
                micro_dream_cooldown_secs: 300,
                idle_minutes: 60,
                min_hours_between_runs: 12,
                min_new_capsules: 1,
                max_candidates: 10,
            };
            save_dream_config(store.path(), &bcfg).expect("save byok");
            let rep = run_dream_for_repo(
                &mut ledger,
                work.path(),
                &repo,
                &branch,
                &DreamOptions {
                    mode: Some(DreamMode::Byok),
                    force: true,
                    dry_run: true,
                    ..Default::default()
                },
            )
            .expect("byok dream");
            assert_eq!(rep.mode, DreamMode::Byok);
        }

        let _ = ureq::get(&format!("{base_url}/__stop")).call();
        srv.join().expect("srv join");
    }

    #[test]
    fn apply_brain_dream_plan_distills_multiple_atomic_facts_and_preserves_timestamps() {
        let tmp = tempfile::tempdir().expect("tmp");
        let mut brain = crate::brain::BrainStore::open(tmp.path()).expect("open");
        let orig_ts = chrono::TimeZone::with_ymd_and_hms(&Utc, 2024, 3, 14, 9, 30, 0)
            .single()
            .expect("ts");
        let src1 = brain
            .save(crate::brain::SaveNoteInput {
                kind: crate::brain::BrainKind::Inbox,
                title: "Session 1 raw chat".to_owned(),
                body: "Alice moved to Berlin and switched from npm to pnpm.".to_owned(),
                timestamp: Some(orig_ts),
                ..Default::default()
            })
            .expect("save src1")
            .note()
            .clone();
        let src2 = brain
            .save(crate::brain::SaveNoteInput {
                kind: crate::brain::BrainKind::Inbox,
                title: "Session 2 raw chat".to_owned(),
                body: "Alice started learning Rust in April.".to_owned(),
                timestamp: Some(orig_ts + chrono::Duration::days(10)),
                ..Default::default()
            })
            .expect("save src2")
            .note()
            .clone();
        let candidates = vec![src1.clone(), src2.clone()];

        let plan = DreamPlan {
            summary: "distilled 2 facts from session 1 + 1 milestone".to_owned(),
            distill: vec![
                DreamDistill {
                    source_id: src1.id.clone(),
                    target_kind: "fact".to_owned(),
                    title: "Alice moved to Berlin".to_owned(),
                    body: "Alice relocated to Berlin.".to_owned(),
                    labels: vec!["alice".to_owned()],
                    links: Vec::new(),
                },
                DreamDistill {
                    source_id: src1.id.clone(),
                    target_kind: "preference".to_owned(),
                    title: "Use pnpm instead of npm".to_owned(),
                    body: "Workspace package manager switched from npm to pnpm.".to_owned(),
                    labels: vec!["pnpm".to_owned()],
                    links: Vec::new(),
                },
            ],
            syntheses: vec![DreamSynthesis {
                source_ids: vec![src1.id.clone(), src2.id.clone()],
                title: "Alice spring 2024 milestone".to_owned(),
                body: "Moved to Berlin, adopted pnpm, started learning Rust.".to_owned(),
                kind: "milestone".to_owned(),
                trust_tier: None,
                tags: vec!["alice".to_owned()],
            }],
            ..Default::default()
        };

        let (synth, _resolved, archived) =
            apply_brain_dream_plan(&mut brain, &candidates, &plan, false).expect("apply");
        assert_eq!(synth, 3, "both distill items + 1 milestone must be saved");
        assert_eq!(archived, 1, "src1 archived exactly once");

        let active = brain
            .list_notes_filtered(None, Some(crate::brain::NoteStatus::Active), 50)
            .expect("list active");
        let berlin = active
            .iter()
            .find(|n| n.title.contains("Berlin"))
            .expect("berlin note");
        let pnpm = active
            .iter()
            .find(|n| n.title.contains("pnpm"))
            .expect("pnpm note");
        assert_eq!(berlin.updated_at, orig_ts);
        assert_eq!(pnpm.updated_at, orig_ts);
        // Milestone rollup must NOT supersede src2 (non-retired granular source).
        assert!(active.iter().any(|n| n.id == src2.id));
        assert!(
            active
                .iter()
                .any(|n| n.kind == crate::brain::BrainKind::Milestone)
        );
    }
}
