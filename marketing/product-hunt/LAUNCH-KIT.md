# Vigill — Official Product Hunt Launch Kit

> **Campaign ID:** `launch-30d`  
> **Primary URL:** `https://vigill.dev/?utm_source=producthunt&utm_medium=launch&utm_campaign=launch-30d&utm_content=ph-listing`  
> **Product Version:** `v0.5.0`  
> **Everything in this folder is upload-ready.** All screenshots come from real `vigill 0.5.0` CLI stdout and the live `vigill.dev` web app (mix of Light Mode & Dark Mode), with zero personal data and zero proprietary internals exposed.

---

## 1. Product Brief

| Field | Detail |
| :--- | :--- |
| **Product Name** | Vigill |
| **One-Liner** | One private, plain-Markdown memory shared across all your AI coding tools. |
| **Category** | Developer Tools · Artificial Intelligence · Productivity |
| **Target Audience** | Solo developers, indie hackers, and multi-tool engineers switching daily between Claude Code, Cursor, Codex, Antigravity, Windsurf, and OpenCode. |
| **Problem** | Modern developers rarely stay inside one AI editor. Every time you switch tools — or move between laptops — your assistant wakes up with amnesia, forgets decisions and pinned rules, and cheerfully retries dead ends you already ruled out an hour ago. |
| **Solution** | Vigill installs as one lightweight local binary (`31 MB` RAM, zero containers, zero local DB servers). It organizes durable decisions, dead ends, facts, preferences, procedures, and milestones as plain Markdown files under `~/.vigill/brain/` that open natively in Obsidian or VS Code — synced optionally across devices with post-quantum ready end-to-end encryption. |
| **Differentiators** | 1. **Plain Markdown ownership** (readable, editable, `pinned: true` protection)<br>2. **Zero-ops local performance** (`31 MB` RAM, `~40 ms` / `39 ms` median search, `0` AI calls on save)<br>3. **Private by default** (local secret redaction before save + client-side E2EE sync)<br>4. **Automatic Dreaming** (overnight consolidation across 7 open-weight Cloudflare Workers AI models)<br>5. **Clean offboarding** (1-click device `Revoke` & `vigill uninstall` with zero ghost slots) |
| **Public Benchmarks** | **2,827** unseen questions across 4 public suites · **82.7%** LongMemEval-S (`139/168`) · **100%** safe abstention (`30/30` unanswerable caught) · **76.7%** LoCoMo with Dreaming (`+15.0 pts` vs raw notes, `97.8%` trick-safe) · **31 MB** RAM · **39 ms** median local search |
| **Install** | macOS/Linux/WSL: `curl -fsSL https://vigill.dev/install.sh \| sh && vigill setup`<br>Windows PowerShell: `irm https://vigill.dev/install.ps1 \| iex` |

### Pricing Summary (Unlimited Encrypted Memories on Every Plan)

| Plan | Price | Active Devices | Managed Cloud Dreaming | Included Models |
| :--- | :--- | :--- | :--- | :--- |
| **Starter** | **$0 forever** | Up to **2** | Local / Bring-Your-Own-Key | — |
| **Pro** | **$15/mo** (`$12/mo` yearly) | Up to **25** | **400 runs/mo** (zero setup) | All 7 open-weight models |
| **Plus** | **$25/mo** (`$20/mo` yearly) | **Unlimited** | **2,000 runs/mo** (zero setup) | All 7 open-weight models |

**All 7 open-weight Cloudflare Workers AI models included equally on Pro & Plus:**  
`Llama 3.3 70B` · `Gemma 4 26B` · `GPT-OSS 120B` · `Qwen 2.5 Coder 32B` · `GLM-4.7 Flash` · `Llama 4 Scout 17B` · `GPT-OSS 20B`

---

## 2. Copy-Paste Product Hunt Listing Fields

- **Product Name:** `Vigill`
- **Tagline (57 / 60 chars):**  
  `One private memory shared across all your AI coding tools`
- **Short Description (247 / 260 chars):**  
  `Stop repeating yourself across Claude Code, Cursor, Codex, Antigravity, Windsurf, and OpenCode. Vigill keeps plain Markdown notes on your laptop (31 MB, ~40 ms search), redacts secrets automatically, and syncs with post-quantum ready encryption.`
- **Website URL:**  
  `https://vigill.dev/?utm_source=producthunt&utm_medium=launch&utm_campaign=launch-30d&utm_content=ph-listing`
