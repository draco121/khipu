import React, { useState } from 'react';
import { AlertTriangle, Check, Copy, KeyRound, Lock, ShieldCheck, Terminal } from 'lucide-react';
import { Sheet, SheetContent } from './ui/Sheet.jsx';
import { Tabs, TabsContent, TabsList, TabsTrigger } from './ui/Tabs.jsx';
import { Field, Input, Select } from './ui/Input.jsx';
import { Button } from './ui/Button.jsx';
import { getEntitlements } from '../lib/entitlements.js';

const PLATFORM_OPTIONS = [
  ['macos-aarch64', 'macOS (Apple Silicon)'],
  ['macos-x86_64', 'macOS (Intel)'],
  ['linux-x86_64', 'Linux (x86_64)'],
  ['linux-aarch64', 'Linux (ARM64)'],
  ['windows-x86_64', 'Windows (x86_64)'],
];

const HEX_16_RE = /^[a-f0-9]{16}$/;

function InlineError({ children }) {
  if (!children) return null;
  return (
    <div
      role="alert"
      className="flex items-start gap-2 rounded-control border border-destructive/30 bg-destructive-soft px-3.5 py-2.5 text-[0.8125rem] font-medium text-destructive animate-swap-in motion-reduce:animate-none"
    >
      <AlertTriangle size={14} strokeWidth={1.8} className="mt-0.5 shrink-0" aria-hidden="true" />
      <span>{children}</span>
    </div>
  );
}

