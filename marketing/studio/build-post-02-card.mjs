#!/usr/bin/env node
/**
 * Vigill Studio — Companion Post #2 (v2) Visual Card (1080x1350 · 4:5 Portrait)
 * Narrative: "Tired of pouring context into every new session? Meet a brain for your agents that grows with you."
 * Mineral Paper (#fafaf9) canvas + Recessed Obsidian Ink (#090a0f / #11131a) Slab.
 * Zero internal paths, zero emoji glyphs — 100% customer outcome focused.
 */

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '../..');
const FONTS_DIR = path.join(REPO_ROOT, 'cloud/public/fonts');
const OUT_DIR = path.join(REPO_ROOT, 'marketing/videos');
const CHROME = '/home/rajeevchourey/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome';

fs.mkdirSync(OUT_DIR, { recursive: true });

const WATCHPOINT_SVG = (size, color) => `
<svg width="${size}" height="${size}" viewBox="0 0 28 28" fill="none" xmlns="http://www.w3.org/2000/svg">
  <path d="M4.2 11.8A11.4 11.4 0 0 1 23.8 11.8" stroke="${color}" stroke-width="2.2" stroke-linecap="round"/>
  <path d="M7.2 14.5L14 23.6L20.8 14.5" stroke="${color}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>
  <circle cx="14" cy="12.2" r="2.6" fill="${color}"/>
</svg>`;

const CLAUDE_SVG = `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="m4.7144 15.9555 4.7174-2.6471.079-.2307-.079-.1275h-.2307l-.7893-.0486-2.6956-.0729-2.3375-.0971-2.2646-.1214-.5707-.1215-.5343-.7042.0546-.3522.4797-.3218.686.0608 1.5179.1032 2.2767.1578 1.6514.0972 2.4468.255h.3886l.0546-.1579-.1336-.0971-.1032-.0972L6.973 9.8356l-2.55-1.6879-1.3356-.9714-.7225-.4918-.3643-.4614-.1578-1.0078.6557-.7225.8803.0607.2246.0607.8925.686 1.9064 1.4754 2.4893 1.8336.3643.3035.1457-.1032.0182-.0728-.164-.2733-1.3539-2.4467-1.445-2.4893-.6435-1.032-.17-.6194c-.0607-.255-.1032-.4674-.1032-.7285L6.287.1335 6.6997 0l.9957.1336.419.3642.6192 1.4147 1.0018 2.2282 1.5543 3.0296.4553.8985.2429.8318.091.255h.1579v-.1457l.1275-1.706.2368-2.0947.2307-2.6957.0789-.7589.3764-.9107.7468-.4918.5828.2793.4797.686-.0668.4433-.2853 1.8517-.5586 2.9021-.3643 1.9429h.2125l.2429-.2429.9835-1.3053 1.6514-2.0643.7286-.8196.85-.9046.5464-.4311h1.0321l.759 1.1293-.34 1.1657-1.0625 1.3478-.8804 1.1414-1.2628 1.7-.7893 1.36.0729.1093.1882-.0183 2.8535-.607 1.5421-.2794 1.8396-.3157.8318.3886.091.3946-.3278.8075-1.967.4857-2.3072.4614-3.4364.8136-.0425.0304.0486.0607 1.5482.1457.6618.0364h1.621l3.0175.2247.7892.522.4736.6376-.079.4857-1.2142.6193-1.6393-.3886-3.825-.9107-1.3113-.3279h-.1822v.1093l1.0929 1.0686 2.0035 1.8092 2.5075 2.3314.1275.5768-.3218.4554-.34-.0486-2.2039-1.6575-.85-.7468-1.9246-1.621h-.1275v.17l.4432.6496 2.3436 3.5214.1214 1.0807-.17.3521-.6071.2125-.6679-.1214-1.3721-1.9246L14.38 17.959l-1.1414-1.9428-.1397.079-.674 7.2552-.3156.3703-.7286.2793-.6071-.4614-.3218-.7468.3218-1.4753.3886-1.9246.3157-1.53.2853-1.9004.17-.6314-.0121-.0425-.1397.0182-1.4328 1.9672-2.1796 2.9446-1.7243 1.8456-.4128.164-.7164-.3704.0667-.6618.4008-.5889 2.386-3.0357 1.4389-1.882.929-1.0868-.0062-.1579h-.0546l-6.3385 4.1164-1.1293.1457-.4857-.4554.0608-.7467.2307-.2429 1.9064-1.3114Z" fill="#E89275"/></svg>`;
const CURSOR_SVG = `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M11.503.131 1.891 5.678a.84.84 0 0 0-.42.726v11.188c0 .3.162.575.42.724l9.609 5.55a1 1 0 0 0 .998 0l9.61-5.55a.84.84 0 0 0 .42-.724V6.404a.84.84 0 0 0-.42-.726L12.497.131a1.01 1.01 0 0 0-.996 0M2.657 6.338h18.55c.263 0 .43.287.297.515L12.23 22.918c-.062.107-.229.064-.229-.06V12.335a.59.59 0 0 0-.295-.51l-9.11-5.257c-.109-.063-.064-.23.061-.23" fill="#F1F3F9"/></svg>`;
const CODEX_SVG = `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><circle cx="12" cy="12" r="9.2" stroke="#F1F3F9" stroke-width="2"/><path d="M9.4 9.2L6.6 12L9.4 14.8M14.6 9.2L17.4 12L14.6 14.8" stroke="#F1F3F9" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const ANTIGRAVITY_SVG = `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M12 3.2L20.4 19.6H16.5L12 10.4L7.5 19.6H3.6L12 3.2Z" fill="#60A5FA"/></svg>`;

