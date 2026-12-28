// Cookieless first-party UX & campaign analytics + optional consent-gated third-party hooks (PostHog / Clarity).
// Default mode stores zero cookies and zero IP/PII; session ID & UTM attribution live only in sessionStorage.
// Explicit user opt-out (consent === 'denied') suppresses all first-party and third-party event capture.

const SESSION_KEY = 'vigill_sid';
const CONSENT_KEY = 'vigill_analytics_consent_v1';
const UTM_KEY = 'vigill_utm_v1';

const POSTHOG_KEY = typeof import.meta !== 'undefined' ? import.meta.env?.VITE_POSTHOG_KEY || '' : '';
const POSTHOG_HOST =
  (typeof import.meta !== 'undefined' && import.meta.env?.VITE_POSTHOG_HOST) || 'https://us.i.posthog.com';
const POSTHOG_COOKIE_MODE =
  typeof import.meta !== 'undefined' && import.meta.env?.VITE_POSTHOG_COOKIE_MODE === '1';
const CLARITY_ID = typeof import.meta !== 'undefined' ? import.meta.env?.VITE_CLARITY_ID || '' : '';

let thirdPartyReady = false;
let uxCleanup = null;

// Per-route engagement state (reset on flushPageEngagement)
let activePath = '/';
let pageEnteredAt = 0;
let scrollMilestones = new Set();
let blogReadSent = false;
let errorCountThisSession = 0;
let vitalsSent = new Set();
let recentClicks = [];

function getSessionId() {
  try {
    let sid = window.sessionStorage.getItem(SESSION_KEY);
    if (!sid) {
      sid =
        typeof crypto !== 'undefined' && crypto.randomUUID
          ? crypto.randomUUID().replace(/-/g, '')
          : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
      window.sessionStorage.setItem(SESSION_KEY, sid);
    }
    return sid;
  } catch {
    return '';
  }
}

export function getViewportBucket() {
  if (typeof window === 'undefined') return 'unknown';
  const w = Number(window.innerWidth || 0);
  if (w > 0 && w < 640) return 'mobile';
  if (w >= 640 && w < 1024) return 'tablet';
  if (w >= 1024) return 'desktop';
  return 'unknown';
}

export function captureUtmParams() {
  if (typeof window === 'undefined') return {};
  let stored = {};
  try {
    stored = JSON.parse(window.sessionStorage.getItem(UTM_KEY) || '{}') || {};
  } catch {
    stored = {};
  }
  try {
    const params = new URLSearchParams(window.location.search || '');
    const fields = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content'];
    let updated = false;
    const next = { ...stored };
    for (const key of fields) {
      const val = params.get(key);
      if (val) {
        next[key] = String(val).trim().slice(0, 64);
        updated = true;
      }
    }
    if (updated) {
      window.sessionStorage.setItem(UTM_KEY, JSON.stringify(next));
      return next;
    }
  } catch {
    // Non-fatal
  }
  return stored;
}

export function getStoredUtm() {
  if (typeof window === 'undefined') return {};
  try {
    return JSON.parse(window.sessionStorage.getItem(UTM_KEY) || '{}') || {};
  } catch {
    return {};
  }
}

export function getStoredConsent() {
  try {
    const val = window.localStorage.getItem(CONSENT_KEY);
    return val === 'granted' || val === 'denied' ? val : null;
  } catch {
    return null;
  }
}

export function setStoredConsent(choice) {
  const normalized = choice === 'granted' ? 'granted' : 'denied';
  try {
    window.localStorage.setItem(CONSENT_KEY, normalized);
  } catch {
    // Ignore storage errors in restricted browser modes
  }
  try {
    const secure = typeof window !== 'undefined' && window.location?.protocol === 'https:' ? '; Secure' : '';
    document.cookie = `vigill_consent=${normalized}; Path=/; Max-Age=31536000; SameSite=Lax${secure}`;
  } catch {
    // Ignore cookie errors in non-DOM test contexts
  }
  if (normalized === 'granted') {
    initOptionalThirdPartyAnalytics(true);
  }
}

export function needsCookieBanner() {
  return getStoredConsent() === null;
}

export function needsThirdPartyConsent() {
  const requiresConsent = Boolean(CLARITY_ID) || (Boolean(POSTHOG_KEY) && POSTHOG_COOKIE_MODE);
  return requiresConsent && getStoredConsent() === null;
}

