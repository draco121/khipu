# Vigill Desktop-First Distribution Kit (`launch-30d`)

High-intent channels where developers already sit at a terminal. Every outbound link uses `launch-30d` UTM tracking. All claims match verified benchmarks and current Option B pricing (Starter `$0` locally on 1 device up to 100 active memories; Pro `$15/mo` or `$12/mo` yearly unlocks unlimited memories, post-quantum E2EE sync across 25 devices, and 400 Managed Cloud Dreaming runs/mo; Plus `$25/mo` or `$20/mo` yearly unlocks unlimited devices and 2,000 runs/mo).

---

## 1. Show HN (`news.ycombinator.com`)

**Post Timing:** Tuesday or Wednesday, 8:00 AM to 10:00 AM PT.

**Title (61 chars):**
`Show HN: Vigill - Local Markdown memory shared across AI CLIs`

**URL:**
`https://vigill.dev/`

**Maker First Comment (plain HN text, zero Markdown bold or backticks):**
> Hi HN, I built Vigill (v0.5.2), a local-first memory plane in Rust 2024 (unsafe_code = "forbid") that shares decisions, preferences, and ruled-out fixes across Claude Code, Cursor, Codex, Antigravity, Windsurf, and OpenCode.
>
> Switching between tools mid-task usually resets context. Worse, a new session often suggests the exact fix that already failed an hour ago. Instead of running Docker or another database server, Vigill writes atomic Markdown notes with YAML frontmatter on your machine so you can read, edit, or pin rules directly in Obsidian or VS Code.
>
> A few engineering choices behind it:
>
> - 39 ms median local recall, 0 LLM calls on save: pure-Rust FTS5 paired with offline integer-quantized semantic retrieval and 1-hop typed links.
> - 9-language AST symbol anchoring: links notes to functions and types across Rust, TS/TSX/JS, Python, Go, Java, C, C++, and Ruby so stale notes flag automatically after a refactor.
> - Local-first privacy and optional E2EE sync: secrets redact on-device before persistence. Optional Pro sync encrypts each note client-side (XChaCha20-Poly1305) with keys wrapped per device via ML-KEM-768 + X25519.
> - Public benchmarks across 2,827 unseen questions: 82.7% on LongMemEval-S (139/168), 100% safe abstention on unanswerable prompts (30/30), 76.7% on LoCoMo with periodic Dream consolidation (+15.0 pts over raw notes, 97.8% trick-safe), and 96.2% prompt compression on PersonaMem-32k. Full tables and failure categories: https://vigill.dev/benchmarks
>
> Pricing trade-offs upfront:
>
> - Starter ($0 forever, free account required, no credit card): 1 local device, up to 100 active durable memories. Existing notes stay readable and editable forever.
> - Pro ($15/mo or $12/mo yearly): unlimited memories, E2EE sync across up to 25 devices, and 400 Managed Cloud Dreaming runs/mo across 7 open-weight Workers AI models.
> - Plus ($25/mo or $20/mo yearly): unlimited devices and 2,000 Dream runs/mo.
>
> Install on macOS/Linux/WSL:
>
>   curl -fsSL https://vigill.dev/install.sh | sh && vigill setup
>
> Windows PowerShell:
>
>   irm https://vigill.dev/install.ps1 | iex
>
> What breaks first in your multi-tool setup? Happy to answer questions on the hybrid retrieval design, abstention gating, or eval limits.

---

## 2. Developer Newsletter Pitches

Send short plain-text emails from `hello@vigill.dev`. Follow up once after 7 days only if unanswered.

### Console.dev
- **Subject:** `Tool submission: Vigill (local Markdown memory for 6 AI coding CLIs)`
- **Body:**
  > Hi team, submitting Vigill (`https://vigill.dev/?utm_source=console&utm_medium=newsletter&utm_campaign=launch-30d&utm_content=pitch-v1`) for Console.dev. It is a Rust CLI and MCP server that shares plain Markdown memory across Claude Code, Cursor, Codex, Antigravity, Windsurf, and OpenCode with 39 ms local recall, 0 LLM calls on save, and 9-language AST anchoring. Public evals (82.7% LongMemEval-S, 100% safe abstention 30/30): `https://vigill.dev/benchmarks?utm_source=console&utm_medium=newsletter&utm_campaign=launch-30d&utm_content=pitch-bench`. Starter is free locally on 1 device (up to 100 active memories); Pro adds unlimited memories and post-quantum E2EE sync.

### TLDR Dev
- **Subject:** `Vigill: 39 ms local memory plane shared across Claude Code, Cursor & Codex`
- **Body:**
  > Hi TLDR editors, quick pitch: Vigill keeps one local Markdown memory shared across 6 AI coding tools (Claude Code, Cursor, Codex, Antigravity, Windsurf, OpenCode) with zero Docker containers, 0 LLM calls on save, and 39 ms hybrid recall. Scored 82.7% on LongMemEval-S and 100% safe abstention (30/30) across 2,827 unseen questions. Link: `https://vigill.dev/?utm_source=tldr&utm_medium=newsletter&utm_campaign=launch-30d&utm_content=pitch-v1`.

