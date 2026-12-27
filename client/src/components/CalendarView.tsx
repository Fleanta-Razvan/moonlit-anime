import React, { useEffect, useState } from 'react';
import { Calendar as CalendarIcon, RefreshCw, Copy, Check, Tv, Clock } from 'lucide-react';
import { api } from '../api';
import { getCachedValue, setCachedValue } from '../hooks/useSwrCache';
import { copyToClipboard } from '../utils/clipboard';
import type { CalendarEpisodeItem } from '../types';
import { AcquisitionBadge } from './SeasonalChartsView';

interface Props {
  onOpenAnimeById?: (animeId: number) => void;
}

export function CalendarView({ onOpenAnimeById }: Props) {
  type Cached = { items: CalendarEpisodeItem[]; calendarToken: string };
  const cached = getCachedValue<Cached>('calendar');
  const [items, setItems] = useState<CalendarEpisodeItem[]>(cached?.items ?? []);
  const [token, setToken] = useState(cached?.calendarToken ?? '');
  const [loading, setLoading] = useState(!cached);
  const [refreshing, setRefreshing] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function load() {
    setError(null);
    try {
      const res = await api.getCalendar();
      setItems(res.items);
      setToken(res.calendarToken);
      setCachedValue('calendar', res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load calendar');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function handleRefresh() {
    setRefreshing(true);
    setError(null);
    try {
      const res = await api.refreshCalendar();
      setItems(res.items);
      setCachedValue('calendar', { items: res.items, calendarToken: token });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to refresh airing schedule');
    } finally {
      setRefreshing(false);
    }
  }

  async function handleCopyIcs() {
    if (!token) return;
    const url = `${window.location.origin}/api/calendar/ics?token=${encodeURIComponent(token)}`;
    const ok = await copyToClipboard(url);
    if (ok) {
      setCopied(true);
      setTimeout(() => setCopied(false), 2200);
    } else {
      setError(`Copy blocked by browser. Your .ics URL: ${url}`);
    }
  }

  const upcoming = items.filter((i) => i.next_airing_at);
  const tba = items.filter((i) => !i.next_airing_at);

  return (
    <div className="ac-view-enter space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-[22px] border border-white/[0.08] bg-[#0B0D1C] p-4">
        <div>
          <div className="flex items-center gap-2">
            <CalendarIcon className="h-4 w-4 text-violet-400" />
            <h2 className="text-sm font-extrabold text-white">Episode Airing Calendar</h2>
          </div>
          <p className="mt-0.5 text-xs text-slate-400">
            Upcoming episodes for your tracked shows & sequels. Subscribe in Apple Calendar or Google Calendar via `.ics`.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleCopyIcs}
            disabled={!token}
            className="ac-press inline-flex min-h-[40px] items-center gap-1.5 rounded-full bg-white/[0.07] px-3.5 text-xs font-semibold text-slate-200 ring-1 ring-inset ring-white/10 hover:bg-white/15"
          >
            {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
            {copied ? 'Copied .ics URL!' : 'Subscribe (.ics)'}
          </button>
          <button
            type="button"
            disabled={refreshing}
            onClick={handleRefresh}
            className="ac-press inline-flex min-h-[40px] items-center gap-1.5 rounded-full bg-violet-600 px-3.5 text-xs font-bold text-white hover:bg-violet-500 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            Check Airing
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200">
          {error}
        </div>
      )}

      {loading ? (
        <div className="space-y-2.5">
          {[1, 2, 3].map((n) => (
            <div key={n} className="h-20 animate-pulse rounded-2xl bg-white/[0.04]" />
          ))}
        </div>
      ) : upcoming.length === 0 && tba.length === 0 ? (
        <div className="rounded-[26px] border border-white/[0.08] bg-[#0B0D1C] p-10 text-center">
          <Clock className="mx-auto h-8 w-8 text-slate-500" />
          <h3 className="mt-3 text-base font-bold text-white">No airing episodes scheduled</h3>
          <p className="mt-1 text-xs text-slate-400">
            Tap <strong>Check Airing</strong> to pull live episode times from AniList for your tracked shows.
          </p>
        </div>
      ) : (
        <div className="space-y-6">
          {upcoming.length > 0 && (
            <div className="space-y-2.5">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">Upcoming Episodes</h3>
              {upcoming.map((ep) => {
                const dt = ep.next_airing_at ? new Date(ep.next_airing_at) : null;
                const formatted = dt
                  ? dt.toLocaleString(undefined, {
                      weekday: 'short',
                      month: 'short',
                      day: 'numeric',
                      hour: '2-digit',
                      minute: '2-digit',
                    })
                  : 'Soon';
                return (
                  <button
                    key={ep.id}
                    type="button"
                    onClick={() => onOpenAnimeById?.(ep.id)}
                    className="ac-press flex w-full items-center gap-3.5 rounded-[20px] border border-white/[0.08] bg-[#0B0D1C] p-3 text-left hover:border-violet-400/40"
                  >
                    {ep.poster_url ? (
                      <img src={ep.poster_url} alt={ep.title} className="h-16 w-12 rounded-xl object-cover" />
                    ) : (
                      <div className="h-16 w-12 rounded-xl bg-white/[0.05]" />
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-bold text-white">{ep.title}</p>
                      <p className="mt-0.5 text-xs font-semibold text-violet-300">
                        Episode {ep.next_airing_episode || '?'} · {formatted}
                      </p>
                      <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[10px] text-slate-400">
                        <span className="uppercase">{ep.watch_status}</span>
                        <AcquisitionBadge state={ep.acquisition_state} />
                        {ep.plex_available && (
                          <span className="inline-flex items-center gap-1 text-amber-300">
                            <Tv className="h-3 w-3" /> On Plex
                          </span>
                        )}
                        {ep.jellyfin_available && (
                          <span className="inline-flex items-center gap-1 text-purple-300">
                            <Tv className="h-3 w-3" /> On Jellyfin
                          </span>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          {tba.length > 0 && (
            <div className="space-y-2.5">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">
                Tracked Upcoming / TBA ({tba.length})
              </h3>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {tba.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onOpenAnimeById?.(item.id)}
                    className="ac-press flex w-full items-center gap-3 rounded-2xl border border-white/[0.07] bg-[#0D111A]/80 p-3 text-left hover:border-violet-400/40"
                  >
                    {item.poster_url ? (
                      <img src={item.poster_url} alt={item.title} className="h-14 w-10 rounded-lg object-cover" />
                    ) : (
                      <div className="h-14 w-10 rounded-lg bg-white/[0.05]" />
                    )}
                    <div className="min-w-0 flex-1 space-y-1">
                      <p className="truncate text-xs font-bold text-white">{item.title}</p>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-[11px] text-slate-400">
                          {item.airing_status === 'NOT_YET_RELEASED' ? 'Not Yet Aired' : item.airing_status}
                        </span>
                        <AcquisitionBadge state={item.acquisition_state} />
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
