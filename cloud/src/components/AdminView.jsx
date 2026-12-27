import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  BarChart3,
  CheckCircle2,
  Eye,
  Inbox,
  Laptop,
  Lock,
  Mail,
  Monitor,
  RefreshCw,
  Search,
  Send,
  ShieldAlert,
  Smartphone,
  Users,
} from 'lucide-react';
import { getCurrentUser } from '../auth.js';
import { Button } from './ui/Button.jsx';
import { Badge } from './ui/Badge.jsx';
import { Input } from './ui/Input.jsx';
import { Tabs, TabsContent, TabsList, TabsTrigger } from './ui/Tabs.jsx';
import {
  DEFAULT_TIME_WINDOWS,
  TelemetryStrip,
  WindowPills,
  WorkspaceHeader,
  WorkspacePage,
} from './ui/WorkspacePage.jsx';
import { friendlyError } from '../lib/errors.js';
import { timeAgo } from '../lib/time.js';

const VALID_DAYS = new Set(DEFAULT_TIME_WINDOWS.map((w) => w.days));

const INTERACTION_FILTERS = [
  { id: 'all', label: 'All activity' },
  { id: 'visit', label: 'Visits' },
  { id: 'signup', label: 'Signups' },
  { id: 'login', label: 'Logins' },
  { id: 'auth', label: 'OTP & OAuth' },
  { id: 'device', label: 'CLI & Devices' },
  { id: 'billing', label: 'Billing' },
  { id: 'security', label: 'Security & Friction' },
];

const USER_FILTERS = [
  { id: 'all', label: 'All users' },
  { id: 'verified', label: 'Verified' },
  { id: 'unverified', label: 'Pending OTP' },
  { id: 'paid', label: 'Pro & Plus' },
  { id: 'devices', label: 'With devices' },
];

const EMAIL_FILTERS = [
  { id: 'all', label: 'All emails' },
  { id: 'delivered', label: 'Delivered & Sent' },
  { id: 'failed', label: 'Failed & Bounced' },
  { id: 'otp', label: 'OTP codes' },
  { id: 'inbound', label: 'Inbound mail' },
  { id: 'skipped', label: 'Skipped' },
];

function emailStatusVariant(status) {
  const s = String(status || '').toLowerCase();
  if (s === 'delivered' || s === 'opened' || s === 'clicked') return 'accent';
  if (s === 'sent' || s === 'forwarded') return 'default';
  if (s === 'delayed' || s === 'skipped' || s === 'pending') return 'warn';
  if (
    s === 'bounced' ||
    s === 'complained' ||
    s === 'failed' ||
    s.startsWith('resend_send_failed')
  ) {
    return 'bad';
  }
  return 'default';
}

function activityStatusVariant(item) {
  if (item.status === 'blocked' || item.status === 'failed') return 'bad';
  if (item.status === 'warn' || item.category === 'friction') return 'warn';
  if (item.category === 'signup' || item.category === 'billing') return 'accent';
  return 'default';
}

function otpStatusVariant(status) {
  if (status === 'verified') return 'accent';
  if (status === 'pending') return 'warn';
  if (status === 'locked') return 'bad';
  return 'default';
}

function formatActionLabel(action) {
  return String(action || '')
    .replace(/_/g, ' ')
    .replace(/\boauth\b/gi, 'OAuth')
    .replace(/\botp\b/gi, 'OTP')
    .replace(/\bcli\b/gi, 'CLI')
    .replace(/\bux\b/gi, 'UX')
    .replace(/\bcta\b/gi, 'CTA');
}

function formatPlanLabel(plan) {
  const p = String(plan || 'free').toLowerCase();
  if (p === 'pro') return 'Pro';
  if (p === 'plus') return 'Plus';
  if (p === 'team') return 'Team';
  return 'Starter';
}

function formatTimestampShort(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function TableSkeleton({ rows = 5 }) {
  return (
    <div className="p-6 space-y-2.5" aria-hidden="true">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="h-9 rounded-control bg-surface animate-pulse" />
      ))}
    </div>
  );
}

const VALID_ADMIN_TABS = new Set(['activity', 'users', 'emails', 'templates', 'inquiries']);

