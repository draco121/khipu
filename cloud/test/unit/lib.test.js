import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { cn } from '../../src/lib/cn.js';
import { friendlyError } from '../../src/lib/errors.js';
import { LEGAL } from '../../src/lib/legal.js';
import { PLANS, priceUnit } from '../../src/lib/plans.js';
import { getInitialTheme, applyTheme, useTheme } from '../../src/lib/theme.js';
import { timeAgo, fullTimestamp } from '../../src/lib/time.js';
import {
  captureUtmParams,
  flushPageEngagement,
  getStoredConsent,
  getStoredUtm,
  setStoredConsent,
  needsThirdPartyConsent,
  initOptionalThirdPartyAnalytics,
  trackEvent,
} from '../../src/lib/analytics.js';
import {
  DEFAULT_BRIDGE_PORT,
  getStoredBridge,
  saveStoredBridge,
  clearStoredBridge,
  consumeBridgeHashParams,
  probeBridge,
  fetchBridgeOverview,
  searchBridgeMemories,
  inspectBridgeMemory,
  forgetBridgeMemory,
  pinBridgeMemory,
  fetchBridgeWorkstreams,
  compileBridgeHandoff,
  fetchBridgeDeadEnds,
  fetchBridgeConstitution,
  triggerBridgeSync,
} from '../../src/lib/bridge.js';
import {
  getCurrentUser,
  onAuthStateChanged,
  signInWithEmailPassword,
  registerWithEmailPassword,
  updateCachedDisplayName,
  applySessionTokens,
  signOutUser,
} from '../../src/auth.js';
import { AGENT_INSTALL_PROMPT, DOC_GROUPS, DOC_ORDER, getDocPages } from '../../src/lib/docsContent.js';

