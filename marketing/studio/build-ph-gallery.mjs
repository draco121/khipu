#!/usr/bin/env node
/**
 * Vigill Product Hunt Kit — Official Thumbnails (240x240) & 6 Gallery Slides (1270x760).
 *
 * Uses exact Vigill Watchpoint mark, Inter + JetBrains Mono fonts, M3 Expressive
 * dark & light design tokens, and embeds the REAL captured CLI & web screenshots.
 * Also builds a 3x2 QA contact sheet via FFmpeg.
 */

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '../..');
const FONTS_DIR = path.join(REPO_ROOT, 'cloud/public/fonts');
const SHOTS_DIR = path.join(REPO_ROOT, 'marketing/product-hunt/assets/screenshots');
const ASSETS_OUT = path.join(REPO_ROOT, 'marketing/product-hunt/assets');
const GALLERY_OUT = path.join(REPO_ROOT, 'marketing/product-hunt/gallery');
const VENV_PYTHON = '/home/rajeevchourey/.local/share/vigill-studio-venv/bin/python';

const CHROME_CANDIDATES = [
  '/home/rajeevchourey/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome',
  '/home/rajeevchourey/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell',
];

const WATCHPOINT_SVG = (size, color) => `
<svg width="${size}" height="${size}" viewBox="0 0 28 28" fill="none" xmlns="http://www.w3.org/2000/svg">
  <path d="M4.2 11.8A11.4 11.4 0 0 1 23.8 11.8" stroke="${color}" stroke-width="2.0" stroke-linecap="round"/>
  <path d="M7.2 14.5L14 23.6L20.8 14.5" stroke="${color}" stroke-width="2.0" stroke-linecap="round" stroke-linejoin="round"/>
  <circle cx="14" cy="12.2" r="2.45" fill="${color}"/>
</svg>`;

const BASE_CSS = `
  @font-face {
    font-family: "Plus Jakarta Sans";
    src: url("/fonts/plus-jakarta-sans-latin-wght-normal.woff2") format("woff2");
    font-weight: 200 800;
    font-display: swap;
  }
  @font-face {
    font-family: "JetBrains Mono";
    src: url("/fonts/jetbrains-mono-latin.woff2") format("woff2");
    font-weight: 100 800;
    font-display: swap;
  }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body {
    overflow: hidden;
    font-family: "Plus Jakarta Sans", sans-serif;
    -webkit-font-smoothing: antialiased;
  }
  .mono { font-family: "JetBrains Mono", monospace; }
  .dot-grid-dark {
    background-image: radial-gradient(rgba(138, 180, 248, 0.16) 1px, transparent 1px);
    background-size: 26px 26px;
  }
  .dot-grid-light {
    background-image: radial-gradient(rgba(26, 115, 232, 0.13) 1px, transparent 1px);
    background-size: 26px 26px;
  }
  .frame-dark {
    border-radius: 14px;
    border: 1px solid rgba(255, 255, 255, 0.14);
    box-shadow: 0 32px 72px rgba(0, 0, 0, 0.62), 0 0 0 1px rgba(255, 255, 255, 0.04) inset;
    overflow: hidden;
    background: #0D1017;
  }
  .frame-light {
    border-radius: 14px;
    border: 1px solid rgba(15, 23, 42, 0.12);
    box-shadow: 0 28px 64px rgba(15, 23, 42, 0.14), 0 4px 16px rgba(15, 23, 42, 0.06);
    overflow: hidden;
    background: #FFFFFF;
  }
  .frame img { display: block; width: 100%; height: 100%; object-fit: cover; object-position: top left; }
  .eyebrow {
    font-size: 12px;
    font-weight: 600;
    letter-spacing: 0.08em;
    text-transform: uppercase;
  }
  .chip-dark {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: 12.5px;
    font-weight: 500;
    color: #D2E3FC;
    background: rgba(66, 133, 244, 0.14);
    border: 1px solid rgba(138, 180, 248, 0.28);
    padding: 6px 13px;
    border-radius: 999px;
    white-space: nowrap;
    flex-shrink: 0;
  }
  .chip-light {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: 12.5px;
    font-weight: 500;
    color: #174EA6;
    background: rgba(26, 115, 232, 0.08);
    border: 1px solid rgba(26, 115, 232, 0.22);
    padding: 6px 13px;
    border-radius: 999px;
    white-space: nowrap;
    flex-shrink: 0;
  }
  .chip-neutral-dark {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: 12px;
    font-weight: 500;
    color: #C9D1D9;
    background: rgba(255, 255, 255, 0.06);
    border: 1px solid rgba(255, 255, 255, 0.12);
    padding: 5px 11px;
    border-radius: 999px;
    white-space: nowrap;
    flex-shrink: 0;
  }
  .chip-neutral-light {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: 12px;
    font-weight: 500;
    color: #374151;
    background: rgba(15, 23, 42, 0.04);
    border: 1px solid rgba(15, 23, 42, 0.12);
    padding: 5px 11px;
    border-radius: 999px;
    white-space: nowrap;
    flex-shrink: 0;
  }
`;

