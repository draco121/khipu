// Vigill Cloud — Material 3 Expressive Cross-Client Email Templates (Pure Web-Standard ES Module)
// Adheres strictly to Vigill Mineral Paper (#fafaf9) & Obsidian Ink (#090a0f) design tokens (cloud/src/index.css).
// Uses table-based layouts, inline styles, and zero inline <svg> for Gmail, Outlook, and Apple Mail parity.

const FONT_SANS =
  "'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";
const FONT_MONO =
  "'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace";

// Exact tokens from cloud/src/index.css
const TOKENS = {
  // Mineral Paper (Light Surface Ladder)
  bg: '#fafaf9',
  fg: '#14151a',
  surfaceLow: '#f3f3f1',
  surface: '#eaeae6',
  card: '#ffffff',
  border: '#e2e2dd',
  muted: '#474b57',
  primary: '#2563eb',
  primaryFg: '#ffffff',
  primaryContainer: '#dbeafe',
  onPrimaryContainer: '#172554',

  // Obsidian Ink (Dark Recessed Header & Terminal Slabs)
  darkBg: '#090a0f',
  darkSurfaceLow: '#11131a',
  darkSurface: '#181b25',
  darkBorder: '#232736',
  darkFg: '#f1f3f9',
  darkMuted: '#adb5c8',
  darkPrimary: '#60a5fa',
  darkPrimaryContainer: '#172c54',
  darkOnPrimaryContainer: '#dbeafe',

  // Semantic Status Tokens (WCAG AA)
  ok: '#059669',
  okSoft: '#ecfdf5',
  okBorder: '#a7f3d0',
  warn: '#b45309',
  warnSoft: '#fffbeb',
  warnBorder: '#fde68a',
  danger: '#c81e1e',
  dangerSoft: '#fef2f2',
  dangerBorder: '#fecaca',
  accentSoft: '#eff6ff',
  accentBorder: '#bfdbfe',
};

const CALLOUT_TONES = {
  accent: {
    bg: TOKENS.accentSoft,
    border: TOKENS.accentBorder,
    title: TOKENS.onPrimaryContainer,
    body: TOKENS.fg,
  },
  cool: {
    bg: TOKENS.accentSoft,
    border: TOKENS.accentBorder,
    title: TOKENS.primary,
    body: TOKENS.fg,
  },
  ok: {
    bg: TOKENS.okSoft,
    border: TOKENS.okBorder,
    title: TOKENS.ok,
    body: TOKENS.fg,
  },
  warn: {
    bg: TOKENS.warnSoft,
    border: TOKENS.warnBorder,
    title: TOKENS.warn,
    body: TOKENS.fg,
  },
  yellow: {
    bg: TOKENS.warnSoft,
    border: TOKENS.warnBorder,
    title: TOKENS.warn,
    body: TOKENS.fg,
  },
  danger: {
    bg: TOKENS.dangerSoft,
    border: TOKENS.dangerBorder,
    title: TOKENS.danger,
    body: TOKENS.fg,
  },
};

const PLAN_LABELS = {
  free: 'Starter',
  pro: 'Pro',
  plus: 'Plus',
  team: 'Team',
};

const TOPIC_LABELS = {
  enterprise: 'Enterprise',
  'team-onboarding': 'Team Setup',
  support: 'Support',
  security: 'Security',
};

const PLATFORM_LABELS = {
  'macos-aarch64': 'macOS (Apple Silicon)',
  'macos-x86_64': 'macOS (Intel)',
  'linux-x86_64': 'Linux (x86_64)',
  'linux-aarch64': 'Linux (ARM64)',
  'windows-x86_64': 'Windows (x86_64)',
};

export function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function normalizeOrigin(origin) {
  const clean = String(origin || 'https://vigill.dev').trim().replace(/\/+$/, '');
  return clean.startsWith('http://') || clean.startsWith('https://') ? clean : 'https://vigill.dev';
}

function formatUtcTimestamp(ts) {
  if (!ts) return 'Just now';
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return String(ts);
  return `${d.toISOString().replace('T', ' ').slice(0, 16)} UTC`;
}

function formatMoney(amountCents, currency = 'usd') {
  const cents = Number(amountCents || 0);
  const code = String(currency || 'usd').trim().toUpperCase();
  if (!Number.isFinite(cents) || cents <= 0) return '$0.00';
  try {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: code,
    }).format(cents / 100);
  } catch {
    return `${(cents / 100).toFixed(2)} ${code}`;
  }
}

function renderSectionLabel(text) {
  return `<div style="font-family:${FONT_SANS};font-size:12px;font-weight:600;letter-spacing:-0.01em;color:${TOKENS.muted};margin:0 0 8px 0;">${escapeHtml(text)}</div>`;
}

function renderCodeSlab(lines) {
  const items = Array.isArray(lines) ? lines : [lines];
  const rows = items
    .map((line) => {
      const text = typeof line === 'string' ? line : String(line?.cmd || '');
      const prefix = typeof line === 'object' && line?.prefix !== undefined ? line.prefix : '$';
      const prefixHtml = prefix
        ? `<span style="color:${TOKENS.darkPrimary};font-weight:600;padding-right:10px;">${escapeHtml(prefix)}</span>`
        : '';
      return `<tr><td style="padding:3px 0;font-family:${FONT_MONO};font-size:13px;line-height:1.6;color:${TOKENS.darkFg};word-break:break-all;">${prefixHtml}${escapeHtml(text)}</td></tr>`;
    })
    .join('');

  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:separate;background-color:${TOKENS.darkSurfaceLow};border:1px solid ${TOKENS.darkBorder};border-radius:16px;margin:0 0 20px 0;">
    <tr>
      <td style="padding:16px 18px;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;">
          ${rows}
        </table>
      </td>
    </tr>
  </table>`;
}

function renderSpecTable(rows) {
  const list = (Array.isArray(rows) ? rows : []).filter((r) => r && r.label !== undefined);
  if (list.length === 0) return '';
  const body = list
    .map((row, idx) => {
      const topBorder = idx === 0 ? '' : `border-top:1px solid ${TOKENS.border};`;
      const valStyle = row.mono
        ? `font-family:${FONT_MONO};font-size:12.5px;font-variant-numeric:tabular-nums;`
        : `font-family:${FONT_SANS};font-size:13.5px;font-weight:600;`;
      const valColor = row.color || TOKENS.fg;
      return `<tr>
        <td width="36%" valign="top" style="width:36%;padding:11px 14px;background-color:${TOKENS.surfaceLow};border-right:1px solid ${TOKENS.border};${topBorder}font-family:${FONT_SANS};font-size:12.5px;font-weight:500;color:${TOKENS.muted};line-height:1.45;">
          ${escapeHtml(row.label)}
        </td>
        <td valign="top" style="padding:11px 14px;background-color:${TOKENS.card};${topBorder}${valStyle}color:${valColor};line-height:1.45;word-break:break-word;">
          ${escapeHtml(row.value)}
        </td>
      </tr>`;
    })
    .join('');

  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:separate;border-spacing:0;border:1px solid ${TOKENS.border};border-radius:16px;overflow:hidden;margin:0 0 20px 0;">
    ${body}
  </table>`;
}

