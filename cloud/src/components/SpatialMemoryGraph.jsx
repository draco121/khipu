import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Clock,
  HardDrive,
  Laptop,
  List,
  Network,
  Plus,
  RefreshCw,
  RotateCcw,
  TerminalSquare,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { Button } from './ui/Button.jsx';
import { Badge } from './ui/Badge.jsx';

const SAMPLE_NODES = [
  { id: 's-1', title: 'Stripe outbox pattern', category: 'decision', source: 'Claude Code', device: 'fedora', age: '2m ago', events: 6, size: '2.4 KB', digest: 'a81f4c92e03b7d12' },
  { id: 's-2', title: 'Avoid PgBouncer prepared stmts', category: 'dead_end', source: 'Claude Code', device: 'fedora', age: '8m ago', events: 4, size: '1.8 KB', digest: '4e09b2c17f55a018' },
  { id: 's-3', title: 'Refund webhook handler', category: 'decision', source: 'Codex CLI', device: 'macbook-pro', age: '14m ago', events: 5, size: '2.1 KB', digest: '72dc1104a89e33b7' },
  { id: 's-4', title: 'Auth refresh token rotation', category: 'decision', source: 'Cursor', device: 'macbook-pro', age: '42m ago', events: 7, size: '3.2 KB', digest: '90ef34b2c71a884d' },
  { id: 's-5', title: 'Redis pubsub dropped reconnects', category: 'dead_end', source: 'Antigravity', device: 'fedora', age: '1h ago', events: 3, size: '1.3 KB', digest: '3c19e6b4f092117a' },
  { id: 's-6', title: 'SQLite WAL mode for local cache', category: 'decision', source: 'Claude Code', device: 'fedora', age: '2h ago', events: 5, size: '2.0 KB', digest: 'd5a701c8e22b4f90' },
  { id: 's-7', title: 'Skip full-table LIKE scans', category: 'dead_end', source: 'Codex CLI', device: 'macbook-pro', age: '3h ago', events: 4, size: '1.5 KB', digest: 'f1298ac03b66e21c' },
  { id: 's-8', title: 'Idempotency key header contract', category: 'decision', source: 'Cursor', device: 'fedora', age: '4h ago', events: 8, size: '3.6 KB', digest: '55ab8e0d941c77f2' },
  { id: 's-9', title: 'Retry backoff capped at 30s', category: 'decision', source: 'Antigravity', device: 'macbook-pro', age: '5h ago', events: 3, size: '1.2 KB', digest: '18cd47e2a00395bf' },
  { id: 's-10', title: 'OAuth state cookie SameSite Lax', category: 'decision', source: 'Claude Code', device: 'fedora', age: '1d ago', events: 6, size: '2.7 KB', digest: '64ea2f81b39d0c4e' },
  { id: 's-11', title: 'Drop deprecated v1 billing route', category: 'decision', source: 'Codex CLI', device: 'macbook-pro', age: '1d ago', events: 4, size: '1.6 KB', digest: '8b30f124c98e5502' },
  { id: 's-12', title: 'CORS wildcard fails credentials', category: 'dead_end', source: 'Cursor', device: 'fedora', age: '2d ago', events: 2, size: '0.9 KB', digest: '2f9c04da61e73b88' },
  { id: 's-13', title: 'Device revocation blocks sync', category: 'decision', source: 'Antigravity', device: 'fedora', age: '2d ago', events: 5, size: '2.2 KB', digest: 'c742a9e01d8b3f16' },
  { id: 's-14', title: 'Deterministic JSON key sorting', category: 'decision', source: 'Claude Code', device: 'macbook-pro', age: '3d ago', events: 4, size: '1.9 KB', digest: '0d8e77f2a5b14c39' },
  { id: 's-15', title: 'Keep draft branches isolated', category: 'decision', source: 'Codex CLI', device: 'fedora', age: '4d ago', events: 3, size: '1.4 KB', digest: 'e91b6c304f7a2d55' },
  { id: 's-16', title: 'Never cache 401 token responses', category: 'dead_end', source: 'Cursor', device: 'macbook-pro', age: '5d ago', events: 2, size: '1.0 KB', digest: 'b4602e19c3d87a01' },
];

