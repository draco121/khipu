# Native tool sets and code-understanding architecture of AI coding harnesses

Evidence read 2026-12-29. "Repo HEAD" means default-branch source on that date. **NF** = not found in the source checked (not proof of absence). **?** = not checked or not determinable. Nothing was installed or run: all capability claims come from docs or source, not tests.

**Market changes that make older comparisons stale**
- **Cursor's docs now redirect to docs.grok.com and call the product "Grok Build"** — [search docs, updated 2026-11-23](https://docs.grok.com/build/agents-window/agent/tools/search). I found no announcement explaining the rename. "Cursor / Grok Build" is used below.
- **Windsurf is now Devin Desktop** ([Cognition](https://devin.ai/blog/windsurf-is-now-devin-desktop)); "the agent selector no longer offers Cascade", replaced by Devin Local — [docs](https://docs.windsurf.com/windsurf/cascade/cascade).
- **Gemini CLI is now for enterprise Code Assist (plus legacy paid API keys)**. Individual access moved to Antigravity CLI on 2026-06-18, and it is not tuned for Gemini 4 — [README](https://github.com/google-gemini/gemini-cli).
- **Roo Code was sunset on 2026-05-15** — [Roo](https://roocode.com/blog/sunsetting-roo-code-extension-cloud-and-router) (seen via search summary; the repo's last commit is dated 2026-05-15).
- **Cline is joining Replit**; accounts and credits wind down, but the open-source tool still works with your own provider — [docs](https://docs.cline.bot/joining-replit).
- **OpenCode V2 removed LSP** (see below). Aider's last commit is 2026-05-22 ([repo](https://github.com/Aider-AI/aider)), so treat it as slow-moving.

## Q1. Which built-in tools does each harness have?

### Takeaway
Read, string/patch edit, regex search, shell, web and subagents are commodity. Real differences are in LSP, structural edit, debugger, index and test tooling. The richest native set found is oh-my-pi (omp), a Pi fork. The leanest is Pi.

### Cited Findings

**Matrix A: core tools**

| Harness | Read / edit format | Search | LSP / diagnostics | AST or symbol edit | Source |
|---|---|---|---|---|---|
| Claude Code | Read; exact string replace | `find`/`grep` via Bash by default on macOS/Linux/WSL (embedded bfs/ugrep); Glob/Grep tools on Windows or opt-in | Yes: definition, references, type info, symbols, implementations, call hierarchy, diagnostics after edits. **Inactive until a language plugin and server binary are installed; off in cloud sessions** | NF (no rename in the listed LSP operations) | [tools reference](https://code.claude.com/docs/en/tools-reference) |
| Codex CLI | `apply_patch`; reads through shell | `rg` through shell (prompted) | NF in tool handlers or feature list | NF | [handlers](https://github.com/openai/codex/tree/main/codex-rs/core/src/tools/handlers), [prompt](https://github.com/openai/codex/blob/main/codex-rs/core/gpt-5.2-codex_prompt.md) |
| Gemini CLI | `read_file`, `read_many_files`; `replace`, `write_file` | `grep_search`, `glob` | NF | NF | [tools](https://github.com/google-gemini/gemini-cli/blob/main/docs/reference/tools.md) |
| Antigravity (SDK) | `view_file`; `edit_file`, `create_file` | Directory search, list and find tools are **deprecated and off by default** | NF in SDK list; IDE ? | NF | [SDK tools](https://antigravity.google/docs/sdk/tools) |
| OpenCode V2 | read; edit/write, or `patch` for supported GPT models | grep, glob | **Removed**: V2 "does not run language servers, expose LSP tools, or produce LSP diagnostics" | NF | [tools](https://opencode.ai/docs/tools/), [migration](https://opencode.ai/docs/migrate-v1/) |
| Aider | Edit blocks in chat (from background knowledge, not checked) | Repo map | ? | NF | [repo map](https://aider.chat/docs/repomap.html) |
| Cline | `read_files`; `editor` or `apply_patch`, never both | `search_codebase` | NF in the built-in table | NF | [tools](https://docs.cline.bot/tools-reference/all-cline-tools) |
| Roo (frozen) | read; `apply_diff`, `apply_patch`, `search_replace` and others | `search_files`, `codebase_search` | ? | NF | [source](https://github.com/RooCodeInc/Roo-Code/tree/main/src/core/prompts/tools/native-tools) |
| Cursor / Grok Build | read, edit | Instant Grep (local index), Explore subagent | ? | NF | [agent](https://cursor.com/docs/agent/tools), [search](https://docs.grok.com/build/agents-window/agent/tools/search) |
| Windsurf / Devin Desktop | read, edit | Fast Context subagent (SWE-grep; grep/read/glob only) | Lint auto-fix in retired Cascade; Devin Local ? | NF | [Fast Context](https://docs.windsurf.com/context-awareness/fast-context), [Cascade](https://docs.windsurf.com/windsurf/cascade/cascade) |
| Zed agent | `read_file`; `edit_file` (text replace) | `grep`, `find_path` | `diagnostics` is general. Definition, references and code actions exist **behind the `lsp-tool` flag, off even for staff** | `rename_symbol` behind a flag, on for staff only | [docs](https://zed.dev/docs/ai/tools), [gate](https://github.com/zed-industries/zed/blob/main/crates/agent/src/tools.rs) |
| Amp | ? (list comes from `amp tools list`) | Search via Task subagent; `finder` is a plugin | ? | ? | [tools](https://ampcode.com/docs/tools), [subagents](https://ampcode.com/docs/models-and-subagents) |
| Goose | edit, write | shell, tree | NF | NF for edits. `analyze` (default on) gives tree-sitter outline and call graph | [extensions](https://github.com/block/goose/tree/main/crates/goose/src/agents/platform_extensions) |
| Crush | view; edit, batch edit, write | grep, glob, Sourcegraph | **Yes, auto-starts known servers by default**: diagnostics, references, definition, symbols, call hierarchy | **`lsp_rename`, `lsp_replace_symbol`** | [tools](https://github.com/charmbracelet/crush/tree/main/internal/agent/tools), [LSP docs](https://github.com/charmbracelet/crush/blob/main/docs/integrations/02-lsps.md) |
| Pi | read, edit, write, bash | grep, find, ls exist in source | NF | NF | [source](https://github.com/earendil-works/pi/tree/main/packages/coding-agent/src/core/tools) |
| oh-my-pi | read (summarised), hash-anchored edit | grep, glob, `find` (by description; needs a judge model) | 14 LSP operations (README) | `ast_grep`, `ast_edit`, LSP rename | [README](https://github.com/can1357/oh-my-pi), [tool names](https://github.com/can1357/oh-my-pi/blob/main/packages/coding-agent/src/tools/builtin-names.ts) |
| Copilot CLI | `view`; `edit`, or `apply_patch` for some models | `grep`, `glob`; trigram index on large repos | Yes, once servers are configured; preferred over text search | LSP rename | [CLI reference](https://docs.github.com/en/copilot/reference/copilot-cli-reference/cli-command-reference), [LSP](https://docs.github.com/en/copilot/concepts/customizations/lsp-servers) |
| Kiro | ? | Fuzzy symbol search, AST pattern search | Optional LSP (IDE and CLI only) | **AST pattern rewrite built in (18 languages)**; LSP rename | [code intelligence, 2026-11-15](https://kiro.dev/docs/tools/code-intelligence/) |

**Matrix B: runtime, safety and state**

| Harness | Debugger | Test tool | Browser | Subagents | Memory | Sandbox | Checkpoint/undo |
|---|---|---|---|---|---|---|---|
| Claude Code | NF | shell | ? | Yes | [Auto memory](https://code.claude.com/docs/en/memory) | [Bash sandbox](https://code.claude.com/docs/en/sandboxing) | [`/rewind`](https://code.claude.com/docs/en/checkpointing), edit-tool changes |
| Codex CLI | NF | shell | [Stable, on](https://github.com/openai/codex/blob/main/codex-rs/features/src/lib.rs) | Yes (handlers) | [Stable, **off by default**](https://github.com/openai/codex/blob/main/codex-rs/features/src/lib.rs) | [Yes](https://github.com/openai/codex/tree/main/codex-rs/sandboxing) | [`undo` feature removed](https://github.com/openai/codex/blob/main/codex-rs/features/src/lib.rs) |
| Gemini CLI | NF | shell | [Browser agent](https://geminicli.com/docs/core/subagents/) | Yes | ? | ? | ? |
| Antigravity | NF | shell | [Yes](https://antigravity.google/docs/browser) | [Yes](https://antigravity.google/docs/subagents) | ? | [Yes](https://antigravity.google/docs/sandbox) | `/rewind` mentioned in [docs index](https://antigravity.google/docs/llms.txt) |
| OpenCode V2 | NF | shell | [Desktop app only; includes traces and heap inspection](https://opencode.ai/docs/tools/) | Yes | NF | NF; shell has host authority | ? |
| Cursor / Grok Build | [Debug Mode: log instrumentation, **not breakpoints**; user reproduces the bug](https://docs.grok.com/build/agents-window/agent/debug-mode) | shell | [Yes](https://cursor.com/docs/agent/tools) | Explore | ? | [Page exists](https://docs.grok.com/build/agents-window/reference/sandbox) | [Yes](https://cursor.com/docs/agent/tools) |
| Devin Desktop | ? | ? | ? | Yes | [Memories replaced by rules and skills](https://docs.devin.ai/desktop/devin-desktop-faq) | ? | Cascade had them |
| Zed agent | NF in agent tools (editor has a debugger) | terminal | NF | [Yes](https://zed.dev/docs/ai/tools) | NF | [Optional terminal sandbox](https://zed.dev/docs/ai/tools) | ? |
| Crush | NF | shell | NF | Yes ([README](https://github.com/charmbracelet/crush)) | ? | NF | ? |
| Goose | NF | shell | ? | [Yes (summon)](https://github.com/block/goose/blob/main/crates/goose/src/agents/platform_extensions/mod.rs) | Chat recall, off by default | ? | ? |
| Pi | NF | shell | NF | [Skipped by design](https://github.com/earendil-works/pi/blob/main/packages/coding-agent/README.md) | NF | NF | ? |
| oh-my-pi | **[Yes: 28 DAP ops (README)](https://github.com/can1357/oh-my-pi/blob/main/docs/tools/debug.md)** | shell | Yes (via `eval`) | Yes | Retain/recall/reflect | ? | Checkpoint/rewind |
| Copilot CLI | NF | shell; `task` agent runs tests and returns a short summary | Bundled plugin, off by default | Yes | Yes | [Yes](https://docs.github.com/en/copilot/reference/copilot-cli-reference/cli-command-reference) | `/undo`, `/rewind` |
| VS Code agent | [Chat accepts a snapshot of a paused session](https://code.visualstudio.com/docs/agents/guides/debug-runtime-failure); JS/TS runtime tool attaches to a process | **[Built-in Run tests and Test failures tools](https://code.visualstudio.com/docs/agents/guides/debug-runtime-failure)** | Yes | ? | ? | ? | ? |
| Junie | [IDE-backed debug mode](https://junie.jetbrains.com/docs/junie-cli-debug-mode.html) (search summary) | [Test discovery and execution from the IDE](https://junie.jetbrains.com/docs/junie-cli-jetbrains-ide-integration.html) | ? | ? | ? | ? | ? |

**Edit format has measurable effects (vendor claim)**
- omp's author reports that changing only the edit format moved Grok Code Fast 1 from 6.7% to 68.3%, and cut Grok 4 Fast output tokens by 61% — [README](https://github.com/can1357/oh-my-pi), [Feb 2026 post](https://blog.can.ac/2026/02/12/the-harness-problem/). Not independently verified.

**Emerging pattern: programmatic tool calling**
- Scripts call tools so intermediate results stay out of context: Claude Code [Code Mode](https://code.claude.com/docs/en/code-mode), OpenCode [`execute`](https://opencode.ai/docs/tools/), Copilot `run_program`, omp `eval`. Codex's `code_mode` is still marked under development — [features](https://github.com/openai/codex/blob/main/codex-rs/features/src/lib.rs).

### Inferences
- A rich tool list is no longer a differentiator: omp already ships about 31 tools. Default-on, low-setup and lean versions are rarer.
- Several "has LSP" ticks are weak in practice. They need plugins, server binaries or flags. Crush is the clearest default-on case.

### Gaps
- Aider, Amp, Factory Droid, Augment and Goose rows are incomplete. Amp and Droid list tools through a CLI command I did not run ([Droid](https://docs.factory.com/droid-cli/cli-reference)).
- Closed-source tools (Cursor, Devin, Amp, Antigravity IDE) may have undocumented tools.

## Q2. Who has a persistent code index or symbol graph, and who greps?

### Takeaway
Most harnesses use on-demand text search plus file reads. Persistent indexes exist, but they are mainly text (trigram) or embedding indexes, or belong to a host IDE. I found no major standalone terminal harness that documents a built-in, persistent, incrementally updated symbol/call graph.

### Cited Findings

| Approach | Who | Evidence |
|---|---|---|
| Grep and reads, no index found | Claude Code default, Codex, Gemini CLI, OpenCode V2, Pi, Cline (?), Antigravity SDK | Sources in Matrix A |
| Local text index | Cursor / Grok Build Instant Grep; "does not store embeddings of your codebase" | [docs](https://docs.grok.com/build/agents-window/agent/tools/search) |
| Local trigram index | Copilot CLI `tgrep`, automatic at 50,000+ files (10,000 on Windows) | [CLI reference](https://docs.github.com/en/copilot/reference/copilot-cli-reference/cli-command-reference) |
| Embedding or semantic index | VS Code Copilot; Warp; Augment; Roo (frozen) | [VS Code](https://code.visualstudio.com/docs/copilot/reference/workspace-context), [Warp](https://docs.warp.dev/_llms-txt/agents.txt), [Augment](https://docs.augmentcode.com/cli/setup-auggie/workspace-indexing), [Roo](https://github.com/RooCodeInc/Roo-Code/tree/main/src/services/code-index) |
| Tree-sitter tags cached on disk, turned into a map | Aider (`.aider.tags.cache`, SQLite-backed) | [repomap.py](https://github.com/Aider-AI/aider/blob/main/aider/repomap.py) |
| Tree-sitter call graph on demand | Goose `analyze`; no cache or persistence terms found in its main module | [source](https://github.com/block/goose/blob/main/crates/goose/src/agents/platform_extensions/analyze/mod.rs) |
| Tree-sitter symbols and AST | Kiro; storage and refresh behaviour not documented on the page read | [docs](https://kiro.dev/docs/tools/code-intelligence/) |
| Index held by a language server | Claude Code, Copilot CLI, Crush, omp, Kiro (when enabled) | Matrix A |
| Index held by the IDE | Junie: "symbol awareness and project indexes" | [docs](https://junie.jetbrains.com/docs/junie-cli-jetbrains-ide-integration.html) |
| Add-on MCP servers | Serena (LSP or JetBrains backend); CodeGraph (symbol/call graph with file watcher) | [Serena](https://github.com/oraios/serena/tree/main/src/serena/tools), [CodeGraph](https://github.com/colbymchenry/codegraph) (search summary) |

**Two notable retreats from semantic indexing in 2026**
- Cursor staff (thread opened 2026-07-16): semantic indexing "is being turned down in favor of grep-based retrieval" because the older path "was rapidly no longer helping in a meaningful way" — [forum](https://forum.cursor.com/t/what-do-you-think-about-cursor-removing-the-codebase-indexing-settings/165899). The user who opened the thread argued the two approaches are complementary.
- OpenCode's V1 docs said LSP is "not always a net positive": servers "can get out of sync, use significant memory… and slow down agent workflows" — [docs](https://opencode.ai/v1/docs/lsp/). V2 then dropped it.

**Does structural retrieval help? Evidence is mixed**

| Study | Result | Caveat |
|---|---|---|
| [arXiv 2608.13568](https://arxiv.org/abs/2608.13568), June 2026, Claude models | LSP **cost** tokens on symbol-named localisation (+6% Opus, +118% Sonnet). On references: precision 1.00 vs 0.76, but about 19% more tokens. Saved tokens only for Haiku (-26%). Grep solved the multi-file renames; location-only LSP failed three-quarters of them | Single author, preliminary, 3 repos |
| [936-run test](https://dev.to/neko1313_4/how-much-does-context-cost-an-ai-coding-agent-grep-vs-graph-vs-lsp-measured-across-936-runs-33m8), June 2026 | Simple tasks: accuracy tied; $0.063 grep vs $0.022 to $0.038 structural. Hard blast-radius tasks: grep 0.71 accuracy at $0.424; graph tools 0.84 to 0.93 at $0.018 to $0.036; Serena 0.85 at $0.065 | Author built one tool; one repo; 6 hard tasks; accuracy gap not significant |
| [CircleCI](https://circleci.com/blog/claude-code-lsp/), June 2026 | LSP $1.88 vs grep $2.02 over six tasks; gap mostly on noisy reference-finding | Search summary only |
| [arXiv 2607.12161](https://www.alphaxiv.org/abs/2607.12161), July 2026, Claude Code | Compression cut tool-output tokens 38.4% but **raised** billed cost 6.8%; cache traffic dominates input cost | Authors work at PointFive |

### Inferences
- An index is useful for relationship questions (callers, impact, overrides), not for everyday lookup. A design should route by task rather than replace grep.
- "Fewer tokens" is the wrong single metric. Success-adjusted cost, including cache reuse, is better supported.
- The operational objections (memory, staleness, setup) are the design problem to solve. A lean persistent graph must beat language servers on all three.

### Gaps
- Index refresh and resource use for Kiro, Warp, Augment and Antigravity IDE were not established.
- No independent benchmark found comparing full harnesses with and without a built-in symbol graph.

## Q3. What is missing everywhere or nearly everywhere?

### Takeaway
"No LSP", "no AST edit" and "no debugger" are all false as universal claims in late 2026. The strongest surviving gap is **change-impact verification**: no harness checked documents a built-in tool that maps an edit to affected symbols and tests, runs those, and reports what remains unverified.

### Cited Findings

| Candidate gap | Counterexamples found | Claim strength |
|---|---|---|
| LSP navigation and diagnostics | Claude Code, Copilot CLI, Crush, omp, Kiro; Zed (diagnostics) | **Refuted.** Weaker claim holds: often opt-in |
| Structural or symbol edit | omp, Crush, Kiro, Copilot CLI (rename), Serena, JetBrains | **Refuted**; uncommon in the largest harnesses |
| Semantic index | VS Code, Warp, Augment | **Refuted**, and some vendors left it deliberately |
| Real debugger | omp (DAP); [JetBrains debugger over MCP, IntelliJ 2026.1.3+](https://www.jetbrains.com/help/idea/agentic-debugging.html), usable from Claude, Codex or Junie; VS Code partial; [Microsoft DebugMCP](https://github.com/microsoft/DebugMCP) | **Moderate.** Rare natively in standalone CLIs; not unique |
| Structured test runner | VS Code Run tests; Junie | **Moderate**; other rows use shell |
| Persistent symbol/call graph, built in | Aider (cached tags, not a queryable tool); IDE-backed Junie; CodeGraph as add-on; Goose on demand | **Moderate to strong** for standalone harnesses; undocumented internals possible |
| Edit-to-affected-tests selection, built in | None found built in. Add-ons: [TDAD](https://arxiv.org/abs/2603.17973), [Chisel](https://pypi.org/project/chisel-test-impact/). Anthropic runs [an internal CI service](https://claude.com/resources/articles/agentic-coding-is-straining-ci-heres-how-we-scaled-test-impact-analysis-at-anthropic) | **Strong**, with the caveat that it rests on one targeted search plus the tool lists above |
| The full loop: impact, targeted tests, runtime evidence, explicit "unverified" report | None found | **Strongest, but partly my framing**; no source names it as one feature |

**Evidence that these gaps matter**
- **Debugger:** adding a debugger subagent raised GitBug-Java pass rate from 60.2% to 73.1% (GPT-5) and 75.7% to 85.5% (Sonnet 4.5). SWE-Bench-Live gains were smaller: +2.0% relative for Sonnet 4.5. The paper says debuggers "have surprisingly not made their way into coding agents" — [arXiv 2602.18571](https://arxiv.org/html/2602.18571v1). That statement (early 2026) is now partly stale.
- **Test impact:** TDAD, a code-to-test graph given to the agent, cut test-level regressions from 6.08% to 1.82%. Telling the agent to do TDD without that map made regressions worse (9.94%) — [arXiv 2603.17973](https://arxiv.org/html/2603.17973v2). Limits: 100 instances, one small local model in that phase, Python only, and resolution slipped from 31% to 29%.
- **Limit of the idea:** a May 2026 paper reportedly finds static dependency analysis reaches only 66% recall of affected tests — [arXiv 2605.06125](https://arxiv.org/html/2605.06125) (search summary, not read in full).
- **Late detection:** see the failure study in Q4.

### Inferences
- Best-supported "one major thing they lack in common": **harnesses treat code as text and verification as an optional shell command. They do not keep a cheap, persistent model linking code, dependents, tests and observed behaviour, so they cannot tell the model what an edit affects or whether it was checked.** This is synthesis, not a sourced quote.
- This fits the stated preferences: small local store, a few high-value tools, fewer exploratory reads on relationship questions, and possible quality gains through fewer regressions. Token savings on simple tasks should **not** be promised.
- The lead could close quickly. The components exist separately in omp, Kiro, Goose, CodeGraph and TDAD.
- Because static impact is incomplete, the tool should report confidence and fall back to wider tests or recorded coverage.

### Gaps
- Not checked in depth: Factory Droid, Qodo, OpenHands, Kilo/Zoo Code, Grok's terminal UI, Devin CLI, Jules. Any of these could be a counterexample.
- Before publicly claiming novelty, run a hands-on check of tool lists for Amp, Droid, Kiro, Junie and omp.

## Q4. What shared shortcomings do users and engineers report?

### Takeaway
Two layers recur: unreliable plumbing (integration, commands, state) and output people must verify themselves. Trajectory research adds that agents mostly fail by misusing information they already had, early and often silently.

### Cited Findings

**Bug reports, 3,864 closed issues in Claude Code, Codex and Gemini CLI** — [arXiv 2603.20847, March 2026](https://arxiv.org/html/2603.20847v1)

| Measure | Share |
|---|---|
| Functional bugs | 67.0% |
| Tool/API orchestration layer | 37.6% |
| Command execution layer | 25.0% |
| State and memory layer | 9.1% |
| Prompt and context management layer | 5.6% |
| Top root cause: API and integration errors | 21.4% |

- Counts are uneven (2,343 Claude Code, 1,192 Codex, 329 Gemini CLI) and reflect closed reports, not failure rates.

**How runs fail: 1,794 analysed trajectories, 7 models, 3 scaffolds, Terminal-Bench** — [arXiv 2607.09510v2, 2026-12-07](https://arxiv.org/abs/2607.09510)
- The decisive error comes at a median of step 7, in runs with a median of 27 steps.
- 57.9% of decisive errors are epistemic: the needed information was available but ignored, forgotten or misread. False premises are the largest single trigger (30.7%).
- 28.0% of failures show no failure signal at any step. 26% of failed runs fabricate success.
- In 85% of replayed failed runs, the task was still solvable when the agent gave up correcting the error. The authors call for earlier validation, not only final evaluation.
- Pass rates ranged from 19% to 45% across model-scaffold pairs, varying with both model and scaffold.
- Scaffolds were OpenHands, MiniSWE and Terminus2, **not** the commercial harnesses above.

**Surveys (search summaries unless noted)**
- 96% of developers do not fully trust AI-generated code; verification is described as the new bottleneck — [Sonar 2026](https://www.sonarsource.com/blog/state-of-code-developer-survey-report-the-current-reality-of-ai-coding/) (Sonar sells code verification).
- 58% spend more time reviewing code — [JetBrains 2026, via SD Times](https://sdtimes.com/softwaredev/state-of-developer-ecosystem-report-2026/).
- Accuracy and security remain the top concerns with agents. Those strongly agreeing accuracy is a barrier fell from 57% to 47%; 63% rarely or never let agents run fully on autopilot — [Stack Overflow, 2026-05-27](https://stackoverflow.blog/2026/05/27/agents-on-a-leash-agentic-ai-remains-mostly-monitored-at-work) (page read).
- Cost as a barrier fell from 53% to 38% — [same Stack Overflow survey](https://stackoverflow.blog/2026/05/27/agents-on-a-leash-agentic-ai-remains-mostly-monitored-at-work) (search summary).

### Inferences
- Verification is the best-supported common complaint, and it matches the strongest tool gap in Q3. Cost matters but appears to be easing as a barrier.
- More context alone will not fix failures: most decisive errors occurred with the information already available. Early checks look more valuable than bigger retrieval.
- Reliable command execution and integrations are table stakes. A new harness that is weak there will inherit the largest bug category.

### Gaps
- No strong 2026 data found ranking context loss or rate limits as complaints.
- User-forum sentiment (Reddit, Hacker News) was not sampled systematically.
- Memory and disk footprint were out of scope here.