function renderCallout({ tone = 'accent', title, body }) {
  const t = CALLOUT_TONES[tone] || CALLOUT_TONES.accent;
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:separate;background-color:${t.bg};border:1px solid ${t.border};border-radius:16px;margin:0 0 20px 0;">
    <tr>
      <td style="padding:14px 18px;">
        ${title ? `<div style="font-family:${FONT_SANS};font-size:12.5px;font-weight:600;color:${t.title};margin:0 0 4px 0;">${escapeHtml(title)}</div>` : ''}
        <div style="font-family:${FONT_SANS};font-size:13.5px;font-weight:400;line-height:1.55;color:${t.body};">${escapeHtml(body)}</div>
      </td>
    </tr>
  </table>`;
}

function renderButton({ label, url, variant = 'primary' }) {
  const isDark = variant === 'dark';
  const bg = isDark ? TOKENS.fg : TOKENS.primary;
  const textColor = isDark ? TOKENS.bg : TOKENS.primaryFg;
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate;margin:6px 0 20px 0;">
    <tr>
      <td align="center" bgcolor="${bg}" style="background-color:${bg};border-radius:9999px;">
        <a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:12px 24px;font-family:${FONT_SANS};font-size:14px;font-weight:600;letter-spacing:-0.01em;line-height:1.2;color:${textColor};text-decoration:none;border-radius:9999px;">${escapeHtml(label)} &rarr;</a>
      </td>
    </tr>
  </table>`;
}

