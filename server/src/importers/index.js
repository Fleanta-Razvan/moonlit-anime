import zlib from 'zlib';
import { parse as parseCsv } from 'csv-parse/sync';
import { XMLParser } from 'fast-xml-parser';
import db, { getAllAnimeForUser, updateUserDealbreakers } from '../db.js';
import { saveUserTasteProfile } from '../ai/tasteProfile.js';
import { ensureStarterRatingTemplates, recomputeAnimeWeightedScore } from '../ratings/templates.js';
import { recomputeAnimeRewatchCount } from '../rewatches/sessions.js';
import { emitAppEvent } from '../events/bus.js';

function normalizeTitle(str) {
  return String(str || '')
    .toLowerCase()
    .replace(/[★☆♪♥!?,.:;'"()[\]{}\-–—]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function mapStatus(raw) {
  const s = String(raw || '').trim().toLowerCase();
  if (['completed', 'watched', 'finished'].includes(s)) return 'completed';
  if (['watching', 'current', 'repeating', 'rewatching', 'in progress', 'in_progress'].includes(s)) return 'watching';
  if (['dropped'].includes(s)) return 'dropped';
  if (['on-hold', 'on hold', 'on_hold', 'paused'].includes(s)) return 'on_hold';
  return 'wishlist';
}

function mapFormat(raw) {
  const s = String(raw || '').trim().toUpperCase();
  if (s === 'MOVIE' || s === 'FILM') return 'MOVIE';
  if (s === 'OVA') return 'OVA';
  if (s === 'ONA') return 'ONA';
  if (s === 'SPECIAL') return 'SPECIAL';
  return 'TV';
}

function normalizeDate(val) {
  if (!val) return null;
  if (typeof val === 'object' && val.year) {
    const m = String(val.month || 1).padStart(2, '0');
    const d = String(val.day || 1).padStart(2, '0');
    return `${val.year}-${m}-${d}`;
  }
  const s = String(val).trim();
  if (!s || s === '0000-00-00' || s.startsWith('4001')) return null;
  return s;
}

function maybeGunzip(buffer, filename = '') {
  if (!Buffer.isBuffer(buffer)) return String(buffer || '');
  const isGzMagic = buffer.length >= 2 && buffer[0] === 0x1f && buffer[1] === 0x8b;
  if (isGzMagic || String(filename).toLowerCase().endsWith('.gz')) {
    return zlib.gunzipSync(buffer).toString('utf-8');
  }
  return buffer.toString('utf-8');
}

export function detectImportFormat(rawText, filename = '') {
  const trimmed = String(rawText || '').trim();
  const ext = String(filename || '').toLowerCase();

  if (trimmed.startsWith('<')) {
    if (trimmed.includes('<myanimelist') || trimmed.includes('<anime>')) return 'mal_xml';
  }

  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed);
      if (parsed && (parsed.format === 'moonlit-anime-lossless' || (parsed.schemaVersion && Array.isArray(parsed.anime)))) {
        return 'moonlit_json';
      }
      if (
        (Array.isArray(parsed?.data) && parsed.data.some((d) => d?.type === 'libraryEntries' || d?.attributes?.progress !== undefined)) ||
        (ext.includes('kitsu') && (Array.isArray(parsed) || Array.isArray(parsed?.data)))
      ) {
        return 'kitsu_json';
      }
      if (
        (Array.isArray(parsed?.anime) && parsed.anime.some((a) => a?.show?.ids?.simkl !== undefined || a?.show?.ids?.mal !== undefined)) ||
        (Array.isArray(parsed) && parsed.some((a) => a?.show?.ids?.simkl !== undefined)) ||
        ext.includes('simkl')
      ) {
        return 'simkl_json';
      }
      if (parsed?.data?.MediaListCollection?.lists || parsed?.MediaListCollection?.lists || parsed?.lists) {
        return 'anilist_json';
      }
      const arr = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.media) ? parsed.media : Array.isArray(parsed?.entries) ? parsed.entries : null;
      if (arr && arr.length > 0) {
        const sample = arr[0] || {};
        if ('mediaId' in sample || sample.media?.id || ('progress' in sample && 'repeat' in sample)) {
          return 'anilist_json';
        }
        if (sample?.type === 'libraryEntries' || sample?.attributes?.ratingTwenty !== undefined) {
          return 'kitsu_json';
        }
        if (sample?.show?.ids?.simkl !== undefined) {
          return 'simkl_json';
        }
        if ('media_type' in sample || 'source_id' in sample || 'yamtrack' in ext) {
          return 'yamtrack_json';
        }
        return 'anilist_json';
      }
      if (ext.includes('yamtrack')) return 'yamtrack_json';
      return 'moonlit_json';
    } catch {
      // fall through to CSV check
    }
  }

  const firstLine = trimmed.split(/\r?\n/)[0] || '';
  const lowerHeader = firstLine.toLowerCase();
  if (lowerHeader.includes('media type') && lowerHeader.includes('sequel id')) return 'sequel_csv';
  if (lowerHeader.includes('media_type') && (lowerHeader.includes('source_id') || lowerHeader.includes('season_number') || lowerHeader.includes('yamtrack') || lowerHeader.includes('score'))) {
    return 'yamtrack_csv';
  }
  if (lowerHeader.includes('series_animedb_id') || lowerHeader.includes('my_watched_episodes') || lowerHeader.includes('mal_id') || lowerHeader.includes('mal id')) {
    return 'mal_csv';
  }
  if (lowerHeader.includes('media type') && lowerHeader.includes('title') && lowerHeader.includes('status')) {
    return 'sequel_csv';
  }
  if (lowerHeader.includes('title') && (lowerHeader.includes('status') || lowerHeader.includes('score') || lowerHeader.includes('rating'))) {
    return ext.includes('yamtrack') ? 'yamtrack_csv' : 'mal_csv';
  }
  // Fallback: any valid multi-column CSV with a header row can be imported via Custom CSV column mapping!
  if (firstLine.includes(',') && firstLine.split(',').length >= 2) {
    return 'custom_csv';
  }

  throw new Error('Could not automatically detect import format. Supported: Moonlit Lossless JSON, MAL XML/CSV, AniList JSON, Kitsu JSON, Simkl JSON, Yamtrack CSV/JSON, Sequel CSV, and Custom CSV.');
}

const CSV_FIELD_ALIASES = {
  title: ['title', 'series_title', 'name', 'anime', 'anime_title', 'show', 'show_name', 'media_title'],
  watch_status: ['watch_status', 'status', 'my_status', 'state', 'list_status'],
  personal_rating: ['personal_rating', 'rating', 'score', 'my_score', 'user_score', 'stars'],
  episodes_watched: ['episodes_watched', 'my_watched_episodes', 'progress', 'watched', 'watched_episodes', 'ep_watched'],
  episodes_total: ['episodes_total', 'series_episodes', 'episodes', 'total_episodes', 'ep_total'],
  format: ['format', 'type', 'series_type', 'media_type'],
  release_year: ['release_year', 'year', 'aired_year', 'start_year'],
  tier: ['tier', 'rank_tier', 'tier_rank'],
  rewatch_count: ['rewatch_count', 'rewatches', 'my_times_watched', 'times_watched', 'repeat'],
  personal_notes: ['personal_notes', 'notes', 'comments', 'my_comments', 'review', 'comment'],
  liked_summary: ['liked_summary', 'liked', 'pros', 'what_i_liked'],
  disliked_summary: ['disliked_summary', 'disliked', 'cons', 'what_i_disliked'],
  user_tags: ['user_tags', 'tags', 'my_tags', 'labels'],
  genres: ['genres', 'genre'],
  anilist_id: ['anilist_id', 'anilist id', 'anilist'],
  mal_id: ['mal_id', 'mal id', 'series_animedb_id', 'mal'],
  tvdb_id: ['tvdb_id', 'tvdb id', 'tvdb'],
  tmdb_id: ['tmdb_id', 'tmdb id', 'tmdb'],
  imdb_id: ['imdb_id', 'imdb id', 'imdb'],
  date_added: ['date_added', 'start_date', 'my_start_date', 'started_at'],
  date_completed: ['date_completed', 'finish_date', 'my_finish_date', 'end_date', 'completed_at'],
};

function inspectCsvHeadersAndSuggestions(rawText, explicitMapping = null) {
  const rows = parseCsv(rawText, { columns: true, skip_empty_lines: true, bom: true, relax_column_count: true });
  const headers = rows.length > 0 ? Object.keys(rows[0]).filter((h) => String(h).trim() !== '') : [];
  const suggestedMapping = {};
  for (const [field, aliases] of Object.entries(CSV_FIELD_ALIASES)) {
    const match = headers.find((h) => aliases.includes(h.toLowerCase().trim()));
    if (match) suggestedMapping[field] = match;
  }
  const activeMapping =
    explicitMapping && typeof explicitMapping === 'object'
      ? { ...suggestedMapping, ...explicitMapping }
      : suggestedMapping;
  const usedHeaders = new Set(Object.values(activeMapping).filter(Boolean));
  const unmappedHeaders = headers.filter((h) => !usedHeaders.has(h));
  return { rows, headers, suggestedMapping, activeMapping, unmappedHeaders };
}

