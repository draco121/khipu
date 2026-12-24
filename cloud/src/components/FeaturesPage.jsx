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
    tag: 'Readable notes',
    title: 'Plain files you actually own',
    body: 'Every decision, dead end, fact, preference, and milestone lives as a clean Markdown note on your computer — open directly in Obsidian or any editor.',
    detail: 'Human-readable, easy to back up, and never locked inside one vendor.',
    Icon: Layers,
    docSlug: 'cli-reference',
  },
  {
    id: 'dual-vec',
    tag: 'Smart recall',
    title: 'Fast local search that connects the dots',
    body: 'Vigill understands meaning, exact terms, and how related notes connect — all privately on your laptop CPU in about 40 milliseconds, with built-in confidence checks.',
    detail: 'No extra database servers, no GPU, and no API bill every time you save a note.',
    Icon: GitBranch,
    docSlug: 'quickstart',
  },
  {
    id: 'ast',
    tag: '9 languages',
    title: 'Stays accurate as your code evolves',
    body: 'Code memories stay linked to the real functions and modules behind them. Refactors stay valid; deleted code archives quietly so stale advice disappears.',
    detail: 'Works across Rust, TypeScript, TSX, Python, Go, Java, C, C++, and Ruby.',
    Icon: Code2,
    docSlug: 'quickstart',
  },
  {
    id: 'dead-ends',
    tag: 'Lessons learned',
    title: 'Remembers what already failed',
    body: 'Failed approaches are tracked separately from active decisions and surfaced automatically when you start a new session — saving you from repeating old mistakes.',
    detail: 'Shared cleanly across every AI coding tool you use.',
    Icon: ShieldAlert,
    docSlug: 'mcp-tools',
  },
  {
    id: 'e2ee',
    tag: 'End-to-end encrypted',
    title: 'Private sync across your devices',
    body: 'Passwords and API keys are hidden automatically before saving. Synced notes lock on your laptop with post-quantum ready encryption before touching the cloud.',
    detail: 'We cannot read your notes. Reinstalling or revoking a lost laptop stays simple.',
    Icon: Lock,
    docSlug: 'encrypted-sync',
  },
  {
    id: 'teams',
    tag: 'Team sharing',
    title: 'Share decisions without sharing drafts',
    body: 'Work-in-progress notes and personal dead ends stay on your laptop. Verified project decisions flow smoothly to teammates with role-based access and instant revocation.',
    detail: 'Pull requests and CI signals keep shared context up to date.',
    Icon: Users,
    docSlug: 'team-vaults',
  },
  {
    id: 'dreaming',
    tag: 'Automatic cleanup',
    title: 'Quiet background organization',
    body: 'Vigill periodically tidies redundant notes and sharpens key takeaways using your choice of local mode, your existing coding tool, your own API key, or managed cloud help.',
    detail: 'Pinned rules are always protected, and conflicting facts are never silently overwritten.',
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
      'Automatic context handoff between sessions',
      'Keeps active goals, decisions, and dead ends together',
      'Works across all six supported coding tools',
    ],
    Icon: Layers,
  },
  {
    id: 'sync',
    label: 'Multi-device',
    title: 'Encrypted sync between laptops and devboxes',
    body: 'Notes encrypt on your computer before leaving your machine. Our relay only ever stores locked, unreadable backups.',
    points: [
      'Quick browser sign-in with zero approval codes',
      'One personal memory across devices (Free: 2 · Pro: 10 · Team: 50)',
      'Post-quantum ready encryption on every synced note',
    ],
    Icon: GitBranch,
  },
  {
    id: 'team',
    label: 'Team vaults',
    title: 'Share verified decisions without leaking messy drafts',
    body: 'Personal scratch notes and dead ends remain local. Verified project decisions sync cleanly to teammates.',
    points: [
      'Role-based access with instant offboarding revocation',
      'Pull request and CI updates flow into shared context',
      'Teammates verify authenticity locally on every sync',
    ],
    Icon: Users,
  },
  {
    id: 'privacy',
    label: 'Private by default',
    title: 'Local-first privacy with automatic secret hiding',
    body: 'API keys, tokens, and sensitive patterns are stripped automatically before anything is saved.',
    points: [
      'Runs fast and privately on your laptop',
      'Works 100% offline with zero account required',
      'Your memories stay readable in plain Markdown',
    ],
    Icon: Lock,
  },
];

const TOOL_ROWS = [
  { id: 'claude-code', name: 'Claude Code', config: '~/.claude.json', tap: 'Automatic session sync + MCP' },
  { id: 'cursor', name: 'Cursor', config: '~/.cursor/mcp.json', tap: 'Global rule + MCP' },
  { id: 'codex', name: 'OpenAI Codex', config: '~/.codex/config.toml', tap: 'Automatic session sync + MCP' },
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
            Lasting memory without servers to run.
          </h1>
          <p className="text-[1.0625rem] leading-[1.6] text-foreground/85 max-w-[58ch]">
            Vigill runs quietly on your laptop — readable notes you own, fast local recall, and
            end-to-end encrypted sync when you want it across devices.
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

        {/* Direct comparison matrix vs Cognee */}
        <section aria-label="Vigill vs Cognee" className="space-y-6">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <h2 className="text-[1.625rem] font-medium tracking-[-0.025em] text-foreground">
              Vigill vs Cognee
            </h2>
            <a
              href="/benchmarks"
              onClick={(e) => onNavigate?.('benchmarks', e)}
              className="inline-flex items-center gap-1.5 text-[0.875rem] font-medium text-primary hover:underline underline-offset-4"
            >
              <span>See public benchmarks</span>
              <ArrowRight size={14} strokeWidth={2} aria-hidden="true" />
            </a>
          </div>
          <div className="overflow-x-auto rounded-[16px] border border-border/70 bg-surface-low">
            <table className="w-full min-w-[680px] text-left border-collapse text-[0.875rem]">
              <thead>
                <tr className="border-b border-border bg-surface/60 font-mono text-[0.7188rem] uppercase tracking-[0.05em] text-muted-foreground">
                  <th className="py-3 px-5 font-medium">Area</th>
                  <th className="py-3 px-5 font-medium text-primary">Vigill</th>
                  <th className="py-3 px-5 font-medium">Cognee</th>
                  <th className="py-3 px-5 font-medium">How to choose</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/70">
                {COGNEE_COMPARISON.map((row) => (
                  <tr key={row.dimension}>
                    <td className="py-3 px-5 font-medium text-foreground">{row.dimension}</td>
                    <td className="py-3 px-5 font-medium text-foreground bg-primary-container/20">{row.vigill}</td>
                    <td className="py-3 px-5 text-muted-foreground">{row.cognee}</td>
                    <td className="py-3 px-5 text-muted-foreground">{row.bestFor}</td>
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
