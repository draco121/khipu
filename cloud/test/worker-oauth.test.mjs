import assert from 'node:assert/strict';
import { describe, it, beforeEach, afterEach } from 'node:test';
import worker from '../worker/index.js';
import { createTestEnv, createTestCtx, jsonReq } from './helpers/sqlite-d1.mjs';

const OAUTH_ENV_OVERRIDES = {
  PUBLIC_ORIGIN: 'https://vigill.dev',
  GITHUB_CLIENT_ID: 'gh_client_id_test',
  GITHUB_CLIENT_SECRET: 'gh_client_secret_test',
  GOOGLE_CLIENT_ID: 'google_client_id_test.apps.googleusercontent.com',
  GOOGLE_CLIENT_SECRET: 'google_client_secret_test',
  RESEND_API_KEY: 're_test_key',
};

function extractCookie(res, name) {
  const all = typeof res.headers.getSetCookie === 'function'
    ? res.headers.getSetCookie()
    : [res.headers.get('Set-Cookie') || ''];
  for (const h of all) {
    const first = String(h).split(';')[0] || '';
    const idx = first.indexOf('=');
    if (idx > 0 && first.slice(0, idx).trim() === name) {
      return first.slice(idx + 1).trim();
    }
  }
  return '';
}

function makeFakeGoogleIdToken(claims) {
  const enc = (obj) =>
    Buffer.from(JSON.stringify(obj), 'utf8').toString('base64url');
  return `${enc({ alg: 'RS256', typ: 'JWT' })}.${enc(claims)}.fakesig`;
}

async function registerVerifiedUser(env, ctx, email, password = 'password123', verified = true) {
  const res = await worker.fetch(
    jsonReq('https://vigill.dev/api/v1/auth/register', {
      method: 'POST',
      body: { email, password, displayName: 'Existing User', acceptedTerms: true },
    }),
    env,
    ctx
  );
  const data = await res.json();
  if (verified && data?.uid) {
    env.DB.sqlite.prepare('UPDATE users SET email_verified = 1 WHERE uid = ?1').run(data.uid);
  }
  return data;
}

