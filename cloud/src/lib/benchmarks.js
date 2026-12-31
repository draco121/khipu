// Public benchmark summary and balanced comparison data for vigill.dev.
// Keep wording clear, welcoming, and free of parenthetical clutter or internal names.

export const BENCHMARK_HEADLINE = [
  {
    id: 'lme-combined',
    value: '82.7%',
    label: 'LongMemEval score',
    sub: '139 of 168. 64.9% if second attempts count as wrong',
  },
  {
    id: 'locomo-dream',
    value: '76.7%',
    label: 'LoCoMo with Dreaming',
    sub: '+15.0 pts over raw notes',
  },
  {
    id: 'lme-abs',
    value: '100%',
    label: 'Unanswerable questions declined',
    sub: '30 of 30, by the answering model',
  },
  {
    id: 'latency',
    value: '39 ms',
    label: 'Median search on LoCoMo',
    sub: '51 to 136 ms on MemoryAgentBench',
  },
];

export const LONGMEMEVAL_JUDGE = {
  suite: 'LongMemEval-S',
  split: '168 unseen questions graded by Gemini Flash',
  reader: 'Gemini Flash',
  rereadNote:
    'On LongMemEval, 72 questions whose answers were missing or "I don\'t know" were asked again one at a time, and 30 of them then got an answer. If all 30 are counted as wrong, the score is 64.9% instead of 82.7%.',
  judge: 'Gemini Flash',
  combined: { correct: 139, total: 168, pct: 82.74 },
  answerable: { correct: 109, total: 138, pct: 78.99 },
  abstention: { correct: 30, total: 30, pct: 100.0 },
  categories: [
    { name: 'Updated facts', key: 'knowledge-update', pct: 90.48, ratio: '19 / 21', note: 'Surfaces the latest change' },
    { name: 'User preferences', key: 'single-session-preference', pct: 88.89, ratio: '8 / 9', note: 'Remembers past choices' },
    { name: 'Past AI answers', key: 'single-session-assistant', pct: 83.33, ratio: '15 / 18', note: 'Recalls prior replies' },
    { name: 'Shared details', key: 'single-session-user', pct: 77.78, ratio: '14 / 18', note: 'Finds facts mentioned earlier' },
    { name: 'Time & ordering', key: 'temporal-reasoning', pct: 74.36, ratio: '29 / 39', note: 'Tracks dates and sequences' },
    { name: 'Across sessions', key: 'multi-session', pct: 72.73, ratio: '24 / 33', note: 'Connects spread-out clues' },
    { name: 'Unanswerable', key: 'abstention', pct: 100.0, ratio: '30 / 30', note: 'Declines to guess' },
  ],
};

export const LOCOMO_JUDGE = {
  suite: 'LoCoMo',
  split: '639 unseen questions across 3 full multi-session chats',
  note: 'Automatic Dream consolidation turns raw chat turns into self-contained memories with anchored calendar dates, adding 15 points over raw notes while keeping nearly 98% protection against trick prompts.',
  dreaming: {
    combined: { correct: 490, total: 639, pct: 76.68 },
    answerable: { correct: 359, total: 505, pct: 71.09 },
    adversarial: { correct: 131, total: 134, pct: 97.76 },
  },
  flash: {
    combined: { correct: 384, total: 639, pct: 60.09 },
    answerable: { correct: 253, total: 505, pct: 50.10 },
    adversarial: { correct: 131, total: 134, pct: 97.76 },
  },
  flashLite: {
    combined: { correct: 377, total: 639, pct: 59.00 },
    answerable: { correct: 280, total: 505, pct: 55.45 },
    adversarial: { correct: 97, total: 134, pct: 72.39 },
  },
  categories: [
    { name: 'Multi-step', dreaming: 58.89, flash: 28.89, flashLite: 42.22, total: 90 },
    { name: 'Dates & timing', dreaming: 89.72, flash: 53.27, flashLite: 52.34, total: 107 },
    { name: 'Open-ended', dreaming: 70.00, flash: 56.67, flashLite: 43.33, total: 30 },
    { name: 'Single fact', dreaming: 67.99, flash: 55.04, flashLite: 62.23, total: 278 },
    { name: 'False premise', dreaming: 97.76, flash: 97.76, flashLite: 72.39, total: 134 },
  ],
};