- **Topics (pick 3):** `Developer Tools`, `Artificial Intelligence`, `Productivity`
- **Pricing Tag:** `Free Options`
- **Additional Links to include:**
  - Benchmarks: `https://vigill.dev/benchmarks?utm_source=producthunt&utm_medium=launch&utm_campaign=launch-30d&utm_content=ph-benchmarks`
  - Docs: `https://vigill.dev/docs?utm_source=producthunt&utm_medium=launch&utm_campaign=launch-30d&utm_content=ph-docs`
  - Blog / RSS: `https://vigill.dev/blog` (`https://vigill.dev/rss.xml`)

---

## 3. Maker First Comment (Post at 12:01 AM PT)

> Hey Product Hunt! 👋
>
> I'm the maker of **Vigill** (`vigill.dev`).
>
> Like a lot of developers here, I stopped relying on a single AI coding tool months ago. I plan architecture in Claude Code, refactor UI in Cursor, run tests in Codex, and debug edge cases in Antigravity or Windsurf.
>
> The models got much smarter — yet every time I switched tools (or moved from my laptop to another machine), my assistant woke up with amnesia. Worse, a fresh session didn't know what had already failed an hour ago, so it cheerfully suggested the exact dead end we'd just ruled out.
>
> **So I built Vigill around three simple rules:**
> 1. **Plain Markdown files you actually own** — Clean folders (`decisions/`, `dead-ends/`, `facts/`, `preferences/`, `procedures/`, `milestones/`) that open directly in Obsidian or VS Code. Edit any note, pin important rules so automatic cleanup never touches them.
> 2. **Lightweight & zero-ops locally** — One local binary (`31 MB` RAM, `39 ms` median search), zero containers or database servers to run, and zero AI API calls when saving a note.
> 3. **Private by default** — Secrets are redacted on your laptop *before* saving (`[REDACTED:api-secret-key]`). Optional cloud sync locks every file client-side with post-quantum ready end-to-end encryption — even we can't read, search, or train on your memories.
>
> **Public benchmarks (2,827 unseen questions, 4 public suites):**
> - **82.7%** on LongMemEval-S (`139/168`)
> - **100%** safe abstention (`30/30` unanswerable caught)
> - **76.7%** on LoCoMo with Dreaming (`+15.0 pts` vs raw notes, `97.8%` trick-safe)
> - **31 MB** local RAM · **39 ms** median local search
>
> **Simple, fair pricing (unlimited encrypted memories on every plan):**
> - **Starter (`$0` forever):** Up to 2 active devices
> - **Pro (`$15/mo`, `$12/mo` yearly):** Up to 25 active devices + 400 Managed Cloud Dreaming runs/mo
> - **Plus (`$25/mo`, `$20/mo` yearly):** Unlimited devices + 2,000 Managed Cloud Dreaming runs/mo
> - All 7 open-weight Cloudflare Workers AI models included equally on Pro & Plus.
>
> **Try it in under a minute:**
> ```bash
> curl -fsSL https://vigill.dev/install.sh | sh && vigill setup
> ```
> *(Windows PowerShell: `irm https://vigill.dev/install.ps1 | iex`)*
>
> I'd genuinely love your candid feedback — especially where multi-tool handoffs still break in your workflow, what feels confusing during setup, or which tool you want guided support for next. I'll be here all day replying to every comment!

---

## 4. Upload Manifest & Media Order

### Thumbnails (`240×240 px`, PNG — pick one for the PH listing icon)
- **Dark (recommended):** `marketing/product-hunt/assets/thumbnail-240x240-dark.png`
- **Light alternate:** `marketing/product-hunt/assets/thumbnail-240x240-light.png`

### Launch Video (`1920×1080`, 16:9, 30 fps, `H.264 High@L4.1`, `AAC-LC 48 kHz`, `+faststart`)
- **File:** `marketing/product-hunt/video/introducing-vigill-ph.mp4`
- **QA Contact Sheet:** `marketing/product-hunt/video/introducing-vigill-qa-sheet.png`
- **YouTube Unlisted Upload Metadata (recommended for PH video embed):**
  - **Title:** `Introducing Vigill — One private memory for all 6 AI coding tools`
  - **Description:**
    > Every time you switch between Claude Code, Cursor, Codex, Antigravity, Windsurf, or OpenCode, your AI starts from zero. Vigill keeps plain Markdown notes locally (31 MB RAM, 39 ms recall), redacts secrets automatically, and syncs with post-quantum ready end-to-end encryption.
    >
    > Install in 30 seconds: https://vigill.dev/?utm_source=youtube&utm_medium=video&utm_campaign=launch-30d&utm_content=ph-trailer
    > Benchmarks: https://vigill.dev/benchmarks
    > Docs: https://vigill.dev/docs
  - **Tags:** `ai coding, claude code, cursor, codex, mcp, developer tools, obsidian, markdown, local-first, product hunt`

