import React, { useEffect, useRef, useState } from 'react';
import {
  MoreHorizontal,
  Play,
  Plus,
  SkipForward,
  ThumbsDown,
  Info,
  Trophy,
  ChevronRight,
  Download,
  Repeat,
} from 'lucide-react';
import type { ArrDownloadItem, ScoredAnime, TierKey } from '../types';
import {
  TriggeredPopover,
  useSafeTriangleSubmenu,
} from '../motion/primitives';

const QUICK_TIERS: TierKey[] = ['S', 'A+', 'A', 'B', 'C'];

interface Props {
  anime: ScoredAnime;
  index?: number;
  activeDownload?: ArrDownloadItem | null;
  onOpenDetail: (anime: ScoredAnime) => void;
  onWatchNow?: (anime: ScoredAnime) => void;
  onQuickIncrementEp?: (anime: ScoredAnime) => void;
  onQuickMoveTier?: (anime: ScoredAnime, tier: TierKey) => void;
  onSkip?: (anime: ScoredAnime) => void;
  onOpenDrop?: (anime: ScoredAnime) => void;
  className?: string;
}

/**
 * Pure 2:3 Apple TV / Plex Poster Card:
 * - Zero cluttered pills on poster: ONLY a subtle corner match % badge (plus thin hairline progress if watching or live download progress)
 * - Desktop hover: gentle poster lift + bottom title/meta reveal + subtle `···` menu with Amazon Safe-Triangle Tier Submenu
 * - Mobile: pure 2:3 artwork + clean single-line title below
 */