function makeJwt(expOffsetSec = 3600) {
  const header = btoa(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payload = btoa(
    JSON.stringify({ sub: 'u1', exp: Math.floor(Date.now() / 1000) + expOffsetSec })
  );
  return `${header}.${payload}.sig`;
}

describe('cloud/src/lib utilities', () => {
  const origFetch = globalThis.fetch;

  beforeEach(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
    document.documentElement.classList.remove('dark');
    window.history.replaceState({}, '', '/');
  });

  afterEach(() => {
    globalThis.fetch = origFetch;
    vi.restoreAllMocks();
  });

  it('cn merges tailwind classes cleanly', () => {
    expect(cn('px-2 py-1', 'px-4', false && 'hidden', 'text-sm')).toBe('py-1 px-4 text-sm');
  });

  it('friendlyError maps known codes, quotas, invalid_name, and fallbacks', () => {
    expect(friendlyError(null)).toMatch(/Request could not/);
    expect(friendlyError({ error: 'code_expired' })).toMatch(/expired/);
    expect(friendlyError({ error: 'device_quota_exceeded', message: 'Limit 2' })).toBe('Limit 2');
    expect(friendlyError({ error: 'dream_plan_required' })).toMatch(/Plan limit/);
    expect(friendlyError({ error: 'invalid_name', message: 'Too long' })).toBe('Too long');
    expect(friendlyError({ error: 'unknown_code', message: 'Custom msg' })).toBe('Custom msg');
    expect(friendlyError({ error: 'unknown_code' }, 'Fallback')).toBe('Fallback');
  });

  it('LEGAL and PLANS expose consistent catalog values', () => {
    expect(LEGAL.brand).toBe('Vigill');
    expect(LEGAL.operator).toBe('Vigill');
    expect(LEGAL.operator).not.toMatch(/rajeev|chourey/i);
    expect(PLANS.length).toBe(3);
    expect(priceUnit(PLANS[0], 'monthly')).toBe('forever');
    expect(priceUnit(PLANS[1], 'monthly')).toBe('/ mo');
    expect(priceUnit(PLANS[1], 'yearly')).toBe('/ mo, billed yearly');
    expect(priceUnit(PLANS[2], 'monthly')).toBe('/ mo');
    expect(priceUnit(PLANS[2], 'yearly')).toBe('/ mo, billed yearly');
  });

  it('timeAgo and fullTimestamp handle invalid, recent, minutes, hours, days, and old dates', () => {
    expect(timeAgo('')).toBe('Never');
    expect(timeAgo('bad')).toBe('Never');
    expect(timeAgo(new Date().toISOString())).toBe('Just now');
    expect(timeAgo(new Date(Date.now() - 5 * 60 * 1000).toISOString())).toBe('5m ago');
    expect(timeAgo(new Date(Date.now() - 3 * 3600 * 1000).toISOString())).toBe('3h ago');
    expect(timeAgo(new Date(Date.now() - 4 * 86400 * 1000).toISOString())).toBe('4d ago');
    expect(timeAgo(new Date(Date.now() - 60 * 86400 * 1000).toISOString())).not.toBe('Never');
    expect(fullTimestamp('')).toBe('');
    expect(fullTimestamp('bad')).toBe('');
    expect(fullTimestamp(new Date().toISOString()).length).toBeGreaterThan(0);
  });

  it('theme helpers and useTheme hook persist and respond to events', () => {
    expect(getInitialTheme()).toBe('light');
    applyTheme('dark');
    expect(getInitialTheme()).toBe('dark');
    expect(document.documentElement.classList.contains('dark')).toBe(true);

    const { result } = renderHook(() => useTheme());
    expect(result.current.isDark).toBe(true);
    act(() => result.current.toggleTheme());
    expect(result.current.theme).toBe('light');
    act(() => result.current.setTheme('dark'));
    expect(result.current.theme).toBe('dark');
    act(() => {
      window.dispatchEvent(new StorageEvent('storage', { key: 'vigill_theme', newValue: 'light' }));
    });
    expect(result.current.theme).toBe('light');
  });

  it('analytics captures UTMs, tracks cookieless by default, and honors denied opt-out', () => {
    window.history.replaceState({}, '', '/?utm_source=x&utm_medium=video&utm_campaign=launch-30d&utm_content=reel-02');
    captureUtmParams();
    expect(getStoredUtm()).toEqual({
      utm_source: 'x',
      utm_medium: 'video',
      utm_campaign: 'launch-30d',
      utm_content: 'reel-02',
    });

    const fetchMock = vi.fn().mockResolvedValue(new Response('{}', { status: 202 }));
    globalThis.fetch = fetchMock;
    Object.defineProperty(navigator, 'sendBeacon', { value: vi.fn(() => false), configurable: true });

    // Cookieless first-party telemetry runs when consent is unset (null)
    expect(getStoredConsent()).toBeNull();
    trackEvent('page_view', { tab: 'home' }, '/');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const firstPayload = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(firstPayload.meta.utm_source).toBe('x');
    expect(firstPayload.meta.utm_campaign).toBe('launch-30d');
    expect(firstPayload.meta.vp).toBeTruthy();

    // Denied consent must suppress all telemetry
    setStoredConsent('denied');
    expect(getStoredConsent()).toBe('denied');
    expect(typeof needsThirdPartyConsent()).toBe('boolean');
    initOptionalThirdPartyAnalytics(true);
    trackEvent('page_view', { tab: 'home' }, '/pricing');
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // Granted consent re-enables tracking via sendBeacon / fetch fallback
    setStoredConsent('granted');
    expect(getStoredConsent()).toBe('granted');
    trackEvent('scroll_depth', { pct: 50 }, '/pricing');
    expect(fetchMock).toHaveBeenCalledTimes(2);

    Object.defineProperty(navigator, 'sendBeacon', { value: undefined, configurable: true });
    trackEvent('cta_clicked', null);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    trackEvent('');
    expect(fetchMock).toHaveBeenCalledTimes(3);

    flushPageEngagement('/blog');
  });

  it('docsContent exports valid groups, order, prompt, and pages', () => {
    expect(Array.isArray(DOC_GROUPS)).toBe(true);
    expect(DOC_ORDER.length).toBeGreaterThan(0);
    expect(AGENT_INSTALL_PROMPT('https://vigill.dev')).toContain('https://vigill.dev');
    const pages = getDocPages('https://vigill.dev');
    expect(Object.keys(pages).length).toBeGreaterThan(0);
  });

  it('bridge client handles storage, hash consumption, probe, CRUD, and error states', async () => {
    expect(getStoredBridge()).toBeNull();
    saveStoredBridge({ port: 8080, token: 'tok123' });
    expect(getStoredBridge()).toEqual({ port: 8080, token: 'tok123' });
    saveStoredBridge({ port: 99, token: 'tok456' });
    expect(getStoredBridge().port).toBe(DEFAULT_BRIDGE_PORT);
    clearStoredBridge();
    expect(getStoredBridge()).toBeNull();

    // Hash consumption strips secret fragment
    window.history.replaceState({}, '', '/app#bridge_token=hash_tok&bridge_port=7425&other=1');
    const consumed = consumeBridgeHashParams();
    expect(consumed).toEqual({ port: 7425, token: 'hash_tok' });
    expect(window.location.hash).toBe('#other=1');
    expect(consumeBridgeHashParams()).toBeNull();

    // Probe ok / fail
    globalThis.fetch = vi.fn().mockResolvedValueOnce(
      new Response(JSON.stringify({ ok: true, service: 'vigill' }), { status: 200 })
    );
    expect((await probeBridge(7420)).ok).toBe(true);
    globalThis.fetch = vi.fn().mockResolvedValueOnce(new Response('err', { status: 500 }));
    expect(await probeBridge(7420)).toBeNull();
    globalThis.fetch = vi.fn().mockRejectedValueOnce(new Error('offline'));
    expect(await probeBridge(7420)).toBeNull();

    // Authenticated bridge endpoints
    globalThis.fetch = vi.fn().mockImplementation(async () =>
      new Response(JSON.stringify({ ok: true, items: [] }), { status: 200 })
    );
    await fetchBridgeOverview();
    await searchBridgeMemories({ q: 'wal', kind: 'fact', plane: 'anchored', temp: 'hot', repo: 'acme/api' });
    await inspectBridgeMemory('abc123');
    await forgetBridgeMemory('abc123');
    await pinBridgeMemory('abc123');
    await fetchBridgeWorkstreams();
    await compileBridgeHandoff('claude', 'wal');
    await fetchBridgeDeadEnds();
    await fetchBridgeConstitution();
    await triggerBridgeSync();
    expect(globalThis.fetch).toHaveBeenCalledTimes(10);

    // 401 clears stored token
    globalThis.fetch = vi.fn().mockResolvedValueOnce(new Response('{}', { status: 401 }));
    await expect(fetchBridgeOverview()).rejects.toThrow(/Invalid local bridge token/);
    expect(getStoredBridge()).toBeNull();

    // Locked bridge error
    await expect(fetchBridgeOverview()).rejects.toThrow(/locked/);

    // 500 error & AbortError
    saveStoredBridge({ port: 7420, token: 't2' });
    globalThis.fetch = vi.fn().mockResolvedValueOnce(
      new Response(JSON.stringify({ error: 'boom' }), { status: 500 })
    );
    await expect(fetchBridgeOverview()).rejects.toThrow(/boom/);

    const abortErr = new Error('aborted');
    abortErr.name = 'AbortError';
    globalThis.fetch = vi.fn().mockRejectedValueOnce(abortErr);
    await expect(fetchBridgeOverview()).rejects.toThrow(/timed out/);
  });

  it('auth client handles signIn, register, refresh, token cache, profile update, and signOut', async () => {
    const validJwt = makeJwt(3600);
    const expiredJwt = makeJwt(-60);
    const cb = vi.fn();
    const unsub = onAuthStateChanged(cb);

    globalThis.fetch = vi.fn().mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          uid: 'u1',
          email: 'a@b.co',
          displayName: 'Alice',
          idToken: validJwt,
          refreshToken: 'rt1',
        }),
        { status: 200 }
      )
    );
    const user = await signInWithEmailPassword('a@b.co', 'pw123456');
    expect(user.email).toBe('a@b.co');
    expect(await user.getIdToken()).toBe(validJwt);
    expect(getCurrentUser().uid).toBe('u1');

    updateCachedDisplayName('Alice Updated');
    expect(getCurrentUser().displayName).toBe('Alice Updated');

    applySessionTokens(expiredJwt, 'rt2');
    globalThis.fetch = vi.fn().mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          uid: 'u1',
          email: 'a@b.co',
          displayName: 'Alice Updated',
          idToken: validJwt,
          refreshToken: 'rt3',
        }),
        { status: 200 }
      )
    );
    expect(await getCurrentUser().getIdToken()).toBe(validJwt);

    // Failed login
    globalThis.fetch = vi.fn().mockResolvedValueOnce(
      new Response(JSON.stringify({ message: 'Bad creds' }), { status: 401 })
    );
    await expect(signInWithEmailPassword('a@b.co', 'bad')).rejects.toThrow(/Bad creds/);

    // Register ok & fail
    globalThis.fetch = vi.fn().mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          uid: 'u2',
          email: 'new@b.co',
          idToken: validJwt,
          refreshToken: 'rt_new',
        }),
        { status: 201 }
      )
    );
    const regUser = await registerWithEmailPassword('new@b.co', 'pw123456', '', {
      acceptedTerms: true,
      consentVersion: '2026-12-23',
    });
    expect(regUser.uid).toBe('u2');

    globalThis.fetch = vi.fn().mockResolvedValueOnce(
      new Response(JSON.stringify({ error: 'email_exists' }), { status: 409 })
    );
    await expect(registerWithEmailPassword('new@b.co', 'pw123456')).rejects.toThrow(/email_exists/);

    // Sign out
    globalThis.fetch = vi.fn().mockResolvedValueOnce(new Response('{}', { status: 200 }));
    await signOutUser();
    expect(getCurrentUser()).toBeNull();
    unsub();
  });

  it('auth client uses navigator.locks, skips refresh when rotated by another tab, and handles 409', async () => {
    const validJwt = makeJwt(3600);
    const expiredJwt = makeJwt(-60);
    const origLocks = navigator.locks;
    const lockCalls = [];

    try {
      globalThis.fetch = vi.fn().mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            uid: 'u_lock',
            email: 'lock@b.co',
            displayName: 'Lock',
            idToken: expiredJwt,
            refreshToken: 'rt_old',
          }),
          { status: 200 }
        )
      );
      await signInWithEmailPassword('lock@b.co', 'pw123456');

      // Simulate another tab rotating localStorage while waiting to acquire navigator.locks
      Object.defineProperty(navigator, 'locks', {
        configurable: true,
        value: {
          request: vi.fn(async (name, fn) => {
            lockCalls.push(name);
            window.localStorage.setItem(
              'vigill_cloud_session_v1',
              JSON.stringify({
                uid: 'u_lock',
                email: 'lock@b.co',
                displayName: 'Lock',
                idToken: validJwt,
                refreshToken: 'rt_rotated_other_tab',
              })
            );
            return fn();
          }),
        },
      });
      const fetchSpy = vi.fn();
      globalThis.fetch = fetchSpy;
      expect(await getCurrentUser().getIdToken()).toBe(validJwt);
      expect(lockCalls).toEqual(['vigill_auth_refresh_lock']);
      expect(fetchSpy).not.toHaveBeenCalled();

      // Simulate 409 refresh_in_progress without clearing localStorage
      applySessionTokens(expiredJwt, 'rt_stale_409');
      Object.defineProperty(navigator, 'locks', {
        configurable: true,
        value: {
          request: vi.fn(async (name, fn) => {
            lockCalls.push(name);
            return fn();
          }),
        },
      });
      globalThis.fetch = vi.fn().mockResolvedValueOnce(
        new Response(JSON.stringify({ error: 'refresh_in_progress', retryable: true }), {
          status: 409,
        })
      );
      await expect(getCurrentUser().getIdToken()).rejects.toThrow(/in progress/i);
      expect(window.localStorage.getItem('vigill_cloud_session_v1')).not.toBeNull();
      expect(getCurrentUser()).not.toBeNull();

      // Simulate 409 followed by another tab writing fresh tokens during the 200ms wait
      const refreshedJwt = makeJwt(3600);
      globalThis.fetch = vi.fn().mockImplementationOnce(async () => {
        setTimeout(() => {
          window.localStorage.setItem(
            'vigill_cloud_session_v1',
            JSON.stringify({
              uid: 'u_lock',
              email: 'lock@b.co',
              displayName: 'Lock',
              idToken: refreshedJwt,
              refreshToken: 'rt_after_409',
            })
          );
        }, 40);
        return new Response(JSON.stringify({ error: 'refresh_in_progress', retryable: true }), {
          status: 409,
        });
      });
      expect(await getCurrentUser().getIdToken()).toBe(refreshedJwt);
      expect(getCurrentUser().refreshToken).toBe('rt_after_409');

      globalThis.fetch = vi.fn().mockResolvedValueOnce(new Response('{}', { status: 200 }));
      await signOutUser();
    } finally {
      Object.defineProperty(navigator, 'locks', {
        configurable: true,
        value: origLocks,
      });
    }
  });
});
