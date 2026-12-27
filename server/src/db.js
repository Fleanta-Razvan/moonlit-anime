import { DatabaseSync } from 'node:sqlite';
import crypto from 'crypto';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { runMigrations } from './migrations.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const DATA_DIR = process.env.DATA_DIR
  ? path.resolve(process.env.DATA_DIR)
  : path.resolve(__dirname, '../../data');

if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

export const DB_PATH = path.join(DATA_DIR, 'anime_compass.sqlite');
const rawDb = new DatabaseSync(DB_PATH);

function filterParams(sql, args) {
  if (args.length === 1 && args[0] && typeof args[0] === 'object' && !Array.isArray(args[0])) {
    const obj = args[0];
    const allowed = new Set([...sql.matchAll(/@([a-zA-Z0-9_]+)/g)].map((m) => m[1]));
    const filtered = {};
    for (const key of allowed) {
      filtered[key] = obj[key] === undefined ? null : obj[key];
    }
    return [filtered];
  }
  return args;
}

let txDepth = 0;

const db = {
  exec: (sql) => rawDb.exec(sql),
  pragma: (stmt) => rawDb.exec(`PRAGMA ${stmt}`),
  prepare: (sql) => {
    const stmt = rawDb.prepare(sql);
    return {
      run: (...args) => stmt.run(...filterParams(sql, args)),
      get: (...args) => {
        const row = stmt.get(...filterParams(sql, args));
        return row ? { ...row } : undefined;
      },
      all: (...args) => stmt.all(...filterParams(sql, args)).map((r) => ({ ...r })),
    };
  },
  transaction: (fn) => (...args) => {
    const isOuter = txDepth === 0;
    const sp = `sp_${txDepth}`;
    txDepth += 1;
    rawDb.exec(isOuter ? 'BEGIN' : `SAVEPOINT ${sp}`);
    try {
      const result = fn(...args);
      rawDb.exec(isOuter ? 'COMMIT' : `RELEASE SAVEPOINT ${sp}`);
      return result;
    } catch (err) {
      rawDb.exec(isOuter ? 'ROLLBACK' : `ROLLBACK TO SAVEPOINT ${sp}`);
      if (!isOuter) rawDb.exec(`RELEASE SAVEPOINT ${sp}`);
      throw err;
    } finally {
      txDepth = Math.max(0, txDepth - 1);
    }
  },
};

db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

