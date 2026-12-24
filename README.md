# Vigill — Zero-Touch, Anti-Rot Cross-Vendor Agent Memory Plane

> **Single Consolidated Source of Truth for Humans and AI Agents.**
> `AGENTS.md` is symlinked directly to this file (`README.md`), and crate-level `rustdoc` embeds it via `#![doc = include_str!("../README.md")]`. There is no duplicated documentation anywhere in this repository.

**Vigill** *(named after the Andean knotted-cord records carried between relay runners)* is a **fully autonomous, local-first, Git- and AST-anchored, E2EE-syncable, anti-rot shared memory plane** written in pure Rust (2024 edition). It lets developers hop freely between **Claude Code, Google Antigravity, `OpenAI` Codex, Cursor, GitHub Copilot, Gemini CLI, and `OpenCode`** with **zero human review queues, zero manual branch promotions, and strict mathematical anti-rot guarantees** so long-lived context stays razor-sharp over months.

---

## 1. Agent Operating Contract & Workspace Map

If you are an AI coding agent working in this repository, read this section first:

- **Build & Verify Commands:**
  - `cargo fmt --check` — formatting gate
  - `CARGO_BUILD_WARNINGS=deny cargo clippy --all-targets` — lint gate (`correctness=deny`, `suspicious/style/complexity/perf=warn`, selective `pedantic`, `unwrap_used=warn`, `unsafe_code=forbid`)
  - `cargo test` — unit tests, integration tests, CLI/MCP end-to-end tests, and doctests
  - `cargo build --release` — optimized thin-LTO stripped single binary (`target/release/vigill`)
- **Non-Negotiable Code Invariants (from `leonardomso/rust-skills`):**
  1. **Zero `unsafe` code** (`unsafe_code = "forbid"` in `Cargo.toml`).
  2. **Zero `.unwrap()` in production code** — propagate errors with `?` (`thiserror` in library, `anyhow` in `src/main.rs`).
  3. **Parse, don't validate** — construct `CapsuleId`, `RepoId`, `BranchName`, and `TrustTier` at boundaries.
  4. **Never log or sync raw secrets** — all ledger writes pass through `SecretScrubber::scrub` before hashing or persistence; remote sync writes authenticated `XChaCha20-Poly1305` ciphertext only.
  5. **Zero human-in-the-loop bottlenecks** — every lifecycle step (harness registration, event-driven watching, branch reconciliation, transcript tapping, orphan eviction, TTL decay, polarity-safe semantic dedupe, verified invariant promotion, handoff projection) runs automatically with deterministic anti-rot guards.

### Repository Layout

