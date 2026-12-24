// Local Companion Loopback Bridge client (strictly 127.0.0.1, zero plaintext leaves the machine).

const STORAGE_KEY = 'vigill_local_bridge_v1';
const LEGACY_STORAGE_KEY = 'khipu_local_bridge_v1';
export const DEFAULT_BRIDGE_PORT = 7420;
const BRIDGE_TIMEOUT_MS = 10000;

function normalizePort(value) {
  const n = Number(value);
  if (Number.isInteger(n) && n >= 1024 && n <= 65535) return n;
  return DEFAULT_BRIDGE_PORT;
}

export function getStoredBridge() {
  try {
    const raw =
      window.sessionStorage.getItem(STORAGE_KEY) ||
      window.sessionStorage.getItem(LEGACY_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || !parsed.token) return null;
    const port = normalizePort(parsed.port);
    return { port, token: String(parsed.token) };
  } catch {
    return null;
  }
}

export function saveStoredBridge(creds) {
  try {
    if (creds && creds.token) {
      window.sessionStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          port: normalizePort(creds.port),
          token: String(creds.token).trim(),
        })
      );
      window.sessionStorage.removeItem(LEGACY_STORAGE_KEY);
    } else {
      window.sessionStorage.removeItem(STORAGE_KEY);
      window.sessionStorage.removeItem(LEGACY_STORAGE_KEY);
    }
  } catch {
    // Ignore storage errors in restricted frames
  }
}

export function clearStoredBridge() {
  saveStoredBridge(null);
}

/**
 * Extracts `#bridge_token=...&bridge_port=...` from the URL hash fragment (never query string)
 * and strips it immediately so the token never lingers in browser history.
 */
export function consumeBridgeHashParams() {
  const hash = window.location.hash || '';
  if (!hash.includes('bridge_token=')) return null;
  const params = new URLSearchParams(hash.replace(/^#/, ''));
  const token = (params.get('bridge_token') || '').trim();
  const port = normalizePort(params.get('bridge_port'));
  if (!token) return null;
  saveStoredBridge({ port, token });
  params.delete('bridge_token');
  params.delete('bridge_port');
  const rest = params.toString();
  const cleanUrl = `${window.location.pathname}${window.location.search}${rest ? `#${rest}` : ''}`;
  window.history.replaceState({}, '', cleanUrl);
  return { port, token };
}

export async function probeBridge(port = DEFAULT_BRIDGE_PORT) {
  const safePort = normalizePort(port);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 1800);
  try {
    const res = await fetch(`http://127.0.0.1:${safePort}/local/v1/health`, {
      method: 'GET',
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const data = await res.json();
    if (!data?.ok) return null;
    return data;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function bridgeFetch(path, options = {}, overrideCreds = null) {
  const creds = overrideCreds || getStoredBridge();
  if (!creds?.token) {
    throw new Error('Local bridge is locked. Unlock it with your local token first.');
  }
  const port = normalizePort(creds.port);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), BRIDGE_TIMEOUT_MS);
  try {
    const res = await fetch(`http://127.0.0.1:${port}${path}`, {
      ...options,
      signal: controller.signal,
      headers: {
        Authorization: `Bearer ${creds.token}`,
        ...(options.body ? { 'Content-Type': 'application/json' } : {}),
        ...(options.headers || {}),
      },
    });
    const data = await res.json().catch(() => ({}));
    if (res.status === 401) {
      if (!overrideCreds) clearStoredBridge();
      throw new Error('Invalid local bridge token. Run vigill ui --print-token and retry.');
    }
    if (!res.ok) {
      throw new Error(data.error || data.message || `Local bridge error (HTTP ${res.status}).`);
    }
    return data;
  } catch (err) {
    if (err?.name === 'AbortError') {
      throw new Error('Local bridge request timed out. Check that vigill ui is running.');
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

export function fetchBridgeOverview(creds = null) {
  return bridgeFetch('/local/v1/overview', {}, creds);
}

export function searchBridgeMemories({ q = '', kind = 'all', label = 'all', status = 'active', temp = '', limit = 80 } = {}) {
  const params = new URLSearchParams();
  if (q.trim()) params.set('q', q.trim());
  if (kind && kind !== 'all') params.set('kind', kind);
  if (label && label !== 'all') params.set('label', label);
  const effectiveStatus = temp || status;
  if (effectiveStatus && effectiveStatus !== 'all') params.set('status', effectiveStatus);
  params.set('limit', String(limit));
  return bridgeFetch(`/local/v1/memories?${params.toString()}`);
}

export function inspectBridgeMemory(id) {
  return bridgeFetch(`/local/v1/memories/${encodeURIComponent(id)}`);
}

export function forgetBridgeMemory(id) {
  return bridgeFetch(`/local/v1/memories/${encodeURIComponent(id)}/forget`, { method: 'POST' });
}

export function pinBridgeMemory(id) {
  return bridgeFetch(`/local/v1/memories/${encodeURIComponent(id)}/pin`, { method: 'POST' });
}

export function fetchBridgeWorkstreams() {
  return bridgeFetch('/local/v1/workstreams');
}

export function compileBridgeHandoff(profile = 'plain', query = '') {
  return bridgeFetch('/local/v1/handoff', {
    method: 'POST',
    body: JSON.stringify({ profile, query }),
  });
}

export function fetchBridgeDeadEnds() {
  return bridgeFetch('/local/v1/dead-ends');
}

export function fetchBridgeConstitution() {
  return bridgeFetch('/local/v1/constitution');
}

export function triggerBridgeSync() {
  return bridgeFetch('/local/v1/sync', { method: 'POST' });
}

export function triggerBridgeDream(options = {}) {
  return bridgeFetch('/local/v1/dream', {
    method: 'POST',
    body: JSON.stringify(options),
  });
}
