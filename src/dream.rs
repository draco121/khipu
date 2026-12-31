//! Vigill Dream: sleep-time memory consolidation across 4 backends.
//!
//! Supported modes:
//! - [`DreamMode::Local`]: legacy enum variant retained for config deserialization (retired in favor of JIT hygiene + LLM Dreaming).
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
static PERIODIC_DREAM_IN_FLIGHT: AtomicBool = AtomicBool::new(false);

struct MicroDreamFlightGuard;

impl Drop for MicroDreamFlightGuard {
    fn drop(&mut self) {
        MICRO_DREAM_IN_FLIGHT.store(false, Ordering::Release);
    }
}

struct PeriodicDreamFlightGuard;

impl Drop for PeriodicDreamFlightGuard {
    fn drop(&mut self) {
        PERIODIC_DREAM_IN_FLIGHT.store(false, Ordering::Release);
    }
}

const DREAM_CONFIG_FILE: &str = "dream.json";
const DREAM_STATE_FILE: &str = "dream_state.json";
const DREAM_LOCK_FILE: &str = "dream.lock";
const LOCK_STALE_SECS: u64 = 15 * 60;
const MAX_RECENT_RUNS: usize = 25;
const MAX_PROMPT_BYTES: usize = 48 * 1024;

/// Characters of each note a Dream prompt can carry: whole notes when there are few, an even
/// share of the prompt when there are many.
fn candidate_body_limit(candidates: usize) -> usize {
    (MAX_PROMPT_BYTES * 3 / 4 / candidates.max(1)).clamp(700, 8_000)
}
const MAX_CLUSTER_PROMPT_BYTES: usize = 28 * 1024;
const MAX_DREAM_CLUSTERS: usize = 6;
const DEFAULT_MANAGED_MODEL: &str = "@cf/meta/llama-3.3-70b-instruct-fp8-fast";
const DEFAULT_LOCAL_MODEL: &str = "vigill-local-v1";
const DEFAULT_ACP_COMMAND: &str = "agy acp --stdio";

