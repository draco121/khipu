//! Minimal zero-touch CLI entrypoint for Vigill (`vigill`).

use anyhow::{Context, Result};
use chrono::Utc;
use clap::{CommandFactory, Parser, Subcommand};
use std::io::{self, IsTerminal, Write};
use std::path::{Path, PathBuf};
use std::str::FromStr;
use std::time::Duration;
use tracing_subscriber::EnvFilter;
use vigill::tui::{Spinner, VaultSelection, play_logo_intro, prompt_vault_choice, run_semi_tui};
use vigill::{
    BridgeConfig, ByokProvider, CloudAuthSession, CloudSessionHealth, DEFAULT_BRIDGE_PORT,
    DaemonPlatform, DeadEnd, DirtyEditIntent, DlpPolicy, DreamMode, DreamOptions, HarnessKind,
    HarnessOrigin, HydrateOptions, MemoryKind, MemoryLedger, NewCapsule, PQC_ALGORITHM, PlanStep,
    PlanStepStatus, Plane, RecallQuery, RenderProfile, StatuslineFormat, TeamRole, TrustTier,
    WatchOptions, WorkstreamState, activate_daemon, attach_device_to_vault,
    authenticate_via_browser, auto_sync_workspace, auto_track_git_progress, build_anchor,
    check_cloud_session_health, clear_cloud_session, cloud_pull, cloud_push, cloud_sync,
    collect_presence_snapshot, compile_hydration, create_cloud_vault, current_platform_label,
    daemon_service_path, daemon_status, deactivate_daemon, delete_cloud_vault,
    detect_installed_harnesses, detect_repo_context, detect_repo_vigill_artifacts,
    fetch_cloud_account, fetch_cloud_vaults, format_statusline, ingest_transcript_jsonl,
    install_daemon, install_git_hooks, install_harness_pointer, known_transcript_dirs,
    list_dream_models, load_cloud_session, load_dream_config, load_dream_state,
    load_or_create_bridge_token, login_with_password_vault, mcp, project_active_handoff,
    register_with_password_vault, remote_pull, remote_push, remote_sync, render_impact_report,
    render_top_frame, run_dream, run_steward, run_watch, save_cloud_session, save_dream_config,
    send_cloud_heartbeat, setup_harnesses, start_bridge_server, team_remote_sync, uninstall_daemon,
    uninstall_harnesses, uninstall_repo_artifacts, verify_anchors,
};

#[derive(Debug, Parser)]
#[command(
    name = "vigill",
    version,
    about = "Zero-touch, Git- and AST-anchored, anti-rot cross-vendor shared memory plane for AI agent harnesses"
)]
struct Cli {
    /// Override the Vigill store directory (defaults to `~/.vigill` or `$KHIPU_HOME`).
    #[arg(long, env = "VIGILL_HOME", global = true)]
    store: Option<PathBuf>,

    /// Workspace directory to operate on (defaults to current working directory).
    #[arg(long, short = 'w', global = true)]
    workspace: Option<PathBuf>,

    #[command(subcommand)]
    command: Option<Command>,
}

#[derive(Debug, Subcommand)]
enum VaultsCommand {
    /// List encrypted vaults and show which vault is bound to this device.
    List,
    /// Create a new encrypted vault (Free: 1 vault max; Pro/Team: multi-vault).
    Create {
        /// Display name for the new vault.
        name: String,
    },
    /// Attach this machine (1:1) to an existing vault by ID or name.
    Switch {
        /// Vault ID (`vlt_...`) or name.
        target: String,
    },
    /// Delete a cloud vault and its encrypted cloud backups (cannot delete your last vault).
    Delete {
        /// Vault ID (`vlt_...`) or name.
        target: String,
        /// Skip the interactive confirmation prompt.
        #[arg(long, short = 'y')]
        yes: bool,
    },
}

#[derive(Debug, Subcommand)]
enum Command {
    /// One-time setup: installs `AGENTS.md` pointer, Git auto-sync hooks, and initial `.vigill/active_handoff.md`.
    Init,

    /// Auto-detect installed agent harnesses, register `vigill mcp`, and connect this device to Vigill Cloud.
    Setup {
        /// Optional explicit harnesses to register (e.g. `claude-code`, `codex`, `antigravity`, `cursor`, `opencode`).
        #[arg(long = "harness")]
        harnesses: Vec<String>,
        /// Command binary name or path registered in each harness config.
        #[arg(long, default_value = "vigill")]
        command: String,
        /// Override home directory (defaults to OS home directory).
        #[arg(long)]
        home: Option<PathBuf>,
        /// Base URL of your Vigill Cloud service (e.g. `https://vigill.dev`).
        #[arg(long, env = "VIGILL_CLOUD_URL", default_value = "https://vigill.dev")]
        server: String,
        /// Friendly device name displayed in the Vigill Cloud dashboard.
        #[arg(long)]
        device_name: Option<String>,
        /// Vigill Cloud email for direct terminal login/signup (auto-registers this device).
        #[arg(long)]
        email: Option<String>,
        /// Read password from stdin instead of prompting interactively.
        #[arg(long)]
        password_stdin: bool,
        /// Sign in with email and password in the terminal instead of opening a browser.
        #[arg(long)]
        direct: bool,
        /// Create a new Vigill Cloud account and register this device.
        #[arg(long)]
        signup: bool,
        /// Accept the Terms of Service and Privacy Policy (required for non-interactive `--signup`).
        #[arg(long)]
        accept_terms: bool,
        /// Optional display name used with `--signup`.
        #[arg(long)]
        name: Option<String>,
        /// Explicitly run Vigill Cloud sign-in even if stdin is non-interactive.
        #[arg(long)]
        login: bool,
        /// Skip Vigill Cloud sign-in and configure local harnesses only.
        #[arg(long)]
        local_only: bool,
        /// Print the browser sign-in URL without launching a browser window.
        #[arg(long)]
        no_browser: bool,
        /// Switch to a different Vigill Cloud account if already signed in.
        #[arg(long)]
        switch_account: bool,
        /// Maximum seconds to wait for browser sign-in.
        #[arg(long, default_value_t = 300)]
        timeout_secs: u64,
        /// Accept recommended wizard defaults without interactive prompts.
        #[arg(long, short = 'y')]
        yes: bool,
        /// Skip repository `AGENTS.md` and Git auto-sync hook initialization.
        #[arg(long)]
        skip_init: bool,
        /// Skip background auto-sync daemon installation and startup.
        #[arg(long)]
        skip_daemon: bool,
        /// Skip the initial automatic cloud sync pass.
        #[arg(long)]
        skip_sync: bool,
        /// Existing vault ID or name to attach this device to.
        #[arg(long)]
        vault: Option<String>,
        /// Create a new vault and attach this device to it (Pro/Team for >1 vault).
        #[arg(long)]
        new_vault: Option<String>,
    },

    /// Run one zero-touch autonomous sync cycle (auto-tap, branch reconcile, anti-rot prune, project handoff).
    Sync {
        /// Target hydration profile (`claude`, `codex`, `gemini`, `plain`).
        #[arg(long, default_value = "plain")]
        profile: String,
    },

    /// Event-driven OS-native background watcher (`inotify`/`kqueue`) that syncs transcripts, Git refs, and anti-rot hygiene.
    Watch {
        /// Fallback periodic safety tick in seconds when no filesystem events occur.
        #[arg(long, default_value_t = 30)]
        interval: u64,
        /// Debounce window in milliseconds to coalesce rapid file saves.
        #[arg(long, default_value_t = 250)]
        debounce_ms: u64,
        /// Optional maximum cycles before exiting (`0` = run indefinitely).
        #[arg(long, default_value_t = 0)]
        max_cycles: u64,
        /// Optional home directory override for transcript discovery.
        #[arg(long)]
        home: Option<PathBuf>,
        /// Loopback port (`127.0.0.1`) for the local companion bridge (`0` disables).
        #[arg(long, default_value_t = DEFAULT_BRIDGE_PORT)]
        bridge_port: u16,
        /// Disable high-signal OS desktop notifications.
        #[arg(long)]
        no_notify: bool,
    },

    /// Emit a fast one-line status segment for Claude Code, Starship, tmux, `SwiftBar`, or Waybar.
    Statusline {
        /// Output format (`plain`, `ansi`, or `json`).
        #[arg(long, default_value = "plain")]
        format: String,
        /// Local companion bridge port to probe.
        #[arg(long, default_value_t = DEFAULT_BRIDGE_PORT)]
        bridge_port: u16,
    },

    /// Print a concise local value digest (memories, dead ends guarded, AST health, secrets scrubbed).
    Impact {
        /// Emit structured JSON output.
        #[arg(long)]
        json: bool,
        /// Local companion bridge port to probe.
        #[arg(long, default_value_t = DEFAULT_BRIDGE_PORT)]
        bridge_port: u16,
    },

    /// Display a live terminal instrument monitor of local Vigill activity and AST health.
    Top {
        /// Refresh interval in milliseconds.
        #[arg(long, default_value_t = 1000)]
        interval_ms: u64,
        /// Print a single frame and exit immediately.
        #[arg(long)]
        once: bool,
        /// Local companion bridge port to probe.
        #[arg(long, default_value_t = DEFAULT_BRIDGE_PORT)]
        bridge_port: u16,
    },

    /// Start the local companion loopback UI/API (`127.0.0.1`) to browse memories with zero cloud plaintext.
    Ui {
        /// Loopback port on `127.0.0.1`.
        #[arg(long, default_value_t = DEFAULT_BRIDGE_PORT)]
        port: u16,
        /// Print the local bridge token and exit immediately.
        #[arg(long)]
        print_token: bool,
        /// Optional path to built `cloud/dist` static files for offline console hosting.
        #[arg(long)]
        static_dir: Option<PathBuf>,
        /// Do not print browser auto-open hint / skip opening a browser.
        #[arg(long)]
        no_open: bool,
    },

    /// Start the autonomous JSON-RPC 2.0 MCP server over stdio.
    Mcp,

    /// Save a Plane 2 anchored fact, decision, procedure, or preference (auto-runs steward & handoff projection).
    Remember {
        /// Short L0 index summary.
        #[arg(long, short = 't')]
        title: String,
        /// Full L2 memory payload.
        #[arg(long, short = 'b')]
        body: String,
        /// Semantic kind (`fact`, `decision`, `procedure`, `preference`, `dead_end`).
        #[arg(long, default_value = "fact")]
        kind: String,
        /// Trust tier (`t0`, `t1`, `t2`, `t3`).
        #[arg(long, default_value = "t2")]
        trust: String,
        /// Optional repository-relative file path to anchor against.
        #[arg(long)]
        file: Option<String>,
        /// Optional Tree-sitter AST symbol name inside `--file`.
        #[arg(long)]
        symbol: Option<String>,
        /// Originating harness (`claude-code`, `antigravity`, `codex`, `cursor`, `copilot`, `gemini-cli`, `opencode`).
        #[arg(long, default_value = "generic")]
        harness: String,
        /// Comma-separated tags.
        #[arg(long, value_delimiter = ',')]
        tags: Vec<String>,
    },

    /// Record a T1 Negative Memory (tried approach + failure evidence) so future harnesses never repeat it.
    DeadEnd {
        /// What approach was attempted.
        #[arg(long)]
        attempt: String,
        /// Concrete failure evidence (error message, test output, regression).
        #[arg(long)]
        evidence: String,
        /// Optional repository-relative file path to anchor against.
        #[arg(long)]
        file: Option<String>,
        /// Optional Tree-sitter AST symbol name.
        #[arg(long)]
        symbol: Option<String>,
        /// Originating harness.
        #[arg(long, default_value = "generic")]
        harness: String,
    },

    /// Save a Plane 3 live Workstream Handoff Capsule (auto-supersedes prior checkpoint & refreshes handoff).
    Checkpoint {
        /// Active workstream objective.
        #[arg(long)]
        objective: String,
        /// Plan steps formatted as `id:status:summary` (repeatable).
        #[arg(long = "step")]
        steps: Vec<String>,
        /// Dead-ends formatted as `attempt::evidence` (repeatable).
        #[arg(long = "dead-end")]
        dead_ends: Vec<String>,
        /// Dirty edit intents formatted as `path::intent` (repeatable).
        #[arg(long = "dirty")]
        dirty_edits: Vec<String>,
        /// Open ambiguities for the next agent (repeatable).
        #[arg(long = "question")]
        questions: Vec<String>,
        /// Outgoing harness name.
        #[arg(long, default_value = "generic")]
        harness: String,
        /// Optional model identifier.
        #[arg(long)]
        model: Option<String>,
    },

    /// Compile and emit a cache-stratified handoff brief for a target harness (auto-runs sync first).
    Hop {
        /// Target render profile (`claude`, `codex`, `gemini`, `plain`).
        #[arg(long, default_value = "plain")]
        to: String,
        /// Optional focus query for Band B JIT recall.
        #[arg(long)]
        query: Option<String>,
        /// Print only Band A (`prefix`) or Band B (`delta`), or both by default.
        #[arg(long)]
        band: Option<String>,
    },

    /// Recall branch-scoped, AST-verified, decay-weighted memories matching a query (with lossless Cold archive fallback).
    Recall {
        /// Search keywords (empty lists recent active memories).
        #[arg(default_value = "")]
        query: String,
        /// Maximum hits to return.
        #[arg(long, short = 'n', default_value_t = 8)]
        limit: usize,
        /// Include orphaned (deleted-symbol) historical memories.
        #[arg(long)]
        include_orphaned: bool,
        /// Include non-`T3` preferences/procedures from other repositories.
        #[arg(long)]
        cross_repo: bool,
        /// Search across all local workspaces (blocking `T3` untrusted notes).
        #[arg(long)]
        all_repos: bool,
        /// Explicitly include all Cold archive entries (including manually pruned items).
        #[arg(long)]
        archive: bool,
        /// Fuse read-only `T3` results from external stdio MCP servers listed in `federation.json`.
        #[arg(long)]
        federate: bool,
    },

    /// Display the compact Level 0 session brief (latest workstream, milestones, cross-time topic map).
    Brief {
        /// Emit structured JSON output.
        #[arg(long)]
        json: bool,
    },

    /// Inspect a capsule verbatim (Level 2) with its AST anchors and causal history chain.
    Inspect {
        /// Full capsule ID (`blake3:...`) or short hex prefix.
        id: String,
        /// Emit structured JSON output.
        #[arg(long)]
        json: bool,
    },

    /// Show chronological progress & decision history across active and superseded workstreams.
    Timeline {
        /// Optional trailing window in days (e.g. `90`).
        #[arg(long)]
        days: Option<i64>,
        /// Maximum entries to return.
        #[arg(long, short = 'n', default_value_t = 20)]
        limit: usize,
        /// Show timeline across all local workspaces (excluding `T3`).
        #[arg(long)]
        all_repos: bool,
        /// Emit structured JSON output.
        #[arg(long)]
        json: bool,
    },

