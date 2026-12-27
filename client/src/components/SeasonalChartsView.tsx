import React, { useEffect, useMemo, useState } from 'react';
import {
  CalendarRange,
  RefreshCw,
  Plus,
  Check,
  Download,
  Loader2,
  Tv,
  AlertTriangle,
  Star,
  Filter,
} from 'lucide-react';
import { api } from '../api';
import type { AcquisitionState, SeasonalAnimeItem } from '../types';

const SEASONS = ['WINTER', 'SPRING', 'SUMMER', 'FALL'] as const;

export function AcquisitionBadge({ state }: { state?: AcquisitionState | null }) {
  const s = state || 'not_monitored';
  const map: Record<AcquisitionState, { label: string; cls: string }> = {
    not_monitored: {
      label: 'Not Monitored',
      cls: 'bg-white/[0.06] text-slate-400 ring-white/[0.08]',
    },
    monitored: {
      label: 'Monitored',
      cls: 'bg-violet-500/15 text-violet-200 ring-violet-400/30',
    },
    missing: {
      label: 'Missing',
      cls: 'bg-amber-500/15 text-amber-200 ring-amber-400/30',
    },
    downloading: {
      label: 'Downloading',
      cls: 'bg-sky-500/20 text-sky-200 ring-sky-400/40',
    },
    available_locally: {
      label: 'Available Locally',
      cls: 'bg-emerald-500/15 text-emerald-200 ring-emerald-400/30',
    },
    fully_acquired: {
      label: 'Fully Acquired',
      cls: 'bg-emerald-500/25 text-emerald-100 ring-emerald-400/45',
    },
  };
  const cfg = map[s] || map.not_monitored;
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-bold ring-1 ring-inset ${cfg.cls}`}
    >
      {s === 'downloading' && <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-sky-300" />}
      {cfg.label}
    </span>
  );
}

function defaultSeasonYear(): { season: (typeof SEASONS)[number]; year: number } {
  const now = new Date();
  const m = now.getMonth() + 1;
  const season = m <= 3 ? 'WINTER' : m <= 6 ? 'SPRING' : m <= 9 ? 'SUMMER' : 'FALL';
  return { season, year: now.getFullYear() };
}

interface Props {
  onOpenAnimeById: (id: number) => void;
  onLibraryChanged: () => void;
}

export function SeasonalChartsView({ onOpenAnimeById, onLibraryChanged }: Props) {
  const init = useMemo(() => defaultSeasonYear(), []);
  const [season, setSeason] = useState<(typeof SEASONS)[number]>(init.season);
  const [year, setYear] = useState<number>(init.year);
  const [statusFilter, setStatusFilter] = useState<'all' | AcquisitionState>('all');
  const [items, setItems] = useState<SeasonalAnimeItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [stale, setStale] = useState(false);
  const [warning, setWarning] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [actionBanner, setActionBanner] = useState<string | null>(null);

  const years = useMemo(() => {
    const curr = new Date().getFullYear();
    return [curr + 1, curr, curr - 1, curr - 2, curr - 3];
  }, []);

  async function loadChart(s: string, y: number, refresh = false) {
    if (refresh) setRefreshing(true);
    else setLoading(true);
    setError(null);
    try {
      const res = await api.getSeasonalChart({ season: s, year: y, refresh });
      setItems(res.items || []);
      setStale(Boolean(res.stale));
      setWarning(res.warning || null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load seasonal chart');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }

  useEffect(() => {
    loadChart(season, year, false);
  }, [season, year]);

  const countsByState = useMemo(() => {
    const counts: Record<string, number> = { all: items.length };
    for (const item of items) {
      counts[item.acquisition_state] = (counts[item.acquisition_state] || 0) + 1;
    }
    return counts;
  }, [items]);

  const filtered = useMemo(() => {
    if (statusFilter === 'all') return items;
    return items.filter((i) => i.acquisition_state === statusFilter);
  }, [items, statusFilter]);

  async function handleAdd(item: SeasonalAnimeItem) {
    setBusyId(item.anilist_id);
    setActionBanner(null);
    try {
      const added = await api.addAnime({
        title: item.title,
        anilist_id: item.anilist_id,
        mal_id: item.mal_id,
        format: item.format,
        airing_status: item.airing_status,
        release_year: item.release_year,
        episodes_total: item.episodes_total,
        anilist_score: item.anilist_score,
        genres: item.genres,
        poster_url: item.poster_url,
        synopsis: item.synopsis,
        watch_status: 'wishlist',
      });
      setItems((prev) =>
        prev.map((x) =>
          x.anilist_id === item.anilist_id
            ? { ...x, in_library: true, anime_id: added.id, watch_status: 'wishlist' }
            : x
        )
      );
      setActionBanner(`Added "${item.title}" to your watchlist.`);
      onLibraryChanged();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not add anime');
    } finally {
      setBusyId(null);
    }
  }

  async function handleMonitor(item: SeasonalAnimeItem) {
    setBusyId(item.anilist_id);
    setActionBanner(null);
    setError(null);
    try {
      let animeId = item.anime_id;
      if (!animeId) {
        const added = await api.addAnime({
          title: item.title,
          anilist_id: item.anilist_id,
          mal_id: item.mal_id,
          format: item.format,
          airing_status: item.airing_status,
          release_year: item.release_year,
          episodes_total: item.episodes_total,
          anilist_score: item.anilist_score,
          genres: item.genres,
          poster_url: item.poster_url,
          synopsis: item.synopsis,
          watch_status: 'wishlist',
        });
        animeId = added.id;
      }
      const res = await api.monitorArr(animeId, { monitored: true, searchImmediately: false });
      setItems((prev) =>
        prev.map((x) =>
          x.anilist_id === item.anilist_id
            ? {
                ...x,
                in_library: true,
                anime_id: animeId,
                sonarr_monitored: true,
                acquisition_state: x.acquisition_state === 'not_monitored' ? 'monitored' : x.acquisition_state,
              }
            : x
        )
      );
      setActionBanner(
        `Monitoring "${item.title}" in ${res.service === 'radarr' ? 'Radarr' : 'Sonarr'}${
          res.seasonNumber ? ` (Season ${res.seasonNumber})` : ''
        }.`
      );
      onLibraryChanged();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Monitoring failed — check Sonarr/Radarr settings');
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="ac-view-enter space-y-5">
      {/* Header & Season/Year Controls */}
      <div className="flex flex-col gap-3.5 rounded-[22px] border border-white/[0.08] bg-[#0B0D1C] p-4 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <CalendarRange className="h-4 w-4 shrink-0 text-violet-400" />
            <h2 className="text-sm font-extrabold text-white">Seasonal Charts &amp; Acquisition</h2>
          </div>
          <p className="mt-0.5 text-xs text-slate-400">
            Browse seasonal anime with live Sonarr monitoring, download queue, and Plex/Jellyfin availability.
          </p>
        </div>

        <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:flex-wrap sm:items-center">
          <div className="grid w-full grid-cols-4 gap-0.5 rounded-full bg-[#060711] p-1 ring-1 ring-inset ring-white/[0.08] sm:inline-flex sm:w-auto">
            {SEASONS.map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => setSeason(s)}
                className={`ac-press rounded-full px-2 py-1.5 text-center text-[11px] font-bold transition-colors sm:px-3 ${
                  season === s ? 'bg-white text-[#060711]' : 'text-slate-400 hover:text-white'
                }`}
              >
                {s.charAt(0) + s.slice(1).toLowerCase()}
              </button>
            ))}
          </div>

          <div className="flex w-full items-center gap-2 sm:w-auto">
            <select
              value={year}
              onChange={(e) => setYear(Number(e.target.value))}
              aria-label="Select release year"
              className="ac-select h-10 flex-1 rounded-full border border-white/[0.10] bg-[#060711] pl-3.5 text-xs font-bold text-white tabular-nums focus:border-violet-400 focus:outline-none sm:h-9 sm:flex-none"
            >
              {years.map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>

            <button
              type="button"
              disabled={refreshing}
              onClick={() => loadChart(season, year, true)}
              className="ac-press inline-flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-full bg-violet-600 px-3.5 text-xs font-bold text-white hover:bg-violet-500 disabled:opacity-50 sm:min-h-[36px] sm:flex-none"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              Refresh
            </button>
          </div>
        </div>
      </div>

      {/* Acquisition Status Filter Pills (single swipeable row on mobile, wrapping on desktop) */}
      <div className="no-scrollbar -mx-4 flex flex-nowrap items-center gap-1.5 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0 sm:pb-0">
        <span className="mr-0.5 inline-flex shrink-0 items-center gap-1 text-[11px] font-semibold text-slate-400">
          <Filter className="h-3 w-3" /> Status:
        </span>
        {(
          [
            { id: 'all' as const, label: 'All' },
            { id: 'not_monitored' as const, label: 'Not Monitored' },
            { id: 'monitored' as const, label: 'Monitored' },
            { id: 'missing' as const, label: 'Missing' },
            { id: 'downloading' as const, label: 'Downloading' },
            { id: 'available_locally' as const, label: 'Available Locally' },
            { id: 'fully_acquired' as const, label: 'Fully Acquired' },
          ] as const
        ).map((f) => {
          const active = statusFilter === f.id;
          const cnt = countsByState[f.id] || 0;
          return (
            <button
              key={f.id}
              type="button"
              onClick={() => setStatusFilter(f.id)}
              className={`ac-press inline-flex min-h-[32px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-3 text-[11px] font-semibold transition-colors ${
                active
                  ? 'bg-white text-[#060711]'
                  : 'bg-white/[0.04] text-slate-300 ring-1 ring-inset ring-white/[0.08] hover:bg-white/[0.09] hover:text-white'
              }`}
            >
              <span>{f.label}</span>
              <span className={`tabular-nums text-[10px] ${active ? 'text-[#060711]/70' : 'text-slate-500'}`}>
                {cnt}
              </span>
            </button>
          );
        })}
      </div>

      {stale && (
        <div className="flex items-center gap-2 rounded-xl border border-amber-500/25 bg-amber-500/10 px-3.5 py-2 text-xs text-amber-200">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
          <span>Showing locally cached seasonal data while AniList refreshes in the background.</span>
        </div>
      )}

      {warning && (
        <div className="flex items-center gap-2 rounded-xl border border-amber-500/25 bg-amber-500/10 px-3.5 py-2 text-xs text-amber-200">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
          <span>{warning}</span>
        </div>
      )}

      {actionBanner && (
        <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/10 px-3.5 py-2 text-xs text-emerald-200">
          {actionBanner}
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200">
          {error}
        </div>
      )}

      {/* Grid */}
      {loading ? (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {[1, 2, 3, 4, 5, 6].map((n) => (
            <div key={n} className="h-36 animate-pulse rounded-2xl bg-white/[0.04]" />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-[24px] border border-white/[0.08] bg-[#0B0D1C] p-10 text-center">
          <CalendarRange className="mx-auto h-8 w-8 text-slate-500" />
          <p className="mt-3 text-sm font-bold text-white">No seasonal anime match this filter</p>
          <p className="mt-1 text-xs text-slate-400">
            Switch seasons or clear the acquisition status filter above.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {filtered.map((item) => {
            const busy = busyId === item.anilist_id;
            return (
              <div
                key={item.anilist_id}
                className="flex min-w-0 gap-3 overflow-hidden rounded-[20px] border border-white/[0.08] bg-[#0B0D1C] p-3 transition-colors hover:border-white/[0.16] sm:gap-3.5 sm:p-3.5"
              >
                <button
                  type="button"
                  disabled={!item.anime_id}
                  onClick={() => item.anime_id && onOpenAnimeById(item.anime_id)}
                  className="relative block h-[126px] w-[84px] shrink-0 overflow-hidden rounded-xl bg-white/[0.04] ring-1 ring-white/[0.08] disabled:cursor-default sm:h-32 sm:w-[88px]"
                >
                  {item.poster_url ? (
                    <img
                      src={item.poster_url}
                      alt={item.title}
                      loading="lazy"
                      decoding="async"
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center p-2 text-center text-[10px] text-slate-500">
                      {item.title}
                    </div>
                  )}
                </button>

                <div className="flex min-w-0 flex-1 flex-col justify-between gap-2">
                  <div className="space-y-1">
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="line-clamp-2 text-sm font-bold leading-snug text-white">
                        {item.anime_id ? (
                          <button
                            type="button"
                            onClick={() => onOpenAnimeById(item.anime_id!)}
                            className="text-left hover:text-violet-300"
                          >
                            {item.title}
                          </button>
                        ) : (
                          item.title
                        )}
                      </h3>
                      {item.anilist_score !== null && (
                        <span className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-white/[0.07] px-2 py-0.5 text-[11px] font-bold text-amber-300 tabular-nums">
                          <Star className="h-3 w-3 fill-amber-400 text-amber-400" />
                          {item.anilist_score}
                        </span>
                      )}
                    </div>

                    <p className="text-[11px] text-slate-400 tabular-nums">
                      {item.format}
                      {item.episodes_total ? ` · ${item.episodes_total} eps` : ''}
                      {item.next_airing_episode ? ` · Next Ep ${item.next_airing_episode}` : ''}
                    </p>

                    <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                      <AcquisitionBadge state={item.acquisition_state} />
                      {item.plex_available && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-300">
                          <Tv className="h-2.5 w-2.5" /> Plex
                        </span>
                      )}
                      {item.jellyfin_available && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-purple-500/15 px-2 py-0.5 text-[10px] font-semibold text-purple-200">
                          <Tv className="h-2.5 w-2.5" /> Jellyfin
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 pt-1">
                    {item.in_library && item.anime_id ? (
                      <button
                        type="button"
                        onClick={() => onOpenAnimeById(item.anime_id!)}
                        className="ac-press inline-flex min-h-[32px] items-center gap-1 rounded-full bg-white/[0.08] px-3 text-[11px] font-semibold text-white hover:bg-white/[0.14]"
                      >
                        <Check className="h-3 w-3 text-emerald-400" /> In Library
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleAdd(item)}
                        className="ac-press inline-flex min-h-[32px] items-center gap-1 rounded-full bg-white px-3 text-[11px] font-bold text-[#060711] hover:bg-slate-200 disabled:opacity-50"
                      >
                        {busy ? <Loader2 className="h-3 w-3 animate-spin" /> : <Plus className="h-3 w-3" />}
                        Watchlist
                      </button>
                    )}

                    {!item.sonarr_monitored &&
                      item.acquisition_state !== 'available_locally' &&
                      item.acquisition_state !== 'fully_acquired' && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleMonitor(item)}
                          className="ac-press inline-flex min-h-[32px] items-center gap-1 rounded-full bg-sky-500/15 px-3 text-[11px] font-bold text-sky-200 ring-1 ring-inset ring-sky-400/30 hover:bg-sky-500/25 disabled:opacity-50"
                        >
                          <Download className="h-3 w-3" />
                          Monitor ({item.format === 'MOVIE' ? 'Radarr' : 'Sonarr'})
                        </button>
                      )}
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
