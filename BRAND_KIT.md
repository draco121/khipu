# Vigill Brand Kit (`vigill.dev`)

> **Version:** v0.5.0 · **Last updated:** 2026-12-25  
> **Single source of truth** for visual identity, messaging, voice, pricing facts, social/directory profiles, and launch assets.  
> **Grounded in:** `DESIGN.md`, `cloud/src/index.css`, `cloud/src/components/VigillLogo.jsx`, `cloud/src/components/shaders/vigillShaders.js`, `cloud/src/lib/motion.js`, `cloud/src/lib/plans.js`, `cloud/src/lib/benchmarks.js`, `cloud/src/lib/blogPosts.js`, `cloud/src/lib/legal.js`, `cloud/index.html`, and `cloud/public/`.

---

## 1. Brand Positioning & Story

### What Vigill Is
**Vigill** (`vigill.dev`) is a lightweight, local-first, private shared memory plane for AI coding tools and devices. It gives developers one readable set of project notes on their own computer—compatible with Obsidian and VS Code—that quietly follows their work across **Claude Code, Cursor, Codex, Antigravity, Windsurf, and OpenCode**, with optional zero-knowledge, post-quantum ready end-to-end encrypted sync across machines.

The name **Vigill** pairs the idea of a quiet, steady watchpoint over your project context with the Andean *khipu* knotted-cord tradition—compact, durable records passed cleanly between relay runners so nothing critical is lost in handoff.

### Target Audiences
- **Solo developers & indie builders (Primary):** Developers using two or more AI coding assistants (or hopping between a work laptop, home desktop, and cloud devbox) who are tired of repeating architectural choices, preferences, and failed attempts every time a session resets.
- **Engineering teams (Secondary / growing):** Teams that want shared, verified decisions and conventions carried across teammates without exposing unfinished personal scratch notes.

*(Note: Never fabricate testimonials, customer logos, press quotes, or case studies. None are published yet.)*

### Problem & Solution
- **The problem — Context rot & tool amnesia:** Modern builders rarely stay inside a single AI editor. Yet every coding tool keeps an isolated chat history. Switching tools—or closing a laptop—wipes out working context, forces developers to re-explain constraints, and lets fresh sessions retry dead ends that failed an hour earlier.
- **The solution — One calm, private memory:** Vigill keeps durable decisions, verified facts, preferences, procedures, milestones, and dead ends as plain Markdown files locally on your computer. Secrets are masked before saving, background **Dreaming** consolidates and archives stale clutter without touching pinned rules, and encrypted sync keeps every device aligned—without containers, databases, or extra API bills for everyday local search.

### Core Brand Pillars
1. **Zero-touch continuity** — Switch between six AI coding tools or move between laptops mid-task without rewriting handoff notes or managing review queues.
2. **Ownership in plain Markdown** — Human-readable files organized into clear folders on your own machine. Open, edit, pin, back up, or delete them anytime in Obsidian or VS Code.
3. **Privacy by construction** — Automatic secret redaction happens on your laptop before storage. Synced notes are encrypted client-side with post-quantum ready end-to-end encryption so even Vigill cannot read them.
4. **Honest accuracy over volume** — Small, fast local memory (~31 MB, ~40 ms recall) that knows when *not* to guess (100% abstention on unanswerable LongMemEval questions).
5. **Calm, zero-ops engineering** — One lightweight local app and a single guided setup command (`vigill setup`). No heavyweight local servers or container stacks required.

### Brand Voice & Tone (Semi-Technical & Welcoming)
Vigill speaks like a thoughtful, experienced engineer talking to a peer over coffee: clear, grounded, practical, and warm.

- **Plain-English first:** Lead with the developer outcome (*"pick up right where you left off"*), then offer one concise technical detail (*"end-to-end encrypted sync"* or *"~40 ms local search"*) when it earns trust.
- **Honest and measured:** State real benchmark scope, device limits, and trade-offs plainly. Never overpromise magic or hide limitations.
- **Calm, never noisy:** Short sentences, concrete verbs, clean formatting. No hype adjectives, exclamation-mark spam, or dark-pattern urgency.
- **Respectful of the ecosystem:** Acknowledge that developers already love their editors and tools; Vigill connects them quietly rather than asking anyone to switch.

### Messaging DOs & DON'Ts

| DO | DON'T |
|---|---|
| Explain benefits in plain, welcoming language (*"readable Markdown notes on your laptop"*). | Expose proprietary internals—**never** publish internal source module names, database table schemas, internal file/key formats, or retrieval/scoring formulas. |
| Describe encryption honestly (*"post-quantum ready end-to-end encrypted sync"*, *"secrets redacted before saving"*). | Use passive-aggressive criticism, snark, or trash-talk toward other memory tools or AI editors. Compare calmly by fit and trade-offs when asked. |
| Use exact verified figures with context (*"82.7% on LongMemEval-S across 168 unseen questions"*). | Inflate benchmarks, drop disclaimers, or invent testimonials, logos, press quotes, or usage counts. |
| Keep UI/footer clean—mention *"Post-quantum ML-KEM-768 · Local-first memory"* as minimal security metadata. | Put third-party agent or harness icons in any website footer. |
| Treat solo builders and device-hopping workflows with clarity and respect. | Mention retired jargon (pairing codes, manual review queues, heavy cloud approval gates). |