    /// Run zero-LLM Git + Tree-sitter AST drift verification across active repo capsules.
    Verify,

    /// Incrementally ingest a specific harness transcript JSONL file (cursor-tracked, zero duplicates).
    Tap {
        /// Path to the JSONL transcript file.
        transcript: PathBuf,
        /// Source harness (`claude-code`, `codex`, `antigravity`, etc.).
        #[arg(long, default_value = "generic")]
        harness: String,
    },

    /// Rebuild the disposable SQLite FTS5 + semantic vector index from `ledger.jsonl` and verify all hashes/signatures.
    Rebuild,

    /// End-to-end encrypted (`XChaCha20-Poly1305`) multi-device Merkle-CRDT sync over Vigill Cloud (`https://...`), a local dir, or Git repo.
    Remote {
        #[command(subcommand)]
        action: RemoteCommand,
    },

    /// Sign in to Vigill Cloud and automatically register this device (one-click browser or direct email/password).
    Login {
        /// Base URL of your Vigill Cloud service (e.g. `https://vigill.dev`).
        #[arg(long, env = "VIGILL_CLOUD_URL", default_value = "https://vigill.dev")]
        server: String,
        /// Friendly device name displayed in the Vigill Cloud dashboard.
        #[arg(long)]
        device_name: Option<String>,
        /// Maximum seconds to wait for browser sign-in.
        #[arg(long, default_value_t = 300)]
        timeout_secs: u64,
        /// Vigill Cloud email for direct terminal login/signup (no browser needed).
        #[arg(long)]
        email: Option<String>,
        /// Read password from stdin instead of prompting interactively.
        #[arg(long)]
        password_stdin: bool,
        /// Prompt for email and password in the terminal instead of opening a browser.
        #[arg(long)]
        direct: bool,
        /// Create a new Vigill Cloud account and register this device.
        #[arg(long)]
        signup: bool,
        /// Accept the Terms of Service and Privacy Policy (required for non-interactive `--signup`).
        #[arg(long)]
        accept_terms: bool,
        /// Optional display name used with `--signup`.
        #[arg(long)]
        name: Option<String>,
        /// Print the browser sign-in URL without launching a browser window.
        #[arg(long)]
        no_browser: bool,
        /// Switch to a different Vigill Cloud account if already signed in.
        #[arg(long)]
        switch_account: bool,
        /// Existing vault ID or name to attach this device to.
        #[arg(long)]
        vault: Option<String>,
        /// Create a new vault and attach this device to it (Pro/Team for >1 vault).
        #[arg(long)]
        new_vault: Option<String>,
    },

    /// Manage post-quantum encrypted vaults (`list`, `create`, `switch`, `delete`).
    Vaults {
        #[command(subcommand)]
        action: VaultsCommand,
    },

    /// Open the interactive inline semi-TUI command deck.
    Tui,

    /// Clear local Vigill Cloud authentication tokens (local memory ledger is never touched).
    Logout,

    /// Display local operator key fingerprint and active Vigill Cloud account/quota status.
    Whoami,

    /// Install, inspect, or remove the OS-native auto-start background watcher (`systemd`/`launchd`).
    Daemon {
        #[command(subcommand)]
        action: DaemonCommand,
    },

    /// Manage multi-signer team keyrings and X25519 envelope-encrypted shared repository vaults.
    Team {
        #[command(subcommand)]
        action: TeamCommand,
    },

    /// Sleep-time memory consolidation (`local`, `acp`, `managed`, or `byok`) with model picker.
    Dream {
        #[command(subcommand)]
        action: DreamCommand,
    },

    /// Archive an active memory capsule by full ID or unique short prefix (refreshes handoff).
    Forget {
        /// Full capsule ID (`blake3:...`) or short hex prefix.
        id: String,
        /// Optional archival reason recorded in the ledger.
        #[arg(long, default_value = "pruned")]
        reason: String,
    },

    /// Uninstall Vigill from this machine (stops daemon, unregisters AI tools, optionally removes data & binaries).
    Uninstall {
        /// Override home directory (defaults to OS home directory).
        #[arg(long)]
        home: Option<PathBuf>,
        /// Skip interactive confirmation prompts and remove all selected components.
        #[arg(long, short = 'y')]
        yes: bool,
        /// Show everything that would be removed without modifying any files or services.
        #[arg(long)]
        dry_run: bool,
        /// Keep the local memory store (`~/.vigill`) including ledger, SQLite cache, and keys.
        #[arg(long)]
        keep_data: bool,
        /// Keep the installed `vigill` / `khipu` CLI binaries.
        #[arg(long)]
        keep_binary: bool,
        /// Also remove Vigill hooks, pointer block, and `.vigill/` from the current workspace repository.
        #[arg(long)]
        clean_repo: bool,
    },
}

#[derive(Debug, Subcommand)]
enum DreamCommand {
    /// Run a Dream consolidation pass on the current repository.
    Run {
        /// Backend override (`local`, `acp`, `managed`, or `byok`).
        #[arg(long)]
        mode: Option<String>,
        /// Model ID override (run `vigill dream models` to list available models).
        #[arg(long)]
        model: Option<String>,
        /// Override ACP command line (e.g. `"agy acp --stdio"`).
        #[arg(long)]
        acp_command: Option<String>,
        /// Preview the consolidation plan without mutating the ledger.
        #[arg(long)]
        dry_run: bool,
        /// Ignore cooldown and minimum-new-memory thresholds.
        #[arg(long)]
        force: bool,
        /// Emit structured JSON output.
        #[arg(long)]
        json: bool,
    },
    /// View or update local Dream settings in `<store_dir>/dream.json` (mode `0600`).
    Config {
        /// Backend mode (`local`, `acp`, `managed`, or `byok`).
        #[arg(long)]
        mode: Option<String>,
        /// Default model ID.
        #[arg(long)]
        model: Option<String>,
        /// ACP agent preset (`agy`, `claude`, `codex`).
        #[arg(long)]
        acp_agent: Option<String>,
        /// Explicit ACP command line (e.g. `"agy acp --stdio"`).
        #[arg(long)]
        acp_command: Option<String>,
        /// BYOK provider (`openai`, `anthropic`, `gemini`, `openrouter`, `ollama`, `custom`).
        #[arg(long)]
        provider: Option<String>,
        /// Optional custom base URL for BYOK.
        #[arg(long)]
        base_url: Option<String>,
        /// Local-only API key saved strictly to `dream.json` (`0600`).
        #[arg(long)]
        api_key: Option<String>,
        /// Clear saved local BYOK API key.
        #[arg(long)]
        clear_api_key: bool,
        /// Enable idle background dreaming.
        #[arg(long)]
        enable: bool,
        /// Disable idle background dreaming.
        #[arg(long)]
        disable: bool,
        /// Idle quiet window in minutes before auto-dream triggers.
        #[arg(long)]
        idle_minutes: Option<u64>,
        /// Minimum hours between automatic runs.
        #[arg(long)]
        min_hours: Option<u64>,
        /// Minimum new memories required for automatic runs.
        #[arg(long)]
        min_new: Option<usize>,
    },
    /// List available Dream models across modes (live-probing ACP when requested).
    Models {
        /// Filter to one mode (`local`, `acp`, `managed`, or `byok`).
        #[arg(long)]
        mode: Option<String>,
        /// Override ACP command line for live probing.
        #[arg(long)]
        acp_command: Option<String>,
        /// Emit structured JSON output.
        #[arg(long)]
        json: bool,
    },
    /// Show recent Dream runs and current configuration summary.
    Status {
        /// Emit structured JSON output.
        #[arg(long)]
        json: bool,
    },
}

#[derive(Debug, Subcommand)]
enum TeamCommand {
    /// Print this machine's public Ed25519 verifying key, X25519 public key, and key fingerprint.
    Identity,
    /// Add a trusted teammate's public Ed25519 and X25519 keys to the local team keyring.
    AddMember {
        /// Stable teammate identifier (e.g. email address).
        #[arg(long)]
        id: String,
        /// Teammate display name.
        #[arg(long)]
        name: String,
        /// 64-hex-char Ed25519 verifying key.
        #[arg(long)]
        ed25519: String,
        /// 64-hex-char X25519 public key.
        #[arg(long)]
        x25519: String,
        /// Member role (`owner`, `admin`, or `member`).
        #[arg(long, default_value = "member")]
        role: String,
    },
    /// Revoke a teammate by key fingerprint or member ID (excluded from future envelopes & verification).
    RevokeMember {
        /// Key fingerprint or member ID to revoke.
        target: String,
    },
    /// List all members currently in the local team keyring.
    List,
    /// Two-way zero-knowledge X25519 envelope sync of Plane 1 & Plane 2 repo memory with a shared directory/Git vault.
    Sync {
        /// Shared vault identifier (e.g. `org/acme/payments`).
        #[arg(long)]
        vault: String,
        /// Local directory or Git repository storing `.team.enc.json` envelopes.
        target: PathBuf,
    },
}

#[derive(Debug, Subcommand)]
enum RemoteCommand {
    /// Encrypt and push local ledger events to Vigill Cloud (URL or logged-in default), local dir, or Git repo.
    Push {
        /// Optional sync target (`https://...`, local dir, or omit to use logged-in Vigill Cloud).
        target: Option<String>,
    },
    /// Pull, authenticate, decrypt, and CRDT-merge remote bundles into the local ledger.
    Pull {
        /// Optional sync target (`https://...`, local dir, or omit to use logged-in Vigill Cloud).
        target: Option<String>,
    },
    /// Two-way pull, CRDT-merge, encrypted push, and remote bundle compaction.
    Sync {
        /// Optional sync target (`https://...`, local dir, or omit to use logged-in Vigill Cloud).
        target: Option<String>,
    },
}

#[derive(Debug, Subcommand)]
enum DaemonCommand {
    /// Install the OS auto-start service definition for `vigill watch`.
    Install {
        /// Override home directory where the service file is written.
        #[arg(long)]
        home: Option<PathBuf>,
    },
    /// Remove the OS auto-start service definition.
    Uninstall {
        /// Override home directory.
        #[arg(long)]
        home: Option<PathBuf>,
    },
    /// Show whether the OS background watcher service definition is installed.
    Status {
        /// Override home directory.
        #[arg(long)]
        home: Option<PathBuf>,
    },
}

fn main() -> Result<()> {
    tracing_subscriber::fmt()
        .with_env_filter(
            EnvFilter::try_from_default_env().unwrap_or_else(|_| EnvFilter::new("warn")),
        )
        .with_writer(io::stderr)
        .init();

    let cli = Cli::parse();
    let workspace = match cli.workspace {
        Some(w) => w,
        None => std::env::current_dir().context("failed to determine current directory")?,
    };
    // Handle `uninstall` BEFORE opening MemoryLedger so `--dry-run` is strictly read-only
    // and removing the store directory never races with open SQLite WAL/SHM handles.
    if let Some(Command::Uninstall {
        home,
        yes,
        dry_run,
        keep_data,
        keep_binary,
        clean_repo,
    }) = cli.command
    {
        let home_is_real = home.is_none();
        let home_dir = match home {
            Some(h) => h,
            None => dirs::home_dir().context("could not resolve user home directory")?,
        };
        let effective_store_dir = if let Some(override_store) = cli.store {
            override_store
        } else if !home_is_real {
            home_dir.join(".vigill")
        } else {
            resolve_store_dir(None)?
        };
        return run_uninstall(UninstallArgs {
            home_dir,
            home_is_real,
            store_dir: effective_store_dir,
            workspace,
            yes,
            dry_run,
            keep_data,
            keep_binary,
            clean_repo,
        });
    }

    let store_dir = resolve_store_dir(cli.store)?;
    let mut ledger = MemoryLedger::open(&store_dir)
        .with_context(|| format!("failed to open Vigill store at {}", store_dir.display()))?;

    match cli.command {
        Some(cmd) => run(cmd, &mut ledger, &workspace),
        None => {
            if io::stdin().is_terminal() && io::stdout().is_terminal() {
                Ok(run_semi_tui(&mut ledger, &workspace)?)
            } else {
                Cli::command().print_help()?;
                println!();
                Ok(())
            }
        }
    }
}

fn resolve_store_dir(override_dir: Option<PathBuf>) -> Result<PathBuf> {
    if let Some(dir) = override_dir {
        return Ok(dir);
    }
    if let Some(legacy_env) = std::env::var_os("KHIPU_HOME")
        && !legacy_env.is_empty()
    {
        return Ok(PathBuf::from(legacy_env));
    }
    let home = dirs::home_dir().context("could not resolve user home directory")?;
    let new_dir = home.join(".vigill");
    if new_dir.exists() {
        return Ok(new_dir);
    }
    let legacy_dir = home.join(".vigill");
    if legacy_dir.exists() {
        return Ok(legacy_dir);
    }
    Ok(new_dir)
}

