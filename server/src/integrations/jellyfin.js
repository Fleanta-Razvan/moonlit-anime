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
import { tokenJaccard } from '../mapping/canonical.js';
import {
  integrationHttpRequest,
  joinServiceUrl,
  normalizeServiceUrl,
  resolveInstancesForService,
  recordInstanceHealth,
  logMediaActivity,
  upsertSyncCursor,
  upsertMediaAvailabilityRecord,
  markRemovedMediaForServer,
  redactSecrets,
} from './core.js';

const activeJellyfinSyncs = new Map();

function normalizeBaseUrl(url) {
  return normalizeServiceUrl(url);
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

async function jellyfinRequest(baseUrl, apiKey, endpoint, options = {}, timeoutMs = 12000) {
  const url = joinServiceUrl(baseUrl, endpoint);
  return integrationHttpRequest({
    url,
    fieldName: 'jellyfin_url',
    method: options.method || 'GET',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      'X-Emby-Token': apiKey,
      Authorization: `MediaBrowser Client="Moonlit Anime", Device="Moonlit Server", DeviceId="moonlit-anime-homelab", Version="6.1.0", Token="${apiKey}"`,
      ...(options.headers || {}),
    },
    body: options.body,
    timeoutMs: options.timeoutMs || timeoutMs,
    allowInsecureTls: Boolean(options.allowInsecureTls),
    retries: options.retries ?? 1,
    expectJson: options.expectJson !== false,
  });
}

async function jellyfinFetchJson(baseUrl, apiKey, endpoint, options = {}, timeoutMs = 12000) {
  const res = await jellyfinRequest(baseUrl, apiKey, endpoint, options, timeoutMs);
  return res.data ?? {};
}

function normalizeResolution(height, width) {
  const h = Number(height || 0);
  const w = Number(width || 0);
  if (h >= 2000 || w >= 3800) return '4K';
  if (h >= 1000 || w >= 1900) return '1080p';
  if (h >= 680 || w >= 1200) return '720p';
  if (h > 0) return '480p';
  return '';
}

function normalizeVideoCodec(codec) {
  const c = String(codec || '').toLowerCase();
  if (!c) return '';
  if (c.includes('hevc') || c.includes('265')) return 'HEVC';
  if (c.includes('av1')) return 'AV1';
  if (c.includes('h264') || c.includes('264') || c === 'avc') return 'H.264';
  if (c.includes('vp9')) return 'VP9';
  return c.toUpperCase();
}

/**
 * Extracts full video, HDR, audio, subtitle, file path/size, accessibility & multi-version traits from a Jellyfin item.
 */
export function extractJellyfinMediaTraits(item) {
  const sources = Array.isArray(item?.MediaSources) ? item.MediaSources : [];
  const streams = Array.isArray(item?.MediaStreams) && item.MediaStreams.length > 0
    ? item.MediaStreams
    : sources.flatMap((ms) => (Array.isArray(ms.MediaStreams) ? ms.MediaStreams : []));

  const audioLanguages = new Set();
  const audioCodecs = new Set();
  const subtitleLanguages = new Set();
  let hasEnglish = false;
  let resolution = '';
  let videoCodec = '';
  let hdrFormat = '';

  for (const s of streams) {
    const type = String(s.Type || '').toLowerCase();
    if (type === 'video') {
      if (!resolution) resolution = normalizeResolution(s.Height, s.Width);
      if (!videoCodec) videoCodec = normalizeVideoCodec(s.Codec);
      const rangeType = String(s.VideoRangeType || '').toUpperCase();
      const range = String(s.VideoRange || '').toUpperCase();
      const disp = String(s.DisplayTitle || '').toLowerCase();
      if (rangeType.includes('DOVI') || disp.includes('dolby vision')) {
        hdrFormat = 'Dolby Vision';
      } else if (!hdrFormat && (rangeType.includes('HDR10PLUS') || disp.includes('hdr10+'))) {
        hdrFormat = 'HDR10+';
      } else if (!hdrFormat && (rangeType.includes('HDR10') || disp.includes('hdr10'))) {
        hdrFormat = 'HDR10';
      } else if (!hdrFormat && (range === 'HDR' || rangeType.includes('HLG') || disp.includes('hdr'))) {
        hdrFormat = 'HDR';
      } else if (!hdrFormat && Number(s.BitDepth) === 10) {
        hdrFormat = '10-bit';
      }
    } else if (type === 'audio') {
      if (s.Codec) audioCodecs.add(String(s.Codec).toUpperCase());
      const code = String(s.Language || '').toLowerCase();
      const title = String(s.DisplayTitle || s.Title || '').toLowerCase();
      if (code) audioLanguages.add(code);
      else if (title) audioLanguages.add(title);
      if (code === 'eng' || code === 'en' || title.includes('english') || /\beng\b/.test(title)) {
        hasEnglish = true;
      }
    } else if (type === 'subtitle') {
      const code = String(s.Language || '').toLowerCase();
      const title = String(s.DisplayTitle || s.Title || '').toLowerCase();
      if (code) subtitleLanguages.add(code);
      else if (title) subtitleLanguages.add(title);
    }
  }

  const primarySource = sources[0] || {};
  const filePath = String(primarySource.Path || item?.Path || '');
  const fileSizeBytes = Number(primarySource.Size || 0);
  const accessible = String(item?.LocationType || 'FileSystem').toLowerCase() !== 'virtual';
  const copyCount = Math.max(1, sources.length);

  return {
    hasEnglish: audioLanguages.size === 0 ? null : hasEnglish,
    languages: [...audioLanguages],
    audioLanguages: [...audioLanguages],
    audioCodecs: [...audioCodecs],
    subtitleLanguages: [...subtitleLanguages],
    resolution,
    videoCodec,
    hdrFormat,
    filePath,
    fileSizeBytes,
    accessible,
    copyCount,
  };
}

