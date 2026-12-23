import React, { useState } from 'react';
import { ArrowRight, HardDrive, Repeat2, Send } from 'lucide-react';
import { Button } from './ui/Button.jsx';
import { Field, Input, Select, Textarea } from './ui/Input.jsx';
import { SUPPORTED_TOOL_IDS, ToolLogoStrip } from './ToolIcons.jsx';
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from './ui/Accordion.jsx';

import { LEGAL } from '../lib/legal.js';

const BLOG_POSTS = [
  {
    id: 'why-ai-forgets',
    date: 'December 2026',
    readTime: '3 min read',
    title: 'Why your AI coding tool keeps forgetting yesterday',
    paragraphs: [
      'Most developers now use more than one AI coding tool. You might plan in Claude Code, edit in Cursor, and test in Codex.',
      'Each tool stores its own chat history. Switching tools means repeating what already failed and what already works.',
      'Vigill keeps one small, self-cleaning memory linked to code that still exists today.',
    ],
  },
  {
    id: 'switch-mid-task',
    date: 'December 2026',
    readTime: '3 min read',
    title: 'Switch between Claude Code, Cursor, and Codex mid-task',
    paragraphs: [
      'Different models handle different jobs best. Changing tools should not wipe out your progress.',
      'Vigill tracks your current goal, verified decisions, and dead ends automatically. Every tool picks up where the last one stopped.',
    ],
  },
  {
    id: 'privacy-first',
    date: 'December 2026',
    readTime: '3 min read',
    title: 'Why even Vigill cannot read your synced notes',
    paragraphs: [
      'Passwords and API keys are hidden automatically before anything is saved.',
      'When sync is on, backups lock on your laptop before leaving your machine. Lost laptops can be revoked in one click.',
    ],
  },
];

const FAQ_ITEMS = [
  {
    q: 'Does Vigill train AI models on my code?',
    a: 'No. Local memory and E2EE sync never send readable notes to Vigill. If you opt in to Managed Cloud Dreaming (Pro/Team), secret-scrubbed candidate summaries run statelessly on Cloudflare Workers AI with zero model training and zero text retention.',
  },
  {
    q: 'Which AI coding tools work with Vigill?',
    a: (
      <div className="space-y-3">
        <p>Vigill connects automatically across all six major AI coding tools:</p>
        <ToolLogoStrip tools={SUPPORTED_TOOL_IDS} showLabels size={15} />
      </div>
    ),
  },
  {
    q: 'Do I need to write notes manually?',
    a: 'No. Vigill captures useful lessons automatically and cleans up outdated items.',
  },
  {
    q: 'Does Vigill work offline?',
    a: 'Yes. Everything works locally first and syncs once you reconnect.',
  },
  {
    q: 'What if I lose a laptop?',
    a: 'Open Devices in your dashboard and click Revoke. Sync stops right away.',
  },
];