fn run(command: Command, ledger: &mut MemoryLedger, workspace: &Path) -> Result<()> {
    match command {
        Command::Init => {
            let pointer_updated = install_harness_pointer(&workspace.join("AGENTS.md"))?;
            let hooks_installed = install_git_hooks(workspace)?;
            let sync = auto_sync_workspace(ledger, workspace, RenderProfile::PlainMarkdown)?;
            println!(
                "Initialized Vigill (autonomous mode) for {} (branch: {})\n  AGENTS.md pointer updated: {}\n  Git auto-sync hooks installed: {}\n  Active handoff: {}",
                sync.repo.repo_id,
                sync.repo.branch,
                pointer_updated,
                hooks_installed,
                sync.handoff_path.display()
            );
        }
        Command::Setup {
            harnesses,
            command,
            home,
            server,
            device_name,
            email,
            password_stdin,
            direct,
            signup,
            accept_terms,
            name,
            login,
            local_only,
            no_browser,
            switch_account,
            timeout_secs,
            yes,
            skip_init,
            skip_daemon,
            skip_sync,
            vault,
            new_vault,
        } => {
            let home_is_real = home.is_none();
            let home_dir = match home {
                Some(h) => h,
                None => dirs::home_dir().context("could not resolve user home directory")?,
            };
            let explicit_targets: Vec<HarnessKind> = harnesses
                .iter()
                .map(|raw| HarnessKind::from_str(raw))
                .collect::<std::result::Result<Vec<_>, _>>()?;
            let interactive = io::stdin().is_terminal() && !yes && !password_stdin;

            if interactive && io::stdout().is_terminal() {
                play_logo_intro();
                println!(
                    "Vigill Setup Wizard — configure AI tools, repo hooks, cloud sync & background daemon in one go.\n"
                );
            }

            // Step 1/4: AI Coding Tools (MCP + global memory rules)
            let mut tools_summary = String::from("0 configured");
            if interactive {
                println!("[1/4] AI coding tools (MCP server & global recall rules)");
            }
            let selected_targets = if interactive && explicit_targets.is_empty() {
                let detected = detect_installed_harnesses(&home_dir);
                if detected.is_empty() {
                    Some(Vec::new())
                } else {
                    let labels: Vec<String> = detected.iter().map(|h| format!("{h:?}")).collect();
                    println!("Detected tools: {}", labels.join(", "));
                    if read_yes_no_prompt(
                        "Register Vigill MCP & memory rules for all detected tools? [Y/n]: ",
                        true,
                    )? {
                        Some(Vec::new())
                    } else {
                        for (idx, h) in detected.iter().enumerate() {
                            println!("  [{}] {:?}", idx + 1, h);
                        }
                        let raw = read_line_prompt(
                            "Enter comma-separated numbers to register (or `skip`): ",
                        )?;
                        let picked = parse_harness_selection(&raw, &detected);
                        if picked.is_empty() {
                            println!("Skipped AI tool registration.");
                            tools_summary = "skipped".to_owned();
                            None
                        } else {
                            Some(picked)
                        }
                    }
                }
            } else {
                Some(explicit_targets)
            };
            if let Some(targets) = selected_targets {
                let entries = setup_harnesses(&home_dir, &command, &targets)?;
                if entries.is_empty() {
                    println!(
                        "No installed agent harness directories detected under {}. Pass `--harness claude-code` (etc.) to register explicitly.",
                        home_dir.display()
                    );
                } else {
                    tools_summary = format!("{} configured", entries.len());
                    for entry in entries {
                        let status = if entry.changed {
                            "registered"
                        } else {
                            "already registered"
                        };
                        println!(
                            "{:?}: {} ({})",
                            entry.harness,
                            status,
                            entry.config_path.display()
                        );
                    }
                }
            }

            // Step 2/4: Repository initialization (AGENTS.md + Git hooks)
            if interactive {
                println!("\n[2/4] Repository hooks (AGENTS.md & Git auto-sync)");
            }
            let mut repo_summary = String::from("skipped");
            if skip_init {
                if interactive {
                    println!("Skipped (--skip-init).");
                }
            } else if is_git_repository(workspace) {
                let do_init = if interactive {
                    read_yes_no_prompt(
                        "Initialize current Git repo with AGENTS.md pointer & auto-sync Git hooks? [Y/n]: ",
                        true,
                    )?
                } else {
                    true
                };
                if do_init {
                    let pointer_updated = install_harness_pointer(&workspace.join("AGENTS.md"))?;
                    let hooks_installed = install_git_hooks(workspace)?;
                    let sync =
                        auto_sync_workspace(ledger, workspace, RenderProfile::PlainMarkdown)?;
                    repo_summary = format!(
                        "initialized ({}, branch: {})",
                        sync.repo.repo_id, sync.repo.branch
                    );
                    println!(
                        "Initialized repo {} (branch: {}, AGENTS.md updated: {}, Git hooks installed: {}).",
                        sync.repo.repo_id, sync.repo.branch, pointer_updated, hooks_installed
                    );
                } else {
                    println!("Skipped repository initialization.");
                }
            } else if interactive {
                println!("Not inside a Git repository — skipping repo hooks.");
            }

            // Step 3/4: Vigill Cloud login, vault binding & automatic encrypted sync
            if interactive {
                println!("\n[3/4] Vigill Cloud login & encrypted sync");
            }
            let explicit_auth = email.is_some()
                || direct
                || signup
                || password_stdin
                || login
                || switch_account
                || vault.is_some()
                || new_vault.is_some();
            let existing = load_cloud_session(ledger.store_dir())?;
            let mut cloud_summary = String::from("local-only");

            if local_only {
                println!("Vigill Cloud: skipped (--local-only).");
            } else if explicit_auth {
                run_cloud_login_flow(
                    ledger,
                    Some(&home_dir),
                    Some(workspace),
                    CloudLoginArgs {
                        server,
                        device_name,
                        timeout_secs,
                        email,
                        password_stdin,
                        direct,
                        signup,
                        accept_terms,
                        name,
                        no_browser,
                        switch_account: existing.is_some() || switch_account,
                        vault,
                        new_vault,
                        skip_sync,
                    },
                )?;
                if let Ok(Some(s)) = load_cloud_session(ledger.store_dir()) {
                    let vlabel = if s.vault_name.is_empty() {
                        "Personal"
                    } else {
                        &s.vault_name
                    };
                    cloud_summary = format!("{} (vault: {})", s.email, vlabel);
                }
            } else if let Some(mut session) = existing {
                let health = check_cloud_session_health(
                    ledger,
                    &mut session,
                    Some(&home_dir),
                    Some(workspace),
                    Duration::from_secs(5),
                );
                let vlabel = if session.vault_name.is_empty() {
                    "Personal".to_owned()
                } else {
                    session.vault_name.clone()
                };
                match health {
                    CloudSessionHealth::Active => {
                        if session.vault_id.is_empty() {
                            println!(
                                "Device {} is not bound to an encrypted vault yet. Attaching now...",
                                session.device_id
                            );
                            reattach_session_to_vault(
                                ledger,
                                &mut session,
                                &ReattachVaultArgs {
                                    home: Some(&home_dir),
                                    workspace: Some(workspace),
                                    device_name: device_name.as_deref(),
                                    vault: vault.as_deref(),
                                    new_vault: new_vault.as_deref(),
                                    interactive,
                                    skip_sync,
                                },
                            )?;
                        } else {
                            println!(
                                "Vigill Cloud: currently signed in as {} (device {} · vault `{}`) on {}.",
                                session.email, session.device_id, vlabel, session.server_url
                            );
                            let mut do_sync = !skip_sync;
                            let mut switched = false;
                            if interactive {
                                println!("  [1] Keep current account & sync now (default)");
                                println!("  [2] Switch to a different account");
                                println!("  [3] Skip cloud sync");
                                let ans = read_line_prompt("Choose [1-3] (default 1): ")?;
                                match ans.trim() {
                                    "2" => {
                                        switched = prompt_switch_account_flow(
                                            ledger,
                                            Some(&home_dir),
                                            Some(workspace),
                                            SwitchAccountArgs {
                                                server,
                                                device_name,
                                                timeout_secs,
                                                no_browser,
                                                skip_sync,
                                            },
                                        )?;
                                        do_sync = false;
                                    }
                                    "3" => {
                                        do_sync = false;
                                    }
                                    _ => {}
                                }
                            }
                            if !switched && do_sync {
                                match cloud_sync(ledger, &mut session) {
                                    Ok(rep) => {
                                        println!(
                                            "Cloud sync complete (pulled={}, pushed={}).",
                                            rep.events_imported, rep.events_exported
                                        );
                                    }
                                    Err(err) => {
                                        println!("Cloud sync deferred: {err}");
                                    }
                                }
                            }
                        }
                        if let Ok(Some(s)) = load_cloud_session(ledger.store_dir()) {
                            let vname = if s.vault_name.is_empty() {
                                "Personal"
                            } else {
                                &s.vault_name
                            };
                            cloud_summary = format!("{} (vault: {})", s.email, vname);
                        }
                    }
                    CloudSessionHealth::DeviceMissing { reason }
                    | CloudSessionHealth::DeviceRevoked { reason } => {
                        println!(
                            "Saved device {} for {} is not active on Vigill Cloud ({reason}). Re-registering this machine...",
                            session.device_id, session.email
                        );
                        let reattach_res = reattach_session_to_vault(
                            ledger,
                            &mut session,
                            &ReattachVaultArgs {
                                home: Some(&home_dir),
                                workspace: Some(workspace),
                                device_name: device_name.as_deref(),
                                vault: vault.as_deref(),
                                new_vault: new_vault.as_deref(),
                                interactive,
                                skip_sync,
                            },
                        );
                        match reattach_res {
                            Ok(()) => {
                                if let Ok(Some(s)) = load_cloud_session(ledger.store_dir()) {
                                    let vname = if s.vault_name.is_empty() {
                                        "Personal"
                                    } else {
                                        &s.vault_name
                                    };
                                    cloud_summary = format!("{} (vault: {})", s.email, vname);
                                }
                            }
                            Err(err) => {
                                println!("Could not re-register automatically: {err}");
                                if interactive {
                                    let signed_in = prompt_fresh_cloud_login(
                                        ledger,
                                        Some(&home_dir),
                                        Some(workspace),
                                        FreshLoginArgs {
                                            server,
                                            device_name,
                                            timeout_secs,
                                            no_browser,
                                            vault,
                                            new_vault,
                                            skip_sync,
                                        },
                                    )?;
                                    if signed_in
                                        && let Ok(Some(s)) = load_cloud_session(ledger.store_dir())
                                    {
                                        let vname = if s.vault_name.is_empty() {
                                            "Personal"
                                        } else {
                                            &s.vault_name
                                        };
                                        cloud_summary = format!("{} (vault: {})", s.email, vname);
                                    } else {
                                        cloud_summary =
                                            "disconnected (run `vigill setup --login`)".to_owned();
                                    }
                                } else {
                                    println!(
                                        "Vigill Cloud: disconnected — run `vigill setup --login` to reconnect this device."
                                    );
                                    cloud_summary =
                                        "disconnected (run `vigill setup --login`)".to_owned();
                                }
                            }
                        }
                    }
                    CloudSessionHealth::AuthExpired { reason } => {
                        println!(
                            "Saved session for {} (device {}) is expired or this device was removed from the portal ({reason}).",
                            session.email, session.device_id
                        );
                        if interactive {
                            let signed_in = prompt_fresh_cloud_login(
                                ledger,
                                Some(&home_dir),
                                Some(workspace),
                                FreshLoginArgs {
                                    server,
                                    device_name,
                                    timeout_secs,
                                    no_browser,
                                    vault,
                                    new_vault,
                                    skip_sync,
                                },
                            )?;
                            if signed_in && let Ok(Some(s)) = load_cloud_session(ledger.store_dir())
                            {
                                let vname = if s.vault_name.is_empty() {
                                    "Personal"
                                } else {
                                    &s.vault_name
                                };
                                cloud_summary = format!("{} (vault: {})", s.email, vname);
                            } else {
                                cloud_summary =
                                    "disconnected (run `vigill setup --login`)".to_owned();
                            }
                        } else {
                            println!(
                                "Vigill Cloud: saved session expired or device removed — run `vigill setup --login` to reconnect this device."
                            );
                            cloud_summary = "disconnected (run `vigill setup --login`)".to_owned();
                        }
                    }
                    CloudSessionHealth::Unreachable { reason } => {
                        println!(
                            "Vigill Cloud: unreachable ({reason}); keeping saved session for offline use."
                        );
                        cloud_summary = "offline (saved session kept)".to_owned();
                    }
                }
            } else if interactive {
                let signed_in = prompt_fresh_cloud_login(
                    ledger,
                    Some(&home_dir),
                    Some(workspace),
                    FreshLoginArgs {
                        server,
                        device_name,
                        timeout_secs,
                        no_browser,
                        vault,
                        new_vault,
                        skip_sync,
                    },
                )?;
                if signed_in && let Ok(Some(s)) = load_cloud_session(ledger.store_dir()) {
                    let vname = if s.vault_name.is_empty() {
                        "Personal"
                    } else {
                        &s.vault_name
                    };
                    cloud_summary = format!("{} (vault: {})", s.email, vname);
                }
            } else {
                println!(
                    "Vigill Cloud: not signed in (run `vigill setup --login` for browser sign-in, or run `vigill setup` interactively)."
                );
            }

            // Step 4/4: Background auto-sync daemon
            if interactive {
                println!("\n[4/4] Background auto-sync daemon");
            }
            let mut daemon_summary = String::from("skipped");
            if skip_daemon {
                if interactive {
                    println!("Skipped (--skip-daemon).");
                }
            } else {
                let platform = DaemonPlatform::current();
                let do_daemon = if interactive {
                    read_yes_no_prompt(
                        &format!(
                            "Install & start background auto-sync daemon ({platform:?})? [Y/n]: "
                        ),
                        true,
                    )?
                } else {
                    true
                };
                if do_daemon {
                    let bin_path =
                        std::env::current_exe().unwrap_or_else(|_| PathBuf::from(&command));
                    let rep = install_daemon(
                        &home_dir,
                        platform,
                        &bin_path,
                        ledger.store_dir(),
                        workspace,
                    )?;
                    if home_is_real {
                        let act = activate_daemon(platform, &rep.service_path);
                        if act.started {
                            daemon_summary = format!("running ({platform:?})");
                            println!("Background daemon active: {}", act.detail);
                            if let Ok(Some(mut sess)) = load_cloud_session(ledger.store_dir()) {
                                let _ = send_cloud_heartbeat(
                                    ledger,
                                    &mut sess,
                                    Some(&home_dir),
                                    Some(workspace),
                                    Duration::from_secs(4),
                                );
                            }
                        } else {
                            daemon_summary = format!("installed ({platform:?})");
                            println!(
                                "Installed background watcher ({platform:?}): {}\nActivate with:\n  {}",
                                rep.service_path.display(),
                                rep.activation_hint
                            );
                        }
                    } else {
                        daemon_summary = format!("installed ({platform:?})");
                        println!(
                            "Installed background watcher service ({platform:?}): {}",
                            rep.service_path.display()
                        );
                    }
                } else {
                    println!("Skipped background daemon installation.");
                }
            }

            println!(
                "\nSetup complete — Tools: {tools_summary} | Repo: {repo_summary} | Cloud: {cloud_summary} | Daemon: {daemon_summary}"
            );
        }
        Command::Sync { profile } => {
            let parsed_profile = RenderProfile::from_str(&profile)?;
            let sync = auto_sync_workspace(ledger, workspace, parsed_profile)?;
            println!(
                "Synced {} ({}): tapped={}, promoted_branches={}, archived_branches={}, superseded={}, orphaned_pruned={}, decayed_pruned={}, auto_invariants={}, est_tokens={}",
                sync.repo.repo_id,
                sync.repo.branch,
                sync.tapped.capsules_ingested,
                sync.steward.branches.promoted,
                sync.steward.branches.archived_abandoned,
                sync.steward.capsules_superseded,
                sync.steward.orphaned_archived,
                sync.steward.decayed_archived,
                sync.steward.active_auto_invariants,
                sync.pack.estimated_tokens
            );
        }
        Command::Watch {
            interval,
            debounce_ms,
            max_cycles,
            home,
            bridge_port,
            no_notify,
        } => {
            let summary = run_watch(
                ledger,
                workspace,
                &WatchOptions {
                    home,
                    debounce: Duration::from_millis(debounce_ms.max(10)),
                    fallback_interval: Duration::from_secs(interval.max(1)),
                    max_cycles,
                    profile: RenderProfile::PlainMarkdown,
                    auto_cloud_sync: true,
                    bridge_port: (bridge_port > 0).then_some(bridge_port),
                    notify: !no_notify,
                },
            )?;
            println!(
                "Watch exited: cycles={}, fs_events={}, periodic={}, tapped={}, cloud_syncs={}",
                summary.cycles_run,
                summary.fs_triggered_cycles,
                summary.periodic_cycles,
                summary.total_capsules_ingested,
                summary.cloud_syncs_completed
            );
        }
        Command::Statusline {
            format,
            bridge_port,
        } => {
            let fmt = match format.trim().to_ascii_lowercase().as_str() {
                "ansi" => StatuslineFormat::Ansi,
                "json" => StatuslineFormat::Json,
                _ => StatuslineFormat::Plain,
            };
            let snap = collect_presence_snapshot(
                ledger,
                workspace,
                dirs::home_dir().as_deref(),
                bridge_port,
            )?;
            println!("{}", format_statusline(&snap, fmt));
        }
        Command::Impact { json, bridge_port } => {
            let snap = collect_presence_snapshot(
                ledger,
                workspace,
                dirs::home_dir().as_deref(),
                bridge_port,
            )?;
            if json {
                println!("{}", serde_json::to_string_pretty(&snap)?);
            } else {
                let activity = ledger.recent_audit_events(25);
                print!("{}", render_impact_report(&snap, &activity));
            }
        }
        Command::Top {
            interval_ms,
            once,
            bridge_port,
        } => {
            let delay = Duration::from_millis(interval_ms.max(250));
            let store_dir = ledger.store_dir().to_path_buf();
            let home = dirs::home_dir();
            loop {
                let current_ledger = MemoryLedger::open(&store_dir)?;
                let snap = collect_presence_snapshot(
                    &current_ledger,
                    workspace,
                    home.as_deref(),
                    bridge_port,
                )?;
                let activity = current_ledger.recent_audit_events(12);
                if once {
                    print!("{}", render_top_frame(&snap, &activity, bridge_port));
                    break;
                }
                print!(
                    "\x1b[2J\x1b[H{}",
                    render_top_frame(&snap, &activity, bridge_port)
                );
                let _ = std::io::Write::flush(&mut io::stdout());
                std::thread::sleep(delay);
            }
        }
        Command::Ui {
            port,
            print_token,
            static_dir,
            no_open,
        } => {
            let store_dir = ledger.store_dir().to_path_buf();
            let token = load_or_create_bridge_token(&store_dir)?;
            if print_token {
                println!("{token}");
                return Ok(());
            }

            let resolved_static = static_dir.or_else(|| {
                let candidate = workspace.join("cloud").join("dist");
                candidate.join("index.html").is_file().then_some(candidate)
            });

            let health_url = format!("http://127.0.0.1:{port}/local/v1/health");
            let already_running = ureq::get(&health_url)
                .timeout(Duration::from_millis(400))
                .call()
                .is_ok();

            let _handle = if already_running {
                println!("Vigill local bridge is already running on 127.0.0.1:{port}.");
                None
            } else {
                let handle = start_bridge_server(BridgeConfig {
                    store_dir: store_dir.clone(),
                    workspace: workspace.to_path_buf(),
                    home: dirs::home_dir(),
                    port,
                    static_dir: resolved_static.clone(),
                    allowed_cloud_origin: None,
                })?;
                println!(
                    "Vigill local bridge listening on http://127.0.0.1:{}",
                    handle.port()
                );
                Some(handle)
            };

            let bound_port = _handle.as_ref().map_or(port, vigill::BridgeHandle::port);
            if resolved_static.is_some() && !already_running {
                let local_url = format!(
                    "http://127.0.0.1:{bound_port}/app#bridge_token={token}&bridge_port={bound_port}"
                );
                println!("Local UI:  {local_url}");
                if !no_open {
                    try_open_browser(&local_url);
                }
            }
            if let Ok(Some(session)) = load_cloud_session(&store_dir) {
                let cloud_url = format!(
                    "{}/app#bridge_token={token}&bridge_port={bound_port}",
                    session.server_url.trim_end_matches('/')
                );
                println!("Cloud UI:  {cloud_url}");
            }
            println!("Token:     {token}");
            if _handle.is_some() {
                println!("Press Ctrl+C to stop the local bridge.");
                loop {
                    std::thread::sleep(Duration::from_secs(3600));
                }
            }
        }
        Command::Mcp => {
            let stdin = io::stdin();
            let stdout = io::stdout();
            mcp::serve_stdio(ledger, workspace, stdin.lock(), stdout.lock())?;
        }
        Command::Remember {
            title,
            body,
            kind,
            trust,
            file,
            symbol,
            harness,
            tags,
        } => {
            let ctx = detect_repo_context(workspace)?;
            let parsed_kind = parse_kind(&kind)?;
            let parsed_tier = TrustTier::from_str(&trust)?;
            let parsed_harness = HarnessKind::from_str(&harness)?;
            let anchors = match file.as_deref() {
                Some(path) => vec![build_anchor(workspace, path, symbol.as_deref())?],
                None => Vec::new(),
            };
            let capsule = ledger.append(NewCapsule {
                parent_ids: Vec::new(),
                plane: Plane::Anchored,
                kind: parsed_kind,
                trust_tier: parsed_tier,
                repo_id: ctx.repo_id.clone(),
                branch: ctx.branch.clone(),
                title,
                body,
                tags,
                anchors,
                origin: HarnessOrigin::new(parsed_harness, None, None),
                workstream: None,
            })?;
            let report = run_steward(ledger, workspace, &ctx.repo_id, &ctx.branch, Utc::now())?;
            let _ = project_active_handoff(
                ledger,
                workspace,
                &ctx,
                RenderProfile::PlainMarkdown,
                None,
            )?;
            println!(
                "Saved capsule {} (auto_invariants={}, orphaned_pruned={})",
                capsule.id.short(),
                report.active_auto_invariants,
                report.orphaned_archived
            );
        }
        Command::DeadEnd {
            attempt,
            evidence,
            file,
            symbol,
            harness,
        } => {
            let ctx = detect_repo_context(workspace)?;
            let parsed_harness = HarnessKind::from_str(&harness)?;
            let anchors = match file.as_deref() {
                Some(path) => vec![build_anchor(workspace, path, symbol.as_deref())?],
                None => Vec::new(),
            };
            let capsule = ledger.append(NewCapsule {
                parent_ids: Vec::new(),
                plane: Plane::Anchored,
                kind: MemoryKind::DeadEnd,
                trust_tier: TrustTier::T1VerifiedExecution,
                repo_id: ctx.repo_id.clone(),
                branch: ctx.branch.clone(),
                title: format!("Dead-end: {attempt}"),
                body: format!("Attempt: {attempt}\nFailure evidence: {evidence}"),
                tags: vec!["dead_end".to_owned()],
                anchors,
                origin: HarnessOrigin::new(parsed_harness, None, None),
                workstream: None,
            })?;
            let _ = run_steward(ledger, workspace, &ctx.repo_id, &ctx.branch, Utc::now())?;
            let _ = project_active_handoff(
                ledger,
                workspace,
                &ctx,
                RenderProfile::PlainMarkdown,
                None,
            )?;
            println!("Recorded T1 dead-end {}", capsule.id.short());
        }
        Command::Checkpoint {
            objective,
            steps,
            dead_ends,
            dirty_edits,
            questions,
            harness,
            model,
        } => {
            let ctx = detect_repo_context(workspace)?;
            let parsed_harness = HarnessKind::from_str(&harness)?;
            let ws = WorkstreamState {
                objective: objective.clone(),
                base_commit: ctx.head_commit.clone(),
                dirty_tree_digest: ctx.dirty_tree_digest.clone(),
                plan_dag: steps.iter().map(|s| parse_step(s)).collect(),
                dead_ends: dead_ends.iter().map(|d| parse_dead_end(d)).collect(),
                uncommitted_edits_intent: dirty_edits.iter().map(|e| parse_dirty(e)).collect(),
                open_questions: questions,
            };

            let capsule = ledger.append(NewCapsule {
                parent_ids: Vec::new(),
                plane: Plane::Workstream,
                kind: MemoryKind::Workstream,
                trust_tier: TrustTier::T1VerifiedExecution,
                repo_id: ctx.repo_id.clone(),
                branch: ctx.branch.clone(),
                title: objective,
                body: "Workstream checkpoint".to_owned(),
                tags: vec!["workstream".to_owned()],
                anchors: Vec::new(),
                origin: HarnessOrigin::new(parsed_harness, model, None),
                workstream: Some(ws),
            })?;
            let _ = run_steward(ledger, workspace, &ctx.repo_id, &ctx.branch, Utc::now())?;
            let (handoff_path, _) = project_active_handoff(
                ledger,
                workspace,
                &ctx,
                RenderProfile::PlainMarkdown,
                None,
            )?;
            println!(
                "Checkpointed workstream {} -> {}",
                capsule.id.short(),
                handoff_path.display()
            );
        }
        Command::Hop { to, query, band } => {
            let profile = RenderProfile::from_str(&to)?;
            let sync = auto_sync_workspace(ledger, workspace, profile)?;
            let pack = if query.is_some() {
                compile_hydration(
                    ledger,
                    workspace,
                    &sync.repo.repo_id,
                    &sync.repo.branch,
                    &HydrateOptions {
                        profile,
                        query,
                        ..Default::default()
                    },
                )?
            } else {
                sync.pack
            };

            eprintln!(
                "[vigill] prefix_epoch={} est_tokens={} auto_invariants={}",
                &pack.prefix_epoch_hash[..19.min(pack.prefix_epoch_hash.len())],
                pack.estimated_tokens,
                sync.steward.active_auto_invariants
            );
            match band.as_deref() {
                Some("a" | "A" | "prefix") => println!("{}", pack.stable_prefix),
                Some("b" | "B" | "delta") => println!("{}", pack.dynamic_delta),
                _ => println!("{}", pack.combined()),
            }
        }
        Command::Recall {
            query,
            limit,
            include_orphaned,
            cross_repo,
            all_repos,
            archive,
            federate,
        } => {
            let ctx = detect_repo_context(workspace)?;
            let _ = ledger.auto_reconcile_branches(workspace, &ctx.repo_id, &ctx.branch)?;
            let hits = if all_repos {
                let local_hits = ledger.recall_across_repos_with_archive(
                    workspace,
                    &ctx.repo_id,
                    &ctx.branch,
                    &query,
                    limit,
                    archive,
                )?;
                if federate {
                    let req = RecallQuery {
                        workspace,
                        repo_id: &ctx.repo_id,
                        branch: &ctx.branch,
                        query: &query,
                        limit,
                        include_orphaned: include_orphaned || archive,
                        include_cross_repo: cross_repo,
                    };
                    let ext_lists = vigill::query_external_federation(ledger, &req)?;
                    if ext_lists.is_empty() {
                        local_hits
                    } else {
                        let mut lists = Vec::with_capacity(ext_lists.len() + 1);
                        lists.push(local_hits);
                        lists.extend(ext_lists);
                        vigill::rrf_fuse(&lists, limit)
                    }
                } else {
                    local_hits
                }
            } else {
                let req = RecallQuery {
                    workspace,
                    repo_id: &ctx.repo_id,
                    branch: &ctx.branch,
                    query: &query,
                    limit,
                    include_orphaned: include_orphaned || archive,
                    include_cross_repo: cross_repo,
                };
                let local_hits = ledger.recall_with_archive(&req, archive)?;
                if federate {
                    let ext_lists = vigill::query_external_federation(ledger, &req)?;
                    if ext_lists.is_empty() {
                        local_hits
                    } else {
                        let mut lists = Vec::with_capacity(ext_lists.len() + 1);
                        lists.push(local_hits);
                        lists.extend(ext_lists);
                        vigill::rrf_fuse(&lists, limit)
                    }
                } else {
                    local_hits
                }
            };
            if hits.is_empty() {
                if all_repos {
                    println!("No matching memories across local workspaces.");
                } else {
                    println!(
                        "No matching memories for `{}` on branch `{}`.",
                        ctx.repo_id, ctx.branch
                    );
                }
                return Ok(());
            }
            let now = Utc::now();
            for hit in hits {
                let temp = format!("{:?}", hit.capsule.temperature(now)).to_ascii_uppercase();
                let scope_tag = if all_repos {
                    format!(" [{} @ {}]", hit.capsule.repo_id, hit.capsule.branch)
                } else {
                    String::new()
                };
                let cold_note = hit
                    .capsule
                    .archived_reason
                    .as_deref()
                    .map(|r| format!(" (archived:{r})"))
                    .or_else(|| {
                        hit.capsule
                            .superseded_by
                            .as_ref()
                            .map(|id| format!(" (superseded_by:{})", id.short()))
                    })
                    .unwrap_or_default();
                println!(
                    "[{} | {} | {}] {} ({:?}, {}, score={:.3}){scope_tag}{cold_note}\n  {}\n  {}\n",
                    hit.capsule.trust_tier.badge(),
                    hit.drift.badge(),
                    temp,
                    hit.capsule.id.short(),
                    hit.capsule.kind,
                    hit.capsule.created_at.format("%Y-%m-%d"),
                    hit.score,
                    hit.capsule.title,
                    hit.capsule.body.replace('\n', "\n  ")
                );
            }
        }
        Command::Brief { json } => {
            let ctx = detect_repo_context(workspace)?;
            let _ = auto_track_git_progress(ledger, workspace, &ctx.repo_id, &ctx.branch)?;
            let _ = ledger.auto_reconcile_branches(workspace, &ctx.repo_id, &ctx.branch)?;
            let brief = ledger.build_session_brief(workspace, &ctx.repo_id, &ctx.branch)?;
            if json {
                println!("{}", serde_json::to_string_pretty(&brief)?);
                return Ok(());
            }
            println!(
                "Vigill Brief — {} @ {} (active={}, cold={}, repos={}, oldest={})",
                brief.repo_id,
                brief.branch,
                brief.totals.active_capsules,
                brief.totals.cold_capsules,
                brief.totals.total_repositories,
                brief.totals.oldest_memory_date.as_deref().unwrap_or("none")
            );
            if let Some(ref ws) = brief.latest_workstream {
                println!(
                    "\nLatest Workstream [{} | {}]: {}",
                    ws.id, ws.updated_at, ws.objective
                );
                for s in &ws.done_steps {
                    println!("  [done] {s}");
                }
                for s in &ws.pending_steps {
                    println!("  [open] {s}");
                }
                for d in &ws.dead_ends {
                    println!("  [dead-end] {d}");
                }
            }
            if !brief.recent_milestones.is_empty() {
                println!("\nRecent Milestones:");
                for m in &brief.recent_milestones {
                    println!("  {}  {}  [{:?}] {}", m.id, m.date, m.kind, m.title);
                }
            }
            if !brief.topic_map.is_empty() {
                println!("\nCross-Time Topic Map:");
                for t in &brief.topic_map {
                    println!(
                        "  {} ({} total: {} active / {} cold, {}..{})",
                        t.topic, t.count, t.active_count, t.cold_count, t.earliest, t.latest
                    );
                }
            }
            if !brief.other_workspaces.is_empty() {
                println!("\nOther Workspaces:");
                for o in &brief.other_workspaces {
                    let obj = o.latest_objective.as_deref().unwrap_or("");
                    println!(
                        "  {} @ {} ({} active / {} cold, latest {}) {}",
                        o.repo_id, o.branch, o.active_count, o.cold_count, o.latest_activity, obj
                    );
                }
            }
        }
        Command::Inspect { id, json } => {
            let ctx = detect_repo_context(workspace)?;
            let lineage = ledger.inspect_capsule(workspace, &ctx.repo_id, &id)?;
            if json {
                println!("{}", serde_json::to_string_pretty(&lineage)?);
                return Ok(());
            }
            let c = &lineage.capsule;
            println!(
                "{} [{:?} | {} | {} | {:?}]\nRepo: {} @ {} ({})\nTitle: {}\n",
                c.id,
                c.kind,
                c.trust_tier.badge(),
                lineage.drift.badge(),
                c.temperature,
                c.repo_id,
                c.branch,
                c.created_at.format("%Y-%m-%d %H:%M UTC"),
                c.title
            );
            if let Some(ref ws) = c.workstream {
                println!("Objective: {}", ws.objective);
                if !ws.plan_dag.is_empty() {
                    println!("\nPlan Steps:");
                    for step in &ws.plan_dag {
                        let status = match step.status {
                            PlanStepStatus::Done => "done",
                            PlanStepStatus::InProgress => "in_progress",
                            PlanStepStatus::Blocked => "blocked",
                            _ => "pending",
                        };
                        println!("  [{status}] {}: {}", step.id, step.summary);
                    }
                }
                if !ws.dead_ends.is_empty() {
                    println!("\nDead Ends:");
                    for de in &ws.dead_ends {
                        println!("  - {} — {}", de.attempt, de.failure_evidence);
                    }
                }
                if !ws.uncommitted_edits_intent.is_empty() {
                    println!("\nUncommitted Edits:");
                    for edit in &ws.uncommitted_edits_intent {
                        println!("  - {}: {}", edit.path, edit.intent);
                    }
                }
                if !ws.open_questions.is_empty() {
                    println!("\nOpen Questions:");
                    for q in &ws.open_questions {
                        println!("  - {q}");
                    }
                }
            } else {
                println!("{}", c.body);
            }
            if !lineage.predecessors.is_empty() {
                println!("\nPredecessors:");
                for n in &lineage.predecessors {
                    println!(
                        "  {}  {}  ({}) [{:?}] {}",
                        n.id, n.date, n.relation, n.temperature, n.title
                    );
                }
            }
            if !lineage.successors.is_empty() {
                println!("\nSuccessors:");
                for n in &lineage.successors {
                    println!(
                        "  {}  {}  ({}) [{:?}] {}",
                        n.id, n.date, n.relation, n.temperature, n.title
                    );
                }
            }
        }
        Command::Timeline {
            days,
            limit,
            all_repos,
            json,
        } => {
            let ctx = detect_repo_context(workspace)?;
            let scope = if all_repos { None } else { Some(&ctx.repo_id) };
            let entries = ledger.timeline(scope, days, limit)?;
            if json {
                println!("{}", serde_json::to_string_pretty(&entries)?);
                return Ok(());
            }
            if entries.is_empty() {
                println!("No timeline entries found.");
                return Ok(());
            }
            for e in entries {
                let scope_tag = if all_repos {
                    format!(" [{} @ {}]", e.repo_id, e.branch)
                } else {
                    String::new()
                };
                println!(
                    "{}  {}  [{:?} | {:?}]{scope_tag} {}\n  {}",
                    e.timestamp, e.id, e.kind, e.temperature, e.title, e.summary
                );
            }
        }
        Command::Verify => {
            let ctx = detect_repo_context(workspace)?;
            let active = ledger.list_active(&ctx.repo_id, &ctx.branch, false)?;
            if active.is_empty() {
                println!("No active capsules for `{}` ({})", ctx.repo_id, ctx.branch);
                return Ok(());
            }
            for c in active {
                let status = verify_anchors(workspace, &c.anchors);
                println!(
                    "{}  {:17}  {:14}  {}",
                    c.id.short(),
                    status.badge(),
                    c.trust_tier.badge(),
                    c.title
                );
            }
        }
        Command::Tap {
            transcript,
            harness,
        } => {
            let ctx = detect_repo_context(workspace)?;
            let parsed_harness = HarnessKind::from_str(&harness)?;
            let summary = ingest_transcript_jsonl(
                ledger,
                &transcript,
                parsed_harness,
                &ctx.repo_id,
                &ctx.branch,
            )?;
            let _ = run_steward(ledger, workspace, &ctx.repo_id, &ctx.branch, Utc::now())?;
            let _ = project_active_handoff(
                ledger,
                workspace,
                &ctx,
                RenderProfile::PlainMarkdown,
                None,
            )?;
            println!(
                "Tapped {} new line(s) from {:?}; ingested {} capsule(s).",
                summary.lines_scanned, parsed_harness, summary.capsules_ingested
            );
        }
        Command::Rebuild => {
            let count = ledger.rebuild_index()?;
            println!(
                "Verified cryptographic integrity and rebuilt SQLite FTS5 + semantic vector views for {count} capsule(s)."
            );
        }
        Command::Remote { action } => {
            match action {
                RemoteCommand::Push { target } => {
                    if let Some(mut session) =
                        resolve_cloud_target(ledger.store_dir(), target.as_deref())?
                    {
                        let (report, digest) = cloud_push(ledger, &mut session)?;
                        println!(
                            "Pushed {} encrypted event(s) -> {} (digest: {})",
                            report.events_exported, session.server_url, digest
                        );
                    } else {
                        let path = PathBuf::from(target.context(
                            "provide a sync directory path or run `vigill login` first",
                        )?);
                        let report = remote_push(ledger, &path)?;
                        println!(
                            "Pushed {} encrypted event(s) -> {}",
                            report.events_exported,
                            report.bundle_written.map_or_else(
                                || path.display().to_string(),
                                |p| p.display().to_string()
                            )
                        );
                    }
                }
                RemoteCommand::Pull { target } => {
                    if let Some(mut session) =
                        resolve_cloud_target(ledger.store_dir(), target.as_deref())?
                    {
                        let report = cloud_pull(ledger, &mut session)?;
                        println!(
                            "Pulled {} cloud bundle(s) from {}; merged {} new event(s).",
                            report.bundles_read, session.server_url, report.events_imported
                        );
                    } else {
                        let path = PathBuf::from(target.context(
                            "provide a sync directory path or run `vigill login` first",
                        )?);
                        let report = remote_pull(ledger, &path)?;
                        println!(
                            "Pulled {} bundle(s); merged {} new event(s).",
                            report.bundles_read, report.events_imported
                        );
                    }
                }
                RemoteCommand::Sync { target } => {
                    if let Some(mut session) =
                        resolve_cloud_target(ledger.store_dir(), target.as_deref())?
                    {
                        let report = cloud_sync(ledger, &mut session)?;
                        println!(
                            "E2EE cloud synced ({}): read={} bundle(s), imported={}, exported={}.",
                            session.server_url,
                            report.bundles_read,
                            report.events_imported,
                            report.events_exported
                        );
                    } else {
                        let path = PathBuf::from(target.context(
                            "provide a sync directory path or run `vigill login` first",
                        )?);
                        let report = remote_sync(ledger, &path)?;
                        println!(
                            "E2EE synced: read={} bundle(s), imported={}, exported={}.",
                            report.bundles_read, report.events_imported, report.events_exported
                        );
                    }
                }
            }
        }
        Command::Tui => {
            run_semi_tui(ledger, workspace)?;
        }
        Command::Vaults { action } => {
            let Some(mut session) = load_cloud_session(ledger.store_dir())? else {
                anyhow::bail!("not signed in to Vigill Cloud (run `vigill login`)");
            };
            match action {
                VaultsCommand::List => {
                    let resp = fetch_cloud_vaults(ledger.store_dir(), &mut session)?;
                    println!(
                        "Plan: {} ({}/{} vaults)",
                        resp.plan,
                        resp.vaults.len(),
                        resp.max_vaults
                    );
                    for v in resp.vaults {
                        let bound = if v.vault_id == session.vault_id {
                            " [bound]"
                        } else {
                            ""
                        };
                        println!(
                            "  {}  {} ({} device(s) · ML-KEM-768){bound}",
                            v.vault_id, v.name, v.device_count
                        );
                    }
                }
                VaultsCommand::Create { name } => {
                    let created = create_cloud_vault(ledger.store_dir(), &mut session, &name)?;
                    println!(
                        "Created vault `{}` ({}) [ML-KEM-768].",
                        created.name, created.vault_id
                    );
                }
                VaultsCommand::Switch { target } => {
                    let resp = fetch_cloud_vaults(ledger.store_dir(), &mut session)?;
                    let matched = resp
                        .vaults
                        .iter()
                        .find(|v| v.vault_id == target || v.name.eq_ignore_ascii_case(&target))
                        .ok_or_else(|| anyhow::anyhow!("no vault matched `{target}`"))?;
                    let dev_name = default_device_name();
                    let platform = current_platform_label();
                    let attached = attach_device_to_vault(
                        ledger,
                        &mut session,
                        &matched.vault_id,
                        &dev_name,
                        &platform,
                    )?;
                    save_cloud_session(ledger.store_dir(), &session)?;
                    println!(
                        "Attached device `{}` to vault `{}` ({}) with ML-KEM-768 keys.",
                        attached.device_name, attached.vault.name, attached.vault.vault_id
                    );
                }
                VaultsCommand::Delete { target, yes } => {
                    let resp = fetch_cloud_vaults(ledger.store_dir(), &mut session)?;
                    let matched = resp
                        .vaults
                        .iter()
                        .find(|v| v.vault_id == target || v.name.eq_ignore_ascii_case(&target))
                        .ok_or_else(|| anyhow::anyhow!("no vault matched `{target}`"))?;
                    if !yes && io::stdin().is_terminal() {
                        let prompt = format!(
                            "Delete vault `{}` ({}) and erase its encrypted cloud backups? [y/N]: ",
                            matched.name, matched.vault_id
                        );
                        if !read_yes_no_prompt(&prompt, false)? {
                            println!("Deletion canceled.");
                            return Ok(());
                        }
                    }
                    let _ =
                        delete_cloud_vault(ledger.store_dir(), &mut session, &matched.vault_id)?;
                    let was_bound = session.vault_id == matched.vault_id;
                    if was_bound {
                        session.vault_id.clear();
                        session.vault_name.clear();
                        save_cloud_session(ledger.store_dir(), &session)?;
                    }
                    println!("Deleted vault `{}` ({}).", matched.name, matched.vault_id);
                    if was_bound {
                        println!(
                            "This device was detached. Run `vigill vaults switch <name>` to bind it to another vault."
                        );
                    }
                }
            }
        }
        Command::Login {
            server,
            device_name,
            timeout_secs,
            email,
            password_stdin,
            direct,
            signup,
            accept_terms,
            name,
            no_browser,
            switch_account,
            vault,
            new_vault,
        } => {
            if io::stdout().is_terminal() {
                play_logo_intro();
            }
            let home_dir = dirs::home_dir();
            let existing = load_cloud_session(ledger.store_dir())?;
            let explicit_flags = email.is_some()
                || direct
                || signup
                || password_stdin
                || switch_account
                || vault.is_some()
                || new_vault.is_some();
            if let Some(mut prev) = existing.clone() {
                if !explicit_flags && io::stdin().is_terminal() {
                    let health = check_cloud_session_health(
                        ledger,
                        &mut prev,
                        home_dir.as_deref(),
                        Some(workspace),
                        Duration::from_secs(5),
                    );
                    match health {
                        CloudSessionHealth::Active if !prev.vault_id.is_empty() => {
                            println!(
                                "Currently signed in as {} (device {} · vault `{}`) on {}.",
                                prev.email,
                                prev.device_id,
                                if prev.vault_name.is_empty() {
                                    "Personal"
                                } else {
                                    &prev.vault_name
                                },
                                prev.server_url
                            );
                            let _ = prompt_switch_account_flow(
                                ledger,
                                home_dir.as_deref(),
                                Some(workspace),
                                SwitchAccountArgs {
                                    server,
                                    device_name,
                                    timeout_secs,
                                    no_browser,
                                    skip_sync: false,
                                },
                            )?;
                            return Ok(());
                        }
                        CloudSessionHealth::Active
                        | CloudSessionHealth::DeviceMissing { .. }
                        | CloudSessionHealth::DeviceRevoked { .. } => {
                            println!(
                                "Saved device {} is not registered or bound on Vigill Cloud. Re-attaching this machine...",
                                prev.device_id
                            );
                            if reattach_session_to_vault(
                                ledger,
                                &mut prev,
                                &ReattachVaultArgs {
                                    home: home_dir.as_deref(),
                                    workspace: Some(workspace),
                                    device_name: device_name.as_deref(),
                                    vault: vault.as_deref(),
                                    new_vault: new_vault.as_deref(),
                                    interactive: true,
                                    skip_sync: false,
                                },
                            )
                            .is_ok()
                            {
                                return Ok(());
                            }
                            println!("Opening browser sign-in to reconnect this device...");
                        }
                        CloudSessionHealth::AuthExpired { reason } => {
                            println!(
                                "Saved session for {} is expired or this device was removed ({reason}). Reconnecting...",
                                prev.email
                            );
                        }
                        CloudSessionHealth::Unreachable { reason } => {
                            println!(
                                "Could not verify saved session for {} ({reason}). Opening sign-in...",
                                prev.email
                            );
                        }
                    }
                } else {
                    println!(
                        "Currently signed in as {} (device {} · vault `{}`) on {}.",
                        prev.email,
                        prev.device_id,
                        if prev.vault_name.is_empty() {
                            "Personal"
                        } else {
                            &prev.vault_name
                        },
                        prev.server_url
                    );
                }
            }
            let force_switch = switch_account;
            run_cloud_login_flow(
                ledger,
                home_dir.as_deref(),
                Some(workspace),
                CloudLoginArgs {
                    server,
                    device_name,
                    timeout_secs,
                    email,
                    password_stdin,
                    direct,
                    signup,
                    accept_terms,
                    name,
                    no_browser,
                    switch_account: force_switch,
                    vault,
                    new_vault,
                    skip_sync: false,
                },
            )?;
        }
        Command::Logout => {
            let removed = clear_cloud_session(ledger.store_dir())?;
            if removed {
                println!("Signed out of Vigill Cloud (local memory ledger preserved).");
            } else {
                println!("Not currently signed in to Vigill Cloud.");
            }
        }
        Command::Whoami => {
            println!(
                "Local operator key fingerprint: {}",
                ledger.key_fingerprint()
            );
            println!(
                "Local PQC key (ML-KEM-768):     {}",
                ledger.pqc_fingerprint()
            );
            if let Some(mut session) = load_cloud_session(ledger.store_dir())? {
                println!("Cloud server: {}", session.server_url);
                println!("Account:      {} ({})", session.email, session.uid);
                println!("Device ID:    {}", session.device_id);
                if session.vault_id.is_empty() {
                    println!("Bound vault:  (unbound — run `vigill setup` to attach)");
                } else {
                    println!(
                        "Bound vault:  {} ({})",
                        if session.vault_name.is_empty() {
                            "Personal"
                        } else {
                            &session.vault_name
                        },
                        session.vault_id
                    );
                }
                let health = check_cloud_session_health(
                    ledger,
                    &mut session,
                    dirs::home_dir().as_deref(),
                    Some(workspace),
                    Duration::from_secs(4),
                );
                match health {
                    CloudSessionHealth::Active => {
                        println!("Status:       active");
                        if let Ok(acct) = fetch_cloud_account(ledger.store_dir(), &mut session) {
                            println!(
                                "Plan:         {} (devices: {}/{}, encrypted deltas: {}/{})",
                                acct.plan,
                                acct.active_devices,
                                acct.max_devices,
                                acct.bundle_count,
                                acct.max_bundles
                            );
                        }
                    }
                    CloudSessionHealth::DeviceMissing { reason }
                    | CloudSessionHealth::DeviceRevoked { reason }
                    | CloudSessionHealth::AuthExpired { reason } => {
                        println!(
                            "Status:       disconnected ({reason} — run `vigill setup --login` to reconnect)"
                        );
                    }
                    CloudSessionHealth::Unreachable { reason } => {
                        println!("Status:       unreachable ({reason})");
                    }
                }
            } else {
                println!("Cloud sync:   not signed in (run `vigill login --server <URL>`)");
            }
        }
        Command::Daemon { action } => {
            let platform = DaemonPlatform::current();
            match action {
                DaemonCommand::Install { home } => {
                    let home_is_real = home.is_none();
                    let home_dir = match home {
                        Some(h) => h,
                        None => dirs::home_dir().context("could not resolve home directory")?,
                    };
                    let bin_path =
                        std::env::current_exe().unwrap_or_else(|_| PathBuf::from("vigill"));
                    let rep = install_daemon(
                        &home_dir,
                        platform,
                        &bin_path,
                        ledger.store_dir(),
                        workspace,
                    )?;
                    if home_is_real {
                        let act = activate_daemon(platform, &rep.service_path);
                        if act.started {
                            println!(
                                "Installed and started background watcher service ({:?}): {}\n  {}",
                                rep.platform,
                                rep.service_path.display(),
                                act.detail
                            );
                        } else {
                            println!(
                                "Installed background watcher service ({:?}): {}\nActivate with:\n  {}",
                                rep.platform,
                                rep.service_path.display(),
                                rep.activation_hint
                            );
                        }
                    } else {
                        println!(
                            "Installed background watcher service ({:?}): {}\nActivate with:\n  {}",
                            rep.platform,
                            rep.service_path.display(),
                            rep.activation_hint
                        );
                    }
                }
                DaemonCommand::Uninstall { home } => {
                    let home_is_real = home.is_none();
                    let home_dir = match home {
                        Some(h) => h,
                        None => dirs::home_dir().context("could not resolve home directory")?,
                    };
                    if home_is_real {
                        let service_path = daemon_service_path(&home_dir, platform);
                        let act = deactivate_daemon(platform, &service_path);
                        println!("Daemon stop: {}", act.detail);
                    }
                    let rep = uninstall_daemon(&home_dir, platform)?;
                    if home_is_real && platform == DaemonPlatform::LinuxSystemd {
                        let _ = std::process::Command::new("systemctl")
                            .args(["--user", "daemon-reload"])
                            .output();
                    }
                    println!(
                        "Removed background watcher service ({:?}): {}",
                        rep.platform,
                        rep.service_path.display()
                    );
                }
                DaemonCommand::Status { home } => {
                    let home_dir = match home {
                        Some(h) => h,
                        None => dirs::home_dir().context("could not resolve home directory")?,
                    };
                    let rep = daemon_status(&home_dir, platform);
                    let dlp_count =
                        DlpPolicy::load_or_empty(&ledger.store_dir().join("dlp_policy.json"))
                            .map(|p| p.rules.len())
                            .unwrap_or(0);
                    let audit_lines =
                        std::fs::read_to_string(ledger.store_dir().join("audit.jsonl"))
                            .map(|s| s.lines().count())
                            .unwrap_or(0);
                    let watched_dirs = known_transcript_dirs(&home_dir);
                    let cloud_state = match load_cloud_session(ledger.store_dir()) {
                        Ok(Some(s)) => format!("paired ({} -> {})", s.email, s.server_url),
                        _ => "local-only (run `vigill login --server <URL>`)".to_owned(),
                    };
                    println!(
                        "Vigill Daemon Health\n\
                         ------------------------------------------------------------\n\
                         Service manager : {:?}\n\
                         Unit status     : {}\n\
                         Unit path       : {}\n\
                         Store directory : {}\n\
                         Key fingerprint : {}\n\
                         Cloud auto-sync : {}\n\
                         DLP redaction   : 8 built-in + {} custom rule(s)\n\
                         Audit log       : {} recorded event(s)\n\
                         Watched dirs    : {} harness transcript dir(s) detected",
                        rep.platform,
                        rep.activation_hint,
                        rep.service_path.display(),
                        ledger.store_dir().display(),
                        ledger.key_fingerprint(),
                        cloud_state,
                        dlp_count,
                        audit_lines,
                        watched_dirs.len()
                    );
                }
            }
        }
        Command::Team { action } => match action {
            TeamCommand::Identity => {
                println!(
                    "Key fingerprint:  {}\nEd25519 pubkey:   {}\nX25519 pubkey:    {}",
                    ledger.key_fingerprint(),
                    ledger.verifying_key_hex(),
                    ledger.x25519_public_hex()
                );
            }
            TeamCommand::AddMember {
                id,
                name,
                ed25519,
                x25519,
                role,
            } => {
                let parsed_role = match role.to_ascii_lowercase().as_str() {
                    "owner" => TeamRole::Owner,
                    "admin" => TeamRole::Admin,
                    "member" => TeamRole::Member,
                    other => {
                        anyhow::bail!("invalid role `{other}` (expected owner, admin, or member)")
                    }
                };
                let added = ledger.team_keyring_mut().add_member(
                    id,
                    name,
                    parsed_role,
                    &ed25519,
                    &x25519,
                )?;
                ledger.save_team_keyring()?;
                println!(
                    "Added team member `{}` ({}) role={:?} fingerprint={}",
                    added.display_name, added.member_id, added.role, added.key_fingerprint
                );
            }
            TeamCommand::RevokeMember { target } => {
                if ledger.team_keyring_mut().revoke_member(&target) {
                    ledger.save_team_keyring()?;
                    println!("Revoked team member `{target}`.");
                } else {
                    println!("No team member matched `{target}`.");
                }
            }
            TeamCommand::List => {
                let members = &ledger.team_keyring().members;
                if members.is_empty() {
                    println!("Team keyring is empty.");
                } else {
                    for m in members {
                        let status = if m.revoked { "revoked" } else { "active" };
                        println!(
                            "{} | {} | {:?} | {} | {}",
                            m.key_fingerprint, m.member_id, m.role, status, m.display_name
                        );
                    }
                }
            }
            TeamCommand::Sync { vault, target } => {
                let rep = team_remote_sync(ledger, &vault, &target)?;
                println!(
                    "Team sync ({vault}) complete: bundles_read={}, imported={}, exported={}",
                    rep.bundles_read, rep.events_imported, rep.events_exported
                );
            }
        },
        Command::Forget { id, reason } => {
            let ctx = detect_repo_context(workspace)?;
            let active = ledger.list_active(&ctx.repo_id, &ctx.branch, false)?;
            let trimmed = id.trim();
            let matches: Vec<_> = active
                .into_iter()
                .filter(|c| {
                    c.id.as_str() == trimmed
                        || c.id.short() == trimmed
                        || c.id.short().starts_with(trimmed)
                        || c.id
                            .as_str()
                            .trim_start_matches("blake3:")
                            .starts_with(trimmed)
                })
                .collect();
            match matches.as_slice() {
                [] => anyhow::bail!("no active capsule matched `{trimmed}`"),
                [one] => {
                    ledger.archive(&one.id, &reason)?;
                    let _ = run_steward(ledger, workspace, &ctx.repo_id, &ctx.branch, Utc::now())?;
                    let _ = project_active_handoff(
                        ledger,
                        workspace,
                        &ctx,
                        RenderProfile::PlainMarkdown,
                        None,
                    )?;
                    println!("Archived capsule {} ({reason}).", one.id.short());
                }
                many => {
                    let ids: Vec<_> = many.iter().map(|c| c.id.short()).collect();
                    anyhow::bail!(
                        "prefix `{trimmed}` matched multiple active capsules: {}",
                        ids.join(", ")
                    );
                }
            }
        }
        Command::Uninstall { .. } => {}
        Command::Dream { action } => match action {
            DreamCommand::Run {
                mode,
                model,
                acp_command,
                dry_run,
                force,
                json,
            } => {
                let parsed_mode = mode.as_deref().map(DreamMode::from_str).transpose()?;
                let report = run_dream(
                    ledger,
                    workspace,
                    &DreamOptions {
                        mode: parsed_mode,
                        model,
                        acp_command,
                        dry_run,
                        force,
                        sync_cloud_config: true,
                    },
                )?;
                if json {
                    println!("{}", serde_json::to_string_pretty(&report)?);
                } else if let Some(ref reason) = report.skipped_reason {
                    println!(
                        "Dream skipped ({}, {}): {reason}",
                        report.mode, report.model
                    );
                } else {
                    println!(
                        "Dream {} complete ({}, {}): candidates={}, synthesized={}, resolved={}, archived={}, tokens={}, {}ms\n  {}",
                        if report.dry_run { "preview" } else { "run" },
                        report.mode,
                        report.model,
                        report.candidates_seen,
                        report.synthesized_created,
                        report.contradictions_resolved,
                        report.stale_archived,
                        report.tokens_used,
                        report.duration_ms,
                        report.summary
                    );
                }
            }
            DreamCommand::Config {
                mode,
                model,
                acp_agent,
                acp_command,
                provider,
                base_url,
                api_key,
                clear_api_key,
                enable,
                disable,
                idle_minutes,
                min_hours,
                min_new,
            } => {
                let mut cfg = load_dream_config(ledger.store_dir())?;
                let mut changed = false;
                if let Some(m) = mode {
                    cfg.mode = DreamMode::from_str(&m)?;
                    changed = true;
                }
                if let Some(m) = model {
                    cfg.model = if m.trim().is_empty() { None } else { Some(m) };
                    changed = true;
                }
                if let Some(a) = acp_agent {
                    cfg.acp_agent = Some(a);
                    changed = true;
                }
                if let Some(c) = acp_command {
                    cfg.acp_command = Some(c);
                    changed = true;
                }
                if let Some(p) = provider {
                    cfg.byok_provider = Some(ByokProvider::from_str(&p)?);
                    changed = true;
                }
                if let Some(u) = base_url {
                    cfg.byok_base_url = Some(u);
                    changed = true;
                }
                if clear_api_key {
                    cfg.byok_api_key = None;
                    changed = true;
                } else if let Some(k) = api_key {
                    cfg.byok_api_key = Some(k);
                    changed = true;
                }
                if enable {
                    cfg.enabled = true;
                    changed = true;
                }
                if disable {
                    cfg.enabled = false;
                    changed = true;
                }
                if let Some(v) = idle_minutes {
                    cfg.idle_minutes = v.max(5);
                    changed = true;
                }
                if let Some(v) = min_hours {
                    cfg.min_hours_between_runs = v.max(1);
                    changed = true;
                }
                if let Some(v) = min_new {
                    cfg.min_new_capsules = v.max(1);
                    changed = true;
                }
                if changed {
                    save_dream_config(ledger.store_dir(), &cfg)?;
                    println!(
                        "Saved Dream config (mode={}, enabled={}).",
                        cfg.mode, cfg.enabled
                    );
                } else {
                    let key_status = if cfg.byok_api_key.as_deref().is_some_and(|k| !k.is_empty()) {
                        "set (local only, 0600)"
                    } else {
                        "not set (or env var)"
                    };
                    println!(
                        "Dream config:\n  enabled: {}\n  mode: {}\n  model: {}\n  acp_agent: {}\n  byok_provider: {}\n  byok_api_key: {key_status}\n  idle_minutes: {}\n  min_hours_between_runs: {}\n  min_new_capsules: {}",
                        cfg.enabled,
                        cfg.mode,
                        cfg.model.as_deref().unwrap_or("(default)"),
                        cfg.acp_agent.as_deref().unwrap_or("agy"),
                        cfg.byok_provider.map_or("openai", ByokProvider::as_str),
                        cfg.idle_minutes,
                        cfg.min_hours_between_runs,
                        cfg.min_new_capsules
                    );
                }
            }
            DreamCommand::Models {
                mode,
                acp_command,
                json,
            } => {
                let parsed_mode = mode.as_deref().map(DreamMode::from_str).transpose()?;
                let models =
                    list_dream_models(ledger.store_dir(), parsed_mode, acp_command.as_deref())?;
                if json {
                    println!("{}", serde_json::to_string_pretty(&models)?);
                } else if models.is_empty() {
                    println!("No Dream models discovered.");
                } else {
                    for m in models {
                        let star = if m.recommended { "*" } else { " " };
                        println!(
                            "{star} [{}/{}] {}  —  {} ({})",
                            m.mode, m.provider, m.id, m.label, m.description
                        );
                    }
                }
            }
            DreamCommand::Status { json } => {
                let cfg = load_dream_config(ledger.store_dir())?;
                let state = load_dream_state(ledger.store_dir())?;
                if json {
                    let payload = serde_json::json!({
                        "enabled": cfg.enabled,
                        "mode": cfg.mode.as_str(),
                        "model": cfg.model,
                        "lastRunAt": state.last_run_at,
                        "lastRunCapsuleCount": state.last_run_capsule_count,
                        "recentRuns": state.recent_runs,
                    });
                    println!("{}", serde_json::to_string_pretty(&payload)?);
                } else {
                    println!(
                        "Dream status: enabled={}, mode={}, model={}, last_run={}",
                        cfg.enabled,
                        cfg.mode,
                        cfg.model.as_deref().unwrap_or("(default)"),
                        state
                            .last_run_at
                            .map_or_else(|| "never".to_owned(), |d| d.to_rfc3339())
                    );
                    for r in state.recent_runs.iter().take(10) {
                        println!(
                            "  {} | {}/{} | cand={} syn={} res={} arc={} tok={} {}ms",
                            r.timestamp.format("%Y-%m-%d %H:%M"),
                            r.mode,
                            r.model,
                            r.candidates_seen,
                            r.synthesized_created,
                            r.contradictions_resolved,
                            r.stale_archived,
                            r.tokens_used,
                            r.duration_ms
                        );
                    }
                }
            }
        },
    }
    Ok(())
}