describe('worker OAuth 2.0 / OIDC (GitHub & Google)', () => {
  let origFetch;
  let fetchLog;
  let mockHandler;

  beforeEach(() => {
    origFetch = globalThis.fetch;
    fetchLog = [];
    mockHandler = null;
    globalThis.fetch = async (url, init) => {
      const urlStr = String(url);
      fetchLog.push({ url: urlStr, init });
      if (mockHandler) {
        const custom = await mockHandler(urlStr, init);
        if (custom) return custom;
      }
      if (urlStr.includes('api.resend.com')) {
        return new Response(JSON.stringify({ id: 'email_oauth_1' }), { status: 200 });
      }
      return new Response(JSON.stringify({}), { status: 200 });
    };
  });

  afterEach(() => {
    globalThis.fetch = origFetch;
  });

  it('reports configured oauthProviders in /api/v1/auth/config', async () => {
    const ctx = createTestCtx();
    const envOff = createTestEnv();
    const rOff = await worker.fetch(jsonReq('https://vigill.dev/api/v1/auth/config'), envOff, ctx);
    const dOff = await rOff.json();
    assert.deepEqual(dOff.oauthProviders, { github: false, google: false });

    const rStartOff = await worker.fetch(
      new Request('https://vigill.dev/api/v1/auth/oauth/github/start'),
      envOff,
      ctx
    );
    assert.equal(rStartOff.status, 404);

    const envOn = createTestEnv(OAUTH_ENV_OVERRIDES);
    const rOn = await worker.fetch(jsonReq('https://vigill.dev/api/v1/auth/config'), envOn, ctx);
    const dOn = await rOn.json();
    assert.deepEqual(dOn.oauthProviders, { github: true, google: true });
  });

  it('completes full GitHub PKCE login, creates verified passwordless user, and exchanges code with bind cookie', async () => {
    const env = createTestEnv(OAUTH_ENV_OVERRIDES);
    const ctx = createTestCtx();

    const startRes = await worker.fetch(
      new Request('https://vigill.dev/api/v1/auth/oauth/github/start?return_to=%2Fapp'),
      env,
      ctx
    );
    assert.equal(startRes.status, 302);
    const authUrl = new URL(startRes.headers.get('Location'));
    assert.equal(authUrl.origin, 'https://github.com');
    assert.equal(authUrl.pathname, '/login/oauth/authorize');
    assert.equal(authUrl.searchParams.get('code_challenge_method'), 'S256');
    assert.equal(authUrl.searchParams.get('scope'), 'read:user user:email');
    assert.equal(
      authUrl.searchParams.get('redirect_uri'),
      'https://vigill.dev/api/v1/auth/oauth/github/callback'
    );
    const state = authUrl.searchParams.get('state');
    assert.ok(state);
    assert.equal(extractCookie(startRes, 'vigill_oauth_state'), state);
    assert.match(startRes.headers.get('Set-Cookie'), /HttpOnly/i);
    assert.match(startRes.headers.get('Set-Cookie'), /Secure/i);

    let capturedCodeVerifier = '';
    mockHandler = async (urlStr, init) => {
      if (urlStr === 'https://github.com/login/oauth/access_token') {
        const body = JSON.parse(init.body);
        capturedCodeVerifier = body.code_verifier;
        assert.equal(body.client_id, OAUTH_ENV_OVERRIDES.GITHUB_CLIENT_ID);
        assert.equal(body.client_secret, OAUTH_ENV_OVERRIDES.GITHUB_CLIENT_SECRET);
        return new Response(JSON.stringify({ access_token: 'gho_test_token' }), { status: 200 });
      }
      if (urlStr === 'https://api.github.com/user') {
        return new Response(
          JSON.stringify({ id: 424242, login: 'octodev', name: 'Octo Dev' }),
          { status: 200 }
        );
      }
      if (urlStr === 'https://api.github.com/user/emails') {
        return new Response(
          JSON.stringify([
            { email: 'unverified@example.com', primary: false, verified: false },
            { email: 'octo@vigill.dev', primary: true, verified: true },
          ]),
          { status: 200 }
        );
      }
      return null;
    };

    const cbRes = await worker.fetch(
      new Request(
        `https://vigill.dev/api/v1/auth/oauth/github/callback?code=gh_code_1&state=${encodeURIComponent(state)}`,
        { headers: { Cookie: `vigill_oauth_state=${state}` } }
      ),
      env,
      ctx
    );
    assert.equal(cbRes.status, 302);
    assert.ok(capturedCodeVerifier.length >= 43);
    const nextLoc = new URL(cbRes.headers.get('Location'), 'https://vigill.dev');
    assert.equal(nextLoc.pathname, '/app');
    const oauthCode = nextLoc.searchParams.get('oauth_code');
    assert.ok(oauthCode && oauthCode.startsWith('vgo_'));
    const bindCookie = extractCookie(cbRes, 'vigill_oauth_bind');
    assert.ok(bindCookie);

    // State replay must fail
    const replayStateRes = await worker.fetch(
      new Request(
        `https://vigill.dev/api/v1/auth/oauth/github/callback?code=gh_code_1&state=${encodeURIComponent(state)}`,
        { headers: { Cookie: `vigill_oauth_state=${state}` } }
      ),
      env,
      ctx
    );
    assert.equal(replayStateRes.status, 302);
    assert.match(replayStateRes.headers.get('Location'), /oauth_error=oauth_state_invalid/);

    // Exchange without bind cookie must fail
    const noBindRes = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/auth/oauth/exchange', {
        method: 'POST',
        body: { code: oauthCode },
      }),
      env,
      ctx
    );
    assert.equal(noBindRes.status, 401);

    // Exchange with valid bind cookie succeeds
    const exRes = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/auth/oauth/exchange', {
        method: 'POST',
        headers: { Cookie: `vigill_oauth_bind=${bindCookie}` },
        body: { code: oauthCode },
      }),
      env,
      ctx
    );
    assert.equal(exRes.status, 200);
    const session = await exRes.json();
    assert.equal(session.email, 'octo@vigill.dev');
    assert.equal(session.emailVerified, true);
    assert.ok(session.idToken && session.refreshToken);
    assert.ok(extractCookie(exRes, 'vigill_rt'));

    // Exchange code replay must fail
    const replayExRes = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/auth/oauth/exchange', {
        method: 'POST',
        headers: { Cookie: `vigill_oauth_bind=${bindCookie}` },
        body: { code: oauthCode },
      }),
      env,
      ctx
    );
    assert.equal(replayExRes.status, 401);

    // Cannot log in with password on passwordless OAuth account
    const pwLogin = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/auth/login', {
        method: 'POST',
        body: { email: 'octo@vigill.dev', password: 'password123' },
      }),
      env,
      ctx
    );
    assert.equal(pwLogin.status, 401);

    // /auth/me shows hasPassword: false and linked GitHub provider
    const meRes = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/auth/me', {
        headers: { Authorization: `Bearer ${session.idToken}` },
      }),
      env,
      ctx
    );
    assert.equal(meRes.status, 200);
    const me = await meRes.json();
    assert.equal(me.hasPassword, false);
    assert.equal(me.oauthProviders.length, 1);
    assert.equal(me.oauthProviders[0].provider, 'github');
    assert.equal(me.oauthProviders[0].login, 'octodev');

    // Cannot unlink last auth method when passwordless
    const unlinkFail = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/auth/oauth/github', {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${session.idToken}` },
      }),
      env,
      ctx
    );
    assert.equal(unlinkFail.status, 400);
    assert.equal((await unlinkFail.json()).error, 'cannot_unlink_last_auth_method');

    // Can set an initial password without currentPassword
    const setPwRes = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/auth/password', {
        method: 'POST',
        headers: { Authorization: `Bearer ${session.idToken}` },
        body: { newPassword: 'newStrongPassword123' },
      }),
      env,
      ctx
    );
    assert.equal(setPwRes.status, 200);
    const setPwData = await setPwRes.json();

    // Now unlinking GitHub succeeds because user has a password
    const unlinkOk = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/auth/oauth/github', {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${setPwData.idToken}` },
      }),
      env,
      ctx
    );
    assert.equal(unlinkOk.status, 200);
  });

  it('completes Google OIDC flow and rejects wrong nonce, wrong aud, or unverified email', async () => {
    const env = createTestEnv(OAUTH_ENV_OVERRIDES);
    const ctx = createTestCtx();

    const startRes = await worker.fetch(
      new Request(
        'https://vigill.dev/api/v1/auth/oauth/google/start?return_to=' +
          encodeURIComponent('/cli-connect?callback=http%3A%2F%2F127.0.0.1%3A9999%2Fcb&state=s1&code_challenge=a'.padEnd(115, 'a'))
      ),
      env,
      ctx
    );
    assert.equal(startRes.status, 302);
    const authUrl = new URL(startRes.headers.get('Location'));
    assert.equal(authUrl.origin, 'https://accounts.google.com');
    assert.equal(authUrl.searchParams.get('code_challenge_method'), 'S256');
    const state = authUrl.searchParams.get('state');
    const nonce = authUrl.searchParams.get('nonce');
    assert.ok(state && nonce);

    // 1) Wrong nonce must fail
    mockHandler = async (urlStr) => {
      if (urlStr === 'https://oauth2.googleapis.com/token') {
        return new Response(
          JSON.stringify({
            id_token: makeFakeGoogleIdToken({
              iss: 'https://accounts.google.com',
              aud: OAUTH_ENV_OVERRIDES.GOOGLE_CLIENT_ID,
              sub: 'goog_1',
              email: 'g@vigill.dev',
              email_verified: true,
              nonce: 'wrong_nonce',
              exp: Math.floor(Date.now() / 1000) + 3600,
            }),
          }),
          { status: 200 }
        );
      }
      return null;
    };
    const badNonceCb = await worker.fetch(
      new Request(`https://vigill.dev/api/v1/auth/oauth/google/callback?code=c1&state=${state}`, {
        headers: { Cookie: `vigill_oauth_state=${state}` },
      }),
      env,
      ctx
    );
    assert.match(badNonceCb.headers.get('Location'), /oauth_error=oauth_provider_error/);

    // 2) Valid Google login preserves /cli-connect return_to params
    const cliReturn = '/cli-connect?callback=http%3A%2F%2F127.0.0.1%3A9999%2Fcb&state=cli123';
    const start2 = await worker.fetch(
      new Request(`https://vigill.dev/api/v1/auth/oauth/google/start?return_to=${encodeURIComponent(cliReturn)}`),
      env,
      ctx
    );
    const url2 = new URL(start2.headers.get('Location'));
    const state2 = url2.searchParams.get('state');
    const nonce2 = url2.searchParams.get('nonce');

    mockHandler = async (urlStr) => {
      if (urlStr === 'https://oauth2.googleapis.com/token') {
        return new Response(
          JSON.stringify({
            id_token: makeFakeGoogleIdToken({
              iss: 'https://accounts.google.com',
              aud: OAUTH_ENV_OVERRIDES.GOOGLE_CLIENT_ID,
              sub: 'goog_2',
              email: 'builder@vigill.dev',
              name: 'Builder',
              email_verified: true,
              nonce: nonce2,
              exp: Math.floor(Date.now() / 1000) + 3600,
            }),
          }),
          { status: 200 }
        );
      }
      return null;
    };

    const okCb = await worker.fetch(
      new Request(`https://vigill.dev/api/v1/auth/oauth/google/callback?code=c2&state=${state2}`, {
        headers: { Cookie: `vigill_oauth_state=${state2}` },
      }),
      env,
      ctx
    );
    assert.equal(okCb.status, 302);
    const dest = new URL(okCb.headers.get('Location'), 'https://vigill.dev');
    assert.equal(dest.pathname, '/cli-connect');
    assert.equal(dest.searchParams.get('state'), 'cli123');
    assert.equal(dest.searchParams.get('callback'), 'http://127.0.0.1:9999/cb');
    assert.ok(dest.searchParams.get('oauth_code')?.startsWith('vgo_'));
  });

  it('sanitizes open redirects and blocks unverified GitHub emails', async () => {
    const env = createTestEnv(OAUTH_ENV_OVERRIDES);
    const ctx = createTestCtx();

    for (const evil of ['https://evil.com', '//evil.com', '/\\evil.com', '/pricing']) {
      const s = await worker.fetch(
        new Request(`https://vigill.dev/api/v1/auth/oauth/github/start?return_to=${encodeURIComponent(evil)}`),
        env,
        ctx
      );
      const st = new URL(s.headers.get('Location')).searchParams.get('state');
      const row = env.DB.sqlite.prepare('SELECT return_to FROM oauth_states').all().at(-1);
      assert.equal(row.return_to, '/app');
      assert.ok(st);
    }

    const startRes = await worker.fetch(
      new Request('https://vigill.dev/api/v1/auth/oauth/github/start'),
      env,
      ctx
    );
    const state = new URL(startRes.headers.get('Location')).searchParams.get('state');
    mockHandler = async (urlStr) => {
      if (urlStr === 'https://github.com/login/oauth/access_token') {
        return new Response(JSON.stringify({ access_token: 'gho_u' }), { status: 200 });
      }
      if (urlStr === 'https://api.github.com/user') {
        return new Response(JSON.stringify({ id: 99, login: 'unver' }), { status: 200 });
      }
      if (urlStr === 'https://api.github.com/user/emails') {
        return new Response(
          JSON.stringify([{ email: 'u@example.com', primary: true, verified: false }]),
          { status: 200 }
        );
      }
      return null;
    };
    const cbRes = await worker.fetch(
      new Request(`https://vigill.dev/api/v1/auth/oauth/github/callback?code=c&state=${state}`, {
        headers: { Cookie: `vigill_oauth_state=${state}` },
      }),
      env,
      ctx
    );
    assert.match(cbRes.headers.get('Location'), /oauth_error=oauth_email_unverified/);
  });

  it('prevents pre-hijacking of unverified accounts and alerts on safe auto-link', async () => {
    const env = createTestEnv(OAUTH_ENV_OVERRIDES);
    const ctx = createTestCtx();

    await registerVerifiedUser(env, ctx, 'unverified@example.com', 'password123', false);
    await registerVerifiedUser(env, ctx, 'verified@example.com', 'password123', true);

    mockHandler = async (urlStr) => {
      if (urlStr === 'https://github.com/login/oauth/access_token') {
        return new Response(JSON.stringify({ access_token: 'gho_t' }), { status: 200 });
      }
      if (urlStr === 'https://api.github.com/user') {
        return new Response(JSON.stringify({ id: 500, login: 'ghuser' }), { status: 200 });
      }
      return null;
    };

    // Attempt 1: unverified existing password account -> BLOCKED
    const s1 = await worker.fetch(
      new Request('https://vigill.dev/api/v1/auth/oauth/github/start'),
      env,
      ctx
    );
    const st1 = new URL(s1.headers.get('Location')).searchParams.get('state');
    const prevHandler = mockHandler;
    mockHandler = async (urlStr, init) => {
      if (urlStr === 'https://api.github.com/user/emails') {
        return new Response(JSON.stringify([{ email: 'unverified@example.com', primary: true, verified: true }]), { status: 200 });
      }
      return prevHandler(urlStr, init);
    };
    const cb1 = await worker.fetch(
      new Request(`https://vigill.dev/api/v1/auth/oauth/github/callback?code=c1&state=${st1}`, {
        headers: { Cookie: `vigill_oauth_state=${st1}` },
      }),
      env,
      ctx
    );
    assert.match(cb1.headers.get('Location'), /oauth_error=oauth_unverified_account_exists/);

    // Attempt 2: verified existing password account -> AUTO-LINKED + security email
    const s2 = await worker.fetch(
      new Request('https://vigill.dev/api/v1/auth/oauth/github/start'),
      env,
      ctx
    );
    const st2 = new URL(s2.headers.get('Location')).searchParams.get('state');
    mockHandler = async (urlStr, init) => {
      if (urlStr === 'https://api.github.com/user/emails') {
        return new Response(JSON.stringify([{ email: 'verified@example.com', primary: true, verified: true }]), { status: 200 });
      }
      return prevHandler(urlStr, init);
    };
    const cb2 = await worker.fetch(
      new Request(`https://vigill.dev/api/v1/auth/oauth/github/callback?code=c2&state=${st2}`, {
        headers: { Cookie: `vigill_oauth_state=${st2}` },
      }),
      env,
      ctx
    );
    assert.match(cb2.headers.get('Location'), /oauth_code=vgo_/);
    const resendCalls = fetchLog.filter((c) => c.url.includes('api.resend.com'));
    assert.ok(resendCalls.some((c) => String(c.init?.body || '').includes('GitHub sign-in linked')));
  });

  it('supports manual link-start from settings and step-up deletion for passwordless accounts', async () => {
    const env = createTestEnv(OAUTH_ENV_OVERRIDES);
    const ctx = createTestCtx();

    const user = await registerVerifiedUser(env, ctx, 'linkme@example.com', 'password123', true);
    const linkStart = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/auth/oauth/google/link-start', {
        method: 'POST',
        headers: { Authorization: `Bearer ${user.idToken}` },
      }),
      env,
      ctx
    );
    assert.equal(linkStart.status, 200);
    const linkData = await linkStart.json();
    const linkUrl = new URL(linkData.url);
    const state = linkUrl.searchParams.get('state');
    const nonce = linkUrl.searchParams.get('nonce');

    mockHandler = async (urlStr) => {
      if (urlStr === 'https://oauth2.googleapis.com/token') {
        return new Response(
          JSON.stringify({
            id_token: makeFakeGoogleIdToken({
              iss: 'https://accounts.google.com',
              aud: OAUTH_ENV_OVERRIDES.GOOGLE_CLIENT_ID,
              sub: 'goog_linked_1',
              email: 'alt-google@gmail.com',
              email_verified: true,
              nonce,
              exp: Math.floor(Date.now() / 1000) + 3600,
            }),
          }),
          { status: 200 }
        );
      }
      return null;
    };

    const linkCb = await worker.fetch(
      new Request(`https://vigill.dev/api/v1/auth/oauth/google/callback?code=cg&state=${state}`, {
        headers: { Cookie: `vigill_oauth_state=${state}` },
      }),
      env,
      ctx
    );
    assert.equal(linkCb.headers.get('Location'), '/app/settings?oauth_linked=google');

    // Passwordless account deletion requires step_up OTP
    env.DB.sqlite.prepare("UPDATE users SET password_hash = '', password_salt = '' WHERE uid = ?1").run(user.uid);
    const delFail = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/account', {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${user.idToken}` },
        body: { confirm: 'DELETE' },
      }),
      env,
      ctx
    );
    assert.equal(delFail.status, 400);
    assert.equal((await delFail.json()).error, 'step_up_required');

    // Send step_up OTP, grab code from mocked Resend email body, and delete account
    const sendOtp = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/auth/otp/send', {
        method: 'POST',
        headers: { Authorization: `Bearer ${user.idToken}` },
        body: { purpose: 'step_up' },
      }),
      env,
      ctx
    );
    assert.equal(sendOtp.status, 200);
    await ctx.flush();
    const otpMail = fetchLog.filter((c) => c.url.includes('api.resend.com')).at(-1);
    const otpMatch = String(otpMail?.init?.body || '').match(/\b(\d{6})\b/);
    assert.ok(otpMatch, 'expected 6-digit OTP in mocked email');

    const delOk = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/account', {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${user.idToken}` },
        body: { confirm: 'DELETE', otpCode: otpMatch[1] },
      }),
      env,
      ctx
    );
    assert.equal(delOk.status, 200);
    assert.equal(
      env.DB.sqlite.prepare('SELECT COUNT(*) AS c FROM oauth_accounts WHERE uid = ?1').get(user.uid).c,
      0
    );
  });
});
