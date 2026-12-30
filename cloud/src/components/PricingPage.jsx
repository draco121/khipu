import React, { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowRight, Check, Send } from 'lucide-react';
import { Button } from './ui/Button.jsx';
import { Field, Input, Select, Textarea } from './ui/Input.jsx';
import { Tabs, TabsList, TabsTrigger } from './ui/Tabs.jsx';
import { Badge } from './ui/Badge.jsx';
import { ShaderBanner } from './shaders/ShaderBanner.jsx';
import { PLANS, priceUnit } from '../lib/plans.js';
import { friendlyError } from '../lib/errors.js';
import { trackEvent } from '../lib/analytics.js';
import { LEGAL } from '../lib/legal.js';
import { M3_EASE } from '../lib/motion.js';
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from './ui/Accordion.jsx';

const PRICING_FAQ = [
  {
    q: 'Can I use Vigill free without a card?',
    a: 'Yes. Starter requires a free Vigill account during vigill setup (no credit card), runs locally on 1 device, and includes up to 100 active memory files. Session snippets Vigill records automatically don’t count. Reading, searching, and editing existing notes stay unlocked forever.',
  },
  {
    q: 'How does yearly billing work?',
    a: 'Yearly plans save up to 20% compared to monthly billing and renew annually through Polar.sh with automatic VAT/GST invoices.',
  },
  {
    q: 'Can I cancel or get a refund?',
    a: `Yes. Cancel anytime via Billing → Manage subscription or by emailing ${LEGAL.billingEmail}. First-time Pro and Plus plans include a ${LEGAL.refundWindowDays}-day money-back guarantee, and local memory always stays accessible.`,
  },
  {
    q: 'Which models power Managed Cloud Dreaming?',
    a: 'Both Pro and Plus get full access to every open-weight Cloudflare Workers AI model — Llama 3.3 70B Fast, Gemma 4 26B, GPT-OSS 120B, Qwen 2.5 Coder 32B, GLM-4.7 Flash, Llama 4 Scout 17B, and GPT-OSS 20B — with zero model lock-in.',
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

  React.useEffect(() => {
    trackEvent('pricing_viewed', { interval });
  }, []);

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
        setSubmitError(friendlyError(payload, 'Could not send inquiry. Check your details.'));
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
    <div className="bg-background text-foreground">
      <ShaderBanner shaderId="dot-matrix">
        <div className="space-y-6">
          <div className="max-w-[38.75rem]">
            <h1 className="text-[clamp(2.35rem,4.4vw,3.5rem)] font-medium leading-[1.06] tracking-[-0.03em] text-foreground">
              Simple, predictable pricing.
            </h1>
            <p className="mt-3 text-[1.0312rem] text-foreground/85 leading-relaxed">
              Start free locally on one device (up to 100 active memory files). Upgrade to Pro for
              unlimited memories, post-quantum E2EE sync across devices, and managed cloud
              consolidation.
            </p>
            <p className="mt-2.5 text-[0.8125rem] text-foreground/78">
              All prices in USD · {LEGAL.refundWindowDays}-day money-back guarantee ·{' '}
              <a
                href="/refund"
                onClick={(e) => onNavigate?.('refund', e)}
                className="text-primary font-medium underline underline-offset-2 hover:opacity-80"
              >
                Refund Policy
              </a>
            </p>
          </div>

          <Tabs value={interval} onValueChange={setInterval}>
            <TabsList variant="pill">
              <TabsTrigger value="monthly" variant="pill">
                Monthly
              </TabsTrigger>
              <TabsTrigger value="yearly" variant="pill">
                <span>Yearly</span>
                <span className={interval === 'yearly' ? 'ml-1 rounded-full bg-primary px-2 py-0.5 text-[0.6875rem] font-medium text-primary-foreground' : 'ml-1 rounded-full bg-primary-container px-2 py-0.5 text-[0.6875rem] font-medium text-on-primary-container'}>Save up to 20%</span>
              </TabsTrigger>
            </TabsList>
          </Tabs>
        </div>
      </ShaderBanner>

      <div className="mx-auto max-w-[72.5rem] px-5 sm:px-8 pb-20 space-y-16">
      <section
        className="grid grid-cols-1 md:grid-cols-3 gap-6"
        aria-label="Subscription plans"
      >
        {PLANS.map((plan) => {
          const price = interval === 'yearly' ? plan.yearlyUsd : plan.monthlyUsd;
          return (
            <div
              key={plan.id}
              className={`flex flex-col p-6 sm:p-7 rounded-card transition-[transform,border-color,background-color] duration-[250ms] ease-m3 motion-reduce:transition-none motion-reduce:transform-none hover:-translate-y-1 ${
                plan.popular
                  ? 'bg-primary-container/35 border border-primary/40 hover:bg-primary-container/45 hover:border-primary/60'
                  : 'bg-surface-low border border-border/70 hover:bg-surface/60 hover:border-primary/40'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-[1.25rem] font-medium text-foreground">{plan.name}</h2>
                {plan.popular && <Badge variant="accent">Popular</Badge>}
              </div>
              <p className="mt-2 text-[0.875rem] text-muted-foreground">{plan.tagline}</p>

              <div className="mt-6 flex items-baseline gap-2 overflow-hidden">
                <AnimatePresence mode="wait" initial={false}>
                  <motion.span
                    key={`${plan.id}-${interval}`}
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -10 }}
                    transition={{ duration: 0.18, ease: M3_EASE }}
                    className="inline-block font-mono text-[2.5rem] font-medium tracking-tight text-foreground tabular-nums leading-none"
                  >
                    ${price}
                  </motion.span>
                </AnimatePresence>
                <span className="text-[0.8125rem] text-muted-foreground">{priceUnit(plan, interval)}</span>
              </div>

              <ul className="mt-7 space-y-3 flex-1">
                {plan.highlights.map((feat) => (
                  <li key={feat} className="flex items-start gap-2.5 text-[0.875rem] text-foreground">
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
              <p className="mt-2.5 text-center text-[0.75rem] text-muted-foreground">
                {plan.monthlyUsd === 0
                  ? 'Free account required · No credit card'
                  : `${LEGAL.refundWindowDays}-day money-back guarantee`}
              </p>
            </div>
          );
        })}
      </section>

      <section className="space-y-4" aria-label="Plan comparison">
        <h2 className="text-[1.5rem] font-medium tracking-[-0.025em] text-foreground">
          Compare plans
        </h2>
        <div className="overflow-x-auto rounded-card border border-border/70 bg-surface-low">
          <table className="w-full min-w-[37.5rem] text-left border-collapse text-[0.875rem]">
            <thead>
              <tr className="border-b border-border bg-surface/60 text-[0.75rem] font-medium text-muted-foreground">
                <th className="py-3 px-5 font-medium">Capability</th>
                <th className="py-3 px-5 font-medium">Starter</th>
                <th className="py-3 px-5 font-medium text-primary">Pro</th>
                <th className="py-3 px-5 font-medium">Plus</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/70 text-foreground tabular-nums">
              {[
                ['Vigill account', 'Required (free)', 'Required', 'Required'],
                ['Active memory files', '100 active', 'Unlimited', 'Unlimited'],
                ['Cross-device E2EE sync', 'Local-only (1 device)', 'Up to 25 devices', 'Unlimited'],
                ['AI fees when saving memories', '$0', '$0', '$0'],
                ['Supported AI coding tools', 'All 6 tools', 'All 6 tools', 'All 6 tools'],
                ['Post-quantum ready encryption', '—', 'Included', 'Included'],
                ['Always-on JIT hygiene & Hot Hint Index', 'Included', 'Included', 'Included'],
                ['Background Dreaming (LLM)', 'ACP / BYOK', '+ Managed (400/mo)', '+ Managed (2,000/mo)'],
                ['Cloudflare Workers AI model catalog', '—', 'All models included', 'All models included'],
              ].map(([label, starter, pro, plus]) => (
                <tr key={label}>
                  <td className="py-3 px-5 font-medium text-foreground">{label}</td>
                  <td className="py-3 px-5 text-muted-foreground">{starter}</td>
                  <td className="py-3 px-5 font-medium text-foreground">{pro}</td>
                  <td className="py-3 px-5 text-muted-foreground">{plus}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Enterprise section */}
      <section
        className="grid grid-cols-1 lg:grid-cols-[0.8fr_1.2fr] gap-12 pt-10 border-t border-border"
        aria-label="Enterprise inquiries"
      >
        <div>
          <h2 className="text-[1.625rem] font-medium tracking-[-0.025em] text-foreground">
            Questions or custom needs?
          </h2>
          <p className="mt-3 text-[0.9375rem] text-muted-foreground leading-relaxed max-w-[38ch]">
            Reach out for security reviews, dedicated deployments, or billing questions.
          </p>
        </div>

        <form onSubmit={handleEnterpriseSubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Field label="Name">
              <Input
                type="text"
                required
                maxLength={100}
                placeholder="Your name"
                value={contactName}
                onChange={(e) => setContactName(e.target.value)}
              />
            </Field>
            <Field label="Work email">
              <Input
                type="email"
                required
                maxLength={254}
                placeholder="you@company.com"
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
            <div className="text-[0.8125rem] text-destructive" role="alert">
              {submitError}
            </div>
          )}
          {submitResult && (
            <div className="text-[0.8125rem] text-ok" role="status">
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
      <section className="border-t border-border/60 pt-14" aria-label="Pricing questions">
        <h2 className="text-[1.75rem] font-medium tracking-[-0.025em] text-foreground mb-5">Questions</h2>
        <Accordion type="single" collapsible defaultValue="q-0">
          {PRICING_FAQ.map((item, idx) => (
            <AccordionItem key={item.q} value={`q-${idx}`}>
              <AccordionTrigger>{item.q}</AccordionTrigger>
              <AccordionContent>{item.a}</AccordionContent>
            </AccordionItem>
          ))}
        </Accordion>
      </section>
      </div>
    </div>
  );
}
