import React, { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowRight,
  BookOpen,
  Check,
  Code2,
  GitBranch,
  Layers,
  Lock,
  Moon,
  ShieldAlert,
  Users,
} from 'lucide-react';
import { Button } from './ui/Button.jsx';
import { Tabs, TabsList, TabsTrigger } from './ui/Tabs.jsx';
import { ShaderBanner } from './shaders/ShaderBanner.jsx';
import { SUPPORTED_TOOL_IDS, ToolIcon } from './ToolIcons.jsx';
import { COGNEE_COMPARISON } from '../lib/benchmarks.js';

const CAPABILITIES = [
  {
    id: 'tri-plane',
    tag: 'Markdown + YAML',
    title: 'Atomic File Brain (Obsidian Native)',
    body: 'Every decision, dead end, fact, preference, procedure, and milestone lives as a plain Markdown + YAML file in ~/.vigill/brain/ with a compact <=2 KB _index.yaml map.',
    detail: 'Human-editable in Obsidian or VS Code with zero repo/branch silos and instant watch re-indexing.',
    Icon: Layers,
    docSlug: 'cli-reference',
  },
  {
    id: 'dual-vec',
    tag: '31 MB i8 CPU',
    title: 'Dual-Vector Graph Embeddings & 5-Route Router',
    body: 'Combines original semantic vectors (e_i) with offline graph-smoothed vectors (g_i), ubiquitous-entity-filtered IDF overlap, and a <0.1 ms query router — plus a 7-feature calibrated abstention head (100% on LongMemEval _abs).',
    detail: 'No Docker, Neo4j, Kuzu, or LanceDB required. Implicit lookup feedback improves ranking during Dreaming.',
    Icon: GitBranch,
    docSlug: 'quickstart',
  },
  {
    id: 'ast',
    tag: '9 Languages',
    title: 'Tree-sitter AST Anti-Rot Anchoring',
    body: 'Code memories anchor to normalized AST subtree hashes rather than fragile line numbers. Refactors and comments stay green; deleted symbols archive automatically in under 5 ms with zero LLM tokens.',
    detail: 'Supports Rust, TypeScript, TSX, Python, Go, Java, C, C++, and Ruby.',
    Icon: Code2,
    docSlug: 'quickstart',
  },
  {
    id: 'dead-ends',
    tag: 'Negative Memory',
    title: 'First-Class Dead-End Registry',
    body: 'Failed experiments are stored separately from live facts and surfaced automatically on handoff, stopping incoming coding agents from retrying approaches that already failed.',
    detail: 'Auto-linked to causal parent checkpoints and branch merges.',
    Icon: ShieldAlert,
    docSlug: 'mcp-tools',
  },
  {
    id: 'e2ee',
    tag: 'ML-KEM-768 PQC',
    title: 'Single-Account Encrypted File Sync',
    body: 'Each machine generates a NIST FIPS 203 ML-KEM-768 + X25519 keypair to wrap your single Account Data Key (ADK). Secrets are scrubbed locally, and every synced .md file is Ed25519-signed and verified.',
    detail: 'Opaque 32-hex cloud file IDs, machine_id_hash reinstall dedupe, and automatic deregistration on uninstall.',
    Icon: Lock,
    docSlug: 'encrypted-sync',
  },
  {
    id: 'teams',
    tag: 'X25519 Envelopes',
    title: 'Team Vaults with Draft Isolation',
    body: 'Active drafts and dead ends never leave your machine. Verified architectural decisions promote to shared team vaults with role-based access, GitHub PR/CI signals, and instant revocation.',
    detail: 'Every teammate verifies signatures locally against trusted keys.',
    Icon: Users,
    docSlug: 'team-vaults',
  },
  {
    id: 'dreaming',
    tag: '4 Backends',
    title: 'Sleep-Time Dream Consolidation',
    body: 'Collapse redundant notes and sharpen invariants on your own terms: pure-Rust local mode, local ACP agent, bring-your-own API key (0600 local store), or opt-in stateless Managed Cloud Dreaming.',
    detail: 'Polarity and numeric-identifier guards block conflicting merges.',
    Icon: Moon,
    docSlug: 'dreaming',
  },
];