---

## 2. Boilerplate & Pitches

### Headline Options
- **Primary hero:** *One memory for all your AI coding tools.*
- **Continuity angle:** *Switch AI editors mid-task without losing momentum.*
- **Privacy & ownership:** *Private AI coding memory, stored as plain Markdown on your laptop.*
- **Dead-end angle:** *Stop explaining yesterday’s decisions—and stop retrying yesterday’s dead ends.*
- **Lightweight / benchmark angle:** *Strong long-term AI memory in just 31 MB on your laptop.*
- **Short tagline:** *Local-first, encrypted memory for every AI coding tool.*

### 10-Word Description
> One private, encrypted memory shared across all your AI tools.

### 30-Word Description
> Vigill gives your AI coding tools one private, local-first memory. Switch between Claude Code, Cursor, Codex, Antigravity, Windsurf, and OpenCode without ever repeating decisions, losing context, or retrying dead ends.

### 60-Word Description
> Most developers now use several AI coding assistants, yet every tool forgets what the last one learned. Vigill fixes that with one fast, private memory stored as readable Markdown notes on your laptop. It connects Claude Code, Cursor, Codex, Antigravity, Windsurf, and OpenCode in minutes, hides secrets automatically, organizes stale notes in the background, and syncs everywhere with end-to-end encryption.

### 100-Word Description
> Every serious builder uses more than one AI coding assistant. You plan in Claude Code, edit in Cursor, test in Codex, and debug in Antigravity, Windsurf, or OpenCode. Yet switching tools or laptops still wipes out context and wastes time repeating decisions or retrying dead ends. Vigill is one lightweight, private memory that quietly follows your work. Notes live as readable Markdown files on your computer, compatible with Obsidian and VS Code, with automatic secret redaction and fast local search around 40 ms. Background Dreaming keeps notes tidy without touching pinned rules, and post-quantum ready encrypted sync keeps devices aligned.

---

## 3. Visual Identity System

### Watchpoint Logo Specifications
The **Vigill Watchpoint** mark is a minimal, frameless **3-primitive** geometric symbol—never wrapped in a rainbow gradient or decorative badge box inside product UI.

- **Canvas / ViewBox:** `viewBox="0 0 28 28"`, `fill="none"` (frameless inline mark)
- **Exact 3 primitives:**
  1. **Upper horizon arc** (`<path>`): `M4.2 11.8A11.4 11.4 0 0 1 23.8 11.8` — `stroke: currentColor`, `stroke-linecap: round`
  2. **Lower geometric `V` aperture** (`<path>`): `M7.2 14.5L14 23.6L20.8 14.5` — `stroke: currentColor`, `stroke-linecap: round`, `stroke-linejoin: miter`, `stroke-miterlimit: 6`
  3. **Central watchpoint dot** (`<circle>`): `cx="14" cy="14"`, filled with interactive blue (`--primary`)
- **Stroke & dot weights:**
  - Inline UI mark (`cloud/src/components/VigillLogo.jsx`): `strokeWidth="2.0"`, dot `r="2.45"`, fill `var(--primary, #2563eb)`
  - Exported square brand mark (`cloud/public/vigill-logo.svg`, `512×512`): `translate(53, 39.8) scale(14.5)` with inner `strokeWidth="2.0"`, dot `r="2.45"` on `#f9f8f5` (light) or `#090a0f` (dark) background
- **Minimum clearspace:** Keep empty space equal to at least **1× the diameter of the center dot** (or generous circular-crop safe padding around the `~284×252 px` mark inside a `512×512` avatar canvas) on all four sides.
- **Minimum display sizes:**
  - Digital UI icon: `16 px` minimum (recommended `24 px` in navbars)
  - Favicon: `16 px` / `32 px` SVG (rounded square `rx="7"` dark container `#090a0f`, `#f1f3f9` strokes, `#60a5fa` dot—matches `cloud/index.html`)
  - Social avatar: `120×120` minimum, `512×512` preferred
- **Light / Dark usage:**
  - **On light backgrounds (Mineral Paper):** `#14151a` strokes + `#2563eb` center dot (square SVG export uses `#f9f8f5` tile).
  - **On dark backgrounds (Obsidian Ink):** `#f1f3f9` strokes + `#60a5fa` center dot (dark PNG exports sit on `#090a0f`).
  - **Do not:** apply the 4-color Gemini gradient to the logo mark itself, rotate it, add drop shadows, stretch proportions, or place it on low-contrast busy imagery without a solid backing plate.

#### Official Logo & OG Asset Paths / Live URLs

