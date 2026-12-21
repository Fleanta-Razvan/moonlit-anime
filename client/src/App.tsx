import React, { useState, useEffect, useCallback } from 'react';
import { Sparkles, Bookmark, Trophy, Plus, User } from 'lucide-react';
import { api } from './api';
import type { AuthStatus, DiscoverResponse, ScoredAnime } from './types';
import { AuthScreen } from './components/AuthScreen';
import { DiscoverPage } from './pages/DiscoverPage';
import { WatchlistPage } from './pages/WatchlistPage';
import { TierListPage } from './pages/TierListPage';
import { AddAnimePage } from './pages/AddAnimePage';
import { DropModal } from './components/DropModal';
import { AnimeDetailModal } from './components/AnimeDetailModal';
import { AccountModal } from './components/AccountModal';
import { TasteExportModal } from './components/TasteExportModal';

type Tab = 'discover' | 'watchlist' | 'tiers' | 'add';

const TABS: { id: Tab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'discover', label: 'Discover', icon: Sparkles },
  { id: 'watchlist', label: 'Watchlist', icon: Bookmark },
  { id: 'tiers', label: 'Tier List', icon: Trophy },
  { id: 'add', label: 'Add', icon: Plus },
];

export default function App() {
  const [auth, setAuth] = useState<AuthStatus | null>(null);
  const [activeTab, setActiveTab] = useState<Tab>('discover');
  const [discover, setDiscover] = useState<DiscoverResponse | null>(null);
  const [loadingDiscover, setLoadingDiscover] = useState(true);
  const [refreshKey, setRefreshKey] = useState(0);

  // Undo stack for Discover Skips
  const [skipHistory, setSkipHistory] = useState<ScoredAnime[]>([]);

  // Modals
  const [detailId, setDetailId] = useState<number | null>(null);
  const [dropTarget, setDropTarget] = useState<ScoredAnime | null>(null);
  const [accountOpen, setAccountOpen] = useState(false);
  const [tasteExportOpen, setTasteExportOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [appVersion, setAppVersion] = useState<string>('2.3.1');

  useEffect(() => {
    fetch('/api/health')
      .then((r) => r.json())
      .then((h) => {
        if (h?.version) setAppVersion(h.version);
      })
      .catch(() => {});
  }, []);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 2600);
  }, []);

  const checkAuth = useCallback(async () => {
    try {
      const s = await api.getAuthStatus();
      setAuth(s);
    } catch {
      setAuth({ authenticated: false, needsSetup: false, registrationOpen: false, userCount: 0, user: null });
    }
  }, []);

  useEffect(() => {
    checkAuth();
  }, [checkAuth]);

  const loadDiscover = useCallback(async (mood?: string) => {
    setLoadingDiscover(true);
    try {
      const res = await api.getDiscover(mood);
      setDiscover(res);
    } finally {
      setLoadingDiscover(false);
    }
  }, []);

  useEffect(() => {
    if (auth?.authenticated) {
      loadDiscover();
    }
  }, [auth?.authenticated, refreshKey, loadDiscover]);

  const triggerRefresh = useCallback(() => {
    setRefreshKey((k) => k + 1);
  }, []);

  const handleLogout = async () => {
    await api.logout();
    setAccountOpen(false);
    setDiscover(null);
    setSkipHistory([]);
    await checkAuth();
  };

  const handleWatchNow = useCallback(
    async (anime: ScoredAnime) => {
      if (anime.watch_status === 'wishlist') {
        await api.updateAnime(anime.id, { watch_status: 'watching', episodes_watched: 1 });
        showToast(`Started watching "${anime.title}"!`);
        triggerRefresh();
      } else {
        setDetailId(anime.id);
      }
    },
    [showToast, triggerRefresh]
  );

  const handleSkip = useCallback(
    async (anime: ScoredAnime) => {
      setSkipHistory((prev) => [...prev.slice(-12), anime]);
      const res = await api.skipPick(anime.id);
      setDiscover((prev) =>
        prev ? { ...prev, tonightsPick: res.tonightsPick, alternatives: res.alternatives } : prev
      );
      showToast(`Skipped "${anime.title}" — press U to undo`);
    },
    [showToast]
  );

  const handleUndoSkip = useCallback(async () => {
    if (!skipHistory.length) return;
    const prevAnime = skipHistory[skipHistory.length - 1];
    setSkipHistory((s) => s.slice(0, -1));
    const res = await api.unskipPick(prevAnime.id);
    setDiscover((prev) =>
      prev ? { ...prev, tonightsPick: res.tonightsPick, alternatives: res.alternatives } : prev
    );
    showToast(`Restored "${prevAnime.title}" to Tonight’s Pick`);
  }, [skipHistory, showToast]);

  const handleResetSkips = useCallback(async () => {
    setSkipHistory([]);
    const res = await api.resetSkips();
    setDiscover((prev) =>
      prev ? { ...prev, tonightsPick: res.tonightsPick, alternatives: res.alternatives } : prev
    );
    showToast('Reset skipped picks');
  }, [showToast]);

  // Global Keyboard Shortcuts (Desktop Ease of Use!)
  useEffect(() => {
    if (!auth?.authenticated) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement) {
        return;
      }

      if (e.key === 'Escape') {
        if (dropTarget) setDropTarget(null);
        else if (detailId) setDetailId(null);
        else if (tasteExportOpen) setTasteExportOpen(false);
        else if (accountOpen) setAccountOpen(false);
        return;
      }

      // Skip other shortcuts while a modal is open
      if (dropTarget || detailId || accountOpen || tasteExportOpen) return;

      if (e.key === '1') setActiveTab('discover');
      else if (e.key === '2') setActiveTab('watchlist');
      else if (e.key === '3') setActiveTab('tiers');
      else if (e.key === '4') setActiveTab('add');
      else if (activeTab === 'discover' && discover?.tonightsPick) {
        const k = e.key.toLowerCase();
        if (k === 'n') handleSkip(discover.tonightsPick);
        else if (k === 'w') handleWatchNow(discover.tonightsPick);
        else if (k === 'd') setDropTarget(discover.tonightsPick);
        else if (k === 'u' || ((e.ctrlKey || e.metaKey) && k === 'z')) {
          if (skipHistory.length > 0) {
            e.preventDefault();
            handleUndoSkip();
          }
        }
      }
    };

    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [
    auth?.authenticated,
    activeTab,
    discover?.tonightsPick,
    dropTarget,
    detailId,
    accountOpen,
    tasteExportOpen,
    skipHistory.length,
    handleSkip,
    handleWatchNow,
    handleUndoSkip,
  ]);

  if (!auth) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-[#07090D] text-sm text-slate-400">
        <img src="/logo-symbol-white.svg" alt="Moonlit Anime" className="h-10 w-10 animate-pulse opacity-85" />
        <span>Loading Moonlit Anime...</span>
      </div>
    );
  }

  if (!auth.authenticated || !auth.user) {
    return (
      <AuthScreen
        status={auth}
        onAuthenticated={async (user) => {
          setAuth({ ...auth, authenticated: true, needsSetup: false, user });
          showToast(`Welcome, ${user.display_name}!`);
        }}
      />
    );
  }

  return (
    <div className="mobile-page-pb min-h-[100dvh] bg-[#07090D] text-slate-100 sm:pb-0">
      {/* Sleek Glassmorphic Top Header (Safe-Area Aware for iOS Dynamic Island / Notch) */}
      <header className="pt-safe sticky top-0 z-30 border-b border-white/[0.07] bg-[#07090D]/85 backdrop-blur-xl">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-4 px-4 sm:h-16 sm:px-6">
          {/* Brand */}
          <button
            type="button"
            onClick={() => setActiveTab('discover')}
            className="ac-press flex items-center gap-2 text-left"
          >
            <img
              src="/logo-horizontal-white.svg"
              alt="Moonlit Anime"
              className="h-7 w-auto select-none sm:h-8"
            />
            <span className="rounded-full bg-white/[0.07] px-2 py-0.5 font-mono text-[10px] font-semibold text-slate-400 ring-1 ring-inset ring-white/10">
              v{appVersion}
            </span>
          </button>

          {/* Desktop 4 Razor-Focused Center Tabs */}
          <nav className="hidden items-center gap-1 rounded-full bg-white/[0.04] p-1 ring-1 ring-inset ring-white/[0.08] sm:flex">
            {TABS.map((t) => {
              const Icon = t.icon;
              const active = activeTab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => {
                    setActiveTab(t.id);
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                  className={`ac-press inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-semibold transition ${
                    active ? 'bg-white text-[#07090D] shadow' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span>{t.label}</span>
                </button>
              );
            })}
          </nav>

          {/* User Profile Button */}
          <button
            type="button"
            onClick={() => setAccountOpen(true)}
            className="ac-press inline-flex min-h-[36px] items-center gap-2 rounded-full bg-white/[0.05] px-3 py-1.5 text-xs font-semibold text-slate-200 ring-1 ring-inset ring-white/10 hover:bg-white/[0.12]"
          >
            <User className="h-3.5 w-3.5 text-indigo-300" />
            <span>{auth.user.display_name}</span>
          </button>
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-9">
        {activeTab === 'discover' && (
          <DiscoverPage
            data={discover}
            loading={loadingDiscover}
            canUndoSkip={skipHistory.length > 0}
            onChangeMood={(mood) => loadDiscover(mood)}
            onWatchNow={handleWatchNow}
            onSkip={handleSkip}
            onUndoSkip={handleUndoSkip}
            onResetSkips={handleResetSkips}
            onOpenDrop={(a) => setDropTarget(a)}
            onOpenDetail={(a) => setDetailId(a.id)}
            onRefreshAll={triggerRefresh}
            onNavigate={(tab) => {
              setActiveTab(tab);
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
          />
        )}

        {activeTab === 'watchlist' && (
          <WatchlistPage
            refreshKey={refreshKey}
            onOpenDetail={(a) => setDetailId(a.id)}
            onOpenDrop={(a) => setDropTarget(a)}
            onWatchNow={handleWatchNow}
            onDealbreakersChanged={triggerRefresh}
          />
        )}

        {activeTab === 'tiers' && (
          <TierListPage
            user={auth.user}
            refreshKey={refreshKey}
            onOpenDetail={(a) => setDetailId(a.id)}
            onOpenTasteExport={() => setTasteExportOpen(true)}
            onTierChanged={(msg) => {
              if (msg) showToast(msg);
              triggerRefresh();
            }}
          />
        )}

        {activeTab === 'add' && (
          <AddAnimePage
            onAdded={(a) => {
              showToast(`Added "${a.title}"!`);
              triggerRefresh();
            }}
          />
        )}
      </main>

      {/* Mobile Fixed Bottom Navigation Bar (44px+ Touch Targets, Safe Area Aware) */}
      <nav
        aria-label="Mobile Navigation"
        className="pb-safe fixed bottom-0 left-0 right-0 z-40 grid grid-cols-4 border-t border-white/10 bg-[#0A0E16]/95 px-2 pt-1.5 backdrop-blur-xl sm:hidden"
      >
        {TABS.map((t) => {
          const Icon = t.icon;
          const active = activeTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => {
                setActiveTab(t.id);
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              className={`ac-press flex min-h-[48px] flex-col items-center justify-center gap-1 rounded-xl text-[10px] font-bold transition ${
                active ? 'text-white' : 'text-slate-500'
              }`}
            >
              <div
                className={`flex h-7 w-11 items-center justify-center rounded-full transition ${
                  active ? 'bg-indigo-500/25 text-indigo-300' : ''
                }`}
              >
                <Icon className="h-4 w-4" />
              </div>
              <span>{t.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Modals */}
      <DropModal
        anime={dropTarget}
        chips={discover?.dropReasonChips || []}
        onClose={() => setDropTarget(null)}
        onDropped={(title) => {
          showToast(`Dropped "${title}" — engine updated & picks re-ranked!`);
          triggerRefresh();
        }}
      />

      <AnimeDetailModal
        animeId={detailId}
        onClose={() => setDetailId(null)}
        onUpdated={triggerRefresh}
        onOpenDrop={(a) => setDropTarget(a)}
      />

      <AccountModal
        open={accountOpen}
        user={auth.user}
        onClose={() => setAccountOpen(false)}
        onLogout={handleLogout}
        onChanged={triggerRefresh}
        onOpenTasteExport={() => setTasteExportOpen(true)}
      />

      <TasteExportModal
        open={tasteExportOpen}
        onClose={() => setTasteExportOpen(false)}
      />

      {/* Toast */}
      {toast && (
        <div className="ac-toast-enter mobile-above-nav fixed left-1/2 z-50 -translate-x-1/2 whitespace-nowrap rounded-full border border-white/15 bg-[#141926]/95 px-5 py-2.5 text-xs font-semibold text-white shadow-2xl backdrop-blur-xl sm:bottom-6 sm:left-auto sm:right-6 sm:translate-x-0">
          {toast}
        </div>
      )}
    </div>
  );
}
