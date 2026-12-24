//! Autonomous Anti-Rot Steward: zero-human deduplication, orphan eviction, TTL decay, and self-healing Constitution management.

use crate::anchor::verify_anchors;
use crate::embed::{Embedding, cosine_similarity, embed_text, tokenize_and_stem};
use crate::error::Result;
use crate::ledger::{BranchReconcileReport, MemoryLedger};
use crate::model::{BranchName, CapsuleId, DriftStatus, MemoryCapsule, Plane, RepoId, TrustTier};
use crate::security::{InjectionSanitizer, TaintFirewall};
use chrono::{DateTime, Utc};
use std::collections::HashSet;
use std::fmt::Write as _;
use std::fs;
use std::path::Path;

/// Hard upper bound on auto-promoted Plane 1 invariants so Constitution context can never bloat or rot.
pub const MAX_AUTO_INVARIANTS: usize = 32;

/// Cosine similarity threshold for merging rephrased duplicate capsules of the same kind & anchor scope.
const SEMANTIC_DEDUPE_THRESHOLD: f32 = 0.58;

/// Summary report produced by a single autonomous anti-rot steward pass.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct StewardReport {
    /// Automatic Git branch overlay reconciliation stats.
    pub branches: BranchReconcileReport,
    /// Active non-workstream capsules inspected.
    pub capsules_scanned: usize,
    /// Duplicate or lower-trust older capsules causally superseded.
    pub capsules_superseded: usize,
    /// Orphaned (`OrphanedRed`) capsules automatically archived.
    pub orphaned_archived: usize,
    /// Stale unreferenced capsules automatically archived by idle TTL decay.
    pub decayed_archived: usize,
    /// Active evidence-gated invariants materialized into `.vigill/constitution/auto_invariants.md`.
    pub active_auto_invariants: usize,
}