function pageShell(w, h, innerHtml, bodyStyle) {
  return `<!doctype html><html><head><meta charset="utf-8" /><style>${BASE_CSS} html,body{width:${w}px;height:${h}px;${bodyStyle}}</style></head><body>${innerHtml}</body></html>`;
}

function buildThumbnails() {
  return {
    'thumb-dark': {
      w: 240,
      h: 240,
      out: path.join(ASSETS_OUT, 'thumbnail-240x240-dark.png'),
      html: pageShell(
        240,
        240,
        `<div style="position:relative;width:240px;height:240px;display:flex;align-items:center;justify-content:center;background:radial-gradient(circle at 50% 35%, #1E2942 0%, #0E1117 72%);">
          <div class="dot-grid-dark" style="position:absolute;inset:0;opacity:0.55;"></div>
          <div style="position:relative;width:152px;height:152px;border-radius:36px;background:rgba(19,23,32,0.85);border:1px solid rgba(138,180,248,0.28);display:flex;align-items:center;justify-content:center;box-shadow:0 18px 42px rgba(0,0,0,0.55);">
            ${WATCHPOINT_SVG(96, '#FFFFFF')}
          </div>
        </div>`,
        'background:#0E1117;'
      ),
    },
    'thumb-light': {
      w: 240,
      h: 240,
      out: path.join(ASSETS_OUT, 'thumbnail-240x240-light.png'),
      html: pageShell(
        240,
        240,
        `<div style="position:relative;width:240px;height:240px;display:flex;align-items:center;justify-content:center;background:radial-gradient(circle at 50% 30%, #FFFFFF 0%, #EEF2F9 100%);">
          <div class="dot-grid-light" style="position:absolute;inset:0;opacity:0.7;"></div>
          <div style="position:relative;width:152px;height:152px;border-radius:36px;background:#FFFFFF;border:1px solid rgba(26,115,232,0.18);display:flex;align-items:center;justify-content:center;box-shadow:0 18px 36px rgba(15,23,42,0.10);">
            ${WATCHPOINT_SVG(96, '#0E1117')}
          </div>
        </div>`,
        'background:#F7F7F8;'
      ),
    },
  };
}

