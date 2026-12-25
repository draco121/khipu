import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  LayoutGrid,
  List,
  Network,
  Plus,
  RefreshCw,
  RotateCcw,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { Button } from './ui/Button.jsx';
import { Badge } from './ui/Badge.jsx';
import { timeAgo, fullTimestamp } from '../lib/time.js';

// Illustrative preview shown only to brand new accounts (clearly labelled as a preview).
const PREVIEW_NODES = [
  ['Stripe outbox pattern', 'decision'],
  ['Avoid PgBouncer prepared statements', 'dead_end'],
  ['Refund webhook handler', 'decision'],
  ['Token refresh single flight', 'decision'],
  ['Redis pubsub drops reconnects', 'dead_end'],
  ['SQLite WAL for local cache', 'decision'],
  ['Skip full table LIKE scans', 'dead_end'],
  ['Idempotency key header', 'decision'],
  ['Retry backoff capped at 30s', 'decision'],
  ['OAuth state cookie SameSite', 'decision'],
  ['CORS wildcard breaks credentials', 'dead_end'],
  ['Deterministic JSON key order', 'decision'],
];
const PREVIEW_EDGES = [
  [0, 1], [0, 2], [0, 7], [1, 4], [2, 7], [2, 8], [3, 9],
  [3, 10], [4, 5], [5, 6], [6, 7], [8, 11], [9, 10], [5, 11],
];

function readThemeTokens() {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return {};
  }
  const s = getComputedStyle(document.documentElement);
  const v = (name) => s.getPropertyValue(name).trim();
  return {
    primary: v('--primary'),
    destructive: v('--destructive'),
    ok: v('--ok'),
    warn: v('--warn'),
    foreground: v('--foreground'),
    mutedForeground: v('--muted-foreground'),
    background: v('--background'),
    surfaceLow: v('--surface-low'),
    surface: v('--surface'),
    border: v('--border'),
  };
}

function colorToRgb(colorStr) {
  if (!colorStr) return null;
  const s = colorStr.trim();
  if (s.startsWith('rgb')) {
    const m = s.match(/rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/i);
    if (m) return [Number(m[1]), Number(m[2]), Number(m[3])];
  }
  const hex = s.replace(/[^0-9a-f]/gi, '');
  if (hex.length === 3) {
    return [
      parseInt(hex[0] + hex[0], 16),
      parseInt(hex[1] + hex[1], 16),
      parseInt(hex[2] + hex[2], 16),
    ];
  }
  if (hex.length >= 6) {
    return [
      parseInt(hex.slice(0, 2), 16),
      parseInt(hex.slice(2, 4), 16),
      parseInt(hex.slice(4, 6), 16),
    ];
  }
  return null;
}

function withAlpha(colorStr, alpha) {
  const rgb = colorToRgb(colorStr);
  if (!rgb) return colorStr;
  return `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${alpha})`;
}

function categoryColor(category, tokens) {
  switch (category) {
    case 'decision':
    case 'bundle':
    case 'memory':
      return tokens.primary || 'currentColor';
    case 'dead_end':
      return tokens.destructive || 'currentColor';
    case 'fact':
    case 'verified':
    case 'device':
      return tokens.ok || 'currentColor';
    case 'procedure':
    case 'preference':
      return tokens.warn || 'currentColor';
    case 'workstream':
    default:
      return tokens.mutedForeground || 'currentColor';
  }
}

