import React, { useEffect, useState } from 'react';
import { ArrowRight, Check, ExternalLink, Minimize2 } from 'lucide-react';
import { Button } from './ui/Button.jsx';
import { Badge } from './ui/Badge.jsx';
import { Tabs, TabsList, TabsTrigger } from './ui/Tabs.jsx';
import { WorkspaceHeader, WorkspacePage } from './ui/WorkspacePage.jsx';
import { friendlyError } from '../lib/errors.js';
import { PLANS, priceUnit } from '../lib/plans.js';
import { getEntitlements } from '../lib/entitlements.js';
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
    if (!user) return null;
    setLoading(true);
    try {
      const token = await user.getIdToken();
      const res = await fetch('/api/v1/billing/status', {
        headers: { Authorization: `Bearer ${token}` },
      });
      const payload = await res.json();
      if (res.ok) {
        setStatusData(payload);
        if (
          account &&
          (payload.plan !== account.plan || payload.subscriptionStatus !== account.subscriptionStatus)
        ) {
          onRefreshWorkspace?.();
        }
        return payload;
      }
    } catch {
      // Fallback to workspace snapshot props
    } finally {
      setLoading(false);
    }
    return null;
  }

  async function syncBillingFromPolar(checkoutId = '') {
    if (!user) return null;
    try {
      const token = await user.getIdToken();
      const res = await fetch('/api/v1/billing/sync', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(checkoutId ? { checkoutId } : {}),
      });
      const payload = await res.json().catch(() => null);
      return res.ok ? payload : null;
    } catch {
      return null;
    }
  }

  useEffect(() => {
    if (!user) return undefined;
    let cancelled = false;
    let pollTimer = null;
    const params = new URLSearchParams(window.location.search);
    const checkoutState = params.get('checkout');
    const checkoutId = params.get('checkout_id') || '';
    const portalReturn = params.get('portal') === 'return';

    if (checkoutState === 'success') {
      const initialPlan = account?.plan || 'free';
      onNotice('Confirming your subscription with Polar...', 'ok');
      window.history.replaceState({}, '', window.location.pathname);

      let attempts = 0;
      const poll = async () => {
        if (cancelled) return;
        const syncRes = await syncBillingFromPolar(checkoutId);
        if (cancelled) return;
        const latest = await refreshStatus();
        attempts += 1;
        if (cancelled) return;
        if (
          syncRes?.synced ||
          (latest?.plan && latest.plan !== 'free' && (initialPlan === 'free' || latest.plan !== initialPlan))
        ) {
          onNotice('Subscription activated. New limits are live.', 'ok');
          onRefreshWorkspace?.();
          return;
        }
        if (attempts < 12) {
          pollTimer = window.setTimeout(poll, 2500);
        } else {
          onRefreshWorkspace?.();
        }
      };
      poll();
    } else if (portalReturn) {
      window.history.replaceState({}, '', window.location.pathname);
      (async () => {
        await syncBillingFromPolar();
        if (cancelled) return;
        await refreshStatus();
        if (cancelled) return;
        onRefreshWorkspace?.();
      })();
    } else if (checkoutState === 'cancelled') {
      onNotice('Checkout cancelled. Plan unchanged.', 'warn');
      window.history.replaceState({}, '', window.location.pathname);
      refreshStatus();
    } else {
      refreshStatus();
    }

    return () => {
      cancelled = true;
      if (pollTimer) window.clearTimeout(pollTimer);
    };
  }, [user]);

  async function handleCheckout(planId) {
    onError(null);
    setBusyPlan(planId);
    trackEvent('upgrade_clicked', { plan: planId, interval });
    try {
      const token = await user.getIdToken();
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
      const token = await user.getIdToken();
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
      const token = await user.getIdToken();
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
  const ent = getEntitlements({
    plan: currentPlan,
    maxDevices: statusData?.maxDevices ?? account?.maxDevices,
    maxBundles: statusData?.maxBundles ?? account?.maxBundles,
    cloudSync: statusData?.cloudSync ?? account?.cloudSync,
  });
  const maxDevices = ent.maxDevices;
  const maxBundles = ent.maxBundles;
  const usedDevices = Number(statusData?.activeDevices ?? activeDeviceCount ?? 0);
  const usedBundles = Number(statusData?.bundleCount ?? deltaCount ?? 0);
  const plans = PLANS;
  const pendingPlans = new Set(
    (statusData?.upgradeRequests || []).filter((r) => r.status === 'requested').map((r) => r.requestedPlan)
  );
  const atDeviceLimit = !ent.unlimitedDevices && usedDevices >= maxDevices;
  const atMemoryLimit = !ent.unlimitedMemories && usedBundles >= maxBundles;
  const nearMemoryLimit = !ent.unlimitedMemories && !atMemoryLimit && usedBundles >= Math.floor(maxBundles * 0.8);
  const canCompact = usedBundles > 25;
  const requests = statusData?.upgradeRequests || [];

  return (
    <WorkspacePage>
      <WorkspaceHeader
        title="Billing"
        badge={
          statusData?.billingEnvironment === 'sandbox' ? (
            <Badge variant="accent">Sandbox</Badge>
          ) : null
        }
        description="Usage, backups, and your plan."
        actions={
          <>
            <Button
              variant="secondary"
              size="sm"
              disabled={compacting || !canCompact}
              title={
                canCompact
                  ? 'Keep the newest 25 backups and remove older ones.'
                  : 'Nothing to compact yet. Available above 25 backups.'
              }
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
          </>
        }
      />

      {/* 3 Tonal Usage Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="rounded-card border border-border/70 bg-surface-low p-5">
          <div className="text-[0.7812rem] text-muted-foreground">Current plan</div>
          <div className="mt-1.5 text-[1.75rem] font-medium text-primary leading-none">
            {ent.label}
          </div>
        </div>
        <div className="rounded-card border border-border/70 bg-surface-low p-5">
          <div className="text-[0.7812rem] text-muted-foreground">Devices</div>
          <div className="mt-1.5 font-mono text-[1.625rem] font-medium text-foreground tabular-nums leading-none">
            {ent.unlimitedDevices
              ? usedDevices.toLocaleString()
              : `${usedDevices.toLocaleString()} / ${Number(maxDevices).toLocaleString()}`}
          </div>
          {ent.unlimitedDevices ? (
            <div className="mt-3 text-[0.75rem] text-muted-foreground">Unlimited on {ent.label}</div>
          ) : (
            <div className="mt-3 h-2 w-full bg-surface-high overflow-hidden rounded-full">
              <div
                className={`h-full rounded-full transition-transform duration-200 ease-m3 motion-reduce:transition-none origin-left ${atDeviceLimit ? 'bg-destructive' : 'bg-primary'}`}
                style={{ transform: `scaleX(${Math.min(1, usedDevices / Math.max(1, maxDevices))})` }}
              />
            </div>
          )}
          {atDeviceLimit && (
            <div className="mt-2 text-[0.75rem] text-destructive">Limit reached. Upgrade or revoke a device.</div>
          )}
        </div>
        <div className="rounded-card border border-border/70 bg-surface-low p-5">
          <div className="flex items-center justify-between gap-2">
            <div className="text-[0.7812rem] text-muted-foreground">Active memory files</div>
            {!ent.cloudSync && <Badge variant="default">Local-only</Badge>}
          </div>
          <div className="mt-1.5 font-mono text-[1.625rem] font-medium text-foreground tabular-nums leading-none">
            {ent.unlimitedMemories
              ? usedBundles.toLocaleString()
              : `${usedBundles.toLocaleString()} / ${Number(maxBundles).toLocaleString()}`}
          </div>
          {ent.unlimitedMemories ? (
            <div className="mt-3 text-[0.75rem] text-muted-foreground">
              Unlimited with E2EE sync on {ent.label}
            </div>
          ) : (
            <>
              <div className="mt-3 h-2 w-full bg-surface-high overflow-hidden rounded-full">
                <div
                  className={`h-full rounded-full transition-transform duration-200 ease-m3 motion-reduce:transition-none origin-left ${
                    atMemoryLimit ? 'bg-destructive' : nearMemoryLimit ? 'bg-warn' : 'bg-primary'
                  }`}
                  style={{ transform: `scaleX(${Math.min(1, usedBundles / Math.max(1, maxBundles))})` }}
                />
              </div>
              <div
                className={`mt-2 text-[0.75rem] ${
                  atMemoryLimit ? 'text-destructive' : nearMemoryLimit ? 'text-warn' : 'text-muted-foreground'
                }`}
              >
                {atMemoryLimit
                  ? 'Starter limit reached. Upgrade to Pro for unlimited memories & E2EE sync.'
                  : nearMemoryLimit
                    ? `Approaching ${maxBundles}-file Starter cap. Upgrade to Pro anytime.`
                    : `Local-only on Starter. Upgrade to Pro for E2EE sync & unlimited notes.`}
              </div>
            </>
          )}
        </div>
      </div>

      {/* Plans */}
      <section className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <h2 className="text-[1.125rem] font-medium tracking-[-0.02em] text-foreground">Plans</h2>
          <Tabs value={interval} onValueChange={setInterval}>
            <TabsList variant="pill">
              <TabsTrigger value="monthly" variant="pill">Monthly</TabsTrigger>
              <TabsTrigger value="yearly" variant="pill">
                <span>Yearly</span>
                <span className={interval === 'yearly' ? 'ml-1 rounded-full bg-primary px-2 py-0.5 text-[0.6875rem] font-medium text-primary-foreground' : 'ml-1 rounded-full bg-primary-container px-2 py-0.5 text-[0.6875rem] font-medium text-on-primary-container'}>Save up to 20%</span>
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
                  className={`flex flex-col p-6 rounded-card transition-[transform,border-color,background-color] duration-200 ease-m3 hover:-translate-y-0.5 motion-reduce:transition-none motion-reduce:transform-none ${
                    p.popular || isCurrent
                      ? 'bg-primary-container/35 border border-primary/35 hover:border-primary/55'
                      : 'bg-surface-low border border-border/70 hover:bg-surface/60 hover:border-primary/40'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-[1.125rem] font-medium tracking-[-0.02em] text-foreground">{p.name}</h3>
                    {isCurrent ? (
                      <Badge variant="accent">Current</Badge>
                    ) : p.popular ? (
                      <Badge variant="default">Popular</Badge>
                    ) : null}
                  </div>
                  <p className="mt-1.5 min-h-[20px] text-[0.8125rem] text-muted-foreground">{p.tagline}</p>

                  <div className="mt-5 flex items-baseline gap-1.5">
                    <span className="font-mono text-[2.125rem] font-medium text-foreground tabular-nums leading-none">
                      ${price}
                    </span>
                    <span className="text-[0.8125rem] text-muted-foreground">{priceUnit(p, interval)}</span>
                  </div>

                  <ul className="mt-6 space-y-2.5 flex-1">
                    {p.highlights.map((h) => (
                      <li key={h} className="flex items-start gap-2 text-[0.8125rem] text-muted-foreground">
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
      <div className="rounded-inner border border-border/70 bg-surface-low px-5 py-3.5 flex flex-wrap items-center justify-between gap-2 text-[0.8125rem] text-muted-foreground">
        <span>
          All prices in USD · Billed via <strong className="text-foreground font-medium">Polar.sh</strong> (Merchant of Record) ·{' '}
          <strong className="text-foreground font-medium">{LEGAL.refundWindowDays}-day money-back guarantee</strong> on first-time paid
          plans · Cancel anytime via the billing portal or{' '}
          <a href={`mailto:${LEGAL.billingEmail}`} className="font-medium text-primary underline underline-offset-2 hover:opacity-80">
            {LEGAL.billingEmail}
          </a>
          .
        </span>
        <a
          href="/refund"
          onClick={(e) => onNavigate?.('refund', e)}
          className="text-[0.7812rem] font-medium text-primary underline underline-offset-2 hover:opacity-80"
        >
          Refund Policy
        </a>
      </div>

      {requests.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-[1rem] font-medium tracking-[-0.02em] text-foreground">
            Upgrade requests
          </h2>
          <ul className="space-y-2.5" aria-label="Upgrade requests">
            {requests.map((r) => (
              <li
                key={r.id}
                className="rounded-inner border border-border/70 bg-surface-low px-4 sm:px-5 py-3.5 flex flex-wrap items-center justify-between gap-3"
              >
                <div className="flex flex-wrap items-center gap-2.5">
                  <span className="text-[0.875rem] font-medium capitalize text-foreground">
                    {r.requestedPlan}
                  </span>
                  <span className="text-[0.8125rem] text-muted-foreground capitalize">
                    {r.interval}
                  </span>
                  <Badge variant={r.status === 'approved' ? 'accent' : 'default'} className="capitalize">
                    {r.status === 'requested' ? 'Pending' : r.status}
                  </Badge>
                </div>
                <span
                  className="font-mono text-[0.75rem] text-muted-foreground whitespace-nowrap tabular-nums"
                  title={fullTimestamp(r.createdAt)}
                >
                  {timeAgo(r.createdAt)}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </WorkspacePage>
  );
}