const SCENARIOS = [
  {
    id: 'hop',
    label: 'Switch tools',
    title: 'Hop between Claude Code, Cursor, and Codex mid-task',
    body: 'When you hit a rate limit or prefer another editor, the next tool starts with your live plan, edited files, and failed attempts instead of a cold start.',
    points: [
      'Silent session opener via MCP (vigill_brief)',
      'Single live workstream per repo and branch',
      'Cross-harness consensus promotes verified rules automatically',
    ],
    Icon: Layers,
  },
  {
    id: 'sync',
    label: 'Multi-device',
    title: 'Encrypted sync between laptops and cloud desktops',
    body: 'Every delta encrypts client-side before leaving your machine. Our relay only ever stores opaque ciphertext bundles.',
    points: [
      'Seamless browser sign-in with zero approval codes',
      'Single personal brain across all devices (Free: 2 · Pro: 10 · Team: 50)',
      'Account Data Key wrapped with ML-KEM-768 + X25519 per machine',
    ],
    Icon: GitBranch,
  },
  {
    id: 'team',
    label: 'Team vaults',
    title: 'Share verified decisions without leaking messy drafts',
    body: 'Personal scratch notes and dead ends remain local. Verified repository decisions sync to teammates through X25519 envelopes.',
    points: [
      'Role-based access with instant offboarding revocation',
      'GitHub PR and CI updates flow into vault context',
      'Local signature verification on every pull',
    ],
    Icon: Users,
  },
  {
    id: 'privacy',
    label: 'Zero plaintext',
    title: 'Local-first privacy with automatic secret scrubbing',
    body: 'API keys, tokens, and custom DLP patterns are redacted before hashing or persistence. Even optional Managed Dreaming runs statelessly.',
    points: [
      'Zero unsafe Rust engine (~7.4 ms local recall)',
      'Works 100% offline with zero account required',
      'Taint-lattice firewall isolates external MCP tools',
    ],
    Icon: Lock,
  },
];

const TOOL_ROWS = [
  { id: 'claude-code', name: 'Claude Code', config: '~/.claude.json', tap: 'JSONL transcript tap + MCP' },
  { id: 'cursor', name: 'Cursor', config: '~/.cursor/mcp.json', tap: 'Global rule + MCP' },
  { id: 'codex', name: 'OpenAI Codex', config: '~/.codex/config.toml', tap: 'JSONL transcript tap + MCP' },
  { id: 'antigravity', name: 'Google Antigravity', config: '~/.gemini/antigravity/mcp_config.json', tap: 'Plugin rule + MCP' },
  { id: 'windsurf', name: 'Windsurf', config: 'Auto-detected MCP config', tap: 'Workspace watcher + MCP' },
  { id: 'opencode', name: 'OpenCode', config: '~/.config/opencode/opencode.json', tap: 'Session MCP tools' },
];

