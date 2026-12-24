# Unslop Visit — Vigill Cloud Frontend (Gemini Obsidian + Unified Shaders)

- **Date:** 2026-12-23
- **Scope:** `cloud/src/` (Landing, Pricing, About, Blog, Support, Legal, Sign-In Auth, CLI Approval, Overview Console, shared UI primitives)
- **Command:** `treat`

## Detector Delta (`detect.js --platform web`)
- **Before:** 62 hits + 173 bare `text-muted` Tailwind class bugs (not matched by detector)
- **After:** 48 hits (0 bare `text-muted`, 0 `transition-all`, 0 `sparkle-icon`, 0 `em-dash`, 0 `buzzword-copy`)

### Remaining Hits (Triaged / Waived)
| Rule | Count | Status |
|---|---|---|
| `placeholder-label` | 26 | Verified false positive — inputs are wrapped in `<Field label="...">` (`<label><span>...</span><input /></label>`), providing native HTML5 accessible names. |
| `slop-gradient` | 3 | Waived per user request — Gemini-style animated multi-stop focal gradient (`--ai-gradient` and `.shader-fallback-bg`). |
| `template-punctuation` | 7 | Data separators inside trace metadata strings (`vigill_brief · 227 tokens · ANCHOR:GREEN`). |
| `status-dot` | 5 | `SpatialMemoryGraph` legend dots — all marked `aria-hidden="true"` and paired with text labels. |
| `glass-everywhere` | 2 | Scrolled translucent pill header & composer card above full-bleed shaders. |
| `accent-word` | 1 | Primary-colored phrase inside hero headline. |
| `animate-layout` | 2 | Collapsible sidebar width transition (`motion-reduce:transition-none`). |
| `reduced-motion` | 2 | Form wrappers paired with `motion-reduce:animate-none`. |

## Wiring Check (`record.js --check`)
- Kept 47/47 files, 18/18 IDs, 58/64 links, 339/350 handlers.
- The 6 links / 11 handlers flagged as moved correspond strictly to consolidating the duplicated inline `<header>` & mobile `<Sheet>` menus from `App.jsx` and `PublicLanding.jsx` into the shared `PublicNavbar.jsx` (preserving all routes: `/`, `/pricing`, `/support`, `/about`, `/blog`, `#architecture`, `#relay`, `/app`).

## Key Fixes Applied
1. Added `@custom-variant dark (&:where(.dark, .dark *));` in `cloud/src/index.css` so Tailwind `dark:` utilities honor the app's theme toggle.
2. Upgraded Dark Mode to **Gemini Obsidian** (`#0b0c10` / `#14161c` / `#1d2029` / `#272b36`, `#7cb3ff` primary, `#5eead4` ok, `#ff8a8a` destructive) with matching GLSL `baseCanvas` and punchy electric cobalt→cyan→violet→magenta-coral→solar-coral moving gradients.
3. Created `PublicNavbar.jsx` and `ShaderBanner.jsx`; unified Pricing, About, Blog, Support, Legal, Sign-In, and CLI Approval under the exact same design system and live shaders.
4. Added a compact live `handoff` shader status strip to `OverviewView.jsx`.
5. Fixed all 173 bare `text-muted` tokens across 13 files, fixed `<ToolIcon tool={...}>` prop bug in `PublicLanding.jsx`, made all `ToolIcon` SVG fills theme-adaptive (`--tool-light`/`--tool-dark`), replaced Neo-Brutalist `rounded-[2px] border-2` tool chips with rounded pills, and replaced hardcoded hex colors in `Badge.jsx`, `App.jsx`, `PublicPages.jsx`, and `SpatialMemoryGraph.jsx`.

## Rewritten Copy
- `PublicLanding.jsx`: `"Free forever locally — add encrypted"` → `"Free forever locally. Add encrypted"`
- `ConnectDeviceDrawer.jsx`: `"Run this on the device — it opens your browser"` → `"Run this on the device. It opens your browser"`
- `PublicPages.jsx`: Replaced em-dashes and en-dash ranges in legal tables/copy with colons/periods/`to`.

## Not Checked
- Real-device frame-rate profiling on low-end mobile GPUs (verified desktop WebGL in headless Chromium SwiftShader with 0 console errors; off-screen pausing and `prefers-reduced-motion` static fallback are enabled).
- Full authenticated multi-tab walkthrough of every console view (no live user credentials used in headless capture).