export function AboutPage({ user, onNavigate, ensureSignedIn }) {
  return (
    <div className="mx-auto max-w-[960px] px-5 sm:px-8 py-16 sm:py-20 space-y-14">
      <section className="space-y-4">
        {/* unslop-anything-ignore heavy-weight */}
        <h1 className="font-display text-[38px] sm:text-[52px] font-black leading-[1.03] tracking-[-0.035em] text-[#0d0d0d]">
          Your project memory belongs to you.
        </h1>
        <p className="text-[17px] sm:text-[18px] font-medium text-[#242424] leading-[1.55] max-w-[58ch]">
          Named for the quiet watch kept over long-lived codebases, Vigill keeps your working
          memory sharp and verified across every AI coding tool you use.
        </p>
      </section>

      <section className="brutal-card-lg bg-white divide-y-2 divide-[#0d0d0d]">
        <div className="grid grid-cols-1 md:grid-cols-[220px_1fr] gap-4 p-7 sm:p-8">
          <h2 className="flex items-center gap-3 font-display text-[20px] font-black text-[#0d0d0d]">
            <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-[2px] border-2 border-[#0d0d0d] bg-[#ffd600]">
              <Repeat2 size={18} strokeWidth={2.3} aria-hidden="true" />
            </span>
            <span>Tool freedom</span>
          </h2>
          <p className="text-[16px] font-medium text-[#242424] leading-[1.55] max-w-[65ch]">
            Pick the best AI tool for each task without leaving months of project context behind.
          </p>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-[220px_1fr] gap-4 p-7 sm:p-8">
          <h2 className="flex items-center gap-3 font-display text-[20px] font-black text-[#0d0d0d]">
            <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-[2px] border-2 border-[#0d0d0d] bg-[#bbf7d0]">
              <HardDrive size={18} strokeWidth={2.3} aria-hidden="true" />
            </span>
            <span>Local first</span>
          </h2>
          <p className="text-[16px] font-medium text-[#242424] leading-[1.55] max-w-[65ch]">
            Your decisions stay on your laptop first. Cloud sync only moves locked backups between
            devices you approve. Operated by {LEGAL.operator} ({LEGAL.jurisdiction}).
          </p>
        </div>
      </section>

      <div className="flex flex-wrap items-center justify-between gap-4 rounded-[2px] border-2 border-[#0d0d0d] bg-[#ffd600] p-6 sm:p-8 shadow-[5px_5px_0_#0d0d0d]">
        <p className="font-display text-[20px] font-black text-[#0d0d0d]">Ready to try shared AI memory?</p>
        <Button
          variant="dark"
          size="lg"
          onClick={async () => {
            if (user) {
              onNavigate('app-home');
              return;
            }
            const u = await ensureSignedIn();
            if (u) onNavigate('app-home');
          }}
        >
          <span>{user ? 'Open dashboard' : 'Get started free'}</span>
          <ArrowRight size={16} strokeWidth={2.4} aria-hidden="true" />
        </Button>
      </div>
    </div>
  );
}

export function BlogPage() {
  return (
    <div className="mx-auto max-w-[960px] px-5 sm:px-8 py-16 sm:py-20 space-y-12">
      <section className="space-y-3">
        <h1 className="font-display text-[38px] sm:text-[52px] font-black leading-[1.03] tracking-[-0.035em] text-[#0d0d0d]">
          Blog
        </h1>
        <p className="text-[17px] font-medium text-[#242424]">
          Short guides on cross-tool AI workflows and private memory.
        </p>
      </section>

      <Accordion type="single" collapsible defaultValue="why-ai-forgets" className="brutal-card-lg bg-white divide-y-2 divide-[#0d0d0d] px-6 sm:px-8">
        {BLOG_POSTS.map((post) => (
          <AccordionItem key={post.id} value={post.id} className="border-b-0">
            <AccordionTrigger className="py-6">
              <div className="flex flex-col gap-1 text-left">
                <span className="font-mono text-[12px] font-bold uppercase tracking-[0.04em] text-[#4f4c45]">
                  {post.date} · {post.readTime}
                </span>
                <span className="font-display text-[20px] sm:text-[22px] font-black text-[#0d0d0d]">
                  {post.title}
                </span>
              </div>
            </AccordionTrigger>
            <AccordionContent>
              <div className="space-y-3 pt-1 pb-2">
                {post.paragraphs.map((p) => (
                  <p key={p} className="text-[16px] font-medium text-[#242424] leading-[1.6]">
                    {p}
                  </p>
                ))}
              </div>
            </AccordionContent>
          </AccordionItem>
        ))}
      </Accordion>
    </div>
  );
}

export function SupportPage() {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [topic, setTopic] = useState('support');
  const [message, setMessage] = useState('');
  const [sending, setSending] = useState(false);
  const [sentMsg, setSentMsg] = useState(null);
  const [errMsg, setErrMsg] = useState(null);

  async function handleSubmit(e) {
    e.preventDefault();
    setErrMsg(null);
    setSentMsg(null);
    setSending(true);
    try {
      const res = await fetch('/api/v1/contact', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, email, teamSize: '1-5', topic, message }),
      });
      const payload = await res.json();
      if (!res.ok) {
        setErrMsg(payload.message || 'Could not send message. Check the fields.');
        return;
      }
      setSentMsg(payload.message || 'Message sent.');
      setName('');
      setEmail('');
      setMessage('');
    } catch {
      setErrMsg('Network error while sending message.');
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="mx-auto max-w-[960px] px-5 sm:px-8 py-16 sm:py-20 space-y-14">
      <section className="space-y-3">
        <h1 className="font-display text-[38px] sm:text-[52px] font-black leading-[1.03] tracking-[-0.035em] text-[#0d0d0d]">
          Support
        </h1>
        <p className="text-[17px] font-medium text-[#242424]">
          Quick answers about setup, privacy, and accounts.
        </p>
      </section>

      <section aria-label="Frequently asked questions">
        <h2 className="font-display text-[22px] font-black text-[#0d0d0d] mb-4">FAQ</h2>
        <Accordion type="single" collapsible defaultValue="faq-0" className="brutal-card-lg bg-white divide-y-2 divide-[#0d0d0d] px-6 sm:px-8">
          {FAQ_ITEMS.map((item, idx) => (
            <AccordionItem key={item.q} value={`faq-${idx}`} className="border-b-0">
              <AccordionTrigger className="font-bold text-[16px] text-[#0d0d0d]">{item.q}</AccordionTrigger>
              <AccordionContent className="text-[15.5px] font-medium text-[#242424]">{item.a}</AccordionContent>
            </AccordionItem>
          ))}
        </Accordion>
      </section>

      <section className="brutal-card-lg bg-white p-6 sm:p-9 grid grid-cols-1 md:grid-cols-[0.8fr_1.2fr] gap-8 sm:gap-10">
        <div>
          <h2 className="font-display text-[24px] font-black text-[#0d0d0d]">Send a message</h2>
          <p className="mt-2 text-[15px] font-medium text-[#242424] leading-relaxed">
            Write here or email{' '}
            <a href={`mailto:${LEGAL.supportEmail}`} className="text-[#0d0d0d] font-bold underline underline-offset-4 hover:text-[#b83708]">
              {LEGAL.supportEmail}
            </a>
            .
          </p>
          <dl className="mt-5 pt-4 border-t-2 border-[#e8e3d8] space-y-2 text-[13px] font-medium text-[#4f4c45]">
            <div>
              <dt className="font-mono text-[11px] font-bold uppercase text-[#0d0d0d]">Operator</dt>
              <dd>{LEGAL.operator} · {LEGAL.jurisdiction}</dd>
            </div>
            <div>
              <dt className="font-mono text-[11px] font-bold uppercase text-[#0d0d0d]">Privacy / DPDP / GDPR</dt>
              <dd>
                <a href={`mailto:${LEGAL.privacyEmail}`} className="underline underline-offset-2 text-[#0d0d0d] hover:text-[#b83708]">
                  {LEGAL.privacyEmail}
                </a>
              </dd>
            </div>
            <div>
              <dt className="font-mono text-[11px] font-bold uppercase text-[#0d0d0d]">Billing &amp; Refunds</dt>
              <dd>
                <a href={`mailto:${LEGAL.billingEmail}`} className="underline underline-offset-2 text-[#0d0d0d] hover:text-[#b83708]">
                  {LEGAL.billingEmail}
                </a>
              </dd>
            </div>
          </dl>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="Name">
              <Input
                type="text"
                required
                maxLength={100}
                placeholder="Your name"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </Field>
            <Field label="Email">
              <Input
                type="email"
                required
                maxLength={254}
                placeholder="you@company.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </Field>
          </div>
          <Field label="Topic">
            <Select value={topic} onChange={(e) => setTopic(e.target.value)}>
              <option value="support">General support</option>
              <option value="team-onboarding">Team setup</option>
              <option value="security">Privacy and security</option>
              <option value="enterprise">Enterprise plan</option>
            </Select>
          </Field>
          <Field label="Message">
            <Textarea
              rows={3}
              required
              minLength={10}
              maxLength={2000}
              placeholder="How can we help?"
              value={message}
              onChange={(e) => setMessage(e.target.value)}
            />
          </Field>
          {errMsg && <div className="rounded-[2px] border-2 border-[#c81e1e] bg-[#fee2e2] px-3 py-2 text-[13.5px] font-bold text-[#c81e1e]" role="alert">{errMsg}</div>}
          {sentMsg && <div className="rounded-[2px] border-2 border-[#12804a] bg-[#d2f8e3] px-3 py-2 text-[13.5px] font-bold text-[#12804a]" role="status">{sentMsg}</div>}
          <Button type="submit" variant="primary" disabled={sending}>
            <Send size={14} strokeWidth={2.2} aria-hidden="true" />
            <span>{sending ? 'Sending...' : 'Send message'}</span>
          </Button>
        </form>
      </section>
    </div>
  );
}

