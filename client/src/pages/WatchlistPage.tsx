import React, { useMemo, useState } from 'react';
import { m } from 'motion/react';
import { Search, SlidersHorizontal, EyeOff, RotateCcw, X } from 'lucide-react';
import { api } from '../api';
import type { ScoredAnime, TierKey, WatchlistResponse } from '../types';
import { useSwrCache } from '../hooks/useSwrCache';
import { SPRING_PILL } from '../motion/primitives';
import { PosterCard } from '../components/PosterCard';
import { PosterWallSkeleton } from '../components/Skeletons';
import { LiveDownloadsBar, useArrDownloadQueue } from '../components/LiveDownloadsBar';

type SortKey = 'match' | 'rating' | 'shortest' | 'plex' | 'alpha';
type SegmentFilter = 'all' | 'watching' | 'wishlist' | 'hidden';

interface Props {
  refreshKey: number;
  activeGenre: string;
  showLiveDownloads?: boolean;
  onOpenFilters: () => void;
  onOpenDetail: (anime: ScoredAnime) => void;
  onOpenDrop: (anime: ScoredAnime) => void;
  onWatchNow: (anime: ScoredAnime) => void;
  onQuickIncrementEp: (anime: ScoredAnime) => Promise<void> | void;
  onQuickMoveTier: (anime: ScoredAnime, tier: TierKey) => Promise<void> | void;
}

