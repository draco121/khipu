import React, { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowRight,
  ExternalLink,
  ShieldCheck,
  Sparkles,
  Check,
  Copy,
} from 'lucide-react';
import { Button } from './ui/Button.jsx';
import { Badge } from './ui/Badge.jsx';
import { Tabs, TabsList, TabsTrigger } from './ui/Tabs.jsx';
import { ShaderBanner } from './shaders/ShaderBanner.jsx';
import { CardBackdropArt } from './gemini/CardBackdropArt.jsx';
import {
  ASK_AI_PROMPT,
  BENCHMARK_HEADLINE,
  COGNEE_COMPARISON,
  DREAMING_AB,
  LOCOMO_JUDGE,
  LONGMEMEVAL_JUDGE,
  MAB_SPLITS,
  PERSONAMEM_STATS,
  RETRIEVAL_ABLATION,
} from '../lib/benchmarks.js';

const BENCH_TABS = [
  { id: 'longmemeval', label: 'LongMemEval' },
  { id: 'locomo', label: 'LoCoMo' },
  { id: 'dreaming', label: 'Episodic Dreaming' },
  { id: 'retrieval', label: 'Recall Modes' },
  { id: 'mab', label: 'MemoryAgentBench' },
  { id: 'personamem', label: 'PersonaMem' },
];

function BarRow({ label, note, pct, ratio, tone = 'primary' }) {
  const barBg =
    tone === 'ok'
      ? 'bg-ok'
      : tone === 'muted'
        ? 'bg-muted-foreground/45'
        : 'bg-primary';
  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-baseline justify-between gap-2 text-[0.875rem]">
        <div className="flex flex-wrap items-baseline gap-2">
          <span className="font-medium text-foreground">{label}</span>
          {note && <span className="text-[0.7812rem] text-muted-foreground">{note}</span>}
        </div>
        <div className="flex items-baseline gap-2.5 font-mono tabular-nums">
          {ratio && <span className="text-[0.75rem] text-muted-foreground">{ratio}</span>}
          <span className="text-[0.875rem] font-medium text-foreground">{pct.toFixed(1)}%</span>
        </div>
      </div>
      <div className="h-2.5 w-full overflow-hidden rounded-full bg-surface">
        <motion.div
          initial={{ width: 0 }}
          whileInView={{ width: `${Math.min(100, Math.max(2, pct))}%` }}
          viewport={{ once: true, amount: 0.2 }}
          transition={{ duration: 0.55, ease: [0.2, 0, 0, 1] }}
          className={`h-full rounded-full ${barBg}`}
        />
      </div>
    </div>
  );
}

