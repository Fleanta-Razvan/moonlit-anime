import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, m, useReducedMotion } from 'motion/react';
import {
  Play,
  SkipForward,
  Info,
  ThumbsUp,
  ThumbsDown,
  Star,
  RotateCcw,
  Plus,
  ChevronLeft,
  ChevronRight,
  Bell,
  X,
  SlidersHorizontal,
  Sparkles,
  Compass,
  Calendar,
  CalendarRange,
  Tv,
  Check,
} from 'lucide-react';
import type { CalendarEpisodeItem, DiscoverResponse, RecommendationFeedbackType, ScoredAnime, TierKey } from '../types';
import { api } from '../api';
import { MoonPhase } from '../components/MoonPhase';
import { useMediaQuery } from '../hooks/useMediaQuery';
import { getAmbientTint } from '../hooks/useSwrCache';
import { EASE_OUT, SPRING_PILL, IconCrossfade } from '../motion/primitives';
import { PosterCard } from '../components/PosterCard';
import { DiscoverHeroSkeleton } from '../components/Skeletons';
import { DiscoverNewView } from '../components/DiscoverNewView';
import { CalendarView } from '../components/CalendarView';
import { SeasonalChartsView } from '../components/SeasonalChartsView';
import { NaturalDiscoveryBar } from '../components/NaturalDiscoveryBar';
import { RecommendationExplanationDrawer } from '../components/RecommendationExplanationDrawer';
import { RecommendationFeedbackMenu } from '../components/RecommendationFeedbackMenu';
import { SheetModal } from '../components/SheetModal';
import type { NavTab } from '../components/FloatingNav';

export type DiscoverSubView = 'for_you' | 'discover_new' | 'seasonal' | 'calendar';

interface Props {
  data: DiscoverResponse | null;
  loading: boolean;
  isValidating: boolean;
  subView: DiscoverSubView;
  onChangeSubView: (sv: DiscoverSubView) => void;
  onWatchNow: (anime: ScoredAnime) => void;
  onSkip: (anime: ScoredAnime) => void;
  onResetSkips: () => void;
  onOpenDrop: (anime: ScoredAnime) => void;
  onOpenDetail: (anime: ScoredAnime) => void;
  onOpenAnimeById: (animeId: number) => void;
  onQuickIncrementEp: (anime: ScoredAnime) => Promise<void> | void;
  onQuickMoveTier: (anime: ScoredAnime, tier: TierKey) => Promise<void> | void;
  onOpenFilters: () => void;
  onResetFilters: () => void;
  onRefreshAll: () => void;
  onNavigate: (tab: NavTab) => void;
}

function HorizontalRail({
  title,
  subtitle,
  action,
  children,
}: {
  title: string;
  subtitle?: string;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  const scrollerRef = useRef<HTMLDivElement | null>(null);

  const scrollByCards = (dir: -1 | 1) => {
    const el = scrollerRef.current;
    if (!el) return;
    el.scrollBy({ left: dir * Math.max(320, el.clientWidth * 0.78), behavior: 'smooth' });
  };

  return (
    <section className="space-y-4">
      <div className="flex items-end justify-between gap-4">
        <div className="min-w-0">
          <h2 className="font-display text-lg font-bold tracking-tight text-white sm:text-xl">
            {title}
          </h2>
          {subtitle && <p className="mt-0.5 text-xs text-slate-400">{subtitle}</p>}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {action}
          <div className="hidden items-center gap-1 sm:flex">
            <button
              type="button"
              onClick={() => scrollByCards(-1)}
              aria-label={`Scroll ${title} left`}
              className="ac-press flex h-8 w-8 items-center justify-center rounded-full bg-white/[0.06] text-slate-300 ring-1 ring-inset ring-white/[0.08] hover:bg-white/[0.12] hover:text-white"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => scrollByCards(1)}
              aria-label={`Scroll ${title} right`}
              className="ac-press flex h-8 w-8 items-center justify-center rounded-full bg-white/[0.06] text-slate-300 ring-1 ring-inset ring-white/[0.08] hover:bg-white/[0.12] hover:text-white"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>

      <div
        ref={scrollerRef}
        className="no-scrollbar -mx-4 flex snap-x snap-mandatory gap-3.5 overflow-x-auto px-4 pb-2 pt-1 sm:-mx-6 sm:gap-4 sm:px-6"
      >
        {children}
      </div>
    </section>
  );
}

