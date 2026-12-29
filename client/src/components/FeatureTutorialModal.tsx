import React, { useEffect, useState } from 'react';
import {
  Sparkles,
  Bookmark,
  Trophy,
  BarChart3,
  Server,
  Users,
  Download,
  ChevronLeft,
  ChevronRight,
  Check,
  X,
  ArrowUpRight,
  Compass,
  Sliders,
  Eye,
  Keyboard,
  Smartphone,
  BookOpen,
  ShieldCheck,
  GitCompareArrows,
} from 'lucide-react';
import { SheetModal } from './SheetModal';
import type { NavTab } from './FloatingNav';

interface TutorialStep {
  id: string;
  chapter: string;
  title: string;
  subtitle: string;
  icon: React.ComponentType<{ className?: string }>;
  accentClass: string;
  gradient: string;
  highlights: { title: string; desc: string; icon: React.ComponentType<{ className?: string }> }[];
  tip: string;
  actionLabel?: string;
  actionTab?: NavTab;
}

const TUTORIAL_STEPS: TutorialStep[] = [
  {
    id: 'welcome',
    chapter: 'Welcome',
    title: 'Welcome to Moonlit Anime',
    subtitle:
      'Your private, cinematic anime tracker, explainable recommendation engine, and personal media hub — designed to feel like a native app on desktop and phone.',
    icon: Sparkles,
    accentClass: 'text-violet-300 bg-violet-500/20 ring-violet-400/35',
    gradient:
      'radial-gradient(ellipse 80% 90% at 20% 20%, rgba(139,92,246,0.45), transparent 65%), radial-gradient(ellipse 70% 80% at 85% 25%, rgba(56,189,248,0.28), transparent 62%), #0B0D1C',
    highlights: [
      {
        icon: Compass,
        title: 'Floating Navigation & Hub',
        desc: 'Use the floating dock to jump between Discover, Watchlist, Tier Lists, Insights, and the Hub (Media Center, Friends & Lists, Account).',
      },
      {
        icon: Keyboard,
        title: 'Instant Spotlight Search (Ctrl+K / ⌘K)',
        desc: 'Press Ctrl+K (or tap Search) from anywhere to jump to any anime, toggle filters, switch pages, or sync servers in a second.',
      },
      {
        icon: ShieldCheck,
        title: '100% Local-First & Private',
        desc: 'Your library, personal notes, and AI embeddings stay on your own server — no forced cloud lock-in or paid API keys.',
      },
    ],
    tip: 'You can replay this guide anytime from the Hub menu or Account Center → General.',
  },
  {
    id: 'discover',
    chapter: 'Discover & AI',
    title: '#1 Best Recommendation & Explainable AI',
    subtitle:
      'Discover puts your single highest-confidence pick right at the top and tells you honestly why it matches your taste.',
    icon: Sparkles,
    accentClass: 'text-violet-300 bg-violet-500/20 ring-violet-400/35',
    gradient:
      'radial-gradient(ellipse 80% 90% at 25% 20%, rgba(168,85,247,0.48), transparent 65%), radial-gradient(ellipse 70% 80% at 82% 20%, rgba(236,72,153,0.25), transparent 60%), #0B0D1C',
    highlights: [
      {
        icon: Sparkles,
        title: 'Why & Tune Breakdown',
        desc: 'Tap "Why & Tune" on your #1 recommendation to inspect exact taste dimensions, similar S-Tier anchors, and feedback controls.',
      },
      {
        icon: Compass,
        title: 'Mood & Natural-Language Discovery',
        desc: 'Ask in plain language (e.g., "cozy romance with real relationship progress, no harem") or pick mood chips to filter live.',
      },
      {
        icon: BookOpen,
        title: 'Weekly Picks, Seasonal & Airing Calendar',
        desc: 'Switch sub-tabs at the top of Discover to browse Weekly Discover New, Seasonal Charts with Sonarr badges, and your `.ics` Airing Calendar.',
      },
    ],
    tip: 'Marking picks as Excellent, Not My Taste, or Hide immediately teaches the engine for future recommendations.',
    actionLabel: 'Open Discover',
    actionTab: 'discover',
  },
  {
    id: 'watchlist',
    chapter: 'Watchlist & Notes',
    title: 'Tracking, Episode Ratings & Personal Notes',
    subtitle:
      'Track every show across Watching, Completed, Planned, Paused, and Dropped — and write notes that actively sharpen recommendations.',
    icon: Bookmark,
    accentClass: 'text-sky-300 bg-sky-500/20 ring-sky-400/35',
    gradient:
      'radial-gradient(ellipse 80% 90% at 20% 20%, rgba(14,165,233,0.42), transparent 65%), radial-gradient(ellipse 70% 80% at 85% 25%, rgba(139,92,246,0.3), transparent 60%), #0B0D1C',
    highlights: [
      {
        icon: Bookmark,
        title: 'Smart Lists & Multi-Select Bulk Edits',
        desc: 'Create dynamic Smart Lists (e.g., "1-cour English Dubs under 13 eps") or turn on Select Mode to update dozens of shows at once.',
      },
      {
        icon: Sliders,
        title: 'Inline Episode Rating & Custom Templates',
        desc: 'Open any anime to rate episodes inline right under the progress bar, or score shows with your own weighted sub-rating criteria.',
      },
      {
        icon: BookOpen,
        title: 'Personal Notes Feed Local AI',
        desc: 'Write What You Liked, Disliked, or Wished Was Different — Moonlit extracts semantic preference signals without sending notes to third parties.',
      },
    ],
    tip: 'When dropping a show, tag why you dropped it so Moonlit avoids recommending similar tropes later.',
    actionLabel: 'Open Watchlist',
    actionTab: 'watchlist',
  },
  {
    id: 'tiers',
    chapter: 'Tier Lists',
    title: 'Tier Lists — Your Core Taste Anchors',
    subtitle:
      'Ranking shows into S, A+, A, B, C, and DROP builds the taste blueprint that powers Moonlit’s matching engine.',
    icon: Trophy,
    accentClass: 'text-amber-300 bg-amber-500/20 ring-amber-400/35',
    gradient:
      'radial-gradient(ellipse 80% 90% at 20% 20%, rgba(245,158,11,0.38), transparent 65%), radial-gradient(ellipse 70% 80% at 85% 25%, rgba(139,92,246,0.32), transparent 60%), #0B0D1C',
    highlights: [
      {
        icon: Trophy,
        title: 'Drag, Hold-and-Drag & Tap-to-Place',
        desc: 'Drag posters across tiers on desktop, hold & drag on phones, or tap any poster and tap a tier row to place it instantly.',
      },
      {
        icon: Sparkles,
        title: 'Settle Ties & Target Taste DNA',
        desc: 'Use head-to-head "Settle Ties" duels to order closely matched shows and inspect your live S-Tier Taste DNA bars by genre.',
      },
      {
        icon: Download,
        title: 'Shareable PNG & AI Taste Export',
        desc: 'Export your tier board as a crisp shareable PNG or copy your full structured taste + written notes for an external AI.',
      },
    ],
    tip: 'Even placing 5–10 favorites in S and A+ unlocks dramatically smarter Discover rankings.',
    actionLabel: 'Open Tier Lists',
    actionTab: 'tiers',
  },
  {
    id: 'insights',
    chapter: 'Insights',
    title: 'Analytics, 365-Day Heatmap & Compare',
    subtitle:
      'Explore your real watching habits, streaks, rating distributions, annual goals, and side-by-side anime comparisons.',
    icon: BarChart3,
    accentClass: 'text-emerald-300 bg-emerald-500/20 ring-emerald-400/35',
    gradient:
      'radial-gradient(ellipse 80% 90% at 20% 20%, rgba(16,185,129,0.40), transparent 65%), radial-gradient(ellipse 70% 80% at 85% 25%, rgba(56,189,248,0.28), transparent 60%), #0B0D1C',
    highlights: [
      {
        icon: BarChart3,
        title: '365-Day Activity & Observations',
        desc: 'Filter by All Time, This Year, Month, or specific years to see your activity heatmap, watch time, streaks, and evidence-based patterns.',
      },
      {
        icon: GitCompareArrows,
        title: 'Side-by-Side Anime Compare',
        desc: 'Compare any two shows in your library across ratings, sub-rating deltas, notes, and genre overlap with one click.',
      },
      {
        icon: Trophy,
        title: 'Annual Completion Goals',
        desc: 'Set yearly anime, episode, or rewatch goals and track live progress bars right inside Insights.',
      },
    ],
    tip: 'Swipe the 365-day heatmap horizontally on mobile to browse earlier months — it defaults to your most recent weeks.',
    actionLabel: 'Open Insights',
    actionTab: 'insights',
  },
  {
    id: 'media',
    chapter: 'Media Center',
    title: 'Plex, Jellyfin, Emby, Sonarr & Radarr',
    subtitle:
      'Connect your self-hosted media stack for idempotent watch-history sync, 10-state episode availability, and release acquisition.',
    icon: Server,
    accentClass: 'text-cyan-300 bg-cyan-500/20 ring-cyan-400/35',
    gradient:
      'radial-gradient(ellipse 80% 90% at 20% 20%, rgba(6,182,212,0.40), transparent 65%), radial-gradient(ellipse 70% 80% at 85% 25%, rgba(139,92,246,0.32), transparent 60%), #0B0D1C',
    highlights: [
      {
        icon: Server,
        title: 'Idempotent Media Server Sync',
        desc: 'Sync watched episodes and playback progress from multiple Plex, Jellyfin, and Emby servers without creating duplicates.',
      },
      {
        icon: Download,
        title: 'Sonarr & Radarr Acquisition',
        desc: 'Monitor seasons, run interactive release searches with fansub/HDR/codec scoring, and watch live download progress queues.',
      },
      {
        icon: ShieldCheck,
        title: 'Anime-Aware Episode Mapping',
        desc: 'Handles split cours, Season 0 specials/OVAs, absolute numbering, and persistent manual mapping overrides safely.',
      },
    ],
    tip: 'Admins can configure multiple server instances and release preferences under Media Center → Settings.',
    actionLabel: 'Open Media Center',
    actionTab: 'media',
  },
  {
    id: 'social',
    chapter: 'Profile & Social',
    title: 'Custom Profile Studio, Friend Preview & Lists',
    subtitle:
      'Design your anime profile card with custom banners and pinned showcase posters, preview how friends see it, and collaborate on shared lists.',
    icon: Users,
    accentClass: 'text-rose-300 bg-rose-500/20 ring-rose-400/35',
    gradient:
      'radial-gradient(ellipse 80% 90% at 20% 20%, rgba(244,63,94,0.38), transparent 65%), radial-gradient(ellipse 70% 80% at 85% 25%, rgba(168,85,247,0.34), transparent 60%), #0B0D1C',
    highlights: [
      {
        icon: Eye,
        title: 'Live Friend & Public Link Preview',
        desc: 'Customize your banner, tagline, badge, favorite genres, and up to 6 pinned anime — then toggle "Preview as Friend" before sharing your link.',
      },
      {
        icon: Users,
        title: 'Taste Compatibility & Privacy First',
        desc: 'Profiles default to Private. Choose Friends Only or Public Link and toggle exact sections; personal notes are never exposed.',
      },
      {
        icon: Bookmark,
        title: 'Collaborative Shared Watchlists',
        desc: 'Invite friends as Editors or Viewers on shared watchlists with inline discussion notes and a full activity audit log.',
      },
    ],
    tip: 'Copy your shareable profile link right inside Account Center → Profile or Friends & Lists → My Profile.',
    actionLabel: 'Open Profile Studio',
    actionTab: 'account',
  },
  {
    id: 'power',
    chapter: 'Imports & PWA',
    title: 'Migrations, Local AI (Ollama) & Native PWA',
    subtitle:
      'Bring your existing AniList/MAL library over effortlessly, connect local Ollama models, and install Moonlit on your phone.',
    icon: Smartphone,
    accentClass: 'text-violet-300 bg-violet-500/20 ring-violet-400/35',
    gradient:
      'radial-gradient(ellipse 80% 90% at 20% 20%, rgba(139,92,246,0.45), transparent 65%), radial-gradient(ellipse 70% 80% at 85% 25%, rgba(16,185,129,0.28), transparent 60%), #0B0D1C',
    highlights: [
      {
        icon: Download,
        title: 'Guided AniList, MAL, Kitsu & CSV Migration',
        desc: 'Import your full history, scores, and notes with ambiguous-match checks, conflict resolution, and one-click rollback.',
      },
      {
        icon: Sparkles,
        title: 'Local AI & Encrypted Backups',
        desc: 'Run on-device embeddings or connect your local Ollama server in Account Center → AI, and create AES-256-GCM encrypted backups.',
      },
      {
        icon: Smartphone,
        title: 'Install as an Offline-Ready PWA',
        desc: 'Add Moonlit Anime to your phone home screen for full-screen standalone mode, landscape support, and offline episode queueing.',
      },
    ],
    tip: 'Everything is ready! Click below to dive into your personalized Discover feed.',
    actionLabel: 'Start Exploring',
    actionTab: 'discover',
  },
];

