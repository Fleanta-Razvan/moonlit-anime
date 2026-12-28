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

const activePlexSyncs = new Map();

function normalizeBaseUrl(url) {
  return String(url || '').trim().replace(/\/+$/, '');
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

async function plexFetchJson(baseUrl, token, endpoint, timeoutMs = 10000) {
  const url = `${normalizeBaseUrl(baseUrl)}${endpoint}`;
  const cleanTok = cleanPlexToken(token);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      headers: {
        Accept: 'application/json',
        'X-Plex-Token': cleanTok,
        'X-Plex-Product': 'Moonlit Anime',
        'X-Plex-Client-Identifier': 'moonlit-anime-homelab',
      },
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`Plex HTTP ${res.status}`);
    }
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

export async function testPlexConnection({ url, token }) {
  const cleanUrl = normalizeBaseUrl(url);
  if (!cleanUrl || !token) throw new Error('Plex URL and X-Plex-Token are required.');

  const identity = await plexFetchJson(cleanUrl, token, '/identity');
  const machineId = identity?.MediaContainer?.machineIdentifier || '';
  const serverVersion = identity?.MediaContainer?.version || '';

  const sectionsData = await plexFetchJson(cleanUrl, token, '/library/sections');
  const sections = (sectionsData?.MediaContainer?.Directory || []).map((d) => ({
    id: String(d.key),
    title: d.title,
    type: d.type,
  }));

  return { ok: true, machineId, serverVersion, sections };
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

export async function fetchPlexLibraryItems({ url, token, sectionId }) {
  const data = await plexFetchJson(
    url,
    token,
    `/library/sections/${encodeURIComponent(sectionId)}/all?includeGuids=1`,
    15000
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
    thumb: item.thumb || null,
    guids: extractGuids(item),
  }));
}

async function fetchPlexShowEpisodes({ url, token, ratingKey }) {
  try {
    const data = await plexFetchJson(
      url,
      token,
      `/library/metadata/${encodeURIComponent(ratingKey)}/allLeaves`,
      15000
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
    }));
  } catch {
    return [];
  }
}

export async function inspectPlexAudioStreams({ url, token, ratingKey, type }) {
  try {
    let mediaNode = null;
    if (type === 'movie') {
      const d = await plexFetchJson(url, token, `/library/metadata/${encodeURIComponent(ratingKey)}`);
      mediaNode = d?.MediaContainer?.Metadata?.[0];
    } else {
      const d = await plexFetchJson(
        url,
        token,
        `/library/metadata/${encodeURIComponent(ratingKey)}/allLeaves?X-Plex-Container-Start=0&X-Plex-Container-Size=2`
      );
      const firstEp = d?.MediaContainer?.Metadata?.[0];
      if (firstEp?.ratingKey) {
        const epDetail = await plexFetchJson(
          url,
          token,
          `/library/metadata/${encodeURIComponent(firstEp.ratingKey)}`
        );
        mediaNode = epDetail?.MediaContainer?.Metadata?.[0] || firstEp;
      }
    }

    const langs = new Set();
    let hasEnglish = false;
    const mediaList = Array.isArray(mediaNode?.Media) ? mediaNode.Media : [];
    for (const m of mediaList) {
      const parts = Array.isArray(m.Part) ? m.Part : [];
      for (const p of parts) {
        const streams = Array.isArray(p.Stream) ? p.Stream : [];
        for (const s of streams) {
          if (Number(s.streamType) !== 2) continue;
          const code = String(s.languageCode || s.languageTag || '').toLowerCase();
          const lang = String(s.language || s.displayTitle || '').toLowerCase();
          if (code) langs.add(code);
          else if (lang) langs.add(lang);
          if (code === 'eng' || code === 'en' || lang.includes('english') || /\beng\b/.test(lang)) {
            hasEnglish = true;
          }
        }
      }
    }

    if (langs.size === 0) return { hasEnglish: null, languages: [] };
    return { hasEnglish, languages: [...langs] };
  } catch {
    return { hasEnglish: null, languages: [] };
  }
}

