import {
  integrationHttpRequest,
  joinServiceUrl,
  resolveInstancesForService,
  recordInstanceHealth,
  logMediaActivity,
  redactSecrets,
} from './core.js';
import { formatBytes } from './arr.js';

// =========================================================================
// PROWLARR (OPTIONAL INDEXER MANAGER)
// =========================================================================

export async function testProwlarrConnection({ url, apiKey, allowInsecureTls = false }) {
  if (!url || !apiKey) throw new Error('Prowlarr URL and API key are required.');
  const headers = { 'X-Api-Key': apiKey, Accept: 'application/json' };
  const statusRes = await integrationHttpRequest({
    url: joinServiceUrl(url, '/api/v1/system/status'),
    fieldName: 'prowlarr_url',
    headers,
    allowInsecureTls,
    retries: 0,
  });
  const [indexersRes, statusListRes] = await Promise.all([
    integrationHttpRequest({
      url: joinServiceUrl(url, '/api/v1/indexer'),
      fieldName: 'prowlarr_url',
      headers,
      allowInsecureTls,
      retries: 0,
    }).catch(() => ({ data: [] })),
    integrationHttpRequest({
      url: joinServiceUrl(url, '/api/v1/indexerstatus'),
      fieldName: 'prowlarr_url',
      headers,
      allowInsecureTls,
      retries: 0,
    }).catch(() => ({ data: [] })),
  ]);

  const failingIds = new Set((statusListRes.data || []).map((s) => Number(s.indexerId)));
  const indexers = (Array.isArray(indexersRes.data) ? indexersRes.data : []).map((idx) => ({
    id: idx.id,
    name: idx.name,
    protocol: idx.protocol || 'torrent',
    enable: idx.enable !== false,
    privacy: idx.privacy || '',
    failing: failingIds.has(Number(idx.id)),
  }));

  return {
    ok: true,
    version: statusRes.data?.version || '',
    latencyMs: statusRes.latencyMs,
    indexers,
    enabledCount: indexers.filter((i) => i.enable).length,
    failingCount: indexers.filter((i) => i.failing).length,
  };
}

export async function getProwlarrOverview() {
  const instances = await resolveInstancesForService('prowlarr');
  if (!instances.length) return { configured: false, instances: [] };

  const out = [];
  for (const inst of instances) {
    try {
      const res = await testProwlarrConnection({
        url: inst.url,
        apiKey: inst.secret,
        allowInsecureTls: inst.allow_insecure_tls,
      });
      if (inst.id > 0) {
        await recordInstanceHealth(inst.id, { status: 'ok', version: res.version, latencyMs: res.latencyMs });
      }
      out.push({ instanceId: inst.id, name: inst.name, url: inst.url, ...res, error: null });
    } catch (err) {
      const msg = redactSecrets(err.message);
      if (inst.id > 0) await recordInstanceHealth(inst.id, { status: 'error', error: msg });
      out.push({ instanceId: inst.id, name: inst.name, url: inst.url, ok: false, indexers: [], error: msg });
    }
  }
  return { configured: true, instances: out };
}

export async function triggerProwlarrSync({ instanceId = null, userId = null } = {}) {
  const instances = await resolveInstancesForService('prowlarr', { instanceId });
  const inst = instances[0];
  if (!inst) throw new Error('Prowlarr is not configured.');

  const res = await integrationHttpRequest({
    url: joinServiceUrl(inst.url, '/api/v1/command'),
    fieldName: 'prowlarr_url',
    method: 'POST',
    headers: { 'X-Api-Key': inst.secret, 'Content-Type': 'application/json', Accept: 'application/json' },
    body: { name: 'ApplicationIndexerSync' },
    allowInsecureTls: inst.allow_insecure_tls,
  });
  await logMediaActivity({
    userId,
    eventType: 'indexer_sync',
    provider: 'prowlarr',
    instanceId: inst.id,
    title: 'Prowlarr Indexer Sync Triggered',
    detail: `Synchronized indexers to connected apps via ${inst.name}`,
  });
  return { ok: true, commandId: res.data?.id || null };
}

// =========================================================================
// BAZARR (OPTIONAL SUBTITLE MANAGER)
// =========================================================================

