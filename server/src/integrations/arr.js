import db, { getIntegrationSettings, addSyncLog } from '../db.js';

function normalizeBaseUrl(url) {
  return String(url || '').trim().replace(/\/+$/, '');
}

async function arrFetch(baseUrl, apiKey, endpoint, options = {}) {
  const url = `${normalizeBaseUrl(baseUrl)}${endpoint}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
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
    } catch {}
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
  const cleanUrl = normalizeBaseUrl(url);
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

export async function requestAnimeViaArr(anime) {
  const settings = getIntegrationSettings();
  const isMovie = (anime.format || '').toUpperCase() === 'MOVIE';

  if (isMovie) {
    const url = normalizeBaseUrl(settings.radarr_url);
    const apiKey = settings.radarr_api_key;
    if (!url || !apiKey) throw new Error('Radarr is not configured in Account → Integrations.');

    const query = anime.tmdb_id ? `tmdb:${anime.tmdb_id}` : anime.imdb_id ? `imdb:${anime.imdb_id}` : anime.title;
    const results = await arrFetch(url, apiKey, `/api/v3/movie/lookup?term=${encodeURIComponent(query)}`);
    const match = (results || [])[0];
    if (!match) throw new Error(`No matching movie found in Radarr for "${anime.title}".`);

    const rootFolderPath = settings.radarr_root_folder || (await arrFetch(url, apiKey, '/api/v3/rootfolder'))?.[0]?.path;
    const qualityProfileId =
      Number(settings.radarr_quality_profile_id) ||
      (await arrFetch(url, apiKey, '/api/v3/qualityprofile'))?.[0]?.id;

    if (!rootFolderPath || !qualityProfileId) {
      throw new Error('Configure Radarr Root Folder & Quality Profile in Integrations.');
    }

    const added = await arrFetch(url, apiKey, '/api/v3/movie', {
      method: 'POST',
      body: JSON.stringify({
        title: match.title,
        tmdbId: match.tmdbId,
        qualityProfileId,
        rootFolderPath,
        monitored: true,
        addOptions: { searchForMovie: true },
      }),
    });

    db.prepare(`
      UPDATE anime SET radarr_movie_id = ?, arr_status = 'REQUESTED', updated_at = datetime('now')
      WHERE id = ?
    `).run(added?.id || null, anime.id);

    addSyncLog('radarr', 'ok', `Requested movie "${anime.title}" in Radarr`);
    return { ok: true, service: 'radarr', id: added?.id, arr_status: 'REQUESTED' };
  }

  // TV / Series -> Sonarr
  const url = normalizeBaseUrl(settings.sonarr_url);
  const apiKey = settings.sonarr_api_key;
  if (!url || !apiKey) throw new Error('Sonarr is not configured in Account → Integrations.');

  const results = await arrFetch(url, apiKey, `/api/v3/series/lookup?term=${encodeURIComponent(anime.title)}`);
  const match =
    (results || []).find(
      (r) => anime.release_year && r.year && Math.abs(r.year - anime.release_year) <= 1
    ) || (results || [])[0];
  if (!match) throw new Error(`No matching series found in Sonarr for "${anime.title}".`);

  const rootFolderPath = settings.sonarr_root_folder || (await arrFetch(url, apiKey, '/api/v3/rootfolder'))?.[0]?.path;
  const qualityProfileId =
    Number(settings.sonarr_quality_profile_id) ||
    (await arrFetch(url, apiKey, '/api/v3/qualityprofile'))?.[0]?.id;

  if (!rootFolderPath || !qualityProfileId) {
    throw new Error('Configure Sonarr Root Folder & Quality Profile in Integrations.');
  }

  const added = await arrFetch(url, apiKey, '/api/v3/series', {
    method: 'POST',
    body: JSON.stringify({
      title: match.title,
      tvdbId: match.tvdbId,
      qualityProfileId,
      rootFolderPath,
      seriesType: 'anime',
      seasonFolder: true,
      monitored: true,
      addOptions: { searchForMissingEpisodes: true },
    }),
  });

  db.prepare(`
    UPDATE anime SET sonarr_series_id = ?, arr_status = 'REQUESTED', updated_at = datetime('now')
    WHERE id = ?
  `).run(added?.id || null, anime.id);

  addSyncLog('sonarr', 'ok', `Requested series "${anime.title}" in Sonarr`);
  return { ok: true, service: 'sonarr', id: added?.id, arr_status: 'REQUESTED' };
}
