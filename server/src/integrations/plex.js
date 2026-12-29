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

const activePlexSyncs = new Map();

function normalizeBaseUrl(url) {
  return normalizeServiceUrl(url);
}

function cleanPlexToken(token) {
  return String(token || '')
    .trim()
    .replace(/^(?:X-)?Plex-Token\s*=\s*/i, '')
    .trim();
}

function normalizeTitle(str) {
  return String(str || '')
    .toLowerCase()
    .replace(/['’`":;!?.,\-_()[\]/\\]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

async function plexRequest(baseUrl, token, endpoint, opts = {}) {
  const options = typeof opts === 'number' ? { timeoutMs: opts } : opts || {};
  const cleanTok = cleanPlexToken(token);
  const url = joinServiceUrl(baseUrl, endpoint);
  return integrationHttpRequest({
    url,
    fieldName: 'plex_url',
    method: options.method || 'GET',
    headers: {
      Accept: 'application/json',
      'X-Plex-Token': cleanTok,
      'X-Plex-Product': 'Moonlit Anime',
      'X-Plex-Version': '6.1.0',
      'X-Plex-Client-Identifier': 'moonlit-anime-homelab',
      ...(options.headers || {}),
    },
    timeoutMs: options.timeoutMs || 12000,
    allowInsecureTls: Boolean(options.allowInsecureTls),
    retries: options.retries ?? 1,
    expectJson: options.expectJson !== false,
  });
}

async function plexFetchJson(baseUrl, token, endpoint, opts = 12000) {
  const res = await plexRequest(baseUrl, token, endpoint, opts);
  return res.data;
}

function normalizeResolutionLabel(videoResolution, height) {
  const raw = String(videoResolution || '').toLowerCase();
  if (raw === '4k' || raw === '2160' || Number(height) >= 2000) return '4K';
  if (raw === '1080' || Number(height) >= 1000) return '1080p';
  if (raw === '720' || Number(height) >= 680) return '720p';
  if (raw === '576' || raw === '480' || raw === 'sd' || (Number(height) > 0 && Number(height) < 680)) return '480p';
  return raw ? (raw.endsWith('p') ? raw : `${raw}p`) : '';
}

function normalizeVideoCodecLabel(codec) {
  const c = String(codec || '').toLowerCase();
  if (!c) return '';
  if (c.includes('hevc') || c.includes('265')) return 'HEVC';
  if (c.includes('av1')) return 'AV1';
  if (c.includes('h264') || c.includes('264') || c === 'avc') return 'H.264';
  if (c.includes('vp9')) return 'VP9';
  return c.toUpperCase();
}

/**
 * Extracts full video/audio/subtitle/HDR/file/accessibility/duplicate-copy traits from a Plex Metadata node.
 */
export function extractPlexMediaTraits(mediaNode) {
  const audioLanguages = new Set();
  const audioCodecs = new Set();
  const subtitleLanguages = new Set();
  let hasEnglish = false;
  let resolution = '';
  let videoCodec = '';
  let hdrFormat = '';
  let filePath = '';
  let fileSizeBytes = 0;
  let accessible = true;
  let sawPart = false;

  const mediaList = Array.isArray(mediaNode?.Media) ? mediaNode.Media : [];
  const copyCount = Math.max(1, mediaList.length);

  for (const m of mediaList) {
    if (!resolution) resolution = normalizeResolutionLabel(m.videoResolution, m.height);
    if (!videoCodec) videoCodec = normalizeVideoCodecLabel(m.videoCodec);
    if (m.audioCodec) audioCodecs.add(String(m.audioCodec).toUpperCase());

    const parts = Array.isArray(m.Part) ? m.Part : [];
    for (const p of parts) {
      sawPart = true;
      if (!filePath && p.file) filePath = String(p.file);
      if (!fileSizeBytes && p.size) fileSizeBytes = Number(p.size || 0);
      if (p.accessible === false || p.accessible === 0 || p.exists === false || p.exists === 0) {
        accessible = false;
      }

      const streams = Array.isArray(p.Stream) ? p.Stream : [];
      for (const s of streams) {
        const sType = Number(s.streamType);
        if (sType === 1) {
          if (!resolution && s.height) resolution = normalizeResolutionLabel('', s.height);
          if (!videoCodec && s.codec) videoCodec = normalizeVideoCodecLabel(s.codec);
          const disp = String(s.displayTitle || s.extendedDisplayTitle || '').toLowerCase();
          if (s.DOVIPresent || s.DOVIProfile || disp.includes('dolby vision') || disp.includes('dovi')) {
            hdrFormat = 'Dolby Vision';
          } else if (
            !hdrFormat &&
            (String(s.colorTrc || '').toLowerCase() === 'smpte2084' || disp.includes('hdr10'))
          ) {
            hdrFormat = 'HDR10';
          } else if (!hdrFormat && (disp.includes('hdr') || String(s.colorTrc || '').toLowerCase() === 'arib-std-b67')) {
            hdrFormat = 'HDR';
          } else if (!hdrFormat && Number(s.bitDepth) === 10) {
            hdrFormat = '10-bit';
          }
        } else if (sType === 2) {
          if (s.codec) audioCodecs.add(String(s.codec).toUpperCase());
          const code = String(s.languageCode || s.languageTag || '').toLowerCase();
          const lang = String(s.language || s.displayTitle || '').toLowerCase();
          if (code) audioLanguages.add(code);
          else if (lang) audioLanguages.add(lang);
          if (code === 'eng' || code === 'en' || lang.includes('english') || /\beng\b/.test(lang)) {
            hasEnglish = true;
          }
        } else if (sType === 3) {
          const code = String(s.languageCode || s.languageTag || '').toLowerCase();
          const lang = String(s.language || s.displayTitle || '').toLowerCase();
          if (code) subtitleLanguages.add(code);
          else if (lang) subtitleLanguages.add(lang);
        }
      }
    }
  }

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
    accessible: sawPart ? accessible : true,
    copyCount,
  };
}

export async function testPlexConnection({ url, token, allowInsecureTls = false }) {
  const cleanUrl = normalizeBaseUrl(url);
  if (!cleanUrl || !token) throw new Error('Plex URL and X-Plex-Token are required.');

  const idRes = await plexRequest(cleanUrl, token, '/identity', { allowInsecureTls, retries: 0 });
  const machineId = idRes.data?.MediaContainer?.machineIdentifier || '';
  const serverVersion = idRes.data?.MediaContainer?.version || '';

  const sectionsRes = await plexRequest(cleanUrl, token, '/library/sections', { allowInsecureTls, retries: 0 });
  const dirs = sectionsRes.data?.MediaContainer?.Directory || [];
  const sections = [];

  for (const d of dirs) {
    let itemCount = null;
    try {
      const countData = await plexFetchJson(
        cleanUrl,
        token,
        `/library/sections/${encodeURIComponent(d.key)}/all?X-Plex-Container-Start=0&X-Plex-Container-Size=0`,
        { allowInsecureTls, retries: 0, timeoutMs: 5000 }
      );
      if (countData?.MediaContainer?.totalSize !== undefined) {
        itemCount = Number(countData.MediaContainer.totalSize);
      }
    } catch {
      // Optional count enhancement
    }
    sections.push({
      id: String(d.key),
      title: d.title,
      type: d.type,
      refreshing: Boolean(d.refreshing),
      updatedAt: d.updatedAt ? new Date(Number(d.updatedAt) * 1000).toISOString() : null,
      itemCount,
    });
  }

  return {
    ok: true,
    machineId,
    serverVersion,
    latencyMs: idRes.latencyMs,
    sections,
  };
}

export async function getPlexActiveSessions({ url, token, allowInsecureTls = false, throwOnError = false }) {
  try {
    const data = await plexFetchJson(url, token, '/status/sessions', {
      allowInsecureTls,
      timeoutMs: 6000,
      retries: 0,
    });
    const list = data?.MediaContainer?.Metadata || [];
    return list.map((s) => {
      const dur = Number(s.duration || 0);
      const off = Number(s.viewOffset || 0);
      return {
        sessionKey: String(s.sessionKey || s.ratingKey || ''),
        provider: 'plex',
        user: s.User?.title || 'Unknown',
        title: s.title || '',
        seriesTitle: s.grandparentTitle || (s.type === 'movie' ? s.title : ''),
        seasonNumber: s.parentIndex !== undefined ? Number(s.parentIndex) : null,
        episodeNumber: s.index !== undefined ? Number(s.index) : null,
        type: s.type || 'episode',
        state: String(s.Player?.state || 'playing').toLowerCase(),
        client: s.Player?.product || s.Player?.title || 'Plex Client',
        progressPct: dur > 0 ? Math.min(100, Math.round((off / dur) * 100)) : 0,
        transcoding: Boolean(s.TranscodeSession),
      };
    });
  } catch (err) {
    if (throwOnError) throw err;
    return [];
  }
}

export async function getPlexServerDiagnostics(instance) {
  try {
    const conn = await testPlexConnection({
      url: instance.url,
      token: instance.secret,
      allowInsecureTls: instance.allow_insecure_tls,
    });
    const activeSessions = await getPlexActiveSessions({
      url: instance.url,
      token: instance.secret,
      allowInsecureTls: instance.allow_insecure_tls,
    });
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
      provider: 'plex',
      instanceId: instance.id,
      name: instance.name,
      url: instance.url,
      machineId: conn.machineId,
      serverVersion: conn.serverVersion,
      latencyMs: conn.latencyMs,
      libraries: conn.sections,
      scanning: conn.sections.some((s) => s.refreshing),
      activeSessions,
      error: null,
    };
  } catch (err) {
    const cleanErr = redactSecrets(err.message);
    if (instance.id > 0) {
      await recordInstanceHealth(instance.id, { status: 'error', error: cleanErr });
    }
    return {
      ok: false,
      provider: 'plex',
      instanceId: instance.id,
      name: instance.name,
      url: instance.url,
      machineId: instance.config?.machineId || '',
      serverVersion: instance.server_version || '',
      latencyMs: err.latencyMs ?? null,
      libraries: [],
      scanning: false,
      activeSessions: [],
      error: cleanErr,
    };
  }
}

export async function refreshPlexLibrarySection({ url, token, sectionId, allowInsecureTls = false, userId = null, instanceId = 0 }) {
  if (!url || !token) throw new Error('Plex URL and token are required.');
  const target = sectionId
    ? `/library/sections/${encodeURIComponent(sectionId)}/refresh`
    : '/library/sections/all/refresh';
  const res = await plexRequest(url, token, target, {
    allowInsecureTls,
    expectJson: false,
    timeoutMs: 8000,
  });
  await logMediaActivity({
    userId,
    eventType: 'library_refreshed',
    provider: 'plex',
    instanceId,
    title: sectionId ? `Plex Library #${sectionId} Scan Triggered` : 'Plex Full Library Scan Triggered',
    detail: `Triggered Plex refresh (${res.latencyMs}ms)`,
  });
  return { ok: true, latencyMs: res.latencyMs };
}

function extractGuids(item) {
  const guids = { imdb: null, tmdb: null, tvdb: null, anidb: null };
  const list = Array.isArray(item.Guid) ? item.Guid : [];
  for (const g of list) {
    const id = String(g?.id || '');
    if (id.startsWith('imdb://')) guids.imdb = id.replace('imdb://', '');
    else if (id.startsWith('tmdb://')) guids.tmdb = id.replace('tmdb://', '');
    else if (id.startsWith('tvdb://')) guids.tvdb = id.replace('tvdb://', '');
    else if (id.startsWith('anidb://')) guids.anidb = id.replace('anidb://', '');
  }
  return guids;
}

export async function fetchPlexLibraryItems({ url, token, sectionId, allowInsecureTls = false }) {
  const data = await plexFetchJson(
    url,
    token,
    `/library/sections/${encodeURIComponent(sectionId)}/all?includeGuids=1`,
    { timeoutMs: 15000, allowInsecureTls }
  );
  const raw = data?.MediaContainer?.Metadata || [];
  return raw.map((item) => ({
    ratingKey: String(item.ratingKey),
    type: item.type,
    title: item.title || '',
    originalTitle: item.originalTitle || '',
    year: item.year ? Number(item.year) : null,
    leafCount: item.type === 'movie' ? 1 : Number(item.leafCount || 0),
    viewedLeafCount:
      item.type === 'movie'
        ? Number(item.viewCount || 0) > 0
          ? 1
          : 0
        : Number(item.viewedLeafCount || 0),
    viewCount: Number(item.viewCount || 0),
    viewOffset: Number(item.viewOffset || 0),
    duration: Number(item.duration || 0),
    lastViewedAt: item.lastViewedAt ? new Date(Number(item.lastViewedAt) * 1000).toISOString() : null,
    updatedAt: item.updatedAt ? Number(item.updatedAt) : 0,
    thumb: item.thumb || null,
    guids: extractGuids(item),
    rawMedia: item.Media || [],
  }));
}

async function fetchPlexShowEpisodes({ url, token, ratingKey, allowInsecureTls = false }) {
  try {
    const data = await plexFetchJson(
      url,
      token,
      `/library/metadata/${encodeURIComponent(ratingKey)}/allLeaves`,
      { timeoutMs: 15000, allowInsecureTls }
    );
    const list = data?.MediaContainer?.Metadata || [];
    return list.map((ep) => ({
      ratingKey: String(ep.ratingKey),
      seasonNumber: Number(ep.parentIndex ?? 1),
      episodeNumber: Number(ep.index ?? 1),
      title: ep.title || '',
      viewCount: Number(ep.viewCount || 0),
      viewOffsetMs: Number(ep.viewOffset || 0),
      durationMs: Number(ep.duration || 0),
      lastViewedAt: ep.lastViewedAt ? new Date(Number(ep.lastViewedAt) * 1000).toISOString() : null,
      traits: extractPlexMediaTraits(ep),
    }));
  } catch {
    return [];
  }
}

export async function inspectPlexAudioStreams({ url, token, ratingKey, type, allowInsecureTls = false }) {
  try {
    let mediaNode = null;
    if (type === 'movie') {
      const d = await plexFetchJson(url, token, `/library/metadata/${encodeURIComponent(ratingKey)}`, {
        allowInsecureTls,
      });
      mediaNode = d?.MediaContainer?.Metadata?.[0];
    } else {
      const d = await plexFetchJson(
        url,
        token,
        `/library/metadata/${encodeURIComponent(ratingKey)}/allLeaves?X-Plex-Container-Start=0&X-Plex-Container-Size=2`,
        { allowInsecureTls }
      );
      const firstEp = d?.MediaContainer?.Metadata?.[0];
      if (firstEp?.ratingKey) {
        const epDetail = await plexFetchJson(
          url,
          token,
          `/library/metadata/${encodeURIComponent(firstEp.ratingKey)}`,
          { allowInsecureTls }
        ).catch(() => null);
        mediaNode = epDetail?.MediaContainer?.Metadata?.[0] || firstEp;
      }
    }

    if (!mediaNode) {
      return {
        hasEnglish: null,
        languages: [],
        audioLanguages: [],
        audioCodecs: [],
        subtitleLanguages: [],
        resolution: '',
        videoCodec: '',
        hdrFormat: '',
        filePath: '',
        fileSizeBytes: 0,
        accessible: true,
        copyCount: 1,
      };
    }
    return extractPlexMediaTraits(mediaNode);
  } catch {
    return {
      hasEnglish: null,
      languages: [],
      audioLanguages: [],
      audioCodecs: [],
      subtitleLanguages: [],
      resolution: '',
      videoCodec: '',
      hdrFormat: '',
      filePath: '',
      fileSizeBytes: 0,
      accessible: true,
      copyCount: 1,
    };
  }
}

async function resolvePlexInstancesForWriteback(instanceOverride = null) {
  if (instanceOverride?.url && instanceOverride?.secret) {
    return [
      {
        id: Number(instanceOverride.id || 0),
        name: instanceOverride.name || 'Plex',
        url: normalizeBaseUrl(instanceOverride.url),
        secret: cleanPlexToken(instanceOverride.secret),
        allow_insecure_tls: Boolean(instanceOverride.allow_insecure_tls),
        config: instanceOverride.config || {},
      },
    ];
  }
  const resolved = await resolveInstancesForService('plex');
  if (resolved.length > 0) {
    return resolved.map((inst) => ({
      ...inst,
      url: normalizeBaseUrl(inst.url),
      secret: cleanPlexToken(inst.secret),
    }));
  }
  const settings = await getIntegrationSettings();
  const cleanUrl = normalizeBaseUrl(settings.plex_url);
  const token = cleanPlexToken(settings.plex_token);
  if (cleanUrl && token) {
    return [
      {
        id: 0,
        name: 'Plex',
        url: cleanUrl,
        secret: token,
        allow_insecure_tls: settings.plex_allow_insecure_tls === 'true',
        config: {
          sectionId: settings.plex_section_id || '',
          machineId: settings.plex_machine_id || '',
        },
      },
    ];
  }
  return [];
}

async function discoverPlexSectionsForInstance(inst) {
  const raw = String(inst.config?.sectionId || inst.config?.section_id || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (raw.length > 0) return raw;
  const secData = await plexFetchJson(inst.url, inst.secret, '/library/sections', {
    allowInsecureTls: inst.allow_insecure_tls,
    timeoutMs: 8000,
    retries: 0,
  });
  const dirs = secData?.MediaContainer?.Directory || [];
  const animeLike = dirs.filter((d) => /anime/i.test(String(d.title || '')));
  const fallback = dirs.filter((d) => ['show', 'movie'].includes(String(d.type || '')));
  return (animeLike.length ? animeLike : fallback).map((d) => String(d.key));
}

export async function scrobblePlexProgress(anime, targetEpisodes, optsOrInstance = null) {
  const isLegacyInstance = Boolean(optsOrInstance && optsOrInstance.url && optsOrInstance.secret);
  const opts = isLegacyInstance ? { instanceOverride: optsOrInstance } : optsOrInstance || {};
  const allowUnscrobble = Boolean(opts.allowUnscrobble);
  const dryRun = Boolean(opts.dryRun);
  const userId = opts.userId ?? anime?.user_id ?? null;

  const instances = await resolvePlexInstancesForWriteback(opts.instanceOverride || null);
  const inst = instances[0];
  if (!inst || !inst.url || !inst.secret) return { ok: false, skipped: true, reason: 'plex_not_configured' };

  const cleanUrl = inst.url;
  const token = inst.secret;
  const allowInsecureTls = Boolean(inst.allow_insecure_tls);
  let ratingKey = anime?.plex_rating_key ? String(anime.plex_rating_key) : '';
  let machineId = anime?.plex_machine_id || inst.config?.machineId || '';

  try {
    // Auto-resolve ratingKey from Plex library if this anime hasn't been linked yet
    if (!ratingKey && opts.plexLibraryIndex) {
      for (const item of opts.plexLibraryIndex) {
        const res = matchPlexItemWithConfidence(item, [anime]);
        if (res.match) {
          ratingKey = item.ratingKey;
          break;
        }
      }
    } else if (!ratingKey) {
      const sections = await discoverPlexSectionsForInstance(inst).catch(() => []);
      for (const secId of sections) {
        const libItems = await fetchPlexLibraryItems({
          url: cleanUrl,
          token,
          sectionId: secId,
          allowInsecureTls,
        }).catch(() => []);
        for (const item of libItems) {
          const res = matchPlexItemWithConfidence(item, [anime]);
          if (res.match) {
            ratingKey = item.ratingKey;
            break;
          }
        }
        if (ratingKey) break;
      }
      if (ratingKey && !dryRun && anime?.id) {
        if (!machineId) {
          const idResp = await plexFetchJson(cleanUrl, token, '/identity', {
            allowInsecureTls,
            timeoutMs: 5000,
            retries: 0,
          }).catch(() => null);
          machineId = idResp?.MediaContainer?.machineIdentifier || '';
        }
        await db
          .run(
            `UPDATE anime SET plex_rating_key = ?, plex_machine_id = COALESCE(NULLIF(?, ''), plex_machine_id), plex_available = 1 WHERE id = ?`,
            ratingKey,
            machineId,
            anime.id
          )
          .catch(() => {});
      }
    }

    if (!ratingKey) return { ok: false, skipped: true, reason: 'not_found_on_plex' };

    const safeTarget = Math.max(0, Math.round(Number(targetEpisodes || 0)));
    const isMovie = (anime.format || '').toUpperCase() === 'MOVIE';

    if (isMovie) {
      let scrobbled = 0;
      let unscrobbled = 0;
      const metaResp = await plexFetchJson(
        cleanUrl,
        token,
        `/library/metadata/${encodeURIComponent(ratingKey)}`,
        { allowInsecureTls, timeoutMs: 8000 }
      ).catch(() => null);
      const node = metaResp?.MediaContainer?.Metadata?.[0];
      const alreadyWatched = Number(node?.viewCount || 0) > 0;

      if (safeTarget >= 1 && !alreadyWatched) {
        if (!dryRun) {
          await plexRequest(
            cleanUrl,
            token,
            `/:/scrobble?key=${encodeURIComponent(ratingKey)}&identifier=com.plexapp.plugins.library`,
            { allowInsecureTls, expectJson: false, timeoutMs: 8000 }
          );
        }
        scrobbled = 1;
      } else if (safeTarget === 0 && allowUnscrobble && alreadyWatched) {
        if (!dryRun) {
          await plexRequest(
            cleanUrl,
            token,
            `/:/unscrobble?key=${encodeURIComponent(ratingKey)}&identifier=com.plexapp.plugins.library`,
            { allowInsecureTls, expectJson: false, timeoutMs: 8000 }
          );
        }
        unscrobbled = 1;
      }

      if (!dryRun && anime?.id) {
        await db
          .run(
            `UPDATE anime SET plex_available = 1, plex_watched_count = ?, plex_total_episodes = 1, plex_last_synced_at = datetime('now') WHERE id = ?`,
            safeTarget >= 1 ? 1 : 0,
            anime.id
          )
          .catch(() => {});
      }
      return {
        ok: true,
        ratingKey,
        scrobbled,
        unscrobbled,
        plexWatchedCount: safeTarget >= 1 ? 1 : 0,
        plexTotalEpisodes: 1,
        watchedEpisodeNumbers: safeTarget >= 1 ? [1] : [],
      };
    }

    const leaves = await plexFetchJson(
      cleanUrl,
      token,
      `/library/metadata/${encodeURIComponent(ratingKey)}/allLeaves`,
      { allowInsecureTls, timeoutMs: 12000 }
    );
    const episodes = (leaves?.MediaContainer?.Metadata || [])
      .filter((ep) => Number(ep.parentIndex ?? 1) > 0)
      .sort((a, b) => {
        const sDiff = Number(a.parentIndex ?? 1) - Number(b.parentIndex ?? 1);
        if (sDiff !== 0) return sDiff;
        return Number(a.index ?? 0) - Number(b.index ?? 0);
      });

    let scrobbled = 0;
    let unscrobbled = 0;
    const watchedEpisodeNumbers = [];
    const targetCount = Math.min(safeTarget, episodes.length);

    for (let i = 0; i < episodes.length; i += 1) {
      const ep = episodes[i];
      const isWatchedOnPlex = Number(ep.viewCount || 0) > 0;
      const shouldBeWatched = i < targetCount;

      if (shouldBeWatched) {
        watchedEpisodeNumbers.push(i + 1);
        if (!isWatchedOnPlex) {
          if (!dryRun) {
            await plexRequest(
              cleanUrl,
              token,
              `/:/scrobble?key=${encodeURIComponent(ep.ratingKey)}&identifier=com.plexapp.plugins.library`,
              { allowInsecureTls, expectJson: false, timeoutMs: 8000 }
            ).catch(() => {});
          }
          scrobbled += 1;
        }
      } else if (allowUnscrobble && isWatchedOnPlex) {
        if (!dryRun) {
          await plexRequest(
            cleanUrl,
            token,
            `/:/unscrobble?key=${encodeURIComponent(ep.ratingKey)}&identifier=com.plexapp.plugins.library`,
            { allowInsecureTls, expectJson: false, timeoutMs: 8000 }
          ).catch(() => {});
        }
        unscrobbled += 1;
      } else if (isWatchedOnPlex) {
        watchedEpisodeNumbers.push(i + 1);
      }
    }

    const finalPlexWatched = allowUnscrobble ? targetCount : Math.max(targetCount, watchedEpisodeNumbers.length);

    if (!dryRun && anime?.id) {
      await db
        .run(
          `UPDATE anime SET plex_available = 1, plex_watched_count = ?, plex_total_episodes = ?, plex_last_synced_at = datetime('now') WHERE id = ?`,
          finalPlexWatched,
          episodes.length || anime.plex_total_episodes || null,
          anime.id
        )
        .catch(() => {});

      if (scrobbled > 0 || unscrobbled > 0) {
        await logMediaActivity({
          userId,
          eventType: 'watch_state_pushed',
          provider: 'plex',
          instanceId: inst.id,
          animeId: anime.id,
          title: `Synced progress to Plex: ${anime.title}`,
          detail: `Ep ${finalPlexWatched}/${episodes.length} (${scrobbled} marked watched${unscrobbled ? `, ${unscrobbled} unmarked` : ''})`,
        }).catch(() => {});
      }
    }

    return {
      ok: true,
      ratingKey,
      scrobbled,
      unscrobbled,
      plexWatchedCount: finalPlexWatched,
      plexTotalEpisodes: episodes.length,
      watchedEpisodeNumbers,
    };
  } catch (err) {
    return { ok: false, error: redactSecrets(err.message) };
  }
}

/**
 * Push watched episode counts from Moonlit Anime -> Plex for all (or specific) anime so Plex
 * immediately knows how many and exactly which episodes have been watched.
 */
export async function pushAllWatchProgressToPlex(
  userId,
  { animeIds = null, allowUnscrobble = false, dryRun = false } = {}
) {
  const instances = await resolvePlexInstancesForWriteback();
  const inst = instances[0];
  if (!inst || !inst.url || !inst.secret) {
    throw new Error('Plex server is not configured. Add your Plex server in Media Center → Settings first.');
  }

  const allAnime = await getAllAnimeForUser(userId);
  const idFilter = Array.isArray(animeIds) && animeIds.length > 0 ? new Set(animeIds.map(Number)) : null;

  const candidates = allAnime.filter((a) => {
    if (idFilter) return idFilter.has(Number(a.id));
    return Boolean(a.plex_rating_key) || Boolean(a.plex_available) || Number(a.episodes_watched || 0) > 0;
  });

  // Load Plex library index ONCE so unlinked anime can be matched without repeated section queries
  const sections = await discoverPlexSectionsForInstance(inst).catch(() => []);
  const plexLibraryIndex = [];
  for (const secId of sections) {
    const items = await fetchPlexLibraryItems({
      url: inst.url,
      token: inst.secret,
      sectionId: secId,
      allowInsecureTls: inst.allow_insecure_tls,
    }).catch(() => []);
    plexLibraryIndex.push(...items);
  }

  const summary = {
    ok: true,
    dryRun,
    matchedAnime: 0,
    updatedAnime: 0,
    alreadyInSync: 0,
    episodesScrobbled: 0,
    episodesUnscrobbled: 0,
    failed: 0,
    items: [],
  };

  for (const anime of candidates) {
    const targetEp = Number(anime.episodes_watched || 0);
    const knownPlexWatched = Number(anime.plex_watched_count || 0);
    if (!idFilter && anime.plex_rating_key && targetEp === knownPlexWatched && !allowUnscrobble) {
      summary.matchedAnime += 1;
      summary.alreadyInSync += 1;
      continue;
    }

    const res = await scrobblePlexProgress(anime, targetEp, {
      userId,
      instanceOverride: inst,
      plexLibraryIndex,
      allowUnscrobble,
      dryRun,
    });

    if (res.skipped) continue;
    if (!res.ok) {
      summary.failed += 1;
      summary.items.push({ id: anime.id, title: anime.title, ok: false, error: res.error || 'Sync failed' });
      continue;
    }

    summary.matchedAnime += 1;
    summary.episodesScrobbled += Number(res.scrobbled || 0);
    summary.episodesUnscrobbled += Number(res.unscrobbled || 0);
    if (res.scrobbled > 0 || res.unscrobbled > 0) {
      summary.updatedAnime += 1;
    } else {
      summary.alreadyInSync += 1;
    }
    summary.items.push({
      id: anime.id,
      title: anime.title,
      ok: true,
      scrobbled: res.scrobbled || 0,
      unscrobbled: res.unscrobbled || 0,
      moonlitWatched: targetEp,
      plexWatched: res.plexWatchedCount ?? targetEp,
      totalEpisodes: res.plexTotalEpisodes ?? anime.episodes_total ?? null,
    });
  }

  return summary;
}

/**
 * Builds the Live Plex Watchlist view: active Plex streams, synced vs out-of-sync counts,
 * exact episode status per anime, next episode info, and direct Plex play links.
 */
export async function getLivePlexWatchlist(userId) {
  const [instances, settings, link, allAnime] = await Promise.all([
    resolvePlexInstancesForWriteback(),
    getIntegrationSettings(),
    getUserMediaServerLink(userId, 'plex').catch(() => null),
    getAllAnimeForUser(userId),
  ]);

  if (instances.length === 0) {
    return {
      configured: false,
      online: false,
      serverName: null,
      lastSyncedAt: link?.last_synced_at || null,
      activeSessions: [],
      items: [],
      summary: {
        totalOnPlex: 0,
        inSyncCount: 0,
        outOfSyncCount: 0,
        moonlitAheadCount: 0,
        plexAheadCount: 0,
      },
    };
  }

  let online = false;
  const activeSessions = [];
  for (const inst of instances) {
    try {
      const sessions = await getPlexActiveSessions({
        url: inst.url,
        token: inst.secret,
        allowInsecureTls: inst.allow_insecure_tls,
        throwOnError: true,
      });
      online = true;
      for (const s of sessions) {
        const matched = allAnime.find(
          (a) =>
            normalizeTitle(a.title) === normalizeTitle(s.seriesTitle || s.title) ||
            (a.alt_titles || []).some((t) => normalizeTitle(t) === normalizeTitle(s.seriesTitle || s.title))
        );
        activeSessions.push({
          ...s,
          serverName: inst.name,
          animeId: matched?.id || null,
          posterUrl: matched?.poster_url || null,
        });
      }
    } catch {
      // keep probing remaining instances
    }
  }

  const plexAnime = allAnime.filter((a) => Boolean(a.plex_available) || Boolean(a.plex_rating_key));

  // Fetch indexed episode titles from media_availability for next-episode hints
  const epTitleRows = plexAnime.length
    ? await db
        .all(
          `SELECT anime_id, season_number, episode_number, title
           FROM media_availability
           WHERE user_id = ? AND provider = 'plex' AND removed = 0 AND season_number > 0
           ORDER BY season_number ASC, episode_number ASC`,
          userId
        )
        .catch(() => [])
    : [];

  const epsByAnime = new Map();
  for (const r of epTitleRows) {
    const aid = Number(r.anime_id);
    if (!aid) continue;
    if (!epsByAnime.has(aid)) epsByAnime.set(aid, []);
    epsByAnime.get(aid).push({
      seasonNumber: Number(r.season_number || 1),
      episodeNumber: Number(r.episode_number || 1),
      title: r.title || '',
    });
  }

  let inSyncCount = 0;
  let moonlitAheadCount = 0;
  let plexAheadCount = 0;

  const items = plexAnime
    .map((a) => {
      const moonlitWatched = Number(a.episodes_watched || 0);
      const plexWatched = Number(a.plex_watched_count || 0);
      const totalEpisodes = Number(a.plex_total_episodes || a.episodes_total || 0) || null;
      const inSync = moonlitWatched === plexWatched;
      const aheadOn = moonlitWatched > plexWatched ? 'moonlit' : plexWatched > moonlitWatched ? 'plex' : 'synced';
      if (inSync) inSyncCount += 1;
      else if (aheadOn === 'moonlit') moonlitAheadCount += 1;
      else plexAheadCount += 1;

      const epList = epsByAnime.get(Number(a.id)) || [];
      const nextEpIdx = Math.max(moonlitWatched, plexWatched);
      const nextEpObj = epList[nextEpIdx] || null;
      const linkObj = buildPlexDeepLink(a, {
        ...settings,
        plex_url: instances[0]?.url || settings.plex_url,
        plex_machine_id: a.plex_machine_id || instances[0]?.config?.machineId || settings.plex_machine_id,
      });

      return {
        id: Number(a.id),
        title: a.title,
        posterUrl: a.poster_url || null,
        format: a.format,
        watchStatus: a.watch_status,
        moonlitWatched,
        plexWatched,
        totalEpisodes,
        inSync,
        aheadOn,
        nextEpisodeNumber: totalEpisodes && nextEpIdx >= totalEpisodes ? null : nextEpIdx + 1,
        nextEpisodeTitle: nextEpObj?.title || null,
        plexLastSyncedAt: a.plex_last_synced_at || null,
        plexWebUrl: linkObj?.webUrl || null,
      };
    })
    .sort((a, b) => {
      // Show out-of-sync and actively watching shows first
      if (a.inSync !== b.inSync) return a.inSync ? 1 : -1;
      if (a.watchStatus === 'watching' && b.watchStatus !== 'watching') return -1;
      if (b.watchStatus === 'watching' && a.watchStatus !== 'watching') return 1;
      return a.title.localeCompare(b.title);
    });

  return {
    configured: true,
    online,
    serverName: instances[0]?.name || 'Plex',
    lastSyncedAt: link?.last_synced_at || null,
    activeSessions,
    items,
    summary: {
      totalOnPlex: items.length,
      inSyncCount,
      outOfSyncCount: moonlitAheadCount + plexAheadCount,
      moonlitAheadCount,
      plexAheadCount,
    },
  };
}

function matchPlexItemWithConfidence(plexItem, animeList) {
  const byKey = animeList.find((a) => a.plex_rating_key === plexItem.ratingKey);
  if (byKey) return { match: byKey, confidence: 1.0, reason: 'exact_plex_rating_key' };

  if (plexItem.guids.tvdb) {
    const byTvdb = animeList.find((a) => a.tvdb_id && String(a.tvdb_id) === String(plexItem.guids.tvdb));
    if (byTvdb) return { match: byTvdb, confidence: 0.96, reason: 'tvdb_guid' };
  }
  if (plexItem.guids.imdb) {
    const byImdb = animeList.find((a) => a.imdb_id && a.imdb_id === plexItem.guids.imdb);
    if (byImdb) return { match: byImdb, confidence: 0.96, reason: 'imdb_guid' };
  }
  if (plexItem.guids.tmdb) {
    const byTmdb = animeList.find((a) => a.tmdb_id && String(a.tmdb_id) === String(plexItem.guids.tmdb));
    if (byTmdb) return { match: byTmdb, confidence: 0.95, reason: 'tmdb_guid' };
  }
  if (plexItem.guids.anidb) {
    const byAnidb = animeList.find((a) => a.anidb_id && String(a.anidb_id) === String(plexItem.guids.anidb));
    if (byAnidb) return { match: byAnidb, confidence: 0.98, reason: 'anidb_guid' };
  }

  const pTitles = [normalizeTitle(plexItem.title), normalizeTitle(plexItem.originalTitle)].filter(Boolean);
  let best = null;
  let bestScore = 0;

  for (const a of animeList) {
    const names = [a.title, ...(a.alt_titles || [])].filter(Boolean);
    const aTitles = names.map(normalizeTitle).filter(Boolean);
    const exactHit = pTitles.some((pt) => aTitles.includes(pt));
    if (exactHit && (!plexItem.year || !a.release_year || Math.abs(plexItem.year - a.release_year) <= 1)) {
      return { match: a, confidence: 0.92, reason: 'exact_title' };
    }
    for (const candidate of names) {
      const sim = Math.max(
        tokenJaccard(candidate, plexItem.title),
        plexItem.originalTitle ? tokenJaccard(candidate, plexItem.originalTitle) : 0
      );
      const yearBonus = a.release_year && plexItem.year && Math.abs(a.release_year - plexItem.year) <= 1 ? 0.08 : 0;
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
      reason: 'ambiguous_plex_title_similarity',
    };
  }
  return { match: null, confidence: 0, reason: 'no_match' };
}

function matchPlexItemToAnime(plexItem, animeList) {
  return matchPlexItemWithConfidence(plexItem, animeList).match;
}

export async function syncPlexForUser(
  userId,
  { triggerType = 'manual', dryRun = false, instanceId = null } = {}
) {
  const lockKey = `${userId}:${instanceId ?? 'all'}`;
  if (!dryRun && activePlexSyncs.has(lockKey)) {
    return activePlexSyncs.get(lockKey);
  }
  const run = runPlexSyncForUser(userId, { triggerType, dryRun, instanceId }).finally(() => {
    if (!dryRun) activePlexSyncs.delete(lockKey);
  });
  if (!dryRun) activePlexSyncs.set(lockKey, run);
  return run;
}

async function syncSinglePlexInstance(userId, instance, animeList, { triggerType, dryRun }) {
  const url = instance.url;
  const token = cleanPlexToken(instance.secret);
  const allowInsecureTls = Boolean(instance.allow_insecure_tls);
  const rawSectionIds = String(instance.config?.sectionId || instance.config?.section_id || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  let sectionIds = rawSectionIds;
  let machineId = instance.config?.machineId || instance.config?.machine_id || '';
  let serverVersion = instance.server_version || '';
  let latencyMs = null;

  const idRes = await plexRequest(url, token, '/identity', { allowInsecureTls });
  latencyMs = idRes.latencyMs;
  if (!machineId) {
    machineId = idRes.data?.MediaContainer?.machineIdentifier || `plex-${instance.id}`;
  }
  serverVersion = idRes.data?.MediaContainer?.version || serverVersion;

  if (sectionIds.length === 0) {
    // Auto-discover show/movie sections on multi-instance servers when no explicit section was pinned
    const secData = await plexFetchJson(url, token, '/library/sections', { allowInsecureTls });
    const dirs = secData?.MediaContainer?.Directory || [];
    const animeLike = dirs.filter((d) => /anime/i.test(String(d.title || '')));
    const fallback = dirs.filter((d) => ['show', 'movie'].includes(String(d.type || '')));
    sectionIds = (animeLike.length ? animeLike : fallback).map((d) => String(d.key));
  }

  if (sectionIds.length === 0) {
    throw new Error('Plex library section is not configured and no show/movie library was discovered.');
  }

  const matchedIds = new Set();
  const seenExternalIds = new Set();
  const stats = {
    totalPlexItems: 0,
    matchedCount: 0,
    progressUpdated: 0,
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

  for (const sectionId of sectionIds) {
    const plexItems = await fetchPlexLibraryItems({ url, token, sectionId, allowInsecureTls });
    stats.totalPlexItems += plexItems.length;
    let maxUpdatedAt = 0;

    for (const item of plexItems) {
      if (item.updatedAt > maxUpdatedAt) maxUpdatedAt = item.updatedAt;
      const matchRes = matchPlexItemWithConfidence(item, animeList);
      const anime = matchRes.match;

      if (!anime) {
        stats.skipped_count += 1;
        seenExternalIds.add(item.ratingKey);
        if (!dryRun) {
          // Persist unmatched server item so Media Center Libraries surfaces unmatched records
          await upsertMediaAvailabilityRecord({
            userId,
            animeId: null,
            provider: 'plex',
            instanceId: instance.id,
            serverId: machineId,
            libraryId: String(sectionId),
            externalItemId: item.ratingKey,
            mediaType: item.type === 'movie' ? 'movie' : 'show',
            seasonNumber: 1,
            episodeNumber: 1,
            title: item.title,
            accessible: true,
            copyCount: Math.max(1, (item.rawMedia || []).length),
          }).catch(() => {});

          if (matchRes.uncertainCandidate) {
            await db
              .run(
                `INSERT INTO uncertain_matches (
                   user_id, provider, external_item_id, external_title, external_year,
                   candidate_anime_id, confidence, reason, payload_json, status
                 ) VALUES (?, 'plex', ?, ?, ?, ?, ?, ?, ?, 'pending')
                 ON CONFLICT(user_id, provider, external_item_id) DO UPDATE SET
                   candidate_anime_id = excluded.candidate_anime_id,
                   confidence = excluded.confidence,
                   reason = excluded.reason`,
                userId,
                item.ratingKey,
                item.title,
                item.year,
                matchRes.uncertainCandidate.id,
                matchRes.confidence,
                matchRes.reason,
                JSON.stringify({ guids: item.guids, type: item.type, serverId: machineId })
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
        const audio = await inspectPlexAudioStreams({
          url,
          token,
          ratingKey: item.ratingKey,
          type: item.type,
          allowInsecureTls,
        });
        if (audio.hasEnglish === true) stats.enAudioVerified += 1;

        if (item.type === 'movie') {
          seenExternalIds.add(item.ratingKey);
          if (!audio.accessible) stats.inaccessibleCount += 1;
          if (audio.copyCount > 1) stats.duplicateMediaCount += 1;
          if (!dryRun) {
            const availRes = await upsertMediaAvailabilityRecord({
              userId,
              animeId: anime.id,
              provider: 'plex',
              instanceId: instance.id,
              serverId: machineId,
              libraryId: String(sectionId),
              externalItemId: item.ratingKey,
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

          if (item.viewCount > 0 || item.viewOffset > 0) {
            const ev = await upsertCanonicalWatchEvent({
              userId,
              anime,
              provider: 'plex',
              serverId: machineId,
              libraryId: String(sectionId),
              externalItemId: item.ratingKey,
              externalSeason: 1,
              externalEpisode: 1,
              episodeTitle: item.title,
              completed: item.viewCount > 0,
              playbackPositionSec: Math.round(item.viewOffset / 1000),
              durationSec: Math.round(item.duration / 1000),
              watchedAt: item.lastViewedAt,
              playCount: item.viewCount,
              dryRun,
            });
            if (ev.action === 'imported' || ev.action === 'would_import') {
              stats.imported_count += 1;
              stats.progressUpdated += 1;
            } else if (ev.action === 'updated' || ev.action === 'would_update') {
              stats.updated_count += 1;
              stats.progressUpdated += 1;
            } else {
              stats.duplicates_prevented += 1;
            }
            if (dryRun && stats.previews.length < 40) stats.previews.push(ev);
          }
        } else {
          const episodes = await fetchPlexShowEpisodes({
            url,
            token,
            ratingKey: item.ratingKey,
            allowInsecureTls,
          });

          // Index every real episode in media_availability (independent of watch state!)
          for (const ep of episodes) {
            seenExternalIds.add(ep.ratingKey);
            const t = ep.traits || audio;
            if (!t.accessible) stats.inaccessibleCount += 1;
            if (t.copyCount > 1) stats.duplicateMediaCount += 1;
            if (!dryRun) {
              const availRes = await upsertMediaAvailabilityRecord({
                userId,
                animeId: anime.id,
                provider: 'plex',
                instanceId: instance.id,
                serverId: machineId,
                libraryId: String(sectionId),
                externalItemId: ep.ratingKey,
                parentExternalId: item.ratingKey,
                mediaType: ep.seasonNumber === 0 ? 'special' : 'episode',
                seasonNumber: ep.seasonNumber,
                episodeNumber: ep.episodeNumber,
                title: ep.title,
                filePath: t.filePath || audio.filePath,
                fileSizeBytes: t.fileSizeBytes || 0,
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
          }

          const watchedOrInProgress = episodes.filter((ep) => ep.viewCount > 0 || ep.viewOffsetMs > 0);
          if (watchedOrInProgress.length > 0) {
            for (const ep of watchedOrInProgress) {
              const ev = await upsertCanonicalWatchEvent({
                userId,
                anime,
                provider: 'plex',
                serverId: machineId,
                libraryId: String(sectionId),
                externalItemId: ep.ratingKey,
                externalSeason: ep.seasonNumber,
                externalEpisode: ep.episodeNumber,
                episodeTitle: ep.title,
                completed: ep.viewCount > 0,
                playbackPositionSec: Math.round(ep.viewOffsetMs / 1000),
                durationSec: Math.round(ep.durationMs / 1000),
                watchedAt: ep.lastViewedAt,
                playCount: ep.viewCount,
                dryRun,
              });
              if (ev.action === 'imported' || ev.action === 'would_import') {
                stats.imported_count += 1;
                stats.progressUpdated += 1;
              } else if (ev.action === 'updated' || ev.action === 'would_update') {
                stats.updated_count += 1;
                stats.progressUpdated += 1;
              } else {
                stats.duplicates_prevented += 1;
              }
              if (dryRun && stats.previews.length < 40) stats.previews.push(ev);
            }
          } else if (item.viewedLeafCount > 0) {
            for (let epNum = 1; epNum <= item.viewedLeafCount; epNum += 1) {
              const ev = await upsertCanonicalWatchEvent({
                userId,
                anime,
                provider: 'plex',
                serverId: machineId,
                libraryId: String(sectionId),
                externalItemId: `${item.ratingKey}:ep:${epNum}`,
                externalSeason: anime.current_season || 1,
                externalEpisode: epNum,
                completed: true,
                watchedAt: item.lastViewedAt || anime.plex_last_synced_at || anime.updated_at,
                playCount: 1,
                dryRun,
              });
              if (ev.action === 'imported' || ev.action === 'would_import') {
                stats.imported_count += 1;
                stats.progressUpdated += 1;
              } else if (ev.action === 'updated' || ev.action === 'would_update') {
                stats.updated_count += 1;
                stats.progressUpdated += 1;
              } else {
                stats.duplicates_prevented += 1;
              }
              if (dryRun && stats.previews.length < 40) stats.previews.push(ev);
            }
          }
        }

        if (dryRun) continue;

        const reconciled = await reconcileAnimeProgressFromHistory(userId, anime.id);
        const nextWatched = reconciled?.episodes_watched ?? anime.episodes_watched;
        const nextStatus = reconciled?.watch_status ?? anime.watch_status;

        if (nextWatched > item.viewedLeafCount && nextStatus !== 'dropped') {
          await scrobblePlexProgress({ ...anime, plex_rating_key: item.ratingKey }, nextWatched, instance);
        }

        const existingSources = Array.isArray(anime.dub_sources) ? anime.dub_sources : [];
        const sources = new Set(existingSources.filter((s) => s !== 'plex_audio'));
        let nextDubStatus = anime.dub_status;
        let nextConfidence = anime.dub_confidence || 'UNKNOWN';
        if (audio.hasEnglish !== null) {
          sources.add('plex_audio');
          nextConfidence = 'CONFIRMED';
          if (!anime.dub_override) {
            nextDubStatus = audio.hasEnglish ? 'available' : 'sub_only';
          }
        }

        const wasRequested = anime.arr_status === 'REQUESTED' || anime.arr_status === 'DOWNLOADING';
        const nextArrStatus = wasRequested || !anime.plex_available ? 'AVAILABLE' : anime.arr_status;
        if (wasRequested && !anime.plex_available) {
          stats.newlyAvailable += 1;
          sendNotification({
            eventType: 'plex_available',
            title: `Now on Plex: ${anime.title}`,
            body: audio.hasEnglish
              ? `${anime.title} just landed in your Plex library with verified English audio!`
              : `${anime.title} is now available in your Plex library.`,
            imageUrl: anime.poster_url || '',
          }).catch(() => {});
          await logMediaActivity({
            userId,
            eventType: 'media_indexed',
            provider: 'plex',
            instanceId: instance.id,
            animeId: anime.id,
            title: `Indexed on Plex: ${anime.title}`,
            detail: `${audio.resolution || 'Media'} · ${audio.videoCodec || 'Video'} · ${audio.audioLanguages.join('/') || 'Audio'}`,
          });
        }

        await db.run(
          `UPDATE anime SET
            plex_rating_key = COALESCE(plex_rating_key, @plex_rating_key),
            plex_machine_id = COALESCE(plex_machine_id, @plex_machine_id),
            plex_available = 1,
            plex_watched_count = CASE WHEN @plex_watched_count > plex_watched_count THEN @plex_watched_count ELSE plex_watched_count END,
            plex_total_episodes = COALESCE(@plex_total_episodes, plex_total_episodes),
            plex_has_en_audio = COALESCE(@plex_has_en_audio, plex_has_en_audio),
            plex_audio_languages = CASE WHEN @plex_audio_languages != '[]' THEN @plex_audio_languages ELSE plex_audio_languages END,
            plex_last_synced_at = datetime('now'),
            dub_status = @dub_status,
            dub_confidence = @dub_confidence,
            dub_sources = @dub_sources,
            arr_status = @arr_status,
            tvdb_id = COALESCE(tvdb_id, @tvdb_id),
            updated_at = datetime('now')
          WHERE id = @id`,
          {
            id: anime.id,
            plex_rating_key: item.ratingKey,
            plex_machine_id: machineId,
            plex_watched_count: item.viewedLeafCount,
            plex_total_episodes: item.leafCount || null,
            plex_has_en_audio: audio.hasEnglish === null ? null : audio.hasEnglish ? 1 : 0,
            plex_audio_languages: JSON.stringify(audio.languages),
            dub_status: nextDubStatus,
            dub_confidence: nextConfidence,
            dub_sources: JSON.stringify([...sources]),
            arr_status: nextArrStatus,
            tvdb_id: item.guids.tvdb ? Number(item.guids.tvdb) : null,
          }
        );
      } catch (itemErr) {
        stats.failed_count += 1;
        stats.errors.push({
          title: item.title,
          ratingKey: item.ratingKey,
          instance: instance.name,
          error: redactSecrets(itemErr.message),
        });
      }
    }

    if (!dryRun) {
      const removed = await markRemovedMediaForServer({
        userId,
        provider: 'plex',
        serverId: machineId,
        libraryId: String(sectionId),
        seenExternalIds,
      });
      stats.removedCount += removed;
      await upsertSyncCursor(userId, 'plex', instance.id, String(sectionId), {
        cursorValue: maxUpdatedAt ? String(maxUpdatedAt) : new Date().toISOString(),
        isFullReconcile: true,
        itemsSeen: plexItems.length,
        itemsAdded: stats.newlyIndexedItems,
        itemsRemoved: removed,
        latencyMs,
      });
    }
  }

  if (!dryRun && instance.id > 0) {
    await recordInstanceHealth(instance.id, {
      status: stats.failed_count > 0 ? 'partial' : 'ok',
      version: serverVersion,
      latencyMs,
      error: stats.errors[0]?.error || null,
    });
  }

  return { machineId, serverVersion, latencyMs, matchedIds, stats };
}

async function runPlexSyncForUser(userId, { triggerType = 'manual', dryRun = false, instanceId = null } = {}) {
  const instances = await resolveInstancesForService('plex', { instanceId });
  if (instances.length === 0) {
    throw new Error('Plex is not configured yet (URL, Token, and Library Section required).');
  }

  const userLink = await getUserMediaServerLink(userId, 'plex');
  if (userLink && !userLink.enabled && triggerType === 'scheduled') {
    return { ok: true, skipped: true, summary: 'Plex sync disabled for this user.' };
  }

  const runId = dryRun
    ? null
    : await createSyncRun({
        userId,
        provider: 'plex',
        serverId: instances[0]?.config?.machineId || 'plex-multi',
        triggerType,
      });

  const combined = {
    totalPlexItems: 0,
    matchedCount: 0,
    progressUpdated: 0,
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
    let primaryMachineId = instances[0]?.config?.machineId || '';

    for (const inst of instances) {
      try {
        const res = await syncSinglePlexInstance(userId, inst, animeList, { triggerType, dryRun });
        anyInstanceSucceeded = true;
        if (!primaryMachineId) primaryMachineId = res.machineId;
        for (const id of res.matchedIds) allMatchedIds.add(id);

        combined.totalPlexItems += res.stats.totalPlexItems;
        combined.matchedCount += res.stats.matchedCount;
        combined.progressUpdated += res.stats.progressUpdated;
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
          machineId: res.machineId,
          ok: true,
          latencyMs: res.latencyMs,
          matchedCount: res.stats.matchedCount,
          totalItems: res.stats.totalPlexItems,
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

    // Only clear plex_available when syncing across all instances and no instance errored
    if (!dryRun && instanceId === null && combined.instancesSynced.every((i) => i.ok)) {
      for (const a of animeList) {
        if (a.plex_available && !allMatchedIds.has(a.id)) {
          await db.run(
            `UPDATE anime SET plex_available = 0, updated_at = datetime('now') WHERE id = ?`,
            a.id
          );
        }
      }
    }

    const summary = `${dryRun ? '[Dry Run] ' : ''}Matched ${combined.matchedCount}/${combined.totalPlexItems} Plex items across ${combined.instancesSynced.length} server(s) · ${combined.imported_count} imported · ${combined.updated_count} updated · ${combined.duplicates_prevented} duplicates prevented · ${combined.enAudioVerified} EN audio verified${combined.newlyAvailable ? ` · ${combined.newlyAvailable} newly available` : ''}`;
    const finalStatus = combined.failed_count > 0 ? 'partial' : 'ok';

    if (!dryRun) {
      await finishSyncRun(runId, { ...combined, status: finalStatus, summary });
      await upsertUserMediaServerLink(userId, 'plex', {
        server_id: primaryMachineId,
        last_synced_at: new Date().toISOString(),
        last_status: finalStatus,
        last_stats: {
          ...combined,
          totalItems: combined.totalPlexItems,
        },
        last_error: combined.errors[0]?.error || null,
      });
      await addSyncLog('plex', finalStatus === 'ok' ? 'ok' : 'error', summary);
      await logMediaActivity({
        userId,
        eventType: finalStatus === 'ok' ? 'watch_history_synced' : 'sync_failed',
        provider: 'plex',
        title: `Plex Sync (${triggerType})`,
        detail: summary,
        severity: finalStatus === 'ok' ? 'info' : 'warning',
      });
    }

    return {
      ok: true,
      dryRun,
      runId,
      unmatchedCount: Math.max(0, combined.totalPlexItems - combined.matchedCount),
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
      await upsertUserMediaServerLink(userId, 'plex', {
        last_status: 'error',
        last_error: cleanErr,
      }).catch(() => {});
      await addSyncLog('plex', 'error', cleanErr);
      await logMediaActivity({
        userId,
        eventType: 'sync_failed',
        provider: 'plex',
        title: 'Plex Sync Failed',
        detail: cleanErr,
        severity: 'error',
      });
    }
    throw err;
  }
}

/**
 * Strictly idempotent Plex webhook processor (`media.scrobble`, `media.play`, `media.pause`, `media.resume`, `media.stop`).
 */
export async function handlePlexWebhook(payload, userId) {
  const event = String(payload?.event || '');
  if (!['media.scrobble', 'media.play', 'media.pause', 'media.resume', 'media.stop'].includes(event)) {
    return { ok: true, ignored: true, event };
  }

  const meta = payload?.Metadata;
  if (!meta) return { ok: true, ignored: true, reason: 'Missing Metadata' };

  const serverId = String(payload?.Server?.uuid || 'plex-webhook');
  const libraryId = String(meta.librarySectionID || '');
  const animeList = await getAllAnimeForUser(userId);
  const showTitle = meta.type === 'episode' ? meta.grandparentTitle || meta.title : meta.title;
  const ratingKey = String(meta.grandparentRatingKey || meta.ratingKey || '');

  const anime =
    animeList.find((a) => ratingKey && a.plex_rating_key === ratingKey) ||
    animeList.find(
      (a) =>
        normalizeTitle(a.title) === normalizeTitle(showTitle) ||
        (a.alt_titles || []).some((t) => normalizeTitle(t) === normalizeTitle(showTitle))
    );

  if (!anime) {
    return { ok: true, matched: false, title: showTitle };
  }

  const seasonNumber = meta.type === 'episode' ? Number(meta.parentIndex ?? 1) : 1;
  const episodeNumber = meta.type === 'episode' ? Number(meta.index ?? 1) : 1;
  const completed = event === 'media.scrobble' || Number(meta.viewCount || 0) > 0;
  const posSec = Math.round(Number(meta.viewOffset || 0) / 1000);
  const durSec = Math.round(Number(meta.duration || 0) / 1000);

  const ev = await upsertCanonicalWatchEvent({
    userId,
    anime,
    provider: 'plex',
    serverId,
    libraryId,
    externalItemId: String(meta.ratingKey || ''),
    externalSeason: seasonNumber,
    externalEpisode: episodeNumber,
    episodeTitle: meta.title || '',
    completed,
    playbackPositionSec: posSec,
    durationSec: durSec,
    watchedAt: meta.lastViewedAt ? new Date(Number(meta.lastViewedAt) * 1000).toISOString() : new Date().toISOString(),
    playCount: Number(meta.viewCount || (completed ? 1 : 0)),
  });

  if (ev.action !== 'stale_ignored') {
    await reconcileAnimeProgressFromHistory(userId, anime.id);
    if (completed) {
      await logMediaActivity({
        userId,
        eventType: 'playback_completed',
        provider: 'plex',
        animeId: anime.id,
        title: `Completed on Plex: ${anime.title}`,
        detail: `S${seasonNumber}E${episodeNumber}${meta.title ? ` — ${meta.title}` : ''}`,
      });
    }
  }
  return { ok: true, matched: true, animeId: anime.id, event, ...ev };
}

export async function getUnimportedPlexItems(userId, { instanceId = null } = {}) {
  const instances = await resolveInstancesForService('plex', { instanceId });
  const inst = instances[0];
  const sectionId = inst?.config?.sectionId;
  if (!inst || !sectionId) {
    throw new Error('Plex is not configured.');
  }

  const plexItems = await fetchPlexLibraryItems({
    url: inst.url,
    token: inst.secret,
    sectionId,
    allowInsecureTls: inst.allow_insecure_tls,
  });
  const animeList = await getAllAnimeForUser(userId);
  const unimported = [];
  for (const item of plexItems) {
    if (!matchPlexItemToAnime(item, animeList)) {
      unimported.push({
        ratingKey: item.ratingKey,
        type: item.type,
        title: item.title,
        year: item.year,
        episodes: item.leafCount,
        watched: item.viewedLeafCount,
      });
    }
  }
  return unimported;
}

export async function importPlexItems(userId, ratingKeys, { instanceId = null } = {}) {
  const instances = await resolveInstancesForService('plex', { instanceId });
  const inst = instances[0];
  const sectionId = inst?.config?.sectionId;
  if (!inst || !sectionId) throw new Error('Plex is not configured.');

  const url = inst.url;
  const token = inst.secret;
  const allowInsecureTls = inst.allow_insecure_tls;

  const idResp = await plexFetchJson(url, token, '/identity', { allowInsecureTls }).catch(() => null);
  const machineId = inst.config?.machineId || idResp?.MediaContainer?.machineIdentifier || '';
  const plexItems = await fetchPlexLibraryItems({ url, token, sectionId, allowInsecureTls });
  const keySet = new Set((ratingKeys || []).map(String));
  const selected = plexItems.filter((p) => keySet.has(p.ratingKey));

  let imported = 0;
  for (const item of selected) {
    const existing = await db.get(
      'SELECT id FROM anime WHERE user_id = ? AND (plex_rating_key = ? OR LOWER(title) = LOWER(?))',
      userId,
      item.ratingKey,
      item.title
    );
    if (existing) continue;

    const audio = await inspectPlexAudioStreams({
      url,
      token,
      ratingKey: item.ratingKey,
      type: item.type,
      allowInsecureTls,
    });
    const meta = await fetchExternalAnimeDetailsByTitle(item.title, item.year).catch(() => null);
    if (meta?.anilist_id) {
      const dupAni = await db.get(
        'SELECT id FROM anime WHERE user_id = ? AND anilist_id = ?',
        userId,
        meta.anilist_id
      );
      if (dupAni) continue;
    }

    const watchStatus =
      item.leafCount > 0 && item.viewedLeafCount >= item.leafCount
        ? 'completed'
        : item.viewedLeafCount > 0
        ? 'watching'
        : 'wishlist';

    const dubStatus =
      audio.hasEnglish === true
        ? 'available'
        : audio.hasEnglish === false
        ? 'sub_only'
        : meta?.dub_status || 'unknown';
    const dubConfidence =
      audio.hasEnglish !== null ? 'CONFIRMED' : meta?.dub_status === 'available' ? 'LIKELY' : 'UNKNOWN';
    const dubSources = audio.hasEnglish !== null ? ['plex_audio'] : meta?.dub_status ? ['anilist_va'] : [];

    const animeId = await db.insertReturningId(
      `INSERT INTO anime (
        user_id, title, alt_titles, format, watch_status, airing_status, release_year,
        episodes_watched, episodes_total, genres, tags, synopsis, poster_url, banner_url,
        dub_status, dub_confidence, dub_sources, anilist_id, mal_id, tvdb_id, imdb_id, tmdb_id,
        anilist_score, mal_score, external_links, is_enriched,
        plex_rating_key, plex_machine_id, plex_available, plex_watched_count,
        plex_total_episodes, plex_has_en_audio, plex_audio_languages, plex_last_synced_at,
        date_added
      ) VALUES (
        @user_id, @title, @alt_titles, @format, @watch_status, @airing_status, @release_year,
        @episodes_watched, @episodes_total, @genres, @tags, @synopsis, @poster_url, @banner_url,
        @dub_status, @dub_confidence, @dub_sources, @anilist_id, @mal_id, @tvdb_id, @imdb_id, @tmdb_id,
        @anilist_score, @mal_score, @external_links, @is_enriched,
        @plex_rating_key, @plex_machine_id, 1, @plex_watched_count,
        @plex_total_episodes, @plex_has_en_audio, @plex_audio_languages, datetime('now'),
        datetime('now')
      )`,
      {
        user_id: userId,
        title: meta?.title || item.title,
        alt_titles: JSON.stringify(meta?.alt_titles || []),
        format: meta?.format || (item.type === 'movie' ? 'MOVIE' : 'TV'),
        watch_status: watchStatus,
        airing_status: meta?.airing_status || 'FINISHED',
        release_year: meta?.release_year || item.year,
        episodes_watched: item.viewedLeafCount,
        episodes_total: meta?.episodes_total || item.leafCount || null,
        genres: JSON.stringify(meta?.genres || []),
        tags: JSON.stringify(meta?.tags || []),
        synopsis: meta?.synopsis || '',
        poster_url: meta?.poster_url || null,
        banner_url: meta?.banner_url || null,
        dub_status: dubStatus,
        dub_confidence: dubConfidence,
        dub_sources: JSON.stringify(dubSources),
        anilist_id: meta?.anilist_id || null,
        mal_id: meta?.mal_id || null,
        tvdb_id: item.guids.tvdb ? Number(item.guids.tvdb) : null,
        imdb_id: item.guids.imdb || null,
        tmdb_id: item.guids.tmdb || null,
        anilist_score: meta?.anilist_score || null,
        mal_score: meta?.mal_score || null,
        external_links: JSON.stringify(meta?.external_links || {}),
        is_enriched: meta ? 1 : 0,
        plex_rating_key: item.ratingKey,
        plex_machine_id: machineId,
        plex_watched_count: item.viewedLeafCount,
        plex_total_episodes: item.leafCount || null,
        plex_has_en_audio: audio.hasEnglish === null ? null : audio.hasEnglish ? 1 : 0,
        plex_audio_languages: JSON.stringify(audio.languages),
      }
    );

    const insertedAnime = await db.get('SELECT * FROM anime WHERE id = ?', animeId);
    if (item.viewedLeafCount > 0 && insertedAnime) {
      for (let ep = 1; ep <= item.viewedLeafCount; ep += 1) {
        await upsertCanonicalWatchEvent({
          userId,
          anime: insertedAnime,
          provider: 'plex',
          serverId: machineId,
          libraryId: String(sectionId),
          externalItemId: `${item.ratingKey}:ep:${ep}`,
          externalSeason: 1,
          externalEpisode: ep,
          completed: true,
        });
      }
    }
    await logMediaActivity({
      userId,
      eventType: 'anime_added',
      provider: 'plex',
      instanceId: inst.id,
      animeId,
      title: `Imported from Plex: ${meta?.title || item.title}`,
      detail: `${item.leafCount || 0} episode(s)`,
    });
    imported += 1;
  }

  await addSyncLog('plex', 'ok', `Imported ${imported} anime from Plex library`);
  return { ok: true, imported };
}

export function buildPlexDeepLink(anime, settings) {
  if (!anime?.plex_rating_key) return null;
  const machineId = anime.plex_machine_id || settings?.plex_machine_id || '';
  const key = encodeURIComponent(`/library/metadata/${anime.plex_rating_key}`);
  const base = normalizeBaseUrl(
    settings?.plex_client_base_url || settings?.plex_url || 'https://app.plex.tv/desktop'
  );
  const webBase = base.includes('app.plex.tv') ? base : `${base}/web/index.html`;
  return {
    webUrl: machineId ? `${webBase}#!/server/${machineId}/details?key=${key}` : `${webBase}`,
    appUrl: machineId ? `plex://preplay/?metadataKey=${key}&server=${machineId}` : null,
  };
}