```text
khipu/
├── Cargo.toml                  # Single crate, Rust 2024 edition, strict clippy/rustc lints, thin-LTO release profile
├── README.md                   # THIS FILE — single consolidated doc for humans, agents, and rustdoc
├── AGENTS.md -> README.md
├── .github/workflows/
│   ├── ci.yml                  # Minimal fmt + deny-warnings clippy + full test suite CI
│   └── release.yml             # Cross-platform tagged release builds (Linux gnu/musl x64/arm64, macOS arm64/x64, Windows x64/arm64 + SHA-256)
├── install.sh                  # POSIX one-line installer (macOS/Linux/WSL/Git Bash/MSYS2/Cygwin, musl/glibc fallback, SHA-256, Cargo fallback)
├── install.ps1                 # Native Windows PowerShell 5.1+/7+ installer (x64 & ARM64, SHA-256, PATH setup, Cargo fallback)
├── cloud/                      # Zero-knowledge Vigill Cloud Sync Relay API + Console Graphite Web App (Cloudflare Workers + D1)
│   ├── wrangler.toml           # Cloudflare Workers + Static Assets + D1 database configuration
│   ├── schema.sql              # Cloudflare D1 SQLite schema (auth, accounts, devices, encrypted deltas, RBAC vaults, billing)
│   ├── worker/index.js         # Pure Web-Standard Edge API (PBKDF2/JWT auth, E2EE delta relay, RBAC vaults, GitHub CI & Polar.sh webhooks)
│   └── src/                    # React Machined Panel app (public site, Overview Command Center, local bridge Memories/Workstreams, Security/DLP, Dream, Teams, Billing, Settings)
├── extensions/vigill-ide/       # Unified zero-dependency IDE extension (VS Code, Cursor, Antigravity, Windsurf: status bar, AST CodeLens, sidebar)
├── tools/vigill-tray/           # Menu bar & top bar scripts (macOS SwiftBar/xbar, Linux Waybar/Polybar, Claude Code/Starship/tmux snippets)
├── src/
│   ├── lib.rs                  # Public API re-exports + auto_sync_workspace orchestrator + embedded README docs
│   ├── main.rs                 # Thin clap CLI (init, setup, sync, watch, ui, statusline, impact, top, daemon, team, mcp, hop, remember, dead-end, checkpoint, recall, verify, tap, rebuild, login/logout/whoami, remote)
│   ├── bridge.rs               # Loopback companion HTTP bridge (127.0.0.1 only, 0600 bearer token, CORS/PNA, local memory/anchor/workstream API + offline SPA host)
│   ├── presence.rs             # Machine-side visual presence (statusline plain/ansi/json, impact digest, live vigill top monitor, throttled OS notifications)
│   ├── error.rs                # Typed VigillError via thiserror (lowercase messages, #[non_exhaustive])
│   ├── model.rs                # Validated newtypes, Tri-Plane types, TrustTier (T0–T3) with idle TTLs, multi-signer provenance, WorkstreamState
│   ├── security.rs             # SecretScrubber + Enterprise DlpPolicy, AuditEvent log, InjectionSanitizer, TaintFirewall, Ed25519 + X25519 TeamKeyring
│   ├── embed.rs                # Pure-Rust 256-dim local semantic embeddings (camelCase/stem/3-gram/domain concepts, 0 model downloads)
│   ├── anchor.rs               # Zero-LLM Git topology/merge detection + 9-language Tree-sitter (Rust/TS/TSX/Python/Go/Java/C/C++/Ruby) AST drift verifier
│   ├── ledger.rs               # Append-only Merkle-CRDT JSONL ledger, multi-signer verification, SQLite FTS5 + capsule_vectors, hybrid RRF recall
│   ├── steward.rs              # Autonomous Anti-Rot Steward (orphan eviction, TTL decay, polarity/number-safe semantic dedupe, bounded Constitution)
│   ├── dream.rs                # Sleep-time consolidation (local deterministic, ACP v1 stdio, stateless Managed AI, local-only BYOK + model picker)
│   ├── hydrate.rs              # Cache-stratified Band A (<=120 lines / <=6 KB) / Band B compiler + Claude/Codex/Gemini render profiles
│   ├── tap.rs                  # Real vendor JSONL adapters (Claude Code/Codex/Antigravity/Gemini/Cursor/Windsurf), vigill setup, Git hooks, handoff projector
│   ├── watch.rs                # Event-driven OS-native watcher (inotify/kqueue) with burst debouncing, self-trigger filtering & auto cloud sync
│   ├── daemon.rs               # Cross-platform OS auto-start service installer (systemd --user, macOS launchd, Windows startup)
│   ├── sync.rs                 # XChaCha20-Poly1305 E2EE multi-device & X25519 multi-recipient team envelope sync (local dir, cloud drive, Git)
│   ├── cloud.rs                # Zero-knowledge incremental HTTPS delta sync & browser CLI device login client (vigill login/whoami/remote)
│   ├── federation.rs           # Read-only external stdio MCP federation bridge (strict T3 taint isolation, scrubbing, injection neutralization, RRF)
│   └── mcp.rs                  # Sans-IO JSON-RPC 2.0 stdio MCP server (9 autonomous tools with 3-level progressive disclosure)
└── tests/
    ├── integration.rs          # Multi-harness hops, multi-language AST drift, branch overlays, anti-rot gates/cap/TTL, tamper & concurrency
    └── cli_and_mcp.rs          # Exhaustive MCP JSON-RPC 2.0 protocol conformance, vigill setup, live stdio federation & compiled CLI binary tests
```

---

## 2. System Architecture & Anti-Rot Engine

Removing human review without strict safeguards causes **context rot** (stale facts, deleted symbols, bloated instruction files, and hallucinated rules). Vigill prevents context rot deterministically through **six automated anti-rot mechanisms**:

