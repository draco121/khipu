//! Minimal zero-touch CLI entrypoint for Vigill (`vigill`).

use anyhow::{Context, Result};
use chrono::Utc;
use clap::{CommandFactory, Parser, Subcommand};
use std::io::{self, IsTerminal, Write};
use std::path::{Path, PathBuf};
use std::str::FromStr;
use std::time::Duration;
use tracing_subscriber::EnvFilter;
use vigill::tui::{Spinner, play_logo_intro, run_semi_tui};
use vigill::{
    AccountDataKey, AdkResolution, BrainKind, BrainStore, BridgeConfig, ByokProvider,
    CloudAuthSession, CloudSessionHealth, DEFAULT_BRIDGE_PORT, DaemonPlatform, DlpPolicy,
    DreamMode, DreamOptions, DreamSchedule, EnsureAdkRequest, FindQuery, HarnessKind, MemoryLedger,
    NoteOrigin, PQC_ALGORITHM, SaveNoteInput, StatuslineFormat, TeamRole, WatchOptions,
    activate_daemon, authenticate_via_browser, auto_tap_machine_wide, brain_remote_pull,
    brain_remote_push, brain_remote_sync, check_brain_session_health, clear_cloud_session,
    cloud_pull_brain, cloud_push_brain, cloud_sync_brain, collect_brain_presence_snapshot,
    compute_machine_id_hash, current_platform_label, daemon_service_path, daemon_status,
    deactivate_daemon, deregister_cloud_device, detect_installed_harnesses,
    detect_repo_vigill_artifacts, ensure_local_adk, fetch_cloud_account, format_statusline,
    ingest_transcript_to_brain, install_daemon, install_git_hooks, install_harness_pointer,
    known_transcript_dirs, list_dream_models, load_cloud_session, load_dream_config,
    load_dream_state, load_or_create_bridge_token, login_with_password_single, mcp,
    register_device_after_handoff, register_with_password_single, render_impact_report,
    render_top_frame, run_brain_dream, run_watch, save_cloud_session, save_dream_config,
    send_brain_heartbeat, setup_harnesses, spawn_background_brain_push, start_bridge_server,
    team_remote_sync, uninstall_daemon, uninstall_harnesses, uninstall_repo_artifacts,
};

#[derive(Debug, Parser)]
#[command(
    name = "vigill",
    version,
    about = "Zero-touch atomic Markdown+YAML file brain for cross-vendor AI agent harnesses"
)]
struct Cli {
    /// Override the Vigill store directory (defaults to `~/.vigill` or `$VIGILL_HOME`).
    #[arg(long, env = "VIGILL_HOME", global = true)]
    store: Option<PathBuf>,

    /// Optional workspace directory used purely for `project_hint` attribution metadata.
    #[arg(long, short = 'w', global = true)]
    workspace: Option<PathBuf>,

    #[command(subcommand)]
    command: Option<Command>,
}

#[derive(Debug, Subcommand)]
enum Command {
    /// Optionally install an `AGENTS.md` pointer block and Git hooks in the current repo.
    Init,

    /// One-time 3-step setup wizard: AI tools -> Vigill Cloud sign-in & sync -> machine-wide daemon.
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
        /// Vigill Cloud email for direct terminal login/signup.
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
        /// Skip Vigill Cloud sign-in and configure local AI tools only.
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
        /// Skip background auto-sync daemon installation and startup.
        #[arg(long)]
        skip_daemon: bool,
        /// Skip the initial automatic cloud sync pass.
        #[arg(long)]
        skip_sync: bool,
        /// Optional printable recovery key (`VGL-...`) to unlock an existing account's ADK.
        #[arg(long)]
        recovery_key: Option<String>,
        /// Reset the cloud Account Data Key and start a fresh encrypted brain key.
        #[arg(long)]
        reset_cloud_key: bool,
    },

    /// Run one machine-wide tap + JIT maintenance + `_index.yaml` refresh cycle.
    Sync {
        /// Optional home directory override for transcript discovery.
        #[arg(long)]
        home: Option<PathBuf>,
    },

    /// Machine-wide event-driven watcher (`inotify`/`kqueue`) monitoring all AI tool transcripts and `~/.vigill/brain/`.
    Watch {
        /// Fallback periodic safety tick in seconds when no filesystem events occur.
        #[arg(long, default_value_t = 60)]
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

    /// Print a concise local value digest (active notes, dead ends guarded, inbox, secrets scrubbed).
    Impact {
        /// Emit structured JSON output.
        #[arg(long)]
        json: bool,
        /// Local companion bridge port to probe.
        #[arg(long, default_value_t = DEFAULT_BRIDGE_PORT)]
        bridge_port: u16,
    },

    /// Display a live terminal instrument monitor of local Vigill activity.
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

    /// Start the local companion loopback UI/API (`127.0.0.1`) to browse `~/.vigill/brain/` offline.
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

    /// Save an atomic Markdown+YAML note with JIT scrubbing, auto-labeling, dedupe, and linking.
    Remember {
        /// Short note title.
        #[arg(long, short = 't')]
        title: String,
        /// Markdown body.
        #[arg(long, short = 'b')]
        body: String,
        /// Role folder (`decision`, `dead-end`, `fact`, `preference`, `procedure`, `milestone`, `inbox`).
        #[arg(long, default_value = "fact")]
        kind: String,
        /// Comma-separated content labels.
        #[arg(long, value_delimiter = ',')]
        tags: Vec<String>,
        /// Pin note to protect from Dream pruning and passive cooling.
        #[arg(long)]
        pinned: bool,
        /// Originating AI tool slug.
        #[arg(long, default_value = "generic")]
        harness: String,
    },

    /// Record a durable `dead-ends/*.md` note so future agents never repeat a failed approach.
    DeadEnd {
        /// What approach was attempted.
        #[arg(long)]
        attempt: String,
        /// Concrete failure evidence.
        #[arg(long)]
        evidence: String,
        /// Originating AI tool slug.
        #[arg(long, default_value = "generic")]
        harness: String,
    },

    /// Save machine-local ephemeral WIP (`~/.vigill/local_wip.md`, never synced to cloud).
    Checkpoint {
        /// Active workstream objective.
        #[arg(long)]
        objective: String,
        /// Dead-ends formatted as `attempt::evidence` (saved as durable `dead-ends/*.md`).
        #[arg(long = "dead-end")]
        dead_ends: Vec<String>,
        /// Open ambiguities (repeatable).
        #[arg(long = "question")]
        questions: Vec<String>,
        /// Outgoing tool slug.
        #[arg(long, default_value = "generic")]
        harness: String,
    },

    /// Search `~/.vigill/brain/` via hybrid FTS5 + content labels + 256d embeddings.
    Recall {
        /// Search keywords (empty lists recent active notes).
        #[arg(default_value = "")]
        query: String,
        /// Maximum hits to return.
        #[arg(long, short = 'n', default_value_t = 8)]
        limit: usize,
        /// Optional kind filter.
        #[arg(long)]
        kind: Option<String>,
        /// Optional content label filter.
        #[arg(long)]
        label: Option<String>,
        /// Include `archive/` notes.
        #[arg(long)]
        archive: bool,
        /// Optional minimum pre-RRF raw confidence bar (`0.0` disables abstention gating).
        #[arg(long)]
        min_confidence: Option<f32>,
    },

    /// Display the compact Level 0 `_index.yaml` brain map and local WIP preview.
    Brief {
        /// Emit structured JSON output.
        #[arg(long)]
        json: bool,
    },

    /// Open a note verbatim with its 1-hop linked neighbors and backlinks.
    Inspect {
        /// Note ID, short prefix, or relative path inside `brain/`.
        id: String,
        /// Emit structured JSON output.
        #[arg(long)]
        json: bool,
    },

    /// Show chronological history across active and archived brain notes.
    Timeline {
        /// Optional trailing window in days (e.g. `90`).
        #[arg(long)]
        days: Option<i64>,
        /// Maximum entries to return.
        #[arg(long, short = 'n', default_value_t = 20)]
        limit: usize,
        /// Emit structured JSON output.
        #[arg(long)]
        json: bool,
    },

    /// Incrementally ingest one JSONL transcript into `dead-ends/` and `inbox/`.
    Tap {
        /// Path to the JSONL transcript file.
        transcript: PathBuf,
        /// Source harness slug.
        #[arg(long, default_value = "generic")]
        harness: String,
    },

    /// Rebuild the disposable SQLite FTS5 + vector accelerator and `_index.yaml` from `brain/**/*.md`.
    Rebuild,

    /// End-to-end encrypted (`XChaCha20-Poly1305` ADK) multi-device sync over Vigill Cloud, local dir, or Git repo.
    Remote {
        #[command(subcommand)]
        action: RemoteCommand,
    },

    /// Sign in to Vigill Cloud and register/deduplicate this physical machine (`machine_id_hash`).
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
        /// Vigill Cloud email for direct terminal login/signup.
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
        /// Optional printable recovery key (`VGL-...`) to unlock an existing account's ADK.
        #[arg(long)]
        recovery_key: Option<String>,
        /// Reset the cloud Account Data Key and start a fresh encrypted brain key.
        #[arg(long)]
        reset_cloud_key: bool,
    },

    /// Open the interactive inline semi-TUI command deck.
    Tui,

    /// Clear local Vigill Cloud authentication tokens (local `~/.vigill/brain/` is never touched).
    Logout,

    /// Display local key fingerprints, deterministic machine hash, and cloud account status.
    Whoami,

    /// Install, inspect, or remove the machine-wide OS background watcher (`systemd`/`launchd`).
    Daemon {
        #[command(subcommand)]
        action: DaemonCommand,
    },

    /// Manage multi-signer team keyrings and X25519 envelope-encrypted shared repository vaults.
    Team {
        #[command(subcommand)]
        action: TeamCommand,
    },

    /// Periodic & on-demand Dream consolidation over `~/.vigill/brain/` (`local`, `acp`, `managed`, or `byok`).
    Dream {
        #[command(subcommand)]
        action: DreamCommand,
    },

    /// Archive a brain note to `archive/` (`status: cold`).
    Forget {
        /// Note ID, short prefix, or relative path inside `brain/`.
        id: String,
        /// Optional archival reason recorded in audit log.
        #[arg(long, default_value = "pruned")]
        reason: String,
    },

    /// Manage offline neural embedding models (`hash-256`, `potion-retrieval-32M`, `potion-base-8M`)
    /// and optional fine-tuned memory-lookup adapters.
    Model {
        /// Model subcommand.
        #[command(subcommand)]
        action: ModelCommand,
    },

    /// Uninstall Vigill (deregisters device from cloud, stops daemon, unregisters AI tools, optionally removes data & binaries).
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
        /// Keep the local memory store (`~/.vigill`) including brain files and keys.
        #[arg(long)]
        keep_data: bool,
        /// Keep the installed `vigill` / `khipu` CLI binaries.
        #[arg(long)]
        keep_binary: bool,
        /// Also remove optional repo hooks, pointer block, and `.vigill/` from current workspace.
        #[arg(long)]
        clean_repo: bool,
    },
}

