import React, { useEffect, useRef, useState } from 'react';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import {
  ArrowLeftRight,
  ArrowRight,
  Check,
  CheckSquare,
  CircleDollarSign,
  Copy,
  FilePenLine,
  Gauge,
  Laptop,
  Layers,
  Lock,
  ShieldCheck,
  Target,
  Users,
  X,
  Zap,
} from 'lucide-react';
import { Button } from './ui/Button.jsx';
import { Badge } from './ui/Badge.jsx';
import { Tabs, TabsList, TabsTrigger } from './ui/Tabs.jsx';
import { VigillLogo } from './VigillLogo.jsx';
import {
  SUPPORTED_TOOL_IDS,
  ToolIcon,
  ToolLogoStrip,
} from './ToolIcons.jsx';
import BrutalistBackdropWorld from './three/BrutalistBackdropWorld.jsx';
import OnboardingSlideshow from './OnboardingSlideshow.jsx';
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from './ui/Accordion.jsx';
import { trackEvent } from '../lib/analytics.js';
import { LEGAL } from '../lib/legal.js';

const LANDING_FAQ = [
  {
    q: 'Why not just use CLAUDE.md, Cursor Rules, or built-in IDE memory?',
    a: 'Manual rule files drift out of date as code changes, and built-in IDE memory locks your context inside one vendor. Vigill shares one automatically scrubbed, AST-anchored ledger across all six tools and removes deleted symbols automatically.',
  },
  {
    q: 'Does Vigill train AI models on my code or notes?',
    a: 'No. Local use and E2EE sync never send readable text to Vigill. If you opt in to Managed Cloud Dreaming (Pro/Team), secret-scrubbed candidate summaries run statelessly on Cloudflare Workers AI with zero foundational-model training and zero text retention.',
  },
  {
    q: 'Does it work offline without cloud sync?',
    a: 'Yes. Vigill is local-first in pure Rust (~7.4 ms local lookup). Cloud sync is completely optional for linking multiple laptops or sharing verified team vaults.',
  },
  {
    q: 'Can I cancel or get a refund if Pro isn’t right for me?',
    a: `Yes. First-time Pro and Team plans include a ${LEGAL.refundWindowDays}-day no-questions-asked refund window. You can cancel anytime from Billing → Manage subscription or by emailing ${LEGAL.billingEmail}, and your local history always remains yours.`,
  },
  {
    q: 'Do teammates see my messy drafts or uncommitted work?',
    a: 'No. Drafts and dead ends stay isolated on your machine until a verified decision is promoted to a shared X25519-encrypted team vault.',
  },
];

gsap.registerPlugin(ScrollTrigger);

const TELEMETRY_ITEMS = [
  { value: '7.4 ms', label: 'Local lookup', Icon: Zap },
  { value: '227 tok', label: 'Context size', Icon: Layers },
  { value: '95.5%', label: 'Top-5 recall', Icon: Target },
  { value: '$0', label: 'Extra API cost', Icon: CircleDollarSign },
];

const DEMO_BEATS = [
  {
    id: 'claude',
    step: '01',
    time: '09:15 AM',
    tool: 'claude-code',
    toolLabel: 'Claude Code',
    badge: 'accent',
    title: 'Fix once. Rule out dead ends.',
    prompt: 'Fix duplicate Stripe webhook charges on checkout.',
    result: 'Added order_id idempotency guard inside checkout.ts.',
    rejected: 'DEAD END: Increasing webhook timeout caused retry storms.',
    cardBg: 'bg-white',
    align: 'lg:mr-auto',
  },
  {
    id: 'relay',
    step: '02',
    time: '0.4 MS · RELAY',
    tool: 'vigill',
    toolLabel: 'Vigill Relay',
    badge: 'highlight',
    title: 'Anchored to live AST, not line numbers.',
    prompt: 'blake3:9f2a… · checkout.ts (AST valid)',
    result: 'Scrubbed secrets locally. Encrypted via XChaCha20-Poly1305.',
    rejected: 'Survives refactors — deleted symbols archive automatically.',
    cardBg: 'bg-[#ffd600]',
    align: 'lg:mx-auto',
  },
  {
    id: 'cursor',
    step: '03',
    time: '01:40 PM · FRESH SESSION',
    tool: 'cursor',
    toolLabel: 'Cursor',
    badge: 'ok',
    title: '5 words in. First-try success.',
    prompt: 'Add Apple Pay to checkout.',
    result: 'Applied order_id guard automatically. Shared idempotency intact.',
    rejected: 'Skipped webhook timeout changes (ruled out at 09:15 AM).',
    cardBg: 'bg-white',
    align: 'lg:ml-auto',
  },
];

const SCENARIOS = [
  {
    id: 'claude-codex',
    label: 'Claude Code to Codex',
    leftTool: 'claude-code',
    leftLabel: 'Claude Code',
    leftAction: 'SAVED',
    leftPrompt: 'Fix duplicate Stripe webhook charges',
    leftResult: 'Switched to outbox table. Skipped PgBouncer prepared statements.',
    rightTool: 'codex',
    rightLabel: 'OpenAI Codex',
    rightAction: 'RECALLED',
    rightPrompt: 'Add refund handler to payments',
    rightResult: 'Loaded outbox table rule. Built refund handler on first try.',
    relay: '0.4 ms local relay',
  },
  {
    id: 'cursor-antigravity',
    label: 'Cursor to Antigravity',
    leftTool: 'cursor',
    leftLabel: 'Cursor',
    leftAction: 'SAVED',
    leftPrompt: 'Stop auth refresh loops on 401',
    leftResult: 'Added single-flight lock. Never cache 401 responses.',
    rightTool: 'antigravity',
    rightLabel: 'Antigravity',
    rightAction: 'RECALLED',
    rightPrompt: 'Add retry logic to API client',
    rightResult: 'Matched single-flight auth lock on first try.',
    relay: '0.4 ms local relay',
  },
  {
    id: 'laptop-laptop',
    label: 'Laptop to Laptop',
    leftTool: 'laptop',
    leftLabel: 'Work Laptop',
    leftAction: 'WORK LAPTOP — SAVED',
    leftPrompt: 'Debug slow checkout search query',
    leftResult: 'Replaced full-table scan with indexed lookup (840ms → 12ms).',
    rightTool: 'laptop',
    rightLabel: 'Home Laptop',
    rightAction: 'HOME LAPTOP — RECALLED',
    rightPrompt: 'Add filter by customer email',
    rightResult: 'Extended indexed lookup. Query stayed under 15ms.',
    relay: 'XChaCha20-Poly1305',
  },
];

