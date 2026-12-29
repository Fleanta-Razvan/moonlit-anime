export type WatchStatus = 'wishlist' | 'watching' | 'completed' | 'dropped' | 'on_hold';
export type DubStatus = 'available' | 'sub_only' | 'unavailable' | 'unknown';
export type TierKey = 'S' | 'A+' | 'A' | 'B' | 'C' | 'DROPPED';
export type AcquisitionState =
  | 'not_monitored'
  | 'monitored'
  | 'missing'
  | 'downloading'
  | 'available_locally'
  | 'fully_acquired';
export type RecommendationFeedbackType =
  | 'excellent'
  | 'interested'
  | 'not_interested'
  | 'already_watched'
  | 'added_to_watchlist'
  | 'watched_enjoyed'
  | 'watched_disliked'
  | 'not_my_taste'
  | 'not_relevant'
  | 'wrong_reasons'
  | 'more_like_this'
  | 'something_different'
  | 'hide';

export interface PublicProfileSections {
  favorites: boolean;
  tiers: boolean;
  stats: boolean;
  watchlist: boolean;
  goals: boolean;
}

export type ProfileBannerStyle = 'nebula' | 'sunset' | 'cyber' | 'sakura' | 'emerald' | 'anime';
export type AvatarFrameStyle = 'ring' | 'glow' | 'gold' | 'prism' | 'minimal';

export interface ProfileMeta {
  tagline: string;
  status_badge: string;
  watching_mood: string;
  favorite_character: string;
  favorite_studio: string;
  favorite_quote: string;
  avatar_frame: AvatarFrameStyle;
  location: string;
  banner_style: ProfileBannerStyle;
  banner_anime_id: number | null;
  favorite_genres: string[];
  pinned_anime_ids: number[];
  social_links: {
    anilist: string;
    mal: string;
    website: string;
  };
}

export interface AuthUser {
  id: number;
  username: string;
  display_name: string;
  role: 'admin' | 'user';
  bio?: string;
  avatar_url?: string | null;
  has_avatar?: boolean;
  profile_theme?: string;
  accent_color?: string;
  language?: string;
  timezone?: string;
  display_prefs?: Record<string, unknown>;
  privacy_prefs?: Record<string, unknown>;
  notification_prefs?: Record<string, unknown>;
  profile_meta?: ProfileMeta;
  onboarding_completed?: boolean;
  profile_visibility?: 'private' | 'friends' | 'public';
  public_sections?: PublicProfileSections;
  created_at?: string;
}

export interface AuthStatus {
  authenticated: boolean;
  needsSetup: boolean;
  registrationOpen: boolean;
  userCount: number;
  user: AuthUser | null;
}

export interface UserSessionInfo {
  id: string;
  user_agent: string;
  ip_address: string;
  created_at: string;
  last_seen_at: string;
  expires_at: string;
  current: boolean;
}

export interface DealbreakerSettings {
  hide_no_dub: boolean;
  penalize_slow_burn: boolean;
  penalize_cringe: boolean;
  penalize_no_milestones: boolean;
  penalize_episodic_loop: boolean;
  penalize_fanservice: boolean;
  penalize_harem: boolean;
  penalize_incomplete: boolean;
  penalize_gore: boolean;
  penalize_cgi: boolean;
  penalize_filler: boolean;
  active_mood: string;
}

export interface DealbreakerDef {
  key: keyof DealbreakerSettings;
  label: string;
  description: string;
  appliesTo: string[] | null;
  default: boolean;
  legacy?: boolean;
}

export interface GenreProfileMeta {
  key: string;
  label: string;
  dimDefs?: { key: string; label: string; inverted: boolean }[];
  moods: { id: string; label: string }[];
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
  rewatchCount?: number;
}

