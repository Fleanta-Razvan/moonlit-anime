import http from 'http';
import https from 'https';
import db, {
  getIntegrationSettings,
  listIntegrationInstances,
  getIntegrationInstanceWithSecret,
  safeJsonParse,
} from '../db.js';
import { validateOutboundUrl, validateOutboundUrlWithDns } from '../security.js';

/**
 * Redacts API keys, Plex tokens, bearer tokens, and passwords from error strings and diagnostic exports.
 */
export function redactSecrets(input) {
  let str = String(input || '');
  str = str.replace(/([?&](?:api_key|apikey|X-Plex-Token|token|secret|password)=)([^&\s]+)/gi, '$1[REDACTED]');
  str = str.replace(/(Bearer\s+|Token="?)([A-Za-z0-9._~+/=-]{6,})/gi, '$1[REDACTED]');
  str = str.replace(/(enc:v1:[A-Za-z0-9+/=:-]+)/g, '[ENCRYPTED_SECRET]');
  return str;
}

/**
 * Normalizes a service base URL while preserving custom ports and custom URL base paths (reverse proxies).
 */
export function normalizeServiceUrl(rawUrl) {
  return String(rawUrl || '').trim().replace(/\/+$/, '');
}

/**
 * Joins a base URL (which may include a custom subpath like `https://host/sonarr`) with an endpoint path.
 */
export function joinServiceUrl(baseUrl, endpoint) {
  const cleanBase = normalizeServiceUrl(baseUrl);
  const ep = String(endpoint || '');
  if (!ep) return cleanBase;
  return ep.startsWith('/') ? `${cleanBase}${ep}` : `${cleanBase}/${ep}`;
}

/**
 * Performs a resilient HTTP/HTTPS request for any media/acquisition integration:
 * - DNS-resolving SSRF validation on initial URL AND every HTTP 3xx redirect hop (max 3 hops)
 * - Disables blind automatic redirects (`redirect: 'manual'`) to prevent redirect-based SSRF
 * - Custom ports, URL base paths, reverse proxies & HTTPS
 * - Scoped per-instance self-signed TLS support (`allowInsecureTls`) without touching process-wide TLS settings
 * - Configurable timeout + exponential backoff with jitter on transient 5xx/network failures
 * - Measured API latency (`latencyMs`)
 */
export async function integrationHttpRequest({
  url,
  fieldName = 'url',
  method = 'GET',
  headers = {},
  body = undefined,
  timeoutMs = 12000,
  allowInsecureTls = false,
  retries = 1,
  expectJson = true,
  maxRedirects = 3,
  ssrfOptions = {},
}) {
  const { url: initialValidatedUrl } = await validateOutboundUrlWithDns(url, fieldName, ssrfOptions);
  let attempt = 0;
  let lastErr = null;

  const executeSingleHop = async (targetUrl, reqMethod, reqHeaders, reqBody) => {
    const parsedUrl = new URL(targetUrl);
    const isHttps = parsedUrl.protocol === 'https:';

    if (isHttps && allowInsecureTls) {
      return new Promise((resolve, reject) => {
        const agent = new https.Agent({ rejectUnauthorized: false });
        const req = https.request(
          parsedUrl,
          {
            method: reqMethod,
            headers: reqHeaders,
            agent,
            timeout: timeoutMs,
          },
          (res) => {
            const chunks = [];
            res.on('data', (c) => chunks.push(c));
            res.on('end', () => {
              resolve({
                status: res.statusCode || 0,
                headers: res.headers || {},
                text: Buffer.concat(chunks).toString('utf8'),
              });
            });
          }
        );
        req.on('timeout', () => {
          req.destroy(new Error(`Request timed out after ${timeoutMs}ms`));
        });
        req.on('error', reject);
        if (reqBody !== undefined && reqBody !== null) {
          req.write(typeof reqBody === 'string' || Buffer.isBuffer(reqBody) ? reqBody : JSON.stringify(reqBody));
        }
        req.end();
      });
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(targetUrl, {
        method: reqMethod,
        headers: reqHeaders,
        redirect: 'manual',
        body:
          reqBody === undefined || reqBody === null
            ? undefined
            : typeof reqBody === 'string' || Buffer.isBuffer(reqBody) || reqBody instanceof URLSearchParams
            ? reqBody
            : JSON.stringify(reqBody),
        signal: controller.signal,
      });
      return {
        status: res.status,
        headers: Object.fromEntries(res.headers.entries()),
        text: await res.text(),
      };
    } finally {
      clearTimeout(timer);
    }
  };

  while (attempt <= retries) {
    const startMs = performance.now();
    try {
      let currentUrl = initialValidatedUrl;
      let currentMethod = method;
      let currentBody = body;
      let hop = 0;
      let status = 0;
      let resHeaders = {};
      let rawText = '';

      while (true) {
        const hopRes = await executeSingleHop(currentUrl, currentMethod, headers, currentBody);
        status = hopRes.status;
        resHeaders = hopRes.headers;
        rawText = hopRes.text;

        const isRedirect = [301, 302, 303, 307, 308].includes(status);
        const location = resHeaders.location || resHeaders.Location;
        if (!isRedirect || !location) break;

        if (hop >= maxRedirects) {
          const rErr = new Error(`Too many redirects (>${maxRedirects}) for ${fieldName}.`);
          rErr.status = 400;
          throw rErr;
        }
        hop += 1;
        const resolvedNext = new URL(String(location), currentUrl).toString();
        // Re-validate redirect target via DNS-resolving SSRF guard before following
        const { url: safeNext } = await validateOutboundUrlWithDns(resolvedNext, `${fieldName} redirect`, ssrfOptions);
        currentUrl = safeNext;
        if (status === 303 || ((status === 301 || status === 302) && currentMethod === 'POST')) {
          currentMethod = 'GET';
          currentBody = undefined;
        }
      }

      const latencyMs = Math.round(performance.now() - startMs);
      let json = null;
      if (rawText) {
        try {
          json = JSON.parse(rawText);
        } catch {
          json = null;
        }
      }

      if (status >= 500 && attempt < retries) {
        attempt += 1;
        const jitter = Math.floor(Math.random() * 250);
        await new Promise((r) => setTimeout(r, 350 * Math.pow(2, attempt) + jitter));
        continue;
      }

      if (status < 200 || status >= 300) {
        const msg = Array.isArray(json)
          ? json.map((e) => e.errorMessage || e.message).filter(Boolean).join('; ')
          : json?.message || json?.error || rawText.slice(0, 180);
        const err = new Error(`HTTP ${status}${msg ? `: ${redactSecrets(msg)}` : ''}`);
        err.status = status;
        err.latencyMs = latencyMs;
        err.responseText = rawText.slice(0, 300);
        throw err;
      }

      if (expectJson && rawText && json === null) {
        const err = new Error('Malformed JSON response from external service.');
        err.status = status;
        err.latencyMs = latencyMs;
        throw err;
      }

      return { ok: true, status, headers: resHeaders, data: json, text: rawText, latencyMs };
    } catch (err) {
      lastErr = err;
      const isTimeout = err?.name === 'AbortError' || String(err?.message || '').includes('timed out');
      const isSsrfOrRedirect = /Blocked|Too many redirects|Invalid URL|DNS resolution/i.test(String(err?.message || ''));
      const isNet = !isSsrfOrRedirect && (!err?.status || err.status >= 500);
      if (attempt < retries && (isTimeout || isNet)) {
        attempt += 1;
        const jitter = Math.floor(Math.random() * 250);
        await new Promise((r) => setTimeout(r, 350 * Math.pow(2, attempt) + jitter));
        continue;
      }
      if (err?.name === 'AbortError') {
        const tErr = new Error(`Request timed out after ${timeoutMs}ms`);
        tErr.code = 'ETIMEDOUT';
        throw tErr;
      }
      throw err;
    }
  }
  throw lastErr || new Error('External request failed');
}

/**
 * Resolves all active configured instances for a given service type:
 * - Instance id=0 represents the primary legacy `integration_settings` configuration (100% backward compatible).
 * - Additional enabled instances from `integration_instances` are returned alongside it with decrypted credentials.
 */
export async function resolveInstancesForService(serviceType, { instanceId = null, includeDisabled = false } = {}) {
  const type = String(serviceType || '').toLowerCase();
  const [settings, rows] = await Promise.all([
    getIntegrationSettings(),
    listIntegrationInstances(type),
  ]);

  const instances = [];

  // Build primary singleton entry (id=0) from integration_settings if configured
  const primaryMap = {
    plex: {
      url: settings.plex_url,
      secret: settings.plex_token,
      name: 'Primary Plex',
      config: {
        sectionId: settings.plex_library_section_id || '',
        machineId: settings.plex_machine_id || '',
        pollIntervalMin: Number(settings.plex_poll_interval_min || 20),
        clientBaseUrl: settings.plex_client_base_url || '',
        allowInsecureTls: settings.plex_allow_insecure_tls === 'true',
      },
    },
    jellyfin: {
      url: settings.jellyfin_url,
      secret: settings.jellyfin_api_key,
      name: 'Primary Jellyfin',
      config: {
        userId: settings.jellyfin_user_id || '',
        libraryId: settings.jellyfin_library_id || '',
        serverId: settings.jellyfin_server_id || '',
        pollIntervalMin: Number(settings.jellyfin_poll_interval_min || 20),
        allowInsecureTls: settings.jellyfin_allow_insecure_tls === 'true',
      },
    },
    emby: {
      url: settings.emby_url,
      secret: settings.emby_api_key,
      name: 'Primary Emby',
      config: {
        userId: settings.emby_user_id || '',
        libraryId: settings.emby_library_id || '',
        serverId: settings.emby_server_id || '',
        pollIntervalMin: Number(settings.emby_poll_interval_min || 20),
        allowInsecureTls: settings.emby_allow_insecure_tls === 'true',
      },
    },
    sonarr: {
      url: settings.sonarr_url,
      secret: settings.sonarr_api_key,
      name: 'Primary Sonarr',
      config: {
        rootFolder: settings.sonarr_root_folder || '',
        qualityProfileId: settings.sonarr_quality_profile_id || '',
        allowInsecureTls: settings.sonarr_allow_insecure_tls === 'true',
      },
    },
    radarr: {
      url: settings.radarr_url,
      secret: settings.radarr_api_key,
      name: 'Primary Radarr',
      config: {
        rootFolder: settings.radarr_root_folder || '',
        qualityProfileId: settings.radarr_quality_profile_id || '',
        allowInsecureTls: settings.radarr_allow_insecure_tls === 'true',
      },
    },
    prowlarr: {
      url: settings.prowlarr_url,
      secret: settings.prowlarr_api_key,
      name: 'Primary Prowlarr',
      config: { allowInsecureTls: settings.prowlarr_allow_insecure_tls === 'true' },
    },
    bazarr: {
      url: settings.bazarr_url,
      secret: settings.bazarr_api_key,
      name: 'Primary Bazarr',
      config: { allowInsecureTls: settings.bazarr_allow_insecure_tls === 'true' },
    },
    seerr: {
      url: settings.seerr_url,
      secret: settings.seerr_api_key,
      name: 'Primary Seerr',
      config: { allowInsecureTls: settings.seerr_allow_insecure_tls === 'true' },
    },
    qbittorrent: {
      url: settings.qbittorrent_url,
      secret: settings.qbittorrent_password,
      name: 'Primary qBittorrent',
      config: {
        username: settings.qbittorrent_username || 'admin',
        allowInsecureTls: settings.qbittorrent_allow_insecure_tls === 'true',
      },
    },
  };

  const prim = primaryMap[type];
  if (prim && prim.url && (prim.secret || type === 'qbittorrent')) {
    instances.push({
      id: 0,
      service_type: type,
      name: prim.name,
      url: normalizeServiceUrl(prim.url),
      secret: prim.secret || '',
      config: prim.config,
      enabled: true,
      is_default: true,
      is_primary: true,
      allow_insecure_tls: Boolean(prim.config?.allowInsecureTls),
    });
  }

  for (const row of rows) {
    if (!includeDisabled && !row.enabled) continue;
    const full = await getIntegrationInstanceWithSecret(row.id);
    if (!full || !full.url) continue;
    // Avoid duplicating exact same URL if admin added primary again
    if (instances.some((i) => normalizeServiceUrl(i.url) === normalizeServiceUrl(full.url) && i.id === 0)) {
      continue;
    }
    instances.push({
      id: Number(full.id),
      service_type: type,
      name: full.name,
      url: normalizeServiceUrl(full.url),
      secret: full.secret || '',
      config: full.config || {},
      enabled: Boolean(full.enabled),
      is_default: Boolean(full.is_default),
      is_primary: false,
      allow_insecure_tls: Boolean(full.allow_insecure_tls || full.config?.allowInsecureTls),
      server_version: full.server_version || '',
      last_status: full.last_status || 'untested',
      last_latency_ms: full.last_latency_ms ?? null,
      last_error: full.last_error || null,
      last_checked_at: full.last_checked_at || null,
    });
  }

  if (instanceId !== null && instanceId !== undefined && instanceId !== '') {
    const targetId = Number(instanceId);
    return instances.filter((i) => i.id === targetId);
  }
  return instances;
}

export async function recordInstanceHealth(instanceId, { status = 'ok', version = '', latencyMs = null, error = null }) {
  if (!instanceId || Number(instanceId) <= 0) return;
  await db
    .run(
      `UPDATE integration_instances
       SET last_status = ?,
           server_version = CASE WHEN ? != '' THEN ? ELSE server_version END,
           last_latency_ms = COALESCE(?, last_latency_ms),
           last_error = ?,
           last_checked_at = datetime('now'),
           updated_at = datetime('now')
       WHERE id = ?`,
      status,
      String(version || ''),
      String(version || ''),
      latencyMs !== null && Number.isFinite(Number(latencyMs)) ? Math.round(Number(latencyMs)) : null,
      error ? redactSecrets(String(error)).slice(0, 400) : null,
      Number(instanceId)
    )
    .catch(() => {});
}

// =========================================================================
// UNIFIED ACTIVITY TIMELINE & SYNC CURSORS
// =========================================================================

export async function logMediaActivity({
  userId = null,
  eventType,
  provider = 'system',
  instanceId = 0,
  animeId = null,
  title = '',
  detail = '',
  metadata = {},
  severity = 'info',
}) {
  try {
    await db.run(
      `INSERT INTO media_activity_log (
         user_id, event_type, provider, instance_id, anime_id, title, detail, metadata_json, severity
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      userId ? Number(userId) : null,
      String(eventType || 'event'),
      String(provider || 'system'),
      Number(instanceId || 0),
      animeId ? Number(animeId) : null,
      String(title || '').slice(0, 200),
      redactSecrets(String(detail || '')).slice(0, 500),
      JSON.stringify(metadata || {}),
      String(severity || 'info')
    );
    // Keep table bounded to latest 1000 events per user
    if (userId) {
      await db.run(
        `DELETE FROM media_activity_log
         WHERE user_id = ? AND id NOT IN (
           SELECT id FROM media_activity_log WHERE user_id = ? ORDER BY id DESC LIMIT 1000
         )`,
        Number(userId),
        Number(userId)
      );
    }
  } catch {
    // Logging must never crash core workflows
  }
}

export async function getMediaActivityLog(userId, { limit = 50, eventType = null, provider = null } = {}) {
  const clauses = ['(user_id = ? OR user_id IS NULL)'];
  const params = [Number(userId)];
  if (eventType && eventType !== 'all') {
    clauses.push('event_type = ?');
    params.push(String(eventType));
  }
  if (provider && provider !== 'all') {
    clauses.push('provider = ?');
    params.push(String(provider));
  }
  params.push(Math.min(200, Math.max(1, Number(limit) || 50)));
  const rows = await db.all(
    `SELECT * FROM media_activity_log WHERE ${clauses.join(' AND ')} ORDER BY id DESC LIMIT ?`,
    ...params
  );
  return rows.map((r) => ({
    ...r,
    id: Number(r.id),
    instance_id: Number(r.instance_id || 0),
    anime_id: r.anime_id ? Number(r.anime_id) : null,
    metadata: safeJsonParse(r.metadata_json, {}),
  }));
}

export async function getSyncCursor(userId, provider, instanceId = 0, libraryId = '') {
  return db.get(
    `SELECT * FROM sync_cursors WHERE user_id = ? AND provider = ? AND instance_id = ? AND library_id = ?`,
    Number(userId),
    String(provider),
    Number(instanceId || 0),
    String(libraryId || '')
  );
}

export async function upsertSyncCursor(
  userId,
  provider,
  instanceId = 0,
  libraryId = '',
  {
    cursorValue = '',
    isFullReconcile = false,
    itemsSeen = 0,
    itemsAdded = 0,
    itemsRemoved = 0,
    latencyMs = null,
  } = {}
) {
  const nowIso = new Date().toISOString();
  await db.run(
    `INSERT INTO sync_cursors (
       user_id, provider, instance_id, library_id, cursor_value,
       last_incremental_at, last_full_reconcile_at, items_seen, items_added, items_removed, last_latency_ms, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
     ON CONFLICT(user_id, provider, instance_id, library_id) DO UPDATE SET
       cursor_value = CASE WHEN excluded.cursor_value != '' THEN excluded.cursor_value ELSE sync_cursors.cursor_value END,
       last_incremental_at = excluded.last_incremental_at,
       last_full_reconcile_at = COALESCE(excluded.last_full_reconcile_at, sync_cursors.last_full_reconcile_at),
       items_seen = excluded.items_seen,
       items_added = excluded.items_added,
       items_removed = excluded.items_removed,
       last_latency_ms = COALESCE(excluded.last_latency_ms, sync_cursors.last_latency_ms),
       updated_at = datetime('now')`,
    Number(userId),
    String(provider),
    Number(instanceId || 0),
    String(libraryId || ''),
    String(cursorValue || ''),
    nowIso,
    isFullReconcile ? nowIso : null,
    Number(itemsSeen || 0),
    Number(itemsAdded || 0),
    Number(itemsRemoved || 0),
    latencyMs !== null ? Math.round(Number(latencyMs)) : null
  );
}

export async function listSyncCursors(userId) {
  return db.all('SELECT * FROM sync_cursors WHERE user_id = ? ORDER BY provider ASC, instance_id ASC', Number(userId));
}

// =========================================================================
// UNIFIED EPISODE/MOVIE-LEVEL MEDIA AVAILABILITY ENGINE (7 INDEPENDENT STATES)
// =========================================================================

export async function upsertMediaAvailabilityRecord({
  userId,
  animeId = null,
  provider,
  instanceId = 0,
  serverId = '',
  libraryId = '',
  externalItemId,
  parentExternalId = null,
  mediaType = 'episode',
  seasonNumber = 1,
  episodeNumber = 1,
  title = '',
  filePath = '',
  fileSizeBytes = 0,
  resolution = '',
  videoCodec = '',
  audioCodecs = [],
  audioLanguages = [],
  subtitleLanguages = [],
  hdrFormat = '',
  accessible = true,
  copyCount = 1,
}) {
  if (!externalItemId) return { isNew: false };
  const existing = await db.get(
    `SELECT id, removed_at FROM media_availability
     WHERE user_id = ? AND provider = ? AND server_id = ? AND external_item_id = ?`,
    Number(userId),
    String(provider),
    String(serverId || ''),
    String(externalItemId)
  );

  const nowIso = new Date().toISOString();
  await db.run(
    `INSERT INTO media_availability (
       user_id, anime_id, provider, instance_id, server_id, library_id,
       external_item_id, parent_external_id, media_type, season_number, episode_number,
       title, file_path, file_size_bytes, resolution, video_codec,
       audio_codecs_json, audio_languages_json, subtitle_languages_json, hdr_format,
       accessible, copy_count, last_seen_at, removed_at, updated_at
     ) VALUES (
       @user_id, @anime_id, @provider, @instance_id, @server_id, @library_id,
       @external_item_id, @parent_external_id, @media_type, @season_number, @episode_number,
       @title, @file_path, @file_size_bytes, @resolution, @video_codec,
       @audio_codecs_json, @audio_languages_json, @subtitle_languages_json, @hdr_format,
       @accessible, @copy_count, @last_seen_at, NULL, datetime('now')
     )
     ON CONFLICT(user_id, provider, server_id, external_item_id) DO UPDATE SET
       anime_id = COALESCE(excluded.anime_id, media_availability.anime_id),
       instance_id = excluded.instance_id,
       library_id = CASE WHEN excluded.library_id != '' THEN excluded.library_id ELSE media_availability.library_id END,
       parent_external_id = COALESCE(excluded.parent_external_id, media_availability.parent_external_id),
       media_type = excluded.media_type,
       season_number = excluded.season_number,
       episode_number = excluded.episode_number,
       title = CASE WHEN excluded.title != '' THEN excluded.title ELSE media_availability.title END,
       file_path = CASE WHEN excluded.file_path != '' THEN excluded.file_path ELSE media_availability.file_path END,
       file_size_bytes = CASE WHEN excluded.file_size_bytes > 0 THEN excluded.file_size_bytes ELSE media_availability.file_size_bytes END,
       resolution = CASE WHEN excluded.resolution != '' THEN excluded.resolution ELSE media_availability.resolution END,
       video_codec = CASE WHEN excluded.video_codec != '' THEN excluded.video_codec ELSE media_availability.video_codec END,
       audio_codecs_json = CASE WHEN excluded.audio_codecs_json != '[]' THEN excluded.audio_codecs_json ELSE media_availability.audio_codecs_json END,
       audio_languages_json = CASE WHEN excluded.audio_languages_json != '[]' THEN excluded.audio_languages_json ELSE media_availability.audio_languages_json END,
       subtitle_languages_json = CASE WHEN excluded.subtitle_languages_json != '[]' THEN excluded.subtitle_languages_json ELSE media_availability.subtitle_languages_json END,
       hdr_format = CASE WHEN excluded.hdr_format != '' THEN excluded.hdr_format ELSE media_availability.hdr_format END,
       accessible = excluded.accessible,
       copy_count = excluded.copy_count,
       last_seen_at = excluded.last_seen_at,
       removed_at = NULL,
       updated_at = datetime('now')`,
    {
      user_id: Number(userId),
      anime_id: animeId ? Number(animeId) : null,
      provider: String(provider),
      instance_id: Number(instanceId || 0),
      server_id: String(serverId || ''),
      library_id: String(libraryId || ''),
      external_item_id: String(externalItemId),
      parent_external_id: parentExternalId ? String(parentExternalId) : null,
      media_type: String(mediaType || 'episode'),
      season_number: Math.max(0, Number(seasonNumber ?? 1)),
      episode_number: Math.max(0, Number(episodeNumber ?? 1)),
      title: String(title || '').slice(0, 240),
      file_path: String(filePath || '').slice(0, 500),
      file_size_bytes: Math.max(0, Number(fileSizeBytes || 0)),
      resolution: String(resolution || '').slice(0, 40),
      video_codec: String(videoCodec || '').slice(0, 40),
      audio_codecs_json: JSON.stringify([...new Set(audioCodecs || [])]),
      audio_languages_json: JSON.stringify([...new Set(audioLanguages || [])]),
      subtitle_languages_json: JSON.stringify([...new Set(subtitleLanguages || [])]),
      hdr_format: String(hdrFormat || '').slice(0, 40),
      accessible: accessible ? 1 : 0,
      copy_count: Math.max(1, Number(copyCount || 1)),
      last_seen_at: nowIso,
    }
  );

  return { isNew: !existing || Boolean(existing.removed_at) };
}

/**
 * Marks previously indexed items on a server/library that were absent in a full scan as removed (non-destructive).
 */
export async function markRemovedMediaForServer({ userId, provider, serverId, libraryId = '', seenExternalIds }) {
  const existing = await db.all(
    `SELECT id, external_item_id, anime_id, title FROM media_availability
     WHERE user_id = ? AND provider = ? AND server_id = ?
       AND (? = '' OR library_id = ?)
       AND removed_at IS NULL`,
    Number(userId),
    String(provider),
    String(serverId || ''),
    String(libraryId || ''),
    String(libraryId || '')
  );
  let removedCount = 0;
  const nowIso = new Date().toISOString();
  for (const row of existing) {
    if (!seenExternalIds.has(String(row.external_item_id))) {
      await db.run(
        `UPDATE media_availability SET removed_at = ?, accessible = 0, updated_at = datetime('now') WHERE id = ?`,
        nowIso,
        row.id
      );
      removedCount += 1;
    }
  }
  return removedCount;
}

export async function getMediaAvailabilityForAnime(userId, animeId) {
  const rows = await db.all(
    `SELECT * FROM media_availability
     WHERE user_id = ? AND anime_id = ? AND removed_at IS NULL
     ORDER BY season_number ASC, episode_number ASC, provider ASC`,
    Number(userId),
    Number(animeId)
  );
  return rows.map((r) => ({
    ...r,
    id: Number(r.id),
    anime_id: Number(r.anime_id),
    instance_id: Number(r.instance_id || 0),
    season_number: Number(r.season_number ?? 1),
    episode_number: Number(r.episode_number ?? 1),
    file_size_bytes: Number(r.file_size_bytes || 0),
    audio_codecs: safeJsonParse(r.audio_codecs_json, []),
    audio_languages: safeJsonParse(r.audio_languages_json, []),
    subtitle_languages: safeJsonParse(r.subtitle_languages_json, []),
    accessible: Boolean(r.accessible),
    copy_count: Number(r.copy_count || 1),
  }));
}

/**
 * Computes the unified, strictly separated 10-state canonical availability model for an anime:
 * 1. monitored  2. missing  3. requested  4. searching  5. downloading
 * 6. downloaded (pending import)  7. imported (Arr)  8. indexed (Media server)  9. playable  10. watched
 *
 * Strictly excludes specials, duplicate copies, unmapped files, and unknown totals from corrupting
 * regular episode availability percentages, and NEVER equates Arr `hasFile` with media-server `playable`!
 */
export async function buildUnifiedAnimeAvailability(
  userId,
  anime,
  { arrDetails = null, activeDownloads = [], episodesProgress = [], searchingKeys = new Set() } = {}
) {
  const indexedRows = await getMediaAvailabilityForAnime(userId, anime.id);
  const isMovie = String(anime.format || '').toUpperCase() === 'MOVIE';

  // Group indexed records by S:E key across all Plex/Jellyfin/Emby servers
  const indexedByKey = new Map();
  const serversMap = new Map();
  const allAudioLangs = new Set();
  const allSubLangs = new Set();
  const allResolutions = new Set();
  const allCodecs = new Set();
  const allHdr = new Set();
  let inaccessibleCount = 0;
  let duplicateItemsCount = 0;

  for (const row of indexedRows) {
    const key = isMovie ? 'movie:1' : `${row.season_number}:${row.episode_number}`;
    if (!indexedByKey.has(key)) indexedByKey.set(key, []);
    indexedByKey.get(key).push(row);

    const srvKey = `${row.provider}:${row.server_id || row.instance_id}`;
    if (!serversMap.has(srvKey)) {
      serversMap.set(srvKey, {
        provider: row.provider,
        instanceId: row.instance_id,
        serverId: row.server_id,
        itemCount: 0,
        playableCount: 0,
      });
    }
    const srv = serversMap.get(srvKey);
    srv.itemCount += 1;
    if (row.accessible) srv.playableCount += 1;
    else inaccessibleCount += 1;

    if (row.copy_count > 1) duplicateItemsCount += 1;
    for (const l of row.audio_languages) allAudioLangs.add(l);
    for (const l of row.subtitle_languages) allSubLangs.add(l);
    if (row.resolution) allResolutions.add(row.resolution);
    if (row.video_codec) allCodecs.add(row.video_codec);
    if (row.hdr_format) allHdr.add(row.hdr_format);
  }

  for (const copies of indexedByKey.values()) {
    if (copies.length > 1) duplicateItemsCount += 1;
  }

  const watchedByKey = new Map();
  for (const ep of episodesProgress || []) {
    const key = isMovie ? 'movie:1' : `${Number(ep.season_number ?? 1)}:${Number(ep.episode_number)}`;
    watchedByKey.set(key, {
      watched: Boolean(ep.watched),
      progressPct: Number(ep.completion_percent || 0),
      watchedAt: ep.watched_at || null,
    });
  }

  const downloadByKey = new Map();
  for (const dl of activeDownloads || []) {
    if (dl.animeId && Number(dl.animeId) !== Number(anime.id)) continue;
    const key = isMovie
      ? 'movie:1'
      : dl.seasonNumber !== null && dl.episodeNumber !== null
      ? `${Number(dl.seasonNumber)}:${Number(dl.episodeNumber)}`
      : 'series';
    downloadByKey.set(key, dl);
  }

  const isRequestedSeries =
    anime.arr_status === 'REQUESTED' || Boolean(arrDetails?.inLibrary);

  // Build per-item 10-state rows
  const items = [];
  if (isMovie) {
    const copies = indexedByKey.get('movie:1') || [];
    const indexed = copies.length > 0;
    const playable = copies.some((c) => c.accessible);
    const imported = Boolean(arrDetails?.hasFile);
    const monitored = Boolean(arrDetails?.monitored ?? anime.sonarr_monitored);
    const dl = downloadByKey.get('movie:1') || downloadByKey.get('series') || null;
    const downloading = Boolean(dl && ['queued', 'downloading', 'paused'].includes(dl.status));
    const downloaded = Boolean(dl && (dl.pendingImport || (dl.status === 'completed' && !imported)));
    const searching = Boolean(searchingKeys?.has?.('movie:1') || anime.arr_status === 'SEARCHING');
    const requested = Boolean((isRequestedSeries || monitored) && !imported && !indexed);
    const watched = Boolean(anime.watch_status === 'completed' || watchedByKey.get('movie:1')?.watched);
    const missing = !indexed && !imported && !downloading;

    items.push({
      key: 'movie:1',
      mediaType: 'movie',
      seasonNumber: 1,
      episodeNumber: 1,
      title: anime.title,
      states: {
        monitored,
        missing,
        requested,
        searching,
        downloading,
        downloaded,
        imported,
        indexed,
        playable,
        watched,
      },
      unindexedImport: imported && !indexed,
      duplicateCopies: copies.reduce((s, c) => s + c.copy_count, 0),
      copies,
      download: dl,
    });
  } else {
    const arrEps = Array.isArray(arrDetails?.episodes) ? arrDetails.episodes : [];
    const keySet = new Map();

    // Seed from Sonarr episodes when present
    for (const ep of arrEps) {
      const s = Number(ep.seasonNumber ?? 1);
      const e = Number(ep.episodeNumber ?? 1);
      const k = `${s}:${e}`;
      keySet.set(k, {
        seasonNumber: s,
        episodeNumber: e,
        title: ep.title || `Episode ${e}`,
        monitored: Boolean(ep.monitored),
        imported: Boolean(ep.hasFile),
        sonarrEpisodeId: ep.id,
        airDateUtc: ep.airDateUtc || null,
      });
    }

    // Seed from indexed media_availability rows (handles episodes/OVAs/specials even without Sonarr!)
    for (const [k, copies] of indexedByKey.entries()) {
      if (!keySet.has(k)) {
        const first = copies[0];
        keySet.set(k, {
          seasonNumber: first.season_number,
          episodeNumber: first.episode_number,
          title: first.title || `Episode ${first.episode_number}`,
          monitored: Boolean(anime.sonarr_monitored),
          imported: false,
          sonarrEpisodeId: null,
          airDateUtc: null,
        });
      }
    }

    // Fill up to known episodes_total for targetSeason if neither Sonarr nor Plex/JF had all episodes
    const knownTotal = Math.min(200, Number(anime.episodes_total || 0));
    const targetSeason = Number(arrDetails?.targetSeason || 1);
    if (knownTotal > 0 && arrEps.length === 0) {
      for (let epNum = 1; epNum <= knownTotal; epNum += 1) {
        const k = `${targetSeason}:${epNum}`;
        if (!keySet.has(k)) {
          keySet.set(k, {
            seasonNumber: targetSeason,
            episodeNumber: epNum,
            title: `Episode ${epNum}`,
            monitored: Boolean(anime.sonarr_monitored),
            imported: false,
            sonarrEpisodeId: null,
            airDateUtc: null,
          });
        }
      }
    }

    const sortedKeys = [...keySet.values()].sort(
      (a, b) => a.seasonNumber - b.seasonNumber || a.episodeNumber - b.episodeNumber
    );

    for (const entry of sortedKeys) {
      const k = `${entry.seasonNumber}:${entry.episodeNumber}`;
      const copies = indexedByKey.get(k) || [];
      const indexed = copies.length > 0;
      const playable = copies.some((c) => c.accessible);
      const imported = entry.imported;
      const monitored = entry.monitored;
      const dl = downloadByKey.get(k) || null;
      const downloading = Boolean(dl && ['queued', 'downloading', 'paused'].includes(dl.status));
      const downloaded = Boolean(dl && (dl.pendingImport || (dl.status === 'completed' && !imported)));
      const searching = Boolean(searchingKeys?.has?.(k) || anime.arr_status === 'SEARCHING');
      const requested = Boolean((monitored || isRequestedSeries) && !imported && !indexed);
      const wInfo = watchedByKey.get(k);
      const watched = Boolean(
        wInfo?.watched ||
          (entry.seasonNumber > 0 && Number(anime.episodes_watched || 0) >= entry.episodeNumber && indexedRows.length === 0)
      );
      const missing = !indexed && !imported && !downloading;

      items.push({
        key: k,
        mediaType: entry.seasonNumber === 0 ? 'special' : 'episode',
        seasonNumber: entry.seasonNumber,
        episodeNumber: entry.episodeNumber,
        title: entry.title,
        sonarrEpisodeId: entry.sonarrEpisodeId,
        airDateUtc: entry.airDateUtc,
        states: {
          monitored,
          missing,
          requested,
          searching,
          downloading,
          downloaded,
          imported,
          indexed,
          playable,
          watched,
        },
        unindexedImport: imported && !indexed,
        duplicateCopies: copies.reduce((s, c) => s + c.copy_count, 0),
        copies,
        download: dl,
      });
    }
  }

  // Strictly separate regular canonical episodes vs Season 0 specials; count unique episodes (never duplicate copies!)
  const regularItems = items.filter((i) => i.mediaType !== 'special');
  const specialItems = items.filter((i) => i.mediaType === 'special');
  const knownExpected = isMovie ? 1 : Number(anime.episodes_total || 0);
  const totalExpected = knownExpected > 0 ? Math.max(knownExpected, regularItems.length) : regularItems.length;
  const totalKnown = knownExpected > 0 || regularItems.length > 0;

  const playableRegular = regularItems.filter((i) => i.states.playable).length;
  const importedRegular = regularItems.filter((i) => i.states.imported).length;
  const missingRegular = regularItems.filter((i) => i.states.missing).length;
  const requestedRegular = regularItems.filter((i) => i.states.requested).length;
  const searchingRegular = regularItems.filter((i) => i.states.searching).length;
  const downloadingCount = items.filter((i) => i.states.downloading).length;
  const downloadedCount = items.filter((i) => i.states.downloaded).length;
  const unindexedImportsCount = items.filter((i) => i.unindexedImport).length;
  const watchedCount = regularItems.filter((i) => i.states.watched).length;

  return {
    animeId: anime.id,
    format: anime.format,
    servers: [...serversMap.values()],
    summary: {
      totalExpected,
      totalKnown,
      monitoredCount: regularItems.filter((i) => i.states.monitored).length,
      missingCount: missingRegular,
      requestedCount: requestedRegular,
      searchingCount: searchingRegular,
      downloadingCount,
      downloadedCount,
      importedCount: importedRegular,
      indexedCount: regularItems.filter((i) => i.states.indexed).length,
      playableCount: playableRegular,
      watchedCount,
      specialsPlayableCount: specialItems.filter((i) => i.states.playable).length,
      specialsMissingCount: specialItems.filter((i) => i.states.missing).length,
      availabilityPct:
        totalKnown && totalExpected > 0 ? Math.min(100, Math.round((playableRegular / totalExpected) * 100)) : null,
      unindexedImportsCount,
      duplicateItemsCount,
      inaccessibleCount,
    },
    mediaTraits: {
      resolutions: [...allResolutions],
      videoCodecs: [...allCodecs],
      hdrFormats: [...allHdr],
      audioLanguages: [...allAudioLangs],
      subtitleLanguages: [...allSubLangs],
    },
    items,
  };
}