#[derive(Debug, Subcommand)]
enum ModelCommand {
    /// Show active embedder, quantization, RAM footprint, and adapter status.
    Status {
        /// Emit structured JSON output.
        #[arg(long)]
        json: bool,
    },
    /// Download a curated offline `Model2Vec` preset from `HuggingFace`.
    Download {
        /// Model preset (`potion-retrieval-32M` or `potion-base-8M`).
        #[arg(long, default_value = vigill::DEFAULT_NEURAL_MODEL_NAME)]
        name: String,
        /// Select this model immediately after download.
        #[arg(long)]
        select: bool,
    },
    /// Select the active embedder saved in `<store_dir>/embedder.json`.
    Select {
        /// Model name (`hash-256`, `potion-retrieval-32M`, or `potion-base-8M`).
        name: String,
        /// Keep table `i8`-quantized in RAM (default true; saves 4x RAM).
        #[arg(long)]
        no_quantize: bool,
        /// Optional explicit directory containing `tokenizer.json` and `model.safetensors`.
        #[arg(long)]
        model_dir: Option<PathBuf>,
        /// Optional minimum raw confidence bar override (`0.0` disables abstention gating).
        #[arg(long)]
        min_confidence: Option<f32>,
    },
}

#[derive(Debug, Subcommand)]
enum DreamCommand {
    /// Run a Dream consolidation pass across `~/.vigill/brain/`.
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
        /// Preview the consolidation plan without modifying files.
        #[arg(long)]
        dry_run: bool,
        /// Ignore periodic schedule and inbox threshold gates.
        #[arg(long)]
        force: bool,
        /// Consolidate only `inbox/` captures without advancing the full Dream schedule.
        #[arg(long)]
        inbox_only: bool,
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
        /// Periodic schedule (`daily`, `weekly`, or `manual`).
        #[arg(long)]
        schedule: Option<String>,
        /// Early-trigger `inbox/` threshold count for full Dream.
        #[arg(long)]
        inbox_threshold: Option<usize>,
        /// Async background `inbox/` micro-dream trigger threshold (default 4).
        #[arg(long)]
        micro_threshold: Option<usize>,
        /// Cooldown seconds between automatic `inbox/` micro-dream passes (default 300).
        #[arg(long)]
        micro_cooldown_secs: Option<u64>,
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
        /// Enable automatic periodic dreaming.
        #[arg(long)]
        enable: bool,
        /// Disable automatic periodic dreaming.
        #[arg(long)]
        disable: bool,
    },
    /// List available Dream models across modes.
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
    /// Show recent Dream runs and schedule configuration.
    Status {
        /// Emit structured JSON output.
        #[arg(long)]
        json: bool,
    },
}

