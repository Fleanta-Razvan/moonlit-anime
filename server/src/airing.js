import db, { getAllAnimeForUser, addSyncLog } from './db.js';
import { sendNotification } from './integrations/notifications.js';

const ANILIST_ENDPOINT = 'https://graphql.anilist.co';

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
  const all = getAllAnimeForUser(userId);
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
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12000);
    try {
      const res = await fetch(ANILIST_ENDPOINT, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'User-Agent': 'MoonlitAnime/3.3',
        },
        body: JSON.stringify({ query: AIRING_BATCH_QUERY, variables: { ids: batchIds } }),
        signal: controller.signal,
      });
      if (!res.ok) throw new Error(`AniList HTTP ${res.status}`);
      const json = await res.json();
      mediaList.push(...(json?.data?.Page?.media || []));
    } finally {
      clearTimeout(timer);
    }
    if (offset + 50 < allIds.length) {
      await new Promise((r) => setTimeout(r, 400));
    }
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
    if (nextAirAt) upcoming++;

    const becameReleasing = prevStatus === 'NOT_YET_RELEASED' && nextStatus === 'RELEASING';
    if (becameReleasing) {
      newlyAiring++;
      sendNotification({
        eventType: 'sequel_airing',
        title: `Now Airing: ${anime.title}`,
        body: `Your tracked anime ${anime.title} just started airing${nextEp ? ` (Episode ${nextEp})` : ''}!`,
        imageUrl: anime.poster_url || '',
      }).catch(() => {});
    }

    db.prepare(`
      UPDATE anime SET
        airing_status = @airing_status,
        episodes_total = COALESCE(@episodes_total, episodes_total),
        next_airing_at = @next_airing_at,
        next_airing_episode = @next_airing_episode,
        airing_banner_dismissed = CASE WHEN @reset_banner = 1 THEN 0 ELSE airing_banner_dismissed END,
        updated_at = datetime('now')
      WHERE id = @id
    `).run({
      id: anime.id,
      airing_status: nextStatus,
      episodes_total: m.episodes || null,
      next_airing_at: nextAirAt,
      next_airing_episode: nextEp,
      reset_banner: becameReleasing ? 1 : 0,
    });
  }

  addSyncLog('airing', 'ok', `Checked ${tracked.length} shows · ${upcoming} upcoming episodes · ${newlyAiring} newly airing`);
  return { checked: tracked.length, newlyAiring, upcoming };
}

export function getUpcomingCalendar(userId) {
  const rows = db
    .prepare(`
      SELECT id, title, poster_url, format, watch_status, airing_status,
             episodes_watched, episodes_total, next_airing_at, next_airing_episode,
             plex_available, arr_status, airing_banner_dismissed
      FROM anime
      WHERE user_id = ?
        AND (next_airing_at IS NOT NULL OR airing_status IN ('RELEASING', 'NOT_YET_RELEASED'))
      ORDER BY
        CASE WHEN next_airing_at IS NULL THEN 1 ELSE 0 END,
        next_airing_at ASC
    `)
    .all(userId);

  return rows.map((r) => ({
    ...r,
    plex_available: Boolean(r.plex_available),
    airing_banner_dismissed: Boolean(r.airing_banner_dismissed),
  }));
}

function toIcsUtc(iso) {
  return new Date(iso).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
}

function escapeIcsText(str) {
  return String(str || '').replace(/\\/g, '\\\\').replace(/,/g, '\\,').replace(/;/g, '\\;').replace(/\n/g, '\\n');
}

export function buildCalendarIcs(userId) {
  const items = getUpcomingCalendar(userId).filter((i) => i.next_airing_at);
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
      `DESCRIPTION:${escapeIcsText(`Moonlit Anime tracked episode (${item.watch_status}).`)}`,
      'END:VEVENT'
    );
  }

  lines.push('END:VCALENDAR');
  return lines.join('\r\n') + '\r\n';
}
