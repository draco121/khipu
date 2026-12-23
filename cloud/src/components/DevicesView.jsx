import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  KeyRound,
  Laptop,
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

const PLATFORM_LABELS = {
  'macos-aarch64': 'macOS (Apple Silicon)',
  'macos-x86_64': 'macOS (Intel)',
  'linux-x86_64': 'Linux (x86_64)',
  'linux-aarch64': 'Linux (ARM64)',
  'windows-x86_64': 'Windows (x86_64)',
};

function PlatformIcon({ platform }) {
  if (String(platform || '').startsWith('linux')) {
    return <TerminalSquare size={15} strokeWidth={1.7} className="text-muted shrink-0" aria-hidden="true" />;
  }
  if (String(platform || '').startsWith('windows')) {
    return <Monitor size={15} strokeWidth={1.7} className="text-muted shrink-0" aria-hidden="true" />;
  }
  return <Laptop size={15} strokeWidth={1.7} className="text-muted shrink-0" aria-hidden="true" />;
}

export default function DevicesView({
  devices,
  isLoading,
  deviceLastSync,
  confirmDeleteId,
  setConfirmDeleteId,
  onConnectDevice,
  onSetDeviceStatus,
  onRenameDevice,
  onDeleteDevice,
  copiedId,
  onCopy,
}) {
  const [editingId, setEditingId] = useState(null);
  const [draftName, setDraftName] = useState('');
  const [savingRename, setSavingRename] = useState(false);

  const activeDevices = useMemo(
    () => devices.filter((d) => d.status === 'active'),
    [devices]
  );
  const distinctFps = useMemo(
    () => Array.from(new Set(activeDevices.map((d) => d.keyFingerprint).filter(Boolean))),
    [activeDevices]
  );
  const keyAligned = distinctFps.length === 1;
  const keyMismatch = distinctFps.length > 1;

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

  const keyCopyCmd = 'scp ~/.vigill/key.ed25519 user@second-laptop:~/.vigill/key.ed25519 && ssh user@second-laptop "chmod 600 ~/.vigill/key.ed25519"';

  return (
    <div className="px-4 sm:px-6 py-7 max-w-[1160px] space-y-7 w-full">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-rule pb-5">
        <div>
          <h1 className="font-display text-[24px] font-semibold text-ink">Devices</h1>
          <p className="mt-1 text-[14px] text-muted">
            Computers allowed to sync encrypted memory. Revoke a lost laptop anytime.
          </p>
        </div>
        <Button variant="primary" size="sm" onClick={onConnectDevice}>
          <Plus size={14} strokeWidth={2} aria-hidden="true" />
          <span>Connect device</span>
        </Button>
      </div>

      {isLoading ? (
        <div className="py-10 text-[14px] text-muted">Loading devices...</div>
      ) : devices.length === 0 ? (
        <div className="py-14 space-y-4 max-w-[420px]">
          <h2 className="font-display text-[18px] font-semibold text-ink">
            No devices connected
          </h2>
          <p className="text-[14px] text-muted leading-relaxed">
            Connect your first laptop using a terminal pairing code or key fingerprint.
          </p>
          <Button variant="primary" size="sm" onClick={onConnectDevice}>
            <Plus size={14} strokeWidth={2} aria-hidden="true" />
            <span>Connect device</span>
          </Button>
        </div>
      ) : (
        <>
          <div role="table" aria-label="Devices" className="text-[14px]">
            <div
              role="row"
              className="hidden md:grid grid-cols-[1.6fr_1.1fr_1.1fr_0.9fr_0.8fr_auto] gap-4 border-b border-rule py-3 text-[12px] font-medium text-muted"
            >
              <span role="columnheader">Device</span>
              <span role="columnheader">Daemon &amp; tools</span>
              <span role="columnheader">Fingerprint</span>
              <span role="columnheader">Status</span>
              <span role="columnheader">Last sync</span>
              <span role="columnheader" className="w-[156px] text-right">Actions</span>
            </div>
            <div className="divide-y divide-rule border-b border-rule md:border-b-0">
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
                  <div
                    key={d.id}
                    role="row"
                    className="grid grid-cols-[1fr_auto] md:grid-cols-[1.6fr_1.1fr_1.1fr_0.9fr_0.8fr_auto] items-center gap-x-4 gap-y-2 py-3.5"
                  >
                    <span role="cell" className="min-w-0 space-y-1">
                      {editing ? (
                        <form
                          className="flex items-center gap-1.5"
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
                            className="h-8 text-[13px] max-w-[200px]"
                            autoFocus
                          />
                          <Button type="submit" variant="primary" size="sm" disabled={savingRename} className="h-8 px-2">
                            <Check size={13} aria-hidden="true" />
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => setEditingId(null)}
                            className="h-8 px-2"
                            aria-label="Cancel rename"
                          >
                            <X size={13} aria-hidden="true" />
                          </Button>
                        </form>
                      ) : (
                        <div className="inline-flex min-w-0 items-center gap-2 font-medium text-ink">
                          <PlatformIcon platform={d.platform} />
                          <span className="truncate">{d.name}</span>
                          <button
                            type="button"
                            aria-label={`Rename ${d.name}`}
                            onClick={() => {
                              setEditingId(d.id);
                              setDraftName(d.name);
                            }}
                            className="text-muted hover:text-ink transition-colors cursor-pointer shrink-0"
                          >
                            <Pencil size={12} aria-hidden="true" />
                          </button>
                        </div>
                      )}
                      <div className="text-[12px] text-muted">
                        {PLATFORM_LABELS[d.platform] || d.platform}
                        {tel?.cliVersion ? (
                          <span className="ml-2 font-mono text-[11px] text-muted">
                            v{tel.cliVersion}
                          </span>
                        ) : null}
                      </div>
                    </span>

                    <span role="cell" className="hidden md:flex flex-col gap-1 min-w-0">
                      {tel ? (
                        <>
                          <Badge variant={daemonOnline ? 'ok' : 'default'} className="w-fit">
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
                        <span className="text-[12px] text-muted">Awaiting heartbeat</span>
                      )}
                    </span>

                    <span role="cell" className="col-span-2 md:col-span-1 order-3 md:order-none font-mono text-[12px] text-cool">
                      <span className="inline-flex items-center gap-1.5">
                        <KeyRound size={12} aria-hidden="true" />
                        <span>{d.keyFingerprint}</span>
                      </span>
                    </span>

                    <span role="cell" className="md:order-none order-2 justify-self-end md:justify-self-start">
                      <Badge variant={isActive ? 'ok' : 'bad'}>
                        {isActive ? 'Active' : 'Revoked'}
                      </Badge>
                    </span>

                    <span
                      role="cell"
                      title={synced ? fullTimestamp(synced) : 'This device has not uploaded a backup yet.'}
                      className="order-4 md:order-none text-[12px] text-muted whitespace-nowrap"
                    >
                      <span className="md:hidden">Last sync </span>
                      {synced ? timeAgo(synced) : 'Never'}
                    </span>

                    <span role="cell" className="order-5 md:order-none justify-self-end md:w-[156px] flex items-center justify-end gap-1">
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
                            className="text-bad hover:text-bad hover:bg-bad-soft"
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
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Multi-device key transfer & fingerprint alignment */}
          <section className="border-t border-rule pt-6 space-y-3">
            <h2 className="font-display text-[16px] font-bold text-ink">
              Multi-device key alignment
            </h2>

            {keyMismatch ? (
              <div
                role="alert"
                className="rounded-[2px] border-2 border-[#0d0d0d] bg-[#ffe2d6] shadow-[4px_4px_0_#0d0d0d] px-5 py-4 space-y-3"
              >
                <div className="flex items-start gap-2.5 text-[13.5px] text-ink">
                  <AlertTriangle size={16} strokeWidth={2.3} className="mt-0.5 shrink-0 text-[#b83708]" aria-hidden="true" />
                  <div>
                    <span className="font-semibold">
                      Your active devices use {distinctFps.length} different encryption keys.
                    </span>{' '}
                    Because Vigill Cloud is zero-knowledge, a second laptop cannot decrypt bundles
                    encrypted by a different key. Copy your primary machine&apos;s key once and run{' '}
                    <code className="font-mono text-[12px]">vigill remote sync</code>:
                  </div>
                </div>
                <div className="flex items-center justify-between gap-3 rounded-[2px] border-2 border-bay-rule bg-bay px-3.5 py-2.5">
                  <code className="font-mono text-[12px] text-bay-ink break-all">{keyCopyCmd}</code>
                  <Button
                    variant="bay"
                    size="sm"
                    onClick={() => onCopy('key-scp', keyCopyCmd)}
                    aria-label="Copy key transfer command"
                    className="shrink-0 h-7 px-2"
                  >
                    {copiedId === 'key-scp' ? (
                      <Check size={13} className="text-ok-bay" aria-hidden="true" />
                    ) : (
                      <Copy size={13} aria-hidden="true" />
                    )}
                  </Button>
                </div>
              </div>
            ) : keyAligned ? (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-[2px] border-2 border-[#0d0d0d] bg-ok-soft px-4 py-3 text-[13px] text-ink shadow-[3px_3px_0_#0d0d0d]">
                <span className="inline-flex items-center gap-2">
                  <CheckCircle2 size={15} className="text-ok shrink-0" aria-hidden="true" />
                  <span>
                    All active devices share key fingerprint{' '}
                    <code className="font-mono text-[12px] text-ok-text">{distinctFps[0]}</code> —
                    encrypted sync is aligned.
                  </span>
                </span>
              </div>
            ) : null}

            <p className="text-[12.5px] text-muted max-w-[68ch]">
              Adding another computer? Copy <code className="font-mono text-[12px]">~/.vigill/key.ed25519</code>{' '}
              (permissions <code className="font-mono text-[12px]">0600</code>) over SSH or AirDrop
              before running <code className="font-mono text-[12px]">vigill login</code> so both
              devices decrypt the same ledger. Never upload private keys to Vigill Cloud.
            </p>
          </section>
        </>
      )}
    </div>
  );
}
