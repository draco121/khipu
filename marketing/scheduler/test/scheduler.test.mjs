import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createCanvasServer } from '../../canvas/server.mjs';
import {
  detectAuthOrChallenge,
  fitInstagramCaption,
  parseListPagesResponse,
  publishViaChrome,
  resolveChannelPage,
} from '../publish-chrome.mjs';
import {
  analyzeCalendarOverlaps,
  buildStoryboardFromCalendarItem,
  loadExistingPublishedInventory,
  REGISTERED_COMPOSITIONS,
  runDailyCampaign,
} from '../run-daily.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '../../..');
const CALENDAR_PATH = path.join(REPO_ROOT, 'marketing/scheduler/calendar-30d.json');
const VALIDATOR_PATH = path.join(REPO_ROOT, 'marketing/remotion-studio/scripts/validate-storyboard.mjs');
const TEST_SECRET = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';

function makeMockMcp({ pages = [], onCallTool } = {}) {
  const calls = [];
  return {
    calls,
    async connect() {},
    async close() {},
    async callTool(name, args) {
      calls.push({ name, args });
      if (name === 'list_pages') {
        return { pages };
      }
      if (name === 'select_page') {
        return { content: [{ type: 'text', text: `Selected ${args.pageId}` }] };
      }
      if (onCallTool) {
        return onCallTool(name, args, calls);
      }
      return { content: [{ type: 'text', text: '' }] };
    },
  };
}

