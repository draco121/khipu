# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

- **Solo developers** switching between multiple AI coding tools (Claude Code, Cursor, Antigravity, Codex, Windsurf, and OpenCode) or moving between machines (such as work and home laptops) who want their project context, decisions, and failed attempts carried forward automatically.
- **Engineering teams** sharing verified architectural decisions and project knowledge across teammates through team vaults without exposing unfinished personal drafts.

Both solo developers and engineering teams are treated equally as primary audiences.

## Product Purpose

Khipu is a local-first, cross-vendor shared memory plane for AI coding agents, paired with Khipu Cloud (a zero-knowledge encrypted sync relay, team vaults portal, and managed dreaming option). It eliminates repeating project context when switching tools or laptops and stops assistants from retrying approaches that already failed.

## Positioning

- **Local-first and $0 extra API cost:** Search and recall run locally with pure-Rust lexical + semantic indexing rather than requiring external LLM calls.
- **Code-anchored anti-rot memory:** Memories anchor to normalized AST subtrees across 9 languages (`Rust`, `TS/TSX/JS`, `Python`, `Go`, `Java`, `C`, `C++`, `Ruby`) so stale entries are flagged or evicted automatically when code changes or symbols disappear.
- **Zero-knowledge privacy:** Secrets are scrubbed before hashing or persistence; cloud sync sends authenticated `XChaCha20-Poly1305` ciphertext locked on the user's device.
- **Cross-vendor interoperability:** Works across Claude Code, Cursor, Antigravity, Codex, Windsurf, and OpenCode with a single shared ledger and MCP interface.

## Operating Context

- **Public site (`/` , `/pricing`, `/about`, `/blog`, `/support`, `/privacy`, `/terms`):** Plain-English marketing site introducing Khipu, interactive cross-tool handoff scenarios, benchmark comparisons, product demo video, pricing, docs/FAQ, and enterprise/support contact form.
- **Auth-gated workspace (`/app`, `/app/dream`, `/app/devices`, `/app/daemon`, `/app/teams`, `/app/billing`, `/app/pair`):** Signed-in console for CLI pairing, device revocation, daemon status, Khipu Dream configuration (local, ACP, BYOK, and managed cloud AI), team vaults, and billing.
- **CLI & MCP companion:** Single Rust binary (`khipu`) installed locally via `install.sh` or Cargo, running silently alongside the user's coding tools.

## Capabilities and Constraints

- Confirmed capabilities: local append-only Merkle-CRDT ledger, AST drift verification, negative memory (dead ends), autonomous anti-rot steward, cross-device E2EE sync, team vaults with RBAC keyrings, Khipu Dream (`local`, `acp`, `byok` on Free; `managed` cloud AI on Pro/Team), and Cloudflare Workers + D1 relay API.
- Public marketing pages and auth-gated workspace views are separated; signed-out visitors only see public site pages.
- **Open / undecided facts:**
  - Pricing tiers, limits, and plan packaging (currently Free, Pro, and Team) may still change.
  - Production custom domain is not yet attached (currently deployed on `khipu-cloud.rajeevchourey786.workers.dev`).
  - Stripe live checkout secrets are not yet configured (upgrade requests fall back cleanly to D1).

## Brand Commitments

- **Name:** Khipu (named after the Andean knotted-cord records carried between relay runners).
- **Existing assets:** Wordmark/logo component at `cloud/src/components/KhipuLogo.jsx` and Open Graph image at `cloud/public/og-card.png`.
- **Voice:** Plain-English, direct, and honest about privacy and technical guarantees.

## Evidence on Hand

- Product demo video and poster: `cloud/public/demo/khipu-demo.mp4` and `cloud/public/demo/khipu-demo-poster.png` (source: `cloud/video/khipu-demo.html`).
- Social preview card: `cloud/public/og-card.png`.
- Speed, context-size, and recall benchmark figures referenced in `cloud/src/components/PublicLanding.jsx` (LongMemEval_S, local median lookup, token footprint).
- **Absences not to fabricate:** No customer testimonials, press quotes, third-party customer logos, or published case studies exist yet.

## Product Principles

1. **Zero-touch continuity:** Developers should not manually rewrite context or maintain review queues when hopping between AI tools or laptops.
2. **Privacy by construction:** Credentials never persist in raw form, and synced memory stays encrypted before leaving the user's machine.
3. **Accuracy over volume:** Keep memory small, verified, and anchored to live code rather than accumulating stale notes.
4. **Equal footing for solo and team workflows:** Personal drafts stay private; verified shared decisions scale cleanly into team vaults.

## Accessibility & Inclusion

- Meet standard web accessibility expectations: readable color contrast, full keyboard navigation, and respect for reduced-motion preferences (`prefers-reduced-motion`).
