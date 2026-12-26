# Vigill — Official Product Hunt Launch Kit & Multi-Channel Rollout

> **Campaign ID:** `launch-30d`  
> **Primary URL:** `https://vigill.dev/?utm_source=producthunt&utm_medium=launch&utm_campaign=launch-30d&utm_content=ph-listing`  
> **Product Version:** `v0.5.0`  
> **Everything in this folder is upload-ready.** All screenshots come from real `vigill 0.5.0` CLI output and the live `vigill.dev` web app (Mineral Paper Light & Obsidian Ink Dark), with zero personal data and zero proprietary internals exposed.

---

## 1. Product Brief

| Field | Detail |
| :--- | :--- |
| **Product Name** | Vigill |
| **One-Liner** | One private, plain-Markdown memory shared across all your AI coding tools. |
| **Category** | Developer Tools · Artificial Intelligence · Productivity |
| **Target Audience** | Solo developers, indie hackers, and multi-tool engineers switching daily between Claude Code, Cursor, Codex, Antigravity, Windsurf, and OpenCode. |
| **Problem** | Modern developers rarely stay inside one AI editor. Every time you switch tools — or move between laptops — your assistant wakes up with amnesia, forgets architectural decisions, and cheerfully retries failed fixes you already ruled out an hour ago. |
| **Solution** | Vigill runs quietly as one lightweight local binary (`31 MB` RAM, zero containers, zero database servers). It keeps clean, readable Markdown notes right on your laptop that open natively in Obsidian or VS Code — synced optionally across devices with post-quantum ready end-to-end encryption. |
| **Differentiators** | 1. **Plain Markdown ownership** (readable, editable notes you own; pin core rules you never want touched)<br>2. **Zero-ops local speed** (`31 MB` RAM, `39 ms` median search, `0` AI API calls when saving notes)<br>3. **Private before it saves** (API keys and secrets hidden on-device automatically + client-side E2EE sync)<br>4. **Automatic Dreaming** (overnight consolidation across 7 open-weight Cloudflare Workers AI models)<br>5. **Clean offboarding** (1-click device `Revoke` & `vigill uninstall` with zero ghost device slots) |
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
  `Stop repeating yourself across Claude Code, Cursor, Codex, Antigravity, Windsurf, and OpenCode. Vigill keeps plain Markdown notes on your laptop (31 MB, ~40 ms search), hides secrets automatically, and syncs with post-quantum ready encryption.`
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
> **So I built Vigill around three simple principles:**
> 1. **Plain Markdown notes you actually own** — Readable, editable files right on your laptop that open directly in Obsidian or VS Code. Edit any note, and pin core rules so overnight cleanup never touches them.
> 2. **Lightweight & zero-ops locally** — One local binary (`31 MB` RAM, `39 ms` median search), zero containers or database servers to run, and zero AI API calls when saving a note.
> 3. **Private before it saves** — API keys and secrets are hidden on your laptop automatically before anything is written to disk. Optional cloud sync encrypts every note client-side with post-quantum ready end-to-end encryption — even we can't read, search, or train on your memories.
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