function renderEmailShell({
  preheader = '',
  badgeText = 'VIGILL',
  badgeBg = TOKENS.darkPrimaryContainer,
  badgeColor = TOKENS.darkOnPrimaryContainer,
  heading = '',
  lead = '',
  bodyHtml = '',
  cta = null,
  secondaryNote = '',
  origin = 'https://vigill.dev',
  footerNote = 'One private memory across all your AI coding tools.',
}) {
  const baseOrigin = normalizeOrigin(origin);
  const safePreheader = escapeHtml(preheader);
  const preheaderSpacer = '&zwnj;&nbsp;'.repeat(24);

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <meta name="x-apple-disable-message-reformatting" />
  <meta name="color-scheme" content="light" />
  <title>${escapeHtml(heading || 'Vigill')}</title>
</head>
<body style="margin:0;padding:0;background-color:${TOKENS.bg};color:${TOKENS.fg};font-family:${FONT_SANS};-webkit-font-smoothing:antialiased;">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;mso-hide:all;">${safePreheader}${preheaderSpacer}</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${TOKENS.bg}" style="width:100%;background-color:${TOKENS.bg};border-collapse:collapse;">
    <tr>
      <td align="center" style="padding:32px 16px 40px 16px;">
        <table role="presentation" align="center" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:580px;margin:0 auto;border-collapse:separate;border-spacing:0;background-color:${TOKENS.card};border:1px solid ${TOKENS.border};border-radius:24px;overflow:hidden;box-shadow:0 16px 40px -12px rgba(20,21,26,0.10),0 2px 6px rgba(20,21,26,0.04);">
          <!-- Obsidian Ink Header Band -->
          <tr>
            <td bgcolor="${TOKENS.darkBg}" style="background-color:${TOKENS.darkBg};border-bottom:1px solid ${TOKENS.darkBorder};padding:18px 28px;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:collapse;">
                <tr>
                  <td align="left" valign="middle">
                    <a href="${escapeHtml(baseOrigin)}" target="_blank" rel="noopener noreferrer" style="text-decoration:none;color:${TOKENS.darkFg};">
                      <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate;display:inline-table;">
                        <tr>
                          <td align="center" valign="middle">
                            <span style="display:inline-block;width:28px;height:28px;background-color:${TOKENS.darkPrimaryContainer};border:1px solid #2b4c8c;border-radius:9px;font-family:${FONT_SANS};font-size:13px;font-weight:700;color:${TOKENS.darkOnPrimaryContainer};line-height:26px;text-align:center;">V</span>
                          </td>
                          <td valign="middle" style="padding-left:10px;font-family:${FONT_SANS};font-size:17px;font-weight:600;letter-spacing:-0.03em;color:${TOKENS.darkFg};">Vigill</td>
                        </tr>
                      </table>
                    </a>
                  </td>
                  <td align="right" valign="middle">
                    <span style="display:inline-block;padding:5px 12px;background-color:${badgeBg};border-radius:9999px;font-family:${FONT_SANS};font-size:11px;font-weight:600;letter-spacing:0.03em;color:${badgeColor};line-height:1.2;">${escapeHtml(badgeText)}</span>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Main Content -->
          <tr>
            <td style="padding:30px 28px 24px 28px;background-color:${TOKENS.card};">
              ${heading ? `<h1 style="margin:0 0 12px 0;font-family:${FONT_SANS};font-size:23px;font-weight:600;line-height:1.22;letter-spacing:-0.03em;color:${TOKENS.fg};">${escapeHtml(heading)}</h1>` : ''}
              ${lead ? `<p style="margin:0 0 22px 0;font-family:${FONT_SANS};font-size:15px;font-weight:400;line-height:1.6;color:${TOKENS.muted};">${escapeHtml(lead)}</p>` : ''}
              ${bodyHtml}
              ${cta ? renderButton(cta) : ''}
              ${secondaryNote ? `<p style="margin:6px 0 0 0;font-family:${FONT_SANS};font-size:12.5px;font-weight:400;line-height:1.55;color:${TOKENS.muted};">${escapeHtml(secondaryNote)}</p>` : ''}
            </td>
          </tr>

          <!-- Mineral Paper Footer Band -->
          <tr>
            <td bgcolor="${TOKENS.surfaceLow}" style="background-color:${TOKENS.surfaceLow};border-top:1px solid ${TOKENS.border};padding:18px 28px;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:collapse;">
                <tr>
                  <td align="left" valign="middle" style="font-family:${FONT_SANS};font-size:12px;font-weight:600;color:${TOKENS.fg};line-height:1.6;">
                    <a href="${escapeHtml(baseOrigin)}" style="color:${TOKENS.fg};text-decoration:none;">vigill.dev</a>
                    &nbsp;&middot;&nbsp;
                    <a href="mailto:hello@vigill.dev" style="color:${TOKENS.muted};font-weight:500;text-decoration:none;">hello@vigill.dev</a>
                  </td>
                  <td align="right" valign="middle" style="font-family:${FONT_MONO};font-size:11px;font-weight:500;color:${TOKENS.primary};line-height:1.6;white-space:nowrap;">
                    Post-Quantum Ready E2EE
                  </td>
                </tr>
                <tr>
                  <td colspan="2" style="padding-top:4px;font-family:${FONT_SANS};font-size:12px;font-weight:400;color:${TOKENS.muted};line-height:1.5;">
                    ${escapeHtml(footerNote)}
                  </td>
                </tr>
              </table>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

// 1. Account Welcome Email
export function buildWelcomeEmail({ name = 'there', origin = 'https://vigill.dev' }) {
  const baseOrigin = normalizeOrigin(origin);
  const subject = 'Welcome to Vigill — one memory for all your AI tools';
  const text = [
    `Hi ${name},`,
    '',
    'Your Vigill account is ready. Local memory is free forever, and secrets are hidden on your device before anything is saved.',
    '',
    'Quick start (30 seconds):',
    `  1. curl -fsSL ${baseOrigin}/install.sh | sh`,
    '  2. vigill setup',
    '',
    `Open your workspace: ${baseOrigin}/app`,
    '',
    '— Vigill (hello@vigill.dev)',
  ].join('\n');

  const bodyHtml = [
    renderSectionLabel('Quick start in 30 seconds'),
    renderCodeSlab([`curl -fsSL ${baseOrigin}/install.sh | sh`, 'vigill setup']),
    renderCallout({
      tone: 'accent',
      title: 'Private before it saves',
      body: 'API keys and credentials are hidden on your laptop automatically, and synced notes are end-to-end encrypted before leaving your device.',
    }),
  ].join('');

  return {
    subject,
    text,
    html: renderEmailShell({
      preheader: 'Your Vigill account is ready — connect your AI coding tools in 30 seconds.',
      badgeText: 'WELCOME',
      badgeBg: TOKENS.darkPrimaryContainer,
      badgeColor: TOKENS.darkOnPrimaryContainer,
      heading: `Welcome to Vigill, ${name}.`,
      lead: 'Your workspace is ready. Run two commands to connect Claude Code, Cursor, Codex, Antigravity, Windsurf, and OpenCode to one shared memory.',
      bodyHtml,
      cta: { label: 'Open Vigill Workspace', url: `${baseOrigin}/app`, variant: 'primary' },
      secondaryNote: 'Questions or setup hiccups? Reply directly to this email or write to hello@vigill.dev.',
      origin: baseOrigin,
    }),
  };
}

// 2. Team Member Invitation
export function buildTeamInviteEmail({
  inviteeName = 'there',
  inviterEmail = '',
  orgName = 'your team',
  role = 'member',
  origin = 'https://vigill.dev',
}) {
  const baseOrigin = normalizeOrigin(origin);
  const roleLabel = String(role || 'member').trim().toUpperCase();
  const subject = `You've been invited to ${orgName} on Vigill`;
  const text = [
    `Hi ${inviteeName},`,
    '',
    `${inviterEmail || 'A teammate'} invited you to join "${orgName}" on Vigill as a ${role}.`,
    '',
    'Organization: ' + orgName,
    'Role: ' + roleLabel,
    'Invited by: ' + (inviterEmail || 'Team admin'),
    '',
    'Generate your team encryption keys:',
    '  vigill team identity',
    '',
    `Open Team Vaults: ${baseOrigin}/app/teams`,
    '',
    '— Vigill (hello@vigill.dev)',
  ].join('\n');

  const bodyHtml = [
    renderSpecTable([
      { label: 'Organization', value: orgName },
      { label: 'Role', value: roleLabel, mono: true },
      { label: 'Invited by', value: inviterEmail || 'Team admin', mono: true },
    ]),
    renderSectionLabel('Share your team identity'),
    renderCodeSlab(['vigill team identity']),
    renderCallout({
      tone: 'cool',
      title: 'Personal notes stay private',
      body: 'Joining a team vault never exposes your personal workspace. Only explicitly shared decisions sync via end-to-end encrypted envelopes.',
    }),
  ].join('');

  return {
    subject,
    text,
    html: renderEmailShell({
      preheader: `${inviterEmail || 'A teammate'} invited you to join ${orgName} on Vigill.`,
      badgeText: 'TEAM INVITE',
      badgeBg: TOKENS.darkPrimaryContainer,
      badgeColor: TOKENS.darkOnPrimaryContainer,
      heading: `Join ${orgName} on Vigill.`,
      lead: `${inviterEmail || 'A teammate'} invited you to share verified engineering decisions and dead ends inside an encrypted team vault.`,
      bodyHtml,
      cta: { label: 'Open Team Vaults', url: `${baseOrigin}/app/teams`, variant: 'primary' },
      secondaryNote: 'If you were not expecting this invitation, you can safely ignore this email.',
      origin: baseOrigin,
    }),
  };
}

// 3. New Device Paired Alert
export function buildDevicePairedEmail({
  name = 'there',
  deviceName = 'Developer Machine',
  platform = 'unknown',
  keyFingerprint = '',
  pairedAt = '',
  origin = 'https://vigill.dev',
}) {
  const baseOrigin = normalizeOrigin(origin);
  const platformLabel = PLATFORM_LABELS[platform] || platform || 'Unknown';
  const when = formatUtcTimestamp(pairedAt);
  const subject = `New device connected to Vigill: ${deviceName}`;
  const text = [
    `Hi ${name},`,
    '',
    'A new computer was just paired with your Vigill Cloud account:',
    '',
    `  Device:      ${deviceName}`,
    `  Platform:    ${platformLabel}`,
    `  Fingerprint: ${keyFingerprint || 'n/a'}`,
    `  Time:        ${when}`,
    '',
    'If this was you, no action is needed.',
    `If you do not recognize this machine, revoke it immediately at ${baseOrigin}/app/devices.`,
    '',
    '— Vigill (hello@vigill.dev)',
  ].join('\n');

  const bodyHtml = [
    renderSpecTable([
      { label: 'Device', value: deviceName },
      { label: 'Platform', value: platformLabel },
      { label: 'Key fingerprint', value: keyFingerprint || 'n/a', mono: true, color: TOKENS.primary },
      { label: 'Paired at', value: when, mono: true },
    ]),
    renderCallout({
      tone: 'warn',
      title: 'Wasn’t you?',
      body: 'Open Devices and click Revoke to immediately cut off cloud sync access for this machine. Your local notes on other devices remain safe.',
    }),
  ].join('');

  return {
    subject,
    text,
    html: renderEmailShell({
      preheader: `${deviceName} (${platformLabel}) was paired with your Vigill account.`,
      badgeText: 'NEW DEVICE',
      badgeBg: TOKENS.darkPrimaryContainer,
      badgeColor: TOKENS.darkOnPrimaryContainer,
      heading: 'A new device was paired.',
      lead: `Hi ${name}, a machine just completed browser pairing and can now sync end-to-end encrypted memories with your account.`,
      bodyHtml,
      cta: { label: 'Manage Devices', url: `${baseOrigin}/app/devices`, variant: 'dark' },
      secondaryNote: 'Vigill Cloud only stores ciphertext — pairing a device never exposes readable notes on our servers.',
      origin: baseOrigin,
    }),
  };
}

// 4. Device Revoked / Removed Alert
export function buildDeviceRevokedEmail({
  name = 'there',
  deviceName = 'Developer Machine',
  keyFingerprint = '',
  action = 'revoked',
  revokedAt = '',
  origin = 'https://vigill.dev',
}) {
  const baseOrigin = normalizeOrigin(origin);
  const verb = action === 'deleted' ? 'removed' : 'revoked';
  const when = formatUtcTimestamp(revokedAt);
  const subject = `Device ${verb} from Vigill: ${deviceName}`;
  const text = [
    `Hi ${name},`,
    '',
    `The following device was ${verb} from your Vigill Cloud account:`,
    '',
    `  Device:      ${deviceName}`,
    `  Fingerprint: ${keyFingerprint || 'n/a'}`,
    `  Action:      ${verb.toUpperCase()}`,
    `  Time:        ${when}`,
    '',
    'All cloud sync refresh tokens for this device have been invalidated immediately.',
    'Local files on the machine itself are not modified.',
    '',
    `Review devices: ${baseOrigin}/app/devices`,
    '',
    '— Vigill (hello@vigill.dev)',
  ].join('\n');

  const bodyHtml = [
    renderSpecTable([
      { label: 'Device', value: deviceName },
      { label: 'Key fingerprint', value: keyFingerprint || 'n/a', mono: true },
      { label: 'Action', value: verb.toUpperCase(), mono: true, color: TOKENS.danger },
      { label: 'Time', value: when, mono: true },
    ]),
    renderCallout({
      tone: 'accent',
      title: 'Cloud sync tokens invalidated',
      body: 'This device can no longer pull or push encrypted notes. Local notes on your other approved machines are completely unaffected.',
    }),
  ].join('');

  return {
    subject,
    text,
    html: renderEmailShell({
      preheader: `${deviceName} was ${verb} and its cloud sync tokens were invalidated.`,
      badgeText: verb === 'removed' ? 'DEVICE REMOVED' : 'DEVICE REVOKED',
      badgeBg: TOKENS.dangerSoft,
      badgeColor: TOKENS.danger,
      heading: `Device ${verb}.`,
      lead: `Hi ${name}, cloud sync access for ${deviceName} has been shut off immediately.`,
      bodyHtml,
      cta: { label: 'Review Devices', url: `${baseOrigin}/app/devices`, variant: 'dark' },
      secondaryNote: 'Did not make this change? Rotate your password immediately in Settings and email hello@vigill.dev.',
      origin: baseOrigin,
    }),
  };
}

// 5. Password Changed Security Alert
export function buildPasswordChangedEmail({
  name = 'there',
  changedAt = '',
  origin = 'https://vigill.dev',
}) {
  const baseOrigin = normalizeOrigin(origin);
  const when = formatUtcTimestamp(changedAt);
  const subject = 'Security alert: your Vigill password was changed';
  const text = [
    `Hi ${name},`,
    '',
    `Your Vigill Cloud account password was updated on ${when}.`,
    'All previously active refresh sessions were signed out automatically.',
    '',
    'If this was you, no action is needed.',
    `If you did NOT change your password, contact hello@vigill.dev immediately and review your devices at ${baseOrigin}/app/devices.`,
    '',
    '— Vigill (hello@vigill.dev)',
  ].join('\n');

  const bodyHtml = [
    renderSpecTable([
      { label: 'Event', value: 'Password updated', mono: true },
      { label: 'Sessions', value: 'All prior refresh tokens revoked' },
      { label: 'Timestamp', value: when, mono: true },
    ]),
    renderCallout({
      tone: 'danger',
      title: 'Did not make this change?',
      body: 'Reply immediately to hello@vigill.dev so we can lock down your account, and review all connected machines in your Devices panel.',
    }),
  ].join('');

  return {
    subject,
    text,
    html: renderEmailShell({
      preheader: 'Your Vigill password was updated and prior sessions were signed out.',
      badgeText: 'SECURITY ALERT',
      badgeBg: TOKENS.dangerSoft,
      badgeColor: TOKENS.danger,
      heading: 'Your password was changed.',
      lead: `Hi ${name}, your Vigill Cloud password was updated and previous refresh sessions were invalidated for your protection.`,
      bodyHtml,
      cta: { label: 'Open Security Settings', url: `${baseOrigin}/app/settings`, variant: 'dark' },
      secondaryNote: 'Changing your account password does not modify your local notes on disk.',
      origin: baseOrigin,
    }),
  };
}

// 6. Cloud Ciphertext Wiped Confirmation
export function buildCloudWipedEmail({
  name = 'there',
  deletedCount = 0,
  wipedAt = '',
  origin = 'https://vigill.dev',
}) {
  const baseOrigin = normalizeOrigin(origin);
  const when = formatUtcTimestamp(wipedAt);
  const count = Number(deletedCount || 0);
  const subject = 'Vigill cloud ciphertext wiped';
  const text = [
    `Hi ${name},`,
    '',
    `All ${count} encrypted sync bundle${count === 1 ? '' : 's'} were permanently deleted from Vigill Cloud on ${when}.`,
    '',
    'Your local notes on each laptop remain completely intact.',
    'To re-upload a fresh encrypted snapshot anytime, run:',
    '  vigill remote sync',
    '',
    '— Vigill (hello@vigill.dev)',
  ].join('\n');

  const bodyHtml = [
    renderSpecTable([
      { label: 'Encrypted items deleted', value: `${count}`, mono: true, color: TOKENS.danger },
      { label: 'Local notes', value: 'Untouched on your devices', color: TOKENS.ok },
      { label: 'Timestamp', value: when, mono: true },
    ]),
    renderSectionLabel('Re-sync whenever you are ready'),
    renderCodeSlab(['vigill remote sync']),
  ].join('');

  return {
    subject,
    text,
    html: renderEmailShell({
      preheader: `${count} encrypted cloud sync bundle${count === 1 ? '' : 's'} deleted. Local notes untouched.`,
      badgeText: 'DATA WIPED',
      badgeBg: TOKENS.warnSoft,
      badgeColor: TOKENS.warn,
      heading: 'Cloud ciphertext wiped.',
      lead: `Hi ${name}, all encrypted backup files stored on Vigill Cloud have been permanently deleted.`,
      bodyHtml,
      cta: { label: 'Open Settings', url: `${baseOrigin}/app/settings`, variant: 'dark' },
      secondaryNote: 'If you did not trigger this wipe, please email hello@vigill.dev and revoke any unfamiliar devices.',
      origin: baseOrigin,
    }),
  };
}

// 7. Billing / Plan Updated (Upgraded or Canceled)
export function buildBillingEventEmail({
  name = 'there',
  kind = 'upgraded',
  plan = 'pro',
  amountCents = 0,
  currency = 'usd',
  maxDevices = 2,
  maxBundles = 100,
  origin = 'https://vigill.dev',
}) {
  const baseOrigin = normalizeOrigin(origin);
  const planName = PLAN_LABELS[String(plan || 'free').toLowerCase()] || String(plan || 'Starter');
  const devicesLabel = Number(maxDevices) > 0 ? `${maxDevices} devices` : 'Unlimited';
  const memoriesLabel = Number(maxBundles) > 0 ? `${maxBundles} bundles` : 'Unlimited';
  const isUpgrade = kind !== 'canceled';
  const subject = isUpgrade
    ? `Your Vigill ${planName} plan is active`
    : 'Your Vigill subscription was canceled';

  const amountStr = formatMoney(amountCents, currency);
  const text = isUpgrade
    ? [
        `Hi ${name},`,
        '',
        `Thanks for upgrading! Your Vigill ${planName} plan is now active.`,
        '',
        `  Plan:           ${planName}`,
        `  Amount charged: ${amountStr}`,
        `  Device limit:   ${devicesLabel}`,
        `  Memories:       ${memoriesLabel}`,
        '',
        `Manage billing: ${baseOrigin}/app/billing`,
        '',
        '— Vigill (hello@vigill.dev)',
      ].join('\n')
    : [
        `Hi ${name},`,
        '',
        'Your paid Vigill subscription has been canceled and your account has returned to the Starter plan.',
        '',
        `  Plan:         Starter`,
        `  Device limit: ${devicesLabel}`,
        `  Memories:     ${memoriesLabel}`,
        '',
        'Your local Vigill memory remains free forever and keeps working offline.',
        `Manage billing: ${baseOrigin}/app/billing`,
        '',
        '— Vigill (hello@vigill.dev)',
      ].join('\n');

  const rows = isUpgrade
    ? [
        { label: 'Active plan', value: planName, color: TOKENS.primary },
        { label: 'Amount charged', value: amountStr, mono: true },
        { label: 'Device quota', value: devicesLabel, mono: true },
        { label: 'Memories', value: memoriesLabel, mono: true },
      ]
    : [
        { label: 'Active plan', value: 'Starter' },
        { label: 'Device quota', value: devicesLabel, mono: true },
        { label: 'Memories', value: memoriesLabel, mono: true },
      ];

  const bodyHtml = [
    renderSpecTable(rows),
    renderCallout({
      tone: isUpgrade ? 'ok' : 'warn',
      title: isUpgrade ? 'Included immediately' : 'Local memory stays unlocked',
      body: isUpgrade
        ? 'Expanded device quotas and Managed Cloud Dream consolidation across all 7 open-weight models are active right away.'
        : 'All local notes, cross-tool handoffs, and 2-device encrypted sync keep working at $0. You can upgrade again anytime.',
    }),
  ].join('');

  return {
    subject,
    text,
    html: renderEmailShell({
      preheader: isUpgrade
        ? `Vigill ${planName} is live with expanded device limits and Managed Cloud Dreaming.`
        : 'Your account returned to Starter. Local memory remains free forever.',
      badgeText: isUpgrade ? `${planName.toUpperCase()} ACTIVE` : 'PLAN CANCELED',
      badgeBg: isUpgrade ? TOKENS.okSoft : TOKENS.warnSoft,
      badgeColor: isUpgrade ? TOKENS.ok : TOKENS.warn,
      heading: isUpgrade ? `Vigill ${planName} is active.` : 'Subscription canceled.',
      lead: isUpgrade
        ? `Hi ${name}, thank you for supporting Vigill. Your upgraded plan limits are active immediately.`
        : `Hi ${name}, your paid subscription has ended and your account has returned to the Starter plan.`,
      bodyHtml,
      cta: { label: 'View Billing', url: `${baseOrigin}/app/billing`, variant: isUpgrade ? 'primary' : 'dark' },
      secondaryNote: 'Need an invoice or have billing questions? Reply to this email or write to hello@vigill.dev.',
      origin: baseOrigin,
    }),
  };
}

// 8. Contact / Sales Inquiry Notification (Sent to Operator Inbox)
export function buildContactInquiryEmail({
  id = '',
  name = '',
  email = '',
  teamSize = '1-5',
  topic = 'support',
  message = '',
  origin = 'https://vigill.dev',
}) {
  const baseOrigin = normalizeOrigin(origin);
  const topicLabel = TOPIC_LABELS[topic] || String(topic || 'Support');
  const subject = `[Vigill ${topicLabel}] ${name}`;
  const text = [
    `Inquiry ID: ${id}`,
    `Topic:      ${topicLabel}`,
    `Team size:  ${teamSize}`,
    `From:       ${name} <${email}>`,
    '',
    '---',
    message,
    '---',
    '',
    `Reply directly to this email to respond to ${email}.`,
  ].join('\n');

  const bodyHtml = [
    renderSpecTable([
      { label: 'Inquiry ID', value: id, mono: true },
      { label: 'Topic', value: topicLabel },
      { label: 'Team size', value: `${teamSize} developers`, mono: true },
      { label: 'From', value: `${name} <${email}>`, mono: true, color: TOKENS.primary },
    ]),
    renderSectionLabel('Message'),
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:separate;background-color:${TOKENS.surfaceLow};border:1px solid ${TOKENS.border};border-radius:16px;margin:0 0 18px 0;">
      <tr>
        <td style="padding:16px 18px;font-family:${FONT_SANS};font-size:14px;font-weight:400;line-height:1.65;color:${TOKENS.fg};white-space:pre-wrap;word-break:break-word;">${escapeHtml(message)}</td>
      </tr>
    </table>`,
    renderCallout({
      tone: 'accent',
      title: 'Direct reply ready',
      body: `Reply-To is set to ${email}. Hit Reply in your inbox to respond directly to ${name}.`,
    }),
  ].join('');

  return {
    subject,
    text,
    html: renderEmailShell({
      preheader: `New ${topicLabel} message from ${name} (${email})`,
      badgeText: topicLabel.toUpperCase(),
      badgeBg:
        topic === 'security'
          ? TOKENS.dangerSoft
          : topic === 'enterprise'
          ? TOKENS.warnSoft
          : TOKENS.darkPrimaryContainer,
      badgeColor:
        topic === 'security'
          ? TOKENS.danger
          : topic === 'enterprise'
          ? TOKENS.warn
          : TOKENS.darkOnPrimaryContainer,
      heading: `New inquiry from ${name}.`,
      lead: `Submitted via vigill.dev (${id}).`,
      bodyHtml,
      cta: {
        label: `Reply to ${name}`,
        url: `mailto:${email}?subject=${encodeURIComponent(`Re: ${subject}`)}`,
        variant: 'primary',
      },
      origin: baseOrigin,
      footerNote: 'Operator notification from vigill.dev support & contact form.',
    }),
  };
}

export function sanitizeInboundHtml(rawHtml) {
  let clean = String(rawHtml || '');
  if (!clean.trim()) return '';
  clean = clean.replace(/<(script|style|iframe|object|embed|form|svg|noscript|template)[^>]*>[\s\S]*?<\/\1>/gi, '');
  clean = clean.replace(/<(?:script|style|iframe|object|embed|form|input|button|select|textarea|meta|link|base|svg|img)[^>]*\/?>/gi, '');
  clean = clean.replace(/<\/(?:script|style|iframe|object|embed|form|svg)>/gi, '');
  clean = clean.replace(/\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');
  clean = clean.replace(/\bhref\s*=\s*(["'])\s*([^"']*)\1/gi, (_m, q, url) => {
    const trimmed = String(url || '').trim();
    if (/^(?:https?:\/\/|mailto:)/i.test(trimmed)) {
      return `href=${q}${escapeHtml(trimmed)}${q}`;
    }
    return `href=${q}#${q}`;
  });
  return clean.trim();
}

