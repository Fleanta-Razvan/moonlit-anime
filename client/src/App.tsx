import React, { useState, useEffect, useLayoutEffect, useCallback, useRef } from 'react';
import { api } from './api';
import type { AuthStatus, DiscoverResponse, ScoredAnime, TierKey, WatchStatus, WatchlistResponse } from './types';
import { useSwrCache, invalidateCache } from './hooks/useSwrCache';
import { AuthScreen } from './components/AuthScreen';
import { FloatingNav, type NavTab } from './components/FloatingNav';
import { FilterDrawer } from './components/FilterDrawer';
import { CommandMenu } from './components/CommandMenu';
import { ToastHost, type ToastItem } from './components/ToastHost';
import { DiscoverPage, type DiscoverSubView } from './pages/DiscoverPage';
import { WatchlistPage } from './pages/WatchlistPage';
import { TierListPage } from './pages/TierListPage';
import { AddAnimePage } from './pages/AddAnimePage';
import { AccountCenterPage } from './pages/AccountCenterPage';
import { DropModal } from './components/DropModal';
import { AnimeDetailModal } from './components/AnimeDetailModal';
import { TasteExportModal } from './components/TasteExportModal';

function readInitialTab(): NavTab {
  if (typeof window === 'undefined') return 'discover';
  const hash = window.location.hash.replace('#', '');
  if (hash === 'watchlist' || hash === 'tiers' || hash === 'add' || hash === 'discover' || hash === 'account') {
    return hash;
  }
  return 'discover';
}

