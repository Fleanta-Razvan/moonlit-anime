import db, {
  getAllAnimeForUser,
  getIntegrationSettings,
  addSyncLog,
  syncWatchedEpisodesProgress,
} from '../db.js';
import { fetchExternalAnimeDetailsByTitle } from '../anilist.js';
import { sendNotification } from './notifications.js';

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
    type: d.type, // 'show' | 'movie'
  }));

  return { ok: true, machineId, serverVersion, sections };
}

function extractGuids(item) {
  const guids = { imdb: null, tmdb: null, tvdb: null };
  const list = Array.isArray(item.Guid) ? item.Guid : [];
  for (const g of list) {
    const id = String(g?.id || '');
    if (id.startsWith('imdb://')) guids.imdb = id.replace('imdb://', '');
    else if (id.startsWith('tmdb://')) guids.tmdb = id.replace('tmdb://', '');
    else if (id.startsWith('tvdb://')) guids.tvdb = id.replace('tvdb://', '');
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
    type: item.type, // 'show' or 'movie'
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
    thumb: item.thumb || null,
    guids: extractGuids(item),
  }));
}

/**
 * Inspects actual media audio streams (streamType === 2) on Plex to verify English audio.
 */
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
        const epDetail = await plexFetchJson(url, token, `/library/metadata/${encodeURIComponent(firstEp.ratingKey)}`);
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
          if (Number(s.streamType) !== 2) continue; // audio only
          const code = String(s.languageCode || s.languageTag || '').toLowerCase();
          const lang = String(s.language || s.displayTitle || '').toLowerCase();
          if (code) langs.add(code);
          else if (lang) langs.add(lang);
          if (
            code === 'eng' ||
            code === 'en' ||
            lang.includes('english') ||
            /\beng\b/.test(lang)
          ) {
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

/**
 * Scrobbles episodes 1..targetCount on Plex when Moonlit progress advances.
 */
export async function scrobblePlexProgress(anime, targetEpisodes) {
  const settings = getIntegrationSettings();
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
      (ep) => Number(ep.parentIndex ?? 1) > 0 // skip Specials (Season 0)
    );
    let scrobbled = 0;
    for (let i = 0; i < Math.min(targetEpisodes, episodes.length); i++) {
      const ep = episodes[i];
      if (!ep.viewCount || Number(ep.viewCount) === 0) {
        await fetch(
          `${cleanUrl}/:/scrobble?key=${encodeURIComponent(ep.ratingKey)}&identifier=com.plexapp.plugins.library`,
          {
            headers: { 'X-Plex-Token': token },
            signal: AbortSignal.timeout(8000),
          }
        ).catch(() => {});
        scrobbled++;
      }
    }
    return { ok: true, scrobbled };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

function matchPlexItemToAnime(plexItem, animeList) {
  // 1. Existing plex_rating_key
  const byKey = animeList.find((a) => a.plex_rating_key === plexItem.ratingKey);
  if (byKey) return byKey;

  // 2. IMDB / TMDB GUID
  if (plexItem.guids.imdb) {
    const byImdb = animeList.find((a) => a.imdb_id && a.imdb_id === plexItem.guids.imdb);
    if (byImdb) return byImdb;
  }
  if (plexItem.guids.tmdb) {
    const byTmdb = animeList.find((a) => a.tmdb_id && String(a.tmdb_id) === String(plexItem.guids.tmdb));
    if (byTmdb) return byTmdb;
  }

  // 3. Normalized title + optional year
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

export async function syncPlexForUser(userId) {
  if (activePlexSyncs.has(userId)) {
    return activePlexSyncs.get(userId);
  }
  const run = runPlexSyncForUser(userId).finally(() => {
    activePlexSyncs.delete(userId);
  });
  activePlexSyncs.set(userId, run);
  return run;
}

async function runPlexSyncForUser(userId) {
  const settings = getIntegrationSettings();
  const url = normalizeBaseUrl(settings.plex_url);
  const token = cleanPlexToken(settings.plex_token);
  const sectionId = settings.plex_library_section_id;
  if (!url || !token || !sectionId) {
    throw new Error('Plex is not configured yet (URL, Token, and Library Section required).');
  }

  try {
    let machineId = settings.plex_machine_id || '';
    if (!machineId) {
      const idResp = await plexFetchJson(url, token, '/identity');
      machineId = idResp?.MediaContainer?.machineIdentifier || '';
    }

    const plexItems = await fetchPlexLibraryItems({ url, token, sectionId });
    const animeList = getAllAnimeForUser(userId);
    const matchedIds = new Set();

    let matchedCount = 0;
    let progressUpdated = 0;
    let enAudioVerified = 0;
    let newlyAvailable = 0;

    for (const item of plexItems) {
      const anime = matchPlexItemToAnime(item, animeList);
      if (!anime) continue;
      matchedIds.add(anime.id);
      matchedCount++;

      // Inspect local audio tracks (English dub verification)
      const audio = await inspectPlexAudioStreams({
        url,
        token,
        ratingKey: item.ratingKey,
        type: item.type,
      });
      if (audio.hasEnglish === true) enAudioVerified++;

      // Two-way progress: furthest episode wins; never overwrite DROPPED
      let nextWatched = anime.episodes_watched || 0;
      let nextStatus = anime.watch_status;
      if (item.viewedLeafCount > nextWatched) {
        nextWatched = item.viewedLeafCount;
        progressUpdated++;
        if (nextStatus !== 'dropped') {
          const total = anime.episodes_total || item.leafCount || 0;
          if (total > 0 && nextWatched >= total) {
            nextStatus = 'completed';
          } else if (nextWatched > 0 && nextStatus === 'wishlist') {
            nextStatus = 'watching';
          }
        }
      } else if (nextWatched > item.viewedLeafCount && nextStatus !== 'dropped') {
        // Push Moonlit's further progress to Plex
        await scrobblePlexProgress({ ...anime, plex_rating_key: item.ratingKey }, nextWatched);
      }

      // Compute dub_sources & dub_confidence (NEVER overwrite manual dub_override)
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

      // Detect newly available requested show
      const wasRequested = anime.arr_status === 'REQUESTED' || anime.arr_status === 'DOWNLOADING';
      const nextArrStatus = wasRequested || !anime.plex_available ? 'AVAILABLE' : anime.arr_status;
      if (wasRequested && !anime.plex_available) {
        newlyAvailable++;
        sendNotification({
          eventType: 'plex_available',
          title: `Now on Plex: ${anime.title}`,
          body: audio.hasEnglish
            ? `${anime.title} just landed in your Plex library with verified English audio!`
            : `${anime.title} is now available in your Plex library.`,
          imageUrl: anime.poster_url || '',
        }).catch(() => {});
      }

      db.prepare(`
        UPDATE anime SET
          plex_rating_key = @plex_rating_key,
          plex_machine_id = @plex_machine_id,
          plex_available = 1,
          plex_watched_count = @plex_watched_count,
          plex_total_episodes = @plex_total_episodes,
          plex_has_en_audio = @plex_has_en_audio,
          plex_audio_languages = @plex_audio_languages,
          plex_last_synced_at = datetime('now'),
          -- Anything changed while we were waiting on Plex wins over our older copy
          episodes_watched = CASE WHEN episodes_watched IS @prev_watched THEN @episodes_watched ELSE episodes_watched END,
          watch_status = CASE WHEN watch_status IS @prev_status THEN @watch_status ELSE watch_status END,
          dub_status = CASE WHEN COALESCE(dub_override, '') = '' THEN @dub_status ELSE dub_status END,
          dub_confidence = @dub_confidence,
          dub_sources = @dub_sources,
          arr_status = @arr_status,
          updated_at = datetime('now')
        WHERE id = @id
      `).run({
        id: anime.id,
        plex_rating_key: item.ratingKey,
        plex_machine_id: machineId,
        plex_watched_count: item.viewedLeafCount,
        plex_total_episodes: item.leafCount || null,
        plex_has_en_audio: audio.hasEnglish === null ? null : audio.hasEnglish ? 1 : 0,
        plex_audio_languages: JSON.stringify(audio.languages),
        episodes_watched: nextWatched,
        prev_watched: anime.episodes_watched ?? null,
        prev_status: anime.watch_status ?? null,
        watch_status: nextStatus,
        dub_status: nextDubStatus,
        dub_confidence: nextConfidence,
        dub_sources: JSON.stringify([...sources]),
        arr_status: nextArrStatus,
      });

      // Keep episodes_progress rows in sync with Plex watched count (preserving any user 1-10 ratings)
      if (nextWatched > 0) {
        syncWatchedEpisodesProgress(anime.id, anime.current_season || 1, nextWatched);
      }
    }

    // Mark unmatched previously-available shows as no longer on Plex
    for (const a of animeList) {
      if (a.plex_available && !matchedIds.has(a.id)) {
        db.prepare(`UPDATE anime SET plex_available = 0, updated_at = datetime('now') WHERE id = ?`).run(a.id);
      }
    }

    const summary = `Matched ${matchedCount}/${plexItems.length} Plex items · ${progressUpdated} progress synced · ${enAudioVerified} EN audio verified${newlyAvailable ? ` · ${newlyAvailable} newly available` : ''}`;
    addSyncLog('plex', 'ok', summary);
    return {
      ok: true,
      totalPlexItems: plexItems.length,
      matchedCount,
      unmatchedCount: plexItems.length - matchedCount,
      progressUpdated,
      enAudioVerified,
      newlyAvailable,
      summary,
    };
  } catch (err) {
    addSyncLog('plex', 'error', err.message);
    throw err;
  }
}

export async function getUnimportedPlexItems(userId) {
  const settings = getIntegrationSettings();
  const url = normalizeBaseUrl(settings.plex_url);
  const token = settings.plex_token;
  const sectionId = settings.plex_library_section_id;
  if (!url || !token || !sectionId) {
    throw new Error('Plex is not configured.');
  }

  const plexItems = await fetchPlexLibraryItems({ url, token, sectionId });
  const animeList = getAllAnimeForUser(userId);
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
  const settings = getIntegrationSettings();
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
    const existing = db
      .prepare('SELECT id FROM anime WHERE user_id = ? AND (plex_rating_key = ? OR lower(title) = lower(?))')
      .get(userId, item.ratingKey, item.title);
    if (existing) continue;

    const audio = await inspectPlexAudioStreams({
      url,
      token,
      ratingKey: item.ratingKey,
      type: item.type,
    });
    const meta = await fetchExternalAnimeDetailsByTitle(item.title, item.year).catch(() => null);
    if (meta?.anilist_id) {
      const dupAni = db
        .prepare('SELECT id FROM anime WHERE user_id = ? AND anilist_id = ?')
        .get(userId, meta.anilist_id);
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
    const dubConfidence = audio.hasEnglish !== null ? 'CONFIRMED' : meta?.dub_status === 'available' ? 'LIKELY' : 'UNKNOWN';
    const dubSources = audio.hasEnglish !== null ? ['plex_audio'] : meta?.dub_status ? ['anilist_va'] : [];

    const ins = db.prepare(`
      INSERT INTO anime (
        user_id, title, alt_titles, format, watch_status, airing_status, release_year,
        episodes_watched, episodes_total, genres, tags, synopsis, poster_url, banner_url,
        dub_status, dub_confidence, dub_sources, anilist_id, mal_id, imdb_id, tmdb_id,
        anilist_score, mal_score, external_links, is_enriched,
        plex_rating_key, plex_machine_id, plex_available, plex_watched_count,
        plex_total_episodes, plex_has_en_audio, plex_audio_languages, plex_last_synced_at,
        date_added
      ) VALUES (
        @user_id, @title, @alt_titles, @format, @watch_status, @airing_status, @release_year,
        @episodes_watched, @episodes_total, @genres, @tags, @synopsis, @poster_url, @banner_url,
        @dub_status, @dub_confidence, @dub_sources, @anilist_id, @mal_id, @imdb_id, @tmdb_id,
        @anilist_score, @mal_score, @external_links, @is_enriched,
        @plex_rating_key, @plex_machine_id, 1, @plex_watched_count,
        @plex_total_episodes, @plex_has_en_audio, @plex_audio_languages, datetime('now'),
        datetime('now')
      )
    `).run({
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
    });
    if (item.viewedLeafCount > 0) {
      syncWatchedEpisodesProgress(Number(ins.lastInsertRowid), 1, item.viewedLeafCount);
    }
    imported++;
  }

  addSyncLog('plex', 'ok', `Imported ${imported} anime from Plex library`);
  return { ok: true, imported };
}

export function buildPlexDeepLink(anime, settings) {
  if (!anime?.plex_rating_key) return null;
  const machineId = anime.plex_machine_id || settings?.plex_machine_id || '';
  const key = encodeURIComponent(`/library/metadata/${anime.plex_rating_key}`);
  const base = normalizeBaseUrl(settings?.plex_client_base_url || settings?.plex_url || 'https://app.plex.tv/desktop');
  const webBase = base.includes('app.plex.tv') ? base : `${base}/web/index.html`;
  return {
    webUrl: machineId ? `${webBase}#!/server/${machineId}/details?key=${key}` : `${webBase}`,
    appUrl: machineId ? `plex://preplay/?metadataKey=${key}&server=${machineId}` : null,
  };
}