| Asset | Repo Path | Live URL | Format / Size | Usage |
|---|---|---|---|---|
| Primary SVG mark | `cloud/public/vigill-logo.svg` | `https://vigill.dev/vigill-logo.svg` | SVG (`512×512`, 528 B) | Scalable light mark, docs, press |
| Light avatar (120px) | `cloud/public/vigill-logo-120.png` | `https://vigill.dev/vigill-logo-120.png` | PNG (`120×120`, 5.5 KB) | Compact avatars, embeds, email |
| Light avatar (512px) | `cloud/public/vigill-logo-512.png` | `https://vigill.dev/vigill-logo-512.png` | PNG (`512×512`, 19.3 KB) | Social avatars (light-mode platforms) |
| Dark avatar (120px) | `cloud/public/vigill-logo-dark-120.png` | `https://vigill.dev/vigill-logo-dark-120.png` | PNG (`120×120`, 5.5 KB) | Compact dark avatars |
| Dark avatar (512px) | `cloud/public/vigill-logo-dark-512.png` | `https://vigill.dev/vigill-logo-dark-512.png` | PNG (`512×512`, 19.5 KB) | GitHub, X, dev directories, dark themes |
| Open Graph card (JPEG) | `cloud/public/og-card.jpg` | `https://vigill.dev/og-card.jpg` | JPEG (`1200×630`, 76.7 KB) | Canonical `og:image` & `twitter:image` |
| Open Graph card (PNG) | `cloud/public/og-card.png` | `https://vigill.dev/og-card.png` | PNG (`1200×630`, 153.8 KB) | Optimized PNG fallback (< 300 KB) |

---

### Color Palettes (`cloud/src/index.css` & `DESIGN.md`)

#### Light Mode (`:root` — Mineral Paper)

| Token | Hex / Value | Role |
|---|---|---|
| `--background` | `#fafaf9` | Main page canvas (matches shader light canvas) |
| `--foreground` | `#14151a` | Primary display & body ink |
| `--surface-low` | `#f3f3f1` | Sidebar rail, cards, inputs, composers |
| `--surface` | `#eaeae6` | Nested surfaces, secondary buttons, hover states |
| `--surface-high` | `#e0e0da` | Elevated chips, active highlights |
| `--card` / `--popover` | `#f3f3f1` / `#ffffff` | Card surface / elevated floating menu surface |
| `--primary` | `#2563eb` | Interactive blue, links, logo center dot, focus ring |
| `--primary-foreground` | `#ffffff` | Text on `--primary` |
| `--primary-container` | `#dbeafe` | Active nav pill / tonal accent fill |
| `--on-primary-container` | `#172554` | Text on `--primary-container` |
| `--muted-foreground` | `#474b57` | Secondary text (WCAG AA high-contrast) |
| `--ok` / `--ok-soft` | `#047857` / `#ecfdf5` | Verified, healthy, synced status |
| `--warn` / `--warn-soft` | `#b45309` / `#fffbeb` | Warning / caution state |
| `--destructive` / `--destructive-soft` | `#c81e1e` / `#fef2f2` | Error / destructive action |
| `--border` | `#e2e2dd` | Crisp hairline separators (`border-border/70`) |
| `--scrim` | `rgba(9, 10, 15, 0.44)` | Modal & drawer backdrop scrim |
| `--elev-popover` | `0 10px 28px -6px rgba(20,21,26,0.12), 0 2px 6px rgba(20,21,26,0.06)` | Popover & dropdown elevation |
| `--elev-modal` | `0 20px 48px -12px rgba(20,21,26,0.18), 0 4px 12px rgba(20,21,26,0.08)` | Modal & sheet elevation |

#### Dark Mode (`.dark` — Obsidian Ink)

| Token | Hex / Value | Role |
|---|---|---|
| `--background` | `#090a0f` | Main page canvas (matches shader dark canvas) |
| `--foreground` | `#f1f3f9` | Primary display & body ink |
| `--surface-low` | `#11131a` | Sidebar rail, cards, inputs, composers |
| `--surface` | `#181b25` | Nested surfaces, popover fill, hover states |
| `--surface-high` | `#222634` | Elevated chips, active highlights |
| `--card` / `--popover` | `#11131a` / `#181b25` | Card surface / elevated floating menu surface |
| `--primary` | `#60a5fa` | Interactive blue, links, logo center dot, focus ring |
| `--primary-foreground` | `#071633` | Text on `--primary` |
| `--primary-container` | `#172c54` | Active nav pill / tonal accent fill |
| `--on-primary-container` | `#dbeafe` | Text on `--primary-container` |
| `--muted-foreground` | `#adb5c8` | Secondary text (WCAG AA high-contrast) |
| `--ok` / `--ok-soft` | `#34d399` / `rgba(52,211,153,0.14)` | Verified, healthy, synced status |
| `--warn` / `--warn-soft` | `#fbbf24` / `rgba(251,191,36,0.14)` | Warning / caution state |
| `--destructive` / `--destructive-soft` | `#ff8a8a` / `rgba(255,138,138,0.14)` | Error / destructive action |
| `--border` | `#232736` | Crisp hairline separators (`border-border/70`) |
| `--scrim` | `rgba(0, 0, 0, 0.64)` | Modal & drawer backdrop scrim |
| `--elev-popover` | `0 12px 32px -4px rgba(0,0,0,0.45), 0 2px 8px rgba(0,0,0,0.3)` | Popover & dropdown elevation |
| `--elev-modal` | `0 24px 56px -12px rgba(0,0,0,0.62), 0 4px 14px rgba(0,0,0,0.36)` | Modal & sheet elevation |