### Mastered Launch Film (`VigillOriginal-16x9` · `49.17s` · `1920×1080` · `30 fps` · `H.264 High@L4.1 avc1 +faststart` · `-14 LUFS AAC-LC 48 kHz` · `0` Flickers Verified)
- **Video File (`36.5 MB`):** `marketing/product-hunt/video/introducing-vigill-ph.mp4`
- **YouTube Custom Cover — Dark (Recommended · `1920×1080` · `357 KB` < 2 MB):** `marketing/product-hunt/video/youtube-cover-dark.png`
- **YouTube Custom Cover — Light (Alternate · `1920×1080` · `336 KB` < 2 MB):** `marketing/product-hunt/video/youtube-cover-light.png`
- **Synced YouTube Subtitles (`.srt`):** `marketing/product-hunt/video/introducing-vigill-captions.srt`
- **3×2 QA Contact Sheet:** `marketing/product-hunt/video/introducing-vigill-qa-sheet.png`
- **Word-Level Audio Timings:** `marketing/product-hunt/video/introducing-vigill-timings.json`
- **Buffer Uploaded Video Asset ID (`ready`):** `6b300dbbc070b81a60d48fb4`
- **YouTube Upload Metadata (Public or Unlisted for PH video embed):**
  - **Title:** `Vigill — One Private Memory for All Your AI Coding Tools`
  - **Description:**
    > Every time you switch between Claude Code, Cursor, Codex, Antigravity, Windsurf, or OpenCode, your AI starts from zero — and retries failed fixes you already ruled out.
    >
    > Vigill gives all your AI coding tools one shared, private memory:
    > • Fix once in Claude Code — Cursor and Codex already know what worked and skip what failed
    > • Plain, editable Markdown notes on your laptop (open directly in Obsidian or VS Code)
    > • API keys & secrets hidden automatically on-device + post-quantum ready end-to-end encrypted sync
    > • 82.7% accuracy & 100% safe abstention across 2,827 public benchmark questions — in just 31 MB RAM
    >
    > Install in 30 seconds (free forever on 2 devices, unlimited memories):
    > curl -fsSL https://vigill.dev/install.sh | sh && vigill setup
    >
    > Website: https://vigill.dev/?utm_source=youtube&utm_medium=video&utm_campaign=launch-30d&utm_content=ph-trailer
    > Public Benchmarks: https://vigill.dev/benchmarks?utm_source=youtube&utm_medium=video&utm_campaign=launch-30d
    > Documentation: https://vigill.dev/docs?utm_source=youtube&utm_medium=video&utm_campaign=launch-30d
    >
    > 00:00 Why every AI coding tool starts from zero
    > 00:11 Fix once in Claude Code, Cursor already knows
    > 00:25 Plain notes, private on-device & E2EE sync
    > 00:35 82.7% accuracy in 31 MB & free setup
  - **Tags:** `vigill, ai coding tools, claude code, cursor ai, openai codex, antigravity, windsurf, opencode, mcp server, developer tools, obsidian markdown, local-first ai`

### Gallery Slides (Upload in Exact Order · `1270×760 px` PNG · Alternating Dark/Light)

| # | File | Theme | Suggested Caption / Alt Text |
| :-: | :--- | :---: | :--- |
| 1 | `gallery/01-hero-dark.png` | Dark | *One private memory for all 6 AI coding tools — real web hero + live CLI.* |
| 2 | `gallery/02-cli-handoff-light.png` | Light | *Real `vigill 0.5.0` terminal workflow: `vigill brief`, `vigill recall`, pinned decisions, skipped dead ends, and automatic on-device secret protection.* |
| 3 | `gallery/03-web-console-dark.png` | Dark | *Web workspace Overview (Dark Mode): device sync status, recalls served, dead ends guarded, and 1-click revoke.* |
| 4 | `gallery/04-benchmarks-light.png` | Light | *Public benchmarks (Light Mode): 82.7% LongMemEval-S, 100% safe abstention, 76.7% LoCoMo with Dreaming, 31 MB RAM.* |
| 5 | `gallery/05-dream-markdown-light.png` | Light | *Automatic Dreaming console (Light Mode) + plain Markdown notes you can open and edit directly in Obsidian or VS Code.* |
| 6 | `gallery/06-security-pricing-dark.png` | Dark | *On-device secret protection + simple 3-tier pricing (`$0` Starter / `$15` Pro / `$25` Plus) with unlimited memories on every plan.* |

*(Gallery QA Contact Sheet: `marketing/product-hunt/gallery/gallery-qa-sheet.png`)*

### Raw High-Resolution Screenshots (Optional Extras / Press Kit / Blog)
Located in `marketing/product-hunt/assets/screenshots/`:
- **Real CLI (2560×1600):** `cli-brief-recall-dark.png`, `cli-impact-redact-light.png`
- **Real Web Dark (2880×1800):** `web-landing-dark.png`, `web-workspace-dark.png`, `web-benchmarks-dark.png`, `web-pricing-dark.png`
- **Real Web Light (2880×1800):** `web-landing-light.png`, `web-workspace-light.png`, `web-dream-light.png`, `web-benchmarks-light.png`

