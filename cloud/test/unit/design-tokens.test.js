import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const cssPath = path.resolve(__dirname, '../../src/index.css');
const css = fs.readFileSync(cssPath, 'utf8');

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

describe('Locked Google Gemini-inspired design tokens', () => {
  const lightBlock = extractBlock(':root {');
  const darkBlock = extractBlock('.dark {');

  it('locks Mineral Paper light mode palette', () => {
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
      '--destructive': '#c81e1e',
      '--border': '#e2e2dd',
    };
    for (const [token, value] of Object.entries(expected)) {
      expect(lightBlock).toContain(`${token}: ${value};`);
    }
  });

  it('locks Obsidian Ink dark mode palette', () => {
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
      '--destructive': '#ff8a8a',
      '--border': '#232736',
    };
    for (const [token, value] of Object.entries(expected)) {
      expect(darkBlock).toContain(`${token}: ${value};`);
    }
  });

  it('locks 4-color Gemini spark gradient, M3 easing, and self-hosted fonts', () => {
    for (const hex of ['#4285f4', '#34a853', '#fbbc04', '#ea4335']) {
      expect(lightBlock.toLowerCase()).toContain(hex);
      expect(darkBlock.toLowerCase()).toContain(hex);
    }
    expect(lightBlock).toContain('--ease-m3: cubic-bezier(0.2, 0, 0, 1);');
    expect(css).toContain('"Plus Jakarta Sans"');
    expect(css).toContain('"JetBrains Mono"');
  });

  it('locks adaptive root font-size scaling for 27-inch and wide displays', () => {
    expect(css).toContain('@media (min-width: 1680px)');
    expect(css).toContain('clamp(16px, 0.94vw, 18.5px)');
    expect(css).toContain('@media (min-width: 1920px)');
    expect(css).toContain('clamp(18px, 0.92vw, 22px)');
  });
});
