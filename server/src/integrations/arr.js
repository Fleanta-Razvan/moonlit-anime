import db, { getIntegrationSettings, getAllAnimeForUser, addSyncLog, safeJsonParse } from '../db.js';
import { validateOutboundUrl } from '../security.js';
import {
  resolveOrCreateCanonicalIdentity,
  generateEpisodeMappings,
  mapExternalToCanonicalEpisode,
  tokenJaccard,
} from '../mapping/canonical.js';

const queueCache = { ts: 0, data: null };
const speedTracker = new Map(); // queueId -> { ts, downloadedBytes }

function normalizeBaseUrl(url) {
  return String(url || '').trim().replace(/\/+$/, '');
}

function formatBytes(bytes) {
  const n = Number(bytes || 0);
  if (!Number.isFinite(n) || n <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const exp = Math.min(units.length - 1, Math.floor(Math.log(n) / Math.log(1024)));
  return `${(n / Math.pow(1024, exp)).toFixed(exp >= 2 ? 2 : 0)} ${units[exp]}`;
}

async function arrFetch(baseUrl, apiKey, endpoint, options = {}, timeoutMs = 15000) {
  const url = `${normalizeBaseUrl(baseUrl)}${endpoint}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      ...options,
      headers: {
        'X-Api-Key': apiKey,
        'Content-Type': 'application/json',
        Accept: 'application/json',
        ...(options.headers || {}),
      },
      signal: controller.signal,
    });
    const text = await res.text();
    let json = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      // plain text response
    }
    if (!res.ok) {
      const msg = Array.isArray(json)
        ? json.map((e) => e.errorMessage || e.message).join('; ')
        : json?.message || text.slice(0, 200);
      throw new Error(`HTTP ${res.status}: ${msg || 'Request failed'}`);
    }
    return json;
  } finally {
    clearTimeout(timer);
  }
}

export async function testArrConnection({ type, url, apiKey }) {
  const cleanUrl = validateOutboundUrl(url, `${type}_url`);
  if (!cleanUrl || !apiKey) throw new Error(`${type} URL and API key are required.`);

  const status = await arrFetch(cleanUrl, apiKey, '/api/v3/system/status');
  const rootFolders = await arrFetch(cleanUrl, apiKey, '/api/v3/rootfolder');
  const qualityProfiles = await arrFetch(cleanUrl, apiKey, '/api/v3/qualityprofile');

  return {
    ok: true,
    appName: status?.appName || type,
    version: status?.version || '',
    rootFolders: (rootFolders || []).map((r) => ({ id: r.id, path: r.path })),
    qualityProfiles: (qualityProfiles || []).map((q) => ({ id: q.id, name: q.name })),
  };
}

/**
 * Resolves the Sonarr series (existing or lookup) using Canonical TVDB mapping first
 * so split-cour seasons and OVAs map cleanly without creating duplicate or mismatched series.
 */
async function resolveSonarrSeries(url, apiKey, anime) {
  const { canonical, hints } = await resolveOrCreateCanonicalIdentity(anime);
  const targetSeason =
    canonical.default_tvdb_season !== null && canonical.default_tvdb_season !== undefined
      ? Number(canonical.default_tvdb_season)
      : hints.inferredTvdbSeason;
  const tvdbId = canonical.tvdb_id || anime.tvdb_id || null;

  // 1. Check if already in Sonarr (prevents duplicate add requests!)
  const existingSeriesList = (await arrFetch(url, apiKey, '/api/v3/series').catch(() => [])) || [];
  let existing = null;
  if (anime.sonarr_series_id) {
    existing = existingSeriesList.find((s) => Number(s.id) === Number(anime.sonarr_series_id));
  }
  if (!existing && tvdbId) {
    existing = existingSeriesList.find((s) => Number(s.tvdbId) === Number(tvdbId));
  }
  if (!existing) {
    existing = existingSeriesList.find(
      (s) => tokenJaccard(s.title, anime.title) >= 0.72 ||
        (anime.alt_titles || []).some((t) => tokenJaccard(s.title, t) >= 0.72)
    );
  }

  if (existing) {
    return { existing, lookupMatch: existing, canonical, targetSeason, alreadyInSonarr: true };
  }

  // 2. Lookup by TVDB ID first (never assume AniList title/season == TVDB!)
  let results = [];
  if (tvdbId) {
    results = (await arrFetch(url, apiKey, `/api/v3/series/lookup?term=${encodeURIComponent(`tvdb:${tvdbId}`)}`)) || [];
  }
  if (!results.length) {
    results = (await arrFetch(url, apiKey, `/api/v3/series/lookup?term=${encodeURIComponent(anime.title)}`)) || [];
  }

  const lookupMatch =
    (tvdbId && results.find((r) => Number(r.tvdbId) === Number(tvdbId))) ||
    results.find((r) => anime.release_year && r.year && Math.abs(r.year - anime.release_year) <= 1) ||
    results[0] ||
    null;

  return { existing: null, lookupMatch, canonical, targetSeason, alreadyInSonarr: false };
}

/**
 * Retrieves detailed Sonarr/Radarr monitoring status, season breakdown, and episode list for an anime.
 */
export async function getArrDetailsForAnime(anime) {
  const settings = await getIntegrationSettings();
  const isMovie = (anime.format || '').toUpperCase() === 'MOVIE';

  if (isMovie) {
    const url = normalizeBaseUrl(settings.radarr_url);
    const apiKey = settings.radarr_api_key;
    if (!url || !apiKey) return { configured: false, service: 'radarr' };

    const movies = (await arrFetch(url, apiKey, '/api/v3/movie').catch(() => [])) || [];
    const match =
      (anime.radarr_movie_id && movies.find((m) => Number(m.id) === Number(anime.radarr_movie_id))) ||
      (anime.tmdb_id && movies.find((m) => String(m.tmdbId) === String(anime.tmdb_id))) ||
      (anime.imdb_id && movies.find((m) => m.imdbId === anime.imdb_id)) ||
      movies.find((m) => tokenJaccard(m.title, anime.title) >= 0.78);

    if (!match) {
      return { configured: true, service: 'radarr', inLibrary: false, monitored: false, hasFile: false };
    }

    const status = match.hasFile ? 'AVAILABLE' : match.monitored ? 'MONITORED' : 'NOT_MONITORED';
    await db.run(
      `UPDATE anime SET radarr_movie_id = ?, sonarr_monitored = ?, arr_status = ?, updated_at = datetime('now') WHERE id = ?`,
      match.id,
      match.monitored ? 1 : 0,
      status,
      anime.id
    );

    return {
      configured: true,
      service: 'radarr',
      inLibrary: true,
      radarrMovieId: match.id,
      tmdbId: match.tmdbId,
      title: match.title,
      monitored: Boolean(match.monitored),
      hasFile: Boolean(match.hasFile),
      sizeOnDisk: Number(match.sizeOnDisk || 0),
      sizeFormatted: formatBytes(match.sizeOnDisk),
      acquisitionState: computeAcquisitionState({
        monitored: match.monitored,
        episodeCount: 1,
        episodeFileCount: match.hasFile ? 1 : 0,
        plexAvailable: anime.plex_available,
        jellyfinAvailable: anime.jellyfin_available,
      }),
    };
  }

  const url = normalizeBaseUrl(settings.sonarr_url);
  const apiKey = settings.sonarr_api_key;
  if (!url || !apiKey) return { configured: false, service: 'sonarr' };

  const { existing, canonical, targetSeason } = await resolveSonarrSeries(url, apiKey, anime);
  if (!existing) {
    return {
      configured: true,
      service: 'sonarr',
      inLibrary: false,
      targetSeason,
      canonicalTvdbId: canonical.tvdb_id,
      episodeOffset: canonical.tvdb_episode_offset,
      seasons: [],
      episodes: [],
      acquisitionState: computeAcquisitionState({
        monitored: false,
        plexAvailable: anime.plex_available,
        jellyfinAvailable: anime.jellyfin_available,
      }),
    };
  }

  const episodes = (await arrFetch(url, apiKey, `/api/v3/episode?seriesId=${existing.id}`).catch(() => [])) || [];
  // Reconcile canonical <-> Sonarr episode mappings automatically (preserving manual overrides)
  await generateEpisodeMappings(anime, { provider: 'tvdb', sonarrEpisodes: episodes }).catch(() => {});

  const seasons = (existing.seasons || []).map((s) => {
    const sNum = Number(s.seasonNumber);
    const sEps = episodes.filter((e) => Number(e.seasonNumber) === sNum);
    const fileCount = s.statistics?.episodeFileCount ?? sEps.filter((e) => e.hasFile).length;
    const totalCount = s.statistics?.totalEpisodeCount ?? sEps.length;
    const airedCount = s.statistics?.episodeCount ?? sEps.filter((e) => e.airDateUtc && Date.parse(e.airDateUtc) <= Date.now()).length;
    return {
      seasonNumber: sNum,
      monitored: Boolean(s.monitored),
      episodeFileCount: Number(fileCount),
      episodeCount: Number(airedCount),
      totalEpisodeCount: Number(totalCount),
      percentOfEpisodes: Number(s.statistics?.percentOfEpisodes ?? (totalCount > 0 ? Math.round((fileCount / totalCount) * 100) : 0)),
      isTargetSeason: sNum === targetSeason,
    };
  });

  const targetSummary = seasons.find((s) => s.seasonNumber === targetSeason) || seasons.find((s) => s.seasonNumber > 0);
  const fileCount = targetSummary?.episodeFileCount ?? existing.statistics?.episodeFileCount ?? 0;
  const epCount = targetSummary?.totalEpisodeCount ?? existing.statistics?.episodeCount ?? 0;
  const monitored = Boolean(existing.monitored && (targetSummary ? targetSummary.monitored : true));
  const acquisitionState = computeAcquisitionState({
    monitored,
    episodeCount: epCount,
    episodeFileCount: fileCount,
    plexAvailable: anime.plex_available,
    jellyfinAvailable: anime.jellyfin_available,
  });

  const nextArrStatus =
    acquisitionState === 'fully_acquired'
      ? 'AVAILABLE'
      : monitored
      ? 'MONITORED'
      : null;

  await db.run(
    `UPDATE anime SET
       sonarr_series_id = @series_id,
       tvdb_id = COALESCE(tvdb_id, @tvdb_id),
       sonarr_monitored = @monitored,
       sonarr_episode_file_count = @file_count,
       sonarr_episode_count = @ep_count,
       sonarr_season_summary = @seasons_json,
       arr_status = COALESCE(@arr_status, arr_status),
       updated_at = datetime('now')
     WHERE id = @id`,
    {
      id: anime.id,
      series_id: existing.id,
      tvdb_id: existing.tvdbId || null,
      monitored: monitored ? 1 : 0,
      file_count: fileCount,
      ep_count: epCount,
      seasons_json: JSON.stringify(seasons),
      arr_status: nextArrStatus,
    }
  );

  return {
    configured: true,
    service: 'sonarr',
    inLibrary: true,
    sonarrSeriesId: existing.id,
    tvdbId: existing.tvdbId,
    title: existing.title,
    monitored: Boolean(existing.monitored),
    targetSeason,
    episodeOffset: canonical.tvdb_episode_offset,
    acquisitionState,
    seasons,
    episodes: episodes.map((e) => ({
      id: e.id,
      seasonNumber: Number(e.seasonNumber),
      episodeNumber: Number(e.episodeNumber),
      absoluteEpisodeNumber: e.absoluteEpisodeNumber ?? null,
      title: e.title || `Episode ${e.episodeNumber}`,
      airDateUtc: e.airDateUtc || null,
      monitored: Boolean(e.monitored),
      hasFile: Boolean(e.hasFile),
    })),
  };
}

/**
 * Adds or updates series/season/movie monitoring in Sonarr or Radarr with duplicate prevention
 * and split-cour season awareness.
 */
export async function requestAnimeViaArr(
  anime,
  { seasonNumber = null, monitored = true, searchImmediately = true } = {}
) {
  const settings = await getIntegrationSettings();
  const isMovie = (anime.format || '').toUpperCase() === 'MOVIE';

  if (isMovie) {
    const url = normalizeBaseUrl(settings.radarr_url);
    const apiKey = settings.radarr_api_key;
    if (!url || !apiKey) throw new Error('Radarr is not configured in Account → Integrations.');

    const movies = (await arrFetch(url, apiKey, '/api/v3/movie').catch(() => [])) || [];
    const existing =
      (anime.radarr_movie_id && movies.find((m) => Number(m.id) === Number(anime.radarr_movie_id))) ||
      (anime.tmdb_id && movies.find((m) => String(m.tmdbId) === String(anime.tmdb_id)));

    if (existing) {
      const updated = await arrFetch(url, apiKey, `/api/v3/movie/${existing.id}`, {
        method: 'PUT',
        body: JSON.stringify({ ...existing, monitored: Boolean(monitored) }),
      });
      await db.run(
        `UPDATE anime SET radarr_movie_id = ?, sonarr_monitored = ?, arr_status = ?, updated_at = datetime('now') WHERE id = ?`,
        updated.id,
        monitored ? 1 : 0,
        updated.hasFile ? 'AVAILABLE' : monitored ? 'MONITORED' : null,
        anime.id
      );
      return {
        ok: true,
        service: 'radarr',
        id: updated.id,
        monitored: Boolean(updated.monitored),
        alreadyExisted: true,
        arr_status: updated.hasFile ? 'AVAILABLE' : monitored ? 'MONITORED' : null,
      };
    }

    const query = anime.tmdb_id ? `tmdb:${anime.tmdb_id}` : anime.imdb_id ? `imdb:${anime.imdb_id}` : anime.title;
    const results = await arrFetch(url, apiKey, `/api/v3/movie/lookup?term=${encodeURIComponent(query)}`);
    const match = (results || [])[0];
    if (!match) throw new Error(`No matching movie found in Radarr for "${anime.title}".`);

    const rootFolderPath = settings.radarr_root_folder || (await arrFetch(url, apiKey, '/api/v3/rootfolder'))?.[0]?.path;
    const qualityProfileId =
      Number(settings.radarr_quality_profile_id) ||
      (await arrFetch(url, apiKey, '/api/v3/qualityprofile'))?.[0]?.id;

    if (!rootFolderPath || !qualityProfileId) {
      throw new Error('Configure Radarr Root Folder & Quality Profile in Account → Integrations.');
    }

    const added = await arrFetch(url, apiKey, '/api/v3/movie', {
      method: 'POST',
      body: JSON.stringify({
        title: match.title,
        tmdbId: match.tmdbId,
        qualityProfileId,
        rootFolderPath,
        monitored: Boolean(monitored),
        addOptions: { searchForMovie: Boolean(searchImmediately) },
      }),
    });

    await db.run(
      `UPDATE anime SET radarr_movie_id = ?, sonarr_monitored = ?, arr_status = 'REQUESTED', updated_at = datetime('now') WHERE id = ?`,
      added?.id || null,
      monitored ? 1 : 0,
      anime.id
    );

    await addSyncLog('radarr', 'ok', `Requested movie "${anime.title}" in Radarr`);
    return { ok: true, service: 'radarr', id: added?.id, monitored: Boolean(monitored), alreadyExisted: false, arr_status: 'REQUESTED' };
  }

  // TV / Series / OVA -> Sonarr with canonical TVDB + season mapping
  const url = normalizeBaseUrl(settings.sonarr_url);
  const apiKey = settings.sonarr_api_key;
  if (!url || !apiKey) throw new Error('Sonarr is not configured in Account → Integrations.');

  const { existing, lookupMatch, targetSeason, canonical } = await resolveSonarrSeries(url, apiKey, anime);
  const effectiveSeason = seasonNumber !== null && seasonNumber !== undefined ? Number(seasonNumber) : targetSeason;

  if (existing) {
    const updatedSeasons = (existing.seasons || []).map((s) =>
      Number(s.seasonNumber) === effectiveSeason ? { ...s, monitored: Boolean(monitored) } : s
    );
    const updatedSeries = await arrFetch(url, apiKey, `/api/v3/series/${existing.id}`, {
      method: 'PUT',
      body: JSON.stringify({
        ...existing,
        monitored: monitored ? true : existing.monitored,
        seasons: updatedSeasons,
      }),
    });

    // For split-cour anime (episodeOffset > 0), also ensure only the cour's episode range is monitored when requested
    if (canonical.tvdb_episode_offset > 0 && anime.episodes_total) {
      const eps = (await arrFetch(url, apiKey, `/api/v3/episode?seriesId=${existing.id}`).catch(() => [])) || [];
      const startEp = canonical.tvdb_episode_offset + 1;
      const endEp = canonical.tvdb_episode_offset + Number(anime.episodes_total);
      const courIds = eps
        .filter((e) => Number(e.seasonNumber) === effectiveSeason && Number(e.episodeNumber) >= startEp && Number(e.episodeNumber) <= endEp)
        .map((e) => e.id);
      if (courIds.length > 0) {
        await arrFetch(url, apiKey, '/api/v3/episode/monitor', {
          method: 'PUT',
          body: JSON.stringify({ episodeIds: courIds, monitored: Boolean(monitored) }),
        }).catch(() => {});
      }
    }

    if (monitored && searchImmediately) {
      await arrFetch(url, apiKey, '/api/v3/command', {
        method: 'POST',
        body: JSON.stringify({
          name: 'SeasonSearch',
          seriesId: existing.id,
          seasonNumber: effectiveSeason,
        }),
      }).catch(() => {});
    }

    await db.run(
      `UPDATE anime SET sonarr_series_id = ?, tvdb_id = COALESCE(tvdb_id, ?), sonarr_monitored = ?, arr_status = ?, updated_at = datetime('now') WHERE id = ?`,
      updatedSeries.id,
      updatedSeries.tvdbId || null,
      monitored ? 1 : 0,
      monitored ? 'MONITORED' : null,
      anime.id
    );
    await addSyncLog(
      'sonarr',
      'ok',
      `${monitored ? 'Monitored' : 'Unmonitored'} Season ${effectiveSeason} of "${anime.title}" in Sonarr`
    );
    return {
      ok: true,
      service: 'sonarr',
      id: updatedSeries.id,
      seasonNumber: effectiveSeason,
      monitored: Boolean(monitored),
      alreadyExisted: true,
      arr_status: monitored ? 'MONITORED' : null,
    };
  }

  if (!lookupMatch) {
    throw new Error(`No matching series found in Sonarr for "${anime.title}".`);
  }

  const rootFolderPath = settings.sonarr_root_folder || (await arrFetch(url, apiKey, '/api/v3/rootfolder'))?.[0]?.path;
  const qualityProfileId =
    Number(settings.sonarr_quality_profile_id) ||
    (await arrFetch(url, apiKey, '/api/v3/qualityprofile'))?.[0]?.id;

  if (!rootFolderPath || !qualityProfileId) {
    throw new Error('Configure Sonarr Root Folder & Quality Profile in Account → Integrations.');
  }

  const seasonsPayload = Array.isArray(lookupMatch.seasons)
    ? lookupMatch.seasons.map((s) => ({
        ...s,
        monitored: seasonNumber !== null ? Number(s.seasonNumber) === effectiveSeason : Number(s.seasonNumber) === effectiveSeason || Number(s.seasonNumber) > 0,
      }))
    : undefined;

  const added = await arrFetch(url, apiKey, '/api/v3/series', {
    method: 'POST',
    body: JSON.stringify({
      title: lookupMatch.title,
      tvdbId: lookupMatch.tvdbId,
      qualityProfileId,
      rootFolderPath,
      seriesType: 'anime',
      seasonFolder: true,
      monitored: Boolean(monitored),
      ...(seasonsPayload ? { seasons: seasonsPayload } : {}),
      addOptions: { searchForMissingEpisodes: Boolean(searchImmediately && monitored) },
    }),
  });

  await db.run(
    `UPDATE anime SET sonarr_series_id = ?, tvdb_id = COALESCE(tvdb_id, ?), sonarr_monitored = ?, arr_status = 'REQUESTED', updated_at = datetime('now') WHERE id = ?`,
    added?.id || null,
    added?.tvdbId || lookupMatch.tvdbId || null,
    monitored ? 1 : 0,
    anime.id
  );

  await addSyncLog('sonarr', 'ok', `Added & monitored "${anime.title}" (S${effectiveSeason}) in Sonarr`);
  return {
    ok: true,
    service: 'sonarr',
    id: added?.id,
    seasonNumber: effectiveSeason,
    monitored: Boolean(monitored),
    alreadyExisted: false,
    arr_status: 'REQUESTED',
  };
}

export async function toggleSonarrEpisodeMonitoring(anime, episodeIds, monitored) {
  const settings = await getIntegrationSettings();
  const url = normalizeBaseUrl(settings.sonarr_url);
  const apiKey = settings.sonarr_api_key;
  if (!url || !apiKey) throw new Error('Sonarr is not configured.');
  if (!Array.isArray(episodeIds) || episodeIds.length === 0) {
    throw new Error('Select at least one episode.');
  }
  const res = await arrFetch(url, apiKey, '/api/v3/episode/monitor', {
    method: 'PUT',
    body: JSON.stringify({ episodeIds: episodeIds.map(Number), monitored: Boolean(monitored) }),
  });
  await addSyncLog('sonarr', 'ok', `${monitored ? 'Monitored' : 'Unmonitored'} ${episodeIds.length} episode(s) of "${anime.title}"`);
  return { ok: true, episodes: res };
}

/**
 * Interactive release search — strictly READ-ONLY (never triggers a download automatically!).
 */
export async function searchArrReleases(anime, { seasonNumber = null, episodeId = null } = {}) {
  const settings = await getIntegrationSettings();
  const isMovie = (anime.format || '').toUpperCase() === 'MOVIE';

  if (isMovie) {
    const url = normalizeBaseUrl(settings.radarr_url);
    const apiKey = settings.radarr_api_key;
    if (!url || !apiKey) throw new Error('Radarr is not configured.');
    let movieId = anime.radarr_movie_id;
    if (!movieId) {
      const details = await getArrDetailsForAnime(anime);
      movieId = details.radarrMovieId;
    }
    if (!movieId) throw new Error('Add this movie to Radarr first before searching releases.');
    const releases = (await arrFetch(url, apiKey, `/api/v3/release?movieId=${movieId}`, {}, 25000)) || [];
    const prefs = safeJsonParse(settings.arr_release_prefs, {});
    return {
      service: 'radarr',
      releasePreferences: prefs,
      releases: scoreReleasesWithPreferences(releases.map(normalizeArrRelease), prefs),
    };
  }

  const url = normalizeBaseUrl(settings.sonarr_url);
  const apiKey = settings.sonarr_api_key;
  if (!url || !apiKey) throw new Error('Sonarr is not configured.');

  let seriesId = anime.sonarr_series_id;
  let targetSeason = seasonNumber;
  if (!seriesId) {
    const details = await getArrDetailsForAnime(anime);
    seriesId = details.sonarrSeriesId;
    if (targetSeason === null) targetSeason = details.targetSeason;
  }
  if (!seriesId) throw new Error('Add/monitor this series in Sonarr first before searching releases.');

  const qs = new URLSearchParams();
  if (episodeId) {
    qs.set('episodeId', String(episodeId));
  } else {
    qs.set('seriesId', String(seriesId));
    if (targetSeason !== null && targetSeason !== undefined) qs.set('seasonNumber', String(targetSeason));
  }

  const releases = (await arrFetch(url, apiKey, `/api/v3/release?${qs.toString()}`, {}, 25000)) || [];
  const prefs = safeJsonParse(settings.arr_release_prefs, {});
  return {
    service: 'sonarr',
    seriesId,
    seasonNumber: targetSeason,
    releasePreferences: prefs,
    releases: scoreReleasesWithPreferences(releases.map(normalizeArrRelease), prefs),
  };
}

/**
 * Parses codec, HDR, subtitle, language, and release group traits from release titles
 * and ranks releases according to user-configured acquisition preferences.
 */
export function scoreReleasesWithPreferences(releases, prefs = {}) {
  const prefRes = String(prefs.resolution || '').toLowerCase();
  const prefCodec = String(prefs.codec || '').toLowerCase();
  const prefHdr = Boolean(prefs.preferHdr);
  const prefLang = String(prefs.language || '').toLowerCase();
  const prefSub = String(prefs.subtitles || '').toLowerCase();
  const preferredGroups = Array.isArray(prefs.preferredGroups)
    ? prefs.preferredGroups.map((g) => String(g).toLowerCase()).filter(Boolean)
    : [];
  const blockedGroups = Array.isArray(prefs.blockedGroups)
    ? prefs.blockedGroups.map((g) => String(g).toLowerCase()).filter(Boolean)
    : [];

  return releases
    .map((rel) => {
      const t = String(rel.title || '').toLowerCase();
      const codec = /\b(av1)\b/i.test(t)
        ? 'AV1'
        : /\b(hevc|x265|h\.?265)\b/i.test(t)
        ? 'HEVC/x265'
        : /\b(x264|h\.?264|avc)\b/i.test(t)
        ? 'x264'
        : null;
      const hdr = /\b(dv|dovi|dolby\.?vision|hdr10\+?|hdr)\b/i.test(t) ? 'HDR' : /\b10[- ]?bit\b/i.test(t) ? '10-bit' : null;
      const dualAudio = /\b(dual[- .]?audio|multi[- .]?audio|eng\+jpn)\b/i.test(t);
      const groupMatch = rel.title.match(/^\[([^\]]+)\]/) || rel.title.match(/-([a-zA-Z0-9._]+)$/);
      const releaseGroup = groupMatch ? groupMatch[1] : null;

      let prefScore = Number(rel.customFormatScore || 0);
      const matchedPrefs = [];
      const warnings = [];

      if (prefRes && (t.includes(prefRes) || String(rel.resolution || '') === prefRes.replace('p', ''))) {
        prefScore += 25;
        matchedPrefs.push(prefRes);
      }
      if (prefCodec && codec && codec.toLowerCase().includes(prefCodec)) {
        prefScore += 20;
        matchedPrefs.push(codec);
      }
      if (prefHdr && hdr) {
        prefScore += 15;
        matchedPrefs.push(hdr);
      }
      if (prefLang) {
        const langJoined = [...(rel.languages || []), dualAudio ? 'dual audio english' : ''].join(' ').toLowerCase();
        if (langJoined.includes(prefLang) || t.includes(prefLang)) {
          prefScore += 25;
          matchedPrefs.push(prefs.language);
        }
      }
      if (prefSub && t.includes(prefSub)) {
        prefScore += 15;
        matchedPrefs.push(prefs.subtitles);
      }
      if (releaseGroup) {
        const lg = releaseGroup.toLowerCase();
        if (preferredGroups.some((g) => lg.includes(g))) {
          prefScore += 30;
          matchedPrefs.push(`Group: ${releaseGroup}`);
        }
        if (blockedGroups.some((g) => lg.includes(g))) {
          prefScore -= 60;
          warnings.push(`Blocked release group: ${releaseGroup}`);
        }
      }
      if (rel.rejected) prefScore -= 40;
      if (rel.seeders && rel.seeders >= 10) prefScore += 8;

      return {
        ...rel,
        codec,
        hdr,
        dualAudio,
        releaseGroup,
        preferenceScore: Math.round(prefScore),
        matchedPrefs,
        preferenceWarnings: warnings,
      };
    })
    .sort((a, b) => b.preferenceScore - a.preferenceScore || (b.seeders || 0) - (a.seeders || 0));
}

/**
 * Cancels / removes an item from the Sonarr or Radarr download queue.
 */
export async function cancelArrDownload(service, queueItemId, { removeFromClient = true, blocklist = false } = {}) {
  const svc = service === 'radarr' ? 'radarr' : 'sonarr';
  const settings = await getIntegrationSettings();
  const url = normalizeBaseUrl(svc === 'radarr' ? settings.radarr_url : settings.sonarr_url);
  const apiKey = svc === 'radarr' ? settings.radarr_api_key : settings.sonarr_api_key;
  if (!url || !apiKey) throw new Error(`${svc} is not configured.`);

  const idNum = Number(String(queueItemId).replace(/^(sonarr|radarr):/, ''));
  if (!Number.isFinite(idNum) || idNum <= 0) throw new Error('Invalid queue item ID.');

  const qs = new URLSearchParams({
    removeFromClient: removeFromClient ? 'true' : 'false',
    blocklist: blocklist ? 'true' : 'false',
  });
  await arrFetch(url, apiKey, `/api/v3/queue/${idNum}?${qs.toString()}`, { method: 'DELETE' });
  queueCache.ts = 0;
  speedTracker.delete(`${svc}:${idNum}`);
  await addSyncLog(svc, 'ok', `Cancelled queue item #${idNum}${blocklist ? ' (blocklisted)' : ''}`);
  return { ok: true, service: svc, id: idNum };
}

/**
 * Notifies configured media servers (Plex, Jellyfin, Emby) to refresh library metadata after acquisition.
 */
export async function triggerMediaServerRefresh() {
  const settings = await getIntegrationSettings();
  const triggered = [];

  if (settings.plex_url && settings.plex_token && settings.plex_section_id) {
    try {
      const base = validateOutboundUrl(settings.plex_url, 'plex_url');
      await fetch(
        `${base}/library/sections/${encodeURIComponent(settings.plex_section_id)}/refresh?X-Plex-Token=${encodeURIComponent(settings.plex_token)}`,
        { method: 'GET', signal: AbortSignal.timeout(5000) }
      );
      triggered.push('plex');
    } catch {}
  }
  if (settings.jellyfin_url && settings.jellyfin_api_key) {
    try {
      const base = validateOutboundUrl(settings.jellyfin_url, 'jellyfin_url');
      await fetch(`${base}/Library/Refresh`, {
        method: 'POST',
        headers: { 'X-Emby-Token': settings.jellyfin_api_key },
        signal: AbortSignal.timeout(5000),
      });
      triggered.push('jellyfin');
    } catch {}
  }
  if (settings.emby_url && settings.emby_api_key) {
    try {
      const base = validateOutboundUrl(settings.emby_url, 'emby_url');
      await fetch(`${base}/emby/Library/Refresh`, {
        method: 'POST',
        headers: { 'X-Emby-Token': settings.emby_api_key },
        signal: AbortSignal.timeout(5000),
      });
      triggered.push('emby');
    } catch {}
  }
  return { triggered };
}

function normalizeArrRelease(r) {
  const languages = Array.isArray(r.languages)
    ? r.languages.map((l) => l?.name || String(l)).filter(Boolean)
    : r.language?.name
    ? [r.language.name]
    : [];
  return {
    guid: r.guid,
    indexerId: Number(r.indexerId),
    indexer: r.indexer || 'Unknown Indexer',
    title: r.title || '',
    quality: r.quality?.quality?.name || r.quality?.name || 'Unknown',
    resolution: r.quality?.quality?.resolution || null,
    languages,
    size: Number(r.size || 0),
    sizeFormatted: formatBytes(r.size),
    protocol: r.protocol || 'torrent',
    seeders: r.seeders !== undefined && r.seeders !== null ? Number(r.seeders) : null,
    leechers: r.leechers !== undefined && r.leechers !== null ? Number(r.leechers) : null,
    ageHours: r.ageHours !== undefined ? Number(r.ageHours) : r.age ? Number(r.age) * 24 : null,
    fullSeason: Boolean(r.fullSeason),
    seasonNumber: r.seasonNumber ?? null,
    episodeNumbers: Array.isArray(r.episodeNumbers) ? r.episodeNumbers : [],
    customFormatScore: Number(r.customFormatScore || 0),
    approved: r.approved !== false && !r.rejected,
    rejected: Boolean(r.rejected),
    rejections: Array.isArray(r.rejections) ? r.rejections : [],
  };
}

/**
 * Explicitly sends a user-selected release to Sonarr or Radarr to initiate download.
 */
export async function grabArrRelease(anime, { guid, indexerId }) {
  if (!guid || indexerId === undefined || indexerId === null) {
    throw new Error('Release guid and indexerId are required to grab a release.');
  }
  const settings = await getIntegrationSettings();
  const isMovie = (anime.format || '').toUpperCase() === 'MOVIE';
  const url = normalizeBaseUrl(isMovie ? settings.radarr_url : settings.sonarr_url);
  const apiKey = isMovie ? settings.radarr_api_key : settings.sonarr_api_key;
  const service = isMovie ? 'radarr' : 'sonarr';

  if (!url || !apiKey) throw new Error(`${service} is not configured.`);

  const result = await arrFetch(url, apiKey, '/api/v3/release', {
    method: 'POST',
    body: JSON.stringify({ guid: String(guid), indexerId: Number(indexerId) }),
  });

  await db.run(
    `UPDATE anime SET arr_status = 'DOWNLOADING', updated_at = datetime('now') WHERE id = ?`,
    anime.id
  );
  queueCache.ts = 0; // bust live queue cache immediately
  await addSyncLog(service, 'ok', `Sent selected release to ${service} for "${anime.title}"`);
  return { ok: true, service, result };
}

function mapArrQueueStatus(item) {
  const status = String(item.status || '').toLowerCase();
  const tracked = String(item.trackedDownloadStatus || '').toLowerCase();
  const state = String(item.trackedDownloadState || '').toLowerCase();

  if (tracked === 'error' || status === 'failed' || state === 'importfailed') return 'failed';
  if (status === 'paused') return 'paused';
  if (status === 'completed' || state === 'imported' || state === 'importpending') return 'completed';
  if (status === 'downloading' || (Number(item.size || 0) > 0 && Number(item.sizeleft || 0) < Number(item.size || 0))) {
    return 'downloading';
  }
  return 'queued';
}

/**
 * Polls live download progress from Sonarr & Radarr and correlates items with the user's watchlist.
 */
export async function getArrDownloadQueue(userId, { bypassCache = false } = {}) {
  const settings = await getIntegrationSettings();
  const sonarrUrl = normalizeBaseUrl(settings.sonarr_url);
  const sonarrKey = settings.sonarr_api_key;
  const radarrUrl = normalizeBaseUrl(settings.radarr_url);
  const radarrKey = settings.radarr_api_key;

  if (!sonarrUrl && !radarrUrl) {
    return { configured: false, items: [], updatedAt: new Date().toISOString() };
  }

  let rawCombined;
  if (!bypassCache && queueCache.data && Date.now() - queueCache.ts < 4000) {
    rawCombined = queueCache.data;
  } else {
    const rawItems = [];
    const errors = [];

    if (sonarrUrl && sonarrKey) {
      try {
        const res = await arrFetch(
          sonarrUrl,
          sonarrKey,
          '/api/v3/queue?page=1&pageSize=100&includeSeries=true&includeEpisode=true&includeUnknownSeriesItems=false',
          {},
          8000
        );
        for (const rec of res?.records || []) {
          rawItems.push({ service: 'sonarr', rec });
        }
      } catch (err) {
        errors.push({ service: 'sonarr', error: err.message });
      }
    }

    if (radarrUrl && radarrKey) {
      try {
        const res = await arrFetch(
          radarrUrl,
          radarrKey,
          '/api/v3/queue?page=1&pageSize=100&includeMovie=true',
          {},
          8000
        );
        for (const rec of res?.records || []) {
          rawItems.push({ service: 'radarr', rec });
        }
      } catch (err) {
        errors.push({ service: 'radarr', error: err.message });
      }
    }

    rawCombined = { rawItems, errors, updatedAt: new Date().toISOString() };
    queueCache.ts = Date.now();
    queueCache.data = rawCombined;
  }

  const userAnime = await getAllAnimeForUser(userId);
  const now = Date.now();
  const items = [];

  for (const { service, rec } of rawCombined.rawItems) {
    const size = Number(rec.size || 0);
    const sizeleft = Number(rec.sizeleft ?? size);
    const downloadedBytes = Math.max(0, size - sizeleft);
    const percent = size > 0 ? Math.min(100, Number(((downloadedBytes / size) * 100).toFixed(1))) : 0;

    // Estimate download speed from delta between polls
    const trackKey = `${service}:${rec.id}`;
    const prev = speedTracker.get(trackKey);
    let speedBytesPerSec = 0;
    if (prev && now > prev.ts && downloadedBytes >= prev.downloadedBytes) {
      speedBytesPerSec = Math.round(((downloadedBytes - prev.downloadedBytes) * 1000) / (now - prev.ts));
    }
    speedTracker.set(trackKey, { ts: now, downloadedBytes });

    // Match back to user's anime library
    let matchedAnime = null;
    if (service === 'sonarr') {
      const sId = rec.seriesId || rec.series?.id;
      const tvdbId = rec.series?.tvdbId;
      matchedAnime =
        userAnime.find((a) => sId && Number(a.sonarr_series_id) === Number(sId)) ||
        userAnime.find((a) => tvdbId && Number(a.tvdb_id) === Number(tvdbId)) ||
        userAnime.find((a) => rec.series?.title && tokenJaccard(a.title, rec.series.title) >= 0.72);
    } else {
      const mId = rec.movieId || rec.movie?.id;
      const tmdbId = rec.movie?.tmdbId;
      matchedAnime =
        userAnime.find((a) => mId && Number(a.radarr_movie_id) === Number(mId)) ||
        userAnime.find((a) => tmdbId && String(a.tmdb_id) === String(tmdbId));
    }

    let canonicalSeason = rec.episode?.seasonNumber ?? 1;
    let canonicalEpisode = rec.episode?.episodeNumber ?? null;
    if (matchedAnime?.canonical_id && service === 'sonarr' && canonicalEpisode !== null) {
      const mapped = await mapExternalToCanonicalEpisode(
        matchedAnime.canonical_id,
        'tvdb',
        canonicalSeason,
        canonicalEpisode
      ).catch(() => null);
      if (mapped) {
        canonicalSeason = mapped.canonical_season;
        canonicalEpisode = mapped.canonical_episode;
      }
    }

    const statusMessages = (rec.statusMessages || [])
      .flatMap((m) => (Array.isArray(m.messages) ? m.messages : [m.title]))
      .filter(Boolean);

    items.push({
      queueId: `${service}:${rec.id}`,
      rawQueueId: Number(rec.id),
      service,
      animeId: matchedAnime?.id || null,
      animeTitle: matchedAnime?.title || rec.series?.title || rec.movie?.title || rec.title || 'Unknown',
      posterUrl: matchedAnime?.poster_url || null,
      releaseTitle: rec.title || '',
      seasonNumber: canonicalSeason,
      episodeNumber: canonicalEpisode,
      externalSeasonNumber: rec.episode?.seasonNumber ?? null,
      externalEpisodeNumber: rec.episode?.episodeNumber ?? null,
      episodeTitle: rec.episode?.title || '',
      status: mapArrQueueStatus(rec),
      rawStatus: rec.status || '',
      percent,
      sizeBytes: size,
      downloadedBytes,
      sizeFormatted: formatBytes(size),
      downloadedFormatted: formatBytes(downloadedBytes),
      speedBytesPerSec,
      speedFormatted: speedBytesPerSec > 0 ? `${formatBytes(speedBytesPerSec)}/s` : null,
      timeleft: rec.timeleft || null,
      estimatedCompletionTime: rec.estimatedCompletionTime || null,
      protocol: rec.protocol || '',
      indexer: rec.indexer || '',
      downloadClient: rec.downloadClient || '',
      errorMessage: rec.errorMessage || statusMessages[0] || null,
    });
  }

  // Prune stale entries from speedTracker so long-running processes never leak memory
  const activeKeys = new Set(items.map((i) => i.queueId));
  for (const key of speedTracker.keys()) {
    if (!activeKeys.has(key)) speedTracker.delete(key);
  }

  return {
    configured: true,
    items,
    errors: rawCombined.errors,
    updatedAt: rawCombined.updatedAt,
  };
}

export function computeAcquisitionState({
  monitored = false,
  episodeCount = 0,
  episodeFileCount = 0,
  isDownloading = false,
  plexAvailable = false,
  jellyfinAvailable = false,
}) {
  if (isDownloading) return 'downloading';
  if (episodeCount > 0 && episodeFileCount >= episodeCount) return 'fully_acquired';
  if (plexAvailable || jellyfinAvailable || episodeFileCount > 0) return 'available_locally';
  if (monitored && episodeCount > 0 && episodeFileCount === 0) return 'missing';
  if (monitored) return 'monitored';
  return 'not_monitored';
}

/**
 * Syncs Sonarr series monitoring & file counts across a user's tracked anime library.
 */
export async function syncArrStatusForUser(userId) {
  const settings = await getIntegrationSettings();
  const sonarrUrl = normalizeBaseUrl(settings.sonarr_url);
  const sonarrKey = settings.sonarr_api_key;
  if (!sonarrUrl || !sonarrKey) return { skipped: true, reason: 'Sonarr not configured' };

  const [seriesList, userAnime, queue] = await Promise.all([
    arrFetch(sonarrUrl, sonarrKey, '/api/v3/series'),
    getAllAnimeForUser(userId),
    getArrDownloadQueue(userId, { bypassCache: true }).catch(() => ({ items: [] })),
  ]);

  const downloadingAnimeIds = new Set(
    (queue.items || [])
      .filter((q) => q.animeId && (q.status === 'downloading' || q.status === 'queued'))
      .map((q) => q.animeId)
  );

  let matched = 0;
  for (const anime of userAnime) {
    if ((anime.format || '').toUpperCase() === 'MOVIE') continue;
    const match =
      (anime.sonarr_series_id && seriesList.find((s) => Number(s.id) === Number(anime.sonarr_series_id))) ||
      (anime.tvdb_id && seriesList.find((s) => Number(s.tvdbId) === Number(anime.tvdb_id))) ||
      seriesList.find((s) => tokenJaccard(s.title, anime.title) >= 0.78);

    if (!match) continue;
    matched += 1;

    const fileCount = Number(match.statistics?.episodeFileCount || 0);
    const epCount = Number(match.statistics?.episodeCount || match.statistics?.totalEpisodeCount || 0);
    const isDownloading = downloadingAnimeIds.has(anime.id);
    const state = computeAcquisitionState({
      monitored: Boolean(match.monitored),
      episodeCount: epCount,
      episodeFileCount: fileCount,
      isDownloading,
      plexAvailable: anime.plex_available,
      jellyfinAvailable: anime.jellyfin_available,
    });
    const arrStatus =
      state === 'downloading'
        ? 'DOWNLOADING'
        : state === 'fully_acquired' || state === 'available_locally'
        ? 'AVAILABLE'
        : match.monitored
        ? 'MONITORED'
        : null;

    await db.run(
      `UPDATE anime SET
         sonarr_series_id = ?,
         tvdb_id = COALESCE(tvdb_id, ?),
         sonarr_monitored = ?,
         sonarr_episode_file_count = ?,
         sonarr_episode_count = ?,
         sonarr_season_summary = ?,
         arr_status = ?,
         updated_at = datetime('now')
       WHERE id = ?`,
      match.id,
      match.tvdbId || null,
      match.monitored ? 1 : 0,
      fileCount,
      epCount,
      JSON.stringify(match.seasons || []),
      arrStatus,
      anime.id
    );
  }

  await addSyncLog('sonarr', 'ok', `Synced Sonarr monitoring status for ${matched} series`);
  return { ok: true, matched, activeDownloads: downloadingAnimeIds.size };
}
