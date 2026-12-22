import React, { useState } from 'react';
import { ArrowRight, Send } from 'lucide-react';
import { Button } from './ui/Button.jsx';
import { Field, Input, Select, Textarea } from './ui/Input.jsx';
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from './ui/Accordion.jsx';

const BLOG_POSTS = [
  {
    id: 'why-ai-forgets',
    date: 'December 2026',
    readTime: '3 min read',
    title: 'Why your AI coding tool keeps forgetting yesterday',
    paragraphs: [
      'Most developers now use more than one AI coding tool. You might plan in Claude Code, edit in Cursor, and test in Codex.',
      'Each tool stores its own chat history. Switching tools means repeating what already failed and what already works.',
      'Khipu keeps one small, self-cleaning memory linked to code that still exists today.',
    ],
  },
  {
    id: 'switch-mid-task',
    date: 'December 2026',
    readTime: '3 min read',
    title: 'Switch between Claude Code, Cursor, and Codex mid-task',
    paragraphs: [
      'Different models handle different jobs best. Changing tools should not wipe out your progress.',
      'Khipu tracks your current goal, verified decisions, and dead ends automatically. Every tool picks up where the last one stopped.',
    ],
  },
  {
    id: 'privacy-first',
    date: 'December 2026',
    readTime: '3 min read',
    title: 'Why even Khipu cannot read your synced notes',
    paragraphs: [
      'Passwords and API keys are hidden automatically before anything is saved.',
      'When sync is on, backups lock on your laptop before leaving your machine. Lost laptops can be revoked in one click.',
    ],
  },
];

const FAQ_ITEMS = [
  {
    q: 'Does Khipu train AI models on my code?',
    a: 'No. Your code and notes never leave your computer in readable form.',
  },
  {
    q: 'Which AI coding tools work with Khipu?',
    a: 'Claude Code, Cursor, Antigravity, Codex, Windsurf, and OpenCode.',
  },
  {
    q: 'Do I need to write notes manually?',
    a: 'No. Khipu captures useful lessons automatically and cleans up outdated items.',
  },
  {
    q: 'Does Khipu work offline?',
    a: 'Yes. Everything works locally first and syncs once you reconnect.',
  },
  {
    q: 'What if I lose a laptop?',
    a: 'Open Devices in your dashboard and click Revoke. Sync stops right away.',
  },
];

export function AboutPage({ user, onNavigate, ensureSignedIn }) {
  return (
    <div className="mx-auto max-w-[920px] px-5 sm:px-8 py-16 sm:py-20 space-y-16">
      <section className="space-y-4">
        <h1 className="font-display text-[36px] sm:text-[46px] font-semibold leading-[1.08] text-ink">
          Your project memory belongs to you.
        </h1>
        <p className="text-[17px] text-ink-2 leading-relaxed max-w-[58ch]">
          Named after the Andean khipu, knotted cords carried between runners to share vital
          records, Khipu carries your working memory across every AI coding tool you use.
        </p>
      </section>

      <section className="divide-y divide-rule border-y border-rule">
        <div className="grid grid-cols-1 md:grid-cols-[220px_1fr] gap-4 py-8">
          <h2 className="font-display text-[17px] font-semibold text-ink">Tool freedom</h2>
          <p className="text-[15px] text-ink-2 leading-relaxed">
            Pick the best AI tool for each task without leaving months of project context behind.
          </p>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-[220px_1fr] gap-4 py-8">
          <h2 className="font-display text-[17px] font-semibold text-ink">Local first</h2>
          <p className="text-[15px] text-ink-2 leading-relaxed">
            Your decisions stay on your laptop first. Cloud sync only moves locked backups between
            devices you approve.
          </p>
        </div>
      </section>

      <div className="flex flex-wrap items-center justify-between gap-4">
        <p className="text-[16px] text-ink font-medium">Ready to try shared AI memory?</p>
        <Button
          variant="primary"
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
          <ArrowRight size={15} strokeWidth={1.8} aria-hidden="true" />
        </Button>
      </div>
    </div>
  );
}