function seededRandom(seed) {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

function bytesOf(hex) {
  return Math.floor((hex?.length || 0) / 2);
}

function formatBytes(bytes) {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${bytes} B`;
}

function fibPoint(i, n, r, yScale = 0.75, offset = 0) {
  const count = Math.max(1, n);
  const idx = ((i % count) + count) % count;
  const cosPhi = Math.max(-1, Math.min(1, 1 - (2 * (idx + 0.5)) / count));
  const phi = Math.acos(cosPhi);
  const theta = Math.PI * (1 + Math.sqrt(5)) * idx + offset;
  return {
    x: r * Math.sin(phi) * Math.cos(theta),
    y: r * Math.cos(phi) * yScale,
    z: r * Math.sin(phi) * Math.sin(theta),
  };
}

function buildModel(devices, deltas, localMemories = null) {
  const rand = seededRandom(4219);
  const mesh = [];
  for (let i = 0; i < 220; i += 1) {
    const p = fibPoint(i, 220, 230 + (rand() - 0.5) * 60, 0.8);
    mesh.push({
      ...p,
      size: 0.8 + rand() * 1.1,
      tintKey: i % 6 === 0 ? 'primary' : i % 13 === 0 ? 'ok' : 'mutedForeground',
    });
  }

  if (Array.isArray(localMemories) && localMemories.length > 0) {
    const nodes = [];
    const edges = [];
    const repoGroups = new Map();
    for (const m of localMemories.slice(0, 60)) {
      const key = m.repoId || 'local';
      if (!repoGroups.has(key)) repoGroups.set(key, []);
      repoGroups.get(key).push(m);
    }
    const repos = Array.from(repoGroups.keys());
    repos.forEach((repo, ri) => {
      const angle = (ri / Math.max(1, repos.length)) * Math.PI * 2;
      const r = repos.length === 1 ? 0 : 120;
      const anchorIdx = nodes.length;
      nodes.push({
        id: `repo-${repo}`,
        title: repo.replace(/^git:/, ''),
        category: 'workstream',
        radius: 8,
        x: Math.cos(angle) * r,
        y: ri % 2 === 0 ? -12 : 12,
        z: Math.sin(angle) * r,
        details: [
          ['Repository', repo],
          ['Memories shown', String(repoGroups.get(repo).length)],
        ],
      });
      const mems = repoGroups.get(repo);
      mems.forEach((m, mi) => {
        const local = fibPoint(mi, mems.length, 76 + (mi % 3) * 20, 0.85, ri * 0.6);
        const k = String(m.kind || '').replace(/-/g, '_');
        const cat =
          k === 'dead_end'
            ? 'dead_end'
            : k === 'decision'
              ? 'decision'
              : k === 'fact' || k === 'verified'
                ? 'fact'
                : k === 'procedure' || k === 'preference'
                  ? 'procedure'
                  : 'workstream';
        const idx = nodes.length;
        nodes.push({
          id: `loc-${m.shortId}`,
          title: m.title,
          category: cat,
          radius: 4.5 + (k === 'workstream' ? 2 : 0),
          x: nodes[anchorIdx].x + local.x,
          y: nodes[anchorIdx].y + local.y,
          z: nodes[anchorIdx].z + local.z,
          details: [
            ['Kind', String(m.kind || '').replace(/[-_]/g, ' ')],
            ['Trust', String(m.trustTier || '').replace(/_/g, ' ')],
            ['Branch', m.branch || 'main'],
            ['Temperature', m.temperature || 'hot'],
            ['AST', m.drift || 'unanchored'],
            ['ID', m.shortId],
          ],
        });
        edges.push([anchorIdx, idx, 'strong']);
      });
    });
    return { mode: 'live-local', nodes, edges, mesh };
  }

  if (devices.length === 0 && deltas.length === 0) {
    const nodes = PREVIEW_NODES.map(([title, category], i) => ({
      id: `preview-${i}`,
      title,
      category,
      radius: 5.2,
      ...fibPoint(i, PREVIEW_NODES.length, 120 + (i % 3) * 26, 0.7, 0.4),
      details: [],
    }));
    return { mode: 'preview', nodes, edges: PREVIEW_EDGES, mesh };
  }

  const nodes = [];
  const edges = [];
  const deviceIndexByFp = new Map();

  // Device anchors spread on a ring.
  devices.forEach((d, i) => {
    const angle = (i / Math.max(1, devices.length)) * Math.PI * 2;
    const r = devices.length === 1 ? 0 : 130;
    const latest = deltas.find((b) => b.keyFingerprint === d.keyFingerprint);
    const memories = deltas
      .filter((b) => b.keyFingerprint === d.keyFingerprint)
      .reduce((s, b) => s + Number(b.eventCount || 0), 0);
    deviceIndexByFp.set(d.keyFingerprint, nodes.length);
    nodes.push({
      id: `dev-${d.id}`,
      title: d.name,
      category: 'device',
      radius: 8,
      x: Math.cos(angle) * r,
      y: i % 2 === 0 ? -16 : 16,
      z: Math.sin(angle) * r,
      details: [
        ['Status', d.status === 'active' ? 'Active' : 'Revoked'],
        ['Memories', String(memories)],
        ['Last sync', latest ? timeAgo(latest.createdAt) : 'Never'],
        ['Fingerprint', d.keyFingerprint],
      ],
    });
  });

  // Newest 30 encrypted bundles cluster around their device, each with one dot per memory.
  const recent = deltas.slice(0, 30);
  const perDeviceTotal = new Map();
  recent.forEach((b) => {
    perDeviceTotal.set(b.keyFingerprint, (perDeviceTotal.get(b.keyFingerprint) || 0) + 1);
  });
  const perDeviceCount = new Map();
  recent.forEach((b, i) => {
    const devIdx = deviceIndexByFp.get(b.keyFingerprint);
    const anchor = devIdx !== undefined ? nodes[devIdx] : { x: 0, y: 0, z: 0 };
    const k = perDeviceCount.get(b.keyFingerprint) || 0;
    perDeviceCount.set(b.keyFingerprint, k + 1);
    const devTotal = perDeviceTotal.get(b.keyFingerprint) || 1;
    const local = fibPoint(k, devTotal, 78 + (k % 3) * 18, 0.85, i * 0.7);
    const events = Number(b.eventCount || 0);
    const idx = nodes.length;
    const owner = devIdx !== undefined ? nodes[devIdx].title : 'Unknown device';

    nodes.push({
      id: `bnd-${b.id}`,
      title: `${events} ${events === 1 ? 'memory' : 'memories'}, ${timeAgo(b.createdAt)}`,
      category: 'bundle',
      radius: 4.6 + Math.min(4, Math.sqrt(events + 1) * 0.9),
      x: anchor.x + local.x,
      y: anchor.y + local.y,
      z: anchor.z + local.z,
      details: [
        ['Device', owner],
        ['Memories', String(events)],
        ['Size', formatBytes(bytesOf(b.ciphertextHex))],
        ['Synced', fullTimestamp(b.createdAt) || timeAgo(b.createdAt)],
        ['Digest', b.bundleDigest || ''],
      ],
    });
    if (devIdx !== undefined) edges.push([devIdx, idx, 'strong']);

    // Satellite dots: one per memory inside the encrypted bundle (contents stay private).
    const sats = Math.min(events, 10);
    for (let s = 0; s < sats; s += 1) {
      const sp = fibPoint(s, sats, 20 + (s % 2) * 6, 1, i);
      const sIdx = nodes.length;
      nodes.push({
        id: `mem-${b.id}-${s}`,
        title: '',
        category: 'memory',
        satellite: true,
        radius: 1.9,
        x: nodes[idx].x + sp.x,
        y: nodes[idx].y + sp.y,
        z: nodes[idx].z + sp.z,
        details: [],
      });
      edges.push([idx, sIdx, 'faint']);
    }
  });

  return { mode: deltas.length === 0 ? 'devices-only' : 'live', nodes, edges, mesh };
}

export default function SpatialMemoryGraph({
  devices,
  deltas,
  localMemories = null,
  activeDeviceCount,
  totalEvents,
  onConnectDevice,
  onOpenCliSetup,
  onSwitchToOverview,
  onSwitchToLog,
  onRefresh,
}) {
  const containerRef = useRef(null);
  const canvasRef = useRef(null);
  const [filter, setFilter] = useState('all');
  const [selectedId, setSelectedId] = useState(null);
  const [hover, setHover] = useState(null);
  const [interacted, setInteracted] = useState(false);
  const coarsePointer = useMemo(
    () => typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches,
    []
  );

  const cam = useRef({ yaw: 0.5, pitch: 0.28, zoom: 1, dragging: false, lastX: 0, lastY: 0, moved: false, hoverId: null });
  const model = useMemo(() => buildModel(devices, deltas, localMemories), [devices, deltas, localMemories]);

  const [themeTokens, setThemeTokens] = useState(() => readThemeTokens());
  const themeTokensRef = useRef(themeTokens);
  themeTokensRef.current = themeTokens;

  useEffect(() => {
    const syncTokens = () => setThemeTokens(readThemeTokens());
    syncTokens();
    if (typeof MutationObserver === 'undefined') return undefined;
    const observer = new MutationObserver(syncTokens);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['class'],
    });
    return () => observer.disconnect();
  }, []);

  const visibleIds = useMemo(() => {
    const ids = new Set();
    model.nodes.forEach((n) => {
      const keep =
        filter === 'all' ||
        (filter === 'devices' && n.category === 'device') ||
        (filter === 'bundles' && (n.category === 'bundle' || n.category === 'memory')) ||
        (filter === 'decisions' && n.category === 'decision') ||
        (filter === 'dead_ends' && n.category === 'dead_end') ||
        (filter === 'facts' && (n.category === 'fact' || n.category === 'verified')) ||
        (filter === 'procedures' && (n.category === 'procedure' || n.category === 'preference'));
      if (keep) ids.add(n.id);
    });
    return ids;
  }, [model.nodes, filter]);

  const selected = useMemo(() => model.nodes.find((n) => n.id === selectedId) || null, [model.nodes, selectedId]);
  const selectedLinks = useMemo(() => {
    if (!selected) return 0;
    const idx = model.nodes.indexOf(selected);
    return model.edges.filter(([a, b, kind]) => kind !== 'faint' && (a === idx || b === idx)).length;
  }, [model, selected]);

  const storage = useMemo(() => formatBytes(deltas.reduce((s, d) => s + bytesOf(d.ciphertextHex), 0)), [deltas]);
  const lastSync = deltas.length > 0 ? timeAgo(deltas[0].createdAt) : 'Never';

  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return undefined;
    const ctx = canvas.getContext('2d');
    if (!ctx) return undefined;

    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    let width = 800;
    let height = 560;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);

    const resize = () => {
      const rect = container.getBoundingClientRect();
      width = Math.max(300, rect.width);
      height = Math.max(320, rect.height);
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      if (reduced) draw();
    };

    const projected = { current: [] };

    const project = (p, yaw, pitch, zoom) => {
      const cy = Math.cos(yaw);
      const sy = Math.sin(yaw);
      const cp = Math.cos(pitch);
      const sp = Math.sin(pitch);
      const x1 = p.x * cy - p.z * sy;
      const z1 = p.x * sy + p.z * cy;
      const y1 = p.y * cp - z1 * sp;
      const z2 = p.y * sp + z1 * cp;
      const persp = 600 / Math.max(140, 600 + z2);
      const fit = (Math.min(width, height) / 560) * zoom;
      return { sx: width / 2 + x1 * persp * fit, sy: height / 2 + y1 * persp * fit, z: z2, persp, fit };
    };

    let raf = 0;
    function draw() {
      const tokens = themeTokensRef.current;
      const c = cam.current;
      if (!c.dragging && !reduced && !c.hoverId) c.yaw += 0.0016;

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);

      if (width > 0 && height > 0) {
        const glow = ctx.createRadialGradient(width / 2, height / 2, 10, width / 2, height / 2, Math.max(width, height) * 0.55);
        glow.addColorStop(0, withAlpha(tokens.primary, 0.08));
        glow.addColorStop(0.6, withAlpha(tokens.ok, 0.025));
        glow.addColorStop(1, withAlpha(tokens.surfaceLow, 0));
        ctx.fillStyle = glow;
        ctx.fillRect(0, 0, width, height);
      }

      const dim = model.mode === 'preview' ? 0.4 : 1;

      const meshPts = model.mesh.map((m) => ({
        ...project(m, c.yaw * 0.6, c.pitch * 0.6, c.zoom),
        size: m.size,
        tint: tokens[m.tintKey] || tokens.mutedForeground,
      }));
      meshPts.sort((a, b) => b.z - a.z);
      for (const m of meshPts) {
        ctx.globalAlpha = Math.max(0.05, Math.min(0.32, (300 - m.z) / 650)) * dim;
        ctx.fillStyle = m.tint;
        ctx.beginPath();
        ctx.arc(m.sx, m.sy, m.size * Math.max(0.6, m.persp * m.fit * 0.8), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;

      const pts = model.nodes.map((node, index) => ({ node, index, ...project(node, c.yaw, c.pitch, c.zoom), visible: visibleIds.has(node.id) }));
      projected.current = pts;

      const focusId = c.hoverId || selectedId;
      const focus = focusId ? pts.findIndex((p) => p.node.id === focusId) : -1;
      const near = new Set();
      if (focus >= 0) {
        near.add(focus);
        model.edges.forEach(([a, b]) => {
          if (a === focus) near.add(b);
          if (b === focus) near.add(a);
        });
      }

      for (const [ai, bi, kind] of model.edges) {
        const a = pts[ai];
        const b = pts[bi];
        if (!a?.visible || !b?.visible) continue;
        const hot = focus >= 0 && (ai === focus || bi === focus);
        ctx.beginPath();
        ctx.moveTo(a.sx, a.sy);
        ctx.lineTo(b.sx, b.sy);
        if (hot) {
          ctx.strokeStyle = withAlpha(tokens.primary, 0.85);
          ctx.lineWidth = 1.4;
        } else if (focus >= 0) {
          ctx.strokeStyle = withAlpha(tokens.mutedForeground, 0.12);
          ctx.lineWidth = 0.8;
        } else if (kind === 'faint') {
          ctx.strokeStyle = withAlpha(tokens.primary, 0.16);
          ctx.lineWidth = 0.7;
        } else {
          ctx.strokeStyle = withAlpha(tokens.primary, (0.28 * dim).toFixed(3));
          ctx.lineWidth = 1;
        }
        ctx.stroke();
      }

      const sorted = [...pts].sort((a, b) => b.z - a.z);
      for (const p of sorted) {
        if (!p.visible) continue;
        const n = p.node;
        const isSel = n.id === selectedId;
        const isHover = n.id === c.hoverId;
        const faded = focus >= 0 && !near.has(p.index);
        const color = categoryColor(n.category, tokens);
        const r = Math.max(n.satellite ? 1.2 : 3, n.radius * p.persp * Math.min(1.5, p.fit) * (isSel || isHover ? 1.35 : 1));
        if (!Number.isFinite(p.sx) || !Number.isFinite(p.sy) || !Number.isFinite(r) || r <= 0) continue;

        if (!n.satellite && !faded) {
          const halo = ctx.createRadialGradient(p.sx, p.sy, 0, p.sx, p.sy, r * 3);
          halo.addColorStop(0, withAlpha(color, isSel || isHover ? 0.34 : 0.14));
          halo.addColorStop(1, withAlpha(color, 0));
          ctx.fillStyle = halo;
          ctx.beginPath();
          ctx.arc(p.sx, p.sy, r * 3, 0, Math.PI * 2);
          ctx.fill();
        }

        ctx.globalAlpha = (faded ? 0.2 : Math.max(0.5, Math.min(1, p.persp))) * (n.satellite ? 0.75 : dim);
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(p.sx, p.sy, r, 0, Math.PI * 2);
        ctx.fill();

        if (isSel || isHover) {
          ctx.globalAlpha = 1;
          ctx.strokeStyle = tokens.foreground;
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          ctx.arc(p.sx, p.sy, r + 4, 0, Math.PI * 2);
          ctx.stroke();
        }

        const showLabel =
          n.title &&
          model.mode !== 'preview' &&
          (isSel || isHover || (focus < 0 && (n.category === 'device' || n.category === 'workstream')));
        if (showLabel) {
          ctx.globalAlpha = 1;
          ctx.font = '500 12px "Plus Jakarta Sans", system-ui, sans-serif';
          ctx.textBaseline = 'middle';
          const tw = ctx.measureText(n.title).width;
          ctx.fillStyle = withAlpha(tokens.surface, 0.92);
          ctx.fillRect(p.sx + r + 6, p.sy - 9, tw + 10, 18);
          ctx.fillStyle = isSel || isHover ? tokens.foreground : tokens.mutedForeground;
          ctx.fillText(n.title, p.sx + r + 11, p.sy);
        }
        ctx.globalAlpha = 1;
      }

      if (!reduced) raf = requestAnimationFrame(draw);
    }

    const hit = (x, y) => {
      const rect = canvas.getBoundingClientRect();
      const px = x - rect.left;
      const py = y - rect.top;
      let best = null;
      let bestD = 18;
      for (const p of projected.current) {
        if (!p.visible || p.node.satellite || model.mode === 'preview') continue;
        const d = Math.hypot(p.sx - px, p.sy - py);
        if (d < bestD) {
          bestD = d;
          best = p;
        }
      }
      return best;
    };

    const down = (e) => {
      const c = cam.current;
      c.dragging = true;
      c.moved = false;
      c.lastX = e.clientX;
      c.lastY = e.clientY;
      canvas.setPointerCapture?.(e.pointerId);
    };
    const move = (e) => {
      const c = cam.current;
      if (c.dragging) {
        const dx = e.clientX - c.lastX;
        const dy = e.clientY - c.lastY;
        if (Math.abs(dx) + Math.abs(dy) > 3) {
          c.moved = true;
          setInteracted(true);
        }
        c.yaw += dx * 0.0065;
        c.pitch = Math.max(-1.05, Math.min(1.05, c.pitch + dy * 0.0055));
        c.lastX = e.clientX;
        c.lastY = e.clientY;
        if (reduced) draw();
        return;
      }
      const h = hit(e.clientX, e.clientY);
      const next = h ? h.node.id : null;
      if (c.hoverId !== next) {
        c.hoverId = next;
        canvas.style.cursor = next ? 'pointer' : 'grab';
        setHover(next);
        if (reduced) draw();
      }
    };
    const up = (e) => {
      const c = cam.current;
      const click = c.dragging && !c.moved;
      c.dragging = false;
      canvas.releasePointerCapture?.(e.pointerId);
      if (click) {
        const h = hit(e.clientX, e.clientY);
        setSelectedId(h ? h.node.id : null);
        if (h) setInteracted(true);
        if (reduced) draw();
      }
    };
    const wheel = (e) => {
      e.preventDefault();
      const c = cam.current;
      c.zoom = Math.max(0.6, Math.min(2.2, c.zoom - e.deltaY * 0.0009));
      setInteracted(true);
      if (reduced) draw();
    };

    const ro = new ResizeObserver(resize);
    resize();
    ro.observe(container);
    canvas.addEventListener('pointerdown', down);
    canvas.addEventListener('pointermove', move);
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('pointercancel', up);
    canvas.addEventListener('wheel', wheel, { passive: false });
    draw();

    return () => {
      if (raf) cancelAnimationFrame(raf);
      ro.disconnect();
      canvas.removeEventListener('pointerdown', down);
      canvas.removeEventListener('pointermove', move);
      canvas.removeEventListener('pointerup', up);
      canvas.removeEventListener('pointercancel', up);
      canvas.removeEventListener('wheel', wheel);
    };
  }, [model, visibleIds, selectedId, themeTokens]);

  const zoomBy = (d) => {
    cam.current.zoom = Math.max(0.6, Math.min(2.2, cam.current.zoom + d));
  };
  const reset = () => {
    Object.assign(cam.current, { yaw: 0.5, pitch: 0.28, zoom: 1 });
    setSelectedId(null);
  };

  const filters =
    model.mode === 'preview'
      ? []
      : model.mode === 'live-local'
        ? [
            { id: 'all', label: 'All' },
            { id: 'decisions', label: 'Decisions' },
            { id: 'dead_ends', label: 'Dead ends' },
            { id: 'facts', label: 'Facts' },
            { id: 'procedures', label: 'Procedures' },
          ]
        : [
            { id: 'all', label: 'All' },
            { id: 'devices', label: 'Devices' },
            { id: 'bundles', label: 'Memories' },
          ];

  const hoverNode = hover && hover !== selectedId ? model.nodes.find((n) => n.id === hover) : null;

  const selectedBadgeVariant =
    selected?.category === 'dead_end'
      ? 'bad'
      : selected?.category === 'fact' || selected?.category === 'verified' || selected?.category === 'device'
        ? 'ok'
        : selected?.category === 'procedure' || selected?.category === 'preference'
          ? 'warn'
          : selected?.category === 'decision' || selected?.category === 'bundle' || selected?.category === 'memory'
            ? 'accent'
            : 'default';

  const selectedBadgeLabel =
    selected?.category === 'device'
      ? 'Device'
      : selected?.category === 'dead_end'
        ? 'Dead end'
        : selected?.category === 'decision'
          ? 'Decision'
          : selected?.category === 'fact' || selected?.category === 'verified'
            ? 'Fact'
            : selected?.category === 'procedure' || selected?.category === 'preference'
              ? 'Procedure'
              : selected?.category === 'workstream'
                ? 'Workstream'
                : 'Synced memories';

  return (
    <div className="flex h-full min-h-screen lg:min-h-0 flex-1 flex-col bg-background">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border/60 px-5 sm:px-8 pt-7 pb-5 bg-background">
        <div className="flex flex-wrap items-center gap-4">
          <h1 className="text-[1.5rem] font-medium tracking-[-0.03em] text-foreground">Memory Space</h1>
          {filters.length > 0 && (
            <>
              <div className="hidden sm:block h-4 w-px bg-border/60" aria-hidden="true" />
              <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Filter">
                {filters.map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    aria-pressed={filter === f.id}
                    onClick={() => setFilter(f.id)}
                    className={`h-7 rounded-full px-3 text-[0.75rem] font-medium transition-colors cursor-pointer ${
                      filter === f.id
                        ? 'bg-primary-container text-on-primary-container'
                        : 'text-muted-foreground hover:text-foreground hover:bg-surface'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </>
          )}
        </div>

        <div className="flex items-center gap-2">
          <div className="inline-flex items-center gap-0.5 rounded-full border border-border/70 bg-surface-low p-1" role="group" aria-label="View">
            {onSwitchToOverview && (
              <button type="button" aria-pressed="false" onClick={onSwitchToOverview} className="inline-flex h-7 items-center gap-1.5 rounded-full px-3 text-[0.75rem] font-medium text-muted-foreground hover:text-foreground transition-colors cursor-pointer">
                <LayoutGrid size={13} strokeWidth={1.8} aria-hidden="true" />
                <span>Overview</span>
              </button>
            )}
            <button type="button" aria-pressed="true" className="inline-flex h-7 items-center gap-1.5 rounded-full bg-primary-container px-3 text-[0.75rem] font-medium text-on-primary-container cursor-pointer">
              <Network size={13} strokeWidth={1.8} aria-hidden="true" />
              <span>Map</span>
            </button>
            <button type="button" aria-pressed="false" onClick={onSwitchToLog} className="inline-flex h-7 items-center gap-1.5 rounded-full px-3 text-[0.75rem] font-medium text-muted-foreground hover:text-foreground transition-colors cursor-pointer">
              <List size={13} strokeWidth={1.8} aria-hidden="true" />
              <span>Log</span>
            </button>
          </div>
          <Button variant="ghost" size="icon" onClick={onRefresh} aria-label="Refresh">
            <RefreshCw size={15} strokeWidth={1.75} aria-hidden="true" />
          </Button>
          <Button variant="primary" size="sm" onClick={onConnectDevice}>
            <Plus size={14} strokeWidth={2} aria-hidden="true" />
            <span>Connect device</span>
          </Button>
        </div>
      </header>

      <div className="relative flex flex-1 min-h-[420px] overflow-hidden bg-surface-low">
        <div ref={containerRef} className="relative flex-1 overflow-hidden">
          <canvas
            ref={canvasRef}
            className="block h-full w-full touch-none cursor-grab active:cursor-grabbing"
            aria-label="3D map of your synced devices and memories"
          />

          {model.mode === 'preview' && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center px-6 bg-surface-low/80 backdrop-blur-xs">
              <div className="pointer-events-auto max-w-[23.75rem] rounded-card border border-border/70 bg-background/95 p-6 text-center">
                <h2 className="text-[1.25rem] font-medium tracking-[-0.02em] text-foreground">Your memory map is empty</h2>
                <p className="mt-2 text-[0.875rem] text-muted-foreground leading-relaxed">
                  Connect a device and run a sync. Every memory your AI tools save will appear here.
                </p>
                <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
                  <Button variant="primary" onClick={onConnectDevice}>
                    <Plus size={15} strokeWidth={2} aria-hidden="true" />
                    <span>Connect device</span>
                  </Button>
                  <Button variant="ghost" onClick={onOpenCliSetup}>Setup guide</Button>
                </div>
                <p className="mt-5 text-[0.75rem] text-muted-foreground">Preview shown in the background.</p>
              </div>
            </div>
          )}

          {model.mode === 'devices-only' && (
            <div className="pointer-events-none absolute left-1/2 top-6 -translate-x-1/2 rounded-full border border-border/70 bg-surface/92 backdrop-blur-md px-4 py-2 text-[0.8125rem] text-muted-foreground">
              No memories yet. Run <code className="text-primary">vigill remote sync</code> on a device.
            </div>
          )}

          {model.mode !== 'preview' && !interacted && (
            <div className="pointer-events-none absolute left-4 sm:left-6 bottom-4 text-[0.75rem] text-muted-foreground">
              {coarsePointer ? 'Drag to rotate. Tap a node for details.' : 'Drag to rotate. Scroll to zoom. Click a node for details.'}
            </div>
          )}

          {hoverNode && hoverNode.title && (
            <div className="pointer-events-none absolute right-4 top-4 rounded-full border border-border/70 bg-surface/92 backdrop-blur-md px-3 py-1.5 text-[0.75rem] text-foreground">
              {hoverNode.title}
            </div>
          )}

          {model.mode !== 'preview' && !hoverNode && (
            <div className="pointer-events-none absolute right-4 sm:right-6 top-4 flex flex-wrap items-center gap-3.5 text-[0.75rem] text-muted-foreground">
              {model.mode === 'live-local' ? (
                <>
                  <span className="inline-flex items-center gap-1.5">
                    <span aria-hidden="true" className="h-2.5 w-2.5 rounded-full bg-primary" />
                    <span>Decisions</span>
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span aria-hidden="true" className="h-2.5 w-2.5 rounded-full bg-destructive" />
                    <span>Dead ends</span>
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span aria-hidden="true" className="h-2.5 w-2.5 rounded-full bg-ok" />
                    <span>Facts</span>
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span aria-hidden="true" className="h-2.5 w-2.5 rounded-full bg-warn" />
                    <span>Procedures</span>
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span aria-hidden="true" className="h-2.5 w-2.5 rounded-full bg-muted-foreground" />
                    <span>Other</span>
                  </span>
                </>
              ) : (
                <>
                  <span className="inline-flex items-center gap-1.5">
                    <span aria-hidden="true" className="h-2.5 w-2.5 rounded-full bg-ok" />
                    <span>Devices</span>
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span aria-hidden="true" className="h-2.5 w-2.5 rounded-full bg-primary" />
                    <span>Synced memories</span>
                  </span>
                </>
              )}
            </div>
          )}
        </div>

        {selected && (
          <aside
            className="absolute inset-y-0 right-0 z-10 w-full sm:w-[320px] border-l border-border/70 bg-background px-5 py-5 flex flex-col gap-5 animate-swap-in"
            aria-label="Node details"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <Badge variant={selectedBadgeVariant}>
                  {selectedBadgeLabel}
                </Badge>
                <h2 className="mt-2.5 text-[1rem] font-medium tracking-[-0.02em] text-foreground leading-snug break-words">
                  {selected.title}
                </h2>
              </div>
              <button
                type="button"
                aria-label="Close details"
                onClick={() => setSelectedId(null)}
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-surface hover:text-foreground transition-colors cursor-pointer"
              >
                <X size={15} strokeWidth={1.75} aria-hidden="true" />
              </button>
            </div>

            <dl className="divide-y divide-border/60 border-y border-border/60 text-[0.8125rem]">
              {selected.details.map(([k, v]) => (
                <div key={k} className="flex items-start justify-between gap-4 py-2.5">
                  <dt className="text-muted-foreground shrink-0">{k}</dt>
                  <dd className={`text-right break-all ${/Digest|Fingerprint/.test(k) ? 'font-mono text-[0.6875rem] text-primary' : 'text-foreground'}`}>
                    {v}
                  </dd>
                </div>
              ))}
              <div className="flex items-center justify-between gap-4 py-2.5">
                <dt className="text-muted-foreground">Links</dt>
                <dd className="font-mono text-[0.75rem] text-foreground tabular-nums">{selectedLinks}</dd>
              </div>
            </dl>
            <p className="text-[0.75rem] text-muted-foreground leading-relaxed">
              Memory contents are encrypted on your device. Only counts and timing are visible here.
            </p>
          </aside>
        )}
      </div>

      <footer className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-border/60 bg-background px-5 sm:px-8 py-3">
        <dl className="grid grid-cols-2 gap-x-6 gap-y-1.5 sm:flex sm:flex-wrap sm:items-center sm:gap-0 sm:divide-x sm:divide-border/60">
          {[
            ['Memories', totalEvents],
            ['Synced bundles', deltas.length],
            ['Active devices', activeDeviceCount],
            ['Storage', storage],
            ['Last sync', lastSync],
          ].map(([label, value], i) => (
            <div key={label} className={`flex items-baseline gap-2 ${i === 0 ? 'sm:pr-5' : 'sm:px-5'}`}>
              <dt className="order-2 text-[0.75rem] text-muted-foreground">{label}</dt>
              <dd className={`order-1 font-mono text-[0.875rem] font-semibold tabular-nums ${label === 'Last sync' ? 'text-primary' : 'text-foreground'}`}>
                {value}
              </dd>
            </div>
          ))}
        </dl>
        <div className="hidden sm:flex items-center gap-1">
          <Button variant="ghost" size="icon" onClick={() => zoomBy(0.2)} aria-label="Zoom in">
            <ZoomIn size={15} strokeWidth={1.75} aria-hidden="true" />
          </Button>
          <Button variant="ghost" size="icon" onClick={() => zoomBy(-0.2)} aria-label="Zoom out">
            <ZoomOut size={15} strokeWidth={1.75} aria-hidden="true" />
          </Button>
          <Button variant="ghost" size="icon" onClick={reset} aria-label="Reset view">
            <RotateCcw size={15} strokeWidth={1.75} aria-hidden="true" />
          </Button>
        </div>
      </footer>
    </div>
  );
}