fn resolve_cloud_target(
    store_dir: &Path,
    target: Option<&str>,
) -> Result<Option<CloudAuthSession>> {
    match target {
        Some(t) if t.starts_with("http://") || t.starts_with("https://") => {
            let mut session = load_cloud_session(store_dir)?.context(
                "not signed in to Vigill Cloud; run `vigill login --server <URL>` first",
            )?;
            session.server_url = t.trim_end_matches('/').to_owned();
            Ok(Some(session))
        }
        Some(_) => Ok(None),
        None => Ok(load_cloud_session(store_dir)?),
    }
}

fn default_device_name() -> String {
    std::env::var("HOSTNAME")
        .or_else(|_| std::env::var("COMPUTERNAME"))
        .unwrap_or_else(|_| format!("vigill-{}", std::env::consts::OS))
}

fn parse_kind(raw: &str) -> Result<MemoryKind> {
    match raw.to_ascii_lowercase().as_str() {
        "fact" => Ok(MemoryKind::Fact),
        "decision" => Ok(MemoryKind::Decision),
        "procedure" => Ok(MemoryKind::Procedure),
        "preference" => Ok(MemoryKind::Preference),
        "dead_end" | "dead-end" => Ok(MemoryKind::DeadEnd),
        other => anyhow::bail!("unknown memory kind `{other}`"),
    }
}

