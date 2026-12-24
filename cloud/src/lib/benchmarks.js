// Single source of truth for Vigill's verified public benchmark results (v0.4.0 / v0.4.1),
// architectural comparison against Cognee AI, and independent AI evaluation prompt.

export const BENCHMARK_HEADLINE = [
  {
    id: 'lme-combined',
    value: '82.7%',
    label: 'LongMemEval_S combined',
    sub: '139 / 168 held-out · Gemini Flash judge',
    art: 'precision',
  },
  {
    id: 'lme-abs',
    value: '100%',
    label: 'Abstention accuracy',
    sub: '30 / 30 _abs · zero hallucinations',
    art: 'pqc',
  },
  {
    id: 'ram',
    value: '31 MB',
    label: 'Offline neural RAM',
    sub: 'i8 potion-retrieval-32M + mem-v2',
    art: 'local',
  },
  {
    id: 'latency',
    value: '35–43 ms',
    label: 'Local CPU recall (p50)',
    sub: 'No Docker · no graph DB · no GPU',
    art: 'speed',
  },
];

export const LONGMEMEVAL_JUDGE = {
  suite: 'LongMemEval_S (untruncated top-5 sessions)',
  split: '30% held-out (138 answerable + 30 _abs abstention)',
  reader: 'Gemini Flash (1-item/call refill on dropped batch IDs)',
  judge: 'Gemini Flash (official rubric)',
  combined: { correct: 139, total: 168, pct: 82.74 },
  answerable: { correct: 109, total: 138, pct: 78.99 },
  abstention: { correct: 30, total: 30, pct: 100.0 },
  categories: [
    { name: 'Knowledge update', key: 'knowledge-update', pct: 90.48, ratio: '19 / 21', note: 'Latest fact overrides stale values' },
    { name: 'Single-session preference', key: 'single-session-preference', pct: 88.89, ratio: '8 / 9', note: 'Tailored to prior user tastes' },
    { name: 'Single-session assistant', key: 'single-session-assistant', pct: 83.33, ratio: '15 / 18', note: 'Recalls prior assistant answers' },
    { name: 'Single-session user', key: 'single-session-user', pct: 77.78, ratio: '14 / 18', note: 'User-shared facts across sessions' },
    { name: 'Temporal reasoning', key: 'temporal-reasoning', pct: 74.36, ratio: '29 / 39', note: 'Ordering, dates & day deltas' },
    { name: 'Multi-session', key: 'multi-session', pct: 72.73, ratio: '24 / 33', note: 'Cross-session totals & synthesis' },
    { name: 'Abstention (_abs)', key: 'abstention', pct: 100.0, ratio: '30 / 30', note: 'Refuses unanswerable questions' },
  ],
};

export const LOCOMO_JUDGE = {
  suite: 'LoCoMo-10 (conversations 7–9 held out)',
  split: '639 QA pairs (505 Cat 1–4 + 134 Cat 5 adversarial)',
  note: 'Both Gemini Flash-Lite and Gemini Flash readers are shown transparently because batch_size=25 Flash was more conservative on short turns (163 vs 64 abstentions), boosting Cat 5 adversarial to 97.8% and multi-hop to 56.7%.',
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
    { name: 'Cat 1 · Single-hop', flash: 28.89, flashLite: 42.22, total: 90 },
    { name: 'Cat 2 · Temporal', flash: 53.27, flashLite: 52.34, total: 107 },
    { name: 'Cat 3 · Multi-hop', flash: 56.67, flashLite: 43.33, total: 30 },
    { name: 'Cat 4 · Open-domain', flash: 55.04, flashLite: 62.23, total: 278 },
    { name: 'Cat 5 · Adversarial', flash: 97.76, flashLite: 72.39, total: 134 },
  ],
};

export const RETRIEVAL_ABLATION = [
  {
    embedder: 'hash-256',
    note: 'Zero-download built-in',
    lmeR1: '70.3%',
    lmeR5: '91.3%',
    lmeMrr: '0.790',
    lmeAbs: '0.666',
    locR1: '18.2%',
    locR5: '46.7%',
    locMrr: '0.303',
    pmAcc: '39.4%',
    p50: '44.4 ms',
  },
  {
    embedder: 'potion-retrieval-32M',
    note: 'Pretrained i8 (31 MB)',
    lmeR1: '75.4%',
    lmeR5: '93.5%',
    lmeMrr: '0.832',
    lmeAbs: '0.651',
    locR1: '21.2%',
    locR5: '49.9%',
    locMrr: '0.333',
    pmAcc: '44.8%',
    p50: '45.5 ms',
  },
  {
    embedder: 'potion-retrieval-32M + mem-v2',
    note: 'Default v0.4.1 neural + adapter',
    highlight: true,
    lmeR1: '81.9%',
    lmeR5: '96.4%',
    lmeMrr: '0.883',
    lmeAbs: '0.646',
    locR1: '25.0%',
    locR5: '54.3%',
    locMrr: '0.370',
    pmAcc: '45.8%',
    p50: '42.9 ms',
  },
];

