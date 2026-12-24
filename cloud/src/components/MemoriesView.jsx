import React, { useCallback, useEffect, useRef, useState } from 'react';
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
import { DropdownSelect } from './ui/DropdownSelect.jsx';
import { Input } from './ui/Input.jsx';
import { Sheet, SheetContent } from './ui/Sheet.jsx';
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

const KIND_SELECT_OPTIONS = KIND_OPTIONS.map(([value, label]) => ({ value, label }));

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

  const [isNarrow, setIsNarrow] = useState(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(max-width: 1023px)').matches
      : false
  );
  const [filterBarHeight, setFilterBarHeight] = useState(68);
  const filterBarRef = useRef(null);
  const inspectorRef = useRef(null);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return undefined;
    const mq = window.matchMedia('(max-width: 1023px)');
    const onChange = (e) => setIsNarrow(e.matches);
    setIsNarrow(mq.matches);
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', onChange);
      return () => mq.removeEventListener('change', onChange);
    }
    return undefined;
  }, []);

  useEffect(() => {
    const el = filterBarRef.current;
    if (!el) return undefined;
    const measure = () => {
      const h = el.offsetHeight;
      if (h > 0) setFilterBarHeight(h);
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [bridgeConnected]);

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
    inspectorRef.current?.scrollTo?.({ top: 0, behavior: 'smooth' });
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

  const inspectorBody = !selectedId ? (
    <div className="rounded-[16px] border border-border/60 bg-surface-low p-6 text-[0.8438rem] text-muted-foreground">
      Select a memory on the left to inspect its verbatim body, AST anchors, and lineage.
    </div>
  ) : loadingDetail ? (
    <div className="py-10 text-[0.8438rem] text-muted-foreground">Loading memory details...</div>
  ) : !cap ? (
    <div className="py-10 text-[0.8438rem] text-muted-foreground">Memory could not be loaded.</div>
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
          <h2 className="text-[1.125rem] font-medium tracking-[-0.02em] text-foreground leading-snug">
            {cap.title}
          </h2>
        </div>
        {!isNarrow && (
          <button
            type="button"
            aria-label="Close inspector"
            onClick={() => {
              setSelectedId(null);
              setDetail(null);
            }}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-surface hover:text-foreground transition-colors cursor-pointer"
          >
            <X size={16} aria-hidden="true" />
          </button>
        )}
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

      <dl className="rounded-[14px] border border-border/60 bg-surface-low divide-y divide-border/60 px-3.5 text-[0.7812rem]">
        <div className="flex justify-between gap-4 py-2.5">
          <dt className="text-muted-foreground">Repository</dt>
          <dd className="font-mono text-foreground text-right break-all">{cap.repo_id}</dd>
        </div>
        <div className="flex justify-between gap-4 py-2.5">
          <dt className="text-muted-foreground">Branch</dt>
          <dd className="font-mono text-primary">{cap.branch}</dd>
        </div>
        <div className="flex justify-between gap-4 py-2.5">
          <dt className="text-muted-foreground">AST status</dt>
          <dd className="font-mono text-foreground">{detail?.drift || 'unanchored'}</dd>
        </div>
        {(cap.provenance?.harness || cap.harness) && (
          <div className="flex items-center justify-between gap-4 py-2.5">
            <dt className="text-muted-foreground">Source tool</dt>
            <dd>
              <ToolChip tool={cap.provenance?.harness || cap.harness} showLabel size={13} />
            </dd>
          </div>
        )}
        <div className="flex justify-between gap-4 py-2.5">
          <dt className="text-muted-foreground">Created</dt>
          <dd className="font-mono text-muted-foreground">{fullTimestamp(cap.created_at)}</dd>
        </div>
        {cap.archived_reason && (
          <div className="flex justify-between gap-4 py-2.5">
            <dt className="text-muted-foreground">Archived reason</dt>
            <dd className="font-mono text-destructive">{cap.archived_reason}</dd>
          </div>
        )}
      </dl>

      {cap.anchors?.length > 0 && (
        <div className="space-y-2">
          <h3 className="inline-flex items-center gap-1.5 text-[0.7812rem] font-medium text-foreground">
            <Code2 size={13} strokeWidth={2} aria-hidden="true" />
            <span>Code anchors</span>
          </h3>
          <ul className="rounded-[14px] border border-border/60 bg-surface-low divide-y divide-border/60 px-3.5 text-[0.75rem] font-mono">
            {cap.anchors.map((a, i) => (
              <li key={i} className="py-2.5 text-primary break-all">
                {a.file_path}
                {a.symbol_fqn || a.symbol_name ? (
                  <span className="text-foreground"> :: {a.symbol_fqn || a.symbol_name}</span>
                ) : null}
              </li>
            ))}
          </ul>
        </div>
      )}

      {(detail?.predecessors?.length > 0 || detail?.successors?.length > 0) && (
        <div className="space-y-3">
          <h3 className="inline-flex items-center gap-1.5 text-[0.7812rem] font-medium text-foreground">
            <GitBranch size={13} strokeWidth={2} aria-hidden="true" />
            <span>Causal lineage</span>
          </h3>
          {detail.predecessors?.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-[0.6875rem] text-muted-foreground">Predecessors</div>
              {detail.predecessors.map((n) => (
                <button
                  key={n.id}
                  type="button"
                  onClick={() => loadDetail(n.id)}
                  className="block w-full text-left rounded-[12px] border border-border/60 bg-surface-low px-3 py-2 text-[0.75rem] font-medium hover:bg-primary-container transition-colors cursor-pointer"
                >
                  <span className="font-mono text-primary mr-2">{n.id}</span>
                  <span className="text-foreground">{n.title}</span>
                </button>
              ))}
            </div>
          )}
          {detail.successors?.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-[0.6875rem] text-muted-foreground">Successors</div>
              {detail.successors.map((n) => (
                <button
                  key={n.id}
                  type="button"
                  onClick={() => loadDetail(n.id)}
                  className="block w-full text-left rounded-[12px] border border-border/60 bg-surface-low px-3 py-2 text-[0.75rem] font-medium hover:bg-primary-container transition-colors cursor-pointer"
                >
                  <span className="font-mono text-primary mr-2">{n.id}</span>
                  <span className="text-foreground">{n.title}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </>
  );

  return (
    <div className="flex-1 flex flex-col bg-background">
      <header className="border-b border-border/60 bg-background">
        <div className="mx-auto flex w-full max-w-[85rem] flex-wrap items-end justify-between gap-3 px-5 sm:px-8 py-5">
          <div>
            <h1 className="text-[1.5rem] font-medium tracking-[-0.03em] text-foreground">Memories</h1>
            <p className="mt-1 text-[0.875rem] text-muted-foreground">
              Search Hot, Warm, and Cold local history, inspect AST anchors, and archive stale notes.
            </p>
          </div>
          <Button
            variant="secondary"
            size="sm"
            disabled={syncing || loading}
            onClick={async () => {
              if (onTriggerLocalSync) await onTriggerLocalSync();
              await loadMemories();
            }}
          >
            <RefreshCw size={14} className={syncing || loading ? 'animate-spin' : ''} aria-hidden="true" />
            <span>{syncing ? 'Syncing...' : loading ? 'Refreshing...' : 'Sync & refresh'}</span>
          </Button>
        </div>
      </header>

      <div
        ref={filterBarRef}
        className="sticky top-14 lg:top-0 z-20 border-b border-border/60 bg-background/92 backdrop-blur-xl"
      >
        <div className="mx-auto flex w-full max-w-[85rem] flex-wrap items-center justify-between gap-3 px-5 sm:px-8 py-3.5">
          <div className="flex flex-wrap items-center gap-2.5 flex-1 min-w-[260px]">
            <div className="relative flex-1 min-w-[180px] max-w-[23.75rem]">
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
                className="h-9 rounded-full pl-9 text-[0.8125rem]"
              />
            </div>

            <DropdownSelect
              ariaLabel="Filter by kind"
              value={kind}
              onChange={setKind}
              options={KIND_SELECT_OPTIONS}
              triggerClassName="min-w-[8.75rem]"
            />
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

      <div className="mx-auto w-full max-w-[85rem] flex-1 grid grid-cols-1 lg:grid-cols-[minmax(0,1.2fr)_minmax(360px,0.95fr)] items-start">
        {/* Memory list */}
        <div className="min-w-0 p-4 sm:px-8 sm:py-5 space-y-2.5 lg:border-r lg:border-border/60">
          {loading && items.length === 0 ? (
            <div className="py-10 text-[0.875rem] text-muted-foreground">Searching local ledger...</div>
          ) : items.length === 0 ? (
            <div className="rounded-[16px] border border-border/60 bg-surface-low p-6 space-y-2">
              <h2 className="text-[1rem] font-medium text-foreground">No matching memories</h2>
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
                  aria-pressed={active}
                  onClick={() => loadDetail(item.shortId)}
                  className={`w-full text-left rounded-[14px] border px-4 py-3.5 transition-colors cursor-pointer space-y-1.5 ${
                    active
                      ? 'border-primary/40 bg-primary-container/45'
                      : 'border-border/60 bg-surface-low hover:bg-surface'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <span className="text-[0.875rem] font-medium text-foreground leading-snug">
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

        {/* Viewport-pinned desktop inspector */}
        {!isNarrow && (
          <aside
            ref={inspectorRef}
            aria-label="Memory details"
            className="hidden lg:block lg:sticky lg:overflow-y-auto p-5 sm:p-6 space-y-5"
            style={{
              top: `${filterBarHeight}px`,
              maxHeight: `calc(100vh - ${filterBarHeight}px)`,
            }}
          >
            {inspectorBody}
          </aside>
        )}
      </div>

      {/* Narrow viewport slide-over inspector */}
      {isNarrow && (
        <Sheet
          open={Boolean(selectedId)}
          onOpenChange={(open) => {
            if (!open) {
              setSelectedId(null);
              setDetail(null);
            }
          }}
        >
          <SheetContent side="right" title={cap?.title || 'Memory details'} className="space-y-5">
            {inspectorBody}
          </SheetContent>
        </Sheet>
      )}
    </div>
  );
}
