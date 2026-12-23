import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  Check,
  Lock,
  TerminalSquare,
  X,
} from 'lucide-react';
import { Button } from './ui/Button.jsx';
import { Tabs, TabsContent, TabsList, TabsTrigger } from './ui/Tabs.jsx';

const SCENARIOS = [
  {
    id: 'claude-codex',
    label: 'Claude Code to Codex',
    leftTool: 'claude',
    leftTitle: 'Claude Code CLI',
    leftPrompt: 'Fix duplicate Stripe webhook charges',
    leftOutput: [
      'Switched webhook handler to an outbox table.',
      'Skipped PgBouncer prepared statements (failed tests).',
    ],
    savedTag: 'Saved to shared memory',
    rightTool: 'codex',
    rightTitle: 'OpenAI Codex CLI',
    rightPrompt: 'Add refund handler to payments',
    recalled: 'From Claude Code: Use outbox table. Avoid PgBouncer prepared statements.',
    rightOutput: 'Built refund handler with outbox table on first try.',
  },
  {
    id: 'cursor-antigravity',
    label: 'Cursor to Antigravity',
    leftTool: 'cursor',
    leftTitle: 'Cursor',
    leftPrompt: 'Stop auth refresh loops on 401',
    leftOutput: [
      'Added single-flight lock around token refresh.',
      'Never cache 401 responses in browser storage.',
    ],
    savedTag: 'Saved to shared memory',
    rightTool: 'antigravity',
    rightTitle: 'Antigravity',
    rightPrompt: 'Add retry logic to API client',
    recalled: 'From Cursor: Keep refresh single-flight. Skip caching 401.',
    rightOutput: 'Matched auth lock and skipped 401 cache automatically.',
  },
  {
    id: 'laptop-laptop',
    label: 'Laptop to Laptop',
    leftTool: 'work',
    leftTitle: 'Work Laptop',
    leftPrompt: 'Debug slow checkout search query',
    leftOutput: [
      'Replaced full-table scan with indexed lookup.',
      'Query dropped from 840ms to 12ms.',
    ],
    savedTag: 'Synced privately',
    rightTool: 'home',
    rightTitle: 'Home Laptop',
    rightPrompt: 'Add filter by customer email',
    recalled: 'From Work Laptop: Use indexed lookup. Avoid full-table scans.',
    rightOutput: 'Extended indexed lookup while staying under 15ms.',
  },
];

const TOOLS = [
  'Claude Code',
  'Cursor',
  'Antigravity',
  'Codex',
  'Windsurf',
  'OpenCode',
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
  { name: 'Khipu', value: 7.42, label: '7.4 ms', note: 'Local, $0 API cost', primary: true },
  { name: 'Mem0', value: 148, label: '148 ms', note: '20x slower' },
  { name: 'Mem0 Graph', value: 476, label: '476 ms', note: '64x slower' },
  { name: 'Zep / Graphiti', value: 513, label: '513 ms', note: 'up to 69x slower' },
  { name: 'A-Mem', value: 668, label: '668 ms', note: '90x slower' },
  { name: 'LangMem', value: 17990, label: '17,990 ms', note: '2,425x slower' },
];

const CONTEXT_BENCH = [
  { name: 'Khipu', value: 227, label: '227 tokens', note: '98.9% smaller', primary: true },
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
  { label: 'Works across Claude, Cursor, Codex, and more', vals: ['Yes', 'SDK', 'SDK', 'MCP', 'Locked in'] },
  { label: 'Removes stale notes when code changes', vals: ['Yes', 'No', 'No', 'No', 'No'] },
  { label: 'Locked on your laptop before cloud sync', vals: ['Yes', 'No', 'No', 'No', 'No'] },
];

function logBarPct(value, maxValue) {
  const minLog = Math.log10(1);
  const maxLog = Math.log10(maxValue);
  return Math.max(8, Math.min(100, ((Math.log10(value) - minLog) / (maxLog - minLog)) * 100));
}