### Gallery Slides (Upload in Exact Order · `1270×760 px` PNG · Alternating Dark/Light)

| # | File | Theme | Suggested Caption / Alt Text |
| :-: | :--- | :---: | :--- |
| 1 | `gallery/01-hero-dark.png` | Dark | *One private memory for all 6 AI coding tools — real web hero + live CLI.* |
| 2 | `gallery/02-cli-handoff-light.png` | Light | *Real `vigill 0.5.0` stdout: `vigill brief`, `vigill recall`, pinned rules, dead ends, and local `[REDACTED:api-secret-key]` scrubbing.* |
| 3 | `gallery/03-web-console-dark.png` | Dark | *Web workspace Overview (Dark Mode): device sync status, recalls served, dead ends guarded, and 1-click revoke.* |
| 4 | `gallery/04-benchmarks-light.png` | Light | *Public benchmarks (Light Mode): 82.7% LongMemEval-S, 100% safe abstention, 76.7% LoCoMo with Dreaming, 31 MB RAM.* |
| 5 | `gallery/05-dream-markdown-light.png` | Light | *Automatic Dreaming console (Light Mode) + plain `~/.vigill/brain/` Markdown folders for Obsidian & VS Code.* |
| 6 | `gallery/06-security-pricing-dark.png` | Dark | *Local secret redaction + simple 3-tier pricing (`$0` Starter / `$15` Pro / `$25` Plus) with unlimited memories on every plan.* |

*(Gallery QA Contact Sheet: `marketing/product-hunt/gallery/gallery-qa-sheet.png`)*

### Raw High-Resolution Screenshots (Optional Extras / Press Kit / Blog)
Located in `marketing/product-hunt/assets/screenshots/`:
- **Real CLI (2560×1600):** `cli-brief-recall-dark.png`, `cli-impact-redact-light.png`
- **Real Web Dark (2880×1800):** `web-landing-dark.png`, `web-workspace-dark.png`, `web-benchmarks-dark.png`, `web-pricing-dark.png`
- **Real Web Light (2880×1800):** `web-landing-light.png`, `web-workspace-light.png`, `web-dream-light.png`, `web-benchmarks-light.png`

---

## 5. Anticipated Product Hunt Q&A Playbook

1. **How does Vigill compare to Obsidian?**  
   Obsidian is where *you* write and explore notes; Vigill automatically maintains the structured Markdown folders your AI coding tools read and write behind the scenes — and it opens straight inside Obsidian so you can edit or pin anything anytime.
2. **Why plain Markdown instead of a heavy vector DB or Docker stack?**  
   You get instant readability, `git`/Obsidian compatibility, `31 MB` RAM overhead, zero Docker containers, and `39 ms` median local recall — without running a separate database server on your laptop.
3. **Can Vigill read my memories or train on my code?**  
   No. Secrets are scrubbed locally before saving. Optional cloud sync encrypts every file client-side with post-quantum ready end-to-end encryption — we only see opaque encrypted blobs.
4. **How does Dreaming stay private?**  
   Managed Cloud Dreaming runs statelessly on Cloudflare Workers AI with zero foundational-model training and zero text retention — only aggregate run counts are stored. Starter users can also run local/BYOK Dreaming directly on their own machine.
5. **What happens if I switch from Mac to Linux or Windows?**  
   All plans include multi-device sync (Starter: 2 devices, Pro: 25, Plus: unlimited). macOS, Linux, WSL, and native Windows PowerShell are all supported.
6. **How does `vigill uninstall` handle old devices?**  
   Running `vigill uninstall` deregisters the device automatically before cleaning local files, and you can revoke any lost laptop in one click from the Devices page — zero ghost quota slots.
