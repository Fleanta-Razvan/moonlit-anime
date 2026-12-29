import React, { useEffect, useRef, useState } from 'react';
import { m, AnimatePresence, useReducedMotion } from 'motion/react';
import {
  Sparkles,
  Bookmark,
  Trophy,
  Plus,
  Search,
  SlidersHorizontal,
  BarChart3,
  Server,
  Users,
  Workflow,
  LayoutGrid,
  X,
  UserCircle2,
  Check,
} from 'lucide-react';
import type { AuthUser } from '../types';
import { EASE_OUT, SPRING_PILL } from '../motion/primitives';
import { UserAvatar } from './settings/SettingsPrimitives';

export type NavTab =
  | 'discover'
  | 'watchlist'
  | 'tiers'
  | 'media'
  | 'insights'
  | 'social'
  | 'automations'
  | 'add'
  | 'account';

const CORE_TABS: {
  id: NavTab;
  label: string;
  shortLabel: string;
  shortcut: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  { id: 'discover', label: 'Discover', shortLabel: 'Discover', shortcut: '1', icon: Sparkles },
  { id: 'watchlist', label: 'Watchlist', shortLabel: 'List', shortcut: '2', icon: Bookmark },
  { id: 'tiers', label: 'Tiers', shortLabel: 'Tiers', shortcut: '3', icon: Trophy },
  { id: 'insights', label: 'Insights', shortLabel: 'Insights', shortcut: '4', icon: BarChart3 },
];

const HUB_WORKSPACES: {
  id: NavTab;
  label: string;
  desc: string;
  icon: React.ComponentType<{ className?: string }>;
  mobileOnly?: boolean;
}[] = [
  { id: 'media', label: 'Media Center', desc: 'Plex, Jellyfin, Emby, Sonarr & Radarr', icon: Server },
  { id: 'social', label: 'Friends & Lists', desc: 'Opt-in profiles & shared watchlists', icon: Users },
  { id: 'automations', label: 'Automations', desc: 'Safe trigger-to-action library flows', icon: Workflow },
  { id: 'add', label: 'Add Anime', desc: 'Search AniList & add to library', icon: Plus, mobileOnly: true },
  { id: 'account', label: 'Account & Plugins', desc: 'Profile, appearance, backups & plugins', icon: UserCircle2 },
];

const HUB_TAB_IDS = new Set<NavTab>(['media', 'social', 'automations']);
const MOBILE_HUB_TAB_IDS = new Set<NavTab>(['media', 'social', 'automations', 'add', 'account']);

interface Props {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  user: AuthUser;
  filtersOpen: boolean;
  activeFilterCount: number;
  onToggleFilters: () => void;
  onOpenCommand: () => void;
  onOpenAccount: () => void;
}