export function initOptionalThirdPartyAnalytics(consentGranted = false) {
  if (thirdPartyReady || typeof window === 'undefined') return;

  // Cookieless PostHog works without a cookie banner when persistence is 'memory'.
  if (POSTHOG_KEY && (!POSTHOG_COOKIE_MODE || consentGranted)) {
    const src = `${POSTHOG_HOST.replace(/\/+$/, '')}/static/array.js`;
    if (!document.querySelector(`script[data-vigill-ph="1"]`)) {
      const s = document.createElement('script');
      s.src = src;
      s.async = true;
      s.dataset.vigillPh = '1';
      s.onload = () => {
        try {
          window.posthog?.init(POSTHOG_KEY, {
            api_host: POSTHOG_HOST,
            persistence: POSTHOG_COOKIE_MODE && consentGranted ? 'localStorage+cookie' : 'memory',
            person_profiles: 'identified_only',
            autocapture: false,
            capture_pageview: false,
          });
        } catch {
          // Non-fatal
        }
      };
      document.head.appendChild(s);
    }
    thirdPartyReady = true;
  }

  // Microsoft Clarity uses cookies; load strictly after explicit consent.
  if (CLARITY_ID && consentGranted) {
    if (!document.querySelector(`script[data-vigill-clarity="1"]`)) {
      window.clarity =
        window.clarity ||
        function clarityQueue(...args) {
          (window.clarity.q = window.clarity.q || []).push(args);
        };
      const s = document.createElement('script');
      s.src = `https://www.clarity.ms/tag/${encodeURIComponent(CLARITY_ID)}`;
      s.async = true;
      s.dataset.vigillClarity = '1';
      document.head.appendChild(s);
    }
    thirdPartyReady = true;
  }
}

export function trackEvent(eventName, meta = {}, pathOverride) {
  if (typeof window === 'undefined' || !eventName) return;
  // Honor explicit opt-out while allowing cookieless zero-PII first-party telemetry by default.
  if (getStoredConsent() === 'denied') return;

  const utm = captureUtmParams();
  const baseMeta = meta && typeof meta === 'object' ? meta : {};
  const enrichedMeta = {
    vp: getViewportBucket(),
    ...(utm.utm_source ? { utm_source: utm.utm_source } : {}),
    ...(utm.utm_medium ? { utm_medium: utm.utm_medium } : {}),
    ...(utm.utm_campaign ? { utm_campaign: utm.utm_campaign } : {}),
    ...(utm.utm_content ? { utm_content: utm.utm_content } : {}),
    ...baseMeta,
  };

  const payload = {
    eventName: String(eventName).slice(0, 64),
    sessionId: getSessionId(),
    path: String(pathOverride ?? window.location.pathname ?? '/').slice(0, 160),
    referrer: String(document.referrer || '').slice(0, 200),
    meta: enrichedMeta,
  };

  try {
    const body = JSON.stringify(payload);
    if (navigator.sendBeacon) {
      const blob = new Blob([body], { type: 'application/json' });
      const ok = navigator.sendBeacon('/api/v1/analytics/event', blob);
      if (!ok) {
        fetch('/api/v1/analytics/event', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body,
          keepalive: true,
        }).catch(() => {});
      }
    } else {
      fetch('/api/v1/analytics/event', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body,
        keepalive: true,
      }).catch(() => {});
    }
  } catch {
    // Non-fatal
  }

  try {
    window.posthog?.capture?.(payload.eventName, { ...payload.meta, path: payload.path });
  } catch {
    // Non-fatal
  }
}

function sendTimeOnPage(pathForFlush) {
  if (!pageEnteredAt) return;
  const elapsedSec = Math.round((Date.now() - pageEnteredAt) / 1000);
  if (elapsedSec >= 2 && elapsedSec <= 1800) {
    trackEvent('time_on_page', { seconds: elapsedSec }, pathForFlush);
  }
}

export function flushPageEngagement(nextPath) {
  if (typeof window === 'undefined') return;
  const prevPath = activePath;
  if (pageEnteredAt && prevPath !== nextPath) {
    sendTimeOnPage(prevPath);
  }
  activePath = String(nextPath || window.location.pathname || '/').slice(0, 160);
  pageEnteredAt = Date.now();
  scrollMilestones = new Set();
  blogReadSent = false;
  recentClicks = [];
}

