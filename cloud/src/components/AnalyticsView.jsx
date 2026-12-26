import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  Clock,
  Globe,
  Laptop,
  MousePointerClick,
  RefreshCw,
  Smartphone,
  Tablet,
  TrendingUp,
  Users,
} from 'lucide-react';
import { getCurrentUser } from '../auth.js';
import { Button } from './ui/Button.jsx';
import { Badge } from './ui/Badge.jsx';
import { friendlyError } from '../lib/errors.js';
import { timeAgo } from '../lib/time.js';

const WINDOWS = [
  { days: 1, label: '24h' },
  { days: 7, label: '7d' },
  { days: 30, label: '30d' },
];

function vitalTone(metric, value) {
  if (value == null) return 'default';
  if (metric === 'LCP') return value <= 2500 ? 'ok' : value <= 4000 ? 'warn' : 'bad';
  if (metric === 'CLS') return value <= 0.1 ? 'ok' : value <= 0.25 ? 'warn' : 'bad';
  if (metric === 'INP') return value <= 200 ? 'ok' : value <= 500 ? 'warn' : 'bad';
  if (metric === 'TTFB') return value <= 800 ? 'ok' : value <= 1800 ? 'warn' : 'bad';
  return 'default';
}

function formatVital(metric, value) {
  if (value == null) return '—';
  if (metric === 'CLS') return Number(value).toFixed(3);
  return `${Math.round(value)} ms`;
}

