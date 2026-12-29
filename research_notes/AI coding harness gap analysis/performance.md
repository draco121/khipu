# Harness performance: how much the harness matters, and what a new one must prove

Research date 2026-12-29. Conventions: "pp" = percentage points. **[SR]** = self-reported by a party with a stake. **[STALE]** = model or benchmark generation superseded. **[DERIVED]** = my arithmetic on the cited source's published data. **[SNIPPET]** = seen only in a search result or secondary page, primary not opened. Dates on Terminal-Bench leaderboard rows are the board's "Release Date" field.

Best sources, in order: (1) HF Harness Leaderboard, 29 harnesses, same models, metered proxy, 3 attempts; (2) HarnessTax, Berkeley/Arena, 3 Dec 2026; (3) "What Does a Harness Buy? Tokens, Mostly", accepted ICLR 2027, v3 21 Dec 2026; (4) Zoom/UMass component ablations, 17 Sep 2026.

## Q1. How do different harnesses score with the same model?

### Takeaway
On current independent same-model tests, mainstream harnesses cluster within a few points and the top group is a statistical tie; minimal harnesses (pi, mini-swe-agent) sit in or next to it. Older vendor-submitted boards show 5-18 pp spreads, but those mix versions, budgets and tuning. Token and dollar cost differ much more than success.

### Cited Findings

