# Vigill (`vigill.dev`) — 30-Day Digital Marketing, Reels, Product Hunt, SEO & Outreach Playbook

> **Campaign ID:** `launch-30d`  
> **Primary Site:** `https://vigill.dev`  
> **Goal:** Drive high-intent developer awareness, `vigill setup` installs, RSS/newsletter pickups, and a strong Product Hunt launch — without ad spend, hype fluff, or proprietary leaks.

---

## Quick Facts & Messaging Guardrails

Use only verified product facts below across every post, pitch, video, and reply.

| Category | Verified Public Facts |
| :--- | :--- |
| **Product** | **Vigill** (`v0.5.0`) — local-first, plain-Markdown memory shared across AI coding tools with optional post-quantum ready end-to-end encrypted sync |
| **Supported Tools (6)** | Claude Code, Cursor, Codex, Antigravity, Windsurf, OpenCode + Obsidian & VS Code friendly Markdown notes |
| **Install** | macOS/Linux/WSL: `curl -fsSL https://vigill.dev/install.sh \| sh && vigill setup` · Windows PowerShell: `irm https://vigill.dev/install.ps1 \| iex` |
| **Starter (`$0` forever)** | **1 local device (no cloud sync)** · Up to **100 active memory files** (read/edit/search stay unlocked forever) · All 6 tools + Obsidian |
| **Pro (`$15/mo`, `$12/mo` yearly)** | Everything in Starter · **Unlimited active memories & encrypted cloud notes** · Post-quantum E2EE sync across **up to 25 active devices** · Managed Cloud Dreaming (**400 runs/mo**, zero setup) |
| **Plus (`$25/mo`, `$20/mo` yearly)** | Everything in Pro · **Unlimited active devices** & unlimited memories · High-volume Managed Cloud Dreaming (**2,000 runs/mo**) |
| **Open-Weight Dream Models (7)** | All 7 Cloudflare Workers AI models included equally on **both Pro & Plus**: `Llama 3.3 70B`, `Gemma 4 26B`, `GPT-OSS 120B`, `Qwen 2.5 Coder 32B`, `GLM-4.7 Flash`, `Llama 4 Scout 17B`, `GPT-OSS 20B` |
| **Public Benchmarks** | **2,827** unseen questions across 4 public suites · **82.7%** LongMemEval-S (`139/168`) · **100%** safe abstention (`30/30` unanswerable caught) · **76.7%** LoCoMo with Dreaming (`+15.0 pts` vs raw notes, `97.8%` trick-safe) · **96.2%** PersonaMem-32k prompt compression · **~40 ms** median local search (`39 ms` default engine) · Zero local servers/containers · Zero AI API calls on save |
| **Live Canonical URLs** | `https://vigill.dev` · `/blog` · `/rss.xml` · `/atom.xml` · `/sitemap.xml` · `/llms.txt` · `/benchmarks` · `/pricing` · `/docs` |

### Voice & Safety Rules
- **Tone:** Semi-technical, welcoming, humble, builder-to-builder. Explain *why* a trade-off helps daily coding rather than dumping jargon.
- **No proprietary leaks:** Do **not** share internal source file names, database schemas, model weights/formulas, binary adapter formats, or unpublished security implementation details. Stick to public-facing concepts (plain Markdown folders, automatic secret redaction, client-side post-quantum ready E2EE, automatic Dreaming, pinned rules, public benchmarks).
- **No passive-aggressive competitor digs:** Frame comparisons around trade-offs and best fit (e.g., lightweight local Markdown notes for solo/small-team coding vs full graph/container platforms for broad company-wide data).
- **Respect human review:** Automated drafts and scheduling tools are great; a human always reviews copy, approves claims, and clicks Publish.

### Live Blog Posts Ready to Syndicate & Repurpose

| Slug | Series | Live URL |
| :--- | :--- | :--- |
| `building-vigill-from-context-rot-to-one-memory` | Building Vigill #1 | `https://vigill.dev/blog/building-vigill-from-context-rot-to-one-memory` |
| `why-plain-markdown-files-beat-heavy-memory-servers` | Building Vigill #2 | `https://vigill.dev/blog/why-plain-markdown-files-beat-heavy-memory-servers` |
| `designing-zero-knowledge-sync-for-coding-memory` | Building Vigill #3 | `https://vigill.dev/blog/designing-zero-knowledge-sync-for-coding-memory` |
| `lightweight-local-memory` | Benchmarks | `https://vigill.dev/blog/lightweight-local-memory` |
| `why-ai-forgets` | Guides | `https://vigill.dev/blog/why-ai-forgets` |
| `switch-mid-task` | Guides | `https://vigill.dev/blog/switch-mid-task` |

---

## 1. Campaign Architecture & 4-Week Goals / KPIs

### Phase Breakdown

| Phase | Days | Theme | Primary Objective | Hero Assets |
| :--- | :--- | :--- | :--- | :--- |
| **Week 1** | Days 1–7 | **Foundation & Founder Story** | Establish problem ("context rot"), ship search/RSS indexing, seed founder narrative, collect first early feedback | Blog #1 & #2, Reels #1 & #10, Search Console + Bing + RSS setup |
| **Week 2** | Days 8–14 | **Product Demos & Reels Momentum** | Show real terminal workflows (`vigill setup`, tool handoff, dead ends, Obsidian Markdown) and warm up audiences pre-launch | Reels #2, #3, #4, #6, Blog Guides, VHS GIFs/MP4s |
| **Week 3** | Days 15–21 | **Benchmarks, Security & Product Hunt Launch** | Convert technical trust (82.7% LongMemEval, 100% abstention, 39 ms recall, zero-knowledge sync, fair pricing) into peak launch traffic on **Day 17 (Product Hunt)** | Benchmarks post, Blog #3, Reels #5, #7, #8, #9, #11, #12, PH Launch Kit |
| **Week 4** | Days 22–30 | **Community Outreach, Newsletters & Retention Loops** | Turn launch momentum into evergreen discovery (newsletters, directories, canonical syndication, subreddits, Show HN) and user stories | Outreach pitches, DEV.to/Hashnode RSS sync, Show HN, Day 30 retro |

### Weekly Target KPIs

| Metric | Week 1 | Week 2 | Week 3 (PH Week) | Week 4 | 30-Day Total Target |
| :--- | ---: | ---: | ---: | ---: | ---: |
| Unique site visitors (`vigill.dev`) | 800 | 1,800 | 6,000 | 3,400 | **12,000** |
| `/docs` + `/benchmarks` views | 250 | 650 | 2,400 | 1,500 | **4,800** |
| `vigill setup` installs / signups | 40 | 110 | 400 | 250 | **800** |
| Paid conversions (Pro/Plus) | 2 | 5 | 20 | 18 | **45** |
| Short-form video views (Reels/Shorts/X) | 3,000 | 12,000 | 25,000 | 15,000 | **55,000** |
| Product Hunt upvotes (Day 17) | — | — | 300–500+ | — | **Top 5 Dev Tools** |
| Newsletter / directory / aggregator features | 1 | 1 | 2 | 4 | **8+** |
| RSS / syndication subscribers & imports | 20 | 45 | 90 | 95 | **250** |
| Search Console indexed URLs | All core | +6 blog | +new posts | 100% sitemap | **100% indexed** |

*(Treat targets as calibrated starting benchmarks for a solo/small-team organic launch; review every Sunday and double down on the top 2 formats by install conversion rate.)*

### UTM Link Convention

Always tag outbound links with lowercase, hyphenated parameters using the fixed campaign tag `launch-30d`:

```text
https://vigill.dev/<path>?utm_source=<platform>&utm_medium=<format>&utm_campaign=launch-30d&utm_content=<asset-id>
```

| Parameter | Allowed Values | Example |
| :--- | :--- | :--- |
| `utm_source` | `x`, `threads`, `instagram`, `linkedin`, `producthunt`, `hackernews`, `reddit`, `devto`, `hashnode`, `dailydev`, `console`, `tldr`, `twir`, `pointer`, `bytes`, `changelog`, `devhunt` | `utm_source=instagram` |
| `utm_medium` | `social`, `reel`, `carousel`, `video`, `newsletter`, `community`, `syndication`, `launch`, `directory` | `utm_medium=reel` |
| `utm_campaign` | Always `launch-30d` | `utm_campaign=launch-30d` |
| `utm_content` | Day + format/topic slug (e.g., `d08-handoff`, `d17-ph-maker`, `reel-04-obsidian`) | `utm_content=reel-04-obsidian` |

**Copy-paste examples:**
- Bio link on Instagram: `https://vigill.dev/?utm_source=instagram&utm_medium=social&utm_campaign=launch-30d&utm_content=bio`
- Reel #2 handoff CTA: `https://vigill.dev/blog/switch-mid-task?utm_source=instagram&utm_medium=reel&utm_campaign=launch-30d&utm_content=reel-02-handoff`
- Product Hunt website button: `https://vigill.dev/?utm_source=producthunt&utm_medium=launch&utm_campaign=launch-30d&utm_content=d17-listing`
- Benchmarks pitch link: `https://vigill.dev/benchmarks?utm_source=console&utm_medium=newsletter&utm_campaign=launch-30d&utm_content=pitch-v1`

**Primary funnel events to track weekly:** `landing_view` → `docs_or_benchmarks_view` → `install_cmd_copy` → `signup_complete` → `first_device_connected` → `pro_or_plus_checkout`.

---