interface Props {
  open: boolean;
  onClose: () => void;
  onComplete: () => void;
  onNavigate: (tab: NavTab) => void;
}

export function FeatureTutorialModal({ open, onClose, onComplete, onNavigate }: Props) {
  const [stepIndex, setStepIndex] = useState(0);

  useEffect(() => {
    if (!open) return;
    setStepIndex(0);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight') {
        setStepIndex((i) => Math.min(TUTORIAL_STEPS.length - 1, i + 1));
      } else if (e.key === 'ArrowLeft') {
        setStepIndex((i) => Math.max(0, i - 1));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  const step = TUTORIAL_STEPS[stepIndex] || TUTORIAL_STEPS[0];
  const Icon = step.icon;
  const isFirst = stepIndex === 0;
  const isLast = stepIndex === TUTORIAL_STEPS.length - 1;
  const pct = Math.round(((stepIndex + 1) / TUTORIAL_STEPS.length) * 100);

  function finishAndMaybeNavigate(tab?: NavTab) {
    onComplete();
    if (tab) onNavigate(tab);
  }

  return (
    <SheetModal
      open={open}
      onClose={onClose}
      ariaLabel="Moonlit Anime Feature Tutorial"
      maxWidthClass="max-w-2xl"
      showGrabHandle
    >
      {/* Top Progress Bar */}
      <div className="h-1 w-full bg-white/[0.06]">
        <div
          className="h-full rounded-r-full bg-gradient-to-r from-violet-500 to-sky-400 transition-[width] duration-300"
          style={{ width: `${pct}%` }}
        />
      </div>

      {/* Close Button */}
      <button
        type="button"
        onClick={onClose}
        aria-label="Close tutorial"
        className="ac-press absolute right-4 top-4 z-30 flex h-9 w-9 items-center justify-center rounded-full bg-black/55 text-slate-200 ring-1 ring-white/15 backdrop-blur-md hover:bg-black/80 hover:text-white"
      >
        <X className="h-4 w-4" />
      </button>

      <div className="ac-scroll-contain flex-1 overflow-y-auto">
        {/* Atmospheric Chapter Hero */}
        <div
          className="ac-hero-dark relative px-5 pb-5 pt-6 sm:px-7 sm:pb-6 sm:pt-7"
          style={{ background: step.gradient }}
        >
          <div className="pr-11">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-bold ring-1 ring-inset ${step.accentClass}`}
              >
                <Icon className="h-3.5 w-3.5" />
                {step.chapter}
              </span>
              <span className="rounded-full bg-white/[0.10] px-2.5 py-1 font-mono text-[10px] font-semibold text-slate-200 tabular-nums">
                {stepIndex + 1} / {TUTORIAL_STEPS.length}
              </span>
            </div>
            <h2 className="mt-3 font-display text-xl font-extrabold leading-tight text-white sm:text-2xl">
              {step.title}
            </h2>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-200/90 sm:text-sm">
              {step.subtitle}
            </p>
          </div>
        </div>

        {/* Jumpable Chapter Pills */}
        <div className="border-b border-white/[0.07] bg-white/[0.02]">
          <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto px-5 py-2.5 sm:px-7">
            {TUTORIAL_STEPS.map((s, idx) => {
              const active = idx === stepIndex;
              const visited = idx < stepIndex;
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setStepIndex(idx)}
                  className={`ac-press inline-flex min-h-[30px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-3 text-[11px] font-semibold transition-colors ${
                    active
                      ? 'bg-white text-[#060711] shadow-sm'
                      : visited
                      ? 'bg-violet-500/18 text-violet-200 ring-1 ring-inset ring-violet-400/30 hover:bg-violet-500/28'
                      : 'bg-white/[0.05] text-slate-400 hover:bg-white/[0.10] hover:text-white'
                  }`}
                >
                  <span className="font-mono text-[10px] opacity-75">{idx + 1}.</span>
                  <span>{s.chapter}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Feature Highlights */}
        <div className="space-y-4 p-5 sm:p-7">
          <div className="space-y-2.5">
            {step.highlights.map((h) => {
              const HIcon = h.icon;
              return (
                <div
                  key={h.title}
                  className="flex items-start gap-3.5 rounded-2xl border border-white/[0.08] bg-white/[0.03] p-3.5"
                >
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl bg-violet-500/18 text-violet-300 ring-1 ring-inset ring-violet-400/25">
                    <HIcon className="h-4 w-4" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <h3 className="text-xs font-bold text-white sm:text-[13px]">{h.title}</h3>
                    <p className="mt-0.5 text-xs leading-relaxed text-slate-300">{h.desc}</p>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-violet-400/20 bg-violet-500/[0.08] px-4 py-3 text-xs text-violet-100">
            <p className="min-w-0 flex-1 leading-relaxed">
              <strong className="font-bold text-violet-200">Pro tip:</strong> {step.tip}
            </p>
            {step.actionTab && !isLast && (
              <button
                type="button"
                onClick={() => finishAndMaybeNavigate(step.actionTab)}
                className="ac-press inline-flex shrink-0 items-center gap-1 rounded-full bg-white/[0.12] px-3.5 py-1.5 text-[11px] font-bold text-white hover:bg-white/[0.20]"
              >
                {step.actionLabel || 'Try it now'}
                <ArrowUpRight className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Footer Navigation Bar */}
      <div className="pb-safe flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.08] bg-white/[0.02] px-5 py-3.5 sm:px-7">
        <div className="flex items-center gap-2">
          {!isFirst ? (
            <button
              type="button"
              onClick={() => setStepIndex((i) => Math.max(0, i - 1))}
              className="ac-press inline-flex min-h-[40px] items-center gap-1.5 rounded-full bg-white/[0.07] px-4 text-xs font-semibold text-slate-200 ring-1 ring-inset ring-white/[0.10] hover:bg-white/[0.13] hover:text-white"
            >
              <ChevronLeft className="h-4 w-4" />
              Back
            </button>
          ) : (
            <button
              type="button"
              onClick={() => finishAndMaybeNavigate()}
              className="ac-press inline-flex min-h-[40px] items-center rounded-full px-3.5 text-xs font-semibold text-slate-400 hover:bg-white/[0.06] hover:text-white"
            >
              Skip tour
            </button>
          )}
        </div>

        <div className="flex items-center gap-2">
          {isLast ? (
            <button
              type="button"
              onClick={() => finishAndMaybeNavigate('discover')}
              className="ac-press inline-flex min-h-[42px] items-center gap-1.5 rounded-full bg-violet-500 px-5 text-xs font-bold text-white shadow-lg hover:bg-violet-400"
            >
              <Check className="h-4 w-4" />
              Finish &amp; Start Exploring
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setStepIndex((i) => Math.min(TUTORIAL_STEPS.length - 1, i + 1))}
              className="ac-press inline-flex min-h-[42px] items-center gap-1.5 rounded-full bg-white px-5 text-xs font-bold text-[#060711] hover:bg-slate-200"
            >
              Next
              <ChevronRight className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>
    </SheetModal>
  );
}
