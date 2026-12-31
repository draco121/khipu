#![doc = include_str!("../README.md")]

pub mod anchor;
pub mod brain;
pub mod bridge;
pub mod cloud;
pub mod daemon;
pub mod dream;
mod dream_bucket;
pub mod embed;
pub mod error;
pub mod federation;
pub mod graph;
pub mod hydrate;
pub mod ledger;
pub mod mcp;
pub mod model;
pub mod neural;
pub mod presence;
pub mod sanitize;
pub mod security;
pub mod steward;
pub mod sync;
pub mod tap;
pub mod tui;
pub mod update;
pub mod watch;

pub use anchor::{
    GitCommitSummary, RepoContext, build_anchor, detect_repo_context, list_local_branches,
    list_merged_branches, recent_commits_since, verify_anchor, verify_anchors,
};
pub use brain::{
    BrainFileRecord, BrainKind, BrainMap, BrainNote, BrainNoteSummary, BrainRebuildReport,
    BrainSearchHit, BrainSearchResponse, BrainStore, BrainTelemetryCounts, COLD_IDLE_DAYS,
    EPISODIC_COLD_IDLE_DAYS, EPISODIC_PROCESSED_COLD_IDLE_DAYS, EvolveNoteInput, FindQuery,
    HintIndexEntry, HintNeighborhood, INBOX_COLD_IDLE_DAYS, JitMaintainReport,
    LATENT_COLD_IDLE_DAYS, LinkScope, MAX_HINTS_YAML_BYTES, MAX_INDEX_YAML_BYTES, MAX_NOTE_LABELS,
    MAX_NOTE_LINKS, MAX_OPEN_TO_HINTS, MemoryQuotaInfo, NoteOrigin, NoteSource, NoteStatus,
    OpenedNote, OutdatedLink, STARTER_MAX_ACTIVE_MEMORIES, SaveNoteInput, SaveOutcome, SaveReport,
    ScopedLink, SyncApplyOutcome, TEMPORAL_EXPIRED_GRACE_DAYS, TemporalState, UPGRADE_PRICING_URL,
    opaque_cloud_file_id, parse_brain_note, serialize_brain_note,
};
pub use bridge::{
    BridgeConfig, BridgeHandle, DEFAULT_BRIDGE_PORT, bridge_token_path,
    load_or_create_bridge_token, start_bridge_server,
};
pub use cloud::{
    AdkResolution, BrainDeviceAuthResponse, CliCallbackCode, CliHandoffPayload, CloudAccountInfo,
    CloudAuthSession, CloudPeerDevice, CloudSessionHealth, CloudVaultSummary, CloudVaultsResponse,
    EnsureAdkRequest, LoopbackAuthCallback, SIGN_IN_URL, VaultAttachResponse,
    ZeroPlaintextTelemetry, attach_device_to_vault, authenticate_via_browser,
    build_browser_auth_url, check_brain_session_health, check_cloud_session_health,
    claim_cloud_dream_lease, clear_cloud_session, cloud_pull, cloud_pull_brain,
    cloud_pull_with_timeout, cloud_push, cloud_push_brain, cloud_push_with_timeout, cloud_sync,
    cloud_sync_brain, collect_brain_telemetry, collect_zero_plaintext_telemetry,
    create_cloud_vault, current_platform_label, delete_cloud_vault, deregister_cloud_device,
    ensure_local_adk, exchange_cli_handoff_code, fetch_cloud_account, fetch_cloud_vaults,
    has_cloud_session, load_cloud_session, login_via_browser, open_browser_url,
    plan_allows_cloud_sync, register_device_after_handoff, require_cloud_session,
    save_cloud_session, send_brain_heartbeat, send_cloud_heartbeat, spawn_background_brain_push,
    spawn_background_cloud_push, try_fast_brain_pull, try_fast_cloud_pull,
    validate_cloud_server_url, write_vault_at_rest_snapshot,
};
pub use daemon::{
    DaemonActivation, DaemonPlatform, DaemonReport, activate_daemon, daemon_service_path,
    daemon_status, deactivate_daemon, install_daemon, render_daemon_unit, uninstall_daemon,
};
pub use dream::{
    AutomaticDream, ByokProvider, DreamArchiveItem, DreamConfig, DreamContradiction, DreamDistill,
    DreamEvolveOp, DreamLink, DreamMode, DreamModelInfo, DreamNodeOp, DreamOptions, DreamPlan,
    DreamRejectedClaim, DreamReport, DreamRunRecord, DreamSchedule, DreamState, DreamSynthesis,
    DreamTypedLink, apply_brain_dream_plan, apply_brain_dream_plan_v2, automatic_dream_due,
    curated_byok_models, default_managed_models, dream_config_path, dream_state_path,
    extract_json_plan, list_dream_models, load_dream_config, load_dream_state,
    maybe_run_idle_dream, maybe_run_inbox_micro_dream, maybe_run_periodic_dream, run_brain_dream,
    run_dream, run_dream_for_repo, save_dream_config, save_dream_state,
    spawn_background_inbox_micro_dream, spawn_background_periodic_dream, sync_cloud_dream_config,
};
pub use embed::{EMBEDDING_DIMS, Embedding, cosine_similarity, embed_text, tokenize_and_stem};
pub use error::{Result, VigillError};
pub use federation::{
    FederatedServerConfig, FederationConfig, load_federation_config, query_external_federation,
    query_federated_server, recall_federated,
};
pub use graph::{
    GraphBuildOutput, GraphNodeInput, MAX_NOTE_ENTITIES, QueryRoute, classify_query_route,
    compute_graph_modified_vectors, extract_entities,
};
pub use hydrate::{HydrateOptions, HydrationPack, compile_hydration};
pub use ledger::{
    BranchReconcileReport, LedgerTelemetryCounts, MemoryLedger, NewCapsule, RecallQuery,
    parse_temporal_query, rrf_fuse,
};
pub use model::{
    BranchName, BriefItem, BriefRepoSummary, BriefTopicSummary, BriefTotals, BriefWorkstream,
    CapsuleId, CapsuleLineage, CodeAnchor, CompactFullCapsule, CompactRecallHit, DeadEnd,
    DirtyEditIntent, DriftStatus, HarnessKind, HarnessOrigin, LineageNode, MemoryCapsule,
    MemoryKind, MemoryTemperature, PlanStep, PlanStepStatus, Plane, RecallHit, RenderProfile,
    RepoId, SessionBrief, TemporalWindow, TimelineEntry, TrustTier, WorkstreamState,
};
pub use neural::{
    ADAPTER_FILE, AbstentionHead, DEFAULT_NEURAL_MODEL_NAME, EMBEDDER_CONFIG_FILE, Embedder,
    EmbedderConfig, HASH_MODEL_ID, LookupFusionWeights, MODEL_PRESETS, MemoryLookupAdapter,
    Model2VecEmbedder, ModelPreset, cosine_similarity_slice, download_model_preset,
    l2_normalize_slice, load_embedder_config, model_dir_for, save_embedder_config,
    update_adapter_from_feedback,
};
pub use presence::{
    PresenceSnapshot, StatuslineFormat, collect_brain_presence_snapshot, collect_presence_snapshot,
    format_statusline, render_impact_report, render_top_frame, send_desktop_notification,
};
pub use sanitize::{SanitizedEpisode, SanitizedTurn, TurnRole, sanitize_transcript_lines};
pub use security::{
    ACCOUNT_ADK_FILE, AccountDataKey, AuditEvent, CustomDlpRule, DlpPolicy, InjectionSanitizer,
    OperatorKey, PQC_ALGORITHM, PqcAtRestEnvelope, PqcKemWrap, PqcKeyPair, PqcWrappedAdk,
    ScrubReport, SecretScrubber, SecretWrappedAdk, TaintFirewall, TeamKeyring, TeamMemberKey,
    TeamRole, append_audit_event, compute_machine_id_hash, decrypt_at_rest_pqc,
    encrypt_at_rest_pqc, fingerprint_ed25519_bytes, parse_ed25519_pubkey, parse_x25519_pubkey,
};
pub use steward::{MAX_AUTO_INVARIANTS, StewardReport, run_steward};
pub use sync::{
    EncryptedBrainFile, EncryptedBundle, PqcPeerPublicKey, PqcWrappedRecipientKey,
    RemoteSyncReport, TeamEncryptedBundle, WrappedRecipientKey, brain_remote_pull,
    brain_remote_push, brain_remote_sync, decrypt_and_verify_brain_file, encrypt_brain_file,
    remote_pull, remote_push, remote_sync, team_remote_pull, team_remote_push, team_remote_sync,
};
pub use tap::{
    HarnessSetupEntry, HarnessUninstallReport, RepoUninstallReport, TapSummary,
    auto_tap_known_harnesses, auto_tap_machine_wide, auto_tap_under_home, auto_track_git_progress,
    detect_installed_harnesses, detect_registered_harnesses, detect_repo_vigill_artifacts,
    ingest_transcript_jsonl, ingest_transcript_to_brain, install_git_hooks,
    install_harness_pointer, known_transcript_dirs, project_active_handoff, setup_harnesses,
    uninstall_git_hooks, uninstall_harness_pointer, uninstall_harnesses, uninstall_repo_artifacts,
};
pub use update::{
    CURRENT_VERSION, DEFAULT_RELEASE_BASE_URL, UPDATE_CHECK_INTERVAL_SECS, UPDATE_STATE_FILE,
    UpdateCheckResult, UpdateInstallOptions, UpdateInstallReport, UpdateState, auto_update_enabled,
    cached_available_update, check_for_update, install_update, is_newer_version, load_update_state,
    maybe_run_background_ota_update, parse_semver, resolve_release_base_url, save_update_state,
    set_auto_update_enabled, should_check_for_update, validate_release_tag,
};
pub use watch::{WatchOptions, WatchSummary, run_watch};