#[derive(Debug, Subcommand)]
enum TeamCommand {
    /// Print this machine's public Ed25519 verifying key, X25519 public key, and fingerprint.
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
    /// Revoke a teammate by key fingerprint or member ID.
    RevokeMember {
        /// Key fingerprint or member ID to revoke.
        target: String,
    },
    /// List all members currently in the local team keyring.
    List,
    /// Two-way zero-knowledge X25519 envelope sync with a shared team vault directory/Git repo.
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
    /// Encrypt and push changed brain `.md` files to Vigill Cloud or a local directory/Git repo.
    Push {
        /// Optional sync target (`https://...`, local dir, or omit for signed-in Vigill Cloud).
        target: Option<String>,
    },
    /// Pull, verify signatures, decrypt, and apply LWW brain file updates.
    Pull {
        /// Optional sync target (`https://...`, local dir, or omit for signed-in Vigill Cloud).
        target: Option<String>,
    },
    /// Two-way pull + push encrypted brain file sync.
    Sync {
        /// Optional sync target (`https://...`, local dir, or omit for signed-in Vigill Cloud).
        target: Option<String>,
    },
}

#[derive(Debug, Subcommand)]
enum DaemonCommand {
    /// Install the machine-wide OS background watcher (`systemd`/`launchd`/Windows startup).
    Install {
        /// Override home directory where the service file is written.
        #[arg(long)]
        home: Option<PathBuf>,
    },
    /// Remove the OS background watcher service definition.
    Uninstall {
        /// Override home directory.
        #[arg(long)]
        home: Option<PathBuf>,
    },
    /// Show whether the machine-wide background watcher service is installed.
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
    if let Some(Command::Team { action }) = cli.command {
        let mut ledger = MemoryLedger::open(&store_dir)
            .with_context(|| format!("failed to open team keyring at {}", store_dir.display()))?;
        return run_team(action, &mut ledger);
    }

    let mut brain = BrainStore::open(&store_dir)
        .with_context(|| format!("failed to open Vigill brain at {}", store_dir.display()))?;