---

## 5. Anticipated Product Hunt Q&A Playbook

1. **How does Vigill compare to Obsidian?**  
   Obsidian is where *you* write and explore notes; Vigill automatically maintains plain Markdown notes your AI coding tools read and write behind the scenes — and you can open them straight inside Obsidian or VS Code to edit or pin anything anytime.
2. **Why plain Markdown instead of a heavy vector DB or Docker stack?**  
   You get instant readability, Obsidian/VS Code compatibility, `31 MB` RAM overhead, zero Docker containers, and `39 ms` median local recall — without running a separate database server on your laptop.
3. **Can Vigill read my memories or train on my code?**  
   No. API keys and secrets are hidden locally before saving. Optional cloud sync encrypts every file client-side with post-quantum ready end-to-end encryption — we only see opaque encrypted blobs.
4. **How does Dreaming stay private?**  
   Managed Cloud Dreaming runs statelessly on Cloudflare Workers AI with zero foundational-model training and zero text retention — only aggregate run counts are stored. Starter users can also run local/BYOK Dreaming directly on their own machine.
5. **What happens if I switch from Mac to Linux or Windows?**  
   All plans include multi-device sync (Starter: 2 devices, Pro: 25, Plus: unlimited). macOS, Linux, WSL, and native Windows PowerShell are all supported.
6. **How does `vigill uninstall` handle old devices?**  
   Running `vigill uninstall` deregisters the device automatically before cleaning local files, and you can revoke any lost laptop in one click from the Devices page — zero ghost quota slots.
7. **Does saving a memory burn my LLM tokens?**  
   Zero. Saving, secret protection, deduplication, and local hybrid search run offline on your laptop with zero AI API calls.
8. **Which AI tools are supported out of the box?**  
   Claude Code, Cursor, Codex, Antigravity, Windsurf, and OpenCode — plus any MCP-compatible editor or direct Obsidian/VS Code editing.
9. **Are there memory size caps on the free plan?**  
   No. All plans (including Starter `$0`) include unlimited encrypted memories and local notes. Tiers scale by active devices and optional Managed Cloud Dreaming runs.
10. **Where can I verify the benchmark numbers?**  
    Full breakdowns across all 2,827 unseen questions (LongMemEval-S, LoCoMo, MemoryAgentBench, PersonaMem) are public at `https://vigill.dev/benchmarks`.

---

## 6. Multi-Channel Video Rollout & Launch-Day Schedule (PT / IST)