export const PosterCard = React.memo(function PosterCard({
  anime,
  activeDownload = null,
  onOpenDetail,
  onWatchNow,
  onQuickIncrementEp,
  onQuickMoveTier,
  onSkip,
  onOpenDrop,
  className = '',
}: Props) {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuContainerRef = useRef<HTMLDivElement | null>(null);
  const tierSub = useSafeTriangleSubmenu();

  useEffect(() => {
    if (!menuOpen) {
      tierSub.setOpen(false);
      return;
    }
    const onPointerDown = (e: MouseEvent) => {
      if (!menuContainerRef.current?.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [menuOpen]);

  const progressPct =
    anime.watch_status === 'watching' && anime.episodes_total
      ? Math.max(6, Math.min(100, Math.round((anime.episodes_watched / anime.episodes_total) * 100)))
      : 0;

  const isWatching = anime.watch_status === 'watching';
  const dubShort = (anime.effective_dub_status || anime.dub_status) === 'available' ? 'EN Dub' : null;

  return (
    <article
      className={`ac-offscreen group relative flex flex-col ${menuOpen ? 'z-30' : 'z-0'} ${className}`}
    >
      {/* Pure 2:3 Poster Frame */}
      <div className="ac-poster-card ac-squircle ac-hero-dark relative aspect-[2/3] w-full overflow-hidden rounded-2xl bg-[#0D1022] ring-1 ring-white/[0.09] shadow-glass">
        <button
          type="button"
          onClick={() => onOpenDetail(anime)}
          aria-label={`Open ${anime.title} (${anime.match_score}% match)`}
          className="block h-full w-full text-left focus-visible:outline-none"
        >
          {anime.poster_url ? (
            <img
              src={anime.poster_url}
              alt={anime.title}
              loading="lazy"
              decoding="async"
              referrerPolicy="no-referrer"
              className="ac-poster-img h-full w-full object-cover"
            />
          ) : (
            <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-[#121630] to-[#080A18] p-4 text-center text-xs font-semibold text-slate-400">
              {anime.title}
            </div>
          )}

          {/* Subtle corner match % badge ONLY (high contrast even on bright posters) */}
          <span className="ac-match-badge pointer-events-none absolute right-2.5 top-2.5 rounded-full bg-[#060711]/90 px-2 py-0.5 text-[11px] font-bold text-white shadow-md ring-1 ring-inset ring-white/20 tabular-nums">
            {anime.match_score}%
          </span>

          {/* Live Download Overlay Badge inside Watchlist */}
          {activeDownload && (
            <div
              className="pointer-events-none absolute inset-x-2 bottom-2 z-10 rounded-xl bg-[#060711]/[0.92] px-2.5 py-1.5 shadow-lg ring-1 ring-inset ring-sky-400/40 backdrop-blur-sm"
              title={`${activeDownload.status}: ${activeDownload.percent}% (${activeDownload.downloadedFormatted}/${activeDownload.sizeFormatted})`}
            >
              <div className="flex items-center justify-between gap-1 text-[10px] font-bold text-sky-200 tabular-nums">
                <span className="inline-flex items-center gap-1 truncate capitalize">
                  <Download className="h-2.5 w-2.5 shrink-0 text-sky-300" />
                  {activeDownload.status === 'downloading'
                    ? `${activeDownload.percent}%`
                    : activeDownload.status}
                </span>
                {activeDownload.speedFormatted && (
                  <span className="shrink-0 text-[9px] text-slate-300">{activeDownload.speedFormatted}</span>
                )}
              </div>
              <div className="mt-1 h-1 w-full overflow-hidden rounded-full bg-white/[0.12]">
                <div
                  className={`h-full rounded-full ${
                    activeDownload.status === 'failed'
                      ? 'bg-rose-500'
                      : activeDownload.status === 'paused'
                      ? 'bg-amber-400'
                      : 'bg-sky-400'
                  }`}
                  style={{ width: `${Math.max(4, Math.min(100, activeDownload.percent))}%` }}
                />
              </div>
            </div>
          )}

          {/* Rewatch subtle pill when rewatched (hidden during active download overlay) */}
          {!activeDownload && (anime.rewatch_count || 0) > 0 && (
            <span className="pointer-events-none absolute bottom-2.5 right-2.5 inline-flex items-center gap-0.5 rounded-full bg-[#060711]/[0.88] px-2 py-0.5 text-[10px] font-bold text-emerald-300 ring-1 ring-inset ring-emerald-400/30 tabular-nums">
              <Repeat className="h-2.5 w-2.5" /> {anime.rewatch_count}x
            </span>
          )}

          {/* Watching hairline progress bar at very bottom edge (Zeigarnik effect) */}
          {isWatching && !activeDownload && (
            <div className="pointer-events-none absolute inset-x-0 bottom-0 h-1 bg-black/60">
              <div
                className="h-full bg-violet-400"
                style={{ width: `${progressPct || 15}%` }}
              />
            </div>
          )}

          {/* Desktop Hover Title & 1-Line Meta Overlay */}
          <div className="ac-poster-overlay pointer-events-none absolute inset-x-0 bottom-0 hidden bg-gradient-to-t from-[#060711] via-[#060711]/[0.82] to-transparent px-3.5 pb-3.5 pt-14 sm:block">
            <h3 className="line-clamp-2 font-display text-[13px] font-bold leading-snug text-white">
              {anime.title}
            </h3>
            <p className="mt-0.5 truncate text-[11px] font-medium text-slate-300/85 tabular-nums">
              {isWatching
                ? `Ep ${anime.episodes_watched}/${anime.episodes_total || '?'}`
                : anime.episodes_total
                ? `${anime.episodes_total} eps`
                : anime.format}
              {dubShort ? ` · ${dubShort}` : ''}
              {anime.release_year ? ` · ${anime.release_year}` : ''}
            </p>
          </div>
        </button>

        {/* Desktop Subtle `···` Quick Actions Menu with Amazon Safe-Triangle Submenu */}
        <div
          ref={menuContainerRef}
          className={`absolute left-2.5 top-2.5 hidden sm:block transition-opacity duration-150 ${
            menuOpen ? 'opacity-100' : 'opacity-0 group-hover:opacity-100 group-focus-within:opacity-100'
          }`}
        >
          <button
            type="button"
            aria-label={`Quick actions for ${anime.title}`}
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            onClick={(e) => {
              e.stopPropagation();
              setMenuOpen((v) => !v);
            }}
            className="ac-press flex h-8 w-8 items-center justify-center rounded-full bg-[#060711]/75 text-white ring-1 ring-inset ring-white/15 hover:bg-[#060711]/95"
          >
            <MoreHorizontal className="h-4 w-4" />
          </button>

          <TriggeredPopover
            open={menuOpen}
            origin="top left"
            className="ac-glass-heavy absolute left-0 top-10 z-40 w-44 rounded-2xl border border-white/[0.13] p-1.5 shadow-[0_18px_48px_rgba(0,0,0,0.75)]"
          >
            <div role="menu" className="space-y-0.5 text-xs font-medium text-slate-200">
              {onWatchNow && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={(e) => {
                    e.stopPropagation();
                    setMenuOpen(false);
                    onWatchNow(anime);
                  }}
                  className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left hover:bg-white/[0.09] hover:text-white"
                >
                  <Play className="h-3.5 w-3.5 text-violet-300" />
                  {isWatching ? 'Continue' : 'Watch Now'}
                </button>
              )}

              {isWatching && onQuickIncrementEp && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={(e) => {
                    e.stopPropagation();
                    setMenuOpen(false);
                    onQuickIncrementEp(anime);
                  }}
                  className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left hover:bg-white/[0.09] hover:text-white"
                >
                  <Plus className="h-3.5 w-3.5 text-emerald-300" />
                  Log Ep {(anime.episodes_watched || 0) + 1}
                </button>
              )}

              {/* Nested Safe-Triangle Tier Submenu */}
              {onQuickMoveTier && (
                <div
                  className="relative"
                  onMouseEnter={tierSub.handleTriggerEnter}
                  onMouseLeave={tierSub.handleTriggerLeave}
                >
                  <button
                    type="button"
                    role="menuitem"
                    aria-haspopup="menu"
                    aria-expanded={tierSub.open}
                    onClick={(e) => {
                      e.stopPropagation();
                      tierSub.setOpen((v) => !v);
                    }}
                    className="flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-left hover:bg-white/[0.09] hover:text-white"
                  >
                    <span className="inline-flex items-center gap-2">
                      <Trophy className="h-3.5 w-3.5 text-amber-300" />
                      Move to Tier
                    </span>
                    <ChevronRight className="h-3.5 w-3.5 text-slate-400" />
                  </button>

                  <TriggeredPopover
                    open={tierSub.open}
                    origin="top left"
                    className="ac-glass-heavy absolute left-[calc(100%+6px)] top-0 z-50 w-28 rounded-2xl border border-white/[0.13] p-1 shadow-[0_18px_48px_rgba(0,0,0,0.8)]"
                  >
                    <div
                      ref={tierSub.submenuRef}
                      onMouseEnter={tierSub.handleSubmenuEnter}
                      onMouseLeave={tierSub.handleSubmenuLeave}
                      role="menu"
                      className="space-y-0.5"
                    >
                      {QUICK_TIERS.map((tier) => (
                        <button
                          key={tier}
                          type="button"
                          role="menuitem"
                          onClick={(e) => {
                            e.stopPropagation();
                            setMenuOpen(false);
                            onQuickMoveTier(anime, tier);
                          }}
                          className="flex w-full items-center justify-between rounded-xl px-2.5 py-1.5 text-left text-xs font-semibold text-slate-200 hover:bg-violet-500/25 hover:text-white"
                        >
                          <span>{tier} Tier</span>
                          {anime.tier === tier && (
                            <span className="h-1.5 w-1.5 rounded-full bg-violet-300" />
                          )}
                        </button>
                      ))}
                    </div>
                  </TriggeredPopover>
                </div>
              )}

              {onSkip && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={(e) => {
                    e.stopPropagation();
                    setMenuOpen(false);
                    onSkip(anime);
                  }}
                  className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left hover:bg-white/[0.09] hover:text-white"
                >
                  <SkipForward className="h-3.5 w-3.5 text-slate-300" />
                  Skip Pick
                </button>
              )}

              <button
                type="button"
                role="menuitem"
                onClick={(e) => {
                  e.stopPropagation();
                  setMenuOpen(false);
                  onOpenDetail(anime);
                }}
                className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left hover:bg-white/[0.09] hover:text-white"
              >
                <Info className="h-3.5 w-3.5 text-slate-300" />
                Details
              </button>

              {onOpenDrop && (
                <>
                  <div className="my-1 border-t border-white/[0.08]" />
                  <button
                    type="button"
                    role="menuitem"
                    onClick={(e) => {
                      e.stopPropagation();
                      setMenuOpen(false);
                      onOpenDrop(anime);
                    }}
                    className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left text-rose-300 hover:bg-rose-500/20 hover:text-rose-200"
                  >
                    <ThumbsDown className="h-3.5 w-3.5" />
                    Drop Show
                  </button>
                </>
              )}
            </div>
          </TriggeredPopover>
        </div>
      </div>

      {/* Mobile Only: Crisp Single-Line Title Below Poster (zero clutter pills!) */}
      <button
        type="button"
        onClick={() => onOpenDetail(anime)}
        className="mt-2 line-clamp-1 text-left text-xs font-semibold text-slate-200 sm:hidden"
      >
        {anime.title}
      </button>
    </article>
  );
});
