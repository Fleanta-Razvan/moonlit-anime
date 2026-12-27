import db, { getAllAnimeForUser, addSyncLog } from './db.js';
import { queryAniList, fetchSeasonalChart } from './anilist.js';
import { sendNotification } from './integrations/notifications.js';
import { computeAcquisitionState, getArrDownloadQueue } from './integrations/arr.js';

const AIRING_BATCH_QUERY = `
query ($ids: [Int]) {
  Page(page: 1, perPage: 50) {
    media(id_in: $ids, type: ANIME) {
      id
      status
      episodes
      nextAiringEpisode {
        airingAt
        episode
        timeUntilAiring
      }
    }
  }
}
`;

export async function refreshAiringSchedule(userId) {
  const all = await getAllAnimeForUser(userId);
  const tracked = all.filter(
    (a) =>
      a.anilist_id &&
      (a.airing_status === 'RELEASING' ||
        a.airing_status === 'NOT_YET_RELEASED' ||
        a.watch_status === 'watching' ||
        a.watch_status === 'wishlist')
  );
  if (tracked.length === 0) return { checked: 0, newlyAiring: 0, upcoming: 0 };

  const allIds = [...new Set(tracked.map((a) => Number(a.anilist_id)))];
  const mediaList = [];
  for (let offset = 0; offset < allIds.length; offset += 50) {
    const batchIds = allIds.slice(offset, offset + 50);
    const data = await queryAniList(AIRING_BATCH_QUERY, { ids: batchIds });
    mediaList.push(...(data?.Page?.media || []));
  }

  const byAniListId = new Map(mediaList.map((m) => [m.id, m]));
  let newlyAiring = 0;
  let upcoming = 0;

  for (const anime of tracked) {
    const m = byAniListId.get(Number(anime.anilist_id));
    if (!m) continue;

    const prevStatus = anime.airing_status;
    const nextStatus = m.status || prevStatus;
    const nextAirAt = m.nextAiringEpisode?.airingAt
      ? new Date(m.nextAiringEpisode.airingAt * 1000).toISOString()
      : null;
    const nextEp = m.nextAiringEpisode?.episode || null;
    if (nextAirAt) upcoming += 1;

    const becameReleasing = prevStatus === 'NOT_YET_RELEASED' && nextStatus === 'RELEASING';
    if (becameReleasing) {
      newlyAiring += 1;
      sendNotification({
        eventType: 'sequel_airing',
        title: `Now Airing: ${anime.title}`,
        body: `Your tracked anime ${anime.title} just started airing${nextEp ? ` (Episode ${nextEp})` : ''}!`,
        imageUrl: anime.poster_url || '',
      }).catch(() => {});
    }

    await db.run(
      `UPDATE anime SET
        airing_status = @airing_status,
        episodes_total = COALESCE(@episodes_total, episodes_total),
        next_airing_at = @next_airing_at,
        next_airing_episode = @next_airing_episode,
        airing_banner_dismissed = CASE WHEN @reset_banner = 1 THEN 0 ELSE airing_banner_dismissed END,
        updated_at = datetime('now')
      WHERE id = @id`,
      {
        id: anime.id,
        airing_status: nextStatus,
        episodes_total: m.episodes || null,
        next_airing_at: nextAirAt,
        next_airing_episode: nextEp,
        reset_banner: becameReleasing ? 1 : 0,
      }
    );
  }

  await addSyncLog(
    'airing',
    'ok',
    `Checked ${tracked.length} shows · ${upcoming} upcoming episodes · ${newlyAiring} newly airing`
  );
  return { checked: tracked.length, newlyAiring, upcoming };
}

export async function getUpcomingCalendar(userId) {
  const rows = await db.all(
    `SELECT id, title, poster_url, format, watch_status, airing_status,
            episodes_watched, episodes_total, next_airing_at, next_airing_episode,
            plex_available, jellyfin_available, arr_status, sonarr_series_id,
            sonarr_monitored, sonarr_episode_file_count, sonarr_episode_count,
            airing_banner_dismissed
     FROM anime
     WHERE user_id = ?
       AND (next_airing_at IS NOT NULL OR airing_status IN ('RELEASING', 'NOT_YET_RELEASED'))
     ORDER BY
       CASE WHEN next_airing_at IS NULL THEN 1 ELSE 0 END,
       next_airing_at ASC`,
    userId
  );

  const queue = await getArrDownloadQueue(userId).catch(() => ({ items: [] }));
  const downloadingIds = new Set(
    (queue.items || [])
      .filter((q) => q.animeId && (q.status === 'downloading' || q.status === 'queued'))
      .map((q) => q.animeId)
  );

  return rows.map((r) => {
    const id = Number(r.id);
    const isDownloading = downloadingIds.has(id) || r.arr_status === 'DOWNLOADING';
    const acquisition_state = computeAcquisitionState({
      monitored: Boolean(r.sonarr_monitored || r.arr_status === 'MONITORED' || r.arr_status === 'REQUESTED'),
      episodeCount: Number(r.sonarr_episode_count || r.episodes_total || 0),
      episodeFileCount: Number(r.sonarr_episode_file_count || 0),
      isDownloading,
      plexAvailable: Boolean(r.plex_available),
      jellyfinAvailable: Boolean(r.jellyfin_available),
    });
    return {
      ...r,
      id,
      plex_available: Boolean(r.plex_available),
      jellyfin_available: Boolean(r.jellyfin_available),
      sonarr_monitored: Boolean(r.sonarr_monitored),
      airing_banner_dismissed: Boolean(r.airing_banner_dismissed),
      acquisition_state,
    };
  });
}

