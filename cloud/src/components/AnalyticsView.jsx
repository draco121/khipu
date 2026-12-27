import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  Globe,
  Laptop,
  RefreshCw,
  Search,
  Smartphone,
  Tablet,
} from 'lucide-react';
import { getCurrentUser } from '../auth.js';
import { Button } from './ui/Button.jsx';
import { Badge } from './ui/Badge.jsx';
import { Input } from './ui/Input.jsx';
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

const VITAL_SPECS = [
  { key: 'LCP', name: 'Largest paint', target: '≤ 2500 ms', good: 2500, warn: 4000 },
  { key: 'INP', name: 'Responsiveness', target: '≤ 200 ms', good: 200, warn: 500 },
  { key: 'CLS', name: 'Visual stability', target: '≤ 0.100', good: 0.1, warn: 0.25 },
  { key: 'TTFB', name: 'Edge response', target: '≤ 800 ms', good: 800, warn: 1800 },
];

const EVENT_FILTERS = [
  { id: 'all', label: 'All events' },
  { id: 'page_view', label: 'Page views' },
  { id: 'conversion', label: 'Installs & CTAs' },
  { id: 'signup', label: 'Signups' },
  { id: 'friction', label: 'Friction' },
];

function vitalStatus(spec, value) {
  if (value == null) return { label: 'No data', variant: 'default' };
  if (value <= spec.good) return { label: 'Good', variant: 'accent' };
  if (value <= spec.warn) return { label: 'Needs work', variant: 'warn' };
  return { label: 'Poor', variant: 'bad' };
}

function formatVital(metric, value) {
  if (value == null) return '—';
  if (metric === 'CLS') return Number(value).toFixed(3);
  return `${Math.round(value)} ms`;
}

function formatEventName(name) {
  return String(name || '')
    .replace(/_/g, ' ')
    .replace(/\bcta\b/gi, 'CTA')
    .replace(/\bjs\b/gi, 'JS')
    .replace(/\bcli\b/gi, 'CLI');
}

function eventBadgeVariant(eventName) {
  const n = String(eventName || '').toLowerCase();
  if (n.includes('error') || n.includes('rage') || n.includes('dead')) return 'warn';
  if (n.includes('signup') || n.includes('install')) return 'accent';
  return 'default';
}

function matchesEventFilter(ev, filterId) {
  if (filterId === 'all') return true;
  const n = String(ev.eventName || '').toLowerCase();
  if (filterId === 'page_view') return n === 'page_view' || n === 'page_leave' || n === 'scroll_depth';
  if (filterId === 'conversion') return n === 'install_copy' || n === 'cta_click';
  if (filterId === 'signup') return n.startsWith('signup');
  if (filterId === 'friction') return n === 'rage_click' || n === 'dead_click' || n === 'js_error';
  return true;
}

