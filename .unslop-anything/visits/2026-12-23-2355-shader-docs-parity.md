# Vigill Frontend Audit — Shader Alignment, Continuous Backdrop & DocsApp Parity

- **Date:** 2026-12-23
- **Scope:** `cloud/src/` (all public routes, standalone `DocsApp`, continuous landing canvas, shader library)

## 1. Shader System Audit
- **Removed:** all non-Dot-Matrix / non-ASCII shaders (`hero`, `deconstruct`, `handoff`, `sanctuary` fluid blobs) and `accentValue` prop.
- **Kept strictly 2 aligned shader languages** fed by the official 4-color Gemini icon palette (`#4285F4` → `#34A853` → `#FBBC04` → `#EA4335` → `#4285F4`):
  - `dot-matrix` (`12px * dpr`, pure anti-aliased LED dot lattice)
  - `ascii` (`13x19px * dpr`, `JetBrains Mono` 16-glyph atlas)
  - `landing-continuous` (composes `evalDotMatrix` + `evalAscii` on one unbroken canvas via `u_mode` and `u_calm`)
- **Legacy reference grep:** 0 occurrences of deleted shader IDs or `accentValue`.
- **Bundle size delta:** `index.js` reduced from `371.92 kB` → `360.55 kB`.

## 2. Continuous Landing Backdrop
- `ScrollyStage.jsx` converted to transparent choreography (`bg-transparent`) with zero per-section canvas.
- Single persistent fixed `<ShaderCanvas shaderId="landing-continuous" />` mounted behind all 5 acts (`canvases: 1` verified programmatically in Chromium).
- Act 4 (`#proof`) made transparent with frosted tonal cards (`bg-surface-low/86 backdrop-blur-md`) so zero horizontal breaks occur while scrolling.

## 3. DocsApp Alignment (Technical & Philosophical)
- Removed ad-hoc inline rainbow strip (`rainbowDivs: 0` verified across all routes).
- Matched translucent pill header (`65px` exact parity with `PublicNavbar`), shared `<Badge variant="accent">`, shared `<Input />` search pill, `rounded-full` sidebar pills with `.vigill-knot` active dot, `rounded-[16px]` hairline cards/code blocks/tables, `.cord-line` right TOC rail, breadcrumb navigation, and compact `ascii` `ShaderBanner` (`calmValue={0.36}`).

## 4. Automated Programmatic Token Parity (Chromium, 6 Routes × 2 Themes)
Verified exact identity on `/`, `/features`, `/about`, `/docs`, `/pricing`, `/support` in both Dark & Light modes:
- Dark: `--background: #090a0f`, `--foreground: #f1f3f9`, `--surface-low: #11131a`, `--primary: #60a5fa`, `--border: #232736`, `Plus Jakarta Sans` body & `h1`, `canvases: 1`, `rainbowDivs: 0`, `headerH: 65px` (fixed 1px border-box diff in `DocsApp`).
- Light: `--background: #fafaf9`, `--foreground: #14151a`, `--surface-low: #f3f3f1`, `--primary: #2563eb`, `--border: #e2e2dd`, `Plus Jakarta Sans` body & `h1`, `canvases: 1`, `rainbowDivs: 0`, `headerH: 65px`.
- Console / WebGL errors: **NONE** across all routes.

## 5. `unslop-anything` Detector & Tests
- Detector (`detect.js --platform web`): `0` `slop-gradient`, `0` `transition-all`, `0` `em-dash`, `0` `sparkle-icon`, `0` `buzzword-copy`. Remaining hits are `<Field label>` false positives (`placeholder-label`: 26), trace metadata dots (`template-punctuation`: 13), `aria-hidden` knotted-cord/legend dots (`status-dot`: 10), scrolled pill blur (`glass-everywhere`: 2), hero accent phrase (`accent-word`: 1), and `motion-reduce` wrappers (3).
- Cloud unit/integration tests: **10/10 pass**.
