import React, { useEffect, useState, useCallback } from 'react';
import { Film, History, RotateCcw, RefreshCw, Clock, Plus, Check } from 'lucide-react';
import { api } from '../../api';
import { getCachedValue, setCachedValue } from '../../hooks/useSwrCache';
import type { AnimeRelationNode, AnimeRelationsGraph, MappingHistoryEntry, RatingHistoryItem } from '../../types';

interface RelationsCache {
  relations: AnimeRelationsGraph | null;
  ratingHistory: RatingHistoryItem[];
  mappingHistory: MappingHistoryEntry[];
}

interface Props {
  animeId: number;
  onUpdated: () => void;
}

export const RelationsAndHistoryPanel = React.memo(function RelationsAndHistoryPanel({
  animeId,
  onUpdated,
}: Props) {
  const initCache = getCachedValue<RelationsCache>(`relations-panel:${animeId}`);
  const [relations, setRelations] = useState<AnimeRelationsGraph | null>(() => initCache?.relations ?? null);
  const [ratingHistory, setRatingHistory] = useState<RatingHistoryItem[]>(() => initCache?.ratingHistory ?? []);
  const [mappingHistory, setMappingHistory] = useState<MappingHistoryEntry[]>(() => initCache?.mappingHistory ?? []);
  const [loading, setLoading] = useState(() => !initCache);
  const [refreshingRel, setRefreshingRel] = useState(false);
  const [addingKey, setAddingKey] = useState<string | null>(null);
  const [addedIds, setAddedIds] = useState<Set<number>>(new Set());
  const [rollingBackId, setRollingBackId] = useState<number | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const loadAll = useCallback(
    async (refreshRelations = false) => {
      const cacheKey = `relations-panel:${animeId}`;
      const cached = getCachedValue<RelationsCache>(cacheKey);
      if (refreshRelations) {
        setRefreshingRel(true);
      } else if (cached) {
        setRelations(cached.relations);
        setRatingHistory(cached.ratingHistory);
        setMappingHistory(cached.mappingHistory);
        setLoading(false);
      } else {
        setLoading(true);
      }
      try {
        const [relRes, rateRes, mapRes] = await Promise.all([
          api.getAnimeRelations(animeId, refreshRelations).catch(() => null),
          api.getRatingHistory(animeId).catch(() => ({ history: [] })),
          api.getMappingHistory(animeId).catch(() => ({ canonicalId: 0, history: [] })),
        ]);
        const next: RelationsCache = {
          relations: relRes,
          ratingHistory: rateRes.history || [],
          mappingHistory: mapRes.history || [],
        };
        setCachedValue(cacheKey, next);
        setRelations(next.relations);
        setRatingHistory(next.ratingHistory);
        setMappingHistory(next.mappingHistory);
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

  const handleQuickAddRelated = async (node: AnimeRelationNode) => {
    const key = String(node.anilist_id || node.title);
    setAddingKey(key);
    setStatusMsg(null);
    try {
      await api.addAnime({
        anilist_id: node.anilist_id || null,
        title: node.title,
        format: node.format || 'TV',
        release_year: node.year || null,
        episodes_total: node.episodes || null,
        poster_url: node.poster_url || null,
        watch_status: 'wishlist',
      });
      if (node.anilist_id) {
        setAddedIds((prev) => new Set(prev).add(node.anilist_id));
      }
      setStatusMsg(`Added "${node.title}" to your watchlist.`);
      await loadAll(false);
      onUpdated();
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Could not add related anime');
    } finally {
      setAddingKey(null);
    }
  };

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
        <div className="ac-skeleton h-28 rounded-3xl" />
        <div className="ac-skeleton h-24 rounded-3xl" />
      </div>
    );
  }

  const relatedItems = (relations?.relations || []).filter((r) => r.relation_type !== 'CURRENT');

  return (
    <div className="space-y-6">
      {/* 1. Simple Related Anime List (Sequels, Prequels, Movies, Spin-offs) */}
      <section className="rounded-3xl border border-white/[0.08] bg-white/[0.03] p-4 sm:p-5">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="flex items-center gap-2 font-display text-sm font-bold text-white">
              <Film className="h-4 w-4 text-violet-400" />
              Related Anime
            </h3>
            {relations?.studio && (
              <p className="mt-0.5 text-[11px] text-slate-400">Main Studio: {relations.studio}</p>
            )}
          </div>
          <button
            type="button"
            onClick={() => loadAll(true)}
            disabled={refreshingRel}
            className="ac-press inline-flex min-h-[34px] items-center gap-1.5 rounded-full bg-white/[0.06] px-3.5 text-[11px] font-semibold text-slate-200 ring-1 ring-inset ring-white/[0.08] hover:bg-white/[0.12]"
          >
            <RefreshCw className={`h-3 w-3 ${refreshingRel ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>

        {statusMsg && (
          <p className="mt-2.5 rounded-2xl border border-emerald-400/25 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-200">
            {statusMsg}
          </p>
        )}

        {relatedItems.length > 0 ? (
          <div className="mt-3.5 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {relatedItems.map((item, idx) => {
              const inLibrary = item.in_library || (item.anilist_id ? addedIds.has(item.anilist_id) : false);
              const key = String(item.anilist_id || `${item.title}-${idx}`);
              return (
                <div
                  key={key}
                  className="flex items-center gap-3 rounded-2xl border border-white/[0.07] bg-white/[0.025] p-2.5 transition-colors hover:border-white/[0.15]"
                >
                  <div className="relative h-16 w-11 shrink-0 overflow-hidden rounded-xl bg-white/[0.05] ring-1 ring-white/10">
                    {item.poster_url ? (
                      <img
                        src={item.poster_url}
                        alt={item.title}
                        loading="lazy"
                        decoding="async"
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center text-[10px] font-bold text-slate-500">
                        {item.format || 'TV'}
                      </div>
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <span className="inline-block rounded-full bg-violet-500/[0.18] px-2 py-0.5 text-[10px] font-semibold text-violet-200">
                      {item.relation_label || item.relation_type}
                    </span>
                    <div className="mt-1 truncate text-xs font-semibold text-white">{item.title}</div>
                    <div className="text-[11px] text-slate-400 tabular-nums">
                      {[item.format, item.year, item.episodes ? `${item.episodes} eps` : null]
                        .filter(Boolean)
                        .join(' · ')}
                    </div>
                  </div>
                  {inLibrary ? (
                    <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 py-1 text-[10px] font-semibold text-emerald-200 ring-1 ring-inset ring-emerald-400/25">
                      <Check className="h-3 w-3" />
                      {item.local_tier || (item.local_watch_status || 'In Library').replace('_', ' ')}
                    </span>
                  ) : (
                    <button
                      type="button"
                      disabled={addingKey === key}
                      onClick={() => handleQuickAddRelated(item)}
                      className="ac-press inline-flex min-h-[32px] shrink-0 items-center gap-1 rounded-full bg-white/[0.08] px-3 text-[11px] font-semibold text-white ring-1 ring-inset ring-white/[0.12] hover:bg-violet-500/30 disabled:opacity-50"
                    >
                      <Plus className="h-3 w-3" />
                      {addingKey === key ? 'Adding…' : 'Add'}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        ) : (
          <p className="mt-3 text-xs text-slate-400">
            No related titles cached yet. Tap Refresh to fetch sequels, prequels, movies, and spin-offs from AniList.
          </p>
        )}
      </section>

      {/* 2. Rating & Tier History Timeline */}
      <section className="rounded-3xl border border-white/[0.08] bg-white/[0.03] p-4 sm:p-5">
        <h3 className="flex items-center gap-2 font-display text-sm font-bold text-white">
          <Clock className="h-4 w-4 text-amber-400" />
          Rating &amp; Tier Change History
        </h3>
        {ratingHistory.length > 0 ? (
          <div className="mt-3 space-y-2">
            {ratingHistory.map((h) => (
              <div
                key={h.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-white/[0.06] bg-white/[0.02] px-3.5 py-2.5 text-xs"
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
      <section className="rounded-3xl border border-white/[0.08] bg-white/[0.03] p-4 sm:p-5">
        <h3 className="flex items-center gap-2 font-display text-sm font-bold text-white">
          <History className="h-4 w-4 text-sky-400" />
          Canonical Mapping History &amp; Rollback
        </h3>
        {mappingHistory.length > 0 ? (
          <div className="mt-3 space-y-2">
            {mappingHistory.map((entry) => (
              <div
                key={entry.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-white/[0.06] bg-white/[0.02] px-3.5 py-2.5 text-xs"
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
                  className="ac-press inline-flex min-h-[32px] items-center gap-1 rounded-full border border-sky-400/30 bg-sky-500/15 px-3 text-[11px] font-semibold text-sky-200 hover:bg-sky-500/25 disabled:opacity-50"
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
});
