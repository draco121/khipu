import React, { useState } from 'react';
import { ArrowRight, Check, Send } from 'lucide-react';
import { Button } from './ui/Button.jsx';
import { Field, Input, Select, Textarea } from './ui/Input.jsx';
import { Tabs, TabsList, TabsTrigger } from './ui/Tabs.jsx';
import { Badge } from './ui/Badge.jsx';
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from './ui/Accordion.jsx';

const PLANS = [
  {
    id: 'free',
    name: 'Free',
    tagline: 'For solo developers on two laptops.',
    monthlyUsd: 0,
    yearlyUsd: 0,
    cta: 'Start free',
    highlights: [
      'Unlimited local memory',
      'All 6 AI coding tools',
      'Sync across 2 devices',
      'Automatic secret hiding',
    ],
  },
  {
    id: 'pro',
    name: 'Pro',
    popular: true,
    tagline: 'For daily work across laptops and desktops.',
    monthlyUsd: 12,
    yearlyUsd: 10,
    cta: 'Choose Pro',
    highlights: [
      'Everything in Free',
      'Sync across 10 devices',
      '5,000 encrypted backups',
      'Priority email support',
    ],
  },
  {
    id: 'team',
    name: 'Team',
    perSeat: true,
    tagline: 'For teams sharing verified project decisions.',
    monthlyUsd: 25,
    yearlyUsd: 20,
    cta: 'Choose Team',
    highlights: [
      'Everything in Pro, per seat',
      'Shared repository vaults',
      'Private drafts stay local',
      'GitHub PR and CI updates',
    ],
  },
];