function buildGallerySlides() {
  const slides = {};

  // Slide 1 — Hero (DARK)
  slides['01-hero-dark'] = {
    w: 1270,
    h: 760,
    out: path.join(GALLERY_OUT, '01-hero-dark.png'),
    html: pageShell(
      1270,
      760,
      `<div style="position:relative;width:1270px;height:760px;background:radial-gradient(900px 520px at 78% 18%, rgba(66,133,244,0.22), transparent 65%), radial-gradient(640px 420px at 18% 85%, rgba(66,133,244,0.12), transparent 70%), #0E1117;overflow:hidden;">
        <div class="dot-grid-dark" style="position:absolute;inset:0;opacity:0.7;"></div>

        <!-- Left column copy -->
        <div style="position:absolute;left:58px;top:64px;width:510px;z-index:4;">
          <div style="display:flex;align-items:center;gap:12px;margin-bottom:26px;">
            ${WATCHPOINT_SVG(30, '#FFFFFF')}
            <span style="font-size:21px;font-weight:600;color:#FFFFFF;letter-spacing:-0.02em;">Vigill</span>
            <span class="chip-neutral-dark mono" style="font-size:11px;padding:3px 9px;">v0.5.0</span>
          </div>
          <h1 style="font-size:48px;font-weight:600;line-height:1.06;letter-spacing:-0.035em;color:#FFFFFF;margin-bottom:18px;">
            One private memory for all 6 AI coding tools.
          </h1>
          <p style="font-size:17px;line-height:1.5;color:#A8B3C5;margin-bottom:26px;">
            Plain Markdown notes that stay on your laptop — shared automatically across your editors with zero-knowledge sync.
          </p>
          <div style="display:flex;flex-wrap:wrap;gap:8px;margin-bottom:34px;">
            <span class="chip-neutral-dark">Claude Code</span>
            <span class="chip-neutral-dark">Cursor</span>
            <span class="chip-neutral-dark">Codex</span>
            <span class="chip-neutral-dark">Antigravity</span>
            <span class="chip-neutral-dark">Windsurf</span>
            <span class="chip-neutral-dark">OpenCode</span>
          </div>
          <div style="display:inline-flex;align-items:center;gap:12px;padding:12px 18px;border-radius:12px;background:rgba(19,23,32,0.92);border:1px solid rgba(138,180,248,0.28);">
            <span class="mono" style="font-size:13.5px;color:#8AB4F8;">$</span>
            <span class="mono" style="font-size:13.5px;color:#F3F4F6;">curl -fsSL https://vigill.dev/install.sh | sh</span>
          </div>
          <div style="margin-top:20px;display:flex;align-items:center;gap:14px;font-size:13px;color:#8B98AB;font-weight:500;">
            <span>Starter $0 forever</span><span>·</span><span>31 MB local RAM</span><span>·</span><span>~40 ms search</span>
          </div>
        </div>

        <!-- Right column real web + CLI composite -->
        <div style="position:absolute;right:-36px;top:76px;width:690px;height:432px;perspective:1600px;z-index:2;">
          <div class="frame frame-dark" style="width:100%;height:100%;transform:rotateY(-12deg) rotateX(4deg);">
            <img src="/shots/web-landing-dark.png" alt="Vigill landing dark mode" />
          </div>
        </div>
        <div style="position:absolute;right:34px;bottom:48px;width:486px;height:304px;perspective:1400px;z-index:5;">
          <div class="frame frame-dark" style="width:100%;height:100%;border-color:rgba(138,180,248,0.34);transform:rotateY(-6deg) rotateX(3deg);box-shadow:0 30px 70px rgba(0,0,0,0.75);">
            <img src="/shots/cli-brief-recall-dark.png" alt="Real Vigill CLI brief and recall" />
          </div>
        </div>
      </div>`,
      'background:#0E1117;'
    ),
  };

  // Slide 2 — Real CLI Handoff (LIGHT)
  slides['02-cli-handoff-light'] = {
    w: 1270,
    h: 760,
    out: path.join(GALLERY_OUT, '02-cli-handoff-light.png'),
    html: pageShell(
      1270,
      760,
      `<div style="position:relative;width:1270px;height:760px;background:radial-gradient(840px 460px at 14% 12%, rgba(26,115,232,0.09), transparent 60%), #F7F7F8;overflow:hidden;">
        <div class="dot-grid-light" style="position:absolute;inset:0;opacity:0.65;"></div>

        <div style="position:absolute;left:58px;top:48px;right:58px;display:flex;justify-content:space-between;align-items:flex-end;z-index:4;">
          <div style="max-width:740px;">
            <div class="eyebrow" style="color:#1A73E8;margin-bottom:10px;">Real Terminal Workflow · Mid-Task Handoff</div>
            <h1 style="font-size:42px;font-weight:600;line-height:1.08;letter-spacing:-0.03em;color:#111827;">
              Switch tools mid-task. Keep every decision &amp; dead end.
            </h1>
          </div>
          <div style="display:flex;gap:8px;margin-bottom:6px;">
            <span class="chip-light mono">vigill brief</span>
            <span class="chip-light mono">vigill recall</span>
          </div>
        </div>

        <!-- Dark real CLI window left -->
        <div style="position:absolute;left:58px;top:196px;width:625px;height:391px;z-index:3;">
          <div class="frame frame-dark" style="width:100%;height:100%;box-shadow:0 26px 56px rgba(15,23,42,0.22);">
            <img src="/shots/cli-brief-recall-dark.png" alt="Real vigill brief and recall output" />
          </div>
          <div style="margin-top:14px;display:flex;align-items:center;gap:10px;">
            <span class="chip-neutral-light" style="font-size:11.5px;">Pinned decisions</span>
            <span class="chip-neutral-light" style="font-size:11.5px;">Failed approaches skipped</span>
            <span style="font-size:12.5px;color:#474b57;">Real terminal output from <span class="mono">vigill 0.5.0</span></span>
          </div>
        </div>

        <!-- Light real CLI window right -->
        <div style="position:absolute;right:58px;top:248px;width:500px;height:312px;z-index:5;">
          <div class="frame frame-light" style="width:100%;height:100%;border-color:rgba(37,99,235,0.24);">
            <img src="/shots/cli-impact-redact-light.png" alt="Real vigill secret protection and impact output" />
          </div>
          <div style="margin-top:14px;display:flex;justify-content:flex-end;align-items:center;gap:10px;">
            <span style="font-size:12.5px;color:#474b57;">API keys &amp; secrets hidden on your laptop before saving</span>
          </div>
        </div>

        <!-- Bottom subtle value strip -->
        <div style="position:absolute;left:58px;right:58px;bottom:34px;display:flex;gap:18px;">
          <div style="flex:1;background:#FFFFFF;border:1px solid rgba(15,23,42,0.09);border-radius:12px;padding:14px 18px;display:flex;justify-content:space-between;align-items:center;">
            <span style="font-size:13.5px;font-weight:600;color:#111827;">Zero containers or background DB</span>
            <span class="mono" style="font-size:13px;color:#1A73E8;">31 MB RAM</span>
          </div>
          <div style="flex:1;background:#FFFFFF;border:1px solid rgba(15,23,42,0.09);border-radius:12px;padding:14px 18px;display:flex;justify-content:space-between;align-items:center;">
            <span style="font-size:13.5px;font-weight:600;color:#111827;">Median local hybrid recall</span>
            <span class="mono" style="font-size:13px;color:#1A73E8;">39 ms</span>
          </div>
          <div style="flex:1;background:#FFFFFF;border:1px solid rgba(15,23,42,0.09);border-radius:12px;padding:14px 18px;display:flex;justify-content:space-between;align-items:center;">
            <span style="font-size:13.5px;font-weight:600;color:#111827;">AI API calls when saving notes</span>
            <span class="mono" style="font-size:13px;color:#1A73E8;">0 calls</span>
          </div>
        </div>
      </div>`,
      'background:#F7F7F8;'
    ),
  };

  // Slide 3 — Web Console & Multi-Device Sync (DARK)
  slides['03-web-console-dark'] = {
    w: 1270,
    h: 760,
    out: path.join(GALLERY_OUT, '03-web-console-dark.png'),
    html: pageShell(
      1270,
      760,
      `<div style="position:relative;width:1270px;height:760px;background:radial-gradient(900px 520px at 50% 8%, rgba(66,133,244,0.20), transparent 64%), #0E1117;overflow:hidden;">
        <div class="dot-grid-dark" style="position:absolute;inset:0;opacity:0.6;"></div>

        <div style="position:absolute;left:58px;top:44px;right:58px;display:flex;justify-content:space-between;align-items:flex-end;z-index:4;">
          <div>
            <div class="eyebrow" style="color:#8AB4F8;margin-bottom:9px;">Web Console · Multi-Device Sync</div>
            <h1 style="font-size:40px;font-weight:600;line-height:1.08;letter-spacing:-0.03em;color:#FFFFFF;">
              Sync every laptop with zero-knowledge encryption.
            </h1>
          </div>
          <div style="display:flex;gap:8px;margin-bottom:6px;">
            <span class="chip-dark">Post-Quantum Ready E2EE</span>
            <span class="chip-neutral-dark">1-Click Revoke</span>
          </div>
        </div>

        <div style="position:absolute;left:92px;top:164px;width:1086px;height:600px;perspective:1800px;z-index:2;">
          <div class="frame frame-dark" style="width:100%;height:679px;border-color:rgba(138,180,248,0.28);transform:rotateX(5deg);">
            <img src="/shots/web-workspace-dark.png" alt="Vigill web workspace dark mode" />
          </div>
        </div>

        <!-- Subtle floating corner card -->
        <div style="position:absolute;right:52px;bottom:34px;z-index:6;display:flex;gap:12px;">
          <div style="background:rgba(14,17,23,0.92);backdrop-filter:blur(12px);border:1px solid rgba(255,255,255,0.16);border-radius:12px;padding:12px 18px;">
            <div style="font-size:11px;color:#8B98AB;text-transform:uppercase;letter-spacing:0.06em;">Encrypted on Laptop</div>
            <div style="font-size:15px;font-weight:600;color:#FFFFFF;margin-top:2px;">We cannot read your notes</div>
          </div>
          <div style="background:rgba(14,17,23,0.92);backdrop-filter:blur(12px);border:1px solid rgba(138,180,248,0.34);border-radius:12px;padding:12px 18px;">
            <div style="font-size:11px;color:#8AB4F8;text-transform:uppercase;letter-spacing:0.06em;">Clean Offboarding</div>
            <div style="font-size:15px;font-weight:600;color:#FFFFFF;margin-top:2px;">Zero ghost devices</div>
          </div>
        </div>
      </div>`,
      'background:#0E1117;'
    ),
  };

  // Slide 4 — Public Benchmarks (LIGHT)
  slides['04-benchmarks-light'] = {
    w: 1270,
    h: 760,
    out: path.join(GALLERY_OUT, '04-benchmarks-light.png'),
    html: pageShell(
      1270,
      760,
      `<div style="position:relative;width:1270px;height:760px;background:radial-gradient(840px 440px at 84% 12%, rgba(26,115,232,0.10), transparent 64%), #FFFFFF;overflow:hidden;">
        <div class="dot-grid-light" style="position:absolute;inset:0;opacity:0.55;"></div>

        <div style="position:absolute;left:58px;top:42px;right:58px;z-index:4;">
          <div style="display:flex;justify-content:space-between;align-items:flex-end;margin-bottom:22px;">
            <div>
              <div class="eyebrow" style="color:#1A73E8;margin-bottom:8px;">Public Benchmarks · 2,827 Unseen Questions</div>
              <h1 style="font-size:40px;font-weight:600;line-height:1.08;letter-spacing:-0.03em;color:#111827;">
                High accuracy. Zero hallucinated memories.
              </h1>
            </div>
            <span class="chip-neutral-light mono">vigill.dev/benchmarks</span>
          </div>

          <div style="display:grid;grid-template-columns:repeat(4, 1fr);gap:14px;">
            <div style="background:#F7F9FC;border:1px solid rgba(26,115,232,0.22);border-radius:12px;padding:14px 18px;">
              <div style="font-size:11.5px;font-weight:600;color:#4B5563;text-transform:uppercase;letter-spacing:0.05em;">LongMemEval-S</div>
              <div style="font-size:32px;font-weight:600;color:#1A73E8;letter-spacing:-0.03em;margin-top:2px;">82.7%</div>
              <div style="font-size:12px;color:#6B7280;">139 / 168 answered right</div>
            </div>
            <div style="background:#F7F9FC;border:1px solid rgba(15,23,42,0.09);border-radius:12px;padding:14px 18px;">
              <div style="font-size:11.5px;font-weight:600;color:#4B5563;text-transform:uppercase;letter-spacing:0.05em;">Safe Abstention</div>
              <div style="font-size:32px;font-weight:600;color:#111827;letter-spacing:-0.03em;margin-top:2px;">100%</div>
              <div style="font-size:12px;color:#6B7280;">30 / 30 unanswerable caught</div>
            </div>
            <div style="background:#F7F9FC;border:1px solid rgba(15,23,42,0.09);border-radius:12px;padding:14px 18px;">
              <div style="font-size:11.5px;font-weight:600;color:#4B5563;text-transform:uppercase;letter-spacing:0.05em;">LoCoMo + Dreaming</div>
              <div style="font-size:32px;font-weight:600;color:#111827;letter-spacing:-0.03em;margin-top:2px;">76.7%</div>
              <div style="font-size:12px;color:#6B7280;">+15.0 pts · 97.8% trick-safe</div>
            </div>
            <div style="background:#F7F9FC;border:1px solid rgba(15,23,42,0.09);border-radius:12px;padding:14px 18px;">
              <div style="font-size:11.5px;font-weight:600;color:#4B5563;text-transform:uppercase;letter-spacing:0.05em;">Local Footprint</div>
              <div style="font-size:32px;font-weight:600;color:#111827;letter-spacing:-0.03em;margin-top:2px;">31 MB</div>
              <div style="font-size:12px;color:#6B7280;">39 ms median local search</div>
            </div>
          </div>
        </div>

        <div style="position:absolute;left:58px;right:58px;top:256px;height:520px;z-index:2;">
          <div class="frame frame-light" style="width:100%;height:710px;border-color:rgba(15,23,42,0.14);">
            <img src="/shots/web-benchmarks-light.png" alt="Vigill live benchmarks page light mode" />
          </div>
        </div>
      </div>`,
      'background:#FFFFFF;'
    ),
  };

  // Slide 5 — Dreaming & Plain Markdown (LIGHT)
  slides['05-dream-markdown-light'] = {
    w: 1270,
    h: 760,
    out: path.join(GALLERY_OUT, '05-dream-markdown-light.png'),
    html: pageShell(
      1270,
      760,
      `<div style="position:relative;width:1270px;height:760px;background:radial-gradient(760px 440px at 18% 85%, rgba(26,115,232,0.08), transparent 62%), #F7F7F8;overflow:hidden;">
        <div class="dot-grid-light" style="position:absolute;inset:0;opacity:0.6;"></div>

        <div style="position:absolute;left:58px;top:46px;right:58px;display:flex;justify-content:space-between;align-items:flex-end;z-index:4;">
          <div>
            <div class="eyebrow" style="color:#1A73E8;margin-bottom:8px;">Obsidian Friendly · Automatic Dreaming</div>
            <h1 style="font-size:40px;font-weight:600;line-height:1.08;letter-spacing:-0.03em;color:#111827;">
              Plain Markdown you own. Insights connected overnight.
            </h1>
          </div>
          <span class="chip-light">7 Open-Weight Models</span>
        </div>

        <!-- Left side: Real Dream console Light -->
        <div style="position:absolute;left:58px;top:184px;width:780px;height:488px;z-index:2;">
          <div class="frame frame-light" style="width:100%;height:100%;">
            <img src="/shots/web-dream-light.png" alt="Vigill Dream console light mode" />
          </div>
        </div>

        <!-- Right side: Customer-first ownership & Dreaming summary card -->
        <div style="position:absolute;right:58px;top:184px;width:348px;background:#FFFFFF;border:1px solid #e2e2dd;border-radius:16px;padding:24px;box-shadow:0 24px 52px rgba(20,21,26,0.10);z-index:5;">
          <div style="font-size:12px;font-weight:600;letter-spacing:0.06em;text-transform:uppercase;color:#2563eb;margin-bottom:14px;">Your Notes, Your Tools</div>
          <div style="display:flex;flex-direction:column;gap:12px;font-size:13px;line-height:1.45;color:#14151a;">
            <div><strong>Readable plain notes</strong><div style="color:#474b57;font-size:12px;margin-top:2px;">Open, search, and edit directly in Obsidian or VS Code anytime.</div></div>
            <div><strong>Pin rules you rely on</strong><div style="color:#474b57;font-size:12px;margin-top:2px;">Keep core project standards active permanently across every session.</div></div>
            <div><strong>Connected overnight</strong><div style="color:#474b57;font-size:12px;margin-top:2px;">Automatic Dreaming links related fixes and retires stale context.</div></div>
          </div>
          <div style="height:1px;background:#e2e2dd;margin:16px 0;"></div>
          <div style="font-size:12px;font-weight:600;color:#14151a;margin-bottom:8px;">7 Models Included on Pro &amp; Plus</div>
          <div style="display:flex;flex-wrap:wrap;gap:6px;">
            <span class="chip-neutral-light" style="font-size:11px;padding:4px 8px;">Llama 3.3 70B</span>
            <span class="chip-neutral-light" style="font-size:11px;padding:4px 8px;">Gemma 4 26B</span>
            <span class="chip-neutral-light" style="font-size:11px;padding:4px 8px;">GPT-OSS 120B</span>
            <span class="chip-neutral-light" style="font-size:11px;padding:4px 8px;">Qwen 2.5 Coder 32B</span>
            <span class="chip-neutral-light" style="font-size:11px;padding:4px 8px;">GLM-4.7 Flash</span>
            <span class="chip-neutral-light" style="font-size:11px;padding:4px 8px;">Llama 4 Scout 17B</span>
            <span class="chip-neutral-light" style="font-size:11px;padding:4px 8px;">GPT-OSS 20B</span>
          </div>
        </div>

        <div style="position:absolute;left:58px;right:58px;bottom:32px;display:flex;justify-content:space-between;align-items:center;font-size:13px;color:#474b57;">
          <span>Open directly in <strong>Obsidian</strong> or <strong>VS Code</strong> — edit any note, pin critical decisions.</span>
          <span style="font-weight:600;color:#2563eb;">Zero vendor lock-in · Works 100% offline</span>
        </div>
      </div>`,
      'background:#F7F7F8;'
    ),
  };

  // Slide 6 — Security & Fair Pricing (DARK)
  slides['06-security-pricing-dark'] = {
    w: 1270,
    h: 760,
    out: path.join(GALLERY_OUT, '06-security-pricing-dark.png'),
    html: pageShell(
      1270,
      760,
      `<div style="position:relative;width:1270px;height:760px;background:radial-gradient(840px 460px at 78% 14%, rgba(66,133,244,0.18), transparent 64%), #0E1117;overflow:hidden;">
        <div class="dot-grid-dark" style="position:absolute;inset:0;opacity:0.6;"></div>

        <div style="position:absolute;left:58px;top:44px;right:58px;display:flex;justify-content:space-between;align-items:flex-end;z-index:4;">
          <div>
            <div class="eyebrow" style="color:#8AB4F8;margin-bottom:8px;">Private by Default · Unlimited Memories on Every Plan</div>
            <h1 style="font-size:40px;font-weight:600;line-height:1.08;letter-spacing:-0.03em;color:#FFFFFF;">
              Secrets redacted locally. Simple, fair pricing.
            </h1>
          </div>
          <span class="chip-dark">Starter $0 Forever</span>
        </div>

        <!-- Real Pricing Page screenshot (top right/center) -->
        <div style="position:absolute;left:58px;top:178px;width:725px;height:454px;z-index:2;">
          <div class="frame frame-dark" style="width:100%;height:100%;border-color:rgba(138,180,248,0.26);">
            <img src="/shots/web-pricing-dark.png" alt="Vigill pricing page dark mode" />
          </div>
        </div>

        <!-- Right column: 3 crisp plan summary cards -->
        <div style="position:absolute;right:58px;top:178px;width:402px;display:flex;flex-direction:column;gap:14px;z-index:5;">
          <div style="background:rgba(19,23,32,0.92);border:1px solid rgba(255,255,255,0.12);border-radius:14px;padding:18px 22px;display:flex;justify-content:space-between;align-items:center;">
            <div>
              <div style="font-size:17px;font-weight:600;color:#FFFFFF;">Starter</div>
              <div style="font-size:12.5px;color:#9AA4B2;margin-top:2px;">Up to 2 active devices · Unlimited memories</div>
            </div>
            <div style="font-size:26px;font-weight:600;color:#FFFFFF;">$0</div>
          </div>
          <div style="background:rgba(25,36,56,0.94);border:1px solid rgba(138,180,248,0.42);border-radius:14px;padding:18px 22px;display:flex;justify-content:space-between;align-items:center;">
            <div>
              <div style="font-size:17px;font-weight:600;color:#FFFFFF;">Pro <span style="font-size:11px;font-weight:600;color:#8AB4F8;margin-left:6px;">400 Dream runs/mo</span></div>
              <div style="font-size:12.5px;color:#C2D4EE;margin-top:2px;">Up to 25 active devices · All 7 models</div>
            </div>
            <div style="text-align:right;"><span style="font-size:26px;font-weight:600;color:#FFFFFF;">$15</span><span style="font-size:12px;color:#9AA4B2;">/mo</span><div style="font-size:10.5px;color:#8AB4F8;margin-top:1px;">$12/mo yearly</div></div>
          </div>
          <div style="background:rgba(19,23,32,0.92);border:1px solid rgba(255,255,255,0.12);border-radius:14px;padding:18px 22px;display:flex;justify-content:space-between;align-items:center;">
            <div>
              <div style="font-size:17px;font-weight:600;color:#FFFFFF;">Plus <span style="font-size:11px;font-weight:600;color:#8AB4F8;margin-left:6px;">2,000 Dream runs/mo</span></div>
              <div style="font-size:12.5px;color:#9AA4B2;margin-top:2px;">Unlimited devices · All 7 models</div>
            </div>
            <div style="text-align:right;"><span style="font-size:26px;font-weight:600;color:#FFFFFF;">$25</span><span style="font-size:12px;color:#9AA4B2;">/mo</span><div style="font-size:10.5px;color:#8AB4F8;margin-top:1px;">$20/mo yearly</div></div>
          </div>
          <div style="margin-top:6px;background:rgba(17,19,26,0.92);border:1px solid rgba(255,255,255,0.10);border-radius:14px;padding:16px 20px;">
            <div style="font-size:12px;font-weight:600;color:#60a5fa;margin-bottom:6px;text-transform:uppercase;letter-spacing:0.06em;">Private Before It Saves</div>
            <div style="font-size:13px;font-weight:500;color:#f1f3f9;line-height:1.45;">
              API keys, tokens &amp; credentials are hidden automatically on your laptop.
            </div>
            <div style="font-size:12px;color:#adb5c8;margin-top:5px;">End-to-end encrypted sync — even we cannot read your notes.</div>
          </div>
        </div>

        <div style="position:absolute;left:58px;right:58px;bottom:34px;display:flex;justify-content:space-between;align-items:center;border-top:1px solid rgba(255,255,255,0.09);padding-top:18px;">
          <div style="display:flex;align-items:center;gap:10px;">
            ${WATCHPOINT_SVG(24, '#FFFFFF')}
            <span style="font-size:16px;font-weight:600;color:#FFFFFF;">vigill.dev</span>
          </div>
          <span class="mono" style="font-size:13px;color:#8AB4F8;">curl -fsSL https://vigill.dev/install.sh | sh &amp;&amp; vigill setup</span>
        </div>
      </div>`,
      'background:#0E1117;'
    ),
  };

  return slides;
}

