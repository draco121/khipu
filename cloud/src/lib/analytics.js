// Cookieless first-party analytics + optional consent-gated third-party hooks (PostHog / Clarity).
// Default mode stores zero cookies and zero IP/PII; session ID lives only in sessionStorage.

const SESSION_KEY = 'vigill_sid';
const CONSENT_KEY = 'vigill_analytics_consent_v1';

const POSTHOG_KEY = typeof import.meta !== 'undefined' ? import.meta.env?.VITE_POSTHOG_KEY || '' : '';
const POSTHOG_HOST =
  (typeof import.meta !== 'undefined' && import.meta.env?.VITE_POSTHOG_HOST) || 'https://us.i.posthog.com';
const POSTHOG_COOKIE_MODE =
  typeof import.meta !== 'undefined' && import.meta.env?.VITE_POSTHOG_COOKIE_MODE === '1';
const CLARITY_ID = typeof import.meta !== 'undefined' ? import.meta.env?.VITE_CLARITY_ID || '' : '';

let thirdPartyReady = false;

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
  if (getStoredConsent() !== 'granted') return;
  const payload = {
    eventName: String(eventName).slice(0, 64),
    sessionId: getSessionId(),
    path: String(pathOverride ?? window.location.pathname ?? '/').slice(0, 160),
    referrer: String(document.referrer || '').slice(0, 200),
    meta: meta && typeof meta === 'object' ? meta : {},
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
