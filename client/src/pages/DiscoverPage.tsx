import React, { useEffect, useMemo, useRef, useState } from 'react';
import { LoadError } from '../components/LoadError';
import { AnimatePresence, m, useReducedMotion } from 'motion/react';
import {
  Play,
  SkipForward,
  Info,
  ThumbsUp,
  ThumbsDown,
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
  BarChart3,
  Clock,
  Star,
  Trophy,
  ArrowUpRight,
  Bookmark,
} from 'lucide-react';
import type { CalendarEpisodeItem, DiscoverResponse, ScoredAnime, TierKey } from '../types';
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
  loadError?: string | null;
  onRetry: () => void;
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
    <section className="space-y-3.5">
      <div className="flex items-end justify-between gap-4">
        <div className="min-w-0">
          <h2 className="font-display text-lg font-bold tracking-tight text-white sm:text-xl">
            {title}
          </h2>
          {subtitle && <p className="mt-0.5 text-xs text-slate-400">{subtitle}</p>}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {action}
          <div className="hidden items-center gap-1.5 sm:flex">
            <button
              type="button"
              onClick={() => scrollByCards(-1)}
              aria-label={`Scroll ${title} left`}
              className="ac-press flex h-8 w-8 items-center justify-center rounded-full bg-white/[0.06] text-slate-300 ring-1 ring-inset ring-white/[0.10] hover:bg-white/[0.12] hover:text-white"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => scrollByCards(1)}
              aria-label={`Scroll ${title} right`}
              className="ac-press flex h-8 w-8 items-center justify-center rounded-full bg-white/[0.06] text-slate-300 ring-1 ring-inset ring-white/[0.10] hover:bg-white/[0.12] hover:text-white"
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
  loadError,
  onRetry,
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
    // Wait for the feed, otherwise this fetches once on mount and again when the count arrives
    if (data?.counts.totalLibrary === undefined) return;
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

  const plexRail = useMemo(
    () => (data?.alternatives || []).filter((a) => Boolean(a.plex_available || a.jellyfin_available || a.emby_available)),
    [data?.alternatives]
  );
  const quickBingeRail = useMemo(
    () =>
      (data?.alternatives || []).filter(
        (a) => a.episodes_total !== null && a.episodes_total > 0 && a.episodes_total <= 13
      ),
    [data?.alternatives]
  );
  const adaptiveGrid = useMemo(() => (data?.alternatives || []).slice(0, 8), [data?.alternatives]);

  if (loading && !data) {
    return (
      <div className="pt-nav-safe mx-auto max-w-6xl px-4 sm:px-6">
        <DiscoverHeroSkeleton />
      </div>
    );
  }

  if (!data && loadError && subView === 'for_you') {
    return (
      <div className="pt-nav-safe mx-auto max-w-6xl px-4 sm:px-6">
        <LoadError what="your recommendations" detail={loadError} onRetry={onRetry} />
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

  const stats = data?.quickStats;
  const exp = pick?.recommendation_explanation;

  return (
    <div className="ac-view-enter relative">
      {/* Atmospheric Anime-Tinted Ambient Lighting */}
      {subView === 'for_you' && (
        <div
          aria-hidden="true"
          className="ac-ambient-layer pointer-events-none fixed inset-x-0 top-0 -z-10 h-[760px] overflow-hidden"
        >
          <m.div
            key={pick?.id ?? 'empty-ambient'}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.65, ease: EASE_OUT }}
            style={{
              background: `radial-gradient(ellipse 75% 58% at 62% 16%, ${ambient.primary}, transparent 68%), radial-gradient(ellipse 55% 48% at 20% 28%, ${ambient.secondary}, transparent 72%)`,
            }}
            className="h-full w-full"
          />
        </div>
      )}

      {/* Sub-View Pill Switcher (Guaranteed Zero Overlap Below Floating Nav) */}
      <div className="pt-nav-safe relative z-20 mx-auto max-w-6xl px-4 sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div
            role="tablist"
            aria-label="Discover sections"
            data-tour="discover-subtabs"
            className="ac-glass grid w-full grid-cols-4 gap-1 rounded-full border border-white/[0.11] p-1 shadow-glass sm:inline-flex sm:w-auto sm:items-center"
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
                  className={`ac-press relative isolate inline-flex min-h-[36px] min-w-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-2 text-xs font-semibold transition-colors duration-150 sm:px-4 ${
                    active ? 'text-white' : 'text-slate-400 hover:text-slate-100'
                  }`}
                >
                  {active && (
                    <m.span
                      layoutId="discover-sub-pill"
                      transition={SPRING_PILL}
                      className="absolute inset-0 z-0 rounded-full bg-violet-500/25 ring-1 ring-inset ring-violet-400/40"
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

          {isValidating && subView === 'for_you' && (
            <span className="hidden text-xs font-medium text-slate-300/90 sm:inline">Updating picks…</span>
          )}
        </div>
      </div>

      {/* ==================== PRIORITY 1 (TOP): FULL-BLEED CINEMA HERO — YOUR #1 BEST RECOMMENDATION ==================== */}
      {subView === 'for_you' && data && (
        <section
          aria-label="Top recommendation"
          data-tour="hero-recommendation"
          className="ac-under-subnav ac-hero-dark relative w-full overflow-hidden"
        >
          {pick ? (
            <div className="relative min-h-[470px] w-full sm:min-h-[600px] lg:min-h-[650px]">
              {/* Edge-to-Edge Website-Filling Artwork Layer (pulls behind FloatingNav & sub-tabs) */}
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
                      decoding="async"
                      referrerPolicy="no-referrer"
                      className="h-full w-full object-cover object-center opacity-45 sm:object-[center_22%] sm:opacity-65"
                    />
                  )}
                  {/* Seamless Cinematic Vignette Melting Into Active Surface Theme */}
                  <div className="ac-hero-scrim absolute inset-0" />
                  <div className="absolute inset-x-0 top-0 h-48 bg-gradient-to-b from-canvas/85 via-canvas/35 to-transparent" />
                  <div className="absolute inset-0 bg-gradient-to-t from-canvas via-canvas/65 to-canvas/25 sm:via-canvas/55" />
                  <div className="absolute inset-0 bg-gradient-to-r from-canvas via-canvas/[0.72] to-transparent sm:via-canvas/[0.52]" />
                  <div className="absolute inset-x-0 bottom-0 h-32 bg-gradient-to-t from-canvas to-transparent" />
                </m.div>
              </AnimatePresence>

              {/* Hero Foreground (Guaranteed Clearance Below Sub-View Bar + Swipeable on mobile) */}
              <div className="pt-hero-safe relative z-10 mx-auto flex min-h-[470px] max-w-6xl flex-col justify-end px-4 pb-7 sm:min-h-[600px] sm:flex-row sm:items-end sm:justify-between sm:gap-10 sm:px-6 sm:pb-14 lg:min-h-[650px]">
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
                  className="min-w-0 flex-1 max-w-2xl space-y-3.5 sm:space-y-4"
                >
                  {/* Clean Uncluttered Eyebrow Line (Mobile: single crisp row; Desktop: includes optional media badge) */}
                  <div className="flex flex-wrap items-center gap-2 text-xs font-semibold">
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-violet-500 px-3 py-1 text-[10.5px] font-bold uppercase tracking-wider text-white shadow-sm sm:text-[11px]">
                      <Sparkles className="h-3 w-3 sm:h-3.5 sm:w-3.5" />
                      <span className="sm:hidden">#1 Best Pick</span>
                      <span className="hidden sm:inline">Your #1 Best Recommendation</span>
                    </span>
                    <span className="rounded-full bg-white/[0.14] px-2.5 py-1 text-[11px] font-bold text-white backdrop-blur-md tabular-nums sm:px-3 sm:text-xs">
                      {pick.match_score}% Match · {pick.predicted_tier}
                    </span>
                    {exp?.confidence_label && (
                      <span className="hidden rounded-full bg-violet-500/[0.22] px-2.5 py-1 text-[11px] font-semibold text-violet-100 ring-1 ring-inset ring-violet-400/35 sm:inline-flex">
                        {exp.confidence_label}
                      </span>
                    )}
                    {(pick.plex_available || pick.jellyfin_available) && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-amber-400/20 px-2.5 py-1 text-[11px] font-semibold text-amber-200 ring-1 ring-inset ring-amber-400/35">
                        <Tv className="h-3 w-3" />
                        {pick.plex_available ? 'Plex' : 'Jellyfin'}
                      </span>
                    )}
                  </div>

                  {/* Mobile Compact Framed Poster + Title Lockup | Desktop Pure Typographic Hero */}
                  <div className="flex items-end gap-3.5 sm:block">
                    {pick.poster_url && (
                      <button
                        type="button"
                        onClick={() => onOpenDetail(pick)}
                        aria-label={`Open ${pick.title}`}
                        className="ac-press ac-squircle relative aspect-[2/3] w-[104px] shrink-0 overflow-hidden rounded-[calc(var(--radius-card)-6px)] bg-elevated shadow-[0_16px_38px_rgba(0,0,0,0.68)] ring-1 ring-white/20 sm:hidden"
                      >
                        <img
                          src={pick.poster_url}
                          alt={pick.title}
                          decoding="async"
                          referrerPolicy="no-referrer"
                          className="h-full w-full object-cover"
                        />
                      </button>
                    )}

                    <div className="min-w-0 flex-1 space-y-1.5 sm:space-y-3">
                      <h1 className="line-clamp-3 font-display text-[22px] font-extrabold leading-[1.12] tracking-tight text-white drop-shadow-[0_4px_24px_rgba(0,0,0,0.75)] sm:line-clamp-none sm:text-5xl sm:leading-[1.06] lg:text-[52px]">
                        {pick.title}
                      </h1>

                      {/* Metadata Line */}
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11.5px] font-semibold text-slate-200/90 tabular-nums sm:gap-x-2.5 sm:text-sm">
                        {metadataParts.map((part, idx) => (
                          <React.Fragment key={`${part}-${idx}`}>
                            {idx > 0 && <span className="text-white/35">·</span>}
                            <span className={part?.startsWith('★') ? 'text-amber-300' : ''}>{part}</span>
                          </React.Fragment>
                        ))}
                      </div>

                      {/* Single Concise Anchor Hint on Mobile */}
                      {exp?.resembles?.[0] && (
                        <p className="truncate text-[11.5px] font-medium text-violet-200/90 sm:hidden">
                          Because you loved <span className="font-semibold text-white">{exp.resembles[0].title}</span>
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Mobile: Clean 2-Line Reason (Zero Nested Card-in-Card Pill Soup!) */}
                  <p className="line-clamp-2 border-l-2 border-violet-400/75 pl-3 text-[12.5px] leading-relaxed text-slate-200/95 sm:hidden">
                    {exp?.narrative || exp?.why_selected || pick.why_it_fits}
                  </p>

                  {/* Desktop/Tablet: Grounded Explanation Callout with Restrained Signal Chips */}
                  <div className="hidden max-w-xl rounded-2xl border border-white/[0.14] bg-black/40 p-4 backdrop-blur-md sm:block">
                    <p className="text-sm leading-relaxed text-slate-100">
                      {exp?.narrative || exp?.why_selected || pick.why_it_fits}
                    </p>
                    {exp && (exp.resembles?.length > 0 || exp.matched_preferences?.length > 0) && (
                      <div className="mt-2.5 flex flex-wrap gap-1.5">
                        {exp.resembles.slice(0, 2).map((r) => (
                          <span
                            key={`anc-${r.id}`}
                            className="rounded-full bg-violet-500/25 px-2.5 py-0.5 text-[11px] font-medium text-violet-100 ring-1 ring-inset ring-violet-400/30"
                          >
                            Like {r.title}
                          </span>
                        ))}
                        {exp.matched_preferences.slice(0, 1).map((pref) => (
                          <span
                            key={pref}
                            className="rounded-full bg-white/[0.12] px-2.5 py-0.5 text-[11px] font-medium text-slate-200"
                          >
                            {pref}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Mobile PWA Organized Action Stack: Full-width Primary + Clean 4-Column Secondary Bar */}
                  <div className="space-y-2 pt-1 sm:hidden">
                    <button
                      type="button"
                      onClick={() => {
                        setWatchPulse(true);
                        window.setTimeout(() => setWatchPulse(false), 300);
                        onWatchNow(pick);
                      }}
                      className={`ac-press inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-full bg-white px-5 text-sm font-bold text-[#060711] shadow-[0_14px_34px_rgba(255,255,255,0.16)] hover:bg-slate-100 ${
                        watchPulse ? 'ac-pulse-confirm' : ''
                      }`}
                    >
                      <Play className="h-4 w-4 fill-current" />
                      {pick.watch_status === 'watching' ? 'Continue Watching' : 'Watch now'}
                    </button>

                    <div className="grid grid-cols-4 gap-2">
                      <button
                        type="button"
                        onClick={() => onSkip(pick)}
                        className="ac-press ac-glass inline-flex min-h-[42px] items-center justify-center gap-1 rounded-full border border-white/[0.16] px-2 text-xs font-semibold text-white"
                      >
                        <SkipForward className="h-3.5 w-3.5 shrink-0" />
                        <span>Next</span>
                      </button>

                      <button
                        type="button"
                        data-tour="hero-why-tune"
                        onClick={() => setWhyOpen(true)}
                        className="ac-press ac-glass inline-flex min-h-[42px] items-center justify-center gap-1 rounded-full border border-violet-400/30 px-2 text-xs font-semibold text-violet-200"
                      >
                        <Sparkles className="h-3.5 w-3.5 shrink-0" />
                        <span>Tune</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => onOpenDetail(pick)}
                        className="ac-press ac-glass inline-flex min-h-[42px] items-center justify-center gap-1 rounded-full border border-white/[0.14] px-2 text-xs font-semibold text-slate-200"
                      >
                        <Info className="h-3.5 w-3.5 shrink-0" />
                        <span>Info</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => onOpenDrop(pick)}
                        className="ac-press ac-glass inline-flex min-h-[42px] items-center justify-center gap-1 rounded-full border border-white/[0.14] px-2 text-xs font-semibold text-rose-200"
                      >
                        <ThumbsDown className="h-3.5 w-3.5 shrink-0" />
                        <span>Drop</span>
                      </button>
                    </div>
                  </div>

                  {/* Desktop/Tablet Action Row */}
                  <div className="hidden flex-wrap items-center gap-2.5 pt-1.5 sm:flex">
                    <button
                      type="button"
                      onClick={() => {
                        setWatchPulse(true);
                        window.setTimeout(() => setWatchPulse(false), 300);
                        onWatchNow(pick);
                      }}
                      className={`ac-press inline-flex min-h-[48px] items-center justify-center gap-2 rounded-full bg-white px-7 text-sm font-bold text-[#060711] shadow-[0_14px_34px_rgba(255,255,255,0.16)] hover:bg-slate-100 ${
                        watchPulse ? 'ac-pulse-confirm' : ''
                      }`}
                    >
                      <Play className="h-4 w-4 fill-current" />
                      {pick.watch_status === 'watching' ? 'Continue' : 'Watch now'}
                    </button>

                    <button
                      type="button"
                      onClick={() => onSkip(pick)}
                      className="ac-press ac-glass inline-flex min-h-[48px] items-center justify-center gap-2 rounded-full border border-white/[0.18] px-5 text-sm font-semibold text-white hover:bg-white/[0.14]"
                    >
                      <SkipForward className="h-4 w-4" />
                      Next
                    </button>

                    <button
                      type="button"
                      data-tour="hero-why-tune"
                      onClick={() => setWhyOpen(true)}
                      className="ac-press ac-glass inline-flex min-h-[48px] items-center justify-center gap-1.5 rounded-full border border-white/[0.16] px-4 text-sm font-semibold text-violet-200 hover:bg-white/[0.14] hover:text-white"
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                      <span>Why &amp; Tune</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => onOpenDetail(pick)}
                      aria-label={`Details for ${pick.title}`}
                      title="Full details"
                      className="ac-press ac-glass inline-flex h-[48px] w-[48px] items-center justify-center rounded-full border border-white/[0.15] text-slate-200 hover:bg-white/[0.14] hover:text-white"
                    >
                      <Info className="h-4 w-4" />
                    </button>

                    <button
                      type="button"
                      onClick={() => onOpenDrop(pick)}
                      aria-label={`Drop ${pick.title}`}
                      title="Drop & teach engine (D)"
                      className="ac-press ac-glass inline-flex h-[48px] w-[48px] items-center justify-center rounded-full border border-white/[0.14] text-slate-200 hover:border-rose-400/45 hover:bg-rose-500/25 hover:text-rose-200"
                    >
                      <ThumbsDown className="h-4 w-4" />
                    </button>
                  </div>
                </m.div>

                {/* Desktop/Tablet Prominent Featured Poster Anchoring the Hero Focal Plane */}
                {pick.poster_url && (
                  <button
                    type="button"
                    onClick={() => onOpenDetail(pick)}
                    aria-label={`Open full details for ${pick.title}`}
                    className="ac-press ac-squircle group/poster relative hidden aspect-[2/3] shrink-0 overflow-hidden rounded-2xl bg-[#0D1022] shadow-[0_28px_72px_rgba(0,0,0,0.75)] ring-1 ring-white/25 transition-transform duration-200 hover:scale-[1.025] sm:block sm:w-44 md:w-56 lg:w-64 xl:w-[276px]"
                  >
                    <img
                      src={pick.poster_url}
                      alt={pick.title}
                      decoding="async"
                      referrerPolicy="no-referrer"
                      className="h-full w-full object-cover transition-transform duration-300 group-hover/poster:scale-[1.03]"
                    />
                    <span className="pointer-events-none absolute right-3 top-3 rounded-full bg-[#060711]/90 px-2.5 py-0.5 text-xs font-extrabold text-white shadow-md ring-1 ring-inset ring-white/20 tabular-nums">
                      {pick.match_score}%
                    </span>
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="pt-hero-safe mx-auto max-w-6xl px-4 pb-6 sm:px-6">
              <div className="ac-surface-card p-8 text-center sm:p-12">
                <Sparkles className="mx-auto h-9 w-9 text-violet-400/80" />
                <h1 className="mt-4 font-display text-2xl font-bold text-white">
                  Your watchable queue is clear
                </h1>
                <p className="mx-auto mt-2 max-w-md text-sm text-slate-400">
                  Add new shows from AniList, reset skipped picks, or adjust your Genre &amp; Dub filters.
                </p>
                <div className="mt-6 flex flex-wrap items-center justify-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => onNavigate('add')}
                    className="ac-press inline-flex min-h-[44px] items-center rounded-full bg-violet-500 px-6 text-xs font-bold text-white hover:bg-violet-400"
                  >
                    Add New Anime
                  </button>
                  {hasSkipped && (
                    <button
                      type="button"
                      onClick={onResetSkips}
                      className="ac-press inline-flex min-h-[44px] items-center gap-1.5 rounded-full bg-white/[0.08] px-5 text-xs font-semibold text-white ring-1 ring-inset ring-white/[0.12] hover:bg-white/[0.14]"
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

      {/* Main Content Container */}
      <div
        className={`mx-auto max-w-6xl space-y-8 px-4 pb-28 sm:space-y-10 sm:px-6 sm:pb-20 ${
          subView === 'for_you' ? 'pt-2 sm:pt-4' : 'pt-5'
        }`}
      >
        {/* Active Filter Chips */}
        {subView === 'for_you' && (activeGenreLabel || activeMoodLabel || hasSkipped) && (
          <div className="flex flex-wrap items-center gap-2 text-xs">
            {(activeGenreLabel || activeMoodLabel) && (
              <button
                type="button"
                onClick={onOpenFilters}
                className="ac-press inline-flex min-h-[34px] items-center gap-1.5 rounded-full bg-violet-500/[0.18] px-3.5 font-semibold text-violet-200 ring-1 ring-inset ring-violet-400/35 hover:bg-violet-500/[0.28]"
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
                className="ac-press inline-flex min-h-[34px] items-center gap-1.5 rounded-full bg-white/[0.06] px-3.5 font-medium text-slate-300 ring-1 ring-inset ring-white/[0.10] hover:bg-white/[0.12] hover:text-white"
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

        {/* ==================== FOR YOU HOME SECTIONS BELOW FULL-BLEED HERO ==================== */}
        {subView === 'for_you' && data && (
          <div className="space-y-9 sm:space-y-11">
            {/* Slim Contextual Airing Banner */}
            {airingBanners.length > 0 && (
              <div className="ac-glass flex flex-wrap items-center justify-between gap-3 rounded-3xl border border-violet-500/30 px-4 py-3 text-xs shadow-glass">
                <div className="flex min-w-0 items-center gap-2.5 text-violet-100">
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-violet-500/25 text-violet-300">
                    <Bell className="h-3.5 w-3.5" />
                  </span>
                  <span className="truncate">
                    <strong>Now Airing:</strong> {airingBanners[0].title}
                    {airingBanners[0].next_airing_episode
                      ? ` · Ep ${airingBanners[0].next_airing_episode}`
                      : ''}
                  </span>
                </div>
                <div className="flex shrink-0 items-center gap-2">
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
              <div className="ac-glass flex flex-wrap items-center justify-between gap-3 rounded-3xl border border-amber-400/25 px-5 py-3.5">
                <div className="min-w-0">
                  <p className="text-xs font-bold text-white">
                    How&apos;s <span className="text-amber-300">{pick.title}</span> after Episode{' '}
                    {pick.episodes_watched}?
                  </p>
                  <p className="text-[11px] text-slate-300">
                    Quick check-in: keep it prioritized or push it lower in your queue.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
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
              <div className="rounded-2xl border border-rose-500/30 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-200">
                {feedbackError}
              </div>
            )}

            {/* ==================== PRIORITY 2: CONTINUE WATCHING ==================== */}
            {data.continueWatching && data.continueWatching.length > 0 && (
              <HorizontalRail
                title="Continue Watching"
                subtitle="Jump straight back into your active series"
                action={
                  <button
                    type="button"
                    onClick={() => onNavigate('watchlist')}
                    className="ac-press inline-flex min-h-[34px] items-center gap-1 rounded-full bg-white/[0.06] px-3.5 text-xs font-semibold text-violet-200 ring-1 ring-inset ring-white/[0.09] hover:bg-white/[0.12]"
                  >
                    Watchlist
                    <ArrowUpRight className="h-3.5 w-3.5" />
                  </button>
                }
              >
                {data.continueWatching.map((cw) => {
                  const pct = cw.episodes_total
                    ? Math.min(100, Math.round((cw.episodes_watched / cw.episodes_total) * 100))
                    : 18;
                  const logged = justLoggedId === cw.id;
                  return (
                    <div
                      key={cw.id}
                      className="ac-surface-card group relative flex w-[280px] shrink-0 snap-start items-center gap-3.5 p-3 transition-[border-color,transform] duration-150 hover:border-violet-400/35 sm:w-[324px]"
                    >
                      <button
                        type="button"
                        onClick={() => onOpenDetail(cw)}
                        className="ac-press ac-squircle relative aspect-[2/3] w-[74px] shrink-0 overflow-hidden rounded-[calc(var(--radius-card)-10px)] bg-elevated ring-1 ring-white/15 sm:w-[78px]"
                      >
                        {cw.poster_url && (
                          <img
                            src={cw.poster_url}
                            alt={cw.title}
                            loading="lazy"
                            decoding="async"
                            referrerPolicy="no-referrer"
                            className="h-full w-full object-cover"
                          />
                        )}
                      </button>

                      <div className="min-w-0 flex-1 space-y-2">
                        <button
                          type="button"
                          onClick={() => onOpenDetail(cw)}
                          className="line-clamp-1 text-left font-display text-[13.5px] font-bold text-white hover:text-violet-300"
                        >
                          {cw.title}
                        </button>
                        <div className="flex items-center justify-between text-[11px] text-slate-400 tabular-nums">
                          <span>
                            <MoonPhase pct={pct} />Ep {cw.episodes_watched}/{cw.episodes_total || '?'}
                          </span>
                          <span className="font-semibold text-violet-300">{cw.match_score}% match</span>
                        </div>
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/[0.09]">
                          <div
                            className="h-full rounded-full bg-gradient-to-r from-violet-500 to-violet-300 transition-[width] duration-300"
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
                            className={`ac-press inline-flex min-h-[34px] items-center gap-1 rounded-full bg-violet-500 px-3.5 text-[11px] font-bold text-white shadow-sm hover:bg-violet-400 disabled:opacity-50 ${
                              logged ? 'ac-pulse-confirm' : ''
                            }`}
                          >
                            <IconCrossfade iconKey={logged ? 'ok' : 'plus'}>
                              {logged ? <Check className="h-3 w-3" /> : <Plus className="h-3 w-3" />}
                            </IconCrossfade>
                            Ep {(cw.episodes_watched || 0) + 1}
                          </button>
                          <button
                            type="button"
                            onClick={() => onOpenDetail(cw)}
                            className="ac-press inline-flex min-h-[34px] items-center rounded-full bg-white/[0.07] px-3 text-[11px] font-semibold text-slate-200 ring-1 ring-inset ring-white/[0.08] hover:bg-white/[0.13] hover:text-white"
                          >
                            Details
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </HorizontalRail>
            )}

            {/* ==================== PRIORITY 3: ANIME STATISTICS STRIP ==================== */}
            {stats && (
              <section aria-label="Your anime statistics" className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <BarChart3 className="h-4 w-4 text-violet-400" />
                    <h2 className="font-display text-sm font-bold uppercase tracking-wider text-slate-300">
                      Your Anime Snapshot
                    </h2>
                  </div>
                  <button
                    type="button"
                    onClick={() => onNavigate('insights')}
                    className="ac-press inline-flex items-center gap-1 rounded-full bg-white/[0.05] px-3 py-1 text-xs font-semibold text-violet-300 ring-1 ring-inset ring-white/[0.08] hover:bg-white/[0.10]"
                  >
                    Full Insights
                    <ArrowUpRight className="h-3.5 w-3.5" />
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <button
                    type="button"
                    onClick={() => onNavigate('watchlist')}
                    className="ac-surface-card ac-press flex min-w-0 flex-col justify-between p-4 text-left hover:border-violet-400/35"
                  >
                    <div className="flex items-center justify-between text-xs text-slate-400">
                      <span>Library</span>
                      <Bookmark className="h-3.5 w-3.5 text-violet-400" />
                    </div>
                    <div className="mt-2 font-display text-2xl font-extrabold text-white tabular-nums">
                      {stats.completed}
                      <span className="ml-1.5 text-xs font-medium text-slate-400">completed</span>
                    </div>
                    <div className="mt-1 truncate text-[11px] text-slate-400 tabular-nums">
                      {stats.watching} watching · {stats.totalLibrary} total
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => onNavigate('insights')}
                    className="ac-surface-card ac-press flex min-w-0 flex-col justify-between p-4 text-left hover:border-violet-400/35"
                  >
                    <div className="flex items-center justify-between text-xs text-slate-400">
                      <span>Watch Time</span>
                      <Clock className="h-3.5 w-3.5 text-sky-400" />
                    </div>
                    <div className="mt-2 font-display text-2xl font-extrabold text-white tabular-nums">
                      {stats.watchHours}
                      <span className="ml-1 text-xs font-medium text-slate-400">hrs</span>
                    </div>
                    <div className="mt-1 truncate text-[11px] text-slate-400 tabular-nums">
                      {stats.episodesWatched.toLocaleString()} episodes watched
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => onNavigate('insights')}
                    className="ac-surface-card ac-press flex min-w-0 flex-col justify-between p-4 text-left hover:border-violet-400/35"
                  >
                    <div className="flex items-center justify-between text-xs text-slate-400">
                      <span>Mean Score</span>
                      <Star className="h-3.5 w-3.5 text-amber-400" />
                    </div>
                    <div className="mt-2 font-display text-2xl font-extrabold text-white tabular-nums">
                      {stats.avgRating !== null ? stats.avgRating : '—'}
                      <span className="ml-1 text-xs font-medium text-slate-400">/ 10</span>
                    </div>
                    <div className="mt-1 truncate text-[11px] text-slate-400 tabular-nums">
                      {stats.wishlist} planned · {stats.dropped} dropped
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => onNavigate('tiers')}
                    className="ac-surface-card ac-press flex min-w-0 flex-col justify-between p-4 text-left hover:border-violet-400/35"
                  >
                    <div className="flex items-center justify-between text-xs text-slate-400">
                      <span>Tier Anchors</span>
                      <Trophy className="h-3.5 w-3.5 text-emerald-400" />
                    </div>
                    <div className="mt-2 font-display text-2xl font-extrabold text-white tabular-nums">
                      {stats.rankedCount}
                      <span className="ml-1.5 text-xs font-medium text-slate-400">ranked</span>
                    </div>
                    <div className="mt-1 truncate text-[11px] text-violet-300 tabular-nums">
                      {stats.sTierCount} S-Tier favorites
                    </div>
                  </button>
                </div>
              </section>
            )}

            {/* Local Natural-Language & Mood Discovery */}
            <NaturalDiscoveryBar onOpenDetail={onOpenDetail} />

            {/* HORIZONTAL CAROUSEL 1: UP NEXT FOR YOU */}
            {data.alternatives.length > 0 && (
              <HorizontalRail
                title="Up Next for You"
                subtitle={`Matched to your ${data.tierSummary.counts.S} S-Tier & ${data.tierSummary.counts['A+']} A+ anchors`}
                action={
                  <button
                    type="button"
                    onClick={() => onNavigate('watchlist')}
                    className="ac-press inline-flex min-h-[34px] items-center rounded-full bg-white/[0.06] px-3.5 text-xs font-semibold text-violet-200 ring-1 ring-inset ring-white/[0.08] hover:bg-white/[0.12]"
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
                    className="w-[152px] shrink-0 snap-start sm:w-[178px] lg:w-[196px]"
                  />
                ))}
              </HorizontalRail>
            )}

            {/* HORIZONTAL CAROUSEL 2: READY ON MEDIA SERVER */}
            {plexRail.length >= 2 && (
              <HorizontalRail
                title="Ready on Media Server"
                subtitle="Instant playback from your Plex, Jellyfin, or Emby server"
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
                    className="w-[152px] shrink-0 snap-start sm:w-[178px] lg:w-[196px]"
                  />
                ))}
              </HorizontalRail>
            )}

            {/* HORIZONTAL CAROUSEL 3: ONE-SEASON BINGES */}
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
                    className="w-[152px] shrink-0 snap-start sm:w-[178px] lg:w-[196px]"
                  />
                ))}
              </HorizontalRail>
            )}

            {/* ADAPTIVE PERSONALIZED POSTER GRID */}
            {adaptiveGrid.length >= 4 && (
              <section className="space-y-4">
                <div className="flex items-end justify-between gap-4">
                  <div>
                    <h2 className="font-display text-lg font-bold tracking-tight text-white sm:text-xl">
                      Personalized Feed
                    </h2>
                    <p className="mt-0.5 text-xs text-slate-400">
                      Ranked live by your ratings, personal notes, and tier anchors
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onChangeSubView('discover_new')}
                    className="ac-press inline-flex min-h-[34px] items-center gap-1 rounded-full bg-violet-500/[0.18] px-3.5 text-xs font-semibold text-violet-200 ring-1 ring-inset ring-violet-400/35 hover:bg-violet-500/[0.28]"
                  >
                    Explore New
                    <ArrowUpRight className="h-3.5 w-3.5" />
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-3 md:grid-cols-4 lg:gap-4">
                  {adaptiveGrid.map((anime, idx) => (
                    <PosterCard
                      key={`grid-${anime.id}`}
                      anime={anime}
                      index={idx}
                      onOpenDetail={onOpenDetail}
                      onWatchNow={onWatchNow}
                      onQuickIncrementEp={onQuickIncrementEp}
                      onQuickMoveTier={onQuickMoveTier}
                      onSkip={onSkip}
                      onOpenDrop={onOpenDrop}
                    />
                  ))}
                </div>
              </section>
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
              <div className="text-xs font-semibold text-violet-300">Recommendation breakdown</div>
              <h2 className="truncate font-display text-lg font-bold text-white">{pick.title}</h2>
            </div>
            <button
              type="button"
              onClick={() => setWhyOpen(false)}
              aria-label="Close explanation"
              className="ac-press flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/[0.07] text-slate-300 hover:bg-white/[0.14] hover:text-white"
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
              <div className="text-xs font-semibold text-slate-400">Tune future recommendations</div>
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
                className="ac-press inline-flex min-h-[40px] items-center gap-1.5 rounded-full bg-violet-500 px-5 text-xs font-bold text-white hover:bg-violet-400"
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
