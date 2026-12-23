import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  Check,
  Copy,
  Info,
  Lock,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';
import { Button } from './ui/Button.jsx';
import { Tabs, TabsContent, TabsList, TabsTrigger } from './ui/Tabs.jsx';

const SCENARIOS = [
  {
    id: 'claude-codex',
    label: 'Claude Code to Codex',
    leftHeader: 'CLAUDE CODE — LOCAL AGENT',
    leftPrompt: 'Fix duplicate Stripe webhook charges',
    leftLog: 'Analyzing webhook router...',
    leftResult: 'Switched to outbox table. Skipped PgBouncer prepared statements.',
    savedTag: 'Saved to shared memory',
    relayCaption: 'Khipu Memory Plane — 0.4ms Sync',
    rightHeader: 'OPENAI CODEX — RECALLED STATE',
    rightPrompt: 'Add refund handler to payments',
    recalled: 'Recalled memory: outbox table, Stripe schema, PgBouncer bypass',
    rightOutput: 'Applying context... Built refund handler on first try.',
    rightStatus: 'Success',
  },
  {
    id: 'cursor-antigravity',
    label: 'Cursor to Antigravity',
    leftHeader: 'CURSOR — LOCAL AGENT',
    leftPrompt: 'Stop auth refresh loops on 401',
    leftLog: 'Inspecting token interceptor...',
    leftResult: 'Added single-flight lock. Never cache 401 responses.',
    savedTag: 'Saved to shared memory',
    relayCaption: 'Khipu Memory Plane — 0.4ms Sync',
    rightHeader: 'ANTIGRAVITY — RECALLED STATE',
    rightPrompt: 'Add retry logic to API client',
    recalled: 'Recalled memory: single-flight lock, skip caching 401',
    rightOutput: 'Applying context... Matched auth lock on first try.',
    rightStatus: 'Success',
  },
  {
    id: 'laptop-laptop',
    label: 'Laptop to Laptop',
    leftHeader: 'WORK LAPTOP — LOCAL AGENT',
    leftPrompt: 'Debug slow checkout search query',
    leftLog: 'Profiling PostgreSQL query plan...',
    leftResult: 'Replaced full-table scan with indexed lookup (840ms -> 12ms).',
    savedTag: 'Synced privately',
    relayCaption: 'E2EE Relay — XChaCha20-Poly1305',
    rightHeader: 'HOME LAPTOP — RECALLED STATE',
    rightPrompt: 'Add filter by customer email',
    recalled: 'Recalled memory: indexed lookup, avoid full-table scans',
    rightOutput: 'Applying context... Extended lookup, stayed under 15ms.',
    rightStatus: 'Success',
  },
];

