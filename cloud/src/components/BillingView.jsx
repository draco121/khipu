import React, { useEffect, useState } from 'react';
import { ArrowRight, Check, ExternalLink, Minimize2 } from 'lucide-react';
import { Button } from './ui/Button.jsx';
import { Badge } from './ui/Badge.jsx';
import { Tabs, TabsList, TabsTrigger } from './ui/Tabs.jsx';

export default function BillingView({
  user,
  account,
  activeDeviceCount,
  deltaCount,
  onRefreshWorkspace,
  onNotice,
  onError,
}) {
  const [interval, setInterval] = useState('yearly');
  const [statusData, setStatusData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busyPlan, setBusyPlan] = useState(null);
  const [compacting, setCompacting] = useState(false);

  async function refreshStatus() {
    if (!user) return;
    setLoading(true);
    try {
      const token = await user.getIdToken();
      const res = await fetch('/api/v1/billing/status', {
        headers: { Authorization: `Bearer ${token}` },
      });
      const payload = await res.json();
      if (res.ok) setStatusData(payload);
    } catch {
      // Fallback to workspace snapshot props
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    refreshStatus();
    const params = new URLSearchParams(window.location.search);
    if (params.get('checkout') === 'success') {
      onNotice('Subscription activated. New limits are live.', 'ok');
    } else if (params.get('checkout') === 'cancelled') {
      onNotice('Checkout cancelled. Plan unchanged.', 'warn');
    }
  }, [user]);

  async function handleCheckout(planId) {
    onError(null);
    setBusyPlan(planId);
    try {
      const token = await user.getIdToken(true);
      const res = await fetch('/api/v1/billing/checkout', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ plan: planId, interval }),
      });
      const payload = await res.json();
      if (!res.ok) {
        onError(payload.message || payload.error || 'Could not start upgrade.');
        return;
      }
      if (payload.mode === 'stripe' && payload.url) {
        window.location.assign(payload.url);
        return;
      }
      onNotice(payload.message || 'Upgrade request submitted.', 'ok');
      await refreshStatus();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Upgrade failed.');
    } finally {
      setBusyPlan(null);
    }
  }

  async function handleOpenPortal() {
    onError(null);
    setBusyPlan('portal');
    try {
      const token = await user.getIdToken(true);
      const res = await fetch('/api/v1/billing/portal', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      const payload = await res.json();
      if (!res.ok || !payload.url) {
        onError(payload.message || 'Billing portal not available yet.');
        return;
      }
      window.location.assign(payload.url);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Could not open billing portal.');
    } finally {
      setBusyPlan(null);
    }
  }

  async function handleCompact() {
    onError(null);
    setCompacting(true);
    try {
      const token = await user.getIdToken(true);
      const res = await fetch('/api/v1/sync/compact', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ keepLatest: 25 }),
      });
      const payload = await res.json();
      if (!res.ok) {
        onError(payload.message || 'Could not compact backups.');
        return;
      }
      onNotice(
        payload.deleted > 0
          ? `Removed ${payload.deleted} older backups. Kept ${payload.remaining} latest.`
          : 'Already compact (25 or fewer backups).',
        'ok'
      );
      await Promise.all([
        refreshStatus(),
        onRefreshWorkspace ? onRefreshWorkspace() : Promise.resolve(),
      ]);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Compaction failed.');
    } finally {
      setCompacting(false);
    }
  }

  const currentPlan = statusData?.plan || account?.plan || 'free';
  const maxDevices = statusData?.maxDevices ?? account?.maxDevices ?? 2;
  const maxBundles = statusData?.maxBundles ?? account?.maxBundles ?? 100;
  const usedDevices = statusData?.activeDevices ?? activeDeviceCount;
  const usedBundles = statusData?.bundleCount ?? deltaCount;
  const plans = statusData?.plans || [];
  const requests = statusData?.upgradeRequests || [];

  return (
    <div className="px-6 py-7 max-w-[1160px] space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-rule pb-5">
        <div>
          <h1 className="font-display text-[24px] font-semibold text-ink">Billing</h1>
          <p className="mt-1 text-[14px] text-muted">
            Check usage, compact old backups, or change your plan.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="secondary"
            size="sm"
            disabled={compacting || usedBundles === 0}
            onClick={handleCompact}
          >
            <Minimize2 size={14} strokeWidth={1.75} aria-hidden="true" />
            <span>{compacting ? 'Compacting...' : 'Compact old backups'}</span>
          </Button>
          {statusData?.hasStripeCustomer && (
            <Button
              variant="primary"
              size="sm"
              disabled={busyPlan === 'portal'}
              onClick={handleOpenPortal}
            >
              <span>Manage subscription</span>
              <ExternalLink size={13} strokeWidth={1.8} aria-hidden="true" />
            </Button>
          )}
        </div>
      </div>

      {/* Single flat hairline metrics strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 border-y border-rule divide-y sm:divide-y-0 sm:divide-x divide-rule">
        <div className="py-5 sm:pr-6">
          <div className="text-[12px] text-muted">Current plan</div>
          <div className="mt-1 font-display text-[26px] font-semibold text-accent capitalize">
            {currentPlan}
          </div>
        </div>
        <div className="py-5 sm:px-6">
          <div className="text-[12px] text-muted">Devices</div>
          <div className="mt-1 font-mono text-[26px] font-medium text-ink tabular-nums">
            {usedDevices} / {maxDevices}
          </div>
          <div className="mt-2.5 h-1 w-full bg-paper-3 overflow-hidden rounded-full">
            <div
              className="h-full bg-accent transition-transform duration-200 origin-left"
              style={{ transform: `scaleX(${Math.min(1, usedDevices / Math.max(1, maxDevices))})` }}
            />
          </div>
        </div>
        <div className="py-5 sm:pl-6">
          <div className="text-[12px] text-muted">Encrypted backups</div>
          <div className="mt-1 font-mono text-[26px] font-medium text-ink tabular-nums">
            {usedBundles} / {maxBundles}
          </div>
          <div className="mt-2.5 h-1 w-full bg-paper-3 overflow-hidden rounded-full">
            <div
              className="h-full bg-cool transition-transform duration-200 origin-left"
              style={{ transform: `scaleX(${Math.min(1, usedBundles / Math.max(1, maxBundles))})` }}
            />
          </div>
        </div>
      </div>

      {/* Plans */}
      <section className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <h2 className="font-display text-[18px] font-semibold text-ink">Plans</h2>
          <Tabs value={interval} onValueChange={setInterval}>
            <TabsList variant="pill">
              <TabsTrigger value="monthly" variant="pill">Monthly</TabsTrigger>
              <TabsTrigger value="yearly" variant="pill">Yearly (Save 17%)</TabsTrigger>
            </TabsList>
          </Tabs>
        </div>

        {loading && plans.length === 0 ? (
          <div className="py-10 text-[14px] text-muted">Loading plans...</div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-3 border-y border-rule divide-y md:divide-y-0 md:divide-x divide-rule">
            {plans.map((p) => {
              const isCurrent = p.id === currentPlan;
              const price = interval === 'yearly' ? p.yearlyUsd : p.monthlyUsd;
              return (
                <div
                  key={p.id}
                  className={`flex flex-col py-7 md:px-6 first:md:pl-0 last:md:pr-0 ${
                    p.popular ? 'border-t-2 border-t-accent md:-mt-px' : ''
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="font-display text-[18px] font-semibold text-ink">{p.name}</h3>
                    {isCurrent ? (
                      <Badge variant="ok">Current</Badge>
                    ) : p.popular ? (
                      <Badge variant="accent">Popular</Badge>
                    ) : null}
                  </div>
                  <p className="mt-1.5 text-[13px] text-muted">{p.tagline}</p>

                  <div className="mt-5 flex items-baseline gap-1.5">
                    <span className="font-mono text-[34px] font-medium text-ink tabular-nums leading-none">
                      ${price}
                    </span>
                    <span className="text-[13px] text-muted">
                      {price === 0 ? 'forever' : p.perSeat ? '/ seat / mo' : '/ mo'}
                    </span>
                  </div>

                  <ul className="mt-6 space-y-2.5 flex-1">
                    {p.highlights.map((h) => (
                      <li key={h} className="flex items-start gap-2 text-[13px] text-ink-2">
                        <Check size={14} strokeWidth={2.2} className="mt-0.5 text-ok shrink-0" aria-hidden="true" />
                        <span>{h}</span>
                      </li>
                    ))}
                  </ul>

                  <div className="mt-7">
                    {isCurrent || p.id === 'free' ? (
                      <Button variant="secondary" size="sm" disabled className="w-full">
                        {isCurrent ? 'Active plan' : 'Included'}
                      </Button>
                    ) : (
                      <Button
                        variant={p.popular ? 'primary' : 'secondary'}
                        size="sm"
                        disabled={busyPlan === p.id}
                        onClick={() => handleCheckout(p.id)}
                        className="w-full"
                      >
                        <span>
                          {busyPlan === p.id
                            ? 'Working...'
                            : statusData?.stripeConfigured
                              ? `Upgrade to ${p.name}`
                              : `Request ${p.name}`}
                        </span>
                        <ArrowRight size={14} strokeWidth={1.8} aria-hidden="true" />
                      </Button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {requests.length > 0 && (
        <section className="space-y-3">
          <h2 className="font-display text-[16px] font-semibold text-ink">Upgrade requests</h2>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-[14px]">
              <thead>
                <tr className="border-b border-rule text-[12px] font-medium text-muted">
                  <th className="py-2.5 pr-4">Plan</th>
                  <th className="py-2.5 px-4">Interval</th>
                  <th className="py-2.5 px-4">Status</th>
                  <th className="py-2.5 pl-4">Submitted</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-rule">
                {requests.map((r) => (
                  <tr key={r.id}>
                    <td className="py-3 pr-4 font-medium uppercase text-ink">{r.requestedPlan}</td>
                    <td className="py-3 px-4 text-muted">{r.interval}</td>
                    <td className="py-3 px-4"><Badge variant="accent">{r.status}</Badge></td>
                    <td className="py-3 pl-4 font-mono text-[12px] text-muted tabular-nums">
                      {String(r.createdAt || '').replace('T', ' ').slice(0, 19)} UTC
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