export interface RecommendationExplanation {
  why_selected: string;
  narrative?: string;
  match_tier?: 'strong' | 'moderate' | 'potential' | 'exploratory';
  recommendation_type?: 'safe' | 'balanced' | 'exploratory';
  is_exploratory?: boolean;
  matched_preferences: string[];
  preference_sources?: {
    explicit: string[];
    inferred: string[];
  };
  resembles: AnchorRef[];
  similar_anime_reasoning?: {
    id: number;
    title: string;
    tier: string;
    similarity: number;
    overlap: string[];
    differences: string[];
    why_despite_differences: string;
  }[];
  influenced_by_notes: {
    polarity: 'positive' | 'negative';
    sourceTitle: string;
    snippet: string;
    impact: string;
  }[];
  potential_conflicts: string[];
  confidence: number;
  confidence_label: string;
  confidence_tier?: 'high' | 'limited' | 'exploratory';
  score_breakdown: Record<string, number>;
  dimension_breakdown?: {
    key: string;
    label: string;
    direction: 'positive' | 'negative' | 'neutral';
    strength: 'strong' | 'moderate' | 'mild';
    relativePct: number;
    description: string;
  }[];
  user_feedback: RecommendationFeedbackType | null;
  user_feedback_id?: number | null;
  user_feedback_reason?: string | null;
  hidden?: boolean;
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
  wish_different?: string;
  favorite_characters?: string;
  favorite_moments?: string;
  relationship_notes?: string;
  story_notes?: string;
  user_tags?: string[];
  airing_status: string;
  release_year: number | null;
  episodes_watched: number;
  episodes_total: number | null;
  seasons_count: number | null;
  current_season: number;
  rewatch_count?: number;
  runtime_min: number | null;
  genres: string[];
  tags: { name: string; rank: number; category?: string }[];
  synopsis: string;
  poster_url: string | null;
  banner_url: string | null;
  personal_rating: number | null;
  weighted_score?: number | null;
  weighted_score_scale?: number;
  personal_notes: string;
  dub_status: DubStatus;
  dub_source: string;
  original_language: string;
  plex_rating_key?: string | null;
  plex_machine_id?: string | null;
  plex_available?: boolean;
  plex_watched_count?: number;
  plex_total_episodes?: number | null;
  plex_has_en_audio?: number | null;
  plex_audio_languages?: string[];
  jellyfin_item_id?: string | null;
  jellyfin_available?: boolean;
  jellyfin_watched_count?: number;
  jellyfin_total_episodes?: number | null;
  jellyfin_audio_languages?: string[];
  emby_available?: boolean;
  emby_watched_count?: number;
  emby_total_episodes?: number | null;
  emby_audio_languages?: string[];
  studio?: string;
  manual_status_lock?: boolean;
  dub_override?: 'DUB' | 'SUB' | null;
  dub_confidence?: 'CONFIRMED' | 'LIKELY' | 'UNKNOWN';
  dub_sources?: string[];
  effective_dub_status?: DubStatus;
  effective_dub_confidence?: 'CONFIRMED' | 'LIKELY' | 'UNKNOWN';
  sonarr_series_id?: number | null;
  radarr_movie_id?: number | null;
  sonarr_monitored?: boolean | null;
  sonarr_episode_file_count?: number;
  sonarr_episode_count?: number;
  arr_status?: 'REQUESTED' | 'MONITORED' | 'DOWNLOADING' | 'AVAILABLE' | null;
  next_airing_at?: string | null;
  next_airing_episode?: number | null;
  airing_banner_dismissed?: boolean;
  ep_feedback?: 'UP' | 'DOWN' | null;
  ep_feedback_at?: string | null;
  mal_id: number | null;
  anilist_id: number | null;
  anidb_id?: number | null;
  tvdb_id?: number | null;
  mal_score: number | null;
  anilist_score: number | null;
  imdb_score: number | null;
  external_links: Record<string, string>;
  is_enriched: boolean;

  community_rating: number | null;
  match_score: number;
  predicted_tier: 'S' | 'A+' | 'A' | 'B' | 'C';
  predicted_tier_note: string;
  why_it_fits: string;
  vibe_summary: string;
  pacing_note: string;
  profile_source: 'curated' | 'inferred';
  genre_key?: string;
  genre_profile_label?: string;
  fit_bars: FitBar[];
  warnings: DealbreakerWarning[];
  hidden_by_dub_rule: boolean;
  closest_s_tiers: AnchorRef[];
  closest_warning_anchor: { title: string; tier: string; similarity: number } | null;
  recommendation_explanation?: RecommendationExplanation;

  episodes?: EpisodeProgress[];
  prediction?: LivePrediction;
}

export interface EpisodeProgress {
  id?: number;
  anime_id?: number;
  season_number: number;
  episode_number: number;
  episode_title?: string | null;
  watched: number;
  watched_at?: string | null;
  rating: number | null;
  rated_at?: string | null;
  completion_percent?: number;
}

export interface NoteSignal {
  id?: number;
  signal_key: string;
  label: string;
  kind: 'dim' | 'dealbreaker';
  direction: 1 | -1;
  strength: number;
  source_field: string;
  phrase: string;
  source: 'lexicon' | 'llm';
  dismissed: number | boolean;
}

export interface ForecastPoint {
  season_number: number;
  episode_number: number;
  label: string;
  predicted: number;
  low: number;
  high: number;
}

