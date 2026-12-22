import React, { useState } from 'react';
import {
  ArrowRight,
  Building2,
  Check,
  CheckCircle2,
  Send,
  ShieldCheck,
} from 'lucide-react';

const PLANS = [
  {
    id: 'free',
    name: 'Free',
    tagline: 'Free forever on your computer, plus private sync across two laptops.',
    monthlyUsd: 0,
    yearlyUsd: 0,
    cta: 'Start free',
    highlights: [
      'Unlimited local memory on your computer',
      'Works with Claude, Cursor, Antigravity, Codex & Windsurf',
      'Private cloud sync across up to 2 devices',
      'Automatic password and API key hiding',
      'Full offline mode with automatic catch-up',
    ],
  },
  {
    id: 'pro',
    name: 'Pro',
    popular: true,
    tagline: 'For builders working across laptops, cloud desktops, and large projects.',
    monthlyUsd: 12,
    yearlyUsd: 10,
    cta: 'Choose Pro',
    highlights: [
      'Everything in Free',
      'Sync across up to 10 computers & cloud workspaces',
      '5,000 encrypted sync history checkpoints',
      'One-click backup compaction & history audit',
      'Priority support directly from engineers',
    ],
  },
  {
    id: 'team',
    name: 'Team',
    perSeat: true,
    tagline: 'Shared encrypted memory vaults so your whole team never repeats a mistake.',
    monthlyUsd: 25,
    yearlyUsd: 20,
    cta: 'Choose Team',
    highlights: [
      'Everything in Pro, per team member',
      'Shared repository vaults (personal drafts stay private)',
      'Automatic GitHub PR & CI failure memory capture',
      'Role-based access control & instant offboarding revoke',
      'Custom secret scanning rules & compliance audit log',
    ],
  },
];

const PRICING_FAQ = [
  {
    q: 'Can I use Khipu completely free without a credit card?',
    a: 'Yes. Local memory on your own computer is free forever, and the Free cloud plan includes private sync across 2 devices with zero credit card required.',
  },
  {
    q: 'Do you charge extra for each AI coding tool I connect?',
    a: 'No. Every plan works across all supported AI tools including Claude Code, Cursor, Antigravity, Codex, Windsurf, and OpenCode at no extra cost.',
  },
  {
    q: 'What happens to my notes if I ever downgrade or cancel?',
    a: 'Your memory always lives locally on your own computer first. You keep 100% of your local memory and never lose access to your project history.',
  },
  {
    q: 'Can our security team self-host or review Khipu for enterprise use?',
    a: 'Yes. Use the form below to request a security packet, custom seat pricing, or dedicated deployment options for larger teams.',
  },
];

