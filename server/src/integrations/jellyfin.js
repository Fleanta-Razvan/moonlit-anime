import db, {
  getAllAnimeForUser,
  getIntegrationSettings,
  addSyncLog,
  createSyncRun,
  finishSyncRun,
  getUserMediaServerLink,
  upsertUserMediaServerLink,
} from '../db.js';
import { fetchExternalAnimeDetailsByTitle } from '../anilist.js';
import { sendNotification } from './notifications.js';
import { upsertCanonicalWatchEvent, reconcileAnimeProgressFromHistory } from './mediaSync.js';

const activeJellyfinSyncs = new Map();

function normalizeBaseUrl(url) {
  return String(url || '').trim().replace(/\/+$/, '');
}

function normalizeTitle(str) {
  return String(str || '')
    .toLowerCase()
    .replace(/['’`":;!?.,\-_()[\]/\\]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function ticksToSeconds(ticks) {
  const n = Number(ticks || 0);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.round(n / 10_000_000);
}

async function jellyfinFetchJson(baseUrl, apiKey, endpoint, options = {}, timeoutMs = 12000) {
  const url = `${normalizeBaseUrl(baseUrl)}${endpoint}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      ...options,
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        'X-Emby-Token': apiKey,
        Authorization: `MediaBrowser Client="Moonlit Anime", Device="Moonlit Server", DeviceId="moonlit-anime-homelab", Version="5.0.0", Token="${apiKey}"`,
        ...(options.headers || {}),
      },
      signal: controller.signal,
    });
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new Error(`Jellyfin HTTP ${res.status}: ${text.slice(0, 180)}`);
    }
    const text = await res.text();
    return text ? JSON.parse(text) : {};
  } finally {
    clearTimeout(timer);
  }
}

export async function testJellyfinConnection({ url, apiKey }) {
  const cleanUrl = normalizeBaseUrl(url);
  if (!cleanUrl || !apiKey) {
    throw new Error('Jellyfin URL and API Key are required.');
  }

  const info = await jellyfinFetchJson(cleanUrl, apiKey, '/System/Info');
  const usersRaw = await jellyfinFetchJson(cleanUrl, apiKey, '/Users').catch(() => []);
  const users = (Array.isArray(usersRaw) ? usersRaw : []).map((u) => ({
    id: String(u.Id),
    name: u.Name || '',
    isAdmin: Boolean(u.Policy?.IsAdministrator),
  }));

  const foldersRaw = await jellyfinFetchJson(cleanUrl, apiKey, '/Library/VirtualFolders').catch(() => []);
  let libraries = (Array.isArray(foldersRaw) ? foldersRaw : []).map((f) => ({
    id: String(f.ItemId || f.Name),
    title: f.Name || 'Library',
    type: f.CollectionType || 'mixed',
  }));

  // If a primary user exists, enrich library IDs from /Users/{id}/Views for exact ParentId filtering
  if (users[0]?.id) {
    const views = await jellyfinFetchJson(
      cleanUrl,
      apiKey,
      `/Users/${encodeURIComponent(users[0].id)}/Views`
    ).catch(() => null);
    if (Array.isArray(views?.Items) && views.Items.length > 0) {
      libraries = views.Items.map((v) => ({
        id: String(v.Id),
        title: v.Name || 'Library',
        type: v.CollectionType || v.Type || 'mixed',
      }));
    }
  }

  return {
    ok: true,
    serverId: String(info?.Id || ''),
    serverName: info?.ServerName || 'Jellyfin',
    serverVersion: info?.Version || '',
    users,
    libraries,
  };
}

function extractProviderIds(item) {
  const pids = item?.ProviderIds || {};
  return {
    anilist: pids.AniList || pids.Anilist || null,
    mal: pids.MyAnimeList || pids.Mal || pids.MAL || null,
    anidb: pids.AniDb || pids.AniDB || null,
    tvdb: pids.Tvdb || pids.TVDB || null,
    tmdb: pids.Tmdb || pids.TMDB || null,
    imdb: pids.Imdb || pids.IMDb || null,
  };
}

function inspectJellyfinAudioFromStreams(streams) {
  const langs = new Set();
  let hasEnglish = false;
  for (const s of streams || []) {
    if (String(s.Type || '').toLowerCase() !== 'audio') continue;
    const code = String(s.Language || '').toLowerCase();
    const title = String(s.DisplayTitle || s.Title || '').toLowerCase();
    if (code) langs.add(code);
    else if (title) langs.add(title);
    if (code === 'eng' || code === 'en' || title.includes('english') || /\beng\b/.test(title)) {
      hasEnglish = true;
    }
  }
  if (langs.size === 0) return { hasEnglish: null, languages: [] };
  return { hasEnglish, languages: [...langs] };
}

export async function fetchJellyfinLibraryItems({ url, apiKey, jfUserId, libraryId }) {
  const qs = new URLSearchParams({
    Recursive: 'true',
    IncludeItemTypes: 'Series,Movie',
    Fields: 'ProviderIds,OriginalTitle,ProductionYear,MediaStreams,UserData,ChildCount,RecursiveItemCount',
  });
  if (libraryId) qs.set('ParentId', libraryId);
  const data = await jellyfinFetchJson(
    url,
    apiKey,
    `/Users/${encodeURIComponent(jfUserId)}/Items?${qs.toString()}`,
    {},
    15000
  );
  const items = Array.isArray(data?.Items) ? data.Items : [];
  return items.map((item) => ({
    id: String(item.Id),
    type: item.Type === 'Movie' ? 'movie' : 'show',
    title: item.Name || '',
    originalTitle: item.OriginalTitle || '',
    year: item.ProductionYear ? Number(item.ProductionYear) : null,
    totalEpisodes: item.Type === 'Movie' ? 1 : Number(item.RecursiveItemCount || item.ChildCount || 0),
    played: Boolean(item.UserData?.Played),
    playCount: Number(item.UserData?.PlayCount || 0),
    unplayedCount: Number(item.UserData?.UnplayedItemCount || 0),
    playbackPositionSec: ticksToSeconds(item.UserData?.PlaybackPositionTicks),
    durationSec: ticksToSeconds(item.RunTimeTicks),
    lastPlayedAt: item.UserData?.LastPlayedDate || null,
    providerIds: extractProviderIds(item),
    mediaStreams: item.MediaStreams || [],
  }));
}

async function fetchJellyfinSeriesEpisodes({ url, apiKey, jfUserId, seriesId }) {
  const qs = new URLSearchParams({
    UserId: jfUserId,
    Fields: 'ProviderIds,MediaStreams,UserData,Overview',
  });
  const data = await jellyfinFetchJson(
    url,
    apiKey,
    `/Shows/${encodeURIComponent(seriesId)}/Episodes?${qs.toString()}`,
    {},
    15000
  );
  const items = Array.isArray(data?.Items) ? data.Items : [];
  return items.map((ep) => ({
    id: String(ep.Id),
    seasonNumber: Number(ep.ParentIndexNumber ?? 1),
    episodeNumber: Number(ep.IndexNumber ?? 1),
    title: ep.Name || '',
    played: Boolean(ep.UserData?.Played),
    playCount: Number(ep.UserData?.PlayCount || (ep.UserData?.Played ? 1 : 0)),
    playbackPositionSec: ticksToSeconds(ep.UserData?.PlaybackPositionTicks),
    durationSec: ticksToSeconds(ep.RunTimeTicks),
    lastPlayedAt: ep.UserData?.LastPlayedDate || null,
    mediaStreams: ep.MediaStreams || [],
  }));
}

function matchJellyfinItemToAnime(jfItem, animeList) {
  const byId = animeList.find((a) => a.jellyfin_item_id === jfItem.id);
  if (byId) return byId;

  const p = jfItem.providerIds;
  if (p.anilist) {
    const hit = animeList.find((a) => a.anilist_id && String(a.anilist_id) === String(p.anilist));
    if (hit) return hit;
  }
  if (p.mal) {
    const hit = animeList.find((a) => a.mal_id && String(a.mal_id) === String(p.mal));
    if (hit) return hit;
  }
  if (p.anidb) {
    const hit = animeList.find((a) => a.anidb_id && String(a.anidb_id) === String(p.anidb));
    if (hit) return hit;
  }
  if (p.tvdb) {
    const hit = animeList.find((a) => a.tvdb_id && String(a.tvdb_id) === String(p.tvdb));
    if (hit) return hit;
  }
  if (p.imdb) {
    const hit = animeList.find((a) => a.imdb_id && a.imdb_id === p.imdb);
    if (hit) return hit;
  }
  if (p.tmdb) {
    const hit = animeList.find((a) => a.tmdb_id && String(a.tmdb_id) === String(p.tmdb));
    if (hit) return hit;
  }

  const jTitles = [normalizeTitle(jfItem.title), normalizeTitle(jfItem.originalTitle)].filter(Boolean);
  for (const a of animeList) {
    const aTitles = [normalizeTitle(a.title), ...(a.alt_titles || []).map(normalizeTitle)].filter(Boolean);
    if (jTitles.some((jt) => aTitles.includes(jt))) {
      if (!jfItem.year || !a.release_year || Math.abs(jfItem.year - a.release_year) <= 1) {
        return a;
      }
    }
  }
  return null;
}

export async function syncJellyfinForUser(userId, { triggerType = 'manual', dryRun = false } = {}) {
  if (!dryRun && activeJellyfinSyncs.has(userId)) {
    return activeJellyfinSyncs.get(userId);
  }
  const run = runJellyfinSyncForUser(userId, { triggerType, dryRun }).finally(() => {
    if (!dryRun) activeJellyfinSyncs.delete(userId);
  });
  if (!dryRun) activeJellyfinSyncs.set(userId, run);
  return run;
}

async function resolveJellyfinUserIdForMoonlitUser(userId, settings) {
  const link = await getUserMediaServerLink(userId, 'jellyfin');
  if (link?.external_user_id) return { jfUserId: link.external_user_id, link };
  if (settings.jellyfin_user_id) return { jfUserId: settings.jellyfin_user_id, link };
  return { jfUserId: '', link };
}

async function runJellyfinSyncForUser(userId, { triggerType = 'manual', dryRun = false } = {}) {
  const settings = await getIntegrationSettings();
  const url = normalizeBaseUrl(settings.jellyfin_url);
  const apiKey = settings.jellyfin_api_key;
  const libraryId = settings.jellyfin_library_id || '';
  const { jfUserId, link } = await resolveJellyfinUserIdForMoonlitUser(userId, settings);

  if (!url || !apiKey || !jfUserId) {
    throw new Error('Jellyfin is not configured yet (URL, API Key, and Jellyfin User required).');
  }

  if (link && !link.enabled && triggerType === 'scheduled') {
    return { ok: true, skipped: true, summary: 'Jellyfin sync disabled for this user.' };
  }

  let serverId = settings.jellyfin_server_id || '';
  const runId = dryRun ? null : await createSyncRun({ userId, provider: 'jellyfin', serverId, triggerType });
  const stats = {
    imported_count: 0,
    updated_count: 0,
    skipped_count: 0,
    duplicates_prevented: 0,
    failed_count: 0,
    errors: [],
    previews: [],
  };

  try {
    if (!serverId) {
      const info = await jellyfinFetchJson(url, apiKey, '/System/Info').catch(() => null);
      serverId = String(info?.Id || 'jellyfin-default');
    }

    const jfItems = await fetchJellyfinLibraryItems({ url, apiKey, jfUserId, libraryId });
    const animeList = await getAllAnimeForUser(userId);
    const matchedIds = new Set();

    let matchedCount = 0;
    let enAudioVerified = 0;
    let newlyAvailable = 0;

    for (const item of jfItems) {
      const anime = matchJellyfinItemToAnime(item, animeList);
      if (!anime) {
        stats.skipped_count += 1;
        continue;
      }
      matchedIds.add(anime.id);
      matchedCount += 1;

      try {
        let audio = inspectJellyfinAudioFromStreams(item.mediaStreams);
        let watchedCount = 0;
        let totalEpisodes = item.totalEpisodes || null;

        if (item.type === 'movie') {
          if (item.played || item.playbackPositionSec > 0) {
            if (item.played) watchedCount = 1;
            const ev = await upsertCanonicalWatchEvent({
              userId,
              anime,
              provider: 'jellyfin',
              serverId,
              libraryId,
              externalItemId: item.id,
              externalSeason: 1,
              externalEpisode: 1,
              episodeTitle: item.title,
              completed: item.played,
              playbackPositionSec: item.playbackPositionSec,
              durationSec: item.durationSec,
              watchedAt: item.lastPlayedAt,
              playCount: item.playCount,
              dryRun,
            });
            if (ev.action === 'imported' || ev.action === 'would_import') stats.imported_count += 1;
            else if (ev.action === 'updated' || ev.action === 'would_update') stats.updated_count += 1;
            else stats.duplicates_prevented += 1;
            if (dryRun && stats.previews.length < 40) stats.previews.push(ev);
          }
        } else {
          const episodes = await fetchJellyfinSeriesEpisodes({
            url,
            apiKey,
            jfUserId,
            seriesId: item.id,
          });
          if (episodes.length > 0) {
            const regularEps = episodes.filter((e) => e.seasonNumber > 0);
            totalEpisodes = regularEps.length || episodes.length;
            watchedCount = regularEps.filter((e) => e.played).length;
            if (audio.hasEnglish === null) {
              audio = inspectJellyfinAudioFromStreams(episodes[0]?.mediaStreams || []);
            }
          }

          for (const ep of episodes) {
            if (!ep.played && ep.playbackPositionSec <= 0) continue;
            const ev = await upsertCanonicalWatchEvent({
              userId,
              anime,
              provider: 'jellyfin',
              serverId,
              libraryId,
              externalItemId: ep.id,
              externalSeason: ep.seasonNumber,
              externalEpisode: ep.episodeNumber,
              episodeTitle: ep.title,
              completed: ep.played,
              playbackPositionSec: ep.playbackPositionSec,
              durationSec: ep.durationSec,
              watchedAt: ep.lastPlayedAt,
              playCount: ep.playCount,
              dryRun,
            });
            if (ev.action === 'imported' || ev.action === 'would_import') stats.imported_count += 1;
            else if (ev.action === 'updated' || ev.action === 'would_update') stats.updated_count += 1;
            else stats.duplicates_prevented += 1;
            if (dryRun && stats.previews.length < 40) stats.previews.push(ev);
          }
        }

        if (audio.hasEnglish === true) enAudioVerified += 1;
        if (dryRun) continue;
        await reconcileAnimeProgressFromHistory(userId, anime.id);

        const existingSources = Array.isArray(anime.dub_sources) ? anime.dub_sources : [];
        const sources = new Set(existingSources.filter((s) => s !== 'jellyfin_audio'));
        let nextDubStatus = anime.dub_status;
        let nextConfidence = anime.dub_confidence || 'UNKNOWN';
        if (audio.hasEnglish !== null) {
          sources.add('jellyfin_audio');
          nextConfidence = 'CONFIRMED';
          if (!anime.dub_override && anime.plex_has_en_audio === null) {
            nextDubStatus = audio.hasEnglish ? 'available' : 'sub_only';
          }
        }

        const wasRequested = anime.arr_status === 'REQUESTED' || anime.arr_status === 'DOWNLOADING';
        const nextArrStatus = wasRequested || !anime.jellyfin_available ? 'AVAILABLE' : anime.arr_status;
        if (wasRequested && !anime.jellyfin_available) {
          newlyAvailable += 1;
          sendNotification({
            eventType: 'plex_available',
            title: `Now on Jellyfin: ${anime.title}`,
            body: `${anime.title} is now available in your Jellyfin library.`,
            imageUrl: anime.poster_url || '',
          }).catch(() => {});
        }

        await db.run(
          `UPDATE anime SET
             jellyfin_item_id = @jellyfin_item_id,
             jellyfin_server_id = @jellyfin_server_id,
             jellyfin_available = 1,
             jellyfin_watched_count = @jellyfin_watched_count,
             jellyfin_total_episodes = @jellyfin_total_episodes,
             jellyfin_has_en_audio = @jellyfin_has_en_audio,
             jellyfin_audio_languages = @jellyfin_audio_languages,
             jellyfin_last_synced_at = datetime('now'),
             dub_status = @dub_status,
             dub_confidence = @dub_confidence,
             dub_sources = @dub_sources,
             arr_status = @arr_status,
             tvdb_id = COALESCE(tvdb_id, @tvdb_id),
             anidb_id = COALESCE(anidb_id, @anidb_id),
             updated_at = datetime('now')
           WHERE id = @id`,
          {
            id: anime.id,
            jellyfin_item_id: item.id,
            jellyfin_server_id: serverId,
            jellyfin_watched_count: watchedCount,
            jellyfin_total_episodes: totalEpisodes,
            jellyfin_has_en_audio: audio.hasEnglish === null ? null : audio.hasEnglish ? 1 : 0,
            jellyfin_audio_languages: JSON.stringify(audio.languages),
            dub_status: nextDubStatus,
            dub_confidence: nextConfidence,
            dub_sources: JSON.stringify([...sources]),
            arr_status: nextArrStatus,
            tvdb_id: item.providerIds.tvdb ? Number(item.providerIds.tvdb) : null,
            anidb_id: item.providerIds.anidb ? Number(item.providerIds.anidb) : null,
          }
        );
      } catch (itemErr) {
        stats.failed_count += 1;
        stats.errors.push({ title: item.title, itemId: item.id, error: itemErr.message });
      }
    }

    // Safely handle deleted/removed media without deleting watch history
    if (!dryRun) {
      for (const a of animeList) {
        if (a.jellyfin_available && !matchedIds.has(a.id)) {
          await db.run(
            `UPDATE anime SET jellyfin_available = 0, updated_at = datetime('now') WHERE id = ?`,
            a.id
          );
        }
      }
    }

    const summary = `${dryRun ? '[Dry Run] ' : ''}Matched ${matchedCount}/${jfItems.length} Jellyfin items · ${stats.imported_count} imported · ${stats.updated_count} updated · ${stats.duplicates_prevented} duplicates prevented · ${enAudioVerified} EN audio verified`;
    const finalStatus = stats.failed_count > 0 ? 'partial' : 'ok';

    if (!dryRun) {
      await finishSyncRun(runId, { ...stats, status: finalStatus, summary });
      await upsertUserMediaServerLink(userId, 'jellyfin', {
        server_id: serverId,
        external_user_id: jfUserId,
        last_synced_at: new Date().toISOString(),
        last_status: finalStatus,
        last_stats: { ...stats, matchedCount, totalItems: jfItems.length, enAudioVerified, newlyAvailable },
        last_error: stats.errors[0]?.error || null,
      });
      await addSyncLog('jellyfin', finalStatus === 'ok' ? 'ok' : 'error', summary);
    }

    return {
      ok: true,
      dryRun,
      runId,
      totalJellyfinItems: jfItems.length,
      matchedCount,
      unmatchedCount: jfItems.length - matchedCount,
      enAudioVerified,
      newlyAvailable,
      ...stats,
      summary,
    };
  } catch (err) {
    if (!dryRun && runId) {
      await finishSyncRun(runId, {
        ...stats,
        status: 'error',
        failed_count: stats.failed_count + 1,
        errors: [...stats.errors, { error: err.message }],
        summary: err.message,
      });
      await upsertUserMediaServerLink(userId, 'jellyfin', {
        last_status: 'error',
        last_error: err.message,
      }).catch(() => {});
      await addSyncLog('jellyfin', 'error', err.message);
    }
    throw err;
  }
}

/**
 * Strictly idempotent Jellyfin webhook handler (compatible with Jellyfin Webhook Plugin payloads).
 */
export async function handleJellyfinWebhook(payload, userId) {
  const notifType = String(payload?.NotificationType || payload?.Event || '');
  if (!['PlaybackStop', 'PlaybackProgress', 'UserDataSaved', 'MarkPlayed'].includes(notifType)) {
    return { ok: true, ignored: true, event: notifType };
  }

  const serverId = String(payload?.ServerId || 'jellyfin-webhook');
  const seriesId = String(payload?.SeriesId || payload?.ItemId || '');
  const title = payload?.SeriesName || payload?.Name || '';
  const animeList = await getAllAnimeForUser(userId);

  const anime =
    animeList.find((a) => seriesId && a.jellyfin_item_id === seriesId) ||
    animeList.find(
      (a) =>
        normalizeTitle(a.title) === normalizeTitle(title) ||
        (a.alt_titles || []).some((t) => normalizeTitle(t) === normalizeTitle(title))
    );

  if (!anime) {
    return { ok: true, matched: false, title };
  }

  const isMovie = String(payload?.ItemType || '').toLowerCase() === 'movie';
  const seasonNumber = isMovie ? 1 : Number(payload?.SeasonNumber ?? payload?.SeasonNumber00 ?? 1);
  const episodeNumber = isMovie ? 1 : Number(payload?.EpisodeNumber ?? payload?.EpisodeNumber00 ?? 1);
  const posSec = ticksToSeconds(payload?.PlaybackPositionTicks);
  const durSec = ticksToSeconds(payload?.RunTimeTicks);
  const completed = Boolean(
    payload?.Played ||
      payload?.PlayedToCompletion ||
      notifType === 'MarkPlayed' ||
      (durSec > 0 && posSec / durSec >= 0.9)
  );

  const ev = await upsertCanonicalWatchEvent({
    userId,
    anime,
    provider: 'jellyfin',
    serverId,
    libraryId: String(payload?.LibraryId || ''),
    externalItemId: String(payload?.ItemId || ''),
    externalSeason: seasonNumber,
    externalEpisode: episodeNumber,
    episodeTitle: payload?.Name || '',
    completed,
    playbackPositionSec: posSec,
    durationSec: durSec,
    watchedAt: payload?.UtcTimestamp || new Date().toISOString(),
    playCount: Number(payload?.PlayCount || (completed ? 1 : 0)),
  });

  await reconcileAnimeProgressFromHistory(userId, anime.id);
  return { ok: true, matched: true, animeId: anime.id, event: notifType, ...ev };
}

export async function getUnimportedJellyfinItems(userId) {
  const settings = await getIntegrationSettings();
  const url = normalizeBaseUrl(settings.jellyfin_url);
  const apiKey = settings.jellyfin_api_key;
  const libraryId = settings.jellyfin_library_id || '';
  const { jfUserId } = await resolveJellyfinUserIdForMoonlitUser(userId, settings);
  if (!url || !apiKey || !jfUserId) {
    throw new Error('Jellyfin is not configured.');
  }

  const jfItems = await fetchJellyfinLibraryItems({ url, apiKey, jfUserId, libraryId });
  const animeList = await getAllAnimeForUser(userId);
  return jfItems
    .filter((item) => !matchJellyfinItemToAnime(item, animeList))
    .map((item) => ({
      itemId: item.id,
      type: item.type,
      title: item.title,
      year: item.year,
      episodes: item.totalEpisodes,
      played: item.played,
    }));
}

export async function importJellyfinItems(userId, itemIds) {
  const settings = await getIntegrationSettings();
  const url = normalizeBaseUrl(settings.jellyfin_url);
  const apiKey = settings.jellyfin_api_key;
  const libraryId = settings.jellyfin_library_id || '';
  const { jfUserId } = await resolveJellyfinUserIdForMoonlitUser(userId, settings);
  if (!url || !apiKey || !jfUserId) throw new Error('Jellyfin is not configured.');

  const info = await jellyfinFetchJson(url, apiKey, '/System/Info').catch(() => null);
  const serverId = settings.jellyfin_server_id || String(info?.Id || 'jellyfin-default');
  const jfItems = await fetchJellyfinLibraryItems({ url, apiKey, jfUserId, libraryId });
  const selected = jfItems.filter((i) => new Set((itemIds || []).map(String)).has(i.id));

  let imported = 0;
  for (const item of selected) {
    const existing = await db.get(
      'SELECT id FROM anime WHERE user_id = ? AND (jellyfin_item_id = ? OR LOWER(title) = LOWER(?))',
      userId,
      item.id,
      item.title
    );
    if (existing) continue;

    const meta = await fetchExternalAnimeDetailsByTitle(item.title, item.year).catch(() => null);
    if (meta?.anilist_id) {
      const dupAni = await db.get(
        'SELECT id FROM anime WHERE user_id = ? AND anilist_id = ?',
        userId,
        meta.anilist_id
      );
      if (dupAni) continue;
    }

    const animeId = await db.insertReturningId(
      `INSERT INTO anime (
         user_id, title, alt_titles, format, watch_status, airing_status, release_year,
         episodes_watched, episodes_total, genres, tags, synopsis, poster_url, banner_url,
         dub_status, anilist_id, mal_id, anidb_id, tvdb_id, imdb_id, tmdb_id,
         anilist_score, mal_score, external_links, is_enriched,
         jellyfin_item_id, jellyfin_server_id, jellyfin_available, jellyfin_total_episodes,
         jellyfin_last_synced_at, date_added
       ) VALUES (
         @user_id, @title, @alt_titles, @format, @watch_status, @airing_status, @release_year,
         0, @episodes_total, @genres, @tags, @synopsis, @poster_url, @banner_url,
         @dub_status, @anilist_id, @mal_id, @anidb_id, @tvdb_id, @imdb_id, @tmdb_id,
         @anilist_score, @mal_score, @external_links, @is_enriched,
         @jellyfin_item_id, @jellyfin_server_id, 1, @jellyfin_total_episodes,
         datetime('now'), datetime('now')
       )`,
      {
        user_id: userId,
        title: meta?.title || item.title,
        alt_titles: JSON.stringify(meta?.alt_titles || []),
        format: meta?.format || (item.type === 'movie' ? 'MOVIE' : 'TV'),
        watch_status: item.played ? 'completed' : 'wishlist',
        airing_status: meta?.airing_status || 'FINISHED',
        release_year: meta?.release_year || item.year,
        episodes_total: meta?.episodes_total || item.totalEpisodes || null,
        genres: JSON.stringify(meta?.genres || []),
        tags: JSON.stringify(meta?.tags || []),
        synopsis: meta?.synopsis || '',
        poster_url: meta?.poster_url || null,
        banner_url: meta?.banner_url || null,
        dub_status: meta?.dub_status || 'unknown',
        anilist_id: meta?.anilist_id || (item.providerIds.anilist ? Number(item.providerIds.anilist) : null),
        mal_id: meta?.mal_id || (item.providerIds.mal ? Number(item.providerIds.mal) : null),
        anidb_id: item.providerIds.anidb ? Number(item.providerIds.anidb) : null,
        tvdb_id: item.providerIds.tvdb ? Number(item.providerIds.tvdb) : null,
        imdb_id: item.providerIds.imdb || null,
        tmdb_id: item.providerIds.tmdb || null,
        anilist_score: meta?.anilist_score || null,
        mal_score: meta?.mal_score || null,
        external_links: JSON.stringify(meta?.external_links || {}),
        is_enriched: meta ? 1 : 0,
        jellyfin_item_id: item.id,
        jellyfin_server_id: serverId,
        jellyfin_total_episodes: item.totalEpisodes || null,
      }
    );

    const insertedAnime = await db.get('SELECT * FROM anime WHERE id = ?', animeId);
    if (insertedAnime && item.type === 'show') {
      const eps = await fetchJellyfinSeriesEpisodes({ url, apiKey, jfUserId, seriesId: item.id }).catch(() => []);
      for (const ep of eps.filter((e) => e.played || e.playbackPositionSec > 0)) {
        await upsertCanonicalWatchEvent({
          userId,
          anime: insertedAnime,
          provider: 'jellyfin',
          serverId,
          libraryId,
          externalItemId: ep.id,
          externalSeason: ep.seasonNumber,
          externalEpisode: ep.episodeNumber,
          episodeTitle: ep.title,
          completed: ep.played,
          playbackPositionSec: ep.playbackPositionSec,
          durationSec: ep.durationSec,
          watchedAt: ep.lastPlayedAt,
          playCount: ep.playCount,
        });
      }
      await reconcileAnimeProgressFromHistory(userId, animeId);
    }
    imported += 1;
  }

  await addSyncLog('jellyfin', 'ok', `Imported ${imported} anime from Jellyfin library`);
  return { ok: true, imported };
}

export function buildJellyfinDeepLink(anime, settings) {
  if (!anime?.jellyfin_item_id) return null;
  const base = normalizeBaseUrl(settings?.jellyfin_client_base_url || settings?.jellyfin_url || '');
  if (!base) return null;
  const serverId = anime.jellyfin_server_id || settings?.jellyfin_server_id || '';
  return {
    webUrl: `${base}/web/index.html#!/details?id=${encodeURIComponent(anime.jellyfin_item_id)}${serverId ? `&serverId=${encodeURIComponent(serverId)}` : ''}`,
  };
}
