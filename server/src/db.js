import crypto from 'crypto';
import db, { DATA_DIR, DB_PATH, DB_DIALECT, DATABASE_URL } from './db/adapter.js';
import { runMigrations } from './db/migrations.js';
import { encryptSecret, decryptSecret, validateOutboundUrl } from './security.js';

export { DATA_DIR, DB_PATH, DB_DIALECT, DATABASE_URL };

export async function initDatabase() {
  await runMigrations();
}

export function safeJsonParse(str, fallback) {
  if (!str) return fallback;
  if (typeof str === 'object') return str;
  try {
    return JSON.parse(str);
  } catch {
    return fallback;
  }
}

export async function getAppConfig(key, fallback = null) {
  const row = await db.get('SELECT value FROM app_config WHERE key = ?', key);
  return row ? row.value : fallback;
}

export async function setAppConfig(key, value) {
  await db.run(
    `INSERT INTO app_config (key, value) VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
    key,
    String(value)
  );
}

export async function isRegistrationOpen() {
  const row = await db.get('SELECT COUNT(*) as c FROM users');
  if (Number(row?.c || 0) === 0) return true;
  if (process.env.REGISTRATION_OPEN === 'false') return false;
  return (await getAppConfig('registration_open', 'true')) !== 'false';
}

export async function getUserDealbreakers(userId) {
  await db.run(
    `INSERT INTO user_dealbreakers (user_id) VALUES (?) ON CONFLICT(user_id) DO NOTHING`,
    userId
  );
  const row = await db.get('SELECT * FROM user_dealbreakers WHERE user_id = ?', userId);
  return {
    hide_no_dub: Boolean(row?.hide_no_dub),
    penalize_slow_burn: Boolean(row?.penalize_slow_burn),
    penalize_cringe: Boolean(row?.penalize_cringe),
    penalize_no_milestones: Boolean(row?.penalize_no_milestones),
    penalize_episodic_loop: Boolean(row?.penalize_episodic_loop),
    penalize_fanservice: Boolean(row?.penalize_fanservice),
    penalize_harem: Boolean(row?.penalize_harem),
    penalize_incomplete: Boolean(row?.penalize_incomplete),
    penalize_gore: Boolean(row?.penalize_gore),
    penalize_cgi: Boolean(row?.penalize_cgi),
    penalize_filler: Boolean(row?.penalize_filler),
    active_mood: row?.active_mood || 'any',
  };
}

export async function updateUserDealbreakers(userId, patch) {
  const curr = await getUserDealbreakers(userId);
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
    merged[key] = patch[key] !== undefined ? (patch[key] ? 1 : 0) : curr[key] ? 1 : 0;
  }
  merged.active_mood = patch.active_mood ?? curr.active_mood;

  const setSql = boolKeys.map((k) => `${k} = @${k}`).join(',\n      ');
  await db.run(
    `UPDATE user_dealbreakers SET
      ${setSql},
      active_mood = @active_mood,
      updated_at = datetime('now')
    WHERE user_id = @user_id`,
    merged
  );

  return getUserDealbreakers(userId);
}

export function computeEffectiveDub(row) {
  if (row.dub_override === 'DUB') return { status: 'available', confidence: 'CONFIRMED', source: 'manual' };
  if (row.dub_override === 'SUB') return { status: 'sub_only', confidence: 'CONFIRMED', source: 'manual' };
  if (row.plex_has_en_audio === 1) return { status: 'available', confidence: 'CONFIRMED', source: 'plex_audio' };
  if (row.jellyfin_has_en_audio === 1) return { status: 'available', confidence: 'CONFIRMED', source: 'jellyfin_audio' };
  if (row.emby_has_en_audio === 1) return { status: 'available', confidence: 'CONFIRMED', source: 'emby_audio' };
  if (row.plex_has_en_audio === 0) return { status: 'sub_only', confidence: 'CONFIRMED', source: 'plex_audio' };
  if (row.jellyfin_has_en_audio === 0) return { status: 'sub_only', confidence: 'CONFIRMED', source: 'jellyfin_audio' };
  if (row.emby_has_en_audio === 0) return { status: 'sub_only', confidence: 'CONFIRMED', source: 'emby_audio' };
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
    id: Number(row.id),
    user_id: row.user_id !== null && row.user_id !== undefined ? Number(row.user_id) : null,
    episodes_watched: Number(row.episodes_watched || 0),
    episodes_total: row.episodes_total !== null && row.episodes_total !== undefined ? Number(row.episodes_total) : null,
    seasons_count: row.seasons_count !== null && row.seasons_count !== undefined ? Number(row.seasons_count) : null,
    current_season: Number(row.current_season || 1),
    rewatch_count: Number(row.rewatch_count || 0),
    studio: row.studio || '',
    alt_titles: safeJsonParse(row.alt_titles, []),
    genres: safeJsonParse(row.genres, []),
    tags: safeJsonParse(row.tags, []),
    user_tags: safeJsonParse(row.user_tags, []),
    drop_reasons: safeJsonParse(row.drop_reasons, []),
    taste_dimensions: safeJsonParse(row.taste_dimensions, null),
    external_links: safeJsonParse(row.external_links, {}),
    plex_audio_languages: safeJsonParse(row.plex_audio_languages, []),
    jellyfin_audio_languages: safeJsonParse(row.jellyfin_audio_languages, []),
    emby_audio_languages: safeJsonParse(row.emby_audio_languages, []),
    dub_sources: safeJsonParse(row.dub_sources, []),
    sonarr_season_summary: safeJsonParse(row.sonarr_season_summary, []),
    is_custom: Boolean(row.is_custom),
    is_enriched: Boolean(row.is_enriched),
    plex_available: Boolean(row.plex_available),
    jellyfin_available: Boolean(row.jellyfin_available),
    emby_available: Boolean(row.emby_available),
    manual_status_lock: Boolean(row.manual_status_lock),
    airing_banner_dismissed: Boolean(row.airing_banner_dismissed),
    personal_rating_manual: Boolean(row.personal_rating_manual),
    sonarr_monitored: row.sonarr_monitored === null || row.sonarr_monitored === undefined ? null : Boolean(row.sonarr_monitored),
    effective_dub_status: effDub.status,
    effective_dub_confidence: effDub.confidence,
  };
}

export const SECRET_INTEGRATION_KEYS = new Set([
  'plex_token',
  'plex_webhook_secret',
  'jellyfin_api_key',
  'jellyfin_webhook_secret',
  'emby_api_key',
  'emby_webhook_secret',
  'sonarr_api_key',
  'radarr_api_key',
  'ntfy_token',
  'discord_webhook_url',
  'telegram_bot_token',
  'email_webhook_url',
  'email_webhook_token',
  'llm_api_key',
  'prowlarr_api_key',
  'bazarr_api_key',
  'seerr_api_key',
  'qbittorrent_password',
]);

const URL_INTEGRATION_KEYS = new Set([
  'plex_url',
  'plex_client_base_url',
  'jellyfin_url',
  'jellyfin_client_base_url',
  'emby_url',
  'emby_client_base_url',
  'sonarr_url',
  'radarr_url',
  'ntfy_url',
  'discord_webhook_url',
  'email_webhook_url',
  'llm_base_url',
  'embedding_ollama_url',
  'prowlarr_url',
  'bazarr_url',
  'seerr_url',
  'qbittorrent_url',
]);

export async function getIntegrationSettings() {
  const rows = await db.all('SELECT key, value FROM integration_settings');
  const out = {};
  for (const r of rows) {
    out[r.key] = SECRET_INTEGRATION_KEYS.has(r.key) && r.value ? decryptSecret(r.value) : r.value;
  }
  return out;
}

export async function getIntegrationSettingsMasked() {
  const raw = await getIntegrationSettings();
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

export async function saveIntegrationSettings(patch) {
  await db.transaction(async (tx) => {
    for (const [k, v] of Object.entries(patch || {})) {
      if (v === undefined) continue;
      if (SECRET_INTEGRATION_KEYS.has(k) && v === '') continue;
      let cleanVal = v === null ? '' : String(v).trim();
      if (k === 'plex_token' && cleanVal) {
        cleanVal = cleanVal.replace(/^(?:X-)?Plex-Token\s*=\s*/i, '').trim();
      }
      if (URL_INTEGRATION_KEYS.has(k) && cleanVal) {
        cleanVal = validateOutboundUrl(cleanVal, k);
      }
      const storedVal =
        SECRET_INTEGRATION_KEYS.has(k) && cleanVal ? encryptSecret(cleanVal) : cleanVal;
      await tx.run(
        `INSERT INTO integration_settings (key, value, updated_at)
         VALUES (?, ?, datetime('now'))
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')`,
        k,
        storedVal
      );
    }
  });
  return getIntegrationSettingsMasked();
}

