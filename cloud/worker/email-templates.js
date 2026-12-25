// Vigill Cloud — Neo-Brutalist Cross-Client Email Templates (Pure Web-Standard ES Module)
// Uses table-based layouts, inline styles, and zero inline <svg> for Gmail/Outlook/Apple Mail parity.

const FONT_SANS = "'Schibsted Grotesk', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";
const FONT_MONO = "'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace";

const COLORS = {
  paper: '#f4f1ea',
  card: '#ffffff',
  recessed: '#e8e3d8',
  ink: '#0d0d0d',
  inkSecondary: '#242424',
  inkMuted: '#4f4c45',
  bay: '#111111',
  bayElevated: '#1c1c1c',
  bayRule: '#3a3a3a',
  bayInk: '#f4f1ea',
  bayMuted: '#a6a298',
  vermilion: '#ff5a1f',
  vermilionText: '#b83708',
  vermilionSoft: '#ffe2d6',
  emerald: '#12804a',
  emeraldBay: '#34d399',
  emeraldSoft: '#d2f8e3',
  cobalt: '#1d4ed8',
  cobaltSoft: '#dbeafe',
  crimson: '#c81e1e',
  crimsonSoft: '#fee2e2',
  yellow: '#ffd600',
};

const CALLOUT_TONES = {
  yellow: { bg: COLORS.yellow, border: COLORS.ink, title: COLORS.ink, body: COLORS.inkSecondary },
  ok: { bg: COLORS.emeraldSoft, border: COLORS.ink, title: COLORS.emerald, body: COLORS.inkSecondary },
  danger: { bg: COLORS.crimsonSoft, border: COLORS.ink, title: COLORS.crimson, body: COLORS.inkSecondary },
  accent: { bg: COLORS.vermilionSoft, border: COLORS.ink, title: COLORS.vermilionText, body: COLORS.inkSecondary },
  cool: { bg: COLORS.cobaltSoft, border: COLORS.ink, title: COLORS.cobalt, body: COLORS.inkSecondary },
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

function renderCodeSlab(lines) {
  const items = Array.isArray(lines) ? lines : [lines];
  const rows = items
    .map((line) => {
      const text = typeof line === 'string' ? line : String(line?.cmd || '');
      const prefix = typeof line === 'object' && line?.prefix !== undefined ? line.prefix : '$';
      const prefixHtml = prefix
        ? `<span style="color:${COLORS.vermilion};font-weight:700;padding-right:8px;">${escapeHtml(prefix)}</span>`
        : '';
      return `<tr><td style="padding:3px 0;font-family:${FONT_MONO};font-size:13px;line-height:1.55;color:${COLORS.bayInk};word-break:break-all;">${prefixHtml}${escapeHtml(text)}</td></tr>`;
    })
    .join('');

  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:separate;background-color:${COLORS.bay};border:2px solid ${COLORS.ink};border-radius:2px;margin:0 0 20px 0;">
    <tr>
      <td style="padding:14px 16px;">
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
      const topBorder = idx === 0 ? '' : `border-top:2px solid ${COLORS.ink};`;
      const valStyle = row.mono
        ? `font-family:${FONT_MONO};font-size:12.5px;font-variant-numeric:tabular-nums;`
        : `font-family:${FONT_SANS};font-size:13.5px;font-weight:600;`;
      const valColor = row.color || COLORS.ink;
      return `<tr>
        <td width="38%" valign="top" style="width:38%;padding:10px 12px;background-color:${COLORS.paper};border-right:2px solid ${COLORS.ink};${topBorder}font-family:${FONT_MONO};font-size:11px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;color:${COLORS.inkMuted};line-height:1.45;">
          ${escapeHtml(row.label)}
        </td>
        <td valign="top" style="padding:10px 12px;background-color:${COLORS.card};${topBorder}${valStyle}color:${valColor};line-height:1.45;word-break:break-word;">
          ${escapeHtml(row.value)}
        </td>
      </tr>`;
    })
    .join('');

  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:collapse;border:2px solid ${COLORS.ink};margin:0 0 20px 0;">
    ${body}
  </table>`;
}

function renderCallout({ tone = 'yellow', title, body }) {
  const t = CALLOUT_TONES[tone] || CALLOUT_TONES.yellow;
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:separate;background-color:${t.bg};border:2px solid ${t.border};border-radius:2px;margin:0 0 20px 0;">
    <tr>
      <td style="padding:13px 16px;">
        ${title ? `<div style="font-family:${FONT_MONO};font-size:11px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;color:${t.title};margin:0 0 4px 0;">${escapeHtml(title)}</div>` : ''}
        <div style="font-family:${FONT_SANS};font-size:13.5px;font-weight:500;line-height:1.5;color:${t.body};">${escapeHtml(body)}</div>
      </td>
    </tr>
  </table>`;
}