describe('M4 Calendar Integrity (calendar-30d.json)', () => {
  const calendar = JSON.parse(fs.readFileSync(CALENDAR_PATH, 'utf8'));
  const allItems = calendar.days.flatMap((d) => d.items);

  it('covers all 30 days with platform-tailored items per day', () => {
    assert.equal(calendar.campaignId, 'launch-30d');
    assert.equal(calendar.productHuntLaunchDay, 17);
    assert.equal(calendar.days.length, 30);

    for (let idx = 0; idx < 30; idx++) {
      const dayObj = calendar.days[idx];
      assert.equal(dayObj.day, idx + 1);
      if (dayObj.day === 1) {
        assert.equal(dayObj.items.length, 5, 'Day 1 item count (IG, X, Threads, YouTube Wide, YouTube Short)');
      } else {
        assert.ok(dayObj.items.length >= 2 && dayObj.items.length <= 4, `Day ${dayObj.day} item count`);
      }
    }
  });

  it('matches Day 1 deterministic publish matrix with non-overlapping YouTube angle', () => {
    const day1 = calendar.days[0].items;
    assert.equal(day1.length, 5);

    const reel = day1.find((i) => i.id === 'day01-reel-context-rot');
    assert.ok(reel);
    assert.equal(reel.platform, 'instagram');
    assert.equal(reel.aspectRatio, '9:16');
    assert.equal(
      reel.utmUrl,
      'https://vigill.dev/?utm_source=instagram&utm_medium=reel&utm_campaign=launch-30d&utm_content=day01-reel-context-rot'
    );

    const wide = day1.find((i) => i.id === 'day01-wide-proof');
    assert.ok(wide);
    assert.equal(wide.platform, 'x');
    assert.deepEqual(wide.secondaryPlatforms, []);
    assert.equal(wide.aspectRatio, '16:9');
    assert.equal(
      wide.platformUtmUrls.x,
      'https://vigill.dev/benchmarks?utm_source=x&utm_medium=video&utm_campaign=launch-30d&utm_content=day01-wide-proof'
    );

    const yt = day1.find((i) => i.id === 'day01-yt-benchmarks-abstention');
    assert.ok(yt);
    assert.equal(yt.platform, 'youtube');
    assert.equal(yt.compositionId, 'VigillFormatC-DataSlam');
    assert.equal(yt.aspectRatio, '16:9');
    assert.equal(
      yt.utmUrl,
      'https://vigill.dev/benchmarks?utm_source=youtube&utm_medium=video&utm_campaign=launch-30d&utm_content=day01-yt-benchmarks-abstention'
    );

    const carousel = day1.find((i) => i.id === 'day01-carousel');
    assert.ok(carousel);
    assert.equal(carousel.platform, 'threads');
    assert.equal(carousel.aspectRatio, '4:5');
    assert.ok(carousel.caption.length <= 500, 'Threads Day 1 caption <= 500 chars');
    assert.equal(
      carousel.utmUrl,
      'https://vigill.dev/?utm_source=threads&utm_medium=carousel&utm_campaign=launch-30d&utm_content=day01-carousel'
    );
  });

  it('enforces distinct consecutive (formatId|aspectRatio|primaryTheme) signatures', () => {
    for (let i = 0; i < allItems.length; i++) {
      for (let j = i + 1; j < allItems.length; j++) {
        const a = allItems[i];
        const b = allItems[j];
        if (a.repurposedFrom === b.id || b.repurposedFrom === a.id) continue;
        if (Math.abs(a.day - b.day) <= 1) {
          const sigA = `${a.formatId}|${a.aspectRatio}|${a.primaryTheme}`;
          const sigB = `${b.formatId}|${b.aspectRatio}|${b.primaryTheme}`;
          assert.notEqual(sigA, sigB, `Collision between ${a.id} and ${b.id}`);
        }
      }
    }
  });

  it('enforces valid launch-30d UTMs, Threads <=500 chars, Day 17 PH guard, and zero slop/leaks', () => {
    const allowedSources = new Set(['x', 'threads', 'instagram', 'reddit', 'youtube', 'producthunt']);
    const allowedMediums = new Set(['reel', 'video', 'short', 'carousel', 'social', 'community', 'launch']);
    const badTextRe =
      /(~\/\.vigill|\.vigill\/brain|links_specialized|\[REDACTED:|cli-brief-recall|cli-impact-redact|game[- ]changer|supercharge|unlock|revolutionize|delve|binary\s+size|file\s+size|tiny\s+binary)/i;

    for (const item of allItems) {
      assert.ok(REGISTERED_COMPOSITIONS.has(item.compositionId), `Registered composition for ${item.id}`);

      if (item.platform === 'producthunt') {
        assert.ok(item.day >= 17, `Product Hunt launch item ${item.id} must be Day >= 17`);
        assert.equal(item.requiresDay, 17);
      }

      if (item.platform === 'threads' || (item.secondaryPlatforms || []).includes('threads')) {
        assert.ok(item.caption.length <= 500, `Threads caption <= 500 chars for ${item.id} (${item.caption.length})`);
      }

      for (const [plat, urlStr] of Object.entries(item.platformUtmUrls || { [item.platform]: item.utmUrl })) {
        const u = new URL(urlStr);
        assert.equal(u.origin, 'https://vigill.dev');
        assert.equal(u.searchParams.get('utm_campaign'), 'launch-30d');
        assert.ok(allowedSources.has(u.searchParams.get('utm_source')));
        assert.equal(u.searchParams.get('utm_source'), plat);
        assert.ok(allowedMediums.has(u.searchParams.get('utm_medium')));
        assert.equal(u.searchParams.get('utm_content'), item.id);
      }

      const serialized = JSON.stringify(item);
      assert.equal(badTextRe.test(serialized), false, `Forbidden pattern in ${item.id}`);
    }
  });

  it('produces storyboards across all 30 days that pass validate-storyboard.mjs', () => {
    const tmpSbDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vigill-cal-sb-'));
    const tmpRepDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vigill-cal-rep-'));
    try {
      for (const item of allItems) {
        const targetDir = item.repurposedFrom ? tmpRepDir : tmpSbDir;
        const sbPath = path.join(targetDir, `${item.id}.json`);
        const repoSb = path.join(REPO_ROOT, item.storyboardPath);
        if (fs.existsSync(repoSb)) {
          fs.copyFileSync(repoSb, sbPath);
        } else {
          const sb = buildStoryboardFromCalendarItem(item);
          fs.writeFileSync(sbPath, JSON.stringify(sb, null, 2));
        }
      }
      const res = spawnSync('node', [VALIDATOR_PATH, '--dir', tmpSbDir, '--history-dir', tmpSbDir], {
        cwd: REPO_ROOT,
        encoding: 'utf8',
      });
      assert.equal(res.status, 0, `validate-storyboard failed:\n${res.stdout}\n${res.stderr}`);

      const emptyRepHist = fs.mkdtempSync(path.join(os.tmpdir(), 'vigill-rep-hist-'));
      try {
        const repRes = spawnSync('node', [VALIDATOR_PATH, '--dir', tmpRepDir, '--history-dir', emptyRepHist], {
          cwd: REPO_ROOT,
          encoding: 'utf8',
        });
        assert.equal(repRes.status, 0, `validate-storyboard (repurposed) failed:\n${repRes.stdout}\n${repRes.stderr}`);
      } finally {
        fs.rmSync(emptyRepHist, { recursive: true, force: true });
      }
    } finally {
      fs.rmSync(tmpSbDir, { recursive: true, force: true });
      fs.rmSync(tmpRepDir, { recursive: true, force: true });
    }
  });

  it('has zero pending topic/hook overlaps against existing-published.json', () => {
    const inventoryData = loadExistingPublishedInventory(REPO_ROOT);
    const overlaps = analyzeCalendarOverlaps(calendar, inventoryData);
    assert.equal(overlaps.length, 0, `Unexpected calendar overlaps: ${JSON.stringify(overlaps)}`);
  });
});

describe('M4 publish-chrome.mjs Fail-Closed Safety & Dynamic Origin Matching', () => {
  it('resolves channels dynamically via list_pages URL origin regardless of numeric tab ID', () => {
    const pages = parseListPagesResponse({
      content: [
        { type: 'text', text: '42: https://www.threads.com/@vigill.dev\n77: https://x.com/home [selected]\n91: https://www.instagram.com/' },
      ],
    });
    assert.equal(resolveChannelPage(pages, 'x')?.pageId, 77);
    assert.equal(resolveChannelPage(pages, 'threads')?.pageId, 42);
    assert.equal(resolveChannelPage(pages, 'instagram')?.pageId, 91);
    assert.equal(resolveChannelPage(pages, 'youtube'), null);
  });

  it('enforces Product Hunt Day 17 guard unless allowEarlyProductHunt override is set', async () => {
    let connected = false;
    const mcpClient = {
      async connect() {
        connected = true;
      },
      async close() {},
    };
    const blocked = await publishViaChrome({
      platform: 'producthunt',
      day: 1,
      caption: 'Test',
      mcpClient,
    });
    assert.equal(blocked.status, 'awaiting_manual');
    assert.equal(blocked.guardBlocked, true);
    assert.equal(connected, false);

    const earlyAllowed = await publishViaChrome({
      platform: 'producthunt',
      day: 1,
      allowEarlyProductHunt: true,
      caption: 'Test',
      mcpClient: makeMockMcp({
        pages: [{ pageId: 88, url: 'https://www.producthunt.com/products/vigill/vigill/launch-day' }],
        onCallTool: (name) => {
          if (name === 'take_snapshot') {
            return { content: [{ type: 'text', text: 'uid=1_1 button "Launch now"' }] };
          }
          return { content: [{ type: 'text', text: 'ok' }] };
        },
      }),
    });
    assert.equal(earlyAllowed.status, 'published');
  });

  it('fails closed to awaiting_manual when Chrome is unreachable or tab is missing', async () => {
    const unreachable = await publishViaChrome({
      platform: 'x',
      day: 1,
      caption: 'Hello',
      mcpClient: {
        async connect() {
          throw new Error('ECONNREFUSED autoConnect');
        },
        async close() {},
      },
    });
    assert.equal(unreachable.status, 'awaiting_manual');
    assert.match(unreachable.error, /unreachable|fail-closed/i);

    const missingTab = await publishViaChrome({
      platform: 'reddit',
      day: 9,
      caption: 'Hello',
      mcpClient: makeMockMcp({ pages: [{ pageId: 10, url: 'https://x.com/home' }] }),
    });
    assert.equal(missingTab.status, 'awaiting_manual');
    assert.match(missingTab.error, /No open Chrome tab/);
  });

  it('fails closed to awaiting_manual on login, 2FA, or CAPTCHA without typing credentials', async () => {
    assert.equal(detectAuthOrChallenge('uid=1 textbox "Password"', 'https://x.com/i/flow/login').blocked, true);
    assert.equal(detectAuthOrChallenge('Verify you are human', 'https://www.reddit.com/').blocked, true);

    const mcp = makeMockMcp({
      pages: [{ pageId: 55, url: 'https://x.com/i/flow/login' }],
      onCallTool: (name) => {
        if (name === 'take_snapshot') {
          return { content: [{ type: 'text', text: 'uid=2_1 heading "Sign in to X"\nuid=2_2 textbox "Password"' }] };
        }
        return { content: [{ type: 'text', text: '' }] };
      },
    });

    const res = await publishViaChrome({
      platform: 'x',
      day: 1,
      caption: 'Test',
      mcpClient: mcp,
    });
    assert.equal(res.status, 'awaiting_manual');
    assert.equal(mcp.calls.some((c) => c.name === 'fill' || c.name === 'click'), false);
  });

  it('fails closed when submit confirmation fails without retrying submit', async () => {
    const mcp = makeMockMcp({
      pages: [{ pageId: 19, url: 'https://www.instagram.com/' }],
      onCallTool: (name) => {
        if (name === 'take_snapshot') {
          return {
            content: [
              {
                type: 'text',
                text: 'uid=1_1 button "Create"\nuid=1_2 button "Select from computer"\nuid=1_3 button "Next"\nuid=1_4 textbox "Write a caption"\nuid=1_5 button "Share"',
              },
            ],
          };
        }
        if (name === 'wait_for') {
          throw new Error('Timed out waiting for confirmation');
        }
        return { content: [{ type: 'text', text: 'ok' }] };
      },
    });

    const res = await publishViaChrome({
      platform: 'instagram',
      day: 1,
      mediaFiles: ['/tmp/demo.mp4'],
      caption: 'Test reel',
      mcpClient: mcp,
    });
    assert.equal(res.status, 'awaiting_manual');
    const shareClicks = mcp.calls.filter((c) => c.name === 'click' && c.args.uid === '1_5');
    assert.equal(shareClicks.length, 1);
  });
});

describe('M4 run-daily.mjs Dry-Run, Idempotency, Paused & Fail-Closed Gates', () => {
  let tmpRoot;
  let canvasServer;
  let canvasUrl;

  before(async () => {
    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'vigill-sched-test-'));
    const marketingDir = path.join(tmpRoot, 'marketing');
    fs.mkdirSync(path.join(marketingDir, 'campaign', 'storyboards'), { recursive: true });
    fs.mkdirSync(path.join(marketingDir, 'campaign', 'published'), { recursive: true });
    fs.mkdirSync(path.join(marketingDir, 'scheduler'), { recursive: true });
    fs.mkdirSync(path.join(marketingDir, 'remotion-studio', 'scripts'), { recursive: true });
    fs.mkdirSync(path.join(marketingDir, 'remotion-studio', 'public', 'screenshots'), { recursive: true });
    fs.mkdirSync(path.join(marketingDir, 'videos', 'day01'), { recursive: true });

    // Copy screenshots referenced by Day 1 storyboards and calendar
    for (const png of fs.readdirSync(path.join(REPO_ROOT, 'marketing/remotion-studio/public/screenshots'))) {
      if (png.startsWith('web-')) {
        fs.copyFileSync(
          path.join(REPO_ROOT, 'marketing/remotion-studio/public/screenshots', png),
          path.join(marketingDir, 'remotion-studio/public/screenshots', png)
        );
      }
    }
    fs.copyFileSync(VALIDATOR_PATH, path.join(marketingDir, 'remotion-studio/scripts/validate-storyboard.mjs'));
    fs.symlinkSync(path.join(REPO_ROOT, '.agent'), path.join(tmpRoot, '.agent'));
    fs.copyFileSync(CALENDAR_PATH, path.join(marketingDir, 'scheduler/calendar-30d.json'));
    for (const f of fs.readdirSync(path.join(REPO_ROOT, 'marketing/campaign/storyboards'))) {
      fs.copyFileSync(
        path.join(REPO_ROOT, 'marketing/campaign/storyboards', f),
        path.join(marketingDir, 'campaign/storyboards', f)
      );
    }

    const created = createCanvasServer({
      marketingRoot: marketingDir,
      statePath: path.join(marketingDir, 'campaign/state.json'),
      eventsPath: path.join(marketingDir, 'campaign/events.jsonl'),
      distDir: path.join(tmpRoot, 'dist-missing'),
      authSecret: TEST_SECRET,
      loginPin: '123456',
    });
    canvasServer = created.server;
    await new Promise((resolve) => {
      canvasServer.listen(0, '127.0.0.1', () => {
        const addr = canvasServer.address();
        canvasUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });
  });

  after(async () => {
    await new Promise((resolve) => canvasServer.close(resolve));
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  });

  it('runs Day 1 dry-run end-to-end and upserts stage progression on Canvas', async () => {
    const res = await runDailyCampaign({
      repoRoot: tmpRoot,
      day: 1,
      dryRun: true,
      syncCanvasInDryRun: true,
      canvasUrl,
      canvasSecret: TEST_SECRET,
    });
    assert.equal(res.ok, true);
    assert.equal(res.results.length, 5);
    for (const r of res.results) {
      assert.equal(r.status, 'dry_run');
    }

    const stateResp = await fetch(`${canvasUrl}/api/state`, {
      headers: { Authorization: `Bearer ${TEST_SECRET}` },
    });
    const { state } = await stateResp.json();
    assert.equal(state.items.length, 5);
    assert.ok(state.items.every((i) => i.stage === 'ready'));
  });

  it('aborts cleanly when Canvas paused === true', async () => {
    await fetch(`${canvasUrl}/api/steer/campaign`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${TEST_SECRET}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'pause', reason: 'Operator check' }),
    });

    const res = await runDailyCampaign({
      repoRoot: tmpRoot,
      day: 1,
      dryRun: true,
      canvasUrl,
      canvasSecret: TEST_SECRET,
    });
    assert.equal(res.aborted, 'paused');
    assert.equal(res.results.length, 0);

    await fetch(`${canvasUrl}/api/steer/campaign`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${TEST_SECRET}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'resume' }),
    });
  });

  it('applies edit_copy steering overrides from Canvas before publishing', async () => {
    const customCaption = 'Edited live on Canvas: https://vigill.dev/?utm_source=threads&utm_medium=carousel&utm_campaign=launch-30d&utm_content=day01-carousel';
    await fetch(`${canvasUrl}/api/steer/item/day01-carousel`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${TEST_SECRET}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'edit_copy', copy: { caption: customCaption } }),
    });

    const publishedPayloads = [];
    const res = await runDailyCampaign({
      repoRoot: tmpRoot,
      day: 1,
      channel: 'threads',
      dryRun: true,
      canvasUrl,
      canvasSecret: TEST_SECRET,
      publisher: async (payload) => {
        publishedPayloads.push(payload);
        return { status: 'dry_run', platform: payload.platform };
      },
    });
    assert.equal(res.results.length, 1);
    assert.equal(publishedPayloads[0].caption, customCaption);
  });

  it('fails closed to awaiting_composition when an unregistered custom compositionId is requested', async () => {
    const customCalPath = path.join(tmpRoot, 'marketing/scheduler/custom-cal.json');
    fs.writeFileSync(
      customCalPath,
      JSON.stringify({
        campaignId: 'launch-30d',
        days: [
          {
            day: 5,
            items: [
              {
                id: 'day05-custom-unregistered',
                day: 5,
                platform: 'x',
                type: 'video',
                formatId: 'F-C',
                compositionId: 'VigillUnregisteredCustom3D',
                aspectRatio: '16:9',
                width: 1920,
                height: 1080,
                fps: 30,
                targetDurationSec: 20,
                primaryTheme: 'dark',
                title: 'Custom unregistered comp',
                caption: 'Test unregistered composition fail-closed.',
                utmUrl: 'https://vigill.dev/?utm_source=x&utm_medium=video&utm_campaign=launch-30d&utm_content=day05-custom-unregistered',
              },
            ],
          },
        ],
      })
    );

    const res = await runDailyCampaign({
      repoRoot: tmpRoot,
      calendarPath: customCalPath,
      day: 5,
      dryRun: true,
      syncCanvasInDryRun: true,
      canvasUrl,
      canvasSecret: TEST_SECRET,
    });
    assert.equal(res.results[0].status, 'awaiting_composition');

    const stateResp = await fetch(`${canvasUrl}/api/state`, {
      headers: { Authorization: `Bearer ${TEST_SECRET}` },
    });
    const { state } = await stateResp.json();
    const item = state.items.find((i) => i.id === 'day05-custom-unregistered');
    assert.equal(item.stage, 'awaiting_composition');
  });

  it('enforces idempotency lock and awaiting_manual fail-closed path with mocked media & publisher', async () => {
    // Seed verified media manifest for day01-carousel
    const day1Dir = path.join(tmpRoot, 'marketing/videos/day01');
    const slide1 = path.join(day1Dir, 'day01-carousel-slide-01.png');
    fs.writeFileSync(slide1, 'png');
    fs.writeFileSync(
      path.join(day1Dir, 'day01-carousel-manifest.json'),
      JSON.stringify({ id: 'day01-carousel', type: 'carousel', slides: [slide1] })
    );

    // 1. awaiting_manual fail-closed
    const manualRes = await runDailyCampaign({
      repoRoot: tmpRoot,
      day: 1,
      channel: 'threads',
      skipRender: true,
      canvasUrl,
      canvasSecret: TEST_SECRET,
      publisher: async () => ({
        status: 'awaiting_manual',
        error: '2FA challenge detected on Threads',
      }),
    });
    assert.equal(manualRes.results[0].status, 'awaiting_manual');

    // 2. Successful publish writes receipt + sets published on Canvas
    let publishCalls = 0;
    const pubRes = await runDailyCampaign({
      repoRoot: tmpRoot,
      day: 1,
      channel: 'threads',
      skipRender: true,
      canvasUrl,
      canvasSecret: TEST_SECRET,
      publisher: async (ctx) => {
        publishCalls++;
        fs.mkdirSync(path.dirname(ctx.screenshotOutPath), { recursive: true });
        fs.writeFileSync(ctx.screenshotOutPath, 'screenshot-png');
        return {
          status: 'published',
          liveUrl: 'https://www.threads.com/@vigill.dev/post/test123',
          screenshotPath: ctx.screenshotOutPath,
        };
      },
    });
    assert.equal(pubRes.results[0].status, 'published');
    assert.equal(publishCalls, 1);
    assert.equal(
      fs.existsSync(path.join(tmpRoot, 'marketing/campaign/published/day01/day01-carousel.receipt.json')),
      true
    );

    // 3. Re-run must be idempotent (0 additional publish calls)
    const rerunRes = await runDailyCampaign({
      repoRoot: tmpRoot,
      day: 1,
      channel: 'threads',
      skipRender: true,
      canvasUrl,
      canvasSecret: TEST_SECRET,
      publisher: async () => {
        publishCalls++;
        return { status: 'published' };
      },
    });
    assert.equal(rerunRes.results[0].status, 'skipped_idempotent');
    assert.equal(publishCalls, 1);
  });

  it('blocks overlapping topics/hooks against existing-published.json unless explicitly approved', async () => {
    const invPath = path.join(tmpRoot, 'marketing/campaign/existing-published.json');
    fs.writeFileSync(
      invPath,
      JSON.stringify({
        campaignId: 'launch-30d',
        channels: {
          instagram: {
            items: [
              {
                url: 'https://www.instagram.com/vigill.dev/reel/DhbQrwch7K6/',
                title: 'Raw logs blur dates — Dreaming jumps timeline recall +35.5 points',
                caption: 'Periodic Dream consolidation lifts LoCoMo temporal accuracy +35.5 pts (54.2% to 89.7%).',
                topics: ['locomo-dreaming-lift'],
              },
            ],
          },
        },
      })
    );

    try {
      const blockedRes = await runDailyCampaign({
        repoRoot: tmpRoot,
        day: 9,
        channel: 'instagram',
        dryRun: true,
        syncCanvasInDryRun: true,
        canvasUrl,
        canvasSecret: TEST_SECRET,
      });
      assert.equal(blockedRes.results[0].status, 'dedupe_blocked');
      assert.ok(
        blockedRes.results[0].conflictingUrls.includes(
          'https://www.instagram.com/vigill.dev/reel/DhbQrwch7K6/'
        )
      );

      // Approving the item on Canvas overrides the dedupe block
      await fetch(`${canvasUrl}/api/steer/item/day09-reel-temporal-timelines`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${TEST_SECRET}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'approve' }),
      });

      const allowedRes = await runDailyCampaign({
        repoRoot: tmpRoot,
        day: 9,
        channel: 'instagram',
        dryRun: true,
        canvasUrl,
        canvasSecret: TEST_SECRET,
      });
      assert.equal(allowedRes.results[0].status, 'dry_run');
    } finally {
      fs.rmSync(invPath, { force: true });
    }
  });

  it('validates reach & community targeting metadata and repurposed 9:16 Shorts across calendar-30d.json', () => {
    const cal = JSON.parse(fs.readFileSync(CALENDAR_PATH, 'utf8'));
    const day1 = cal.days.find((d) => d.day === 1);
    const short1 = day1.items.find((i) => i.id === 'day01-short-context-rot');
    assert.ok(short1, 'Day 1 missing day01-short-context-rot');
    assert.equal(short1.platform, 'youtube');
    assert.equal(short1.type, 'short');
    assert.equal(short1.aspectRatio, '9:16');
    assert.equal(short1.repurposedFrom, 'day01-reel-context-rot');
    assert.equal(short1.mediaOverridePath, 'marketing/videos/day01/day01-reel-context-rot.mp4');
    assert.equal(short1.captionsSrtPath, 'marketing/videos/day01/day01-reel-context-rot-captions.srt');
    assert.match(short1.title, /#Shorts/);
    assert.equal(
      short1.utmUrl,
      'https://vigill.dev/?utm_source=youtube&utm_medium=short&utm_campaign=launch-30d&utm_content=day01-short-context-rot'
    );

    const ytWide1 = day1.items.find((i) => i.id === 'day01-yt-benchmarks-abstention');
    assert.equal(ytWide1.thumbnailPath, 'marketing/videos/day01/day01-yt-benchmarks-abstention-thumb.png');
    assert.equal(ytWide1.captionsSrtPath, 'marketing/videos/day01/day01-yt-benchmarks-abstention-captions.srt');

    const byId = new Map();
    for (const d of cal.days) {
      for (const it of d.items) byId.set(it.id, it);
    }

    let repurposedCount = 0;
    for (const d of cal.days) {
      for (const item of d.items) {
        assert.ok(Array.isArray(item.tags) && item.tags.length > 0, `${item.id} missing tags`);
        assert.ok(Array.isArray(item.hashtags) && item.hashtags.length > 0, `${item.id} missing hashtags`);
        assert.ok(typeof item.altText === 'string' && item.altText.length > 10, `${item.id} missing altText`);
        assert.ok('thumbnailPath' in item, `${item.id} missing thumbnailPath key`);
        assert.ok('captionsSrtPath' in item, `${item.id} missing captionsSrtPath key`);
        assert.ok('repurposedFrom' in item, `${item.id} missing repurposedFrom key`);

        const targets = new Set([item.platform, ...(item.secondaryPlatforms || [])]);
        if (targets.has('threads')) {
          assert.ok(item.threadsTopicTag, `${item.id} targeting Threads missing threadsTopicTag`);
        }
        if (item.platform === 'reddit') {
          assert.ok(item.subreddit, `${item.id} missing subreddit`);
          assert.ok(item.flair, `${item.id} missing flair`);
        }
        if (targets.has('x')) {
          assert.ok(item.xCommunity, `${item.id} targeting X missing xCommunity`);
        }
        if (item.repurposedFrom) {
          repurposedCount += 1;
          const src = byId.get(item.repurposedFrom);
          assert.ok(src, `${item.id} repurposedFrom unknown id ${item.repurposedFrom}`);
          assert.equal(item.aspectRatio, src.aspectRatio, `${item.id} aspectRatio mismatch vs ${src.id}`);
        }
      }
    }
    assert.ok(repurposedCount >= 10, `Expected >=10 cross-platform 9:16 repurposed Shorts, got ${repurposedCount}`);
  });

  it('forwards YouTube #Shorts/thumbnail/tags, Threads topic/replies, and Reddit subreddit/flair via publishViaChrome', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vigill-pub-meta-'));
    try {
      const videoFile = path.join(tmpDir, 'clip.mp4');
      const thumbFile = path.join(tmpDir, 'thumb.png');
      fs.writeFileSync(videoFile, 'mp4');
      fs.writeFileSync(thumbFile, 'png');

      // 1) YouTube Short + thumbnail + tags
      const ytMcp = makeMockMcp({
        pages: [{ pageId: 11, url: 'https://studio.youtube.com/channel/UC123' }],
        onCallTool: (name, args) => {
          if (name === 'take_snapshot') {
            return {
              content: [{
                type: 'text',
                text: [
                  'uid=1_1 button "Select files"',
                  'uid=1_2 textbox "Title (required)"',
                  'uid=1_3 textbox "Description"',
                  'uid=1_4 button "Upload file"',
                  'uid=1_5 radio "No, it\'s not made for kids"',
                  'uid=1_6 button "Show more"',
                  'uid=1_7 textbox "Tags"',
                  'uid=1_8 button "Next"',
                  'uid=1_9 radio "Public"',
                  'uid=1_10 button "Publish"',
                ].join('\n'),
              }],
            };
          }
          if (name === 'evaluate_script' && String(args.function || '').includes('youtu.be')) {
            return { content: [{ type: 'text', text: 'https://youtu.be/abc123Short' }] };
          }
          return { content: [{ type: 'text', text: 'ok' }] };
        },
      });
      const ytRes = await publishViaChrome({
        platform: 'youtube',
        type: 'short',
        day: 1,
        title: '39 ms Local Memory Across 6 AI Tools',
        caption: 'Fast local Markdown memory across 6 AI tools.',
        utmUrl: 'https://vigill.dev/?utm_source=youtube&utm_medium=short&utm_campaign=launch-30d&utm_content=day01-short-context-rot',
        mediaFiles: [videoFile],
        thumbnailPath: thumbFile,
        tags: ['vigill', 'ai coding', 'shorts'],
        mcpClient: ytMcp,
      });
      assert.equal(ytRes.status, 'published');
      const ytFills = ytMcp.calls.filter((c) => c.name === 'fill').map((c) => c.args.value);
      assert.ok(ytFills.some((v) => v.includes('#Shorts')), `Expected #Shorts in YouTube title fill: ${JSON.stringify(ytFills)}`);
      assert.ok(ytFills.some((v) => v.includes('vigill, ai coding, shorts')), `Expected tags fill: ${JSON.stringify(ytFills)}`);
      const ytUploads = ytMcp.calls.filter((c) => c.name === 'upload_file');
      assert.equal(ytUploads.length, 2, 'Expected both video and thumbnail upload_file calls');

      // 2) Threads topic tag + thread replies
      const thMcp = makeMockMcp({
        pages: [{ pageId: 22, url: 'https://www.threads.com/@vigill.dev' }],
        onCallTool: (name) => {
          if (name === 'take_snapshot') {
            return {
              content: [{
                type: 'text',
                text: [
                  'uid=2_1 textbox "Empty text field"',
                  'uid=2_2 button "Community or topic"',
                  'uid=2_3 textbox "Search topics"',
                  'uid=2_4 button "DevTools"',
                  'uid=2_5 button "Add to thread"',
                  'uid=2_6 button "Post"',
                ].join('\n'),
              }],
            };
          }
          return { content: [{ type: 'text', text: 'Posted' }] };
        },
      });
      const thRes = await publishViaChrome({
        platform: 'threads',
        day: 1,
        caption: 'Main builder note under 500 chars.',
        threadsTopicTag: 'DevTools',
        threadReplies: ['Follow-up metric reply under 500 chars.'],
        mcpClient: thMcp,
      });
      assert.equal(thRes.status, 'published');
      const thFills = thMcp.calls.filter((c) => c.name === 'fill').map((c) => c.args.value);
      assert.ok(thFills.includes('DevTools'), 'Expected threadsTopicTag search fill');
      assert.ok(thFills.includes('Follow-up metric reply under 500 chars.'), 'Expected thread reply fill');

      // 3) Reddit subreddit navigation + flair selection
      const rdMcp = makeMockMcp({
        pages: [{ pageId: 33, url: 'https://www.reddit.com/' }],
        onCallTool: (name) => {
          if (name === 'take_snapshot') {
            return {
              content: [{
                type: 'text',
                text: [
                  'uid=3_1 textbox "Title"',
                  'uid=3_2 textbox "Body text"',
                  'uid=3_3 button "Add tags and flair"',
                  'uid=3_4 radio "Workflow"',
                  'uid=3_5 button "Apply"',
                  'uid=3_6 button "Post"',
                ].join('\n'),
              }],
            };
          }
          return { content: [{ type: 'text', text: 'ok' }] };
        },
      });
      const rdRes = await publishViaChrome({
        platform: 'reddit',
        day: 9,
        title: 'Mid-task handoffs in r/cursor',
        caption: 'Plain Markdown local memory.',
        utmUrl: 'https://vigill.dev/?utm_source=reddit&utm_medium=community&utm_campaign=launch-30d&utm_content=day09-reddit-cursor',
        subreddit: 'r/cursor',
        flair: 'Workflow',
        mcpClient: rdMcp,
      });
      assert.equal(rdRes.status, 'published');
      const rdNav = rdMcp.calls.find((c) => c.name === 'navigate_page');
      assert.equal(rdNav?.args?.url, 'https://www.reddit.com/r/cursor/submit');
      const rdClicks = rdMcp.calls.filter((c) => c.name === 'click').map((c) => c.args.uid);
      assert.equal(rdClicks.includes('3_4') && rdClicks.includes('3_5'), true, 'Expected flair radio + Apply click');
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('forbids banned memory-size phrasing across all 30 days in calendar-30d.json', () => {
    const calText = fs.readFileSync(CALENDAR_PATH, 'utf8');
    const bannedRe = new RegExp(
      ['3' + '1\\s*m' + 'b', '3' + '1\\s*megabytes?', 'foot' + 'print', 'local\\s*r' + 'am', 'megabytes?\\s+of\\s+r' + 'am'].join('|'),
      'i'
    );
    assert.equal(bannedRe.test(calText), false, `Found banned memory-size phrasing in calendar-30d.json`);

    const cal = JSON.parse(calText);
    for (const d of cal.days) {
      assert.equal(bannedRe.test(d.theme), false, `Day ${d.day} theme has banned phrasing: ${d.theme}`);
      for (const item of d.items) {
        const serialized = JSON.stringify(item);
        assert.equal(bannedRe.test(serialized), false, `Item ${item.id} has banned phrasing`);
      }
    }
  });

  it('keeps Days 2-30 free of em-dashes and AI-writing P0/P1 hits with intact unique threadReplies', async () => {
    const { createRequire } = await import('node:module');
    const req = createRequire(import.meta.url);
    const { analyzeText } = req('../../../.agent/skills/avoid-ai-writing/detector/patterns.js');
    const blockedTypes = new Set([
      'tier1',
      'tier1-clarity',
      'template-phrase',
      'tier3-phrase-cluster',
      'filler',
      'hollow-intensifier',
      'generic-conclusion',
      'social-cta-closer',
      'future-narrative',
      'lets-construction',
      'launch-intro',
      'crowd-contrast',
      'fake-casual-prop',
      'negative-parallelism',
      'negation-chain',
      'dev-blog-boilerplate',
      'tradeoff-free-promise',
      'trailing-significance-participle',
      'less-more-reframe',
    ]);

    const cal = JSON.parse(fs.readFileSync(CALENDAR_PATH, 'utf8'));
    const prevDayPrefixes = new Map();

    for (const d of cal.days) {
      if (d.day < 2) continue;
      const curDayPrefixes = new Set();

      for (const item of d.items) {
        const targets = [
          ['title', item.title],
          ['hook', item.hook],
          ['voiceoverScript', item.voiceoverScript],
          ['caption', item.caption],
        ];
        if (Array.isArray(item.threadReplies)) {
          item.threadReplies.forEach((r, idx) => targets.push([`threadReplies[${idx}]`, r]));
        }

        for (const [field, val] of targets) {
          if (typeof val !== 'string' || !val.trim()) continue;
          assert.equal(val.includes('—'), false, `Em-dash found in ${item.id}.${field}`);
          const rep = analyzeText(val, { contextMode: 'marketing', sourceMode: 'plain' });
          for (const issue of rep.issues || []) {
            assert.equal(
              blockedTypes.has(issue.type),
              false,
              `AI-writing hit (${issue.type}) in ${item.id}.${field}: "${issue.text}"`
            );
          }
        }

        const isX = item.platform === 'x' || (item.secondaryPlatforms || []).includes('x');
        const isThreads = item.platform === 'threads';
        for (const [idx, reply] of (item.threadReplies || []).entries()) {
          assert.ok(typeof reply === 'string' && reply.trim().length > 0, `Empty reply in ${item.id}[${idx}]`);
          if (isX) {
            assert.ok(reply.length <= 280, `X threadReply exceeds 280 chars for ${item.id}: ${reply.length}`);
          } else if (isThreads) {
            assert.ok(reply.length <= 500, `Threads threadReply exceeds 500 chars for ${item.id}: ${reply.length}`);
          }
          const urls = (reply.match(/https:\/\/vigill\.dev[^\s)]+/g) || []).filter(
            (u) => !/\/install\.(?:sh|ps1)$/.test(u)
          );
          assert.ok(urls.length > 0, `Expected intact vigill.dev UTM URL in ${item.id}.threadReplies[${idx}]`);
          for (const uStr of urls) {
            const u = new URL(uStr);
            assert.equal(u.searchParams.get('utm_campaign'), 'launch-30d', `Bad utm_campaign in ${item.id}`);
            assert.equal(u.searchParams.get('utm_content'), item.id, `Truncated/mismatched utm_content in ${item.id}`);
            const src = u.searchParams.get('utm_source');
            if (isX) assert.equal(src, 'x', `Expected utm_source=x in ${item.id}.threadReplies[${idx}]`);
            else if (isThreads) assert.equal(src, 'threads', `Expected utm_source=threads in ${item.id}.threadReplies[${idx}]`);
          }
          const prefix = reply.slice(0, 48).toLowerCase();
          assert.equal(
            prevDayPrefixes.has(prefix),
            false,
            `Repeated boilerplate threadReply prefix on consecutive Day ${d.day} (${item.id}): "${prefix}"`
          );
          curDayPrefixes.add(prefix);
        }
      }

      prevDayPrefixes.clear();
      for (const p of curDayPrefixes) prevDayPrefixes.set(p, d.day);
    }
  });

  it('appends Instagram hashtags via fitInstagramCaption when caption omits them', async () => {
    const fitted = fitInstagramCaption('Plain local Markdown memory across 6 AI tools.', [
      '#aicoding',
      'devtools',
      '#AICODING',
      '#localfirst',
    ]);
    assert.equal(fitted, 'Plain local Markdown memory across 6 AI tools.\n\n#aicoding #devtools #localfirst');

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vigill-ig-tags-'));
    try {
      const videoFile = path.join(tmpDir, 'reel.mp4');
      fs.writeFileSync(videoFile, 'mp4');
      const igMcp = makeMockMcp({
        pages: [{ pageId: 44, url: 'https://www.instagram.com/' }],
        onCallTool: (name) => {
          if (name === 'take_snapshot') {
            return {
              content: [{
                type: 'text',
                text: 'uid=1_1 button "Create"\nuid=1_2 button "Select from computer"\nuid=1_3 button "Next"\nuid=1_4 textbox "Write a caption"\nuid=1_5 button "Share"',
              }],
            };
          }
          if (name === 'wait_for') {
            return { content: [{ type: 'text', text: 'Your reel has been shared' }] };
          }
          return { content: [{ type: 'text', text: 'ok' }] };
        },
      });
      const res = await publishViaChrome({
        platform: 'instagram',
        day: 2,
        mediaFiles: [videoFile],
        caption: 'Skip the broken fix from an hour ago.',
        hashtags: ['#aicoding', '#devtools', '#localfirst', '#claudecode', '#cursor', '#codex', '#extra7'],
        mcpClient: igMcp,
      });
      assert.equal(res.status, 'published');
      const capFill = igMcp.calls.find((c) => c.name === 'fill' && c.args.uid === '1_4');
      assert.ok(capFill, 'Expected Instagram caption fill');
      assert.match(capFill.args.value, /#aicoding #devtools #localfirst #claudecode #cursor #codex$/);
      assert.equal(capFill.args.value.includes('#extra7'), false, 'Should cap appended hashtags at 6');
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
