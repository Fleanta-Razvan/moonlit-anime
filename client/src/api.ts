import type {
  AuthStatus,
  AuthUser,
  UserSessionInfo,
  DiscoverResponse,
  WatchlistResponse,
  TierBoardResponse,
  ScoredAnime,
  DealbreakerSettings,
  ExternalSearchResult,
  TierKey,
  IntegrationSettingsResponse,
  UnimportedPlexItem,
  UnimportedJellyfinItem,
  SyncRunRecord,
  UserMediaServerLink,
  ArrDownloadItem,
  ArrReleaseItem,
  ArrAnimeDetails,
  RatingTemplate,
  AnimeSubRatingsResponse,
  WatchSession,
  CanonicalMappingResponse,
  SeasonalAnimeItem,
  DiscoveryCandidate,
  CalendarEpisodeItem,
  ImportPreviewResult,
  RecommendationFeedbackType,
} from './types';

async function request<T>(url: string, options?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    credentials: 'include',
    headers: options?.body instanceof FormData ? undefined : { 'Content-Type': 'application/json' },
    ...options,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data as T;
}

export const api = {
  // Auth & Security
  getAuthStatus: () => request<AuthStatus>('/api/auth/status'),
  register: (payload: { username: string; password: string; displayName?: string }) =>
    request<{ user: AuthUser; claimedInitialLibrary: boolean }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  login: (payload: { username: string; password: string }) =>
    request<{ user: AuthUser }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  logout: () => request<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }),
  changePassword: (payload: { currentPassword: string; newPassword: string }) =>
    request<{ ok: boolean }>('/api/auth/password', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  getUsers: () =>
    request<{ users: AuthUser[]; registrationOpen: boolean; allowNonAdminArr?: boolean }>('/api/auth/users'),
  updateAuthConfig: (payload: { registrationOpen?: boolean; allowNonAdminArr?: boolean }) =>
    request<{ registrationOpen: boolean; allowNonAdminArr?: boolean }>('/api/auth/config', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  getSessions: () => request<{ sessions: UserSessionInfo[] }>('/api/auth/sessions'),
  revokeSession: (idPrefix: string) =>
    request<{ ok: boolean }>(`/api/auth/sessions/${encodeURIComponent(idPrefix)}`, { method: 'DELETE' }),
  revokeOtherSessions: () =>
    request<{ ok: boolean }>('/api/auth/sessions/revoke-others', { method: 'POST' }),

  // Profile & Avatar
  getProfile: () =>
    request<{
      profile: AuthUser;
      stats: { total: number; completed: number; watching: number; episodes_watched: number; total_rewatches: number };
      allowNonAdminArr: boolean;
    }>('/api/profile'),
  updateProfile: (patch: Partial<AuthUser>) =>
    request<{ ok: boolean; profile: AuthUser }>('/api/profile', {
      method: 'PUT',
      body: JSON.stringify(patch),
    }),
  uploadAvatar: (file: File) => {
    const fd = new FormData();
    fd.append('avatar', file);
    return request<{ ok: boolean; profile: AuthUser }>('/api/profile/avatar', {
      method: 'POST',
      body: fd,
    });
  },
  deleteAvatar: () => request<{ ok: boolean; profile: AuthUser }>('/api/profile/avatar', { method: 'DELETE' }),

  // Discover
  getDiscover: (mood?: string, genre?: string) => {
    const qs = new URLSearchParams();
    if (mood) qs.set('mood', mood);
    if (genre && genre !== 'all') qs.set('genre', genre);
    return request<DiscoverResponse>(`/api/discover${qs.toString() ? `?${qs.toString()}` : ''}`);
  },
  skipPick: (id: number, genre?: string) =>
    request<{ tonightsPick: ScoredAnime | null; alternatives: ScoredAnime[] }>(
      `/api/discover/skip/${id}${genre && genre !== 'all' ? `?genre=${encodeURIComponent(genre)}` : ''}`,
      { method: 'POST' }
    ),
  unskipPick: (id: number, genre?: string) =>
    request<{ tonightsPick: ScoredAnime | null; alternatives: ScoredAnime[] }>(
      `/api/discover/unskip/${id}${genre && genre !== 'all' ? `?genre=${encodeURIComponent(genre)}` : ''}`,
      { method: 'POST' }
    ),
  resetSkips: (genre?: string) =>
    request<{ tonightsPick: ScoredAnime | null; alternatives: ScoredAnime[] }>(
      `/api/discover/reset-skips${genre && genre !== 'all' ? `?genre=${encodeURIComponent(genre)}` : ''}`,
      { method: 'POST' }
    ),

  // Watchlist
  getWatchlist: (params?: { filter?: string; search?: string; predicted_tier?: string; genre_key?: string }) => {
    const qs = new URLSearchParams();
    if (params?.filter) qs.set('filter', params.filter);
    if (params?.search) qs.set('search', params.search);
    if (params?.predicted_tier && params.predicted_tier !== 'all') qs.set('predicted_tier', params.predicted_tier);
    if (params?.genre_key && params.genre_key !== 'all') qs.set('genre_key', params.genre_key);
    return request<WatchlistResponse>(`/api/watchlist?${qs.toString()}`);
  },

  // Tier List
  getTiers: () => request<TierBoardResponse>('/api/tiers'),
  setAnimeTier: (
    id: number,
    payload: {
      tier: TierKey | null;
      tier_position?: number;
      watch_status?: string;
      personal_notes?: string;
      liked_summary?: string;
      disliked_summary?: string;
      drop_reasons?: string[];
    }
  ) =>
    request<ScoredAnime>(`/api/anime/${id}/tier`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  reorderTier: (tier: TierKey | null, orderedIds: number[]) =>
    request<{ ok: boolean; board: TierBoardResponse['board']; summary: TierBoardResponse['summary'] }>(
      '/api/tiers/reorder',
      { method: 'PUT', body: JSON.stringify({ tier, orderedIds }) }
    ),
  moveTier: (animeId: number, targetTier: TierKey | null, beforeAnimeId?: number | null) =>
    request<{ ok: boolean; board: TierBoardResponse['board']; summary: TierBoardResponse['summary'] }>(
      '/api/tiers/move',
      { method: 'PUT', body: JSON.stringify({ animeId, targetTier, beforeAnimeId: beforeAnimeId ?? null }) }
    ),
  compareInTier: (winnerId: number, loserId: number, tier: TierKey) =>
    request<{ ok: boolean; board: TierBoardResponse['board']; summary: TierBoardResponse['summary'] }>(
      '/api/tiers/compare',
      { method: 'POST', body: JSON.stringify({ winnerId, loserId, tier }) }
    ),
  getTasteMarkdownRaw: () =>
    request<{ format: string; content: string }>('/api/export/preferences?format=md&raw=1'),
  rateEpisode: (
    id: number,
    payload: { season_number: number; episode_number: number; rating: number | null }
  ) =>
    request<{
      ok: boolean;
      anime: ScoredAnime;
      episodes: import('./types').EpisodeProgress[];
      prediction: import('./types').LivePrediction;
    }>(`/api/anime/${id}/episode-rating`, { method: 'PUT', body: JSON.stringify(payload) }),
  dismissSignal: (id: number, signalId: number) =>
    request<{ ok: boolean; prediction: import('./types').LivePrediction }>(
      `/api/anime/${id}/signals/dismiss`,
      { method: 'POST', body: JSON.stringify({ signal_id: signalId }) }
    ),
  getLivePrediction: (id: number) =>
    request<import('./types').LivePrediction>(`/api/anime/${id}/prediction`),
  analyzeLibrarySignals: () =>
    request<{ ok: boolean; analyzed: number; llmCount: number; source: string; activeSignals: number }>(
      '/api/signals/analyze-library',
      { method: 'POST' }
    ),
  resetSignalCalibration: (phraseKey?: string) =>
    request<{ ok: boolean; calibration: Record<string, unknown> }>('/api/signals/calibration/reset', {
      method: 'POST',
      body: JSON.stringify(phraseKey ? { phrase_key: phraseKey } : {}),
    }),
  dropAnime: (
    id: number,
    payload: { reasons: string[]; dropped_at_episode?: number | null; note?: string },
    genre?: string
  ) =>
    request<{ dropped: boolean; tonightsPick: ScoredAnime | null; alternatives: ScoredAnime[] }>(
      `/api/anime/${id}/drop${genre && genre !== 'all' ? `?genre=${encodeURIComponent(genre)}` : ''}`,
      { method: 'POST', body: JSON.stringify(payload) }
    ),

  // Anime CRUD
  getAnimeDetails: (id: number) => request<ScoredAnime>(`/api/anime/${id}`),
  addAnime: (payload: Record<string, unknown>) =>
    request<ScoredAnime>('/api/anime', { method: 'POST', body: JSON.stringify(payload) }),
  updateAnime: (id: number, patch: Record<string, unknown>) =>
    request<ScoredAnime>(`/api/anime/${id}`, { method: 'PATCH', body: JSON.stringify(patch) }),
  deleteAnime: (id: number) =>
    request<{ deleted: boolean; id: number }>(`/api/anime/${id}`, { method: 'DELETE' }),

  // Dealbreakers & Taste Profile & AI
  getDealbreakers: () =>
    request<{
      settings: DealbreakerSettings;
      defs: import('./types').DealbreakerDef[];
      genreProfiles: import('./types').GenreProfileMeta[];
    }>('/api/dealbreakers'),
  updateDealbreakers: (patch: Partial<DealbreakerSettings>) =>
    request<DealbreakerSettings>('/api/dealbreakers', { method: 'PUT', body: JSON.stringify(patch) }),
  getTasteProfile: () =>
    request<{
      axes_meta: { key: string; label: string; description: string }[];
      explicit_preferences: Record<string, unknown>;
      updated_at: string | null;
    }>('/api/taste-profile'),
  saveTasteProfile: (patch: Record<string, unknown>) =>
    request<{ ok: boolean; explicit_preferences: Record<string, unknown> }>('/api/taste-profile', {
      method: 'PUT',
      body: JSON.stringify(patch),
    }),
  getAiStatus: () =>
    request<{
      configuredModel: string;
      activeBackend: string;
      onnxLoadError: string | null;
      cachedVectors: number;
      byModel: { model: string; count: number }[];
    }>('/api/ai/status'),
  rebuildEmbeddings: () =>
    request<{ ok: boolean; job: Record<string, unknown>; deduplicated: boolean }>('/api/ai/embeddings/rebuild', {
      method: 'POST',
    }),
  submitRecommendationFeedback: (payload: {
    anime_id?: number | null;
    anilist_id?: number | null;
    title?: string;
    feedback_type: RecommendationFeedbackType;
    reason_note?: string;
    context?: Record<string, unknown>;
  }) =>
    request<{ ok: boolean }>('/api/recommendations/feedback', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  getRecommendationFeedback: () =>
    request<{ feedback: { id: number; title: string; feedback_type: RecommendationFeedbackType; reason_note: string; updated_at: string }[] }>(
      '/api/recommendations/feedback'
    ),

  // Weighted Sub-Rating Templates
  getRatingTemplates: () => request<{ templates: RatingTemplate[] }>('/api/rating-templates'),
  createRatingTemplate: (payload: {
    name: string;
    description?: string;
    scale_max: number;
    scale_step: number;
    is_default?: boolean;
    criteria: { label: string; description?: string; weight: number }[];
  }) =>
    request<{ ok: boolean; template: RatingTemplate }>('/api/rating-templates', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateRatingTemplate: (id: number, payload: Record<string, unknown>) =>
    request<{ ok: boolean; template: RatingTemplate }>(`/api/rating-templates/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  deleteRatingTemplate: (id: number) =>
    request<{ ok: boolean }>(`/api/rating-templates/${id}`, { method: 'DELETE' }),
  getAnimeSubRatings: (animeId: number, templateId?: number) =>
    request<AnimeSubRatingsResponse>(
      `/api/anime/${animeId}/sub-ratings${templateId ? `?templateId=${templateId}` : ''}`
    ),
  saveAnimeSubRatings: (
    animeId: number,
    payload: { templateId: number; ratings: { criterion_id: number; score: number | null; note?: string }[] }
  ) =>
    request<AnimeSubRatingsResponse & { ok: boolean }>(`/api/anime/${animeId}/sub-ratings`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  // Rewatch Sessions
  getWatchSessions: (animeId: number) =>
    request<{ sessions: WatchSession[]; rewatch_count: number }>(`/api/anime/${animeId}/sessions`),
  startRewatch: (
    animeId: number,
    payload?: { started_at?: string; completed_at?: string; rating?: number | null; notes?: string; status?: string }
  ) =>
    request<{ ok: boolean; session: WatchSession; sessions: WatchSession[] }>(
      `/api/anime/${animeId}/sessions/rewatch`,
      { method: 'POST', body: JSON.stringify(payload || {}) }
    ),
  updateWatchSession: (animeId: number, sessionId: number, patch: Partial<WatchSession>) =>
    request<{ ok: boolean; session: WatchSession; sessions: WatchSession[] }>(
      `/api/anime/${animeId}/sessions/${sessionId}`,
      { method: 'PATCH', body: JSON.stringify(patch) }
    ),
  deleteWatchSession: (animeId: number, sessionId: number) =>
    request<{ ok: boolean; sessions: WatchSession[] }>(
      `/api/anime/${animeId}/sessions/${sessionId}`,
      { method: 'DELETE' }
    ),

  // Canonical ID & Episode Mapping
  getAnimeMapping: (animeId: number) => request<CanonicalMappingResponse>(`/api/anime/${animeId}/mapping`),
  saveCanonicalOverride: (animeId: number, patch: Record<string, unknown>) =>
    request<{ ok: boolean }>(`/api/anime/${animeId}/mapping/identity`, {
      method: 'PUT',
      body: JSON.stringify(patch),
    }),
  saveEpisodeMappingOverride: (animeId: number, payload: Record<string, unknown>) =>
    request<{ ok: boolean; mappings: CanonicalMappingResponse['mappings'] }>(
      `/api/anime/${animeId}/mapping/episode`,
      { method: 'PUT', body: JSON.stringify(payload) }
    ),
  syncCommunityMappingDataset: () =>
    request<{ ok: boolean; job: Record<string, unknown> }>('/api/mapping/sync-dataset', { method: 'POST' }),

  // External Search & Importers
  searchExternal: (q: string) =>
    request<{ results: ExternalSearchResult[] }>(`/api/search/external?q=${encodeURIComponent(q)}`),
  getExternalPreview: (anilistId: number) =>
    request<ScoredAnime>(`/api/search/external/${anilistId}`),
  enrichLibrary: () =>
    request<{ enriched: number; failed: number; remaining: number }>('/api/enrich', {
      method: 'POST',
      body: JSON.stringify({ limit: 60 }),
    }),
  importCsvFile: (file: File) => {
    const fd = new FormData();
    fd.append('file', file);
    return request<{ success: boolean; summary: Record<string, unknown> }>('/api/import/csv', {
      method: 'POST',
      body: fd,
    });
  },
  previewImportFile: (file: File, opts?: { format?: string; conflictStrategy?: string }) => {
    const fd = new FormData();
    fd.append('file', file);
    if (opts?.format) fd.append('format', opts.format);
    if (opts?.conflictStrategy) fd.append('conflictStrategy', opts.conflictStrategy);
    return request<{ ok: boolean; preview: ImportPreviewResult }>('/api/import/preview', {
      method: 'POST',
      body: fd,
    });
  },
  executeImportFile: (file: File, opts?: { format?: string; conflictStrategy?: string }) => {
    const fd = new FormData();
    fd.append('file', file);
    if (opts?.format) fd.append('format', opts.format);
    if (opts?.conflictStrategy) fd.append('conflictStrategy', opts.conflictStrategy);
    return request<{ ok: boolean; summary: Record<string, unknown> }>('/api/import/execute', {
      method: 'POST',
      body: fd,
    });
  },
  getImportHistory: () =>
    request<{ history: { id: number; filename: string; imported_at: string; total_rows: number; anime_imported: number; anime_updated: number }[] }>(
      '/api/import/history'
    ),

  // Integrations (Plex, Jellyfin, Sonarr/Radarr, Jobs, Metadata Health)
  getIntegrations: () => request<IntegrationSettingsResponse>('/api/integrations/settings'),
  saveIntegrations: (patch: Record<string, unknown>) =>
    request<{ ok: boolean; settings: Record<string, string | boolean> }>('/api/integrations/settings', {
      method: 'PUT',
      body: JSON.stringify(patch),
    }),
  getSyncStatus: () =>
    request<{ links: Record<string, UserMediaServerLink>; runs: SyncRunRecord[] }>('/api/integrations/sync-status'),
  updateUserMediaLink: (provider: 'plex' | 'jellyfin', patch: Partial<UserMediaServerLink>) =>
    request<{ ok: boolean; link: UserMediaServerLink }>(`/api/integrations/user-link/${provider}`, {
      method: 'PUT',
      body: JSON.stringify(patch),
    }),
  testPlex: (payload: { url?: string; token?: string }) =>
    request<{ ok: boolean; machineId: string; serverVersion: string; sections: { id: string; title: string; type: string }[] }>(
      '/api/integrations/plex/test',
      { method: 'POST', body: JSON.stringify(payload) }
    ),
  syncPlex: () =>
    request<{ ok: boolean; summary: string; matchedCount: number; imported_count: number; updated_count: number; duplicates_prevented: number }>(
      '/api/integrations/plex/sync',
      { method: 'POST' }
    ),
  getUnimportedPlex: () => request<{ items: UnimportedPlexItem[] }>('/api/integrations/plex/unimported'),
  importPlexItems: (ratingKeys: string[]) =>
    request<{ ok: boolean; imported: number }>('/api/integrations/plex/import', {
      method: 'POST',
      body: JSON.stringify({ ratingKeys }),
    }),
  testJellyfin: (payload: { url?: string; apiKey?: string }) =>
    request<{
      ok: boolean;
      serverId: string;
      serverName: string;
      serverVersion: string;
      users: { id: string; name: string; isAdmin: boolean }[];
      libraries: { id: string; title: string; type: string }[];
    }>('/api/integrations/jellyfin/test', { method: 'POST', body: JSON.stringify(payload) }),
  syncJellyfin: () =>
    request<{ ok: boolean; summary: string; matchedCount: number; imported_count: number; updated_count: number; duplicates_prevented: number }>(
      '/api/integrations/jellyfin/sync',
      { method: 'POST' }
    ),
  getUnimportedJellyfin: () => request<{ items: UnimportedJellyfinItem[] }>('/api/integrations/jellyfin/unimported'),
  importJellyfinItems: (itemIds: string[]) =>
    request<{ ok: boolean; imported: number }>('/api/integrations/jellyfin/import', {
      method: 'POST',
      body: JSON.stringify({ itemIds }),
    }),
  getJellyfinLink: (id: number) =>
    request<{ link: { webUrl: string } | null }>(`/api/anime/${id}/jellyfin-link`),

  // Sonarr & Radarr Acquisition
  testArr: (payload: { type: 'sonarr' | 'radarr'; url?: string; apiKey?: string }) =>
    request<{
      ok: boolean;
      appName: string;
      version: string;
      rootFolders: { id: number; path: string }[];
      qualityProfiles: { id: number; name: string }[];
    }>('/api/integrations/arr/test', { method: 'POST', body: JSON.stringify(payload) }),
  requestAnimeArr: (id: number) =>
    request<{ ok: boolean; service: 'sonarr' | 'radarr'; arr_status: string }>(`/api/anime/${id}/request`, {
      method: 'POST',
    }),
  getArrDetails: (id: number) => request<ArrAnimeDetails>(`/api/anime/${id}/arr-details`),
  monitorArr: (id: number, payload: { seasonNumber?: number | null; monitored: boolean; searchImmediately?: boolean }) =>
    request<{ ok: boolean; service: string; monitored: boolean; seasonNumber?: number }>(`/api/anime/${id}/arr-monitor`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  toggleArrEpisodes: (id: number, episodeIds: number[], monitored: boolean) =>
    request<{ ok: boolean }>(`/api/anime/${id}/arr-episodes`, {
      method: 'PUT',
      body: JSON.stringify({ episodeIds, monitored }),
    }),
  searchArrReleases: (id: number, params?: { seasonNumber?: number | null; episodeId?: number | null }) => {
    const qs = new URLSearchParams();
    if (params?.seasonNumber !== undefined && params.seasonNumber !== null) qs.set('seasonNumber', String(params.seasonNumber));
    if (params?.episodeId !== undefined && params.episodeId !== null) qs.set('episodeId', String(params.episodeId));
    return request<{ service: string; releases: ArrReleaseItem[]; canManageDownloads: boolean }>(
      `/api/anime/${id}/arr-releases${qs.toString() ? `?${qs.toString()}` : ''}`
    );
  },
  grabArrRelease: (id: number, payload: { guid: string; indexerId: number }) =>
    request<{ ok: boolean; service: string }>(`/api/anime/${id}/arr-grab`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  getArrQueue: (refresh = false) =>
    request<{ configured: boolean; items: ArrDownloadItem[]; updatedAt: string }>(
      `/api/arr/queue${refresh ? '?refresh=1' : ''}`
    ),
  syncArrStatus: () => request<{ ok: boolean; matched: number }>('/api/arr/sync', { method: 'POST' }),

  // Jobs & Cache Health
  getJobs: () =>
    request<{ jobs: { id: number; job_type: string; status: string; progress_pct: number; progress_msg: string; attempts: number; last_error: string | null; updated_at: string }[] }>(
      '/api/jobs'
    ),
  getMetadataHealth: () =>
    request<{
      providers: { provider: string; entries: number; failingEntries: number }[];
      rateLimits: { provider: string; remaining: number | null; inCooldown: boolean; consecutiveFailures: number }[];
    }>('/api/metadata/health'),

  getPlexLink: (id: number) =>
    request<{ link: { webUrl: string; appUrl: string | null } | null }>(`/api/anime/${id}/plex-link`),
  setDubOverride: (id: number, dub_override: 'DUB' | 'SUB' | null) =>
    request<{ ok: boolean; anime: ScoredAnime }>(`/api/anime/${id}/dub-override`, {
      method: 'PUT',
      body: JSON.stringify({ dub_override }),
    }),
  setEpFeedback: (id: number, feedback: 'UP' | 'DOWN' | null) =>
    request<{ ok: boolean; anime: ScoredAnime }>(`/api/anime/${id}/ep-feedback`, {
      method: 'POST',
      body: JSON.stringify({ feedback }),
    }),
  dismissAiringBanner: (id: number) =>
    request<{ ok: boolean }>(`/api/anime/${id}/dismiss-airing-banner`, { method: 'POST' }),
  testLlm: (payload: { provider?: string; base_url?: string; model?: string; api_key?: string; timeout_ms?: number }) =>
    request<{ ok: boolean; signalCount: number; latencyMs: number; error: string | null }>(
      '/api/integrations/llm/test',
      { method: 'POST', body: JSON.stringify(payload) }
    ),

  // Weekly Discovery & Seasonal Charts
  getDiscovery: () => request<{ items: DiscoveryCandidate[] }>('/api/discovery'),
  refreshDiscovery: () =>
    request<{ count: number; weekKey: string; items: DiscoveryCandidate[] }>('/api/discovery/refresh', {
      method: 'POST',
    }),
  addDiscoveryCandidate: (id: number) =>
    request<{ ok: boolean; animeId: number }>(`/api/discovery/${id}/add`, { method: 'POST' }),
  dismissDiscoveryCandidate: (id: number) =>
    request<{ ok: boolean }>(`/api/discovery/${id}/dismiss`, { method: 'POST' }),
  getSeasonalChart: (params?: { season?: string; year?: number; refresh?: boolean }) => {
    const qs = new URLSearchParams();
    if (params?.season) qs.set('season', params.season);
    if (params?.year) qs.set('year', String(params.year));
    if (params?.refresh) qs.set('refresh', '1');
    return request<{
      season: string;
      year: number;
      items: SeasonalAnimeItem[];
      stale: boolean;
      cacheSource: string;
      warning: string | null;
    }>(`/api/seasonal${qs.toString() ? `?${qs.toString()}` : ''}`);
  },

  // Airing Calendar & Alerts
  getCalendar: () => request<{ items: CalendarEpisodeItem[]; calendarToken: string }>('/api/calendar'),
  refreshCalendar: () =>
    request<{ checked: number; newlyAiring: number; upcoming: number; items: CalendarEpisodeItem[] }>(
      '/api/calendar/refresh',
      { method: 'POST' }
    ),
  testNotification: () =>
    request<{ ok: boolean; results: Record<string, string | null> }>('/api/notifications/test', {
      method: 'POST',
    }),
};