export function BlogPage() {
  return (
    <div className="mx-auto max-w-[920px] px-5 sm:px-8 py-16 sm:py-20 space-y-12">
      <section className="space-y-3">
        <h1 className="font-display text-[36px] sm:text-[46px] font-semibold leading-[1.08] text-ink">
          Blog
        </h1>
        <p className="text-[16px] text-ink-2">
          Short guides on cross-tool AI workflows and private memory.
        </p>
      </section>

      <Accordion type="single" collapsible defaultValue="why-ai-forgets" className="border-t border-rule">
        {BLOG_POSTS.map((post) => (
          <AccordionItem key={post.id} value={post.id}>
            <AccordionTrigger className="py-6">
              <div className="flex flex-col gap-1 text-left">
                <span className="text-[12px] font-normal text-muted">
                  {post.date}, {post.readTime}
                </span>
                <span className="font-display text-[19px] font-semibold text-ink">
                  {post.title}
                </span>
              </div>
            </AccordionTrigger>
            <AccordionContent>
              <div className="space-y-3 pt-1">
                {post.paragraphs.map((p) => (
                  <p key={p} className="text-[15px] text-ink-2 leading-relaxed">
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
    <div className="mx-auto max-w-[920px] px-5 sm:px-8 py-16 sm:py-20 space-y-16">
      <section className="space-y-3">
        <h1 className="font-display text-[36px] sm:text-[46px] font-semibold leading-[1.08] text-ink">
          Support
        </h1>
        <p className="text-[16px] text-ink-2">
          Quick answers about setup, privacy, and accounts.
        </p>
      </section>

      <section aria-label="Frequently asked questions">
        <h2 className="font-display text-[20px] font-semibold text-ink mb-4">FAQ</h2>
        <Accordion type="single" collapsible defaultValue="faq-0" className="border-t border-rule">
          {FAQ_ITEMS.map((item, idx) => (
            <AccordionItem key={item.q} value={`faq-${idx}`}>
              <AccordionTrigger>{item.q}</AccordionTrigger>
              <AccordionContent>{item.a}</AccordionContent>
            </AccordionItem>
          ))}
        </Accordion>
      </section>

      <section className="grid grid-cols-1 md:grid-cols-[0.8fr_1.2fr] gap-10 pt-2">
        <div>
          <h2 className="font-display text-[22px] font-semibold text-ink">Send a message</h2>
          <p className="mt-2 text-[14px] text-ink-2 leading-relaxed">
            Write here or email <span className="text-ink font-medium">support@khipu.dev</span>.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="Name">
              <Input
                type="text"
                required
                maxLength={100}
                placeholder="Sam Patel"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </Field>
            <Field label="Email">
              <Input
                type="email"
                required
                maxLength={254}
                placeholder="sam@company.com"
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
          {errMsg && <div className="text-[13px] text-bad" role="alert">{errMsg}</div>}
          {sentMsg && <div className="text-[13px] text-ok" role="status">{sentMsg}</div>}
          <Button type="submit" variant="primary" disabled={sending}>
            <Send size={14} strokeWidth={1.8} aria-hidden="true" />
            <span>{sending ? 'Sending...' : 'Send message'}</span>
          </Button>
        </form>
      </section>
    </div>
  );
}

export function PrivacyPolicyPage() {
  return (
    <div className="mx-auto max-w-[820px] px-5 sm:px-8 py-16 sm:py-20 space-y-12">
      <div>
        <h1 className="font-display text-[36px] sm:text-[44px] font-semibold text-ink">
          Privacy Policy
        </h1>
        <p className="mt-2 text-[14px] text-muted">Updated December 2026.</p>
      </div>

      <div className="divide-y divide-rule border-y border-rule">
        <section className="py-7 space-y-2">
          <h2 className="font-display text-[18px] font-semibold text-ink">
            1. What stays on your computer
          </h2>
          <p className="text-[15px] text-ink-2 leading-relaxed">
            Your source code, readable notes, and private keys stay on your device. Khipu never
            reads, sells, or trains models on your memory.
          </p>
        </section>
        <section className="py-7 space-y-2">
          <h2 className="font-display text-[18px] font-semibold text-ink">
            2. What cloud sync stores
          </h2>
          <p className="text-[15px] text-ink-2 leading-relaxed">
            We store your email, device names, plan tier, and locked backups that only your
            approved devices can unlock.
          </p>
        </section>
        <section className="py-7 space-y-2">
          <h2 className="font-display text-[18px] font-semibold text-ink">
            3. Deletion and control
          </h2>
          <p className="text-[15px] text-ink-2 leading-relaxed">
            Revoke any device from your dashboard anytime, or email privacy@khipu.dev to delete
            your account.
          </p>
        </section>
      </div>
    </div>
  );
}

export function TermsPage() {
  return (
    <div className="mx-auto max-w-[820px] px-5 sm:px-8 py-16 sm:py-20 space-y-12">
      <div>
        <h1 className="font-display text-[36px] sm:text-[44px] font-semibold text-ink">
          Terms of Service
        </h1>
        <p className="mt-2 text-[14px] text-muted">Updated December 2026.</p>
      </div>

      <div className="divide-y divide-rule border-y border-rule">
        <section className="py-7 space-y-2">
          <h2 className="font-display text-[18px] font-semibold text-ink">
            1. You own your work
          </h2>
          <p className="text-[15px] text-ink-2 leading-relaxed">
            You keep 100% ownership of your code, memory records, and project notes.
          </p>
        </section>
        <section className="py-7 space-y-2">
          <h2 className="font-display text-[18px] font-semibold text-ink">
            2. Account safety
          </h2>
          <p className="text-[15px] text-ink-2 leading-relaxed">
            Keep your login and local device keys safe. Do not attempt to access other users’
            accounts or vaults.
          </p>
        </section>
        <section className="py-7 space-y-2">
          <h2 className="font-display text-[18px] font-semibold text-ink">
            3. Local-first guarantee
          </h2>
          <p className="text-[15px] text-ink-2 leading-relaxed">
            Your local Khipu memory keeps working even if cloud sync is offline or turned off.
          </p>
        </section>
      </div>
    </div>
  );
}