export default function AdminView({
  getToken,
  showNotice,
  setErrorMsg,
  onOpenAnalytics,
  onOpenMailbox,
}) {
  const [days, setDays] = useState(() => {
    if (typeof window === 'undefined') return 7;
    const raw = Number(new URLSearchParams(window.location.search).get('days'));
    return VALID_DAYS.has(raw) ? raw : 7;
  });
  const [activeTab, setActiveTab] = useState(() => {
    if (typeof window === 'undefined') return 'activity';
    const t = new URLSearchParams(window.location.search).get('tab') || '';
    return VALID_ADMIN_TABS.has(t) ? t : 'activity';
  });
  const [portal, setPortal] = useState(null);
  const [traffic, setTraffic] = useState(null);
  const [loading, setLoading] = useState(true);
  const [forbidden, setForbidden] = useState(false);

  const [interactionFilter, setInteractionFilter] = useState('all');
  const [interactionQuery, setInteractionQuery] = useState('');

  const [userFilter, setUserFilter] = useState('all');
  const [userQuery, setUserQuery] = useState('');

  const [emailFilter, setEmailFilter] = useState('all');
  const [emailQuery, setEmailQuery] = useState('');

  const [selectedTemplateId, setSelectedTemplateId] = useState('otp_verify');
  const [previewMode, setPreviewMode] = useState('html');
  const [previewViewport, setPreviewViewport] = useState('desktop');
  const [iframeHeight, setIframeHeight] = useState(760);
  const iframeRef = useRef(null);
  const [sendingTest, setSendingTest] = useState(false);
  const [updatingInquiryId, setUpdatingInquiryId] = useState('');

  const syncUrlParams = useCallback((nextTab, nextDays) => {
    if (typeof window === 'undefined') return;
    const url = new URL(window.location.href);
    url.searchParams.set('tab', nextTab);
    url.searchParams.set('days', String(nextDays));
    window.history.replaceState({}, '', `${url.pathname}${url.search}`);
  }, []);

  const handleTabChange = useCallback(
    (nextTab) => {
      setActiveTab(nextTab);
      syncUrlParams(nextTab, days);
    },
    [days, syncUrlParams]
  );

  const handleDaysChange = useCallback(
    (nextDays) => {
      setDays(nextDays);
      syncUrlParams(activeTab, nextDays);
    },
    [activeTab, syncUrlParams]
  );

  const loadAdminData = useCallback(
    async (winDays) => {
      setLoading(true);
      setForbidden(false);
      try {
        const resolveToken = async () => {
          if (typeof getToken === 'function') return getToken();
          const user = getCurrentUser();
          return user ? user.getIdToken() : '';
        };
        const token = await resolveToken();
        const headers = token ? { Authorization: `Bearer ${token}` } : {};
        const [portalRes, analyticsRes] = await Promise.all([
          fetch(`/api/v1/admin/portal?days=${winDays}`, { headers }),
          fetch(`/api/v1/admin/analytics?days=${winDays}`, { headers }),
        ]);
        if (portalRes.status === 403 || analyticsRes.status === 403) {
          setForbidden(true);
          setPortal(null);
          setTraffic(null);
          return;
        }
        const [portalJson, analyticsJson] = await Promise.all([
          portalRes.json().catch(() => ({})),
          analyticsRes.json().catch(() => ({})),
        ]);
        if (!portalRes.ok) {
          setErrorMsg?.(friendlyError(portalJson, 'Could not load admin portal.'));
          return;
        }
        setPortal(portalJson);
        if (analyticsRes.ok) setTraffic(analyticsJson);
      } catch (err) {
        setErrorMsg?.(err?.message || 'Could not load admin portal.');
      } finally {
        setLoading(false);
      }
    },
    [getToken, setErrorMsg]
  );

  useEffect(() => {
    loadAdminData(days);
  }, [days, loadAdminData]);

  const templates = portal?.emailTemplates || [];
  const selectedTemplate = useMemo(
    () => templates.find((t) => t.id === selectedTemplateId) || templates[0] || null,
    [templates, selectedTemplateId]
  );

  const measureIframeHeight = useCallback(() => {
    const el = iframeRef.current;
    if (!el) return;
    try {
      const doc = el.contentDocument;
      const bodyHeight = doc?.body?.scrollHeight || 0;
      const docHeight = doc?.documentElement?.scrollHeight || 0;
      const measured = Math.max(bodyHeight, docHeight);
      if (measured > 200) {
        setIframeHeight(Math.min(1480, Math.max(540, measured + 12)));
      }
    } catch {
      // ignore cross-origin fallback
    }
  }, []);

  useEffect(() => {
    if (previewMode !== 'html') return;
    const timer = window.setTimeout(measureIframeHeight, 90);
    return () => window.clearTimeout(timer);
  }, [selectedTemplate?.id, previewMode, previewViewport, measureIframeHeight]);

  const filteredInteractions = useMemo(() => {
    const list = portal?.interactions || [];
    const q = interactionQuery.trim().toLowerCase();
    return list.filter((item) => {
      if (interactionFilter === 'security') {
        if (item.category !== 'security' && item.category !== 'friction') return false;
      } else if (interactionFilter !== 'all' && item.category !== interactionFilter) {
        return false;
      }
      if (!q) return true;
      return (
        String(item.email || '').toLowerCase().includes(q) ||
        String(item.action || '').toLowerCase().includes(q) ||
        String(item.path || '').toLowerCase().includes(q) ||
        String(item.provider || '').toLowerCase().includes(q) ||
        String(item.detail || '').toLowerCase().includes(q)
      );
    });
  }, [portal, interactionFilter, interactionQuery]);

  const filteredUsers = useMemo(() => {
    const list = portal?.users || [];
    const q = userQuery.trim().toLowerCase();
    return list.filter((u) => {
      if (userFilter === 'verified' && !u.emailVerified) return false;
      if (userFilter === 'unverified' && u.emailVerified) return false;
      if (userFilter === 'paid' && u.plan !== 'pro' && u.plan !== 'plus') return false;
      if (userFilter === 'devices' && (u.activeDevices || 0) === 0) return false;
      if (!q) return true;
      return (
        u.email.toLowerCase().includes(q) ||
        u.displayName.toLowerCase().includes(q) ||
        u.uid.toLowerCase().includes(q)
      );
    });
  }, [portal, userFilter, userQuery]);

  const filteredEmails = useMemo(() => {
    const list = portal?.emailLogs || [];
    const q = emailQuery.trim().toLowerCase();
    return list.filter((e) => {
      const st = String(e.status || '').toLowerCase();
      if (
        emailFilter === 'delivered' &&
        !['sent', 'delivered', 'opened', 'clicked', 'forwarded'].includes(st)
      ) {
        return false;
      }
      if (
        emailFilter === 'failed' &&
        !['failed', 'bounced', 'complained', 'delayed'].includes(st) &&
        !st.startsWith('resend_send_failed')
      ) {
        return false;
      }
      if (emailFilter === 'otp' && !String(e.category || '').startsWith('otp')) return false;
      if (emailFilter === 'inbound' && e.direction !== 'inbound') return false;
      if (emailFilter === 'skipped' && st !== 'skipped') return false;
      if (!q) return true;
      return (
        String(e.recipient || '').toLowerCase().includes(q) ||
        String(e.sender || '').toLowerCase().includes(q) ||
        String(e.subject || '').toLowerCase().includes(q) ||
        String(e.category || '').toLowerCase().includes(q) ||
        String(e.resendId || '').toLowerCase().includes(q)
      );
    });
  }, [portal, emailFilter, emailQuery]);

  async function handleSendTestEmail() {
    if (!selectedTemplate || sendingTest) return;
    setSendingTest(true);
    try {
      const token =
        typeof getToken === 'function'
          ? await getToken()
          : await (getCurrentUser()?.getIdToken() || Promise.resolve(''));
      const res = await fetch('/api/v1/admin/email-test', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ templateId: selectedTemplate.id }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMsg?.(friendlyError(json, 'Could not send test email.'));
        return;
      }
      showNotice?.(`Sent "${selectedTemplate.label}" preview to ${json.sentTo}`, 'ok');
      loadAdminData(days);
    } catch (err) {
      setErrorMsg?.(err?.message || 'Could not send test email.');
    } finally {
      setSendingTest(false);
    }
  }

  async function handleInquiryStatus(inquiryId, nextStatus) {
    setUpdatingInquiryId(inquiryId);
    try {
      const token =
        typeof getToken === 'function'
          ? await getToken()
          : await (getCurrentUser()?.getIdToken() || Promise.resolve(''));
      const res = await fetch(`/api/v1/admin/inquiries/${encodeURIComponent(inquiryId)}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ status: nextStatus }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMsg?.(friendlyError(json, 'Could not update inquiry status.'));
        return;
      }
      setPortal((prev) =>
        prev
          ? {
              ...prev,
              inquiries: (prev.inquiries || []).map((inq) =>
                inq.id === inquiryId ? { ...inq, status: nextStatus } : inq
              ),
            }
          : prev
      );
      showNotice?.(`Marked inquiry ${nextStatus}`, 'ok');
    } catch (err) {
      setErrorMsg?.(err?.message || 'Could not update inquiry status.');
    } finally {
      setUpdatingInquiryId('');
    }
  }

  if (forbidden) {
    return (
      <WorkspacePage>
        <WorkspaceHeader
          title="Admin Portal"
          description="Live visits, signups, sign-ins, CLI device pairings, user accounts, email delivery logs, and template previews."
        />
        <section className="rounded-card border border-border/70 bg-surface-low p-8 text-center space-y-2 max-w-[34rem]">
          <ShieldAlert size={22} className="mx-auto text-muted-foreground" aria-hidden="true" />
          <h2 className="text-[1.0625rem] font-medium text-foreground">Administrator access required</h2>
          <p className="text-[0.875rem] text-muted-foreground">
            The Vigill Admin Portal is restricted to configured operator accounts.
          </p>
        </section>
      </WorkspacePage>
    );
  }

  const isInitialLoading = loading && !portal;
  const kpis = portal?.kpis || {
    totalUsers: 0,
    verifiedUsers: 0,
    unverifiedUsers: 0,
    windowSignups: 0,
    oauthLinkedUsers: 0,
    successfulLogins: 0,
    failedLogins: 0,
    activeLockouts: 0,
    activeSessions: 0,
    activeDevices: 0,
    encryptedNotes: 0,
    dreamRunsWindow: 0,
    plans: { starter: 0, pro: 0, plus: 0, paidActive: 0, revenueCentsWindow: 0 },
    emails: {
      total: 0,
      sent: 0,
      delivered: 0,
      failed: 0,
      bounced: 0,
      skipped: 0,
      inbound: 0,
      otpTotal: 0,
      otpVerified: 0,
      otpVerificationRatePct: 100,
      resendConfigured: false,
      webhookConfigured: false,
      fromAddress: 'Vigill <hello@vigill.dev>',
      mailboxSendersCount: 2,
      mailboxInboxTotal: 0,
      mailboxUnreadCount: 0,
    },
    inquiriesNew: 0,
  };
  const visitSummary = traffic?.summary || {
    uniqueSessions: 0,
    pageViews: 0,
    installCopies: 0,
    installRatePct: 0,
  };

  const telemetryItems = [
    {
      id: 'visits',
      label: `Visits (${days}d)`,
      value: visitSummary.uniqueSessions.toLocaleString(),
      sub: `${visitSummary.pageViews.toLocaleString()} views · ${visitSummary.installCopies} installs`,
    },
    {
      id: 'users',
      label: 'Signups & Users',
      value: kpis.totalUsers.toLocaleString(),
      sub: `+${kpis.windowSignups} in ${days}d · ${kpis.verifiedUsers} verified`,
    },
    {
      id: 'logins',
      label: `Logins (${days}d)`,
      value: kpis.successfulLogins.toLocaleString(),
      sub: `${kpis.activeSessions} sessions · ${kpis.failedLogins} failed`,
    },
    {
      id: 'devices',
      label: 'Active Devices',
      value: kpis.activeDevices.toLocaleString(),
      sub: `${kpis.encryptedNotes.toLocaleString()} notes · ${kpis.dreamRunsWindow} Dreams`,
    },
    {
      id: 'emails',
      label: `Email Health (${days}d)`,
      value: (kpis.emails.sent + kpis.emails.delivered).toLocaleString(),
      sub: `${kpis.emails.failed + kpis.emails.bounced} failed · ${kpis.emails.otpVerificationRatePct}% OTP`,
    },
    {
      id: 'plans',
      label: 'Paid Plans & Inbox',
      value: kpis.plans.paidActive.toLocaleString(),
      sub: `${kpis.plans.pro} Pro · ${kpis.plans.plus} Plus · ${kpis.inquiriesNew} inbox`,
    },
  ];

  const hasInteractionFilter = interactionFilter !== 'all' || interactionQuery.trim().length > 0;
  const hasUserFilter = userFilter !== 'all' || userQuery.trim().length > 0;
  const hasEmailFilter = emailFilter !== 'all' || emailQuery.trim().length > 0;

  return (
    <WorkspacePage>
      <WorkspaceHeader
        title="Admin Portal"
        description="Live visits, signups, sign-ins, CLI device pairings, user accounts, email delivery logs, and template previews."
        actions={
          <>
            <WindowPills
              value={days}
              onChange={handleDaysChange}
              ariaLabel="Admin portal time window"
            />

            {onOpenMailbox && (
              <Button variant="outline" size="sm" onClick={onOpenMailbox}>
                <Mail size={14} aria-hidden="true" />
                <span>Open Mail</span>
              </Button>
            )}

            {onOpenAnalytics && (
              <Button variant="outline" size="sm" onClick={onOpenAnalytics}>
                <BarChart3 size={14} aria-hidden="true" />
                <span>UX Analytics</span>
              </Button>
            )}

            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                loadAdminData(days);
                showNotice?.('Admin portal refreshed', 'ok');
              }}
              disabled={loading}
            >
              <RefreshCw size={14} className={loading ? 'animate-spin' : ''} aria-hidden="true" />
              <span>Refresh</span>
            </Button>
          </>
        }
      />

      {/* Unified Calibrated Operational Telemetry Strip (6-cell CSS grid hairline ledger) */}
      <TelemetryStrip
        label="Operational summary"
        columns={6}
        items={telemetryItems}
        loading={isInitialLoading}
      />

      {/* Main Portal Sections */}
      <Tabs value={activeTab} onValueChange={handleTabChange} className="space-y-5">
        <div className="overflow-x-auto no-scrollbar">
          <TabsList variant="pills">
            <TabsTrigger variant="pills" value="activity">
              <Activity size={14} aria-hidden="true" />
              <span>Interactions &amp; Auth</span>
            </TabsTrigger>
            <TabsTrigger variant="pills" value="users">
              <Users size={14} aria-hidden="true" />
              <span className="tabular-nums">Users ({kpis.totalUsers})</span>
            </TabsTrigger>
            <TabsTrigger variant="pills" value="emails">
              <Mail size={14} aria-hidden="true" />
              <span className="tabular-nums">Email &amp; OTP Status ({kpis.emails.total})</span>
            </TabsTrigger>
            <TabsTrigger variant="pills" value="templates">
              <Eye size={14} aria-hidden="true" />
              <span className="tabular-nums">Email Templates ({templates.length})</span>
            </TabsTrigger>
            <TabsTrigger variant="pills" value="inquiries">
              <Inbox size={14} aria-hidden="true" />
              <span className="tabular-nums">Inquiries ({(portal?.inquiries || []).length})</span>
            </TabsTrigger>
          </TabsList>
        </div>

        {/* 1. INTERACTIONS & AUTH */}
        <TabsContent value="activity" className="space-y-4">
          {kpis.activeLockouts > 0 && (
            <div className="rounded-inner border border-border bg-warn-soft px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-[0.8438rem]">
              <div className="flex items-center gap-2.5 text-warn font-medium">
                <Lock size={15} aria-hidden="true" />
                <span>
                  {kpis.activeLockouts} temporary brute-force lockout{kpis.activeLockouts === 1 ? '' : 's'} active right now.
                </span>
              </div>
              <div className="font-mono text-[0.75rem] text-warn tabular-nums">
                {(portal?.lockouts || []).map((l) => l.key).slice(0, 3).join(' · ')}
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div
              className="flex flex-wrap items-center gap-1.5"
              role="group"
              aria-label="Filter interactions by category"
            >
              {INTERACTION_FILTERS.map((f) => {
                const active = interactionFilter === f.id;
                return (
                  <button
                    key={f.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setInteractionFilter(f.id)}
                    className={`rounded-full px-3 py-1.5 text-[0.7812rem] font-medium transition-colors duration-150 ease-m3 cursor-pointer focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2 ${
                      active
                        ? 'bg-primary-container text-on-primary-container'
                        : 'bg-surface-low text-muted-foreground hover:text-foreground hover:bg-surface'
                    }`}
                  >
                    {f.label}
                  </button>
                );
              })}
            </div>

            <div className="relative w-full sm:w-72">
              <Search
                size={14}
                className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted-foreground"
                aria-hidden="true"
              />
              <Input
                type="search"
                value={interactionQuery}
                onChange={(e) => setInteractionQuery(e.target.value)}
                placeholder="Filter by email, route, UTM, action…"
                aria-label="Filter user interactions"
                className="h-9 rounded-full pl-9 text-[0.8125rem]"
              />
            </div>
          </div>

          <section className="rounded-card border border-border/70 bg-surface-low overflow-hidden">
            {isInitialLoading ? (
              <TableSkeleton rows={5} />
            ) : filteredInteractions.length === 0 ? (
              <div className="p-10 text-center space-y-2">
                <p className="text-[0.9375rem] font-medium text-foreground">
                  {hasInteractionFilter
                    ? 'No interactions match this filter'
                    : 'No interactions recorded in this window'}
                </p>
                <p className="text-[0.8125rem] text-muted-foreground max-w-[48ch] mx-auto">
                  {hasInteractionFilter
                    ? 'Clear the search query or switch back to All activity.'
                    : 'Visits, signups, OAuth & password sign-ins, OTP checks, CLI pairings, and billing events appear here automatically.'}
                </p>
                {hasInteractionFilter && (
                  <div className="pt-1">
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => {
                        setInteractionFilter('all');
                        setInteractionQuery('');
                      }}
                    >
                      Reset filters
                    </Button>
                  </div>
                )}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-[0.8125rem]">
                  <thead>
                    <tr className="border-b border-border/70 bg-surface/50 text-muted-foreground text-[0.75rem]">
                      <th className="py-3 px-4 font-medium">When</th>
                      <th className="py-3 px-4 font-medium">Event</th>
                      <th className="py-3 px-4 font-medium">Actor / Session</th>
                      <th className="py-3 px-4 font-medium">Method / Source</th>
                      <th className="py-3 px-4 font-medium">Route</th>
                      <th className="py-3 px-4 font-medium">Detail</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/50">
                    {filteredInteractions.map((item) => (
                      <tr key={item.id} className="hover:bg-surface/40 transition-colors">
                        <td className="py-2.5 px-4 font-mono text-[0.75rem] text-muted-foreground whitespace-nowrap tabular-nums">
                          {timeAgo(item.createdAt)}
                        </td>
                        <td className="py-2.5 px-4 whitespace-nowrap">
                          <Badge variant={activityStatusVariant(item)}>
                            {formatActionLabel(item.action)}
                          </Badge>
                        </td>
                        <td className="py-2.5 px-4 font-mono text-[0.75rem] text-foreground whitespace-nowrap">
                          {item.email || item.ipHint || 'anonymous'}
                        </td>
                        <td className="py-2.5 px-4 text-muted-foreground whitespace-nowrap">
                          {item.provider || item.category}
                        </td>
                        <td className="py-2.5 px-4 font-mono text-[0.75rem] text-muted-foreground max-w-[200px] truncate">
                          {item.path || '—'}
                        </td>
                        <td className="py-2.5 px-4 text-foreground max-w-[320px] truncate">
                          {item.detail || '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </TabsContent>

        {/* 2. USERS & ACCOUNTS */}
        <TabsContent value="users" className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div
              className="flex flex-wrap items-center gap-1.5"
              role="group"
              aria-label="Filter user accounts"
            >
              {USER_FILTERS.map((f) => {
                const active = userFilter === f.id;
                return (
                  <button
                    key={f.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setUserFilter(f.id)}
                    className={`rounded-full px-3 py-1.5 text-[0.7812rem] font-medium transition-colors duration-150 ease-m3 cursor-pointer focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2 ${
                      active
                        ? 'bg-primary-container text-on-primary-container'
                        : 'bg-surface-low text-muted-foreground hover:text-foreground hover:bg-surface'
                    }`}
                  >
                    {f.label}
                  </button>
                );
              })}
            </div>

            <div className="relative w-full sm:w-72">
              <Search
                size={14}
                className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted-foreground"
                aria-hidden="true"
              />
              <Input
                type="search"
                value={userQuery}
                onChange={(e) => setUserQuery(e.target.value)}
                placeholder="Search by email, name, or UID…"
                aria-label="Search user accounts"
                className="h-9 rounded-full pl-9 text-[0.8125rem]"
              />
            </div>
          </div>

          <section className="rounded-card border border-border/70 bg-surface-low overflow-hidden">
            {isInitialLoading ? (
              <TableSkeleton rows={4} />
            ) : filteredUsers.length === 0 ? (
              <div className="p-10 text-center space-y-2">
                <p className="text-[0.9375rem] font-medium text-foreground">
                  {hasUserFilter ? 'No accounts match this filter' : 'No accounts registered yet'}
                </p>
                <p className="text-[0.8125rem] text-muted-foreground max-w-[46ch] mx-auto">
                  {hasUserFilter
                    ? 'Clear the search query or switch filters to inspect all registered accounts.'
                    : 'Registered user accounts, plan tiers, and active device counts appear here automatically.'}
                </p>
                {hasUserFilter && (
                  <div className="pt-1">
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => {
                        setUserFilter('all');
                        setUserQuery('');
                      }}
                    >
                      Reset filters
                    </Button>
                  </div>
                )}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-[0.8125rem]">
                  <thead>
                    <tr className="border-b border-border/70 bg-surface/50 text-muted-foreground text-[0.75rem]">
                      <th className="py-3 px-4 font-medium">Account</th>
                      <th className="py-3 px-4 font-medium">Email Status</th>
                      <th className="py-3 px-4 font-medium">Auth Methods</th>
                      <th className="py-3 px-4 font-medium">Plan</th>
                      <th className="py-3 px-4 font-medium">Devices</th>
                      <th className="py-3 px-4 font-medium">Encrypted Notes</th>
                      <th className="py-3 px-4 font-medium">Sessions</th>
                      <th className="py-3 px-4 font-medium">Last Active</th>
                      <th className="py-3 px-4 font-medium">Joined</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/50">
                    {filteredUsers.map((u) => (
                      <tr key={u.uid} className="hover:bg-surface/40 transition-colors">
                        <td className="py-3 px-4">
                          <div className="font-medium text-foreground">{u.displayName}</div>
                          <div className="font-mono text-[0.75rem] text-muted-foreground">{u.email}</div>
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          <Badge variant={u.emailVerified ? 'accent' : 'warn'}>
                            {u.emailVerified ? 'Verified' : 'Pending OTP'}
                          </Badge>
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          <div className="flex flex-wrap gap-1">
                            {u.authMethods.map((m) => (
                              <Badge key={m} variant="default">
                                {m}
                              </Badge>
                            ))}
                          </div>
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          <Badge variant={u.plan === 'pro' || u.plan === 'plus' ? 'accent' : 'default'}>
                            {formatPlanLabel(u.plan)}
                          </Badge>
                        </td>
                        <td className="py-3 px-4 font-mono text-[0.7812rem] text-foreground tabular-nums whitespace-nowrap">
                          <span className="inline-flex items-center gap-1.5">
                            <Laptop size={13} className="text-muted-foreground" aria-hidden="true" />
                            {u.activeDevices} / {u.maxDevices > 0 ? u.maxDevices : '∞'}
                          </span>
                        </td>
                        <td className="py-3 px-4 font-mono text-[0.7812rem] text-muted-foreground tabular-nums whitespace-nowrap">
                          {u.encryptedNotes} ({u.dreamRunsWindow} Dreams)
                        </td>
                        <td className="py-3 px-4 font-mono text-[0.7812rem] text-muted-foreground tabular-nums whitespace-nowrap">
                          {u.activeSessions}
                        </td>
                        <td className="py-3 px-4 font-mono text-[0.75rem] text-muted-foreground tabular-nums whitespace-nowrap">
                          {timeAgo(u.lastActiveAt)}
                        </td>
                        <td className="py-3 px-4 font-mono text-[0.75rem] text-muted-foreground tabular-nums whitespace-nowrap">
                          {formatTimestampShort(u.createdAt)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </TabsContent>

        {/* 3. EMAIL & OTP STATUS */}
        <TabsContent value="emails" className="space-y-5">
          {/* Resend Infrastructure Status Bar */}
          <section className="rounded-card border border-border/70 bg-surface-low p-5 flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[0.9375rem] font-medium text-foreground">Mail Relay &amp; Webhook Status</span>
                <Badge variant={kpis.emails.resendConfigured ? 'accent' : 'warn'}>
                  {kpis.emails.resendConfigured ? 'Resend API Ready' : 'RESEND_API_KEY Missing'}
                </Badge>
                <Badge variant="default">
                  {kpis.emails.webhookConfigured ? 'Svix Webhook Active' : 'Webhook Optional'}
                </Badge>
              </div>
              <p className="text-[0.8125rem] text-muted-foreground">
                From <span className="font-mono text-foreground">{kpis.emails.fromAddress}</span> ·{' '}
                {kpis.emails.mailboxInboxTotal ?? 0} in Personal Inbox ({kpis.emails.mailboxUnreadCount ?? 0} unread) ·{' '}
                {kpis.emails.otpVerified}/{kpis.emails.otpTotal} OTP codes verified ({kpis.emails.otpVerificationRatePct}%)
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-[0.7812rem] font-mono tabular-nums">
              <Badge variant="default">{kpis.emails.sent} sent</Badge>
              <Badge variant="accent">{kpis.emails.delivered} delivered</Badge>
              {(kpis.emails.failed > 0 || kpis.emails.bounced > 0) && (
                <Badge variant="bad">{kpis.emails.failed + kpis.emails.bounced} failed/bounced</Badge>
              )}
              <Badge variant="default">{kpis.emails.inbound} inbound</Badge>
            </div>
          </section>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div
              className="flex flex-wrap items-center gap-1.5"
              role="group"
              aria-label="Filter email delivery logs"
            >
              {EMAIL_FILTERS.map((f) => {
                const active = emailFilter === f.id;
                return (
                  <button
                    key={f.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setEmailFilter(f.id)}
                    className={`rounded-full px-3 py-1.5 text-[0.7812rem] font-medium transition-colors duration-150 ease-m3 cursor-pointer focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2 ${
                      active
                        ? 'bg-primary-container text-on-primary-container'
                        : 'bg-surface-low text-muted-foreground hover:text-foreground hover:bg-surface'
                    }`}
                  >
                    {f.label}
                  </button>
                );
              })}
            </div>

            <div className="relative w-full sm:w-72">
              <Search
                size={14}
                className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted-foreground"
                aria-hidden="true"
              />
              <Input
                type="search"
                value={emailQuery}
                onChange={(e) => setEmailQuery(e.target.value)}
                placeholder="Search recipient, subject, or ID…"
                aria-label="Search email delivery logs"
                className="h-9 rounded-full pl-9 text-[0.8125rem]"
              />
            </div>
          </div>

          {/* Outbound & Inbound Email Logs */}
          <section className="rounded-card border border-border/70 bg-surface-low overflow-hidden">
            {isInitialLoading ? (
              <TableSkeleton rows={4} />
            ) : filteredEmails.length === 0 ? (
              <div className="p-10 text-center space-y-2">
                <p className="text-[0.9375rem] font-medium text-foreground">
                  {hasEmailFilter
                    ? 'No email logs match this filter'
                    : 'No email events recorded in this window'}
                </p>
                <p className="text-[0.8125rem] text-muted-foreground max-w-[48ch] mx-auto">
                  {hasEmailFilter
                    ? 'Clear the search query or switch back to All emails.'
                    : 'Every OTP, welcome, device alert, billing receipt, personal outbox message, and received email is logged here with live Resend delivery status.'}
                </p>
                {hasEmailFilter && (
                  <div className="pt-1">
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => {
                        setEmailFilter('all');
                        setEmailQuery('');
                      }}
                    >
                      Reset filters
                    </Button>
                  </div>
                )}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-[0.8125rem]">
                  <thead>
                    <tr className="border-b border-border/70 bg-surface/50 text-muted-foreground text-[0.75rem]">
                      <th className="py-3 px-4 font-medium">When</th>
                      <th className="py-3 px-4 font-medium">Status</th>
                      <th className="py-3 px-4 font-medium">Category</th>
                      <th className="py-3 px-4 font-medium">Recipient</th>
                      <th className="py-3 px-4 font-medium">Subject</th>
                      <th className="py-3 px-4 font-medium">Provider ID / Note</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/50">
                    {filteredEmails.map((e) => (
                      <tr key={e.id} className="hover:bg-surface/40 transition-colors">
                        <td className="py-2.5 px-4 font-mono text-[0.75rem] text-muted-foreground whitespace-nowrap tabular-nums">
                          {timeAgo(e.lastEventAt || e.createdAt)}
                        </td>
                        <td className="py-2.5 px-4 whitespace-nowrap">
                          <Badge variant={emailStatusVariant(e.status)}>{e.status}</Badge>
                        </td>
                        <td className="py-2.5 px-4 text-muted-foreground whitespace-nowrap">
                          {formatActionLabel(e.category)}
                        </td>
                        <td className="py-2.5 px-4 font-mono text-[0.75rem] text-foreground whitespace-nowrap">
                          {e.direction === 'inbound' ? `${e.sender} → ${e.recipient}` : e.recipient}
                        </td>
                        <td className="py-2.5 px-4 text-foreground max-w-[280px] truncate">{e.subject}</td>
                        <td className="py-2.5 px-4 font-mono text-[0.75rem] text-muted-foreground max-w-[220px] truncate">
                          {e.errorDetail || e.resendId || (e.httpStatus ? `HTTP ${e.httpStatus}` : '—')}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* Recent 6-Digit OTP Verification Codes */}
          <section className="rounded-card border border-border/70 bg-surface-low overflow-hidden">
            <div className="px-5 py-3.5 border-b border-border/70 flex items-center justify-between">
              <h2 className="text-[0.9375rem] font-medium text-foreground">Recent 6-Digit OTP Verifications</h2>
              <span className="font-mono text-[0.75rem] text-muted-foreground tabular-nums">
                {(portal?.otpLogs || []).length} issued
              </span>
            </div>
            {isInitialLoading ? (
              <TableSkeleton rows={3} />
            ) : (portal?.otpLogs || []).length === 0 ? (
              <p className="p-6 text-[0.8125rem] text-muted-foreground">No OTP codes requested in this window.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-[0.8125rem]">
                  <thead>
                    <tr className="border-b border-border/60 bg-surface/40 text-muted-foreground text-[0.75rem]">
                      <th className="py-2.5 px-4 font-medium">Issued</th>
                      <th className="py-2.5 px-4 font-medium">Email</th>
                      <th className="py-2.5 px-4 font-medium">Purpose</th>
                      <th className="py-2.5 px-4 font-medium">Status</th>
                      <th className="py-2.5 px-4 font-medium">Attempts</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/50">
                    {(portal?.otpLogs || []).slice(0, 25).map((o) => (
                      <tr key={o.id} className="hover:bg-surface/40 transition-colors">
                        <td className="py-2.5 px-4 font-mono text-[0.75rem] text-muted-foreground tabular-nums whitespace-nowrap">
                          {timeAgo(o.createdAt)}
                        </td>
                        <td className="py-2.5 px-4 font-mono text-[0.75rem] text-foreground whitespace-nowrap">
                          {o.email}
                        </td>
                        <td className="py-2.5 px-4 text-muted-foreground whitespace-nowrap">
                          {formatActionLabel(o.purpose)}
                        </td>
                        <td className="py-2.5 px-4 whitespace-nowrap">
                          <Badge variant={otpStatusVariant(o.status)}>{o.status}</Badge>
                        </td>
                        <td className="py-2.5 px-4 font-mono text-[0.75rem] text-muted-foreground tabular-nums">
                          {o.attempts} / {o.maxAttempts}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </TabsContent>

        {/* 4. LIVE EMAIL TEMPLATES PREVIEW & TEST SEND */}
        <TabsContent value="templates" className="space-y-4">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            <aside
              aria-label="Transactional email templates"
              className="lg:col-span-4 rounded-card border border-border/70 bg-surface-low p-2.5 space-y-1"
            >
              {isInitialLoading ? (
                <div className="p-2 space-y-2" aria-hidden="true">
                  {[0, 1, 2, 3, 4, 5].map((i) => (
                    <div key={i} className="h-9 rounded-inner bg-surface animate-pulse" />
                  ))}
                </div>
              ) : (
                templates.map((tpl) => {
                  const active = selectedTemplate?.id === tpl.id;
                  return (
                    <button
                      key={tpl.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setSelectedTemplateId(tpl.id)}
                      className={`w-full text-left rounded-inner px-3.5 py-2.5 text-[0.8125rem] font-medium flex items-center justify-between gap-2 transition-colors duration-150 ease-m3 cursor-pointer focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2 ${
                        active
                          ? 'bg-primary-container text-on-primary-container'
                          : 'text-foreground hover:bg-surface'
                      }`}
                    >
                      <span className="truncate">{tpl.label}</span>
                      {active && <CheckCircle2 size={14} className="shrink-0" aria-hidden="true" />}
                    </button>
                  );
                })
              )}
            </aside>

            <section className="lg:col-span-8 rounded-card border border-border/70 bg-surface-low overflow-hidden">
              {isInitialLoading ? (
                <div className="p-6 space-y-4" aria-hidden="true">
                  <div className="h-10 rounded-control bg-surface animate-pulse" />
                  <div className="h-[520px] rounded-inner bg-surface animate-pulse" />
                </div>
              ) : selectedTemplate ? (
                <>
                  <div className="px-5 py-4 border-b border-border/70 flex flex-wrap items-center justify-between gap-3">
                    <div className="min-w-0 space-y-0.5">
                      <div className="text-[0.9375rem] font-medium text-foreground truncate">
                        {selectedTemplate.subject}
                      </div>
                      <div className="text-[0.75rem] text-muted-foreground">
                        {selectedTemplate.label} · Mineral Paper &amp; Obsidian Ink email layout
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <div
                        role="group"
                        aria-label="Email format mode"
                        className="inline-flex items-center gap-0.5 rounded-full bg-surface p-1 border border-border/60"
                      >
                        <button
                          type="button"
                          aria-pressed={previewMode === 'html'}
                          onClick={() => setPreviewMode('html')}
                          className={`inline-flex h-7 items-center rounded-full px-3 text-[0.75rem] font-medium transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2 ${
                            previewMode === 'html'
                              ? 'bg-primary-container text-on-primary-container'
                              : 'text-muted-foreground hover:text-foreground'
                          }`}
                        >
                          HTML
                        </button>
                        <button
                          type="button"
                          aria-pressed={previewMode === 'text'}
                          onClick={() => setPreviewMode('text')}
                          className={`inline-flex h-7 items-center rounded-full px-3 text-[0.75rem] font-medium transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2 ${
                            previewMode === 'text'
                              ? 'bg-primary-container text-on-primary-container'
                              : 'text-muted-foreground hover:text-foreground'
                          }`}
                        >
                          Plain text
                        </button>
                      </div>

                      {previewMode === 'html' && (
                        <div
                          role="group"
                          aria-label="Email preview width"
                          className="inline-flex items-center gap-0.5 rounded-full bg-surface p-1 border border-border/60"
                        >
                          <button
                            type="button"
                            aria-label="Desktop email width (620px)"
                            aria-pressed={previewViewport === 'desktop'}
                            onClick={() => setPreviewViewport('desktop')}
                            className={`inline-flex h-7 items-center gap-1.5 rounded-full px-2.5 text-[0.75rem] font-medium transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2 ${
                              previewViewport === 'desktop'
                                ? 'bg-primary-container text-on-primary-container'
                                : 'text-muted-foreground hover:text-foreground'
                            }`}
                          >
                            <Monitor size={12} aria-hidden="true" />
                            <span>Desktop</span>
                          </button>
                          <button
                            type="button"
                            aria-label="Mobile email width (375px)"
                            aria-pressed={previewViewport === 'mobile'}
                            onClick={() => setPreviewViewport('mobile')}
                            className={`inline-flex h-7 items-center gap-1.5 rounded-full px-2.5 text-[0.75rem] font-medium transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2 ${
                              previewViewport === 'mobile'
                                ? 'bg-primary-container text-on-primary-container'
                                : 'text-muted-foreground hover:text-foreground'
                            }`}
                          >
                            <Smartphone size={12} aria-hidden="true" />
                            <span>Mobile</span>
                          </button>
                        </div>
                      )}

                      <Button
                        variant="primary"
                        size="sm"
                        onClick={handleSendTestEmail}
                        disabled={sendingTest || !kpis.emails.resendConfigured}
                        title={
                          kpis.emails.resendConfigured
                            ? `Send test email to ${portal?.adminEmail || 'your inbox'}`
                            : 'Configure RESEND_API_KEY to send live test emails'
                        }
                      >
                        <Send size={13} aria-hidden="true" />
                        <span>{sendingTest ? 'Sending…' : 'Send test'}</span>
                      </Button>
                    </div>
                  </div>

                  {previewMode === 'html' ? (
                    <div className="bg-surface/60 p-4 sm:p-6 flex justify-center">
                      <div
                        className={`w-full transition-[max-width] duration-200 ease-m3 motion-reduce:transition-none rounded-inner border border-border/70 shadow-popover overflow-hidden bg-background ${
                          previewViewport === 'mobile' ? 'max-w-[375px]' : 'max-w-[640px]'
                        }`}
                      >
                        <iframe
                          ref={iframeRef}
                          key={`${selectedTemplate.id}-${previewViewport}`}
                          title={`Email preview: ${selectedTemplate.label}`}
                          sandbox="allow-same-origin"
                          srcDoc={selectedTemplate.html}
                          onLoad={measureIframeHeight}
                          style={{ height: `${iframeHeight}px` }}
                          className="block w-full border-0"
                        />
                      </div>
                    </div>
                  ) : (
                    <pre className="p-6 font-mono text-[0.8125rem] leading-relaxed text-foreground whitespace-pre-wrap overflow-x-auto max-h-[640px]">
                      {selectedTemplate.text}
                    </pre>
                  )}
                </>
              ) : (
                <div className="p-10 text-center text-[0.875rem] text-muted-foreground">
                  Select a template to preview its rendered HTML and plain-text fallback.
                </div>
              )}
            </section>
          </div>
        </TabsContent>

        {/* 5. SUPPORT & SALES INQUIRIES */}
        <TabsContent value="inquiries" className="space-y-4">
          <section className="rounded-card border border-border/70 bg-surface-low overflow-hidden">
            {isInitialLoading ? (
              <TableSkeleton rows={3} />
            ) : (portal?.inquiries || []).length === 0 ? (
              <div className="p-10 text-center space-y-1.5">
                <p className="text-[0.9375rem] font-medium text-foreground">No contact or support inquiries yet</p>
                <p className="text-[0.8125rem] text-muted-foreground max-w-[46ch] mx-auto">
                  Submissions from the Support page are stored in D1 and delivered directly to your Personal Inbox.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-border/60">
                {(portal?.inquiries || []).map((inq) => (
                  <div key={inq.id} className="p-5 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-medium text-foreground">{inq.name}</span>
                        <a
                          href={`mailto:${inq.email}?subject=${encodeURIComponent(`Re: Vigill ${inq.topic}`)}`}
                          className="font-mono text-[0.7812rem] text-primary hover:underline"
                        >
                          {inq.email}
                        </a>
                        <Badge variant="default">{inq.topic}</Badge>
                        <Badge variant="default">{inq.team_size} devs</Badge>
                        <Badge
                          variant={
                            inq.status === 'resolved'
                              ? 'default'
                              : inq.status === 'replied'
                                ? 'accent'
                                : 'warn'
                          }
                        >
                          {inq.status}
                        </Badge>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-[0.75rem] text-muted-foreground tabular-nums">
                          {timeAgo(inq.created_at)}
                        </span>
                        {inq.status !== 'replied' && (
                          <Button
                            variant="outline"
                            size="sm"
                            disabled={updatingInquiryId === inq.id}
                            onClick={() => handleInquiryStatus(inq.id, 'replied')}
                          >
                            Mark replied
                          </Button>
                        )}
                        {inq.status !== 'resolved' && (
                          <Button
                            variant="secondary"
                            size="sm"
                            disabled={updatingInquiryId === inq.id}
                            onClick={() => handleInquiryStatus(inq.id, 'resolved')}
                          >
                            Resolve
                          </Button>
                        )}
                      </div>
                    </div>
                    <p className="text-[0.875rem] text-foreground whitespace-pre-wrap leading-relaxed max-w-[74ch]">
                      {inq.message}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </section>
        </TabsContent>
      </Tabs>
    </WorkspacePage>
  );
}
