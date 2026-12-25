import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const srcRoot = path.resolve(__dirname, '../../src');
const cssPath = path.resolve(srcRoot, 'index.css');
const mainPath = path.resolve(srcRoot, 'main.jsx');
const css = fs.readFileSync(cssPath, 'utf8');
const mainJsx = fs.readFileSync(mainPath, 'utf8');

function extractBlock(selector) {
  const idx = css.indexOf(selector);
  expect(idx, `Missing CSS block ${selector}`).toBeGreaterThan(-1);
  const start = css.indexOf('{', idx);
  let depth = 0;
  for (let i = start; i < css.length; i += 1) {
    if (css[i] === '{') depth += 1;
    else if (css[i] === '}') {
      depth -= 1;
      if (depth === 0) return css.slice(start + 1, i);
    }
  }
  return '';
}

function collectSourceFiles(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...collectSourceFiles(full));
    else if (/\.(jsx|js)$/.test(entry.name)) out.push(full);
  }
  return out.sort();
}

describe('Locked Google Gemini-inspired Material 3 Expressive design tokens', () => {
  const lightBlock = extractBlock(':root {');
  const darkBlock = extractBlock('.dark {');
  const themeBlock = extractBlock('@theme inline {');

  it('locks Mineral Paper light mode palette and overlay/elevation tokens', () => {
    const expected = {
      '--background': '#fafaf9',
      '--foreground': '#14151a',
      '--surface-low': '#f3f3f1',
      '--surface': '#eaeae6',
      '--surface-high': '#e0e0da',
      '--primary': '#2563eb',
      '--primary-foreground': '#ffffff',
      '--primary-container': '#dbeafe',
      '--on-primary-container': '#172554',
      '--muted-foreground': '#474b57',
      '--ok': '#059669',
      '--ok-soft': '#ecfdf5',
      '--warn': '#b45309',
      '--warn-soft': '#fffbeb',
      '--destructive': '#c81e1e',
      '--destructive-soft': '#fef2f2',
      '--scrim': 'rgba(9, 10, 15, 0.44)',
      '--border': '#e2e2dd',
    };
    for (const [token, value] of Object.entries(expected)) {
      expect(lightBlock).toContain(`${token}: ${value};`);
    }
    expect(lightBlock).toContain('--elev-popover:');
    expect(lightBlock).toContain('--elev-modal:');
  });

  it('locks Obsidian Ink dark mode palette and overlay/elevation tokens', () => {
    const expected = {
      '--background': '#090a0f',
      '--foreground': '#f1f3f9',
      '--surface-low': '#11131a',
      '--surface': '#181b25',
      '--surface-high': '#222634',
      '--primary': '#60a5fa',
      '--primary-foreground': '#071633',
      '--primary-container': '#172c54',
      '--on-primary-container': '#dbeafe',
      '--muted-foreground': '#adb5c8',
      '--ok': '#34d399',
      '--warn': '#fbbf24',
      '--destructive': '#ff8a8a',
      '--destructive-soft': 'rgba(255, 138, 138, 0.14)',
      '--scrim': 'rgba(0, 0, 0, 0.64)',
      '--border': '#232736',
    };
    for (const [token, value] of Object.entries(expected)) {
      expect(darkBlock).toContain(`${token}: ${value};`);
    }
    expect(darkBlock).toContain('--elev-popover:');
    expect(darkBlock).toContain('--elev-modal:');
  });

  it('locks unified M3 shape scale across :root and @theme inline', () => {
    const shapeScale = {
      '--radius-xs': '0.5rem',
      '--radius-control': '0.75rem',
      '--radius-inner': '1rem',
      '--radius-card': '1.5rem',
      '--radius-sheet': '1.75rem',
      '--radius-pill': '9999px',
    };
    for (const [token, value] of Object.entries(shapeScale)) {
      expect(lightBlock, `missing ${token} in :root`).toContain(`${token}: ${value};`);
      expect(themeBlock, `missing ${token} in @theme inline`).toContain(`${token}: ${value};`);
    }
  });

  it('exposes canonical semantic, motion, and elevation tokens in @theme inline with zero legacy aliases', () => {
    expect(themeBlock).toContain('--color-scrim: var(--scrim);');
    expect(themeBlock).toContain('--color-destructive-soft: var(--destructive-soft);');
    expect(themeBlock).toContain('--shadow-popover: var(--elev-popover);');
    expect(themeBlock).toContain('--shadow-modal: var(--elev-modal);');
    expect(themeBlock).toContain('--ease-m3: cubic-bezier(0.2, 0, 0, 1);');

    const retiredAliases = [
      '--color-paper',
      '--color-rule',
      '--color-ink',
      '--color-bay',
      '--color-ok-text',
      '--color-ok-bay',
      '--color-cool',
      '--color-bad',
      '--color-highlight',
      '--color-accent-ink',
      '--color-accent-soft',
      '--font-display',
      '--font-body',
      '--radius-chip',
    ];
    for (const alias of retiredAliases) {
      expect(themeBlock, `retired alias ${alias} must not exist in @theme inline`).not.toContain(`${alias}:`);
    }
  });

  it('locks 4-color Gemini spark gradient, M3 easing, self-hosted fonts, and global reduced motion', () => {
    for (const hex of ['#4285f4', '#34a853', '#fbbc04', '#ea4335']) {
      expect(lightBlock.toLowerCase()).toContain(hex);
      expect(darkBlock.toLowerCase()).toContain(hex);
    }
    expect(lightBlock).toContain('--ease-m3: cubic-bezier(0.2, 0, 0, 1);');
    expect(css).toContain('"Plus Jakarta Sans"');
    expect(css).toContain('"JetBrains Mono"');
    expect(mainJsx).toContain('MotionConfig');
    expect(mainJsx).toContain('reducedMotion="user"');
  });

  it('locks adaptive root font-size scaling for 27-inch and wide displays', () => {
    expect(css).toContain('@media (min-width: 1680px)');
    expect(css).toContain('clamp(16px, 0.94vw, 18.5px)');
    expect(css).toContain('@media (min-width: 1920px)');
    expect(css).toContain('clamp(18px, 0.92vw, 22px)');
  });

  it('enforces zero legacy token classes, raw palette classes, rogue fonts, or arbitrary rounded-[...] across components', () => {
    const files = collectSourceFiles(srcRoot);
    const legacyClassRe =
      /\b(?:text-ink|text-ink-2|bg-ink|bg-paper(?:-[23])?|border-rule(?:-[2])?|divide-rule|bg-bay(?:-[2])?|text-bay-(?:ink|ink-2|muted)|border-bay-rule|divide-bay-rule|text-ok-text|text-ok-bay|text-cool|bg-cool|text-cool-bay|text-bad|text-bad-text|border-bad|bg-bad-soft|bg-accent-soft|font-display)\b|variant=["']bay["']/;
    const rawColorClassRe =
      /\b(?:bg|text|border|ring)-\[#[0-9a-fA-F]{3,8}\]|\b(?:bg-white|bg-black|text-black|bg-emerald-\d+|bg-green-\d+|bg-blue-\d+|bg-red-\d+|bg-amber-\d+|bg-slate-\d+|bg-zinc-\d+|bg-gray-\d+)\b/;
    const arbitraryRadiusRe = /\brounded(?:-[trblxyse]+)?-\[\d+px\]/;
    const rogueFontRe = /\b(?:Archivo|Inter)\b/;

    const violations = [];
    for (const file of files) {
      const rel = path.relative(srcRoot, file).replace(/\\/g, '/');
      if (rel.startsWith('lib/')) continue;
      const content = fs.readFileSync(file, 'utf8');

      const legacyMatch = content.match(legacyClassRe);
      if (legacyMatch) violations.push(`${rel}: legacy token "${legacyMatch[0]}"`);

      const rawColorMatch = content.match(rawColorClassRe);
      if (rawColorMatch) violations.push(`${rel}: raw color class "${rawColorMatch[0]}"`);

      const radiusMatch = content.match(arbitraryRadiusRe);
      if (radiusMatch) violations.push(`${rel}: arbitrary radius "${radiusMatch[0]}"`);

      const fontMatch = content.match(rogueFontRe);
      if (fontMatch && rel === 'components/SpatialMemoryGraph.jsx') {
        violations.push(`${rel}: rogue font "${fontMatch[0]}"`);
      }

      if (rel === 'components/SpatialMemoryGraph.jsx' && /#[0-9a-fA-F]{3,8}\b/.test(content)) {
        violations.push(`${rel}: raw hex color literal found in SpatialMemoryGraph.jsx`);
      }
    }

    expect(violations, violations.join('\n')).toEqual([]);
  });
});