export function DiscoverPage({
  data,
  loading,
  isValidating,
  subView,
  onChangeSubView,
  onWatchNow,
  onSkip,
  onResetSkips,
  onOpenDrop,
  onOpenDetail,
  onOpenAnimeById,
  onQuickIncrementEp,
  onQuickMoveTier,
  onOpenFilters,
  onResetFilters,
  onRefreshAll,
  onNavigate,
}: Props) {
  const reduce = useReducedMotion();
  const isTouch = useMediaQuery('(pointer: coarse)');
  const [airingBanners, setAiringBanners] = useState<CalendarEpisodeItem[]>([]);
  const [busyEpId, setBusyEpId] = useState<number | null>(null);
  const [justLoggedId, setJustLoggedId] = useState<number | null>(null);
  const [watchPulse, setWatchPulse] = useState(false);
  const [feedbackError, setFeedbackError] = useState<string | null>(null);
  const [whyOpen, setWhyOpen] = useState(false);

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

  const pick = data?.tonightsPick ?? null;
  const ambient = useMemo(() => getAmbientTint(pick?.title, pick?.genres), [pick?.title, pick?.genres]);

  // Derived streaming rails from real scored queue (zero fabricated data)
  const plexRail = useMemo(
    () => (data?.alternatives || []).filter((a) => Boolean(a.plex_available || a.jellyfin_available)),
    [data?.alternatives]
  );
  const quickBingeRail = useMemo(
    () =>
      (data?.alternatives || []).filter(
        (a) => a.episodes_total !== null && a.episodes_total > 0 && a.episodes_total <= 13
      ),
    [data?.alternatives]
  );

  if (loading && !data) {
    return (
      <div className="pt-nav-safe mx-auto max-w-6xl px-4 sm:px-6">
        <DiscoverHeroSkeleton />
      </div>
    );
  }

  const hasSkipped = Boolean(pick?.skipped_at) || (data?.alternatives || []).some((a) => Boolean(a.skipped_at));
  const activeGenreLabel =
    data?.activeGenre && data.activeGenre !== 'all'
      ? data.genreProfiles?.find((g) => g.key === data.activeGenre)?.label || data.activeGenre
      : null;
  const activeMoodLabel =
    data?.mood && data.mood !== 'any'
      ? data.moodOptions?.find((m) => m.id === data.mood)?.label || data.mood
      : null;

  const metadataParts = pick
    ? [
        pick.community_rating ? `★ ${pick.community_rating}` : null,
        pick.release_year ? String(pick.release_year) : null,
        pick.episodes_total ? `${pick.episodes_total} eps` : pick.format,
        (pick.effective_dub_status || pick.dub_status) === 'available'
          ? 'EN Dub'
          : (pick.effective_dub_status || pick.dub_status) === 'sub_only'
          ? 'Subbed'
          : null,
        pick.watch_status === 'watching' ? `Ep ${pick.episodes_watched}/${pick.episodes_total || '?'}` : null,
      ].filter(Boolean)
    : [];

  return (
    <div className="ac-view-enter relative">
      {/* SUBTLE AMBIENT POSTER-COLOR TINT BEHIND HERO ON #060711 */}
      {subView === 'for_you' && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-x-0 top-0 -z-10 h-[720px] overflow-hidden"
        >
          <m.div
            key={pick?.id ?? 'empty-ambient'}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.65, ease: EASE_OUT }}
            style={{
              background: `radial-gradient(ellipse 75% 58% at 62% 18%, ${ambient.primary}, transparent 68%), radial-gradient(ellipse 55% 48% at 22% 28%, ${ambient.secondary}, transparent 72%)`,
            }}
            className="h-full w-full"
          />
        </div>
      )}

      {/* Sub-view tabs sit at the same spot in every view, so switching never moves them */}
      <div className="pt-nav-safe relative z-20 mx-auto max-w-6xl px-4 sm:px-6">
        <div className="flex h-10 items-center sm:h-11">
          <div
            role="tablist"
            aria-label="Discover sections"
            className="ac-glass grid w-full grid-cols-4 gap-0.5 rounded-xl border border-white/[0.09] p-1 sm:inline-flex sm:w-auto sm:items-center sm:gap-1 sm:rounded-full"
          >
            {(
              [
                { id: 'for_you' as const, label: 'For You', icon: Sparkles },
                { id: 'discover_new' as const, label: 'Discover New', icon: Compass },
                { id: 'seasonal' as const, label: 'Seasonal', icon: CalendarRange },
                { id: 'calendar' as const, label: 'Calendar', icon: Calendar },
              ] as const
            ).map((sv) => {
              const Icon = sv.icon;
              const active = subView === sv.id;
              return (
                <button
                  key={sv.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => onChangeSubView(sv.id)}
                  className={`ac-press relative isolate inline-flex min-h-[32px] min-w-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-1.5 text-xs font-medium transition-colors duration-150 sm:min-h-[36px] sm:rounded-full sm:px-3.5 ${
                    active ? 'text-white' : 'text-slate-400 hover:text-slate-100'
                  }`}
                >
                  {active && (
                    <m.span
                      layoutId="discover-sub-pill"
                      transition={SPRING_PILL}
                      className="absolute inset-0 z-0 rounded-lg bg-white/[0.12] ring-1 ring-inset ring-white/[0.14] sm:rounded-full"
                    />
                  )}
                  <Icon className="relative z-10 hidden h-3.5 w-3.5 shrink-0 sm:block" />
                  <span className="relative z-10 truncate">
                    {sv.id === 'discover_new' ? (
                      <>
                        <span className="sm:hidden">New</span>
                        <span className="hidden sm:inline">{sv.label}</span>
                      </>
                    ) : (
                      sv.label
                    )}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* === FULL-BLEED CINEMA HERO (FOR YOU) === */}
      {subView === 'for_you' && (
        <section className="ac-under-subnav relative w-full overflow-hidden">
          {pick ? (
            <div className="relative min-h-[70svh] w-full sm:min-h-[590px] lg:min-h-[640px]">
              {/* Overlapping Full-Bleed Artwork Layer */}
              <AnimatePresence mode="popLayout" initial={false}>
                <m.div
                  key={`hero-art-${pick.id}`}
                  initial={{ opacity: 0, scale: reduce ? 1 : 1.03 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.45, ease: EASE_OUT }}
                  className="pointer-events-none absolute inset-0"
                >
                  {(pick.banner_url || pick.poster_url) && (
                    <img
                      src={pick.banner_url || pick.poster_url || ''}
                      alt=""
                      className="h-full w-full object-cover object-center opacity-60 sm:object-[center_24%] sm:opacity-70"
                    />
                  )}
                  {/* Seamless Cinematic Vignette Melting Into Active Surface Theme */}
                  <div className="absolute inset-x-0 top-0 h-44 bg-gradient-to-b from-canvas/85 via-canvas/35 to-transparent" />
                  <div className="absolute inset-0 bg-gradient-to-t from-canvas via-canvas/55 to-canvas/30" />
                  <div className="absolute inset-0 bg-gradient-to-r from-canvas via-canvas/70 to-transparent sm:via-canvas/50" />
                  <div className="absolute inset-x-0 bottom-0 h-40 bg-gradient-to-t from-canvas to-transparent" />
                </m.div>
              </AnimatePresence>

              {/* Hero Content Container — Clean Streaming Framing */}
              <div className="pt-hero-safe relative mx-auto flex min-h-[70svh] max-w-6xl flex-col justify-end px-4 pb-8 sm:min-h-[590px] sm:px-6 sm:pb-14 lg:min-h-[640px]">
                {/* Mobile swipeable hero foreground (1:1 horizontal gesture, never blocks vertical scroll) */}
                <m.div
                  key={`hero-copy-${pick.id}`}
                  drag={reduce || !isTouch ? false : 'x'}
                  dragDirectionLock
                  dragConstraints={{ left: 0, right: 0 }}
                  dragElastic={0.22}
                  onDragEnd={(_, info) => {
                    if (info.offset.x > 85 || info.velocity.x > 500) onWatchNow(pick);
                    else if (info.offset.x < -85 || info.velocity.x < -500) onSkip(pick);
                  }}
                  style={{ touchAction: 'pan-y' }}
                  className="max-w-xl space-y-3.5"
                >
                  {/* Quiet Kicker Line */}
                  <m.div
                    initial={reduce ? false : { opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.2, ease: EASE_OUT }}
                    className="flex flex-wrap items-center gap-2 text-xs font-medium text-slate-300"
                  >
                    <span className="text-violet-300">Tonight&apos;s pick</span>
                    <span className="text-white/30">·</span>
                    <span className="font-mono text-white tabular-nums">{pick.match_score}% match</span>
                    {pick.plex_available && (
                      <>
                        <span className="text-white/30">·</span>
                        <span className="inline-flex items-center gap-1 text-amber-300">
                          <Tv className="h-3 w-3" /> Plex
                        </span>
                      </>
                    )}
                    {pick.jellyfin_available && (
                      <>
                        <span className="text-white/30">·</span>
                        <span className="inline-flex items-center gap-1 text-violet-200">
                          <Tv className="h-3 w-3" /> Jellyfin
                        </span>
                      </>
                    )}
                    {isValidating && <span className="text-slate-400">· Updating…</span>}
                  </m.div>

                  {/* Lead Element: Clean Cinema Title */}
                  <m.h1
                    initial={reduce ? false : { opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.26, ease: EASE_OUT }}
                    className="font-display text-3xl font-bold leading-[1.08] tracking-tight text-white drop-shadow-[0_6px_24px_rgba(0,0,0,0.6)] sm:text-5xl lg:text-[52px]"
                  >
                    {pick.title}
                  </m.h1>

                  {/* 1-Line Clean Metadata */}
                  <m.div
                    initial={reduce ? false : { opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.22, delay: reduce ? 0 : 0.04, ease: EASE_OUT }}
                    className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-medium text-slate-200/90 tabular-nums sm:text-sm"
                  >
                    {metadataParts.map((part, idx) => (
                      <React.Fragment key={`${part}-${idx}`}>
                        {idx > 0 && <span className="text-white/30">·</span>}
                        <span className={part?.startsWith('★') ? 'text-amber-300' : ''}>{part}</span>
                      </React.Fragment>
                    ))}
                  </m.div>

                  {/* 1 Quiet Grounded Reason Sentence */}
                  <m.p
                    initial={reduce ? false : { opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.22, delay: reduce ? 0 : 0.07, ease: EASE_OUT }}
                    className="line-clamp-2 max-w-lg text-sm leading-relaxed text-slate-300/95"
                  >
                    {pick.recommendation_explanation?.narrative ||
                      pick.recommendation_explanation?.why_selected ||
                      pick.why_it_fits}
                  </m.p>

                  {/* Uncluttered Streaming Action Row */}
                  <m.div
                    initial={reduce ? false : { opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.22, delay: reduce ? 0 : 0.1, ease: EASE_OUT }}
                    className="flex flex-wrap items-center gap-2 pt-2 sm:gap-2.5"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setWatchPulse(true);
                        window.setTimeout(() => setWatchPulse(false), 300);
                        onWatchNow(pick);
                      }}
                      className={`ac-press inline-flex min-h-[46px] items-center justify-center gap-2 rounded-full bg-white px-5 text-sm font-semibold text-[#060711] shadow-[0_12px_30px_rgba(0,0,0,0.35)] hover:bg-slate-100 sm:px-6 ${
                        watchPulse ? 'ac-pulse-confirm' : ''
                      }`}
                    >
                      <Play className="h-4 w-4 fill-current" />
                      {pick.watch_status === 'watching' ? 'Continue' : 'Watch now'}
                    </button>

                    <button
                      type="button"
                      onClick={() => onSkip(pick)}
                      className="ac-press ac-glass inline-flex min-h-[46px] items-center justify-center gap-2 rounded-full border border-white/[0.14] px-4 text-sm font-medium text-white hover:bg-white/[0.12] sm:px-5"
                    >
                      <SkipForward className="h-4 w-4" />
                      Next
                    </button>

                    <button
                      type="button"
                      onClick={() => setWhyOpen(true)}
                      className="ac-press ac-glass inline-flex min-h-[46px] items-center justify-center gap-1.5 rounded-full border border-white/[0.12] px-3.5 text-sm font-medium text-slate-200 hover:bg-white/[0.12] hover:text-white sm:px-4"
                    >
                      <Sparkles className="h-3.5 w-3.5 text-violet-300" />
                      <span>Why?</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => onOpenDetail(pick)}
                      aria-label={`Details for ${pick.title}`}
                      title="Full details"
                      className="ac-press ac-glass inline-flex h-[46px] w-[46px] items-center justify-center rounded-full border border-white/[0.12] text-slate-200 hover:bg-white/[0.12] hover:text-white"
                    >
                      <Info className="h-4 w-4" />
                    </button>

                    <button
                      type="button"
                      onClick={() => onOpenDrop(pick)}
                      aria-label={`Drop ${pick.title}`}
                      title="Drop & teach engine (D)"
                      className="ac-press ac-glass inline-flex h-[46px] w-[46px] items-center justify-center rounded-full border border-white/[0.10] text-slate-300 hover:border-rose-400/40 hover:bg-rose-500/20 hover:text-rose-200"
                    >
                      <ThumbsDown className="h-4 w-4" />
                    </button>
                  </m.div>
                </m.div>
              </div>
            </div>
          ) : (
            <div className="pt-hero-safe mx-auto max-w-6xl px-4 pb-10 sm:px-6">
              <div className="rounded-[28px] border border-white/[0.08] bg-[#0B0E1E]/80 p-8 text-center sm:p-12">
                <Sparkles className="mx-auto h-9 w-9 text-violet-400/70" />
                <h1 className="mt-4 font-display text-2xl font-bold text-white">
                  Your watchable queue is clear
                </h1>
                <p className="mx-auto mt-2 max-w-md text-sm text-slate-400">
                  Add new shows from AniList, reset skipped picks, or adjust your Genre &amp; Dub filters in the drawer.
                </p>
                <div className="mt-6 flex flex-wrap items-center justify-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => onNavigate('add')}
                    className="ac-press inline-flex min-h-[44px] items-center rounded-full bg-white px-6 text-xs font-bold text-[#060711] hover:bg-slate-200"
                  >
                    Add New Anime
                  </button>
                  {hasSkipped && (
                    <button
                      type="button"
                      onClick={onResetSkips}
                      className="ac-press inline-flex min-h-[44px] items-center gap-1.5 rounded-full bg-white/[0.08] px-5 text-xs font-semibold text-white ring-1 ring-inset ring-white/12 hover:bg-white/[0.14]"
                    >
                      <RotateCcw className="h-3.5 w-3.5" /> Reset Skips
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={onOpenFilters}
                    className="ac-press inline-flex min-h-[44px] items-center gap-1.5 rounded-full bg-violet-500/20 px-5 text-xs font-semibold text-violet-200 ring-1 ring-inset ring-violet-400/35 hover:bg-violet-500/30"
                  >
                    <SlidersHorizontal className="h-3.5 w-3.5" /> Adjust Filters
                  </button>
                </div>
              </div>
            </div>
          )}
        </section>
      )}

      {/* === CONTENT AREA BELOW HERO === */}
      <div
        className={`mx-auto max-w-6xl space-y-10 px-4 sm:px-6 ${
          subView === 'for_you' ? 'pb-16 pt-2' : 'pb-16 pt-5'
        }`}
      >
          {/* Active filter chips + subtle reset skips */}
          {subView === 'for_you' && (activeGenreLabel || activeMoodLabel || hasSkipped) && (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              {(activeGenreLabel || activeMoodLabel) && (
                <button
                  type="button"
                  onClick={onOpenFilters}
                  className="ac-press inline-flex min-h-[34px] items-center gap-1.5 rounded-full bg-violet-500/15 px-3 font-semibold text-violet-200 ring-1 ring-inset ring-violet-400/30 hover:bg-violet-500/25"
                >
                  <SlidersHorizontal className="h-3 w-3" />
                  {[activeGenreLabel, activeMoodLabel].filter(Boolean).join(' · ')}
                  <span
                    role="button"
                    aria-label="Reset active filters"
                    onClick={(e) => {
                      e.stopPropagation();
                      onResetFilters();
                    }}
                    className="ml-0.5 inline-flex h-4 w-4 items-center justify-center rounded-full hover:bg-white/20"
                  >
                    <X className="h-3 w-3" />
                  </span>
                </button>
              )}
              {hasSkipped && (
                <button
                  type="button"
                  onClick={onResetSkips}
                  className="ac-press inline-flex min-h-[34px] items-center gap-1 rounded-full bg-white/[0.05] px-3 font-medium text-slate-300 ring-1 ring-inset ring-white/[0.08] hover:bg-white/[0.10] hover:text-white"
                >
                  <RotateCcw className="h-3 w-3" /> Reset Skips
                </button>
              )}
            </div>
          )}
        {/* Sub-Views */}
        {subView === 'discover_new' && <DiscoverNewView onAddedToWatchlist={onRefreshAll} />}
        {subView === 'seasonal' && (
          <SeasonalChartsView onOpenAnimeById={onOpenAnimeById} onLibraryChanged={onRefreshAll} />
        )}
        {subView === 'calendar' && <CalendarView onOpenAnimeById={onOpenAnimeById} />}

        {/* For You Rails */}
        {subView === 'for_you' && data && (
          <div className="space-y-11">
            {/* Local Natural-Language & Mood Discovery */}
            <NaturalDiscoveryBar onOpenDetail={onOpenDetail} />

            {/* Slim Non-Intrusive Now-Airing Sequel Pill */}
            {airingBanners.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-violet-500/25 bg-violet-500/[0.08] px-4 py-2.5 text-xs">
                <div className="flex items-center gap-2 text-violet-100">
                  <Bell className="h-4 w-4 shrink-0 text-violet-300" />
                  <span>
                    <strong>Now Airing:</strong> {airingBanners[0].title}
                    {airingBanners[0].next_airing_episode
                      ? ` · Ep ${airingBanners[0].next_airing_episode}`
                      : ''}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onChangeSubView('calendar')}
                    className="ac-press inline-flex min-h-[34px] items-center rounded-full bg-violet-500 px-3.5 text-[11px] font-bold text-white hover:bg-violet-400"
                  >
                    View Schedule
                  </button>
                  <button
                    type="button"
                    aria-label="Dismiss airing notification"
                    onClick={async () => {
                      const target = airingBanners[0];
                      setAiringBanners((prev) => prev.slice(1));
                      await api.dismissAiringBanner(target.id).catch(() => {});
                    }}
                    className="ac-press inline-flex h-8 w-8 items-center justify-center rounded-full text-slate-400 hover:bg-white/[0.08] hover:text-white"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            )}

            {/* Episode 1–3 Check-in Gate */}
            {pick && pick.episodes_watched >= 1 && pick.episodes_watched <= 3 && !pick.ep_feedback && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-400/20 bg-amber-500/[0.08] px-4 py-3">
                <div>
                  <p className="text-xs font-bold text-white">
                    How&apos;s <span className="text-amber-200">{pick.title}</span> after Episode{' '}
                    {pick.episodes_watched}?
                  </p>
                  <p className="text-[11px] text-slate-300">
                    Quick check-in: keep it prioritized or push it lower in your queue.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={async () => {
                      setFeedbackError(null);
                      try {
                        await api.setEpFeedback(pick.id, 'UP');
                        onRefreshAll();
                      } catch (err) {
                        setFeedbackError(err instanceof Error ? err.message : 'Failed to save feedback');
                      }
                    }}
                    className="ac-press inline-flex min-h-[38px] items-center gap-1.5 rounded-full bg-emerald-400 px-4 text-xs font-bold text-[#060711] hover:bg-emerald-300"
                  >
                    <ThumbsUp className="h-3.5 w-3.5" /> Keep Watching
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      setFeedbackError(null);
                      try {
                        await api.setEpFeedback(pick.id, 'DOWN');
                        onRefreshAll();
                      } catch (err) {
                        setFeedbackError(err instanceof Error ? err.message : 'Failed to save feedback');
                      }
                    }}
                    className="ac-press inline-flex min-h-[38px] items-center gap-1.5 rounded-full bg-rose-500/20 px-4 text-xs font-bold text-rose-200 ring-1 ring-inset ring-rose-400/35 hover:bg-rose-500/30"
                  >
                    <ThumbsDown className="h-3.5 w-3.5" /> Not Feeling It
                  </button>
                </div>
              </div>
            )}

            {feedbackError && (
              <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-200">
                {feedbackError}
              </div>
            )}

            {/* RAIL 1: CONTINUE WATCHING (Zeigarnik Progress Cards) */}
            {data.continueWatching && data.continueWatching.length > 0 && (
              <HorizontalRail
                title="Continue Watching"
                subtitle="Pick up where you left off"
              >
                {data.continueWatching.map((cw) => {
                  const pct = cw.episodes_total
                    ? Math.min(100, Math.round((cw.episodes_watched / cw.episodes_total) * 100))
                    : 15;
                  const logged = justLoggedId === cw.id;
                  return (
                    <div
                      key={cw.id}
                      className="group relative flex w-[285px] shrink-0 snap-start items-center gap-3.5 rounded-[20px] border border-white/[0.08] bg-[#0B0E1E]/90 p-3 transition-colors duration-150 hover:border-white/[0.16] sm:w-[310px]"
                    >
                      <button
                        type="button"
                        onClick={() => onOpenDetail(cw)}
                        className="ac-press relative aspect-[2/3] w-16 shrink-0 overflow-hidden rounded-xl bg-[#11152B] ring-1 ring-white/10"
                      >
                        {cw.poster_url && (
                          <img
                            src={cw.poster_url}
                            alt={cw.title}
                            loading="lazy"
                            className="h-full w-full object-cover"
                          />
                        )}
                      </button>

                      <div className="min-w-0 flex-1 space-y-2">
                        <button
                          type="button"
                          onClick={() => onOpenDetail(cw)}
                          className="line-clamp-1 text-left text-[13px] font-bold text-white hover:text-violet-300"
                        >
                          {cw.title}
                        </button>
                        <div className="flex items-center justify-between text-[11px] text-slate-400 tabular-nums">
                          <span>
                            <MoonPhase pct={pct} />Ep {cw.episodes_watched}/{cw.episodes_total || '?'}
                          </span>
                          <span className="font-semibold text-violet-300">{cw.match_score}%</span>
                        </div>
                        <div className="h-1 w-full overflow-hidden rounded-full bg-white/[0.08]">
                          <div
                            className="h-full rounded-full bg-violet-400 transition-[width] duration-300"
                            style={{ width: `${Math.max(8, pct)}%` }}
                          />
                        </div>
                        <div className="flex items-center gap-1.5 pt-0.5">
                          <button
                            type="button"
                            disabled={busyEpId === cw.id}
                            onClick={async () => {
                              setBusyEpId(cw.id);
                              try {
                                await onQuickIncrementEp(cw);
                                setJustLoggedId(cw.id);
                                window.setTimeout(() => setJustLoggedId(null), 900);
                              } finally {
                                setBusyEpId(null);
                              }
                            }}
                            className={`ac-press inline-flex min-h-[32px] items-center gap-1 rounded-full bg-white px-3 text-[11px] font-bold text-[#060711] hover:bg-slate-200 disabled:opacity-50 ${
                              logged ? 'ac-pulse-confirm' : ''
                            }`}
                          >
                            <IconCrossfade iconKey={logged ? 'ok' : 'plus'}>
                              {logged ? <Check className="h-3 w-3 text-emerald-700" /> : <Plus className="h-3 w-3" />}
                            </IconCrossfade>
                            Ep {(cw.episodes_watched || 0) + 1}
                          </button>
                          <button
                            type="button"
                            onClick={() => onOpenDetail(cw)}
                            className="ac-press inline-flex min-h-[32px] items-center rounded-full bg-white/[0.06] px-3 text-[11px] font-semibold text-slate-300 hover:bg-white/[0.12] hover:text-white"
                          >
                            Rate
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </HorizontalRail>
            )}

            {/* RAIL 2: UP NEXT PURE 2:3 POSTER CAROUSEL */}
            {data.alternatives.length > 0 && (
              <HorizontalRail
                title="Up Next for You"
                subtitle={`Matched to your ${data.tierSummary.counts.S} S-Tier & ${data.tierSummary.counts['A+']} A+ anchors`}
                action={
                  <button
                    type="button"
                    onClick={() => onNavigate('watchlist')}
                    className="ac-press inline-flex min-h-[34px] items-center rounded-full px-3 text-xs font-semibold text-violet-300 hover:bg-white/[0.06] hover:text-violet-200"
                  >
                    See All ({data.counts.eligibleQueue})
                  </button>
                }
              >
                {data.alternatives.map((anime, idx) => (
                  <PosterCard
                    key={anime.id}
                    anime={anime}
                    index={idx}
                    onOpenDetail={onOpenDetail}
                    onWatchNow={onWatchNow}
                    onQuickIncrementEp={onQuickIncrementEp}
                    onQuickMoveTier={onQuickMoveTier}
                    onSkip={onSkip}
                    onOpenDrop={onOpenDrop}
                    className="w-[148px] shrink-0 snap-start sm:w-[174px] lg:w-[192px]"
                  />
                ))}
              </HorizontalRail>
            )}

            {/* RAIL 3: READY ON MEDIA SERVER (Plex or Jellyfin) */}
            {plexRail.length >= 2 && (
              <HorizontalRail
                title="Ready on Media Server"
                subtitle="Instant playback from your Plex or Jellyfin server"
              >
                {plexRail.map((anime, idx) => (
                  <PosterCard
                    key={`plex-${anime.id}`}
                    anime={anime}
                    index={idx}
                    onOpenDetail={onOpenDetail}
                    onWatchNow={onWatchNow}
                    onQuickIncrementEp={onQuickIncrementEp}
                    onQuickMoveTier={onQuickMoveTier}
                    onOpenDrop={onOpenDrop}
                    className="w-[148px] shrink-0 snap-start sm:w-[174px] lg:w-[192px]"
                  />
                ))}
              </HorizontalRail>
            )}

            {/* RAIL 4: ONE-SEASON BINGES (≤ 13 Episodes — real library subset) */}
            {quickBingeRail.length >= 3 && (
              <HorizontalRail
                title="One-Season Binges"
                subtitle="Tight 1-cour picks (13 episodes or fewer)"
              >
                {quickBingeRail.map((anime, idx) => (
                  <PosterCard
                    key={`short-${anime.id}`}
                    anime={anime}
                    index={idx}
                    onOpenDetail={onOpenDetail}
                    onWatchNow={onWatchNow}
                    onQuickIncrementEp={onQuickIncrementEp}
                    onQuickMoveTier={onQuickMoveTier}
                    onOpenDrop={onOpenDrop}
                    className="w-[148px] shrink-0 snap-start sm:w-[174px] lg:w-[192px]"
                  />
                ))}
              </HorizontalRail>
            )}
          </div>
        )}
      </div>

      {/* Progressive-Disclosure "Why this pick?" & Feedback Sheet */}
      {pick && (
        <SheetModal
          open={whyOpen}
          onClose={() => setWhyOpen(false)}
          ariaLabel={`Why ${pick.title} was recommended`}
          maxWidthClass="max-w-xl"
        >
          <div className="flex items-center justify-between gap-3 border-b border-white/[0.08] px-5 py-4">
            <div className="min-w-0">
              <div className="text-xs font-medium text-violet-300">Recommendation breakdown</div>
              <h2 className="truncate font-display text-lg font-bold text-white">{pick.title}</h2>
            </div>
            <button
              type="button"
              onClick={() => setWhyOpen(false)}
              aria-label="Close explanation"
              className="ac-press flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/[0.06] text-slate-300 hover:bg-white/[0.12] hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="ac-scroll-contain pb-safe flex-1 space-y-6 overflow-y-auto px-5 py-5">
            <RecommendationExplanationDrawer
              explanation={pick.recommendation_explanation}
              matchScore={pick.match_score}
              embedded
            />

            <div className="space-y-2.5 border-t border-white/[0.08] pt-5">
              <div className="text-xs font-medium text-slate-400">Tune future recommendations</div>
              <RecommendationFeedbackMenu
                animeId={pick.id}
                anilistId={pick.anilist_id}
                title={pick.title}
                currentFeedback={pick.recommendation_explanation?.user_feedback}
                currentFeedbackId={pick.recommendation_explanation?.user_feedback_id}
                onChanged={() => {
                  onRefreshAll();
                }}
              />
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-white/[0.08] pt-4">
              <button
                type="button"
                onClick={() => {
                  setWhyOpen(false);
                  onOpenDetail(pick);
                }}
                className="ac-press inline-flex min-h-[40px] items-center gap-1.5 rounded-full bg-white px-4 text-xs font-semibold text-[#060711] hover:bg-slate-200"
              >
                Open full details
              </button>
            </div>
          </div>
        </SheetModal>
      )}
    </div>
  );
}