export default function PublicLanding({ user, onNavigate, ensureSignedIn }) {
  const [activeScenario, setActiveScenario] = useState('claude-codex');
  const [autoCycle, setAutoCycle] = useState(true);
  const [compareMode, setCompareMode] = useState('with');
  const [benchTab, setBenchTab] = useState('speed');
  const [scrollPct, setScrollPct] = useState(0);
  const [phase, setPhase] = useState(0);
  const LAST_PHASE = 7;

  // Plays the handoff step by step: prompt, work, save, sync, new tool, recall, result.
  useEffect(() => {
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduced) {
      setPhase(LAST_PHASE);
      return undefined;
    }
    setPhase(0);
    const timers = [];
    for (let i = 1; i <= LAST_PHASE; i += 1) {
      timers.push(window.setTimeout(() => setPhase(i), 200 + (i - 1) * 600));
    }
    if (autoCycle) {
      timers.push(
        window.setTimeout(() => {
          setActiveScenario((curr) => {
            const idx = SCENARIOS.findIndex((s) => s.id === curr);
            return SCENARIOS[(idx + 1) % SCENARIOS.length].id;
          });
        }, LAST_PHASE * 650 + 3200)
      );
    }
    return () => timers.forEach((t) => window.clearTimeout(t));
  }, [activeScenario, autoCycle]);

  const step = (n) => (phase >= n ? 'animate-swap-in' : 'opacity-0');

  useEffect(() => {
    const onScroll = () => {
      const doc = document.documentElement;
      const total = Math.max(1, doc.scrollHeight - doc.clientHeight);
      setScrollPct(Math.min(100, Math.max(0, (window.scrollY / total) * 100)));
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    const targets = document.querySelectorAll('.reveal-on-scroll');
    if (typeof IntersectionObserver === 'undefined') {
      targets.forEach((el) => el.classList.add('is-visible'));
      return undefined;
    }
    const obs = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add('is-visible');
            obs.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.14 }
    );
    targets.forEach((el) => obs.observe(el));
    return () => obs.disconnect();
  }, []);

  async function handleStart() {
    if (user) {
      onNavigate('app-home');
      return;
    }
    await ensureSignedIn();
  }

  return (
    <div className="relative">
      {/* Subtle amber scroll progress hairline */}
      <div
        className="fixed left-0 top-0 z-50 h-[2px] bg-accent transition-[width] duration-75"
        style={{ width: `${scrollPct}%` }}
        aria-hidden="true"
      />

      {/* Atmospheric Hero + Seamless Live CLI Handoff Stage */}
      <section className="relative pt-14 pb-16 sm:pt-20 sm:pb-24 overflow-hidden">
        <div className="pointer-events-none absolute inset-0 dot-grid-bg" aria-hidden="true" />
        <div
          className="pointer-events-none absolute left-1/2 top-0 h-[420px] w-[820px] -translate-x-1/2 rounded-full opacity-25 blur-[110px]"
          style={{
            background:
              'radial-gradient(circle, rgba(245,185,66,0.38) 0%, rgba(92,200,255,0.22) 55%, rgba(9,10,15,0) 75%)',
          }}
          aria-hidden="true"
        />

        <div className="relative mx-auto max-w-[1080px] px-5 sm:px-8">
          <div className="max-w-[700px] animate-fade-up">
            <h1 className="font-display text-[38px] sm:text-[54px] font-semibold leading-[1.06] tracking-[-0.035em] text-ink">
              One memory for all your AI coding tools.
            </h1>
            <p className="mt-5 text-[16px] sm:text-[18px] leading-relaxed text-ink-2 max-w-[54ch]">
              Switch between Claude Code, Codex, and Cursor without repeating yourself.
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-3">
              <Button variant="primary" size="lg" onClick={handleStart}>
                <span>{user ? 'Open dashboard' : 'Get started free'}</span>
                <ArrowRight size={16} strokeWidth={2} aria-hidden="true" />
              </Button>
              <Button
                variant="secondary"
                size="lg"
                onClick={() => onNavigate('pricing')}
              >
                <span>See pricing</span>
              </Button>
            </div>
          </div>

          {/* Seamless Interactive CLI Handoff Illustration */}
          <div className="mt-14 sm:mt-16 animate-fade-up" style={{ animationDelay: '90ms' }}>
            <Tabs
              value={activeScenario}
              onValueChange={(val) => {
                setAutoCycle(false);
                setActiveScenario(val);
              }}
              className="flex flex-col gap-5"
            >
              <div className="-mx-5 sm:mx-0 overflow-x-auto no-scrollbar border-b border-rule">
                <TabsList variant="underline" className="border-b-0 gap-5 px-5 sm:px-0 pt-1 flex-nowrap">
                  {SCENARIOS.map((s) => (
                    <TabsTrigger
                      key={s.id}
                      value={s.id}
                      className="pb-3 text-[13px] shrink-0"
                    >
                      {s.label}
                    </TabsTrigger>
                  ))}
                </TabsList>
              </div>

              {SCENARIOS.map((s) => (
                <TabsContent key={s.id} value={s.id} className="animate-swap-in">
                  <div className="grid grid-cols-1 lg:grid-cols-[1fr_72px_1fr] items-stretch overflow-hidden rounded-[12px] border border-rule bg-paper-3">
                    {/* Left CLI pane */}
                    <div className="flex flex-col p-5 sm:p-6">
                      <div className="flex items-center justify-between gap-2 pb-4 border-b border-rule">
                        <span className="inline-flex items-center gap-2 text-[13px] font-medium text-ink">
                          <TerminalSquare size={14} strokeWidth={1.75} className="text-accent" aria-hidden="true" />
                          <span>{s.leftTitle}</span>
                        </span>
                        <span className="font-mono text-[11px] text-muted">
                          $ {s.leftTool}
                        </span>
                      </div>

                      <div className="mt-5 font-mono text-[13px] leading-relaxed space-y-3 flex-1">
                        <div className={`text-ink ${step(1)}`}>
                          <span className="text-accent mr-2">&gt;</span>
                          {s.leftPrompt}
                        </div>
                        <div className="space-y-1.5 text-ink-2 pl-4 border-l border-rule">
                          {s.leftOutput.map((line, i) => (
                            <div key={line} className={step(2 + i)}>
                              {line}
                            </div>
                          ))}
                        </div>
                      </div>

                      <div className="mt-6 pt-3 border-t border-rule flex items-center justify-between text-[12px]">
                        <span className={`text-ok font-medium inline-flex items-center gap-1.5 ${step(3)}`}>
                          <Check size={13} strokeWidth={2.2} aria-hidden="true" />
                          <span>{s.savedTag}</span>
                        </span>
                        <span className={`text-muted text-[12px] ${step(3)}`}>No notes written</span>
                      </div>
                    </div>

                    {/* Horizontal luminous connector */}
                    <div className="flex lg:flex-col items-center justify-center py-3 lg:py-0 border-y lg:border-y-0 lg:border-x border-rule bg-paper-2/40">
                      <div
                        className={`h-[2px] w-20 lg:w-full rounded-full transition-opacity duration-500 ${
                          phase >= 4 ? 'sync-beam opacity-100' : 'bg-rule opacity-60'
                        }`}
                        aria-hidden="true"
                      />
                      <ArrowRight
                        size={14}
                        strokeWidth={2}
                        className={`mx-2 lg:mx-0 lg:mt-2 shrink-0 rotate-90 lg:rotate-0 transition-colors duration-500 ${
                          phase >= 4 ? 'text-cool' : 'text-muted'
                        }`}
                        aria-hidden="true"
                      />
                    </div>

                    {/* Right CLI pane */}
                    <div className="flex flex-col p-5 sm:p-6">
                      <div className="flex items-center justify-between gap-2 pb-4 border-b border-rule">
                        <span className="inline-flex items-center gap-2 text-[13px] font-medium text-ink">
                          <TerminalSquare size={14} strokeWidth={1.75} className="text-cool" aria-hidden="true" />
                          <span>{s.rightTitle}</span>
                        </span>
                        <span className="font-mono text-[11px] text-muted">
                          $ {s.rightTool}
                        </span>
                      </div>

                      <div className="mt-5 font-mono text-[13px] leading-relaxed space-y-3 flex-1">
                        <div className={`text-ink ${step(5)}`}>
                          <span className="text-cool mr-2">&gt;</span>
                          {s.rightPrompt}
                        </div>
                        <div className={`border-l-2 border-cool bg-cool-soft/50 px-3 py-2 text-[12px] text-cool ${step(6)}`}>
                          {s.recalled}
                        </div>
                        <div className={`text-ok pl-4 ${step(7)}`}>{s.rightOutput}</div>
                      </div>

                      <div className="mt-6 pt-3 border-t border-rule flex items-center justify-between text-[12px]">
                        <span className={`text-ink-2 font-medium ${step(7)}`}>Right on the first try</span>
                      </div>
                    </div>
                  </div>
                </TabsContent>
              ))}
            </Tabs>
          </div>
        </div>
      </section>

      {/* Supported tools line (open whitespace, zero boxes) */}
      <section className="border-y border-rule py-7 reveal-on-scroll" aria-label="Supported AI tools">
        <div className="mx-auto max-w-[1080px] px-5 sm:px-8 flex flex-wrap items-center justify-between gap-x-8 gap-y-3">
          <span className="text-[12px] font-medium uppercase tracking-wider text-muted">
            Works with
          </span>
          <div className="flex flex-wrap items-center gap-x-8 gap-y-2">
            {TOOLS.map((tool) => (
              <span
                key={tool}
                className="font-display text-[15px] font-medium text-ink-2 transition-colors hover:text-ink"
              >
                {tool}
              </span>
            ))}
          </div>
        </div>
      </section>

      {/* Space-saving interactive comparison switcher */}
      <section className="py-20 sm:py-24 reveal-on-scroll">
        <div className="mx-auto max-w-[1080px] px-5 sm:px-8 grid grid-cols-1 lg:grid-cols-[0.85fr_1.15fr] gap-12 items-start">
          <div>
            <h2 className="font-display text-[28px] sm:text-[34px] font-semibold leading-[1.12] text-ink">
              Stop repeating yesterday.
            </h2>
            <Tabs value={compareMode} onValueChange={setCompareMode} className="mt-7">
              <TabsList variant="pill">
                <TabsTrigger value="without" variant="pill">
                  Without Khipu
                </TabsTrigger>
                <TabsTrigger value="with" variant="pill">
                  With Khipu
                </TabsTrigger>
              </TabsList>
            </Tabs>
          </div>

          <div
            key={compareMode}
            className="divide-y divide-rule border-t border-b border-rule animate-swap-in"
          >
            {COMPARISON[compareMode].map((line) => (
              <div key={line} className="flex items-start gap-3.5 py-5 text-[16px] text-ink">
                {compareMode === 'with' ? (
                  <Check size={18} strokeWidth={2.2} className="mt-1 text-ok shrink-0" aria-hidden="true" />
                ) : (
                  <X size={18} strokeWidth={2} className="mt-1 text-bad shrink-0" aria-hidden="true" />
                )}
                <span>{line}</span>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Verified benchmark comparison */}
      <section className="border-t border-rule py-20 sm:py-24 reveal-on-scroll" aria-label="Benchmark comparison">
        <div className="mx-auto max-w-[1080px] px-5 sm:px-8 space-y-10">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-6">
            <div className="max-w-[540px]">
              <h2 className="font-display text-[28px] sm:text-[34px] font-semibold leading-[1.12] text-ink">
                Fast, local, and verified.
              </h2>
              <p className="mt-3 text-[15px] text-ink-2 leading-relaxed">
                Measured on public LoCoMo and LongMemEval benchmarks against popular memory tools.
              </p>
            </div>

            <Tabs value={benchTab} onValueChange={setBenchTab}>
              <TabsList variant="pill">
                <TabsTrigger value="speed" variant="pill">Speed</TabsTrigger>
                <TabsTrigger value="context" variant="pill">Context size</TabsTrigger>
                <TabsTrigger value="features" variant="pill">Features</TabsTrigger>
              </TabsList>
            </Tabs>
          </div>

          {benchTab === 'speed' && (
            <div key="speed" className="divide-y divide-rule border-y border-rule animate-swap-in">
              {SPEED_BENCH.map((row) => (
                <div
                  key={row.name}
                  className="grid grid-cols-1 sm:grid-cols-[160px_1fr_110px_130px] items-center gap-x-5 gap-y-2 py-4"
                >
                  <div className={`text-[14px] ${row.primary ? 'font-semibold text-ink' : 'text-ink-2'}`}>
                    {row.name}
                  </div>
                  <div className="h-2 w-full rounded-full bg-paper-3 overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-500 ${row.primary ? 'bg-accent' : 'bg-rule-2'}`}
                      style={{ width: `${logBarPct(row.value, 17990)}%` }}
                    />
                  </div>
                  <div className={`font-mono text-[13px] tabular-nums sm:text-right ${row.primary ? 'font-medium text-accent' : 'text-ink'}`}>
                    {row.label}
                  </div>
                  <div className="text-[12px] text-muted sm:text-right">{row.note}</div>
                </div>
              ))}
            </div>
          )}

          {benchTab === 'context' && (
            <div key="context" className="divide-y divide-rule border-y border-rule animate-swap-in">
              {CONTEXT_BENCH.map((row) => (
                <div
                  key={row.name}
                  className="grid grid-cols-1 sm:grid-cols-[160px_1fr_120px_120px] items-center gap-x-5 gap-y-2 py-4"
                >
                  <div className={`text-[14px] ${row.primary ? 'font-semibold text-ink' : 'text-ink-2'}`}>
                    {row.name}
                  </div>
                  <div className="h-2 w-full rounded-full bg-paper-3 overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-500 ${row.primary ? 'bg-accent' : 'bg-rule-2'}`}
                      style={{ width: `${logBarPct(row.value, 26031)}%` }}
                    />
                  </div>
                  <div className={`font-mono text-[13px] tabular-nums sm:text-right ${row.primary ? 'font-medium text-accent' : 'text-ink'}`}>
                    {row.label}
                  </div>
                  <div className="text-[12px] text-muted sm:text-right">{row.note}</div>
                </div>
              ))}
            </div>
          )}

          {benchTab === 'features' && (
            <div key="features" className="space-y-10 animate-swap-in">
              <div className="grid grid-cols-2 sm:grid-cols-4 border-y border-rule">
                {RECALL_METRICS.map((m, idx) => (
                  <div
                    key={m.label}
                    className={`py-5 ${idx % 2 === 1 ? 'pl-5 border-l border-rule' : 'pr-5'} ${
                      idx >= 2 ? 'border-t border-rule sm:border-t-0 sm:border-l sm:pl-6' : ''
                    } ${idx === 1 ? 'sm:pr-6' : ''} ${idx === 2 ? 'sm:pr-6' : ''} ${idx === 3 ? 'sm:pl-6' : ''}`}
                  >
                    <div className="font-mono text-[26px] sm:text-[30px] font-medium text-ink tabular-nums leading-none">
                      {m.value}
                    </div>
                    <div className="mt-2 text-[13px] text-ink-2">{m.label}</div>
                    <div className="mt-0.5 text-[12px] text-muted">{m.sub}</div>
                  </div>
                ))}
              </div>

              <div className="overflow-x-auto no-scrollbar">
                <table className="w-full min-w-[600px] text-left border-collapse text-[14px]">
                  <thead>
                    <tr className="border-b border-rule text-[12px] font-medium text-muted">
                      <th className="py-3 pr-4">Capability</th>
                      <th className="py-3 px-3 text-ink">Khipu</th>
                      <th className="py-3 px-3">Mem0</th>
                      <th className="py-3 px-3">Zep</th>
                      <th className="py-3 px-3">Supermemory</th>
                      <th className="py-3 pl-3">Built-in IDE</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-rule border-b border-rule">
                    {FEATURE_ROWS.map((row) => (
                      <tr key={row.label}>
                        <td className="py-3.5 pr-4 text-ink-2">{row.label}</td>
                        {row.vals.map((val, i) => (
                          <td
                            key={`${row.label}-${i}`}
                            className={`py-3.5 ${i === row.vals.length - 1 ? 'pl-3' : 'px-3'} text-[13px] ${
                              i === 0
                                ? 'font-medium text-ok'
                                : val === 'No'
                                  ? 'text-muted'
                                  : 'text-ink-2'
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

          <p className="text-[12px] text-muted leading-relaxed max-w-[78ch]">
            Competitor latency and token numbers come from published LoCoMo evaluations (arXiv:2504.19413). Khipu numbers measure local retrieval on LoCoMo (1,536 questions) and LongMemEval_S (470 questions) with zero external AI API calls.
          </p>
        </div>
      </section>

      {/* Single concise Privacy & Closing band */}
      <section className="border-t border-rule py-20 sm:py-24 reveal-on-scroll">
        <div className="mx-auto max-w-[1080px] px-5 sm:px-8 flex flex-col sm:flex-row sm:items-end justify-between gap-8">
          <div className="max-w-[540px]">
            <Lock size={20} strokeWidth={1.8} className="text-cool mb-4" aria-hidden="true" />
            <h2 className="font-display text-[30px] sm:text-[38px] font-semibold leading-[1.1] text-ink">
              Private on your machine.
            </h2>
            <p className="mt-3 text-[16px] text-ink-2 leading-relaxed">
              Your code and notes are locked on your laptop before they sync. Local use is free forever.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <Button variant="primary" size="lg" onClick={handleStart}>
              <span>{user ? 'Open dashboard' : 'Get started free'}</span>
              <ArrowRight size={16} strokeWidth={2} aria-hidden="true" />
            </Button>
          </div>
        </div>
      </section>
    </div>
  );
}
