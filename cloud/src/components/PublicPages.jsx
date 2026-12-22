import React, { useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  ChevronDown,
  ChevronRight,
  HelpCircle,
  Lock,
  Mail,
  Scale,
  ShieldCheck,
  Users,
} from 'lucide-react';

const BLOG_POSTS = [
  {
    id: 'why-ai-forgets',
    date: 'December 2026',
    readTime: '4 min read',
    title: 'Why your AI coding assistant keeps forgetting yesterday’s decisions',
    excerpt:
      'Every time you switch editors or start a fresh chat, your assistant loses the unwritten history of your project. Here is why long markdown files fail and what works instead.',
    paragraphs: [
      'Most software teams now use more than one AI coding assistant. You might plan a refactor in Claude, implement components in Cursor, and debug a tricky build issue in Codex or Antigravity.',
      'Each tool keeps its own isolated chat history. When you switch tools, or simply open a new session the next morning, the assistant has no idea why you rejected a library yesterday or which edge case broke checkout last week.',
      'Stuffing everything into a giant instructions file only makes the problem worse: old rules pile up, contradict new code, and slow down every response. Khipu solves this by keeping a lightweight, self-cleaning memory tied directly to the parts of your codebase that still exist.',
    ],
  },
  {
    id: 'switch-tools-mid-task',
    date: 'December 2026',
    readTime: '3 min read',
    title: 'How to switch between Claude, Cursor, and Codex mid-task without losing momentum',
    excerpt:
      'Different models shine at different jobs. With a shared memory layer, you can pick the best assistant for every step instead of staying locked to one vendor.',
    paragraphs: [
      'Vendor lock-in rarely happens because one model is best at everything. It happens because moving to another tool means re-explaining your entire task from scratch.',
      'Khipu keeps a live handoff summary of what you are building, what you have already tried, and what failed. When you open a different assistant, it immediately knows the current goal and avoids repeating failed attempts.',
      'You stay in control of your workflow and choose the right tool for the job, without ever paying the context-switching tax.',
    ],
  },
  {
    id: 'privacy-first-memory',
    date: 'December 2026',
    readTime: '4 min read',
    title: 'Privacy-first AI memory: why even we cannot read your synced notes',
    excerpt:
      'Developer context is sensitive. We designed Khipu so your secrets stay hidden and your synced memory stays locked with a key that never leaves your computer.',
    paragraphs: [
      'Your engineering decisions, architecture notes, and bug postmortems are some of your company’s most valuable intellectual property. Uploading them in plain text to a third-party server creates unnecessary risk.',
      'With Khipu, every note is automatically scanned to hide passwords and API keys before it is saved. When you turn on multi-device sync, everything is locked on your laptop before it ever travels over the internet.',
      'The cloud only helps move locked packages between your approved devices or teammates. If a laptop is ever lost, you can disconnect it from your dashboard in one click.',
    ],
  },
];

const FAQ_ITEMS = [
  {
    q: 'Does Khipu read or train AI models on my source code?',
    a: 'No. Khipu never trains models on your data and never receives readable copies of your memory. Everything stays on your computer by default, and optional cloud sync locks your data on your device before uploading.',
  },
  {
    q: 'Which AI coding assistants does Khipu work with?',
    a: 'Khipu works seamlessly with Claude Code, Cursor, Google Antigravity, OpenAI Codex, Windsurf, OpenCode, and any other assistant that supports standard project memory files or assistant extensions.',
  },
  {
    q: 'Do I have to manually write notes or review summaries?',
    a: 'No. Khipu runs quietly in the background, captures verified lessons and dead-ends automatically, and cleans up outdated notes whenever your code changes.',
  },
  {
    q: 'Does Khipu work offline?',
    a: 'Yes. Khipu is built local-first. Your assistants keep full memory access on airplanes or offline networks, and any changes sync automatically once you reconnect.',
  },
  {
    q: 'What happens if I lose my laptop?',
    a: 'Sign in to your Khipu dashboard from any browser, open Devices, and click Revoke. That laptop is immediately blocked from pushing or pulling cloud updates.',
  },
  {
    q: 'Is Khipu free to start?',
    a: 'Yes. Local memory on your machine is free forever, and our free cloud plan includes private multi-device sync so you can try it across your laptops with zero credit card required.',
  },
];

