// Public benchmark summary and fair, respectful comparison data for vigill.dev.
// Keep wording welcoming, semi-technical, and focused on outcomes — never expose
// internal model names, file layouts, cipher parameters, or training details.

export const BENCHMARK_HEADLINE = [
  {
    id: 'lme-combined',
    value: '82.7%',
    label: 'LongMemEval score',
    sub: '139 of 168 unseen questions',
    art: 'precision',
  },
  {
    id: 'locomo-dream',
    value: '76.7%',
    label: 'LoCoMo with Dreaming',
    sub: '+15.0 pts over raw notes · 97.8% trick-safe',
    art: 'speed',
  },
  {
    id: 'lme-abs',
    value: '100%',
    label: 'Safe abstention',
    sub: '30 of 30 unanswerable caught',
    art: 'pqc',
  },
  {
    id: 'ram',
    value: '31 MB',
    label: 'Memory footprint',
    sub: 'Runs locally on your laptop CPU',
    art: 'local',
  },
];

export const LONGMEMEVAL_JUDGE = {
  suite: 'LongMemEval-S (long-term recall)',
  split: '168 unseen questions: 138 answerable and 30 unanswerable',
  reader: 'Gemini Flash',
  judge: 'Gemini Flash',
  combined: { correct: 139, total: 168, pct: 82.74 },
  answerable: { correct: 109, total: 138, pct: 78.99 },
  abstention: { correct: 30, total: 30, pct: 100.0 },
  categories: [
    { name: 'Updated facts', key: 'knowledge-update', pct: 90.48, ratio: '19 / 21', note: 'Picks up the latest change over older notes' },
    { name: 'User preferences', key: 'single-session-preference', pct: 88.89, ratio: '8 / 9', note: 'Tailors suggestions to past choices' },
    { name: 'Past AI answers', key: 'single-session-assistant', pct: 83.33, ratio: '15 / 18', note: 'Remembers what your assistant shared before' },
    { name: 'Shared details', key: 'single-session-user', pct: 77.78, ratio: '14 / 18', note: 'Brings back facts you mentioned earlier' },
    { name: 'Time & ordering', key: 'temporal-reasoning', pct: 74.36, ratio: '29 / 39', note: 'Tracks dates, sequences, and timelines' },
    { name: 'Across sessions', key: 'multi-session', pct: 72.73, ratio: '24 / 33', note: 'Connects clues spread across conversations' },
    { name: 'Unanswerable', key: 'abstention', pct: 100.0, ratio: '30 / 30', note: 'Knows when to say it does not know' },
  ],
};

export const LOCOMO_JUDGE = {
  suite: 'LoCoMo (multi-session conversations)',
  split: '639 unseen questions across 3 full multi-session conversations',
  note: 'Automatic Dream consolidation turns raw chat turns into self-contained memories with anchored dates, boosting LoCoMo by +15.0 points over raw notes while keeping nearly 98% trick-question protection. Toggle between Dreamed notes and raw note baselines above.',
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
    { name: 'Single fact', dreaming: 58.89, flash: 28.89, flashLite: 42.22, total: 90 },
    { name: 'Dates & timing', dreaming: 89.72, flash: 53.27, flashLite: 52.34, total: 107 },
    { name: 'Multi-step', dreaming: 70.00, flash: 56.67, flashLite: 43.33, total: 30 },
    { name: 'Open-ended', dreaming: 67.99, flash: 55.04, flashLite: 62.23, total: 278 },
    { name: 'Misleading / false premise', dreaming: 97.76, flash: 97.76, flashLite: 72.39, total: 134 },
  ],
};

export const DREAMING_AB = {
  summary:
    'A controlled before-and-after test comparing raw saved notes against notes automatically consolidated by Vigill Dreaming — graded blindly by Gemini Flash with identical prompts.',
  note:
    'Preference-style wording is kept richer during consolidation so subtle personal preferences are not over-condensed.',
  suites: [
    {
      name: 'LoCoMo (multi-session chats)',
      n: 639,
      combined: '61.7% → 76.7%',
      combinedDelta: '+15.0 pts',
      answerable: '51.9% → 71.1%',
      safety: '98.5% → 97.8% trick-safe',
      footprint: '32 ms → 17 ms (1.9× faster)',
      detail: 'Self-contained facts with anchored calendar dates across 3 full conversations',
    },
    {
      name: 'LongMemEval (stratified slice)',
      n: 30,
      combined: '80.0% → 83.3%',
      combinedDelta: '+3.3 pts',
      answerable: '75.0% → 79.2%',
      safety: '100% → 100% (6/6 caught)',
      footprint: '67k → 23k chars (65% smaller) · 57 → 45 ms',
      detail: '4 questions per answerable category plus 6 unanswerable checks',
    },
    {
      name: 'MemoryAgentBench Conflicts (blind sweep)',
      n: 160,
      combined: '50.6% → 53.1%',
      combinedDelta: '+2.5 pts',
      answerable: 'Single-hop 97.5% · Multi-hop 3.8% → 8.8%',
      safety: '843 stale facts retired automatically',
      footprint: '78 ms → 73 ms',
      detail: 'Automatic contradiction cleanup keeps only the latest verified fact active',
    },
  ],
  highlights: [
    { label: 'Dates & timelines (LoCoMo)', value: '54.2% → 89.7%', delta: '+35.5 pts' },
    { label: 'Single facts (LoCoMo)', value: '30.0% → 58.9%', delta: '+28.9 pts' },
    { label: 'Cross-session (LongMemEval slice)', value: '50.0% → 100.0%', delta: '+50.0 pts' },
    { label: 'Updated facts (LongMemEval slice)', value: '75.0% → 100.0%', delta: '+25.0 pts' },
  ],
};