const PRICING_FAQ = [
  {
    q: 'Can I use Khipu free without a card?',
    a: 'Yes. Local memory is free forever. The Free cloud plan syncs up to 2 devices with no credit card required.',
  },
  {
    q: 'Does each AI tool cost extra?',
    a: 'No. Every plan includes Claude Code, Cursor, Antigravity, Codex, Windsurf, and OpenCode.',
  },
  {
    q: 'Can I cancel or downgrade anytime?',
    a: 'Yes. Your memory lives on your computer first, so you never lose access to local history.',
  },
  {
    q: 'Do teammates see my unfinished work?',
    a: 'No. Only verified shared decisions enter team vaults. Your active drafts stay private on your device.',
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
        setSubmitError(payload.message || 'Could not send inquiry. Check your details.');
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
    <div className="mx-auto max-w-[1080px] px-5 sm:px-8 py-16 sm:py-20 space-y-20">
      <section className="space-y-6">
        <div className="max-w-[600px]">
          <h1 className="font-display text-[36px] sm:text-[46px] font-semibold leading-[1.08] text-ink">
            Simple pricing.
          </h1>
          <p className="mt-3 text-[16px] text-ink-2 leading-relaxed">
            Start free on two laptops. Upgrade only when you need more devices or team vaults.
          </p>
        </div>

        <Tabs value={interval} onValueChange={setInterval}>
          <TabsList variant="pill">
            <TabsTrigger value="monthly" variant="pill">
              Monthly
            </TabsTrigger>
            <TabsTrigger value="yearly" variant="pill">
              <span>Yearly</span>
              <Badge variant="ok" className="ml-1">Save 17%</Badge>
            </TabsTrigger>
          </TabsList>
        </Tabs>
      </section>

      {/* Hairline-divided 3-column pricing table (no card grids or nested borders) */}
      <section
        className="grid grid-cols-1 md:grid-cols-3 border-y border-rule divide-y md:divide-y-0 md:divide-x divide-rule"
        aria-label="Subscription plans"
      >
        {PLANS.map((plan) => {
          const price = interval === 'yearly' ? plan.yearlyUsd : plan.monthlyUsd;
          return (
            <div
              key={plan.id}
              className={`flex flex-col py-8 md:px-7 first:md:pl-0 last:md:pr-0 ${
                plan.popular ? 'border-t-2 border-t-accent md:-mt-px' : ''
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-display text-[20px] font-semibold text-ink">{plan.name}</h2>
                {plan.popular && <Badge variant="accent">Popular</Badge>}
              </div>
              <p className="mt-2 text-[14px] text-muted">{plan.tagline}</p>

              <div className="mt-6 flex items-baseline gap-2">
                <span className="font-mono text-[40px] font-medium tracking-tight text-ink tabular-nums leading-none">
                  ${price}
                </span>
                <span className="text-[13px] text-muted">
                  {price === 0
                    ? 'forever'
                    : plan.perSeat
                      ? '/ seat / mo'
                      : '/ mo'}
                </span>
              </div>

              <ul className="mt-7 space-y-3 flex-1">
                {plan.highlights.map((feat) => (
                  <li key={feat} className="flex items-start gap-2.5 text-[14px] text-ink-2">
                    <Check size={15} strokeWidth={2.2} className="mt-0.5 text-ok shrink-0" aria-hidden="true" />
                    <span>{feat}</span>
                  </li>
                ))}
              </ul>

              <Button
                variant={plan.popular ? 'primary' : 'secondary'}
                size="md"
                onClick={() => handleSelectPlan(plan.id)}
                className="mt-8 w-full"
              >
                <span>{plan.cta}</span>
                <ArrowRight size={15} strokeWidth={1.8} aria-hidden="true" />
              </Button>
            </div>
          );
        })}
      </section>

      {/* Hairline-divided Enterprise section */}
      <section
        className="grid grid-cols-1 lg:grid-cols-[0.8fr_1.2fr] gap-12 pt-4"
        aria-label="Enterprise inquiries"
      >
        <div>
          <h2 className="font-display text-[26px] font-semibold text-ink">
            Need custom limits?
          </h2>
          <p className="mt-3 text-[15px] text-ink-2 leading-relaxed max-w-[38ch]">
            Ask about volume seats, security review, or dedicated private sync for larger teams.
          </p>
        </div>

        <form onSubmit={handleEnterpriseSubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Field label="Name">
              <Input
                type="text"
                required
                maxLength={100}
                placeholder="Alex Rivera"
                value={contactName}
                onChange={(e) => setContactName(e.target.value)}
              />
            </Field>
            <Field label="Work email">
              <Input
                type="email"
                required
                maxLength={254}
                placeholder="alex@company.com"
                value={contactEmail}
                onChange={(e) => setContactEmail(e.target.value)}
              />
            </Field>
            <Field label="Team size">
              <Select value={teamSize} onChange={(e) => setTeamSize(e.target.value)}>
                <option value="1-5">1 to 5</option>
                <option value="6-20">6 to 20</option>
                <option value="21-100">21 to 100</option>
                <option value="100+">100+</option>
              </Select>
            </Field>
          </div>

          <Field label="Message">
            <Textarea
              rows={3}
              required
              minLength={10}
              maxLength={2000}
              placeholder="Tell us about your team and tools."
              value={message}
              onChange={(e) => setMessage(e.target.value)}
            />
          </Field>

          {submitError && (
            <div className="text-[13px] text-bad" role="alert">
              {submitError}
            </div>
          )}
          {submitResult && (
            <div className="text-[13px] text-ok" role="status">
              {submitResult}
            </div>
          )}

          <Button type="submit" variant="primary" disabled={submitting}>
            <Send size={14} strokeWidth={1.8} aria-hidden="true" />
            <span>{submitting ? 'Sending...' : 'Contact sales'}</span>
          </Button>
        </form>
      </section>

      {/* Clean Radix Accordion FAQ */}
      <section className="border-t border-rule pt-14" aria-label="Pricing questions">
        <h2 className="font-display text-[24px] font-semibold text-ink mb-4">Questions</h2>
        <Accordion type="single" collapsible defaultValue="q-0" className="border-t border-rule">
          {PRICING_FAQ.map((item, idx) => (
            <AccordionItem key={item.q} value={`q-${idx}`}>
              <AccordionTrigger>{item.q}</AccordionTrigger>
              <AccordionContent>{item.a}</AccordionContent>
            </AccordionItem>
          ))}
        </Accordion>
      </section>
    </div>
  );
}
