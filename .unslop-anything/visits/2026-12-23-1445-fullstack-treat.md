Dr. Unslopovich's treatment report
Verdict: Removed the scroll-jacker, dead assets, focus traps, stubbed claims, and backend trust holes across Khipu's web app, Worker API, and Rust engine; public screens and builds are verified clean while authenticated live sessions and runtime performance remain unprofiled.
Stack: React 19 + Vite + Tailwind + Three.js/GSAP + Cloudflare Workers/D1 + Rust 2024 CLI/MCP/Bridge
Reviewed: Public landing (375, 768, 1280, 1920, 640×400 200% zoom), Pricing (1280), Auth gate (1280) rendered live in headless Chromium; console views, Cloud Worker/D1, and Rust engine verified by build, syntax, static scan, wiring check, clippy, and test suite.
Score: 19/24 Outpatient  Task path 4 · Truth 3 · Native fit 3 · States ~3 · Access ~3 · Specificity 3
Performance: Not profiled. Static reductions: `cloud/dist/assets/` shrank from 5.3 MB to 1.4 MB (`index` JS 554 KB -> 306 KB, `motion` 95 KB -> 71 KB); deleted ~6.2 MB of unreferenced assets (`cloud/public/assets/`, `cloud/public/demo/`, `cloud/public/draco/`); removed `lenis` and `@radix-ui/react-tooltip`; added `React.lazy()` + `<Suspense>` code splitting; bounded `/workspace` ciphertext query, added `/sync/pull` pagination, and added D1 cleanup cron (`0 3 * * *`).

Score changes (baseline: `.unslop-anything/visits/2026-12-23-1418-fullstack-review.md` — `11/24 Admitted`)
- Task path 2 -> 4
- Truth 1 -> 3
- Native fit 2 -> 3
- States ~2 -> ~3
- Access ~2 -> ~3
- Specificity 2 -> 3

Changes by area

Frontend (`cloud/src/`, `cloud/public/_headers`, `cloud/package.json`, `cloud/vite.config.js`)
- Accessibility & focus: Added `--color-ok-text: #0f6b3e` and `--color-bad-text: #b91c1c`; restored `:focus-visible` outlines in `CommandPalette.jsx`, `Sheet.jsx`, and `Tabs.jsx`; added `aria-label` on CommandPalette search and `label htmlFor="team-member-identity"` in `TeamsView.jsx`; set `KhipuLogo` `decorative = true` default (`aria-hidden="true"`); enlarged footer/auth-gate links to `min-h-[28px] py-1`; expanded global `@media (prefers-reduced-motion: reduce)` overrides in `index.css`.
- Layout, zoom & visuals: Removed `Lenis` scroll-jacking in `PublicLanding.jsx` (native scroll + `scrollIntoView`); fixed `BrutalistBackdropWorld.jsx` viewport gating (`window.innerWidth < 1100 || halfW < 7.5` for hero/vault blocks, `window.innerWidth < 960 || halfW < 6.5` for demo relay) so 3D perimeter blocks render cleanly on `1280×800` desktop margins and stay hidden on `640×400` (200% zoom), `768px`, and `375px`; fixed mobile `375px` install slab right-edge fade + `title` and explicit 2×2 telemetry grid borders; tightened `PricingPage.jsx` spacing so all 3 cards + bottom shadows fit inside `1280×800` (`bottom: 739 / 800`) and shortened `plans.js` Free 3rd bullet so all 4th-row checkmarks align horizontally (`lastLiTop: 616` across all 3 cards); replaced `transition-all` with `transition-shadow` / `transition-transform` (`scaleX`); added `React.lazy()` + `<Suspense>` code splitting and URL-synced `?view=map|log` in `App.jsx`; removed dead imports/helpers and deleted 6.2 MB of unreferenced `cloud/public/{assets,demo,draco}`.
- Consistency & auth/bridge resilience: Unified console drawers/views onto flat Neo-Brutalist `2px` radius/border solid tokens (removing nested double borders in `BillingView.jsx` and circular legend dots in `SpatialMemoryGraph.jsx`); updated auth-gate subtitle to carry Khipu's memory-ledger identity; fixed `auth.js` logout-vs-refresh race (`authGeneration`), only clearing sessions on `401`/`403`, and wired `applySessionTokens` on password change; hardened `lib/bridge.js` (`normalizePort`, 10s `AbortController` timeout, clears credentials on `401`); replaced `"Something went wrong"` and wrong `invalid_name` messages in `lib/errors.js`.
- Security headers: Added `Strict-Transport-Security` and `Content-Security-Policy` (allowing `http://127.0.0.1:*` / `http://localhost:*` bridge) in `cloud/public/_headers`.