fn parse_step(spec: &str) -> PlanStep {
    let mut parts = spec.splitn(3, ':');
    let id = parts.next().unwrap_or("s1").to_owned();
    let status = match parts.next().unwrap_or("pending") {
        "done" => PlanStepStatus::Done,
        "in_progress" => PlanStepStatus::InProgress,
        "blocked" => PlanStepStatus::Blocked,
        _ => PlanStepStatus::Pending,
    };
    let summary = parts.next().unwrap_or(spec).to_owned();
    PlanStep {
        id,
        status,
        summary,
    }
}

fn parse_dead_end(spec: &str) -> DeadEnd {
    let (attempt, evidence) = spec
        .split_once("::")
        .map_or((spec, "failed"), |(a, e)| (a, e));
    DeadEnd {
        attempt: attempt.trim().to_owned(),
        failure_evidence: evidence.trim().to_owned(),
        trust_tier: TrustTier::T1VerifiedExecution,
        anchors: Vec::new(),
    }
}

fn parse_dirty(spec: &str) -> DirtyEditIntent {
    let (path, intent) = spec
        .split_once("::")
        .map_or((spec, "in-progress edit"), |(p, i)| (p, i));
    DirtyEditIntent {
        path: path.trim().to_owned(),
        intent: intent.trim().to_owned(),
    }
}