export default function BenchmarksPage({ onNavigate, copiedId, onCopy }) {
  const [activeTab, setActiveTab] = useState('longmemeval');
  const [locomoReader, setLocomoReader] = useState('dreaming');

  const encodedPrompt = encodeURIComponent(ASK_AI_PROMPT);

  return (
    <div className="bg-background text-foreground">
      <ShaderBanner shaderId="dot-matrix" innerClassName="max-w-[75rem]">
        <div className="max-w-[46rem] space-y-4">
          <h1 className="text-[clamp(2.35rem,4.6vw,3.6rem)] font-medium leading-[1.06] tracking-[-0.03em] text-foreground">
            Measured in the open.{' '}
            <span className="text-primary">Built for real coding.</span>
          </h1>
          <p className="text-[1.0625rem] leading-[1.6] text-foreground/85 max-w-[58ch]">
            We tested Vigill across{' '}
            <strong className="font-medium text-foreground">2,827 unseen questions</strong> from
            four public memory benchmarks — running locally on a standard laptop CPU, with no extra
            servers required.
          </p>
          <div className="flex flex-wrap items-center gap-3 pt-2">
            <Button variant="primary" size="md" onClick={() => onNavigate?.('app-home')}>
              <span>Try Vigill free</span>
              <ArrowRight size={15} strokeWidth={1.9} aria-hidden="true" />
            </Button>
            <Button variant="secondary" size="md" onClick={() => onNavigate?.('features')}>
              <span>How it works</span>
            </Button>
          </div>
        </div>
      </ShaderBanner>

      <div className="mx-auto max-w-[75rem] px-5 sm:px-8 pb-24 space-y-20">
        {/* Headline proof strip */}
        <section aria-label="Headline benchmark metrics" className="grid grid-cols-2 lg:grid-cols-4 gap-4 -mt-4">
          {BENCHMARK_HEADLINE.map(({ id, value, label, sub, art }) => (
            <div
              key={id}
              className="group relative overflow-hidden rounded-[22px] border border-border/70 bg-surface-low p-6 min-h-[10.5rem] flex flex-col justify-end"
            >
              <CardBackdropArt variant={art} />
              <div className="relative z-10">
                <div className="text-[clamp(1.7rem,2.6vw,2.35rem)] font-medium tracking-[-0.035em] tabular-nums leading-none text-foreground">
                  {value}
                </div>
                <div className="mt-2 text-[0.875rem] font-medium text-foreground">{label}</div>
                <div className="mt-0.5 text-[0.75rem] text-muted-foreground">{sub}</div>
              </div>
            </div>
          ))}
        </section>

        {/* Interactive suite explorer */}
        <section aria-label="Detailed benchmark suites" className="space-y-6">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div className="space-y-1.5">
              <h2 className="text-[1.75rem] sm:text-[2rem] font-medium tracking-[-0.025em] text-foreground">
                Public benchmark results
              </h2>
              <p className="text-[0.9375rem] text-muted-foreground max-w-[56ch]">
                We separate how well Vigill finds the right memories from how well an answer model
                reads them, so the picture stays clear and honest.
              </p>
            </div>
            <Tabs value={activeTab} onValueChange={setActiveTab}>
              <TabsList variant="pill" className="flex-wrap rounded-[20px] sm:rounded-full">
                {BENCH_TABS.map((t) => (
                  <TabsTrigger key={t.id} value={t.id} variant="pill">
                    {t.label}
                  </TabsTrigger>
                ))}
              </TabsList>
            </Tabs>
          </div>

          <AnimatePresence mode="wait" initial={false}>
            {activeTab === 'longmemeval' && (
              <motion.div
                key="longmemeval"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.18, ease: [0.2, 0, 0, 1] }}
                className="rounded-[20px] border border-border/70 bg-surface-low p-6 sm:p-8 space-y-7"
              >
                <div className="flex flex-wrap items-start justify-between gap-4 border-b border-border/60 pb-5">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-[1.375rem] font-medium text-foreground">
                        {LONGMEMEVAL_JUDGE.suite}
                      </h3>
                      <Badge variant="ok">AI-graded QA</Badge>
                    </div>
                    <p className="text-[0.875rem] text-muted-foreground">
                      {LONGMEMEVAL_JUDGE.split} · Answer &amp; judge model: {LONGMEMEVAL_JUDGE.judge}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-6 font-mono tabular-nums">
                    <div>
                      <div className="text-[1.5rem] font-medium text-foreground leading-none">
                        {LONGMEMEVAL_JUDGE.combined.pct.toFixed(1)}%
                      </div>
                      <div className="text-[0.7188rem] text-muted-foreground mt-1">
                        Combined ({LONGMEMEVAL_JUDGE.combined.correct}/{LONGMEMEVAL_JUDGE.combined.total})
                      </div>
                    </div>
                    <div>
                      <div className="text-[1.5rem] font-medium text-primary leading-none">
                        {LONGMEMEVAL_JUDGE.answerable.pct.toFixed(1)}%
                      </div>
                      <div className="text-[0.7188rem] text-muted-foreground mt-1">
                        Answerable ({LONGMEMEVAL_JUDGE.answerable.correct}/{LONGMEMEVAL_JUDGE.answerable.total})
                      </div>
                    </div>
                    <div>
                      <div className="text-[1.5rem] font-medium text-ok leading-none">
                        100%
                      </div>
                      <div className="text-[0.7188rem] text-muted-foreground mt-1">
                        Abstention ({LONGMEMEVAL_JUDGE.abstention.correct}/{LONGMEMEVAL_JUDGE.abstention.total})
                      </div>
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-x-10 gap-y-5">
                  {LONGMEMEVAL_JUDGE.categories.map((cat) => (
                    <BarRow
                      key={cat.key}
                      label={cat.name}
                      note={cat.note}
                      pct={cat.pct}
                      ratio={cat.ratio}
                      tone={cat.key === 'abstention' ? 'ok' : 'primary'}
                    />
                  ))}
                </div>
              </motion.div>
            )}

            {activeTab === 'locomo' && (
              <motion.div
                key="locomo"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.18, ease: [0.2, 0, 0, 1] }}
                className="rounded-[20px] border border-border/70 bg-surface-low p-6 sm:p-8 space-y-6"
              >
                <div className="flex flex-wrap items-start justify-between gap-4 border-b border-border/60 pb-5">
                  <div className="space-y-1 max-w-[44ch]">
                    <h3 className="text-[1.375rem] font-medium text-foreground">
                      {LOCOMO_JUDGE.suite}
                    </h3>
                    <p className="text-[0.875rem] text-muted-foreground">{LOCOMO_JUDGE.split}</p>
                  </div>
                  <div className="inline-flex flex-wrap items-center gap-0.5 rounded-[18px] sm:rounded-full bg-surface border border-border/70 p-1">
                    {[
                      { id: 'dreaming', label: 'With Dreaming' },
                      { id: 'flash', label: 'Raw · stronger reader' },
                      { id: 'flashLite', label: 'Raw · lighter reader' },
                    ].map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        aria-pressed={locomoReader === opt.id}
                        onClick={() => setLocomoReader(opt.id)}
                        className={`rounded-full px-3.5 py-1.5 text-[0.7812rem] font-medium transition-colors cursor-pointer ${
                          locomoReader === opt.id
                            ? 'bg-primary-container text-on-primary-container'
                            : 'text-muted-foreground hover:text-foreground'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  {[
                    {
                      label: 'Combined (639)',
                      val: `${LOCOMO_JUDGE[locomoReader].combined.pct.toFixed(1)}%`,
                      sub: `${LOCOMO_JUDGE[locomoReader].combined.correct} / 639`,
                    },
                    {
                      label: 'Standard questions (505)',
                      val: `${LOCOMO_JUDGE[locomoReader].answerable.pct.toFixed(1)}%`,
                      sub: `${LOCOMO_JUDGE[locomoReader].answerable.correct} / 505`,
                    },
                    {
                      label: 'Trick questions caught (134)',
                      val: `${LOCOMO_JUDGE[locomoReader].adversarial.pct.toFixed(1)}%`,
                      sub: `${LOCOMO_JUDGE[locomoReader].adversarial.correct} / 134`,
                    },
                  ].map((s) => (
                    <div
                      key={s.label}
                      className="rounded-[14px] border border-border/60 bg-background p-4"
                    >
                      <div className="font-mono text-[1.5rem] font-medium text-foreground tabular-nums">
                        {s.val}
                      </div>
                      <div className="text-[0.8438rem] font-medium text-foreground mt-1">
                        {s.label}
                      </div>
                      <div className="font-mono text-[0.75rem] text-muted-foreground">{s.sub}</div>
                    </div>
                  ))}
                </div>

                <div className="space-y-4">
                  {LOCOMO_JUDGE.categories.map((c) => (
                    <BarRow
                      key={c.name}
                      label={c.name}
                      note={`${c.total} questions`}
                      pct={c[locomoReader]}
                      tone={c.name.startsWith('Misleading') ? 'ok' : 'primary'}
                    />
                  ))}
                </div>

                <p className="text-[0.8125rem] leading-relaxed text-muted-foreground border-t border-border/60 pt-4">
                  {LOCOMO_JUDGE.note}
                </p>
              </motion.div>
            )}

            {activeTab === 'dreaming' && (
              <motion.div
                key="dreaming"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.18, ease: [0.2, 0, 0, 1] }}
                className="rounded-[20px] border border-border/70 bg-surface-low p-6 sm:p-8 space-y-6"
              >
                <div className="space-y-1.5 border-b border-border/60 pb-5">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-[1.375rem] font-medium text-foreground">
                      Before &amp; after automatic Dreaming
                    </h3>
                    <Badge variant="ok">Blind A/B · Gemini Flash</Badge>
                  </div>
                  <p className="text-[0.875rem] text-muted-foreground max-w-[64ch]">
                    {DREAMING_AB.summary}
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  {DREAMING_AB.highlights.map((h) => (
                    <div
                      key={h.label}
                      className="rounded-[14px] border border-border/60 bg-background p-4 space-y-1"
                    >
                      <div className="text-[0.75rem] text-muted-foreground">{h.label}</div>
                      <div className="font-mono text-[1rem] font-medium tabular-nums text-foreground">
                        {h.value}
                      </div>
                      <Badge variant="ok">{h.delta}</Badge>
                    </div>
                  ))}
                </div>

                <div className="overflow-x-auto rounded-[16px] border border-border/60 bg-background">
                  <table className="w-full min-w-[720px] text-left border-collapse text-[0.8438rem]">
                    <thead>
                      <tr className="border-b border-border bg-surface/60 font-mono text-[0.7188rem] uppercase tracking-[0.05em] text-muted-foreground">
                        <th className="py-3 px-4 font-medium">Benchmark</th>
                        <th className="py-3 px-4 font-medium">Overall (raw → Dreamed)</th>
                        <th className="py-3 px-4 font-medium">Answerable</th>
                        <th className="py-3 px-4 font-medium">Safety / cleanup</th>
                        <th className="py-3 px-4 font-medium">Size &amp; speed</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/60">
                      {DREAMING_AB.suites.map((s) => (
                        <tr key={s.name}>
                          <td className="py-3.5 px-4">
                            <div className="font-medium text-foreground">{s.name}</div>
                            <div className="text-[0.75rem] text-muted-foreground">
                              {s.n} unseen questions · {s.detail}
                            </div>
                          </td>
                          <td className="py-3.5 px-4 font-mono tabular-nums whitespace-nowrap">
                            <div className="font-medium text-foreground">{s.combined}</div>
                            <div className="text-[0.75rem] text-ok font-medium">
                              {s.combinedDelta}
                            </div>
                          </td>
                          <td className="py-3.5 px-4 font-mono tabular-nums text-foreground">
                            {s.answerable}
                          </td>
                          <td className="py-3.5 px-4 text-muted-foreground">{s.safety}</td>
                          <td className="py-3.5 px-4 font-mono text-[0.7812rem] tabular-nums text-muted-foreground">
                            {s.footprint}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <p className="text-[0.8125rem] leading-relaxed text-muted-foreground border-t border-border/60 pt-4">
                  {DREAMING_AB.note}
                </p>
              </motion.div>
            )}

            {activeTab === 'retrieval' && (
              <motion.div
                key="retrieval"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.18, ease: [0.2, 0, 0, 1] }}
                className="overflow-x-auto rounded-[20px] border border-border/70 bg-surface-low"
              >
                <table className="w-full min-w-[720px] text-left border-collapse text-[0.875rem]">
                  <thead>
                    <tr className="border-b border-border bg-surface/60 font-mono text-[0.7188rem] uppercase tracking-[0.05em] text-muted-foreground">
                      <th className="py-3.5 px-5 font-medium">Mode (no AI calls on search)</th>
                      <th className="py-3.5 px-4 font-medium">LongMemEval Top-1</th>
                      <th className="py-3.5 px-4 font-medium">LongMemEval Top-5</th>
                      <th className="py-3.5 px-4 font-medium">LoCoMo Top-1</th>
                      <th className="py-3.5 px-4 font-medium">LoCoMo Top-5</th>
                      <th className="py-3.5 px-4 font-medium">PersonaMem</th>
                      <th className="py-3.5 px-5 font-medium">Typical speed</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/70 font-mono tabular-nums">
                    {RETRIEVAL_ABLATION.map((row) => (
                      <tr
                        key={row.tier}
                        className={row.highlight ? 'bg-primary-container/30' : ''}
                      >
                        <td className="py-4 px-5 font-sans">
                          <div className="flex items-center gap-2 font-medium text-foreground">
                            <span>{row.tier}</span>
                            {row.highlight && <Badge variant="accent">Default</Badge>}
                          </div>
                          <div className="text-[0.75rem] text-muted-foreground">{row.note}</div>
                        </td>
                        <td className="py-4 px-4 font-medium text-foreground">{row.lmeR1}</td>
                        <td className="py-4 px-4 text-foreground">{row.lmeR5}</td>
                        <td className="py-4 px-4 font-medium text-foreground">{row.locR1}</td>
                        <td className="py-4 px-4 text-foreground">{row.locR5}</td>
                        <td className="py-4 px-4 text-foreground">{row.pmAcc}</td>
                        <td className="py-4 px-5 text-ok font-medium">{row.p50}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </motion.div>
            )}

            {activeTab === 'mab' && (
              <motion.div
                key="mab"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.18, ease: [0.2, 0, 0, 1] }}
                className="overflow-x-auto rounded-[20px] border border-border/70 bg-surface-low"
              >
                <table className="w-full min-w-[660px] text-left border-collapse text-[0.875rem]">
                  <thead>
                    <tr className="border-b border-border bg-surface/60 font-mono text-[0.7188rem] uppercase tracking-[0.05em] text-muted-foreground">
                      <th className="py-3.5 px-5 font-medium">MemoryAgentBench Skill</th>
                      <th className="py-3.5 px-4 font-medium">Questions</th>
                      <th className="py-3.5 px-4 font-medium">Found in Top-5</th>
                      <th className="py-3.5 px-4 font-medium">Found in Top-10</th>
                      <th className="py-3.5 px-4 font-medium">Notes</th>
                      <th className="py-3.5 px-5 font-medium">Speed</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/70 font-mono tabular-nums">
                    {MAB_SPLITS.map((row) => (
                      <tr key={row.split}>
                        <td className="py-4 px-5 font-sans font-medium text-foreground">
                          {row.split}
                        </td>
                        <td className="py-4 px-4 text-muted-foreground">{row.n}</td>
                        <td className="py-4 px-4 font-medium text-foreground">{row.ans5}</td>
                        <td className="py-4 px-4 text-foreground">{row.ans10}</td>
                        <td className="py-4 px-4 font-sans text-muted-foreground">{row.detail}</td>
                        <td className="py-4 px-5 text-foreground">{row.p50}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </motion.div>
            )}

            {activeTab === 'personamem' && (
              <motion.div
                key="personamem"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.18, ease: [0.2, 0, 0, 1] }}
                className="rounded-[20px] border border-border/70 bg-surface-low p-6 sm:p-8 space-y-6"
              >
                <div className="flex flex-wrap items-start justify-between gap-4 border-b border-border/60 pb-5">
                  <div>
                    <h3 className="text-[1.375rem] font-medium text-foreground">
                      {PERSONAMEM_STATS.dataset}
                    </h3>
                    <p className="text-[0.875rem] text-muted-foreground">
                      {PERSONAMEM_STATS.questions} unseen preference questions ·{' '}
                      {PERSONAMEM_STATS.compressionPct}% shorter context · ~{PERSONAMEM_STATS.p50Ms} ms
                      per lookup
                    </p>
                  </div>
                </div>
                <div className="space-y-4">
                  <BarRow label="Vigill memory engine (default)" pct={PERSONAMEM_STATS.defaultEngine} tone="primary" />
                  <BarRow label="Standard offline engine" pct={PERSONAMEM_STATS.standard} tone="primary" />
                  <BarRow label="Lightweight mode" pct={PERSONAMEM_STATS.light} tone="muted" />
                  <BarRow label="Random guessing (4 choices)" pct={PERSONAMEM_STATS.randomBaseline} tone="muted" />
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </section>

        {/* Balanced comparison: Vigill vs Cognee */}
        <section aria-label="Vigill vs Cognee comparison" className="space-y-6 border-t border-border pt-14">
          <div className="space-y-1.5 max-w-[46rem]">
            <h2 className="text-[1.75rem] sm:text-[2rem] font-medium tracking-[-0.025em] text-foreground">
              Vigill vs Cognee
            </h2>
            <p className="text-[0.9375rem] text-muted-foreground">
              Both tools give AI lasting memory, built around different trade-offs. Cognee excels
              as a broad knowledge-graph platform for company-wide data; Vigill focuses on a
              lightweight, local-first experience for everyday coding.
            </p>
          </div>

          <div className="overflow-x-auto rounded-[20px] border border-border/70 bg-surface-low">
            <table className="w-full min-w-[700px] text-left border-collapse text-[0.875rem]">
              <thead>
                <tr className="border-b border-border bg-surface/60 font-mono text-[0.7188rem] uppercase tracking-[0.05em] text-muted-foreground">
                  <th className="py-3.5 px-5 font-medium">Area</th>
                  <th className="py-3.5 px-5 font-medium text-primary">Vigill</th>
                  <th className="py-3.5 px-5 font-medium">Cognee</th>
                  <th className="py-3.5 px-5 font-medium">How to choose</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/70">
                {COGNEE_COMPARISON.map((row) => (
                  <tr key={row.dimension}>
                    <td className="py-3.5 px-5 font-medium text-foreground">{row.dimension}</td>
                    <td className="py-3.5 px-5 font-medium text-foreground bg-primary-container/20">
                      <span className="inline-flex items-start gap-2">
                        <Check size={15} strokeWidth={2.4} className="mt-0.5 shrink-0 text-ok" aria-hidden="true" />
                        <span>{row.vigill}</span>
                      </span>
                    </td>
                    <td className="py-3.5 px-5 text-muted-foreground">{row.cognee}</td>
                    <td className="py-3.5 px-5 text-muted-foreground">{row.bestFor}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* Methodology card (single clean editorial surface, zero exposed internal commands) */}
        <section className="rounded-[20px] border border-border/70 bg-surface-low p-6 sm:p-8 space-y-4">
          <div className="flex items-center gap-2 text-[1.125rem] font-medium text-foreground">
            <ShieldCheck size={18} strokeWidth={1.9} className="text-ok" aria-hidden="true" />
            <h3>How we measure</h3>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6 text-[0.875rem] text-muted-foreground leading-relaxed">
            <div>
              <strong className="block font-medium text-foreground mb-1">Unseen test questions</strong>
              Every headline score is measured on questions held strictly outside tuning — across
              LongMemEval, LoCoMo, PersonaMem, and MemoryAgentBench.
            </div>
            <div>
              <strong className="block font-medium text-foreground mb-1">Full conversations</strong>
              Retrieved memories are handed to the grading model in full rather than clipped to fit
              small limits, matching real-world assistant sessions.
            </div>
            <div>
              <strong className="block font-medium text-foreground mb-1">Clear labeling</strong>
              Search accuracy, speed, and AI-graded answer quality are always reported separately so
              you know exactly what each number means.
            </div>
          </div>
        </section>

        {/* Independent AI check */}
        <section className="rounded-[22px] border border-border/70 bg-surface-low p-7 sm:p-9 space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-1.5 max-w-[46ch]">
              <div className="inline-flex items-center gap-1.5 text-[0.8125rem] font-medium text-primary">
                <Sparkles size={15} strokeWidth={2} aria-hidden="true" />
                <span>Second opinion</span>
              </div>
              <h2 className="text-[1.5rem] font-medium tracking-[-0.02em] text-foreground">
                Ask an AI assistant to compare both tools
              </h2>
            </div>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => onCopy?.('ask-ai-prompt', ASK_AI_PROMPT)}
            >
              {copiedId === 'ask-ai-prompt' ? (
                <>
                  <Check size={14} strokeWidth={2.2} aria-hidden="true" />
                  <span>Prompt copied</span>
                </>
              ) : (
                <>
                  <Copy size={14} strokeWidth={1.9} aria-hidden="true" />
                  <span>Copy prompt</span>
                </>
              )}
            </Button>
          </div>
          <p className="rounded-[14px] border border-border/60 bg-background p-4 text-[0.8438rem] leading-relaxed text-muted-foreground">
            {ASK_AI_PROMPT}
          </p>
          <div className="flex flex-wrap items-center gap-2.5">
            {[
              { name: 'Ask ChatGPT', href: `https://chatgpt.com/?q=${encodedPrompt}` },
              { name: 'Ask Perplexity', href: `https://www.perplexity.ai/search?q=${encodedPrompt}` },
              { name: 'Ask Claude', href: `https://claude.ai/new?q=${encodedPrompt}` },
            ].map((link) => (
              <a
                key={link.name}
                href={link.href}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-full border border-border bg-background px-4 py-2 text-[0.8125rem] font-medium text-foreground hover:border-primary/50 hover:text-primary transition-colors"
              >
                <span>{link.name}</span>
                <ExternalLink size={12} strokeWidth={1.9} aria-hidden="true" />
              </a>
            ))}
          </div>
        </section>

        {/* Bottom CTA */}
        <section className="flex flex-wrap items-center justify-between gap-6 rounded-[20px] border border-primary/30 bg-primary-container/35 p-7 sm:p-9">
          <div className="space-y-1">
            <h2 className="text-[1.375rem] font-medium text-foreground">
              Try Vigill on your own projects
            </h2>
            <p className="text-[0.9375rem] text-muted-foreground">
              Free locally forever. Sync two devices free with end-to-end encryption.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Button variant="primary" size="md" onClick={() => onNavigate?.('app-home')}>
              <span>Start free</span>
              <ArrowRight size={15} strokeWidth={2} aria-hidden="true" />
            </Button>
            <Button variant="secondary" size="md" onClick={() => onNavigate?.('pricing')}>
              <span>View pricing</span>
            </Button>
          </div>
        </section>
      </div>
    </div>
  );
}
