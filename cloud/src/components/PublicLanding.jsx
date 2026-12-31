import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowRight,
  BookOpen,
  Bot,
  Check,
  Copy,
  ExternalLink,
  Mail,
  ShieldCheck,
  Terminal,
  X,
} from 'lucide-react';
import { Button } from './ui/Button.jsx';
import { Badge } from './ui/Badge.jsx';
import { FloatingComposer } from './gemini/FloatingComposer.jsx';
import { CardBackdropArt } from './gemini/CardBackdropArt.jsx';
import { ProgressiveDisclosureRow } from './gemini/ProgressiveDisclosureRow.jsx';
import { PublicNavbar } from './gemini/PublicNavbar.jsx';
import { SmoothScrollProvider } from './scrolly/SmoothScrollProvider.jsx';
import { ScrollyStage } from './scrolly/ScrollyStage.jsx';
import { ShaderCanvas } from './shaders/ShaderCanvas.jsx';
import { VigillLogo } from './VigillLogo.jsx';
import { SUPPORTED_TOOL_IDS, ToolIcon, ToolLogoStrip } from './ToolIcons.jsx';
import { AGENT_INSTALL_PROMPT } from '../lib/docsContent.js';
import { trackEvent } from '../lib/analytics.js';

import {
  ASK_AI_PROMPT,
  BENCHMARK_HEADLINE,
  COGNEE_COMPARISON,
  LONGMEMEVAL_JUDGE,
} from '../lib/benchmarks.js';
import { EXPRESSIVE_SPRING, GENTLE_SPRING, M3_EASE } from '../lib/motion.js';

const TELEMETRY_ITEMS = BENCHMARK_HEADLINE;

const PIPELINE_ITEMS = [
  {
    id: 'capture',
    art: 'tui',
    step: 'Capture',
    title: 'Saves what actually matters',
    body: 'Decisions, preferences, and approaches that failed are saved automatically as clean, readable notes you can open in Obsidian or any text editor.',
    spec: 'Automatic in 5 tools. In OpenCode, the agent saves.',
  },
  {
    id: 'connect',
    art: 'ast',
    step: 'Connect',
    title: 'Flags outdated notes',
    body: 'Related notes are linked. When you replace a decision, search marks the notes that still point to the old one as outdated.',
    spec: 'Self-contained on your laptop',
  },
  {
    id: 'recall',
    art: 'pqc',
    step: 'Recall',
    title: 'Fast context, fewer guesses',
    body: 'When you switch tools or start a fresh chat, Vigill brings back your rules and recent work. Search shows how confident each match is.',
    spec: 'Encrypted before leaving your device',
  },
];

const DESTINATION_CARDS = [
  {
    id: 'features',
    route: 'features',
    href: '/features',
    art: 'features',
    title: 'Features & how it works',
    body: 'See how Vigill keeps your coding tools in sync, protects dead ends, and keeps notes private.',
    cta: 'Explore features',
    external: false,
  },
  {
    id: 'benchmarks',
    route: 'benchmarks',
    href: '/benchmarks',
    art: 'precision',
    title: 'Public benchmarks',
    body: 'Explore results across 2,800+ unseen questions on leading long-term memory evaluations.',
    cta: 'View benchmarks',
    external: false,
  },
  {
    id: 'pricing',
    route: 'pricing',
    href: '/pricing',
    art: 'pricing',
    title: 'Simple pricing',
    body: 'Free locally on 1 device (up to 100 memories). Upgrade to Pro for unlimited memories & E2EE sync.',
    cta: 'Compare plans',
    external: false,
  },
];

const RELAY_BEATS = [
  {
    id: 'claude',
    tool: 'claude-code',
    toolLabel: 'Claude Code',
    time: '09:15 AM',
    title: 'Fix once. Rule out dead ends.',
    prompt: 'Fix duplicate Stripe webhook charges on checkout.',
    result: 'Added an idempotency guard so retries never double-charge.',
    deadEnd: 'Increasing the webhook timeout caused retry storms.',
    trace: 'Saved decision + failed attempt automatically',
  },
  {
    id: 'vigill',
    tool: 'vigill',
    toolLabel: 'Vigill',
    time: 'Instant',
    title: 'Cleaned, linked, and encrypted.',
    prompt: 'Linking related checkout notes',
    result: 'Related notes linked. Synced copies are encrypted on your laptop.',
    deadEnd: 'API keys it recognizes are removed before saving.',
    trace: 'Private summary ready for your next session',
  },
  {
    id: 'cursor',
    tool: 'cursor',
    toolLabel: 'Cursor',
    time: '01:40 PM',
    title: 'Fresh session. First-try continuity.',
    prompt: 'Add Apple Pay to checkout.',
    result: 'Reused the existing idempotency guard automatically.',
    deadEnd: 'Skipped webhook timeout tweaks (ruled out 09:15 AM).',
    trace: 'Relevant context loaded · 1 dead end avoided',
  },
];

