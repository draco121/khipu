import React, { useState } from 'react';
import { AlertTriangle, Check, Copy, KeyRound, ShieldCheck, Terminal } from 'lucide-react';
import { Sheet, SheetContent } from './ui/Sheet.jsx';
import { Tabs, TabsContent, TabsList, TabsTrigger } from './ui/Tabs.jsx';
import { Field, Input, Select } from './ui/Input.jsx';
import { Button } from './ui/Button.jsx';

const PLATFORM_OPTIONS = [
  ['macos-aarch64', 'macOS (Apple Silicon)'],
  ['macos-x86_64', 'macOS (Intel)'],
  ['linux-x86_64', 'Linux (x86_64)'],
  ['linux-aarch64', 'Linux (ARM64)'],
  ['windows-x86_64', 'Windows (x86_64)'],
];

const CODE_RE = /^[A-Z0-9]{4}-[A-Z0-9]{4}$/;
const HEX_16_RE = /^[a-f0-9]{16}$/;

function InlineError({ children }) {
  if (!children) return null;
  return (
    <div
      role="alert"
      className="flex items-start gap-2 rounded-[2px] border-2 border-[#0d0d0d] bg-bad-soft px-3 py-2.5 text-[13px] font-bold text-bad-text animate-swap-in"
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
  pairCode,
  setPairCode,
  onApproveCli,
  onAddManual,
  busy,
  error,
  onClearError,
  copiedId,
  onCopy,
}) {
  const [name, setName] = useState('');
  const [platform, setPlatform] = useState('macos-aarch64');
  const [fingerprint, setFingerprint] = useState('');
  const [localError, setLocalError] = useState(null);

  const shownError = localError || error;
  const normalizedCode = pairCode.trim().toUpperCase();
  const fp = fingerprint.trim().toLowerCase();

  function resetErrors() {
    setLocalError(null);
    if (onClearError) onClearError();
  }

  function handleCodeChange(value) {
    resetErrors();
    let v = value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
    if (v.length > 4) v = `${v.slice(0, 4)}-${v.slice(4)}`;
    setPairCode(v);
  }

  async function handleCliSubmit(e) {
    e.preventDefault();
    resetErrors();
    if (!CODE_RE.test(normalizedCode)) {
      setLocalError('Codes have 8 characters, like ABCD-2345.');
      return;
    }
    await onApproveCli(e);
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

  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        if (!next) resetErrors();
        onOpenChange(next);
      }}
    >
      <SheetContent title="Connect a device" description="Approve a terminal code or add a fingerprint.">
        <Tabs defaultValue="cli" onValueChange={resetErrors} className="flex flex-col gap-5">
          <TabsList variant="pill" className="w-full">
            <TabsTrigger value="cli" variant="pill" className="flex-1 justify-center">
              <Terminal size={14} strokeWidth={1.75} aria-hidden="true" />
              <span>Terminal code</span>
            </TabsTrigger>
            <TabsTrigger value="manual" variant="pill" className="flex-1 justify-center">
              <KeyRound size={14} strokeWidth={1.75} aria-hidden="true" />
              <span>Fingerprint</span>
            </TabsTrigger>
          </TabsList>

          <TabsContent value="cli" className="flex flex-col gap-5">
            <ol className="flex flex-col gap-3 text-[13px] text-ink-2">
              <li className="flex flex-col gap-2">
                <span>
                  <span className="font-mono text-muted mr-2">1</span>Run this on the device
                </span>
                <div className="flex items-start justify-between gap-2 rounded-[2px] border-2 border-bay-rule bg-bay px-3 py-2.5">
                  <code className="text-[12px] text-bay-ink break-all leading-relaxed">{loginCmd}</code>
                  <Button
                    variant="bay"
                    size="sm"
                    onClick={() => onCopy('drawer-login', loginCmd)}
                    aria-label="Copy login command"
                    className="shrink-0 h-7 px-2"
                  >
                    {copiedId === 'drawer-login' ? (
                      <Check size={13} strokeWidth={2} className="text-ok-bay" aria-hidden="true" />
                    ) : (
                      <Copy size={13} strokeWidth={1.75} aria-hidden="true" />
                    )}
                  </Button>
                </div>
              </li>
              <li>
                <span className="font-mono text-muted mr-2">2</span>Enter the code it shows
              </li>
            </ol>

            <form onSubmit={handleCliSubmit} className="flex flex-col gap-4" noValidate>
              <Field label="Pairing code">
                <Input
                  type="text"
                  inputMode="text"
                  autoComplete="off"
                  spellCheck={false}
                  maxLength={9}
                  placeholder="ABCD-2345"
                  value={pairCode}
                  onChange={(e) => handleCodeChange(e.target.value)}
                  aria-invalid={Boolean(shownError)}
                  className="h-12 font-mono text-[18px] tracking-[0.14em] uppercase"
                />
              </Field>
              <InlineError>{shownError}</InlineError>
              <Button
                type="submit"
                variant="primary"
                size="lg"
                disabled={busy || normalizedCode.length < 9}
                className="w-full"
              >
                <ShieldCheck size={16} strokeWidth={1.8} aria-hidden="true" />
                <span>{busy ? 'Approving...' : 'Approve device'}</span>
              </Button>
            </form>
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
      </SheetContent>
    </Sheet>
  );
}