/// Runs a complete zero-human anti-rot maintenance pass at timestamp `now`:
///
/// 1. Reconciles Git branch overlays (auto-promotes merged branches, archives deleted branches).
/// 2. Archives `OrphanedRed` capsules immediately so deleted symbols never pollute context.
/// 3. Archives idle capsules that exceeded their [`TrustTier::idle_ttl_days`] decay budget.
/// 4. Deduplicates cross-harness observations — both exact and semantically rephrased duplicates
///    (guarded against polarity/negation contradictions) — preferring higher trust then recency.
/// 5. Regenerates `.vigill/constitution/auto_invariants.md` deterministically (strictly bounded at
///    [`MAX_AUTO_INVARIANTS`]) from ONLY `T1`/`T0` consensus-verified, non-drifted invariants —
///    automatically evicting any prior invariant that drifted, decayed, or was superseded.
///
/// # Errors
///
/// Returns [`crate::error::VigillError`] on ledger or filesystem failure.
pub fn run_steward(
    ledger: &mut MemoryLedger,
    workspace: &Path,
    repo_id: &RepoId,
    branch: &BranchName,
    now: DateTime<Utc>,
) -> Result<StewardReport> {
    let mut report = StewardReport {
        branches: ledger.auto_reconcile_branches(workspace, repo_id, branch)?,
        ..Default::default()
    };

    let active = ledger.list_active(repo_id, branch, false)?;
    let mut surviving: Vec<(MemoryCapsule, DriftStatus)> = Vec::new();

    for capsule in active {
        if capsule.plane == Plane::Workstream {
            continue;
        }
        report.capsules_scanned += 1;

        let drift = verify_anchors(workspace, &capsule.anchors);
        if drift == DriftStatus::OrphanedRed {
            ledger.archive(&capsule.id, "orphaned_ast")?;
            report.orphaned_archived += 1;
            continue;
        }

        let (last_verified, _) = ledger.freshness(&capsule.id)?;
        let idle_days = (now - last_verified).num_days();
        if idle_days >= capsule.trust_tier.idle_ttl_days() {
            ledger.archive(&capsule.id, "idle_ttl_expired")?;
            report.decayed_archived += 1;
            continue;
        }

        surviving.push((capsule, drift));
    }

    let groups = cluster_semantic_duplicates(surviving);
    let mut auto_promoted: Vec<(MemoryCapsule, usize, usize)> = Vec::new();

    for mut members in groups {
        if members.is_empty() {
            continue;
        }

        // Sort so winner is first: higher trust (lower enum discriminant), then green anchor, then newest.
        members.sort_by(|(a, da), (b, db)| {
            a.trust_tier
                .cmp(&b.trust_tier)
                .then_with(|| drift_priority(*da).cmp(&drift_priority(*db)))
                .then_with(|| b.created_at.cmp(&a.created_at))
        });

        let (winner, winner_drift) = members[0].clone();
        for (loser, _) in members.iter().skip(1) {
            if loser.id != winner.id {
                ledger.supersede(&loser.id, &winner.id)?;
                report.capsules_superseded += 1;
            }
        }

        // Compute full corroboration evidence across the winner and all capsules superseded into it.
        let (distinct_harnesses, confirmations) = ledger.corroboration_stats(&winner.id)?;

        // Evidence-Gated Auto-Promotion: zero human review, strict deterministic anti-rot gates.
        if TaintFirewall::check_auto_promotion(
            winner.trust_tier,
            distinct_harnesses,
            confirmations,
            winner_drift,
        )
        .is_ok()
        {
            auto_promoted.push((winner, distinct_harnesses, confirmations));
        }
    }

    // Rank auto-promoted invariants by trust, consensus breadth, then recency, and enforce hard cap.
    auto_promoted.sort_by(|(a, ha, ca), (b, hb, cb)| {
        a.trust_tier
            .cmp(&b.trust_tier)
            .then_with(|| hb.cmp(ha))
            .then_with(|| cb.cmp(ca))
            .then_with(|| b.created_at.cmp(&a.created_at))
    });
    auto_promoted.truncate(MAX_AUTO_INVARIANTS);

    sync_auto_constitution(workspace, &auto_promoted)?;
    let promoted_ids: Vec<CapsuleId> = auto_promoted.iter().map(|(c, _, _)| c.id.clone()).collect();
    ledger.set_auto_invariants(repo_id, branch, &promoted_ids)?;
    report.active_auto_invariants = auto_promoted.len();

    tracing::info!(
        scanned = report.capsules_scanned,
        superseded = report.capsules_superseded,
        orphaned = report.orphaned_archived,
        decayed = report.decayed_archived,
        auto_invariants = report.active_auto_invariants,
        "autonomous steward maintenance complete"
    );
    Ok(report)
}

struct ClusterSeed {
    anchor_scope: Option<(String, Option<String>)>,
    kind: crate::model::MemoryKind,
    title_vec: Embedding,
    pos_targets: HashSet<String>,
    neg_targets: HashSet<String>,
    numeric_tokens: HashSet<String>,
    members: Vec<(MemoryCapsule, DriftStatus)>,
}

