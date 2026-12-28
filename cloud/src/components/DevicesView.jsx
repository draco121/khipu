import React, { useState } from 'react';
import {
  Check,
  Clock,
  KeyRound,
  Laptop,
  Lock,
  Monitor,
  Pencil,
  Plus,
  ShieldCheck,
  ShieldOff,
  TerminalSquare,
  Trash2,
  X,
} from 'lucide-react';
import { Button } from './ui/Button.jsx';
import { Badge } from './ui/Badge.jsx';
import { Input } from './ui/Input.jsx';
import { WorkspaceHeader, WorkspacePage } from './ui/WorkspacePage.jsx';
import { ToolChip } from './ToolIcons.jsx';
import { fullTimestamp, timeAgo } from '../lib/time.js';
import { getEntitlements } from '../lib/entitlements.js';

const PLATFORM_LABELS = {
  'macos-aarch64': 'macOS (Apple Silicon)',
  'macos-x86_64': 'macOS (Intel)',
  'linux-x86_64': 'Linux (x86_64)',
  'linux-aarch64': 'Linux (ARM64)',
  'windows-x86_64': 'Windows (x86_64)',
  'windows-aarch64': 'Windows (ARM64)',
};

function PlatformIcon({ platform }) {
  if (String(platform || '').startsWith('linux')) {
    return <TerminalSquare size={16} strokeWidth={1.75} className="text-muted-foreground shrink-0" aria-hidden="true" />;
  }
  if (String(platform || '').startsWith('windows')) {
    return <Monitor size={16} strokeWidth={1.75} className="text-muted-foreground shrink-0" aria-hidden="true" />;
  }
  return <Laptop size={16} strokeWidth={1.75} className="text-muted-foreground shrink-0" aria-hidden="true" />;
}

function getPresence(lastSeenIso) {
  if (!lastSeenIso) return { label: 'Offline', variant: 'default' };
  const ms = Date.parse(lastSeenIso);
  if (!Number.isFinite(ms)) return { label: 'Offline', variant: 'default' };
  const ageMs = Date.now() - ms;
  if (ageMs < 15 * 60 * 1000) return { label: 'Online', variant: 'accent' };
  if (ageMs < 7 * 24 * 60 * 60 * 1000) return { label: 'Idle', variant: 'default' };
  return { label: 'Offline', variant: 'default' };
}

