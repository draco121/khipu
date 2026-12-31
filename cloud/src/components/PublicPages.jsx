import React, { useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Check,
  Copy,
  Cpu,
  HardDrive,
  Lock,
  Repeat2,
  Rss,
  Send,
  ShieldCheck,
} from 'lucide-react';
import { Badge } from './ui/Badge.jsx';
import { Button } from './ui/Button.jsx';
import { Field, Input, Select, Textarea } from './ui/Input.jsx';
import { ShaderBanner } from './shaders/ShaderBanner.jsx';
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from './ui/Accordion.jsx';

import { BLOG_POSTS, SITE_ORIGIN, findBlogPost } from '../lib/blogPosts.js';
import { LEGAL } from '../lib/legal.js';

const PRINCIPLES = [
  {
    id: 'rust',
    label: 'Fast and lightweight',
    body: 'Runs quietly on your laptop with no extra database servers to install, update, or pay for.',
    Icon: Cpu,
  },
  {
    id: 'e2ee',
    label: 'Private by default',
    body: 'Detected secrets are hidden before saving. Synced copies are encrypted on your device, with post-quantum ready encryption, before they leave it.',
    Icon: Lock,
  },
  {
    id: 'autonomous',
    label: 'Self-maintaining',
    body: 'Old, unused notes are archived. Notes that point to a replaced decision are marked outdated in search.',
    Icon: ShieldCheck,
  },
  {
    id: 'freedom',
    label: 'Cross-vendor freedom',
    body: 'Your notes live in your home folder, not inside one IDE or model provider. Hop between all six AI coding tools mid-task.',
    Icon: Repeat2,
  },
];

