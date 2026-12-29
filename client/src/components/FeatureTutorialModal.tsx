import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Sparkles,
  Bookmark,
  Trophy,
  BarChart3,
  Server,
  Users,
  Search,
  SlidersHorizontal,
  Plus,
  LayoutGrid,
  UserCircle2,
  Compass,
  ChevronLeft,
  ChevronRight,
  Check,
  X,
} from 'lucide-react';
import type { NavTab } from './FloatingNav';
import type { DiscoverSubView } from '../pages/DiscoverPage';

interface TourStep {
  id: string;
  chapter: string;
  title: string;
  description: string;
  tip: string;
  icon: React.ComponentType<{ className?: string }>;
  tab: NavTab;
  discoverSubView?: DiscoverSubView;
  selector: string;
  fallbackSelector?: string;
  padding?: number;
  radius?: number;
}

const TOUR_STEPS: TourStep[] = [
  {
    id: 'discover-nav',
    chapter: 'Navigation',
    title: 'Discover — Your Cinema Home',
    description:
      'Start here anytime. Moonlit blends your #1 recommendation, Continue Watching, and library stats into one cinematic home screen.',
    tip: 'Use the floating bar (or bottom dock on phone) to jump between core tabs instantly.',
    icon: Sparkles,
    tab: 'discover',
    discoverSubView: 'for_you',
    selector: '[data-tour="nav-discover"]',
    padding: 6,
    radius: 999,
  },
  {
    id: 'discover-subtabs',
    chapter: 'Discover',
    title: 'For You · New · Seasonal · Calendar',
    description:
      'Switch views right here: For You ranks your queue, Discover New pulls weekly AniList picks, Seasonal tracks airing charts with Sonarr status, and Calendar gives you an .ics schedule.',
    tip: 'Every sub-view stays anchored in the exact same spot so switching never jumps.',
    icon: Compass,
    tab: 'discover',
    discoverSubView: 'for_you',
    selector: '[data-tour="discover-subtabs"]',
    padding: 6,
    radius: 999,
  },
  {
    id: 'hero-banner',
    chapter: '#1 Pick',
    title: 'Your #1 Best Recommendation',
    description:
      'Your highest-confidence match fills the top banner with match %, predicted tier, Plex/Jellyfin readiness, and grounded taste reasons. Tap Watch Now or Next to cycle.',
    tip: 'On phones, you can swipe right on the hero copy to start watching or swipe left to skip.',
    icon: Sparkles,
    tab: 'discover',
    discoverSubView: 'for_you',
    selector: '[data-tour="hero-recommendation"]',
    padding: 4,
    radius: 22,
  },
  {
    id: 'hero-why-tune',
    chapter: 'Explainable AI',
    title: 'Why & Tune Breakdown',
    description:
      'Tap "Why & Tune" to inspect exactly which preferences, S-Tier anchors, and written notes drove this pick — and give feedback (Excellent, Not My Taste, Hide) that updates future picks.',
    tip: 'All taste embeddings and note analysis run 100% locally on your server.',
    icon: Sparkles,
    tab: 'discover',
    discoverSubView: 'for_you',
    selector: '[data-tour="hero-why-tune"]',
    fallbackSelector: '[data-tour="hero-recommendation"]',
    padding: 6,
    radius: 999,
  },
  {
    id: 'nav-search',
    chapter: 'Power Tool',
    title: 'Spotlight Search (Ctrl+K / ⌘K)',
    description:
      'Jump to any anime in your library, switch pages, toggle English Dub filters, or trigger a Plex/Jellyfin sync from anywhere in under a second.',
    tip: 'Press Ctrl+K (or ⌘K on Mac, or `/` on keyboard) anytime to open it.',
    icon: Search,
    tab: 'discover',
    discoverSubView: 'for_you',
    selector: '[data-tour="nav-search"]',
    padding: 6,
    radius: 999,
  },
  {
    id: 'nav-filters',
    chapter: 'Filtering',
    title: 'Genre, Mood & Dub Filters',
    description:
      'Open the slide-down filter drawer to focus recommendations by Mood (Cozy, Emotional, Short Binge), Genre profile, or your English Dub dealbreaker rule.',
    tip: 'Active filters show a live badge count right on this button.',
    icon: SlidersHorizontal,
    tab: 'discover',
    discoverSubView: 'for_you',
    selector: '[data-tour="nav-filters"]',
    padding: 6,
    radius: 999,
  },
  {
    id: 'nav-add',
    chapter: 'Pre-Screen',
    title: 'Add & Pre-Screen from AniList',
    description:
      'Search any anime on AniList to inspect its English dub cast, Taste Fit bars, and predicted tier BEFORE adding it to your library or placing it straight into a tier.',
    tip: 'Great for checking if a show matches your taste before committing.',
    icon: Plus,
    tab: 'discover',
    discoverSubView: 'for_you',
    selector: '[data-tour="nav-add"]',
    padding: 6,
    radius: 999,
  },
  {
    id: 'watchlist-page',
    chapter: 'Watchlist',
    title: 'Status Lists, Smart Lists & Live Plex Sync',
    description:
      'Filter across All, Watching, Completed, Planned, Paused, and Dropped, build auto-filtering Smart Lists, bulk-edit multiple shows, and sync exact watched episodes live with Plex.',
    tip: 'Click any poster to open Anime Info for inline episode ratings, personal notes, and weighted sub-ratings.',
    icon: Bookmark,
    tab: 'watchlist',
    selector: '[data-tour="watchlist-segments"]',
    fallbackSelector: '[data-tour="nav-watchlist"]',
    padding: 8,
    radius: 22,
  },
  {
    id: 'tiers-page',
    chapter: 'Tier Lists',
    title: 'Tier Lists — Your Core Taste Blueprint',
    description:
      'Drag posters across S, A+, A, B, C, and DROP (or hold-and-drag / tap-to-place on phone). Run "Settle Ties" head-to-head duels and export a 2x Retina PNG or AI Taste summary.',
    tip: 'Placing just 5–10 favorites in S and A+ dramatically sharpens Discover rankings.',
    icon: Trophy,
    tab: 'tiers',
    selector: '[data-tour="tiers-toolbar"]',
    fallbackSelector: '[data-tour="nav-tiers"]',
    padding: 8,
    radius: 22,
  },
  {
    id: 'insights-page',
    chapter: 'Insights',
    title: 'Analytics, 365-Day Activity & Compare',
    description:
      'Switch between Analytics (365-day heatmap, watch streaks, annual completion goals, observations) and side-by-side Anime Compare right here.',
    tip: 'On mobile, swipe left on the 365-day heatmap to scroll back into earlier months.',
    icon: BarChart3,
    tab: 'insights',
    selector: '[data-tour="insights-tabs"]',
    fallbackSelector: '[data-tour="nav-insights"]',
    padding: 8,
    radius: 999,
  },
  {
    id: 'hub-button',
    chapter: 'Workspaces Hub',
    title: 'Hub — Media Center, Friends & Tutorial',
    description:
      'Open the Hub menu anytime to jump to Media Center (Plex/Jellyfin/Sonarr/Radarr), Friends & Shared Lists, or replay this interactive walkthrough.',
    tip: 'On phones, tap Hub on the right end of the bottom dock.',
    icon: LayoutGrid,
    tab: 'insights',
    selector: '[data-tour="nav-hub"]',
    padding: 6,
    radius: 999,
  },
  {
    id: 'media-page',
    chapter: 'Media Center',
    title: 'Plex, Jellyfin, Emby, Sonarr & Radarr',
    description:
      'Manage your entire self-hosted anime stack across 9 focused tabs: idempotent watch-history sync, 10-state episode availability, interactive release search, and live download queues.',
    tip: 'Configure multiple server instances and fansub/HDR preferences under Settings.',
    icon: Server,
    tab: 'media',
    selector: '[data-tour="media-tabs"]',
    fallbackSelector: '[data-tour="nav-hub"]',
    padding: 8,
    radius: 999,
  },
  {
    id: 'social-page',
    chapter: 'Friends & Profile',
    title: 'Opt-In Profiles, Friend Preview & Shared Lists',
    description:
      'Connect with friends to compare taste compatibility, collaborate on shared watchlists, and customize your profile card (or export it as a shareable PNG) in My Profile.',
    tip: 'Profiles stay Private by default and your personal notes are never shared.',
    icon: Users,
    tab: 'social',
    selector: '[data-tour="social-tabs"]',
    fallbackSelector: '[data-tour="nav-hub"]',
    padding: 8,
    radius: 999,
  },
  {
    id: 'account-page',
    chapter: 'Customize',
    title: 'Profile Studio, Appearance, Local AI & Imports',
    description:
      'Style your Profile card, auto-optimize photos up to 25 MB, customize 6 themes + glass/corner/density controls in Appearance, connect local Ollama AI, or migrate from AniList/MAL.',
    tip: 'You can replay this interactive walkthrough anytime from Hub → Feature Tutorial or Account → General.',
    icon: UserCircle2,
    tab: 'account',
    selector: '[data-tour="account-nav"]',
    fallbackSelector: '[data-tour="nav-account"]',
    padding: 8,
    radius: 22,
  },
];

