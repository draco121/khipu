#!/usr/bin/env node
/**
 * Vigill YouTube Publishing Kit Generator
 * - Renders 1920x1080 (16:9, < 2 MB YouTube Studio compliant) Custom Covers:
 *   1. youtube-cover-dark.png (Obsidian Ink #090a0f — Recommended)
 *   2. youtube-cover-light.png (Mineral Paper #fafaf9 — Light Alternate)
 * - Generates introducing-vigill-captions.srt from exact word-level timings
 */

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '../..');
const FONTS_DIR = path.join(REPO_ROOT, 'cloud/public/fonts');
const VIDEO_DIR = path.join(REPO_ROOT, 'marketing/product-hunt/video');
const CHROME = '/home/rajeevchourey/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome';

fs.mkdirSync(VIDEO_DIR, { recursive: true });

const WATCHPOINT_SVG = (size, color) => `
<svg width="${size}" height="${size}" viewBox="0 0 28 28" fill="none" xmlns="http://www.w3.org/2000/svg">
  <path d="M4.2 11.8A11.4 11.4 0 0 1 23.8 11.8" stroke="${color}" stroke-width="2.2" stroke-linecap="round"/>
  <path d="M7.2 14.5L14 23.6L20.8 14.5" stroke="${color}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>
  <circle cx="14" cy="12.2" r="2.6" fill="${color}"/>
</svg>`;