export function PrivacyPolicyPage() {
  return (
    <div className="mx-auto max-w-[880px] px-5 sm:px-8 py-16 sm:py-20 space-y-12">
      <div>
        <h1 className="font-display text-[38px] sm:text-[48px] font-black tracking-[-0.035em] text-[#0d0d0d]">
          Privacy Policy
        </h1>
        <p className="mt-2 font-mono text-[13px] font-bold uppercase text-[#4f4c45]">
          Effective {LEGAL.policyUpdatedLabel} · Version {LEGAL.policyVersion}
        </p>
      </div>

      <div className="brutal-card-lg bg-white divide-y-2 divide-[#0d0d0d]">
        <section className="p-7 sm:p-8 space-y-2">
          <h2 className="font-display text-[20px] font-black text-[#0d0d0d]">
            1. Who operates Vigill (Data Controller / Fiduciary)
          </h2>
          <p className="text-[16px] font-medium text-[#242424] leading-[1.6]">
            {LEGAL.operator}, operating from {LEGAL.jurisdiction}. For privacy inquiries, data
            requests, or grievances under India’s DPDP Act or the EU/UK GDPR, email{' '}
            <a href={`mailto:${LEGAL.privacyEmail}`} className="font-bold text-[#0d0d0d] underline underline-offset-4 hover:text-[#b83708]">
              {LEGAL.privacyEmail}
            </a>
            .
          </p>
        </section>
        <section className="p-7 sm:p-8 space-y-2">
          <h2 className="font-display text-[20px] font-black text-[#0d0d0d]">
            2. Local-first data vs. cloud metadata
          </h2>
          <p className="text-[16px] font-medium text-[#242424] leading-[1.6]">
            Your source code, readable memory ledger, and private cryptographic keys stay on your
            computer. When cloud sync is enabled, Vigill Cloud stores only your account email,
            display name, consent timestamp/version, device names/public fingerprints, plan tier,
            aggregate usage counters, and client-side <code className="font-mono text-[14px]">XChaCha20-Poly1305</code>{' '}
            ciphertext bundles that Vigill cannot decrypt.
          </p>
        </section>
        <section className="p-7 sm:p-8 space-y-2">
          <h2 className="font-display text-[20px] font-black text-[#0d0d0d]">
            3. AI data usage &amp; zero foundational-model training
          </h2>
          <p className="text-[16px] font-medium text-[#242424] leading-[1.6]">
            We <strong>never</strong> sell your data or train foundational AI models on your code,
            notes, or prompts. Local CLI operations and encrypted sync never send readable text to
            Vigill. If you explicitly opt in to <strong>Managed Cloud Dreaming</strong> (Pro/Team),
            secret-scrubbed candidate summaries are processed statelessly by Cloudflare Workers AI
            and discarded immediately after generating the consolidation plan—only token/run counts
            are stored. If you use <strong>BYOK</strong> mode, prompts go directly from your machine
            to the LLM provider you configure under that provider’s terms.
          </p>
        </section>
        <section className="p-7 sm:p-8 space-y-3">
          <h2 className="font-display text-[20px] font-black text-[#0d0d0d]">
            4. Third-party sub-processors
          </h2>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[520px] text-left border-collapse text-[14px]">
              <thead>
                <tr className="border-b-2 border-[#0d0d0d] font-mono text-[11.5px] uppercase text-[#0d0d0d]">
                  <th className="py-2 pr-4">Provider</th>
                  <th className="py-2 px-4">Purpose</th>
                  <th className="py-2 pl-4">Data Shared</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#d9d2c4] font-medium text-[#242424]">
                <tr>
                  <td className="py-2.5 pr-4 font-bold text-[#0d0d0d]">Cloudflare (Workers, D1, R2, AI)</td>
                  <td className="py-2.5 px-4">Edge hosting, database, binary delivery, optional Managed Dream AI</td>
                  <td className="py-2.5 pl-4">Account metadata, ciphertext bundles; stateless scrubbed Dream summaries only when opted in</td>
                </tr>
                <tr>
                  <td className="py-2.5 pr-4 font-bold text-[#0d0d0d]">Resend</td>
                  <td className="py-2.5 px-4">Transactional email &amp; inbound forwarding</td>
                  <td className="py-2.5 pl-4">Recipient email address and message content</td>
                </tr>
                <tr>
                  <td className="py-2.5 pr-4 font-bold text-[#0d0d0d]">{LEGAL.morName}</td>
                  <td className="py-2.5 px-4">Merchant of Record — subscription billing, global VAT/GST tax compliance &amp; invoices</td>
                  <td className="py-2.5 pl-4">Billing email, external user ID, payment method &amp; subscription tier (when upgrading)</td>
                </tr>
                <tr>
                  <td className="py-2.5 pr-4 font-bold text-[#0d0d0d]">BYOK LLM Providers (Optional)</td>
                  <td className="py-2.5 px-4">Direct user-configured consolidation</td>
                  <td className="py-2.5 pl-4">Only if you supply your own API key (never routed through Vigill Cloud)</td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>
        <section className="p-7 sm:p-8 space-y-2">
          <h2 className="font-display text-[20px] font-black text-[#0d0d0d]">
            5. Retention, security &amp; international transfers
          </h2>
          <p className="text-[16px] font-medium text-[#242424] leading-[1.6]">
            Account data and encrypted backups are retained while your account remains active.
            Expired session tokens and rate-limit records are purged automatically every 24 hours;
            anonymized first-party analytics events are deleted after {LEGAL.retentionDaysAnalytics}{' '}
            days. Data may be processed globally on Cloudflare’s edge network using TLS in transit
            and strict access controls.
          </p>
        </section>
        <section className="p-7 sm:p-8 space-y-2">
          <h2 className="font-display text-[20px] font-black text-[#0d0d0d]">
            6. Cookies &amp; analytics
          </h2>
          <p className="text-[16px] font-medium text-[#242424] leading-[1.6]">
            Vigill uses cookieless first-party product analytics (no cross-site ad pixels, no
            persistent tracking cookies, and no stored IP addresses). Session authentication tokens
            are stored strictly in browser storage to keep you signed in. If optional cookie-based
            session recording is enabled in the future, it will only load after explicit opt-in.
          </p>
        </section>
        <section className="p-7 sm:p-8 space-y-2">
          <h2 className="font-display text-[20px] font-black text-[#0d0d0d]">
            7. Your rights (DPDP &amp; GDPR)
          </h2>
          <p className="text-[16px] font-medium text-[#242424] leading-[1.6]">
            You have the right to access, correct, export, and permanently erase your data. You can
            immediately <strong>Export My Data (JSON)</strong> or{' '}
            <strong>Delete Account &amp; All Data</strong> directly in{' '}
            <span className="font-bold text-[#0d0d0d]">Workspace → Settings</span> with zero manual
            approval. For any additional request, email{' '}
            <a href={`mailto:${LEGAL.privacyEmail}`} className="font-bold text-[#0d0d0d] underline underline-offset-4 hover:text-[#b83708]">
              {LEGAL.privacyEmail}
            </a>
            .
          </p>
        </section>
      </div>
    </div>
  );
}