export async function testBazarrConnection({ url, apiKey, allowInsecureTls = false }) {
  if (!url || !apiKey) throw new Error('Bazarr URL and API key are required.');
  const headers = { 'X-API-KEY': apiKey, Accept: 'application/json' };
  const statusRes = await integrationHttpRequest({
    url: joinServiceUrl(url, '/api/system/status'),
    fieldName: 'bazarr_url',
    headers,
    allowInsecureTls,
    retries: 0,
  });
  const [wantedEps, wantedMovies, profiles] = await Promise.all([
    integrationHttpRequest({
      url: joinServiceUrl(url, '/api/episodes/wanted?start=0&length=20'),
      fieldName: 'bazarr_url',
      headers,
      allowInsecureTls,
      retries: 0,
    }).catch(() => ({ data: { total: 0, data: [] } })),
    integrationHttpRequest({
      url: joinServiceUrl(url, '/api/movies/wanted?start=0&length=20'),
      fieldName: 'bazarr_url',
      headers,
      allowInsecureTls,
      retries: 0,
    }).catch(() => ({ data: { total: 0, data: [] } })),
    integrationHttpRequest({
      url: joinServiceUrl(url, '/api/system/languages/profiles'),
      fieldName: 'bazarr_url',
      headers,
      allowInsecureTls,
      retries: 0,
    }).catch(() => ({ data: [] })),
  ]);

  return {
    ok: true,
    version: statusRes.data?.data?.bazarr_version || statusRes.data?.bazarr_version || '',
    latencyMs: statusRes.latencyMs,
    missingEpisodesTotal: Number(wantedEps.data?.total || (wantedEps.data?.data || []).length || 0),
    missingMoviesTotal: Number(wantedMovies.data?.total || (wantedMovies.data?.data || []).length || 0),
    missingEpisodes: (wantedEps.data?.data || []).slice(0, 15).map((e) => ({
      seriesTitle: e.seriesTitle || '',
      episodeTitle: e.episodeTitle || '',
      episodeNumber: e.episode_number || '',
      missingSubtitles: (e.missing_subtitles || []).map((s) => s.name || s.code2 || String(s)),
    })),
    missingMovies: (wantedMovies.data?.data || []).slice(0, 15).map((m) => ({
      title: m.title || '',
      missingSubtitles: (m.missing_subtitles || []).map((s) => s.name || s.code2 || String(s)),
    })),
    languageProfiles: (Array.isArray(profiles.data) ? profiles.data : []).map((p) => ({
      id: p.profileId || p.id,
      name: p.name,
    })),
  };
}

export async function getBazarrOverview() {
  const instances = await resolveInstancesForService('bazarr');
  if (!instances.length) return { configured: false, instances: [] };

  const out = [];
  for (const inst of instances) {
    try {
      const res = await testBazarrConnection({
        url: inst.url,
        apiKey: inst.secret,
        allowInsecureTls: inst.allow_insecure_tls,
      });
      if (inst.id > 0) {
        await recordInstanceHealth(inst.id, { status: 'ok', version: res.version, latencyMs: res.latencyMs });
      }
      out.push({ instanceId: inst.id, name: inst.name, url: inst.url, ...res, error: null });
    } catch (err) {
      const msg = redactSecrets(err.message);
      if (inst.id > 0) await recordInstanceHealth(inst.id, { status: 'error', error: msg });
      out.push({ instanceId: inst.id, name: inst.name, url: inst.url, ok: false, error: msg });
    }
  }
  return { configured: true, instances: out };
}

// =========================================================================
// SEERR (JELLYSEERR / OVERSEERR OPTIONAL REQUEST MANAGER)
// =========================================================================

const SEERR_STATUS_LABEL = { 1: 'pending', 2: 'approved', 3: 'declined' };

