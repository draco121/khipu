//! Append-only Merkle-CRDT ledger, rebuildable SQLite FTS5 index, auto-reconciling branch overlays, and RRF fusion.

use crate::anchor::{list_local_branches, list_merged_branches, verify_anchors};
use crate::embed::{
    EMBEDDING_DIMS, cosine_similarity, decode_embedding, embed_text, encode_embedding,
};
use crate::error::{KhipuError, Result};
use crate::model::{
    BranchName, CapsuleId, CodeAnchor, DriftStatus, HarnessOrigin, MemoryCapsule, MemoryKind,
    Plane, RecallHit, RepoId, TrustTier, WorkstreamState,
};
use crate::security::{
    DlpPolicy, OperatorKey, SecretScrubber, TaintFirewall, TeamKeyring, append_audit_event,
};
use chrono::{DateTime, Utc};
use rusqlite::{Connection, params};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashMap, HashSet};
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

/// Request payload for appending a new capsule to the Khipu ledger.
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
    keyring: TeamKeyring,
    dlp_policy: DlpPolicy,
    conn: Connection,
}

impl MemoryLedger {
    /// Opens or initializes a Khipu store at `store_dir` (e.g. `~/.khipu`).
    ///
    /// # Errors
    ///
    /// Returns [`KhipuError`] if directories, signing keys, or SQLite FTS5 initialization fail.
    pub fn open(store_dir: &Path) -> Result<Self> {
        fs::create_dir_all(store_dir)?;
        let ledger_path = store_dir.join("ledger.jsonl");
        let index_path = store_dir.join("index.sqlite");
        let key_path = store_dir.join("key.ed25519");
        let keyring_path = store_dir.join("team_keyring.json");
        let dlp_path = store_dir.join("dlp_policy.json");
        let audit_path = store_dir.join("audit.jsonl");

        let key = OperatorKey::load_or_create(&key_path)?;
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
    /// Returns [`KhipuError`] on serialization or filesystem failure.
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
    /// Returns [`KhipuError::TaintViolation`] if the taint lattice forbids the write, or I/O /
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

        let workstream = input.workstream.map(scrub_workstream);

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
            tags: input.tags,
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
    /// Returns [`KhipuError::NotFound`] if either capsule does not exist.
    pub fn supersede(&mut self, old_id: &CapsuleId, new_id: &CapsuleId) -> Result<()> {
        if self.get(old_id)?.is_none() {
            return Err(KhipuError::NotFound {
                id: old_id.to_string(),
            });
        }
        if self.get(new_id)?.is_none() {
            return Err(KhipuError::NotFound {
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
        self.conn.execute(
            "UPDATE capsules SET superseded_by = ?1 WHERE id = ?2",
            params![new_id.as_str(), old_id.as_str()],
        )?;
        Ok(())
    }

    /// Automatically archives a stale, orphaned, or decayed capsule so it can never rot active context.
    ///
    /// # Errors
    ///
    /// Returns [`KhipuError`] on persistence or index update failure.
    pub fn archive(&mut self, id: &CapsuleId, reason: &str) -> Result<()> {
        append_jsonl(
            &self.ledger_path,
            &LedgerEvent::Archive {
                id: id.clone(),
                reason: reason.to_owned(),
            },
        )?;
        self.conn.execute(
            "UPDATE capsules SET archived_reason = ?1 WHERE id = ?2",
            params![reason, id.as_str()],
        )?;
        Ok(())
    }

    /// Promotes active branch-overlay memories from `from_branch` onto `to_branch`.
    ///
    /// # Errors
    ///
    /// Returns [`KhipuError`] on persistence or index update failure.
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
    /// Returns [`KhipuError`] on ledger or index failure.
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
    /// Returns [`KhipuError::TamperDetected`] or [`KhipuError::InvalidSignature`] if any ledger
    /// entry fails cryptographic integrity verification.
    pub fn rebuild_index(&mut self) -> Result<usize> {
        self.conn.execute_batch(
            "DELETE FROM capsules; DELETE FROM capsules_fts; DELETE FROM capsule_vectors;",
        )?;

        let events = self.read_all_events()?;
        if events.is_empty() {
            return Ok(0);
        }

        let mut capsules: BTreeMap<String, MemoryCapsule> = BTreeMap::new();
        let vk = self.key.verifying_key();
        let mut mutations = Vec::new();
        let mut promotions = Vec::new();

        // Pass 1: verify and insert all Append capsules (order-independent)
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

        for capsule in capsules.values() {
            index_capsule(&self.conn, capsule)?;
        }
        Ok(capsules.len())
    }

    /// Fetches a capsule by exact [`CapsuleId`].
    ///
    /// # Errors
    ///
    /// Returns [`KhipuError`] on SQLite or JSON decode failure.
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
    /// Returns [`KhipuError`] on SQLite or JSON decode failure.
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

    /// Returns the single live Plane 3 workstream checkpoint for `(repo_id, branch)`.
    ///
    /// # Errors
    ///
    /// Returns [`KhipuError`] on SQLite or JSON decode failure.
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
    /// Returns [`KhipuError`] on SQLite query failure.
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
    /// Returns [`KhipuError`] on SQLite update failure.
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
    /// Returns [`KhipuError`] on SQLite or JSON decode failure.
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
    /// embedding cosine similarity fused via [`rrf_fuse`], with zero-LLM AST drift verification
    /// and temporal decay.
    ///
    /// Automatically refreshes `last_verified_at` on hits whose AST anchors verify `ValidGreen`.
    ///
    /// # Errors
    ///
    /// Returns [`KhipuError`] on SQLite or JSON decode failure.
    pub fn recall(&self, req: &RecallQuery<'_>) -> Result<Vec<RecallHit>> {
        const SEMANTIC_MIN_SIMILARITY: f32 = 0.22;

        let now = Utc::now();
        let fts_query = sanitize_fts_query(req.query);
        let hits = if fts_query.is_empty() {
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
            list
        } else {
            // 1. Lexical FTS5 BM25 candidate list
            let fetch_cap = i64::try_from(req.limit.saturating_mul(6).max(50)).unwrap_or(150);
            let mut lexical_hits = Vec::new();
            {
                let mut stmt = self.conn.prepare(
                    "SELECT c.payload_json, bm25(capsules_fts) AS rank
                     FROM capsules_fts
                     JOIN capsules c ON c.rowid = capsules_fts.rowid
                     WHERE capsules_fts MATCH ?1
                       AND c.superseded_by IS NULL
                       AND c.archived_reason IS NULL
                     ORDER BY rank ASC
                     LIMIT ?2",
                )?;
                let rows = stmt.query_map(params![fts_query, fetch_cap], |row| {
                    Ok((row.get::<_, String>(0)?, row.get::<_, f64>(1)?))
                })?;
                for row in rows {
                    let (raw, bm25_rank) = row?;
                    let capsule: MemoryCapsule = serde_json::from_str(&raw)?;
                    if !is_visible_in_scope(
                        &capsule,
                        req.repo_id,
                        req.branch,
                        req.include_cross_repo,
                    ) {
                        continue;
                    }
                    // SQLite FTS5 `bm25()` returns negative scores where more negative = better match.
                    // Map monotonically into (0, 1) so higher relevance produces a higher `base_score`.
                    let relevance = (-bm25_rank).max(0.0);
                    let base_score = relevance / (1.0 + relevance);
                    if let Some(hit) = self.score_candidate(req, capsule, base_score, now)? {
                        lexical_hits.push(hit);
                    }
                }
            }
            lexical_hits.sort_by(|a, b| b.score.total_cmp(&a.score));

            // 2. Local semantic vector cosine-similarity candidate list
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
                    if !is_visible_in_scope(
                        &capsule,
                        req.repo_id,
                        req.branch,
                        req.include_cross_repo,
                    ) {
                        continue;
                    }
                    if let Some(hit) = self.score_candidate(req, capsule, f64::from(sim), now)? {
                        semantic_hits.push(hit);
                    }
                }
            }
            semantic_hits.sort_by(|a, b| b.score.total_cmp(&a.score));

            // 3. Score-independent Reciprocal Rank Fusion (k = 60)
            rrf_fuse(&[lexical_hits, semantic_hits], req.limit)
        };

        for hit in &hits {
            if hit.drift == DriftStatus::ValidGreen {
                let _ = self.touch_verified(&hit.capsule.id);
            }
        }
        Ok(hits)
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
    /// local 256-dim semantic vector RRF fusion.
    ///
    /// Enforces `T3UntrustedExternal` cross-workspace isolation via [`TaintFirewall::check_cross_workspace`].
    /// Anchors belonging to other repositories are NOT checked against `workspace` (avoiding false
    /// `OrphanedRed` drops) and are returned with `DriftStatus::Unanchored`. In-repo hits receive
    /// a `1.30x` locality boost.
    ///
    /// # Errors
    ///
    /// Returns [`KhipuError`] on SQLite or JSON decode failure.
    pub fn recall_across_repos(
        &self,
        workspace: &Path,
        active_repo: &RepoId,
        active_branch: &BranchName,
        query: &str,
        limit: usize,
    ) -> Result<Vec<RecallHit>> {
        const SEMANTIC_MIN_SIMILARITY: f32 = 0.22;

        let now = Utc::now();
        let fts_query = sanitize_fts_query(query);
        let hits = if fts_query.is_empty() {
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
            list
        } else {
            let fetch_cap = i64::try_from(limit.saturating_mul(6).max(50)).unwrap_or(150);
            let mut lexical_hits = Vec::new();
            {
                let mut stmt = self.conn.prepare(
                    "SELECT c.payload_json, bm25(capsules_fts) AS rank
                     FROM capsules_fts
                     JOIN capsules c ON c.rowid = capsules_fts.rowid
                     WHERE capsules_fts MATCH ?1
                       AND c.superseded_by IS NULL
                       AND c.archived_reason IS NULL
                     ORDER BY rank ASC
                     LIMIT ?2",
                )?;
                let rows = stmt.query_map(params![fts_query, fetch_cap], |row| {
                    Ok((row.get::<_, String>(0)?, row.get::<_, f64>(1)?))
                })?;
                for row in rows {
                    let (raw, bm25_rank) = row?;
                    let capsule: MemoryCapsule = serde_json::from_str(&raw)?;
                    let relevance = (-bm25_rank).max(0.0);
                    let base_score = relevance / (1.0 + relevance);
                    if let Some(hit) = self.score_cross_repo_candidate(
                        workspace,
                        active_repo,
                        active_branch,
                        capsule,
                        base_score,
                        now,
                    )? {
                        lexical_hits.push(hit);
                    }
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
                    if let Some(hit) = self.score_cross_repo_candidate(
                        workspace,
                        active_repo,
                        active_branch,
                        capsule,
                        f64::from(sim),
                        now,
                    )? {
                        semantic_hits.push(hit);
                    }
                }
            }
            semantic_hits.sort_by(|a, b| b.score.total_cmp(&a.score));

            rrf_fuse(&[lexical_hits, semantic_hits], limit)
        };

        for hit in &hits {
            if hit.capsule.repo_id == *active_repo && hit.drift == DriftStatus::ValidGreen {
                let _ = self.touch_verified(&hit.capsule.id);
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

    /// Returns the last ingested byte offset for a transcript file path (incremental zero-duplicate tap).
    ///
    /// # Errors
    ///
    /// Returns [`KhipuError`] on SQLite query failure.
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
    /// Returns [`KhipuError`] on SQLite write failure.
    pub fn set_tap_cursor(&self, path: &Path, byte_offset: u64) -> Result<()> {
        let key = path.to_string_lossy();
        let off = i64::try_from(byte_offset).unwrap_or(i64::MAX);
        self.conn.execute(
            "INSERT OR REPLACE INTO tap_cursors (file_path, byte_offset, updated_at) VALUES (?1, ?2, ?3)",
            params![key.as_ref(), off, Utc::now().to_rfc3339()],
        )?;
        Ok(())
    }

    /// Loads in-repo Plane 1 Constitution Markdown files from `<workspace>/.khipu/constitution/`.
    ///
    /// # Errors
    ///
    /// Returns [`KhipuError::Io`] if reading the constitution directory fails.
    pub fn load_constitution(workspace: &Path) -> Result<Vec<(String, String)>> {
        let dir = workspace.join(".khipu").join("constitution");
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

fn scrub_workstream(mut ws: WorkstreamState) -> WorkstreamState {
    ws.objective = SecretScrubber::scrub(&ws.objective).sanitized;
    for step in &mut ws.plan_dag {
        step.summary = SecretScrubber::scrub(&step.summary).sanitized;
    }
    for de in &mut ws.dead_ends {
        de.attempt = SecretScrubber::scrub(&de.attempt).sanitized;
        de.failure_evidence = SecretScrubber::scrub(&de.failure_evidence).sanitized;
    }
    for edit in &mut ws.uncommitted_edits_intent {
        edit.intent = SecretScrubber::scrub(&edit.intent).sanitized;
    }
    for q in &mut ws.open_questions {
        *q = SecretScrubber::scrub(q).sanitized;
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
        CREATE INDEX IF NOT EXISTS idx_capsules_repo_branch
            ON capsules(repo_id, branch, superseded_by, archived_reason);
        ",
    )?;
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

    conn.execute(
        "INSERT OR REPLACE INTO capsules
            (id, plane, kind, trust_tier, repo_id, branch, superseded_by, archived_reason,
             created_at, last_verified_at, recall_count, title, body, tags, payload_json)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, 0, ?11, ?12, ?13, ?14)",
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
        let repo_a = RepoId::new("git:github.com/acme/khipu").expect("repo_a");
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
                    objective: "Complete Khipu launch".to_owned(),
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
            .recall_across_repos(other_dir.path(), &repo_b, &main, "khipu Stripe webhook", 10)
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
}
