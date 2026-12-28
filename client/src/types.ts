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
  | 'not_interested'
  | 'already_watched'
  | 'not_my_taste'
  | 'wrong_reasons';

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
  matched_preferences: string[];
  resembles: AnchorRef[];
  influenced_by_notes: {
    polarity: 'positive' | 'negative';
    sourceTitle: string;
    snippet: string;
    impact: string;
  }[];
  potential_conflicts: string[];
  confidence: number;
  confidence_label: string;
  score_breakdown: Record<string, number>;
  user_feedback: RecommendationFeedbackType | null;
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
}

export interface AnimeRelationsGraph {
  anilistId: number | null;
  studio: string | null;
  relations: AnimeRelationNode[];
  watchOrder: AnimeRelationNode[];
  counts: Record<string, number>;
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
  filters: { from: string | null; to: string | null; year: number | null };
  overview: {
    totalAnime: number;
    completedCount: number;
    watchingCount: number;
    wishlistCount: number;
    onHoldCount: number;
    droppedCount: number;
    totalEpisodesWatched: number;
    estimatedHours: number;
    estimatedDays: number;
    averageRating: number | null;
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
  personalRecords: {
    longestAnime: { id: number; title: string; episodes: number } | null;
    mostRewatched: { id: number; title: string; rewatches: number } | null;
    highestRated: { id: number; title: string; rating: number } | null;
    mostRecentCompleted: { id: number; title: string; date: string } | null;
  };
  distributions: {
    genres: { name: string; count: number; avgRating: number | null; episodes: number }[];
    studios: { name: string; count: number; avgRating: number | null }[];
    ratings: { bucket: string; count: number }[];
    tiers: { tier: string; count: number }[];
    dropReasons: { reason: string; count: number }[];
  };
  trends: {
    monthly: { month: string; completed: number; episodes: number; avgRating: number | null }[];
    yearly: { year: number; completed: number; avgRating: number | null }[];
    seasonal: { season: string; count: number; avgRating: number | null }[];
  };
  recommendationPerformance: {
    totalFeedback: number;
    excellent: number;
    rejected: number;
    hitRatePct: number | null;
  };
}

export interface JournalEntryItem {
  id: number;
  anime_id: number | null;
  anime_title: string | null;
  anime_poster: string | null;
  episode_number: number | null;
  title: string;
  body: string;
  mood_tag: string;
  has_spoiler: boolean;
  favorite_scene: string;
  favorite_character: string;
  entry_type: string;
  watched_date: string | null;
  created_at: string;
}

export interface YearlyRetrospectiveResponse {
  year: number;
  completedCount: number;
  episodesWatched: number;
  estimatedHours: number;
  topGenre: string | null;
  topAnime: { id: number; title: string; poster_url: string | null; personal_rating: number | null; tier: TierKey | null }[];
  journalCount: number;
  highlights: { id: number; anime_title: string | null; title: string; favorite_scene: string; favorite_character: string; mood_tag: string; has_spoiler: boolean }[];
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