const TOOLS = [
  {
    id: 'claude-code',
    label: 'Claude Code',
    lightColor: '#D97757',
    darkColor: '#E89275',
    viewBox: '0 0 24 24',
    paths: [
      {
        d: 'm4.7144 15.9555 4.7174-2.6471.079-.2307-.079-.1275h-.2307l-.7893-.0486-2.6956-.0729-2.3375-.0971-2.2646-.1214-.5707-.1215-.5343-.7042.0546-.3522.4797-.3218.686.0608 1.5179.1032 2.2767.1578 1.6514.0972 2.4468.255h.3886l.0546-.1579-.1336-.0971-.1032-.0972L6.973 9.8356l-2.55-1.6879-1.3356-.9714-.7225-.4918-.3643-.4614-.1578-1.0078.6557-.7225.8803.0607.2246.0607.8925.686 1.9064 1.4754 2.4893 1.8336.3643.3035.1457-.1032.0182-.0728-.164-.2733-1.3539-2.4467-1.445-2.4893-.6435-1.032-.17-.6194c-.0607-.255-.1032-.4674-.1032-.7285L6.287.1335 6.6997 0l.9957.1336.419.3642.6192 1.4147 1.0018 2.2282 1.5543 3.0296.4553.8985.2429.8318.091.255h.1579v-.1457l.1275-1.706.2368-2.0947.2307-2.6957.0789-.7589.3764-.9107.7468-.4918.5828.2793.4797.686-.0668.4433-.2853 1.8517-.5586 2.9021-.3643 1.9429h.2125l.2429-.2429.9835-1.3053 1.6514-2.0643.7286-.8196.85-.9046.5464-.4311h1.0321l.759 1.1293-.34 1.1657-1.0625 1.3478-.8804 1.1414-1.2628 1.7-.7893 1.36.0729.1093.1882-.0183 2.8535-.607 1.5421-.2794 1.8396-.3157.8318.3886.091.3946-.3278.8075-1.967.4857-2.3072.4614-3.4364.8136-.0425.0304.0486.0607 1.5482.1457.6618.0364h1.621l3.0175.2247.7892.522.4736.6376-.079.4857-1.2142.6193-1.6393-.3886-3.825-.9107-1.3113-.3279h-.1822v.1093l1.0929 1.0686 2.0035 1.8092 2.5075 2.3314.1275.5768-.3218.4554-.34-.0486-2.2039-1.6575-.85-.7468-1.9246-1.621h-.1275v.17l.4432.6496 2.3436 3.5214.1214 1.0807-.17.3521-.6071.2125-.6679-.1214-1.3721-1.9246L14.38 17.959l-1.1414-1.9428-.1397.079-.674 7.2552-.3156.3703-.7286.2793-.6071-.4614-.3218-.7468.3218-1.4753.3886-1.9246.3157-1.53.2853-1.9004.17-.6314-.0121-.0425-.1397.0182-1.4328 1.9672-2.1796 2.9446-1.7243 1.8456-.4128.164-.7164-.3704.0667-.6618.4008-.5889 2.386-3.0357 1.4389-1.882.929-1.0868-.0062-.1579h-.0546l-6.3385 4.1164-1.1293.1457-.4857-.4554.0608-.7467.2307-.2429 1.9064-1.3114Z',
      },
    ],
  },
  {
    id: 'cursor',
    label: 'Cursor',
    lightColor: '#14151A',
    darkColor: '#F1F3F9',
    viewBox: '0 0 24 24',
    paths: [
      {
        d: 'M11.503.131 1.891 5.678a.84.84 0 0 0-.42.726v11.188c0 .3.162.575.42.724l9.609 5.55a1 1 0 0 0 .998 0l9.61-5.55a.84.84 0 0 0 .42-.724V6.404a.84.84 0 0 0-.42-.726L12.497.131a1.01 1.01 0 0 0-.996 0M2.657 6.338h18.55c.263 0 .43.287.297.515L12.23 22.918c-.062.107-.229.064-.229-.06V12.335a.59.59 0 0 0-.295-.51l-9.11-5.257c-.109-.063-.064-.23.061-.23',
      },
    ],
  },
  {
    id: 'codex',
    label: 'Codex',
    lightColor: '#14151A',
    darkColor: '#F1F3F9',
    viewBox: '0 0 24 24',
    paths: [
      {
        d: 'M9.205 8.658v-2.26c0-.19.072-.333.238-.428l4.543-2.616c.619-.357 1.356-.523 2.117-.523 2.854 0 4.662 2.212 4.662 4.566 0 .167 0 .357-.024.547l-4.71-2.759a.797.797 0 00-.856 0l-5.97 3.473zm10.609 8.8V12.06c0-.333-.143-.57-.429-.737l-5.97-3.473 1.95-1.118a.433.433 0 01.476 0l4.543 2.617c1.309.76 2.189 2.378 2.189 3.948 0 1.808-1.07 3.473-2.76 4.163zM7.802 12.703l-1.95-1.142c-.167-.095-.239-.238-.239-.428V5.899c0-2.545 1.95-4.472 4.591-4.472 1 0 1.927.333 2.712.928L8.23 5.067c-.285.166-.428.404-.428.737v6.898zM12 15.128l-2.795-1.57v-3.33L12 8.658l2.795 1.57v3.33L12 15.128zm1.796 7.23c-1 0-1.927-.332-2.712-.927l4.686-2.712c.285-.166.428-.404.428-.737v-6.898l1.974 1.142c.167.095.238.238.238.428v5.233c0 2.545-1.974 4.472-4.614 4.472zm-5.637-5.303l-4.544-2.617c-1.308-.761-2.188-2.378-2.188-3.948A4.482 4.482 0 014.21 6.327v5.423c0 .333.143.571.428.738l5.947 3.449-1.95 1.118a.432.432 0 01-.476 0zm-.262 3.9c-2.688 0-4.662-2.021-4.662-4.519 0-.19.024-.38.047-.57l4.686 2.71c.286.167.571.167.856 0l5.97-3.448v2.26c0 .19-.07.333-.237.428l-4.543 2.616c-.619.357-1.356.523-2.117.523zm5.899 2.83a5.947 5.947 0 005.827-4.756C22.287 18.339 24 15.84 24 13.296c0-1.665-.713-3.282-1.998-4.448.119-.5.19-.999.19-1.498 0-3.401-2.759-5.947-5.946-5.947-.642 0-1.26.095-1.88.31A5.962 5.962 0 0010.205 0a5.947 5.947 0 00-5.827 4.757C1.713 5.447 0 7.945 0 10.49c0 1.666.713 3.283 1.998 4.448-.119.5-.19 1-.19 1.499 0 3.401 2.759 5.946 5.946 5.946.642 0 1.26-.095 1.88-.309a5.96 5.96 0 004.162 1.713z',
      },
    ],
  },
  {
    id: 'antigravity',
    label: 'Antigravity',
    lightColor: '#2563EB',
    darkColor: '#60A5FA',
    viewBox: '10 14 92 84',
    paths: [
      {
        d: 'M89.6992 93.695C94.3659 97.195 101.366 94.8617 94.9492 88.445C75.6992 69.7783 79.7825 18.445 55.8659 18.445C31.9492 18.445 36.0325 69.7783 16.7825 88.445C9.78251 95.445 17.3658 97.195 22.0325 93.695C40.1159 81.445 38.9492 59.8617 55.8659 59.8617C72.7825 59.8617 71.6159 81.445 89.6992 93.695Z',
      },
    ],
  },
  {
    id: 'windsurf',
    label: 'Windsurf',
    lightColor: '#0D9488',
    darkColor: '#2DD4BF',
    viewBox: '0 0 24 24',
    paths: [
      {
        d: 'M23.55 5.067c-1.2038-.002-2.1806.973-2.1806 2.1765v4.8676c0 .972-.8035 1.7594-1.7597 1.7594-.568 0-1.1352-.286-1.4718-.7659l-4.9713-7.1003c-.4125-.5896-1.0837-.941-1.8103-.941-1.1334 0-2.1533.9635-2.1533 2.153v4.8957c0 .972-.7969 1.7594-1.7596 1.7594-.57 0-1.1363-.286-1.4728-.7658L.4076 5.1598C.2822 4.9798 0 5.0688 0 5.2882v4.2452c0 .2147.0656.4228.1884.599l5.4748 7.8183c.3234.462.8006.8052 1.3509.9298 1.3771.313 2.6446-.747 2.6446-2.0977v-4.893c0-.972.7875-1.7593 1.7596-1.7593h.003a1.798 1.798 0 0 1 1.4718.7658l4.9723 7.0994c.4135.5905 1.05.941 1.8093.941 1.1587 0 2.1515-.9645 2.1515-2.153v-4.8948c0-.972.7875-1.7594 1.7596-1.7594h.194a.22.22 0 0 0 .2204-.2202v-4.622a.22.22 0 0 0-.2203-.2203Z',
      },
    ],
  },
  {
    id: 'opencode',
    label: 'OpenCode',
    lightColor: '#14151A',
    darkColor: '#F1F3F9',
    viewBox: '0 0 240 300',
    paths: [
      { d: 'M180 240H60V120H180V240Z', fillOpacity: 0.32 },
      { d: 'M180 60H60V240H180V60ZM240 300H0V0H240V300Z' },
    ],
  },
];

