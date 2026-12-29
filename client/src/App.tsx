import React, { Suspense, lazy, useState, useEffect, useLayoutEffect, useCallback, useRef } from 'react';
import { WifiOff, RefreshCw, Download, Sparkles, X } from 'lucide-react';
import { api, updateAnimeOfflineSafe } from './api';
import type {
  AuthStatus,
  DiscoverResponse,
  PublicProfileResponse,
  ScoredAnime,
  TierKey,
  WatchStatus,
  WatchlistResponse,
} from './types';
import { useSwrCache, invalidateCache } from './hooks/useSwrCache';
import { usePwa } from './hooks/usePwa';
import {
  flushOfflineQueue,
  listOfflineMutations,
  setActiveOfflineUser,
  subscribeOfflineState,
} from './utils/offlineQueue';
import { AuthScreen } from './components/AuthScreen';
import { FloatingNav, type NavTab } from './components/FloatingNav';
import { FilterDrawer } from './components/FilterDrawer';
import { ToastHost, type ToastItem } from './components/ToastHost';
import { SheetModal } from './components/SheetModal';
import { DiscoverPage, type DiscoverSubView } from './pages/DiscoverPage';

// Route-level & modal code splitting to minimize initial JS payload
const WatchlistPage = lazy(() => import('./pages/WatchlistPage').then((m) => ({ default: m.WatchlistPage })));
const TierListPage = lazy(() => import('./pages/TierListPage').then((m) => ({ default: m.TierListPage })));
const AddAnimePage = lazy(() => import('./pages/AddAnimePage').then((m) => ({ default: m.AddAnimePage })));
const AccountCenterPage = lazy(() => import('./pages/AccountCenterPage').then((m) => ({ default: m.AccountCenterPage })));
const InsightsPage = lazy(() => import('./pages/InsightsPage').then((m) => ({ default: m.InsightsPage })));
const MediaCenterPage = lazy(() => import('./pages/MediaCenterPage').then((m) => ({ default: m.MediaCenterPage })));
const SocialPage = lazy(() => import('./pages/SocialPage').then((m) => ({ default: m.SocialPage })));
const CommandMenu = lazy(() => import('./components/CommandMenu').then((m) => ({ default: m.CommandMenu })));
const DropModal = lazy(() => import('./components/DropModal').then((m) => ({ default: m.DropModal })));
const AnimeDetailModal = lazy(() => import('./components/AnimeDetailModal').then((m) => ({ default: m.AnimeDetailModal })));
const TasteExportModal = lazy(() => import('./components/TasteExportModal').then((m) => ({ default: m.TasteExportModal })));
const OnboardingWizard = lazy(() => import('./components/OnboardingWizard').then((m) => ({ default: m.OnboardingWizard })));
const MigrationWizardModal = lazy(() => import('./components/MigrationWizardModal').then((m) => ({ default: m.MigrationWizardModal })));
const FeatureTutorialModal = lazy(() => import('./components/FeatureTutorialModal').then((m) => ({ default: m.FeatureTutorialModal })));
const PublicProfileView = lazy(() => import('./components/PublicProfileView').then((m) => ({ default: m.PublicProfileView })));

function PageLoadingFallback() {
  return (
    <div className="pt-nav-safe mx-auto max-w-6xl space-y-4 px-4 sm:px-6">
      <div className="ac-skeleton h-10 w-56 rounded-xl" />
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="ac-skeleton h-48 rounded-2xl" />
        <div className="ac-skeleton h-48 rounded-2xl" />
        <div className="ac-skeleton h-48 rounded-2xl" />
        <div className="ac-skeleton h-48 rounded-2xl" />
      </div>
    </div>
  );
}