const COMPARISON = {
  without: [
    'Repeat your whole project setup every time you switch tools.',
    'Watch a new assistant retry the exact bug fix that already failed.',
    'Lose yesterday’s context when moving from work laptop to home.',
  ],
  with: [
    'Open any AI tool and it already knows what you built.',
    'Failed tries stay recorded so assistants skip dead ends.',
    'Pick up where you left off on any laptop, privately.',
  ],
};

const SPEED_BENCH = [
  { name: 'Vigill', value: 7.42, label: '7.4 ms', note: 'Local, $0 API cost', primary: true },
  { name: 'Mem0', value: 148, label: '148 ms', note: '20x slower' },
  { name: 'Mem0 Graph', value: 476, label: '476 ms', note: '64x slower' },
  { name: 'Zep / Graphiti', value: 513, label: '513 ms', note: 'up to 69x slower' },
  { name: 'A-Mem', value: 668, label: '668 ms', note: '90x slower' },
  { name: 'LangMem', value: 17990, label: '17,990 ms', note: '2,425x slower' },
];

const CONTEXT_BENCH = [
  { name: 'Vigill', value: 227, label: '227 tokens', note: '98.9% smaller', primary: true },
  { name: 'Mem0', value: 1764, label: '1,764 tokens', note: '7.8x larger' },
  { name: 'A-Mem', value: 2520, label: '2,520 tokens', note: '11x larger' },
  { name: 'Mem0 Graph', value: 3616, label: '3,616 tokens', note: '16x larger' },
  { name: 'OpenAI Memory', value: 4437, label: '4,437 tokens', note: '20x larger' },
  { name: 'Full chat history', value: 26031, label: '26,031 tokens', note: '115x larger' },
];

const RECALL_METRICS = [
  { value: '95.5%', label: 'Found in top 5', sub: 'LongMemEval_S' },
  { value: '98.1%', label: 'Found in top 10', sub: 'LongMemEval_S' },
  { value: '6.4 ms', label: 'Median lookup', sub: '122K token history' },
  { value: '$0', label: 'Extra AI API cost', sub: '100% local search' },
];

const FEATURE_ROWS = [
  { label: 'Runs locally with $0 extra API cost', vals: ['Yes', 'No', 'No', 'No', 'Partial'] },
  { label: 'Works across all major AI coding tools', withTools: true, vals: ['Yes', 'SDK', 'SDK', 'MCP', 'Locked in'] },
  { label: 'Removes stale notes when code changes', vals: ['Yes', 'No', 'No', 'No', 'No'] },
  { label: 'Locked on your laptop before cloud sync', vals: ['Yes', 'No', 'No', 'No', 'No'] },
];

const VAULT_PREVIEW = {
  draft: {
    badge: 'LOCAL ONLY · T2 DRAFT',
    route: '~/.vigill/ledger.jsonl',
    lines: [
      { key: 'title', val: 'Experimenting with batch webhook retries' },
      { key: 'visibility', val: 'Private to this branch & device' },
      { key: 'shared', val: 'No, never pushed to team vault' },
    ],
    footer: 'Stays private on your device until verified by tests and consensus.',
  },
  verified: {
    badge: 'TEAM VAULT · T1 VERIFIED',
    route: 'org/acme-payments · X25519',
    lines: [
      { key: 'title', val: 'Use transactional outbox for Stripe webhooks' },
      { key: 'anchor', val: 'src/webhooks/stripe.rs (AST valid)' },
      { key: 'signals', val: 'PR #142 merged · CI green · 2 harnesses agree' },
    ],
    footer: 'Automatically synced to approved teammates’ AI coding tools.',
  },
};

function logBarPct(value, maxValue) {
  const minLog = Math.log10(1);
  const maxLog = Math.log10(maxValue);
  return Math.max(10, Math.min(100, ((Math.log10(value) - minLog) / (maxLog - minLog)) * 100));
}

