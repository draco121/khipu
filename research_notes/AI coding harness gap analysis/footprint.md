# Memory, storage and startup footprint of AI coding harnesses and editors

Evidence labels: **[M-local]** = measured for these notes on 2026-12-29; **[M-3p]** = measured by a third party; **[Vendor]** = vendor statement; **[User]** = individual bug report, usually one machine; **[Weak]** = secondary source with no usable method.

**[M-local] method.** Linux x64 sandbox, 4 vCPU, 15 GB RAM, Node 22.24.0. Packages came from the public npm/PyPI registries, installed with install scripts disabled, and were run with **networking disabled**, a fresh HOME, dummy API keys and an empty project folder.
- `--version`: median of 10 runs after one warm-up; peak RSS from the OS.
- Idle: first-run TUI in a 120x40 terminal, process tree summed after 45 s. Six tools were run twice with near-identical results; the others once.
- Limits: no model turn was run. Several tools stopped at a login, trust or setup screen, so those figures are a **floor, not a working-session number**. Offline retries may distort some. The harness script was ad hoc and has not been reviewed by anyone else.

## 1. Implementation, size, RAM, startup and disk growth per tool

### Takeaway
Shipping sizes are now mostly 120-420 MB, whatever the language: Codex is Rust and still installs 417 MB. Idle RAM runs from about 90 MB (pi) to about 580 MB (OpenCode 1.19.6) among mainstream CLIs. The only independent same-task test that includes a tiny native harness found fx (Zig) at 8 MB on disk and 22 MiB RSS, against 177 MiB for Claude Code and 573 MiB for OpenCode.

### Cited Findings