export async function addSyncLog(source, status, summary) {
  await db.run(
    `INSERT INTO sync_log (source, status, summary) VALUES (?, ?, ?)`,
    source,
    status,
    String(summary || '').slice(0, 500)
  );
  await db.run(
    `DELETE FROM sync_log WHERE id NOT IN (SELECT id FROM sync_log ORDER BY id DESC LIMIT 200)`
  );
}

export async function getSyncLogs(limit = 20) {
  return db.all(`SELECT * FROM sync_log ORDER BY id DESC LIMIT ?`, limit);
}

export async function createSyncRun({ userId = null, provider, serverId = '', triggerType = 'manual' }) {
  return db.insertReturningId(
    `INSERT INTO sync_runs (user_id, provider, server_id, trigger_type, status, started_at)
     VALUES (?, ?, ?, ?, 'running', ?)`,
    userId,
    provider,
    serverId,
    triggerType,
    new Date().toISOString()
  );
}

export async function finishSyncRun(runId, stats) {
  await db.run(
    `UPDATE sync_runs SET
      status = @status,
      finished_at = @finished_at,
      imported_count = @imported_count,
      updated_count = @updated_count,
      skipped_count = @skipped_count,
      duplicates_prevented = @duplicates_prevented,
      failed_count = @failed_count,
      summary = @summary,
      errors_json = @errors_json
    WHERE id = @id`,
    {
      id: runId,
      status: stats.status || 'ok',
      finished_at: new Date().toISOString(),
      imported_count: Number(stats.imported_count || 0),
      updated_count: Number(stats.updated_count || 0),
      skipped_count: Number(stats.skipped_count || 0),
      duplicates_prevented: Number(stats.duplicates_prevented || 0),
      failed_count: Number(stats.failed_count || 0),
      summary: String(stats.summary || '').slice(0, 500),
      errors_json: JSON.stringify(stats.errors || []),
    }
  );
}