/// Groups active capsules by exact fingerprint OR high local semantic cosine similarity
/// within the same `(kind, anchor_scope)` while guarding against negation contradictions.
fn cluster_semantic_duplicates(
    items: Vec<(MemoryCapsule, DriftStatus)>,
) -> Vec<Vec<(MemoryCapsule, DriftStatus)>> {
    let mut clusters: Vec<ClusterSeed> = Vec::new();
    let mut exact_index: std::collections::HashMap<String, usize> =
        std::collections::HashMap::with_capacity(items.len());

    for (capsule, drift) in items {
        let fp = semantic_fingerprint(&capsule);
        if let Some(&idx) = exact_index.get(&fp) {
            clusters[idx].members.push((capsule, drift));
            continue;
        }
        let scope = primary_anchor_scope(&capsule);
        let title_vec = embed_text(&capsule.title);
        let (pos_targets, neg_targets) = split_polarity_targets(&capsule.title);
        let numeric_tokens = extract_numeric_tokens(&capsule.title);

        let matched_idx = clusters.iter().position(|cluster| {
            if cluster.kind != capsule.kind || cluster.anchor_scope != scope {
                return false;
            }
            // Fast O(256) dot-product filter first, followed by zero-allocation precomputed guards.
            if cosine_similarity(&cluster.title_vec, &title_vec) < SEMANTIC_DEDUPE_THRESHOLD {
                return false;
            }
            let polarity_conflict = !cluster.neg_targets.is_disjoint(&pos_targets)
                || !neg_targets.is_disjoint(&cluster.pos_targets);
            if polarity_conflict {
                return false;
            }
            let numeric_conflict = !cluster.numeric_tokens.is_empty()
                && !numeric_tokens.is_empty()
                && cluster.numeric_tokens != numeric_tokens;
            !numeric_conflict
        });

        if let Some(idx) = matched_idx {
            clusters[idx].members.push((capsule, drift));
        } else {
            let idx = clusters.len();
            exact_index.insert(fp, idx);
            let kind = capsule.kind;
            clusters.push(ClusterSeed {
                anchor_scope: scope,
                kind,
                title_vec,
                pos_targets,
                neg_targets,
                numeric_tokens,
                members: vec![(capsule, drift)],
            });
        }
    }

    clusters.into_iter().map(|c| c.members).collect()
}

fn primary_anchor_scope(capsule: &MemoryCapsule) -> Option<(String, Option<String>)> {
    capsule
        .anchors
        .first()
        .map(|a| (a.file_path.clone(), a.symbol_fqn.clone()))
}

/// Extracts alphanumeric tokens containing digits (e.g. port numbers `5432` vs `5433`, versions
/// `v1` vs `v2`, or numbered invariants `#01` vs `#02`) so semantic deduplication never merges
/// distinct numeric identifiers.
fn extract_numeric_tokens(text: &str) -> HashSet<String> {
    text.split(|c: char| !c.is_ascii_alphanumeric())
        .filter(|tok| !tok.is_empty() && tok.chars().any(|c| c.is_ascii_digit()))
        .map(str::to_ascii_lowercase)
        .collect()
}

/// Splits title tokens into positive vs. negated targets so direct polarity contradictions
/// (e.g. "Use pnpm" vs "Do not use pnpm") are never collapsed during semantic deduplication.
fn split_polarity_targets(text: &str) -> (HashSet<String>, HashSet<String>) {
    let stems = tokenize_and_stem(text);
    let mut positive = HashSet::new();
    let mut negated = HashSet::new();
    let mut neg_window = 0usize;

    for stem in stems {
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
            negated.insert(stem);
            neg_window -= 1;
        } else {
            positive.insert(stem);
        }
    }
    (positive, negated)
}

/// Deterministically rewrites `.vigill/constitution/auto_invariants.md` so drifted/archived entries self-heal.
fn sync_auto_constitution(
    workspace: &Path,
    invariants: &[(MemoryCapsule, usize, usize)],
) -> Result<()> {
    let dir = workspace.join(".vigill").join("constitution");
    let path = dir.join("auto_invariants.md");

    if invariants.is_empty() {
        if path.exists() {
            fs::remove_file(&path)?;
        }
        return Ok(());
    }

    fs::create_dir_all(&dir)?;
    let mut buf = String::with_capacity(1024);
    let _ = writeln!(
        buf,
        "# Auto-Promoted Verified Invariants (Managed by Vigill Steward — Max {MAX_AUTO_INVARIANTS})\n\n> Automatically promoted via T1 execution verification + multi-harness consensus + live AST green check. Stale or orphaned entries are automatically pruned.\n"
    );
    for (capsule, harnesses, count) in invariants {
        let title = InjectionSanitizer::sanitize_for_framing(
            &capsule.title,
            TrustTier::T1VerifiedExecution,
        );
        let body =
            InjectionSanitizer::sanitize_for_framing(&capsule.body, TrustTier::T1VerifiedExecution);
        let compact_body = first_sentence(&body, 180);
        let _ = writeln!(
            buf,
            "- **{}** — {} *(capsule `{}`, {} harness(es), {} confirmation(s))*",
            title.trim(),
            compact_body,
            capsule.id.short(),
            harnesses,
            count
        );
    }

    fs::write(&path, buf)?;
    Ok(())
}

