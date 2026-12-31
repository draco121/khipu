import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { after, before, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST_DIR = path.resolve(__dirname, '../dist');
const DIST_WORK_DIR = path.resolve(__dirname, '../dist-work');
const CHROME_PATH =
  process.env.CHROME_PATH || '/home/rajeevchourey/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.json': 'application/json',
  '.woff2': 'font/woff2',
  '.ico': 'image/x-icon',
};

const VIEWPORTS = [
  { name: 'small-phone', width: 320, height: 568 },
  { name: 'mobile', width: 375, height: 812 },
  { name: 'tablet', width: 768, height: 1024 },
  { name: 'phone-landscape', width: 844, height: 390 },
  { name: 'large-tablet', width: 900, height: 1200 },
  { name: 'small-laptop', width: 1024, height: 768 },
  { name: 'desktop', width: 1280, height: 800 },
  { name: 'ultrawide', width: 1920, height: 1080 },
  { name: 'qhd-27in', width: 2560, height: 1440 },
];

const ROUTES = ['/', '/features', '/benchmarks', '/pricing', '/about', '/blog', '/docs', '/app'];

function startStaticServer(rootDir = DIST_DIR) {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const urlPath = (req.url || '/').split('?')[0];
      if (urlPath.startsWith('/api/')) {
        if (urlPath === '/api/v1/auth/config' || urlPath === '/api/v1/work/auth/config') {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(
            JSON.stringify({
              otpEnabled: true,
              oauthProviders: { google: false, github: false },
              turnstileSiteKey: '',
              ssoOrigin: 'https://vigill.dev',
              senders: [
                { email: 'hello@vigill.dev', name: 'Vigill', formatted: 'Vigill <hello@vigill.dev>' },
                { email: 'support@vigill.dev', name: 'Vigill Support', formatted: 'Vigill Support <support@vigill.dev>' },
              ],
            })
          );
          return;
        }
        if (String(req.headers.authorization || '').startsWith('Bearer eyJ')) {
          const nowIso = new Date().toISOString();
          res.writeHead(200, { 'Content-Type': 'application/json' });
          if (urlPath === '/api/v1/workspace') {
            res.end(
              JSON.stringify({
                account: { plan: 'pro', maxDevices: 25, emailVerified: true, adkReady: true },
                devices: [
                  {
                    id: 'd1',
                    name: 'MacBook-Pro',
                    platform: 'macos-aarch64',
                    status: 'active',
                    keyFingerprint: '9f4c2e1b',
                    lastSyncAt: nowIso,
                    hasTelemetry: true,
                  },
                ],
                deltas: [],
                authSecurity: { emailVerified: true, hasPassword: true, oauthProviders: [] },
              })
            );
            return;
          }
          if (urlPath === '/api/v1/mailbox/messages') {
            res.end(
              JSON.stringify({
                folder: 'inbox',
                mailbox: 'all',
                counts: { inbox: 2, inboxUnread: 1, sent: 1, starred: 1, archive: 0, trash: 0 },
                mailboxes: ['hello@vigill.dev', 'support@vigill.dev'],
                senders: [
                  { email: 'hello@vigill.dev', name: 'Vigill', formatted: 'Vigill <hello@vigill.dev>' },
                  { email: 'support@vigill.dev', name: 'Vigill Support', formatted: 'Vigill Support <support@vigill.dev>' },
                ],
                resendConfigured: true,
                webhookConfigured: true,
                messages: [
                  {
                    id: 'mbx_1',
                    threadId: 'thr_1',
                    direction: 'inbound',
                    folder: 'inbox',
                    mailbox: 'hello@vigill.dev',
                    fromName: 'Linus Torvalds',
                    fromEmail: 'linus@kernel.example',
                    toEmails: 'hello@vigill.dev',
                    subject: 'Loving Vigill across Claude Code and Cursor',
                    snippet: 'Quick question on syncing across macOS and Linux workstations.',
                    isRead: false,
                    isStarred: true,
                    deliveryStatus: 'received',
                    createdAt: nowIso,
                    updatedAt: nowIso,
                  },
                ],
              })
            );
            return;
          }
          if (urlPath.startsWith('/api/v1/mailbox/messages/')) {
            res.end(
              JSON.stringify({
                message: {
                  id: 'mbx_1',
                  threadId: 'thr_1',
                  direction: 'inbound',
                  folder: 'inbox',
                  mailbox: 'hello@vigill.dev',
                  fromName: 'Linus Torvalds',
                  fromEmail: 'linus@kernel.example',
                  toEmails: 'hello@vigill.dev',
                  subject: 'Loving Vigill across Claude Code and Cursor',
                  textBody: 'Quick question on syncing across macOS and Linux workstations.',
                  htmlBody: '<p>Quick question on syncing across macOS and Linux workstations.</p>',
                  attachments: [],
                  isRead: true,
                  isStarred: true,
                  deliveryStatus: 'received',
                  createdAt: nowIso,
                  updatedAt: nowIso,
                },
                thread: [
                  {
                    id: 'mbx_1',
                    threadId: 'thr_1',
                    direction: 'inbound',
                    folder: 'inbox',
                    mailbox: 'hello@vigill.dev',
                    fromName: 'Linus Torvalds',
                    fromEmail: 'linus@kernel.example',
                    toEmails: 'hello@vigill.dev',
                    subject: 'Loving Vigill across Claude Code and Cursor',
                    textBody: 'Quick question on syncing across macOS and Linux workstations.',
                    htmlBody: '<p>Quick question on syncing across macOS and Linux workstations.</p>',
                    attachments: [],
                    isRead: true,
                    isStarred: true,
                    deliveryStatus: 'received',
                    createdAt: nowIso,
                    updatedAt: nowIso,
                  },
                ],
              })
            );
            return;
          }
          if (urlPath === '/api/v1/admin/portal') {
            res.end(
              JSON.stringify({
                windowDays: 7,
                adminEmail: 'hello@vigill.dev',
                kpis: {
                  totalUsers: 12,
                  verifiedUsers: 11,
                  unverifiedUsers: 1,
                  windowSignups: 5,
                  oauthLinkedUsers: 8,
                  successfulLogins: 28,
                  failedLogins: 1,
                  activeLockouts: 0,
                  activeSessions: 14,
                  activeDevices: 19,
                  encryptedNotes: 420,
                  dreamRunsWindow: 11,
                  plans: { starter: 9, pro: 2, plus: 1, paidActive: 3, revenueCentsWindow: 4900 },
                  emails: {
                    total: 24,
                    sent: 8,
                    delivered: 16,
                    failed: 0,
                    bounced: 0,
                    skipped: 0,
                    inbound: 1,
                    otpTotal: 9,
                    otpVerified: 9,
                    otpVerificationRatePct: 100,
                    resendConfigured: true,
                    webhookConfigured: true,
                    fromAddress: 'Vigill <hello@vigill.dev>',
                    mailboxSendersCount: 2,
                    mailboxInboxTotal: 2,
                    mailboxUnreadCount: 1,
                  },
                  inquiriesNew: 1,
                },
                users: [],
                interactions: [],
                emailLogs: [],
                otpLogs: [],
                lockouts: [],
                inquiries: [],
                emailTemplates: [
                  {
                    id: 'otp_verify',
                    label: 'Email Verification OTP',
                    subject: 'Your Vigill verification code',
                    html: '<!doctype html><html><body style="margin:0;padding:24px;font-family:sans-serif;"><h1>Verify your email</h1><p>Code: 482910</p></body></html>',
                    text: 'Verify your email: 482910',
                  },
                ],
              })
            );
            return;
          }
          if (urlPath === '/api/v1/admin/analytics') {
            res.end(
              JSON.stringify({
                windowDays: 7,
                summary: {
                  totalEvents: 480,
                  uniqueSessions: 120,
                  pageViews: 310,
                  installCopies: 22,
                  signupsStarted: 9,
                  signupsCompleted: 5,
                  ctaClicks: 34,
                  avgTimeOnPageSec: 54,
                  installRatePct: 18.3,
                  signupRatePct: 4.2,
                },
                funnel: [
                  { key: 'visited', label: 'Visited site', sessions: 120 },
                  { key: 'install', label: 'Copied CLI install', sessions: 22 },
                  { key: 'signup', label: 'Completed signup', sessions: 5 },
                ],
                dailySeries: [{ date: '2026-12-26', views: 140, installs: 12 }],
                devices: { desktop: 92, mobile: 24, tablet: 4, unknown: 0 },
                webVitals: { LCP: { p75: 1420, samples: 45 }, INP: { p75: 64, samples: 38 } },
                uxFriction: { rageClicks: [], deadClicks: [], jsErrors: [] },
                utmCampaigns: [{ source: 'producthunt', medium: 'launch', campaign: 'ga', content: 'hero', sessions: 44, installs: 11, signups: 3 }],
                topPages: [{ path: '/', views: 210, avgScrollPct: 74, avgTimeSec: 61 }],
                recentEvents: [{ eventName: 'install_copy', path: '/', detail: 'hero_install', utmSource: 'producthunt', viewport: '1440x900', createdAt: nowIso }],
              })
            );
            return;
          }
          res.end(JSON.stringify({ ok: true }));
          return;
        }
        res.writeHead(401, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'unauthorized' }));
        return;
      }
      const candidate = path.join(rootDir, urlPath === '/' ? 'index.html' : urlPath);
      const filePath =
        fs.existsSync(candidate) && fs.statSync(candidate).isFile()
          ? candidate
          : path.join(rootDir, 'index.html');
      const ext = path.extname(filePath);
      res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
      fs.createReadStream(filePath).pipe(res);
    });
    server.listen(0, '127.0.0.1', () => {
      resolve({ server, port: server.address().port });
    });
  });
}