function resolveFfmpeg() {
  if (fs.existsSync(VENV_PYTHON)) {
    const res = spawnSync(VENV_PYTHON, ['-c', 'import imageio_ffmpeg; print(imageio_ffmpeg.get_ffmpeg_exe())'], { encoding: 'utf8' });
    const candidate = res.status === 0 ? res.stdout.trim() : '';
    if (candidate && fs.existsSync(candidate)) return candidate;
  }
  return 'ffmpeg';
}

function startServer(pages) {
  const server = http.createServer((req, res) => {
    const p = decodeURIComponent((req.url || '/').split('?')[0]);
    if (p.startsWith('/fonts/')) {
      const fp = path.join(FONTS_DIR, path.basename(p));
      if (fs.existsSync(fp)) {
        res.writeHead(200, { 'Content-Type': 'font/woff2' });
        fs.createReadStream(fp).pipe(res);
        return;
      }
    }
    if (p.startsWith('/shots/')) {
      const fp = path.join(SHOTS_DIR, path.basename(p));
      if (fs.existsSync(fp)) {
        res.writeHead(200, { 'Content-Type': 'image/png' });
        fs.createReadStream(fp).pipe(res);
        return;
      }
    }
    if (p.startsWith('/page/')) {
      const key = p.slice('/page/'.length);
      if (pages[key]) {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(pages[key].html);
        return;
      }
    }
    res.writeHead(404);
    res.end('Not found');
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve({ server, origin: `http://127.0.0.1:${server.address().port}` }));
  });
}