#### 4-Color Gemini Spark Accent (Focal & Shader Mechanism)
Reserved strictly for real-time shader backgrounds, subtle card backdrop artwork, and concentric focal borders (`.ai-gradient-ring`)—**never** used as body text or inside the logo mark.

```css
--ai-gradient: linear-gradient(125deg, #4285f4 0%, #34a853 34%, #fbbc04 66%, #ea4335 100%);
```

| Stop | Hex | Shader Bridge Notes |
|---|---|---|
| Blue | `#4285F4` | Bridges to Cyan `#24C1C7` (dark) / Teal `#0D9488` (light) |
| Green | `#34A853` | Light-mode ink calibration: `#16A34A` |
| Yellow | `#FBBC04` | Light-mode gold calibration: `#EB9E05` |
| Red | `#EA4335` | Bridges to Violet `#915EF1` (dark) / `#7C3AED` (light) back to Blue |

#### Color Usage Ratios (60 / 30 / 10 Discipline)
- **~60% Canvas:** `--background` (`#fafaf9` light / `#090a0f` dark)
- **~25–30% Tonal Surfaces & Borders:** `--surface-low`, `--surface`, `--surface-high`, `--border`
- **~7–10% Primary Ink & Interactive Blue:** `--foreground`, `--muted-foreground`, `--primary`, `--primary-container`
- **~3–5% Gemini Spark Accent:** Shader glow, `.ai-gradient-ring` hover/focus borders, card backdrop tints, status dots (`--ok`, `--warn`, `--destructive` only when semantically meaningful)

*(Theme preference is saved in `localStorage['vigill_theme']` and applied synchronously before first paint via `cloud/public/theme-init.js`.)*

---

### Typography (Self-Hosted under `cloud/public/fonts/`)

Two fonts only—no third-party font CDNs, no legacy display fonts:
- **Display & UI:** `Plus Jakarta Sans` (variable `200–800`, `.woff2` Latin & Latin-ext)
- **Code, Terminal & Metrics:** `JetBrains Mono` (`400–600`, `.woff2` Latin & Latin-ext)

#### Type Hierarchy

| Role | Font Family | Weight | Tracking | Line Height | Notes |
|---|---|---|---|---|---|
| Hero Display (`H1`) | `Plus Jakarta Sans` | `500`–`600` | `-0.03em` | `1.05–1.12` | `text-wrap: balance`, high contrast |
| Section Heading (`H2`) | `Plus Jakarta Sans` | `500`–`600` | `-0.03em` | `1.15–1.2` | Clean sentence case |
| Card / Subheading (`H3`–`H4`) | `Plus Jakarta Sans` | `500` | `-0.03em` | `1.25–1.35` | Keep to 1–2 lines |
| Body Copy | `Plus Jakarta Sans` | `400` | `0` | `1.6` | `text-wrap: pretty`, ~68ch max measure in docs |
| UI Labels / Nav / Buttons | `Plus Jakarta Sans` | `500` | `-0.01em` | `1.2` | Pill buttons, concise verbs |
| Code & CLI Commands | `JetBrains Mono` | `400`–`500` | `0` | `1.55` | Copyable blocks, `rounded-control` |
| Metrics, Prices, Counters, IDs | `JetBrains Mono` | `500`–`600` | `0` | `1.2` | **Mandatory `tabular-nums`** (`font-variant-numeric: tabular-nums slashed-zero`) |

#### Rules
- **Numeric alignment rule:** Always apply `.tabular-nums` (`tabular-nums slashed-zero`) to pricing, benchmark percentages, device counts, latencies, timestamps, and IDs so numbers never jitter across updates or columns.
- **Adaptive 27-inch scaling:** Base `html` font size stays `16px` below `1680px`, scales `clamp(16px, 0.94vw, 18.5px)` at `>= 1680px`, and `clamp(18px, 0.92vw, 22px)` at `>= 1920px` (reaching `22px` on `2560×1440` QHD). Always size typography and containers in `rem`.

---

### Unified M3 Expressive Shape Scale & Layout Rules

Mirrored in `:root` and `@theme inline`—never use arbitrary border-radius values.

| Token | Value (px / rem) | Usage |
|---|---|---|
| `rounded-xs` | `8px` (`0.5rem`) | Compact nested chips, keycaps, small tags |
| `rounded-control` | `12px` (`0.75rem`) | Inputs, selects, code rows, inline alerts |
| `rounded-inner` | `16px` (`1rem`) | Nested panels, drawer cards, dropdown menus, accordions |
| `rounded-card` | `24px` (`1.5rem`) | Primary cards, pricing tiers, tables, modals |
| `rounded-sheet` | `28px` (`1.75rem`) | Drawers, command palette, floating composers |
| `rounded-full` | `9999px` | Primary/secondary buttons, badges, search inputs, nav pills |

- **Tonal elevation (not heavy shadows):** Step surfaces cleanly (`background → surface-low → surface → surface-high`) with crisp `border-border/70` hairlines. Static cards stay shadow-free; only floating overlays use `--elev-popover` and `--elev-modal`.
- **Card artwork principle:** Avoid floating icon-in-a-square boxes on marketing cards. Use subtle clipped SVG backdrop art tinted with the 4-color Gemini gradient behind a soft readability scrim.
- **Knotted-cord relay motif:** `8px` `--primary` knot dot (with subtle `3px` 22%-opacity halo) connected by a `1px` vertical gradient hairline (`--border` → `--primary` 45% → `--border`).