```text
+-----------------------------------------------------------------------------+
|                 Heterogeneous Harnesses (Hop Freely Anytime)                |
|  Claude Code | Google Antigravity | OpenAI Codex | Cursor | OpenCode | CLI  |
+----------------------------+-----------------------------+------------------+
                             |                             |
        +--------------------+--------------+--------------+-------------------+
        v                                   v                                  v
  OS Watcher (`vigill watch`)     MCP Server (`vigill mcp`)         Projected Handoff
  + Vendor Auto-Taps (`tap.rs`)  (5 tools + T3 MCP Federation)    (.vigill/active_handoff.md)
        |                                   |                                  ^
        v                                   v                                  |
+------------------------------------------------------------------------------+
|                       Vigill Engine (`vigill`, Pure Rust)                     |
|  +-----------------------+  +-----------------------+  +-------------------+ |
|  | Taint-Lattice & Scrub |  | Tree-sitter AST Drift |  | Hybrid RRF Recall | |
|  | T0-T3, BLAKE3/Ed25519 |  | + Auto Git Merge Sync |  | FTS5 + 256d Vecs  | |
|  +-----------+-----------+  +-----------+-----------+  +---------+---------+ |
|              |                          |                        |           |
|              v                          v                        v           |
|  +---------------------------------------------------------------+---------+ |
|  |                    Tri-Plane Event-Sourced Storage                      | |
|  |  Plane 1: .vigill/constitution/auto_invariants.md (max 32, self-healing) | |
|  |  Plane 2: ~/.vigill/ledger.jsonl (Merkle-CRDT + FTS5 + capsule_vectors)  | |
|  |  Plane 3: Single live Workstream Capsule per (repo, branch)             | |
|  +-----------------------+-----------------------------+-------------------+ |
|                          |                             |                     |
|                          v                             v                     |
|     Autonomous Anti-Rot Steward          E2EE Multi-Device Sync (`sync.rs`)  |
|   1. Auto-reconcile merged/deleted Git   XChaCha20-Poly1305 ciphertext       |
|   2. Evict OrphanedRed AST symbols       Set-union CRDT merge (zero leak)    |
|   3. Prune expired idle TTLs             Works over dir / cloud drive / Git  |
|   4. Semantic dedupe (polarity/num safe)                                     |
|   5. Regenerate bounded Plane 1 (max 32)                                     |
+------------------------------------------------------------------------------+
```

### The Six Anti-Rot Guarantees (Zero Human Intervention)

1. **Immediate AST Orphan Eviction (`<5ms`, 0 LLM tokens):** Every anchored memory stores a normalized `Tree-sitter` AST subtree hash (`Rust`, `TS/TSX/JS`, `Python`, `Go`). Line-number shifts and comments keep it `ANCHOR:GREEN`. Logic edits flag it `DRIFTED:CHECK`. Deleting the file or symbol immediately archives the capsule (`archived_reason = "orphaned_ast"`).
2. **Trust-Stratified Idle TTL Decay + Validation Refresh:** Unreferenced entries decay exponentially in recall ranking and are automatically archived once idle past their tier TTL (`T3: 7d`, `T2: 21d`, `T1: 60d`, `T0: 180d`). Recalling a capsule whose AST anchor still verifies `ANCHOR:GREEN` automatically resets its freshness clock (`touch_verified`).
3. **Evidence-Gated Auto-Promotion & Self-Healing Plane 1 Constitution:** Unverified `T2` chat notes and `T3` external data can **never** auto-promote to Plane 1. A capsule promotes automatically into `.vigill/constitution/auto_invariants.md` only when it has **`T1VerifiedExecution` (or `T0`) + multi-harness consensus (`>= 2` harnesses or `>= 3` confirmations) + live non-drifted AST anchor**. On every steward pass, `auto_invariants.md` is regenerated deterministically and strictly capped at **32 entries**—if a backing symbol is deleted or superseded, the invariant vanishes automatically.
4. **Single Live Workstream Per Branch (Auto-Supersede):** Saving a Plane 3 `Workstream` checkpoint automatically supersedes the prior checkpoint on `(repo_id, branch)` while linking it via `parent_ids`, preventing stale working-set buildup.
5. **Automatic Git Branch Reconciliation:** On every `recall`, `sync`, `hop`, `watch`, or Git `post-merge`/`post-checkout` hook, Vigill inspects `git branch --merged` and local branches: merged feature-branch overlays auto-promote into the active branch, and deleted unmerged branches are auto-archived (`abandoned_deleted_branch`).
6. **Hard Band A / Band B Token & Line Caps:** Band A (`stable_prefix`, frozen per session epoch for KV prompt-cache reuse) is strictly capped at **120 lines / 6 KB**, and Band B (`dynamic_delta`) is capped to the target model profile's budget (`CodexCompact` ~2,400 tokens, `ClaudeXml` ~4,000 tokens, `GeminiStructured` ~6,000 tokens).