const SAMPLE_EDGES = [
  [0, 1], [0, 2], [0, 7], [1, 4], [2, 7], [2, 8],
  [3, 9], [3, 11], [3, 15], [4, 5], [5, 6], [6, 7],
  [8, 10], [9, 12], [10, 14], [12, 13], [13, 14], [5, 13],
];

const CATEGORY_COLOR = {
  decision: '#F5B942',
  dead_end: '#F87171',
  device: '#34D399',
  bundle: '#5CC8FF',
};

function seededRandom(seed) {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

function shortAge(iso) {
  if (!iso) return 'Just now';
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return 'Recent';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return `${diffSec}s ago`;
  const min = Math.floor(diffSec / 60);
  if (min < 60) return `${min}m ago`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}h ago`;
  return `${Math.floor(hr / 24)}d ago`;
}

function formatBytes(hex) {
  const bytes = Math.floor((hex?.length || 0) / 2);
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${bytes} B`;
}

function buildGraphModel(devices, deltas) {
  const hasRealData = deltas.length > 0 || devices.length > 0;
  const rand = seededRandom(4219);

  // Ambient 3D dot mesh manifold (Fibonacci sphere shell + inner orbital dust)
  const meshPoints = [];
  const shellCount = 190;
  for (let i = 0; i < shellCount; i += 1) {
    const phi = Math.acos(1 - (2 * (i + 0.5)) / shellCount);
    const theta = Math.PI * (1 + Math.sqrt(5)) * i;
    const r = 215 + (rand() - 0.5) * 48;
    meshPoints.push({
      x: r * Math.sin(phi) * Math.cos(theta),
      y: r * Math.cos(phi) * 0.78,
      z: r * Math.sin(phi) * Math.sin(theta),
      size: 0.9 + rand() * 1.15,
      tint: i % 5 === 0 ? '#5CC8FF' : i % 11 === 0 ? '#F5B942' : '#7C859E',
    });
  }

  if (!hasRealData) {
    const nodes = SAMPLE_NODES.map((item, idx) => {
      const phi = Math.acos(1 - (2 * (idx + 0.5)) / SAMPLE_NODES.length);
      const theta = Math.PI * (1 + Math.sqrt(5)) * idx + 0.4;
      const r = 128 + (idx % 3) * 26;
      return {
        ...item,
        x: r * Math.sin(phi) * Math.cos(theta),
        y: r * Math.cos(phi) * 0.68,
        z: r * Math.sin(phi) * Math.sin(theta),
        radius: item.category === 'decision' ? 5.6 : 5,
      };
    });
    return { isSample: true, nodes, edges: SAMPLE_EDGES, meshPoints };
  }

  const fpToName = new Map();
  devices.forEach((d) => {
    if (d.keyFingerprint) fpToName.set(d.keyFingerprint, d.name);
  });

  const nodes = [];
  const edges = [];

  // Device anchor nodes
  devices.forEach((d, idx) => {
    const angle = (idx / Math.max(1, devices.length)) * Math.PI * 2;
    const r = devices.length === 1 ? 0 : 95;
    nodes.push({
      id: `dev-${d.id}`,
      title: d.name,
      category: 'device',
      source: d.platform || 'Device',
      device: d.name,
      age: shortAge(d.lastSyncAt),
      events: deltas.filter((b) => b.keyFingerprint === d.keyFingerprint).reduce((s, b) => s + Number(b.eventCount || 0), 0),
      size: d.status === 'active' ? 'Active' : 'Revoked',
      digest: d.keyFingerprint || d.id,
      x: Math.cos(angle) * r,
      y: (idx % 2 === 0 ? -18 : 18),
      z: Math.sin(angle) * r,
      radius: 7.2,
      fp: d.keyFingerprint,
    });
  });

  // Up to 24 newest encrypted memory bundles arranged around their origin device
  const recentDeltas = deltas.slice(0, 24);
  const devIndexByFp = new Map();
  nodes.forEach((n, i) => {
    if (n.fp && !devIndexByFp.has(n.fp)) devIndexByFp.set(n.fp, i);
  });

  recentDeltas.forEach((b, idx) => {
    const phi = Math.acos(1 - (2 * (idx + 0.5)) / Math.max(1, recentDeltas.length));
    const theta = Math.PI * (1 + Math.sqrt(5)) * idx;
    const r = 135 + (idx % 3) * 28;
    const nodeIdx = nodes.length;
    const originName = fpToName.get(b.keyFingerprint) || `Key ${String(b.keyFingerprint || '').slice(0, 8)}`;

    nodes.push({
      id: `bnd-${b.id}`,
      title: `Memory bundle #${recentDeltas.length - idx}`,
      category: idx === 0 ? 'decision' : 'bundle',
      source: originName,
      device: originName,
      age: shortAge(b.createdAt),
      events: Number(b.eventCount || 0),
      size: formatBytes(b.ciphertextHex),
      digest: b.bundleDigest || '',
      x: r * Math.sin(phi) * Math.cos(theta),
      y: r * Math.cos(phi) * 0.72,
      z: r * Math.sin(phi) * Math.sin(theta),
      radius: 4.5 + Math.min(3.5, Math.sqrt(Number(b.eventCount || 1)) * 0.65),
    });

    const devIdx = devIndexByFp.get(b.keyFingerprint);
    if (devIdx !== undefined) {
      edges.push([devIdx, nodeIdx]);
    }
    if (idx > 0 && nodeIdx - 1 >= devices.length) {
      edges.push([nodeIdx - 1, nodeIdx]);
    }
  });

  if (devices.length > 1) {
    for (let i = 0; i < devices.length - 1; i += 1) {
      edges.push([i, i + 1]);
    }
  }

  return { isSample: false, nodes, edges, meshPoints };
}

