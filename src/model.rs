//! Core domain types, validated newtypes, Tri-Plane schemas, and anti-rot metadata for Khipu.

use crate::error::{KhipuError, Result};
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use std::fmt;
use std::str::FromStr;

/// Content-addressed BLAKE3 capsule identifier (`blake3:<64 lowercase hex>`).
#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
#[serde(try_from = "String", into = "String")]
pub struct CapsuleId(String);

impl CapsuleId {
    /// Parses and validates a content-addressed BLAKE3 identifier.
    ///
    /// # Errors
    ///
    /// Returns [`KhipuError::Validation`] if `raw` does not match `blake3:<64 hex chars>`.
    pub fn new(raw: impl Into<String>) -> Result<Self> {
        let s = raw.into();
        let Some(hex_part) = s.strip_prefix("blake3:") else {
            return Err(KhipuError::Validation {
                field: "capsule_id",
                reason: "must start with `blake3:`".to_owned(),
            });
        };
        if hex_part.len() != 64 || !hex_part.bytes().all(|b| b.is_ascii_hexdigit()) {
            return Err(KhipuError::Validation {
                field: "capsule_id",
                reason: "must contain 64 hexadecimal characters after `blake3:`".to_owned(),
            });
        }
        Ok(Self(format!("blake3:{}", hex_part.to_ascii_lowercase())))
    }

    /// Creates a [`CapsuleId`] directly from a computed BLAKE3 hash.
    #[must_use]
    pub fn from_hash(hash: blake3::Hash) -> Self {
        Self(format!("blake3:{}", hash.to_hex()))
    }

    /// Borrows the canonical string representation.
    #[must_use]
    pub fn as_str(&self) -> &str {
        &self.0
    }

    /// Returns a compact 12-character hex prefix for human-readable displays.
    #[must_use]
    pub fn short(&self) -> &str {
        self.0
            .strip_prefix("blake3:")
            .and_then(|h| h.get(..12))
            .unwrap_or(&self.0)
    }
}

impl TryFrom<String> for CapsuleId {
    type Error = KhipuError;

    fn try_from(value: String) -> Result<Self> {
        Self::new(value)
    }
}

impl From<CapsuleId> for String {
    fn from(value: CapsuleId) -> Self {
        value.0
    }
}

impl FromStr for CapsuleId {
    type Err = KhipuError;

    fn from_str(s: &str) -> Result<Self> {
        Self::new(s)
    }
}

impl fmt::Display for CapsuleId {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.0)
    }
}

/// Validated repository identity (for example `git:github.com/acme/repo` or `local:<hash>`).
#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
#[serde(try_from = "String", into = "String")]
pub struct RepoId(String);

impl RepoId {
    /// Parses and validates a repository identifier.
    ///
    /// # Errors
    ///
    /// Returns [`KhipuError::Validation`] if `raw` is empty or contains whitespace/control chars.
    pub fn new(raw: impl Into<String>) -> Result<Self> {
        let s = raw.into().trim().to_owned();
        if s.is_empty() || s.chars().any(|c| c.is_whitespace() || c.is_control()) {
            return Err(KhipuError::Validation {
                field: "repo_id",
                reason: "must be non-empty without whitespace or control characters".to_owned(),
            });
        }
        Ok(Self(s))
    }

    /// Borrows the underlying identifier string.
    #[must_use]
    pub fn as_str(&self) -> &str {
        &self.0
    }
}

impl TryFrom<String> for RepoId {
    type Error = KhipuError;

    fn try_from(value: String) -> Result<Self> {
        Self::new(value)
    }
}

impl From<RepoId> for String {
    fn from(value: RepoId) -> Self {
        value.0
    }
}

impl fmt::Display for RepoId {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.0)
    }
}

/// Validated Git branch name used for branch-overlay memory scoping.
#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
#[serde(try_from = "String", into = "String")]
pub struct BranchName(String);

impl BranchName {
    /// Parses and validates a branch name.
    ///
    /// # Errors
    ///
    /// Returns [`KhipuError::Validation`] if `raw` is empty, contains whitespace, or contains `..`.
    pub fn new(raw: impl Into<String>) -> Result<Self> {
        let s = raw.into().trim().to_owned();
        if s.is_empty()
            || s.contains("..")
            || s.chars().any(|c| c.is_whitespace() || c.is_control())
        {
            return Err(KhipuError::Validation {
                field: "branch",
                reason: "must be a valid branch name without whitespace or `..`".to_owned(),
            });
        }
        Ok(Self(s))
    }