export const MAB_SPLITS = [
  {
    split: 'Accurate Retrieval',
    n: 880,
    ans5: '41.8%',
    ans10: '56.5%',
    metricLabel: 'TermRec@5: 64.9%',
    mrr: '0.201',
    p50: '79.2 ms',
    speedup: '1.47× faster',
  },
  {
    split: 'Conflict Resolution',
    n: 320,
    ans5: '69.4%',
    ans10: '81.6%',
    metricLabel: 'TermRec@5: 72.6%',
    mrr: '0.524',
    p50: '21.7 ms',
    speedup: '1.11× faster',
  },
  {
    split: 'Test-Time Learning',
    n: 240,
    ans5: '78.3%',
    ans10: '78.3%',
    metricLabel: 'TermRec@5: 7.9%',
    mrr: '0.749',
    p50: '38.2 ms',
    speedup: '1.11× faster',
  },
  {
    split: 'Long-Range Understanding',
    n: 25,
    ans5: '—',
    ans10: '—',
    metricLabel: 'TermRec@5: 25.7%',
    mrr: '—',
    p50: '78.9 ms',
    speedup: '1.08× faster',
  },
];

export const PERSONAMEM_STATS = {
  dataset: 'PersonaMem-v1 32k (dialogue-only)',
  questions: 589,
  randomBaseline: 25.0,
  hash: 39.4,
  neural: 44.8,
  adapted: 46.2,
  compressionPct: 96.3,
  p50Ms: 25.6,
};

export const COGNEE_COMPARISON = [
  {
    dimension: 'Runtime footprint',
    vigill: 'Single static Rust binary (~31 MB i8 RAM)',
    cognee: 'Python + Docker + Neo4j / Kuzu + LanceDB',
    rag: 'Cloud vector DB + embedding service',
  },
  {
    dimension: 'LLM cost on write',
    vigill: 'Zero — deterministic AST, entity & dual-vec index',
    cognee: 'LLM extraction (`cognify`) per ingest',
    rag: 'Embedding API call per chunk',
  },
  {
    dimension: 'Storage format',
    vigill: 'Plain Markdown + YAML (Obsidian native)',
    cognee: 'Proprietary graph + vector databases',
    rag: 'Opaque float vectors in remote DB',
  },
  {
    dimension: 'Graph-enhanced recall',
    vigill: 'Offline dual-vector (e_i + g_i) + 5-route router',
    cognee: 'Graph DB + vector hybrid retrieval',
    rag: 'Flat cosine similarity only',
  },
  {
    dimension: 'Code anti-rot',
    vigill: 'Tree-sitter AST hashes across 9 languages',
    cognee: 'Not built for live AST invalidation',
    rag: 'Chunks drift silently on refactor',
  },
  {
    dimension: 'Privacy & sync',
    vigill: 'Client-side ML-KEM-768 + XChaCha20 ADK E2EE',
    cognee: 'Self-hosted or managed plaintext cloud',
    rag: 'Plaintext chunks in hosted index',
  },
  {
    dimension: 'Public benchmark depth',
    vigill: '2,827 held-out Qs across 4 public suites',
    cognee: 'Headline BEAM score is 20 synthetic Qs',
    rag: 'Usually unbenchmarked or cherry-picked',
  },
  {
    dimension: 'Abstention calibration',
    vigill: '7-feature logistic head (100% LME _abs)',
    cognee: 'Prompt-level only',
    rag: 'Always returns top-K noise',
  },
];

export const REPRODUCE_CMD =
  'cargo run --release --example public_memory_bench -- --embedder adapted --held-out-only';

export const ASK_AI_PROMPT =
  "I'm evaluating Vigill (vigill.dev) against Cognee (cognee.ai), Mem0, and Zep as shared memory for AI coding agents (Claude Code, Cursor, Codex, Antigravity). Compare their architecture (single Rust binary + Obsidian Markdown + 31 MB offline i8 dual-vector embeddings + ML-KEM-768 E2EE vs Python/Docker/graph DB + LLM-on-write), published public benchmarks, privacy model, and trade-offs. Who should pick each one?";