function parseCustomCsv(rawText, explicitMapping = null) {
  const { rows, headers, suggestedMapping, activeMapping, unmappedHeaders } = inspectCsvHeadersAndSuggestions(
    rawText,
    explicitMapping
  );
  const items = rows
    .map((r) => {
      const val = (field) => {
        const col = activeMapping[field];
        return col && r[col] !== undefined ? String(r[col]).trim() : '';
      };
      const title = val('title') || (headers[0] ? String(r[headers[0]] || '').trim() : '');
      if (!title) return null;

      let score = Number(val('personal_rating'));
      if (score > 10 && score <= 100) score = Number((score / 10).toFixed(2));
      const rewatches = Number(val('rewatch_count'));
      const tierRaw = val('tier').toUpperCase();
      const validTier = ['S', 'A+', 'A', 'B', 'C', 'DROPPED'].includes(tierRaw) ? tierRaw : null;

      // Preserve any unmapped non-empty CSV columns cleanly inside personal_notes so nothing is silently discarded
      const extraPairs = [];
      for (const uh of unmappedHeaders) {
        const v = String(r[uh] ?? '').trim();
        if (v) extraPairs.push(`${uh}: ${v}`);
      }
      const baseNote = val('personal_notes');
      const preservedNotes =
        extraPairs.length > 0
          ? `${baseNote ? `${baseNote}\n\n` : ''}[Imported extra fields] ${extraPairs.join(' | ')}`
          : baseNote;

      return {
        title,
        anilist_id: Number(val('anilist_id')) || null,
        mal_id: Number(val('mal_id')) || null,
        tvdb_id: Number(val('tvdb_id')) || null,
        tmdb_id: val('tmdb_id') || null,
        imdb_id: val('imdb_id') || null,
        format: mapFormat(val('format')),
        release_year: Number(val('release_year')) || null,
        episodes_total: Number(val('episodes_total')) || null,
        episodes_watched: Math.max(0, Number(val('episodes_watched')) || 0),
        watch_status: mapStatus(val('watch_status')),
        personal_rating: Number.isFinite(score) && score > 0 ? score : null,
        tier: validTier,
        rewatch_count: Number.isFinite(rewatches) && rewatches > 0 ? rewatches : 0,
        date_added: normalizeDate(val('date_added')),
        date_completed: normalizeDate(val('date_completed')),
        personal_notes: preservedNotes,
        liked_summary: val('liked_summary'),
        disliked_summary: val('disliked_summary'),
        genres: val('genres') ? val('genres').split(/[;,]/).map((s) => s.trim()).filter(Boolean) : [],
        user_tags: val('user_tags') ? val('user_tags').split(/[;,]/).map((s) => s.trim()).filter(Boolean) : [],
        source_format: 'custom_csv',
      };
    })
    .filter(Boolean);

  return {
    items,
    csvMeta: {
      detectedHeaders: headers,
      suggestedMapping,
      activeMapping,
      unmappedHeaders,
      sampleRows: rows.slice(0, 3),
    },
  };
}

function parseKitsuJson(rawText) {
  const parsed = JSON.parse(rawText);
  const includedMap = new Map();
  for (const inc of parsed?.included || []) {
    if (inc?.type && inc?.id) includedMap.set(`${inc.type}:${inc.id}`, inc);
  }
  const entries = Array.isArray(parsed?.data) ? parsed.data : Array.isArray(parsed) ? parsed : [];
  return entries
    .map((entry) => {
      const attrs = entry?.attributes || entry || {};
      const animeRelId = entry?.relationships?.anime?.data?.id || entry?.relationships?.media?.data?.id;
      const animeObj =
        (animeRelId && (includedMap.get(`anime:${animeRelId}`) || includedMap.get(`media:${animeRelId}`))) ||
        entry?.anime ||
        entry?.media ||
        null;
      const animeAttrs = animeObj?.attributes || animeObj || {};
      const title =
        animeAttrs.canonicalTitle ||
        animeAttrs.titles?.en ||
        animeAttrs.titles?.en_jp ||
        attrs.title ||
        entry?.title ||
        '';
      if (!String(title).trim()) return null;

      let score = null;
      if (attrs.ratingTwenty !== undefined && attrs.ratingTwenty !== null && Number(attrs.ratingTwenty) > 0) {
        score = Number((Number(attrs.ratingTwenty) / 2).toFixed(2));
      } else if (attrs.rating !== undefined && attrs.rating !== null && Number(attrs.rating) > 0) {
        const rawR = Number(attrs.rating);
        score = rawR > 10 ? Number((rawR / 10).toFixed(2)) : rawR;
      }

      const rawStatus = String(attrs.status || entry?.status || '').toLowerCase();
      const status =
        rawStatus === 'current'
          ? 'watching'
          : rawStatus === 'planned'
          ? 'wishlist'
          : rawStatus === 'on_hold'
          ? 'on_hold'
          : mapStatus(rawStatus);

      return {
        title: String(title).trim(),
        alt_titles: Object.values(animeAttrs.titles || {}).filter(Boolean),
        format: mapFormat(animeAttrs.subtype || animeAttrs.showType || 'TV'),
        episodes_total: Number(animeAttrs.episodeCount) > 0 ? Number(animeAttrs.episodeCount) : null,
        episodes_watched: Math.max(0, Number(attrs.progress ?? entry?.progress ?? 0) || 0),
        watch_status: status,
        personal_rating: score,
        personal_notes: String(attrs.notes || entry?.notes || '').trim(),
        rewatch_count: Math.max(0, Number(attrs.reconsumeCount ?? entry?.reconsumeCount ?? 0) || 0),
        date_added: normalizeDate(attrs.startedAt || attrs.createdAt),
        date_completed: normalizeDate(attrs.finishedAt),
        poster_url: animeAttrs.posterImage?.large || animeAttrs.posterImage?.original || null,
        mal_id: Number(animeAttrs.malId || entry?.mal_id) || null,
        anilist_id: Number(animeAttrs.anilistId || entry?.anilist_id) || null,
      };
    })
    .filter(Boolean);
}

function parseSimklJson(rawText) {
  const parsed = JSON.parse(rawText);
  const entries = Array.isArray(parsed?.anime)
    ? parsed.anime
    : Array.isArray(parsed?.shows)
    ? parsed.shows
    : Array.isArray(parsed)
    ? parsed
    : [];
  return entries
    .map((entry) => {
      const show = entry?.show || entry || {};
      const ids = show?.ids || entry?.ids || {};
      const title = show.title || entry.title || '';
      if (!String(title).trim()) return null;

      const rawStatus = String(entry.status || '').toLowerCase();
      const status =
        rawStatus === 'plantowatch'
          ? 'wishlist'
          : rawStatus === 'hold'
          ? 'on_hold'
          : mapStatus(rawStatus);

      const score = Number(entry.user_rating ?? entry.rating);
      return {
        title: String(title).trim(),
        format: mapFormat(show.anime_type || show.type || 'TV'),
        release_year: Number(show.year) || null,
        episodes_total: Number(entry.total_episodes_count || show.total_episodes) || null,
        episodes_watched: Math.max(0, Number(entry.watched_episodes_count ?? entry.episodes_watched ?? 0) || 0),
        watch_status: status,
        personal_rating: Number.isFinite(score) && score > 0 ? (score > 10 ? Number((score / 10).toFixed(2)) : score) : null,
        personal_notes: String(entry.memo || entry.notes || '').trim(),
        mal_id: Number(ids.mal) || null,
        anilist_id: Number(ids.anilist) || null,
        anidb_id: Number(ids.anidb) || null,
        tvdb_id: Number(ids.tvdb) || null,
        tmdb_id: Number(ids.tmdb) || null,
        imdb_id: ids.imdb ? String(ids.imdb) : null,
        date_added: normalizeDate(entry.added_to_watchlist_at || entry.last_watched_at),
        date_completed: status === 'completed' ? normalizeDate(entry.last_watched_at) : null,
      };
    })
    .filter(Boolean);
}

function parseMalXml(rawText) {
  const parser = new XMLParser({ ignoreAttributes: false, parseTagValue: true, trimValues: true });
  const parsed = parser.parse(rawText);
  const rawList = parsed?.myanimelist?.anime;
  if (!rawList) return [];
  const arr = Array.isArray(rawList) ? rawList : [rawList];
  return arr.map((a) => {
    const score = Number(a.my_score);
    const rewatches = Number(a.my_times_watched || 0);
    const tags = String(a.my_tags || '')
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);
    return {
      title: String(a.series_title || '').trim(),
      mal_id: Number(a.series_animedb_id) || null,
      format: mapFormat(a.series_type),
      episodes_total: Number(a.series_episodes) > 0 ? Number(a.series_episodes) : null,
      episodes_watched: Math.max(0, Number(a.my_watched_episodes) || 0),
      watch_status: mapStatus(a.my_status),
      personal_rating: Number.isFinite(score) && score > 0 ? score : null,
      rewatch_count: Number.isFinite(rewatches) && rewatches > 0 ? rewatches : 0,
      date_added: normalizeDate(a.my_start_date),
      date_completed: normalizeDate(a.my_finish_date),
      personal_notes: String(a.my_comments || '').trim(),
      user_tags: tags,
      source_format: 'mal_xml',
    };
  }).filter((r) => r.title);
}

function parseMalCsv(rawText) {
  const rows = parseCsv(rawText, { columns: true, skip_empty_lines: true, bom: true, relax_column_count: true });
  return rows
    .map((r) => {
      const get = (...keys) => {
        for (const k of keys) {
          for (const rk of Object.keys(r)) {
            if (rk.toLowerCase().trim() === k.toLowerCase()) return r[rk];
          }
        }
        return '';
      };
      const title = String(get('series_title', 'title', 'name', 'anime_title')).trim();
      const score = Number(get('my_score', 'score', 'rating', 'personal_rating'));
      const rewatches = Number(get('my_times_watched', 'rewatches', 'times_watched', 'repeat'));
      const tagsRaw = String(get('my_tags', 'tags')).trim();
      return {
        title,
        mal_id: Number(get('series_animedb_id', 'mal_id', 'mal id', 'id')) || null,
        anilist_id: Number(get('anilist_id', 'anilist id')) || null,
        format: mapFormat(get('series_type', 'type', 'format')),
        episodes_total: Number(get('series_episodes', 'episodes_total', 'episodes', 'total_episodes')) || null,
        episodes_watched: Math.max(0, Number(get('my_watched_episodes', 'episodes_watched', 'watched_episodes', 'progress')) || 0),
        watch_status: mapStatus(get('my_status', 'status', 'watch_status')),
        personal_rating: Number.isFinite(score) && score > 0 ? score : null,
        rewatch_count: Number.isFinite(rewatches) && rewatches > 0 ? rewatches : 0,
        date_added: normalizeDate(get('my_start_date', 'start_date', 'date_added')),
        date_completed: normalizeDate(get('my_finish_date', 'finish_date', 'end_date', 'date_completed')),
        personal_notes: String(get('my_comments', 'comments', 'notes', 'personal_notes')).trim(),
        liked_summary: String(get('liked_summary', 'liked summary')).trim(),
        disliked_summary: String(get('disliked_summary', 'disliked summary')).trim(),
        user_tags: tagsRaw ? tagsRaw.split(/[;,]/).map((s) => s.trim()).filter(Boolean) : [],
        source_format: 'mal_csv',
      };
    })
    .filter((r) => r.title);
}

