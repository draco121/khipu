# Chart

Stack: React 19 + Tailwind CSS v4 + Vite 6 + GSAP ScrollTrigger + Motion + Radix UI (`cloud/src/`); Cloudflare Workers + D1 + Workers AI (`cloud/worker/index.js`); Rust 2024 CLI/MCP/Loopback Bridge (`src/*.rs`).
Platforms: web (desktop primary, mobile supported, adaptive scaling up to 27-inch QHD `2560x1440`; Mineral Paper light + Obsidian Ink dark).
Visits: on

## Top tasks
1. Install CLI & connect/sync a device (`/` -> `/app` -> `/app/devices`).
2. Browse local memories, workstreams & manage teams/security/billing (`/app`, `/app/memories`, `/app/workstreams`, `/app/teams`, `/app/security`, `/app/billing`).

## Users and context
Developers using any MCP-compatible AI coding agent on any machine (laptops, SSH boxes, cloud workspaces), plus engineering teams sharing verified repo decisions.

## Brand (LOCKED — enforced by `cloud/test/unit/design-tokens.test.js` and `DESIGN.md`)
- Color (Light — Mineral Paper): `--background: #fafaf9`, `--foreground: #14151a`, `--surface-low: #f3f3f1`, `--surface: #eaeae6`, `--surface-high: #e0e0da`, `--primary: #2563eb`, `--primary-container: #dbeafe`, `--on-primary-container: #172554`, `--muted-foreground: #474b57`, `--ok: #059669`, `--destructive: #c81e1e`, `--border: #e2e2dd`.
- Color (Dark — Obsidian Ink): `--background: #090a0f`, `--foreground: #f1f3f9`, `--surface-low: #11131a`, `--surface: #181b25`, `--surface-high: #222634`, `--primary: #60a5fa`, `--primary-container: #172c54`, `--on-primary-container: #dbeafe`, `--muted-foreground: #adb5c8`, `--ok: #34d399`, `--destructive: #ff8a8a`, `--border: #232736`.
- Gradient mechanism: Official 4-color Gemini spark ramp (`#4285f4`, `#34a853`, `#fbbc04`, `#ea4335`).
- Type: Self-hosted `Plus Jakarta Sans` (display/body, `-0.03em` display tracking) + `JetBrains Mono` (code/tabular metrics). All font sizes and container widths in `rem` with adaptive scaling at `>=1680px` and `>=1920px`.
- Cards: Frosted tonal surfaces (`rounded-[24px] bg-surface-low/84 backdrop-blur-xl border border-border/70`) with clipped `<CardBackdropArt />` SVG artwork complementing the continuous backdrop shader — no corner icon-in-a-square boxes.
- Motion: Intentional `ScrollyStage` scroll choreography, M3 emphasized easing (`cubic-bezier(0.2, 0, 0, 1)`), and spring transitions respecting `prefers-reduced-motion`.
- Style: Google Gemini-inspired Mineral Paper / Obsidian Ink (`DESIGN.md`).

## Accepted
- `glass-everywhere`: Frosted tonal surfaces over the single unbroken WebGL dot-matrix/ASCII shader are intentional per `DESIGN.md`.
- `entrance-everywhere`: Gentle M3 spring reveals (`GENTLE_SPRING`) on landing sections are intentional per `DESIGN.md`.
- `accent-word`: Primary-blue focal phrase in the hero headline is intentional per `DESIGN.md`.
- `tracked-caps-label`: Mono uppercase badges and footer column labels match `DESIGN.md`.
- `hover-scale`: Subtle hover lift/scale on interactive Gemini cards matches `DESIGN.md`.
- `invented-stat`: LoCoMo / LongMemEval_S figures on `PublicLanding.jsx` are owner-supplied evidence.

## Off limits
- Replacing the locked Mineral Paper / Obsidian Ink tokens, 4-color Gemini gradient, `ScrollyStage` scrolling choreography, or continuous WebGL dot-matrix/ASCII shader without explicit owner request.
