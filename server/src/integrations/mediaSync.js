import db from '../db.js';
import {
  buildCanonicalMediaId,
  resolveOrCreateCanonicalIdentity,
  resolveCanonicalIdentityReadOnly,
  mapExternalToCanonicalEpisode,
} from '../mapping/canonical.js';
import {
  resolveSessionForMediaEvent,
  getWatchSessionsForAnime,
} from '../rewatches/sessions.js';

/**
 * Strictly idempotent transactional upsert for a single episode watch/progress event.
 * Keyed by canonical `(user_id, media_id, season_number, episode_number, session_number, provider, server_id)`.
 *
 * Guarantees:
 * - When `dryRun === true`, executes a STRICTLY READ-ONLY path with ZERO database mutations.
 * - Repeated syncs and repeated webhooks NEVER create duplicate watch_history rows.
 * - Historical first_watched_at is ALWAYS preserved.
 * - Rewatch sessions NEVER overwrite previous viewing sessions.
 * - Existing per-episode 1-10 ratings in episodes_progress are NEVER overwritten.
 */
export async function upsertCanonicalWatchEvent({
  userId,
  anime,
  provider,
  serverId = '',
  libraryId = '',
  externalItemId = null,
  externalSeason = 1,
  externalEpisode = 1,
  episodeTitle = '',
  completed = false,
  playbackPositionSec = 0,
  durationSec = 0,
  watchedAt = null,
  playCount = 1,
  dryRun = false,
}) {
  const { canonical } = dryRun
    ? await resolveCanonicalIdentityReadOnly(anime, { userId })
    : await resolveOrCreateCanonicalIdentity(anime, { userId });

  const mapped = await mapExternalToCanonicalEpisode(
    canonical?.id || null,
    provider,
    externalSeason,
    externalEpisode,
    { userId, animeId: anime.id, canonicalOverride: canonical }
  );

  const seasonNumber = Math.max(0, Number(mapped.canonical_season ?? externalSeason ?? 1));
  const episodeNumber = Math.max(1, Number(mapped.canonical_episode ?? externalEpisode ?? 1));
  const mediaId = buildCanonicalMediaId({ ...anime, canonical_id: canonical?.id || anime.canonical_id });

  const dur = Math.max(0, Math.round(Number(durationSec) || 0));
  const pos = Math.max(0, Math.round(Number(playbackPositionSec) || 0));
  const rawPct = dur > 0 ? Math.min(100, Number(((pos / dur) * 100).toFixed(1))) : completed ? 100 : 0;
  const isCompleted = Boolean(completed || rawPct >= 90);
  const progressPct = isCompleted ? 100 : rawPct;
  const watchedIso = watchedAt ? new Date(watchedAt).toISOString() : new Date().toISOString();
  const safePlayCount = Math.max(isCompleted ? 1 : 0, Number(playCount) || (isCompleted ? 1 : 0));

  if (dryRun) {
    const existingDry = await db.get(
      `SELECT * FROM watch_history
       WHERE user_id = ? AND media_id = ? AND season_number = ? AND episode_number = ?
         AND provider = ? AND server_id = ?
       ORDER BY session_number DESC LIMIT 1`,
      userId,
      mediaId,
      seasonNumber,
      episodeNumber,
      provider,
      serverId
    );
    let action = 'would_import';
    if (existingDry) {
      const sameCompleted = Boolean(existingDry.completed) === isCompleted;
      const sameProgress = Math.abs(Number(existingDry.progress_pct || 0) - progressPct) < 1;
      const samePlayCount = Number(existingDry.play_count || 0) >= safePlayCount;
      action = sameCompleted && sameProgress && samePlayCount ? 'duplicate_prevented' : 'would_update';
    }
    return {
      action,
      dryRun: true,
      mediaId,
      animeId: anime.id,
      animeTitle: anime.title,
      seasonNumber,
      episodeNumber,
      completed: isCompleted,
      progressPct,
    };
  }

  return db.transaction(async (tx) => {
    const session = await resolveSessionForMediaEvent(userId, anime, {
      mediaId,
      seasonNumber,
      episodeNumber,
      provider,
      serverId,
      completed: isCompleted,
      watchedAtIso: watchedIso,
      playCount: safePlayCount,
    });

    const existing = await tx.get(
      `SELECT * FROM watch_history
       WHERE user_id = ? AND media_id = ? AND season_number = ? AND episode_number = ?
         AND session_number = ? AND provider = ? AND server_id = ?`,
      userId,
      mediaId,
      seasonNumber,
      episodeNumber,
      session.session_number,
      provider,
      serverId
    );

    let action = 'imported';
    if (existing) {
      const sameCompleted = Boolean(existing.completed) === isCompleted;
      const sameProgress = Math.abs(Number(existing.progress_pct || 0) - progressPct) < 1;
      const samePlayCount = Number(existing.play_count || 0) >= safePlayCount;
      const prevTs = existing.last_watched_at ? Date.parse(existing.last_watched_at) : 0;
      const nextTs = Date.parse(watchedIso);

      // Stale event protection: ignore older out-of-order progress events that would regress newer state
      if (prevTs > 0 && nextTs > 0 && nextTs < prevTs - 5000 && !isCompleted) {
        return {
          action: 'stale_ignored',
          mediaId,
          seasonNumber,
          episodeNumber,
          sessionNumber: session.session_number,
          completed: Boolean(existing.completed),
        };
      }

      const isNoopDuplicate = sameCompleted && sameProgress && samePlayCount && (!nextTs || nextTs <= prevTs + 1000);

      if (isNoopDuplicate) {
        return {
          action: 'duplicate_prevented',
          mediaId,
          seasonNumber,
          episodeNumber,
          sessionNumber: session.session_number,
          completed: isCompleted,
        };
      }
      action = 'updated';
    }

    // Strict transactional upsert with DB-level UNIQUE constraint protection
    await tx.run(
      `INSERT INTO watch_history (
         user_id, anime_id, session_id, session_number, media_id,
         season_number, episode_number, provider, server_id, library_id,
         external_item_id, completed, playback_position_sec, duration_sec,
         progress_pct, play_count, first_watched_at, last_watched_at, updated_at
       ) VALUES (
         @user_id, @anime_id, @session_id, @session_number, @media_id,
         @season_number, @episode_number, @provider, @server_id, @library_id,
         @external_item_id, @completed, @playback_position_sec, @duration_sec,
         @progress_pct, @play_count, @first_watched_at, @last_watched_at, datetime('now')
       )
       ON CONFLICT(user_id, media_id, season_number, episode_number, session_number, provider, server_id)
       DO UPDATE SET
         library_id = CASE WHEN excluded.library_id != '' THEN excluded.library_id ELSE watch_history.library_id END,
         external_item_id = COALESCE(excluded.external_item_id, watch_history.external_item_id),
         completed = CASE WHEN watch_history.completed = 1 OR excluded.completed = 1 THEN 1 ELSE 0 END,
         playback_position_sec = CASE
           WHEN excluded.completed = 1 THEN COALESCE(NULLIF(excluded.duration_sec, 0), watch_history.playback_position_sec)
           WHEN excluded.playback_position_sec > watch_history.playback_position_sec THEN excluded.playback_position_sec
           ELSE watch_history.playback_position_sec
         END,
         duration_sec = CASE WHEN excluded.duration_sec > 0 THEN excluded.duration_sec ELSE watch_history.duration_sec END,
         progress_pct = CASE
           WHEN watch_history.completed = 1 OR excluded.completed = 1 THEN 100
           WHEN excluded.progress_pct > watch_history.progress_pct THEN excluded.progress_pct
           ELSE watch_history.progress_pct
         END,
         play_count = CASE
           WHEN excluded.play_count > watch_history.play_count THEN excluded.play_count
           ELSE watch_history.play_count
         END,
         first_watched_at = COALESCE(watch_history.first_watched_at, excluded.first_watched_at),
         last_watched_at = CASE
           WHEN excluded.last_watched_at > watch_history.last_watched_at THEN excluded.last_watched_at
           ELSE watch_history.last_watched_at
         END,
         updated_at = datetime('now')`,
      {
        user_id: userId,
        anime_id: anime.id,
        session_id: session.id,
        session_number: session.session_number,
        media_id: mediaId,
        season_number: seasonNumber,
        episode_number: episodeNumber,
        provider,
        server_id: serverId,
        library_id: libraryId,
        external_item_id: externalItemId ? String(externalItemId) : null,
        completed: isCompleted ? 1 : 0,
        playback_position_sec: pos,
        duration_sec: dur,
        progress_pct: progressPct,
        play_count: safePlayCount,
        first_watched_at: watchedIso,
        last_watched_at: watchedIso,
      }
    );

    // Sync into episodes_progress without ever overwriting user 1-10 ratings or original watched_at
    await tx.run(
      `INSERT INTO episodes_progress (
         anime_id, season_number, episode_number, episode_title, watched, watched_at,
         playback_position_sec, duration_sec, completion_percent, last_provider
       ) VALUES (
         @anime_id, @season_number, @episode_number, @episode_title, @watched, @watched_at,
         @playback_position_sec, @duration_sec, @completion_percent, @last_provider
       )
       ON CONFLICT(anime_id, season_number, episode_number) DO UPDATE SET
         episode_title = CASE WHEN episodes_progress.episode_title = '' AND excluded.episode_title != '' THEN excluded.episode_title ELSE episodes_progress.episode_title END,
         watched = CASE WHEN episodes_progress.watched = 1 OR excluded.watched = 1 THEN 1 ELSE 0 END,
         watched_at = COALESCE(episodes_progress.watched_at, excluded.watched_at),
         playback_position_sec = CASE WHEN excluded.playback_position_sec > 0 THEN excluded.playback_position_sec ELSE episodes_progress.playback_position_sec END,
         duration_sec = CASE WHEN excluded.duration_sec > 0 THEN excluded.duration_sec ELSE episodes_progress.duration_sec END,
         completion_percent = CASE
           WHEN episodes_progress.watched = 1 OR excluded.watched = 1 THEN 100
           WHEN excluded.completion_percent > episodes_progress.completion_percent THEN excluded.completion_percent
           ELSE episodes_progress.completion_percent
         END,
         last_provider = COALESCE(excluded.last_provider, episodes_progress.last_provider)`,
      {
        anime_id: anime.id,
        season_number: seasonNumber,
        episode_number: episodeNumber,
        episode_title: String(episodeTitle || '').slice(0, 200),
        watched: isCompleted ? 1 : 0,
        watched_at: isCompleted ? watchedIso : null,
        playback_position_sec: pos,
        duration_sec: dur,
        completion_percent: progressPct,
        last_provider: provider,
      }
    );

    // Update session episode progress counter cleanly (SQLite + PostgreSQL safe CAST)
    const sessCountRow = await tx.get(
      `SELECT COUNT(DISTINCT (CAST(season_number AS TEXT) || ':' || CAST(episode_number AS TEXT))) AS c
       FROM watch_history
       WHERE user_id = ? AND anime_id = ? AND session_number = ? AND completed = 1 AND season_number > 0`,
      userId,
      anime.id,
      session.session_number
    );
    const totalEps = Number(anime.episodes_total || 0);
    const rawSessWatched = Number(sessCountRow?.c || 0);
    const sessWatched = totalEps > 0 ? Math.min(totalEps, rawSessWatched) : rawSessWatched;
    const nextSessStatus =
      totalEps > 0 && sessWatched >= totalEps ? 'completed' : session.status === 'completed' ? 'completed' : 'watching';
    await tx.run(
      `UPDATE watch_sessions SET
         episodes_watched = CASE WHEN ? > episodes_watched THEN ? ELSE episodes_watched END,
         status = ?,
         completed_at = CASE WHEN ? = 'completed' THEN COALESCE(completed_at, ?) ELSE completed_at END,
         updated_at = datetime('now')
       WHERE id = ?`,
      sessWatched,
      sessWatched,
      nextSessStatus,
      nextSessStatus,
      watchedIso,
      session.id
    );

    return {
      action,
      mediaId,
      seasonNumber,
      episodeNumber,
      sessionNumber: session.session_number,
      completed: isCompleted,
    };
  });
}