### Pointer
- **Subject:** `Benchmark writeup: Why plain Markdown beats raw chat dumps (+15 pts on LoCoMo)`
- **Body:**
  > Hi Pointer team, sharing a short engineering writeup on coding-agent memory: `https://vigill.dev/blog/why-plain-markdown-files-beat-heavy-memory-servers?utm_source=pointer&utm_medium=newsletter&utm_campaign=launch-30d&utm_content=pitch-v1`. Covers progressive recall (96.2% compression on PersonaMem-32k), 100% safe abstention on unanswerable prompts, and why periodic consolidation lifts LoCoMo timeline accuracy from 54.2% to 89.7%.

### This Week in Rust
- **Subject:** `Crate/tool mention: Vigill v0.5.2 (unsafe_code=forbid Rust memory plane for AI agents)`
- **Body:**
  > Hi TWiR editors, submitting Vigill v0.5.2 (`https://vigill.dev/?utm_source=twir&utm_medium=newsletter&utm_campaign=launch-30d&utm_content=pitch-v1`). Pure Rust 2024 with `unsafe_code = "forbid"`, sans-IO JSON-RPC MCP server, offline integer-quantized semantic retrieval alongside FTS5, and client-side `ML-KEM-768 + X25519` key wrapping for optional encrypted sync.

### Bytes (`bytes.dev`)
- **Subject:** `Quick tool tip: Stop re-explaining dead ends between Claude Code and Cursor`
- **Body:**
  > Hi Bytes crew, pitching Vigill (`https://vigill.dev/?utm_source=bytes&utm_medium=newsletter&utm_campaign=launch-30d&utm_content=pitch-v1`): one local Markdown memory shared across 6 AI coding CLIs so your editor skips approaches that already broke in your terminal. 39 ms recall, 0 LLM calls on save, free locally up to 100 active memories.

---

## 3. Reddit `u/vigilldotdev` Days 2 to 8 Warm-Up Checklist

Goal: pass new-account AutoModerator filters before Day 9 (`r/cursor`) and Day 11 (`r/ClaudeAI`).

- [ ] **Profile setup (Day 2):** Set display name (`Vigill · Local AI Memory`), short plain bio (`Building local-first memory across Claude Code, Cursor & Codex.`), and link `https://vigill.dev/?utm_source=reddit&utm_medium=community&utm_campaign=launch-30d&utm_content=profile`.
- [ ] **Day 2–3 (Karma +5):** Leave 2 helpful technical comments in `r/ClaudeAI` or `r/cursor` answering context-management or MCP setup questions (zero links to Vigill).
- [ ] **Day 4–5 (Karma +10):** Leave 2 comments in `r/rust` or `r/LocalLLaMA` on local retrieval, FTS5, or quantized embeddings (zero links).
- [ ] **Day 6–7 (Karma +15):** Reply thoughtfully to 2 Obsidian/VS Code workflow threads in `r/ObsidianMD` or `r/vscode` sharing Markdown organization lessons.
- [ ] **Day 8 check:** Confirm account age >= 8 days and comment karma >= 15 before Day 9 `r/cursor` post goes live. Disclose maker role on line 1 of every Vigill post.

---

## 4. High-Intent Desktop X Engineering Threads

### Thread 1: Architecture & Accuracy (for builders at a terminal)
1. Most AI coding tools forget what failed an hour ago the moment you switch from Claude Code to Cursor. I built Vigill in Rust 2024 (`unsafe_code = "forbid"`) so decisions and ruled-out fixes follow you locally in plain Markdown.
2. Why no Docker or vector server on your laptop? Indexing uses SQLite FTS5, offline quantized embeddings, and 9-language AST symbol anchors. Median local recall takes 39 ms with 0 LLM calls on save.
3. Public benchmarks across 2,827 unseen questions: 82.7% LongMemEval-S (139/168), 100% safe abstention (30/30 unanswerable caught), 76.7% LoCoMo with Dreaming (+15.0 pts over raw notes), and 96.2% prompt compression on PersonaMem-32k.
4. Privacy works locally first: secrets redact before hitting disk. Optional Pro sync encrypts each note client-side with XChaCha20-Poly1305 and wraps keys per device via ML-KEM-768 + X25519.
5. Try Starter free locally (free account, no card; 1 device, up to 100 active memories; read/edit forever). Pro ($15/mo or $12 yearly) unlocks unlimited memories and E2EE sync across 25 devices. `curl -fsSL https://vigill.dev/install.sh | sh && vigill setup` https://vigill.dev/benchmarks?utm_source=x&utm_medium=social&utm_campaign=launch-30d&utm_content=desktop-thread-arch

### Thread 2: Why Abstention Beats Guessing
1. A memory tool that invents last month's decision causes worse bugs than one that admits it does not know. We tested Vigill against 30 unanswerable LongMemEval-S prompts and 134 false-premise LoCoMo traps.
2. Results: 30/30 safe abstention (100%) on LongMemEval-S and 131/134 trick-safe (97.8%) on LoCoMo. When evidence is missing, the agent asks instead of guessing from stale notes.
3. Raw session logs also blur dates over time. Running periodic Dream consolidation lifted LoCoMo temporal date accuracy from 54.2% to 89.7% (+35.5 pts) while keeping pinned rules untouched.
4. Inspect every chart and failure mode on our benchmarks page, or install directly from your terminal: https://vigill.dev/benchmarks?utm_source=x&utm_medium=social&utm_campaign=launch-30d&utm_content=desktop-thread-abstention