struct CloudLoginArgs {
    server: String,
    device_name: Option<String>,
    timeout_secs: u64,
    email: Option<String>,
    password_stdin: bool,
    direct: bool,
    signup: bool,
    accept_terms: bool,
    name: Option<String>,
    no_browser: bool,
    switch_account: bool,
    vault: Option<String>,
    new_vault: Option<String>,
    skip_sync: bool,
}

fn is_git_repository(workspace: &Path) -> bool {
    std::process::Command::new("git")
        .arg("-C")
        .arg(workspace)
        .args(["rev-parse", "--is-inside-work-tree"])
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .status()
        .is_ok_and(|s| s.success())
}

fn read_yes_no_prompt(prompt: &str, default_yes: bool) -> Result<bool> {
    let raw = read_line_prompt(prompt)?;
    match raw.trim().to_ascii_lowercase().as_str() {
        "" => Ok(default_yes),
        "y" | "yes" => Ok(true),
        "n" | "no" => Ok(false),
        _ => Ok(default_yes),
    }
}

fn parse_harness_selection(raw: &str, detected: &[HarnessKind]) -> Vec<HarnessKind> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.eq_ignore_ascii_case("skip") {
        return Vec::new();
    }
    let mut picked = Vec::new();
    for part in trimmed.split(',') {
        if let Ok(idx) = part.trim().parse::<usize>()
            && idx >= 1
            && let Some(h) = detected.get(idx - 1)
            && !picked.contains(h)
        {
            picked.push(*h);
        }
    }
    picked
}