Cloud Backend (`cloud/schema.sql`, `cloud/wrangler.toml`, `cloud/worker/index.js`)
- Schema & cron: Added `users.email_verified`, `refresh_tokens.device_id` + index, and `billing_events.stripe_event_id` + unique partial index in `schema.sql`; added `[triggers] crons = ["0 3 * * *"]` in `wrangler.toml` and `scheduled()` cleanup in `worker/index.js`.
- Auth & crypto hardening: Upgraded `timingSafeEqualStr` to `crypto.subtle.timingSafeEqual`; enforced `alg === 'HS256'` and `nbf` in `verifyJwt`; removed hardcoded `emailVerified: true`; capped login password at 128 chars with dummy PBKDF2 for unknown emails; bound refresh tokens to `device_id` and revoked tokens on device revoke/delete and password change; matched `findActiveOrgMembership` and `GET /orgs` strictly by `uid`.
- Data bounds, webhooks & honesty: Aligned `PLAN_CATALOG` (6 AI tools); enforced JSON body byte limits (`readJsonBody` + `bodyErrorResp`); added `HEX_EVEN_RE`, `nextMonotonicSeq`, `/workspace` bounded `LENGTH`/`SUBSTR` aggregation across all active devices, `/sync/push` active-device check, `/sync/pull` pagination (`LIMIT` default 100 / max 250 + `hasMore`), `/sync/compact` `doc_id` delete + 404 on missing `keepDigest`, CLI auth rate limits & `status === 'pending'` check, org admin-over-admin guard and `pending_keys` handling, honest `test_ping` webhook test event, Stripe `stripeCustomerId` reuse / `payment_status === 'paid'` / `stripe_event_id` deduplication, Dream rate limits + `dryRun` cap + managed run dedupe, sanitized HTTP 500s, and `withSecurityHeaders` around `env.ASSETS.fetch`.

Rust Engine (`src/*.rs`)
- Security & integrity: `security.rs` warns on invalid DLP regex, escapes XML tag breakouts, writes temp Ed25519 keys atomically (`0o600`), rejects `signature: None` when verifying key is present, and adds `sign_bytes_hex` / `verify_bytes_hex`. `sync.rs` signs & verifies `TeamEncryptedBundle` and pushes Git once in `remote_sync`. `anchor.rs` canonicalizes and contains paths inside the repo (`resolve_safe_repo_path`). `hydrate.rs` adds `xml_escape()` and safe XML closing tag truncation. `daemon.rs` escapes XML/quotes and adds `is_daemon_running()`.
- Ledger, bridge, MCP & background tasks: `ledger.rs` adds `is_auto_invariant` column/migration, verifies events before mutating SQLite in a transactional `rebuild_index()` preserving freshness metadata, deletes prior FTS5 rows before replace, scrubs workstreams/tags with policy, narrows successor lookup with SQL `LIKE`, and fixes `"last year"` / modal `"may"` temporal parsing. `steward.rs` updates `is_auto_invariant` flags and adds `"don"` polarity guard. `bridge.rs` uses atomic `0o600` token creation, 32-connection cap, bounded headers (8 KB / 64 max), removes wildcard `*.workers.dev` CORS origin, strict `Content-Length`, and `400` on invalid handoff JSON/profile. `mcp.rs` validates `jsonrpc == "2.0"`, clamps `trust_tier`, removes double-recall/double-RRF, and errors on unknown tools. `dream.rs` uses atomic `0o600` save, fixes `min_new_capsules` (`&&` -> `||`), `"don"` polarity, 45s timeouts, `x-goog-api-key` header (scrubbed URLs in errors), and dream cluster dedupe. `cloud.rs` uses atomic `0o600` save, caps `pushed_event_keys` at 50,000, adds 15s login timeouts, passes `deviceId` on pull, and uses `daemon::is_daemon_running`. `watch.rs` checks `idle_minutes` before idle dream. `federation.rs` scrubs with policy and enforces a 5s timeout with child kill. `presence.rs` reaps spawned notification processes. `error.rs` includes `{0}` in `Io`/`Json`/`Sqlite` messages. `tap.rs` deduplicates `GLOBAL_RULE_BLOCK = POINTER_BLOCK`.

