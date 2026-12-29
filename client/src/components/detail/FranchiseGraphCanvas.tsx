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
  PREQUEL: '#94a3b8',
  SEQUEL: '#a78bfa',
  SIDE_STORY: '#64748b',
  SPIN_OFF: '#64748b',
  PARENT: '#a78bfa',
  ALTERNATIVE: '#64748b',
  SUMMARY: '#475569',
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
      const angle = Math.PI * 0.25 + (i / Math.max(1, side.length)) * Math.PI * 1.5;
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

  const activeWatchOrder = data.watchOrders?.[orderMode] || data.watchOrder || [];
  const missingPreds = data.alerts?.missingPredecessors || [];
  const unwatchedSeqs = data.alerts?.unwatchedSequels || [];

  return (
    <div className="space-y-4">
      {/* Quiet Alerts */}
      {(missingPreds.length > 0 || unwatchedSeqs.length > 0) && (
        <div className="grid gap-2.5 sm:grid-cols-2">
          {missingPreds.length > 0 && (
            <div className="rounded-xl border border-amber-400/20 bg-amber-500/[0.06] px-3.5 py-2.5 text-xs text-amber-100">
              <div className="flex items-center gap-1.5 font-medium text-amber-200">
                <AlertTriangle className="h-3.5 w-3.5" /> Missing predecessor
              </div>
              <p className="mt-0.5 text-[11px] text-slate-300">
                Consider watching <strong className="text-white">{missingPreds[0].title}</strong> first.
              </p>
            </div>
          )}
          {unwatchedSeqs.length > 0 && (
            <div className="rounded-xl border border-white/[0.08] bg-white/[0.02] px-3.5 py-2.5 text-xs text-slate-200">
              <div className="font-medium text-violet-300">Unwatched sequel</div>
              <p className="mt-0.5 text-[11px] text-slate-300">
                Continue with <strong className="text-white">{unwatchedSeqs[0].title}</strong>.
              </p>
            </div>
          )}
        </div>
      )}

      {/* Filter & Zoom Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="no-scrollbar flex max-w-full items-center gap-1 overflow-x-auto">
          {relationTypes.slice(0, 6).map((rt) => (
            <button
              key={rt}
              type="button"
              onClick={() => setActiveRelFilter(rt)}
              className={`ac-press shrink-0 rounded-lg px-2.5 py-1 text-[11px] font-medium capitalize transition-colors ${
                activeRelFilter === rt
                  ? 'bg-white/[0.14] text-white'
                  : 'bg-white/[0.03] text-slate-400 hover:text-white'
              }`}
            >
              {rt === 'ALL' ? 'All' : rt.toLowerCase().replace(/_/g, ' ')}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setHideSideBranches((v) => !v)}
            className="ac-press inline-flex items-center gap-1 rounded-lg bg-white/[0.05] px-2.5 py-1.5 text-[11px] font-medium text-slate-300 hover:text-white"
            title="Toggle side stories"
          >
            {hideSideBranches ? <Eye className="h-3 w-3" /> : <EyeOff className="h-3 w-3" />}
            {hideSideBranches ? 'Show sides' : 'Main only'}
          </button>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(1.6, Number((z + 0.15).toFixed(2))))}
            aria-label="Zoom in"
            className="ac-press rounded-lg bg-white/[0.05] p-1.5 text-slate-300 hover:text-white"
          >
            <ZoomIn className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(0.65, Number((z - 0.15).toFixed(2))))}
            aria-label="Zoom out"
            className="ac-press rounded-lg bg-white/[0.05] p-1.5 text-slate-300 hover:text-white"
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
            aria-label="Reset view"
            className="ac-press inline-flex items-center gap-1 rounded-lg bg-white/[0.05] px-2.5 py-1.5 text-[11px] font-medium text-slate-300 hover:text-white"
          >
            <RotateCcw className="h-3 w-3" /> Reset
          </button>
        </div>
      </div>

      {/* Touch-Safe Interactive SVG Viewport (touch-action: none prevents modal scroll conflict) */}
      <div
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          setDragging({ x: e.clientX - pan.x, y: e.clientY - pan.y });
        }}
        onPointerMove={(e) => {
          if (dragging) setPan({ x: e.clientX - dragging.x, y: e.clientY - dragging.y });
        }}
        onPointerUp={() => setDragging(null)}
        onPointerCancel={() => setDragging(null)}
        style={{ touchAction: 'none' }}
        className="relative h-[260px] w-full cursor-grab overflow-hidden rounded-xl border border-white/[0.08] bg-[#070917] active:cursor-grabbing sm:h-[310px]"
      >
        <svg viewBox="0 0 680 350" className="h-full w-full select-none">
          <g transform={`translate(${pan.x} ${pan.y}) scale(${zoom})`}>
            {edges.map((edge) => {
              const s = positioned.get(edge.source);
              const t = positioned.get(edge.target);
              if (!s || !t) return null;
              const stroke = RELATION_COLORS[edge.relation_type] || '#475569';
              return (
                <g key={edge.id}>
                  <line
                    x1={s.x}
                    y1={s.y}
                    x2={t.x}
                    y2={t.y}
                    stroke={stroke}
                    strokeOpacity={0.45}
                    strokeWidth={1.5}
                    strokeDasharray={edge.relation_type === 'SIDE_STORY' ? '4 3' : undefined}
                  />
                  <text
                    x={(s.x + t.x) / 2}
                    y={(s.y + t.y) / 2 - 5}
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
              const dotColor =
                node.local_watch_status === 'completed'
                  ? '#34d399'
                  : node.local_watch_status === 'watching'
                  ? '#a78bfa'
                  : node.in_library
                  ? '#cbd5e1'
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
                    rx={10}
                    fill={isRoot ? '#161933' : '#0E1124'}
                    stroke={isSelected ? '#a78bfa' : 'rgba(255,255,255,0.14)'}
                    strokeWidth={isSelected ? 1.8 : 1}
                  />
                  <circle cx={-54} cy={0} r={4} fill={dotColor} />
                  <text x={-42} y={-3} fill="#f8fafc" fontSize="9.5" fontWeight="600">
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
          <span className="absolute bottom-2 right-2 rounded-md bg-black/75 px-2 py-0.5 text-[10px] text-slate-400">
            Showing top {data.graph.maxNodes} entries
          </span>
        )}
      </div>

      {/* Selected Node Inspector */}
      {selectedNode && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/[0.08] bg-white/[0.02] p-3.5">
          <div className="flex min-w-0 flex-1 items-center gap-3">
            {selectedNode.poster_url && (
              <img
                src={selectedNode.poster_url}
                alt={selectedNode.title}
                className="h-14 w-10 shrink-0 rounded-lg object-cover"
              />
            )}
            <div className="min-w-0">
              <div className="truncate text-xs font-semibold text-white">{selectedNode.title}</div>
              <div className="text-[11px] text-slate-400">
                <span className="text-violet-300">{selectedNode.relation_label}</span>
                {selectedNode.format ? ` · ${selectedNode.format}` : ''}
                {selectedNode.year ? ` · ${selectedNode.year}` : ''}
                {selectedNode.episodes ? ` · ${selectedNode.episodes} eps` : ''}
              </div>
              {selectedNode.order_reason && (
                <div className="mt-0.5 text-[11px] text-slate-400">{selectedNode.order_reason}</div>
              )}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              disabled={busyId === selectedNode.anilist_id}
              onClick={() => handleExpandNode(selectedNode.anilist_id)}
              className="ac-press inline-flex min-h-[34px] items-center gap-1 rounded-lg bg-white/[0.06] px-3 text-xs font-medium text-slate-200 hover:bg-white/[0.12]"
            >
              <Expand className="h-3 w-3" /> Expand
            </button>
            {!selectedNode.in_library ? (
              <>
                <button
                  type="button"
                  disabled={busyId === selectedNode.anilist_id}
                  onClick={() => handleQuickAdd(selectedNode, 'wishlist')}
                  className="ac-press inline-flex min-h-[34px] items-center gap-1 rounded-lg bg-white px-3 text-xs font-semibold text-[#060711] hover:bg-slate-200"
                >
                  <Plus className="h-3 w-3" /> Watchlist
                </button>
                <button
                  type="button"
                  disabled={busyId === selectedNode.anilist_id}
                  onClick={() => handleQuickAdd(selectedNode, 'completed')}
                  className="ac-press inline-flex min-h-[34px] items-center gap-1 rounded-lg bg-white/[0.06] px-3 text-xs font-medium text-slate-200 hover:bg-white/[0.12]"
                >
                  <CheckCircle2 className="h-3 w-3" /> Watched
                </button>
              </>
            ) : (
              <span className="inline-flex items-center gap-1 font-mono text-xs text-emerald-300">
                <CheckCircle2 className="h-3.5 w-3.5" />
                {selectedNode.local_tier || selectedNode.local_watch_status}
              </span>
            )}
          </div>
        </div>
      )}

      {feedbackMsg && <p className="text-xs text-slate-300">{feedbackMsg}</p>}

      {/* Watch-Order Timeline */}
      <div className="space-y-3 border-t border-white/[0.07] pt-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-medium text-slate-400">Watch order</span>
          <div className="no-scrollbar flex max-w-full gap-1 overflow-x-auto rounded-lg border border-white/[0.08] bg-white/[0.02] p-0.5">
            {(
              [
                { id: 'recommended', label: 'Recommended' },
                { id: 'mainStory', label: 'Main story' },
                { id: 'release', label: 'Release' },
                { id: 'chronological', label: 'Chronological' },
              ] as const
            ).map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setOrderMode(m.id)}
                className={`ac-press shrink-0 rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors ${
                  orderMode === m.id ? 'bg-white text-[#060711]' : 'text-slate-400 hover:text-white'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>
        </div>

        <div className="divide-y divide-white/[0.06] rounded-xl border border-white/[0.08] bg-white/[0.02]">
          {activeWatchOrder.map((node, idx) => (
            <div
              key={`${orderMode}-${node.anilist_id}-${idx}`}
              onClick={() => setSelectedId(node.anilist_id)}
              className="flex cursor-pointer items-center gap-3 p-3 transition-colors hover:bg-white/[0.04]"
            >
              <span className="w-5 shrink-0 text-center font-mono text-xs text-slate-400 tabular-nums">
                {idx + 1}
              </span>
              {node.poster_url && (
                <img src={node.poster_url} alt={node.title} className="h-11 w-8 shrink-0 rounded-md object-cover" />
              )}
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="truncate text-xs font-medium text-white">{node.title}</span>
                  {node.order_confidence === 'uncertain' && (
                    <span className="text-[10px] text-amber-300">· Optional</span>
                  )}
                </div>
                <div className="text-[11px] text-slate-400">
                  <span className="text-violet-300">{node.relation_label}</span>
                  {node.year ? ` · ${node.year}` : ''}
                  {node.order_reason ? ` · ${node.order_reason}` : ''}
                </div>
              </div>
              {node.in_library ? (
                <span className="inline-flex shrink-0 items-center gap-1 font-mono text-[11px] text-emerald-300">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  {node.local_tier || node.local_watch_status}
                </span>
              ) : (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleQuickAdd(node, 'wishlist');
                  }}
                  className="ac-press shrink-0 rounded-lg bg-white/[0.08] px-2.5 py-1.5 text-[11px] font-medium text-white hover:bg-white/[0.15]"
                >
                  + Add
                </button>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