export default function PublicLanding({ user, onNavigate, ensureSignedIn, origin }) {
  const [demoBeat, setDemoBeat] = useState(0);
  const [activeScenario, setActiveScenario] = useState('claude-codex');
  const [compareMode, setCompareMode] = useState('with');
  const [benchTab, setBenchTab] = useState('speed');
  const [vaultMode, setVaultMode] = useState('verified');
  const [installOs, setInstallOs] = useState(() =>
    typeof navigator !== 'undefined' && /Windows/i.test(navigator.userAgent || '') ? 'windows' : 'unix'
  );
  const [copiedCmd, setCopiedCmd] = useState(false);
  const [transitionKey, setTransitionKey] = useState(0);
  const [benchReady, setBenchReady] = useState(false);

  const pageRef = useRef(null);
  const masterScrollRef = useRef(0);

  const resolvedOrigin =
    origin || (typeof window !== 'undefined' ? window.location.origin : 'https://vigill.dev');
  const installCommand =
    installOs === 'windows'
      ? `irm ${resolvedOrigin}/install.ps1 | iex`
      : `curl -fsSL ${resolvedOrigin}/install.sh | sh`;

  useEffect(() => {
    if (!copiedCmd) return undefined;
    const t = window.setTimeout(() => setCopiedCmd(false), 1800);
    return () => window.clearTimeout(t);
  }, [copiedCmd]);

  useEffect(() => {
    const prefersReduced = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;

    const updateProgress = () => {
      const maxScroll = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
      masterScrollRef.current = Math.max(0, Math.min(1, window.scrollY / maxScroll));
    };
    updateProgress();
    window.addEventListener('scroll', updateProgress, { passive: true });
    window.addEventListener('resize', updateProgress, { passive: true });

    const ctx = gsap.context(() => {
      DEMO_BEATS.forEach((beat, idx) => {
        const el = pageRef.current?.querySelector(`[data-demo-beat="${beat.id}"]`);
        if (!el) return;
        ScrollTrigger.create({
          trigger: el,
          start: 'top 62%',
          end: 'bottom 38%',
          onEnter: () => setDemoBeat(idx),
          onEnterBack: () => setDemoBeat(idx),
        });
      });

      const handoffCard = pageRef.current?.querySelector('[data-demo-beat="handoff"]');
      if (handoffCard) {
        ScrollTrigger.create({
          trigger: handoffCard,
          start: 'top 65%',
          onEnter: () => setDemoBeat(3),
          onEnterBack: () => setDemoBeat(3),
        });
      }

      const benchEl = document.getElementById('benchmarks');
      if (benchEl) {
        ScrollTrigger.create({
          trigger: benchEl,
          start: 'top 80%',
          once: true,
          onEnter: () => setBenchReady(true),
        });
      }
    }, pageRef);

    if (prefersReduced) setBenchReady(true);

    return () => {
      window.removeEventListener('scroll', updateProgress);
      window.removeEventListener('resize', updateProgress);
      ctx.revert();
    };
  }, []);

  function jumpToBeat(id, idx) {
    setDemoBeat(idx);
    setTransitionKey((k) => k + 1);
    const el = pageRef.current?.querySelector(`[data-demo-beat="${id}"]`);
    if (!el) return;
    const prefersReduced = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
    el.scrollIntoView({ behavior: prefersReduced ? 'auto' : 'smooth', block: 'center' });
  }

  function handleCopyInstall() {
    trackEvent('install_copied', { os: installOs });
    navigator.clipboard?.writeText(installCommand).then(
      () => setCopiedCmd(true),
      () => setCopiedCmd(false)
    );
  }

  function handleScenarioChange(next) {
    setActiveScenario(next);
    setTransitionKey((k) => k + 1);
  }

  async function handleStart() {
    trackEvent('cta_clicked', { location: 'landing', signedIn: Boolean(user) });
    if (user) {
      onNavigate('app-home');
      return;
    }
    await ensureSignedIn();
  }

  const currentScenario = SCENARIOS.find((s) => s.id === activeScenario) || SCENARIOS[0];
  const currentVault = VAULT_PREVIEW[vaultMode];

  return (
    <div ref={pageRef} className="relative bg-transparent text-[#0d0d0d]">
      {/* Continuous bleeding Neo-Brutalist 3D drafting & live demo backdrop */}
      <BrutalistBackdropWorld
        scrollProgressRef={masterScrollRef}
        demoBeat={demoBeat}
        vaultMode={vaultMode}
        handoffPulse={transitionKey}
      />

      {/* =====================================================================
          1. MINIMAL NEO-BRUTALIST HERO
         ===================================================================== */}
      <section
        id="hero"
        aria-label="Hero"
        className="relative z-10 flex min-h-[calc(100vh-68px)] flex-col justify-between"
      >
        <div className="mx-auto flex w-full max-w-[920px] flex-1 flex-col items-center justify-center px-6 py-16 text-center">
          {/* unslop-anything-ignore heavy-weight */}
          <h1
            className="font-display font-black text-[#0d0d0d] tracking-[-0.04em] leading-[0.98]"
            style={{ fontSize: 'clamp(2.75rem, 6.2vw, 5.25rem)' }}
          >
            One memory for all your AI coding tools.
          </h1>

          <p className="mt-6 max-w-[54ch] text-[17px] sm:text-[19px] font-medium leading-[1.55] text-[#242424]">
            Switch freely between your AI coding tools without repeating context or retrying failed
            fixes.
          </p>

          <ToolLogoStrip
            tools={SUPPORTED_TOOL_IDS}
            size={18}
            className="mt-5 justify-center"
            chipClassName="bg-white shadow-[2px_2px_0_#0d0d0d]"
          />

          <div className="mt-9 flex flex-wrap items-center justify-center gap-4">
            <Button variant="primary" size="lg" className="cta-group" onClick={handleStart}>
              <span>{user ? 'Open dashboard' : 'Get started free'}</span>
              <ArrowRight size={17} strokeWidth={2.5} className="cta-arrow" aria-hidden="true" />
            </Button>
            <Button variant="secondary" size="lg" onClick={() => onNavigate('pricing')}>
              <span>See pricing</span>
            </Button>
          </div>
          <p className="mt-3 font-mono text-[12px] font-bold text-[#4f4c45]">
            Free forever locally · No credit card required · 2-device E2EE sync included
          </p>

          {/* Stark inverted CLI install slab with OS switcher */}
          <div className="mt-7 flex w-full max-w-[540px] flex-col items-center gap-2">
            <div
              role="group"
              aria-label="Choose operating system"
              className="inline-flex items-center rounded-[2px] border-2 border-[#0d0d0d] bg-white p-0.5 shadow-[2px_2px_0_#0d0d0d]"
            >
              {[
                { id: 'unix', label: 'macOS / Linux' },
                { id: 'windows', label: 'Windows' },
              ].map((opt) => {
                const active = installOs === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setInstallOs(opt.id)}
                    className={`rounded-[2px] px-2.5 py-1 font-mono text-[11.5px] font-bold transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#0d0d0d] text-[#f4f1ea]'
                        : 'text-[#242424] hover:bg-[#ffd600]'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>

            <div className="flex h-[50px] w-full items-center justify-between gap-2 rounded-[2px] border-2 border-[#0d0d0d] bg-[#111111] pl-3 sm:pl-4 pr-1.5 shadow-[4px_4px_0_#0d0d0d]">
              <div className="relative min-w-0 flex-1">
                <code
                  title={installCommand}
                  className="block w-full overflow-x-auto no-scrollbar whitespace-nowrap pr-6 text-left font-mono text-[12px] sm:text-[13px] font-medium text-[#f4f1ea] select-all"
                >
                  <span className="text-[#ff5a1f] mr-1.5">
                    {installOs === 'windows' ? 'PS>' : '$'}
                  </span>
                  {installCommand}
                </code>
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-y-0 right-0 w-7 bg-gradient-to-l from-[#111111] to-transparent"
                />
              </div>
              <button
                type="button"
                onClick={handleCopyInstall}
                aria-label={copiedCmd ? 'Install command copied' : 'Copy install command'}
                className="inline-flex h-[34px] shrink-0 items-center gap-1.5 rounded-[2px] border-2 border-[#0d0d0d] bg-[#f4f1ea] px-3 text-[12.5px] font-bold text-[#0d0d0d] hover:bg-[#ffd600] transition-colors cursor-pointer"
              >
                {copiedCmd ? (
                  <>
                    <Check size={13} strokeWidth={2.6} className="text-[#12804a]" aria-hidden="true" />
                    <span>Copied</span>
                  </>
                ) : (
                  <>
                    <Copy size={13} strokeWidth={2.3} aria-hidden="true" />
                    <span>Copy</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>

        {/* Crisp bordered spec strip + supported tools */}
        <div className="border-y-2 border-[#0d0d0d] bg-white">
          <div className="mx-auto grid max-w-[1280px] grid-cols-2 lg:grid-cols-4 border-[#0d0d0d]">
            {TELEMETRY_ITEMS.map((item, idx) => {
              const borderClasses = [
                'border-b-2 border-r-2 lg:border-b-0',
                'border-b-2 lg:border-b-0 lg:border-r-2',
                'border-r-2',
                '',
              ][idx] || '';
              const MetricIcon = item.Icon;
              return (
                <div
                  key={item.value}
                  className={`flex flex-col sm:flex-row sm:items-center justify-center gap-1 sm:gap-2.5 px-4 py-4 text-center border-[#0d0d0d] animate-stamp-in ${borderClasses}`}
                  style={{ animationDelay: `${idx * 60}ms` }}
                >
                  <span className="font-mono text-[20px] sm:text-[22px] font-bold text-[#0d0d0d] tabular-nums">
                    {item.value}
                  </span>
                  <span className="inline-flex items-center justify-center gap-1.5 text-[13px] font-semibold text-[#4f4c45] uppercase tracking-[0.04em]">
                    <MetricIcon size={14} strokeWidth={2.2} className="text-[#0d0d0d] shrink-0" aria-hidden="true" />
                    <span>{item.label}</span>
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* Supported tools strip (Icon-Only graphic marks) */}
      <section aria-label="Supported AI tools" className="relative z-10 border-b-2 border-[#0d0d0d] bg-[#e8e3d8] py-4">
        <div className="mx-auto flex max-w-[1280px] flex-wrap items-center justify-between gap-x-8 gap-y-3 px-5 sm:px-8">
          <span className="font-mono text-[12px] font-bold uppercase tracking-[0.08em] text-[#4f4c45]">
            Works across
          </span>
          <ToolLogoStrip
            tools={SUPPORTED_TOOL_IDS}
            size={22}
            className="gap-3"
            chipClassName="bg-white shadow-[2px_2px_0_#0d0d0d] transition-colors"
          />
        </div>
      </section>

      {/* =====================================================================
          2. RECREATED DEMO AS LIVE BACKDROP SCROLLING TRANSITION (NO <video>!)
         ===================================================================== */}
      <section id="demo" aria-label="Scrolling handoff demo" className="relative z-10 py-24 sm:py-32">
        <div className="mx-auto max-w-[1160px] px-5 sm:px-8">
          <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6 mb-14">
            <div className="max-w-[600px]">
              <h2 className="font-display text-[34px] sm:text-[50px] font-black leading-[1.08] tracking-[-0.035em] text-[#0d0d0d]">
                Fix once in{' '}
                <span
                  title="Claude Code"
                  className="inline-flex h-[42px] w-[42px] sm:h-[52px] sm:w-[52px] items-center justify-center rounded-[2px] border-2 border-[#0d0d0d] bg-white align-middle -mt-1.5 shadow-[3px_3px_0_#0d0d0d]"
                >
                  <ToolIcon tool="claude-code" size={28} decorative />
                  <span className="sr-only">Claude Code</span>
                </span>
                . Ship in{' '}
                <span
                  title="Cursor"
                  className="inline-flex h-[42px] w-[42px] sm:h-[52px] sm:w-[52px] items-center justify-center rounded-[2px] border-2 border-[#0d0d0d] bg-white align-middle -mt-1.5 shadow-[3px_3px_0_#0d0d0d]"
                >
                  <ToolIcon tool="cursor" size={28} decorative />
                  <span className="sr-only">Cursor</span>
                </span>
                .
              </h2>
              <p className="mt-4 text-[17px] font-medium leading-[1.55] text-[#242424]">
                Scroll down to watch a real memory travel from a 9:15 AM fix across the Vigill
                relay into a fresh 1:40 PM session, dead end excluded.
              </p>
            </div>

            {/* Interactive beat stepper pills */}
            <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Demo steps">
              {[
                { id: 'claude', step: '01', tool: 'claude-code', title: 'Step 01: Claude Code' },
                { id: 'relay', step: '02', tool: 'vigill', title: 'Step 02: Vigill Relay' },
                { id: 'cursor', step: '03', tool: 'cursor', title: 'Step 03: Cursor' },
                { id: 'handoff', step: '04', label: 'Try it', title: 'Step 04: Interactive handoff' },
              ].map((s, idx) => {
                const active = demoBeat === idx;
                return (
                  <button
                    key={s.id}
                    type="button"
                    title={s.title}
                    aria-label={s.title}
                    onClick={() => jumpToBeat(s.id, idx)}
                    className={`inline-flex items-center gap-1.5 rounded-[2px] border-2 border-[#0d0d0d] px-3 py-1.5 font-mono text-[12px] font-bold transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#0d0d0d] text-[#f4f1ea] shadow-[2px_2px_0_#ff5a1f]'
                        : 'bg-white text-[#0d0d0d] shadow-[2px_2px_0_#0d0d0d] hover:bg-[#ffd600]'
                    }`}
                  >
                    <span>{s.step}</span>
                    {s.tool ? (
                      <ToolIcon tool={s.tool} size={14} inverted={active} decorative />
                    ) : (
                      <>
                        <ArrowLeftRight size={13} strokeWidth={2.4} aria-hidden="true" />
                        <span>{s.label}</span>
                      </>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {/* 3 Sequential Demo Story Slabs bleeding over the 3D relay cord */}
          <div className="space-y-16 sm:space-y-24">
            {DEMO_BEATS.map((beat, idx) => {
              const active = demoBeat === idx;
              return (
                <article
                  key={beat.id}
                  data-demo-beat={beat.id}
                  className={`max-w-[600px] rounded-[2px] border-2 border-[#0d0d0d] p-7 sm:p-9 transition-shadow duration-200 ${beat.cardBg} ${beat.align} ${
                    active ? 'shadow-[8px_8px_0_#0d0d0d]' : 'shadow-[4px_4px_0_#0d0d0d]'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b-2 border-[#0d0d0d]">
                    <Badge
                      key={active ? `${beat.id}-active` : beat.id}
                      variant={beat.badge}
                      className={`inline-flex items-center gap-1.5 ${active ? 'animate-stamp-in' : ''}`}
                    >
                      <ToolIcon tool={beat.tool} size={13} monochrome={beat.tool !== 'vigill'} decorative />
                      <span>{beat.time}</span>
                    </Badge>
                    <span className="font-mono text-[13px] font-bold text-[#0d0d0d]">
                      STEP {beat.step} / 03
                    </span>
                  </div>

                  <h3 className="mt-5 font-display text-[26px] sm:text-[32px] font-black leading-[1.08] tracking-[-0.03em] text-[#0d0d0d]">
                    {beat.title}
                  </h3>

                  <div className="mt-5 rounded-[2px] border-2 border-[#0d0d0d] bg-[#111111] px-4 py-3 font-mono text-[13.5px] font-medium text-[#f4f1ea]">
                    <span className="text-[#ff5a1f] mr-2">&gt;</span>
                    {beat.prompt}
                  </div>

                  <div className="mt-5 space-y-2.5 text-[15.5px] font-semibold text-[#0d0d0d]">
                    <div className="flex items-start gap-2.5">
                      <Check size={18} strokeWidth={2.8} className="mt-0.5 shrink-0 text-[#12804a]" aria-hidden="true" />
                      <span>{beat.result}</span>
                    </div>
                    <div className="flex items-start gap-2.5 text-[#242424]">
                      {idx === 0 ? (
                        <X size={18} strokeWidth={2.8} className="mt-0.5 shrink-0 text-[#c81e1e]" aria-hidden="true" />
                      ) : (
                        <Check size={18} strokeWidth={2.8} className="mt-0.5 shrink-0 text-[#1d4ed8]" aria-hidden="true" />
                      )}
                      <span>{beat.rejected}</span>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>

          {/* Step 04: Interactive Tool-to-Tool Handoff Switcher */}
          <div data-demo-beat="handoff" className="mt-24 pt-12 border-t-2 border-[#0d0d0d] space-y-6">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
              <h3 className="font-display text-[24px] sm:text-[28px] font-black text-[#0d0d0d]">
                Try any handoff path
              </h3>
              <Tabs value={activeScenario} onValueChange={handleScenarioChange}>
                <TabsList variant="pill" className="flex-wrap">
                  {SCENARIOS.map((s) => {
                    const isAct = activeScenario === s.id;
                    return (
                      <TabsTrigger
                        key={s.id}
                        value={s.id}
                        variant="pill"
                        title={s.label}
                        aria-label={s.label}
                        className="inline-flex items-center gap-1.5"
                      >
                        {s.leftTool === 'laptop' ? (
                          <Laptop size={14} strokeWidth={2.2} aria-hidden="true" />
                        ) : (
                          <ToolIcon tool={s.leftTool} size={15} inverted={isAct} decorative />
                        )}
                        <ArrowRight size={12} strokeWidth={2.5} aria-hidden="true" />
                        {s.rightTool === 'laptop' ? (
                          <Laptop size={14} strokeWidth={2.2} aria-hidden="true" />
                        ) : (
                          <ToolIcon tool={s.rightTool} size={15} inverted={isAct} decorative />
                        )}
                      </TabsTrigger>
                    );
                  })}
                </TabsList>
              </Tabs>
            </div>

            <div
              key={`${currentScenario.id}-${transitionKey}`}
              className="grid grid-cols-1 lg:grid-cols-[1fr_170px_1fr] items-stretch gap-5 animate-swap-in"
            >
              <div className="brutal-card-dark flex flex-col">
                <div
                  title={currentScenario.leftLabel}
                  className="flex items-center gap-2 border-b-2 border-[#3a3a3a] bg-[#1c1c1c] px-5 py-3 font-mono text-[12px] font-bold tracking-[0.04em] text-[#ffd600]"
                >
                  {currentScenario.leftTool === 'laptop' ? (
                    <Laptop size={15} strokeWidth={2.2} aria-hidden="true" />
                  ) : (
                    <ToolIcon tool={currentScenario.leftTool} size={15} inverted decorative />
                  )}
                  <span>{currentScenario.leftAction}</span>
                </div>
                <div className="p-5 space-y-3 font-mono text-[13.5px] flex-1 flex flex-col justify-between">
                  <div>
                    <div className="text-[#f4f1ea] font-semibold">
                      <span className="text-[#ff5a1f] mr-2">&gt;</span>
                      {currentScenario.leftPrompt}
                    </div>
                    <p className="mt-3 text-[#d4d0c5] leading-relaxed">{currentScenario.leftResult}</p>
                  </div>
                  <div className="inline-flex items-center gap-2 text-[#34d399] font-bold">
                    <Check size={15} strokeWidth={2.8} aria-hidden="true" />
                    <span>Saved to shared memory</span>
                  </div>
                </div>
              </div>

              <div className="flex flex-col items-center justify-center gap-2 py-2">
                <div className="inline-flex items-center gap-1.5 rounded-[2px] border-2 border-[#0d0d0d] bg-[#ffd600] px-3 py-2 font-mono text-[12px] font-bold text-[#0d0d0d] shadow-[3px_3px_0_#0d0d0d] text-center">
                  <VigillLogo size={14} className="shrink-0 text-[#0d0d0d]" />
                  <span>{currentScenario.relay}</span>
                </div>
              </div>

              <div className="brutal-card-dark flex flex-col">
                <div
                  title={currentScenario.rightLabel}
                  className="flex items-center gap-2 border-b-2 border-[#3a3a3a] bg-[#1c1c1c] px-5 py-3 font-mono text-[12px] font-bold tracking-[0.04em] text-[#34d399]"
                >
                  {currentScenario.rightTool === 'laptop' ? (
                    <Laptop size={15} strokeWidth={2.2} aria-hidden="true" />
                  ) : (
                    <ToolIcon tool={currentScenario.rightTool} size={15} inverted decorative />
                  )}
                  <span>{currentScenario.rightAction}</span>
                </div>
                <div className="p-5 space-y-3 font-mono text-[13.5px] flex-1 flex flex-col justify-between">
                  <div>
                    <div className="text-[#f4f1ea] font-semibold">
                      <span className="text-[#60a5fa] mr-2">&gt;</span>
                      {currentScenario.rightPrompt}
                    </div>
                    <p className="mt-3 text-[#d4d0c5] leading-relaxed">{currentScenario.rightResult}</p>
                  </div>
                  <div className="inline-flex items-center gap-2 text-[#34d399] font-bold">
                    <Check size={15} strokeWidth={2.8} aria-hidden="true" />
                    <span>Applied on first try</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* =====================================================================
          3. SOLO FLOW & ZERO-KNOWLEDGE TEAM VAULTS
         ===================================================================== */}
      <section id="vaults" aria-label="Solo and team workflows" className="relative z-10 border-t-2 border-[#0d0d0d] py-24 sm:py-32">
        <div className="mx-auto max-w-[1160px] px-5 sm:px-8 space-y-16">
          <div className="max-w-[660px] bg-[#f4f1ea] pr-4 py-1">
            <h2 className="font-display text-[34px] sm:text-[48px] font-black leading-[1.04] tracking-[-0.035em] text-[#0d0d0d]">
              Solo flow and shared team vaults.
            </h2>
            <p className="mt-4 text-[17px] font-medium leading-[1.55] text-[#242424]">
              Personal drafts stay isolated on your laptop. Only verified architectural decisions
              enter your team’s encrypted vault.
            </p>
          </div>

          <div className="brutal-card-lg bg-white grid grid-cols-1 lg:grid-cols-2 divide-y-2 lg:divide-y-0 lg:divide-x-2 divide-[#0d0d0d]">
            <div className="p-8 sm:p-10 space-y-5">
              <h3 className="flex items-center gap-3 font-display text-[22px] font-black text-[#0d0d0d]">
                <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-[2px] border-2 border-[#0d0d0d] bg-[#bbf7d0]">
                  <ShieldCheck size={18} strokeWidth={2.4} aria-hidden="true" />
                </span>
                <span>Solo developers</span>
              </h3>
              <ul className="space-y-3 text-[15.5px] font-medium text-[#242424]">
                <li className="flex items-start gap-2.5">
                  <Check size={17} strokeWidth={2.8} className="mt-0.5 shrink-0 text-[#12804a]" aria-hidden="true" />
                  <span>AST-anchored memory across 9 languages removes stale notes automatically.</span>
                </li>
                <li className="flex items-start gap-2.5">
                  <Check size={17} strokeWidth={2.8} className="mt-0.5 shrink-0 text-[#12804a]" aria-hidden="true" />
                  <span>Dead ends stay recorded so assistants stop retrying failed fixes.</span>
                </li>
                <li className="flex items-start gap-2.5">
                  <Check size={17} strokeWidth={2.8} className="mt-0.5 shrink-0 text-[#12804a]" aria-hidden="true" />
                  <span>Encrypted XChaCha20-Poly1305 sync links work and home laptops.</span>
                </li>
              </ul>
            </div>

            <div className="p-8 sm:p-10 space-y-5">
              <h3 className="flex items-center gap-3 font-display text-[22px] font-black text-[#0d0d0d]">
                <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-[2px] border-2 border-[#0d0d0d] bg-[#dbeafe]">
                  <Users size={18} strokeWidth={2.4} aria-hidden="true" />
                </span>
                <span>Engineering teams</span>
              </h3>
              <ul className="space-y-3 text-[15.5px] font-medium text-[#242424]">
                <li className="flex items-start gap-2.5">
                  <Check size={17} strokeWidth={2.8} className="mt-0.5 shrink-0 text-[#1d4ed8]" aria-hidden="true" />
                  <span>Private repository vaults with X25519 RBAC keyrings per teammate.</span>
                </li>
                <li className="flex items-start gap-2.5">
                  <Check size={17} strokeWidth={2.8} className="mt-0.5 shrink-0 text-[#1d4ed8]" aria-hidden="true" />
                  <span>Drafts stay isolated locally; only verified decisions promote upward.</span>
                </li>
                <li className="flex items-start gap-2.5">
                  <Check size={17} strokeWidth={2.8} className="mt-0.5 shrink-0 text-[#1d4ed8]" aria-hidden="true" />
                  <span>GitHub PR merges and CI signals stream into your team vault dashboard.</span>
                </li>
              </ul>
            </div>
          </div>

          {/* Interactive trust-tier routing preview (morphs 3D vault backdrop live!) */}
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-4 bg-[#f4f1ea] py-1">
              <span className="font-display text-[22px] font-black text-[#0d0d0d]">
                Preview memory routing
              </span>
              <Tabs value={vaultMode} onValueChange={setVaultMode}>
                <TabsList variant="pill">
                  <TabsTrigger value="draft" variant="pill" className="inline-flex items-center gap-1.5">
                    <FilePenLine size={14} strokeWidth={2.1} aria-hidden="true" />
                    <span>Personal Draft</span>
                  </TabsTrigger>
                  <TabsTrigger value="verified" variant="pill" className="inline-flex items-center gap-1.5">
                    <ShieldCheck size={14} strokeWidth={2.1} aria-hidden="true" />
                    <span>Verified Decision</span>
                  </TabsTrigger>
                </TabsList>
              </Tabs>
            </div>

            <div key={vaultMode} className="brutal-card-dark animate-swap-in">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b-2 border-[#3a3a3a] bg-[#1c1c1c] px-5 py-3 font-mono text-[12.5px]">
                <span className={vaultMode === 'verified' ? 'text-[#34d399] font-bold' : 'text-[#ffd600] font-bold'}>
                  {currentVault.badge}
                </span>
                <span className="text-[#d4d0c5]">{currentVault.route}</span>
              </div>
              <div className="divide-y-2 divide-[#2a2a2a] px-5">
                {currentVault.lines.map((row) => (
                  <div
                    key={row.key}
                    className="grid grid-cols-1 sm:grid-cols-[120px_1fr] gap-1 sm:gap-4 py-4 font-mono text-[13.5px]"
                  >
                    <span className="text-[#a6a298] font-semibold uppercase">{row.key}</span>
                    <span className="text-[#f4f1ea]">{row.val}</span>
                  </div>
                ))}
              </div>
              <div className="border-t-2 border-[#3a3a3a] bg-[#181818] px-5 py-3 text-[13.5px] font-medium text-[#d4d0c5]">
                {currentVault.footer}
              </div>
            </div>
          </div>

          {/* Minimal Without / With comparison */}
          <div className="grid grid-cols-1 lg:grid-cols-[0.8fr_1.2fr] items-start gap-8 pt-6 border-t-2 border-[#0d0d0d]">
            <div className="bg-[#f4f1ea] pr-3 py-1">
              <h3 className="font-display text-[30px] sm:text-[36px] font-black leading-[1.06] text-[#0d0d0d]">
                Stop repeating yesterday.
              </h3>
              <Tabs value={compareMode} onValueChange={setCompareMode} className="mt-6">
                <TabsList variant="pill">
                  <TabsTrigger value="without" variant="pill">Without Vigill</TabsTrigger>
                  <TabsTrigger value="with" variant="pill">With Vigill</TabsTrigger>
                </TabsList>
              </Tabs>
            </div>

            <div key={compareMode} className="brutal-card divide-y-2 divide-[#0d0d0d] animate-swap-in">
              {COMPARISON[compareMode].map((line) => (
                <div key={line} className="flex items-start gap-3.5 px-6 py-5 text-[16px] font-semibold text-[#0d0d0d]">
                  {compareMode === 'with' ? (
                    <Check size={20} strokeWidth={2.8} className="mt-0.5 shrink-0 text-[#12804a]" aria-hidden="true" />
                  ) : (
                    <X size={20} strokeWidth={2.8} className="mt-0.5 shrink-0 text-[#c81e1e]" aria-hidden="true" />
                  )}
                  <span>{line}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* =====================================================================
          4. VERIFIED BENCHMARKS
         ===================================================================== */}
      <section id="benchmarks" aria-label="Benchmark comparison" className="relative z-10 border-t-2 border-[#0d0d0d] bg-[#e8e3d8] py-24 sm:py-28">
        <div className="mx-auto max-w-[1160px] px-5 sm:px-8 space-y-10">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-6">
            <div className="max-w-[540px]">
              <h2 className="font-display text-[34px] sm:text-[48px] font-black leading-[1.04] tracking-[-0.035em] text-[#0d0d0d]">
                Fast, local, and verified.
              </h2>
              <p className="mt-3 text-[16.5px] font-medium leading-[1.55] text-[#242424]">
                Measured on public LoCoMo and LongMemEval benchmarks against popular memory tools.
              </p>
            </div>

            <Tabs value={benchTab} onValueChange={setBenchTab}>
              <TabsList variant="pill">
                <TabsTrigger value="speed" variant="pill" className="inline-flex items-center gap-1.5">
                  <Gauge size={14} strokeWidth={2.1} aria-hidden="true" />
                  <span>Speed</span>
                </TabsTrigger>
                <TabsTrigger value="context" variant="pill" className="inline-flex items-center gap-1.5">
                  <Layers size={14} strokeWidth={2.1} aria-hidden="true" />
                  <span>Context size</span>
                </TabsTrigger>
                <TabsTrigger value="features" variant="pill" className="inline-flex items-center gap-1.5">
                  <CheckSquare size={14} strokeWidth={2.1} aria-hidden="true" />
                  <span>Features</span>
                </TabsTrigger>
              </TabsList>
            </Tabs>
          </div>

          <div className="brutal-card-lg bg-white p-6 sm:p-8">
            {benchTab === 'speed' && (
              <div key="speed" className="divide-y-2 divide-[#e8e3d8] animate-swap-in">
                {SPEED_BENCH.map((row) => (
                  <div
                    key={row.name}
                    className="grid grid-cols-1 sm:grid-cols-[175px_1fr_115px_145px] items-center gap-x-5 gap-y-2 py-4"
                  >
                    <div className={`inline-flex items-center gap-2 text-[15px] ${row.primary ? 'font-black text-[#0d0d0d]' : 'font-semibold text-[#242424]'}`}>
                      {row.primary && <VigillLogo size={16} className="shrink-0 text-[#0d0d0d]" />}
                      <span>{row.name}</span>
                    </div>
                    <div className="h-4 w-full overflow-hidden rounded-[2px] border-2 border-[#0d0d0d] bg-[#f4f1ea]">
                      <div
                        className={`h-full w-full origin-left transition-transform duration-700 ease-out ${row.primary ? 'bg-[#ff5a1f]' : 'bg-[#b5afa2]'}`}
                        style={{ transform: `scaleX(${benchReady ? logBarPct(row.value, 17990) / 100 : 0})` }}
                      />
                    </div>
                    <div className={`font-mono text-[14px] font-bold tabular-nums sm:text-right ${row.primary ? 'text-[#b83708]' : 'text-[#0d0d0d]'}`}>
                      {row.label}
                    </div>
                    <div className="text-[13px] font-medium text-[#4f4c45] sm:text-right">{row.note}</div>
                  </div>
                ))}
              </div>
            )}

            {benchTab === 'context' && (
              <div key="context" className="divide-y-2 divide-[#e8e3d8] animate-swap-in">
                {CONTEXT_BENCH.map((row) => (
                  <div
                    key={row.name}
                    className="grid grid-cols-1 sm:grid-cols-[175px_1fr_125px_135px] items-center gap-x-5 gap-y-2 py-4"
                  >
                    <div className={`inline-flex items-center gap-2 text-[15px] ${row.primary ? 'font-black text-[#0d0d0d]' : 'font-semibold text-[#242424]'}`}>
                      {row.primary && <VigillLogo size={16} className="shrink-0 text-[#0d0d0d]" />}
                      <span>{row.name}</span>
                    </div>
                    <div className="h-4 w-full overflow-hidden rounded-[2px] border-2 border-[#0d0d0d] bg-[#f4f1ea]">
                      <div
                        className={`h-full w-full origin-left transition-transform duration-700 ease-out ${row.primary ? 'bg-[#ff5a1f]' : 'bg-[#b5afa2]'}`}
                        style={{ transform: `scaleX(${benchReady ? logBarPct(row.value, 26031) / 100 : 0})` }}
                      />
                    </div>
                    <div className={`font-mono text-[14px] font-bold tabular-nums sm:text-right ${row.primary ? 'text-[#b83708]' : 'text-[#0d0d0d]'}`}>
                      {row.label}
                    </div>
                    <div className="text-[13px] font-medium text-[#4f4c45] sm:text-right">{row.note}</div>
                  </div>
                ))}
              </div>
            )}

            {benchTab === 'features' && (
              <div key="features" className="space-y-8 animate-swap-in">
                <div className="grid grid-cols-2 sm:grid-cols-4 border-2 border-[#0d0d0d] divide-y-2 sm:divide-y-0 divide-x-2 divide-[#0d0d0d] bg-[#f4f1ea]">
                  {RECALL_METRICS.map((m) => (
                    <div key={m.label} className="p-5">
                      <div className="font-mono text-[28px] sm:text-[32px] font-bold text-[#0d0d0d] tabular-nums leading-none">
                        {m.value}
                      </div>
                      <div className="mt-2 text-[14px] font-bold text-[#0d0d0d]">{m.label}</div>
                      <div className="mt-0.5 text-[12.5px] font-medium text-[#4f4c45]">{m.sub}</div>
                    </div>
                  ))}
                </div>

                <div className="overflow-x-auto no-scrollbar">
                  <table className="w-full min-w-[620px] text-left border-collapse text-[14.5px]">
                    <thead>
                      <tr className="border-b-2 border-[#0d0d0d] font-mono text-[12.5px] font-bold uppercase text-[#0d0d0d]">
                        <th className="py-3 pr-4">Capability</th>
                        <th className="py-3 px-3 bg-[#ffd600]">
                          <span className="inline-flex items-center gap-1.5">
                            <VigillLogo size={14} className="shrink-0 text-[#0d0d0d]" />
                            <span>Vigill</span>
                          </span>
                        </th>
                        <th className="py-3 px-3">Mem0</th>
                        <th className="py-3 px-3">Zep</th>
                        <th className="py-3 px-3">Supermemory</th>
                        <th className="py-3 pl-3">Built-in IDE</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y-2 divide-[#e8e3d8]">
                      {FEATURE_ROWS.map((row) => (
                        <tr key={row.label}>
                          <td className="py-3.5 pr-4 font-semibold text-[#0d0d0d]">
                            {row.withTools ? (
                              <div className="flex flex-wrap items-center gap-2">
                                <span>Works across</span>
                                <span className="inline-flex items-center gap-1.5">
                                  {SUPPORTED_TOOL_IDS.map((tid) => (
                                    <ToolIcon key={tid} tool={tid} size={14} decorative={false} />
                                  ))}
                                </span>
                              </div>
                            ) : (
                              row.label
                            )}
                          </td>
                          {row.vals.map((val, i) => (
                            <td
                              key={`${row.label}-${i}`}
                              className={`py-3.5 ${i === row.vals.length - 1 ? 'pl-3' : 'px-3'} text-[14px] ${
                                i === 0
                                  ? 'font-black text-[#0a5c34] bg-[#ffd600]/35'
                                  : val === 'No'
                                    ? 'text-[#4f4c45]'
                                    : 'font-semibold text-[#242424]'
                              }`}
                            >
                              {val}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>

          <p className="max-w-[78ch] text-[13.5px] font-medium leading-relaxed text-[#4f4c45]">
            Competitor latency and token numbers come from published LoCoMo evaluations
            (arXiv:2504.19413). Vigill numbers measure local retrieval on LoCoMo (1,536 questions)
            and LongMemEval_S (470 questions) with zero external AI API calls.
          </p>
        </div>
      </section>

      {/* =====================================================================
          5. INTERACTIVE ONBOARDING SLIDESHOW
         ===================================================================== */}
      <OnboardingSlideshow
        user={user}
        onStart={handleStart}
        onNavigate={onNavigate}
        onInteract={() => setTransitionKey((k) => k + 1)}
        installCommand={installCommand}
        installOs={installOs}
        onChangeInstallOs={setInstallOs}
      />

      {/* =====================================================================
          5B. CREDIBILITY & OBJECTION-HANDLING FAQ
         ===================================================================== */}
      <section id="faq" aria-label="Frequently asked questions" className="relative z-10 border-t-2 border-[#0d0d0d] bg-white py-20 sm:py-24">
        <div className="mx-auto max-w-[1160px] px-5 sm:px-8 grid grid-cols-1 lg:grid-cols-[0.8fr_1.2fr] gap-10 lg:gap-14 items-start">
          <div className="space-y-4">
            <span className="inline-flex items-center gap-1.5 rounded-[2px] border-2 border-[#0d0d0d] bg-[#bbf7d0] px-2.5 py-1 font-mono text-[11.5px] font-bold uppercase text-[#0d0d0d] shadow-[2px_2px_0_#0d0d0d]">
              <ShieldCheck size={13} strokeWidth={2.3} aria-hidden="true" />
              <span>Built in public · Local-first Rust</span>
            </span>
            <h2 className="font-display text-[32px] sm:text-[42px] font-black leading-[1.05] tracking-[-0.035em] text-[#0d0d0d]">
              Straight answers before you install.
            </h2>
            <p className="text-[16px] font-medium leading-[1.55] text-[#242424] max-w-[38ch]">
              Zero unsafe Rust, deterministic AST drift checks, and end-to-end encrypted sync built
              for daily cross-tool engineering.
            </p>
            <div className="pt-2 flex flex-wrap gap-3 font-mono text-[12px] font-bold">
              <a
                href="/privacy"
                onClick={(e) => {
                  e.preventDefault();
                  onNavigate('privacy');
                }}
                className="underline underline-offset-4 text-[#0d0d0d] hover:text-[#b83708]"
              >
                Privacy &amp; AI notice
              </a>
              <span className="text-[#a6a298]">·</span>
              <a
                href="/refund"
                onClick={(e) => {
                  e.preventDefault();
                  onNavigate('refund');
                }}
                className="underline underline-offset-4 text-[#0d0d0d] hover:text-[#b83708]"
              >
                {LEGAL.refundWindowDays}-day refund policy
              </a>
            </div>
          </div>

          <Accordion type="single" collapsible defaultValue="landing-faq-0" className="brutal-card bg-[#f4f1ea] divide-y-2 divide-[#0d0d0d] px-6 sm:px-7">
            {LANDING_FAQ.map((item, idx) => (
              <AccordionItem key={item.q} value={`landing-faq-${idx}`} className="border-b-0">
                <AccordionTrigger className="font-bold text-[15.5px] text-[#0d0d0d] text-left">
                  {item.q}
                </AccordionTrigger>
                <AccordionContent className="text-[15px] font-medium text-[#242424] leading-[1.6]">
                  {item.a}
                </AccordionContent>
              </AccordionItem>
            ))}
          </Accordion>
        </div>
      </section>

      {/* =====================================================================
          6. BOLD MINIMAL CLOSING SLAB
         ===================================================================== */}
      <section id="close" className="relative z-10 border-t-2 border-[#0d0d0d] py-14 sm:py-16">
        <div className="mx-auto max-w-[1160px] px-5 sm:px-8">
          <div className="brutal-card-lg bg-[#ffd600] p-8 sm:p-14 flex flex-col md:flex-row md:items-end justify-between gap-8">
            <div className="max-w-[560px]">
              <span className="inline-flex h-11 w-11 items-center justify-center rounded-[2px] border-2 border-[#0d0d0d] bg-white mb-5 shadow-[3px_3px_0_#0d0d0d]">
                <Lock size={20} strokeWidth={2.4} className="text-[#0d0d0d]" aria-hidden="true" />
              </span>
              <h2 className="font-display text-[34px] sm:text-[48px] font-black leading-[1.03] tracking-[-0.035em] text-[#0d0d0d]">
                Private on your machine.
              </h2>
              <p className="mt-4 text-[17px] font-semibold leading-[1.5] text-[#242424]">
                Your code and notes are locked on your laptop before they sync. Local use is free
                forever.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3 shrink-0">
              <Button variant="dark" size="lg" className="cta-group" onClick={handleStart}>
                <span>{user ? 'Open dashboard' : 'Get started free'}</span>
                <ArrowRight size={17} strokeWidth={2.5} className="cta-arrow" aria-hidden="true" />
              </Button>
              <Button variant="secondary" size="lg" onClick={() => onNavigate('pricing')}>
                <span>See pricing</span>
              </Button>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
