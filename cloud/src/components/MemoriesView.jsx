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
      <div className="px-4 sm:px-6 py-14 max-w-[540px] space-y-5">
        <div className="space-y-2">
          <h1 className="font-display text-[24px] font-semibold text-ink">Memories</h1>
          <p className="text-[14px] text-muted leading-relaxed">
            Your memory titles, decisions, and code anchors never leave your computer. Unlock the
            local companion bridge (<code className="font-mono text-[12px]">127.0.0.1</code>) to
            search Hot, Warm, and Cold history, inspect AST anchors, pin invariants, or archive
            stale notes.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <Button variant="primary" size="md" onClick={onOpenBridge}>
            <Lock size={14} aria-hidden="true" />
            <span>Unlock local vault</span>
          </Button>
          <button
            type="button"
            onClick={() => onCopy('mem-ui', 'vigill ui')}
            className="inline-flex h-10 items-center gap-2 rounded-[2px] border-2 border-[#0d0d0d] bg-bay px-3.5 font-mono text-[12px] text-bay-ink hover:border-bay-muted cursor-pointer"
          >
            <span>vigill ui</span>
            {copiedId === 'mem-ui' ? <Check size={13} className="text-ok-bay" /> : <Copy size={13} className="text-bay-ink-2" />}
          </button>
        </div>
      </div>
    );
  }

  const cap = detail?.capsule;

  return (
    <div className="flex-1 flex flex-col bg-paper">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-rule px-4 sm:px-6 py-3.5 bg-paper">
        <div>
          <h1 className="font-display text-[20px] font-bold text-ink">Memories</h1>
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
      </header>

      <div className="px-4 sm:px-6 py-4 border-b border-rule bg-paper-2/50 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5 flex-1 min-w-[260px]">
          <div className="relative flex-1 max-w-[380px]">
            <Search
              size={14}
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted"
              aria-hidden="true"
            />
            <Input
              type="search"
              aria-label="Search local memories"
              placeholder="Search topics, symbols, or dates (e.g. 'last month')"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className="h-9 pl-9 text-[13px]"
            />
          </div>

          <Select
            aria-label="Filter by kind"
            value={kind}
            onChange={(e) => setKind(e.target.value)}
            className="h-9 w-auto text-[13px]"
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

      <div className="flex-1 grid grid-cols-1 xl:grid-cols-[minmax(0,1.25fr)_minmax(360px,0.9fr)] min-h-0">
        {/* List */}
        <div className="min-w-0 divide-y divide-rule border-b xl:border-b-0 xl:border-r border-rule overflow-y-auto">
          {loading && items.length === 0 ? (
            <div className="px-6 py-10 text-[14px] text-muted">Searching local ledger...</div>
          ) : items.length === 0 ? (
            <div className="px-6 py-14 space-y-2">
              <h2 className="font-display text-[16px] font-semibold text-ink">No matching memories</h2>
              <p className="text-[13.5px] text-muted">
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
                    <span className="text-[13.5px] font-medium text-ink leading-snug">
                      {item.title}
                    </span>
                    <span className="font-mono text-[11px] text-muted shrink-0" title={fullTimestamp(item.createdAt)}>
                      {timeAgo(item.createdAt)}
                    </span>
                  </div>

                  {item.summary && (
                    <p className="text-[12.5px] text-muted line-clamp-1">{item.summary}</p>
                  )}

                  <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                    <Badge variant={item.kind === 'dead_end' ? 'bad' : item.kind === 'decision' ? 'accent' : 'default'}>
                      {item.kind.replace('_', ' ')}
                    </Badge>
                    <Badge variant={t.variant}>{t.label}</Badge>
                    {item.temperature === 'cold' && <Badge variant="default">Cold</Badge>}
                    {d && <Badge variant={d.variant}>{d.label}</Badge>}
                    <span className="ml-auto font-mono text-[11px] text-muted truncate max-w-[220px]">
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
            <div className="py-12 text-[13.5px] text-muted">
              Select a memory on the left to inspect its verbatim body, AST anchors, and lineage.
            </div>
          ) : loadingDetail ? (
            <div className="py-12 text-[13.5px] text-muted">Loading memory details...</div>
          ) : !cap ? (
            <div className="py-12 text-[13.5px] text-muted">Memory could not be loaded.</div>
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
                    <span className="font-mono text-[11px] text-muted">{selectedId}</span>
                  </div>
                  <h2 className="font-display text-[18px] font-bold text-ink leading-snug">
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
                  className="text-muted hover:text-ink cursor-pointer"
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

              <div className="rounded-[2px] border-2 border-[#0d0d0d] bg-[#111111] shadow-[4px_4px_0_#0d0d0d] p-4 text-[#f4f1ea]">
                <pre className="font-mono text-[12px] whitespace-pre-wrap break-words leading-relaxed">
                  {cap.body || '(no body)'}
                </pre>
              </div>

              <dl className="divide-y divide-rule border-y border-rule text-[12.5px]">
                <div className="flex justify-between gap-4 py-2">
                  <dt className="text-muted">Repository</dt>
                  <dd className="font-mono text-ink text-right break-all">{cap.repo_id}</dd>
                </div>
                <div className="flex justify-between gap-4 py-2">
                  <dt className="text-muted">Branch</dt>
                  <dd className="font-mono text-cool">{cap.branch}</dd>
                </div>
                <div className="flex justify-between gap-4 py-2">
                  <dt className="text-muted">AST status</dt>
                  <dd className="font-mono text-ink">{detail?.drift || 'unanchored'}</dd>
                </div>
                {(cap.provenance?.harness || cap.harness) && (
                  <div className="flex items-center justify-between gap-4 py-2">
                    <dt className="text-muted">Source tool</dt>
                    <dd>
                      <ToolChip tool={cap.provenance?.harness || cap.harness} showLabel size={13} />
                    </dd>
                  </div>
                )}
                <div className="flex justify-between gap-4 py-2">
                  <dt className="text-muted">Created</dt>
                  <dd className="font-mono text-muted">{fullTimestamp(cap.created_at)}</dd>
                </div>
                {cap.archived_reason && (
                  <div className="flex justify-between gap-4 py-2">
                    <dt className="text-muted">Archived reason</dt>
                    <dd className="font-mono text-bad-text">{cap.archived_reason}</dd>
                  </div>
                )}
              </dl>

              {cap.anchors?.length > 0 && (
                <div className="space-y-2">
                  <h3 className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-ink">
                    <Code2 size={13} strokeWidth={2.1} aria-hidden="true" />
                    <span>Code anchors</span>
                  </h3>
                  <ul className="divide-y divide-rule border-y border-rule text-[12px] font-mono">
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
                  <h3 className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-ink">
                    <GitBranch size={13} strokeWidth={2.1} aria-hidden="true" />
                    <span>Causal lineage</span>
                  </h3>
                  {detail.predecessors?.length > 0 && (
                    <div className="space-y-1">
                      <div className="text-[11px] text-muted">Predecessors</div>
                      {detail.predecessors.map((n) => (
                        <button
                          key={n.id}
                          type="button"
                          onClick={() => loadDetail(n.id)}
                          className="block w-full text-left rounded-[2px] border-2 border-[#0d0d0d] bg-white px-3 py-2 text-[12px] font-medium hover:bg-[#ffd600] shadow-[2px_2px_0_#0d0d0d] transition-colors cursor-pointer"
                        >
                          <span className="font-mono text-cool mr-2">{n.id}</span>
                          <span className="text-ink">{n.title}</span>
                        </button>
                      ))}
                    </div>
                  )}
                  {detail.successors?.length > 0 && (
                    <div className="space-y-1">
                      <div className="text-[11px] text-muted">Successors</div>
                      {detail.successors.map((n) => (
                        <button
                          key={n.id}
                          type="button"
                          onClick={() => loadDetail(n.id)}
                          className="block w-full text-left rounded-[2px] border-2 border-[#0d0d0d] bg-white px-3 py-2 text-[12px] font-medium hover:bg-[#ffd600] shadow-[2px_2px_0_#0d0d0d] transition-colors cursor-pointer"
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