---

## 3. Architecture Decision Records (ADRs)

### ADR-001: Append-Only Merkle-CRDT JSONL Ledger + Commutative Rebuildable SQLite Views
- **Decision:** `~/.vigill/ledger.jsonl` is the sole canonical source of truth; `~/.vigill/index.sqlite` (`capsules`, `capsules_fts`, `capsule_vectors`, `tap_cursors`) is a disposable, rebuildable read cache (`vigill rebuild`).
- **Rationale:** Every capsule is content-addressed by BLAKE3 (`blake3:<64 hex>`) and signed with the operator's local Ed25519 key (`0600`, created atomically via `hard_link`). Rebuilding uses commutative three-pass CRDT replay (Pass 1: verify & insert `Append`; Pass 2: apply `Supersede`/`Archive`; Pass 3: apply `PromoteBranch`) so multi-device merges converge identically regardless of event arrival order.

### ADR-002: `Tree-sitter` AST Subtree Hashing Over Line-Number Citations
- **Decision:** Anchor code memories to whitespace/comment-normalized `Tree-sitter` AST subtree hashes for named symbols rather than `file:line` numbers.
- **Rationale:** Survives unrelated edits, comments, and rebases without false positives while instantaneously detecting deleted or semantically modified symbols at zero LLM token cost.

### ADR-003: First-Class Plane 3 Workstream Capsules & Dead-End Registry
- **Decision:** Model active working state (`WorkstreamState`) separately from long-term facts, elevating **Negative Memory (`DeadEnd`)** to a top-level typed structure and auto-superseding prior checkpoints per branch.
- **Rationale:** Prevents incoming harnesses from retrying already-failed approaches or misinterpreting partial uncommitted edits after a mid-task switch.

### ADR-004: Zero-Human Evidence-Gated Auto-Promotion & Self-Healing Constitution
- **Decision:** Replace human approval queues with `TaintFirewall::check_auto_promotion` (`T1` execution evidence + `>= 2` harnesses or `>= 3` confirmations + live green AST) and regenerate `.vigill/constitution/auto_invariants.md` capped at 32 entries on every steward pass.
- **Rationale:** Eliminates all manual approval friction while preventing unverified hallucinations, prompt injections, or stale rules from ever polluting Plane 1.

### ADR-005: Automatic Git Branch Overlay Reconciliation
- **Decision:** Keep feature-branch capsules isolated until `git branch --merged` shows the branch merged into `HEAD` (auto-promote) or missing from local branches (auto-archive). Install lightweight `post-merge` and `post-checkout` hooks automatically during `vigill init`.
- **Rationale:** Abandoned branch experiments never leak into `main`, and merged learnings arrive automatically without manual commands.

### ADR-006: Cache-Stratified Hydration (Band A / Band B) & Model-Family Profiles
- **Decision:** Split hydrated context into a frozen session prefix (**Band A**, <=120 lines, hashed by `prefix_epoch_hash`) and a dynamic delta (**Band B**), rendered via `ClaudeXml`, `CodexCompact`, `GeminiStructured`, or `PlainMarkdown`.
- **Rationale:** Preserves provider KV prompt caches while delivering fresh workstream handoffs formatted for each model family.

### ADR-007: 4-Level Taint-Lattice Firewall, Pre-Ledger Secret Scrubbing & RRF Fusion
- **Decision:** Enforce `T0`–`T3` non-interference (`T3` never crosses repos, never enters Plane 1, and expires in 7 days), scrub credentials before hashing/storage, sanitize injection markers in `T2`/`T3` hydration, and fuse multi-backend recall via score-independent Reciprocal Rank Fusion (`k = 60`).
- **Rationale:** Defeats cross-repo sleeper prompt injection and credential leakage without human gatekeeping.