export function TermsPage({ onNavigate }) {
  return (
    <div className="mx-auto max-w-[880px] px-5 sm:px-8 py-16 sm:py-20 space-y-12">
      <div>
        <h1 className="font-display text-[38px] sm:text-[48px] font-black tracking-[-0.035em] text-[#0d0d0d]">
          Terms of Service
        </h1>
        <p className="mt-2 font-mono text-[13px] font-bold uppercase text-[#4f4c45]">
          Effective {LEGAL.policyUpdatedLabel} · Version {LEGAL.policyVersion}
        </p>
      </div>

      <div className="brutal-card-lg bg-white divide-y-2 divide-[#0d0d0d]">
        <section className="p-7 sm:p-8 space-y-2">
          <h2 className="font-display text-[20px] font-black text-[#0d0d0d]">
            1. Agreement &amp; operator
          </h2>
          <p className="text-[16px] font-medium text-[#242424] leading-[1.6]">
            These Terms govern your use of Vigill, provided by {LEGAL.operator} ({LEGAL.jurisdiction}
            ). By creating an account or using Vigill Cloud, you agree to these Terms and our
            Privacy Policy.
          </p>
        </section>
        <section className="p-7 sm:p-8 space-y-2">
          <h2 className="font-display text-[20px] font-black text-[#0d0d0d]">
            2. You own your work
          </h2>
          <p className="text-[16px] font-medium text-[#242424] leading-[1.6]">
            You keep 100% ownership of your code, memory records, and project notes. Vigill claims
            no intellectual property rights over your local or encrypted synced content.
          </p>
        </section>
        <section className="p-7 sm:p-8 space-y-2">
          <h2 className="font-display text-[20px] font-black text-[#0d0d0d]">
            3. Acceptable use &amp; account security
          </h2>
          <p className="text-[16px] font-medium text-[#242424] leading-[1.6]">
            Keep your login and local device keys secure. You may not abuse APIs, attempt to access
            other users’ accounts or vaults, distribute malware, or use the service for unlawful
            activity.
          </p>
        </section>
        <section className="p-7 sm:p-8 space-y-2">
          <h2 className="font-display text-[20px] font-black text-[#0d0d0d]">
            4. Subscriptions, billing &amp; refunds
          </h2>
          <p className="text-[16px] font-medium text-[#242424] leading-[1.6]">
            Paid plans (Pro and Team) are billed in USD through {LEGAL.morName} (our Merchant of
            Record, handling global VAT/GST tax compliance and invoicing) on a monthly or yearly
            recurring basis and auto-renew until canceled. You can cancel anytime from the
            self-serve Polar.sh billing portal.
            First-time paid subscriptions include a <strong>{LEGAL.refundWindowDays}-day refund
            window</strong>—see our{' '}
            <a
              href="/refund"
              onClick={(e) => onNavigate?.('refund', e)}
              className="font-bold text-[#0d0d0d] underline underline-offset-4 hover:text-[#b83708]"
            >
              Refund &amp; Cancellation Policy
            </a>{' '}
            for details.
          </p>
        </section>
        <section className="p-7 sm:p-8 space-y-2">
          <h2 className="font-display text-[20px] font-black text-[#0d0d0d]">
            5. Local-first guarantee
          </h2>
          <p className="text-[16px] font-medium text-[#242424] leading-[1.6]">
            Your local Vigill memory keeps working on your device even if cloud sync is offline,
            canceled, or discontinued.
          </p>
        </section>
        <section className="p-7 sm:p-8 space-y-2">
          <h2 className="font-display text-[20px] font-black text-[#0d0d0d]">
            6. Warranties &amp; limitation of liability
          </h2>
          <p className="text-[16px] font-medium text-[#242424] leading-[1.6]">
            Vigill is provided “as is” without warranties of uninterrupted availability. To the
            maximum extent permitted by law, Vigill’s total liability for any claim arising out of
            the service is limited to the fees you paid to Vigill in the 12 months preceding the
            claim (or USD $50 for free-tier accounts).
          </p>
        </section>
        <section className="p-7 sm:p-8 space-y-2">
          <h2 className="font-display text-[20px] font-black text-[#0d0d0d]">
            7. Termination &amp; governing law
          </h2>
          <p className="text-[16px] font-medium text-[#242424] leading-[1.6]">
            You may delete your account anytime in Settings. We may suspend accounts that materially
            violate these Terms or create security risks. These Terms are governed by the laws of{' '}
            {LEGAL.jurisdiction}. Questions:{' '}
            <a href={`mailto:${LEGAL.supportEmail}`} className="font-bold text-[#0d0d0d] underline underline-offset-4 hover:text-[#b83708]">
              {LEGAL.supportEmail}
            </a>
            .
          </p>
        </section>
      </div>
    </div>
  );
}

