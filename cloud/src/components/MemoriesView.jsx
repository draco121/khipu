import React, { useCallback, useEffect, useState } from 'react';
import {
  Check,
  Code2,
  Copy,
  GitBranch,
  Lock,
  Pin,
  RefreshCw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { Button } from './ui/Button.jsx';
import { Badge } from './ui/Badge.jsx';
import { Input, Select } from './ui/Input.jsx';
import { Tabs, TabsList, TabsTrigger } from './ui/Tabs.jsx';
import { ToolChip } from './ToolIcons.jsx';
import {
  forgetBridgeMemory,
  inspectBridgeMemory,
  pinBridgeMemory,
  searchBridgeMemories,
} from '../lib/bridge.js';
import { fullTimestamp, timeAgo } from '../lib/time.js';

const KIND_OPTIONS = [
  ['all', 'All kinds'],
  ['decision', 'Decision'],
  ['dead_end', 'Dead end'],
  ['fact', 'Fact'],
  ['procedure', 'Procedure'],
  ['preference', 'Preference'],
  ['workstream', 'Workstream'],
  ['episode', 'Episode'],
  ['rule', 'Invariant'],
];

function trustLabel(tier) {
  switch (tier) {
    case 't0_human_authoritative': return { label: 'T0', variant: 'accent' };
    case 't1_verified_execution': return { label: 'T1', variant: 'ok' };
    case 't2_agent_observation': return { label: 'T2', variant: 'default' };
    case 't3_untrusted_external': return { label: 'T3', variant: 'bad' };
    default: return { label: String(tier || '').slice(0, 2).toUpperCase(), variant: 'default' };
  }
}

function driftBadge(drift) {
  if (drift === 'valid_green') return { label: 'AST green', variant: 'ok' };
  if (drift === 'drifted_amber') return { label: 'AST drifted', variant: 'accent' };
  if (drift === 'orphaned_red') return { label: 'Orphaned', variant: 'bad' };
  return null;
}

export default function MemoriesView({
  bridgeConnected,
  onOpenBridge,
  onTriggerLocalSync,
  syncing,
  onNotice,
  onError,
  copiedId,
  onCopy,
}) {
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [temp, setTemp] = useState('all');
  const [kind, setKind] = useState('all');
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(false);

  const [selectedId, setSelectedId] = useState(null);
  const [detail, setDetail] = useState(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [confirmForget, setConfirmForget] = useState(false);
  const [mutating, setMutating] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedQuery(query), 250);
    return () => clearTimeout(t);
  }, [query]);

  const loadMemories = useCallback(async () => {
    if (!bridgeConnected) return;
    setLoading(true);
    try {
      const data = await searchBridgeMemories({
        q: debouncedQuery,
        kind,
        temp,
        limit: 80,
      });
      setItems(Array.isArray(data.items) ? data.items : []);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Could not search local memories.');
    } finally {
      setLoading(false);
    }
  }, [bridgeConnected, debouncedQuery, kind, temp, onError]);

  useEffect(() => {
    loadMemories();
  }, [loadMemories]);

  const loadDetail = useCallback(async (id) => {
    if (!id || !bridgeConnected) return;
    setSelectedId(id);
    setConfirmForget(false);
    setLoadingDetail(true);
    try {
      const data = await inspectBridgeMemory(id);
      setDetail(data);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Could not inspect memory.');
      setDetail(null);
    } finally {
      setLoadingDetail(false);
    }
  }, [bridgeConnected, onError]);

  async function handlePin() {
    if (!selectedId) return;
    setMutating(true);
    try {
      const res = await pinBridgeMemory(selectedId);
      onNotice(`Pinned memory to T0 (${res.newId}).`, 'ok');
      await loadMemories();
      await loadDetail(res.newId);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Could not pin memory.');
    } finally {
      setMutating(false);
    }
  }

  async function handleForget() {
    if (!selectedId) return;
    setMutating(true);
    try {
      await forgetBridgeMemory(selectedId);
      onNotice('Archived memory from active recall.', 'ok');
      setSelectedId(null);
      setDetail(null);
      setConfirmForget(false);
      await loadMemories();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Could not archive memory.');
    } finally {
      setMutating(false);
    }
  }

  if (!bridgeConnected) {
    return (
      <div className="mx-auto w-full max-w-[85rem] px-5 sm:px-8 py-7 space-y-6">
        <header className="border-b border-border/60 pb-5">
          <h1 className="text-[1.5rem] font-medium tracking-[-0.03em] text-foreground">Memories</h1>
          <p className="mt-1 text-[0.875rem] text-muted-foreground">
            Search Hot, Warm, and Cold local history, inspect AST anchors, and archive stale notes.
          </p>
        </header>

        <div className="rounded-[20px] border border-border/70 bg-surface-low p-6 sm:p-8 space-y-5">
          <p className="text-[0.875rem] text-muted-foreground leading-relaxed max-w-[62ch]">
            Your memory titles, decisions, and code anchors never leave your computer. Unlock the
            local companion bridge (<code className="font-mono text-[0.75rem]">127.0.0.1</code>) to
            search Hot, Warm, and Cold history, inspect AST anchors, pin invariants, or archive
            stale notes.
          </p>

          <div className="flex flex-wrap items-center gap-3">
            <Button variant="primary" size="md" onClick={onOpenBridge}>
              <Lock size={14} aria-hidden="true" />
              <span>Unlock local vault</span>
            </Button>
            <button
              type="button"
              onClick={() => onCopy('mem-ui', 'vigill ui')}
              className="inline-flex h-10 items-center gap-2 rounded-full border border-border/70 bg-surface px-4 font-mono text-[0.75rem] text-foreground hover:bg-surface-high transition-colors cursor-pointer"
            >
              <span>vigill ui</span>
              {copiedId === 'mem-ui' ? <Check size={13} className="text-ok" /> : <Copy size={13} className="text-muted-foreground" />}
            </button>
          </div>
        </div>
      </div>
    );
  }

  const cap = detail?.capsule;

  return (
    <div className="flex-1 flex flex-col bg-paper">
      <header className="border-b border-border/60 bg-background">
        <div className="mx-auto flex w-full max-w-[85rem] flex-wrap items-end justify-between gap-3 px-5 sm:px-8 py-5">
        <div>
          <h1 className="text-[1.5rem] font-medium tracking-[-0.03em] text-foreground">Memories</h1>
          <p className="mt-1 text-[0.875rem] text-muted-foreground">
            Search Hot, Warm, and Cold local history, inspect AST anchors, and archive stale notes.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="ghost" size="icon" onClick={loadMemories} aria-label="Refresh memories">
            <RefreshCw size={15} className={loading ? 'animate-spin' : ''} aria-hidden="true" />
          </Button>
          <Button
            variant="secondary"
            size="sm"
            disabled={syncing}
            onClick={async () => {
              await onTriggerLocalSync();
              await loadMemories();
            }}
          >
            <RefreshCw size={13} className={syncing ? 'animate-spin' : ''} aria-hidden="true" />
            <span>{syncing ? 'Syncing...' : 'Sync local'}</span>
          </Button>
        </div>
        </div>
      </header>

      <div className="border-b border-border/60 bg-paper-2/50">
        <div className="mx-auto flex w-full max-w-[85rem] flex-wrap items-center justify-between gap-3 px-5 sm:px-8 py-4">
        <div className="flex flex-wrap items-center gap-2.5 flex-1 min-w-[260px]">
          <div className="relative flex-1 max-w-[23.75rem]">
            <Search
              size={14}
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground"
              aria-hidden="true"
            />
            <Input
              type="search"
              aria-label="Search local memories"
              placeholder="Search topics, symbols, or dates (e.g. 'last month')"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className="h-9 pl-9 text-[0.8125rem]"
            />
          </div>

          <Select
            aria-label="Filter by kind"
            value={kind}
            onChange={(e) => setKind(e.target.value)}
            className="h-9 w-auto text-[0.8125rem]"
          >
            {KIND_OPTIONS.map(([val, label]) => (
              <option key={val} value={val}>{label}</option>
            ))}
          </Select>
        </div>

        <Tabs value={temp} onValueChange={setTemp}>
          <TabsList variant="pill">
            <TabsTrigger value="all" variant="pill">All</TabsTrigger>
            <TabsTrigger value="hot" variant="pill">Hot</TabsTrigger>
            <TabsTrigger value="warm" variant="pill">Warm</TabsTrigger>
            <TabsTrigger value="cold" variant="pill">Cold</TabsTrigger>
          </TabsList>
        </Tabs>
        </div>
      </div>

      <div className="mx-auto w-full max-w-[85rem] flex-1 grid grid-cols-1 xl:grid-cols-[minmax(0,1.25fr)_minmax(360px,0.9fr)] min-h-0">
        {/* List */}
        <div className="min-w-0 divide-y divide-rule border-b xl:border-b-0 xl:border-r border-border/60 overflow-y-auto">
          {loading && items.length === 0 ? (
            <div className="px-6 py-10 text-[0.875rem] text-muted-foreground">Searching local ledger...</div>
          ) : items.length === 0 ? (
            <div className="px-6 py-14 space-y-2">
              <h2 className="font-display text-[1rem] font-semibold text-ink">No matching memories</h2>
              <p className="text-[0.8438rem] text-muted-foreground">
                Try clearing filters or switching temperature to All.
              </p>
            </div>
          ) : (
            items.map((item) => {
              const active = selectedId === item.shortId;
              const t = trustLabel(item.trustTier);
              const d = driftBadge(item.drift);
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => loadDetail(item.shortId)}
                  className={`w-full text-left px-4 sm:px-6 py-3.5 transition-colors cursor-pointer space-y-1.5 ${
                    active ? 'bg-paper-3' : 'hover:bg-paper-2/60'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <span className="text-[0.8438rem] font-medium text-ink leading-snug">
                      {item.title}
                    </span>
                    <span className="font-mono text-[0.6875rem] text-muted-foreground shrink-0" title={fullTimestamp(item.createdAt)}>
                      {timeAgo(item.createdAt)}
                    </span>
                  </div>

                  {item.summary && (
                    <p className="text-[0.7812rem] text-muted-foreground line-clamp-1">{item.summary}</p>
                  )}

                  <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                    <Badge variant={item.kind === 'dead_end' ? 'bad' : item.kind === 'decision' ? 'accent' : 'default'}>
                      {item.kind.replace('_', ' ')}
                    </Badge>
                    <Badge variant={t.variant}>{t.label}</Badge>
                    {item.temperature === 'cold' && <Badge variant="default">Cold</Badge>}
                    {d && <Badge variant={d.variant}>{d.label}</Badge>}
                    <span className="ml-auto font-mono text-[0.6875rem] text-muted-foreground truncate max-w-[13.75rem]">
                      {item.repoId.replace(/^git:/, '')} · {item.branch}
                    </span>
                  </div>
                </button>
              );
            })
          )}
        </div>

        {/* Inspector */}
        <aside className="bg-paper-2/50 p-5 sm:p-6 overflow-y-auto space-y-5">
          {!selectedId ? (
            <div className="py-12 text-[0.8438rem] text-muted-foreground">
              Select a memory on the left to inspect its verbatim body, AST anchors, and lineage.
            </div>
          ) : loadingDetail ? (
            <div className="py-12 text-[0.8438rem] text-muted-foreground">Loading memory details...</div>
          ) : !cap ? (
            <div className="py-12 text-[0.8438rem] text-muted-foreground">Memory could not be loaded.</div>
          ) : (
            <>
              <div className="flex items-start justify-between gap-3">
                <div className="space-y-1.5 min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Badge variant={cap.kind === 'dead_end' ? 'bad' : 'accent'}>
                      {String(cap.kind || '').replace('_', ' ')}
                    </Badge>
                    <Badge variant={trustLabel(cap.trust_tier).variant}>
                      {String(cap.trust_tier || '').replace(/_/g, ' ')}
                    </Badge>
                    <span className="font-mono text-[0.6875rem] text-muted-foreground">{selectedId}</span>
                  </div>
                  <h2 className="font-display text-[1.125rem] font-bold text-ink leading-snug">
                    {cap.title}
                  </h2>
                </div>
                <button
                  type="button"
                  aria-label="Close inspector"
                  onClick={() => {
                    setSelectedId(null);
                    setDetail(null);
                  }}
                  className="text-muted-foreground hover:text-ink cursor-pointer"
                >
                  <X size={16} aria-hidden="true" />
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {cap.trust_tier !== 't0_human_authoritative' && !cap.archived_reason && (
                  <Button variant="secondary" size="sm" disabled={mutating} onClick={handlePin}>
                    <Pin size={13} aria-hidden="true" />
                    <span>Pin to T0</span>
                  </Button>
                )}
                {!cap.archived_reason && !confirmForget && (
                  <Button variant="danger" size="sm" onClick={() => setConfirmForget(true)}>
                    <Trash2 size={13} aria-hidden="true" />
                    <span>Forget</span>
                  </Button>
                )}
                {confirmForget && (
                  <>
                    <Button variant="danger" size="sm" disabled={mutating} onClick={handleForget}>
                      Confirm archive
                    </Button>
                    <Button variant="ghost" size="sm" onClick={() => setConfirmForget(false)}>
                      Cancel
                    </Button>
                  </>
                )}
              </div>

              <div className="rounded-[14px] border border-border/70 bg-surface p-4 text-foreground">
                <pre className="font-mono text-[0.75rem] whitespace-pre-wrap break-words leading-relaxed">
                  {cap.body || '(no body)'}
                </pre>
              </div>

              <dl className="divide-y divide-rule border-y border-border/60 text-[0.7812rem]">
                <div className="flex justify-between gap-4 py-2">
                  <dt className="text-muted-foreground">Repository</dt>
                  <dd className="font-mono text-ink text-right break-all">{cap.repo_id}</dd>
                </div>
                <div className="flex justify-between gap-4 py-2">
                  <dt className="text-muted-foreground">Branch</dt>
                  <dd className="font-mono text-cool">{cap.branch}</dd>
                </div>
                <div className="flex justify-between gap-4 py-2">
                  <dt className="text-muted-foreground">AST status</dt>
                  <dd className="font-mono text-ink">{detail?.drift || 'unanchored'}</dd>
                </div>
                {(cap.provenance?.harness || cap.harness) && (
                  <div className="flex items-center justify-between gap-4 py-2">
                    <dt className="text-muted-foreground">Source tool</dt>
                    <dd>
                      <ToolChip tool={cap.provenance?.harness || cap.harness} showLabel size={13} />
                    </dd>
                  </div>
                )}
                <div className="flex justify-between gap-4 py-2">
                  <dt className="text-muted-foreground">Created</dt>
                  <dd className="font-mono text-muted-foreground">{fullTimestamp(cap.created_at)}</dd>
                </div>
                {cap.archived_reason && (
                  <div className="flex justify-between gap-4 py-2">
                    <dt className="text-muted-foreground">Archived reason</dt>
                    <dd className="font-mono text-bad-text">{cap.archived_reason}</dd>
                  </div>
                )}
              </dl>

              {cap.anchors?.length > 0 && (
                <div className="space-y-2">
                  <h3 className="inline-flex items-center gap-1.5 text-[0.75rem] font-semibold text-ink">
                    <Code2 size={13} strokeWidth={2.1} aria-hidden="true" />
                    <span>Code anchors</span>
                  </h3>
                  <ul className="divide-y divide-rule border-y border-border/60 text-[0.75rem] font-mono">
                    {cap.anchors.map((a, i) => (
                      <li key={i} className="py-2 text-cool break-all">
                        {a.file_path}
                        {a.symbol_fqn || a.symbol_name ? (
                          <span className="text-ink"> :: {a.symbol_fqn || a.symbol_name}</span>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {(detail?.predecessors?.length > 0 || detail?.successors?.length > 0) && (
                <div className="space-y-3">
                  <h3 className="inline-flex items-center gap-1.5 text-[0.75rem] font-semibold text-ink">
                    <GitBranch size={13} strokeWidth={2.1} aria-hidden="true" />
                    <span>Causal lineage</span>
                  </h3>
                  {detail.predecessors?.length > 0 && (
                    <div className="space-y-1">
                      <div className="text-[0.6875rem] text-muted-foreground">Predecessors</div>
                      {detail.predecessors.map((n) => (
                        <button
                          key={n.id}
                          type="button"
                          onClick={() => loadDetail(n.id)}
                          className="block w-full text-left rounded-[12px] border border-border/60 bg-surface-low px-3 py-2 text-[0.75rem] font-medium hover:bg-primary-container transition-colors cursor-pointer"
                        >
                          <span className="font-mono text-cool mr-2">{n.id}</span>
                          <span className="text-ink">{n.title}</span>
                        </button>
                      ))}
                    </div>
                  )}
                  {detail.successors?.length > 0 && (
                    <div className="space-y-1">
                      <div className="text-[0.6875rem] text-muted-foreground">Successors</div>
                      {detail.successors.map((n) => (
                        <button
                          key={n.id}
                          type="button"
                          onClick={() => loadDetail(n.id)}
                          className="block w-full text-left rounded-[12px] border border-border/60 bg-surface-low px-3 py-2 text-[0.75rem] font-medium hover:bg-primary-container transition-colors cursor-pointer"
                        >
                          <span className="font-mono text-cool mr-2">{n.id}</span>
                          <span className="text-ink">{n.title}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </aside>
      </div>
    </div>
  );
}
