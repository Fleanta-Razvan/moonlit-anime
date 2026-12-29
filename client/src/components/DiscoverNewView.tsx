import React, { useEffect, useState } from 'react';
import { Sparkles, RefreshCw, Plus, X, Check, Headphones, Loader2 } from 'lucide-react';
import { api } from '../api';
import { getCachedValue, setCachedValue } from '../hooks/useSwrCache';
import type { DiscoveryCandidate, RecommendationFeedbackType } from '../types';

interface Props {
  onAddedToWatchlist: () => void;
}

export function DiscoverNewView({ onAddedToWatchlist }: Props) {
  const [items, setItems] = useState<DiscoveryCandidate[]>(() => getCachedValue<DiscoveryCandidate[]>('discovery') ?? []);
  const [loading, setLoading] = useState(() => !getCachedValue('discovery'));
  const [refreshing, setRefreshing] = useState(false);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [addedIds, setAddedIds] = useState<Set<number>>(new Set());
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  async function load() {
    try {
      const res = await api.getDiscovery();
      setItems(res.items);
      setCachedValue('discovery', res.items);
    } catch (e) {
      setStatusMsg(e instanceof Error ? e.message : 'Failed to load weekly picks');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function handleRefresh() {
    setRefreshing(true);
    setStatusMsg(null);
    try {
      const res = await api.refreshDiscovery();
      setItems(res.items);
      setCachedValue('discovery', res.items);
      setStatusMsg(
        res.items.length > 0
          ? `Refreshed ${res.items.length} weekly picks (${res.weekKey}) from your S & A+ tiers.`
          : 'Place more shows in S or A+ tier to generate personalized discovery picks.'
      );
    } catch (e) {
      setStatusMsg(e instanceof Error ? e.message : 'Failed to refresh discovery');
    } finally {
      setRefreshing(false);
    }
  }

  async function handleAdd(cand: DiscoveryCandidate) {
    setBusyId(cand.id);
    try {
      await api.addDiscoveryCandidate(cand.id);
      setAddedIds((prev) => new Set(prev).add(cand.id));
      onAddedToWatchlist();
    } catch (e) {
      setStatusMsg(e instanceof Error ? e.message : 'Could not add show to watchlist');
    } finally {
      setBusyId(null);
    }
  }

  async function handleDismiss(cand: DiscoveryCandidate, feedbackType: RecommendationFeedbackType = 'not_interested') {
    setBusyId(cand.id);
    try {
      await Promise.all([
        api.dismissDiscoveryCandidate(cand.id),
        api.submitRecommendationFeedback({
          anilist_id: cand.anilist_id,
          title: cand.title,
          feedback_type: feedbackType,
        }),
      ]);
      const next = items.filter((x) => x.id !== cand.id);
      setItems(next);
      setCachedValue('discovery', next);
    } catch (e) {
      setStatusMsg(e instanceof Error ? e.message : 'Could not dismiss recommendation');
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="ac-view-enter space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-[22px] border border-white/[0.08] bg-[#0B0D1C] p-4">
        <div>
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-violet-400" />
            <h2 className="text-sm font-extrabold text-white">Weekly Discover New</h2>
          </div>
          <p className="mt-0.5 text-xs text-slate-400">
            Fresh anime pulled from your S & A+ tier anchors, filtered through your dealbreakers—separate from your main Watchlist.
          </p>
        </div>
        <button
          type="button"
          disabled={refreshing}
          onClick={handleRefresh}
          className="ac-press inline-flex min-h-[40px] items-center gap-1.5 rounded-full bg-violet-600 px-4 text-xs font-bold text-white shadow-lg shadow-violet-600/20 hover:bg-violet-500 disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
          {refreshing ? 'Scanning AniList...' : 'Refresh Weekly Picks'}
        </button>
      </div>

      {statusMsg && (
        <div className="rounded-xl border border-violet-500/25 bg-violet-500/10 px-3.5 py-2.5 text-xs text-violet-200">
          {statusMsg}
        </div>
      )}

      {loading ? (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {[1, 2, 3, 4].map((n) => (
            <div key={n} className="h-36 animate-pulse rounded-2xl bg-white/[0.04]" />
          ))}
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-[26px] border border-white/[0.08] bg-[#0B0D1C] p-10 text-center">
          <Sparkles className="mx-auto h-8 w-8 text-violet-400/70" />
          <h3 className="mt-3 text-base font-bold text-white">No weekly picks generated yet</h3>
          <p className="mt-1 text-xs text-slate-400">
            Tap <strong>Refresh Weekly Picks</strong> to scan AniList recommendations from your S & A+ tier shows.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {items.map((cand) => {
            const added = addedIds.has(cand.id);
            return (
              <div
                key={cand.id}
                className="flex gap-3.5 rounded-[20px] border border-white/[0.08] bg-[#0B0D1C] p-3.5 transition-colors hover:border-white/[0.16]"
              >
                {cand.cover_image ? (
                  <img
                    src={cand.cover_image}
                    alt={cand.title}
                    className="h-28 w-20 shrink-0 rounded-xl object-cover"
                    loading="lazy"
                  />
                ) : (
                  <div className="flex h-28 w-20 shrink-0 items-center justify-center rounded-xl bg-white/[0.05] text-[10px] text-slate-500">
                    No Art
                  </div>
                )}

                <div className="flex min-w-0 flex-1 flex-col justify-between">
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="line-clamp-2 text-sm font-bold leading-snug text-white">{cand.title}</h3>
                      <span className="shrink-0 rounded-full bg-violet-500/20 px-2 py-0.5 text-[11px] font-extrabold text-violet-200">
                        {Math.round(cand.match_score)}%
                      </span>
                    </div>
                    <p className="mt-1 text-[11px] text-slate-400">
                      {cand.format}
                      {cand.year ? ` · ${cand.year}` : ''}
                      {cand.episodes ? ` · ${cand.episodes} ep` : ''}
                    </p>
                    <p className="mt-1 line-clamp-2 text-[11px] text-slate-300">
                      Because you loved <span className="font-semibold text-violet-300">{cand.source_anchor_title}</span>
                    </p>
                    {cand.reason && (
                      <p className="mt-0.5 line-clamp-2 text-[10px] leading-snug text-slate-400">
                        {cand.reason}
                      </p>
                    )}
                  </div>

                  <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-slate-400">
                        <Headphones className="h-3 w-3 text-emerald-400" />
                        Dub: {cand.dub_confidence}
                      </span>
                      <button
                        type="button"
                        disabled={busyId === cand.id}
                        onClick={() => handleDismiss(cand, 'not_my_taste')}
                        className="rounded-full bg-white/[0.04] px-2 py-0.5 text-[10px] font-medium text-slate-400 hover:bg-rose-500/15 hover:text-rose-200"
                      >
                        Not my taste
                      </button>
                      <button
                        type="button"
                        disabled={busyId === cand.id}
                        onClick={() => handleDismiss(cand, 'already_watched')}
                        className="rounded-full bg-white/[0.04] px-2 py-0.5 text-[10px] font-medium text-slate-400 hover:bg-white/[0.12] hover:text-white"
                      >
                        Seen it
                      </button>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={busyId === cand.id}
                        onClick={() => handleDismiss(cand, 'not_interested')}
                        aria-label="Not interested"
                        title="Not interested"
                        className="ac-press inline-flex h-9 w-9 items-center justify-center rounded-full bg-white/[0.06] text-slate-400 hover:bg-rose-500/20 hover:text-rose-300"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={busyId === cand.id || added}
                        onClick={() => handleAdd(cand)}
                        className={`ac-press inline-flex min-h-[36px] items-center gap-1 rounded-full px-3.5 text-[11px] font-bold transition ${
                          added
                            ? 'bg-emerald-500/20 text-emerald-300'
                            : 'bg-white text-[#07090D] hover:bg-slate-200'
                        }`}
                      >
                        {busyId === cand.id ? (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        ) : added ? (
                          <Check className="h-3 w-3" />
                        ) : (
                          <Plus className="h-3 w-3" />
                        )}
                        {added ? 'Added' : 'Watchlist'}
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