export default function FeaturesPage({ user, onNavigate }) {
  const [activeScenario, setActiveScenario] = useState('hop');
  const scenario = SCENARIOS.find((s) => s.id === activeScenario) || SCENARIOS[0];

  return (
    <div className="bg-background text-foreground">
      <ShaderBanner shaderId="ascii" innerClassName="max-w-[72.5rem]">
        <div className="max-w-[42.5rem] space-y-4">
          <h1 className="text-[clamp(2.35rem,4.6vw,3.6rem)] font-medium leading-[1.06] tracking-[-0.03em] text-foreground">
            Graph intelligence without graph servers.
          </h1>
          <p className="text-[1.0625rem] leading-[1.6] text-foreground/85 max-w-[58ch]">
            Every capability in Vigill runs locally in pure Rust — 31 MB offline{' '}
            <code className="font-mono text-[0.9em]">i8</code> neural embeddings, zero LLM-on-write,
            human-editable Markdown files, and optional post-quantum cloud sync.
          </p>
          <div className="flex flex-wrap items-center gap-3 pt-2">
            <Button variant="primary" size="md" onClick={() => onNavigate?.('benchmarks')}>
              <span>See benchmarks</span>
              <ArrowRight size={15} strokeWidth={1.9} aria-hidden="true" />
            </Button>
            <Button variant="secondary" size="md" onClick={() => onNavigate?.('docs', null, 'quickstart')}>
              <BookOpen size={15} strokeWidth={1.9} aria-hidden="true" />
              <span>Read the docs</span>
            </Button>
          </div>
        </div>
      </ShaderBanner>

      <div className="mx-auto max-w-[72.5rem] px-5 sm:px-8 pb-24 space-y-20">
        {/* Structured Architectural Capability Ledger (distinct knotted-cord rail) */}
        <section aria-label="Core capabilities" className="border-t border-border pt-12">
          <div className="max-w-[33.75rem] mb-10">
            <h2 className="text-[1.75rem] sm:text-[2rem] font-medium tracking-[-0.025em] text-foreground">
              Seven systems working together
            </h2>
          </div>

          <div className="divide-y divide-border border-y border-border">
            {CAPABILITIES.map(({ id, tag, title, body, detail, Icon, docSlug }) => (
              <div
                key={id}
                className="group grid grid-cols-1 md:grid-cols-[240px_1fr_auto] gap-5 md:gap-8 py-7 px-3 -mx-3 rounded-[14px] items-start hover:bg-surface-low/75 transition-[background-color,transform] duration-200 ease-[cubic-bezier(0.2,0,0,1)]"
              >
                <div className="flex items-start gap-3">
                  <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] border border-border bg-surface-low text-primary">
                    <Icon size={17} strokeWidth={1.8} aria-hidden="true" />
                  </span>
                  <div>
                    <div className="font-mono text-[0.7188rem] font-medium text-primary">{tag}</div>
                    <h3 className="text-[1.0625rem] font-medium text-foreground mt-0.5">{title}</h3>
                  </div>
                </div>
                <div className="space-y-1.5">
                  <p className="text-[0.9375rem] leading-[1.65] text-foreground max-w-[62ch]">{body}</p>
                  <p className="text-[0.8438rem] text-muted-foreground">{detail}</p>
                </div>
                <a
                  href={`/docs/${docSlug}`}
                  onClick={(e) => onNavigate?.('docs', e, docSlug)}
                  className="inline-flex items-center gap-1.5 text-[0.8438rem] font-medium text-primary hover:underline underline-offset-4 whitespace-nowrap md:pt-1"
                >
                  <span>Docs</span>
                  <ArrowRight size={14} strokeWidth={2} aria-hidden="true" />
                </a>
              </div>
            ))}
          </div>
        </section>

        {/* Interactive Workflow Explorer (moved here from Landing to stop page bleed) */}
        <section aria-label="Developer workflows" className="space-y-7">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div className="max-w-[32.5rem] space-y-1.5">
              <h2 className="text-[1.75rem] sm:text-[2rem] font-medium tracking-[-0.025em] text-foreground">
                Workflows across every setup
              </h2>
              <p className="text-[0.9375rem] text-muted-foreground">
                Solo laptops, multi-machine sync, team vaults, and strict air-gapped local work.
              </p>
            </div>
            <Tabs value={activeScenario} onValueChange={setActiveScenario}>
              <TabsList variant="pill" className="flex-wrap rounded-[20px] sm:rounded-full">
                {SCENARIOS.map((s) => (
                  <TabsTrigger key={s.id} value={s.id} variant="pill">
                    {s.label}
                  </TabsTrigger>
                ))}
              </TabsList>
            </Tabs>
          </div>

          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={scenario.id}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.2, ease: [0.2, 0, 0, 1] }}
              className="grid grid-cols-1 lg:grid-cols-12 gap-6 rounded-[16px] border border-border bg-surface-low p-7 sm:p-9"
            >
              <div className="lg:col-span-7 space-y-4">
                <span className="inline-flex h-10 w-10 items-center justify-center rounded-[10px] bg-primary-container text-on-primary-container">
                  <scenario.Icon size={20} strokeWidth={1.8} aria-hidden="true" />
                </span>
                <h3 className="text-[1.5rem] font-medium leading-[1.2] tracking-[-0.02em] text-foreground">
                  {scenario.title}
                </h3>
                <p className="text-[0.9688rem] leading-[1.65] text-muted-foreground max-w-[54ch]">
                  {scenario.body}
                </p>
              </div>
              <ul className="lg:col-span-5 flex flex-col justify-center space-y-3 border-t lg:border-t-0 lg:border-l border-border pt-6 lg:pt-0 lg:pl-8">
                {scenario.points.map((pt) => (
                  <li key={pt} className="flex items-start gap-2.5 text-[0.9062rem] text-foreground">
                    <Check size={16} strokeWidth={2.2} className="mt-0.5 shrink-0 text-ok" aria-hidden="true" />
                    <span>{pt}</span>
                  </li>
                ))}
              </ul>
            </motion.div>
          </AnimatePresence>
        </section>

        {/* Supported Tool Matrix */}
        <section aria-label="Supported AI coding tools" className="space-y-6">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <h2 className="text-[1.625rem] font-medium tracking-[-0.025em] text-foreground">
              One setup, six coding tools
            </h2>
            <a
              href="/docs/supported-tools"
              onClick={(e) => onNavigate?.('docs', e, 'supported-tools')}
              className="inline-flex items-center gap-1.5 text-[0.875rem] font-medium text-primary hover:underline underline-offset-4"
            >
              <span>Hydration profiles</span>
              <ArrowRight size={14} strokeWidth={2} aria-hidden="true" />
            </a>
          </div>

          <div className="overflow-x-auto rounded-[16px] border border-border/70 bg-surface-low">
            <table className="w-full min-w-[560px] text-left border-collapse text-[0.875rem]">
              <thead>
                <tr className="border-b border-border bg-surface/60 font-mono text-[0.7188rem] uppercase tracking-[0.05em] text-muted-foreground">
                  <th className="py-3 px-5 font-medium">Tool</th>
                  <th className="py-3 px-5 font-medium">Auto-configured path</th>
                  <th className="py-3 px-5 font-medium">Integration</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/70">
                {TOOL_ROWS.map((row) => (
                  <tr key={row.id}>
                    <td className="py-3.5 px-5 font-medium text-foreground">
                      <span className="inline-flex items-center gap-2.5">
                        <ToolIcon tool={row.id} size={16} />
                        <span>{row.name}</span>
                      </span>
                    </td>
                    <td className="py-3.5 px-5 font-mono text-[0.7812rem] text-muted-foreground">
                      {row.config}
                    </td>
                    <td className="py-3.5 px-5 text-muted-foreground">{row.tap}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* Direct comparison matrix vs Cognee & RAG */}
        <section aria-label="Vigill vs Cognee" className="space-y-6">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <h2 className="text-[1.625rem] font-medium tracking-[-0.025em] text-foreground">
              Vigill vs Cognee vs vector RAG
            </h2>
            <a
              href="/benchmarks"
              onClick={(e) => onNavigate?.('benchmarks', e)}
              className="inline-flex items-center gap-1.5 text-[0.875rem] font-medium text-primary hover:underline underline-offset-4"
            >
              <span>Full benchmark proof</span>
              <ArrowRight size={14} strokeWidth={2} aria-hidden="true" />
            </a>
          </div>
          <div className="overflow-x-auto rounded-[16px] border border-border/70 bg-surface-low">
            <table className="w-full min-w-[680px] text-left border-collapse text-[0.875rem]">
              <thead>
                <tr className="border-b border-border bg-surface/60 font-mono text-[0.7188rem] uppercase tracking-[0.05em] text-muted-foreground">
                  <th className="py-3 px-5 font-medium">Dimension</th>
                  <th className="py-3 px-5 font-medium text-primary">Vigill v0.4.1</th>
                  <th className="py-3 px-5 font-medium">Cognee (v1.6)</th>
                  <th className="py-3 px-5 font-medium">Basic Vector RAG</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/70">
                {COGNEE_COMPARISON.map((row) => (
                  <tr key={row.dimension}>
                    <td className="py-3 px-5 font-medium text-foreground">{row.dimension}</td>
                    <td className="py-3 px-5 font-medium text-foreground bg-primary-container/20">{row.vigill}</td>
                    <td className="py-3 px-5 text-muted-foreground">{row.cognee}</td>
                    <td className="py-3 px-5 text-muted-foreground">{row.rag}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* Focused CTA */}
        <section className="flex flex-wrap items-center justify-between gap-6 rounded-[16px] border border-border bg-surface-low p-7 sm:p-9">
          <div className="space-y-1.5">
            <h2 className="text-[1.375rem] font-medium text-foreground">Ready to install?</h2>
            <p className="text-[0.9375rem] text-muted-foreground">
              Free forever locally across all {SUPPORTED_TOOL_IDS.length} tools. Start manually or hand off to your agent.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Button variant="primary" size="md" onClick={() => onNavigate?.('docs', null, 'install-by-agent')}>
              <span>Install by agent</span>
              <ArrowRight size={15} strokeWidth={2} aria-hidden="true" />
            </Button>
            <Button variant="secondary" size="md" onClick={() => onNavigate?.('app-home')}>
              <span>{user ? 'Open Console' : 'Create free account'}</span>
            </Button>
          </div>
        </section>
      </div>
    </div>
  );
}
