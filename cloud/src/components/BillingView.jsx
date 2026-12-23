import React, { useEffect, useState } from 'react';
import { ArrowRight, Check, ExternalLink, Minimize2 } from 'lucide-react';
import { Button } from './ui/Button.jsx';
import { Badge } from './ui/Badge.jsx';
import { Tabs, TabsList, TabsTrigger } from './ui/Tabs.jsx';
import { friendlyError } from '../lib/errors.js';
import { PLANS, priceUnit } from '../lib/plans.js';
import { fullTimestamp, timeAgo } from '../lib/time.js';
import { trackEvent } from '../lib/analytics.js';
import { LEGAL } from '../lib/legal.js';

export default function BillingView({
  user,
  account,
  activeDeviceCount,
  deltaCount,
  onRefreshWorkspace,
  onNavigate,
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
    trackEvent('upgrade_clicked', { plan: planId, interval });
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
        onError(friendlyError(payload, 'Could not start upgrade.'));
        return;
      }
      if (payload.mode === 'polar' && payload.url) {
        window.location.assign(payload.url);
        return;
      }
      const planName = PLANS.find((x) => x.id === planId)?.name || 'Plan';
      onNotice(`${planName} requested. We will email you when it is active.`, 'ok');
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
    trackEvent('billing_portal_opened', { plan: account?.plan || 'free' });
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
        onError(friendlyError(payload, 'Could not compact backups.'));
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
  const plans = PLANS;
  const pendingPlans = new Set(
    (statusData?.upgradeRequests || []).filter((r) => r.status === 'requested').map((r) => r.requestedPlan)
  );
  const atDeviceLimit = usedDevices >= maxDevices;
  const canCompact = usedBundles > 25;
  const requests = statusData?.upgradeRequests || [];

  return (
    <div className="px-6 py-7 max-w-[1160px] space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-rule pb-5">
        <div>
          <h1 className="font-display text-[24px] font-semibold text-ink">Billing</h1>
          <p className="mt-1 text-[14px] text-muted">
            Usage, backups, and your plan.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="secondary"
            size="sm"
            disabled={compacting || !canCompact}
            title={canCompact ? 'Keep the newest 25 backups and remove older ones.' : 'Nothing to compact yet. Available above 25 backups.'}
            onClick={handleCompact}
          >
            <Minimize2 size={14} strokeWidth={1.75} aria-hidden="true" />
            <span>{compacting ? 'Compacting...' : 'Compact old backups'}</span>
          </Button>
          {statusData?.hasBillingCustomer && (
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
          <div className="mt-1 font-display text-[26px] font-bold text-[#b83708] capitalize">
            {currentPlan}
          </div>
        </div>
        <div className="py-5 sm:px-6">
          <div className="text-[12px] text-muted">Devices</div>
          <div className="mt-1 font-mono text-[26px] font-medium text-ink tabular-nums">
            {usedDevices} / {maxDevices}
          </div>
          <div className="mt-2.5 h-2.5 w-full bg-[#e8e3d8] border-2 border-[#0d0d0d] overflow-hidden rounded-[2px]">
            <div
              className={`h-full transition-transform duration-200 origin-left ${atDeviceLimit ? 'bg-bad' : 'bg-accent'}`}
              style={{ transform: `scaleX(${Math.min(1, usedDevices / Math.max(1, maxDevices))})` }}
            />
          </div>
          {atDeviceLimit && (
            <div className="mt-2 text-[12px] text-bad">Limit reached. Upgrade or revoke a device.</div>
          )}
        </div>
        <div className="py-5 sm:pl-6">
          <div className="text-[12px] text-muted">Encrypted backups</div>
          <div className="mt-1 font-mono text-[26px] font-medium text-ink tabular-nums">
            {usedBundles} / {maxBundles}
          </div>
          <div className="mt-2.5 h-2.5 w-full bg-[#e8e3d8] border-2 border-[#0d0d0d] overflow-hidden rounded-[2px]">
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
              <TabsTrigger value="yearly" variant="pill">
                <span>Yearly</span>
                <Badge variant="ok" className="ml-1">Save 17%</Badge>
              </TabsTrigger>
            </TabsList>
          </Tabs>
        </div>

        {(
          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            {plans.map((p) => {
              const isCurrent = p.id === currentPlan;
              const price = interval === 'yearly' ? p.yearlyUsd : p.monthlyUsd;
              return (
                <div
                  key={p.id}
                  className={`flex flex-col p-6 rounded-[2px] border-2 border-[#0d0d0d] ${
                    p.popular ? 'bg-[#ffd600] shadow-[5px_5px_0_#0d0d0d]' : 'bg-white shadow-[3px_3px_0_#0d0d0d]'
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
                  <p className="mt-1.5 min-h-[20px] text-[13px] text-muted">{p.tagline}</p>

                  <div className="mt-5 flex items-baseline gap-1.5">
                    <span className="font-mono text-[34px] font-medium text-ink tabular-nums leading-none">
                      ${price}
                    </span>
                    <span className="text-[13px] text-muted">{priceUnit(p, interval)}</span>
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
                        {isCurrent ? 'Current plan' : 'Included'}
                      </Button>
                    ) : pendingPlans.has(p.id) ? (
                      <Button variant="secondary" size="sm" disabled className="w-full">
                        <Check size={14} strokeWidth={2} aria-hidden="true" />
                        <span>Requested</span>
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
                            : statusData?.billingConfigured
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

      {/* Refund & self-serve billing notice */}
      <div className="rounded-[2px] border-2 border-[#0d0d0d] bg-[#e8e3d8] px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-[13px] font-medium text-[#242424]">
        <span>
          All prices in USD · Billed via <strong>Polar.sh</strong> (Merchant of Record) ·{' '}
          <strong>{LEGAL.refundWindowDays}-day money-back guarantee</strong> on first-time paid
          plans · Cancel anytime via the billing portal or{' '}
          <a href={`mailto:${LEGAL.billingEmail}`} className="font-bold text-[#0d0d0d] underline underline-offset-2 hover:text-[#b83708]">
            {LEGAL.billingEmail}
          </a>
          .
        </span>
        <a
          href="/refund"
          onClick={(e) => onNavigate?.('refund', e)}
          className="font-mono text-[12px] font-bold text-[#0d0d0d] underline underline-offset-2 hover:text-[#b83708]"
        >
          Refund Policy
        </a>
      </div>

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
                    <td className="py-3 pr-4 font-medium capitalize text-ink">{r.requestedPlan}</td>
                    <td className="py-3 px-4 text-muted capitalize">{r.interval}</td>
                    <td className="py-3 px-4">
                      <Badge variant="accent" className="capitalize">
                        {r.status === 'requested' ? 'Pending' : r.status}
                      </Badge>
                    </td>
                    <td className="py-3 pl-4 text-[12px] text-muted" title={fullTimestamp(r.createdAt)}>
                      {timeAgo(r.createdAt)}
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