function renderButton({ label, url, variant = 'primary' }) {
  const isDark = variant === 'dark';
  const bg = isDark ? COLORS.ink : COLORS.vermilion;
  const textColor = isDark ? COLORS.paper : COLORS.ink;
  const rightShadow = isDark ? COLORS.vermilion : COLORS.ink;
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate;margin:4px 0 20px 0;">
    <tr>
      <td align="center" bgcolor="${bg}" style="background-color:${bg};border:2px solid ${COLORS.ink};border-right:4px solid ${rightShadow};border-bottom:4px solid ${rightShadow};">
        <a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:11px 22px;font-family:${FONT_SANS};font-size:14px;font-weight:800;line-height:1.2;color:${textColor};text-decoration:none;">${escapeHtml(label)} &rarr;</a>
      </td>
    </tr>
  </table>`;
}

function renderEmailShell({
  preheader = '',
  badgeText = 'VIGILL',
  badgeBg = COLORS.yellow,
  badgeColor = COLORS.ink,
  heading = '',
  lead = '',
  bodyHtml = '',
  cta = null,
  secondaryNote = '',
  origin = 'https://vigill.dev',
  footerNote = 'Local-first shared memory for AI coding tools.',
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
<body style="margin:0;padding:0;background-color:${COLORS.paper};color:${COLORS.ink};font-family:${FONT_SANS};-webkit-font-smoothing:antialiased;">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;mso-hide:all;">${safePreheader}${preheaderSpacer}</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${COLORS.paper}" style="width:100%;background-color:${COLORS.paper};border-collapse:collapse;">
    <tr>
      <td align="center" style="padding:28px 14px 36px 14px;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;border-collapse:separate;background-color:${COLORS.card};border:2px solid ${COLORS.ink};border-right:5px solid ${COLORS.ink};border-bottom:5px solid ${COLORS.ink};">
          <!-- Header Band -->
          <tr>
            <td bgcolor="${COLORS.bay}" style="background-color:${COLORS.bay};border-bottom:2px solid ${COLORS.ink};padding:16px 24px;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:collapse;">
                <tr>
                  <td align="left" valign="middle">
                    <a href="${escapeHtml(baseOrigin)}" target="_blank" rel="noopener noreferrer" style="text-decoration:none;color:${COLORS.bayInk};">
                      <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;display:inline-table;">
                        <tr>
                          <td align="center" valign="middle" width="30" height="30" bgcolor="${COLORS.paper}" style="width:30px;height:30px;background-color:${COLORS.paper};border:2px solid ${COLORS.vermilion};border-radius:2px;font-family:${FONT_MONO};font-size:15px;font-weight:900;color:${COLORS.ink};line-height:26px;text-align:center;">V</td>
                          <td style="padding-left:10px;font-family:${FONT_SANS};font-size:17px;font-weight:900;letter-spacing:0.04em;color:${COLORS.bayInk};text-transform:uppercase;">VIGILL<span style="color:${COLORS.vermilion};">.</span></td>
                        </tr>
                      </table>
                    </a>
                  </td>
                  <td align="right" valign="middle">
                    <span style="display:inline-block;padding:4px 8px;background-color:${badgeBg};border:1px solid ${COLORS.ink};border-radius:2px;font-family:${FONT_MONO};font-size:10.5px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;color:${badgeColor};line-height:1.2;">${escapeHtml(badgeText)}</span>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Main Content -->
          <tr>
            <td style="padding:28px 24px 20px 24px;background-color:${COLORS.card};">
              ${heading ? `<h1 style="margin:0 0 12px 0;font-family:${FONT_SANS};font-size:24px;font-weight:900;line-height:1.15;letter-spacing:-0.025em;color:${COLORS.ink};">${escapeHtml(heading)}</h1>` : ''}
              ${lead ? `<p style="margin:0 0 20px 0;font-family:${FONT_SANS};font-size:15px;font-weight:500;line-height:1.58;color:${COLORS.inkSecondary};">${escapeHtml(lead)}</p>` : ''}
              ${bodyHtml}
              ${cta ? renderButton(cta) : ''}
              ${secondaryNote ? `<p style="margin:4px 0 0 0;font-family:${FONT_SANS};font-size:12.5px;font-weight:500;line-height:1.55;color:${COLORS.inkMuted};">${escapeHtml(secondaryNote)}</p>` : ''}
            </td>
          </tr>

          <!-- Footer Band -->
          <tr>
            <td bgcolor="${COLORS.recessed}" style="background-color:${COLORS.recessed};border-top:2px solid ${COLORS.ink};padding:16px 24px;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:collapse;">
                <tr>
                  <td align="left" valign="top" style="font-family:${FONT_MONO};font-size:11px;font-weight:700;color:${COLORS.ink};line-height:1.6;">
                    <a href="${escapeHtml(baseOrigin)}" style="color:${COLORS.ink};text-decoration:none;">vigill.dev</a>
                    &nbsp;&middot;&nbsp;
                    <a href="mailto:hello@vigill.dev" style="color:${COLORS.inkMuted};text-decoration:none;">hello@vigill.dev</a>
                  </td>
                  <td align="right" valign="top" style="font-family:${FONT_MONO};font-size:10.5px;font-weight:700;color:${COLORS.emerald};line-height:1.6;white-space:nowrap;">
                    XChaCha20-Poly1305 E2EE
                  </td>
                </tr>
                <tr>
                  <td colspan="2" style="padding-top:6px;font-family:${FONT_SANS};font-size:11.5px;font-weight:500;color:${COLORS.inkMuted};line-height:1.45;">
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
    'Your Vigill account is ready. Local memory is free forever, and secrets are scrubbed before anything leaves your machine.',
    '',
    'Quick start (30 seconds):',
    `  1. curl -fsSL ${baseOrigin}/install.sh | sh`,
    `  2. vigill login --server ${baseOrigin}`,
    '  3. vigill setup',
    '',
    `Open your console: ${baseOrigin}/app`,
    '',
    '— Vigill (hello@vigill.dev)',
  ].join('\n');

  const bodyHtml = [
    `<div style="font-family:${FONT_MONO};font-size:11px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;color:${COLORS.inkMuted};margin:0 0 8px 0;">30-Second Quick Start</div>`,
    renderCodeSlab([
      `curl -fsSL ${baseOrigin}/install.sh | sh`,
      `vigill login --server ${baseOrigin}`,
      'vigill setup',
    ]),
    renderCallout({
      tone: 'ok',
      title: 'Zero-Knowledge By Default',
      body: 'API keys and credentials are scrubbed locally, and synced backups are encrypted with XChaCha20-Poly1305 before leaving your laptop.',
    }),
  ].join('');

  return {
    subject,
    text,
    html: renderEmailShell({
      preheader: 'Your Vigill account is ready — link your AI coding tools in 30 seconds.',
      badgeText: 'WELCOME',
      badgeBg: COLORS.emeraldSoft,
      badgeColor: COLORS.ink,
      heading: `Welcome to Vigill, ${name}.`,
      lead: 'Your workspace is ready. Run three commands to link Claude Code, Cursor, Codex, Antigravity, Windsurf, and OpenCode into one self-cleaning memory.',
      bodyHtml,
      cta: { label: 'Open Vigill Console', url: `${baseOrigin}/app`, variant: 'primary' },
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
    `<div style="font-family:${FONT_MONO};font-size:11px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;color:${COLORS.inkMuted};margin:0 0 8px 0;">Share Your Team Keys</div>`,
    renderCodeSlab(['vigill team identity']),
    renderCallout({
      tone: 'cool',
      title: 'Personal Drafts Stay Private',
      body: 'Joining a team vault never exposes your local working branches. Only verified team decisions sync via X25519 encrypted envelopes.',
    }),
  ].join('');

  return {
    subject,
    text,
    html: renderEmailShell({
      preheader: `${inviterEmail || 'A teammate'} invited you to join ${orgName} on Vigill.`,
      badgeText: 'TEAM INVITE',
      badgeBg: COLORS.cobaltSoft,
      badgeColor: COLORS.ink,
      heading: `Join ${orgName} on Vigill.`,
      lead: `${inviterEmail || 'A teammate'} invited you to share verified engineering memory and dead ends inside an encrypted team vault.`,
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
      { label: 'Key fingerprint', value: keyFingerprint || 'n/a', mono: true, color: COLORS.cobalt },
      { label: 'Paired at', value: when, mono: true },
    ]),
    renderCallout({
      tone: 'yellow',
      title: 'Wasn’t You?',
      body: 'Open Devices and click Revoke to immediately cut off cloud sync tokens for this machine. Your local ledgers on other devices remain safe.',
    }),
  ].join('');

  return {
    subject,
    text,
    html: renderEmailShell({
      preheader: `${deviceName} (${platformLabel}) was paired with your Vigill account.`,
      badgeText: 'NEW DEVICE',
      badgeBg: COLORS.yellow,
      badgeColor: COLORS.ink,
      heading: 'A new device was paired.',
      lead: `Hi ${name}, a machine just completed browser pairing and can now sync encrypted memory bundles with your account.`,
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
      { label: 'Action', value: verb.toUpperCase(), mono: true, color: COLORS.crimson },
      { label: 'Time', value: when, mono: true },
    ]),
    renderCallout({
      tone: 'accent',
      title: 'Cloud Tokens Invalidated',
      body: 'This device can no longer pull or push encrypted bundles. Local history on your other approved machines is completely unaffected.',
    }),
  ].join('');

  return {
    subject,
    text,
    html: renderEmailShell({
      preheader: `${deviceName} was ${verb} and its cloud sync tokens were invalidated.`,
      badgeText: verb === 'removed' ? 'DEVICE REMOVED' : 'DEVICE REVOKED',
      badgeBg: COLORS.crimsonSoft,
      badgeColor: COLORS.crimson,
      heading: `Device ${verb}.`,
      lead: `Hi ${name}, cloud access for ${deviceName} has been shut off immediately.`,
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
      title: 'Did Not Make This Change?',
      body: 'Reply immediately to hello@vigill.dev so we can lock down your account, and review all connected machines in your Devices panel.',
    }),
  ].join('');

  return {
    subject,
    text,
    html: renderEmailShell({
      preheader: 'Your Vigill password was updated and prior sessions were signed out.',
      badgeText: 'SECURITY ALERT',
      badgeBg: COLORS.crimsonSoft,
      badgeColor: COLORS.crimson,
      heading: 'Your password was changed.',
      lead: `Hi ${name}, your Vigill Cloud password was updated and previous refresh sessions were invalidated for your protection.`,
      bodyHtml,
      cta: { label: 'Open Security Settings', url: `${baseOrigin}/app/settings`, variant: 'dark' },
      secondaryNote: 'Changing your account password does not affect your local Ed25519 encryption key (~/.vigill/key.ed25519).',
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
    'Your local ~/.vigill/ledger.jsonl files on each laptop remain completely intact.',
    'To re-upload a fresh encrypted snapshot anytime, run:',
    '  vigill remote sync',
    '',
    '— Vigill (hello@vigill.dev)',
  ].join('\n');

  const bodyHtml = [
    renderSpecTable([
      { label: 'Bundles deleted', value: `${count}`, mono: true, color: COLORS.crimson },
      { label: 'Local ledger', value: 'Untouched (~/.vigill/ledger.jsonl)', mono: true, color: COLORS.emerald },
      { label: 'Timestamp', value: when, mono: true },
    ]),
    `<div style="font-family:${FONT_MONO};font-size:11px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;color:${COLORS.inkMuted};margin:0 0 8px 0;">Re-Sync Whenever You’re Ready</div>`,
    renderCodeSlab(['vigill remote sync']),
  ].join('');

  return {
    subject,
    text,
    html: renderEmailShell({
      preheader: `${count} encrypted cloud sync bundle${count === 1 ? '' : 's'} deleted. Local ledgers untouched.`,
      badgeText: 'DATA WIPED',
      badgeBg: COLORS.vermilionSoft,
      badgeColor: COLORS.vermilionText,
      heading: 'Cloud ciphertext wiped.',
      lead: `Hi ${name}, all encrypted backup bundles stored on Vigill Cloud have been permanently deleted.`,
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
        { label: 'Active plan', value: planName, color: COLORS.emerald },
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
      tone: isUpgrade ? 'ok' : 'yellow',
      title: isUpgrade ? 'Included Now' : 'Local Memory Never Locked',
      body: isUpgrade
        ? 'Expanded device and encrypted bundle quotas plus managed stateless Vigill Dream consolidation are enabled immediately.'
        : 'All local history, AST anchors, and cross-tool MCP sync keep working on your machines at $0. You can upgrade again anytime.',
    }),
  ].join('');

  return {
    subject,
    text,
    html: renderEmailShell({
      preheader: isUpgrade
        ? `Vigill ${planName} is live with expanded limits and managed Dream.`
        : 'Your account returned to Starter. Local memory remains free forever.',
      badgeText: isUpgrade ? `${planName.toUpperCase()} ACTIVE` : 'PLAN CANCELED',
      badgeBg: isUpgrade ? COLORS.emeraldSoft : COLORS.yellow,
      badgeColor: COLORS.ink,
      heading: isUpgrade ? `Vigill ${planName} is active.` : 'Subscription canceled.',
      lead: isUpgrade
        ? `Hi ${name}, thank you for supporting Vigill. Your upgraded quotas are ready right away.`
        : `Hi ${name}, your paid subscription has ended and your account has been moved back to the Starter plan.`,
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
      { label: 'From', value: `${name} <${email}>`, mono: true, color: COLORS.cobalt },
    ]),
    `<div style="font-family:${FONT_MONO};font-size:11px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;color:${COLORS.inkMuted};margin:0 0 8px 0;">Message</div>`,
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:separate;background-color:${COLORS.paper};border:2px solid ${COLORS.ink};border-radius:2px;margin:0 0 18px 0;">
      <tr>
        <td style="padding:16px 18px;font-family:${FONT_SANS};font-size:14.5px;font-weight:500;line-height:1.6;color:${COLORS.ink};white-space:pre-wrap;word-break:break-word;">${escapeHtml(message)}</td>
      </tr>
    </table>`,
    renderCallout({
      tone: 'yellow',
      title: 'Quick Reply',
      body: `Reply-To is set to ${email}. Hit Reply in your inbox to respond directly to ${name}.`,
    }),
  ].join('');

  return {
    subject,
    text,
    html: renderEmailShell({
      preheader: `New ${topicLabel} message from ${name} (${email})`,
      badgeText: topicLabel.toUpperCase(),
      badgeBg: topic === 'security' ? COLORS.crimsonSoft : topic === 'enterprise' ? COLORS.yellow : COLORS.cobaltSoft,
      badgeColor: topic === 'security' ? COLORS.crimson : COLORS.ink,
      heading: `New inquiry from ${name}.`,
      lead: `Submitted via vigill.dev and archived in D1 (${id}).`,
      bodyHtml,
      cta: { label: `Reply to ${name}`, url: `mailto:${email}?subject=${encodeURIComponent(`Re: ${subject}`)}`, variant: 'primary' },
      origin: baseOrigin,
      footerNote: 'Internal operator notification from vigill.dev/api/v1/contact.',
    }),
  };
}