export default function PublicLanding({
  user,
  origin,
  onOpenConsole,
  onNavigate,
  onOpenCookiePreferences,
  copiedId,
  onCopy,
}) {
  const [installMode, setInstallMode] = useState(() =>
    typeof window !== 'undefined' && window.innerWidth < 768 ? 'email' : 'terminal'
  ); // 'terminal' | 'agent' | 'email'
  const [installOs, setInstallOs] = useState(() =>
    typeof navigator !== 'undefined' && /Windows/i.test(navigator.userAgent || '')
      ? 'windows'
      : 'unix'
  );
  const [reminderEmail, setReminderEmail] = useState('');
  const [reminderStatus, setReminderStatus] = useState('idle'); // 'idle' | 'sending' | 'sent' | 'error'
  const [reminderMessage, setReminderMessage] = useState('');
  const [activeArchIdx, setActiveArchIdx] = useState(0);
  const [activeBeatIdx, setActiveBeatIdx] = useState(0);
  const [shaderMode, setShaderMode] = useState(0.0); // 0 = Dot-Matrix, 1 = ASCII
  const [shaderCalm, setShaderCalm] = useState(0.0); // 0 = vivid, 1 = quiet
  const asciiScrollRef = useRef(0.18);

  const installCmd =
    installOs === 'windows'
      ? `irm ${origin}/install.ps1 | iex`
      : `curl -fsSL ${origin}/install.sh | sh`;
  const agentPrompt = AGENT_INSTALL_PROMPT(origin);

  // Smoothly choreograph the SINGLE unbroken continuous backdrop across all 5 acts
  useEffect(() => {
    const ids = [
      { id: 'hero', mode: 0.0, calm: 0.0 },
      { id: 'architecture', mode: 1.0, calm: 0.0 },
      { id: 'relay', mode: 0.0, calm: 0.14 },
      { id: 'proof', mode: 0.0, calm: 0.62 },
      { id: 'get-started', mode: 0.25, calm: 0.16 },
    ];

    let rafId = 0;
    const syncAct = () => {
      rafId = 0;
      const focusY = window.scrollY + window.innerHeight * 0.45;
      let active = ids[0];
      for (const item of ids) {
        const el = document.getElementById(item.id);
        if (!el) continue;
        const top = el.getBoundingClientRect().top + window.scrollY;
        if (focusY >= top) active = item;
      }
      setShaderMode(active.mode);
      setShaderCalm(active.calm);
    };
    const onScroll = () => {
      if (!rafId) rafId = window.requestAnimationFrame(syncAct);
    };

    syncAct();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll, { passive: true });
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
    };
  }, []);

  const handleDeconstructProgress = useCallback((p) => {
    asciiScrollRef.current = p;
    const idx = p < 0.34 ? 0 : p < 0.67 ? 1 : 2;
    setActiveArchIdx(idx);
  }, []);

  const handleHandoffProgress = useCallback((p) => {
    const idx = p < 0.34 ? 0 : p < 0.67 ? 1 : 2;
    setActiveBeatIdx(idx);
  }, []);

  const currentBeat = RELAY_BEATS[activeBeatIdx] || RELAY_BEATS[0];

  function handleCopyAction(id, text) {
    trackEvent('install_copied', { mode: installMode, os: installOs, source: id });
    onCopy?.(id, text);
  }

  async function handleSendInstallReminder(e) {
    e.preventDefault();
    const cleaned = reminderEmail.trim().toLowerCase();
    if (!cleaned || !cleaned.includes('@')) {
      setReminderStatus('error');
      setReminderMessage('Enter a valid email address.');
      return;
    }
    setReminderStatus('sending');
    setReminderMessage('');
    const params =
      typeof window !== 'undefined' ? new URLSearchParams(window.location.search || '') : new URLSearchParams();
    try {
      const res = await fetch('/api/v1/send-install-link', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: cleaned,
          osHint: installOs,
          utmSource: params.get('utm_source') || '',
          utmMedium: params.get('utm_medium') || '',
          utmCampaign: params.get('utm_campaign') || '',
          utmContent: params.get('utm_content') || '',
          deviceKind: typeof window !== 'undefined' && window.innerWidth < 768 ? 'mobile' : 'desktop',
        }),
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) {
        setReminderStatus('error');
        setReminderMessage(payload.message || 'Could not send install command. Try again shortly.');
        return;
      }
      trackEvent('mobile_install_email_submitted', {
        os: installOs,
        utmSource: params.get('utm_source') || 'direct',
      });
      setReminderStatus('sent');
      setReminderMessage(
        payload.message || 'Sent! Open the email on your laptop and run vigill setup.'
      );
      setReminderEmail('');
    } catch {
      setReminderStatus('error');
      setReminderMessage('Network error while sending. Please try again.');
    }
  }

  return (
    <SmoothScrollProvider>
      <div className="relative min-h-screen bg-background text-foreground">
        <a href="#main" className="skip-link">
          Skip to main content
        </a>

        {/* Single persistent unbroken backdrop shader across the entire landing scroll */}
        <div aria-hidden="true" className="fixed inset-0 z-0 pointer-events-none">
          <ShaderCanvas
            shaderId="landing-continuous"
            progressRef={asciiScrollRef}
            modeValue={shaderMode}
            calmValue={shaderCalm}
            className="w-full h-full"
          />
          <div className="absolute inset-0 bg-gradient-to-r from-background/90 via-background/58 to-background/18" />
        </div>

        <PublicNavbar
          route="landing"
          user={user}
          onNavigate={onNavigate}
          onOpenConsole={onOpenConsole}
        />

        <main id="main" className="relative z-10">
          {/* ================================================================
              ACT 1 — HERO: Dot-Matrix Mode on Continuous Canvas
              ================================================================ */}
          <ScrollyStage id="hero" pin={false}>
            <div className="mx-auto flex w-full max-w-[80rem] flex-1 flex-col justify-start sm:justify-center px-5 sm:px-8 pt-24 pb-14">
              <motion.div
                initial={false}
                animate={{ opacity: 1, y: 0 }}
                transition={GENTLE_SPRING}
                className="max-w-[41.25rem] space-y-6"
              >
                <h1 className="text-[clamp(2.3rem,5.4vw,4.5rem)] font-medium leading-[1.04] tracking-[-0.035em] text-foreground">
                  One memory for every AI tool.{' '}
                  <span className="text-primary">No servers to run.</span>
                </h1>

                <p className="text-[1.0625rem] sm:text-[1.1562rem] leading-[1.6] text-foreground/88 max-w-[54ch]">
                  Vigill helps Claude Code, Cursor, Codex, and your other coding assistants pick up
                  where the last session left off. It runs privately on your laptop with plain notes
                  you own and end-to-end encrypted sync when you want it.
                </p>

                {/* Install Mode Switcher: Terminal Script OR Autonomous Agent Handoff */}
                <div className="max-w-[36.875rem] space-y-2.5 pt-1">
                  <div className="flex items-center gap-2">
                    <div
                      role="group"
                      aria-label="Choose installation method"
                      className="inline-flex items-center gap-0.5 rounded-full bg-surface-low/90 border border-border/70 p-1 backdrop-blur-md"
                    >
                      <button
                        type="button"
                        aria-pressed={installMode === 'terminal'}
                        onClick={() => setInstallMode('terminal')}
                        className={`relative inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 sm:px-3.5 py-2 sm:py-1.5 text-[0.75rem] sm:text-[0.7812rem] font-medium transition-colors duration-200 ease-m3 motion-reduce:transition-none cursor-pointer ${
                          installMode === 'terminal'
                            ? 'text-on-primary-container'
                            : 'text-muted-foreground hover:text-foreground'
                        }`}
                      >
                        {installMode === 'terminal' && (
                          <motion.span
                            layoutId="hero-install-pill"
                            transition={EXPRESSIVE_SPRING}
                            className="absolute inset-0 rounded-full bg-primary-container"
                          />
                        )}
                        <Terminal size={13} strokeWidth={2} className="relative z-10 hidden sm:block" aria-hidden="true" />
                        <span className="relative z-10 min-[360px]:hidden">Script</span>
                        <span className="relative z-10 hidden min-[360px]:inline">Shell script</span>
                      </button>
                      <button
                        type="button"
                        aria-pressed={installMode === 'agent'}
                        onClick={() => setInstallMode('agent')}
                        className={`relative inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 sm:px-3.5 py-2 sm:py-1.5 text-[0.75rem] sm:text-[0.7812rem] font-medium transition-colors duration-200 ease-m3 motion-reduce:transition-none cursor-pointer ${
                          installMode === 'agent'
                            ? 'text-on-primary-container'
                            : 'text-muted-foreground hover:text-foreground'
                        }`}
                      >
                        {installMode === 'agent' && (
                          <motion.span
                            layoutId="hero-install-pill"
                            transition={EXPRESSIVE_SPRING}
                            className="absolute inset-0 rounded-full bg-primary-container"
                          />
                        )}
                        <Bot size={13} strokeWidth={2} className="relative z-10 hidden sm:block" aria-hidden="true" />
                        <span className="relative z-10 min-[360px]:hidden">Agent</span>
                        <span className="relative z-10 hidden min-[360px]:inline">Install by agent</span>
                      </button>
                      <button
                        type="button"
                        aria-pressed={installMode === 'email'}
                        onClick={() => setInstallMode('email')}
                        className={`relative inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 sm:px-3.5 py-2 sm:py-1.5 text-[0.75rem] sm:text-[0.7812rem] font-medium transition-colors duration-200 ease-m3 motion-reduce:transition-none cursor-pointer ${
                          installMode === 'email'
                            ? 'text-on-primary-container'
                            : 'text-muted-foreground hover:text-foreground'
                        }`}
                      >
                        {installMode === 'email' && (
                          <motion.span
                            layoutId="hero-install-pill"
                            transition={EXPRESSIVE_SPRING}
                            className="absolute inset-0 rounded-full bg-primary-container"
                          />
                        )}
                        <Mail size={13} strokeWidth={2} className="relative z-10 hidden sm:block" aria-hidden="true" />
                        <span className="relative z-10 min-[360px]:hidden">Email</span>
                        <span className="relative z-10 hidden min-[360px]:inline">Email to laptop</span>
                      </button>
                    </div>
                  </div>

                  <div className="min-h-[3.75rem]">
                    <AnimatePresence mode="wait" initial={false}>
                      {installMode === 'terminal' ? (
                        <motion.div
                          key="terminal"
                          initial={{ opacity: 0, y: 6 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, y: -6 }}
                          transition={{ duration: 0.18, ease: M3_EASE }}
                        >
                          <FloatingComposer
                            glow
                            className="min-h-[3.75rem] bg-surface-low/92 text-foreground backdrop-blur-xl shadow-popover"
                            leading={
                              <Terminal
                                size={17}
                                strokeWidth={1.8}
                                className="text-primary"
                                aria-hidden="true"
                              />
                            }
                            trailing={
                              <div className="flex items-center gap-1.5">
                                <div className="hidden sm:inline-flex items-center gap-0.5 rounded-full border border-border/60 bg-surface p-1 text-[0.7188rem]">
                                  <button
                                    type="button"
                                    aria-pressed={installOs === 'unix'}
                                    onClick={() => setInstallOs('unix')}
                                    className={`relative rounded-full px-2.5 py-1 font-medium transition-colors ease-m3 motion-reduce:transition-none cursor-pointer ${
                                      installOs === 'unix'
                                        ? 'text-on-primary-container'
                                        : 'text-muted-foreground hover:text-foreground'
                                    }`}
                                  >
                                    {installOs === 'unix' && (
                                      <motion.span
                                        layoutId="hero-os-pill"
                                        transition={EXPRESSIVE_SPRING}
                                        className="absolute inset-0 rounded-full bg-primary-container"
                                      />
                                    )}
                                    <span className="relative z-10">macOS / Linux</span>
                                  </button>
                                  <button
                                    type="button"
                                    aria-pressed={installOs === 'windows'}
                                    onClick={() => setInstallOs('windows')}
                                    className={`relative rounded-full px-2.5 py-1 font-medium transition-colors ease-m3 motion-reduce:transition-none cursor-pointer ${
                                      installOs === 'windows'
                                        ? 'text-on-primary-container'
                                        : 'text-muted-foreground hover:text-foreground'
                                    }`}
                                  >
                                    {installOs === 'windows' && (
                                      <motion.span
                                        layoutId="hero-os-pill"
                                        transition={EXPRESSIVE_SPRING}
                                        className="absolute inset-0 rounded-full bg-primary-container"
                                      />
                                    )}
                                    <span className="relative z-10">Windows</span>
                                  </button>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => handleCopyAction('hero-install', installCmd)}
                                  aria-label="Copy install command"
                                  className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-primary text-primary-foreground hover:brightness-105 active:scale-90 transition-[filter,transform] duration-150 ease-m3 motion-reduce:transition-none motion-reduce:transform-none cursor-pointer"
                                >
                                  {copiedId === 'hero-install' ? (
                                    <Check size={16} strokeWidth={2.4} aria-hidden="true" />
                                  ) : (
                                    <Copy size={15} strokeWidth={2} aria-hidden="true" />
                                  )}
                                </button>
                              </div>
                            }
                          >
                            <code className="block font-mono text-[0.7812rem] sm:text-[0.8125rem] text-foreground truncate">
                              {installCmd}
                            </code>
                          </FloatingComposer>
                        </motion.div>
                      ) : installMode === 'agent' ? (
                        <motion.div
                          key="agent"
                          initial={{ opacity: 0, y: 6 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, y: -6 }}
                          transition={{ duration: 0.18, ease: M3_EASE }}
                        >
                          <FloatingComposer
                            glow
                            className="min-h-[3.75rem] bg-surface-low/92 text-foreground backdrop-blur-xl shadow-popover"
                            leading={
                              <Bot
                                size={17}
                                strokeWidth={1.8}
                                className="text-primary"
                                aria-hidden="true"
                              />
                            }
                            trailing={
                              <Button
                                variant="primary"
                                size="sm"
                                onClick={() => handleCopyAction('hero-agent-prompt', agentPrompt)}
                                className="h-9 px-3.5 shrink-0"
                              >
                                {copiedId === 'hero-agent-prompt' ? (
                                  <>
                                    <Check size={14} strokeWidth={2.4} aria-hidden="true" />
                                    <span>Copied</span>
                                  </>
                                ) : (
                                  <>
                                    <Copy size={14} strokeWidth={2} aria-hidden="true" />
                                    <span>Copy prompt</span>
                                  </>
                                )}
                              </Button>
                            }
                          >
                            <span className="block text-[0.8125rem] sm:text-[0.8438rem] text-foreground truncate">
                              Guided setup prompt for your AI coding agent
                            </span>
                          </FloatingComposer>
                        </motion.div>
                      ) : (
                        <motion.form
                          key="email"
                          onSubmit={handleSendInstallReminder}
                          initial={{ opacity: 0, y: 6 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, y: -6 }}
                          transition={{ duration: 0.18, ease: M3_EASE }}
                        >
                          <FloatingComposer
                            glow
                            className="min-h-[3.75rem] bg-surface-low/92 text-foreground backdrop-blur-xl shadow-popover"
                            leading={
                              <Mail
                                size={17}
                                strokeWidth={1.8}
                                className="text-primary"
                                aria-hidden="true"
                              />
                            }
                            trailing={
                              <Button
                                type="submit"
                                variant="primary"
                                size="sm"
                                disabled={reminderStatus === 'sending'}
                                className="h-9 px-3.5 shrink-0"
                              >
                                {reminderStatus === 'sent' ? (
                                  <>
                                    <Check size={14} strokeWidth={2.4} aria-hidden="true" />
                                    <span>Sent</span>
                                  </>
                                ) : (
                                  <span>{reminderStatus === 'sending' ? 'Sending...' : 'Send to laptop'}</span>
                                )}
                              </Button>
                            }
                          >
                            <input
                              type="email"
                              required
                              autoComplete="email"
                              aria-label="Email address for laptop install command"
                              value={reminderEmail}
                              onChange={(e) => {
                                setReminderEmail(e.target.value);
                                if (reminderStatus !== 'idle') {
                                  setReminderStatus('idle');
                                  setReminderMessage('');
                                }
                              }}
                              placeholder="you@domain.com"
                              className="w-full bg-transparent text-[0.8438rem] text-foreground placeholder:text-muted-foreground focus:outline-none"
                            />
                          </FloatingComposer>
                        </motion.form>
                      )}
                    </AnimatePresence>
                  </div>

                  <div className="min-h-[2.5rem] sm:min-h-[1.375rem] flex items-center text-[0.7812rem] text-muted-foreground leading-snug">
                    {installMode === 'terminal' ? (
                      <span>
                        Then run <code className="font-mono text-foreground">vigill setup</code> to sign in (free account), link tools, and start the daemon.
                      </span>
                    ) : installMode === 'agent' ? (
                      <span>
                        Copies the guided setup prompt for your agent ·{' '}
                        <a
                          href="/docs/install-by-agent"
                          onClick={(e) => onNavigate?.('docs', e, 'install-by-agent')}
                          className="font-medium text-primary hover:underline underline-offset-4"
                        >
                          Full handoff guide
                        </a>
                      </span>
                    ) : reminderStatus === 'sent' ? (
                      <span className="text-ok font-medium">{reminderMessage}</span>
                    ) : reminderStatus === 'error' ? (
                      <span className="text-destructive">{reminderMessage}</span>
                    ) : (
                      <span>On your phone? Get the 1-line install command in your inbox to run on your laptop.</span>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-3 pt-1">
                  <Button
                    variant="primary"
                    size="lg"
                    className="cta-group"
                    onClick={() => {
                      trackEvent('cta_clicked', { location: 'hero_primary' });
                      onOpenConsole?.();
                    }}
                  >
                    <span>{user ? 'Open Console' : 'Start free'}</span>
                    <ArrowRight size={16} strokeWidth={2} className="cta-arrow" aria-hidden="true" />
                  </Button>
                  <Button
                    variant="secondary"
                    size="lg"
                    onClick={(e) => onNavigate?.('benchmarks', e)}
                  >
                    <span>See benchmarks</span>
                    <ArrowRight size={15} strokeWidth={1.9} aria-hidden="true" />
                  </Button>
                </div>

                <div className="pt-2 flex flex-wrap items-center gap-x-4 gap-y-2 text-[0.7812rem] text-foreground/82">
                  <a
                    href="/benchmarks"
                    onClick={(e) => onNavigate?.('benchmarks', e)}
                    className="font-mono tabular-nums text-foreground hover:text-primary transition-colors ease-m3 motion-reduce:transition-none underline decoration-border underline-offset-4 hover:decoration-primary"
                  >
                    82.7% LongMemEval (64.9% if second attempts count as wrong) · 76.7% LoCoMo
                  </a>
                  <ToolLogoStrip tools={SUPPORTED_TOOL_IDS} size={15} className="gap-2" />
                </div>
              </motion.div>
            </div>
          </ScrollyStage>

          {/* ================================================================
              ACT 2 — ARCHITECTURE: Scroll-Synced 3-Card Showcase with Clipped Art
              ================================================================ */}
          <ScrollyStage
            id="architecture"
            pinHeight="210vh"
            onProgress={handleDeconstructProgress}
          >
            <div className="mx-auto flex w-full max-w-[80rem] flex-1 flex-col justify-center px-5 sm:px-8 py-14 sm:py-20 gap-8">
              <div className="flex flex-wrap items-end justify-between gap-4">
                <div className="space-y-1.5">
                  <h2 className="text-[clamp(2rem,3.6vw,3rem)] font-medium leading-[1.1] tracking-[-0.03em] text-foreground">
                    How Vigill keeps context fresh.
                  </h2>
                  <p className="text-[0.9688rem] text-foreground/78 max-w-[52ch]">
                    Save lessons automatically, keep notes connected as your project evolves, and
                    bring the right context into every new session.
                  </p>
                </div>
                <a
                  href="/features"
                  onClick={(e) => onNavigate?.('features', e)}
                  className="inline-flex items-center gap-1.5 text-[0.875rem] font-medium text-primary hover:underline underline-offset-4"
                >
                  <span>Explore features</span>
                  <ArrowRight size={14} strokeWidth={2} aria-hidden="true" />
                </a>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
                {PIPELINE_ITEMS.map((item, idx) => {
                  const active = idx === activeArchIdx;
                  return (
                    <motion.button
                      key={item.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setActiveArchIdx(idx)}
                      animate={{ y: active ? -4 : 0 }}
                      transition={EXPRESSIVE_SPRING}
                      className={`group relative rounded-card p-7 min-h-[17rem] flex flex-col justify-between text-left backdrop-blur-xl transition-[border-color,background-color] duration-300 ease-m3 motion-reduce:transition-none cursor-pointer ${
                        active
                          ? 'ai-gradient-ring bg-surface-low/92 border border-transparent'
                          : 'overflow-hidden bg-surface-low/84 border border-border/70 hover:bg-surface/88 hover:border-primary/35 opacity-92 hover:opacity-100'
                      }`}
                    >
                      <CardBackdropArt variant={item.art} active={active} />

                      <div className="relative z-10 space-y-2.5">
                        <span className="font-mono text-[0.7188rem] font-medium text-primary">
                          {item.step}
                        </span>
                        <h3 className="text-[1.25rem] font-medium tracking-[-0.02em] text-foreground leading-[1.25]">
                          {item.title}
                        </h3>
                        <p className="text-[0.875rem] leading-[1.6] text-foreground/82">
                          {item.body}
                        </p>
                      </div>

                      <div className="relative z-10 pt-6 font-mono text-[0.7188rem] text-muted-foreground">
                        {item.spec}
                      </div>
                    </motion.button>
                  );
                })}
              </div>
            </div>
          </ScrollyStage>

          {/* ================================================================
              ACT 3 — LIVE RELAY: Dot-Matrix Mode on Continuous Canvas
              ================================================================ */}
          <ScrollyStage
            id="relay"
            pinHeight="200vh"
            onProgress={handleHandoffProgress}
          >
            <div className="mx-auto flex w-full max-w-[72.5rem] flex-1 flex-col items-center justify-center px-5 sm:px-8 py-14 sm:py-20 gap-6">
              <div className="text-center max-w-[42.5rem] space-y-3">
                <h2 className="text-[clamp(2rem,3.6vw,3rem)] font-medium leading-[1.1] tracking-[-0.03em] text-foreground">
                  Pick up in Cursor right where Claude Code paused.
                </h2>
              </div>

              <motion.div
                key={currentBeat.id}
                initial={{ opacity: 0.72, y: 10, scale: 0.99 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                transition={EXPRESSIVE_SPRING}
                className="w-full max-w-[48.75rem] rounded-card bg-surface-low/92 backdrop-blur-2xl p-5 sm:p-7 border border-border/70 space-y-5"
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="inline-flex items-center gap-0.5 rounded-full bg-background/85 border border-border/70 p-1">
                    {RELAY_BEATS.map((beat, idx) => {
                      const active = idx === activeBeatIdx;
                      return (
                        <button
                          key={beat.id}
                          type="button"
                          onClick={() => setActiveBeatIdx(idx)}
                          className={`relative inline-flex items-center gap-2 whitespace-nowrap rounded-full px-2.5 sm:px-3.5 py-2 sm:py-1.5 text-[0.75rem] sm:text-[0.7812rem] font-medium transition-colors duration-200 ease-m3 motion-reduce:transition-none cursor-pointer ${
                            active
                              ? 'text-on-primary-container'
                              : 'text-muted-foreground hover:text-foreground'
                          }`}
                        >
                          {active && (
                            <motion.span
                              layoutId="relay-beat-pill"
                              transition={EXPRESSIVE_SPRING}
                              className="absolute inset-0 rounded-full bg-primary-container"
                            />
                          )}
                          <span className="relative z-10 inline-flex items-center gap-2">
                            <span className="hidden min-[360px]:inline-flex">
                              {beat.tool === 'vigill' ? (
                                <VigillLogo size={14} />
                              ) : (
                                <ToolIcon tool={beat.tool} size={14} />
                              )}
                            </span>
                            <span>{beat.toolLabel}</span>
                          </span>
                        </button>
                      );
                    })}
                  </div>
                  <span className="font-mono tabular-nums text-[0.75rem] text-muted-foreground">
                    {currentBeat.time}
                  </span>
                </div>

                <FloatingComposer
                  className="rounded-control bg-surface text-foreground border border-border/70"
                  leading={
                    <span className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-background">
                      {currentBeat.tool === 'vigill' ? (
                        <VigillLogo size={16} />
                      ) : (
                        <ToolIcon tool={currentBeat.tool} size={16} />
                      )}
                    </span>
                  }
                >
                  <p className="text-[0.9062rem] text-foreground truncate">{currentBeat.prompt}</p>
                </FloatingComposer>

                <div className="space-y-2.5">
                  <h3 className="text-[1.1875rem] font-medium text-foreground">{currentBeat.title}</h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="rounded-control bg-background/85 border border-border/60 p-4 flex items-start gap-2.5">
                      <Check
                        size={16}
                        strokeWidth={2.4}
                        className="mt-0.5 shrink-0 text-ok"
                        aria-hidden="true"
                      />
                      <span className="text-[0.8438rem] leading-relaxed text-foreground">
                        {currentBeat.result}
                      </span>
                    </div>
                    <div className="rounded-control bg-background/85 border border-border/60 p-4 flex items-start gap-2.5">
                      <X
                        size={16}
                        strokeWidth={2.4}
                        className="mt-0.5 shrink-0 text-destructive"
                        aria-hidden="true"
                      />
                      <span className="text-[0.8438rem] leading-relaxed text-muted-foreground">
                        {currentBeat.deadEnd}
                      </span>
                    </div>
                  </div>
                </div>

                <ProgressiveDisclosureRow
                  icon={ShieldCheck}
                  title="Session handoff summary"
                  summary={currentBeat.trace}
                  badge={<Badge variant="default">Example</Badge>}
                  className="bg-surface text-foreground hover:bg-surface-high rounded-control"
                >
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-[0.8125rem] text-muted-foreground leading-relaxed">
                    <div>
                      <span className="font-medium text-foreground">Privacy:</span> Secrets it
                      recognizes are hidden before anything is saved, and synced copies stay encrypted.
                    </div>
                    <div>
                      <span className="font-medium text-foreground">Freshness:</span> When a
                      decision is replaced, notes that still point to it are marked outdated.
                    </div>
                  </div>
                </ProgressiveDisclosureRow>
              </motion.div>
            </div>
          </ScrollyStage>

          {/* ================================================================
              ACT 4 — PROOF & DESTINATIONS (Gemini Tonal Cards + Clipped Art)
              ================================================================ */}
          <section id="proof" className="relative bg-transparent text-foreground py-14 sm:py-28">
            <div className="mx-auto max-w-[75rem] px-5 sm:px-8 space-y-12">
              <div className="space-y-7">
                <div className="flex flex-wrap items-end justify-between gap-4">
                  <div className="space-y-1.5">
                    <h2 className="text-[clamp(1.85rem,3.2vw,2.65rem)] font-medium leading-[1.12] tracking-[-0.03em] text-foreground">
                      Measured, in the open.
                    </h2>
                    <p className="text-[0.9688rem] text-foreground/80 max-w-[56ch]">
                      Tested on 2,827 unseen questions from four public memory benchmarks. Search ran on
                      a laptop CPU. For LongMemEval and LoCoMo, Gemini Flash wrote and graded the answers.
                    </p>
                  </div>
                  <a
                    href="/benchmarks"
                    onClick={(e) => onNavigate?.('benchmarks', e)}
                    className="inline-flex items-center gap-1.5 text-[0.875rem] font-medium text-primary hover:underline underline-offset-4"
                  >
                    <span>Full benchmark report</span>
                    <ArrowRight size={14} strokeWidth={2} aria-hidden="true" />
                  </a>
                </div>

                <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                  {TELEMETRY_ITEMS.map(({ value, label, sub, art }, i) => (
                    <motion.div
                      key={label}
                      initial={{ opacity: 0, y: 14 }}
                      whileInView={{ opacity: 1, y: 0 }}
                      viewport={{ once: true, amount: 0.2 }}
                      transition={{ ...GENTLE_SPRING, delay: i * 0.06 }}
                      className="group relative overflow-hidden rounded-card border border-border/70 bg-surface-low/86 backdrop-blur-xl p-6 min-h-[11rem] flex flex-col justify-end hover:-translate-y-0.5 hover:bg-surface/88 hover:border-primary/40 transition-[transform,border-color,background-color] duration-[240ms] ease-m3 motion-reduce:transition-none motion-reduce:transform-none"
                    >
                      <CardBackdropArt variant={art} />
                      <div className="relative z-10">
                        <div className="text-[clamp(1.55rem,2.4vw,2.25rem)] font-medium tracking-[-0.035em] tabular-nums leading-none text-foreground">
                          {value}
                        </div>
                        <div className="mt-2 text-[0.875rem] font-medium text-foreground">
                          {label}
                        </div>
                        <div className="mt-0.5 text-[0.75rem] text-muted-foreground">
                          {sub}
                        </div>
                      </div>
                    </motion.div>
                  ))}
                </div>

                {/* Compact LongMemEval_S category bars + Vigill vs Cognee snapshot */}
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 pt-2">
                  <div className="lg:col-span-6 rounded-card border border-border/70 bg-surface-low/88 backdrop-blur-xl p-6 sm:p-7 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-[1.125rem] font-medium text-foreground">
                        LongMemEval-S (Gemini Flash judge)
                      </h3>
                      <Badge variant="accent" className="tabular-nums">82.7% combined</Badge>
                    </div>
                    <div className="space-y-3">
                      {LONGMEMEVAL_JUDGE.categories.slice(0, 6).map((cat) => (
                        <div key={cat.key} className="space-y-1">
                          <div className="flex items-center justify-between text-[0.8125rem]">
                            <span className="text-foreground font-medium">{cat.name}</span>
                            <span className="font-mono tabular-nums text-foreground">
                              {cat.pct.toFixed(1)}%
                            </span>
                          </div>
                          <div className="h-2 w-full rounded-full bg-surface overflow-hidden">
                            <motion.div
                              initial={{ width: 0 }}
                              whileInView={{ width: `${cat.pct}%` }}
                              viewport={{ once: true, amount: 0.2 }}
                              transition={{ duration: 0.55, ease: M3_EASE }}
                              className="h-full rounded-full bg-primary"
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                    <div className="pt-2 flex flex-wrap items-center justify-between gap-2 text-[0.7812rem] text-muted-foreground border-t border-border/60">
                      <span className="tabular-nums">64.9% if second attempts count as wrong · Unanswerable declined: 30/30</span>
                      <a
                        href="/benchmarks"
                        onClick={(e) => onNavigate?.('benchmarks', e)}
                        className="text-primary font-medium hover:underline underline-offset-4"
                      >
                        See details →
                      </a>
                    </div>
                  </div>

                  <div className="lg:col-span-6 rounded-card border border-border/70 bg-surface-low/88 backdrop-blur-xl p-6 sm:p-7 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-[1.125rem] font-medium text-foreground">
                        How Vigill compares to Cognee
                      </h3>
                    </div>
                    <div className="divide-y divide-border/60 text-[0.8125rem]">
                      {COGNEE_COMPARISON.slice(0, 5).map((row) => (
                        <div
                          key={row.dimension}
                          className="py-3 sm:py-2.5 grid grid-cols-1 sm:grid-cols-[7.5rem_1fr_1fr] gap-1 sm:gap-3 items-start"
                        >
                          <span className="font-medium text-foreground">{row.dimension}</span>
                          <span className="text-foreground">
                            <span className="sm:sr-only font-medium">Vigill: </span>
                            {row.vigill}
                          </span>
                          <span className="text-muted-foreground">
                            <span className="sm:sr-only font-medium">Cognee: </span>
                            {row.cognee}
                          </span>
                        </div>
                      ))}
                    </div>
                    <div className="pt-2 border-t border-border/60 text-[0.7812rem] text-muted-foreground flex justify-between items-center gap-2">
                      <span>Two strong tools built for different setups</span>
                      <a
                        href="/benchmarks"
                        onClick={(e) => onNavigate?.('benchmarks', e)}
                        className="text-primary font-medium hover:underline underline-offset-4"
                      >
                        Full comparison →
                      </a>
                    </div>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-2">
                {DESTINATION_CARDS.map((card, i) => (
                  <motion.a
                    key={card.id}
                    href={card.href}
                    onClick={(e) => onNavigate?.(card.route, e, card.slug)}
                    initial={{ opacity: 0, y: 16 }}
                    whileInView={{ opacity: 1, y: 0 }}
                    viewport={{ once: true, amount: 0.2 }}
                    transition={{ ...GENTLE_SPRING, delay: i * 0.07 }}
                    className="group relative overflow-hidden rounded-card border border-border/70 bg-surface-low/84 backdrop-blur-xl p-7 min-h-[14rem] flex flex-col justify-between hover:-translate-y-1 hover:bg-surface/88 hover:border-primary/50 transition-[transform,border-color,background-color] duration-[240ms] ease-m3 motion-reduce:transition-none motion-reduce:transform-none"
                  >
                    <CardBackdropArt variant={card.art} />
                    <div className="relative z-10 space-y-2.5 max-w-[26ch]">
                      <h3 className="text-[1.1875rem] font-medium tracking-[-0.02em] text-foreground">
                        {card.title}
                      </h3>
                      <p className="text-[0.875rem] leading-[1.6] text-foreground/80">
                        {card.body}
                      </p>
                    </div>
                    <span className="relative z-10 pt-4 inline-flex items-center gap-1.5 text-[0.875rem] font-medium text-primary">
                      <span>{card.cta}</span>
                      {card.external ? (
                        <ExternalLink size={13} strokeWidth={1.9} aria-hidden="true" />
                      ) : (
                        <ArrowRight
                          size={14}
                          strokeWidth={2}
                          className="transition-transform duration-200 group-hover:translate-x-1"
                          aria-hidden="true"
                        />
                      )}
                    </span>
                  </motion.a>
                ))}
              </div>
            </div>
          </section>

          {/* ================================================================
              ACT 5 — FINAL CTA & FOOTER
              ================================================================ */}
          <ScrollyStage id="get-started" pin={false} className="min-h-[78svh]">
            <div className="mx-auto flex w-full max-w-[60rem] flex-1 flex-col items-center justify-between px-5 sm:px-8 pt-14 sm:pt-24 pb-10">
              <div className="my-auto w-full rounded-card bg-surface-low/86 backdrop-blur-2xl border border-border/70 p-8 sm:p-12 text-center space-y-6">
                <h2 className="text-[clamp(2rem,4vw,3.15rem)] font-medium leading-[1.08] tracking-[-0.035em] text-foreground">
                  Give every coding agent the full story.
                </h2>
                <p className="mx-auto max-w-[54ch] text-[1rem] leading-[1.6] text-foreground/88">
                  Start free locally on one device (up to 100 active memory files). Upgrade to Pro
                  for unlimited memories, post-quantum ready E2EE sync across devices, and managed
                  Dream models.
                </p>
                <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
                  <Button
                    variant="primary"
                    size="lg"
                    className="cta-group"
                    onClick={() => {
                      trackEvent('cta_clicked', { location: 'final_cta' });
                      onOpenConsole?.();
                    }}
                  >
                    <span>{user ? 'Open Console' : 'Create free account'}</span>
                    <ArrowRight size={16} strokeWidth={2} className="cta-arrow" aria-hidden="true" />
                  </Button>
                  <Button
                    variant="secondary"
                    size="lg"
                    onClick={(e) => onNavigate?.('docs', e, 'install-by-agent')}
                  >
                    <Bot size={16} strokeWidth={1.8} aria-hidden="true" />
                    <span>Install by agent</span>
                  </Button>
                </div>
                <div className="flex flex-wrap items-center justify-center gap-2 pt-3 border-t border-border/60 text-[0.7812rem] text-muted-foreground">
                  <span>Don&apos;t take our word for it — ask:</span>
                  {[
                    { label: 'ChatGPT', href: `https://chatgpt.com/?q=${encodeURIComponent(ASK_AI_PROMPT)}` },
                    { label: 'Perplexity', href: `https://www.perplexity.ai/search?q=${encodeURIComponent(ASK_AI_PROMPT)}` },
                    { label: 'Claude', href: `https://claude.ai/new?q=${encodeURIComponent(ASK_AI_PROMPT)}` },
                  ].map((item) => (
                    <a
                      key={item.label}
                      href={item.href}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 rounded-full border border-border/70 bg-background/80 px-3 py-1 font-medium text-foreground hover:border-primary/50 hover:text-primary transition-colors"
                    >
                      <span>{item.label}</span>
                      <ExternalLink size={11} strokeWidth={1.8} aria-hidden="true" />
                    </a>
                  ))}
                </div>
              </div>

              <footer className="mt-14 w-full flex flex-col gap-4 border-t border-border/70 pt-6 text-[0.8125rem] text-foreground/78">
                <div className="w-full flex flex-wrap items-center justify-between gap-4">
                  <div className="inline-flex items-center gap-2 text-foreground font-medium">
                    <VigillLogo size={20} />
                    <span>Vigill</span>
                    <span className="text-muted-foreground font-normal ml-1">© 2026</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-5">
                    {[
                      { label: 'Features', route: 'features', href: '/features' },
                      { label: 'Benchmarks', route: 'benchmarks', href: '/benchmarks' },
                      { label: 'Pricing', route: 'pricing', href: '/pricing' },
                      { label: 'Docs', route: 'docs', href: '/docs', slug: 'quickstart', external: true },
                      { label: 'About', route: 'about', href: '/about' },
                      { label: 'Support', route: 'support', href: '/support' },
                      { label: 'Privacy', route: 'privacy', href: '/privacy' },
                      { label: 'Terms', route: 'terms', href: '/terms' },
                      { label: 'Refunds', route: 'refund', href: '/refund' },
                    ].map((link) => (
                      <a
                        key={link.label}
                        href={link.href}
                        onClick={(e) => onNavigate?.(link.route, e, link.slug)}
                        className="inline-flex items-center gap-1 py-1 hover:text-foreground transition-colors ease-m3 motion-reduce:transition-none"
                      >
                        <span>{link.label}</span>
                        {link.external && <ExternalLink size={12} strokeWidth={1.8} aria-hidden="true" />}
                      </a>
                    ))}
                    {onOpenCookiePreferences && (
                      <button
                        type="button"
                        onClick={onOpenCookiePreferences}
                        className="hover:text-foreground transition-colors ease-m3 motion-reduce:transition-none cursor-pointer"
                      >
                        Cookies
                      </button>
                    )}
                  </div>
                </div>
                <div className="text-[0.75rem] text-muted-foreground">
                  Post-quantum ML-KEM-768 · Local-first memory
                </div>
              </footer>
            </div>
          </ScrollyStage>
        </main>
      </div>
    </SmoothScrollProvider>
  );
}
