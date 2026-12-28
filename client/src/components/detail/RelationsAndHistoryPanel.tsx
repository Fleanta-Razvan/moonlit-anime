import React, { useEffect, useState, useCallback } from 'react';
import { GitBranch, History, RotateCcw, RefreshCw, CheckCircle2, Clock } from 'lucide-react';
import { api } from '../../api';
import type { AnimeRelationsGraph, MappingHistoryEntry, RatingHistoryItem } from '../../types';

interface Props {
  animeId: number;
  onUpdated: () => void;
}

export function RelationsAndHistoryPanel({ animeId, onUpdated }: Props) {
  const [relations, setRelations] = useState<AnimeRelationsGraph | null>(null);
  const [ratingHistory, setRatingHistory] = useState<RatingHistoryItem[]>([]);
  const [mappingHistory, setMappingHistory] = useState<MappingHistoryEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshingRel, setRefreshingRel] = useState(false);
  const [rollingBackId, setRollingBackId] = useState<number | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const loadAll = useCallback(
    async (refreshRelations = false) => {
      if (refreshRelations) setRefreshingRel(true);
      else setLoading(true);
      try {
        const [relRes, rateRes, mapRes] = await Promise.all([
          api.getAnimeRelations(animeId, refreshRelations).catch(() => null),
          api.getRatingHistory(animeId).catch(() => ({ history: [] })),
          api.getMappingHistory(animeId).catch(() => ({ canonicalId: 0, history: [] })),
        ]);
        setRelations(relRes);
        setRatingHistory(rateRes.history || []);
        setMappingHistory(mapRes.history || []);
      } finally {
        setLoading(false);
        setRefreshingRel(false);
      }
    },
    [animeId]
  );

  useEffect(() => {
    loadAll(false);
  }, [loadAll]);

  const handleRollbackMapping = async (historyId: number) => {
    setRollingBackId(historyId);
    setStatusMsg(null);
    try {
      await api.rollbackMapping(animeId, historyId);
      setStatusMsg('Canonical ID mapping rolled back successfully.');
      await loadAll(false);
      onUpdated();
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Rollback failed');
    } finally {
      setRollingBackId(null);
    }
  };

  if (loading) {
    return (
      <div className="space-y-3">
        <div className="ac-skeleton h-28 rounded-2xl" />
        <div className="ac-skeleton h-24 rounded-2xl" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* 1. Franchise Relationship Graph & Watch Order */}
      <section className="rounded-2xl border border-white/[0.08] bg-white/[0.03] p-4">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="flex items-center gap-2 text-sm font-bold text-white">
              <GitBranch className="h-4 w-4 text-violet-400" />
              Franchise Graph &amp; Watch Order
            </h3>
            {relations?.studio && (
              <p className="mt-0.5 text-[11px] text-slate-400">Main Studio: {relations.studio}</p>
            )}
          </div>
          <button
            type="button"
            onClick={() => loadAll(true)}
            disabled={refreshingRel}
            className="inline-flex items-center gap-1 rounded-full bg-white/[0.06] px-3 py-1.5 text-[11px] font-semibold text-slate-200 hover:bg-white/[0.12]"
          >
            <RefreshCw className={`h-3 w-3 ${refreshingRel ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>

        {relations && relations.watchOrder.length > 0 ? (
          <div className="mt-3 space-y-2">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Recommended Watch Order &amp; Related Entries
            </div>
            <div className="space-y-2">
              {relations.watchOrder.map((node, idx) => (
                <div
                  key={`${node.anilist_id}-${node.relation_type}-${idx}`}
                  className="flex items-center gap-3 rounded-xl border border-white/[0.07] bg-white/[0.02] p-2.5"
                >
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-violet-500/20 text-[11px] font-bold text-violet-200 tabular-nums">
                    {idx + 1}
                  </span>
                  {node.poster_url && (
                    <img
                      src={node.poster_url}
                      alt={node.title}
                      className="h-12 w-9 shrink-0 rounded-md object-cover"
                    />
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-xs font-bold text-white">{node.title}</div>
                    <div className="text-[11px] text-slate-400">
                      <span className="text-violet-300">{node.relation_label}</span>
                      {node.format ? ` · ${node.format}` : ''}
                      {node.year ? ` · ${node.year}` : ''}
                      {node.episodes ? ` · ${node.episodes} eps` : ''}
                    </div>
                  </div>
                  {node.in_library ? (
                    <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-500/20 px-2.5 py-0.5 text-[10px] font-bold text-emerald-200">
                      <CheckCircle2 className="h-3 w-3" />
                      {node.local_tier || node.local_watch_status}
                    </span>
                  ) : (
                    <span className="shrink-0 rounded-full bg-white/[0.06] px-2.5 py-0.5 text-[10px] text-slate-400">
                      Not in library
                    </span>
                  )}
                </div>
              ))}
            </div>
          </div>
        ) : (
          <p className="mt-3 text-xs text-slate-400">
            No franchise relations cached yet. Click Refresh to fetch sequels, prequels, spin-offs, and adaptations from AniList.
          </p>
        )}
      </section>

      {/* 2. Rating & Tier History Timeline */}
      <section className="rounded-2xl border border-white/[0.08] bg-white/[0.03] p-4">
        <h3 className="flex items-center gap-2 text-sm font-bold text-white">
          <Clock className="h-4 w-4 text-amber-400" />
          Rating &amp; Tier Change History
        </h3>
        {ratingHistory.length > 0 ? (
          <div className="mt-3 space-y-2">
            {ratingHistory.map((h) => (
              <div
                key={h.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/[0.06] bg-white/[0.02] px-3 py-2 text-xs"
              >
                <div className="space-y-0.5">
                  <div className="font-semibold text-white tabular-nums">
                    {h.old_rating !== h.new_rating && (
                      <span>
                        Rating: {h.old_rating ?? '—'} → <strong className="text-amber-300">{h.new_rating ?? '—'}</strong>
                      </span>
                    )}
                    {h.old_tier !== h.new_tier && (
                      <span className="ml-2">
                        Tier: {h.old_tier ?? 'Unranked'} → <strong className="text-violet-300">{h.new_tier ?? 'Unranked'}</strong>
                      </span>
                    )}
                  </div>
                  {h.reason && <p className="text-[11px] text-slate-400">{h.reason}</p>}
                </div>
                <span className="text-[10px] text-slate-500">
                  {h.source} · {new Date(h.created_at).toLocaleDateString()}
                </span>
              </div>
            ))}
          </div>
        ) : (
          <p className="mt-2 text-xs text-slate-400">No rating or tier changes recorded yet.</p>
        )}
      </section>

      {/* 3. Canonical Mapping Audit History & Rollback */}
      <section className="rounded-2xl border border-white/[0.08] bg-white/[0.03] p-4">
        <h3 className="flex items-center gap-2 text-sm font-bold text-white">
          <History className="h-4 w-4 text-sky-400" />
          Canonical Mapping History &amp; Rollback
        </h3>
        {statusMsg && <p className="mt-2 text-xs text-emerald-300">{statusMsg}</p>}
        {mappingHistory.length > 0 ? (
          <div className="mt-3 space-y-2">
            {mappingHistory.map((entry) => (
              <div
                key={entry.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/[0.06] bg-white/[0.02] px-3 py-2 text-xs"
              >
                <div>
                  <span className="font-semibold capitalize text-white">{entry.action}</span>
                  {entry.reason && <span className="ml-1.5 text-slate-400">· {entry.reason}</span>}
                  <div className="text-[10px] text-slate-500">
                    {new Date(entry.created_at).toLocaleString()}
                  </div>
                </div>
                <button
                  type="button"
                  disabled={rollingBackId === entry.id}
                  onClick={() => handleRollbackMapping(entry.id)}
                  className="inline-flex items-center gap-1 rounded-full border border-sky-400/30 bg-sky-500/15 px-2.5 py-1 text-[11px] font-semibold text-sky-200 hover:bg-sky-500/25 disabled:opacity-50"
                >
                  <RotateCcw className="h-3 w-3" />
                  {rollingBackId === entry.id ? 'Restoring…' : 'Rollback'}
                </button>
              </div>
            ))}
          </div>
        ) : (
          <p className="mt-2 text-xs text-slate-400">
            Manual external ID overrides will appear here with one-click rollback.
          </p>
        )}
      </section>
    </div>
  );
}