export default function AnalyticsView({ getToken, showNotice, setErrorMsg, onOpenAdmin }) {
  const [days, setDays] = useState(() => {
    if (typeof window === 'undefined') return 7;
    const raw = Number(new URLSearchParams(window.location.search).get('days'));
    return VALID_DAYS.has(raw) ? raw : 7;
  });
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [forbidden, setForbidden] = useState(false);
  const [eventFilter, setEventFilter] = useState('all');
  const [eventQuery, setEventQuery] = useState('');

  const handleChangeDays = useCallback((nextDays) => {
    setDays(nextDays);
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      url.searchParams.set('days', String(nextDays));
      window.history.replaceState({}, '', `${url.pathname}${url.search}`);
    }
  }, []);

  const loadAnalytics = useCallback(
    async (winDays) => {
      setLoading(true);
      setForbidden(false);
      try {
        const token =
          typeof getToken === 'function'
            ? await getToken()
            : await (getCurrentUser()?.getIdToken() || Promise.resolve(''));
        const res = await fetch(`/api/v1/admin/analytics?days=${winDays}`, {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
        });
        if (res.status === 403) {
          setForbidden(true);
          setData(null);
          return;
        }
        const json = await res.json().catch(() => ({}));
        if (!res.ok) {
          setErrorMsg?.(friendlyError(json, 'Could not load analytics.'));
          return;
        }
        setData(json);
      } catch (err) {
        setErrorMsg?.(err?.message || 'Could not load analytics.');
      } finally {
        setLoading(false);
      }
    },
    [getToken, setErrorMsg]
  );

  useEffect(() => {
    loadAnalytics(days);
  }, [days, loadAnalytics]);

  const recentEvents = data?.recentEvents || [];
  const filteredEvents = useMemo(() => {
    const q = eventQuery.trim().toLowerCase();
    return recentEvents.filter((ev) => {
      if (!matchesEventFilter(ev, eventFilter)) return false;
      if (!q) return true;
      return (
        String(ev.eventName || '').toLowerCase().includes(q) ||
        String(ev.path || '').toLowerCase().includes(q) ||
        String(ev.detail || '').toLowerCase().includes(q) ||
        String(ev.utmSource || '').toLowerCase().includes(q) ||
        String(ev.viewport || '').toLowerCase().includes(q)
      );
    });
  }, [recentEvents, eventFilter, eventQuery]);

  if (forbidden) {
    return (
      <WorkspacePage>
        <WorkspaceHeader
          title="UX & Launch Analytics"
          description="First-party cookieless traffic, campaign attribution, friction signals, and Core Web Vitals."
        />
        <section className="rounded-card border border-border/70 bg-surface-low p-8 text-center space-y-2 max-w-[34rem]">
          <BarChart3 size={22} className="mx-auto text-muted-foreground" aria-hidden="true" />
          <h2 className="text-[1.0625rem] font-medium text-foreground">Administrator access required</h2>
          <p className="text-[0.875rem] text-muted-foreground">
            First-party site analytics are visible only to configured workspace administrators.
          </p>
        </section>
      </WorkspacePage>
    );
  }

  const isInitialLoading = loading && !data;
  const summary = data?.summary || {
    totalEvents: 0,
    uniqueSessions: 0,
    pageViews: 0,
    installCopies: 0,
    signupsStarted: 0,
    signupsCompleted: 0,
    ctaClicks: 0,
    avgTimeOnPageSec: 0,
    installRatePct: 0,
    signupRatePct: 0,
  };
  const funnel = data?.funnel || [];
  const funnelTopSessions = Math.max(1, funnel[0]?.sessions || 0, ...funnel.map((s) => s.sessions || 0));
  const hasFunnelTraffic = funnel.some((s) => (s.sessions || 0) > 0);
  const daily = data?.dailySeries || [];
  const dailyMax = Math.max(1, ...daily.map((d) => d.views || 0));
  const devices = data?.devices || { mobile: 0, tablet: 0, desktop: 0, unknown: 0 };
  const rawDeviceTotal =
    (devices.mobile || 0) + (devices.tablet || 0) + (devices.desktop || 0) + (devices.unknown || 0);
  const totalDevSessions = Math.max(1, rawDeviceTotal);
  const vitals = data?.webVitals || {};
  const friction = data?.uxFriction || { rageClicks: [], deadClicks: [], jsErrors: [] };
  const totalFrictionCount =
    (friction.rageClicks?.length || 0) +
    (friction.deadClicks?.length || 0) +
    (friction.jsErrors?.length || 0);

  const telemetryItems = [
    {
      id: 'sessions',
      label: `Unique sessions (${days}d)`,
      value: summary.uniqueSessions.toLocaleString(),
      sub: `${summary.pageViews.toLocaleString()} views · ${summary.totalEvents.toLocaleString()} events`,
    },
    {
      id: 'installs',
      label: 'CLI install copies',
      value: summary.installCopies.toLocaleString(),
      sub: `${summary.installRatePct}% of sessions`,
    },
    {
      id: 'signups',
      label: 'Completed signups',
      value: summary.signupsCompleted.toLocaleString(),
      sub: `${summary.signupsStarted} started · ${summary.signupRatePct}% conversion`,
    },
    {
      id: 'dwell',
      label: 'Avg dwell & engagement',
      value: `${summary.avgTimeOnPageSec}s`,
      sub: `${summary.ctaClicks.toLocaleString()} CTA clicks`,
    },
  ];

  return (
    <WorkspacePage>
      <WorkspaceHeader
        title="UX & Launch Analytics"
        description="First-party cookieless traffic, campaign attribution, conversion funnel, friction signals, and Core Web Vitals."
        actions={
          <>
            <WindowPills
              value={days}
              onChange={handleChangeDays}
              ariaLabel="Analytics time window"
            />
            {onOpenAdmin && (
              <Button variant="outline" size="sm" onClick={onOpenAdmin}>
                <Activity size={14} aria-hidden="true" />
                <span>Admin Portal</span>
              </Button>
            )}
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                loadAnalytics(days);
                showNotice?.('Analytics refreshed', 'ok');
              }}
              disabled={loading}
            >
              <RefreshCw size={14} className={loading ? 'animate-spin' : ''} aria-hidden="true" />
              <span>Refresh</span>
            </Button>
          </>
        }
      />

      {/* Unified Calibrated Telemetry Strip */}
      <TelemetryStrip
        label="Traffic and conversion summary"
        columns={4}
        items={telemetryItems}
        loading={isInitialLoading}
      />

      {/* Funnel + Daily Traffic */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="rounded-card border border-border/70 bg-surface-low overflow-hidden flex flex-col">
          <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-border/60">
            <div>
              <h2 className="text-[0.9688rem] font-medium tracking-[-0.02em] text-foreground">
                Conversion Funnel
              </h2>
              <p className="text-[0.75rem] text-muted-foreground">
                Session progression from landing visit to active account
              </p>
            </div>
            <Badge variant="default">Sessions</Badge>
          </div>

          <div className="p-5 flex-1 flex flex-col justify-center">
            {isInitialLoading ? (
              <div className="space-y-3.5" aria-hidden="true">
                {[0, 1, 2, 3].map((idx) => (
                  <div key={idx} className="space-y-1.5">
                    <div className="h-4 w-44 rounded-xs bg-surface animate-pulse" />
                    <div className="h-2.5 w-full rounded-full bg-surface animate-pulse" />
                  </div>
                ))}
              </div>
            ) : !hasFunnelTraffic ? (
              <div className="py-8 text-center space-y-1.5">
                <p className="text-[0.9062rem] font-medium text-foreground">
                  No funnel sessions recorded in this {days}-day window
                </p>
                <p className="text-[0.8125rem] text-muted-foreground max-w-[46ch] mx-auto">
                  Once visitors consent to first-party telemetry, visits, CLI install copies, and signup completions populate here automatically.
                </p>
              </div>
            ) : (
              <div className="space-y-3.5">
                {funnel.map((step) => {
                  const count = step.sessions || 0;
                  const pct = Math.round((count / funnelTopSessions) * 100);
                  return (
                    <div key={step.key} className="space-y-1.5">
                      <div className="flex items-center justify-between gap-3 text-[0.8438rem]">
                        <span className="font-medium text-foreground">{step.label}</span>
                        <span className="font-mono text-[0.7812rem] text-muted-foreground tabular-nums">
                          {count.toLocaleString()}{' '}
                          <span className="text-muted-foreground/80">({pct}%)</span>
                        </span>
                      </div>
                      <div className="h-2 w-full rounded-full bg-surface overflow-hidden">
                        <div
                          className="h-full rounded-full bg-primary transition-[width] duration-300 ease-m3 motion-reduce:transition-none"
                          style={{ width: `${Math.max(count > 0 ? 4 : 0, pct)}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        <div className="rounded-card border border-border/70 bg-surface-low overflow-hidden flex flex-col">
          <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-border/60">
            <div>
              <h2 className="text-[0.9688rem] font-medium tracking-[-0.02em] text-foreground">
                Daily Views
              </h2>
              <p className="text-[0.75rem] text-muted-foreground">
                Trailing daily traffic volume (up to 14 days shown)
              </p>
            </div>
            <span className="font-mono text-[0.75rem] text-muted-foreground tabular-nums">
              {daily.length} {daily.length === 1 ? 'day' : 'days'}
            </span>
          </div>

          <div className="p-5 flex-1 flex flex-col justify-end">
            {isInitialLoading ? (
              <div className="flex items-end gap-2 h-40 pt-4" aria-hidden="true">
                {[38, 62, 50, 78, 66, 90, 72].map((h, idx) => (
                  <div
                    key={idx}
                    className="flex-1 rounded-t-control bg-surface animate-pulse"
                    style={{ height: `${h}%` }}
                  />
                ))}
              </div>
            ) : daily.length === 0 ? (
              <div className="py-8 text-center space-y-1.5 my-auto">
                <p className="text-[0.9062rem] font-medium text-foreground">
                  No daily traffic in this window
                </p>
                <p className="text-[0.8125rem] text-muted-foreground max-w-[44ch] mx-auto">
                  Switch to a wider window (30d or 90d) or visit public pages to record daily view series.
                </p>
              </div>
            ) : (
              <div
                className="flex items-end gap-2 h-40 pt-4 border-b border-border/60 pb-2"
                role="img"
                aria-label={`Daily views chart across ${Math.min(14, daily.length)} days`}
              >
                {daily.slice(-14).map((d) => {
                  const h = Math.max(d.views > 0 ? 10 : 3, Math.round((d.views / dailyMax) * 100));
                  return (
                    <div
                      key={d.date}
                      className="group flex-1 min-w-0 flex flex-col items-center gap-1.5 h-full justify-end"
                      title={`${d.date}: ${d.views} views · ${d.installs || 0} installs`}
                    >
                      <span className="font-mono text-[0.6562rem] text-muted-foreground tabular-nums opacity-80 group-hover:text-foreground">
                        {d.views}
                      </span>
                      <div className="w-full flex-1 flex items-end">
                        <div
                          className="w-full rounded-t-xs bg-primary/85 group-hover:bg-primary transition-[height,background-color] duration-200 ease-m3 motion-reduce:transition-none"
                          style={{ height: `${h}%` }}
                        />
                      </div>
                      <span className="font-mono text-[0.6562rem] text-muted-foreground tabular-nums truncate max-w-full">
                        {d.date.slice(5)}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Core Web Vitals (p75) + Device Split — flat hairline grids, zero nested cards */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-8 rounded-card border border-border/70 bg-border/70 overflow-hidden flex flex-col gap-px">
          <div className="bg-surface-low px-5 py-4 flex items-center justify-between gap-3">
            <div>
              <h2 className="text-[0.9688rem] font-medium tracking-[-0.02em] text-foreground">
                Core Web Vitals (p75)
              </h2>
              <p className="text-[0.75rem] text-muted-foreground">
                Real-user 75th-percentile field timings across public and workspace routes
              </p>
            </div>
            <Activity size={15} className="text-muted-foreground shrink-0" aria-hidden="true" />
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-px flex-1">
            {VITAL_SPECS.map((spec) => {
              const info = vitals[spec.key] || { p75: null, samples: 0 };
              const st = vitalStatus(spec, info.p75);
              return (
                <div key={spec.key} className="bg-surface-low p-4 sm:p-5 flex flex-col justify-between gap-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="font-mono text-[0.7812rem] font-medium text-foreground">
                        {spec.key}
                      </div>
                      <div className="text-[0.7188rem] text-muted-foreground">{spec.name}</div>
                    </div>
                    <Badge variant={st.variant}>{st.label}</Badge>
                  </div>

                  {isInitialLoading ? (
                    <div className="space-y-1.5" aria-hidden="true">
                      <div className="h-6 w-20 rounded-control bg-surface animate-pulse" />
                      <div className="h-3.5 w-24 rounded-xs bg-surface/80 animate-pulse" />
                    </div>
                  ) : (
                    <div className="space-y-1">
                      <div className="font-mono text-[1.25rem] font-medium tracking-[-0.02em] text-foreground tabular-nums">
                        {formatVital(spec.key, info.p75)}
                      </div>
                      <div className="font-mono text-[0.7188rem] text-muted-foreground tabular-nums leading-snug">
                        <div className="whitespace-nowrap">
                          {info.samples} {info.samples === 1 ? 'sample' : 'samples'}
                        </div>
                        <div className="whitespace-nowrap text-muted-foreground/80">
                          Target {spec.target}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        <div className="lg:col-span-4 rounded-card border border-border/70 bg-surface-low overflow-hidden flex flex-col">
          <div className="px-5 py-4 border-b border-border/60 flex items-center justify-between gap-2">
            <div>
              <h2 className="text-[0.9688rem] font-medium tracking-[-0.02em] text-foreground">
                Viewport Classes
              </h2>
              <p className="text-[0.75rem] text-muted-foreground">Session share by form factor</p>
            </div>
            <span className="font-mono text-[0.75rem] text-muted-foreground tabular-nums">
              {rawDeviceTotal.toLocaleString()} total
            </span>
          </div>

          <div className="p-5 space-y-3.5 flex-1 flex flex-col justify-center">
            {[
              { id: 'desktop', label: 'Desktop', Icon: Laptop, count: devices.desktop || 0 },
              { id: 'mobile', label: 'Mobile', Icon: Smartphone, count: devices.mobile || 0 },
              { id: 'tablet', label: 'Tablet', Icon: Tablet, count: devices.tablet || 0 },
            ].map(({ id, label, Icon, count }) => {
              const pct = rawDeviceTotal === 0 ? 0 : Math.round((count / totalDevSessions) * 100);
              return (
                <div key={id} className="space-y-1.5">
                  <div className="flex items-center justify-between gap-3 text-[0.8438rem]">
                    <span className="inline-flex items-center gap-2 font-medium text-foreground">
                      <Icon size={14} className="text-muted-foreground" aria-hidden="true" />
                      <span>{label}</span>
                    </span>
                    <span className="font-mono text-[0.7812rem] text-muted-foreground tabular-nums">
                      {isInitialLoading ? '—' : `${count.toLocaleString()} (${pct}%)`}
                    </span>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-surface overflow-hidden">
                    <div
                      className="h-full rounded-full bg-primary/80 transition-[width] duration-300 ease-m3 motion-reduce:transition-none"
                      style={{ width: `${isInitialLoading ? 0 : Math.max(count > 0 ? 4 : 0, pct)}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* UTM Attribution + Top Pages — semantic tables, zero nested chips */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="rounded-card border border-border/70 bg-surface-low overflow-hidden flex flex-col">
          <div className="px-5 py-4 border-b border-border/60 flex items-center justify-between gap-3">
            <div>
              <h2 className="text-[0.9688rem] font-medium tracking-[-0.02em] text-foreground">
                Campaign &amp; UTM Reach
              </h2>
              <p className="text-[0.75rem] text-muted-foreground">
                Attributed sessions, CLI copies, and signups by channel
              </p>
            </div>
            <Globe size={15} className="text-muted-foreground shrink-0" aria-hidden="true" />
          </div>

          {isInitialLoading ? (
            <div className="p-5 space-y-2.5" aria-hidden="true">
              {[0, 1, 2].map((i) => (
                <div key={i} className="h-8 rounded-control bg-surface animate-pulse" />
              ))}
            </div>
          ) : (data?.utmCampaigns || []).length === 0 ? (
            <div className="p-8 text-center space-y-1.5 my-auto">
              <p className="text-[0.9062rem] font-medium text-foreground">No UTM-tagged visits yet</p>
              <p className="text-[0.8125rem] text-muted-foreground max-w-[46ch] mx-auto">
                Append <code className="font-mono text-[0.75rem] text-foreground">?utm_source=producthunt</code>{' '}
                or <code className="font-mono text-[0.75rem] text-foreground">?utm_source=x</code> to campaign links to compare channel conversion.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-[0.8125rem]">
                <thead>
                  <tr className="border-b border-border/60 bg-surface/40 text-muted-foreground text-[0.75rem]">
                    <th className="py-2.5 px-4 font-medium">Channel &amp; Campaign</th>
                    <th className="py-2.5 px-3.5 font-medium text-right">Sessions</th>
                    <th className="py-2.5 px-3.5 font-medium text-right">Installs</th>
                    <th className="py-2.5 px-4 font-medium text-right">Signups</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/50">
                  {data.utmCampaigns.map((u, idx) => (
                    <tr key={`${u.source}-${u.content}-${idx}`} className="hover:bg-surface/40 transition-colors">
                      <td className="py-2.5 px-4 min-w-0">
                        <div className="truncate">
                          <span className="font-medium text-foreground">{u.source || 'direct'}</span>
                          {u.medium && (
                            <span className="text-muted-foreground"> / {u.medium}</span>
                          )}
                        </div>
                        {([u.campaign, u.content].filter(Boolean).length > 0) && (
                          <div className="font-mono text-[0.7188rem] text-muted-foreground truncate">
                            {[u.campaign, u.content].filter(Boolean).join(' · ')}
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 px-3.5 font-mono text-foreground text-right tabular-nums whitespace-nowrap">
                        {u.sessions}
                      </td>
                      <td className="py-2.5 px-3.5 font-mono text-muted-foreground text-right tabular-nums whitespace-nowrap">
                        {u.installs}
                      </td>
                      <td className="py-2.5 px-4 font-mono text-muted-foreground text-right tabular-nums whitespace-nowrap">
                        {u.signups}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="rounded-card border border-border/70 bg-surface-low overflow-hidden flex flex-col">
          <div className="px-5 py-4 border-b border-border/60 flex items-center justify-between gap-3">
            <div>
              <h2 className="text-[0.9688rem] font-medium tracking-[-0.02em] text-foreground">
                Top Routes &amp; Scroll Depth
              </h2>
              <p className="text-[0.75rem] text-muted-foreground">
                Most visited paths with average scroll completion and dwell time
              </p>
            </div>
            <span className="font-mono text-[0.75rem] text-muted-foreground tabular-nums">
              {(data?.topPages || []).length} routes
            </span>
          </div>

          {isInitialLoading ? (
            <div className="p-5 space-y-2.5" aria-hidden="true">
              {[0, 1, 2].map((i) => (
                <div key={i} className="h-8 rounded-control bg-surface animate-pulse" />
              ))}
            </div>
          ) : (data?.topPages || []).length === 0 ? (
            <div className="p-8 text-center space-y-1.5 my-auto">
              <p className="text-[0.9062rem] font-medium text-foreground">No page views recorded yet</p>
              <p className="text-[0.8125rem] text-muted-foreground max-w-[42ch] mx-auto">
                Route views, scroll depth milestones, and average dwell times appear here as traffic arrives.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-[0.8125rem]">
                <thead>
                  <tr className="border-b border-border/60 bg-surface/40 text-muted-foreground text-[0.75rem]">
                    <th className="py-2.5 px-4 font-medium">Route</th>
                    <th className="py-2.5 px-4 font-medium text-right">Views</th>
                    <th className="py-2.5 px-4 font-medium text-right">Avg Scroll</th>
                    <th className="py-2.5 px-4 font-medium text-right">Avg Dwell</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/50">
                  {data.topPages.map((p) => (
                    <tr key={p.path} className="hover:bg-surface/40 transition-colors">
                      <td className="py-2.5 px-4 font-mono text-[0.7812rem] text-foreground max-w-[240px] truncate">
                        {p.path}
                      </td>
                      <td className="py-2.5 px-4 font-mono text-foreground text-right tabular-nums">
                        {p.views}
                      </td>
                      <td className="py-2.5 px-4 font-mono text-muted-foreground text-right tabular-nums">
                        {p.avgScrollPct ?? 0}%
                      </td>
                      <td className="py-2.5 px-4 font-mono text-muted-foreground text-right tabular-nums">
                        {p.avgTimeSec ?? 0}s
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>

      {/* UX Friction Signals — single divided hairline surface */}
      <section className="rounded-card border border-border/70 bg-border/70 overflow-hidden flex flex-col gap-px">
        <div className="bg-surface-low px-5 py-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-[0.9688rem] font-medium tracking-[-0.02em] text-foreground">
              UX Friction Signals
            </h2>
            <p className="text-[0.75rem] text-muted-foreground">
              Automated detection of repeated rapid taps, non-interactive clicks, and uncaught client exceptions
            </p>
          </div>
          <Badge variant={totalFrictionCount > 0 ? 'warn' : 'default'}>
            <AlertTriangle size={12} aria-hidden="true" />
            <span>
              {totalFrictionCount === 0
                ? '0 friction signals'
                : `${totalFrictionCount} signal${totalFrictionCount === 1 ? '' : 's'}`}
            </span>
          </Badge>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-px">
          {[
            {
              title: 'Rage clicks',
              empty: 'No repeated frustration clicks detected.',
              items: friction.rageClicks || [],
              key: 'label',
            },
            {
              title: 'Dead clicks',
              empty: 'No dead clicks on inert elements.',
              items: friction.deadClicks || [],
              key: 'label',
            },
            {
              title: 'Client JS errors',
              empty: 'Zero uncaught runtime exceptions.',
              items: friction.jsErrors || [],
              key: 'message',
            },
          ].map((col) => (
            <div key={col.title} className="bg-surface-low p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[0.8438rem] font-medium text-foreground">{col.title}</span>
                <span className="font-mono text-[0.75rem] text-muted-foreground tabular-nums">
                  {col.items.length}
                </span>
              </div>

              {col.items.length === 0 ? (
                <p className="text-[0.8125rem] text-muted-foreground">{col.empty}</p>
              ) : (
                <ul className="divide-y divide-border/50 border-t border-border/50">
                  {col.items.slice(0, 5).map((item, idx) => (
                    <li
                      key={`${item.path}-${idx}`}
                      className="py-2.5 flex items-start justify-between gap-2.5 text-[0.7812rem]"
                    >
                      <div className="min-w-0">
                        <div className="font-mono text-[0.7188rem] text-muted-foreground truncate">
                          {item.path}
                        </div>
                        <div className="text-foreground truncate">{item[col.key] || '—'}</div>
                      </div>
                      <Badge variant="warn" className="tabular-nums shrink-0">
                        {item.count}
                      </Badge>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ))}
        </div>
      </section>

      {/* Recent Telemetry Stream */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-[1rem] font-medium tracking-[-0.02em] text-foreground">
              Recent Telemetry Events
            </h2>
            <p className="text-[0.8125rem] text-muted-foreground">
              Latest anonymized first-party events captured in this window
            </p>
          </div>

          <div className="relative w-full sm:w-72">
            <Search
              size={14}
              className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted-foreground"
              aria-hidden="true"
            />
            <Input
              type="search"
              value={eventQuery}
              onChange={(e) => setEventQuery(e.target.value)}
              placeholder="Filter route, event, UTM…"
              aria-label="Filter recent telemetry events"
              className="h-9 rounded-full pl-9 text-[0.8125rem]"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter telemetry by event type">
          {EVENT_FILTERS.map((f) => {
            const active = eventFilter === f.id;
            return (
              <button
                key={f.id}
                type="button"
                aria-pressed={active}
                onClick={() => setEventFilter(f.id)}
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

        <div className="rounded-card border border-border/70 bg-surface-low overflow-hidden">
          {isInitialLoading ? (
            <div className="p-6 space-y-2.5" aria-hidden="true">
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className="h-9 rounded-control bg-surface animate-pulse" />
              ))}
            </div>
          ) : filteredEvents.length === 0 ? (
            <div className="p-10 text-center space-y-2">
              <p className="text-[0.9375rem] font-medium text-foreground">
                {recentEvents.length === 0 ? 'No telemetry events recorded yet' : 'No events match this filter'}
              </p>
              <p className="text-[0.8125rem] text-muted-foreground max-w-[46ch] mx-auto">
                {recentEvents.length === 0
                  ? 'Page views, CLI install copies, scroll milestones, and Web Vitals stream here in real time.'
                  : 'Clear the search query or switch back to All events.'}
              </p>
              {recentEvents.length > 0 && (
                <div className="pt-1">
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      setEventFilter('all');
                      setEventQuery('');
                    }}
                  >
                    Reset filters
                  </Button>
                </div>
              )}
            </div>
          ) : (
            <div className="overflow-x-auto max-h-[26rem] overflow-y-auto">
              <table className="w-full text-left border-collapse text-[0.8125rem]">
                <thead className="sticky top-0 z-10 bg-surface-low">
                  <tr className="border-b border-border/70 bg-surface/50 text-muted-foreground text-[0.75rem]">
                    <th className="py-3 px-4 font-medium">When</th>
                    <th className="py-3 px-4 font-medium">Event</th>
                    <th className="py-3 px-4 font-medium">Route</th>
                    <th className="py-3 px-4 font-medium">Detail</th>
                    <th className="py-3 px-4 font-medium">Source</th>
                    <th className="py-3 px-4 font-medium">Viewport</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/50">
                  {filteredEvents.map((ev, idx) => (
                    <tr
                      key={`${ev.createdAt}-${ev.eventName}-${idx}`}
                      className="hover:bg-surface/40 transition-colors"
                    >
                      <td className="py-2.5 px-4 font-mono text-[0.75rem] text-muted-foreground whitespace-nowrap tabular-nums">
                        {timeAgo(ev.createdAt)}
                      </td>
                      <td className="py-2.5 px-4 whitespace-nowrap">
                        <Badge variant={eventBadgeVariant(ev.eventName)}>
                          {formatEventName(ev.eventName)}
                        </Badge>
                      </td>
                      <td className="py-2.5 px-4 font-mono text-[0.75rem] text-foreground max-w-[200px] truncate">
                        {ev.path || '/'}
                      </td>
                      <td className="py-2.5 px-4 text-muted-foreground max-w-[280px] truncate">
                        {ev.detail || '—'}
                      </td>
                      <td className="py-2.5 px-4 font-mono text-[0.75rem] text-muted-foreground whitespace-nowrap">
                        {ev.utmSource || 'direct'}
                      </td>
                      <td className="py-2.5 px-4 font-mono text-[0.75rem] text-muted-foreground whitespace-nowrap">
                        {ev.viewport || '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>
    </WorkspacePage>
  );
}
