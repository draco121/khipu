import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowRight,
  BookOpen,
  Bot,
  Check,
  Copy,
  ExternalLink,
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

const GENTLE_SPRING = { type: 'spring', stiffness: 220, damping: 28, mass: 1.0 };
const EXPRESSIVE_SPRING = { type: 'spring', stiffness: 380, damping: 30, mass: 0.9 };

const TELEMETRY_ITEMS = [
  { value: '7.4 ms', label: 'Local hybrid recall', art: 'speed' },
  { value: 'ML-KEM-768', label: 'Post-quantum encryption', art: 'pqc' },
  { value: '95.5%', label: 'Top-5 recall accuracy', art: 'precision' },
  { value: '$0', label: 'Local forever', art: 'local' },
];

const ARCHITECTURE_ITEMS = [
  {
    id: 'pqc',
    art: 'pqc',
    step: 'Post-Quantum',
    title: 'Encrypted at rest and in transit',
    body: 'Every machine generates an ML-KEM-768 and X25519 keypair locally to wrap your single Account Data Key. No approval codes, no server plaintext.',
    spec: 'NIST FIPS 203 · XChaCha20-Poly1305',
  },
  {
    id: 'ast',
    art: 'ast',
    step: 'AST Anti-Rot',
    title: 'Verified against your live AST',
    body: 'Code memories anchor to normalized Tree-sitter subtree hashes across 9 languages. Line shifts stay valid; deleted symbols archive automatically.',
    spec: 'Under 5 ms local verification',
  },
  {
    id: 'tui',
    art: 'tui',
    step: 'Interactive CLI',
    title: 'Interactive semi-TUI deck',
    body: 'Run bare vigill for the inline semi-TUI deck (/map, /find, /sync, /dream), backed by plain Markdown + YAML files in ~/.vigill/brain/.',
    spec: 'Zero human review queues',
  },
];

const DESTINATION_CARDS = [
  {
    id: 'features',
    route: 'features',
    href: '/features',
    art: 'features',
    title: 'Features & capabilities',
    body: 'Explore atomic file brain, JIT progressive recall, post-quantum ADK sync, and dead-end guards.',
    cta: 'View features',
    external: false,
  },
  {
    id: 'docs',
    route: 'docs',
    href: '/docs/quickstart',
    slug: 'quickstart',
    art: 'docs',
    title: 'CLI & Cloud wikis',
    body: 'Quickstart, semi-TUI CLI reference, file-brain layout, MCP tools, and FAQ.',
    cta: 'Open Docs',
    external: true,
  },
  {
    id: 'pricing',
    route: 'pricing',
    href: '/pricing',
    art: 'pricing',
    title: 'Simple pricing',
    body: '2 active devices free with single-account E2EE sync. Upgrade for more devices & teams.',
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
    result: 'Added order_id idempotency guard inside checkout.ts.',
    deadEnd: 'Increasing webhook timeout caused retry storms.',
    trace: 'vigill_remember (T1 verified, blake3:9f2a…)',
  },
  {
    id: 'vigill',
    tool: 'vigill',
    toolLabel: 'Vigill Relay',
    time: '0.4 ms',
    title: 'Scrubbed, AST-anchored, PQC-sealed.',
    prompt: 'checkout.ts::handleWebhook (AST valid)',
    result: 'Secrets redacted before save. Wrapped with ML-KEM-768 + Account Data Key.',
    deadEnd: 'Deleted symbols automatically archive on next sync.',
    trace: 'vigill_brief (227 tokens, ML-KEM-768, AST green)',
  },
  {
    id: 'cursor',
    tool: 'cursor',
    toolLabel: 'Cursor',
    time: '01:40 PM',
    title: 'Fresh session. First-try continuity.',
    prompt: 'Add Apple Pay to checkout.',
    result: 'Applied existing order_id guard automatically.',
    deadEnd: 'Skipped webhook timeout tweaks (ruled out 09:15 AM).',
    trace: 'vigill_recall (7.4 ms, 1 dead end avoided)',
  },
];