Verification results
- `node --check cloud/worker/index.js`: exit 0 (`WORKER_SYNTAX_OK`).
- `cd cloud && node ./node_modules/vite/bin/vite.js build`: exit 0 (`built in 10.49s`).
- `cargo fmt && CARGO_BUILD_WARNINGS=deny cargo clippy --all-targets && cargo test`: exit 0 (0 clippy warnings; 60 unit + 4 `cli_and_mcp` + 8 `integration` + 1 doctest passing).
- `node .agent/skills/unslop-anything/scripts/detect.js cloud/src`: `34 findings in 12 of 35 files (25 noticeable, 9 minor)` (down from 72; 0 critical, 0 `focus-removed`, 0 `oops-error`, 0 `heavy-weight`, 0 `transition-all`, 0 `em-dash`, 0 `status-dot`). Remaining 34: 25 `placeholder-label` false positives wrapped by `<Field>` `<label>`, 4 `reduced-motion` covered by global `index.css` `@media (prefers-reduced-motion: reduce)`, and 5 minor `template-punctuation`.
- `node .agent/skills/unslop-anything/scripts/record.js --check --file .unslop-anything/wiring.json`: `47/47 links, 313/320 handlers, 18/18 ids, 36/36 files`. The 7 flagged handlers are strictly the 6 intentionally renamed `setOverviewMode` -> `setOverviewModeAndUrl` (URL-synced overview state) and 1 removed Lenis `onTick`.
- Chromium DOM probe (`prefers-reduced-motion: reduce`, 7 targets): `noName: 0`, `small: []`, `clipped: 0`, `contrastFailTotal: 0`, `pageOverflow <= 0`.
- Recaptured screenshots inspected (`after-landing-1280.png`, `after-landing-375.png`, `after-landing-zoom200.png`, `after-pricing-1280.png`, `after-app-auth-1280.png`): 3D perimeter blocks frame `1280×800` margins cleanly and stay hidden at `640×400`; mobile install command fades cleanly on the right edge; pricing cards fit above the fold with shadows (`bottom: 739 / 800`, `lastLiTop: 616` across all 3 cards); auth gate shows Khipu-specific copy. (Note: `http://127.0.0.1:37367/install.sh` in the screenshot reflects the local static server origin because `installCommand` is now dynamic `window.location.origin`.)

Self-check
1. **Cover the logo:** Landing, Pricing, and the Auth gate now carry Khipu's memory/coding identity after updating the auth-gate subtitle from generic workspace copy to `"Encrypted memory ledger across your coding tools and devices."`
2. **The neighbor test:** The 3D axonometric perimeter blocks, knotted-cord mark, inverted `$ curl` install slab, and 4-metric recall ribbon distinguish the landing page; tightening Pricing so all 3 cards + shadows fit cleanly with pixel-aligned 4th bullets and grounding Auth copy stops those screens from reading like a stock SaaS starter kit.
3. **Count the containers:** Down — removed nested double borders on `BillingView` plan cards, removed translucent overlays and unused tooltip/drawer chrome, and deleted 6.2 MB of unreferenced assets.
4. **Count the colors:** Every color carries a role: ink `#0d0d0d`, drafting paper `#f4f1ea`, primary action `#ff5a1f`, Popular highlight `#ffd600`, and accessible ok/bad text tokens (`--color-ok-text` `#0f6b3e`, `--color-bad-text` `#b91c1c`).
5. **Find the dots:** Circular `status-dot` indicators are gone; `SpatialMemoryGraph` uses 2px-bordered square swatches paired with text labels, and badges pair icon + text.
6. **Find the task:** Hero CTA and `$ curl` install slab sit above the fold on 1280px and 375px with zero overlap; all 3 pricing cards and CTAs fit above the fold at `1280×800`; Overview map/log mode syncs to URL `?view=map|log`.
7. **Run the detector & wiring check:** `detect.js cloud/src` dropped 72 -> 34 findings (0 critical; 25 `<Field>`-wrapped `placeholder-label`, 4 globally handled `reduced-motion`, 5 minor `template-punctuation`); `record.js --check` kept 47/47 links, 313/320 handlers (6 renamed `setOverviewMode` -> `setOverviewModeAndUrl`, 1 removed Lenis `onTick`), 18/18 ids, 36/36 files.
8. **The fresh look:** Fresh-Context Visual Reviewer (`8eb9a9ef-94ba-4100-9737-8948c7c96a51`) flagged the mobile `curl` hard-clip, pricing bottom CTA clipping and 4th-bullet wrap misalignment at 1280px, generic auth subtitle, and bare hero; we fixed all four plus the `halfW < 7.5` threshold that had hidden the 3D perimeter blocks at `1280×800`, rebuilt, and re-verified all 5 screenshots.
9. **Not checked:** Runtime performance / Lighthouse / WebGL FPS profiling, authenticated console routes with a live D1 session, dark mode (unsupported), live screen reader narration, production D1 schema migration + Stripe/GitHub webhook delivery, and `src/watch.rs` skipping recursive `target/`/`node_modules/` watches or offloading cloud sync off the watcher loop.