export async function getSyncRunsForUser(userId, { provider = null, limit = 15 } = {}) {
  const rows = provider
    ? await db.all(
        `SELECT * FROM sync_runs WHERE user_id = ? AND provider = ? ORDER BY id DESC LIMIT ?`,
        userId,
        provider,
        limit
      )
    : await db.all(
        `SELECT * FROM sync_runs WHERE user_id = ? ORDER BY id DESC LIMIT ?`,
        userId,
        limit
      );
  return rows.map((r) => ({
    ...r,
    id: Number(r.id),
    errors: safeJsonParse(r.errors_json, []),
  }));
}

export async function getUserMediaServerLink(userId, provider) {
  const row = await db.get(
    `SELECT * FROM user_media_server_links WHERE user_id = ? AND provider = ?`,
    userId,
    provider
  );
  if (!row) return null;
  return {
    ...row,
    enabled: Boolean(row.enabled),
    auto_sync: Boolean(row.auto_sync),
    sync_progress: Boolean(row.sync_progress),
    last_stats: safeJsonParse(row.last_stats_json, {}),
  };
}

export async function getAllUserMediaServerLinks(userId) {
  const rows = await db.all(
    `SELECT * FROM user_media_server_links WHERE user_id = ? ORDER BY provider ASC`,
    userId
  );
  return rows.map((row) => ({
    ...row,
    enabled: Boolean(row.enabled),
    auto_sync: Boolean(row.auto_sync),
    sync_progress: Boolean(row.sync_progress),
    last_stats: safeJsonParse(row.last_stats_json, {}),
  }));
}