export function AboutPage({ user, onNavigate, ensureSignedIn }) {
  return (
    <div className="sales-page">
      <section className="page-intro">
        <h1>Built so your engineering knowledge belongs to you, not one AI vendor.</h1>
        <p className="sales-lead">
          Named after the Andean <em>khipu</em> (knotted cords carried between relay runners to
          preserve vital records across long distances), Khipu carries your working memory cleanly
          across every AI coding tool you use.
        </p>
      </section>

      <section className="panels panels--two" aria-label="Our principles">
        <div className="panel-cell enterprise-cell">
          <div className="cell-inline">
            <Users size={17} strokeWidth={1.7} className="amber" aria-hidden="true" />
            <h2>Tool freedom without friction</h2>
          </div>
          <p className="muted">
            The best AI coding tools change every few months. Developers should be free to pick the
            strongest assistant for each task without leaving months of hard-won project context
            behind.
          </p>
        </div>

        <div className="panel-cell enterprise-cell">
          <div className="cell-inline">
            <Lock size={17} strokeWidth={1.7} className="cool" aria-hidden="true" />
            <h2>Privacy by default, not as an upgrade</h2>
          </div>
          <p className="muted">
            Your decisions, bug fixes, and internal workflows belong solely to you and your team.
            Khipu keeps memory local first and locks every synced backup on your machine before it
            ever reaches the cloud.
          </p>
        </div>
      </section>

      <section className="surface sales-cta">
        <div className="sales-cta-copy">
          <h2>Ready to try shared AI memory?</h2>
          <p className="muted">Create your free account and connect your first machine in under a minute.</p>
        </div>
        <button
          type="button"
          className="btn btn--primary btn--lg"
          onClick={async () => {
            if (user) {
              onNavigate('app-home');
              return;
            }
            const u = await ensureSignedIn();
            if (u) onNavigate('app-home');
          }}
        >
          <span>{user ? 'Open Dashboard' : 'Get started free'}</span>
          <ArrowRight size={15} strokeWidth={1.8} aria-hidden="true" />
        </button>
      </section>
    </div>
  );
}

