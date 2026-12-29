import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { afterEach, beforeEach, describe, it } from 'node:test';
import mainWorker from '../worker/index.js';
import workWorker from '../worker/work.js';
import { createTestEnv, createTestCtx, jsonReq, svixSign } from './helpers/sqlite-d1.mjs';

// Company addresses cannot sign up publicly, so register under another address and rename the row.
async function registerMainUser(env, ctx, email) {
  const signupEmail = email.replace('@vigill.dev', '@operator.example.com');
  const res = await mainWorker.fetch(
    jsonReq('https://vigill.dev/api/v1/auth/register', {
      method: 'POST',
      body: { email: signupEmail, password: 'password123', acceptedTerms: true },
    }),
    env,
    ctx
  );
  const data = await res.json();
  env.DB.sqlite.prepare('UPDATE users SET email_verified = 1, email = ?2 WHERE uid = ?1').run(data.uid, email);
  return { ...data, auth: { Authorization: `Bearer ${data.idToken}` } };
}

async function loginWorkAdmin(env, ctx, email, password = 'password123') {
  const res = await workWorker.fetch(
    jsonReq('https://work.vigill.dev/api/v1/work/auth/login', {
      method: 'POST',
      body: { email, password },
    }),
    env,
    ctx
  );
  const data = await res.json();
  return { status: res.status, ...data, auth: data.idToken ? { Authorization: `Bearer ${data.idToken}` } : {} };
}

async function ingest(env, ctx, eventName, sessionId, path, meta = {}) {
  return workWorker.fetch(
    jsonReq('https://vigill.dev/api/v1/analytics/event', {
      method: 'POST',
      body: { eventName, sessionId, path, meta },
    }),
    env,
    ctx
  );
}