### Staged Buffer Video Posts (Organization: `My organization`)
- **X (`@Vigilldev`, Channel `6b2ecd7d01be4a856cf9da77`):** Attached `introducing-vigill-ph.mp4` (`16:9` widescreen trailer, `thumbnailOffset: 15000ms`), staged as draft ready to schedule at **12:15 AM PT (`12:45 PM IST`)**.
- **Threads (`@vigill.dev`, Channel `6b2ecb3201be4a856cf991be`):** Attached `introducing-vigill-ph.mp4` (`thumbnailOffset: 15000ms`), staged as draft ready to schedule at **06:00 AM PT (`06:30 PM IST`)**.
- **Instagram (`@vigill.dev`, Channel `6b2ec91e01be4a856cf97fb8`):** Attached `introducing-vigill-ph.mp4` (`type: reel`, `shouldShareToFeed: true`, `thumbnailOffset: 15000ms`), staged as draft ready to schedule at **07:30 AM PT (`08:00 PM IST`)**.
- **LinkedIn & Product Hunt Manual Upload:** Attach `marketing/product-hunt/video/introducing-vigill-ph.mp4` directly (and unlisted YouTube embed for Product Hunt gallery slot #1).

### Pre-Launch Checklist
- [x] Mastered `introducing-vigill-ph.mp4` (`49.17s`, `1920×1080`, `H.264 High@L4.1 +faststart`, `0` flickers across all `1,475` frames).
- [x] Generated `240×240` Dark & Light thumbnails and 6 alternating Dark/Light `1270×760` gallery slides (`01` → `06`).
- [x] Uploaded `introducing-vigill-ph.mp4` to Buffer (`6b300dbbc070b81a60d48fb4`) and staged X, Threads, and Instagram video drafts.
- [ ] Upload `introducing-vigill-ph.mp4` to YouTube (Unlisted) for Product Hunt gallery video slot #1 + upload `01` → `06` PNG slides.
- [ ] Schedule PH launch for **12:01 AM PT (`12:31 PM IST`)** and paste Maker First Comment immediately on launch.
- [ ] Monitor `/app/analytics` (admin) for real-time `producthunt`, `x`, `threads`, `instagram`, and `linkedin` UTM conversions.

### Channel-Specific Video Copy

- **X (`@Vigilldev` — attach `introducing-vigill-ph.mp4`):**
  > Stop starting every AI coding chat from zero.
  >
  > Meet Vigill — one shared, private memory across Claude Code, Cursor, Codex & Antigravity:
  > • Fix once, your next tool knows
  > • Plain notes + E2EE sync
  > • 82.7% recall · 31 MB
  >
  > https://vigill.dev/?utm_source=x&utm_campaign=launch-30d

- **Threads (`@vigill.dev` — attach `introducing-vigill-ph.mp4`):**
  > You switch between Claude Code, Cursor, Codex, and Antigravity all day — and every new chat starts from zero.
  >
  > Meet Vigill: one shared, private memory across every AI coding tool.
  > • Fix a bug once — your next tool already knows what worked and what failed
  > • Plain notes on your laptop you can open in Obsidian or VS Code
  > • Secrets hidden on-device + end-to-end encrypted sync
  > • 82.7% LongMemEval recall · 100% safe abstention · 31 MB
  >
  > Free forever on 2 devices: https://vigill.dev/?utm_source=threads&utm_medium=video&utm_campaign=launch-30d

- **Instagram (`@vigill.dev` — attach `introducing-vigill-ph.mp4`):**
  > Every time you switch AI coding tools, your next chat starts from zero.
  >
  > Meet Vigill — one shared, private memory across Claude Code, Cursor, Codex, Antigravity, Windsurf, and OpenCode.
  >
  > • Fix once in Claude Code — Cursor already knows what worked and what failed
  > • Plain notes on your laptop (100% offline-ready, open in Obsidian or VS Code)
  > • API keys hidden automatically + end-to-end encrypted sync across laptops
  > • 82.7% LongMemEval recall accuracy · 100% safe abstention · 31 MB footprint
  >
  > Free forever on 2 devices with unlimited memories — link in bio (vigill.dev).
  >
  > #aicoding #claudecode #cursorai #developertools #indiehacker #softwareengineering #obsidianmd #localfirst

- **LinkedIn (attach `introducing-vigill-ph.mp4` natively):**
  > Most developers no longer live inside a single AI coding tool — we plan architecture in Claude Code, refactor in Cursor, run tasks in Codex, and debug in Antigravity or Windsurf. Yet every handoff still resets context back to zero.
  >
  > Meet **Vigill**: one shared, private memory layer (`31 MB` local footprint, `39 ms` recall) across every AI coding tool.
  >
  > • Fix an issue once — your next tool already knows what worked and skips failed approaches automatically
  > • Plain, readable notes on your laptop that open directly in Obsidian or VS Code (zero containers or DB servers)
  > • API keys & secrets hidden on-device before saving, plus end-to-end encrypted sync across laptops
  > • Measured openly across 2,827 benchmark questions: **82.7%** LongMemEval recall accuracy & **100%** safe abstention
  >
  > Free forever on 2 devices with unlimited memories → https://vigill.dev/?utm_source=linkedin&utm_medium=video&utm_campaign=launch-30d