// 9. Personal / Support Outbound Email (Composed from work.vigill.dev Outbox)
export function buildPersonalOutboundEmail({
  senderName = 'Vigill',
  senderEmail = 'hello@vigill.dev',
  subject = '(no subject)',
  bodyText = '',
  quotedText = '',
  quotedFrom = '',
  quotedDate = '',
  origin = 'https://vigill.dev',
}) {
  const baseOrigin = normalizeOrigin(origin);
  const safeSubject = String(subject || '(no subject)').trim() || '(no subject)';
  const safeSenderName = String(senderName || 'Vigill').trim() || 'Vigill';
  const safeSenderEmail = String(senderEmail || 'hello@vigill.dev').trim().toLowerCase() || 'hello@vigill.dev';
  const rawBody = String(bodyText || '').replace(/\r\n/g, '\n').trim();

  const paragraphsHtml = rawBody
    ? rawBody
        .split(/\n{2,}/)
        .map(
          (para) =>
            `<p style="margin:0 0 16px 0;font-family:${FONT_SANS};font-size:15px;font-weight:400;line-height:1.68;color:${TOKENS.fg};white-space:pre-wrap;word-break:break-word;">${escapeHtml(para)}</p>`
        )
        .join('')
    : `<p style="margin:0 0 16px 0;font-family:${FONT_SANS};font-size:15px;line-height:1.68;color:${TOKENS.muted};">(empty message)</p>`;

  const cleanQuoted = String(quotedText || '').replace(/\r\n/g, '\n').trim();
  const quoteAttribution = [
    quotedDate ? `On ${formatUtcTimestamp(quotedDate)}` : '',
    quotedFrom ? `${quotedFrom} wrote:` : 'Previous message:',
  ]
    .filter(Boolean)
    .join(', ');

  const quotedHtmlBlock = cleanQuoted
    ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:separate;margin:20px 0 0 0;border-top:1px solid ${TOKENS.border};">
        <tr>
          <td style="padding:16px 0 0 0;">
            <div style="font-family:${FONT_SANS};font-size:12px;font-weight:500;color:${TOKENS.muted};margin:0 0 8px 0;">${escapeHtml(quoteAttribution)}</div>
            <div style="padding:12px 16px;background-color:${TOKENS.surfaceLow};border:1px solid ${TOKENS.border};border-radius:12px;font-family:${FONT_SANS};font-size:13.5px;line-height:1.6;color:${TOKENS.muted};white-space:pre-wrap;word-break:break-word;">${escapeHtml(cleanQuoted)}</div>
          </td>
        </tr>
      </table>`
    : '';

  const textParts = [rawBody || '(empty message)', '', `— ${safeSenderName}`, `${safeSenderEmail} · ${baseOrigin.replace(/^https?:\/\//, '')}`];
  if (cleanQuoted) {
    textParts.push(
      '',
      quoteAttribution,
      ...cleanQuoted.split('\n').map((line) => `> ${line}`)
    );
  }

  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <meta name="x-apple-disable-message-reformatting" />
  <meta name="color-scheme" content="light" />
  <title>${escapeHtml(safeSubject)}</title>
</head>
<body style="margin:0;padding:0;background-color:${TOKENS.bg};color:${TOKENS.fg};font-family:${FONT_SANS};-webkit-font-smoothing:antialiased;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${TOKENS.bg}" style="width:100%;background-color:${TOKENS.bg};border-collapse:collapse;">
    <tr>
      <td align="center" style="padding:28px 16px 36px 16px;">
        <table role="presentation" align="center" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;margin:0 auto;border-collapse:separate;border-spacing:0;background-color:${TOKENS.card};border:1px solid ${TOKENS.border};border-radius:20px;overflow:hidden;">
          <tr>
            <td style="padding:28px 28px 22px 28px;background-color:${TOKENS.card};">
              ${paragraphsHtml}
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:collapse;margin-top:8px;">
                <tr>
                  <td style="padding-top:14px;border-top:1px solid ${TOKENS.border};font-family:${FONT_SANS};font-size:13px;line-height:1.55;color:${TOKENS.muted};">
                    <strong style="font-weight:600;color:${TOKENS.fg};">${escapeHtml(safeSenderName)}</strong><br />
                    <a href="mailto:${escapeHtml(safeSenderEmail)}" style="color:${TOKENS.primary};text-decoration:none;">${escapeHtml(safeSenderEmail)}</a>
                    &nbsp;&middot;&nbsp;
                    <a href="${escapeHtml(baseOrigin)}" target="_blank" rel="noopener noreferrer" style="color:${TOKENS.muted};text-decoration:none;">vigill.dev</a>
                  </td>
                </tr>
              </table>
              ${quotedHtmlBlock}
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  return {
    subject: safeSubject,
    text: textParts.join('\n'),
    html,
  };
}

// 10. Account Deleted Confirmation
export function buildAccountDeletedEmail({ name, email, origin }) {
  const baseOrigin = normalizeOrigin(origin);
  const safeName = String(name || 'there').trim() || 'there';
  const deletedAt = formatUtcTimestamp(new Date().toISOString());

  const text = [
    `Hi ${safeName},`,
    '',
    'Your Vigill Cloud account and associated cloud data have been permanently deleted.',
    `Account email: ${email}`,
    `Deleted at: ${deletedAt}`,
    '',
    'What was removed:',
    '  - Your profile, sessions, device records, and encrypted cloud sync backups',
    '  - Your Dream config/run logs and owned team vaults',
    '',
    'Your local notes on your laptops were NOT touched.',
    '',
    'Questions? Email privacy@vigill.dev',
    '',
    '— Vigill (support@vigill.dev)',
  ].join('\n');

  const bodyHtml = [
    renderSpecTable([
      { label: 'Account', value: email, mono: true },
      { label: 'Status', value: 'Permanently deleted', color: TOKENS.danger },
      { label: 'Deleted at', value: deletedAt, mono: true },
    ]),
    renderCallout({
      tone: 'warn',
      title: 'Local notes preserved',
      body: 'Only Vigill Cloud account records and encrypted backups were erased. Your local notes on your devices remain intact until you remove them locally.',
    }),
  ].join('');

  return {
    subject: 'Your Vigill Cloud account has been deleted',
    text,
    html: renderEmailShell({
      preheader: `Confirmation that ${email} and all cloud data were deleted.`,
      badgeText: 'ACCOUNT DELETED',
      badgeBg: TOKENS.dangerSoft,
      badgeColor: TOKENS.danger,
      heading: 'Your cloud account is deleted.',
      lead: `Hi ${safeName}, this confirms we permanently erased your Vigill Cloud profile, device records, and encrypted backups under your right to erasure.`,
      bodyHtml,
      secondaryNote: 'If you did not request this deletion, contact support@vigill.dev immediately.',
      origin: baseOrigin,
      footerNote: 'Final confirmation sent to the deleted account email. No further emails will be sent.',
    }),
  };
}

// 11. Email OTP Verification / Password Reset / Step-Up Security Code
export function buildEmailOtpEmail({ name, code, purpose = 'verify_email', expiresMinutes = 10, origin }) {
  const baseOrigin = normalizeOrigin(origin);
  const safeName = String(name || 'there').trim() || 'there';
  const safeCode = String(code || '').trim();
  const safeMins =
    Number.isFinite(Number(expiresMinutes)) && Number(expiresMinutes) > 0
      ? Math.floor(Number(expiresMinutes))
      : 10;

  const metaByPurpose = {
    verify_email: {
      subject: 'Your Vigill verification code',
      badge: 'VERIFY EMAIL',
      badgeBg: TOKENS.darkPrimaryContainer,
      badgeColor: TOKENS.darkOnPrimaryContainer,
      heading: 'Verify your email address.',
      lead: `Hi ${safeName}, enter the 6-digit code below in Vigill to verify your email and enable multi-device encrypted sync.`,
      preheader: `Your Vigill verification code expires in ${safeMins} minutes.`,
    },
    reset_password: {
      subject: 'Reset your Vigill password',
      badge: 'PASSWORD RESET',
      badgeBg: TOKENS.warnSoft,
      badgeColor: TOKENS.warn,
      heading: 'Reset your password.',
      lead: `Hi ${safeName}, use this 6-digit code to finish resetting your Vigill Cloud password. Other active sessions sign out automatically.`,
      preheader: `Your Vigill password reset code expires in ${safeMins} minutes.`,
    },
    step_up: {
      subject: 'Confirm your Vigill security action',
      badge: 'SECURITY CODE',
      badgeBg: TOKENS.warnSoft,
      badgeColor: TOKENS.warn,
      heading: 'Confirm this security action.',
      lead: `Hi ${safeName}, enter the 6-digit code below to confirm your requested sensitive action in Vigill.`,
      preheader: `Your Vigill security confirmation code expires in ${safeMins} minutes.`,
    },
  };
  const meta = metaByPurpose[purpose] || metaByPurpose.verify_email;

  const text = [
    `Hi ${safeName},`,
    '',
    meta.lead.replace(`Hi ${safeName}, `, ''),
    '',
    `Code: ${safeCode}`,
    `Expires in: ${safeMins} minutes`,
    '',
    'If you did not request this code, you can safely ignore this email.',
    '',
    '— Vigill (support@vigill.dev)',
  ].join('\n');

  const bodyHtml = [
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:separate;background-color:${TOKENS.darkSurfaceLow};border:1px solid ${TOKENS.darkBorder};border-radius:16px;margin:0 0 20px 0;">
      <tr>
        <td align="center" style="padding:22px 18px;">
          <div style="font-family:${FONT_SANS};font-size:11px;font-weight:600;letter-spacing:0.08em;text-transform:uppercase;color:${TOKENS.darkMuted};margin:0 0 8px 0;">6-Digit Verification Code</div>
          <div style="font-family:${FONT_MONO};font-size:32px;font-weight:600;letter-spacing:0.28em;color:${TOKENS.darkFg};font-variant-numeric:tabular-nums;">${escapeHtml(safeCode)}</div>
        </td>
      </tr>
    </table>`,
    renderSpecTable([
      { label: 'Expires in', value: `${safeMins} minutes`, mono: true },
      { label: 'Purpose', value: purpose.replace(/_/g, ' '), mono: true },
    ]),
    renderCallout({
      tone: 'accent',
      title: 'Keep this code private',
      body: 'Vigill will never ask you to share this code over chat, phone, or email. If you did not request it, you can safely ignore this message.',
    }),
  ].join('');

  return {
    subject: meta.subject,
    text,
    html: renderEmailShell({
      preheader: meta.preheader,
      badgeText: meta.badge,
      badgeBg: meta.badgeBg,
      badgeColor: meta.badgeColor,
      heading: meta.heading,
      lead: meta.lead,
      bodyHtml,
      secondaryNote: 'Need help? Reply to support@vigill.dev.',
      origin: baseOrigin,
      footerNote: 'Automated security email from Vigill Cloud.',
    }),
  };
}

// 12. Security Alert (Token Reuse / Suspicious Activity / Lockout)
export function buildSecurityAlertEmail({ name, title, detail, occurredAt, origin }) {
  const baseOrigin = normalizeOrigin(origin);
  const safeName = String(name || 'there').trim() || 'there';
  const safeTitle = String(title || 'Security activity detected').trim();
  const safeDetail = String(
    detail ||
      'We noticed unusual session activity on your account and revoked affected sessions as a precaution.'
  ).trim();
  const tsLabel = formatUtcTimestamp(occurredAt || new Date().toISOString());

  const text = [
    `Hi ${safeName},`,
    '',
    safeTitle,
    safeDetail,
    `Time: ${tsLabel}`,
    '',
    `Review your account and active devices: ${baseOrigin}/app/settings`,
    '',
    '— Vigill Security (support@vigill.dev)',
  ].join('\n');

  const bodyHtml = [
    renderSpecTable([
      { label: 'Alert', value: safeTitle, color: TOKENS.danger },
      { label: 'Time', value: tsLabel, mono: true },
      { label: 'Action', value: `${baseOrigin}/app/settings`, mono: true, color: TOKENS.primary },
    ]),
    renderCallout({
      tone: 'danger',
      title: 'Recommended action',
      body: safeDetail,
    }),
  ].join('');

  return {
    subject: `Vigill security alert: ${safeTitle}`,
    text,
    html: renderEmailShell({
      preheader: `${safeTitle} — review your Vigill Cloud security settings.`,
      badgeText: 'SECURITY ALERT',
      badgeBg: TOKENS.dangerSoft,
      badgeColor: TOKENS.danger,
      heading: safeTitle,
      lead: `Hi ${safeName}, we wanted to let you know about a security event on your Vigill Cloud account.`,
      bodyHtml,
      cta: { label: 'Review Security Settings', url: `${baseOrigin}/app/settings`, variant: 'dark' },
      secondaryNote: `Manage sessions and devices anytime at ${baseOrigin}/app/settings.`,
      origin: baseOrigin,
      footerNote: 'Automated security alert from Vigill Cloud.',
    }),
  };
}

// 12b. Mobile-to-Desktop Install Reminder Email
export function buildInstallReminderEmail({ osHint = 'unix', origin = 'https://vigill.dev' } = {}) {
  const baseOrigin = normalizeOrigin(origin);
  const unixCmd = `curl -fsSL ${baseOrigin}/install.sh | sh && vigill setup`;
  const winCmd = `irm ${baseOrigin}/install.ps1 | iex`;
  const preferredOs = String(osHint || 'unix').toLowerCase() === 'windows' ? 'windows' : 'unix';

  const text = [
    'Your Vigill install command (run on your laptop)',
    '',
    'Open a terminal on your computer and run:',
    '',
    preferredOs === 'windows'
      ? `Windows (PowerShell):\n${winCmd}\n\nmacOS / Linux / WSL:\n${unixCmd}`
      : `macOS / Linux / WSL:\n${unixCmd}\n\nWindows (PowerShell):\n${winCmd}`,
    '',
    'What you get in under a minute:',
    '- Connects Claude Code, Cursor, Codex, Antigravity, Windsurf, and OpenCode',
    '- Signs in once with a free Vigill account (required for all plans; Starter is $0, no credit card)',
    '- 39 ms median local recall with 0 LLM calls on save',
    '- Starter is free locally on 1 device (up to 100 active memories); Pro unlocks unlimited memories and post-quantum E2EE sync',
    '',
    `Docs: ${baseOrigin}/docs`,
    `Pricing: ${baseOrigin}/pricing`,
  ].join('\n');

  const renderCmd = (cmd, label) =>
    `<div style="margin:0 0 12px 0;padding:12px 14px;background:${TOKENS.darkBg};border:1px solid ${TOKENS.darkBorder};border-radius:12px;">` +
    `<div style="font-family:${FONT_SANS};font-size:11px;font-weight:600;color:${TOKENS.darkMuted};text-transform:uppercase;letter-spacing:0.06em;margin-bottom:6px;">${escapeHtml(label)}</div>` +
    `<pre style="margin:0;font-family:${FONT_MONO};font-size:13px;line-height:1.5;color:${TOKENS.darkFg};white-space:pre-wrap;word-break:break-all;">${escapeHtml(cmd)}</pre>` +
    `</div>`;
  const bodyHtml = [
    renderCmd(preferredOs === 'windows' ? winCmd : unixCmd, preferredOs === 'windows' ? 'Windows PowerShell' : 'macOS / Linux / WSL'),
    renderCmd(preferredOs === 'windows' ? unixCmd : winCmd, preferredOs === 'windows' ? 'macOS / Linux / WSL' : 'Windows PowerShell'),
    renderSpecTable([
      { label: 'Tools', value: 'Claude Code, Cursor, Codex, Antigravity, Windsurf, OpenCode' },
      { label: 'Performance', value: '39 ms median local recall · 0 LLM calls on save', mono: true },
      { label: 'Starter', value: 'Free locally on 1 device · 100 memories (free account required)' },
      { label: 'Pro', value: 'Unlimited memories + post-quantum E2EE sync (up to 25 devices)' },
    ]),
  ].join('');

  return {
    subject: 'Your Vigill install command (run on your laptop)',
    text,
    html: renderEmailShell({
      preheader: 'Run this one command on your laptop to link all 6 AI coding tools.',
      badgeText: 'INSTALL ON LAPTOP',
      badgeBg: TOKENS.primaryContainer,
      badgeColor: TOKENS.onPrimaryContainer,
      heading: 'Run Vigill on your laptop',
      lead: 'You asked to send the Vigill install command from your phone. Open a terminal on your computer and paste the command below.',
      bodyHtml,
      cta: { label: 'Read setup docs', url: `${baseOrigin}/docs`, variant: 'primary' },
      secondaryNote: `Compare Starter, Pro, and Plus anytime at ${baseOrigin}/pricing.`,
      origin: baseOrigin,
      footerNote: 'Sent because you requested an install link on vigill.dev.',
    }),
  };
}

// 13. Admin Portal Live Design Preview Catalog (All Transactional Templates)
export function buildAdminEmailPreviews(origin = 'https://vigill.dev') {
  const ts = '2026-12-27T00:45:00Z';
  return [
    {
      id: 'otp_verify',
      label: 'Email Verification OTP',
      category: 'otp_verify',
      ...buildEmailOtpEmail({ name: 'Ada', code: '482910', purpose: 'verify_email', expiresMinutes: 10, origin }),
    },
    {
      id: 'otp_reset',
      label: 'Password Reset OTP',
      category: 'otp_reset',
      ...buildEmailOtpEmail({ name: 'Ada', code: '739204', purpose: 'reset_password', expiresMinutes: 10, origin }),
    },
    {
      id: 'otp_step_up',
      label: 'Step-Up Security OTP',
      category: 'otp_step_up',
      ...buildEmailOtpEmail({ name: 'Ada', code: '615830', purpose: 'step_up', expiresMinutes: 10, origin }),
    },
    {
      id: 'welcome',
      label: 'Welcome Onboarding',
      category: 'welcome',
      ...buildWelcomeEmail({ name: 'Ada', origin }),
    },
    {
      id: 'device_paired',
      label: 'Device Paired',
      category: 'device_paired',
      ...buildDevicePairedEmail({
        name: 'Ada',
        deviceName: 'MacBook-Pro-M4',
        platform: 'macos-aarch64',
        keyFingerprint: '9f4c2e1b8a7d03c5',
        pairedAt: ts,
        origin,
      }),
    },
    {
      id: 'device_revoked',
      label: 'Device Revoked',
      category: 'device_revoked',
      ...buildDeviceRevokedEmail({
        name: 'Ada',
        deviceName: 'Old-ThinkPad-X1',
        keyFingerprint: '3a1f09d4c82b71e0',
        action: 'revoked',
        revokedAt: ts,
        origin,
      }),
    },
    {
      id: 'password_changed',
      label: 'Password Changed',
      category: 'password_changed',
      ...buildPasswordChangedEmail({ name: 'Ada', changedAt: ts, origin }),
    },
    {
      id: 'security_alert',
      label: 'Security Alert',
      category: 'security_alert',
      ...buildSecurityAlertEmail({
        name: 'Ada',
        title: 'Account temporarily locked after failed sign-ins',
        detail:
          'There were 5 consecutive failed sign-in attempts. Your account is locked for 15 minutes. If this was not you, reset your password right away.',
        occurredAt: ts,
        origin,
      }),
    },
    {
      id: 'billing_upgraded',
      label: 'Plan Upgraded (Pro)',
      category: 'billing',
      ...buildBillingEventEmail({
        name: 'Ada',
        kind: 'upgraded',
        plan: 'pro',
        amountCents: 1500,
        currency: 'usd',
        maxDevices: 25,
        maxBundles: 0,
        origin,
      }),
    },
    {
      id: 'billing_canceled',
      label: 'Subscription Canceled',
      category: 'billing',
      ...buildBillingEventEmail({
        name: 'Ada',
        kind: 'canceled',
        plan: 'free',
        maxDevices: 2,
        maxBundles: 0,
        origin,
      }),
    },
    {
      id: 'contact_inquiry',
      label: 'Support / Contact Inquiry',
      category: 'contact_inquiry',
      ...buildContactInquiryEmail({
        id: 'inq_98f2c1a4',
        name: 'Linus',
        email: 'linus@example.dev',
        teamSize: '10-25',
        topic: 'support',
        message: 'Quick question on syncing across macOS and Linux workstations.',
        origin,
      }),
    },
    {
      id: 'personal_outbound',
      label: 'Personal Outbox Reply',
      category: 'personal_outbox',
      ...buildPersonalOutboundEmail({
        senderName: 'Rajeev · Vigill',
        senderEmail: 'hello@vigill.dev',
        subject: 'Re: Question about Pro plan billing',
        bodyText:
          'Hi Linus,\n\nThanks for reaching out! Yes — one Pro subscription covers up to 25 active macOS, Linux, and Windows machines under your single Vigill account.\n\nLet me know if you hit any snags during setup.',
        quotedText: 'Hi team — loving Vigill across Claude Code and Cursor!',
        quotedFrom: 'developer@example.dev',
        quotedDate: ts,
        origin,
      }),
    },
    {
      id: 'cloud_wiped',
      label: 'Cloud Ciphertext Wiped',
      category: 'cloud_wiped',
      ...buildCloudWipedEmail({ name: 'Ada', deletedCount: 42, wipedAt: ts, origin }),
    },
    {
      id: 'account_deleted',
      label: 'Account Deleted',
      category: 'account_deleted',
      ...buildAccountDeletedEmail({ name: 'Ada', email: 'ada@example.dev', origin }),
    },
  ];
}

// 14. Internal RPC Template Dispatcher (used by vigill-work /internal/v1/email/send)
export function renderTransactionalTemplate(template, params = {}, origin = 'https://vigill.dev') {
  const p = { ...(params && typeof params === 'object' ? params : {}), origin };
  switch (template) {
    case 'welcome':
      return buildWelcomeEmail(p);
    case 'team_invite':
      return buildTeamInviteEmail(p);
    case 'device_paired':
      return buildDevicePairedEmail(p);
    case 'device_revoked':
      return buildDeviceRevokedEmail(p);
    case 'password_changed':
      return buildPasswordChangedEmail(p);
    case 'cloud_wiped':
      return buildCloudWipedEmail(p);
    case 'billing':
      return buildBillingEventEmail(p);
    case 'contact_inquiry':
      return buildContactInquiryEmail(p);
    case 'personal_outbound':
      return buildPersonalOutboundEmail(p);
    case 'account_deleted':
      return buildAccountDeletedEmail(p);
    case 'otp':
      return buildEmailOtpEmail(p);
    case 'security_alert':
      return buildSecurityAlertEmail(p);
    case 'install_reminder':
      return buildInstallReminderEmail(p);
    default:
      return null;
  }
}
