// Vigill Cloud Edge Auth client (Cloudflare Workers + D1, zero third-party auth SDK)

const STORAGE_KEY = 'vigill_cloud_session_v1';
const listeners = new Set();
let currentSession = null;
let refreshPromise = null;
let lastRefreshError = '';
let authGeneration = 0;

if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  window.addEventListener('storage', (event) => {
    if (event.key !== STORAGE_KEY) return;
    const synced = loadStoredSession();
    authGeneration += 1;
    currentSession = synced;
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

function loadStoredSession() {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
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
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(session));
    } else {
      window.localStorage.removeItem(STORAGE_KEY);
    }
  } catch {
    // Ignore storage quota errors in restricted frames
  }
}

async function withCrossTabLock(name, fn) {
  if (typeof navigator !== 'undefined' && navigator.locks && typeof navigator.locks.request === 'function') {
    return navigator.locks.request(name, fn);
  }
  return fn();
}

async function refreshSession(session) {
  // Always pick up any token rotated by another tab before sending /auth/refresh.
  const stored = typeof window !== 'undefined' ? loadStoredSession() : null;
  const active =
    stored && (!session || stored.uid === session.uid) ? stored : session;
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
    withCrossTabLock('vigill_auth_refresh_lock', async () => {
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
        const res = await fetch('/api/v1/auth/refresh', {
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
        if (res.status === 429) {
          const errData = await res.json().catch(() => null);
          lastRefreshError =
            errData?.message || 'Too many refresh attempts. Please wait a minute and try again.';
          return null;
        }
        if (!res.ok) {
          lastRefreshError = 'Could not reach Vigill right now. Please try again.';
          return null;
        }
        const data = await res.json().catch(() => null);
        if (gen !== authGeneration || !data?.uid || !(data.idToken || data.id_token)) {
          lastRefreshError = 'Could not refresh your session. Please try again.';
          return null;
        }
        const next = {
          uid: data.uid,
          email: data.email,
          displayName: data.displayName || data.email?.split('@')[0] || '',
          emailVerified: Boolean(data.emailVerified ?? active.emailVerified),
          idToken: data.idToken || data.id_token,
          refreshToken: data.refreshToken || data.refresh_token,
        };
        saveStoredSession(next);
        return next;
      } catch {
        lastRefreshError = 'Network error while refreshing session. Please try again.';
        return null;
      }
    }))();
  refreshPromise = promise;
  promise.finally(() => {
    if (refreshPromise === promise) refreshPromise = null;
  });
  return promise;
}

function makeUserObject(session) {
  if (!session) return null;
  const decoded = decodeJwtPayload(session.idToken);
  return {
    uid: session.uid,
    email: session.email,
    displayName: session.displayName,
    emailVerified: Boolean(session.emailVerified ?? decoded?.email_verified),
    get refreshToken() {
      return currentSession?.refreshToken || session.refreshToken;
    },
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
      const refreshed = await refreshSession(active);
      if (!refreshed) {
        throw new Error(lastRefreshError || 'Session expired. Please sign in again.');
      }
      return refreshed.idToken;
    },
  };
}

function notifyListeners() {
  const u = makeUserObject(currentSession);
  for (const fn of listeners) {
    try {
      fn(u);
    } catch (err) {
      console.error('Auth listener error:', err);
    }
  }
}

export function getCurrentUser() {
  return makeUserObject(currentSession);
}

export function onAuthStateChanged(callback) {
  listeners.add(callback);
  if (!currentSession) {
    currentSession = loadStoredSession();
  }
  // Validate/refresh stored session on initial mount
  (async () => {
    try {
      if (currentSession) {
        const payload = decodeJwtPayload(currentSession.idToken);
        const nowSec = Math.floor(Date.now() / 1000);
        if (!payload || typeof payload.exp !== 'number' || payload.exp - nowSec <= 60) {
          await refreshSession(currentSession);
        }
      }
    } catch (err) {
      console.error('Initial auth refresh failed:', err);
    } finally {
      callback(makeUserObject(currentSession));
    }
  })();

  return () => {
    listeners.delete(callback);
  };
}

export async function checkEmailAccount(email) {
  const res = await fetch('/api/v1/auth/email-check', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: String(email || '').trim().toLowerCase() }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.message || data.error || 'Could not check email address.');
  }
  return {
    exists: Boolean(data.exists),
    hasPassword: Boolean(data.hasPassword),
  };
}

export async function signInWithEmailPassword(email, password, turnstileToken = '') {
  const res = await fetch('/api/v1/auth/login', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password, turnstileToken }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.message || data.error || 'Could not sign in. Check your connection and try again.');
  }
  authGeneration += 1;
  saveStoredSession({
    uid: data.uid,
    email: data.email,
    displayName: data.displayName || data.email?.split('@')[0] || '',
    emailVerified: Boolean(data.emailVerified),
    idToken: data.idToken,
    refreshToken: data.refreshToken,
  });
  notifyListeners();
  return makeUserObject(currentSession);
}

