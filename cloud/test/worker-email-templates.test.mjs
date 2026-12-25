import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  escapeHtml,
  buildWelcomeEmail,
  buildTeamInviteEmail,
  buildDevicePairedEmail,
  buildDeviceRevokedEmail,
  buildPasswordChangedEmail,
  buildCloudWipedEmail,
  buildBillingEventEmail,
  buildContactInquiryEmail,
  buildInboundForwardEmail,
  buildAccountDeletedEmail,
  buildEmailOtpEmail,
  buildSecurityAlertEmail,
} from '../worker/email-templates.js';

describe('email-templates', () => {
  it('escapeHtml encodes special characters and handles nullish values', () => {
    assert.equal(escapeHtml(null), '');
    assert.equal(escapeHtml(undefined), '');
    assert.equal(
      escapeHtml(`<div a="1" b='2'>&</div>`),
      '&lt;div a=&quot;1&quot; b=&#39;2&#39;&gt;&amp;&lt;/div&gt;'
    );
  });

  it('buildWelcomeEmail renders defaults and custom origin/name', () => {
    const def = buildWelcomeEmail({});
    assert.match(def.subject, /Welcome to Vigill/);
    assert.match(def.text, /Hi there,/);
    assert.match(def.html, /https:\/\/vigill\.dev/);

    const custom = buildWelcomeEmail({ name: 'Ada <Lovelace>', origin: 'ftp://invalid' });
    assert.match(custom.html, /Ada &lt;Lovelace&gt;/);
    assert.match(custom.html, /https:\/\/vigill\.dev/);

    const validOrigin = buildWelcomeEmail({ name: 'Grace', origin: 'https://staging.vigill.dev///' });
    assert.match(validOrigin.text, /https:\/\/staging\.vigill\.dev\/install\.sh/);
  });

  it('buildTeamInviteEmail renders with explicit and fallback values', () => {
    const a = buildTeamInviteEmail({});
    assert.match(a.subject, /your team/);
    assert.match(a.text, /A teammate/);
    assert.match(a.html, /Team admin/);

    const b = buildTeamInviteEmail({
      inviteeName: 'Linus',
      inviterEmail: 'boss@acme.dev',
      orgName: 'Acme Core',
      role: 'admin',
      origin: 'http://localhost:8787',
    });
    assert.match(b.subject, /Acme Core/);
    assert.match(b.text, /ADMIN/);
    assert.match(b.html, /boss@acme\.dev/);
  });

  it('buildDevicePairedEmail covers known/unknown platforms and timestamps', () => {
    const a = buildDevicePairedEmail({});
    assert.match(a.text, /Just now/);
    assert.match(a.text, /n\/a/);

    const b = buildDevicePairedEmail({
      name: 'Raj',
      deviceName: 'MacBook Pro',
      platform: 'macos-aarch64',
      keyFingerprint: 'abcd1234',
      pairedAt: '2026-12-24T03:00:00Z',
    });
    assert.match(b.text, /macOS \(Apple Silicon\)/);
    assert.match(b.text, /2026-12-24 03:00 UTC/);

    const c = buildDevicePairedEmail({
      deviceName: 'Custom Box',
      platform: 'freebsd-x64',
      pairedAt: 'not-a-date',
    });
    assert.match(c.text, /freebsd-x64/);
    assert.match(c.text, /not-a-date/);
  });

  it('buildDeviceRevokedEmail covers revoked and deleted actions', () => {
    const revoked = buildDeviceRevokedEmail({});
    assert.match(revoked.subject, /revoked/);
    assert.match(revoked.html, /DEVICE REVOKED/);

    const deleted = buildDeviceRevokedEmail({
      name: 'Dev',
      deviceName: 'Old ThinkPad',
      keyFingerprint: 'deadbeef',
      action: 'deleted',
      revokedAt: '2026-12-24T04:00:00Z',
    });
    assert.match(deleted.subject, /removed/);
    assert.match(deleted.html, /DEVICE REMOVED/);
    assert.match(deleted.text, /deadbeef/);
  });

  it('buildPasswordChangedEmail renders timestamp and security notice', () => {
    const res = buildPasswordChangedEmail({});
    assert.match(res.subject, /password was changed/);
    assert.match(res.text, /Just now/);

    const res2 = buildPasswordChangedEmail({
      name: 'Ops',
      changedAt: '2026-12-24T05:30:00Z',
    });
    assert.match(res2.text, /2026-12-24 05:30 UTC/);
  });

  it('buildCloudWipedEmail handles singular and plural counts', () => {
    const zero = buildCloudWipedEmail({});
    assert.match(zero.text, /0 encrypted sync bundles/);

    const one = buildCloudWipedEmail({
      name: 'Solo',
      deletedCount: 1,
      wipedAt: '2026-12-24T06:00:00Z',
    });
    assert.match(one.text, /1 encrypted sync bundle /);
    assert.match(one.html, /1 encrypted cloud sync bundle deleted/);
  });

  it('buildBillingEventEmail covers upgrades, cancellations, currencies, and fallback currency', () => {
    const up = buildBillingEventEmail({
      name: 'Pat',
      kind: 'upgraded',
      plan: 'pro',
      amountCents: 1200,
      currency: 'usd',
      maxDevices: 10,
      maxBundles: 5000,
    });
    assert.match(up.subject, /Vigill Pro plan is active/);
    assert.match(up.text, /\$12\.00/);

    const unknownPlan = buildBillingEventEmail({
      plan: 'enterprise',
      amountCents: 0,
      currency: 'usd',
    });
    assert.match(unknownPlan.subject, /enterprise/);
    assert.match(unknownPlan.text, /\$0\.00/);

    const badCurrency = buildBillingEventEmail({
      plan: '',
      amountCents: 2500,
      currency: 'INVALID_CODE',
    });
    assert.match(badCurrency.text, /25\.00 INVALID_CODE/);

    const canceled = buildBillingEventEmail({
      name: 'Pat',
      kind: 'canceled',
      plan: 'free',
      maxDevices: 2,
      maxBundles: 0,
    });
    assert.match(canceled.subject, /canceled/);
    assert.match(canceled.html, /PLAN CANCELED/);
    assert.match(canceled.text, /Starter/);
    assert.match(canceled.text, /Unlimited/);

    const plus = buildBillingEventEmail({
      name: 'Pat',
      kind: 'upgraded',
      plan: 'plus',
      amountCents: 3500,
      currency: 'usd',
      maxDevices: 0,
      maxBundles: 0,
    });
    assert.match(plus.subject, /Vigill Plus plan is active/);
    assert.match(plus.text, /Unlimited/);

    const def = buildBillingEventEmail({});
    assert.match(def.subject, /Pro/);
  });

  it('buildContactInquiryEmail covers all topics including security and enterprise', () => {
    const sec = buildContactInquiryEmail({
      id: 'inq_1',
      name: 'Alice',
      email: 'alice@example.com',
      teamSize: '50+',
      topic: 'security',
      message: 'Found a question <script>alert(1)</script>',
    });
    assert.match(sec.subject, /Security/);
    assert.doesNotMatch(sec.html, /<script>/);

    const ent = buildContactInquiryEmail({
      id: 'inq_2',
      name: 'Bob',
      email: 'bob@example.com',
      topic: 'enterprise',
      message: 'SSO inquiry',
    });
    assert.match(ent.subject, /Enterprise/);

    const custom = buildContactInquiryEmail({
      id: 'inq_3',
      name: 'Carol',
      email: 'carol@example.com',
      topic: 'partnership',
      message: 'Hello',
    });
    assert.match(custom.subject, /partnership/);

    const def = buildContactInquiryEmail({});
    assert.match(def.subject, /Support/);
  });

  it('buildInboundForwardEmail covers html, text, fallbackNote, and defaults', () => {
    const def = buildInboundForwardEmail({});
    assert.match(def.subject, /\(no subject\)/);
    assert.match(def.text, /\(no plain-text body\)/);
    assert.match(def.html, /Unknown sender/);
    assert.match(def.html, /\(empty body\)/);

    const full = buildInboundForwardEmail({
      emailId: 'em_1',
      from: 'user@example.com',
      to: 'support@vigill.dev',
      subject: 'Hello Vigill',
      text: 'Plain text',
      html: '<p onclick="evil()">Rich <script>alert(1)</script><img src="https://tracker.test/p.gif"><a href="javascript:alert(2)">bad</a><a href="https://vigill.dev">good</a></p>',
      fallbackNote: 'Metadata only',
    });
    assert.match(full.subject, /Hello Vigill/);
    assert.match(full.text, /Metadata only/);
    assert.match(full.html, /Metadata-Only Fallback/);
    assert.match(full.html, /Rich/);
    assert.doesNotMatch(full.html, /<script/i);
    assert.doesNotMatch(full.html, /onclick=/i);
    assert.doesNotMatch(full.html, /<img/i);
    assert.doesNotMatch(full.html, /javascript:/i);
    assert.match(full.html, /https:\/\/vigill\.dev/);
  });

  it('buildAccountDeletedEmail covers named and blank names', () => {
    const a = buildAccountDeletedEmail({ name: '   ', email: 'bye@example.com' });
    assert.match(a.subject, /account has been deleted/);
    assert.match(a.text, /Hi there,/);

    const b = buildAccountDeletedEmail({
      name: 'Sam',
      email: 'sam@example.com',
      origin: 'https://vigill.dev',
    });
    assert.match(b.text, /Hi Sam,/);
    assert.match(b.html, /ACCOUNT DELETED/);
  });

  it('buildEmailOtpEmail covers verify_email, reset_password, step_up, and escaping', () => {
    const v = buildEmailOtpEmail({ name: 'Ada <L>', code: '123456', purpose: 'verify_email', expiresMinutes: 10 });
    assert.match(v.subject, /verification code/i);
    assert.match(v.text, /123456/);
    assert.match(v.html, /Ada &lt;L&gt;/);
    assert.doesNotMatch(v.html, /<svg/i);

    const r = buildEmailOtpEmail({ name: 'Bob', code: '654321', purpose: 'reset_password', expiresMinutes: 10 });
    assert.match(r.subject, /Reset your Vigill password/);
    assert.match(r.html, /PASSWORD RESET/);

    const s = buildEmailOtpEmail({ code: '999000', purpose: 'step_up', expiresMinutes: 0 });
    assert.match(s.subject, /security action/i);
    assert.match(s.text, /10 minutes/);

    const fallback = buildEmailOtpEmail({ code: '111222', purpose: 'unknown' });
    assert.match(fallback.subject, /verification code/i);
  });

  it('buildSecurityAlertEmail renders alert details and settings link', () => {
    const def = buildSecurityAlertEmail({});
    assert.match(def.subject, /security alert/i);
    assert.match(def.html, /https:\/\/vigill\.dev\/app\/settings/);

    const custom = buildSecurityAlertEmail({
      name: 'Linus',
      title: 'Session revoked after token reuse',
      detail: 'We revoked <all> tokens in that session family.',
      occurredAt: '2026-12-25T10:00:00Z',
      origin: 'https://vigill.dev',
    });
    assert.match(custom.subject, /Session revoked after token reuse/);
    assert.match(custom.html, /&lt;all&gt;/);
    assert.match(custom.text, /2026-12-25 10:00 UTC/);
  });
});