export async function testSeerrConnection({ url, apiKey, allowInsecureTls = false }) {
  if (!url || !apiKey) throw new Error('Seerr URL and API key are required.');
  const headers = { 'X-Api-Key': apiKey, Accept: 'application/json' };
  const statusRes = await integrationHttpRequest({
    url: joinServiceUrl(url, '/api/v1/status'),
    fieldName: 'seerr_url',
    headers,
    allowInsecureTls,
    retries: 0,
  });
  const reqRes = await integrationHttpRequest({
    url: joinServiceUrl(url, '/api/v1/request?take=25&skip=0&sort=added'),
    fieldName: 'seerr_url',
    headers,
    allowInsecureTls,
    retries: 0,
  }).catch(() => ({ data: { results: [] } }));

  const requests = (reqRes.data?.results || []).map((r) => ({
    id: r.id,
    type: r.type || r.media?.mediaType || 'tv',
    status: SEERR_STATUS_LABEL[r.status] || String(r.status),
    statusCode: r.status,
    tmdbId: r.media?.tmdbId || null,
    tvdbId: r.media?.tvdbId || null,
    title: r.media?.title || r.media?.name || `TMDB #${r.media?.tmdbId || r.id}`,
    requestedBy: r.requestedBy?.displayName || r.requestedBy?.username || 'User',
    createdAt: r.createdAt || null,
  }));

  return {
    ok: true,
    version: statusRes.data?.version || '',
    latencyMs: statusRes.latencyMs,
    requests,
    pendingCount: requests.filter((r) => r.status === 'pending').length,
  };
}

export async function getSeerrOverview() {
  const instances = await resolveInstancesForService('seerr');
  if (!instances.length) return { configured: false, instances: [] };

  const out = [];
  for (const inst of instances) {
    try {
      const res = await testSeerrConnection({
        url: inst.url,
        apiKey: inst.secret,
        allowInsecureTls: inst.allow_insecure_tls,
      });
      if (inst.id > 0) {
        await recordInstanceHealth(inst.id, { status: 'ok', version: res.version, latencyMs: res.latencyMs });
      }
      out.push({ instanceId: inst.id, name: inst.name, url: inst.url, ...res, error: null });
    } catch (err) {
      const msg = redactSecrets(err.message);
      if (inst.id > 0) await recordInstanceHealth(inst.id, { status: 'error', error: msg });
      out.push({ instanceId: inst.id, name: inst.name, url: inst.url, ok: false, requests: [], error: msg });
    }
  }
  return { configured: true, instances: out };
}

export async function updateSeerrRequestStatus(requestId, action, { instanceId = null, userId = null } = {}) {
  if (!['approve', 'decline'].includes(action)) {
    throw new Error('Action must be approve or decline.');
  }
  const instances = await resolveInstancesForService('seerr', { instanceId });
  const inst = instances[0];
  if (!inst) throw new Error('Seerr is not configured.');

  const res = await integrationHttpRequest({
    url: joinServiceUrl(inst.url, `/api/v1/request/${encodeURIComponent(requestId)}/${action}`),
    fieldName: 'seerr_url',
    method: 'POST',
    headers: { 'X-Api-Key': inst.secret, Accept: 'application/json' },
    allowInsecureTls: inst.allow_insecure_tls,
  });

  await logMediaActivity({
    userId,
    eventType: 'seerr_request',
    provider: 'seerr',
    instanceId: inst.id,
    title: `Seerr Request #${requestId} ${action}d`,
    detail: `Updated via ${inst.name}`,
  });
  return { ok: true, requestId: Number(requestId), action, data: res.data };
}

// =========================================================================
// QBITTORRENT (OPTIONAL DOWNLOAD CLIENT — CACHED SESSION + 403 AUTO-REFRESH)
// =========================================================================

const qbitCookieCache = new Map(); // cacheKey -> { cookie, ts }
const QBIT_COOKIE_TTL_MS = 20 * 60 * 1000;

function qbitCacheKey({ url, username }) {
  return `${String(url || '').trim().toLowerCase()}|${String(username || 'admin')}`;
}

export function clearQbittorrentSessionCache() {
  qbitCookieCache.clear();
}