## 1B. Senior Video Editor & Reach Audit (Opus-Level Standard)

### What We Audited in v1 (and Upgraded for v2)
1. **Volume bottleneck fixed:** v1 shipped ~12 Reels across 30 days (~2.8 videos/week) and 1 light post/day. To break out on X, Threads, and Instagram Reels algorithms, v2 upgrades to **1–2 creative posts + 1–2 creative videos EVERY SINGLE DAY (30–45 videos + 45–60 posts in 30 days)**.
2. **Visual monotony fixed:** v1 leaned on single-track terminal explainers. v2 rotates **6 distinct high-retention video formats** so followers never scroll past a repetitive template:
   - **Format A — Split-Screen Race (`WITHOUT VIGILL` vs `WITH VIGILL`):** Instant tension + live stopwatch contrast (`14:20 wasted` vs `00:08 shipped`).
   - **Format B — 2 AM POV Terminal Drama:** Relatable debugging pain (rate limits, repeated dead ends, accidental leaked API key) ending in one calm command.
   - **Format C — Brutal Data Slam:** Full-bleed animated bar/metric races (`82.7%` LongMemEval, `100%` abstention `30/30`, `+15.0 pts` LoCoMo Dreaming, `96.2%` prompt compression, `39 ms` recall).
   - **Format D — 3D Obsidian Vault Tour:** Tilted floating Markdown folders (`decisions/`, `dead-ends/`, `facts/`, `pinned: true`) over live Tri-Plane GPU ASCII shaders.
   - **Format E — Zero-Knowledge Security Thriller:** Key pasted → local `[REDACTED]` flash → client-side lock animation → unreadable cloud relay.
   - **Format F — 14s Loopable Hot Take:** Ultra-tight single-thesis loop engineered for >110% average watch time and high comment/share velocity.
3. **Opus-Level Craft Standard (Non-Negotiable Every Render):**
   - **0.0s Cold Open:** Hook headline & contrast visible on **Frame 0** (never fade in from black).
   - **1.5–2.2s visual beat cadence:** Every spoken clause triggers a crisp camera push, card reveal, timer jump, or shader crossfade.
   - **Single-source-of-truth live WebGL shaders:** Exact `vigillShaders.js` **4-color Gemini LED Dot-Matrix** ↔ **Tri-Plane GPU ASCII** crossfades with soft dark text scrims.
   - **Layered tactile sound design (`tts.py` v2):** `-14 LUFS` neural voiceover + subtle architectural pulse bed + transition air whooshes + mechanical key clicks synced to terminal typing + harmonic glass lock-in chimes.
   - **Seamless replay loop:** Closing beat echoes the opening line visually and verbally.
   - **Strict universal mobile encode:** `H.264 High@L4.1`, `bt709`, `avc1`, `yuv420p`, `AAC-LC 48kHz stereo`, `moov` before `mdat` (`+faststart`).

---

## 2. Upgraded Dual-Drop 30-Day Calendar (1–2 Posts + 1–2 Videos Every Day)

