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
  IntegrationInstanceItem,
  UncertainMatchItem,
  MappingHistoryEntry,
  AnimeRelationsGraph,
  RatingHistoryItem,
  DiscoveryIntentChip,
  NaturalDiscoveryResponse,
  InferredPreferenceItem,
  CustomListItem,
  UserGoalItem,
  ImportBatchItem,
  BackupSnapshotItem,
  AnalyticsResponse,
  JournalEntryItem,
  YearlyRetrospectiveResponse,
  CompareAnimeResponse,
  UnifiedAnimeAvailability,
  MediaCenterOverviewResponse,
  MediaActivityItem,
  QbittorrentItem,
  BackgroundJobItem,
  AnimeRelationNode,
  PersonalMemoriesResponse,
  OnboardingStateResponse,
  OnboardingRecItem,
  RecommendationFeedbackRecord,
  SocialOverviewResponse,
  SocialUserBadge,
  PublicProfileResponse,
  PublicProfileSections,
  SharedListSummary,
  SharedListDetailResponse,
  InstalledPluginItem,
  DiscoveredPluginItem,
  PluginPermissionDef,
  PluginLogItem,
  AutomationWorkflowItem,
  AutomationExecutionItem,
  AutomationMetaResponse,
} from './types';
import { enqueueOfflineMutation } from './utils/offlineQueue';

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
    reason_code?: string;
    reason_note?: string;
    context?: Record<string, unknown>;
  }) =>
    request<{ ok: boolean; feedback?: RecommendationFeedbackRecord }>('/api/recommendations/feedback', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  getRecommendationFeedback: () =>
    request<{
      feedback: RecommendationFeedbackRecord[];
      reasonCodes?: { code: string; label: string }[];
      weights?: Record<string, number>;
    }>('/api/recommendations/feedback'),
  deleteRecommendationFeedback: (id: number) =>
    request<{ ok: boolean; removed: boolean }>(`/api/recommendations/feedback/${id}`, { method: 'DELETE' }),
  resetRecommendationLearning: () =>
    request<{ ok: boolean; clearedFeedback: number }>('/api/recommendations/feedback/reset', { method: 'POST' }),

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
  previewImportFile: (
    file: File,
    opts?: { format?: string; conflictStrategy?: string; columnMapping?: Record<string, string> | null }
  ) => {
    const fd = new FormData();
    fd.append('file', file);
    if (opts?.format) fd.append('format', opts.format);
    if (opts?.conflictStrategy) fd.append('conflictStrategy', opts.conflictStrategy);
    if (opts?.columnMapping && Object.keys(opts.columnMapping).length > 0) {
      fd.append('columnMapping', JSON.stringify(opts.columnMapping));
    }
    return request<{ ok: boolean; preview: ImportPreviewResult }>('/api/import/preview', {
      method: 'POST',
      body: fd,
    });
  },
  executeImportFile: (
    file: File,
    opts?: {
      format?: string;
      conflictStrategy?: string;
      columnMapping?: Record<string, string> | null;
      conflictOverrides?: Record<string, string> | null;
    }
  ) => {
    const fd = new FormData();
    fd.append('file', file);
    if (opts?.format) fd.append('format', opts.format);
    if (opts?.conflictStrategy) fd.append('conflictStrategy', opts.conflictStrategy);
    if (opts?.columnMapping && Object.keys(opts.columnMapping).length > 0) {
      fd.append('columnMapping', JSON.stringify(opts.columnMapping));
    }
    if (opts?.conflictOverrides && Object.keys(opts.conflictOverrides).length > 0) {
      fd.append('conflictOverrides', JSON.stringify(opts.conflictOverrides));
    }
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

  // =========================================================================
  // V6 EVOLUTION ENDPOINTS
  // =========================================================================

  // Account Deletion, Key Rotation & DB Integrity
  deleteAccount: (password: string) =>
    request<{ ok: boolean; deleted: boolean }>('/api/profile/account', {
      method: 'DELETE',
      body: JSON.stringify({ password }),
    }),
  rotateEncryptionKeys: () =>
    request<{ ok: boolean; rotatedSettings: number; rotatedInstances: number }>('/api/security/rotate-keys', {
      method: 'POST',
    }),
  checkDatabaseIntegrity: () =>
    request<{ ok: boolean; dialect: string; integrity: string; foreignKeyViolations: number; dbSizeBytes: number; checkedAt: string }>(
      '/api/system/integrity'
    ),

  // Job Controls
  retryJob: (id: number) => request<{ ok: boolean }>(`/api/jobs/${id}/retry`, { method: 'POST' }),
  cancelJob: (id: number) => request<{ ok: boolean }>(`/api/jobs/${id}/cancel`, { method: 'POST' }),

  // Media Server Dry-Run, Emby & Multi-Instance Registry
  syncPlexDryRun: () =>
    request<{ ok: boolean; dryRun: boolean; summary: string; imported_count: number; updated_count: number; duplicates_prevented: number }>(
      '/api/integrations/plex/sync',
      { method: 'POST', body: JSON.stringify({ dryRun: true }) }
    ),
  syncJellyfinDryRun: () =>
    request<{ ok: boolean; dryRun: boolean; summary: string; imported_count: number; updated_count: number; duplicates_prevented: number }>(
      '/api/integrations/jellyfin/sync',
      { method: 'POST', body: JSON.stringify({ dryRun: true }) }
    ),
  testEmby: (payload?: { url?: string; apiKey?: string }) =>
    request<{
      ok: boolean;
      serverName: string;
      version: string;
      serverId: string;
      users: { id: string; name: string }[];
      libraries: { id: string; name: string; collectionType: string }[];
    }>('/api/integrations/emby/test', { method: 'POST', body: JSON.stringify(payload || {}) }),
  syncEmby: (dryRun = false) =>
    request<{
      ok: boolean;
      dryRun?: boolean;
      summary: string;
      imported_count: number;
      updated_count: number;
      duplicates_prevented: number;
    }>('/api/integrations/emby/sync', { method: 'POST', body: JSON.stringify({ dryRun }) }),
  getEmbyUnimported: () => request<{ items: UnimportedJellyfinItem[] }>('/api/integrations/emby/unimported'),
  importEmbyItems: (itemIds: string[]) =>
    request<{ ok: boolean; imported: number }>('/api/integrations/emby/import', {
      method: 'POST',
      body: JSON.stringify({ itemIds }),
    }),
  getEmbyLink: (id: number) => request<{ link: { webUrl: string } | null }>(`/api/anime/${id}/emby-link`),

  getIntegrationInstances: (serviceType?: string) =>
    request<{ instances: IntegrationInstanceItem[] }>(
      `/api/integrations/instances${serviceType ? `?service_type=${encodeURIComponent(serviceType)}` : ''}`
    ),
  saveIntegrationInstance: (payload: {
    id?: number;
    service_type: IntegrationInstanceItem['service_type'];
    name: string;
    url: string;
    secret?: string;
    config?: Record<string, unknown>;
    enabled?: boolean;
    is_default?: boolean;
    allow_insecure_tls?: boolean;
  }) =>
    request<{ ok: boolean; id: number; instances: IntegrationInstanceItem[] }>('/api/integrations/instances', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  deleteIntegrationInstance: (id: number) =>
    request<{ ok: boolean }>(`/api/integrations/instances/${id}`, { method: 'DELETE' }),

  // Arr Download Cancel & Media Refresh
  cancelArrDownload: (service: 'sonarr' | 'radarr', queueId: number, blocklist = false) =>
    request<{ ok: boolean }>(`/api/arr/queue/${service}/${queueId}?removeFromClient=true&blocklist=${blocklist}`, {
      method: 'DELETE',
    }),
  refreshMediaLibraries: () =>
    request<{ ok: boolean; results: Record<string, string | null> }>('/api/integrations/refresh-libraries', {
      method: 'POST',
    }),

  // Franchise Relations, Mapping History/Rollback & Uncertain Matches
  getAnimeRelations: (id: number, refresh = false) =>
    request<AnimeRelationsGraph>(`/api/anime/${id}/relations${refresh ? '?refresh=1' : ''}`),
  getMappingHistory: (id: number) =>
    request<{ canonicalId: number; history: MappingHistoryEntry[] }>(`/api/anime/${id}/mapping/history`),
  rollbackMapping: (id: number, historyId: number) =>
    request<{ ok: boolean }>(`/api/anime/${id}/mapping/rollback`, {
      method: 'POST',
      body: JSON.stringify({ historyId }),
    }),
  getUncertainMatches: (status = 'pending') =>
    request<{ matches: UncertainMatchItem[] }>(`/api/mapping/uncertain?status=${encodeURIComponent(status)}`),
  resolveUncertainMatch: (id: number, payload: { action: 'approve' | 'reject'; animeId?: number | null }) =>
    request<{ ok: boolean }>(`/api/mapping/uncertain/${id}/resolve`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  // Natural-Language Mood Discovery, Inferred Preferences & Rating History
  getDiscoveryChips: () => request<{ chips: DiscoveryIntentChip[] }>('/api/discover/chips'),
  discoverNatural: (payload: { query?: string; chips?: string[]; includeRewatches?: boolean; limit?: number }) =>
    request<NaturalDiscoveryResponse>('/api/discover/natural', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  getInferredPreferences: () => request<{ preferences: InferredPreferenceItem[] }>('/api/taste-profile/inferred'),
  updateInferredPreference: (
    prefKey: string,
    patch: { polarity?: 'positive' | 'negative'; strength?: 'strong' | 'mild' | 'dislike' | 'dealbreaker'; dismissed?: boolean }
  ) =>
    request<{ ok: boolean; preference: InferredPreferenceItem }>(
      `/api/taste-profile/inferred/${encodeURIComponent(prefKey)}`,
      { method: 'PATCH', body: JSON.stringify(patch) }
    ),
  getRatingHistory: (id: number) => request<{ history: RatingHistoryItem[] }>(`/api/anime/${id}/rating-history`),

  // Custom & Smart Lists, Bulk Operations & Completion Goals
  getLists: () => request<{ lists: CustomListItem[] }>('/api/lists'),
  createList: (payload: {
    name: string;
    description?: string;
    color?: string;
    is_smart?: boolean;
    smart_rules?: CustomListItem['smart_rules'];
  }) =>
    request<{ ok: boolean; list: CustomListItem }>('/api/lists', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  deleteList: (id: number) => request<{ ok: boolean }>(`/api/lists/${id}`, { method: 'DELETE' }),
  addAnimeToList: (listId: number, animeIds: number[]) =>
    request<{ ok: boolean; added: number }>(`/api/lists/${listId}/items`, {
      method: 'POST',
      body: JSON.stringify({ animeIds }),
    }),
  removeAnimeFromList: (listId: number, animeId: number) =>
    request<{ ok: boolean }>(`/api/lists/${listId}/items/${animeId}`, { method: 'DELETE' }),
  executeBulkAnimeAction: (payload: {
    animeIds: number[];
    action: 'set_status' | 'set_tier' | 'add_to_list' | 'add_tag' | 'delete';
    value?: unknown;
  }) =>
    request<{ ok: boolean; affected: number }>('/api/anime/bulk', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  getGoals: () => request<{ goals: UserGoalItem[] }>('/api/goals'),
  createGoal: (payload: {
    title: string;
    goal_type?: 'anime_completed' | 'episodes_watched' | 'rewatches';
    target_value: number;
    year?: number | null;
    deadline?: string | null;
  }) =>
    request<{ ok: boolean; goal: UserGoalItem }>('/api/goals', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  deleteGoal: (id: number) => request<{ ok: boolean }>(`/api/goals/${id}`, { method: 'DELETE' }),

  // Import Batch Rollback & Encrypted Backups
  getImportBatches: () => request<{ batches: ImportBatchItem[] }>('/api/import/batches'),
  rollbackImportBatch: (batchId: number) =>
    request<{ ok: boolean; removedCount: number; restoredCount: number }>(`/api/import/batches/${batchId}/rollback`, {
      method: 'POST',
    }),
  getBackups: () => request<{ snapshots: BackupSnapshotItem[] }>('/api/backups'),
  createBackup: (payload?: { passphrase?: string; keepCount?: number }) =>
    request<{ ok: boolean; snapshot: BackupSnapshotItem }>('/api/backups', {
      method: 'POST',
      body: JSON.stringify(payload || {}),
    }),
  verifyBackup: (id: number) =>
    request<{ ok: boolean; valid: boolean; reason?: string; checksum?: string }>(`/api/backups/${id}/verify`, {
      method: 'POST',
    }),
  restoreBackup: (payload: { file?: File; snapshotId?: number; passphrase?: string; conflictStrategy?: string }) => {
    const fd = new FormData();
    if (payload.file) fd.append('file', payload.file);
    if (payload.snapshotId) fd.append('snapshotId', String(payload.snapshotId));
    if (payload.passphrase) fd.append('passphrase', payload.passphrase);
    fd.append('conflictStrategy', payload.conflictStrategy || 'merge_safe');
    return request<{ ok: boolean; decrypted: boolean; added: number; updated: number; merged: number }>(
      '/api/backups/restore',
      { method: 'POST', body: fd }
    );
  },
  deleteBackup: (id: number) => request<{ ok: boolean }>(`/api/backups/${id}`, { method: 'DELETE' }),

  // Analytics, Personal Journal & Side-by-Side Comparison
  getAnalytics: (params?: { year?: number | null; from?: string; to?: string; preset?: string; tzOffsetMin?: number; refresh?: boolean }) => {
    const qs = new URLSearchParams();
    if (params?.year) qs.set('year', String(params.year));
    if (params?.from) qs.set('from', params.from);
    if (params?.to) qs.set('to', params.to);
    if (params?.preset) qs.set('preset', params.preset);
    if (params?.tzOffsetMin !== undefined) qs.set('tzOffsetMin', String(params.tzOffsetMin));
    if (params?.refresh) qs.set('refresh', '1');
    return request<AnalyticsResponse>(`/api/analytics${qs.toString() ? `?${qs.toString()}` : ''}`);
  },
  getJournal: (params?: {
    animeId?: number;
    search?: string;
    year?: number;
    mood?: string;
    tag?: string;
    entryType?: string;
    from?: string;
    to?: string;
    milestonesOnly?: boolean;
    includeSpoilers?: boolean;
  }) => {
    const qs = new URLSearchParams();
    if (params?.animeId) qs.set('animeId', String(params.animeId));
    if (params?.search) qs.set('search', params.search);
    if (params?.year) qs.set('year', String(params.year));
    if (params?.mood) qs.set('mood', params.mood);
    if (params?.tag) qs.set('tag', params.tag);
    if (params?.entryType) qs.set('entryType', params.entryType);
    if (params?.from) qs.set('from', params.from);
    if (params?.to) qs.set('to', params.to);
    if (params?.milestonesOnly) qs.set('milestonesOnly', 'true');
    if (params?.includeSpoilers === false) qs.set('includeSpoilers', 'false');
    return request<{
      entries: JournalEntryItem[];
      totalCount?: number;
      allTags?: string[];
      allMoods?: string[];
      noteHits?: { anime_id: number; anime_title: string; anime_poster_url: string | null; field: string; snippet: string }[];
    }>(`/api/journal${qs.toString() ? `?${qs.toString()}` : ''}`);
  },
  createJournalEntry: (payload: {
    anime_id?: number | null;
    episode_number?: number | null;
    session_id?: number | null;
    title?: string;
    body: string;
    mood_tag?: string;
    rating?: number | null;
    tags?: string[];
    has_spoiler?: boolean;
    is_milestone?: boolean;
    is_private?: boolean;
    favorite_scene?: string;
    favorite_character?: string;
    entry_type?: string;
    watched_date?: string;
  }) =>
    request<{ ok: boolean; entry: JournalEntryItem }>('/api/journal', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateJournalEntry: (id: number, patch: Record<string, unknown>) =>
    request<{ ok: boolean; entry: JournalEntryItem }>(`/api/journal/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),
  deleteJournalEntry: (id: number) => request<{ ok: boolean }>(`/api/journal/${id}`, { method: 'DELETE' }),
  getJournalMemories: () => request<PersonalMemoriesResponse>('/api/journal/memories'),
  getJournalExportUrl: (format: 'json' | 'markdown' = 'json') => `/api/journal/export?format=${format}`,
  getRetrospective: (year?: number) =>
    request<YearlyRetrospectiveResponse>(`/api/journal/retrospective${year ? `?year=${year}` : ''}`),
  compareAnime: (a: number, b: number) =>
    request<CompareAnimeResponse>(`/api/compare?a=${a}&b=${b}`),

  // Franchise Graph Expansion & Quick Add
  expandFranchiseNode: (anilistId: number) =>
    request<{ anilistId: number; nodes: AnimeRelationNode[]; edges: { id: string; source: number; target: number; relation_type: string; relation_label: string; provider: string }[] }>(
      `/api/franchise/expand/${anilistId}`
    ),
  addFranchiseNode: (node: Partial<AnimeRelationNode>, watchStatus = 'wishlist') =>
    request<{ ok: boolean; created: boolean; anime: ScoredAnime }>('/api/franchise/add', {
      method: 'POST',
      body: JSON.stringify({ node, watchStatus }),
    }),

  // AniList Public Username Fetch for Migration Wizard
  fetchAniListUsername: (username: string) =>
    request<{ ok: boolean; username: string; count: number; exportJson: Record<string, unknown> }>(
      '/api/import/fetch-anilist',
      { method: 'POST', body: JSON.stringify({ username }) }
    ),

  // Adaptive Onboarding
  getOnboardingState: () => request<OnboardingStateResponse>('/api/onboarding/state'),
  saveOnboardingProgress: (patch: Record<string, unknown>) =>
    request<OnboardingStateResponse>('/api/onboarding/progress', {
      method: 'PUT',
      body: JSON.stringify(patch),
    }),
  getOnboardingRecommendations: (limit = 6) =>
    request<{ recommendations: OnboardingRecItem[]; profileSummary: Record<string, unknown> }>(
      '/api/onboarding/recommendations',
      { method: 'POST', body: JSON.stringify({ limit }) }
    ),
  completeOnboarding: (payload?: Record<string, unknown>) =>
    request<{ ok: boolean; completed: boolean }>('/api/onboarding/complete', {
      method: 'POST',
      body: JSON.stringify(payload || {}),
    }),
  restartOnboarding: () => request<OnboardingStateResponse>('/api/onboarding/restart', { method: 'POST' }),

  // Opt-In Social Profiles & Friends
  getSocialOverview: () => request<SocialOverviewResponse>('/api/social/overview'),
  updateSocialSettings: (patch: { profile_visibility?: 'private' | 'friends' | 'public'; public_sections?: Partial<PublicProfileSections> }) =>
    request<{ profile_visibility: 'private' | 'friends' | 'public'; public_sections: PublicProfileSections }>(
      '/api/social/settings',
      { method: 'PUT', body: JSON.stringify(patch) }
    ),
  searchSocialUsers: (q: string) =>
    request<{ users: SocialUserBadge[] }>(`/api/social/search?q=${encodeURIComponent(q)}`),
  getPublicProfile: (username: string) =>
    request<PublicProfileResponse>(`/api/social/profile/${encodeURIComponent(username)}`),
  sendFriendRequest: (username: string) =>
    request<{ ok: boolean; status: string }>('/api/social/friends/request', {
      method: 'POST',
      body: JSON.stringify({ username }),
    }),
  respondFriendRequest: (friendshipId: number, action: 'accept' | 'reject') =>
    request<{ ok: boolean; status: string }>(`/api/social/friends/${friendshipId}/respond`, {
      method: 'POST',
      body: JSON.stringify({ action }),
    }),
  removeFriend: (userId: number) => request<{ ok: boolean }>(`/api/social/friends/${userId}`, { method: 'DELETE' }),
  blockUser: (userId: number) =>
    request<{ ok: boolean }>('/api/social/block', { method: 'POST', body: JSON.stringify({ userId }) }),
  unblockUser: (userId: number) => request<{ ok: boolean }>(`/api/social/block/${userId}`, { method: 'DELETE' }),
  reportUser: (userId: number, reason: string, detail = '') =>
    request<{ ok: boolean }>('/api/social/report', {
      method: 'POST',
      body: JSON.stringify({ userId, reason, detail }),
    }),

  // Collaborative Shared Lists
  getSharedLists: () =>
    request<{ ownedLists: SharedListSummary[]; sharedWithMe: SharedListSummary[] }>('/api/shared-lists'),
  getSharedListDetail: (listId: number) => request<SharedListDetailResponse>(`/api/shared-lists/${listId}`),
  inviteSharedListMember: (listId: number, username: string, role: 'editor' | 'viewer') =>
    request<{ ok: boolean }>(`/api/shared-lists/${listId}/invite`, {
      method: 'POST',
      body: JSON.stringify({ username, role }),
    }),
  respondSharedListInvite: (listId: number, accept: boolean) =>
    request<{ ok: boolean; status: string }>(`/api/shared-lists/${listId}/respond`, {
      method: 'POST',
      body: JSON.stringify({ accept }),
    }),
  updateSharedListMemberRole: (listId: number, userId: number, role: 'editor' | 'viewer') =>
    request<{ ok: boolean; role: string }>(`/api/shared-lists/${listId}/members/${userId}`, {
      method: 'PATCH',
      body: JSON.stringify({ role }),
    }),
  removeSharedListMember: (listId: number, userId: number) =>
    request<{ ok: boolean }>(`/api/shared-lists/${listId}/members/${userId}`, { method: 'DELETE' }),
  addSharedListItem: (listId: number, animeId: number, note = '') =>
    request<{ ok: boolean }>(`/api/shared-lists/${listId}/items`, {
      method: 'POST',
      body: JSON.stringify({ animeId, note }),
    }),
  removeSharedListItem: (listId: number, animeId: number) =>
    request<{ ok: boolean }>(`/api/shared-lists/${listId}/items/${animeId}`, { method: 'DELETE' }),
  addSharedListComment: (listId: number, body: string, animeId: number | null = null) =>
    request<{ ok: boolean; id: number }>(`/api/shared-lists/${listId}/comments`, {
      method: 'POST',
      body: JSON.stringify({ body, animeId }),
    }),

  // Controlled Plugin Architecture
  getPlugins: () =>
    request<{
      apiVersion: string;
      isAdmin: boolean;
      permissions: PluginPermissionDef[];
      extensionPoints: string[];
      installed: InstalledPluginItem[];
      available: DiscoveredPluginItem[];
    }>('/api/plugins'),
  installPlugin: (pluginId: string, grantedPermissions?: string[]) =>
    request<{ ok: boolean; plugin: InstalledPluginItem }>('/api/plugins/install', {
      method: 'POST',
      body: JSON.stringify({ pluginId, grantedPermissions }),
    }),
  enablePlugin: (pluginId: string) =>
    request<{ ok: boolean; plugin: InstalledPluginItem }>(`/api/plugins/${encodeURIComponent(pluginId)}/enable`, {
      method: 'POST',
    }),
  disablePlugin: (pluginId: string) =>
    request<{ ok: boolean; plugin: InstalledPluginItem }>(`/api/plugins/${encodeURIComponent(pluginId)}/disable`, {
      method: 'POST',
    }),
  configurePlugin: (pluginId: string, payload: { config?: Record<string, unknown>; grantedPermissions?: string[] }) =>
    request<{ ok: boolean; plugin: InstalledPluginItem }>(`/api/plugins/${encodeURIComponent(pluginId)}/config`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  uninstallPlugin: (pluginId: string) =>
    request<{ ok: boolean }>(`/api/plugins/${encodeURIComponent(pluginId)}`, { method: 'DELETE' }),
  getPluginLogs: (pluginId: string) =>
    request<{ logs: PluginLogItem[] }>(`/api/plugins/${encodeURIComponent(pluginId)}/logs`),
  getPluginWidget: (pluginId: string) =>
    request<{ supported: boolean; data: Record<string, unknown> | null }>(`/api/plugins/${encodeURIComponent(pluginId)}/widget`),

  // Visual Automation Builder
  getAutomationMeta: () => request<AutomationMetaResponse>('/api/automations/meta'),
  getAutomations: () =>
    request<{ workflows: AutomationWorkflowItem[]; executions: AutomationExecutionItem[] }>('/api/automations'),
  createAutomation: (payload: Partial<AutomationWorkflowItem>) =>
    request<{ ok: boolean; workflow: AutomationWorkflowItem }>('/api/automations', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateAutomation: (id: number, patch: Partial<AutomationWorkflowItem>) =>
    request<{ ok: boolean; workflow: AutomationWorkflowItem }>(`/api/automations/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),
  deleteAutomation: (id: number) => request<{ ok: boolean }>(`/api/automations/${id}`, { method: 'DELETE' }),
  testAutomation: (id: number, samplePayload?: Record<string, unknown>) =>
    request<{
      executed: boolean;
      status: string;
      dryRun: boolean;
      conditions?: { matched: boolean; combinator?: string; trace?: Record<string, unknown>[] };
      actionsLog: { type: string; ok: boolean; simulated?: boolean; detail?: string; error?: string }[];
      error?: string | null;
      durationMs?: number;
    }>(`/api/automations/${id}/test`, {
      method: 'POST',
      body: JSON.stringify({ samplePayload: samplePayload || {} }),
    }),

  // Unified Media Center & 7-State Availability
  getMediaCenterOverview: (probe = true) =>
    request<MediaCenterOverviewResponse>(`/api/media-center/overview?probe=${probe ? 'true' : 'false'}`),
  getMediaCenterLibraries: () =>
    request<{
      servers: Record<string, unknown>[];
      summary: {
        totalIndexed: number;
        unmatchedCount: number;
        inaccessibleCount: number;
        duplicateCount: number;
        removedCount: number;
        uncertainCount: number;
      };
      recentIndexed: Record<string, unknown>[];
      unmatched: Record<string, unknown>[];
      inaccessible: Record<string, unknown>[];
      duplicates: Record<string, unknown>[];
      removed: Record<string, unknown>[];
      uncertainMatches: UncertainMatchItem[];
    }>('/api/media-center/libraries'),
  scanMediaLibrary: (payload: { provider: 'plex' | 'jellyfin' | 'all'; instanceId?: number; libraryId?: string }) =>
    request<{ ok: boolean; latencyMs?: number; triggered?: string[] }>('/api/media-center/libraries/scan', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  getAnimeAvailability: (animeId: number) =>
    request<{ ok: boolean; availability: UnifiedAnimeAvailability; arr: ArrAnimeDetails | null }>(
      `/api/anime/${animeId}/availability`
    ),
  updateAnimeArrSettings: (
    animeId: number,
    payload: {
      qualityProfileId?: number | null;
      rootFolderPath?: string | null;
      monitored?: boolean;
      monitoringStrategy?: string | null;
      instanceId?: number | null;
    }
  ) =>
    request<{ ok: boolean; service: string; qualityProfileId?: number; rootFolderPath?: string; monitored?: boolean }>(
      `/api/anime/${animeId}/arr-settings`,
      { method: 'PUT', body: JSON.stringify(payload) }
    ),
  syncAnimeWatchState: (animeId: number) =>
    request<{ ok: boolean; results: Record<string, unknown> }>(`/api/anime/${animeId}/sync-watch-state`, {
      method: 'POST',
    }),
  getMediaCenterAcquisition: () =>
    request<{
      summary: Record<string, number>;
      missingSeries: Record<string, unknown>[];
      missingMovies: Record<string, unknown>[];
      missingOvasSpecials: Record<string, unknown>[];
      unindexedImports: Record<string, unknown>[];
      recommendedUpgrades: Record<string, unknown>[];
    }>('/api/media-center/acquisition'),
  bulkArrAcquisition: (payload: {
    animeIds: number[];
    action: string;
    qualityProfileId?: number | null;
    rootFolderPath?: string | null;
    monitoringStrategy?: string | null;
    searchImmediately?: boolean;
  }) =>
    request<{ ok: boolean; succeeded: number; failed: number; totalTargeted: number; results: Record<string, unknown>[] }>(
      '/api/media-center/acquisition/bulk',
      { method: 'POST', body: JSON.stringify(payload) }
    ),
  autoSelectRelease: (payload: { animeId: number; seasonNumber?: number | null; episodeId?: number | null; dryRun?: boolean }) =>
    request<{ ok: boolean; dryRun: boolean; selected?: ArrReleaseItem; reason?: string; totalEvaluated: number }>(
      '/api/media-center/releases/auto-select',
      { method: 'POST', body: JSON.stringify(payload) }
    ),
  getMediaCenterDownloads: (fresh = false) =>
    request<{
      queue: { configured: boolean; items: ArrDownloadItem[]; errors?: Record<string, unknown>[]; updatedAt: string };
      restricted: boolean;
      history: Record<string, unknown>[];
      qbittorrent: { configured: boolean; torrents: QbittorrentItem[] };
    }>(`/api/media-center/downloads${fresh ? '?fresh=true' : ''}`),
  retryFailedDownload: (payload: {
    service: 'sonarr' | 'radarr';
    queueId: number | string;
    seriesId?: number | null;
    seasonNumber?: number | null;
    episodeId?: number | null;
    movieId?: number | null;
    instanceId?: number | null;
  }) =>
    request<{ ok: boolean; searchTriggered: boolean; command: string | null }>('/api/media-center/downloads/retry', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  controlQbittorrent: (hash: string, action: 'pause' | 'resume' | 'delete', instanceId?: number) =>
    request<{ ok: boolean }>(`/api/media-center/downloads/qbit/${encodeURIComponent(hash)}/${action}`, {
      method: 'POST',
      body: JSON.stringify({ instanceId }),
    }),
  getMediaCenterSync: () =>
    request<{
      cursors: Record<string, unknown>[];
      runs: SyncRunRecord[];
      links: UserMediaServerLink[];
      deadLetterJobs: BackgroundJobItem[];
      activeJobs: BackgroundJobItem[];
      uncertainMatches: UncertainMatchItem[];
    }>('/api/media-center/sync'),
  runMediaCenterSync: (payload: { provider: 'plex' | 'jellyfin' | 'all'; dryRun?: boolean; instanceId?: number | null }) =>
    request<{ ok: boolean; dryRun: boolean; results: Record<string, unknown> }>('/api/media-center/sync/run', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  retryMediaJob: (jobId: number) =>
    request<{ ok: boolean; job: BackgroundJobItem }>(`/api/media-center/jobs/${jobId}/retry`, { method: 'POST' }),
  getMediaCenterActivity: (params?: { provider?: string; eventType?: string; limit?: number }) => {
    const qs = new URLSearchParams();
    if (params?.provider && params.provider !== 'all') qs.set('provider', params.provider);
    if (params?.eventType && params.eventType !== 'all') qs.set('eventType', params.eventType);
    if (params?.limit) qs.set('limit', String(params.limit));
    return request<{ items: MediaActivityItem[] }>(
      `/api/media-center/activity${qs.toString() ? `?${qs.toString()}` : ''}`
    );
  },
  getMediaCenterDiagnostics: () =>
    request<{
      generatedAt: string;
      services: MediaCenterOverviewResponse['services'];
      webhooks: { plexConfigured: boolean; jellyfinConfigured: boolean; embyConfigured: boolean };
      unindexedImports: Record<string, unknown>[];
      duplicateAnime: { reason: string; items: Record<string, unknown>[] }[];
      uncertainMatchesCount: number;
      syncCursors: Record<string, unknown>[];
      recentErrors: MediaActivityItem[];
    }>('/api/media-center/diagnostics'),
  getDiagnosticsExportUrl: () => '/api/media-center/diagnostics/export',
  testOptionalService: (
    service: 'prowlarr' | 'bazarr' | 'seerr' | 'qbittorrent',
    payload?: Record<string, unknown>
  ) =>
    request<Record<string, unknown>>(`/api/integrations/${service}/test`, {
      method: 'POST',
      body: JSON.stringify(payload || {}),
    }),
  triggerProwlarrSync: () =>
    request<{ ok: boolean }>('/api/integrations/prowlarr/sync', { method: 'POST' }),
  updateSeerrRequest: (id: number, action: 'approve' | 'decline') =>
    request<{ ok: boolean }>(`/api/integrations/seerr/requests/${id}/${action}`, { method: 'POST' }),
};

export async function updateAnimeOfflineSafe(
  id: number,
  patch: Record<string, unknown>,
  label = 'Anime update'
): Promise<{ queuedOffline: boolean }> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    enqueueOfflineMutation({
      method: 'PATCH',
      url: `/api/anime/${id}`,
      body: patch,
      animeId: id,
      label,
    });
    return { queuedOffline: true };
  }
  try {
    await api.updateAnime(id, patch);
    return { queuedOffline: false };
  } catch (err) {
    // Only queue on true network failure (TypeError: Failed to fetch), never on HTTP 4xx validation error
    if (err instanceof TypeError) {
      enqueueOfflineMutation({
        method: 'PATCH',
        url: `/api/anime/${id}`,
        body: patch,
        animeId: id,
        label,
      });
      return { queuedOffline: true };
    }
    throw err;
  }
}