async function qbittorrentLogin({ url, username = 'admin', password = '', allowInsecureTls = false, forceFresh = false }) {
  const key = qbitCacheKey({ url, username });
  const cached = !forceFresh ? qbitCookieCache.get(key) : null;
  if (cached && Date.now() - cached.ts < QBIT_COOKIE_TTL_MS) {
    return { cookie: cached.cookie, latencyMs: 0, fromCache: true };
  }

  const form = new URLSearchParams({ username: String(username || ''), password: String(password || '') });
  const res = await integrationHttpRequest({
    url: joinServiceUrl(url, '/api/v2/auth/login'),
    fieldName: 'qbittorrent_url',
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: form.toString(),
    allowInsecureTls,
    retries: 0,
    expectJson: false,
  });
  if (String(res.text || '').trim().toLowerCase() === 'fails.') {
    qbitCookieCache.delete(key);
    throw new Error('qBittorrent authentication failed (invalid username or password).');
  }
  const setCookie = res.headers['set-cookie'] || res.headers['Set-Cookie'] || '';
  const rawCookie = Array.isArray(setCookie) ? setCookie.join('; ') : String(setCookie);
  const sidMatch = rawCookie.match(/SID=([^;]+)/);
  const cookie = sidMatch ? `SID=${sidMatch[1]}` : '';
  if (cookie) qbitCookieCache.set(key, { cookie, ts: Date.now() });
  return { cookie, latencyMs: res.latencyMs, fromCache: false };
}

/**
 * Executes an authenticated qBittorrent API request with transparent session cookie caching
 * and automatic one-shot re-login on HTTP 403 (expired cookie).
 */
async function qbittorrentAuthedRequest({
  url,
  username = 'admin',
  password = '',
  allowInsecureTls = false,
  endpoint,
  method = 'GET',
  headers = {},
  body = undefined,
  expectJson = true,
}) {
  let { cookie, latencyMs } = await qbittorrentLogin({ url, username, password, allowInsecureTls });
  try {
    const res = await integrationHttpRequest({
      url: joinServiceUrl(url, endpoint),
      fieldName: 'qbittorrent_url',
      method,
      headers: { ...headers, ...(cookie ? { Cookie: cookie } : {}) },
      body,
      allowInsecureTls,
      retries: 0,
      expectJson,
    });
    return { ...res, loginLatencyMs: latencyMs };
  } catch (err) {
    if (Number(err?.status) === 403) {
      qbitCookieCache.delete(qbitCacheKey({ url, username }));
      const fresh = await qbittorrentLogin({ url, username, password, allowInsecureTls, forceFresh: true });
      const retryRes = await integrationHttpRequest({
        url: joinServiceUrl(url, endpoint),
        fieldName: 'qbittorrent_url',
        method,
        headers: { ...headers, ...(fresh.cookie ? { Cookie: fresh.cookie } : {}) },
        body,
        allowInsecureTls,
        retries: 0,
        expectJson,
      });
      return { ...retryRes, loginLatencyMs: fresh.latencyMs, refreshedSession: true };
    }
    throw err;
  }
}

export async function testQbittorrentConnection({ url, username = 'admin', password = '', allowInsecureTls = false }) {
  if (!url) throw new Error('qBittorrent URL is required.');
  const { latencyMs } = await qbittorrentLogin({ url, username, password, allowInsecureTls, forceFresh: true });
  const [verRes, transferRes] = await Promise.all([
    qbittorrentAuthedRequest({
      url,
      username,
      password,
      allowInsecureTls,
      endpoint: '/api/v2/app/version',
      expectJson: false,
    }),
    qbittorrentAuthedRequest({
      url,
      username,
      password,
      allowInsecureTls,
      endpoint: '/api/v2/transfer/info',
    }).catch(() => ({ data: {} })),
  ]);

  return {
    ok: true,
    version: String(verRes.text || '').trim(),
    latencyMs: latencyMs || verRes.latencyMs,
    dlSpeedBytes: Number(transferRes.data?.dl_info_speed || 0),
    dlSpeedFormatted: `${formatBytes(transferRes.data?.dl_info_speed || 0)}/s`,
    upSpeedBytes: Number(transferRes.data?.up_info_speed || 0),
    upSpeedFormatted: `${formatBytes(transferRes.data?.up_info_speed || 0)}/s`,
    connectionStatus: transferRes.data?.connection_status || 'unknown',
  };
}