export async function testJellyfinConnection({ url, apiKey, allowInsecureTls = false }) {
  const cleanUrl = normalizeBaseUrl(url);
  if (!cleanUrl || !apiKey) {
    throw new Error('Jellyfin URL and API Key are required.');
  }

  const infoRes = await jellyfinRequest(cleanUrl, apiKey, '/System/Info', { allowInsecureTls, retries: 0 });
  const info = infoRes.data || {};
  const usersRaw = await jellyfinFetchJson(cleanUrl, apiKey, '/Users', { allowInsecureTls, retries: 0 }).catch(() => []);
  const users = (Array.isArray(usersRaw) ? usersRaw : []).map((u) => ({
    id: String(u.Id),
    name: u.Name || '',
    isAdmin: Boolean(u.Policy?.IsAdministrator),
  }));

  const foldersRaw = await jellyfinFetchJson(cleanUrl, apiKey, '/Library/VirtualFolders', {
    allowInsecureTls,
    retries: 0,
  }).catch(() => []);
  let libraries = (Array.isArray(foldersRaw) ? foldersRaw : []).map((f) => ({
    id: String(f.ItemId || f.Name),
    title: f.Name || 'Library',
    type: f.CollectionType || 'mixed',
    itemCount: null,
  }));

  if (users[0]?.id) {
    const views = await jellyfinFetchJson(
      cleanUrl,
      apiKey,
      `/Users/${encodeURIComponent(users[0].id)}/Views`,
      { allowInsecureTls, retries: 0 }
    ).catch(() => null);
    if (Array.isArray(views?.Items) && views.Items.length > 0) {
      libraries = views.Items.map((v) => ({
        id: String(v.Id),
        title: v.Name || 'Library',
        type: v.CollectionType || v.Type || 'mixed',
        itemCount: v.ChildCount !== undefined ? Number(v.ChildCount) : null,
      }));
    }
  }

  return {
    ok: true,
    serverId: String(info?.Id || ''),
    serverName: info?.ServerName || 'Jellyfin',
    serverVersion: info?.Version || '',
    latencyMs: infoRes.latencyMs,
    users,
    libraries,
  };
}

export async function getJellyfinActiveSessions({ url, apiKey, allowInsecureTls = false }) {
  try {
    const list = await jellyfinFetchJson(url, apiKey, '/Sessions', {
      allowInsecureTls,
      timeoutMs: 6000,
      retries: 0,
    });
    if (!Array.isArray(list)) return [];
    return list
      .filter((s) => s.NowPlayingItem)
      .map((s) => {
        const item = s.NowPlayingItem;
        const pos = Number(s.PlayState?.PositionTicks || 0);
        const dur = Number(item.RunTimeTicks || 0);
        return {
          sessionKey: String(s.Id || ''),
          provider: 'jellyfin',
          user: s.UserName || 'Unknown',
          title: item.Name || '',
          seriesTitle: item.SeriesName || (item.Type === 'Movie' ? item.Name : ''),
          seasonNumber: item.ParentIndexNumber !== undefined ? Number(item.ParentIndexNumber) : null,
          episodeNumber: item.IndexNumber !== undefined ? Number(item.IndexNumber) : null,
          type: String(item.Type || 'Episode').toLowerCase(),
          state: s.PlayState?.IsPaused ? 'paused' : 'playing',
          client: s.Client || s.DeviceName || 'Jellyfin Client',
          progressPct: dur > 0 ? Math.min(100, Math.round((pos / dur) * 100)) : 0,
          transcoding: String(s.PlayState?.PlayMethod || '').toLowerCase() === 'transcode',
        };
      });
  } catch {
    return [];
  }
}

export async function getJellyfinServerDiagnostics(instance) {
  try {
    const conn = await testJellyfinConnection({
      url: instance.url,
      apiKey: instance.secret,
      allowInsecureTls: instance.allow_insecure_tls,
    });
    const [activeSessions, tasks] = await Promise.all([
      getJellyfinActiveSessions({
        url: instance.url,
        apiKey: instance.secret,
        allowInsecureTls: instance.allow_insecure_tls,
      }),
      jellyfinFetchJson(instance.url, instance.secret, '/ScheduledTasks', {
        allowInsecureTls: instance.allow_insecure_tls,
        timeoutMs: 5000,
        retries: 0,
      }).catch(() => []),
    ]);

    const scanTask = (Array.isArray(tasks) ? tasks : []).find((t) =>
      /scan media library/i.test(String(t.Name || t.Key || ''))
    );

    if (instance.id > 0) {
      await recordInstanceHealth(instance.id, {
        status: 'ok',
        version: conn.serverVersion,
        latencyMs: conn.latencyMs,
        error: null,
      });
    }

    return {
      ok: true,
      provider: 'jellyfin',
      instanceId: instance.id,
      name: instance.name,
      url: instance.url,
      serverId: conn.serverId,
      serverName: conn.serverName,
      serverVersion: conn.serverVersion,
      latencyMs: conn.latencyMs,
      libraries: conn.libraries,
      usersCount: conn.users.length,
      scanning: String(scanTask?.State || '').toLowerCase() === 'running',
      scanProgressPct: scanTask?.CurrentProgressPercentage ?? null,
      activeSessions,
      permissionsOk: conn.users.length > 0,
      error: null,
    };
  } catch (err) {
    const cleanErr = redactSecrets(err.message);
    if (instance.id > 0) {
      await recordInstanceHealth(instance.id, { status: 'error', error: cleanErr });
    }
    return {
      ok: false,
      provider: 'jellyfin',
      instanceId: instance.id,
      name: instance.name,
      url: instance.url,
      serverId: instance.config?.serverId || '',
      serverVersion: instance.server_version || '',
      latencyMs: err.latencyMs ?? null,
      libraries: [],
      usersCount: 0,
      scanning: false,
      activeSessions: [],
      permissionsOk: false,
      error: cleanErr,
    };
  }
}