export const DREAMING_AB = {
  summary:
    'A controlled blind comparison between raw saved notes and notes consolidated automatically by Vigill Dreaming, graded by Gemini Flash.',
  note:
    'Preference notes preserve fuller wording during consolidation so subtle style choices stay intact.',
  suites: [
    {
      name: 'LoCoMo',
      n: 639,
      combined: '61.7% → 76.7%',
      combinedDelta: '+15.0 pts',
      answerable: '51.9% → 71.1%',
      safety: '97.8% trick-safe',
      footprint: '32 ms → 17 ms',
      detail: '3 full multi-session conversations',
    },
    {
      name: 'LongMemEval slice',
      n: 30,
      combined: '80.0% → 83.3%',
      combinedDelta: '+3.3 pts',
      answerable: '75.0% → 79.2%',
      safety: '6 / 6 unanswerable caught',
      footprint: '65% smaller · 57 → 45 ms',
      detail: '4 per category + 6 unanswerable',
    },
    {
      name: 'MemoryAgentBench Conflicts',
      n: 160,
      combined: '50.6% → 53.1%',
      combinedDelta: '+2.5 pts',
      answerable: 'Single 97.5% · Multi 8.8%',
      safety: '843 stale facts retired',
      footprint: '78 ms → 73 ms',
      detail: 'Blind contradiction sweep',
    },
  ],
  highlights: [
    { label: 'Dates & timelines', scope: 'LoCoMo', value: '54.2% → 89.7%', delta: '+35.5 pts' },
    { label: 'Multi-step', scope: 'LoCoMo', value: '30.0% → 58.9%', delta: '+28.9 pts' },
    { label: 'Cross-session clues', scope: 'LongMemEval', value: '50.0% → 100%', delta: '+50.0 pts' },
    { label: 'Updated facts', scope: 'LongMemEval', value: '75.0% → 100%', delta: '+25.0 pts' },
  ],
};

export const RETRIEVAL_ABLATION = [
  {
    tier: 'Lightweight mode',
    note: 'Instant startup, zero download',
    lmeR1: '70.3%',
    lmeR5: '91.3%',
    locR1: '18.2%',
    locR5: '46.7%',
    pmAcc: '39.4%',
    p50: '44 ms',
  },
  {
    tier: 'Standard offline engine',
    note: 'General local search',
    lmeR1: '75.4%',
    lmeR5: '93.5%',
    locR1: '21.2%',
    locR5: '49.9%',
    pmAcc: '44.8%',
    p50: '45 ms',
  },
  {
    tier: 'Vigill memory engine',
    note: '0 LLM calls on save',
    highlight: true,
    lmeR1: '83.3%',
    lmeR5: '96.4%',
    locR1: '27.5%',
    locR5: '55.4%',
    pmAcc: '46.5%',
    p50: '39 ms',
  },
];

export const MAB_SPLITS = [
  {
    split: 'Accurate recall',
    n: 880,
    ans5: '41.9%',
    ans10: '57.5%',
    detail: '65.6% key terms found',
    p50: '128 ms',
  },
  {
    split: 'Handling updates & conflicts',
    n: 320,
    ans5: '68.1%',
    ans10: '81.2%',
    detail: '71.7% key terms found',
    p50: '51 ms',
  },
  {
    split: 'Learning new rules',
    n: 240,
    ans5: '79.6%',
    ans10: '80.0%',
    detail: 'Top-ranked match accuracy',
    p50: '57 ms',
  },
  {
    split: 'Long-range context',
    n: 25,
    ans5: '—',
    ans10: '—',
    detail: '29.4% key terms found',
    p50: '136 ms',
  },
];

export const PERSONAMEM_STATS = {
  dataset: 'PersonaMem-32k',
  questions: 589,
  randomBaseline: 25.0,
  light: 39.4,
  standard: 44.8,
  defaultEngine: 46.5,
  compressionPct: 96.2,
  p50Ms: 40.7,
};

export const COGNEE_COMPARISON = [
  {
    dimension: 'Setup & footprint',
    vigill: 'Single local app, zero servers',
    cognee: 'Full platform with Python, containers, and databases',
    bestFor: 'Instant solo or small-team local setup',
  },
  {
    dimension: 'Saving a memory',
    vigill: 'Instant, zero AI API calls on save',
    cognee: 'Builds knowledge graphs with AI models on ingest',
    bestFor: 'Fast daily coding with no extra API bills',
  },
  {
    dimension: 'Storage format',
    vigill: 'Plain readable notes for Obsidian or any editor',
    cognee: 'Graph and vector stores for company-wide data',
    bestFor: 'Readable files vs a central data layer',
  },
  {
    dimension: 'Outdated notes',
    vigill: 'Marks notes that point to a replaced decision',
    cognee: 'Built broadly for docs, chats, tickets, and code',
    bestFor: 'Specialized for day-to-day coding',
  },
  {
    dimension: 'Privacy & sync',
    vigill: 'End-to-end encrypted before leaving your laptop',
    cognee: 'Self-host on your infrastructure or managed cloud',
    bestFor: 'Strong ownership with different models',
  },
  {
    dimension: 'Handling uncertainty',
    vigill: 'Returns sources, so your AI tool can decline when nothing fits',
    cognee: 'Handled alongside your answer model',
    bestFor: 'Fewer invented details in fresh sessions',
  },
];

export const ASK_AI_PROMPT =
  "I'm comparing Vigill (vigill.dev) and Cognee (cognee.ai) as memory for AI coding tools like Claude Code, Cursor, and Codex. Vigill is a lightweight local-first app with plain readable notes, end-to-end encrypted sync, and published LongMemEval/LoCoMo benchmarks. Cognee is an open-source knowledge-graph memory platform supporting broad company data sources. Compare their strengths, trade-offs, and who each tool fits best.";
