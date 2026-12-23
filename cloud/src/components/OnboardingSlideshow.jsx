import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Copy,
  Download,
  Laptop,
  Lock,
  Pause,
  Play,
  Plug,
  Rocket,
} from 'lucide-react';
import { Button } from './ui/Button.jsx';
import { Badge } from './ui/Badge.jsx';
import { ToolIcon } from './ToolIcons.jsx';

const SLIDES = [
  {
    id: 'install',
    step: '01',
    tabLabel: '01 Install',
    Icon: Download,
    badge: '10 SECONDS · LOCAL BINARY',
    badgeVariant: 'accent',
    title: 'Install once in one command.',
    stageBg: 'bg-white',
  },
  {
    id: 'connect',
    step: '02',
    tabLabel: '02 Connect',
    Icon: Plug,
    badge: '5 SECONDS · AUTO-DISCOVERY',
    badgeVariant: 'cool',
    title: 'Link every AI coding tool automatically.',
    stageBg: 'bg-white',
  },
  {
    id: 'sync',
    step: '03',
    tabLabel: '03 Sync',
    Icon: Lock,
    badge: '15 SECONDS · ZERO-KNOWLEDGE',
    badgeVariant: 'highlight',
    title: 'Lock on your laptop. Sync anywhere.',
    stageBg: 'bg-white',
  },
  {
    id: 'start',
    step: '04',
    tabLabel: '04 Start free',
    Icon: Rocket,
    badge: 'FREE FOREVER · LOCAL-FIRST',
    badgeVariant: 'ok',
    title: 'Ready for your next AI session.',
    stageBg: 'bg-[#ffd600]',
  },
];

const LINKED_TOOLS = [
  { id: 'claude-code', label: 'Claude Code' },
  { id: 'cursor', label: 'Cursor' },
  { id: 'antigravity', label: 'Antigravity' },
  { id: 'codex', label: 'Codex' },
  { id: 'windsurf', label: 'Windsurf' },
  { id: 'opencode', label: 'OpenCode' },
];

const INSTALL_LOGS = [
  '[OK] Installed ~/.local/bin/vigill',
  '[OK] Local SQLite + AST index ready',
  '[OK] $0 external API keys required',
];

const AUTO_ADVANCE_MS = 6500;