    /// Borrows the branch name.
    #[must_use]
    pub fn as_str(&self) -> &str {
        &self.0
    }
}

impl TryFrom<String> for BranchName {
    type Error = KhipuError;

    fn try_from(value: String) -> Result<Self> {
        Self::new(value)
    }
}

impl From<BranchName> for String {
    fn from(value: BranchName) -> Self {
        value.0
    }
}

impl fmt::Display for BranchName {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.0)
    }
}

/// The three orthogonal storage planes of Khipu.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
#[non_exhaustive]
pub enum Plane {
    /// Plane 1: Auto-governed, evidence-backed, bounded architectural invariants in `.khipu/constitution/`.
    Constitution,
    /// Plane 2: Bi-temporal, AST-anchored semantic facts, decisions, dead-ends, and procedures.
    Anchored,
    /// Plane 3: Single active hot workstream handoff state per `(repo_id, branch)`.
    Workstream,
}

/// Semantic category of a memory capsule.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
#[non_exhaustive]
pub enum MemoryKind {
    /// Authoritative invariant (Plane 1).
    Rule,
    /// Verified codebase or domain fact.
    Fact,
    /// Architectural decision record including rejected alternatives.
    Decision,
    /// Reusable multi-step workflow or debugging procedure.
    Procedure,
    /// Negative memory: an approach proven broken with concrete failure evidence.
    DeadEnd,
    /// User style or tooling preference.
    Preference,
    /// Live working-set handoff checkpoint (Plane 3).
    Workstream,
}

/// Four-level security trust & taint lattice.
///
/// Ordered from highest trust (`T0Authoritative`) to lowest (`T3UntrustedExternal`).
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
#[non_exhaustive]
pub enum TrustTier {
    /// Committed repository rule or consensus-promoted execution invariant.
    T0HumanAuthoritative,
    /// Backed by deterministic execution evidence (passing test, compiler output, AST match).
    T1VerifiedExecution,
    /// LLM-inferred observation or conversational note without deterministic proof.
    T2AgentObservation,
    /// Derived from untrusted external repos, web pages, issues, or external tools.
    T3UntrustedExternal,
}

impl TrustTier {
    /// Returns `true` if entries at this trust tier may be rendered as behavioral directives.
    #[must_use]
    pub const fn can_be_directive(self) -> bool {
        matches!(self, Self::T0HumanAuthoritative)
    }

    /// Returns `true` if entries at this tier may auto-promote to Plane 1 when consensus + green AST hold.
    #[must_use]
    pub const fn eligible_for_auto_promotion(self) -> bool {
        matches!(self, Self::T0HumanAuthoritative | Self::T1VerifiedExecution)
    }

    /// Returns `true` if entries at this tier may cross repository workspace boundaries.
    #[must_use]
    pub const fn can_cross_workspace(self) -> bool {
        !matches!(self, Self::T3UntrustedExternal)
    }

    /// Maximum idle days before unreferenced entries are automatically archived to prevent context rot.
    #[must_use]
    pub const fn idle_ttl_days(self) -> i64 {
        match self {
            Self::T0HumanAuthoritative => 180,
            Self::T1VerifiedExecution => 60,
            Self::T2AgentObservation => 21,
            Self::T3UntrustedExternal => 7,
        }
    }

    /// Short, machine- and human-readable badge emitted during hydration.
    #[must_use]
    pub const fn badge(self) -> &'static str {
        match self {
            Self::T0HumanAuthoritative => "VERIFIED:T0",
            Self::T1VerifiedExecution => "VERIFIED:T1",
            Self::T2AgentObservation => "OBSERVATION:T2",
            Self::T3UntrustedExternal => "UNTRUSTED:T3",
        }
    }
}

impl FromStr for TrustTier {
    type Err = KhipuError;

    fn from_str(s: &str) -> Result<Self> {
        match s.to_ascii_lowercase().as_str() {
            "t0" | "t0_human_authoritative" | "authoritative" | "human" => {
                Ok(Self::T0HumanAuthoritative)
            }
            "t1" | "t1_verified_execution" | "verified" => Ok(Self::T1VerifiedExecution),
            "t2" | "t2_agent_observation" | "observation" => Ok(Self::T2AgentObservation),
            "t3" | "t3_untrusted_external" | "untrusted" => Ok(Self::T3UntrustedExternal),
            other => Err(KhipuError::Validation {
                field: "trust_tier",
                reason: format!("unknown trust tier `{other}` (expected t0, t1, t2, or t3)"),
            }),
        }
    }
}