fn first_sentence(text: &str, max_chars: usize) -> String {
    let line = text.lines().next().unwrap_or(text).trim();
    let mut out: String = line.chars().take(max_chars).collect();
    if line.chars().count() > max_chars {
        out.push_str("...");
    }
    out
}

const fn drift_priority(d: DriftStatus) -> u8 {
    match d {
        DriftStatus::ValidGreen => 0,
        DriftStatus::Unanchored => 1,
        DriftStatus::DriftedAmber => 2,
        DriftStatus::OrphanedRed => 3,
    }
}

fn semantic_fingerprint(capsule: &MemoryCapsule) -> String {
    let norm_title = normalize_key(&capsule.title);
    if let Some(anchor) = capsule.anchors.first()
        && let Some(sym) = anchor.symbol_fqn.as_deref()
    {
        return format!("{}::{}::{}", anchor.file_path, sym, norm_title);
    }
    norm_title
}

fn normalize_key(text: &str) -> String {
    text.split(|c: char| !c.is_alphanumeric())
        .filter(|tok| !tok.is_empty())
        .map(str::to_ascii_lowercase)
        .collect::<Vec<_>>()
        .join(" ")
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::anchor::build_anchor;
    use crate::ledger::NewCapsule;
    use crate::model::{HarnessKind, HarnessOrigin, MemoryKind};
    use chrono::Duration;
    use tempfile::tempdir;

    #[test]
    fn steward_auto_promotes_t1_consensus_and_self_heals_when_symbol_is_deleted() {
        let store = tempdir().expect("store");
        let work = tempdir().expect("work");
        let file = work.path().join("payments.rs");
        fs::write(&file, "pub fn charge_card() -> bool { true }\n").expect("write");

        let mut ledger = MemoryLedger::open(store.path()).expect("open");
        let repo = RepoId::new("git:github.com/acme/payments").expect("repo");
        let branch = BranchName::new("main").expect("branch");
        let anchor = build_anchor(work.path(), "payments.rs", Some("charge_card")).expect("anchor");

        // Claude Code records T2 observation; Antigravity verifies T1 execution on same symbol.
        ledger
            .append(NewCapsule {
                parent_ids: Vec::new(),
                plane: Plane::Anchored,
                kind: MemoryKind::Fact,
                trust_tier: TrustTier::T2AgentObservation,
                repo_id: repo.clone(),
                branch: branch.clone(),
                title: "Never retry card charge on HTTP timeout".to_owned(),
                body: "Initial note".to_owned(),
                tags: Vec::new(),
                anchors: vec![anchor.clone()],
                origin: HarnessOrigin::new(HarnessKind::ClaudeCode, None, None),
                workstream: None,
            })
            .expect("claude");
        ledger
            .append(NewCapsule {
                parent_ids: Vec::new(),
                plane: Plane::Anchored,
                kind: MemoryKind::Fact,
                trust_tier: TrustTier::T1VerifiedExecution,
                repo_id: repo.clone(),
                branch: branch.clone(),
                title: "Never retry card charge on HTTP timeout!".to_owned(),
                body: "Verified via idempotency suite".to_owned(),
                tags: Vec::new(),
                anchors: vec![anchor],
                origin: HarnessOrigin::new(HarnessKind::Antigravity, None, None),
                workstream: None,
            })
            .expect("agy");

        let r1 = run_steward(&mut ledger, work.path(), &repo, &branch, Utc::now()).expect("run 1");
        assert_eq!(r1.capsules_superseded, 1);
        assert_eq!(r1.active_auto_invariants, 1);
        let const_docs = MemoryLedger::load_constitution(work.path()).expect("const");
        assert_eq!(const_docs.len(), 1);
        assert!(const_docs[0].1.contains("Never retry card charge"));

        // Now delete `charge_card` -> steward automatically archives the orphan AND prunes Constitution!
        fs::write(&file, "pub fn refunded() {}\n").expect("delete symbol");
        let r2 = run_steward(&mut ledger, work.path(), &repo, &branch, Utc::now()).expect("run 2");
        assert_eq!(r2.orphaned_archived, 1);
        assert_eq!(r2.active_auto_invariants, 0);
        assert!(
            MemoryLedger::load_constitution(work.path())
                .expect("const")
                .is_empty()
        );
    }

    #[test]
    fn steward_blocks_t2_and_t3_from_auto_promotion_and_prunes_expired_ttl() {
        let store = tempdir().expect("store");
        let work = tempdir().expect("work");
        let mut ledger = MemoryLedger::open(store.path()).expect("open");
        let repo = RepoId::new("git:github.com/acme/payments").expect("repo");
        let branch = BranchName::new("main").expect("branch");

        // Two harnesses record unverified T2 observations -> MUST NOT auto-promote to Plane 1!
        for harness in [HarnessKind::ClaudeCode, HarnessKind::Codex] {
            ledger
                .append(NewCapsule {
                    parent_ids: Vec::new(),
                    plane: Plane::Anchored,
                    kind: MemoryKind::Preference,
                    trust_tier: TrustTier::T2AgentObservation,
                    repo_id: repo.clone(),
                    branch: branch.clone(),
                    title: "Maybe use tabs".to_owned(),
                    body: "Unverified guess".to_owned(),
                    tags: Vec::new(),
                    anchors: Vec::new(),
                    origin: HarnessOrigin::new(harness, None, None),
                    workstream: None,
                })
                .expect("append");
        }

        let r1 = run_steward(&mut ledger, work.path(), &repo, &branch, Utc::now()).expect("run 1");
        assert_eq!(r1.active_auto_invariants, 0);
        assert_eq!(r1.capsules_superseded, 1);

        // Fast-forward 25 days (> T2 21-day TTL) -> automatically archived so context cannot rot!
        let future = Utc::now() + Duration::days(25);
        let r2 = run_steward(&mut ledger, work.path(), &repo, &branch, future).expect("run 2");
        assert_eq!(r2.decayed_archived, 1);
        assert!(
            ledger
                .list_active(&repo, &branch, false)
                .expect("active")
                .is_empty()
        );
    }

    #[test]
    fn semantic_dedupe_collapses_rephrased_duplicates_but_preserves_contradictions() {
        let store = tempdir().expect("store");
        let work = tempdir().expect("work");
        let mut ledger = MemoryLedger::open(store.path()).expect("open");
        let repo = RepoId::new("git:github.com/acme/mono").expect("repo");
        let branch = BranchName::new("main").expect("branch");

        // Rephrased duplicate across two harnesses -> should collapse into 1 and auto-promote!
        ledger
            .append(NewCapsule {
                parent_ids: Vec::new(),
                plane: Plane::Anchored,
                kind: MemoryKind::Preference,
                trust_tier: TrustTier::T2AgentObservation,
                repo_id: repo.clone(),
                branch: branch.clone(),
                title: "Use pnpm in this monorepo".to_owned(),
                body: "Package manager rule".to_owned(),
                tags: Vec::new(),
                anchors: Vec::new(),
                origin: HarnessOrigin::new(HarnessKind::ClaudeCode, None, None),
                workstream: None,
            })
            .expect("claude");
        ledger
            .append(NewCapsule {
                parent_ids: Vec::new(),
                plane: Plane::Anchored,
                kind: MemoryKind::Preference,
                trust_tier: TrustTier::T1VerifiedExecution,
                repo_id: repo.clone(),
                branch: branch.clone(),
                title: "Always use pnpm, never npm in this monorepo".to_owned(),
                body: "Verified via lockfile check".to_owned(),
                tags: Vec::new(),
                anchors: Vec::new(),
                origin: HarnessOrigin::new(HarnessKind::Codex, None, None),
                workstream: None,
            })
            .expect("codex");

        // Direct polarity contradiction -> MUST NOT be collapsed with the positive rule!
        ledger
            .append(NewCapsule {
                parent_ids: Vec::new(),
                plane: Plane::Anchored,
                kind: MemoryKind::Preference,
                trust_tier: TrustTier::T2AgentObservation,
                repo_id: repo.clone(),
                branch: branch.clone(),
                title: "Do not use pnpm in this monorepo".to_owned(),
                body: "Contradictory observation".to_owned(),
                tags: Vec::new(),
                anchors: Vec::new(),
                origin: HarnessOrigin::new(HarnessKind::Cursor, None, None),
                workstream: None,
            })
            .expect("contradiction");

        let report =
            run_steward(&mut ledger, work.path(), &repo, &branch, Utc::now()).expect("steward");
        assert_eq!(report.capsules_superseded, 1);
        assert_eq!(report.active_auto_invariants, 1);

        let active = ledger.list_active(&repo, &branch, false).expect("active");
        assert_eq!(active.len(), 2);
    }

    #[test]
    fn steward_handles_numeric_conflict_and_long_invariant_truncation() {
        let store = tempdir().expect("store");
        let work = tempdir().expect("work");
        let mut ledger = MemoryLedger::open(store.path()).expect("open");
        let repo = RepoId::new("git:github.com/acme/db").expect("repo");
        let branch = BranchName::new("main").expect("branch");

        // Numeric conflict: port 5432 vs port 5433 MUST NOT collapse
        for port in ["5432", "5433"] {
            ledger
                .append(NewCapsule {
                    parent_ids: Vec::new(),
                    plane: Plane::Anchored,
                    kind: MemoryKind::Fact,
                    trust_tier: TrustTier::T1VerifiedExecution,
                    repo_id: repo.clone(),
                    branch: branch.clone(),
                    title: format!("Postgres listens on port {port}"),
                    body: "Local dev config".to_owned(),
                    tags: Vec::new(),
                    anchors: Vec::new(),
                    origin: HarnessOrigin::new(HarnessKind::ClaudeCode, None, None),
                    workstream: None,
                })
                .expect("port");
        }

        // Trigger long first_sentence ellipsis truncation and drift_priority Unanchored/DriftedAmber
        let file = work.path().join("cfg.rs");
        fs::write(&file, "pub fn init_cfg() -> i32 { 1 }\n").expect("write cfg");
        let anchor = build_anchor(work.path(), "cfg.rs", Some("init_cfg")).expect("anchor");
        fs::write(&file, "pub fn init_cfg() -> i32 { 2 }\n").expect("drift cfg");

        for h in [HarnessKind::ClaudeCode, HarnessKind::Codex] {
            ledger
                .append(NewCapsule {
                    parent_ids: Vec::new(),
                    plane: Plane::Anchored,
                    kind: MemoryKind::Decision,
                    trust_tier: TrustTier::T1VerifiedExecution,
                    repo_id: repo.clone(),
                    branch: branch.clone(),
                    title: "Initialize config deterministically".to_owned(),
                    body: "x".repeat(260),
                    tags: Vec::new(),
                    anchors: vec![anchor.clone()],
                    origin: HarnessOrigin::new(h, None, None),
                    workstream: None,
                })
                .expect("cfg");
        }

        let report =
            run_steward(&mut ledger, work.path(), &repo, &branch, Utc::now()).expect("steward");
        assert!(report.capsules_superseded >= 1);
        assert_eq!(drift_priority(DriftStatus::ValidGreen), 0);
        assert_eq!(drift_priority(DriftStatus::Unanchored), 1);
        assert_eq!(drift_priority(DriftStatus::DriftedAmber), 2);
        assert_eq!(drift_priority(DriftStatus::OrphanedRed), 3);
        let truncated = first_sentence(&"a".repeat(220), 50);
        assert!(truncated.ends_with("..."));
        assert_eq!(
            ledger
                .list_active(&repo, &branch, false)
                .expect("list")
                .iter()
                .filter(|c| c.title.contains("Postgres listens"))
                .count(),
            2
        );
    }
}