    match cli.command {
        Some(cmd) => run(cmd, &mut brain, &workspace),
        None => {
            if io::stdin().is_terminal() && io::stdout().is_terminal() {
                Ok(run_semi_tui(&mut brain, &workspace)?)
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
    Ok(home.join(".vigill"))
}

fn run_team(action: TeamCommand, ledger: &mut MemoryLedger) -> Result<()> {
    match action {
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
                other => anyhow::bail!("invalid role `{other}` (expected owner, admin, or member)"),
            };
            let added =
                ledger
                    .team_keyring_mut()
                    .add_member(id, name, parsed_role, &ed25519, &x25519)?;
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
    }
    Ok(())
}

fn run(command: Command, brain: &mut BrainStore, workspace: &Path) -> Result<()> {
    let project_hint = workspace
        .file_name()
        .and_then(|n| n.to_str())
        .map(|s| s.to_ascii_lowercase());

    match command {
        Command::Init => {
            let pointer_updated = install_harness_pointer(&workspace.join("AGENTS.md"))?;
            let hooks_installed = install_git_hooks(workspace)?;
            println!(
                "Initialized optional repo pointer (AGENTS.md updated: {pointer_updated}, Git hooks installed: {hooks_installed}).\nNote: Vigill now operates machine-wide via ~/.vigill/brain/ and does not require per-repo init."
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
            skip_daemon,
            skip_sync,
            recovery_key,
            reset_cloud_key,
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
                    "Vigill Setup — configure AI tools, encrypted cloud sync & machine-wide daemon in 3 steps.\n"
                );
            }

            // Step 1/3: AI Coding Tools
            let mut tools_summary = String::from("0 configured");
            if interactive {
                println!("[1/3] AI coding tools (MCP server & global file-brain rules)");
            }
            let selected_targets = if interactive && explicit_targets.is_empty() {
                let detected = detect_installed_harnesses(&home_dir);
                if detected.is_empty() {
                    Some(Vec::new())
                } else {
                    let labels: Vec<String> = detected.iter().map(|h| format!("{h:?}")).collect();
                    println!("Detected tools: {}", labels.join(", "));
                    if read_yes_no_prompt(
                        "Register Vigill MCP & file-brain rules for all detected tools? [Y/n]: ",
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
                        "No installed AI tool directories detected under {}. Pass `--harness claude-code` to register explicitly.",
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

            // Step 2/3: Vigill Cloud sign-in & encrypted brain sync
            if interactive {
                println!("\n[2/3] Vigill Cloud sign-in & encrypted brain sync");
            }
            let explicit_auth = email.is_some()
                || direct
                || signup
                || password_stdin
                || login
                || switch_account
                || recovery_key.is_some()
                || reset_cloud_key;
            let existing = load_cloud_session(brain.store_dir())?;
            let mut cloud_summary = String::from("local-only");

            if local_only {
                println!("Vigill Cloud: skipped (--local-only).");
            } else if explicit_auth {
                run_cloud_login_flow(
                    brain,
                    Some(&home_dir),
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
                        recovery_key,
                        reset_cloud_key,
                        skip_sync,
                    },
                )?;
                if let Ok(Some(s)) = load_cloud_session(brain.store_dir()) {
                    cloud_summary = format!("{} ({})", s.email, s.device_id);
                }
            } else if let Some(mut session) = existing {
                let health = check_brain_session_health(
                    brain,
                    &mut session,
                    Some(&home_dir),
                    Duration::from_secs(5),
                );
                match health {
                    CloudSessionHealth::Active => {
                        println!(
                            "Vigill Cloud: currently signed in as {} (device {}) on {}.",
                            session.email, session.device_id, session.server_url
                        );
                        if !skip_sync {
                            match cloud_sync_brain(brain, &mut session) {
                                Ok(rep) => println!(
                                    "Brain sync complete (pulled={}, pushed={}).",
                                    rep.events_imported, rep.events_exported
                                ),
                                Err(err) => println!("Brain sync deferred: {err}"),
                            }
                        }
                        cloud_summary = format!("{} ({})", session.email, session.device_id);
                    }
                    CloudSessionHealth::DeviceMissing { reason }
                    | CloudSessionHealth::DeviceRevoked { reason }
                    | CloudSessionHealth::AuthExpired { reason } => {
                        println!(
                            "Saved session for {} is disconnected ({reason}). Re-authenticating...",
                            session.email
                        );
                        if interactive {
                            if prompt_fresh_cloud_login(
                                brain,
                                Some(&home_dir),
                                FreshLoginArgs {
                                    server,
                                    device_name,
                                    timeout_secs,
                                    no_browser,
                                    recovery_key,
                                    reset_cloud_key,
                                    skip_sync,
                                },
                            )? && let Ok(Some(s)) = load_cloud_session(brain.store_dir())
                            {
                                cloud_summary = format!("{} ({})", s.email, s.device_id);
                            } else {
                                cloud_summary = "disconnected".to_owned();
                            }
                        } else {
                            cloud_summary = "disconnected (run `vigill setup --login`)".to_owned();
                        }
                    }
                    CloudSessionHealth::Unreachable { reason } => {
                        println!(
                            "Vigill Cloud unreachable ({reason}); keeping saved session for offline use."
                        );
                        cloud_summary = "offline (saved session kept)".to_owned();
                    }
                }
            } else if interactive {
                if prompt_fresh_cloud_login(
                    brain,
                    Some(&home_dir),
                    FreshLoginArgs {
                        server,
                        device_name,
                        timeout_secs,
                        no_browser,
                        recovery_key,
                        reset_cloud_key,
                        skip_sync,
                    },
                )? && let Ok(Some(s)) = load_cloud_session(brain.store_dir())
                {
                    cloud_summary = format!("{} ({})", s.email, s.device_id);
                }
            } else {
                println!(
                    "Vigill Cloud: not signed in (run `vigill setup --login` or `vigill login`)."
                );
            }

            // Step 3/3: Machine-wide background watcher daemon
            if interactive {
                println!("\n[3/3] Machine-wide background watcher daemon");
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
                            "Install & start machine-wide auto-sync daemon ({platform:?})? [Y/n]: "
                        ),
                        true,
                    )?
                } else {
                    true
                };
                if do_daemon {
                    let bin_path =
                        std::env::current_exe().unwrap_or_else(|_| PathBuf::from(&command));
                    let rep = install_daemon(&home_dir, platform, &bin_path, brain.store_dir())?;
                    if home_is_real {
                        let act = activate_daemon(platform, &rep.service_path);
                        if act.started {
                            daemon_summary = format!("running ({platform:?})");
                            println!("Background daemon active: {}", act.detail);
                            if let Ok(Some(mut sess)) = load_cloud_session(brain.store_dir()) {
                                let _ = send_brain_heartbeat(
                                    brain,
                                    &mut sess,
                                    Some(&home_dir),
                                    Duration::from_secs(4),
                                );
                            }
                        } else {
                            daemon_summary = format!("installed ({platform:?})");
                            println!(
                                "Installed machine-wide watcher ({platform:?}): {}\nActivate with:\n  {}",
                                rep.service_path.display(),
                                rep.activation_hint
                            );
                        }
                    } else {
                        daemon_summary = format!("installed ({platform:?})");
                        println!(
                            "Installed machine-wide watcher ({platform:?}): {}",
                            rep.service_path.display()
                        );
                    }
                } else {
                    println!("Skipped background daemon installation.");
                }
            }

            println!(
                "\nSetup complete — Tools: {tools_summary} | Cloud: {cloud_summary} | Daemon: {daemon_summary}"
            );
        }
        Command::Sync { home } => {
            let effective_home = home.or_else(dirs::home_dir);
            let tapped = match effective_home.as_deref() {
                Some(h) => auto_tap_machine_wide(brain, h)?,
                None => vigill::TapSummary::default(),
            };
            let maintain = brain.jit_maintain(Utc::now())?;
            let counts = brain.telemetry_counts();
            println!(
                "Brain synced: tapped={}, cooled={}, active={}, inbox={}, archive={}",
                tapped.capsules_ingested,
                maintain.cooled_to_archive,
                counts.active_notes,
                counts.inbox_notes,
                counts.archive_notes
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
                brain,
                &WatchOptions {
                    home,
                    debounce: Duration::from_millis(debounce_ms.max(10)),
                    fallback_interval: Duration::from_secs(interval.max(1)),
                    max_cycles,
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
            let snap =
                collect_brain_presence_snapshot(brain, dirs::home_dir().as_deref(), bridge_port)?;
            println!("{}", format_statusline(&snap, fmt));
        }
        Command::Impact { json, bridge_port } => {
            let snap =
                collect_brain_presence_snapshot(brain, dirs::home_dir().as_deref(), bridge_port)?;
            if json {
                println!("{}", serde_json::to_string_pretty(&snap)?);
            } else {
                let activity = brain.recent_audit_events(25);
                print!("{}", render_impact_report(&snap, &activity));
            }
        }
        Command::Top {
            interval_ms,
            once,
            bridge_port,
        } => {
            let delay = Duration::from_millis(interval_ms.max(250));
            let store_dir = brain.store_dir().to_path_buf();
            let home = dirs::home_dir();
            loop {
                let current_brain = BrainStore::open(&store_dir)?;
                let snap =
                    collect_brain_presence_snapshot(&current_brain, home.as_deref(), bridge_port)?;
                let activity = current_brain.recent_audit_events(12);
                if once {
                    print!("{}", render_top_frame(&snap, &activity, bridge_port));
                    break;
                }
                print!(
                    "\x1b[2J\x1b[H{}",
                    render_top_frame(&snap, &activity, bridge_port)
                );
                let _ = io::stdout().flush();
                std::thread::sleep(delay);
            }
        }
        Command::Ui {
            port,
            print_token,
            static_dir,
            no_open,
        } => {
            let store_dir = brain.store_dir().to_path_buf();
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
                    let _ = vigill::open_browser_url(&local_url);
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
            mcp::serve_stdio(brain, workspace, stdin.lock(), stdout.lock())?;
        }
        Command::Remember {
            title,
            body,
            kind,
            tags,
            pinned,
            harness,
        } => {
            let parsed_kind = BrainKind::from_str(&kind)?;
            let outcome = brain.save(SaveNoteInput {
                kind: parsed_kind,
                title,
                body,
                labels: tags,
                pinned,
                origin: Some(NoteOrigin {
                    device: std::env::var("HOSTNAME").ok(),
                    tool: Some(harness),
                    project_hint,
                    branch_hint: None,
                }),
                ..Default::default()
            })?;
            spawn_background_brain_push(brain.store_dir().to_path_buf());
            let verb = match outcome {
                vigill::SaveOutcome::Created(_) => "Saved",
                vigill::SaveOutcome::Corroborated(_) => "Corroborated",
            };
            let n = outcome.note();
            println!(
                "{verb} note {} ({}, labels=[{}], links={})",
                n.id,
                n.rel_path(),
                n.labels.join(", "),
                n.links.len()
            );
        }
        Command::DeadEnd {
            attempt,
            evidence,
            harness,
        } => {
            let outcome = brain.save(SaveNoteInput {
                kind: BrainKind::DeadEnd,
                title: format!("Dead-end: {attempt}"),
                body: format!("Attempt: {attempt}\nFailure evidence: {evidence}"),
                labels: vec!["dead-end".to_owned()],
                confidence: Some(0.9),
                origin: Some(NoteOrigin {
                    device: std::env::var("HOSTNAME").ok(),
                    tool: Some(harness),
                    project_hint,
                    branch_hint: None,
                }),
                ..Default::default()
            })?;
            spawn_background_brain_push(brain.store_dir().to_path_buf());
            println!(
                "Recorded dead-end {} ({})",
                outcome.note().id,
                outcome.note().rel_path()
            );
        }
        Command::Checkpoint {
            objective,
            dead_ends,
            questions,
            harness,
        } => {
            let mut md = format!(
                "# Local WIP\n\nUpdated: {}\n\n## Objective\n{objective}\n",
                Utc::now().to_rfc3339()
            );
            if !questions.is_empty() {
                md.push_str("\n## Open Questions\n");
                for q in &questions {
                    md.push_str(&format!("- {q}\n"));
                }
            }
            let wip_path = brain.save_local_wip(&md)?;
            for spec in &dead_ends {
                let (attempt, evidence) = spec
                    .split_once("::")
                    .map_or((spec.as_str(), "failed"), |(a, e)| (a.trim(), e.trim()));
                let _ = brain.save(SaveNoteInput {
                    kind: BrainKind::DeadEnd,
                    title: format!("Dead-end: {attempt}"),
                    body: format!("Attempt: {attempt}\nFailure evidence: {evidence}"),
                    labels: vec!["dead-end".to_owned()],
                    origin: Some(NoteOrigin {
                        device: std::env::var("HOSTNAME").ok(),
                        tool: Some(harness.clone()),
                        project_hint: project_hint.clone(),
                        branch_hint: None,
                    }),
                    ..Default::default()
                })?;
            }
            println!("Saved machine-local WIP -> {}", wip_path.display());
        }
        Command::Recall {
            query,
            limit,
            kind,
            label,
            archive,
            min_confidence,
        } => {
            let parsed_kind = kind.as_deref().map(BrainKind::from_str).transpose()?;
            let res = brain.find_with_abstention(&FindQuery {
                query,
                kind: parsed_kind,
                label,
                status: None,
                include_archive: archive,
                project_hint,
                min_confidence,
                limit,
            })?;
            if res.abstained {
                println!(
                    "No confident match in ~/.vigill/brain/ (top_raw_confidence={:.3} < min={:.3}).",
                    res.top_raw_confidence, res.min_confidence_used
                );
                return Ok(());
            }
            for h in res.hits {
                let pin_mark = if h.note.pinned { " [pinned]" } else { "" };
                println!(
                    "[{} | {}]{pin_mark} {} ({}, score={:.3}, conf={:.2})\n  {}\n  {}\n",
                    h.note.kind.as_str(),
                    h.note.status.as_str(),
                    h.note.id,
                    h.note.labels.join(", "),
                    h.score,
                    h.raw_confidence,
                    h.note.title,
                    h.note.summary
                );
            }
        }
        Command::Brief { json } => {
            let map = brain.map()?;
            if json {
                println!("{}", serde_json::to_string_pretty(&map)?);
            } else {
                println!("{}", map.index_yaml);
                if let Some(wip) = map.local_wip {
                    println!("--- Local WIP (machine-only) ---\n{wip}");
                }
            }
        }
        Command::Inspect { id, json } => {
            let opened = brain.open_note(&id)?;
            if json {
                println!("{}", serde_json::to_string_pretty(&opened)?);
            } else {
                let n = &opened.note;
                println!(
                    "{} [{} | {} | access={}]\nPath:   {}\nLabels: {}\nTitle:  {}\n\n{}",
                    n.id,
                    n.kind.as_str(),
                    n.status.as_str(),
                    n.access_count,
                    opened.rel_path,
                    n.labels.join(", "),
                    n.title,
                    n.body
                );
                if !opened.linked_neighbors.is_empty() {
                    println!("\nLinks:");
                    for l in &opened.linked_neighbors {
                        println!("  -> {} ({})", l.rel_path, l.title);
                    }
                }
                if !opened.backlinks.is_empty() {
                    println!("\nBacklinks:");
                    for b in &opened.backlinks {
                        println!("  <- {} ({})", b.rel_path, b.title);
                    }
                }
            }
        }
        Command::Timeline { days, limit, json } => {
            let entries = brain.timeline(days, limit)?;
            if json {
                println!("{}", serde_json::to_string_pretty(&entries)?);
            } else if entries.is_empty() {
                println!("No brain notes found.");
            } else {
                for e in entries {
                    println!(
                        "{}  {}  [{} | {}] {}\n  {}",
                        e.updated_at.format("%Y-%m-%d %H:%M"),
                        e.id,
                        e.kind.as_str(),
                        e.status.as_str(),
                        e.title,
                        e.summary
                    );
                }
            }
        }
        Command::Tap {
            transcript,
            harness,
        } => {
            let parsed_harness = HarnessKind::from_str(&harness)?;
            let summary = ingest_transcript_to_brain(
                brain,
                &transcript,
                parsed_harness,
                project_hint.as_deref(),
            )?;
            println!(
                "Tapped {} new line(s) from {:?}; saved {} note(s).",
                summary.lines_scanned, parsed_harness, summary.capsules_ingested
            );
        }
        Command::Rebuild => {
            let rep = brain.rebuild_index()?;
            println!(
                "Rebuilt brain SQLite FTS5 + vector index and _index.yaml ({} indexed, {} skipped).",
                rep.notes_indexed, rep.files_skipped
            );
        }
        Command::Remote { action } => match action {
            RemoteCommand::Push { target } => {
                if let Some(mut session) =
                    resolve_cloud_target(brain.store_dir(), target.as_deref())?
                {
                    let report = cloud_push_brain(brain, &mut session, Duration::from_secs(15))?;
                    println!(
                        "Pushed {} encrypted brain file(s) -> {}",
                        report.events_exported, session.server_url
                    );
                } else {
                    let path = PathBuf::from(
                        target
                            .context("provide a sync directory path or run `vigill login` first")?,
                    );
                    let adk = load_or_create_local_adk(brain.store_dir())?;
                    let report = brain_remote_push(brain, &adk, &path)?;
                    println!(
                        "Pushed {} encrypted brain file(s) -> {}",
                        report.events_exported,
                        path.display()
                    );
                }
            }
            RemoteCommand::Pull { target } => {
                if let Some(mut session) =
                    resolve_cloud_target(brain.store_dir(), target.as_deref())?
                {
                    let report = cloud_pull_brain(brain, &mut session, Duration::from_secs(15))?;
                    println!(
                        "Pulled {} brain file(s) from {}; applied {} update(s).",
                        report.bundles_read, session.server_url, report.events_imported
                    );
                } else {
                    let path = PathBuf::from(
                        target
                            .context("provide a sync directory path or run `vigill login` first")?,
                    );
                    let adk = load_or_create_local_adk(brain.store_dir())?;
                    let trusted = [brain.operator_key().verifying_key()];
                    let report = brain_remote_pull(brain, &adk, &trusted, &path)?;
                    println!(
                        "Pulled {} brain file(s); applied {} update(s).",
                        report.bundles_read, report.events_imported
                    );
                }
            }
            RemoteCommand::Sync { target } => {
                if let Some(mut session) =
                    resolve_cloud_target(brain.store_dir(), target.as_deref())?
                {
                    let report = cloud_sync_brain(brain, &mut session)?;
                    println!(
                        "Cloud brain synced ({}): read={}, applied={}, pushed={}.",
                        session.server_url,
                        report.bundles_read,
                        report.events_imported,
                        report.events_exported
                    );
                } else {
                    let path = PathBuf::from(
                        target
                            .context("provide a sync directory path or run `vigill login` first")?,
                    );
                    let adk = load_or_create_local_adk(brain.store_dir())?;
                    let trusted = [brain.operator_key().verifying_key()];
                    let report = brain_remote_sync(brain, &adk, &trusted, &path)?;
                    println!(
                        "Synced brain: read={}, applied={}, pushed={}.",
                        report.bundles_read, report.events_imported, report.events_exported
                    );
                }
            }
        },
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
            recovery_key,
            reset_cloud_key,
        } => {
            if io::stdout().is_terminal() {
                play_logo_intro();
            }
            let home_dir = dirs::home_dir();
            if let Some(prev) = load_cloud_session(brain.store_dir())? {
                println!(
                    "Currently signed in as {} (device {}) on {}.",
                    prev.email, prev.device_id, prev.server_url
                );
            }
            run_cloud_login_flow(
                brain,
                home_dir.as_deref(),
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
                    switch_account,
                    recovery_key,
                    reset_cloud_key,
                    skip_sync: false,
                },
            )?;
        }
        Command::Tui => {
            run_semi_tui(brain, workspace)?;
        }
        Command::Logout => {
            if clear_cloud_session(brain.store_dir())? {
                println!("Signed out of Vigill Cloud (local ~/.vigill/brain/ preserved).");
            } else {
                println!("Not currently signed in to Vigill Cloud.");
            }
        }
        Command::Whoami => {
            println!("Brain directory:   {}", brain.brain_dir().display());
            println!("Machine ID hash:   {}", compute_machine_id_hash());
            println!("Ed25519 key fp:    {}", brain.key_fingerprint());
            println!("ML-KEM-768 PQC fp: {}", brain.pqc_fingerprint());
            if let Some(mut session) = load_cloud_session(brain.store_dir())? {
                println!("Cloud server:      {}", session.server_url);
                println!("Account:           {} ({})", session.email, session.uid);
                println!("Device ID:         {}", session.device_id);
                let health = check_brain_session_health(
                    brain,
                    &mut session,
                    dirs::home_dir().as_deref(),
                    Duration::from_secs(4),
                );
                match health {
                    CloudSessionHealth::Active => {
                        println!("Status:            active");
                        if let Ok(acct) = fetch_cloud_account(brain.store_dir(), &mut session) {
                            println!(
                                "Plan:              {} (devices: {}/{}, encrypted files: {}/{})",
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
                        println!("Status:            disconnected ({reason} — run `vigill login`)");
                    }
                    CloudSessionHealth::Unreachable { reason } => {
                        println!("Status:            unreachable ({reason})");
                    }
                }
            } else {
                println!("Cloud sync:        not signed in (run `vigill login`)");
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
                    let rep = install_daemon(&home_dir, platform, &bin_path, brain.store_dir())?;
                    if home_is_real {
                        let act = activate_daemon(platform, &rep.service_path);
                        if act.started {
                            println!(
                                "Installed and started machine-wide watcher ({:?}): {}\n  {}",
                                rep.platform,
                                rep.service_path.display(),
                                act.detail
                            );
                        } else {
                            println!(
                                "Installed machine-wide watcher ({:?}): {}\nActivate with:\n  {}",
                                rep.platform,
                                rep.service_path.display(),
                                rep.activation_hint
                            );
                        }
                    } else {
                        println!(
                            "Installed machine-wide watcher ({:?}): {}\nActivate with:\n  {}",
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
                        DlpPolicy::load_or_empty(&brain.store_dir().join("dlp_policy.json"))
                            .map(|p| p.rules.len())
                            .unwrap_or(0);
                    let watched_dirs = known_transcript_dirs(&home_dir);
                    let cloud_state = match load_cloud_session(brain.store_dir()) {
                        Ok(Some(s)) => format!("paired ({} -> {})", s.email, s.server_url),
                        _ => "local-only (run `vigill login`)".to_owned(),
                    };
                    println!(
                        "Vigill Machine-Wide Daemon Health\n\
                         ------------------------------------------------------------\n\
                         Service manager : {:?}\n\
                         Unit status     : {}\n\
                         Unit path       : {}\n\
                         Brain directory : {}\n\
                         Machine hash    : {}\n\
                         Cloud auto-sync : {}\n\
                         DLP redaction   : 8 built-in + {} custom rule(s)\n\
                         Watched dirs    : {} AI tool transcript dir(s) + brain/",
                        rep.platform,
                        rep.activation_hint,
                        rep.service_path.display(),
                        brain.brain_dir().display(),
                        compute_machine_id_hash(),
                        cloud_state,
                        dlp_count,
                        watched_dirs.len()
                    );
                }
            }
        }
        Command::Dream { action } => match action {
            DreamCommand::Run {
                mode,
                model,
                acp_command,
                dry_run,
                force,
                inbox_only,
                json,
            } => {
                let parsed_mode = mode.as_deref().map(DreamMode::from_str).transpose()?;
                let report = run_brain_dream(
                    brain,
                    &DreamOptions {
                        mode: parsed_mode,
                        model,
                        acp_command,
                        dry_run,
                        force,
                        inbox_only,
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
                schedule,
                inbox_threshold,
                micro_threshold,
                micro_cooldown_secs,
                acp_agent,
                acp_command,
                provider,
                base_url,
                api_key,
                clear_api_key,
                enable,
                disable,
            } => {
                let mut cfg = load_dream_config(brain.store_dir())?;
                let mut changed = false;
                if let Some(m) = mode {
                    cfg.mode = DreamMode::from_str(&m)?;
                    changed = true;
                }
                if let Some(m) = model {
                    cfg.model = if m.trim().is_empty() { None } else { Some(m) };
                    changed = true;
                }
                if let Some(s) = schedule {
                    cfg.schedule = DreamSchedule::from_str(&s)?;
                    changed = true;
                }
                if let Some(t) = inbox_threshold {
                    cfg.inbox_threshold = t.clamp(1, 200);
                    changed = true;
                }
                if let Some(mt) = micro_threshold {
                    cfg.micro_dream_threshold = mt.clamp(1, 200);
                    changed = true;
                }
                if let Some(mc) = micro_cooldown_secs {
                    cfg.micro_dream_cooldown_secs = mc.clamp(10, 86_400);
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
                if changed {
                    save_dream_config(brain.store_dir(), &cfg)?;
                    println!(
                        "Saved Dream config (mode={}, schedule={}, inbox_threshold={}, micro_threshold={}, micro_cooldown_secs={}, enabled={}).",
                        cfg.mode,
                        cfg.schedule,
                        cfg.inbox_threshold,
                        cfg.micro_dream_threshold,
                        cfg.micro_dream_cooldown_secs,
                        cfg.enabled
                    );
                } else {
                    println!(
                        "Dream config:\n  enabled: {}\n  schedule: {}\n  inbox_threshold: {}\n  micro_dream_threshold: {}\n  micro_dream_cooldown_secs: {}\n  mode: {}\n  model: {}\n  acp_agent: {}\n  byok_provider: {}",
                        cfg.enabled,
                        cfg.schedule,
                        cfg.inbox_threshold,
                        cfg.micro_dream_threshold,
                        cfg.micro_dream_cooldown_secs,
                        cfg.mode,
                        cfg.model.as_deref().unwrap_or("(default)"),
                        cfg.acp_agent.as_deref().unwrap_or("agy"),
                        cfg.byok_provider.map_or("openai", ByokProvider::as_str),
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
                    list_dream_models(brain.store_dir(), parsed_mode, acp_command.as_deref())?;
                if json {
                    println!("{}", serde_json::to_string_pretty(&models)?);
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
                let cfg = load_dream_config(brain.store_dir())?;
                let state = load_dream_state(brain.store_dir())?;
                if json {
                    println!(
                        "{}",
                        serde_json::to_string_pretty(&serde_json::json!({
                            "enabled": cfg.enabled,
                            "schedule": cfg.schedule.as_str(),
                            "inboxThreshold": cfg.inbox_threshold,
                            "microDreamThreshold": cfg.micro_dream_threshold,
                            "microDreamCooldownSecs": cfg.micro_dream_cooldown_secs,
                            "mode": cfg.mode.as_str(),
                            "model": cfg.model,
                            "lastRunAt": state.last_run_at,
                            "lastMicroDreamAt": state.last_micro_dream_at,
                            "recentRuns": state.recent_runs,
                        }))?
                    );
                } else {
                    println!(
                        "Dream status: enabled={}, schedule={}, inbox_threshold={}, micro_threshold={}, micro_cooldown_secs={}, mode={}, last_run={}, last_micro_dream={}",
                        cfg.enabled,
                        cfg.schedule,
                        cfg.inbox_threshold,
                        cfg.micro_dream_threshold,
                        cfg.micro_dream_cooldown_secs,
                        cfg.mode,
                        state
                            .last_run_at
                            .map_or_else(|| "never".to_owned(), |d| d.to_rfc3339()),
                        state
                            .last_micro_dream_at
                            .map_or_else(|| "never".to_owned(), |d| d.to_rfc3339())
                    );
                }
            }
        },
        Command::Forget { id, reason } => {
            let note = brain.archive_note(&id, &reason)?;
            spawn_background_brain_push(brain.store_dir().to_path_buf());
            println!("Archived note {} ({reason}).", note.id);
        }
        Command::Model { action } => match action {
            ModelCommand::Status { json } => {
                let cfg = vigill::load_embedder_config(brain.store_dir())?;
                let emb = brain.embedder();
                let (quantized, ram_mb, adapter_id) = match emb {
                    vigill::Embedder::Hash256 => (false, 0.0_f64, None),
                    vigill::Embedder::Neural(m) => (
                        m.is_quantized_i8(),
                        m.ram_bytes() as f64 / (1024.0 * 1024.0),
                        m.adapter().map(|a| a.adapter_id.clone()),
                    ),
                };
                if json {
                    println!(
                        "{}",
                        serde_json::to_string_pretty(&serde_json::json!({
                            "activeModelId": emb.model_id(),
                            "configuredModel": cfg.model,
                            "dims": emb.dim(),
                            "quantizedI8": quantized,
                            "ramMb": ram_mb,
                            "adapterId": adapter_id,
                            "minConfidence": cfg.min_confidence.unwrap_or_else(|| emb.fusion_weights().default_min_confidence),
                            "presets": vigill::MODEL_PRESETS.iter().map(|p| serde_json::json!({
                                "name": p.name,
                                "repo": p.hf_repo,
                                "dims": p.dims,
                                "downloadMb": p.download_mb,
                                "description": p.description,
                            })).collect::<Vec<_>>(),
                        }))?
                    );
                } else {
                    println!(
                        "Active embedder: {} ({} dims, i8={}, ram={:.1} MB, min_conf={:.2})",
                        emb.model_id(),
                        emb.dim(),
                        quantized,
                        ram_mb,
                        cfg.min_confidence
                            .unwrap_or_else(|| emb.fusion_weights().default_min_confidence),
                    );
                    if let Some(aid) = adapter_id {
                        println!("  Adapter: {aid}");
                    }
                    println!("Configured model: {}", cfg.model);
                    println!("\nAvailable offline presets:");
                    for p in vigill::MODEL_PRESETS {
                        println!(
                            "  - {} ({}d, ~{} MB download) — {}",
                            p.name, p.dims, p.download_mb, p.description
                        );
                    }
                }
            }
            ModelCommand::Download { name, select } => {
                let spin = Spinner::start(&format!("Downloading offline model `{name}`"));
                let dest = vigill::download_model_preset(brain.store_dir(), &name)?;
                spin.finish_ok(&format!("Downloaded `{name}` -> {}", dest.display()));
                if select {
                    let mut cfg = vigill::load_embedder_config(brain.store_dir())?;
                    cfg.model = name;
                    cfg.model_dir = Some(dest);
                    vigill::save_embedder_config(brain.store_dir(), &cfg)?;
                    let (new_emb, _) = vigill::Embedder::load_for_store(brain.store_dir());
                    brain.set_embedder(new_emb)?;
                    println!("Switched active embedder and rebuilt vector index.");
                }
            }
            ModelCommand::Select {
                name,
                no_quantize,
                model_dir,
                min_confidence,
            } => {
                let mut cfg = vigill::load_embedder_config(brain.store_dir())?;
                cfg.model = name.clone();
                cfg.quantize_i8 = !no_quantize;
                if let Some(d) = model_dir {
                    cfg.model_dir = Some(d);
                } else if name == vigill::HASH_MODEL_ID {
                    cfg.model_dir = None;
                }
                if min_confidence.is_some() {
                    cfg.min_confidence = min_confidence;
                }
                vigill::save_embedder_config(brain.store_dir(), &cfg)?;
                let (new_emb, _) = vigill::Embedder::load_for_store(brain.store_dir());
                brain.set_embedder(new_emb)?;
                println!(
                    "Selected embedder `{}` (active={}, {} dims).",
                    cfg.model,
                    brain.embedder().model_id(),
                    brain.embedder().dim()
                );
            }
        },
        Command::Team { .. } | Command::Uninstall { .. } => {}
    }
    Ok(())
}

fn load_or_create_local_adk(store_dir: &Path) -> Result<AccountDataKey> {
    let path = store_dir.join(vigill::ACCOUNT_ADK_FILE);
    if let Some(adk) = AccountDataKey::load(&path)? {
        return Ok(adk);
    }
    let adk = AccountDataKey::generate();
    adk.save(&path)?;
    Ok(adk)
}

fn resolve_cloud_target(
    store_dir: &Path,
    target: Option<&str>,
) -> Result<Option<CloudAuthSession>> {
    match target {
        Some(t) if t.starts_with("http://") || t.starts_with("https://") => {
            let mut session = load_cloud_session(store_dir)?
                .context("not signed in to Vigill Cloud; run `vigill login` first")?;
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
    recovery_key: Option<String>,
    reset_cloud_key: bool,
    skip_sync: bool,
}

struct FreshLoginArgs {
    server: String,
    device_name: Option<String>,
    timeout_secs: u64,
    no_browser: bool,
    recovery_key: Option<String>,
    reset_cloud_key: bool,
    skip_sync: bool,
}

fn prompt_fresh_cloud_login(
    brain: &mut BrainStore,
    home: Option<&Path>,
    args: FreshLoginArgs,
) -> Result<bool> {
    println!("Connect this device to Vigill Cloud for encrypted sync:");
    println!("  [1] Sign in with browser (one-click, recommended)");
    println!("  [2] Sign in with email & password");
    println!("  [3] Create new Vigill Cloud account");
    println!("  [4] Local-only mode (skip cloud sync)");
    let choice = read_line_prompt("Choose [1-4] (default 1): ")?;
    let (direct, signup) = match choice.trim() {
        "" | "1" => (false, false),
        "2" => (true, false),
        "3" => (true, true),
        _ => {
            println!("Vigill Cloud: skipped (run `vigill login` anytime to connect this device).");
            return Ok(false);
        }
    };
    run_cloud_login_flow(
        brain,
        home,
        CloudLoginArgs {
            server: args.server,
            device_name: args.device_name,
            timeout_secs: args.timeout_secs,
            email: None,
            password_stdin: false,
            direct,
            signup,
            accept_terms: false,
            name: None,
            no_browser: args.no_browser,
            switch_account: false,
            recovery_key: args.recovery_key,
            reset_cloud_key: args.reset_cloud_key,
            skip_sync: args.skip_sync,
        },
    )?;
    Ok(true)
}

fn run_cloud_login_flow(
    brain: &mut BrainStore,
    home: Option<&Path>,
    args: CloudLoginArgs,
) -> Result<()> {
    let dev_name = args.device_name.unwrap_or_else(default_device_name);
    let platform = current_platform_label();
    let use_direct = args.direct || args.signup || args.email.is_some() || args.password_stdin;

    let (mut session, resp, used_password) = if use_direct {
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
        let spin = Spinner::start("Signing in & registering device keys");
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
                        anyhow::bail!("signup canceled: terms must be accepted");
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
            register_with_password_single(
                brain,
                &args.server,
                &email,
                &password,
                display_name.as_deref(),
                &dev_name,
                &platform,
            )
        } else {
            login_with_password_single(brain, &args.server, &email, &password, &dev_name, &platform)
        };
        match res {
            Ok((s, r)) => {
                spin.finish_ok(&format!("Signed in as {}", s.email));
                (s, r, Some(password))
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
            key_fingerprint: brain.key_fingerprint(),
            last_pull_seq: 0,
            pushed_event_keys: std::collections::BTreeSet::new(),
            vault_id: String::new(),
            vault_name: String::new(),
            plan: handoff.plan,
            max_vaults: handoff.max_vaults,
            pqc_algorithm: PQC_ALGORITHM.to_owned(),
            pqc_fingerprint: brain.pqc_fingerprint(),
            vault_peers: Vec::new(),
        };
        let spin = Spinner::start("Registering device with ML-KEM-768 keys");
        match register_device_after_handoff(brain, &mut temp_session, &dev_name, &platform) {
            Ok(r) => {
                spin.finish_ok(&format!("Device `{}` registered", r.device_name));
                (temp_session, r, None)
            }
            Err(e) => {
                spin.finish_err(&format!("{e}"));
                return Err(e.into());
            }
        }
    };

    let prior = load_cloud_session(brain.store_dir())?;
    if let Some(ref prev) = prior {
        if prev.uid != session.uid {
            let adk_path = brain.store_dir().join(vigill::ACCOUNT_ADK_FILE);
            if adk_path.exists() {
                let _ = std::fs::remove_file(&adk_path);
            }
            session.last_pull_seq = 0;
            session.pushed_event_keys.clear();
        }
        if !prev.email.eq_ignore_ascii_case(&session.email) {
            println!("Switched account from {} to {}.", prev.email, session.email);
        }
    }

    let adk_res = ensure_local_adk(
        brain,
        &mut session,
        EnsureAdkRequest {
            wrapped_adk_json: &resp.wrapped_adk_json,
            recovery_adk_json: &resp.recovery_adk_json,
            password_adk_json: &resp.password_adk_json,
            password: used_password.as_deref(),
            recovery_key: args.recovery_key.as_deref(),
            reset_cloud_key: args.reset_cloud_key,
        },
    )?;
    let adk_ready = match adk_res {
        AdkResolution::Ready {
            new_recovery_key, ..
        } => {
            if let Some(rk) = new_recovery_key {
                println!(
                    "\nSave this Recovery Key somewhere safe (used to restore encrypted brain data if you lose all devices):\n  {rk}\n"
                );
            }
            true
        }
        AdkResolution::PendingPeerWrap => {
            println!(
                "\nWaiting for another synced device to auto-wrap your encryption key (or run `vigill login --recovery-key <VGL-...>`).\n"
            );
            false
        }
    };

    save_cloud_session(brain.store_dir(), &session)?;
    println!(
        "Connected device `{dev_name}` ({}) as {} on {} [ML-KEM-768].",
        session.device_id, session.email, session.server_url
    );
    let _ = send_brain_heartbeat(brain, &mut session, home, Duration::from_secs(4));
    if adk_ready
        && !args.skip_sync
        && let Ok(rep) = cloud_sync_brain(brain, &mut session)
    {
        println!(
            "Initial encrypted brain sync complete (pulled={}, pushed={}).",
            rep.events_imported, rep.events_exported
        );
    }
    Ok(())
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
        "  • AI tool configs & global rules: {} detected harness(es)",
        detected_harnesses.len()
    );
    if cloud_auth_exists {
        println!("  • Cloud device registration: deregister via DELETE /api/v1/devices/:id");
    }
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
            "  • Local brain store ({}): KEEP (--keep-data)",
            args.store_dir.display()
        );
    } else {
        println!(
            "  • Local brain store ({}): {}",
            args.store_dir.display(),
            if store_exists {
                "remove (brain/, index & local keys)"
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
            "Uninstall Vigill daemon, deregister this device, and unregister AI tools? [Y/n]: ",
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
                    "Delete local brain store ({}, including ~/.vigill/brain/ and keys)? [y/N]: ",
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

    // 1. Best-effort cloud device deregistration before removing local session/keys
    if cloud_auth_exists {
        if deregister_cloud_device(&args.store_dir, Duration::from_secs(4)) {
            println!("Deregistered this device from Vigill Cloud.");
        } else {
            println!("Cloud device deregistration skipped (offline or already removed).");
        }
    }

    // 2. Stop & remove background daemon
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

    // 3. Clean AI tool configs & global rules
    let harness_rep = uninstall_harnesses(&args.home_dir)?;
    println!(
        "AI tools cleaned: {} config(s), {} rule/plugin path(s).",
        harness_rep.configs_cleaned.len(),
        harness_rep.rules_removed.len()
    );

    // 4. Optional repo artifacts
    if do_repo {
        let repo_rep = uninstall_repo_artifacts(&args.workspace)?;
        println!(
            "Repository cleaned: pointer_removed={}, hooks_cleaned={}, vigill_dir_removed={}.",
            repo_rep.pointer_removed, repo_rep.hooks_cleaned, repo_rep.vigill_dir_removed
        );
    }

    // 5. Optional local store
    if do_data && args.store_dir.exists() {
        std::fs::remove_dir_all(&args.store_dir).with_context(|| {
            format!("failed to remove local store {}", args.store_dir.display())
        })?;
        println!("Removed local brain store: {}", args.store_dir.display());
    }

    // 6. Optional CLI binaries
    if do_binaries {
        for b in &binaries {
            if remove_binary_path(b)? {
                println!("Removed binary: {}", b.display());
            }
        }
    }

    println!("\nVigill uninstall complete.");
    Ok(())
}