export function AboutPage({ user, onNavigate, ensureSignedIn }) {
  return (
    <div className="bg-background text-foreground">
      <ShaderBanner shaderId="dot-matrix" innerClassName="max-w-[60rem]">
        <div className="space-y-4">
          <h1 className="text-[clamp(2.3rem,4.5vw,3.4rem)] font-medium leading-[1.06] tracking-[-0.03em] text-foreground">
            Your project memory belongs to you.
          </h1>
          <p className="text-[1.0625rem] text-foreground/85 leading-[1.65] max-w-[60ch]">
            Inspired by the Andean <em>khipu</em> (knotted-cord records carried between relay
            runners), Vigill carries your decisions and dead ends between the AI coding tools you use.
          </p>
        </div>
      </ShaderBanner>

      <div className="mx-auto max-w-[60rem] px-5 sm:px-8 pb-24 space-y-12">
        {/* Story */}
        <section className="grid grid-cols-1 md:grid-cols-[12.5rem_1fr] gap-4 md:gap-10 border-t border-border pt-10">
          <h2 className="font-mono text-[0.75rem] font-medium uppercase tracking-[0.06em] text-primary md:pt-1">
            Why we built it
          </h2>
          <div className="space-y-4 text-[0.9688rem] leading-[1.7] text-muted-foreground max-w-[62ch]">
            <p className="text-foreground">
              Modern engineering is multi-model. Developers plan in Claude Code, refactor in Cursor,
              run focused passes in Codex, and explore in Antigravity. Yet every tool wakes up
              amnesiac and repeats the same dead ends.
            </p>
            <p>
              Static markdown rule files rot as code evolves, and vendor-locked memories trap your
              decisions inside one subscription. We built Vigill to keep one set of notes on your
              computer that every tool can read, and to mark the ones that have been replaced.
            </p>
          </div>
        </section>

        {/* Knotted-Cord Engineering Principles */}
        <section className="grid grid-cols-1 md:grid-cols-[12.5rem_1fr] gap-4 md:gap-10 border-t border-border pt-10">
          <h2 className="font-mono text-[0.75rem] font-medium uppercase tracking-[0.06em] text-primary md:pt-1">
            Commitments
          </h2>
          <div className="cord-line space-y-6">
            {PRINCIPLES.map(({ id, label, body, Icon }) => (
              <div key={id} className="relative flex items-start gap-4 pl-1">
                <span className="relative z-10 inline-flex h-[1.375rem] w-[1.375rem] shrink-0 items-center justify-center rounded-full border border-border bg-background mt-1">
                  <span className="h-2 w-2 rounded-full bg-primary" aria-hidden="true" />
                </span>
                <div className="space-y-1">
                  <h3 className="flex items-center gap-2 text-[1.0625rem] font-medium text-foreground">
                    <Icon size={16} strokeWidth={1.8} className="text-muted-foreground" aria-hidden="true" />
                    <span>{label}</span>
                  </h3>
                  <p className="text-[0.9375rem] leading-[1.6] text-muted-foreground max-w-[58ch]">
                    {body}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Operator Transparency */}
        <section className="grid grid-cols-1 md:grid-cols-[12.5rem_1fr] gap-4 md:gap-10 border-t border-border pt-10">
          <h2 className="font-mono text-[0.75rem] font-medium uppercase tracking-[0.06em] text-primary md:pt-1">
            Operator
          </h2>
          <div className="rounded-card border border-border bg-surface-low p-6 flex flex-wrap items-start justify-between gap-6">
            <div className="space-y-1.5">
              <div className="flex items-center gap-2 text-[1rem] font-medium text-foreground">
                <HardDrive size={16} strokeWidth={1.8} className="text-ok" aria-hidden="true" />
                <span>{LEGAL.operator}</span>
              </div>
              <p className="text-[0.875rem] text-muted-foreground">
                Operating from {LEGAL.jurisdiction}. Built local-first so your history stays yours even offline.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              <Button variant="secondary" size="sm" onClick={() => onNavigate?.('benchmarks')}>
                <span>See benchmarks</span>
              </Button>
              <Button variant="ghost" size="sm" onClick={() => onNavigate?.('features')}>
                <span>Explore features</span>
              </Button>
              <Button variant="ghost" size="sm" onClick={() => onNavigate?.('docs', null, 'quickstart')}>
                <BookOpen size={14} strokeWidth={1.8} aria-hidden="true" />
                <span>Docs</span>
              </Button>
            </div>
          </div>
        </section>

        <div className="flex flex-wrap items-center justify-between gap-4 rounded-card border border-primary/30 bg-primary-container/40 p-6 sm:p-8">
          <p className="text-[1.1875rem] font-medium text-foreground">Give every coding agent the full story.</p>
          <Button
            variant="primary"
            size="md"
            onClick={async () => {
              if (user) {
                onNavigate('app-home');
                return;
              }
              const u = await ensureSignedIn();
              if (u) onNavigate('app-home');
            }}
          >
            <span>{user ? 'Open Console' : 'Get started free'}</span>
            <ArrowRight size={15} strokeWidth={2} aria-hidden="true" />
          </Button>
        </div>
      </div>
    </div>
  );
}

export function BlogPage({ slug = null, onNavigate }) {
  const [copiedKey, setCopiedKey] = useState(null);
  const rssUrl = `${SITE_ORIGIN}/rss.xml`;
  const activePost = slug ? findBlogPost(slug) : null;

  function copyValue(key, text) {
    navigator.clipboard?.writeText(text).then(
      () => {
        setCopiedKey(key);
        window.setTimeout(() => setCopiedKey((curr) => (curr === key ? null : curr)), 1800);
      },
      () => {}
    );
  }

  if (activePost) {
    const idx = BLOG_POSTS.findIndex((p) => p.slug === activePost.slug);
    const prevPost = idx > 0 ? BLOG_POSTS[idx - 1] : null;
    const nextPost = idx >= 0 && idx < BLOG_POSTS.length - 1 ? BLOG_POSTS[idx + 1] : null;
    const articleUrl = `${SITE_ORIGIN}/blog/${activePost.slug}`;
    const shareText = encodeURIComponent(activePost.title);
    const shareUrl = encodeURIComponent(articleUrl);

    return (
      <div className="bg-background text-foreground">
        <ShaderBanner shaderId="ascii" innerClassName="max-w-[52rem]">
          <div className="space-y-4">
            <a
              href="/blog"
              onClick={(e) => onNavigate?.('blog', e, null)}
              className="inline-flex items-center gap-1.5 text-[0.8438rem] font-medium text-muted-foreground hover:text-foreground transition-colors duration-200 ease-m3 motion-reduce:transition-none"
            >
              <ArrowLeft size={14} strokeWidth={2} aria-hidden="true" />
              <span>All posts</span>
            </a>
            <div className="flex flex-wrap items-center gap-2.5">
              <Badge variant={activePost.series.startsWith('Building Vigill') ? 'accent' : 'default'}>
                {activePost.series}
              </Badge>
              <span className="font-mono text-[0.75rem] text-muted-foreground tabular-nums">
                {activePost.publishedAt} · {activePost.readTime}
              </span>
            </div>
            <h1 className="text-[clamp(2rem,4vw,2.9rem)] font-medium leading-[1.1] tracking-[-0.03em] text-foreground">
              {activePost.title}
            </h1>
            <p className="text-[1.0312rem] text-foreground/85 leading-[1.6] max-w-[62ch]">
              {activePost.description}
            </p>
          </div>
        </ShaderBanner>

        <article className="mx-auto max-w-[52rem] px-5 sm:px-8 pb-20 space-y-10">
          <div className="space-y-8 max-w-[68ch]">
            {activePost.sections.map((section, sIdx) => (
              <section key={`${activePost.slug}-s-${sIdx}`} className="space-y-4">
                {section.heading && (
                  <h2 className="text-[1.45rem] font-medium tracking-[-0.025em] text-foreground pt-2">
                    {section.heading}
                  </h2>
                )}
                {section.paragraphs.map((p) => (
                  <p key={p} className="text-[1rem] leading-[1.72] text-muted-foreground">
                    {p}
                  </p>
                ))}
                {Array.isArray(section.bullets) && section.bullets.length > 0 && (
                  <ul className="space-y-2.5 pl-5 list-disc text-[0.9688rem] leading-[1.68] text-muted-foreground">
                    {section.bullets.map((item) => (
                      <li key={item}>{item}</li>
                    ))}
                  </ul>
                )}
                {section.code && (
                  <div className="rounded-inner border border-border/70 bg-surface-low p-4 flex items-start justify-between gap-3">
                    <pre className="font-mono text-[0.8125rem] leading-[1.6] text-foreground overflow-x-auto no-scrollbar">
                      <code>{section.code}</code>
                    </pre>
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label="Copy command snippet"
                      onClick={() => copyValue(`code-${sIdx}`, section.code)}
                      className="shrink-0"
                    >
                      {copiedKey === `code-${sIdx}` ? (
                        <Check size={14} className="text-ok" aria-hidden="true" />
                      ) : (
                        <Copy size={14} aria-hidden="true" />
                      )}
                    </Button>
                  </div>
                )}
              </section>
            ))}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 border-t border-border/70 pt-6">
            <div className="flex flex-wrap items-center gap-2">
              {activePost.tags.map((tag) => (
                <Badge key={tag} variant="default">
                  #{tag}
                </Badge>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => copyValue('link', articleUrl)}
              >
                {copiedKey === 'link' ? (
                  <Check size={13} className="text-ok" aria-hidden="true" />
                ) : (
                  <Copy size={13} aria-hidden="true" />
                )}
                <span>{copiedKey === 'link' ? 'Copied' : 'Copy link'}</span>
              </Button>
              <a
                href={`https://x.com/intent/tweet?text=${shareText}&url=${shareUrl}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex h-9 items-center rounded-full bg-surface px-4 text-[0.8125rem] font-medium text-foreground hover:bg-surface-high transition-colors duration-200 ease-m3 motion-reduce:transition-none"
              >
                Share on X
              </a>
              <a
                href={`https://www.linkedin.com/sharing/share-offsite/?url=${shareUrl}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex h-9 items-center rounded-full bg-surface px-4 text-[0.8125rem] font-medium text-foreground hover:bg-surface-high transition-colors duration-200 ease-m3 motion-reduce:transition-none"
              >
                LinkedIn
              </a>
              <a
                href="/rss.xml"
                className="inline-flex h-9 items-center gap-1.5 rounded-full bg-primary-container px-4 text-[0.8125rem] font-medium text-on-primary-container hover:brightness-95 transition-[filter] duration-200 ease-m3 motion-reduce:transition-none"
              >
                <Rss size={13} aria-hidden="true" />
                <span>RSS</span>
              </a>
            </div>
          </div>

          {(prevPost || nextPost) && (
            <nav className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2" aria-label="Adjacent posts">
              {prevPost ? (
                <a
                  href={`/blog/${prevPost.slug}`}
                  onClick={(e) => onNavigate?.('blog', e, prevPost.slug)}
                  className="rounded-card border border-border/70 bg-surface-low p-5 hover:bg-surface transition-colors duration-200 ease-m3 motion-reduce:transition-none"
                >
                  <div className="text-[0.75rem] font-medium text-muted-foreground">Newer post</div>
                  <div className="mt-1.5 text-[0.9688rem] font-medium text-foreground leading-snug">
                    {prevPost.title}
                  </div>
                </a>
              ) : (
                <div />
              )}
              {nextPost && (
                <a
                  href={`/blog/${nextPost.slug}`}
                  onClick={(e) => onNavigate?.('blog', e, nextPost.slug)}
                  className="rounded-card border border-border/70 bg-surface-low p-5 text-right hover:bg-surface transition-colors duration-200 ease-m3 motion-reduce:transition-none"
                >
                  <div className="text-[0.75rem] font-medium text-muted-foreground">Older post</div>
                  <div className="mt-1.5 text-[0.9688rem] font-medium text-foreground leading-snug">
                    {nextPost.title}
                  </div>
                </a>
              )}
            </nav>
          )}

          <section className="rounded-card border border-border/70 bg-surface-low p-6 sm:p-8 flex flex-wrap items-center justify-between gap-5">
            <div className="space-y-1.5 max-w-[46ch]">
              <h2 className="text-[1.25rem] font-medium text-foreground">
                Try one shared memory across your coding tools
              </h2>
              <p className="text-[0.9062rem] text-muted-foreground">
                Starter is free locally on 1 device (up to 100 active memory files). Upgrade to Pro for unlimited memories and E2EE sync.
              </p>
            </div>
            <Button variant="primary" size="md" onClick={() => onNavigate?.('landing')}>
              <span>Get started free</span>
              <ArrowRight size={15} aria-hidden="true" />
            </Button>
          </section>
        </article>
      </div>
    );
  }

  return (
    <div className="bg-background text-foreground">
      <ShaderBanner shaderId="ascii" innerClassName="max-w-[60rem]">
        <div className="space-y-4">
          <h1 className="text-[clamp(2.2rem,4.5vw,3.25rem)] font-medium leading-[1.06] tracking-[-0.03em] text-foreground">
            Blog
          </h1>
          <p className="text-[1.0625rem] text-foreground/85 max-w-[56ch]">
            The journey of building vigill.dev, plus practical notes on cross-tool AI workflows and private memory.
          </p>
        </div>
      </ShaderBanner>

      <div className="mx-auto max-w-[60rem] px-5 sm:px-8 pb-20 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-inner border border-border/70 bg-surface-low px-5 py-3.5">
          <div className="flex items-center gap-2.5 text-[0.875rem] text-foreground">
            <Rss size={16} strokeWidth={1.9} className="text-primary shrink-0" aria-hidden="true" />
            <span>Subscribe via RSS or Atom for newsletter and feed reader updates.</span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <a
              href="/rss.xml"
              className="inline-flex h-8 items-center rounded-full bg-primary-container px-3.5 text-[0.7812rem] font-medium text-on-primary-container hover:brightness-95 transition-[filter] duration-200 ease-m3 motion-reduce:transition-none"
            >
              RSS 2.0
            </a>
            <a
              href="/atom.xml"
              className="inline-flex h-8 items-center rounded-full bg-surface px-3.5 text-[0.7812rem] font-medium text-foreground hover:bg-surface-high transition-colors duration-200 ease-m3 motion-reduce:transition-none"
            >
              Atom
            </a>
            <Button
              variant="secondary"
              size="sm"
              className="h-8 px-3.5 text-[0.7812rem]"
              onClick={() => copyValue('rss', rssUrl)}
            >
              {copiedKey === 'rss' ? (
                <Check size={13} className="text-ok" aria-hidden="true" />
              ) : (
                <Copy size={13} aria-hidden="true" />
              )}
              <span>{copiedKey === 'rss' ? 'Copied' : 'Copy RSS URL'}</span>
            </Button>
          </div>
        </div>

        <div className="space-y-4">
          {BLOG_POSTS.map((post) => (
            <article
              key={post.slug}
              className="rounded-card border border-border/70 bg-surface-low p-6 sm:p-7 hover:bg-surface/70 hover:border-primary/35 transition-[background-color,border-color] duration-200 ease-m3 motion-reduce:transition-none"
            >
              <a
                href={`/blog/${post.slug}`}
                onClick={(e) => onNavigate?.('blog', e, post.slug)}
                className="block space-y-3"
              >
                <div className="flex flex-wrap items-center gap-2.5">
                  <Badge variant={post.series.startsWith('Building Vigill') ? 'accent' : 'default'}>
                    {post.series}
                  </Badge>
                  <span className="font-mono text-[0.75rem] text-muted-foreground tabular-nums">
                    {post.publishedAt} · {post.readTime}
                  </span>
                </div>
                <h2 className="text-[1.3125rem] sm:text-[1.5rem] font-medium tracking-[-0.025em] text-foreground leading-snug">
                  {post.title}
                </h2>
                <p className="text-[0.9375rem] text-muted-foreground leading-[1.65] max-w-[66ch]">
                  {post.description}
                </p>
                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {post.tags.slice(0, 3).map((tag) => (
                      <span
                        key={tag}
                        className="rounded-full bg-surface px-2.5 py-1 text-[0.7188rem] font-medium text-muted-foreground"
                      >
                        #{tag}
                      </span>
                    ))}
                  </div>
                  <span className="inline-flex items-center gap-1.5 text-[0.875rem] font-medium text-primary">
                    <span>Read article</span>
                    <ArrowRight size={14} strokeWidth={2} aria-hidden="true" />
                  </span>
                </div>
              </a>
            </article>
          ))}
        </div>
      </div>
    </div>
  );
}

export function SupportPage({ onNavigate }) {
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
    <div className="bg-background text-foreground">
      <ShaderBanner shaderId="ascii" innerClassName="max-w-[60rem]">
        <div className="space-y-3">
          <h1 className="text-[clamp(2.2rem,4.5vw,3.25rem)] font-medium leading-[1.06] tracking-[-0.03em] text-foreground">
            Support
          </h1>
          <p className="text-[1.0625rem] text-foreground/85">
            Quick answers about setup, privacy, and accounts.
          </p>
        </div>
      </ShaderBanner>

      <div className="mx-auto max-w-[60rem] px-5 sm:px-8 pb-20 space-y-10">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-inner border border-border/70 bg-surface-low px-5 py-4">
        <div className="flex items-center gap-3 text-[0.9062rem] text-foreground">
          <BookOpen size={17} strokeWidth={1.8} className="text-primary shrink-0" aria-hidden="true" />
          <span>Looking for setup guides, CLI reference, or FAQ?</span>
        </div>
        <a
          href="/docs/faq"
          onClick={(e) => onNavigate?.('docs', e, 'faq')}
          className="inline-flex items-center gap-1.5 text-[0.875rem] font-medium text-primary hover:underline underline-offset-4 whitespace-nowrap"
        >
          <span>Open Docs</span>
          <ArrowRight size={14} strokeWidth={2} aria-hidden="true" />
        </a>
      </div>

      <section className="rounded-card bg-surface-low border border-border p-6 sm:p-9 grid grid-cols-1 md:grid-cols-[0.8fr_1.2fr] gap-8 sm:gap-10">
        <div>
          <h2 className="text-[1.5rem] font-medium text-foreground">Send a message</h2>
          <p className="mt-2 text-[0.9375rem] text-muted-foreground leading-relaxed">
            Write here or email{' '}
            <a href={`mailto:${LEGAL.supportEmail}`} className="text-foreground font-medium underline underline-offset-4 hover:text-primary">
              {LEGAL.supportEmail}
            </a>
            .
          </p>
          <dl className="mt-5 pt-4 border-t border-border/60 space-y-2.5 text-[0.8125rem] text-muted-foreground">
            <div>
              <dt className="font-mono text-[0.6875rem] font-medium uppercase text-foreground">Operator</dt>
              <dd>{LEGAL.operator} · {LEGAL.jurisdiction}</dd>
            </div>
            <div>
              <dt className="font-mono text-[0.6875rem] font-medium uppercase text-foreground">Privacy / DPDP / GDPR</dt>
              <dd>
                <a href={`mailto:${LEGAL.privacyEmail}`} className="underline underline-offset-2 text-foreground hover:text-primary">
                  {LEGAL.privacyEmail}
                </a>
              </dd>
            </div>
            <div>
              <dt className="font-mono text-[0.6875rem] font-medium uppercase text-foreground">Billing &amp; Refunds</dt>
              <dd>
                <a href={`mailto:${LEGAL.billingEmail}`} className="underline underline-offset-2 text-foreground hover:text-primary">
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
          {errMsg && <div className="rounded-control border border-destructive/30 bg-destructive-soft px-3.5 py-2.5 text-[0.8438rem] font-medium text-destructive" role="alert">{errMsg}</div>}
          {sentMsg && <div className="rounded-control border border-ok/30 bg-ok-soft px-3.5 py-2.5 text-[0.8438rem] font-medium text-ok" role="status">{sentMsg}</div>}
          <Button type="submit" variant="primary" disabled={sending}>
            <Send size={14} strokeWidth={2} aria-hidden="true" />
            <span>{sending ? 'Sending...' : 'Send message'}</span>
          </Button>
        </form>
      </section>
      </div>
    </div>
  );
}

export function PrivacyPolicyPage() {
  return (
    <div className="bg-background text-foreground">
      <ShaderBanner shaderId="dot-matrix" innerClassName="max-w-[55rem]">
        <h1 className="text-[clamp(2.2rem,4vw,3rem)] font-medium tracking-[-0.03em] text-foreground">
          Privacy Policy
        </h1>
        <p className="mt-2 font-mono text-[0.8125rem] text-foreground/78">
          Effective {LEGAL.policyUpdatedLabel} · Version {LEGAL.policyVersion}
        </p>
      </ShaderBanner>

      <div className="mx-auto max-w-[55rem] px-5 sm:px-8 pb-20">
      <div className="rounded-card bg-surface-low border border-border/70 divide-y divide-border/60">
        <section className="p-7 sm:p-8 space-y-2">
          <h2 className="text-[1.25rem] font-medium text-foreground">
            1. Who operates Vigill (Data Controller / Fiduciary)
          </h2>
          <p className="text-[0.9688rem] font-normal leading-[1.68] text-muted-foreground">
            {LEGAL.operator}, operating from {LEGAL.jurisdiction}. For privacy inquiries, data
            requests, or grievances under India’s DPDP Act or the EU/UK GDPR, email{' '}
            <a href={`mailto:${LEGAL.privacyEmail}`} className="font-medium text-primary hover:underline">
              {LEGAL.privacyEmail}
            </a>
            .
          </p>
        </section>
        <section className="p-7 sm:p-8 space-y-2">
          <h2 className="text-[1.25rem] font-medium text-foreground">
            2. Local-first data vs. cloud metadata
          </h2>
          <p className="text-[0.9688rem] font-normal leading-[1.68] text-muted-foreground">
            Your source code, readable memory ledger, and private cryptographic keys stay on your
            computer. Vigill Cloud stores your account email, display name, linked sign-in providers, consent timestamp/version, device names/public fingerprints,{' '}
            <code className="font-mono text-[0.875rem]">ML-KEM-768</code> /{' '}
            <code className="font-mono text-[0.875rem]">X25519</code> public keys for multi-device
            Account Data Key wrapping, plan tier, aggregate usage counters, and client-side{' '}
            <code className="font-mono text-[0.875rem]">ML-KEM-768 + X25519 + XChaCha20-Poly1305</code>{' '}
            encrypted copies of your notes.
          </p>
          <p className="text-[0.9688rem] font-normal leading-[1.68] text-muted-foreground">
            Notes are encrypted on your device before they are uploaded. When you sign in on a new
            device, it receives your key automatically, so you are trusting our service to list only
            your own devices.
          </p>
          <p className="text-[0.9688rem] font-normal leading-[1.68] text-muted-foreground">
            We also store what you send us directly: the email address you enter to have the install
            command emailed to you, and the name, email, and message you send through our contact
            form. To protect accounts from abuse, we keep IP addresses with rate-limit and sign-in
            records for a short time, and a shortened form in our sign-in activity log for up to{' '}
            {LEGAL.retentionDaysAnalytics} days.
          </p>
        </section>
        <section className="p-7 sm:p-8 space-y-2">
          <h2 className="text-[1.25rem] font-medium text-foreground">
            3. AI data usage &amp; zero foundational-model training
          </h2>
          <p className="text-[0.9688rem] font-normal leading-[1.68] text-muted-foreground">
            We <strong>never</strong> sell your data or train foundational AI models on your code,
            notes, or prompts. Local CLI operations and encrypted sync never send readable text to
            Vigill. If you explicitly opt in to <strong>Managed Cloud Dreaming</strong> (Pro and Plus),
            secret-scrubbed candidate summaries are processed statelessly by Cloudflare Workers AI
            and discarded immediately after generating the consolidation plan. Only token/run counts
            are stored. If you use <strong>BYOK</strong> mode, prompts go directly from your machine
            to the LLM provider you configure under that provider’s terms.
          </p>
        </section>
        <section className="p-7 sm:p-8 space-y-3">
          <h2 className="text-[1.25rem] font-medium text-foreground">
            4. Third-party sub-processors
          </h2>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[32.5rem] text-left border-collapse text-[0.875rem]">
              <thead>
                <tr className="border-b border-border/60 text-[0.75rem] font-medium text-muted-foreground">
                  <th className="py-2 pr-4 font-medium">Provider</th>
                  <th className="py-2 px-4 font-medium">Purpose</th>
                  <th className="py-2 pl-4 font-medium">Data Shared</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60 font-normal text-muted-foreground">
                <tr>
                  <td className="py-2.5 pr-4 font-medium text-foreground">Cloudflare (Workers, D1, R2, AI)</td>
                  <td className="py-2.5 px-4">Edge hosting, database, binary delivery, optional Managed Dream AI</td>
                  <td className="py-2.5 pl-4">Account metadata, ciphertext bundles; stateless scrubbed Dream summaries only when opted in</td>
                </tr>
                <tr>
                  <td className="py-2.5 pr-4 font-medium text-foreground">Resend</td>
                  <td className="py-2.5 px-4">Transactional email &amp; inbound forwarding</td>
                  <td className="py-2.5 pl-4">Recipient email address and message content</td>
                </tr>
                <tr>
                  <td className="py-2.5 pr-4 font-medium text-foreground">{LEGAL.morName}</td>
                  <td className="py-2.5 px-4">Merchant of Record: subscription billing, global VAT/GST tax compliance &amp; invoices</td>
                  <td className="py-2.5 pl-4">Billing email, external user ID, payment method &amp; subscription tier (when upgrading)</td>
                </tr>
                <tr>
                  <td className="py-2.5 pr-4 font-medium text-foreground">BYOK LLM Providers (Optional)</td>
                  <td className="py-2.5 px-4">Direct user-configured consolidation</td>
                  <td className="py-2.5 pl-4">Only if you supply your own API key (never routed through Vigill Cloud)</td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>
        <section className="p-7 sm:p-8 space-y-2">
          <h2 className="text-[1.25rem] font-medium text-foreground">
            5. Retention, security &amp; international transfers
          </h2>
          <p className="text-[0.9688rem] font-normal leading-[1.68] text-muted-foreground">
            Account data and encrypted backups are retained while your account remains active.
            Expired session tokens and rate-limit records are purged automatically every 24 hours;
            anonymized first-party analytics events are deleted after {LEGAL.retentionDaysAnalytics}{' '}
            days. Data may be processed globally on Cloudflare’s edge network using TLS in transit
            and strict access controls. Install-command requests and support messages are kept until
            you ask us to delete them. Deleting your account also deletes install-command requests
            made with the same email address.
          </p>
        </section>
        <section className="p-7 sm:p-8 space-y-2">
          <h2 className="text-[1.25rem] font-medium text-foreground">
            6. Cookies &amp; analytics
          </h2>
          <p className="text-[0.9688rem] font-normal leading-[1.68] text-muted-foreground">
            Vigill uses cookieless first-party product analytics (no cross-site ad pixels, no
            persistent tracking cookies, and no IP addresses stored with analytics events). Session authentication tokens
            are stored strictly in browser storage to keep you signed in. If optional cookie-based
            session recording is enabled in the future, it will only load after explicit opt-in.
          </p>
        </section>
        <section className="p-7 sm:p-8 space-y-2">
          <h2 className="text-[1.25rem] font-medium text-foreground">
            7. Your rights (DPDP &amp; GDPR)
          </h2>
          <p className="text-[0.9688rem] font-normal leading-[1.68] text-muted-foreground">
            You have the right to access, correct, export, and permanently erase your data. You can
            immediately <strong>Export My Data (JSON)</strong> or{' '}
            <strong>Delete Account &amp; All Data</strong> directly in{' '}
            <span className="font-medium text-foreground">Workspace → Settings</span> with zero manual
            approval. Deleting your account does not remove emails or contact messages in our support
            inbox. To have those deleted, or for any other request, email{' '}
            <a href={`mailto:${LEGAL.privacyEmail}`} className="font-medium text-primary hover:underline">
              {LEGAL.privacyEmail}
            </a>
            .
          </p>
        </section>
      </div>
      </div>
    </div>
  );
}

export function TermsPage({ onNavigate }) {
  return (
    <div className="bg-background text-foreground">
      <ShaderBanner shaderId="dot-matrix" innerClassName="max-w-[55rem]">
        <h1 className="text-[clamp(2.2rem,4vw,3rem)] font-medium tracking-[-0.03em] text-foreground">
          Terms of Service
        </h1>
        <p className="mt-2 font-mono text-[0.8125rem] text-foreground/78">
          Effective {LEGAL.policyUpdatedLabel} · Version {LEGAL.policyVersion}
        </p>
      </ShaderBanner>

      <div className="mx-auto max-w-[55rem] px-5 sm:px-8 pb-20">
      <div className="rounded-card bg-surface-low border border-border/70 divide-y divide-border/60">
        <section className="p-7 sm:p-8 space-y-2">
          <h2 className="text-[1.25rem] font-medium text-foreground">
            1. Agreement &amp; operator
          </h2>
          <p className="text-[0.9688rem] font-normal leading-[1.68] text-muted-foreground">
            These Terms govern your use of {LEGAL.operator} ({LEGAL.jurisdiction}) and Vigill Cloud. By creating an account or using Vigill Cloud, you agree to these Terms and our
            Privacy Policy.
          </p>
        </section>
        <section className="p-7 sm:p-8 space-y-2">
          <h2 className="text-[1.25rem] font-medium text-foreground">
            2. You own your work
          </h2>
          <p className="text-[0.9688rem] font-normal leading-[1.68] text-muted-foreground">
            You keep 100% ownership of your code, memory records, and project notes. Vigill claims
            no intellectual property rights over your local or encrypted synced content.
          </p>
        </section>
        <section className="p-7 sm:p-8 space-y-2">
          <h2 className="text-[1.25rem] font-medium text-foreground">
            3. Acceptable use &amp; account security
          </h2>
          <p className="text-[0.9688rem] font-normal leading-[1.68] text-muted-foreground">
            Keep your login and local device keys secure. You may not abuse APIs, attempt to access
            other users’ accounts or vaults, distribute malware, or use the service for unlawful
            activity.
          </p>
        </section>
        <section className="p-7 sm:p-8 space-y-2">
          <h2 className="text-[1.25rem] font-medium text-foreground">
            4. Subscriptions, billing &amp; refunds
          </h2>
          <p className="text-[0.9688rem] font-normal leading-[1.68] text-muted-foreground">
            Paid plans (Pro and Plus) are billed in USD through {LEGAL.morName} (our Merchant of
            Record, handling global VAT/GST tax compliance and invoicing) on a monthly or yearly
            recurring basis and auto-renew until canceled. You can cancel anytime from the
            self-serve Polar.sh billing portal.
            First-time paid subscriptions include a <strong>{LEGAL.refundWindowDays}-day refund
            window</strong>. See our{' '}
            <a
              href="/refund"
              onClick={(e) => onNavigate?.('refund', e)}
              className="font-medium text-primary hover:underline"
            >
              Refund &amp; Cancellation Policy
            </a>{' '}
            for details.
          </p>
        </section>
        <section className="p-7 sm:p-8 space-y-2">
          <h2 className="text-[1.25rem] font-medium text-foreground">
            5. Local-first guarantee
          </h2>
          <p className="text-[0.9688rem] font-normal leading-[1.68] text-muted-foreground">
            Your local Vigill memory keeps working on your device even if cloud sync is offline,
            canceled, or discontinued.
          </p>
        </section>
        <section className="p-7 sm:p-8 space-y-2">
          <h2 className="text-[1.25rem] font-medium text-foreground">
            6. Warranties &amp; limitation of liability
          </h2>
          <p className="text-[0.9688rem] font-normal leading-[1.68] text-muted-foreground">
            Vigill is provided “as is” without warranties of uninterrupted availability. To the
            maximum extent permitted by law, Vigill’s total liability for any claim arising out of
            the service is limited to the fees you paid to Vigill in the 12 months preceding the
            claim (or USD $50 for free-tier accounts).
          </p>
        </section>
        <section className="p-7 sm:p-8 space-y-2">
          <h2 className="text-[1.25rem] font-medium text-foreground">
            7. Termination &amp; governing law
          </h2>
          <p className="text-[0.9688rem] font-normal leading-[1.68] text-muted-foreground">
            You may delete your account anytime in Settings. We may suspend accounts that materially
            violate these Terms or create security risks. These Terms are governed by the laws of{' '}
            {LEGAL.jurisdiction}. Questions:{' '}
            <a href={`mailto:${LEGAL.supportEmail}`} className="font-medium text-primary hover:underline">
              {LEGAL.supportEmail}
            </a>
            .
          </p>
        </section>
      </div>
      </div>
    </div>
  );
}

export function RefundPolicyPage({ onNavigate }) {
  return (
    <div className="bg-background text-foreground">
      <ShaderBanner shaderId="dot-matrix" innerClassName="max-w-[55rem]">
        <h1 className="text-[clamp(2.2rem,4vw,3rem)] font-medium tracking-[-0.03em] text-foreground">
          Refund &amp; Cancellation Policy
        </h1>
        <p className="mt-2 font-mono text-[0.8125rem] text-foreground/78">
          Effective {LEGAL.policyUpdatedLabel} · {LEGAL.refundWindowDays}-Day Money-Back Guarantee
        </p>
      </ShaderBanner>

      <div className="mx-auto max-w-[55rem] px-5 sm:px-8 pb-20">
      <div className="rounded-card bg-surface-low border border-border/70 divide-y divide-border/60">
        <section className="p-7 sm:p-8 space-y-2">
          <h2 className="text-[1.25rem] font-medium text-foreground">
            1. {LEGAL.refundWindowDays}-day refund window
          </h2>
          <p className="text-[0.9688rem] font-normal leading-[1.68] text-muted-foreground">
            First-time Pro and Plus subscriptions (monthly or yearly) are eligible for a{' '}
            <strong>full refund within {LEGAL.refundWindowDays} days</strong> of initial purchase, with no
            complicated forms required. Simply email{' '}
            <a href={`mailto:${LEGAL.billingEmail}`} className="font-medium text-primary hover:underline">
              {LEGAL.billingEmail}
            </a>{' '}
            from your account email address.
          </p>
        </section>
        <section className="p-7 sm:p-8 space-y-2">
          <h2 className="text-[1.25rem] font-medium text-foreground">
            2. How to cancel anytime
          </h2>
          <p className="text-[0.9688rem] font-normal leading-[1.68] text-muted-foreground">
            You can cancel your subscription anytime without emailing support by opening{' '}
            <a
              href="/app/billing"
              onClick={(e) => onNavigate?.('app-billing', e)}
              className="font-medium text-primary hover:underline"
            >
              Billing → Manage subscription
            </a>{' '}
            (powered by Polar.sh). If you prefer, email{' '}
            <a href={`mailto:${LEGAL.billingEmail}`} className="font-medium text-primary hover:underline">
              {LEGAL.billingEmail}
            </a>{' '}
            and we will cancel it within 1 business day.
          </p>
        </section>
        <section className="p-7 sm:p-8 space-y-2">
          <h2 className="text-[1.25rem] font-medium text-foreground">
            3. After cancellation
          </h2>
          <p className="text-[0.9688rem] font-normal leading-[1.68] text-muted-foreground">
            When you cancel, paid features stay active until the end of your current billing cycle.
            Your account then reverts to the Starter plan (1 local device and up to 100 active
            memory files). Because Vigill is local-first, you <strong>never</strong> lose access to
            read or edit your existing local memory history.
          </p>
        </section>
        <section className="p-7 sm:p-8 space-y-2">
          <h2 className="text-[1.25rem] font-medium text-foreground">
            4. Processing time &amp; renewals
          </h2>
          <p className="text-[0.9688rem] font-normal leading-[1.68] text-muted-foreground">
            Approved refunds are returned to your original payment method within 5 to 10 business days
            depending on your bank or card issuer. Renewal charges outside the initial{' '}
            {LEGAL.refundWindowDays}-day window are generally non-refundable once the cycle starts,
            except where required by applicable consumer law or in the case of accidental duplicate
            billing.
          </p>
        </section>
      </div>
      </div>
    </div>
  );
}