export default function ConnectDeviceDrawer({
  open,
  onOpenChange,
  origin,
  account = null,
  activeDeviceCount = 0,
  onUpgrade,
  onAddManual,
  busy,
  error,
  onClearError,
  copiedId,
  onCopy,
}) {
  const ent = getEntitlements(account);
  const atDeviceLimit = !ent.unlimitedDevices && activeDeviceCount >= ent.maxDevices;
  const [name, setName] = useState('');
  const [platform, setPlatform] = useState('macos-aarch64');
  const [fingerprint, setFingerprint] = useState('');
  const [localError, setLocalError] = useState(null);

  const shownError = localError || error;
  const fp = fingerprint.trim().toLowerCase();

  function resetErrors() {
    setLocalError(null);
    if (onClearError) onClearError();
  }

  async function handleManualSubmit(e) {
    e.preventDefault();
    resetErrors();
    if (!name.trim()) {
      setLocalError('Enter a device name.');
      return;
    }
    if (!HEX_16_RE.test(fp)) {
      setLocalError('Fingerprint must be 16 characters (0 to 9, a to f). Run vigill whoami to find it.');
      return;
    }
    const ok = await onAddManual({ name, platform, fingerprint: fp });
    if (ok) {
      setName('');
      setFingerprint('');
      onOpenChange(false);
    }
  }

  const loginCmd = `vigill login --server ${origin}`;
  const directCmd = `vigill login --no-browser --server ${origin}`;

  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        if (!next) resetErrors();
        onOpenChange(next);
      }}
    >
      <SheetContent
        title="Connect a device"
        description="Register a machine to your account with automatic ML-KEM-768 keys."
      >
        {atDeviceLimit ? (
          <div className="rounded-inner border border-border/60 bg-surface-low p-6 space-y-4">
            <div className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-primary-container text-on-primary-container">
              <Lock size={18} strokeWidth={2} aria-hidden="true" />
            </div>
            <div className="space-y-1.5">
              <h3 className="text-[1.0625rem] font-medium tracking-[-0.02em] text-foreground tabular-nums">
                {!ent.cloudSync
                  ? 'Cross-device E2EE sync requires Pro'
                  : `Active device limit reached (${activeDeviceCount} / ${ent.maxDevices} on ${ent.label})`}
              </h3>
              <p className="text-[0.8438rem] text-muted-foreground leading-relaxed">
                {!ent.cloudSync
                  ? `Starter stays free locally on 1 device (up to ${ent.maxBundles} active memories). Upgrade to Pro for unlimited memories and post-quantum E2EE sync across up to 25 devices.`
                  : `Revoke an unused device from Devices${ent.nextPlanLabel ? ` or upgrade to ${ent.nextPlanLabel} to unlock additional devices.` : '.'}`}
              </p>
            </div>
            {ent.nextPlanLabel && onUpgrade && (
              <Button variant="primary" size="md" className="w-full" onClick={onUpgrade}>
                <Lock size={14} strokeWidth={1.9} aria-hidden="true" />
                <span>Upgrade to {ent.nextPlanLabel}</span>
              </Button>
            )}
          </div>
        ) : (
        <Tabs defaultValue="cli" onValueChange={resetErrors} className="flex flex-col gap-5">
          <TabsList variant="pill" className="w-full">
            <TabsTrigger value="cli" variant="pill" className="flex-1 justify-center">
              <Terminal size={14} strokeWidth={1.75} aria-hidden="true" />
              <span>Seamless login</span>
            </TabsTrigger>
            <TabsTrigger value="manual" variant="pill" className="flex-1 justify-center">
              <KeyRound size={14} strokeWidth={1.75} aria-hidden="true" />
              <span>Manual key</span>
            </TabsTrigger>
          </TabsList>

          <TabsContent value="cli" className="flex flex-col gap-5">
            <div className="rounded-inner border border-border/70 bg-surface p-4 space-y-2">
              <div className="inline-flex items-center gap-2 text-[0.7812rem] font-medium text-ok">
                <ShieldCheck size={14} strokeWidth={2} aria-hidden="true" />
                <span>ML-KEM-768 + X25519 keypair generated locally</span>
              </div>
              <p className="text-[0.8125rem] text-muted-foreground leading-relaxed">
                No approval codes or manual key copying required. Your device registers automatically
                and wraps your single Account Data Key using post-quantum cryptography.
              </p>
            </div>

            <ol className="flex flex-col gap-4 text-[0.8125rem] text-muted-foreground">
              <li className="flex flex-col gap-2">
                <span>
                  <span className="font-mono text-muted-foreground mr-2 tabular-nums">1</span>Run this command on your computer:
                </span>
                <div className="flex items-start justify-between gap-2 rounded-control border border-border/60 bg-surface px-3.5 py-2.5">
                  <code className="text-[0.75rem] text-foreground break-all leading-relaxed">{loginCmd}</code>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => onCopy('drawer-login', loginCmd)}
                    aria-label="Copy login command"
                    className="shrink-0 h-7 px-2"
                  >
                    {copiedId === 'drawer-login' ? (
                      <Check size={13} strokeWidth={2} className="text-ok" aria-hidden="true" />
                    ) : (
                      <Copy size={13} strokeWidth={1.75} aria-hidden="true" />
                    )}
                  </Button>
                </div>
              </li>

              <li className="flex flex-col gap-1.5">
                <span>
                  <span className="font-mono text-muted-foreground mr-2 tabular-nums">2</span>Your brain syncs automatically as soon as you sign in.
                </span>
                <span className="text-[0.75rem] text-muted-foreground pl-4">
                  Reinstalling on the same machine reuses its existing device slot.
                </span>
              </li>

              <li className="flex flex-col gap-2">
                <span className="text-[0.7812rem] text-muted-foreground">
                  SSH machine? This prints a sign-in link. Forward the port shown in the link, then open it in your browser:
                </span>
                <div className="flex items-start justify-between gap-2 rounded-control border border-border/60 bg-surface px-3.5 py-2.5">
                  <code className="text-[0.7188rem] text-foreground break-all leading-relaxed">{directCmd}</code>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => onCopy('drawer-direct', directCmd)}
                    aria-label="Copy headless login command"
                    className="shrink-0 h-7 px-2"
                  >
                    {copiedId === 'drawer-direct' ? (
                      <Check size={13} strokeWidth={2} className="text-ok" aria-hidden="true" />
                    ) : (
                      <Copy size={13} strokeWidth={1.75} aria-hidden="true" />
                    )}
                  </Button>
                </div>
              </li>
            </ol>
          </TabsContent>

          <TabsContent value="manual">
            <form onSubmit={handleManualSubmit} className="flex flex-col gap-4" noValidate>
              <Field label="Device name">
                <Input
                  type="text"
                  maxLength={80}
                  placeholder="MacBook Pro"
                  value={name}
                  onChange={(e) => {
                    resetErrors();
                    setName(e.target.value);
                  }}
                />
              </Field>
              <Field label="Platform">
                <Select value={platform} onChange={(e) => setPlatform(e.target.value)}>
                  {PLATFORM_OPTIONS.map(([val, label]) => (
                    <option key={val} value={val}>
                      {label}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Key fingerprint" hint="Run vigill whoami on the device to find it.">
                <Input
                  type="text"
                  maxLength={16}
                  spellCheck={false}
                  autoComplete="off"
                  placeholder="a1b2c3d4e5f60718"
                  value={fingerprint}
                  onChange={(e) => {
                    resetErrors();
                    setFingerprint(e.target.value);
                  }}
                  aria-invalid={fp.length > 0 && !HEX_16_RE.test(fp)}
                  className="font-mono"
                />
              </Field>
              <InlineError>{shownError}</InlineError>
              <Button type="submit" variant="primary" size="lg" disabled={busy} className="w-full">
                {busy ? 'Saving...' : 'Save device'}
              </Button>
            </form>
          </TabsContent>
        </Tabs>
        )}
      </SheetContent>
    </Sheet>
  );
}
