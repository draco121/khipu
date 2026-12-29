# Token efficiency of AI coding harnesses (input and output)

Researched 2026-12-29. Terms used throughout:
- **Raw tokens** = input (fresh + cache write + cache read) + output, unweighted.
- **Cached tokens** = cache reads, priced at roughly 1/50 to 1/3.5 of fresh input depending on vendor.
- **Billed cost** = tokens by type x list price. Most papers compute this from list prices; few reconcile to an invoice.
- [P] = paper read directly (many are arXiv preprints). [V] = vendor or author has a commercial or maintainer stake. [S] = secondary source, primary not opened.

## 1. What are the fixed overheads of each harness (system prompt + tool schemas + MCP)?

### Takeaway
First-call overhead spans about 17x: from ~1-2k tokens (Pi) to ~31k (Claude Code, Kiro). Tool schemas, not the system prompt, are the larger part in the heavy harnesses. The prefix dominates extra cost on short tasks and fades on long ones.

### Cited Findings
**Best cross-harness snapshot** (one-word prompt, clean profile, median of 3, run 2026-10-08; each agent used its own default model, so tokenizers differ and gaps of 5-10% are ties) — [TestDino](https://testdino.com/blog/harness-overhead-benchmark):

| Agent (version) | First-call input tokens (raw) |
|---|---|
| Kiro CLI 2.28.0 | 31,798 (agent's own estimate; 31,722 of it tool schemas) |
| Claude Code 2.1.293 | 31,480 |
| Copilot CLI 1.0.93 | 17,059 |
| Codex CLI 0.161.0 | 14,768 |
| Qwen Code 0.25.0 | 13,677 |
| OpenCode 1.18.35 | 13,437 |
| Cursor CLI 2026.10.01 | 13,174 |
| Gemini CLI 0.59.0 | 9,290 (plus a separate 828-token routing call) |
| Cline CLI 2.11.0 | 5,382 |
| Aider 0.86.2 | ~2,500 rounded (605 on a model without its edit-format profile) |
| Pi 0.73.1 | 1,894 |

**Other measurements (they disagree, because the version, model and tool set differ):**
- Claude Code 16.6k, OpenCode 7.0k, mini-SWE-agent 0.8k (preamble only) — [What Does a Harness Buy?, ICLR 2027](https://arxiv.org/pdf/2610.04433) [P]
- Claude Code 2.1.309: 4.1k system + 8.7k schemas (18 tools). Codex 0.147.0: 6.1k + 5.3k (21 tools). Counted with a GPT-6-Luna tokenizer — [Agency](https://arxiv.org/pdf/2611.12122) [P]
- Claude Code 2.1.207 ~32.8k (of which ~24k is 27 tool schemas) vs OpenCode 1.17.18 ~6.9k (~4.8k is 10 schemas), on Sonnet 4.5. The ratio falls from 4.7x to ~3.3x on Fable 5, because Claude Code's prompt varies by model — [Systima, 2026-07-12](https://systima.ai/blog/claude-code-vs-opencode-token-overhead) (small n)
- Claude Code first request with Fable 5: 32-33.5k. In SWE-bench Lite runs it never called 18 of its 23 tools; those take 24.4k of the 33.5k tokens and 31% of run cost. With 16 tools deferred (Terminal-Bench 2.0 runs), the first request fell to 18.4-23.0k — [HarnessTax, Berkeley](https://arxiv.org/pdf/2612.05657) [P]
- Same version, different profile: Claude Code 16.1k clean vs 35-37k on a developer's everyday profile. Vendor CLIs: Codex 15.6k, Muse Code 28.4k, Antigravity 12.0k — [puq code](https://arxiv.org/pdf/2612.11850) [P][V]

**MCP and instruction files (raw tokens, re-sent every call):**
- ~1,000-1,400 tokens per small MCP server. A 72 KB instruction file adds ~20k. One real setup (11 servers plus that file) reached 90,817 tokens on the first OpenCode request — [Systima](https://systima.ai/blog/claude-code-vs-opencode-token-overhead)
- 5 servers / 58 tools ~55k; Jira alone ~17k; 134k seen internally — [Anthropic](https://www.anthropic.com/engineering/advanced-tool-use) [V] (late 2025, stale)
- 32 servers / 162 tools = 46,168 tokens inline, ~60% of all session input and ~40% of weighted cost — [MiniMax Code](https://arxiv.org/pdf/2612.13801) [P][V]

**How much the prefix matters:**
- On SWE-bench Lite the prefix is 88-94% of Claude Code's extra cost over Pi (Fable 5, Opus 4.8). On Terminal-Bench 4.0 accumulated context is 51% and new output 25% of the extra — [HarnessTax](https://arxiv.org/pdf/2612.05657) [P]
- A 39% first-request gap on turn 1 shrank to 2% by turn 3 and was gone by turn 12 — [puq code](https://arxiv.org/pdf/2612.11850) [P][V]
- Trimming 492 tokens of Codex tool descriptions changed cost by +2% (not significant) — [HarnessTax](https://arxiv.org/pdf/2612.05657) [P]

### Inferences
- A lean prefix is worth having but is not enough. It wins short tasks; long sessions are decided by call count and carried context.
- Quote overhead with version, model and profile. Claude Code alone has published values from ~12.8k to ~37k.

### Gaps
- No like-for-like measurement found for Goose, Crush or Amp (TestDino dropped Amp because it needs paid credits).
- No single test runs all harnesses on one model and one tokenizer for the first call.

## 2. Where do session tokens go?

### Takeaway
Re-sent history dominates. Cache reads are ~94-98% of raw tokens and about 40-73% of billed cost in long sessions. Output is under 1% of tokens but 10-50% of cost. File reads are the largest source of tool-output tokens, and most tool output is never used again.

### Cited Findings
**Raw tokens vs billed cost:**
- OpenHands on SWE-bench Verified (Sonnet 4.5): cache reads 95% of tokens / 52% of cost; output 0.8% / 22%; fresh input + cache writes 4% / 26% — [How Do AI Agents Spend Your Money?](https://arxiv.org/pdf/2604.22750) [P]
- Real users: 12,002 sessions, 13 harnesses, 209B input tokens. Cached input is 97.4% of tokens and 72.9% of cost; uncached 17.4% and output 9.7% of cost (at Fable 5 prices) — [FreeInference trace](https://arxiv.org/pdf/2612.11778) [P]
- Cache-read share of cost grows with context length, from 13-30% to 53-73% — [Agency](https://arxiv.org/pdf/2611.12122) [P]
- 4-turn sessions: output incl. thinking is the largest share (45-51%). 12-turn sessions: cache reads are (41-52%) — [puq code](https://arxiv.org/pdf/2612.11850) [P][V]
- Vanilla Claude Code (Haiku 4.5) on SWE-bench Pro: 3.7M tokens per issue, 98% cache reads — [FlowPlan](https://arxiv.org/pdf/2611.13241) [P]

**By activity:**
- Reads 76.1%, execute 12.1%, edit 11.8% of tokens (mini-SWE-agent, Sonnet 4.5) — [SWE-Pruner](https://arxiv.org/pdf/2601.16746) [P]
- Observations are ~84% of an average SWE-agent turn (preliminary, SWE-bench Lite-50) — [Complexity Trap](https://arxiv.org/pdf/2508.21433) [P] (2025)
- In real sessions Read is 16.3% of calls but 33.9% of tool-result tokens — [FreeInference trace](https://arxiv.org/pdf/2612.11778) [P]
- Agents later use only 27% of tool-output tokens (29% for file reads); 36% of tool outputs are never used at all. Search takes ~43% of turns and 28% of cost — [Agency](https://arxiv.org/pdf/2611.12122) [P]
- Counterpoint: shell output was only 6.4% of tool-result tokens in one workload — [Marmelab, via Bruniaux](https://cc.bruniaux.com/token-savings/) [S]

**Waste patterns (1,200 trajectories, Claude Code + mini-SWE-agent):**
- Re-reading already-seen code affects up to 92.33% of tasks and 11.41% of cost. Regenerating near-identical scripts: up to 9.57% of cost. Re-running the same tests: up to 5.02%. All three together: up to 22.77% — [Purdue, ICLR 2027](https://arxiv.org/pdf/2609.30725) [P]

**Growth law:**
- Each call's prompt grows by ~0.99x the previous output (thinking included) plus 0.39-0.49 tokens per character of tool output — [puq code](https://arxiv.org/pdf/2612.11850) [P][V]
- Cumulative input grows roughly with the square of the number of calls — [HarnessTax](https://arxiv.org/pdf/2612.05657), [How Do AI Agents Spend](https://arxiv.org/pdf/2604.22750) [P]
- 84.5% of tool-calling requests issue only one tool call — [FreeInference trace](https://arxiv.org/pdf/2612.11778) [P]

### Inferences
- The two real levers are fewer model calls and less content carried per call. Shrinking a single payload helps only if it does not add a call.

### Gaps
- No study splits cost across reads, tool output, history, reasoning and edits in one consistent scheme. Reasoning is usually folded into output.

## 3. Are there controlled same-model comparisons of tokens per task across harnesses?

### Takeaway
Yes, several from H2 2026, and they agree: with the model fixed, the harness rarely changes success detectably but moves cost by ~1.03x to ~5x. There is no universal winner; the ranking depends on the model and task length.

### Cited Findings
| Study | Setup | Success | Tokens / cost |
|---|---|---|---|
| [HarnessTax](https://arxiv.org/pdf/2612.05657) [P] | 8 models x Claude Code, Codex, Pi; 4 benchmarks; 7,092 runs | 36 of 72 comparisons statistically similar | Billed cost differs up to 5.1x, median 1.33x. Fable 5 on TB 4.0: Claude Code $26.26, Codex $23.32, Pi $12.24 per run. Pi on the cost-success frontier on every benchmark |
| [What Does a Harness Buy?](https://arxiv.org/pdf/2610.04433) [P] | 7 models x Claude Code, mini-SWE-agent, OpenCode, with reruns | Swap flips 13% of tasks, same as a rerun | Cost ratio 1.03x to 4.0x by model. Opus 5.5: only 1.08x |
| [How Do AI Agents Spend](https://arxiv.org/pdf/2604.22750) [P] | 4 models, OpenHands vs mini-SWE-agent, 500 tasks | 90.1% vs 91.3% | Raw 1.60M vs 0.34M (-79%), mainly from half the calls; system prompt explains ~7% |
| [MiniMax Code](https://arxiv.org/pdf/2612.13801) [P][V] | MiniMax M4 x 8 harnesses, 230 tasks | Top six within 1.31 points | Raw 17.35M (pi) to 48.23M (Claude Code) per task. MiniMax 20.7M, Codex ~3% more. Vendor's own harness and model |
| [SWE-Bench Pro V2](https://arxiv.org/pdf/2610.24206) [P] | 3 open models x mini-swe-agent, Pi, OpenCode, 642 tasks | Scaffold explains 0.3% of variance (exception: Inkling is 5.8-7.5 points worse on Pi) | Kimi K3: 1.3M raw tokens per solved task on Pi vs 2.6M on mini-swe-agent. GLM-5.3: no difference |
| [Agency](https://arxiv.org/pdf/2611.12122) [P] | 5 models, 100 tasks | Bash-only harness similar | Claude Code and Codex up to ~2x the cost of a basic harness |
| [MCP vs CLI](https://arxiv.org/pdf/2608.08654) [P] | 7 harnesses, 5 models, one git task | Both no-MCP harnesses completed every run | No-MCP harnesses 5-28x cheaper; one local 27B model varied 139x. One task only |

- **Counter-examples to "leaner is always cheaper":** on DeepSeek-V4-Flash, mini-SWE-agent (0.8k prefix) used the most tokens because it took 141 steps vs Claude Code's 104 — [What Does a Harness Buy?](https://arxiv.org/pdf/2610.04433) [P]. On TB 4.0, Pi cost more than Claude Code with Sonnet 4.6 ($13.98 vs $7.36) and Kimi K3 ($14.70 vs $6.49) — [HarnessTax](https://arxiv.org/pdf/2612.05657) [P]
- **Statistical resolution:** 45 tasks cannot reliably detect a 13-point success gap; 445 tasks detect ~5 points — [What Does a Harness Buy?](https://arxiv.org/pdf/2610.04433) [P]. Resolving a +/-5% cost gap needs ~170 paired tasks — [Six Pitfalls](https://arxiv.org/pdf/2612.15434) [P]
- 35 consecutive releases of Qwen Code brought no significant score gain while token use rose ~70% to "nearly double" — described in [2610.37332](https://arxiv.org/pdf/2610.37332) and [2610.04433](https://arxiv.org/pdf/2610.04433) [S]

### Inferences
- "Beats the rest on performance" is realistic on cost per solved task, latency or footprint. A same-model success-rate lead is unlikely to be large or provable at small sample sizes.

### Gaps
- Cursor was measured only on a subset by HarnessTax. No controlled data found for Amp, Crush or Windsurf. Goose and Cline were arms in [Six Pitfalls](https://arxiv.org/pdf/2612.15434), but I did not extract their per-harness figures.

## 4. What is the measured effect of each technique?

### Takeaway
Stable caching, output caps, early elision of old tool output, symbol-annotated grep, deferred tools (at large catalogs) and lower effort have the best evidence. Regex output filters, added navigation tools, subagents and early compaction often cost more. End-to-end savings are typically 5-35% of billed cost, not 60-90%.

### Cited Findings
| Technique | Tokens | Billed cost | Success | Source |
|---|---|---|---|---|
| **Cache-stable prefix and fixing cache bugs** | Cache writes per 8-turn session 232k to 44k | Part of -51% (Opus 5.5) and -28% (Sonnet 5.5) over 12 turns, all harness fixes combined | All tests pass | [puq code](https://arxiv.org/pdf/2612.11850) [P][V], n=2-3 per cell |
| Cache breakpoint placement | n/a | Same matrix 3.4x cheaper | n/a | [Six Pitfalls](https://arxiv.org/pdf/2612.15434) [P] |
| **Hard cap on tool output (2,000 tokens)** | Fewer per call | -14% (Sol), -26% (Luna), both significant | No detectable change | [HarnessTax](https://arxiv.org/pdf/2612.05657) [P] |
| **Observation masking** vs no management | n/a | -52.7% (Qwen3-Coder 480B: $1.29 to $0.61) | 53.4% to 54.8% | [Complexity Trap](https://arxiv.org/pdf/2508.21433) [P], 2025 |
| Masking vs LLM summary | Summaries lengthened trajectories 13-15% | Masking about equal or cheaper; hybrid a further -7% / -11% | No significant difference | same; needs window tuning |
| **Elision first, then summary** | Lowest peak context | Lowest cost in 7 of 8 model-benchmark panels | Comparable | [Harness Design study](https://arxiv.org/pdf/2609.20804) [P] |
| Recoverable elision (recall tool) | n/a | n/a | No gain; median recall use is zero | same |
| **Earlier compaction** (Claude Code, 167k to 100.8k / 64.8k) | n/a | +47% to +70% | -13 to -24 points | [HarnessTax](https://arxiv.org/pdf/2612.05657) [P], 15 tasks |
| Compaction at 60% of max vs default | n/a | -28% main-request; -23% with compaction calls | Unchanged | [MiniMax](https://arxiv.org/pdf/2612.13801) [P][V]; conflicts with the row above, different harness and retrieval |
| Context garbage collection (learned, fires only if net saving is positive) | Cache reads -22% | -12% | Not reported per technique | [Agency](https://arxiv.org/pdf/2611.12122) [P] |
| Lossless output compaction incl. pointers to repeated lines (**closest test of delta re-reads**) | Cache reads -6% | -5% | Not reported per technique | same |
| All Agency techniques combined | n/a | -23% mean, up to -35% | Accuracy ratio 0.97 | same; 17-29% of tasks cost more |
| **Repo map** (Aider's map in OpenHands) | +24% to +52% | +7% to +45% | -3.0 to +3.3 points | [SWElsp](https://arxiv.org/pdf/2612.29124) [P] |
| **LSP tools added** (Serena in OpenHands) | +6% to +47% | +5% to +34% | -0.3 to +3.3 | same |
| CodeGraph / LSP tools | Little change | CodeGraph up to +28%; LSP up to +15.9%, no robust saving | Mostly unchanged | [Purdue](https://arxiv.org/pdf/2609.30725) [P] |
| **Symbol IDs attached to grep output** (SWElsp) | -5.7% to -21.5% | -10.1% to -21.3% | +0.3 to +1.7 points | [SWElsp](https://arxiv.org/pdf/2612.29124) [P]; not yet replicated |
| Same LSP tools without grep annotation | +17.5% / -5.5% | Higher / slightly lower per solved task | -5.0 / -4.7 points | same |
| Goal-directed pruning (0.6B model) | -23% to -38% | Replication: -0.9% to -17.4% | Authors +1.2 to +1.4; replication -3.3 to +3.3 | [SWE-Pruner](https://arxiv.org/pdf/2601.16746), [SWElsp](https://arxiv.org/pdf/2612.29124) [P] |
| **Deferred tool loading**, 162 tools | Input -46% | -44% | +4.5 points, non-inferior | [MiniMax](https://arxiv.org/pdf/2612.13801) [P][V]; requests 13.3 to 16.8 |
| Deferred loading, 58 tools | Context ~77k to ~8.7k (startup only) | Not given | Opus 4.5 MCP eval 79.5% to 88.1% | [Anthropic](https://www.anthropic.com/engineering/advanced-tool-use) [V], 2025 |
| **Code mode** (one program calls many tools) | -23%, requests -28% | Not given | +2.0 points (ns) | [MiniMax](https://arxiv.org/pdf/2612.13801) [P][V] |
| Code mode, billed, 6 models | Cold-priced -10% to -21% on 3 models that were flat when billed | Suite 1: none cheaper after correction, Haiku 4.5 +54%. Suite 2: DeepSeek -22%, gpt-6-luna -17% (replicated) | Haiku solved 46 vs 60 of 62 | [Six Pitfalls](https://arxiv.org/pdf/2612.15434) [P] |
| Four direct tools instead of Codex's code mode | n/a | Cheaper in 10 of 12 comparisons | No detectable change | [HarnessTax](https://arxiv.org/pdf/2612.05657) [P] |
| Single code-execution tool | n/a | Cheaper in 3 of 4 cells; +14.4% (ns) on SWE-bench with Claude Code | Within 3 points | [2607.10569](https://arxiv.org/abs/2607.10569) [S] |
| **RTK (shell output filter)** | See below | Mostly +7% to +36% | Mostly unchanged | see below |
| **Subagents on** (Codex) | n/a | 3.0x (TB 2.0), 14.2x (TB-Science) | No detectable gain | [HarnessTax](https://arxiv.org/pdf/2612.05657) [P] |
| Subagents (Claude Code, one task) | 513k vs 121k input (4.2x) | n/a | Both completed | [Systima](https://systima.ai/blog/claude-code-vs-opencode-token-overhead), n=1 |
| **Effort high to medium** | n/a | -17% to -40% | All tests still passed (small suite) | [puq code](https://arxiv.org/pdf/2612.11850) [P][V] |
| Prompt-only call batching | Steps -19% | +2% | Not reported | [Agency](https://arxiv.org/pdf/2611.12122) [P] |
| Graph-based plan and verify (FlowPlan) | 0.32-0.94x baseline | Not extracted | No significant change | [FlowPlan](https://arxiv.org/pdf/2611.13241) [P] |

**Output filtering (RTK), the claim of "up to 90%" against measured billed cost:**
- JetBrains: +7.6% at low effort (p=0.004), +0.1% at high effort (p=0.99), quality unchanged; Sonnet 5, 86 tasks, 425 trials — [JetBrains](https://blog.jetbrains.com/ai/2026/07/rtk-claude-code-token-savings/) via [Bruniaux](https://cc.bruniaux.com/token-savings/) [S] (the primary returned 403)
- TokenTrial: +36% per solved task (CI +17 to +53). All 80 runs solved; agents bypassed the filter 88 times and took more turns; Haiku 5.5, 10 small tasks — [issue #5087](https://github.com/rtk-ai/rtk/issues/5087)
- Others: Dasein +13%, Stet.sh +13% then -9%, THOL +7.1%, replay study -0.5%. RTK's own re-run: -4.8% (p=0.305) — [Bruniaux](https://cc.bruniaux.com/token-savings/) [S] (that author discloses a past RTK contribution; Dasein and THOL are run by competing tool makers)
- A similar filter changed only 3 of 3,451 outputs, because agents mostly write compound commands — [HarnessTax](https://arxiv.org/pdf/2612.05657) [P]
- Headroom, same category: from -4% to +52.8% — [Bruniaux](https://cc.bruniaux.com/token-savings/) [S]

**Edit formats (output tokens):**
- 29 Python tasks, Opus 4.6, average output tokens: hashline search/replace 311, hashline JSON 394, unified diff 432, search/replace 543, AST edit 621, whole file 11,530. Total failures over four models: AST 4, whole file 7, hashline JSON 14, search/replace 19, hashline S/R 23, unified diff 40 — [GeometricAGI, Apr 2026](https://geometricagi.github.io/2026/04/02/ast-edits.html)
- Hashline beat patch for 14 of 16 models; Grok Code Fast 1 went from 6.7% (patch) to 68.3%, but plain replace already scored 66.7%. Output tokens fell up to 61% on Grok 4 Fast — [omp author](https://stencil.so/blog/the-harness-problem) [V]; synthetic React mutations, no significance tests
- On strong models hashline lost accuracy: Opus -6.9 points and GPT-5.4 -10.3 points vs plain search/replace — [GeometricAGI](https://geometricagi.github.io/2026/04/02/ast-edits.html) (each task is 3.4 points)

**Delta or unchanged re-reads:**
- Claude Code shipped an "unchanged since last read" stub in 2.1.86 (2026-03-27) and removed it in 2.1.317 (2026-11-03) with no stated reason. Reported failures: stale stubs after external edits, and stubs pointing at content lost to rewind or compaction. Without it, one second read of a 26 KB file added ~13,000 tokens — [G. Anhaia](https://dev.to/gabrielanhaia/claude-code-told-the-model-file-unchanged-to-save-tokens-21317-removed-the-stub-ikm)
- Third-party claims of 80-99% ([DiffRead](https://github.com/liwidale/diffread)) are self-reported per-read figures, not session cost [V]

### Inferences
- Pattern: techniques that enrich a step the agent already takes (annotated grep, capped output, digest of test logs) work. Techniques that add tools the agent must choose to use tend to be stacked on top and cost more.
- Edits are a small share of session tokens, so edit format matters more for avoiding failed retries than for its own output size.

### Gaps
- No controlled, whole-session test of delta re-reads alone was found. Agency's -5% bundles them with whitespace filters and deduplication.
- No billed-cost test of hashline or AST edits in a full agent loop was found.

## 5. Which techniques are not adopted by most mainstream harnesses?

### Takeaway
Caching and threshold compaction are standard, and deferred tool loading is spreading. What I did not find shipped by default anywhere is a harness that decides, per action, whether a context change pays for itself in billed cost. Symbol-annotated search and safe delta re-reads are also missing.

### Cited Findings
Adoption evidence is mainly a source-code audit of eleven harnesses pinned in **July 2026**, so some items may have changed since — [Source study](https://arxiv.org/pdf/2609.00006) [P]:
- **Common:** ripgrep/glob retrieval; LLM summarisation (9 of 11); prompt-cache structuring.
- **Spreading:** deferred tool loading (Claude Code, Codex with BM25, Hermes above 10% of the window; OpenCode for skills and via experimental code mode).
- **Rare:** a ranked repo map, only in Aider. LSP is used for post-edit diagnostics (OpenCode, Hermes), not listed as a retrieval route in any of the eleven. No system uses embeddings for code retrieval.
- **Opt-in only:** OpenCode's pruning of old tool output (keeps the newest 40k tokens, fires only if over 20k is reclaimable).
- **Tried and removed:** Claude Code's unchanged-read stub (Section 4).

Evidence that context changes are not cost-aware today:
- 56% of real sessions contain at least one context mutation that breaks the cache. Mutations are 4% of steps but 62% of newly prefilled tokens (simulated with infinite cache retention). Causes include system-prompt changes (26.9 points of the 62.5) and tool-definition changes (13.9) — [FreeInference trace](https://arxiv.org/pdf/2612.11778) [P]
- The Agency authors call end-to-end cost optimisation "a critical opportunity missing in existing off-the-shelf harnesses" — [Agency](https://arxiv.org/pdf/2611.12122) [P]

### Inferences
Candidate shared gap, stated carefully (my synthesis, not a sourced claim): **mainstream harnesses treat context as an append-only log with a late, lossy summary, and do not run a cost-aware ledger of what is in context, whether it is still valid, and whether removing or re-sending it saves money after cache effects.** This one gap covers:
1. Unused tool output carried to the end (only 27% is used later).
2. Re-reads of code already seen, with no safe delta (needs a content hash plus an "is it still in context" check that survives compaction and rewind).
3. Cache-breaking prefix changes nobody accounts for.
4. No reporting or control in terms of cost per solved task.

Confidence: high that the waste exists, medium that no harness addresses it. Vendor internals (Cursor, Amp, closed parts of Claude Code) are not visible, and MiniMax Code, puq code and Agency each implement parts.

### Gaps
- No December 2026 adoption matrix was found. Cursor, Amp, Windsurf, Goose and Cline are outside the source audit.

## 6. Where do token savings backfire?

### Takeaway
Savings backfire through three routes: extra calls, broken caches and lost information. Tokens saved is a poor predictor of money saved.

### Cited Findings
- Tool-output token reduction and billed-cost reduction correlate at only r = 0.15 — cited in [puq code](https://arxiv.org/pdf/2612.11850) [S]
- **Extra calls:** reshaping grep cut its output 28% but raised calls and cost by 17%. Single-turn gains of 40-61% fell to noise in multi-turn sessions — [puq code](https://arxiv.org/pdf/2612.11850) [P][V]
- **Cache invalidation:** one changed byte near the front turns reads into writes at 25x the price on Opus 5.5 (cache read is 1/20 of input there; Sonnet 5.5 launched at 1/10). Changing effort as a top-level value rewrote 50-109k tokens each time — [puq code](https://arxiv.org/pdf/2612.11850) [P][V]
- **Cache asymmetry between harnesses:** on one small task Claude Code wrote 53,839 cache tokens vs OpenCode's 1,003 — [Systima](https://systima.ai/blog/claude-code-vs-opencode-token-overhead) (few runs)
- **Wrong sign:** ignoring cache pricing reversed the direction of the code-mode effect for 3 of 6 models — [Six Pitfalls](https://arxiv.org/pdf/2612.15434) [P]
- **Accuracy loss:** token-level compression dropped success from 62% to 54% and retrieval-chunking to 50% (50 tasks) — [SWE-Pruner](https://arxiv.org/pdf/2601.16746) [P]. At equal token budgets, whole verbatim files beat the best compressor by 6.3 points, because pruned code breaks patches — [Skip the Compressor](https://arxiv.org/pdf/2610.21073) [P]
- **Loss of direction:** after summarisation an agent can abandon a settled plan. With compaction off it continued in 15 of 15 runs — [Woolford & Suzuki](https://arxiv.org/pdf/2611.38421) [P]; one natural case
- **Displacing cheap work:** CodeGraph removed Haiku subagent calls and moved the same volume to a model priced 3x higher — [Purdue](https://arxiv.org/pdf/2609.30725) [P]
- **Wording:** asking for several approaches raised reasoning tokens 2.4-7.4x with no success gain. A "stop early" prompt caused 3 of 5 hidden-test failures on an ambiguous spec — [PointFive](https://arxiv.org/pdf/2608.01347) [P]
- **Bash-only is model-dependent:** on SWE-bench Verified it cut Nemotron 550B cost from $2.33 to $1.11 at higher success, but dropped Mistral Medium from 68.6% to 45.4% — [Harness Design study](https://arxiv.org/pdf/2609.20804) [P]

### Inferences
Design rules these results support:
1. Optimise billed cost per solved task on multi-turn sessions, never tokens per call.
2. Freeze the prefix (tools, prompt, effort) for the session; append changes.
3. Shape tool output once, before it enters context. Later removals should be batched and fire only if the expected saving exceeds the cache rewrite.
4. Keep code verbatim; elide logs and stale observations instead.
5. Keep a small core tool set and defer the rest above a threshold (MiniMax used 27.5k tokens or 64 tools).
6. Keep subagents off by default.
7. Benchmark with reruns, ~170+ paired tasks, and at least two models.

### Gaps
- Most studies price from list prices. Only [Six Pitfalls](https://arxiv.org/pdf/2612.15434) reported reconciling to a provider balance (0.023% on one pilot).
- Many figures come from preprints, and puq code, MiniMax and omp evaluated their own products.
