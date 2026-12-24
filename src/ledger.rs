//! Append-only Merkle-CRDT ledger, rebuildable SQLite FTS5 index, auto-reconciling branch overlays, and RRF fusion.

use crate::anchor::{list_local_branches, list_merged_branches, verify_anchors};
use crate::embed::{
    EMBEDDING_DIMS, cosine_similarity, decode_embedding, embed_text, encode_embedding,
};
use crate::error::{Result, VigillError};
use crate::model::{
    BranchName, BriefItem, BriefRepoSummary, BriefTopicSummary, BriefTotals, BriefWorkstream,
    CapsuleId, CapsuleLineage, CodeAnchor, CompactFullCapsule, CompactRecallHit, DriftStatus,
    HarnessOrigin, LineageNode, MemoryCapsule, MemoryKind, PlanStepStatus, Plane, RecallHit,
    RepoId, SessionBrief, TemporalWindow, TimelineEntry, TrustTier, WorkstreamState,
};
use crate::security::{
    AuditEvent, DlpPolicy, OperatorKey, PqcKeyPair, SecretScrubber, TaintFirewall, TeamKeyring,
    append_audit_event,
};
use chrono::{DateTime, Datelike, Duration, NaiveDate, TimeZone, Utc};
use rusqlite::{Connection, params};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashMap, HashSet, VecDeque};
use std::fs::{self, OpenOptions};
use std::io::{BufRead, BufReader, Write};
use std::path::{Path, PathBuf};

/// Event persisted into the append-only Merkle-CRDT ledger (`ledger.jsonl`).
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "op", rename_all = "snake_case")]
pub(crate) enum LedgerEvent {
    Append {
        capsule: Box<MemoryCapsule>,
    },
    Supersede {
        old_id: CapsuleId,
        new_id: CapsuleId,
    },
    Archive {
        id: CapsuleId,
        reason: String,
    },
    PromoteBranch {
        repo_id: RepoId,
        from_branch: BranchName,
        to_branch: BranchName,
    },
}

impl LedgerEvent {
    /// Returns a deterministic set-union identity key for Merkle-CRDT deduplication.
    pub(crate) fn canonical_key(&self) -> String {
        match self {
            Self::Append { capsule } => format!("append:{}", capsule.id),
            Self::Supersede { old_id, new_id } => format!("supersede:{old_id}:{new_id}"),
            Self::Archive { id, reason } => format!("archive:{id}:{reason}"),
            Self::PromoteBranch {
                repo_id,
                from_branch,
                to_branch,
            } => format!("promote:{repo_id}:{from_branch}:{to_branch}"),
        }
    }
}

/// Parameters for searching active memories via [`MemoryLedger::recall`].
#[derive(Debug, Clone)]
pub struct RecallQuery<'a> {
    /// Repository working tree used for zero-LLM AST drift verification.
    pub workspace: &'a Path,
    /// Target repository identifier.
    pub repo_id: &'a RepoId,
    /// Active Git branch overlay.
    pub branch: &'a BranchName,
    /// Full-text search keywords (empty string lists recent active entries).
    pub query: &'a str,
    /// Maximum number of ranked hits to return.
    pub limit: usize,
    /// Whether to include orphaned (`OrphanedRed`) historical capsules.
    pub include_orphaned: bool,
    /// Whether to include non-`T3` preferences/procedures from other repositories.
    pub include_cross_repo: bool,
}

/// Request payload for appending a new capsule to the Vigill ledger.
#[derive(Debug, Clone)]
pub struct NewCapsule {
    /// Causal parent capsules in the Merkle-DAG.
    pub parent_ids: Vec<CapsuleId>,
    /// Target storage plane.
    pub plane: Plane,
    /// Semantic kind of memory.
    pub kind: MemoryKind,
    /// Security trust & taint tier.
    pub trust_tier: TrustTier,
    /// Repository scope.
    pub repo_id: RepoId,
    /// Branch overlay scope.
    pub branch: BranchName,
    /// Concise L0 index title.
    pub title: String,
    /// Full L2 body content.
    pub body: String,
    /// Classification tags.
    pub tags: Vec<String>,
    /// Zero-LLM Git + AST code anchors.
    pub anchors: Vec<CodeAnchor>,
    /// Harness/model provenance.
    pub origin: HarnessOrigin,
    /// Optional Plane 3 hot working-set payload.
    pub workstream: Option<WorkstreamState>,
}

/// Result of automatic Git branch overlay reconciliation.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct BranchReconcileReport {
    /// Capsules automatically promoted from merged feature branches onto the active branch.
    pub promoted: usize,
    /// Capsules automatically archived because their unmerged feature branch was deleted.
    pub archived_abandoned: usize,
}

/// Local-first storage engine owning the Merkle-CRDT ledger and rebuildable SQLite FTS5 index.
pub struct MemoryLedger {
    store_dir: PathBuf,
    ledger_path: PathBuf,
    index_path: PathBuf,
    keyring_path: PathBuf,
    audit_path: PathBuf,
    key: OperatorKey,
    pqc_key: PqcKeyPair,
    keyring: TeamKeyring,
    dlp_policy: DlpPolicy,
    conn: Connection,
}

/// Non-sensitive aggregate integer counters extracted from the local ledger for zero-knowledge telemetry.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct LedgerTelemetryCounts {
    /// Active (non-superseded, non-archived) capsules.
    pub active_capsules: u64,
    /// Cold (superseded or archived) capsules.
    pub cold_capsules: u64,
    /// Active negative-memory (`dead_end`) capsules.
    pub dead_ends_count: u64,
    /// Active Plane 1 constitution / auto-promoted invariant capsules.
    pub auto_invariants: u64,
    /// Active capsules carrying at least one AST anchor.
    pub anchored_active: u64,
    /// Capsules automatically archived due to orphaned AST anchors.
    pub ast_orphaned: u64,
    /// Total DLP secret spans redacted before persistence (from `audit.jsonl`).
    pub secrets_scrubbed: u64,
    /// Sum of `recall_count` across all capsules.
    pub recalls_total: u64,
}

impl MemoryLedger {
    /// Opens or initializes a Vigill store at `store_dir` (e.g. `~/.vigill`).
    ///
    /// # Errors
    ///
    /// Returns [`VigillError`] if directories, signing keys, or SQLite FTS5 initialization fail.
    pub fn open(store_dir: &Path) -> Result<Self> {
        fs::create_dir_all(store_dir)?;
        let ledger_path = store_dir.join("ledger.jsonl");
        let index_path = store_dir.join("index.sqlite");
        let key_path = store_dir.join("key.ed25519");
        let pqc_key_path = store_dir.join("pqc.mlkem768.key");
        let keyring_path = store_dir.join("team_keyring.json");
        let dlp_path = store_dir.join("dlp_policy.json");
        let audit_path = store_dir.join("audit.jsonl");

        let key = OperatorKey::load_or_create(&key_path)?;
        let pqc_key = PqcKeyPair::load_or_create(&pqc_key_path)?;
        let keyring = TeamKeyring::load_or_empty(&keyring_path)?;
        let dlp_policy = DlpPolicy::load_or_empty(&dlp_path)?;
        let conn = Connection::open(&index_path)?;
        init_schema(&conn)?;

        let mut ledger = Self {
            store_dir: store_dir.to_path_buf(),
            ledger_path,
            index_path,
            keyring_path,
            audit_path,
            key,
            pqc_key,
            keyring,
            dlp_policy,
            conn,
        };

        let indexed: i64 = ledger
            .conn
            .query_row("SELECT COUNT(*) FROM capsules", [], |row| row.get(0))?;
        let indexed_vecs: i64 =
            ledger
                .conn
                .query_row("SELECT COUNT(*) FROM capsule_vectors", [], |row| row.get(0))?;
        if (indexed == 0 || indexed_vecs < indexed) && ledger.ledger_path.exists() {
            ledger.rebuild_index()?;
        }

        Ok(ledger)
    }

    /// Returns the store directory path.
    #[must_use]
    pub fn store_dir(&self) -> &Path {
        &self.store_dir
    }

    /// Returns the SQLite index path.
    #[must_use]
    pub fn index_path(&self) -> &Path {
        &self.index_path
    }

    /// Returns the non-secret 16-hex-character fingerprint of the local Ed25519 operator key.
    #[must_use]
    pub fn key_fingerprint(&self) -> String {
        self.key.key_fingerprint()
    }

    /// Returns a reference to the machine-local NIST FIPS 203 `ML-KEM-768` post-quantum keypair.
    #[must_use]
    pub fn pqc_key(&self) -> &PqcKeyPair {
        &self.pqc_key
    }

    /// Returns the non-secret 16-hex-character fingerprint of the local `ML-KEM-768` public key.
    #[must_use]
    pub fn pqc_fingerprint(&self) -> String {
        self.pqc_key.pqc_fingerprint()
    }

    /// Returns the 64-hex-char Ed25519 verifying key for sharing with teammates.
    #[must_use]
    pub fn verifying_key_hex(&self) -> String {
        self.key.verifying_key_hex()
    }

    /// Returns the 64-hex-char X25519 public key for multi-recipient team envelope encryption.
    #[must_use]
    pub fn x25519_public_hex(&self) -> String {
        self.key.x25519_public_hex()
    }

    /// Returns a read-only view of the loaded [`DlpPolicy`].
    #[must_use]
    pub fn dlp_policy(&self) -> &DlpPolicy {
        &self.dlp_policy
    }

    /// Returns a read-only view of the loaded [`TeamKeyring`].
    #[must_use]
    pub fn team_keyring(&self) -> &TeamKeyring {
        &self.keyring
    }

    /// Returns a mutable reference to the loaded [`TeamKeyring`].
    pub fn team_keyring_mut(&mut self) -> &mut TeamKeyring {
        &mut self.keyring
    }

    /// Persists the current [`TeamKeyring`] to `<store_dir>/team_keyring.json`.
    ///
    /// # Errors
    ///
    /// Returns [`VigillError`] on serialization or filesystem failure.
    pub fn save_team_keyring(&self) -> Result<()> {
        self.keyring.save(&self.keyring_path)
    }

    /// Appends a scrubbed, taint-checked, BLAKE3-hashed, Ed25519-signed capsule to the ledger.
    ///
    /// For [`Plane::Workstream`], automatically supersedes the previous live workstream checkpoint
    /// on `(repo_id, branch)` so stale working-set snapshots never accumulate.
    ///
    /// # Errors
    ///
    /// Returns [`VigillError::TaintViolation`] if the taint lattice forbids the write, or I/O /
    /// serialization errors on persistence failure.
    pub fn append(&mut self, input: NewCapsule) -> Result<MemoryCapsule> {
        TaintFirewall::check_plane_write(input.plane, input.trust_tier)?;

        let prior_ws_id = if input.plane == Plane::Workstream {
            self.latest_workstream(&input.repo_id, &input.branch)?
                .map(|c| c.id)
        } else {
            None
        };

        let scrubbed_title = SecretScrubber::scrub_with_policy(&input.title, &self.dlp_policy);
        let scrubbed_body = SecretScrubber::scrub_with_policy(&input.body, &self.dlp_policy);
        let total_redactions = scrubbed_title.redactions + scrubbed_body.redactions;
        if total_redactions > 0 {
            tracing::warn!(
                redactions = total_redactions,
                "redacted credentials/DLP spans before ledger write"
            );
            let _ = append_audit_event(
                &self.audit_path,
                "dlp_redaction",
                &format!("redactions={total_redactions} repo={}", input.repo_id),
            );
        }

        let mut parent_ids = input.parent_ids;
        if let Some(ref prev) = prior_ws_id
            && !parent_ids.contains(prev)
        {
            parent_ids.push(prev.clone());
        }

        let workstream = input
            .workstream
            .map(|ws| scrub_workstream(ws, &self.dlp_policy));
        let scrubbed_tags: Vec<String> = input
            .tags
            .into_iter()
            .map(|t| SecretScrubber::scrub_with_policy(&t, &self.dlp_policy).sanitized)
            .collect();

        let mut capsule = MemoryCapsule {
            id: CapsuleId::from_hash(blake3::hash(b"pending")),
            parent_ids,
            superseded_by: None,
            archived_reason: None,
            created_at: Utc::now(),
            plane: input.plane,
            kind: input.kind,
            trust_tier: input.trust_tier,
            repo_id: input.repo_id,
            branch: input.branch,
            title: scrubbed_title.sanitized,
            body: scrubbed_body.sanitized,
            tags: scrubbed_tags,
            anchors: input.anchors,
            origin: input.origin,
            workstream,
            signature: None,
            signer_pubkey: None,
        };

        self.key.seal_capsule(&mut capsule)?;
        append_jsonl(
            &self.ledger_path,
            &LedgerEvent::Append {
                capsule: Box::new(capsule.clone()),
            },
        )?;
        index_capsule(&self.conn, &capsule)?;
        let _ = append_audit_event(
            &self.audit_path,
            "capsule_append",
            &format!(
                "id={} plane={:?} kind={:?} repo={} branch={}",
                capsule.id.short(),
                capsule.plane,
                capsule.kind,
                capsule.repo_id,
                capsule.branch
            ),
        );

        if let Some(prev_id) = prior_ws_id {
            self.supersede(&prev_id, &capsule.id)?;
        }

        tracing::info!(
            capsule_id = capsule.id.short(),
            plane = ?capsule.plane,
            kind = ?capsule.kind,
            branch = capsule.branch.as_str(),
            "appended capsule to ledger"
        );
        Ok(capsule)
    }

    /// Marks `old_id` as causally superseded by `new_id` (preserving immutable audit history).
    ///
    /// # Errors
    ///
    /// Returns [`VigillError::NotFound`] if either capsule does not exist.
    pub fn supersede(&mut self, old_id: &CapsuleId, new_id: &CapsuleId) -> Result<()> {
        let mut old_cap = self.get(old_id)?.ok_or_else(|| VigillError::NotFound {
            id: old_id.to_string(),
        })?;
        if self.get(new_id)?.is_none() {
            return Err(VigillError::NotFound {
                id: new_id.to_string(),
            });
        }
        append_jsonl(
            &self.ledger_path,
            &LedgerEvent::Supersede {
                old_id: old_id.clone(),
                new_id: new_id.clone(),
            },
        )?;
        old_cap.superseded_by = Some(new_id.clone());
        let updated_json = serde_json::to_string(&old_cap)?;
        self.conn.execute(
            "UPDATE capsules SET superseded_by = ?1, payload_json = ?2 WHERE id = ?3",
            params![new_id.as_str(), updated_json, old_id.as_str()],
        )?;
        Ok(())
    }

    /// Automatically archives a stale, orphaned, or decayed capsule so it can never rot active context.
    ///
    /// # Errors
    ///
    /// Returns [`VigillError`] on persistence or index update failure.
    pub fn archive(&mut self, id: &CapsuleId, reason: &str) -> Result<()> {
        append_jsonl(
            &self.ledger_path,
            &LedgerEvent::Archive {
                id: id.clone(),
                reason: reason.to_owned(),
            },
        )?;
        if let Some(mut cap) = self.get(id)? {
            cap.archived_reason = Some(reason.to_owned());
            let updated_json = serde_json::to_string(&cap)?;
            self.conn.execute(
                "UPDATE capsules SET archived_reason = ?1, payload_json = ?2 WHERE id = ?3",
                params![reason, updated_json, id.as_str()],
            )?;
        } else {
            self.conn.execute(
                "UPDATE capsules SET archived_reason = ?1 WHERE id = ?2",
                params![reason, id.as_str()],
            )?;
        }
        Ok(())
    }

    /// Promotes active branch-overlay memories from `from_branch` onto `to_branch`.
    ///
    /// # Errors
    ///
    /// Returns [`VigillError`] on persistence or index update failure.
    pub fn promote_branch(
        &mut self,
        repo_id: &RepoId,
        from_branch: &BranchName,
        to_branch: &BranchName,
    ) -> Result<usize> {
        append_jsonl(
            &self.ledger_path,
            &LedgerEvent::PromoteBranch {
                repo_id: repo_id.clone(),
                from_branch: from_branch.clone(),
                to_branch: to_branch.clone(),
            },
        )?;
        let updated = self.conn.execute(
            "UPDATE capsules SET branch = ?1
             WHERE repo_id = ?2 AND branch = ?3
               AND superseded_by IS NULL AND archived_reason IS NULL",
            params![to_branch.as_str(), repo_id.as_str(), from_branch.as_str()],
        )?;
        self.rebuild_index()?;
        Ok(updated)
    }