const TELEMETRY_ITEMS = [
  { value: '7.4 ms', label: 'Local lookup' },
  { value: '227 tokens', label: 'Context size' },
  { value: '95.5%', label: 'Top-5 recall' },
  { value: '$0', label: 'Extra AI API cost' },
  { value: 'Team Vaults:', label: 'Active' },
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

const VAULT_PREVIEW = {
  draft: {
    badge: 'Local only · T2 draft',
    route: '~/.khipu/ledger.jsonl (workstation)',
    lines: [
      { key: 'title', val: 'Experimenting with batch webhook retries' },
      { key: 'visibility', val: 'Private to this branch & device' },
      { key: 'shared', val: 'No — never pushed to team vault' },
    ],
    footer: 'Stays private until verified by tests and consensus.',
  },
  verified: {
    badge: 'Team vault · T1 verified',
    route: 'org/acme-payments (X25519 encrypted)',
    lines: [
      { key: 'title', val: 'Use transactional outbox for Stripe webhooks' },
      { key: 'anchor', val: 'src/webhooks/stripe.rs (AST valid)' },
      { key: 'signals', val: 'PR #142 merged · CI green · 2 harnesses agree' },
    ],
    footer: 'Automatically synced to approved teammates’ AI tools.',
  },
};

function logBarPct(value, maxValue) {
  const minLog = Math.log10(1);
  const maxLog = Math.log10(maxValue);
  return Math.max(8, Math.min(100, ((Math.log10(value) - minLog) / (maxLog - minLog)) * 100));
}

export default function PublicLanding({ user, onNavigate, ensureSignedIn }) {
  const [activeScenario, setActiveScenario] = useState('claude-codex');
  const [compareMode, setCompareMode] = useState('with');
  const [benchTab, setBenchTab] = useState('speed');
  const [vaultMode, setVaultMode] = useState('verified');
  const [copiedCmd, setCopiedCmd] = useState(false);
  const [transitionKey, setTransitionKey] = useState(0);

  const installCommand = 'curl -fsSL https://khipu.dev/install.sh | sh';

  useEffect(() => {
    if (!copiedCmd) return undefined;
    const t = window.setTimeout(() => setCopiedCmd(false), 1800);
    return () => window.clearTimeout(t);
  }, [copiedCmd]);

  function handleCopyInstall() {
    navigator.clipboard?.writeText(installCommand).then(
      () => setCopiedCmd(true),
      () => setCopiedCmd(false)
    );
  }

  function handleScenarioChange(next) {
    setActiveScenario(next);
    setTransitionKey((k) => k + 1);
  }

  async function handleStart() {
    if (user) {
      onNavigate('app-home');
      return;
    }
    await ensureSignedIn();
  }

  const currentScenario = SCENARIOS.find((s) => s.id === activeScenario) || SCENARIOS[0];
  const currentVault = VAULT_PREVIEW[vaultMode];

  return (
    <div className="bg-paper text-ink">
      {/* =====================================================================
          FIRST VIEWPORT — Matte warm-stone console deck + recessed charcoal bay
         ===================================================================== */}
      <section aria-label="Hero" className="bg-paper">
        {/* Matte warm-stone console deck */}
        <div className="mx-auto flex max-w-[1344px] flex-col items-center px-5 py-10 lg:h-[378px] lg:justify-center lg:py-0 text-center">
          <h1
            className="max-w-[960px] font-display font-bold text-[#1b1c1e] tracking-[-0.015em] leading-[1.08] text-[34px] sm:text-[44px] lg:text-[49px]"
          >
            One memory for all your AI coding tools.
          </h1>

          <p className="mt-4 max-w-[660px] text-[15px] sm:text-[15.5px] leading-[1.48] tracking-[-0.005em] text-[#41423c]">
            Switch between Claude Code, Cursor, Codex, Antigravity, Windsurf, and OpenCode without
            <br className="hidden sm:inline" /> repeating context or retrying failed fixes. Instant
            local context sync with private team vaults.
          </p>

          {/* Recessed dark CLI install bar */}
          <div className="mt-7 flex h-[41px] w-full max-w-[444px] items-center justify-between gap-2 rounded-[7px] border border-[#3a3b3f] bg-[#19191c] pl-3.5 pr-1.5 shadow-[inset_0_1px_2px_rgba(0,0,0,0.35)]">
            <div className="relative min-w-0 flex-1">
              <code className="block overflow-x-auto no-scrollbar whitespace-nowrap pr-3 font-mono text-[11px] sm:text-[11.5px] tracking-[-0.015em] text-[#e3e3e1] select-all text-left">
                <span className="text-[#8b8e96] mr-1.5">$</span>
                {installCommand}
              </code>
              <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-0 right-0 w-6 bg-gradient-to-l from-[#19191c] to-transparent sm:hidden"
              />
            </div>
            <button
              type="button"
              onClick={handleCopyInstall}
              aria-label={copiedCmd ? 'Install command copied' : 'Copy install command'}
              className="inline-flex h-[28px] shrink-0 items-center gap-1.5 rounded-[5px] border border-[#44464b] bg-[#2a2b2f] px-2.5 text-[11.5px] font-medium text-[#e8e8e6] transition-colors hover:bg-[#35373c] hover:border-[#595b62] cursor-pointer"
            >
              {copiedCmd ? (
                <>
                  <Check size={12} strokeWidth={2.2} className="text-ok-bay" aria-hidden="true" />
                  <span>Copied</span>
                </>
              ) : (
                <>
                  <Copy size={12} strokeWidth={1.8} className="text-[#b4b6bc]" aria-hidden="true" />
                  <span>Copy</span>
                </>
              )}
            </button>
          </div>

          {/* Primary & secondary actions */}
          <div className="mt-3.5 flex flex-wrap items-center justify-center gap-[10px]">
            <Button
              variant="primary"
              onClick={handleStart}
              className="h-[40px] min-w-[138px] px-4 text-[13px] font-medium"
            >
              <span>{user ? 'Open dashboard' : 'Get started free'}</span>
            </Button>
            <Button
              variant="secondary"
              onClick={() => onNavigate('pricing')}
              className="h-[40px] min-w-[108px] px-4 text-[13px] font-medium bg-[#e8e8e6] border-[#bdbcb2] hover:bg-[#deded9]"
            >
              <span>See pricing</span>
            </Button>
          </div>
        </div>

        {/* Full-bleed recessed deep anodized charcoal live handoff bay */}
        <div className="w-full bg-bay text-bay-ink">
          {/* Scenario selector bezel */}
          <div className="relative border-b border-[#2e2f33]">
            <div className="mx-auto flex max-w-[1344px] items-end justify-start sm:justify-center px-3 sm:px-6 overflow-x-auto no-scrollbar">
              <div
                role="tablist"
                aria-label="Handoff scenarios"
                className="flex items-end gap-1 sm:gap-5 pr-8 sm:pr-0 h-[56px] lg:h-[60px]"
              >
                {SCENARIOS.map((s) => {
                  const active = s.id === activeScenario;
                  return (
                    <button
                      key={s.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => handleScenarioChange(s.id)}
                      className={`relative whitespace-nowrap px-3.5 sm:px-5 pb-3.5 pt-2.5 text-[13px] font-normal tracking-[-0.005em] transition-colors cursor-pointer ${
                        active
                          ? 'text-[#ecece8] font-medium border-b-2 border-[#a8abb2] -mb-px'
                          : 'text-[#8e9198] hover:text-[#c4c7cc] border-b-2 border-transparent -mb-px'
                      }`}
                    >
                      {s.label}
                    </button>
                  );
                })}
              </div>
            </div>
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-0 right-0 w-10 bg-gradient-to-l from-bay to-transparent sm:hidden"
            />
          </div>

          {/* Dual terminal apertures + machined relay circuit plate */}
          <div
            key={`${currentScenario.id}-${transitionKey}`}
            role="tabpanel"
            aria-label={currentScenario.label}
            className="mx-auto grid max-w-[1344px] grid-cols-1 lg:grid-cols-[1fr_264px_1fr] items-center gap-0 px-4 sm:px-[18px] py-4 lg:h-[206px] lg:py-0 animate-swap-in"
          >
            {/* Left terminal aperture */}
            <div className="flex flex-col overflow-hidden rounded-[8px] border border-[#34353a] bg-[#1e1f21] lg:h-[178px]">
              <div className="border-b border-[#34353a] bg-[#25262a] px-3.5 py-[8px] font-mono text-[10.5px] tracking-[0.04em] text-[#a6a9b0]">
                {currentScenario.leftHeader}
              </div>
              <div className="border-b border-[#303136] px-3.5 py-[9px] font-mono text-[12px] text-[#e4e5e7]">
                <span className="text-[#8d9097] mr-2">&gt;</span>
                {currentScenario.leftPrompt}
              </div>
              <div className="flex flex-1 flex-col justify-between gap-2 px-3.5 py-2.5 font-mono text-[11.5px] leading-[1.45]">
                <div className="space-y-0.5 text-[#c4c7cc]">
                  <div>{currentScenario.leftLog}</div>
                  <div className="text-[#e4e5e7]">{currentScenario.leftResult}</div>
                </div>
                <div className="inline-flex items-center gap-1.5 text-[11.5px] font-medium text-[#43b87e]">
                  <span className="inline-flex h-3.5 w-3.5 items-center justify-center rounded-[2px] border border-[#43b87e]/45 bg-[#43b87e]/10">
                    <Check size={9} strokeWidth={2.5} aria-hidden="true" />
                  </span>
                  <span>{currentScenario.savedTag}</span>
                </div>
              </div>
            </div>

            {/* Center anodized relay schematic plate */}
            <div className="flex flex-col items-center justify-start py-4 lg:py-0 lg:pt-[35px] lg:h-[178px]">
              <div
                className="flex h-[72px] w-[264px] items-center justify-center overflow-hidden"
                style={{
                  maskImage:
                    'radial-gradient(ellipse 92% 86% at 50% 54%, #000 55%, transparent 100%)',
                  WebkitMaskImage:
                    'radial-gradient(ellipse 92% 86% at 50% 54%, #000 55%, transparent 100%)',
                }}
              >
                <img
                  src="/assets/plates/bay-relay-plate.png"
                  alt="Khipu hardware relay bridge connecting coding agents"
                  className="block h-[72px] w-[264px] object-contain"
                />
              </div>
              <div className="mt-[2px] text-center font-mono text-[10px] leading-none tracking-[0.005em] text-[#8d9097]">
                {currentScenario.relayCaption}
              </div>
            </div>

            {/* Right terminal aperture */}
            <div className="flex flex-col overflow-hidden rounded-[8px] border border-[#34353a] bg-[#1e1f21] lg:h-[178px]">
              <div className="border-b border-[#34353a] bg-[#25262a] px-3.5 py-[8px] font-mono text-[10.5px] tracking-[0.04em] text-[#a6a9b0]">
                {currentScenario.rightHeader}
              </div>
              <div className="border-b border-[#303136] px-3.5 py-[9px] font-mono text-[12px] text-[#e4e5e7]">
                <span className="text-[#8d9097] mr-2">&gt;</span>
                {currentScenario.rightPrompt}
              </div>
              <div className="border-b border-[#303136] px-3.5 py-[7px] font-mono text-[11px] leading-[1.4] text-[#c4c7cc]">
                <div className="inline-flex items-start gap-1.5">
                  <Info size={12} strokeWidth={1.8} className="mt-[2px] shrink-0 text-[#8d9097]" aria-hidden="true" />
                  <span>{currentScenario.recalled}</span>
                </div>
              </div>
              <div className="flex flex-1 flex-col justify-between gap-1.5 px-3.5 py-2.5 font-mono text-[11.5px] leading-[1.45]">
                <div className="text-[#e4e5e7]">{currentScenario.rightOutput}</div>
                <div className="inline-flex items-center gap-1.5 text-[11.5px] font-medium text-[#43b87e]">
                  <span className="inline-flex h-3.5 w-3.5 items-center justify-center rounded-[2px] border border-[#43b87e]/45 bg-[#43b87e]/10">
                    <Check size={9} strokeWidth={2.5} aria-hidden="true" />
                  </span>
                  <span>{currentScenario.rightStatus}</span>
                </div>
              </div>
            </div>
          </div>

          {/* Bottom calibrated horizontal telemetry strip */}
          <div className="border-t border-[#2e2f33] bg-[#18181b]">
            <div className="mx-auto grid max-w-[1344px] grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 divide-y sm:divide-y-0 sm:divide-x divide-[#2e2f33] px-4 sm:px-6 lg:px-10">
              {TELEMETRY_ITEMS.map((item, idx) => (
                <div
                  key={item.value}
                  className={`flex h-[43px] items-center justify-center gap-1.5 px-3 text-[12px] whitespace-nowrap ${
                    idx === TELEMETRY_ITEMS.length - 1 ? 'col-span-2 sm:col-span-1' : ''
                  }`}
                >
                  <span className="font-semibold text-[#e3e3e0] tabular-nums">{item.value}</span>
                  <span className="text-[#94979e]">{item.label}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Supported tools strip */}
      <section className="border-b border-rule bg-paper-2 py-7" aria-label="Supported AI tools">
        <div className="mx-auto flex max-w-[1160px] flex-wrap items-center justify-between gap-x-8 gap-y-3 px-5 sm:px-8">
          <span className="text-[12px] font-medium uppercase tracking-[0.06em] text-muted">
            Works with
          </span>
          <div className="flex flex-wrap items-center gap-x-8 gap-y-2">
            {TOOLS.map((tool) => (
              <span
                key={tool}
                className="font-body text-[15px] font-semibold text-ink-2 transition-colors hover:text-ink"
              >
                {tool}
              </span>
            ))}
          </div>
        </div>
      </section>

      {/* Solo Continuity & Engineering Team Vaults */}
      <section className="border-b border-rule bg-paper py-20 sm:py-24" aria-label="Solo and team workflows">
        <div className="mx-auto max-w-[1160px] px-5 sm:px-8 space-y-12">
          <div className="max-w-[600px]">
            <h2 className="font-display text-[28px] sm:text-[36px] font-bold leading-[1.12] text-ink">
              Built for solo flow and shared team vaults.
            </h2>
            <p className="mt-3 text-[15.5px] leading-relaxed text-ink-2">
              Keep unfinished personal experiments private on your laptop while verified decisions
              and merged PR knowledge reach every teammate automatically.
            </p>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 border-y border-rule divide-y lg:divide-y-0 lg:divide-x divide-rule">
            {/* Solo Developers */}
            <div className="py-8 lg:pr-10 space-y-4">
              <h3 className="flex items-center gap-2.5 font-display text-[21px] font-bold text-ink">
                <ShieldCheck size={18} strokeWidth={1.9} className="shrink-0 text-ok" aria-hidden="true" />
                <span>Solo: switch tools or laptops without losing momentum.</span>
              </h3>
              <ul className="space-y-2.5 text-[14.5px] text-ink-2">
                <li className="flex items-start gap-2.5">
                  <Check size={15} strokeWidth={2.2} className="mt-1 shrink-0 text-ok" aria-hidden="true" />
                  <span>AST-anchored memory across 9 languages removes stale notes automatically.</span>
                </li>
                <li className="flex items-start gap-2.5">
                  <Check size={15} strokeWidth={2.2} className="mt-1 shrink-0 text-ok" aria-hidden="true" />
                  <span>Dead ends stay recorded so assistants stop retrying failed fixes.</span>
                </li>
                <li className="flex items-start gap-2.5">
                  <Check size={15} strokeWidth={2.2} className="mt-1 shrink-0 text-ok" aria-hidden="true" />
                  <span>Encrypted XChaCha20-Poly1305 sync carries context from work to home.</span>
                </li>
              </ul>
            </div>

            {/* Engineering Teams */}
            <div className="py-8 lg:pl-10 space-y-4">
              <h3 className="flex items-center gap-2.5 font-display text-[21px] font-bold text-ink">
                <Users size={18} strokeWidth={1.9} className="shrink-0 text-cool" aria-hidden="true" />
                <span>Teams: share verified architecture, never unfinished drafts.</span>
              </h3>
              <ul className="space-y-2.5 text-[14.5px] text-ink-2">
                <li className="flex items-start gap-2.5">
                  <Check size={15} strokeWidth={2.2} className="mt-1 shrink-0 text-ok" aria-hidden="true" />
                  <span>Private repository vaults with X25519 RBAC keyrings per teammate.</span>
                </li>
                <li className="flex items-start gap-2.5">
                  <Check size={15} strokeWidth={2.2} className="mt-1 shrink-0 text-ok" aria-hidden="true" />
                  <span>Drafts stay isolated locally; only verified decisions promote upward.</span>
                </li>
                <li className="flex items-start gap-2.5">
                  <Check size={15} strokeWidth={2.2} className="mt-1 shrink-0 text-ok" aria-hidden="true" />
                  <span>GitHub PR merges and CI signals sync directly into every teammate’s agent.</span>
                </li>
              </ul>
            </div>
          </div>

          {/* Interactive trust-tier routing preview */}
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <span className="text-[13px] font-medium text-ink-2">
                Preview how Khipu routes memories
              </span>
              <Tabs value={vaultMode} onValueChange={setVaultMode}>
                <TabsList variant="pill">
                  <TabsTrigger value="draft" variant="pill">Personal Draft</TabsTrigger>
                  <TabsTrigger value="verified" variant="pill">Verified Decision</TabsTrigger>
                </TabsList>
              </Tabs>
            </div>

            <div
              key={vaultMode}
              className="overflow-hidden rounded-[8px] border border-bay-rule bg-bay text-bay-ink animate-swap-in"
            >
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-bay-rule px-4 py-2.5 font-mono text-[11.5px]">
                <span className={vaultMode === 'verified' ? 'text-ok-bay font-medium' : 'text-bay-ink-2 font-medium'}>
                  {currentVault.badge}
                </span>
                <span className="text-bay-muted">{currentVault.route}</span>
              </div>
              <div className="divide-y divide-bay-rule/70 px-4">
                {currentVault.lines.map((row) => (
                  <div
                    key={row.key}
                    className="grid grid-cols-1 sm:grid-cols-[120px_1fr] gap-1 sm:gap-4 py-2.5 font-mono text-[12.5px]"
                  >
                    <span className="text-bay-muted">{row.key}</span>
                    <span className="text-bay-ink">{row.val}</span>
                  </div>
                ))}
              </div>
              <div className="border-t border-bay-rule bg-[#161719] px-4 py-2.5 text-[12px] text-bay-muted">
                {currentVault.footer}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Without / With comparison */}
      <section className="border-b border-rule bg-paper-2 py-20 sm:py-24">
        <div className="mx-auto grid max-w-[1160px] grid-cols-1 lg:grid-cols-[0.82fr_1.18fr] items-start gap-12 px-5 sm:px-8">
          <div>
            <h2 className="font-display text-[28px] sm:text-[34px] font-bold leading-[1.12] text-ink">
              Stop repeating yesterday.
            </h2>
            <Tabs value={compareMode} onValueChange={setCompareMode} className="mt-7">
              <TabsList variant="pill">
                <TabsTrigger value="without" variant="pill">Without Khipu</TabsTrigger>
                <TabsTrigger value="with" variant="pill">With Khipu</TabsTrigger>
              </TabsList>
            </Tabs>
          </div>

          <div
            key={compareMode}
            className="divide-y divide-rule border-y border-rule animate-swap-in"
          >
            {COMPARISON[compareMode].map((line) => (
              <div key={line} className="flex items-start gap-3.5 py-5 text-[16px] text-ink">
                {compareMode === 'with' ? (
                  <Check size={18} strokeWidth={2.2} className="mt-0.5 shrink-0 text-ok" aria-hidden="true" />
                ) : (
                  <X size={18} strokeWidth={2} className="mt-0.5 shrink-0 text-bad" aria-hidden="true" />
                )}
                <span>{line}</span>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Verified benchmark comparison */}
      <section className="bg-paper py-20 sm:py-24" aria-label="Benchmark comparison">
        <div className="mx-auto max-w-[1160px] px-5 sm:px-8 space-y-10">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-6">
            <div className="max-w-[540px]">
              <h2 className="font-display text-[28px] sm:text-[34px] font-bold leading-[1.12] text-ink">
                Fast, local, and verified.
              </h2>
              <p className="mt-3 text-[15px] leading-relaxed text-ink-2">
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
                  className="grid grid-cols-1 sm:grid-cols-[160px_1fr_110px_135px] items-center gap-x-5 gap-y-2 py-4"
                >
                  <div className={`text-[14px] ${row.primary ? 'font-semibold text-ink' : 'text-ink-2'}`}>
                    {row.name}
                  </div>
                  <div className="h-2.5 w-full overflow-hidden rounded-[3px] bg-paper-3 border border-rule">
                    <div
                      className={`h-full transition-all duration-300 ${row.primary ? 'bg-accent' : 'bg-rule-2'}`}
                      style={{ width: `${logBarPct(row.value, 17990)}%` }}
                    />
                  </div>
                  <div className={`font-mono text-[13px] tabular-nums sm:text-right ${row.primary ? 'font-semibold text-[#b53a0f]' : 'text-ink'}`}>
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
                  className="grid grid-cols-1 sm:grid-cols-[160px_1fr_120px_125px] items-center gap-x-5 gap-y-2 py-4"
                >
                  <div className={`text-[14px] ${row.primary ? 'font-semibold text-ink' : 'text-ink-2'}`}>
                    {row.name}
                  </div>
                  <div className="h-2.5 w-full overflow-hidden rounded-[3px] bg-paper-3 border border-rule">
                    <div
                      className={`h-full transition-all duration-300 ${row.primary ? 'bg-accent' : 'bg-rule-2'}`}
                      style={{ width: `${logBarPct(row.value, 26031)}%` }}
                    />
                  </div>
                  <div className={`font-mono text-[13px] tabular-nums sm:text-right ${row.primary ? 'font-semibold text-[#b53a0f]' : 'text-ink'}`}>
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
                    <div className="font-mono text-[26px] sm:text-[30px] font-semibold text-ink tabular-nums leading-none">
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
                      <th className="py-3 px-3 text-ink font-semibold">Khipu</th>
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
                                ? 'font-semibold text-[#126943]'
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

          <p className="max-w-[78ch] text-[12.5px] leading-relaxed text-muted">
            Competitor latency and token numbers come from published LoCoMo evaluations
            (arXiv:2504.19413). Khipu numbers measure local retrieval on LoCoMo (1,536 questions)
            and LongMemEval_S (470 questions) with zero external AI API calls.
          </p>
        </div>
      </section>

      {/* Recessed charcoal privacy closing band */}
      <section className="bg-bay text-bay-ink border-t border-bay-rule py-20 sm:py-24">
        <div className="mx-auto flex max-w-[1160px] flex-col sm:flex-row sm:items-end justify-between gap-8 px-5 sm:px-8">
          <div className="max-w-[540px]">
            <Lock size={20} strokeWidth={1.8} className="mb-4 text-ok-bay" aria-hidden="true" />
            <h2 className="font-display text-[30px] sm:text-[38px] font-bold leading-[1.1] text-bay-ink">
              Private on your machine.
            </h2>
            <p className="mt-3 text-[16px] leading-relaxed text-bay-ink-2">
              Your code and notes are locked on your laptop before they sync. Local use is free
              forever.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <Button variant="primary" size="lg" onClick={handleStart}>
              <span>{user ? 'Open dashboard' : 'Get started free'}</span>
              <ArrowRight size={16} strokeWidth={2} aria-hidden="true" />
            </Button>
            <Button variant="bay" size="lg" onClick={() => onNavigate('pricing')}>
              <span>See pricing</span>
            </Button>
          </div>
        </div>
      </section>
    </div>
  );
}
