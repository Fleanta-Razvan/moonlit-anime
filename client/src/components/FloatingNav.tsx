import React, { useEffect, useState } from 'react';
import { m } from 'motion/react';
import { Sparkles, Bookmark, Trophy, Plus, Search, SlidersHorizontal, BarChart3, Server } from 'lucide-react';
import type { AuthUser } from '../types';
import { SPRING_PILL } from '../motion/primitives';
import { UserAvatar } from './settings/SettingsPrimitives';

export type NavTab = 'discover' | 'watchlist' | 'tiers' | 'media' | 'insights' | 'add' | 'account';

const TABS: { id: NavTab; label: string; shortLabel: string; shortcut: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'discover', label: 'Discover', shortLabel: 'Discover', shortcut: '1', icon: Sparkles },
  { id: 'watchlist', label: 'Watchlist', shortLabel: 'List', shortcut: '2', icon: Bookmark },
  { id: 'tiers', label: 'Tier List', shortLabel: 'Tiers', shortcut: '3', icon: Trophy },
  { id: 'media', label: 'Media', shortLabel: 'Media', shortcut: '4', icon: Server },
  { id: 'insights', label: 'Insights', shortLabel: 'Stats', shortcut: '5', icon: BarChart3 },
  { id: 'add', label: 'Add', shortLabel: 'Add', shortcut: '6', icon: Plus },
];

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
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 18);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  // Custom avatar & active-state handled via UserAvatar component below

  return (
    <>
      {/* TOP FLOATING GLASS BAR (Safe-area aware for iOS Dynamic Island / Notch) */}
      <header className="pt-nav-bar pointer-events-none fixed inset-x-0 top-0 z-40 px-3 sm:px-6">
        <div
          className={`ac-glass pointer-events-auto mx-auto flex h-[52px] max-w-6xl items-center justify-between gap-2 rounded-full border px-3 py-1.5 transition-[background-color,border-color,box-shadow] duration-200 sm:h-14 sm:px-4 ${
            scrolled || filtersOpen
              ? 'border-white/[0.12] shadow-[0_14px_40px_rgba(0,0,0,0.55)]'
              : 'border-white/[0.08] shadow-[0_8px_24px_rgba(0,0,0,0.32)]'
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
              className="h-6 w-auto select-none sm:h-7"
            />
          </button>

          {/* Center: Clean Floating Links with layoutId shared pill (sm+) */}
          <nav aria-label="Primary Navigation" className="hidden items-center gap-0.5 sm:flex">
            {TABS.map((t) => {
              const active = activeTab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => onSelectTab(t.id)}
                  className={`ac-press relative isolate inline-flex min-h-[38px] items-center whitespace-nowrap rounded-full px-3 text-[13px] font-semibold transition-colors duration-150 md:px-4 ${
                    active ? 'text-white' : 'text-slate-400 hover:text-slate-100'
                  }`}
                >
                  {active && (
                    <m.span
                      layoutId="moonlit-nav-pill"
                      transition={SPRING_PILL}
                      className="absolute inset-0 z-0 rounded-full bg-white/[0.12] ring-1 ring-inset ring-white/[0.14]"
                    />
                  )}
                  <span className="relative z-10">{t.label}</span>
                </button>
              );
            })}
          </nav>

          {/* Right: Command Search, Filter Drawer Toggle, Avatar */}
          <div className="flex shrink-0 items-center gap-1.5">
            {/* Spotlight Search / Command Trigger */}
            <button
              type="button"
              onClick={onOpenCommand}
              aria-label="Open command search (Ctrl+K)"
              className="ac-press inline-flex h-10 items-center gap-2 rounded-full bg-white/[0.05] px-2.5 text-xs font-medium text-slate-300 ring-1 ring-inset ring-white/[0.08] hover:bg-white/[0.10] hover:text-white lg:px-3.5"
            >
              <Search className="h-4 w-4 text-slate-300" />
              <span className="hidden text-slate-400 lg:inline">Search</span>
              <kbd className="hidden rounded-md bg-white/[0.08] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-300 lg:inline">
                {/Mac|iPhone|iPad/.test(navigator.platform) ? '⌘K' : 'Ctrl K'}
              </kbd>
            </button>

            {/* Slide-Down Glass Filter Drawer Trigger */}
            <button
              type="button"
              onClick={onToggleFilters}
              aria-label="Toggle genre, mood, and dub filters"
              aria-expanded={filtersOpen}
              className={`ac-press relative inline-flex h-10 items-center gap-1.5 rounded-full px-2.5 text-xs font-semibold ring-1 ring-inset transition-colors duration-150 lg:px-3.5 ${
                filtersOpen || activeFilterCount > 0
                  ? 'bg-violet-500/20 text-violet-100 ring-violet-400/40'
                  : 'bg-white/[0.05] text-slate-300 ring-white/[0.08] hover:bg-white/[0.10] hover:text-white'
              }`}
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              <span className="hidden lg:inline">Filters</span>
              {activeFilterCount > 0 && (
                <span className="inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-violet-400 px-1 text-[10px] font-extrabold text-[#060711] tabular-nums">
                  {activeFilterCount}
                </span>
              )}
            </button>

            {/* User Avatar Pill -> Full-Page Account Center */}
            <button
              type="button"
              onClick={onOpenAccount}
              aria-label={`Account Center (${user.display_name})`}
              aria-current={activeTab === 'account' ? 'page' : undefined}
              className={`ac-press flex h-10 w-10 items-center justify-center rounded-full p-0.5 transition-all hover:brightness-110 ${
                activeTab === 'account'
                  ? 'ring-2 ring-violet-400 ring-offset-2 ring-offset-[#060711]'
                  : 'ring-1 ring-inset ring-white/20'
              }`}
            >
              <UserAvatar user={user} size="md" className="h-9 w-9" />
            </button>
          </div>
        </div>
      </header>

      {/* MOBILE FLOATING BOTTOM PILL DOCK (48px+ comfortable targets, safe-area aware) */}
      <nav
        aria-label="Mobile Navigation"
        className="pb-safe pointer-events-none fixed inset-x-0 bottom-0 z-40 px-2.5 pt-2 sm:hidden"
      >
        <div className="ac-glass pointer-events-auto mx-auto grid max-w-md grid-cols-6 gap-0.5 rounded-full border border-white/[0.11] p-1 shadow-[0_18px_45px_rgba(0,0,0,0.7)]">
          {TABS.map((t) => {
            const Icon = t.icon;
            const active = activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => onSelectTab(t.id)}
                className={`ac-press relative isolate flex min-h-[46px] flex-col items-center justify-center gap-0.5 rounded-full text-[9.5px] font-bold transition-colors duration-150 ${
                  active ? 'text-white' : 'text-slate-400'
                }`}
              >
                {active && (
                  <m.span
                    layoutId="moonlit-mobile-nav"
                    transition={SPRING_PILL}
                    className="absolute inset-0 z-0 rounded-full bg-violet-500/25 ring-1 ring-inset ring-violet-400/35"
                  />
                )}
                <Icon className={`relative z-10 h-4 w-4 ${active ? 'text-violet-200' : 'text-slate-400'}`} />
                <span className="relative z-10 truncate">{t.shortLabel}</span>
              </button>
            );
          })}
        </div>
      </nav>
    </>
  );
}
