import React, { useState, useEffect, useCallback } from 'react';
import { Search, Headphones, Play, ThumbsDown, EyeOff } from 'lucide-react';
import { api } from '../api';
import type { ScoredAnime, WatchlistResponse } from '../types';
import { TierPill, DubPill, WarningPills } from '../components/TierBadges';

interface Props {
  refreshKey: number;
  onOpenDetail: (anime: ScoredAnime) => void;
  onOpenDrop: (anime: ScoredAnime) => void;
  onWatchNow: (anime: ScoredAnime) => void;
  onDealbreakersChanged: () => void;
}

export function WatchlistPage({
  refreshKey,
  onOpenDetail,
  onOpenDrop,
  onWatchNow,
  onDealbreakersChanged,
}: Props) {
  const [data, setData] = useState<WatchlistResponse | null>(null);
  const [filter, setFilter] = useState<'all' | 'watching' | 'wishlist' | 'hidden'>('all');
  const [tierFilter, setTierFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.getWatchlist({ filter, search, predicted_tier: tierFilter });
      setData(res);
    } finally {
      setLoading(false);
    }
  }, [filter, search, tierFilter, refreshKey]);

  useEffect(() => {
    const t = setTimeout(load, 150);
    return () => clearTimeout(t);
  }, [load]);

  async function toggleHideNoDub() {
    if (!data) return;
    await api.updateDealbreakers({ hide_no_dub: !data.dealbreakers.hide_no_dub });
    onDealbreakersChanged();
    load();
  }

  return (
    <div className="ac-view-enter space-y-6">
      {/* Header & EN Dub Toggle */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-white sm:text-3xl">Ranked Watchlist</h1>
          <p className="mt-1 text-xs text-slate-400 sm:text-sm">
            Ordered strictly by similarity to your S-Tier anchors, romance pacing, and active dealbreakers.
          </p>
        </div>

        {data && (
          <button
            type="button"
            onClick={toggleHideNoDub}
            className={`ac-press inline-flex min-h-[38px] items-center gap-2 rounded-full px-4 py-2 text-xs font-bold transition ring-1 ring-inset ${
              data.dealbreakers.hide_no_dub
                ? 'bg-emerald-500/15 text-emerald-300 ring-emerald-500/35'
                : 'bg-white/[0.05] text-slate-300 ring-white/10 hover:bg-white/[0.1]'
            }`}
          >
            <Headphones className="h-3.5 w-3.5" />
            Hard-Hide No EN Dub: {data.dealbreakers.hide_no_dub ? 'ON' : 'OFF'}
          </button>
        )}
      </div>

      {/* Filter Bar */}
      <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
        <div className="flex gap-1 overflow-x-auto rounded-full bg-white/[0.04] p-1 ring-1 ring-inset ring-white/[0.07]">
          {[
            { id: 'all', label: `Watchable (${data?.counts.eligibleQueue ?? 0})` },
            { id: 'watching', label: `Watching (${data?.counts.watching ?? 0})` },
            { id: 'wishlist', label: 'Not Started' },
            { id: 'hidden', label: `Hidden (${data?.hiddenNoDubCount ?? 0})` },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setFilter(t.id as typeof filter)}
              className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
                filter === t.id ? 'bg-white text-[#07090D]' : 'text-slate-400 hover:text-white'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <div className="relative flex-1 sm:flex-none">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search queue..."
              className="w-full rounded-full border border-white/10 bg-white/[0.04] py-2 pl-9 pr-3 text-xs text-white placeholder-slate-500 focus:border-indigo-400 focus:outline-none sm:w-52 sm:py-1.5"
            />
          </div>

          <select
            value={tierFilter}
            onChange={(e) => setTierFilter(e.target.value)}
            aria-label="Filter by predicted tier"
            className="rounded-full border border-white/10 bg-[#0D111A] px-3 py-2 text-xs font-semibold text-slate-200 focus:border-indigo-400 focus:outline-none sm:py-1.5"
          >
            <option value="all">All Tiers</option>
            <option value="S">Predicted S</option>
            <option value="A+">Predicted A+</option>
            <option value="A">Predicted A</option>
            <option value="B">Predicted B</option>
            <option value="C">Risky (C)</option>
          </select>
        </div>
      </div>

      {/* Queue Display: Big 2-Column Visual Poster Cards on Mobile, Spacious Ranked Rows on Desktop */}
      {loading ? (
        <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-1 sm:gap-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="aspect-[2/3] animate-pulse rounded-2xl bg-white/[0.04] sm:aspect-auto sm:h-32" />
          ))}
        </div>
      ) : !data?.items.length ? (
        <div className="rounded-3xl border border-white/[0.07] bg-white/[0.02] p-12 text-center text-sm text-slate-400">
          {filter === 'hidden' ? (
            <span className="inline-flex items-center gap-2">
              <EyeOff className="h-4 w-4" /> No anime hidden by the English Dub rule right now.
            </span>
          ) : (
            'No anime match your current filters.'
          )}
        </div>
      ) : (
        <>
          {/* MOBILE: Big 2-Column Poster Cards (< sm) */}
          <div className="grid grid-cols-2 gap-3.5 sm:hidden">
            {data.items.map((anime, idx) => (
              <div
                key={anime.id}
                className="flex flex-col overflow-hidden rounded-2xl border border-white/[0.08] bg-[#0D111A]"
              >
                <button
                  type="button"
                  onClick={() => onOpenDetail(anime)}
                  className="relative aspect-[2/3] w-full overflow-hidden bg-slate-900 text-left"
                >
                  {anime.poster_url && (
                    <img
                      src={anime.poster_url}
                      alt={anime.title}
                      loading="lazy"
                      className="h-full w-full object-cover"
                    />
                  )}
                  <div className="absolute inset-0 bg-gradient-to-t from-[#0D111A] via-transparent to-black/60" />

                  <div className="absolute left-2 top-2 flex items-center gap-1">
                    <span className="rounded-full bg-black/75 px-2 py-0.5 text-[10px] font-bold text-slate-200 backdrop-blur">
                      #{idx + 1}
                    </span>
                    <TierPill tier={anime.predicted_tier} label={anime.predicted_tier} size="xs" />
                  </div>

                  <div className="absolute bottom-2 left-2 right-2 flex items-center justify-between">
                    <DubPill status={anime.dub_status} compact />
                    <span className="rounded-full bg-black/75 px-2 py-0.5 text-[11px] font-extrabold text-amber-300 backdrop-blur">
                      {anime.match_score}%
                    </span>
                  </div>
                </button>

                <div className="flex flex-1 flex-col justify-between p-3">
                  <div>
                    <button
                      type="button"
                      onClick={() => onOpenDetail(anime)}
                      className="line-clamp-2 text-left text-xs font-bold leading-snug text-white"
                    >
                      {anime.title}
                    </button>
                    <p className="mt-1 line-clamp-2 text-[10px] leading-relaxed text-slate-400">
                      {anime.pacing_note}
                    </p>
                  </div>

                  <div className="mt-3 flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => onWatchNow(anime)}
                      className="ac-press inline-flex min-h-[36px] flex-1 items-center justify-center gap-1 rounded-full bg-white text-[11px] font-bold text-[#07090D]"
                    >
                      <Play className="h-3 w-3 fill-current" />
                      {anime.watch_status === 'watching' ? 'Continue' : 'Start'}
                    </button>
                    <button
                      type="button"
                      onClick={() => onOpenDrop(anime)}
                      aria-label={`Drop ${anime.title}`}
                      className="ac-press inline-flex min-h-[36px] min-w-[36px] items-center justify-center rounded-full bg-rose-500/15 text-rose-300 ring-1 ring-inset ring-rose-500/25"
                    >
                      <ThumbsDown className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>

          {/* DESKTOP/TABLET: Spacious Horizontal Ranked Rows (sm+) */}
          <div className="hidden space-y-3 sm:block">
            {data.items.map((anime, idx) => (
              <div
                key={anime.id}
                className="group flex items-center gap-4 rounded-2xl border border-white/[0.07] bg-[#0D111A] p-4 transition hover:border-white/20"
              >
                <div className="flex items-center gap-3.5 shrink-0">
                  <span className="w-7 text-center text-sm font-extrabold text-slate-500 tabular-nums">
                    #{idx + 1}
                  </span>
                  <button
                    type="button"
                    onClick={() => onOpenDetail(anime)}
                    className="ac-press aspect-[2/3] w-20 overflow-hidden rounded-xl bg-slate-900 ring-1 ring-white/10"
                  >
                    {anime.poster_url && (
                      <img src={anime.poster_url} alt={anime.title} loading="lazy" className="h-full w-full object-cover" />
                    )}
                  </button>
                </div>

                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onOpenDetail(anime)}
                      className="text-left text-base font-bold text-white hover:text-indigo-300"
                    >
                      {anime.title}
                    </button>
                    <TierPill tier={anime.predicted_tier} label={`${anime.predicted_tier} · ${anime.match_score}%`} size="xs" />
                    <DubPill status={anime.dub_status} compact />
                    <span className="text-[11px] text-slate-500">
                      {anime.episodes_total ? `${anime.episodes_total} eps` : anime.format}
                      {anime.release_year ? ` · ${anime.release_year}` : ''}
                    </span>
                  </div>

                  <p className="text-xs text-slate-300">{anime.vibe_summary}</p>
                  <p className="text-[11px] text-indigo-300/90">{anime.pacing_note}</p>
                  <WarningPills warnings={anime.warnings} />
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onWatchNow(anime)}
                    className="ac-press inline-flex items-center gap-1.5 rounded-full bg-white px-4 py-2 text-xs font-bold text-[#07090D] hover:bg-slate-200"
                  >
                    <Play className="h-3 w-3 fill-current" />
                    {anime.watch_status === 'watching' ? 'Continue' : 'Start'}
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenDrop(anime)}
                    title="Drop & teach engine"
                    className="ac-press rounded-full bg-rose-500/10 p-2 text-rose-300 ring-1 ring-inset ring-rose-500/25 hover:bg-rose-500/25"
                  >
                    <ThumbsDown className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
