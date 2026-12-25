import React, { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowRight, ExternalLink, Check, Copy } from 'lucide-react';
import { Button } from './ui/Button.jsx';
import { Tabs, TabsList, TabsTrigger } from './ui/Tabs.jsx';
import { ShaderBanner } from './shaders/ShaderBanner.jsx';
import { ShaderCanvas } from './shaders/ShaderCanvas.jsx';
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
  { id: 'dreaming', label: 'Dreaming A/B' },
  { id: 'retrieval', label: 'Recall Modes' },
  { id: 'mab', label: 'MemoryAgentBench' },
  { id: 'personamem', label: 'PersonaMem' },
];

function BarRow({ label, note, pct, ratio, emphasis = false }) {
  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-baseline justify-between gap-2 text-[0.875rem]">
        <div className="flex flex-wrap items-baseline gap-2 min-w-0">
          <span className="font-medium text-foreground">{label}</span>
          {note && <span className="text-[0.8125rem] text-muted-foreground">{note}</span>}
        </div>
        <div className="flex items-baseline gap-3 font-mono tabular-nums shrink-0">
          {ratio && <span className="text-[0.75rem] text-muted-foreground">{ratio}</span>}
          <span className={`text-[0.875rem] font-medium ${emphasis ? 'text-primary' : 'text-foreground'}`}>
            {pct.toFixed(1)}%
          </span>
        </div>
      </div>
      <div className="h-2 w-full overflow-hidden rounded-full bg-surface-high/75">
        <motion.div
          initial={{ width: 0 }}
          whileInView={{ width: `${Math.min(100, Math.max(2, pct))}%` }}
          viewport={{ once: true, amount: 0.2 }}
          transition={{ duration: 0.5, ease: [0.2, 0, 0, 1] }}
          className={`h-full rounded-full ${emphasis ? 'bg-primary' : 'bg-foreground/75'}`}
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
      <ShaderBanner shaderId="dot-matrix" innerClassName="max-w-[72rem]">
        <div className="max-w-[44rem] space-y-4">
          <h1 className="text-[clamp(2.35rem,4.6vw,3.5rem)] font-medium leading-[1.06] tracking-[-0.035em] text-foreground">
            Measured in the open.{' '}
            <span className="text-primary">Built for real coding.</span>
          </h1>
          <p className="text-[1.0625rem] leading-[1.6] text-foreground/85 max-w-[56ch]">
            Tested across 2,827 unseen questions from four public memory benchmarks on a laptop
            CPU — no external servers required.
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

      <div className="mx-auto max-w-[72rem] px-5 sm:px-8 pb-24 space-y-20">
        {/* Clean open headline strip separated by hairlines — zero boxed-card clutter */}
        <section
          aria-label="Headline benchmark metrics"
          className="grid grid-cols-2 lg:grid-cols-4 gap-x-8 gap-y-6 border-y border-border/70 py-8"
        >
          {BENCHMARK_HEADLINE.map(({ id, value, label, sub }) => (
            <div key={id} className="space-y-1.5">
              <div className="font-mono text-[clamp(1.85rem,3vw,2.5rem)] font-medium tracking-[-0.04em] tabular-nums leading-none text-foreground">
                {value}
              </div>
              <div className="text-[0.875rem] font-medium text-foreground">{label}</div>
              <div className="text-[0.8125rem] text-muted-foreground">{sub}</div>
            </div>
          ))}
        </section>

        {/* Interactive suite explorer with subtle aurora spotlight on active panel */}
        <section aria-label="Detailed benchmark suites" className="space-y-7">
          <div className="flex flex-wrap items-end justify-between gap-5">
            <div className="space-y-1.5">
              <h2 className="text-[1.75rem] sm:text-[2rem] font-medium tracking-[-0.03em] text-foreground">
                Benchmark breakdown
              </h2>
              <p className="text-[0.9375rem] text-muted-foreground max-w-[54ch]">
                Recall accuracy, Dream consolidation gains, and graded answers are reported
                separately.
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
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.18, ease: [0.2, 0, 0, 1] }}
                className="aurora-strip rounded-[24px] p-6 sm:p-9"
              >
                <div aria-hidden="true" className="pointer-events-none absolute inset-0">
                  <ShaderCanvas shaderId="aurora" calmValue={0.14} className="w-full h-full" />
                  <div className="absolute inset-0 bg-gradient-to-b from-background/10 via-background/46 to-background/72 dark:from-background/8 dark:via-background/38 dark:to-background/68" />
                </div>

                <div className="relative z-10 space-y-8">
                <div className="flex flex-wrap items-end justify-between gap-6 border-b border-border/60 pb-6">
                  <div className="space-y-1">
                    <h3 className="text-[1.5rem] font-medium tracking-[-0.025em] text-foreground">
                      {LONGMEMEVAL_JUDGE.suite}
                    </h3>
                    <p className="text-[0.875rem] text-muted-foreground">
                      {LONGMEMEVAL_JUDGE.split}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-8 font-mono tabular-nums">
                    <div>
                      <div className="text-[2rem] font-medium text-foreground leading-none tracking-[-0.03em]">
                        {LONGMEMEVAL_JUDGE.combined.pct.toFixed(1)}%
                      </div>
                      <div className="text-[0.75rem] text-muted-foreground mt-1.5 font-sans">
                        Combined · {LONGMEMEVAL_JUDGE.combined.correct} of {LONGMEMEVAL_JUDGE.combined.total}
                      </div>
                    </div>
                    <div>
                      <div className="text-[2rem] font-medium text-primary leading-none tracking-[-0.03em]">
                        {LONGMEMEVAL_JUDGE.answerable.pct.toFixed(1)}%
                      </div>
                      <div className="text-[0.75rem] text-muted-foreground mt-1.5 font-sans">
                        Answerable · {LONGMEMEVAL_JUDGE.answerable.correct} of {LONGMEMEVAL_JUDGE.answerable.total}
                      </div>
                    </div>
                    <div>
                      <div className="text-[2rem] font-medium text-foreground leading-none tracking-[-0.03em]">
                        100%
                      </div>
                      <div className="text-[0.75rem] text-muted-foreground mt-1.5 font-sans">
                        Abstention · {LONGMEMEVAL_JUDGE.abstention.correct} of {LONGMEMEVAL_JUDGE.abstention.total}
                      </div>
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-x-12 gap-y-5">
                  {LONGMEMEVAL_JUDGE.categories.map((cat) => (
                    <BarRow
                      key={cat.key}
                      label={cat.name}
                      note={cat.note}
                      pct={cat.pct}
                      ratio={cat.ratio}
                      emphasis={cat.pct >= 88}
                    />
                  ))}
                </div>
                </div>
              </motion.div>
            )}

            {activeTab === 'locomo' && (
              <motion.div
                key="locomo"
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.18, ease: [0.2, 0, 0, 1] }}
                className="aurora-strip rounded-[24px] p-6 sm:p-9"
              >
                <div aria-hidden="true" className="pointer-events-none absolute inset-0">
                  <ShaderCanvas shaderId="aurora" calmValue={0.14} className="w-full h-full" />
                  <div className="absolute inset-0 bg-gradient-to-b from-background/10 via-background/46 to-background/72 dark:from-background/8 dark:via-background/38 dark:to-background/68" />
                </div>
                <div className="relative z-10 space-y-7">
                <div className="flex flex-wrap items-start justify-between gap-4 border-b border-border/60 pb-6">
                  <div className="space-y-1 max-w-[44ch]">
                    <h3 className="text-[1.5rem] font-medium tracking-[-0.025em] text-foreground">
                      {LOCOMO_JUDGE.suite}
                    </h3>
                    <p className="text-[0.875rem] text-muted-foreground">{LOCOMO_JUDGE.split}</p>
                  </div>
                  <div className="inline-flex flex-wrap items-center gap-0.5 rounded-[18px] sm:rounded-full bg-surface/90 border border-border/70 p-1">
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

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-8 border-b border-border/50 pb-6">
                  {[
                    {
                      label: 'Combined',
                      val: `${LOCOMO_JUDGE[locomoReader].combined.pct.toFixed(1)}%`,
                      sub: `${LOCOMO_JUDGE[locomoReader].combined.correct} of 639 questions`,
                      primary: true,
                    },
                    {
                      label: 'Standard questions',
                      val: `${LOCOMO_JUDGE[locomoReader].answerable.pct.toFixed(1)}%`,
                      sub: `${LOCOMO_JUDGE[locomoReader].answerable.correct} of 505`,
                    },
                    {
                      label: 'Trick questions caught',
                      val: `${LOCOMO_JUDGE[locomoReader].adversarial.pct.toFixed(1)}%`,
                      sub: `${LOCOMO_JUDGE[locomoReader].adversarial.correct} of 134`,
                    },
                  ].map((s) => (
                    <div key={s.label}>
                      <div
                        className={`font-mono text-[2rem] font-medium tabular-nums leading-none tracking-[-0.03em] ${
                          s.primary ? 'text-primary' : 'text-foreground'
                        }`}
                      >
                        {s.val}
                      </div>
                      <div className="text-[0.875rem] font-medium text-foreground mt-2">{s.label}</div>
                      <div className="text-[0.7812rem] text-muted-foreground">{s.sub}</div>
                    </div>
                  ))}
                </div>

                <div className="space-y-5">
                  {LOCOMO_JUDGE.categories.map((c) => (
                    <BarRow
                      key={c.name}
                      label={c.name}
                      note={`${c.total} questions`}
                      pct={c[locomoReader]}
                      emphasis={locomoReader === 'dreaming' && c.name === 'Dates & timing'}
                    />
                  ))}
                </div>

                <p className="text-[0.8438rem] leading-relaxed text-muted-foreground pt-2">
                  {LOCOMO_JUDGE.note}
                </p>
                </div>
              </motion.div>
            )}

            {activeTab === 'dreaming' && (
              <motion.div
                key="dreaming"
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.18, ease: [0.2, 0, 0, 1] }}
                className="aurora-strip rounded-[24px] p-6 sm:p-9"
              >
                <div aria-hidden="true" className="pointer-events-none absolute inset-0">
                  <ShaderCanvas shaderId="aurora" calmValue={0.14} className="w-full h-full" />
                  <div className="absolute inset-0 bg-gradient-to-b from-background/10 via-background/46 to-background/72 dark:from-background/8 dark:via-background/38 dark:to-background/68" />
                </div>
                <div className="relative z-10 space-y-8">
                <div className="space-y-1.5 border-b border-border/60 pb-6">
                  <h3 className="text-[1.5rem] font-medium tracking-[-0.025em] text-foreground">
                    Before and after Dreaming
                  </h3>
                  <p className="text-[0.875rem] text-muted-foreground max-w-[62ch]">
                    {DREAMING_AB.summary}
                  </p>
                </div>

                <div className="grid grid-cols-2 lg:grid-cols-4 gap-x-8 gap-y-5 border-b border-border/60 pb-7">
                  {DREAMING_AB.highlights.map((h) => (
                    <div key={h.label} className="space-y-1">
                      <div className="text-[0.75rem] text-muted-foreground">
                        {h.label} · {h.scope}
                      </div>
                      <div className="font-mono text-[1.125rem] font-medium tabular-nums text-foreground">
                        {h.value}
                      </div>
                      <div className="font-mono text-[0.7812rem] font-medium text-primary tabular-nums">
                        {h.delta}
                      </div>
                    </div>
                  ))}
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full min-w-[680px] text-left border-collapse text-[0.875rem]">
                    <thead>
                      <tr className="border-b border-border text-[0.75rem] font-medium text-muted-foreground">
                        <th className="py-3 pr-4 font-medium">Suite</th>
                        <th className="py-3 px-4 font-medium">Overall</th>
                        <th className="py-3 px-4 font-medium">Answerable</th>
                        <th className="py-3 px-4 font-medium">Safety &amp; cleanup</th>
                        <th className="py-3 pl-4 font-medium">Footprint &amp; speed</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/60">
                      {DREAMING_AB.suites.map((s) => (
                        <tr key={s.name}>
                          <td className="py-4 pr-4">
                            <div className="font-medium text-foreground">{s.name}</div>
                            <div className="text-[0.7812rem] text-muted-foreground">
                              {s.n} questions · {s.detail}
                            </div>
                          </td>
                          <td className="py-4 px-4 font-mono tabular-nums whitespace-nowrap">
                            <div className="font-medium text-foreground">{s.combined}</div>
                            <div className="text-[0.75rem] font-medium text-primary">
                              {s.combinedDelta}
                            </div>
                          </td>
                          <td className="py-4 px-4 font-mono tabular-nums text-foreground">
                            {s.answerable}
                          </td>
                          <td className="py-4 px-4 text-muted-foreground">{s.safety}</td>
                          <td className="py-4 pl-4 font-mono text-[0.8125rem] tabular-nums text-muted-foreground">
                            {s.footprint}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <p className="text-[0.8438rem] leading-relaxed text-muted-foreground">
                  {DREAMING_AB.note}
                </p>
                </div>
              </motion.div>
            )}

            {activeTab === 'retrieval' && (
              <motion.div
                key="retrieval"
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.18, ease: [0.2, 0, 0, 1] }}
                className="overflow-x-auto rounded-[24px] border border-border/70 bg-surface-low px-6 py-4"
              >
                <table className="w-full min-w-[700px] text-left border-collapse text-[0.875rem]">
                  <thead>
                    <tr className="border-b border-border text-[0.75rem] font-medium text-muted-foreground">
                      <th className="py-3.5 pr-5 font-medium">Mode</th>
                      <th className="py-3.5 px-4 font-medium">LongMemEval Top-1</th>
                      <th className="py-3.5 px-4 font-medium">LongMemEval Top-5</th>
                      <th className="py-3.5 px-4 font-medium">LoCoMo Top-1</th>
                      <th className="py-3.5 px-4 font-medium">LoCoMo Top-5</th>
                      <th className="py-3.5 px-4 font-medium">PersonaMem</th>
                      <th className="py-3.5 pl-4 font-medium">Lookup speed</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/60 font-mono tabular-nums">
                    {RETRIEVAL_ABLATION.map((row) => (
                      <tr key={row.tier}>
                        <td className="py-4 pr-5 font-sans">
                          <div className="flex items-center gap-2 font-medium text-foreground">
                            <span>{row.tier}</span>
                            {row.highlight && (
                              <span className="text-[0.7188rem] font-medium text-primary">
                                Default
                              </span>
                            )}
                          </div>
                          <div className="text-[0.7812rem] text-muted-foreground">{row.note}</div>
                        </td>
                        <td className={`py-4 px-4 ${row.highlight ? 'font-medium text-primary' : 'text-foreground'}`}>
                          {row.lmeR1}
                        </td>
                        <td className="py-4 px-4 text-foreground">{row.lmeR5}</td>
                        <td className={`py-4 px-4 ${row.highlight ? 'font-medium text-primary' : 'text-foreground'}`}>
                          {row.locR1}
                        </td>
                        <td className="py-4 px-4 text-foreground">{row.locR5}</td>
                        <td className="py-4 px-4 text-foreground">{row.pmAcc}</td>
                        <td className="py-4 pl-4 text-foreground">{row.p50}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </motion.div>
            )}

            {activeTab === 'mab' && (
              <motion.div
                key="mab"
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.18, ease: [0.2, 0, 0, 1] }}
                className="overflow-x-auto rounded-[24px] border border-border/70 bg-surface-low px-6 py-4"
              >
                <table className="w-full min-w-[640px] text-left border-collapse text-[0.875rem]">
                  <thead>
                    <tr className="border-b border-border text-[0.75rem] font-medium text-muted-foreground">
                      <th className="py-3.5 pr-5 font-medium">Skill</th>
                      <th className="py-3.5 px-4 font-medium">Questions</th>
                      <th className="py-3.5 px-4 font-medium">Found in Top-5</th>
                      <th className="py-3.5 px-4 font-medium">Found in Top-10</th>
                      <th className="py-3.5 px-4 font-medium">Detail</th>
                      <th className="py-3.5 pl-4 font-medium">Speed</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/60 font-mono tabular-nums">
                    {MAB_SPLITS.map((row) => (
                      <tr key={row.split}>
                        <td className="py-4 pr-5 font-sans font-medium text-foreground">
                          {row.split}
                        </td>
                        <td className="py-4 px-4 text-muted-foreground">{row.n}</td>
                        <td className="py-4 px-4 font-medium text-foreground">{row.ans5}</td>
                        <td className="py-4 px-4 text-foreground">{row.ans10}</td>
                        <td className="py-4 px-4 font-sans text-muted-foreground">{row.detail}</td>
                        <td className="py-4 pl-4 text-foreground">{row.p50}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </motion.div>
            )}

            {activeTab === 'personamem' && (
              <motion.div
                key="personamem"
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.18, ease: [0.2, 0, 0, 1] }}
                className="rounded-[24px] border border-border/70 bg-surface-low p-6 sm:p-9 space-y-6"
              >
                <div className="border-b border-border/60 pb-5">
                  <h3 className="text-[1.5rem] font-medium tracking-[-0.025em] text-foreground">
                    {PERSONAMEM_STATS.dataset}
                  </h3>
                  <p className="mt-1 text-[0.875rem] text-muted-foreground">
                    {PERSONAMEM_STATS.questions} unseen preference questions ·{' '}
                    {PERSONAMEM_STATS.compressionPct}% shorter context · {PERSONAMEM_STATS.p50Ms} ms
                    per lookup
                  </p>
                </div>
                <div className="space-y-5">
                  <BarRow label="Vigill memory engine" note="Default" pct={PERSONAMEM_STATS.defaultEngine} emphasis />
                  <BarRow label="Standard offline engine" pct={PERSONAMEM_STATS.standard} />
                  <BarRow label="Lightweight mode" pct={PERSONAMEM_STATS.light} />
                  <BarRow label="Random guessing" note="4 choices" pct={PERSONAMEM_STATS.randomBaseline} />
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </section>

        {/* Balanced comparison: Vigill vs Cognee */}
        <section aria-label="Vigill vs Cognee comparison" className="space-y-6 border-t border-border/70 pt-14">
          <div className="space-y-1.5 max-w-[44rem]">
            <h2 className="text-[1.75rem] sm:text-[2rem] font-medium tracking-[-0.03em] text-foreground">
              Vigill vs Cognee
            </h2>
            <p className="text-[0.9375rem] text-muted-foreground">
              Cognee excels as a broad knowledge-graph platform for company-wide data. Vigill
              focuses on a lightweight, local-first workflow for everyday coding.
            </p>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[680px] text-left border-collapse text-[0.875rem]">
              <thead>
                <tr className="border-b border-border text-[0.75rem] font-medium text-muted-foreground">
                  <th className="py-3.5 pr-5 font-medium">Area</th>
                  <th className="py-3.5 px-5 font-medium text-primary">Vigill</th>
                  <th className="py-3.5 px-5 font-medium">Cognee</th>
                  <th className="py-3.5 pl-5 font-medium">When to pick</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {COGNEE_COMPARISON.map((row) => (
                  <tr key={row.dimension}>
                    <td className="py-4 pr-5 font-medium text-foreground">{row.dimension}</td>
                    <td className="py-4 px-5 font-medium text-foreground">{row.vigill}</td>
                    <td className="py-4 px-5 text-muted-foreground">{row.cognee}</td>
                    <td className="py-4 pl-5 text-muted-foreground">{row.bestFor}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* Methodology — clean 3-column open layout without card bloat */}
        <section className="space-y-5 border-t border-border/70 pt-14">
          <h2 className="text-[1.25rem] font-medium tracking-[-0.02em] text-foreground">
            How we measure
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-8 text-[0.875rem] text-muted-foreground leading-relaxed">
            <div>
              <strong className="block font-medium text-foreground mb-1">Unseen questions</strong>
              Every score is measured on questions held strictly outside tuning across
              LongMemEval, LoCoMo, PersonaMem, and MemoryAgentBench.
            </div>
            <div>
              <strong className="block font-medium text-foreground mb-1">Full conversations</strong>
              Retrieved memories are passed to the grading model in full rather than clipped,
              matching real coding sessions.
            </div>
            <div>
              <strong className="block font-medium text-foreground mb-1">Clear separation</strong>
              Search accuracy, lookup speed, and AI-graded answers are reported separately so each
              number means one exact thing.
            </div>
          </div>
        </section>

        {/* Independent AI check */}
        <section className="rounded-[24px] border border-border/70 bg-surface-low p-7 sm:p-9 space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-1 max-w-[44ch]">
              <h2 className="text-[1.375rem] font-medium tracking-[-0.025em] text-foreground">
                Ask an AI assistant to compare both tools
              </h2>
              <p className="text-[0.875rem] text-muted-foreground">
                Run the same neutral comparison prompt in any assistant.
              </p>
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
          <p className="text-[0.8438rem] leading-relaxed text-muted-foreground max-w-[78ch]">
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

        {/* Bottom CTA with real animated aurora backdrop */}
        <section className="aurora-strip flex flex-wrap items-center justify-between gap-6 rounded-[24px] p-7 sm:p-9">
          <div aria-hidden="true" className="pointer-events-none absolute inset-0">
            <ShaderCanvas shaderId="aurora" calmValue={0.12} className="w-full h-full" />
            <div className="absolute inset-0 bg-gradient-to-r from-background/78 via-background/42 to-background/12 dark:from-background/70 dark:via-background/32 dark:to-transparent" />
          </div>
          <div className="relative z-10 space-y-1">
            <h2 className="text-[1.375rem] font-medium tracking-[-0.02em] text-foreground">
              Try Vigill on your own projects
            </h2>
            <p className="text-[0.9375rem] text-muted-foreground">
              Free locally forever. Sync two devices free with end-to-end encryption.
            </p>
          </div>
          <div className="relative z-10 flex flex-wrap items-center gap-3">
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
