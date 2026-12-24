// Public benchmark summary and fair, respectful comparison data for vigill.dev.
// Keep wording welcoming, semi-technical, and focused on outcomes — never expose
// internal model names, file layouts, cipher parameters, or training details.

export const BENCHMARK_HEADLINE = [
  {
    id: 'lme-combined',
    value: '82.7%',
    label: 'LongMemEval score',
    sub: '139 of 168 held-out questions',
    art: 'precision',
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
    sub: 'Runs entirely on your laptop CPU',
    art: 'local',
  },
  {
    id: 'latency',
    value: '~40 ms',
    label: 'Typical recall speed',
    sub: 'No extra servers or GPU needed',
    art: 'speed',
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
  note: 'We show two reader tiers side by side. The lighter reader answers more casual questions directly, while the stronger reader is much more cautious on trick questions — catching nearly 98% of misleading prompts.',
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
    { name: 'Single fact', flash: 28.89, flashLite: 42.22, total: 90 },
    { name: 'Dates & timing', flash: 53.27, flashLite: 52.34, total: 107 },
    { name: 'Multi-step', flash: 56.67, flashLite: 43.33, total: 30 },
    { name: 'Open-ended', flash: 55.04, flashLite: 62.23, total: 278 },
    { name: 'Misleading / false premise', flash: 97.76, flashLite: 72.39, total: 134 },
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
    note: 'Default tuned local engine (31 MB RAM)',
    highlight: true,
    lmeR1: '81.9%',
    lmeR5: '96.4%',
    locR1: '25.0%',
    locR5: '54.3%',
    pmAcc: '45.8%',
    p50: '~43 ms',
  },
];

export const MAB_SPLITS = [
  {
    split: 'Accurate recall',
    n: 880,
    ans5: '41.8%',
    ans10: '56.5%',
    detail: 'Key terms found: 64.9%',
    p50: '~79 ms',
  },
  {
    split: 'Handling updates & conflicts',
    n: 320,
    ans5: '69.4%',
    ans10: '81.6%',
    detail: 'Key terms found: 72.6%',
    p50: '~22 ms',
  },
  {
    split: 'Learning new rules on the fly',
    n: 240,
    ans5: '78.3%',
    ans10: '78.3%',
    detail: 'Top-ranked match accuracy',
    p50: '~38 ms',
  },
  {
    split: 'Long-range context',
    n: 25,
    ans5: '—',
    ans10: '—',
    detail: 'Key terms found: 25.7%',
    p50: '~79 ms',
  },
];

export const PERSONAMEM_STATS = {
  dataset: 'PersonaMem-32k (conversations only)',
  questions: 589,
  randomBaseline: 25.0,
  light: 39.4,
  standard: 44.8,
  defaultEngine: 45.8,
  compressionPct: 96.2,
  p50Ms: 25.5,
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