// Page text is never collected: inside the app it can be a user's private note. Any path not listed
// here is treated as private, so new app routes are safe by default.
const PUBLIC_PAGE_RE = /^\/(?:$|(?:about|benchmarks|blog|docs|features|pricing|security)(?:\/|$))/;

function isPublicPage(path) {
  return PUBLIC_PAGE_RE.test(String(path || ''));
}

function isInteractiveElement(el) {
  if (!el || !el.closest) return false;
  return Boolean(
    el.closest('a,button,input,textarea,select,label,[role="button"],[role="tab"],[role="link"],[role="menuitem"],[role="checkbox"],[role="switch"],summary,details,[contenteditable="true"]')
  );
}

export function initUxMonitoring(getCurrentPath = () => window.location.pathname || '/') {
  if (typeof window === 'undefined') return () => {};
  if (uxCleanup) return uxCleanup;

  captureUtmParams();
  activePath = String(getCurrentPath() || '/').slice(0, 160);
  pageEnteredAt = Date.now();

  let scrollRaf = 0;
  const checkScroll = () => {
    scrollRaf = 0;
    const doc = document.documentElement;
    const scrollable = Math.max(1, (doc.scrollHeight || 0) - (window.innerHeight || 0));
    if (scrollable < 120) return;
    const pct = Math.min(100, Math.round(((window.scrollY || doc.scrollTop || 0) / scrollable) * 100));
    const path = String(getCurrentPath() || activePath || '/').slice(0, 160);
    for (const m of [25, 50, 75, 100]) {
      if (pct >= m && !scrollMilestones.has(m)) {
        scrollMilestones.add(m);
        trackEvent('scroll_depth', { pct: m }, path);
        if (m >= 50 && path.startsWith('/blog/') && !blogReadSent) {
          blogReadSent = true;
          trackEvent('blog_read', { slug: path.slice('/blog/'.length).replace(/\/.*$/, '') }, path);
        }
      }
    }
  };
  const onScroll = () => {
    if (!scrollRaf && typeof window.requestAnimationFrame === 'function') {
      scrollRaf = window.requestAnimationFrame(checkScroll);
    } else if (!scrollRaf) {
      checkScroll();
    }
  };

  const onClick = (ev) => {
    const target = ev.target;
    if (!(target instanceof Element)) return;
    const path = String(getCurrentPath() || activePath || '/').slice(0, 160);

    // Outbound or feed links
    const anchor = target.closest('a[href]');
    if (anchor) {
      const href = anchor.getAttribute('href') || '';
      try {
        const parsed = new URL(href, window.location.origin);
        const isFeed = parsed.pathname === '/rss.xml' || parsed.pathname === '/atom.xml';
        if (parsed.origin !== window.location.origin || isFeed) {
          trackEvent(
            'outbound_click',
            { host: parsed.host, dest: (parsed.pathname || '/').slice(0, 80) },
            path
          );
        }
      } catch {
        // Ignore malformed hrefs
      }
    }

    // Click heuristics run on public pages only.
    if (!isPublicPage(path)) return;

    // Rage click detection: 3+ clicks within 800ms & 36px radius
    const now = Date.now();
    const x = Number(ev.clientX || 0);
    const y = Number(ev.clientY || 0);
    recentClicks = recentClicks.filter((c) => now - c.t <= 800);
    recentClicks.push({ t: now, x, y });
    const nearby = recentClicks.filter((c) => Math.hypot(c.x - x, c.y - y) <= 36);
    if (nearby.length >= 3) {
      recentClicks = [];
      const vw = Math.max(1, window.innerWidth || 1);
      const vh = Math.max(1, window.innerHeight || 1);
      trackEvent(
        'rage_click',
        {
          tag: target.tagName.toLowerCase(),
          xPct: Math.round((x / vw) * 100),
          yPct: Math.round((y / vh) * 100),
        },
        path
      );
      return;
    }

    // Dead click detection on non-interactive pointer/card elements
    if (!isInteractiveElement(target)) {
      let looksClickable = false;
      try {
        const cs = window.getComputedStyle(target);
        looksClickable = cs.cursor === 'pointer' || Boolean(target.closest('[data-card],article,section'));
      } catch {
        looksClickable = false;
      }
      if (looksClickable) {
        const beforePath = window.location.pathname;
        const beforeFocus = document.activeElement;
        const beforeDialogs = document.querySelectorAll('[role="dialog"]').length;
        const tag = target.tagName.toLowerCase();
        window.setTimeout(() => {
          const afterDialogs = document.querySelectorAll('[role="dialog"]').length;
          if (
            window.location.pathname === beforePath &&
            document.activeElement === beforeFocus &&
            afterDialogs === beforeDialogs
          ) {
            trackEvent('dead_click', { tag }, path);
          }
        }, 350);
      }
    }
  };

  const onError = (ev) => {
    if (errorCountThisSession >= 5) return;
    errorCountThisSession += 1;
    const msg = String(ev?.message || 'Script error')
      .replace(/https?:\/\/\S+/g, '[url]')
      .slice(0, 140);
    trackEvent('ux_error', { kind: 'error', ...(isPublicPage(activePath) ? { message: msg } : {}) }, activePath);
  };
  const onRejection = (ev) => {
    if (errorCountThisSession >= 5) return;
    errorCountThisSession += 1;
    const reason = ev?.reason?.message || ev?.reason || 'Unhandled rejection';
    const msg = String(reason)
      .replace(/https?:\/\/\S+/g, '[url]')
      .slice(0, 140);
    trackEvent('ux_error', { kind: 'rejection', ...(isPublicPage(activePath) ? { message: msg } : {}) }, activePath);
  };

  const onVisibility = () => {
    if (document.visibilityState === 'hidden') {
      sendTimeOnPage(activePath);
      pageEnteredAt = Date.now();
    } else {
      pageEnteredAt = Date.now();
    }
  };
  const onPageHide = () => {
    sendTimeOnPage(activePath);
    pageEnteredAt = 0;
  };

  window.addEventListener('scroll', onScroll, { passive: true });
  document.addEventListener('click', onClick, true);
  window.addEventListener('error', onError);
  window.addEventListener('unhandledrejection', onRejection);
  document.addEventListener('visibilitychange', onVisibility);
  window.addEventListener('pagehide', onPageHide);

  // Core Web Vitals (once per metric per session)
  const observers = [];
  if (typeof PerformanceObserver !== 'undefined') {
    const emitVital = (metric, value) => {
      if (vitalsSent.has(metric) || !Number.isFinite(value)) return;
      vitalsSent.add(metric);
      trackEvent('web_vital', { metric, value: metric === 'CLS' ? Number(value.toFixed(4)) : Math.round(value) }, activePath);
    };
    try {
      const nav = performance.getEntriesByType?.('navigation')?.[0];
      if (nav && Number.isFinite(nav.responseStart) && nav.responseStart > 0) {
        emitVital('TTFB', nav.responseStart);
      }
    } catch {
      // ignore
    }
    const register = (type, cb, opts = {}) => {
      try {
        const obs = new PerformanceObserver(cb);
        obs.observe({ type, buffered: true, ...opts });
        observers.push(obs);
      } catch {
        // unsupported metric in browser
      }
    };
    register('largest-contentful-paint', (list) => {
      const entries = list.getEntries();
      const last = entries[entries.length - 1];
      if (last) emitVital('LCP', last.startTime);
    });
    let clsTotal = 0;
    register('layout-shift', (list) => {
      for (const entry of list.getEntries()) {
        if (!entry.hadRecentInput) clsTotal += entry.value || 0;
      }
      if (clsTotal >= 0) emitVital('CLS', clsTotal);
    });
    register(
      'event',
      (list) => {
        let maxDur = 0;
        for (const entry of list.getEntries()) {
          if (entry.duration > maxDur) maxDur = entry.duration;
        }
        if (maxDur > 0) emitVital('INP', maxDur);
      },
      { durationThreshold: 40 }
    );
  }

  uxCleanup = () => {
    window.removeEventListener('scroll', onScroll);
    document.removeEventListener('click', onClick, true);
    window.removeEventListener('error', onError);
    window.removeEventListener('unhandledrejection', onRejection);
    document.removeEventListener('visibilitychange', onVisibility);
    window.removeEventListener('pagehide', onPageHide);
    for (const obs of observers) {
      try {
        obs.disconnect();
      } catch {
        // ignore
      }
    }
    if (scrollRaf && typeof window.cancelAnimationFrame === 'function') {
      window.cancelAnimationFrame(scrollRaf);
    }
    uxCleanup = null;
  };
  return uxCleanup;
}