describe('vigill-work separated Worker: Personal @vigill.dev Mailbox, Admin Portal & UX Analytics', () => {
  let origFetch;
  let resendPayloads;

  beforeEach(() => {
    origFetch = globalThis.fetch;
    resendPayloads = [];
    globalThis.fetch = async (url, init) => {
      const s = String(url);
      if (s.includes('api.resend.com/emails/receiving/')) {
        return new Response(
          JSON.stringify({
            from: 'Linus Torvalds <linus@kernel.example>',
            to: ['hello@vigill.dev'],
            subject: 'Loving Vigill across Claude Code and Cursor',
            text: 'Quick question on Pro plan multi-device sync!',
            html: '<p>Quick question on <strong>Pro plan</strong> multi-device sync!</p>',
            message_id: '<linus-msg-001@kernel.example>',
            headers: { 'message-id': '<linus-msg-001@kernel.example>' },
            attachments: [{ id: 'att_1', filename: 'config.toml', content_type: 'text/plain', size: 128 }],
          }),
          { status: 200 }
        );
      }
      if (s.includes('api.resend.com/emails')) {
        const parsed = init?.body ? JSON.parse(String(init.body)) : {};
        resendPayloads.push(parsed);
        return new Response(JSON.stringify({ id: `re_out_${resendPayloads.length}` }), { status: 200 });
      }
      return new Response(JSON.stringify({}), { status: 200 });
    };
  });

  afterEach(() => {
    globalThis.fetch = origFetch;
  });

  it('scrapes admin, analytics, and resend webhooks completely from main khipu-cloud worker', async () => {
    const env = createTestEnv({ ADMIN_EMAILS: 'hello@vigill.dev' });
    const ctx = createTestCtx();

    const adminOnMain = await registerMainUser(env, ctx, 'hello@vigill.dev');
    await ctx.flush();

    // Main worker /api/v1/workspace no longer exposes isAdmin
    const ws = await (
      await mainWorker.fetch(new Request('https://vigill.dev/api/v1/workspace', { headers: adminOnMain.auth }), env, ctx)
    ).json();
    assert.equal(ws.account.isAdmin, undefined);

    // Main worker returns 404 for analytics, admin portal, email-test, and resend webhooks
    for (const removedRoute of [
      ['POST', 'https://vigill.dev/api/v1/analytics/event'],
      ['GET', 'https://vigill.dev/api/v1/admin/analytics'],
      ['GET', 'https://vigill.dev/api/v1/admin/portal'],
      ['POST', 'https://vigill.dev/api/v1/admin/email-test'],
      ['POST', 'https://vigill.dev/api/v1/webhooks/resend'],
    ]) {
      const [method, targetUrl] = removedRoute;
      const res = await mainWorker.fetch(
        jsonReq(targetUrl, {
          method,
          headers: adminOnMain.auth,
          body: method === 'POST' ? { eventName: 'page_view' } : undefined,
        }),
        env,
        ctx
      );
      assert.equal(res.status, 404, `Expected 404 on mainWorker for ${method} ${targetUrl}`);
    }
  });

  it('accepts UX events on vigill-work and restricts /api/v1/admin/analytics to ADMIN_EMAILS', async () => {
    const env = createTestEnv({ ADMIN_EMAILS: '"Owner <owner@vigill.example>", hello@vigill.dev' });
    const ctx = createTestCtx();

    assert.equal(
      (await workWorker.fetch(new Request('https://work.vigill.dev/api/v1/admin/analytics'), env, ctx)).status,
      401
    );
    assert.equal((await ingest(env, ctx, 'not_a_real_event', 's1', '/')).status, 400);

    const events = [
      ['page_view', 's1', '/', { vp: 'mobile', utm_source: 'instagram', utm_medium: 'reel', utm_campaign: 'launch-30d', utm_content: 'reel-01' }],
      ['scroll_depth', 's1', '/', { vp: 'mobile', pct: 75 }],
      ['time_on_page', 's1', '/', { vp: 'mobile', seconds: 42 }],
      ['page_view', 's1', '/benchmarks', { vp: 'mobile' }],
      ['install_copied', 's1', '/', { vp: 'mobile', utm_source: 'instagram', utm_medium: 'reel', utm_campaign: 'launch-30d', utm_content: 'reel-01' }],
      ['blog_read', 's2', '/blog/building-vigill', { vp: 'desktop', slug: 'building-vigill' }],
      ['rage_click', 's2', '/pricing', { vp: 'desktop', tag: 'div', label: 'Pro card' }],
      ['dead_click', 's2', '/pricing', { vp: 'desktop', tag: 'span', label: 'Badge' }],
      ['ux_error', 's2', '/docs', { vp: 'desktop', message: 'Network timeout' }],
      ['web_vital', 's1', '/', { vp: 'mobile', metric: 'LCP', value: 1850 }],
      ['web_vital', 's2', '/', { vp: 'desktop', metric: 'CLS', value: 0.02 }],
    ];
    for (const [ev, sid, p, meta] of events) {
      const r = await ingest(env, ctx, ev, sid, p, meta);
      assert.equal(r.status, 202);
    }
    await ctx.flush();

    // Non-admin user cannot log into Vigill Work (403)
    await registerMainUser(env, ctx, 'dev@other.example');
    const nonAdminLogin = await loginWorkAdmin(env, ctx, 'dev@other.example');
    assert.equal(nonAdminLogin.status, 403);

    // Authorized operator logs into Vigill Work and reads aggregated analytics
    await registerMainUser(env, ctx, 'owner@vigill.example');
    const ownerWork = await loginWorkAdmin(env, ctx, 'owner@vigill.example');
    assert.equal(ownerWork.status, 200);

    const dashRes = await workWorker.fetch(
      new Request('https://work.vigill.dev/api/v1/admin/analytics?days=7', { headers: ownerWork.auth }),
      env,
      ctx
    );
    assert.equal(dashRes.status, 200);
    const dash = await dashRes.json();
    assert.equal(dash.summary.uniqueSessions, 2);
    assert.equal(dash.summary.pageViews, 2);
    assert.equal(dash.summary.installCopies, 1);
    assert.equal(dash.summary.avgTimeOnPageSec, 42);
    assert.equal(dash.webVitals.LCP.p75, 1850);
    assert.equal(dash.utmCampaigns[0].source, 'instagram');
  });

  it('powers Personal @vigill.dev Inbox, Outbox compose, threaded RFC 5322 replies, contact ingestion, and Work PKCE SSO', async () => {
    const whSecret = 'whsec_' + Buffer.from('0123456789abcdef0123456789abcdef').toString('base64');
    const env = createTestEnv({
      ADMIN_EMAILS: 'hello@vigill.dev,rajeevchourey786@gmail.com',
      RESEND_API_KEY: 're_test_full_access',
      RESEND_WEBHOOK_SECRET: whSecret,
    });
    const ctx = createTestCtx();

    // 1. Register password operator (hello@vigill.dev) & OAuth-only operator (rajeevchourey786@gmail.com)
    await registerMainUser(env, ctx, 'hello@vigill.dev');
    const oauthAdminUid = 'u_google_operator_01';
    const nowIso = new Date().toISOString();
    env.DB.sqlite
      .prepare(
        `INSERT INTO users (uid, email, password_hash, password_salt, display_name, email_verified, created_at, updated_at)
         VALUES (?1, 'rajeevchourey786@gmail.com', '', '', 'Rajeev Chourey', 1, ?2, ?2)`
      )
      .run(oauthAdminUid, nowIso);

    // Verify PKCE SSO handoff (`vigill.dev` -> `work.vigill.dev`) for OAuth-only operator
    const verifier = 'v'.repeat(64);
    const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
    const oauthCode = 'vgo_' + 'a'.repeat(48);
    const bindToken = 'b'.repeat(48);
    const codeHash = crypto.createHash('sha256').update(oauthCode).digest('hex');
    const bindHash = crypto.createHash('sha256').update(bindToken).digest('hex');
    env.DB.sqlite
      .prepare(
        `INSERT INTO oauth_exchange_codes (code_hash, bind_hash, uid, expires_at_ms, consumed_at_ms, created_at)
         VALUES (?1, ?2, ?3, ?4, 0, ?5)`
      )
      .run(codeHash, bindHash, oauthAdminUid, Date.now() + 60_000, nowIso);

    const completeRes = await mainWorker.fetch(
      new Request(
        `https://vigill.dev/api/v1/auth/work-sso/complete?cc=${challenge}&st=state1234567890abcdef&wo=https%3A%2F%2Fwork.vigill.dev&oauth_code=${oauthCode}`,
        { headers: { Cookie: `vigill_oauth_bind=${bindToken}` } }
      ),
      env,
      ctx
    );
    assert.equal(completeRes.status, 302);
    const redirectLoc = new URL(completeRes.headers.get('Location'));
    assert.equal(redirectLoc.origin, 'https://work.vigill.dev');
    const workCode = redirectLoc.searchParams.get('work_code');
    assert.ok(workCode?.startsWith('vgw_'));

    const ssoExchRes = await workWorker.fetch(
      jsonReq('https://work.vigill.dev/api/v1/work/auth/sso-exchange', {
        method: 'POST',
        body: { code: workCode, codeVerifier: verifier },
      }),
      env,
      ctx
    );
    assert.equal(ssoExchRes.status, 200);
    const ssoAdmin = await ssoExchRes.json();
    assert.equal(ssoAdmin.email, 'rajeevchourey786@gmail.com');
    const adminAuth = { Authorization: `Bearer ${ssoAdmin.idToken}` };

    // 2. Receive an external email via Resend webhook -> stored directly in D1 Inbox (zero forwarding!)
    const beforeOutboundCount = resendPayloads.length;
    const tsSec = Math.floor(Date.now() / 1000);
    const inboundBody = JSON.stringify({
      type: 'email.received',
      data: {
        email_id: 're_inbound_linus_1',
        from: 'Linus Torvalds <linus@kernel.example>',
        to: ['hello@vigill.dev'],
        subject: 'Loving Vigill across Claude Code and Cursor',
      },
    });
    const inboundHeaders = await svixSign(whSecret, 'msg_in_1', tsSec, inboundBody);
    const whInRes = await workWorker.fetch(
      new Request('https://vigill.dev/api/v1/webhooks/resend', {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...inboundHeaders },
        body: inboundBody,
      }),
      env,
      ctx
    );
    assert.equal(whInRes.status, 200);
    const whInJson = await whInRes.json();
    assert.equal(whInJson.stored, true);
    assert.equal(whInJson.reason, 'stored');
    assert.equal(whInJson.mailbox, 'hello@vigill.dev');
    assert.equal(resendPayloads.length, beforeOutboundCount, 'Inbound webhook must NEVER forward outbound emails');

    // Duplicate webhook replay deduplicates cleanly
    const whDup = await (
      await workWorker.fetch(
        new Request('https://vigill.dev/api/v1/webhooks/resend', {
          method: 'POST',
          headers: { 'content-type': 'application/json', ...inboundHeaders },
          body: inboundBody,
        }),
        env,
        ctx
      )
    ).json();
    assert.equal(whDup.deduplicated, true);

    // 3. Website /api/v1/contact submission on mainWorker lands directly in support@vigill.dev Inbox!
    const contactRes = await mainWorker.fetch(
      jsonReq('https://vigill.dev/api/v1/contact', {
        method: 'POST',
        body: {
          name: 'Grace Hopper',
          email: 'grace@navy.example',
          teamSize: '6-20',
          topic: 'support',
          message: 'Testing direct D1 Personal Inbox delivery from Support page.',
        },
      }),
      env,
      ctx
    );
    assert.equal(contactRes.status, 201);
    const contactJson = await contactRes.json();
    assert.equal(contactJson.deliveredToInbox, true);
    await ctx.flush();

    // 4. List Inbox messages on work.vigill.dev -> 2 unread messages (hello@vigill.dev + support@vigill.dev)
    const listRes = await workWorker.fetch(
      new Request('https://work.vigill.dev/api/v1/mailbox/messages?folder=inbox', { headers: adminAuth }),
      env,
      ctx
    );
    assert.equal(listRes.status, 200);
    const listJson = await listRes.json();
    assert.equal(listJson.counts.inbox, 2);
    assert.equal(listJson.counts.inboxUnread, 2);

    // Open Linus's inbound message with markRead=1
    const openRes = await workWorker.fetch(
      new Request(
        `https://work.vigill.dev/api/v1/mailbox/messages/${whInJson.messageId}?markRead=1`,
        { headers: adminAuth }
      ),
      env,
      ctx
    );
    assert.equal(openRes.status, 200);
    const openJson = await openRes.json();
    assert.equal(openJson.message.isRead, true);
    assert.equal(openJson.message.attachmentCount, 1);
    assert.match(openJson.message.textBody, /multi-device sync/);

    // 5. Send a threaded reply from Personal Outbox (`Vigill <hello@vigill.dev>`)
    const replyRes = await workWorker.fetch(
      jsonReq('https://work.vigill.dev/api/v1/mailbox/send', {
        method: 'POST',
        headers: adminAuth,
        body: {
          from: 'Rajeev · Vigill <hello@vigill.dev>',
          to: 'linus@kernel.example',
          subject: 'Re: Loving Vigill across Claude Code and Cursor',
          text: 'Hi Linus,\n\nPro supports up to 25 active machines with automatic dedupe!',
          inReplyToId: whInJson.messageId,
        },
      }),
      env,
      ctx
    );
    assert.equal(replyRes.status, 201);
    const replyJson = await replyRes.json();
    assert.equal(replyJson.threadId, openJson.message.threadId);
    const lastResendCall = resendPayloads[resendPayloads.length - 1];
    assert.equal(lastResendCall.from, 'Rajeev · Vigill <hello@vigill.dev>');
    assert.equal(lastResendCall.headers['In-Reply-To'], '<linus-msg-001@kernel.example>');
    assert.match(lastResendCall.headers.References, /<linus-msg-001@kernel\.example>/);

    // Reject non-@vigill.dev sender address
    const badSender = await workWorker.fetch(
      jsonReq('https://work.vigill.dev/api/v1/mailbox/send', {
        method: 'POST',
        headers: adminAuth,
        body: {
          from: 'spoof@gmail.com',
          to: 'linus@kernel.example',
          subject: 'Test',
          text: 'Should reject',
        },
      }),
      env,
      ctx
    );
    assert.equal(badSender.status, 400);

    // Resend `email.delivered` webhook updates BOTH email_logs AND mailbox_messages.delivery_status!
    const delivBody = JSON.stringify({
      type: 'email.delivered',
      data: { email_id: replyJson.resendId },
    });
    const delivHeaders = await svixSign(whSecret, 'msg_deliv_out_1', tsSec, delivBody);
    await workWorker.fetch(
      new Request('https://vigill.dev/api/v1/webhooks/resend', {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...delivHeaders },
        body: delivBody,
      }),
      env,
      ctx
    );

    // Re-open thread -> contains both inbound & outbound messages, outbound status = 'delivered'
    const threadCheck = await (
      await workWorker.fetch(
        new Request(`https://work.vigill.dev/api/v1/mailbox/messages/${whInJson.messageId}`, {
          headers: adminAuth,
        }),
        env,
        ctx
      )
    ).json();
    assert.equal(threadCheck.thread.length, 2);
    assert.equal(threadCheck.thread[1].deliveryStatus, 'delivered');

    // Star & Archive message
    const patchMsg = await workWorker.fetch(
      jsonReq(`https://work.vigill.dev/api/v1/mailbox/messages/${whInJson.messageId}`, {
        method: 'PATCH',
        headers: adminAuth,
        body: { isStarred: true, folder: 'archive' },
      }),
      env,
      ctx
    );
    assert.equal(patchMsg.status, 200);

    // Admin Portal on work.vigill.dev reports mailbox stats, auth telemetry from mainWorker, and 14 templates
    const portalRes = await workWorker.fetch(
      new Request('https://work.vigill.dev/api/v1/admin/portal?days=7', { headers: adminAuth }),
      env,
      ctx
    );
    assert.equal(portalRes.status, 200);
    const portal = await portalRes.json();
    assert.equal(portal.kpis.emails.mailboxInboxTotal, 1); // 1 archived, 1 remaining in inbox
    assert.equal(portal.kpis.emails.forwardTargetsCount, undefined);
    assert.equal(portal.emailTemplates.length, 14);
    assert.ok(portal.interactions.some((i) => i.action === 'signup_email'));
    assert.ok(portal.interactions.some((i) => i.action === 'contact_submitted'));
  });
});
