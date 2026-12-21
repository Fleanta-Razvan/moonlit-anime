import React, { useEffect, useRef, useState } from 'react';
import {
  Play,
  SkipForward,
  ThumbsUp,
  ThumbsDown,
  Info,
  Star,
  Sparkles,
  RotateCcw,
  Headphones,
  Undo2,
  Keyboard,
  Compass,
  Calendar,
  Tv,
  Bell,
  X,
} from 'lucide-react';
import type { CalendarEpisodeItem, DiscoverResponse, ScoredAnime } from '../types';
import { api } from '../api';
import { TierPill, DubPill, WarningPills, TasteFitBars } from '../components/TierBadges';
import { DiscoverNewView } from '../components/DiscoverNewView';
import { CalendarView } from '../components/CalendarView';

type DiscoverSubView = 'for_you' | 'discover_new' | 'calendar';

interface Props {
  data: DiscoverResponse | null;
  loading: boolean;
  canUndoSkip: boolean;
  onChangeMood: (mood: string) => void;
  onWatchNow: (anime: ScoredAnime) => void;
  onSkip: (anime: ScoredAnime) => void;
  onUndoSkip: () => void;
  onResetSkips: () => void;
  onOpenDrop: (anime: ScoredAnime) => void;
  onOpenDetail: (anime: ScoredAnime) => void;
  onRefreshAll?: () => void;
  onNavigate: (tab: 'discover' | 'watchlist' | 'tiers' | 'add') => void;
}