export function RefundPolicyPage({ onNavigate }) {
  return (
    <div className="mx-auto max-w-[880px] px-5 sm:px-8 py-16 sm:py-20 space-y-12">
      <div>
        <h1 className="font-display text-[38px] sm:text-[48px] font-black tracking-[-0.035em] text-[#0d0d0d]">
          Refund &amp; Cancellation Policy
        </h1>
        <p className="mt-2 font-mono text-[13px] font-bold uppercase text-[#4f4c45]">
          Effective {LEGAL.policyUpdatedLabel} · {LEGAL.refundWindowDays}-Day Money-Back Guarantee
        </p>
      </div>

      <div className="brutal-card-lg bg-white divide-y-2 divide-[#0d0d0d]">
        <section className="p-7 sm:p-8 space-y-2">
          <h2 className="font-display text-[20px] font-black text-[#0d0d0d]">
            1. {LEGAL.refundWindowDays}-day refund window
          </h2>
          <p className="text-[16px] font-medium text-[#242424] leading-[1.6]">
            First-time Pro and Team subscriptions (monthly or yearly) are eligible for a{' '}
            <strong>full refund within {LEGAL.refundWindowDays} days</strong> of initial purchase—no
            complicated forms required. Simply email{' '}
            <a href={`mailto:${LEGAL.billingEmail}`} className="font-bold text-[#0d0d0d] underline underline-offset-4 hover:text-[#b83708]">
              {LEGAL.billingEmail}
            </a>{' '}
            from your account email address.
          </p>
        </section>
        <section className="p-7 sm:p-8 space-y-2">
          <h2 className="font-display text-[20px] font-black text-[#0d0d0d]">
            2. How to cancel anytime
          </h2>
          <p className="text-[16px] font-medium text-[#242424] leading-[1.6]">
            You can cancel your subscription anytime without emailing support by opening{' '}
            <a
              href="/app/billing"
              onClick={(e) => onNavigate?.('app-billing', e)}
              className="font-bold text-[#0d0d0d] underline underline-offset-4 hover:text-[#b83708]"
            >
              Billing → Manage subscription
            </a>{' '}
            (powered by Polar.sh). If you prefer, email{' '}
            <a href={`mailto:${LEGAL.billingEmail}`} className="font-bold text-[#0d0d0d] underline underline-offset-4 hover:text-[#b83708]">
              {LEGAL.billingEmail}
            </a>{' '}
            and we will cancel it within 1 business day.
          </p>
        </section>
        <section className="p-7 sm:p-8 space-y-2">
          <h2 className="font-display text-[20px] font-black text-[#0d0d0d]">
            3. After cancellation
          </h2>
          <p className="text-[16px] font-medium text-[#242424] leading-[1.6]">
            When you cancel, paid features stay active until the end of your current billing cycle.
            Your account then reverts to the Free plan (2-device sync). Because Vigill is
            local-first, you <strong>never</strong> lose your local memory history.
          </p>
        </section>
        <section className="p-7 sm:p-8 space-y-2">
          <h2 className="font-display text-[20px] font-black text-[#0d0d0d]">
            4. Processing time &amp; renewals
          </h2>
          <p className="text-[16px] font-medium text-[#242424] leading-[1.6]">
            Approved refunds are returned to your original payment method within 5–10 business days
            depending on your bank or card issuer. Renewal charges outside the initial{' '}
            {LEGAL.refundWindowDays}-day window are generally non-refundable once the cycle starts,
            except where required by applicable consumer law or in the case of accidental duplicate
            billing.
          </p>
        </section>
      </div>
    </div>
  );
}