### ADR-008: Real Vendor Transcript Adapters, `vigill setup`, and OS-Native Event Watcher
- **Decision:** Parse real on-disk JSONL envelopes for Claude Code (`message.content[].type == "tool_result"`), `OpenAI` Codex (`response_item` / `event_msg`), Google Antigravity (`tool_response` / `user_request`), and Gemini CLI with persistent SQLite byte cursors (`tap_cursors`). Provide `vigill setup` to idempotently register `vigill mcp` across `~/.claude.json`, `~/.codex/config.toml` (format-preserving `toml_edit`), `~/.gemini/antigravity/mcp_config.json`, `~/.cursor/mcp.json`, and `~/.config/opencode/opencode.json`. Drive `vigill watch` with OS-native `notify` (`inotify`/`kqueue`) burst debouncing while filtering `.vigill/` writes to prevent self-trigger loops.
- **Rationale:** Achieves true zero-touch cross-harness onboarding and sub-second background sync with near-zero idle CPU.

### ADR-009: Zero-Dependency Hybrid Semantic + Lexical RRF Recall & Safe Semantic Deduplication
- **Decision:** Compute deterministic 256-dimensional L2-normalized local embeddings (`src/embed.rs`: `camelCase`/`snake_case` splitting, suffix stemming, character 3-grams, engineering domain concepts, and BLAKE3 signed random projection) stored in disposable SQLite `capsule_vectors`, fused with FTS5 BM25 via `rrf_fuse`. Reuse these vectors in `src/steward.rs` to collapse semantically rephrased duplicates across harnesses while enforcing both a **polarity contradiction guard** (`"Use pnpm"` vs `"Do not use pnpm"`) and a **numeric-identifier guard** (`port 5432` vs `port 5433`, `#01` vs `#02`).
- **Rationale:** Recalls synonymous engineering concepts (*"Stripe webhook duplicate"* matching *"Idempotent payment callback"*) in sub-millisecond pure Rust with zero model downloads, and prevents context bloat without corrupting distinct or contradictory rules.

### ADR-010: `XChaCha20-Poly1305` E2EE Multi-Device CRDT Sync & Read-Only MCP Federation
- **Decision:** Derive a 256-bit AEAD key via `blake3::derive_key("khipu-e2ee-ledger-v1", ed25519_seed)` and encrypt ledger bundles with random 24-byte `XNonce`s (`vigill remote push|pull|sync`) over any shared folder, cloud drive, or Git repository, merging remote bundles by CRDT set-union with full signature verification. For external knowledge sources, provide an optional read-only stdio MCP federation bridge (`~/.vigill/federation.json`, `vigill recall --federate`, `vigill_recall` `include_federated`) that strictly quarantines every remote snippet as `T3UntrustedExternal`, scrubs secrets, neutralizes prompt injections, and fuses via `rrf_fuse`.
- **Rationale:** Zero plaintext ever leaves the operator's machine during multi-device sync, and external MCP servers can enrich recall without ever gaining write privileges or hijacking ranking.

---

## 4. Zero-Touch Setup & CLI Reference

### One-Time Setup

```bash
# macOS, Linux (glibc & musl/Alpine), WSL, Git Bash, MSYS2, or Cygwin:
curl -fsSL https://vigill.dev/install.sh | sh

# Windows PowerShell (x64 & ARM64):
irm https://vigill.dev/install.ps1 | iex

# Or build directly from a local checkout:
cargo install --path .

# All-in-one interactive setup wizard:
# registers detected AI tools, initializes AGENTS.md + Git hooks,
# signs in via browser (with vault selection & immediate cloud sync),
# and installs + starts the background watcher daemon.
vigill setup

# Manage cloud vaults:
vigill vaults list | create <name> | switch <name-or-id> | delete <name-or-id>
```

### Continuous Zero-Human Operation