export default function AnalyticsView({ showNotice, setErrorMsg, onOpenAdmin }) {
  const [days, setDays] = useState(7);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [forbidden, setForbidden] = useState(false);

  const loadAnalytics = useCallback(
    async (winDays) => {
      setLoading(true);
      setForbidden(false);
      try {
        const user = getCurrentUser();
        const token = user ? await user.getIdToken() : '';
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
    [setErrorMsg]
  );

  useEffect(() => {
    loadAnalytics(days);
  }, [days, loadAnalytics]);

  if (forbidden) {
    return (
      <section className="rounded-card border border-border/70 bg-surface-low p-8 text-center space-y-2">
        <BarChart3 size={22} className="mx-auto text-muted-foreground" aria-hidden="true" />
        <h2 className="text-[1.125rem] font-medium text-foreground">Owner access required</h2>
        <p className="text-[0.875rem] text-muted-foreground">
          First-party site analytics are visible only to configured workspace administrators.
        </p>
      </section>
    );
  }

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
  const funnelMax = Math.max(1, ...funnel.map((s) => s.sessions || 0));
  const daily = data?.dailySeries || [];
  const dailyMax = Math.max(1, ...daily.map((d) => d.views || 0));
  const devices = data?.devices || { mobile: 0, tablet: 0, desktop: 0, unknown: 0 };
  const totalDevSessions = Math.max(
    1,
    (devices.mobile || 0) + (devices.tablet || 0) + (devices.desktop || 0) + (devices.unknown || 0)
  );
  const vitals = data?.webVitals || {};
  const friction = data?.uxFriction || { rageClicks: [], deadClicks: [], jsErrors: [] };

  return (
    <div className="space-y-6">
      {/* Header */}
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-[1.5rem] font-medium tracking-[-0.025em] text-foreground">
            UX &amp; Launch Analytics
          </h1>
          <p className="text-[0.875rem] text-muted-foreground">
            First-party cookieless traffic, campaign UTMs, scroll depth, friction signals, and Core Web Vitals.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div className="inline-flex items-center rounded-full bg-surface-low border border-border/70 p-1">
            {WINDOWS.map((w) => (
              <button
                key={w.days}
                type="button"
                onClick={() => setDays(w.days)}
                className={`rounded-full px-3.5 py-1.5 text-[0.8125rem] font-medium transition-colors duration-200 ease-m3 motion-reduce:transition-none ${
                  days === w.days
                    ? 'bg-primary-container text-on-primary-container'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                {w.label}
              </button>
            ))}
          </div>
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
        </div>
      </header>

      {/* KPI Strip */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="rounded-card border border-border/70 bg-surface-low p-5 space-y-2">
          <div className="flex items-center justify-between text-muted-foreground">
            <span className="text-[0.7812rem] font-medium">Sessions</span>
            <Users size={15} aria-hidden="true" />
          </div>
          <div className="font-mono text-[1.75rem] font-medium tracking-[-0.03em] text-foreground tabular-nums">
            {summary.uniqueSessions}
          </div>
          <div className="text-[0.75rem] text-muted-foreground tabular-nums">
            {summary.pageViews} page views · {summary.totalEvents} events
          </div>
        </div>

        <div className="rounded-card border border-border/70 bg-surface-low p-5 space-y-2">
          <div className="flex items-center justify-between text-muted-foreground">
            <span className="text-[0.7812rem] font-medium">Install Copies</span>
            <MousePointerClick size={15} aria-hidden="true" />
          </div>
          <div className="font-mono text-[1.75rem] font-medium tracking-[-0.03em] text-foreground tabular-nums">
            {summary.installCopies}
          </div>
          <div className="text-[0.75rem] text-muted-foreground tabular-nums">
            {summary.installRatePct}% of sessions
          </div>
        </div>

        <div className="rounded-card border border-border/70 bg-surface-low p-5 space-y-2">
          <div className="flex items-center justify-between text-muted-foreground">
            <span className="text-[0.7812rem] font-medium">Signups</span>
            <TrendingUp size={15} aria-hidden="true" />
          </div>
          <div className="font-mono text-[1.75rem] font-medium tracking-[-0.03em] text-foreground tabular-nums">
            {summary.signupsCompleted}
          </div>
          <div className="text-[0.75rem] text-muted-foreground tabular-nums">
            {summary.signupsStarted} started · {summary.signupRatePct}% rate
          </div>
        </div>

        <div className="rounded-card border border-border/70 bg-surface-low p-5 space-y-2">
          <div className="flex items-center justify-between text-muted-foreground">
            <span className="text-[0.7812rem] font-medium">Avg Dwell</span>
            <Clock size={15} aria-hidden="true" />
          </div>
          <div className="font-mono text-[1.75rem] font-medium tracking-[-0.03em] text-foreground tabular-nums">
            {summary.avgTimeOnPageSec}s
          </div>
          <div className="text-[0.75rem] text-muted-foreground tabular-nums">
            {summary.ctaClicks} CTA clicks
          </div>
        </div>
      </section>

      {/* Funnel + Daily Activity */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-card border border-border/70 bg-surface-low p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-[1rem] font-medium text-foreground">Conversion Funnel</h2>
            <Badge variant="default">Sessions</Badge>
          </div>
          <div className="space-y-3">
            {funnel.map((step) => {
              const pct = Math.round(((step.sessions || 0) / funnelMax) * 100);
              return (
                <div key={step.key} className="space-y-1.5">
                  <div className="flex items-center justify-between text-[0.8438rem]">
                    <span className="text-foreground">{step.label}</span>
                    <span className="font-mono text-muted-foreground tabular-nums">
                      {step.sessions}
                    </span>
                  </div>
                  <div className="h-2 w-full rounded-full bg-surface overflow-hidden">
                    <div
                      className="h-full rounded-full bg-primary transition-[width] duration-300 ease-m3 motion-reduce:transition-none"
                      style={{ width: `${Math.max(step.sessions > 0 ? 4 : 0, pct)}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="rounded-card border border-border/70 bg-surface-low p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-[1rem] font-medium text-foreground">Daily Views</h2>
            <span className="font-mono text-[0.75rem] text-muted-foreground tabular-nums">
              {daily.length} day{daily.length === 1 ? '' : 's'}
            </span>
          </div>
          {daily.length === 0 ? (
            <p className="text-[0.875rem] text-muted-foreground py-8 text-center">
              No daily traffic recorded in this window yet.
            </p>
          ) : (
            <div className="flex items-end gap-2 h-36 pt-2">
              {daily.slice(-14).map((d) => {
                const h = Math.max(d.views > 0 ? 8 : 3, Math.round((d.views / dailyMax) * 100));
                return (
                  <div key={d.date} className="flex-1 flex flex-col items-center gap-1.5 h-full justify-end">
                    <div
                      className="w-full rounded-t-control bg-primary/80 transition-[height] duration-300 ease-m3"
                      style={{ height: `${h}%` }}
                      title={`${d.date}: ${d.views} views, ${d.installs} installs`}
                    />
                    <span className="font-mono text-[0.625rem] text-muted-foreground tabular-nums">
                      {d.date.slice(5)}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>

      {/* Core Web Vitals + Devices */}
      <section className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2 rounded-card border border-border/70 bg-surface-low p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-[1rem] font-medium text-foreground">Core Web Vitals (p75)</h2>
            <Activity size={15} className="text-muted-foreground" aria-hidden="true" />
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {['LCP', 'CLS', 'INP', 'TTFB'].map((metric) => {
              const info = vitals[metric] || { p75: null, samples: 0 };
              return (
                <div key={metric} className="rounded-inner border border-border/60 bg-surface p-3.5 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[0.75rem] text-muted-foreground">{metric}</span>
                    <Badge variant={vitalTone(metric, info.p75)}>
                      {info.samples}
                    </Badge>
                  </div>
                  <div className="font-mono text-[1.125rem] font-medium text-foreground tabular-nums">
                    {formatVital(metric, info.p75)}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="rounded-card border border-border/70 bg-surface-low p-6 space-y-4">
          <h2 className="text-[1rem] font-medium text-foreground">Devices</h2>
          <div className="space-y-2.5 text-[0.8438rem]">
            {[
              { id: 'mobile', label: 'Mobile', Icon: Smartphone, count: devices.mobile || 0 },
              { id: 'tablet', label: 'Tablet', Icon: Tablet, count: devices.tablet || 0 },
              { id: 'desktop', label: 'Desktop', Icon: Laptop, count: devices.desktop || 0 },
            ].map(({ id, label, Icon, count }) => (
              <div key={id} className="flex items-center justify-between gap-3">
                <span className="inline-flex items-center gap-2 text-foreground">
                  <Icon size={14} className="text-muted-foreground" aria-hidden="true" />
                  {label}
                </span>
                <span className="font-mono text-muted-foreground tabular-nums">
                  {count} ({Math.round((count / totalDevSessions) * 100)}%)
                </span>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* UTM Attribution + Top Pages */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-card border border-border/70 bg-surface-low p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-[1rem] font-medium text-foreground">Campaign &amp; UTM Reach</h2>
            <Globe size={15} className="text-muted-foreground" aria-hidden="true" />
          </div>
          {(data?.utmCampaigns || []).length === 0 ? (
            <p className="text-[0.875rem] text-muted-foreground">
              No UTM-tagged visits recorded yet. Share links with <span className="font-mono">utm_source</span> to compare X, Threads, Instagram, and Product Hunt.
            </p>
          ) : (
            <div className="space-y-2">
              {data.utmCampaigns.map((u, idx) => (
                <div
                  key={`${u.source}-${u.content}-${idx}`}
                  className="rounded-inner bg-surface px-3.5 py-2.5 flex items-center justify-between gap-3 text-[0.8125rem]"
                >
                  <div className="min-w-0">
                    <div className="font-medium text-foreground truncate">
                      {u.source} <span className="text-muted-foreground font-normal">/ {u.medium}</span>
                    </div>
                    <div className="font-mono text-[0.7188rem] text-muted-foreground truncate">
                      {u.campaign} · {u.content}
                    </div>
                  </div>
                  <div className="font-mono text-[0.75rem] text-foreground shrink-0 tabular-nums text-right">
                    <div>{u.sessions} sess</div>
                    <div className="text-muted-foreground">{u.installs} inst · {u.signups} sign</div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-card border border-border/70 bg-surface-low p-6 space-y-4">
          <h2 className="text-[1rem] font-medium text-foreground">Top Pages</h2>
          {(data?.topPages || []).length === 0 ? (
            <p className="text-[0.875rem] text-muted-foreground">No page views recorded yet.</p>
          ) : (
            <div className="space-y-2">
              {data.topPages.map((p) => (
                <div
                  key={p.path}
                  className="rounded-inner bg-surface px-3.5 py-2.5 flex items-center justify-between gap-3 text-[0.8125rem]"
                >
                  <span className="font-mono text-foreground truncate">{p.path}</span>
                  <span className="font-mono text-[0.75rem] text-muted-foreground shrink-0 tabular-nums">
                    {p.views}v · {p.avgScrollPct}% · {p.avgTimeSec}s
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* UX Friction Signals */}
      <section className="rounded-card border border-border/70 bg-surface-low p-6 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-[1rem] font-medium text-foreground">UX Friction Signals</h2>
          <AlertTriangle size={15} className="text-muted-foreground" aria-hidden="true" />
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {[
            { title: 'Rage clicks', items: friction.rageClicks || [], key: 'label' },
            { title: 'Dead clicks', items: friction.deadClicks || [], key: 'label' },
            { title: 'Client errors', items: friction.jsErrors || [], key: 'message' },
          ].map((col) => (
            <div key={col.title} className="space-y-2">
              <div className="flex items-center justify-between text-[0.8125rem] font-medium text-foreground">
                <span>{col.title}</span>
                <span className="font-mono text-muted-foreground tabular-nums">{col.items.length}</span>
              </div>
              {col.items.length === 0 ? (
                <div className="rounded-inner bg-surface px-3.5 py-3 text-[0.7812rem] text-muted-foreground">
                  Clean — none detected.
                </div>
              ) : (
                <div className="space-y-1.5">
                  {col.items.slice(0, 5).map((item, idx) => (
                    <div
                      key={`${item.path}-${idx}`}
                      className="rounded-inner bg-surface px-3 py-2 text-[0.75rem] flex items-start justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="font-mono text-muted-foreground truncate">{item.path}</div>
                        <div className="text-foreground truncate">{item[col.key]}</div>
                      </div>
                      <Badge variant="warn">{item.count}</Badge>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      </section>

      {/* Recent Activity Feed */}
      <section className="rounded-card border border-border/70 bg-surface-low p-6 space-y-4">
        <h2 className="text-[1rem] font-medium text-foreground">Recent Activity</h2>
        {(data?.recentEvents || []).length === 0 ? (
          <p className="text-[0.875rem] text-muted-foreground">Waiting for incoming events…</p>
        ) : (
          <div className="space-y-1.5 max-h-80 overflow-y-auto pr-1">
            {data.recentEvents.map((ev, idx) => (
              <div
                key={`${ev.createdAt}-${ev.eventName}-${idx}`}
                className="rounded-inner bg-surface px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-[0.7812rem]"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <Badge variant="default">{ev.eventName}</Badge>
                  <span className="font-mono text-foreground truncate">{ev.path}</span>
                  {ev.detail && (
                    <span className="text-muted-foreground truncate max-w-[26ch]">{ev.detail}</span>
                  )}
                </div>
                <div className="flex items-center gap-2.5 font-mono text-[0.7188rem] text-muted-foreground shrink-0 tabular-nums">
                  {ev.utmSource && <span>{ev.utmSource}</span>}
                  <span>{ev.viewport}</span>
                  <span>{timeAgo(ev.createdAt)}</span>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
