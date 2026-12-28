import db, {
  getAllAnimeForUser,
  getIntegrationSettings,
  addSyncLog,
  createSyncRun,
  finishSyncRun,
  getUserMediaServerLink,
  upsertUserMediaServerLink,
} from '../db.js';
import { validateOutboundUrl } from '../security.js';
import { fetchExternalAnimeDetailsByTitle } from '../anilist.js';
import { sendNotification } from './notifications.js';
import { upsertCanonicalWatchEvent, reconcileAnimeProgressFromHistory } from './mediaSync.js';
import { tokenJaccard } from '../mapping/canonical.js';

const activeEmbySyncs = new Map();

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

async function embyFetchJson(baseUrl, apiKey, endpoint, options = {}, timeoutMs = 12000) {
  const cleanUrl = validateOutboundUrl(baseUrl, 'emby_url');
  const url = `${cleanUrl}${endpoint}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      ...options,
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        'X-Emby-Token': apiKey,
        'X-MediaBrowser-Token': apiKey,
        ...(options.headers || {}),
      },
      signal: controller.signal,
    });
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new Error(`Emby HTTP ${res.status}: ${text.slice(0, 180)}`);
    }
    const text = await res.text();
    return text ? JSON.parse(text) : {};
  } finally {
    clearTimeout(timer);
  }
}

export async function testEmbyConnection({ url, apiKey }) {
  const cleanUrl = validateOutboundUrl(url, 'emby_url');
  if (!cleanUrl || !apiKey) {
    throw new Error('Emby URL and API Key are required.');
  }

  const info = await embyFetchJson(cleanUrl, apiKey, '/emby/System/Info').catch(() =>
    embyFetchJson(cleanUrl, apiKey, '/System/Info')
  );
  const usersRaw = await embyFetchJson(cleanUrl, apiKey, '/emby/Users')
    .catch(() => embyFetchJson(cleanUrl, apiKey, '/Users'))
    .catch(() => []);
  const users = (Array.isArray(usersRaw) ? usersRaw : []).map((u) => ({
    id: String(u.Id),
    name: u.Name || '',
    isAdmin: Boolean(u.Policy?.IsAdministrator),
  }));

  const foldersRaw = await embyFetchJson(cleanUrl, apiKey, '/emby/Library/VirtualFolders')
    .catch(() => embyFetchJson(cleanUrl, apiKey, '/Library/VirtualFolders'))
    .catch(() => []);
  let libraries = (Array.isArray(foldersRaw) ? foldersRaw : []).map((f) => ({
    id: String(f.ItemId || f.Name),
    title: f.Name || 'Library',
    type: f.CollectionType || 'mixed',
  }));

  if (users[0]?.id) {
    const views = await embyFetchJson(cleanUrl, apiKey, `/emby/Users/${encodeURIComponent(users[0].id)}/Views`)
      .catch(() => embyFetchJson(cleanUrl, apiKey, `/Users/${encodeURIComponent(users[0].id)}/Views`))
      .catch(() => null);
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
    serverName: info?.ServerName || 'Emby',
    version: info?.Version || '',
    serverVersion: info?.Version || '',
    users,
    libraries: libraries.map((l) => ({ ...l, name: l.title })),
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

function inspectEmbyAudioFromStreams(streams) {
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

export async function fetchEmbyLibraryItems({ url, apiKey, embyUserId, libraryId }) {
  const qs = new URLSearchParams({
    Recursive: 'true',
    IncludeItemTypes: 'Series,Movie',
    Fields: 'ProviderIds,OriginalTitle,ProductionYear,MediaStreams,UserData,ChildCount,RecursiveItemCount',
  });
  if (libraryId) qs.set('ParentId', libraryId);
  const pathUrl = `/Users/${encodeURIComponent(embyUserId)}/Items?${qs.toString()}`;
  const data = await embyFetchJson(url, apiKey, `/emby${pathUrl}`, {}, 15000).catch(() =>
    embyFetchJson(url, apiKey, pathUrl, {}, 15000)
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
    playbackPositionSec: ticksToSeconds(item.UserData?.PlaybackPositionTicks),
    durationSec: ticksToSeconds(item.RunTimeTicks),
    lastPlayedAt: item.UserData?.LastPlayedDate || null,
    providerIds: extractProviderIds(item),
    mediaStreams: item.MediaStreams || [],
  }));
}

async function fetchEmbySeriesEpisodes({ url, apiKey, embyUserId, seriesId }) {
  const qs = new URLSearchParams({
    UserId: embyUserId,
    Fields: 'ProviderIds,MediaStreams,UserData,Overview',
  });
  const pathUrl = `/Shows/${encodeURIComponent(seriesId)}/Episodes?${qs.toString()}`;
  const data = await embyFetchJson(url, apiKey, `/emby${pathUrl}`, {}, 15000).catch(() =>
    embyFetchJson(url, apiKey, pathUrl, {}, 15000)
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

function matchEmbyItemToAnime(embyItem, animeList) {
  const byId = animeList.find((a) => a.emby_item_id === embyItem.id);
  if (byId) return { match: byId, confidence: 1.0, reason: 'exact_emby_id' };

  const p = embyItem.providerIds || {};
  if (p.anilist) {
    const hit = animeList.find((a) => Number(a.anilist_id) === Number(p.anilist));
    if (hit) return { match: hit, confidence: 0.99, reason: 'anilist_id' };
  }
  if (p.mal) {
    const hit = animeList.find((a) => Number(a.mal_id) === Number(p.mal));
    if (hit) return { match: hit, confidence: 0.99, reason: 'mal_id' };
  }
  if (p.tvdb) {
    const hit = animeList.find((a) => Number(a.tvdb_id) === Number(p.tvdb));
    if (hit) return { match: hit, confidence: 0.95, reason: 'tvdb_id' };
  }
  if (p.imdb) {
    const hit = animeList.find((a) => a.imdb_id && a.imdb_id === p.imdb);
    if (hit) return { match: hit, confidence: 0.95, reason: 'imdb_id' };
  }

  const normTitle = normalizeTitle(embyItem.title);
  const normOrig = normalizeTitle(embyItem.originalTitle);
  let best = null;
  let bestScore = 0;

  for (const a of animeList) {
    const names = [a.title, ...(a.alt_titles || [])].filter(Boolean);
    for (const candidate of names) {
      const nc = normalizeTitle(candidate);
      if (nc && (nc === normTitle || (normOrig && nc === normOrig))) {
        return { match: a, confidence: 0.92, reason: 'exact_title' };
      }
      const sim = Math.max(tokenJaccard(candidate, embyItem.title), normOrig ? tokenJaccard(candidate, embyItem.originalTitle) : 0);
      const yearBonus = a.release_year && embyItem.year && Math.abs(a.release_year - embyItem.year) <= 1 ? 0.08 : 0;
      const total = Math.min(0.95, sim + yearBonus);
      if (total > bestScore) {
        bestScore = total;
        best = a;
      }
    }
  }

  // Never auto-merge low-confidence matches! Return uncertain candidate for review queue.
  if (best && bestScore >= 0.8) {
    return { match: best, confidence: Number(bestScore.toFixed(2)), reason: 'high_confidence_title' };
  }
  if (best && bestScore >= 0.5) {
    return { match: null, uncertainCandidate: best, confidence: Number(bestScore.toFixed(2)), reason: 'ambiguous_title_similarity' };
  }
  return { match: null, confidence: 0, reason: 'no_match' };
}

async function resolveEmbyCredentialsForUser(userId) {
  const settings = await getIntegrationSettings();
  const url = normalizeBaseUrl(settings.emby_url);
  const apiKey = settings.emby_api_key;
  if (!url || !apiKey) return null;

  const userLink = await getUserMediaServerLink(userId, 'emby');
  const userRow = await db.get('SELECT role FROM users WHERE id = ?', userId);
  const embyUserId =
    userLink?.external_user_id || (userRow?.role === 'admin' ? settings.emby_user_id : null);

  return {
    url,
    apiKey,
    serverId: settings.emby_server_id || userLink?.server_id || 'emby-default',
    libraryId: settings.emby_library_id || '',
    embyUserId: embyUserId || '',
    userLink,
  };
}

export async function syncEmbyForUser(userId, { triggerType = 'manual', dryRun = false } = {}) {
  const lockKey = `${userId}`;
  if (activeEmbySyncs.has(lockKey) && !dryRun) {
    return activeEmbySyncs.get(lockKey);
  }

  const promise = (async () => {
    const creds = await resolveEmbyCredentialsForUser(userId);
    if (!creds) throw new Error('Emby is not configured in Account Center → Integrations.');
    if (!creds.embyUserId) {
      throw new Error('Link your Emby User ID under Account Center → Integrations before syncing.');
    }

    const runId = dryRun
      ? null
      : await createSyncRun({
          userId,
          provider: 'emby',
          serverId: creds.serverId,
          triggerType,
        });

    const stats = {
      matched: 0,
      imported_count: 0,
      updated_count: 0,
      skipped_count: 0,
      duplicates_prevented: 0,
      failed_count: 0,
      uncertain_queued: 0,
      errors: [],
      previews: [],
    };

    try {
      const [embyItems, userAnime] = await Promise.all([
        fetchEmbyLibraryItems(creds),
        getAllAnimeForUser(userId),
      ]);

      const seenAnimeIds = new Set();
      for (const item of embyItems) {
        const res = matchEmbyItemToAnime(item, userAnime);
        if (!res.match) {
          if (res.uncertainCandidate && !dryRun) {
            await db.run(
              `INSERT INTO uncertain_matches (
                 user_id, provider, external_item_id, external_title, external_year,
                 candidate_anime_id, confidence, reason, payload_json, status
               ) VALUES (?, 'emby', ?, ?, ?, ?, ?, ?, ?, 'pending')
               ON CONFLICT(user_id, provider, external_item_id) DO UPDATE SET
                 candidate_anime_id = excluded.candidate_anime_id,
                 confidence = excluded.confidence,
                 reason = excluded.reason`,
              userId,
              item.id,
              item.title,
              item.year,
              res.uncertainCandidate.id,
              res.confidence,
              res.reason,
              JSON.stringify({ providerIds: item.providerIds, type: item.type })
            );
            stats.uncertain_queued += 1;
          }
          stats.skipped_count += 1;
          continue;
        }

        const anime = res.match;
        seenAnimeIds.add(anime.id);
        stats.matched += 1;

        try {
          let audio = inspectEmbyAudioFromStreams(item.mediaStreams);
          let episodes = [];
          if (item.type === 'show') {
            episodes = await fetchEmbySeriesEpisodes({
              url: creds.url,
              apiKey: creds.apiKey,
              embyUserId: creds.embyUserId,
              seriesId: item.id,
            });
            if (audio.hasEnglish === null && episodes[0]?.mediaStreams?.length) {
              audio = inspectEmbyAudioFromStreams(episodes[0].mediaStreams);
            }
          }

          const wasAvailable = Boolean(anime.emby_available);
          if (!dryRun) {
            await db.run(
              `UPDATE anime SET
                 emby_item_id = ?,
                 emby_server_id = ?,
                 emby_available = 1,
                 emby_total_episodes = COALESCE(?, emby_total_episodes),
                 emby_has_en_audio = COALESCE(?, emby_has_en_audio),
                 emby_audio_languages = ?,
                 emby_last_synced_at = datetime('now'),
                 updated_at = datetime('now')
               WHERE id = ? AND user_id = ?`,
              item.id,
              creds.serverId,
              item.totalEpisodes > 0 ? item.totalEpisodes : null,
              audio.hasEnglish === null ? null : audio.hasEnglish ? 1 : 0,
              JSON.stringify(audio.languages || []),
              anime.id,
              userId
            );
          }

          if (item.type === 'movie') {
            if (item.played || item.playbackPositionSec > 0) {
              const ev = await upsertCanonicalWatchEvent({
                userId,
                anime,
                provider: 'emby',
                serverId: creds.serverId,
                libraryId: creds.libraryId,
                externalItemId: item.id,
                externalSeason: 1,
                externalEpisode: 1,
                episodeTitle: item.title,
                completed: item.played,
                playbackPositionSec: item.playbackPositionSec,
                durationSec: item.durationSec,
                watchedAt: item.lastPlayedAt,
                playCount: Math.max(1, item.playCount),
                dryRun,
              });
              if (ev.action === 'imported' || ev.action === 'would_import') stats.imported_count += 1;
              else if (ev.action === 'updated' || ev.action === 'would_update') stats.updated_count += 1;
              else if (ev.action === 'duplicate_prevented') stats.duplicates_prevented += 1;
              if (dryRun && stats.previews.length < 40) stats.previews.push(ev);
            }
          } else {
            for (const ep of episodes) {
              if (!ep.played && ep.playbackPositionSec <= 0) continue;
              const ev = await upsertCanonicalWatchEvent({
                userId,
                anime,
                provider: 'emby',
                serverId: creds.serverId,
                libraryId: creds.libraryId,
                externalItemId: ep.id,
                externalSeason: ep.seasonNumber,
                externalEpisode: ep.episodeNumber,
                episodeTitle: ep.title,
                completed: ep.played,
                playbackPositionSec: ep.playbackPositionSec,
                durationSec: ep.durationSec,
                watchedAt: ep.lastPlayedAt,
                playCount: Math.max(1, ep.playCount),
                dryRun,
              });
              if (ev.action === 'imported' || ev.action === 'would_import') stats.imported_count += 1;
              else if (ev.action === 'updated' || ev.action === 'would_update') stats.updated_count += 1;
              else if (ev.action === 'duplicate_prevented') stats.duplicates_prevented += 1;
              if (dryRun && stats.previews.length < 40) stats.previews.push(ev);
            }
          }

          if (!dryRun) {
            await reconcileAnimeProgressFromHistory(userId, anime.id);
            if (!wasAvailable && anime.watch_status === 'wishlist') {
              sendNotification({
                title: `Now on Emby: ${anime.title}`,
                body: `"${anime.title}" is now available in your Emby anime library.`,
                eventType: 'media_available',
                dedupeKey: `emby_available:${userId}:${anime.id}`,
              }).catch(() => {});
            }
          }
        } catch (err) {
          stats.failed_count += 1;
          stats.errors.push({ title: anime.title, error: err.message });
        }
      }

      // Mark removed Emby items unavailable without ever deleting watch history
      if (!dryRun) {
        for (const a of userAnime) {
          if (a.emby_available && !seenAnimeIds.has(a.id)) {
            await db.run(
              `UPDATE anime SET emby_available = 0, emby_last_synced_at = datetime('now') WHERE id = ? AND user_id = ?`,
              a.id,
              userId
            );
          }
        }
      }

      const summary = `${dryRun ? '[Dry Run] ' : ''}Emby synced ${stats.matched} shows (${stats.imported_count} imported, ${stats.updated_count} updated, ${stats.duplicates_prevented} duplicates prevented${stats.uncertain_queued ? `, ${stats.uncertain_queued} uncertain queued` : ''})`;

      if (!dryRun) {
        await finishSyncRun(runId, {
          status: stats.failed_count > 0 ? 'partial' : 'ok',
          ...stats,
          summary,
        });
        await upsertUserMediaServerLink(userId, 'emby', {
          server_id: creds.serverId,
          external_user_id: creds.embyUserId,
          last_synced_at: new Date().toISOString(),
          last_status: stats.failed_count > 0 ? 'partial' : 'ok',
          last_stats: stats,
          last_error: stats.errors[0]?.error || null,
        });
        await addSyncLog('emby', stats.failed_count > 0 ? 'partial' : 'ok', summary);
      }

      return { ok: true, dryRun, runId, summary, ...stats };
    } catch (err) {
      if (!dryRun && runId) {
        await finishSyncRun(runId, {
          status: 'error',
          ...stats,
          failed_count: stats.failed_count + 1,
          summary: err.message,
          errors: [...stats.errors, { error: err.message }],
        });
        await upsertUserMediaServerLink(userId, 'emby', {
          last_status: 'error',
          last_error: err.message,
        });
        await addSyncLog('emby', 'error', `Emby sync failed: ${err.message}`);
      }
      throw err;
    }
  })();

  if (!dryRun) {
    activeEmbySyncs.set(lockKey, promise);
    promise.finally(() => activeEmbySyncs.delete(lockKey));
  }
  return promise;
}

export async function getUnimportedEmbyItems(userId) {
  const creds = await resolveEmbyCredentialsForUser(userId);
  if (!creds || !creds.embyUserId) return [];
  const [embyItems, userAnime] = await Promise.all([
    fetchEmbyLibraryItems(creds),
    getAllAnimeForUser(userId),
  ]);
  return embyItems
    .filter((item) => !matchEmbyItemToAnime(item, userAnime).match)
    .map((item) => ({
      itemId: item.id,
      title: item.title,
      year: item.year,
      type: item.type,
      totalEpisodes: item.totalEpisodes,
      played: item.played,
    }));
}

export async function importEmbyItems(userId, itemIds = []) {
  const creds = await resolveEmbyCredentialsForUser(userId);
  if (!creds || !creds.embyUserId) throw new Error('Emby is not configured.');
  const wanted = new Set(itemIds.map(String));
  const embyItems = (await fetchEmbyLibraryItems(creds)).filter((i) => wanted.has(i.id));

  let imported = 0;
  for (const item of embyItems) {
    const details = await fetchExternalAnimeDetailsByTitle(item.title, item.year).catch(() => null);
    await db.run(
      `INSERT INTO anime (
         user_id, title, format, watch_status, release_year, episodes_total,
         genres, synopsis, poster_url, banner_url, mal_id, anilist_id, tvdb_id,
         emby_item_id, emby_server_id, emby_available, date_added
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, datetime('now'))`,
      userId,
      details?.title || item.title,
      details?.format || (item.type === 'movie' ? 'MOVIE' : 'TV'),
      item.played ? 'completed' : 'wishlist',
      details?.release_year || item.year,
      details?.episodes_total || (item.totalEpisodes || null),
      JSON.stringify(details?.genres || []),
      details?.synopsis || '',
      details?.poster_url || null,
      details?.banner_url || null,
      details?.mal_id || (item.providerIds?.mal ? Number(item.providerIds.mal) : null),
      details?.anilist_id || (item.providerIds?.anilist ? Number(item.providerIds.anilist) : null),
      item.providerIds?.tvdb ? Number(item.providerIds.tvdb) : null,
      item.id,
      creds.serverId
    );
    imported += 1;
  }
  if (imported > 0) {
    await syncEmbyForUser(userId, { triggerType: 'import' }).catch(() => {});
  }
  return { ok: true, imported };
}

export async function handleEmbyWebhook(payload, userId) {
  const event = String(payload?.Event || payload?.NotificationType || '').toLowerCase();
  if (!['item.markplayed', 'playback.stop', 'playback.scrobble', 'playback.progress'].some((e) => event.includes(e))) {
    return { ok: true, ignored: true, event };
  }
  const item = payload?.Item || payload || {};
  const seriesId = String(item.SeriesId || item.Id || '');
  const title = item.SeriesName || item.Name || '';
  const seasonNum = Number(item.ParentIndexNumber ?? 1);
  const epNum = Number(item.IndexNumber ?? 1);
  const posSec = ticksToSeconds(payload?.PlaybackInfo?.PositionTicks || item.UserData?.PlaybackPositionTicks);
  const durSec = ticksToSeconds(item.RunTimeTicks);
  const completed =
    event.includes('markplayed') ||
    event.includes('scrobble') ||
    Boolean(payload?.PlaybackInfo?.PlayedToCompletion) ||
    (durSec > 0 && posSec / durSec >= 0.9);

  const userAnime = await getAllAnimeForUser(userId);
  const matched =
    userAnime.find((a) => seriesId && a.emby_item_id === seriesId) ||
    matchEmbyItemToAnime(
      { id: seriesId, title, originalTitle: '', year: item.ProductionYear || null, providerIds: extractProviderIds(item) },
      userAnime
    ).match;

  if (!matched) {
    return { ok: true, ignored: true, reason: 'Anime not in user library' };
  }

  const ev = await upsertCanonicalWatchEvent({
    userId,
    anime: matched,
    provider: 'emby',
    serverId: String(payload?.Server?.Id || 'emby-webhook'),
    externalItemId: String(item.Id || seriesId),
    externalSeason: seasonNum,
    externalEpisode: epNum,
    episodeTitle: item.Name || '',
    completed,
    playbackPositionSec: posSec,
    durationSec: durSec,
    watchedAt: new Date().toISOString(),
    playCount: 1,
  });
  await reconcileAnimeProgressFromHistory(userId, matched.id);
  return { ok: true, animeId: matched.id, title: matched.title, ...ev };
}

export function buildEmbyDeepLink(anime, settings) {
  const base = normalizeBaseUrl(settings?.emby_client_base_url || settings?.emby_url);
  if (!base || !anime?.emby_item_id) return null;
  const serverParam = anime.emby_server_id ? `&serverId=${encodeURIComponent(anime.emby_server_id)}` : '';
  return {
    webUrl: `${base}/web/index.html#!/item?id=${encodeURIComponent(anime.emby_item_id)}${serverParam}`,
  };
}