interface TargetRect {
  top: number;
  left: number;
  width: number;
  height: number;
  radius: number;
}

function findVisibleElement(selector: string): HTMLElement | null {
  const nodes = document.querySelectorAll<HTMLElement>(selector);
  for (let i = 0; i < nodes.length; i += 1) {
    const el = nodes[i];
    const r = el.getBoundingClientRect();
    if (r.width > 0 && r.height > 0) {
      const style = window.getComputedStyle(el);
      if (style.visibility !== 'hidden' && style.display !== 'none' && Number(style.opacity || '1') > 0) {
        return el;
      }
    }
  }
  return null;
}

function isFixedAncestor(el: HTMLElement): boolean {
  let cur: HTMLElement | null = el;
  while (cur && cur !== document.body) {
    if (window.getComputedStyle(cur).position === 'fixed') return true;
    cur = cur.parentElement;
  }
  return false;
}

interface Props {
  open: boolean;
  activeTab?: NavTab;
  onClose: () => void;
  onComplete: () => void;
  onNavigate: (tab: NavTab) => void;
  onChangeDiscoverSubView?: (sv: DiscoverSubView) => void;
}

export function FeatureTutorialModal({
  open,
  activeTab,
  onClose,
  onComplete,
  onNavigate,
  onChangeDiscoverSubView,
}: Props) {
  const [stepIndex, setStepIndex] = useState(0);
  const [rect, setRect] = useState<TargetRect | null>(null);
  const [vp, setVp] = useState(() => ({
    w: typeof window !== 'undefined' ? window.innerWidth : 1280,
    h: typeof window !== 'undefined' ? window.innerHeight : 800,
  }));
  const cardRef = useRef<HTMLDivElement | null>(null);
  const [cardHeight, setCardHeight] = useState(258);
  const scrolledStepRef = useRef<string | null>(null);

  const step = TOUR_STEPS[stepIndex] || TOUR_STEPS[0];
  const isFirst = stepIndex === 0;
  const isLast = stepIndex === TOUR_STEPS.length - 1;
  const pct = Math.round(((stepIndex + 1) / TOUR_STEPS.length) * 100);
  const Icon = step.icon;

  // Reset to step 0 when opened
  useEffect(() => {
    if (!open) {
      scrolledStepRef.current = null;
      setRect(null);
      return;
    }
    setStepIndex(0);
  }, [open]);

  // Navigate to the step's route/sub-view automatically
  useEffect(() => {
    if (!open) return;
    if (step.tab !== activeTab) {
      onNavigate(step.tab);
    }
    if (step.tab === 'discover' && step.discoverSubView && onChangeDiscoverSubView) {
      onChangeDiscoverSubView(step.discoverSubView);
    }
  }, [open, step.id, step.tab, step.discoverSubView, activeTab, onNavigate, onChangeDiscoverSubView]);

  const measureTarget = useCallback(
    (allowScroll = false): boolean => {
      if (!open || typeof window === 'undefined') return false;
      const w = window.innerWidth;
      const h = window.innerHeight;
      setVp((prev) => (prev.w === w && prev.h === h ? prev : { w, h }));

      const el =
        findVisibleElement(step.selector) ||
        (step.fallbackSelector ? findVisibleElement(step.fallbackSelector) : null);

      if (!el) {
        setRect(null);
        return false;
      }

      let raw = el.getBoundingClientRect();
      const isHero = raw.height > h * 0.62;

      // Instant scroll-into-view once per step avoids 500ms of smooth-scroll re-layout lag
      if (allowScroll && scrolledStepRef.current !== step.id) {
        scrolledStepRef.current = step.id;
        if (!isHero && !isFixedAncestor(el) && (raw.top < 74 || raw.bottom > h - 108)) {
          el.scrollIntoView({ behavior: 'auto', block: 'center', inline: 'nearest' });
          raw = el.getBoundingClientRect();
        }
      }

      const pad = step.padding ?? 6;
      const clampedTop = Math.round(Math.max(8, raw.top - pad));
      const maxSpotBottom = isHero ? Math.min(h - 270, raw.bottom + pad) : Math.min(h - 8, raw.bottom + pad);
      const clampedHeight = Math.round(Math.max(36, Math.min(raw.height + pad * 2, maxSpotBottom - clampedTop)));
      const clampedLeft = Math.round(Math.max(8, raw.left - pad));
      const clampedWidth = Math.round(Math.max(36, Math.min(raw.width + pad * 2, w - clampedLeft - 8)));
      const radius = Math.round(Math.min(step.radius ?? 20, clampedHeight / 2, clampedWidth / 2));

      setRect((prev) => {
        if (
          prev &&
          prev.top === clampedTop &&
          prev.left === clampedLeft &&
          prev.width === clampedWidth &&
          prev.height === clampedHeight &&
          prev.radius === radius
        ) {
          return prev;
        }
        return {
          top: clampedTop,
          left: clampedLeft,
          width: clampedWidth,
          height: clampedHeight,
          radius,
        };
      });
      return true;
    },
    [open, step]
  );

  // Lightweight bounded measurement (zero document.body MutationObserver, zero continuous interval/scroll spam)
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const timers: number[] = [];
    let rafId: number | null = null;

    const run = () => {
      if (cancelled) return;
      const found = measureTarget(true);
      if (found) return;
      // Bounded quick retries while a lazy route chunk finishes mounting
      for (const delay of [50, 120, 240, 420, 700]) {
        const id = window.setTimeout(() => {
          if (cancelled) return;
          if (measureTarget(true)) {
            timers.forEach((t) => window.clearTimeout(t));
          }
        }, delay);
        timers.push(id);
      }
    };

    rafId = window.requestAnimationFrame(run);

    const onResize = () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      rafId = window.requestAnimationFrame(() => measureTarget(false));
    };
    window.addEventListener('resize', onResize, { passive: true });

    return () => {
      cancelled = true;
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      timers.forEach((t) => window.clearTimeout(t));
      window.removeEventListener('resize', onResize);
    };
  }, [open, step.id, activeTab, measureTarget]);

  // Keep popover height synced for anti-clipping placement without churn
  useLayoutEffect(() => {
    if (!open || !cardRef.current) return;
    const h = Math.round(cardRef.current.getBoundingClientRect().height);
    if (h > 0 && Math.abs(h - cardHeight) > 4) {
      setCardHeight(h);
    }
  }, [open, stepIndex, vp.w, cardHeight]);

  // Keyboard navigation
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowRight' || e.key === 'Enter') {
        e.preventDefault();
        if (stepIndex >= TOUR_STEPS.length - 1) {
          onComplete();
          onNavigate('discover');
        } else {
          setStepIndex((i) => Math.min(TOUR_STEPS.length - 1, i + 1));
        }
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        setStepIndex((i) => Math.max(0, i - 1));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, stepIndex, onClose, onComplete, onNavigate]);

  if (!open || typeof document === 'undefined') return null;

  const isNarrow = vp.w < 640;
  const cardW = isNarrow ? Math.min(vp.w - 24, 400) : 388;
  const gap = 14;
  const safeTop = 14;
  const safeBottom = isNarrow ? 88 : 18;

  let cardLeft = Math.round((vp.w - cardW) / 2);
  let cardTop = Math.round(Math.max(safeTop, (vp.h - cardHeight) / 2));
  let placement: 'below' | 'above' | 'center' = 'center';

  if (rect) {
    const spaceBelow = vp.h - safeBottom - (rect.top + rect.height);
    const spaceAbove = rect.top - safeTop;
    const targetCenterX = rect.left + rect.width / 2;

    if (!isNarrow) {
      cardLeft = Math.round(Math.max(16, Math.min(targetCenterX - cardW / 2, vp.w - cardW - 16)));
    }

    if (spaceBelow >= cardHeight + gap) {
      cardTop = Math.round(rect.top + rect.height + gap);
      placement = 'below';
    } else if (spaceAbove >= cardHeight + gap) {
      cardTop = Math.round(rect.top - cardHeight - gap);
      placement = 'above';
    } else if (spaceBelow >= spaceAbove) {
      cardTop = Math.round(Math.max(safeTop, Math.min(vp.h - safeBottom - cardHeight, rect.top + rect.height + gap)));
      placement = 'below';
    } else {
      cardTop = Math.round(Math.max(safeTop, rect.top - cardHeight - gap));
      placement = 'above';
    }
  }

  const arrowLeft = rect
    ? Math.round(Math.max(26, Math.min(cardW - 26, rect.left + rect.width / 2 - cardLeft)))
    : Math.round(cardW / 2);

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Interactive Tutorial Step ${stepIndex + 1} of ${TOUR_STEPS.length}: ${step.title}`}
      className="fixed inset-0 z-[95] select-none"
    >
      {/* Ultra-lightweight 4-quadrant scrim (zero SVG mask CPU rasterization, zero blur) */}
      {rect ? (
        <>
          <div
            aria-hidden="true"
            onClick={onClose}
            style={{ top: 0, left: 0, right: 0, height: `${Math.max(0, rect.top)}px` }}
            className="fixed bg-[#050712]/75"
          />
          <div
            aria-hidden="true"
            onClick={onClose}
            style={{
              top: `${rect.top + rect.height}px`,
              left: 0,
              right: 0,
              bottom: 0,
            }}
            className="fixed bg-[#050712]/75"
          />
          <div
            aria-hidden="true"
            onClick={onClose}
            style={{
              top: `${rect.top}px`,
              left: 0,
              width: `${Math.max(0, rect.left)}px`,
              height: `${rect.height}px`,
            }}
            className="fixed bg-[#050712]/75"
          />
          <div
            aria-hidden="true"
            onClick={onClose}
            style={{
              top: `${rect.top}px`,
              left: `${rect.left + rect.width}px`,
              right: 0,
              height: `${rect.height}px`,
            }}
            className="fixed bg-[#050712]/75"
          />
        </>
      ) : (
        <div
          aria-hidden="true"
          onClick={onClose}
          className="fixed inset-0 bg-[#050712]/75"
        />
      )}

      {/* Crisp Zero-Lag Spotlight Frame Around Highlighted UI Element */}
      {rect && (
        <div
          aria-hidden="true"
          style={{
            transform: `translate3d(${rect.left}px, ${rect.top}px, 0)`,
            width: `${rect.width}px`,
            height: `${rect.height}px`,
            borderRadius: `${rect.radius}px`,
          }}
          className="pointer-events-none fixed left-0 top-0 border-2 border-violet-400"
        />
      )}

      {/* Solid Matte Tour Popover Card — GPU Transform-Only Glide */}
      <div
        ref={cardRef}
        onClick={(e) => e.stopPropagation()}
        style={{
          width: `${cardW}px`,
          transform: `translate3d(${cardLeft}px, ${cardTop}px, 0)`,
          transition: 'transform 160ms cubic-bezier(0.23, 1, 0.32, 1)',
          willChange: 'transform',
        }}
        className="ac-tour-card fixed left-0 top-0 z-10 overflow-visible rounded-[24px]"
      >
        {/* Solid Matte Pointer Caret */}
        {rect && placement === 'below' && (
          <div
            aria-hidden="true"
            style={{ left: `${arrowLeft - 7}px` }}
            className="ac-tour-caret absolute -top-[7px] h-3.5 w-3.5 rotate-45 border-l border-t"
          />
        )}
        {rect && placement === 'above' && (
          <div
            aria-hidden="true"
            style={{ left: `${arrowLeft - 7}px` }}
            className="ac-tour-caret absolute -bottom-[7px] h-3.5 w-3.5 rotate-45 border-b border-r"
          />
        )}

        <div className="overflow-hidden rounded-[23px] p-4 sm:p-5">
          <div className="space-y-3">
            {/* Inset Pill Progress Bar (fits cleanly inside the rounded card, never collides with corners or caret) */}
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/[0.08]">
              <div
                className="h-full w-full origin-left rounded-full bg-gradient-to-r from-violet-500 to-sky-400 transition-transform duration-150 ease-out"
                style={{ transform: `scaleX(${pct / 100})` }}
              />
            </div>

            {/* Header Row */}
          <div className="flex items-start justify-between gap-3">
            <div className="flex min-w-0 items-center gap-2.5">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl bg-violet-500/20 text-violet-300 ring-1 ring-inset ring-violet-400/35">
                <Icon className="h-4 w-4" />
              </span>
              <div className="min-w-0">
                <div className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-wider text-violet-300">
                  <span>{step.chapter}</span>
                  <span className="opacity-35">·</span>
                  <span className="tabular-nums text-slate-400">
                    {stepIndex + 1} / {TOUR_STEPS.length}
                  </span>
                </div>
                <h2 className="mt-0.5 font-display text-sm font-extrabold leading-snug text-white sm:text-base">
                  {step.title}
                </h2>
              </div>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Exit tutorial"
              className="ac-press flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/[0.08] text-slate-300 hover:bg-white/[0.15] hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {/* Description */}
          <p className="text-xs leading-relaxed text-slate-200 sm:text-[13px]">{step.description}</p>

          {/* Solid Matte Pro Tip */}
          <div className="ac-tour-tip rounded-2xl px-3 py-2 text-[11px] leading-relaxed text-violet-100">
            <span className="font-bold text-violet-300">Tip: </span>
            {step.tip}
          </div>

          {/* Step Dots */}
          <div className="flex flex-wrap items-center justify-center gap-1 pt-0.5">
            {TOUR_STEPS.map((s, idx) => (
              <button
                key={s.id}
                type="button"
                aria-label={`Go to step ${idx + 1}: ${s.title}`}
                onClick={() => setStepIndex(idx)}
                className={`h-1.5 rounded-full transition-colors duration-150 ${
                  idx === stepIndex
                    ? 'w-5 bg-violet-400'
                    : idx < stepIndex
                    ? 'w-1.5 bg-violet-400/50 hover:bg-violet-300'
                    : 'w-1.5 bg-white/20 hover:bg-white/40'
                }`}
              />
            ))}
          </div>

          {/* Controls */}
          <div className="flex items-center justify-between gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="rounded-full px-2.5 py-1.5 text-[11px] font-semibold text-slate-400 hover:text-white"
            >
              Skip tour
            </button>

            <div className="flex items-center gap-1.5">
              {!isFirst && (
                <button
                  type="button"
                  onClick={() => setStepIndex((i) => Math.max(0, i - 1))}
                  className="ac-press inline-flex min-h-[36px] items-center gap-1 rounded-full bg-white/[0.08] px-3.5 text-xs font-semibold text-white hover:bg-white/[0.15]"
                >
                  <ChevronLeft className="h-3.5 w-3.5" /> Back
                </button>
              )}

              {isLast ? (
                <button
                  type="button"
                  onClick={() => {
                    onComplete();
                    onNavigate('discover');
                  }}
                  className="ac-press inline-flex min-h-[36px] items-center gap-1.5 rounded-full bg-violet-500 px-4 text-xs font-bold text-white hover:bg-violet-400"
                >
                  <Check className="h-3.5 w-3.5" /> Finish Tour
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setStepIndex((i) => Math.min(TOUR_STEPS.length - 1, i + 1))}
                  className="ac-press inline-flex min-h-[36px] items-center gap-1 rounded-full bg-white px-4 text-xs font-bold text-[#060711] hover:bg-slate-200"
                >
                  Next <ChevronRight className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}
