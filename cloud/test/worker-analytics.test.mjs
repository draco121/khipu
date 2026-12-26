import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import worker from '../worker/index.js';
import { createTestEnv, createTestCtx, jsonReq, svixSign } from './helpers/sqlite-d1.mjs';

async function register(env, ctx, email) {
  const res = await worker.fetch(
    jsonReq('https://vigill.dev/api/v1/auth/register', {
      method: 'POST',
      body: { email, password: 'password123', acceptedTerms: true },
    }),
    env,
    ctx
  );
  const data = await res.json();
  env.DB.sqlite.prepare('UPDATE users SET email_verified = 1 WHERE uid = ?1').run(data.uid);
  return { ...data, auth: { Authorization: `Bearer ${data.idToken}` } };
}

async function ingest(env, ctx, eventName, sessionId, path, meta = {}) {
  return worker.fetch(
    jsonReq('https://vigill.dev/api/v1/analytics/event', {
      method: 'POST',
      body: { eventName, sessionId, path, meta },
    }),
    env,
    ctx
  );
}

describe('worker first-party UX analytics & owner-only dashboard API', () => {
  it('accepts UX events, rejects unknown events, and restricts /api/v1/admin/analytics to admins', async () => {
    const env = createTestEnv({ INBOUND_FORWARD_TO: 'owner@vigill.example' });
    const ctx = createTestCtx();

    // Unauthenticated rejected with 401
    const unauth = await worker.fetch(new Request('https://vigill.dev/api/v1/admin/analytics'), env, ctx);
    assert.equal(unauth.status, 401);

    // Unknown event rejected
    const badEv = await ingest(env, ctx, 'not_a_real_event', 's1', '/');
    assert.equal(badEv.status, 400);

    // Valid UX & funnel events ingested cleanly
    const events = [
      ['page_view', 's1', '/', { vp: 'mobile', utm_source: 'instagram', utm_medium: 'reel', utm_campaign: 'launch-30d', utm_content: 'reel-01' }],
      ['scroll_depth', 's1', '/', { vp: 'mobile', pct: 75, utm_source: 'instagram', utm_medium: 'reel', utm_campaign: 'launch-30d', utm_content: 'reel-01' }],
      ['time_on_page', 's1', '/', { vp: 'mobile', seconds: 42 }],
      ['page_view', 's1', '/benchmarks', { vp: 'mobile' }],
      ['install_copied', 's1', '/', { vp: 'mobile', utm_source: 'instagram', utm_medium: 'reel', utm_campaign: 'launch-30d', utm_content: 'reel-01' }],
      ['blog_read', 's2', '/blog/building-vigill-from-context-rot-to-one-memory', { vp: 'desktop', slug: 'building-vigill-from-context-rot-to-one-memory' }],
      ['rage_click', 's2', '/pricing', { vp: 'desktop', tag: 'div', label: 'Pro card' }],
      ['dead_click', 's2', '/pricing', { vp: 'desktop', tag: 'span', label: 'Badge' }],
      ['ux_error', 's2', '/docs', { vp: 'desktop', message: 'Network timeout' }],
      ['web_vital', 's1', '/', { vp: 'mobile', metric: 'LCP', value: 1850 }],
      ['web_vital', 's2', '/', { vp: 'desktop', metric: 'CLS', value: 0.02 }],
    ];
    for (const [ev, sid, p, meta] of events) {
      const r = await ingest(env, ctx, ev, sid, p, meta);
      assert.equal(r.status, 202, `Expected 202 for ${ev}`);
    }
    await ctx.flush();

    // Non-admin user gets 403 and isAdmin=false on /workspace
    const regular = await register(env, ctx, 'dev@other.example');
    const regWs = await (await worker.fetch(new Request('https://vigill.dev/api/v1/workspace', { headers: regular.auth }), env, ctx)).json();
    assert.equal(regWs.account.isAdmin, false);
    const forbidden = await worker.fetch(new Request('https://vigill.dev/api/v1/admin/analytics', { headers: regular.auth }), env, ctx);
    assert.equal(forbidden.status, 403);

    // Owner user gets isAdmin=true and full aggregated analytics
    const owner = await register(env, ctx, 'owner@vigill.example');
    const ownerWs = await (await worker.fetch(new Request('https://vigill.dev/api/v1/workspace', { headers: owner.auth }), env, ctx)).json();
    assert.equal(ownerWs.account.isAdmin, true);

    const dashRes = await worker.fetch(new Request('https://vigill.dev/api/v1/admin/analytics?days=7', { headers: owner.auth }), env, ctx);
    assert.equal(dashRes.status, 200);
    const dash = await dashRes.json();

    assert.equal(dash.windowDays, 7);
    assert.equal(dash.summary.uniqueSessions, 2);
    assert.equal(dash.summary.pageViews, 2);
    assert.equal(dash.summary.installCopies, 1);
    assert.equal(dash.summary.avgTimeOnPageSec, 42);
    assert.equal(dash.devices.mobile, 1);
    assert.equal(dash.devices.desktop, 1);
    assert.equal(dash.uxFriction.rageClicks[0].label, 'Pro card');
    assert.equal(dash.uxFriction.deadClicks[0].label, 'Badge');
    assert.equal(dash.uxFriction.jsErrors[0].message, 'Network timeout');
    assert.equal(dash.webVitals.LCP.p75, 1850);
    assert.equal(dash.webVitals.CLS.p75, 0.02);
    assert.equal(dash.utmCampaigns[0].source, 'instagram');
    assert.equal(dash.utmCampaigns[0].installs, 1);
    assert.equal(dash.funnel.find((f) => f.key === 'landing').sessions, 1);
    assert.equal(dash.funnel.find((f) => f.key === 'explored').sessions, 2);
    assert.equal(dash.funnel.find((f) => f.key === 'install').sessions, 1);
  });

  it('unions ANALYTICS_ADMIN_EMAILS and INBOUND_FORWARD_TO and handles quoted/display-name formats', async () => {
    const env = createTestEnv({
      INBOUND_FORWARD_TO: '"Owner <owner@vigill.example>"',
      ANALYTICS_ADMIN_EMAILS: 'hello@vigill.dev',
    });
    const ctx = createTestCtx();

    const forwardOwner = await register(env, ctx, 'owner@vigill.example');
    const vigillAdmin = await register(env, ctx, 'hello@vigill.dev');
    const regular = await register(env, ctx, 'dev@other.example');

    const ownerWs = await (await worker.fetch(new Request('https://vigill.dev/api/v1/workspace', { headers: forwardOwner.auth }), env, ctx)).json();
    assert.equal(ownerWs.account.isAdmin, true);
    const ownerDash = await worker.fetch(new Request('https://vigill.dev/api/v1/admin/analytics?days=7', { headers: forwardOwner.auth }), env, ctx);
    assert.equal(ownerDash.status, 200);

    const vigillWs = await (await worker.fetch(new Request('https://vigill.dev/api/v1/workspace', { headers: vigillAdmin.auth }), env, ctx)).json();
    assert.equal(vigillWs.account.isAdmin, true);
    const vigillDash = await worker.fetch(new Request('https://vigill.dev/api/v1/admin/analytics?days=7', { headers: vigillAdmin.auth }), env, ctx);
    assert.equal(vigillDash.status, 200);

    const regWs = await (await worker.fetch(new Request('https://vigill.dev/api/v1/workspace', { headers: regular.auth }), env, ctx)).json();
    assert.equal(regWs.account.isAdmin, false);
    const regDash = await worker.fetch(new Request('https://vigill.dev/api/v1/admin/analytics?days=7', { headers: regular.auth }), env, ctx);
    assert.equal(regDash.status, 403);
  });

  it('tracks signups, logins, failed logins, email logs, Resend delivery webhooks, inquiries, and template previews in /api/v1/admin/portal', async () => {
    const whSecret = 'whsec_' + Buffer.from('0123456789abcdef0123456789abcdef').toString('base64');
    const env = createTestEnv({
      ANALYTICS_ADMIN_EMAILS: 'hello@vigill.dev',
      INBOUND_FORWARD_TO: 'founder@external.example',
      RESEND_WEBHOOK_SECRET: whSecret,
    });
    const ctx = createTestCtx();

    // Unauthenticated & non-admin blocked from /api/v1/admin/portal
    assert.equal(
      (await worker.fetch(new Request('https://vigill.dev/api/v1/admin/portal'), env, ctx)).status,
      401
    );
    const member = await register(env, ctx, 'member@acme.example');
    await ctx.flush();
    assert.equal(
      (await worker.fetch(new Request('https://vigill.dev/api/v1/admin/portal', { headers: member.auth }), env, ctx)).status,
      403
    );

    // Trigger a failed login + a successful login + a support inquiry
    const badLogin = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/auth/login', {
        method: 'POST',
        body: { email: 'member@acme.example', password: 'wrongpassword' },
      }),
      env,
      ctx
    );
    assert.equal(badLogin.status, 401);

    const goodLogin = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/auth/login', {
        method: 'POST',
        body: { email: 'member@acme.example', password: 'password123' },
      }),
      env,
      ctx
    );
    assert.equal(goodLogin.status, 200);

    const contactRes = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/api-not-found').url &&
        jsonReq('https://vigill.dev/api/v1/contact', {
          method: 'POST',
          body: {
            name: 'Grace Hopper',
            email: 'grace@navy.example',
            teamSize: '6-20',
            topic: 'support',
            message: 'Testing support inquiry capture in admin portal.',
          },
        }),
      env,
      ctx
    );
    assert.equal(contactRes.status, 201);
    const contactJson = await contactRes.json();
    await ctx.flush();

    // Register admin user
    const admin = await register(env, ctx, 'hello@vigill.dev');
    await ctx.flush();

    // Seed a sent email row and verify Resend delivery webhook updates its status to delivered
    env.DB.sqlite
      .prepare(
        `INSERT INTO email_logs
         (id, resend_id, direction, category, recipient, sender, subject, uid, status, http_status, error_detail, last_event_at, created_at)
         VALUES ('eml_test1', 're_msg_123', 'outbound', 'otp_verify', 'member@acme.example', 'Vigill <hello@vigill.dev>', 'Your Vigill verification code', '', 'sent', 200, '', ?1, ?1)`
      )
      .run(new Date().toISOString());

    const tsSec = Math.floor(Date.now() / 1000);
    const whBody = JSON.stringify({
      type: 'email.delivered',
      data: { email_id: 're_msg_123' },
    });
    const whHeaders = await svixSign(whSecret, 'msg_deliv_1', tsSec, whBody);
    const whRes = await worker.fetch(
      new Request('https://vigill.dev/api/v1/webhooks/resend', {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...whHeaders },
        body: whBody,
      }),
      env,
      ctx
    );
    assert.equal(whRes.status, 200);
    const whJson = await whRes.json();
    assert.equal(whJson.reason, 'updated_delivered');

    // Fetch full Admin Portal payload
    const portalRes = await worker.fetch(
      new Request('https://vigill.dev/api/v1/admin/portal?days=7', { headers: admin.auth }),
      env,
      ctx
    );
    assert.equal(portalRes.status, 200);
    const portal = await portalRes.json();

    assert.equal(portal.kpis.totalUsers, 2);
    assert.equal(portal.kpis.successfulLogins, 1);
    assert.equal(portal.kpis.failedLogins, 1);
    assert.ok(portal.kpis.emails.delivered >= 1);
    assert.ok(portal.kpis.emails.skipped >= 2); // welcome + otp skipped when RESEND_API_KEY unset in test env
    assert.equal(portal.emailTemplates.length, 14);
    assert.match(portal.emailTemplates[0].html, /Plus Jakarta Sans/);
    assert.match(portal.emailTemplates[0].html, /#fafaf9/);

    const actions = portal.interactions.map((i) => i.action);
    assert.ok(actions.includes('signup_email'));
    assert.ok(actions.includes('login_email'));
    assert.ok(actions.includes('login_failed'));
    assert.ok(actions.includes('contact_submitted'));

    // Update inquiry status via PATCH /api/v1/admin/inquiries/:id
    const patchInq = await worker.fetch(
      jsonReq(`https://vigill.dev/api/v1/admin/inquiries/${contactJson.inquiryId}`, {
        method: 'PATCH',
        headers: admin.auth,
        body: { status: 'replied' },
      }),
      env,
      ctx
    );
    assert.equal(patchInq.status, 200);

    // Without RESEND_API_KEY, email-test returns 503 skipped cleanly
    const testMailRes = await worker.fetch(
      jsonReq('https://vigill.dev/api/v1/admin/email-test', {
        method: 'POST',
        headers: admin.auth,
        body: { templateId: 'welcome' },
      }),
      env,
      ctx
    );
    assert.equal(testMailRes.status, 503);
  });
});