function readInitialTab(): NavTab {
  if (typeof window === 'undefined') return 'discover';
  const hash = window.location.hash.replace('#', '');
  if (
    hash === 'watchlist' ||
    hash === 'tiers' ||
    hash === 'media' ||
    hash === 'insights' ||
    hash === 'social' ||
    hash === 'add' ||
    hash === 'discover' ||
    hash === 'account'
  ) {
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
  const [onboardingOpen, setOnboardingOpen] = useState(false);
  const [onboardingAutoChecked, setOnboardingAutoChecked] = useState(false);
  const [tutorialOpen, setTutorialOpen] = useState(false);
  const [migrationWizardOpen, setMigrationWizardOpen] = useState(false);
  const [sharedProfileModal, setSharedProfileModal] = useState<PublicProfileResponse | null>(null);
  const [sharedProfileError, setSharedProfileError] = useState<string | null>(null);
  const [prevNonAccountTab, setPrevNonAccountTab] = useState<Exclude<NavTab, 'account'>>('discover');

  // Actionable Undo Toast Stack (up to 3 simultaneous) & Offline PWA sync state
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [isOnline, setIsOnline] = useState(() => (typeof navigator === 'undefined' ? true : navigator.onLine));
  const [pendingOfflineCount, setPendingOfflineCount] = useState(() => listOfflineMutations().length);
  const [syncingOffline, setSyncingOffline] = useState(false);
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
  const parsedDisplayPrefs = (() => {
    const prefs: unknown = appearance?.display_prefs;
    try {
      return (typeof prefs === 'string' ? JSON.parse(prefs || '{}') : prefs || {}) as Record<string, unknown>;
    } catch {
      return {} as Record<string, unknown>;
    }
  })();
  const showLiveDownloads = parsedDisplayPrefs.show_live_downloads !== false;
  const showLivePlex = parsedDisplayPrefs.show_live_plex !== false;

  useEffect(() => {
    const root = document.documentElement;
    const theme = appearance?.profile_theme || 'midnight';
    root.dataset.theme = theme;
    root.dataset.accent = appearance?.accent_color || 'violet';
    root.dataset.downloads = showLiveDownloads ? 'on' : 'off';
    root.dataset.glass = String(parsedDisplayPrefs.glass_intensity || 'balanced');
    root.dataset.corners = String(parsedDisplayPrefs.corner_style || 'soft');
    root.dataset.density = String(parsedDisplayPrefs.card_density || 'comfortable');
    root.dataset.ambient = parsedDisplayPrefs.ambient_glow === false ? 'off' : 'on';
    root.dataset.motion = parsedDisplayPrefs.reduce_motion === true ? 'reduced' : 'normal';
    root.dataset.matchBadges = parsedDisplayPrefs.show_match_badges === false ? 'off' : 'on';

    // Sync native iOS/Android PWA status bar color to match the active surface theme
    const themeColorMap: Record<string, string> = {
      midnight: '#070812',
      obsidian: '#020205',
      aurora: '#04131A',
      slate: '#0F141E',
      sakura: '#130916',
      light: '#F4F6FC',
    };
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', themeColorMap[theme] || '#070812');
    }
  }, [appearance, showLiveDownloads, parsedDisplayPrefs]);

  // Launch adaptive onboarding automatically once for brand-new users who have not completed it
  useEffect(() => {
    if (auth?.authenticated && auth.user && !onboardingAutoChecked) {
      setOnboardingAutoChecked(true);
      if (auth.user.onboarding_completed === false) {
        setOnboardingOpen(true);
      }
    }
  }, [auth, onboardingAutoChecked]);

  // Support shareable profile deep links: /?profile=<username>
  useEffect(() => {
    if (!auth?.authenticated || !auth.user || typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const targetUsername = params.get('profile')?.trim();
    if (!targetUsername) return;
    setSharedProfileError(null);
    const isSelfLink = targetUsername.toLowerCase() === auth.user.username.toLowerCase();
    api
      .getPublicProfile(targetUsername, isSelfLink ? 'friend' : undefined)
      .then((res) => {
        setSharedProfileModal(res);
      })
      .catch((err) => {
        setSharedProfileError(err instanceof Error ? err.message : 'Unable to open this profile.');
      });
  }, [auth?.authenticated, auth?.user?.id, auth?.user?.username]);

  const closeSharedProfileModal = useCallback(() => {
    setSharedProfileModal(null);
    setSharedProfileError(null);
    if (typeof window !== 'undefined' && window.location.search.includes('profile=')) {
      const url = new URL(window.location.href);
      url.searchParams.delete('profile');
      window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`);
    }
  }, []);

  const markTutorialCompleted = useCallback(() => {
    setTutorialOpen(false);
    if (!auth?.user) return;
    try {
      window.localStorage.setItem(`moonlit:tutorial_done:u${auth.user.id}`, '1');
    } catch {
      // ignore storage errors
    }
    const existingPrefs =
      auth.user.display_prefs && typeof auth.user.display_prefs === 'object'
        ? auth.user.display_prefs
        : {};
    if ((existingPrefs as { tutorial_completed?: boolean }).tutorial_completed !== true) {
      const nextPrefs = { ...existingPrefs, tutorial_completed: true };
      api
        .updateProfile({ display_prefs: nextPrefs })
        .then((r) => {
          setAuth((prev) => (prev ? { ...prev, user: r.profile } : prev));
        })
        .catch(() => {});
    }
  }, [auth?.user]);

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
      setActiveOfflineUser(s.authenticated && s.user ? s.user.id : null);
      setPendingOfflineCount(s.authenticated && s.user ? listOfflineMutations(s.user.id).length : 0);
      setAuth(s);
    } catch {
      setActiveOfflineUser(null);
      setPendingOfflineCount(0);
      setAuth({ authenticated: false, needsSetup: false, registrationOpen: false, userCount: 0, user: null });
    }
  }, []);

  useEffect(() => {
    checkAuth();
  }, [checkAuth]);

  const activeUid = auth?.authenticated && auth.user ? auth.user.id : null;

  // SWR-cached Discover feed (user-scoped keys so account switches never flash another user's cached state!)
  const discoverKey = activeUid
    ? `discover:u${activeUid}:${moodFocus || 'default'}:${genreFocus}`
    : null;
  const {
    data: discover,
    isLoading: loadingDiscover,
    isValidating: validatingDiscover,
    mutate: mutateDiscover,
  } = useSwrCache<DiscoverResponse>(
    discoverKey,
    () => api.getDiscover(moodFocus, genreFocus),
    { enabled: Boolean(activeUid), refreshToken: discoverRefreshKey }
  );

  // SWR-cached background Watchlist for instant Spotlight Command search
  const { data: cachedWatchlist } = useSwrCache<WatchlistResponse>(
    activeUid ? `watchlist:u${activeUid}:all:all:all` : null,
    () => api.getWatchlist({ filter: 'all', predicted_tier: 'all', genre_key: 'all' }),
    { enabled: Boolean(activeUid), staleMs: 30_000, refreshToken: refreshKey }
  );

  // Complete library across all statuses (Completed, Watching, Wishlist, On Hold, Dropped)
  // for Insights Compare/Journal, Media Center Release Search, and Ctrl+K Command Menu
  const { data: cachedFullLibrary } = useSwrCache<WatchlistResponse>(
    activeUid ? `watchlist:u${activeUid}:library` : null,
    () => api.getWatchlist({ filter: 'library' }),
    { enabled: Boolean(activeUid), staleMs: 30_000, refreshToken: refreshKey }
  );
  const fullLibraryItems = cachedFullLibrary?.items || cachedWatchlist?.items || [];

  const triggerRefresh = useCallback(() => {
    setRefreshKey((k) => k + 1);
    setDiscoverRefreshKey((k) => k + 1);
  }, []);

  const syncOfflineQueueNow = useCallback(async () => {
    if (syncingOffline || !activeUid) return;
    setSyncingOffline(true);
    try {
      const res = await flushOfflineQueue(activeUid);
      setPendingOfflineCount(res.remaining);
      if (res.authExpired) {
        pushToast('Session expired — sign in again to finish syncing your queued offline edits.', {
          tone: 'error',
          durationMs: 6000,
        });
        await checkAuth();
        return;
      }
      if (res.synced > 0) {
        triggerRefresh();
        pushToast(
          res.conflicts.length > 0
            ? `Synced ${res.synced} offline update(s) (${res.conflicts[0]})`
            : `Synced ${res.synced} queued offline change(s)`,
          { tone: 'success', durationMs: 5000 }
        );
      }
    } finally {
      setSyncingOffline(false);
    }
  }, [syncingOffline, activeUid, triggerRefresh, pushToast, checkAuth]);

  const pwa = usePwa({
    onBackgroundSync: () => {
      if (activeUid) syncOfflineQueueNow();
    },
  });

  useEffect(() => {
    setActiveOfflineUser(activeUid);
    setPendingOfflineCount(activeUid ? listOfflineMutations(activeUid).length : 0);

    const unsub = subscribeOfflineState(() => {
      const cnt = activeUid ? listOfflineMutations(activeUid).length : 0;
      setPendingOfflineCount(cnt);
      if (cnt > 0) pwa.requestBackgroundSync();
    });
    const onOnline = () => {
      setIsOnline(true);
      if (activeUid) syncOfflineQueueNow();
    };
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    if (activeUid && navigator.onLine && listOfflineMutations(activeUid).length > 0) {
      syncOfflineQueueNow();
    }
    return () => {
      unsub();
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [activeUid, syncOfflineQueueNow]);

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
    // Detach active offline user WITHOUT discarding their queued edits (isolated per userId)
    setActiveOfflineUser(null);
    invalidateCache(undefined, { preservePersistedSnapshots: true });
    setPendingOfflineCount(0);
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
        const res = await updateAnimeOfflineSafe(
          anime.id,
          {
            episodes_watched: clampedEp,
            watch_status: completed ? 'completed' : 'watching',
          },
          `${anime.title} Ep ${clampedEp}`
        );
        if (res.queuedOffline) {
          pushToast(`Saved "${anime.title}" Ep ${clampedEp} offline — will sync automatically when reconnected.`, {
            tone: 'info',
          });
          return;
        }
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
      else if (e.key === '4') setActiveTab('insights');
      else if (e.key === '5') setActiveTab('media');
      else if (e.key === '6') setActiveTab('add');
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
          invalidateCache(undefined, { preservePersistedSnapshots: true });
          setActiveOfflineUser(user.id);
          setPendingOfflineCount(listOfflineMutations(user.id).length);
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
    <div className="mobile-page-pb min-h-[100dvh] overflow-x-clip bg-[var(--bg-canvas)] text-[#F5F7FF] sm:pb-0">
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
        onOpenTutorial={() => {
          setFiltersOpen(false);
          setTutorialOpen(true);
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

      {/* Offline PWA, Safe Service Worker Update & Install Banners (fixed overlays, zero layout shift) */}
      {(!isOnline || pendingOfflineCount > 0 || pwa.updateAvailable || pwa.showInstallPrompt) && (
        <div className="top-filter-drawer pointer-events-none fixed inset-x-3 z-[32] mx-auto max-w-5xl space-y-2 sm:inset-x-6">
          {(!isOnline || pendingOfflineCount > 0) && (
            <div className="ac-glass-heavy pointer-events-auto flex flex-wrap items-center justify-between gap-2 rounded-full border border-amber-400/30 px-4 py-2 text-xs text-amber-100 shadow-floating">
              <span className="inline-flex items-center gap-2 font-medium">
                <WifiOff className="h-3.5 w-3.5 text-amber-300" />
                {!isOnline
                  ? `Offline mode — cached library${pendingOfflineCount > 0 ? ` · ${pendingOfflineCount} queued` : ''}`
                  : `${pendingOfflineCount} offline change(s) ready to sync`}
              </span>
              {isOnline && pendingOfflineCount > 0 && (
                <button
                  type="button"
                  onClick={syncOfflineQueueNow}
                  disabled={syncingOffline}
                  className="ac-press inline-flex items-center gap-1 rounded-full bg-amber-400/20 px-3 py-1 font-semibold text-amber-100 hover:bg-amber-400/30"
                >
                  <RefreshCw className={`h-3 w-3 ${syncingOffline ? 'animate-spin' : ''}`} />
                  {syncingOffline ? 'Syncing…' : 'Sync now'}
                </button>
              )}
            </div>
          )}

          {pwa.updateAvailable && (
            <div className="ac-glass-heavy pointer-events-auto flex flex-wrap items-center justify-between gap-2 rounded-full border border-violet-400/35 px-4 py-2 text-xs text-violet-100 shadow-floating">
              <span className="inline-flex items-center gap-2 font-medium">
                <Sparkles className="h-3.5 w-3.5 text-violet-300" />
                A new version of Moonlit Anime is ready. Reload when your edits are saved.
              </span>
              <button
                type="button"
                onClick={pwa.applyUpdate}
                className="ac-press inline-flex items-center gap-1.5 rounded-full bg-violet-500 px-3.5 py-1 text-xs font-bold text-white hover:bg-violet-400"
              >
                <RefreshCw className="h-3 w-3" /> Reload now
              </button>
            </div>
          )}

          {!pwa.updateAvailable && pwa.showInstallPrompt && isOnline && pendingOfflineCount === 0 && (
            <div className="ac-glass-heavy pointer-events-auto flex flex-wrap items-center justify-between gap-2 rounded-full border border-white/[0.14] px-4 py-2 text-xs text-slate-200 shadow-floating">
              <span className="inline-flex items-center gap-2 font-medium">
                <Download className="h-3.5 w-3.5 text-violet-300" />
                {pwa.canInstall
                  ? 'Install Moonlit Anime for a full-screen app experience.'
                  : 'Install on iOS: tap Share → Add to Home Screen.'}
              </span>
              <div className="flex items-center gap-1.5">
                {pwa.canInstall && (
                  <button
                    type="button"
                    onClick={pwa.triggerInstall}
                    className="ac-press rounded-full bg-violet-500 px-3.5 py-1 text-xs font-bold text-white hover:bg-violet-400"
                  >
                    Install
                  </button>
                )}
                <button
                  type="button"
                  onClick={pwa.dismissInstallBanner}
                  aria-label="Dismiss install banner"
                  className="ac-press flex h-7 w-7 items-center justify-center rounded-full text-slate-400 hover:bg-white/10 hover:text-white"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          )}
        </div>
      )}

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

        <Suspense fallback={<PageLoadingFallback />}>
          {activeTab === 'watchlist' && (
            <WatchlistPage
              refreshKey={refreshKey}
              activeGenre={genreFocus}
              showLiveDownloads={showLiveDownloads}
              showLivePlex={showLivePlex}
              cardDensity={
                (parsedDisplayPrefs.card_density as 'cozy' | 'comfortable' | 'compact') || 'comfortable'
              }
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

          {activeTab === 'media' && (
            <MediaCenterPage
              user={auth.user}
              libraryItems={fullLibraryItems}
              onOpenAnime={(id) => setDetailId(id)}
              onChanged={triggerRefresh}
            />
          )}

          {activeTab === 'insights' && (
            <InsightsPage
              libraryItems={fullLibraryItems}
              onOpenAnime={(id) => setDetailId(id)}
            />
          )}

          {activeTab === 'social' && (
            <SocialPage
              user={auth.user}
              libraryItems={fullLibraryItems}
              onUserUpdated={(updatedUser) => {
                setAuth((prev) => (prev ? { ...prev, user: updatedUser } : prev));
              }}
              onRefreshLibrary={triggerRefresh}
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
              libraryItems={fullLibraryItems}
              onUserUpdated={(updatedUser) => {
                setAuth((prev) => (prev ? { ...prev, user: updatedUser } : prev));
              }}
              onLogout={handleLogout}
              onChanged={triggerRefresh}
              onOpenTasteExport={() => setTasteExportOpen(true)}
              onRestartOnboarding={async () => {
                await api.restartOnboarding().catch(() => {});
                setOnboardingOpen(true);
              }}
              onOpenTutorial={() => setTutorialOpen(true)}
              onOpenMigrationWizard={() => setMigrationWizardOpen(true)}
              onBack={() => setActiveTab(prevNonAccountTab)}
            />
          )}
        </Suspense>
      </main>

      {/* Spotlight Command Menu (Cmd+K / Ctrl+K / `/`) */}
      <Suspense fallback={null}>
        {commandOpen && (
          <CommandMenu
            open={commandOpen}
            onClose={() => setCommandOpen(false)}
            discover={discover}
            libraryItems={fullLibraryItems}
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
            onOpenTutorial={() => setTutorialOpen(true)}
            onSearchAniList={(q) => {
              setAddInitialQuery(q);
              setActiveTab('add');
            }}
          />
        )}

        {/* Swipe-to-Dismiss Sheets & Modals (all portaled to document.body at z-[80]) */}
        {dropTarget && (
          <DropModal
            anime={dropTarget}
            chips={discover?.dropReasonChips || []}
            activeGenre={genreFocus}
            onClose={() => setDropTarget(null)}
            onDropped={handleDroppedWithUndo}
          />
        )}

        {detailId !== null && (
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
        )}

        {tasteExportOpen && (
          <TasteExportModal open={tasteExportOpen} onClose={() => setTasteExportOpen(false)} />
        )}

        {onboardingOpen && (
          <OnboardingWizard
            open={onboardingOpen}
            onClose={() => setOnboardingOpen(false)}
            onCompleted={() => {
              setOnboardingOpen(false);
              setAuth((prev) =>
                prev && prev.user
                  ? { ...prev, user: { ...prev.user, onboarding_completed: true } }
                  : prev
              );
              triggerRefresh();
              pushToast('Personalization saved! Your recommendations are ready.', { tone: 'success' });
              const alreadyToured =
                Boolean((auth.user?.display_prefs as { tutorial_completed?: boolean } | undefined)?.tutorial_completed) ||
                (() => {
                  try {
                    return window.localStorage.getItem(`moonlit:tutorial_done:u${auth.user?.id}`) === '1';
                  } catch {
                    return false;
                  }
                })();
              if (!alreadyToured) {
                setTutorialOpen(true);
              }
            }}
            onOpenMigrationWizard={() => setMigrationWizardOpen(true)}
          />
        )}

        {tutorialOpen && (
          <FeatureTutorialModal
            open={tutorialOpen}
            activeTab={activeTab}
            onClose={() => setTutorialOpen(false)}
            onComplete={markTutorialCompleted}
            onNavigate={(tab) => setActiveTab(tab)}
            onChangeDiscoverSubView={(sv) => setDiscoverSubView(sv)}
          />
        )}

        {(sharedProfileModal || sharedProfileError) && (
          <SheetModal
            open={Boolean(sharedProfileModal || sharedProfileError)}
            onClose={closeSharedProfileModal}
            ariaLabel="Shared Profile"
            maxWidthClass="max-w-2xl"
            showGrabHandle
          >
            <div className="ac-scroll-contain pb-safe relative flex-1 overflow-y-auto p-4 sm:p-6">
              <button
                type="button"
                onClick={closeSharedProfileModal}
                aria-label="Close shared profile"
                className="ac-press absolute right-5 top-5 z-30 flex h-9 w-9 items-center justify-center rounded-full bg-black/65 text-slate-200 ring-1 ring-white/15 backdrop-blur-md hover:bg-black/85 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
              {sharedProfileModal ? (
                <PublicProfileView data={sharedProfileModal} />
              ) : (
                <div className="rounded-3xl border border-white/[0.10] bg-white/[0.03] p-8 text-center">
                  <p className="font-display text-base font-bold text-white">Profile Unavailable</p>
                  <p className="mt-2 text-xs text-slate-400">{sharedProfileError}</p>
                </div>
              )}
            </div>
          </SheetModal>
        )}

        {migrationWizardOpen && (
          <MigrationWizardModal
            open={migrationWizardOpen}
            onClose={() => setMigrationWizardOpen(false)}
            onImported={() => {
              triggerRefresh();
              pushToast('Library migration completed cleanly.', { tone: 'success' });
            }}
          />
        )}
      </Suspense>

      {/* Actionable Undo Toast Stack */}
      <ToastHost
        toasts={toasts}
        onDismiss={dismissToast}
        onTriggerUndo={handleTriggerUndo}
      />
    </div>
  );
}