/// Deterministic AST & Git staleness verification status for an anchored memory.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
#[non_exhaustive]
pub enum DriftStatus {
    /// Anchor blob OID or AST symbol hash matches the current working tree.
    ValidGreen,
    /// File or symbol body changed while the symbol still exists; verify before trusting.
    DriftedAmber,
    /// File or symbol was deleted, or anchor belongs to an abandoned branch.
    OrphanedRed,
    /// Memory is not bound to specific code symbols.
    Unanchored,
}

impl DriftStatus {
    /// Badge shown alongside hydrated entries.
    #[must_use]
    pub const fn badge(self) -> &'static str {
        match self {
            Self::ValidGreen => "ANCHOR:GREEN",
            Self::DriftedAmber => "DRIFTED:CHECK",
            Self::OrphanedRed => "ORPHANED:ARCHIVED",
            Self::Unanchored => "UNANCHORED",
        }
    }
}

/// Known AI coding agent harnesses supported by Khipu auto-taps and hydration profiles.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, Default)]
#[serde(rename_all = "snake_case")]
#[non_exhaustive]
pub enum HarnessKind {
    /// Anthropic Claude Code CLI / IDE.
    ClaudeCode,
    /// Google Antigravity IDE / App / CLI.
    Antigravity,
    /// `OpenAI` Codex CLI / App / IDE.
    Codex,
    /// Cursor editor.
    Cursor,
    /// Windsurf (Codeium Cascade) editor.
    Windsurf,
    /// GitHub Copilot CLI / IDE / Agent.
    Copilot,
    /// Google Gemini CLI.
    GeminiCli,
    /// `OpenCode` terminal agent.
    OpenCode,
    /// Any other MCP-compatible or `AGENTS.md`-aware harness.
    #[default]
    Generic,
}

impl HarnessKind {
    /// Canonical vendor name associated with this harness.
    #[must_use]
    pub const fn vendor(self) -> &'static str {
        match self {
            Self::ClaudeCode => "anthropic",
            Self::Antigravity | Self::GeminiCli => "google",
            Self::Codex => "openai",
            Self::Cursor => "cursor",
            Self::Windsurf => "codeium",
            Self::Copilot => "github",
            Self::OpenCode => "opencode",
            Self::Generic => "generic",
        }
    }

    /// Recommended model-family hydration render profile for this harness.
    #[must_use]
    pub const fn default_profile(self) -> RenderProfile {
        match self {
            Self::ClaudeCode => RenderProfile::ClaudeXml,
            Self::Codex => RenderProfile::CodexCompact,
            Self::Antigravity | Self::GeminiCli => RenderProfile::GeminiStructured,
            Self::Cursor | Self::Windsurf | Self::Copilot | Self::OpenCode | Self::Generic => {
                RenderProfile::PlainMarkdown
            }
        }
    }
}

impl FromStr for HarnessKind {
    type Err = KhipuError;

    fn from_str(s: &str) -> Result<Self> {
        match s.to_ascii_lowercase().as_str() {
            "claude" | "claude-code" | "claude_code" => Ok(Self::ClaudeCode),
            "antigravity" | "agy" => Ok(Self::Antigravity),
            "codex" | "codex-cli" | "openai-codex" => Ok(Self::Codex),
            "cursor" => Ok(Self::Cursor),
            "windsurf" | "codeium" => Ok(Self::Windsurf),
            "copilot" | "github-copilot" => Ok(Self::Copilot),
            "gemini" | "gemini-cli" | "gemini_cli" => Ok(Self::GeminiCli),
            "opencode" => Ok(Self::OpenCode),
            "generic" => Ok(Self::Generic),
            other => Err(KhipuError::Validation {
                field: "harness",
                reason: format!("unknown harness `{other}`"),
            }),
        }
    }
}

/// Model-family adaptive context rendering profile.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
#[non_exhaustive]
pub enum RenderProfile {
    /// Strict XML framing with concise <120-line index discipline for Claude models.
    ClaudeXml,
    /// Compact Markdown + YAML headers tuned to Codex's ~2,400-token startup budget.
    CodexCompact,
    /// Hierarchical progressive disclosure aligned with Antigravity / Gemini models.
    GeminiStructured,
    /// Universal Markdown readable by any harness or reader.
    PlainMarkdown,
}

impl FromStr for RenderProfile {
    type Err = KhipuError;

