import React, { useState } from 'react';
import { Check, Copy, KeyRound, ShieldCheck, Terminal } from 'lucide-react';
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

export default function ConnectDeviceDrawer({
  open,
  onOpenChange,
  origin,
  pairCode,
  setPairCode,
  onApproveCli,
  onAddManual,
  busy,
  copiedId,
  onCopy,
}) {
  const [name, setName] = useState('');
  const [platform, setPlatform] = useState('macos-aarch64');
  const [fingerprint, setFingerprint] = useState('');

  async function handleManualSubmit(e) {
    e.preventDefault();
    const ok = await onAddManual({ name, platform, fingerprint });
    if (ok) {
      setName('');
      setFingerprint('');
      onOpenChange(false);
    }
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        title="Connect a device"
        description="Approve a terminal login code or add a device fingerprint."
      >
        <Tabs defaultValue="cli" className="flex flex-col gap-5">
          <TabsList variant="pill" className="w-full">
            <TabsTrigger value="cli" variant="pill" className="flex-1 justify-center">
              <Terminal size={14} strokeWidth={1.75} aria-hidden="true" />
              <span>CLI code</span>
            </TabsTrigger>
            <TabsTrigger value="manual" variant="pill" className="flex-1 justify-center">
              <KeyRound size={14} strokeWidth={1.75} aria-hidden="true" />
              <span>Manual</span>
            </TabsTrigger>
          </TabsList>

          <TabsContent value="cli" className="flex flex-col gap-5">
            <form onSubmit={onApproveCli} className="flex flex-col gap-4">
              <Field label="8-character pairing code">
                <Input
                  type="text"
                  maxLength={9}
                  placeholder="ABCD-2345"
                  value={pairCode}
                  onChange={(e) => setPairCode(e.target.value.toUpperCase())}
                  className="h-12 font-mono text-[18px] tracking-[0.14em] uppercase"
                />
              </Field>
              <Button type="submit" variant="primary" size="lg" disabled={busy} className="w-full">
                <ShieldCheck size={16} strokeWidth={1.8} aria-hidden="true" />
                <span>{busy ? 'Approving...' : 'Approve device'}</span>
              </Button>
            </form>

            <div className="border-t border-rule pt-4 flex flex-col gap-2">
              <span className="text-[12px] text-muted">
                Run this command in your terminal to get a code:
              </span>
              <div className="flex items-center justify-between gap-2 rounded-[6px] bg-paper-3 px-3 py-2.5">
                <code className="text-[12px] text-cool overflow-x-auto whitespace-nowrap">
                  khipu login --server {origin}
                </code>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => onCopy('drawer-login', `khipu login --server ${origin}`)}
                  className="shrink-0 h-7 px-2"
                >
                  {copiedId === 'drawer-login' ? (
                    <Check size={13} strokeWidth={2} aria-hidden="true" />
                  ) : (
                    <Copy size={13} strokeWidth={1.75} aria-hidden="true" />
                  )}
                </Button>
              </div>
              <p className="text-[12px] text-muted leading-relaxed">
                Your private key stays on your computer. Only encrypted backups upload.
              </p>
            </div>
          </TabsContent>

          <TabsContent value="manual">
            <form onSubmit={handleManualSubmit} className="flex flex-col gap-4">
              <Field label="Device name">
                <Input
                  type="text"
                  maxLength={80}
                  placeholder="MacBook Pro"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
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
              <Field label="Key fingerprint (16 hex)" hint="Find it with khipu whoami">
                <Input
                  type="text"
                  maxLength={16}
                  placeholder="a1b2c3d4e5f60718"
                  value={fingerprint}
                  onChange={(e) => setFingerprint(e.target.value)}
                  className="font-mono"
                />
              </Field>
              <Button type="submit" variant="primary" size="lg" disabled={busy} className="w-full">
                Save device
              </Button>
            </form>
          </TabsContent>
        </Tabs>
      </SheetContent>
    </Sheet>
  );
}
