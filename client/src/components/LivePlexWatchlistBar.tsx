import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Tv,
  RefreshCw,
  Upload,
  CheckCircle2,
  AlertTriangle,
  Play,
  ChevronDown,
  ChevronUp,
  Radio,
  ArrowLeftRight,
  ExternalLink,
} from 'lucide-react';
import { api } from '../api';
import type { LivePlexWatchlistItem, LivePlexWatchlistResponse } from '../types';

export function useLivePlexWatchlist(enabled = true) {
  const [data, setData] = useState<LivePlexWatchlistResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const timerRef = useRef<number | null>(null);

  const fetchLive = useCallback(async () => {
    try {
      setLoading(true);
      const res = await api.getLivePlexWatchlist();
      setData(res);
      return res;
    } catch {
      return null;
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!enabled) return;
    let active = true;

    const schedule = (delayMs: number) => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
      timerRef.current = window.setTimeout(runPoll, delayMs);
    };

    const runPoll = async () => {
      if (!active) return;
      if (document.visibilityState === 'hidden') {
        schedule(25_000);
        return;
      }
      const res = await fetchLive();
      if (!active) return;
      const hasLiveStream = (res?.activeSessions?.length || 0) > 0;
      schedule(hasLiveStream ? 12_000 : 30_000);
    };

    runPoll();

    const onVis = () => {
      if (document.visibilityState === 'visible') {
        runPoll();
      }
    };
    document.addEventListener('visibilitychange', onVis);

    return () => {
      active = false;
      document.removeEventListener('visibilitychange', onVis);
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    };
  }, [enabled, fetchLive]);

  return {
    data,
    setData,
    loading,
    refresh: fetchLive,
  };
}

interface Props {
  enabled?: boolean;
  onOpenAnimeById?: (animeId: number) => void;
  onSynced?: () => void;
}