    fn from_str(s: &str) -> Result<Self> {
        match s.to_ascii_lowercase().as_str() {
            "claude" | "claude-xml" | "claude_xml" => Ok(Self::ClaudeXml),
            "codex" | "codex-compact" | "codex_compact" => Ok(Self::CodexCompact),
            "gemini" | "antigravity" | "gemini-structured" | "gemini_structured" => {
                Ok(Self::GeminiStructured)
            }
            "markdown" | "plain" | "plain-markdown" | "plain_markdown" => Ok(Self::PlainMarkdown),
            other => Err(KhipuError::Validation {
                field: "profile",
                reason: format!("unknown render profile `{other}`"),
            }),
        }
    }
}

/// Structural Git + Tree-sitter AST code anchor that survives line-number shifts.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct CodeAnchor {
    /// Repository-relative POSIX file path.
    pub file_path: String,
    /// BLAKE3 hash of the full file contents at anchor creation time.
    pub file_blob_hash: String,
    /// Optional Tree-sitter extracted symbol name (e.g. `Ledger::append` or `handleWebhook`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub symbol_fqn: Option<String>,
    /// BLAKE3 hash of the normalized AST subtree for `symbol_fqn` (whitespace/comment invariant).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ast_subtree_hash: Option<String>,
}

/// Provenance metadata recording which harness and model created a memory capsule.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct HarnessOrigin {
    /// Vendor identifier (e.g. `anthropic`, `google`, `openai`).
    pub vendor: String,
    /// Harness kind.
    pub harness: HarnessKind,
    /// Optional model identifier (e.g. `claude-opus-4.7`, `gemini-4-neon`, `gpt-5.4`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub model: Option<String>,
    /// Optional upstream harness session identifier.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub session_id: Option<String>,
}

impl HarnessOrigin {
    /// Constructs a provenance descriptor for a given harness and optional model.
    #[must_use]
    pub fn new(harness: HarnessKind, model: Option<String>, session_id: Option<String>) -> Self {
        Self {
            vendor: harness.vendor().to_owned(),
            harness,
            model,
            session_id,
        }
    }
}

/// Status of an individual step inside a Plane 3 workstream plan DAG.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
#[non_exhaustive]
pub enum PlanStepStatus {
    /// Not started yet.
    Pending,
    /// Currently being worked on.
    InProgress,
    /// Completed and verified.
    Done,
    /// Blocked on an open dependency or failing check.
    Blocked,
}

/// A single step inside a live workstream execution plan.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct PlanStep {
    /// Stable short step identifier (e.g. `s1`).
    pub id: String,
    /// Current lifecycle state.
    pub status: PlanStepStatus,
    /// Concise summary of the step.
    pub summary: String,
}

/// Negative memory record capturing a tried-and-failed approach so future harnesses do not repeat it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct DeadEnd {
    /// Description of the attempted approach.
    pub attempt: String,
    /// Concrete failure evidence (error message, benchmark regression, invariant violation).
    pub failure_evidence: String,
    /// Trust tier of the evidence (typically `T1VerifiedExecution`).
    pub trust_tier: TrustTier,
    /// Optional code anchors related to the failed attempt.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub anchors: Vec<CodeAnchor>,
}

/// Semantic intent explaining why an uncommitted working-tree file has partial edits.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct DirtyEditIntent {
    /// Repository-relative path of the modified file.
    pub path: String,
    /// Why this file is currently modified and what remains unfinished.
    pub intent: String,
}

/// Plane 3 live working-set checkpoint enabling instant mid-task harness hopping.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct WorkstreamState {
    /// Concrete objective and acceptance criteria for the active workstream.
    pub objective: String,
    /// Git HEAD commit SHA at checkpoint time, if inside a Git repository.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub base_commit: Option<String>,
    /// BLAKE3 digest of the dirty working tree diff at checkpoint time.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub dirty_tree_digest: Option<String>,
    /// Ordered execution plan steps.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub plan_dag: Vec<PlanStep>,
    /// Negative memory / Dead-End Registry.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub dead_ends: Vec<DeadEnd>,
    /// Semantic explanation of uncommitted local edits.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub uncommitted_edits_intent: Vec<DirtyEditIntent>,
    /// Open ambiguities or pending verification checks for the next agent.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub open_questions: Vec<String>,
}

