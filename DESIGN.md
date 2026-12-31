# Design System — Vigill Cloud (Mineral Paper / Obsidian Ink + 4-Color Gemini Icon Gradient)

Vigill Cloud (`cloud/`) pairs **Vigill's own architectural developer-tool identity** (Mineral Paper light, Obsidian Ink dark, crisp `12px–18px` hairline surfaces, and the Andean *khipu* knotted-cord relay motif) with **real-time WebGL GLSL dot-matrix, ASCII glyph-atlas, and moving gradient shaders** fed directly from the **official 4-color Gemini spark icon palette** (`#4285F4`, `#34A853`, `#FBBC04`, `#EA4335`).

Three strictly separated shells prevent bleed between marketing, docs, and product:
- **Marketing Site (`/`, `/features`, `/pricing`, `/about`, `/blog`, `/support`, legal):** `PublicNavbar` + shader hero banners.
- **Standalone Customer Docs App (`/docs`, `/docs/:slug`):** Dedicated `DocsApp` with sticky search bar (`/`), grouped sidebar, 68ch reading column, reference tables, copyable code blocks, and TOC.
- **User Workspace (`/app/*`, `/cli-connect`):** Persistent collapsible sidebar + local bridge & cloud sync views.

## Brand Mark, Footer Rule & Vault Onboarding
- **Logo (`cloud/src/components/VigillLogo.jsx`):** Minimal 3-primitive **Vigil Watchpoint** mark (`viewBox="0 0 28 28"`, frameless, zero rainbow fill) — upper watchpoint horizon arc, lower geometric `V` aperture, and a single central watchpoint dot filled with `--primary` (`#2563eb` light / `#60a5fa` dark). Inline SVG favicon in `cloud/index.html` matches identically.
- **Footer Rule:** Zero third-party agent or harness icons in any `<footer>`. Display clean minimal brand and security metadata (`Post-quantum ML-KEM-768 · Local-first memory`).
- **Seamless Single-Account Onboarding:** Zero 8-character pairing codes or cloud approval queues. Running `vigill login` opens `/cli-connect`, hands session tokens back over loopback POST, generates a local NIST FIPS 203 `ML-KEM-768` + `X25519` keypair automatically, and deduplicates machines by `machine_id_hash` under one account (**Starter:** 1 local device, up to 100 active memories, no cloud sync; **Pro:** 25 devices; **Plus:** Unlimited devices; unlimited encrypted memories and sync on Pro and Plus).

## 1. Color Tokens (`cloud/src/index.css`)

### Light Mode (`:root` — Vigill Mineral Paper)
| Token | Hex | Role |
|---|---|---|
| `--background` | `#fafaf9` | Main canvas (matches GLSL `baseCanvas`) |
| `--foreground` | `#14151a` | Primary ink |
| `--surface-low` | `#f3f3f1` | Sidebar rail, cards, composers |
| `--surface` | `#eaeae6` | Nested surfaces, hover states |
| `--surface-high` | `#e0e0da` | Elevated chips |
| `--primary` | `#2563eb` | Interactive blue |
| `--primary-foreground` | `#ffffff` | Text on primary |
| `--primary-container` | `#dbeafe` | Active nav pill / tonal fill |
| `--on-primary-container` | `#172554` | Text on primary container |
| `--muted-foreground` | `#474b57` | Secondary text (high-contrast on Mineral Paper) |
| `--ok` | `#047857` | Verified / healthy status |
| `--warn` | `#b45309` | Warning / caution status |
| `--destructive` | `#c81e1e` | Error / destructive state |
| `--destructive-soft` | `#fef2f2` | Soft error / danger container |
| `--scrim` | `rgba(9, 10, 15, 0.44)` | Modal / sheet backdrop scrim |
| `--border` | `#e2e2dd` | Crisp hairline separators |
| `--ai-gradient` | `125deg #4285f4 -> #34a853 -> #fbbc04 -> #ea4335` | 4-color Gemini icon gradient mechanism |

### Dark Mode (`.dark` — Vigill Obsidian Ink)
| Token | Hex | Role |
|---|---|---|
| `--background` | `#090a0f` | Main canvas (matches GLSL `baseCanvas`) |
| `--foreground` | `#f1f3f9` | Primary ink |
| `--surface-low` | `#11131a` | Sidebar rail, cards, composers |
| `--surface` | `#181b25` | Nested surfaces, hover states |
| `--surface-high` | `#222634` | Elevated chips |
| `--primary` | `#60a5fa` | Interactive blue |
| `--primary-foreground` | `#071633` | Text on primary |
| `--primary-container` | `#172c54` | Active nav pill / tonal fill |
| `--on-primary-container` | `#dbeafe` | Text on primary container |
| `--muted-foreground` | `#adb5c8` | Secondary text (high-contrast on Obsidian Ink) |
| `--ok` | `#34d399` | Verified / healthy status |
| `--warn` | `#fbbf24` | Warning / caution status |
| `--destructive` | `#ff8a8a` | Error / destructive state |
| `--destructive-soft` | `rgba(255, 138, 138, 0.14)` | Soft error / danger container |
| `--scrim` | `rgba(0, 0, 0, 0.64)` | Modal / sheet backdrop scrim |
| `--border` | `#232736` | Crisp hairline separators |
| `--ai-gradient` | `125deg #4285f4 -> #34a853 -> #fbbc04 -> #ea4335` | 4-color Gemini icon gradient mechanism |

Theme preference is stored in `localStorage['vigill_theme']` and applied synchronously before paint via `cloud/public/theme-init.js` (strict CSP `script-src 'self'`).