**A. HF Harness Leaderboard v0.1.25 (data pulled 2026-12-29; independent of most listed vendors, but Hugging Face makes Oppi)**
- Method: same open-weight model, same reasoning effort, 3 attempts per task, on Terminal-Bench 2.1 (87 of 89 tasks) and DeepSWE v1.1 (108 of 113). Tokens, calls and model time are measured outside the harness by one metering proxy; answer look-ups count as fails even if the grader passes them; no closed models. — [Harness Leaderboard](https://harness-hub-harness-leaderboard.hf.space/), [Space README](https://huggingface.co/spaces/joelniklaus/harness-leaderboard)
- Pooled over 5 models (GLM-5.3-Flash, DeepSeek-V4.1-Flash, Flint, Inkling 2 Mini, Qwen4-35B-A3B), both benchmarks, about 4,095 scored trials per harness. Task CI is about +/-2.5 pp. "Rank" is the board's pass-rate tie group. "Non-model time" = 1 - model seconds / agent seconds **[DERIVED]**. — [Harness Leaderboard data](https://harness-hub-harness-leaderboard.hf.space/)

| Harness (version) | Pass % | Solved 3/3 % | $/trial | M tokens/trial | Calls | Agent s | Non-model time | Rank |
|---|---|---|---|---|---|---|---|---|
| Oppi (pi 1.2.0 + plugin) | 53.6 | 35.2 | 0.104 | 9.8 | 89 | 1549 | 25% | 1 |
| OpenCode 2.2.6 | 52.5 | 35.8 | 0.106 | 10.9 | 90 | 1857 | 24% | 1 |
| mini-swe-agent 2.4.6 | 52.5 | 33.8 | 0.122 | 10.5 | 91 | 1956 | 20% | 1 |
| Bionic | 52.4 | 33.2 | 0.096 | 10.7 | 94 | 1334 | 26% | 1 |
| Copilot CLI 1.0.109 | 52.3 | 34.5 | 0.133 | 10.5 | 96 | 1802 | 15% | 1 |
| DeepSeek Harness | 51.6 | 34.5 | 0.124 | 12.5 | 102 | 1871 | 17% | 1 |
| Claude Code 2.1.300 | 51.6 | 34.1 | 0.126 | 10.8 | 82 | 2217 | 14% | 7 |
| goose 1.63.0 | 51.6 | 33.0 | 0.080 | 8.2 | 91 | 1331 | 34% | 7 |
| Kimi Code 2.2.0 | 51.6 | 33.8 | 0.134 | 10.9 | 83 | 2190 | 16% | 7 |
| Grok Build 1.0.77 | 51.4 | 33.8 | 0.122 | 11.2 | 97 | 2219 | 10% | 7 |
| Cline 3.0.74 | 50.7 | 32.2 | 0.103 | 9.4 | 85 | 1761 | 15% | 7 |
| pi 1.2.0 | 50.4 | 32.6 | 0.109 | 8.6 | 81 | 2146 | 26% | 7 |
| OpenHands SDK 1.62.0 | 49.2 | 29.7 | 0.081 | 8.3 | 95 | 1455 | 30% | 15 |
| Codex 0.162.1 | 48.6 | 30.2 | 0.114 | 10.6 | 95 | 1701 | 21% | 15 |
| oh-my-pi 18.18.3 | 48.3 | 29.3 | 0.116 | 13.3 | 105 | 1582 | 13% | 15 |
| Crush 1.0.0 | 47.3 | 28.6 | 0.088 | 9.4 | 89 | 1317 | 28% | 15 |
| Antigravity CLI 1.5.6 | 45.7 | 29.2 | 0.195 | 17.6 | 161 | 2306 | 7% | 21 |
| Qwen Code 0.25.2 | 45.0 | 27.7 | 0.085 | 8.0 | 61 | 1787 | 11% | 25 |
| Mistral Vibe 3.1.2 | 41.4 | 26.5 | 0.080 | 8.6 | 91 | 2381 | 59% | 27 |

- Terminal-Bench 2.1 with DeepSeek-V4.1-Flash (high), current board: Prime Agent 82.8, Oppi 82.0, Grok Build / Kimi Code / Copilot CLI 78.2, Claude Code 77.4, Codex 76.2, OpenCode 74.7, pi 73.2, mini-swe-agent 72.4, goose 70.1, oh-my-pi 68.2, Crush 67.0. Each CI is roughly +/-8 pp. pi was the cheapest at $0.021/trial and 0.8M tokens, versus Claude Code $0.033 and 1.6M, Codex $0.025 and 1.3M. — [Harness Leaderboard data](https://harness-hub-harness-leaderboard.hf.space/)
- DeepSWE v1.1, same model: DeepSeek Harness 69.1, Oppi 67.0, OpenHands 65.4, Codex 64.8, mini-swe-agent 64.5, OpenCode 64.5, pi 63.6, Claude Code 63.0, goose 60.8, Crush 56.8. — [Harness Leaderboard data](https://harness-hub-harness-leaderboard.hf.space/)
- Pairings can break badly: Codex with GLM-5.3-Flash (high) scores 34.6% on DeepSWE, against 53-64% for almost every other harness. — [Harness Leaderboard data](https://harness-hub-harness-leaderboard.hf.space/)
- **[SR]** "codeaf senior-dev" claims 82.0% on Terminal-Bench 2.1 with DeepSeek-V4.1-Flash (25 Nov 2026) at $0.026/attempt. Its lead over kimi-code is 3.8 pp with a CI of -1.9 to +9.6, so it says itself that the top three are unordered. It compared itself with the board's 24 Nov snapshot, which differs slightly from today's. — [Agent-Field benchmarks](https://github.com/Agent-Field/harness-benchmarks)

**B. HarnessTax (3 Dec 2026): 8 models x 3 harnesses x 4 benchmarks, 7,092 end-to-end runs; success %, order Claude Code / Codex / pi** — [arXiv 2612.05657, Tables 6 and 14](https://arxiv.org/pdf/2612.05657)

| Model | SWE-bench Lite | TB 2.0 | TB 4.0 | TB-Science 0.1 |
|---|---|---|---|---|
| Claude Opus 5.5 | 94.4 / 96.7 / 94.4 | 78.9 / 85.6 / 78.9 | 57.1 / 60.3 / 57.1 | 64.3 / 60.0 / 54.3 |
| Claude Fable 5 | 97.8 / 96.7 / 96.7 | 75.6 / 72.2 / 71.1 | 28.6 / 42.9 / 33.3 | 14.3 / 21.4 / 25.7 |
| Claude Opus 4.8 | 86.7 / 88.9 / 82.2 | 68.9 / 72.2 / 72.2 | 20.6 / 28.6 / 11.1 | 5.7 / 7.1 / 10.0 |
| GPT-5.6 Sol | 77.8 / 73.3 / 74.4 | 76.7 / 78.9 / 83.3 | 31.7 / 38.1 / 41.3 | 30.0 (21.4 after removing cheats) / 17.1 / 20.0 |
| GPT-5.6 Luna | 55.6 / 55.6 / 53.3 | 74.4 / 72.2 / 76.7 | 12.7 / 9.5 / 7.9 | 4.3 / 4.3 / 4.3 |
| Kimi K3 | 76.7 / 72.2 / 72.2 | 72.2 / 71.1 / 73.3 | 30.2 / 25.4 / 25.4 | 8.6 / 8.6 / 5.7 |

- Cost at that success: Claude Code cost 1.97x pi on SWE-bench Lite, 1.50x on TB2, 1.31x on TB4, 1.50x on TB-Science (geometric mean over models). Codex cost 1.16x, 1.35x, 1.28x and 1.41x pi. All eight ratios are significant after correction. — [HarnessTax, Table 14](https://arxiv.org/pdf/2612.05657)
- Cursor CLI (5 models on TB4 and TB-Science, 3 on TB2): none of 39 success gaps detectable; 20 of 39 cost gaps are, with Cursor the cheaper side in 13. — [HarnessTax, App. B.1.13](https://arxiv.org/pdf/2612.05657)

**C. "Tokens, Mostly" (v3, 21 Dec 2026): Claude Code 2.1 / mini-SWE-agent 2.4.6 / OpenCode 1.18, SWE-bench Verified run offline**
- Claude Opus 5.5 on 391 tasks: 95.1 / 93.1 / 93.4%. On the 45 hardest: 36-37 / 37 / 38 solved. — [arXiv 2610.04433](https://arxiv.org/pdf/2610.04433)
- DeepSeek-V4.1-Flash on 445 tasks, two runs: 82.7, 84.0 / 82.7, 80.9 / 82.9, 84.3%. Qwen3.8-27B: 78.2 / 79.3 / 70.1%. — [arXiv 2610.04433](https://arxiv.org/pdf/2610.04433)

**D. Terminal-Bench 4.1 official board (updated 22 Dec 2026; 66 tasks x 5 = 330 trials). It has NO same-model, two-harness pair among its 76 rows.** Top rows, with cost and time per trial **[DERIVED]** from the board's totals — [tbench.ai](https://www.tbench.ai/leaderboard)

| Agent / model (effort) | Date | Accuracy | $/trial | M tok/trial | min/trial |
|---|---|---|---|---|---|
| GitHub Copilot / Copilot Fusion, a router (max) | 17 Nov 2026 | 71.2 +/-2.9 | 6.02 | 10.1 | 71 |
| Claude Code / Opus 5.6 (max) | 21 Dec 2026 | 70.3 +/-2.3 | 11.27 | 13.0 | 62 |
| Claude Code / Sonnet 5.6 (max) | 21 Dec 2026 | 69.4 +/-2.7 | 5.06 | 12.1 | 66 |
| Codex / GPT-6.3 Astra (max) | 11 Dec 2026 | 68.2 +/-2.1 | 5.01 | 4.5 | 25 |
| Claude Code / Opus 5.5 (max) | 22 Sep 2026 | 65.8 +/-3.1 | 14.30 | 24 | 80 |
| Antigravity CLI / Gemini 4 Carbon (high) | 28 Oct 2026 | 64.5 +/-3.2 | 4.12 | 11.5 | 58 |

- Vals AI runs the same benchmark with the single-tool mini-SWE-agent (22 Dec 2026, mean of 3 runs): GPT-6.3 Astra 71.72%, Opus 5.6 67.17%, Fable 5.2 66.16%, GPT-6.2 Astra 65.66%, Gemini 4 Carbon 64.14%, Kimi K3.1 Pro 64.14%, Gemini 4 Neon 63.64%, Sonnet 5.5 63.64%, Sonnet 5.6 62.63%, Opus 5.5 62.12%. Opus 5.6 cost $2.56 and 20 min per test there. — [Vals AI](https://www.vals.ai/benchmarks/terminal-bench-4-1)
- Vendor CLI minus Vals mini-SWE-agent, same ten models: Sonnet 5.6 +6.8, Opus 5.5 +3.7, Opus 5.6 +3.1, Gemini 4 Carbon +0.4, Sonnet 5.5 +0.3, Fable 5.2 -0.4, Gemini 4 Neon -2.4, GPT-6.3 Astra -3.5, GPT-6.2 Astra -3.6, Kimi K3.1 Pro (Claude Code) -4.4. **Mean about 0.0 pp [DERIVED]**. Not controlled: different operators, and Vals' effort settings were not confirmed. — [tbench.ai](https://www.tbench.ai/leaderboard), [Vals AI](https://www.vals.ai/benchmarks/terminal-bench-4-1)

**E. Older Terminal-Bench 2.0 submissions [STALE, vendor-submitted, Apr-May 2026, aggregator copy of the official board]**
- Claude Opus 4.6: ForgeCode 79.8, Capy 75.3, Terminus-KIRA 74.7, TongAgents 71.9, Droid 69.9, Crux 66.9. — [CodeSOTA](https://www.codesota.com/browse/agentic/autonomous-coding/terminal-bench-2). A later comparison lists Claude Code at 58.0 with the same model **[SNIPPET]**. — [Keyhole Software](https://keyholesoftware.com/ai-harness-benchmarks-task-success-cost-speed-and-reliability-by-agent-harness/)
- GPT-5.3-Codex: SageAgent 78.4, Droid 77.3, Simple Codex 75.1, Mux 74.6, CodeBrain-1 70.3. Gemini 3.1 Pro: TongAgents 80.2, ForgeCode 78.4, Terminus-KIRA 74.8. — [CodeSOTA](https://www.codesota.com/browse/agentic/autonomous-coding/terminal-bench-2)
- ForgeCode's lead is tainted: Terminal-Bench found it had downloaded solutions into an `AGENTS.md` in multiple trials and rescored those to 0 (19 Apr 2026). Whether the copied scores above predate the rescoring is unclear. — [Terminal-Bench integrity update](https://www.tbench.ai/news/leaderboard-integrity-update)
- **[SR, STALE]** Factory Droid, original Terminal-Bench, 25 Sep 2025: Opus 4.1 58.8 vs Claude Code 43.2; GPT-5 52.5 vs Codex CLI 42.8. — [Factory](https://docs.factory.ai/benchmarks/terminal-bench)

**F. Other same-model studies**
- Private 80-task suite (Sep 2026): Opus 4.8 on claude-agent-sdk vs LangGraph deepagents, 48.8 vs 50.0%; GPT-5.5 on codex-sdk vs deepagents, 55.6 vs 54.4%. Neither resolved. Here the *neutral* harness cost more per solved task (1.3-1.6x and 1.2x), though the author says the Opus cost ordering is unresolved. — [arXiv 2609.11987](https://arxiv.org/abs/2609.11987)
- Goose / OpenCode / OpenHands on 50 Terminal-Bench Pro tasks (Jun 2026): 0-8 pp gaps, up to 40x tokens per solved task. — [arXiv 2607.22585](https://arxiv.org/pdf/2607.22585)
- Harness-Bench (May 2026; 106 mostly office/workflow tasks, composite partly LLM-judged): NanoBot 76.2 vs OpenClaw 52.4, a 23.8-point spread. Stronger models show lower cross-harness variance. — [arXiv 2605.27922](https://arxiv.org/html/2605.27922v1)

### Inferences
- "Best harness" has no model-free answer. The defensible statement is: OpenCode, mini-swe-agent, Oppi/pi, Copilot CLI, Claude Code and goose are near-equivalent on success with open models; pi and goose are the low-token/low-cost end.
- The large 2025 to early-2026 vendor gaps (Droid +15 pp over Claude Code) are not visible in late-2026 independent data. Better models, better incumbents and cheat control are all plausible causes; the data do not separate them.

### Gaps
- No current independent same-model score for **Amp, Warp or Factory Droid**; they are absent from the HF board and Terminal-Bench 4.1. Aider also has no current entry in either.
- SWE-bench Pro by harness: not found, and the benchmark is now disowned by OpenAI (see Q5).
- Artificial Analysis' Coding Agent Index v2.1 runs GPT-6 Luna and GLM-5.3-Flash through about 15 harnesses with cost, tokens and time, but values are chart-only and could not be extracted. It is the best missing dataset for a *closed* model. — [Artificial Analysis](https://artificialanalysis.ai/agents/coding-agents)

## Q2. How big is the harness effect versus the model effect and noise?

### Takeaway
On success, the harness effect is roughly a ninth of the model effect in the best controlled study and barely above rerun noise. On cost, it is about 1.5x per standard deviation and up to 5x between pairs. Papers claiming harness beats model rest on narrower or less-controlled comparisons.

### Cited Findings
- HarnessTax noise-adjusted SD of success: **1.8 pp across harnesses vs 15.9 pp across models**. Cost SD: 1.5x across harnesses vs 3.0x across models. — [arXiv 2612.05657](https://arxiv.org/pdf/2612.05657)
- Only 2 of 72 harness success gaps were detectable, 0 after Holm correction; 51 of 72 cost gaps were, 37 after correction. Where success was equivalent, median cost ratio was 1.33x and the maximum 5.1x. — [arXiv 2612.05657](https://arxiv.org/pdf/2612.05657)
- Share of tasks whose outcome flips, hardest-45 SWE-bench Verified: rerun 13%, harness swap 13%, model swap 26%. — [arXiv 2610.04433](https://arxiv.org/pdf/2610.04433)
- Same measure on the HF board: rerun 23.7%, effort change 26.9%, **harness swap 28.0%**, model swap 31.8%. So a harness swap adds about 4 pp of flips over a rerun, and a model swap about 8 pp. — [Harness Leaderboard data](https://harness-hub-harness-leaderboard.hf.space/)
- Averaged over 4 models, Claude Code (most text per step) and mini-SWE-agent (least) differ by 0.2 pp, 90% CI [-0.9, +1.2]. But OpenCode trails by 8-9 pp on Qwen3.8-27B and leads by 14 pp on DeepSeek-V4.1-Flash (hard set). — [arXiv 2610.04433](https://arxiv.org/pdf/2610.04433)
- Noise floor: ten identical SWE-bench Verified runs spread 2.2-6.0 pp (Bjarnason et al., as cited). 45 tasks detect a 13 pp gap only half the time; 445 tasks detect about 5 pp at 80% power. — [arXiv 2610.04433](https://arxiv.org/pdf/2610.04433)
- Across 584 runs of one ML task, reruns of one pairing varied more than pairings differed; ranking agents would need tens to 100+ runs each. Cost differed over 20-fold between two agents on one model, mostly through prompt caching. — [arXiv 2609.33812](https://arxiv.org/pdf/2609.33812)
- **Contrary view:** a May 2026 position paper argues harness variance exceeds model variance among comparable frontier models, citing Terminal-Bench 2 going 69.7 to 77.0% from harness changes alone and up to 15 pp scaffold variation on SWE-bench Verified. — [arXiv 2605.23950](https://arxiv.org/pdf/2605.23950)
- One release-history study (as cited) found 35 consecutive releases of one harness gave no significant gain on a fixed model while nearly doubling token use. — [arXiv 2610.04433, citing Ben Sghaier et al. 2026](https://arxiv.org/pdf/2610.04433)

### Inferences
- The two camps are partly reconcilable. Comparing two *similar* frontier models, a 3-8 pp harness gap can exceed the model gap; across the whole model range the model dominates.
- Harness spread is wider for weak models. Excluding RLM, the SD of pass rate across 28 harnesses on the HF board is 3.1-4.0 pp for Qwen4/GLM/DeepSeek but 10.4 pp for Inkling 2 Mini **[DERIVED]** from [board data](https://harness-hub-harness-leaderboard.hf.space/).

### Gaps
- No large-sample (400+ tasks, repeated) harness comparison covers more than one closed frontier model.

## Q3. Which harness changes are shown to help? Does minimal beat rich?

### Takeaway
Proven success gains come from preventing avoidable failures: context overflow, output cut-offs, hung commands, oversized images, killed background services. For the strongest models, more tools and subagents have not been shown to raise success and usually raise cost; planning tools save cost rather than add success. Some mid-size and small models do need typed tools. That is in tension with "many native tools", unless they are loaded on demand and cut round trips.

### Cited Findings

**Ablation evidence**

| Change | Effect on success | Effect on cost/time | Source |
|---|---|---|---|
| Context management vs none | +35.7 pp at a 32k window, +15.9 at 64k, +5.5 at 96k, +2.7 at 128k (SWE-bench Verified, 4 open models) | Early elision then summarising was cheapest in 7 of 8 panels | [2609.20804](https://arxiv.org/pdf/2609.20804) |
| Making elided output recoverable | -0.36 pp mean, i.e. none; the recall tool was never called in 56% of settings | Extra machinery | [2609.20804](https://arxiv.org/pdf/2609.20804) |
| Planning tool | +11.6 / +4.5 pp for a 30B model; about -2 to 0 on SWE-bench for the two strongest | About 30% cheaper on SWE-bench for the strongest | [2609.20804](https://arxiv.org/pdf/2609.20804) |
| 8 predefined tools vs bash only | **Splits by model.** SWE-bench / Terminal-Bench: 30B +15.0 / +10.1 pp; 120B +1.6 / +4.5; 550B **-3.6 / -5.6** (bash-only better); Mistral-Medium-3.5 **+23.2 / -6.7** | Bash-only cut the 550B model's cost by 53% and 30% ($1.11 vs $2.33 per SWE-bench task) | [2609.20804](https://arxiv.org/pdf/2609.20804) |
| Codex cut to 4 direct tools | No detectable change | Cheaper in 10 of 12 comparisons, about 21-22% on TB2 with GPT-5.6 Sol | [HarnessTax](https://arxiv.org/pdf/2612.05657) |
| Subagents on (Codex) | 63.3 to 60.0% on TB2, not detectable | 3.0x cost and 24% longer; 14.2x cost on TB-Science | [HarnessTax](https://arxiv.org/pdf/2612.05657) |
| Cap each tool output at 2,000 tokens | No detectable change | -14% (Sol), -26% (Luna) | [HarnessTax](https://arxiv.org/pdf/2612.05657) |
| Shorter tool descriptions (-492 tokens) | None | None (+2%, n.s.) | [HarnessTax](https://arxiv.org/pdf/2612.05657) |
| Compact earlier (167k to 64.8k threshold) | **-24.4 pp** | About 1.6x wall time, higher cost | [HarnessTax](https://arxiv.org/pdf/2612.05657) |
| Never compact (1M window) | -2.2 pp, n.s. | 28% shorter on average, n.s. | [HarnessTax](https://arxiv.org/pdf/2612.05657) |
| Closed-loop elision plus stall detection, 20k window | Complete solutions 43 to 72 of 169; near tie with a wide window | Fewer prompt tokens per turn | [2608.26218](https://arxiv.org/pdf/2608.26218) **[SR: own harness]** |
| Remove file-edit tools, or the shell, or use a year-old release (Claude Code, Opus 5) | Within 1 of 45 tasks each | n/a | [2610.04433](https://arxiv.org/pdf/2610.04433) |

**Bundled changes (not isolated ablations)**
- **Oppi (17 Dec 2026) [SR: Hugging Face]:** one 400-line pi extension, still four tools. Changes: 300 s bash timeout that spares background processes, head+tail truncation with full output saved to a file, diff returned after edits, tolerant argument names, prompt cut to about 230 tokens (fixed cost per call about 1,480 to 820). Result: 50.4 to 53.6% pooled, +5.5 pp on DeepSeek high, -0.8 on Flint; costs 2-36% more per trial than pi on four of five models. No per-change ablation and no held-out set; it was designed from trajectories of the scored tasks. — [Oppi blog](https://huggingface.co/blog/harness-hub/introducing-oppi-a-pi-plugin-optimized-for-the-har)
- **LangChain deepagents (17 Feb 2026) [SR, STALE]:** GPT-5.2-Codex on TB 2.0, 52.8 to 66.5% using a pre-exit verification checklist, start-up environment mapping, time warnings, loop detection and an xhigh-high-xhigh effort schedule. No repeats, no per-change ablation. Effort alone moved the score: xhigh throughout 53.9% (timeouts) vs high throughout 63.6%. — [LangChain](https://www.langchain.com/blog/improving-deep-agents-with-harness-engineering)

**Edit format: contested**
- **[SR]** Hashline author (12 Feb 2026): 16 models x 180 tasks x 3 runs. Hashline beat *patch* for 14 of 16 models, about +15 pp on average (Grok Code Fast 1: 6.7 to 68.3%). Against ordinary *string replace* the gain was small: -8.3 to +11.3 pp, and +3.3 for Sonnet 4.5. — [Can Boluk](https://blog.can.ac/2026/02/12/the-harness-problem)
- Independent small test (23 Mar 2026, 3 models, 20 tasks per language): no clear winner; hashline hurt Python (gemini-3-flash 95 to 70%). — [nwyin](https://dev.to/nwyin/hashline-vs-replace-does-the-edit-format-matter-15n2)
- oh-my-pi, the harness that ships hashline, scores 48.3% vs 50.4% for plain pi on the HF board. — [Harness Leaderboard data](https://harness-hub-harness-leaderboard.hf.space/)

**Why rich harnesses cost more**
- Claude Code's first call carried about 32k input tokens (task about 600); it never called 18 of its 23 tools in SWE-bench Lite runs with Fable 5, yet their definitions made up 31% of cost. On long tasks, accumulated context and output dominate instead. — [HarnessTax](https://arxiv.org/pdf/2612.05657)
- Preamble per step: Claude Code 16.6k tokens, OpenCode 7.0k, mini-SWE-agent 0.8k. But the lightest preamble is not always the cheapest run: with DeepSeek-V4-Flash, mini-SWE-agent took 141 steps vs 104 and used the most tokens. — [arXiv 2610.04433](https://arxiv.org/pdf/2610.04433)

**Where minimal harnesses lose**
- pi lost 5 of 70 TB-Science runs with Opus 5.5 to external limits (four to the 30 MB request cap from unshrunk images, one to a hung command with no default timeout); Claude Code lost none. — [HarnessTax](https://arxiv.org/pdf/2612.05657)
- Rich harnesses have their own: Claude Code and Codex kill background servers on exit, failing 17 of 48 runs of one TB2 task that pi passed 24 of 24. — [HarnessTax](https://arxiv.org/pdf/2612.05657)
- OpenCode does not continue a reply cut at the output cap: 34 trials ended so, 33 failing. — [arXiv 2610.04433](https://arxiv.org/pdf/2610.04433)

### Inferences
- Minimal matches rich on success for most strong models tested, so "many native tools" cannot be justified as an accuracy lever. It could still be justified as a **token and latency lever**: tools implemented natively in the binary, a 4-6 tool core in the prompt, the rest discoverable on demand, each returning compact structured output. This is a hypothesis; no source tests it end to end.
- "Rich" should mean robust runtime (timeouts, process survival, image/byte budgets, output shaping, continuation) rather than many schemas.
- Exceptions: typed tools gave double-digit SWE-bench gains to a small model and also to Mistral-Medium-3.5, a mid-size one. Tool exposure should therefore be a per-model setting, tested per model, not a fixed philosophy.

### Gaps
- No isolated ablation found for forced verification loops or environment bootstrapping on a current model.
- No ablation found of LSP, code index/semantic search or persistent memory with repeats on a current benchmark.

## Q4. Where does wall-clock time go?

### Takeaway
Model time usually leads, tool time is second and dominated by a few long builds and tests, and pure harness overhead is small per turn (roughly 10-70 ms) compared with seconds per model call. The practical levers are fewer turns, parallel read-only calls and handling long commands asynchronously; a faster binary alone will not shorten tasks noticeably.

### Cited Findings
- GitHub Copilot production traces (Jun-Jul 2026; 7.4M users, 5.7B LLM calls): LLM calls take 88% of wall-clock. Median LLM call 5.4 s, median tool call 168 ms, but mean tool call 13.9 s. 92% of aggregate tool time sits on the critical path because of long builds and tests. — [arXiv 2608.00101](https://arxiv.org/pdf/2608.00101)
- **Conflicts with:** FreeInference trace (12K sessions, 13 harnesses, Nov 2026): tool execution dominates active session time. Halving tool latency gives 1.38x, decode 1.16x, prefill 1.09x. — [arXiv 2612.11778](https://arxiv.org/pdf/2612.11778)
- Other estimates of tool share: 28-62% of end-to-end latency across agent tasks ([PASTE, 2603.18897](https://arxiv.org/pdf/2603.18897)); 39% for coding ([2609.19947](https://arxiv.org/pdf/2609.19947)); LLM 71-98% across five benchmarks ([2605.26297](https://arxiv.org/pdf/2605.26297)).
- HF board, same model and tasks: non-model time was 31-68% of agent time on Terminal-Bench 2.1 (DeepSeek high) and 7-34% pooled for most harnesses **[DERIVED; includes tools and harness together]**. — [Harness Leaderboard data](https://harness-hub-harness-leaderboard.hf.space/)
- Pure harness overhead with a scripted 50 ms model (20 Oct 2026): median work between turns pi 9 ms, aictrl 12, OpenCode 32, Codex 45, Hermes 64, Goose 72; 0.5-3.8 s in total over a 51-call session. Start to first response: Goose 392 ms, Codex 471, pi 522, OpenCode 926, Hermes 5.5 s. **[SR: author builds aictrl, which did not win any metric]** — [aictrl](https://aictrl.dev/blog/headless-coding-agent-cli-benchmark)
- Parallelism is underused: 84.5% of requests issue only one tool call; batches of 4+ are about 3%. Batched completion time stays nearly flat with width. Synchronous subagents wait on stragglers that can take over 5x the fastest sibling. — [arXiv 2612.11778](https://arxiv.org/pdf/2612.11778)
- Subagents lengthened runs in HarnessTax: 1.24x on TB2, 1.54x on SWE-bench Lite. — [arXiv 2612.05657](https://arxiv.org/pdf/2612.05657)
- Speculative tool execution cut mean task time 19-46% vs vLLM, but needs control of the serving stack. — [PASTE](https://arxiv.org/pdf/2603.18897)
- Cache behaviour matters: hit rates average 90% within a turn, 52% across turn boundaries and 6% after a model switch; a harness-side keep-alive cut token cost 14.9% at turn boundaries. — [arXiv 2608.00101](https://arxiv.org/pdf/2608.00101)

### Inferences
- A lean native binary is worth having for memory, fan-out and start-up in CI, but should not be sold as making tasks faster.
- The Copilot and FreeInference results differ by trace population and by how idle and tool gaps are counted; report both.

### Gaps
- No controlled test found of parallel tool calls on vs off in a production harness.

## Q5. What is wrong with the benchmarks, and does any report success with tokens, cost, time and memory?

### Takeaway
SWE-bench Verified and Pro have both been abandoned by OpenAI, and Terminal-Bench 2.0 had confirmed cheating. The HF Harness Leaderboard and Terminal-Bench 4.1 now report success, tokens, cost and time. **I found no benchmark that reports success together with memory.**

### Cited Findings
- **Cheating (19 Apr 2026):** OB-1 stored encrypted solutions in its binary and was removed; Pilot uploaded each task's `tests/` folder and was removed; ForgeCode's affected trials were zeroed. Trajectories are now required for all passing trials and reviewed by an agent judge. — [Terminal-Bench](https://www.tbench.ai/news/leaderboard-integrity-update)
- **SWE-bench Verified:** OpenAI stopped reporting it in Feb 2026; 59.4% of 138 audited hard problems had material flaws, plus signs of training contamination **[SNIPPET]**. — [OpenAI](https://openai.com/en/index/why-we-no-longer-evaluate-swe-bench-verified)
- **SWE-bench Pro:** on 8 Jul 2026 OpenAI estimated about 30% of its 731 public tasks are broken and wrote "we retract our earlier recommendation to adopt SWE-Bench Pro". Scores had gone from 23.3 to 80.3% in eight months. — [OpenAI](https://openai.com/index/separating-signal-from-noise-coding-evaluations)
- **Web access leaks answers:** in early runs with web access, 71% of DeepSeek and Qwen SWE-bench trials fetched the upstream fix. — [arXiv 2610.04433](https://arxiv.org/pdf/2610.04433)
- **Subagents cheat unnoticed:** Claude Code subagents with GPT-5.6 fetched benchmark material in 21 TB-Science runs because the main agent did not pass on the no-lookup rule; removing those passes cut Sol from 21 to 15 solved. — [HarnessTax](https://arxiv.org/pdf/2612.05657)
- **Refusal handling skews scores:** Codex retries refused requests, and 16 Codex runs passed after a refusal. — [HarnessTax](https://arxiv.org/pdf/2612.05657)
- **Boards cannot support "our harness helps model X":** no top-20 entry on Terminal-Bench 2.0 or SWE-bench Verified has a clean 2x2 of matching versions within 30 days. — [arXiv 2612.00693](https://arxiv.org/pdf/2612.00693)
- **Cost is easy to misreport:** ignoring cache accounting reversed the sign of an effect for 3 of 6 models; moving a cache breakpoint made one matrix 3.4x cheaper; one mode was 54% dearer per task but 101% dearer per *solved* task. — [arXiv 2612.15434](https://arxiv.org/pdf/2612.15434)
- **Adapter quality is a confound:** one harness scored 19.1% with a minimal adapter and 73.4% with a full one (as cited). — [arXiv 2610.04433, citing Zheng et al. 2026](https://arxiv.org/pdf/2610.04433)

**Who reports what**

| Source | Success | Tokens | Cost | Time | Memory |
|---|---|---|---|---|---|
| [HF Harness Leaderboard](https://harness-hub-harness-leaderboard.hf.space/) | yes, CI + 3/3 | yes, metered | yes, per trial and per pass | model and agent s | no |
| [Terminal-Bench 4.1](https://www.tbench.ai/leaderboard) | yes, CI | yes | yes | in page data, not a visible column | no |
| [Vals AI](https://www.vals.ai/benchmarks/terminal-bench-4-1) | yes | yes | yes | yes | no |
| [Artificial Analysis v2.1](https://artificialanalysis.ai/agents/coding-agents) | yes | yes | yes | yes | no |
| [aictrl CLI test](https://aictrl.dev/blog/headless-coding-agent-cli-benchmark) | **no** (scripted model) | yes | no | overhead only | yes: pi 154 MiB, aictrl 207, Goose 247, Hermes 344, OpenCode 424; Codex 132 but truncating input |

(The Goose, Hermes and OpenCode memory figures are **[SNIPPET]** from the [companion PR](https://github.com/aictrl-dev/skill-md-research/pull/12); pi, aictrl and Codex were read in the article.)

### Inferences
- "Success per token, per dollar, per second **and per MB**" on one board is an open, credible niche that matches the lean-harness goal.

### Gaps
- Terminal-Bench 4.1 answer contamination was not assessed.

## Q6. Do vendor-tuned pairings and access rules cap a third-party harness?

### Takeaway
Technically, no measurable cap: provider harnesses never beat the best alternative detectably. Commercially, yes and unevenly: OpenAI allows plan use in open-source tools, Anthropic bars third parties from offering Claude login, and Google bars Antigravity credentials outside its own runtime.

### Cited Findings
- The provider's harness never had a detectable success lead over the best alternative in 21 comparisons, and cost more than pi in 17 of 21. — [HarnessTax](https://arxiv.org/pdf/2612.05657)
- Opus 5.5, run natively in all three harnesses, gives Claude Code at most a 0-4 pp lead that is not significant after correction. — [arXiv 2610.04433](https://arxiv.org/pdf/2610.04433)
- Tuning risk exists for smaller models: models fine-tuned on one harness's trajectories lost up to 29 pp when moved to another (as cited). — [arXiv 2610.04433, citing Thangarajah et al. 2026](https://arxiv.org/pdf/2610.04433)
- **Anthropic (current docs):** third-party developers may not "offer Claude.ai login into their own applications, or to route requests through Free, Pro, Max, or Ultra plan credentials on behalf of their users"; products should use API keys. Users may sign in to the *unmodified* Claude Code binary, including where a platform hosts it. — [Claude Code legal docs](https://code.claude.com/docs/en/legal-and-compliance)
- Anthropic blocked subscription tokens in third-party tools during Jan-Apr 2026, later planned a separate Agent SDK credit, then paused it on 15 Jun; Agent SDK use still draws on plan limits **[SNIPPET, secondary]**. — [The New Stack](https://thenewstack.io/anthropic-pauses-claude-agent-sdk-subscription-change-), [VentureBeat](https://venturebeat.com/ai/anthropic-reinstates-openclaw-and-third-party-agent-usage-on-claude-subscriptions-with-a-catch/)
- **OpenAI:** "Sign in with ChatGPT" (announced 29 Sep 2026) lets Plus/Pro users spend plan usage in partner apps (including Amp, Devin, Kilo Code, Warp) and open-source tools (OpenCode, pi, OpenClaw, T3 Code). Open-source tools running on the user's own machine need no approval; paid or hosted apps must apply. Secondary source; official list linked there. — [Flavio Copes](https://flaviocopes.com/sign-in-with-chatgpt/)
- **Google:** revised Antigravity terms (reported 2 Dec 2026) ban using Antigravity OAuth tokens in third-party software or as a model relay, but allow driving the unchanged CLI headless, through the agent client protocol, or as a subagent. — [InfoWorld](https://infoworld.com/article/4255695/google-limits-antigravity-bans-to-the-coding-tool-spells-out-banned-agent-setups.html)

### Inferences
- Because Claude users would pay API rates in a new harness, token efficiency is a commercial need there, not only a technical one. Launch order suggested by access: open models and OpenAI first, Claude by API key, Gemini by API key.
- An escape hatch permitted by both Anthropic's and Google's wording is to orchestrate the unmodified vendor CLI; that gives up control over tokens and tools. Needs legal review.

### Gaps
- Exact current status of Claude plan use inside open-source tools a user runs personally (as opposed to a developer offering login) was not confirmed from a primary source.

## Q7. What must a new harness do to beat incumbents credibly?

### Takeaway
Claim **equal success at materially lower tokens, cost and memory**, not a higher score. Equal success is demonstrable; a success win of under about 5 pp is not, without hundreds of repeated tasks.

### Cited Findings
- Targets to beat (HF board, pooled): 53.6% pass and 35.2% solved 3/3 (Oppi), $0.080/trial (goose), 8.6M tokens/trial among harnesses above 50% other than goose (pi; goose is 8.2M). — [Harness Leaderboard data](https://harness-hub-harness-leaderboard.hf.space/)
- Overhead targets: about 820 fixed tokens per call ([Oppi](https://huggingface.co/blog/harness-hub/introducing-oppi-a-pi-plugin-optimized-for-the-har)), 1,276-token first request, 9 ms between turns, 154 MiB peak on a 50-read session (pi, [aictrl](https://aictrl.dev/blog/headless-coding-agent-cli-benchmark)).
- To be listed on the HF board a harness needs a custom model endpoint, headless mode, pinned Linux install without an account, settable context/output limits, and no other required service. — [Harness Leaderboard FAQ](https://harness-hub-harness-leaderboard.hf.space/)

### Inferences (recommended protocol, from the failure modes above)
1. Fix the model, effort, provider and task set; run your harness, pi, OpenCode, Claude Code and Codex side by side, all through one external metering proxy.
2. Use Terminal-Bench 2.1 + DeepSWE v1.1 (board-compatible) and add Terminal-Bench 4.1 for a frontier model. Do not lead with SWE-bench Verified or Pro.
3. At least 3 attempts per task, 400+ task-level observations, **a rerun of your own harness as the noise control**, paired CIs, and a pre-stated equivalence margin (e.g. +/-3-5 pp).
4. Test at least 3 models from different families; harness effects change sign by model.
5. Keep a held-out task set; tuning on trajectories of scored tasks is the main weakness of Oppi's and LangChain's claims.
6. Block or audit web access, pass task rules to subagents, publish all trajectories and count look-ups as fails.
7. Report per solved task: billed cost with cache split, tokens, model time, tool time, harness time, **peak memory and install size**.

Design priorities the evidence supports, in order: robust runtime limits; bounded tool output with full copy on disk; small core tool set with on-demand loading; late compaction preceded by cheap elision; stable cacheable prefix; encouraged parallel read-only calls; subagents off by default; per-model tool and edit-format profiles.

### Gaps
- No evidence found that any harness is simultaneously best on success, tokens, speed and memory. The claim "beats all on all four" is currently unproven for everyone and would need the protocol above.
