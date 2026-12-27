import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import workWorker from '../../worker/work.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SCHEMA_SQL = fs.readFileSync(path.resolve(__dirname, '../../schema.sql'), 'utf8');

function normalizeParam(value) {
  if (value === undefined) return null;
  if (typeof value === 'boolean') return value ? 1 : 0;
  return value;
}

function toPlainRow(row) {
  if (row == null) return null;
  return { ...row };
}

/**
 * Creates a real in-memory SQLite D1-compatible binding loaded with cloud/schema.sql.
 */
export function createSqliteD1() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(SCHEMA_SQL);

  function wrapStatement(sql, params = []) {
    return {
      _sql: sql,
      _params: params,
      bind(...nextParams) {
        return wrapStatement(sql, nextParams.map(normalizeParam));
      },
      async first(colName) {
        const stmt = sqlite.prepare(sql);
        const row = stmt.get(...this._params);
        if (row === undefined) return null;
        if (colName !== undefined) return row[colName] ?? null;
        return toPlainRow(row);
      },
      async all() {
        const stmt = sqlite.prepare(sql);
        const rows = stmt.all(...this._params).map(toPlainRow);
        return { success: true, results: rows, meta: { changes: 0 } };
      },
      async run() {
        const stmt = sqlite.prepare(sql);
        const res = stmt.run(...this._params);
        return {
          success: true,
          meta: {
            changes: Number(res.changes ?? 0),
            last_row_id: Number(res.lastInsertRowid ?? 0),
          },
        };
      },
    };
  }

  return {
    sqlite,
    prepare(sql) {
      return wrapStatement(sql);
    },
    async batch(statements) {
      const results = [];
      sqlite.exec('BEGIN');
      try {
        for (const st of statements) {
          const sql = st._sql;
          const isQuery = /^\s*(SELECT|PRAGMA|WITH)\b/i.test(sql);
          if (isQuery) {
            results.push(await st.all());
          } else {
            results.push(await st.run());
          }
        }
        sqlite.exec('COMMIT');
        return results;
      } catch (err) {
        sqlite.exec('ROLLBACK');
        throw err;
      }
    },
    async exec(sql) {
      sqlite.exec(sql);
      return { count: 1, duration: 0 };
    },
    close() {
      sqlite.close();
    },
  };
}

export function createTestEnv(overrides = {}) {
  const db = overrides.DB || createSqliteD1();
  const env = {
    DB: db,
    JWT_SECRET: 'test-jwt-secret-key-for-worker-coverage-0123456789abcdef',
    WORK_JWT_SECRET: 'test-work-jwt-secret-key-for-worker-coverage-abcdef0123456789',
    APP_BASE_URL: 'https://vigill.dev',
    PUBLIC_ORIGIN: 'https://vigill.dev',
    WORK_ORIGIN: 'https://work.vigill.dev',
    ADMIN_EMAILS: 'hello@vigill.dev,support@vigill.dev,rajeevchourey786@gmail.com',
    MAILBOX_SENDERS: 'Vigill <hello@vigill.dev>,Vigill Support <support@vigill.dev>',
    ENVIRONMENT: 'test',
    ...overrides,
  };
  if (!('WORK_SERVICE' in overrides)) {
    env.WORK_SERVICE = {
      fetch(reqOrUrl, init) {
        const req = reqOrUrl instanceof Request ? reqOrUrl : new Request(String(reqOrUrl), init);
        return workWorker.fetch(req, env, { waitUntil() {} });
      },
    };
  }
  return env;
}

export function createTestCtx() {
  const promises = [];
  return {
    promises,
    waitUntil(promise) {
      promises.push(Promise.resolve(promise));
    },
    passThroughOnException() {},
    async flush() {
      while (promises.length > 0) {
        const batch = promises.splice(0, promises.length);
        await Promise.allSettled(batch);
      }
    },
  };
}

export function createMockCache() {
  const store = new Map();
  return {
    store,
    async match(key) {
      const k = typeof key === 'string' ? key : key.url;
      const val = store.get(k);
      return val ? val.clone() : undefined;
    },
    async put(key, response) {
      const k = typeof key === 'string' ? key : key.url;
      store.set(k, response.clone());
    },
    async delete(key) {
      const k = typeof key === 'string' ? key : key.url;
      return store.delete(k);
    },
  };
}

export async function hmacSha256Hex(secret, message) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(message)));
  return [...sig].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function svixSign(secret, msgId, timestamp, body) {
  const rawBase64 = secret.startsWith('whsec_') ? secret.slice(6) : secret;
  const binStr = atob(rawBase64);
  const keyBytes = Uint8Array.from(binStr, (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey(
    'raw',
    keyBytes,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const payload = `${msgId}.${timestamp}.${body}`;
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(payload)));
  const b64 = btoa(String.fromCharCode(...sig));
  return {
    'svix-id': msgId,
    'svix-timestamp': String(timestamp),
    'svix-signature': `v1,${b64}`,
  };
}

export function jsonReq(url, { method = 'GET', body, headers = {} } = {}) {
  const finalHeaders = { ...headers };
  let payload;
  if (body !== undefined) {
    if (typeof body === 'string') {
      payload = body;
    } else {
      payload = JSON.stringify(body);
      if (!finalHeaders['content-type'] && !finalHeaders['Content-Type']) {
        finalHeaders['content-type'] = 'application/json';
      }
    }
  }
  return new Request(url, { method, headers: finalHeaders, body: payload });
}