export async function registerWithEmailPassword(
  email,
  password,
  displayName = '',
  { acceptedTerms = false, consentVersion = '', turnstileToken = '' } = {}
) {
  const res = await fetch('/api/v1/auth/register', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password, displayName, acceptedTerms, consentVersion, turnstileToken }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.message || data.error || 'Could not create account. Check your connection and try again.');
  }
  authGeneration += 1;
  saveStoredSession({
    uid: data.uid,
    email: data.email,
    displayName: data.displayName || data.email?.split('@')[0] || '',
    emailVerified: Boolean(data.emailVerified),
    idToken: data.idToken,
    refreshToken: data.refreshToken,
  });
  notifyListeners();
  return makeUserObject(currentSession);
}

export async function sendEmailOtp(purpose = 'verify_email', email = '', turnstileToken = '') {
  const headers = { 'Content-Type': 'application/json' };
  const user = makeUserObject(currentSession);
  if (user && (purpose === 'verify_email' || purpose === 'step_up')) {
    const idToken = await user.getIdToken();
    headers.Authorization = `Bearer ${idToken}`;
  }
  const res = await fetch('/api/v1/auth/otp/send', {
    method: 'POST',
    credentials: 'same-origin',
    headers,
    body: JSON.stringify({ purpose, email, turnstileToken }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.message || data.error || 'Could not send verification code.');
  }
  return data;
}

export async function verifyEmailOtp(code, purpose = 'verify_email') {
  const user = makeUserObject(currentSession);
  if (!user) throw new Error('Not signed in.');
  const idToken = await user.getIdToken();
  const res = await fetch('/api/v1/auth/otp/verify', {
    method: 'POST',
    credentials: 'same-origin',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify({ purpose, code: String(code || '').trim() }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.message || data.error || 'Invalid or expired code.');
  }
  if (purpose === 'verify_email' && currentSession) {
    authGeneration += 1;
    saveStoredSession({
      ...currentSession,
      emailVerified: true,
      idToken: data.idToken || currentSession.idToken,
      refreshToken: data.refreshToken || currentSession.refreshToken,
    });
    notifyListeners();
  }
  return data;
}

export async function resetPasswordWithOtp(email, code, newPassword, turnstileToken = '') {
  const res = await fetch('/api/v1/auth/password/reset', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: String(email || '').trim().toLowerCase(),
      code: String(code || '').trim(),
      newPassword,
      turnstileToken,
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.message || data.error || 'Could not reset password.');
  }
  return data;
}

export async function exchangeOAuthCode(code) {
  const res = await fetch('/api/v1/auth/oauth/exchange', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code: String(code || '').trim() }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.message || data.error || 'Sign-in session expired. Please try again.');
    err.code = data.error || 'oauth_state_invalid';
    throw err;
  }
  authGeneration += 1;
  saveStoredSession({
    uid: data.uid,
    email: data.email,
    displayName: data.displayName || data.email?.split('@')[0] || '',
    emailVerified: Boolean(data.emailVerified),
    idToken: data.idToken,
    refreshToken: data.refreshToken,
  });
  notifyListeners();
  return makeUserObject(currentSession);
}

export async function startOAuthLink(provider) {
  const user = makeUserObject(currentSession);
  if (!user) throw new Error('Not signed in.');
  const idToken = await user.getIdToken();
  const res = await fetch(`/api/v1/auth/oauth/${encodeURIComponent(provider)}/link-start`, {
    method: 'POST',
    credentials: 'same-origin',
    headers: {
      Authorization: `Bearer ${idToken}`,
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.url) {
    throw new Error(data.message || data.error || 'Could not start provider connection.');
  }
  return data.url;
}

export async function unlinkOAuthProvider(provider) {
  const user = makeUserObject(currentSession);
  if (!user) throw new Error('Not signed in.');
  const idToken = await user.getIdToken();
  const res = await fetch(`/api/v1/auth/oauth/${encodeURIComponent(provider)}`, {
    method: 'DELETE',
    credentials: 'same-origin',
    headers: {
      Authorization: `Bearer ${idToken}`,
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.message || data.error || 'Could not disconnect provider.');
  }
  return data;
}

export function updateCachedDisplayName(displayName) {
  if (!currentSession) return;
  saveStoredSession({
    ...currentSession,
    displayName: String(displayName || '').trim(),
  });
  notifyListeners();
}

export function applySessionTokens(idToken, refreshToken) {
  if (!currentSession || !idToken || !refreshToken) return;
  authGeneration += 1;
  saveStoredSession({
    ...currentSession,
    idToken,
    refreshToken,
  });
  notifyListeners();
}

export async function signOutUser() {
  authGeneration += 1;
  const rt = currentSession?.refreshToken;
  saveStoredSession(null);
  notifyListeners();
  if (rt) {
    try {
      await fetch('/api/v1/auth/logout', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken: rt }),
      });
    } catch {
      // Best-effort server token revocation
    }
  }
}