export function BlogPage() {
  const [openPostId, setOpenPostId] = useState(BLOG_POSTS[0].id);

  return (
    <div className="sales-page">
      <section className="page-intro">
        <h1>Blog</h1>
        <p className="sales-lead">
          Practical guides on cross-tool AI workflows, keeping project context fresh, and protecting
          your team’s engineering knowledge.
        </p>
      </section>

      <div className="blog-list">
        {BLOG_POSTS.map((post) => {
          const isOpen = openPostId === post.id;
          return (
            <article className="surface blog-card" key={post.id}>
              <div className="blog-meta muted">
                <BookOpen size={14} strokeWidth={1.7} aria-hidden="true" />
                <span>{post.date}</span>
                <span>{post.readTime}</span>
              </div>
              <h2>{post.title}</h2>
              <p className="muted">{post.excerpt}</p>

              {isOpen && (
                <div className="blog-body">
                  {post.paragraphs.map((para) => (
                    <p key={para}>{para}</p>
                  ))}
                </div>
              )}

              <div>
                <button
                  type="button"
                  className="btn btn--sm"
                  aria-expanded={isOpen}
                  onClick={() => setOpenPostId(isOpen ? null : post.id)}
                >
                  <span>{isOpen ? 'Close article' : 'Read article'}</span>
                  <ArrowRight size={13} strokeWidth={1.7} aria-hidden="true" />
                </button>
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}

export function SupportPage({ user, onNavigate, ensureSignedIn }) {
  const [openFaq, setOpenFaq] = useState(0);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [topic, setTopic] = useState('support');
  const [message, setMessage] = useState('');
  const [sending, setSending] = useState(false);
  const [sentMsg, setSentMsg] = useState(null);
  const [errMsg, setErrMsg] = useState(null);

  async function handleSupportSubmit(e) {
    e.preventDefault();
    setErrMsg(null);
    setSentMsg(null);
    setSending(true);
    try {
      const res = await fetch('/api/v1/contact', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name,
          email,
          teamSize: '1-5',
          topic,
          message,
        }),
      });
      const payload = await res.json();
      if (!res.ok) {
        setErrMsg(payload.message || 'Could not send message. Please check the fields.');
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
    <div className="sales-page">
      <section className="page-intro">
        <h1>Support &amp; FAQ</h1>
        <p className="sales-lead">
          Straightforward answers to common questions about installing Khipu, privacy, teams, and
          account access.
        </p>
      </section>

      <section className="surface" aria-label="Frequently asked questions">
        <div className="toolbar">
          <span className="cell-inline">
            <HelpCircle size={16} strokeWidth={1.7} className="amber" aria-hidden="true" />
            <strong>Frequently asked questions</strong>
          </span>
        </div>
        <div className="faq-list">
          {FAQ_ITEMS.map((item, idx) => {
            const isOpen = openFaq === idx;
            return (
              <div className="faq-item" key={item.q}>
                <button
                  type="button"
                  className="faq-btn"
                  aria-expanded={isOpen}
                  onClick={() => setOpenFaq(isOpen ? -1 : idx)}
                >
                  <span>{item.q}</span>
                  {isOpen ? (
                    <ChevronDown size={16} strokeWidth={1.7} aria-hidden="true" />
                  ) : (
                    <ChevronRight size={16} strokeWidth={1.7} aria-hidden="true" />
                  )}
                </button>
                {isOpen && <p className="faq-answer muted">{item.a}</p>}
              </div>
            );
          })}
        </div>
      </section>

      <section className="surface enterprise-inquiry" aria-label="Send a support message">
        <div className="enterprise-inquiry-copy">
          <div className="cell-inline">
            <Mail size={17} strokeWidth={1.7} className="cool" aria-hidden="true" />
            <h2>Send us a message</h2>
          </div>
          <p className="muted">
            Have a question about setup, team rollout, or security? Send a note here or email{' '}
            <strong>support@khipu.dev</strong> and an engineer will reply within one business day.
          </p>
          <div className="row-actions" style={{ paddingTop: '8px' }}>
            <button
              type="button"
              className="btn btn--sm"
              onClick={async () => {
                if (user) {
                  onNavigate('app-home');
                  return;
                }
                const u = await ensureSignedIn();
                if (u) onNavigate('app-home');
              }}
            >
              <ShieldCheck size={14} strokeWidth={1.7} aria-hidden="true" />
              <span>{user ? 'Open Dashboard' : 'Sign in to Dashboard'}</span>
            </button>
          </div>
        </div>

        <form className="inquiry-form" onSubmit={handleSupportSubmit}>
          <div className="inquiry-grid">
            <label className="field-label">
              <span>Your name</span>
              <input
                type="text"
                required
                maxLength={100}
                placeholder="Sam Patel"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </label>
            <label className="field-label">
              <span>Email</span>
              <input
                type="email"
                required
                maxLength={254}
                placeholder="sam@company.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </label>
            <label className="field-label">
              <span>Topic</span>
              <select value={topic} onChange={(e) => setTopic(e.target.value)}>
                <option value="support">General support</option>
                <option value="team-onboarding">Team onboarding</option>
                <option value="security">Security &amp; privacy</option>
                <option value="enterprise">Enterprise plan</option>
              </select>
            </label>
          </div>
          <label className="field-label">
            <span>Message</span>
            <textarea
              rows={3}
              required
              minLength={10}
              maxLength={2000}
              placeholder="How can we help?"
              value={message}
              onChange={(e) => setMessage(e.target.value)}
            />
          </label>
          {errMsg && (
            <div className="banner banner--bad" role="alert">
              <span>{errMsg}</span>
            </div>
          )}
          {sentMsg && (
            <div className="banner banner--ok" role="status">
              <span>{sentMsg}</span>
            </div>
          )}
          <div className="row-actions">
            <button type="submit" className="btn btn--primary" disabled={sending}>
              <span>{sending ? 'Sending...' : 'Send message'}</span>
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}

export function PrivacyPolicyPage() {
  return (
    <div className="sales-page">
      <section className="page-intro">
        <h1>Privacy Policy</h1>
        <p className="sales-lead">
          Last updated December 2026. Plain-English explanation of how Khipu protects your code and
          account information.
        </p>
      </section>

      <section className="surface legal-doc">
        <div className="legal-section">
          <div className="cell-inline">
            <Lock size={16} strokeWidth={1.7} className="amber" aria-hidden="true" />
            <h2>1. What never leaves your computer</h2>
          </div>
          <p className="muted">
            Your source code, readable memory notes, local project history, and private encryption
            keys stay strictly on your devices. We never read, scan, sell, or train AI models on
            your coding memory.
          </p>
        </div>

        <div className="legal-section">
          <div className="cell-inline">
            <ShieldCheck size={16} strokeWidth={1.7} className="cool" aria-hidden="true" />
            <h2>2. What we store when you use cloud sync</h2>
          </div>
          <p className="muted">
            To sync between your approved devices, we store your sign-in email, the friendly names
            of your connected computers, your plan tier, and locked encrypted backups that only your
            own devices can unlock.
          </p>
        </div>

        <div className="legal-section">
          <div className="cell-inline">
            <Users size={16} strokeWidth={1.7} className="amber" aria-hidden="true" />
            <h2>3. Your control &amp; deletion rights</h2>
          </div>
          <p className="muted">
            You can revoke any connected device immediately from your dashboard, sign out locally at
            any time without losing your on-device notes, or request full account deletion by
            emailing <strong>privacy@khipu.dev</strong>.
          </p>
        </div>
      </section>
    </div>
  );
}

export function TermsPage() {
  return (
    <div className="sales-page">
      <section className="page-intro">
        <h1>Terms of Service</h1>
        <p className="sales-lead">
          Last updated December 2026. Clear, fair terms for using Khipu on your computer and in the
          cloud.
        </p>
      </section>

      <section className="surface legal-doc">
        <div className="legal-section">
          <div className="cell-inline">
            <Scale size={16} strokeWidth={1.7} className="amber" aria-hidden="true" />
            <h2>1. Ownership of your work</h2>
          </div>
          <p className="muted">
            You own 100% of your code, memory records, and project notes. Khipu claims zero
            ownership or license rights over anything you store or sync.
          </p>
        </div>

        <div className="legal-section">
          <div className="cell-inline">
            <ShieldCheck size={16} strokeWidth={1.7} className="cool" aria-hidden="true" />
            <h2>2. Acceptable use &amp; account security</h2>
          </div>
          <p className="muted">
            You are responsible for keeping your sign-in account and local device keys safe. Do not
            attempt to disrupt the service or access another user’s account or encrypted vaults.
          </p>
        </div>

        <div className="legal-section">
          <div className="cell-inline">
            <Lock size={16} strokeWidth={1.7} className="amber" aria-hidden="true" />
            <h2>3. Availability &amp; local-first guarantee</h2>
          </div>
          <p className="muted">
            Because Khipu runs locally first, your local AI memory continues working even if cloud
            sync is temporarily unavailable or if you choose to stop using cloud sync.
          </p>
        </div>
      </section>
    </div>
  );
}