function launchChrome() {
  const bin = CHROME_CANDIDATES.find((c) => fs.existsSync(c));
  const proc = spawn(
    bin,
    [
      '--headless=new', '--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage',
      '--hide-scrollbars', '--mute-audio', '--window-size=1270,760', '--force-device-scale-factor=1',
      '--remote-debugging-port=0', 'about:blank',
    ],
    { stdio: ['ignore', 'ignore', 'pipe'] }
  );
  return new Promise((resolve, reject) => {
    let buf = '';
    const timer = setTimeout(() => reject(new Error(`Chrome timeout:\n${buf}`)), 15000);
    proc.stderr.on('data', (c) => {
      buf += c.toString();
      const m = buf.match(/DevTools listening on (ws:\/\/[^\s]+)/);
      if (m) {
        clearTimeout(timer);
        resolve({ proc, port: new URL(m[1]).port });
      }
    });
  });
}

async function openCdp(port) {
  const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  const page = list.find((t) => t.type === 'page');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((res, rej) => {
    ws.addEventListener('open', res, { once: true });
    ws.addEventListener('error', rej, { once: true });
  });
  let id = 1;
  const pending = new Map();
  ws.addEventListener('message', (ev) => {
    const msg = JSON.parse(ev.data.toString());
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) reject(new Error(msg.error.message));
      else resolve(msg.result);
    }
  });
  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const cid = id++;
      pending.set(cid, { resolve, reject });
      ws.send(JSON.stringify({ id: cid, method, params }));
    });
  return { ws, send };
}

