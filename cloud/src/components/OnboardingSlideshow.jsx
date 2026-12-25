import React, { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Check, Copy, Download, Lock, Plug, Rocket, ArrowRight } from 'lucide-react';
import { Button } from './ui/Button.jsx';
import { Badge } from './ui/Badge.jsx';
import { ToolIcon, SUPPORTED_TOOL_IDS } from './ToolIcons.jsx';
import { EXPRESSIVE_SPRING } from '../lib/motion.js';

const SLIDES = [
  {
    id: 'install',
    step: '01',
    label: 'Install',
    Icon: Download,
    badge: '10 seconds',
    title: 'Install once in one command',
    body: 'Pure-Rust single binary for macOS, Linux, and Windows. Zero Docker, zero Python environments, zero model downloads.',
    cmd: (origin) => `curl -fsSL ${origin}/install.sh | sh`,
  },
  {
    id: 'connect',
    step: '02',
    label: 'Connect',
    Icon: Plug,
    badge: 'One command',
    title: 'Run the all-in-one setup wizard',
    body: 'vigill setup configures your AI coding tools, adds repo Git hooks, signs you in via browser, starts encrypted cloud sync, and launches the background daemon automatically.',
    cmd: () => 'vigill setup',
  },
  {
    id: 'sync',
    step: '03',
    label: 'Sync',
    Icon: Lock,
    badge: 'E2EE',
    title: 'Secrets stay out. Sync stays automatic.',
    body: 'Credentials are redacted locally before hashing. Every delta is encrypted with XChaCha20-Poly1305 and synced by the background daemon.',
    cmd: () => 'vigill daemon status',
  },
  {
    id: 'start',
    step: '04',
    label: 'Build',
    Icon: Rocket,
    badge: 'Free locally',
    title: 'Switch AI tools mid-task without losing flow',
    body: 'Every session opens with a compact brief of your active branch, live plan steps, and dead ends already ruled out.',
    cmd: () => 'vigill brief',
  },
];

export default function OnboardingSlideshow({
  origin = 'https://vigill.dev',
  onCopy,
  copiedId,
  onOpenConsole,
}) {
  const [active, setActive] = useState(0);

  useEffect(() => {
    if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      return undefined;
    }
    const timer = window.setInterval(() => {
      setActive((prev) => (prev + 1) % SLIDES.length);
    }, 6500);
    return () => window.clearInterval(timer);
  }, [active]);

  const slide = SLIDES[active];
  const command = slide.cmd(origin);

  return (
    <div className="rounded-sheet bg-surface-low p-6 sm:p-8 space-y-6">
      <div className="flex flex-wrap items-center gap-2">
        {SLIDES.map((s, idx) => {
          const isCurrent = idx === active;
          const Icon = s.Icon;
          return (
            <button
              key={s.id}
              type="button"
              onClick={() => setActive(idx)}
              className={`inline-flex items-center gap-2 rounded-full px-4 py-2 text-[0.8125rem] font-medium transition-colors ease-m3 motion-reduce:transition-none cursor-pointer ${
                isCurrent
                  ? 'bg-primary-container text-on-primary-container'
                  : 'bg-surface text-muted-foreground hover:text-foreground'
              }`}
            >
              <Icon size={14} strokeWidth={2} aria-hidden="true" />
              <span className="tabular-nums">{s.step}</span>
              <span>{s.label}</span>
            </button>
          );
        })}
      </div>

      <AnimatePresence mode="wait">
        <motion.div
          key={slide.id}
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -8 }}
          transition={EXPRESSIVE_SPRING}
          className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center"
        >
          <div className="lg:col-span-7 space-y-4">
            <Badge variant="accent">{slide.badge}</Badge>
            <h3 className="text-[1.5rem] sm:text-[1.75rem] font-medium tracking-[-0.025em] text-foreground leading-[1.18]">
              {slide.title}
            </h3>
            <p className="text-[0.9375rem] leading-[1.65] text-muted-foreground max-w-[54ch]">
              {slide.body}
            </p>
            <div className="flex flex-wrap items-center gap-3 pt-1">
              <div className="flex items-center gap-3 rounded-full bg-background pl-4 pr-2 py-2 max-w-full">
                <code className="font-mono text-[0.8125rem] text-foreground truncate">{command}</code>
                <button
                  type="button"
                  onClick={() => onCopy?.(`tour-${slide.id}`, command)}
                  aria-label={`Copy ${command}`}
                  className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-surface text-foreground hover:bg-primary-container hover:text-on-primary-container transition-colors ease-m3 motion-reduce:transition-none cursor-pointer"
                >
                  {copiedId === `tour-${slide.id}` ? (
                    <Check size={14} strokeWidth={2.2} aria-hidden="true" />
                  ) : (
                    <Copy size={14} strokeWidth={2} aria-hidden="true" />
                  )}
                </button>
              </div>
              {onOpenConsole && (
                <Button variant="primary" size="sm" onClick={onOpenConsole}>
                  <span>Start free</span>
                  <ArrowRight size={14} strokeWidth={2} aria-hidden="true" />
                </Button>
              )}
            </div>
          </div>

          <div className="lg:col-span-5 rounded-inner bg-surface p-5 sm:p-6 space-y-3">
            <div className="text-[0.75rem] font-medium text-muted-foreground">
              Supported coding tools
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              {SUPPORTED_TOOL_IDS.map((id) => (
                <div
                  key={id}
                  className="flex items-center gap-2 rounded-full bg-background px-3 py-2 text-[0.7812rem] font-medium text-foreground"
                >
                  <ToolIcon tool={id} size={14} />
                  <span className="truncate capitalize">{id.replace('-', ' ')}</span>
                </div>
              ))}
            </div>
          </div>
        </motion.div>
      </AnimatePresence>
    </div>
  );
}