function sanitizeInboundHtml(rawHtml) {
  let clean = String(rawHtml || '');
  if (!clean.trim()) return '';
  // Remove active/embedded content blocks entirely.
  clean = clean.replace(/<(script|style|iframe|object|embed|form|svg|noscript|template)[^>]*>[\s\S]*?<\/\1>/gi, '');
  // Remove standalone dangerous or tracking-pixel tags.
  clean = clean.replace(/<(?:script|style|iframe|object|embed|form|input|button|select|textarea|meta|link|base|svg|img)[^>]*\/?>/gi, '');
  clean = clean.replace(/<\/(?:script|style|iframe|object|embed|form|svg)>/gi, '');
  // Strip inline event handlers (on*="...", on*='...', on*=...).
  clean = clean.replace(/\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');
  // Neutralize dangerous URI schemes in href attributes (allow only http, https, mailto).
  clean = clean.replace(/\bhref\s*=\s*(["'])\s*([^"']*)\1/gi, (_m, q, url) => {
    const trimmed = String(url || '').trim();
    if (/^(?:https?:\/\/|mailto:)/i.test(trimmed)) {
      return `href=${q}${escapeHtml(trimmed)}${q}`;
    }
    return `href=${q}#${q}`;
  });
  return clean.trim();
}

// 9. Inbound Forwarded Email Envelope (Preserves Original Body Cleanly)
export function buildInboundForwardEmail({
  emailId = '',
  from = '',
  to = '',
  subject = '(no subject)',
  text = '',
  html = '',
  fallbackNote = '',
  origin = 'https://vigill.dev',
}) {
  const baseOrigin = normalizeOrigin(origin);
  const safeSubject = String(subject || '(no subject)').trim();
  const outSubject = `[vigill.dev] ${safeSubject}`;

  const textParts = [
    `From:     ${from}`,
    `To:       ${to}`,
    `Subject:  ${safeSubject}`,
    `Email ID: ${emailId}`,
    '---',
    '',
  ];
  if (fallbackNote) {
    textParts.push(fallbackNote, '');
  }
  textParts.push(text || '(no plain-text body)');

  const bodyHtml = [
    renderSpecTable([
      { label: 'From', value: from || 'Unknown sender', mono: true },
      { label: 'To', value: to || 'hello@vigill.dev', mono: true, color: COLORS.cobalt },
      { label: 'Subject', value: safeSubject },
      { label: 'Email ID', value: emailId, mono: true },
    ]),
    fallbackNote
      ? renderCallout({
          tone: 'yellow',
          title: 'Metadata-Only Fallback',
          body: fallbackNote,
        })
      : '',
    `<div style="font-family:${FONT_MONO};font-size:11px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;color:${COLORS.inkMuted};margin:0 0 8px 0;">Original Message</div>`,
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:separate;background-color:${COLORS.paper};border:2px solid ${COLORS.ink};border-radius:2px;margin:0 0 12px 0;">
      <tr>
        <td style="padding:16px 18px;font-family:${FONT_SANS};font-size:14px;line-height:1.6;color:${COLORS.ink};word-break:break-word;">
          ${sanitizeInboundHtml(html) || `<pre style="margin:0;white-space:pre-wrap;word-break:break-word;font-family:${FONT_SANS};font-size:14px;line-height:1.6;color:${COLORS.ink};">${escapeHtml(text || '(empty body)')}</pre>`}
        </td>
      </tr>
    </table>`,
  ].join('');

  return {
    subject: outSubject,
    text: textParts.join('\n'),
    html: renderEmailShell({
      preheader: `${from} → ${to}: ${safeSubject}`,
      badgeText: 'INBOUND MAIL',
      badgeBg: COLORS.cobaltSoft,
      badgeColor: COLORS.ink,
      heading: safeSubject,
      lead: `Forwarded via Resend Inbound from ${from || 'external sender'}.`,
      bodyHtml,
      secondaryNote: 'Reply-To points to the original sender so you can respond directly from your inbox.',
      origin: baseOrigin,
      footerNote: 'Automated inbound forwarding via vigill.dev/api/v1/webhooks/resend.',
    }),
  };
}

// ---------------------------------------------------------------------------
// 10. Account Deleted Confirmation
// ---------------------------------------------------------------------------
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
    'Your local ~/.vigill/ledger.jsonl files on your laptops were NOT touched.',
    '',
    `Questions? Email privacy@vigill.dev`,
    '',
    '— Vigill (support@vigill.dev)',
  ].join('\n');

  const bodyHtml = [
    renderSpecTable([
      { label: 'Account', value: email, mono: true },
      { label: 'Status', value: 'Permanently Deleted', color: COLORS.crimson },
      { label: 'Deleted At', value: deletedAt, mono: true },
    ]),
    renderCallout({
      tone: 'yellow',
      title: 'Local Data Preserved',
      body: 'Only Vigill Cloud records and encrypted backups were removed. Your local ledger files on your devices remain intact until you remove them locally.',
    }),
  ].join('');

  return {
    subject: 'Your Vigill Cloud account has been deleted',
    text,
    html: renderEmailShell({
      preheader: `Confirmation that ${email} and all cloud data were deleted.`,
      badgeText: 'ACCOUNT DELETED',
      badgeBg: COLORS.crimsonSoft,
      badgeColor: COLORS.crimson,
      heading: 'Your cloud account is deleted.',
      lead: `Hi ${safeName}, this confirms we permanently erased your Vigill Cloud profile, device records, and encrypted backups under your right to erasure.`,
      bodyHtml,
      secondaryNote: 'If you did not request this deletion, contact support@vigill.dev immediately.',
      origin: baseOrigin,
      footerNote: 'Final confirmation sent to the deleted account email. No further emails will be sent.',
    }),
  };
}

// ---------------------------------------------------------------------------
// 11. Email OTP Verification / Password Reset / Step-Up Security Code
// ---------------------------------------------------------------------------
export function buildEmailOtpEmail({ name, code, purpose = 'verify_email', expiresMinutes = 10, origin }) {
  const baseOrigin = normalizeOrigin(origin);
  const safeName = String(name || 'there').trim() || 'there';
  const safeCode = String(code || '').trim();
  const safeMins = Number.isFinite(Number(expiresMinutes)) && Number(expiresMinutes) > 0 ? Math.floor(Number(expiresMinutes)) : 10;

  const metaByPurpose = {
    verify_email: {
      subject: 'Your Vigill verification code',
      badge: 'VERIFY EMAIL',
      badgeBg: COLORS.cobaltSoft,
      badgeColor: COLORS.cobalt,
      heading: 'Verify your email address.',
      lead: `Hi ${safeName}, enter the 6-digit code below in Vigill to verify your email and unlock device sync, teams, and billing.`,
      preheader: `Your Vigill verification code expires in ${safeMins} minutes.`,
    },
    reset_password: {
      subject: 'Reset your Vigill password',
      badge: 'PASSWORD RESET',
      badgeBg: COLORS.yellow,
      badgeColor: COLORS.ink,
      heading: 'Reset your password.',
      lead: `Hi ${safeName}, use this 6-digit code to finish resetting your Vigill Cloud password. Signing out other devices happens automatically.`,
      preheader: `Your Vigill password reset code expires in ${safeMins} minutes.`,
    },
    step_up: {
      subject: 'Confirm your Vigill security action',
      badge: 'SECURITY CODE',
      badgeBg: COLORS.vermilionSoft,
      badgeColor: COLORS.vermilionText,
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
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:separate;background-color:${COLORS.bay};border:2px solid ${COLORS.ink};border-radius:2px;margin:0 0 20px 0;">
      <tr>
        <td align="center" style="padding:20px 16px;font-family:${FONT_MONO};font-size:28px;font-weight:700;letter-spacing:0.28em;color:${COLORS.bayInk};">
          ${escapeHtml(safeCode)}
        </td>
      </tr>
    </table>`,
    renderSpecTable([
      { label: 'Expires In', value: `${safeMins} minutes`, mono: true },
      { label: 'Purpose', value: purpose.replace(/_/g, ' '), mono: true },
    ]),
    renderCallout({
      tone: 'yellow',
      title: 'Keep This Code Private',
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

// ---------------------------------------------------------------------------
// 12. Security Alert (Token Reuse / Suspicious Activity / Lockout)
// ---------------------------------------------------------------------------
export function buildSecurityAlertEmail({ name, title, detail, occurredAt, origin }) {
  const baseOrigin = normalizeOrigin(origin);
  const safeName = String(name || 'there').trim() || 'there';
  const safeTitle = String(title || 'Security activity detected').trim();
  const safeDetail = String(detail || 'We noticed unusual session activity on your account and revoked affected sessions as a precaution.').trim();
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
      { label: 'Alert', value: safeTitle, color: COLORS.crimson },
      { label: 'Time', value: tsLabel, mono: true },
      { label: 'Action', value: `${baseOrigin}/app/settings`, mono: true, color: COLORS.cobalt },
    ]),
    renderCallout({
      tone: 'danger',
      title: 'What You Should Do',
      body: safeDetail,
    }),
  ].join('');

  return {
    subject: `Vigill security alert: ${safeTitle}`,
    text,
    html: renderEmailShell({
      preheader: `${safeTitle} — review your Vigill Cloud security settings.`,
      badgeText: 'SECURITY ALERT',
      badgeBg: COLORS.crimsonSoft,
      badgeColor: COLORS.crimson,
      heading: safeTitle,
      lead: `Hi ${safeName}, we wanted to let you know about a security event on your Vigill Cloud account.`,
      bodyHtml,
      secondaryNote: `Manage sessions and devices anytime at ${baseOrigin}/app/settings.`,
      origin: baseOrigin,
      footerNote: 'Automated security alert from Vigill Cloud.',
    }),
  };
}
