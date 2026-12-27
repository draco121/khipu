// Vigill Work Operator Auth Client (work.vigill.dev — Email+Password + 1-click PKCE SSO via vigill.dev)

const WORK_STORAGE_KEY = 'vigill_work_session_v1';
const SSO_PKCE_STORAGE_KEY = 'vigill_work_sso_pkce_v1';
const listeners = new Set();
let currentSession = null;
let refreshPromise = null;
let lastRefreshError = '';
let authGeneration = 0;

if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  window.addEventListener('storage', (event) => {
    if (event.key !== WORK_STORAGE_KEY) return;
    currentSession = loadStoredSession();
    authGeneration += 1;
    notifyListeners();
  });
}

function decodeJwtPayload(token) {
  try {
    const parts = String(token || '').split('.');
    if (parts.length !== 3) return null;
    const padded = parts[1].replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((parts[1].length + 3) % 4);
    return JSON.parse(atob(padded));
  } catch {
    return null;
  }
}

function base64UrlEncodeBytes(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function loadStoredSession() {
  try {
    const raw = window.localStorage.getItem(WORK_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || !parsed.uid || !parsed.refreshToken) return null;
    return parsed;
  } catch {
    return null;
  }
}

function saveStoredSession(session) {
  currentSession = session;
  try {
    if (session) {
      window.localStorage.setItem(WORK_STORAGE_KEY, JSON.stringify(session));
    } else {
      window.localStorage.removeItem(WORK_STORAGE_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

async function withCrossTabLock(name, fn) {
  if (typeof navigator !== 'undefined' && navigator.locks && typeof navigator.locks.request === 'function') {
    return navigator.locks.request(name, fn);
  }
  return fn();
}

async function refreshWorkSession(session) {
  const stored = typeof window !== 'undefined' ? loadStoredSession() : null;
  const active = stored && (!session || stored.uid === session.uid) ? stored : session;
  if (active) currentSession = active;
  if (!active?.refreshToken) {
    lastRefreshError = 'Session expired. Please sign in again.';
    return null;
  }
  if (refreshPromise) return refreshPromise;
  const gen = authGeneration;
  const initialRefreshToken = active.refreshToken;
  lastRefreshError = '';
  const promise = (async () =>
    withCrossTabLock('vigill_work_auth_refresh_lock', async () => {
      try {
        if (gen !== authGeneration) return null;
        const latest = typeof window !== 'undefined' ? loadStoredSession() : null;
        if (latest && (!active.uid || latest.uid === active.uid)) {
          const latestPayload = decodeJwtPayload(latest.idToken);
          const nowSec = Math.floor(Date.now() / 1000);
          if (
            latest.refreshToken !== initialRefreshToken ||
            (latestPayload && typeof latestPayload.exp === 'number' && latestPayload.exp - nowSec > 90)
          ) {
            currentSession = latest;
            return latest;
          }
        }
        const tokenToUse = (latest || active).refreshToken;
        const res = await fetch('/api/v1/work/auth/refresh', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ refreshToken: tokenToUse }),
        });
        if (gen !== authGeneration) return null;
        if (res.status === 409) {
          await new Promise((resolve) => setTimeout(resolve, 200));
          if (gen !== authGeneration) return null;
          const reloaded = typeof window !== 'undefined' ? loadStoredSession() : null;
          if (reloaded && (!active.uid || reloaded.uid === active.uid)) {
            const reloadedPayload = decodeJwtPayload(reloaded.idToken);
            const nowSec = Math.floor(Date.now() / 1000);
            if (
              reloaded.refreshToken !== tokenToUse ||
              (reloadedPayload && typeof reloadedPayload.exp === 'number' && reloadedPayload.exp - nowSec > 90)
            ) {
              currentSession = reloaded;
              return reloaded;
            }
          }
          lastRefreshError = 'Session refresh in progress. Please try again.';
          return null;
        }
        if (res.status === 401 || res.status === 403) {
          lastRefreshError = 'Session expired. Please sign in again.';
          saveStoredSession(null);
          notifyListeners();
          return null;
        }
        if (!res.ok) {
          lastRefreshError = 'Could not reach Vigill Work right now.';
          return null;
        }
        const data = await res.json().catch(() => null);
        if (gen !== authGeneration || !data?.uid || !data?.idToken) {
          lastRefreshError = 'Could not refresh session.';
          return null;
        }
        const next = {
          uid: data.uid,
          email: data.email,
          displayName: data.displayName || data.email?.split('@')[0] || '',
          idToken: data.idToken,
          refreshToken: data.refreshToken,
        };
        saveStoredSession(next);
        return next;
      } catch {
        lastRefreshError = 'Network error while refreshing session.';
        return null;
      }
    }))();
  refreshPromise = promise;
  promise.finally(() => {
    if (refreshPromise === promise) refreshPromise = null;
  });
  return promise;
}

function makeWorkUser(session) {
  if (!session) return null;
  return {
    uid: session.uid,
    email: session.email,
    displayName: session.displayName,
    async getIdToken(forceRefresh = false) {
      const stored = typeof window !== 'undefined' ? loadStoredSession() : null;
      const active =
        (stored && stored.uid === session.uid ? stored : null) || currentSession || session;
      if (!active) throw new Error('Not signed in.');
      currentSession = active;
      const payload = decodeJwtPayload(active.idToken);
      const nowSec = Math.floor(Date.now() / 1000);
      if (!forceRefresh && payload && typeof payload.exp === 'number' && payload.exp - nowSec > 90) {
        return active.idToken;
      }
      const refreshed = await refreshWorkSession(active);
      if (!refreshed) {
        throw new Error(lastRefreshError || 'Session expired. Please sign in again.');
      }
      return refreshed.idToken;
    },
  };
}

function notifyListeners() {
  const u = makeWorkUser(currentSession);
  for (const fn of listeners) {
    try {
      fn(u);
    } catch (err) {
      console.error('Work auth listener error:', err);
    }
  }
}

export function getWorkUser() {
  if (!currentSession && typeof window !== 'undefined') {
    currentSession = loadStoredSession();
  }
  return makeWorkUser(currentSession);
}

export async function getWorkToken() {
  const u = getWorkUser();
  return u ? u.getIdToken() : '';
}

export function onWorkAuthChanged(callback) {
  listeners.add(callback);
  if (!currentSession) {
    currentSession = loadStoredSession();
  }
  (async () => {
    try {
      if (currentSession) {
        const payload = decodeJwtPayload(currentSession.idToken);
        const nowSec = Math.floor(Date.now() / 1000);
        if (!payload || typeof payload.exp !== 'number' || payload.exp - nowSec <= 60) {
          await refreshWorkSession(currentSession);
        }
      }
    } catch (err) {
      console.error('Initial work auth refresh failed:', err);
    } finally {
      callback(makeWorkUser(currentSession));
    }
  })();

  return () => {
    listeners.delete(callback);
  };
}

export async function signInWorkWithPassword(email, password) {
  const res = await fetch('/api/v1/work/auth/login', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: String(email || '').trim().toLowerCase(), password }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.message || data.error || 'Could not sign in.');
  }
  authGeneration += 1;
  saveStoredSession({
    uid: data.uid,
    email: data.email,
    displayName: data.displayName || data.email?.split('@')[0] || '',
    idToken: data.idToken,
    refreshToken: data.refreshToken,
  });
  notifyListeners();
  return makeWorkUser(currentSession);
}

