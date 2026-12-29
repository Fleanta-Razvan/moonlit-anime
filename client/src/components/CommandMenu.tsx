import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, m, useReducedMotion } from 'motion/react';
import {
  Search,
  Sparkles,
  Bookmark,
  Trophy,
  Plus,
  Play,
  SkipForward,
  SlidersHorizontal,
  Headphones,
  Download,
  RefreshCw,
  Settings,
  Calendar,
  CalendarRange,
  Compass,
  Undo2,
  CornerDownLeft,
  X,
  Image as ImageIcon,
  BarChart3,
  Server,
  BookOpen,
} from 'lucide-react';
import type { DiscoverResponse, ScoredAnime } from '../types';
import type { NavTab } from './FloatingNav';
import { EASE_OUT } from '../motion/primitives';
import { useDialogLayer } from '../hooks/useDialogLayer';

interface CommandEntry {
  id: string;
  section: 'Library' | 'Actions' | 'Navigate' | 'Filters';
  label: string;
  subtitle?: string;
  shortcut?: string;
  posterUrl?: string | null;
  matchScore?: number;
  icon?: React.ComponentType<{ className?: string }>;
  run: () => void;
}

interface Props {
  open: boolean;
  onClose: () => void;
  discover: DiscoverResponse | null;
  libraryItems: ScoredAnime[];
  canUndo: boolean;
  onUndo: () => void;
  onOpenAnime: (animeId: number) => void;
  onNavigate: (tab: NavTab) => void;
  onDiscoverSubView: (sub: 'for_you' | 'discover_new' | 'seasonal' | 'calendar') => void;
  onWatchPick: () => void;
  onSkipPick: () => void;
  onToggleDubOnly: () => void;
  onChangeGenre: (genre: string) => void;
  onChangeMood: (mood: string) => void;
  onToggleFilters: () => void;
  onOpenAccount: () => void;
  onOpenTasteExport: () => void;
  onExportPng: () => void;
  onSyncPlex: () => void;
  onSyncJellyfin?: () => void;
  onOpenTutorial?: () => void;
  onSearchAniList: (query: string) => void;
}

