import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { m } from 'motion/react';
import {
  Search,
  SlidersHorizontal,
  EyeOff,
  RotateCcw,
  X,
  Plus,
  CheckSquare,
  Square,
  ListFilter,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { api } from '../api';
import type { CustomListItem, ScoredAnime, TierKey, WatchlistResponse } from '../types';
import { useSwrCache } from '../hooks/useSwrCache';
import { SPRING_PILL } from '../motion/primitives';
import { PosterCard } from '../components/PosterCard';
import { PosterWallSkeleton } from '../components/Skeletons';
import { LiveDownloadsBar, useArrDownloadQueue } from '../components/LiveDownloadsBar';
import { LivePlexWatchlistBar } from '../components/LivePlexWatchlistBar';
import { MoonlitSelect } from '../components/MoonlitSelect';

type SortKey = 'match' | 'rating' | 'shortest' | 'plex' | 'alpha';
type SegmentFilter = 'all' | 'watching' | 'completed' | 'wishlist' | 'on_hold' | 'dropped' | 'hidden';

const PAGE_CHUNK_SIZE = 60;

interface Props {
  refreshKey: number;
  activeGenre: string;
  showLiveDownloads?: boolean;
  showLivePlex?: boolean;
  cardDensity?: 'cozy' | 'comfortable' | 'compact';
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
  showLivePlex = true,
  cardDensity = 'comfortable',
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
  const [visibleCount, setVisibleCount] = useState(PAGE_CHUNK_SIZE);

  // Custom & Smart Lists state
  const [lists, setLists] = useState<CustomListItem[]>([]);
  const [activeListId, setActiveListId] = useState<number | null>(null);
  const [showListForm, setShowListForm] = useState(false);
  const [listName, setListName] = useState('');
  const [listIsSmart, setListIsSmart] = useState(false);
  const [smartMaxEps, setSmartMaxEps] = useState('');
  const [smartMinRating, setSmartMinRating] = useState('');
  const [smartDubOnly, setSmartDubOnly] = useState(false);
  const [smartLocalOnly, setSmartLocalOnly] = useState(false);
  const [savingList, setSavingList] = useState(false);

  // Bulk Selection state
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkStatusMsg, setBulkStatusMsg] = useState<string | null>(null);

  const swrKey = `watchlist:${filter}:${tierFilter}:${activeGenre}`;
  const { data, isLoading, isValidating, error, revalidate } = useSwrCache<WatchlistResponse>(
    swrKey,
    () => api.getWatchlist({ filter, predicted_tier: tierFilter, genre_key: activeGenre }),
    { refreshToken: refreshKey }
  );
  const downloads = useArrDownloadQueue(showLiveDownloads);

  const loadLists = useCallback(async () => {
    try {
      const res = await api.getLists();
      setLists(res.lists || []);
    } catch {
      // non-fatal
    }
  }, []);

  useEffect(() => {
    loadLists();
  }, [loadLists, refreshKey]);

  // Reset windowed slice whenever filter/search/list changes
  useEffect(() => {
    setVisibleCount(PAGE_CHUNK_SIZE);
  }, [filter, tierFilter, activeGenre, search, sortBy, activeListId]);

  const activeList = useMemo(
    () => (activeListId !== null ? lists.find((l) => l.id === activeListId) || null : null),
    [lists, activeListId]
  );

  // Instant local search + list filter + sort on top of SWR-cached list
  const displayedItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    const listIdSet = activeList ? new Set(activeList.item_ids || []) : null;
    const list = [...(data?.items || [])].filter((a) => {
      if (listIdSet && !listIdSet.has(a.id)) return false;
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
          Number(Boolean(b.plex_available || b.jellyfin_available || b.emby_available)) -
            Number(Boolean(a.plex_available || a.jellyfin_available || a.emby_available)) ||
          b.match_score - a.match_score
      );
    } else if (sortBy === 'alpha') {
      list.sort((a, b) => a.title.localeCompare(b.title));
    }
    return list;
  }, [data?.items, search, sortBy, activeList]);

  const windowedItems = useMemo(
    () => displayedItems.slice(0, visibleCount),
    [displayedItems, visibleCount]
  );

  const hasLocalFilters =
    filter !== 'all' || tierFilter !== 'all' || search.trim() !== '' || sortBy !== 'match' || activeListId !== null;

  function resetLocal() {
    setFilter('all');
    setTierFilter('all');
    setSearch('');
    setSortBy('match');
    setActiveListId(null);
  }

  const toggleSelectId = (id: number) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const runBulkAction = async (
    action: 'set_status' | 'set_tier' | 'add_to_list' | 'delete',
    value?: unknown
  ) => {
    const ids = Array.from(selectedIds);
    if (!ids.length) return;
    if (action === 'delete' && !window.confirm(`Delete ${ids.length} selected anime from your library?`)) {
      return;
    }
    setBulkBusy(true);
    setBulkStatusMsg(null);
    try {
      const res = await api.executeBulkAnimeAction({ animeIds: ids, action, value });
      setBulkStatusMsg(`Updated ${res.affected} anime.`);
      setSelectedIds(new Set());
      setSelectMode(false);
      revalidate(true);
      loadLists();
    } catch (err) {
      setBulkStatusMsg(err instanceof Error ? err.message : 'Bulk action failed');
    } finally {
      setBulkBusy(false);
    }
  };

  const handleCreateList = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!listName.trim()) return;
    setSavingList(true);
    try {
      const created = await api.createList({
        name: listName.trim(),
        is_smart: listIsSmart,
        smart_rules: listIsSmart
          ? {
              maxEpisodes: smartMaxEps ? Number(smartMaxEps) : null,
              minRating: smartMinRating ? Number(smartMinRating) : null,
              dubOnly: smartDubOnly,
              availableLocally: smartLocalOnly,
            }
          : undefined,
      });
      setListName('');
      setSmartMaxEps('');
      setSmartMinRating('');
      setSmartDubOnly(false);
      setSmartLocalOnly(false);
      setShowListForm(false);
      await loadLists();
      if (created.list?.id) setActiveListId(created.list.id);
    } finally {
      setSavingList(false);
    }
  };

  return (
    <div className="ac-view-enter pt-nav-safe mx-auto max-w-6xl space-y-5 overflow-x-clip px-4 pb-28 sm:px-6 sm:pb-20">
      {/* Minimal Streaming Header */}
      <div className="flex flex-col gap-4 border-b border-white/[0.07] pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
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
            Ranked by your taste engine. Filter with Custom/Smart Lists or multi-select for bulk edits.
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
            <MoonlitSelect
              value={tierFilter}
              onChange={setTierFilter}
              ariaLabel="Filter by predicted tier"
              size="sm"
              className="w-full sm:w-36"
              options={[
                { value: 'all', label: 'All Tiers' },
                { value: 'S', label: 'Predicted S' },
                { value: 'A+', label: 'Predicted A+' },
                { value: 'A', label: 'Predicted A' },
                { value: 'B', label: 'Predicted B' },
                { value: 'C', label: 'Risky (C)' },
              ]}
            />

            <MoonlitSelect
              value={sortBy}
              onChange={(v) => setSortBy(v as SortKey)}
              ariaLabel="Sort watchlist"
              size="sm"
              className="w-full sm:w-44"
              options={[
                { value: 'match', label: 'Best Match' },
                { value: 'rating', label: 'Community Rating' },
                { value: 'shortest', label: 'Shortest First' },
                { value: 'plex', label: 'On Media Server First' },
                { value: 'alpha', label: 'A–Z' },
              ]}
            />
          </div>
        </div>
      </div>

      {/* Segment Switcher + Bulk Select Toggle */}
      <div data-tour="watchlist-segments" className="flex flex-wrap items-center justify-between gap-2">
        <div className="no-scrollbar ac-glass inline-flex max-w-full items-center gap-0.5 overflow-x-auto rounded-full p-1 ring-1 ring-inset ring-white/[0.10] sm:gap-1">
          {(
            [
              { id: 'all' as const, label: 'All', count: data?.counts.eligibleQueue },
              { id: 'watching' as const, label: 'Watching', count: data?.counts.watching },
              { id: 'completed' as const, label: 'Completed', count: (data?.counts as Record<string, number | undefined>)?.completed },
              { id: 'wishlist' as const, label: 'Planned', count: (data?.counts as Record<string, number | undefined>)?.wishlist },
              { id: 'on_hold' as const, label: 'Paused' },
              { id: 'dropped' as const, label: 'Dropped', count: (data?.counts as Record<string, number | undefined>)?.dropped },
              { id: 'hidden' as const, label: 'Hidden', count: data?.hiddenNoDubCount },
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

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setSelectMode((v) => !v);
              setSelectedIds(new Set());
              setBulkStatusMsg(null);
            }}
            className={`ac-press inline-flex min-h-[34px] items-center gap-1.5 rounded-full px-3 text-xs font-semibold ring-1 ring-inset ${
              selectMode
                ? 'bg-violet-500/25 text-violet-100 ring-violet-400/40'
                : 'bg-white/[0.05] text-slate-300 ring-white/[0.08] hover:bg-white/[0.10] hover:text-white'
            }`}
          >
            <CheckSquare className="h-3.5 w-3.5" />
            {selectMode ? `Selecting (${selectedIds.size})` : 'Bulk Select'}
          </button>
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

      {/* Custom & Smart Lists Pill Row */}
      <div className="flex flex-wrap items-center gap-2">
        <span className="inline-flex items-center gap-1 text-[11px] font-bold uppercase tracking-wider text-slate-400">
          <ListFilter className="h-3.5 w-3.5" /> Lists:
        </span>
        <button
          type="button"
          onClick={() => setActiveListId(null)}
          className={`rounded-full px-3 py-1 text-xs font-semibold transition-colors ${
            activeListId === null
              ? 'bg-violet-500/25 text-violet-200 ring-1 ring-violet-400/40'
              : 'bg-white/[0.04] text-slate-300 hover:bg-white/[0.08]'
          }`}
        >
          All Library
        </button>
        {lists.map((l) => (
          <div key={l.id} className="inline-flex items-center">
            <button
              type="button"
              onClick={() => setActiveListId(l.id === activeListId ? null : l.id)}
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold transition-colors ${
                activeListId === l.id
                  ? 'bg-violet-500 text-white'
                  : 'bg-white/[0.04] text-slate-300 hover:bg-white/[0.09]'
              }`}
            >
              {l.is_smart && <Sparkles className="h-3 w-3 text-amber-300" />}
              {l.name}
              <span className="opacity-70 tabular-nums">({l.item_count})</span>
            </button>
            {activeListId === l.id && (
              <button
                type="button"
                aria-label={`Delete list ${l.name}`}
                onClick={async () => {
                  await api.deleteList(l.id);
                  setActiveListId(null);
                  loadLists();
                }}
                className="ml-1 rounded-full p-1 text-slate-400 hover:bg-rose-500/15 hover:text-rose-300"
              >
                <Trash2 className="h-3 w-3" />
              </button>
            )}
          </div>
        ))}
        <button
          type="button"
          onClick={() => setShowListForm((v) => !v)}
          className="inline-flex items-center gap-1 rounded-full border border-dashed border-white/20 px-3 py-1 text-xs font-semibold text-slate-300 hover:border-violet-400/50 hover:text-white"
        >
          <Plus className="h-3 w-3" /> New List
        </button>
      </div>

      {/* Inline Custom / Smart List Creator */}
      {showListForm && (
        <form
          onSubmit={handleCreateList}
          className="ac-surface-card space-y-3 p-4"
        >
          <div className="flex flex-wrap items-center gap-3">
            <input
              type="text"
              value={listName}
              onChange={(e) => setListName(e.target.value)}
              placeholder="List name (e.g., Weekend Short Binges)"
              className="min-w-[200px] flex-1 rounded-2xl border border-white/[0.1] bg-white/[0.04] px-3.5 py-2 text-xs text-white placeholder:text-slate-500 focus:border-violet-400 focus:outline-none"
            />
            <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-slate-200">
              <input
                type="checkbox"
                checked={listIsSmart}
                onChange={(e) => setListIsSmart(e.target.checked)}
                className="rounded accent-violet-500"
              />
              Smart List (auto-filtered rules)
            </label>
          </div>
          {listIsSmart && (
            <div className="flex flex-wrap items-center gap-3 text-xs">
              <input
                type="number"
                min={1}
                value={smartMaxEps}
                onChange={(e) => setSmartMaxEps(e.target.value)}
                placeholder="Max episodes (e.g. 13)"
                className="w-44 rounded-2xl border border-white/[0.1] bg-white/[0.04] px-3.5 py-1.5 text-xs text-white focus:border-violet-400 focus:outline-none"
              />
              <input
                type="number"
                step="0.5"
                min={0}
                max={10}
                value={smartMinRating}
                onChange={(e) => setSmartMinRating(e.target.value)}
                placeholder="Min rating (0-10)"
                className="w-36 rounded-2xl border border-white/[0.1] bg-white/[0.04] px-3.5 py-1.5 text-xs text-white focus:border-violet-400 focus:outline-none"
              />
              <label className="inline-flex items-center gap-1.5 text-slate-300">
                <input type="checkbox" checked={smartDubOnly} onChange={(e) => setSmartDubOnly(e.target.checked)} />
                EN Dub Only
              </label>
              <label className="inline-flex items-center gap-1.5 text-slate-300">
                <input type="checkbox" checked={smartLocalOnly} onChange={(e) => setSmartLocalOnly(e.target.checked)} />
                On Local Server (Plex/JF/Emby)
              </label>
            </div>
          )}
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowListForm(false)}
              className="rounded-full px-3 py-1.5 text-xs text-slate-400 hover:text-white"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={savingList || !listName.trim()}
              className="rounded-full bg-violet-500 px-4 py-1.5 text-xs font-bold text-white disabled:opacity-50"
            >
              {savingList ? 'Creating…' : 'Create List'}
            </button>
          </div>
        </form>
      )}

      {/* Bulk Operations Bar */}
      {selectMode && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-violet-400/30 bg-violet-500/[0.12] px-4 py-3 text-xs">
          <div className="flex items-center gap-2 font-semibold text-white">
            <span>{selectedIds.size} selected</span>
            <button
              type="button"
              onClick={() => setSelectedIds(new Set(windowedItems.map((i) => i.id)))}
              className="rounded-full bg-white/[0.08] px-2.5 py-1 text-[11px] hover:bg-white/[0.15]"
            >
              Select visible
            </button>
            {selectedIds.size > 0 && (
              <button
                type="button"
                onClick={() => setSelectedIds(new Set())}
                className="rounded-full bg-white/[0.08] px-2.5 py-1 text-[11px] hover:bg-white/[0.15]"
              >
                Clear
              </button>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              disabled={bulkBusy || selectedIds.size === 0}
              onClick={() => runBulkAction('set_status', 'watching')}
              className="rounded-full bg-white/[0.1] px-3 py-1 font-semibold text-white hover:bg-white/[0.2] disabled:opacity-40"
            >
              Mark Watching
            </button>
            <button
              type="button"
              disabled={bulkBusy || selectedIds.size === 0}
              onClick={() => runBulkAction('set_status', 'on_hold')}
              className="rounded-full bg-white/[0.1] px-3 py-1 font-semibold text-white hover:bg-white/[0.2] disabled:opacity-40"
            >
              Mark Paused
            </button>
            <button
              type="button"
              disabled={bulkBusy || selectedIds.size === 0}
              onClick={() => runBulkAction('set_status', 'completed')}
              className="rounded-full bg-emerald-500/25 px-3 py-1 font-semibold text-emerald-100 hover:bg-emerald-500/35 disabled:opacity-40"
            >
              Mark Completed
            </button>
            {lists.filter((l) => !l.is_smart).length > 0 && (
              <MoonlitSelect
                value=""
                disabled={bulkBusy || selectedIds.size === 0}
                size="sm"
                className="w-40"
                placeholder="Add to List…"
                ariaLabel="Add selected anime to list"
                onChange={(val) => {
                  if (val) runBulkAction('add_to_list', Number(val));
                }}
                options={lists
                  .filter((l) => !l.is_smart)
                  .map((l) => ({ value: String(l.id), label: l.name }))}
              />
            )}
            <button
              type="button"
              disabled={bulkBusy || selectedIds.size === 0}
              onClick={() => runBulkAction('delete')}
              className="rounded-full bg-rose-500/25 px-3 py-1 font-semibold text-rose-100 hover:bg-rose-500/35 disabled:opacity-40"
            >
              Delete
            </button>
          </div>
        </div>
      )}

      {bulkStatusMsg && (
        <p className="text-xs font-medium text-emerald-300">{bulkStatusMsg}</p>
      )}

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

      {/* Live Plex Watchlist — exact episode sync & active streams */}
      {showLivePlex && (
        <LivePlexWatchlistBar
          enabled={showLivePlex}
          onOpenAnimeById={(id) => {
            const found = data?.items.find((x) => x.id === id);
            if (found) onOpenDetail(found);
          }}
          onSynced={() => revalidate(true)}
        />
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

      {/* PURE 2:3 POSTER WALL with Windowed Rendering (scales to 10,000+ titles cleanly) */}
      {isLoading ? (
        <PosterWallSkeleton count={10} />
      ) : error && displayedItems.length === 0 ? null : displayedItems.length === 0 ? (
        <div className="ac-surface-card rounded-[26px] border border-white/[0.08] p-14 text-center">
          {filter === 'hidden' ? (
            <p className="inline-flex items-center gap-2 text-sm text-slate-400">
              <EyeOff className="h-4 w-4" /> No anime hidden by the English Dub rule right now.
            </p>
          ) : (
            <div className="space-y-3">
              <p className="text-sm font-semibold text-white">No posters match your current filters.</p>
              <p className="text-xs text-slate-400">
                Try clearing your search or widening your Genre, List, &amp; Dub filters.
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
        <>
          <div
            className={
              cardDensity === 'cozy'
                ? 'grid grid-cols-2 gap-5 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4'
                : cardDensity === 'compact'
                ? 'grid grid-cols-3 gap-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6'
                : 'grid grid-cols-2 gap-4 sm:grid-cols-3 sm:gap-5 md:grid-cols-4 lg:grid-cols-5'
            }
          >
            {windowedItems.map((anime, idx) => {
              const checked = selectedIds.has(anime.id);
              return (
                <div key={anime.id} className="relative">
                  {selectMode && (
                    <button
                      type="button"
                      onClick={() => toggleSelectId(anime.id)}
                      aria-label={`Select ${anime.title}`}
                      className={`absolute inset-0 z-20 flex items-start justify-end rounded-2xl border-2 p-2 transition-colors ${
                        checked
                          ? 'border-violet-400 bg-violet-500/20'
                          : 'border-transparent bg-black/25 hover:border-white/30'
                      }`}
                    >
                      <span className="rounded-lg bg-[#060711]/90 p-1 text-white shadow">
                        {checked ? (
                          <CheckSquare className="h-4 w-4 text-violet-300" />
                        ) : (
                          <Square className="h-4 w-4 text-slate-400" />
                        )}
                      </span>
                    </button>
                  )}
                  <PosterCard
                    anime={anime}
                    index={idx}
                    activeDownload={showLiveDownloads ? downloads.byAnimeId.get(anime.id) || null : null}
                    onOpenDetail={onOpenDetail}
                    onWatchNow={onWatchNow}
                    onQuickIncrementEp={onQuickIncrementEp}
                    onQuickMoveTier={onQuickMoveTier}
                    onOpenDrop={onOpenDrop}
                  />
                </div>
              );
            })}
          </div>

          {visibleCount < displayedItems.length && (
            <div className="flex justify-center pt-4">
              <button
                type="button"
                onClick={() => setVisibleCount((n) => n + PAGE_CHUNK_SIZE)}
                className="ac-press rounded-full border border-white/[0.12] bg-white/[0.05] px-6 py-2.5 text-xs font-bold text-white hover:bg-white/[0.12]"
              >
                Load more ({displayedItems.length - visibleCount} remaining)
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