export default function OnboardingSlideshow({
  user,
  onStart,
  onNavigate,
  onInteract,
  installCommand = 'curl -fsSL https://vigill.dev/install.sh | sh',
  installOs = 'unix',
  onChangeInstallOs,
}) {
  const [slideIndex, setSlideIndex] = useState(0);
  const [direction, setDirection] = useState('next');
  const [isPlaying, setIsPlaying] = useState(true);
  const [hovered, setHovered] = useState(false);
  const [focusedInside, setFocusedInside] = useState(false);
  const [inView, setInView] = useState(false);
  const [prefersReduced, setPrefersReduced] = useState(false);
  const [copiedCmd, setCopiedCmd] = useState(false);

  const sectionRef = useRef(null);

  useEffect(() => {
    const mq = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    if (!mq) return undefined;
    const sync = () => setPrefersReduced(mq.matches);
    sync();
    mq.addEventListener?.('change', sync);
    return () => mq.removeEventListener?.('change', sync);
  }, []);

  useEffect(() => {
    const el = sectionRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setInView(true);
      return undefined;
    }
    const io = new IntersectionObserver(
      (entries) => {
        setInView(entries.some((entry) => entry.isIntersecting));
      },
      { threshold: 0.35 }
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  const canAutoAdvance = isPlaying && !hovered && !focusedInside && inView && !prefersReduced;

  useEffect(() => {
    if (!canAutoAdvance) return undefined;
    const timer = window.setTimeout(() => {
      setDirection('next');
      setSlideIndex((i) => (i + 1) % SLIDES.length);
    }, AUTO_ADVANCE_MS);
    return () => window.clearTimeout(timer);
  }, [canAutoAdvance, slideIndex]);

  useEffect(() => {
    if (!copiedCmd) return undefined;
    const t = window.setTimeout(() => setCopiedCmd(false), 1800);
    return () => window.clearTimeout(t);
  }, [copiedCmd]);

  function goToSlide(nextIndex, nextDir, manual = true) {
    const wrapped = (nextIndex + SLIDES.length) % SLIDES.length;
    setDirection(nextDir ?? (wrapped >= slideIndex ? 'next' : 'prev'));
    setSlideIndex(wrapped);
    if (manual) {
      setIsPlaying(false);
      onInteract?.();
    }
  }

  function handleNext() {
    goToSlide(slideIndex + 1, 'next', true);
  }

  function handlePrev() {
    goToSlide(slideIndex - 1, 'prev', true);
  }

  function handleKeyDown(e) {
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      handleNext();
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      handlePrev();
    }
  }

  function handleCopy() {
    navigator.clipboard?.writeText(installCommand).then(
      () => setCopiedCmd(true),
      () => setCopiedCmd(false)
    );
  }

  const current = SLIDES[slideIndex];
  const slideAnimClass = direction === 'prev' ? 'animate-slide-prev' : 'animate-slide-next';

  return (
    <section
      id="get-started"
      ref={sectionRef}
      aria-roledescription="carousel"
      aria-label="How to get started with Vigill"
      onKeyDown={handleKeyDown}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onFocusCapture={() => setFocusedInside(true)}
      onBlurCapture={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setFocusedInside(false);
      }}
      className="relative z-10 border-t-2 border-[#0d0d0d] bg-[#f4f1ea] py-20 sm:py-24"
    >
      <div className="mx-auto max-w-[1160px] px-5 sm:px-8 space-y-8">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6">
          <div className="max-w-[560px]">
            {/* unslop-anything-ignore heavy-weight */}
            <h2 className="font-display text-[34px] sm:text-[48px] font-black leading-[1.04] tracking-[-0.035em] text-[#0d0d0d]">
              Up and running in 30 seconds.
            </h2>
            <p className="mt-3 text-[16.5px] font-medium leading-[1.55] text-[#242424]">
              Step through the setup flow to see how Vigill connects every tool before you create an
              account.
            </p>
          </div>

          {/* Step selector rail */}
          <div
            role="tablist"
            aria-label="Setup steps"
            className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2"
          >
            {SLIDES.map((slide, idx) => {
              const active = idx === slideIndex;
              const StepIcon = slide.Icon;
              return (
                <button
                  key={slide.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  aria-controls={`slide-panel-${slide.id}`}
                  id={`slide-tab-${slide.id}`}
                  onClick={() => goToSlide(idx, idx >= slideIndex ? 'next' : 'prev', true)}
                  className={`inline-flex items-center justify-center gap-1.5 rounded-[2px] border-2 border-[#0d0d0d] px-3 py-1.5 font-mono text-[12px] font-bold transition-colors cursor-pointer brutal-press ${
                    active
                      ? 'bg-[#0d0d0d] text-[#f4f1ea] shadow-[2px_2px_0_#ff5a1f]'
                      : 'bg-white text-[#0d0d0d] shadow-[2px_2px_0_#0d0d0d] hover:bg-[#ffd600]'
                  }`}
                >
                  <StepIcon size={13} strokeWidth={2.2} aria-hidden="true" />
                  <span>{slide.tabLabel}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Main Neo-Brutalist Slideshow Frame */}
        <div className="brutal-card-lg bg-white overflow-hidden">
          {/* Top metadata header bar + GPU scaleX progress bar */}
          <div className="border-b-2 border-[#0d0d0d] bg-[#e8e3d8]">
            <div className="flex flex-wrap items-center justify-between gap-2 px-5 sm:px-7 py-3">
              <Badge key={`badge-${current.id}`} variant={current.badgeVariant} className="animate-stamp-in">
                {current.badge}
              </Badge>
              <span className="font-mono text-[12.5px] font-bold text-[#0d0d0d] tabular-nums">
                STEP {current.step} / 04
              </span>
            </div>
            <div className="h-[5px] w-full bg-[#d9d2c4] overflow-hidden" aria-hidden="true">
              {canAutoAdvance ? (
                <div
                  key={`prog-${slideIndex}`}
                  className="h-full w-full bg-[#ff5a1f] animate-progress-bar"
                />
              ) : (
                <div
                  className="h-full w-full bg-[#ff5a1f] origin-left transition-transform duration-300 ease-out"
                  style={{ transform: `scaleX(${(slideIndex + 1) / SLIDES.length})` }}
                />
              )}
            </div>
          </div>

          {/* Animated Slide Stage (fixed min-height prevents layout shift) */}
          <div
            role="tabpanel"
            id={`slide-panel-${current.id}`}
            aria-labelledby={`slide-tab-${current.id}`}
            className={`min-h-[300px] sm:min-h-[320px] p-6 sm:p-10 flex flex-col justify-between overflow-hidden ${current.stageBg}`}
          >
            <div key={`${current.id}-${direction}`} className={`space-y-6 ${slideAnimClass}`}>
              <h3 className="font-display text-[28px] sm:text-[36px] font-black leading-[1.06] tracking-[-0.03em] text-[#0d0d0d]">
                {current.title}
              </h3>

              {current.id === 'install' && (
                <div className="space-y-4">
                  {onChangeInstallOs && (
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
                            onClick={() => onChangeInstallOs(opt.id)}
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
                  )}

                  <div className="flex h-[52px] w-full max-w-[560px] items-center justify-between gap-2 rounded-[2px] border-2 border-[#0d0d0d] bg-[#111111] pl-4 pr-1.5 shadow-[4px_4px_0_#0d0d0d]">
                    <code className="block min-w-0 flex-1 overflow-x-auto no-scrollbar whitespace-nowrap pr-2 font-mono text-[13px] font-medium text-[#f4f1ea] select-all">
                      <span className="text-[#ff5a1f] mr-2">
                        {installOs === 'windows' ? 'PS>' : '$'}
                      </span>
                      {installCommand}
                    </code>
                    <button
                      type="button"
                      onClick={handleCopy}
                      aria-label={copiedCmd ? 'Install command copied' : 'Copy install command'}
                      className={`inline-flex h-[34px] shrink-0 items-center gap-1.5 rounded-[2px] border-2 border-[#0d0d0d] px-3 text-[12.5px] font-bold text-[#0d0d0d] transition-colors cursor-pointer ${
                        copiedCmd ? 'bg-[#bbf7d0]' : 'bg-[#f4f1ea] hover:bg-[#ffd600]'
                      }`}
                    >
                      {copiedCmd ? (
                        <>
                          <Check size={13} strokeWidth={2.8} className="text-[#12804a]" aria-hidden="true" />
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

                  <div className="rounded-[2px] border-2 border-[#0d0d0d] bg-[#111111] px-5 py-4 space-y-2 max-w-[560px] font-mono text-[13px] text-[#d4d0c5]">
                    {INSTALL_LOGS.map((line, i) => (
                      <div
                        key={line}
                        className="flex items-center gap-2 animate-stamp-in"
                        style={{ animationDelay: `${80 + i * 70}ms` }}
                      >
                        <Check size={14} strokeWidth={2.8} className="shrink-0 text-[#34d399]" aria-hidden="true" />
                        <span>{line.replace('[OK] ', '')}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {current.id === 'connect' && (
                <div className="space-y-5">
                  <div className="inline-flex items-center gap-2 rounded-[2px] border-2 border-[#0d0d0d] bg-[#111111] px-4 py-2.5 font-mono text-[13px] font-medium text-[#f4f1ea] shadow-[3px_3px_0_#0d0d0d]">
                    <span className="text-[#60a5fa]">$</span>
                    <span>vigill setup</span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 border-2 border-[#0d0d0d] bg-[#f4f1ea]">
                    {LINKED_TOOLS.map((tool, i) => {
                      const smTop = i >= 2 ? 'sm:border-t-2' : '';
                      const smLeft = i % 2 === 1 ? 'sm:border-l-2' : '';
                      const lgTop = i >= 3 ? 'lg:border-t-2' : 'lg:border-t-0';
                      const lgLeft = i % 3 !== 0 ? 'lg:border-l-2' : 'lg:border-l-0';
                      const mobileTop = i > 0 ? 'border-t-2 sm:border-t-0' : '';
                      return (
                        <div
                          key={tool.id}
                          className={`px-4 py-3.5 border-[#0d0d0d] ${mobileTop} ${smTop} ${smLeft} ${lgTop} ${lgLeft}`}
                        >
                          <div
                            className="flex items-center justify-between gap-2 animate-stamp-in"
                            style={{ animationDelay: `${40 + i * 55}ms` }}
                          >
                            <span className="inline-flex items-center gap-2 text-[15px] font-extrabold text-[#0d0d0d]">
                              <ToolIcon tool={tool.id} size={18} decorative />
                              <span>{tool.label}</span>
                            </span>
                            <span className="inline-flex items-center gap-1 rounded-[2px] border-2 border-[#0d0d0d] bg-[#bbf7d0] px-2 py-0.5 font-mono text-[11px] font-bold text-[#0d0d0d]">
                              <Check size={11} strokeWidth={3} aria-hidden="true" />
                              <span>LINKED</span>
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {current.id === 'sync' && (
                <div className="space-y-5">
                  <div className="rounded-[2px] border-2 border-[#0d0d0d] bg-[#111111] p-5 sm:p-6 shadow-[4px_4px_0_#0d0d0d]">
                    <div className="grid grid-cols-1 md:grid-cols-[1fr_auto_1fr] items-center gap-4">
                      <div className="rounded-[2px] border-2 border-[#3a3a3a] bg-[#1c1c1c] p-4 space-y-1.5 animate-stamp-in" style={{ animationDelay: '40ms' }}>
                        <div className="flex items-center gap-2 font-mono text-[12px] font-bold text-[#ffd600]">
                          <Laptop size={15} strokeWidth={2.2} aria-hidden="true" />
                          <span>WORK LAPTOP</span>
                        </div>
                        <p className="text-[14px] font-medium text-[#f4f1ea]">
                          Secrets scrubbed locally before anything leaves disk.
                        </p>
                      </div>

                      <div className="flex justify-center animate-stamp-in" style={{ animationDelay: '130ms' }}>
                        <span className="inline-flex items-center gap-1.5 rounded-[2px] border-2 border-[#0d0d0d] bg-[#ffd600] px-3 py-2 font-mono text-[12px] font-bold text-[#0d0d0d] shadow-[3px_3px_0_#ff5a1f]">
                          <Lock size={14} strokeWidth={2.5} aria-hidden="true" />
                          <span>XChaCha20-Poly1305</span>
                        </span>
                      </div>

                      <div className="rounded-[2px] border-2 border-[#3a3a3a] bg-[#1c1c1c] p-4 space-y-1.5 animate-stamp-in" style={{ animationDelay: '220ms' }}>
                        <div className="flex items-center gap-2 font-mono text-[12px] font-bold text-[#34d399]">
                          <Laptop size={15} strokeWidth={2.2} aria-hidden="true" />
                          <span>HOME LAPTOP</span>
                        </div>
                        <p className="text-[14px] font-medium text-[#f4f1ea]">
                          Instant encrypted recall on every approved machine.
                        </p>
                      </div>
                    </div>
                  </div>

                  <div className="inline-flex items-center gap-2 rounded-[2px] border-2 border-[#0d0d0d] bg-[#111111] px-4 py-2 font-mono text-[13px] font-medium text-[#f4f1ea]">
                    <span className="text-[#ff5a1f]">$</span>
                    <span>vigill login</span>
                  </div>
                </div>
              )}

              {current.id === 'start' && (
                <div className="space-y-6">
                  <ul className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    {[
                      'Unlimited local memory across all 6 tools',
                      'Free encrypted sync across 2 devices',
                      'Free tier starts without billing',
                    ].map((item, i) => (
                      <li
                        key={item}
                        className="flex items-start gap-2.5 rounded-[2px] border-2 border-[#0d0d0d] bg-white p-4 text-[15px] font-bold text-[#0d0d0d] shadow-[3px_3px_0_#0d0d0d] animate-stamp-in"
                        style={{ animationDelay: `${60 + i * 70}ms` }}
                      >
                        <Check size={18} strokeWidth={2.8} className="mt-0.5 shrink-0 text-[#12804a]" aria-hidden="true" />
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>

                  <div className="flex flex-wrap items-center gap-3">
                    <Button variant="dark" size="lg" className="cta-group" onClick={onStart}>
                      <span>{user ? 'Open dashboard' : 'Get started free'}</span>
                      <ArrowRight size={17} strokeWidth={2.5} className="cta-arrow" aria-hidden="true" />
                    </Button>
                    <Button variant="secondary" size="lg" onClick={() => onNavigate('pricing')}>
                      <span>See pricing</span>
                    </Button>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Controls footer bar with persistent signup action */}
          <div className="flex flex-wrap items-center justify-between gap-4 border-t-2 border-[#0d0d0d] bg-[#e8e3d8] px-5 sm:px-7 py-3.5">
            <div className="flex items-center gap-2">
              <Button
                variant="secondary"
                size="sm"
                data-slideshow-prev
                onClick={handlePrev}
                aria-label="Previous step"
              >
                <ArrowLeft size={15} strokeWidth={2.4} aria-hidden="true" />
                <span>Prev</span>
              </Button>
              <Button
                variant="secondary"
                size="sm"
                data-slideshow-next
                onClick={handleNext}
                aria-label="Next step"
              >
                <span>Next</span>
                <ArrowRight size={15} strokeWidth={2.4} aria-hidden="true" />
              </Button>
              <button
                type="button"
                aria-pressed={!isPlaying}
                onClick={() => setIsPlaying((p) => !p)}
                aria-label={isPlaying ? 'Pause slideshow' : 'Play slideshow'}
                className="inline-flex h-9 w-9 items-center justify-center rounded-[2px] border-2 border-[#0d0d0d] bg-white text-[#0d0d0d] shadow-[2px_2px_0_#0d0d0d] hover:bg-[#ffd600] transition-colors cursor-pointer brutal-press"
              >
                {isPlaying ? (
                  <Pause size={14} strokeWidth={2.4} aria-hidden="true" />
                ) : (
                  <Play size={14} strokeWidth={2.4} aria-hidden="true" />
                )}
              </button>
              <span className="ml-2 font-mono text-[13px] font-bold text-[#0d0d0d] tabular-nums">
                {current.step} / 04
              </span>
            </div>

            {current.id === 'start' ? (
              <Button variant="secondary" size="sm" onClick={() => goToSlide(0, 'prev', true)}>
                <span>Restart tour</span>
              </Button>
            ) : (
              <Button variant="primary" size="sm" className="cta-group" onClick={onStart}>
                <span>{user ? 'Open dashboard' : 'Get started free'}</span>
                <ArrowRight size={15} strokeWidth={2.5} className="cta-arrow" aria-hidden="true" />
              </Button>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
