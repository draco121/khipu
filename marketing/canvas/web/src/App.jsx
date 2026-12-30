import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Check,
  ExternalLink,
  Film,
  Globe,
  Image as ImageIcon,
  LayoutGrid,
  List,
  Lock,
  LogOut,
  Menu,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Pause,
  Pencil,
  Play,
  RotateCcw,
  SkipForward,
  SlidersHorizontal,
  Sun,
  X,
} from 'lucide-react';
import { AuthGateModal } from './components/AuthGateModal.jsx';
import { StoryboardInspector } from './components/StoryboardInspector.jsx';
import { VigillShaderCanvas } from './components/VigillShaderCanvas.jsx';
import { WatchpointLogo } from './components/WatchpointLogo.jsx';
import { Badge } from './components/ui/Badge.jsx';
import { Button } from './components/ui/Button.jsx';
import { Card, CardContent } from './components/ui/Card.jsx';
import { Field, Input, Textarea } from './components/ui/Input.jsx';
import { WorkspaceHeader, WorkspacePage } from './components/ui/WorkspacePage.jsx';
import { cn } from './lib/cn.js';

const STAGE_ORDER = [
  'storyboard',
  'voiceover',
  'render',
  'qa_gate',
  'awaiting_approval',
  'awaiting_composition',
  'awaiting_manual',
  'ready',
  'published',
  'skipped',
  'failed',
];