export async function refreshJellyfinLibrary({
  url,
  apiKey,
  libraryId = '',
  allowInsecureTls = false,
  userId = null,
  instanceId = 0,
}) {
  if (!url || !apiKey) throw new Error('Jellyfin URL and API key are required.');
  const endpoint = libraryId
    ? `/Items/${encodeURIComponent(libraryId)}/Refresh?Recursive=true&MetadataRefreshMode=Default&ImageRefreshMode=Default`
    : '/Library/Refresh';
  const res = await jellyfinRequest(url, apiKey, endpoint, {
    method: 'POST',
    allowInsecureTls,
    expectJson: false,
    timeoutMs: 8000,
  });
  await logMediaActivity({
    userId,
    eventType: 'library_refreshed',
    provider: 'jellyfin',
    instanceId,
    title: libraryId ? `Jellyfin Library Refresh (${libraryId})` : 'Jellyfin Full Library Refresh',
    detail: `Triggered Jellyfin library refresh (${res.latencyMs}ms)`,
  });
  return { ok: true, latencyMs: res.latencyMs };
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

export async function fetchJellyfinLibraryItems({ url, apiKey, jfUserId, libraryId, allowInsecureTls = false }) {
  const qs = new URLSearchParams({
    Recursive: 'true',
    IncludeItemTypes: 'Series,Movie',
    Fields:
      'ProviderIds,OriginalTitle,ProductionYear,MediaStreams,MediaSources,Path,UserData,ChildCount,RecursiveItemCount,LocationType',
  });
  if (libraryId) qs.set('ParentId', libraryId);
  const data = await jellyfinFetchJson(
    url,
    apiKey,
    `/Users/${encodeURIComponent(jfUserId)}/Items?${qs.toString()}`,
    { allowInsecureTls },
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
    traits: extractJellyfinMediaTraits(item),
  }));
}

async function fetchJellyfinSeriesEpisodes({ url, apiKey, jfUserId, seriesId, allowInsecureTls = false }) {
  const qs = new URLSearchParams({
    UserId: jfUserId,
    Fields: 'ProviderIds,MediaStreams,MediaSources,Path,UserData,Overview,LocationType',
  });
  const data = await jellyfinFetchJson(
    url,
    apiKey,
    `/Shows/${encodeURIComponent(seriesId)}/Episodes?${qs.toString()}`,
    { allowInsecureTls },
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
    traits: extractJellyfinMediaTraits(ep),
  }));
}

/**
 * Watch-state write-back from Moonlit Anime -> Jellyfin (`POST /Users/{uid}/PlayedItems/{itemId}`).
 */
export async function scrobbleJellyfinProgress(anime, targetEpisodes, userId, instanceOverride = null) {
  let inst = instanceOverride;
  if (!inst) {
    const all = await resolveInstancesForService('jellyfin');
    inst = all[0] || null;
  }
  if (!inst || !anime?.jellyfin_item_id) return { skipped: true };

  const settings = await getIntegrationSettings();
  const { jfUserId } = await resolveJellyfinUserIdForMoonlitUser(userId, settings, inst);
  if (!jfUserId) return { skipped: true, reason: 'No Jellyfin user ID linked' };

  try {
    if ((anime.format || '').toUpperCase() === 'MOVIE') {
      if (targetEpisodes >= 1) {
        await jellyfinRequest(
          inst.url,
          inst.secret,
          `/Users/${encodeURIComponent(jfUserId)}/PlayedItems/${encodeURIComponent(anime.jellyfin_item_id)}`,
          { method: 'POST', allowInsecureTls: inst.allow_insecure_tls, expectJson: false }
        );
      }
      return { ok: true, markedPlayed: targetEpisodes >= 1 ? 1 : 0 };
    }

    const episodes = await fetchJellyfinSeriesEpisodes({
      url: inst.url,
      apiKey: inst.secret,
      jfUserId,
      seriesId: anime.jellyfin_item_id,
      allowInsecureTls: inst.allow_insecure_tls,
    });
    const regular = episodes
      .filter((ep) => ep.seasonNumber > 0)
      .sort((a, b) => a.seasonNumber - b.seasonNumber || a.episodeNumber - b.episodeNumber);

    let markedPlayed = 0;
    for (let i = 0; i < Math.min(targetEpisodes, regular.length); i += 1) {
      const ep = regular[i];
      if (!ep.played) {
        await jellyfinRequest(
          inst.url,
          inst.secret,
          `/Users/${encodeURIComponent(jfUserId)}/PlayedItems/${encodeURIComponent(ep.id)}`,
          { method: 'POST', allowInsecureTls: inst.allow_insecure_tls, expectJson: false, timeoutMs: 8000 }
        ).catch(() => {});
        markedPlayed += 1;
      }
    }
    return { ok: true, markedPlayed };
  } catch (err) {
    return { ok: false, error: redactSecrets(err.message) };
  }
}

