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
import { ShaderCanvas } from './shaders/ShaderCanvas.jsx';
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
  const distinctActiveFps = useMemo(
    () => Array.from(new Set(activeDevices.map((d) => d.keyFingerprint).filter(Boolean))),
    [activeDevices]
  );
  const keyMismatch = distinctActiveFps.length > 1;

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
            if (activeDeviceCount >= ent.maxDevices && ent.nextPlanLabel) {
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

      {/* Live Workspace Telemetry Strip backed by subtle dot-matrix shader */}
      <section className="relative overflow-hidden rounded-[24px] border border-border/70 bg-surface-low px-5 py-4 sm:px-6 sm:py-5">
        <div aria-hidden="true" className="absolute inset-0 pointer-events-none">
          <ShaderCanvas shaderId="dot-matrix" calmValue={0.28} className="w-full h-full opacity-50 dark:opacity-65" />
          <div className="absolute inset-0 bg-gradient-to-r from-background/92 via-background/72 to-background/48" />
        </div>
        <div className="relative z-10 flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="text-[0.9375rem] font-medium text-foreground">
                {activeDeviceCount} / {maxDevices} {activeDeviceCount === 1 ? 'device' : 'devices'} synced
              </span>
              <Badge variant={keyMismatch ? 'highlight' : 'ok'}>
                {keyMismatch ? 'Key mismatch' : 'E2EE active'}
              </Badge>
            </div>
            <p className="font-mono text-[0.75rem] text-muted-foreground">
              Last sync: {lastSync} · {memoriesHeadline} memories ({memoriesSub})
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

      {/* Top 4 Tonal Impact KPI Cards */}
      <section aria-label="Memory health telemetry" className="space-y-3.5">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
          <div className="rounded-[16px] border border-border/70 bg-surface-low p-4 sm:p-5">
            <div className="inline-flex items-center gap-1.5 text-[0.75rem] font-medium text-muted-foreground">
              <Activity size={13} strokeWidth={1.9} aria-hidden="true" />
              <span>Recalls served</span>
            </div>
            <div className="mt-2 font-mono text-[1.75rem] font-medium text-foreground tabular-nums leading-none">
              {hasTelemetry ? recallsTotal.toLocaleString() : memoriesHeadline}
            </div>
            <div className="mt-2 font-mono text-[0.7188rem] text-muted-foreground tabular-nums">
              {hasTelemetry
                ? `${activeCapsules} active memories · ${autoInvariants}/32 invariants`
                : memoriesSub}
            </div>
          </div>

          <div className="rounded-[16px] border border-border/70 bg-surface-low p-4 sm:p-5">
            <div className="inline-flex items-center gap-1.5 text-[0.75rem] font-medium text-muted-foreground">
              <Code2 size={13} strokeWidth={1.9} aria-hidden="true" />
              <span>Context freshness</span>
            </div>
            <div className="mt-2 flex items-baseline gap-2">
              <span className="font-mono text-[1.75rem] font-medium text-foreground tabular-nums leading-none">
                {hasTelemetry ? (astFreshPct !== null ? `${astFreshPct}%` : activeCapsules) : '—'}
              </span>
              {hasTelemetry && astDrifted > 0 && (
                <Badge variant="accent">{astDrifted} drifted</Badge>
              )}
            </div>
            <div className="mt-2 font-mono text-[0.7188rem] text-muted-foreground tabular-nums">
              {hasTelemetry
                ? `${astGreen} AST green · ${astOrphaned} orphaned evicted`
                : 'Code-anchored accuracy'}
            </div>
          </div>

          <div className="rounded-[16px] border border-border/70 bg-surface-low p-4 sm:p-5">
            <div className="inline-flex items-center gap-1.5 text-[0.75rem] font-medium text-muted-foreground">
              <Ban size={13} strokeWidth={1.9} aria-hidden="true" />
              <span>Dead ends guarded</span>
            </div>
            <div className="mt-2 font-mono text-[1.75rem] font-medium text-foreground tabular-nums leading-none">
              {hasTelemetry ? deadEndsCount.toLocaleString() : '—'}
            </div>
            <div className="mt-2 text-[0.7188rem] text-muted-foreground">
              {hasTelemetry
                ? `Blocking repeat errors across ${toolCount || 1} ${toolCount === 1 ? 'tool' : 'tools'}`
                : 'Negative memory guards'}
            </div>
          </div>

          <div className="rounded-[16px] border border-border/70 bg-surface-low p-4 sm:p-5">
            <div className="inline-flex items-center gap-1.5 text-[0.75rem] font-medium text-muted-foreground">
              <ShieldCheck size={13} strokeWidth={1.9} aria-hidden="true" />
              <span>Secrets scrubbed</span>
            </div>
            <div className="mt-2 font-mono text-[1.75rem] font-medium text-ok tabular-nums leading-none">
              {hasTelemetry ? secretsScrubbed.toLocaleString() : '—'}
            </div>
            <div className="mt-2 text-[0.7188rem] text-muted-foreground">
              Redacted locally before sync
            </div>
          </div>
        </div>

        {/* How Vigill protects your context (real aggregate anti-rot insights) */}
        <section
          aria-label="How Vigill protects your context"
          className="rounded-[20px] border border-border/70 bg-surface-low p-5 sm:p-6 space-y-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-[1rem] font-medium tracking-[-0.02em] text-foreground">
                How Vigill protects your context
              </h2>
              <p className="mt-0.5 text-[0.8125rem] text-muted-foreground">
                Live zero-plaintext counts of stale context pruned, dead ends blocked, and verified recalls served.
              </p>
            </div>
            <Badge variant={hasTelemetry ? 'ok' : 'default'}>
              {hasTelemetry
                ? coldCapsules > 0
                  ? `${noisePrunedPct}% stale noise filtered`
                  : 'Anti-rot active'
                : 'Awaiting CLI telemetry'}
            </Badge>
          </div>

          {hasTelemetry ? (
            <>
              {/* Signal vs Retired Cold Context Bar */}
              <div className="rounded-[14px] border border-border/60 bg-background p-4 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2 text-[0.8125rem]">
                  <span className="font-medium text-foreground">
                    Active prompt signal vs. retired stale context
                  </span>
                  <span className="font-mono text-[0.75rem] text-muted-foreground tabular-nums">
                    {activeCapsules} sharp active · {coldCapsules} retired cold ({noisePrunedPct}% kept out of prompts)
                  </span>
                </div>
                <div
                  className="h-2.5 w-full overflow-hidden rounded-full bg-surface-high"
                  role="img"
                  aria-label={`${signalPct}% active prompt signal, ${noisePrunedPct}% retired cold archive`}
                >
                  <div
                    className="h-full rounded-full bg-primary transition-[width] duration-300"
                    style={{ width: `${Math.max(activeCapsules > 0 ? 2 : 0, signalPct)}%` }}
                  />
                </div>
                {astTotal > 0 && (
                  <p className="font-mono text-[0.7188rem] text-muted-foreground tabular-nums">
                    {astGreen} AST green · {astDrifted} drifted flagged · {astOrphaned} deleted symbols auto-evicted
                  </p>
                )}
              </div>

              {/* 4 Plain-English Real Insight Tiles */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="rounded-[14px] border border-border/60 bg-background p-4 space-y-1.5">
                  <div className="inline-flex items-center gap-1.5 text-[0.75rem] font-medium text-muted-foreground">
                    <Activity size={13} strokeWidth={1.9} className="text-primary" aria-hidden="true" />
                    <span>Re-explanations skipped</span>
                  </div>
                  <div className="font-mono text-[1.125rem] font-medium text-foreground tabular-nums">
                    {recallsTotal.toLocaleString()} recalls
                  </div>
                  <p className="text-[0.7812rem] text-muted-foreground leading-relaxed">
                    Verified context handed to {toolCount || 1} connected AI {toolCount === 1 ? 'tool' : 'tools'} automatically.
                  </p>
                </div>

                <div className="rounded-[14px] border border-border/60 bg-background p-4 space-y-1.5">
                  <div className="inline-flex items-center gap-1.5 text-[0.75rem] font-medium text-muted-foreground">
                    <Ban size={13} strokeWidth={1.9} className="text-primary" aria-hidden="true" />
                    <span>Repeat loops prevented</span>
                  </div>
                  <div className="font-mono text-[1.125rem] font-medium text-foreground tabular-nums">
                    {deadEndsCount.toLocaleString()} dead ends
                  </div>
                  <p className="text-[0.7812rem] text-muted-foreground leading-relaxed">
                    Failed approaches kept in active memory so agents stop retrying broken fixes.
                  </p>
                </div>

                <div className="rounded-[14px] border border-border/60 bg-background p-4 space-y-1.5">
                  <div className="inline-flex items-center gap-1.5 text-[0.75rem] font-medium text-muted-foreground">
                    <Trash2 size={13} strokeWidth={1.9} className="text-primary" aria-hidden="true" />
                    <span>Stale code evicted</span>
                  </div>
                  <div className="font-mono text-[1.125rem] font-medium text-foreground tabular-nums">
                    {astOrphaned.toLocaleString()} auto-evicted
                  </div>
                  <p className="text-[0.7812rem] text-muted-foreground leading-relaxed">
                    Deleted symbols pruned at zero token cost; {astDrifted} edited symbols flagged for review.
                  </p>
                </div>

                <div className="rounded-[14px] border border-border/60 bg-background p-4 space-y-1.5">
                  <div className="inline-flex items-center gap-1.5 text-[0.75rem] font-medium text-muted-foreground">
                    <Moon size={13} strokeWidth={1.9} className="text-primary" aria-hidden="true" />
                    <span>Dream cleanup &amp; rules</span>
                  </div>
                  <div className="font-mono text-[1.125rem] font-medium text-foreground tabular-nums">
                    {(dreamStats.merged + dreamStats.contradictionsResolved).toLocaleString()} consolidated
                  </div>
                  <p className="text-[0.7812rem] text-muted-foreground leading-relaxed">
                    {dreamStats.merged} duplicates merged, {dreamStats.contradictionsResolved} conflicts resolved, {autoInvariants}/32 auto-invariants active.
                  </p>
                </div>
              </div>
            </>
          ) : (
            <div className="rounded-[14px] border border-border/60 bg-background p-4 text-[0.8125rem] text-muted-foreground leading-relaxed">
              Run <code className="font-mono text-[0.75rem] text-foreground">vigill remote sync</code> on a paired
              device (or unlock your local bridge) to stream aggregate zero-plaintext counters — never memory text or
              repository names — and track how much stale context Vigill removes from your prompts.
            </div>
          )}
        </section>
      </section>

      {/* Two-column asymmetric operational console */}
      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)] gap-6 items-start">
        {/* Left column: Active Local Workstream + Connected Harnesses + Recent Sync Activity */}
        <div className="space-y-6 min-w-0">
          {bridgeConnected && bridgeOverview?.brief?.latest_workstream && (
            <section className="rounded-[20px] border border-border/70 bg-surface-low p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Badge variant="ok">Live local workstream</Badge>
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
                    className="flex flex-col gap-2 rounded-[14px] border border-border/60 bg-background px-3.5 py-2.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <ToolIcon tool={tool.id} size={18} decorative />
                      <Badge variant={connected ? 'ok' : 'default'} className="px-2 py-0.5 text-[0.6875rem]">
                        {connected ? 'Connected' : 'Idle'}
                      </Badge>
                    </div>
                    <span className="text-[0.8125rem] font-medium text-foreground truncate">
                      {tool.label}
                    </span>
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
                              {delta.eventCount} memories · {deltaSizeLabel(delta)}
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
          aria-label="Zero-knowledge vault status"
        >
          <div className="space-y-1.5">
            <div className="flex items-center gap-2 text-[0.9375rem] font-medium text-foreground">
              {bridgeConnected ? (
                <Unlock size={15} strokeWidth={1.9} className="text-ok" aria-hidden="true" />
              ) : (
                <Lock size={15} strokeWidth={1.9} className="text-primary" aria-hidden="true" />
              )}
              <span>{bridgeConnected ? 'Local vault unlocked' : 'Zero-knowledge vault'}</span>
            </div>
            <p className="text-[0.8125rem] text-muted-foreground leading-relaxed">
              {bridgeConnected
                ? `Connected directly to 127.0.0.1 for ${bridgeOverview?.repoId || 'your local ledger'}. Plaintext stays strictly on your computer.`
                : 'Ciphertext is locked locally with XChaCha20-Poly1305. Unlock the local bridge to browse real memories privately.'}
            </p>
          </div>

          <dl className="rounded-[14px] border border-border/60 bg-background divide-y divide-border/60 px-3.5 text-[0.8125rem]">
            <div className="flex items-center justify-between gap-3 py-2.5">
              <dt className="text-muted-foreground">Daemon heartbeats</dt>
              <dd className="font-mono text-ok tabular-nums">
                {hasTelemetry
                  ? `${telemetrySummary.daemonOnlineCount} online`
                  : 'Not reported'}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-3 py-2.5">
              <dt className="text-muted-foreground">Key fingerprint</dt>
              <dd className="font-mono text-primary">
                {distinctActiveFps.length === 1
                  ? distinctActiveFps[0]
                  : distinctActiveFps.length > 1
                    ? `${distinctActiveFps.length} keys`
                    : 'None'}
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
                {activeDeviceCount} / {maxDevices}
              </dd>
            </div>
          </dl>

          {keyMismatch && (
            <div
              role="alert"
              className="rounded-[14px] border border-destructive/30 bg-bad-soft px-3.5 py-3 text-[0.8125rem] text-foreground space-y-2"
            >
              <div className="flex items-start gap-2">
                <AlertTriangle size={14} className="mt-0.5 shrink-0 text-destructive" aria-hidden="true" />
                <span>
                  Active devices use {distinctActiveFps.length} different encryption keys. Mirror{' '}
                  <code className="font-mono text-[0.7188rem]">key.ed25519</code> so laptops can
                  decrypt each other&apos;s deltas.
                </span>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('app-devices')}
                className="inline-flex items-center gap-1 text-[0.75rem] font-medium text-primary hover:underline cursor-pointer"
              >
                <KeyRound size={12} aria-hidden="true" />
                <span>Open key sync guide</span>
              </button>
            </div>
          )}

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
                  <span>{bridgeConnected ? 'Browse local memories' : 'Unlock local vault'}</span>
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
