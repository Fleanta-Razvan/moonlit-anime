import React, { useMemo, useState } from 'react';
import {
  ZoomIn,
  ZoomOut,
  RotateCcw,
  Plus,
  CheckCircle2,
  AlertTriangle,
  Expand,
  Eye,
  EyeOff,
} from 'lucide-react';
import { api } from '../../api';
import type { AnimeRelationsGraph, AnimeRelationNode, FranchiseGraphEdge } from '../../types';

interface Props {
  data: AnimeRelationsGraph;
  onUpdated: () => void;
}

type WatchOrderMode = 'recommended' | 'mainStory' | 'release' | 'chronological';

const RELATION_COLORS: Record<string, string> = {
  PREQUEL: '#38bdf8',
  SEQUEL: '#a78bfa',
  SIDE_STORY: '#fbbf24',
  SPIN_OFF: '#f472b6',
  PARENT: '#34d399',
  ALTERNATIVE: '#fb923c',
  SUMMARY: '#94a3b8',
};

export function FranchiseGraphCanvas({ data, onUpdated }: Props) {
  const [nodes, setNodes] = useState<AnimeRelationNode[]>(data.graph?.nodes || data.watchOrder || []);
  const [edges, setEdges] = useState<FranchiseGraphEdge[]>(data.graph?.edges || []);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState<{ x: number; y: number } | null>(null);
  const [selectedId, setSelectedId] = useState<number | null>(data.graph?.rootId || data.anilistId || null);
  const [activeRelFilter, setActiveRelFilter] = useState<string>('ALL');
  const [hideSideBranches, setHideSideBranches] = useState(false);
  const [orderMode, setOrderMode] = useState<WatchOrderMode>('recommended');
  const [busyId, setBusyId] = useState<number | null>(null);
  const [feedbackMsg, setFeedbackMsg] = useState<string | null>(null);

  const rootId = data.graph?.rootId || data.anilistId;

  const relationTypes = useMemo(() => {
    const set = new Set(edges.map((e) => e.relation_type));
    return ['ALL', ...Array.from(set)];
  }, [edges]);

  const visibleNodes = useMemo(() => {
    return nodes.filter((n) => {
      if (n.anilist_id === rootId || n.is_root) return true;
      if (hideSideBranches && ['SIDE_STORY', 'SPIN_OFF', 'SUMMARY', 'CHARACTER'].includes(n.relation_type)) {
        return false;
      }
      if (activeRelFilter !== 'ALL' && n.relation_type !== activeRelFilter) return false;
      return true;
    });
  }, [nodes, rootId, hideSideBranches, activeRelFilter]);

  // Deterministic radial / timeline hybrid layout
  const positioned = useMemo(() => {
    const cx = 340;
    const cy = 175;
    const out = new Map<number, { x: number; y: number; node: AnimeRelationNode }>();
    const others = visibleNodes.filter((n) => n.anilist_id !== rootId && !n.is_root);
    const rootNode = visibleNodes.find((n) => n.anilist_id === rootId || n.is_root);
    if (rootNode) out.set(rootNode.anilist_id, { x: cx, y: cy, node: rootNode });

    const prequels = others.filter((n) => n.relation_type === 'PREQUEL');
    const sequels = others.filter((n) => n.relation_type === 'SEQUEL');
    const side = others.filter((n) => !['PREQUEL', 'SEQUEL'].includes(n.relation_type));

    prequels.forEach((n, i) => {
      out.set(n.anilist_id, { x: cx - 180 - (i % 2) * 40, y: cy - 60 + i * 72, node: n });
    });
    sequels.forEach((n, i) => {
      out.set(n.anilist_id, { x: cx + 180 + (i % 2) * 40, y: cy - 60 + i * 72, node: n });
    });
    side.forEach((n, i) => {
      const angle = (Math.PI * 0.25) + (i / Math.max(1, side.length)) * Math.PI * 1.5;
      const r = 145 + (i % 2) * 38;
      out.set(n.anilist_id, { x: cx + Math.cos(angle) * r, y: cy + Math.sin(angle) * (r * 0.65), node: n });
    });
    return out;
  }, [visibleNodes, rootId]);

  const selectedNode = visibleNodes.find((n) => n.anilist_id === selectedId) || visibleNodes[0] || null;

  const handleExpandNode = async (anilistId: number) => {
    setBusyId(anilistId);
    setFeedbackMsg(null);
    try {
      const res = await api.expandFranchiseNode(anilistId);
      setNodes((prev) => {
        const map = new Map(prev.map((n) => [n.anilist_id, n]));
        for (const n of res.nodes || []) {
          if (!map.has(n.anilist_id) && map.size < 35) map.set(n.anilist_id, n);
        }
        return [...map.values()];
      });
      setEdges((prev) => {
        const map = new Map(prev.map((e) => [e.id, e]));
        for (const e of res.edges || []) map.set(e.id, e);
        return [...map.values()];
      });
      setFeedbackMsg(`Expanded ${res.nodes?.length || 0} connected entries.`);
    } catch (err) {
      setFeedbackMsg(err instanceof Error ? err.message : 'Could not expand node.');
    } finally {
      setBusyId(null);
    }
  };

  const handleQuickAdd = async (node: AnimeRelationNode, watchStatus: 'wishlist' | 'completed') => {
    setBusyId(node.anilist_id);
    setFeedbackMsg(null);
    try {
      await api.addFranchiseNode(node, watchStatus);
      setNodes((prev) =>
        prev.map((n) =>
          n.anilist_id === node.anilist_id
            ? { ...n, in_library: true, local_watch_status: watchStatus }
            : n
        )
      );
      setFeedbackMsg(
        watchStatus === 'completed'
          ? `Marked "${node.title}" as watched.`
          : `Added "${node.title}" to your watchlist.`
      );
      onUpdated();
    } catch (err) {
      setFeedbackMsg(err instanceof Error ? err.message : 'Failed to add anime.');
    } finally {
      setBusyId(null);
    }
  };

  const activeWatchOrder =
    data.watchOrders?.[orderMode] || data.watchOrder || [];

  const missingPreds = data.alerts?.missingPredecessors || [];
  const unwatchedSeqs = data.alerts?.unwatchedSequels || [];

  return (
    <div className="space-y-4">
      {/* Missing Predecessor / Unwatched Sequel Alerts */}
      {(missingPreds.length > 0 || unwatchedSeqs.length > 0) && (
        <div className="grid gap-2 sm:grid-cols-2">
          {missingPreds.length > 0 && (
            <div className="rounded-xl border border-amber-400/30 bg-amber-500/10 p-2.5 text-xs text-amber-100">
              <div className="flex items-center gap-1.5 font-bold text-amber-200">
                <AlertTriangle className="h-3.5 w-3.5" /> Missing Predecessor
              </div>
              <p className="mt-1 text-[11px]">
                Consider watching <strong>{missingPreds[0].title}</strong> first.
              </p>
            </div>
          )}
          {unwatchedSeqs.length > 0 && (
            <div className="rounded-xl border border-violet-400/30 bg-violet-500/10 p-2.5 text-xs text-violet-100">
              <div className="font-bold text-violet-200">Unwatched Sequel Available</div>
              <p className="mt-1 text-[11px]">
                Continue the story with <strong>{unwatchedSeqs[0].title}</strong>.
              </p>
            </div>
          )}
        </div>
      )}

      {/* Interactive Pan/Zoom Controls & Relation Filter */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1">
          {relationTypes.slice(0, 6).map((rt) => (
            <button
              key={rt}
              type="button"
              onClick={() => setActiveRelFilter(rt)}
              className={`rounded-full px-2.5 py-1 text-[10px] font-bold transition-colors ${
                activeRelFilter === rt
                  ? 'bg-violet-500/30 text-white ring-1 ring-violet-400/50'
                  : 'bg-white/[0.05] text-slate-400 hover:text-white'
              }`}
            >
              {rt.replace(/_/g, ' ')}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setHideSideBranches((v) => !v)}
            className="inline-flex items-center gap-1 rounded-full bg-white/[0.06] px-2.5 py-1 text-[10px] font-semibold text-slate-300 hover:text-white"
            title="Collapse side branches"
          >
            {hideSideBranches ? <Eye className="h-3 w-3" /> : <EyeOff className="h-3 w-3" />}
            {hideSideBranches ? 'Show Sides' : 'Main Only'}
          </button>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(1.6, Number((z + 0.15).toFixed(2))))}
            aria-label="Zoom in"
            className="rounded-full bg-white/[0.06] p-1.5 text-slate-300 hover:text-white"
          >
            <ZoomIn className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(0.65, Number((z - 0.15).toFixed(2))))}
            aria-label="Zoom out"
            className="rounded-full bg-white/[0.06] p-1.5 text-slate-300 hover:text-white"
          >
            <ZoomOut className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => {
              setZoom(1);
              setPan({ x: 0, y: 0 });
              setSelectedId(rootId || null);
            }}
            aria-label="Return to root anime"
            className="inline-flex items-center gap-1 rounded-full bg-white/[0.06] px-2.5 py-1 text-[10px] font-semibold text-slate-300 hover:text-white"
          >
            <RotateCcw className="h-3 w-3" /> Root
          </button>
        </div>
      </div>

      {/* Interactive SVG Canvas */}
      <div
        onPointerDown={(e) => setDragging({ x: e.clientX - pan.x, y: e.clientY - pan.y })}
        onPointerMove={(e) => {
          if (dragging) setPan({ x: e.clientX - dragging.x, y: e.clientY - dragging.y });
        }}
        onPointerUp={() => setDragging(null)}
        onPointerLeave={() => setDragging(null)}
        className="relative h-[300px] w-full cursor-grab overflow-hidden rounded-2xl border border-white/[0.08] bg-[#070917] active:cursor-grabbing"
      >
        <svg viewBox="0 0 680 350" className="h-full w-full select-none">
          <g transform={`translate(${pan.x} ${pan.y}) scale(${zoom})`}>
            {edges.map((edge) => {
              const s = positioned.get(edge.source);
              const t = positioned.get(edge.target);
              if (!s || !t) return null;
              const stroke = RELATION_COLORS[edge.relation_type] || '#64748b';
              return (
                <g key={edge.id}>
                  <line
                    x1={s.x}
                    y1={s.y}
                    x2={t.x}
                    y2={t.y}
                    stroke={stroke}
                    strokeOpacity={0.5}
                    strokeWidth={1.8}
                    strokeDasharray={edge.relation_type === 'SIDE_STORY' ? '4 3' : undefined}
                  />
                  <text
                    x={(s.x + t.x) / 2}
                    y={(s.y + t.y) / 2 - 4}
                    fill="#94a3b8"
                    fontSize="8.5"
                    textAnchor="middle"
                  >
                    {edge.relation_label}
                  </text>
                </g>
              );
            })}

            {Array.from(positioned.values()).map(({ x, y, node }) => {
              const isSelected = node.anilist_id === selectedNode?.anilist_id;
              const isRoot = node.anilist_id === rootId || node.is_root;
              const statusColor =
                node.local_watch_status === 'completed'
                  ? '#10b981'
                  : node.local_watch_status === 'watching'
                  ? '#38bdf8'
                  : node.in_library
                  ? '#a78bfa'
                  : '#475569';
              return (
                <g
                  key={node.anilist_id}
                  transform={`translate(${x}, ${y})`}
                  onClick={(e) => {
                    e.stopPropagation();
                    setSelectedId(node.anilist_id);
                  }}
                  className="cursor-pointer"
                >
                  <rect
                    x={-68}
                    y={-22}
                    width={136}
                    height={44}
                    rx={12}
                    fill={isRoot ? '#1e1b4b' : '#111428'}
                    stroke={isSelected ? '#c4b5fd' : statusColor}
                    strokeWidth={isSelected ? 2.2 : 1.3}
                  />
                  <circle cx={-54} cy={0} r={4.5} fill={statusColor} />
                  <text x={-42} y={-3} fill="#f8fafc" fontSize="9.5" fontWeight="700">
                    {node.title.length > 17 ? `${node.title.slice(0, 16)}…` : node.title}
                  </text>
                  <text x={-42} y={11} fill="#94a3b8" fontSize="8">
                    {node.format || 'TV'} {node.year ? `· ${node.year}` : ''}
                  </text>
                </g>
              );
            })}
          </g>
        </svg>
        {data.graph?.truncated && (
          <span className="absolute bottom-2 right-2 rounded-full bg-black/70 px-2.5 py-0.5 text-[10px] text-slate-300">
            Capped at {data.graph.maxNodes} nodes for readability
          </span>
        )}
      </div>

      {/* Selected Node Inspector */}
      {selectedNode && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/[0.09] bg-white/[0.03] p-3">
          <div className="flex min-w-0 flex-1 items-center gap-3">
            {selectedNode.poster_url && (
              <img
                src={selectedNode.poster_url}
                alt={selectedNode.title}
                className="h-14 w-10 shrink-0 rounded-lg object-cover"
              />
            )}
            <div className="min-w-0">
              <div className="truncate text-xs font-bold text-white">{selectedNode.title}</div>
              <div className="text-[11px] text-slate-400">
                <span className="text-violet-300">{selectedNode.relation_label}</span>
                {selectedNode.format ? ` · ${selectedNode.format}` : ''}
                {selectedNode.year ? ` · ${selectedNode.year}` : ''}
                {selectedNode.episodes ? ` · ${selectedNode.episodes} eps` : ''}
              </div>
              {selectedNode.order_reason && (
                <div className="mt-0.5 text-[10px] text-slate-400">{selectedNode.order_reason}</div>
              )}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              disabled={busyId === selectedNode.anilist_id}
              onClick={() => handleExpandNode(selectedNode.anilist_id)}
              className="inline-flex items-center gap-1 rounded-full bg-white/[0.07] px-3 py-1.5 text-[11px] font-semibold text-slate-200 hover:bg-white/[0.14]"
            >
              <Expand className="h-3 w-3" /> Expand
            </button>
            {!selectedNode.in_library ? (
              <>
                <button
                  type="button"
                  disabled={busyId === selectedNode.anilist_id}
                  onClick={() => handleQuickAdd(selectedNode, 'wishlist')}
                  className="inline-flex items-center gap-1 rounded-full bg-violet-500 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-violet-400"
                >
                  <Plus className="h-3 w-3" /> Watchlist
                </button>
                <button
                  type="button"
                  disabled={busyId === selectedNode.anilist_id}
                  onClick={() => handleQuickAdd(selectedNode, 'completed')}
                  className="inline-flex items-center gap-1 rounded-full bg-emerald-500/20 px-3 py-1.5 text-[11px] font-bold text-emerald-200 hover:bg-emerald-500/30"
                >
                  <CheckCircle2 className="h-3 w-3" /> Watched
                </button>
              </>
            ) : (
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/20 px-2.5 py-1 text-[10px] font-bold text-emerald-200">
                <CheckCircle2 className="h-3 w-3" />
                {selectedNode.local_tier || selectedNode.local_watch_status}
              </span>
            )}
          </div>
        </div>
      )}

      {feedbackMsg && <p className="text-xs text-emerald-300">{feedbackMsg}</p>}

      {/* 4-Mode Grounded Watch-Order Intelligence */}
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
            Watch Order Intelligence
          </span>
          <div className="flex flex-wrap gap-1">
            {(
              [
                { id: 'recommended', label: 'Recommended' },
                { id: 'mainStory', label: 'Main Story' },
                { id: 'release', label: 'Release' },
                { id: 'chronological', label: 'Chronological' },
              ] as const
            ).map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setOrderMode(m.id)}
                className={`rounded-full px-2.5 py-1 text-[10px] font-bold ${
                  orderMode === m.id
                    ? 'bg-violet-500/30 text-white'
                    : 'bg-white/[0.05] text-slate-400 hover:text-white'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-2">
          {activeWatchOrder.map((node, idx) => (
            <div
              key={`${orderMode}-${node.anilist_id}-${idx}`}
              onClick={() => setSelectedId(node.anilist_id)}
              className="flex cursor-pointer items-center gap-3 rounded-xl border border-white/[0.07] bg-white/[0.02] p-2.5 hover:bg-white/[0.05]"
            >
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-violet-500/20 text-[11px] font-bold text-violet-200 tabular-nums">
                {idx + 1}
              </span>
              {node.poster_url && (
                <img src={node.poster_url} alt={node.title} className="h-11 w-8 shrink-0 rounded-md object-cover" />
              )}
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="truncate text-xs font-bold text-white">{node.title}</span>
                  {node.order_confidence === 'uncertain' && (
                    <span className="rounded-full bg-amber-500/20 px-1.5 py-0.5 text-[9px] font-bold text-amber-200">
                      Optional / Placement Uncertain
                    </span>
                  )}
                </div>
                <div className="text-[10px] text-slate-400">
                  <span className="text-violet-300">{node.relation_label}</span>
                  {node.year ? ` · ${node.year}` : ''}
                  {node.order_reason ? ` · ${node.order_reason}` : ''}
                </div>
              </div>
              {node.in_library ? (
                <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-500/20 px-2.5 py-0.5 text-[10px] font-bold text-emerald-200">
                  <CheckCircle2 className="h-3 w-3" />
                  {node.local_tier || node.local_watch_status}
                </span>
              ) : (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleQuickAdd(node, 'wishlist');
                  }}
                  className="shrink-0 rounded-full bg-white/[0.08] px-2.5 py-1 text-[10px] font-bold text-white hover:bg-violet-500"
                >
                  + Watchlist
                </button>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