function matchJellyfinItemWithConfidence(jfItem, animeList) {
  const byId = animeList.find((a) => a.jellyfin_item_id === jfItem.id);
  if (byId) return { match: byId, confidence: 1.0, reason: 'exact_jellyfin_id' };

  const p = jfItem.providerIds;
  if (p.anilist) {
    const hit = animeList.find((a) => a.anilist_id && String(a.anilist_id) === String(p.anilist));
    if (hit) return { match: hit, confidence: 0.99, reason: 'anilist_id' };
  }
  if (p.mal) {
    const hit = animeList.find((a) => a.mal_id && String(a.mal_id) === String(p.mal));
    if (hit) return { match: hit, confidence: 0.99, reason: 'mal_id' };
  }
  if (p.anidb) {
    const hit = animeList.find((a) => a.anidb_id && String(a.anidb_id) === String(p.anidb));
    if (hit) return { match: hit, confidence: 0.98, reason: 'anidb_id' };
  }
  if (p.tvdb) {
    const hit = animeList.find((a) => a.tvdb_id && String(a.tvdb_id) === String(p.tvdb));
    if (hit) return { match: hit, confidence: 0.95, reason: 'tvdb_id' };
  }
  if (p.imdb) {
    const hit = animeList.find((a) => a.imdb_id && a.imdb_id === p.imdb);
    if (hit) return { match: hit, confidence: 0.95, reason: 'imdb_id' };
  }
  if (p.tmdb) {
    const hit = animeList.find((a) => a.tmdb_id && String(a.tmdb_id) === String(p.tmdb));
    if (hit) return { match: hit, confidence: 0.95, reason: 'tmdb_id' };
  }

  const jTitles = [normalizeTitle(jfItem.title), normalizeTitle(jfItem.originalTitle)].filter(Boolean);
  let best = null;
  let bestScore = 0;

  for (const a of animeList) {
    const names = [a.title, ...(a.alt_titles || [])].filter(Boolean);
    const aTitles = names.map(normalizeTitle).filter(Boolean);
    if (jTitles.some((jt) => aTitles.includes(jt))) {
      if (!jfItem.year || !a.release_year || Math.abs(jfItem.year - a.release_year) <= 1) {
        return { match: a, confidence: 0.92, reason: 'exact_title' };
      }
    }
    for (const candidate of names) {
      const sim = Math.max(
        tokenJaccard(candidate, jfItem.title),
        jfItem.originalTitle ? tokenJaccard(candidate, jfItem.originalTitle) : 0
      );
      const yearBonus = a.release_year && jfItem.year && Math.abs(a.release_year - jfItem.year) <= 1 ? 0.08 : 0;
      const total = Math.min(0.95, sim + yearBonus);
      if (total > bestScore) {
        bestScore = total;
        best = a;
      }
    }
  }

  if (best && bestScore >= 0.82) {
    return { match: best, confidence: Number(bestScore.toFixed(2)), reason: 'high_confidence_title' };
  }
  if (best && bestScore >= 0.5) {
    return {
      match: null,
      uncertainCandidate: best,
      confidence: Number(bestScore.toFixed(2)),
      reason: 'ambiguous_jellyfin_title_similarity',
    };
  }
  return { match: null, confidence: 0, reason: 'no_match' };
}

function matchJellyfinItemToAnime(jfItem, animeList) {
  return matchJellyfinItemWithConfidence(jfItem, animeList).match;
}

export async function syncJellyfinForUser(
  userId,
  { triggerType = 'manual', dryRun = false, instanceId = null } = {}
) {
  const lockKey = `${userId}:${instanceId ?? 'all'}`;
  if (!dryRun && activeJellyfinSyncs.has(lockKey)) {
    return activeJellyfinSyncs.get(lockKey);
  }
  const run = runJellyfinSyncForUser(userId, { triggerType, dryRun, instanceId }).finally(() => {
    if (!dryRun) activeJellyfinSyncs.delete(lockKey);
  });
  if (!dryRun) activeJellyfinSyncs.set(lockKey, run);
  return run;
}

async function resolveJellyfinUserIdForMoonlitUser(userId, settings, instance = null) {
  const link = await getUserMediaServerLink(userId, 'jellyfin');
  if (link?.external_user_id) return { jfUserId: link.external_user_id, link };
  if (instance?.config?.userId || instance?.config?.user_id) {
    return { jfUserId: instance.config.userId || instance.config.user_id, link };
  }
  if (settings.jellyfin_user_id) return { jfUserId: settings.jellyfin_user_id, link };
  return { jfUserId: '', link };
}