export default function PublicLanding({
  user,
  origin,
  onOpenConsole,
  onNavigate,
  copiedId,
  onCopy,
}) {
  const [installMode, setInstallMode] = useState('terminal'); // 'terminal' | 'agent'
  const [installOs, setInstallOs] = useState(() =>
    typeof navigator !== 'undefined' && /Windows/i.test(navigator.userAgent || '')
      ? 'windows'
      : 'unix'
  );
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
            <div className="mx-auto flex h-full max-w-[80rem] flex-col justify-center px-5 sm:px-8 pt-20 pb-14">
              <motion.div
                initial={{ opacity: 0, y: 18 }}
                animate={{ opacity: 1, y: 0 }}
                transition={GENTLE_SPRING}
                className="max-w-[41.25rem] space-y-6"
              >
                <h1 className="text-[clamp(2.65rem,5.4vw,4.5rem)] font-medium leading-[1.04] tracking-[-0.035em] text-foreground">
                  One memory for{' '}
                  <span className="text-primary">every AI agent</span> you code with.
                </h1>

                <p className="text-[1.0625rem] sm:text-[1.1562rem] leading-[1.6] text-foreground/88 max-w-[54ch]">
                  Works with any AI coding agent on any machine: local laptops, SSH boxes, or cloud
                  workspaces. Pure Rust, anchored to your live AST, and sealed with post-quantum{' '}
                  <span className="font-mono text-[0.92em] text-foreground">ML-KEM-768</span>{' '}
                  encryption at rest and in transit.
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
                        className={`relative inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-[0.7812rem] font-medium transition-colors duration-200 cursor-pointer ${
                          installMode === 'terminal'
                            ? 'text-on-primary-container'
                            : 'text-muted-foreground hover:text-foreground'
                        }`}
                      >
                        {installMode === 'terminal' && (
                          <motion.span
                            layoutId="hero-install-pill"
                            transition={EXPRESSIVE_SPRING}
                            className="absolute inset-0 rounded-full bg-primary-container shadow-xs"
                          />
                        )}
                        <Terminal size={13} strokeWidth={2} className="relative z-10" aria-hidden="true" />
                        <span className="relative z-10">Shell script</span>
                      </button>
                      <button
                        type="button"
                        aria-pressed={installMode === 'agent'}
                        onClick={() => setInstallMode('agent')}
                        className={`relative inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-[0.7812rem] font-medium transition-colors duration-200 cursor-pointer ${
                          installMode === 'agent'
                            ? 'text-on-primary-container'
                            : 'text-muted-foreground hover:text-foreground'
                        }`}
                      >
                        {installMode === 'agent' && (
                          <motion.span
                            layoutId="hero-install-pill"
                            transition={EXPRESSIVE_SPRING}
                            className="absolute inset-0 rounded-full bg-primary-container shadow-xs"
                          />
                        )}
                        <Bot size={13} strokeWidth={2} className="relative z-10" aria-hidden="true" />
                        <span className="relative z-10">Install by agent</span>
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
                          transition={{ duration: 0.18, ease: [0.2, 0, 0, 1] }}
                        >
                          <FloatingComposer
                            glow
                            className="min-h-[3.75rem] bg-surface-low/92 text-foreground backdrop-blur-xl shadow-xl"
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
                                    className={`relative rounded-full px-2.5 py-1 font-medium transition-colors cursor-pointer ${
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
                                    className={`relative rounded-full px-2.5 py-1 font-medium transition-colors cursor-pointer ${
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
                                  className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-primary text-primary-foreground hover:brightness-105 active:scale-90 transition-[filter,transform] duration-150 cursor-pointer"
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
                      ) : (
                        <motion.div
                          key="agent"
                          initial={{ opacity: 0, y: 6 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, y: -6 }}
                          transition={{ duration: 0.18, ease: [0.2, 0, 0, 1] }}
                        >
                          <FloatingComposer
                            glow
                            className="min-h-[3.75rem] bg-surface-low/92 text-foreground backdrop-blur-xl shadow-xl"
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
                      )}
                    </AnimatePresence>
                  </div>

                  <div className="min-h-[2.5rem] sm:min-h-[1.375rem] flex items-center text-[0.7812rem] text-muted-foreground leading-snug">
                    {installMode === 'terminal' ? (
                      <span>
                        Then run <code className="font-mono text-foreground">vigill setup</code> to link tools, start the daemon, and enable sync.
                      </span>
                    ) : (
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
                    onClick={(e) => onNavigate?.('docs', e, 'quickstart')}
                  >
                    <BookOpen size={16} strokeWidth={1.8} aria-hidden="true" />
                    <span>Read docs</span>
                  </Button>
                </div>

                <div className="pt-2 flex flex-wrap items-center gap-3 text-[0.7812rem] text-foreground/80">
                  <span>Works with any MCP-compatible agent on macOS, Linux, and Windows</span>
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
            <div className="mx-auto flex h-full w-full max-w-[80rem] flex-col justify-center px-5 sm:px-8 py-20 gap-8">
              <div className="flex flex-wrap items-end justify-between gap-4">
                <h2 className="text-[clamp(2rem,3.6vw,3rem)] font-medium leading-[1.1] tracking-[-0.03em] text-foreground">
                  Built so context never rots.
                </h2>
                <a
                  href="/features"
                  onClick={(e) => onNavigate?.('features', e)}
                  className="inline-flex items-center gap-1.5 text-[0.875rem] font-medium text-primary hover:underline underline-offset-4"
                >
                  <span>Explore all features</span>
                  <ArrowRight size={14} strokeWidth={2} aria-hidden="true" />
                </a>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
                {ARCHITECTURE_ITEMS.map((item, idx) => {
                  const active = idx === activeArchIdx;
                  return (
                    <motion.button
                      key={item.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setActiveArchIdx(idx)}
                      animate={{ y: active ? -4 : 0 }}
                      transition={EXPRESSIVE_SPRING}
                      className={`group relative overflow-hidden rounded-[24px] p-7 min-h-[17.5rem] flex flex-col justify-between text-left backdrop-blur-xl transition-[border-color,background-color,box-shadow] duration-300 cursor-pointer ${
                        active
                          ? 'bg-surface-low/92 border border-primary/50 shadow-xl'
                          : 'bg-surface-low/84 border border-border/70 hover:border-primary/35 hover:shadow-lg opacity-90 hover:opacity-100'
                      }`}
                    >
                      <CardBackdropArt variant={item.art} active={active} />
                      {active && (
                        <span
                          aria-hidden="true"
                          className="absolute inset-x-0 top-0 h-[2px] z-20"
                          style={{ background: 'var(--ai-gradient)' }}
                        />
                      )}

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

                      <div className="relative z-10 pt-5 font-mono text-[0.7188rem] text-muted-foreground">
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
            <div className="mx-auto flex h-full max-w-[72.5rem] flex-col items-center justify-center px-5 sm:px-8 py-20 gap-6">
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
                className="w-full max-w-[48.75rem] rounded-[24px] bg-surface-low/92 backdrop-blur-2xl p-5 sm:p-7 shadow-2xl border border-border/70 space-y-5"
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
                          className={`relative inline-flex items-center gap-2 rounded-full px-3.5 py-1.5 text-[0.7812rem] font-medium transition-colors duration-200 cursor-pointer ${
                            active
                              ? 'text-on-primary-container'
                              : 'text-muted-foreground hover:text-foreground'
                          }`}
                        >
                          {active && (
                            <motion.span
                              layoutId="relay-beat-pill"
                              transition={EXPRESSIVE_SPRING}
                              className="absolute inset-0 rounded-full bg-primary-container shadow-xs"
                            />
                          )}
                          <span className="relative z-10 inline-flex items-center gap-2">
                            {beat.tool === 'vigill' ? (
                              <VigillLogo size={14} />
                            ) : (
                              <ToolIcon tool={beat.tool} size={14} />
                            )}
                            <span>{beat.toolLabel}</span>
                          </span>
                        </button>
                      );
                    })}
                  </div>
                  <span className="font-mono text-[0.75rem] text-muted-foreground">
                    {currentBeat.time}
                  </span>
                </div>

                <FloatingComposer
                  className="rounded-[14px] bg-surface text-foreground border border-border/70"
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
                    <div className="rounded-[12px] bg-background/85 border border-border/60 p-4 flex items-start gap-2.5">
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
                    <div className="rounded-[12px] bg-background/85 border border-border/60 p-4 flex items-start gap-2.5">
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
                  title="MCP Context Trace"
                  summary={currentBeat.trace}
                  badge={<Badge variant="ok">AST: GREEN</Badge>}
                  className="bg-surface text-foreground hover:bg-surface-high rounded-[14px]"
                >
                  <pre className="font-mono text-[0.75rem] text-muted-foreground whitespace-pre-wrap leading-relaxed">
{`{
  "tool": "${currentBeat.tool}",
  "encryption": "ml-kem-768-x25519-xchacha20poly1305",
  "adk_wrapped": true,
  "hydration": "227 tokens",
  "secrets_scrubbed": true,
  "dead_ends_loaded": 1,
  "drift_status": "valid_green"
}`}
                  </pre>
                </ProgressiveDisclosureRow>
              </motion.div>
            </div>
          </ScrollyStage>

          {/* ================================================================
              ACT 4 — PROOF & DESTINATIONS (Gemini Tonal Cards + Clipped Art)
              ================================================================ */}
          <section id="proof" className="relative bg-transparent text-foreground py-24 sm:py-28">
            <div className="mx-auto max-w-[75rem] px-5 sm:px-8 space-y-12">
              <div className="space-y-7">
                <h2 className="text-[clamp(1.85rem,3.2vw,2.65rem)] font-medium leading-[1.12] tracking-[-0.03em] text-foreground">
                  Sub-10 ms recall with zero extra API bills.
                </h2>

                <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                  {TELEMETRY_ITEMS.map(({ value, label, art }, i) => (
                    <motion.div
                      key={label}
                      initial={{ opacity: 0, y: 14 }}
                      whileInView={{ opacity: 1, y: 0 }}
                      viewport={{ once: true, amount: 0.2 }}
                      transition={{ ...GENTLE_SPRING, delay: i * 0.06 }}
                      className="group relative overflow-hidden rounded-[24px] border border-border/70 bg-surface-low/84 backdrop-blur-xl p-6 min-h-[10.5rem] flex flex-col justify-end hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-lg transition-[transform,border-color,box-shadow] duration-[240ms] ease-[cubic-bezier(0.2,0,0,1)]"
                    >
                      <CardBackdropArt variant={art} />
                      <div className="relative z-10">
                        <div className="text-[clamp(1.45rem,2.4vw,2.2rem)] font-medium tracking-[-0.035em] tabular-nums leading-none text-foreground">
                          {value}
                        </div>
                        <div className="mt-2 text-[0.875rem] text-foreground/82">
                          {label}
                        </div>
                      </div>
                    </motion.div>
                  ))}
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
                    className="group relative overflow-hidden rounded-[24px] border border-border/70 bg-surface-low/84 backdrop-blur-xl p-7 min-h-[14rem] flex flex-col justify-between hover:-translate-y-1 hover:border-primary/50 hover:shadow-xl transition-[transform,border-color,background-color,box-shadow] duration-[240ms] ease-[cubic-bezier(0.2,0,0,1)]"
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
            <div className="mx-auto flex h-full w-full max-w-[60rem] flex-col items-center justify-between px-5 sm:px-8 pt-24 pb-10">
              <div className="my-auto w-full rounded-[24px] bg-surface-low/86 backdrop-blur-2xl border border-border/70 p-8 sm:p-12 text-center space-y-6 shadow-2xl">
                <h2 className="text-[clamp(2rem,4vw,3.15rem)] font-medium leading-[1.08] tracking-[-0.035em] text-foreground">
                  Give every coding agent the full story.
                </h2>
                <p className="mx-auto max-w-[54ch] text-[1rem] leading-[1.6] text-foreground/88">
                  Unlimited local Markdown + YAML brain for any coding agent plus post-quantum{' '}
                  <span className="font-mono text-[0.92em] text-foreground">ML-KEM-768</span>{' '}
                  encrypted sync across 2 devices free, with one-click browser sign-in. Upgrade
                  when you need more devices or team sharing.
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
              </div>

              <footer className="mt-14 w-full flex flex-wrap items-center justify-between gap-4 border-t border-border/70 pt-6 text-[0.8125rem] text-foreground/78">
                <div className="inline-flex items-center gap-2 text-foreground font-medium">
                  <VigillLogo size={20} />
                  <span>Vigill</span>
                  <span className="text-muted-foreground font-normal ml-1">© 2026</span>
                </div>
                <div className="flex flex-wrap items-center gap-5">
                  {[
                    { label: 'Features', route: 'features', href: '/features' },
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
                      className="inline-flex items-center gap-1 hover:text-foreground transition-colors"
                    >
                      <span>{link.label}</span>
                      {link.external && <ExternalLink size={12} strokeWidth={1.8} aria-hidden="true" />}
                    </a>
                  ))}
                </div>
              </footer>
            </div>
          </ScrollyStage>
        </main>
      </div>
    </SmoothScrollProvider>
  );
}