async function main() {
  fs.mkdirSync(ASSETS_OUT, { recursive: true });
  fs.mkdirSync(GALLERY_OUT, { recursive: true });

  const thumbs = buildThumbnails();
  const slides = buildGallerySlides();
  const pages = { ...thumbs, ...slides };
  const { server, origin } = await startServer(pages);
  const { proc: chrome, port } = await launchChrome();

  try {
    const cdp = await openCdp(port);
    await cdp.send('Page.enable');
    for (const [key, spec] of Object.entries(pages)) {
      await cdp.send('Emulation.setDeviceMetricsOverride', {
        width: spec.w,
        height: spec.h,
        deviceScaleFactor: 1,
        mobile: false,
      });
      await cdp.send('Page.navigate', { url: `${origin}/page/${key}` });
      await new Promise((r) => setTimeout(r, 250));
      await cdp.send('Runtime.evaluate', {
        expression: 'Promise.all([document.fonts.ready, ...Array.from(document.images).map(img => img.complete ? Promise.resolve() : new Promise(r => { img.onload = r; img.onerror = r; }))])',
        awaitPromise: true,
        returnByValue: true,
      });
      await new Promise((r) => setTimeout(r, 250));
      const shot = await cdp.send('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync(spec.out, Buffer.from(shot.data, 'base64'));
      console.log(`Rendered ${path.basename(spec.out)} (${spec.w}x${spec.h}, ${(fs.statSync(spec.out).size / 1024).toFixed(1)} KB)`);
    }
    cdp.ws.close();
  } finally {
    chrome.kill('SIGKILL');
    server.close();
  }

  // Build 3x2 gallery QA contact sheet
  const ff = resolveFfmpeg();
  const slideFiles = Object.values(slides).map((s) => s.out);
  const qaOut = path.join(GALLERY_OUT, 'gallery-qa-sheet.png');
  const inputs = slideFiles.flatMap((f) => ['-i', f]);
  const fc = slideFiles.map((_, i) => `[${i}:v]scale=635:380[s${i}]`).join(';') +
    ';[s0][s1][s2][s3][s4][s5]xstack=inputs=6:layout=0_0|635_0|1270_0|0_380|635_380|1270_380[grid]';
  const r = spawnSync(ff, ['-y', '-hide_banner', '-loglevel', 'error', ...inputs, '-filter_complex', fc, '-map', '[grid]', '-frames:v', '1', qaOut], { encoding: 'utf8' });
  if (r.status !== 0) {
    console.warn('Gallery QA sheet warning:', r.stderr);
  } else {
    console.log(`Saved ${path.basename(qaOut)}`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
