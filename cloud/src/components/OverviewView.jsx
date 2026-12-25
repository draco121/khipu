import React, { useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Ban,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Code2,
  Copy,
  KeyRound,
  Laptop,
  LayoutGrid,
  List,
  Lock,
  Moon,
  Network,
  Plus,
  RefreshCw,
  ShieldCheck,
  Terminal,
  Trash2,
  Unlock,
} from 'lucide-react';
import { Button } from './ui/Button.jsx';
import { Badge } from './ui/Badge.jsx';
import { ToolIcon } from './ToolIcons.jsx';
import { getEntitlements } from '../lib/entitlements.js';
import { fullTimestamp, timeAgo } from '../lib/time.js';

const SUPPORTED_HARNESSES = [
  { id: 'claude-code', label: 'Claude Code' },
  { id: 'antigravity', label: 'Antigravity' },
  { id: 'cursor', label: 'Cursor' },
  { id: 'codex', label: 'OpenAI Codex' },
  { id: 'windsurf', label: 'Windsurf' },
  { id: 'opencode', label: 'OpenCode' },
];

function formatBytes(hex) {
  const bytes = Math.floor((hex?.length || 0) / 2);
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${bytes} B`;
}

function deltaSizeLabel(delta) {
  if (Number.isFinite(Number(delta.ciphertextBytes))) {
    const n = Number(delta.ciphertextBytes);
    if (n >= 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} MB`;
    if (n >= 1024) return `${(n / 1024).toFixed(1)} KB`;
    return `${n} B`;
  }
  return formatBytes(delta.ciphertextHex);
}