export function FloatingNav({
  activeTab,
  onSelectTab,
  user,
  filtersOpen,
  activeFilterCount,
  onToggleFilters,
  onOpenCommand,
  onOpenAccount,
}: Props) {
  const reduce = useReducedMotion();
  const [scrolled, setScrolled] = useState(false);
  const [desktopHubOpen, setDesktopHubOpen] = useState(false);
  const [mobileHubOpen, setMobileHubOpen] = useState(false);
  const desktopHubRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 14);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    if (!desktopHubOpen && !mobileHubOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setDesktopHubOpen(false);
        setMobileHubOpen(false);
      }
    };
    const onPointerDown = (e: MouseEvent) => {
      if (desktopHubOpen && !desktopHubRef.current?.contains(e.target as Node)) {
        setDesktopHubOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onPointerDown);
    return () => {
      window.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onPointerDown);
    };
  }, [desktopHubOpen, mobileHubOpen]);

  const isDesktopHubActive = HUB_TAB_IDS.has(activeTab);
  const isMobileHubActive = MOBILE_HUB_TAB_IDS.has(activeTab);

  // Single active mobile indicator slot so layoutId never collides between two tabs
  const activeMobileSlot: NavTab | 'hub' = mobileHubOpen
    ? 'hub'
    : isMobileHubActive
    ? 'hub'
    : activeTab;

  return (
    <>
      {/* ==================== MOBILE NATIVE TOP BAR (< sm) ==================== */}
      <header className="ac-mobile-bar pt-safe fixed inset-x-0 top-0 z-40 border-b border-white/[0.06] sm:hidden">
        <div className="flex h-[52px] items-center justify-between gap-2 px-4">
          <button
            type="button"
            onClick={() => {
              setMobileHubOpen(false);
              onSelectTab('discover');
            }}
            aria-label="Moonlit Anime Home"
            className="ac-press flex min-h-[40px] shrink-0 items-center"
          >
            <img
              src="/logo-horizontal-white.svg"
              alt="Moonlit Anime"
              className="h-[22px] w-auto select-none"
            />
          </button>

          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              onClick={onOpenCommand}
              aria-label="Search library and commands"
              className="ac-press flex h-10 w-10 items-center justify-center rounded-full text-slate-300 active:bg-white/[0.08]"
            >
              <Search className="h-[18px] w-[18px]" />
            </button>

            <button
              type="button"
              onClick={onToggleFilters}
              aria-label="Toggle genre, mood, and dub filters"
              aria-expanded={filtersOpen}
              className={`ac-press relative flex h-10 w-10 items-center justify-center rounded-full transition-colors ${
                filtersOpen || activeFilterCount > 0
                  ? 'bg-violet-500/18 text-violet-200'
                  : 'text-slate-300 active:bg-white/[0.08]'
              }`}
            >
              <SlidersHorizontal className="h-[18px] w-[18px]" />
              {activeFilterCount > 0 && (
                <span className="absolute right-1.5 top-1.5 inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-violet-400 px-1 text-[9px] font-bold text-[#060711] tabular-nums">
                  {activeFilterCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => {
                setMobileHubOpen(false);
                onSelectTab('add');
              }}
              aria-label="Add anime"
              className={`ac-press flex h-10 w-10 items-center justify-center rounded-full transition-colors ${
                activeTab === 'add'
                  ? 'bg-white text-[#060711]'
                  : 'text-slate-300 active:bg-white/[0.08]'
              }`}
            >
              <Plus className="h-[19px] w-[19px]" />
            </button>

            <button
              type="button"
              onClick={() => {
                setMobileHubOpen(false);
                onOpenAccount();
              }}
              aria-label={`Account Center (${user.display_name})`}
              aria-current={activeTab === 'account' ? 'page' : undefined}
              className={`ac-press ml-0.5 flex h-9 w-9 items-center justify-center rounded-full p-0.5 ${
                activeTab === 'account'
                  ? 'ring-2 ring-violet-400 ring-offset-2 ring-offset-[#080A16]'
                  : 'ring-1 ring-inset ring-white/15'
              }`}
            >
              <UserAvatar user={user} size="md" className="h-8 w-8" />
            </button>
          </div>
        </div>
      </header>

      {/* ==================== DESKTOP FLOATING GLASS BAR (sm+) ==================== */}
      <header className="pt-nav-bar pointer-events-none fixed inset-x-0 top-0 z-40 hidden px-6 sm:block">
        <div
          className={`ac-glass pointer-events-auto mx-auto flex h-14 max-w-5xl items-center justify-between gap-3 rounded-full border px-4 py-1.5 transition-[background-color,border-color,box-shadow] duration-200 ${
            scrolled || filtersOpen || desktopHubOpen
              ? 'border-white/[0.12] shadow-[0_14px_40px_rgba(0,0,0,0.55)]'
              : 'border-white/[0.08] shadow-[0_8px_24px_rgba(0,0,0,0.30)]'
          }`}
        >
          {/* Left: Moonlit Brand */}
          <button
            type="button"
            onClick={() => onSelectTab('discover')}
            aria-label="Moonlit Anime Home"
            className="ac-press flex min-h-[40px] shrink-0 items-center gap-2 rounded-full pl-1 pr-2"
          >
            <img
              src="/logo-horizontal-white.svg"
              alt="Moonlit Anime"
              className="h-[26px] w-auto select-none"
            />
          </button>

          {/* Center: 4 Clean Core Destinations */}
          <nav aria-label="Primary Navigation" className="flex items-center gap-1">
            {CORE_TABS.map((t) => {
              const active = activeTab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => {
                    setDesktopHubOpen(false);
                    onSelectTab(t.id);
                  }}
                  className={`ac-press relative isolate inline-flex min-h-[36px] items-center whitespace-nowrap rounded-full px-3.5 text-[13px] font-medium transition-colors duration-150 ${
                    active ? 'text-white' : 'text-slate-400 hover:text-slate-100'
                  }`}
                >
                  {active && (
                    <m.span
                      layoutId="moonlit-nav-pill"
                      transition={SPRING_PILL}
                      className="absolute inset-0 z-0 rounded-full bg-white/[0.11] ring-1 ring-inset ring-white/[0.12]"
                    />
                  )}
                  <span className="relative z-10">{t.label}</span>
                </button>
              );
            })}
          </nav>

          {/* Right: Add, Search, Filters, Workspaces Hub, Avatar */}
          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                setDesktopHubOpen(false);
                onSelectTab('add');
              }}
              aria-label="Add anime to library"
              className={`ac-press inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-xs font-medium ring-1 ring-inset transition-colors ${
                activeTab === 'add'
                  ? 'bg-white text-[#060711] ring-white'
                  : 'bg-white/[0.05] text-slate-200 ring-white/[0.08] hover:bg-white/[0.10] hover:text-white'
              }`}
            >
              <Plus className="h-3.5 w-3.5" />
              <span className="hidden md:inline">Add</span>
            </button>

            <button
              type="button"
              onClick={onOpenCommand}
              aria-label="Open command search (Ctrl+K)"
              className="ac-press inline-flex h-9 items-center gap-2 rounded-full bg-white/[0.05] px-3 text-xs font-medium text-slate-300 ring-1 ring-inset ring-white/[0.08] hover:bg-white/[0.10] hover:text-white"
            >
              <Search className="h-3.5 w-3.5 text-slate-300" />
              <span className="hidden text-slate-400 lg:inline">Search</span>
              <kbd className="hidden rounded bg-white/[0.08] px-1.5 py-0.5 font-mono text-[10px] text-slate-300 lg:inline">
                {/Mac|iPhone|iPad/.test(navigator.platform) ? '⌘K' : 'Ctrl K'}
              </kbd>
            </button>

            <button
              type="button"
              onClick={onToggleFilters}
              aria-label="Toggle genre, mood, and dub filters"
              aria-expanded={filtersOpen}
              className={`ac-press relative inline-flex h-9 items-center gap-1.5 rounded-full px-2.5 text-xs font-medium ring-1 ring-inset transition-colors ${
                filtersOpen || activeFilterCount > 0
                  ? 'bg-violet-500/20 text-violet-100 ring-violet-400/35'
                  : 'bg-white/[0.05] text-slate-300 ring-white/[0.08] hover:bg-white/[0.10] hover:text-white'
              }`}
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              {activeFilterCount > 0 && (
                <span className="inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-violet-400 px-1 text-[10px] font-bold text-[#060711] tabular-nums">
                  {activeFilterCount}
                </span>
              )}
            </button>

            {/* Desktop Workspaces / Hub Popover */}
            <div ref={desktopHubRef} className="relative">
              <button
                type="button"
                onClick={() => setDesktopHubOpen((v) => !v)}
                aria-label="Open workspaces menu"
                aria-expanded={desktopHubOpen}
                className={`ac-press inline-flex h-9 items-center gap-1.5 rounded-full px-2.5 text-xs font-medium ring-1 ring-inset transition-colors ${
                  desktopHubOpen || isDesktopHubActive
                    ? 'bg-white/[0.14] text-white ring-white/[0.18]'
                    : 'bg-white/[0.05] text-slate-300 ring-white/[0.08] hover:bg-white/[0.10] hover:text-white'
                }`}
              >
                <LayoutGrid className="h-3.5 w-3.5" />
                <span className="hidden lg:inline">Hub</span>
              </button>

              <AnimatePresence>
                {desktopHubOpen && (
                  <m.div
                    initial={reduce ? { opacity: 0 } : { opacity: 0, y: 6, scale: 0.98 }}
                    animate={reduce ? { opacity: 1 } : { opacity: 1, y: 0, scale: 1 }}
                    exit={reduce ? { opacity: 0 } : { opacity: 0, y: 4, scale: 0.98 }}
                    transition={{ duration: 0.16, ease: EASE_OUT }}
                    className="ac-glass-heavy absolute right-0 top-12 z-50 w-72 overflow-hidden rounded-2xl border border-white/[0.12] p-1.5 shadow-[0_24px_60px_rgba(0,0,0,0.72)]"
                  >
                    <div className="px-3 py-2 text-[11px] font-medium text-slate-400">
                      Workspaces
                    </div>
                    <div className="divide-y divide-white/[0.05]">
                      {HUB_WORKSPACES.filter((w) => !w.mobileOnly).map((item) => {
                        const Icon = item.icon;
                        const active = activeTab === item.id;
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => {
                              setDesktopHubOpen(false);
                              onSelectTab(item.id);
                            }}
                            className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition-colors ${
                              active ? 'bg-white/[0.09] text-white' : 'text-slate-200 hover:bg-white/[0.05]'
                            }`}
                          >
                            <Icon className={`h-4 w-4 shrink-0 ${active ? 'text-violet-300' : 'text-slate-400'}`} />
                            <div className="min-w-0 flex-1">
                              <div className="text-xs font-medium text-white">{item.label}</div>
                              <div className="truncate text-[11px] text-slate-400">{item.desc}</div>
                            </div>
                            {active && <Check className="h-3.5 w-3.5 shrink-0 text-violet-300" />}
                          </button>
                        );
                      })}
                    </div>
                  </m.div>
                )}
              </AnimatePresence>
            </div>

            <button
              type="button"
              onClick={() => {
                setDesktopHubOpen(false);
                onOpenAccount();
              }}
              aria-label={`Account Center (${user.display_name})`}
              aria-current={activeTab === 'account' ? 'page' : undefined}
              className={`ac-press flex h-9 w-9 items-center justify-center rounded-full p-0.5 transition-all hover:brightness-110 ${
                activeTab === 'account'
                  ? 'ring-2 ring-violet-400 ring-offset-2 ring-offset-[#060711]'
                  : 'ring-1 ring-inset ring-white/20'
              }`}
            >
              <UserAvatar user={user} size="md" className="h-8 w-8" />
            </button>
          </div>
        </div>
      </header>

      {/* ==================== MOBILE HUB BOTTOM SHEET ==================== */}
      <AnimatePresence>
        {mobileHubOpen && (
          <div className="fixed inset-0 z-50 sm:hidden">
            <m.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.16, ease: EASE_OUT }}
              onClick={() => setMobileHubOpen(false)}
              className="absolute inset-0 touch-none bg-black/75 backdrop-blur-[2px]"
            />
            <m.div
              initial={reduce ? { opacity: 0 } : { y: '100%' }}
              animate={reduce ? { opacity: 1 } : { y: 0 }}
              exit={reduce ? { opacity: 0 } : { y: '100%' }}
              transition={reduce ? { duration: 0.14 } : { duration: 0.24, ease: EASE_OUT }}
              className="pb-safe ac-scroll-contain absolute inset-x-0 bottom-0 max-h-[82dvh] overflow-y-auto rounded-t-[24px] border-t border-white/[0.12] bg-[#0B0D1C] px-4 pt-3 shadow-[0_-24px_60px_rgba(0,0,0,0.8)]"
            >
              <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-white/20" />
              <div className="mb-2 flex items-center justify-between px-1">
                <span className="text-sm font-semibold text-white">Workspaces</span>
                <button
                  type="button"
                  onClick={() => setMobileHubOpen(false)}
                  aria-label="Close workspaces"
                  className="ac-press flex h-9 w-9 items-center justify-center rounded-full text-slate-400 active:bg-white/[0.08] active:text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="divide-y divide-white/[0.06] pb-3">
                {HUB_WORKSPACES.map((item) => {
                  const Icon = item.icon;
                  const active = activeTab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setMobileHubOpen(false);
                        onSelectTab(item.id);
                      }}
                      className={`ac-press flex min-h-[56px] w-full items-center gap-3.5 px-2 py-3 text-left transition-colors ${
                        active ? 'text-white' : 'text-slate-200 active:bg-white/[0.04]'
                      }`}
                    >
                      <span
                        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                          active ? 'bg-violet-500/20 text-violet-300' : 'bg-white/[0.05] text-slate-400'
                        }`}
                      >
                        <Icon className="h-[18px] w-[18px]" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="text-[14px] font-medium text-white">{item.label}</div>
                        <div className="truncate text-xs text-slate-400">{item.desc}</div>
                      </div>
                      {active && <Check className="h-4 w-4 shrink-0 text-violet-300" />}
                    </button>
                  );
                })}
              </div>
            </m.div>
          </div>
        )}
      </AnimatePresence>

      {/* ==================== MOBILE NATIVE DOCKED BOTTOM TAB BAR ==================== */}
      <nav
        aria-label="Mobile Navigation"
        className="ac-mobile-bar pb-safe-flush fixed inset-x-0 bottom-0 z-40 border-t border-white/[0.08] sm:hidden"
      >
        <div className="mx-auto grid h-[56px] max-w-lg grid-cols-5">
          {CORE_TABS.map((t) => {
            const Icon = t.icon;
            const active = activeMobileSlot === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  setMobileHubOpen(false);
                  onSelectTab(t.id);
                }}
                aria-current={active ? 'page' : undefined}
                className={`ac-press relative flex min-h-[56px] flex-col items-center justify-center gap-1 transition-colors duration-150 ${
                  active ? 'text-white' : 'text-slate-400'
                }`}
              >
                {active && (
                  <m.span
                    layoutId="moonlit-mobile-tab-bar"
                    transition={SPRING_PILL}
                    className="absolute top-0 h-[2px] w-8 rounded-b-full bg-violet-400"
                  />
                )}
                <Icon className={`h-[19px] w-[19px] ${active ? 'text-violet-300' : 'text-slate-400'}`} />
                <span className="text-[10.5px] font-medium leading-none">{t.shortLabel}</span>
              </button>
            );
          })}

          <button
            type="button"
            onClick={() => setMobileHubOpen((v) => !v)}
            aria-expanded={mobileHubOpen}
            className={`ac-press relative flex min-h-[56px] flex-col items-center justify-center gap-1 transition-colors duration-150 ${
              activeMobileSlot === 'hub' ? 'text-white' : 'text-slate-400'
            }`}
          >
            {activeMobileSlot === 'hub' && (
              <m.span
                layoutId="moonlit-mobile-tab-bar"
                transition={SPRING_PILL}
                className="absolute top-0 h-[2px] w-8 rounded-b-full bg-violet-400"
              />
            )}
            <LayoutGrid
              className={`h-[19px] w-[19px] ${activeMobileSlot === 'hub' ? 'text-violet-300' : 'text-slate-400'}`}
            />
            <span className="text-[10.5px] font-medium leading-none">Hub</span>
          </button>
        </div>
      </nav>
    </>
  );
}
