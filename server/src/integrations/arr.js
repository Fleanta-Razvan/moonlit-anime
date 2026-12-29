import db, { getIntegrationSettings, getAllAnimeForUser, addSyncLog, safeJsonParse } from '../db.js';
import {
  resolveOrCreateCanonicalIdentity,
  generateEpisodeMappings,
  mapExternalToCanonicalEpisode,
  tokenJaccard,
  parseAnimeReleaseTitle,
  detectReleaseMappingIssues,
} from '../mapping/canonical.js';
import {
  integrationHttpRequest,
  joinServiceUrl,
  normalizeServiceUrl,
  resolveInstancesForService,
  recordInstanceHealth,
  logMediaActivity,
  redactSecrets,
} from './core.js';

const queueCache = { ts: 0, data: null };
const speedTracker = new Map(); // queueKey -> { ts, downloadedBytes, zeroTicks }
const inflightGrabs = new Set();
const recentGrabs = new Map(); // grabKey -> timestamp ms
const GRAB_DEDUPE_TTL_MS = 45_000;

function resolutionRank(resStr) {
  const s = String(resStr || '').toLowerCase();
  if (s.includes('2160') || s.includes('4k') || s.includes('uhd')) return 2160;
  if (s.includes('1080')) return 1080;
  if (s.includes('720')) return 720;
  if (s.includes('576') || s.includes('480')) return 480;
  return 0;
}

async function validateArrProfileAndRoot(inst, service, { qualityProfileId = null, rootFolderPath = null }) {
  const reqOpts = { fieldName: `${service}_url`, allowInsecureTls: inst.allow_insecure_tls, retries: 0 };
  if (qualityProfileId !== null && qualityProfileId !== undefined) {
    const profiles = (await arrFetch(inst.url, inst.secret, '/api/v3/qualityprofile', reqOpts).catch(() => [])) || [];
    if (profiles.length > 0 && !profiles.some((p) => Number(p.id) === Number(qualityProfileId))) {
      throw new Error(`Quality profile #${qualityProfileId} does not exist on ${inst.name}.`);
    }
  }
  if (rootFolderPath) {
    const roots = (await arrFetch(inst.url, inst.secret, '/api/v3/rootfolder', reqOpts).catch(() => [])) || [];
    const norm = (p) => String(p || '').replace(/[\\/]+$/, '').toLowerCase();
    if (roots.length > 0 && !roots.some((r) => norm(r.path) === norm(rootFolderPath))) {
      throw new Error(`Root folder "${rootFolderPath}" is not configured on ${inst.name}.`);
    }
  }
}

function normalizeBaseUrl(url) {
  return normalizeServiceUrl(url);
}