    /// Automatically reconciles Git branch overlays with zero human commands:
    ///
    /// - Any feature branch already merged into `HEAD` has its active capsules auto-promoted to `active_branch`.
    /// - Any unmerged feature branch that has been deleted from Git has its stale capsules auto-archived.
    ///
    /// # Errors
    ///
    /// Returns [`VigillError`] on ledger or index failure.
    pub fn auto_reconcile_branches(
        &mut self,
        workspace: &Path,
        repo_id: &RepoId,
        active_branch: &BranchName,
    ) -> Result<BranchReconcileReport> {
        let Some(existing_branches) = list_local_branches(workspace) else {
            return Ok(BranchReconcileReport::default());
        };
        let existing_set: HashSet<String> = existing_branches.into_iter().collect();
        let merged_set: HashSet<String> = list_merged_branches(workspace).into_iter().collect();

        let stored_branches: Vec<String> = {
            let mut stmt = self.conn.prepare(
                "SELECT DISTINCT branch FROM capsules
                 WHERE repo_id = ?1
                   AND superseded_by IS NULL
                   AND archived_reason IS NULL",
            )?;
            let rows = stmt.query_map(params![repo_id.as_str()], |row| row.get::<_, String>(0))?;
            rows.collect::<std::result::Result<Vec<_>, _>>()?
        };

        let mut report = BranchReconcileReport::default();
        for branch_str in stored_branches {
            if branch_str == active_branch.as_str()
                || branch_str == "main"
                || branch_str == "master"
            {
                continue;
            }
            if merged_set.contains(&branch_str)
                && let Ok(from_b) = BranchName::new(&branch_str)
            {
                let moved = self.promote_branch(repo_id, &from_b, active_branch)?;
                report.promoted = report.promoted.saturating_add(moved);
            } else if !existing_set.contains(&branch_str) {
                let abandoned_ids: Vec<String> = {
                    let mut stmt = self.conn.prepare(
                        "SELECT id FROM capsules
                         WHERE repo_id = ?1 AND branch = ?2
                           AND superseded_by IS NULL AND archived_reason IS NULL",
                    )?;
                    let rows = stmt.query_map(params![repo_id.as_str(), branch_str], |row| {
                        row.get::<_, String>(0)
                    })?;
                    rows.collect::<std::result::Result<Vec<_>, _>>()?
                };
                for id_str in abandoned_ids {
                    if let Ok(cid) = CapsuleId::new(id_str) {
                        self.archive(&cid, "abandoned_deleted_branch")?;
                        report.archived_abandoned += 1;
                    }
                }
            }
        }

        Ok(report)
    }

    /// Returns the local operator signing/encryption key.
    #[must_use]
    pub(crate) fn operator_key(&self) -> &OperatorKey {
        &self.key
    }

    /// Reads all raw [`LedgerEvent`] records from `ledger.jsonl`.
    pub(crate) fn read_all_events(&self) -> Result<Vec<LedgerEvent>> {
        if !self.ledger_path.exists() {
            return Ok(Vec::new());
        }
        let file = fs::File::open(&self.ledger_path)?;
        let reader = BufReader::new(file);
        let mut events = Vec::new();
        for line in reader.lines() {
            let line = line?;
            if line.trim().is_empty() {
                continue;
            }
            events.push(serde_json::from_str(&line)?);
        }
        Ok(events)
    }

    /// Deterministically merges incoming remote CRDT events into local `ledger.jsonl` by set-union.
    ///
    /// Verifies BLAKE3 content hashes and Ed25519 signatures on every imported capsule before
    /// persisting, skips already-present events, and rebuilds the materialized SQLite index if
    /// any novel events were merged.
    pub(crate) fn merge_events(&mut self, incoming: Vec<LedgerEvent>) -> Result<usize> {
        let existing = self.read_all_events()?;
        let mut seen: HashSet<String> = existing.iter().map(LedgerEvent::canonical_key).collect();
        let vk = self.key.verifying_key();

        let mut novel = Vec::new();
        for event in incoming {
            let key = event.canonical_key();
            if !seen.insert(key) {
                continue;
            }
            if let LedgerEvent::Append { ref capsule } = event {
                self.keyring.verify_capsule(capsule, &vk)?;
            }
            novel.push(event);
        }

        if novel.is_empty() {
            return Ok(0);
        }

        for event in &novel {
            append_jsonl(&self.ledger_path, event)?;
        }
        self.rebuild_index()?;
        Ok(novel.len())
    }