const DREAM_SYSTEM_PROMPT: &str = "\
You are Vigill Dream, an async Navigator and Factuality Judge for an Obsidian-native typed memory graph.\n\
Given a JSON array of memory nodes (`core`, `episodic`, `latent`, `synaptic`, `temporal`, `decision`, `dead-end`, `fact`, `preference`, `procedure`, `inbox`) and an optional `hintBrief` from the Hot Hint Index:\n\
1. Discover BOTH `general` connections (cross-project rulings, patterns, principles) and `specialized` connections (repo, service, endpoint, or incident-specific context).\n\
2. Populate concise `open_to_general` and `open_to_specialized` hints (max 6 each) on every created or evolved node so future Dream passes navigate precisely.\n\
3. Tag every link in `typed_links` with `scope: \"general\" | \"specialized\"`.\n\
4. Ground EVERY claim in `evidence: [exact input node IDs]`. Do not fabricate facts, IDs, dates, or citations. Put unverifiable or weak claims in `rejected_claims`.\n\
5. Stage single-session hypotheses or cross-project hunches as `kind: \"latent\"` (`confidence <= 0.70`). Only mint `core` or `synaptic` when corroborated by >=2 distinct evidence nodes.\n\
6. Never overwrite, supersede, or archive any node where `trust == \"t0\"` (pinned/core). Emit a `latent` conflict-review note pointing to it instead.\n\
7. Re-evaluate expired `temporal` notes via `evolve_nodes` (`temporal_state`) or new `temporal` nodes with `follows`, `valid_from`, `valid_until`.\n\
8. Respond ONLY with valid JSON (no prose outside JSON):\n\
{\n\
  \"summary\": \"one short sentence\",\n\
  \"create_nodes\": [{\"kind\":\"core|episodic|latent|synaptic|temporal|decision|dead-end|fact|preference|procedure\",\"title\":\"...\",\"body\":\"...\",\"confidence\":0.75,\"labels\":[\"...\"],\"open_to_general\":[\"...\"],\"open_to_specialized\":[\"...\"],\"links_general\":[\"...\"],\"links_specialized\":[\"...\"],\"evidence\":[\"...\"],\"valid_from\":null,\"valid_until\":null,\"follows\":null}],\n\
  \"evolve_nodes\": [{\"target_id\":\"...\",\"new_kind\":null,\"append_body\":\"...\",\"confidence\":null,\"add_open_to_general\":[\"...\"],\"add_open_to_specialized\":[\"...\"],\"add_links_general\":[\"...\"],\"add_links_specialized\":[\"...\"],\"evidence\":[\"...\"],\"temporal_state\":null,\"valid_until\":null}],\n\
  \"typed_links\": [{\"from_id\":\"...\",\"to_id\":\"...\",\"scope\":\"general|specialized\",\"reason\":\"...\"}],\n\
  \"rejected_claims\": [{\"claim\":\"...\",\"reason\":\"...\"}],\n\
  \"distill\": [{\"source_id\":\"...\",\"target_kind\":\"fact|decision|procedure|preference|dead-end\",\"title\":\"...\",\"body\":\"...\",\"labels\":[\"...\"],\"links\":[\"...\"]}],\n\
  \"syntheses\": [{\"source_ids\":[\"...\"],\"title\":\"...\",\"body\":\"...\",\"kind\":\"fact|decision|procedure|preference|dead_end|synaptic|milestone\",\"trust_tier\":\"t1|t2|t3\",\"tags\":[\"...\"]}],\n\
  \"contradictions\": [{\"winner_id\":\"...\",\"loser_ids\":[\"...\"],\"reason\":\"...\"}],\n\
  \"archive_stale\": [{\"id\":\"...\",\"reason\":\"...\"}]\n\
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
    /// Run automatically once per 24 hours (or early when enough useful notes build up).
    #[default]
    Daily,
    /// Run automatically once per 7 days (or early when enough useful notes build up).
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
    /// About how many useful notes build up before Dreaming runs early (default 12).
    #[serde(default = "default_inbox_threshold")]
    pub inbox_threshold: usize,
    /// Minutes without a new note before an early run starts (default 10).
    #[serde(default = "default_early_quiet_minutes")]
    pub early_quiet_minutes: u32,
    /// Hours to leave between any run and the next early one (default 4).
    #[serde(default = "default_early_gap_hours")]
    pub early_gap_hours: u32,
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
const fn default_early_quiet_minutes() -> u32 {
    10
}
const fn default_early_gap_hours() -> u32 {
    4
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
            early_quiet_minutes: default_early_quiet_minutes(),
            early_gap_hours: default_early_gap_hours(),
            mode: DreamMode::Acp,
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
    /// When a run Vigill started by itself last failed. It waits an hour before trying again.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub last_failed_at: Option<DateTime<Utc>>,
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

/// New typed graph node proposed by the Navigator + Factuality Judge.
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
pub struct DreamNodeOp {
    /// Target semantic kind (`core`, `latent`, `synaptic`, `temporal`, etc.).
    #[serde(default = "default_latent_kind")]
    pub kind: String,
    /// Concise node title.
    pub title: String,
    /// Grounded Markdown body.
    pub body: String,
    /// Proposed confidence in `[0.0, 1.0]`.
    #[serde(default)]
    pub confidence: Option<f32>,
    /// Content labels.
    #[serde(default)]
    pub labels: Vec<String>,
    /// General cross-project association hints (max 6).
    #[serde(default)]
    pub open_to_general: Vec<String>,
    /// Specialized context-specific association hints (max 6).
    #[serde(default)]
    pub open_to_specialized: Vec<String>,
    /// General cross-project links.
    #[serde(default)]
    pub links_general: Vec<String>,
    /// Specialized context-specific links.
    #[serde(default)]
    pub links_specialized: Vec<String>,
    /// Exact input node IDs grounding this memory.
    #[serde(default)]
    pub evidence: Vec<String>,
    /// Optional validity window start (RFC3339).
    #[serde(default)]
    pub valid_from: Option<String>,
    /// Optional validity window end (RFC3339).
    #[serde(default)]
    pub valid_until: Option<String>,
    /// Optional predecessor temporal node ID/path.
    #[serde(default)]
    pub follows: Option<String>,
}

fn default_latent_kind() -> String {
    "latent".to_owned()
}

/// In-place evolution proposed for an existing non-pinned note.
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
pub struct DreamEvolveOp {
    /// Target existing node ID.
    pub target_id: String,
    /// Optional kind graduation (e.g. `latent` -> `synaptic` or `core`).
    #[serde(default)]
    pub new_kind: Option<String>,
    /// Dated evolution paragraph appended under `## Evolution`.
    #[serde(default)]
    pub append_body: String,
    /// Optional updated confidence score.
    #[serde(default)]
    pub confidence: Option<f32>,
    /// General hints to merge.
    #[serde(default)]
    pub add_open_to_general: Vec<String>,
    /// Specialized hints to merge.
    #[serde(default)]
    pub add_open_to_specialized: Vec<String>,
    /// General links to merge.
    #[serde(default)]
    pub add_links_general: Vec<String>,
    /// Specialized links to merge.
    #[serde(default)]
    pub add_links_specialized: Vec<String>,
    /// Exact input node IDs grounding this evolution.
    #[serde(default)]
    pub evidence: Vec<String>,
    /// Optional updated temporal lifecycle state.
    #[serde(default)]
    pub temporal_state: Option<String>,
    /// Optional updated validity window end (RFC3339).
    #[serde(default)]
    pub valid_until: Option<String>,
}

/// Scoped bidirectional link edge proposed by Dream.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct DreamTypedLink {
    /// Source node ID or relative path.
    pub from_id: String,
    /// Target node ID or relative path.
    pub to_id: String,
    /// Whether this link reflects a `general` ruling or `specialized` context.
    #[serde(default = "default_specialized_scope")]
    pub scope: String,
    /// Short rationale.
    #[serde(default)]
    pub reason: String,
}

fn default_specialized_scope() -> String {
    "specialized".to_owned()
}

/// Claim explicitly rejected by the LLM Factuality Judge.
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
pub struct DreamRejectedClaim {
    /// Summary of the rejected claim.
    #[serde(default)]
    pub claim: String,
    /// Why it was rejected as ungrounded or contradictory.
    #[serde(default)]
    pub reason: String,
}

/// Structured consolidation plan returned by any Dream backend.
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
pub struct DreamPlan {
    /// Short summary of changes proposed.
    #[serde(default)]
    pub summary: String,
    /// Typed graph nodes created by Navigator + Judge.
    #[serde(default)]
    pub create_nodes: Vec<DreamNodeOp>,
    /// Existing non-pinned nodes evolved in place.
    #[serde(default)]
    pub evolve_nodes: Vec<DreamEvolveOp>,
    /// Scoped bidirectional links (`general` vs `specialized`).
    #[serde(default)]
    pub typed_links: Vec<DreamTypedLink>,
    /// Claims rejected by the Factuality Judge.
    #[serde(default)]
    pub rejected_claims: Vec<DreamRejectedClaim>,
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
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    open_to_general: Vec<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    open_to_specialized: Vec<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    evidence: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    temporal_state: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    valid_until: Option<String>,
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