export function LivePlexWatchlistBar({ enabled = true, onOpenAnimeById, onSynced }: Props) {
  const { data, setData, loading, refresh } = useLivePlexWatchlist(enabled);
  const [expanded, setExpanded] = useState(false);
  const [busyAction, setBusyAction] = useState<'push' | 'sync' | null>(null);
  const [pushingId, setPushingId] = useState<number | null>(null);
  const [statusMsg, setStatusMsg] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null);
  const [filterOnlyDiff, setFilterOnlyDiff] = useState(false);

  if (!enabled || !data || !data.configured) return null;

  const { summary, activeSessions, items, online, serverName } = data;
  const visibleItems: LivePlexWatchlistItem[] = filterOnlyDiff
    ? items.filter((item) => !item.inSync)
    : items;

  async function handlePushAll() {
    setBusyAction('push');
    setStatusMsg(null);
    try {
      const res = await api.pushPlexProgress({ allowUnscrobble: false });
      const parts: string[] = [];
      if (res.episodesScrobbled > 0) parts.push(`${res.episodesScrobbled} ep marked watched`);
      if (res.updatedAnime > 0) parts.push(`across ${res.updatedAnime} anime`);
      if (res.episodesScrobbled === 0 && res.alreadyInSync > 0) {
        parts.push(`All ${res.alreadyInSync} matched titles are already synced on Plex`);
      }
      setStatusMsg({
        tone: res.failed > 0 ? 'err' : 'ok',
        text: parts.length ? parts.join(' ') : 'Progress pushed to Plex.',
      });
      await refresh();
      onSynced?.();
    } catch (err) {
      setStatusMsg({
        tone: 'err',
        text: err instanceof Error ? err.message : 'Failed to push watched episodes to Plex.',
      });
    } finally {
      setBusyAction(null);
    }
  }

  async function handleTwoWaySync() {
    setBusyAction('sync');
    setStatusMsg(null);
    try {
      const res = await api.runLivePlexTwoWaySync({ allowUnscrobble: false });
      if (res.watchlist) setData(res.watchlist);
      const pushOk = res.push && 'episodesScrobbled' in res.push ? res.push : null;
      const pullCount = Number((res.pull as { updated_count?: number })?.updated_count || 0);
      const pushedEps = Number(pushOk?.episodesScrobbled || 0);
      setStatusMsg({
        tone: 'ok',
        text: `2-way Plex sync complete · ${pullCount} pulled from Plex · ${pushedEps} ep pushed to Plex.`,
      });
      onSynced?.();
    } catch (err) {
      setStatusMsg({
        tone: 'err',
        text: err instanceof Error ? err.message : 'Two-way Plex sync failed.',
      });
    } finally {
      setBusyAction(null);
    }
  }

  async function handlePushSingle(item: LivePlexWatchlistItem) {
    setPushingId(item.id);
    setStatusMsg(null);
    try {
      const res = await api.pushPlexProgress({
        animeId: item.id,
        allowUnscrobble: item.moonlitWatched < item.plexWatched,
      });
      const detail = res.items[0];
      if (detail?.ok) {
        setStatusMsg({
          tone: 'ok',
          text: `Synced "${item.title}" to Plex (Ep ${detail.plexWatched ?? item.moonlitWatched}${detail.totalEpisodes ? `/${detail.totalEpisodes}` : ''}).`,
        });
      } else {
        setStatusMsg({
          tone: 'err',
          text: detail?.error || `Could not sync "${item.title}" to Plex.`,
        });
      }
      await refresh();
      onSynced?.();
    } catch (err) {
      setStatusMsg({
        tone: 'err',
        text: err instanceof Error ? err.message : `Failed to sync "${item.title}" to Plex.`,
      });
    } finally {
      setPushingId(null);
    }
  }

  return (
    <section
      aria-label="Live Plex Watchlist"
      className="ac-surface-card space-y-3 rounded-[24px] border border-amber-400/20 p-4 shadow-[0_12px_36px_rgba(0,0,0,0.34)]"
    >
      {/* Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl bg-amber-500/15 text-amber-300 ring-1 ring-inset ring-amber-400/30">
            <Tv className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-xs font-extrabold uppercase tracking-wider text-white">
                Live Plex Watchlist
              </h2>
              <span
                className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold ring-1 ring-inset ${
                  online
                    ? 'bg-emerald-500/15 text-emerald-200 ring-emerald-400/30'
                    : 'bg-rose-500/15 text-rose-200 ring-rose-400/30'
                }`}
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    online ? 'bg-emerald-400' : 'bg-rose-400'
                  }`}
                />
                {online ? serverName || 'Connected' : 'Offline'}
              </span>
              {summary.outOfSyncCount > 0 ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/20 px-2 py-0.5 text-[10px] font-bold text-amber-200 tabular-nums ring-1 ring-inset ring-amber-400/35">
                  <AlertTriangle className="h-3 w-3" />
                  {summary.outOfSyncCount} to sync
                </span>
              ) : summary.totalOnPlex > 0 ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-200 tabular-nums ring-1 ring-inset ring-emerald-400/30">
                  <CheckCircle2 className="h-3 w-3" />
                  All {summary.inSyncCount} synced
                </span>
              ) : null}
            </div>
            <p className="mt-0.5 text-[11px] text-slate-400">
              {summary.totalOnPlex} anime linked on Plex · {summary.inSyncCount} matched episode-for-episode
              {summary.moonlitAheadCount > 0 ? ` · ${summary.moonlitAheadCount} ahead in Moonlit` : ''}
              {summary.plexAheadCount > 0 ? ` · ${summary.plexAheadCount} ahead in Plex` : ''}
            </p>
          </div>
        </div>

        {/* Action Controls */}
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            disabled={busyAction !== null || !online}
            onClick={handlePushAll}
            title="Mark all Moonlit watched episodes as watched on Plex"
            className="ac-press inline-flex h-8 items-center gap-1.5 rounded-full bg-amber-400 px-3 text-[11px] font-bold text-[#060711] hover:bg-amber-300 disabled:opacity-50"
          >
            <Upload className={`h-3.5 w-3.5 ${busyAction === 'push' ? 'animate-bounce' : ''}`} />
            {busyAction === 'push'
              ? 'Pushing…'
              : summary.moonlitAheadCount > 0
              ? `Push ${summary.moonlitAheadCount} to Plex`
              : 'Push Watched'}
          </button>

          <button
            type="button"
            disabled={busyAction !== null || !online}
            onClick={handleTwoWaySync}
            title="Pull watched episodes from Plex and push Moonlit progress back to Plex"
            className="ac-press inline-flex h-8 items-center gap-1.5 rounded-full bg-white/[0.08] px-3 text-[11px] font-semibold text-white ring-1 ring-inset ring-white/[0.12] hover:bg-white/[0.15] disabled:opacity-50"
          >
            <ArrowLeftRight className={`h-3.5 w-3.5 ${busyAction === 'sync' ? 'animate-spin' : ''}`} />
            {busyAction === 'sync' ? 'Syncing…' : '2-Way Sync'}
          </button>

          <button
            type="button"
            onClick={() => refresh()}
            aria-label="Refresh Live Plex status"
            className="ac-press inline-flex h-8 w-8 items-center justify-center rounded-full bg-white/[0.06] text-slate-300 hover:bg-white/[0.12] hover:text-white"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>

          {items.length > 0 && (
            <button
              type="button"
              onClick={() => setExpanded((v) => !v)}
              className="ac-press inline-flex h-8 items-center gap-1 rounded-full bg-white/[0.06] px-3 text-[11px] font-semibold text-slate-300 hover:bg-white/[0.12] hover:text-white"
            >
              {expanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
              {expanded ? 'Hide Episodes' : `Episodes (${items.length})`}
            </button>
          )}
        </div>
      </div>

      {/* Live Now Playing Strip */}
      {activeSessions.length > 0 && (
        <div className="space-y-2">
          {activeSessions.map((s) => {
            const epLabel =
              s.seasonNumber !== null && s.episodeNumber !== null
                ? `S${String(s.seasonNumber).padStart(2, '0')}E${String(s.episodeNumber).padStart(2, '0')}`
                : s.type === 'movie'
                ? 'Movie'
                : '';
            return (
              <div
                key={s.sessionKey}
                className="flex items-center gap-3 rounded-2xl border border-emerald-400/25 bg-emerald-500/[0.08] px-3.5 py-2.5"
              >
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-emerald-500/20 text-emerald-300">
                  <Radio className="h-3.5 w-3.5 animate-pulse" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <button
                      type="button"
                      disabled={!s.animeId || !onOpenAnimeById}
                      onClick={() => s.animeId && onOpenAnimeById?.(s.animeId)}
                      className="truncate text-left font-bold text-white hover:text-emerald-200 disabled:cursor-default"
                    >
                      Now Playing: {s.seriesTitle || s.title}
                      {epLabel ? ` · ${epLabel}` : ''}
                    </button>
                    <span className="shrink-0 text-[11px] font-semibold text-emerald-200 tabular-nums">
                      {s.progressPct}% · {s.state} · {s.client}
                    </span>
                  </div>
                  <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-white/[0.10]">
                    <div
                      className="h-full rounded-full bg-emerald-400 transition-[width] duration-300"
                      style={{ width: `${s.progressPct}%` }}
                    />
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Status Toast / Feedback */}
      {statusMsg && (
        <div
          className={`flex items-center justify-between gap-2 rounded-2xl border px-3.5 py-2 text-xs ${
            statusMsg.tone === 'ok'
              ? 'border-emerald-400/30 bg-emerald-500/10 text-emerald-100'
              : 'border-rose-400/30 bg-rose-500/10 text-rose-100'
          }`}
        >
          <span>{statusMsg.text}</span>
          <button
            type="button"
            onClick={() => setStatusMsg(null)}
            className="text-[11px] font-bold opacity-75 hover:opacity-100"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Expandable Per-Anime Exact Episode Sync Roster */}
      {expanded && items.length > 0 && (
        <div className="space-y-2.5 border-t border-white/[0.08] pt-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-[11px] font-semibold text-slate-400">
              Exact watched-episode state between Moonlit and Plex. Editing progress anywhere in Moonlit auto-updates Plex live.
            </p>
            {summary.outOfSyncCount > 0 && (
              <button
                type="button"
                onClick={() => setFilterOnlyDiff((v) => !v)}
                className={`rounded-full px-3 py-1 text-[11px] font-semibold ring-1 ring-inset ${
                  filterOnlyDiff
                    ? 'bg-amber-500/20 text-amber-200 ring-amber-400/35'
                    : 'bg-white/[0.05] text-slate-300 ring-white/[0.10] hover:text-white'
                }`}
              >
                {filterOnlyDiff ? `Showing Out-of-Sync (${summary.outOfSyncCount})` : 'Filter Out-of-Sync Only'}
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
            {visibleItems.slice(0, 24).map((item) => {
              const total = item.totalEpisodes;
              const pct = total ? Math.min(100, Math.round((item.moonlitWatched / total) * 100)) : 0;
              const isBusy = pushingId === item.id;
              return (
                <div
                  key={item.id}
                  className="flex items-center gap-3 rounded-2xl border border-white/[0.08] bg-white/[0.03] p-3"
                >
                  {item.posterUrl ? (
                    <img
                      src={item.posterUrl}
                      alt={item.title}
                      className="h-14 w-10 shrink-0 rounded-xl object-cover ring-1 ring-white/10"
                    />
                  ) : (
                    <div className="flex h-14 w-10 shrink-0 items-center justify-center rounded-xl bg-white/[0.06] text-[10px] font-bold text-slate-400">
                      TV
                    </div>
                  )}

                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => onOpenAnimeById?.(item.id)}
                        className="truncate text-left text-xs font-bold text-white hover:text-amber-300"
                      >
                        {item.title}
                      </button>
                      {item.inSync ? (
                        <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-200 ring-1 ring-inset ring-emerald-400/30">
                          <CheckCircle2 className="h-3 w-3" /> Synced
                        </span>
                      ) : (
                        <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-amber-500/20 px-2 py-0.5 text-[10px] font-bold text-amber-200 ring-1 ring-inset ring-amber-400/35">
                          {item.aheadOn === 'moonlit'
                            ? `Moonlit +${item.moonlitWatched - item.plexWatched}`
                            : `Plex +${item.plexWatched - item.moonlitWatched}`}
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 text-[11px] tabular-nums">
                      <span className="rounded-full bg-violet-500/15 px-2 py-0.5 font-semibold text-violet-200">
                        Moonlit: Ep {item.moonlitWatched}/{total || '?'}
                      </span>
                      <span className="rounded-full bg-amber-500/15 px-2 py-0.5 font-semibold text-amber-200">
                        Plex: Ep {item.plexWatched}/{total || '?'}
                      </span>
                    </div>

                    {total ? (
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/[0.08]">
                        <div
                          className={`h-full rounded-full transition-[width] duration-300 ${
                            item.inSync ? 'bg-emerald-400' : 'bg-amber-400'
                          }`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    ) : null}

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                      <span className="truncate text-[10px] text-slate-400">
                        {item.nextEpisodeNumber
                          ? `Up next: Ep ${item.nextEpisodeNumber}${item.nextEpisodeTitle ? ` — ${item.nextEpisodeTitle}` : ''}`
                          : 'Completed on Plex'}
                      </span>

                      <div className="flex shrink-0 items-center gap-1.5">
                        {!item.inSync && (
                          <button
                            type="button"
                            disabled={isBusy || !online}
                            onClick={() => handlePushSingle(item)}
                            className="ac-press inline-flex items-center gap-1 rounded-full bg-amber-400/20 px-2.5 py-1 text-[10px] font-bold text-amber-200 ring-1 ring-inset ring-amber-400/35 hover:bg-amber-400/30 disabled:opacity-50"
                          >
                            <Upload className={`h-3 w-3 ${isBusy ? 'animate-bounce' : ''}`} />
                            {isBusy ? 'Syncing…' : `Set Plex Ep ${item.moonlitWatched}`}
                          </button>
                        )}
                        {item.plexWebUrl && (
                          <a
                            href={item.plexWebUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="ac-press inline-flex items-center gap-1 rounded-full bg-white/[0.08] px-2.5 py-1 text-[10px] font-semibold text-white hover:bg-white/[0.16]"
                          >
                            <Play className="h-2.5 w-2.5 fill-current" /> Play
                            <ExternalLink className="h-2.5 w-2.5 opacity-60" />
                          </a>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}