export async function upsertUserMediaServerLink(userId, provider, patch) {
  const existing = await getUserMediaServerLink(userId, provider);
  const merged = {
    user_id: userId,
    provider,
    server_id: patch.server_id ?? existing?.server_id ?? '',
    external_user_id: patch.external_user_id ?? existing?.external_user_id ?? '',
    external_username: patch.external_username ?? existing?.external_username ?? '',
    enabled: patch.enabled !== undefined ? (patch.enabled ? 1 : 0) : existing ? (existing.enabled ? 1 : 0) : 1,
    auto_sync: patch.auto_sync !== undefined ? (patch.auto_sync ? 1 : 0) : existing ? (existing.auto_sync ? 1 : 0) : 1,
    sync_progress:
      patch.sync_progress !== undefined ? (patch.sync_progress ? 1 : 0) : existing ? (existing.sync_progress ? 1 : 0) : 1,
    last_synced_at: patch.last_synced_at !== undefined ? patch.last_synced_at : existing?.last_synced_at ?? null,
    last_status: patch.last_status ?? existing?.last_status ?? 'idle',
    last_stats_json:
      patch.last_stats !== undefined
        ? JSON.stringify(patch.last_stats)
        : existing
        ? JSON.stringify(existing.last_stats || {})
        : '{}',
    last_error: patch.last_error !== undefined ? patch.last_error : existing?.last_error ?? null,
  };
  await db.run(
    `INSERT INTO user_media_server_links (
       user_id, provider, server_id, external_user_id, external_username,
       enabled, auto_sync, sync_progress, last_synced_at, last_status, last_stats_json, last_error, updated_at
     ) VALUES (
       @user_id, @provider, @server_id, @external_user_id, @external_username,
       @enabled, @auto_sync, @sync_progress, @last_synced_at, @last_status, @last_stats_json, @last_error, datetime('now')
     )
     ON CONFLICT(user_id, provider) DO UPDATE SET
       server_id = excluded.server_id,
       external_user_id = excluded.external_user_id,
       external_username = excluded.external_username,
       enabled = excluded.enabled,
       auto_sync = excluded.auto_sync,
       sync_progress = excluded.sync_progress,
       last_synced_at = excluded.last_synced_at,
       last_status = excluded.last_status,
       last_stats_json = excluded.last_stats_json,
       last_error = excluded.last_error,
       updated_at = datetime('now')`,
    merged
  );
  return getUserMediaServerLink(userId, provider);
}

export async function getOrCreateCalendarToken(userId) {
  const key = `calendar_token_u${userId}`;
  let token = await getAppConfig(key, null);
  if (!token) {
    token = crypto.randomBytes(20).toString('hex');
    await setAppConfig(key, token);
  }
  return token;
}

export async function findUserIdByCalendarToken(token) {
  if (!token || typeof token !== 'string' || token.length < 16) return null;
  const targetBuf = Buffer.from(token, 'utf-8');
  const rows = await db.all(`SELECT key, value FROM app_config WHERE key LIKE 'calendar_token_u%'`);
  for (const r of rows) {
    const valBuf = Buffer.from(String(r.value || ''), 'utf-8');
    if (valBuf.length === targetBuf.length && crypto.timingSafeEqual(valBuf, targetBuf)) {
      const id = Number(r.key.replace('calendar_token_u', ''));
      if (Number.isFinite(id)) return id;
    }
  }
  return null;
}

export async function getAllAnimeForUser(userId) {
  const rows = await db.all(
    'SELECT * FROM anime WHERE user_id = ? ORDER BY LOWER(title) ASC, id ASC',
    userId
  );
  return rows.map(hydrateAnimeRow);
}

export async function getAnimeByIdForUser(id, userId) {
  const row = await db.get('SELECT * FROM anime WHERE id = ? AND user_id = ?', id, userId);
  return hydrateAnimeRow(row);
}

export async function getCachedApi(cacheKey, maxAgeMs = 7 * 24 * 60 * 60 * 1000) {
  const row = await db.get('SELECT payload, fetched_at FROM api_cache WHERE cache_key = ?', cacheKey);
  if (!row) return null;
  const age = Date.now() - new Date(row.fetched_at).getTime();
  if (age > maxAgeMs) return null;
  return safeJsonParse(row.payload, null);
}

export async function setCachedApi(cacheKey, source, payload) {
  await db.run(
    `INSERT INTO api_cache (cache_key, source, payload, fetched_at)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(cache_key) DO UPDATE SET
       source = excluded.source,
       payload = excluded.payload,
       fetched_at = excluded.fetched_at`,
    cacheKey,
    source,
    JSON.stringify(payload),
    new Date().toISOString()
  );
}

export async function getEpisodeProgress(animeId) {
  return db.all(
    'SELECT * FROM episodes_progress WHERE anime_id = ? ORDER BY season_number ASC, episode_number ASC',
    animeId
  );
}