---

### Motion & 9:16 Reels Visual Guidelines

#### Core Motion Tokens (`cloud/src/lib/motion.js` & `cloud/src/index.css`)
- **Expressive UI spring:** `{ type: 'spring', stiffness: 380, damping: 30, mass: 0.9 }`
- **Gentle reveal spring:** `{ type: 'spring', stiffness: 220, damping: 28, mass: 1.0 }`
- **CSS easing curves:**
  - Standard M3: `--ease-m3: cubic-bezier(0.2, 0, 0, 1)`
  - Decelerate: `--ease-m3-decel: cubic-bezier(0.05, 0.7, 0.1, 1)`
  - Accelerate: `--ease-m3-accel: cubic-bezier(0.3, 0, 0.8, 0.15)`
- **Durations:** `--duration-fast: 150ms` · `--duration-normal: 220ms` · `--duration-slow: 300ms`
- **Accessibility:** Always honor `prefers-reduced-motion: reduce` (render calm static frames, skip pinned scroll choreography and spinning/sliding transitions).

#### 9:16 Vertical Video / Reels / Shorts Guidelines (`1080 × 1920`, 30 or 60 fps)
- **Safe zones (keep all titles, captions, CLI commands, and logo inside the center safe box):**
  - **Top margin:** `220 px` clear (platform status bar, tabs, audio label)
  - **Bottom margin:** `380 px` clear (username, caption, hashtags, CTA, progress bar)
  - **Right margin:** `140 px` clear (like, comment, share, remix icons)
  - **Left margin:** `72 px` clear (edge comfort padding)
  - **Core action/text box:** `868 × 1320 px` centered slightly left of midline
- **Captions & On-Screen Text:**
  - **Primary hook / headline:** `Plus Jakarta Sans` SemiBold/Medium, `64–78 px`, tracking `-0.03em`, line-height `1.08`, color `#f1f3f9` (dark) or `#14151a` (light)
  - **Spoken/burned-in captions:** `Plus Jakarta Sans` Medium, `44–52 px`, max 4–6 words per beat, subtle rounded-inner pill backing (`rgba(17, 19, 26, 0.84)` + `1px solid #232736`) on busy scenes
  - **Highlight / keyword accent:** `#60a5fa` (dark) or `#2563eb` (light)—never rainbow text inside body captions
  - **Metrics & CLI overlays:** `JetBrains Mono` `500`, `36–46 px`, `tabular-nums slashed-zero`
- **Terminal Recording Palette:**
  - **Dark default (preferred for Reels):** Canvas `#090a0f`, window surface `#11131a`, titlebar/borders `#232736`, primary text `#f1f3f9`, muted/comments `#adb5c8`, interactive command/prompt `#60a5fa`, success/verified `#34d399`, warning `#fbbf24`, error `#ff8a8a`. Window corner radius `24px` (`rounded-card`), subtle `1px` border, zero harsh neon glow.
  - **Light editorial alternate:** Canvas `#fafaf9`, window `#f3f3f1`, border `#e2e2dd`, text `#14151a`, muted `#474b57`, prompt `#2563eb`, success `#047857`.
- **Signature Backdrops (matching live site shaders):**
  - **LED Dot-Matrix lattice:** Uniform `12 px` grid dots over `#090a0f` (dark) or `#fafaf9` (light), gently illuminated by a slow sweeping 4-color Gemini gradient (`#4285F4 → #34A853 → #FBBC04 → #EA4335`) at low calm opacity (`u_calm` architectural whisper so text stays ultra-legible).
  - **GPU ASCII glyph field:** `JetBrains Mono` cells (`13 × 19 px` ratio) cycling softly through the 16-glyph ramp ` ·:-~=+*#%@{}/|░` tinted by the same 4-color spectrum.
- **Pacing & Outro:** Open directly on the pain point or terminal switch within **0–2 s**, show one clear proof beat (tool switch, recall latency, or redacted secret), and close on a clean `2 s` end card with the frameless Watchpoint mark + `vigill.dev` + `curl -fsSL https://vigill.dev/install.sh | sh`.

---

## 4. Pricing & Fact Sheet

### Live Plans (`cloud/src/lib/plans.js`)

All plans need a free Vigill account (no credit card) and include **all 6 AI coding tools** and **Obsidian/VS Code friendly plain Markdown files**. **Unlimited memories** and **post-quantum ready end-to-end encrypted sync** start on Pro.

| Plan | Monthly | Yearly (per mo) | Active Devices | Managed Cloud Dreaming | Highlights |
|---|---|---|---|---|---|
| **Starter** | **$0** forever | **$0** forever | **1** (local-only) | Local / BYO options | Up to 100 active memory files (read & edit forever), all 6 AI coding tools, local secret redaction & search, no cloud sync |
| **Pro** *(Most popular)* | **$15 / mo** | **$12 / mo** (billed yearly) | Up to **25** | **400 runs / mo** (zero setup) | Everything in Starter + unlimited memories, with laptops, desktops, and devboxes synced automatically |
| **Plus** | **$25 / mo** | **$20 / mo** (billed yearly) | **Unlimited** | **2,000 runs / mo** | Everything in Pro + all open-weight Workers AI models (Llama 3.3, Gemma 4, GPT-OSS 120B, Qwen Coder) |