struct ReattachVaultArgs<'a> {
    home: Option<&'a Path>,
    workspace: Option<&'a Path>,
    device_name: Option<&'a str>,
    vault: Option<&'a str>,
    new_vault: Option<&'a str>,
    interactive: bool,
    skip_sync: bool,
}

fn reattach_session_to_vault(
    ledger: &mut vigill::MemoryLedger,
    session: &mut CloudAuthSession,
    args: &ReattachVaultArgs<'_>,
) -> Result<()> {
    let dev_name = args
        .device_name
        .map(str::to_owned)
        .unwrap_or_else(default_device_name);
    let platform = current_platform_label();
    let vaults_resp = fetch_cloud_vaults(ledger.store_dir(), session)?;
    let target_vault_id = if let Some(new_name) = args.new_vault {
        let spin = Spinner::start(&format!("Creating vault `{new_name}`"));
        let created = create_cloud_vault(ledger.store_dir(), session, new_name)?;
        spin.finish_ok(&format!("Created vault `{}`", created.name));
        created.vault_id
    } else if let Some(v_arg) = args.vault {
        vaults_resp
            .vaults
            .iter()
            .find(|v| v.vault_id == v_arg || v.name.eq_ignore_ascii_case(v_arg))
            .map(|v| v.vault_id.clone())
            .ok_or_else(|| anyhow::anyhow!("no vault matched `{v_arg}`"))?
    } else if args.interactive && !vaults_resp.vaults.is_empty() {
        match prompt_vault_choice(
            &vaults_resp.vaults,
            &vaults_resp.plan,
            vaults_resp.max_vaults,
        )? {
            VaultSelection::Existing(vid) => vid,
            VaultSelection::CreateNew(name) => {
                let spin = Spinner::start(&format!("Creating vault `{name}`"));
                let created = create_cloud_vault(ledger.store_dir(), session, &name)?;
                spin.finish_ok(&format!("Created vault `{}`", created.name));
                created.vault_id
            }
        }
    } else {
        vaults_resp
            .vaults
            .first()
            .map(|v| v.vault_id.clone())
            .ok_or_else(|| anyhow::anyhow!("no cloud vaults returned for account"))?
    };

    let spin = Spinner::start("Attaching device with ML-KEM-768 PQC keys");
    let attached =
        match attach_device_to_vault(ledger, session, &target_vault_id, &dev_name, &platform) {
            Ok(a) => {
                spin.finish_ok(&format!(
                    "Device `{}` bound to vault `{}` (ML-KEM-768)",
                    a.device_name, a.vault.name
                ));
                a
            }
            Err(e) => {
                spin.finish_err(&format!("{e}"));
                return Err(e.into());
            }
        };

    save_cloud_session(ledger.store_dir(), session)?;
    println!(
        "Connected device `{}` ({}) as {} on {} · vault `{}` [ML-KEM-768].",
        attached.device_name,
        session.device_id,
        session.email,
        session.server_url,
        attached.vault.name
    );
    let _ = send_cloud_heartbeat(
        ledger,
        session,
        args.home,
        args.workspace,
        Duration::from_secs(4),
    );
    if !args.skip_sync
        && let Ok(rep) = cloud_sync(ledger, session)
    {
        println!(
            "Cloud sync complete (pulled={}, pushed={}).",
            rep.events_imported, rep.events_exported
        );
    }
    Ok(())
}

struct FreshLoginArgs {
    server: String,
    device_name: Option<String>,
    timeout_secs: u64,
    no_browser: bool,
    vault: Option<String>,
    new_vault: Option<String>,
    skip_sync: bool,
}

fn prompt_fresh_cloud_login(
    ledger: &mut vigill::MemoryLedger,
    home: Option<&Path>,
    workspace: Option<&Path>,
    args: FreshLoginArgs,
) -> Result<bool> {
    println!("Connect this device to Vigill Cloud for encrypted sync:");
    println!("  [1] Sign in with browser (one-click, recommended)");
    println!("  [2] Sign in with email & password");
    println!("  [3] Create new Vigill Cloud account");
    println!("  [4] Local-only mode (skip cloud sync)");
    let choice = read_line_prompt("Choose [1-4] (default 1): ")?;
    match choice.trim() {
        "" | "1" => {
            run_cloud_login_flow(
                ledger,
                home,
                workspace,
                CloudLoginArgs {
                    server: args.server,
                    device_name: args.device_name,
                    timeout_secs: args.timeout_secs,
                    email: None,
                    password_stdin: false,
                    direct: false,
                    signup: false,
                    accept_terms: false,
                    name: None,
                    no_browser: args.no_browser,
                    switch_account: false,
                    vault: args.vault,
                    new_vault: args.new_vault,
                    skip_sync: args.skip_sync,
                },
            )?;
            Ok(true)
        }
        "2" => {
            run_cloud_login_flow(
                ledger,
                home,
                workspace,
                CloudLoginArgs {
                    server: args.server,
                    device_name: args.device_name,
                    timeout_secs: args.timeout_secs,
                    email: None,
                    password_stdin: false,
                    direct: true,
                    signup: false,
                    accept_terms: false,
                    name: None,
                    no_browser: args.no_browser,
                    switch_account: false,
                    vault: args.vault,
                    new_vault: args.new_vault,
                    skip_sync: args.skip_sync,
                },
            )?;
            Ok(true)
        }
        "3" => {
            run_cloud_login_flow(
                ledger,
                home,
                workspace,
                CloudLoginArgs {
                    server: args.server,
                    device_name: args.device_name,
                    timeout_secs: args.timeout_secs,
                    email: None,
                    password_stdin: false,
                    direct: true,
                    signup: true,
                    accept_terms: false,
                    name: None,
                    no_browser: args.no_browser,
                    switch_account: false,
                    vault: args.vault,
                    new_vault: args.new_vault,
                    skip_sync: args.skip_sync,
                },
            )?;
            Ok(true)
        }
        _ => {
            println!("Vigill Cloud: skipped (run `vigill login` anytime to connect this device).");
            Ok(false)
        }
    }
}

struct SwitchAccountArgs {
    server: String,
    device_name: Option<String>,
    timeout_secs: u64,
    no_browser: bool,
    skip_sync: bool,
}

fn prompt_switch_account_flow(
    ledger: &mut vigill::MemoryLedger,
    home: Option<&Path>,
    workspace: Option<&Path>,
    args: SwitchAccountArgs,
) -> Result<bool> {
    let SwitchAccountArgs {
        server,
        device_name,
        timeout_secs,
        no_browser,
        skip_sync,
    } = args;
    println!("  [1] Switch account with browser");
    println!("  [2] Switch account with email & password");
    println!("  [3] Create a new Vigill Cloud account");
    println!("  [4] Keep current account");
    let choice = read_line_prompt("Choose [1-4] (default 1): ")?;
    match choice.trim() {
        "" | "1" => {
            run_cloud_login_flow(
                ledger,
                home,
                workspace,
                CloudLoginArgs {
                    server,
                    device_name,
                    timeout_secs,
                    email: None,
                    password_stdin: false,
                    direct: false,
                    signup: false,
                    accept_terms: false,
                    name: None,
                    no_browser,
                    switch_account: true,
                    vault: None,
                    new_vault: None,
                    skip_sync,
                },
            )?;
            Ok(true)
        }
        "2" => {
            run_cloud_login_flow(
                ledger,
                home,
                workspace,
                CloudLoginArgs {
                    server,
                    device_name,
                    timeout_secs,
                    email: None,
                    password_stdin: false,
                    direct: true,
                    signup: false,
                    accept_terms: false,
                    name: None,
                    no_browser,
                    switch_account: true,
                    vault: None,
                    new_vault: None,
                    skip_sync,
                },
            )?;
            Ok(true)
        }
        "3" => {
            run_cloud_login_flow(
                ledger,
                home,
                workspace,
                CloudLoginArgs {
                    server,
                    device_name,
                    timeout_secs,
                    email: None,
                    password_stdin: false,
                    direct: true,
                    signup: true,
                    accept_terms: false,
                    name: None,
                    no_browser,
                    switch_account: true,
                    vault: None,
                    new_vault: None,
                    skip_sync,
                },
            )?;
            Ok(true)
        }
        _ => {
            println!("Keeping current Vigill Cloud account.");
            Ok(false)
        }
    }
}

fn read_line_prompt(prompt: &str) -> Result<String> {
    let mut stdout = io::stdout();
    write!(stdout, "{prompt}")?;
    stdout.flush()?;
    let mut line = String::new();
    io::stdin().read_line(&mut line)?;
    Ok(line.trim().to_owned())
}

fn read_password_prompt(prompt: &str) -> Result<String> {
    if let Ok(env_pw) = std::env::var("VIGILL_PASSWORD")
        && !env_pw.is_empty()
    {
        return Ok(env_pw);
    }

    if !io::stdin().is_terminal() {
        let mut line = String::new();
        io::stdin().read_line(&mut line)?;
        return Ok(line.trim_end_matches(&['\r', '\n'][..]).to_owned());
    }

    let mut stdout = io::stdout();
    write!(stdout, "{prompt}")?;
    stdout.flush()?;

    #[cfg(unix)]
    {
        struct EchoRestore;
        impl Drop for EchoRestore {
            fn drop(&mut self) {
                let _ = std::process::Command::new("stty")
                    .arg("echo")
                    .stdin(std::process::Stdio::inherit())
                    .status();
            }
        }
        let disabled = std::process::Command::new("stty")
            .arg("-echo")
            .stdin(std::process::Stdio::inherit())
            .status()
            .is_ok_and(|s| s.success());
        let _guard = disabled.then_some(EchoRestore);
        let mut line = String::new();
        io::stdin().read_line(&mut line)?;
        drop(_guard);
        writeln!(stdout)?;
        let _ = stdout.flush();
        Ok(line.trim_end_matches(&['\r', '\n'][..]).to_owned())
    }
    #[cfg(windows)]
    {
        let out = std::process::Command::new("powershell")
            .args([
                "-NoProfile",
                "-Command",
                "$p = Read-Host -AsSecureString; [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($p))",
            ])
            .output()
            .context("failed to read password securely")?;
        writeln!(stdout)?;
        let _ = stdout.flush();
        Ok(String::from_utf8_lossy(&out.stdout)
            .trim_end_matches(&['\r', '\n'][..])
            .to_owned())
    }
}

