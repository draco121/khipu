import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Copy,
  FileText,
  Folder,
  Link2,
  Lock,
  Pin,
  PinOff,
  RefreshCw,
  Search,
  Tag,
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

const FOLDER_OPTIONS = [
  ['all', 'All folders'],
  ['decision', 'Decisions'],
  ['dead-end', 'Dead ends'],
  ['fact', 'Facts'],
  ['preference', 'Preferences'],
  ['procedure', 'Procedures'],
  ['milestone', 'Milestones'],
  ['inbox', 'Inbox'],
];

const FOLDER_SELECT_OPTIONS = FOLDER_OPTIONS.map(([value, label]) => ({ value, label }));

function kindBadgeVariant(kind) {
  if (kind === 'dead-end' || kind === 'dead_end') return 'bad';
  if (kind === 'decision') return 'accent';
  if (kind === 'milestone') return 'ok';
  return 'default';
}

function formatKind(kind) {
  return String(kind || 'fact').replace(/[-_]/g, ' ');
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
  const [status, setStatus] = useState('active');
  const [kind, setKind] = useState('all');
  const [label, setLabel] = useState('all');
  const [items, setItems] = useState([]);
  const [availableLabels, setAvailableLabels] = useState([]);
  const [folderCounts, setFolderCounts] = useState({});
  const [archiveCount, setArchiveCount] = useState(0);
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
  }, [bridgeConnected, availableLabels.length]);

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
        label,
        status,
        limit: 100,
      });
      setItems(Array.isArray(data.items) ? data.items : []);
      if (Array.isArray(data.labels)) setAvailableLabels(data.labels);
      if (data.folderCounts && typeof data.folderCounts === 'object') {
        setFolderCounts(data.folderCounts);
      }
      if (Number.isFinite(Number(data.archiveCount))) {
        setArchiveCount(Number(data.archiveCount));
      }
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Could not search local brain notes.');
    } finally {
      setLoading(false);
    }
  }, [bridgeConnected, debouncedQuery, kind, label, status, onError]);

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
      onError(err instanceof Error ? err.message : 'Could not open brain note.');
      setDetail(null);
    } finally {
      setLoadingDetail(false);
    }
  }, [bridgeConnected, onError]);

  async function handlePinToggle() {
    if (!selectedId) return;
    setMutating(true);
    try {
      const res = await pinBridgeMemory(selectedId);
      onNotice(res.pinned ? 'Pinned note (protected from Dream and cooling).' : 'Unpinned note.', 'ok');
      await loadMemories();
      await loadDetail(res.newId || selectedId);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Could not update pin status.');
    } finally {
      setMutating(false);
    }
  }

  async function handleForget() {
    if (!selectedId) return;
    setMutating(true);
    try {
      await forgetBridgeMemory(selectedId);
      onNotice('Moved note to archive/.', 'ok');
      setSelectedId(null);
      setDetail(null);
      setConfirmForget(false);
      await loadMemories();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Could not archive note.');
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
            Browse your atomic Markdown + YAML file brain (<code className="font-mono text-[0.75rem]">~/.vigill/brain/</code>) by folder, label, links, and archive.
          </p>
        </header>

        <div className="rounded-card border border-border/70 bg-surface-low p-6 sm:p-8 space-y-5">
          <p className="text-[0.875rem] text-muted-foreground leading-relaxed max-w-[62ch]">
            Your note titles, Markdown bodies, and content labels never leave your computer in plaintext.
            Unlock the local companion bridge (<code className="font-mono text-[0.75rem]">127.0.0.1</code>) to
            browse folders, inspect 1-hop links and backlinks, pin decisions, or archive stale notes.
          </p>

          <div className="flex flex-wrap items-center gap-3">
            <Button variant="primary" size="md" onClick={onOpenBridge}>
              <Lock size={14} aria-hidden="true" />
              <span>Unlock local brain</span>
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

  const note = detail?.note;
  const relPath = detail?.relPath || note?.relPath || '';
  const linkedNeighbors = Array.isArray(detail?.linkedNeighbors) ? detail.linkedNeighbors : [];
  const backlinks = Array.isArray(detail?.backlinks) ? detail.backlinks : [];
  const isArchived = note && note.status !== 'active';

  const inspectorBody = !selectedId ? (
    <div className="rounded-inner border border-border/60 bg-surface-low p-6 text-[0.8438rem] text-muted-foreground">
      Select a note on the left to read its verbatim Markdown body, origin metadata, and 1-hop links.
    </div>
  ) : loadingDetail ? (
    <div className="py-10 text-[0.8438rem] text-muted-foreground">Opening note...</div>
  ) : !note ? (
    <div className="py-10 text-[0.8438rem] text-muted-foreground">Note could not be loaded.</div>
  ) : (
    <>
      <div className="flex items-start justify-between gap-3">
        <div className="space-y-1.5 min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge variant={kindBadgeVariant(note.kind)}>{formatKind(note.kind)}</Badge>
            {note.pinned && <Badge variant="accent">Pinned</Badge>}
            {isArchived && <Badge variant="default">{note.status}</Badge>}
            <span className="font-mono text-[0.6875rem] text-muted-foreground break-all">{note.id}</span>
          </div>
          <h2 className="text-[1.125rem] font-medium tracking-[-0.02em] text-foreground leading-snug">
            {note.title}
          </h2>
          {relPath && (
            <div className="inline-flex items-center gap-1.5 font-mono text-[0.7188rem] text-muted-foreground">
              <FileText size={12} aria-hidden="true" />
              <span className="break-all">~/.vigill/brain/{relPath}</span>
            </div>
          )}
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
        {!isArchived && (
          <Button variant="secondary" size="sm" disabled={mutating} onClick={handlePinToggle}>
            {note.pinned ? <PinOff size={13} aria-hidden="true" /> : <Pin size={13} aria-hidden="true" />}
            <span>{note.pinned ? 'Unpin' : 'Pin note'}</span>
          </Button>
        )}
        {!isArchived && !confirmForget && (
          <Button variant="danger" size="sm" onClick={() => setConfirmForget(true)}>
            <Trash2 size={13} aria-hidden="true" />
            <span>Archive</span>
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

      <div className="rounded-inner border border-border/70 bg-surface p-4 text-foreground">
        <pre className="font-mono text-[0.75rem] whitespace-pre-wrap break-words leading-relaxed">
          {note.body || '(empty note body)'}
        </pre>
      </div>

      {Array.isArray(note.labels) && note.labels.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          {note.labels.map((lbl) => (
            <button
              key={lbl}
              type="button"
              onClick={() => setLabel(lbl === label ? 'all' : lbl)}
              className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 font-mono text-[0.7188rem] transition-colors cursor-pointer ${
                lbl === label
                  ? 'border-primary/40 bg-primary-container text-on-primary-container'
                  : 'border-border/70 bg-surface-low text-muted-foreground hover:text-foreground'
              }`}
            >
              <Tag size={10} aria-hidden="true" />
              <span>{lbl}</span>
            </button>
          ))}
        </div>
      )}

      <dl className="rounded-inner border border-border/60 bg-surface-low divide-y divide-border/60 px-3.5 text-[0.7812rem]">
        <div className="flex justify-between gap-4 py-2.5">
          <dt className="text-muted-foreground">Folder</dt>
          <dd className="inline-flex items-center gap-1.5 font-mono text-foreground">
            <Folder size={12} className="text-primary" aria-hidden="true" />
            <span>{formatKind(note.kind)}</span>
          </dd>
        </div>
        {note.origin?.tool && (
          <div className="flex items-center justify-between gap-4 py-2.5">
            <dt className="text-muted-foreground">Origin tool</dt>
            <dd>
              <ToolChip tool={note.origin.tool} showLabel size={13} />
            </dd>
          </div>
        )}
        {note.origin?.projectHint && (
          <div className="flex justify-between gap-4 py-2.5">
            <dt className="text-muted-foreground">Project hint</dt>
            <dd className="font-mono text-primary">{note.origin.projectHint}</dd>
          </div>
        )}
        {note.origin?.branchHint && (
          <div className="flex justify-between gap-4 py-2.5">
            <dt className="text-muted-foreground">Branch hint</dt>
            <dd className="font-mono text-foreground">{note.origin.branchHint}</dd>
          </div>
        )}
        {note.origin?.device && (
          <div className="flex justify-between gap-4 py-2.5">
            <dt className="text-muted-foreground">Origin device</dt>
            <dd className="font-mono text-foreground">{note.origin.device}</dd>
          </div>
        )}
        <div className="flex justify-between gap-4 py-2.5">
          <dt className="text-muted-foreground">Reads</dt>
          <dd className="font-mono text-foreground tabular-nums">{Number(note.accessCount || 0)}</dd>
        </div>
        <div className="flex justify-between gap-4 py-2.5">
          <dt className="text-muted-foreground">Updated</dt>
          <dd className="font-mono text-muted-foreground tabular-nums">{fullTimestamp(note.updatedAt)}</dd>
        </div>
      </dl>

      {(linkedNeighbors.length > 0 || backlinks.length > 0) && (
        <div className="space-y-3">
          <h3 className="inline-flex items-center gap-1.5 text-[0.7812rem] font-medium text-foreground">
            <Link2 size={13} strokeWidth={2} aria-hidden="true" />
            <span>Connections (1-hop)</span>
          </h3>
          {linkedNeighbors.length > 0 && (
            <div className="space-y-1.5">
              <div className="inline-flex items-center gap-1 text-[0.6875rem] text-muted-foreground">
                <ArrowRight size={11} aria-hidden="true" />
                <span>Links</span>
              </div>
              {linkedNeighbors.map((n) => (
                <button
                  key={n.id}
                  type="button"
                  onClick={() => loadDetail(n.id)}
                  className="block w-full text-left rounded-control border border-border/60 bg-surface-low px-3 py-2 text-[0.75rem] font-medium hover:bg-primary-container transition-colors cursor-pointer"
                >
                  <span className="font-mono text-primary mr-2">{n.kind}</span>
                  <span className="text-foreground">{n.title}</span>
                </button>
              ))}
            </div>
          )}
          {backlinks.length > 0 && (
            <div className="space-y-1.5">
              <div className="inline-flex items-center gap-1 text-[0.6875rem] text-muted-foreground">
                <ArrowLeft size={11} aria-hidden="true" />
                <span>Backlinks</span>
              </div>
              {backlinks.map((n) => (
                <button
                  key={n.id}
                  type="button"
                  onClick={() => loadDetail(n.id)}
                  className="block w-full text-left rounded-control border border-border/60 bg-surface-low px-3 py-2 text-[0.75rem] font-medium hover:bg-primary-container transition-colors cursor-pointer"
                >
                  <span className="font-mono text-primary mr-2">{n.kind}</span>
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
        <div className="mx-auto flex w-full max-w-[85rem] flex-wrap items-end justify-between gap-3 px-5 sm:px-8 pt-7 pb-5">
          <div>
            <h1 className="text-[1.5rem] font-medium tracking-[-0.03em] text-foreground">Memories</h1>
            <p className="mt-1 text-[0.875rem] text-muted-foreground">
              Atomic Markdown + YAML notes from <code className="font-mono text-[0.75rem]">~/.vigill/brain/</code>, organized by role folder and content label.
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
        <div className="mx-auto w-full max-w-[85rem] px-5 sm:px-8 py-3.5 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5 flex-1 min-w-[260px]">
              <div className="relative flex-1 min-w-[180px] max-w-[23.75rem]">
                <Search
                  size={14}
                  className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground"
                  aria-hidden="true"
                />
                <Input
                  type="search"
                  aria-label="Search brain notes"
                  placeholder="Search titles, Markdown, or labels..."
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  className="h-9 rounded-full pl-9 text-[0.8125rem]"
                />
              </div>

              <DropdownSelect
                ariaLabel="Filter by folder"
                value={kind}
                onChange={setKind}
                options={FOLDER_SELECT_OPTIONS}
                triggerClassName="min-w-[8.75rem]"
              />
            </div>

            <Tabs value={status} onValueChange={setStatus}>
              <TabsList variant="pill">
                <TabsTrigger value="active" variant="pill">Active</TabsTrigger>
                <TabsTrigger value="inbox" variant="pill" className="tabular-nums">
                  Inbox{folderCounts.inbox ? ` (${folderCounts.inbox})` : ''}
                </TabsTrigger>
                <TabsTrigger value="archive" variant="pill" className="tabular-nums">
                  Archive{archiveCount ? ` (${archiveCount})` : ''}
                </TabsTrigger>
                <TabsTrigger value="all" variant="pill">All</TabsTrigger>
              </TabsList>
            </Tabs>
          </div>

          {availableLabels.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter by content label">
              <button
                type="button"
                aria-pressed={label === 'all'}
                onClick={() => setLabel('all')}
                className={`rounded-full border px-2.5 py-0.5 text-[0.7188rem] font-medium transition-colors cursor-pointer ${
                  label === 'all'
                    ? 'border-primary/40 bg-primary-container text-on-primary-container'
                    : 'border-border/60 bg-surface-low text-muted-foreground hover:text-foreground'
                }`}
              >
                All labels
              </button>
              {availableLabels.slice(0, 12).map((lbl) => {
                const active = label === lbl;
                return (
                  <button
                    key={lbl}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setLabel(active ? 'all' : lbl)}
                    className={`rounded-full border px-2.5 py-0.5 font-mono text-[0.7188rem] transition-colors cursor-pointer ${
                      active
                        ? 'border-primary/40 bg-primary-container text-on-primary-container'
                        : 'border-border/60 bg-surface-low text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    #{lbl}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>

      <div className="mx-auto w-full max-w-[85rem] flex-1 grid grid-cols-1 lg:grid-cols-[minmax(0,1.2fr)_minmax(360px,0.95fr)] items-start">
        <div className="min-w-0 p-4 sm:px-8 sm:py-5 space-y-2.5 lg:border-r lg:border-border/60">
          {loading && items.length === 0 ? (
            <div className="py-10 text-[0.875rem] text-muted-foreground">Scanning ~/.vigill/brain/...</div>
          ) : items.length === 0 ? (
            <div className="rounded-inner border border-border/60 bg-surface-low p-6 space-y-2">
              <h2 className="text-[1rem] font-medium text-foreground">No matching notes</h2>
              <p className="text-[0.8438rem] text-muted-foreground">
                Try clearing filters, picking another folder, or switching to All.
              </p>
            </div>
          ) : (
            items.map((item) => {
              const active = selectedId === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => loadDetail(item.id)}
                  className={`w-full text-left rounded-inner border px-4 py-3.5 transition-colors cursor-pointer space-y-1.5 ${
                    active
                      ? 'border-primary/40 bg-primary-container/45'
                      : 'border-border/60 bg-surface-low hover:bg-surface'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <span className="text-[0.875rem] font-medium text-foreground leading-snug">
                      {item.title}
                    </span>
                    <span className="font-mono text-[0.6875rem] text-muted-foreground shrink-0 tabular-nums" title={fullTimestamp(item.updatedAt)}>
                      {timeAgo(item.updatedAt)}
                    </span>
                  </div>

                  {item.summary && (
                    <p className="text-[0.7812rem] text-muted-foreground line-clamp-1">{item.summary}</p>
                  )}

                  <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                    <Badge variant={kindBadgeVariant(item.kind)}>
                      {formatKind(item.kind)}
                    </Badge>
                    {item.pinned && <Badge variant="accent">Pinned</Badge>}
                    {item.status && item.status !== 'active' && (
                      <Badge variant="default">{item.status}</Badge>
                    )}
                    {Array.isArray(item.labels) && item.labels.slice(0, 3).map((lbl) => (
                      <span
                        key={lbl}
                        className="font-mono text-[0.6875rem] text-muted-foreground"
                      >
                        #{lbl}
                      </span>
                    ))}
                    {item.projectHint && (
                      <span className="ml-auto font-mono text-[0.6875rem] text-muted-foreground truncate max-w-[12rem]">
                        {item.projectHint}
                      </span>
                    )}
                  </div>
                </button>
              );
            })
          )}
        </div>

        {!isNarrow && (
          <aside
            ref={inspectorRef}
            aria-label="Note details"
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
          <SheetContent side="right" title={note?.title || 'Note details'} className="space-y-5">
            {inspectorBody}
          </SheetContent>
        </Sheet>
      )}
    </div>
  );
}