Waived
- `heavy-weight` (`font-black` 900) kept on marketing headlines only (console uses `font-bold` 700), per `.unslop-anything/chart.md`.
- `tracked-caps-label` mono uppercase badges/footer headers kept as Neo-Brutalist drafting signature, recorded in `.unslop-anything/config.json`.
- `hover-scale` false positive on `.brutal-press` `-1px` tactile lift kept, recorded in `.unslop-anything/config.json`.
- Square `2px`-bordered legend swatches kept instead of circular dots, per `.unslop-anything/chart.md`.
- LoCoMo/LongMemEval benchmark stats kept on `PublicLanding.jsx` as owner-supplied evidence (`invented-stat` ignored in `.unslop-anything/config.json`).

Rewritten
- `cloud/src/components/PublicLanding.jsx` "No — never pushed to team vault" -> "No, never pushed to team vault" (`em-dash`)
- `cloud/src/components/PublicLanding.jsx` "relay into a fresh 1:40 PM session — dead end excluded." -> "relay into a fresh 1:40 PM session, dead end excluded." (`em-dash`)
- `cloud/src/components/PublicLanding.jsx` "GitHub PR merges and CI signals sync straight into teammates’ tools." -> "GitHub PR merges and CI signals stream into your team vault dashboard." (`truthfulness`)
- `cloud/src/components/PublicLanding.jsx` "curl -fsSL https://khipu.dev/install.sh | sh" -> "`curl -fsSL ${resolvedOrigin}/install.sh | sh`" (`truthfulness / domain mismatch`)
- `cloud/src/App.jsx` "curl -fsSL https://khipu.dev/install.sh | sh" -> "`curl -fsSL ${origin}/install.sh | sh`" (`truthfulness / domain mismatch`)
- `cloud/src/App.jsx` "Alex Rivera" -> "Your name" (`placeholder-content`)
- `cloud/src/App.jsx` "Your private workspace across all your devices." -> "Encrypted memory ledger across your coding tools and devices." (`specificity / unrelated-product test`)
- `cloud/src/components/OnboardingSlideshow.jsx` "No credit card required" -> "Free tier starts without billing" (`reassurance-note`)
- `cloud/src/components/PricingPage.jsx` "Alex Rivera" / "alex@company.com" -> "Your name" / "you@company.com" (`placeholder-content`)
- `cloud/src/lib/plans.js` "Dream cleanup with your own key or agent" -> "Dream cleanup (BYO key or agent)" (`baseline alignment / conciseness`)
- `cloud/src/components/PublicPages.jsx` "Sam Patel" / "sam@company.com" -> "Your name" / "you@company.com" (`placeholder-content`)
- `cloud/src/components/TeamsView.jsx` "Send test" / "Sending..." -> "Record test event" / "Recording..." (`truthfulness`)
- `cloud/src/components/SecurityView.jsx` "Raw input (stays in your browser — never sent anywhere)" -> "Raw input (stays in your browser, never sent anywhere)" (`em-dash`)
- `cloud/src/components/SettingsView.jsx` "Password changed." -> "Password changed. Other signed-in sessions were revoked." (`truthfulness / security feedback`)
- `cloud/src/lib/errors.js` "Enter a device name." -> "Enter a valid name." (`wrong error message on contact forms`)
- `cloud/src/lib/errors.js` "Something went wrong on our side. Try again shortly." -> "Server error. Wait a moment and try again." (`oops-error`)
- `cloud/src/lib/errors.js` "Something went wrong. Try again." -> "Request could not be completed. Check your connection and try again." (`oops-error`)
- `cloud/worker/index.js` "'Webhook test signal verified'" -> "'Synthetic test signal (dashboard check)'" (`truthfulness`)

Not checked
- Performance not profiled (no Lighthouse, WebGL FPS, React render profiling, or Worker latency load test).
- Authenticated console screens (`OverviewView`, `MemoriesView`, `WorkstreamsView`, `DevicesView`, `DreamView`, `TeamsView`, `SecurityView`, `BillingView`, `SettingsView`) were not rendered live against a real authenticated backend session.
- Dark mode is not implemented/supported in this app.
- Screen reader live narration (VoiceOver/NVDA/Orca) was not run.
- Production Cloudflare D1 migrations (`users.email_verified`, `refresh_tokens.device_id`, `billing_events.stripe_event_id` + indexes) and live Stripe/GitHub webhook deliveries were not executed.
- `src/watch.rs` still recursively watches directories without skipping `target/`/`node_modules/` and runs cloud sync synchronously on the watcher loop (deferred to keep diffs minimal).