*(Legend: **F-A..F-F** = Video Format from Section 1B · **Post #1 / #2** = X/Threads/IG/LinkedIn written/carousel drops · Every day ships **at least 1–2 posts + 1–2 videos**, measured via `launch-30d` UTMs inside **`/app/analytics`**.)*

| Day | Phase | Creative Post #1 (Hook / Story) | Creative Post #2 (Value / Proof) | Video #1 (Hero 20–32s) | Video #2 (Loopable 12–18s) | Distribution / SEO |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **1** | W1 | **X/Threads/LI:** Founder launch story + Blog #1 | **IG Carousel:** "3+ AI tools, 1 amnesia bug" | **LIVE — Reel #1 (F-B):** *AI Amnesia* (`31.7s` shader hero) | **Reel #2 (F-A):** *Same Bug. Two Developers.* (Split-Screen Race) | Verify `/app/analytics`, GSC/Bing sitemap |
| **2** | W1 | **X/Threads:** "The dead-end loop costs more than syntax bugs" | **IG Static:** `dead-ends/` folder anatomy | **F-B:** *Dead-End Trap at 2 AM* (24s) | **F-F:** *"Your AI keeps repeating your worst mistake."* (14s loop) | RSS check on Feedly/Inoreader |
| **3** | W1 | **X Thread:** 3 non-negotiable bets (Markdown, 39 ms local recall, E2EE) | **LI:** Why plain text outlives chat histories | **F-D:** *3D Obsidian Vault Tour* (26s) | **F-F:** *"If you can't open it in VS Code, don't trust it."* (14s loop) | DEV.to & Hashnode canonical RSS import |
| **4** | W1 | **X/Threads:** Quote card — calm tools disappear | **IG Carousel:** "Inside `~/.vigill/brain/`" | **F-B:** *Founder Build-in-Public Story* (32s) | **F-C:** *Zero Containers. 1 Binary.* (15s slam) | Warm replies on X/Threads dev threads |
| **5** | W1 | **X/Threads Poll:** Local Markdown vs cloud dashboards | **IG Carousel:** Neutral trade-offs chart | **F-C:** *39 ms Local Recall vs Container Stack* (22s) | **F-F:** *"Stop deploying Docker just for AI notes."* (13s loop) | Submit `rss.xml` to daily.dev |
| **6** | W1 | **X/Threads:** Weekend multi-tool check-in | **LI:** Designing software that stays quiet | **F-A:** *Copy-Paste HANDOFF.md vs `vigill brief`* (24s) | **F-F:** *"Saturday debug session saved in 39 ms."* (14s loop) | Invite 10–15 beta devs to `vigill setup` |
| **7** | W1 | **X/Threads:** Week 1 honest analytics recap (from `/app/analytics`) | **IG Carousel:** "Week 1 Numbers & Feedback" | **F-C:** *Week 1 Build-in-Public Speedrun* (25s) | **F-D:** *Pinning Core Rules Demo* (15s loop) | Sunday `/app/analytics` UTM + UX friction review |
| **8** | W2 | **X/Threads:** 2-command install showcase | **LI:** Killing onboarding friction across 6 tools | **F-B:** *1-Command `vigill setup`* (24s) | **F-F:** *"6 tools connected before coffee cools."* (13s loop) | Share GIF in dev builder Discords |
| **9** | W2 | **X Thread:** Hit a Claude Code rate limit? Switch cleanly | **IG Carousel:** "3-Step Mid-Task Handoff" | **F-A:** *Claude Code → Cursor → Codex Relay* (28s) | **F-F:** *"Rate limits don't kill flow anymore."* (14s loop) | Value-first post in `r/cursor` |
| **10** | W2 | **X/Threads:** Editing an AI memory directly in Obsidian | **LI:** Why inspectability creates developer trust | **F-D:** *Obsidian + VS Code Live Edit* (26s) | **F-F:** *"Edit 1 line. Every AI obeys."* (13s loop) | Engage Obsidian/PKM threads |
| **11** | W2 | **X/Threads:** How evidence-backed `dead-ends/` stops loops | **IG Static:** Before/after failed-fix chart | **F-B:** *No, We Already Tried That* (24s) | **F-C:** *Dead-Ends Saved This Week* (14s slam) | Value-first thread in `r/ClaudeAI` |
| **12** | W2 | **X/Threads:** Fair pricing breakdown (`$0/$15/$25`) | **IG Carousel:** "All 7 Open-Weight Models Equally" | **F-C:** *Pricing Fairness Card Race* (24s) | **F-F:** *"No model gating on paid tiers."* (13s loop) | Beta tester PH T-5 warm-up |
| **13** | W2 | **X/Threads:** What Dreaming cleans vs never touches | **LI:** Safe autonomous memory hygiene | **F-D:** *Pinned Rules Shield Demo* (25s) | **F-F:** *"Smart cleanup. Zero surprises."* (14s loop) | Record 60s Product Hunt demo master |
| **14** | W2 | **X/Threads:** Week 2 recap + "PH launch in 3 days!" | **IG Story/Carousel:** T-3 Countdown + top clip | **F-A:** *Week 2 Best Handoff Cut* (24s) | **F-F:** *"3 days to Product Hunt."* (12s teaser) | Send PH T-3 heads-up to supporters |
| **15** | W3 | **X Thread:** 2,827 unseen questions — full results | **LI:** Benchmark chart (82.7% / 76.7% / 96.2% compression) | **F-C:** *Brutal Benchmark Data Slam* (28s) | **F-C:** *39 ms Local Recall Timer* (13s loop) | Draft Console.dev & TLDR pitches |
| **16** | W3 | **X/Threads:** Local secret redaction + E2EE sync story | **LI:** Plain-English zero-knowledge security | **F-E:** *Oops, I Pasted an API Key* (27s) | **F-E:** *Unreadable Cloud Ciphertext* (14s loop) | Finalize PH listing + 12:01 AM PT schedule |
| **17** | W3 | **LAUNCH DAY:** Pinned PH launch thread + hourly updates | **LI + Threads:** Honest Maker story & critique invite | **F-A/C:** *Product Hunt Launch Trailer* (32s) | **F-F:** *"We're live on Product Hunt!"* (14s loop) | **🚀 PRODUCT HUNT LAUNCH DAY** |
| **18** | W3 | **X/Threads:** Top 3 blunt questions from PH + answers | **LI:** What launching taught us in 24h | **F-C:** *100% Safe Abstention (30/30)* (25s) | **F-F:** *"An AI that admits 'I don't know.'"* (14s loop) | Submit DevHunt + Console/TLDR/Pointer |
| **19** | W3 | **X/Threads:** Clean uninstalls & zero ghost devices | **IG Static:** 1-click Revoke flow | **F-E:** *Lost Laptop? One Click Revoke.* (22s) | **F-F:** *"Clean exits build trust."* (13s loop) | Submit This Week in Rust + `r/rust` |
| **20** | W3 | **X/Threads Poll:** Favorite open-weight Dream model? | **LI:** 7 Workers AI models with zero token shock | **F-C:** *7 Open-Weight Models Showcase* (26s) | **F-F:** *"Pick the model, same fair price."* (14s loop) | Send Bytes & Changelog pitches |
| **21** | W3 | **X/Threads:** Honest PH launch numbers retrospective | **IG Carousel:** "Launch Week: Real Numbers" | **F-C:** *Launch Week Funnel Recap* (24s) | **F-F:** *"What worked (and what flopped)."* (15s loop) | Audit `/app/analytics` UX friction & UTMs |
| **22** | W4 | **X Thread:** LoCoMo `61.7% → 76.7%` (+15 pts) breakdown | **LI:** Why dated memories beat raw logs | **F-C:** *+15 Points with Dreaming* (27s) | **F-F:** *"Dates jump +35.5 pts."* (13s loop) | **Show HN: Vigill** (8–10 AM PT) |
| **23** | W4 | **X/Threads:** Calmly answering best Show HN skepticism | **LI:** Trade-offs we chose on purpose | **F-B:** *Skeptical Engineer Q&A* (25s) | **F-A:** *3-Command Handoff Remix* (14s loop) | Post in `r/LocalLLaMA` |
| **24** | W4 | **X/Threads:** Using `/llms.txt` + clean RSS feeds | **IG Static:** "1 Workday with Vigill" | **F-D:** *Morning-to-Night Context Flow* (25s) | **F-F:** *"Zero cold starts all day."* (13s loop) | One gentle follow-up to Console/TLDR |
| **25** | W4 | **X/Threads:** Early user workflow spotlight (with permission) | **IG Carousel:** "Real Multi-Tool Stacks" | **F-A:** *User Workflow Story* (24s) | **F-F:** *"How builders chain 3 tools."* (14s loop) | Value-first post in `r/programming` |
| **26** | W4 | **X Thread:** 4-point privacy checklist for AI memory | **IG Carousel:** "Ask This Before Uploading Context" | **F-E:** *Can Your Vendor Read Your Code?* (25s) | **F-F:** *"Zero-knowledge or stay local."* (13s loop) | Rule-compliant awesome-list PRs |
| **27** | W4 | **X/Threads:** Progressive recall vs 100k token dumps | **LI:** Smaller prompts, sharper agents | **F-D:** *`vigill brief` Small-Map Tour* (24s) | **F-C:** *Tiny Context. Big Signal.* (13s loop) | Wave 2 niche YouTuber/newsletter notes |
| **28** | W4 | **X/Threads Poll:** Next 30-day roadmap vote | **IG Story/Post:** Vote on next tutorial | **F-B:** *What We're Building Next* (24s) | **F-F:** *"Help pick v0.6's #1 feature."* (13s loop) | Collect 3 short user testimonials |
| **29** | W4 | **X/Threads:** Biggest surprise metric & miss of Month 1 | **LI:** Solo dev-tool marketing lessons | **F-C:** *30-Day Real Analytics Reveal* (26s) | **F-F:** *"Top video hook re-cut."* (14s loop) | Thank-you notes to editors & supporters |
| **30** | W4 | **X/Threads:** Day 30 wrap + Starter `$0` invite | **IG Carousel:** "Start Free in 60 Seconds" | **F-A/C:** *30-Day Campaign Finale Montage* (30s) | **F-F:** *"Still repeating yourself? Stop."* (13s loop) | Publish 30-day retro blog + lock Month 2 |

---

## 3. 12 Core Flagship Reels Scripts (15–45s)

*Format spec:* **9:16 vertical (`1080×1920`)**, exact production WebGL **Dot-Matrix & Tri-Plane GPU ASCII shaders** (`marketing/studio/shaderBackdrop.mjs`), self-hosted `Plus Jakarta Sans` + `JetBrains Mono`, `-14 LUFS` `edge-tts` narration with layered tactile SFX, exported as `H.264 High@L4.1`, `bt709`, `avc1`, `AAC-LC 48kHz stereo`, `+faststart`.

---

### Reel #1 — Context Rot / AI Amnesia *(28s · Day 1)*
- **Hook (0–2s):** *"Your AI assistant has amnesia every time you switch tools."*
- **On-Screen Overlay Text:**
  - `0–2s`: **AI coding in 2026:**
  - `2–9s`: `Claude Code` → forget → `Cursor` → forget → `Codex`
  - `9–18s`: **Same decisions. Same constraints. 5× a day.**
  - `18–25s`: **One private memory. All 6 tools.**
  - `25–28s`: `vigill.dev` · Free Starter (1 local device, 100 memories)
- **Terminal / Screen Shot List:**
  - `0–2s`: Fast cut of 3 tabs closing (`Claude Code`, `Cursor`, `Codex`)
  - `2–9s`: Blank chat prompt blinking; quick typing *"No, we already tried that..."*
  - `9–18s`: Split screen showing messy pasted handoff notes going stale
  - `18–25s`: Terminal runs `vigill brief` — crisp summary loads instantly
  - `25–28s`: End card: `vigill.dev` + `curl -fsSL https://vigill.dev/install.sh | sh`
- **Voiceover / Subtitle Script:**
  > "Your AI assistant has amnesia every time you switch tools. You plan in Claude Code, refactor in Cursor, run tests in Codex — and explain the exact same decisions five times a day. Vigill fixes that quietly. One lightweight local memory shared across all six tools, saved as plain Markdown notes on your laptop. Start free on one local device with a free Vigill account at vigill.dev."
- **Caption:** Planning in Claude Code, editing in Cursor, testing in Codex — why do we keep re-explaining yesterday's decisions? Built **Vigill** so one private memory quietly follows you across every tool. Free Starter account covers 1 local device and up to 100 active memories. Link in bio (`vigill.dev`).
- **Hashtags:** `#aicoding #claudecode #cursor #codex #devtools #localfirst #softwareengineering #indiehackers`
- **CTA Link:** `https://vigill.dev/blog/building-vigill-from-context-rot-to-one-memory?utm_source=instagram&utm_medium=reel&utm_campaign=launch-30d&utm_content=reel-01-amnesia`

---

### Reel #2 — Claude Code → Cursor → Codex Mid-Task Handoff *(32s · Day 9)*
- **Hook (0–2s):** *"Hit a rate limit mid-task? Watch this handoff."*
- **On-Screen Overlay Text:**
  - `0–2s`: **Mid-task rate limit. Zero lost context.**
  - `2–10s`: `1. Plan in Claude Code`
  - `10–19s`: `2. Switch to Cursor — it already knows`
  - `19–27s`: `3. Verify in Codex — same objective`
  - `27–32s`: **6 tools. 1 memory.** `vigill.dev`
- **Terminal / Screen Shot List:**
  - `0–2s`: Mock rate-limit banner flash
  - `2–10s`: Claude Code terminal saves a decision on webhook retries
  - `10–19s`: Cursor opens, queries `vigill recall "webhook retry policy"`, instantly surfaces the exact decision
  - `19–27s`: Codex runs `vigill brief`, picks up current objective seamlessly
  - `27–32s`: Clean badge grid: Claude Code · Cursor · Codex · Antigravity · Windsurf · OpenCode
- **Voiceover / Subtitle Script:**
  > "Hit a rate limit mid-task? Watch this handoff. I make a decision in Claude Code, switch straight into Cursor, and it already knows the exact retry policy we agreed on. Then Codex picks up the test run with the same objective — no copy-pasting giant chat transcripts. One small shared memory across all six AI coding tools. Try it free at vigill.dev."
- **Caption:** Different models shine at different jobs — switching mid-task shouldn't wipe out your afternoon. Vigill keeps your objective, verified decisions, and dead ends ready across Claude Code, Cursor, Codex, Antigravity, Windsurf, and OpenCode.
- **Hashtags:** `#claudecode #cursor #codex #aiworkflow #programming #developer #codingtips #vigill`
- **CTA Link:** `https://vigill.dev/blog/switch-mid-task?utm_source=instagram&utm_medium=reel&utm_campaign=launch-30d&utm_content=reel-02-handoff`

---

### Reel #3 — Dead-End Memory (Stop Repeating Failed Fixes) *(26s · Day 11)*
- **Hook (0–2s):** *"The #1 way AI wastes your afternoon..."*
- **On-Screen Overlay Text:**
  - `0–2s`: **Worst AI coding loop:**
  - `2–9s`: `Try fix A → breaks` → **1 hour later** → *"Try fix A!"*
  - `9–18s`: **Save it once to `dead-ends/`**
  - `18–26s`: **Never repeat a failed fix again.** `vigill.dev`
- **Terminal / Screen Shot List:**
  - `0–2s`: Quick zoom on AI chat enthusiastically suggesting an already-failed approach
  - `2–9s`: Red X overlay over duplicate suggestion
  - `9–18s`: Terminal runs `vigill dead-end --attempt "..." --evidence "..."`
  - `18–26s`: Fresh session shows warning/note from `dead-ends/` steering cleanly around the bad idea
- **Voiceover / Subtitle Script:**
  > "The number one way AI wastes your afternoon isn't bad syntax — it's cheerfully suggesting a fix that already broke an hour ago. Vigill saves failed attempts into a dedicated dead-ends folder with your evidence attached. So the next time any AI tool opens your project, it skips the trap and moves forward. Free at vigill.dev."
- **Caption:** Remembering what *worked* is nice. Remembering what *already failed* saves hours every week. Vigill keeps a clean `dead-ends/` folder across all your AI coding tools.
- **Hashtags:** `#debugging #aicoding #softwaredeveloper #productivity #devtools #codinglife #buildinpublic`
- **CTA Link:** `https://vigill.dev/blog/why-ai-forgets?utm_source=instagram&utm_medium=reel&utm_campaign=launch-30d&utm_content=reel-03-deadends`

---

### Reel #4 — Obsidian & VS Code Friendly Plain Markdown Notes *(27s · Day 10)*
- **Hook (0–2s):** *"Your AI memory shouldn't live in a black box."*
- **On-Screen Overlay Text:**
  - `0–2s`: **Stop trusting black-box AI memory.**
  - `2–10s`: **Open it in Obsidian or VS Code.**
  - `10–19s`: `decisions/` · `facts/` · `preferences/` · `dead-ends/`
  - `19–27s`: **Edit a line. Pin a rule. Own your notes.**
- **Terminal / Screen Shot List:**
  - `0–2s`: Split reveal opening `~/.vigill/brain/` directly in Obsidian
  - `2–10s`: Click through clean folder sidebar (`decisions/`, `dead-ends/`, `facts/`, `preferences/`, `procedures/`, `milestones/`)
  - `10–19s`: Smooth scroll showing readable YAML frontmatter + plain Markdown body + `pinned: true`
  - `19–27s`: Edit a line, save in VS Code — file stays clean and yours forever
- **Voiceover / Subtitle Script:**
  > "Your AI memory shouldn't live in a black box. Vigill stores everything as plain, readable Markdown files right on your laptop. Open them in Obsidian or VS Code, browse clear folders like decisions and dead ends, edit a line, or pin a rule so automatic cleanup never touches it. Plain files you actually own. Check out vigill.dev."
- **Caption:** If you can't open, edit, or back up your AI's memory in 5 seconds, it's hard to trust. Vigill uses clean Markdown folders built to feel right at home in Obsidian and VS Code.
- **Hashtags:** `#obsidian #markdown #vscode #localfirst #pkm #aicoding #devtools #notetaking`
- **CTA Link:** `https://vigill.dev/blog/why-plain-markdown-files-beat-heavy-memory-servers?utm_source=instagram&utm_medium=reel&utm_campaign=launch-30d&utm_content=reel-04-obsidian`

---

### Reel #5 — Zero-Knowledge Sync & Automatic Secret Redaction *(33s · Day 16)*
- **Hook (0–2s):** *"Accidentally paste an API key into an AI chat?"*
- **On-Screen Overlay Text:**
  - `0–2s`: **Wait — what if a token slips in?**
  - `2–11s`: `1. Redacted on your laptop first`
  - `11–21s`: `2. Encrypted before leaving your device`
  - `21–29s`: `3. Post-quantum ready E2EE sync`
  - `29–33s`: **Even we can't read your notes.**
- **Terminal / Screen Shot List:**
  - `0–2s`: Mock fake key string (`sk-demo-not-real-123456`) typed in terminal
  - `2–11s`: Saved `.md` preview clearly shows `[REDACTED]` instead of the fake key
  - `11–21s`: Simple animated lock icon moving from Laptop A → Encrypted Cloud Relay → Laptop B
  - `21–29s`: Cloud view showing opaque locked entries (unreadable)
  - `29–33s`: Clean end card: `vigill.dev/blog` security story
- **Voiceover / Subtitle Script:**
  > "Accidentally paste an API key into a terminal session? Vigill scrubs secrets on your laptop before a note is even saved. And when you sync across your work laptop and home desktop, every file is locked with post-quantum ready end-to-end encryption before it leaves your device. Our cloud only stores unreadable ciphertext — even we cannot browse, search, or train on your memories."
- **Caption:** Coding memory holds your most valuable context. That's why secret redaction happens locally first and sync is end-to-end encrypted before leaving your laptop. Plain-English deep dive on our blog (`vigill.dev/blog`).
- **Hashtags:** `#cybersecurity #privacy #encryption #localfirst #devtools #aicoding #zeroKnowledge #developer`
- **CTA Link:** `https://vigill.dev/blog/designing-zero-knowledge-sync-for-coding-memory?utm_source=instagram&utm_medium=reel&utm_campaign=launch-30d&utm_content=reel-05-security`

---

### Reel #6 — 1-Command `vigill setup` *(24s · Day 8)*
- **Hook (0–2s):** *"No containers. No database setup. Watch this."*
- **On-Screen Overlay Text:**
  - `0–2s`: **Connecting 6 AI tools in < 1 minute:**
  - `2–8s`: `1. Install one fast binary`
  - `8–17s`: `2. Run vigill setup`
  - `17–24s`: **Done. Go back to coding.** `vigill.dev`
- **Terminal / Screen Shot List:**
  - `0–2s`: Clean empty terminal
  - `2–8s`: Paste `curl -fsSL https://vigill.dev/install.sh | sh` (fast progress)
  - `8–17s`: Run `vigill setup` — checkmarks fly past: tools detected → account sync optional → background watcher ready
  - `17–24s`: Side note badge: `macOS · Linux · WSL · Windows PowerShell`
- **Voiceover / Subtitle Script:**
  > "No containers, no database config, no API keys to babysit. Install one lightweight binary, run `vigill setup`, and connect Claude Code, Cursor, Codex, Antigravity, Windsurf, and OpenCode in one guided step. Works on macOS, Linux, WSL, and Windows PowerShell. Start free at vigill.dev."
- **Caption:** A memory tool shouldn't take an entire weekend of YAML and containers to try. One install command + `vigill setup` connects all 6 AI coding tools in under a minute.
- **Hashtags:** `#cli #devtools #productivity #programming #macos #linux #windows #aicoding`
- **CTA Link:** `https://vigill.dev/docs?utm_source=instagram&utm_medium=reel&utm_campaign=launch-30d&utm_content=reel-06-setup`

---

### Reel #7 — 39 ms Local Recall & Zero LLM Calls vs Heavy Containers *(29s · Day 15)*
- **Hook (0–2s):** *"39 milliseconds locally. Zero LLM calls on save."*
- **On-Screen Overlay Text:**
  - `0–2s`: **Do you really need a container stack?**
  - `2–10s`: **Median recall:** `39 ms` · **0 LLM calls on save**
  - `10–19s`: **96.2%** PersonaMem-32k compression · **Zero containers**
  - `19–26s`: **2,827 unseen questions tested**
  - `26–29s`: `vigill.dev/benchmarks`
- **Terminal / Screen Shot List:**
  - `0–2s`: Visual contrast: calm local-first workflow vs stack of 5 heavy server boxes
  - `2–10s`: Recall timer hitting **39 ms** in terminal with `0` LLM calls on save
  - `10–19s`: Prompt compression metric animating to **96.2%**
  - `19–26s`: Quick flash of `vigill.dev/benchmarks` live chart (`82.7%` LongMemEval-S · `76.7%` LoCoMo)
  - `26–29s`: End card: `vigill.dev/benchmarks`
- **Voiceover / Subtitle Script:**
  > "Do you really need containers and a separate database just so your coding assistant remembers yesterday? Vigill searches locally in 39 milliseconds, makes zero AI API calls when saving a note, and compresses PersonaMem-32k prompts by 96.2 percent. Across 2,827 unseen public benchmark questions, it scored 82.7% on LongMemEval and 76.7% on LoCoMo with Dreaming. Every number is live at vigill.dev/benchmarks."
- **Caption:** Heavy platforms make total sense for company-wide data lakes. For everyday coding on your laptop, we wanted fast, accurate, and zero-ops: **39 ms** local search, **0** LLM calls on save, **96.2%** prompt compression, zero containers. Full public charts at `vigill.dev/benchmarks`.
- **Hashtags:** `#benchmarks #rustlang #performance #localfirst #devtools #aicoding #softwareengineering`
- **CTA Link:** `https://vigill.dev/benchmarks?utm_source=instagram&utm_medium=reel&utm_campaign=launch-30d&utm_content=reel-07-39ms-recall`

---

### Reel #8 — 100% Safe Abstention *(28s · Day 18)*
- **Hook (0–2s):** *"The smartest AI memory knows when to say 'I don't know.'"*
- **On-Screen Overlay Text:**
  - `0–2s`: **Guessing ruins trust.**
  - `2–11s`: `30 / 30` unanswerable questions caught
  - `11–20s`: **100% safe abstention** on LongMemEval-S
  - `20–28s`: **97.8% trick-safe** on LoCoMo
- **Terminal / Screen Shot List:**
  - `0–2s`: Prompt asks about a decision that was never made
  - `2–11s`: Clean score bar fills `30 / 30` (`100%`)
  - `11–20s`: Quick view of `vigill.dev/benchmarks` abstention card
  - `20–28s`: LoCoMo false-premise line (`131 / 134` = `97.8%`) + end card
- **Voiceover / Subtitle Script:**
  > "The smartest AI memory knows when to say 'I don't know.' Remembering the right decision is only half the job — inventing a confident answer from last month breaks trust immediately. On LongMemEval, Vigill caught 30 out of 30 unanswerable questions with 100% safe abstention, and stayed 97.8% trick-safe on LoCoMo false-premise prompts. See all public numbers at vigill.dev/benchmarks."
- **Caption:** An AI that invents last month's decision is worse than one that asks. That's why we publish our abstention and false-premise numbers right alongside recall accuracy at `vigill.dev/benchmarks`.
- **Hashtags:** `#ai #benchmarks #llm #hallucination #devtools #aicoding #engineering`
- **CTA Link:** `https://vigill.dev/benchmarks?utm_source=instagram&utm_medium=reel&utm_campaign=launch-30d&utm_content=reel-08-abstention`

---

### Reel #9 — Pricing Fairness (All 7 Open-Weight Models Equally) *(30s · Day 20)*
- **Hook (0–2s):** *"Hate when apps lock the good models behind the top tier?"*
- **On-Screen Overlay Text:**
  - `0–2s`: **Simple, honest pricing:**
  - `2–9s`: **Starter `$0`** · 1 local device · 100 active memories
  - `9–17s`: **Pro `$15/mo`** (`$12` yr) · Unlimited memories · E2EE sync (25 devices) · 400 Dream runs
  - `17–24s`: **Plus `$25/mo`** (`$20` yr) · Unlimited devices & memories · 2,000 runs
  - `24–30s`: **All 7 open-weight models on Pro & Plus.**
- **Terminal / Screen Shot List:**
  - `0–2s`: Clean animated pricing cards from `vigill.dev/pricing`
  - `2–9s`: Highlight Starter `$0` badge: `1 local device · 100 active memories`
  - `9–17s`: Highlight Pro `$15/mo` (`$12/mo` billed yearly)
  - `17–24s`: Highlight Plus `$25/mo` (`$20/mo` billed yearly)
  - `24–30s`: Fast chip scroll of all 7 models: `Llama 3.3 70B · Gemma 4 26B · GPT-OSS 120B · Qwen 2.5 Coder 32B · GLM-4.7 Flash · Llama 4 Scout 17B · GPT-OSS 20B`
- **Voiceover / Subtitle Script:**
  > "Hate when apps lock the good AI models behind the most expensive plan? We kept Vigill pricing dead simple. Free Starter requires a free account with no credit card and gives you 1 local device with up to 100 active memory files. Pro is $15 a month, or $12 yearly, with unlimited memories, post-quantum E2EE sync across 25 devices, and 400 Dream runs. Plus is $25, or $20 yearly, with unlimited devices and 2,000 runs. Both Pro and Plus include all seven open-weight Cloudflare Workers AI models equally. Check vigill.dev/pricing."
- **Caption:** No gating open-weight models behind the highest tier. Starter ($0, free account) covers 1 local device and 100 active memories (read/edit forever). Pro ($15/mo) and Plus ($25/mo) unlock unlimited memories, post-quantum E2EE sync, and all 7 Cloudflare Workers AI models equally (`vigill.dev/pricing`).
- **Hashtags:** `#saas #indiehacker #pricing #openweight #cloudflare #devtools #aicoding`
- **CTA Link:** `https://vigill.dev/pricing?utm_source=instagram&utm_medium=reel&utm_campaign=launch-30d&utm_content=reel-09-pricing`

---

### Reel #10 — Founder Build-in-Public Story *(38s · Day 4)*
- **Hook (0–2s):** *"I built this because I kept repeating myself 5 times a day."*
- **On-Screen Overlay Text:**
  - `0–2s`: **Why I built vigill.dev**
  - `2–12s`: **Manual handoff notes went stale by morning.**
  - `12–24s`: **3 rules I refused to break:** plain files · 39 ms zero-ops recall · zero-knowledge sync
  - `24–34s`: **Today: v0.5.0 is live across 6 AI tools.**
  - `34–38s`: **Follow the build → `vigill.dev/blog`**
- **Terminal / Screen Shot List:**
  - `0–2s`: Talking-head OR clean desk/laptop B-roll with terminal glowing
  - `2–12s`: Old messy `HANDOFF.md` screenshot fading away
  - `12–24s`: Three quick cards: `1. Readable Markdown` · `2. 39 ms local recall (0 containers)` · `3. Encrypted before sync`
  - `24–34s`: Scroll through live `vigill.dev/blog` (`Building Vigill #1`)
  - `34–38s`: Friendly end card inviting feedback
- **Voiceover / Subtitle Script:**
  > "I built Vigill because I kept explaining the same architecture decisions five times a day across Claude Code, Cursor, and Codex. I tried manual handoff Markdown files, and they went stale by the next morning. So I set three rules: keep notes as plain Markdown you can edit in Obsidian, search locally in 39 milliseconds with zero local servers, and encrypt everything on your laptop before syncing. Today v0.5.0 is live, and I'm sharing the whole journey in the open at vigill.dev/blog."
- **Caption:** Honest founder note: Vigill started as a small fix for my own daily context loss. Three rules shaped every choice since — plain readable files, 39 ms zero-ops recall, and zero-knowledge sync. Read *Building Vigill #1* on the blog (`vigill.dev/blog`).
- **Hashtags:** `#buildinpublic #indiehackers #founder #solodev #devtools #aicoding #startup`
- **CTA Link:** `https://vigill.dev/blog/building-vigill-from-context-rot-to-one-memory?utm_source=instagram&utm_medium=reel&utm_campaign=launch-30d&utm_content=reel-10-founder`

---

### Reel #11 — Instant Laptop / Devbox Revoke *(23s · Day 19)*
- **Hook (0–2s):** *"Lost a laptop or done with a temp devbox? One click."*
- **On-Screen Overlay Text:**
  - `0–2s`: **Clean device control.**
  - `2–10s`: **Click `Revoke` in your Devices page**
  - `10–18s`: **Or run `vigill uninstall`**
  - `18–23s`: **Zero ghost devices. Slot freed instantly.**
- **Terminal / Screen Shot List:**
  - `0–2s`: Devices page showing clean list (`MacBook Pro`, `Cloud Devbox`)
  - `2–10s`: Cursor clicks `Revoke` on `Cloud Devbox` — row clears cleanly
  - `10–18s`: Terminal shows `vigill uninstall --dry-run` previewing exact cleanup
  - `18–23s`: End card: `Peace of mind included on Starter ($0)`
- **Voiceover / Subtitle Script:**
  > "Lost a laptop or finished with a temporary cloud devbox? Open your Devices page and click Revoke — or run `vigill uninstall` right on the machine. It cleans up local state and frees your device slot immediately so dead machines never clutter your quota. Simple, respectful device control on every plan at vigill.dev."
- **Caption:** Good developer tools are just as clean to remove as they are to install. Revoke lost laptops in one click, or run `vigill uninstall` to free the slot immediately.
- **Hashtags:** `#security #devtools #privacy #clouddev #developerlife #programming #vigill`
- **CTA Link:** `https://vigill.dev/docs?utm_source=instagram&utm_medium=reel&utm_campaign=launch-30d&utm_content=reel-11-revoke`

---

### Reel #12 — Product Hunt Launch Trailer *(35s · Day 17)*
- **Hook (0–2s):** *"Today we're launching Vigill on Product Hunt."*
- **On-Screen Overlay Text:**
  - `0–2s`: **🚀 Live on Product Hunt today!**
  - `2–9s`: **One private memory. All 6 AI coding tools.**
  - `9–17s`: **Plain Markdown · Obsidian friendly · 39 ms recall**
  - `17–25s`: **82.7% LongMemEval · 100% safe abstention**
  - `25–31s`: **Starter `$0` (free account) · 1 local device · 100 active memories**
  - `31–35s`: **Come roast it & share feedback → link in bio**
- **Terminal / Screen Shot List:**
  - `0–2s`: Crisp title reveal: `Vigill — Live on Product Hunt`
  - `2–9s`: Rapid montage: Claude Code → Cursor → Codex → Antigravity → Windsurf → OpenCode
  - `9–17s`: Quick cut of Obsidian folder view + `39 ms recall` / `0 LLM calls` badge
  - `17–25s`: Flash of `vigill.dev/benchmarks` key cards
  - `25–31s`: Flash of `Starter $0` / `Pro $15` / `Plus $25` with all 7 open-weight models
  - `31–35s`: PH launch badge + `vigill.dev`
- **Voiceover / Subtitle Script:**
  > "Today we're launching Vigill on Product Hunt. It's one private, local-first memory shared across Claude Code, Cursor, Codex, Antigravity, Windsurf, and OpenCode. Plain Markdown notes you can open in Obsidian, 39 millisecond local search with zero containers, and 82.7% on LongMemEval with 100% safe abstention. Start free on Starter (free account, 1 local device, 100 memories) or upgrade to Pro for unlimited memories and E2EE sync. Stop by Product Hunt today, try it, and tell us honestly what we should improve."
- **Caption:** We're live on Product Hunt today! Built Vigill so developers can hop freely between AI coding tools without losing yesterday's context. Drop by the launch page, try `vigill setup`, and leave your honest feedback (even the blunt critiques — especially those). Link in bio!
- **Hashtags:** `#producthunt #launchday #aicoding #devtools #claudecode #cursor #codex #buildinpublic`
- **CTA Link:** `https://vigill.dev/?utm_source=instagram&utm_medium=reel&utm_campaign=launch-30d&utm_content=reel-12-ph-launch`

---

## 4. Complete Product Hunt Launch Kit

### Listing Metadata
- **Product Name:** `Vigill`
- **Tagline (57 / 60 chars):** `One private memory shared across all your AI coding tools`
- **Short Description (227 / 260 chars):** `Stop repeating yourself across Claude Code, Cursor, Codex, Antigravity, Windsurf, and OpenCode. Vigill keeps plain Markdown notes on your laptop (39 ms search, 0 LLM calls on save), redacts secrets locally, and syncs with E2EE.`
- **Website Link:** `https://vigill.dev/?utm_source=producthunt&utm_medium=launch&utm_campaign=launch-30d&utm_content=d17-listing`
- **3 Topics:** `Developer Tools`, `Artificial Intelligence`, `Productivity`
- **Pricing Tag:** `Free Options` (Starter `$0` forever)
- **Open-Source / Links to include in PH Gallery Footer:**
  - Benchmarks: `https://vigill.dev/benchmarks`
  - Docs: `https://vigill.dev/docs`
  - Blog / RSS: `https://vigill.dev/blog` (`https://vigill.dev/rss.xml`)

### Full Maker First Comment (Ready to Paste)

> Hey Product Hunt! 👋
>
> I'm the maker of **Vigill** (`vigill.dev`).
>
> Like a lot of developers here, I stopped relying on a single AI coding tool months ago. I plan architecture in Claude Code, refactor UI in Cursor, run tests in Codex, and debug edge cases in Antigravity or Windsurf.
>
> The models got much smarter — yet every time I switched tools (or moved from my work laptop to another machine), my assistant woke up with amnesia. Worse, a fresh session didn't know what had already failed an hour ago, so it cheerfully suggested the exact dead end we'd just ruled out.
>
> **So I built Vigill around three simple rules:**
> 1. **Plain Markdown files you actually own** — Organized into clean folders (`decisions/`, `dead-ends/`, `facts/`, `preferences/`, `procedures/`, `milestones/`) that open directly in Obsidian or VS Code. Edit any note, pin important rules so background cleanup never touches them.
> 2. **Fast & zero-ops locally** — 39 ms median local search, 9-language AST code-anchoring, zero containers or database servers to run, and zero AI API calls when saving a note.
> 3. **Private by default** — Secrets are redacted on your laptop *before* saving. Optional cloud sync locks every file client-side with post-quantum ready end-to-end encryption — even we can't browse, search, or train on your memories.
>
> **Public benchmarks (no cherry-picked screenshots):**
> Across 2,827 unseen questions from four public suites, Vigill hit **82.7%** on LongMemEval-S (**100%** safe abstention — 30/30 unanswerable caught) and **76.7%** on LoCoMo with Dreaming (**+15.0 pts** over raw notes, **97.8%** trick-safe). You can inspect every chart at `vigill.dev/benchmarks`.
>
> **Simple, fair pricing:**
> - **Starter (`$0` forever):** 1 local device (no cloud sync), up to **100 active memory files**, all 6 tools + Obsidian.
> - **Pro (`$15/mo`, `$12/mo` yearly):** Unlimited memories, post-quantum E2EE sync across up to **25 active devices** + 400 Managed Cloud Dreaming runs/mo.
> - **Plus (`$25/mo`, `$20/mo` yearly):** **Unlimited devices & memories** + 2,000 Managed Cloud Dreaming runs/mo.
> - All **7 open-weight Cloudflare Workers AI models** (`Llama 3.3 70B`, `Gemma 4 26B`, `GPT-OSS 120B`, `Qwen 2.5 Coder 32B`, `GLM-4.7 Flash`, `Llama 4 Scout 17B`, `GPT-OSS 20B`) are included equally on both Pro and Plus.
>
> **Try it in under a minute:**
> ```bash
> curl -fsSL https://vigill.dev/install.sh | sh && vigill setup
> ```
> *(Windows PowerShell: `irm https://vigill.dev/install.ps1 | iex`)*
>
> I'd genuinely love your candid feedback — especially where multi-tool handoffs still break in your workflow, what feels confusing during setup, or which tool you want guided support for next. I'll be hanging out here all day replying to every comment!

### 5 Gallery Slide Specs (`1270×760 px`, PNG, crisp dark/warm contrast)

| Slide | Headline | Subcopy | Visual Composition | Alt Text |
| :--- | :--- | :--- | :--- | :--- |
| **1. Hero** | *One private memory for all 6 AI coding tools.* | `Claude Code · Cursor · Codex · Antigravity · Windsurf · OpenCode` | Clean central Vigill emblem connected to 6 tool chips + terminal line `vigill setup` + badge `Starter $0 · 39 ms local recall` | Vigill connects six AI coding tools through one private local-first memory |
| **2. Obsidian-Friendly Notes** | *Plain Markdown files you can open and trust.* | *Browse folders, edit any line, pin rules — zero black boxes.* | High-res screenshot of `~/.vigill/brain/` opened in Obsidian/VS Code showing `decisions/`, `dead-ends/`, `facts/`, `pinned: true` | Plain Markdown notes organized into folders inside Obsidian and VS Code |
| **3. Mid-Task Handoff** | *Switch tools mid-task without losing momentum.* | *Decisions, goals, and dead ends follow you automatically.* | Left→Right flow graphic showing `Claude Code` (decision saved) → `Cursor` (`vigill recall` hit) → `Codex` (`vigill brief` continues) | Mid-task handoff between Claude Code, Cursor, and Codex using Vigill |
| **4. Benchmarks & Speed** | *82.7% LongMemEval. 100% safe abstention. 39 ms recall.* | *2,827 unseen questions across 4 public suites · 96.2% prompt compression.* | Clean bar chart of `LongMemEval-S 82.7%`, `Abstention 100%`, `LoCoMo Dreaming 76.7% (+15 pts)`, `PersonaMem Compression 96.2%` | Vigill public benchmark charts showing 82.7 percent LongMemEval and 100 percent safe abstention |
| **5. Privacy & Fair Pricing** | *Encrypted on your laptop. Simple three-tier pricing.* | `Starter $0 (1 local device, 100 memories) · Pro $15 (25 devices, unlimited) · Plus $25 (unlimited) · All 7 open-weight models` | Top strip: Secret redaction → client-side E2EE → 1-click Revoke. Bottom strip: 3 clean pricing cards | Vigill zero-knowledge sync flow and simple three-tier pricing |

### 60-Second Demo Video Script (YouTube unlisted / MP4 upload for PH)

| Timestamp | Visual | On-Screen Label | Voiceover |
| :--- | :--- | :--- | :--- |
| `0:00–0:07` | Fast split screen: 3 AI chats forgetting the same decision | `Every tool starts blank.` | "Most developers use three or four AI coding tools — and waste time repeating yesterday's decisions every single time they switch." |
| `0:07–0:16` | Terminal runs `curl ...install.sh \| sh` → `vigill setup` | `1 binary · 0 containers` | "Vigill installs as one lightweight binary with zero containers. Run `vigill setup` to connect Claude Code, Cursor, Codex, Antigravity, Windsurf, and OpenCode." |
| `0:16–0:28` | Live handoff: decision + dead end saved in Claude Code → surfaced immediately in Cursor via `vigill recall` | `Mid-task handoff` | "Save a decision or dead end in one tool. Switch to Cursor or Codex mid-task, and it immediately knows what worked — and what already failed." |
| `0:28–0:39` | Open `~/.vigill/brain/` in Obsidian; edit a line; point at `pinned: true` | `Plain Markdown · Obsidian friendly` | "Everything lives as plain Markdown notes you can read, edit, or pin in Obsidian or VS Code. No black box, and automatic cleanup leaves pinned rules alone." |
| `0:39–0:49` | Show fake secret getting redacted + lock diagram + `Revoke` button | `Redacted locally · E2EE sync` | "Secrets are masked before saving. Optional sync locks every file on your laptop with post-quantum ready encryption, and you can revoke lost devices in one click." |
| `0:49–0:60` | Quick cut to `vigill.dev/benchmarks` cards (`82.7%`, `100%`, `76.7%`, `39 ms`) → pricing end card | `vigill.dev · Starter $0 forever` | "Across 2,827 public benchmark questions: 82.7% LongMemEval, 100% safe abstention, 39 millisecond local search with zero LLM calls on save. Try Starter free forever at vigill.dev." |

### Launch-Day Hour-by-Hour Checklist (Day 17)

#### Pre-Launch (T-7 to T-1)
- [ ] Double-check `vigill.dev` uptime, install scripts (`install.sh` / `install.ps1`), `/pricing` checkout flow, and `/benchmarks` load time on mobile.
- [ ] Upload PH listing draft, 5 gallery slides, 60s video, and save Maker comment in notes so paste is instant.
- [ ] Schedule launch post for **12:01 AM PT**.
- [ ] Test every UTM link in Section 1.
- [ ] Prepare honest, non-pushy notification message for beta testers (*"We're live — would love your honest critique if you have a minute"* — never ask for upvotes explicitly).

#### Launch Day (Pacific Time)
| Time (PT) | Action |
| :--- | :--- |
| **12:01 AM** | Confirm PH listing went live cleanly; immediately post **Maker First Comment**; pin link in X/Threads bio. |
| **12:15 AM** | Post launch announcement on **X** (video + link to PH) and verify OG preview renders crisply. |
| **12:30 AM** | Monitor first incoming signups & Worker logs for any 4xx/5xx errors or install snags. |
| **6:00 AM** | Reply to every overnight PH comment thoughtfully. Share **Threads** Maker note. |
| **7:30 AM** | Publish **LinkedIn** launch story + **Instagram Reel #12** (`PH Launch Trailer`) + Story link sticker. |
| **9:00 AM** | US morning wave: Send brief personal updates to beta testers / supporter list (*"We went live today — honest feedback welcome"*). |
| **11:00 AM** | Check top PH feedback themes; ship quick docs/copy polish immediately if anyone hits confusion during `vigill setup`. |
| **1:00 PM** | Post mid-day transparent update on X/Stories answering the #1 question received so far. |
| **3:00 PM** | Reply to every new PH comment (aim for **< 30 min** response time all afternoon). |
| **5:00 PM** | European evening / US late-afternoon check-in: monitor analytics (`install_cmd_copy` and `signup_complete` rates). |
| **7:30 PM** | Post quick gratitude update on X + Instagram Story showing real user question/reply highlights. |
| **10:30 PM** | Final Day-1 pass on all PH comments before midnight rollover. |
| **+24h (Day 18)** | Export final Day-1 stats (rank, upvotes, comments, site visitors, installs, conversions), post honest thank-you + fixes shipped, and kick off outreach wave (Section 5). |

---

## 5. Newsletter, Directory, RSS Syndication & Search Engine Outreach Program

### Master Target List

| Target | Category | Submission / Method | Best Angle | Primary Link to Share | Timing |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Console.dev** | Newsletter | `https://console.dev/submit` (email/form) | Lightweight local-first Rust CLI, zero containers, readable Markdown | `https://vigill.dev` + `/benchmarks` | Day 18 |
| **TLDR Dev / TLDR AI** | Newsletter | `https://tldr.tech/submit` / editorial email | Multi-tool memory handoff + 82.7% LongMemEval & 100% safe abstention | `/blog/lightweight-local-memory` | Day 18 |
| **This Week in Rust** | Newsletter | GitHub PR / form (`this-week-in-rust.org`) | Pure-Rust local-first memory tool + blog post on architecture choices | `https://vigill.dev/rss.xml` | Day 19 |
| **Pointer** | Newsletter | `pointer.io` editorial contact | Essay angle: why plain Markdown beats heavy memory servers | `/blog/why-plain-markdown-files-beat-heavy-memory-servers` | Day 18 |
| **Bytes** | Newsletter | `bytes.dev` tip line / email | Short, witty angle: fixing "AI coding tool amnesia" across 6 tools | `https://vigill.dev` | Day 20 |
| **Changelog** | Newsletter / News | `changelog.com/news/submit` | Open founder story + public benchmark transparency + local-first privacy | `https://vigill.dev/rss.xml` | Day 20 |
| **daily.dev** | Aggregator | Submit source/RSS or creator squad | RSS feed auto-syncing practical AI coding guides | `https://vigill.dev/rss.xml` | Day 5 |
| **DEV.to** | Syndication | Settings → Extensions → **Publishing from RSS** (set canonical to `vigill.dev`) | Cross-post all 6 blog posts cleanly with SEO canonical preserved | `https://vigill.dev/rss.xml` | Day 3 |
| **Hashnode** | Syndication | Blog Settings → **Import / Canonical URL** (`vigill.dev/rss.xml`) | Developer audience + RSS syndication with canonical tag intact | `https://vigill.dev/rss.xml` | Day 3 |
| **Show HN** | Community | `news.ycombinator.com/submit` (Tue/Wed ~8–10 AM PT) | Humble technical build + published 2,827-question benchmarks + trade-offs | `https://vigill.dev/benchmarks` | Day 22 |
| **DevHunt** | Directory | `devhunt.org` submission | Weekly developer-tool launch (great secondary wave after PH) | `https://vigill.dev` | Day 18 |
| **r/programming** | Reddit | Link post only with deep technical blog/benchmark article | Honest benchmarks + local-first trade-offs (zero sales pitch) | `/blog/lightweight-local-memory` | Day 25 |
| **r/LocalLLaMA** | Reddit | Text post sharing numbers + open-weight models | 82.7% LongMemEval + 100% safe abstention + 7 open-weight Dream models | `https://vigill.dev/benchmarks` | Day 23 |
| **r/cursor** | Reddit | Helpful workflow post (check sub rules first) | Mid-task handoff between Cursor, Claude Code & Codex | `/blog/switch-mid-task` | Day 9 |
| **r/ClaudeAI** | Reddit | Helpful workflow discussion (check sub rules first) | Stopping repeated dead ends across long multi-session projects | `/blog/why-ai-forgets` | Day 11 |
| **r/rust** | Reddit | Technical show-and-tell (check sub rules first) | Pure-Rust local memory engine (39 ms recall, 9-language AST anchoring, 0 LLM calls on save) | `https://vigill.dev/benchmarks` | Day 19 |

### Ready-to-Send Outreach Templates

#### Template A — Developer Newsletters (`Console.dev`, `TLDR Dev/AI`, `Pointer`, `Bytes`)
> **Subject:** Vigill — Local-first Markdown memory for AI coding tools (82.7% LongMemEval, 39 ms recall)
>
> Hi {{FirstName}},
>
> Big fan of {{NewsletterName}} — I discover a lot of my daily dev tools there.
>
> Quick heads-up on something I just launched: **Vigill** (`https://vigill.dev`), a local-first memory shared across Claude Code, Cursor, Codex, Antigravity, Windsurf, and OpenCode. It stores plain Markdown notes you can open in Obsidian, searches locally in ~39 ms with zero local servers or LLM calls on save, masks secrets before saving, and syncs optionally with post-quantum ready E2EE.
>
> In case you'd like verifiable numbers rather than hype:
> - Public benchmarks (2,827 unseen questions, 82.7% LongMemEval-S, 100% abstention, 76.7% LoCoMo): `https://vigill.dev/benchmarks`
> - RSS feed for upcoming engineering notes: `https://vigill.dev/rss.xml`
>
> No pressure at all — just sharing in case it fits a future issue. Happy to answer any technical questions.
>
> Best,  
> {{YourName}}  
> `https://vigill.dev`

#### Template B — `This Week in Rust` Submission
> **Title:** Why plain Markdown notes on your laptop beat heavy memory servers (plus Vigill v0.5.0)
>
> Brief note for consideration in the crate/blog section: we're building **Vigill** (`https://vigill.dev`), a pure-Rust local memory plane (39 ms median local recall, 9-language AST code-anchoring, zero containers) for developers moving between AI coding tools.
> - Blog post: `https://vigill.dev/blog/why-plain-markdown-files-beat-heavy-memory-servers`
> - Benchmarks: `https://vigill.dev/benchmarks`
> - RSS feed: `https://vigill.dev/rss.xml`

#### Template C — `Changelog` News Tip
> **Subject:** Tip: Local-first Markdown memory across 6 AI coding tools (`vigill.dev`)
>
> Hi Changelog team,
>
> Sharing a quick indie dev-tool launch that fits your local-first beat: **Vigill** (`https://vigill.dev`) keeps one plain-Markdown memory shared across Claude Code, Cursor, Codex, Antigravity, Windsurf, and OpenCode — zero containers, automatic secret redaction, and published benchmarks (`https://vigill.dev/benchmarks`, 82.7% LongMemEval-S / 100% safe abstention / 39 ms local search). Ongoing write-ups live at `https://vigill.dev/rss.xml`.
>
> Thanks for all the great episodes and links!  
> {{YourName}}

#### Template D — `Show HN` Post Draft (Day 22)
> **Title:** `Show HN: Vigill – Local-first Markdown memory shared across AI coding tools`  
> **URL:** `https://vigill.dev/benchmarks`
>
> **Maker Comment:**
> Hi HN — I built Vigill because I kept switching between Claude Code, Cursor, Codex, and Antigravity and losing context (especially dead ends we'd already tried).
>
> Design choices and trade-offs:
> - Plain Markdown files organized into folders (`decisions/`, `dead-ends/`, `facts/`, `preferences/`, `procedures/`, `milestones/`) so you can inspect, edit, or pin rules directly in Obsidian or VS Code.
> - 39 ms median local search, 9-language AST code-anchoring, no local servers/containers, and zero AI API calls on save.
> - Secret redaction runs locally before storage, and optional cross-device sync is end-to-end encrypted before leaving your laptop.
> - Trade-off: if you need a broad company-wide knowledge graph across docs/tickets/chat, a full server platform fits better. Vigill stays intentionally narrow for everyday solo/small-team coding memory.
>
> Public benchmarks across 2,827 unseen questions (plus categories where we still have room to improve, like multi-hop conflict resolution) are at `https://vigill.dev/benchmarks`. Free Starter (free account, no card) covers 1 local device and up to 100 active memories; Pro unlocks unlimited memories and E2EE sync across 25 devices. Would love blunt feedback on both the tool and our eval setup.

#### Template E — Reddit Framing Guidelines
- **Never** drop identical promo copy across subreddits.
- **`r/LocalLLaMA`:** Lead with the 2,827-question eval, 100% safe abstention rate, 96.2% PersonaMem-32k prompt compression, +15.0 pts LoCoMo Dreaming gain, and equal access to all 7 open-weight Dream models (`Llama 3.3 70B`, `Gemma 4 26B`, `GPT-OSS 120B`, `Qwen 2.5 Coder 32B`, `GLM-4.7 Flash`, `Llama 4 Scout 17B`, `GPT-OSS 20B`).
- **`r/cursor` / `r/ClaudeAI`:** Lead with a real problem (mid-task rate-limit handoffs / repeated dead ends) and show concrete steps anyone can adopt even without Vigill, then mention Vigill briefly at the bottom.
- **`r/rust` / `r/programming`:** Lead with engineering trade-offs (plain Markdown vs heavyweight servers, ~40 ms local search, zero-knowledge sync design).

### Google & Search Engine Indexing Checklist

#### Google Search Console (Day 1 & Day 7)
- [ ] Add `vigill.dev` as a **Domain property** (verify via DNS TXT record).
- [ ] Submit sitemap: `https://vigill.dev/sitemap.xml`.
- [ ] Run **URL Inspection → Request Indexing** on priority pages:
  - `https://vigill.dev/`
  - `https://vigill.dev/benchmarks`
  - `https://vigill.dev/pricing`
  - `https://vigill.dev/docs`
  - `https://vigill.dev/blog`
  - Each of the 6 live blog post URLs
- [ ] Check **Pages / Indexing** weekly to confirm `0` accidental `noindex` or soft-404 errors.
- [ ] Verify canonical `<link rel="canonical">` tags on syndicated DEV.to and Hashnode articles point back to `https://vigill.dev/blog/<slug>`.
- [ ] Monitor **Core Web Vitals** (LCP, INP, CLS) and mobile usability once search impressions begin.

#### Bing Webmaster Tools & IndexNow (Day 1 & Day 18)
- [ ] Import verified property directly from Google Search Console (takes < 2 min).
- [ ] Submit `https://vigill.dev/sitemap.xml` and `https://vigill.dev/rss.xml`.
- [ ] Enable **IndexNow** (generate an IndexNow key file at site root and ping `https://api.indexnow.org/indexnow` whenever a new blog post or docs page ships — feeds Bing, DuckDuckGo, and Yandex faster).

#### RSS / Atom / AI Discovery Submission (Day 2–5)
- [ ] Verify `https://vigill.dev/rss.xml` and `https://vigill.dev/atom.xml` pass W3C Feed Validator with zero warnings.
- [ ] Add both feeds to **Feedly** and **Inoreader** (verify clean title, summary, author, and publish date).
- [ ] Submit `https://vigill.dev/rss.xml` to **daily.dev** source queue, **DEV.to** RSS auto-import (canonical checked), and **Hashnode** RSS import (canonical checked).
- [ ] Verify `https://vigill.dev/llms.txt` is reachable over HTTPS (`200 OK`, `text/plain`) and lists `/`, `/docs`, `/benchmarks`, `/pricing`, `/blog`, and `/rss.xml` accurately for AI search crawlers and assistants.

---

## 6. Free Open-Source Automation Stack, Skills & Browser Control Guide

### Browser Control Workflow (Safe Assisted Posting)

Use an agent to help draft, upload assets, fill forms, and schedule posts — while **you** always remain logged in and in control of the final Publish button.

1. **Option A — Built-in `/browser` tool** (when available in your agent harness): Start `/browser`, open tabs for X, Threads, Instagram, LinkedIn, and Product Hunt in your normal logged-in session, and ask the agent to paste draft text, attach media paths, and stop at the **Preview / Schedule** step.
2. **Option B — Attach `chrome-devtools-mcp` to your existing Chrome profile:**
   - Quit Chrome completely, then launch it with remote debugging on a loopback-only port using your existing profile (never expose port `9222` publicly):
     ```bash
     # Linux example (adjust binary path on macOS/Windows)
     google-chrome --remote-debugging-port=9222 --user-data-dir="$HOME/.config/google-chrome"
     ```
   - Point `chrome-devtools-mcp` at `http://127.0.0.1:9222` so the agent inspects and fills fields in tabs where you're **already authenticated**.
3. **Hard Safety Rules (Non-Negotiable):**
   - Never ask an agent to enter passwords, bypass login screens, handle 2FA/TOTP codes, or solve/bypass CAPTCHAs or anti-bot checks.
   - If a login prompt, 2FA gate, or CAPTCHA appears, **stop** and complete it manually in Chrome.
   - Always treat automated actions as **draft → human visual review → human clicks Publish / Schedule**.

### Free Schedulers Comparison

| Tool | Cost / License | Supported Channels | Best Use | Setup Notes |
| :--- | :--- | :--- | :--- | :--- |
| **Postiz** | Free self-hosted (**AGPL-3.0**) | X, Threads, Instagram, LinkedIn, YouTube, Bluesky, Mastodon + more | Power workflow with **native CLI, API, and MCP** integration | Self-host via Docker Compose (`gitroomhq/postiz-app`); connect your own developer app OAuth keys once, queue an entire week in one batch |
| **Meta Business Suite** | **100% Free** (official Meta tool) | Instagram Reels, Carousels, Stories, Facebook (+ **Threads** native composer) | Reliable zero-ops scheduling for IG Reels + optimal timing | Link IG creator/business account; upload 9:16 MP4s + captions/hashtags directly and schedule up to weeks ahead |
| **Buffer Free** | **Free tier** | **3 channels** (e.g., X + LinkedIn + Instagram) | Zero-ops start without Docker or server maintenance | Great for Week 1–2 if you don't want to self-host Postiz yet |

### Free Video & Terminal Demo Tools

| Tool | Best For | Install / Quick Usage |
| :--- | :--- | :--- |
| **VHS** *(Charmbracelet)* | Crisp, reproducible terminal GIFs & MP4s from declarative `.tape` files | `brew install charmbracelet/tap/vhs` (or Go/binary release) → `vhs setup-demo.tape` |
| **asciinema + agg** | Real recorded terminal sessions converted cleanly to crisp animated GIFs | `asciinema rec demo.cast` → `agg demo.cast demo.gif` |
| **FFmpeg** | Trimming, captions, audio normalization, resizing to `1080×1920` vertical Reels | Included via package manager (`apt`/`brew`/`winget`) |
| **Remotion** | Programmatic 9:16 React Reels with synced animated overlays & charts | `npx create-video@latest` (free for individuals & small teams — check current Remotion license terms for teams > 3) |

**Starter VHS `.tape` snippet (`vigill-setup.tape`) for Reel #6 & Day 8 GIF:**
```tape
Output vigill-setup.mp4
Set Shell "bash"
Set FontSize 22
Set Width 1080
Set Height 1920
Set Theme "Catppuccin Mocha"
Set Padding 48

Type "curl -fsSL https://vigill.dev/install.sh | sh"
Enter
Sleep 2s
Type "vigill setup"
Enter
Sleep 4s
Type "vigill brief"
Enter
Sleep 3s
```

**Starter FFmpeg snippet (pad any 16:9 terminal clip into crisp 9:16 Reels MP4):**
```bash
ffmpeg -i demo-raw.mp4 \
  -vf "scale=1080:-2:force_original_aspect_ratio=decrease,pad=1080:1920:(ow-iw)/2:(oh-ih)/2:color=#0b0f17" \
  -c:v libx264 -pix_fmt yuv420p -r 30 -movflags +faststart \
  reel-ready.mp4
```

### Free Agent Skills & Plugins

Drop these community skills directly into your workspace (`.agents/skills/`) or your global agent config (`~/.gemini/config/skills/` or `~/.claude/skills/`) to speed up copy iteration, technical SEO audits, and live trend research:

| Skill / Repo | Purpose | Where It Helps in This Campaign |
| :--- | :--- | :--- |
| **`coreyhaines31/marketingskills`** | Launch playbooks, positioning, copywriting, landing page CRO, email sequences | Refining Week 1–4 hooks, PH Maker comment, outreach email variants, pricing copy checks |
| **`claude-seo`** | Technical SEO audits, meta/OG checks, structured data, sitemap & canonical checks | Verifying `vigill.dev` pages, canonical RSS imports on DEV.to/Hashnode, and Search Console fixes |
| **`last30days-skill`** | Pulling fresh discussions and phrasing from the last 30 days across X, Reddit, HN & the web | Finding timely threads on Claude Code, Cursor, Codex, and local-first memory before replying or pitching |

**How to install into this repo locally (without touching production code):**
```bash
mkdir -p .agents/skills
# Clone each skill repo you want to inspect and symlink/copy its SKILL.md folder:
git clone --depth 1 https://github.com/coreyhaines31/marketingskills.git /tmp/marketingskills
# Copy only the specific skill directories you need into .agents/skills/ (or ~/.claude/skills/ / ~/.gemini/config/skills/)
```
*(Review every third-party skill's contents before enabling it globally — keep only trusted Markdown instructions and scripts.)*

---

## Sunday Weekly Review Ritual (15 Minutes)

Run this quick check every Sunday (Days 7, 14, 21, 28):
1. Export UTM breakdowns (`source` × `content`) for **`signup_complete`** and **`install_cmd_copy`** — ignore vanity impressions when deciding what to repeat.
2. Pick the **top 2 Reels hooks** (highest completion + link clicks) and schedule a fresh cutdown next week.
3. Log every **user question / objection** from PH, Reddit, X, and Show HN — turn the top 1 into next week's short demo or FAQ entry.
4. Confirm zero broken links, zero outdated stats, and 100% alignment with `vigill.dev/pricing` and `vigill.dev/benchmarks`.
