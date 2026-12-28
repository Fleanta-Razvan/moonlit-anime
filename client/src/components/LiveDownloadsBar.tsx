import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Download,
  Pause,
  CheckCircle2,
  AlertCircle,
  Clock,
  RefreshCw,
  ChevronDown,
  ChevronUp,
  Trash2,
} from 'lucide-react';
import { api } from '../api';
import type { ArrDownloadItem } from '../types';

/**
 * Visibility-aware polling hook for live Sonarr/Radarr download queue.
 * Never triggers full page reloads; backs off to 25s when idle and pauses when tab is hidden.
 */
export function useArrDownloadQueue(enabled = true) {
  const [configured, setConfigured] = useState(false);
  const [items, setItems] = useState<ArrDownloadItem[]>([]);
  const [updatedAt, setUpdatedAt] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const timerRef = useRef<number | null>(null);

  const fetchQueue = useCallback(async (bypassCache = false) => {
    try {
      setLoading(true);
      const res = await api.getArrQueue(bypassCache);
      setConfigured(Boolean(res.configured));
      setItems(res.items || []);
      setUpdatedAt(res.updatedAt || null);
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
        schedule(15_000);
        return;
      }
      const res = await fetchQueue(false);
      if (!active) return;
      const hasActive = (res?.items || []).some(
        (i) => i.status === 'downloading' || i.status === 'queued'
      );
      schedule(hasActive ? 6_000 : 25_000);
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
  }, [enabled, fetchQueue]);

  const byAnimeId = React.useMemo(() => {
    const map = new Map<number, ArrDownloadItem>();
    for (const item of items) {
      if (item.animeId) {
        const existing = map.get(item.animeId);
        // Prefer actively downloading or failed items if multiple episodes are queued
        if (!existing || item.status === 'downloading' || item.status === 'failed') {
          map.set(item.animeId, item);
        }
      }
    }
    return map;
  }, [items]);

  return {
    configured,
    items,
    byAnimeId,
    updatedAt,
    loading,
    refresh: () => fetchQueue(true),
  };
}

function StatusIcon({ status }: { status: ArrDownloadItem['status'] }) {
  if (status === 'downloading') return <Download className="h-3.5 w-3.5 animate-bounce text-sky-300" />;
  if (status === 'paused') return <Pause className="h-3.5 w-3.5 text-amber-300" />;
  if (status === 'completed') return <CheckCircle2 className="h-3.5 w-3.5 text-emerald-300" />;
  if (status === 'failed') return <AlertCircle className="h-3.5 w-3.5 text-rose-400" />;
  return <Clock className="h-3.5 w-3.5 text-slate-400" />;
}

function statusPillClasses(status: ArrDownloadItem['status']): string {
  switch (status) {
    case 'downloading':
      return 'bg-sky-500/20 text-sky-200 ring-sky-400/35';
    case 'paused':
      return 'bg-amber-500/20 text-amber-200 ring-amber-400/35';
    case 'completed':
      return 'bg-emerald-500/20 text-emerald-200 ring-emerald-400/35';
    case 'failed':
      return 'bg-rose-500/20 text-rose-200 ring-rose-400/35';
    default:
      return 'bg-white/[0.08] text-slate-300 ring-white/[0.12]';
  }
}

interface Props {
  items: ArrDownloadItem[];
  loading: boolean;
  onRefresh: () => void;
  onOpenAnimeById?: (animeId: number) => void;
}