7. **Does saving a memory burn my LLM tokens?**  
   Zero. Saving, secret scrubbing, deduplication, and local hybrid search run offline on your laptop with zero AI API calls.
8. **Which AI tools are supported out of the box?**  
   Claude Code, Cursor, Codex, Antigravity, Windsurf, and OpenCode — plus any MCP-compatible editor or direct Obsidian/VS Code editing.
9. **Are there memory size caps on the free plan?**  
   No. All plans (including Starter `$0`) include unlimited encrypted memories and local notes. Tiers scale by active devices and optional Managed Cloud Dreaming runs.
10. **Where can I verify the benchmark numbers?**  
    Full breakdowns across all 2,827 unseen questions (LongMemEval-S, LoCoMo, MemoryAgentBench, PersonaMem) are public at `https://vigill.dev/benchmarks`.

---

## 6. Launch-Day Schedule (Pacific Time) & Social Copy

### Pre-Launch Checklist
- [ ] Verify `https://vigill.dev`, `/benchmarks`, `/pricing`, `/install.sh`, `/install.ps1` return HTTP 200.
- [ ] Upload `introducing-vigill-ph.mp4` to YouTube (Unlisted) or attach natively in PH gallery.
- [ ] Upload `thumbnail-240x240-dark.png` and all 6 slides in exact `01` → `06` order.
- [ ] Schedule PH launch for **12:01 AM PT** and keep Maker First Comment ready to paste.
- [ ] Check `/app/analytics` (admin) to watch real-time `producthunt` UTM traffic & `install_copied` funnel.

### Hour-by-Hour PT Runbook
- **12:01 AM:** Confirm listing live → paste Maker First Comment → link PH in X/Threads bio.
- **12:15 AM:** Publish X launch post with `introducing-vigill-ph.mp4`.
- **06:00 AM:** Reply to overnight PH comments; share Threads launch note.
- **07:30 AM:** Post LinkedIn founder launch note + Instagram Reel/Story.
- **09:00 AM:** Send brief honest note to beta testers (*"We went live today — would love your candid feedback"* — never solicit upvotes directly).
- **11:00 AM – 09:00 PM:** Stay active replying to every PH comment within **<30 min**; ship any quick docs/UX polish from user feedback immediately.
- **+24h:** Export Day-1 metrics (visitors, installs, signups, Pro/Plus upgrades, rank), share thank-you retrospective.

### Ready-to-Post Announcement Templates

- **X (attach `introducing-vigill-ph.mp4`):**
  > We just launched **Vigill** on Product Hunt 🚀
  >
  > One private, plain-Markdown memory shared across Claude Code, Cursor, Codex, Antigravity, Windsurf, and OpenCode.
  >
  > • 31 MB RAM · 39 ms local search  
  > • Local secret redaction + post-quantum ready E2EE  
  > • 82.7% LongMemEval · 100% safe abstention  
  > • Starter $0 forever (unlimited memories)
  >
  > Try it or share honest feedback → `https://vigill.dev/?utm_source=x&utm_medium=launch&utm_campaign=launch-30d&utm_content=d17-ph-x`

- **Threads:**
  > Today is launch day on Product Hunt for Vigill. Built it because switching between Claude Code, Cursor, and Codex shouldn't erase everything you decided an hour ago. Plain Markdown files you own, 31 MB locally, encrypted sync when you want it, free forever on Starter. Would love your honest thoughts → `https://vigill.dev/?utm_source=threads&utm_medium=launch&utm_campaign=launch-30d&utm_content=d17-ph-threads`

- **LinkedIn:**
  > Most developers no longer live in a single AI coding tool — we plan in one, refactor in another, and debug in a third. Yet every handoff still resets context back to zero.
  >
  > Today we're launching **Vigill** on Product Hunt: a lightweight, plain-Markdown memory layer (`31 MB` local RAM, `39 ms` search) that works across Claude Code, Cursor, Codex, Antigravity, Windsurf, and OpenCode, redacts secrets on your laptop before saving, and syncs across devices with post-quantum ready end-to-end encryption.
  >
  > Benchmarks (2,827 unseen questions): 82.7% LongMemEval-S, 100% safe abstention, 76.7% LoCoMo with Dreaming.
  >
  > If multi-tool context loss slows your team down, I'd love your honest critique on today's launch → `https://vigill.dev/?utm_source=linkedin&utm_medium=launch&utm_campaign=launch-30d&utm_content=d17-ph-li`
