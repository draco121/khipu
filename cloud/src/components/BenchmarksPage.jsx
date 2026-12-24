import React, { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowRight,
  Check,
  Copy,
  ExternalLink,
  ShieldCheck,
  Sparkles,
  Terminal,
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
  LOCOMO_JUDGE,
  LONGMEMEVAL_JUDGE,
  MAB_SPLITS,
  PERSONAMEM_STATS,
  REPRODUCE_CMD,
  RETRIEVAL_ABLATION,
} from '../lib/benchmarks.js';

const BENCH_TABS = [
  { id: 'longmemeval', label: 'LongMemEval_S' },
  { id: 'locomo', label: 'LoCoMo-10' },
  { id: 'retrieval', label: 'Zero-LLM Retrieval' },
  { id: 'mab', label: 'MemoryAgentBench' },
  { id: 'personamem', label: 'PersonaMem-32k' },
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
  const [locomoReader, setLocomoReader] = useState('flash');

  const encodedPrompt = encodeURIComponent(ASK_AI_PROMPT);

  return (
    <div className="bg-background text-foreground">
      <ShaderBanner shaderId="dot-matrix" innerClassName="max-w-[75rem]">
        <div className="max-w-[46rem] space-y-4">
          <h1 className="text-[clamp(2.35rem,4.6vw,3.6rem)] font-medium leading-[1.06] tracking-[-0.03em] text-foreground">
            Measured in the open.{' '}
            <span className="text-primary">Zero cherry-picking.</span>
          </h1>
          <p className="text-[1.0625rem] leading-[1.6] text-foreground/85 max-w-[60ch]">
            Every number below comes from running Vigill on{' '}
            <strong className="font-medium text-foreground">2,827 held-out questions</strong>{' '}
            across four public memory benchmarks — pure Rust on CPU, 31 MB offline{' '}
            <code className="font-mono text-[0.9em]">i8</code> model, zero LLM-on-write, and zero
            validation leakage.
          </p>
          <div className="flex flex-wrap items-center gap-3 pt-2">
            <Button
              variant="primary"
              size="md"
              onClick={() => onCopy?.('bench-repro-top', REPRODUCE_CMD)}
            >
              {copiedId === 'bench-repro-top' ? (
                <>
                  <Check size={15} strokeWidth={2.2} aria-hidden="true" />
                  <span>Command copied</span>
                </>
              ) : (
                <>
                  <Terminal size={15} strokeWidth={1.9} aria-hidden="true" />
                  <span>Copy reproduce command</span>
                </>
              )}
            </Button>
            <Button variant="secondary" size="md" onClick={() => onNavigate?.('features')}>
              <span>How retrieval works</span>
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
                Public benchmark breakdown
              </h2>
              <p className="text-[0.9375rem] text-muted-foreground max-w-[58ch]">
                We separate deterministic zero-LLM retrieval from LLM-as-a-Judge QA scores so you
                can inspect both layers honestly.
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
                      <Badge variant="ok">LLM-as-a-Judge</Badge>
                    </div>
                    <p className="text-[0.875rem] text-muted-foreground">
                      {LONGMEMEVAL_JUDGE.split} · Reader: {LONGMEMEVAL_JUDGE.reader} · Judge:{' '}
                      {LONGMEMEVAL_JUDGE.judge}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-6 font-mono tabular-nums">
                    <div>
                      <div className="text-[1.5rem] font-medium text-foreground leading-none">
                        {LONGMEMEVAL_JUDGE.combined.pct.toFixed(2)}%
                      </div>
                      <div className="text-[0.7188rem] text-muted-foreground mt-1">
                        Combined ({LONGMEMEVAL_JUDGE.combined.correct}/{LONGMEMEVAL_JUDGE.combined.total})
                      </div>
                    </div>
                    <div>
                      <div className="text-[1.5rem] font-medium text-primary leading-none">
                        {LONGMEMEVAL_JUDGE.answerable.pct.toFixed(2)}%
                      </div>
                      <div className="text-[0.7188rem] text-muted-foreground mt-1">
                        Answerable ({LONGMEMEVAL_JUDGE.answerable.correct}/{LONGMEMEVAL_JUDGE.answerable.total})
                      </div>
                    </div>
                    <div>
                      <div className="text-[1.5rem] font-medium text-ok leading-none">
                        100.0%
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
                  <div className="inline-flex items-center gap-0.5 rounded-full bg-surface border border-border/70 p-1">
                    {[
                      { id: 'flash', label: 'Gemini Flash reader' },
                      { id: 'flashLite', label: 'Flash-Lite reader' },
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
                      val: `${LOCOMO_JUDGE[locomoReader].combined.pct.toFixed(2)}%`,
                      sub: `${LOCOMO_JUDGE[locomoReader].combined.correct} / 639`,
                    },
                    {
                      label: 'Cat 1–4 answerable (505)',
                      val: `${LOCOMO_JUDGE[locomoReader].answerable.pct.toFixed(2)}%`,
                      sub: `${LOCOMO_JUDGE[locomoReader].answerable.correct} / 505`,
                    },
                    {
                      label: 'Cat 5 adversarial (134)',
                      val: `${LOCOMO_JUDGE[locomoReader].adversarial.pct.toFixed(2)}%`,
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
                      note={`n = ${c.total}`}
                      pct={locomoReader === 'flash' ? c.flash : c.flashLite}
                      tone={c.name.startsWith('Cat 5') ? 'ok' : 'primary'}
                    />
                  ))}
                </div>

                <p className="text-[0.8125rem] leading-relaxed text-muted-foreground border-t border-border/60 pt-4">
                  {LOCOMO_JUDGE.note}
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
                <table className="w-full min-w-[780px] text-left border-collapse text-[0.875rem]">
                  <thead>
                    <tr className="border-b border-border bg-surface/60 font-mono text-[0.7188rem] uppercase tracking-[0.05em] text-muted-foreground">
                      <th className="py-3.5 px-5 font-medium">Embedder (zero LLM)</th>
                      <th className="py-3.5 px-4 font-medium">LME R@1</th>
                      <th className="py-3.5 px-4 font-medium">LME R@5</th>
                      <th className="py-3.5 px-4 font-medium">LME MRR</th>
                      <th className="py-3.5 px-4 font-medium">LME AUROC</th>
                      <th className="py-3.5 px-4 font-medium">LoCoMo R@1</th>
                      <th className="py-3.5 px-4 font-medium">LoCoMo R@5</th>
                      <th className="py-3.5 px-4 font-medium">PersonaMem</th>
                      <th className="py-3.5 px-5 font-medium">p50</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/70 font-mono tabular-nums">
                    {RETRIEVAL_ABLATION.map((row) => (
                      <tr
                        key={row.embedder}
                        className={row.highlight ? 'bg-primary-container/30' : ''}
                      >
                        <td className="py-4 px-5 font-sans">
                          <div className="flex items-center gap-2 font-medium text-foreground">
                            <span>{row.embedder}</span>
                            {row.highlight && <Badge variant="accent">Default</Badge>}
                          </div>
                          <div className="text-[0.75rem] text-muted-foreground">{row.note}</div>
                        </td>
                        <td className="py-4 px-4 font-medium text-foreground">{row.lmeR1}</td>
                        <td className="py-4 px-4 text-foreground">{row.lmeR5}</td>
                        <td className="py-4 px-4 text-muted-foreground">{row.lmeMrr}</td>
                        <td className="py-4 px-4 text-muted-foreground">{row.lmeAbs}</td>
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
                <table className="w-full min-w-[680px] text-left border-collapse text-[0.875rem]">
                  <thead>
                    <tr className="border-b border-border bg-surface/60 font-mono text-[0.7188rem] uppercase tracking-[0.05em] text-muted-foreground">
                      <th className="py-3.5 px-5 font-medium">MemoryAgentBench Split</th>
                      <th className="py-3.5 px-4 font-medium">n</th>
                      <th className="py-3.5 px-4 font-medium">Ans@5</th>
                      <th className="py-3.5 px-4 font-medium">Ans@10</th>
                      <th className="py-3.5 px-4 font-medium">Term Recall</th>
                      <th className="py-3.5 px-4 font-medium">MRR</th>
                      <th className="py-3.5 px-5 font-medium">CPU p50</th>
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
                        <td className="py-4 px-4 text-muted-foreground">{row.metricLabel}</td>
                        <td className="py-4 px-4 text-muted-foreground">{row.mrr}</td>
                        <td className="py-4 px-5">
                          <span className="text-foreground">{row.p50}</span>{' '}
                          <span className="text-[0.75rem] text-ok">({row.speedup})</span>
                        </td>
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
                      {PERSONAMEM_STATS.questions} unseen 4-way multiple-choice questions ·
                      system persona bio excluded for honesty · {PERSONAMEM_STATS.compressionPct}%
                      context compression · {PERSONAMEM_STATS.p50Ms} ms p50
                    </p>
                  </div>
                </div>
                <div className="space-y-4">
                  <BarRow label="potion-retrieval-32M + mem-v2 (zero LLM)" pct={PERSONAMEM_STATS.adapted} tone="primary" />
                  <BarRow label="potion-retrieval-32M pretrained (zero LLM)" pct={PERSONAMEM_STATS.neural} tone="primary" />
                  <BarRow label="hash-256 built-in (zero download)" pct={PERSONAMEM_STATS.hash} tone="muted" />
                  <BarRow label="Random guessing baseline (4 choices)" pct={PERSONAMEM_STATS.randomBaseline} tone="muted" />
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </section>

        {/* Direct competitor matrix: Vigill vs Cognee vs Vector RAG */}
        <section aria-label="Vigill vs Cognee comparison" className="space-y-6 border-t border-border pt-14">
          <div className="space-y-1.5 max-w-[44rem]">
            <h2 className="text-[1.75rem] sm:text-[2rem] font-medium tracking-[-0.025em] text-foreground">
              Vigill vs Cognee vs naive vector RAG
            </h2>
            <p className="text-[0.9375rem] text-muted-foreground">
              Graph-enhanced recall without Docker clusters, Neo4j/Kuzu servers, or paying an LLM
              to extract triples every time you save a note.
            </p>
          </div>

          <div className="overflow-x-auto rounded-[20px] border border-border/70 bg-surface-low">
            <table className="w-full min-w-[700px] text-left border-collapse text-[0.875rem]">
              <thead>
                <tr className="border-b border-border bg-surface/60 font-mono text-[0.7188rem] uppercase tracking-[0.05em] text-muted-foreground">
                  <th className="py-3.5 px-5 font-medium">Dimension</th>
                  <th className="py-3.5 px-5 font-medium text-primary">Vigill v0.4.1</th>
                  <th className="py-3.5 px-5 font-medium">Cognee (v1.6)</th>
                  <th className="py-3.5 px-5 font-medium">Basic Vector RAG</th>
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
                    <td className="py-3.5 px-5 text-muted-foreground">{row.rag}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* Reproduce + Methodology */}
        <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="rounded-[20px] border border-border/70 bg-surface-low p-6 sm:p-7 space-y-4">
            <div className="flex items-center gap-2 text-[1.125rem] font-medium text-foreground">
              <Terminal size={18} strokeWidth={1.9} className="text-primary" aria-hidden="true" />
              <h3>Reproduce locally</h3>
            </div>
            <p className="text-[0.875rem] leading-relaxed text-muted-foreground">
              Every retrieval and latency number above is reproducible on a standard laptop CPU with
              the harness checked into our repository.
            </p>
            <div className="flex items-center gap-2 rounded-[12px] border border-border bg-background px-4 py-3">
              <code className="flex-1 overflow-x-auto no-scrollbar whitespace-nowrap font-mono text-[0.7188rem] text-foreground">
                {REPRODUCE_CMD}
              </code>
              <button
                type="button"
                aria-label="Copy benchmark command"
                onClick={() => onCopy?.('bench-repro', REPRODUCE_CMD)}
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground cursor-pointer hover:brightness-105"
              >
                {copiedId === 'bench-repro' ? <Check size={14} /> : <Copy size={14} />}
              </button>
            </div>
          </div>

          <div className="rounded-[20px] border border-border/70 bg-surface-low p-6 sm:p-7 space-y-4">
            <div className="flex items-center gap-2 text-[1.125rem] font-medium text-foreground">
              <ShieldCheck size={18} strokeWidth={1.9} className="text-ok" aria-hidden="true" />
              <h3>Strict methodology</h3>
            </div>
            <ul className="space-y-2 text-[0.875rem] text-muted-foreground leading-relaxed">
              <li>
                <strong className="font-medium text-foreground">Zero leakage:</strong>{' '}
                <code className="font-mono text-[0.82em]">mem-v2</code> trains only on the 70%
                split of LongMemEval_S and LoCoMo convos 0–6 plus 48 synthetic engineering pairs —
                never touching <code className="font-mono text-[0.82em]">_abs</code>, convos 7–9,
                PersonaMem, or MemoryAgentBench.
              </li>
              <li>
                <strong className="font-medium text-foreground">Untruncated grading:</strong>{' '}
                LongMemEval_S grades the full top-5 retrieved sessions (no truncation shortcuts),
                using Gemini Flash as reader and judge.
              </li>
              <li>
                <strong className="font-medium text-foreground">Honest limits:</strong> Zero-LLM
                retrieval scores and LLM-as-a-Judge scores are always labeled separately.
              </li>
            </ul>
          </div>
        </section>

        {/* Independent AI check */}
        <section className="rounded-[22px] border border-border/70 bg-surface-low p-7 sm:p-9 space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-1.5 max-w-[46ch]">
              <div className="inline-flex items-center gap-1.5 text-[0.8125rem] font-medium text-primary">
                <Sparkles size={15} strokeWidth={2} aria-hidden="true" />
                <span>Don&apos;t take our word for it</span>
              </div>
              <h2 className="text-[1.5rem] font-medium tracking-[-0.02em] text-foreground">
                Ask an independent AI to compare Vigill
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
              Try Vigill on your own coding sessions
            </h2>
            <p className="text-[0.9375rem] text-muted-foreground">
              Single binary, plain Markdown + YAML vault, 2 synced devices free forever.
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