export function WatchlistPage({
  refreshKey,
  activeGenre,
  showLiveDownloads = true,
  onOpenFilters,
  onOpenDetail,
  onOpenDrop,
  onWatchNow,
  onQuickIncrementEp,
  onQuickMoveTier,
}: Props) {
  const [filter, setFilter] = useState<SegmentFilter>('all');
  const [tierFilter, setTierFilter] = useState('all');
  const [sortBy, setSortBy] = useState<SortKey>('match');
  const [search, setSearch] = useState('');

  const swrKey = `watchlist:${filter}:${tierFilter}:${activeGenre}`;
  const { data, isLoading, isValidating, error, revalidate } = useSwrCache<WatchlistResponse>(
    swrKey,
    () => api.getWatchlist({ filter, predicted_tier: tierFilter, genre_key: activeGenre }),
    { refreshToken: refreshKey }
  );
  const downloads = useArrDownloadQueue(showLiveDownloads);

  // Instant local search + sort on top of SWR-cached list (zero network debounce lag!)
  const displayedItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = [...(data?.items || [])].filter((a) => {
      if (!q) return true;
      return (
        a.title.toLowerCase().includes(q) ||
        (a.alt_titles || []).some((t) => t.toLowerCase().includes(q)) ||
        (a.genres || []).some((g) => g.toLowerCase().includes(q))
      );
    });
    if (sortBy === 'rating') {
      list.sort((a, b) => (b.community_rating || 0) - (a.community_rating || 0) || b.match_score - a.match_score);
    } else if (sortBy === 'shortest') {
      list.sort((a, b) => (a.episodes_total || 999) - (b.episodes_total || 999) || b.match_score - a.match_score);
    } else if (sortBy === 'plex') {
      list.sort(
        (a, b) =>
          Number(Boolean(b.plex_available || b.jellyfin_available)) -
            Number(Boolean(a.plex_available || a.jellyfin_available)) || b.match_score - a.match_score
      );
    } else if (sortBy === 'alpha') {
      list.sort((a, b) => a.title.localeCompare(b.title));
    }
    return list;
  }, [data?.items, search, sortBy]);

  const hasLocalFilters = filter !== 'all' || tierFilter !== 'all' || search.trim() !== '' || sortBy !== 'match';

  function resetLocal() {
    setFilter('all');
    setTierFilter('all');
    setSearch('');
    setSortBy('match');
  }

  return (
    <div className="ac-view-enter pt-nav-safe mx-auto max-w-6xl space-y-6 px-4 pb-16 sm:px-6">
      {/* Minimal Streaming Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="flex items-baseline gap-3">
            <h1 className="font-display text-2xl font-extrabold tracking-tight text-white sm:text-3xl">
              Watchlist
            </h1>
            <span className="text-xs font-semibold text-slate-400 tabular-nums">
              {displayedItems.length} {displayedItems.length === 1 ? 'title' : 'titles'}
              {isValidating && data ? ' · syncing…' : ''}
            </span>
          </div>
          <p className="mt-1 text-xs text-slate-400">
            Ranked by your taste engine. Open a poster for details and actions.
          </p>
        </div>

        {/* Clean inline search + Sort + Tier */}
        <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:flex-wrap sm:items-center">
          <div className="relative w-full sm:w-52">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter wall..."
              aria-label="Filter watchlist posters"
              className="h-10 w-full rounded-full border border-white/[0.10] bg-white/[0.04] pl-9 pr-8 text-xs text-white placeholder-slate-500 focus:border-violet-400 focus:outline-none"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                aria-label="Clear filter"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto">
            <select
              value={tierFilter}
              onChange={(e) => setTierFilter(e.target.value)}
              aria-label="Filter by predicted tier"
              className="ac-select h-10 w-full rounded-full border border-white/[0.10] bg-[#0C0E1D] pl-3.5 text-xs font-semibold text-slate-200 focus:border-violet-400 focus:outline-none sm:w-auto"
            >
              <option value="all">All Tiers</option>
              <option value="S">Predicted S</option>
              <option value="A+">Predicted A+</option>
              <option value="A">Predicted A</option>
              <option value="B">Predicted B</option>
              <option value="C">Risky (C)</option>
            </select>

            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as SortKey)}
              aria-label="Sort watchlist"
              className="ac-select h-10 w-full rounded-full border border-white/[0.10] bg-[#0C0E1D] pl-3.5 text-xs font-semibold text-slate-200 focus:border-violet-400 focus:outline-none sm:w-auto"
            >
              <option value="match">Best Match</option>
              <option value="rating">Community Rating</option>
              <option value="shortest">Shortest First</option>
              <option value="plex">On Media Server First</option>
              <option value="alpha">A–Z</option>
            </select>
          </div>
        </div>
      </div>

      {/* Segment Switcher with layoutId shared pill */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="no-scrollbar inline-flex max-w-full items-center gap-0.5 overflow-x-auto rounded-full bg-white/[0.04] p-1 ring-1 ring-inset ring-white/[0.08] sm:gap-1">
          {(
            [
              { id: 'all' as const, label: `All`, count: data?.counts.eligibleQueue },
              { id: 'watching' as const, label: `Watching`, count: data?.counts.watching },
              { id: 'wishlist' as const, label: `Unwatched` },
              { id: 'hidden' as const, label: `Hidden`, count: data?.hiddenNoDubCount },
            ] as const
          ).map((seg) => {
            const active = filter === seg.id;
            return (
              <button
                key={seg.id}
                type="button"
                onClick={() => setFilter(seg.id)}
                className={`ac-press relative isolate inline-flex min-h-[36px] shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2.5 text-[11px] font-semibold transition-colors duration-150 sm:gap-1.5 sm:px-3.5 sm:text-xs ${
                  active ? 'text-[#060711]' : 'text-slate-400 hover:text-white'
                }`}
              >
                {active && (
                  <m.span
                    layoutId="watchlist-seg-pill"
                    transition={SPRING_PILL}
                    className="absolute inset-0 z-0 rounded-full bg-white shadow-sm"
                  />
                )}
                <span className="relative z-10">{seg.label}</span>
                {'count' in seg && seg.count !== undefined && (
                  <span
                    className={`relative z-10 tabular-nums text-[10px] sm:text-[11px] ${
                      active ? 'text-[#060711]/70' : 'text-slate-500'
                    }`}
                  >
                    {seg.count}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2">
          {hasLocalFilters && (
            <button
              type="button"
              onClick={resetLocal}
              className="ac-press inline-flex min-h-[34px] items-center gap-1 rounded-full bg-white/[0.06] px-3 text-xs font-semibold text-slate-300 hover:bg-white/[0.12] hover:text-white"
            >
              <RotateCcw className="h-3 w-3" /> Reset
            </button>
          )}
          <button
            type="button"
            onClick={onOpenFilters}
            className="ac-press inline-flex min-h-[34px] items-center gap-1.5 rounded-full bg-white/[0.05] px-3 text-xs font-semibold text-slate-300 ring-1 ring-inset ring-white/[0.08] hover:bg-white/[0.10] hover:text-white"
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            {activeGenre !== 'all' ? `Genre: ${activeGenre}` : 'Genre & Dub'}
          </button>
        </div>
      </div>

      {error && (
        <div className="flex items-center justify-between gap-3 rounded-2xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs text-rose-200">
          <span>{error}</span>
          <button
            type="button"
            onClick={() => revalidate(true)}
            className="ac-press inline-flex min-h-[34px] items-center rounded-full bg-rose-500/20 px-3.5 font-bold text-rose-100 hover:bg-rose-500/30"
          >
            Retry
          </button>
        </div>
      )}

      {/* Live Sonarr / Radarr Downloads directly inside Watchlist */}
      {showLiveDownloads && (
        <LiveDownloadsBar
          items={downloads.items}
          loading={downloads.loading}
          onRefresh={downloads.refresh}
          onOpenAnimeById={(id) => {
            const found = data?.items.find((x) => x.id === id);
            if (found) onOpenDetail(found);
          }}
        />
      )}

      {/* PURE 2:3 POSTER WALL (Desktop, Tablet & Mobile) */}
      {isLoading ? (
        <PosterWallSkeleton count={10} />
      ) : displayedItems.length === 0 ? (
        <div className="rounded-[26px] border border-white/[0.07] bg-[#0B0E1E]/60 p-14 text-center">
          {filter === 'hidden' ? (
            <p className="inline-flex items-center gap-2 text-sm text-slate-400">
              <EyeOff className="h-4 w-4" /> No anime hidden by the English Dub rule right now.
            </p>
          ) : (
            <div className="space-y-3">
              <p className="text-sm font-semibold text-white">No posters match your current filters.</p>
              <p className="text-xs text-slate-400">
                Try clearing your search or widening your Genre &amp; Dub filters.
              </p>
              {hasLocalFilters && (
                <button
                  type="button"
                  onClick={resetLocal}
                  className="ac-press mt-2 inline-flex min-h-[40px] items-center gap-1.5 rounded-full bg-white px-5 text-xs font-bold text-[#060711] hover:bg-slate-200"
                >
                  <RotateCcw className="h-3.5 w-3.5" /> Clear Filters
                </button>
              )}
            </div>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 sm:gap-5">
          {displayedItems.map((anime, idx) => (
            <PosterCard
              key={anime.id}
              anime={anime}
              index={idx}
              activeDownload={showLiveDownloads ? downloads.byAnimeId.get(anime.id) || null : null}
              onOpenDetail={onOpenDetail}
              onWatchNow={onWatchNow}
              onQuickIncrementEp={onQuickIncrementEp}
              onQuickMoveTier={onQuickMoveTier}
              onOpenDrop={onOpenDrop}
            />
          ))}
        </div>
      )}
    </div>
  );
}
