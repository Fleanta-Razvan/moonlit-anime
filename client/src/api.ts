import type {
  AuthStatus,
  AuthUser,
  DiscoverResponse,
  WatchlistResponse,
  TierBoardResponse,
  ScoredAnime,
  DealbreakerSettings,
  ExternalSearchResult,
  TierKey,
  IntegrationSettingsResponse,
  UnimportedPlexItem,
  DiscoveryCandidate,
  CalendarEpisodeItem,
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
  // Auth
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
    request<{ users: AuthUser[]; registrationOpen: boolean }>('/api/auth/users'),
  updateAuthConfig: (payload: { registrationOpen: boolean }) =>
    request<{ registrationOpen: boolean }>('/api/auth/config', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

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

  // Dealbreakers
  getDealbreakers: () =>
    request<{
      settings: DealbreakerSettings;
      defs: import('./types').DealbreakerDef[];
      genreProfiles: import('./types').GenreProfileMeta[];
    }>('/api/dealbreakers'),
  updateDealbreakers: (patch: Partial<DealbreakerSettings>) =>
    request<DealbreakerSettings>('/api/dealbreakers', { method: 'PUT', body: JSON.stringify(patch) }),

  // External Search & Data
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

  // V3: Integrations (Plex, Sonarr/Radarr, Notifications)
  getIntegrations: () => request<IntegrationSettingsResponse>('/api/integrations/settings'),
  saveIntegrations: (patch: Record<string, unknown>) =>
    request<{ ok: boolean; settings: Record<string, string | boolean> }>('/api/integrations/settings', {
      method: 'PUT',
      body: JSON.stringify(patch),
    }),
  testPlex: (payload: { url?: string; token?: string }) =>
    request<{ ok: boolean; machineId: string; serverVersion: string; sections: { id: string; title: string; type: string }[] }>(
      '/api/integrations/plex/test',
      { method: 'POST', body: JSON.stringify(payload) }
    ),
  syncPlex: () =>
    request<{ ok: boolean; summary: string; matchedCount: number; progressUpdated: number }>('/api/integrations/plex/sync', {
      method: 'POST',
    }),
  getUnimportedPlex: () => request<{ items: UnimportedPlexItem[] }>('/api/integrations/plex/unimported'),
  importPlexItems: (ratingKeys: string[]) =>
    request<{ ok: boolean; imported: number }>('/api/integrations/plex/import', {
      method: 'POST',
      body: JSON.stringify({ ratingKeys }),
    }),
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

  // V3: Weekly Discovery
  getDiscovery: () => request<{ items: DiscoveryCandidate[] }>('/api/discovery'),
  refreshDiscovery: () =>
    request<{ count: number; weekKey: string; items: DiscoveryCandidate[] }>('/api/discovery/refresh', {
      method: 'POST',
    }),
  addDiscoveryCandidate: (id: number) =>
    request<{ ok: boolean; animeId: number }>(`/api/discovery/${id}/add`, { method: 'POST' }),
  dismissDiscoveryCandidate: (id: number) =>
    request<{ ok: boolean }>(`/api/discovery/${id}/dismiss`, { method: 'POST' }),

  // V3: Airing Calendar & Alerts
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