const X_ICON = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink:0"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>`;
const CHECK_ICON = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink:0"><path d="M20 6 9 17l-5-5"/></svg>`;
const BOLT_ICON = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink:0"><path d="M13 2 4 14h7l-1 8 9-12h-7l1-8z"/></svg>`;

const HTML = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<style>
  @font-face {
    font-family: "Plus Jakarta Sans";
    src: url("/fonts/plus-jakarta-sans-latin-wght-normal.woff2") format("woff2");
    font-weight: 200 800;
  }
  @font-face {
    font-family: "JetBrains Mono";
    src: url("/fonts/jetbrains-mono-latin.woff2") format("woff2");
    font-weight: 400 700;
  }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body {
    width: 1080px;
    height: 1350px;
    overflow: hidden;
    background: #fafaf9;
    color: #14151a;
    font-family: "Plus Jakarta Sans", sans-serif;
    -webkit-font-smoothing: antialiased;
  }
  .canvas {
    width: 1080px;
    height: 1350px;
    padding: 68px 74px;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    background-color: #fafaf9;
    background-image:
      radial-gradient(rgba(37, 99, 235, 0.15) 1.35px, transparent 1.35px),
      radial-gradient(ellipse 52% 40% at 86% 18%, rgba(66, 133, 244, 0.11), transparent 70%),
      radial-gradient(ellipse 46% 38% at 14% 86%, rgba(52, 168, 83, 0.08), transparent 70%);
    background-size: 24px 24px, 100% 100%, 100% 100%;
  }
  .top {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }
  .brand {
    display: inline-flex;
    align-items: center;
    gap: 14px;
  }
  .brand-name {
    font-size: 32px;
    font-weight: 600;
    letter-spacing: -0.03em;
    color: #14151a;
  }
  .url-pill {
    padding: 10px 22px;
    border-radius: 9999px;
    background: #dbeafe;
    color: #172554;
    font-family: "JetBrains Mono", monospace;
    font-size: 19px;
    font-weight: 600;
  }
  .hero {
    display: flex;
    flex-direction: column;
    gap: 16px;
  }
  h1 {
    font-size: 58px;
    font-weight: 600;
    line-height: 1.07;
    letter-spacing: -0.038em;
    color: #14151a;
  }
  h1 .accent {
    color: #2563eb;
  }
  .sub {
    font-size: 25px;
    font-weight: 450;
    line-height: 1.42;
    color: #474b57;
  }
  .slab {
    position: relative;
    border-radius: 32px;
    background: #090a0f;
    border: 2px solid #232736;
    padding: 34px;
    box-shadow: 0 32px 72px -16px rgba(20, 21, 26, 0.22), 0 6px 20px rgba(20, 21, 26, 0.08);
    display: flex;
    flex-direction: column;
    gap: 20px;
    color: #f1f3f9;
  }
  .session-box {
    border-radius: 22px;
    background: #11131a;
    border: 1.5px solid #232736;
    padding: 24px 26px;
    display: flex;
    flex-direction: column;
    gap: 14px;
  }
  .session-box.active {
    border-color: #60a5fa;
  }
  .session-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }
  .box-title {
    display: flex;
    align-items: center;
    gap: 12px;
    font-size: 23px;
    font-weight: 600;
    letter-spacing: -0.02em;
  }
  .pill-tag {
    font-family: "JetBrains Mono", monospace;
    font-size: 16px;
    font-weight: 600;
    padding: 6px 14px;
    border-radius: 9999px;
  }
  .pill-warn {
    background: rgba(251, 191, 36, 0.14);
    color: #fbbf24;
  }
  .pill-fast {
    background: #172c54;
    color: #dbeafe;
  }
  .row-item {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 13px 16px;
    border-radius: 14px;
    font-size: 19.5px;
    font-weight: 500;
  }
  .row-warn {
    background: rgba(251, 191, 36, 0.11);
    color: #fbbf24;
  }
  .row-ok {
    background: rgba(52, 211, 153, 0.13);
    color: #34d399;
  }
  .row-accent {
    background: #172c54;
    color: #dbeafe;
  }
  .relay-bridge {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 14px;
  }
  .relay-line {
    height: 2px;
    width: 110px;
    background: linear-gradient(90deg, transparent, #60a5fa, transparent);
  }
  .relay-pill {
    display: inline-flex;
    align-items: center;
    gap: 10px;
    padding: 9px 20px;
    border-radius: 9999px;
    background: #172c54;
    border: 1px solid #2b4c8c;
    color: #dbeafe;
    font-size: 18px;
    font-weight: 600;
  }
  .agent-strip {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding-top: 4px;
    color: #adb5c8;
    font-size: 18px;
    font-weight: 500;
  }
  .agent-icons {
    display: flex;
    align-items: center;
    gap: 14px;
  }
  .agent-dot {
    width: 38px;
    height: 38px;
    border-radius: 11px;
    background: #181b25;
    border: 1px solid #232736;
    display: flex;
    align-items: center;
    justify-content: center;
  }
  .footer {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
  }
  .foot-chip {
    padding: 13px 22px;
    border-radius: 9999px;
    background: #f3f3f1;
    border: 1.5px solid #e2e2dd;
    font-size: 19px;
    font-weight: 600;
    color: #14151a;
  }
  .foot-chip.primary {
    background: #2563eb;
    border-color: #2563eb;
    color: #ffffff;
  }
</style>
</head>
<body>
  <div class="canvas">
    <div class="top">
      <div class="brand">
        ${WATCHPOINT_SVG(40, '#14151a')}
        <span class="brand-name">Vigill</span>
      </div>
      <span class="url-pill">vigill.dev</span>
    </div>

    <div class="hero">
      <h1>Tired of pouring context into every new session?<br/><span class="accent">Give your agents a brain that grows with you.</span></h1>
      <p class="sub">Skip massive handoff docs. Vigill quietly learns from your work and recalls context in milliseconds.</p>
    </div>

    <div class="slab">
      <div class="session-box">
        <div class="session-head">
          <div class="box-title"><span style="color:#adb5c8">Without a shared brain</span></div>
          <span class="pill-tag pill-warn">Every new session</span>
        </div>
        <div class="row-item row-warn">${X_ICON}<span>Re-pasting project rules, stack choices &amp; prior context</span></div>
        <div class="row-item row-warn">${X_ICON}<span>Writing huge handoffs just to switch between agents</span></div>
      </div>

      <div class="relay-bridge">
        <span class="relay-line"></span>
        <span class="relay-pill">${WATCHPOINT_SVG(20, '#dbeafe')}<span>Introducing Vigill</span></span>
        <span class="relay-line"></span>
      </div>

      <div class="session-box active">
        <div class="session-head">
          <div class="box-title">${WATCHPOINT_SVG(24, '#60a5fa')}<span>One Brain Across Every Agent</span></div>
          <span class="pill-tag pill-fast">~40 ms pickup</span>
        </div>
        <div class="row-item row-accent">${BOLT_ICON}<span>Watches &amp; learns quietly from your work automatically</span></div>
        <div class="row-item row-ok">${CHECK_ICON}<span>Associates with all 6 coding agents out of the box</span></div>
        <div class="agent-strip">
          <span>Connected across Claude Code, Cursor, Codex &amp; more</span>
          <div class="agent-icons">
            <span class="agent-dot">${CLAUDE_SVG}</span>
            <span class="agent-dot">${CURSOR_SVG}</span>
            <span class="agent-dot">${CODEX_SVG}</span>
            <span class="agent-dot">${ANTIGRAVITY_SVG}</span>
          </div>
        </div>
      </div>
    </div>

    <div class="footer">
      <span class="foot-chip">Grows with your work</span>
      <span class="foot-chip">Millisecond recall</span>
      <span class="foot-chip primary">Start free at vigill.dev</span>
    </div>
  </div>
</body>
</html>`;

const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://127.0.0.1');
  if (u.pathname === '/') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(HTML);
    return;
  }
  if (u.pathname.startsWith('/fonts/')) {
    const fp = path.join(FONTS_DIR, path.basename(u.pathname));
    if (fs.existsSync(fp)) {
      res.writeHead(200, { 'Content-Type': 'font/woff2' });
      fs.createReadStream(fp).pipe(res);
      return;
    }
  }
  res.writeHead(404);
  res.end();
});

await new Promise((r) => server.listen(0, '127.0.0.1', r));
const origin = `http://127.0.0.1:${server.address().port}`;

const chrome = spawn(
  CHROME,
  [
    '--headless=new',
    '--no-sandbox',
    '--disable-gpu',
    '--hide-scrollbars',
    '--window-size=1080,1350',
    '--remote-debugging-port=0',
    'about:blank',
  ],
  { stdio: ['ignore', 'ignore', 'pipe'] }
);

const port = await new Promise((resolve, reject) => {
  let buf = '';
  chrome.stderr.on('data', (c) => {
    buf += c.toString();
    const m = buf.match(/DevTools listening on (ws:\/\/[^\s]+)/);
    if (m) resolve(new URL(m[1]).port);
  });
  setTimeout(() => reject(new Error('Chrome timeout')), 10000);
});

const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
const ws = new WebSocket(targets.find((p) => p.type === 'page').webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r, { once: true }));
let nextId = 1;
const pending = new Map();
ws.addEventListener('message', (ev) => {
  const msg = JSON.parse(ev.data.toString());
  if (msg.id && pending.has(msg.id)) {
    const fn = pending.get(msg.id);
    pending.delete(msg.id);
    fn(msg.result);
  }
});
const send = (method, params = {}) =>
  new Promise((resolve) => {
    const id = nextId++;
    pending.set(id, resolve);
    ws.send(JSON.stringify({ id, method, params }));
  });

await send('Page.enable');
await send('Emulation.setDeviceMetricsOverride', {
  width: 1080,
  height: 1350,
  deviceScaleFactor: 1,
  mobile: false,
});
await send('Page.navigate', { url: origin });
await send('Runtime.evaluate', {
  awaitPromise: true,
  expression: `document.fonts.ready.then(() => new Promise((r) => setTimeout(r, 250)))`,
});
const shot = await send('Page.captureScreenshot', { format: 'png' });
const outPath = path.join(OUT_DIR, 'post-02-skip-failed-fixes.png');
fs.writeFileSync(outPath, Buffer.from(shot.data, 'base64'));
console.log(`Saved ${outPath}`);

ws.close();
chrome.kill('SIGKILL');
server.close();