export async function getQbittorrentOverview() {
  const instances = await resolveInstancesForService('qbittorrent');
  if (!instances.length) return { configured: false, instances: [], torrents: [] };

  const out = [];
  const allTorrents = [];
  for (const inst of instances) {
    try {
      const username = inst.config?.username || 'admin';
      const reqBase = {
        url: inst.url,
        username,
        password: inst.secret,
        allowInsecureTls: inst.allow_insecure_tls,
      };
      const [verRes, torrentsRes, transferRes] = await Promise.all([
        qbittorrentAuthedRequest({ ...reqBase, endpoint: '/api/v2/app/version', expectJson: false }),
        qbittorrentAuthedRequest({ ...reqBase, endpoint: '/api/v2/torrents/info?sort=added_on&reverse=true&limit=50' }).catch(() => ({ data: [] })),
        qbittorrentAuthedRequest({ ...reqBase, endpoint: '/api/v2/transfer/info' }).catch(() => ({ data: {} })),
      ]);

      const version = String(verRes.text || '').trim();
      const latencyMs = verRes.latencyMs ?? verRes.loginLatencyMs ?? 0;
      if (inst.id > 0) {
        await recordInstanceHealth(inst.id, { status: 'ok', version, latencyMs });
      }

      const torrents = (Array.isArray(torrentsRes.data) ? torrentsRes.data : []).map((t) => {
        const state = String(t.state || '').toLowerCase();
        const stalled = state === 'stalleddl' || state === 'metadl';
        const failed = state === 'error' || state === 'missingfiles';
        const paused = state.includes('paused') || state.includes('stopped');
        const completed = Number(t.progress || 0) >= 1;
        return {
          hash: t.hash,
          instanceId: inst.id,
          instanceName: inst.name,
          name: t.name || '',
          category: t.category || '',
          state: t.state || '',
          stalled,
          failed,
          paused,
          completed,
          progressPct: Math.min(100, Number((Number(t.progress || 0) * 100).toFixed(1))),
          sizeBytes: Number(t.size || 0),
          sizeFormatted: formatBytes(t.size || 0),
          downloadedBytes: Number(t.completed || 0),
          downloadedFormatted: formatBytes(t.completed || 0),
          dlspeedBytes: Number(t.dlspeed || 0),
          dlspeedFormatted: Number(t.dlspeed || 0) > 0 ? `${formatBytes(t.dlspeed)}/s` : null,
          etaSec: Number(t.eta || 0),
          numSeeds: Number(t.num_seeds || 0),
        };
      });

      allTorrents.push(...torrents);
      out.push({
        instanceId: inst.id,
        name: inst.name,
        url: inst.url,
        ok: true,
        version,
        latencyMs,
        dlSpeedFormatted: `${formatBytes(transferRes.data?.dl_info_speed || 0)}/s`,
        activeCount: torrents.filter((t) => !t.completed && !t.paused).length,
        stalledCount: torrents.filter((t) => t.stalled).length,
        failedCount: torrents.filter((t) => t.failed).length,
        error: null,
      });
    } catch (err) {
      const msg = redactSecrets(err.message);
      if (inst.id > 0) await recordInstanceHealth(inst.id, { status: 'error', error: msg });
      out.push({ instanceId: inst.id, name: inst.name, url: inst.url, ok: false, error: msg });
    }
  }

  return { configured: true, instances: out, torrents: allTorrents };
}

export async function controlQbittorrentTorrent(hash, action, { instanceId = null, userId = null } = {}) {
  const endpointMap = {
    pause: '/api/v2/torrents/pause',
    resume: '/api/v2/torrents/resume',
    delete: '/api/v2/torrents/delete',
  };
  const endpoint = endpointMap[action];
  if (!endpoint) throw new Error('Action must be pause, resume, or delete.');
  const instances = await resolveInstancesForService('qbittorrent', { instanceId });
  const inst = instances[0];
  if (!inst) throw new Error('qBittorrent is not configured.');

  const form = new URLSearchParams({ hashes: String(hash) });
  if (action === 'delete') form.set('deleteFiles', 'false');

  const res = await qbittorrentAuthedRequest({
    url: inst.url,
    username: inst.config?.username || 'admin',
    password: inst.secret,
    allowInsecureTls: inst.allow_insecure_tls,
    endpoint,
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: form.toString(),
    expectJson: false,
  });

  await logMediaActivity({
    userId,
    eventType: `torrent_${action}`,
    provider: 'qbittorrent',
    instanceId: inst.id,
    title: `qBittorrent: ${action} torrent`,
    detail: `Hash ${String(hash).slice(0, 10)} via ${inst.name}`,
  });
  return { ok: true, hash, action, refreshedSession: Boolean(res.refreshedSession) };
}
