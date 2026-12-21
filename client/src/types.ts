export type WatchStatus = 'wishlist' | 'watching' | 'completed' | 'dropped' | 'on_hold';
export type DubStatus = 'available' | 'sub_only' | 'unavailable' | 'unknown';
export type TierKey = 'S' | 'A+' | 'A' | 'B' | 'C' | 'DROPPED';

export interface AuthUser {
  id: number;
  username: string;
  display_name: string;
  role: 'admin' | 'user';
  created_at?: string;
}

export interface AuthStatus {
  authenticated: boolean;
  needsSetup: boolean;
  registrationOpen: boolean;
  userCount: number;
  user: AuthUser | null;
}

export interface DealbreakerSettings {
  hide_no_dub: boolean;
  penalize_slow_burn: boolean;
  penalize_cringe: boolean;
  penalize_no_milestones: boolean;
  penalize_episodic_loop: boolean;
  active_mood: string;
}

export interface FitBar {
  key: string;
  label: string;
  value: number;
  inverted: boolean;
}

export interface DealbreakerWarning {
  code: string;
  severity: 'critical' | 'high' | 'medium' | 'info';
  label: string;
}

export interface AnchorRef {
  id: number;
  title: string;
  tier: string;
  similarity: number;
}

export interface ScoredAnime {
  id: number;
  title: string;
  alt_titles: string[];
  format: string;
  watch_status: WatchStatus;
  tier: TierKey | null;
  tier_position?: number;
  drop_reasons: string[];
  dropped_at_episode: number | null;
  skipped_at: string | null;
  liked_summary?: string;
  disliked_summary?: string;
  airing_status: string;
  release_year: number | null;
  episodes_watched: number;
  episodes_total: number | null;
  seasons_count: number | null;
  current_season: number;
  runtime_min: number | null;
  genres: string[];
  tags: { name: string; rank: number; category?: string }[];
  synopsis: string;
  poster_url: string | null;
  banner_url: string | null;
  personal_rating: number | null;
  personal_notes: string;
  dub_status: DubStatus;
  dub_source: string;
  original_language: string;
  // v3: Plex, Sonarr/Radarr, Dub Confidence, Airing, Ep 1-3 Gate
  plex_rating_key?: string | null;
  plex_machine_id?: string | null;
  plex_available?: boolean;
  plex_watched_count?: number;
  plex_total_episodes?: number | null;
  plex_has_en_audio?: number | null;
  plex_audio_languages?: string[];
  dub_override?: 'DUB' | 'SUB' | null;
  dub_confidence?: 'CONFIRMED' | 'LIKELY' | 'UNKNOWN';
  dub_sources?: string[];
  effective_dub_status?: DubStatus;
  effective_dub_confidence?: 'CONFIRMED' | 'LIKELY' | 'UNKNOWN';
  sonarr_series_id?: number | null;
  radarr_movie_id?: number | null;
  arr_status?: 'REQUESTED' | 'MONITORED' | 'DOWNLOADING' | 'AVAILABLE' | null;
  next_airing_at?: string | null;
  next_airing_episode?: number | null;
  airing_banner_dismissed?: boolean;
  ep_feedback?: 'UP' | 'DOWN' | null;
  ep_feedback_at?: string | null;
  mal_id: number | null;
  anilist_id: number | null;
  mal_score: number | null;
  anilist_score: number | null;
  imdb_score: number | null;
  external_links: Record<string, string>;
  is_enriched: boolean;

  // Tier-List-Anchored Engine fields
  community_rating: number | null;
  match_score: number;
  predicted_tier: 'S' | 'A+' | 'A' | 'B' | 'C';
  predicted_tier_note: string;
  why_it_fits: string;
  vibe_summary: string;
  pacing_note: string;
  profile_source: 'curated' | 'inferred';
  fit_bars: FitBar[];
  warnings: DealbreakerWarning[];
  hidden_by_dub_rule: boolean;
  closest_s_tiers: AnchorRef[];
  closest_warning_anchor: { title: string; tier: string; similarity: number } | null;
}

export interface DropReasonChip {
  id: string;
  label: string;
}

export interface MoodOption {
  id: string;
  label: string;
}

export interface DiscoverResponse {
  mood: string;
  moodOptions: MoodOption[];
  dropReasonChips: DropReasonChip[];
  dealbreakers: DealbreakerSettings;
  tonightsPick: ScoredAnime | null;
  alternatives: ScoredAnime[];
  tierSummary: {
    counts: Record<TierKey, number>;
    idealDims: Record<string, number>;
    dropReasonCounts: Record<string, number>;
  };
  counts: {
    eligibleQueue: number;
    hiddenNoDub: number;
    watching: number;
    totalAnchored: number;
    totalLibrary: number;
  };
}

export interface WatchlistResponse {
  items: ScoredAnime[];
  counts: DiscoverResponse['counts'];
  dealbreakers: DealbreakerSettings;
  hiddenNoDubCount: number;
}

export interface TierBoardResponse {
  tiers: TierKey[];
  board: Record<TierKey | 'UNRANKED_WATCHED' | 'UNRANKED_WATCHLIST' | 'UNRANKED_COMPLETED', ScoredAnime[]>;
  summary: DiscoverResponse['tierSummary'];
  dropReasonChips: DropReasonChip[];
}

export interface ExternalSearchResult {
  anilist_id: number;
  mal_id: number | null;
  title: string;
  romaji_title: string | null;
  format: string;
  airing_status: string;
  release_year: number | null;
  episodes_total: number | null;
  anilist_score: number | null;
  genres: string[];
  poster_url: string | null;
  banner_url: string | null;
  synopsis: string;
  already_in_library: boolean;
  quick_predicted_tier: string;
}

export interface IntegrationSettingsResponse {
  settings: Record<string, string | boolean>;
  logs: { id: number; source: string; status: string; summary: string; created_at: string }[];
  calendarToken: string;
  isAdmin: boolean;
  plexConfigured: boolean;
  sonarrConfigured: boolean;
  radarrConfigured: boolean;
}

export interface UnimportedPlexItem {
  ratingKey: string;
  type: string;
  title: string;
  year: number | null;
  episodes: number;
  watched: number;
}

export interface DiscoveryCandidate {
  id: number;
  anilist_id: number;
  title: string;
  cover_image: string | null;
  format: string;
  episodes: number | null;
  year: number | null;
  genres: string[];
  match_score: number;
  source_anchor_title: string;
  reason: string;
  dub_confidence: 'CONFIRMED' | 'LIKELY' | 'UNKNOWN';
  week_key: string;
}

export interface CalendarEpisodeItem {
  id: number;
  title: string;
  poster_url: string | null;
  format: string;
  watch_status: WatchStatus;
  airing_status: string;
  episodes_watched: number;
  episodes_total: number | null;
  next_airing_at: string | null;
  next_airing_episode: number | null;
  plex_available: boolean;
  arr_status: string | null;
  airing_banner_dismissed: boolean;
}