function renderToolSvg(tool, isDark, size = 28) {
  const color = isDark ? tool.darkColor : tool.lightColor;
  const paths = tool.paths
    .map(
      (p) =>
        `<path d="${p.d}" fill="${color}"${p.fillOpacity ? ` fill-opacity="${p.fillOpacity}"` : ''} />`
    )
    .join('');
  return `<svg width="${size}" height="${size}" viewBox="${tool.viewBox}" fill="none" xmlns="http://www.w3.org/2000/svg">${paths}</svg>`;
}

function buildCoverHtml(mode = 'dark') {
  const isDark = mode === 'dark';
  const bg = isDark ? '#090a0f' : '#fafaf9';
  const fg = isDark ? '#f1f3f9' : '#14151a';
  const muted = isDark ? '#adb5c8' : '#474b57';
  const surfaceLow = isDark ? '#11131a' : '#f3f3f1';
  const surface = isDark ? '#181b25' : '#eaeae6';
  const border = isDark ? '#232736' : '#e2e2dd';
  const primary = isDark ? '#60a5fa' : '#2563eb';
  const primaryContainer = isDark ? '#172c54' : '#dbeafe';
  const onPrimaryContainer = isDark ? '#dbeafe' : '#172554';
  const dotColor = isDark ? 'rgba(96, 165, 250, 0.22)' : 'rgba(37, 99, 235, 0.16)';

  const toolPillsHtml = TOOLS.map(
    (t) => `
      <div class="tool-card">
        <div class="tool-icon-wrap">${renderToolSvg(t, isDark, 28)}</div>
        <span class="tool-name">${t.label}</span>
      </div>
    `
  ).join('');

  return `<!doctype html>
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
    width: 1920px;
    height: 1080px;
    overflow: hidden;
    background: ${bg};
    color: ${fg};
    font-family: "Plus Jakarta Sans", sans-serif;
    -webkit-font-smoothing: antialiased;
  }
  .canvas {
    position: relative;
    width: 1920px;
    height: 1080px;
    padding: 84px 96px;
    display: grid;
    grid-template-columns: 1.08fr 0.92fr;
    gap: 56px;
    align-items: center;
    background-color: ${bg};
    background-image:
      radial-gradient(${dotColor} 1.35px, transparent 1.35px),
      radial-gradient(ellipse 46% 44% at 80% 34%, rgba(66, 133, 244, ${isDark ? '0.18' : '0.13'}), transparent 72%),
      radial-gradient(ellipse 38% 36% at 68% 72%, rgba(52, 168, 83, ${isDark ? '0.11' : '0.09'}), transparent 70%),
      radial-gradient(ellipse 34% 32% at 90% 74%, rgba(251, 188, 4, ${isDark ? '0.08' : '0.07'}), transparent 68%);
    background-size: 24px 24px, 100% 100%, 100% 100%, 100% 100%;
  }
  .left {
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    height: 100%;
    padding: 12px 0;
  }
  .brand {
    display: inline-flex;
    align-items: center;
    gap: 16px;
  }
  .brand-name {
    font-size: 36px;
    font-weight: 600;
    letter-spacing: -0.03em;
    color: ${fg};
  }
  .headline-wrap {
    display: flex;
    flex-direction: column;
    gap: 28px;
  }
  h1 {
    font-size: 102px;
    font-weight: 600;
    line-height: 1.02;
    letter-spacing: -0.04em;
    color: ${fg};
  }
  h1 .accent {
    color: ${primary};
  }
  .sub {
    font-size: 31px;
    font-weight: 450;
    line-height: 1.38;
    letter-spacing: -0.015em;
    color: ${muted};
    max-width: 28ch;
  }
  .badges {
    display: flex;
    align-items: center;
    gap: 16px;
  }
  .pill-primary {
    display: inline-flex;
    align-items: center;
    gap: 10px;
    height: 54px;
    padding: 0 24px;
    border-radius: 9999px;
    background: ${primaryContainer};
    color: ${onPrimaryContainer};
    font-family: "JetBrains Mono", monospace;
    font-size: 21px;
    font-weight: 600;
    letter-spacing: -0.01em;
  }
  .pill-neutral {
    display: inline-flex;
    align-items: center;
    gap: 10px;
    height: 54px;
    padding: 0 24px;
    border-radius: 9999px;
    background: ${surfaceLow};
    border: 1.5px solid ${border};
    color: ${fg};
    font-family: "JetBrains Mono", monospace;
    font-size: 21px;
    font-weight: 500;
  }
  .right {
    display: flex;
    flex-direction: column;
    justify-content: center;
    padding-bottom: 24px; /* keeps bottom-right clear of YouTube 0:49 timestamp */
  }
  .relay-card {
    position: relative;
    border-radius: 36px;
    background: ${surfaceLow};
    border: 2px solid ${border};
    padding: 40px;
    box-shadow: ${
      isDark
        ? '0 36px 80px -16px rgba(0, 0, 0, 0.72)'
        : '0 32px 72px -16px rgba(20, 21, 26, 0.14), 0 4px 16px rgba(20, 21, 26, 0.05)'
    };
    display: flex;
    flex-direction: column;
    gap: 28px;
  }
  .relay-card::before {
    content: "";
    position: absolute;
    inset: -2px;
    border-radius: 36px;
    border: 2.5px solid transparent;
    background: linear-gradient(125deg, #4285f4 0%, #34a853 34%, #fbbc04 66%, #ea4335 100%) border-box;
    -webkit-mask: linear-gradient(#fff 0 0) padding-box, linear-gradient(#fff 0 0) border-box;
    -webkit-mask-composite: xor;
    mask-composite: exclude;
    opacity: ${isDark ? '0.62' : '0.52'};
    pointer-events: none;
  }
  .hub-banner {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 22px 26px;
    border-radius: 24px;
    background: ${surface};
    border: 1.5px solid ${border};
  }
  .hub-left {
    display: flex;
    align-items: center;
    gap: 16px;
  }
  .hub-icon {
    width: 54px;
    height: 54px;
    border-radius: 16px;
    background: ${primaryContainer};
    display: flex;
    align-items: center;
    justify-content: center;
  }
  .hub-title {
    font-size: 24px;
    font-weight: 600;
    letter-spacing: -0.02em;
    color: ${fg};
  }
  .hub-sub {
    font-size: 18px;
    color: ${muted};
    margin-top: 2px;
  }
  .hub-tag {
    padding: 8px 18px;
    border-radius: 9999px;
    background: ${primaryContainer};
    color: ${onPrimaryContainer};
    font-family: "JetBrains Mono", monospace;
    font-size: 17px;
    font-weight: 600;
  }
  .tools-grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 16px;
  }
  .tool-card {
    display: flex;
    align-items: center;
    gap: 16px;
    padding: 18px 22px;
    border-radius: 20px;
    background: ${bg};
    border: 1.5px solid ${border};
  }
  .tool-icon-wrap {
    width: 44px;
    height: 44px;
    border-radius: 12px;
    background: ${surface};
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }
  .tool-name {
    font-size: 23px;
    font-weight: 600;
    letter-spacing: -0.02em;
    color: ${fg};
  }
  .handoff-note {
    padding: 20px 24px;
    border-radius: 20px;
    background: ${isDark ? '#0d1424' : '#eff6ff'};
    border: 1.5px solid ${isDark ? '#1e3a6e' : '#bfdbfe'};
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
  }
  .handoff-text {
    font-size: 22px;
    font-weight: 500;
    letter-spacing: -0.015em;
    color: ${fg};
  }
  .handoff-dot {
    width: 12px;
    height: 12px;
    border-radius: 9999px;
    background: ${primary};
    box-shadow: 0 0 0 5px ${isDark ? 'rgba(96,165,250,0.22)' : 'rgba(37,99,235,0.18)'};
    flex-shrink: 0;
  }
</style>
</head>
<body>
  <div class="canvas">
    <div class="left">
      <div class="brand">
        ${WATCHPOINT_SVG(46, fg)}
        <span class="brand-name">Vigill</span>
      </div>

      <div class="headline-wrap">
        <h1>One memory<br/>for <span class="accent">all your</span><br/>AI tools.</h1>
        <p class="sub">Fix once in Claude Code. Cursor, Codex, and Antigravity already know.</p>
      </div>

      <div class="badges">
        <span class="pill-primary">82.7% recall</span>
        <span class="pill-neutral">31 MB · Local &amp; E2EE</span>
      </div>
    </div>

    <div class="right">
      <div class="relay-card">
        <div class="hub-banner">
          <div class="hub-left">
            <div class="hub-icon">${WATCHPOINT_SVG(30, onPrimaryContainer)}</div>
            <div>
              <div class="hub-title">Shared Memory</div>
              <div class="hub-sub">Plain notes · Secrets hidden automatically</div>
            </div>
          </div>
          <span class="hub-tag">Synced</span>
        </div>

        <div class="tools-grid">
          ${toolPillsHtml}
        </div>

        <div class="handoff-note">
          <div style="display:flex;align-items:center;gap:14px;">
            <span class="handoff-dot"></span>
            <span class="handoff-text">Skips failed fixes across every session</span>
          </div>
        </div>
      </div>
    </div>
  </div>
</body>
</html>`;
}