fn run_cloud_login_flow(
    ledger: &mut vigill::MemoryLedger,
    home: Option<&Path>,
    workspace: Option<&Path>,
    args: CloudLoginArgs,
) -> Result<()> {
    let prev_email = load_cloud_session(ledger.store_dir())?.map(|s| s.email);
    let dev_name = args.device_name.unwrap_or_else(default_device_name);
    let platform = current_platform_label();
    let fp = ledger.key_fingerprint();
    let pqc_fp = ledger.pqc_fingerprint();
    let pqc_ek_hex = ledger.pqc_key().encaps_key_hex();
    let x25519_pub_hex = ledger.x25519_public_hex();
    let use_direct = args.direct || args.signup || args.email.is_some() || args.password_stdin;

    let mut session = if use_direct {
        let email = match args
            .email
            .map(|e| e.trim().to_owned())
            .filter(|e| !e.is_empty())
        {
            Some(e) => e,
            None => read_line_prompt("Email: ")?,
        };
        if email.is_empty() || !email.contains('@') {
            anyhow::bail!("enter a valid email address");
        }
        let password = if args.password_stdin {
            let mut line = String::new();
            io::stdin().read_line(&mut line)?;
            line.trim_end_matches(&['\r', '\n'][..]).to_owned()
        } else {
            read_password_prompt("Password: ")?
        };
        if password.is_empty() {
            anyhow::bail!("password cannot be empty");
        }
        let spin = Spinner::start("Signing in & registering ML-KEM-768 keys");
        let res = if args.signup {
            if !args.accept_terms {
                let base = args.server.trim_end_matches('/');
                if io::stdin().is_terminal() {
                    println!("Before creating an account, review:");
                    println!("  Terms of Service: {base}/terms");
                    println!("  Privacy Policy:   {base}/privacy");
                    let ans =
                        read_line_prompt("Accept Terms of Service and Privacy Policy? [y/N]: ")?;
                    if !matches!(ans.trim().to_ascii_lowercase().as_str(), "y" | "yes") {
                        anyhow::bail!(
                            "signup canceled: Terms of Service and Privacy Policy must be accepted"
                        );
                    }
                } else {
                    anyhow::bail!(
                        "non-interactive --signup requires --accept-terms (see {base}/terms and {base}/privacy)"
                    );
                }
            }
            let display_name = match args.name {
                Some(n) => Some(n),
                None if io::stdin().is_terminal() => {
                    let entered = read_line_prompt("Name (optional): ")?;
                    (!entered.is_empty()).then_some(entered)
                }
                None => None,
            };
            register_with_password_vault(
                &args.server,
                &email,
                &password,
                display_name.as_deref(),
                &dev_name,
                &platform,
                &fp,
                &pqc_fp,
                &pqc_ek_hex,
                &x25519_pub_hex,
                args.new_vault.as_deref(),
            )
        } else {
            login_with_password_vault(
                &args.server,
                &email,
                &password,
                &dev_name,
                &platform,
                &fp,
                &pqc_fp,
                &pqc_ek_hex,
                &x25519_pub_hex,
                args.vault.as_deref(),
                args.new_vault.as_deref(),
            )
        };
        match res {
            Ok(s) => {
                spin.finish_ok(&format!("Signed in as {}", s.email));
                s
            }
            Err(e) => {
                spin.finish_err(&format!("{e}"));
                return Err(e.into());
            }
        }
    } else {
        let handoff = authenticate_via_browser(
            &args.server,
            &dev_name,
            &platform,
            args.timeout_secs,
            !args.no_browser,
            args.switch_account,
        )?;
        let mut temp_session = CloudAuthSession {
            server_url: args.server.trim_end_matches('/').to_owned(),
            uid: handoff.uid,
            email: handoff.email,
            device_id: "cli".to_owned(),
            id_token: handoff.id_token,
            refresh_token: handoff.refresh_token,
            api_key: if handoff.api_key.is_empty() {
                "vigill-edge".to_owned()
            } else {
                handoff.api_key
            },
            key_fingerprint: fp.clone(),
            last_pull_seq: 0,
            pushed_event_keys: std::collections::BTreeSet::new(),
            vault_id: String::new(),
            vault_name: String::new(),
            plan: handoff.plan.clone(),
            max_vaults: handoff.max_vaults,
            pqc_algorithm: PQC_ALGORITHM.to_owned(),
            pqc_fingerprint: pqc_fp.clone(),
            vault_peers: Vec::new(),
        };

        let target_vault_id = if let Some(ref new_name) = args.new_vault {
            let spin = Spinner::start(&format!("Creating vault `{new_name}`"));
            let created = create_cloud_vault(ledger.store_dir(), &mut temp_session, new_name)?;
            spin.finish_ok(&format!("Created vault `{}`", created.name));
            created.vault_id
        } else if let Some(ref v_arg) = args.vault {
            handoff
                .vaults
                .iter()
                .find(|v| v.vault_id == *v_arg || v.name.eq_ignore_ascii_case(v_arg))
                .map(|v| v.vault_id.clone())
                .ok_or_else(|| anyhow::anyhow!("no vault matched `{v_arg}`"))?
        } else if io::stdin().is_terminal() && !handoff.vaults.is_empty() {
            match prompt_vault_choice(&handoff.vaults, &handoff.plan, handoff.max_vaults)? {
                VaultSelection::Existing(vid) => vid,
                VaultSelection::CreateNew(name) => {
                    let spin = Spinner::start(&format!("Creating vault `{name}`"));
                    let created = create_cloud_vault(ledger.store_dir(), &mut temp_session, &name)?;
                    spin.finish_ok(&format!("Created vault `{}`", created.name));
                    created.vault_id
                }
            }
        } else {
            handoff
                .vaults
                .first()
                .map(|v| v.vault_id.clone())
                .unwrap_or_default()
        };

        let spin = Spinner::start("Attaching device with ML-KEM-768 PQC keys");
        match attach_device_to_vault(
            ledger,
            &mut temp_session,
            &target_vault_id,
            &dev_name,
            &platform,
        ) {
            Ok(attached) => {
                spin.finish_ok(&format!(
                    "Device `{}` bound to vault `{}` (ML-KEM-768)",
                    attached.device_name, attached.vault.name
                ));
                temp_session
            }
            Err(e) => {
                spin.finish_err(&format!("{e}"));
                return Err(e.into());
            }
        }
    };

    save_cloud_session(ledger.store_dir(), &session)?;
    println!(
        "Connected device `{dev_name}` ({}) as {} on {} · vault `{}` [ML-KEM-768].",
        session.device_id,
        session.email,
        session.server_url,
        if session.vault_name.is_empty() {
            "Personal"
        } else {
            &session.vault_name
        }
    );
    if let Some(old_email) = prev_email
        && !old_email.is_empty()
        && !old_email.eq_ignore_ascii_case(&session.email)
    {
        println!("Switched account from {old_email} to {}.", session.email);
    }

    if let Err(err) = send_cloud_heartbeat(
        ledger,
        &mut session,
        home,
        workspace,
        Duration::from_secs(4),
    ) {
        tracing::debug!("post-login heartbeat skipped: {err}");
    }
    if !args.skip_sync
        && let Ok(rep) = cloud_sync(ledger, &mut session)
    {
        println!(
            "Initial encrypted sync complete (pulled={}, pushed={}).",
            rep.events_imported, rep.events_exported
        );
    }
    Ok(())
}

fn try_open_browser(url: &str) {
    let _ = vigill::open_browser_url(url);
}

struct UninstallArgs {
    home_dir: PathBuf,
    home_is_real: bool,
    store_dir: PathBuf,
    workspace: PathBuf,
    yes: bool,
    dry_run: bool,
    keep_data: bool,
    keep_binary: bool,
    clean_repo: bool,
}

fn is_build_target_binary(path: &Path) -> bool {
    let s = path.to_string_lossy().replace('\\', "/");
    s.contains("/target/debug/") || s.contains("/target/release/")
}

fn discover_installed_binaries(home_dir: &Path, home_is_real: bool) -> Vec<PathBuf> {
    let mut candidates = Vec::new();
    let names: &[&str] = if cfg!(windows) {
        &["vigill.exe", "khipu.exe", "vigill", "khipu"]
    } else {
        &["vigill", "khipu"]
    };

    for dir in [
        home_dir.join(".local").join("bin"),
        home_dir.join(".cargo").join("bin"),
    ] {
        for name in names {
            candidates.push(dir.join(name));
        }
    }
    #[cfg(windows)]
    {
        let win_bin = home_dir
            .join("AppData")
            .join("Local")
            .join("Vigill")
            .join("bin");
        for name in names {
            candidates.push(win_bin.join(name));
        }
    }

    if home_is_real
        && let Ok(exe) = std::env::current_exe()
        && !is_build_target_binary(&exe)
    {
        candidates.push(exe);
    }

    let mut found = Vec::new();
    let mut seen = std::collections::BTreeSet::new();
    for p in candidates {
        if !seen.insert(p.clone()) {
            continue;
        }
        if std::fs::symlink_metadata(&p).is_ok() {
            found.push(p);
        }
    }
    found
}

fn remove_binary_path(path: &Path) -> Result<bool> {
    let Ok(_) = std::fs::symlink_metadata(path) else {
        return Ok(false);
    };
    match std::fs::remove_file(path) {
        Ok(()) => Ok(true),
        #[cfg(windows)]
        Err(err) if err.kind() == io::ErrorKind::PermissionDenied => {
            // Windows locks the currently running executable; schedule a short deferred delete.
            let cmd = format!(
                "ping 127.0.0.1 -n 2 > NUL & del /F /Q \"{}\"",
                path.display()
            );
            let _ = std::process::Command::new("cmd").args(["/C", &cmd]).spawn();
            Ok(true)
        }
        Err(err) => Err(err).with_context(|| format!("failed to remove {}", path.display())),
    }
}

fn run_uninstall(args: UninstallArgs) -> Result<()> {
    let platform = DaemonPlatform::current();
    let service_path = daemon_service_path(&args.home_dir, platform);
    let daemon_exists = service_path.exists();
    let detected_harnesses = detect_installed_harnesses(&args.home_dir);
    let repo_has_artifacts = detect_repo_vigill_artifacts(&args.workspace);
    let store_exists = args.store_dir.exists();
    let cloud_auth_exists = args.store_dir.join("cloud_auth.json").exists();
    let binaries = if args.keep_binary {
        Vec::new()
    } else {
        discover_installed_binaries(&args.home_dir, args.home_is_real)
    };

    println!("Vigill Uninstall Plan:");
    println!(
        "  • Background daemon ({platform:?}): {}",
        if daemon_exists {
            service_path.display().to_string()
        } else {
            "not installed".to_owned()
        }
    );
    println!(
        "  • AI tool configs & global rules: {} detected harness(es) + legacy rules",
        detected_harnesses.len()
    );
    if args.clean_repo || repo_has_artifacts {
        println!(
            "  • Repository artifacts ({}): {}",
            args.workspace.display(),
            if repo_has_artifacts {
                "AGENTS.md pointer, Git hooks & .vigill/"
            } else {
                "none detected"
            }
        );
    }
    if args.keep_data {
        println!(
            "  • Local memory store ({}): KEEP (--keep-data)",
            args.store_dir.display()
        );
    } else {
        println!(
            "  • Local memory store ({}): {}",
            args.store_dir.display(),
            if store_exists {
                "remove (ledger, SQLite index & local keys)"
            } else {
                "not present"
            }
        );
    }
    if args.keep_binary {
        println!("  • CLI binaries: KEEP (--keep-binary)");
    } else if binaries.is_empty() {
        println!("  • CLI binaries: none found in standard install paths");
    } else {
        for b in &binaries {
            println!("  • CLI binary: {}", b.display());
        }
    }

    if args.dry_run {
        println!("\nDry run complete — no files or services were modified.");
        return Ok(());
    }

    let interactive = io::stdin().is_terminal() && !args.yes;
    if !io::stdin().is_terminal() && !args.yes {
        anyhow::bail!(
            "refusing to uninstall non-interactively without --yes (pass --dry-run to preview or --yes to confirm)"
        );
    }

    let mut do_repo = args.clean_repo;
    let mut do_data = !args.keep_data && store_exists;
    let mut do_binaries = !args.keep_binary && !binaries.is_empty();

    if interactive {
        println!();
        if !read_yes_no_prompt(
            "Uninstall Vigill background daemon and unregister AI coding tool integrations? [Y/n]: ",
            true,
        )? {
            println!("Uninstall canceled.");
            return Ok(());
        }
        if !do_repo && repo_has_artifacts {
            do_repo = read_yes_no_prompt(
                "Clean Vigill hooks, AGENTS.md pointer & .vigill/ from current repo? [Y/n]: ",
                true,
            )?;
        }
        if do_data {
            do_data = read_yes_no_prompt(
                &format!(
                    "Delete local memory store ({}, including ledger, SQLite index & keys)? [y/N]: ",
                    args.store_dir.display()
                ),
                false,
            )?;
        }
        if do_binaries {
            do_binaries =
                read_yes_no_prompt("Remove installed vigill CLI binaries? [Y/n]: ", true)?;
        }
    }

    // 1. Stop & remove background daemon
    if args.home_is_real {
        let act = deactivate_daemon(platform, &service_path);
        println!("Daemon stop: {}", act.detail);
    }
    let daemon_rep = uninstall_daemon(&args.home_dir, platform)?;
    if args.home_is_real && platform == DaemonPlatform::LinuxSystemd {
        let _ = std::process::Command::new("systemctl")
            .args(["--user", "daemon-reload"])
            .output();
    }
    println!(
        "Removed daemon unit ({:?}): {}",
        daemon_rep.platform,
        daemon_rep.service_path.display()
    );

    // 2. Clean AI tool configs & global rules
    let harness_rep = uninstall_harnesses(&args.home_dir)?;
    println!(
        "AI tools cleaned: {} config(s), {} rule/plugin path(s).",
        harness_rep.configs_cleaned.len(),
        harness_rep.rules_removed.len()
    );

    // 3. Optional repo artifacts
    if do_repo {
        let repo_rep = uninstall_repo_artifacts(&args.workspace)?;
        println!(
            "Repository cleaned: pointer_removed={}, hooks_cleaned={}, vigill_dir_removed={}.",
            repo_rep.pointer_removed, repo_rep.hooks_cleaned, repo_rep.vigill_dir_removed
        );
    }

    // 4. Optional local memory store
    if do_data && args.store_dir.exists() {
        if cloud_auth_exists {
            println!(
                "Note: your encrypted Vigill Cloud backups remain on vigill.dev (delete account anytime in Settings)."
            );
        }
        std::fs::remove_dir_all(&args.store_dir).with_context(|| {
            format!("failed to remove local store {}", args.store_dir.display())
        })?;
        println!("Removed local memory store: {}", args.store_dir.display());
    }

    // 5. Optional CLI binaries
    if do_binaries {
        let mut removed = 0usize;
        for b in &binaries {
            if remove_binary_path(b)? {
                println!("Removed binary: {}", b.display());
                removed += 1;
            }
        }
        if removed == 0 {
            println!("No binaries removed.");
        }
    }

    println!("\nVigill uninstall complete.");
    Ok(())
}