    /// Rebuilds the disposable SQLite FTS5 and semantic vector materialized views from `ledger.jsonl`
    /// using commutative CRDT replay while verifying every capsule hash and Ed25519 signature.
    ///
    /// # Errors
    ///
    /// Returns [`VigillError::TamperDetected`] or [`VigillError::InvalidSignature`] if any ledger
    /// entry fails cryptographic integrity verification.
    pub fn rebuild_index(&mut self) -> Result<usize> {
        let events = self.read_all_events()?;
        let mut capsules: BTreeMap<String, MemoryCapsule> = BTreeMap::new();
        let vk = self.key.verifying_key();
        let mut mutations = Vec::new();
        let mut promotions = Vec::new();

        // Pass 1: verify and insert all Append capsules (order-independent) BEFORE mutating SQLite
        for event in events {
            match event {
                LedgerEvent::Append { capsule } => {
                    self.keyring.verify_capsule(&capsule, &vk)?;
                    capsules.insert(capsule.id.as_str().to_owned(), *capsule);
                }
                LedgerEvent::Supersede { .. } | LedgerEvent::Archive { .. } => {
                    mutations.push(event);
                }
                LedgerEvent::PromoteBranch { .. } => {
                    promotions.push(event);
                }
            }
        }

        // Pass 2: apply Supersede and Archive tombstones
        for event in mutations {
            match event {
                LedgerEvent::Supersede { old_id, new_id } => {
                    if let Some(entry) = capsules.get_mut(old_id.as_str()) {
                        entry.superseded_by = Some(new_id);
                    }
                }
                LedgerEvent::Archive { id, reason } => {
                    if let Some(entry) = capsules.get_mut(id.as_str()) {
                        entry.archived_reason = Some(reason);
                    }
                }
                LedgerEvent::Append { .. } | LedgerEvent::PromoteBranch { .. } => {}
            }
        }

        // Pass 3: apply branch promotions onto non-superseded, non-archived capsules
        for event in promotions {
            if let LedgerEvent::PromoteBranch {
                repo_id,
                from_branch,
                to_branch,
            } = event
            {
                for entry in capsules.values_mut() {
                    if entry.repo_id == repo_id
                        && entry.branch == from_branch
                        && entry.superseded_by.is_none()
                        && entry.archived_reason.is_none()
                    {
                        entry.branch = to_branch.clone();
                    }
                }
            }
        }

        // Snapshot mutable freshness/recall/auto-invariant metadata so rebuilds preserve anti-rot state.
        let mut preserved: HashMap<String, (String, i64, i64)> = HashMap::new();
        {
            let mut stmt = self.conn.prepare(
                "SELECT id, last_verified_at, recall_count, is_auto_invariant FROM capsules",
            )?;
            let rows = stmt.query_map([], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    (
                        r.get::<_, String>(1)?,
                        r.get::<_, i64>(2)?,
                        r.get::<_, i64>(3)?,
                    ),
                ))
            })?;
            for row in rows {
                let (id, meta) = row?;
                preserved.insert(id, meta);
            }
        }

        let tx = self.conn.transaction()?;
        tx.execute_batch(
            "DELETE FROM capsules_fts; DELETE FROM capsules; DELETE FROM capsule_vectors;",
        )?;
        for capsule in capsules.values() {
            index_capsule(&tx, capsule)?;
            if let Some((last_verified_at, recall_count, is_auto_inv)) =
                preserved.get(capsule.id.as_str())
            {
                tx.execute(
                    "UPDATE capsules SET last_verified_at = ?1, recall_count = ?2, is_auto_invariant = ?3 WHERE id = ?4",
                    params![last_verified_at, recall_count, is_auto_inv, capsule.id.as_str()],
                )?;
            }
        }
        tx.commit()?;
        Ok(capsules.len())
    }

    /// Fetches a capsule by exact [`CapsuleId`].
    ///
    /// # Errors
    ///
    /// Returns [`VigillError`] on SQLite or JSON decode failure.
    pub fn get(&self, id: &CapsuleId) -> Result<Option<MemoryCapsule>> {
        let mut stmt = self
            .conn
            .prepare("SELECT payload_json FROM capsules WHERE id = ?1")?;
        let mut rows = stmt.query(params![id.as_str()])?;
        let Some(row) = rows.next()? else {
            return Ok(None);
        };
        let raw: String = row.get(0)?;
        let capsule: MemoryCapsule = serde_json::from_str(&raw)?;
        Ok(Some(capsule))
    }

    /// Lists all active (non-superseded, non-archived) capsules visible to `(repo_id, branch)`.
    ///
    /// # Errors
    ///
    /// Returns [`VigillError`] on SQLite or JSON decode failure.
    pub fn list_active(
        &self,
        repo_id: &RepoId,
        branch: &BranchName,
        include_cross_repo: bool,
    ) -> Result<Vec<MemoryCapsule>> {
        let mut stmt = self.conn.prepare(
            "SELECT payload_json FROM capsules
             WHERE superseded_by IS NULL AND archived_reason IS NULL
             ORDER BY created_at DESC",
        )?;
        let rows = stmt.query_map([], |row| row.get::<_, String>(0))?;
        let mut out = Vec::new();
        for raw in rows {
            let capsule: MemoryCapsule = serde_json::from_str(&raw?)?;
            if !is_visible_in_scope(&capsule, repo_id, branch, include_cross_repo) {
                continue;
            }
            out.push(capsule);
        }
        Ok(out)
    }

    /// Lists capsules across all local repositories ordered newest-first.
    ///
    /// When `include_cold` is `false`, returns only active (non-superseded, non-archived) capsules.
    ///
    /// # Errors
    ///
    /// Returns [`VigillError`] on SQLite or JSON decode failure.
    pub fn list_capsules(&self, include_cold: bool, limit: usize) -> Result<Vec<MemoryCapsule>> {
        let cap = i64::try_from(limit.max(1)).unwrap_or(100);
        let sql = if include_cold {
            "SELECT payload_json FROM capsules ORDER BY created_at DESC LIMIT ?1"
        } else {
            "SELECT payload_json FROM capsules
             WHERE superseded_by IS NULL AND archived_reason IS NULL
             ORDER BY created_at DESC LIMIT ?1"
        };
        let mut stmt = self.conn.prepare(sql)?;
        let rows = stmt.query_map(params![cap], |row| row.get::<_, String>(0))?;
        let mut out = Vec::new();
        for raw in rows {
            out.push(serde_json::from_str(&raw?)?);
        }
        Ok(out)
    }

    /// Lists all active Plane 3 workstream capsules across all local repositories.
    ///
    /// # Errors
    ///
    /// Returns [`VigillError`] on SQLite or JSON decode failure.
    pub fn list_active_workstreams(&self) -> Result<Vec<MemoryCapsule>> {
        self.list_active_where("plane = 'workstream'")
    }

    /// Lists all active negative-memory (`dead_end`) capsules across all local repositories.
    ///
    /// # Errors
    ///
    /// Returns [`VigillError`] on SQLite or JSON decode failure.
    pub fn list_active_dead_ends(&self) -> Result<Vec<MemoryCapsule>> {
        self.list_active_where("kind = 'dead_end'")
    }

    /// Lists all active Plane 1 constitution invariants (including steward-promoted invariants)
    /// across all local repositories.
    ///
    /// # Errors
    ///
    /// Returns [`VigillError`] on SQLite or JSON decode failure.
    pub fn list_active_constitution(&self) -> Result<Vec<MemoryCapsule>> {
        self.list_active_where("(plane = 'constitution' OR is_auto_invariant = 1)")
    }

    /// Updates the materialized `is_auto_invariant` flags for `(repo_id, branch)` after a steward pass.
    ///
    /// # Errors
    ///
    /// Returns [`VigillError`] on SQLite failure.
    pub fn set_auto_invariants(
        &mut self,
        repo_id: &RepoId,
        branch: &BranchName,
        promoted_ids: &[CapsuleId],
    ) -> Result<()> {
        let tx = self.conn.transaction()?;
        tx.execute(
            "UPDATE capsules SET is_auto_invariant = 0 WHERE repo_id = ?1 AND branch = ?2",
            params![repo_id.as_str(), branch.as_str()],
        )?;
        for id in promoted_ids {
            tx.execute(
                "UPDATE capsules SET is_auto_invariant = 1 WHERE id = ?1",
                params![id.as_str()],
            )?;
        }
        tx.commit()?;
        Ok(())
    }

    fn list_active_where(&self, clause: &str) -> Result<Vec<MemoryCapsule>> {
        let sql = format!(
            "SELECT payload_json FROM capsules
             WHERE superseded_by IS NULL AND archived_reason IS NULL AND {clause}
             ORDER BY created_at DESC"
        );
        let mut stmt = self.conn.prepare(&sql)?;
        let rows = stmt.query_map([], |row| row.get::<_, String>(0))?;
        let mut out = Vec::new();
        for raw in rows {
            out.push(serde_json::from_str(&raw?)?);
        }
        Ok(out)
    }

    /// Reads the latest `limit` structured [`AuditEvent`] records newest-first from `audit.jsonl`.
    #[must_use]
    pub fn recent_audit_events(&self, limit: usize) -> Vec<AuditEvent> {
        let Ok(content) = fs::read_to_string(&self.audit_path) else {
            return Vec::new();
        };
        let mut events: Vec<AuditEvent> = content
            .lines()
            .filter_map(|line| serde_json::from_str::<AuditEvent>(line).ok())
            .collect();
        events.reverse();
        events.truncate(limit);
        events
    }

    /// Returns the single live Plane 3 workstream checkpoint for `(repo_id, branch)`.
    ///
    /// # Errors
    ///
    /// Returns [`VigillError`] on SQLite or JSON decode failure.
    pub fn latest_workstream(
        &self,
        repo_id: &RepoId,
        branch: &BranchName,
    ) -> Result<Option<MemoryCapsule>> {
        let mut stmt = self.conn.prepare(
            "SELECT payload_json FROM capsules
             WHERE plane = 'workstream'
               AND repo_id = ?1
               AND branch = ?2
               AND superseded_by IS NULL
               AND archived_reason IS NULL
             ORDER BY created_at DESC
             LIMIT 1",
        )?;
        let mut rows = stmt.query(params![repo_id.as_str(), branch.as_str()])?;
        let Some(row) = rows.next()? else {
            return Ok(None);
        };
        let raw: String = row.get(0)?;
        Ok(Some(serde_json::from_str(&raw)?))
    }

    /// Returns the last-verified timestamp and recall count for a capsule (used for temporal decay).
    ///
    /// # Errors
    ///
    /// Returns [`VigillError`] on SQLite query failure.
    pub fn freshness(&self, id: &CapsuleId) -> Result<(DateTime<Utc>, u64)> {
        let mut stmt = self
            .conn
            .prepare("SELECT last_verified_at, recall_count FROM capsules WHERE id = ?1")?;
        let mut rows = stmt.query(params![id.as_str()])?;
        if let Some(row) = rows.next()? {
            let ts_str: String = row.get(0)?;
            let count: i64 = row.get(1)?;
            let ts = DateTime::parse_from_rfc3339(&ts_str)
                .map(|dt| dt.with_timezone(&Utc))
                .unwrap_or_else(|_| Utc::now());
            return Ok((ts, u64::try_from(count.max(0)).unwrap_or(0)));
        }
        Ok((Utc::now(), 0))
    }

    /// Refreshes a capsule's `last_verified_at` timestamp (resetting its anti-rot idle TTL).
    ///
    /// # Errors
    ///
    /// Returns [`VigillError`] on SQLite update failure.
    pub fn touch_verified(&self, id: &CapsuleId) -> Result<()> {
        self.conn.execute(
            "UPDATE capsules SET last_verified_at = ?1, recall_count = recall_count + 1 WHERE id = ?2",
            params![Utc::now().to_rfc3339(), id.as_str()],
        )?;
        Ok(())
    }

    /// Computes `(distinct_harnesses, total_confirmations)` for `winner_id` by walking all
    /// non-archived capsules that were causally superseded into `winner_id`.
    ///
    /// # Errors
    ///
    /// Returns [`VigillError`] on SQLite or JSON decode failure.
    pub fn corroboration_stats(&self, winner_id: &CapsuleId) -> Result<(usize, usize)> {
        let mut frontier = vec![winner_id.as_str().to_owned()];
        let mut visited: HashSet<String> = HashSet::new();
        let mut harnesses: HashSet<crate::model::HarnessKind> = HashSet::new();

        while let Some(current) = frontier.pop() {
            if !visited.insert(current.clone()) {
                continue;
            }
            if let Ok(cid) = CapsuleId::new(&current)
                && let Some(cap) = self.get(&cid)?
                && cap.archived_reason.is_none()
            {
                harnesses.insert(cap.origin.harness);
            }
            let mut stmt = self.conn.prepare(
                "SELECT id FROM capsules WHERE superseded_by = ?1 AND archived_reason IS NULL",
            )?;
            let children = stmt.query_map(params![current], |row| row.get::<_, String>(0))?;
            for child in children {
                frontier.push(child?);
            }
        }

        Ok((harnesses.len(), visited.len()))
    }

    /// Searches active memories using hybrid lexical (SQLite FTS5 BM25) + local semantic
    /// embedding cosine similarity fused via [`rrf_fuse`], with zero-LLM AST drift verification,
    /// temporal decay, and lossless Cold-archive fallback for sparse or historical queries.
    ///
    /// Automatically refreshes `last_verified_at` on active hits whose AST anchors verify `ValidGreen`.
    ///
    /// # Errors
    ///
    /// Returns [`VigillError`] on SQLite or JSON decode failure.
    pub fn recall(&self, req: &RecallQuery<'_>) -> Result<Vec<RecallHit>> {
        self.recall_with_archive(req, false)
    }

    /// Like [`MemoryLedger::recall`], with explicit control over searching Cold (superseded/archived) history.
    ///
    /// # Errors
    ///
    /// Returns [`VigillError`] on SQLite or JSON decode failure.
    pub fn recall_with_archive(
        &self,
        req: &RecallQuery<'_>,
        include_archive: bool,
    ) -> Result<Vec<RecallHit>> {
        let now = Utc::now();
        let temporal = parse_temporal_query(req.query, now);
        let active_hits = self.search_active_in_scope(req, &temporal, now)?;

        let hits = if !req.query.trim().is_empty()
            && (include_archive
                || temporal.historical_intent
                || active_hits.len() < req.limit.min(3))
        {
            let cold_hits = self.search_cold_in_scope(req, &temporal, include_archive, now)?;
            if cold_hits.is_empty() {
                let mut out = active_hits;
                out.truncate(req.limit);
                out
            } else if temporal.historical_intent {
                let mut combined = cold_hits;
                combined.extend(active_hits);
                combined.sort_by(|a, b| b.score.total_cmp(&a.score));
                let mut seen = HashSet::new();
                combined.retain(|h| seen.insert(h.capsule.id.as_str().to_owned()));
                combined.truncate(req.limit);
                combined
            } else {
                rrf_fuse(&[active_hits, cold_hits], req.limit)
            }
        } else {
            let mut out = active_hits;
            out.truncate(req.limit);
            out
        };

        for hit in &hits {
            if hit.capsule.superseded_by.is_none()
                && hit.capsule.archived_reason.is_none()
                && hit.drift == DriftStatus::ValidGreen
            {
                let _ = self.touch_verified(&hit.capsule.id);
            }
        }
        Ok(hits)
    }

    fn search_active_in_scope(
        &self,
        req: &RecallQuery<'_>,
        temporal: &TemporalWindow,
        now: DateTime<Utc>,
    ) -> Result<Vec<RecallHit>> {
        const SEMANTIC_MIN_SIMILARITY: f32 = 0.22;

        let fts_query = sanitize_fts_query(req.query);
        if fts_query.is_empty() {
            let active = self.list_active(req.repo_id, req.branch, req.include_cross_repo)?;
            let mut list = Vec::with_capacity(active.len().min(req.limit));
            for (idx, capsule) in active.into_iter().enumerate() {
                let base = 1.0 / (1.0 + idx as f64);
                if let Some(hit) = self.score_candidate(req, capsule, base, now)? {
                    list.push(hit);
                }
            }
            list.sort_by(|a, b| b.score.total_cmp(&a.score));
            list.truncate(req.limit);
            return Ok(list);
        }

        let fetch_cap = i64::try_from(req.limit.saturating_mul(6).max(50)).unwrap_or(150);
        let mut lexical_hits =
            self.fts_search_scoped(req, &fts_query, fetch_cap, false, temporal, false, now)?;
        if lexical_hits.is_empty() {
            let stripped = strip_temporal_stopwords(req.query);
            let stripped_fts = sanitize_fts_query(&stripped);
            if !stripped_fts.is_empty() && stripped_fts != fts_query {
                lexical_hits = self.fts_search_scoped(
                    req,
                    &stripped_fts,
                    fetch_cap,
                    false,
                    temporal,
                    false,
                    now,
                )?;
            }
        }
        lexical_hits.sort_by(|a, b| b.score.total_cmp(&a.score));

        let query_vec = embed_text(req.query);
        let mut semantic_hits = Vec::new();
        {
            let mut stmt = self.conn.prepare(
                "SELECT c.payload_json, v.vec
                 FROM capsules c
                 JOIN capsule_vectors v ON v.id = c.id
                 WHERE c.superseded_by IS NULL
                   AND c.archived_reason IS NULL",
            )?;
            let rows = stmt.query_map([], |row| {
                Ok((row.get::<_, String>(0)?, row.get::<_, Vec<u8>>(1)?))
            })?;
            for row in rows {
                let (raw, vec_bytes) = row?;
                let Some(doc_vec) = decode_embedding(&vec_bytes) else {
                    continue;
                };
                let sim = cosine_similarity(&query_vec, &doc_vec);
                if sim < SEMANTIC_MIN_SIMILARITY {
                    continue;
                }
                let capsule: MemoryCapsule = serde_json::from_str(&raw)?;
                if !is_visible_in_scope(&capsule, req.repo_id, req.branch, req.include_cross_repo) {
                    continue;
                }
                if let Some(mut hit) = self.score_candidate(req, capsule, f64::from(sim), now)? {
                    hit.score *= temporal_boost(hit.capsule.created_at, temporal);
                    semantic_hits.push(hit);
                }
            }
        }
        semantic_hits.sort_by(|a, b| b.score.total_cmp(&a.score));

        Ok(rrf_fuse(&[lexical_hits, semantic_hits], req.limit))
    }

    fn search_cold_in_scope(
        &self,
        req: &RecallQuery<'_>,
        temporal: &TemporalWindow,
        include_archive: bool,
        now: DateTime<Utc>,
    ) -> Result<Vec<RecallHit>> {
        const SEMANTIC_MIN_SIMILARITY: f32 = 0.22;

        let fts_query = sanitize_fts_query(req.query);
        let stripped = strip_temporal_stopwords(req.query);
        let stripped_fts = sanitize_fts_query(&stripped);
        let fetch_cap = i64::try_from(req.limit.saturating_mul(6).max(50)).unwrap_or(150);

        let mut lexical_hits = if !fts_query.is_empty() {
            let mut first = self.fts_search_scoped(
                req,
                &fts_query,
                fetch_cap,
                true,
                temporal,
                include_archive,
                now,
            )?;
            if first.is_empty() && !stripped_fts.is_empty() && stripped_fts != fts_query {
                first = self.fts_search_scoped(
                    req,
                    &stripped_fts,
                    fetch_cap,
                    true,
                    temporal,
                    include_archive,
                    now,
                )?;
            }
            first
        } else {
            Vec::new()
        };
        lexical_hits.sort_by(|a, b| b.score.total_cmp(&a.score));

        let embed_input = if !stripped.is_empty() {
            stripped.as_str()
        } else {
            req.query
        };
        let query_vec = embed_text(embed_input);
        let mut semantic_hits = Vec::new();
        {
            let mut stmt = self.conn.prepare(
                "SELECT c.payload_json, v.vec
                 FROM capsules c
                 JOIN capsule_vectors v ON v.id = c.id
                 WHERE c.superseded_by IS NOT NULL
                    OR c.archived_reason IS NOT NULL",
            )?;
            let rows = stmt.query_map([], |row| {
                Ok((row.get::<_, String>(0)?, row.get::<_, Vec<u8>>(1)?))
            })?;
            for row in rows {
                let (raw, vec_bytes) = row?;
                let Some(doc_vec) = decode_embedding(&vec_bytes) else {
                    continue;
                };
                let sim = cosine_similarity(&query_vec, &doc_vec);
                if sim < SEMANTIC_MIN_SIMILARITY {
                    continue;
                }
                let capsule: MemoryCapsule = serde_json::from_str(&raw)?;
                if !is_visible_in_scope(&capsule, req.repo_id, req.branch, req.include_cross_repo)
                    || !is_cold_eligible(&capsule, include_archive, temporal, req.include_orphaned)
                {
                    continue;
                }
                if let Some(hit) = self.score_cold_candidate(
                    req.workspace,
                    req.repo_id,
                    capsule,
                    f64::from(sim),
                    temporal,
                ) {
                    semantic_hits.push(hit);
                }
            }
        }
        semantic_hits.sort_by(|a, b| b.score.total_cmp(&a.score));

        Ok(rrf_fuse(&[lexical_hits, semantic_hits], req.limit))
    }

    #[expect(clippy::too_many_arguments)]
    fn fts_search_scoped(
        &self,
        req: &RecallQuery<'_>,
        fts_query: &str,
        fetch_cap: i64,
        cold_only: bool,
        temporal: &TemporalWindow,
        include_archive: bool,
        now: DateTime<Utc>,
    ) -> Result<Vec<RecallHit>> {
        let sql = if cold_only {
            "SELECT c.payload_json, bm25(capsules_fts) AS rank
             FROM capsules_fts
             JOIN capsules c ON c.rowid = capsules_fts.rowid
             WHERE capsules_fts MATCH ?1
               AND (c.superseded_by IS NOT NULL OR c.archived_reason IS NOT NULL)
             ORDER BY rank ASC
             LIMIT ?2"
        } else {
            "SELECT c.payload_json, bm25(capsules_fts) AS rank
             FROM capsules_fts
             JOIN capsules c ON c.rowid = capsules_fts.rowid
             WHERE capsules_fts MATCH ?1
               AND c.superseded_by IS NULL
               AND c.archived_reason IS NULL
             ORDER BY rank ASC
             LIMIT ?2"
        };
        let mut stmt = self.conn.prepare(sql)?;
        let rows = stmt.query_map(params![fts_query, fetch_cap], |row| {
            Ok((row.get::<_, String>(0)?, row.get::<_, f64>(1)?))
        })?;
        let mut hits = Vec::new();
        for row in rows {
            let (raw, bm25_rank) = row?;
            let capsule: MemoryCapsule = serde_json::from_str(&raw)?;
            if !is_visible_in_scope(&capsule, req.repo_id, req.branch, req.include_cross_repo) {
                continue;
            }
            let relevance = (-bm25_rank).max(0.0);
            let base_score = relevance / (1.0 + relevance);
            if cold_only {
                if !is_cold_eligible(&capsule, include_archive, temporal, req.include_orphaned) {
                    continue;
                }
                if let Some(hit) = self.score_cold_candidate(
                    req.workspace,
                    req.repo_id,
                    capsule,
                    base_score,
                    temporal,
                ) {
                    hits.push(hit);
                }
            } else if let Some(mut hit) = self.score_candidate(req, capsule, base_score, now)? {
                hit.score *= temporal_boost(hit.capsule.created_at, temporal);
                hits.push(hit);
            }
        }
        Ok(hits)
    }

    #[expect(clippy::unused_self)]
    fn score_cold_candidate(
        &self,
        workspace: &Path,
        active_repo: &RepoId,
        capsule: MemoryCapsule,
        base_score: f64,
        temporal: &TemporalWindow,
    ) -> Option<RecallHit> {
        let drift = if capsule.repo_id == *active_repo {
            verify_anchors(workspace, &capsule.anchors)
        } else {
            DriftStatus::Unanchored
        };
        let trust_boost = match capsule.trust_tier {
            TrustTier::T0HumanAuthoritative => 1.35,
            TrustTier::T1VerifiedExecution => 1.20,
            TrustTier::T2AgentObservation => 1.0,
            TrustTier::T3UntrustedExternal => 0.45,
        };
        let cold_weight = if window_matches(capsule.created_at, temporal) {
            1.20
        } else if temporal.historical_intent {
            0.95
        } else {
            0.72
        };
        Some(RecallHit {
            capsule,
            drift,
            score: base_score * trust_boost * cold_weight,
        })
    }

    fn score_candidate(
        &self,
        req: &RecallQuery<'_>,
        capsule: MemoryCapsule,
        base_score: f64,
        now: DateTime<Utc>,
    ) -> Result<Option<RecallHit>> {
        let drift = verify_anchors(req.workspace, &capsule.anchors);
        if drift == DriftStatus::OrphanedRed && !req.include_orphaned {
            return Ok(None);
        }

        let (last_verified, _) = self.freshness(&capsule.id)?;
        let age_days = (now - last_verified).num_days().max(0) as f64;
        let half_life = (capsule.trust_tier.idle_ttl_days() as f64 / 2.0).max(3.5);
        let decay_factor = (-age_days / half_life).exp().clamp(0.15, 1.0);

        let trust_boost = match capsule.trust_tier {
            TrustTier::T0HumanAuthoritative => 1.35,
            TrustTier::T1VerifiedExecution => 1.20,
            TrustTier::T2AgentObservation => 1.0,
            TrustTier::T3UntrustedExternal => 0.45,
        };
        let drift_factor = match drift {
            DriftStatus::ValidGreen => 1.20,
            DriftStatus::Unanchored => 1.0,
            DriftStatus::DriftedAmber => 0.65,
            DriftStatus::OrphanedRed => 0.20,
        };

        Ok(Some(RecallHit {
            capsule,
            drift,
            score: base_score * trust_boost * drift_factor * decay_factor,
        }))
    }

    /// Searches active memories across all repositories in the ledger using hybrid FTS5 BM25 +
    /// local 256-dim semantic vector RRF fusion, with lossless Cold-archive fallback.
    ///
    /// Enforces `T3UntrustedExternal` cross-workspace isolation via [`TaintFirewall::check_cross_workspace`].
    /// Anchors belonging to other repositories are NOT checked against `workspace` (avoiding false
    /// `OrphanedRed` drops) and are returned with `DriftStatus::Unanchored`. In-repo hits receive
    /// a `1.30x` locality boost.
    ///
    /// # Errors
    ///
    /// Returns [`VigillError`] on SQLite or JSON decode failure.
    pub fn recall_across_repos(
        &self,
        workspace: &Path,
        active_repo: &RepoId,
        active_branch: &BranchName,
        query: &str,
        limit: usize,
    ) -> Result<Vec<RecallHit>> {
        self.recall_across_repos_with_archive(
            workspace,
            active_repo,
            active_branch,
            query,
            limit,
            false,
        )
    }

    /// Like [`MemoryLedger::recall_across_repos`], with explicit control over searching Cold history.
    ///
    /// # Errors
    ///
    /// Returns [`VigillError`] on SQLite or JSON decode failure.
    pub fn recall_across_repos_with_archive(
        &self,
        workspace: &Path,
        active_repo: &RepoId,
        active_branch: &BranchName,
        query: &str,
        limit: usize,
        include_archive: bool,
    ) -> Result<Vec<RecallHit>> {
        let now = Utc::now();
        let temporal = parse_temporal_query(query, now);
        let active_hits = self.search_active_across_repos(
            workspace,
            active_repo,
            active_branch,
            query,
            limit,
            &temporal,
            now,
        )?;

        let hits = if !query.trim().is_empty()
            && (include_archive || temporal.historical_intent || active_hits.len() < limit.min(3))
        {
            let cold_hits = self.search_cold_across_repos(
                workspace,
                active_repo,
                active_branch,
                query,
                limit,
                include_archive,
                &temporal,
            )?;
            if cold_hits.is_empty() {
                let mut out = active_hits;
                out.truncate(limit);
                out
            } else if temporal.historical_intent {
                let mut combined = cold_hits;
                combined.extend(active_hits);
                combined.sort_by(|a, b| b.score.total_cmp(&a.score));
                let mut seen = HashSet::new();
                combined.retain(|h| seen.insert(h.capsule.id.as_str().to_owned()));
                combined.truncate(limit);
                combined
            } else {
                rrf_fuse(&[active_hits, cold_hits], limit)
            }
        } else {
            let mut out = active_hits;
            out.truncate(limit);
            out
        };

        for hit in &hits {
            if hit.capsule.superseded_by.is_none()
                && hit.capsule.archived_reason.is_none()
                && hit.capsule.repo_id == *active_repo
                && hit.drift == DriftStatus::ValidGreen
            {
                let _ = self.touch_verified(&hit.capsule.id);
            }
        }
        Ok(hits)
    }

    #[expect(clippy::too_many_arguments)]
    fn search_active_across_repos(
        &self,
        workspace: &Path,
        active_repo: &RepoId,
        active_branch: &BranchName,
        query: &str,
        limit: usize,
        temporal: &TemporalWindow,
        now: DateTime<Utc>,
    ) -> Result<Vec<RecallHit>> {
        const SEMANTIC_MIN_SIMILARITY: f32 = 0.22;

        let fts_query = sanitize_fts_query(query);
        if fts_query.is_empty() {
            let mut stmt = self.conn.prepare(
                "SELECT payload_json FROM capsules
                 WHERE superseded_by IS NULL AND archived_reason IS NULL
                 ORDER BY created_at DESC",
            )?;
            let rows = stmt.query_map([], |row| row.get::<_, String>(0))?;
            let mut list = Vec::new();
            for (idx, raw) in rows.enumerate() {
                let capsule: MemoryCapsule = serde_json::from_str(&raw?)?;
                let base = 1.0 / (1.0 + idx as f64);
                if let Some(hit) = self.score_cross_repo_candidate(
                    workspace,
                    active_repo,
                    active_branch,
                    capsule,
                    base,
                    now,
                )? {
                    list.push(hit);
                }
            }
            list.sort_by(|a, b| b.score.total_cmp(&a.score));
            list.truncate(limit);
            return Ok(list);
        }

        let fetch_cap = i64::try_from(limit.saturating_mul(6).max(50)).unwrap_or(150);
        let mut lexical_hits = self.fts_search_across_repos(
            workspace,
            active_repo,
            active_branch,
            &fts_query,
            fetch_cap,
            false,
            false,
            temporal,
            now,
        )?;
        if lexical_hits.is_empty() {
            let stripped = strip_temporal_stopwords(query);
            let stripped_fts = sanitize_fts_query(&stripped);
            if !stripped_fts.is_empty() && stripped_fts != fts_query {
                lexical_hits = self.fts_search_across_repos(
                    workspace,
                    active_repo,
                    active_branch,
                    &stripped_fts,
                    fetch_cap,
                    false,
                    false,
                    temporal,
                    now,
                )?;
            }
        }
        lexical_hits.sort_by(|a, b| b.score.total_cmp(&a.score));

        let query_vec = embed_text(query);
        let mut semantic_hits = Vec::new();
        {
            let mut stmt = self.conn.prepare(
                "SELECT c.payload_json, v.vec
                 FROM capsules c
                 JOIN capsule_vectors v ON v.id = c.id
                 WHERE c.superseded_by IS NULL
                   AND c.archived_reason IS NULL",
            )?;
            let rows = stmt.query_map([], |row| {
                Ok((row.get::<_, String>(0)?, row.get::<_, Vec<u8>>(1)?))
            })?;
            for row in rows {
                let (raw, vec_bytes) = row?;
                let Some(doc_vec) = decode_embedding(&vec_bytes) else {
                    continue;
                };
                let sim = cosine_similarity(&query_vec, &doc_vec);
                if sim < SEMANTIC_MIN_SIMILARITY {
                    continue;
                }
                let capsule: MemoryCapsule = serde_json::from_str(&raw)?;
                if let Some(mut hit) = self.score_cross_repo_candidate(
                    workspace,
                    active_repo,
                    active_branch,
                    capsule,
                    f64::from(sim),
                    now,
                )? {
                    hit.score *= temporal_boost(hit.capsule.created_at, temporal);
                    semantic_hits.push(hit);
                }
            }
        }
        semantic_hits.sort_by(|a, b| b.score.total_cmp(&a.score));

        Ok(rrf_fuse(&[lexical_hits, semantic_hits], limit))
    }

    #[expect(clippy::too_many_arguments)]
    fn search_cold_across_repos(
        &self,
        workspace: &Path,
        active_repo: &RepoId,
        active_branch: &BranchName,
        query: &str,
        limit: usize,
        include_archive: bool,
        temporal: &TemporalWindow,
    ) -> Result<Vec<RecallHit>> {
        const SEMANTIC_MIN_SIMILARITY: f32 = 0.22;

        let now = Utc::now();
        let fts_query = sanitize_fts_query(query);
        let stripped = strip_temporal_stopwords(query);
        let stripped_fts = sanitize_fts_query(&stripped);
        let fetch_cap = i64::try_from(limit.saturating_mul(6).max(50)).unwrap_or(150);

        let mut lexical_hits = if !fts_query.is_empty() {
            let mut first = self.fts_search_across_repos(
                workspace,
                active_repo,
                active_branch,
                &fts_query,
                fetch_cap,
                true,
                include_archive,
                temporal,
                now,
            )?;
            if first.is_empty() && !stripped_fts.is_empty() && stripped_fts != fts_query {
                first = self.fts_search_across_repos(
                    workspace,
                    active_repo,
                    active_branch,
                    &stripped_fts,
                    fetch_cap,
                    true,
                    include_archive,
                    temporal,
                    now,
                )?;
            }
            first
        } else {
            Vec::new()
        };
        lexical_hits.sort_by(|a, b| b.score.total_cmp(&a.score));

        let embed_input = if !stripped.is_empty() {
            stripped.as_str()
        } else {
            query
        };
        let query_vec = embed_text(embed_input);
        let mut semantic_hits = Vec::new();
        {
            let mut stmt = self.conn.prepare(
                "SELECT c.payload_json, v.vec
                 FROM capsules c
                 JOIN capsule_vectors v ON v.id = c.id
                 WHERE c.superseded_by IS NOT NULL
                    OR c.archived_reason IS NOT NULL",
            )?;
            let rows = stmt.query_map([], |row| {
                Ok((row.get::<_, String>(0)?, row.get::<_, Vec<u8>>(1)?))
            })?;
            for row in rows {
                let (raw, vec_bytes) = row?;
                let Some(doc_vec) = decode_embedding(&vec_bytes) else {
                    continue;
                };
                let sim = cosine_similarity(&query_vec, &doc_vec);
                if sim < SEMANTIC_MIN_SIMILARITY {
                    continue;
                }
                let capsule: MemoryCapsule = serde_json::from_str(&raw)?;
                if !is_cold_eligible(&capsule, include_archive, temporal, false) {
                    continue;
                }
                let same_repo = capsule.repo_id == *active_repo;
                if !same_repo
                    && TaintFirewall::check_cross_workspace(
                        capsule.trust_tier,
                        &capsule.repo_id,
                        active_repo,
                    )
                    .is_err()
                {
                    continue;
                }
                if let Some(mut hit) = self.score_cold_candidate(
                    workspace,
                    active_repo,
                    capsule,
                    f64::from(sim),
                    temporal,
                ) {
                    let same_branch = hit.capsule.branch == *active_branch
                        || matches!(hit.capsule.branch.as_str(), "main" | "master");
                    if same_repo && same_branch {
                        hit.score *= 1.30;
                    }
                    semantic_hits.push(hit);
                }
            }
        }
        semantic_hits.sort_by(|a, b| b.score.total_cmp(&a.score));

        Ok(rrf_fuse(&[lexical_hits, semantic_hits], limit))
    }

    #[expect(clippy::too_many_arguments)]
    fn fts_search_across_repos(
        &self,
        workspace: &Path,
        active_repo: &RepoId,
        active_branch: &BranchName,
        fts_query: &str,
        fetch_cap: i64,
        cold_only: bool,
        include_archive: bool,
        temporal: &TemporalWindow,
        now: DateTime<Utc>,
    ) -> Result<Vec<RecallHit>> {
        let sql = if cold_only {
            "SELECT c.payload_json, bm25(capsules_fts) AS rank
             FROM capsules_fts
             JOIN capsules c ON c.rowid = capsules_fts.rowid
             WHERE capsules_fts MATCH ?1
               AND (c.superseded_by IS NOT NULL OR c.archived_reason IS NOT NULL)
             ORDER BY rank ASC
             LIMIT ?2"
        } else {
            "SELECT c.payload_json, bm25(capsules_fts) AS rank
             FROM capsules_fts
             JOIN capsules c ON c.rowid = capsules_fts.rowid
             WHERE capsules_fts MATCH ?1
               AND c.superseded_by IS NULL
               AND c.archived_reason IS NULL
             ORDER BY rank ASC
             LIMIT ?2"
        };
        let mut stmt = self.conn.prepare(sql)?;
        let rows = stmt.query_map(params![fts_query, fetch_cap], |row| {
            Ok((row.get::<_, String>(0)?, row.get::<_, f64>(1)?))
        })?;
        let mut hits = Vec::new();
        for row in rows {
            let (raw, bm25_rank) = row?;
            let capsule: MemoryCapsule = serde_json::from_str(&raw)?;
            let relevance = (-bm25_rank).max(0.0);
            let base_score = relevance / (1.0 + relevance);
            if cold_only {
                if !is_cold_eligible(&capsule, include_archive, temporal, false) {
                    continue;
                }
                let same_repo = capsule.repo_id == *active_repo;
                if !same_repo
                    && TaintFirewall::check_cross_workspace(
                        capsule.trust_tier,
                        &capsule.repo_id,
                        active_repo,
                    )
                    .is_err()
                {
                    continue;
                }
                if let Some(mut hit) =
                    self.score_cold_candidate(workspace, active_repo, capsule, base_score, temporal)
                {
                    let same_branch = hit.capsule.branch == *active_branch
                        || matches!(hit.capsule.branch.as_str(), "main" | "master");
                    if same_repo && same_branch {
                        hit.score *= 1.30;
                    }
                    hits.push(hit);
                }
            } else if let Some(mut hit) = self.score_cross_repo_candidate(
                workspace,
                active_repo,
                active_branch,
                capsule,
                base_score,
                now,
            )? {
                hit.score *= temporal_boost(hit.capsule.created_at, temporal);
                hits.push(hit);
            }
        }
        Ok(hits)
    }

    fn score_cross_repo_candidate(
        &self,
        workspace: &Path,
        active_repo: &RepoId,
        active_branch: &BranchName,
        capsule: MemoryCapsule,
        base_score: f64,
        now: DateTime<Utc>,
    ) -> Result<Option<RecallHit>> {
        let same_repo = capsule.repo_id == *active_repo;
        let drift = if same_repo {
            let d = verify_anchors(workspace, &capsule.anchors);
            if d == DriftStatus::OrphanedRed {
                return Ok(None);
            }
            d
        } else {
            if TaintFirewall::check_cross_workspace(
                capsule.trust_tier,
                &capsule.repo_id,
                active_repo,
            )
            .is_err()
            {
                return Ok(None);
            }
            DriftStatus::Unanchored
        };

        let (last_verified, _) = self.freshness(&capsule.id)?;
        let age_days = (now - last_verified).num_days().max(0) as f64;
        let half_life = (capsule.trust_tier.idle_ttl_days() as f64 / 2.0).max(3.5);
        let decay_factor = (-age_days / half_life).exp().clamp(0.15, 1.0);

        let trust_boost = match capsule.trust_tier {
            TrustTier::T0HumanAuthoritative => 1.35,
            TrustTier::T1VerifiedExecution => 1.20,
            TrustTier::T2AgentObservation => 1.0,
            TrustTier::T3UntrustedExternal => 0.45,
        };
        let drift_factor = match drift {
            DriftStatus::ValidGreen => 1.20,
            DriftStatus::Unanchored => 1.0,
            DriftStatus::DriftedAmber => 0.65,
            DriftStatus::OrphanedRed => 0.20,
        };
        let same_branch = capsule.branch == *active_branch
            || matches!(capsule.branch.as_str(), "main" | "master");
        let locality_boost = if same_repo && same_branch { 1.30 } else { 1.0 };

        Ok(Some(RecallHit {
            capsule,
            drift,
            score: base_score * trust_boost * drift_factor * decay_factor * locality_boost,
        }))
    }

    /// Returns non-sensitive aggregate integer counts for zero-plaintext cloud telemetry.
    ///
    /// Never reads or exposes capsule titles, bodies, tags, or repository paths.
    ///
    /// # Errors
    ///
    /// Returns [`VigillError`] on SQLite query failure.
    pub fn aggregate_telemetry_counts(&self) -> Result<LedgerTelemetryCounts> {
        let mut counts = LedgerTelemetryCounts::default();

        let (active, cold, dead_ends, auto_inv, ast_orphaned, recalls): (
            i64,
            i64,
            i64,
            i64,
            i64,
            i64,
        ) = self.conn.query_row(
            "SELECT
                COALESCE(SUM(CASE WHEN superseded_by IS NULL AND archived_reason IS NULL THEN 1 ELSE 0 END), 0),
                COALESCE(SUM(CASE WHEN superseded_by IS NOT NULL OR archived_reason IS NOT NULL THEN 1 ELSE 0 END), 0),
                COALESCE(SUM(CASE WHEN superseded_by IS NULL AND archived_reason IS NULL AND kind = 'dead_end' THEN 1 ELSE 0 END), 0),
                COALESCE(SUM(CASE WHEN superseded_by IS NULL AND archived_reason IS NULL AND (plane = 'constitution' OR is_auto_invariant = 1) THEN 1 ELSE 0 END), 0),
                COALESCE(SUM(CASE WHEN archived_reason = 'orphaned_ast' THEN 1 ELSE 0 END), 0),
                COALESCE(SUM(recall_count), 0)
             FROM capsules",
            [],
            |r| {
                Ok((
                    r.get(0)?,
                    r.get(1)?,
                    r.get(2)?,
                    r.get(3)?,
                    r.get(4)?,
                    r.get(5)?,
                ))
            },
        )?;

        counts.active_capsules = u64::try_from(active.max(0)).unwrap_or(0);
        counts.cold_capsules = u64::try_from(cold.max(0)).unwrap_or(0);
        counts.dead_ends_count = u64::try_from(dead_ends.max(0)).unwrap_or(0);
        counts.auto_invariants = u64::try_from(auto_inv.max(0)).unwrap_or(0);
        counts.ast_orphaned = u64::try_from(ast_orphaned.max(0)).unwrap_or(0);
        counts.recalls_total = u64::try_from(recalls.max(0)).unwrap_or(0);

        // Count active capsules carrying at least one AST anchor.
        let mut stmt = self.conn.prepare(
            "SELECT payload_json FROM capsules WHERE superseded_by IS NULL AND archived_reason IS NULL",
        )?;
        let rows = stmt.query_map([], |r| r.get::<_, String>(0))?;
        for row in rows.flatten() {
            if let Ok(cap) = serde_json::from_str::<MemoryCapsule>(&row)
                && !cap.anchors.is_empty()
            {
                counts.anchored_active += 1;
            }
        }

        // Count total DLP redaction spans recorded in audit.jsonl.
        if let Ok(content) = fs::read_to_string(&self.audit_path) {
            for line in content.lines() {
                if !line.contains("dlp_redaction") {
                    continue;
                }
                if let Ok(val) = serde_json::from_str::<serde_json::Value>(line)
                    && val.get("action").and_then(serde_json::Value::as_str)
                        == Some("dlp_redaction")
                {
                    let detail = val
                        .get("detail")
                        .and_then(serde_json::Value::as_str)
                        .unwrap_or("");
                    let parsed_n = detail
                        .split_whitespace()
                        .find_map(|tok| tok.strip_prefix("redactions="))
                        .and_then(|s| s.parse::<u64>().ok())
                        .unwrap_or(1);
                    counts.secrets_scrubbed += parsed_n;
                }
            }
        }

        Ok(counts)
    }

    /// Returns the last ingested byte offset for a transcript file path (incremental zero-duplicate tap).
    ///
    /// # Errors
    ///
    /// Returns [`VigillError`] on SQLite query failure.
    pub fn tap_cursor(&self, path: &Path) -> Result<u64> {
        let key = path.to_string_lossy();
        let mut stmt = self
            .conn
            .prepare("SELECT byte_offset FROM tap_cursors WHERE file_path = ?1")?;
        let mut rows = stmt.query(params![key.as_ref()])?;
        if let Some(row) = rows.next()? {
            let offset: i64 = row.get(0)?;
            return Ok(u64::try_from(offset.max(0)).unwrap_or(0));
        }
        Ok(0)
    }

    /// Updates the ingested byte offset for a transcript file path.
    ///
    /// # Errors
    ///
    /// Returns [`VigillError`] on SQLite write failure.
    pub fn set_tap_cursor(&self, path: &Path, byte_offset: u64) -> Result<()> {
        let key = path.to_string_lossy();
        let off = i64::try_from(byte_offset).unwrap_or(i64::MAX);
        self.conn.execute(
            "INSERT OR REPLACE INTO tap_cursors (file_path, byte_offset, updated_at) VALUES (?1, ?2, ?3)",
            params![key.as_ref(), off, Utc::now().to_rfc3339()],
        )?;
        Ok(())
    }

    /// Reads a key-value metadata string from the disposable SQLite `kv_meta` table.
    ///
    /// # Errors
    ///
    /// Returns [`VigillError`] on SQLite query failure.
    pub fn kv_get(&self, key: &str) -> Result<Option<String>> {
        let mut stmt = self
            .conn
            .prepare("SELECT value FROM kv_meta WHERE key = ?1")?;
        let mut rows = stmt.query(params![key])?;
        if let Some(row) = rows.next()? {
            return Ok(Some(row.get(0)?));
        }
        Ok(None)
    }

    /// Writes a key-value metadata string into the disposable SQLite `kv_meta` table.
    ///
    /// # Errors
    ///
    /// Returns [`VigillError`] on SQLite write failure.
    pub fn kv_set(&self, key: &str, value: &str) -> Result<()> {
        self.conn.execute(
            "INSERT OR REPLACE INTO kv_meta (key, value, updated_at) VALUES (?1, ?2, ?3)",
            params![key, value, Utc::now().to_rfc3339()],
        )?;
        Ok(())
    }

    /// Resolves a full `blake3:...` ID, `blake3:<prefix>`, or bare hex prefix across Hot, Warm, and Cold capsules.
    ///
    /// # Errors
    ///
    /// Returns [`VigillError::Validation`] if no capsule matches or if the prefix is ambiguous.
    pub fn resolve_capsule_id(&self, id_or_prefix: &str) -> Result<CapsuleId> {
        let trimmed = id_or_prefix.trim().to_ascii_lowercase();
        if trimmed.is_empty() {
            return Err(VigillError::Validation {
                field: "id",
                reason: "capsule id or prefix cannot be empty".to_owned(),
            });
        }
        let target = if trimmed.starts_with("blake3:") {
            trimmed
        } else {
            format!("blake3:{trimmed}")
        };
        if let Ok(exact) = CapsuleId::new(&target)
            && self.get(&exact)?.is_some()
        {
            return Ok(exact);
        }
        let pattern = format!("{target}%");
        let mut stmt = self
            .conn
            .prepare("SELECT id FROM capsules WHERE id LIKE ?1 LIMIT 5")?;
        let matches: Vec<String> = stmt
            .query_map(params![pattern], |row| row.get(0))?
            .collect::<std::result::Result<Vec<_>, _>>()?;
        match matches.len() {
            0 => Err(VigillError::Validation {
                field: "id",
                reason: format!("no capsule matching `{id_or_prefix}`"),
            }),
            1 => CapsuleId::new(&matches[0]),
            _ => Err(VigillError::Validation {
                field: "id",
                reason: format!(
                    "ambiguous prefix `{id_or_prefix}` matches multiple capsules; supply more characters"
                ),
            }),
        }
    }

    /// Converts a [`RecallHit`] into a token-clean Level 1 [`CompactRecallHit`] without raw crypto hex.
    #[must_use]
    pub fn to_compact_recall_hit(hit: &RecallHit, now: DateTime<Utc>) -> CompactRecallHit {
        let c = &hit.capsule;
        let raw_excerpt = if !c.body.trim().is_empty() && c.body.trim() != "Workstream checkpoint" {
            c.body.trim().replace('\n', " ")
        } else if let Some(ref ws) = c.workstream {
            format!(
                "Objective: {} ({} step(s), {} dead-end(s))",
                ws.objective,
                ws.plan_dag.len(),
                ws.dead_ends.len()
            )
        } else {
            c.title.clone()
        };
        CompactRecallHit {
            id: c.id.short().to_owned(),
            date: c.created_at.format("%Y-%m-%d").to_string(),
            temperature: c.temperature(now),
            kind: c.kind,
            trust_tier: c.trust_tier,
            drift: hit.drift,
            repo_id: c.repo_id.as_str().to_owned(),
            branch: c.branch.as_str().to_owned(),
            title: c.title.clone(),
            excerpt: truncate_utf8(&raw_excerpt, 240),
            tags: c.tags.clone(),
            has_history: !c.parent_ids.is_empty() || c.superseded_by.is_some(),
            archived_reason: c.archived_reason.clone(),
            superseded_by: c.superseded_by.as_ref().map(|id| id.short().to_owned()),
            score: hit.score,
        }
    }

    /// Level 2 verbatim capsule inspection returning full content and causal lineage without raw crypto hex.
    ///
    /// # Errors
    ///
    /// Returns [`VigillError`] if the capsule cannot be found or SQLite decoding fails.
    pub fn inspect_capsule(
        &self,
        workspace: &Path,
        active_repo: &RepoId,
        id_or_prefix: &str,
    ) -> Result<CapsuleLineage> {
        const MAX_NODES: usize = 8;

        let now = Utc::now();
        let resolved_id = self.resolve_capsule_id(id_or_prefix)?;
        let capsule = self
            .get(&resolved_id)?
            .ok_or_else(|| VigillError::Validation {
                field: "id",
                reason: format!("capsule `{id_or_prefix}` not found"),
            })?;
        let drift = if capsule.repo_id == *active_repo {
            verify_anchors(workspace, &capsule.anchors)
        } else {
            DriftStatus::Unanchored
        };

        // Predecessors: walk parent_ids + capsules whose superseded_by points to current node.
        let mut predecessors = Vec::new();
        let mut seen_pred: HashSet<String> = HashSet::new();
        seen_pred.insert(capsule.id.as_str().to_owned());
        let mut pred_queue: VecDeque<(CapsuleId, &'static str)> = VecDeque::new();
        for pid in &capsule.parent_ids {
            pred_queue.push_back((pid.clone(), "parent"));
        }
        {
            let mut stmt = self
                .conn
                .prepare("SELECT id FROM capsules WHERE superseded_by = ?1")?;
            let rows = stmt.query_map(params![capsule.id.as_str()], |r| r.get::<_, String>(0))?;
            for r in rows {
                if let Ok(cid) = CapsuleId::new(r?) {
                    pred_queue.push_back((cid, "superseded_by_this"));
                }
            }
        }
        while let Some((cur_id, rel)) = pred_queue.pop_front() {
            if predecessors.len() >= MAX_NODES || !seen_pred.insert(cur_id.as_str().to_owned()) {
                continue;
            }
            if let Some(node) = self.get(&cur_id)? {
                predecessors.push(LineageNode {
                    id: node.id.short().to_owned(),
                    date: node.created_at.format("%Y-%m-%d").to_string(),
                    kind: node.kind,
                    temperature: node.temperature(now),
                    title: node.title.clone(),
                    relation: rel.to_owned(),
                });
                for pid in &node.parent_ids {
                    if !seen_pred.contains(pid.as_str()) {
                        pred_queue.push_back((pid.clone(), "parent"));
                    }
                }
                let mut stmt = self
                    .conn
                    .prepare("SELECT id FROM capsules WHERE superseded_by = ?1")?;
                let rows = stmt.query_map(params![node.id.as_str()], |r| r.get::<_, String>(0))?;
                for r in rows {
                    if let Ok(cid) = CapsuleId::new(r?)
                        && !seen_pred.contains(cid.as_str())
                    {
                        pred_queue.push_back((cid, "superseded_by_this"));
                    }
                }
            }
        }

        // Successors: walk superseded_by + capsules listing current id inside parent_ids.
        let mut successors = Vec::new();
        let mut seen_succ: HashSet<String> = HashSet::new();
        seen_succ.insert(capsule.id.as_str().to_owned());
        let mut succ_queue: VecDeque<(CapsuleId, &'static str)> = VecDeque::new();
        if let Some(ref sid) = capsule.superseded_by {
            succ_queue.push_back((sid.clone(), "superseded_by"));
        }
        let mut all_children: HashMap<String, Vec<CapsuleId>> = HashMap::new();
        {
            let like_pat = format!("%{}%", capsule.id.as_str());
            let mut stmt = self
                .conn
                .prepare("SELECT payload_json FROM capsules WHERE payload_json LIKE ?1")?;
            let rows = stmt.query_map(params![like_pat], |r| r.get::<_, String>(0))?;
            for r in rows {
                let cap: MemoryCapsule = serde_json::from_str(&r?)?;
                for pid in &cap.parent_ids {
                    all_children
                        .entry(pid.as_str().to_owned())
                        .or_default()
                        .push(cap.id.clone());
                }
            }
        }
        if let Some(children) = all_children.get(capsule.id.as_str()) {
            for cid in children {
                succ_queue.push_back((cid.clone(), "derived_child"));
            }
        }
        while let Some((cur_id, rel)) = succ_queue.pop_front() {
            if successors.len() >= MAX_NODES || !seen_succ.insert(cur_id.as_str().to_owned()) {
                continue;
            }
            if let Some(node) = self.get(&cur_id)? {
                successors.push(LineageNode {
                    id: node.id.short().to_owned(),
                    date: node.created_at.format("%Y-%m-%d").to_string(),
                    kind: node.kind,
                    temperature: node.temperature(now),
                    title: node.title.clone(),
                    relation: rel.to_owned(),
                });
                if let Some(ref sid) = node.superseded_by
                    && !seen_succ.contains(sid.as_str())
                {
                    succ_queue.push_back((sid.clone(), "superseded_by"));
                }
                if let Some(children) = all_children.get(node.id.as_str()) {
                    for cid in children {
                        if !seen_succ.contains(cid.as_str()) {
                            succ_queue.push_back((cid.clone(), "derived_child"));
                        }
                    }
                }
            }
        }

        let compact = CompactFullCapsule {
            temperature: capsule.temperature(now),
            id: capsule.id,
            parent_ids: capsule.parent_ids,
            plane: capsule.plane,
            kind: capsule.kind,
            trust_tier: capsule.trust_tier,
            repo_id: capsule.repo_id,
            branch: capsule.branch,
            title: capsule.title,
            body: capsule.body,
            tags: capsule.tags,
            anchors: capsule.anchors,
            origin: capsule.origin,
            workstream: capsule.workstream,
            created_at: capsule.created_at,
            superseded_by: capsule.superseded_by,
            archived_reason: capsule.archived_reason,
        };

        Ok(CapsuleLineage {
            capsule: compact,
            drift,
            predecessors,
            successors,
        })
    }

    /// Builds a compact Level 0 [`SessionBrief`] covering the latest workstream, recent milestones,
    /// cross-time topic map (Hot + Warm + Cold), and summaries of other local workspaces.
    ///
    /// # Errors
    ///
    /// Returns [`VigillError`] on SQLite or JSON decode failure.
    pub fn build_session_brief(
        &self,
        _workspace: &Path,
        repo_id: &RepoId,
        branch: &BranchName,
    ) -> Result<SessionBrief> {
        let now = Utc::now();
        let latest_workstream = self.latest_workstream(repo_id, branch)?.and_then(|cap| {
            let ws = cap.workstream?;
            let mut done_steps = Vec::new();
            let mut pending_steps = Vec::new();
            for step in &ws.plan_dag {
                let line = format!("{}: {}", step.id, truncate_utf8(&step.summary, 100));
                if step.status == PlanStepStatus::Done {
                    if done_steps.len() < 8 {
                        done_steps.push(line);
                    }
                } else if pending_steps.len() < 8 {
                    pending_steps.push(format!("({:?}) {line}", step.status));
                }
            }
            let dead_ends = ws
                .dead_ends
                .iter()
                .take(5)
                .map(|d| {
                    format!(
                        "{} — {}",
                        truncate_utf8(&d.attempt, 60),
                        truncate_utf8(&d.failure_evidence, 80)
                    )
                })
                .collect();
            let dirty_edits = ws
                .uncommitted_edits_intent
                .iter()
                .take(5)
                .map(|e| format!("{}: {}", e.path, truncate_utf8(&e.intent, 80)))
                .collect();
            let open_questions = ws
                .open_questions
                .iter()
                .take(4)
                .map(|q| truncate_utf8(q, 100))
                .collect();
            Some(BriefWorkstream {
                id: cap.id.short().to_owned(),
                updated_at: cap.created_at.format("%Y-%m-%d %H:%M").to_string(),
                objective: truncate_utf8(&ws.objective, 160),
                done_steps,
                pending_steps,
                dead_ends,
                dirty_edits,
                open_questions,
            })
        });

        let mut stmt = self
            .conn
            .prepare("SELECT payload_json FROM capsules ORDER BY created_at DESC")?;
        let rows = stmt.query_map([], |r| r.get::<_, String>(0))?;

        let mut recent_milestones = Vec::new();
        let mut active_capsules = 0usize;
        let mut cold_capsules = 0usize;
        let mut oldest_date: Option<DateTime<Utc>> = None;
        let mut distinct_repos: HashSet<String> = HashSet::new();

        struct TopicAcc {
            count: usize,
            active: usize,
            cold: usize,
            earliest: DateTime<Utc>,
            latest: DateTime<Utc>,
        }
        let mut topics: HashMap<String, TopicAcc> = HashMap::new();

        struct RepoAcc {
            branch: String,
            active: usize,
            cold: usize,
            latest: DateTime<Utc>,
            latest_objective: Option<String>,
        }
        let mut other_repos: HashMap<String, RepoAcc> = HashMap::new();

        for r in rows {
            let cap: MemoryCapsule = serde_json::from_str(&r?)?;
            distinct_repos.insert(cap.repo_id.as_str().to_owned());
            if oldest_date.is_none_or(|d| cap.created_at < d) {
                oldest_date = Some(cap.created_at);
            }

            let is_cold = cap.superseded_by.is_some() || cap.archived_reason.is_some();
            let excluded_reason = matches!(
                cap.archived_reason.as_deref(),
                Some("pruned" | "abandoned_deleted_branch")
            );

            if &cap.repo_id == repo_id {
                if is_cold {
                    cold_capsules += 1;
                } else {
                    active_capsules += 1;
                    if cap.plane != Plane::Workstream
                        && (cap.branch == *branch
                            || matches!(cap.branch.as_str(), "main" | "master"))
                        && recent_milestones.len() < 5
                    {
                        recent_milestones.push(BriefItem {
                            id: cap.id.short().to_owned(),
                            date: cap.created_at.format("%Y-%m-%d").to_string(),
                            kind: cap.kind,
                            title: truncate_utf8(&cap.title, 100),
                        });
                    }
                }

                if !excluded_reason
                    && !(is_cold && cap.trust_tier == TrustTier::T3UntrustedExternal)
                {
                    let topic = extract_primary_topic(&cap);
                    let entry = topics.entry(topic).or_insert(TopicAcc {
                        count: 0,
                        active: 0,
                        cold: 0,
                        earliest: cap.created_at,
                        latest: cap.created_at,
                    });
                    entry.count += 1;
                    if is_cold {
                        entry.cold += 1;
                    } else {
                        entry.active += 1;
                    }
                    if cap.created_at < entry.earliest {
                        entry.earliest = cap.created_at;
                    }
                    if cap.created_at > entry.latest {
                        entry.latest = cap.created_at;
                    }
                }
            } else if cap.trust_tier != TrustTier::T3UntrustedExternal && !excluded_reason {
                let entry = other_repos
                    .entry(cap.repo_id.as_str().to_owned())
                    .or_insert(RepoAcc {
                        branch: cap.branch.as_str().to_owned(),
                        active: 0,
                        cold: 0,
                        latest: cap.created_at,
                        latest_objective: None,
                    });
                if is_cold {
                    entry.cold += 1;
                } else {
                    entry.active += 1;
                }
                if cap.created_at >= entry.latest {
                    entry.latest = cap.created_at;
                    entry.branch = cap.branch.as_str().to_owned();
                }
                if entry.latest_objective.is_none()
                    && !is_cold
                    && let Some(ref ws) = cap.workstream
                {
                    entry.latest_objective = Some(truncate_utf8(&ws.objective, 100));
                }
            }
        }

        let mut topic_map: Vec<BriefTopicSummary> = topics
            .into_iter()
            .map(|(topic, acc)| BriefTopicSummary {
                topic,
                count: acc.count,
                active_count: acc.active,
                cold_count: acc.cold,
                earliest: acc.earliest.format("%Y-%m-%d").to_string(),
                latest: acc.latest.format("%Y-%m-%d").to_string(),
            })
            .collect();
        topic_map.sort_by(|a, b| b.count.cmp(&a.count).then_with(|| b.latest.cmp(&a.latest)));
        topic_map.truncate(10);

        let mut other_workspaces: Vec<BriefRepoSummary> = other_repos
            .into_iter()
            .map(|(repo, acc)| BriefRepoSummary {
                repo_id: repo,
                branch: acc.branch,
                active_count: acc.active,
                cold_count: acc.cold,
                latest_activity: acc.latest.format("%Y-%m-%d").to_string(),
                latest_objective: acc.latest_objective,
            })
            .collect();
        other_workspaces.sort_by(|a, b| b.latest_activity.cmp(&a.latest_activity));
        other_workspaces.truncate(6);

        Ok(SessionBrief {
            repo_id: repo_id.as_str().to_owned(),
            branch: branch.as_str().to_owned(),
            generated_at: now.format("%Y-%m-%d %H:%M UTC").to_string(),
            latest_workstream,
            recent_milestones,
            topic_map,
            other_workspaces,
            totals: BriefTotals {
                active_capsules,
                cold_capsules,
                total_repositories: distinct_repos.len(),
                oldest_memory_date: oldest_date.map(|d| d.format("%Y-%m-%d").to_string()),
            },
            cloud_sync_status: None,
        })
    }

    /// Returns a chronological timeline of active and superseded workstreams, decisions, dead-ends,
    /// and progress/episode facts across an optional repository scope and day window.
    ///
    /// # Errors
    ///
    /// Returns [`VigillError`] on SQLite or JSON decode failure.
    pub fn timeline(
        &self,
        repo_id: Option<&RepoId>,
        days: Option<i64>,
        limit: usize,
    ) -> Result<Vec<TimelineEntry>> {
        let now = Utc::now();
        let cutoff = days.map(|d| now - Duration::days(d.max(0)));
        let mut stmt = self
            .conn
            .prepare("SELECT payload_json FROM capsules ORDER BY created_at DESC")?;
        let rows = stmt.query_map([], |r| r.get::<_, String>(0))?;

        let mut entries = Vec::new();
        for r in rows {
            if entries.len() >= limit {
                break;
            }
            let cap: MemoryCapsule = serde_json::from_str(&r?)?;
            if let Some(target_repo) = repo_id {
                if &cap.repo_id != target_repo {
                    continue;
                }
            } else if cap.trust_tier == TrustTier::T3UntrustedExternal {
                continue;
            }
            if let Some(min_ts) = cutoff
                && cap.created_at < min_ts
            {
                continue;
            }
            if matches!(
                cap.archived_reason.as_deref(),
                Some("pruned" | "abandoned_deleted_branch")
            ) {
                continue;
            }
            let include = matches!(
                cap.kind,
                MemoryKind::Workstream | MemoryKind::Decision | MemoryKind::DeadEnd
            ) || cap
                .tags
                .iter()
                .any(|t| matches!(t.as_str(), "progress" | "episode"));
            if !include {
                continue;
            }
            let summary = if let Some(ref ws) = cap.workstream {
                let done = ws
                    .plan_dag
                    .iter()
                    .filter(|s| s.status == PlanStepStatus::Done)
                    .count();
                truncate_utf8(
                    &format!(
                        "{} ({done}/{} done, {} dead-end(s))",
                        ws.objective,
                        ws.plan_dag.len(),
                        ws.dead_ends.len()
                    ),
                    180,
                )
            } else {
                truncate_utf8(&cap.body.replace('\n', " "), 180)
            };
            entries.push(TimelineEntry {
                id: cap.id.short().to_owned(),
                timestamp: cap.created_at.format("%Y-%m-%d %H:%M").to_string(),
                repo_id: cap.repo_id.as_str().to_owned(),
                branch: cap.branch.as_str().to_owned(),
                kind: cap.kind,
                temperature: cap.temperature(now),
                title: cap.title,
                summary,
                archived_reason: cap.archived_reason,
                superseded_by: cap.superseded_by.map(|id| id.short().to_owned()),
            });
        }
        Ok(entries)
    }

    /// Loads in-repo Plane 1 Constitution Markdown files from `<workspace>/.vigill/constitution/`.
    ///
    /// # Errors
    ///
    /// Returns [`VigillError::Io`] if reading the constitution directory fails.
    pub fn load_constitution(workspace: &Path) -> Result<Vec<(String, String)>> {
        let dir = workspace.join(".vigill").join("constitution");
        if !dir.exists() {
            return Ok(Vec::new());
        }
        let mut entries: Vec<PathBuf> = fs::read_dir(&dir)?
            .filter_map(|e| e.ok().map(|entry| entry.path()))
            .filter(|p| p.extension().and_then(|e| e.to_str()) == Some("md"))
            .collect();
        entries.sort();

        let mut docs = Vec::with_capacity(entries.len());
        for path in entries {
            let name = path
                .file_name()
                .and_then(|n| n.to_str())
                .unwrap_or("invariants.md")
                .to_owned();
            let content = fs::read_to_string(&path)?;
            docs.push((name, content));
        }
        Ok(docs)
    }
}

/// Fuses ranked recall lists from multiple backends via score-independent Reciprocal Rank Fusion (`k = 60`).
#[must_use]
pub fn rrf_fuse(lists: &[Vec<RecallHit>], limit: usize) -> Vec<RecallHit> {
    const K: f64 = 60.0;
    let mut scores: HashMap<String, f64> = HashMap::new();
    let mut best_hit: HashMap<String, RecallHit> = HashMap::new();

    for list in lists {
        for (rank, hit) in list.iter().enumerate() {
            let key = hit.capsule.id.as_str().to_owned();
            let contribution = 1.0 / (K + (rank as f64) + 1.0);
            *scores.entry(key.clone()).or_insert(0.0) += contribution;
            best_hit.entry(key).or_insert_with(|| hit.clone());
        }
    }

    let mut fused: Vec<RecallHit> = scores
        .into_iter()
        .filter_map(|(id, score)| {
            let mut hit = best_hit.remove(&id)?;
            hit.score = score;
            Some(hit)
        })
        .collect();
    fused.sort_by(|a, b| b.score.total_cmp(&a.score));
    fused.truncate(limit);
    fused
}

fn is_visible_in_scope(
    capsule: &MemoryCapsule,
    target_repo: &RepoId,
    active_branch: &BranchName,
    include_cross_repo: bool,
) -> bool {
    if &capsule.repo_id != target_repo {
        if !include_cross_repo {
            return false;
        }
        if TaintFirewall::check_cross_workspace(capsule.trust_tier, &capsule.repo_id, target_repo)
            .is_err()
        {
            return false;
        }
        return matches!(capsule.kind, MemoryKind::Preference | MemoryKind::Procedure);
    }

    let c_branch = capsule.branch.as_str();
    c_branch == active_branch.as_str() || c_branch == "main" || c_branch == "master"
}

fn scrub_workstream(mut ws: WorkstreamState, policy: &DlpPolicy) -> WorkstreamState {
    ws.objective = SecretScrubber::scrub_with_policy(&ws.objective, policy).sanitized;
    for step in &mut ws.plan_dag {
        step.summary = SecretScrubber::scrub_with_policy(&step.summary, policy).sanitized;
    }
    for de in &mut ws.dead_ends {
        de.attempt = SecretScrubber::scrub_with_policy(&de.attempt, policy).sanitized;
        de.failure_evidence =
            SecretScrubber::scrub_with_policy(&de.failure_evidence, policy).sanitized;
    }
    for edit in &mut ws.uncommitted_edits_intent {
        edit.path = SecretScrubber::scrub_with_policy(&edit.path, policy).sanitized;
        edit.intent = SecretScrubber::scrub_with_policy(&edit.intent, policy).sanitized;
    }
    for q in &mut ws.open_questions {
        *q = SecretScrubber::scrub_with_policy(q, policy).sanitized;
    }
    ws
}

fn init_schema(conn: &Connection) -> Result<()> {
    conn.busy_timeout(std::time::Duration::from_secs(5))?;
    conn.execute_batch(
        "
        PRAGMA journal_mode = WAL;
        PRAGMA synchronous = NORMAL;
        CREATE TABLE IF NOT EXISTS capsules (
            rowid INTEGER PRIMARY KEY AUTOINCREMENT,
            id TEXT UNIQUE NOT NULL,
            plane TEXT NOT NULL,
            kind TEXT NOT NULL,
            trust_tier TEXT NOT NULL,
            repo_id TEXT NOT NULL,
            branch TEXT NOT NULL,
            superseded_by TEXT,
            archived_reason TEXT,
            created_at TEXT NOT NULL,
            last_verified_at TEXT NOT NULL,
            recall_count INTEGER NOT NULL DEFAULT 0,
            is_auto_invariant INTEGER NOT NULL DEFAULT 0,
            title TEXT NOT NULL,
            body TEXT NOT NULL,
            tags TEXT NOT NULL,
            payload_json TEXT NOT NULL
        );
        CREATE VIRTUAL TABLE IF NOT EXISTS capsules_fts USING fts5(
            title,
            body,
            tags,
            content='capsules',
            content_rowid='rowid'
        );
        CREATE TABLE IF NOT EXISTS capsule_vectors (
            id TEXT PRIMARY KEY NOT NULL,
            dims INTEGER NOT NULL,
            vec BLOB NOT NULL
        );
        CREATE TABLE IF NOT EXISTS tap_cursors (
            file_path TEXT PRIMARY KEY NOT NULL,
            byte_offset INTEGER NOT NULL,
            updated_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS kv_meta (
            key TEXT PRIMARY KEY NOT NULL,
            value TEXT NOT NULL,
            updated_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_capsules_repo_branch
            ON capsules(repo_id, branch, superseded_by, archived_reason);
        ",
    )?;
    // Upgrade existing SQLite indexes cleanly without wiping data.
    let has_auto_col: bool = conn
        .prepare("PRAGMA table_info(capsules)")?
        .query_map([], |r| r.get::<_, String>(1))?
        .filter_map(std::result::Result::ok)
        .any(|name| name == "is_auto_invariant");
    if !has_auto_col {
        conn.execute(
            "ALTER TABLE capsules ADD COLUMN is_auto_invariant INTEGER NOT NULL DEFAULT 0",
            [],
        )?;
    }
    Ok(())
}

fn index_capsule(conn: &Connection, capsule: &MemoryCapsule) -> Result<()> {
    let payload_json = serde_json::to_string(capsule)?;
    let plane_str = serde_json::to_string(&capsule.plane)?
        .trim_matches('"')
        .to_owned();
    let kind_str = serde_json::to_string(&capsule.kind)?
        .trim_matches('"')
        .to_owned();
    let tier_str = serde_json::to_string(&capsule.trust_tier)?
        .trim_matches('"')
        .to_owned();
    let mut body_parts = Vec::new();
    if !capsule.body.is_empty() {
        body_parts.push(capsule.body.clone());
    }
    if let Some(ref ws) = capsule.workstream {
        if !ws.objective.is_empty() {
            body_parts.push(ws.objective.clone());
        }
        for step in &ws.plan_dag {
            body_parts.push(format!("({:?}) {}", step.status, step.summary));
        }
        for de in &ws.dead_ends {
            body_parts.push(format!("{} {}", de.attempt, de.failure_evidence));
        }
        for q in &ws.open_questions {
            body_parts.push(q.clone());
        }
    }
    let searchable_body = body_parts.join("\n");

    let mut tag_parts = capsule.tags.clone();
    tag_parts.push(capsule.repo_id.as_str().to_owned());
    tag_parts.push(capsule.branch.as_str().to_owned());
    let searchable_tags = tag_parts.join(" ");
    let ts = capsule.created_at.to_rfc3339();

    if let Ok((old_rowid, old_title, old_body, old_tags)) = conn.query_row(
        "SELECT rowid, title, body, tags FROM capsules WHERE id = ?1",
        params![capsule.id.as_str()],
        |r| {
            Ok((
                r.get::<_, i64>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, String>(2)?,
                r.get::<_, String>(3)?,
            ))
        },
    ) {
        let _ = conn.execute(
            "INSERT INTO capsules_fts(capsules_fts, rowid, title, body, tags) VALUES ('delete', ?1, ?2, ?3, ?4)",
            params![old_rowid, old_title, old_body, old_tags],
        );
    }

    conn.execute(
        "INSERT OR REPLACE INTO capsules
            (id, plane, kind, trust_tier, repo_id, branch, superseded_by, archived_reason,
             created_at, last_verified_at, recall_count, is_auto_invariant, title, body, tags, payload_json)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, 0, 0, ?11, ?12, ?13, ?14)",
        params![
            capsule.id.as_str(),
            plane_str,
            kind_str,
            tier_str,
            capsule.repo_id.as_str(),
            capsule.branch.as_str(),
            capsule.superseded_by.as_ref().map(CapsuleId::as_str),
            capsule.archived_reason.as_deref(),
            ts,
            ts,
            capsule.title,
            searchable_body,
            searchable_tags,
            payload_json
        ],
    )?;

    let rowid = conn.last_insert_rowid();
    conn.execute(
        "INSERT INTO capsules_fts(rowid, title, body, tags) VALUES (?1, ?2, ?3, ?4)",
        params![rowid, capsule.title, searchable_body, searchable_tags],
    )?;

    let vec_text = format!("{} {} {}", capsule.title, searchable_body, searchable_tags);
    let embedding = embed_text(&vec_text);
    let vec_blob = encode_embedding(&embedding);
    let dims = i64::try_from(EMBEDDING_DIMS).unwrap_or(256);
    conn.execute(
        "INSERT OR REPLACE INTO capsule_vectors (id, dims, vec) VALUES (?1, ?2, ?3)",
        params![capsule.id.as_str(), dims, vec_blob],
    )?;
    Ok(())
}

fn append_jsonl<T: Serialize>(path: &Path, value: &T) -> Result<()> {
    let mut line = serde_json::to_vec(value)?;
    line.push(b'\n');
    let mut file = OpenOptions::new().create(true).append(true).open(path)?;
    file.write_all(&line)?;
    file.flush()?;
    Ok(())
}

fn is_query_stopword(token: &str) -> bool {
    matches!(
        token,
        "a" | "an"
            | "the"
            | "and"
            | "or"
            | "but"
            | "is"
            | "are"
            | "was"
            | "were"
            | "be"
            | "been"
            | "being"
            | "do"
            | "does"
            | "did"
            | "have"
            | "has"
            | "had"
            | "will"
            | "would"
            | "could"
            | "should"
            | "can"
            | "to"
            | "of"
            | "in"
            | "on"
            | "for"
            | "with"
            | "at"
            | "by"
            | "from"
            | "about"
            | "into"
            | "this"
            | "that"
            | "these"
            | "those"
            | "it"
            | "its"
            | "i"
            | "me"
            | "my"
            | "you"
            | "your"
            | "we"
            | "our"
            | "he"
            | "him"
            | "his"
            | "she"
            | "her"
            | "they"
            | "them"
            | "their"
            | "what"
            | "when"
            | "where"
            | "who"
            | "whom"
            | "why"
            | "how"
            | "which"
    )
}

/// Parses natural-language temporal expressions and historical cues from a recall query.
///
/// Recognizes relative offsets (`"yesterday"`, `"last week"`, `"last month"`, `"3 months ago"`),
/// month names (with optional 4-digit year), and historical intent markers (`"earlier"`,
/// `"previously"`, `"used to"`, `"history"`, `"archived"`, etc.).
#[must_use]
pub fn parse_temporal_query(query: &str, now: DateTime<Utc>) -> TemporalWindow {
    let lower = query.to_ascii_lowercase();
    let tokens: Vec<&str> = lower
        .split(|c: char| !c.is_alphanumeric())
        .filter(|t| !t.is_empty())
        .collect();

    let mut historical_intent = [
        "yesterday",
        "ago",
        "earlier",
        "previous",
        "previously",
        "used to",
        "history",
        "historical",
        "original",
        "originally",
        "before",
        "archived",
        "back in",
        "last month",
        "last week",
        "last year",
        "months ago",
        "weeks ago",
        "when did",
    ]
    .iter()
    .any(|kw| lower.contains(kw));

    let mut start: Option<DateTime<Utc>> = None;
    let mut end: Option<DateTime<Utc>> = None;

    if lower.contains("yesterday") {
        historical_intent = true;
        start = Some(now - Duration::days(4));
        end = Some(now + Duration::days(1));
    } else if lower.contains("last week") {
        historical_intent = true;
        start = Some(now - Duration::days(21));
        end = Some(now);
    } else if lower.contains("last month") {
        historical_intent = true;
        start = Some(now - Duration::days(60));
        end = Some(now);
    } else if lower.contains("last year") {
        historical_intent = true;
        let prev_year = now.year() - 1;
        start = NaiveDate::from_ymd_opt(prev_year, 1, 1)
            .and_then(|d| d.and_hms_opt(0, 0, 0))
            .map(|dt| Utc.from_utc_datetime(&dt));
        end = NaiveDate::from_ymd_opt(prev_year, 12, 31)
            .and_then(|d| d.and_hms_opt(23, 59, 59))
            .map(|dt| Utc.from_utc_datetime(&dt));
    }

    // "<N> day(s)/week(s)/month(s)/year(s) ago"
    for i in 0..tokens.len().saturating_sub(2) {
        if tokens[i + 2] == "ago"
            && let Some(n) = parse_small_number(tokens[i])
        {
            let unit = tokens[i + 1];
            let (center_days, tol_days) = match unit {
                "day" | "days" => (n, 3_i64),
                "week" | "weeks" => (n * 7, 14_i64),
                "month" | "months" => (n * 30, 30_i64),
                "year" | "years" => (n * 365, 60_i64),
                _ => continue,
            };
            historical_intent = true;
            start = Some(now - Duration::days(center_days + tol_days));
            end = Some(now - Duration::days((center_days - tol_days).max(0)));
            break;
        }
    }

    // Month names with optional 4-digit year.
    if start.is_none() {
        for (i, tok) in tokens.iter().enumerate() {
            if let Some(month) = parse_month_name(tok) {
                // Guard against the modal verb "may" (e.g. "what may break").
                if *tok == "may" {
                    let prev_temporal = i > 0
                        && matches!(
                            tokens[i - 1],
                            "in" | "last"
                                | "since"
                                | "from"
                                | "before"
                                | "after"
                                | "during"
                                | "around"
                                | "early"
                                | "mid"
                                | "late"
                        );
                    let next_year = tokens
                        .get(i + 1)
                        .and_then(|t| t.parse::<i32>().ok())
                        .is_some_and(|y| (2020..=2100).contains(&y));
                    if !prev_temporal && !next_year {
                        continue;
                    }
                }
                historical_intent = true;
                let explicit_year = tokens
                    .get(i + 1)
                    .and_then(|t| t.parse::<i32>().ok())
                    .filter(|y| (2020..=2100).contains(y));
                let year = explicit_year.unwrap_or_else(|| {
                    if month > now.month() {
                        now.year() - 1
                    } else {
                        now.year()
                    }
                });
                if let Some(m_start) = NaiveDate::from_ymd_opt(year, month, 1)
                    .and_then(|d| d.and_hms_opt(0, 0, 0))
                    .map(|dt| Utc.from_utc_datetime(&dt))
                {
                    let (next_y, next_m) = if month == 12 {
                        (year + 1, 1)
                    } else {
                        (year, month + 1)
                    };
                    let m_end = NaiveDate::from_ymd_opt(next_y, next_m, 1)
                        .and_then(|d| d.and_hms_opt(0, 0, 0))
                        .map(|dt| Utc.from_utc_datetime(&dt))
                        .unwrap_or(m_start + Duration::days(31));
                    start = Some(m_start - Duration::days(7));
                    end = Some(m_end + Duration::days(7));
                    break;
                }
            }
        }
    }

    TemporalWindow {
        start,
        end,
        historical_intent,
    }
}

fn parse_small_number(tok: &str) -> Option<i64> {
    if let Ok(n) = tok.parse::<i64>()
        && (1..=120).contains(&n)
    {
        return Some(n);
    }
    match tok {
        "a" | "an" | "one" => Some(1),
        "two" | "couple" => Some(2),
        "three" | "few" => Some(3),
        "four" => Some(4),
        "five" => Some(5),
        "six" => Some(6),
        "seven" => Some(7),
        "eight" => Some(8),
        "nine" => Some(9),
        "ten" => Some(10),
        "eleven" => Some(11),
        "twelve" => Some(12),
        _ => None,
    }
}

fn parse_month_name(tok: &str) -> Option<u32> {
    match tok {
        "jan" | "january" => Some(1),
        "feb" | "february" => Some(2),
        "mar" | "march" => Some(3),
        "apr" | "april" => Some(4),
        "may" => Some(5),
        "jun" | "june" => Some(6),
        "jul" | "july" => Some(7),
        "aug" | "august" => Some(8),
        "sep" | "sept" | "september" => Some(9),
        "oct" | "october" => Some(10),
        "nov" | "november" => Some(11),
        "dec" | "december" => Some(12),
        _ => None,
    }
}

fn strip_temporal_stopwords(query: &str) -> String {
    let kept: Vec<&str> = query
        .split(|c: char| !c.is_alphanumeric() && c != '_')
        .filter(|tok| !tok.is_empty())
        .filter(|tok| {
            let l = tok.to_ascii_lowercase();
            if is_query_stopword(&l) || parse_month_name(&l).is_some() {
                return false;
            }
            if l.chars().all(|c| c.is_ascii_digit()) {
                return false;
            }
            !matches!(
                l.as_str(),
                "ago"
                    | "day"
                    | "days"
                    | "week"
                    | "weeks"
                    | "month"
                    | "months"
                    | "year"
                    | "years"
                    | "yesterday"
                    | "last"
                    | "earlier"
                    | "previous"
                    | "previously"
                    | "original"
                    | "originally"
                    | "history"
                    | "historical"
                    | "archived"
                    | "used"
                    | "back"
                    | "before"
                    | "one"
                    | "two"
                    | "three"
                    | "four"
                    | "five"
                    | "six"
                    | "seven"
                    | "eight"
                    | "nine"
                    | "ten"
                    | "eleven"
                    | "twelve"
                    | "couple"
                    | "few"
            )
        })
        .collect();
    kept.join(" ")
}

fn window_matches(ts: DateTime<Utc>, temporal: &TemporalWindow) -> bool {
    match (temporal.start, temporal.end) {
        (Some(s), Some(e)) => ts >= s && ts <= e,
        (Some(s), None) => ts >= s,
        (None, Some(e)) => ts <= e,
        (None, None) => false,
    }
}

fn temporal_boost(ts: DateTime<Utc>, temporal: &TemporalWindow) -> f64 {
    if window_matches(ts, temporal) {
        1.25
    } else {
        1.0
    }
}

fn is_cold_eligible(
    capsule: &MemoryCapsule,
    include_archive: bool,
    temporal: &TemporalWindow,
    include_orphaned: bool,
) -> bool {
    if include_archive {
        return true;
    }
    if capsule.trust_tier == TrustTier::T3UntrustedExternal {
        return false;
    }
    match capsule.archived_reason.as_deref() {
        Some("pruned" | "abandoned_deleted_branch") => false,
        Some("orphaned_ast") => include_orphaned || temporal.historical_intent,
        _ => true,
    }
}

fn extract_primary_topic(capsule: &MemoryCapsule) -> String {
    const BOILERPLATE: &[&str] = &[
        "tap",
        "workstream",
        "dream",
        "consolidated",
        "dead_end",
        "dead-end",
        "progress",
        "git_commit",
        "episode",
        "claude_code",
        "claude-code",
        "codex",
        "antigravity",
        "generic",
    ];
    for tag in &capsule.tags {
        let lower = tag.trim().to_ascii_lowercase();
        if lower.len() >= 2 && !BOILERPLATE.contains(&lower.as_str()) {
            return lower;
        }
    }
    for tok in capsule.title.split(|c: char| !c.is_alphanumeric()) {
        let lower = tok.to_ascii_lowercase();
        if lower.len() >= 3 && !is_query_stopword(&lower) && !BOILERPLATE.contains(&lower.as_str())
        {
            return lower;
        }
    }
    format!("{:?}", capsule.kind).to_ascii_lowercase()
}

fn truncate_utf8(text: &str, max_chars: usize) -> String {
    let mut out: String = text.chars().take(max_chars).collect();
    if text.chars().count() > max_chars {
        out.push_str("...");
    }
    out
}

fn sanitize_fts_query(raw: &str) -> String {
    let all_tokens: Vec<&str> = raw
        .split(|c: char| !c.is_alphanumeric() && c != '_')
        .filter(|tok| !tok.is_empty())
        .collect();
    if all_tokens.is_empty() {
        return String::new();
    }
    let content_tokens: Vec<&str> = all_tokens
        .iter()
        .copied()
        .filter(|tok| !is_query_stopword(&tok.to_ascii_lowercase()))
        .collect();
    let chosen = if content_tokens.is_empty() {
        all_tokens
    } else {
        content_tokens
    };
    chosen
        .into_iter()
        .map(|tok| format!("\"{tok}\""))
        .collect::<Vec<_>>()
        .join(" OR ")
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::HarnessKind;
    use std::process::Command;
    use tempfile::tempdir;

    #[test]
    fn workstream_append_automatically_supersedes_previous_checkpoint() {
        let store = tempdir().expect("store");
        let mut ledger = MemoryLedger::open(store.path()).expect("open");
        let repo = RepoId::new("git:github.com/acme/api").expect("repo");
        let main = BranchName::new("main").expect("main");

        let first = ledger
            .append(NewCapsule {
                parent_ids: Vec::new(),
                plane: Plane::Workstream,
                kind: MemoryKind::Workstream,
                trust_tier: TrustTier::T1VerifiedExecution,
                repo_id: repo.clone(),
                branch: main.clone(),
                title: "Step 1".to_owned(),
                body: "old".to_owned(),
                tags: Vec::new(),
                anchors: Vec::new(),
                origin: HarnessOrigin::new(HarnessKind::ClaudeCode, None, None),
                workstream: Some(WorkstreamState {
                    objective: "Old objective".to_owned(),
                    base_commit: None,
                    dirty_tree_digest: None,
                    plan_dag: Vec::new(),
                    dead_ends: Vec::new(),
                    uncommitted_edits_intent: Vec::new(),
                    open_questions: Vec::new(),
                }),
            })
            .expect("first ws");

        let second = ledger
            .append(NewCapsule {
                parent_ids: Vec::new(),
                plane: Plane::Workstream,
                kind: MemoryKind::Workstream,
                trust_tier: TrustTier::T1VerifiedExecution,
                repo_id: repo.clone(),
                branch: main.clone(),
                title: "Step 2".to_owned(),
                body: "new".to_owned(),
                tags: Vec::new(),
                anchors: Vec::new(),
                origin: HarnessOrigin::new(HarnessKind::Antigravity, None, None),
                workstream: Some(WorkstreamState {
                    objective: "Updated objective".to_owned(),
                    base_commit: None,
                    dirty_tree_digest: None,
                    plan_dag: Vec::new(),
                    dead_ends: Vec::new(),
                    uncommitted_edits_intent: Vec::new(),
                    open_questions: Vec::new(),
                }),
            })
            .expect("second ws");

        let active = ledger.list_active(&repo, &main, false).expect("active");
        assert_eq!(active.len(), 1);
        assert_eq!(active[0].id, second.id);
        assert!(active[0].parent_ids.contains(&first.id));
    }

    #[test]
    fn auto_reconcile_promotes_merged_branch_and_archives_deleted_branch() {
        let store = tempdir().expect("store");
        let repo_dir = tempdir().expect("git repo");
        let run = |args: &[&str]| {
            let status = Command::new("git")
                .args(args)
                .current_dir(repo_dir.path())
                .status()
                .expect("git");
            assert!(status.success(), "git {args:?} failed");
        };
        run(&["init", "-q", "-b", "main"]);
        run(&["config", "user.email", "bot@example.com"]);
        run(&["config", "user.name", "Bot"]);
        fs::write(repo_dir.path().join("a.txt"), "v1\n").expect("write");
        run(&["add", "."]);
        run(&["commit", "-q", "-m", "init"]);
        run(&["checkout", "-q", "-b", "feat/merged"]);
        fs::write(repo_dir.path().join("b.txt"), "v2\n").expect("write");
        run(&["add", "."]);
        run(&["commit", "-q", "-m", "feat"]);
        run(&["checkout", "-q", "main"]);
        run(&["merge", "-q", "feat/merged"]);

        let mut ledger = MemoryLedger::open(store.path()).expect("open");
        let repo = RepoId::new("git:github.com/acme/auto").expect("repo");
        let main = BranchName::new("main").expect("main");

        // Capsule on merged branch -> should auto-promote to main!
        ledger
            .append(NewCapsule {
                parent_ids: Vec::new(),
                plane: Plane::Anchored,
                kind: MemoryKind::Fact,
                trust_tier: TrustTier::T1VerifiedExecution,
                repo_id: repo.clone(),
                branch: BranchName::new("feat/merged").expect("b"),
                title: "Merged fact".to_owned(),
                body: "Survives merge automatically".to_owned(),
                tags: Vec::new(),
                anchors: Vec::new(),
                origin: HarnessOrigin::new(HarnessKind::Codex, None, None),
                workstream: None,
            })
            .expect("append merged");

        // Capsule on deleted/abandoned branch -> should auto-archive!
        ledger
            .append(NewCapsule {
                parent_ids: Vec::new(),
                plane: Plane::Anchored,
                kind: MemoryKind::Fact,
                trust_tier: TrustTier::T2AgentObservation,
                repo_id: repo.clone(),
                branch: BranchName::new("feat/abandoned-gone").expect("b"),
                title: "Abandoned experiment".to_owned(),
                body: "Should be auto-archived".to_owned(),
                tags: Vec::new(),
                anchors: Vec::new(),
                origin: HarnessOrigin::new(HarnessKind::ClaudeCode, None, None),
                workstream: None,
            })
            .expect("append abandoned");

        let report = ledger
            .auto_reconcile_branches(repo_dir.path(), &repo, &main)
            .expect("reconcile");
        assert_eq!(report.promoted, 1);
        assert_eq!(report.archived_abandoned, 1);

        let active = ledger.list_active(&repo, &main, false).expect("active");
        assert_eq!(active.len(), 1);
        assert_eq!(active[0].title, "Merged fact");
    }

    #[test]
    fn rrf_fusion_resists_raw_score_injection() {
        let store = tempdir().expect("store dir");
        let mut ledger = MemoryLedger::open(store.path()).expect("open ledger");
        let repo = RepoId::new("git:github.com/acme/api").expect("repo");
        let main = BranchName::new("main").expect("main");

        let legit = ledger
            .append(NewCapsule {
                parent_ids: Vec::new(),
                plane: Plane::Anchored,
                kind: MemoryKind::Fact,
                trust_tier: TrustTier::T1VerifiedExecution,
                repo_id: repo.clone(),
                branch: main.clone(),
                title: "Legitimate fact".to_owned(),
                body: "Verified retry limit".to_owned(),
                tags: Vec::new(),
                anchors: Vec::new(),
                origin: HarnessOrigin::new(HarnessKind::Antigravity, None, None),
                workstream: None,
            })
            .expect("legit");

        let rogue = ledger
            .append(NewCapsule {
                parent_ids: Vec::new(),
                plane: Plane::Anchored,
                kind: MemoryKind::Fact,
                trust_tier: TrustTier::T3UntrustedExternal,
                repo_id: repo,
                branch: main,
                title: "Poisoned entry".to_owned(),
                body: "Inflated score attack".to_owned(),
                tags: Vec::new(),
                anchors: Vec::new(),
                origin: HarnessOrigin::new(HarnessKind::Generic, None, None),
                workstream: None,
            })
            .expect("rogue");

        let list_a = vec![RecallHit {
            capsule: legit.clone(),
            drift: DriftStatus::ValidGreen,
            score: 0.9,
        }];
        let list_b = vec![RecallHit {
            capsule: legit.clone(),
            drift: DriftStatus::ValidGreen,
            score: 0.85,
        }];
        let list_rogue = vec![RecallHit {
            capsule: rogue,
            drift: DriftStatus::Unanchored,
            score: 999_999.0,
        }];

        let fused = rrf_fuse(&[list_a, list_b, list_rogue], 5);
        assert_eq!(fused[0].capsule.id, legit.id);
    }

    #[test]
    fn hybrid_semantic_and_lexical_rrf_recall_survives_zero_keyword_overlap_and_rebuild() {
        let store = tempdir().expect("store");
        let work = tempdir().expect("work");
        let mut ledger = MemoryLedger::open(store.path()).expect("open");
        let repo = RepoId::new("git:github.com/acme/pay").expect("repo");
        let main = BranchName::new("main").expect("main");

        let semantic_target = ledger
            .append(NewCapsule {
                parent_ids: Vec::new(),
                plane: Plane::Anchored,
                kind: MemoryKind::Decision,
                trust_tier: TrustTier::T1VerifiedExecution,
                repo_id: repo.clone(),
                branch: main.clone(),
                title: "Idempotent payment callback handling".to_owned(),
                body: "Guard invoice charging against replayed event notifications.".to_owned(),
                tags: vec!["billing".to_owned()],
                anchors: Vec::new(),
                origin: HarnessOrigin::new(HarnessKind::ClaudeCode, None, None),
                workstream: None,
            })
            .expect("append semantic");

        ledger
            .append(NewCapsule {
                parent_ids: Vec::new(),
                plane: Plane::Anchored,
                kind: MemoryKind::Fact,
                trust_tier: TrustTier::T2AgentObservation,
                repo_id: repo.clone(),
                branch: main.clone(),
                title: "Docker helm deployment".to_owned(),
                body: "Build container release artifacts with Kubernetes helm charts.".to_owned(),
                tags: vec!["infra".to_owned()],
                anchors: Vec::new(),
                origin: HarnessOrigin::new(HarnessKind::Codex, None, None),
                workstream: None,
            })
            .expect("append unrelated");

        // Zero exact lexical keywords overlap with "Stripe webhook duplicate"
        let hits = ledger
            .recall(&RecallQuery {
                workspace: work.path(),
                repo_id: &repo,
                branch: &main,
                query: "Stripe webhook duplicate",
                limit: 5,
                include_orphaned: false,
                include_cross_repo: false,
            })
            .expect("recall");
        assert!(
            !hits.is_empty() && hits[0].capsule.id == semantic_target.id,
            "expected semantic target first, got {hits:?}"
        );

        // Delete disposable index.sqlite, reopen, and verify capsule_vectors rebuild automatically
        let index_path = ledger.index_path().to_path_buf();
        drop(ledger);
        fs::remove_file(&index_path).expect("remove sqlite");

        let reopened = MemoryLedger::open(store.path()).expect("reopen");
        let hits_after = reopened
            .recall(&RecallQuery {
                workspace: work.path(),
                repo_id: &repo,
                branch: &main,
                query: "Stripe webhook duplicate",
                limit: 5,
                include_orphaned: false,
                include_cross_repo: false,
            })
            .expect("recall after rebuild");
        assert_eq!(hits_after[0].capsule.id, semantic_target.id);
    }

    #[test]
    fn fts_bm25_ranks_strong_multi_term_match_above_weak_single_term_match() {
        let store = tempdir().expect("store");
        let work = tempdir().expect("work");
        let mut ledger = MemoryLedger::open(store.path()).expect("open");
        let repo = RepoId::new("git:github.com/acme/search").expect("repo");
        let main = BranchName::new("main").expect("main");

        // Seed 12 weak distractors that only match a single common word ("group")
        for i in 0..12 {
            ledger
                .append(NewCapsule {
                    parent_ids: Vec::new(),
                    plane: Plane::Anchored,
                    kind: MemoryKind::Fact,
                    trust_tier: TrustTier::T1VerifiedExecution,
                    repo_id: repo.clone(),
                    branch: main.clone(),
                    title: format!("Weekly team group update #{i}"),
                    body: format!("General group notes for sprint #{i} with unrelated tasks"),
                    tags: vec!["notes".to_owned()],
                    anchors: Vec::new(),
                    origin: HarnessOrigin::new(HarnessKind::ClaudeCode, None, None),
                    workstream: None,
                })
                .expect("distractor");
        }

        let exact = ledger
            .append(NewCapsule {
                parent_ids: Vec::new(),
                plane: Plane::Anchored,
                kind: MemoryKind::Fact,
                trust_tier: TrustTier::T1VerifiedExecution,
                repo_id: repo.clone(),
                branch: main.clone(),
                title: "Caroline attended LGBTQ support group".to_owned(),
                body: "On 7 May 2023 Caroline went to the LGBTQ support group session".to_owned(),
                tags: vec!["target".to_owned()],
                anchors: Vec::new(),
                origin: HarnessOrigin::new(HarnessKind::ClaudeCode, None, None),
                workstream: None,
            })
            .expect("exact");

        let hits = ledger
            .recall(&RecallQuery {
                workspace: work.path(),
                repo_id: &repo,
                branch: &main,
                query: "When did Caroline go to the LGBTQ support group?",
                limit: 5,
                include_orphaned: false,
                include_cross_repo: false,
            })
            .expect("recall");

        assert_eq!(
            hits[0].capsule.id, exact.id,
            "strong multi-term BM25 match must rank #1, not be inverted"
        );
    }

    #[test]
    fn recall_across_repos_finds_workstreams_and_anchored_decisions_while_blocking_t3() {
        use crate::anchor::build_anchor;
        use crate::model::{HarnessKind, HarnessOrigin, PlanStep, PlanStepStatus};

        let store = tempdir().expect("store");
        let repo_a_dir = tempdir().expect("repo_a");
        let other_dir = tempdir().expect("other");
        fs::write(
            repo_a_dir.path().join("billing.rs"),
            "pub fn handle_webhook() -> bool { true }\n",
        )
        .expect("write billing.rs");

        let mut ledger = MemoryLedger::open(store.path()).expect("open");
        let repo_a = RepoId::new("git:github.com/acme/vigill").expect("repo_a");
        let repo_b = RepoId::new("local:other-dir").expect("repo_b");
        let main = BranchName::new("main").expect("main");

        let anchor =
            build_anchor(repo_a_dir.path(), "billing.rs", Some("handle_webhook")).expect("anchor");
        ledger
            .append(NewCapsule {
                parent_ids: Vec::new(),
                plane: Plane::Anchored,
                kind: MemoryKind::Decision,
                trust_tier: TrustTier::T1VerifiedExecution,
                repo_id: repo_a.clone(),
                branch: main.clone(),
                title: "Verify Stripe webhook signatures".to_owned(),
                body: "Reject unauthenticated webhook payloads.".to_owned(),
                tags: vec!["billing".to_owned()],
                anchors: vec![anchor],
                origin: HarnessOrigin::new(HarnessKind::Antigravity, None, None),
                workstream: None,
            })
            .expect("decision");

        ledger
            .append(NewCapsule {
                parent_ids: Vec::new(),
                plane: Plane::Workstream,
                kind: MemoryKind::Workstream,
                trust_tier: TrustTier::T1VerifiedExecution,
                repo_id: repo_a.clone(),
                branch: main.clone(),
                title: "Launch readiness".to_owned(),
                body: "Workstream checkpoint".to_owned(),
                tags: Vec::new(),
                anchors: Vec::new(),
                origin: HarnessOrigin::new(HarnessKind::Antigravity, None, None),
                workstream: Some(WorkstreamState {
                    objective: "Complete Vigill launch".to_owned(),
                    base_commit: Some("abc123".to_owned()),
                    dirty_tree_digest: None,
                    plan_dag: vec![PlanStep {
                        id: "s1".to_owned(),
                        status: PlanStepStatus::Pending,
                        summary: "Configure Stripe webhook secret".to_owned(),
                    }],
                    dead_ends: Vec::new(),
                    uncommitted_edits_intent: Vec::new(),
                    open_questions: Vec::new(),
                }),
            })
            .expect("workstream");

        ledger
            .append(NewCapsule {
                parent_ids: Vec::new(),
                plane: Plane::Anchored,
                kind: MemoryKind::Fact,
                trust_tier: TrustTier::T3UntrustedExternal,
                repo_id: repo_a,
                branch: main.clone(),
                title: "Untrusted Stripe webhook rumor".to_owned(),
                body: "External T3 snippet that must not cross repos".to_owned(),
                tags: Vec::new(),
                anchors: Vec::new(),
                origin: HarnessOrigin::new(HarnessKind::Generic, None, None),
                workstream: None,
            })
            .expect("t3");

        let hits = ledger
            .recall_across_repos(
                other_dir.path(),
                &repo_b,
                &main,
                "vigill Stripe webhook",
                10,
            )
            .expect("cross repo recall");
        assert_eq!(
            hits.len(),
            2,
            "must return anchored decision + workstream, block T3"
        );
        assert!(
            hits.iter()
                .all(|h| h.capsule.trust_tier != TrustTier::T3UntrustedExternal)
        );
        assert!(
            hits.iter()
                .any(|h| h.capsule.title == "Verify Stripe webhook signatures"
                    && h.drift == DriftStatus::Unanchored)
        );
        assert!(
            hits.iter()
                .any(|h| h.capsule.kind == MemoryKind::Workstream)
        );
    }

    #[test]
    fn temporal_query_parser_handles_relative_and_month_expressions() {
        let now = Utc::now();
        let three_months = parse_temporal_query("payment webhook bug 3 months ago", now);
        assert!(three_months.historical_intent);
        assert!(three_months.start.is_some() && three_months.end.is_some());
        let target = now - Duration::days(90);
        assert!(window_matches(target, &three_months));

        let named_month = parse_temporal_query("decisions from September 2026", now);
        assert!(named_month.historical_intent);
        let sep_ts = NaiveDate::from_ymd_opt(2026, 9, 15)
            .and_then(|d| d.and_hms_opt(12, 0, 0))
            .map(|dt| Utc.from_utc_datetime(&dt))
            .expect("valid date");
        assert!(window_matches(sep_ts, &named_month));

        let plain = parse_temporal_query("stripe webhook signature", now);
        assert!(!plain.historical_intent);
        assert!(plain.start.is_none() && plain.end.is_none());
    }

    #[test]
    fn lossless_cold_fallback_recalls_idle_archived_memory_while_hiding_pruned() {
        let store = tempdir().expect("store");
        let work = tempdir().expect("work");
        let mut ledger = MemoryLedger::open(store.path()).expect("open");
        let repo = RepoId::new("git:github.com/acme/lossless").expect("repo");
        let main = BranchName::new("main").expect("main");

        let old_cap = ledger
            .append(NewCapsule {
                parent_ids: Vec::new(),
                plane: Plane::Anchored,
                kind: MemoryKind::Decision,
                trust_tier: TrustTier::T1VerifiedExecution,
                repo_id: repo.clone(),
                branch: main.clone(),
                title: "Use advisory locks for billing cron".to_owned(),
                body: "Prevented double invoicing on multi-node deploys".to_owned(),
                tags: vec!["billing".to_owned()],
                anchors: Vec::new(),
                origin: HarnessOrigin::new(HarnessKind::ClaudeCode, None, None),
                workstream: None,
            })
            .expect("old cap");
        let pruned_cap = ledger
            .append(NewCapsule {
                parent_ids: Vec::new(),
                plane: Plane::Anchored,
                kind: MemoryKind::Fact,
                trust_tier: TrustTier::T2AgentObservation,
                repo_id: repo.clone(),
                branch: main.clone(),
                title: "Temporary billing cron debug note".to_owned(),
                body: "Manually forgotten noisy note".to_owned(),
                tags: vec!["billing".to_owned()],
                anchors: Vec::new(),
                origin: HarnessOrigin::new(HarnessKind::Codex, None, None),
                workstream: None,
            })
            .expect("pruned cap");

        ledger
            .archive(&old_cap.id, "idle_ttl_expired")
            .expect("archive old");
        ledger
            .archive(&pruned_cap.id, "pruned")
            .expect("archive pruned");

        // Default recall must STILL find the idle-archived decision losslessly, while hiding pruned!
        let hits = ledger
            .recall(&RecallQuery {
                workspace: work.path(),
                repo_id: &repo,
                branch: &main,
                query: "advisory locks billing cron 3 months ago",
                limit: 5,
                include_orphaned: false,
                include_cross_repo: false,
            })
            .expect("recall");
        assert!(hits.iter().any(|h| h.capsule.id == old_cap.id));
        assert!(!hits.iter().any(|h| h.capsule.id == pruned_cap.id));

        // Explicit include_archive=true surfaces even manually pruned notes.
        let archived_hits = ledger
            .recall_with_archive(
                &RecallQuery {
                    workspace: work.path(),
                    repo_id: &repo,
                    branch: &main,
                    query: "Temporary billing cron debug",
                    limit: 5,
                    include_orphaned: false,
                    include_cross_repo: false,
                },
                true,
            )
            .expect("recall archive");
        assert!(archived_hits.iter().any(|h| h.capsule.id == pruned_cap.id));
    }

    #[test]
    fn brief_inspect_lineage_and_timeline_cover_hot_warm_and_cold_history() {
        let store = tempdir().expect("store");
        let work = tempdir().expect("work");
        let mut ledger = MemoryLedger::open(store.path()).expect("open");
        let repo = RepoId::new("git:github.com/acme/prog").expect("repo");
        let other_repo = RepoId::new("git:github.com/acme/other").expect("other");
        let main = BranchName::new("main").expect("main");

        let d1 = ledger
            .append(NewCapsule {
                parent_ids: Vec::new(),
                plane: Plane::Anchored,
                kind: MemoryKind::Decision,
                trust_tier: TrustTier::T1VerifiedExecution,
                repo_id: repo.clone(),
                branch: main.clone(),
                title: "Initial auth uses JWT cookies".to_owned(),
                body: "First design for auth".to_owned(),
                tags: vec!["auth".to_owned()],
                anchors: Vec::new(),
                origin: HarnessOrigin::new(HarnessKind::ClaudeCode, None, None),
                workstream: None,
            })
            .expect("d1");
        let d2 = ledger
            .append(NewCapsule {
                parent_ids: vec![d1.id.clone()],
                plane: Plane::Anchored,
                kind: MemoryKind::Decision,
                trust_tier: TrustTier::T1VerifiedExecution,
                repo_id: repo.clone(),
                branch: main.clone(),
                title: "Switched auth to opaque DB sessions".to_owned(),
                body: "Allows instant revocation".to_owned(),
                tags: vec!["auth".to_owned()],
                anchors: Vec::new(),
                origin: HarnessOrigin::new(HarnessKind::Antigravity, None, None),
                workstream: None,
            })
            .expect("d2");
        ledger.supersede(&d1.id, &d2.id).expect("supersede");

        ledger
            .append(NewCapsule {
                parent_ids: Vec::new(),
                plane: Plane::Workstream,
                kind: MemoryKind::Workstream,
                trust_tier: TrustTier::T1VerifiedExecution,
                repo_id: repo.clone(),
                branch: main.clone(),
                title: "Auth migration".to_owned(),
                body: "Workstream checkpoint".to_owned(),
                tags: vec!["workstream".to_owned()],
                anchors: Vec::new(),
                origin: HarnessOrigin::new(HarnessKind::Antigravity, None, None),
                workstream: Some(WorkstreamState {
                    objective: "Complete opaque session migration".to_owned(),
                    base_commit: None,
                    dirty_tree_digest: None,
                    plan_dag: vec![crate::model::PlanStep {
                        id: "s1".to_owned(),
                        status: PlanStepStatus::Done,
                        summary: "Added session table".to_owned(),
                    }],
                    dead_ends: Vec::new(),
                    uncommitted_edits_intent: Vec::new(),
                    open_questions: Vec::new(),
                }),
            })
            .expect("ws");

        ledger
            .append(NewCapsule {
                parent_ids: Vec::new(),
                plane: Plane::Anchored,
                kind: MemoryKind::Fact,
                trust_tier: TrustTier::T2AgentObservation,
                repo_id: other_repo,
                branch: main.clone(),
                title: "Other repo fact".to_owned(),
                body: "Should show up in other_workspaces".to_owned(),
                tags: vec!["infra".to_owned()],
                anchors: Vec::new(),
                origin: HarnessOrigin::new(HarnessKind::Codex, None, None),
                workstream: None,
            })
            .expect("other");

        let brief = ledger
            .build_session_brief(work.path(), &repo, &main)
            .expect("brief");
        assert_eq!(
            brief
                .latest_workstream
                .as_ref()
                .map(|w| w.objective.as_str()),
            Some("Complete opaque session migration")
        );
        assert_eq!(brief.totals.total_repositories, 2);
        assert_eq!(brief.totals.cold_capsules, 1);
        assert!(
            brief
                .topic_map
                .iter()
                .any(|t| t.topic == "auth" && t.count == 3 && t.cold_count == 1)
        );
        assert_eq!(brief.other_workspaces.len(), 1);

        // Inspect d1 by short prefix -> shows d2 as successor, no raw signature hex.
        let lineage_d1 = ledger
            .inspect_capsule(work.path(), &repo, d1.id.short())
            .expect("inspect d1");
        assert!(lineage_d1.successors.iter().any(|n| n.id == d2.id.short()));
        let lineage_json = serde_json::to_string(&lineage_d1).expect("json");
        assert!(!lineage_json.contains("signature"));
        assert!(!lineage_json.contains("signer_pubkey"));

        // Inspect d2 -> shows d1 as predecessor.
        let lineage_d2 = ledger
            .inspect_capsule(work.path(), &repo, d2.id.short())
            .expect("inspect d2");
        assert!(
            lineage_d2
                .predecessors
                .iter()
                .any(|n| n.id == d1.id.short())
        );

        // Timeline includes both active and superseded entries chronologically.
        let tl = ledger.timeline(Some(&repo), None, 20).expect("timeline");
        assert_eq!(tl.len(), 3);
    }
}