export default function App() {
  const [auth, setAuth] = useState<AuthStatus | null>(null);
  const [activeTab, setActiveTabState] = useState<NavTab>(readInitialTab);
  const [discoverSubView, setDiscoverSubView] = useState<DiscoverSubView>('for_you');
  const [genreFocus, setGenreFocus] = useState('all');
  const [moodFocus, setMoodFocus] = useState<string | undefined>(undefined);
  const [refreshKey, setRefreshKey] = useState(0);
  const [discoverRefreshKey, setDiscoverRefreshKey] = useState(0);
  const [addInitialQuery, setAddInitialQuery] = useState('');
  const [exportPngTrigger, setExportPngTrigger] = useState(0);

  // Overlays & Modals
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [commandOpen, setCommandOpen] = useState(false);
  const [detailId, setDetailId] = useState<number | null>(null);
  const [dropTarget, setDropTarget] = useState<ScoredAnime | null>(null);
  const [tasteExportOpen, setTasteExportOpen] = useState(false);
  const [prevNonAccountTab, setPrevNonAccountTab] = useState<Exclude<NavTab, 'account'>>('discover');

  // Actionable Undo Toast Stack (up to 3 simultaneous)
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const toastTimersRef = useRef<Map<string, number>>(new Map());
  const discoverRefreshTimerRef = useRef<number | null>(null);

  const setActiveTab = useCallback((tab: NavTab) => {
    if (tab !== 'account') {
      setPrevNonAccountTab(tab);
    }
    setActiveTabState(tab);
    setFiltersOpen(false);
    if (typeof window !== 'undefined' && window.location.hash !== `#${tab}`) {
      window.history.replaceState(null, '', `#${tab}`);
    }
  }, []);

  // Every tab (and Discover sub-view) opens at the top, without an animated scroll
  useLayoutEffect(() => {
    window.scrollTo(0, 0);
  }, [activeTab, discoverSubView]);

  // Apply the appearance settings saved on the account
  const appearance = auth?.user;
  const showLiveDownloads = (() => {
    const prefs: unknown = appearance?.display_prefs;
    try {
      const parsed = typeof prefs === 'string' ? JSON.parse(prefs || '{}') : prefs || {};
      return (parsed as { show_live_downloads?: boolean }).show_live_downloads !== false;
    } catch {
      return true;
    }
  })();

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = appearance?.profile_theme || 'midnight';
    root.dataset.accent = appearance?.accent_color || 'violet';
    root.dataset.downloads = showLiveDownloads ? 'on' : 'off';
  }, [appearance, showLiveDownloads]);

  // Sync browser back/forward hash navigation
  useEffect(() => {
    const onHash = () => setActiveTabState(readInitialTab());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const dismissToast = useCallback((id: string) => {
    const timer = toastTimersRef.current.get(id);
    if (timer !== undefined) {
      window.clearTimeout(timer);
      toastTimersRef.current.delete(id);
    }
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const pushToast = useCallback(
    (
      message: string,
      opts?: {
        tone?: 'info' | 'success' | 'error';
        undoLabel?: string;
        onUndo?: () => Promise<void> | void;
        durationMs?: number;
      }
    ) => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const durationMs = opts?.durationMs ?? (opts?.onUndo ? 5000 : 3000);
      const item: ToastItem = {
        id,
        message,
        tone: opts?.tone ?? 'info',
        undoLabel: opts?.undoLabel,
        onUndo: opts?.onUndo,
        durationMs,
        createdAt: Date.now(),
      };
      setToasts((prev) => [...prev.slice(-2), item]);
      const timer = window.setTimeout(() => {
        toastTimersRef.current.delete(id);
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, durationMs);
      toastTimersRef.current.set(id, timer);
    },
    []
  );

  const handleTriggerUndo = useCallback(
    async (toast: ToastItem) => {
      dismissToast(toast.id);
      if (!toast.onUndo) return;
      try {
        await toast.onUndo();
      } catch (err) {
        pushToast(err instanceof Error ? err.message : 'Could not undo action', { tone: 'error' });
      }
    },
    [dismissToast, pushToast]
  );

  useEffect(() => {
    const timers = toastTimersRef.current;
    return () => {
      for (const timer of timers.values()) window.clearTimeout(timer);
      timers.clear();
      if (discoverRefreshTimerRef.current !== null) {
        window.clearTimeout(discoverRefreshTimerRef.current);
      }
    };
  }, []);

  // Auth status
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

  // SWR-cached Discover feed (keeps stale content visible while revalidating!)
  const discoverKey = auth?.authenticated
    ? `discover:${moodFocus || 'default'}:${genreFocus}`
    : null;
  const {
    data: discover,
    isLoading: loadingDiscover,
    isValidating: validatingDiscover,
    mutate: mutateDiscover,
  } = useSwrCache<DiscoverResponse>(
    discoverKey,
    () => api.getDiscover(moodFocus, genreFocus),
    { enabled: Boolean(auth?.authenticated), refreshToken: discoverRefreshKey }
  );

  // SWR-cached background Watchlist for instant Spotlight Command search
  const { data: cachedWatchlist } = useSwrCache<WatchlistResponse>(
    auth?.authenticated ? 'watchlist:all:all:all' : null,
    () => api.getWatchlist({ filter: 'all', predicted_tier: 'all', genre_key: 'all' }),
    { enabled: Boolean(auth?.authenticated), staleMs: 30_000, refreshToken: refreshKey }
  );

  const triggerRefresh = useCallback(() => {
    setRefreshKey((k) => k + 1);
    setDiscoverRefreshKey((k) => k + 1);
  }, []);

  const scheduleDiscoverRefresh = useCallback(() => {
    if (discoverRefreshTimerRef.current !== null) {
      window.clearTimeout(discoverRefreshTimerRef.current);
    }
    discoverRefreshTimerRef.current = window.setTimeout(() => {
      discoverRefreshTimerRef.current = null;
      setDiscoverRefreshKey((k) => k + 1);
    }, 650);
  }, []);

  const handleTierChanged = useCallback(
    (msg?: string, undoFn?: () => Promise<void>) => {
      if (msg) {
        pushToast(msg, {
          tone: 'success',
          onUndo: undoFn
            ? async () => {
                await undoFn();
                scheduleDiscoverRefresh();
                pushToast('Undid tier move', { tone: 'info' });
              }
            : undefined,
        });
      }
      scheduleDiscoverRefresh();
    },
    [pushToast, scheduleDiscoverRefresh]
  );

  const handleLogout = async () => {
    try {
      await api.logout();
    } catch {
      // Clear local state even if already expired
    }
    invalidateCache();
    setActiveTab('discover');
    setFiltersOpen(false);
    setCommandOpen(false);
    await checkAuth();
  };

  // === Optimistic Actions + 5-Second Actionable Undo Toasts ===

  const handleWatchNow = useCallback(
    async (anime: ScoredAnime) => {
      if (anime.watch_status !== 'wishlist') {
        setDetailId(anime.id);
        return;
      }
      const prevStatus = anime.watch_status;
      const prevWatched = anime.episodes_watched;
      try {
        await api.updateAnime(anime.id, { watch_status: 'watching', episodes_watched: 1 });
        triggerRefresh();
        pushToast(`Started watching "${anime.title}"`, {
          tone: 'success',
          onUndo: async () => {
            await api.updateAnime(anime.id, { watch_status: prevStatus, episodes_watched: prevWatched });
            triggerRefresh();
            pushToast(`Moved "${anime.title}" back to Wishlist`);
          },
        });
      } catch (err) {
        pushToast(err instanceof Error ? err.message : 'Could not update watch status', { tone: 'error' });
      }
    },
    [pushToast, triggerRefresh]
  );

  const handleQuickIncrementEp = useCallback(
    async (anime: ScoredAnime) => {
      const prevWatched = anime.episodes_watched || 0;
      const prevStatus = anime.watch_status;
      const nextEp = prevWatched + 1;
      const completed = Boolean(anime.episodes_total && nextEp >= anime.episodes_total);
      const clampedEp = anime.episodes_total ? Math.min(anime.episodes_total, nextEp) : nextEp;

      // Optimistic SWR update on Discover continueWatching
      const prevDiscover = discover;
      mutateDiscover((curr) =>
        curr
          ? {
              ...curr,
              continueWatching: (curr.continueWatching || [])
                .map((c) =>
                  c.id === anime.id
                    ? {
                        ...c,
                        episodes_watched: clampedEp,
                        watch_status: (completed ? 'completed' : 'watching') as WatchStatus,
                      }
                    : c
                )
                .filter((c) => c.watch_status === 'watching'),
            }
          : curr
      );

      try {
        await api.updateAnime(anime.id, {
          episodes_watched: clampedEp,
          watch_status: completed ? 'completed' : 'watching',
        });
        triggerRefresh();
        pushToast(
          completed
            ? `Finished "${anime.title}"! Ready for your Tier List.`
            : `"${anime.title}" — logged Ep ${clampedEp}`,
          {
            tone: 'success',
            onUndo: async () => {
              await api.updateAnime(anime.id, {
                episodes_watched: prevWatched,
                watch_status: prevStatus,
              });
              triggerRefresh();
              pushToast(`Reverted "${anime.title}" to Ep ${prevWatched}`);
            },
          }
        );
      } catch (err) {
        if (prevDiscover) mutateDiscover(prevDiscover);
        pushToast(err instanceof Error ? err.message : 'Could not log episode', { tone: 'error' });
      }
    },
    [discover, mutateDiscover, pushToast, triggerRefresh]
  );

  const handleQuickMoveTier = useCallback(
    async (anime: ScoredAnime, tier: TierKey) => {
      const prevTier = anime.tier;
      try {
        await api.moveTier(anime.id, tier);
        triggerRefresh();
        pushToast(`Moved "${anime.title}" to ${tier} Tier`, {
          tone: 'success',
          onUndo: async () => {
            await api.moveTier(anime.id, prevTier);
            triggerRefresh();
            pushToast(
              prevTier ? `Restored "${anime.title}" to ${prevTier} Tier` : `Unranked "${anime.title}"`
            );
          },
        });
      } catch (err) {
        pushToast(err instanceof Error ? err.message : 'Could not update tier', { tone: 'error' });
      }
    },
    [pushToast, triggerRefresh]
  );

  const handleSkip = useCallback(
    async (anime: ScoredAnime) => {
      const prevDiscover = discover;
      // Optimistically promote top alternative into Tonight's Pick immediately
      if (discover && discover.tonightsPick?.id === anime.id && discover.alternatives.length > 0) {
        const [nextPick, ...rest] = discover.alternatives;
        mutateDiscover({ ...discover, tonightsPick: nextPick, alternatives: rest });
      }
      try {
        const res = await api.skipPick(anime.id, genreFocus);
        mutateDiscover((prev) =>
          prev ? { ...prev, tonightsPick: res.tonightsPick, alternatives: res.alternatives } : prev
        );
        pushToast(`Skipped "${anime.title}"`, {
          onUndo: async () => {
            const restored = await api.unskipPick(anime.id, genreFocus);
            mutateDiscover((prev) =>
              prev ? { ...prev, tonightsPick: restored.tonightsPick, alternatives: restored.alternatives } : prev
            );
            pushToast(`Restored "${anime.title}" to Tonight's Pick`, { tone: 'success' });
          },
        });
      } catch (err) {
        if (prevDiscover) mutateDiscover(prevDiscover);
        pushToast(err instanceof Error ? err.message : 'Could not skip pick', { tone: 'error' });
      }
    },
    [discover, genreFocus, mutateDiscover, pushToast]
  );

  const handleDroppedWithUndo = useCallback(
    (snapshot: ScoredAnime) => {
      triggerRefresh();
      pushToast(`Dropped "${snapshot.title}" — queue re-ranked`, {
        onUndo: async () => {
          await api.updateAnime(snapshot.id, {
            watch_status: snapshot.watch_status,
            tier: snapshot.tier,
            episodes_watched: snapshot.episodes_watched,
            personal_notes: snapshot.personal_notes,
            drop_reasons: snapshot.drop_reasons || [],
            dropped_at_episode: snapshot.dropped_at_episode ?? null,
          });
          triggerRefresh();
          pushToast(`Restored "${snapshot.title}"`, { tone: 'success' });
        },
      });
    },
    [pushToast, triggerRefresh]
  );

  const handleDeleteWithUndo = useCallback(
    async (snapshot: ScoredAnime) => {
      try {
        await api.deleteAnime(snapshot.id);
        triggerRefresh();
        pushToast(`Removed "${snapshot.title}" from library`, {
          onUndo: async () => {
            await api.addAnime({
              title: snapshot.title,
              alt_titles: snapshot.alt_titles,
              format: snapshot.format,
              watch_status: snapshot.watch_status,
              tier: snapshot.tier,
              airing_status: snapshot.airing_status,
              release_year: snapshot.release_year,
              episodes_watched: snapshot.episodes_watched,
              episodes_total: snapshot.episodes_total,
              seasons_count: snapshot.seasons_count,
              current_season: snapshot.current_season,
              runtime_min: snapshot.runtime_min,
              genres: snapshot.genres,
              tags: snapshot.tags,
              synopsis: snapshot.synopsis,
              poster_url: snapshot.poster_url,
              banner_url: snapshot.banner_url,
              personal_rating: snapshot.personal_rating,
              personal_notes: snapshot.personal_notes,
              dub_status: snapshot.dub_status,
              dub_source: snapshot.dub_source,
              original_language: snapshot.original_language,
              mal_id: snapshot.mal_id,
              anilist_id: snapshot.anilist_id,
              mal_score: snapshot.mal_score,
              anilist_score: snapshot.anilist_score,
              imdb_score: snapshot.imdb_score,
              external_links: snapshot.external_links,
            });
            triggerRefresh();
            pushToast(`Restored "${snapshot.title}" to library`, { tone: 'success' });
          },
        });
      } catch (err) {
        pushToast(err instanceof Error ? err.message : 'Could not remove anime', { tone: 'error' });
      }
    },
    [pushToast, triggerRefresh]
  );

  const handleResetSkips = useCallback(async () => {
    try {
      const res = await api.resetSkips(genreFocus);
      mutateDiscover((prev) =>
        prev ? { ...prev, tonightsPick: res.tonightsPick, alternatives: res.alternatives } : prev
      );
      pushToast('Reset skipped picks', { tone: 'success' });
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Could not reset skips', { tone: 'error' });
    }
  }, [genreFocus, mutateDiscover, pushToast]);

  const handleToggleHideNoDub = useCallback(async () => {
    if (!discover) return;
    const prevVal = discover.dealbreakers.hide_no_dub;
    mutateDiscover({
      ...discover,
      dealbreakers: { ...discover.dealbreakers, hide_no_dub: !prevVal },
    });
    try {
      await api.updateDealbreakers({ hide_no_dub: !prevVal });
      triggerRefresh();
      pushToast(!prevVal ? 'English Dub Only enabled' : 'Showing all audio tracks');
    } catch (err) {
      mutateDiscover(discover);
      pushToast(err instanceof Error ? err.message : 'Could not update dub filter', { tone: 'error' });
    }
  }, [discover, mutateDiscover, pushToast, triggerRefresh]);

  const handleSyncPlex = useCallback(async () => {
    pushToast('Syncing Plex library…');
    try {
      const r = await api.syncPlex();
      triggerRefresh();
      pushToast(r.summary || 'Plex synced', { tone: 'success' });
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Plex sync failed — configure Plex in Account Center', {
        tone: 'error',
      });
    }
  }, [pushToast, triggerRefresh]);

  const handleSyncJellyfin = useCallback(async () => {
    pushToast('Syncing Jellyfin library…');
    try {
      const r = await api.syncJellyfin();
      triggerRefresh();
      pushToast(r.summary || 'Jellyfin synced', { tone: 'success' });
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Jellyfin sync failed — configure Jellyfin in Account Center', {
        tone: 'error',
      });
    }
  }, [pushToast, triggerRefresh]);

  // Global Keyboard Shortcuts: Cmd+K / Ctrl+K / `/` Spotlight, 1-4 Tabs, F Filters, W/N/D Discover actions
  useEffect(() => {
    if (!auth?.authenticated) return;
    const onKey = (e: KeyboardEvent) => {
      // Cmd+K / Ctrl+K opens Spotlight Command Menu from anywhere
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandOpen((v) => !v);
        setFiltersOpen(false);
        return;
      }

      const target = e.target as HTMLElement | null;
      if (
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target instanceof HTMLSelectElement ||
        target?.isContentEditable
      ) {
        return;
      }

      if (e.key === '/' && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        setCommandOpen(true);
        setFiltersOpen(false);
        return;
      }

      if (e.metaKey || e.ctrlKey || e.altKey) return;

      // Skip single-key shortcuts when any modal/command menu is open
      if (commandOpen || dropTarget || detailId || tasteExportOpen) return;

      if (e.key === '1') setActiveTab('discover');
      else if (e.key === '2') setActiveTab('watchlist');
      else if (e.key === '3') setActiveTab('tiers');
      else if (e.key === '4') setActiveTab('add');
      else if (e.key.toLowerCase() === 'f') {
        e.preventDefault();
        setFiltersOpen((v) => !v);
      } else if (activeTab === 'discover' && discoverSubView === 'for_you' && discover?.tonightsPick) {
        const k = e.key.toLowerCase();
        if (k === 'n') handleSkip(discover.tonightsPick);
        else if (k === 'w') handleWatchNow(discover.tonightsPick);
        else if (k === 'd') setDropTarget(discover.tonightsPick);
      }
    };

    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [
    auth?.authenticated,
    activeTab,
    discoverSubView,
    discover?.tonightsPick,
    commandOpen,
    dropTarget,
    detailId,
    tasteExportOpen,
    setActiveTab,
    handleSkip,
    handleWatchNow,
  ]);

  if (!auth) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-[var(--bg-canvas)] text-sm text-slate-400">
        <img src="/logo-symbol-white.svg" alt="Moonlit Anime" className="h-10 w-10 animate-pulse opacity-85" />
        <span>Loading Moonlit Anime…</span>
      </div>
    );
  }

  if (!auth.authenticated || !auth.user) {
    return (
      <AuthScreen
        status={auth}
        onAuthenticated={async (user) => {
          setAuth({ ...auth, authenticated: true, needsSetup: false, user });
          pushToast(`Welcome, ${user.display_name}!`, { tone: 'success' });
        }}
      />
    );
  }

  const activeFilterCount =
    (genreFocus !== 'all' ? 1 : 0) +
    (discover?.mood && discover.mood !== 'any' ? 1 : 0) +
    (discover?.dealbreakers.hide_no_dub ? 1 : 0);

  const latestUndoToast = [...toasts].reverse().find((t) => Boolean(t.onUndo));

  return (
    <div className="mobile-page-pb min-h-[100dvh] bg-[var(--bg-canvas)] text-[#F5F7FF] sm:pb-0">
      {/* Floating Glass Top Bar + Mobile Floating Bottom Pill Dock */}
      <FloatingNav
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        user={auth.user}
        filtersOpen={filtersOpen}
        activeFilterCount={activeFilterCount}
        onToggleFilters={() => setFiltersOpen((v) => !v)}
        onOpenCommand={() => {
          setFiltersOpen(false);
          setCommandOpen(true);
        }}
        onOpenAccount={() => {
          setFiltersOpen(false);
          setActiveTab('account');
        }}
      />

      {/* Slide-Down Glass Filter Drawer */}
      <FilterDrawer
        open={filtersOpen}
        onClose={() => setFiltersOpen(false)}
        genreProfiles={discover?.genreProfiles || []}
        activeGenre={genreFocus}
        onChangeGenre={(g) => setGenreFocus(g)}
        moodOptions={discover?.moodOptions || []}
        activeMood={discover?.mood || moodFocus || 'any'}
        onChangeMood={(m) => setMoodFocus(m)}
        dealbreakers={discover?.dealbreakers || null}
        hiddenNoDubCount={discover?.counts.hiddenNoDub ?? 0}
        onToggleHideNoDub={handleToggleHideNoDub}
        onResetFilters={() => {
          setGenreFocus('all');
          setMoodFocus('any');
        }}
      />

      {/* Main Content Surface (edge-to-edge on Discover hero, padded max-w-6xl inside pages) */}
      <main>
        {activeTab === 'discover' && (
          <DiscoverPage
            data={discover}
            loading={loadingDiscover}
            isValidating={validatingDiscover}
            subView={discoverSubView}
            onChangeSubView={setDiscoverSubView}
            onWatchNow={handleWatchNow}
            onSkip={handleSkip}
            onResetSkips={handleResetSkips}
            onOpenDrop={(a) => setDropTarget(a)}
            onOpenDetail={(a) => setDetailId(a.id)}
            onOpenAnimeById={(id) => setDetailId(id)}
            onQuickIncrementEp={handleQuickIncrementEp}
            onQuickMoveTier={handleQuickMoveTier}
            onOpenFilters={() => setFiltersOpen(true)}
            onResetFilters={() => {
              setGenreFocus('all');
              setMoodFocus('any');
            }}
            onRefreshAll={triggerRefresh}
            onNavigate={setActiveTab}
          />
        )}

        {activeTab === 'watchlist' && (
          <WatchlistPage
            refreshKey={refreshKey}
            activeGenre={genreFocus}
            showLiveDownloads={showLiveDownloads}
            onOpenFilters={() => setFiltersOpen(true)}
            onOpenDetail={(a) => setDetailId(a.id)}
            onOpenDrop={(a) => setDropTarget(a)}
            onWatchNow={handleWatchNow}
            onQuickIncrementEp={handleQuickIncrementEp}
            onQuickMoveTier={handleQuickMoveTier}
          />
        )}

        {activeTab === 'tiers' && (
          <TierListPage
            user={auth.user}
            refreshKey={refreshKey}
            exportPngTrigger={exportPngTrigger}
            onOpenDetail={(a) => setDetailId(a.id)}
            onOpenTasteExport={() => setTasteExportOpen(true)}
            onTierChanged={handleTierChanged}
          />
        )}

        {activeTab === 'add' && (
          <AddAnimePage
            initialQuery={addInitialQuery}
            onAdded={(a) => {
              pushToast(`Added "${a.title}" to library`, { tone: 'success' });
              triggerRefresh();
            }}
          />
        )}

        {activeTab === 'account' && (
          <AccountCenterPage
            user={auth.user}
            onUserUpdated={(updatedUser) => {
              setAuth((prev) => (prev ? { ...prev, user: updatedUser } : prev));
            }}
            onLogout={handleLogout}
            onChanged={triggerRefresh}
            onOpenTasteExport={() => setTasteExportOpen(true)}
            onBack={() => setActiveTab(prevNonAccountTab)}
          />
        )}
      </main>

      {/* Spotlight Command Menu (Cmd+K / Ctrl+K / `/`) */}
      <CommandMenu
        open={commandOpen}
        onClose={() => setCommandOpen(false)}
        discover={discover}
        libraryItems={cachedWatchlist?.items || []}
        canUndo={Boolean(latestUndoToast)}
        onUndo={() => {
          if (latestUndoToast) handleTriggerUndo(latestUndoToast);
        }}
        onOpenAnime={(id) => setDetailId(id)}
        onNavigate={setActiveTab}
        onDiscoverSubView={(sv) => setDiscoverSubView(sv)}
        onWatchPick={() => {
          if (discover?.tonightsPick) handleWatchNow(discover.tonightsPick);
        }}
        onSkipPick={() => {
          if (discover?.tonightsPick) handleSkip(discover.tonightsPick);
        }}
        onToggleDubOnly={handleToggleHideNoDub}
        onChangeGenre={(g) => setGenreFocus(g)}
        onChangeMood={(m) => setMoodFocus(m)}
        onToggleFilters={() => setFiltersOpen((v) => !v)}
        onOpenAccount={() => setActiveTab('account')}
        onOpenTasteExport={() => setTasteExportOpen(true)}
        onExportPng={() => {
          setActiveTab('tiers');
          setExportPngTrigger((n) => n + 1);
        }}
        onSyncPlex={handleSyncPlex}
        onSyncJellyfin={handleSyncJellyfin}
        onSearchAniList={(q) => {
          setAddInitialQuery(q);
          setActiveTab('add');
        }}
      />

      {/* Swipe-to-Dismiss Sheets & Modals (all portaled to document.body at z-[80]) */}
      <DropModal
        anime={dropTarget}
        chips={discover?.dropReasonChips || []}
        activeGenre={genreFocus}
        onClose={() => setDropTarget(null)}
        onDropped={handleDroppedWithUndo}
      />

      <AnimeDetailModal
        animeId={detailId}
        onClose={() => setDetailId(null)}
        onUpdated={triggerRefresh}
        onOpenDrop={(a) => setDropTarget(a)}
        onDeleteWithUndo={handleDeleteWithUndo}
        onTierMoved={(anime, prevTier, nextTier) => {
          pushToast(
            nextTier ? `Moved "${anime.title}" to ${nextTier} Tier` : `Unranked "${anime.title}"`,
            {
              tone: 'success',
              onUndo: async () => {
                await api.setAnimeTier(anime.id, { tier: prevTier });
                triggerRefresh();
                pushToast(
                  prevTier ? `Restored "${anime.title}" to ${prevTier} Tier` : `Unranked "${anime.title}"`
                );
              },
            }
          );
        }}
      />

      <TasteExportModal open={tasteExportOpen} onClose={() => setTasteExportOpen(false)} />

      {/* Actionable Undo Toast Stack */}
      <ToastHost
        toasts={toasts}
        onDismiss={dismissToast}
        onTriggerUndo={handleTriggerUndo}
      />
    </div>
  );
}