export function CommandMenu({
  open,
  onClose,
  discover,
  libraryItems,
  canUndo,
  onUndo,
  onOpenAnime,
  onNavigate,
  onDiscoverSubView,
  onWatchPick,
  onSkipPick,
  onToggleDubOnly,
  onChangeGenre,
  onChangeMood,
  onToggleFilters,
  onOpenAccount,
  onOpenTasteExport,
  onExportPng,
  onSyncPlex,
  onSyncJellyfin,
  onOpenTutorial,
  onSearchAniList,
}: Props) {
  const reduce = useReducedMotion();
  const [query, setQuery] = useState('');
  const [activeIdx, setActiveIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);

  // Registered before the input autofocus effect so the opener is captured correctly
  useDialogLayer(open, panelRef, onClose);

  useEffect(() => {
    if (!open) {
      setQuery('');
      setActiveIdx(0);
      return;
    }
    const focusTimer = window.setTimeout(() => inputRef.current?.focus(), 10);
    return () => {
      window.clearTimeout(focusTimer);
    };
  }, [open]);

  // Deduplicate all known library anime (continue watching + pick + alternatives + watchlist cache)
  const searchableAnime = useMemo(() => {
    const map = new Map<number, ScoredAnime>();
    if (discover?.tonightsPick) map.set(discover.tonightsPick.id, discover.tonightsPick);
    for (const a of discover?.continueWatching || []) map.set(a.id, a);
    for (const a of discover?.alternatives || []) map.set(a.id, a);
    for (const a of libraryItems) map.set(a.id, a);
    return Array.from(map.values());
  }, [discover, libraryItems]);

  const entries = useMemo<CommandEntry[]>(() => {
    const q = query.trim().toLowerCase();
    const out: CommandEntry[] = [];

    // 1. Matching library anime
    const matchedAnime = searchableAnime
      .filter((a) => {
        if (!q) return true;
        return (
          a.title.toLowerCase().includes(q) ||
          (a.alt_titles || []).some((t) => t.toLowerCase().includes(q)) ||
          (a.genres || []).some((g) => g.toLowerCase().includes(q))
        );
      })
      .slice(0, q ? 8 : 5);

    for (const a of matchedAnime) {
      out.push({
        id: `anime-${a.id}`,
        section: 'Library',
        label: a.title,
        subtitle: `${a.watch_status === 'watching' ? `Ep ${a.episodes_watched}/${a.episodes_total || '?'}` : a.format}${a.release_year ? ` · ${a.release_year}` : ''}`,
        posterUrl: a.poster_url,
        matchScore: a.match_score,
        run: () => {
          onClose();
          onOpenAnime(a.id);
        },
      });
    }

    // 2. Quick Actions
    const actions: CommandEntry[] = [
      ...(discover?.tonightsPick
        ? [
            {
              id: 'act-watch',
              section: 'Actions' as const,
              label: `Watch "${discover.tonightsPick.title}"`,
              subtitle: "Start or continue Tonight's Pick",
              shortcut: 'W',
              icon: Play,
              run: () => {
                onClose();
                onWatchPick();
              },
            },
            {
              id: 'act-next',
              section: 'Actions' as const,
              label: "Next Pick",
              subtitle: `Skip "${discover.tonightsPick.title}"`,
              shortcut: 'N',
              icon: SkipForward,
              run: () => {
                onClose();
                onSkipPick();
              },
            },
          ]
        : []),
      ...(canUndo
        ? [
            {
              id: 'act-undo',
              section: 'Actions' as const,
              label: 'Undo Last Action',
              subtitle: 'Restore your previous action',
              shortcut: '⌘Z',
              icon: Undo2,
              run: () => {
                onClose();
                onUndo();
              },
            },
          ]
        : []),
      {
        id: 'act-dub',
        section: 'Actions',
        label: discover?.dealbreakers.hide_no_dub ? 'Disable EN Dub Only' : 'Enable EN Dub Only',
        subtitle: 'Toggle English dub filter across your queue',
        icon: Headphones,
        run: () => {
          onClose();
          onToggleDubOnly();
        },
      },
      {
        id: 'act-filters',
        section: 'Actions',
        label: 'Open Filter Drawer',
        subtitle: 'Switch Genre Focus, Mood, or Dub rules',
        shortcut: 'F',
        icon: SlidersHorizontal,
        run: () => {
          onClose();
          onToggleFilters();
        },
      },
      {
        id: 'act-plex',
        section: 'Actions',
        label: 'Sync Plex Library',
        subtitle: 'Pull latest watch progress & audio tracks from Plex',
        icon: RefreshCw,
        run: () => {
          onClose();
          onSyncPlex();
        },
      },
      ...(onSyncJellyfin
        ? [
            {
              id: 'act-jellyfin',
              section: 'Actions' as const,
              label: 'Sync Jellyfin Library',
              subtitle: 'Idempotent episode progress & watch-history sync from Jellyfin',
              icon: RefreshCw,
              run: () => {
                onClose();
                onSyncJellyfin();
              },
            },
          ]
        : []),
      ...(onOpenTutorial
        ? [
            {
              id: 'act-tutorial',
              section: 'Actions' as const,
              label: 'Open Feature Tutorial',
              subtitle: 'Interactive walkthrough covering all Moonlit Anime features',
              icon: BookOpen,
              run: () => {
                onClose();
                onOpenTutorial();
              },
            },
          ]
        : []),
      {
        id: 'act-export-png',
        section: 'Actions',
        label: 'Export Tier List PNG',
        subtitle: 'Render 2x Retina shareable tier chart image',
        icon: ImageIcon,
        run: () => {
          onClose();
          onExportPng();
        },
      },
      {
        id: 'act-export',
        section: 'Actions',
        label: 'Export Taste Profile',
        subtitle: 'Copy AI prompt or download .jsonl / .md / .csv',
        icon: Download,
        run: () => {
          onClose();
          onOpenTasteExport();
        },
      },
      {
        id: 'act-settings',
        section: 'Actions',
        label: 'Account, Rules & Integrations',
        subtitle: 'Dealbreakers, Plex/Sonarr/Radarr, password & admin',
        icon: Settings,
        run: () => {
          onClose();
          onOpenAccount();
        },
      },
    ];

    // 3. Navigation
    const navItems: CommandEntry[] = [
      {
        id: 'nav-discover',
        section: 'Navigate',
        label: 'Discover',
        subtitle: "Tonight's Pick & personalized rails",
        shortcut: '1',
        icon: Sparkles,
        run: () => {
          onClose();
          onNavigate('discover');
          onDiscoverSubView('for_you');
        },
      },
      {
        id: 'nav-watchlist',
        section: 'Navigate',
        label: 'Watchlist Poster Wall',
        subtitle: 'Pure 2:3 ranked poster grid',
        shortcut: '2',
        icon: Bookmark,
        run: () => {
          onClose();
          onNavigate('watchlist');
        },
      },
      {
        id: 'nav-tiers',
        section: 'Navigate',
        label: 'Tier List Builder',
        subtitle: 'Drag & rank your S–DROP anchors',
        shortcut: '3',
        icon: Trophy,
        run: () => {
          onClose();
          onNavigate('tiers');
        },
      },
      {
        id: 'nav-media',
        section: 'Navigate',
        label: 'Media Center',
        subtitle: 'Plex, Jellyfin, Sonarr, Radarr health, 7-state availability, queue & diagnostics',
        shortcut: '4',
        icon: Server,
        run: () => {
          onClose();
          onNavigate('media');
        },
      },
      {
        id: 'nav-insights',
        section: 'Navigate',
        label: 'Insights & Compare',
        subtitle: 'Viewing analytics, goals & side-by-side anime comparison',
        shortcut: '5',
        icon: BarChart3,
        run: () => {
          onClose();
          onNavigate('insights');
        },
      },
      {
        id: 'nav-add',
        section: 'Navigate',
        label: 'Add & Pre-Screen Anime',
        subtitle: 'Search AniList with instant dub & taste prediction',
        shortcut: '6',
        icon: Plus,
        run: () => {
          onClose();
          onNavigate('add');
        },
      },
      {
        id: 'nav-discover-new',
        section: 'Navigate',
        label: 'Discover New (Weekly Picks)',
        subtitle: 'Fresh recommendations from your S/A+ anchors',
        icon: Compass,
        run: () => {
          onClose();
          onNavigate('discover');
          onDiscoverSubView('discover_new');
        },
      },
      {
        id: 'nav-seasonal',
        section: 'Navigate',
        label: 'Seasonal Charts & Sonarr Status',
        subtitle: 'Browse seasonal anime with live monitoring & download badges',
        icon: CalendarRange,
        run: () => {
          onClose();
          onNavigate('discover');
          onDiscoverSubView('seasonal');
        },
      },
      {
        id: 'nav-calendar',
        section: 'Navigate',
        label: 'Airing Calendar',
        subtitle: 'Upcoming episodes & .ics subscription',
        icon: Calendar,
        run: () => {
          onClose();
          onNavigate('discover');
          onDiscoverSubView('calendar');
        },
      },
    ];

    // 4. Genre & Mood quick filters
    const filterItems: CommandEntry[] = [
      ...(discover?.genreProfiles || []).map((g) => ({
        id: `genre-${g.key}`,
        section: 'Filters' as const,
        label: `Genre: ${g.label}`,
        subtitle: 'Focus recommendations on this genre profile',
        icon: SlidersHorizontal,
        run: () => {
          onClose();
          onNavigate('discover');
          onChangeGenre(g.key);
        },
      })),
      ...(discover?.moodOptions || []).map((opt) => ({
        id: `mood-${opt.id}`,
        section: 'Filters' as const,
        label: `Mood: ${opt.label}`,
        subtitle: "Tune Tonight's Pick to this mood",
        icon: Sparkles,
        run: () => {
          onClose();
          onNavigate('discover');
          onChangeMood(opt.id);
        },
      })),
    ];

    const matchesQuery = (item: CommandEntry) =>
      !q ||
      item.label.toLowerCase().includes(q) ||
      (item.subtitle || '').toLowerCase().includes(q) ||
      item.section.toLowerCase().includes(q);

    out.push(...actions.filter(matchesQuery));
    out.push(...navItems.filter(matchesQuery));
    if (q) out.push(...filterItems.filter(matchesQuery));

    // 5. Direct AniList search jump when user typed a query
    if (q.length >= 2) {
      out.push({
        id: 'search-anilist',
        section: 'Actions',
        label: `Search AniList for "${query.trim()}"`,
        subtitle: 'Pre-screen & add new anime to your library',
        icon: Plus,
        run: () => {
          const term = query.trim();
          onClose();
          onSearchAniList(term);
        },
      });
    }

    return out;
  }, [
    query,
    searchableAnime,
    discover,
    canUndo,
    onClose,
    onOpenAnime,
    onWatchPick,
    onSkipPick,
    onUndo,
    onToggleDubOnly,
    onToggleFilters,
    onSyncPlex,
    onSyncJellyfin,
    onOpenTasteExport,
    onExportPng,
    onOpenAccount,
    onNavigate,
    onDiscoverSubView,
    onChangeGenre,
    onChangeMood,
    onSearchAniList,
  ]);

  useEffect(() => {
    setActiveIdx(0);
  }, [query]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveIdx((i) => (entries.length ? (i + 1) % entries.length : 0));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveIdx((i) => (entries.length ? (i - 1 + entries.length) % entries.length : 0));
      } else if (e.key === 'Enter' && entries[activeIdx]) {
        e.preventDefault();
        entries[activeIdx].run();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, entries, activeIdx]);

  // Keep active row scrolled into view
  useEffect(() => {
    const el = listRef.current?.querySelector(`[data-cmd-idx="${activeIdx}"]`);
    el?.scrollIntoView({ block: 'nearest' });
  }, [activeIdx]);

  if (typeof document === 'undefined') return null;

  // Group entries cleanly by section preserving flat index order
  const sections: { name: CommandEntry['section']; items: { entry: CommandEntry; index: number }[] }[] = [];
  entries.forEach((entry, index) => {
    let sec = sections.find((s) => s.name === entry.section);
    if (!sec) {
      sec = { name: entry.section, items: [] };
      sections.push(sec);
    }
    sec.items.push({ entry, index });
  });

  return createPortal(
    <AnimatePresence>
      {open && (
        <m.div
          role="dialog"
          aria-modal="true"
          aria-label="Spotlight Command Menu"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1, transition: { duration: 0.08, ease: EASE_OUT } }}
          exit={{ opacity: 0, pointerEvents: 'none', transition: { duration: 0.07, ease: EASE_OUT } }}
          onClick={onClose}
          className="fixed inset-0 z-[90] flex items-start justify-center bg-[#03040A]/85 px-3 pt-[max(calc(1rem+var(--safe-top)),10dvh)] sm:px-4 sm:pt-[13dvh]"
        >
          {/* Near-instant high-frequency spotlight shell (per Raycast / Emil Kowalski rule) */}
          <m.div
            ref={panelRef}
            tabIndex={-1}
            onClick={(e) => e.stopPropagation()}
            initial={reduce ? { opacity: 0 } : { opacity: 0, scale: 0.98 }}
            animate={{ opacity: 1, scale: 1, transition: { duration: 0.09, ease: EASE_OUT } }}
            exit={{ opacity: 0, scale: 0.98, pointerEvents: 'none', transition: { duration: 0.07, ease: EASE_OUT } }}
            className="ac-glass-heavy flex max-h-[76dvh] w-full max-w-xl flex-col overflow-hidden rounded-[24px] border border-white/[0.13] shadow-[0_32px_90px_rgba(0,0,0,0.8)]"
          >
            {/* Input Bar */}
            <div className="flex items-center gap-3 border-b border-white/[0.08] px-4 py-3.5">
              <Search className="h-4 w-4 shrink-0 text-violet-300" />
              <input
                ref={inputRef}
                type="text"
                data-no-focus-ring=""
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search anime, switch genre, run actions, or find on AniList..."
                className="w-full bg-transparent text-sm text-white placeholder-slate-400 focus:outline-none focus-visible:outline-none"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  aria-label="Clear search"
                  className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-white/[0.08] text-slate-300 hover:text-white"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
              <kbd className="hidden rounded-md bg-white/[0.07] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-400 sm:inline">
                ESC
              </kbd>
            </div>

            {/* Results List (zero stagger — high frequency keyboard navigation) */}
            <div ref={listRef} className="flex-1 overflow-y-auto p-2">
              {sections.length === 0 ? (
                <div className="py-12 text-center text-xs text-slate-400">
                  No matching commands or titles.
                </div>
              ) : (
                sections.map((sec) => (
                  <div key={sec.name} className="mb-2 last:mb-0">
                    <p className="px-3 pb-1 pt-2 text-[10px] font-bold uppercase tracking-[0.14em] text-slate-500">
                      {sec.name}
                    </p>
                    <div className="space-y-0.5">
                      {sec.items.map(({ entry, index }) => {
                        const active = index === activeIdx;
                        const Icon = entry.icon;
                        return (
                          <button
                            key={entry.id}
                            data-cmd-idx={index}
                            type="button"
                            onMouseEnter={() => setActiveIdx(index)}
                            onClick={entry.run}
                            className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition-colors duration-100 ${
                              active ? 'bg-violet-500/20 text-white' : 'text-slate-300 hover:bg-white/[0.05]'
                            }`}
                          >
                            {entry.posterUrl ? (
                              <img
                                src={entry.posterUrl}
                                alt=""
                                className="h-9 w-6 shrink-0 rounded-md object-cover ring-1 ring-white/10"
                              />
                            ) : Icon ? (
                              <span
                                className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
                                  active ? 'bg-violet-500/30 text-violet-200' : 'bg-white/[0.05] text-slate-400'
                                }`}
                              >
                                <Icon className="h-4 w-4" />
                              </span>
                            ) : null}

                            <div className="min-w-0 flex-1">
                              <p className="truncate text-xs font-semibold text-white">{entry.label}</p>
                              {entry.subtitle && (
                                <p className="truncate text-[11px] text-slate-400">{entry.subtitle}</p>
                              )}
                            </div>

                            {entry.matchScore !== undefined && (
                              <span className="shrink-0 rounded-full bg-white/[0.08] px-2 py-0.5 text-[11px] font-bold text-violet-200 tabular-nums">
                                {entry.matchScore}%
                              </span>
                            )}
                            {entry.shortcut && (
                              <kbd className="hidden shrink-0 rounded-md bg-white/[0.08] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-300 sm:inline">
                                {entry.shortcut}
                              </kbd>
                            )}
                            {active && (
                              <CornerDownLeft className="hidden h-3.5 w-3.5 shrink-0 text-violet-300 sm:block" />
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))
              )}
            </div>

            {/* Footer Hints */}
            <div className="hidden items-center justify-between border-t border-white/[0.07] bg-white/[0.02] px-4 py-2 text-[11px] text-slate-500 sm:flex">
              <div className="flex items-center gap-3">
                <span>↑↓ Navigate</span>
                <span>↵ Open</span>
                <span>ESC Close</span>
              </div>
              <span>Tip: Press <kbd className="rounded bg-white/[0.07] px-1 font-mono text-[10px] text-slate-300">/</kbd> anywhere</span>
            </div>
          </m.div>
        </m.div>
      )}
    </AnimatePresence>,
    document.body
  );
}