## 2. Typography (Self-Hosted under `cloud/public/fonts/`)
- **Display & UI:** `Plus Jakarta Sans` (variable 200–800, Latin & Latin-ext `.woff2`, `font-medium` 500 for UI labels and display headings, tight tracking `-0.03em`).
- **Code & Metrics:** `JetBrains Mono` (400–600, `tabular-nums slashed-zero` for counters and IDs).

## 3. Geometry & Motion
- **Unified M3 Shape Scale** (mirrored in `:root` and `@theme inline` — zero arbitrary `rounded-[...]` in components):
  - `rounded-xs`: `8px` (`0.5rem`) — compact nested chips
  - `rounded-control`: `12px` (`0.75rem`) — inputs, selects, code rows, inline alerts
  - `rounded-inner`: `16px` (`1rem`) — nested panels, drawer cards, dropdown menus, accordions
  - `rounded-card`: `24px` (`1.5rem`) — primary cards, tables, modals
  - `rounded-sheet`: `28px` (`1.75rem`) — drawers, command palette, floating composers
  - `rounded-full`: `9999px` — buttons, badges, search inputs, nav pills
- **Tonal Elevation:** Surfaces step cleanly `background -> surface-low -> surface -> surface-high` with subtle hairlines (`border-border/70`). Static cards never use heavy drop shadows; overlays use tokenized `--elev-popover` (`shadow-popover`) and `--elev-modal` (`shadow-modal`).
- **Motion Curves** (exported from `cloud/src/lib/motion.js` and wrapped globally in `<MotionConfig reducedMotion="user">` in `cloud/src/main.jsx`):
  - Expressive UI: `EXPRESSIVE_SPRING = { type: 'spring', stiffness: 380, damping: 30, mass: 0.9 }`
  - Gentle Reveal: `GENTLE_SPRING = { type: 'spring', stiffness: 220, damping: 28, mass: 1.0 }`
  - CSS Fallback: `--ease-m3: cubic-bezier(0.2, 0, 0, 1)` (exposed directly in `@theme inline` as `ease-m3`)
  - Respects `prefers-reduced-motion: reduce` everywhere (including `ScrollyStage` pinning and `.animate-spin`).

## 5. Locked Token Policy (Drift Protection)
- **Automated Token Lock & Static Drift Guard:** `cloud/test/unit/design-tokens.test.js` runs with `npm run test:unit` and enforces:
  1. Every locked `:root` / `.dark` color, semantic overlay (`--scrim`, `--destructive-soft`, `--warn`), and elevation token (`--elev-popover`, `--elev-modal`).
  2. Unified M3 shape scale parity across `:root` and `@theme inline` (zero retired legacy aliases like `--color-paper`, `--color-ink`, `--color-bay`, `--color-bad`, `--color-cool`, `--font-display`).
  3. The 4-color Gemini gradient (`#4285f4`, `#34a853`, `#fbbc04`, `#ea4335`), `--ease-m3` in `@theme inline`, `<MotionConfig reducedMotion="user">` in `cloud/src/main.jsx`, self-hosted fonts (`Plus Jakarta Sans` + `JetBrains Mono`), and adaptive large-screen breakpoints.
  4. Zero legacy alias classes, zero raw hex/Tailwind palette utility classes, zero rogue font names (`Archivo`, `Inter`), zero raw hex literals in `SpatialMemoryGraph.jsx`, and zero arbitrary `rounded-[...]` literals across `cloud/src/components/**` and `cloud/src/App.jsx`.
- **Adaptive 27-Inch Scaling:** `html` stays at `16px` below `1680px`, scales smoothly with `clamp(16px, 0.94vw, 18.5px)` at `>= 1680px`, and `clamp(18px, 0.92vw, 22px)` at `>= 1920px` (reaching `22px` on `2560x1440` QHD). All font sizes and layout container widths use `rem`.
- **Card Artwork Principle:** Avoid floating icon-in-a-square boxes on marketing cards. Use `<CardBackdropArt />` (`cloud/src/components/gemini/CardBackdropArt.jsx`) with pure-SVG artwork clipped inside the card background and tinted with the 4-color Gemini gradient behind a soft readability scrim.
- **Intentional Motion & Glass:** Preserve `ScrollyStage` scroll choreography, M3 springs (`EXPRESSIVE_SPRING`, `GENTLE_SPRING`), and frosted `backdrop-blur` tonal surfaces (`bg-surface-low/84–92`) floating over the single continuous dot-matrix/ASCII shader.

## 4. Real-Time WebGL GLSL Shaders (`cloud/src/components/shaders/`)
Vigill uses strictly **two aligned shader languages** fed by the official 4-color Gemini spark icon ramp (`#4285F4` -> `#34A853` -> `#FBBC04` -> `#EA4335` -> `#4285F4` with crisp cyan-teal & violet bridges), rendered live in GLSL ES 1.00 inside `<ShaderCanvas />` (`ShaderCanvas.jsx` + `vigillShaders.js`):

| Shader ID | Type | Where Used |
|---|---|---|
| `dot-matrix` | Pure precision LED dot-matrix lattice (`12px * dpr`) | Pricing, About, Legal, Auth/CLI Approval, Overview Console telemetry strip |
| `ascii` | Pure Tri-Plane GPU ASCII shader (`JetBrains Mono` 16-glyph atlas, `13x19px * dpr`) | Features, Docs, Blog, Support |
| `landing-continuous` | Single unbroken canvas composing `evalDotMatrix` + `evalAscii` (`u_mode` + `u_calm`) | Entire Landing Page (`/`) — zero section breaks across all 5 scroll acts |

Includes Dark/Light theme lerping, pointer reactivity, `IntersectionObserver` off-screen pausing, `prefers-reduced-motion` static-frame support, and a CSS dot-matrix fallback.