- **Billing facts:** Cancel anytime from Billing or `billing@vigill.dev`. Local memory on your computer always stays accessible. Verify current refund window in `cloud/src/lib/legal.js` before quoting promo terms.

### Supported AI Coding Tools (6)
1. **Claude Code**
2. **Cursor**
3. **Codex**
4. **Antigravity**
5. **Windsurf**
6. **OpenCode**

*(Plus native compatibility with **Obsidian** and **VS Code** for browsing, editing, and pinning local Markdown notes.)*

### Quick Install & Setup
```bash
# macOS, Linux, WSL, Git Bash, MSYS2, or Cygwin
curl -fsSL https://vigill.dev/install.sh | sh

# Windows PowerShell (x64 & ARM64)
irm https://vigill.dev/install.ps1 | iex

# Guided setup (connect tools, optional sign-in, background sync)
vigill setup
```

### Public Benchmark Headline Figures (`cloud/src/lib/benchmarks.js`)

Tested across **2,827 unseen questions** from four public memory benchmarks (Gemini Flash answerer/judge where noted):

| Metric | Headline Figure | Verified Context |
|---|---|---|
| **LongMemEval-S (combined)** | **82.7%** | `139 / 168` unseen questions (Gemini Flash judge) |
| **Safe abstention** | **100%** | `30 / 30` unanswerable questions caught (declines to guess) |
| **LoCoMo (with Dreaming)** | **76.7%** | `490 / 639` unseen questions across 3 full multi-session chats (`+15.0 pts` vs. raw notes; `97.8%` trick-safe) |
| **Local recall speed** | **~40 ms** | Fast local search on laptop CPU (no local server required) |
| **Local footprint** | **~31 MB** | Lightweight single-app footprint on a laptop |

### Official URLs & Contacts (`cloud/src/lib/legal.js` & `cloud/index.html`)
- **Website:** `https://vigill.dev`
- **Docs:** `https://vigill.dev/docs`
- **Benchmarks:** `https://vigill.dev/benchmarks`
- **Blog:** `https://vigill.dev/blog` (RSS: `/rss.xml` · Atom: `/atom.xml`)
- **General:** `hello@vigill.dev` · **Support:** `support@vigill.dev` · **Privacy:** `privacy@vigill.dev` · **Billing:** `billing@vigill.dev` · **Security:** `security@vigill.dev`

---

## 5. Ready-to-Paste Social & Directory Profile Kit

> **Recommended consistent handle:** `@vigilldev` (fallbacks if taken: `@vigill_dev`, then `@getvigill`).  
> **Primary link everywhere:** `https://vigill.dev`

### X (Twitter)
- **Display name:** `Vigill`
- **Handle:** `@vigilldev`
- **Avatar:** `cloud/public/vigill-logo-dark-512.png` (`400×400+` circular crop safe—mark has ample clearspace)
- **Banner:** `marketing/assets/banner-x-linkedin.jpg` (`16:9`, crop/fit to `1500×500` px for X header)
- **Link:** `https://vigill.dev`
- **Bio (151 / 160 chars):**
  > One private, local-first memory for Claude Code, Cursor, Codex, Antigravity, Windsurf & OpenCode. Plain Markdown notes + encrypted sync. Free to start.
- **Pinned Post:**
  > Every AI coding tool forgets what the last one learned.
  >
  > So we built Vigill — one lightweight, private memory that follows you across Claude Code, Cursor, Codex, Antigravity, Windsurf, and OpenCode.
  >
  > • Readable Markdown notes on your laptop (works with Obsidian)
  > • Secrets redacted before saving
  > • ~31 MB footprint · ~40 ms local recall
  > • 82.7% LongMemEval · 100% safe abstention
  > • Post-quantum ready end-to-end encrypted sync
  >
  > Free on 1 device, up to 100 memories (sync starts on Pro):
  > curl -fsSL https://vigill.dev/install.sh | sh
  > https://vigill.dev

---

### Threads
- **Display name:** `Vigill`
- **Handle:** `@vigilldev`
- **Avatar:** `cloud/public/vigill-logo-dark-512.png`
- **Link:** `https://vigill.dev`
- **Bio (143 / 150 chars):**
  > One private memory for all your AI coding tools. Plain Markdown on your laptop, encrypted sync across devices. Built in the open at vigill.dev.
- **Pinned Post:**
  > Building vigill.dev in the open — a tiny, private memory so switching between Claude Code, Cursor, Codex, Antigravity, Windsurf, and OpenCode never wipes out your context.
  >
  > Your notes stay readable on your own machine. Sync (Pro and up) is end-to-end encrypted. Free to start on 1 device at vigill.dev.

---