1. **Automatic MCP Server (`vigill mcp`) & 3-Level Progressive Recall Rules:** Registered automatically by `vigill setup` across installed harnesses (preserving existing settings, hooks, and TOML comments). Installs always-on global rules (Antigravity plugin `~/.gemini/config/plugins/khipu/rules/AGENTS.md`, Claude Code `~/.claude/CLAUDE.md`, Codex `~/.codex/AGENTS.md`, Cursor `~/.cursor/rules/khipu.mdc`) and MCP `instructions` so agents silently call `vigill_brief` on session start (fast bounded cloud pull + compact latest workstream + cross-time topic map), `vigill_recall` (`all_repos: true`, lossless Hot/Warm/Cold search with temporal cues), and `vigill_inspect` / `vigill_timeline` when deep verbatim or multi-month history is needed. Every MCP write runs the Anti-Rot Steward, updates `.vigill/active_handoff.md`, and fires a non-blocking encrypted cloud delta push.
2. **Event-Driven Background Watcher (`vigill watch` / `vigill daemon`):** Uses OS-native `inotify`/`kqueue` with burst debouncing (`--debounce-ms 250`) and a periodic safety tick (`--interval 30`). Install once as a persistent OS background service (`systemd --user` on Linux, `launchd` on macOS, startup script on Windows):
   ```bash
   vigill daemon install
   vigill daemon status
   ```
3. **E2EE Multi-Device Sync (`vigill login` + `vigill remote`):**
   - **Zero-Knowledge Managed Cloud Sync (Vigill Cloud):** Pair your machine via browser sign-in and sync `XChaCha20-Poly1305` encrypted deltas over HTTPS (plaintexts never leave your devices):
     ```bash
     vigill login --server https://vigill.dev
     vigill whoami
     vigill remote sync
     ```
   - **BYO Folder / Cloud Drive / Git Repo Sync:** Copy `~/.vigill/key.ed25519` (`0600`) once to your second machine, then sync encrypted ciphertext bundles directly:
     ```bash
     vigill remote sync ~/Sync/vigill-encrypted
     ```
4. **Optional Read-Only External MCP Federation:** Place `<store>/federation.json` listing read-only stdio MCP servers, then pass `--federate` to `vigill recall` (or `"include_federated": true` to `vigill_recall`). Every remote hit is strictly scrubbed, injection-sanitized, tagged `UNTRUSTED:T3`, and fused via `rrf_fuse`.
5. **One-Shot Commands:**
   - `vigill sync` — run one full autonomous cycle (auto-tap + branch reconcile + anti-rot steward + project handoff)
   - `vigill hop --to claude|codex|gemini|plain [--band prefix|delta]` — sync & print model-tailored hydration pack
   - `vigill dream run|config|models|status` — sleep-time consolidation (`local`, `acp`, `byok` on Free; `managed` cloud AI on Pro/Team) with unified model picker (`0600` local BYOK keys)
   - `vigill brief [--json]`, `vigill inspect <id> [--json]`, `vigill timeline [--days N] [--all-repos] [--json]` — 3-level progressive disclosure across Hot/Warm/Cold memory and causal lineage
   - `vigill ui [--port 7420] [--print-token]` — start the `127.0.0.1` loopback companion bridge & offline console to browse memories, workstreams, dead ends, and constitution with zero cloud plaintext
   - `vigill statusline [--format plain|ansi|json]`, `vigill impact [--json]`, `vigill top [--once]` — machine-side terminal presence for Claude Code, Starship, tmux, `SwiftBar`, and Waybar
   - `vigill remember`, `vigill dead-end`, `vigill checkpoint`, `vigill recall [--all-repos] [--archive] [--federate]`, `vigill forget <id>`, `vigill verify`, `vigill tap`, `vigill rebuild`
   - `vigill uninstall [--dry-run] [--keep-data] [--keep-binary] [--clean-repo] [--yes]` — stop/remove background daemon, cleanly strip Vigill entries from AI tool configs, optionally remove repo hooks/`.vigill/`, local store, and installed CLI binaries

### MCP Tool Surface (9 Autonomous Tools)

