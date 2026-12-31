# Vigill — Zero-Touch, Atomic File-Brain Memory Plane for AI Agents

> **Single Consolidated Source of Truth for Humans and AI Agents.**
> `AGENTS.md` is symlinked directly to this file (`README.md`), and crate-level `rustdoc` embeds it via `#![doc = include_str!("../README.md")]`.

**Vigill** *(v0.5.5)* is a **local-first, Obsidian-native, Markdown+YAML atomic file brain with JIT progressive recall, periodic Dream consolidation, and single-account post-quantum (`ML-KEM-768 + X25519`) E2EE sync** written in pure Rust (2024 edition). It lets developers hop freely between **Claude Code, Google Antigravity, `OpenAI` Codex, Cursor, Windsurf, Gemini CLI, and `OpenCode`** with **zero repo/branch silos and zero manual review queues**.

---

## 1. Agent Operating Contract & Workspace Map

- **Build & Verify Commands:**
  - `cargo fmt --check` — formatting gate
  - `CARGO_BUILD_WARNINGS=deny cargo clippy --all-targets` — lint gate (`unsafe_code=forbid`, `unwrap_used=warn`, selective `pedantic`)
  - `cargo test --locked` — unit, integration, brain, CLI/MCP end-to-end tests, and doctests
  - `cargo build --release` — thin-LTO stripped single binary (`target/release/vigill`)
- **Non-Negotiable Code Invariants:**
  1. **Zero `unsafe` code** (`unsafe_code = "forbid"` in `Cargo.toml`).
  2. **Zero `.unwrap()` in production code** — propagate errors with `?`.
  3. **Zero plaintext secrets or cloud leaks** — every write passes through `SecretScrubber`; synced `.md` files encrypt client-side with a single 256-bit `AccountDataKey` (`XChaCha20-Poly1305`), wrapped per device via `ML-KEM-768 + X25519`, with opaque 32-hex BLAKE3 `file_id`s in D1.
  4. **Zero repo/branch/device silos** — memories are labeled by content under `~/.vigill/brain/` with optional non-isolating `origin` metadata (`device`, `tool`, `project_hint`, `branch_hint`). Ephemeral WIP lives strictly at `~/.vigill/local_wip.md` (never synced).

### Repository Layout

```text
khipu/
├── Cargo.toml                  # Single crate, v0.5.5, Rust 2024 edition, strict clippy/rustc lints
├── README.md                   # THIS FILE — single consolidated doc for humans, agents, and rustdoc
├── AGENTS.md -> README.md
├── .github/workflows/
│   ├── ci.yml                  # fmt + deny-warnings clippy + full test suite CI
│   └── release.yml             # 8-target tagged release builds (Linux gnu/musl, macOS, Windows + SHA-256)
├── install.sh / install.ps1    # One-line installers (POSIX + native Windows PowerShell)
├── cloud/                      # Vigill Cloud Sync Relay + Web Console (Cloudflare Workers + D1 + React 19)
│   ├── schema.sql              # Single-account D1 schema (`brain_files`, `dream_leases`, `devices` + Teams RBAC)
│   ├── worker/index.js         # Edge API (PBKDF2/JWT auth, ADK file relay, 15-min Dream leases, Teams, Polar billing)
│   └── src/                    # React console (Overview, local bridge Memories/Workstreams, Devices, Dream, Teams, Billing, Settings)
├── src/
│   ├── brain.rs                # Atomic Markdown+YAML file brain, pure-Rust YAML parser, JIT write/read/cooling, `_index.yaml`
│   ├── graph.rs                # Zero-LLM entity extraction, 5-route query router, dual-vector graph-modified embeddings (`e_i` + `g_i`)
│   ├── neural.rs               # Pure-Rust offline `Model2Vec` `i8` static embedder, `VMA1` adapter, 7-feature `AbstentionHead`
│   ├── cloud.rs                # Single-account device-capped HTTPS ADK sync, `machine_id_hash` dedupe, Dream leases, deregistration
│   ├── dream.rs                # Scheduled + early Dream consolidation (`local`, `acp`, `managed`, `byok`)
│   ├── dream_bucket.rs         # Leaky bucket that decides when enough useful notes built up for an early Dream run
│   ├── watch.rs                # Machine-wide OS-native watcher (all transcript dirs + `~/.vigill/brain/` for Obsidian edits)
│   ├── mcp.rs                  # Sans-IO JSON-RPC 2.0 stdio MCP server (8 primary tools + 5 backward-compat aliases)
│   ├── bridge.rs               # Loopback companion HTTP bridge (127.0.0.1 only, 0600 bearer token)
│   ├── daemon.rs               # Machine-wide OS auto-start service installer (`systemd --user`, `launchd`, Windows startup)
│   ├── update.rs               # Verified OTA update checker & SHA-256 atomic background auto-updater
│   ├── tap.rs                  # Machine-wide vendor JSONL adapters + `vigill setup` + `vigill uninstall`
│   ├── security.rs             # `SecretScrubber`, `DlpPolicy`, `AccountDataKey`, `ML-KEM-768` + `X25519` + `Ed25519`, `compute_machine_id_hash`
│   ├── sync.rs                 # Per-file ADK E2EE envelopes + local/Git remote sync + X25519 team envelopes
│   ├── tui.rs                  # Inline semi-TUI file-brain deck (`/map`, `/find`, `/sync`, `/dream`, `/impact`)
│   ├── presence.rs             # `statusline` (`plain|ansi|json`), `impact`, live `top`, OS notifications
│   ├── ledger.rs / steward.rs / anchor.rs / hydrate.rs / federation.rs / embed.rs / model.rs
│   └── main.rs                 # Thin clap CLI
└── tests/
    ├── brain_integration.rs    # Markdown+YAML roundtrip, JIT engine, Obsidian watch, periodic Dream/lease, 2-device ADK sync
    ├── cli_and_mcp.rs          # MCP JSON-RPC conformance, compiled CLI, setup/uninstall deregistration, federation
    └── integration.rs          # Legacy multi-harness/AST/Teams ledger suite
```