export async function getAllEpisodeRatingsForUser(userId) {
  return db.all(
    `SELECT ep.* FROM episodes_progress ep
     JOIN anime a ON a.id = ep.anime_id
     WHERE a.user_id = ? AND ep.rating IS NOT NULL
     ORDER BY ep.anime_id, ep.season_number, ep.episode_number`,
    userId
  );
}

export async function upsertEpisodeRating(userId, animeId, seasonNumber, episodeNumber, rating) {
  const isClearing = rating === null;
  await db.run(
    `INSERT INTO episodes_progress (anime_id, season_number, episode_number, watched, watched_at, rating, rated_at)
     VALUES (@anime_id, @season_number, @episode_number, @watched, @watched_at, @rating, @rated_at)
     ON CONFLICT(anime_id, season_number, episode_number) DO UPDATE SET
       watched = CASE WHEN excluded.watched = 1 THEN 1 ELSE episodes_progress.watched END,
       watched_at = COALESCE(episodes_progress.watched_at, excluded.watched_at),
       rating = excluded.rating,
       rated_at = excluded.rated_at`,
    {
      anime_id: animeId,
      season_number: seasonNumber,
      episode_number: episodeNumber,
      watched: isClearing ? 0 : 1,
      watched_at: isClearing ? null : new Date().toISOString(),
      rating,
      rated_at: isClearing ? null : new Date().toISOString(),
    }
  );
}

export async function syncWatchedEpisodesProgress(animeId, seasonNumber, watchedCount, provider = 'manual') {
  const count = Math.min(2000, Math.max(0, Math.floor(Number(watchedCount) || 0)));
  if (count <= 0) return;
  const season = Math.max(0, Math.floor(Number(seasonNumber) ?? 1));
  const now = new Date().toISOString();
  await db.transaction(async (tx) => {
    for (let ep = 1; ep <= count; ep += 1) {
      await tx.run(
        `INSERT INTO episodes_progress (anime_id, season_number, episode_number, watched, watched_at, completion_percent, last_provider)
         VALUES (?, ?, ?, 1, ?, 100, ?)
         ON CONFLICT(anime_id, season_number, episode_number) DO UPDATE SET
           watched = 1,
           watched_at = COALESCE(episodes_progress.watched_at, excluded.watched_at),
           completion_percent = CASE WHEN episodes_progress.completion_percent < 100 THEN 100 ELSE episodes_progress.completion_percent END,
           last_provider = COALESCE(excluded.last_provider, episodes_progress.last_provider)`,
        animeId,
        season,
        ep,
        now,
        provider
      );
    }
  });
}

export async function getAnimeSignalsForUser(userId, animeId = null) {
  if (animeId === null) {
    return db.all('SELECT * FROM anime_signals WHERE user_id = ? ORDER BY anime_id, id', userId);
  }
  return db.all(
    'SELECT * FROM anime_signals WHERE user_id = ? AND anime_id = ? ORDER BY id',
    userId,
    animeId
  );
}

export async function replaceAnimeSignals(userId, animeId, signals, source, { replaceAllSources = false } = {}) {
  await db.transaction(async (tx) => {
    const prevRows = await tx.all(
      'SELECT signal_key FROM anime_signals WHERE user_id = ? AND anime_id = ? AND dismissed = 1',
      userId,
      animeId
    );
    const previouslyDismissed = new Set(prevRows.map((r) => r.signal_key));

    if (replaceAllSources) {
      await tx.run('DELETE FROM anime_signals WHERE user_id = ? AND anime_id = ?', userId, animeId);
    } else {
      await tx.run(
        'DELETE FROM anime_signals WHERE user_id = ? AND anime_id = ? AND source = ?',
        userId,
        animeId,
        source
      );
    }

    for (const s of signals || []) {
      const cleanKey = String(s.signal_key || '').slice(0, 80);
      await tx.run(
        `INSERT INTO anime_signals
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
           dismissed = CASE WHEN anime_signals.dismissed > excluded.dismissed THEN anime_signals.dismissed ELSE excluded.dismissed END`,
        {
          user_id: userId,
          anime_id: animeId,
          signal_key: cleanKey,
          label: String(s.label || s.signal_key || '').slice(0, 120),
          kind: s.kind === 'dealbreaker' ? 'dealbreaker' : 'dim',
          direction: s.direction === -1 ? -1 : 1,
          strength: Number.isFinite(Number(s.strength)) ? Math.max(0.1, Math.min(2, Number(s.strength))) : 1,
          source_field: ['liked_summary', 'disliked_summary', 'personal_notes', 'wish_different', 'relationship_notes', 'story_notes', 'favorite_characters', 'favorite_moments'].includes(
            s.source_field
          )
            ? s.source_field
            : 'personal_notes',
          phrase: String(s.phrase || '').slice(0, 120),
          source,
          dismissed: previouslyDismissed.has(cleanKey) ? 1 : 0,
        }
      );
    }
  });
}

