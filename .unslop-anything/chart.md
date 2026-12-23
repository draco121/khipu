# Chart

Stack: React 19 + Tailwind CSS v4 + Vite 6 + Three.js + GSAP + Radix UI (`cloud/src/`); Cloudflare Workers + D1 + Workers AI (`cloud/worker/index.js`); Rust 2024 CLI/MCP/Loopback Bridge (`src/*.rs`).
Platforms: web (desktop primary, mobile supported; light-only paper + inverted `#111111` terminal bays).
Visits: on

## Top tasks
1. Install CLI & connect/sync a device (`/` -> `/app` -> `/app/devices`).
2. Browse local memories, workstreams & manage teams/security/billing (`/app`, `/app/memories`, `/app/workstreams`, `/app/teams`, `/app/security`, `/app/billing`).

## Users and context
Solo developers hopping between Claude Code, Cursor, Antigravity, Codex, Windsurf, and OpenCode across laptops, plus engineering teams sharing verified repo decisions — used at a desk daily alongside terminal/IDE, with occasional mobile lookup.

## Brand
- Color: Warm drafting paper `#f4f1ea`, solid white `#ffffff`, pitch ink `#0d0d0d`, terminal bay `#111111`, Signal Vermilion `#ff5a1f` (text `#b83708`), Verified Emerald `#12804a`, Relay Cobalt `#1d4ed8`, Drafting Yellow `#ffd600` (from `DESIGN.md`).
- Type: Self-hosted `Schibsted Grotesk` (display/body) + `JetBrains Mono` (code/tabular figures).
- Keep: `2px solid #0d0d0d` borders, `2px` radius, unblurred hard offset shadows, zero glassmorphism, desktop 3D `BrutalistBackdropWorld` on landing.
- Style: none (custom Neo-Brutalist Drafting System in `DESIGN.md`).

## Accepted
- `heavy-weight` (marketing pages only): `font-black` (900) on marketing display/section headings is part of `DESIGN.md` (app console headings use `700`), owner-approved 2026-12-23.
- `tracked-caps-label`: Mono uppercase badges and footer column labels match `DESIGN.md`, owner-approved 2026-12-23.
- `hover-scale`: `.brutal-press` `-1px,-1px` tactile lift is part of `DESIGN.md`'s Hard-Offset Rule, owner-approved 2026-12-23.
- `invented-stat`: LoCoMo / LongMemEval_S figures on `PublicLanding.jsx` are owner-supplied evidence per `PRODUCT.md`, owner-approved 2026-12-23.

## Off limits
- `BrutalistBackdropWorld` on wide desktop (`>= 1100px` / wide aspect ratio): keep as landing backdrop while hiding/pushing outside frustum on narrow/200%-zoom viewports so text never collides with 3D blocks.
