import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  FileText,
  Lock,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import { Button } from './ui/Button.jsx';
import { Badge } from './ui/Badge.jsx';
import { Field, Input } from './ui/Input.jsx';
import { ToolIcon, getToolMeta } from './ToolIcons.jsx';
import { Tabs, TabsContent, TabsList, TabsTrigger } from './ui/Tabs.jsx';
import {
  compileBridgeHandoff,
  fetchBridgeConstitution,
  fetchBridgeDeadEnds,
  fetchBridgeWorkstreams,
} from '../lib/bridge.js';
import { timeAgo } from '../lib/time.js';

export default function WorkstreamsView({
  bridgeConnected,
  onOpenBridge,
  onError,
  copiedId,
  onCopy,
}) {
  const [workstreams, setWorkstreams] = useState([]);
  const [deadEnds, setDeadEnds] = useState([]);
  const [constitution, setConstitution] = useState(null);
  const [loading, setLoading] = useState(false);

  const [profile, setProfile] = useState('claude');
  const [focusQuery, setFocusQuery] = useState('');
  const [handoff, setHandoff] = useState(null);
  const [compiling, setCompiling] = useState(false);

  const loadAll = useCallback(async () => {
    if (!bridgeConnected) return;
    setLoading(true);
    try {
      const [wsRes, deRes, conRes] = await Promise.all([
        fetchBridgeWorkstreams(),
        fetchBridgeDeadEnds(),
        fetchBridgeConstitution(),
      ]);
      setWorkstreams(Array.isArray(wsRes.workstreams) ? wsRes.workstreams : []);
      setDeadEnds(Array.isArray(deRes.deadEnds) ? deRes.deadEnds : []);
      setConstitution(conRes || null);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Could not load workstreams.');
    } finally {
      setLoading(false);
    }
  }, [bridgeConnected, onError]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  async function handleCompile(e) {
    e.preventDefault();
    setCompiling(true);
    try {
      const res = await compileBridgeHandoff(profile, focusQuery);
      setHandoff(res);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Could not compile handoff brief.');
    } finally {
      setCompiling(false);
    }
  }

  if (!bridgeConnected) {
    return (
      <div className="mx-auto w-full max-w-[85rem] px-5 sm:px-8 py-7 space-y-6">
        <div className="border-b border-border/60 pb-5">
          <h1 className="font-display text-[1.5rem] font-semibold text-ink">
            Workstreams &amp; Dead Ends
          </h1>
          <p className="mt-1 text-[0.875rem] text-muted-foreground">
            Active handoff checkpoints, negative memory guards, and self-healing invariants.
          </p>
        </div>

        <div className="rounded-[20px] border border-border/60 bg-surface-low p-6 sm:p-8 space-y-5">
          <p className="text-[0.875rem] text-muted-foreground leading-relaxed max-w-[62ch]">
            Unlock the local bridge (<code className="font-mono text-[0.75rem]">127.0.0.1</code>) to
            inspect live branch checkpoints, compile cross-tool handoff briefs, review blocked dead
            ends, and verify your 32-slot Plane 1 constitution.
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <Button variant="primary" size="md" onClick={onOpenBridge}>
              <Lock size={14} aria-hidden="true" />
              <span>Unlock local vault</span>
            </Button>
            <button
              type="button"
              onClick={() => onCopy('ws-ui', 'vigill ui')}
              className="inline-flex h-10 items-center gap-2 rounded-[12px] border border-border/60 bg-bay px-3.5 font-mono text-[0.75rem] text-bay-ink hover:border-bay-muted cursor-pointer"
            >
              <span>vigill ui</span>
              {copiedId === 'ws-ui' ? <Check size={13} className="text-ok-bay" /> : <Copy size={13} className="text-bay-ink-2" />}
            </button>
          </div>
        </div>
      </div>
    );
  }

  const maxSlots = constitution?.maxSlots ?? 32;
  const invList = constitution?.invariants || [];

  return (
    <div className="mx-auto w-full max-w-[85rem] px-5 sm:px-8 py-7 space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-border/60 pb-5">
        <div>
          <h1 className="font-display text-[1.5rem] font-semibold text-ink">
            Workstreams &amp; Dead Ends
          </h1>
          <p className="mt-1 text-[0.875rem] text-muted-foreground">
            Active handoff checkpoints, negative memory guards, and self-healing invariants.
          </p>
        </div>
        <Button variant="ghost" size="icon" onClick={loadAll} aria-label="Refresh workstreams">
          <RefreshCw size={15} className={loading ? 'animate-spin' : ''} aria-hidden="true" />
        </Button>
      </div>

      <Tabs defaultValue="workstreams" className="space-y-6">
        <TabsList variant="underline" className="w-full">
          <TabsTrigger value="workstreams">
            Workstreams ({workstreams.length})
          </TabsTrigger>
          <TabsTrigger value="dead-ends">
            Dead ends ({deadEnds.length})
          </TabsTrigger>
          <TabsTrigger value="constitution">
            Constitution ({invList.length}/{maxSlots})
          </TabsTrigger>
        </TabsList>

        {/* Active Workstreams + Handoff Compiler */}
        <TabsContent value="workstreams" className="space-y-8">
          {workstreams.length === 0 ? (
            <div className="py-10 text-[0.875rem] text-muted-foreground">
              No active workstream checkpoints recorded yet. Save one with{' '}
              <code className="font-mono text-[0.75rem]">vigill checkpoint</code> or via MCP.
            </div>
          ) : (
            <div className="divide-y divide-rule border-y border-border/60">
              {workstreams.map((ws) => (
                <article key={ws.id} className="py-5 space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge variant="ok">{ws.branch}</Badge>
                        <span className="font-mono text-[0.7188rem] text-muted-foreground">
                          {ws.repoId.replace(/^git:/, '')}
                        </span>
                        <span className="inline-flex items-center gap-1.5 font-mono text-[0.6875rem] text-muted-foreground">
                          <span>{ws.shortId}</span>
                          {ws.harness && (
                            <span title={getToolMeta(ws.harness).label} className="inline-flex items-center">
                              <ToolIcon tool={ws.harness} size={14} decorative={false} />
                            </span>
                          )}
                        </span>
                      </div>
                      <h2 className="font-display text-[1.0625rem] font-bold text-ink">
                        {ws.objective}
                      </h2>
                    </div>
                    <span className="font-mono text-[0.75rem] text-muted-foreground whitespace-nowrap">
                      {timeAgo(ws.updatedAt)}
                    </span>
                  </div>

                  {ws.planDag?.length > 0 && (
                    <ul className="space-y-1.5 text-[0.8125rem]">
                      {ws.planDag.map((step) => {
                        const done = step.status === 'done';
                        return (
                          <li key={step.id} className="flex items-start gap-2.5">
                            <CheckCircle2
                              size={14}
                              className={`mt-0.5 shrink-0 ${done ? 'text-ok' : 'text-rule-2'}`}
                              aria-hidden="true"
                            />
                            <span className={done ? 'text-muted-foreground' : 'text-ink'}>
                              {step.summary}
                            </span>
                          </li>
                        );
                      })}
                    </ul>
                  )}

                  {ws.openQuestions?.length > 0 && (
                    <div className="text-[0.7812rem] text-ink-2 space-y-1 pt-1">
                      <div className="font-medium text-muted-foreground">Open questions</div>
                      <ul className="list-disc pl-5 space-y-0.5">
                        {ws.openQuestions.map((q, i) => (
                          <li key={i}>{q}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                </article>
              ))}
            </div>
          )}

          {/* Handoff Compiler */}
          <section className="space-y-4">
            <h2 className="font-display text-[1rem] font-bold text-ink">
              Compile handoff brief
            </h2>
            <form onSubmit={handleCompile} className="space-y-4">
              <Field label="Target model profile">
                <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Target model profile">
                  {[
                    { id: 'claude', label: 'Claude XML', tool: 'claude-code' },
                    { id: 'codex', label: 'Codex Compact', tool: 'codex' },
                    { id: 'gemini', label: 'Gemini Structured', tool: 'gemini' },
                    { id: 'plain', label: 'Plain Markdown', tool: null },
                  ].map((opt) => {
                    const active = profile === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        aria-pressed={active}
                        onClick={() => setProfile(opt.id)}
                        className={`inline-flex h-9 items-center gap-2 rounded-full border border-border/70 px-3.5 text-[0.7812rem] font-bold transition-colors cursor-pointer ${
                          active
                            ? 'bg-primary-container text-on-primary-container '
                            : 'bg-surface-low text-foreground hover:bg-primary-container'
                        }`}
                      >
                        {opt.tool ? (
                          <ToolIcon tool={opt.tool} size={15} inverted={active} decorative />
                        ) : (
                          <FileText size={15} strokeWidth={2.1} aria-hidden="true" />
                        )}
                        <span>{opt.label}</span>
                      </button>
                    );
                  })}
                </div>
              </Field>
              <div className="flex flex-wrap items-end gap-3">
                <Field label="Focus query (optional)" className="flex-1 min-w-[220px] max-w-[22.5rem]">
                  <Input
                    type="text"
                    placeholder="e.g. stripe webhook retry"
                    value={focusQuery}
                    onChange={(e) => setFocusQuery(e.target.value)}
                  />
                </Field>
                <Button type="submit" variant="primary" size="md" disabled={compiling}>
                  {compiling ? 'Compiling...' : 'Compile brief'}
                </Button>
              </div>
            </form>

            {handoff && (
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2 text-[0.75rem] text-muted-foreground">
                  <span className="font-mono tabular-nums">
                    ~{handoff.estimatedTokens} tokens · epoch{' '}
                    {String(handoff.prefixEpochHash || '').slice(0, 12)}
                  </span>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => onCopy('handoff-out', handoff.rendered)}
                  >
                    {copiedId === 'handoff-out' ? (
                      <Check size={13} className="text-ok" aria-hidden="true" />
                    ) : (
                      <Copy size={13} aria-hidden="true" />
                    )}
                    <span>{copiedId === 'handoff-out' ? 'Copied' : 'Copy brief'}</span>
                  </Button>
                </div>
                <pre className="max-h-[420px] overflow-auto rounded-[12px] border border-border/60 bg-[#1e1f20] p-4 font-mono text-[0.75rem] text-[#e3e3e3] whitespace-pre-wrap break-words leading-relaxed">
                  {handoff.rendered}
                </pre>
              </div>
            )}
          </section>
        </TabsContent>

        {/* Dead-End Registry */}
        <TabsContent value="dead-ends">
          {deadEnds.length === 0 ? (
            <div className="py-10 text-[0.875rem] text-muted-foreground">
              No active dead ends recorded yet. Failed approaches saved via MCP or CLI appear here.
            </div>
          ) : (
            <div className="divide-y divide-rule border-y border-border/60">
              {deadEnds.map((de) => (
                <div key={`${de.id}-${de.title}`} className="py-4 space-y-1.5">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="flex items-start gap-2 min-w-0">
                      <AlertTriangle size={15} className="mt-0.5 shrink-0 text-bad" aria-hidden="true" />
                      <h3 className="text-[0.875rem] font-semibold text-ink leading-snug">
                        {de.title}
                      </h3>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <Badge variant="bad">{de.source === 'workstream' ? 'Workstream' : 'Dead end'}</Badge>
                      {de.drift === 'valid_green' && <Badge variant="ok">AST green</Badge>}
                      {de.drift === 'drifted_amber' && <Badge variant="accent">Drifted</Badge>}
                    </div>
                  </div>
                  <p className="pl-6 text-[0.8125rem] text-ink-2 whitespace-pre-wrap break-words">
                    {de.body}
                  </p>
                  <div className="pl-6 inline-flex flex-wrap items-center gap-1.5 font-mono text-[0.6875rem] text-muted-foreground">
                    <span>{de.repoId.replace(/^git:/, '')} · {de.branch}</span>
                    {de.harness && (
                      <span title={getToolMeta(de.harness).label} className="inline-flex items-center">
                        <ToolIcon tool={de.harness} size={13} decorative={false} />
                      </span>
                    )}
                    <span>· {timeAgo(de.createdAt)}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </TabsContent>

        {/* Plane 1 Constitution Inspector */}
        <TabsContent value="constitution" className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex items-center gap-2 text-[0.875rem] font-medium text-ink">
              <ShieldCheck size={16} className="text-ok" aria-hidden="true" />
              <span>Auto-promoted invariants ({invList.length} / {maxSlots} slots)</span>
            </div>
            <span className="text-[0.7812rem] text-muted-foreground">
              Requires T1 execution proof + multi-harness consensus + live green AST.
            </span>
          </div>

          {invList.length > 0 && (
            <div className="overflow-x-auto border-y border-border/60">
              <table className="w-full text-left border-collapse text-[0.8125rem]">
                <thead>
                  <tr className="border-b border-border/60 text-[0.75rem] font-medium text-muted-foreground">
                    <th className="py-2.5 pr-4">Invariant</th>
                    <th className="py-2.5 px-3">Trust</th>
                    <th className="py-2.5 px-3 text-right">Harnesses</th>
                    <th className="py-2.5 px-3 text-right">Confirms</th>
                    <th className="py-2.5 pl-3">AST</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-rule">
                  {invList.map((inv) => (
                    <tr key={inv.id}>
                      <td className="py-3 pr-4 font-medium text-ink">{inv.title}</td>
                      <td className="py-3 px-3">
                        <Badge variant={inv.trustTier === 't0_human_authoritative' ? 'accent' : 'ok'}>
                          {inv.trustTier === 't0_human_authoritative' ? 'T0' : 'T1'}
                        </Badge>
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-ink-2">
                        {inv.harnesses}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-ink-2">
                        {inv.confirmations}
                      </td>
                      <td className="py-3 pl-3 font-mono text-[0.75rem] text-muted-foreground">
                        {inv.drift}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {constitution?.markdown ? (
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[0.7812rem] font-medium text-muted-foreground">
                  Rendered <code className="font-mono">.vigill/constitution/auto_invariants.md</code>
                </span>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => onCopy('const-md', constitution.markdown)}
                >
                  {copiedId === 'const-md' ? <Check size={13} className="text-ok" /> : <Copy size={13} />}
                  <span>{copiedId === 'const-md' ? 'Copied' : 'Copy'}</span>
                </Button>
              </div>
              <pre className="rounded-[12px] border border-border/60 bg-[#1e1f20] p-4 font-mono text-[0.75rem] text-[#e3e3e3] overflow-x-auto whitespace-pre-wrap leading-relaxed">
                {constitution.markdown}
              </pre>
            </div>
          ) : (
            <div className="py-8 text-[0.8438rem] text-muted-foreground">
              No auto-promoted invariants in this workspace&apos;s constitution yet.
            </div>
          )}
        </TabsContent>
      </Tabs>
    </div>
  );
}
