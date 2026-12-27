import db from './adapter.js';

function pk(dialect) {
  return dialect === 'postgres' ? 'BIGSERIAL PRIMARY KEY' : 'INTEGER PRIMARY KEY AUTOINCREMENT';
}

function nowDefault(dialect) {
  return dialect === 'postgres' ? 'CURRENT_TIMESTAMP' : "(datetime('now'))";
}

function realType(dialect) {
  return dialect === 'postgres' ? 'DOUBLE PRECISION' : 'REAL';
}

async function ensureColumn(table, column, definition) {
  const cols = await db.getTableColumns(table);
  if (!cols.includes(column)) {
    const normalizedDef =
      db.dialect === 'postgres'
        ? definition
            .replace(/\(datetime\('now'\)\)/gi, 'CURRENT_TIMESTAMP')
            .replace(/\bREAL\b/g, 'DOUBLE PRECISION')
        : definition
            .replace(/DEFAULT\s+\(datetime\('now'\)\)/gi, 'DEFAULT NULL')
            .replace(/DEFAULT\s+CURRENT_TIMESTAMP/gi, 'DEFAULT NULL');
    await db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${normalizedDef}`);
  }
}

const MIGRATIONS = [
  {
    version: 1,
    name: 'base_schema_v4_compat',
    async up(d) {
      const idCol = pk(d.dialect);
      const now = nowDefault(d.dialect);
      const dbl = realType(d.dialect);

      await d.exec(`
        CREATE TABLE IF NOT EXISTS users (
          id ${idCol},
          username TEXT NOT NULL UNIQUE,
          display_name TEXT NOT NULL,
          password_hash TEXT NOT NULL,
          role TEXT NOT NULL DEFAULT 'user',
          created_at TEXT DEFAULT ${now}
        );

        CREATE TABLE IF NOT EXISTS auth_sessions (
          token_hash TEXT PRIMARY KEY,
          user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          expires_at TEXT NOT NULL,
          user_agent TEXT DEFAULT '',
          created_at TEXT DEFAULT ${now},
          last_seen_at TEXT DEFAULT ${now}
        );

        CREATE INDEX IF NOT EXISTS idx_sessions_user ON auth_sessions(user_id);

        CREATE TABLE IF NOT EXISTS app_config (
          key TEXT PRIMARY KEY,
          value TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS user_dealbreakers (
          user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
          hide_no_dub INTEGER NOT NULL DEFAULT 1,
          penalize_slow_burn INTEGER NOT NULL DEFAULT 1,
          penalize_cringe INTEGER NOT NULL DEFAULT 1,
          penalize_no_milestones INTEGER NOT NULL DEFAULT 1,
          penalize_episodic_loop INTEGER NOT NULL DEFAULT 1,
          penalize_fanservice INTEGER NOT NULL DEFAULT 0,
          penalize_harem INTEGER NOT NULL DEFAULT 0,
          penalize_incomplete INTEGER NOT NULL DEFAULT 0,
          penalize_gore INTEGER NOT NULL DEFAULT 0,
          penalize_cgi INTEGER NOT NULL DEFAULT 0,
          penalize_filler INTEGER NOT NULL DEFAULT 0,
          active_mood TEXT NOT NULL DEFAULT 'any',
          updated_at TEXT DEFAULT ${now}
        );

        CREATE TABLE IF NOT EXISTS anime (
          id ${idCol},
          user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
          title TEXT NOT NULL,
          alt_titles TEXT DEFAULT '[]',
          format TEXT DEFAULT 'TV',
          watch_status TEXT NOT NULL DEFAULT 'wishlist',
          tier TEXT DEFAULT NULL,
          tier_position INTEGER DEFAULT 0,
          drop_reasons TEXT DEFAULT '[]',
          dropped_at_episode INTEGER DEFAULT NULL,
          skipped_at TEXT DEFAULT NULL,
          taste_dimensions TEXT DEFAULT NULL,
          liked_summary TEXT DEFAULT '',
          disliked_summary TEXT DEFAULT '',
          airing_status TEXT DEFAULT 'UNKNOWN',
          release_year INTEGER,
          release_date TEXT,
          episodes_watched INTEGER NOT NULL DEFAULT 0,
          episodes_total INTEGER,
          seasons_count INTEGER,
          current_season INTEGER DEFAULT 1,
          runtime_min INTEGER,
          genres TEXT DEFAULT '[]',
          tags TEXT DEFAULT '[]',
          synopsis TEXT,
          poster_url TEXT,
          banner_url TEXT,
          personal_rating ${dbl},
          rated_on TEXT,
          personal_notes TEXT DEFAULT '',
          dub_status TEXT NOT NULL DEFAULT 'unknown',
          dub_source TEXT DEFAULT '',
          dub_override TEXT DEFAULT NULL,
          dub_confidence TEXT DEFAULT 'UNKNOWN',
          dub_sources TEXT DEFAULT '[]',
          original_language TEXT DEFAULT 'Japanese',
          mal_id INTEGER,
          anilist_id INTEGER,
          tmdb_id TEXT,
          imdb_id TEXT,
          trakt_id TEXT,
          sequel_id TEXT,
          mal_score ${dbl},
          anilist_score ${dbl},
          imdb_score ${dbl},
          external_links TEXT DEFAULT '{}',
          is_custom INTEGER DEFAULT 0,
          is_enriched INTEGER DEFAULT 0,
          plex_rating_key TEXT DEFAULT NULL,
          plex_machine_id TEXT DEFAULT NULL,
          plex_available INTEGER NOT NULL DEFAULT 0,
          plex_watched_count INTEGER NOT NULL DEFAULT 0,
          plex_total_episodes INTEGER DEFAULT NULL,
          plex_has_en_audio INTEGER DEFAULT NULL,
          plex_audio_languages TEXT DEFAULT '[]',
          plex_last_synced_at TEXT DEFAULT NULL,
          sonarr_series_id INTEGER DEFAULT NULL,
          radarr_movie_id INTEGER DEFAULT NULL,
          arr_status TEXT DEFAULT NULL,
          next_airing_at TEXT DEFAULT NULL,
          next_airing_episode INTEGER DEFAULT NULL,
          airing_banner_dismissed INTEGER NOT NULL DEFAULT 0,
          ep_feedback TEXT DEFAULT NULL,
          ep_feedback_at TEXT DEFAULT NULL,
          date_added TEXT,
          date_completed TEXT,
          last_interacted_at TEXT,
          interaction_count INTEGER DEFAULT 0,
          created_at TEXT DEFAULT ${now},
          updated_at TEXT DEFAULT ${now}
        );

        CREATE TABLE IF NOT EXISTS episodes_progress (
          id ${idCol},
          anime_id INTEGER NOT NULL REFERENCES anime(id) ON DELETE CASCADE,
          season_number INTEGER NOT NULL DEFAULT 1,
          episode_number INTEGER NOT NULL,
          episode_title TEXT DEFAULT '',
          watched INTEGER NOT NULL DEFAULT 0,
          watched_at TEXT,
          rating ${dbl} DEFAULT NULL,
          rated_at TEXT DEFAULT NULL,
          UNIQUE(anime_id, season_number, episode_number)
        );

        CREATE TABLE IF NOT EXISTS api_cache (
          cache_key TEXT PRIMARY KEY,
          source TEXT NOT NULL,
          payload TEXT NOT NULL,
          fetched_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS import_history (
          id ${idCol},
          user_id INTEGER,
          filename TEXT NOT NULL,
          imported_at TEXT NOT NULL,
          total_rows INTEGER NOT NULL,
          anime_imported INTEGER NOT NULL,
          anime_updated INTEGER NOT NULL,
          non_anime_excluded INTEGER NOT NULL,
          episodes_imported INTEGER NOT NULL,
          summary_json TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS integration_settings (
          key TEXT PRIMARY KEY,
          value TEXT,
          updated_at TEXT DEFAULT ${now}
        );

        CREATE TABLE IF NOT EXISTS sync_log (
          id ${idCol},
          source TEXT NOT NULL,
          status TEXT NOT NULL,
          summary TEXT,
          created_at TEXT DEFAULT ${now}
        );

        CREATE TABLE IF NOT EXISTS discovery_candidates (
          id ${idCol},
          user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          anilist_id INTEGER NOT NULL,
          title TEXT NOT NULL,
          cover_image TEXT,
          format TEXT DEFAULT 'TV',
          episodes INTEGER,
          year INTEGER,
          genres TEXT DEFAULT '[]',
          match_score ${dbl} DEFAULT 0,
          source_anchor_title TEXT DEFAULT '',
          reason TEXT DEFAULT '',
          dub_confidence TEXT DEFAULT 'UNKNOWN',
          dismissed INTEGER NOT NULL DEFAULT 0,
          week_key TEXT NOT NULL,
          created_at TEXT DEFAULT ${now},
          UNIQUE(user_id, anilist_id)
        );

        CREATE TABLE IF NOT EXISTS anime_signals (
          id ${idCol},
          user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          anime_id INTEGER NOT NULL REFERENCES anime(id) ON DELETE CASCADE,
          signal_key TEXT NOT NULL,
          label TEXT NOT NULL,
          kind TEXT NOT NULL DEFAULT 'dim',
          direction INTEGER NOT NULL DEFAULT 1,
          strength ${dbl} NOT NULL DEFAULT 1,
          source_field TEXT NOT NULL DEFAULT 'liked_summary',
          phrase TEXT NOT NULL DEFAULT '',
          source TEXT NOT NULL DEFAULT 'lexicon',
          dismissed INTEGER NOT NULL DEFAULT 0,
          created_at TEXT DEFAULT ${now},
          UNIQUE(user_id, anime_id, signal_key, source_field)
        );

        CREATE TABLE IF NOT EXISTS signal_calibration (
          user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          phrase_key TEXT NOT NULL,
          seen_count INTEGER NOT NULL DEFAULT 0,
          dismissed_count INTEGER NOT NULL DEFAULT 0,
          weight ${dbl} NOT NULL DEFAULT 1,
          updated_at TEXT DEFAULT ${now},
          PRIMARY KEY (user_id, phrase_key)
        );
      `);

      // Ensure legacy v1-v4 SQLite installs have all v4 columns safely
      const legacyAnimeCols = [
        ['user_id', 'INTEGER REFERENCES users(id) ON DELETE CASCADE'],
        ['tier', 'TEXT DEFAULT NULL'],
        ['tier_position', 'INTEGER DEFAULT 0'],
        ['drop_reasons', "TEXT DEFAULT '[]'"],
        ['dropped_at_episode', 'INTEGER DEFAULT NULL'],
        ['skipped_at', 'TEXT DEFAULT NULL'],
        ['taste_dimensions', 'TEXT DEFAULT NULL'],
        ['liked_summary', "TEXT DEFAULT ''"],
        ['disliked_summary', "TEXT DEFAULT ''"],
        ['plex_rating_key', 'TEXT DEFAULT NULL'],
        ['plex_machine_id', 'TEXT DEFAULT NULL'],
        ['plex_available', 'INTEGER NOT NULL DEFAULT 0'],
        ['plex_watched_count', 'INTEGER NOT NULL DEFAULT 0'],
        ['plex_total_episodes', 'INTEGER DEFAULT NULL'],
        ['plex_has_en_audio', 'INTEGER DEFAULT NULL'],
        ['plex_audio_languages', "TEXT DEFAULT '[]'"],
        ['plex_last_synced_at', 'TEXT DEFAULT NULL'],
        ['dub_override', 'TEXT DEFAULT NULL'],
        ['dub_confidence', "TEXT DEFAULT 'UNKNOWN'"],
        ['dub_sources', "TEXT DEFAULT '[]'"],
        ['sonarr_series_id', 'INTEGER DEFAULT NULL'],
        ['radarr_movie_id', 'INTEGER DEFAULT NULL'],
        ['arr_status', 'TEXT DEFAULT NULL'],
        ['next_airing_at', 'TEXT DEFAULT NULL'],
        ['next_airing_episode', 'INTEGER DEFAULT NULL'],
        ['airing_banner_dismissed', 'INTEGER NOT NULL DEFAULT 0'],
        ['ep_feedback', 'TEXT DEFAULT NULL'],
        ['ep_feedback_at', 'TEXT DEFAULT NULL'],
      ];
      for (const [col, def] of legacyAnimeCols) {
        await ensureColumn('anime', col, def);
      }
      await ensureColumn('import_history', 'user_id', 'INTEGER');
      await ensureColumn('episodes_progress', 'rating', 'REAL DEFAULT NULL');
      await ensureColumn('episodes_progress', 'rated_at', 'TEXT DEFAULT NULL');
      for (const key of [
        'penalize_fanservice',
        'penalize_harem',
        'penalize_incomplete',
        'penalize_gore',
        'penalize_cgi',
        'penalize_filler',
      ]) {
        await ensureColumn('user_dealbreakers', key, 'INTEGER NOT NULL DEFAULT 0');
      }

      await d.exec(`
        CREATE INDEX IF NOT EXISTS idx_anime_user_status ON anime(user_id, watch_status);
        CREATE INDEX IF NOT EXISTS idx_anime_user_tier ON anime(user_id, tier);
        CREATE INDEX IF NOT EXISTS idx_anime_anilist_id ON anime(anilist_id);
        CREATE INDEX IF NOT EXISTS idx_anime_plex_key ON anime(plex_rating_key);
        CREATE INDEX IF NOT EXISTS idx_discovery_user_week ON discovery_candidates(user_id, week_key, dismissed);
        CREATE INDEX IF NOT EXISTS idx_anime_signals_user_anime ON anime_signals(user_id, anime_id);
        CREATE INDEX IF NOT EXISTS idx_episodes_progress_anime ON episodes_progress(anime_id, season_number, episode_number);
      `);
    },
  },
  {
    version: 2,
    name: 'background_jobs_and_metadata_cache',
    async up(d) {
      const idCol = pk(d.dialect);
      const now = nowDefault(d.dialect);

      await d.exec(`
        CREATE TABLE IF NOT EXISTS background_jobs (
          id ${idCol},
          job_type TEXT NOT NULL,
          dedupe_key TEXT DEFAULT NULL,
          user_id INTEGER DEFAULT NULL REFERENCES users(id) ON DELETE CASCADE,
          payload_json TEXT NOT NULL DEFAULT '{}',
          status TEXT NOT NULL DEFAULT 'queued',
          priority INTEGER NOT NULL DEFAULT 10,
          attempts INTEGER NOT NULL DEFAULT 0,
          max_attempts INTEGER NOT NULL DEFAULT 4,
          run_after TEXT NOT NULL DEFAULT ${now},
          locked_by TEXT DEFAULT NULL,
          locked_at TEXT DEFAULT NULL,
          started_at TEXT DEFAULT NULL,
          finished_at TEXT DEFAULT NULL,
          progress_pct INTEGER NOT NULL DEFAULT 0,
          progress_msg TEXT DEFAULT '',
          result_json TEXT DEFAULT NULL,
          last_error TEXT DEFAULT NULL,
          created_at TEXT NOT NULL DEFAULT ${now},
          updated_at TEXT NOT NULL DEFAULT ${now}
        );

        CREATE INDEX IF NOT EXISTS idx_jobs_status_run_after ON background_jobs(status, priority, run_after);
        CREATE INDEX IF NOT EXISTS idx_jobs_user_type ON background_jobs(user_id, job_type, created_at);
        CREATE INDEX IF NOT EXISTS idx_jobs_dedupe ON background_jobs(dedupe_key, status);

        CREATE TABLE IF NOT EXISTS metadata_cache (
          cache_key TEXT PRIMARY KEY,
          provider TEXT NOT NULL,
          payload_json TEXT NOT NULL,
          etag TEXT DEFAULT NULL,
          fetched_at TEXT NOT NULL,
          expires_at TEXT NOT NULL,
          stale_until TEXT NOT NULL,
          failure_count INTEGER NOT NULL DEFAULT 0,
          next_retry_at TEXT DEFAULT NULL,
          last_error TEXT DEFAULT NULL
        );

        CREATE INDEX IF NOT EXISTS idx_metadata_cache_provider_exp ON metadata_cache(provider, expires_at);

        CREATE TABLE IF NOT EXISTS provider_rate_limits (
          provider TEXT PRIMARY KEY,
          remaining INTEGER DEFAULT NULL,
          reset_at TEXT DEFAULT NULL,
          retry_after_until TEXT DEFAULT NULL,
          consecutive_failures INTEGER NOT NULL DEFAULT 0,
          last_status INTEGER DEFAULT NULL,
          updated_at TEXT NOT NULL DEFAULT ${now}
        );
      `);
    },
  },
  {
    version: 3,
    name: 'canonical_identity_and_episode_mapping',
    async up(d) {
      const idCol = pk(d.dialect);
      const now = nowDefault(d.dialect);
      const dbl = realType(d.dialect);

      await d.exec(`
        CREATE TABLE IF NOT EXISTS canonical_anime (
          id ${idCol},
          primary_title TEXT NOT NULL,
          romaji_title TEXT DEFAULT NULL,
          native_title TEXT DEFAULT NULL,
          format TEXT DEFAULT 'TV',
          release_year INTEGER DEFAULT NULL,
          season TEXT DEFAULT NULL,
          episodes_total INTEGER DEFAULT NULL,
          anilist_id INTEGER DEFAULT NULL,
          mal_id INTEGER DEFAULT NULL,
          anidb_id INTEGER DEFAULT NULL,
          tvdb_id INTEGER DEFAULT NULL,
          tmdb_id TEXT DEFAULT NULL,
          imdb_id TEXT DEFAULT NULL,
          sonarr_series_id INTEGER DEFAULT NULL,
          plex_guid TEXT DEFAULT NULL,
          jellyfin_provider_id TEXT DEFAULT NULL,
          default_tvdb_season INTEGER DEFAULT NULL,
          tvdb_episode_offset INTEGER NOT NULL DEFAULT 0,
          mapping_source TEXT NOT NULL DEFAULT 'auto',
          mapping_confidence ${dbl} NOT NULL DEFAULT 0.5,
          manual_override INTEGER NOT NULL DEFAULT 0,
          metadata_json TEXT NOT NULL DEFAULT '{}',
          created_at TEXT NOT NULL DEFAULT ${now},
          updated_at TEXT NOT NULL DEFAULT ${now}
        );

        CREATE INDEX IF NOT EXISTS idx_canonical_anilist ON canonical_anime(anilist_id);
        CREATE INDEX IF NOT EXISTS idx_canonical_mal ON canonical_anime(mal_id);
        CREATE INDEX IF NOT EXISTS idx_canonical_anidb ON canonical_anime(anidb_id);
        CREATE INDEX IF NOT EXISTS idx_canonical_tvdb ON canonical_anime(tvdb_id);
        CREATE INDEX IF NOT EXISTS idx_canonical_sonarr ON canonical_anime(sonarr_series_id);

        CREATE TABLE IF NOT EXISTS episode_mappings (
          id ${idCol},
          canonical_anime_id INTEGER NOT NULL REFERENCES canonical_anime(id) ON DELETE CASCADE,
          user_id INTEGER DEFAULT NULL REFERENCES users(id) ON DELETE CASCADE,
          provider TEXT NOT NULL,
          canonical_season INTEGER NOT NULL DEFAULT 1,
          canonical_episode INTEGER NOT NULL,
          external_season INTEGER NOT NULL DEFAULT 1,
          external_episode INTEGER NOT NULL,
          absolute_episode INTEGER DEFAULT NULL,
          episode_type TEXT NOT NULL DEFAULT 'regular',
          episode_title TEXT DEFAULT '',
          air_date TEXT DEFAULT NULL,
          mapping_source TEXT NOT NULL DEFAULT 'auto',
          confidence ${dbl} NOT NULL DEFAULT 0.8,
          is_manual_override INTEGER NOT NULL DEFAULT 0,
          notes TEXT DEFAULT '',
          updated_at TEXT NOT NULL DEFAULT ${now},
          UNIQUE(canonical_anime_id, provider, canonical_season, canonical_episode)
        );

        CREATE INDEX IF NOT EXISTS idx_ep_map_lookup ON episode_mappings(canonical_anime_id, provider, external_season, external_episode);

        CREATE TABLE IF NOT EXISTS anime_id_crossref (
          id ${idCol},
          anilist_id INTEGER DEFAULT NULL,
          mal_id INTEGER DEFAULT NULL,
          anidb_id INTEGER DEFAULT NULL,
          tvdb_id INTEGER DEFAULT NULL,
          tmdb_id TEXT DEFAULT NULL,
          imdb_id TEXT DEFAULT NULL,
          default_tvdb_season INTEGER DEFAULT NULL,
          episode_offset INTEGER NOT NULL DEFAULT 0,
          media_type TEXT DEFAULT NULL,
          title_hint TEXT DEFAULT '',
          mapping_rules_json TEXT DEFAULT '[]',
          updated_at TEXT NOT NULL DEFAULT ${now}
        );

        CREATE INDEX IF NOT EXISTS idx_crossref_anilist ON anime_id_crossref(anilist_id);
        CREATE INDEX IF NOT EXISTS idx_crossref_mal ON anime_id_crossref(mal_id);
        CREATE INDEX IF NOT EXISTS idx_crossref_anidb ON anime_id_crossref(anidb_id);
        CREATE INDEX IF NOT EXISTS idx_crossref_tvdb ON anime_id_crossref(tvdb_id);
      `);
    },
  },
  {
    version: 4,
    name: 'media_sync_rewatches_ratings_ai_profile',
    async up(d) {
      const idCol = pk(d.dialect);
      const now = nowDefault(d.dialect);
      const dbl = realType(d.dialect);

      // Extended user profile & preferences
      const userCols = [
        ['bio', "TEXT DEFAULT ''"],
        ['avatar_path', 'TEXT DEFAULT NULL'],
        ['avatar_updated_at', 'TEXT DEFAULT NULL'],
        ['profile_theme', "TEXT DEFAULT 'midnight'"],
        ['accent_color', "TEXT DEFAULT 'violet'"],
        ['language', "TEXT DEFAULT 'en'"],
        ['timezone', "TEXT DEFAULT 'UTC'"],
        ['display_prefs', "TEXT DEFAULT '{}'"],
        ['privacy_prefs', "TEXT DEFAULT '{}'"],
        ['notification_prefs', "TEXT DEFAULT '{}'"],
        ['updated_at', 'TEXT DEFAULT NULL'],
      ];
      for (const [col, def] of userCols) {
        await ensureColumn('users', col, def);
      }
      await d.run("UPDATE users SET updated_at = COALESCE(updated_at, created_at, datetime('now')) WHERE updated_at IS NULL");
      await ensureColumn('auth_sessions', 'ip_address', "TEXT DEFAULT ''");

      // Extended anime columns for Jellyfin, Canonical IDs, Sub-Ratings, Rewatches, Detailed Notes, Sonarr status
      const animeCols = [
        ['canonical_id', 'INTEGER DEFAULT NULL'],
        ['anidb_id', 'INTEGER DEFAULT NULL'],
        ['tvdb_id', 'INTEGER DEFAULT NULL'],
        ['jellyfin_item_id', 'TEXT DEFAULT NULL'],
        ['jellyfin_server_id', 'TEXT DEFAULT NULL'],
        ['jellyfin_available', 'INTEGER NOT NULL DEFAULT 0'],
        ['jellyfin_watched_count', 'INTEGER NOT NULL DEFAULT 0'],
        ['jellyfin_total_episodes', 'INTEGER DEFAULT NULL'],
        ['jellyfin_has_en_audio', 'INTEGER DEFAULT NULL'],
        ['jellyfin_audio_languages', "TEXT DEFAULT '[]'"],
        ['jellyfin_last_synced_at', 'TEXT DEFAULT NULL'],
        ['active_rating_template_id', 'INTEGER DEFAULT NULL'],
        ['weighted_score', 'REAL DEFAULT NULL'],
        ['weighted_score_scale', 'REAL DEFAULT 10'],
        ['personal_rating_manual', 'INTEGER NOT NULL DEFAULT 0'],
        ['rewatch_count', 'INTEGER NOT NULL DEFAULT 0'],
        ['favorite_characters', "TEXT DEFAULT ''"],
        ['favorite_moments', "TEXT DEFAULT ''"],
        ['wish_different', "TEXT DEFAULT ''"],
        ['relationship_notes', "TEXT DEFAULT ''"],
        ['story_notes', "TEXT DEFAULT ''"],
        ['user_tags', "TEXT DEFAULT '[]'"],
        ['sonarr_monitored', 'INTEGER DEFAULT NULL'],
        ['sonarr_episode_file_count', 'INTEGER NOT NULL DEFAULT 0'],
        ['sonarr_episode_count', 'INTEGER NOT NULL DEFAULT 0'],
        ['sonarr_season_summary', "TEXT DEFAULT '[]'"],
        ['media_season_number', 'INTEGER DEFAULT NULL'],
        ['season_name', 'TEXT DEFAULT NULL'],
      ];
      for (const [col, def] of animeCols) {
        await ensureColumn('anime', col, def);
      }

      // Extended episode progress columns
      await ensureColumn('episodes_progress', 'playback_position_sec', 'INTEGER NOT NULL DEFAULT 0');
      await ensureColumn('episodes_progress', 'duration_sec', 'INTEGER NOT NULL DEFAULT 0');
      await ensureColumn('episodes_progress', 'completion_percent', 'REAL NOT NULL DEFAULT 0');
      await ensureColumn('episodes_progress', 'last_provider', 'TEXT DEFAULT NULL');

      await d.exec(`
        CREATE INDEX IF NOT EXISTS idx_anime_mal_id ON anime(mal_id);
        CREATE INDEX IF NOT EXISTS idx_anime_tvdb_id ON anime(tvdb_id);
        CREATE INDEX IF NOT EXISTS idx_anime_anidb_id ON anime(anidb_id);
        CREATE INDEX IF NOT EXISTS idx_anime_sonarr_id ON anime(sonarr_series_id);
        CREATE INDEX IF NOT EXISTS idx_anime_jellyfin_id ON anime(jellyfin_item_id);
        CREATE INDEX IF NOT EXISTS idx_anime_canonical_id ON anime(canonical_id);

        CREATE TABLE IF NOT EXISTS user_media_server_links (
          id ${idCol},
          user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          provider TEXT NOT NULL,
          server_id TEXT NOT NULL DEFAULT '',
          external_user_id TEXT DEFAULT '',
          external_username TEXT DEFAULT '',
          enabled INTEGER NOT NULL DEFAULT 1,
          auto_sync INTEGER NOT NULL DEFAULT 1,
          sync_progress INTEGER NOT NULL DEFAULT 1,
          last_synced_at TEXT DEFAULT NULL,
          last_status TEXT DEFAULT 'idle',
          last_stats_json TEXT DEFAULT '{}',
          last_error TEXT DEFAULT NULL,
          updated_at TEXT NOT NULL DEFAULT ${now},
          UNIQUE(user_id, provider)
        );

        CREATE TABLE IF NOT EXISTS watch_sessions (
          id ${idCol},
          user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          anime_id INTEGER NOT NULL REFERENCES anime(id) ON DELETE CASCADE,
          session_number INTEGER NOT NULL DEFAULT 1,
          status TEXT NOT NULL DEFAULT 'watching',
          started_at TEXT DEFAULT NULL,
          completed_at TEXT DEFAULT NULL,
          rating ${dbl} DEFAULT NULL,
          notes TEXT NOT NULL DEFAULT '',
          episodes_watched INTEGER NOT NULL DEFAULT 0,
          source TEXT NOT NULL DEFAULT 'manual',
          created_at TEXT NOT NULL DEFAULT ${now},
          updated_at TEXT NOT NULL DEFAULT ${now},
          UNIQUE(user_id, anime_id, session_number)
        );

        CREATE INDEX IF NOT EXISTS idx_watch_sessions_user_anime ON watch_sessions(user_id, anime_id, session_number);

        CREATE TABLE IF NOT EXISTS watch_history (
          id ${idCol},
          user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          anime_id INTEGER NOT NULL REFERENCES anime(id) ON DELETE CASCADE,
          session_id INTEGER DEFAULT NULL REFERENCES watch_sessions(id) ON DELETE SET NULL,
          session_number INTEGER NOT NULL DEFAULT 1,
          media_id TEXT NOT NULL,
          season_number INTEGER NOT NULL DEFAULT 1,
          episode_number INTEGER NOT NULL,
          provider TEXT NOT NULL DEFAULT 'manual',
          server_id TEXT NOT NULL DEFAULT '',
          library_id TEXT NOT NULL DEFAULT '',
          external_item_id TEXT DEFAULT NULL,
          completed INTEGER NOT NULL DEFAULT 0,
          playback_position_sec INTEGER NOT NULL DEFAULT 0,
          duration_sec INTEGER NOT NULL DEFAULT 0,
          progress_pct ${dbl} NOT NULL DEFAULT 0,
          play_count INTEGER NOT NULL DEFAULT 1,
          first_watched_at TEXT NOT NULL DEFAULT ${now},
          last_watched_at TEXT NOT NULL DEFAULT ${now},
          updated_at TEXT NOT NULL DEFAULT ${now},
          UNIQUE(user_id, media_id, season_number, episode_number, session_number, provider, server_id)
        );

        CREATE INDEX IF NOT EXISTS idx_watch_history_user_anime ON watch_history(user_id, anime_id, season_number, episode_number);
        CREATE INDEX IF NOT EXISTS idx_watch_history_canonical ON watch_history(user_id, media_id, season_number, episode_number);

        CREATE TABLE IF NOT EXISTS sync_runs (
          id ${idCol},
          user_id INTEGER DEFAULT NULL REFERENCES users(id) ON DELETE CASCADE,
          provider TEXT NOT NULL,
          server_id TEXT NOT NULL DEFAULT '',
          trigger_type TEXT NOT NULL DEFAULT 'manual',
          status TEXT NOT NULL DEFAULT 'running',
          started_at TEXT NOT NULL DEFAULT ${now},
          finished_at TEXT DEFAULT NULL,
          imported_count INTEGER NOT NULL DEFAULT 0,
          updated_count INTEGER NOT NULL DEFAULT 0,
          skipped_count INTEGER NOT NULL DEFAULT 0,
          duplicates_prevented INTEGER NOT NULL DEFAULT 0,
          failed_count INTEGER NOT NULL DEFAULT 0,
          summary TEXT DEFAULT '',
          errors_json TEXT NOT NULL DEFAULT '[]'
        );

        CREATE INDEX IF NOT EXISTS idx_sync_runs_user_provider ON sync_runs(user_id, provider, started_at);

        CREATE TABLE IF NOT EXISTS rating_templates (
          id ${idCol},
          user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          name TEXT NOT NULL,
          description TEXT NOT NULL DEFAULT '',
          scale_max ${dbl} NOT NULL DEFAULT 10,
          scale_step ${dbl} NOT NULL DEFAULT 0.5,
          is_default INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL DEFAULT ${now},
          updated_at TEXT NOT NULL DEFAULT ${now}
        );

        CREATE INDEX IF NOT EXISTS idx_rating_templates_user ON rating_templates(user_id);

        CREATE TABLE IF NOT EXISTS rating_template_criteria (
          id ${idCol},
          template_id INTEGER NOT NULL REFERENCES rating_templates(id) ON DELETE CASCADE,
          criterion_key TEXT NOT NULL,
          label TEXT NOT NULL,
          description TEXT NOT NULL DEFAULT '',
          weight ${dbl} NOT NULL DEFAULT 1,
          sort_order INTEGER NOT NULL DEFAULT 0
        );

        CREATE INDEX IF NOT EXISTS idx_rating_criteria_template ON rating_template_criteria(template_id, sort_order);

        CREATE TABLE IF NOT EXISTS anime_sub_ratings (
          id ${idCol},
          user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          anime_id INTEGER NOT NULL REFERENCES anime(id) ON DELETE CASCADE,
          template_id INTEGER NOT NULL REFERENCES rating_templates(id) ON DELETE CASCADE,
          criterion_id INTEGER NOT NULL REFERENCES rating_template_criteria(id) ON DELETE CASCADE,
          score ${dbl} DEFAULT NULL,
          note TEXT NOT NULL DEFAULT '',
          updated_at TEXT NOT NULL DEFAULT ${now},
          UNIQUE(user_id, anime_id, template_id, criterion_id)
        );

        CREATE INDEX IF NOT EXISTS idx_sub_ratings_user_anime ON anime_sub_ratings(user_id, anime_id);

        CREATE TABLE IF NOT EXISTS anime_embeddings (
          id ${idCol},
          entity_type TEXT NOT NULL,
          entity_id TEXT NOT NULL,
          user_id INTEGER NOT NULL DEFAULT 0,
          model_name TEXT NOT NULL,
          content_hash TEXT NOT NULL,
          dimensions INTEGER NOT NULL,
          vector_json TEXT NOT NULL,
          updated_at TEXT NOT NULL DEFAULT ${now},
          UNIQUE(entity_type, entity_id, user_id, model_name)
        );

        CREATE INDEX IF NOT EXISTS idx_embeddings_lookup ON anime_embeddings(entity_type, user_id, model_name);

        CREATE TABLE IF NOT EXISTS user_taste_profiles (
          user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
          explicit_preferences_json TEXT NOT NULL DEFAULT '{}',
          computed_profile_json TEXT NOT NULL DEFAULT '{}',
          updated_at TEXT NOT NULL DEFAULT ${now}
        );

        CREATE TABLE IF NOT EXISTS recommendation_feedback (
          id ${idCol},
          user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          anime_id INTEGER DEFAULT NULL REFERENCES anime(id) ON DELETE SET NULL,
          anilist_id INTEGER DEFAULT NULL,
          title TEXT NOT NULL DEFAULT '',
          feedback_type TEXT NOT NULL,
          reason_note TEXT NOT NULL DEFAULT '',
          context_json TEXT NOT NULL DEFAULT '{}',
          created_at TEXT NOT NULL DEFAULT ${now},
          updated_at TEXT NOT NULL DEFAULT ${now}
        );

        CREATE INDEX IF NOT EXISTS idx_rec_feedback_user ON recommendation_feedback(user_id, feedback_type);
        CREATE INDEX IF NOT EXISTS idx_rec_feedback_user_anime ON recommendation_feedback(user_id, anime_id);
        CREATE INDEX IF NOT EXISTS idx_rec_feedback_user_anilist ON recommendation_feedback(user_id, anilist_id);
      `);
    },
  },
];

export async function runMigrations() {
  const now = nowDefault(db.dialect);
  await db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at TEXT NOT NULL DEFAULT ${now}
    );
  `);

  const appliedRows = await db.all('SELECT version FROM schema_migrations');
  const applied = new Set(appliedRows.map((r) => Number(r.version)));

  for (const m of MIGRATIONS) {
    if (applied.has(m.version)) continue;
    await db.transaction(async (tx) => {
      await m.up(tx);
      await tx.run(
        `INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)`,
        m.version,
        m.name,
        new Date().toISOString()
      );
    });
  }

  await db.run(
    `INSERT INTO app_config (key, value) VALUES ('registration_open', 'true') ON CONFLICT(key) DO NOTHING`
  );
  await db.run(
    `INSERT INTO app_config (key, value) VALUES ('allow_non_admin_arr', 'false') ON CONFLICT(key) DO NOTHING`
  );
}