export async function startWorkSso(provider, ssoOrigin = 'https://vigill.dev') {
  const verifierBytes = new Uint8Array(32);
  crypto.getRandomValues(verifierBytes);
  const codeVerifier = base64UrlEncodeBytes(verifierBytes);
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(codeVerifier));
  const codeChallenge = base64UrlEncodeBytes(new Uint8Array(digest));

  const stateBytes = new Uint8Array(16);
  crypto.getRandomValues(stateBytes);
  const state = Array.from(stateBytes, (b) => b.toString(16).padStart(2, '0')).join('');

  const returnOrigin = window.location.origin;
  const returnPath = window.location.pathname || '/mail';

  window.sessionStorage.setItem(
    SSO_PKCE_STORAGE_KEY,
    JSON.stringify({ state, codeVerifier, returnPath, createdAt: Date.now() })
  );

  const base = String(ssoOrigin || 'https://vigill.dev').replace(/\/+$/, '');
  const params = new URLSearchParams({
    provider,
    code_challenge: codeChallenge,
    state,
    work_origin: returnOrigin,
  });
  window.location.assign(`${base}/api/v1/auth/work-sso/start?${params.toString()}`);
}

export async function completeWorkSsoIfPresent() {
  if (typeof window === 'undefined') return null;
  const params = new URLSearchParams(window.location.search);
  const workCode = params.get('work_code');
  const workError = params.get('work_error');
  const state = params.get('state');
  if (!workCode && !workError) return null;

  params.delete('work_code');
  params.delete('work_error');
  params.delete('state');
  const cleanQs = params.toString();
  let stored = null;
  try {
    stored = JSON.parse(window.sessionStorage.getItem(SSO_PKCE_STORAGE_KEY) || 'null');
    window.sessionStorage.removeItem(SSO_PKCE_STORAGE_KEY);
  } catch {
    stored = null;
  }

  const nextPath = stored?.returnPath || window.location.pathname || '/mail';
  window.history.replaceState({}, '', `${nextPath}${cleanQs ? `?${cleanQs}` : ''}`);

  if (workError) {
    throw new Error(
      workError === 'oauth_denied'
        ? 'Sign-in was canceled.'
        : 'Could not complete SSO sign-in. Please try again.'
    );
  }
  if (!stored || !stored.codeVerifier || !state || stored.state !== state) {
    throw new Error('SSO state expired or did not match. Please try signing in again.');
  }

  const res = await fetch('/api/v1/work/auth/sso-exchange', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code: workCode, codeVerifier: stored.codeVerifier }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.message || data.error || 'SSO sign-in was rejected.');
  }
  authGeneration += 1;
  saveStoredSession({
    uid: data.uid,
    email: data.email,
    displayName: data.displayName || data.email?.split('@')[0] || '',
    idToken: data.idToken,
    refreshToken: data.refreshToken,
  });
  notifyListeners();
  return makeWorkUser(currentSession);
}

export async function signOutWorkUser() {
  authGeneration += 1;
  const rt = currentSession?.refreshToken;
  saveStoredSession(null);
  notifyListeners();
  if (rt) {
    try {
      await fetch('/api/v1/work/auth/logout', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken: rt }),
      });
    } catch {
      // ignore network error on logout
    }
  }
}