/**
 * Recomputes an anime row's aggregate watched count & watch_status from episodes_progress + watch_history
 * without ever overriding 'dropped' / 'on_hold' / manual_status_lock or exceeding known episode totals.
 */
export async function reconcileAnimeProgressFromHistory(userId, animeId) {
  const anime = await db.get('SELECT * FROM anime WHERE id = ? AND user_id = ?', animeId, userId);
  if (!anime) return null;

  const epRow = await db.get(
    `SELECT COUNT(*) AS c FROM episodes_progress
     WHERE anime_id = ? AND watched = 1 AND season_number > 0`,
    animeId
  );
  const completedCount = Number(epRow?.c || 0);
  const total = Number(
    anime.episodes_total ||
      anime.plex_total_episodes ||
      anime.jellyfin_total_episodes ||
      anime.emby_total_episodes ||
      0
  );
  const rawWatched = Math.max(Number(anime.episodes_watched || 0), completedCount);
  const nextWatched = total > 0 ? Math.min(total, rawWatched) : rawWatched;

  let nextStatus = anime.watch_status;
  const statusLocked =
    nextStatus === 'dropped' ||
    nextStatus === 'on_hold' ||
    Boolean(anime.manual_status_lock);

  if (!statusLocked) {
    if (total > 0 && nextWatched >= total) {
      nextStatus = 'completed';
    } else if (nextWatched > 0 && nextStatus === 'wishlist') {
      nextStatus = 'watching';
    }
  }

  const sessions = await getWatchSessionsForAnime(userId, animeId);
  const rewatchCount = Math.max(
    Number(anime.rewatch_count || 0),
    sessions.filter((s) => s.session_number > 1).length
  );

  await db.run(
    `UPDATE anime SET
       episodes_watched = ?,
       watch_status = ?,
       rewatch_count = ?,
       date_completed = CASE WHEN ? = 'completed' THEN COALESCE(date_completed, datetime('now')) ELSE date_completed END,
       updated_at = datetime('now')
     WHERE id = ? AND user_id = ?`,
    nextWatched,
    nextStatus,
    rewatchCount,
    nextStatus,
    animeId,
    userId
  );

  return { episodes_watched: nextWatched, watch_status: nextStatus, rewatch_count: rewatchCount };
}

export async function getWatchHistoryForAnime(userId, animeId) {
  return db.all(
    `SELECT * FROM watch_history
     WHERE user_id = ? AND anime_id = ?
     ORDER BY session_number ASC, season_number ASC, episode_number ASC, last_watched_at DESC`,
    userId,
    animeId
  );
}