export function formatBytes(bytes) {
  const n = Number(bytes || 0);
  if (!Number.isFinite(n) || n <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const exp = Math.min(units.length - 1, Math.floor(Math.log(n) / Math.log(1024)));
  return `${(n / Math.pow(1024, exp)).toFixed(exp >= 2 ? 2 : 0)} ${units[exp]}`;
}

async function arrRequest(baseUrl, apiKey, endpoint, options = {}, timeoutMs = 15000) {
  const url = joinServiceUrl(baseUrl, endpoint);
  return integrationHttpRequest({
    url,
    fieldName: options.fieldName || 'arr_url',
    method: options.method || 'GET',
    headers: {
      'X-Api-Key': apiKey,
      'Content-Type': 'application/json',
      Accept: 'application/json',
      ...(options.headers || {}),
    },
    body: options.body,
    timeoutMs: options.timeoutMs || timeoutMs,
    allowInsecureTls: Boolean(options.allowInsecureTls),
    retries: options.retries ?? 1,
    expectJson: options.expectJson !== false,
  });
}

async function arrFetch(baseUrl, apiKey, endpoint, options = {}, timeoutMs = 15000) {
  const res = await arrRequest(baseUrl, apiKey, endpoint, options, timeoutMs);
  return res.data;
}

async function pickArrInstance(service, instanceId = null) {
  const all = await resolveInstancesForService(service, { instanceId });
  if (!all.length) return null;
  return all.find((i) => i.is_default) || all[0];
}

export async function testArrConnection({ type, url, apiKey, allowInsecureTls = false }) {
  const svc = type === 'radarr' ? 'radarr' : 'sonarr';
  const cleanUrl = normalizeBaseUrl(url);
  if (!cleanUrl || !apiKey) throw new Error(`${svc} URL and API key are required.`);

  const reqOpts = { fieldName: `${svc}_url`, allowInsecureTls, retries: 0 };
  const statusRes = await arrRequest(cleanUrl, apiKey, '/api/v3/system/status', reqOpts);
  const status = statusRes.data || {};
  const [rootFolders, qualityProfiles, downloadClients, languageProfiles] = await Promise.all([
    arrFetch(cleanUrl, apiKey, '/api/v3/rootfolder', reqOpts).catch(() => []),
    arrFetch(cleanUrl, apiKey, '/api/v3/qualityprofile', reqOpts).catch(() => []),
    arrFetch(cleanUrl, apiKey, '/api/v3/downloadclient', reqOpts).catch(() => []),
    svc === 'sonarr'
      ? arrFetch(cleanUrl, apiKey, '/api/v3/languageprofile', reqOpts).catch(() => [])
      : Promise.resolve([]),
  ]);

  return {
    ok: true,
    appName: status?.appName || svc,
    version: status?.version || '',
    latencyMs: statusRes.latencyMs,
    rootFolders: (rootFolders || []).map((r) => ({
      id: r.id,
      path: r.path,
      accessible: r.accessible !== false,
      freeSpace: Number(r.freeSpace || 0),
      freeSpaceFormatted: formatBytes(r.freeSpace),
    })),
    qualityProfiles: (qualityProfiles || []).map((q) => ({ id: q.id, name: q.name })),
    languageProfiles: (languageProfiles || []).map((l) => ({ id: l.id, name: l.name })),
    downloadClients: (downloadClients || []).map((dc) => ({
      id: dc.id,
      name: dc.name,
      implementation: dc.implementation || dc.implementationName || '',
      protocol: dc.protocol || '',
      enable: dc.enable !== false,
    })),
  };
}

export async function getArrInstanceDiagnostics(instance) {
  const svc = instance.service_type === 'radarr' ? 'radarr' : 'sonarr';
  try {
    const conn = await testArrConnection({
      type: svc,
      url: instance.url,
      apiKey: instance.secret,
      allowInsecureTls: instance.allow_insecure_tls,
    });
    const healthWarnings = await arrFetch(instance.url, instance.secret, '/api/v3/health', {
      fieldName: `${svc}_url`,
      allowInsecureTls: instance.allow_insecure_tls,
      retries: 0,
      timeoutMs: 6000,
    }).catch(() => []);

    if (instance.id > 0) {
      await recordInstanceHealth(instance.id, {
        status: 'ok',
        version: conn.version,
        latencyMs: conn.latencyMs,
        error: null,
      });
    }
    return {
      ok: true,
      provider: svc,
      instanceId: instance.id,
      name: instance.name,
      url: instance.url,
      serverVersion: conn.version,
      latencyMs: conn.latencyMs,
      rootFolders: conn.rootFolders,
      qualityProfiles: conn.qualityProfiles,
      languageProfiles: conn.languageProfiles,
      downloadClients: conn.downloadClients,
      healthWarnings: (Array.isArray(healthWarnings) ? healthWarnings : []).map((h) => ({
        source: h.source || '',
        type: h.type || 'warning',
        message: h.message || '',
      })),
      error: null,
    };
  } catch (err) {
    const cleanErr = redactSecrets(err.message);
    if (instance.id > 0) {
      await recordInstanceHealth(instance.id, { status: 'error', error: cleanErr });
    }
    return {
      ok: false,
      provider: svc,
      instanceId: instance.id,
      name: instance.name,
      url: instance.url,
      serverVersion: instance.server_version || '',
      latencyMs: err.latencyMs ?? null,
      rootFolders: [],
      qualityProfiles: [],
      languageProfiles: [],
      downloadClients: [],
      healthWarnings: [],
      error: cleanErr,
    };
  }
}

/**
 * Resolves the Sonarr series (existing or lookup) using Canonical TVDB mapping first
 * so split-cour seasons and OVAs map cleanly without creating duplicate or mismatched series.
 */
async function resolveSonarrSeries(inst, anime) {
  const url = inst.url;
  const apiKey = inst.secret;
  const reqOpts = { fieldName: 'sonarr_url', allowInsecureTls: inst.allow_insecure_tls };

  const { canonical, hints } = await resolveOrCreateCanonicalIdentity(anime);
  const targetSeason =
    canonical.default_tvdb_season !== null && canonical.default_tvdb_season !== undefined
      ? Number(canonical.default_tvdb_season)
      : hints.inferredTvdbSeason;
  const tvdbId = canonical.tvdb_id || anime.tvdb_id || null;

  const existingSeriesList = (await arrFetch(url, apiKey, '/api/v3/series', reqOpts).catch(() => [])) || [];
  let existing = null;
  if (anime.sonarr_series_id) {
    existing = existingSeriesList.find((s) => Number(s.id) === Number(anime.sonarr_series_id));
  }
  if (!existing && tvdbId) {
    existing = existingSeriesList.find((s) => Number(s.tvdbId) === Number(tvdbId));
  }
  if (!existing) {
    existing = existingSeriesList.find(
      (s) =>
        tokenJaccard(s.title, anime.title) >= 0.72 ||
        (anime.alt_titles || []).some((t) => tokenJaccard(s.title, t) >= 0.72)
    );
  }

  if (existing) {
    return { existing, lookupMatch: existing, canonical, targetSeason, alreadyInSonarr: true };
  }

  let results = [];
  if (tvdbId) {
    results =
      (await arrFetch(url, apiKey, `/api/v3/series/lookup?term=${encodeURIComponent(`tvdb:${tvdbId}`)}`, reqOpts)) ||
      [];
  }
  if (!results.length) {
    results =
      (await arrFetch(url, apiKey, `/api/v3/series/lookup?term=${encodeURIComponent(anime.title)}`, reqOpts)) || [];
  }

  const lookupMatch =
    (tvdbId && results.find((r) => Number(r.tvdbId) === Number(tvdbId))) ||
    results.find((r) => anime.release_year && r.year && Math.abs(r.year - anime.release_year) <= 1) ||
    results[0] ||
    null;

  return { existing: null, lookupMatch, canonical, targetSeason, alreadyInSonarr: false };
}

/**
 * Retrieves detailed Sonarr/Radarr monitoring status, quality profile, root folder,
 * season breakdown, and episode list for an anime (supports multiple instances).
 */
export async function getArrDetailsForAnime(anime, { instanceId = null } = {}) {
  const isMovie = (anime.format || '').toUpperCase() === 'MOVIE';

  if (isMovie) {
    const instances = await resolveInstancesForService('radarr', { instanceId });
    if (!instances.length) return { configured: false, service: 'radarr' };

    let chosenInst = instances[0];
    let match = null;
    for (const inst of instances) {
      const reqOpts = { fieldName: 'radarr_url', allowInsecureTls: inst.allow_insecure_tls };
      const movies = (await arrFetch(inst.url, inst.secret, '/api/v3/movie', reqOpts).catch(() => [])) || [];
      const found =
        (anime.radarr_movie_id && movies.find((m) => Number(m.id) === Number(anime.radarr_movie_id))) ||
        (anime.tmdb_id && movies.find((m) => String(m.tmdbId) === String(anime.tmdb_id))) ||
        (anime.imdb_id && movies.find((m) => m.imdbId === anime.imdb_id)) ||
        movies.find((m) => tokenJaccard(m.title, anime.title) >= 0.78);
      if (found) {
        chosenInst = inst;
        match = found;
        break;
      }
    }

    const reqOpts = { fieldName: 'radarr_url', allowInsecureTls: chosenInst.allow_insecure_tls };
    const [qualityProfiles, rootFolders] = await Promise.all([
      arrFetch(chosenInst.url, chosenInst.secret, '/api/v3/qualityprofile', reqOpts).catch(() => []),
      arrFetch(chosenInst.url, chosenInst.secret, '/api/v3/rootfolder', reqOpts).catch(() => []),
    ]);

    if (!match) {
      return {
        configured: true,
        service: 'radarr',
        instanceId: chosenInst.id,
        instanceName: chosenInst.name,
        inLibrary: false,
        monitored: false,
        hasFile: false,
        qualityProfiles: (qualityProfiles || []).map((q) => ({ id: q.id, name: q.name })),
        rootFolders: (rootFolders || []).map((r) => ({ id: r.id, path: r.path })),
      };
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
      instanceId: chosenInst.id,
      instanceName: chosenInst.name,
      inLibrary: true,
      radarrMovieId: match.id,
      tmdbId: match.tmdbId,
      title: match.title,
      monitored: Boolean(match.monitored),
      hasFile: Boolean(match.hasFile),
      qualityProfileId: match.qualityProfileId ?? null,
      rootFolderPath: match.rootFolderPath || '',
      path: match.path || '',
      qualityProfiles: (qualityProfiles || []).map((q) => ({ id: q.id, name: q.name })),
      rootFolders: (rootFolders || []).map((r) => ({ id: r.id, path: r.path })),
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

  const instances = await resolveInstancesForService('sonarr', { instanceId });
  if (!instances.length) return { configured: false, service: 'sonarr' };

  let chosenInst = instances[0];
  let resolved = null;
  for (const inst of instances) {
    const attempt = await resolveSonarrSeries(inst, anime).catch(() => null);
    if (!resolved) resolved = attempt;
    if (attempt?.existing) {
      chosenInst = inst;
      resolved = attempt;
      break;
    }
  }

  const reqOpts = { fieldName: 'sonarr_url', allowInsecureTls: chosenInst.allow_insecure_tls };
  const [qualityProfiles, rootFolders] = await Promise.all([
    arrFetch(chosenInst.url, chosenInst.secret, '/api/v3/qualityprofile', reqOpts).catch(() => []),
    arrFetch(chosenInst.url, chosenInst.secret, '/api/v3/rootfolder', reqOpts).catch(() => []),
  ]);

  const existing = resolved?.existing || null;
  const canonical = resolved?.canonical || (await resolveOrCreateCanonicalIdentity(anime)).canonical;
  const targetSeason = resolved?.targetSeason ?? 1;

  if (!existing) {
    return {
      configured: true,
      service: 'sonarr',
      instanceId: chosenInst.id,
      instanceName: chosenInst.name,
      inLibrary: false,
      targetSeason,
      canonicalTvdbId: canonical.tvdb_id,
      episodeOffset: canonical.tvdb_episode_offset,
      qualityProfiles: (qualityProfiles || []).map((q) => ({ id: q.id, name: q.name })),
      rootFolders: (rootFolders || []).map((r) => ({ id: r.id, path: r.path })),
      seasons: [],
      episodes: [],
      acquisitionState: computeAcquisitionState({
        monitored: false,
        plexAvailable: anime.plex_available,
        jellyfinAvailable: anime.jellyfin_available,
      }),
    };
  }

  const episodes =
    (await arrFetch(chosenInst.url, chosenInst.secret, `/api/v3/episode?seriesId=${existing.id}`, reqOpts).catch(
      () => []
    )) || [];
  await generateEpisodeMappings(anime, { provider: 'tvdb', sonarrEpisodes: episodes }).catch(() => {});

  const seasons = (existing.seasons || []).map((s) => {
    const sNum = Number(s.seasonNumber);
    const sEps = episodes.filter((e) => Number(e.seasonNumber) === sNum);
    const fileCount = s.statistics?.episodeFileCount ?? sEps.filter((e) => e.hasFile).length;
    const totalCount = s.statistics?.totalEpisodeCount ?? sEps.length;
    const airedCount =
      s.statistics?.episodeCount ??
      sEps.filter((e) => e.airDateUtc && Date.parse(e.airDateUtc) <= Date.now()).length;
    return {
      seasonNumber: sNum,
      monitored: Boolean(s.monitored),
      episodeFileCount: Number(fileCount),
      episodeCount: Number(airedCount),
      totalEpisodeCount: Number(totalCount),
      percentOfEpisodes: Number(
        s.statistics?.percentOfEpisodes ?? (totalCount > 0 ? Math.round((fileCount / totalCount) * 100) : 0)
      ),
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
    acquisitionState === 'fully_acquired' ? 'AVAILABLE' : monitored ? 'MONITORED' : null;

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
    instanceId: chosenInst.id,
    instanceName: chosenInst.name,
    inLibrary: true,
    sonarrSeriesId: existing.id,
    tvdbId: existing.tvdbId,
    title: existing.title,
    monitored: Boolean(existing.monitored),
    qualityProfileId: existing.qualityProfileId ?? null,
    rootFolderPath: existing.rootFolderPath || '',
    path: existing.path || '',
    qualityProfiles: (qualityProfiles || []).map((q) => ({ id: q.id, name: q.name })),
    rootFolders: (rootFolders || []).map((r) => ({ id: r.id, path: r.path })),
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
 * Adds or updates series/season/movie monitoring in Sonarr or Radarr with duplicate prevention,
 * split-cour awareness, monitoring strategy, and multi-instance support.
 */
export async function requestAnimeViaArr(
  anime,
  {
    seasonNumber = null,
    monitored = true,
    searchImmediately = true,
    qualityProfileId = null,
    rootFolderPath = null,
    monitoringStrategy = null,
    instanceId = null,
    userId = null,
  } = {}
) {
  const isMovie = (anime.format || '').toUpperCase() === 'MOVIE';

  if (isMovie) {
    const inst = await pickArrInstance('radarr', instanceId);
    if (!inst) throw new Error('Radarr is not configured in Account → Integrations.');
    const reqOpts = { fieldName: 'radarr_url', allowInsecureTls: inst.allow_insecure_tls };

    const movies = (await arrFetch(inst.url, inst.secret, '/api/v3/movie', reqOpts).catch(() => [])) || [];
    const existing =
      (anime.radarr_movie_id && movies.find((m) => Number(m.id) === Number(anime.radarr_movie_id))) ||
      (anime.tmdb_id && movies.find((m) => String(m.tmdbId) === String(anime.tmdb_id)));

    if (existing) {
      const updated = await arrFetch(inst.url, inst.secret, `/api/v3/movie/${existing.id}`, {
        ...reqOpts,
        method: 'PUT',
        body: JSON.stringify({
          ...existing,
          monitored: Boolean(monitored),
          ...(qualityProfileId ? { qualityProfileId: Number(qualityProfileId) } : {}),
          ...(rootFolderPath ? { rootFolderPath: String(rootFolderPath) } : {}),
        }),
      });
      await db.run(
        `UPDATE anime SET radarr_movie_id = ?, sonarr_monitored = ?, arr_status = ?, updated_at = datetime('now') WHERE id = ?`,
        updated.id,
        monitored ? 1 : 0,
        updated.hasFile ? 'AVAILABLE' : monitored ? 'MONITORED' : null,
        anime.id
      );
      await logMediaActivity({
        userId: userId || anime.user_id,
        eventType: 'anime_added',
        provider: 'radarr',
        instanceId: inst.id,
        animeId: anime.id,
        title: `${monitored ? 'Monitored' : 'Unmonitored'} Movie: ${anime.title}`,
        detail: `Updated existing Radarr movie #${updated.id}`,
      });
      return {
        ok: true,
        service: 'radarr',
        instanceId: inst.id,
        id: updated.id,
        monitored: Boolean(updated.monitored),
        alreadyExisted: true,
        arr_status: updated.hasFile ? 'AVAILABLE' : monitored ? 'MONITORED' : null,
      };
    }

    const query = anime.tmdb_id ? `tmdb:${anime.tmdb_id}` : anime.imdb_id ? `imdb:${anime.imdb_id}` : anime.title;
    const results = await arrFetch(
      inst.url,
      inst.secret,
      `/api/v3/movie/lookup?term=${encodeURIComponent(query)}`,
      reqOpts
    );
    const match = (results || [])[0];
    if (!match) throw new Error(`No matching movie found in Radarr for "${anime.title}".`);

    const resolvedRoot =
      rootFolderPath ||
      inst.config?.rootFolder ||
      (await arrFetch(inst.url, inst.secret, '/api/v3/rootfolder', reqOpts))?.[0]?.path;
    const resolvedQuality =
      Number(qualityProfileId) ||
      Number(inst.config?.qualityProfileId) ||
      (await arrFetch(inst.url, inst.secret, '/api/v3/qualityprofile', reqOpts))?.[0]?.id;

    if (!resolvedRoot || !resolvedQuality) {
      throw new Error('Configure Radarr Root Folder & Quality Profile in Account → Integrations.');
    }

    const added = await arrFetch(inst.url, inst.secret, '/api/v3/movie', {
      ...reqOpts,
      method: 'POST',
      body: JSON.stringify({
        title: match.title,
        tmdbId: match.tmdbId,
        qualityProfileId: resolvedQuality,
        rootFolderPath: resolvedRoot,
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
    await logMediaActivity({
      userId: userId || anime.user_id,
      eventType: 'anime_added',
      provider: 'radarr',
      instanceId: inst.id,
      animeId: anime.id,
      title: `Added to Radarr: ${anime.title}`,
      detail: `Profile #${resolvedQuality} · ${resolvedRoot}`,
    });
    return {
      ok: true,
      service: 'radarr',
      instanceId: inst.id,
      id: added?.id,
      monitored: Boolean(monitored),
      alreadyExisted: false,
      arr_status: 'REQUESTED',
    };
  }

  // TV / Series / OVA -> Sonarr with canonical TVDB + season mapping
  const inst = await pickArrInstance('sonarr', instanceId);
  if (!inst) throw new Error('Sonarr is not configured in Account → Integrations.');
  const reqOpts = { fieldName: 'sonarr_url', allowInsecureTls: inst.allow_insecure_tls };

  const { existing, lookupMatch, targetSeason, canonical } = await resolveSonarrSeries(inst, anime);
  const effectiveSeason = seasonNumber !== null && seasonNumber !== undefined ? Number(seasonNumber) : targetSeason;

  if (existing) {
    const updatedSeasons = (existing.seasons || []).map((s) =>
      Number(s.seasonNumber) === effectiveSeason ? { ...s, monitored: Boolean(monitored) } : s
    );
    const updatedSeries = await arrFetch(inst.url, inst.secret, `/api/v3/series/${existing.id}`, {
      ...reqOpts,
      method: 'PUT',
      body: JSON.stringify({
        ...existing,
        monitored: monitored ? true : existing.monitored,
        ...(qualityProfileId ? { qualityProfileId: Number(qualityProfileId) } : {}),
        ...(rootFolderPath ? { rootFolderPath: String(rootFolderPath) } : {}),
        seasons: updatedSeasons,
      }),
    });

    if (monitoringStrategy) {
      await applySonarrMonitoringStrategy(inst, existing.id, monitoringStrategy).catch(() => {});
    }

    if (canonical.tvdb_episode_offset > 0 && anime.episodes_total) {
      const eps =
        (await arrFetch(inst.url, inst.secret, `/api/v3/episode?seriesId=${existing.id}`, reqOpts).catch(() => [])) ||
        [];
      const startEp = canonical.tvdb_episode_offset + 1;
      const endEp = canonical.tvdb_episode_offset + Number(anime.episodes_total);
      const courIds = eps
        .filter(
          (e) =>
            Number(e.seasonNumber) === effectiveSeason &&
            Number(e.episodeNumber) >= startEp &&
            Number(e.episodeNumber) <= endEp
        )
        .map((e) => e.id);
      if (courIds.length > 0) {
        await arrFetch(inst.url, inst.secret, '/api/v3/episode/monitor', {
          ...reqOpts,
          method: 'PUT',
          body: JSON.stringify({ episodeIds: courIds, monitored: Boolean(monitored) }),
        }).catch(() => {});
      }
    }

    if (monitored && searchImmediately) {
      await arrFetch(inst.url, inst.secret, '/api/v3/command', {
        ...reqOpts,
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
    await logMediaActivity({
      userId: userId || anime.user_id,
      eventType: 'anime_added',
      provider: 'sonarr',
      instanceId: inst.id,
      animeId: anime.id,
      title: `${monitored ? 'Monitored' : 'Unmonitored'} S${effectiveSeason}: ${anime.title}`,
      detail: `Sonarr series #${updatedSeries.id}`,
    });
    return {
      ok: true,
      service: 'sonarr',
      instanceId: inst.id,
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

  const resolvedRoot =
    rootFolderPath ||
    inst.config?.rootFolder ||
    (await arrFetch(inst.url, inst.secret, '/api/v3/rootfolder', reqOpts))?.[0]?.path;
  const resolvedQuality =
    Number(qualityProfileId) ||
    Number(inst.config?.qualityProfileId) ||
    (await arrFetch(inst.url, inst.secret, '/api/v3/qualityprofile', reqOpts))?.[0]?.id;

  if (!resolvedRoot || !resolvedQuality) {
    throw new Error('Configure Sonarr Root Folder & Quality Profile in Account → Integrations.');
  }

  const seasonsPayload = Array.isArray(lookupMatch.seasons)
    ? lookupMatch.seasons.map((s) => ({
        ...s,
        monitored:
          seasonNumber !== null
            ? Number(s.seasonNumber) === effectiveSeason
            : Number(s.seasonNumber) === effectiveSeason || Number(s.seasonNumber) > 0,
      }))
    : undefined;

  const added = await arrFetch(inst.url, inst.secret, '/api/v3/series', {
    ...reqOpts,
    method: 'POST',
    body: JSON.stringify({
      title: lookupMatch.title,
      tvdbId: lookupMatch.tvdbId,
      qualityProfileId: resolvedQuality,
      rootFolderPath: resolvedRoot,
      seriesType: 'anime',
      seasonFolder: true,
      monitored: Boolean(monitored),
      ...(seasonsPayload ? { seasons: seasonsPayload } : {}),
      addOptions: {
        monitor: monitoringStrategy || 'all',
        searchForMissingEpisodes: Boolean(searchImmediately && monitored),
      },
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
  await logMediaActivity({
    userId: userId || anime.user_id,
    eventType: 'anime_added',
    provider: 'sonarr',
    instanceId: inst.id,
    animeId: anime.id,
    title: `Added to Sonarr: ${anime.title}`,
    detail: `Season ${effectiveSeason} · Profile #${resolvedQuality} · ${resolvedRoot}`,
  });
  return {
    ok: true,
    service: 'sonarr',
    instanceId: inst.id,
    id: added?.id,
    seasonNumber: effectiveSeason,
    monitored: Boolean(monitored),
    alreadyExisted: false,
    arr_status: 'REQUESTED',
  };
}

async function applySonarrMonitoringStrategy(inst, seriesId, strategy) {
  const allowed = ['all', 'future', 'missing', 'existing', 'firstSeason', 'latestSeason', 'none'];
  if (!allowed.includes(strategy)) return;
  const reqOpts = { fieldName: 'sonarr_url', allowInsecureTls: inst.allow_insecure_tls };
  await arrFetch(inst.url, inst.secret, '/api/v3/seasonpass', {
    ...reqOpts,
    method: 'POST',
    body: JSON.stringify({
      series: [{ id: Number(seriesId), monitored: strategy !== 'none' }],
      monitoringOptions: { monitor: strategy },
    }),
  });
}

/**
 * Updates quality profile, root folder, monitored state, or monitoring strategy on an existing Sonarr/Radarr item.
 */
export async function updateArrItemSettings(
  anime,
  { qualityProfileId = null, rootFolderPath = null, monitored = undefined, monitoringStrategy = null, instanceId = null } = {}
) {
  const isMovie = (anime.format || '').toUpperCase() === 'MOVIE';
  const service = isMovie ? 'radarr' : 'sonarr';
  const inst = await pickArrInstance(service, instanceId);
  if (!inst) throw new Error(`${service} is not configured.`);
  const reqOpts = { fieldName: `${service}_url`, allowInsecureTls: inst.allow_insecure_tls };
  await validateArrProfileAndRoot(inst, service, { qualityProfileId, rootFolderPath });

  if (isMovie) {
    let movieId = anime.radarr_movie_id;
    if (!movieId) {
      const d = await getArrDetailsForAnime(anime, { instanceId: inst.id });
      movieId = d.radarrMovieId;
    }
    if (!movieId) throw new Error('Movie is not in Radarr yet.');
    const current = await arrFetch(inst.url, inst.secret, `/api/v3/movie/${movieId}`, reqOpts);
    const updated = await arrFetch(inst.url, inst.secret, `/api/v3/movie/${movieId}`, {
      ...reqOpts,
      method: 'PUT',
      body: JSON.stringify({
        ...current,
        ...(qualityProfileId !== null && qualityProfileId !== undefined ? { qualityProfileId: Number(qualityProfileId) } : {}),
        ...(rootFolderPath ? { rootFolderPath: String(rootFolderPath) } : {}),
        ...(monitored !== undefined ? { monitored: Boolean(monitored) } : {}),
      }),
    });
    if (monitored !== undefined) {
      await db.run(`UPDATE anime SET sonarr_monitored = ?, updated_at = datetime('now') WHERE id = ?`, monitored ? 1 : 0, anime.id);
    }
    await logMediaActivity({
      userId: anime.user_id,
      eventType: 'settings_updated',
      provider: 'radarr',
      instanceId: inst.id,
      animeId: anime.id,
      title: `Updated Radarr Settings: ${anime.title}`,
      detail: `Profile #${updated.qualityProfileId} · ${updated.rootFolderPath || ''}`,
    });
    return {
      ok: true,
      service: 'radarr',
      id: updated.id,
      qualityProfileId: updated.qualityProfileId,
      rootFolderPath: updated.rootFolderPath,
      monitored: Boolean(updated.monitored),
    };
  }

  let seriesId = anime.sonarr_series_id;
  if (!seriesId) {
    const d = await getArrDetailsForAnime(anime, { instanceId: inst.id });
    seriesId = d.sonarrSeriesId;
  }
  if (!seriesId) throw new Error('Series is not in Sonarr yet.');
  const current = await arrFetch(inst.url, inst.secret, `/api/v3/series/${seriesId}`, reqOpts);
  const updated = await arrFetch(inst.url, inst.secret, `/api/v3/series/${seriesId}`, {
    ...reqOpts,
    method: 'PUT',
    body: JSON.stringify({
      ...current,
      ...(qualityProfileId !== null && qualityProfileId !== undefined ? { qualityProfileId: Number(qualityProfileId) } : {}),
      ...(rootFolderPath ? { rootFolderPath: String(rootFolderPath) } : {}),
      ...(monitored !== undefined ? { monitored: Boolean(monitored) } : {}),
    }),
  });
  if (monitoringStrategy) {
    await applySonarrMonitoringStrategy(inst, seriesId, monitoringStrategy).catch(() => {});
  }
  if (monitored !== undefined) {
    await db.run(`UPDATE anime SET sonarr_monitored = ?, updated_at = datetime('now') WHERE id = ?`, monitored ? 1 : 0, anime.id);
  }
  await logMediaActivity({
    userId: anime.user_id,
    eventType: 'settings_updated',
    provider: 'sonarr',
    instanceId: inst.id,
    animeId: anime.id,
    title: `Updated Sonarr Settings: ${anime.title}`,
    detail: `Profile #${updated.qualityProfileId}${monitoringStrategy ? ` · Strategy: ${monitoringStrategy}` : ''}`,
  });
  return {
    ok: true,
    service: 'sonarr',
    id: updated.id,
    qualityProfileId: updated.qualityProfileId,
    rootFolderPath: updated.rootFolderPath,
    monitored: Boolean(updated.monitored),
    monitoringStrategy: monitoringStrategy || null,
  };
}

/**
 * Executes bulk & franchise acquisition operations across Sonarr and Radarr cleanly.
 */
export async function executeBulkArrOperation(
  userId,
  {
    animeIds = [],
    action = 'bulk_monitor',
    qualityProfileId = null,
    rootFolderPath = null,
    monitoringStrategy = null,
    searchImmediately = false,
    instanceId = null,
  } = {}
) {
  const userAnime = await getAllAnimeForUser(userId);
  const byId = new Map(userAnime.map((a) => [Number(a.id), a]));
  const targetIds = new Set((animeIds || []).map(Number).filter((id) => byId.has(id)));

  // Franchise expansion: pull all related entries in the user's library via anime_relations
  if (action === 'franchise_monitor' && targetIds.size > 0) {
    const seedAnilistIds = new Set(
      [...targetIds].map((id) => byId.get(id)?.anilist_id).filter(Boolean).map(Number)
    );
    if (seedAnilistIds.size > 0) {
      const relations = await db
        .all(`SELECT source_anilist_id, target_anilist_id FROM anime_relations`)
        .catch(() => []);
      const relatedAnilist = new Set(seedAnilistIds);
      for (let hop = 0; hop < 3; hop += 1) {
        for (const r of relations) {
          const s = Number(r.source_anilist_id);
          const t = Number(r.target_anilist_id);
          if (relatedAnilist.has(s)) relatedAnilist.add(t);
          if (relatedAnilist.has(t)) relatedAnilist.add(s);
        }
      }
      for (const a of userAnime) {
        if (a.anilist_id && relatedAnilist.has(Number(a.anilist_id))) {
          targetIds.add(Number(a.id));
        }
      }
    }
  }

  const results = [];
  for (const id of targetIds) {
    const anime = byId.get(id);
    if (!anime) continue;
    try {
      let res;
      if (action === 'bulk_add' || action === 'bulk_monitor' || action === 'franchise_monitor') {
        res = await requestAnimeViaArr(anime, {
          monitored: true,
          searchImmediately: Boolean(searchImmediately),
          qualityProfileId,
          rootFolderPath,
          monitoringStrategy,
          instanceId,
          userId,
        });
      } else if (action === 'bulk_unmonitor') {
        res = await updateArrItemSettings(anime, { monitored: false, instanceId });
      } else if (action === 'bulk_quality_profile') {
        res = await updateArrItemSettings(anime, { qualityProfileId, instanceId });
      } else if (action === 'bulk_root_folder') {
        res = await updateArrItemSettings(anime, { rootFolderPath, instanceId });
      } else if (action === 'bulk_search_missing') {
        const isMovie = (anime.format || '').toUpperCase() === 'MOVIE';
        const service = isMovie ? 'radarr' : 'sonarr';
        const inst = await pickArrInstance(service, instanceId);
        if (!inst) throw new Error(`${service} is not configured.`);
        const reqOpts = { fieldName: `${service}_url`, allowInsecureTls: inst.allow_insecure_tls };
        if (isMovie) {
          const mId = anime.radarr_movie_id || (await getArrDetailsForAnime(anime, { instanceId: inst.id })).radarrMovieId;
          if (!mId) throw new Error('Movie is not in Radarr yet.');
          await arrFetch(inst.url, inst.secret, '/api/v3/command', {
            ...reqOpts,
            method: 'POST',
            body: JSON.stringify({ name: 'MoviesSearch', movieIds: [Number(mId)] }),
          });
          res = { ok: true, service: 'radarr', triggered: 'MoviesSearch', id: mId };
        } else {
          const sId = anime.sonarr_series_id || (await getArrDetailsForAnime(anime, { instanceId: inst.id })).sonarrSeriesId;
          if (!sId) throw new Error('Series is not in Sonarr yet.');
          await arrFetch(inst.url, inst.secret, '/api/v3/command', {
            ...reqOpts,
            method: 'POST',
            body: JSON.stringify({ name: 'SeriesSearch', seriesId: Number(sId) }),
          });
          res = { ok: true, service: 'sonarr', triggered: 'SeriesSearch', id: sId };
        }
      } else {
        throw new Error(`Unsupported bulk action: ${action}`);
      }
      results.push({ animeId: anime.id, title: anime.title, ok: true, ...res });
    } catch (err) {
      results.push({ animeId: anime.id, title: anime.title, ok: false, error: redactSecrets(err.message) });
    }
  }

  return {
    ok: true,
    action,
    totalTargeted: targetIds.size,
    succeeded: results.filter((r) => r.ok).length,
    failed: results.filter((r) => !r.ok).length,
    results,
  };
}

export async function toggleSonarrEpisodeMonitoring(anime, episodeIds, monitored, { instanceId = null } = {}) {
  const inst = await pickArrInstance('sonarr', instanceId);
  if (!inst) throw new Error('Sonarr is not configured.');
  if (!Array.isArray(episodeIds) || episodeIds.length === 0) {
    throw new Error('Select at least one episode.');
  }
  const reqOpts = { fieldName: 'sonarr_url', allowInsecureTls: inst.allow_insecure_tls };
  const res = await arrFetch(inst.url, inst.secret, '/api/v3/episode/monitor', {
    ...reqOpts,
    method: 'PUT',
    body: JSON.stringify({ episodeIds: episodeIds.map(Number), monitored: Boolean(monitored) }),
  });
  await addSyncLog('sonarr', 'ok', `${monitored ? 'Monitored' : 'Unmonitored'} ${episodeIds.length} episode(s) of "${anime.title}"`);
  return { ok: true, episodes: res };
}

/**
 * Interactive release search — strictly READ-ONLY (never triggers a download automatically!).
 */
export async function searchArrReleases(anime, { seasonNumber = null, episodeId = null, instanceId = null } = {}) {
  const settings = await getIntegrationSettings();
  const isMovie = (anime.format || '').toUpperCase() === 'MOVIE';
  const prefs = safeJsonParse(settings.arr_release_prefs, {});
  const { canonical } = await resolveOrCreateCanonicalIdentity(anime).catch(() => ({ canonical: null }));

  if (isMovie) {
    const inst = await pickArrInstance('radarr', instanceId);
    if (!inst) throw new Error('Radarr is not configured.');
    const reqOpts = { fieldName: 'radarr_url', allowInsecureTls: inst.allow_insecure_tls };

    let movieId = anime.radarr_movie_id;
    if (!movieId) {
      const details = await getArrDetailsForAnime(anime, { instanceId: inst.id });
      movieId = details.radarrMovieId;
    }
    if (!movieId) throw new Error('Add this movie to Radarr first before searching releases.');
    const releases =
      (await arrFetch(inst.url, inst.secret, `/api/v3/release?movieId=${movieId}`, reqOpts, 25000)) || [];
    return {
      service: 'radarr',
      instanceId: inst.id,
      releasePreferences: prefs,
      releases: scoreReleasesWithPreferences(releases.map(normalizeArrRelease), prefs, {
        anime,
        canonical,
        targetSeason: null,
      }),
    };
  }

  const inst = await pickArrInstance('sonarr', instanceId);
  if (!inst) throw new Error('Sonarr is not configured.');
  const reqOpts = { fieldName: 'sonarr_url', allowInsecureTls: inst.allow_insecure_tls };

  let seriesId = anime.sonarr_series_id;
  let targetSeason = seasonNumber;
  if (!seriesId) {
    const details = await getArrDetailsForAnime(anime, { instanceId: inst.id });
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

  const releases =
    (await arrFetch(inst.url, inst.secret, `/api/v3/release?${qs.toString()}`, reqOpts, 25000)) || [];
  return {
    service: 'sonarr',
    instanceId: inst.id,
    seriesId,
    seasonNumber: targetSeason,
    releasePreferences: prefs,
    releases: scoreReleasesWithPreferences(releases.map(normalizeArrRelease), prefs, {
      anime,
      canonical,
      targetSeason,
    }),
  };
}

/**
 * Parses fansub release group, codec, HDR, audio/subtitle languages, max file size,
 * duplicate releases, and anime episode-mapping anomalies, then ranks releases by user preferences.
 */
export function scoreReleasesWithPreferences(releases, prefs = {}, context = {}) {
  const prefRes = String(prefs.resolution || '').toLowerCase();
  const prefCodec = String(prefs.codec || '').toLowerCase();
  const prefHdr = Boolean(prefs.preferHdr);
  const prefLang = String(prefs.language || '').toLowerCase();
  const prefSub = String(prefs.subtitles || '').toLowerCase();
  const maxSizeGb = Number(prefs.maxSizeGb || 0);
  const preferredGroups = Array.isArray(prefs.preferredGroups)
    ? prefs.preferredGroups.map((g) => String(g).toLowerCase()).filter(Boolean)
    : [];
  const blockedGroups = Array.isArray(prefs.blockedGroups)
    ? prefs.blockedGroups.map((g) => String(g).toLowerCase()).filter(Boolean)
    : [];

  const seenFingerprints = new Map();

  return releases
    .map((rel) => {
      const { parsed, warnings: mappingWarnings } = context?.anime
        ? detectReleaseMappingIssues(rel, context.anime, {
            canonical: context.canonical,
            targetSeason: context.targetSeason,
          })
        : { parsed: parseAnimeReleaseTitle(rel.title || ''), warnings: [] };

      const t = String(rel.title || '').toLowerCase();
      const codec = parsed.videoCodec;
      const hdr = parsed.hdrFormat;
      const dualAudio = parsed.dualAudio;
      const releaseGroup = parsed.releaseGroup;
      const effectiveResolution = rel.resolution ? `${rel.resolution}p` : parsed.resolution;

      let prefScore = Number(rel.customFormatScore || 0);
      const matchedPrefs = [];
      const warnings = [...mappingWarnings];
      const rejectionReasons = [...(Array.isArray(rel.rejections) ? rel.rejections : [])];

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
        const langJoined = [
          ...(rel.languages || []),
          ...parsed.audioLanguages,
          dualAudio ? 'dual audio english' : '',
        ]
          .join(' ')
          .toLowerCase();
        if (langJoined.includes(prefLang) || t.includes(prefLang)) {
          prefScore += 25;
          matchedPrefs.push(prefs.language);
        }
      }
      if (prefSub) {
        const subJoined = [...parsed.subtitleLanguages, t].join(' ').toLowerCase();
        if (subJoined.includes(prefSub)) {
          prefScore += 15;
          matchedPrefs.push(prefs.subtitles);
        }
      }
      if (maxSizeGb > 0 && Number(rel.size || 0) > maxSizeGb * 1024 * 1024 * 1024) {
        prefScore -= 45;
        const msg = `Exceeds max file size limit (${formatBytes(rel.size)} > ${maxSizeGb} GB)`;
        warnings.push(msg);
        rejectionReasons.push(msg);
      }
      if (releaseGroup) {
        const lg = releaseGroup.toLowerCase();
        if (preferredGroups.some((g) => lg.includes(g))) {
          prefScore += 30;
          matchedPrefs.push(`Group: ${releaseGroup}`);
        }
        if (blockedGroups.some((g) => lg.includes(g))) {
          prefScore -= 60;
          const msg = `Blocked release group: ${releaseGroup}`;
          warnings.push(msg);
          rejectionReasons.push(msg);
        }
      }
      if (mappingWarnings.length > 0) {
        prefScore -= 35;
      }
      if (rel.rejected) prefScore -= 40;
      if (rel.seeders && rel.seeders >= 10) prefScore += 8;

      // Duplicate release fingerprint across indexers
      const fp = [
        (releaseGroup || 'nogroup').toLowerCase(),
        (effectiveResolution || 'any').toLowerCase(),
        (codec || 'any').toLowerCase(),
        parsed.seasonNumber ?? rel.seasonNumber ?? '',
        parsed.episodeNumber ?? (rel.episodeNumbers || []).join(','),
      ].join('|');
      const isDuplicate = seenFingerprints.has(fp);
      if (!isDuplicate) seenFingerprints.set(fp, rel.guid);
      else warnings.push('Duplicate release across indexers');

      return {
        ...rel,
        codec,
        hdr,
        dualAudio,
        releaseGroup,
        parsedSeason: parsed.seasonNumber,
        parsedEpisode: parsed.episodeNumber,
        absoluteEpisodeNumber: parsed.absoluteEpisodeNumber,
        subtitleLanguages: parsed.subtitleLanguages,
        audioLanguages: [...new Set([...(rel.languages || []), ...parsed.audioLanguages])],
        isBatch: parsed.isBatch,
        isSpecial: parsed.isSpecial,
        isDuplicate,
        mappingWarnings,
        rejectionReasons: [...new Set(rejectionReasons)],
        preferenceScore: Math.round(prefScore),
        matchedPrefs,
        preferenceWarnings: warnings,
      };
    })
    .sort((a, b) => b.preferenceScore - a.preferenceScore || (b.seeders || 0) - (a.seeders || 0));
}

/**
 * Automatically selects the highest-scoring clean release according to user preferences (or previews if dryRun).
 */
export async function autoSelectAndGrabBestRelease(
  anime,
  { seasonNumber = null, episodeId = null, dryRun = false, instanceId = null, allowDowngrade = false } = {}
) {
  const search = await searchArrReleases(anime, { seasonNumber, episodeId, instanceId });

  // Determine highest currently playable resolution so we never downgrade existing local quality unintentionally
  let bestExistingResRank = 0;
  if (!allowDowngrade && anime?.user_id && anime?.id) {
    const existingRows = await db
      .all(
        `SELECT resolution FROM media_availability
         WHERE user_id = ? AND anime_id = ? AND removed_at IS NULL AND accessible = 1`,
        Number(anime.user_id),
        Number(anime.id)
      )
      .catch(() => []);
    for (const r of existingRows) {
      bestExistingResRank = Math.max(bestExistingResRank, resolutionRank(r.resolution));
    }
  }

  const candidates = (search.releases || []).filter((r) => {
    if (r.rejected) return false;
    if ((r.mappingWarnings || []).length > 0) return false;
    if ((r.rejectionReasons || []).some((m) => /blocked release group|exceeds max file size/i.test(m))) return false;
    if (bestExistingResRank > 0) {
      const candRank = resolutionRank(r.parsed?.resolution || r.quality || r.resolution);
      if (candRank > 0 && candRank < bestExistingResRank) return false;
    }
    return true;
  });
  const selected = candidates[0] || null;
  if (!selected) {
    return {
      ok: false,
      dryRun,
      service: search.service,
      reason: 'No eligible release matched your quality/group/size preferences without warnings.',
      totalEvaluated: (search.releases || []).length,
    };
  }
  if (dryRun) {
    return {
      ok: true,
      dryRun: true,
      service: search.service,
      selected,
      totalEvaluated: (search.releases || []).length,
    };
  }
  const grabbed = await grabArrRelease(anime, {
    guid: selected.guid,
    indexerId: selected.indexerId,
    instanceId: search.instanceId,
  });
  return {
    ok: true,
    dryRun: false,
    service: search.service,
    selected,
    grabbed,
    totalEvaluated: (search.releases || []).length,
  };
}

/**
 * Cancels / removes an item from the Sonarr or Radarr download queue.
 */
export async function cancelArrDownload(
  service,
  queueItemId,
  { removeFromClient = true, blocklist = false, instanceId = null } = {}
) {
  const svc = service === 'radarr' ? 'radarr' : 'sonarr';
  const inst = await pickArrInstance(svc, instanceId);
  if (!inst) throw new Error(`${svc} is not configured.`);

  const idNum = Number(String(queueItemId).replace(/^(sonarr|radarr):(?:\d+:)?/, ''));
  if (!Number.isFinite(idNum) || idNum <= 0) throw new Error('Invalid queue item ID.');

  const qs = new URLSearchParams({
    removeFromClient: removeFromClient ? 'true' : 'false',
    blocklist: blocklist ? 'true' : 'false',
  });
  await arrFetch(inst.url, inst.secret, `/api/v3/queue/${idNum}?${qs.toString()}`, {
    fieldName: `${svc}_url`,
    allowInsecureTls: inst.allow_insecure_tls,
    method: 'DELETE',
    expectJson: false,
  });
  queueCache.ts = 0;
  speedTracker.delete(`${svc}:${inst.id}:${idNum}`);
  await addSyncLog(svc, 'ok', `Cancelled queue item #${idNum}${blocklist ? ' (blocklisted)' : ''}`);
  return { ok: true, service: svc, instanceId: inst.id, id: idNum };
}

/**
 * Retries a failed/stalled download by removing & blocklisting the bad release, then triggering a fresh search.
 */
export async function retryFailedArrDownload(
  service,
  queueItemId,
  { seriesId = null, seasonNumber = null, episodeId = null, movieId = null, instanceId = null, userId = null } = {}
) {
  const svc = service === 'radarr' ? 'radarr' : 'sonarr';
  const inst = await pickArrInstance(svc, instanceId);
  if (!inst) throw new Error(`${svc} is not configured.`);
  const reqOpts = { fieldName: `${svc}_url`, allowInsecureTls: inst.allow_insecure_tls };

  await cancelArrDownload(svc, queueItemId, { removeFromClient: true, blocklist: true, instanceId: inst.id });

  let commandBody = null;
  if (svc === 'radarr' && movieId) {
    commandBody = { name: 'MoviesSearch', movieIds: [Number(movieId)] };
  } else if (svc === 'sonarr') {
    if (episodeId) commandBody = { name: 'EpisodeSearch', episodeIds: [Number(episodeId)] };
    else if (seriesId && seasonNumber !== null && seasonNumber !== undefined) {
      commandBody = { name: 'SeasonSearch', seriesId: Number(seriesId), seasonNumber: Number(seasonNumber) };
    } else if (seriesId) {
      commandBody = { name: 'SeriesSearch', seriesId: Number(seriesId) };
    }
  }

  let searchTriggered = false;
  if (commandBody) {
    await arrFetch(inst.url, inst.secret, '/api/v3/command', {
      ...reqOpts,
      method: 'POST',
      body: JSON.stringify(commandBody),
    });
    searchTriggered = true;
  }

  await logMediaActivity({
    userId,
    eventType: 'download_retried',
    provider: svc,
    instanceId: inst.id,
    title: `Retried failed ${svc} download`,
    detail: `Blocklisted queue item #${queueItemId}${searchTriggered ? ` & triggered ${commandBody.name}` : ''}`,
  });
  return { ok: true, service: svc, blocklisted: true, searchTriggered, command: commandBody?.name || null };
}

/**
 * Notifies ALL configured media server instances (Plex, Jellyfin, Emby) to refresh library metadata after acquisition.
 * (Fixed bug where settings.plex_section_id was referenced instead of settings.plex_library_section_id!)
 */
export async function triggerMediaServerRefresh({ userId = null } = {}) {
  const [plexInsts, jfInsts, embyInsts] = await Promise.all([
    resolveInstancesForService('plex'),
    resolveInstancesForService('jellyfin'),
    resolveInstancesForService('emby'),
  ]);
  const triggered = [];

  for (const inst of plexInsts) {
    try {
      const sectionId = inst.config?.sectionId || '';
      const ep = sectionId
        ? `/library/sections/${encodeURIComponent(sectionId)}/refresh`
        : '/library/sections/all/refresh';
      await integrationHttpRequest({
        url: joinServiceUrl(inst.url, ep),
        fieldName: 'plex_url',
        method: 'GET',
        headers: { 'X-Plex-Token': inst.secret },
        allowInsecureTls: inst.allow_insecure_tls,
        timeoutMs: 6000,
        retries: 0,
        expectJson: false,
      });
      triggered.push(`plex:${inst.name}`);
    } catch {
      // Non-fatal
    }
  }

  for (const inst of jfInsts) {
    try {
      const libId = inst.config?.libraryId || '';
      const ep = libId ? `/Items/${encodeURIComponent(libId)}/Refresh?Recursive=true` : '/Library/Refresh';
      await integrationHttpRequest({
        url: joinServiceUrl(inst.url, ep),
        fieldName: 'jellyfin_url',
        method: 'POST',
        headers: { 'X-Emby-Token': inst.secret },
        allowInsecureTls: inst.allow_insecure_tls,
        timeoutMs: 6000,
        retries: 0,
        expectJson: false,
      });
      triggered.push(`jellyfin:${inst.name}`);
    } catch {
      // Non-fatal
    }
  }

  for (const inst of embyInsts) {
    try {
      await integrationHttpRequest({
        url: joinServiceUrl(inst.url, '/emby/Library/Refresh'),
        fieldName: 'emby_url',
        method: 'POST',
        headers: { 'X-Emby-Token': inst.secret },
        allowInsecureTls: inst.allow_insecure_tls,
        timeoutMs: 6000,
        retries: 0,
        expectJson: false,
      });
      triggered.push(`emby:${inst.name}`);
    } catch {
      // Non-fatal
    }
  }

  if (triggered.length > 0) {
    await logMediaActivity({
      userId,
      eventType: 'library_refreshed',
      provider: 'system',
      title: 'Triggered Media Server Refreshes',
      detail: triggered.join(', '),
    });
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
 * Includes duplicate-grab protection (in-flight lock + 45s dedupe window) and
 * timeout reconciliation against remote queue/history so uncertain network timeouts
 * never blindly double-grab an already accepted release.
 */
export async function grabArrRelease(anime, { guid, indexerId, instanceId = null }) {
  if (!guid || indexerId === undefined || indexerId === null) {
    throw new Error('Release guid and indexerId are required to grab a release.');
  }
  const isMovie = (anime.format || '').toUpperCase() === 'MOVIE';
  const service = isMovie ? 'radarr' : 'sonarr';
  const inst = await pickArrInstance(service, instanceId);
  if (!inst) throw new Error(`${service} is not configured.`);

  const grabKey = `${service}:${inst.id}:${anime.id}:${String(guid)}`;
  const now = Date.now();
  for (const [k, ts] of recentGrabs.entries()) {
    if (now - ts > GRAB_DEDUPE_TTL_MS) recentGrabs.delete(k);
  }
  if (inflightGrabs.has(grabKey) || (recentGrabs.has(grabKey) && now - recentGrabs.get(grabKey) < GRAB_DEDUPE_TTL_MS)) {
    return {
      ok: true,
      service,
      instanceId: inst.id,
      deduplicated: true,
      message: 'This release was already submitted to the download queue moments ago.',
    };
  }

  inflightGrabs.add(grabKey);
  try {
    let result = null;
    let reconciledAfterTimeout = false;
    try {
      result = await arrFetch(inst.url, inst.secret, '/api/v3/release', {
        fieldName: `${service}_url`,
        allowInsecureTls: inst.allow_insecure_tls,
        method: 'POST',
        retries: 0, // Never blindly retry non-idempotent POST grab before reconciling!
        body: JSON.stringify({ guid: String(guid), indexerId: Number(indexerId) }),
      });
    } catch (err) {
      const isTimeout = err?.code === 'ETIMEDOUT' || /timed out|abort/i.test(String(err?.message || ''));
      if (!isTimeout) throw err;

      // Timeout reconciliation: verify whether remote Sonarr/Radarr accepted the grab into queue/history
      const queueRes = await arrFetch(
        inst.url,
        inst.secret,
        '/api/v3/queue?page=1&pageSize=50',
        { fieldName: `${service}_url`, allowInsecureTls: inst.allow_insecure_tls, retries: 0 },
        6000
      ).catch(() => null);
      const foundInQueue = (queueRes?.records || []).some(
        (rec) =>
          (anime.sonarr_series_id && Number(rec.seriesId) === Number(anime.sonarr_series_id)) ||
          (anime.radarr_movie_id && Number(rec.movieId) === Number(anime.radarr_movie_id))
      );
      if (foundInQueue) {
        reconciledAfterTimeout = true;
        result = { reconciled: true };
      } else {
        throw new Error(
          `Release grab request timed out and could not be confirmed in ${service} queue. Please check queue before retrying.`
        );
      }
    }

    recentGrabs.set(grabKey, Date.now());
    await db.run(
      `UPDATE anime SET arr_status = 'DOWNLOADING', updated_at = datetime('now') WHERE id = ?`,
      anime.id
    );
    queueCache.ts = 0;
    await addSyncLog(service, 'ok', `Sent selected release to ${service} for "${anime.title}"`);
    await logMediaActivity({
      userId: anime.user_id,
      eventType: 'download_started',
      provider: service,
      instanceId: inst.id,
      animeId: anime.id,
      title: `Download Started: ${anime.title}`,
      detail: `Grabbed release via ${inst.name}${reconciledAfterTimeout ? ' (reconciled after timeout)' : ''}`,
    });
    return { ok: true, service, instanceId: inst.id, reconciledAfterTimeout, result };
  } finally {
    inflightGrabs.delete(grabKey);
  }
}

function mapArrQueueStatus(item) {
  const status = String(item.status || '').toLowerCase();
  const tracked = String(item.trackedDownloadStatus || '').toLowerCase();
  const state = String(item.trackedDownloadState || '').toLowerCase();

  if (tracked === 'error' || status === 'failed' || state === 'importfailed') return 'failed';
  if (status === 'paused') return 'paused';
  if (status === 'completed' || state === 'imported' || state === 'importpending') return 'completed';
  if (
    status === 'downloading' ||
    (Number(item.size || 0) > 0 && Number(item.sizeleft || 0) < Number(item.size || 0))
  ) {
    return 'downloading';
  }
  return 'queued';
}

/**
 * Polls live download progress from ALL configured Sonarr & Radarr instances,
 * detects stalled & pending-import downloads, and correlates items with the user's watchlist.
 */
export async function getArrDownloadQueue(userId, { bypassCache = false } = {}) {
  const [sonarrInstances, radarrInstances] = await Promise.all([
    resolveInstancesForService('sonarr'),
    resolveInstancesForService('radarr'),
  ]);

  if (!sonarrInstances.length && !radarrInstances.length) {
    return { configured: false, items: [], errors: [], updatedAt: new Date().toISOString() };
  }

  let rawCombined;
  if (!bypassCache && queueCache.data && Date.now() - queueCache.ts < 4000) {
    rawCombined = queueCache.data;
  } else {
    const rawItems = [];
    const errors = [];

    for (const inst of sonarrInstances) {
      try {
        const res = await arrFetch(
          inst.url,
          inst.secret,
          '/api/v3/queue?page=1&pageSize=100&includeSeries=true&includeEpisode=true&includeUnknownSeriesItems=false',
          { fieldName: 'sonarr_url', allowInsecureTls: inst.allow_insecure_tls, retries: 0 },
          8000
        );
        for (const rec of res?.records || []) {
          rawItems.push({ service: 'sonarr', instanceId: inst.id, instanceName: inst.name, rec });
        }
      } catch (err) {
        errors.push({ service: 'sonarr', instanceId: inst.id, name: inst.name, error: redactSecrets(err.message) });
      }
    }

    for (const inst of radarrInstances) {
      try {
        const res = await arrFetch(
          inst.url,
          inst.secret,
          '/api/v3/queue?page=1&pageSize=100&includeMovie=true',
          { fieldName: 'radarr_url', allowInsecureTls: inst.allow_insecure_tls, retries: 0 },
          8000
        );
        for (const rec of res?.records || []) {
          rawItems.push({ service: 'radarr', instanceId: inst.id, instanceName: inst.name, rec });
        }
      } catch (err) {
        errors.push({ service: 'radarr', instanceId: inst.id, name: inst.name, error: redactSecrets(err.message) });
      }
    }

    rawCombined = { rawItems, errors, updatedAt: new Date().toISOString() };
    queueCache.ts = Date.now();
    queueCache.data = rawCombined;
  }

  const userAnime = await getAllAnimeForUser(userId);
  const now = Date.now();
  const items = [];

  for (const { service, instanceId, instanceName, rec } of rawCombined.rawItems) {
    const size = Number(rec.size || 0);
    const sizeleft = Number(rec.sizeleft ?? size);
    const downloadedBytes = Math.max(0, size - sizeleft);
    const percent = size > 0 ? Math.min(100, Number(((downloadedBytes / size) * 100).toFixed(1))) : 0;

    const trackKey = `${service}:${instanceId}:${rec.id}`;
    const prev = speedTracker.get(trackKey);
    let speedBytesPerSec = 0;
    let zeroTicks = 0;
    if (prev && now > prev.ts && downloadedBytes >= prev.downloadedBytes) {
      speedBytesPerSec = Math.round(((downloadedBytes - prev.downloadedBytes) * 1000) / (now - prev.ts));
      zeroTicks = speedBytesPerSec === 0 && sizeleft > 0 ? (prev.zeroTicks || 0) + 1 : 0;
    }
    speedTracker.set(trackKey, { ts: now, downloadedBytes, zeroTicks });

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

    const mappedStatus = mapArrQueueStatus(rec);
    const trackedState = String(rec.trackedDownloadState || '').toLowerCase();
    const pendingImport =
      trackedState === 'importpending' ||
      (mappedStatus === 'completed' && trackedState !== 'imported');
    const stalled =
      String(rec.status || '').toLowerCase() === 'warning' ||
      statusMessages.some((m) => /stalled|no connections|metadata/i.test(String(m))) ||
      (mappedStatus === 'downloading' && zeroTicks >= 3);

    items.push({
      queueId: `${service}:${instanceId}:${rec.id}`,
      rawQueueId: Number(rec.id),
      service,
      instanceId,
      instanceName,
      seriesId: rec.seriesId || rec.series?.id || null,
      movieId: rec.movieId || rec.movie?.id || null,
      episodeId: rec.episodeId || rec.episode?.id || null,
      animeId: matchedAnime?.id || null,
      animeTitle: matchedAnime?.title || rec.series?.title || rec.movie?.title || rec.title || 'Unknown',
      posterUrl: matchedAnime?.poster_url || null,
      releaseTitle: rec.title || '',
      seasonNumber: canonicalSeason,
      episodeNumber: canonicalEpisode,
      externalSeasonNumber: rec.episode?.seasonNumber ?? null,
      externalEpisodeNumber: rec.episode?.episodeNumber ?? null,
      episodeTitle: rec.episode?.title || '',
      status: mappedStatus,
      rawStatus: rec.status || '',
      trackedDownloadState: rec.trackedDownloadState || '',
      stalled,
      pendingImport,
      percent,
      sizeBytes: size,
      downloadedBytes,
      remainingBytes: sizeleft,
      sizeFormatted: formatBytes(size),
      downloadedFormatted: formatBytes(downloadedBytes),
      remainingFormatted: formatBytes(sizeleft),
      speedBytesPerSec,
      speedFormatted: speedBytesPerSec > 0 ? `${formatBytes(speedBytesPerSec)}/s` : null,
      timeleft: rec.timeleft || null,
      estimatedCompletionTime: rec.estimatedCompletionTime || null,
      protocol: rec.protocol || '',
      indexer: rec.indexer || '',
      downloadClient: rec.downloadClient || '',
      outputPath: rec.outputPath || '',
      errorMessage: rec.errorMessage || statusMessages[0] || null,
    });
  }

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

/**
 * Fetches recent Sonarr and/or Radarr download & import history across configured instances.
 */
export async function getArrDownloadHistory({ service = 'all', instanceId = null, pageSize = 40 } = {}) {
  const services = service === 'all' ? ['sonarr', 'radarr'] : [service];
  const records = [];
  const errors = [];

  for (const svc of services) {
    const instances = await resolveInstancesForService(svc, { instanceId });
    for (const inst of instances) {
      try {
        const res = await arrFetch(
          inst.url,
          inst.secret,
          `/api/v3/history?page=1&pageSize=${Math.min(100, Number(pageSize) || 40)}&sortKey=date&sortDirection=descending`,
          { fieldName: `${svc}_url`, allowInsecureTls: inst.allow_insecure_tls, retries: 0 },
          10000
        );
        for (const r of res?.records || []) {
          records.push({
            id: `${svc}:${inst.id}:${r.id}`,
            service: svc,
            instanceId: inst.id,
            instanceName: inst.name,
            eventType: r.eventType || 'unknown',
            sourceTitle: r.sourceTitle || '',
            quality: r.quality?.quality?.name || '',
            date: r.date || null,
            seriesId: r.seriesId || null,
            episodeId: r.episodeId || null,
            movieId: r.movieId || null,
            downloadId: r.downloadId || null,
            data: r.data || {},
          });
        }
      } catch (err) {
        errors.push({ service: svc, instanceId: inst.id, error: redactSecrets(err.message) });
      }
    }
  }

  records.sort((a, b) => Date.parse(b.date || 0) - Date.parse(a.date || 0));
  return { records: records.slice(0, pageSize), errors };
}

/**
 * Detects quality upgrade candidates from Sonarr & Radarr cutoff-unmet endpoints
 * AND compares existing indexed media_availability resolution/codec against user preferences.
 */
export async function detectQualityUpgrades(userId, { instanceId = null, isAdmin = false } = {}) {
  const settings = await getIntegrationSettings();
  const prefs = safeJsonParse(settings.arr_release_prefs, {});
  const userAnime = await getAllAnimeForUser(userId);
  const recommendations = [];

  const [sonarrInsts, radarrInsts] = await Promise.all([
    resolveInstancesForService('sonarr', { instanceId }),
    resolveInstancesForService('radarr', { instanceId }),
  ]);

  for (const inst of sonarrInsts) {
    try {
      const res = await arrFetch(
        inst.url,
        inst.secret,
        '/api/v3/wanted/cutoff?page=1&pageSize=30&includeSeries=true',
        { fieldName: 'sonarr_url', allowInsecureTls: inst.allow_insecure_tls, retries: 0 },
        8000
      );
      for (const rec of res?.records || []) {
        const anime = userAnime.find(
          (a) =>
            (rec.seriesId && Number(a.sonarr_series_id) === Number(rec.seriesId)) ||
            (rec.series?.tvdbId && Number(a.tvdb_id) === Number(rec.series.tvdbId))
        );
        if (!isAdmin && !anime) continue;
        recommendations.push({
          service: 'sonarr',
          instanceId: inst.id,
          instanceName: isAdmin ? inst.name : '',
          animeId: anime?.id || null,
          animeTitle: anime?.title || rec.series?.title || 'Unknown Series',
          seasonNumber: rec.seasonNumber ?? 1,
          episodeNumber: rec.episodeNumber ?? null,
          episodeId: rec.id,
          currentQuality: rec.episodeFile?.quality?.quality?.name || 'Below Cutoff',
          targetQuality: prefs.resolution ? `${prefs.resolution}${prefs.codec ? ` ${prefs.codec.toUpperCase()}` : ''}` : 'Quality Profile Cutoff',
          reason: `Sonarr cutoff unmet for S${rec.seasonNumber ?? 1}E${rec.episodeNumber ?? '?'}`,
        });
      }
    } catch {
      // Graceful degradation
    }
  }

  for (const inst of radarrInsts) {
    try {
      const res = await arrFetch(
        inst.url,
        inst.secret,
        '/api/v3/wanted/cutoff?page=1&pageSize=30',
        { fieldName: 'radarr_url', allowInsecureTls: inst.allow_insecure_tls, retries: 0 },
        8000
      );
      for (const rec of res?.records || []) {
        const anime = userAnime.find(
          (a) =>
            Number(a.radarr_movie_id) === Number(rec.id) ||
            (rec.tmdbId && String(a.tmdb_id) === String(rec.tmdbId))
        );
        if (!isAdmin && !anime) continue;
        recommendations.push({
          service: 'radarr',
          instanceId: inst.id,
          instanceName: isAdmin ? inst.name : '',
          animeId: anime?.id || null,
          animeTitle: anime?.title || rec.title || 'Unknown Movie',
          movieId: rec.id,
          currentQuality: rec.movieFile?.quality?.quality?.name || 'Below Cutoff',
          targetQuality: prefs.resolution ? `${prefs.resolution}${prefs.codec ? ` ${prefs.codec.toUpperCase()}` : ''}` : 'Quality Profile Cutoff',
          reason: 'Radarr quality profile cutoff unmet',
        });
      }
    } catch {
      // Graceful degradation
    }
  }

  // Also compare indexed media_availability against user's preferred resolution/codec/HDR
  const targetResRank = { '480p': 1, '720p': 2, '1080p': 3, '2160p': 4, '4k': 4 };
  const desiredRank = targetResRank[String(prefs.resolution || '1080p').toLowerCase()] || 3;
  const indexedRows = await db
    .all(
      `SELECT anime_id, resolution, video_codec, hdr_format, COUNT(*) AS cnt
       FROM media_availability
       WHERE user_id = ? AND anime_id IS NOT NULL AND removed_at IS NULL AND resolution != ''
       GROUP BY anime_id, resolution, video_codec, hdr_format`,
      Number(userId)
    )
    .catch(() => []);

  const byAnime = new Map(userAnime.map((a) => [Number(a.id), a]));
  const alreadyRecommended = new Set(recommendations.map((r) => r.animeId).filter(Boolean));
  for (const row of indexedRows) {
    const aId = Number(row.anime_id);
    if (alreadyRecommended.has(aId)) continue;
    const rank = targetResRank[String(row.resolution || '').toLowerCase()] || 0;
    if (rank > 0 && rank < desiredRank) {
      const anime = byAnime.get(aId);
      if (!anime) continue;
      alreadyRecommended.add(aId);
      recommendations.push({
        service: (anime.format || '').toUpperCase() === 'MOVIE' ? 'radarr' : 'sonarr',
        instanceId: 0,
        animeId: aId,
        animeTitle: anime.title,
        currentQuality: `${row.resolution}${row.video_codec ? ` ${row.video_codec}` : ''}`,
        targetQuality: `${prefs.resolution || '1080p'}${prefs.codec ? ` ${prefs.codec.toUpperCase()}` : ''}`,
        reason: `Indexed copy (${row.resolution}) is lower than your preferred ${prefs.resolution || '1080p'} quality`,
      });
    }
  }

  return recommendations;
}

/**
 * Detects files imported by Sonarr/Radarr that have NOT yet appeared in Plex/Jellyfin media_availability.
 */
export async function detectUnindexedImports(userId) {
  const userAnime = await getAllAnimeForUser(userId);
  const indexedCounts = await db
    .all(
      `SELECT anime_id, COUNT(DISTINCT season_number || ':' || episode_number) AS indexed_eps
       FROM media_availability
       WHERE user_id = ? AND anime_id IS NOT NULL AND removed_at IS NULL AND accessible = 1
       GROUP BY anime_id`,
      Number(userId)
    )
    .catch(() => []);
  const countMap = new Map(indexedCounts.map((r) => [Number(r.anime_id), Number(r.indexed_eps || 0)]));

  const unindexed = [];
  for (const a of userAnime) {
    const arrFiles = Number(a.sonarr_episode_file_count || 0);
    const hasArrImport = arrFiles > 0 || (a.radarr_movie_id && a.arr_status === 'AVAILABLE');
    if (!hasArrImport) continue;
    const indexed = countMap.get(Number(a.id)) || 0;
    const expected = (a.format || '').toUpperCase() === 'MOVIE' ? 1 : arrFiles;
    if (indexed < expected) {
      unindexed.push({
        animeId: a.id,
        title: a.title,
        format: a.format,
        importedCount: expected,
        indexedCount: indexed,
        missingFromMediaServer: expected - indexed,
        service: (a.format || '').toUpperCase() === 'MOVIE' ? 'radarr' : 'sonarr',
      });
    }
  }
  return unindexed;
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
 * Syncs Sonarr & Radarr monitoring and imported file counts across ALL enabled instances for a user.
 */
export async function syncArrStatusForUser(userId) {
  const [sonarrInsts, radarrInsts] = await Promise.all([
    resolveInstancesForService('sonarr'),
    resolveInstancesForService('radarr'),
  ]);
  if (!sonarrInsts.length && !radarrInsts.length) {
    return { skipped: true, reason: 'Sonarr/Radarr not configured' };
  }

  const [userAnime, queue] = await Promise.all([
    getAllAnimeForUser(userId),
    getArrDownloadQueue(userId, { bypassCache: true }).catch(() => ({ items: [] })),
  ]);

  const downloadingAnimeIds = new Set(
    (queue.items || [])
      .filter((q) => q.animeId && (q.status === 'downloading' || q.status === 'queued'))
      .map((q) => q.animeId)
  );

  let matched = 0;

  for (const inst of sonarrInsts) {
    try {
      const seriesList =
        (await arrFetch(inst.url, inst.secret, '/api/v3/series', {
          fieldName: 'sonarr_url',
          allowInsecureTls: inst.allow_insecure_tls,
        })) || [];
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
    } catch {
      // Graceful per-instance degradation
    }
  }

  for (const inst of radarrInsts) {
    try {
      const movieList =
        (await arrFetch(inst.url, inst.secret, '/api/v3/movie', {
          fieldName: 'radarr_url',
          allowInsecureTls: inst.allow_insecure_tls,
        })) || [];
      for (const anime of userAnime) {
        if ((anime.format || '').toUpperCase() !== 'MOVIE') continue;
        const match =
          (anime.radarr_movie_id && movieList.find((m) => Number(m.id) === Number(anime.radarr_movie_id))) ||
          (anime.tmdb_id && movieList.find((m) => String(m.tmdbId) === String(anime.tmdb_id))) ||
          movieList.find((m) => tokenJaccard(m.title, anime.title) >= 0.78);
        if (!match) continue;
        matched += 1;

        const isDownloading = downloadingAnimeIds.has(anime.id);
        const arrStatus = isDownloading
          ? 'DOWNLOADING'
          : match.hasFile
          ? 'AVAILABLE'
          : match.monitored
          ? 'MONITORED'
          : null;

        await db.run(
          `UPDATE anime SET
             radarr_movie_id = ?,
             tmdb_id = COALESCE(tmdb_id, ?),
             sonarr_monitored = ?,
             arr_status = ?,
             updated_at = datetime('now')
           WHERE id = ?`,
          match.id,
          match.tmdbId ? String(match.tmdbId) : null,
          match.monitored ? 1 : 0,
          arrStatus,
          anime.id
        );
      }
    } catch {
      // Graceful per-instance degradation
    }
  }

  await addSyncLog('sonarr', 'ok', `Synced Sonarr/Radarr monitoring status for ${matched} title(s)`);
  return { ok: true, matched, activeDownloads: downloadingAnimeIds.size };
}