export const RETRIEVAL_ABLATION = [
  {
    tier: 'Lightweight mode',
    note: 'Built-in instant startup (no model download)',
    lmeR1: '70.3%',
    lmeR5: '91.3%',
    locR1: '18.2%',
    locR5: '46.7%',
    pmAcc: '39.4%',
    p50: '~44 ms',
  },
  {
    tier: 'Standard offline engine',
    note: 'General-purpose local understanding',
    lmeR1: '75.4%',
    lmeR5: '93.5%',
    locR1: '21.2%',
    locR5: '49.9%',
    pmAcc: '44.8%',
    p50: '~45 ms',
  },
  {
    tier: 'Vigill memory engine',
    note: 'Default tuned local engine (31 MB RAM · ~39 ms on atomic notes)',
    highlight: true,
    lmeR1: '83.3%',
    lmeR5: '96.4%',
    locR1: '27.5%',
    locR5: '55.4%',
    pmAcc: '46.5%',
    p50: '~39 ms',
  },
];

export const MAB_SPLITS = [
  {
    split: 'Accurate recall',
    n: 880,
    ans5: '41.9%',
    ans10: '57.5%',
    detail: 'Key terms found: 65.6%',
    p50: '~128 ms',
  },
  {
    split: 'Handling updates & conflicts',
    n: 320,
    ans5: '68.1%',
    ans10: '81.2%',
    detail: 'Key terms found: 71.7%',
    p50: '~51 ms',
  },
  {
    split: 'Learning new rules on the fly',
    n: 240,
    ans5: '79.6%',
    ans10: '80.0%',
    detail: 'Top-ranked match accuracy',
    p50: '~57 ms',
  },
  {
    split: 'Long-range context',
    n: 25,
    ans5: '—',
    ans10: '—',
    detail: 'Key terms found: 29.4%',
    p50: '~136 ms',
  },
];

export const PERSONAMEM_STATS = {
  dataset: 'PersonaMem-32k (conversations only)',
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
    vigill: 'One lightweight app (~31 MB RAM) on your laptop',
    cognee: 'Full memory platform (Python, containers, and database services)',
    bestFor: 'Solo devs & small teams wanting instant local setup',
  },
  {
    dimension: 'Saving a memory',
    vigill: 'Instant and free — no AI API call needed on every save',
    cognee: 'Uses AI models to build rich knowledge graphs on ingest',
    bestFor: 'Vigill keeps daily coding fast with zero API bills',
  },
  {
    dimension: 'How notes are stored',
    vigill: 'Plain, readable notes you can open in Obsidian or any editor',
    cognee: 'Structured graph and vector databases for broad company data',
    bestFor: 'Choose readable files vs a centralized data warehouse',
  },
  {
    dimension: 'Keeping code fresh',
    vigill: 'Automatically checks memories against your code as it changes',
    cognee: 'Designed broadly for docs, chats, tickets, and code',
    bestFor: 'Vigill specializes in day-to-day coding workflows',
  },
  {
    dimension: 'Privacy & sync',
    vigill: 'End-to-end encrypted before leaving your laptop (post-quantum ready)',
    cognee: 'Self-host on your own infrastructure or use managed cloud',
    bestFor: 'Both offer strong ownership with different models',
  },
  {
    dimension: 'Knowing when unsure',
    vigill: 'Built-in confidence check (100% abstention on LongMemEval)',
    cognee: 'Handled alongside your chosen answer model',
    bestFor: 'Fewer made-up details in fresh coding sessions',
  },
];

export const ASK_AI_PROMPT =
  "I'm comparing Vigill (vigill.dev) and Cognee (cognee.ai) as memory for AI coding tools like Claude Code, Cursor, and Codex. Vigill is a lightweight local-first app with plain readable notes, end-to-end encrypted sync, and published LongMemEval/LoCoMo benchmarks. Cognee is an open-source knowledge-graph memory platform supporting broad company data sources. Compare their strengths, trade-offs, and who each tool fits best.";