use chrono::Utc;
use std::path::{Path, PathBuf};

/// Summary returned by [`auto_sync_workspace`].
#[derive(Debug, Clone)]
pub struct SyncReport {
    /// Detected Git repository topology.
    pub repo: RepoContext,
    /// Incremental transcript auto-tapping statistics.
    pub tapped: TapSummary,
    /// Autonomous anti-rot steward maintenance statistics.
    pub steward: StewardReport,
    /// Path to the freshly projected `.vigill/active_handoff.md`.
    pub handoff_path: PathBuf,
    /// Compiled cache-stratified hydration pack.
    pub pack: HydrationPack,
}

/// Runs a complete zero-human autonomous sync cycle for `workspace`:
///
/// 1. Detects repository & branch topology.
/// 2. Incrementally taps unread transcripts from local harnesses (Claude Code, Codex, Antigravity, Gemini CLI).
/// 3. Runs [`run_steward`] (Git branch merge/delete reconciliation, AST orphan eviction, TTL decay pruning,
///    cross-harness dedupe, and self-healing Plane 1 Constitution update).
/// 4. Projects the bounded `.vigill/active_handoff.md`.
///
/// # Errors
///
/// Returns [`VigillError`] on ledger, Git, or filesystem failures.
pub fn auto_sync_workspace(
    ledger: &mut MemoryLedger,
    workspace: &Path,
    profile: RenderProfile,
) -> Result<SyncReport> {
    let home = dirs::home_dir();
    auto_sync_workspace_under_home(ledger, home.as_deref(), workspace, profile)
}

/// Same as [`auto_sync_workspace`] with an explicit `home` directory override for deterministic testing.
///
/// # Errors
///
/// Returns [`VigillError`] on ledger, Git, or filesystem failures.
pub fn auto_sync_workspace_under_home(
    ledger: &mut MemoryLedger,
    home: Option<&Path>,
    workspace: &Path,
    profile: RenderProfile,
) -> Result<SyncReport> {
    let repo = detect_repo_context(workspace)?;
    let _ = auto_track_git_progress(ledger, workspace, &repo.repo_id, &repo.branch)?;
    let tapped = match home {
        Some(h) => auto_tap_under_home(ledger, h, workspace, &repo.repo_id, &repo.branch)?,
        None => TapSummary::default(),
    };
    let steward = run_steward(ledger, workspace, &repo.repo_id, &repo.branch, Utc::now())?;
    let (handoff_path, pack) = project_active_handoff(ledger, workspace, &repo, profile, None)?;
    Ok(SyncReport {
        repo,
        tapped,
        steward,
        handoff_path,
        pack,
    })
}