function formatSrtTime(ms) {
  const totalMs = Math.max(0, Math.round(ms));
  const hours = Math.floor(totalMs / 3600000);
  const mins = Math.floor((totalMs % 3600000) / 60000);
  const secs = Math.floor((totalMs % 60000) / 1000);
  const millis = totalMs % 1000;
  return (
    String(hours).padStart(2, '0') +
    ':' +
    String(mins).padStart(2, '0') +
    ':' +
    String(secs).padStart(2, '0') +
    ',' +
    String(millis).padStart(3, '0')
  );
}

function generateSrtFromTimings() {
  const timingsPath = path.join(VIDEO_DIR, 'introducing-vigill-timings.json');
  const raw = JSON.parse(fs.readFileSync(timingsPath, 'utf8'));
  const words = raw.words || [];

  // Exact punctuated sentence segments mapped to verified word indices [0..119]
  const PHRASES = [
    { start: 0, end: 7, text: 'You use three or four AI coding tools —' },
    { start: 8, end: 17, text: 'yet every time you switch, your assistant starts from zero.' },
    { start: 18, end: 23, text: 'Vigill gives them one shared memory.' },
    { start: 24, end: 38, text: 'Fix a checkout bug and rule out a bad approach in Claude Code this morning.' },
    { start: 39, end: 52, text: 'Open Cursor this afternoon, and it already knows what worked — and skips what failed.' },
    { start: 53, end: 64, text: 'Claude Code, Cursor, Codex, Antigravity, Windsurf, and OpenCode — all in sync automatically.' },
    { start: 65, end: 73, text: 'Your notes stay plain and editable on your laptop,' },
    { start: 74, end: 78, text: 'secrets are hidden before saving,' },
    { start: 79, end: 84, text: 'and multi-device sync is end-to-end encrypted.' },
    { start: 85, end: 90, text: 'Across 2,800 public benchmark questions:' },
    { start: 91, end: 95, text: '82.7% accuracy,' },
    { start: 96, end: 107, text: 'and 100% honesty when nothing matches — in just 31 MB.' },
    { start: 108, end: 119, text: 'Start free on two devices with unlimited memories at vigill.dev.' },
  ];

  const cues = PHRASES.map((phrase, idx) => {
    const first = words[phrase.start];
    const last = words[phrase.end];
    const nextPhrase = PHRASES[idx + 1];
    const nextFirst = nextPhrase ? words[nextPhrase.start] : null;
    const rawEnd = last.endMs + 140;
    const clampedEnd = nextFirst ? Math.min(rawEnd, nextFirst.startMs - 40) : rawEnd;
    return {
      startMs: first.startMs,
      endMs: clampedEnd,
      text: phrase.text,
    };
  });

  const srt = cues
    .map(
      (c, idx) =>
        `${idx + 1}\n${formatSrtTime(c.startMs)} --> ${formatSrtTime(c.endMs)}\n${c.text}\n`
    )
    .join('\n');
  const outPath = path.join(VIDEO_DIR, 'introducing-vigill-captions.srt');
  fs.writeFileSync(outPath, srt, 'utf8');
  console.log(`Saved SRT (${cues.length} cues, 120/${words.length} words): ${outPath}`);
}

generateSrtFromTimings();

const pages = {
  dark: buildCoverHtml('dark'),
  light: buildCoverHtml('light'),
};

const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://127.0.0.1');
  if (u.pathname === '/dark') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(pages.dark);
    return;
  }
  if (u.pathname === '/light') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(pages.light);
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
    '--window-size=1920,1080',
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
  width: 1920,
  height: 1080,
  deviceScaleFactor: 1,
  mobile: false,
});

for (const mode of ['dark', 'light']) {
  await send('Page.navigate', { url: `${origin}/${mode}` });
  await send('Runtime.evaluate', {
    awaitPromise: true,
    expression: `document.fonts.ready.then(() => new Promise((r) => setTimeout(r, 250)))`,
  });
  const shot = await send('Page.captureScreenshot', { format: 'png' });
  const buf = Buffer.from(shot.data, 'base64');
  const outFile = path.join(VIDEO_DIR, `youtube-cover-${mode}.png`);
  fs.writeFileSync(outFile, buf);
  console.log(`Saved ${outFile} (${(buf.length / 1024).toFixed(1)} KB)`);
}

ws.close();
chrome.kill('SIGKILL');
server.close();