export default function SpatialMemoryGraph({
  devices,
  deltas,
  activeDeviceCount,
  totalEvents,
  onConnectDevice,
  onSwitchToLog,
  onRefresh,
}) {
  const containerRef = useRef(null);
  const canvasRef = useRef(null);
  const [filter, setFilter] = useState('all');
  const [selectedId, setSelectedId] = useState(null);
  const [hoveredLabel, setHoveredLabel] = useState(null);

  const cameraRef = useRef({
    yaw: 0.45,
    pitch: 0.24,
    zoom: 1,
    dragging: false,
    lastX: 0,
    lastY: 0,
    moved: false,
    hoverId: null,
  });

  const model = useMemo(() => buildGraphModel(devices, deltas), [devices, deltas]);

  const filteredNodeIds = useMemo(() => {
    const ids = new Set();
    model.nodes.forEach((n) => {
      if (filter === 'all') {
        ids.add(n.id);
      } else if (filter === 'decisions' && (n.category === 'decision' || n.category === 'bundle')) {
        ids.add(n.id);
      } else if (filter === 'dead_ends' && n.category === 'dead_end') {
        ids.add(n.id);
      } else if (filter === 'devices' && n.category === 'device') {
        ids.add(n.id);
      }
    });
    return ids;
  }, [model.nodes, filter]);

  const selectedNode = useMemo(
    () => model.nodes.find((n) => n.id === selectedId) || null,
    [model.nodes, selectedId]
  );

  const selectedConnections = useMemo(() => {
    if (!selectedNode) return 0;
    const idx = model.nodes.findIndex((n) => n.id === selectedNode.id);
    if (idx < 0) return 0;
    return model.edges.filter(([a, b]) => a === idx || b === idx).length;
  }, [model.nodes, model.edges, selectedNode]);

  const totalStorage = useMemo(() => {
    const bytes = deltas.reduce((sum, d) => sum + Math.floor((d.ciphertextHex?.length || 0) / 2), 0);
    if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
    if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${bytes} B`;
  }, [deltas]);

  const latestSyncLabel = useMemo(() => {
    if (deltas.length > 0) return shortAge(deltas[0].createdAt);
    const active = devices.find((d) => d.lastSyncAt);
    return active ? shortAge(active.lastSyncAt) : 'Waiting';
  }, [deltas, devices]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return undefined;

    const ctx = canvas.getContext('2d');
    if (!ctx) return undefined;

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let width = 800;
    let height = 560;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);

    const resize = () => {
      const rect = container.getBoundingClientRect();
      width = Math.max(320, rect.width);
      height = Math.max(380, rect.height);
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
    };

    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(container);

    const projectedNodesRef = { current: [] };

    const project = (p, yaw, pitch, zoom) => {
      const cosY = Math.cos(yaw);
      const sinY = Math.sin(yaw);
      const cosP = Math.cos(pitch);
      const sinP = Math.sin(pitch);

      const x1 = p.x * cosY - p.z * sinY;
      const z1 = p.x * sinY + p.z * cosY;
      const y1 = p.y * cosP - z1 * sinP;
      const z2 = p.y * sinP + z1 * cosP;

      const fov = 560 * zoom;
      const dist = 560;
      const scale = fov / Math.max(120, dist + z2);
      return {
        sx: width * 0.5 + x1 * scale,
        sy: height * 0.49 + y1 * scale,
        z: z2,
        scale,
      };
    };

    let rafId = 0;

    const draw = () => {
      const cam = cameraRef.current;
      if (!cam.dragging && !prefersReduced && !cam.hoverId) {
        cam.yaw += 0.0018;
      }

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);

      // Subtle atmospheric depth vignette
      const grad = ctx.createRadialGradient(
        width * 0.5,
        height * 0.48,
        10,
        width * 0.5,
        height * 0.48,
        Math.max(width, height) * 0.52
      );
      grad.addColorStop(0, 'rgba(92, 200, 255, 0.06)');
      grad.addColorStop(0.55, 'rgba(245, 185, 66, 0.025)');
      grad.addColorStop(1, 'rgba(9, 10, 15, 0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, width, height);

      // Draw 3D ambient dot mesh manifold
      const projectedMesh = model.meshPoints.map((pt) => ({
        ...project(pt, cam.yaw * 0.65, cam.pitch * 0.65, cam.zoom),
        size: pt.size,
        tint: pt.tint,
      }));
      projectedMesh.sort((a, b) => b.z - a.z);

      for (const mp of projectedMesh) {
        const depthAlpha = Math.max(0.06, Math.min(0.42, (280 - mp.z) / 560));
        ctx.globalAlpha = depthAlpha;
        ctx.fillStyle = mp.tint;
        ctx.beginPath();
        ctx.arc(mp.sx, mp.sy, mp.size * Math.max(0.55, mp.scale * 0.85), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;

      // Project graph nodes
      const projected = model.nodes.map((node, index) => ({
        node,
        index,
        ...project(node, cam.yaw, cam.pitch, cam.zoom),
        visible: filteredNodeIds.has(node.id),
      }));
      projectedNodesRef.current = projected;

      const activeFocusId = cam.hoverId || selectedId;
      const focusIndex = activeFocusId
        ? projected.findIndex((p) => p.node.id === activeFocusId)
        : -1;
      const connectedSet = new Set();
      if (focusIndex >= 0) {
        connectedSet.add(focusIndex);
        model.edges.forEach(([a, b]) => {
          if (a === focusIndex) connectedSet.add(b);
          if (b === focusIndex) connectedSet.add(a);
        });
      }

      // Draw edges
      for (const [aIdx, bIdx] of model.edges) {
        const a = projected[aIdx];
        const b = projected[bIdx];
        if (!a || !b || (!a.visible && !b.visible)) continue;

        const isHighlighted =
          focusIndex >= 0 && (aIdx === focusIndex || bIdx === focusIndex);
        const dimmed = focusIndex >= 0 && !isHighlighted;

        ctx.beginPath();
        ctx.moveTo(a.sx, a.sy);
        ctx.lineTo(b.sx, b.sy);

        if (isHighlighted) {
          ctx.strokeStyle = 'rgba(245, 185, 66, 0.72)';
          ctx.lineWidth = 1.5;
        } else if (dimmed) {
          ctx.strokeStyle = 'rgba(124, 133, 158, 0.08)';
          ctx.lineWidth = 0.8;
        } else {
          const avgScale = (a.scale + b.scale) * 0.5;
          const alpha = Math.max(0.11, Math.min(0.32, avgScale * 0.25));
          ctx.strokeStyle = `rgba(92, 200, 255, ${alpha.toFixed(3)})`;
          ctx.lineWidth = 1;
        }
        ctx.stroke();
      }

      // Depth-sort nodes back to front
      const sorted = [...projected].sort((a, b) => b.z - a.z);
      for (const item of sorted) {
        if (!item.visible) continue;
        const isSelected = item.node.id === selectedId;
        const isHovered = item.node.id === cam.hoverId;
        const isConnected = focusIndex >= 0 && connectedSet.has(item.index);
        const dimmed = focusIndex >= 0 && !isConnected;
        const color = CATEGORY_COLOR[item.node.category] || '#5CC8FF';
        const r = Math.max(3, item.node.radius * item.scale * (isSelected || isHovered ? 1.38 : 1));

        // Soft static outer halo for active/front nodes
        if (!dimmed && (isSelected || isHovered || item.scale > 0.92)) {
          const halo = ctx.createRadialGradient(item.sx, item.sy, 0, item.sx, item.sy, r * 3.1);
          halo.addColorStop(0, `${color}${isSelected || isHovered ? '55' : '28'}`);
          halo.addColorStop(1, 'rgba(9, 10, 15, 0)');
          ctx.fillStyle = halo;
          ctx.beginPath();
          ctx.arc(item.sx, item.sy, r * 3.1, 0, Math.PI * 2);
          ctx.fill();
        }

        ctx.globalAlpha = dimmed ? 0.22 : Math.max(0.45, Math.min(1, item.scale));
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(item.sx, item.sy, r, 0, Math.PI * 2);
        ctx.fill();

        // Crisp subtle ring on selected node
        if (isSelected || isHovered) {
          ctx.strokeStyle = '#F4F6FB';
          ctx.lineWidth = 1.25;
          ctx.beginPath();
          ctx.arc(item.sx, item.sy, r + 4, 0, Math.PI * 2);
          ctx.stroke();
        }

        // Clean label for key foreground nodes or hovered/selected node
        if (isSelected || isHovered || (focusIndex < 0 && item.scale > 1.04 && item.index < 6)) {
          ctx.font = '500 11.5px Inter, system-ui, sans-serif';
          ctx.fillStyle = isSelected || isHovered ? '#F4F6FB' : 'rgba(184, 192, 212, 0.78)';
          ctx.textBaseline = 'middle';
          ctx.fillText(item.node.title, item.sx + r + 8, item.sy);
        }
        ctx.globalAlpha = 1;
      }

      if (!prefersReduced) {
        rafId = window.requestAnimationFrame(draw);
      }
    };

    const findHit = (clientX, clientY) => {
      const rect = canvas.getBoundingClientRect();
      const x = clientX - rect.left;
      const y = clientY - rect.top;
      let best = null;
      let bestDist = 20;
      for (const item of projectedNodesRef.current) {
        if (!item.visible) continue;
        const dist = Math.hypot(item.sx - x, item.sy - y);
        if (dist < bestDist) {
          bestDist = dist;
          best = item;
        }
      }
      return best;
    };

    const onPointerDown = (e) => {
      const cam = cameraRef.current;
      cam.dragging = true;
      cam.moved = false;
      cam.lastX = e.clientX;
      cam.lastY = e.clientY;
      canvas.setPointerCapture?.(e.pointerId);
    };

    const onPointerMove = (e) => {
      const cam = cameraRef.current;
      if (cam.dragging) {
        const dx = e.clientX - cam.lastX;
        const dy = e.clientY - cam.lastY;
        if (Math.abs(dx) + Math.abs(dy) > 3) cam.moved = true;
        cam.yaw += dx * 0.0065;
        cam.pitch = Math.max(-1.05, Math.min(1.05, cam.pitch + dy * 0.0055));
        cam.lastX = e.clientX;
        cam.lastY = e.clientY;
        if (prefersReduced) draw();
        return;
      }
      const hit = findHit(e.clientX, e.clientY);
      const nextHover = hit ? hit.node.id : null;
      if (cam.hoverId !== nextHover) {
        cam.hoverId = nextHover;
        canvas.style.cursor = nextHover ? 'pointer' : 'grab';
        setHoveredLabel(
          hit
            ? {
                title: hit.node.title,
                source: hit.node.source,
                x: Math.min(width - 210, Math.max(16, hit.sx + 16)),
                y: Math.max(16, hit.sy - 26),
              }
            : null
        );
        if (prefersReduced) draw();
      }
    };

    const onPointerUp = (e) => {
      const cam = cameraRef.current;
      const wasClick = cam.dragging && !cam.moved;
      cam.dragging = false;
      canvas.releasePointerCapture?.(e.pointerId);
      if (wasClick) {
        const hit = findHit(e.clientX, e.clientY);
        setSelectedId(hit ? hit.node.id : null);
        if (prefersReduced) draw();
      }
    };

    const onWheel = (e) => {
      e.preventDefault();
      const cam = cameraRef.current;
      cam.zoom = Math.max(0.65, Math.min(1.8, cam.zoom - e.deltaY * 0.0008));
      if (prefersReduced) draw();
    };

    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerup', onPointerUp);
    canvas.addEventListener('pointercancel', onPointerUp);
    canvas.addEventListener('wheel', onWheel, { passive: false });

    draw();

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      ro.disconnect();
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerup', onPointerUp);
      canvas.removeEventListener('pointercancel', onPointerUp);
      canvas.removeEventListener('wheel', onWheel);
    };
  }, [model, filteredNodeIds, selectedId]);

  function zoomBy(delta) {
    cameraRef.current.zoom = Math.max(0.65, Math.min(1.8, cameraRef.current.zoom + delta));
  }

  function resetCamera() {
    cameraRef.current.yaw = 0.45;
    cameraRef.current.pitch = 0.24;
    cameraRef.current.zoom = 1;
    setSelectedId(null);
  }

  const filterItems = model.isSample
    ? [
        { id: 'all', label: 'All' },
        { id: 'decisions', label: 'Decisions' },
        { id: 'dead_ends', label: 'Dead ends' },
      ]
    : [
        { id: 'all', label: 'All' },
        { id: 'devices', label: 'Devices' },
        { id: 'decisions', label: 'Bundles' },
      ];

  return (
    <div className="flex h-full min-h-[calc(100vh-0px)] flex-col bg-paper">
      {/* Minimal top bar over the spatial canvas */}
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-rule px-6 py-3.5 obsidian-bar">
        <div className="flex flex-wrap items-center gap-4">
          <div className="flex items-center gap-2.5">
            <h1 className="font-display text-[18px] font-semibold text-ink">Memory Space</h1>
            {model.isSample && <Badge variant="accent">Sample map</Badge>}
          </div>

          <div className="h-4 w-px bg-rule hidden sm:block" aria-hidden="true" />

          <div className="flex items-center gap-1" role="group" aria-label="Filter memory nodes">
            {filterItems.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setFilter(item.id)}
                className={`h-7 rounded-[4px] px-2.5 text-[12px] font-medium transition-colors cursor-pointer ${
                  filter === item.id
                    ? 'bg-paper-2 text-ink border border-rule-2'
                    : 'text-muted hover:text-ink border border-transparent'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-2">
          <div
            className="inline-flex items-center rounded-[6px] border border-rule bg-paper-3 p-0.5"
            role="group"
            aria-label="Switch overview mode"
          >
            <button
              type="button"
              aria-pressed="true"
              className="inline-flex h-7 items-center gap-1.5 rounded-[4px] bg-paper-2 px-2.5 text-[12px] font-medium text-ink cursor-pointer"
            >
              <Network size={13} strokeWidth={1.8} aria-hidden="true" />
              <span>Graph</span>
            </button>
            <button
              type="button"
              aria-pressed="false"
              onClick={onSwitchToLog}
              className="inline-flex h-7 items-center gap-1.5 rounded-[4px] px-2.5 text-[12px] font-medium text-muted hover:text-ink transition-colors cursor-pointer"
            >
              <List size={13} strokeWidth={1.8} aria-hidden="true" />
              <span>Log</span>
            </button>
          </div>

          <Button
            variant="ghost"
            size="icon"
            onClick={onRefresh}
            aria-label="Refresh workspace"
            title="Refresh"
          >
            <RefreshCw size={15} strokeWidth={1.75} aria-hidden="true" />
          </Button>

          <Button variant="primary" size="sm" onClick={onConnectDevice}>
            <Plus size={14} strokeWidth={2} aria-hidden="true" />
            <span>Connect device</span>
          </Button>
        </div>
      </header>

      {/* Main 3D dot mesh canvas stage */}
      <div className="relative flex flex-1 min-h-[460px] overflow-hidden">
        <div ref={containerRef} className="relative flex-1 overflow-hidden">
          <canvas
            ref={canvasRef}
            className="block h-full w-full touch-none cursor-grab active:cursor-grabbing"
            aria-label="Interactive 3D spatial memory graph showing connected facts and devices"
          />

          {/* Subtle drag hint */}
          <div className="pointer-events-none absolute left-6 bottom-4 text-[12px] text-muted/80">
            Drag to orbit. Scroll to zoom. Click any node to inspect.
          </div>

          {/* Crisp hover tooltip */}
          {hoveredLabel && hoveredLabel.title !== selectedNode?.title && (
            <div
              className="pointer-events-none absolute z-10 max-w-[240px] rounded-[6px] border border-rule-2 bg-paper-2/95 px-2.5 py-1.5 backdrop-blur-sm"
              style={{ left: hoveredLabel.x, top: hoveredLabel.y }}
            >
              <div className="text-[12px] font-medium text-ink truncate">{hoveredLabel.title}</div>
              <div className="text-[11px] text-muted">{hoveredLabel.source}</div>
            </div>
          )}

          {/* Legend */}
          <div className="pointer-events-none absolute right-6 top-4 flex flex-wrap items-center gap-4 text-[12px] text-muted">
            {model.isSample ? (
              <>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-accent" />
                  <span>Decisions</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-bad" />
                  <span>Dead ends</span>
                </span>
              </>
            ) : (
              <>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-ok" />
                  <span>Devices</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-cool" />
                  <span>Memory bundles</span>
                </span>
              </>
            )}
          </div>
        </div>

        {/* Minimal hairline right-side inspector when a node is clicked */}
        {selectedNode && (
          <aside
            className="w-[300px] shrink-0 border-l border-rule bg-paper-2/95 px-5 py-5 flex flex-col gap-5 backdrop-blur-md animate-swap-in"
            aria-label="Selected memory node details"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <Badge
                  variant={
                    selectedNode.category === 'dead_end'
                      ? 'bad'
                      : selectedNode.category === 'device'
                        ? 'ok'
                        : selectedNode.category === 'decision'
                          ? 'accent'
                          : 'cool'
                  }
                >
                  {selectedNode.category === 'dead_end'
                    ? 'Dead end'
                    : selectedNode.category === 'device'
                      ? 'Device'
                      : selectedNode.category === 'decision'
                        ? 'Decision'
                        : 'Memory bundle'}
                </Badge>
                <h2 className="mt-2.5 font-display text-[16px] font-semibold text-ink leading-snug">
                  {selectedNode.title}
                </h2>
              </div>
              <button
                type="button"
                aria-label="Close inspector"
                onClick={() => setSelectedId(null)}
                className="inline-flex h-7 w-7 items-center justify-center rounded-[4px] text-muted hover:bg-paper-3 hover:text-ink transition-colors cursor-pointer"
              >
                <X size={15} strokeWidth={1.75} aria-hidden="true" />
              </button>
            </div>

            <dl className="divide-y divide-rule border-t border-b border-rule text-[13px]">
              <div className="flex items-center justify-between py-2.5 gap-3">
                <dt className="text-muted inline-flex items-center gap-1.5">
                  <TerminalSquare size={13} strokeWidth={1.75} aria-hidden="true" />
                  <span>Source</span>
                </dt>
                <dd className="text-ink font-medium truncate">{selectedNode.source}</dd>
              </div>
              <div className="flex items-center justify-between py-2.5 gap-3">
                <dt className="text-muted inline-flex items-center gap-1.5">
                  <Laptop size={13} strokeWidth={1.75} aria-hidden="true" />
                  <span>Device</span>
                </dt>
                <dd className="text-ink font-mono text-[12px] truncate">{selectedNode.device}</dd>
              </div>
              <div className="flex items-center justify-between py-2.5 gap-3">
                <dt className="text-muted inline-flex items-center gap-1.5">
                  <Clock size={13} strokeWidth={1.75} aria-hidden="true" />
                  <span>Updated</span>
                </dt>
                <dd className="text-ink font-mono text-[12px] tabular-nums">{selectedNode.age}</dd>
              </div>
              <div className="flex items-center justify-between py-2.5 gap-3">
                <dt className="text-muted inline-flex items-center gap-1.5">
                  <HardDrive size={13} strokeWidth={1.75} aria-hidden="true" />
                  <span>Size</span>
                </dt>
                <dd className="text-ink font-mono text-[12px] tabular-nums">{selectedNode.size}</dd>
              </div>
              <div className="flex items-center justify-between py-2.5 gap-3">
                <dt className="text-muted">Links</dt>
                <dd className="text-cool font-mono text-[12px] tabular-nums">{selectedConnections}</dd>
              </div>
              <div className="flex items-center justify-between py-2.5 gap-3">
                <dt className="text-muted">Events</dt>
                <dd className="text-ink font-mono text-[12px] tabular-nums">{selectedNode.events}</dd>
              </div>
            </dl>

            <div>
              <div className="text-[11px] font-medium uppercase tracking-wider text-muted">
                Fingerprint
              </div>
              <div className="mt-1 font-mono text-[12px] text-cool break-all">
                {selectedNode.digest}
              </div>
            </div>

            {model.isSample && (
              <Button variant="primary" size="sm" onClick={onConnectDevice} className="mt-auto">
                <Plus size={14} strokeWidth={2} aria-hidden="true" />
                <span>Connect your first device</span>
              </Button>
            )}
          </aside>
        )}
      </div>

      {/* Flat bottom hairline telemetry strip */}
      <footer className="flex flex-wrap items-center justify-between gap-4 border-t border-rule bg-paper-2/60 px-6 py-3">
        <div className="flex flex-wrap items-center divide-x divide-rule">
          <div className="pr-5 flex items-baseline gap-2">
            <span className="font-mono text-[14px] font-medium text-ink tabular-nums">
              {model.isSample ? SAMPLE_NODES.length : deltas.length}
            </span>
            <span className="text-[12px] text-muted">
              {model.isSample ? 'Sample nodes' : 'Synced bundles'}
            </span>
          </div>
          <div className="px-5 flex items-baseline gap-2">
            <span className="font-mono text-[14px] font-medium text-ink tabular-nums">
              {activeDeviceCount}
            </span>
            <span className="text-[12px] text-muted">Active devices</span>
          </div>
          <div className="px-5 flex items-baseline gap-2">
            <span className="font-mono text-[14px] font-medium text-ink tabular-nums">
              {model.isSample ? '72' : totalEvents}
            </span>
            <span className="text-[12px] text-muted">Events</span>
          </div>
          <div className="px-5 flex items-baseline gap-2">
            <span className="font-mono text-[14px] font-medium text-ink tabular-nums">
              {model.isSample ? '28.4 KB' : totalStorage}
            </span>
            <span className="text-[12px] text-muted">Storage</span>
          </div>
          <div className="pl-5 flex items-baseline gap-2">
            <span className="font-mono text-[14px] font-medium text-cool tabular-nums">
              {model.isSample ? 'Preview' : latestSyncLabel}
            </span>
            <span className="text-[12px] text-muted">Last sync</span>
          </div>
        </div>

        <div className="flex items-center gap-1">
          <Button variant="ghost" size="icon" onClick={() => zoomBy(0.18)} aria-label="Zoom in">
            <ZoomIn size={15} strokeWidth={1.75} aria-hidden="true" />
          </Button>
          <Button variant="ghost" size="icon" onClick={() => zoomBy(-0.18)} aria-label="Zoom out">
            <ZoomOut size={15} strokeWidth={1.75} aria-hidden="true" />
          </Button>
          <Button variant="ghost" size="icon" onClick={resetCamera} aria-label="Reset camera">
            <RotateCcw size={15} strokeWidth={1.75} aria-hidden="true" />
          </Button>
        </div>
      </footer>
    </div>
  );
}