async function syncSingleJellyfinInstance(userId, instance, settings, animeList, { dryRun }) {
  const url = instance.url;
  const apiKey = instance.secret;
  const allowInsecureTls = Boolean(instance.allow_insecure_tls);
  const libraryId = instance.config?.libraryId || instance.config?.library_id || '';
  const { jfUserId } = await resolveJellyfinUserIdForMoonlitUser(userId, settings, instance);

  if (!jfUserId) {
    throw new Error(`Jellyfin user ID is required for "${instance.name}".`);
  }

  let serverId = instance.config?.serverId || instance.config?.server_id || '';
  let serverVersion = instance.server_version || '';
  let latencyMs = null;

  const infoRes = await jellyfinRequest(url, apiKey, '/System/Info', { allowInsecureTls }).catch(() => null);
  if (infoRes) {
    latencyMs = infoRes.latencyMs;
    if (!serverId) serverId = String(infoRes.data?.Id || `jellyfin-${instance.id}`);
    serverVersion = infoRes.data?.Version || serverVersion;
  } else if (!serverId) {
    serverId = `jellyfin-${instance.id}`;
  }

  const jfItems = await fetchJellyfinLibraryItems({ url, apiKey, jfUserId, libraryId, allowInsecureTls });
  const matchedIds = new Set();
  const seenExternalIds = new Set();

  const stats = {
    totalJellyfinItems: jfItems.length,
    matchedCount: 0,
    enAudioVerified: 0,
    newlyAvailable: 0,
    newlyIndexedItems: 0,
    removedCount: 0,
    inaccessibleCount: 0,
    duplicateMediaCount: 0,
    uncertain_queued: 0,
    imported_count: 0,
    updated_count: 0,
    skipped_count: 0,
    duplicates_prevented: 0,
    failed_count: 0,
    errors: [],
    previews: [],
  };

  for (const item of jfItems) {
    const matchRes = matchJellyfinItemWithConfidence(item, animeList);
    const anime = matchRes.match;
    if (!anime) {
      stats.skipped_count += 1;
      seenExternalIds.add(item.id);
      if (!dryRun) {
        await upsertMediaAvailabilityRecord({
          userId,
          animeId: null,
          provider: 'jellyfin',
          instanceId: instance.id,
          serverId,
          libraryId,
          externalItemId: item.id,
          mediaType: item.type === 'movie' ? 'movie' : 'show',
          seasonNumber: 1,
          episodeNumber: 1,
          title: item.title,
          filePath: item.traits?.filePath || '',
          fileSizeBytes: item.traits?.fileSizeBytes || 0,
          resolution: item.traits?.resolution || '',
          videoCodec: item.traits?.videoCodec || '',
          audioCodecs: item.traits?.audioCodecs || [],
          audioLanguages: item.traits?.audioLanguages || [],
          subtitleLanguages: item.traits?.subtitleLanguages || [],
          hdrFormat: item.traits?.hdrFormat || '',
          accessible: item.traits?.accessible ?? true,
          copyCount: item.traits?.copyCount || 1,
        }).catch(() => {});

        if (matchRes.uncertainCandidate) {
          await db
            .run(
              `INSERT INTO uncertain_matches (
                 user_id, provider, external_item_id, external_title, external_year,
                 candidate_anime_id, confidence, reason, payload_json, status
               ) VALUES (?, 'jellyfin', ?, ?, ?, ?, ?, ?, ?, 'pending')
               ON CONFLICT(user_id, provider, external_item_id) DO UPDATE SET
                 candidate_anime_id = excluded.candidate_anime_id,
                 confidence = excluded.confidence,
                 reason = excluded.reason`,
              userId,
              item.id,
              item.title,
              item.year,
              matchRes.uncertainCandidate.id,
              matchRes.confidence,
              matchRes.reason,
              JSON.stringify({ providerIds: item.providerIds, type: item.type, serverId })
            )
            .catch(() => {});
          stats.uncertain_queued += 1;
        }
      }
      continue;
    }

    matchedIds.add(anime.id);
    stats.matchedCount += 1;

    try {
      let audio = item.traits || extractJellyfinMediaTraits(item);
      let watchedCount = 0;
      let totalEpisodes = item.totalEpisodes || null;

      if (item.type === 'movie') {
        seenExternalIds.add(item.id);
        if (!audio.accessible) stats.inaccessibleCount += 1;
        if (audio.copyCount > 1) stats.duplicateMediaCount += 1;

        if (!dryRun) {
          const availRes = await upsertMediaAvailabilityRecord({
            userId,
            animeId: anime.id,
            provider: 'jellyfin',
            instanceId: instance.id,
            serverId,
            libraryId,
            externalItemId: item.id,
            mediaType: 'movie',
            seasonNumber: 1,
            episodeNumber: 1,
            title: item.title,
            filePath: audio.filePath,
            fileSizeBytes: audio.fileSizeBytes,
            resolution: audio.resolution,
            videoCodec: audio.videoCodec,
            audioCodecs: audio.audioCodecs,
            audioLanguages: audio.audioLanguages,
            subtitleLanguages: audio.subtitleLanguages,
            hdrFormat: audio.hdrFormat,
            accessible: audio.accessible,
            copyCount: audio.copyCount,
          });
          if (availRes.isNew) stats.newlyIndexedItems += 1;
        }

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
          allowInsecureTls,
        });
        if (episodes.length > 0) {
          const regularEps = episodes.filter((e) => e.seasonNumber > 0);
          totalEpisodes = regularEps.length || episodes.length;
          watchedCount = regularEps.filter((e) => e.played).length;
          if (audio.hasEnglish === null && episodes[0]?.traits) {
            audio = episodes[0].traits;
          }
        }

        for (const ep of episodes) {
          seenExternalIds.add(ep.id);
          const t = ep.traits || audio;
          if (!t.accessible) stats.inaccessibleCount += 1;
          if (t.copyCount > 1) stats.duplicateMediaCount += 1;
          if (!dryRun) {
            const availRes = await upsertMediaAvailabilityRecord({
              userId,
              animeId: anime.id,
              provider: 'jellyfin',
              instanceId: instance.id,
              serverId,
              libraryId,
              externalItemId: ep.id,
              parentExternalId: item.id,
              mediaType: ep.seasonNumber === 0 ? 'special' : 'episode',
              seasonNumber: ep.seasonNumber,
              episodeNumber: ep.episodeNumber,
              title: ep.title,
              filePath: t.filePath,
              fileSizeBytes: t.fileSizeBytes,
              resolution: t.resolution || audio.resolution,
              videoCodec: t.videoCodec || audio.videoCodec,
              audioCodecs: t.audioCodecs?.length ? t.audioCodecs : audio.audioCodecs,
              audioLanguages: t.audioLanguages?.length ? t.audioLanguages : audio.audioLanguages,
              subtitleLanguages: t.subtitleLanguages?.length ? t.subtitleLanguages : audio.subtitleLanguages,
              hdrFormat: t.hdrFormat || audio.hdrFormat,
              accessible: t.accessible,
              copyCount: t.copyCount || 1,
            });
            if (availRes.isNew) stats.newlyIndexedItems += 1;
          }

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

      if (audio.hasEnglish === true) stats.enAudioVerified += 1;
      if (dryRun) continue;

      const reconciled = await reconcileAnimeProgressFromHistory(userId, anime.id);
      const nextWatched = reconciled?.episodes_watched ?? anime.episodes_watched;
      const nextStatus = reconciled?.watch_status ?? anime.watch_status;

      // Write-back Moonlit progress to Jellyfin when Moonlit is ahead (non-dropped)
      if (nextWatched > watchedCount && nextStatus !== 'dropped') {
        await scrobbleJellyfinProgress({ ...anime, jellyfin_item_id: item.id }, nextWatched, userId, instance);
      }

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
        stats.newlyAvailable += 1;
        sendNotification({
          eventType: 'plex_available',
          title: `Now on Jellyfin: ${anime.title}`,
          body: `${anime.title} is now available in your Jellyfin library.`,
          imageUrl: anime.poster_url || '',
        }).catch(() => {});
        await logMediaActivity({
          userId,
          eventType: 'media_indexed',
          provider: 'jellyfin',
          instanceId: instance.id,
          animeId: anime.id,
          title: `Indexed on Jellyfin: ${anime.title}`,
          detail: `${audio.resolution || 'Media'} · ${audio.videoCodec || 'Video'} · ${audio.audioLanguages.join('/') || 'Audio'}`,
        });
      }

      await db.run(
        `UPDATE anime SET
           jellyfin_item_id = COALESCE(jellyfin_item_id, @jellyfin_item_id),
           jellyfin_server_id = COALESCE(jellyfin_server_id, @jellyfin_server_id),
           jellyfin_available = 1,
           jellyfin_watched_count = CASE WHEN @jellyfin_watched_count > jellyfin_watched_count THEN @jellyfin_watched_count ELSE jellyfin_watched_count END,
           jellyfin_total_episodes = COALESCE(@jellyfin_total_episodes, jellyfin_total_episodes),
           jellyfin_has_en_audio = COALESCE(@jellyfin_has_en_audio, jellyfin_has_en_audio),
           jellyfin_audio_languages = CASE WHEN @jellyfin_audio_languages != '[]' THEN @jellyfin_audio_languages ELSE jellyfin_audio_languages END,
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
      stats.errors.push({
        title: item.title,
        itemId: item.id,
        instance: instance.name,
        error: redactSecrets(itemErr.message),
      });
    }
  }

  if (!dryRun) {
    stats.removedCount = await markRemovedMediaForServer({
      userId,
      provider: 'jellyfin',
      serverId,
      libraryId,
      seenExternalIds,
    });
    await upsertSyncCursor(userId, 'jellyfin', instance.id, libraryId, {
      cursorValue: new Date().toISOString(),
      isFullReconcile: true,
      itemsSeen: jfItems.length,
      itemsAdded: stats.newlyIndexedItems,
      itemsRemoved: stats.removedCount,
      latencyMs,
    });
  }

  if (!dryRun && instance.id > 0) {
    await recordInstanceHealth(instance.id, {
      status: stats.failed_count > 0 ? 'partial' : 'ok',
      version: serverVersion,
      latencyMs,
      error: stats.errors[0]?.error || null,
    });
  }

  return { serverId, jfUserId, serverVersion, latencyMs, matchedIds, stats };
}

async function runJellyfinSyncForUser(userId, { triggerType = 'manual', dryRun = false, instanceId = null } = {}) {
  const settings = await getIntegrationSettings();
  const instances = await resolveInstancesForService('jellyfin', { instanceId });
  if (instances.length === 0) {
    throw new Error('Jellyfin is not configured yet (URL, API Key, and Jellyfin User required).');
  }

  const link = await getUserMediaServerLink(userId, 'jellyfin');
  if (link && !link.enabled && triggerType === 'scheduled') {
    return { ok: true, skipped: true, summary: 'Jellyfin sync disabled for this user.' };
  }

  const runId = dryRun
    ? null
    : await createSyncRun({
        userId,
        provider: 'jellyfin',
        serverId: instances[0]?.config?.serverId || 'jellyfin-multi',
        triggerType,
      });

  const combined = {
    totalJellyfinItems: 0,
    matchedCount: 0,
    enAudioVerified: 0,
    newlyAvailable: 0,
    newlyIndexedItems: 0,
    removedCount: 0,
    inaccessibleCount: 0,
    duplicateMediaCount: 0,
    uncertain_queued: 0,
    imported_count: 0,
    updated_count: 0,
    skipped_count: 0,
    duplicates_prevented: 0,
    failed_count: 0,
    errors: [],
    previews: [],
    instancesSynced: [],
  };

  try {
    const animeList = await getAllAnimeForUser(userId);
    const allMatchedIds = new Set();
    let anyInstanceSucceeded = false;
    let firstFatalError = null;
    let primaryServerId = instances[0]?.config?.serverId || '';
    let primaryJfUserId = '';

    for (const inst of instances) {
      try {
        const res = await syncSingleJellyfinInstance(userId, inst, settings, animeList, { dryRun });
        anyInstanceSucceeded = true;
        if (!primaryServerId) primaryServerId = res.serverId;
        if (!primaryJfUserId) primaryJfUserId = res.jfUserId;
        for (const id of res.matchedIds) allMatchedIds.add(id);

        combined.totalJellyfinItems += res.stats.totalJellyfinItems;
        combined.matchedCount += res.stats.matchedCount;
        combined.enAudioVerified += res.stats.enAudioVerified;
        combined.newlyAvailable += res.stats.newlyAvailable;
        combined.newlyIndexedItems += res.stats.newlyIndexedItems;
        combined.removedCount += res.stats.removedCount;
        combined.inaccessibleCount += res.stats.inaccessibleCount;
        combined.duplicateMediaCount += res.stats.duplicateMediaCount;
        combined.uncertain_queued += res.stats.uncertain_queued;
        combined.imported_count += res.stats.imported_count;
        combined.updated_count += res.stats.updated_count;
        combined.skipped_count += res.stats.skipped_count;
        combined.duplicates_prevented += res.stats.duplicates_prevented;
        combined.failed_count += res.stats.failed_count;
        combined.errors.push(...res.stats.errors);
        if (combined.previews.length < 40) {
          combined.previews.push(...res.stats.previews.slice(0, 40 - combined.previews.length));
        }
        combined.instancesSynced.push({
          instanceId: inst.id,
          name: inst.name,
          serverId: res.serverId,
          ok: true,
          latencyMs: res.latencyMs,
          matchedCount: res.stats.matchedCount,
          totalItems: res.stats.totalJellyfinItems,
        });
      } catch (instErr) {
        if (!firstFatalError) firstFatalError = instErr;
        const cleanMsg = redactSecrets(instErr.message);
        combined.failed_count += 1;
        combined.errors.push({ instance: inst.name, error: cleanMsg });
        combined.instancesSynced.push({
          instanceId: inst.id,
          name: inst.name,
          ok: false,
          error: cleanMsg,
        });
        if (!dryRun && inst.id > 0) {
          await recordInstanceHealth(inst.id, { status: 'error', error: cleanMsg });
        }
      }
    }

    if (!anyInstanceSucceeded && firstFatalError) {
      throw firstFatalError;
    }

    if (!dryRun && instanceId === null && combined.instancesSynced.every((i) => i.ok)) {
      for (const a of animeList) {
        if (a.jellyfin_available && !allMatchedIds.has(a.id)) {
          await db.run(
            `UPDATE anime SET jellyfin_available = 0, updated_at = datetime('now') WHERE id = ?`,
            a.id
          );
        }
      }
    }

    const summary = `${dryRun ? '[Dry Run] ' : ''}Matched ${combined.matchedCount}/${combined.totalJellyfinItems} Jellyfin items across ${combined.instancesSynced.length} server(s) · ${combined.imported_count} imported · ${combined.updated_count} updated · ${combined.duplicates_prevented} duplicates prevented · ${combined.enAudioVerified} EN audio verified`;
    const finalStatus = combined.failed_count > 0 ? 'partial' : 'ok';

    if (!dryRun) {
      await finishSyncRun(runId, { ...combined, status: finalStatus, summary });
      await upsertUserMediaServerLink(userId, 'jellyfin', {
        server_id: primaryServerId,
        external_user_id: primaryJfUserId,
        last_synced_at: new Date().toISOString(),
        last_status: finalStatus,
        last_stats: {
          ...combined,
          totalItems: combined.totalJellyfinItems,
        },
        last_error: combined.errors[0]?.error || null,
      });
      await addSyncLog('jellyfin', finalStatus === 'ok' ? 'ok' : 'error', summary);
      await logMediaActivity({
        userId,
        eventType: finalStatus === 'ok' ? 'watch_history_synced' : 'sync_failed',
        provider: 'jellyfin',
        title: `Jellyfin Sync (${triggerType})`,
        detail: summary,
        severity: finalStatus === 'ok' ? 'info' : 'warning',
      });
    }

    return {
      ok: true,
      dryRun,
      runId,
      unmatchedCount: Math.max(0, combined.totalJellyfinItems - combined.matchedCount),
      ...combined,
      summary,
    };
  } catch (err) {
    const cleanErr = redactSecrets(err.message);
    if (!dryRun && runId) {
      await finishSyncRun(runId, {
        ...combined,
        status: 'error',
        failed_count: combined.failed_count + 1,
        errors: [...combined.errors, { error: cleanErr }],
        summary: cleanErr,
      });
      await upsertUserMediaServerLink(userId, 'jellyfin', {
        last_status: 'error',
        last_error: cleanErr,
      }).catch(() => {});
      await addSyncLog('jellyfin', 'error', cleanErr);
      await logMediaActivity({
        userId,
        eventType: 'sync_failed',
        provider: 'jellyfin',
        title: 'Jellyfin Sync Failed',
        detail: cleanErr,
        severity: 'error',
      });
    }
    throw err;
  }
}

/**
 * Strictly idempotent Jellyfin webhook handler (compatible with Jellyfin Webhook Plugin payloads).
 */
export async function handleJellyfinWebhook(payload, userId) {
  const notifType = String(payload?.NotificationType || payload?.Event || '');
  if (!['PlaybackStart', 'PlaybackStop', 'PlaybackProgress', 'UserDataSaved', 'MarkPlayed', 'ItemAdded'].includes(notifType)) {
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

  if (notifType === 'ItemAdded') {
    await upsertMediaAvailabilityRecord({
      userId,
      animeId: anime.id,
      provider: 'jellyfin',
      serverId,
      libraryId: String(payload?.LibraryId || ''),
      externalItemId: String(payload?.ItemId || `${seriesId}:${seasonNumber}:${episodeNumber}`),
      parentExternalId: seriesId || null,
      mediaType: isMovie ? 'movie' : seasonNumber === 0 ? 'special' : 'episode',
      seasonNumber,
      episodeNumber,
      title: payload?.Name || '',
      accessible: true,
    });
    await logMediaActivity({
      userId,
      eventType: 'episode_added',
      provider: 'jellyfin',
      animeId: anime.id,
      title: `Added to Jellyfin: ${anime.title}`,
      detail: isMovie ? 'Movie indexed' : `S${seasonNumber}E${episodeNumber}`,
    });
    return { ok: true, matched: true, animeId: anime.id, event: notifType, action: 'indexed' };
  }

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

  if (ev.action !== 'stale_ignored') {
    await reconcileAnimeProgressFromHistory(userId, anime.id);
    if (completed) {
      await logMediaActivity({
        userId,
        eventType: 'playback_completed',
        provider: 'jellyfin',
        animeId: anime.id,
        title: `Completed on Jellyfin: ${anime.title}`,
        detail: isMovie ? 'Movie completed' : `S${seasonNumber}E${episodeNumber}`,
      });
    }
  }
  return { ok: true, matched: true, animeId: anime.id, event: notifType, ...ev };
}

export async function getUnimportedJellyfinItems(userId, { instanceId = null } = {}) {
  const settings = await getIntegrationSettings();
  const instances = await resolveInstancesForService('jellyfin', { instanceId });
  const inst = instances[0];
  if (!inst) throw new Error('Jellyfin is not configured.');
  const { jfUserId } = await resolveJellyfinUserIdForMoonlitUser(userId, settings, inst);
  if (!jfUserId) throw new Error('Jellyfin user is not configured.');

  const jfItems = await fetchJellyfinLibraryItems({
    url: inst.url,
    apiKey: inst.secret,
    jfUserId,
    libraryId: inst.config?.libraryId || '',
    allowInsecureTls: inst.allow_insecure_tls,
  });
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

export async function importJellyfinItems(userId, itemIds, { instanceId = null } = {}) {
  const settings = await getIntegrationSettings();
  const instances = await resolveInstancesForService('jellyfin', { instanceId });
  const inst = instances[0];
  if (!inst) throw new Error('Jellyfin is not configured.');
  const { jfUserId } = await resolveJellyfinUserIdForMoonlitUser(userId, settings, inst);
  if (!jfUserId) throw new Error('Jellyfin user is not configured.');

  const url = inst.url;
  const apiKey = inst.secret;
  const libraryId = inst.config?.libraryId || '';
  const allowInsecureTls = inst.allow_insecure_tls;

  const info = await jellyfinFetchJson(url, apiKey, '/System/Info', { allowInsecureTls }).catch(() => null);
  const serverId = inst.config?.serverId || String(info?.Id || 'jellyfin-default');
  const jfItems = await fetchJellyfinLibraryItems({ url, apiKey, jfUserId, libraryId, allowInsecureTls });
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
      const eps = await fetchJellyfinSeriesEpisodes({
        url,
        apiKey,
        jfUserId,
        seriesId: item.id,
        allowInsecureTls,
      }).catch(() => []);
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
    await logMediaActivity({
      userId,
      eventType: 'anime_added',
      provider: 'jellyfin',
      instanceId: inst.id,
      animeId,
      title: `Imported from Jellyfin: ${meta?.title || item.title}`,
      detail: `${item.totalEpisodes || 0} episode(s)`,
    });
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