export default function DevicesView({
  devices,
  account = null,
  isLoading,
  deviceLastSync,
  confirmDeleteId,
  setConfirmDeleteId,
  onConnectDevice,
  onUpgrade,
  onSetDeviceStatus,
  onRenameDevice,
  onDeleteDevice,
}) {
  const [editingId, setEditingId] = useState(null);
  const [draftName, setDraftName] = useState('');
  const [savingRename, setSavingRename] = useState(false);

  const ent = getEntitlements(account);
  const activeDeviceCount = devices.filter((d) => d.status === 'active').length;
  const atDeviceLimit = !ent.unlimitedDevices && activeDeviceCount >= ent.maxDevices;
  const capPct = ent.unlimitedDevices
    ? 0
    : Math.min(100, Math.round((activeDeviceCount / Math.max(1, ent.maxDevices)) * 100));

  async function submitRename(device) {
    const trimmed = draftName.trim();
    if (!trimmed || trimmed === device.name) {
      setEditingId(null);
      return;
    }
    setSavingRename(true);
    try {
      const ok = await onRenameDevice(device, trimmed);
      if (ok) setEditingId(null);
    } finally {
      setSavingRename(false);
    }
  }

  return (
    <WorkspacePage>
      <WorkspaceHeader
        title="Devices"
        description={
          <>
            All active devices share your single encrypted brain using your account data key (
            <code className="font-mono text-[0.75rem]">ML-KEM-768 + X25519</code>). Reinstalls deduplicate automatically.
          </>
        }
        actions={
          atDeviceLimit ? (
            ent.nextPlanLabel ? (
              <Button variant="secondary" size="sm" onClick={onUpgrade}>
                <Lock size={13} strokeWidth={2} aria-hidden="true" />
                <span>Device limit ({activeDeviceCount}/{ent.maxDevices}) · Upgrade</span>
              </Button>
            ) : (
              <Badge variant="default">
                <Lock size={11} aria-hidden="true" />
                <span>Device limit reached ({activeDeviceCount}/{ent.maxDevices})</span>
              </Badge>
            )
          ) : (
            <Button variant="primary" size="sm" onClick={onConnectDevice}>
              <Plus size={14} strokeWidth={2} aria-hidden="true" />
              <span>Connect device</span>
            </Button>
          )
        }
      />

      {/* Single-Account Device Cap Meter */}
      <section className="rounded-card border border-border/70 bg-surface-low p-5 space-y-3" aria-label="Device allowance">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="text-[0.9375rem] font-medium text-foreground">Active device slots</h2>
            <span
              className={`font-mono text-[0.8125rem] tabular-nums ${
                atDeviceLimit ? 'font-medium text-destructive' : 'text-muted-foreground'
              }`}
            >
              {ent.unlimitedDevices
                ? `${activeDeviceCount} · Unlimited (${ent.label})`
                : `${activeDeviceCount} / ${ent.maxDevices} · ${ent.label}`}
            </span>
          </div>
          {atDeviceLimit && ent.nextPlanLabel && (
            <Button variant="primary" size="sm" onClick={onUpgrade}>
              <span>Upgrade to {ent.nextPlanLabel}</span>
            </Button>
          )}
        </div>
        {!ent.unlimitedDevices ? (
          <div className="h-2 w-full overflow-hidden rounded-full bg-surface-high">
            <div
              className={`h-full w-full rounded-full origin-left transition-transform duration-300 ease-m3 motion-reduce:transition-none ${atDeviceLimit ? 'bg-destructive' : 'bg-primary'}`}
              style={{ transform: `scaleX(${Math.max(activeDeviceCount > 0 ? 0.04 : 0, capPct / 100)})` }}
            />
          </div>
        ) : (
          <div className="text-[0.7812rem] text-ok font-medium">
            Unlimited active devices included on {ent.label}.
          </div>
        )}
        <p className="text-[0.7812rem] text-muted-foreground">
          {!ent.cloudSync ? (
            <>
              Starter is local-only on 1 device (up to {ent.maxBundles} active memories). Upgrade to{' '}
              <button
                type="button"
                onClick={onUpgrade}
                className="font-medium text-primary underline underline-offset-2 hover:opacity-80 cursor-pointer"
              >
                Pro
              </button>{' '}
              for post-quantum E2EE sync across up to 25 devices and unlimited memories.
            </>
          ) : (
            <>
              Running <code className="font-mono text-[0.7188rem]">vigill uninstall</code> removes the device immediately and frees its slot. Reinstalling on the same machine reuses its existing row.
            </>
          )}
        </p>
      </section>

      <section className="space-y-3" aria-label="Paired devices">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-[1rem] font-medium tracking-[-0.02em] text-foreground">Registered machines</h2>
          <span className="font-mono text-[0.75rem] text-muted-foreground tabular-nums">
            {activeDeviceCount} authorized · {devices.length} total
          </span>
        </div>

        {isLoading ? (
          <div className="py-10 text-[0.875rem] text-muted-foreground">Loading devices...</div>
        ) : devices.length === 0 ? (
          <div className="rounded-card border border-border/70 bg-surface-low p-8 space-y-4 max-w-[32rem]">
            <h3 className="text-[1.0625rem] font-medium text-foreground">
              No devices connected
            </h3>
            <p className="text-[0.875rem] text-muted-foreground leading-relaxed">
              Run <code className="font-mono text-[0.7812rem] text-foreground">vigill setup</code> (or <code className="font-mono text-[0.7812rem] text-foreground">vigill login</code>) in your terminal to register this computer and sync your encrypted brain automatically.
            </p>
            <Button variant="primary" size="sm" onClick={onConnectDevice}>
              <Plus size={14} strokeWidth={2} aria-hidden="true" />
              <span>Connect device</span>
            </Button>
          </div>
        ) : (
          <ul className="space-y-3" aria-label="Device list">
            {devices.map((d) => {
              const isAuthorized = d.status === 'active';
              const confirming = confirmDeleteId === d.id;
              const editing = editingId === d.id;
              const synced = deviceLastSync(d);
              const tel = d.telemetry;
              const presence = getPresence(tel?.updatedAt || synced || d.lastSyncAt);
              const adkReady = Boolean(d.adkReady);

              return (
                <li
                  key={d.id}
                  className="rounded-inner border border-border/70 bg-surface-low p-4 sm:p-5 space-y-3.5"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      {editing ? (
                        <form
                          className="flex flex-wrap items-center gap-1.5"
                          onSubmit={(e) => {
                            e.preventDefault();
                            submitRename(d);
                          }}
                        >
                          <Input
                            type="text"
                            maxLength={80}
                            value={draftName}
                            onChange={(e) => setDraftName(e.target.value)}
                            aria-label="New device name"
                            className="h-8 text-[0.8125rem] max-w-[13.5rem]"
                            autoFocus
                          />
                          <Button type="submit" variant="primary" size="sm" disabled={savingRename} className="h-8 px-2.5">
                            <Check size={13} aria-hidden="true" />
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => setEditingId(null)}
                            className="h-8 px-2.5"
                            aria-label="Cancel rename"
                          >
                            <X size={13} aria-hidden="true" />
                          </Button>
                        </form>
                      ) : (
                        <div className="flex flex-wrap items-center gap-2 min-w-0">
                          <PlatformIcon platform={d.platform} />
                          <span className="text-[0.9375rem] font-medium text-foreground truncate">
                            {d.name}
                          </span>
                          <button
                            type="button"
                            aria-label={`Rename ${d.name}`}
                            onClick={() => {
                              setEditingId(d.id);
                              setDraftName(d.name);
                            }}
                            className="text-muted-foreground hover:text-foreground transition-colors cursor-pointer shrink-0"
                          >
                            <Pencil size={12} aria-hidden="true" />
                          </button>
                          {!isAuthorized && (
                            <Badge variant="bad">Revoked</Badge>
                          )}
                          {isAuthorized && (
                            <Badge variant={presence.variant}>
                              {presence.label}
                            </Badge>
                          )}
                        </div>
                      )}
                      <div className="text-[0.75rem] text-muted-foreground pl-6">
                        {PLATFORM_LABELS[d.platform] || d.platform}
                        {tel?.cliVersion ? (
                          <span className="ml-2 font-mono text-[0.6875rem] text-muted-foreground">
                            v{tel.cliVersion}
                          </span>
                        ) : null}
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      {!confirming ? (
                        <>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => onSetDeviceStatus(d, isAuthorized ? 'revoked' : 'active', isAuthorized)}
                          >
                            {isAuthorized ? (
                              <>
                                <ShieldOff size={13} aria-hidden="true" />
                                <span>Revoke</span>
                              </>
                            ) : (
                              <>
                                <ShieldCheck size={13} aria-hidden="true" />
                                <span>Restore</span>
                              </>
                            )}
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            aria-label={`Delete ${d.name}`}
                            onClick={() => setConfirmDeleteId(d.id)}
                            className="text-destructive hover:text-destructive hover:bg-destructive-soft"
                          >
                            <Trash2 size={13} aria-hidden="true" />
                          </Button>
                        </>
                      ) : (
                        <>
                          <Button variant="danger" size="sm" onClick={() => onDeleteDevice(d)}>
                            Delete
                          </Button>
                          <Button variant="ghost" size="sm" onClick={() => setConfirmDeleteId(null)}>
                            Cancel
                          </Button>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-border/50">
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-background border border-border/60 px-3 py-1 font-mono text-[0.7188rem]">
                      <KeyRound size={11} className="text-primary shrink-0" aria-hidden="true" />
                      <span className="text-primary">{d.keyFingerprint}</span>
                      <span className="text-border" aria-hidden="true">·</span>
                      <span className={d.hasPqcKey ? 'text-foreground' : 'text-muted-foreground'}>
                        {d.hasPqcKey ? 'ML-KEM-768 PQC' : 'X25519 legacy'}
                      </span>
                    </span>

                    <span className={`text-[0.75rem] font-medium ${adkReady ? 'text-muted-foreground' : 'text-primary'}`}>
                      {adkReady ? 'ADK ready' : 'Awaiting ADK sync'}
                    </span>

                    {tel?.harnesses?.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1">
                        {tel.harnesses.map((h) => (
                          <ToolChip key={h} tool={h} size={13} showLabel={false} />
                        ))}
                      </div>
                    )}

                    <span
                      title={synced ? fullTimestamp(synced) : 'This device has not synced a note yet.'}
                      className="sm:ml-auto inline-flex items-center gap-1.5 font-mono text-[0.75rem] text-muted-foreground whitespace-nowrap tabular-nums"
                    >
                      <Clock size={12} aria-hidden="true" />
                      <span>Last sync {synced ? timeAgo(synced) : 'Never'}</span>
                    </span>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section className="rounded-inner border border-border/60 bg-surface-low/60 px-5 py-4 space-y-1.5">
        <h2 className="text-[0.9375rem] font-medium tracking-[-0.02em] text-foreground">
          Single Account Data Key (ADK)
        </h2>
        <p className="text-[0.8125rem] text-muted-foreground max-w-[74ch] leading-relaxed">
          All authorized machines share one 256-bit <code className="font-mono text-[0.75rem]">XChaCha20-Poly1305</code> Account Data Key wrapped individually with each device&apos;s NIST FIPS 203 <code className="font-mono text-[0.75rem]">ML-KEM-768 + X25519</code> keypair. Every synced Markdown file is signed by the authoring device and verified against your active device roster.
        </p>
      </section>
    </WorkspacePage>
  );
}
