import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  Check,
  CreditCard,
  ExternalLink,
  HardDrive,
  Laptop,
  Minimize2,
  ShieldCheck,
} from 'lucide-react';

export default function BillingView({
  user,
  account,
  activeDeviceCount,
  deltaCount,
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
      if (res.ok) {
        setStatusData(payload);
      }
    } catch {
      // Keep fallback state from workspace snapshot
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    refreshStatus();
    const params = new URLSearchParams(window.location.search);
    if (params.get('checkout') === 'success') {
      onNotice('Subscription activated. Your upgraded limits are now live.', 'ok');
    } else if (params.get('checkout') === 'cancelled') {
      onNotice('Checkout was cancelled. Your current plan was not changed.', 'warn');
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
      onError(err instanceof Error ? err.message : 'Upgrade request failed.');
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
        onError(payload.message || 'Billing portal is not yet available.');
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
        onError(payload.message || 'Could not compact encrypted backups.');
        return;
      }
      onNotice(
        payload.deleted > 0
          ? `Compacted ${payload.deleted} older checkpoints. ${payload.remaining} recent bundles kept.`
          : 'Your backup history is already compact (25 or fewer checkpoints).',
        'ok'
      );
      await refreshStatus();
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
    <>
      <div className="page-head">
        <div>
          <h1>Plan &amp; billing</h1>
          <p>
            Track your synced device and backup quotas, compact older checkpoints, or upgrade your
            workspace plan.
          </p>
        </div>
        <div className="row-actions">
          <button
            type="button"
            className="btn"
            disabled={compacting || usedBundles === 0}
            onClick={handleCompact}
          >
            <Minimize2 size={14} strokeWidth={1.7} aria-hidden="true" />
            <span>{compacting ? 'Compacting...' : 'Compact old backups'}</span>
          </button>
          {statusData?.hasStripeCustomer && (
            <button
              type="button"
              className="btn btn--primary"
              disabled={busyPlan === 'portal'}
              onClick={handleOpenPortal}
            >
              <CreditCard size={14} strokeWidth={1.7} aria-hidden="true" />
              <span>Manage subscription</span>
              <ExternalLink size={13} strokeWidth={1.7} aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      <section className="panels panels--three" aria-label="Current subscription usage">
        <div className="panel-cell">
          <div className="metric-head">
            <span className="metric-label">Current tier</span>
            <ShieldCheck size={15} strokeWidth={1.6} aria-hidden="true" />
          </div>
          <div className="metric-value amber">
            {currentPlan.charAt(0).toUpperCase() + currentPlan.slice(1)}
          </div>
          <div className="metric-unit">
            {statusData?.subscriptionStatus === 'active'
              ? 'Active subscription'
              : 'Local memory is always free'}
          </div>
        </div>

        <div className="panel-cell">
          <div className="metric-head">
            <span className="metric-label">Synced devices</span>
            <Laptop size={15} strokeWidth={1.6} aria-hidden="true" />
          </div>
          <div className="metric-value">
            {usedDevices} / {maxDevices}
          </div>
          <div className="meter" aria-hidden="true">
            <div
              className="meter-fill meter-fill--amber"
              style={{ transform: `scaleX(${Math.min(1, usedDevices / Math.max(1, maxDevices))})` }}
            />
          </div>
        </div>

        <div className="panel-cell">
          <div className="metric-head">
            <span className="metric-label">Encrypted checkpoints</span>
            <HardDrive size={15} strokeWidth={1.6} aria-hidden="true" />
          </div>
          <div className="metric-value">
            {usedBundles} / {maxBundles}
          </div>
          <div className="meter" aria-hidden="true">
            <div
              className="meter-fill"
              style={{ transform: `scaleX(${Math.min(1, usedBundles / Math.max(1, maxBundles))})` }}
            />
          </div>
        </div>
      </section>

      <section className="sales-section" style={{ marginTop: '24px' }} aria-label="Available plans">
        <div className="toolbar surface" style={{ borderRadius: 'var(--radius-card)' }}>
          <span className="cell-inline">
            <CreditCard size={15} strokeWidth={1.7} className="amber" aria-hidden="true" />
            <strong>Upgrade workspace</strong>
          </span>
          <div className="billing-toggle" role="group" aria-label="Billing interval">
            <button
              type="button"
              className={`billing-toggle-btn ${interval === 'monthly' ? 'is-active' : ''}`}
              aria-pressed={interval === 'monthly'}
              onClick={() => setInterval('monthly')}
            >
              Monthly
            </button>
            <button
              type="button"
              className={`billing-toggle-btn ${interval === 'yearly' ? 'is-active' : ''}`}
              aria-pressed={interval === 'yearly'}
              onClick={() => setInterval('yearly')}
            >
              Yearly (Save 17%)
            </button>
          </div>
        </div>

        {loading && plans.length === 0 ? (
          <div className="surface" aria-busy="true">
            <div className="skeleton-row">
              <div className="skeleton-bar" />
              <div className="skeleton-bar" />
              <div className="skeleton-bar" />
              <div className="skeleton-bar" />
              <div className="skeleton-bar" />
            </div>
          </div>
        ) : (
          <div className="panels panels--three">
            {plans.map((p) => {
              const isCurrent = p.id === currentPlan;
              const price = interval === 'yearly' ? p.yearlyUsd : p.monthlyUsd;
              return (
                <div
                  key={p.id}
                  className={`panel-cell pricing-card ${p.popular ? 'pricing-card--popular' : ''}`}
                >
                  <div className="pricing-card-head">
                    <div className="pricing-title-row">
                      <h2>{p.name}</h2>
                      {isCurrent ? (
                        <span className="chip chip--ok">Current plan</span>
                      ) : p.popular ? (
                        <span className="chip chip--amber">Popular</span>
                      ) : null}
                    </div>
                    <p className="muted">{p.tagline}</p>
                  </div>

                  <div className="pricing-price-block">
                    <span className="pricing-amount">${price}</span>
                    <span className="muted pricing-unit">
                      {price === 0 ? 'forever' : p.perSeat ? '/ seat / mo' : '/ mo'}
                    </span>
                  </div>

                  <ul className="pricing-features">
                    {p.highlights.map((h) => (
                      <li key={h}>
                        <Check size={15} strokeWidth={2} className="compare-icon-ok" aria-hidden="true" />
                        <span>{h}</span>
                      </li>
                    ))}
                  </ul>

                  <div className="pricing-card-foot">
                    {isCurrent || p.id === 'free' ? (
                      <button type="button" className="btn btn--full" disabled>
                        {isCurrent ? 'Active on this workspace' : 'Included by default'}
                      </button>
                    ) : (
                      <button
                        type="button"
                        className={`btn ${p.popular ? 'btn--primary' : ''} btn--full`}
                        disabled={busyPlan === p.id}
                        onClick={() => handleCheckout(p.id)}
                      >
                        <span>
                          {busyPlan === p.id
                            ? 'Processing...'
                            : statusData?.stripeConfigured
                              ? `Upgrade to ${p.name}`
                              : `Request ${p.name} activation`}
                        </span>
                        <ArrowRight size={14} strokeWidth={1.8} aria-hidden="true" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {requests.length > 0 && (
        <section className="surface" style={{ marginTop: '24px' }} aria-label="Upgrade requests">
          <div className="toolbar">
            <strong>Recent upgrade requests</strong>
            <span className="measured-sm muted">{requests.length} recorded</span>
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Requested tier</th>
                  <th>Interval</th>
                  <th>Status</th>
                  <th>Submitted</th>
                </tr>
              </thead>
              <tbody>
                {requests.map((r) => (
                  <tr key={r.id}>
                    <td>
                      <strong>{String(r.requestedPlan || '').toUpperCase()}</strong>
                    </td>
                    <td className="muted">{r.interval}</td>
                    <td>
                      <span className="chip chip--amber">{r.status}</span>
                    </td>
                    <td className="measured-sm muted">
                      {String(r.createdAt || '').replace('T', ' ').slice(0, 19)} UTC
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </>
  );
}
