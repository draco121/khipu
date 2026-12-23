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
    a: 'No. Your code and notes never leave your computer in readable form.',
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
            devices you approve.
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
            Write here or email <a href="mailto:hello@vigill.dev" className="text-[#0d0d0d] font-bold underline underline-offset-4 hover:text-[#b83708]">hello@vigill.dev</a>.
          </p>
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
    <div className="mx-auto max-w-[860px] px-5 sm:px-8 py-16 sm:py-20 space-y-12">
      <div>
        <h1 className="font-display text-[38px] sm:text-[48px] font-black tracking-[-0.035em] text-[#0d0d0d]">
          Privacy Policy
        </h1>
        <p className="mt-2 font-mono text-[13px] font-bold uppercase text-[#4f4c45]">Updated December 2026</p>
      </div>

      <div className="brutal-card-lg bg-white divide-y-2 divide-[#0d0d0d]">
        <section className="p-7 sm:p-8 space-y-2">
          <h2 className="font-display text-[20px] font-black text-[#0d0d0d]">
            1. What stays on your computer
          </h2>
          <p className="text-[16px] font-medium text-[#242424] leading-[1.6]">
            Your source code, readable notes, and private keys stay on your device. Vigill never
            reads, sells, or trains models on your memory.
          </p>
        </section>
        <section className="p-7 sm:p-8 space-y-2">
          <h2 className="font-display text-[20px] font-black text-[#0d0d0d]">
            2. What cloud sync stores
          </h2>
          <p className="text-[16px] font-medium text-[#242424] leading-[1.6]">
            We store your email, device names, plan tier, and locked backups that only your
            approved devices can unlock.
          </p>
        </section>
        <section className="p-7 sm:p-8 space-y-2">
          <h2 className="font-display text-[20px] font-black text-[#0d0d0d]">
            3. Deletion and control
          </h2>
          <p className="text-[16px] font-medium text-[#242424] leading-[1.6]">
            Revoke any device from your dashboard anytime, or email <a href="mailto:hello@vigill.dev" className="font-bold text-[#0d0d0d] underline underline-offset-4 hover:text-[#b83708]">hello@vigill.dev</a> to delete
            your account.
          </p>
        </section>
      </div>
    </div>
  );
}

export function TermsPage() {
  return (
    <div className="mx-auto max-w-[860px] px-5 sm:px-8 py-16 sm:py-20 space-y-12">
      <div>
        <h1 className="font-display text-[38px] sm:text-[48px] font-black tracking-[-0.035em] text-[#0d0d0d]">
          Terms of Service
        </h1>
        <p className="mt-2 font-mono text-[13px] font-bold uppercase text-[#4f4c45]">Updated December 2026</p>
      </div>

      <div className="brutal-card-lg bg-white divide-y-2 divide-[#0d0d0d]">
        <section className="p-7 sm:p-8 space-y-2">
          <h2 className="font-display text-[20px] font-black text-[#0d0d0d]">
            1. You own your work
          </h2>
          <p className="text-[16px] font-medium text-[#242424] leading-[1.6]">
            You keep 100% ownership of your code, memory records, and project notes.
          </p>
        </section>
        <section className="p-7 sm:p-8 space-y-2">
          <h2 className="font-display text-[20px] font-black text-[#0d0d0d]">
            2. Account safety
          </h2>
          <p className="text-[16px] font-medium text-[#242424] leading-[1.6]">
            Keep your login and local device keys safe. Do not attempt to access other users’
            accounts or vaults.
          </p>
        </section>
        <section className="p-7 sm:p-8 space-y-2">
          <h2 className="font-display text-[20px] font-black text-[#0d0d0d]">
            3. Local-first guarantee
          </h2>
          <p className="text-[16px] font-medium text-[#242424] leading-[1.6]">
            Your local Vigill memory keeps working even if cloud sync is offline or turned off.
          </p>
        </section>
      </div>
    </div>
  );
}
