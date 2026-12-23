import React, { useMemo, useState } from 'react';
import {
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
  Database,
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
  Unlock,
} from 'lucide-react';
import { Button } from './ui/Button.jsx';
import { Badge } from './ui/Badge.jsx';
import { ToolIcon } from './ToolIcons.jsx';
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

export default function OverviewView({
  account,
  devices,
  deltas,
  telemetrySummary,
  recentDreamRuns,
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
      label: 'Register AI coding tools with vigill setup',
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

  const astTotal =
    (telemetrySummary?.astGreen || 0) + (telemetrySummary?.astDrifted || 0);
  const memoriesHeadline = hasTelemetry
    ? telemetrySummary.activeCapsules
    : totalEvents;
  const memoriesSub = hasTelemetry
    ? `${telemetrySummary.coldCapsules} archived · ${telemetrySummary.autoInvariants}/32 invariants`
    : `${deltas.length} encrypted ${deltas.length === 1 ? 'bundle' : 'bundles'}`;

  return (
    <div className="flex-1 flex flex-col bg-paper">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b-2 border-[#0d0d0d] px-4 sm:px-6 py-3 bg-[#f4f1ea]">
        <div className="flex items-center gap-3">
          <h1 className="font-display text-[18px] font-bold text-ink">Overview</h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            className="inline-flex items-center rounded-[2px] border-2 border-[#0d0d0d] bg-[#e8e3d8] p-0.5"
            role="group"
            aria-label="Switch overview mode"
          >
            <button
              type="button"
              aria-pressed="true"
              className="inline-flex h-7 items-center gap-1.5 rounded-[2px] bg-[#0d0d0d] px-2.5 text-[12px] font-bold text-[#f4f1ea] cursor-pointer"
            >
              <LayoutGrid size={13} strokeWidth={1.8} aria-hidden="true" />
              <span>Overview</span>
            </button>
            <button
              type="button"
              aria-pressed="false"
              onClick={() => onSwitchMode('graph')}
              className="inline-flex h-7 items-center gap-1.5 rounded-[2px] px-2.5 text-[12px] font-medium text-muted hover:text-ink transition-colors cursor-pointer"
            >
              <Network size={13} strokeWidth={1.8} aria-hidden="true" />
              <span>Map</span>
            </button>
            <button
              type="button"
              aria-pressed="false"
              onClick={() => onSwitchMode('log')}
              className="inline-flex h-7 items-center gap-1.5 rounded-[2px] px-2.5 text-[12px] font-medium text-muted hover:text-ink transition-colors cursor-pointer"
            >
              <List size={13} strokeWidth={1.8} aria-hidden="true" />
              <span>Log</span>
            </button>
          </div>

          <Button variant="ghost" size="icon" onClick={onRefresh} aria-label="Refresh workspace">
            <RefreshCw size={15} strokeWidth={1.75} aria-hidden="true" />
          </Button>

          <Button variant="primary" size="sm" onClick={onConnectDevice}>
            <Plus size={14} strokeWidth={2} aria-hidden="true" />
            <span>Connect device</span>
          </Button>
        </div>
      </header>

      <div className="px-4 sm:px-6 py-6 space-y-8 max-w-[1240px] w-full">
        {/* First-run activation checklist (auto-hidden once all 4 steps complete) */}
        {showChecklist && (
          <section className="rounded-[2px] border-2 border-[#0d0d0d] bg-white shadow-[4px_4px_0_#0d0d0d] overflow-hidden">
            <button
              type="button"
              aria-expanded={checklistOpen}
              onClick={() => setChecklistOpen((v) => !v)}
              className="flex w-full items-center justify-between gap-4 px-5 py-3.5 text-left hover:bg-paper-3/50 transition-colors cursor-pointer"
            >
              <div className="flex flex-wrap items-center gap-3">
                <h2 className="font-display text-[15px] font-bold text-ink">
                  Finish setting up Vigill
                </h2>
                <Badge variant="accent">
                  {completedSteps} of {steps.length} complete
                </Badge>
              </div>
              {checklistOpen ? (
                <ChevronUp size={16} className="text-muted shrink-0" aria-hidden="true" />
              ) : (
                <ChevronDown size={16} className="text-muted shrink-0" aria-hidden="true" />
              )}
            </button>

            {checklistOpen && (
              <ol className="divide-y divide-rule border-t border-rule">
                {steps.map((step, idx) => (
                  <li
                    key={step.id}
                    className="flex flex-wrap items-center justify-between gap-3 px-5 py-3"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      {step.done ? (
                        <CheckCircle2 size={16} strokeWidth={2} className="text-ok shrink-0" aria-hidden="true" />
                      ) : (
                        <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-[2px] border border-[#0d0d0d] bg-paper-3 font-mono text-[10px] font-bold text-ink tabular-nums">
                          {idx + 1}
                        </span>
                      )}
                      <span className={`text-[13.5px] ${step.done ? 'text-muted line-through' : 'text-ink'}`}>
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
                        className="inline-flex items-center gap-2 rounded-[2px] border-2 border-[#0d0d0d] bg-bay px-2.5 py-1.5 font-mono text-[12px] text-bay-ink hover:border-bay-muted transition-colors cursor-pointer"
                      >
                        <span>{step.copyCmd}</span>
                        {copiedId === `chk-${step.id}` ? (
                          <Check size={12} className="text-ok-bay" aria-hidden="true" />
                        ) : (
                          <Copy size={12} className="text-bay-ink-2" aria-hidden="true" />
                        )}
                      </button>
                    )}
                  </li>
                ))}
              </ol>
            )}
          </section>
        )}

        {/* Operational Impact Strip (zero-plaintext aggregate counters) */}
        <section aria-label="Memory health telemetry" className="space-y-2.5">
          <div className="grid grid-cols-2 lg:grid-cols-5 border-y border-rule divide-y sm:divide-y-0 lg:divide-x divide-rule">
            <div className="py-4 pr-4 lg:pr-5">
              <div className="inline-flex items-center gap-1.5 text-[12px] text-muted">
                <Database size={13} strokeWidth={2} aria-hidden="true" />
                <span>Memories</span>
              </div>
              <div className="mt-1 font-mono text-[26px] font-medium text-ink tabular-nums leading-none">
                {memoriesHeadline}
              </div>
              <div className="mt-2 font-mono text-[11px] text-muted tabular-nums">
                {memoriesSub}
              </div>
            </div>

            <div className="py-4 pl-4 lg:px-5">
              <div className="inline-flex items-center gap-1.5 text-[12px] text-muted">
                <Ban size={13} strokeWidth={2} aria-hidden="true" />
                <span>Dead ends guarded</span>
              </div>
              <div className="mt-1 font-mono text-[26px] font-medium text-ink tabular-nums leading-none">
                {hasTelemetry ? telemetrySummary.deadEndsCount : '—'}
              </div>
              <div className="mt-2 text-[11.5px] text-muted">
                {hasTelemetry ? 'Negative memories active' : 'Awaiting CLI telemetry'}
              </div>
            </div>

            <div className="py-4 pr-4 lg:px-5">
              <div className="inline-flex items-center gap-1.5 text-[12px] text-muted">
                <Code2 size={13} strokeWidth={2} aria-hidden="true" />
                <span>AST anchors</span>
              </div>
              <div className="mt-1 flex items-baseline gap-2">
                <span className="font-mono text-[26px] font-medium text-ink tabular-nums leading-none">
                  {hasTelemetry ? telemetrySummary.astGreen : '—'}
                </span>
                {hasTelemetry && telemetrySummary.astDrifted > 0 && (
                  <Badge variant="accent">{telemetrySummary.astDrifted} drifted</Badge>
                )}
              </div>
              <div className="mt-2 font-mono text-[11px] text-muted tabular-nums">
                {hasTelemetry
                  ? `${astTotal} checked · ${telemetrySummary.astOrphaned} evicted`
                  : 'Code-anchored checks'}
              </div>
            </div>

            <div className="py-4 pl-4 lg:px-5">
              <div className="inline-flex items-center gap-1.5 text-[12px] text-muted">
                <ShieldCheck size={13} strokeWidth={2} aria-hidden="true" />
                <span>Secrets scrubbed</span>
              </div>
              <div className="mt-1 font-mono text-[26px] font-medium text-ok-text tabular-nums leading-none">
                {hasTelemetry ? telemetrySummary.secretsScrubbed : '—'}
              </div>
              <div className="mt-2 text-[11.5px] text-muted">
                {hasTelemetry ? 'Blocked before storage' : 'Local DLP scrubber'}
              </div>
            </div>

            <div className="col-span-2 lg:col-span-1 py-4 lg:pl-5 border-t lg:border-t-0 border-rule">
              <div className="inline-flex items-center gap-1.5 text-[12px] text-muted">
                <Laptop size={13} strokeWidth={2} aria-hidden="true" />
                <span>Active devices</span>
              </div>
              <div className="mt-1 font-mono text-[26px] font-medium text-ink tabular-nums leading-none">
                {activeDeviceCount} / {maxDevices}
              </div>
              <div className="mt-2 text-[11.5px] text-muted">
                Last sync <span className="font-mono text-cool tabular-nums">{lastSync}</span>
              </div>
            </div>
          </div>

          {!hasTelemetry && deltas.length > 0 && (
            <p className="text-[12.5px] text-muted">
              Update Vigill CLI and run{' '}
              <code className="font-mono text-[12px] text-ink-2">vigill remote sync</code> to stream
              aggregate zero-plaintext health counters (never memory text or repo names).
            </p>
          )}
        </section>

        {/* Two-column asymmetric operational console */}
        <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)] gap-8 items-start">
          {/* Left column: Active Local Workstream + Connected Harnesses + Recent Sync Activity */}
          <div className="space-y-8 min-w-0">
            {bridgeConnected && bridgeOverview?.brief?.latest_workstream && (
              <section className="rounded-[2px] border-2 border-[#0d0d0d] bg-white shadow-[4px_4px_0_#0d0d0d] p-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Badge variant="ok">Live local workstream</Badge>
                    <span className="font-mono text-[11.5px] text-muted">
                      {bridgeOverview.branch}
                    </span>
                  </div>
                  <Button variant="ghost" size="sm" onClick={() => onNavigate('app-workstreams')}>
                    <span>Open workstreams</span>
                    <ArrowRight size={13} aria-hidden="true" />
                  </Button>
                </div>
                <p className="font-display text-[16px] font-bold text-ink leading-snug">
                  {bridgeOverview.brief.latest_workstream.objective}
                </p>
                <div className="font-mono text-[12px] text-muted tabular-nums">
                  {bridgeOverview.brief.latest_workstream.done_steps?.length || 0} done ·{' '}
                  {bridgeOverview.brief.latest_workstream.pending_steps?.length || 0} pending ·{' '}
                  {bridgeOverview.constitutionCount || 0} auto-invariants
                </div>
              </section>
            )}

            <section className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="font-display text-[16px] font-bold text-ink">
                  Connected AI tools
                </h2>
                <span className="font-mono text-[12px] text-muted tabular-nums">
                  {connectedHarnesses.size} of {SUPPORTED_HARNESSES.length} detected
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 border-y border-rule divide-y sm:divide-y-0">
                {SUPPORTED_HARNESSES.map((tool, i) => {
                  const connected = connectedHarnesses.has(tool.id);
                  const rowBorder =
                    i >= 2 ? 'sm:border-t sm:border-rule' : '';
                  const colBorder =
                    i % 2 === 1 ? 'sm:border-l sm:border-rule sm:pl-4' : 'sm:pr-4';
                  return (
                    <div
                      key={tool.id}
                      className={`flex items-center justify-between gap-3 py-3 ${rowBorder} ${colBorder}`}
                    >
                      <span className="inline-flex items-center gap-2.5 text-[13.5px] font-semibold text-ink">
                        <ToolIcon tool={tool.id} size={18} decorative />
                        <span>{tool.label}</span>
                      </span>
                      <Badge variant={connected ? 'ok' : 'default'}>
                        {connected ? 'Connected' : 'Not detected'}
                      </Badge>
                    </div>
                  );
                })}
              </div>

              {connectedHarnesses.size < SUPPORTED_HARNESSES.length && (
                <div className="flex flex-wrap items-center justify-between gap-3 text-[12.5px] text-muted">
                  <span>Auto-register MCP across all installed coding tools in one command.</span>
                  <button
                    type="button"
                    onClick={() => onCopy('overview-setup', 'vigill setup')}
                    className="inline-flex items-center gap-1.5 rounded-[2px] border-2 border-[#0d0d0d] bg-bay px-2.5 py-1 font-mono text-[11.5px] text-bay-ink hover:border-bay-muted transition-colors cursor-pointer"
                  >
                    <span>vigill setup</span>
                    {copiedId === 'overview-setup' ? (
                      <Check size={12} className="text-ok-bay" aria-hidden="true" />
                    ) : (
                      <Copy size={12} className="text-bay-ink-2" aria-hidden="true" />
                    )}
                  </button>
                </div>
              )}
            </section>

            <section className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="font-display text-[16px] font-bold text-ink">
                  Recent sync activity
                </h2>
                <div className="flex items-center gap-2">
                  <Button variant="ghost" size="sm" onClick={() => onSwitchMode('log')}>
                    <span>View full log</span>
                    <ArrowRight size={13} aria-hidden="true" />
                  </Button>
                </div>
              </div>

              {deltas.length === 0 ? (
                <div className="border-y border-rule py-8 text-[13.5px] text-muted">
                  No encrypted sync checkpoints uploaded yet. Run{' '}
                  <code className="font-mono text-[12px] text-ink-2">vigill remote sync</code> after
                  pairing a device.
                </div>
              ) : (
                <div className="overflow-x-auto border-y border-rule">
                  <table className="w-full text-left border-collapse text-[13px]">
                    <thead>
                      <tr className="border-b border-rule text-[12px] font-medium text-muted">
                        <th className="py-2.5 pr-3">Device</th>
                        <th className="py-2.5 px-3">Memories</th>
                        <th className="py-2.5 px-3">Size</th>
                        <th className="py-2.5 pl-3 text-right">Synced</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-rule">
                      {deltas.slice(0, 6).map((delta) => {
                        const name =
                          fingerprintToName.get(delta.keyFingerprint) ||
                          String(delta.keyFingerprint || '').slice(0, 12);
                        return (
                          <tr key={delta.id} className="hover:bg-paper-2/50">
                            <td className="py-2.5 pr-3 font-medium text-ink">
                              {name}
                            </td>
                            <td className="py-2.5 px-3 font-mono tabular-nums text-ink-2">
                              {delta.eventCount}
                            </td>
                            <td className="py-2.5 px-3 font-mono tabular-nums text-muted">
                              {Number.isFinite(Number(delta.ciphertextBytes))
                                ? Number(delta.ciphertextBytes) >= 1024 * 1024
                                  ? `${(Number(delta.ciphertextBytes) / (1024 * 1024)).toFixed(1)} MB`
                                  : Number(delta.ciphertextBytes) >= 1024
                                    ? `${(Number(delta.ciphertextBytes) / 1024).toFixed(1)} KB`
                                    : `${Number(delta.ciphertextBytes)} B`
                                : formatBytes(delta.ciphertextHex)}
                            </td>
                            <td
                              className="py-2.5 pl-3 text-right font-mono text-[12px] text-muted whitespace-nowrap"
                              title={fullTimestamp(delta.createdAt)}
                            >
                              <span className="inline-flex items-center gap-1.5">
                                <Clock size={12} aria-hidden="true" />
                                <span>{timeAgo(delta.createdAt)}</span>
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </div>

          {/* Right column: Recessed Zero-Knowledge Vault Instrument Bay */}
          <aside
            className="rounded-[2px] border-2 border-[#0d0d0d] bg-[#111111] shadow-[4px_4px_0_#0d0d0d] p-5 text-[#f4f1ea] space-y-5"
            aria-label="Zero-knowledge vault status"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1">
                <div className="flex items-center gap-2 text-[14px] font-semibold text-bay-ink">
                  {bridgeConnected ? (
                    <Unlock size={14} strokeWidth={1.9} className="text-ok-bay" aria-hidden="true" />
                  ) : (
                    <Lock size={14} strokeWidth={1.9} className="text-cool-bay" aria-hidden="true" />
                  )}
                  <span>{bridgeConnected ? 'Local vault unlocked' : 'Zero-knowledge vault'}</span>
                </div>
                <p className="text-[12.5px] text-bay-ink-2 leading-relaxed">
                  {bridgeConnected
                    ? `Connected directly to 127.0.0.1 for ${bridgeOverview?.repoId || 'your local ledger'}. Plaintext stays strictly on your computer.`
                    : 'Ciphertext is locked locally with XChaCha20-Poly1305. Unlock the local bridge to browse real memories privately.'}
                </p>
              </div>
            </div>

            <dl className="divide-y divide-bay-rule border-y border-bay-rule text-[12.5px]">
              <div className="flex items-center justify-between gap-3 py-2.5">
                <dt className="text-bay-ink-2">Daemon heartbeats</dt>
                <dd className="font-mono text-ok-bay tabular-nums">
                  {hasTelemetry
                    ? `${telemetrySummary.daemonOnlineCount} online`
                    : 'Not reported'}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-3 py-2.5">
                <dt className="text-bay-ink-2">Key fingerprint</dt>
                <dd className="font-mono text-cool-bay">
                  {distinctActiveFps.length === 1
                    ? distinctActiveFps[0]
                    : distinctActiveFps.length > 1
                      ? `${distinctActiveFps.length} keys`
                      : 'None'}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-3 py-2.5">
                <dt className="text-bay-ink-2">Latest Dream pass</dt>
                <dd className="font-mono text-bay-ink tabular-nums">
                  {latestDream
                    ? `${latestDream.synthesizedCreated} merged · ${timeAgo(latestDream.createdAt)}`
                    : 'None yet'}
                </dd>
              </div>
            </dl>

            {keyMismatch && (
              <div
                role="alert"
                className="rounded-[2px] border-2 border-[#ff5a1f] bg-[#2a1610] px-3.5 py-3 text-[12.5px] text-bay-ink space-y-2"
              >
                <div className="flex items-start gap-2">
                  <AlertTriangle size={14} className="mt-0.5 shrink-0 text-[#ff5a1f]" aria-hidden="true" />
                  <span>
                    Active devices use {distinctActiveFps.length} different encryption keys. Mirror{' '}
                    <code className="font-mono text-[11.5px]">key.ed25519</code> so laptops can
                    decrypt each other&apos;s deltas.
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('app-devices')}
                  className="inline-flex items-center gap-1 text-[12px] font-bold text-[#ffd600] hover:underline cursor-pointer"
                >
                  <KeyRound size={12} aria-hidden="true" />
                  <span>Open key sync guide</span>
                </button>
              </div>
            )}

            <div className="flex flex-col gap-2">
              {onOpenBridge && (
                <Button
                  variant={bridgeConnected ? 'bay' : 'primary'}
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
              {bridgeConnected && onTriggerLocalSync && (
                <Button
                  variant="bay"
                  size="sm"
                  disabled={syncingLocal}
                  className="w-full justify-between"
                  onClick={onTriggerLocalSync}
                >
                  <span className="inline-flex items-center gap-2">
                    <RefreshCw size={14} className={syncingLocal ? 'animate-spin' : ''} aria-hidden="true" />
                    <span>{syncingLocal ? 'Syncing local...' : 'Sync local now'}</span>
                  </span>
                  <ArrowRight size={13} aria-hidden="true" />
                </Button>
              )}
              <Button
                variant="bay"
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
              <Button
                variant="bay"
                size="sm"
                className="w-full justify-between"
                onClick={() => onNavigate('app-security')}
              >
                <span className="inline-flex items-center gap-2">
                  <ShieldCheck size={14} aria-hidden="true" />
                  <span>Configure secret rules (DLP)</span>
                </span>
                <ArrowRight size={13} aria-hidden="true" />
              </Button>
              <Button
                variant="bay"
                size="sm"
                className="w-full justify-between"
                onClick={() => onNavigate('app-dream')}
              >
                <span className="inline-flex items-center gap-2">
                  <Moon size={14} aria-hidden="true" />
                  <span>Dream consolidation</span>
                </span>
                <ArrowRight size={13} aria-hidden="true" />
              </Button>
              <Button
                variant="bay"
                size="sm"
                className="w-full justify-between"
                onClick={onOpenCliSetup}
              >
                <span className="inline-flex items-center gap-2">
                  <Terminal size={14} aria-hidden="true" />
                  <span>CLI setup commands</span>
                </span>
                <ArrowRight size={13} aria-hidden="true" />
              </Button>
            </div>
          </aside>
        </div>
      </div>
    </div>
  );
}