function parseAniListJson(rawText) {
  const parsed = JSON.parse(rawText);
  let entries = [];
  const lists =
    parsed?.data?.MediaListCollection?.lists ||
    parsed?.MediaListCollection?.lists ||
    parsed?.lists;
  if (Array.isArray(lists)) {
    for (const list of lists) {
      if (Array.isArray(list?.entries)) entries.push(...list.entries);
    }
  } else if (Array.isArray(parsed)) {
    entries = parsed;
  } else if (Array.isArray(parsed?.entries)) {
    entries = parsed.entries;
  }

  return entries
    .map((e) => {
      const m = e.media || e;
      const title = String(
        m.title?.english || m.title?.romaji || m.title?.userPreferred || m.title?.native || e.title || ''
      ).trim();
      let score = Number(e.score ?? e.scoreRaw ?? 0);
      if (score > 10 && score <= 100) score = Number((score / 10).toFixed(2));
      const rewatches = Number(e.repeat || e.rewatches || 0);
      const customLists = e.customLists && typeof e.customLists === 'object'
        ? Object.entries(e.customLists).filter(([, v]) => Boolean(v)).map(([k]) => k)
        : [];
      return {
        title,
        anilist_id: Number(e.mediaId || m.id) || null,
        mal_id: Number(m.idMal || e.mal_id) || null,
        format: mapFormat(m.format || e.format),
        release_year: Number(m.seasonYear || m.startDate?.year) || null,
        episodes_total: Number(m.episodes) || null,
        episodes_watched: Math.max(0, Number(e.progress || 0)),
        watch_status: mapStatus(e.status),
        personal_rating: Number.isFinite(score) && score > 0 ? score : null,
        rewatch_count: Number.isFinite(rewatches) && rewatches > 0 ? rewatches : 0,
        date_added: normalizeDate(e.startedAt),
        date_completed: normalizeDate(e.completedAt),
        personal_notes: String(e.notes || '').trim(),
        genres: Array.isArray(m.genres) ? m.genres : [],
        poster_url: m.coverImage?.extraLarge || m.coverImage?.large || null,
        user_tags: customLists,
        source_format: 'anilist_json',
      };
    })
    .filter((r) => r.title);
}

function parseYamtrack(rawText, format) {
  let rows = [];
  if (format === 'yamtrack_json') {
    const parsed = JSON.parse(rawText);
    rows = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.media) ? parsed.media : Array.isArray(parsed?.items) ? parsed.items : [];
  } else {
    rows = parseCsv(rawText, { columns: true, skip_empty_lines: true, bom: true, relax_column_count: true });
  }

  return rows
    .filter((r) => {
      const mt = String(r.media_type || r.type || 'anime').toLowerCase();
      return !mt || ['anime', 'tv', 'series', 'movie', 'ova', 'ona', 'special'].includes(mt);
    })
    .map((r) => {
      const src = String(r.source || '').toLowerCase();
      const srcId = r.source_id || r.external_id || null;
      const malId = Number(r.mal_id || (src === 'mal' || src === 'myanimelist' ? srcId : 0)) || null;
      const anilistId = Number(r.anilist_id || (src === 'anilist' ? srcId : 0)) || null;
      const tmdbId = String(r.tmdb_id || (src === 'tmdb' ? srcId : '') || '').trim() || null;
      const imdbId = String(r.imdb_id || (src === 'imdb' ? srcId : '') || '').trim() || null;
      let score = Number(r.score ?? r.rating ?? 0);
      if (score > 10 && score <= 100) score = Number((score / 10).toFixed(2));
      const rewatches = Number(r.rewatches || r.times_watched || 0);
      return {
        title: String(r.title || r.name || '').trim(),
        mal_id: malId,
        anilist_id: anilistId,
        tmdb_id: tmdbId,
        imdb_id: imdbId,
        format: mapFormat(r.format || (String(r.media_type || '').toLowerCase() === 'movie' ? 'MOVIE' : 'TV')),
        release_year: Number(r.release_year || r.year) || null,
        episodes_total: Number(r.episodes_total || r.total_episodes || r.episodes) || null,
        episodes_watched: Math.max(0, Number(r.progress || r.episodes_watched || 0)),
        watch_status: mapStatus(r.status),
        personal_rating: Number.isFinite(score) && score > 0 ? score : null,
        rewatch_count: Number.isFinite(rewatches) && rewatches > 0 ? rewatches : 0,
        date_added: normalizeDate(r.start_date || r.started_at),
        date_completed: normalizeDate(r.end_date || r.completed_at),
        personal_notes: String(r.notes || r.comment || '').trim(),
        user_tags: Array.isArray(r.tags)
          ? r.tags
          : String(r.tags || '').split(/[;,]/).map((s) => s.trim()).filter(Boolean),
        source_format: format,
      };
    })
    .filter((r) => r.title);
}

function parseSequelCsv(rawText) {
  const rows = parseCsv(rawText, { columns: true, skip_empty_lines: true, bom: true, relax_column_count: true });
  const animeRows = [];
  for (const row of rows) {
    const mediaType = String(row['Media Type'] || '').trim();
    if (!['Series', 'Movie', 'Anime'].includes(mediaType)) continue;
    const rawGenres = String(row['Genres'] || '');
    const isAnim =
      mediaType === 'Anime' ||
      rawGenres.split(',').some((g) => g.trim().toLowerCase() === 'animation') ||
      !rawGenres;
    if (!isAnim) continue;

    const title = String(row['Title'] || '').trim();
    if (!title) continue;
    const ratingNum = parseFloat(row['Rating']);
    animeRows.push({
      title,
      format: mediaType === 'Movie' ? 'MOVIE' : 'TV',
      release_year: Number(row['Release Year']) > 1950 && Number(row['Release Year']) < 2035 ? Number(row['Release Year']) : null,
      episodes_watched: Math.max(0, parseInt(row['Episodes Watched'], 10) || 0),
      episodes_total: parseInt(row['Episodes Total'], 10) > 0 ? parseInt(row['Episodes Total'], 10) : null,
      watch_status: mapStatus(row['Status']),
      personal_rating: Number.isFinite(ratingNum) && ratingNum > 0 ? ratingNum : null,
      personal_notes: String(row['Notes'] || '').trim(),
      poster_url: String(row['Cover'] || '').trim() || null,
      tmdb_id: String(row['TMDB ID'] || '').trim() || null,
      imdb_id: String(row['IMDb ID'] || '').trim() || null,
      trakt_id: String(row['Trakt ID'] || '').trim() || null,
      sequel_id: String(row['Sequel ID'] || '').trim() || null,
      genres: rawGenres.split(',').map((g) => g.trim()).filter((g) => g && g.toLowerCase() !== 'animation'),
      date_added: normalizeDate(row['Date Added']),
      date_completed: normalizeDate(row['Date Completed']),
      source_format: 'sequel_csv',
    });
  }
  return animeRows;
}

function findMatchingExisting(item, existingList) {
  if (item.anilist_id) {
    const hit = existingList.find((a) => a.anilist_id && Number(a.anilist_id) === Number(item.anilist_id));
    if (hit) return hit;
  }
  if (item.mal_id) {
    const hit = existingList.find((a) => a.mal_id && Number(a.mal_id) === Number(item.mal_id));
    if (hit) return hit;
  }
  if (item.anidb_id) {
    const hit = existingList.find((a) => a.anidb_id && Number(a.anidb_id) === Number(item.anidb_id));
    if (hit) return hit;
  }
  if (item.sequel_id) {
    const hit = existingList.find((a) => a.sequel_id && a.sequel_id === item.sequel_id);
    if (hit) return hit;
  }
  if (item.imdb_id) {
    const hit = existingList.find((a) => a.imdb_id && a.imdb_id === item.imdb_id);
    if (hit) return hit;
  }
  const norm = normalizeTitle(item.title);
  return (
    existingList.find(
      (a) =>
        normalizeTitle(a.title) === norm ||
        (a.alt_titles || []).some((t) => normalizeTitle(t) === norm)
    ) || null
  );
}

export function parseImportPayload({ contentBuffer, filename = '', formatOverride = null, columnMapping = null }) {
  const rawText = maybeGunzip(contentBuffer, filename);
  if (!rawText.trim()) throw new Error('Import file is empty.');
  let format = formatOverride && formatOverride !== 'auto' ? formatOverride : detectImportFormat(rawText, filename);

  // If caller explicitly supplied custom columnMapping for a CSV, route through custom CSV parser
  if (columnMapping && typeof columnMapping === 'object' && Object.keys(columnMapping).length > 0 && format.endsWith('_csv')) {
    format = 'custom_csv';
  }

  if (format === 'moonlit_json') {
    const parsed = JSON.parse(rawText);
    const items = Array.isArray(parsed.anime) ? parsed.anime : Array.isArray(parsed.records) ? parsed.records : [];
    return { format, items, losslessBundle: parsed, csvMeta: null };
  }
  if (format === 'mal_xml') return { format, items: parseMalXml(rawText), losslessBundle: null, csvMeta: null };
  if (format === 'custom_csv') {
    const { items, csvMeta } = parseCustomCsv(rawText, columnMapping);
    return { format, items, losslessBundle: null, csvMeta };
  }
  if (format === 'mal_csv') {
    const csvMeta = inspectCsvHeadersAndSuggestions(rawText);
    return {
      format,
      items: parseMalCsv(rawText),
      losslessBundle: null,
      csvMeta: {
        detectedHeaders: csvMeta.headers,
        suggestedMapping: csvMeta.suggestedMapping,
        activeMapping: csvMeta.activeMapping,
        unmappedHeaders: csvMeta.unmappedHeaders,
        sampleRows: csvMeta.rows.slice(0, 3),
      },
    };
  }
  if (format === 'anilist_json') return { format, items: parseAniListJson(rawText), losslessBundle: null, csvMeta: null };
  if (format === 'kitsu_json') return { format, items: parseKitsuJson(rawText), losslessBundle: null, csvMeta: null };
  if (format === 'simkl_json') return { format, items: parseSimklJson(rawText), losslessBundle: null, csvMeta: null };
  if (format === 'yamtrack_csv' || format === 'yamtrack_json') {
    const csvMeta = format === 'yamtrack_csv' ? inspectCsvHeadersAndSuggestions(rawText) : null;
    return {
      format,
      items: parseYamtrack(rawText, format),
      losslessBundle: null,
      csvMeta: csvMeta
        ? {
            detectedHeaders: csvMeta.headers,
            suggestedMapping: csvMeta.suggestedMapping,
            activeMapping: csvMeta.activeMapping,
            unmappedHeaders: csvMeta.unmappedHeaders,
            sampleRows: csvMeta.rows.slice(0, 3),
          }
        : null,
    };
  }
  if (format === 'sequel_csv') {
    const csvMeta = inspectCsvHeadersAndSuggestions(rawText);
    return {
      format,
      items: parseSequelCsv(rawText),
      losslessBundle: null,
      csvMeta: {
        detectedHeaders: csvMeta.headers,
        suggestedMapping: csvMeta.suggestedMapping,
        activeMapping: csvMeta.activeMapping,
        unmappedHeaders: csvMeta.unmappedHeaders,
        sampleRows: csvMeta.rows.slice(0, 3),
      },
    };
  }

  throw new Error(`Unsupported import format: ${format}`);
}