/// Canonical, content-addressed, cryptographically verifiable unit of Khipu memory.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct MemoryCapsule {
    /// BLAKE3 hash of the canonical unsigned payload.
    pub id: CapsuleId,
    /// Merkle-DAG causal parent capsules (empty for root entries).
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub parent_ids: Vec<CapsuleId>,
    /// Newer capsule that supersedes this entry (bi-temporal causal invalidation).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub superseded_by: Option<CapsuleId>,
    /// Non-empty reason when automatically evicted from active recall due to rot/orphan/decay.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub archived_reason: Option<String>,
    /// Absolute UTC creation timestamp.
    pub created_at: DateTime<Utc>,
    /// Storage plane classification.
    pub plane: Plane,
    /// Semantic memory category.
    pub kind: MemoryKind,
    /// Security trust & taint tier.
    pub trust_tier: TrustTier,
    /// Repository scope identifier.
    pub repo_id: RepoId,
    /// Git branch overlay scope.
    pub branch: BranchName,
    /// Short L0 index summary (kept under ~120 chars for token-efficient scanning).
    pub title: String,
    /// Full L2 memory payload.
    pub body: String,
    /// Free-form classification tags.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub tags: Vec<String>,
    /// Zero-LLM Git + AST code anchors.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub anchors: Vec<CodeAnchor>,
    /// Harness/model provenance metadata.
    pub origin: HarnessOrigin,
    /// Structured hot working-set payload (populated for `Plane::Workstream`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub workstream: Option<WorkstreamState>,
    /// Optional hex-encoded Ed25519 signature over `id` bytes.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub signature: Option<String>,
    /// Optional hex-encoded 32-byte Ed25519 verifying key of the capsule's signer (for multi-signer team vaults).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub signer_pubkey: Option<String>,
}

/// Unsigned input builder payload used before hashing, scrubbing, and signing a [`MemoryCapsule`].
#[derive(Debug, Clone, Serialize)]
pub(crate) struct UnsignedCapsulePayload<'a> {
    pub parent_ids: &'a [CapsuleId],
    pub created_at: DateTime<Utc>,
    pub plane: Plane,
    pub kind: MemoryKind,
    pub trust_tier: TrustTier,
    pub repo_id: &'a RepoId,
    pub branch: &'a BranchName,
    pub title: &'a str,
    pub body: &'a str,
    pub tags: &'a [String],
    pub anchors: &'a [CodeAnchor],
    pub origin: &'a HarnessOrigin,
    pub workstream: &'a Option<WorkstreamState>,
}

impl MemoryCapsule {
    /// Returns the unsigned canonical view used for deterministic BLAKE3 hashing.
    pub(crate) fn unsigned_payload(&self) -> UnsignedCapsulePayload<'_> {
        UnsignedCapsulePayload {
            parent_ids: &self.parent_ids,
            created_at: self.created_at,
            plane: self.plane,
            kind: self.kind,
            trust_tier: self.trust_tier,
            repo_id: &self.repo_id,
            branch: &self.branch,
            title: &self.title,
            body: &self.body,
            tags: &self.tags,
            anchors: &self.anchors,
            origin: &self.origin,
            workstream: &self.workstream,
        }
    }
}

/// Recall search result pairing a capsule with its verified AST drift status and freshness-weighted score.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RecallHit {
    /// Matched memory capsule.
    pub capsule: MemoryCapsule,
    /// Deterministic drift verification status against the current workspace.
    pub drift: DriftStatus,
    /// Relevance score incorporating trust tier, AST freshness, and temporal decay.
    pub score: f64,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn capsule_id_rejects_malformed_input() {
        assert!(CapsuleId::new("sha256:abcd").is_err());
        assert!(CapsuleId::new("blake3:short").is_err());
        let valid = CapsuleId::from_hash(blake3::hash(b"khipu"));
        assert_eq!(valid.short().len(), 12);
    }

    #[test]
    fn trust_tier_enforces_auto_promotion_ttl_and_workspace_rules() {
        assert!(TrustTier::T0HumanAuthoritative.can_be_directive());
        assert!(TrustTier::T1VerifiedExecution.eligible_for_auto_promotion());
        assert!(!TrustTier::T2AgentObservation.eligible_for_auto_promotion());
        assert!(!TrustTier::T3UntrustedExternal.eligible_for_auto_promotion());
        assert!(!TrustTier::T3UntrustedExternal.can_cross_workspace());
        assert!(
            TrustTier::T3UntrustedExternal.idle_ttl_days()
                < TrustTier::T2AgentObservation.idle_ttl_days()
        );
    }

    #[test]
    fn branch_name_rejects_traversal_and_spaces() {
        assert!(BranchName::new("feat/idempotent-retries").is_ok());
        assert!(BranchName::new("main..dev").is_err());
        assert!(BranchName::new("bad branch").is_err());
        assert!(BranchName::new("   ").is_err());
    }
}
