import React, { useEffect, useState } from 'react';
import { m, AnimatePresence } from 'motion/react';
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
  Menu,
  X,
  UserCircle2,
} from 'lucide-react';
import type { AuthUser } from '../types';
import { SPRING_PILL } from '../motion/primitives';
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

const DESKTOP_TABS: {
  id: NavTab;
  label: string;
  shortLabel: string;
  shortcut: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  { id: 'discover', label: 'Discover', shortLabel: 'Discover', shortcut: '1', icon: Sparkles },
  { id: 'watchlist', label: 'Watchlist', shortLabel: 'List', shortcut: '2', icon: Bookmark },
  { id: 'tiers', label: 'Tiers', shortLabel: 'Tiers', shortcut: '3', icon: Trophy },
  { id: 'media', label: 'Media', shortLabel: 'Media', shortcut: '4', icon: Server },
  { id: 'insights', label: 'Insights', shortLabel: 'Stats', shortcut: '5', icon: BarChart3 },
  { id: 'social', label: 'Social', shortLabel: 'Social', shortcut: '6', icon: Users },
  { id: 'automations', label: 'Flows', shortLabel: 'Flows', shortcut: '7', icon: Workflow },
  { id: 'add', label: 'Add', shortLabel: 'Add', shortcut: '8', icon: Plus },
];

const MOBILE_PRIMARY_TABS = DESKTOP_TABS.filter((t) =>
  ['discover', 'watchlist', 'tiers', 'insights'].includes(t.id)
);