function toMediaUrl(rawPath) {
  if (!rawPath || typeof rawPath !== 'string') return '';
  const cleaned = rawPath.replace(/^\/+/, '').replace(/^marketing\//, '');
  return `/media/${cleaned.split('/').map(encodeURIComponent).join('/')}`;
}

function stageBadgeVariant(stage) {
  switch (stage) {
    case 'published':
    case 'ready':
      return 'ok';
    case 'awaiting_approval':
    case 'awaiting_composition':
    case 'awaiting_manual':
    case 'qa_gate':
      return 'warn';
    case 'failed':
      return 'bad';
    case 'skipped':
      return 'default';
    default:
      return 'accent';
  }
}

function approvalBadgeVariant(approval) {
  if (approval === 'approved') return 'ok';
  if (approval === 'rejected') return 'bad';
  return 'default';
}

function formatTs(ts) {
  if (!ts) return '—';
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return String(ts);
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

function formatStageLabel(stage) {
  return String(stage || 'unknown').replace(/_/g, ' ');
}

export function App() {
  const [state, setState] = useState(null);
  const [events, setEvents] = useState([]);
  const [authRequired, setAuthRequired] = useState(false);
  const [authMessage, setAuthMessage] = useState('');
  const [sseConnected, setSseConnected] = useState(false);
  const [activeNav, setActiveNav] = useState('overview');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [selectedId, setSelectedId] = useState('');
  const [stageFilter, setStageFilter] = useState('all');
  const [shaderId, setShaderId] = useState('dot-matrix');
  const [isDark, setIsDark] = useState(() =>
    typeof document !== 'undefined' ? document.documentElement.classList.contains('dark') : false
  );

  // Steering inline UI state
  const [busyAction, setBusyAction] = useState('');
  const [steerError, setSteerError] = useState('');
  const [rejectOpen, setRejectOpen] = useState(false);
  const [rejectReason, setRejectReason] = useState('');
  const [editOpen, setEditOpen] = useState(false);
  const [editCaption, setEditCaption] = useState('');
  const [editUtmUrl, setEditUtmUrl] = useState('');
  const [editNotes, setEditNotes] = useState('');

  const eventSourceRef = useRef(null);

  const loadSnapshot = useCallback(async () => {
    try {
      const res = await fetch('/api/state', { credentials: 'same-origin' });
      if (res.status === 401) {
        setAuthRequired(true);
        return false;
      }
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const data = await res.json();
      setAuthRequired(false);
      setAuthMessage('');
      setState(data.state || null);
      setEvents(Array.isArray(data.events) ? [...data.events].reverse() : []);
      return true;
    } catch (err) {
      setSteerError(`Failed to load state: ${err.message}`);
      return false;
    }
  }, []);

  const connectSse = useCallback(() => {
    if (eventSourceRef.current) {
      eventSourceRef.current.close();
      eventSourceRef.current = null;
    }

    const es = new EventSource('/api/events', { withCredentials: true });
    eventSourceRef.current = es;

    es.onopen = () => {
      setSseConnected(true);
    };

    es.addEventListener('snapshot', (e) => {
      try {
        const data = JSON.parse(e.data);
        if (data?.state) setState(data.state);
        if (Array.isArray(data?.events)) {
          setEvents([...data.events].reverse());
        }
        setSseConnected(true);
        setAuthRequired(false);
      } catch {
        // ignore parse error
      }
    });

    es.addEventListener('state', (e) => {
      try {
        const nextState = JSON.parse(e.data);
        if (nextState) setState(nextState);
      } catch {
        // ignore
      }
    });

    es.addEventListener('activity', (e) => {
      try {
        const evt = JSON.parse(e.data);
        if (evt) {
          setEvents((prev) => [evt, ...prev].slice(0, 120));
        }
      } catch {
        // ignore
      }
    });

    es.onerror = () => {
      setSseConnected(false);
    };
  }, []);

  useEffect(() => {
    let active = true;
    loadSnapshot().then((ok) => {
      if (active && ok) connectSse();
    });
    return () => {
      active = false;
      if (eventSourceRef.current) {
        eventSourceRef.current.close();
        eventSourceRef.current = null;
      }
    };
  }, [loadSnapshot, connectSse]);

  const items = useMemo(() => (Array.isArray(state?.items) ? state.items : []), [state]);

  useEffect(() => {
    if (items.length === 0) {
      setSelectedId('');
      return;
    }
    if (!selectedId || !items.some((item) => item.id === selectedId)) {
      setSelectedId(items[0].id);
    }
  }, [items, selectedId]);

  const selectedItem = useMemo(
    () => items.find((item) => item.id === selectedId) || null,
    [items, selectedId]
  );

  useEffect(() => {
    setRejectOpen(false);
    setRejectReason('');
    setEditOpen(false);
    setSteerError('');
    if (selectedItem) {
      setEditCaption(selectedItem.copy?.caption || '');
      setEditUtmUrl(selectedItem.copy?.utmUrl || '');
      setEditNotes(selectedItem.copy?.notes || '');
    }
  }, [selectedItem?.id]);

  const stageCounts = useMemo(() => {
    const counts = {};
    for (const item of items) {
      counts[item.stage] = (counts[item.stage] || 0) + 1;
    }
    return counts;
  }, [items]);

  const presentStages = useMemo(
    () => STAGE_ORDER.filter((s) => (stageCounts[s] || 0) > 0),
    [stageCounts]
  );

  const filteredItems = useMemo(() => {
    if (stageFilter === 'all') return items;
    return items.filter((item) => item.stage === stageFilter);
  }, [items, stageFilter]);

  const publishedItems = useMemo(
    () => items.filter((item) => item.stage === 'published' || Boolean(item.publishResult?.liveUrl)),
    [items]
  );

  const awaitingCount = useMemo(
    () =>
      items.filter((i) =>
        ['awaiting_approval', 'awaiting_composition', 'awaiting_manual', 'qa_gate'].includes(i.stage)
      ).length,
    [items]
  );

  const readyOrPublishedCount = useMemo(
    () => items.filter((i) => i.stage === 'ready' || i.stage === 'published').length,
    [items]
  );

  const toggleTheme = () => {
    const nextDark = !isDark;
    setIsDark(nextDark);
    const root = document.documentElement;
    if (nextDark) {
      root.classList.add('dark');
      root.style.colorScheme = 'dark';
    } else {
      root.classList.remove('dark');
      root.style.colorScheme = 'light';
    }
    try {
      window.localStorage.setItem('vigill_theme', nextDark ? 'dark' : 'light');
    } catch {
      // ignore
    }
  };

  async function postSteer(url, body, actionLabel) {
    setBusyAction(actionLabel);
    setSteerError('');
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify(body),
      });
      if (res.status === 401) {
        setAuthRequired(true);
        setAuthMessage('Session expired. Authenticate again to steer the campaign.');
        return null;
      }
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || `Request failed (${res.status})`);
      }
      if (data.state) setState(data.state);
      return data;
    } catch (err) {
      setSteerError(err.message);
      return null;
    } finally {
      setBusyAction('');
    }
  }

  async function handleToggleCampaignPause() {
    if (!state) return;
    const nextAction = state.paused ? 'resume' : 'pause';
    await postSteer('/api/steer/campaign', { action: nextAction }, nextAction);
  }

  async function handleLogout() {
    await fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' }).catch(() => {});
    if (eventSourceRef.current) {
      eventSourceRef.current.close();
      eventSourceRef.current = null;
    }
    setSseConnected(false);
    setState(null);
    setAuthRequired(true);
  }

  const videoUrl = selectedItem?.media?.videoPath ? toMediaUrl(selectedItem.media.videoPath) : '';
  const qaSheetUrl = selectedItem?.media?.qaSheetPath
    ? toMediaUrl(selectedItem.media.qaSheetPath)
    : '';
  const stillUrls = Array.isArray(selectedItem?.media?.stillPaths)
    ? selectedItem.media.stillPaths.map((p) => ({ raw: p, url: toMediaUrl(p) }))
    : [];

  const navItems = [
    { id: 'overview', label: 'Overview', icon: LayoutGrid },
    { id: 'queue', label: 'Queue', icon: List, count: items.length },
    { id: 'publish', label: 'Publish log', icon: Globe, count: publishedItems.length },
    { id: 'activity', label: 'Activity', icon: Activity, count: events.length },
  ];

  const sidebarContent = (
    <div
      className={cn(
        'flex h-full flex-col justify-between',
        sidebarCollapsed ? 'p-2.5 items-center' : 'p-3.5'
      )}
    >
      <div className="space-y-4 w-full">
        <div
          className={cn(
            'flex items-center gap-2 pt-1',
            sidebarCollapsed ? 'justify-center' : 'justify-between px-2'
          )}
        >
          <button
            type="button"
            onClick={() => {
              setActiveNav('overview');
              setMobileMenuOpen(false);
            }}
            className="inline-flex items-center gap-2.5 text-[1rem] font-medium text-foreground cursor-pointer"
            title="Vigill Observation Canvas"
          >
            <WatchpointLogo size={24} className="text-foreground shrink-0" />
            {!sidebarCollapsed && <span>Vigill</span>}
          </button>

          {!sidebarCollapsed && (
            <div className="flex items-center gap-1.5">
              <Badge variant="accent">{state?.campaignId || 'launch-30d'}</Badge>
              <button
                type="button"
                onClick={() => setSidebarCollapsed(true)}
                aria-label="Collapse sidebar"
                title="Collapse sidebar"
                className="hidden lg:inline-flex h-7 w-7 items-center justify-center rounded-full text-muted-foreground hover:bg-surface hover:text-foreground transition-colors cursor-pointer"
              >
                <PanelLeftClose size={15} strokeWidth={1.8} aria-hidden="true" />
              </button>
            </div>
          )}
        </div>

        {sidebarCollapsed && (
          <div className="flex justify-center">
            <button
              type="button"
              onClick={() => setSidebarCollapsed(false)}
              aria-label="Expand sidebar"
              title="Expand sidebar"
              className="hidden lg:inline-flex h-9 w-9 items-center justify-center rounded-full bg-surface text-foreground hover:bg-surface-high transition-colors cursor-pointer"
            >
              <PanelLeftOpen size={16} strokeWidth={1.8} aria-hidden="true" />
            </button>
          </div>
        )}

        <nav className="flex flex-col gap-1" aria-label="Canvas navigation">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeNav === item.id;
            return (
              <button
                key={item.id}
                type="button"
                aria-current={active ? 'page' : undefined}
                title={item.label}
                onClick={() => {
                  setActiveNav(item.id);
                  setMobileMenuOpen(false);
                }}
                className={cn(
                  'flex h-10 items-center rounded-full text-[0.8438rem] font-medium transition-colors duration-200 ease-m3 cursor-pointer',
                  sidebarCollapsed
                    ? 'w-10 mx-auto justify-center px-0'
                    : 'w-full justify-between px-3.5',
                  active
                    ? 'bg-primary-container text-on-primary-container'
                    : 'text-muted-foreground hover:bg-surface hover:text-foreground'
                )}
              >
                <span className="inline-flex items-center gap-3">
                  <Icon size={16} strokeWidth={active ? 2 : 1.75} aria-hidden="true" />
                  {!sidebarCollapsed && <span>{item.label}</span>}
                </span>
                {!sidebarCollapsed && typeof item.count === 'number' && (
                  <span className="font-mono text-[0.6875rem] opacity-80 tabular-nums">
                    {item.count}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </div>

      <div className="space-y-1 border-t border-border/50 pt-3 w-full">
        {!sidebarCollapsed && (
          <div className="px-3 py-1.5 space-y-1 text-[0.75rem] text-muted-foreground">
            <div className="flex items-center gap-2">
              <span
                className={cn('h-2 w-2 rounded-full shrink-0', sseConnected ? 'bg-ok' : 'bg-warn')}
                aria-hidden="true"
              />
              <span className="font-medium text-foreground">
                {sseConnected ? 'Live stream active' : 'Reconnecting'}
              </span>
            </div>
            <div className="font-mono text-[0.7188rem] truncate">
              {state?.tunnelUrl ? state.tunnelUrl.replace(/^https?:\/\//, '') : 'canvas.vigill.dev'}
            </div>
          </div>
        )}

        <button
          type="button"
          title="Switch shader backdrop"
          onClick={() => setShaderId((prev) => (prev === 'dot-matrix' ? 'ascii' : 'dot-matrix'))}
          className={cn(
            'flex h-9 items-center rounded-full text-[0.8125rem] text-muted-foreground hover:bg-surface hover:text-foreground transition-colors cursor-pointer',
            sidebarCollapsed ? 'w-9 mx-auto justify-center' : 'w-full justify-between px-3'
          )}
        >
          <span className="inline-flex items-center gap-2.5">
            <SlidersHorizontal size={14} strokeWidth={1.8} aria-hidden="true" />
            {!sidebarCollapsed && (
              <span>{shaderId === 'dot-matrix' ? 'Dot-Matrix' : 'GPU ASCII'}</span>
            )}
          </span>
        </button>

        <div
          className={cn(
            'mt-2 pt-3 border-t border-border/50 flex items-center',
            sidebarCollapsed ? 'flex-col gap-2' : 'justify-between gap-2 px-2'
          )}
        >
          <button
            type="button"
            onClick={toggleTheme}
            aria-label={isDark ? 'Switch to Mineral Paper light theme' : 'Switch to Obsidian Ink dark theme'}
            title={isDark ? 'Mineral Paper (Light)' : 'Obsidian Ink (Dark)'}
            className="inline-flex h-8 w-8 items-center justify-center rounded-full text-muted-foreground hover:bg-surface hover:text-foreground transition-colors cursor-pointer"
          >
            {isDark ? <Sun size={15} strokeWidth={1.8} /> : <Moon size={15} strokeWidth={1.8} />}
          </button>

          {!sidebarCollapsed && (
            <span className="text-[0.75rem] text-muted-foreground truncate">
              {isDark ? 'Obsidian Ink' : 'Mineral Paper'}
            </span>
          )}

          <button
            type="button"
            onClick={handleLogout}
            aria-label="Sign out and lock canvas"
            title="Lock canvas"
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-surface hover:text-foreground transition-colors cursor-pointer"
          >
            <LogOut size={14} strokeWidth={1.8} aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );

  const queuePanel = (
    <section
      aria-label="Campaign queue"
      className="rounded-card border border-border/70 bg-surface-low overflow-hidden"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 border-b border-border/60">
        <div className="flex items-center gap-2.5">
          <h2 className="text-[0.9375rem] font-medium tracking-[-0.02em] text-foreground">
            Campaign queue
          </h2>
          <span className="font-mono text-[0.75rem] text-muted-foreground tabular-nums">
            {filteredItems.length}
          </span>
        </div>

        <div
          role="group"
          aria-label="Filter by pipeline stage"
          className="inline-flex flex-wrap items-center gap-1 rounded-full border border-border/70 bg-background p-1"
        >
          <button
            type="button"
            aria-pressed={stageFilter === 'all'}
            onClick={() => setStageFilter('all')}
            className={cn(
              'inline-flex h-7 items-center rounded-full px-3 text-[0.75rem] font-medium transition-colors cursor-pointer',
              stageFilter === 'all'
                ? 'bg-primary-container text-on-primary-container'
                : 'text-muted-foreground hover:text-foreground hover:bg-surface'
            )}
          >
            All
          </button>
          {presentStages.map((stage) => {
            const active = stageFilter === stage;
            return (
              <button
                key={stage}
                type="button"
                aria-pressed={active}
                onClick={() => setStageFilter(active ? 'all' : stage)}
                className={cn(
                  'inline-flex h-7 items-center rounded-full px-3 text-[0.75rem] font-medium transition-colors cursor-pointer',
                  active
                    ? 'bg-primary-container text-on-primary-container'
                    : 'text-muted-foreground hover:text-foreground hover:bg-surface'
                )}
              >
                {formatStageLabel(stage)}
              </button>
            );
          })}
        </div>
      </div>

      {filteredItems.length === 0 ? (
        <div className="px-5 py-6 text-[0.8438rem] text-muted-foreground">
          No items are currently in <span className="font-medium text-foreground">{formatStageLabel(stageFilter)}</span>.
        </div>
      ) : (
        <div className="divide-y divide-border/60">
          {filteredItems.map((item) => {
            const selected = item.id === selectedId;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setSelectedId(item.id);
                  if (activeNav === 'queue') setActiveNav('overview');
                }}
                className={cn(
                  'w-full text-left px-5 py-3.5 transition-colors duration-150 ease-m3 flex flex-wrap items-center justify-between gap-3 cursor-pointer',
                  selected ? 'bg-primary-container/50' : 'hover:bg-surface/60'
                )}
              >
                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="text-[0.875rem] font-medium text-foreground truncate">
                    {item.title || item.id}
                  </div>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 font-mono text-[0.75rem] text-muted-foreground tabular-nums">
                    <span>Day {item.day}</span>
                    <span className="capitalize">{item.platform}</span>
                    <span>{item.formatId || '—'}</span>
                    <span>{item.aspectRatio || '—'}</span>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <Badge variant={stageBadgeVariant(item.stage)}>
                    {formatStageLabel(item.stage)}
                  </Badge>
                  <Badge variant={approvalBadgeVariant(item.approval)}>{item.approval}</Badge>
                </div>
              </button>
            );
          })}
        </div>
      )}
    </section>
  );

  const assetWorkbench = !selectedItem ? (
    <Card tier="low">
      <CardContent className="text-center text-[0.875rem] text-muted-foreground">
        Select an item from the campaign queue to inspect its storyboard, rendered media, QA
        metrics, and steering controls.
      </CardContent>
    </Card>
  ) : (
    <Card tier="low">
      <CardContent className="space-y-6">
        {/* Item title & status */}
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-border/60 pb-5">
          <div className="min-w-0 flex-1 space-y-1">
            <h2 className="text-[1.125rem] font-medium tracking-[-0.02em] text-foreground">
              {selectedItem.title}
            </h2>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 font-mono text-[0.75rem] text-muted-foreground tabular-nums">
              <span>Day {selectedItem.day}</span>
              <span className="capitalize">
                {selectedItem.platform}
                {Array.isArray(selectedItem.secondaryPlatforms) &&
                selectedItem.secondaryPlatforms.length > 0
                  ? ` + ${selectedItem.secondaryPlatforms.join(', ')}`
                  : ''}
              </span>
              <span>{selectedItem.formatId || '—'}</span>
              <span>{selectedItem.aspectRatio || '—'}</span>
              <span>{selectedItem.compositionId || 'unassigned'}</span>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant={stageBadgeVariant(selectedItem.stage)}>
              {formatStageLabel(selectedItem.stage)}
            </Badge>
            <Badge variant={approvalBadgeVariant(selectedItem.approval)}>
              {selectedItem.approval}
            </Badge>
          </div>
        </div>

        {selectedItem.rejectionReason && (
          <div
            role="status"
            className="rounded-control border border-destructive/25 bg-destructive-soft px-4 py-3 text-[0.8125rem] text-destructive"
          >
            <span className="font-medium">Rejected:</span> {selectedItem.rejectionReason}
          </div>
        )}

        {steerError && (
          <div
            role="alert"
            className="rounded-control border border-destructive/25 bg-destructive-soft px-4 py-3 text-[0.8125rem] text-destructive"
          >
            {steerError}
          </div>
        )}

        {/* Steering actions */}
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="primary"
            size="sm"
            disabled={Boolean(busyAction)}
            onClick={() =>
              postSteer(
                `/api/steer/item/${encodeURIComponent(selectedItem.id)}`,
                { action: 'approve' },
                'approve'
              )
            }
          >
            <Check size={14} strokeWidth={2} aria-hidden="true" />
            <span>Approve</span>
          </Button>

          <Button
            variant="danger"
            size="sm"
            disabled={Boolean(busyAction)}
            onClick={() => {
              setRejectOpen((v) => !v);
              setEditOpen(false);
            }}
          >
            <X size={14} strokeWidth={2} aria-hidden="true" />
            <span>Reject</span>
          </Button>

          <Button
            variant="secondary"
            size="sm"
            disabled={Boolean(busyAction)}
            onClick={() => {
              setEditOpen((v) => !v);
              setRejectOpen(false);
            }}
          >
            <Pencil size={13} strokeWidth={1.9} aria-hidden="true" />
            <span>Edit copy</span>
          </Button>

          <Button
            variant="outline"
            size="sm"
            disabled={Boolean(busyAction)}
            onClick={() =>
              postSteer(
                `/api/steer/item/${encodeURIComponent(selectedItem.id)}`,
                { action: 'skip' },
                'skip'
              )
            }
          >
            <SkipForward size={13} strokeWidth={1.9} aria-hidden="true" />
            <span>Skip</span>
          </Button>

          <Button
            variant="tonal"
            size="sm"
            disabled={Boolean(busyAction)}
            onClick={() =>
              postSteer(
                `/api/steer/item/${encodeURIComponent(selectedItem.id)}`,
                { action: 'rerun' },
                'rerun'
              )
            }
          >
            <RotateCcw size={13} strokeWidth={1.9} aria-hidden="true" />
            <span>Re-run</span>
          </Button>
        </div>

        {/* Inline Reject form */}
        {rejectOpen && (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const res = await postSteer(
                `/api/steer/item/${encodeURIComponent(selectedItem.id)}`,
                { action: 'reject', reason: rejectReason },
                'reject'
              );
              if (res) {
                setRejectOpen(false);
                setRejectReason('');
              }
            }}
            className="rounded-inner border border-destructive/25 bg-background p-4 space-y-3"
          >
            <Field label="Rejection reason">
              <Input
                id="reject-reason-input"
                aria-label="Rejection reason"
                required
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
                placeholder="Describe what needs adjustment before publishing"
              />
            </Field>
            <div className="flex items-center gap-2">
              <Button type="submit" variant="danger" size="sm" disabled={Boolean(busyAction)}>
                Confirm reject
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setRejectOpen(false)}
              >
                Cancel
              </Button>
            </div>
          </form>
        )}

        {/* Inline Edit Copy form */}
        {editOpen && (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const res = await postSteer(
                `/api/steer/item/${encodeURIComponent(selectedItem.id)}`,
                {
                  action: 'edit_copy',
                  copy: {
                    caption: editCaption,
                    utmUrl: editUtmUrl,
                    notes: editNotes,
                  },
                },
                'edit_copy'
              );
              if (res) setEditOpen(false);
            }}
            className="rounded-inner border border-border/70 bg-background p-4 space-y-3"
          >
            <Field label="Post or video caption">
              <Textarea
                rows={3}
                value={editCaption}
                onChange={(e) => setEditCaption(e.target.value)}
              />
            </Field>
            <Field label="launch-30d UTM link">
              <Input
                type="url"
                value={editUtmUrl}
                onChange={(e) => setEditUtmUrl(e.target.value)}
                className="font-mono text-[0.8125rem]"
              />
            </Field>
            <Field label="Operator notes">
              <Input value={editNotes} onChange={(e) => setEditNotes(e.target.value)} />
            </Field>
            <div className="flex items-center gap-2">
              <Button type="submit" variant="primary" size="sm" disabled={Boolean(busyAction)}>
                Save copy
              </Button>
              <Button type="button" variant="ghost" size="sm" onClick={() => setEditOpen(false)}>
                Cancel
              </Button>
            </div>
          </form>
        )}

        {/* Copy & UTM */}
        <div className="border-y border-border/60 py-4 space-y-2">
          <div className="text-[0.75rem] font-medium text-muted-foreground">Caption &amp; UTM</div>
          <p className="text-[0.875rem] leading-relaxed text-foreground max-w-[68ch]">
            {selectedItem.copy?.caption || 'No caption drafted yet.'}
          </p>
          {selectedItem.copy?.utmUrl && (
            <a
              href={selectedItem.copy.utmUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 font-mono text-[0.75rem] text-primary hover:underline break-all"
            >
              <span>{selectedItem.copy.utmUrl}</span>
              <ExternalLink size={12} strokeWidth={1.8} className="shrink-0" aria-hidden="true" />
            </a>
          )}
        </div>

        {/* Media & QA Preview */}
        <section aria-label="Rendered media and QA preview" className="space-y-3">
          <div className="flex items-center gap-2 text-[0.875rem] font-medium text-foreground">
            <Film size={15} strokeWidth={1.8} className="text-muted-foreground" aria-hidden="true" />
            <span>Rendered media &amp; QA contact sheet</span>
          </div>

          {!videoUrl && stillUrls.length === 0 && !qaSheetUrl && (
            <p className="text-[0.8125rem] text-muted-foreground">
              Waiting for ElevenLabs voiceover and Remotion render artifacts.
            </p>
          )}

          {videoUrl && (
            <div className="overflow-hidden rounded-inner border border-border/70 bg-background">
              <video
                key={videoUrl}
                src={videoUrl}
                controls
                playsInline
                preload="metadata"
                className="w-full max-h-[420px] mx-auto bg-black"
              />
            </div>
          )}

          {stillUrls.length > 0 && (
            <div className="space-y-2">
              <div className="inline-flex items-center gap-1.5 text-[0.75rem] text-muted-foreground">
                <ImageIcon size={13} strokeWidth={1.8} aria-hidden="true" />
                <span>Carousel stills ({stillUrls.length})</span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                {stillUrls.map((st, idx) => (
                  <a
                    key={st.raw}
                    href={st.url}
                    target="_blank"
                    rel="noreferrer"
                    className="block overflow-hidden rounded-control border border-border/70 bg-background hover:border-primary/50 transition-colors"
                  >
                    <img
                      src={st.url}
                      alt={`${selectedItem.id} slide ${idx + 1}`}
                      className="w-full aspect-[4/5] object-cover"
                    />
                  </a>
                ))}
              </div>
            </div>
          )}

          {qaSheetUrl && (
            <div className="space-y-1.5">
              <div className="text-[0.75rem] text-muted-foreground">3×2 QA contact sheet</div>
              <a
                href={qaSheetUrl}
                target="_blank"
                rel="noreferrer"
                className="block overflow-hidden rounded-inner border border-border/70 bg-background hover:border-primary/50 transition-colors"
              >
                <img
                  src={qaSheetUrl}
                  alt={`${selectedItem.id} QA sheet`}
                  className="w-full object-contain"
                />
              </a>
            </div>
          )}
        </section>

        {/* Flat hairline QA Metrics */}
        {selectedItem.qaMetrics && (
          <dl className="grid grid-cols-2 sm:grid-cols-4 gap-x-5 gap-y-3 border-y border-border/60 py-4 tabular-nums">
            <div>
              <dt className="text-[0.75rem] text-muted-foreground">Duration &amp; FPS</dt>
              <dd className="mt-0.5 font-mono text-[0.875rem] font-medium text-foreground">
                {selectedItem.qaMetrics.durationSec ?? '—'}s · {selectedItem.qaMetrics.fps ?? 30}fps
              </dd>
            </div>
            <div>
              <dt className="text-[0.75rem] text-muted-foreground">AB-A flickers</dt>
              <dd className="mt-0.5 font-mono text-[0.875rem] font-medium text-ok">
                {selectedItem.qaMetrics.flickers ?? 0}
              </dd>
            </div>
            <div>
              <dt className="text-[0.75rem] text-muted-foreground">Loudness</dt>
              <dd className="mt-0.5 font-mono text-[0.875rem] font-medium text-foreground">
                {selectedItem.qaMetrics.lufs ?? '-14.0'} LUFS
              </dd>
            </div>
            <div>
              <dt className="text-[0.75rem] text-muted-foreground">Faststart</dt>
              <dd className="mt-0.5 font-mono text-[0.875rem] font-medium text-foreground">
                {selectedItem.qaMetrics.moovBeforeMdat ? 'moov < mdat' : 'pending'}
              </dd>
            </div>
          </dl>
        )}

        <StoryboardInspector itemId={selectedItem.id} />
      </CardContent>
    </Card>
  );

  const publishLogPanel = (
    <section
      aria-label="Channel publish log"
      className="rounded-card border border-border/70 bg-surface-low overflow-hidden"
    >
      <div className="flex items-center justify-between px-5 py-4 border-b border-border/60">
        <h2 className="text-[0.9375rem] font-medium tracking-[-0.02em] text-foreground">
          Channel publish log
        </h2>
        <span className="font-mono text-[0.75rem] text-muted-foreground tabular-nums">
          {publishedItems.length}
        </span>
      </div>

      {publishedItems.length === 0 ? (
        <div className="px-5 py-5 text-[0.8125rem] text-muted-foreground leading-relaxed">
          Live post URLs and proof screenshots appear here as Day 1 items publish across X,
          Instagram, Threads, YouTube, Reddit, and Product Hunt.
        </div>
      ) : (
        <div className="divide-y divide-border/60">
          {publishedItems.map((item) => (
            <div key={item.id} className="px-5 py-3.5 space-y-1.5">
              <div className="flex items-center justify-between gap-2 text-[0.75rem]">
                <span className="font-medium text-foreground capitalize">{item.platform}</span>
                <span className="font-mono text-ok tabular-nums">
                  {formatTs(item.publishResult?.publishedAt || item.updatedAt)}
                </span>
              </div>
              <div className="text-[0.8438rem] font-medium text-foreground truncate">
                {item.title || item.id}
              </div>
              {item.publishResult?.liveUrl && (
                <a
                  href={item.publishResult.liveUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 font-mono text-[0.7188rem] text-primary hover:underline break-all"
                >
                  <span>{item.publishResult.liveUrl}</span>
                  <ExternalLink size={11} strokeWidth={1.8} className="shrink-0" aria-hidden="true" />
                </a>
              )}
              {item.publishResult?.screenshotPath && (
                <div>
                  <a
                    href={toMediaUrl(item.publishResult.screenshotPath)}
                    target="_blank"
                    rel="noreferrer"
                    className="text-[0.75rem] text-muted-foreground hover:text-foreground underline underline-offset-2"
                  >
                    View publish screenshot
                  </a>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </section>
  );

  const activityFeedPanel = (
    <section
      aria-label="Live SSE activity feed"
      className="rounded-card border border-border/70 bg-surface-low overflow-hidden"
    >
      <div className="flex items-center justify-between px-5 py-4 border-b border-border/60">
        <h2 className="text-[0.9375rem] font-medium tracking-[-0.02em] text-foreground">
          Activity ledger
        </h2>
        <span className="font-mono text-[0.75rem] text-muted-foreground tabular-nums">
          {events.length}
        </span>
      </div>

      {events.length === 0 ? (
        <div className="px-5 py-5 text-[0.8125rem] text-muted-foreground">
          Waiting for pipeline events.
        </div>
      ) : (
        <div className="divide-y divide-border/60 max-h-[30rem] overflow-y-auto">
          {events.map((evt, idx) => (
            <div key={evt.id || `${evt.ts}-${idx}`} className="px-5 py-3 space-y-1">
              <div className="flex items-center justify-between gap-2 text-[0.7188rem] font-mono text-muted-foreground tabular-nums">
                <span className="text-primary">{evt.type}</span>
                <span>{formatTs(evt.ts)}</span>
              </div>
              <p className="text-[0.8125rem] text-foreground leading-snug">
                {evt.message || evt.itemId || JSON.stringify(evt)}
              </p>
            </div>
          ))}
        </div>
      )}
    </section>
  );

  return (
    <div className="min-h-screen flex flex-col lg:flex-row bg-background text-foreground">
      {/* Persistent collapsible tonal left sidebar matching Vigill Cloud */}
      <aside
        className={cn(
          'hidden lg:block shrink-0 bg-surface-low border-r border-border/60 sticky top-0 h-screen transition-[width] duration-[250ms] ease-m3 motion-reduce:transition-none',
          sidebarCollapsed ? 'w-[4.25rem]' : 'w-[15.75rem]'
        )}
      >
        {sidebarContent}
      </aside>

      {/* Mobile top bar */}
      <header className="flex lg:hidden h-14 items-center justify-between border-b border-border/60 px-4 bg-surface-low sticky top-0 z-30">
        <div className="flex items-center gap-2.5">
          <Button
            variant="ghost"
            size="icon"
            aria-label="Open canvas navigation"
            onClick={() => setMobileMenuOpen(true)}
          >
            <Menu size={18} strokeWidth={1.8} aria-hidden="true" />
          </Button>
          <span className="inline-flex items-center gap-2 text-[0.9375rem] font-medium text-foreground">
            <WatchpointLogo size={22} className="text-foreground" />
            <span>Vigill</span>
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          <Badge variant={sseConnected ? 'ok' : 'warn'}>
            {sseConnected ? 'Live' : 'Syncing'}
          </Badge>
          <button
            type="button"
            onClick={toggleTheme}
            aria-label="Toggle theme"
            className="inline-flex h-8 w-8 items-center justify-center rounded-full text-muted-foreground hover:bg-surface hover:text-foreground cursor-pointer"
          >
            {isDark ? <Sun size={15} /> : <Moon size={15} />}
          </button>
        </div>
      </header>

      {/* Mobile slide-over drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-40 lg:hidden flex">
          <button
            type="button"
            aria-label="Close navigation drawer"
            className="fixed inset-0 cursor-pointer"
            style={{ backgroundColor: 'var(--scrim)' }}
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative z-10 w-[16.5rem] max-w-[85vw] h-full bg-surface-low border-r border-border/60">
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Main fluid workspace */}
      <main id="main" className="flex-1 min-w-0">
        <WorkspacePage className="motion-safe:animate-route-in">
          <WorkspaceHeader
            title={
              activeNav === 'overview'
                ? 'Campaign observation'
                : activeNav === 'queue'
                  ? 'Campaign queue'
                  : activeNav === 'publish'
                    ? 'Publish log'
                    : 'Activity ledger'
            }
            badge={
              <Badge variant={state?.paused ? 'warn' : 'ok'}>
                {state?.paused ? 'Paused' : 'Running'}
              </Badge>
            }
            description="Storyboard validation, ElevenLabs voiceover, Remotion QA, and live channel publishing for launch-30d."
            actions={
              <Button
                variant={state?.paused ? 'primary' : 'danger'}
                size="sm"
                disabled={!state || Boolean(busyAction)}
                onClick={handleToggleCampaignPause}
              >
                {state?.paused ? (
                  <>
                    <Play size={14} strokeWidth={2} aria-hidden="true" />
                    <span>Resume campaign</span>
                  </>
                ) : (
                  <>
                    <Pause size={14} strokeWidth={2} aria-hidden="true" />
                    <span>Pause campaign</span>
                  </>
                )}
              </Button>
            }
          />

          {state?.paused && (
            <div
              role="status"
              className="flex items-center gap-2.5 rounded-control border border-warn/30 bg-warn-soft px-4 py-3 text-[0.8125rem] font-medium text-warn"
            >
              <AlertTriangle size={15} strokeWidth={2} aria-hidden="true" />
              <span>
                Campaign execution is paused. Scheduled runs and live channel publishing will wait
                until resumed.
              </span>
            </div>
          )}

          {/* Purposeful Vigill Shader Banner (single calm strip, zero card clutter) */}
          <section
            aria-label="Tunnel and shader status"
            className="relative overflow-hidden rounded-card border border-border/70 bg-surface-low"
          >
            <div aria-hidden="true" className="absolute inset-0 pointer-events-none">
              <VigillShaderCanvas shaderId={shaderId} calmValue={0.44} className="w-full h-full" />
              <div className="absolute inset-0 bg-gradient-to-r from-surface-low/95 via-surface-low/86 to-surface-low/48" />
            </div>

            <div className="relative z-10 flex flex-wrap items-center justify-between gap-4 px-6 py-5">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2.5">
                  <span className="text-[0.9375rem] font-medium text-foreground">
                    Authenticated tunnel relay
                  </span>
                  <Badge variant={state?.tunnelStatus === 'connected' ? 'ok' : 'default'}>
                    {state?.tunnelStatus || 'local_only'}
                  </Badge>
                </div>
                <p className="font-mono text-[0.75rem] text-muted-foreground tabular-nums">
                  {state?.tunnelUrl || 'https://canvas.vigill.dev'} · Updated{' '}
                  {formatTs(state?.updatedAt)}
                </p>
              </div>

              <div className="flex items-center gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() =>
                    setShaderId((prev) => (prev === 'dot-matrix' ? 'ascii' : 'dot-matrix'))
                  }
                >
                  <SlidersHorizontal size={13} strokeWidth={1.8} aria-hidden="true" />
                  <span>{shaderId === 'dot-matrix' ? 'Dot-Matrix' : 'GPU ASCII'}</span>
                </Button>
              </div>
            </div>
          </section>

          {/* Single flat hairline telemetry ledger matching OverviewView */}
          <section aria-label="Campaign telemetry summary">
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-x-6 gap-y-5 border-y border-border/70 py-5">
              <div>
                <div className="text-[0.75rem] font-medium text-muted-foreground">
                  Assets queued
                </div>
                <div className="mt-2 font-mono text-[1.85rem] font-medium text-foreground tabular-nums leading-none tracking-[-0.03em]">
                  {items.length}
                </div>
                <div className="mt-1.5 font-mono text-[0.7188rem] text-muted-foreground tabular-nums">
                  {stageCounts.storyboard || 0} storyboard · {stageCounts.render || 0} rendering
                </div>
              </div>

              <div>
                <div className="text-[0.75rem] font-medium text-muted-foreground">
                  Awaiting review
                </div>
                <div className="mt-2 font-mono text-[1.85rem] font-medium text-foreground tabular-nums leading-none tracking-[-0.03em]">
                  {awaitingCount}
                </div>
                <div className="mt-1.5 text-[0.7188rem] text-muted-foreground">
                  QA gate &amp; manual checks
                </div>
              </div>

              <div>
                <div className="text-[0.75rem] font-medium text-muted-foreground">
                  Ready &amp; published
                </div>
                <div className="mt-2 font-mono text-[1.85rem] font-medium text-foreground tabular-nums leading-none tracking-[-0.03em]">
                  {readyOrPublishedCount}
                </div>
                <div className="mt-1.5 font-mono text-[0.7188rem] text-muted-foreground tabular-nums">
                  {publishedItems.length} live on channels
                </div>
              </div>

              <div>
                <div className="text-[0.75rem] font-medium text-muted-foreground">
                  Observation stream
                </div>
                <div className="mt-2 font-mono text-[1.85rem] font-medium text-foreground tabular-nums leading-none tracking-[-0.03em]">
                  {sseConnected ? 'Live' : 'Syncing'}
                </div>
                <div className="mt-1.5 font-mono text-[0.7188rem] text-muted-foreground tabular-nums">
                  {events.length} recorded events
                </div>
              </div>
            </div>
          </section>

          {activeNav === 'overview' && (
            <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1.65fr)_minmax(0,1fr)] gap-6 items-start">
              <div className="space-y-6">
                {queuePanel}
                {assetWorkbench}
              </div>
              <div className="space-y-6">
                {publishLogPanel}
                {activityFeedPanel}
              </div>
            </div>
          )}

          {activeNav === 'queue' && <div className="space-y-6">{queuePanel}</div>}
          {activeNav === 'publish' && <div className="space-y-6">{publishLogPanel}</div>}
          {activeNav === 'activity' && <div className="space-y-6">{activityFeedPanel}</div>}
        </WorkspacePage>
      </main>

      {authRequired && (
        <AuthGateModal
          message={authMessage}
          onAuthenticated={async () => {
            const ok = await loadSnapshot();
            if (ok) connectSse();
          }}
        />
      )}
    </div>
  );
}

export default App;