function findAmbiguousCandidate(item, existingList) {
  const tokA = new Set(normalizeTitle(item.title).split(/\s+/).filter((t) => t.length >= 2));
  if (tokA.size === 0) return null;
  let best = null;
  for (const ex of existingList) {
    // If both have distinct AniList or MAL IDs, they are definitively different provider entries, not ambiguous
    if (item.anilist_id && ex.anilist_id && Number(item.anilist_id) !== Number(ex.anilist_id)) continue;
    if (item.mal_id && ex.mal_id && Number(item.mal_id) !== Number(ex.mal_id)) continue;
    const tokB = new Set(normalizeTitle(ex.title).split(/\s+/).filter((t) => t.length >= 2));
    if (tokB.size === 0) continue;
    let inter = 0;
    for (const t of tokA) if (tokB.has(t)) inter += 1;
    const union = new Set([...tokA, ...tokB]).size;
    const score = union > 0 ? inter / union : 0;
    if (score >= 0.5 && score < 0.99 && (!best || score > best.score)) {
      best = { existing: ex, score: Number(score.toFixed(2)) };
    }
  }
  return best;
}

/**
 * Fetches a user's public AniList anime library + favorites via the official AniList GraphQL API.
 * Never requests or stores any AniList password.
 */
export async function fetchAniListPublicList(username) {
  const cleanUser = String(username || '').trim();
  if (!cleanUser) throw new Error('AniList username is required.');

  const query = `
    query ($userName: String) {
      MediaListCollection(userName: $userName, type: ANIME) {
        lists {
          name
          isCustomList
          entries {
            mediaId
            status
            score(format: POINT_10_DECIMAL)
            progress
            repeat
            priority
            notes
            customLists
            startedAt { year month day }
            completedAt { year month day }
            media {
              id
              idMal
              title { english romaji native }
              format
              episodes
              seasonYear
              startDate { year }
              genres
              coverImage { extraLarge large }
            }
          }
        }
      }
      User(name: $userName) {
        id
        name
        favourites {
          anime(perPage: 50) {
            nodes { id }
          }
        }
      }
    }
  `;

  const res = await fetch('https://graphql.anilist.co', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ query, variables: { userName: cleanUser } }),
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) {
    if (res.status === 404) throw new Error(`AniList user "${cleanUser}" was not found or their list is private.`);
    if (res.status === 429) throw new Error('AniList API rate limit hit. Wait 60 seconds or upload an exported JSON file.');
    throw new Error(`AniList returned HTTP ${res.status}`);
  }
  const json = await res.json();
  const collection = json?.data?.MediaListCollection;
  if (!collection || !Array.isArray(collection.lists)) {
    throw new Error(`Could not load anime lists for AniList user "${cleanUser}". Ensure the profile is public.`);
  }

  const favIds = new Set((json?.data?.User?.favourites?.anime?.nodes || []).map((n) => Number(n.id)));
  for (const list of collection.lists) {
    for (const entry of list.entries || []) {
      const mId = Number(entry.mediaId || entry.media?.id || 0);
      if (favIds.has(mId)) {
        entry.customLists = { ...(entry.customLists && typeof entry.customLists === 'object' ? entry.customLists : {}), 'AniList Favorite': true };
      }
      if (entry.priority && Number(entry.priority) > 0) {
        const tag = `priority:${entry.priority}`;
        entry.customLists = { ...(entry.customLists && typeof entry.customLists === 'object' ? entry.customLists : {}), [tag]: true };
      }
    }
  }

  return {
    username: json?.data?.User?.name || cleanUser,
    favoritesCount: favIds.size,
    rawCollection: { data: { MediaListCollection: collection } },
  };
}

/**
 * Dry-run preview before importing: shows exact add/update/merge/skip counts, conflicts
 * (with per-item conflict keys), ambiguous matches, CSV detected headers & suggested mappings,
 * and lossless bundle contents without mutating the database.
 */
export async function previewImport({
  contentBuffer,
  filename = '',
  userId,
  formatOverride = null,
  conflictStrategy = 'merge_safe',
  columnMapping = null,
}) {
  const { format, items, losslessBundle, csvMeta } = parseImportPayload({
    contentBuffer,
    filename,
    formatOverride,
    columnMapping,
  });
  const existingList = await getAllAnimeForUser(userId);

  const summary = {
    format,
    filename,
    schemaVersion: losslessBundle?.schemaVersion || null,
    totalItems: items.length,
    toAdd: 0,
    toUpdate: 0,
    toMerge: 0,
    toSkip: 0,
    preservedNotesCount: items.filter((it) => it?.personal_notes || it?.liked_summary || it?.disliked_summary).length,
    preservedRatingsCount: items.filter((it) => it?.personal_rating !== null && it?.personal_rating !== undefined).length,
    errors: [],
    hasTemplates: Boolean(losslessBundle?.ratingTemplates?.length),
    hasSubRatings: Boolean(losslessBundle?.subRatings?.length),
    hasWatchSessions: Boolean(losslessBundle?.watchSessions?.length),
    hasWatchHistory: Boolean(losslessBundle?.watchHistory?.length),
    hasJournalEntries: Boolean(losslessBundle?.journalEntries?.length),
    hasCustomLists: Boolean(losslessBundle?.customLists?.length),
    hasGoals: Boolean(losslessBundle?.goals?.length),
    hasFeedback: Boolean(losslessBundle?.recommendationFeedback?.length),
    hasUserOverrides: Boolean(
      losslessBundle?.userCanonicalOverrides?.length || losslessBundle?.userEpisodeMappingOverrides?.length
    ),
    csvMeta: csvMeta || null,
    unsupportedFields: csvMeta?.unmappedHeaders || [],
    ambiguousMatches: [],
    conflicts: [],
    previewItems: [],
  };

  const seenKeys = new Set();
  for (let i = 0; i < items.length; i += 1) {
    const item = items[i];
    if (!item?.title) {
      summary.errors.push({ index: i, error: 'Missing title' });
      continue;
    }
    const dedupeKey = item.anilist_id
      ? `al:${item.anilist_id}`
      : item.mal_id
      ? `mal:${item.mal_id}`
      : `t:${normalizeTitle(item.title)}`;
    if (seenKeys.has(dedupeKey)) {
      summary.toSkip += 1;
      continue;
    }
    seenKeys.add(dedupeKey);

    const existing = findMatchingExisting(item, existingList);
    if (!existing) {
      const amb = findAmbiguousCandidate(item, existingList);
      if (amb && summary.ambiguousMatches.length < 30) {
        summary.ambiguousMatches.push({
          conflictKey: dedupeKey,
          title: item.title,
          incomingTitle: item.title,
          candidateAnimeId: amb.existing.id,
          existingAnimeId: amb.existing.id,
          candidateTitle: amb.existing.title,
          confidence: amb.score,
          similarity: amb.score,
          reason: 'Similar title found without matching external ID — kept separate by default to prevent accidental merging.',
          note: 'Similar title found without external ID match — kept separate by default to prevent accidental merging.',
        });
      }
      summary.toAdd += 1;
      if (summary.previewItems.length < 30) {
        summary.previewItems.push({
          action: 'add',
          conflictKey: dedupeKey,
          title: item.title,
          watch_status: item.watch_status,
          episodes_watched: item.episodes_watched || 0,
          rating: item.personal_rating ?? null,
          tier: item.tier || null,
        });
      }
    } else if (conflictStrategy === 'skip_existing') {
      summary.toSkip += 1;
      summary.conflicts.push({
        conflictKey: dedupeKey,
        title: item.title,
        existingTitle: existing.title,
        existingStatus: existing.watch_status,
        incomingStatus: item.watch_status,
        existingRating: existing.personal_rating,
        incomingRating: item.personal_rating ?? null,
        resolution: 'skip_existing',
      });
      if (summary.previewItems.length < 30) {
        summary.previewItems.push({ action: 'skip', conflictKey: dedupeKey, title: item.title, existingTitle: existing.title });
      }
    } else if (conflictStrategy === 'overwrite_imported') {
      summary.toUpdate += 1;
      summary.conflicts.push({
        conflictKey: dedupeKey,
        title: item.title,
        existingTitle: existing.title,
        existingStatus: existing.watch_status,
        incomingStatus: item.watch_status,
        existingRating: existing.personal_rating,
        incomingRating: item.personal_rating ?? null,
        resolution: 'overwrite_imported',
      });
      if (summary.previewItems.length < 30) {
        summary.previewItems.push({ action: 'update', conflictKey: dedupeKey, title: item.title, existingTitle: existing.title });
      }
    } else {
      summary.toMerge += 1;
      summary.conflicts.push({
        conflictKey: dedupeKey,
        title: item.title,
        existingTitle: existing.title,
        existingStatus: existing.watch_status,
        incomingStatus: item.watch_status,
        existingRating: existing.personal_rating,
        incomingRating: item.personal_rating ?? null,
        resolution: 'merge_safe',
      });
      if (summary.previewItems.length < 30) {
        summary.previewItems.push({ action: 'merge', conflictKey: dedupeKey, title: item.title, existingTitle: existing.title });
      }
    }
  }

  summary.conflicts = summary.conflicts.slice(0, 50);
  return summary;
}