export async function scrobblePlexProgress(anime, targetEpisodes) {
  const settings = await getIntegrationSettings();
  if (!settings.plex_url || !settings.plex_token || !anime.plex_rating_key) return { skipped: true };
  try {
    const cleanUrl = normalizeBaseUrl(settings.plex_url);
    const token = cleanPlexToken(settings.plex_token);
    if ((anime.format || '').toUpperCase() === 'MOVIE') {
      if (targetEpisodes >= 1) {
        await plexFetchJson(
          cleanUrl,
          token,
          `/:/scrobble?key=${encodeURIComponent(anime.plex_rating_key)}&identifier=com.plexapp.plugins.library`
        );
      }
      return { ok: true, scrobbled: 1 };
    }

    const leaves = await plexFetchJson(
      cleanUrl,
      token,
      `/library/metadata/${encodeURIComponent(anime.plex_rating_key)}/allLeaves`
    );
    const episodes = (leaves?.MediaContainer?.Metadata || []).filter(
      (ep) => Number(ep.parentIndex ?? 1) > 0
    );
    let scrobbled = 0;
    for (let i = 0; i < Math.min(targetEpisodes, episodes.length); i += 1) {
      const ep = episodes[i];
      if (!ep.viewCount || Number(ep.viewCount) === 0) {
        await fetch(
          `${cleanUrl}/:/scrobble?key=${encodeURIComponent(ep.ratingKey)}&identifier=com.plexapp.plugins.library`,
          {
            headers: { 'X-Plex-Token': token },
            signal: AbortSignal.timeout(8000),
          }
        ).catch(() => {});
        scrobbled += 1;
      }
    }
    return { ok: true, scrobbled };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

function matchPlexItemToAnime(plexItem, animeList) {
  const byKey = animeList.find((a) => a.plex_rating_key === plexItem.ratingKey);
  if (byKey) return byKey;

  if (plexItem.guids.tvdb) {
    const byTvdb = animeList.find((a) => a.tvdb_id && String(a.tvdb_id) === String(plexItem.guids.tvdb));
    if (byTvdb) return byTvdb;
  }
  if (plexItem.guids.imdb) {
    const byImdb = animeList.find((a) => a.imdb_id && a.imdb_id === plexItem.guids.imdb);
    if (byImdb) return byImdb;
  }
  if (plexItem.guids.tmdb) {
    const byTmdb = animeList.find((a) => a.tmdb_id && String(a.tmdb_id) === String(plexItem.guids.tmdb));
    if (byTmdb) return byTmdb;
  }

  const pTitles = [normalizeTitle(plexItem.title), normalizeTitle(plexItem.originalTitle)].filter(Boolean);
  for (const a of animeList) {
    const aTitles = [normalizeTitle(a.title), ...(a.alt_titles || []).map(normalizeTitle)].filter(Boolean);
    const hit = pTitles.some((pt) => aTitles.includes(pt));
    if (hit) {
      if (!plexItem.year || !a.release_year || Math.abs(plexItem.year - a.release_year) <= 1) {
        return a;
      }
    }
  }
  return null;
}

export async function syncPlexForUser(userId, { triggerType = 'manual', dryRun = false } = {}) {
  if (!dryRun && activePlexSyncs.has(userId)) {
    return activePlexSyncs.get(userId);
  }
  const run = runPlexSyncForUser(userId, { triggerType, dryRun }).finally(() => {
    if (!dryRun) activePlexSyncs.delete(userId);
  });
  if (!dryRun) activePlexSyncs.set(userId, run);
  return run;
}

async function runPlexSyncForUser(userId, { triggerType = 'manual', dryRun = false } = {}) {
  const settings = await getIntegrationSettings();
  const url = normalizeBaseUrl(settings.plex_url);
  const token = cleanPlexToken(settings.plex_token);
  const sectionId = settings.plex_library_section_id;
  if (!url || !token || !sectionId) {
    throw new Error('Plex is not configured yet (URL, Token, and Library Section required).');
  }

  const userLink = await getUserMediaServerLink(userId, 'plex');
  if (userLink && !userLink.enabled && triggerType === 'scheduled') {
    return { ok: true, skipped: true, summary: 'Plex sync disabled for this user.' };
  }

  let machineId = settings.plex_machine_id || '';
  const runId = dryRun ? null : await createSyncRun({ userId, provider: 'plex', serverId: machineId, triggerType });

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
    if (!machineId) {
      const idResp = await plexFetchJson(url, token, '/identity');
      machineId = idResp?.MediaContainer?.machineIdentifier || 'plex-default';
    }

    const plexItems = await fetchPlexLibraryItems({ url, token, sectionId });
    const animeList = await getAllAnimeForUser(userId);
    const matchedIds = new Set();

    let matchedCount = 0;
    let progressUpdated = 0;
    let enAudioVerified = 0;
    let newlyAvailable = 0;

    for (const item of plexItems) {
      const anime = matchPlexItemToAnime(item, animeList);
      if (!anime) {
        stats.skipped_count += 1;
        continue;
      }
      matchedIds.add(anime.id);
      matchedCount += 1;

      try {
        const audio = await inspectPlexAudioStreams({
          url,
          token,
          ratingKey: item.ratingKey,
          type: item.type,
        });
        if (audio.hasEnglish === true) enAudioVerified += 1;

        // Episode-level strictly idempotent watch-history sync
        if (item.type === 'movie') {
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
              progressUpdated += 1;
            } else if (ev.action === 'updated' || ev.action === 'would_update') {
              stats.updated_count += 1;
              progressUpdated += 1;
            } else {
              stats.duplicates_prevented += 1;
            }
            if (dryRun && stats.previews.length < 40) stats.previews.push(ev);
          }
        } else {
          const episodes = await fetchPlexShowEpisodes({ url, token, ratingKey: item.ratingKey });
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
                progressUpdated += 1;
              } else if (ev.action === 'updated' || ev.action === 'would_update') {
                stats.updated_count += 1;
                progressUpdated += 1;
              } else {
                stats.duplicates_prevented += 1;
              }
              if (dryRun && stats.previews.length < 40) stats.previews.push(ev);
            }
          } else if (item.viewedLeafCount > 0) {
            // Fallback when Plex leaf listing is empty/unavailable: synthesize 1..viewedLeafCount idempotently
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
                progressUpdated += 1;
              } else if (ev.action === 'updated' || ev.action === 'would_update') {
                stats.updated_count += 1;
                progressUpdated += 1;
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
          await scrobblePlexProgress({ ...anime, plex_rating_key: item.ratingKey }, nextWatched);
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
          newlyAvailable += 1;
          sendNotification({
            eventType: 'plex_available',
            title: `Now on Plex: ${anime.title}`,
            body: audio.hasEnglish
              ? `${anime.title} just landed in your Plex library with verified English audio!`
              : `${anime.title} is now available in your Plex library.`,
            imageUrl: anime.poster_url || '',
          }).catch(() => {});
        }

        await db.run(
          `UPDATE anime SET
            plex_rating_key = @plex_rating_key,
            plex_machine_id = @plex_machine_id,
            plex_available = 1,
            plex_watched_count = @plex_watched_count,
            plex_total_episodes = @plex_total_episodes,
            plex_has_en_audio = @plex_has_en_audio,
            plex_audio_languages = @plex_audio_languages,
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
        stats.errors.push({ title: item.title, ratingKey: item.ratingKey, error: itemErr.message });
      }
    }

    // Safely handle deleted/removed media on Plex without deleting watch history
    if (!dryRun) {
      for (const a of animeList) {
        if (a.plex_available && !matchedIds.has(a.id)) {
          await db.run(
            `UPDATE anime SET plex_available = 0, updated_at = datetime('now') WHERE id = ?`,
            a.id
          );
        }
      }
    }

    const summary = `${dryRun ? '[Dry Run] ' : ''}Matched ${matchedCount}/${plexItems.length} Plex items · ${stats.imported_count} imported · ${stats.updated_count} updated · ${stats.duplicates_prevented} duplicates prevented · ${enAudioVerified} EN audio verified${newlyAvailable ? ` · ${newlyAvailable} newly available` : ''}`;
    const finalStatus = stats.failed_count > 0 ? 'partial' : 'ok';

    if (!dryRun) {
      await finishSyncRun(runId, { ...stats, status: finalStatus, summary });
      await upsertUserMediaServerLink(userId, 'plex', {
        server_id: machineId,
        last_synced_at: new Date().toISOString(),
        last_status: finalStatus,
        last_stats: { ...stats, matchedCount, totalItems: plexItems.length, enAudioVerified, newlyAvailable },
        last_error: stats.errors[0]?.error || null,
      });
      await addSyncLog('plex', finalStatus === 'ok' ? 'ok' : 'error', summary);
    }

    return {
      ok: true,
      dryRun,
      runId,
      totalPlexItems: plexItems.length,
      matchedCount,
      unmatchedCount: plexItems.length - matchedCount,
      progressUpdated,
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
      await upsertUserMediaServerLink(userId, 'plex', {
        last_status: 'error',
        last_error: err.message,
      }).catch(() => {});
      await addSyncLog('plex', 'error', err.message);
    }
    throw err;
  }
}

/**
 * Strictly idempotent Plex webhook processor (`media.scrobble`, `media.play`, `media.pause`, `media.stop`).
 */
export async function handlePlexWebhook(payload, userId) {
  const event = String(payload?.event || '');
  if (!['media.scrobble', 'media.play', 'media.pause', 'media.stop'].includes(event)) {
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

  await reconcileAnimeProgressFromHistory(userId, anime.id);
  return { ok: true, matched: true, animeId: anime.id, event, ...ev };
}

export async function getUnimportedPlexItems(userId) {
  const settings = await getIntegrationSettings();
  const url = normalizeBaseUrl(settings.plex_url);
  const token = settings.plex_token;
  const sectionId = settings.plex_library_section_id;
  if (!url || !token || !sectionId) {
    throw new Error('Plex is not configured.');
  }

  const plexItems = await fetchPlexLibraryItems({ url, token, sectionId });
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

export async function importPlexItems(userId, ratingKeys) {
  const settings = await getIntegrationSettings();
  const url = normalizeBaseUrl(settings.plex_url);
  const token = settings.plex_token;
  const sectionId = settings.plex_library_section_id;
  if (!url || !token || !sectionId) throw new Error('Plex is not configured.');

  const idResp = await plexFetchJson(url, token, '/identity').catch(() => null);
  const machineId = settings.plex_machine_id || idResp?.MediaContainer?.machineIdentifier || '';
  const plexItems = await fetchPlexLibraryItems({ url, token, sectionId });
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