---

## 2. Atomic File Brain Layout & JIT Engine

Every durable memory is a single human-editable `.md` file with deterministic YAML frontmatter under `~/.vigill/brain/` (open directly in Obsidian or VS Code):

```text
~/.vigill/
├── brain/
│   ├── _index.yaml             # Auto-generated compact table of contents (<= 2,048 bytes)
│   ├── decisions/              # Architectural & technical choices
│   ├── dead-ends/              # Failed approaches & evidence (never repeat)
│   ├── facts/                  # Verified system facts & invariants
│   ├── preferences/            # Developer workflow & style rules
│   ├── procedures/             # Repeatable runbooks & commands
│   ├── milestones/             # Monthly rollup summaries (`YYYY-MM.md`)
│   ├── inbox/                  # Unreviewed transcript captures awaiting Dream distillation
│   └── archive/                # Superseded & cooled cold notes (still searchable on demand)
├── local_wip.md                # Machine-local ephemeral scratchpad (NEVER synced across devices)
├── account_adk.key             # Single 256-bit Account Data Key (`0600`)
├── key.ed25519                 # Device Ed25519 + X25519 keypair (`0600`)
└── cloud_auth.json             # Active Vigill Cloud session (`0600`)
```

- **JIT-on-write:** Scrubs secrets, auto-extracts content labels, corroborates polarity- and numeric-safe duplicates, wires top 1-hop `links:`, archives `supersedes:` targets (protecting `pinned: true`) and returns `needs_review` for the notes that relied on them, and regenerates `_index.yaml`.
- **JIT-on-read:** Hybrid FTS5 + content-label + 256-dim vector recall with LRU access bump, soft `+10%` `project_hint` boost (never hides notes from other projects), and passive cooling of raw captures only (`14d` inbox, `21d` episodes, `45d` auto-recorded failures -> `archive/`). Decisions, facts, preferences and procedures are never archived for being unread. Hits and opened notes carry `outdatedLinks` when something they link to or cite has been replaced.
- **Periodic Dreaming:** Driven by `schedule: daily|weekly|manual` plus early runs. New notes add points for how useful they are, points drain over time, and a run starts once about `inbox_threshold` (default `12`) useful notes build up and saving has been quiet for 10 minutes, at most every 4 hours. Runs are protected by a 15-minute atomic cloud lease (`POST /api/v1/dream/claim`) so two online devices never consolidate concurrently. `pinned: true` notes are never modified or archived.

---

## 3. Setup, CLI & MCP Reference

```bash
# Install binary (macOS, Linux, WSL, Git Bash, MSYS2, or Cygwin)
curl -fsSL https://vigill.dev/install.sh | sh

# Windows PowerShell (x64 & ARM64)
irm https://vigill.dev/install.ps1 | iex

# 3-step setup wizard: AI tools -> browser sign-in (required for all plans) -> machine-wide daemon
vigill setup

# Common commands
vigill brief [--json]                       # Level 0 _index.yaml map + local WIP
vigill recall <query> [--kind] [--label] [--archive]
vigill inspect <id> [--json]                # Full .md note + 1-hop links & backlinks
vigill timeline [--days N] [--json]
vigill remember -t "..." -b "..." [--kind] [--tags a,b] [--pinned]
vigill dead-end --attempt "..." --evidence "..."
vigill checkpoint --objective "..."
vigill dream run|config|models|status       # --schedule daily|weekly|manual --inbox-threshold N
vigill model status|download|select         # Offline i8 Model2Vec neural embedder (`potion-retrieval-32M`)
vigill remote push|pull|sync [dir-or-url]
vigill daemon install|status|uninstall
vigill update [--check] [--auto on|off|status] # Verified SHA-256 OTA CLI auto-updater
vigill ui [--port 7420]                     # Local-only 127.0.0.1 console bridge
vigill team identity|add-member|revoke-member|list|sync
vigill uninstall [--dry-run] [--keep-data] [--keep-binary] [--clean-repo] [--yes]
```

### MCP Tools (`vigill mcp`, 8 primary + 5 aliases)