export function DiscoverPage({
  data,
  loading,
  canUndoSkip,
  onChangeMood,
  onWatchNow,
  onSkip,
  onUndoSkip,
  onResetSkips,
  onOpenDrop,
  onOpenDetail,
  onRefreshAll,
  onNavigate,
}: Props) {
  const [subView, setSubView] = useState<DiscoverSubView>('for_you');
  const [airingBanners, setAiringBanners] = useState<CalendarEpisodeItem[]>([]);
  const touchStart = useRef<{ x: number; y: number } | null>(null);
  const [swipeDelta, setSwipeDelta] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [swiping, setSwiping] = useState(false);

  useEffect(() => {
    api
      .getCalendar()
      .then((res) => {
        setAiringBanners(
          res.items.filter((i) => i.airing_status === 'RELEASING' && !i.airing_banner_dismissed)
        );
      })
      .catch(() => {});
  }, [data?.counts.totalLibrary]);

  if (loading || !data) {
    return (
      <div className="space-y-6 animate-pulse">
        <div className="h-10 w-80 max-w-full rounded-full bg-white/[0.06]" />
        <div className="h-[440px] rounded-[28px] bg-white/[0.04]" />
      </div>
    );
  }

  const pick = data.tonightsPick;
  const hasSkipped = Boolean(pick?.skipped_at) || data.alternatives.some((a) => Boolean(a.skipped_at));

  function handleTouchStart(e: React.TouchEvent) {
    if (!pick || e.touches.length !== 1) return;
    const t = e.touches[0];
    touchStart.current = { x: t.clientX, y: t.clientY };
    setSwiping(true);
  }

  function handleTouchMove(e: React.TouchEvent) {
    if (!touchStart.current || e.touches.length !== 1) return;
    const t = e.touches[0];
    const dx = t.clientX - touchStart.current.x;
    const dy = t.clientY - touchStart.current.y;
    if (Math.abs(dx) > 14 || dy > 24) {
      setSwipeDelta({
        x: Math.max(-130, Math.min(130, dx * 0.65)),
        y: dy > 0 && Math.abs(dx) < 35 ? Math.min(90, dy * 0.45) : 0,
      });
    }
  }

  function handleTouchEnd() {
    if (!pick) return;
    const { x, y } = swipeDelta;
    touchStart.current = null;
    setSwiping(false);
    setSwipeDelta({ x: 0, y: 0 });

    if (x > 72) onWatchNow(pick);
    else if (x < -72) onSkip(pick);
    else if (y > 68) onOpenDrop(pick);
  }

  const swipeIntent =
    swipeDelta.x > 48 ? 'watch' : swipeDelta.x < -48 ? 'skip' : swipeDelta.y > 48 ? 'drop' : null;

  return (
    <div className="ac-view-enter space-y-6 sm:space-y-8">
      {/* Sub-view switcher: For You · Discover New · Calendar */}
      <div className="inline-flex w-full items-center gap-1 rounded-2xl bg-white/[0.04] p-1 ring-1 ring-inset ring-white/[0.08] sm:w-auto">
        {([
          { id: 'for_you' as const, label: 'For You', icon: Sparkles },
          { id: 'discover_new' as const, label: 'Discover New', icon: Compass },
          { id: 'calendar' as const, label: 'Calendar', icon: Calendar },
        ]).map((sv) => {
          const Icon = sv.icon;
          const active = subView === sv.id;
          return (
            <button
              key={sv.id}
              type="button"
              onClick={() => setSubView(sv.id)}
              className={`ac-press flex flex-1 items-center justify-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold transition sm:flex-initial ${
                active ? 'bg-violet-600 text-white shadow' : 'text-slate-400 hover:text-white'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {sv.label}
            </button>
          );
        })}
      </div>

      {/* Now Airing Sequel Banner */}
      {subView === 'for_you' && airingBanners.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-violet-500/30 bg-violet-500/10 px-4 py-2.5 text-xs">
          <div className="flex items-center gap-2 text-violet-100">
            <Bell className="h-4 w-4 shrink-0 text-violet-400" />
            <span>
              <strong>Now Airing:</strong> {airingBanners[0].title}
              {airingBanners[0].next_airing_episode ? ` (Ep ${airingBanners[0].next_airing_episode} upcoming)` : ''}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setSubView('calendar')}
              className="rounded-lg bg-violet-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-violet-500"
            >
              View Calendar
            </button>
            <button
              type="button"
              aria-label="Dismiss banner"
              onClick={async () => {
                const target = airingBanners[0];
                setAiringBanners((prev) => prev.slice(1));
                await api.dismissAiringBanner(target.id).catch(() => {});
              }}
              className="rounded-lg p-1 text-slate-400 hover:text-white"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      {subView === 'discover_new' && (
        <DiscoverNewView onAddedToWatchlist={() => onRefreshAll?.()} />
      )}

      {subView === 'calendar' && <CalendarView />}

      {subView === 'for_you' && (
        <>
          {/* Episode 1-3 Thumbs Up / Thumbs Down Gate on Tonight's Pick */}
          {pick && pick.episodes_watched >= 1 && pick.episodes_watched <= 3 && !pick.ep_feedback && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-500/25 bg-amber-500/10 px-4 py-3">
              <div>
                <p className="text-xs font-bold text-white">
                  How&apos;s <span className="text-amber-200">{pick.title}</span> after Episode {pick.episodes_watched}?
                </p>
                <p className="text-[11px] text-amber-100/75">
                  Quick check-in: keep it as your top pick, or demote it.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={async () => {
                    await api.setEpFeedback(pick.id, 'UP');
                    onRefreshAll?.();
                  }}
                  className="ac-press inline-flex items-center gap-1 rounded-xl bg-emerald-500 px-3 py-1.5 text-xs font-bold text-[#07090D] hover:bg-emerald-400"
                >
                  <ThumbsUp className="h-3.5 w-3.5" /> Keep Watching
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    await api.setEpFeedback(pick.id, 'DOWN');
                    onRefreshAll?.();
                  }}
                  className="ac-press inline-flex items-center gap-1 rounded-xl bg-rose-500/20 px-3 py-1.5 text-xs font-bold text-rose-200 ring-1 ring-inset ring-rose-500/35 hover:bg-rose-500/30"
                >
                  <ThumbsDown className="h-3.5 w-3.5" /> Not Feeling It
                </button>
              </div>
            </div>
          )}

          {/* Mood Switcher + Status Pills */}
      <div className="flex flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
        <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0 sm:pb-0">
          {data.moodOptions.map((m) => {
            const active = data.mood === m.id;
            return (
              <button
                key={m.id}
                type="button"
                onClick={() => onChangeMood(m.id)}
                className={`ac-press shrink-0 rounded-full px-4 py-2 text-xs font-semibold transition sm:py-1.5 ${
                  active
                    ? 'bg-white text-[#07090D] shadow-lg shadow-white/10'
                    : 'bg-white/[0.05] text-slate-300 ring-1 ring-inset ring-white/[0.08] hover:bg-white/[0.1] hover:text-white'
                }`}
              >
                {m.label}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
          {data.dealbreakers.hide_no_dub && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/10 px-3 py-1 font-medium text-emerald-300 ring-1 ring-inset ring-emerald-500/25">
              <Headphones className="h-3.5 w-3.5" />
              EN Dub Only ({data.counts.hiddenNoDub} hidden)
            </span>
          )}
          {canUndoSkip && (
            <button
              type="button"
              onClick={onUndoSkip}
              className="ac-press inline-flex items-center gap-1 rounded-full bg-indigo-500/15 px-3 py-1 font-semibold text-indigo-200 ring-1 ring-inset ring-indigo-500/30 hover:bg-indigo-500/25"
            >
              <Undo2 className="h-3 w-3" /> Undo Skip
            </button>
          )}
          {hasSkipped && (
            <button
              type="button"
              onClick={onResetSkips}
              className="ac-press inline-flex items-center gap-1 rounded-full bg-white/[0.05] px-3 py-1 font-medium text-slate-300 hover:bg-white/[0.1] hover:text-white"
            >
              <RotateCcw className="h-3 w-3" /> Reset Skips
            </button>
          )}
        </div>
      </div>

      {/* FULL-BLEED CINEMATIC HERO — Apple TV-Style Compact Top on Mobile, Wide Editorial on Desktop */}
      {pick ? (
        <section
          key={pick.id}
          onTouchStart={handleTouchStart}
          onTouchMove={handleTouchMove}
          onTouchEnd={handleTouchEnd}
          style={{
            transform: `translate3d(${swipeDelta.x}px, ${swipeDelta.y}px, 0) rotate(${swipeDelta.x * 0.03}deg)`,
            transition: swiping ? 'none' : 'transform 240ms cubic-bezier(0.22, 1, 0.36, 1)',
          }}
          className="ac-view-enter relative overflow-hidden rounded-[26px] border border-white/[0.09] bg-[#0D111A] shadow-2xl sm:rounded-[28px]"
        >
          {swipeIntent && (
            <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center bg-black/50 backdrop-blur-[2px]">
              <span
                className={`rounded-full px-6 py-2.5 text-sm font-extrabold uppercase tracking-widest shadow-2xl ${
                  swipeIntent === 'watch'
                    ? 'bg-emerald-400 text-[#07090D]'
                    : swipeIntent === 'skip'
                    ? 'bg-white text-[#07090D]'
                    : 'bg-rose-500 text-white'
                }`}
              >
                {swipeIntent === 'watch' ? '▶ Watch Now' : swipeIntent === 'skip' ? '⏭ Skip Pick' : '👎 Drop Anime'}
              </span>
            </div>
          )}

          {/* Backdrop */}
          {(pick.banner_url || pick.poster_url) && (
            <div className="pointer-events-none absolute inset-0">
              <img
                src={pick.banner_url || pick.poster_url || ''}
                alt=""
                className="h-full w-full scale-105 object-cover opacity-35 blur-[2px]"
              />
              <div className="absolute inset-0 bg-gradient-to-r from-[#07090D] via-[#07090D]/90 to-[#07090D]/55" />
              <div className="absolute inset-0 bg-gradient-to-t from-[#07090D] via-transparent to-[#07090D]/35" />
            </div>
          )}

          <div className="relative p-5 sm:p-8 lg:grid lg:grid-cols-[260px_1fr] lg:gap-8 lg:p-10">
            {/* Desktop Poster (hidden on mobile; mobile shows crisp side-by-side header below) */}
            <button
              type="button"
              onClick={() => onOpenDetail(pick)}
              className="ac-press group relative hidden aspect-[2/3] w-full overflow-hidden rounded-2xl bg-slate-900 shadow-2xl shadow-black/70 ring-1 ring-white/15 lg:block"
            >
              {pick.poster_url ? (
                <img
                  src={pick.poster_url}
                  alt={pick.title}
                  className="h-full w-full object-cover transition duration-500 group-hover:scale-105"
                />
              ) : (
                <div className="flex h-full items-center justify-center text-sm text-slate-500">No Poster</div>
              )}
              <div className="absolute bottom-3 left-3 right-3 flex items-center justify-between rounded-xl bg-black/75 px-3 py-1.5 text-xs font-bold backdrop-blur-md">
                <span className="text-slate-300">S-Tier Fit</span>
                <span className="text-amber-300 tabular-nums">{pick.match_score}%</span>
              </div>
            </button>

            <div className="flex flex-col justify-between space-y-4 sm:space-y-5">
              {/* Mobile/Tablet Side-by-Side Poster + Title Block (keeps Watch Now above the fold!) */}
              <div className="flex items-start gap-4 lg:block">
                <button
                  type="button"
                  onClick={() => onOpenDetail(pick)}
                  className="ac-press relative aspect-[2/3] w-28 shrink-0 overflow-hidden rounded-2xl bg-slate-900 shadow-xl ring-1 ring-white/15 sm:w-36 lg:hidden"
                >
                  {pick.poster_url && (
                    <img src={pick.poster_url} alt={pick.title} className="h-full w-full object-cover" />
                  )}
                  <span className="absolute bottom-1.5 right-1.5 rounded-lg bg-black/80 px-2 py-0.5 text-[11px] font-extrabold text-amber-300 backdrop-blur">
                    {pick.match_score}%
                  </span>
                </button>

                <div className="min-w-0 flex-1 space-y-2.5">
                  <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                    <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-[0.14em] text-indigo-300 sm:text-[11px]">
                      <Sparkles className="h-3 w-3 sm:h-3.5 sm:w-3.5" />
                      Tonight’s Pick
                    </span>
                    <TierPill tier={pick.predicted_tier} label={`${pick.predicted_tier} Fit`} size="xs" />
                    <DubPill status={pick.effective_dub_status || pick.dub_status} compact />
                    {pick.plex_available && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-bold text-amber-300 ring-1 ring-inset ring-amber-500/30">
                        <Tv className="h-3 w-3" /> On Plex
                      </span>
                    )}
                    {pick.community_rating && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-white/[0.08] px-2 py-0.5 text-[11px] font-semibold text-amber-300">
                        <Star className="h-3 w-3 fill-amber-400 text-amber-400" />
                        {pick.community_rating}
                      </span>
                    )}
                  </div>

                  <h1 className="text-xl font-extrabold leading-tight tracking-tight text-white sm:text-3xl lg:text-[40px] lg:leading-[1.1]">
                    {pick.title}
                  </h1>

                  <p className="text-xs font-medium text-slate-400">
                    {pick.format}
                    {pick.release_year ? ` · ${pick.release_year}` : ''}
                    {pick.episodes_total ? ` · ${pick.episodes_total} eps` : ''}
                    {pick.genres?.length ? ` · ${pick.genres.slice(0, 3).join(', ')}` : ''}
                  </p>
                </div>
              </div>

              {/* Mobile Above-the-Fold Primary Action Row */}
              <div className="flex items-center gap-2 lg:hidden">
                <button
                  type="button"
                  onClick={() => onWatchNow(pick)}
                  className="ac-press inline-flex min-h-[46px] flex-1 items-center justify-center gap-2 rounded-full bg-white px-5 text-sm font-bold text-[#07090D] shadow-lg shadow-white/10"
                >
                  <Play className="h-4 w-4 fill-current" />
                  {pick.watch_status === 'watching' ? 'Continue' : 'Watch Now'}
                </button>
                <button
                  type="button"
                  onClick={() => onSkip(pick)}
                  aria-label="Next Pick"
                  className="ac-press inline-flex min-h-[46px] items-center justify-center gap-1.5 rounded-full bg-white/[0.09] px-4 text-xs font-bold text-white ring-1 ring-inset ring-white/15"
                >
                  <SkipForward className="h-4 w-4" />
                  Next
                </button>
                <button
                  type="button"
                  onClick={() => onOpenDrop(pick)}
                  aria-label="Drop anime"
                  className="ac-press inline-flex min-h-[46px] min-w-[46px] items-center justify-center rounded-full bg-rose-500/15 text-rose-200 ring-1 ring-inset ring-rose-500/30"
                >
                  <ThumbsDown className="h-4 w-4" />
                </button>
              </div>

              {/* 1-line "Why it fits your S-Tiers" + Pacing Check */}
              <div className="space-y-1.5 rounded-2xl border border-white/[0.08] bg-white/[0.04] p-3.5 backdrop-blur-md sm:p-4">
                <p className="text-xs font-semibold text-white sm:text-sm">{pick.why_it_fits}</p>
                <p className="text-xs leading-relaxed text-slate-300">{pick.vibe_summary}</p>
                <p className="text-[11px] font-medium text-indigo-300">Pacing check: {pick.pacing_note}</p>
              </div>

              <WarningPills warnings={pick.warnings} />

              {/* 6 Taste Fit Bars */}
              <div className="rounded-2xl border border-white/[0.07] bg-black/35 p-4 backdrop-blur-md">
                <TasteFitBars bars={pick.fit_bars} />
              </div>

              {/* Desktop Action Row */}
              <div className="hidden space-y-2.5 pt-1 lg:block">
                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    onClick={() => onWatchNow(pick)}
                    className="ac-press inline-flex min-h-[44px] items-center justify-center gap-2 rounded-full bg-white px-6 py-2.5 text-sm font-bold text-[#07090D] shadow-lg shadow-white/10 hover:bg-slate-200"
                  >
                    <Play className="h-4 w-4 fill-current" />
                    {pick.watch_status === 'watching' ? 'Continue Watching' : 'Watch Now'}
                  </button>

                  <button
                    type="button"
                    onClick={() => onSkip(pick)}
                    className="ac-press inline-flex min-h-[44px] items-center justify-center gap-2 rounded-full bg-white/[0.08] px-5 py-2.5 text-sm font-semibold text-white ring-1 ring-inset ring-white/15 backdrop-blur hover:bg-white/[0.15]"
                  >
                    <SkipForward className="h-4 w-4" />
                    Next Pick
                  </button>

                  <button
                    type="button"
                    onClick={() => onOpenDrop(pick)}
                    className="ac-press inline-flex min-h-[44px] items-center justify-center gap-2 rounded-full bg-rose-500/15 px-5 py-2.5 text-sm font-semibold text-rose-200 ring-1 ring-inset ring-rose-500/30 hover:bg-rose-500/25"
                  >
                    <ThumbsDown className="h-4 w-4" />
                    Drop
                  </button>

                  <button
                    type="button"
                    onClick={() => onOpenDetail(pick)}
                    className="ac-press inline-flex min-h-[44px] items-center gap-1.5 rounded-full px-4 py-2.5 text-xs font-semibold text-slate-300 hover:bg-white/[0.07] hover:text-white"
                  >
                    <Info className="h-4 w-4" />
                    Details
                  </button>
                </div>

                <p className="inline-flex items-center gap-2 text-[11px] text-slate-500">
                  <Keyboard className="h-3.5 w-3.5" />
                  Shortcuts: <kbd className="rounded bg-white/[0.08] px-1.5 py-0.5 font-mono text-[10px] text-slate-300">W</kbd> Watch ·
                  <kbd className="rounded bg-white/[0.08] px-1.5 py-0.5 font-mono text-[10px] text-slate-300">N</kbd> Next ·
                  <kbd className="rounded bg-white/[0.08] px-1.5 py-0.5 font-mono text-[10px] text-slate-300">D</kbd> Drop ·
                  <kbd className="rounded bg-white/[0.08] px-1.5 py-0.5 font-mono text-[10px] text-slate-300">U</kbd> Undo ·
                  <kbd className="rounded bg-white/[0.08] px-1.5 py-0.5 font-mono text-[10px] text-slate-300">1–4</kbd> Tabs
                </p>
              </div>

              <p className="text-center text-[11px] text-slate-500 lg:hidden">
                Tip: Swipe card → Watch · ← Skip · ↓ Drop
              </p>
            </div>
          </div>
        </section>
      ) : (
        <div className="rounded-3xl border border-white/[0.08] bg-white/[0.03] p-12 text-center">
          <p className="text-base font-semibold text-white">Your watchable queue is empty.</p>
          <p className="mt-1 text-sm text-slate-400">
            Search AniList to add new dubbed shows, or check hidden sub-only titles in your Watchlist.
          </p>
          <button
            type="button"
            onClick={() => onNavigate('add')}
            className="ac-press mt-5 rounded-full bg-white px-6 py-2.5 text-xs font-bold text-[#07090D] hover:bg-slate-200"
          >
            Add New Anime
          </button>
        </div>
      )}

      {/* UP NEXT POSTER RAIL */}
      {data.alternatives.length > 0 && (
        <section className="space-y-4">
          <div className="flex items-end justify-between">
            <div>
              <h2 className="text-lg font-bold tracking-tight text-white">Up Next for You</h2>
              <p className="text-xs text-slate-400">
                Ranked against your {data.tierSummary.counts.S} S-Tier & {data.tierSummary.counts['A+']} A+ anchors
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('watchlist')}
              className="text-xs font-semibold text-indigo-300 hover:text-indigo-200"
            >
              See Full Queue ({data.counts.eligibleQueue}) →
            </button>
          </div>

          <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-3 md:grid-cols-4 sm:gap-4">
            {data.alternatives.map((anime, idx) => (
              <div
                key={anime.id}
                onClick={() => onOpenDetail(anime)}
                className="ac-press group cursor-pointer overflow-hidden rounded-2xl border border-white/[0.07] bg-[#0E121B] transition duration-200 hover:-translate-y-1 hover:border-white/20 hover:shadow-2xl"
              >
                <div className="relative aspect-[2/3] overflow-hidden bg-slate-900">
                  {anime.poster_url && (
                    <img
                      src={anime.poster_url}
                      alt={anime.title}
                      loading="lazy"
                      className="h-full w-full object-cover transition duration-500 group-hover:scale-105"
                    />
                  )}
                  <div className="absolute inset-0 bg-gradient-to-t from-[#0E121B] via-transparent to-black/55" />

                  <div className="absolute left-2.5 top-2.5 flex items-center gap-1.5">
                    <span className="rounded-full bg-black/75 px-2 py-0.5 text-[10px] font-bold text-slate-200 backdrop-blur">
                      #{idx + 2}
                    </span>
                    <TierPill tier={anime.predicted_tier} label={anime.predicted_tier} size="xs" />
                  </div>

                  <div className="absolute bottom-2.5 left-2.5 right-2.5 flex items-center justify-between">
                    <div className="flex items-center gap-1">
                      <DubPill status={anime.effective_dub_status || anime.dub_status} compact />
                      {anime.plex_available && (
                        <span className="rounded-full bg-amber-500/90 px-1.5 py-0.5 text-[9px] font-extrabold text-[#07090D]">
                          PLEX
                        </span>
                      )}
                    </div>
                    <span className="rounded-full bg-black/70 px-2 py-0.5 text-[11px] font-bold text-white backdrop-blur">
                      {anime.match_score}%
                    </span>
                  </div>
                </div>

                <div className="p-3.5 space-y-1.5">
                  <h3 className="line-clamp-1 text-sm font-bold text-white group-hover:text-indigo-300">
                    {anime.title}
                  </h3>
                  <p className="line-clamp-2 text-[11px] leading-relaxed text-slate-400">
                    {anime.pacing_note}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
        </>
      )}
    </div>
  );
}