export default function PricingPage({ user, onNavigate, ensureSignedIn }) {
  const [interval, setInterval] = useState('yearly');
  const [contactName, setContactName] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [teamSize, setTeamSize] = useState('21-100');
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitResult, setSubmitResult] = useState(null);
  const [submitError, setSubmitError] = useState(null);

  async function handleSelectPlan(planId) {
    if (user) {
      onNavigate(planId === 'free' ? 'app-home' : 'app-billing');
      return;
    }
    const signedIn = await ensureSignedIn();
    if (signedIn) {
      onNavigate(planId === 'free' ? 'app-home' : 'app-billing');
    }
  }

  async function handleEnterpriseSubmit(e) {
    e.preventDefault();
    setSubmitError(null);
    setSubmitResult(null);
    setSubmitting(true);
    try {
      const res = await fetch('/api/v1/contact', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: contactName,
          email: contactEmail,
          teamSize,
          topic: 'enterprise',
          message,
        }),
      });
      const payload = await res.json();
      if (!res.ok) {
        setSubmitError(payload.message || 'Could not send inquiry. Please check your details.');
        return;
      }
      setSubmitResult(payload.message || 'Inquiry received.');
      setContactName('');
      setContactEmail('');
      setMessage('');
    } catch {
      setSubmitError('Network error while sending inquiry. Please try again.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="sales-page">
      <section className="page-intro">
        <h1>Simple pricing that grows with you.</h1>
        <p className="sales-lead">
          Start free on your computer forever. Upgrade only when you want more synced laptops or
          shared memory across your engineering team.
        </p>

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
            <span>Yearly</span>
            <span className="chip chip--ok">Save 17%</span>
          </button>
        </div>
      </section>

      <section className="panels panels--three" aria-label="Subscription plans">
        {PLANS.map((plan) => {
          const price = interval === 'yearly' ? plan.yearlyUsd : plan.monthlyUsd;
          return (
            <div
              key={plan.id}
              className={`panel-cell pricing-card ${plan.popular ? 'pricing-card--popular' : ''}`}
            >
              <div className="pricing-card-head">
                <div className="pricing-title-row">
                  <h2>{plan.name}</h2>
                  {plan.popular && <span className="chip chip--amber">Most popular</span>}
                </div>
                <p className="muted">{plan.tagline}</p>
              </div>

              <div className="pricing-price-block">
                <span className="pricing-amount">
                  ${price}
                </span>
                <span className="muted pricing-unit">
                  {price === 0
                    ? 'forever'
                    : plan.perSeat
                      ? `/ seat / mo${interval === 'yearly' ? ', billed yearly' : ''}`
                      : `/ mo${interval === 'yearly' ? ', billed yearly' : ''}`}
                </span>
              </div>

              <ul className="pricing-features">
                {plan.highlights.map((feat) => (
                  <li key={feat}>
                    <Check size={15} strokeWidth={2} className="compare-icon-ok" aria-hidden="true" />
                    <span>{feat}</span>
                  </li>
                ))}
              </ul>

              <div className="pricing-card-foot">
                <button
                  type="button"
                  className={`btn ${plan.popular ? 'btn--primary' : ''} btn--full`}
                  onClick={() => handleSelectPlan(plan.id)}
                >
                  <span>{plan.cta}</span>
                  <ArrowRight size={15} strokeWidth={1.8} aria-hidden="true" />
                </button>
              </div>
            </div>
          );
        })}
      </section>

      <section className="surface enterprise-inquiry" aria-label="Enterprise inquiries">
        <div className="enterprise-inquiry-copy">
          <div className="cell-inline">
            <Building2 size={18} strokeWidth={1.7} className="amber" aria-hidden="true" />
            <h2>Need Khipu for a larger organization?</h2>
          </div>
          <p className="muted">
            Get volume team pricing, custom compliance policies, dedicated private relay options,
            and direct onboarding help for your engineering org.
          </p>
          <div className="enterprise-perks">
            <span className="cell-inline muted">
              <ShieldCheck size={15} strokeWidth={1.7} className="cool" aria-hidden="true" />
              <span>Private keys stay on employee machines</span>
            </span>
            <span className="cell-inline muted">
              <CheckCircle2 size={15} strokeWidth={1.7} className="compare-icon-ok" aria-hidden="true" />
              <span>Dedicated onboarding &amp; security review</span>
            </span>
          </div>
        </div>

        <form className="inquiry-form" onSubmit={handleEnterpriseSubmit}>
          <div className="inquiry-grid">
            <label className="field-label">
              <span>Your name</span>
              <input
                type="text"
                required
                maxLength={100}
                placeholder="Alex Rivera"
                value={contactName}
                onChange={(e) => setContactName(e.target.value)}
              />
            </label>
            <label className="field-label">
              <span>Work email</span>
              <input
                type="email"
                required
                maxLength={254}
                placeholder="alex@company.com"
                value={contactEmail}
                onChange={(e) => setContactEmail(e.target.value)}
              />
            </label>
            <label className="field-label">
              <span>Team size</span>
              <select value={teamSize} onChange={(e) => setTeamSize(e.target.value)}>
                <option value="1-5">1 to 5 developers</option>
                <option value="6-20">6 to 20 developers</option>
                <option value="21-100">21 to 100 developers</option>
                <option value="100+">100+ developers</option>
              </select>
            </label>
          </div>

          <label className="field-label">
            <span>How can we help?</span>
            <textarea
              rows={3}
              required
              minLength={10}
              maxLength={2000}
              placeholder="Tell us about your team's AI coding tools or security requirements..."
              value={message}
              onChange={(e) => setMessage(e.target.value)}
            />
          </label>

          {submitError && (
            <div className="banner banner--bad" role="alert">
              <span>{submitError}</span>
            </div>
          )}

          {submitResult && (
            <div className="banner banner--ok" role="status">
              <span className="banner-copy">
                <CheckCircle2 size={15} strokeWidth={1.8} aria-hidden="true" />
                <span>{submitResult}</span>
              </span>
            </div>
          )}

          <div className="row-actions">
            <button type="submit" className="btn btn--primary" disabled={submitting}>
              <Send size={14} strokeWidth={1.8} aria-hidden="true" />
              <span>{submitting ? 'Sending...' : 'Contact sales'}</span>
            </button>
          </div>
        </form>
      </section>

      <section className="sales-section" aria-label="Pricing questions">
        <div className="sales-section-head">
          <h2>Pricing questions</h2>
        </div>
        <div className="panels panels--two">
          {PRICING_FAQ.map((item) => (
            <div className="panel-cell enterprise-cell" key={item.q}>
              <h3>{item.q}</h3>
              <p className="muted">{item.a}</p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