function ensureColumn(table, column, definition) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all();
  if (!cols.some((c) => c.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

export function initDatabase() {
  runMigrations(db, DATA_DIR, createBaselineSchema);
}

function createBaselineSchema() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT NOT NULL UNIQUE,
      display_name TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'user',
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS auth_sessions (
      token_hash TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at TEXT NOT NULL,
      user_agent TEXT DEFAULT '',
      created_at TEXT DEFAULT (datetime('now')),
      last_seen_at TEXT DEFAULT (datetime('now'))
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
      updated_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS anime (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      alt_titles TEXT DEFAULT '[]',
      format TEXT DEFAULT 'TV',
      watch_status TEXT NOT NULL DEFAULT 'wishlist',
      tier TEXT DEFAULT NULL,
      drop_reasons TEXT DEFAULT '[]',
      dropped_at_episode INTEGER DEFAULT NULL,
      skipped_at TEXT DEFAULT NULL,
      taste_dimensions TEXT DEFAULT NULL,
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
      personal_rating REAL,
      rated_on TEXT,
      personal_notes TEXT DEFAULT '',
      dub_status TEXT NOT NULL DEFAULT 'unknown',
      dub_source TEXT DEFAULT '',
      original_language TEXT DEFAULT 'Japanese',
      mal_id INTEGER,
      anilist_id INTEGER,
      tmdb_id TEXT,
      imdb_id TEXT,
      trakt_id TEXT,
      sequel_id TEXT,
      mal_score REAL,
      anilist_score REAL,
      imdb_score REAL,
      external_links TEXT DEFAULT '{}',
      is_custom INTEGER DEFAULT 0,
      is_enriched INTEGER DEFAULT 0,
      date_added TEXT,
      date_completed TEXT,
      last_interacted_at TEXT,
      interaction_count INTEGER DEFAULT 0,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS episodes_progress (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      anime_id INTEGER NOT NULL REFERENCES anime(id) ON DELETE CASCADE,
      season_number INTEGER NOT NULL DEFAULT 1,
      episode_number INTEGER NOT NULL,
      episode_title TEXT DEFAULT '',
      watched INTEGER NOT NULL DEFAULT 0,
      watched_at TEXT,
      UNIQUE(anime_id, season_number, episode_number)
    );

    CREATE TABLE IF NOT EXISTS api_cache (
      cache_key TEXT PRIMARY KEY,
      source TEXT NOT NULL,
      payload TEXT NOT NULL,
      fetched_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS import_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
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
      updated_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS sync_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      source TEXT NOT NULL,
      status TEXT NOT NULL,
      summary TEXT,
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS discovery_candidates (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      anilist_id INTEGER NOT NULL,
      title TEXT NOT NULL,
      cover_image TEXT,
      format TEXT DEFAULT 'TV',
      episodes INTEGER,
      year INTEGER,
      genres TEXT DEFAULT '[]',
      match_score REAL DEFAULT 0,
      source_anchor_title TEXT DEFAULT '',
      reason TEXT DEFAULT '',
      dub_confidence TEXT DEFAULT 'UNKNOWN',
      dismissed INTEGER NOT NULL DEFAULT 0,
      week_key TEXT NOT NULL,
      created_at TEXT DEFAULT (datetime('now')),
      UNIQUE(user_id, anilist_id)
    );

    CREATE TABLE IF NOT EXISTS anime_signals (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      anime_id INTEGER NOT NULL REFERENCES anime(id) ON DELETE CASCADE,
      signal_key TEXT NOT NULL,
      label TEXT NOT NULL,
      kind TEXT NOT NULL DEFAULT 'dim',
      direction INTEGER NOT NULL DEFAULT 1,
      strength REAL NOT NULL DEFAULT 1,
      source_field TEXT NOT NULL DEFAULT 'liked_summary',
      phrase TEXT NOT NULL DEFAULT '',
      source TEXT NOT NULL DEFAULT 'lexicon',
      dismissed INTEGER NOT NULL DEFAULT 0,
      created_at TEXT DEFAULT (datetime('now')),
      UNIQUE(user_id, anime_id, signal_key, source_field)
    );

    CREATE TABLE IF NOT EXISTS signal_calibration (
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      phrase_key TEXT NOT NULL,
      seen_count INTEGER NOT NULL DEFAULT 0,
      dismissed_count INTEGER NOT NULL DEFAULT 0,
      weight REAL NOT NULL DEFAULT 1,
      updated_at TEXT DEFAULT (datetime('now')),
      PRIMARY KEY (user_id, phrase_key)
    );
  `);

  // Safe migrations for existing v1/v2 databases
  ensureColumn('anime', 'user_id', 'INTEGER REFERENCES users(id) ON DELETE CASCADE');
  ensureColumn('anime', 'tier', 'TEXT DEFAULT NULL');
  ensureColumn('anime', 'tier_position', 'INTEGER DEFAULT 0');
  ensureColumn('anime', 'drop_reasons', "TEXT DEFAULT '[]'");
  ensureColumn('anime', 'dropped_at_episode', 'INTEGER DEFAULT NULL');
  ensureColumn('anime', 'skipped_at', 'TEXT DEFAULT NULL');
  ensureColumn('anime', 'taste_dimensions', 'TEXT DEFAULT NULL');
  ensureColumn('anime', 'liked_summary', "TEXT DEFAULT ''");
  ensureColumn('anime', 'disliked_summary', "TEXT DEFAULT ''");
  ensureColumn('import_history', 'user_id', 'INTEGER');

  // v-genre migrations: new cross-genre dealbreakers (idempotent; preserves user data)
  for (const key of [
    'penalize_fanservice',
    'penalize_harem',
    'penalize_incomplete',
    'penalize_gore',
    'penalize_cgi',
    'penalize_filler',
  ]) {
    ensureColumn('user_dealbreakers', key, 'INTEGER NOT NULL DEFAULT 0');
  }

  // v3 migrations: Plex, Sonarr/Radarr, Multi-Source Dubs, Airing Calendar, Ep 1-3 Gate
  ensureColumn('anime', 'plex_rating_key', 'TEXT DEFAULT NULL');
  ensureColumn('anime', 'plex_machine_id', 'TEXT DEFAULT NULL');
  ensureColumn('anime', 'plex_available', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn('anime', 'plex_watched_count', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn('anime', 'plex_total_episodes', 'INTEGER DEFAULT NULL');
  ensureColumn('anime', 'plex_has_en_audio', 'INTEGER DEFAULT NULL');
  ensureColumn('anime', 'plex_audio_languages', "TEXT DEFAULT '[]'");
  ensureColumn('anime', 'plex_last_synced_at', 'TEXT DEFAULT NULL');
  ensureColumn('anime', 'dub_override', 'TEXT DEFAULT NULL');
  ensureColumn('anime', 'dub_confidence', "TEXT DEFAULT 'UNKNOWN'");
  ensureColumn('anime', 'dub_sources', "TEXT DEFAULT '[]'");
  ensureColumn('anime', 'sonarr_series_id', 'INTEGER DEFAULT NULL');
  ensureColumn('anime', 'radarr_movie_id', 'INTEGER DEFAULT NULL');
  ensureColumn('anime', 'arr_status', 'TEXT DEFAULT NULL');
  ensureColumn('anime', 'next_airing_at', 'TEXT DEFAULT NULL');
  ensureColumn('anime', 'next_airing_episode', 'INTEGER DEFAULT NULL');
  ensureColumn('anime', 'airing_banner_dismissed', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn('anime', 'ep_feedback', 'TEXT DEFAULT NULL');
  ensureColumn('anime', 'ep_feedback_at', 'TEXT DEFAULT NULL');

  // v3.2: per-episode 1-10 ratings, live prediction & note-signal learning
  ensureColumn('episodes_progress', 'rating', 'REAL DEFAULT NULL');
  ensureColumn('episodes_progress', 'rated_at', 'TEXT DEFAULT NULL');

  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_anime_user_status ON anime(user_id, watch_status);
    CREATE INDEX IF NOT EXISTS idx_anime_user_tier ON anime(user_id, tier);
    CREATE INDEX IF NOT EXISTS idx_anime_anilist_id ON anime(anilist_id);
    CREATE INDEX IF NOT EXISTS idx_anime_plex_key ON anime(plex_rating_key);
    CREATE INDEX IF NOT EXISTS idx_discovery_user_week ON discovery_candidates(user_id, week_key, dismissed);
    CREATE INDEX IF NOT EXISTS idx_anime_signals_user_anime ON anime_signals(user_id, anime_id);
    CREATE INDEX IF NOT EXISTS idx_episodes_progress_anime ON episodes_progress(anime_id, season_number, episode_number);
  `);

  db.prepare(`INSERT OR IGNORE INTO app_config (key, value) VALUES ('registration_open', 'true')`).run();
}

export function safeJsonParse(str, fallback) {
  if (!str) return fallback;
  try {
    return JSON.parse(str);
  } catch {
    return fallback;
  }
}

export function getAppConfig(key, fallback = null) {
  const row = db.prepare('SELECT value FROM app_config WHERE key = ?').get(key);
  return row ? row.value : fallback;
}

export function setAppConfig(key, value) {
  db.prepare(`
    INSERT INTO app_config (key, value) VALUES (?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value
  `).run(key, String(value));
}

export function isRegistrationOpen() {
  const userCount = db.prepare('SELECT COUNT(*) as c FROM users').get().c;
  if (userCount === 0) return true; // First user (admin) can always register!
  if (process.env.REGISTRATION_OPEN === 'false') return false;
  return getAppConfig('registration_open', 'true') !== 'false';
}

export function getUserDealbreakers(userId) {
  db.prepare(`INSERT OR IGNORE INTO user_dealbreakers (user_id) VALUES (?)`).run(userId);
  const row = db.prepare('SELECT * FROM user_dealbreakers WHERE user_id = ?').get(userId);
  return {
    hide_no_dub: Boolean(row.hide_no_dub),
    penalize_slow_burn: Boolean(row.penalize_slow_burn),
    penalize_cringe: Boolean(row.penalize_cringe),
    penalize_no_milestones: Boolean(row.penalize_no_milestones),
    penalize_episodic_loop: Boolean(row.penalize_episodic_loop),
    penalize_fanservice: Boolean(row.penalize_fanservice),
    penalize_harem: Boolean(row.penalize_harem),
    penalize_incomplete: Boolean(row.penalize_incomplete),
    penalize_gore: Boolean(row.penalize_gore),
    penalize_cgi: Boolean(row.penalize_cgi),
    penalize_filler: Boolean(row.penalize_filler),
    active_mood: row.active_mood || 'any',
  };
}

export function updateUserDealbreakers(userId, patch) {
  const curr = getUserDealbreakers(userId);
  const boolKeys = [
    'hide_no_dub',
    'penalize_slow_burn',
    'penalize_cringe',
    'penalize_no_milestones',
    'penalize_episodic_loop',
    'penalize_fanservice',
    'penalize_harem',
    'penalize_incomplete',
    'penalize_gore',
    'penalize_cgi',
    'penalize_filler',
  ];
  const merged = { user_id: userId };
  for (const key of boolKeys) {
    merged[key] = patch[key] !== undefined ? (patch[key] ? 1 : 0) : (curr[key] ? 1 : 0);
  }
  merged.active_mood = patch.active_mood ?? curr.active_mood;

  const setSql = boolKeys.map((k) => `${k} = @${k}`).join(',\n      ');
  db.prepare(`
    UPDATE user_dealbreakers SET
      ${setSql},
      active_mood = @active_mood,
      updated_at = datetime('now')
    WHERE user_id = @user_id
  `).run(merged);

  return getUserDealbreakers(userId);
}

export function computeEffectiveDub(row) {
  // Priority 1: Manual override (permanent, never overwritten by sync)
  if (row.dub_override === 'DUB') return { status: 'available', confidence: 'CONFIRMED', source: 'manual' };
  if (row.dub_override === 'SUB') return { status: 'sub_only', confidence: 'CONFIRMED', source: 'manual' };
  // Priority 2: Verified Plex local audio stream
  if (row.plex_has_en_audio === 1) return { status: 'available', confidence: 'CONFIRMED', source: 'plex_audio' };
  if (row.plex_has_en_audio === 0) return { status: 'sub_only', confidence: 'CONFIRMED', source: 'plex_audio' };
  // Priority 3: AniList / Jikan metadata
  const status = row.dub_status || 'unknown';
  let confidence = row.dub_confidence || 'UNKNOWN';
  if (confidence === 'UNKNOWN' && (status === 'available' || status === 'sub_only')) {
    confidence = 'LIKELY';
  }
  return { status, confidence, source: row.dub_source || 'metadata' };
}

export function hydrateAnimeRow(row) {
  if (!row) return null;
  const effDub = computeEffectiveDub(row);
  return {
    ...row,
    alt_titles: safeJsonParse(row.alt_titles, []),
    genres: safeJsonParse(row.genres, []),
    tags: safeJsonParse(row.tags, []),
    drop_reasons: safeJsonParse(row.drop_reasons, []),
    taste_dimensions: safeJsonParse(row.taste_dimensions, null),
    external_links: safeJsonParse(row.external_links, {}),
    plex_audio_languages: safeJsonParse(row.plex_audio_languages, []),
    dub_sources: safeJsonParse(row.dub_sources, []),
    is_custom: Boolean(row.is_custom),
    is_enriched: Boolean(row.is_enriched),
    plex_available: Boolean(row.plex_available),
    airing_banner_dismissed: Boolean(row.airing_banner_dismissed),
    effective_dub_status: effDub.status,
    effective_dub_confidence: effDub.confidence,
  };
}

const SECRET_INTEGRATION_KEYS = new Set([
  'plex_token',
  'sonarr_api_key',
  'radarr_api_key',
  'ntfy_token',
  'discord_webhook_url',
  'llm_api_key',
]);

export function getIntegrationSettings() {
  const rows = db.prepare('SELECT key, value FROM integration_settings').all();
  const out = {};
  for (const r of rows) out[r.key] = r.value;
  return out;
}

export function getIntegrationSettingsMasked() {
  const raw = getIntegrationSettings();
  const masked = {};
  for (const [k, v] of Object.entries(raw)) {
    if (SECRET_INTEGRATION_KEYS.has(k)) {
      masked[`${k}_configured`] = Boolean(v && v.length > 0);
      masked[`${k}_hint`] = v && v.length >= 4 ? `••••${v.slice(-4)}` : '';
    } else {
      masked[k] = v;
    }
  }
  return masked;
}

const URL_INTEGRATION_KEYS = new Set([
  'plex_url',
  'plex_client_base_url',
  'sonarr_url',
  'radarr_url',
  'ntfy_url',
  'discord_webhook_url',
  'llm_base_url',
]);

export function saveIntegrationSettings(patch) {
  const stmt = db.prepare(`
    INSERT INTO integration_settings (key, value, updated_at)
    VALUES (?, ?, datetime('now'))
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')
  `);
  for (const [k, v] of Object.entries(patch || {})) {
    if (v === undefined) continue;
    // Ignore empty string for secret keys unless explicitly clearing with null
    if (SECRET_INTEGRATION_KEYS.has(k) && v === '') continue;
    let cleanVal = v === null ? '' : String(v).trim();
    if (k === 'plex_token' && cleanVal) {
      cleanVal = cleanVal.replace(/^(?:X-)?Plex-Token\s*=\s*/i, '').trim();
    }
    if (URL_INTEGRATION_KEYS.has(k) && cleanVal) {
      let parsed;
      try {
        parsed = new URL(cleanVal);
      } catch {
        throw new Error(`Invalid URL format for ${k}. Use http:// or https://.`);
      }
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        throw new Error(`Invalid URL protocol for ${k}. Only http:// and https:// are allowed.`);
      }
    }
    stmt.run(k, cleanVal);
  }
  return getIntegrationSettingsMasked();
}

export function addSyncLog(source, status, summary) {
  db.prepare(`INSERT INTO sync_log (source, status, summary) VALUES (?, ?, ?)`).run(
    source,
    status,
    String(summary || '').slice(0, 500)
  );
  // Keep latest 100 log entries
  db.prepare(`
    DELETE FROM sync_log WHERE id NOT IN (SELECT id FROM sync_log ORDER BY id DESC LIMIT 100)
  `).run();
}

export function getSyncLogs(limit = 20) {
  return db.prepare(`SELECT * FROM sync_log ORDER BY id DESC LIMIT ?`).all(limit);
}

export function getOrCreateCalendarToken(userId) {
  const key = `calendar_token_u${userId}`;
  let token = getAppConfig(key, null);
  if (!token) {
    token = crypto.randomBytes(20).toString('hex');
    setAppConfig(key, token);
  }
  return token;
}

export function findUserIdByCalendarToken(token) {
  if (!token || typeof token !== 'string' || token.length < 16) return null;
  const targetBuf = Buffer.from(token, 'utf-8');
  const rows = db.prepare(`SELECT key, value FROM app_config WHERE key LIKE 'calendar_token_u%'`).all();
  for (const r of rows) {
    const valBuf = Buffer.from(String(r.value || ''), 'utf-8');
    if (valBuf.length === targetBuf.length && crypto.timingSafeEqual(valBuf, targetBuf)) {
      const id = Number(r.key.replace('calendar_token_u', ''));
      if (Number.isFinite(id)) return id;
    }
  }
  return null;
}

export function getAllAnimeForUser(userId) {
  const rows = db
    .prepare('SELECT * FROM anime WHERE user_id = ? ORDER BY title COLLATE NOCASE ASC')
    .all(userId);
  return rows.map(hydrateAnimeRow);
}

export function getAnimeByIdForUser(id, userId) {
  const row = db.prepare('SELECT * FROM anime WHERE id = ? AND user_id = ?').get(id, userId);
  return hydrateAnimeRow(row);
}

export function getCachedApi(cacheKey, maxAgeMs = 7 * 24 * 60 * 60 * 1000) {
  const row = db.prepare('SELECT payload, fetched_at FROM api_cache WHERE cache_key = ?').get(cacheKey);
  if (!row) return null;
  const age = Date.now() - new Date(row.fetched_at).getTime();
  if (age > maxAgeMs) return null;
  return safeJsonParse(row.payload, null);
}

export function setCachedApi(cacheKey, source, payload) {
  db.prepare(`
    INSERT INTO api_cache (cache_key, source, payload, fetched_at)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(cache_key) DO UPDATE SET
      source = excluded.source,
      payload = excluded.payload,
      fetched_at = excluded.fetched_at
  `).run(cacheKey, source, JSON.stringify(payload), new Date().toISOString());
}

// === v3.2: Episode ratings, note signals, and local calibration layer ===

export function getEpisodeProgress(animeId) {
  return db
    .prepare('SELECT * FROM episodes_progress WHERE anime_id = ? ORDER BY season_number ASC, episode_number ASC')
    .all(animeId);
}

export function getAllEpisodeRatingsForUser(userId) {
  return db
    .prepare(`
      SELECT ep.* FROM episodes_progress ep
      JOIN anime a ON a.id = ep.anime_id
      WHERE a.user_id = ? AND ep.rating IS NOT NULL
      ORDER BY ep.anime_id, ep.season_number, ep.episode_number
    `)
    .all(userId);
}

export function upsertEpisodeRating(userId, animeId, seasonNumber, episodeNumber, rating) {
  const isClearing = rating === null;
  const stmt = db.prepare(`
    INSERT INTO episodes_progress (anime_id, season_number, episode_number, watched, watched_at, rating, rated_at)
    VALUES (@anime_id, @season_number, @episode_number, @watched, @watched_at, @rating, @rated_at)
    ON CONFLICT(anime_id, season_number, episode_number) DO UPDATE SET
      watched = CASE WHEN excluded.watched = 1 THEN 1 ELSE episodes_progress.watched END,
      watched_at = COALESCE(episodes_progress.watched_at, excluded.watched_at),
      rating = excluded.rating,
      rated_at = excluded.rated_at
  `);
  stmt.run({
    anime_id: animeId,
    season_number: seasonNumber,
    episode_number: episodeNumber,
    watched: isClearing ? 0 : 1,
    watched_at: isClearing ? null : new Date().toISOString(),
    rating,
    rated_at: isClearing ? null : new Date().toISOString(),
  });
}

/**
 * Safely marks episodes 1..watchedCount as watched in episodes_progress (e.g. from Plex sync)
 * without ever overwriting existing per-episode 1-10 ratings.
 */
export function syncWatchedEpisodesProgress(animeId, seasonNumber, watchedCount) {
  const count = Math.min(2000, Math.max(0, Math.floor(Number(watchedCount) || 0)));
  if (count <= 0) return;
  const season = Math.max(1, Math.floor(Number(seasonNumber) || 1));
  const now = new Date().toISOString();
  const stmt = db.prepare(`
    INSERT INTO episodes_progress (anime_id, season_number, episode_number, watched, watched_at)
    VALUES (?, ?, ?, 1, ?)
    ON CONFLICT(anime_id, season_number, episode_number) DO UPDATE SET
      watched = 1,
      watched_at = COALESCE(episodes_progress.watched_at, excluded.watched_at)
  `);
  const tx = db.transaction(() => {
    for (let ep = 1; ep <= count; ep += 1) {
      stmt.run(animeId, season, ep, now);
    }
  });
  tx();
}

export function getAnimeSignalsForUser(userId, animeId = null) {
  if (animeId === null) {
    return db
      .prepare('SELECT * FROM anime_signals WHERE user_id = ? ORDER BY anime_id, id')
      .all(userId);
  }
  return db
    .prepare('SELECT * FROM anime_signals WHERE user_id = ? AND anime_id = ? ORDER BY id')
    .all(userId, animeId);
}

export function replaceAnimeSignals(userId, animeId, signals, source, { replaceAllSources = false } = {}) {
  const tx = db.transaction(() => {
    // Preserve signals the user explicitly dismissed for this anime so re-saving
    // notes or running analyze-library never resurrects dismissed chips.
    const previouslyDismissed = new Set(
      db
        .prepare('SELECT signal_key FROM anime_signals WHERE user_id = ? AND anime_id = ? AND dismissed = 1')
        .all(userId, animeId)
        .map((r) => r.signal_key)
    );

    if (replaceAllSources) {
      db.prepare('DELETE FROM anime_signals WHERE user_id = ? AND anime_id = ?').run(userId, animeId);
    } else {
      db.prepare('DELETE FROM anime_signals WHERE user_id = ? AND anime_id = ? AND source = ?').run(
        userId,
        animeId,
        source
      );
    }

    const insert = db.prepare(`
      INSERT INTO anime_signals
        (user_id, anime_id, signal_key, label, kind, direction, strength, source_field, phrase, source, dismissed)
      VALUES
        (@user_id, @anime_id, @signal_key, @label, @kind, @direction, @strength, @source_field, @phrase, @source, @dismissed)
      ON CONFLICT(user_id, anime_id, signal_key, source_field) DO UPDATE SET
        label = excluded.label,
        kind = excluded.kind,
        direction = excluded.direction,
        strength = excluded.strength,
        phrase = excluded.phrase,
        source = excluded.source,
        dismissed = MAX(anime_signals.dismissed, excluded.dismissed)
    `);
    for (const s of signals || []) {
      const cleanKey = String(s.signal_key || '').slice(0, 80);
      insert.run({
        user_id: userId,
        anime_id: animeId,
        signal_key: cleanKey,
        label: String(s.label || s.signal_key || '').slice(0, 120),
        kind: s.kind === 'dealbreaker' ? 'dealbreaker' : 'dim',
        direction: s.direction === -1 ? -1 : 1,
        strength: Number.isFinite(Number(s.strength)) ? Math.max(0.1, Math.min(2, Number(s.strength))) : 1,
        source_field: ['liked_summary', 'disliked_summary', 'personal_notes'].includes(s.source_field)
          ? s.source_field
          : 'personal_notes',
        phrase: String(s.phrase || '').slice(0, 120),
        source,
        dismissed: previouslyDismissed.has(cleanKey) ? 1 : 0,
      });
    }
  });
  tx();
}

export function getSignalCalibrationForUser(userId) {
  const rows = db.prepare('SELECT * FROM signal_calibration WHERE user_id = ?').all(userId);
  const out = {};
  for (const r of rows) out[r.phrase_key] = r;
  return out;
}

export function recordSignalSeen(userId, signalKey) {
  db.prepare(`
    INSERT INTO signal_calibration (user_id, phrase_key, seen_count, weight)
    VALUES (?, ?, 1, 1)
    ON CONFLICT(user_id, phrase_key) DO UPDATE SET
      seen_count = seen_count + 1,
      updated_at = datetime('now')
  `).run(userId, signalKey);
}

export function recordSignalDismissed(userId, signalKey) {
  db.prepare(`
    INSERT INTO signal_calibration (user_id, phrase_key, seen_count, dismissed_count, weight)
    VALUES (?, ?, 1, 1, 0.7)
    ON CONFLICT(user_id, phrase_key) DO UPDATE SET
      dismissed_count = dismissed_count + 1,
      weight = MAX(0, MIN(1.5, 1 - (dismissed_count + 1) * 0.3)),
      updated_at = datetime('now')
  `).run(userId, signalKey);
  return db.prepare('SELECT * FROM signal_calibration WHERE user_id = ? AND phrase_key = ?').get(userId, signalKey);
}

export function resetSignalCalibrationForUser(userId, phraseKey = null) {
  if (phraseKey) {
    db.prepare('DELETE FROM signal_calibration WHERE user_id = ? AND phrase_key = ?').run(userId, phraseKey);
    db.prepare('UPDATE anime_signals SET dismissed = 0 WHERE user_id = ? AND signal_key = ?').run(userId, phraseKey);
  } else {
    db.prepare('DELETE FROM signal_calibration WHERE user_id = ?').run(userId);
    db.prepare('UPDATE anime_signals SET dismissed = 0 WHERE user_id = ?').run(userId);
  }
}

export default db;