export async function getSignalCalibrationForUser(userId) {
  const rows = await db.all('SELECT * FROM signal_calibration WHERE user_id = ?', userId);
  const out = {};
  for (const r of rows) out[r.phrase_key] = r;
  return out;
}

export async function recordSignalSeen(userId, signalKey) {
  await db.run(
    `INSERT INTO signal_calibration (user_id, phrase_key, seen_count, weight)
     VALUES (?, ?, 1, 1)
     ON CONFLICT(user_id, phrase_key) DO UPDATE SET
       seen_count = signal_calibration.seen_count + 1,
       updated_at = datetime('now')`,
    userId,
    signalKey
  );
}

export async function recordSignalDismissed(userId, signalKey) {
  const existing = await db.get(
    'SELECT * FROM signal_calibration WHERE user_id = ? AND phrase_key = ?',
    userId,
    signalKey
  );
  if (!existing) {
    await db.run(
      `INSERT INTO signal_calibration (user_id, phrase_key, seen_count, dismissed_count, weight, updated_at)
       VALUES (?, ?, 1, 1, 0.7, datetime('now'))`,
      userId,
      signalKey
    );
  } else {
    const nextDismissed = Number(existing.dismissed_count || 0) + 1;
    const nextWeight = Math.max(0, Math.min(1.5, Number((1 - nextDismissed * 0.3).toFixed(4))));
    await db.run(
      `UPDATE signal_calibration
       SET dismissed_count = ?, weight = ?, updated_at = datetime('now')
       WHERE user_id = ? AND phrase_key = ?`,
      nextDismissed,
      nextWeight,
      userId,
      signalKey
    );
  }
  return db.get(
    'SELECT * FROM signal_calibration WHERE user_id = ? AND phrase_key = ?',
    userId,
    signalKey
  );
}

export async function resetSignalCalibrationForUser(userId, phraseKey = null) {
  if (phraseKey) {
    await db.run(
      'DELETE FROM signal_calibration WHERE user_id = ? AND phrase_key = ?',
      userId,
      phraseKey
    );
    await db.run(
      'UPDATE anime_signals SET dismissed = 0 WHERE user_id = ? AND signal_key = ?',
      userId,
      phraseKey
    );
  } else {
    await db.run('DELETE FROM signal_calibration WHERE user_id = ?', userId);
    await db.run('UPDATE anime_signals SET dismissed = 0 WHERE user_id = ?', userId);
  }
}

