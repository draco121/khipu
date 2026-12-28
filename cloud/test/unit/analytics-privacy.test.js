import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const NOTE = 'Prod DB password rotation: use vault path acme';

describe('click analytics privacy', () => {
  let bodies;
  let path;
  let cleanup;

  beforeEach(async () => {
    vi.resetModules();
    vi.useFakeTimers();
    window.localStorage.clear();
    bodies = [];
    navigator.sendBeacon = undefined;
    vi.stubGlobal('fetch', vi.fn(async (_url, init) => {
      bodies.push(String(init?.body || ''));
      return new Response('{}');
    }));
    document.body.innerHTML = `<article><pre id="n">${NOTE}</pre></article>`;
    const { initUxMonitoring } = await import('../../src/lib/analytics.js');
    cleanup = initUxMonitoring(() => path);
  });
  afterEach(() => {
    cleanup?.();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  const tripleClick = () => {
    const el = document.getElementById('n');
    for (let i = 0; i < 3; i += 1) el.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: 5, clientY: 5 }));
    vi.advanceTimersByTime(1000);
  };

  it('sends nothing for clicks inside the app', () => {
    path = '/app/memories';
    tripleClick();
    expect(bodies.filter((b) => /rage_click|dead_click/.test(b))).toEqual([]);
  });

  it('reports the element type but never its text on public pages', () => {
    path = '/pricing';
    tripleClick();
    const clicks = bodies.filter((b) => /rage_click|dead_click/.test(b));
    expect(clicks.length).toBeGreaterThan(0);
    expect(clicks.join('')).toContain('"tag":"pre"');
    expect(clicks.join('')).not.toContain('password');
  });
});