/**
 * Seasonal chart enriched with the user's library status, Sonarr monitoring state,
 * live download state, and Plex/Jellyfin local availability.
 */
export async function getSeasonalChartWithStatus(userId, { season, year, forceRefresh = false } = {}) {
  const [chart, userAnime, queue] = await Promise.all([
    fetchSeasonalChart({ season, year, perPage: 40, forceRefresh }),
    getAllAnimeForUser(userId),
    getArrDownloadQueue(userId).catch(() => ({ items: [] })),
  ]);

  const byAniList = new Map();
  const byTitle = new Map();
  for (const a of userAnime) {
    if (a.anilist_id) byAniList.set(Number(a.anilist_id), a);
    byTitle.set(String(a.title || '').toLowerCase(), a);
  }
  const downloadingIds = new Set(
    (queue.items || [])
      .filter((q) => q.animeId && (q.status === 'downloading' || q.status === 'queued'))
      .map((q) => q.animeId)
  );

  const enriched = chart.items.map((item) => {
    const tracked =
      byAniList.get(Number(item.anilist_id)) || byTitle.get(String(item.title || '').toLowerCase()) || null;
    const isDownloading = tracked ? downloadingIds.has(tracked.id) || tracked.arr_status === 'DOWNLOADING' : false;
    const acquisition_state = tracked
      ? computeAcquisitionState({
          monitored: Boolean(
            tracked.sonarr_monitored ||
              tracked.arr_status === 'MONITORED' ||
              tracked.arr_status === 'REQUESTED'
          ),
          episodeCount: Number(tracked.sonarr_episode_count || item.episodes_total || 0),
          episodeFileCount: Number(tracked.sonarr_episode_file_count || 0),
          isDownloading,
          plexAvailable: tracked.plex_available,
          jellyfinAvailable: tracked.jellyfin_available,
        })
      : 'not_monitored';

    return {
      ...item,
      in_library: Boolean(tracked),
      anime_id: tracked?.id || null,
      watch_status: tracked?.watch_status || null,
      sonarr_series_id: tracked?.sonarr_series_id || null,
      sonarr_monitored: Boolean(tracked?.sonarr_monitored),
      plex_available: Boolean(tracked?.plex_available),
      jellyfin_available: Boolean(tracked?.jellyfin_available),
      acquisition_state,
    };
  });

  return {
    ...chart,
    items: enriched,
  };
}

function toIcsUtc(iso) {
  return new Date(iso).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
}

function escapeIcsText(str) {
  return String(str || '')
    .replace(/\\/g, '\\\\')
    .replace(/,/g, '\\,')
    .replace(/;/g, '\\;')
    .replace(/\n/g, '\\n');
}

export async function buildCalendarIcs(userId) {
  const items = (await getUpcomingCalendar(userId)).filter((i) => i.next_airing_at);
  const nowStamp = toIcsUtc(new Date().toISOString());
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Moonlit Anime//Episode Calendar//EN',
    'CALSCALE:GREGORIAN',
    'X-WR-CALNAME:Moonlit Anime Episodes',
  ];

  for (const item of items) {
    const start = new Date(item.next_airing_at);
    const end = new Date(start.getTime() + 25 * 60 * 1000);
    const epLabel = item.next_airing_episode ? `Episode ${item.next_airing_episode}` : 'New Episode';
    lines.push(
      'BEGIN:VEVENT',
      `UID:moonlit-${item.id}-ep${item.next_airing_episode || 0}@moonlit-anime`,
      `DTSTAMP:${nowStamp}`,
      `DTSTART:${toIcsUtc(start.toISOString())}`,
      `DTEND:${toIcsUtc(end.toISOString())}`,
      `SUMMARY:${escapeIcsText(`${item.title} — ${epLabel}`)}`,
      `DESCRIPTION:${escapeIcsText(`Moonlit Anime tracked episode (${item.watch_status} · ${item.acquisition_state}).`)}`,
      'END:VEVENT'
    );
  }

  lines.push('END:VCALENDAR');
  return lines.join('\r\n') + '\r\n';
}