async function waitForCdp(port) {
  for (let i = 0; i < 200; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/json/list`);
      if (res.ok) return res.json();
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error('Chromium CDP failed to start');
}

class CdpClient {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.nextId = 1;
    this.pending = new Map();
    this.consoleErrors = [];
    this.pageErrors = [];
    this.ready = new Promise((resolve, reject) => {
      this.ws.addEventListener('open', resolve);
      this.ws.addEventListener('error', reject);
    });
    this.ws.addEventListener('message', (evt) => {
      const msg = JSON.parse(String(evt.data));
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message));
        else resolve(msg.result);
      } else if (msg.method === 'Runtime.consoleAPICalled' && msg.params?.type === 'error') {
        const text = (msg.params.args || []).map((a) => a.value ?? a.description ?? '').join(' ');
        if (!text.includes('401')) this.consoleErrors.push(text);
      } else if (msg.method === 'Runtime.exceptionThrown') {
        this.pageErrors.push(msg.params?.exceptionDetails?.text || 'exception');
      }
    });
  }
  async send(method, params = {}) {
    await this.ready;
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async eval(expression) {
    const res = await this.send('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise: true,
    });
    if (res.exceptionDetails) {
      throw new Error(`Eval error: ${res.exceptionDetails.text}`);
    }
    return res.result?.value;
  }
  close() {
    this.ws.close();
  }
}

describe('Multi-viewport responsive UI & branding parity tests', { skip: !fs.existsSync(CHROME_PATH) }, () => {
  let server;
  let port;
  let workServer;
  let workPort;
  let chrome;
  let profileDir;
  let cdp;

  before(async () => {
    assert.ok(fs.existsSync(path.join(DIST_DIR, 'index.html')), 'Run npm run build before UI tests');
    assert.ok(fs.existsSync(path.join(DIST_WORK_DIR, 'index.html')), 'Run npm run build:work before UI tests');
    const started = await startStaticServer(DIST_DIR);
    server = started.server;
    port = started.port;
    const startedWork = await startStaticServer(DIST_WORK_DIR);
    workServer = startedWork.server;
    workPort = startedWork.port;
    const debugPort = 9222 + Math.floor(Math.random() * 500);
    profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vigill-ui-test-'));
    chrome = spawn(
      CHROME_PATH,
      [
        '--headless=new',
        '--no-sandbox',
        '--disable-gpu-sandbox',
        '--enable-webgl',
        '--use-gl=angle',
        '--use-angle=swiftshader',
        '--enable-unsafe-swiftshader',
        `--remote-debugging-port=${debugPort}`,
        // Google Chrome ignores the debugging port on its default profile.
        `--user-data-dir=${profileDir}`,
        'about:blank',
      ],
      { stdio: 'ignore' }
    );
    const targets = await waitForCdp(debugPort);
    const pageTarget = targets.find((t) => t.type === 'page') || targets[0];
    cdp = new CdpClient(pageTarget.webSocketDebuggerUrl);
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
  });

  after(async () => {
    // Servers first: one left open keeps the test process running forever.
    server?.close();
    workServer?.close();
    cdp?.close();
    if (chrome && chrome.exitCode === null && chrome.signalCode === null) {
      const exited = new Promise((resolve) => chrome.once('exit', resolve));
      chrome.kill('SIGKILL');
      await exited;
    }
    // Chrome's helper processes can still be writing here for a moment.
    if (profileDir) {
      fs.rmSync(profileDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
    }
  });

  for (const vp of VIEWPORTS) {
    it(`renders cleanly without overflow or footer icons on ${vp.name} (${vp.width}x${vp.height})`, async () => {
      await cdp.send('Emulation.setDeviceMetricsOverride', {
        width: vp.width,
        height: vp.height,
        deviceScaleFactor: 1,
        mobile: vp.width < 768,
      });

      for (const route of ROUTES) {
        cdp.consoleErrors = [];
        cdp.pageErrors = [];
        await cdp.send('Page.navigate', { url: `http://127.0.0.1:${port}${route}` });
        await cdp.eval(`new Promise((resolve) => {
          const started = Date.now();
          const tick = () => {
            if (document.querySelector('header a svg') || Date.now() - started > 4000) resolve(true);
            else setTimeout(tick, 80);
          };
          tick();
        })`);
        await new Promise((r) => setTimeout(r, 250));

        const report = await cdp.eval(`(() => {
          const scrollW = document.documentElement.scrollWidth;
          const innerW = window.innerWidth;
          const bodyText = document.body.innerText || '';
          const footers = Array.from(document.querySelectorAll('footer'));
          const footerSvgs = footers.flatMap((f) =>
            Array.from(f.querySelectorAll('[data-tool], svg')).filter((el) => {
              const title = String(el.getAttribute('aria-label') || el.getAttribute('title') || '').toLowerCase();
              return /claude|codex|cursor|antigravity|windsurf|opencode/.test(title) || el.hasAttribute('data-tool');
            })
          );
          const brandLogos = Array.from(document.querySelectorAll('header a svg')).filter((el) => {
            const r = el.getBoundingClientRect();
            return r.width > 0 && r.height > 0;
          });
          const logoRect = brandLogos.length > 0 ? brandLogos[0].getBoundingClientRect() : null;
          const menuBtn = Array.from(document.querySelectorAll('header button')).find((b) =>
            /menu|navigation/i.test(String(b.getAttribute('aria-label') || ''))
          );
          const menuRect = menuBtn ? menuBtn.getBoundingClientRect() : null;
          // The page clips sideways overflow, so scrollWidth alone cannot see content that is cut off.
          const canScroll = (el) => {
            for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
              if (/auto|scroll/.test(getComputedStyle(p).overflowX)) return true;
            }
            return false;
          };
          const cutOff = Array.from(document.querySelectorAll('header *, main *, footer *'))
            .filter((el) => {
              if (el.tagName === 'CANVAS' || el.closest('svg, [aria-hidden="true"], .sr-only')) return false;
              const r = el.getBoundingClientRect();
              if (r.width < 2 || r.height < 2 || (r.right <= innerW + 2 && r.left >= -2)) return false;
              return getComputedStyle(el).visibility !== 'hidden' && !canScroll(el);
            })
            .slice(0, 3)
            .map((el) => el.tagName + ' "' + (el.innerText || '').trim().slice(0, 40) + '"');
          const stages = Array.from(document.querySelectorAll('main section[id]')).map((s) => s.getBoundingClientRect());
          const overlapping = stages.some((s, i) => i > 0 && s.top < stages[i - 1].bottom - 2);
          const spilling = Array.from(document.querySelectorAll('main section[id]')).filter((s) => {
            const bottom = s.getBoundingClientRect().bottom;
            return Array.from(s.querySelectorAll('h1, h2, h3, p, a, button')).some(
              (el) => !el.closest('[aria-hidden="true"]') && el.getBoundingClientRect().bottom > bottom + 2
            );
          }).map((s) => s.id);
          return {
            cutOff,
            overlapping,
            spilling,
            overflow: scrollW - innerW,
            scrollW,
            innerW,
            footerAgentIcons: footerSvgs.length,
            hasLegacyPairingText: /pairing code|ABCD-2345/i.test(bodyText),
            logoWidth: logoRect ? logoRect.width : 0,
            logoHeight: logoRect ? logoRect.height : 0,
            menuBtnVisible: Boolean(menuRect && menuRect.width > 0),
            menuBtnX: menuRect ? menuRect.x : -1,
          };
        })()`);

        assert.ok(
          report.overflow <= 2,
          `${vp.name} ${route}: horizontal overflow ${report.overflow}px (scroll=${report.scrollW}, inner=${report.innerW})`
        );
        assert.deepEqual(report.cutOff, [], `${vp.name} ${route}: content cut off at the screen edge`);
        assert.equal(report.overlapping, false, `${vp.name} ${route}: page sections overlap`);
        assert.deepEqual(report.spilling, [], `${vp.name} ${route}: section content spills into the next one`);
        assert.equal(
          report.footerAgentIcons,
          0,
          `${vp.name} ${route}: found agent/harness icon(s) inside <footer>`
        );
        assert.equal(
          report.hasLegacyPairingText,
          false,
          `${vp.name} ${route}: legacy pairing code text still present`
        );
        assert.ok(
          report.logoWidth >= 18 && report.logoHeight >= 18,
          `${vp.name} ${route}: header VigillLogo missing or too small (${report.logoWidth}x${report.logoHeight})`
        );

        if (vp.name === 'mobile' && route !== '/app') {
          assert.equal(report.menuBtnVisible, true, `${vp.name} ${route}: mobile menu button should be visible`);
          assert.ok(
            report.menuBtnX < 80,
            `${vp.name} ${route}: mobile menu button should be on the left (x=${report.menuBtnX})`
          );
        }

        assert.deepEqual(
          cdp.consoleErrors,
          [],
          `${vp.name} ${route}: console errors: ${cdp.consoleErrors.join('; ')}`
        );
        assert.deepEqual(
          cdp.pageErrors,
          [],
          `${vp.name} ${route}: page errors: ${cdp.pageErrors.join('; ')}`
        );
      }
    });
  }

  it('displays device-capped Starter/Pro/Plus single-account tiers on /pricing', async () => {
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 1280,
      height: 800,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await cdp.send('Page.navigate', { url: `http://127.0.0.1:${port}/pricing` });
    await cdp.eval(`new Promise((resolve) => {
      const started = Date.now();
      const tick = () => {
        if ((document.body?.innerText || '').includes('Simple') || Date.now() - started > 5000) resolve(true);
        else setTimeout(tick, 80);
      };
      tick();
    })`);
    const text = await cdp.eval(`document.body?.innerText || ''`);
    const planText = await cdp.eval(`(document.querySelector('[aria-label="Subscription plans"]')?.innerText || '') + ' ' + (document.querySelector('[aria-label="Plan comparison"]')?.innerText || '')`);
    assert.ok(text.includes('Starter'), 'Pricing should display Starter plan');
    assert.ok(text.includes('Pro'), 'Pricing should display Pro plan');
    assert.ok(text.includes('Plus'), 'Pricing should display Plus plan');
    assert.ok(text.includes('1 device') && text.includes('100 active'), 'Starter plan should specify 1 local device and 100 active memories');
    assert.ok(text.includes('Free Vigill account') || text.includes('Required (free)'), 'Starter plan should require a free Vigill account');
    assert.ok(text.includes('25 devices'), 'Pro plan should specify 25 devices');
    assert.ok(text.includes('Unlimited'), 'Plus plan and memories should specify Unlimited');
    assert.ok(/Workers AI/i.test(text) && /Gemma 4/i.test(text) && /Llama 3\.3/i.test(text), 'Pricing should list Workers AI Dream models');
    assert.equal(/\bTeam\b/i.test(planText), false, 'Pricing plans/table should not list gated Team plan');
    assert.ok(/post-quantum|end-to-end encrypted/i.test(text), 'Pricing should highlight encrypted sync');
    const primaryToken = await cdp.eval(`getComputedStyle(document.documentElement).getPropertyValue('--primary').trim().toLowerCase()`);
    assert.equal(primaryToken, '#2563eb', `Expected primary blue light --primary (#2563eb), got ${primaryToken}`);
  });

  it('shows only CLI and Cloud user wikis in /docs (no Core Architecture)', async () => {
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 1280,
      height: 800,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await cdp.send('Page.navigate', { url: `http://127.0.0.1:${port}/docs` });
    await cdp.eval(`new Promise((resolve) => {
      const started = Date.now();
      const tick = () => {
        if ((document.body?.innerText || '').includes('Quickstart') || Date.now() - started > 5000) resolve(true);
        else setTimeout(tick, 80);
      };
      tick();
    })`);
    const docsText = await cdp.eval(`document.body?.innerText || ''`);
    assert.ok(docsText.includes('CLI Guide'), 'Docs should include CLI Guide section');
    assert.ok(docsText.includes('Vigill Cloud'), 'Docs should include Vigill Cloud section');
    assert.equal(docsText.includes('Core Architecture'), false, 'Docs must not include Core Architecture');
    assert.equal(docsText.includes('Tri-Plane Memory'), false, 'Docs must not include Tri-Plane Memory');
  });

  it('highlights ML-KEM-768 PQC and semi-TUI CLI updates on landing page', async () => {
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 1280,
      height: 800,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await cdp.send('Page.navigate', { url: `http://127.0.0.1:${port}/` });
    await cdp.eval(`new Promise((resolve) => {
      const started = Date.now();
      const tick = () => {
        if (/post-quantum|end-to-end encrypted/i.test(document.body?.innerText || '') || Date.now() - started > 5000) resolve(true);
        else setTimeout(tick, 80);
      };
      tick();
    })`);
    const text = await cdp.eval(`document.body?.innerText || ''`);
    assert.ok(/post-quantum|end-to-end encrypted/i.test(text), 'Landing page should highlight encryption');
    assert.ok(/vigill setup|install\.sh/i.test(text), 'Landing page should highlight guided setup');
  });

  it('animates button transitions, hero install toggle, and pricing FAQ accordion', async () => {
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 1280,
      height: 800,
      deviceScaleFactor: 1,
      mobile: false,
    });

    // 1. Check Button transition & hero Install by agent animated swap
    await cdp.send('Page.navigate', { url: `http://127.0.0.1:${port}/` });
    await cdp.eval(`new Promise((resolve) => {
      const started = Date.now();
      const tick = () => {
        if ((document.body?.innerText || '').includes('Install by agent') || Date.now() - started > 5000) resolve(true);
        else setTimeout(tick, 80);
      };
      tick();
    })`);
    const landingAnim = await cdp.eval(`(async () => {
      const h1 = document.querySelector('h1');
      const sub = h1?.parentElement?.querySelector('p');
      // Wait for initial hero entrance spring (y: 18 -> 0) to settle completely
      const settleStart = Date.now();
      while (Date.now() - settleStart < 3000) {
        const tf = h1?.parentElement ? getComputedStyle(h1.parentElement).transform : 'none';
        if (tf === 'none' || tf === 'matrix(1, 0, 0, 1, 0, 0)') break;
        await new Promise((r) => setTimeout(r, 60));
      }
      const beforeH1Top = h1 ? h1.getBoundingClientRect().top : 0;
      const beforeSubTop = sub ? sub.getBoundingClientRect().top : 0;
      const primaryBtn = document.querySelector('button.bg-primary');
      const dur = primaryBtn ? getComputedStyle(primaryBtn).transitionDuration : '0s';
      const agentToggle = Array.from(document.querySelectorAll('button')).find((b) =>
        /install by agent/i.test(b.innerText || '') && b.hasAttribute('aria-pressed')
      );
      const shellToggle = Array.from(document.querySelectorAll('button')).find((b) =>
        /shell script/i.test(b.innerText || '') && b.hasAttribute('aria-pressed')
      );
      if (agentToggle) agentToggle.click();
      const started = Date.now();
      while (!(document.body?.innerText || '').includes('Copy prompt') && Date.now() - started < 1200) {
        await new Promise((r) => setTimeout(r, 50));
      }
      await new Promise((r) => setTimeout(r, 350));
      const afterH1Top = h1 ? h1.getBoundingClientRect().top : 0;
      const afterSubTop = sub ? sub.getBoundingClientRect().top : 0;
      const hasHeroPre = document.querySelector('#hero pre') !== null;
      const promptVisible = (document.body?.innerText || '').includes('Copy prompt');
      if (shellToggle) shellToggle.click();
      await new Promise((r) => setTimeout(r, 350));
      const backH1Top = h1 ? h1.getBoundingClientRect().top : 0;
      return {
        transitionDuration: dur,
        agentPressed: agentToggle?.getAttribute('aria-pressed') === 'true',
        promptVisible,
        hasHeroPre,
        h1ShiftDesktop: Math.abs(afterH1Top - beforeH1Top),
        subShiftDesktop: Math.abs(afterSubTop - beforeSubTop),
        h1BackShiftDesktop: Math.abs(backH1Top - beforeH1Top),
      };
    })()`);
    assert.ok(
      parseFloat(landingAnim.transitionDuration) > 0,
      `Expected non-zero Button transitionDuration, got ${landingAnim.transitionDuration}`
    );
    assert.equal(landingAnim.promptVisible, true, 'Agent handoff Copy prompt button should animate into view');
    assert.equal(landingAnim.hasHeroPre, false, 'Hero agent mode must not render a full prompt <pre> textarea');
    assert.ok(
      landingAnim.h1ShiftDesktop <= 1 && landingAnim.subShiftDesktop <= 1 && landingAnim.h1BackShiftDesktop <= 1,
      `Hero shifted vertically on desktop toggle (h1=${landingAnim.h1ShiftDesktop}, sub=${landingAnim.subShiftDesktop}, back=${landingAnim.h1BackShiftDesktop})`
    );

    // Also assert 0px vertical shift on mobile (375x812)
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 375,
      height: 812,
      deviceScaleFactor: 1,
      mobile: true,
    });
    await new Promise((r) => setTimeout(r, 150));
    const mobileShift = await cdp.eval(`(async () => {
      const h1 = document.querySelector('h1');
      const sub = h1?.parentElement?.querySelector('p');
      const beforeH1Top = h1 ? h1.getBoundingClientRect().top : 0;
      const beforeSubTop = sub ? sub.getBoundingClientRect().top : 0;
      const agentToggle = Array.from(document.querySelectorAll('button')).find((b) =>
        /install by agent/i.test(b.innerText || '') && b.hasAttribute('aria-pressed')
      );
      if (agentToggle) agentToggle.click();
      await new Promise((r) => setTimeout(r, 300));
      const afterH1Top = h1 ? h1.getBoundingClientRect().top : 0;
      const afterSubTop = sub ? sub.getBoundingClientRect().top : 0;
      return {
        agentPressed: agentToggle?.getAttribute('aria-pressed') === 'true',
        h1ShiftMobile: Math.abs(afterH1Top - beforeH1Top),
        subShiftMobile: Math.abs(afterSubTop - beforeSubTop),
        hasHeroPre: document.querySelector('#hero pre') !== null,
      };
    })()`);
    assert.equal(mobileShift.agentPressed, true, 'Install by agent toggle should activate on mobile');
    assert.equal(mobileShift.hasHeroPre, false, 'Hero agent mode must not render <pre> on mobile');
    assert.ok(
      mobileShift.h1ShiftMobile <= 1 && mobileShift.subShiftMobile <= 1,
      `Hero shifted vertically on mobile toggle (h1=${mobileShift.h1ShiftMobile}, sub=${mobileShift.subShiftMobile})`
    );
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 1280,
      height: 800,
      deviceScaleFactor: 1,
      mobile: false,
    });

    // 2. Check Radix Accordion open animation on /pricing FAQ
    await cdp.send('Page.navigate', { url: `http://127.0.0.1:${port}/pricing` });
    await cdp.eval(`new Promise((resolve) => {
      const started = Date.now();
      const tick = () => {
        if ((document.body?.innerText || '').includes('Simple pricing') || Date.now() - started > 5000) resolve(true);
        else setTimeout(tick, 80);
      };
      tick();
    })`);
    const faqAnim = await cdp.eval(`(async () => {
      const trigger = Array.from(document.querySelectorAll('button[aria-expanded="false"]')).find((b) =>
        b.hasAttribute('data-radix-collection-item')
      );
      if (!trigger) return { found: false };
      trigger.click();
      await new Promise((r) => setTimeout(r, 80));
      const panel = document.querySelector('.animate-accordion-content[data-state="open"]');
      const animName = panel ? getComputedStyle(panel).animationName : 'none';
      return {
        found: true,
        open: trigger.getAttribute('data-state') === 'open' || trigger.getAttribute('aria-expanded') === 'true',
        animName,
      };
    })()`);
    assert.equal(faqAnim.found, true, 'Expected FAQ AccordionTrigger on /pricing');
    assert.equal(faqAnim.open, true, 'Expected FAQ accordion to open on click');
    assert.equal(faqAnim.animName, 'vigillAccordionDown', `Expected vigillAccordionDown animation, got ${faqAnim.animName}`);
  });

  it('enforces concentric radii and balanced pill-group padding across all public pages', async () => {
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 1280,
      height: 800,
      deviceScaleFactor: 1,
      mobile: false,
    });
    for (const route of ['/', '/features', '/pricing', '/about', '/docs', '/app']) {
      await cdp.send('Page.navigate', { url: `http://127.0.0.1:${port}${route}` });
      await cdp.eval(`new Promise((resolve) => {
        const started = Date.now();
        const tick = () => {
          if (document.querySelector('main') || Date.now() - started > 4000) resolve(true);
          else setTimeout(tick, 80);
        };
        tick();
      })`);
      await new Promise((r) => setTimeout(r, 250));
      const violations = await cdp.eval(`(() => {
        const issues = [];
        // 1. Pill groups & tablists must have balanced padding (>= 3px) and no clipped children
        for (const grp of document.querySelectorAll('[role="group"], [role="tablist"]')) {
          const cs = getComputedStyle(grp);
          if (parseFloat(cs.borderTopLeftRadius) < 16) continue;
          const pt = parseFloat(cs.paddingTop);
          const pb = parseFloat(cs.paddingBottom);
          const gr = grp.getBoundingClientRect();
          if (gr.width === 0 || gr.height === 0) continue;
          if (pt < 3 || pb < 3) {
            issues.push('tight pill padding on ' + grp.tagName + ' (pt=' + pt + ', pb=' + pb + ')');
          }
          for (const child of grp.querySelectorAll('button, a')) {
            const cr = child.getBoundingClientRect();
            if (cr.width === 0 || cr.height === 0) continue;
            if (cr.top < gr.top - 1 || cr.bottom > gr.bottom + 1) {
              issues.push('child overflows pill group vertically: ' + (child.innerText || '').trim());
            }
          }
        }
        // 2. Non-pill nested cards/boxes must never have innerRadius > outerRadius
        const els = Array.from(document.querySelectorAll('main div, main section, main pre')).filter((el) => {
          const r = el.getBoundingClientRect();
          const cs = getComputedStyle(el);
          return r.width > 60 && r.height > 32 && parseFloat(cs.borderTopLeftRadius) >= 8 && parseFloat(cs.borderTopLeftRadius) < 100 && cs.borderTopWidth !== '0px';
        });
        for (const el of els) {
          const innerR = parseFloat(getComputedStyle(el).borderTopLeftRadius);
          let p = el.parentElement;
          while (p && p.tagName !== 'MAIN' && p.tagName !== 'BODY') {
            const pcs = getComputedStyle(p);
            const pr = parseFloat(pcs.borderTopLeftRadius);
            if (pr >= 8 && pr < 100 && pcs.borderTopWidth !== '0px') {
              if (innerR > pr + 0.5) {
                issues.push('innerRadius ' + innerR + 'px > outerRadius ' + pr + 'px');
              }
              break;
            }
            p = p.parentElement;
          }
        }
        return issues;
      })()`);
      assert.deepEqual(violations, [], `${route}: geometry violations: ${violations.join('; ')}`);
    }
  });

  it('scales root typography adaptively on 27-inch QHD (2560x1440) and renders high-contrast hero subtext', async () => {
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 1280,
      height: 800,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await cdp.send('Page.navigate', { url: `http://127.0.0.1:${port}/` });
    await cdp.eval(`new Promise((resolve) => {
      const started = Date.now();
      const tick = () => {
        if (document.querySelector('h1') || Date.now() - started > 5000) resolve(true);
        else setTimeout(tick, 80);
      };
      tick();
    })`);
    const desktopRootPx = await cdp.eval(`parseFloat(getComputedStyle(document.documentElement).fontSize)`);
    assert.equal(desktopRootPx, 16, `Expected 16px root font-size at 1280px, got ${desktopRootPx}`);

    const heroSub = await cdp.eval(`(() => {
      const h1 = document.querySelector('h1');
      const p = h1?.parentElement?.querySelector('p');
      if (!p) return { found: false };
      return {
        found: true,
        className: p.className,
        color: getComputedStyle(p).color,
        fontSize: parseFloat(getComputedStyle(p).fontSize),
      };
    })()`);
    assert.equal(heroSub.found, true, 'Expected hero subtitle <p> on landing page');
    assert.equal(
      heroSub.className.includes('text-muted-foreground'),
      false,
      'Hero subtitle must not use text-muted-foreground'
    );

    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 2560,
      height: 1440,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await new Promise((r) => setTimeout(r, 150));
    const qhdMetrics = await cdp.eval(`(() => {
      const h1 = document.querySelector('h1');
      const p = h1?.parentElement?.querySelector('p');
      return {
        rootPx: parseFloat(getComputedStyle(document.documentElement).fontSize),
        heroSubPx: p ? parseFloat(getComputedStyle(p).fontSize) : 0,
      };
    })()`);
    assert.ok(qhdMetrics.rootPx >= 20, `Expected root font-size >= 20px at 2560px, got ${qhdMetrics.rootPx}`);
    assert.ok(
      qhdMetrics.heroSubPx > heroSub.fontSize + 4,
      `Expected hero subtitle to scale up at 2560px (desktop=${heroSub.fontSize}, qhd=${qhdMetrics.heroSubPx})`
    );
  });

  it('scrapes Admin & Analytics from main customer UI and enforces identical WorkspacePage margins across work.vigill.dev (/mail, /admin, /analytics)', async () => {
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 1440,
      height: 960,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await cdp.send('Page.navigate', { url: `http://127.0.0.1:${port}/` });
    await cdp.eval(`(() => {
      const b64 = (s) => btoa(s).replace(/=/g, '').replace(/\\+/g, '-').replace(/\\//g, '_');
      const exp = Math.floor(Date.now() / 1000) + 3600;
      const jwt = b64('{"alg":"HS256"}') + '.' + b64(JSON.stringify({ sub: 'u_admin', email: 'hello@vigill.dev', name: 'Admin', email_verified: true, exp })) + '.sig';
      localStorage.setItem('vigill_analytics_consent_v1', 'granted');
      localStorage.setItem('vigill_cloud_session_v1', JSON.stringify({
        uid: 'u_admin',
        email: 'hello@vigill.dev',
        displayName: 'Admin',
        emailVerified: true,
        idToken: jwt,
        refreshToken: 'rt_test'
      }));
      return true;
    })()`);

    // 1. Verify main customer app (/app and /app/devices) has NO Admin Portal or Analytics nav links
    const metricsByMainRoute = {};
    for (const route of ['/app', '/app/devices']) {
      cdp.consoleErrors = [];
      cdp.pageErrors = [];
      await cdp.send('Page.navigate', { url: `http://127.0.0.1:${port}${route}` });
      await cdp.eval(`new Promise((resolve) => {
        const started = Date.now();
        const tick = () => {
          if (document.querySelector('main h1') || Date.now() - started > 5000) resolve(true);
          else setTimeout(tick, 80);
        };
        tick();
      })`);
      await new Promise((r) => setTimeout(r, 250));

      const m = await cdp.eval(`(() => {
        const main = document.querySelector('main');
        const shell = main?.querySelector('h1')?.closest('header')?.parentElement;
        const header = main?.querySelector('h1')?.closest('header');
        const h1 = main?.querySelector('h1');
        const cs = shell ? getComputedStyle(shell) : null;
        const hcs = header ? getComputedStyle(header) : null;
        const h1Rect = h1 ? h1.getBoundingClientRect() : null;
        const mainRect = main ? main.getBoundingClientRect() : null;
        const navText = document.querySelector('aside nav')?.innerText || '';
        return {
          title: h1?.innerText || '',
          navText,
          paddingLeft: cs ? parseFloat(cs.paddingLeft) : 0,
          paddingRight: cs ? parseFloat(cs.paddingRight) : 0,
          paddingTop: cs ? parseFloat(cs.paddingTop) : 0,
          headerBorderBottom: hcs ? parseFloat(hcs.borderBottomWidth) : 0,
          h1OffsetLeft: h1Rect && mainRect ? Math.round(h1Rect.left - mainRect.left) : -1,
          overflow: document.documentElement.scrollWidth - window.innerWidth,
        };
      })()`);
      assert.equal(/Admin Portal|Analytics/i.test(m.navText), false, 'Main app sidebar must not show Admin Portal or Analytics');
      assert.ok(m.paddingLeft >= 28, `${route}: expected shell paddingLeft >= 28px, got ${m.paddingLeft}`);
      assert.equal(m.paddingLeft, m.paddingRight);
      assert.equal(m.headerBorderBottom, 1);
      assert.ok(m.overflow <= 2);
      assert.deepEqual(cdp.pageErrors, []);
      metricsByMainRoute[route] = m;
    }
    await cdp.eval(`localStorage.removeItem('vigill_cloud_session_v1')`);

    // 2. Verify separate Vigill Work UI (`dist-work`: /mail, /admin, /analytics, /admin?tab=templates)
    await cdp.send('Page.navigate', { url: `http://127.0.0.1:${workPort}/` });
    await cdp.eval(`(() => {
      const b64 = (s) => btoa(s).replace(/=/g, '').replace(/\\+/g, '-').replace(/\\//g, '_');
      const exp = Math.floor(Date.now() / 1000) + 3600;
      const jwt = b64('{"alg":"HS256"}') + '.' + b64(JSON.stringify({ sub: 'u_admin', email: 'hello@vigill.dev', name: 'Admin', email_verified: true, exp })) + '.sig';
      localStorage.setItem('vigill_work_session_v1', JSON.stringify({
        uid: 'u_admin',
        email: 'hello@vigill.dev',
        displayName: 'Admin',
        idToken: jwt,
        refreshToken: 'wrt_test'
      }));
      return true;
    })()`);

    const metricsByWorkRoute = {};
    for (const route of ['/mail', '/admin', '/analytics', '/admin?tab=templates']) {
      cdp.consoleErrors = [];
      cdp.pageErrors = [];
      await cdp.send('Page.navigate', { url: `http://127.0.0.1:${workPort}${route}` });
      await cdp.eval(`new Promise((resolve) => {
        const started = Date.now();
        const tick = () => {
          if (document.querySelector('main h1') || Date.now() - started > 5000) resolve(true);
          else setTimeout(tick, 80);
        };
        tick();
      })`);
      await new Promise((r) => setTimeout(r, 250));

      const m = await cdp.eval(`(() => {
        const main = document.querySelector('main');
        const shell = main?.querySelector('h1')?.closest('header')?.parentElement;
        const header = main?.querySelector('h1')?.closest('header');
        const h1 = main?.querySelector('h1');
        const cs = shell ? getComputedStyle(shell) : null;
        const hcs = header ? getComputedStyle(header) : null;
        const h1Rect = h1 ? h1.getBoundingClientRect() : null;
        const mainRect = main ? main.getBoundingClientRect() : null;
        return {
          title: h1?.innerText || '',
          bodyText: document.body?.innerText || '',
          paddingLeft: cs ? parseFloat(cs.paddingLeft) : 0,
          paddingRight: cs ? parseFloat(cs.paddingRight) : 0,
          paddingTop: cs ? parseFloat(cs.paddingTop) : 0,
          headerBorderBottom: hcs ? parseFloat(hcs.borderBottomWidth) : 0,
          h1OffsetLeft: h1Rect && mainRect ? Math.round(h1Rect.left - mainRect.left) : -1,
          overflow: document.documentElement.scrollWidth - window.innerWidth,
        };
      })()`);
      assert.ok(m.paddingLeft >= 28, `work ${route}: expected shell paddingLeft >= 28px, got ${m.paddingLeft}`);
      assert.equal(m.paddingLeft, m.paddingRight, `work ${route}: symmetric horizontal padding required`);
      assert.ok(m.paddingTop >= 24, `work ${route}: expected shell paddingTop >= 24px, got ${m.paddingTop}`);
      assert.equal(m.headerBorderBottom, 1, `work ${route}: expected 1px bottom border on WorkspaceHeader`);
      assert.ok(m.overflow <= 2, `work ${route}: unexpected desktop overflow ${m.overflow}px`);
      assert.deepEqual(cdp.pageErrors, [], `work ${route}: page errors: ${cdp.pageErrors.join('; ')}`);
      metricsByWorkRoute[route] = m;
    }

    assert.ok(
      metricsByWorkRoute['/mail'].bodyText.includes('Loving Vigill across Claude Code and Cursor'),
      'Work /mail should render Personal Inbox messages'
    );
    assert.equal(
      metricsByWorkRoute['/mail'].h1OffsetLeft,
      metricsByWorkRoute['/admin'].h1OffsetLeft,
      'Mail and Admin h1 left offset must match identically'
    );
    assert.equal(
      metricsByWorkRoute['/analytics'].h1OffsetLeft,
      metricsByWorkRoute['/admin'].h1OffsetLeft,
      'Analytics and Admin h1 left offset must match identically'
    );

    // 3. Verify mobile (375x812) on Vigill Work (/mail, /admin, /analytics) has 20px gutters and zero overflow
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 375,
      height: 812,
      deviceScaleFactor: 1,
      mobile: true,
    });
    for (const route of ['/mail', '/admin', '/analytics']) {
      await cdp.send('Page.navigate', { url: `http://127.0.0.1:${workPort}${route}` });
      await cdp.eval(`new Promise((resolve) => {
        const started = Date.now();
        const tick = () => {
          if (document.querySelector('main h1') || Date.now() - started > 5000) resolve(true);
          else setTimeout(tick, 80);
        };
        tick();
      })`);
      await new Promise((r) => setTimeout(r, 250));
      const mob = await cdp.eval(`(() => {
        const h1 = document.querySelector('main h1');
        const header = h1?.closest('header');
        const shell = header?.parentElement;
        const cs = shell ? getComputedStyle(shell) : null;
        const maxBtnRight = Math.max(
          0,
          ...Array.from(header?.querySelectorAll('button') || []).map((b) => b.getBoundingClientRect().right)
        );
        return {
          paddingLeft: cs ? parseFloat(cs.paddingLeft) : 0,
          overflow: document.documentElement.scrollWidth - window.innerWidth,
          maxBtnRight,
          innerW: window.innerWidth,
        };
      })()`);
      assert.equal(mob.paddingLeft, 20, `work ${route} mobile: expected 20px px-5 gutter, got ${mob.paddingLeft}`);
      assert.ok(mob.overflow <= 2, `work ${route} mobile: horizontal overflow ${mob.overflow}px`);
      assert.ok(
        mob.maxBtnRight <= mob.innerW - 16,
        `work ${route} mobile: header button clipped past right gutter (maxBtnRight=${mob.maxBtnRight}, innerW=${mob.innerW})`
      );
    }

    await cdp.eval(`localStorage.removeItem('vigill_work_session_v1')`);
  });
});