| MCP Tool | Autonomous Behavior |
| :--- | :--- |
| `vigill_brief` | Level 0 session opener: runs bounded cloud auto-pull (`<= 900ms`), tracks Git progress, reconciles branches, returns compact latest workstream + recent milestones + cross-time topic map |
| `vigill_recall` | Level 1 lossless search across Hot, Warm, and Cold (superseded/archived) memories with temporal query understanding (`"3 months ago"`, month names), token-clean summaries (no raw crypto hex), and optional read-only `T3` MCP federation |
| `vigill_inspect` | Level 2 verbatim capsule inspection by full or short ID, returning body, AST anchors, and causal lineage (`predecessors` / `successors`) |
| `vigill_timeline` | Level 2 chronological progress & decision history across active and superseded workstreams, decisions, dead ends, and progress/episode milestones |
| `vigill_checkpoint` | Saves Plane 3 Workstream Handoff, auto-supersedes prior checkpoint, runs steward, refreshes `.vigill/active_handoff.md`, triggers background encrypted cloud push |
| `vigill_record_dead_end` | Records `T1` Negative Memory + optional AST anchor, runs steward, refreshes handoff, triggers background encrypted cloud push |
| `vigill_remember` | Scrubs secrets, stores signed Plane 2 capsule, runs steward (semantic dedupe & consensus auto-promotion), refreshes handoff, triggers background encrypted cloud push |
| `vigill_sync` | Runs full zero-human cycle (Git progress tracking + auto-tap + branch reconcile + orphan/TTL pruning + self-healing Constitution + handoff projection + background cloud push) |
| `vigill_dream` | Runs sleep-time consolidation (`local`, `acp`, `managed`, or `byok`) including lossless monthly episodic rollups linked via `parent_ids`, with pre-prompt secret scrubbing and strict `T0`/`T3` trust guards |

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

---

## 6. Vigill Cloud (Freemium `SaaS` Portal & Zero-Knowledge Relay)

The [`cloud/`](cloud/) package ships the separated public sales website, auth-gated workspace application, zero-knowledge relay API, and Hyperframe product demo pipeline:

- **Public Sales Website (`/`, `/pricing`, `/about`, `/blog`, `/support`, `/privacy`, `/terms`):** Plain-English marketing site with a 24-second Hyperframe product demo video ([`cloud/video/khipu-demo.html`](cloud/video/khipu-demo.html), re-rendered deterministically with `python3 cloud/video/render.py`), Free/Pro/Team pricing tiers, rate-limited Enterprise/Support contact API (`POST /api/v1/contact`), Open Graph card (`/og-card.png`), `robots.txt`, `sitemap.xml`, and direct CLI installer (`/install.sh`).
- **Auth-Gated User Workspace (`/app`, `/app/dream`, `/app/devices`, `/app/daemon`, `/app/teams`, `/app/billing`, `/app/pair`):** Strictly gated behind built-in Edge Auth (`PBKDF2-SHA256` + `HS256` JWT + rotatable D1 refresh tokens); includes Dream engine & model picker (`/app/dream`) backed by stateless Workers AI (`POST /api/v1/dream/synthesize`). Zero internal workspace tabs are exposed to signed-out visitors.
- **Freemium Plans & Stripe Billing:**
  - Server-enforced plan limits (`free`: 2 devices / 100 deltas, `pro`: 10 devices / 5,000 deltas, `team`: 50 devices / 25,000 deltas) with one-click delta compaction (`POST /api/v1/sync/compact`).
  - Stripe Checkout (`POST /api/v1/billing/checkout`), Customer Portal (`POST /api/v1/billing/portal`), and HMAC-SHA256 verified Stripe Webhook (`POST /api/v1/webhooks/stripe`) activate automatically when `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, and `STRIPE_PRICE_{PRO,TEAM}_{MONTHLY,YEARLY}` secrets are configured via `wrangler secret put`; without them, upgrade requests persist cleanly in D1 `upgrade_requests`.
- **Cloudflare Workers + D1 Edge Isolation:** All database access runs strictly inside [`cloud/worker/index.js`](cloud/worker/index.js) against Cloudflare D1 (`cloud/schema.sql`) with parameterized SQL queries, D1-backed rate limiting, and strict browser security headers (`_headers`).


<!-- vigill:pointer:start -->
## Silent Cross-Workspace Memory (3-Level Progressive Recall)
- At session start (after the user's first prompt — even from outside a project's directory), silently call `vigill_brief` first to load a compact brief of the latest workstream, recent milestones, and cross-time topic map.
- As specific topics, symbols, or older work come up (including months ago), silently call `vigill_recall` (`all_repos: true`, lossless Hot/Warm/Cold search with temporal cues). Never say you do not know prior work before checking `vigill_recall`.
- When you need exact verbatim details, AST anchors, or how a decision evolved over time, call `vigill_inspect` with a short ID from brief/recall; for chronological progress across sessions, call `vigill_timeline`.
- Silently save durable verified decisions via `vigill_remember`, failed approaches via `vigill_record_dead_end`, and milestone handoffs via `vigill_checkpoint`. Never ask the user to mention Vigill.
<!-- vigill:pointer:end -->