    let include_managed = mode.is_none() || mode == Some(DreamMode::Managed);
    let include_byok = mode.is_none() || mode == Some(DreamMode::Byok);
    let include_acp = mode.is_none() || mode == Some(DreamMode::Acp);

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

    // Zero-LLM heuristic Dreaming is retired so we never pollute durable folders with
    // substring-based guesses. Deterministic JIT hygiene + Hot Hint Index always run.
    if mode == DreamMode::Local {
        return Ok(skipped_report(
            mode,
            model,
            "zero-LLM local Dreaming is retired (JIT hygiene runs automatically); configure --mode acp, --mode byok, or --mode managed",
            opts.dry_run,
        ));
    }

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
        .filter(|n| {
            n.kind == crate::brain::BrainKind::Inbox
                || (n.kind == crate::brain::BrainKind::Episodic
                    && !n.labels.iter().any(|l| l == "dream-processed"))
        })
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
            if !early_run_due(&cfg, &state, &active_notes, Utc::now()) {
                return Ok(skipped_report(
                    mode,
                    model,
                    "not enough new to learn from yet",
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
        if !scheduled_run_due(&cfg, &state, Utc::now()) {
            return Ok(skipped_report(
                mode,
                model,
                "scheduled run not yet due",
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

    // Build disjoint Hot Hint clusters for async parallel Navigator + Judge execution.
    let clusters = build_dream_clusters(brain, &active_notes, opts.inbox_only, cfg.max_candidates);
    if clusters.is_empty() {
        return Ok(skipped_report(
            mode,
            model,
            "no eligible clusters to consolidate",
            opts.dry_run,
        ));
    }

    let run_id = {
        let mut h = blake3::Hasher::new();
        h.update(Utc::now().to_rfc3339().as_bytes());
        h.update(mode.as_str().as_bytes());
        h.update(model.as_bytes());
        format!("drun_{}", &h.finalize().to_hex()[..16])
    };
    let acp_cmd = opts
        .acp_command
        .as_deref()
        .or(cfg.acp_command.as_deref())
        .unwrap_or_else(|| default_acp_command(cfg.acp_agent.as_deref()));

    let ParallelDreamOutput {
        clusters: cluster_results,
        effective_model,
        mut tokens_used,
    } = execute_clusters_parallel(&store_dir, &cfg, mode, &model, acp_cmd, &run_id, &clusters)?;

    let mut all_candidates_by_id: HashMap<String, crate::brain::BrainNote> = HashMap::new();
    let mut processed_episodic_ids: Vec<String> = Vec::new();
    let mut merged_plan = DreamPlan::default();
    let mut stitch_inputs: Vec<Value> = Vec::new();
    let mut succeeded_clusters = 0usize;

    for (cluster, mut plan) in cluster_results {
        succeeded_clusters += 1;
        for note in cluster.notes {
            if note.kind == crate::brain::BrainKind::Episodic
                && !note.labels.iter().any(|l| l == "dream-processed")
            {
                processed_episodic_ids.push(note.id.clone());
            }
            all_candidates_by_id.entry(note.id.clone()).or_insert(note);
        }

        // Enforce inbox-only scope strictly even for remote LLM backends.
        if opts.inbox_only {
            let inbox_ids: HashSet<&str> = all_candidates_by_id
                .values()
                .filter(|n| {
                    matches!(
                        n.kind,
                        crate::brain::BrainKind::Inbox | crate::brain::BrainKind::Episodic
                    )
                })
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

        for n in &plan.create_nodes {
            if !n.open_to_general.is_empty() {
                stitch_inputs.push(json!({
                    "id": format!("pending:{}", slug_short(&n.title)),
                    "kind": n.kind,
                    "title": n.title,
                    "open_to_general": n.open_to_general,
                }));
            }
        }
        for e in &plan.evolve_nodes {
            if !e.add_open_to_general.is_empty() {
                stitch_inputs.push(json!({
                    "id": e.target_id,
                    "kind": e.new_kind.as_deref().unwrap_or("evolved"),
                    "title": truncate_chars(&e.append_body, 80),
                    "open_to_general": e.add_open_to_general,
                }));
            }
        }

        if !plan.summary.trim().is_empty() {
            if !merged_plan.summary.is_empty() {
                merged_plan.summary.push_str(" | ");
            }
            merged_plan.summary.push_str(plan.summary.trim());
        }
        merged_plan.create_nodes.extend(plan.create_nodes);
        merged_plan.evolve_nodes.extend(plan.evolve_nodes);
        merged_plan.typed_links.extend(plan.typed_links);
        merged_plan.rejected_claims.extend(plan.rejected_claims);
        merged_plan.distill.extend(plan.distill);
        merged_plan.syntheses.extend(plan.syntheses);
        merged_plan.contradictions.extend(plan.contradictions);
        merged_plan.links.extend(plan.links);
        merged_plan.archive_stale.extend(plan.archive_stale);
    }

    // Cross-cluster general stitch pass connects independent shards via general rulings/links.
    if succeeded_clusters >= 2 && stitch_inputs.len() >= 2 && !opts.inbox_only {
        if let Ok((stitch_plan, stitch_tok)) = run_cross_cluster_stitch(
            &store_dir,
            &cfg,
            mode,
            &effective_model,
            acp_cmd,
            &run_id,
            &stitch_inputs,
        ) {
            tokens_used = tokens_used.saturating_add(stitch_tok);
            merged_plan.typed_links.extend(stitch_plan.typed_links);
            merged_plan.create_nodes.extend(stitch_plan.create_nodes);
            merged_plan
                .rejected_claims
                .extend(stitch_plan.rejected_claims);
        }
    }

    let candidates: Vec<crate::brain::BrainNote> = all_candidates_by_id.into_values().collect();
    let plan = merged_plan;
    let (synthesized_created, contradictions_resolved, stale_archived) =
        apply_brain_dream_plan_v2(brain, &candidates, &plan, opts.dry_run)?;

    if !opts.dry_run {
        for ep_id in processed_episodic_ids {
            let _ = brain.add_label(&ep_id, "dream-processed");
        }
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

/// A run Dreaming should start by itself.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AutomaticDream {
    /// The daily or weekly run over all notes.
    Scheduled,
    /// A run over new captures only, because enough worth learning from built up.
    Early,
}

/// Which automatic run is due now, if any. Cheap enough to ask after every saved note.
///
/// # Errors
///
/// Returns [`VigillError`] if the config, state or notes cannot be read.
pub fn automatic_dream_due(brain: &crate::brain::BrainStore) -> Result<Option<AutomaticDream>> {
    let cfg = load_dream_config(brain.store_dir())?;
    if !cfg.enabled || cfg.schedule == DreamSchedule::Manual {
        return Ok(None);
    }
    let state = load_dream_state(brain.store_dir())?;
    let now = Utc::now();
    if state
        .last_failed_at
        .is_some_and(|failed| now - failed < chrono::Duration::hours(1))
    {
        return Ok(None);
    }
    if scheduled_run_due(&cfg, &state, now) {
        return Ok(Some(AutomaticDream::Scheduled));
    }
    let notes = brain.list_notes_filtered(None, Some(crate::brain::NoteStatus::Active), 500)?;
    Ok(early_run_due(&cfg, &state, &notes, now).then_some(AutomaticDream::Early))
}

/// Remembers a failed automatic run, so the watcher does not start it again on its next pass.
fn record_failed_run(store_dir: &Path) {
    let saved = load_dream_state(store_dir).and_then(|mut state| {
        state.last_failed_at = Some(Utc::now());
        save_dream_state(store_dir, &state)
    });
    if let Err(err) = saved {
        tracing::warn!(error = %err, "vigill could not record a failed dream run");
    }
}

fn scheduled_run_due(cfg: &DreamConfig, state: &DreamState, now: DateTime<Utc>) -> bool {
    let hours = state
        .last_run_at
        .map_or(i64::MAX, |last| (now - last).num_hours());
    match cfg.schedule {
        DreamSchedule::Daily => hours >= 24,
        DreamSchedule::Weekly => hours >= 168,
        DreamSchedule::Manual => false,
    }
}

fn early_run_due(
    cfg: &DreamConfig,
    state: &DreamState,
    notes: &[crate::brain::BrainNote],
    now: DateTime<Utc>,
) -> bool {
    let last = state.last_run_at.max(state.last_micro_dream_at);
    let gap = chrono::Duration::hours(cfg.early_gap_hours.into());
    last.is_none_or(|last| now - last >= gap)
        && crate::dream_bucket::is_due(
            notes,
            last,
            now,
            cfg.inbox_threshold.max(1) as f64 * crate::dream_bucket::POINTS_PER_NOTE,
            chrono::Duration::minutes(cfg.early_quiet_minutes.into()),
        )
}

/// Runs a scoped captures-only micro-dream when [`automatic_dream_due`] says an early run is due.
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
                    tracing::warn!(error = %err, "vigill background inbox micro-dream failed");
                    record_failed_run(&store_dir);
                }
            }
        });
    if spawned.is_err() {
        MICRO_DREAM_IN_FLIGHT.store(false, Ordering::Release);
        return false;
    }
    true
}

/// Spawns a non-blocking detached background thread to run [`maybe_run_periodic_dream`].
///
/// Returns `true` if a worker thread was started, or `false` if one is already in flight.
#[must_use]
pub fn spawn_background_periodic_dream(store_dir: PathBuf) -> bool {
    if PERIODIC_DREAM_IN_FLIGHT
        .compare_exchange(false, true, Ordering::AcqRel, Ordering::Acquire)
        .is_err()
    {
        return false;
    }
    let spawned = std::thread::Builder::new()
        .name("vigill-periodic-dream".to_owned())
        .spawn(move || {
            let _guard = PeriodicDreamFlightGuard;
            let Ok(mut brain) = crate::brain::BrainStore::open(&store_dir) else {
                return;
            };
            match maybe_run_periodic_dream(&mut brain) {
                Ok(Some(report)) => {
                    tracing::info!(
                        mode = %report.mode,
                        model = %report.model,
                        synthesized = report.synthesized_created,
                        resolved = report.contradictions_resolved,
                        archived = report.stale_archived,
                        duration_ms = report.duration_ms,
                        "vigill background periodic dream complete"
                    );
                }
                Ok(None) => {}
                Err(err) => {
                    tracing::warn!(error = %err, "vigill background periodic dream failed");
                    record_failed_run(&store_dir);
                }
            }
        });
    if spawned.is_err() {
        PERIODIC_DREAM_IN_FLIGHT.store(false, Ordering::Release);
        return false;
    }
    true
}

#[derive(Debug, Clone)]
struct DreamCluster {
    notes: Vec<crate::brain::BrainNote>,
    scrubbed: Vec<ScrubbedCandidate>,
    hint_brief: Vec<crate::brain::HintIndexEntry>,
}

fn build_dream_clusters(
    brain: &crate::brain::BrainStore,
    active_notes: &[crate::brain::BrainNote],
    inbox_only: bool,
    max_candidates: usize,
) -> Vec<DreamCluster> {
    let mut seeds: Vec<crate::brain::BrainNote> = active_notes
        .iter()
        .filter(|n| match n.kind {
            crate::brain::BrainKind::Inbox => true,
            crate::brain::BrainKind::Episodic => !n.labels.iter().any(|l| l == "dream-processed"),
            crate::brain::BrainKind::Temporal if !inbox_only => {
                n.temporal_state == Some(crate::brain::TemporalState::Expired)
            }
            _ => false,
        })
        .cloned()
        .collect();

    if seeds.is_empty() && !inbox_only {
        let mut recent = active_notes.to_vec();
        recent.sort_by_key(|a| std::cmp::Reverse(a.updated_at));
        recent.truncate(max_candidates.clamp(2, 16));
        seeds = recent;
    }

    if seeds.is_empty() {
        return Vec::new();
    }
    seeds.sort_by_key(|a| std::cmp::Reverse(a.updated_at));
    seeds.truncate(MAX_DREAM_CLUSTERS * 2);

    let mut groups: Vec<(
        HashSet<String>,
        Vec<crate::brain::BrainNote>,
        Vec<crate::brain::HintIndexEntry>,
    )> = Vec::new();
    for seed in seeds {
        let mut group_notes: Vec<crate::brain::BrainNote> = vec![seed.clone()];
        let mut id_set: HashSet<String> = HashSet::new();
        id_set.insert(seed.id.clone());
        let mut hint_brief = Vec::new();

        if let Ok(nb) = brain.resolve_hint_neighborhood(&seed, 14) {
            hint_brief = nb.hint_brief;
            for n in nb
                .general_matches
                .into_iter()
                .chain(nb.specialized_matches)
                .chain(nb.latent_candidates)
                .chain(nb.temporal_candidates)
                .chain(nb.pointer_neighbors)
            {
                if id_set.insert(n.id.clone()) {
                    group_notes.push(n);
                }
            }
        }

        let mut merged_into = None;
        for (idx, (existing_ids, _, _)) in groups.iter().enumerate() {
            let inter = existing_ids.intersection(&id_set).count();
            let union = existing_ids.union(&id_set).count().max(1);
            if (inter as f64) / (union as f64) >= 0.25 {
                merged_into = Some(idx);
                break;
            }
        }
        if let Some(idx) = merged_into {
            let (existing_ids, existing_notes, existing_hints) = &mut groups[idx];
            for n in group_notes {
                if existing_ids.len() >= 20 {
                    break;
                }
                if existing_ids.insert(n.id.clone()) {
                    existing_notes.push(n);
                }
            }
            for h in hint_brief {
                if existing_hints.len() < 16 {
                    existing_hints.push(h);
                }
            }
        } else if groups.len() < MAX_DREAM_CLUSTERS {
            groups.push((id_set, group_notes, hint_brief));
        }
    }

    groups
        .into_iter()
        .map(|(_, notes, hint_brief)| {
            let mut scrubbed = build_scrubbed_brain_candidates(brain, &notes);
            while scrubbed.len() > 2
                && serde_json::to_string(&scrubbed)
                    .map(|s| s.len())
                    .unwrap_or(0)
                    > MAX_CLUSTER_PROMPT_BYTES
            {
                scrubbed.pop();
            }
            DreamCluster {
                notes,
                scrubbed,
                hint_brief,
            }
        })
        .collect()
}

struct ParallelDreamOutput {
    clusters: Vec<(DreamCluster, DreamPlan)>,
    effective_model: String,
    tokens_used: u64,
}

fn execute_clusters_parallel(
    store_dir: &Path,
    cfg: &DreamConfig,
    mode: DreamMode,
    model: &str,
    acp_cmd: &str,
    run_id: &str,
    clusters: &[DreamCluster],
) -> Result<ParallelDreamOutput> {
    let concurrency = match mode {
        DreamMode::Managed | DreamMode::Byok => 4usize,
        DreamMode::Acp | DreamMode::Local => 1usize,
    };
    let mut results: Vec<(DreamCluster, DreamPlan)> = Vec::new();
    let mut effective_model = model.to_owned();
    let mut total_tokens = 0u64;
    let mut first_err: Option<VigillError> = None;

    for (batch_idx, chunk) in clusters.chunks(concurrency).enumerate() {
        let batch_out: Vec<Result<(DreamCluster, DreamPlan, String, u64)>> =
            std::thread::scope(|scope| {
                let handles: Vec<_> = chunk
                    .iter()
                    .enumerate()
                    .map(|(local_i, cluster)| {
                        let shard_index = batch_idx * concurrency + local_i;
                        scope.spawn(move || {
                            let (plan, used_model, tok) = match mode {
                                DreamMode::Managed => run_managed_dream_shard(
                                    store_dir,
                                    &cluster.scrubbed,
                                    &cluster.hint_brief,
                                    model,
                                    run_id,
                                    shard_index,
                                )?,
                                DreamMode::Byok => run_byok_dream_with_hints(
                                    cfg,
                                    &cluster.scrubbed,
                                    &cluster.hint_brief,
                                    model,
                                )?,
                                DreamMode::Acp => {
                                    run_acp_dream(&cluster.scrubbed, acp_cmd, Some(model))?
                                }
                                DreamMode::Local => (DreamPlan::default(), model.to_owned(), 0),
                            };
                            Ok((cluster.clone(), plan, used_model, tok))
                        })
                    })
                    .collect();

                handles
                    .into_iter()
                    .map(|h| {
                        h.join().unwrap_or_else(|_| {
                            Err(VigillError::Crypto(
                                "dream worker thread panicked".to_owned(),
                            ))
                        })
                    })
                    .collect()
            });

        for item in batch_out {
            match item {
                Ok((cluster, plan, used_model, tok)) => {
                    effective_model = used_model;
                    total_tokens = total_tokens.saturating_add(tok);
                    results.push((cluster, plan));
                }
                Err(err) => {
                    if first_err.is_none() {
                        first_err = Some(err);
                    }
                }
            }
        }
    }

    if results.is_empty()
        && let Some(err) = first_err
    {
        return Err(err);
    }
    Ok(ParallelDreamOutput {
        clusters: results,
        effective_model,
        tokens_used: total_tokens,
    })
}

fn run_cross_cluster_stitch(
    store_dir: &Path,
    cfg: &DreamConfig,
    mode: DreamMode,
    model: &str,
    acp_cmd: &str,
    run_id: &str,
    stitch_items: &[Value],
) -> Result<(DreamPlan, u64)> {
    let candidates: Vec<ScrubbedCandidate> = stitch_items
        .iter()
        .take(24)
        .map(|v| ScrubbedCandidate {
            id: v
                .get("id")
                .and_then(Value::as_str)
                .unwrap_or("pending")
                .to_owned(),
            kind: v
                .get("kind")
                .and_then(Value::as_str)
                .unwrap_or("latent")
                .to_owned(),
            trust: "t2".to_owned(),
            title: v
                .get("title")
                .and_then(Value::as_str)
                .unwrap_or("")
                .to_owned(),
            body: "Cross-cluster stitch candidate: connect only genuine `general` cross-project relationships via `typed_links` (scope=general).".to_owned(),
            created_at: Utc::now().to_rfc3339(),
            tags: Vec::new(),
            anchors: Vec::new(),
            open_to_general: v
                .get("open_to_general")
                .and_then(Value::as_array)
                .map(|arr| {
                    arr.iter()
                        .filter_map(Value::as_str)
                        .map(str::to_owned)
                        .collect()
                })
                .unwrap_or_default(),
            open_to_specialized: Vec::new(),
            evidence: Vec::new(),
            temporal_state: None,
            valid_until: None,
        })
        .collect();
    let (plan, _, tok) = match mode {
        DreamMode::Managed => {
            run_managed_dream_shard(store_dir, &candidates, &[], model, run_id, 5)?
        }
        DreamMode::Byok => run_byok_dream_with_hints(cfg, &candidates, &[], model)?,
        DreamMode::Acp => run_acp_dream(&candidates, acp_cmd, Some(model))?,
        DreamMode::Local => (DreamPlan::default(), model.to_owned(), 0),
    };
    Ok((plan, tok))
}

fn slug_short(title: &str) -> String {
    let mut out = String::new();
    for ch in title.chars() {
        if ch.is_ascii_alphanumeric() {
            out.push(ch.to_ascii_lowercase());
        } else if !out.ends_with('-') && !out.is_empty() {
            out.push('-');
        }
        if out.len() >= 24 {
            break;
        }
    }
    out.trim_end_matches('-').to_owned()
}

fn build_scrubbed_brain_candidates(
    brain: &crate::brain::BrainStore,
    candidates: &[crate::brain::BrainNote],
) -> Vec<ScrubbedCandidate> {
    let policy = brain.dlp_policy();
    let body_limit = candidate_body_limit(candidates.len());
    candidates
        .iter()
        .map(|n| ScrubbedCandidate {
            id: n.id.clone(),
            kind: n.kind.as_str().to_owned(),
            trust: if n.pinned || n.kind == crate::brain::BrainKind::Core {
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
                body_limit,
            ),
            created_at: n.created_at.to_rfc3339(),
            tags: n.labels.clone(),
            anchors: n.links.clone(),
            open_to_general: n.open_to_general.clone(),
            open_to_specialized: n.open_to_specialized.clone(),
            evidence: n.evidence.clone(),
            temporal_state: n.temporal_state.map(|s| s.as_str().to_owned()),
            valid_until: n.valid_until.map(|dt| dt.to_rfc3339()),
        })
        .collect()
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
/// Applies a [`DreamPlan`] to a [`crate::brain::BrainStore`] via legacy V1 compatibility path.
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
    apply_brain_dream_plan_v2(brain, candidates, plan, dry_run)
}

/// Validates and applies a Navigator + Factuality Judge [`DreamPlan`] to `brain`:
/// - Hard-rejects `create_nodes` / `evolve_nodes` with zero valid cited `evidence` IDs.
/// - Downgrades single-source `core`/`synaptic` creations to `latent` (`confidence <= 0.70`).
/// - Protects `pinned: true` notes strictly (emitting linked `latent` conflict-review notes instead).
/// - Applies scoped `general` vs `specialized` links bidirectionally.
///
/// # Errors
///
/// Returns [`VigillError`] on filesystem or SQLite write failure.
pub fn apply_brain_dream_plan_v2(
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
    let mut created_ids_by_pending: HashMap<String, String> = HashMap::new();

    for node_op in &plan.create_nodes {
        let title = node_op.title.trim();
        let body = node_op.body.trim();
        if title.is_empty() || body.is_empty() {
            continue;
        }
        let mut valid_evidence: Vec<&crate::brain::BrainNote> = Vec::new();
        let mut seen_ev: HashSet<&str> = HashSet::new();
        for ev in &node_op.evidence {
            let key = ev.trim();
            if let Some(src) = by_id.get(key)
                && seen_ev.insert(src.id.as_str())
            {
                valid_evidence.push(src);
            }
        }
        if valid_evidence.is_empty() {
            tracing::warn!(title = %title, "dream rejected uncited create_nodes item");
            continue;
        }

        let mut kind = crate::brain::BrainKind::from_str(&node_op.kind)
            .unwrap_or(crate::brain::BrainKind::Latent);
        let mut confidence = node_op.confidence.unwrap_or(0.75).clamp(0.0, 1.0);
        let has_authoritative_src = valid_evidence
            .iter()
            .any(|s| s.pinned || s.kind == crate::brain::BrainKind::Core);

        if matches!(
            kind,
            crate::brain::BrainKind::Core | crate::brain::BrainKind::Synaptic
        ) && valid_evidence.len() < 2
            && !has_authoritative_src
        {
            kind = crate::brain::BrainKind::Latent;
            confidence = confidence.min(0.70);
        }

        let valid_from = node_op
            .valid_from
            .as_deref()
            .and_then(|s| DateTime::parse_from_rfc3339(s).ok())
            .map(|dt| dt.with_timezone(&Utc));
        let valid_until = node_op
            .valid_until
            .as_deref()
            .and_then(|s| DateTime::parse_from_rfc3339(s).ok())
            .map(|dt| dt.with_timezone(&Utc));

        if !dry_run {
            let outcome = brain.save(crate::brain::SaveNoteInput {
                kind,
                title: title.to_owned(),
                body: body.to_owned(),
                labels: node_op.labels.clone(),
                open_to_general: node_op.open_to_general.clone(),
                open_to_specialized: node_op.open_to_specialized.clone(),
                links_general: node_op.links_general.clone(),
                links_specialized: node_op.links_specialized.clone(),
                evidence: valid_evidence.iter().map(|s| s.id.clone()).collect(),
                valid_from,
                valid_until,
                follows: node_op.follows.clone(),
                confidence: Some(confidence),
                timestamp: valid_evidence.iter().map(|s| s.updated_at).max(),
                ..Default::default()
            })?;
            created_ids_by_pending.insert(
                format!("pending:{}", slug_short(title)),
                outcome.note().id.clone(),
            );
        }
        synthesized += 1;
    }

    for evo in &plan.evolve_nodes {
        let Some(target) = by_id.get(evo.target_id.trim()) else {
            continue;
        };
        if target.pinned {
            tracing::warn!(id = %target.id, "dream skipped evolving pinned note");
            continue;
        }
        let valid_ev: Vec<String> = evo
            .evidence
            .iter()
            .filter_map(|ev| by_id.get(ev.trim()).map(|n| n.id.clone()))
            .collect();
        if valid_ev.is_empty() {
            tracing::warn!(id = %target.id, "dream rejected uncited evolve_nodes item");
            continue;
        }
        let mut new_kind = evo
            .new_kind
            .as_deref()
            .and_then(|k| crate::brain::BrainKind::from_str(k).ok());
        if matches!(
            new_kind,
            Some(crate::brain::BrainKind::Core | crate::brain::BrainKind::Synaptic)
        ) {
            let mut distinct_ev: HashSet<&str> =
                target.evidence.iter().map(String::as_str).collect();
            for e in &valid_ev {
                distinct_ev.insert(e.as_str());
            }
            if distinct_ev.len() < 2 {
                new_kind = Some(crate::brain::BrainKind::Latent);
            }
        }
        let temporal_state = evo
            .temporal_state
            .as_deref()
            .and_then(|s| crate::brain::TemporalState::from_str(s).ok());
        let valid_until = evo
            .valid_until
            .as_deref()
            .and_then(|s| DateTime::parse_from_rfc3339(s).ok())
            .map(|dt| dt.with_timezone(&Utc));
        if !dry_run {
            let _ = brain.evolve_note(
                &target.id,
                crate::brain::EvolveNoteInput {
                    new_kind,
                    append_body: evo.append_body.clone(),
                    confidence: evo.confidence,
                    add_open_to_general: evo.add_open_to_general.clone(),
                    add_open_to_specialized: evo.add_open_to_specialized.clone(),
                    add_links_general: evo.add_links_general.clone(),
                    add_links_specialized: evo.add_links_specialized.clone(),
                    evidence: valid_ev,
                    temporal_state,
                    valid_until,
                },
            )?;
        }
        synthesized += 1;
    }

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
                evidence: vec![src.id.clone()],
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
                evidence: valid_sources.iter().map(|s| s.id.clone()).collect(),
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
            if loser.id == winner.id || retired.contains(&loser.id) {
                continue;
            }
            if loser.pinned {
                if !dry_run {
                    let _ = brain.save(crate::brain::SaveNoteInput {
                        kind: crate::brain::BrainKind::Latent,
                        title: format!("Review conflict with pinned note: {}", loser.title),
                        body: format!(
                            "Dream detected a potential contradiction between pinned note `{}` and newer evidence `{}`.\n\nReason: {}",
                            loser.id,
                            winner.id,
                            con.reason.trim()
                        ),
                        labels: vec!["needs-verification".to_owned(), "conflict".to_owned()],
                        links_specialized: vec![loser.rel_path(), winner.rel_path()],
                        evidence: vec![loser.id.clone(), winner.id.clone()],
                        confidence: Some(0.60),
                        ..Default::default()
                    })?;
                }
                synthesized += 1;
                continue;
            }
            if !dry_run {
                let _ = brain.archive_note(&loser.id, "superseded")?;
            }
            retired.insert(loser.id.clone());
            resolved += 1;
        }
    }

    for link in &plan.typed_links {
        let scope = crate::brain::LinkScope::from_str(&link.scope)
            .unwrap_or(crate::brain::LinkScope::Specialized);
        let from_id = created_ids_by_pending
            .get(link.from_id.trim())
            .map(String::as_str)
            .unwrap_or_else(|| link.from_id.trim());
        let to_id = created_ids_by_pending
            .get(link.to_id.trim())
            .map(String::as_str)
            .unwrap_or_else(|| link.to_id.trim());
        if !dry_run {
            let _ = brain.link_notes_scoped(from_id, to_id, scope);
        }
    }

    for link in &plan.links {
        if !dry_run {
            let _ = brain.link_notes_scoped(
                &link.from_id,
                &link.to_id,
                crate::brain::LinkScope::Specialized,
            );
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
    let body_limit = candidate_body_limit(candidates.len());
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
                body: truncate_chars(&body, body_limit),
                created_at: c.created_at.to_rfc3339(),
                tags: c.tags.clone(),
                anchors,
                open_to_general: Vec::new(),
                open_to_specialized: Vec::new(),
                evidence: Vec::new(),
                temporal_state: None,
                valid_until: None,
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
    run_managed_dream_shard(store_dir, candidates, &[], model, "", 0)
}

fn run_managed_dream_shard(
    store_dir: &Path,
    candidates: &[ScrubbedCandidate],
    hint_brief: &[crate::brain::HintIndexEntry],
    model: &str,
    run_id: &str,
    shard_index: usize,
) -> Result<(DreamPlan, String, u64)> {
    let mut session = load_cloud_session(store_dir)?.ok_or_else(|| {
        VigillError::Crypto("not signed in to Vigill Cloud; run `vigill login` first".to_owned())
    })?;
    let base = session.server_url.trim_end_matches('/');
    let url = format!("{base}/api/v1/dream/synthesize");
    let body = json!({
        "model": model,
        "runId": run_id,
        "shardIndex": shard_index,
        "candidates": candidates,
        "hintBrief": hint_brief,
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
    run_byok_dream_with_hints(cfg, candidates, &[], model)
}

fn run_byok_dream_with_hints(
    cfg: &DreamConfig,
    candidates: &[ScrubbedCandidate],
    hint_brief: &[crate::brain::HintIndexEntry],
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

    let base_prompt = build_user_prompt(candidates)?;
    let user_prompt = if hint_brief.is_empty() {
        base_prompt
    } else {
        let hints_json = serde_json::to_string(hint_brief).unwrap_or_else(|_| "[]".to_owned());
        format!("Hot Hint Index matches:\n{hints_json}\n\n{base_prompt}")
    };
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
            ..Default::default()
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
        assert!(
            local_models.is_empty(),
            "zero-LLM local Dream mode is retired"
        );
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
                early_quiet_minutes: 10,
                early_gap_hours: 4,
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

    #[test]
    fn a_failed_automatic_run_waits_an_hour_before_trying_again() {
        let dir = tempfile::tempdir().expect("dir");
        let mut brain = crate::brain::BrainStore::open(dir.path()).expect("open");
        // Nothing listens on this port, so the run fails.
        let cfg = DreamConfig {
            enabled: true,
            mode: DreamMode::Byok,
            byok_provider: Some(ByokProvider::OpenAi),
            byok_base_url: Some("http://127.0.0.1:9".to_owned()),
            byok_api_key: Some("test-key".to_owned()),
            model: Some("test-model".to_owned()),
            schedule: DreamSchedule::Daily,
            min_new_capsules: 1,
            ..Default::default()
        };
        save_dream_config(dir.path(), &cfg).expect("config");
        for i in 0..4 {
            brain
                .save(crate::brain::SaveNoteInput {
                    kind: crate::brain::BrainKind::Inbox,
                    title: format!("Capture number {i}"),
                    body: format!("Service {i} listens on port 80{i}0."),
                    ..Default::default()
                })
                .expect("save");
        }
        assert_eq!(
            automatic_dream_due(&brain).expect("due"),
            Some(AutomaticDream::Scheduled)
        );
        assert!(spawn_background_periodic_dream(dir.path().to_path_buf()));
        let deadline = std::time::Instant::now() + std::time::Duration::from_secs(20);
        let mut state = load_dream_state(dir.path()).expect("state");
        while state.last_failed_at.is_none() && std::time::Instant::now() < deadline {
            std::thread::sleep(std::time::Duration::from_millis(20));
            state = load_dream_state(dir.path()).expect("state");
        }
        assert!(
            state.last_failed_at.is_some(),
            "the failure was not recorded"
        );
        assert_eq!(automatic_dream_due(&brain).expect("due"), None);

        state.last_failed_at = Some(Utc::now() - chrono::Duration::minutes(61));
        save_dream_state(dir.path(), &state).expect("save state");
        assert_eq!(
            automatic_dream_due(&brain).expect("due"),
            Some(AutomaticDream::Scheduled)
        );
    }
}
