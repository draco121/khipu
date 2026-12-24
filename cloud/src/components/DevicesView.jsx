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
import { ToolChip } from './ToolIcons.jsx';
import { fullTimestamp, timeAgo } from '../lib/time.js';
import { getEntitlements } from '../lib/entitlements.js';

const PLATFORM_LABELS = {
  'macos-aarch64': 'macOS (Apple Silicon)',
  'macos-x86_64': 'macOS (Intel)',
  'linux-x86_64': 'Linux (x86_64)',
  'linux-aarch64': 'Linux (ARM64)',
  'windows-x86_64': 'Windows (x86_64)',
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

export default function DevicesView({
  devices,
  vaults = [],
  account = null,
  isLoading,
  deviceLastSync,
  confirmDeleteId,
  setConfirmDeleteId,
  onConnectDevice,
  onCreateVault,
  onDeleteVault,
  onUpgrade,
  onSetDeviceStatus,
  onRenameDevice,
  onDeleteDevice,
}) {
  const [editingId, setEditingId] = useState(null);
  const [draftName, setDraftName] = useState('');
  const [savingRename, setSavingRename] = useState(false);

  const [newVaultOpen, setNewVaultOpen] = useState(false);
  const [newVaultName, setNewVaultName] = useState('');
  const [creatingVault, setCreatingVault] = useState(false);
  const [vaultError, setVaultError] = useState(null);

  const [confirmDeleteVaultId, setConfirmDeleteVaultId] = useState(null);
  const [deletingVaultId, setDeletingVaultId] = useState(null);
  const [vaultDeleteError, setVaultDeleteError] = useState(null);

  const ent = getEntitlements(account);
  const plan = ent.plan;
  const maxVaults = ent.maxVaults;
  const activeDeviceCount = devices.filter((d) => d.status === 'active').length;
  const atDeviceLimit = activeDeviceCount >= ent.maxDevices;
  const atVaultLimit = vaults.length >= maxVaults;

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

  async function submitNewVault(e) {
    e.preventDefault();
    setVaultError(null);
    const trimmed = newVaultName.trim();
    if (!trimmed) {
      setVaultError('Enter a vault name.');
      return;
    }
    if (!onCreateVault) return;
    setCreatingVault(true);
    try {
      const res = await onCreateVault(trimmed);
      if (res?.ok) {
        setNewVaultName('');
        setNewVaultOpen(false);
      } else if (res?.error) {
        setVaultError(res.error);
      }
    } finally {
      setCreatingVault(false);
    }
  }

  async function confirmDeleteVault(vault) {
    if (!onDeleteVault) return;
    setVaultDeleteError(null);
    setDeletingVaultId(vault.vaultId);
    try {
      const res = await onDeleteVault(vault);
      if (res?.ok) {
        setConfirmDeleteVaultId(null);
      } else if (res?.error) {
        setVaultDeleteError(res.error);
      }
    } finally {
      setDeletingVaultId(null);
    }
  }

  return (
    <div className="mx-auto w-full max-w-[85rem] px-5 sm:px-8 py-7 space-y-7">
      <header className="flex flex-wrap items-end justify-between gap-4 border-b border-border/60 pb-5">
        <div>
          <h1 className="text-[1.5rem] font-medium tracking-[-0.03em] text-foreground">
            Devices &amp; Vaults
          </h1>
          <p className="mt-1 text-[0.875rem] text-muted-foreground">
            Every machine attaches to one post-quantum vault (<code className="font-mono text-[0.75rem]">ML-KEM-768 + X25519</code>). Revoke a lost laptop anytime.
          </p>
        </div>
        {atDeviceLimit ? (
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
        )}
      </header>

      {atDeviceLimit && (
        <div className="rounded-[16px] border border-border/70 bg-primary-container/50 px-4 py-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 text-[0.8125rem] text-foreground">
            <Lock size={14} strokeWidth={2} className="mt-0.5 shrink-0 text-primary" aria-hidden="true" />
            <span>
              You are at the active device limit ({activeDeviceCount}/{ent.maxDevices}) for the{' '}
              {ent.label} plan. Revoke an old machine
              {ent.nextPlanLabel ? ` or upgrade to ${ent.nextPlanLabel} to connect more.` : '.'}
            </span>
          </div>
          {ent.nextPlanLabel && (
            <Button variant="primary" size="sm" onClick={onUpgrade}>
              <span>Upgrade to {ent.nextPlanLabel}</span>
            </Button>
          )}
        </div>
      )}

      {/* Vaults strip */}
      <section className="space-y-3" aria-label="Encrypted vaults">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <h2 className="text-[1rem] font-medium tracking-[-0.02em] text-foreground">Vaults</h2>
            <Badge variant={atVaultLimit && plan === 'free' ? 'default' : 'ok'}>
              {vaults.length} / {maxVaults} {maxVaults === 1 ? 'vault' : 'vaults'} · {plan}
            </Badge>
          </div>
          {atVaultLimit ? (
            ent.nextPlanLabel ? (
              <Button variant="secondary" size="sm" onClick={onUpgrade}>
                <Lock size={13} strokeWidth={2} aria-hidden="true" />
                <span>
                  {ent.plan === 'free'
                    ? 'Multiple vaults locked · Upgrade to Pro'
                    : `Vault limit reached · Upgrade to ${ent.nextPlanLabel}`}
                </span>
              </Button>
            ) : (
              <Badge variant="default">
                <Lock size={11} aria-hidden="true" />
                <span>Vault limit reached ({vaults.length}/{maxVaults})</span>
              </Badge>
            )
          ) : (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                setVaultError(null);
                setNewVaultOpen((v) => !v);
              }}
            >
              <Plus size={13} strokeWidth={2} aria-hidden="true" />
              <span>New vault</span>
            </Button>
          )}
        </div>

        {!atVaultLimit && newVaultOpen && (
          <form
            onSubmit={submitNewVault}
            className="flex flex-wrap items-center gap-2 rounded-[16px] border border-border/70 bg-surface-low p-3.5 animate-swap-in motion-reduce:animate-none"
          >
            <Input
              type="text"
              maxLength={64}
              placeholder="e.g. Work, Client A, Experiments"
              value={newVaultName}
              onChange={(e) => {
                setVaultError(null);
                setNewVaultName(e.target.value);
              }}
              aria-label="New vault name"
              className="h-9 max-w-[17.5rem]"
              autoFocus
            />
            <Button type="submit" variant="primary" size="sm" disabled={creatingVault}>
              {creatingVault ? 'Creating...' : 'Create vault'}
            </Button>
            <Button type="button" variant="ghost" size="sm" onClick={() => setNewVaultOpen(false)}>
              Cancel
            </Button>
            {vaultError && (
              <span className="w-full text-[0.7812rem] text-destructive" role="alert">
                {vaultError}
              </span>
            )}
          </form>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
          {vaults.length === 0 ? (
            <div className="rounded-[16px] border border-border/70 bg-surface-low px-4 py-3.5 text-[0.8125rem] text-muted-foreground">
              Default <span className="text-foreground font-medium">Personal</span> vault is created automatically on your first <code className="font-mono text-[0.75rem]">vigill setup</code> (or <code className="font-mono text-[0.75rem]">vigill login</code>).
            </div>
          ) : (
            vaults.map((v) => {
              const isOnlyVault = vaults.length <= 1;
              const confirmingVault = confirmDeleteVaultId === v.vaultId;
              const isDeleting = deletingVaultId === v.vaultId;
              return (
                <div
                  key={v.vaultId}
                  className="rounded-[16px] border border-border/70 bg-surface-low px-4 py-3.5 space-y-3"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <div className="inline-flex items-center gap-1.5 font-medium text-[0.875rem] text-foreground">
                        <Lock size={13} className="text-primary shrink-0" aria-hidden="true" />
                        <span className="truncate">{v.name}</span>
                      </div>
                      <div className="font-mono text-[0.7188rem] text-muted-foreground truncate">
                        ML-KEM-768 PQC · {v.deviceCount || 0} {v.deviceCount === 1 ? 'device' : 'devices'}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <Badge variant="ok" className="shrink-0">PQC</Badge>
                      <Button
                        variant="ghost"
                        size="icon"
                        disabled={isOnlyVault || isDeleting}
                        title={isOnlyVault ? 'At least one vault is required' : `Delete vault ${v.name}`}
                        aria-label={`Delete vault ${v.name}`}
                        onClick={() => {
                          setVaultDeleteError(null);
                          setConfirmDeleteVaultId(confirmingVault ? null : v.vaultId);
                        }}
                        className="h-7 w-7 text-muted-foreground hover:text-destructive hover:bg-bad-soft disabled:opacity-35"
                      >
                        <Trash2 size={13} aria-hidden="true" />
                      </Button>
                    </div>
                  </div>
                  {confirmingVault && (
                    <div className="pt-2.5 border-t border-border/60 space-y-2.5">
                      <p className="text-[0.7812rem] text-muted-foreground leading-relaxed">
                        {v.deviceCount > 0
                          ? `Erase encrypted cloud backups and detach ${v.deviceCount} active ${v.deviceCount === 1 ? 'device' : 'devices'}?`
                          : 'Erase this vault and its encrypted cloud backups?'}
                      </p>
                      <div className="flex flex-wrap items-center gap-2">
                        <Button
                          variant="danger"
                          size="sm"
                          disabled={isDeleting}
                          onClick={() => confirmDeleteVault(v)}
                          className="h-8 px-3"
                        >
                          {isDeleting ? 'Deleting...' : 'Delete vault'}
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          disabled={isDeleting}
                          onClick={() => {
                            setVaultDeleteError(null);
                            setConfirmDeleteVaultId(null);
                          }}
                          className="h-8 px-3"
                        >
                          Cancel
                        </Button>
                      </div>
                      {vaultDeleteError && (
                        <span className="block text-[0.75rem] text-destructive" role="alert">
                          {vaultDeleteError}
                        </span>
                      )}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </section>

      <section className="space-y-3" aria-label="Paired devices">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-[1rem] font-medium tracking-[-0.02em] text-foreground">Devices</h2>
          <span className="font-mono text-[0.75rem] text-muted-foreground tabular-nums">
            {activeDeviceCount} active · {devices.length} total
          </span>
        </div>

        {isLoading ? (
          <div className="py-10 text-[0.875rem] text-muted-foreground">Loading devices...</div>
        ) : devices.length === 0 ? (
          <div className="rounded-[20px] border border-border/70 bg-surface-low p-8 space-y-4 max-w-[30rem]">
            <h3 className="text-[1.0625rem] font-medium text-foreground">
              No devices connected
            </h3>
            <p className="text-[0.875rem] text-muted-foreground leading-relaxed">
              Run <code className="font-mono text-[0.7812rem] text-foreground">vigill setup</code> (or <code className="font-mono text-[0.7812rem] text-foreground">vigill login</code>) in your terminal to generate a post-quantum keypair and attach this computer to a vault automatically.
            </p>
            <Button variant="primary" size="sm" onClick={onConnectDevice}>
              <Plus size={14} strokeWidth={2} aria-hidden="true" />
              <span>Connect device</span>
            </Button>
          </div>
        ) : (
          <ul className="space-y-3" aria-label="Device list">
            {devices.map((d) => {
              const isActive = d.status === 'active';
              const confirming = confirmDeleteId === d.id;
              const editing = editingId === d.id;
              const synced = deviceLastSync(d);
              const tel = d.telemetry;
              const onlineCutoff = Date.now() - 15 * 60 * 1000;
              const daemonOnline =
                Boolean(tel?.daemonRunning) &&
                tel?.updatedAt &&
                Date.parse(tel.updatedAt) >= onlineCutoff;

              return (
                <li
                  key={d.id}
                  className="rounded-[20px] border border-border/70 bg-surface-low p-4 sm:p-5 space-y-3.5"
                >
                  {/* Row 1: Identity + Primary Actions */}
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
                          <Badge variant={isActive ? 'ok' : 'bad'}>
                            {isActive ? 'Active' : 'Revoked'}
                          </Badge>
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
                            onClick={() => onSetDeviceStatus(d, isActive ? 'revoked' : 'active', isActive)}
                          >
                            {isActive ? (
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
                            className="text-destructive hover:text-destructive hover:bg-bad-soft"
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

                  {/* Row 2: Clean Wrapping Metadata Strip */}
                  <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-border/50">
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-background border border-border/60 px-3 py-1 text-[0.75rem] text-foreground">
                      <Lock size={11} className="text-primary shrink-0" aria-hidden="true" />
                      <span>{d.vaultName || (vaults.length > 1 ? 'Unbound' : 'Personal')}</span>
                    </span>

                    <span className="inline-flex items-center gap-1.5 rounded-full bg-background border border-border/60 px-3 py-1 font-mono text-[0.7188rem]">
                      <KeyRound size={11} className="text-primary shrink-0" aria-hidden="true" />
                      <span className="text-primary">{d.keyFingerprint}</span>
                      <span className="text-border" aria-hidden="true">·</span>
                      <span className={d.hasPqcKey ? 'text-ok' : 'text-muted-foreground'}>
                        {d.hasPqcKey ? 'ML-KEM-768 PQC' : 'X25519 legacy'}
                      </span>
                    </span>

                    {tel ? (
                      <>
                        <Badge variant={daemonOnline ? 'ok' : 'default'}>
                          {daemonOnline ? 'Daemon live' : 'Manual sync'}
                        </Badge>
                        {tel.harnesses?.length > 0 && (
                          <div className="flex flex-wrap items-center gap-1">
                            {tel.harnesses.map((h) => (
                              <ToolChip key={h} tool={h} size={13} showLabel={false} />
                            ))}
                          </div>
                        )}
                      </>
                    ) : (
                      <Badge variant="default">Awaiting heartbeat</Badge>
                    )}

                    <span
                      title={synced ? fullTimestamp(synced) : 'This device has not uploaded a backup yet.'}
                      className="sm:ml-auto inline-flex items-center gap-1.5 font-mono text-[0.75rem] text-muted-foreground whitespace-nowrap"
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

      <section className="rounded-[16px] border border-border/60 bg-surface-low/60 px-5 py-4 space-y-1.5">
        <h2 className="text-[0.9375rem] font-medium tracking-[-0.02em] text-foreground">
          Per-device post-quantum encryption
        </h2>
        <p className="text-[0.8125rem] text-muted-foreground max-w-[74ch] leading-relaxed">
          Every machine generates its own NIST FIPS 203 <code className="font-mono text-[0.75rem]">ML-KEM-768</code> and{' '}
          <code className="font-mono text-[0.75rem]">X25519</code> keypair automatically on first run — no manual key copying needed.
          Vault keys are wrapped individually for each active device attached to that vault; revoking a device stops it from receiving future updates.
        </p>
      </section>
    </div>
  );
}