### Instagram
- **Display name:** `Vigill · AI Coding Memory`
- **Handle:** `@vigilldev`
- **Category:** `Software` / `Developer`
- **Avatar:** `cloud/public/vigill-logo-dark-512.png` (clean dark circle on dark/light UI)
- **Link:** `https://vigill.dev`
- **Bio (141 / 150 chars):**
  > One private memory for all 6 AI coding tools
  > Plain Markdown · ~31 MB · Encrypted sync
  > Claude Code · Cursor · Codex · Antigravity
  > Free start ↓
- **Pinned Post / Reel Caption:**
  > Stop repeating yesterday’s decisions every time you switch AI coding tools. Vigill keeps one fast, private memory as plain Markdown notes on your laptop—and syncs it end-to-end encrypted across your devices. Try it free at vigill.dev. #aicoding #developertools #claudecode #cursor #localfirst

---

### LinkedIn (Company Page)
- **Name:** `Vigill`
- **Vanity URL:** `linkedin.com/company/vigilldev`
- **Tagline (110 / 120 chars):**
  > One private, local-first memory shared across Claude Code, Cursor, Codex, Antigravity, Windsurf, and OpenCode.
- **Avatar / Logo:** `cloud/public/vigill-logo-512.png` (`300×300+` square on crisp light surface—or dark variant)
- **Cover Banner:** `marketing/assets/banner-x-linkedin.jpg` (crop to `1128×191` px safe center band)
- **Website:** `https://vigill.dev`
- **About:**
  > Modern engineering teams and solo builders rarely rely on a single AI coding tool. You plan in Claude Code, refactor in Cursor, run tests in Codex, and debug in Antigravity, Windsurf, or OpenCode—yet every tool keeps an isolated chat history. Switching editors or laptops wipes out decisions, constraints, and hard-won lessons.
  >
  > Vigill solves context rot with one lightweight, private memory plane. Notes live locally as readable Markdown files organized into clear folders you can inspect, edit, or pin in Obsidian and VS Code. Secrets are redacted before saving, background Dreaming keeps notes tidy without touching pinned rules, and optional end-to-end encrypted sync keeps all your devices aligned without Vigill ever reading your data.
  >
  > Verified on 2,827 unseen questions across four public benchmarks (82.7% LongMemEval combined with 100% safe abstention, 76.7% LoCoMo with Dreaming) while running in ~31 MB locally with ~40 ms recall. Free to start on 1 device at vigill.dev.
- **Pinned Post:**
  > Most developers now bounce between multiple AI coding tools every day—and spend way too much time re-explaining the same context. We built Vigill to give every tool one calm, private memory on your own laptop, with zero-knowledge encrypted sync when you switch machines. Explore the benchmarks and try Starter free: https://vigill.dev

---

### Product Hunt
- **Product Name:** `Vigill`
- **Tagline (57 / 60 chars):**
  > One private memory shared across all your AI coding tools
- **Logo / Thumbnail:** `cloud/public/vigill-logo-512.png` (`240×240+` square PNG; animated GIF optional later)
- **Hero / Gallery #1:** `marketing/assets/product-hunt-hero.jpg` (`16:9`, crop/fit to `1270×760` px for Product Hunt gallery)
- **Gallery #2:** `cloud/public/og-card.png` (`1200×630` px, or matched `1270×760` screenshots)
- **Website:** `https://vigill.dev`
- **Short Description (247 / 260 chars):**
  > Switch between Claude Code, Cursor, Codex, Antigravity, Windsurf & OpenCode without losing context or retrying dead ends. Plain Markdown notes on your laptop (~31 MB, ~40 ms recall), secret redaction & post-quantum ready end-to-end encrypted sync.
- **Topics:** `Developer Tools`, `Artificial Intelligence`, `Productivity`, `Privacy`, `Open Source` *(verify open-source visibility before selecting)*
- **Pinned Maker Comment:**
  > Hey Product Hunt! I built Vigill because I hit the same wall every day: planning in Claude Code, editing in Cursor, testing in Codex, and debugging in Antigravity or Windsurf—and watching every fresh session wake up with total amnesia.
  >
  > Vigill gives all six tools one small, private memory:
  > - Readable plain Markdown notes right on your laptop (openable in Obsidian or VS Code)
  > - Automatic secret redaction before anything is saved
  > - Background Dreaming that cleans up stale clutter without touching pinned rules
  > - Optional post-quantum ready end-to-end encrypted sync across laptops (we cannot read your notes)
  > - 82.7% on LongMemEval-S (100% abstention on unanswerable questions) and 76.7% on LoCoMo with Dreaming, in ~31 MB local RAM with ~40 ms recall
  >
  > Starter is free forever on 1 local device with up to 100 active memories. Pro ($15/mo or $12/mo yearly) adds unlimited memories, encrypted sync across up to 25 devices, and 400 Managed Dreaming runs/mo; Plus ($25/mo or $20/mo yearly) unlocks unlimited devices and 2,000 runs/mo.
  >
  > Quick install: `curl -fsSL https://vigill.dev/install.sh | sh && vigill setup`
  >
  > Would love to hear which AI coding tools you switch between most and what breaks your context flow!

---

