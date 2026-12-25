import React, { useCallback, useEffect, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  Lock,
  RefreshCw,
  Unlock,
  WifiOff,
} from 'lucide-react';
import { Sheet, SheetContent } from './ui/Sheet.jsx';
import { Button } from './ui/Button.jsx';
import { Badge } from './ui/Badge.jsx';
import { Field, Input } from './ui/Input.jsx';
import { DEFAULT_BRIDGE_PORT, probeBridge } from '../lib/bridge.js';

export default function LocalBridgeDrawer({
  open,
  onOpenChange,
  connected,
  bridgeInfo,
  bridgeOverview,
  onConnect,
  onDisconnect,
  onTriggerSync,
  syncing,
  copiedId,
  onCopy,
}) {
  const [port, setPort] = useState(DEFAULT_BRIDGE_PORT);
  const [token, setToken] = useState('');
  const [probing, setProbing] = useState(false);
  const [health, setHealth] = useState(null);
  const [error, setError] = useState('');
  const [connecting, setConnecting] = useState(false);

  const checkHealth = useCallback(async (targetPort = port) => {
    setProbing(true);
    setError('');
    try {
      const res = await probeBridge(Number(targetPort) || DEFAULT_BRIDGE_PORT);
      setHealth(res);
    } finally {
      setProbing(false);
    }
  }, [port]);

  useEffect(() => {
    if (open) {
      checkHealth(bridgeInfo?.port || DEFAULT_BRIDGE_PORT);
    }
  }, [open, bridgeInfo?.port, checkHealth]);

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    const trimmed = token.trim();
    if (!trimmed) {
      setError('Paste the token printed by vigill ui --print-token.');
      return;
    }
    setConnecting(true);
    try {
      await onConnect(Number(port) || DEFAULT_BRIDGE_PORT, trimmed);
      setToken('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not unlock local bridge.');
    } finally {
      setConnecting(false);
    }
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        title="Local brain bridge"
        description="Connect directly to 127.0.0.1 so real memories stay on your computer."
      >
        <div className="space-y-6">
          {/* Status line */}
          <div className="rounded-inner border border-border/70 bg-surface p-4 text-foreground space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-2 text-[0.8125rem] font-semibold">
                {connected ? (
                  <Unlock size={14} className="text-ok" aria-hidden="true" />
                ) : health ? (
                  <Lock size={14} className="text-primary" aria-hidden="true" />
                ) : (
                  <WifiOff size={14} className="text-muted-foreground" aria-hidden="true" />
                )}
                <span>
                  {connected
                    ? 'Unlocked locally'
                    : health
                      ? 'Bridge detected (locked)'
                      : 'Local bridge not detected'}
                </span>
              </span>
              <Badge variant={connected ? 'ok' : health ? 'accent' : 'default'}>
                127.0.0.1:{bridgeInfo?.port || port}
              </Badge>
            </div>

            {connected && bridgeOverview ? (
              <dl className="divide-y divide-border/60 border-t border-border/60 pt-2 text-[0.75rem]">
                <div className="flex items-center justify-between gap-3 py-1.5">
                  <dt className="text-muted-foreground">Active repo</dt>
                  <dd className="font-mono text-foreground truncate">{bridgeOverview.repoId}</dd>
                </div>
                <div className="flex items-center justify-between gap-3 py-1.5">
                  <dt className="text-muted-foreground">Branch</dt>
                  <dd className="font-mono text-primary">{bridgeOverview.branch}</dd>
                </div>
                <div className="flex items-center justify-between gap-3 py-1.5">
                  <dt className="text-muted-foreground">Key fingerprint</dt>
                  <dd className="font-mono text-ok">{bridgeOverview.keyFingerprint}</dd>
                </div>
              </dl>
            ) : health ? (
              <p className="text-[0.75rem] text-muted-foreground leading-relaxed">
                Found Vigill bridge <span className="font-mono">v{health.version}</span> with key{' '}
                <span className="font-mono text-primary">{health.keyFingerprint}</span>. Enter
                your local bearer token to unlock memory browsing.
              </p>
            ) : (
              <p className="text-[0.75rem] text-muted-foreground leading-relaxed">
                Start Vigill on this machine to browse plaintext memories, workstreams, dead ends,
                and AST anchors without uploading plaintext to the cloud.
              </p>
            )}
          </div>

          {connected ? (
            <div className="space-y-3">
              <div className="flex items-center gap-2 text-[0.8125rem] text-ok">
                <CheckCircle2 size={15} aria-hidden="true" />
                <span>Zero plaintext leaves your machine. Token is kept in this tab only.</span>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button variant="primary" size="sm" disabled={syncing} onClick={onTriggerSync}>
                  <RefreshCw size={13} className={syncing ? 'animate-spin' : ''} aria-hidden="true" />
                  <span>{syncing ? 'Syncing...' : 'Sync local now'}</span>
                </Button>
                <Button variant="secondary" size="sm" onClick={onDisconnect}>
                  <Lock size={13} aria-hidden="true" />
                  <span>Lock bridge</span>
                </Button>
              </div>
            </div>
          ) : (
            <>
              <div className="space-y-3">
                <div className="text-[0.75rem] font-medium text-muted-foreground">
                  {health ? 'Get your local unlock token' : '1. Start the local bridge'}
                </div>

                {!health && (
                  <div className="flex items-center justify-between gap-2 rounded-control border border-border/60 bg-surface px-3.5 py-2.5">
                    <code className="font-mono text-[0.75rem] text-foreground">vigill ui</code>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-7 px-2"
                      aria-label="Copy vigill ui command"
                      onClick={() => onCopy('br-ui', 'vigill ui')}
                    >
                      {copiedId === 'br-ui' ? <Check size={13} className="text-ok" /> : <Copy size={13} />}
                    </Button>
                  </div>
                )}

                <div className="flex items-center justify-between gap-2 rounded-control border border-border/60 bg-surface px-3.5 py-2.5">
                  <code className="font-mono text-[0.75rem] text-foreground">vigill ui --print-token</code>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-7 px-2"
                    aria-label="Copy print token command"
                    onClick={() => onCopy('br-tok', 'vigill ui --print-token')}
                  >
                    {copiedId === 'br-tok' ? <Check size={13} className="text-ok" /> : <Copy size={13} />}
                  </Button>
                </div>

                <Button
                  variant="ghost"
                  size="sm"
                  disabled={probing}
                  onClick={() => checkHealth(port)}
                >
                  <RefreshCw size={13} className={probing ? 'animate-spin' : ''} aria-hidden="true" />
                  <span>{probing ? 'Checking...' : 'Check again'}</span>
                </Button>
              </div>

              <form onSubmit={handleSubmit} className="space-y-4 border-t border-border/60 pt-5">
                <Field label="Loopback port">
                  <Input
                    type="number"
                    min={1024}
                    max={65535}
                    value={port}
                    onChange={(e) => setPort(e.target.value)}
                    className="font-mono tabular-nums max-w-[8.75rem]"
                  />
                </Field>
                <Field label="Local bearer token">
                  <Input
                    type="password"
                    autoComplete="off"
                    spellCheck={false}
                    placeholder="Paste 64-character hex token"
                    value={token}
                    onChange={(e) => setToken(e.target.value)}
                    className="font-mono text-[0.7812rem]"
                  />
                </Field>
                {error && (
                  <p role="alert" className="text-[0.7812rem] text-destructive">
                    {error}
                  </p>
                )}
                <Button type="submit" variant="primary" size="md" disabled={connecting} className="w-full">
                  <Unlock size={15} aria-hidden="true" />
                  <span>{connecting ? 'Unlocking...' : 'Unlock local brain'}</span>
                </Button>
              </form>
            </>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