export interface LivePrediction {
  predicted_tier: TierKey;
  match_score: number;
  anchor_match_score: number;
  confidence: number;
  confidence_label: string;
  early_signal: boolean;
  top_reasons: string[];
  episode_stats: {
    rated_count: number;
    early_count: number;
    early_only: boolean;
    avg: number | null;
    recent_avg: number | null;
    slope: number;
    trend: string;
    confidence: number;
    last_season: number;
    last_episode: number;
  };
  forecast: ForecastPoint[];
  signals: NoteSignal[];
  active_signals: NoteSignal[];
  calibration: Record<string, { phrase_key: string; seen_count: number; dismissed_count: number; weight: number }>;
  text_dealbreakers: Record<string, number>;
  recommendation_explanation?: RecommendationExplanation | null;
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
  activeGenre?: string;
  moodOptions: MoodOption[];
  dropReasonChips: DropReasonChip[];
  dealbreakers: DealbreakerSettings;
  dealbreakerDefs?: DealbreakerDef[];
  genreProfiles?: GenreProfileMeta[];
  tonightsPick: ScoredAnime | null;
  alternatives: ScoredAnime[];
  continueWatching?: ScoredAnime[];
  quickStats?: {
    totalLibrary: number;
    watching: number;
    completed: number;
    wishlist: number;
    onHold: number;
    dropped: number;
    episodesWatched: number;
    watchHours: number;
    avgRating: number | null;
    rankedCount: number;
    sTierCount: number;
  };
  tierSummary: {
    counts: Record<TierKey, number>;
    idealDimsByGenre: Record<string, Record<string, number>>;
    dropReasonCounts: Record<string, number>;
    signalSummary?: {
      textDealbreakers: Record<string, number>;
      calibration: Record<string, { phrase_key: string; seen_count: number; dismissed_count: number; weight: number }>;
      activeSignalCount: number;
      totalRatedEpisodes?: number;
      avgEpisodeScore?: number | null;
      genreCounts?: Record<string, number>;
      vocab?: { key: string; label: string }[];
    };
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
  genreProfiles?: GenreProfileMeta[];
  hiddenNoDubCount: number;
}

export interface TierBoardResponse {
  tiers: TierKey[];
  board: Record<TierKey | 'UNRANKED_WATCHED' | 'UNRANKED_WATCHLIST' | 'UNRANKED_COMPLETED', ScoredAnime[]>;
  summary: DiscoverResponse['tierSummary'];
  genreProfiles?: GenreProfileMeta[];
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
  jellyfinConfigured: boolean;
  sonarrConfigured: boolean;
  radarrConfigured: boolean;
  allowNonAdminArr?: boolean;
}

export interface UnimportedPlexItem {
  ratingKey: string;
  type: string;
  title: string;
  year: number | null;
  episodes: number;
  watched: number;
}

export interface UnimportedJellyfinItem {
  itemId: string;
  type: string;
  title: string;
  year: number | null;
  episodes: number;
  played: boolean;
}

export interface SyncRunRecord {
  id: number;
  provider: string;
  trigger_type: string;
  status: string;
  started_at: string;
  finished_at: string | null;
  imported_count: number;
  updated_count: number;
  skipped_count: number;
  duplicates_prevented: number;
  failed_count: number;
  summary: string;
  errors: { title?: string; error: string }[];
}

export interface UserMediaServerLink {
  provider: 'plex' | 'jellyfin';
  server_id: string;
  external_user_id: string;
  external_username: string;
  enabled: boolean;
  auto_sync: boolean;
  sync_progress: boolean;
  last_synced_at: string | null;
  last_status: string;
  last_stats: Record<string, number>;
  last_error: string | null;
}

export interface ArrDownloadItem {
  queueId: string;
  rawQueueId?: number;
  service: 'sonarr' | 'radarr';
  instanceId?: number;
  instanceName?: string;
  seriesId?: number | null;
  movieId?: number | null;
  episodeId?: number | null;
  animeId: number | null;
  animeTitle: string;
  posterUrl: string | null;
  releaseTitle: string;
  seasonNumber: number | null;
  episodeNumber: number | null;
  episodeTitle: string;
  status: 'queued' | 'downloading' | 'paused' | 'completed' | 'failed';
  stalled?: boolean;
  pendingImport?: boolean;
  trackedDownloadState?: string;
  percent: number;
  sizeBytes: number;
  downloadedBytes: number;
  remainingBytes?: number;
  sizeFormatted: string;
  downloadedFormatted: string;
  remainingFormatted?: string;
  speedFormatted: string | null;
  timeleft: string | null;
  indexer: string;
  protocol: string;
  downloadClient?: string;
  errorMessage: string | null;
}

export interface ArrReleaseItem {
  guid: string;
  indexerId: number;
  indexer: string;
  title: string;
  quality: string;
  languages: string[];
  audioLanguages?: string[];
  subtitleLanguages?: string[];
  size: number;
  sizeFormatted: string;
  protocol: string;
  seeders: number | null;
  leechers: number | null;
  ageHours: number | null;
  fullSeason: boolean;
  approved: boolean;
  rejected: boolean;
  rejections: string[];
  codec?: string | null;
  hdr?: string | null;
  dualAudio?: boolean;
  releaseGroup?: string | null;
  isBatch?: boolean;
  isSpecial?: boolean;
  isDuplicate?: boolean;
  mappingWarnings?: string[];
  rejectionReasons?: string[];
  preferenceScore?: number;
  matchedPrefs?: string[];
  preferenceWarnings?: string[];
}

export interface ArrAnimeDetails {
  configured: boolean;
  service: 'sonarr' | 'radarr';
  instanceId?: number;
  instanceName?: string;
  inLibrary?: boolean;
  canManageDownloads?: boolean;
  sonarrSeriesId?: number;
  radarrMovieId?: number;
  tvdbId?: number;
  title?: string;
  monitored?: boolean;
  hasFile?: boolean;
  qualityProfileId?: number | null;
  rootFolderPath?: string;
  path?: string;
  qualityProfiles?: { id: number; name: string }[];
  rootFolders?: { id: number; path: string }[];
  targetSeason?: number;
  episodeOffset?: number;
  acquisitionState?: AcquisitionState;
  seasons?: {
    seasonNumber: number;
    monitored: boolean;
    episodeFileCount: number;
    episodeCount: number;
    totalEpisodeCount: number;
    percentOfEpisodes: number;
    isTargetSeason: boolean;
  }[];
  episodes?: {
    id: number;
    seasonNumber: number;
    episodeNumber: number;
    absoluteEpisodeNumber: number | null;
    title: string;
    airDateUtc: string | null;
    monitored: boolean;
    hasFile: boolean;
  }[];
}

export interface RatingCriterion {
  id: number;
  template_id?: number;
  key: string;
  label: string;
  description: string;
  weight: number;
  sort_order: number;
  normalized_weight_pct?: number;
}

export interface RatingTemplate {
  id: number;
  name: string;
  description: string;
  scale_max: number;
  scale_step: number;
  is_default: boolean;
  criteria: RatingCriterion[];
}

export interface AnimeSubRatingsResponse {
  template: RatingTemplate;
  templates: RatingTemplate[];
  weightedScore: number | null;
  normalizedScore10: number | null;
  ratedCount: number;
  totalCount: number;
  completionPct: number;
  suggestedTier: TierKey | null;
  breakdown: {
    criterion_id: number;
    key: string;
    label: string;
    description: string;
    weight: number;
    score: number | null;
    note: string;
    effectiveWeightPct: number;
    templateWeightPct: number;
    contribution: number | null;
  }[];
  comparison: {
    userScore10: number | null;
    malScore: number | null;
    malDelta: number | null;
    anilistScore: number | null;
    anilistDelta: number | null;
  };
}

export interface WatchSession {
  id: number;
  anime_id: number;
  session_number: number;
  is_rewatch: boolean;
  status: 'watching' | 'completed' | 'dropped' | 'paused';
  started_at: string | null;
  completed_at: string | null;
  rating: number | null;
  notes: string;
  episodes_watched: number;
  source: string;
}

export interface CanonicalMappingResponse {
  canonical: {
    id: number;
    primary_title: string;
    anilist_id: number | null;
    mal_id: number | null;
    anidb_id: number | null;
    tvdb_id: number | null;
    tmdb_id: string | null;
    imdb_id: string | null;
    sonarr_series_id: number | null;
    default_tvdb_season: number;
    tvdb_episode_offset: number;
    mapping_source: string;
    mapping_confidence: number;
    manual_override: boolean;
  };
  hints: {
    episodeType: string;
    inferredTvdbSeason: number;
    inferredEpisodeOffset: number;
    isSplitCour: boolean;
    reason: string;
  };
  mappings: {
    id: number;
    provider: string;
    canonical_season: number;
    canonical_episode: number;
    external_season: number;
    external_episode: number;
    absolute_episode: number | null;
    episode_type: string;
    episode_title: string;
    air_date: string | null;
    mapping_source: string;
    confidence: number;
    is_manual_override: boolean;
    notes: string;
  }[];
}

export interface SeasonalAnimeItem {
  anilist_id: number;
  mal_id: number | null;
  title: string;
  format: string;
  airing_status: string;
  season: string;
  release_year: number;
  episodes_total: number | null;
  anilist_score: number | null;
  genres: string[];
  poster_url: string | null;
  synopsis: string;
  next_airing_at: string | null;
  next_airing_episode: number | null;
  in_library: boolean;
  anime_id: number | null;
  watch_status: WatchStatus | null;
  sonarr_series_id: number | null;
  sonarr_monitored: boolean;
  plex_available: boolean;
  jellyfin_available: boolean;
  acquisition_state: AcquisitionState;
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
  jellyfin_available?: boolean;
  sonarr_monitored?: boolean;
  arr_status: string | null;
  acquisition_state?: AcquisitionState;
  airing_banner_dismissed: boolean;
}

export interface ImportPreviewResult {
  format: string;
  filename: string;
  schemaVersion?: string | null;
  totalItems: number;
  toAdd: number;
  toUpdate: number;
  toMerge: number;
  toSkip: number;
  errors: { index: number; error: string }[];
  hasTemplates: boolean;
  hasSubRatings: boolean;
  hasWatchSessions: boolean;
  hasWatchHistory?: boolean;
  hasJournalEntries?: boolean;
  hasCustomLists?: boolean;
  hasGoals?: boolean;
  hasFeedback: boolean;
  hasUserOverrides?: boolean;
  unsupportedFields?: string[];
  ambiguousMatches?: {
    title: string;
    candidateTitle: string;
    existingAnimeId?: number;
    confidence: number;
    reason: string;
  }[];
  csvMeta?: {
    detectedHeaders: string[];
    suggestedMapping: Record<string, string>;
    activeMapping: Record<string, string>;
    unmappedHeaders: string[];
    sampleRows: Record<string, string>[];
  } | null;
  conflicts: {
    conflictKey?: string;
    title: string;
    existingTitle: string;
    existingStatus: string;
    incomingStatus: string;
    existingRating: number | null;
    incomingRating: number | null;
    resolution: string;
  }[];
  previewItems: {
    action: string;
    conflictKey?: string;
    title: string;
    existingTitle?: string;
    watch_status?: string;
    rating?: number | null;
    tier?: string | null;
  }[];
}

// =========================================================================
// V6 EVOLUTION TYPES (Emby, Multi-Instance, Relations, NL Discovery, Lists, Goals, Backups, Analytics, Journal, Compare)
// =========================================================================

export interface IntegrationInstanceItem {
  id: number;
  service_type:
    | 'plex'
    | 'jellyfin'
    | 'emby'
    | 'sonarr'
    | 'radarr'
    | 'prowlarr'
    | 'bazarr'
    | 'seerr'
    | 'qbittorrent';
  name: string;
  url: string;
  credentials_configured: boolean;
  credentials_hint: string;
  config: Record<string, unknown>;
  enabled: boolean;
  is_default: boolean;
  allow_insecure_tls?: boolean;
  server_version?: string;
  last_latency_ms?: number | null;
  last_status: string;
  last_error: string | null;
  last_checked_at: string | null;
}

export interface UncertainMatchItem {
  id: number;
  provider: string;
  external_item_id: string;
  external_title: string;
  external_year: number | null;
  candidate_anime_id: number | null;
  candidate_title: string | null;
  confidence: number;
  reason: string;
  status: string;
  created_at: string;
}

export interface MappingHistoryEntry {
  id: number;
  canonical_anime_id: number;
  action: string;
  previous: Record<string, unknown>;
  next: Record<string, unknown>;
  reason: string;
  created_at: string;
}

export interface AnimeRelationNode {
  anilist_id: number;
  title: string;
  relation_type: string;
  relation_label: string;
  format: string;
  year: number | null;
  episodes: number | null;
  poster_url: string | null;
  status: string;
  in_library: boolean;
  local_anime_id: number | null;
  local_watch_status: WatchStatus | null;
  local_tier: TierKey | null;
  order_confidence?: 'verified' | 'inferred' | 'uncertain';
  order_reason?: string;
  depth?: number;
  is_root?: boolean;
  provider?: string;
}

export interface AnimeRelationsGraph {
  anilistId: number | null;
  studio: string | null;
  relations: AnimeRelationNode[];
  watchOrder: AnimeRelationNode[];
  watchOrders?: {
    recommended: AnimeRelationNode[];
    mainStory: AnimeRelationNode[];
    release: AnimeRelationNode[];
    chronological: AnimeRelationNode[];
  };
  groups?: {
    prequels: AnimeRelationNode[];
    sequels: AnimeRelationNode[];
    sideStories: AnimeRelationNode[];
    adaptations: AnimeRelationNode[];
  };
  alerts?: {
    missingPredecessors: AnimeRelationNode[];
    unwatchedSequels: AnimeRelationNode[];
  };
  counts?: Record<string, number>;
}

export interface RatingHistoryItem {
  id: number;
  old_rating: number | null;
  new_rating: number | null;
  old_tier: TierKey | null;
  new_tier: TierKey | null;
  source: string;
  reason: string;
  created_at: string;
}

export interface DiscoveryIntentChip {
  id: string;
  label: string;
  description: string;
}

export interface NaturalDiscoveryResponse {
  query: string;
  parsed: {
    activeChips: string[];
    positiveKeywords: string[];
    negativeKeywords: string[];
    maxEpisodes: number | null;
    minEpisodes: number | null;
  };
  results: (ScoredAnime & {
    nl_score: number;
    nl_reasons: string[];
    nl_warnings: string[];
  })[];
  availableChips: DiscoveryIntentChip[];
}

export interface InferredPreferenceItem {
  id: number;
  pref_key: string;
  label: string;
  polarity: 'positive' | 'negative';
  strength: 'strong' | 'mild' | 'dislike' | 'dealbreaker';
  confidence: number;
  evidence_count: number;
  evidence: { animeId: number; title: string; snippet: string }[];
  user_edited: boolean;
  dismissed: boolean;
}

export interface CustomListItem {
  id: number;
  name: string;
  description: string;
  icon: string;
  color: string;
  is_smart: boolean;
  smart_rules: {
    statuses?: string[];
    tiers?: string[];
    genres?: string[];
    minRating?: number | null;
    maxEpisodes?: number | null;
    dubOnly?: boolean;
    availableLocally?: boolean;
    rewatchedOnly?: boolean;
  };
  item_ids: number[];
  item_count: number;
}

export interface UserGoalItem {
  id: number;
  title: string;
  goal_type: 'anime_completed' | 'episodes_watched' | 'rewatches';
  target_value: number;
  current_value: number;
  progress_pct: number;
  achieved: boolean;
  year: number | null;
  season: string | null;
  deadline: string | null;
}

export interface ImportBatchItem {
  id: number;
  format: string;
  filename: string;
  added_count: number;
  modified_count: number;
  rolled_back: boolean;
  created_at: string;
  rolled_back_at: string | null;
}

export interface BackupSnapshotItem {
  id: number;
  filename: string;
  encrypted: boolean;
  size_bytes: number;
  checksum_sha256: string;
  anime_count: number;
  verified: boolean;
  trigger_type: string;
  created_at: string;
  exists_on_disk: boolean;
}

export interface AnalyticsResponse {
  filters: { from: string | null; to: string | null; year: number | null; preset?: string; label?: string };
  watchTime?: {
    estimatedMinutes: number;
    estimatedHours: number;
    estimatedDays: number;
    trackedPlaybackSeconds: number;
    trackedPlaybackMinutes: number;
    trackedPlaybackHours: number;
    trackedEventCount: number;
  };
  overview: {
    totalAnime: number;
    completedCount: number;
    watchingCount: number;
    wishlistCount: number;
    onHoldCount: number;
    droppedCount: number;
    totalEpisodesWatched: number;
    avgEpisodesPerDay?: number;
    moviesWatched?: number;
    specialsWatched?: number;
    estimatedHours: number;
    estimatedDays: number;
    trackedPlaybackHours?: number;
    averageRating: number | null;
    communityRatingAvg?: number | null;
    personalVsCommunityDelta?: number | null;
    completionRatePct: number;
    dropRatePct: number;
    totalRewatches: number;
    rewatchedSeriesCount: number;
    ratingChangesCount: number;
  };
  streaks: {
    currentStreakDays: number;
    longestStreakDays: number;
    activeDaysTotal: number;
  };
  heatmap?: { date: string; count: number; level: 0 | 1 | 2 | 3 | 4 }[];
  personalRecords: {
    longestAnime: { id: number; title: string; episodes: number } | null;
    mostRewatched: { id: number; title: string; rewatches: number } | null;
    highestRated: { id: number; title: string; rating: number } | null;
    lowestRated?: { id: number; title: string; rating: number } | null;
    mostRecentCompleted: { id: number; title: string; date: string } | null;
  };
  distributions: {
    genres: { name: string; count: number; avgRating: number | null; episodes: number }[];
    studios: { name: string; count: number; avgRating: number | null }[];
    ratings: { bucket: string; count: number }[];
    tiers: { tier: string; count: number }[];
    dropReasons: { reason: string; count: number }[];
    decades?: { decade: string; count: number; avgRating: number | null }[];
    formats?: { format: string; count: number; completed: number; avgRating: number | null }[];
    subRatingDimensions?: { label: string; avgScore: number; sampleSize: number }[];
  };
  trends: {
    monthly: { month: string; completed: number; episodes: number; avgRating: number | null }[];
    yearly: { year: number; completed: number; avgRating: number | null }[];
    seasonal: { season: string; count?: number; completed?: number; episodes?: number; avgRating?: number | null }[];
  };
  rewatchRatingShifts?: {
    animeId: number;
    title: string;
    firstRating: number;
    latestRating: number;
    delta: number;
    sessionsCount: number;
  }[];
  observations?: {
    id: string;
    category: string;
    period: string;
    sampleSize: number;
    text: string;
  }[];
  recommendationPerformance: {
    totalFeedback: number;
    excellent: number;
    rejected: number;
    hitRatePct: number | null;
  };
}

export interface CompareAnimeResponse {
  animeA: Record<string, unknown> & { id: number; title: string; poster_url: string | null; genres: string[]; personal_rating: number | null; tier: TierKey | null; episodes_total: number | null; release_year: number | null; format: string; studio?: string; liked_summary?: string; disliked_summary?: string };
  animeB: Record<string, unknown> & { id: number; title: string; poster_url: string | null; genres: string[]; personal_rating: number | null; tier: TierKey | null; episodes_total: number | null; release_year: number | null; format: string; studio?: string; liked_summary?: string; disliked_summary?: string };
  compatibilityPct: number;
  sharedGenres: string[];
  uniqueToA: string[];
  uniqueToB: string[];
  subRatingComparison: { criterion: string; scoreA: number | null; scoreB: number | null; delta: number | null }[];
  differences: string[];
  verdict: string;
}

// =========================================================================
// MEDIA CENTER & 7-STATE UNIFIED MEDIA AVAILABILITY TYPES
// =========================================================================

export interface UnifiedAvailabilityItem {
  key: string;
  mediaType: 'movie' | 'episode' | 'special';
  seasonNumber: number;
  episodeNumber: number;
  title: string;
  sonarrEpisodeId?: number | null;
  states: {
    monitored: boolean;
    missing: boolean;
    downloading: boolean;
    imported: boolean;
    indexed: boolean;
    playable: boolean;
    watched: boolean;
  };
  unindexedImport: boolean;
  duplicateCopies: number;
  download: ArrDownloadItem | null;
}

export interface UnifiedAnimeAvailability {
  animeId: number;
  format: string;
  servers: {
    provider: string;
    instanceId: number;
    serverId: string;
    itemCount: number;
    playableCount: number;
  }[];
  summary: {
    totalExpected: number;
    monitoredCount: number;
    missingCount: number;
    downloadingCount: number;
    importedCount: number;
    indexedCount: number;
    playableCount: number;
    watchedCount: number;
    specialsPlayableCount: number;
    specialsMissingCount: number;
    availabilityPct: number;
    unindexedImportsCount: number;
    duplicateItemsCount: number;
    inaccessibleCount: number;
  };
  mediaTraits: {
    resolutions: string[];
    videoCodecs: string[];
    hdrFormats: string[];
    audioLanguages: string[];
    subtitleLanguages: string[];
  };
  items: UnifiedAvailabilityItem[];
}

export interface MediaServiceHealth {
  ok: boolean;
  provider: string;
  instanceId: number;
  name: string;
  url?: string;
  serverVersion: string;
  latencyMs: number | null;
  scanning?: boolean;
  libraries?: { id: string; title: string; type: string; itemCount?: number | null; refreshing?: boolean }[];
  rootFolders?: { id: number; path: string; freeSpaceFormatted?: string; accessible?: boolean }[];
  qualityProfiles?: { id: number; name: string }[];
  downloadClients?: { id: number; name: string; implementation: string; protocol: string; enable: boolean }[];
  healthWarnings?: { source: string; type: string; message: string }[];
  activeSessions?: ActiveMediaSession[];
  error: string | null;
}

export interface ActiveMediaSession {
  sessionKey: string;
  provider: 'plex' | 'jellyfin';
  user: string;
  title: string;
  seriesTitle: string;
  seasonNumber: number | null;
  episodeNumber: number | null;
  type: string;
  state: string;
  client: string;
  progressPct: number;
  transcoding: boolean;
}

export interface MediaCenterOverviewResponse {
  services: {
    plex: MediaServiceHealth[];
    jellyfin: MediaServiceHealth[];
    sonarr: MediaServiceHealth[];
    radarr: MediaServiceHealth[];
  };
  optionalServices: {
    prowlarr: { configured: boolean; instances: Record<string, unknown>[] };
    bazarr: { configured: boolean; instances: Record<string, unknown>[] };
    seerr: { configured: boolean; instances: Record<string, unknown>[] };
    qbittorrent: { configured: boolean; instances: Record<string, unknown>[]; torrents?: QbittorrentItem[] };
  };
  activeSessions: ActiveMediaSession[];
  stats: {
    totalAnime: number;
    totalMovies: number;
    totalExpectedEpisodes: number;
    availableEpisodes: number;
    availableMovies: number;
    missingEpisodes: number;
    monitoredSeries: number;
    monitoredMovies: number;
    activeDownloads: number;
    stalledDownloads: number;
    failedDownloads: number;
    pendingImports: number;
    unindexedImports: number;
    unmatchedRecords: number;
    inaccessibleRecords: number;
    duplicateMediaRecords: number;
    pendingJobs: number;
    failedJobs: number;
    deadLetterJobs: number;
  };
  lastSuccessByProvider: Record<string, string>;
}

export interface QbittorrentItem {
  hash: string;
  instanceId: number;
  instanceName: string;
  name: string;
  category: string;
  state: string;
  stalled: boolean;
  failed: boolean;
  paused: boolean;
  completed: boolean;
  progressPct: number;
  sizeFormatted: string;
  downloadedFormatted: string;
  dlspeedFormatted: string | null;
  etaSec: number;
  numSeeds: number;
}

export interface MediaActivityItem {
  id: number;
  event_type: string;
  provider: string;
  instance_id: number;
  anime_id: number | null;
  title: string;
  detail: string;
  severity: 'info' | 'warning' | 'error';
  created_at: string;
}

export interface BackgroundJobItem {
  id: number;
  job_type: string;
  type?: string;
  status: string;
  attempts: number;
  max_attempts: number;
  last_error: string | null;
  created_at: string;
  updated_at?: string;
}

// =========================================================================
// V9 EXPANSION: ONBOARDING, SOCIAL, SHARED LISTS, PLUGINS, AUTOMATIONS
// =========================================================================

export interface OnboardingStateResponse {
  completed: boolean;
  state: {
    currentStep: number;
    importedSource: string | null;
    favorites: { anilist_id?: number | null; title: string; genres?: string[]; poster_url?: string | null }[];
    lovedGenres: string[];
    executionTraits: string[];
    dislikes: string[];
    customDislikes: string[];
    avoidedGenres: string[];
    calibrationRatings: Record<string, number>;
  };
  adaptive: {
    importedCount: number;
    ratedCount: number;
    skippedSteps: string[];
    suggestedStartStep: number;
    hasEnoughHistoryForInstantPicks: boolean;
  };
  options: {
    genres: string[];
    executionTraits: { key: string; label: string }[];
    dislikes: { key: string; label: string; dealbreaker: string }[];
  };
  calibrationAnime: {
    anilist_id: number;
    title: string;
    release_year: number;
    episodes_total: number;
    format: string;
    genres: string[];
    tags: string[];
    synopsis: string;
    community_rating: number;
    poster_url: string;
    vibe: string;
  }[];
}

export interface OnboardingRecItem {
  anilist_id: number;
  title: string;
  release_year: number;
  episodes_total: number;
  format: string;
  genres: string[];
  synopsis: string;
  poster_url: string | null;
  match_score: number;
  predicted_tier: TierKey;
  recommendation_explanation?: RecommendationExplanation;
}

export interface RecommendationFeedbackRecord {
  id: number;
  anime_id: number | null;
  anilist_id: number | null;
  title: string;
  feedback_type: RecommendationFeedbackType;
  reason_code: string;
  notes: string;
  hidden: boolean;
  created_at: string;
  updated_at: string;
}

export interface SocialUserBadge {
  id: number;
  username: string;
  display_name: string;
  bio: string;
  avatar_url: string | null;
  profile_visibility: 'private' | 'friends' | 'public';
  friendship_status?: string;
  friendship_direction?: string | null;
  is_friend?: boolean;
}

export interface SocialOverviewResponse {
  settings: {
    profile_visibility: 'private' | 'friends' | 'public';
    public_sections: PublicProfileSections;
  };
  friends: { friendship_id: number; since: string; user: SocialUserBadge }[];
  incomingRequests: { friendship_id: number; created_at: string; user: SocialUserBadge }[];
  outgoingRequests: { friendship_id: number; created_at: string; user: SocialUserBadge }[];
  blockedUsers: { friendship_id: number; blocked_at: string; user: SocialUserBadge }[];
}

export interface PublicProfileAnimeItem {
  id: number;
  anilist_id?: number | null;
  title: string;
  poster_url?: string | null;
  banner_url?: string | null;
  format?: string;
  release_year?: number | null;
  genres?: string[];
  watch_status?: string;
  tier?: TierKey | null;
  rating?: number | null;
  episodes_watched?: number;
  episodes_total?: number | null;
}

export interface PublicProfileResponse {
  profile: SocialUserBadge & {
    profile_theme: string;
    accent_color: string;
    tagline?: string;
    status_badge?: string;
    watching_mood?: string;
    favorite_character?: string;
    favorite_studio?: string;
    favorite_quote?: string;
    avatar_frame?: AvatarFrameStyle;
    location?: string;
    banner_style?: ProfileBannerStyle;
    banner_anime_id?: number | null;
    banner_url?: string | null;
    favorite_genres?: string[];
    social_links?: { anilist?: string; mal?: string; website?: string };
    created_at?: string;
  };
  is_self: boolean;
  preview_mode?: 'friend' | 'public' | null;
  would_be_visible_to_viewer?: boolean;
  blocked_reason?: string | null;
  share_path?: string;
  relationship: string;
  enabled_sections: PublicProfileSections;
  sections: {
    pinned_showcase?: PublicProfileAnimeItem[];
    favorites?: PublicProfileAnimeItem[];
    tiers?: Record<string, PublicProfileAnimeItem[]>;
    watchlist?: PublicProfileAnimeItem[];
    stats?: {
      overview: Record<string, number | null>;
      topGenres: { name: string; count: number; avgRating: number | null }[];
      streaks: { currentStreakDays: number; longestStreakDays: number; activeDaysTotal: number };
    };
    goals?: UserGoalItem[];
  };
  taste_compatibility: {
    compatibilityPct: number;
    sharedAnimeCount: number;
    sharedAnimeSample: { title: string; poster_url: string | null; anilist_id: number | null }[];
    sharedGenres: string[];
  } | null;
}

export interface SharedListSummary {
  id: number;
  membership_id?: number;
  name: string;
  description: string;
  icon: string;
  color: string;
  owner_id: number;
  owner_username: string;
  owner_display_name: string;
  role: 'owner' | 'editor' | 'viewer';
  status: 'accepted' | 'pending';
  item_count: number;
  member_count: number;
  pending_invites?: number;
  updated_at: string;
}

export interface SharedListDetailResponse {
  list: {
    id: number;
    name: string;
    description: string;
    icon: string;
    color: string;
    owner_id: number;
    owner_username: string;
    owner_display_name: string;
    my_role: 'owner' | 'editor' | 'viewer';
    can_edit: boolean;
  };
  items: {
    anime_id: number;
    title: string;
    poster_url: string | null;
    format: string;
    release_year: number | null;
    anilist_id: number | null;
    episodes_total: number | null;
    genres: string[];
    note: string;
    added_at: string;
  }[];
  members: {
    id: number;
    user_id: number;
    username: string;
    display_name: string;
    avatar_url: string | null;
    role: 'editor' | 'viewer';
    status: 'accepted' | 'pending';
    created_at: string;
  }[];
  comments: {
    id: number;
    anime_id: number | null;
    anime_title: string | null;
    user_id: number;
    username: string;
    display_name: string;
    body: string;
    created_at: string;
  }[];
  audit: {
    id: number;
    action: string;
    detail: Record<string, unknown>;
    actor_username: string;
    actor_display_name: string;
    created_at: string;
  }[];
}

export interface PluginPermissionDef {
  id: string;
  label: string;
  risk: 'low' | 'medium' | 'high';
  description: string;
}

export interface PluginManifest {
  id: string;
  name: string;
  version: string;
  author?: string;
  description?: string;
  minMoonlitVersion?: string;
  permissions: string[];
  extensionPoints: string[];
  subscribedEvents?: string[];
  configSchema?: {
    key: string;
    label: string;
    type: 'string' | 'number' | 'boolean';
    default?: unknown;
    description?: string;
  }[];
}

export interface InstalledPluginItem {
  id: number;
  plugin_id: string;
  name: string;
  version: string;
  manifest: PluginManifest;
  config: Record<string, unknown>;
  granted_permissions: string[];
  enabled: boolean;
  status: string;
  last_error: string | null;
  installed_at: string;
  updated_at: string;
}

export interface DiscoveredPluginItem {
  plugin_id: string;
  manifest: PluginManifest;
  validation: { valid: boolean; compatible: boolean; compatibilityReason?: string; errors: string[] };
  installed: boolean;
  enabled: boolean;
  status: string;
}

export interface PluginLogItem {
  id: number;
  plugin_id: string;
  level: string;
  message: string;
  meta: Record<string, unknown>;
  created_at: string;
}

export interface LivePlexSessionItem {
  sessionKey: string;
  provider: 'plex';
  user: string;
  title: string;
  seriesTitle: string;
  seasonNumber: number | null;
  episodeNumber: number | null;
  type: string;
  state: string;
  client: string;
  progressPct: number;
  transcoding: boolean;
  serverName: string;
  animeId: number | null;
  posterUrl: string | null;
}

export interface LivePlexWatchlistItem {
  id: number;
  title: string;
  posterUrl: string | null;
  format: string;
  watchStatus: WatchStatus;
  moonlitWatched: number;
  plexWatched: number;
  totalEpisodes: number | null;
  inSync: boolean;
  aheadOn: 'moonlit' | 'plex' | 'synced';
  nextEpisodeNumber: number | null;
  nextEpisodeTitle: string | null;
  plexLastSyncedAt: string | null;
  plexWebUrl: string | null;
}

export interface LivePlexWatchlistResponse {
  configured: boolean;
  online: boolean;
  serverName: string | null;
  lastSyncedAt: string | null;
  activeSessions: LivePlexSessionItem[];
  items: LivePlexWatchlistItem[];
  summary: {
    totalOnPlex: number;
    inSyncCount: number;
    outOfSyncCount: number;
    moonlitAheadCount: number;
    plexAheadCount: number;
  };
}

export interface PlexPushProgressResponse {
  ok: boolean;
  dryRun?: boolean;
  matchedAnime: number;
  updatedAnime: number;
  alreadyInSync: number;
  episodesScrobbled: number;
  episodesUnscrobbled: number;
  failed: number;
  items: {
    id: number;
    title: string;
    ok: boolean;
    scrobbled?: number;
    unscrobbled?: number;
    moonlitWatched?: number;
    plexWatched?: number;
    totalEpisodes?: number | null;
    error?: string;
  }[];
}

export interface PlexLiveSyncResponse {
  ok: boolean;
  pull: Record<string, unknown>;
  push: PlexPushProgressResponse | { ok: false; error: string };
  watchlist: LivePlexWatchlistResponse;
}