/**
 * Executes a validated multi-format, custom-mapped CSV, or lossless v5/v7 JSON import transactionally.
 */
export async function executeImport({
  contentBuffer,
  filename = 'import',
  userId,
  formatOverride = null,
  conflictStrategy = 'merge_safe',
  columnMapping = null,
  conflictOverrides = null,
}) {
  const { format, items, losslessBundle } = parseImportPayload({
    contentBuffer,
    filename,
    formatOverride,
    columnMapping,
  });
  const overridesMap = conflictOverrides && typeof conflictOverrides === 'object' ? conflictOverrides : {};
  const existingList = await getAllAnimeForUser(userId);
  await ensureStarterRatingTemplates(userId);

  let added = 0;
  let updated = 0;
  let merged = 0;
  let skipped = 0;
  let sessionsRestored = 0;
  let subRatingsRestored = 0;
  let templatesRestored = 0;
  let journalRestored = 0;
  let listsRestored = 0;
  let goalsRestored = 0;
  let watchHistoryRestored = 0;
  let overridesRestored = 0;
  const errors = [];
  const addedIds = [];
  const previousSnapshots = [];
  let batchId = null;

  // Map exported original anime IDs (or titles/external IDs) -> local DB anime IDs for lossless restoration
  const exportedIdToLocalId = new Map();
  const seenKeys = new Set();

  await db.transaction(async (tx) => {
    // 1. Restore lossless rating templates first so sub-ratings bind cleanly
    const templateKeyMap = new Map(); // exportedTemplateId -> { localTemplateId, critKeyToId: Map }
    if (losslessBundle && Array.isArray(losslessBundle.ratingTemplates)) {
      for (const tpl of losslessBundle.ratingTemplates) {
        let localTpl = await tx.get(
          'SELECT * FROM rating_templates WHERE user_id = ? AND LOWER(name) = LOWER(?) LIMIT 1',
          userId,
          tpl.name
        );
        let localTplId;
        if (!localTpl) {
          if (tpl.is_default) {
            await tx.run('UPDATE rating_templates SET is_default = 0 WHERE user_id = ?', userId);
          }
          localTplId = await tx.insertReturningId(
            `INSERT INTO rating_templates (user_id, name, description, scale_max, scale_step, is_default)
             VALUES (?, ?, ?, ?, ?, ?)`,
            userId,
            tpl.name,
            tpl.description || '',
            Number(tpl.scale_max || 10),
            Number(tpl.scale_step || 0.5),
            tpl.is_default ? 1 : 0
          );
          templatesRestored += 1;
        } else {
          localTplId = Number(localTpl.id);
        }

        const existingCrits = await tx.all(
          'SELECT * FROM rating_template_criteria WHERE template_id = ?',
          localTplId
        );
        const critKeyToId = new Map(existingCrits.map((c) => [c.criterion_key, Number(c.id)]));

        for (let i = 0; i < (tpl.criteria || []).length; i += 1) {
          const c = tpl.criteria[i];
          if (!critKeyToId.has(c.key)) {
            const newCritId = await tx.insertReturningId(
              `INSERT INTO rating_template_criteria (template_id, criterion_key, label, description, weight, sort_order)
               VALUES (?, ?, ?, ?, ?, ?)`,
              localTplId,
              c.key,
              c.label,
              c.description || '',
              Number(c.weight ?? 10),
              Number(c.sort_order ?? i)
            );
            critKeyToId.set(c.key, newCritId);
          } else if (conflictStrategy === 'overwrite_imported') {
            await tx.run(
              `UPDATE rating_template_criteria SET label = ?, weight = ?, sort_order = ? WHERE id = ?`,
              c.label,
              Number(c.weight ?? 10),
              Number(c.sort_order ?? i),
              critKeyToId.get(c.key)
            );
          }
        }
        templateKeyMap.set(String(tpl.id ?? tpl.name), { localTemplateId: localTplId, critKeyToId });
        templateKeyMap.set(String(tpl.name), { localTemplateId: localTplId, critKeyToId });
      }
    }

    // 2. Import anime rows
    for (let i = 0; i < items.length; i += 1) {
      const item = items[i];
      if (!item?.title) {
        errors.push({ index: i, error: 'Missing title' });
        continue;
      }

      const dedupeKey = item.anilist_id
        ? `al:${item.anilist_id}`
        : item.mal_id
        ? `mal:${item.mal_id}`
        : `t:${normalizeTitle(item.title)}`;
      if (seenKeys.has(dedupeKey)) {
        skipped += 1;
        continue;
      }
      seenKeys.add(dedupeKey);

      const existing = findMatchingExisting(item, existingList);
      let localAnimeId;

      if (existing) {
        localAnimeId = Number(existing.id);
        const itemStrategy = overridesMap[dedupeKey] || conflictStrategy;
        if (itemStrategy === 'skip_existing' || itemStrategy === 'keep') {
          skipped += 1;
        } else if (itemStrategy === 'overwrite_imported' || itemStrategy === 'overwrite') {
          const prevRow = await tx.get('SELECT * FROM anime WHERE id = ? AND user_id = ?', localAnimeId, userId);
          if (prevRow) previousSnapshots.push(prevRow);
          await tx.run(
            `UPDATE anime SET
               watch_status = COALESCE(@watch_status, watch_status),
               tier = CASE WHEN @tier_set = 1 THEN @tier ELSE tier END,
               tier_position = COALESCE(@tier_position, tier_position),
               episodes_watched = COALESCE(@episodes_watched, episodes_watched),
               episodes_total = COALESCE(@episodes_total, episodes_total),
               personal_rating = COALESCE(@personal_rating, personal_rating),
               personal_notes = CASE WHEN @personal_notes != '' THEN @personal_notes ELSE personal_notes END,
               liked_summary = CASE WHEN @liked_summary != '' THEN @liked_summary ELSE liked_summary END,
               disliked_summary = CASE WHEN @disliked_summary != '' THEN @disliked_summary ELSE disliked_summary END,
               wish_different = CASE WHEN @wish_different != '' THEN @wish_different ELSE wish_different END,
               favorite_characters = CASE WHEN @favorite_characters != '' THEN @favorite_characters ELSE favorite_characters END,
               favorite_moments = CASE WHEN @favorite_moments != '' THEN @favorite_moments ELSE favorite_moments END,
               relationship_notes = CASE WHEN @relationship_notes != '' THEN @relationship_notes ELSE relationship_notes END,
               story_notes = CASE WHEN @story_notes != '' THEN @story_notes ELSE story_notes END,
               anilist_id = COALESCE(@anilist_id, anilist_id),
               mal_id = COALESCE(@mal_id, mal_id),
               anidb_id = COALESCE(@anidb_id, anidb_id),
               tvdb_id = COALESCE(@tvdb_id, tvdb_id),
               tmdb_id = COALESCE(@tmdb_id, tmdb_id),
               imdb_id = COALESCE(@imdb_id, imdb_id),
               rewatch_count = CASE WHEN @rewatch_count > rewatch_count THEN @rewatch_count ELSE rewatch_count END,
               updated_at = datetime('now')
             WHERE id = @id AND user_id = @user_id`,
            {
              id: localAnimeId,
              user_id: userId,
              watch_status: item.watch_status || null,
              tier_set: item.tier !== undefined ? 1 : 0,
              tier: item.tier || null,
              tier_position: item.tier_position !== undefined ? Number(item.tier_position) : null,
              episodes_watched: item.episodes_watched !== undefined ? Number(item.episodes_watched) : null,
              episodes_total: item.episodes_total || null,
              personal_rating: item.personal_rating ?? null,
              personal_notes: item.personal_notes || '',
              liked_summary: item.liked_summary || '',
              disliked_summary: item.disliked_summary || '',
              wish_different: item.wish_different || '',
              favorite_characters: item.favorite_characters || '',
              favorite_moments: item.favorite_moments || '',
              relationship_notes: item.relationship_notes || '',
              story_notes: item.story_notes || '',
              anilist_id: item.anilist_id || null,
              mal_id: item.mal_id || null,
              anidb_id: item.anidb_id || null,
              tvdb_id: item.tvdb_id || null,
              tmdb_id: item.tmdb_id || null,
              imdb_id: item.imdb_id || null,
              rewatch_count: Number(item.rewatch_count || 0),
            }
          );
          updated += 1;
        } else {
          // merge_safe: NEVER overwrite existing user notes, ratings, or tiers!
          const prevRow = await tx.get('SELECT * FROM anime WHERE id = ? AND user_id = ?', localAnimeId, userId);
          if (prevRow) previousSnapshots.push(prevRow);
          await tx.run(
            `UPDATE anime SET
               tier = COALESCE(anime.tier, @tier),
               tier_position = CASE WHEN anime.tier IS NULL AND CAST(@tier AS TEXT) IS NOT NULL THEN COALESCE(@tier_position, 0) ELSE anime.tier_position END,
               episodes_watched = CASE WHEN @episodes_watched > anime.episodes_watched THEN @episodes_watched ELSE anime.episodes_watched END,
               episodes_total = COALESCE(anime.episodes_total, @episodes_total),
               personal_rating = COALESCE(anime.personal_rating, @personal_rating),
               personal_notes = CASE WHEN anime.personal_notes = '' AND @personal_notes != '' THEN @personal_notes ELSE anime.personal_notes END,
               liked_summary = CASE WHEN anime.liked_summary = '' AND @liked_summary != '' THEN @liked_summary ELSE anime.liked_summary END,
               disliked_summary = CASE WHEN anime.disliked_summary = '' AND @disliked_summary != '' THEN @disliked_summary ELSE anime.disliked_summary END,
               wish_different = CASE WHEN anime.wish_different = '' AND @wish_different != '' THEN @wish_different ELSE anime.wish_different END,
               favorite_characters = CASE WHEN anime.favorite_characters = '' AND @favorite_characters != '' THEN @favorite_characters ELSE anime.favorite_characters END,
               favorite_moments = CASE WHEN anime.favorite_moments = '' AND @favorite_moments != '' THEN @favorite_moments ELSE anime.favorite_moments END,
               relationship_notes = CASE WHEN anime.relationship_notes = '' AND @relationship_notes != '' THEN @relationship_notes ELSE anime.relationship_notes END,
               story_notes = CASE WHEN anime.story_notes = '' AND @story_notes != '' THEN @story_notes ELSE anime.story_notes END,
               anilist_id = COALESCE(anime.anilist_id, @anilist_id),
               mal_id = COALESCE(anime.mal_id, @mal_id),
               anidb_id = COALESCE(anime.anidb_id, @anidb_id),
               tvdb_id = COALESCE(anime.tvdb_id, @tvdb_id),
               tmdb_id = COALESCE(anime.tmdb_id, @tmdb_id),
               imdb_id = COALESCE(anime.imdb_id, @imdb_id),
               rewatch_count = CASE WHEN @rewatch_count > anime.rewatch_count THEN @rewatch_count ELSE anime.rewatch_count END,
               updated_at = datetime('now')
             WHERE id = @id AND user_id = @user_id`,
            {
              id: localAnimeId,
              user_id: userId,
              tier: item.tier || null,
              tier_position: item.tier_position !== undefined ? Number(item.tier_position) : 0,
              episodes_watched: Number(item.episodes_watched || 0),
              episodes_total: item.episodes_total || null,
              personal_rating: item.personal_rating ?? null,
              personal_notes: item.personal_notes || '',
              liked_summary: item.liked_summary || '',
              disliked_summary: item.disliked_summary || '',
              wish_different: item.wish_different || '',
              favorite_characters: item.favorite_characters || '',
              favorite_moments: item.favorite_moments || '',
              relationship_notes: item.relationship_notes || '',
              story_notes: item.story_notes || '',
              anilist_id: item.anilist_id || null,
              mal_id: item.mal_id || null,
              anidb_id: item.anidb_id || null,
              tvdb_id: item.tvdb_id || null,
              tmdb_id: item.tmdb_id || null,
              imdb_id: item.imdb_id || null,
              rewatch_count: Number(item.rewatch_count || 0),
            }
          );
          merged += 1;
        }
      } else {
        localAnimeId = await tx.insertReturningId(
          `INSERT INTO anime (
             user_id, title, alt_titles, format, watch_status, tier, tier_position,
             drop_reasons, dropped_at_episode, airing_status, release_year, release_date,
             episodes_watched, episodes_total, seasons_count, current_season, runtime_min,
             genres, tags, user_tags, synopsis, poster_url, banner_url,
             personal_rating, personal_notes, liked_summary, disliked_summary,
             wish_different, favorite_characters, favorite_moments, relationship_notes, story_notes,
             dub_status, dub_source, dub_override, original_language,
             anilist_id, mal_id, anidb_id, tvdb_id, tmdb_id, imdb_id, trakt_id, sequel_id,
             mal_score, anilist_score, imdb_score, external_links,
             rewatch_count, is_enriched, date_added, date_completed
           ) VALUES (
             @user_id, @title, @alt_titles, @format, @watch_status, @tier, @tier_position,
             @drop_reasons, @dropped_at_episode, @airing_status, @release_year, @release_date,
             @episodes_watched, @episodes_total, @seasons_count, @current_season, @runtime_min,
             @genres, @tags, @user_tags, @synopsis, @poster_url, @banner_url,
             @personal_rating, @personal_notes, @liked_summary, @disliked_summary,
             @wish_different, @favorite_characters, @favorite_moments, @relationship_notes, @story_notes,
             @dub_status, @dub_source, @dub_override, @original_language,
             @anilist_id, @mal_id, @anidb_id, @tvdb_id, @tmdb_id, @imdb_id, @trakt_id, @sequel_id,
             @mal_score, @anilist_score, @imdb_score, @external_links,
             @rewatch_count, @is_enriched, @date_added, @date_completed
           )`,
          {
            user_id: userId,
            title: item.title,
            alt_titles: JSON.stringify(item.alt_titles || []),
            format: item.format || 'TV',
            watch_status: item.watch_status || 'wishlist',
            tier: item.tier || null,
            tier_position: Number(item.tier_position || 0),
            drop_reasons: JSON.stringify(item.drop_reasons || []),
            dropped_at_episode: item.dropped_at_episode ?? null,
            airing_status: item.airing_status || 'UNKNOWN',
            release_year: item.release_year || null,
            release_date: item.release_date || null,
            episodes_watched: Number(item.episodes_watched || 0),
            episodes_total: item.episodes_total || null,
            seasons_count: item.seasons_count || null,
            current_season: Number(item.current_season || 1),
            runtime_min: item.runtime_min || null,
            genres: JSON.stringify(item.genres || []),
            tags: JSON.stringify(item.tags || []),
            user_tags: JSON.stringify(item.user_tags || []),
            synopsis: item.synopsis || '',
            poster_url: item.poster_url || null,
            banner_url: item.banner_url || null,
            personal_rating: item.personal_rating ?? null,
            personal_notes: item.personal_notes || '',
            liked_summary: item.liked_summary || '',
            disliked_summary: item.disliked_summary || '',
            wish_different: item.wish_different || '',
            favorite_characters: item.favorite_characters || '',
            favorite_moments: item.favorite_moments || '',
            relationship_notes: item.relationship_notes || '',
            story_notes: item.story_notes || '',
            dub_status: item.dub_status || 'unknown',
            dub_source: item.dub_source || '',
            dub_override: item.dub_override || null,
            original_language: item.original_language || 'Japanese',
            anilist_id: item.anilist_id || null,
            mal_id: item.mal_id || null,
            anidb_id: item.anidb_id || null,
            tvdb_id: item.tvdb_id || null,
            tmdb_id: item.tmdb_id || null,
            imdb_id: item.imdb_id || null,
            trakt_id: item.trakt_id || null,
            sequel_id: item.sequel_id || null,
            mal_score: item.mal_score ?? null,
            anilist_score: item.anilist_score ?? null,
            imdb_score: item.imdb_score ?? null,
            external_links: JSON.stringify(item.external_links || {}),
            rewatch_count: Number(item.rewatch_count || 0),
            is_enriched: item.is_enriched ? 1 : item.anilist_id ? 1 : 0,
            date_added: item.date_added || new Date().toISOString(),
            date_completed: item.date_completed || null,
          }
        );
        added += 1;
        addedIds.push(Number(localAnimeId));
        existingList.push({ ...item, id: localAnimeId });
      }

      if (item.id !== undefined) exportedIdToLocalId.set(String(item.id), localAnimeId);
      exportedIdToLocalId.set(`title:${normalizeTitle(item.title)}`, localAnimeId);

      // Synthesize rewatch sessions from MAL/AniList/Yamtrack rewatch_count if lossless sessions aren't supplied
      if (!losslessBundle && Number(item.rewatch_count || 0) > 0) {
        for (let sNum = 1; sNum <= Number(item.rewatch_count) + 1; sNum += 1) {
          await tx.run(
            `INSERT INTO watch_sessions (user_id, anime_id, session_number, status, started_at, completed_at, rating, episodes_watched, source)
             VALUES (?, ?, ?, 'completed', ?, ?, ?, ?, 'import')
             ON CONFLICT(user_id, anime_id, session_number) DO NOTHING`,
            userId,
            localAnimeId,
            sNum,
            sNum === 1 ? item.date_added || null : null,
            sNum === 1 ? item.date_completed || null : null,
            item.personal_rating ?? null,
            Number(item.episodes_total || item.episodes_watched || 0)
          );
          sessionsRestored += 1;
        }
      }
    }

    // 3. Restore lossless watch_sessions, episodes_progress, sub_ratings, feedback, dealbreakers, tasteProfile
    if (losslessBundle) {
      const resolveLocalAnime = (ref) =>
        exportedIdToLocalId.get(String(ref.anime_id)) ||
        (ref.anime_title ? exportedIdToLocalId.get(`title:${normalizeTitle(ref.anime_title)}`) : null);

      for (const s of losslessBundle.watchSessions || []) {
        const localId = resolveLocalAnime(s);
        if (!localId) continue;
        await tx.run(
          `INSERT INTO watch_sessions (
             user_id, anime_id, session_number, status, started_at, completed_at,
             rating, notes, episodes_watched, source
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(user_id, anime_id, session_number) DO UPDATE SET
             status = excluded.status,
             started_at = COALESCE(watch_sessions.started_at, excluded.started_at),
             completed_at = COALESCE(watch_sessions.completed_at, excluded.completed_at),
             rating = COALESCE(excluded.rating, watch_sessions.rating),
             notes = CASE WHEN watch_sessions.notes = '' THEN excluded.notes ELSE watch_sessions.notes END,
             episodes_watched = CASE WHEN excluded.episodes_watched > watch_sessions.episodes_watched THEN excluded.episodes_watched ELSE watch_sessions.episodes_watched END`,
          userId,
          localId,
          Number(s.session_number || 1),
          s.status || 'completed',
          s.started_at || null,
          s.completed_at || null,
          s.rating ?? null,
          s.notes || '',
          Number(s.episodes_watched || 0),
          s.source || 'import'
        );
        sessionsRestored += 1;
      }

      for (const ep of losslessBundle.episodesProgress || []) {
        const localId = resolveLocalAnime(ep);
        if (!localId) continue;
        await tx.run(
          `INSERT INTO episodes_progress (
             anime_id, season_number, episode_number, episode_title, watched, watched_at, rating, rated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(anime_id, season_number, episode_number) DO UPDATE SET
             watched = CASE WHEN episodes_progress.watched = 1 OR excluded.watched = 1 THEN 1 ELSE 0 END,
             watched_at = COALESCE(episodes_progress.watched_at, excluded.watched_at),
             rating = COALESCE(episodes_progress.rating, excluded.rating),
             rated_at = COALESCE(episodes_progress.rated_at, excluded.rated_at)`,
          localId,
          Number(ep.season_number ?? 1),
          Number(ep.episode_number),
          ep.episode_title || '',
          ep.watched ? 1 : 0,
          ep.watched_at || null,
          ep.rating ?? null,
          ep.rated_at || null
        );
      }

      const affectedForWeighted = new Set();
      for (const sr of losslessBundle.subRatings || []) {
        const localId = resolveLocalAnime(sr);
        const tplInfo =
          templateKeyMap.get(String(sr.template_id)) || templateKeyMap.get(String(sr.template_name));
        if (!localId || !tplInfo) continue;
        const localCritId = tplInfo.critKeyToId.get(sr.key || sr.criterion_key);
        if (!localCritId) continue;
        await tx.run(
          `INSERT INTO anime_sub_ratings (user_id, anime_id, template_id, criterion_id, score, note, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, datetime('now'))
           ON CONFLICT(user_id, anime_id, template_id, criterion_id) DO UPDATE SET
             score = excluded.score,
             note = excluded.note,
             updated_at = datetime('now')`,
          userId,
          localId,
          tplInfo.localTemplateId,
          localCritId,
          sr.score ?? null,
          sr.note || ''
        );
        affectedForWeighted.add(`${localId}:${tplInfo.localTemplateId}`);
        subRatingsRestored += 1;
      }

      for (const fb of losslessBundle.recommendationFeedback || []) {
        const localId = fb.anime_id ? resolveLocalAnime(fb) : null;
        const targetKey = localId
          ? `anime:${localId}`
          : fb.anilist_id
          ? `anilist:${Number(fb.anilist_id)}`
          : `title:${String(fb.title || '').trim().toLowerCase() || 'unknown'}`;
        await tx.run(
          `INSERT INTO recommendation_feedback (
             user_id, anime_id, anilist_id, target_key, title, feedback_type, reason_note, context_json, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
           ON CONFLICT(user_id, target_key) DO UPDATE SET
             anime_id = COALESCE(excluded.anime_id, recommendation_feedback.anime_id),
             anilist_id = COALESCE(excluded.anilist_id, recommendation_feedback.anilist_id),
             title = COALESCE(NULLIF(excluded.title, ''), recommendation_feedback.title),
             feedback_type = excluded.feedback_type,
             reason_note = excluded.reason_note,
             context_json = excluded.context_json,
             updated_at = datetime('now')`,
          userId,
          localId || null,
          fb.anilist_id ? Number(fb.anilist_id) : null,
          targetKey,
          fb.title || '',
          fb.feedback_type,
          fb.reason_note || '',
          JSON.stringify(fb.context || {})
        );
      }

      // Restore watch_history idempotently (v7.0 lossless)
      for (const wh of losslessBundle.watchHistory || []) {
        const localId = resolveLocalAnime(wh);
        if (!localId) continue;
        await tx.run(
          `INSERT INTO watch_history (
             user_id, anime_id, session_number, media_id, season_number, episode_number,
             provider, server_id, library_id, external_item_id, completed,
             playback_position_sec, duration_sec, progress_pct, play_count,
             first_watched_at, last_watched_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
           ON CONFLICT(user_id, media_id, season_number, episode_number, session_number, provider, server_id)
           DO UPDATE SET
             completed = CASE WHEN watch_history.completed = 1 OR excluded.completed = 1 THEN 1 ELSE 0 END,
             progress_pct = CASE WHEN excluded.progress_pct > watch_history.progress_pct THEN excluded.progress_pct ELSE watch_history.progress_pct END,
             first_watched_at = COALESCE(watch_history.first_watched_at, excluded.first_watched_at),
             last_watched_at = COALESCE(excluded.last_watched_at, watch_history.last_watched_at),
             updated_at = datetime('now')`,
          userId,
          localId,
          Number(wh.session_number || 1),
          String(wh.media_id || `anime:${localId}`),
          Number(wh.season_number ?? 1),
          Number(wh.episode_number ?? 1),
          String(wh.provider || 'import'),
          String(wh.server_id || ''),
          String(wh.library_id || ''),
          wh.external_item_id ? String(wh.external_item_id) : null,
          wh.completed ? 1 : 0,
          Number(wh.playback_position_sec || 0),
          Number(wh.duration_sec || 0),
          Number(wh.progress_pct || 0),
          Number(wh.play_count || 1),
          wh.first_watched_at || null,
          wh.last_watched_at || null
        );
        watchHistoryRestored += 1;
      }

      // Restore journal_entries (v7.0 lossless)
      if (Array.isArray(losslessBundle.journalEntries) && (await tx.tableExists('journal_entries'))) {
        for (const je of losslessBundle.journalEntries) {
          const localId = je.anime_id || je.anime_title ? resolveLocalAnime(je) : null;
          const dup = await tx.get(
            `SELECT id FROM journal_entries
             WHERE user_id = ? AND COALESCE(anime_id, 0) = COALESCE(?, 0)
               AND COALESCE(episode_number, -1) = COALESCE(?, -1)
               AND title = ? AND body = ?
             LIMIT 1`,
            userId,
            localId || null,
            je.episode_number ?? null,
            je.title || '',
            je.body || ''
          );
          if (dup) continue;
          await tx.run(
            `INSERT INTO journal_entries (
               user_id, anime_id, episode_number, title, body, mood_tag, has_spoiler,
               favorite_scene, favorite_character, entry_type, watched_date, created_at, updated_at
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, COALESCE(?, datetime('now')), datetime('now'))`,
            userId,
            localId || null,
            je.episode_number !== undefined && je.episode_number !== null ? Number(je.episode_number) : null,
            je.title || '',
            je.body || '',
            je.mood_tag || '',
            je.has_spoiler ? 1 : 0,
            je.favorite_scene || '',
            je.favorite_character || '',
            je.entry_type || 'reflection',
            je.watched_date || null,
            je.created_at || null
          );
          journalRestored += 1;
        }
      }

      // Restore custom_lists & custom_list_items (v7.0 lossless)
      if (Array.isArray(losslessBundle.customLists) && (await tx.tableExists('custom_lists'))) {
        for (const cl of losslessBundle.customLists) {
          if (!cl?.name) continue;
          let existingListRow = await tx.get(
            'SELECT id FROM custom_lists WHERE user_id = ? AND LOWER(name) = LOWER(?) LIMIT 1',
            userId,
            cl.name
          );
          let localListId;
          if (existingListRow) {
            localListId = Number(existingListRow.id);
          } else {
            localListId = await tx.insertReturningId(
              `INSERT INTO custom_lists (user_id, name, description, icon, color, is_smart, smart_rules_json, sort_order)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
              userId,
              cl.name,
              cl.description || '',
              cl.icon || 'bookmark',
              cl.color || 'violet',
              cl.is_smart ? 1 : 0,
              typeof cl.smart_rules_json === 'string' ? cl.smart_rules_json : JSON.stringify(cl.smart_rules_json || {}),
              Number(cl.sort_order || 0)
            );
            listsRestored += 1;
          }
          for (const it of cl.items || []) {
            const localAnimeIdForList = resolveLocalAnime(it);
            if (!localAnimeIdForList) continue;
            await tx.run(
              `INSERT INTO custom_list_items (list_id, anime_id, position, note)
               VALUES (?, ?, ?, ?)
               ON CONFLICT(list_id, anime_id) DO NOTHING`,
              localListId,
              localAnimeIdForList,
              Number(it.position || 0),
              it.note || ''
            );
          }
        }
      }

      // Restore user_goals (v7.0 lossless)
      if (Array.isArray(losslessBundle.goals) && (await tx.tableExists('user_goals'))) {
        for (const g of losslessBundle.goals) {
          if (!g?.title) continue;
          const dupGoal = await tx.get(
            'SELECT id FROM user_goals WHERE user_id = ? AND title = ? AND goal_type = ? AND COALESCE(year, 0) = COALESCE(?, 0) LIMIT 1',
            userId,
            g.title,
            g.goal_type || 'completed_count',
            g.year ?? null
          );
          if (dupGoal) continue;
          await tx.run(
            `INSERT INTO user_goals (user_id, title, goal_type, target_value, year, season, deadline, completed_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
            userId,
            g.title,
            g.goal_type || 'anime_completed',
            Number(g.target_value ?? g.target_count ?? 12),
            g.year ?? null,
            g.season ?? null,
            g.deadline ?? null,
            g.completed_at ?? null
          );
          goalsRestored += 1;
        }
      }

      // Restore user_inferred_preferences (v7.0 lossless)
      if (Array.isArray(losslessBundle.inferredPreferences) && (await tx.tableExists('user_inferred_preferences'))) {
        for (const pref of losslessBundle.inferredPreferences) {
          if (!pref?.pref_key) continue;
          await tx.run(
            `INSERT INTO user_inferred_preferences (
               user_id, pref_key, label, strength, polarity, confidence, source_count,
               contradiction_note, edited_by_user, dismissed, updated_at
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
             ON CONFLICT(user_id, pref_key) DO UPDATE SET
               label = excluded.label,
               strength = excluded.strength,
               polarity = excluded.polarity,
               confidence = excluded.confidence,
               edited_by_user = excluded.edited_by_user,
               dismissed = excluded.dismissed,
               updated_at = datetime('now')`,
            userId,
            pref.pref_key,
            pref.label || pref.pref_key,
            pref.strength || 'moderate',
            Number(pref.polarity ?? 1),
            Number(pref.confidence ?? 0.65),
            Number(pref.source_count ?? 1),
            pref.contradiction_note || '',
            pref.edited_by_user ? 1 : 0,
            pref.dismissed ? 1 : 0
          );
        }
      }

      // Restore per-user canonical & episode mapping overrides (v7.0 lossless)
      if (Array.isArray(losslessBundle.userCanonicalOverrides) && (await tx.tableExists('user_canonical_overrides'))) {
        for (const uco of losslessBundle.userCanonicalOverrides) {
          const localId = resolveLocalAnime(uco);
          if (!localId) continue;
          await tx.run(
            `INSERT INTO user_canonical_overrides (
               user_id, anime_id, anilist_id, mal_id, anidb_id, tvdb_id, tmdb_id, imdb_id,
               sonarr_series_id, default_tvdb_season, tvdb_episode_offset, notes, updated_at
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
             ON CONFLICT(user_id, anime_id) DO UPDATE SET
               default_tvdb_season = COALESCE(excluded.default_tvdb_season, user_canonical_overrides.default_tvdb_season),
               tvdb_episode_offset = COALESCE(excluded.tvdb_episode_offset, user_canonical_overrides.tvdb_episode_offset),
               notes = excluded.notes,
               updated_at = datetime('now')`,
            userId,
            localId,
            uco.anilist_id ?? null,
            uco.mal_id ?? null,
            uco.anidb_id ?? null,
            uco.tvdb_id ?? null,
            uco.tmdb_id ?? null,
            uco.imdb_id ?? null,
            uco.sonarr_series_id ?? null,
            uco.default_tvdb_season ?? null,
            uco.tvdb_episode_offset ?? null,
            uco.notes || ''
          );
          overridesRestored += 1;
        }
      }

      if (Array.isArray(losslessBundle.userEpisodeMappingOverrides) && (await tx.tableExists('user_episode_mapping_overrides'))) {
        for (const ueo of losslessBundle.userEpisodeMappingOverrides) {
          const localId = resolveLocalAnime(ueo);
          if (!localId) continue;
          await tx.run(
            `INSERT INTO user_episode_mapping_overrides (
               user_id, anime_id, provider, canonical_season, canonical_episode,
               external_season, external_episode, absolute_episode, episode_type,
               episode_title, air_date, notes, updated_at
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
             ON CONFLICT(user_id, anime_id, provider, canonical_season, canonical_episode) DO UPDATE SET
               external_season = excluded.external_season,
               external_episode = excluded.external_episode,
               absolute_episode = excluded.absolute_episode,
               episode_type = excluded.episode_type,
               notes = excluded.notes,
               updated_at = datetime('now')`,
            userId,
            localId,
            ueo.provider || 'tvdb',
            Number(ueo.canonical_season ?? 1),
            Number(ueo.canonical_episode ?? 1),
            Number(ueo.external_season ?? 1),
            Number(ueo.external_episode ?? 1),
            ueo.absolute_episode ?? null,
            ueo.episode_type || 'regular',
            ueo.episode_title || '',
            ueo.air_date || null,
            ueo.notes || ''
          );
          overridesRestored += 1;
        }
      }

      // Restore safe portable user profile display/appearance preferences (NEVER passwords/roles)
      if (losslessBundle.user && typeof losslessBundle.user === 'object') {
        const u = losslessBundle.user;
        await tx
          .run(
            `UPDATE users SET
               bio = CASE WHEN COALESCE(bio, '') = '' AND ? != '' THEN ? ELSE bio END,
               profile_theme = COALESCE(?, profile_theme),
               accent_color = COALESCE(?, accent_color),
               language = COALESCE(?, language),
               timezone = COALESCE(?, timezone),
               display_prefs = COALESCE(?, display_prefs),
               privacy_prefs = COALESCE(?, privacy_prefs),
               notification_prefs = COALESCE(?, notification_prefs)
             WHERE id = ?`,
            String(u.bio || ''),
            String(u.bio || ''),
            u.profile_theme || null,
            u.accent_color || null,
            u.language || null,
            u.timezone || null,
            u.display_prefs ? JSON.stringify(u.display_prefs) : null,
            u.privacy_prefs ? JSON.stringify(u.privacy_prefs) : null,
            u.notification_prefs ? JSON.stringify(u.notification_prefs) : null,
            userId
          )
          .catch(() => {});
      }

      // Queue weighted recomputes after commit
      losslessBundle._affectedWeighted = [...affectedForWeighted];
    }

    const summaryObj = {
      format,
      conflictStrategy,
      totalRows: items.length,
      animeImported: added,
      animeUpdated: updated + merged,
      added,
      updated,
      merged,
      skipped,
      sessionsRestored,
      subRatingsRestored,
      templatesRestored,
      journalRestored,
      listsRestored,
      goalsRestored,
      watchHistoryRestored,
      overridesRestored,
      errors,
    };

    batchId = await tx.insertReturningId(
      `INSERT INTO import_batches (
         user_id, format, filename, added_ids_json, previous_snapshots_json
       ) VALUES (?, ?, ?, ?, ?)`,
      userId,
      format,
      filename,
      JSON.stringify(addedIds),
      JSON.stringify(previousSnapshots)
    );

    await tx.run(
      `INSERT INTO import_history (
         user_id, filename, imported_at, total_rows, anime_imported,
         anime_updated, non_anime_excluded, episodes_imported, summary_json
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      userId,
      filename,
      new Date().toISOString(),
      items.length,
      added,
      updated + merged,
      skipped,
      sessionsRestored,
      JSON.stringify({ ...summaryObj, batchId })
    );
  });

  // Post-transaction recomputes (dealbreakers, tasteProfile, weighted scores, rewatch counts)
  if (losslessBundle) {
    if (losslessBundle.dealbreakers) {
      await updateUserDealbreakers(userId, losslessBundle.dealbreakers).catch(() => {});
    }
    if (losslessBundle.tasteProfile?.explicit_preferences) {
      await saveUserTasteProfile(userId, losslessBundle.tasteProfile.explicit_preferences).catch(() => {});
    }
    for (const pair of losslessBundle._affectedWeighted || []) {
      const [aid, tid] = pair.split(':').map(Number);
      await recomputeAnimeWeightedScore(userId, aid, tid).catch(() => {});
    }
    for (const localId of new Set(exportedIdToLocalId.values())) {
      await recomputeAnimeRewatchCount(userId, localId).catch(() => {});
    }
  }

  const preservedNotes = items.filter((it) => it?.personal_notes || it?.liked_summary || it?.disliked_summary).length;
  const preservedRatings = items.filter((it) => it?.personal_rating !== null && it?.personal_rating !== undefined).length;
  const matchedRecords = updated + merged;
  const unmatchedRecords = added;

  emitAppEvent('import.completed', {
    userId,
    payload: {
      batchId,
      format,
      filename,
      added,
      updated,
      merged,
      skipped,
      totalRows: items.length,
    },
  }).catch(() => {});

  return {
    ok: true,
    batchId,
    format,
    conflictStrategy,
    totalRows: items.length,
    animeImported: added,
    animeUpdated: updated + merged,
    added,
    updated,
    merged,
    skipped,
    matchedRecords,
    unmatchedRecords,
    preservedNotes,
    preservedRatings,
    sessionsRestored,
    subRatingsRestored,
    templatesRestored,
    journalRestored,
    listsRestored,
    goalsRestored,
    watchHistoryRestored,
    overridesRestored,
    errors,
  };
}

export async function listImportBatches(userId, limit = 20) {
  const rows = await db.all(
    `SELECT id, format, filename, added_ids_json, previous_snapshots_json, rolled_back, created_at, rolled_back_at
     FROM import_batches
     WHERE user_id = ?
     ORDER BY id DESC
     LIMIT ?`,
    userId,
    Math.min(50, Math.max(1, Number(limit) || 20))
  );
  return rows.map((r) => {
    let addedCount = 0;
    let modifiedCount = 0;
    try {
      addedCount = JSON.parse(r.added_ids_json || '[]').length;
      modifiedCount = JSON.parse(r.previous_snapshots_json || '[]').length;
    } catch {
      // ignore parse issues
    }
    return {
      id: Number(r.id),
      format: r.format,
      filename: r.filename,
      added_count: addedCount,
      modified_count: modifiedCount,
      rolled_back: Boolean(r.rolled_back),
      created_at: r.created_at,
      rolled_back_at: r.rolled_back_at,
    };
  });
}

/**
 * Non-destructively rolls back an import batch: deletes rows added by that batch
 * and restores prior snapshots of rows that were modified during that batch.
 */
export async function rollbackImportBatch(userId, batchId) {
  const batch = await db.get(
    `SELECT * FROM import_batches WHERE id = ? AND user_id = ?`,
    Number(batchId),
    userId
  );
  if (!batch) throw new Error('Import batch not found.');
  if (Number(batch.rolled_back) === 1) {
    throw new Error('This import batch has already been rolled back.');
  }

  const addedIds = JSON.parse(batch.added_ids_json || '[]');
  const prevSnapshots = JSON.parse(batch.previous_snapshots_json || '[]');
  let removedCount = 0;
  let restoredCount = 0;

  await db.transaction(async (tx) => {
    for (const aid of addedIds) {
      const res = await tx.run('DELETE FROM anime WHERE id = ? AND user_id = ?', Number(aid), userId);
      if (res.changes > 0) removedCount += 1;
    }

    for (const prev of prevSnapshots) {
      if (!prev?.id) continue;
      const res = await tx.run(
        `UPDATE anime SET
           watch_status = @watch_status,
           tier = @tier,
           tier_position = @tier_position,
           episodes_watched = @episodes_watched,
           episodes_total = @episodes_total,
           personal_rating = @personal_rating,
           personal_notes = @personal_notes,
           liked_summary = @liked_summary,
           disliked_summary = @disliked_summary,
           wish_different = @wish_different,
           favorite_characters = @favorite_characters,
           favorite_moments = @favorite_moments,
           relationship_notes = @relationship_notes,
           story_notes = @story_notes,
           anilist_id = @anilist_id,
           mal_id = @mal_id,
           anidb_id = @anidb_id,
           tvdb_id = @tvdb_id,
           tmdb_id = @tmdb_id,
           imdb_id = @imdb_id,
           rewatch_count = @rewatch_count,
           updated_at = datetime('now')
         WHERE id = @id AND user_id = @user_id`,
        {
          id: Number(prev.id),
          user_id: userId,
          watch_status: prev.watch_status || 'wishlist',
          tier: prev.tier ?? null,
          tier_position: prev.tier_position ?? null,
          episodes_watched: Number(prev.episodes_watched || 0),
          episodes_total: prev.episodes_total ?? null,
          personal_rating: prev.personal_rating ?? null,
          personal_notes: prev.personal_notes || '',
          liked_summary: prev.liked_summary || '',
          disliked_summary: prev.disliked_summary || '',
          wish_different: prev.wish_different || '',
          favorite_characters: prev.favorite_characters || '',
          favorite_moments: prev.favorite_moments || '',
          relationship_notes: prev.relationship_notes || '',
          story_notes: prev.story_notes || '',
          anilist_id: prev.anilist_id ?? null,
          mal_id: prev.mal_id ?? null,
          anidb_id: prev.anidb_id ?? null,
          tvdb_id: prev.tvdb_id ?? null,
          tmdb_id: prev.tmdb_id ?? null,
          imdb_id: prev.imdb_id ?? null,
          rewatch_count: Number(prev.rewatch_count || 0),
        }
      );
      if (res.changes > 0) restoredCount += 1;
    }

    await tx.run(
      `UPDATE import_batches SET rolled_back = 1, rolled_back_at = datetime('now') WHERE id = ? AND user_id = ?`,
      Number(batchId),
      userId
    );
  });

  return { ok: true, batchId: Number(batchId), removedCount, restoredCount };
}