| Primary Tool | Alias | Purpose |
| :--- | :--- | :--- |
| `vigill_map` | `vigill_brief` | Level 0 session opener (`_index.yaml`, `rules` for this project, folder counts, pinned and recent notes, local WIP) |
| `vigill_find` | `vigill_recall` | Level 1 hybrid search across folders, labels, and optional `archive/` |
| `vigill_open` | `vigill_inspect` | Level 2 verbatim Markdown reader with LRU bump and 1-hop `links` + `backlinks` |
| `vigill_save` | `vigill_remember` | JIT-on-write note creation, secret scrubbing, corroboration, linking & `supersedes:` |
| `vigill_timeline` | — | Chronological history across active and archived notes |
| `vigill_checkpoint` | — | Writes ephemeral WIP strictly to `~/.vigill/local_wip.md` + durable `dead-ends/*.md` |
| `vigill_sync` | — | Machine-wide transcript tap, passive cold maintenance, and background ADK push |
| `vigill_dream` | — | On-demand consolidation (`local`, `acp`, `managed`, `byok`) protecting `pinned: true` notes |
| — | `vigill_record_dead_end` | Convenience alias saving directly into `dead-ends/*.md` |

---

## 4. Single-Account Device Model & Cloud Architecture

- **Personal brain plans (Option B — sign-in required for all plans, local-only Starter + 100-memory cap):**
  - `Starter` *(free account required, no credit card)*: **1** local device (no cloud sync), up to **100** active durable memory files, not counting what Vigill records by itself (session snippets, failed commands, latent guesses) (read/edit/search stay unlocked forever; `acp`, `byok` Dreaming + always-on JIT hygiene & Hot Hint Index).
  - `Pro`: **25** active devices, **unlimited** encrypted brain files + **post-quantum E2EE sync** + **Managed Cloud Dreaming** (400 runs/mo, Cloudflare Workers AI).
  - `Plus`: **Unlimited** active devices, **unlimited** encrypted brain files + **post-quantum E2EE sync** + **Managed Cloud Dreaming** (2,000 runs/mo across all Cloudflare Workers AI models).
  - `Team` *(gated)*: **50** active devices, **unlimited** encrypted brain files + shared RBAC repo vaults, GitHub PR/CI webhooks, and audit logs.
- **Ghost-free devices:** Devices deduplicate in place by `(owner_id, machine_id_hash)`. `vigill uninstall` calls `DELETE /api/v1/devices/:id` before wiping local state so uninstalled devices never consume quota slots.
- **Zero-knowledge ADK sync:** Every device holds the account's single 256-bit `AccountDataKey` wrapped with its own `ML-KEM-768 + X25519` keypair (plus printable `VGL-...` recovery key and password backup). D1 `brain_files` stores opaque 32-hex BLAKE3 `file_id`s only and verifies Ed25519 signatures against active device pubkeys on pull.

---

## 5. Library Usage Example

```rust
use vigill::{
    BranchName, HarnessKind, HarnessOrigin, MemoryKind, MemoryLedger, NewCapsule, Plane,
    RenderProfile, RepoId, TrustTier, auto_sync_workspace,
};

# fn main() -> vigill::Result<()> {
let store = tempfile::tempdir()?;
let workspace = tempfile::tempdir()?;
let mut ledger = MemoryLedger::open(store.path())?;

let repo = RepoId::new("git:github.com/acme/payments")?;
let branch = BranchName::new("main")?;

ledger.append(NewCapsule {
    parent_ids: Vec::new(),
    plane: Plane::Anchored,
    kind: MemoryKind::Decision,
    trust_tier: TrustTier::T1VerifiedExecution,
    repo_id: repo,
    branch,
    title: "Use transactional outbox for webhooks".to_owned(),
    body: "Commit pending row before dispatching async HTTP callbacks.".to_owned(),
    tags: vec!["payments".to_owned()],
    anchors: Vec::new(),
    origin: HarnessOrigin::new(HarnessKind::ClaudeCode, None, None),
    workstream: None,
})?;

let report = auto_sync_workspace(&mut ledger, workspace.path(), RenderProfile::GeminiStructured)?;
assert!(report.handoff_path.exists());
# Ok(())
# }
```

<!-- vigill:pointer:start -->
## Silent Cross-Workspace Memory (JIT File Brain)
- At session start, silently call `vigill_map` (alias `vigill_brief`) to read `_index.yaml`, pinned rules, recent notes, and machine-local WIP.
- Before saying you do not know prior work, call `vigill_find` (alias `vigill_recall`).
- Call `vigill_open` (alias `vigill_inspect`) to read a full `.md` note plus 1-hop `links` and `backlinks`.
- Silently save durable decisions, dead ends, facts, preferences, and procedures via `vigill_save` (`vigill_remember` / `vigill_record_dead_end`) — pass structured `kind`, `labels`, `links`, and `supersedes` directly and honor any returned `potential_conflicts` hints. Use `vigill_checkpoint` for machine-local ephemeral WIP.
<!-- vigill:pointer:end -->