**A. Best independent same-task comparison [M-3p].** Upstash, Dec 2026, one box per agent, Claude Opus 5.5 at medium effort, 40 code-review runs per agent on Kubernetes v1.36.0 — [Upstash](https://upstash.com/blog/claude-code-vs-opencode-vs-pi-vs-fx)

| Tool | Version | Install | Startup to first request | RSS, one-word reply | RSS, review median | First-request tokens | Review input tokens |
|---|---|---|---|---|---|---|---|
| fx (Vercel Labs, Zig) | 0.0.20 | 8.0 MB | 5 ms | 5.6 MiB | 22 MiB | 6,102 | 51k |
| Freehand (Microsoft Research, Python) | 0.1.5 | 143 MB | 772 ms | 96 MiB | 109 MiB | 1,332 | 24k |
| pi (Node) | 1.10.0 | 129 MB | 329 ms | 118 MiB | 145 MiB | 2,382 | 34k |
| Claude Code | 2.1.346 | 328 MB | 174 ms | 147 MiB | 177 MiB | 17,639 | 130k (95% cached) |
| OpenCode | 2.5.1 | 268 MB | 785 ms | 378 MiB | 573 MiB | 7,240 | 69k |

- All five caught the planted bug in 40 of 40 runs, with median times of 27.9-33.5 s, so on this one task footprint did not buy quality or speed — [Upstash](https://upstash.com/blog/claude-code-vs-opencode-vs-pi-vs-fx)
- Caveats: one easy task (everyone scored 100%); box CPU/RAM not stated; the page is dated Dec 9 but says versions were current on Dec 14; Upstash promotes its own box product — [Upstash](https://upstash.com/blog/claude-code-vs-opencode-vs-pi-vs-fx)

**B. Live authenticated sessions [M-3p].** Oyren, 17 Oct 2026, Linux, PSS of harness only (MCP and tool children excluded) — [Oyren](https://oyren.ai/blog/ai-coding-agent-memory-usage)

| Tool | Fresh, 60 s after "ok" | Long-running sessions |
|---|---|---|
| Codex CLI 0.160.1 | 227 MiB | median 198-232, range 139-454 (25 sessions) |
| Claude Code 2.1.301 | 284 MiB | median 277 (3 sessions); 492 (1 session) |
| Antigravity CLI `agy` 1.3.0 | 264 MiB | median 214, range 196-362 (3 sessions) |
| OpenCode 1.17.18 | 804 MiB (provider error) | not measured |
| Cursor Agent CLI 2026.09.10 | 176 MiB (login screen) | not measured |
| Gemini CLI 0.50.0 | 124 MiB + 241 MiB in tool children (auth screen) | not measured |

- Caveats: one launch per harness, differing configs, page labelled AI-written, publisher sells hosted dev environments — [Oyren](https://oyren.ai/blog/ai-coding-agent-memory-usage)

**C. Current-version sizes and first-run idle [M-local], 2026-12-29.** Package pages are linked for version and size; RAM and time figures are from the local run described above.

| Tool (version) | Runtime shipped | Install on disk | `--version` time / peak RSS | First paint | Idle RSS (state) |
|---|---|---|---|---|---|
| [pi 1.12.0](https://www.npmjs.com/package/@earendil-works/pi-coding-agent) | JS on system Node | 120 MB (171 MB in blocks, 16,299 files), Node extra | 303 ms / 93 MB | 0.45 s | **92 MB** (main prompt) |
| [Codex 0.180.0](https://www.npmjs.com/package/@openai/codex) | Rust, static musl | 417 MB (main binary 317 MB, code-mode host 59 MB, voice host 42 MB) | 10 ms / 18 MB; 52 ms via npm shim | 0.01-0.02 s | 113-115 MB (login) |
| [Amp 0.0.1798502459](https://www.npmjs.com/package/@ampcode/cli) | single binary | 152 MB | 445 ms / 209 MB | 0.46 s | 128 MB (login) |
| [Cline CLI 3.0.77](https://www.npmjs.com/package/cline) | binary + JS packages | 329 MB (409 MB in blocks, 24,048 files) | 1,301 ms / 215 MB | 1.2 s | 157 MB (trust prompt) |
| [Qwen Code 0.34.0](https://www.npmjs.com/package/@qwen-code/qwen-code) | Node, also bundles a 107 MB Bun | 317 MB | 48 ms / 42 MB | 1.7 s | 192-199 MB (main prompt) |
| [Auggie 1.3.1](https://www.npmjs.com/package/@augmentcode/auggie) | JS on Node | 71 MB, Node extra | 1,962 ms / 247 MB | 1.8 s | 222 MB (login) |
| [Mistral Vibe 3.2.9](https://pypi.org/project/mistral-vibe/) | Rust front end + separate app server | 453 MB incl. ~14 MB venv | 35 ms / 18 MB | 0.56 s | 255 MB (27 MB UI + 227 MB server; onboarding) |
| [Kimi Code 2.11.1](https://www.npmjs.com/package/@moonshot-ai/kimi-code) | JS on Node | 58 MB, Node extra | 1,875 ms / 327 MB | 2.4 s | 317 MB (trust prompt) |
| [Gemini CLI 0.74.1](https://www.npmjs.com/package/@google/gemini-cli) | JS on Node | 121 MB, Node extra | 2,203 ms / 205 MB | 3.2-3.4 s | 355 MB RSS / 310 MB PSS, two Node processes (main prompt) |
| [Copilot CLI 1.0.129](https://www.npmjs.com/package/@github/copilot) | single binary (258 MB) | 247 MB **+ 382 MB unpacked to `~/.cache/copilot` on first run** | 136 ms / 83 MB | 1.5-1.7 s | 375 MB (main prompt) |
| [OpenCode 1.19.6](https://www.npmjs.com/package/opencode-ai) | Bun-compiled binary | 216 MB per binary (412 MB here: npm also fetched the baseline build) | 727 ms / 130 MB | 6.1-6.2 s (offline) | 581 MB, peak 764-807 (main prompt) |
| [oh-my-pi 19.8.16](https://www.npmjs.com/package/@oh-my-pi/pi-coding-agent) | JS + 167 MB native addon | 343 MB | 1,535 ms / 227 MB | 2.0 s | 666 MB (setup) |
| [Kilo CLI 7.11.3](https://www.npmjs.com/package/@kilocode/cli) | compiled binary | 278 MB per binary (660 MB here, incl. baseline) | 1,544 ms / 172 MB | n/a | n/a (exited offline; peak 739 MB) |
| [Claude Code 2.1.358](https://www.npmjs.com/package/@anthropic-ai/claude-code) | single native binary | 312 MB | 15 ms / 36 MB | n/a | n/a (exited offline; peak 112 MB) |

- npm's `latest` OpenCode is 1.19.6 (published Nov 2026) while GitHub releases are at 2.6.x, so row C is **not** current OpenCode; use row A (2.5.1) or the 2.6.x reports below — [npm](https://www.npmjs.com/package/opencode-ai), [OpenCode 2.6.0 changelog](https://opencode.ai/changelog/v2.6.0)
- Kimi Code printed version 2.9.1 although package 2.11.1 was installed; cause not checked.

**D. Tools not in the local run**
- **Aider**: Python; last PyPI release 0.86.2 dated 2026-02-12, so effectively stale. The wheel is only 0.38 MB, but the metadata lists 301 dependency entries (including optional extras) — [PyPI](https://pypi.org/project/aider-chat/)
- **Crush**: v1.2.1 released 24 Dec 2026 — [GitHub](https://github.com/charmbracelet/crush/releases/latest). Its v1.0.0 Go binary was reported as 109.6 MB, with `--version` at a 45.8 ms median **[M-3p, read from a search excerpt only; the page now returns 404]** — [dev.to](https://dev.to/frankchu/1096mb-binary-46ms-start-crush-v10-probed-nbk)
- **Goose**: v1.64.0, 17 Dec 2026 — [GitHub](https://github.com/block/goose/releases/latest). Installed size of goose-cli 1.41.0 reported as 272.95 MB **[search excerpt only]** — [T2 package listing](https://www.t2linux.com/packages/goose-cli)
- **zerostack** (Rust, 1.8.8, 26 Dec 2026): 26 MB binary, ~16 MB average and ~24 MB peak RAM **[Vendor, no method given]** — [docs.rs](https://docs.rs/crate/zerostack/latest). It has grown: version 1.0.1 claimed 8.9 MB and ~8 MB RAM — [docs.rs 1.0.1](https://docs.rs/crate/zerostack/1.0.1/source/README.md)
- **fx**: CI fails a pull request if commands such as `fx help` exceed 2 ms on Linux; labelled "Experimental. Use at your own risk" — [GitHub](https://github.com/vercel-labs/fx)
- **OpenCode desktop** 2.6.0 moved from Electron to Rust. A third party measured the window at 708 MB (Electron 1.19.6) against 192 MB (Rust preview) on an M4 Mac; startup went from 556 ms to 38.1 ms; Mac installer is 179 MB, against 348 MB for 2.5.1. The unchanged Bun/TypeScript server still used 755-900 MB **[M-3p/User, via secondary article]** — [Botmonster, 2026-12-27](https://botmonster.com/coding/opencode-dumped-electron-for-rust-but-a-memory-hog-stayed/)
- **Zed / Cursor / Windsurf editors**: comparison blogs cluster near 120-200 MB idle for Zed, 400-920 MB for Cursor and 720 MB-1.1 GB for Windsurf **[Weak: figures conflict and I could not verify any method]** — [Tech Insider](https://tech-insider.org/cursor-vs-windsurf-vs-zed-2026/), [dev.to](https://dev.to/jangwook_kim_e31e7291ad98/cursor-vs-windsurf-vs-zed-the-honest-ai-ide-comparison-for-2026-4049). Zed's own page says it uses less memory and starts faster but gives no numbers — [Zed](https://zed.dev/compare/cursor)

**E. Trend**
- Claude Code 2.1.243 (Aug 2026): download cut from ~340 MB to ~75 MB by compression; code loaded on demand saves ~40-70 MB per session **[Vendor]** — [Anthropic](https://claude.com/changelog/claude-code-smaller-install), [changelog](https://code.claude.com/docs/en/changelog). Installed size is still 312 MB [M-local].
- Claude Code 2.1.335 to 2.1.339: peak resident memory 285 MB to 152 MB on the same `claude -p` task, 8 Dec 2026, Mac mini M4 **[M-3p, one run per version, short headless run only; publisher sells an agent manager]** — [AgentsRoom](https://agentsroom.dev/blog/claude-code-memory-usage-measured). **Claude Code RAM figures from before December 2026 are therefore stale**, including table B.

**F. On-disk growth**
- One user, one project, about a month: OpenCode database 2.4 GB, against 86 MB for Claude Code and 95 MB for Codex. Under 1% of it was conversation text; most was reasoning and tool results **[User, Apr 2026]** — [dev.to](https://dev.to/whtsky/garbage-collecting-opencodes-24-gb-session-database-7b5)
- Claude Code `~/.claude` about 1.5 GB: plugins 866 MB, transcripts 434 MB, security 266 MB **[M-3p, Jul 2026]** — [Classmethod](https://dev.classmethod.jp/en/articles/ai-coding-cli-ssd-write-issues-investigation/)
- Claude Desktop's support folder: 9.2 GB, of which 6.2 GB is VM bundles **[M-3p, Jul 2026]** — [Classmethod](https://dev.classmethod.jp/en/articles/ai-coding-cli-ssd-write-issues-investigation/)

### Inferences
- Language alone does not make a harness lean. Codex starts in 10 ms, but its Rust main binary is 317 MB, similar to Claude Code's. fx shows small size is a deliberate constraint.
- `--version` time overstates how responsive a tool is: Qwen answers in 48 ms but takes 1.7 s to paint.
- pi is the leanest mainstream option on RAM, but its small package hides a Node dependency and 16k files.

### Gaps
- **Unknown:** measured RAM for Crush, Goose, Aider and zerostack. A combined attempt to build/install Crush, zerostack and Aider was blocked by the session's permission system and was not retried; GitHub release downloads were also refused by the network policy.
- No trustworthy method-documented 2026 RAM test found for Cursor, Windsurf, Zed or Antigravity as editors. Install sizes for these were not found either.
- Claude Code interactive idle could not be measured offline.
- Roo Code and the Cline editor extension: no footprint numbers found.

## 2. Documented leaks, OOMs and disk bloat

### Takeaway
Every heavily used harness checked has multi-GB reports. The pattern is consistent: unbounded retention (transcripts, tool output, logs, forked-subagent copies) and unreaped child processes. Disk failures are as severe as RAM failures, reaching 96 GB in Cursor and 755 GB in Codex.

### Cited Findings

| Tool | Problem and numbers | Date / version | Status | Source |
|---|---|---|---|---|
| Codex | ~755 GiB of session JSONL; ~731.5 GiB from 2,393 subagent files forked from one parent. A later commenter found 99.72% of one child's bytes were inherited history | Jul 2026, 0.144.6; repeated on 0.149.1 | Open as of 5 Dec; no maintainer reply | [#34061](https://github.com/openai/codex/issues/34061) |
| Codex | TRACE logging to SQLite wrote ~37 TB in ~21 days (the "640 TB/year" is extrapolated) | Jun 2026 | Closed; fixes from 0.142.0 on, some residual writes reported in Oct | [#28224](https://github.com/openai/codex/issues/28224) |
| Codex app | 1,537 leftover Node processes, ~37 GB RSS + 39.4 GB swap on a 64 GB machine | Feb 2026, 0.98.0 | Maintainer said original bug fixed (Aug); issue reopened | [#12491](https://github.com/openai/codex/issues/12491) |
| Claude Code | Idle growth of 400-500 MB/min to 6-7.5 GB; ~99% anonymous memory. One user's A/B test pointed to stalled telemetry connections | Jun 2026, 2.1.170 | Open; no maintainer explanation | [#67433](https://github.com/anthropics/claude-code/issues/67433) |
| Claude Code | 2.6 GB in 3.4 min, 2.3 GB of it ArrayBuffers ("45 GB/hour" is extrapolated) | Mar 2026, 2.1.72 | Closed as not planned by bot | [#33441](https://github.com/anthropics/claude-code/issues/33441) |
| Copilot CLI | Resuming a ~532 MB session peaked at ~8.5 GB, versus ~2.8 GB in the previous version; ~70 min at full CPU | Jul 2026, 1.0.74 | Fixes shipped, retest requested in Oct | [#4251](https://github.com/github/copilot-cli/issues/4251) |
| OpenCode | Loaded entire history (e.g. 7,704 messages) every step: peak 4.8 GB, cut to 1.2 GB by the proposed change | Mar 2026 | Changes incorporated | [PR 18137](https://github.com/anomalyco/opencode/pull/18137) |
| OpenCode | Server at 1.5 GB idle after ~2h22m, up from ~500 MB before updating | Dec 2026, 2.6.4 | Closed by bot for lack of detail | [#73092](https://github.com/anomalyco/opencode/issues/73092) |
| OpenCode | Prepared-statement cache retains whole request results: 8 MB of transcript grew heap ~54 MB | Dec 2026, 2.4.3 | Open, fix PR linked | [#71407](https://github.com/anomalyco/opencode/issues/71407) |
| Gemini CLI | Heap OOM at ~8.3 GB after ~9.3 h | Oct 2026, 0.64.0 | Open when checked | [secondary write-up of #29830](https://braindetox.kr/posts/gemini_cli_javascript_heap_out_of_memory.html) |
| Cursor | Chat database reached 96.3 GB, about 50 rows per visible message. Staff: full transcript copies made when an agent self-forks | Sep 2026 | Partial cleanup shipped Dec | [Cursor forum](https://forum.cursor.com/t/agent-chat-db-state-vscdb-grows-without-bound-50-bubble-rows-per-visible-message-96-gb-and-climbing/170508) |
| Antigravity IDE | V8 heap OOM after ~29-48 h; main process at 2.7 GB after 12.7 h | Oct 2026, 2.5.5 | Staff asked for repro | [Google forum](https://discuss.ai.google.dev/t/antigravity-ide-macos-quits-without-warning-main-browser-process-hits-v8-heap-oom-after-1-2-days-uptime/189171) |
| Antigravity | 11-12 GB total, also on the welcome screen | Mar 2026 | No staff reply seen | [Google forum](https://discuss.ai.google.dev/t/antigravity-memory-grows-to-11-12-gb-on-macos-repeated-lsp-unleash-mcp-errors-appear-to-drive-memory-growth/129730) |
| Zed + Claude Code | Three agent processes at 211-244 MiB each; another user saw ~30 lingering | Jan-Feb 2026 | Closed as stale | [#47362](https://github.com/zed-industries/zed/issues/47362) |

### Inferences
- **Codex and Cursor independently hit the same design bug**: forking a subagent copies the parent's full history to disk. A new harness should store history once and have children reference it.
- These are worst cases from people who filed reports. They show failure modes, not typical use or frequency.

### Gaps
- No memory or disk figures found for Windsurf (now Devin Desktop), Amp, Goose, Crush, Aider or pi. Absence of a finding is not evidence of absence; these were searched lightly or not individually.
- More extreme Claude Code reports (93 GB, 304 GB) exist on a mirror site I could not open, so they are left out.

## 3. What causes the footprint

### Takeaway
Six causes recur: a bundled JS runtime, whole transcripts held in memory, retained UI render state, unbounded tool/MCP/LSP buffers, duplicated child processes, and synchronous log or history copying. In real use, **child processes can outweigh the harness tenfold**, so a lean core alone is not enough.

### Cited Findings
- **Child processes dominate.** One Codex session: 238 MiB harness, 2,592 MiB MCP-classified children, 616 MiB other tools. Another peaked at 5.24 GiB of test-run tools with a 274 MiB harness **[M-3p, MCP label is a name heuristic]** — [Oyren](https://oyren.ai/blog/ai-coding-agent-memory-usage)
- **MCP per session.** Fresh Claude Code and Antigravity sessions each carried ~84-86 MiB of MCP children — [Oyren](https://oyren.ai/blog/ai-coding-agent-memory-usage)
- **Electron is only part of it.** After OpenCode dropped Electron the window shrank, but the Bun server stayed at 755-900 MB; it idled near 140 MB with an empty data folder, suggesting stored history drives it — [Botmonster](https://botmonster.com/coding/opencode-dumped-electron-for-rust-but-a-memory-hog-stayed/)
- **Native rendering can leak too.** The new Windows GPU renderer reached 17 GB private memory in an hour on 2.6.6 — [Botmonster](https://botmonster.com/coding/opencode-dumped-electron-for-rust-but-a-memory-hog-stayed/)
- **Token-based compaction misses heap.** Gemini CLI's auto-compression counts tokens, so binary/base64 data can use little context but much heap; by default it raises the heap target to 50% of RAM — [braindetox](https://braindetox.kr/posts/gemini_cli_javascript_heap_out_of_memory.html)
- **Lazy rendering helps.** Zed 1.27 (preview, 4 Nov 2026) loads tool-call diffs and parses Markdown only when scrolled into view — [AlphaSignal](https://alphasignal.ai/news/zed-1-27-slashes-memory-and-cpu-costs-for-long-ai-agent-sessions)

**Anthropic's own changelog is the best public catalogue of causes [Vendor]** — all from the [Claude Code changelog](https://code.claude.com/docs/en/changelog):

| Cause | Entry (version) |
|---|---|
| TUI state | Dozens of historical copies of the message list retained in the virtual scroller (2.1.101); each rendered row kept a full copy of transcript-wide lookups (2.1.246); old message arrays held by React Compiler cache, and render scopes at ~35 MB per 1,000 turns (2.1.69) |
| Runtime | Yoga WASM layout memory never shrank (2.1.49); whole code bundle kept resident (2.1.243) |
| MCP | 10 GB+ RSS when a stdio server wrote non-protocol output (2.1.132); ~50 MB/hr of unreleased buffers on reconnect (2.1.97); up to 64 MB of stderr per server (2.1.208); full output kept after truncation (2.1.217) |
| LSP | Diagnostics never cleaned up (2.1.50); documents open indefinitely, now capped at 50 (2.1.208) |
| Caches | Up to 1,000 full files pinned for edits, now capped at 16 MB (2.1.208) |
| Subagents | Finished subagents' transcripts now freed sooner (2.1.323) |
| Disk | Transcripts grew by gigabytes because each compaction saved another list of all tool calls (2.1.352) |
| Updater | Overlapping downloads accumulated tens of GB (2.1.77); streaming to disk saved ~400 MB peak (2.1.205) |

- **Counterpoint on TUI cost.** pi's author stores every rendered line for differential redraw and estimates "a few hundred kilobytes for very large sessions" **[Vendor, Nov 2025]** — [Mario Zechner](https://mariozechner.at/posts/2025-11-30-pi-coding-agent/)

### Inferences (design implications for a lean harness)
1. Keep the transcript on disk, append-only; hold only the active context window in RAM, and page the rest.
2. Fork subagents by reference, never by copy.
3. Put a hard byte cap (not a token cap) on every tool, MCP, LSP and log buffer; spill to disk with a total quota and automatic expiry.
4. Share one MCP/LSP pool across sessions, start servers lazily, stop them when idle, and tie them to the parent's lifetime. No harness was confirmed to do all of this.
5. Print to terminal scrollback or render lazily, rather than keeping a component tree per message.
6. Treat size and start time as CI gates, as fx does.
7. Report whole process-tree memory, since users experience that rather than the core's RSS.

### Gaps
- No controlled study separates the share due to runtime, UI, transcript and children. The ranking above is judgement.
- I found no measured numbers for language-server (e.g. tsserver) memory inside these harnesses.

## 4. Which are leanest, and what they gave up

### Takeaway
fx and zerostack are the leanest by a wide margin but are young; only fx has independent numbers. pi is the leanest widely discussed harness, and gets there by leaving features out rather than by using a small runtime. Codex is the leanest at start-up among full-featured vendor tools, but not on disk.

### Cited Findings
- **fx** (8 MB, 5.6-22 MiB): keeps file, shell, web and subagent tools. Gives up a full-screen UI, does not read other tools' skill folders, and is marked experimental — [GitHub](https://github.com/vercel-labs/fx), [Upstash](https://upstash.com/blog/claude-code-vs-opencode-vs-pi-vs-fx)
- **zerostack** (26 MB, ~16 MB RAM, vendor claim): the default build includes MCP and subagents, but memory, hooks, multimodal, PDF and ACP need special builds; Windows is untested — [docs.rs](https://docs.rs/crate/zerostack/latest)
- **pi**: four tools (read, write, edit, bash) and under 1,000 tokens of prompt plus tool definitions as of Nov 2025. No built-in MCP, subagents or background bash; users are pointed to tmux and extensions — [Mario Zechner](https://mariozechner.at/posts/2025-11-30-pi-coding-agent/), [Armin Ronacher](https://lucumr.pocoo.org/2026/1/31/pi/). The first request had grown to 2,382 tokens by 1.10.0 — [Upstash](https://upstash.com/blog/claude-code-vs-opencode-vs-pi-vs-fx)
- **pi grows once features return**: the oh-my-pi derivative idled at 666 MB and 343 MB on disk, against 92 MB and 120 MB for pi [M-local; different startup screens] — [npm](https://www.npmjs.com/package/@oh-my-pi/pi-coding-agent)
- **Freehand**: fewest tokens (24k) at 109 MiB, but 143 MB installed and 772 ms startup; MCP goes through bash and its authors say it suits frontier models best — [Upstash](https://upstash.com/blog/claude-code-vs-opencode-vs-pi-vs-fx)

### Inferences
- **The apparent gap:** no tool found combines all of (a) under ~50 MB installed and resident, (b) rich native tools including LSP-grade code intelligence, (c) low token use, and (d) bounded memory and disk across the whole process tree. fx comes closest on (a) but used 51k review tokens against pi's 34k and Freehand's 24k.
- Low RAM and low tokens are separate problems: the leanest binary was not the leanest on tokens.
- fx shows that subagents, web and MCP do not by themselves require hundreds of MB.

### Gaps
- The "gap" is an inference from the tools covered here, not a proven absence. jcode (Rust), dirge (Rust) and HCode (Crystal, claims ~3 MB per idle agent) were seen in search results but not examined.
- No long-session or leak data exists for fx, zerostack or Freehand, so their lean figures are unproven over hours of use.