### GitHub (Organization / Repository Profile)
- **Org / Handle:** `vigilldev` (or repo display name `vigill`)
- **Display Name:** `Vigill`
- **Avatar:** `cloud/public/vigill-logo-dark-512.png` (`512×512` PNG)
- **Social Preview Image:** `cloud/public/og-card.png` (`1200×630` px; GitHub recommends `1280×640` / 2:1—crop check on upload)
- **Website:** `https://vigill.dev`
- **Short Description (147 chars):**
  > One private, local-first memory for Claude Code, Cursor, Codex, Antigravity, Windsurf & OpenCode. Plain Markdown notes + end-to-end encrypted sync.
- **Bio / Profile README Lead:**
  > **Vigill (`vigill.dev`)** — Zero-touch, local-first shared memory for AI coding tools. Readable Markdown notes on your computer, automatic secret redaction, ~40 ms local recall, ~31 MB footprint, and post-quantum ready end-to-end encrypted sync across devices.
- **Pinned Comment / Release Note Snippet:**
  > Install in one line (`curl -fsSL https://vigill.dev/install.sh | sh && vigill setup`), browse docs at `https://vigill.dev/docs`, or read public benchmark details at `https://vigill.dev/benchmarks`.

---

## 6. Asset Inventory

### Live Assets in `cloud/public/`

| File | Path | Live URL | Dimensions / Size | Status | Notes |
|---|---|---|---|---|---|
| Primary SVG mark | `cloud/public/vigill-logo.svg` | `https://vigill.dev/vigill-logo.svg` | `512×512` vector · 528 B | Live | Light `#f9f8f5` tile, `#14151a` strokes, `#2563eb` dot |
| Light mark (120) | `cloud/public/vigill-logo-120.png` | `https://vigill.dev/vigill-logo-120.png` | `120×120` PNG · 5,474 B | Live | Small light-mode avatar / badge |
| Light mark (512) | `cloud/public/vigill-logo-512.png` | `https://vigill.dev/vigill-logo-512.png` | `512×512` PNG · 19,318 B | Live | High-res light-mode avatar (LinkedIn, PH) |
| Dark mark (120) | `cloud/public/vigill-logo-dark-120.png` | `https://vigill.dev/vigill-logo-dark-120.png` | `120×120` PNG · 5,531 B | Live | Small dark-mode avatar / badge |
| Dark mark (512) | `cloud/public/vigill-logo-dark-512.png` | `https://vigill.dev/vigill-logo-dark-512.png` | `512×512` PNG · 19,512 B | Live | High-res dark-mode avatar (X, IG, Threads, GitHub) |
| Open Graph card (JPEG) | `cloud/public/og-card.jpg` | `https://vigill.dev/og-card.jpg` | `1200×630` JPEG · 76,659 B | Live | Canonical `og:image` & `twitter:image` |
| Open Graph card (PNG) | `cloud/public/og-card.png` | `https://vigill.dev/og-card.png` | `1200×630` PNG · 153,760 B | Live | Optimized PNG fallback (< 300 KB) |
| Active web fonts | `cloud/public/fonts/plus-jakarta-sans-*.woff2` | `/fonts/plus-jakarta-sans-latin*.woff2` | Variable `200–800` | Live | Latin + Latin-ext self-hosted |
| Active mono fonts | `cloud/public/fonts/jetbrains-mono-*.woff2` | `/fonts/jetbrains-mono-latin*.woff2` | `400–600` | Live | Latin + Latin-ext self-hosted |
| Theme bootstrap | `cloud/public/theme-init.js` | `https://vigill.dev/theme-init.js` | JS · 568 B | Live | Pre-paint dark/light sync (CSP `'self'`) |
| POSIX installer | `cloud/public/install.sh` | `https://vigill.dev/install.sh` | Shell · 18,300 B | Live | macOS / Linux / WSL one-liner |
| Windows installer | `cloud/public/install.ps1` | `https://vigill.dev/install.ps1` | PowerShell · 10,934 B | Live | Windows x64 / ARM64 one-liner |
| Security headers | `cloud/public/_headers` | — | Text · 565 B | Live | Cloudflare Pages / Worker static headers |
| SEO files | `cloud/public/robots.txt`, `sitemap.xml` | `/robots.txt`, `/sitemap.xml` | 95 B / 1,342 B | Live | Crawlers + sitemap index |

*(Note: `cloud/public/fonts/` also holds older legacy `.woff2` files on disk, but only `Plus Jakarta Sans` and `JetBrains Mono` are loaded in `cloud/src/index.css` and approved for brand use.)*

### Ready Marketing Launch Assets (`marketing/assets/`)

The `marketing/` folder lives on the `marketing` branch, not on `main`.

| File | Path | Aspect / Size | Status | Intended Use |
|---|---|---|---|---|
| X & LinkedIn banner | `marketing/assets/banner-x-linkedin.jpg` | `16:9` (508 KB; crop to `1500×500` px for X / `1128×191` center band for LinkedIn) | Ready on disk | X header, LinkedIn company cover |
| Product Hunt hero | `marketing/assets/product-hunt-hero.jpg` | `16:9` (451 KB; crop to `1270×760` px for Product Hunt) | Ready on disk | Product Hunt Gallery #1 launch visual |
| Social launch square | `marketing/assets/social-launch-square.jpg` | `1:1` (390 KB) | Ready on disk | X, Threads, Instagram feed & LinkedIn announcement post |