export default function OverviewView({
  account,
  devices,
  deltas,
  telemetrySummary,
  recentDreamRuns,
  dreamSummary = null,
  activeDeviceCount,
  totalEvents,
  fingerprintToName,
  onSwitchMode,
  onNavigate,
  onConnectDevice,
  onOpenCliSetup,
  onRefresh,
  copiedId,
  onCopy,
  bridgeConnected = false,
  bridgeOverview = null,
  onOpenBridge,
  onTriggerLocalSync,
  syncingLocal = false,
}) {
  const [checklistOpen, setChecklistOpen] = useState(true);

  const hasTelemetry = Boolean(telemetrySummary?.hasTelemetry);
  const connectedHarnesses = useMemo(
    () => new Set(telemetrySummary?.harnesses || []),
    [telemetrySummary]
  );

  const activeDevices = useMemo(
    () => devices.filter((d) => d.status === 'active'),
    [devices]
  );
  const adkReadyCount = useMemo(
    () => activeDevices.filter((d) => d.adkReady).length,
    [activeDevices]
  );

  const lastSync = deltas.length > 0 ? timeAgo(deltas[0].createdAt) : 'Never';
  const latestDream = recentDreamRuns && recentDreamRuns.length > 0 ? recentDreamRuns[0] : null;
  const maxDevices = account?.maxDevices ?? 2;

  const steps = [
    {
      id: 'install',
      label: 'Install Vigill CLI on your machine',
      done: activeDeviceCount > 0 || deltas.length > 0,
      actionLabel: 'CLI guide',
      onAction: onOpenCliSetup,
    },
    {
      id: 'pair',
      label: 'Connect your first device',
      done: activeDeviceCount > 0,
      actionLabel: 'Connect device',
      onAction: onConnectDevice,
    },
    {
      id: 'setup',
      label: 'Run the vigill setup wizard (tools, daemon & sync)',
      done: connectedHarnesses.size > 0,
      copyCmd: 'vigill setup',
    },
    {
      id: 'sync',
      label: 'Complete your first encrypted sync',
      done: deltas.length > 0,
      copyCmd: 'vigill remote sync',
    },
  ];
  const completedSteps = steps.filter((s) => s.done).length;
  const showChecklist = completedSteps < steps.length;

  const recallsTotal = Number(telemetrySummary?.recallsTotal || 0);
  const activeCapsules = Number(telemetrySummary?.activeCapsules || 0);
  const coldCapsules = Number(telemetrySummary?.coldCapsules || 0);
  const deadEndsCount = Number(telemetrySummary?.deadEndsCount || 0);
  const astGreen = Number(telemetrySummary?.astGreen || 0);
  const astDrifted = Number(telemetrySummary?.astDrifted || 0);
  const astOrphaned = Number(telemetrySummary?.astOrphaned || 0);
  const secretsScrubbed = Number(telemetrySummary?.secretsScrubbed || 0);
  const autoInvariants = Number(telemetrySummary?.autoInvariants || 0);

  const astTotal = astGreen + astDrifted;
  const astFreshPct = astTotal > 0 ? Math.round((astGreen / astTotal) * 100) : null;
  const totalTracked = activeCapsules + coldCapsules;
  const noisePrunedPct = totalTracked > 0 ? Math.round((coldCapsules / totalTracked) * 100) : 0;
  const signalPct = totalTracked > 0 ? 100 - noisePrunedPct : 100;

  const dreamStats = useMemo(() => {
    if (dreamSummary && typeof dreamSummary === 'object') {
      return {
        totalRuns: Number(dreamSummary.totalRuns || 0),
        merged: Number(dreamSummary.merged || 0),
        contradictionsResolved: Number(dreamSummary.contradictionsResolved || 0),
        staleArchived: Number(dreamSummary.staleArchived || 0),
      };
    }
    const realRuns = (recentDreamRuns || []).filter((r) => !r.dryRun);
    return realRuns.reduce(
      (acc, r) => ({
        totalRuns: acc.totalRuns + 1,
        merged: acc.merged + Number(r.synthesizedCreated || 0),
        contradictionsResolved: acc.contradictionsResolved + Number(r.contradictionsResolved || 0),
        staleArchived: acc.staleArchived + Number(r.staleArchived || 0),
      }),
      { totalRuns: 0, merged: 0, contradictionsResolved: 0, staleArchived: 0 }
    );
  }, [dreamSummary, recentDreamRuns]);

  const memoriesHeadline = hasTelemetry ? activeCapsules : totalEvents;
  const memoriesSub = hasTelemetry
    ? `${coldCapsules} archived · ${deadEndsCount} dead ends`
    : `${deltas.length} encrypted ${deltas.length === 1 ? 'bundle' : 'bundles'}`;

  const toolCount = connectedHarnesses.size;
  const toolNoun = toolCount === 1 ? 'tool' : 'tools';

  const resolveDeviceName = (fp) => {
    if (fingerprintToName instanceof Map) {
      return fingerprintToName.get(fp) || String(fp || '').slice(0, 12);
    }
    if (fingerprintToName && typeof fingerprintToName === 'object') {
      return fingerprintToName[fp] || String(fp || '').slice(0, 12);
    }
    return String(fp || '').slice(0, 12);
  };

  return (
    <div className="mx-auto w-full max-w-[85rem] px-5 sm:px-8 py-7 space-y-7">
      <header className="flex flex-wrap items-end justify-between gap-4 border-b border-border/60 pb-5">
        <div>
          <h1 className="text-[1.5rem] font-medium tracking-[-0.03em] text-foreground">Overview</h1>
          <p className="mt-1 text-[0.875rem] text-muted-foreground">
            Context-rot savings, verified memory health, and sync activity.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            className="inline-flex items-center gap-0.5 rounded-full border border-border/70 bg-surface-low p-1"
            role="group"
            aria-label="Switch overview mode"
          >
            <button
              type="button"
              aria-pressed="true"
              className="inline-flex h-7 items-center gap-1.5 rounded-full bg-primary-container px-3 text-[0.75rem] font-medium text-on-primary-container cursor-pointer"
            >
              <LayoutGrid size={13} strokeWidth={1.8} aria-hidden="true" />
              <span>Overview</span>
            </button>
            <button
              type="button"
              aria-pressed="false"
              onClick={() => onSwitchMode('graph')}
              className="inline-flex h-7 items-center gap-1.5 rounded-full px-3 text-[0.75rem] font-medium text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
            >
              <Network size={13} strokeWidth={1.8} aria-hidden="true" />
              <span>Map</span>
            </button>
            <button
              type="button"
              aria-pressed="false"
              onClick={() => onSwitchMode('log')}
              className="inline-flex h-7 items-center gap-1.5 rounded-full px-3 text-[0.75rem] font-medium text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
            >
              <List size={13} strokeWidth={1.8} aria-hidden="true" />
              <span>Log</span>
            </button>
          </div>

          <Button variant="ghost" size="icon" onClick={onRefresh} aria-label="Refresh workspace">
            <RefreshCw size={15} strokeWidth={1.75} aria-hidden="true" />
          </Button>

          {(() => {
            const ent = getEntitlements(account);
            if (!ent.unlimitedDevices && activeDeviceCount >= ent.maxDevices && ent.nextPlanLabel) {
              return (
                <Button variant="secondary" size="sm" onClick={() => onNavigate('app-billing')}>
                  <Lock size={13} strokeWidth={2} aria-hidden="true" />
                  <span>Device limit · Upgrade</span>
                </Button>
              );
            }
            return (
              <Button variant="primary" size="sm" onClick={onConnectDevice}>
                <Plus size={14} strokeWidth={2} aria-hidden="true" />
                <span>Connect device</span>
              </Button>
            );
          })()}
        </div>
      </header>

      {/* Live Workspace Telemetry Strip */}
      <section className="rounded-[24px] border border-border/70 bg-surface-low px-5 py-4 sm:px-6 sm:py-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-3">
              <span className="text-[0.9375rem] font-medium text-foreground">
                {(() => {
                  const ent = getEntitlements(account);
                  return ent.unlimitedDevices
                    ? `${activeDeviceCount} ${activeDeviceCount === 1 ? 'device' : 'devices'} synced · Unlimited`
                    : `${activeDeviceCount} / ${ent.maxDevices} ${activeDeviceCount === 1 ? 'device' : 'devices'} synced`;
                })()}
              </span>
              <span className="inline-flex items-center gap-1.5 text-[0.75rem] font-medium text-muted-foreground">
                <span className="h-1.5 w-1.5 rounded-full bg-ok" aria-hidden="true" />
                <span>Encrypted sync active</span>
              </span>
            </div>
            <p className="font-mono text-[0.75rem] text-muted-foreground">
              Last sync {lastSync} · {memoriesHeadline} memories · {memoriesSub}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {bridgeConnected && onTriggerLocalSync && (
              <Button variant="tonal" size="sm" onClick={onTriggerLocalSync} disabled={syncingLocal}>
                <RefreshCw size={14} strokeWidth={2} className={syncingLocal ? 'animate-spin' : ''} aria-hidden="true" />
                <span>{syncingLocal ? 'Syncing...' : 'Sync now'}</span>
              </Button>
            )}
            <Button variant="secondary" size="sm" onClick={onOpenCliSetup}>
              <Terminal size={14} strokeWidth={1.8} aria-hidden="true" />
              <span>CLI setup</span>
            </Button>
          </div>
        </div>
      </section>

      {/* First-run activation checklist (auto-hidden once all 4 steps complete) */}
      {showChecklist && (
        <section className="rounded-[20px] border border-border/70 bg-surface-low overflow-hidden">
          <button
            type="button"
            aria-expanded={checklistOpen}
            onClick={() => setChecklistOpen((v) => !v)}
            className="flex w-full items-center justify-between gap-4 px-5 py-3.5 text-left hover:bg-surface/60 transition-colors cursor-pointer"
          >
            <div className="flex flex-wrap items-center gap-3">
              <h2 className="text-[0.9375rem] font-medium tracking-[-0.02em] text-foreground">
                Finish setting up Vigill
              </h2>
              <Badge variant="accent">
                {completedSteps} of {steps.length} complete
              </Badge>
            </div>
            {checklistOpen ? (
              <ChevronUp size={16} className="text-muted-foreground shrink-0" aria-hidden="true" />
            ) : (
              <ChevronDown size={16} className="text-muted-foreground shrink-0" aria-hidden="true" />
            )}
          </button>

          {checklistOpen && (
            <ol className="divide-y divide-border/60 border-t border-border/60">
              {steps.map((step, idx) => (
                <li
                  key={step.id}
                  className="flex flex-wrap items-center justify-between gap-3 px-5 py-3"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    {step.done ? (
                      <CheckCircle2 size={16} strokeWidth={2} className="text-ok shrink-0" aria-hidden="true" />
                    ) : (
                      <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-border/70 bg-surface font-mono text-[0.6562rem] font-medium text-foreground tabular-nums">
                        {idx + 1}
                      </span>
                    )}
                    <span className={`text-[0.8438rem] ${step.done ? 'text-muted-foreground line-through' : 'text-foreground'}`}>
                      {step.label}
                    </span>
                  </div>

                  {!step.done && step.onAction && (
                    <Button variant="secondary" size="sm" onClick={step.onAction}>
                      {step.actionLabel}
                    </Button>
                  )}

                  {!step.done && step.copyCmd && (
                    <button
                      type="button"
                      onClick={() => onCopy(`chk-${step.id}`, step.copyCmd)}
                      className="inline-flex items-center gap-2 rounded-full border border-border/70 bg-surface px-3 py-1.5 font-mono text-[0.75rem] text-foreground hover:bg-surface-high transition-colors cursor-pointer"
                    >
                      <span>{step.copyCmd}</span>
                      {copiedId === `chk-${step.id}` ? (
                        <Check size={12} className="text-ok" aria-hidden="true" />
                      ) : (
                        <Copy size={12} className="text-muted-foreground" aria-hidden="true" />
                      )}
                    </button>
                  )}
                </li>
              ))}
            </ol>
          )}
        </section>
      )}

      {/* Single flat telemetry ledger — zero duplicate KPIs or nested boxes */}
      <section aria-label="Memory health telemetry" className="space-y-5">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-x-6 gap-y-5 border-y border-border/70 py-5">
          <div>
            <div className="inline-flex items-center gap-1.5 text-[0.75rem] font-medium text-muted-foreground">
              <Activity size={13} strokeWidth={1.9} aria-hidden="true" />
              <span>Recalls served</span>
            </div>
            <div className="mt-2 font-mono text-[1.85rem] font-medium text-foreground tabular-nums leading-none tracking-[-0.03em]">
              {hasTelemetry ? recallsTotal.toLocaleString() : memoriesHeadline}
            </div>
            <div className="mt-1.5 font-mono text-[0.7188rem] text-muted-foreground tabular-nums">
              {hasTelemetry
                ? `${activeCapsules} active · ${autoInvariants}/32 invariants`
                : memoriesSub}
            </div>
          </div>

          <div>
            <div className="inline-flex items-center gap-1.5 text-[0.75rem] font-medium text-muted-foreground">
              <Code2 size={13} strokeWidth={1.9} aria-hidden="true" />
              <span>Context freshness</span>
            </div>
            <div className="mt-2 flex items-baseline gap-2">
              <span className="font-mono text-[1.85rem] font-medium text-foreground tabular-nums leading-none tracking-[-0.03em]">
                {hasTelemetry ? (astFreshPct !== null ? `${astFreshPct}%` : activeCapsules) : '—'}
              </span>
              {hasTelemetry && astDrifted > 0 && (
                <span className="text-[0.7188rem] font-medium text-primary">{astDrifted} drifted</span>
              )}
            </div>
            <div className="mt-1.5 font-mono text-[0.7188rem] text-muted-foreground tabular-nums">
              {hasTelemetry
                ? `${astGreen} fresh · ${astOrphaned} pruned`
                : 'Code-anchored accuracy'}
            </div>
          </div>

          <div>
            <div className="inline-flex items-center gap-1.5 text-[0.75rem] font-medium text-muted-foreground">
              <Ban size={13} strokeWidth={1.9} aria-hidden="true" />
              <span>Dead ends guarded</span>
            </div>
            <div className="mt-2 font-mono text-[1.85rem] font-medium text-foreground tabular-nums leading-none tracking-[-0.03em]">
              {hasTelemetry ? deadEndsCount.toLocaleString() : '—'}
            </div>
            <div className="mt-1.5 text-[0.7188rem] text-muted-foreground">
              {hasTelemetry
                ? `Across ${toolCount || 1} connected ${toolCount === 1 ? 'tool' : 'tools'}`
                : 'Negative memory guards'}
            </div>
          </div>

          <div>
            <div className="inline-flex items-center gap-1.5 text-[0.75rem] font-medium text-muted-foreground">
              <ShieldCheck size={13} strokeWidth={1.9} aria-hidden="true" />
              <span>Secrets scrubbed</span>
            </div>
            <div className="mt-2 font-mono text-[1.85rem] font-medium text-foreground tabular-nums leading-none tracking-[-0.03em]">
              {hasTelemetry ? secretsScrubbed.toLocaleString() : '—'}
            </div>
            <div className="mt-1.5 text-[0.7188rem] text-muted-foreground">
              Redacted before sync
            </div>
          </div>
        </div>

        {/* Single flat signal-to-noise bar (no nested cards repeating KPIs) */}
        <section
          aria-label="How Vigill protects your context"
          className="space-y-3"
        >
          <div className="flex flex-wrap items-baseline justify-between gap-3">
            <h2 className="text-[0.9375rem] font-medium tracking-[-0.02em] text-foreground">
              Signal vs. retired context
            </h2>
            <span className="font-mono text-[0.75rem] text-muted-foreground tabular-nums">
              {hasTelemetry
                ? `${activeCapsules} active · ${coldCapsules} retired · ${noisePrunedPct}% kept out of prompts`
                : 'Awaiting CLI telemetry'}
            </span>
          </div>

          {hasTelemetry ? (
            <div className="space-y-2">
              <div
                className="h-2 w-full overflow-hidden rounded-full bg-surface-high"
                role="img"
                aria-label={`${signalPct}% active prompt signal, ${noisePrunedPct}% retired cold archive`}
              >
                <div
                  className="h-full rounded-full bg-primary transition-[width] duration-300"
                  style={{ width: `${Math.max(activeCapsules > 0 ? 2 : 0, signalPct)}%` }}
                />
              </div>
              <p className="text-[0.8125rem] text-muted-foreground">
                {dreamStats.merged} duplicates merged · {dreamStats.contradictionsResolved} conflicts resolved · {astOrphaned} deleted symbols auto-evicted
              </p>
            </div>
          ) : (
            <p className="text-[0.8125rem] text-muted-foreground leading-relaxed">
              Run <code className="font-mono text-[0.75rem] text-foreground">vigill remote sync</code> on a paired
              device to stream zero-plaintext counts of stale context removed from your prompts.
            </p>
          )}
        </section>
      </section>

      {/* Two-column asymmetric operational console */}
      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)] gap-6 items-start">
        {/* Left column: Active Local Workstream + Connected Harnesses + Recent Sync Activity */}
        <div className="space-y-6 min-w-0">
          {bridgeConnected && bridgeOverview?.brief?.latest_workstream && (
            <section className="rounded-[20px] border border-primary/35 bg-surface-low p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Badge variant="accent">Active workstream</Badge>
                  <span className="font-mono text-[0.7188rem] text-muted-foreground">
                    {bridgeOverview.branch}
                  </span>
                </div>
                <Button variant="ghost" size="sm" onClick={() => onNavigate('app-workstreams')}>
                  <span>Open workstreams</span>
                  <ArrowRight size={13} aria-hidden="true" />
                </Button>
              </div>
              <p className="text-[1rem] font-medium text-foreground leading-snug">
                {bridgeOverview.brief.latest_workstream.objective}
              </p>
              <div className="font-mono text-[0.75rem] text-muted-foreground tabular-nums">
                {bridgeOverview.brief.latest_workstream.done_steps?.length || 0} done ·{' '}
                {bridgeOverview.brief.latest_workstream.pending_steps?.length || 0} pending ·{' '}
                {bridgeOverview.constitutionCount || 0} auto-invariants
              </div>
            </section>
          )}

          <section className="rounded-[20px] border border-border/70 bg-surface-low p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-[1rem] font-medium tracking-[-0.02em] text-foreground">
                Connected AI tools
              </h2>
              <span className="font-mono text-[0.75rem] text-muted-foreground tabular-nums">
                {toolCount} of {SUPPORTED_HARNESSES.length} detected
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              {SUPPORTED_HARNESSES.map((tool) => {
                const connected = connectedHarnesses.has(tool.id);
                return (
                  <div
                    key={tool.id}
                    className={`flex items-center gap-2.5 rounded-[14px] px-3.5 py-2.5 transition-colors ${
                      connected
                        ? 'bg-background border border-border/80'
                        : 'bg-background/50 border border-border/40 text-muted-foreground'
                    }`}
                  >
                    <ToolIcon tool={tool.id} size={17} decorative />
                    <div className="min-w-0 flex-1">
                      <span className={`block text-[0.8125rem] font-medium truncate ${connected ? 'text-foreground' : 'text-muted-foreground'}`}>
                        {tool.label}
                      </span>
                    </div>
                    <span
                      title={connected ? 'Connected' : 'Not detected'}
                      aria-label={connected ? 'Connected' : 'Not detected'}
                      className={`h-1.5 w-1.5 rounded-full shrink-0 ${connected ? 'bg-primary' : 'bg-border'}`}
                    />
                  </div>
                );
              })}
            </div>

            {toolCount < SUPPORTED_HARNESSES.length && (
              <div className="flex flex-wrap items-center justify-between gap-3 pt-1 text-[0.7812rem] text-muted-foreground">
                <span>Auto-register MCP across all installed coding tools in one command.</span>
                <button
                  type="button"
                  onClick={() => onCopy('overview-setup', 'vigill setup')}
                  className="inline-flex items-center gap-1.5 rounded-full border border-border/70 bg-surface px-3 py-1.5 font-mono text-[0.75rem] text-foreground hover:bg-surface-high transition-colors cursor-pointer"
                >
                  <span>vigill setup</span>
                  {copiedId === 'overview-setup' ? (
                    <Check size={12} className="text-ok" aria-hidden="true" />
                  ) : (
                    <Copy size={12} className="text-muted-foreground" aria-hidden="true" />
                  )}
                </button>
              </div>
            )}
          </section>

          <section className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-[1rem] font-medium tracking-[-0.02em] text-foreground">
                Recent sync activity
              </h2>
              <Button variant="ghost" size="sm" onClick={() => onSwitchMode('log')}>
                <span>View full log</span>
                <ArrowRight size={13} aria-hidden="true" />
              </Button>
            </div>

            {deltas.length === 0 ? (
              <div className="rounded-[20px] border border-border/70 bg-surface-low px-5 py-8 text-[0.8438rem] text-muted-foreground">
                No encrypted sync checkpoints uploaded yet. Run{' '}
                <code className="font-mono text-[0.75rem] text-foreground">vigill remote sync</code> after
                pairing a device.
              </div>
            ) : (
              <div className="rounded-[20px] border border-border/70 bg-surface-low overflow-hidden">
                <ul className="divide-y divide-border/60" aria-label="Recent sync checkpoints">
                  {deltas.slice(0, 6).map((delta) => {
                    const name = resolveDeviceName(delta.keyFingerprint);
                    return (
                      <li
                        key={delta.id}
                        className="flex flex-wrap items-center justify-between gap-3 px-4 sm:px-5 py-3.5 hover:bg-surface/60 transition-colors"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <Laptop size={15} strokeWidth={1.75} className="text-muted-foreground shrink-0" aria-hidden="true" />
                          <div className="min-w-0">
                            <div className="text-[0.875rem] font-medium text-foreground truncate">
                              {name}
                            </div>
                            <div className="font-mono text-[0.75rem] text-muted-foreground tabular-nums">
                              {delta.deleted ? 'Tombstone' : `${delta.eventCount || 1} encrypted note`} · {deltaSizeLabel(delta)}
                            </div>
                          </div>
                        </div>
                        <span
                          className="inline-flex items-center gap-1.5 font-mono text-[0.75rem] text-muted-foreground whitespace-nowrap shrink-0"
                          title={fullTimestamp(delta.createdAt)}
                        >
                          <Clock size={12} aria-hidden="true" />
                          <span>{timeAgo(delta.createdAt)}</span>
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}
          </section>
        </div>

        {/* Right column: Native Mineral Paper / Obsidian Ink Vault Card */}
        <aside
          className="rounded-[20px] border border-border/70 bg-surface-low p-5 space-y-5"
          aria-label="Zero-knowledge brain status"
        >
          <div className="space-y-1.5">
            <div className="flex items-center gap-2 text-[0.9375rem] font-medium text-foreground">
              {bridgeConnected ? (
                <Unlock size={15} strokeWidth={1.9} className="text-ok" aria-hidden="true" />
              ) : (
                <Lock size={15} strokeWidth={1.9} className="text-primary" aria-hidden="true" />
              )}
              <span>{bridgeConnected ? 'Local brain unlocked' : 'Zero-knowledge brain'}</span>
            </div>
            <p className="text-[0.8125rem] text-muted-foreground leading-relaxed">
              {bridgeConnected
                ? 'Connected directly to 127.0.0.1 for ~/.vigill/brain/. Plaintext notes stay strictly on your computer.'
                : 'Synced files are encrypted locally with your Account Data Key (XChaCha20-Poly1305). Unlock the local bridge to browse notes privately.'}
            </p>
          </div>

          <dl className="rounded-[14px] border border-border/60 bg-background divide-y divide-border/60 px-3.5 text-[0.8125rem]">
            <div className="flex items-center justify-between gap-3 py-2.5">
              <dt className="text-muted-foreground">Daemon heartbeats</dt>
              <dd className="font-mono text-foreground tabular-nums">
                {hasTelemetry
                  ? `${telemetrySummary.daemonOnlineCount} online`
                  : 'Not reported'}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-3 py-2.5">
              <dt className="text-muted-foreground">ADK encryption</dt>
              <dd className="font-mono text-primary tabular-nums">
                {activeDevices.length > 0
                  ? `${adkReadyCount}/${activeDevices.length} ready`
                  : 'Not paired'}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-3 py-2.5">
              <dt className="text-muted-foreground">Latest Dream pass</dt>
              <dd className="font-mono text-foreground tabular-nums">
                {latestDream
                  ? `${latestDream.synthesizedCreated} merged · ${timeAgo(latestDream.createdAt)}`
                  : 'None yet'}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-3 py-2.5">
              <dt className="text-muted-foreground">Synced devices</dt>
              <dd className="font-mono text-foreground tabular-nums">
                {(() => {
                  const ent = getEntitlements(account);
                  return ent.unlimitedDevices
                    ? `${activeDeviceCount} (Unlimited)`
                    : `${activeDeviceCount} / ${ent.maxDevices}`;
                })()}
              </dd>
            </div>
          </dl>

          <div className="flex flex-col gap-2">
            {onOpenBridge && (
              <Button
                variant="primary"
                size="sm"
                className="w-full justify-between"
                onClick={bridgeConnected ? () => onNavigate('app-memories') : onOpenBridge}
              >
                <span className="inline-flex items-center gap-2">
                  {bridgeConnected ? (
                    <Unlock size={14} aria-hidden="true" />
                  ) : (
                    <Lock size={14} aria-hidden="true" />
                  )}
                  <span>{bridgeConnected ? 'Browse local memories' : 'Unlock local brain'}</span>
                </span>
                <ArrowRight size={13} aria-hidden="true" />
              </Button>
            )}
            <Button
              variant="secondary"
              size="sm"
              className="w-full justify-between"
              onClick={() => onSwitchMode('graph')}
            >
              <span className="inline-flex items-center gap-2">
                <Network size={14} aria-hidden="true" />
                <span>Open 3D Memory Map</span>
              </span>
              <ArrowRight size={13} aria-hidden="true" />
            </Button>
          </div>
        </aside>
      </div>
    </div>
  );
}
