# Vigill `launch-30d` Campaign Scheduler

Automated 30-day multi-channel campaign orchestrator for **X, Instagram, Threads, Reddit, YouTube, and Product Hunt**, integrating storyboard validation, ElevenLabs + Remotion asset production, the Live Observation & Steering Canvas (`http://127.0.0.1:7440`), and Chrome DevTools MCP publishing.

## Files

- `calendar-30d.json` — Complete 30-day schedule (Days 1–30, 3 platform-tailored items/day, distinct consecutive `(formatId, aspectRatio, primaryTheme)` signatures, `launch-30d` UTMs, and Product Hunt Day 17 launch guard).
- `run-daily.mjs` — Daily pipeline runner polling Canvas state, enforcing `(day, item.id)` idempotency locks, validating storyboards (`validate-storyboard.mjs`), failing closed to `awaiting_composition` for unregistered Remotion compositions, rendering via `render-asset.mjs`, respecting Canvas steering (`paused`, `skipped`, `rejected`, `edit_copy`), invoking `publish-chrome.mjs`, and saving receipts/screenshots to `marketing/campaign/published/`.
- `publish-chrome.mjs` — Standalone Node stdio MCP JSON-RPC client spawning `npx -y chrome-devtools-mcp@latest --autoConnect --userDataDir=/home/rajeevchourey/.var/app/com.google.Chrome/config/google-chrome`, resolving channel tabs dynamically via `list_pages` origin matching, enforcing the Product Hunt Day 17 guard, and failing closed to `awaiting_manual` / `failed` on unreachable Chrome, login/2FA/CAPTCHA gates, or confirmation failures.
- `install-schedule.sh` — Installs and enables `systemd --user` `vigill-campaign-daily.timer` + `vigill-campaign-daily.service`, logging to `~/.vigill/logs/campaign-scheduler.log`.
- `test/scheduler.test.mjs` — Automated unit & dry-run integration tests.

## Usage

```bash
# Dry-run Day 1 (validates storyboards, checks Canvas state & idempotency, never posts live)
node marketing/scheduler/run-daily.mjs --day 1 --dry-run

# Run a single channel with already-rendered assets
node marketing/scheduler/run-daily.mjs --day 1 --skip-render --channel threads

# Run automated scheduler tests
node --test marketing/scheduler/test/scheduler.test.mjs

# Install and enable daily systemd user timer
bash marketing/scheduler/install-schedule.sh
systemctl --user status vigill-campaign-daily.timer
```

## Guardrails

1. **Idempotency:** Each `(day, item.id)` and target platform checks both Canvas `published` status and `marketing/campaign/published/dayXX/<item.id>.receipt.json` before rendering or posting.
2. **Fail-Closed Composition Registry:** Any storyboard requesting an unregistered `compositionId` transitions cleanly to `awaiting_composition` on Canvas without rendering or publishing.
3. **Product Hunt Day 17 Guard:** `publish-chrome.mjs` blocks live Product Hunt launch submission prior to Day 17 unless `--allow-early-ph` is explicitly passed.
4. **Human-Safe Auth Boundary:** Chrome publishing never enters passwords, solves CAPTCHAs, or bypasses 2FA; any auth challenge halts cleanly with `awaiting_manual`.
