import db from '../db.js';

function hydrateSession(row) {
  if (!row) return null;
  return {
    id: Number(row.id),
    user_id: Number(row.user_id),
    anime_id: Number(row.anime_id),
    session_number: Number(row.session_number),
    is_rewatch: Number(row.session_number) > 1,
    status: row.status,
    started_at: row.started_at,
    completed_at: row.completed_at,
    rating: row.rating !== null && row.rating !== undefined ? Number(row.rating) : null,
    notes: row.notes || '',
    episodes_watched: Number(row.episodes_watched || 0),
    source: row.source || 'manual',
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

/**
 * Ensures Session #1 exists for an anime when viewing begins or completes,
 * preserving original timestamps without overwriting an existing first-watch session.
 */
export async function ensureInitialWatchSession(userId, anime, { source = 'manual', startedAt = null, completedAt = null } = {}) {
  const existing = await db.get(
    `SELECT * FROM watch_sessions WHERE user_id = ? AND anime_id = ? AND session_number = 1`,
    userId,
    anime.id
  );
  if (existing) return hydrateSession(existing);

  const status =
    anime.watch_status === 'completed'
      ? 'completed'
      : anime.watch_status === 'dropped'
      ? 'dropped'
      : 'watching';
  const start = startedAt || anime.date_added || new Date().toISOString();
  const comp = status === 'completed' ? completedAt || anime.date_completed || new Date().toISOString() : null;

  const id = await db.insertReturningId(
    `INSERT INTO watch_sessions (
       user_id, anime_id, session_number, status, started_at, completed_at,
       rating, notes, episodes_watched, source
     ) VALUES (?, ?, 1, ?, ?, ?, ?, '', ?, ?)`,
    userId,
    anime.id,
    status,
    start,
    comp,
    anime.personal_rating ?? null,
    Number(anime.episodes_watched || 0),
    source
  );
  const created = await db.get('SELECT * FROM watch_sessions WHERE id = ?', id);
  return hydrateSession(created);
}

export async function getWatchSessionsForAnime(userId, animeId) {
  const rows = await db.all(
    `SELECT * FROM watch_sessions
     WHERE user_id = ? AND anime_id = ?
     ORDER BY session_number ASC`,
    userId,
    animeId
  );
  return rows.map(hydrateSession);
}

export async function getAllWatchSessionsForUser(userId) {
  const rows = await db.all(
    `SELECT * FROM watch_sessions
     WHERE user_id = ?
     ORDER BY anime_id ASC, session_number ASC`,
    userId
  );
  return rows.map(hydrateSession);
}

export async function recomputeAnimeRewatchCount(userId, animeId) {
  const sessions = await getWatchSessionsForAnime(userId, animeId);
  const rewatchCount = sessions.filter((s) => s.session_number > 1).length;
  await db.run(
    `UPDATE anime SET rewatch_count = ?, updated_at = datetime('now') WHERE id = ? AND user_id = ?`,
    rewatchCount,
    animeId,
    userId
  );
  return rewatchCount;
}

/**
 * Starts a brand-new rewatch session (session_number = max + 1),
 * guaranteeing that previous viewing sessions are NEVER overwritten.
 */
export async function startRewatchSession(
  userId,
  anime,
  { startedAt = null, completedAt = null, rating = null, notes = '', episodesWatched = 0, status = 'watching', source = 'manual' } = {}
) {
  return db.transaction(async (tx) => {
    // Guarantee Session 1 exists before creating Session 2+
    const first = await tx.get(
      `SELECT * FROM watch_sessions WHERE user_id = ? AND anime_id = ? AND session_number = 1`,
      userId,
      anime.id
    );
    if (!first) {
      await tx.run(
        `INSERT INTO watch_sessions (
           user_id, anime_id, session_number, status, started_at, completed_at,
           rating, notes, episodes_watched, source
         ) VALUES (?, ?, 1, ?, ?, ?, ?, '', ?, 'manual')`,
        userId,
        anime.id,
        anime.watch_status === 'completed' ? 'completed' : anime.watch_status || 'completed',
        anime.date_added || anime.created_at || new Date().toISOString(),
        anime.date_completed || (anime.watch_status === 'completed' ? anime.updated_at || new Date().toISOString() : null),
        anime.personal_rating ?? null,
        Number(anime.episodes_watched || anime.episodes_total || 0)
      );
    }

    const maxRow = await tx.get(
      `SELECT COALESCE(MAX(session_number), 1) AS max_num FROM watch_sessions WHERE user_id = ? AND anime_id = ?`,
      userId,
      anime.id
    );
    const nextNum = Number(maxRow?.max_num || 1) + 1;
    const cleanStatus = ['watching', 'completed', 'dropped', 'paused'].includes(status) ? status : 'watching';
    const start = startedAt || new Date().toISOString();
    const comp = cleanStatus === 'completed' ? completedAt || new Date().toISOString() : completedAt || null;
    const epWatched =
      cleanStatus === 'completed' && anime.episodes_total && !episodesWatched
        ? Number(anime.episodes_total)
        : Math.max(0, Number(episodesWatched || 0));

    const id = await tx.insertReturningId(
      `INSERT INTO watch_sessions (
         user_id, anime_id, session_number, status, started_at, completed_at,
         rating, notes, episodes_watched, source
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      userId,
      anime.id,
      nextNum,
      cleanStatus,
      start,
      comp,
      rating !== null && rating !== undefined && rating !== '' ? Number(rating) : null,
      String(notes || ''),
      epWatched,
      source
    );

    const rewatchCount = nextNum - 1;
    await tx.run(
      `UPDATE anime SET rewatch_count = ?, updated_at = datetime('now') WHERE id = ? AND user_id = ?`,
      rewatchCount,
      anime.id,
      userId
    );

    const created = await tx.get('SELECT * FROM watch_sessions WHERE id = ?', id);
    return hydrateSession(created);
  });
}

export async function updateWatchSession(userId, animeId, sessionId, patch) {
  const existing = await db.get(
    `SELECT * FROM watch_sessions WHERE id = ? AND user_id = ? AND anime_id = ?`,
    sessionId,
    userId,
    animeId
  );
  if (!existing) return null;

  const status =
    patch.status && ['watching', 'completed', 'dropped', 'paused'].includes(patch.status)
      ? patch.status
      : existing.status;
  const startedAt = patch.started_at !== undefined ? patch.started_at || null : existing.started_at;
  let completedAt = patch.completed_at !== undefined ? patch.completed_at || null : existing.completed_at;
  if (status === 'completed' && !completedAt) completedAt = new Date().toISOString();

  const rating =
    patch.rating !== undefined
      ? patch.rating === null || patch.rating === ''
        ? null
        : Number(patch.rating)
      : existing.rating;
  const notes = patch.notes !== undefined ? String(patch.notes) : existing.notes;
  const episodesWatched =
    patch.episodes_watched !== undefined
      ? Math.max(0, Number(patch.episodes_watched) || 0)
      : existing.episodes_watched;

  await db.run(
    `UPDATE watch_sessions SET
       status = @status,
       started_at = @started_at,
       completed_at = @completed_at,
       rating = @rating,
       notes = @notes,
       episodes_watched = @episodes_watched,
       updated_at = datetime('now')
     WHERE id = @id AND user_id = @user_id`,
    {
      id: sessionId,
      user_id: userId,
      status,
      started_at: startedAt,
      completed_at: completedAt,
      rating,
      notes,
      episodes_watched: episodesWatched,
    }
  );

  await recomputeAnimeRewatchCount(userId, animeId);
  const updated = await db.get('SELECT * FROM watch_sessions WHERE id = ?', sessionId);
  return hydrateSession(updated);
}

export async function deleteWatchSession(userId, animeId, sessionId) {
  const existing = await db.get(
    `SELECT * FROM watch_sessions WHERE id = ? AND user_id = ? AND anime_id = ?`,
    sessionId,
    userId,
    animeId
  );
  if (!existing) return { deleted: false, reason: 'not_found' };
  if (Number(existing.session_number) === 1) {
    return { deleted: false, reason: 'cannot_delete_first_watch' };
  }
  await db.run('DELETE FROM watch_sessions WHERE id = ? AND user_id = ?', sessionId, userId);
  await recomputeAnimeRewatchCount(userId, animeId);
  return { deleted: true };
}

/**
 * Determines which viewing session an incoming Plex/Jellyfin watch event belongs to.
 * - If an active rewatch session (session_number > 1, status = 'watching') exists, attach to it.
 * - If the episode was already completed in the latest session AND the incoming watch timestamp
 *   is significantly newer (>12h later) or play_count increased, create a new rewatch session
 *   instead of overwriting the original session!
 * - Otherwise attach to the active/current session.
 */
export async function resolveSessionForMediaEvent(
  userId,
  anime,
  { mediaId, seasonNumber, episodeNumber, provider, serverId, completed, watchedAtIso, playCount = 1 }
) {
  const sessions = await getWatchSessionsForAnime(userId, anime.id);
  const activeRewatch = sessions.find((s) => s.session_number > 1 && s.status === 'watching');
  if (activeRewatch) return activeRewatch;

  const latest = sessions[sessions.length - 1] || (await ensureInitialWatchSession(userId, anime, { source: provider }));

  // Check if this exact (media, season, episode) already exists in the latest session
  const prevHistory = await db.get(
    `SELECT * FROM watch_history
     WHERE user_id = ? AND media_id = ? AND season_number = ? AND episode_number = ?
       AND session_number = ? AND provider = ? AND server_id = ?`,
    userId,
    mediaId,
    seasonNumber,
    episodeNumber,
    latest.session_number,
    provider,
    serverId
  );

  if (prevHistory && Number(prevHistory.completed) === 1 && completed) {
    const prevPlayCount = Number(prevHistory.play_count || 1);
    const prevTs = prevHistory.last_watched_at ? Date.parse(prevHistory.last_watched_at) : 0;
    const incomingTs = watchedAtIso ? Date.parse(watchedAtIso) : 0;
    const isGenuineRewatch =
      (playCount > prevPlayCount) ||
      (incomingTs > 0 && prevTs > 0 && incomingTs - prevTs > 12 * 60 * 60 * 1000 && latest.status === 'completed');

    if (isGenuineRewatch) {
      return startRewatchSession(userId, anime, {
        startedAt: watchedAtIso || new Date().toISOString(),
        status: 'watching',
        episodesWatched: 1,
        source: provider,
      });
    }
  }

  return latest;
}