const MOBILE_MORE_TABS: {
  id: NavTab;
  label: string;
  desc: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  { id: 'add', label: 'Add Anime', desc: 'Search AniList & add to library', icon: Plus },
  { id: 'media', label: 'Media Center', desc: 'Plex, Jellyfin, Emby, Sonarr & Radarr', icon: Server },
  { id: 'social', label: 'Friends & Shared Lists', desc: 'Opt-in profiles & collaborative lists', icon: Users },
  { id: 'automations', label: 'Visual Automations', desc: 'Trigger → Condition → Action workflows', icon: Workflow },
  { id: 'account', label: 'Account & Plugins', desc: 'Profile, privacy, backups & plugins', icon: UserCircle2 },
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
  const [mobileMoreOpen, setMobileMoreOpen] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 18);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const isMoreActive = ['media', 'social', 'automations', 'add', 'account'].includes(activeTab);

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
          <nav aria-label="Primary Navigation" className="hidden items-center gap-0.5 overflow-x-auto sm:flex">
            {DESKTOP_TABS.map((t) => {
              const active = activeTab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => onSelectTab(t.id)}
                  className={`ac-press relative isolate inline-flex min-h-[36px] items-center whitespace-nowrap rounded-full px-2.5 text-[12.5px] font-semibold transition-colors duration-150 lg:px-3.5 ${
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
            <button
              type="button"
              onClick={onOpenCommand}
              aria-label="Open command search (Ctrl+K)"
              className="ac-press inline-flex h-10 items-center gap-2 rounded-full bg-white/[0.05] px-2.5 text-xs font-medium text-slate-300 ring-1 ring-inset ring-white/[0.08] hover:bg-white/[0.10] hover:text-white xl:px-3.5"
            >
              <Search className="h-4 w-4 text-slate-300" />
              <span className="hidden text-slate-400 xl:inline">Search</span>
              <kbd className="hidden rounded-md bg-white/[0.08] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-300 xl:inline">
                {/Mac|iPhone|iPad/.test(navigator.platform) ? '⌘K' : 'Ctrl K'}
              </kbd>
            </button>

            <button
              type="button"
              onClick={onToggleFilters}
              aria-label="Toggle genre, mood, and dub filters"
              aria-expanded={filtersOpen}
              className={`ac-press relative inline-flex h-10 items-center gap-1.5 rounded-full px-2.5 text-xs font-semibold ring-1 ring-inset transition-colors duration-150 xl:px-3.5 ${
                filtersOpen || activeFilterCount > 0
                  ? 'bg-violet-500/20 text-violet-100 ring-violet-400/40'
                  : 'bg-white/[0.05] text-slate-300 ring-white/[0.08] hover:bg-white/[0.10] hover:text-white'
              }`}
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              <span className="hidden xl:inline">Filters</span>
              {activeFilterCount > 0 && (
                <span className="inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-violet-400 px-1 text-[10px] font-extrabold text-[#060711] tabular-nums">
                  {activeFilterCount}
                </span>
              )}
            </button>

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

      {/* MOBILE "MORE" DRAWER SHEET (Keeps mobile bottom dock uncluttered with 5 comfortable 48px+ targets) */}
      <AnimatePresence>
        {mobileMoreOpen && (
          <div className="fixed inset-0 z-50 sm:hidden">
            <m.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setMobileMoreOpen(false)}
              className="absolute inset-0 bg-black/75 backdrop-blur-sm"
            />
            <m.div
              initial={{ y: '100%' }}
              animate={{ y: 0 }}
              exit={{ y: '100%' }}
              transition={{ type: 'spring', stiffness: 360, damping: 34 }}
              className="pb-safe absolute inset-x-0 bottom-0 rounded-t-[28px] border-t border-white/[0.14] bg-[#0B0D1C] px-4 pt-3 shadow-[0_-24px_60px_rgba(0,0,0,0.8)]"
            >
              <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-white/20" />
              <div className="mb-3 flex items-center justify-between">
                <span className="text-xs font-bold uppercase tracking-wider text-slate-400">More Workspaces</span>
                <button
                  type="button"
                  onClick={() => setMobileMoreOpen(false)}
                  aria-label="Close menu"
                  className="flex h-9 w-9 items-center justify-center rounded-full bg-white/[0.06] text-slate-300"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="space-y-2 pb-4">
                {MOBILE_MORE_TABS.map((item) => {
                  const Icon = item.icon;
                  const active = activeTab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setMobileMoreOpen(false);
                        onSelectTab(item.id);
                      }}
                      className={`ac-press flex min-h-[54px] w-full items-center gap-3 rounded-2xl border px-3.5 py-2.5 text-left ${
                        active
                          ? 'border-violet-400/50 bg-violet-500/20 text-white'
                          : 'border-white/[0.08] bg-white/[0.03] text-slate-200'
                      }`}
                    >
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/[0.07]">
                        <Icon className="h-4 w-4 text-violet-300" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-bold">{item.label}</div>
                        <div className="truncate text-[11px] text-slate-400">{item.desc}</div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </m.div>
          </div>
        )}
      </AnimatePresence>

      {/* MOBILE FLOATING BOTTOM PILL DOCK (5 spacious 48px+ touch targets, safe-area aware) */}
      <nav
        aria-label="Mobile Navigation"
        className="pb-safe pointer-events-none fixed inset-x-0 bottom-0 z-40 px-3 pt-2 sm:hidden"
      >
        <div className="ac-glass pointer-events-auto mx-auto grid max-w-md grid-cols-5 gap-1 rounded-full border border-white/[0.11] p-1 shadow-[0_18px_45px_rgba(0,0,0,0.7)]">
          {MOBILE_PRIMARY_TABS.map((t) => {
            const Icon = t.icon;
            const active = activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  setMobileMoreOpen(false);
                  onSelectTab(t.id);
                }}
                className={`ac-press relative isolate flex min-h-[48px] flex-col items-center justify-center gap-0.5 rounded-full text-[10px] font-bold transition-colors duration-150 ${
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

          <button
            type="button"
            onClick={() => setMobileMoreOpen((v) => !v)}
            aria-expanded={mobileMoreOpen}
            className={`ac-press relative isolate flex min-h-[48px] flex-col items-center justify-center gap-0.5 rounded-full text-[10px] font-bold transition-colors duration-150 ${
              isMoreActive || mobileMoreOpen ? 'text-white' : 'text-slate-400'
            }`}
          >
            {(isMoreActive || mobileMoreOpen) && (
              <m.span
                layoutId="moonlit-mobile-nav"
                transition={SPRING_PILL}
                className="absolute inset-0 z-0 rounded-full bg-violet-500/25 ring-1 ring-inset ring-violet-400/35"
              />
            )}
            <Menu className={`relative z-10 h-4 w-4 ${isMoreActive || mobileMoreOpen ? 'text-violet-200' : 'text-slate-400'}`} />
            <span className="relative z-10 truncate">More</span>
          </button>
        </div>
      </nav>
    </>
  );
}