export async function recordRatingHistory(
  userId,
  animeId,
  { oldRating = null, newRating = null, oldTier = null, newTier = null, source = 'manual', reason = '' }
) {
  if (oldRating === newRating && oldTier === newTier) return null;
  return db.insertReturningId(
    `INSERT INTO rating_history (
       user_id, anime_id, old_rating, new_rating, old_tier, new_tier, source, reason, created_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    userId,
    animeId,
    oldRating !== null && oldRating !== undefined ? Number(oldRating) : null,
    newRating !== null && newRating !== undefined ? Number(newRating) : null,
    oldTier || null,
    newTier || null,
    String(source || 'manual').slice(0, 40),
    String(reason || '').slice(0, 300),
    new Date().toISOString()
  );
}

export async function getRatingHistoryForAnime(userId, animeId) {
  return db.all(
    `SELECT * FROM rating_history WHERE user_id = ? AND anime_id = ? ORDER BY id DESC LIMIT 50`,
    userId,
    animeId
  );
}

export async function listIntegrationInstances(serviceType = null) {
  const rows = serviceType
    ? await db.all(
        `SELECT * FROM integration_instances WHERE service_type = ? ORDER BY is_default DESC, id ASC`,
        serviceType
      )
    : await db.all(`SELECT * FROM integration_instances ORDER BY service_type ASC, is_default DESC, id ASC`);
  return rows.map((r) => {
    const decrypted = r.credentials_enc ? decryptSecret(r.credentials_enc) : '';
    return {
      id: Number(r.id),
      service_type: r.service_type,
      name: r.name,
      url: r.url,
      credentials_configured: Boolean(decrypted),
      credentials_hint: decrypted.length >= 4 ? `••••${decrypted.slice(-4)}` : '',
      config: safeJsonParse(r.config_json, {}),
      enabled: Boolean(r.enabled),
      is_default: Boolean(r.is_default),
      allow_insecure_tls: Boolean(r.allow_insecure_tls),
      server_version: r.server_version || '',
      last_latency_ms: r.last_latency_ms !== null && r.last_latency_ms !== undefined ? Number(r.last_latency_ms) : null,
      last_status: r.last_status || 'untested',
      last_error: r.last_error || null,
      last_checked_at: r.last_checked_at || null,
      updated_at: r.updated_at,
    };
  });
}

export async function getIntegrationInstanceWithSecret(instanceId) {
  const r = await db.get('SELECT * FROM integration_instances WHERE id = ?', instanceId);
  if (!r) return null;
  return {
    ...r,
    id: Number(r.id),
    secret: r.credentials_enc ? decryptSecret(r.credentials_enc) : '',
    config: safeJsonParse(r.config_json, {}),
    enabled: Boolean(r.enabled),
    is_default: Boolean(r.is_default),
    allow_insecure_tls: Boolean(r.allow_insecure_tls),
    server_version: r.server_version || '',
    last_latency_ms: r.last_latency_ms !== null && r.last_latency_ms !== undefined ? Number(r.last_latency_ms) : null,
  };
}

export async function saveIntegrationInstance(payload) {
  const allowedServices = ['plex', 'jellyfin', 'emby', 'sonarr', 'radarr', 'prowlarr', 'bazarr', 'seerr', 'qbittorrent'];
  const serviceType = String(payload?.service_type || '').toLowerCase();
  if (!allowedServices.includes(serviceType)) {
    throw new Error(`Invalid service_type. Allowed: ${allowedServices.join(', ')}`);
  }
  const name = String(payload?.name || `${serviceType} server`).trim().slice(0, 80);
  const url = validateOutboundUrl(payload?.url, `${serviceType}_url`);
  if (!url) throw new Error('Instance URL is required.');
  const configJson = JSON.stringify(payload?.config && typeof payload.config === 'object' ? payload.config : {});
  const enabled = payload?.enabled !== undefined ? (payload.enabled ? 1 : 0) : 1;
  const isDefault = payload?.is_default ? 1 : 0;
  const allowInsecureTls = payload?.allow_insecure_tls ? 1 : 0;

  return db.transaction(async (tx) => {
    if (isDefault) {
      await tx.run('UPDATE integration_instances SET is_default = 0 WHERE service_type = ?', serviceType);
    }
    if (payload?.id) {
      const existing = await tx.get('SELECT * FROM integration_instances WHERE id = ?', Number(payload.id));
      if (!existing) throw new Error('Integration instance not found.');
      const nextCred =
        payload.secret && String(payload.secret).trim()
          ? encryptSecret(String(payload.secret).trim())
          : existing.credentials_enc;
      await tx.run(
        `UPDATE integration_instances
         SET name = ?, url = ?, credentials_enc = ?, config_json = ?, enabled = ?, is_default = ?, allow_insecure_tls = ?, updated_at = datetime('now')
         WHERE id = ?`,
        name,
        url,
        nextCred,
        configJson,
        enabled,
        isDefault,
        allowInsecureTls,
        Number(payload.id)
      );
      return Number(payload.id);
    }
    const enc = payload?.secret ? encryptSecret(String(payload.secret).trim()) : '';
    return tx.insertReturningId(
      `INSERT INTO integration_instances (service_type, name, url, credentials_enc, config_json, enabled, is_default, allow_insecure_tls)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      serviceType,
      name,
      url,
      enc,
      configJson,
      enabled,
      isDefault,
      allowInsecureTls
    );
  });
}

export async function deleteIntegrationInstance(instanceId) {
  const res = await db.run('DELETE FROM integration_instances WHERE id = ?', Number(instanceId));
  return res.changes > 0;
}

export default db;