export function LiveDownloadsBar({ items, loading, onRefresh, onOpenAnimeById }: Props) {
  const [collapsed, setCollapsed] = useState(false);
  const [cancelingId, setCancelingId] = useState<string | null>(null);

  const handleCancel = async (dl: ArrDownloadItem) => {
    const rawId = Number(String(dl.queueId).split(':').pop());
    if (!Number.isFinite(rawId)) return;
    setCancelingId(dl.queueId);
    try {
      await api.cancelArrDownload(dl.service, rawId, false);
      onRefresh();
    } catch {
      // handled silently if non-admin
    } finally {
      setCancelingId(null);
    }
  };

  if (items.length === 0) return null;

  const downloadingCount = items.filter((i) => i.status === 'downloading').length;
  const failedCount = items.filter((i) => i.status === 'failed').length;

  return (
    <section
      aria-label="Live downloads"
      className="rounded-[22px] border border-sky-400/20 bg-[#0B0E1F]/95 p-4 shadow-[0_12px_36px_rgba(0,0,0,0.4)]"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-sky-500/15 text-sky-300 ring-1 ring-inset ring-sky-400/30">
            <Download className="h-4 w-4" />
          </span>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-xs font-extrabold uppercase tracking-wider text-white">
                Live Downloads ({items.length})
              </h2>
              {downloadingCount > 0 && (
                <span className="rounded-full bg-sky-500/20 px-2 py-0.5 text-[10px] font-bold text-sky-200 tabular-nums">
                  {downloadingCount} active
                </span>
              )}
              {failedCount > 0 && (
                <span className="rounded-full bg-rose-500/20 px-2 py-0.5 text-[10px] font-bold text-rose-200 tabular-nums">
                  {failedCount} failed
                </span>
              )}
            </div>
            <p className="text-[11px] text-slate-400">
              Live progress from Sonarr &amp; Radarr — updates automatically without reloading.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onRefresh}
            aria-label="Refresh download queue"
            className="ac-press inline-flex h-8 w-8 items-center justify-center rounded-full bg-white/[0.06] text-slate-300 hover:bg-white/[0.12] hover:text-white"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
          <button
            type="button"
            onClick={() => setCollapsed((v) => !v)}
            aria-label={collapsed ? 'Expand downloads' : 'Collapse downloads'}
            className="ac-press inline-flex h-8 items-center gap-1 rounded-full bg-white/[0.06] px-3 text-[11px] font-semibold text-slate-300 hover:bg-white/[0.12] hover:text-white"
          >
            {collapsed ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronUp className="h-3.5 w-3.5" />}
            {collapsed ? 'Show' : 'Hide'}
          </button>
        </div>
      </div>

      {!collapsed && (
        <div className="mt-3.5 grid grid-cols-1 gap-2.5 md:grid-cols-2">
          {items.map((dl) => {
            const epTag =
              dl.seasonNumber !== null && dl.episodeNumber !== null
                ? `S${String(dl.seasonNumber).padStart(2, '0')}E${String(dl.episodeNumber).padStart(2, '0')}`
                : dl.service === 'radarr'
                ? 'Movie'
                : '';

            return (
              <div
                key={dl.queueId}
                className="flex items-center gap-3 rounded-2xl border border-white/[0.07] bg-[#060711]/90 p-3"
              >
                {dl.posterUrl ? (
                  <img
                    src={dl.posterUrl}
                    alt={dl.animeTitle}
                    className="h-14 w-10 shrink-0 rounded-lg object-cover ring-1 ring-white/10"
                  />
                ) : (
                  <div className="flex h-14 w-10 shrink-0 items-center justify-center rounded-lg bg-white/[0.05] text-[10px] font-bold uppercase text-slate-400">
                    {dl.service === 'radarr' ? 'MOV' : 'TV'}
                  </div>
                )}

                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      disabled={!dl.animeId || !onOpenAnimeById}
                      onClick={() => dl.animeId && onOpenAnimeById?.(dl.animeId)}
                      className="truncate text-left text-xs font-bold text-white hover:text-sky-300 disabled:cursor-default"
                    >
                      {dl.animeTitle}
                      {epTag ? ` · ${epTag}` : ''}
                    </button>
                    <span
                      className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold capitalize ring-1 ring-inset ${statusPillClasses(
                        dl.status
                      )}`}
                    >
                      <StatusIcon status={dl.status} />
                      {dl.status}
                    </span>
                  </div>

                  <p className="truncate font-mono text-[10px] text-slate-400" title={dl.releaseTitle}>
                    {dl.episodeTitle ? `${dl.episodeTitle} — ` : ''}
                    {dl.releaseTitle}
                  </p>

                  {/* Progress bar */}
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/[0.08]">
                    <div
                      className={`h-full rounded-full transition-[width] duration-300 ${
                        dl.status === 'failed'
                          ? 'bg-rose-500'
                          : dl.status === 'completed'
                          ? 'bg-emerald-400'
                          : dl.status === 'paused'
                          ? 'bg-amber-400'
                          : 'bg-sky-400'
                      }`}
                      style={{ width: `${Math.max(2, Math.min(100, dl.percent))}%` }}
                    />
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-400 tabular-nums">
                    <span>
                      <strong className="text-white">{dl.percent}%</strong> · {dl.downloadedFormatted} /{' '}
                      {dl.sizeFormatted}
                    </span>
                    <span className="flex items-center gap-2">
                      {dl.speedFormatted && <span className="text-sky-300">{dl.speedFormatted}</span>}
                      {dl.timeleft && <span>ETA {dl.timeleft}</span>}
                      <button
                        type="button"
                        disabled={cancelingId === dl.queueId}
                        onClick={() => handleCancel(dl)}
                        title="Cancel download"
                        aria-label={`Cancel download for ${dl.animeTitle}`}
                        className="inline-flex items-center gap-0.5 rounded-full bg-rose-500/15 px-2 py-0.5 text-[10px] font-semibold text-rose-200 hover:bg-rose-500/30 disabled:opacity-50"
                      >
                        <Trash2 className="h-2.5 w-2.5" /> Cancel
                      </button>
                    </span>
                  </div>

                  {dl.errorMessage && (
                    <p className="truncate text-[10px] text-rose-300" title={dl.errorMessage}>
                      {dl.errorMessage}
                    </p>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
