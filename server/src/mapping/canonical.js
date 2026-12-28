import { XMLParser } from 'fast-xml-parser';
import db, { safeJsonParse } from '../db.js';
import { rateLimitedFetch } from '../metadata/cache.js';

const FRIBB_ANIME_LIST_URL =
  process.env.FRIBB_ANIME_LIST_URL ||
  'https://raw.githubusercontent.com/Fribb/anime-lists/master/anime-list-full.json';
const ANIME_LIST_XML_URL =
  process.env.ANIME_LIST_XML_URL ||
  'https://raw.githubusercontent.com/Anime-Lists/anime-lists/master/anime-list-full.xml';

/**
 * Built-in verified baseline cross-references for notoriously tricky split-cour,
 * multi-season, and OVA/special anime so mapping works accurately even 100% offline.
 */
const BUILTIN_CROSSREF_SEED = [
  // Attack on Titan (split-cour Season 3 Part 2 & Season 4 Part 2)
  { anilist_id: 16498, mal_id: 16498, anidb_id: 9541, tvdb_id: 267440, default_tvdb_season: 1, episode_offset: 0, media_type: 'TV', title_hint: 'Attack on Titan' },
  { anilist_id: 20958, mal_id: 25777, anidb_id: 10944, tvdb_id: 267440, default_tvdb_season: 2, episode_offset: 0, media_type: 'TV', title_hint: 'Attack on Titan Season 2' },
  { anilist_id: 99147, mal_id: 35760, anidb_id: 13241, tvdb_id: 267440, default_tvdb_season: 3, episode_offset: 0, media_type: 'TV', title_hint: 'Attack on Titan Season 3' },
  { anilist_id: 104578, mal_id: 38524, anidb_id: 14444, tvdb_id: 267440, default_tvdb_season: 3, episode_offset: 12, media_type: 'TV', title_hint: 'Attack on Titan Season 3 Part 2' },
  { anilist_id: 110277, mal_id: 40028, anidb_id: 14977, tvdb_id: 267440, default_tvdb_season: 4, episode_offset: 0, media_type: 'TV', title_hint: 'Attack on Titan Final Season' },
  { anilist_id: 131681, mal_id: 48583, anidb_id: 16177, tvdb_id: 267440, default_tvdb_season: 4, episode_offset: 16, media_type: 'TV', title_hint: 'Attack on Titan Final Season Part 2' },
  // Spy x Family (split-cour Season 1 Part 2)
  { anilist_id: 140960, mal_id: 50265, anidb_id: 16947, tvdb_id: 405920, default_tvdb_season: 1, episode_offset: 0, media_type: 'TV', title_hint: 'SPY x FAMILY' },
  { anilist_id: 142838, mal_id: 50602, anidb_id: 17061, tvdb_id: 405920, default_tvdb_season: 1, episode_offset: 12, media_type: 'TV', title_hint: 'SPY x FAMILY Cour 2' },
  { anilist_id: 158927, mal_id: 53887, anidb_id: 17767, tvdb_id: 405920, default_tvdb_season: 2, episode_offset: 0, media_type: 'TV', title_hint: 'SPY x FAMILY Season 2' },
  // 86 Eighty-Six (split-cour Part 2)
  { anilist_id: 116589, mal_id: 41457, anidb_id: 15441, tvdb_id: 378177, default_tvdb_season: 1, episode_offset: 0, media_type: 'TV', title_hint: '86 EIGHTY-SIX' },
  { anilist_id: 131586, mal_id: 48569, anidb_id: 16173, tvdb_id: 378177, default_tvdb_season: 1, episode_offset: 11, media_type: 'TV', title_hint: '86 EIGHTY-SIX Part 2' },
  // Mushoku Tensei (split cours S1P2 & S2P2)
  { anilist_id: 108465, mal_id: 39535, anidb_id: 14758, tvdb_id: 371310, default_tvdb_season: 1, episode_offset: 0, media_type: 'TV', title_hint: 'Mushoku Tensei' },
  { anilist_id: 127720, mal_id: 45576, anidb_id: 15954, tvdb_id: 371310, default_tvdb_season: 1, episode_offset: 11, media_type: 'TV', title_hint: 'Mushoku Tensei Part 2' },
  { anilist_id: 146065, mal_id: 51179, anidb_id: 17240, tvdb_id: 371310, default_tvdb_season: 2, episode_offset: 0, media_type: 'TV', title_hint: 'Mushoku Tensei Season 2' },
  { anilist_id: 166873, mal_id: 55888, anidb_id: 18116, tvdb_id: 371310, default_tvdb_season: 2, episode_offset: 12, media_type: 'TV', title_hint: 'Mushoku Tensei Season 2 Part 2' },
  // Re:Zero (S2 split cour + OVA)
  { anilist_id: 21355, mal_id: 31240, anidb_id: 11370, tvdb_id: 305089, default_tvdb_season: 1, episode_offset: 0, media_type: 'TV', title_hint: 'Re:ZERO' },
  { anilist_id: 108632, mal_id: 39587, anidb_id: 14784, tvdb_id: 305089, default_tvdb_season: 2, episode_offset: 0, media_type: 'TV', title_hint: 'Re:ZERO Season 2' },
  { anilist_id: 119661, mal_id: 42203, anidb_id: 15602, tvdb_id: 305089, default_tvdb_season: 2, episode_offset: 13, media_type: 'TV', title_hint: 'Re:ZERO Season 2 Part 2' },
  { anilist_id: 100049, mal_id: 36286, anidb_id: 13433, tvdb_id: 305089, default_tvdb_season: 0, episode_offset: 0, media_type: 'OVA', title_hint: 'Re:ZERO Memory Snow OVA' },
  // Kaguya-sama + OVA
  { anilist_id: 101921, mal_id: 37999, anidb_id: 14111, tvdb_id: 356078, default_tvdb_season: 1, episode_offset: 0, media_type: 'TV', title_hint: 'Kaguya-sama: Love is War' },
  { anilist_id: 112641, mal_id: 40591, anidb_id: 15207, tvdb_id: 356078, default_tvdb_season: 2, episode_offset: 0, media_type: 'TV', title_hint: 'Kaguya-sama: Love is War?' },
  { anilist_id: 125367, mal_id: 43608, anidb_id: 15810, tvdb_id: 356078, default_tvdb_season: 3, episode_offset: 0, media_type: 'TV', title_hint: 'Kaguya-sama: Love is War -Ultra Romantic-' },
  { anilist_id: 125368, mal_id: 43609, anidb_id: 15811, tvdb_id: 356078, default_tvdb_season: 0, episode_offset: 0, media_type: 'OVA', title_hint: 'Kaguya-sama: Love is War OVA' },
  // Frieren
  { anilist_id: 154587, mal_id: 52991, anidb_id: 17617, tvdb_id: 424536, default_tvdb_season: 1, episode_offset: 0, media_type: 'TV', title_hint: "Frieren: Beyond Journey's End" },
  // Horimiya + The Missing Pieces
  { anilist_id: 124080, mal_id: 42897, anidb_id: 15734, tvdb_id: 388504, default_tvdb_season: 1, episode_offset: 0, media_type: 'TV', title_hint: 'Horimiya' },
  { anilist_id: 163132, mal_id: 54856, anidb_id: 17946, tvdb_id: 388504, default_tvdb_season: 2, episode_offset: 0, media_type: 'TV', title_hint: 'Horimiya: The Missing Pieces' },
];

export function normalizeCompareTitle(str) {
  return String(str || '')
    .toLowerCase()
    .replace(/['’`":;!?.,\-_()[\]/\\]/g, ' ')
    .replace(/\b(the|a|an|season|part|cour)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function tokenJaccard(a, b) {
  const sa = new Set(normalizeCompareTitle(a).split(' ').filter(Boolean));
  const sb = new Set(normalizeCompareTitle(b).split(' ').filter(Boolean));
  if (!sa.size || !sb.size) return 0;
  let inter = 0;
  for (const t of sa) if (sb.has(t)) inter += 1;
  return inter / new Set([...sa, ...sb]).size;
}

/**
 * Infers season / split-cour / OVA / special heuristics from title & format when no explicit crossref exists.
 */
export function inferSeasonAndCourHints(anime) {
  const title = String(anime.title || '');
  const alt = Array.isArray(anime.alt_titles) ? anime.alt_titles.join(' ') : '';
  const combined = `${title} ${alt}`;
  const fmt = String(anime.format || 'TV').toUpperCase();

  if (['OVA', 'ONA', 'SPECIAL'].includes(fmt)) {
    return {
      episodeType: fmt.toLowerCase(),
      inferredTvdbSeason: 0,
      inferredEpisodeOffset: 0,
      isSplitCour: false,
      reason: `Format ${fmt} maps to Specials (Season 0) by default`,
    };
  }
  if (fmt === 'MOVIE') {
    return {
      episodeType: 'movie',
      inferredTvdbSeason: 0,
      inferredEpisodeOffset: 0,
      isSplitCour: false,
      reason: 'Movie entry',
    };
  }

  let season = Number(anime.media_season_number || 0) || 1;
  const seasonMatch =
    combined.match(/\bseason\s*(\d+)\b/i) ||
    combined.match(/\b(\d+)(?:nd|rd|th)\s+season\b/i) ||
    combined.match(/\bS(\d+)\b/);
  if (seasonMatch) {
    season = Math.max(1, Number(seasonMatch[1]));
  } else if (/\bfinal\s+season\b/i.test(combined) && anime.seasons_count) {
    season = Math.max(1, Number(anime.seasons_count));
  }

  const partMatch = combined.match(/\b(?:part|cour)\s*(\d+)\b/i);
  const partNum = partMatch ? Number(partMatch[1]) : 1;
  const isSplitCour = partNum >= 2;
  const defaultOffset = isSplitCour ? (partNum - 1) * 12 : 0;

  return {
    episodeType: 'regular',
    inferredTvdbSeason: season,
    inferredEpisodeOffset: defaultOffset,
    isSplitCour,
    partNumber: partNum,
    reason: isSplitCour
      ? `Detected split cour (Season ${season}, Part/Cour ${partNum})`
      : season > 1
      ? `Detected Season ${season}`
      : 'Default Season 1',
  };
}

export async function ensureBuiltinCrossrefSeed() {
  const countRow = await db.get('SELECT COUNT(*) as c FROM anime_id_crossref');
  if (Number(countRow?.c || 0) > 0) return { seeded: 0 };

  await db.transaction(async (tx) => {
    for (const item of BUILTIN_CROSSREF_SEED) {
      await tx.run(
        `INSERT INTO anime_id_crossref (
           anilist_id, mal_id, anidb_id, tvdb_id, default_tvdb_season,
           episode_offset, media_type, title_hint, mapping_rules_json, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, '[]', datetime('now'))`,
        item.anilist_id,
        item.mal_id,
        item.anidb_id,
        item.tvdb_id,
        item.default_tvdb_season,
        item.episode_offset,
        item.media_type,
        item.title_hint
      );
    }
  });
  return { seeded: BUILTIN_CROSSREF_SEED.length };
}

/**
 * Refreshes local anime_id_crossref cache from community Fribb JSON + anime-list-full.xml
 * in a background job so lookups are 100% local and instant during runtime.
 */
export async function syncCommunityMappingDataset() {
  await ensureBuiltinCrossrefSeed();
  let fribbCount = 0;
  let xmlOffsetsMerged = 0;

  // 1. Parse anime-list-full.xml for anidb -> tvdb season & episodeoffset rules
  const anidbRules = new Map();
  try {
    const xmlRes = await rateLimitedFetch('fribb', ANIME_LIST_XML_URL, {}, { maxRetries: 1, timeoutMs: 20000 });
    if (xmlRes.ok) {
      const xmlText = await xmlRes.text();
      const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '@_' });
      const parsed = parser.parse(xmlText);
      const list = parsed?.['anime-list']?.anime || [];
      const arr = Array.isArray(list) ? list : [list];
      for (const node of arr) {
        const anidbId = Number(node['@_anidbid']);
        if (!Number.isFinite(anidbId)) continue;
        const tvdbId = Number(node['@_tvdbid']);
        const defaultSeasonRaw = node['@_defaulttvdbseason'];
        const defaultSeason =
          defaultSeasonRaw === 'a'
            ? null
            : Number.isFinite(Number(defaultSeasonRaw))
            ? Number(defaultSeasonRaw)
            : null;
        const offset = Number.isFinite(Number(node['@_episodeoffset'])) ? Number(node['@_episodeoffset']) : 0;
        const rawMappings = node?.['mapping-list']?.mapping;
        const mappingArr = rawMappings ? (Array.isArray(rawMappings) ? rawMappings : [rawMappings]) : [];
        const rules = mappingArr.map((m) => ({
          anidbSeason: Number(m['@_anidbseason'] ?? 1),
          tvdbSeason: Number(m['@_tvdbseason'] ?? (defaultSeason ?? 1)),
          start: Number(m['@_start'] ?? 1),
          end: Number(m['@_end'] ?? 0) || null,
          offset: Number(m['@_offset'] ?? 0),
          text: typeof m['#text'] === 'string' ? m['#text'] : '',
        }));
        anidbRules.set(anidbId, {
          tvdb_id: Number.isFinite(tvdbId) ? tvdbId : null,
          default_tvdb_season: defaultSeason,
          episode_offset: offset,
          rules,
        });
      }
      xmlOffsetsMerged = anidbRules.size;
    }
  } catch {
    // Non-fatal: continue with Fribb / builtin dataset
  }

  // 2. Fetch Fribb anime-list-full.json
  try {
    const res = await rateLimitedFetch('fribb', FRIBB_ANIME_LIST_URL, {}, { maxRetries: 1, timeoutMs: 20000 });
    if (res.ok) {
      const entries = await res.json();
      if (Array.isArray(entries) && entries.length > 0) {
        await db.transaction(async (tx) => {
          await tx.run('DELETE FROM anime_id_crossref');
          for (const e of entries) {
            const anidbId = Number(e.anidb_id) || null;
            const xmlRule = anidbId ? anidbRules.get(anidbId) : null;
            const tvdbId = Number(e.thetvdb_id) || xmlRule?.tvdb_id || null;
            await tx.run(
              `INSERT INTO anime_id_crossref (
                 anilist_id, mal_id, anidb_id, tvdb_id, tmdb_id, imdb_id,
                 default_tvdb_season, episode_offset, media_type, title_hint, mapping_rules_json, updated_at
               ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))`,
              Number(e.anilist_id) || null,
              Number(e.mal_id) || null,
              anidbId,
              tvdbId,
              e.themoviedb_id ? String(e.themoviedb_id) : null,
              e.imdb_id ? String(e.imdb_id) : null,
              xmlRule?.default_tvdb_season ?? null,
              xmlRule?.episode_offset ?? 0,
              e.type ? String(e.type).toUpperCase() : null,
              '',
              JSON.stringify(xmlRule?.rules || [])
            );
            fribbCount += 1;
          }
          // Ensure builtin verified entries exist if not present
          for (const item of BUILTIN_CROSSREF_SEED) {
            const exists = await tx.get(
              'SELECT id FROM anime_id_crossref WHERE anilist_id = ? LIMIT 1',
              item.anilist_id
            );
            if (!exists) {
              await tx.run(
                `INSERT INTO anime_id_crossref (
                   anilist_id, mal_id, anidb_id, tvdb_id, default_tvdb_season,
                   episode_offset, media_type, title_hint, mapping_rules_json, updated_at
                 ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, '[]', datetime('now'))`,
                item.anilist_id,
                item.mal_id,
                item.anidb_id,
                item.tvdb_id,
                item.default_tvdb_season,
                item.episode_offset,
                item.media_type,
                item.title_hint
              );
            }
          }
        });
      }
    }
  } catch (err) {
    return { ok: false, fribbCount, xmlOffsetsMerged, error: err.message };
  }

  return { ok: true, fribbCount, xmlOffsetsMerged };
}

export async function lookupCrossref({ anilist_id, mal_id, anidb_id, tvdb_id, imdb_id, tmdb_id }) {
  await ensureBuiltinCrossrefSeed();
  if (anilist_id) {
    const row = await db.get('SELECT * FROM anime_id_crossref WHERE anilist_id = ? LIMIT 1', Number(anilist_id));
    if (row) return hydrateCrossref(row);
  }
  if (mal_id) {
    const row = await db.get('SELECT * FROM anime_id_crossref WHERE mal_id = ? LIMIT 1', Number(mal_id));
    if (row) return hydrateCrossref(row);
  }
  if (anidb_id) {
    const row = await db.get('SELECT * FROM anime_id_crossref WHERE anidb_id = ? LIMIT 1', Number(anidb_id));
    if (row) return hydrateCrossref(row);
  }
  if (tvdb_id) {
    const rows = await db.all('SELECT * FROM anime_id_crossref WHERE tvdb_id = ? ORDER BY default_tvdb_season ASC, episode_offset ASC', Number(tvdb_id));
    if (rows.length === 1) return hydrateCrossref(rows[0]);
  }
  if (imdb_id) {
    const row = await db.get('SELECT * FROM anime_id_crossref WHERE imdb_id = ? LIMIT 1', String(imdb_id));
    if (row) return hydrateCrossref(row);
  }
  if (tmdb_id) {
    const row = await db.get('SELECT * FROM anime_id_crossref WHERE tmdb_id = ? LIMIT 1', String(tmdb_id));
    if (row) return hydrateCrossref(row);
  }
  return null;
}

function hydrateCrossref(row) {
  return {
    ...row,
    anilist_id: row.anilist_id ? Number(row.anilist_id) : null,
    mal_id: row.mal_id ? Number(row.mal_id) : null,
    anidb_id: row.anidb_id ? Number(row.anidb_id) : null,
    tvdb_id: row.tvdb_id ? Number(row.tvdb_id) : null,
    default_tvdb_season:
      row.default_tvdb_season !== null && row.default_tvdb_season !== undefined
        ? Number(row.default_tvdb_season)
        : null,
    episode_offset: Number(row.episode_offset || 0),
    mapping_rules: safeJsonParse(row.mapping_rules_json, []),
  };
}

/**
 * Returns the canonical media_id key used for strictly idempotent watch-history syncing.
 */
export function buildCanonicalMediaId(anime) {
  if (anime?.canonical_id) return `canonical:${anime.canonical_id}`;
  if (anime?.anilist_id) return `anilist:${anime.anilist_id}`;
  if (anime?.mal_id) return `mal:${anime.mal_id}`;
  if (anime?.anidb_id) return `anidb:${anime.anidb_id}`;
  if (anime?.tvdb_id) return `tvdb:${anime.tvdb_id}`;
  return `anime:${anime?.id || 'unknown'}`;
}

/**
 * Resolves or creates a canonical_anime record for a user's anime row,
 * merging external IDs from crossref without overwriting manual overrides.
 */
export async function resolveOrCreateCanonicalIdentity(anime) {
  const crossref = await lookupCrossref({
    anilist_id: anime.anilist_id,
    mal_id: anime.mal_id,
    anidb_id: anime.anidb_id,
    tvdb_id: anime.tvdb_id,
    imdb_id: anime.imdb_id,
    tmdb_id: anime.tmdb_id,
  });
  const hints = inferSeasonAndCourHints(anime);

  let existing = null;
  if (anime.canonical_id) {
    existing = await db.get('SELECT * FROM canonical_anime WHERE id = ?', anime.canonical_id);
  }
  if (!existing && (anime.anilist_id || crossref?.anilist_id)) {
    existing = await db.get(
      'SELECT * FROM canonical_anime WHERE anilist_id = ? LIMIT 1',
      anime.anilist_id || crossref.anilist_id
    );
  }
  if (!existing && (anime.mal_id || crossref?.mal_id)) {
    existing = await db.get(
      'SELECT * FROM canonical_anime WHERE mal_id = ? LIMIT 1',
      anime.mal_id || crossref.mal_id
    );
  }
  if (!existing && (anime.anidb_id || crossref?.anidb_id)) {
    existing = await db.get(
      'SELECT * FROM canonical_anime WHERE anidb_id = ? LIMIT 1',
      anime.anidb_id || crossref.anidb_id
    );
  }

  const mergedIds = {
    anilist_id: anime.anilist_id || crossref?.anilist_id || existing?.anilist_id || null,
    mal_id: anime.mal_id || crossref?.mal_id || existing?.mal_id || null,
    anidb_id: anime.anidb_id || crossref?.anidb_id || existing?.anidb_id || null,
    tvdb_id: anime.tvdb_id || crossref?.tvdb_id || existing?.tvdb_id || null,
    tmdb_id: anime.tmdb_id || crossref?.tmdb_id || existing?.tmdb_id || null,
    imdb_id: anime.imdb_id || crossref?.imdb_id || existing?.imdb_id || null,
    sonarr_series_id: anime.sonarr_series_id || existing?.sonarr_series_id || null,
    plex_guid: anime.plex_rating_key ? `plex://${anime.plex_rating_key}` : existing?.plex_guid || null,
    jellyfin_provider_id: anime.jellyfin_item_id || existing?.jellyfin_provider_id || null,
  };

  const defaultSeason =
    existing?.manual_override
      ? existing.default_tvdb_season
      : crossref?.default_tvdb_season ?? existing?.default_tvdb_season ?? hints.inferredTvdbSeason;
  const episodeOffset =
    existing?.manual_override
      ? Number(existing.tvdb_episode_offset || 0)
      : crossref?.default_tvdb_season !== null && crossref?.default_tvdb_season !== undefined
      ? Number(crossref.episode_offset || 0)
      : existing?.tvdb_episode_offset ?? hints.inferredEpisodeOffset;
  const source = existing?.manual_override
    ? 'manual'
    : crossref
    ? 'community_crossref'
    : 'heuristic';
  const confidence = existing?.manual_override ? 1.0 : crossref ? 0.95 : hints.isSplitCour ? 0.65 : 0.75;

  let canonicalId;
  if (existing) {
    canonicalId = Number(existing.id);
    if (!existing.manual_override) {
      await db.run(
        `UPDATE canonical_anime SET
           primary_title = COALESCE(NULLIF(primary_title, ''), @primary_title),
           format = COALESCE(NULLIF(format, ''), @format),
           release_year = COALESCE(release_year, @release_year),
           episodes_total = COALESCE(@episodes_total, episodes_total),
           anilist_id = COALESCE(@anilist_id, anilist_id),
           mal_id = COALESCE(@mal_id, mal_id),
           anidb_id = COALESCE(@anidb_id, anidb_id),
           tvdb_id = COALESCE(@tvdb_id, tvdb_id),
           tmdb_id = COALESCE(@tmdb_id, tmdb_id),
           imdb_id = COALESCE(@imdb_id, imdb_id),
           sonarr_series_id = COALESCE(@sonarr_series_id, sonarr_series_id),
           plex_guid = COALESCE(@plex_guid, plex_guid),
           jellyfin_provider_id = COALESCE(@jellyfin_provider_id, jellyfin_provider_id),
           default_tvdb_season = @default_tvdb_season,
           tvdb_episode_offset = @tvdb_episode_offset,
           mapping_source = @mapping_source,
           mapping_confidence = @mapping_confidence,
           updated_at = datetime('now')
         WHERE id = @id`,
        {
          id: canonicalId,
          primary_title: anime.title,
          format: anime.format || 'TV',
          release_year: anime.release_year || null,
          episodes_total: anime.episodes_total || null,
          ...mergedIds,
          default_tvdb_season: defaultSeason,
          tvdb_episode_offset: episodeOffset,
          mapping_source: source,
          mapping_confidence: confidence,
        }
      );
    }
  } else {
    canonicalId = await db.insertReturningId(
      `INSERT INTO canonical_anime (
         primary_title, format, release_year, episodes_total,
         anilist_id, mal_id, anidb_id, tvdb_id, tmdb_id, imdb_id,
         sonarr_series_id, plex_guid, jellyfin_provider_id,
         default_tvdb_season, tvdb_episode_offset, mapping_source, mapping_confidence, metadata_json
       ) VALUES (
         @primary_title, @format, @release_year, @episodes_total,
         @anilist_id, @mal_id, @anidb_id, @tvdb_id, @tmdb_id, @imdb_id,
         @sonarr_series_id, @plex_guid, @jellyfin_provider_id,
         @default_tvdb_season, @tvdb_episode_offset, @mapping_source, @mapping_confidence, @metadata_json
       )`,
      {
        primary_title: anime.title,
        format: anime.format || 'TV',
        release_year: anime.release_year || null,
        episodes_total: anime.episodes_total || null,
        ...mergedIds,
        default_tvdb_season: defaultSeason,
        tvdb_episode_offset: episodeOffset,
        mapping_source: source,
        mapping_confidence: confidence,
        metadata_json: JSON.stringify({ hints }),
      }
    );
  }

  // Link anime row back to canonical_id and backfill discovered external IDs
  if (anime.id) {
    await db.run(
      `UPDATE anime SET
         canonical_id = @canonical_id,
         mal_id = COALESCE(mal_id, @mal_id),
         anidb_id = COALESCE(anidb_id, @anidb_id),
         tvdb_id = COALESCE(tvdb_id, @tvdb_id),
         tmdb_id = COALESCE(tmdb_id, @tmdb_id),
         imdb_id = COALESCE(imdb_id, @imdb_id)
       WHERE id = @id`,
      {
        id: anime.id,
        canonical_id: canonicalId,
        mal_id: mergedIds.mal_id,
        anidb_id: mergedIds.anidb_id,
        tvdb_id: mergedIds.tvdb_id,
        tmdb_id: mergedIds.tmdb_id,
        imdb_id: mergedIds.imdb_id,
      }
    );
  }

  const canonical = await db.get('SELECT * FROM canonical_anime WHERE id = ?', canonicalId);
  return {
    canonical: {
      ...canonical,
      id: Number(canonical.id),
      default_tvdb_season:
        canonical.default_tvdb_season !== null ? Number(canonical.default_tvdb_season) : 1,
      tvdb_episode_offset: Number(canonical.tvdb_episode_offset || 0),
      manual_override: Boolean(canonical.manual_override),
      mapping_confidence: Number(canonical.mapping_confidence || 0.5),
    },
    crossref,
    hints,
  };
}

/**
 * Generates or reconciles canonical -> provider (tvdb/sonarr/plex/jellyfin) episode mappings.
 * Supports split cours, multi-season shows, OVAs, ONAs, specials, movies, recaps,
 * absolute numbering, and air-date + title reconciliation against Sonarr episodes.
 * NEVER overwrites manual user overrides (`is_manual_override = 1`).
 */
export async function generateEpisodeMappings(
  anime,
  { provider = 'tvdb', sonarrEpisodes = null, totalEpisodes = null } = {}
) {
  const { canonical, crossref, hints } = await resolveOrCreateCanonicalIdentity(anime);
  const epCount = Math.max(
    1,
    Math.min(1000, Number(totalEpisodes || anime.episodes_total || canonical.episodes_total || 12))
  );
  const baseSeason =
    canonical.default_tvdb_season !== null && canonical.default_tvdb_season !== undefined
      ? Number(canonical.default_tvdb_season)
      : hints.inferredTvdbSeason;
  const baseOffset = Number(canonical.tvdb_episode_offset || 0);
  const epType = hints.episodeType || 'regular';
  const rules = crossref?.mapping_rules || [];

  // Index Sonarr episodes by (season, ep), absoluteEpisodeNumber, and airDate for high-confidence matching
  const sonarrBySeasonEp = new Map();
  const sonarrByAbsolute = new Map();
  const sonarrList = Array.isArray(sonarrEpisodes) ? sonarrEpisodes : [];
  for (const se of sonarrList) {
    const sNum = Number(se.seasonNumber ?? 0);
    const eNum = Number(se.episodeNumber ?? 0);
    sonarrBySeasonEp.set(`${sNum}:${eNum}`, se);
    if (se.absoluteEpisodeNumber) {
      sonarrByAbsolute.set(Number(se.absoluteEpisodeNumber), se);
    }
  }

  // Load existing manual overrides to preserve unconditionally
  const existingRows = await db.all(
    `SELECT * FROM episode_mappings WHERE canonical_anime_id = ? AND provider = ?`,
    canonical.id,
    provider
  );
  const manualSet = new Set(
    existingRows
      .filter((r) => Number(r.is_manual_override) === 1)
      .map((r) => `${r.canonical_season}:${r.canonical_episode}`)
  );

  const canonicalSeason = epType === 'ova' || epType === 'special' || epType === 'ona' ? 0 : 1;

  await db.transaction(async (tx) => {
    for (let ep = 1; ep <= epCount; ep += 1) {
      const key = `${canonicalSeason}:${ep}`;
      if (manualSet.has(key)) continue;

      let extSeason = baseSeason;
      let extEpisode = ep + baseOffset;
      let source = canonical.mapping_source || 'auto';
      let confidence = Number(canonical.mapping_confidence || 0.75);
      let episodeTitle = '';
      let airDate = null;
      let absEp = baseSeason > 0 ? extEpisode : null;
      let resolvedType = epType;

      // Apply explicit anime-list XML per-episode range rules if present
      for (const r of rules) {
        if (r.anidbSeason === canonicalSeason && ep >= (r.start || 1) && (!r.end || ep <= r.end)) {
          extSeason = Number(r.tvdbSeason ?? extSeason);
          extEpisode = ep + Number(r.offset || 0);
          source = 'community_rule';
          confidence = 0.96;
        }
      }

      // Reconcile against live Sonarr episode table (season/ep, absolute numbering, title/airDate)
      if (sonarrList.length > 0) {
        let matchedSonarr = sonarrBySeasonEp.get(`${extSeason}:${extEpisode}`);
        if (!matchedSonarr && epType === 'regular' && baseOffset > 0) {
          matchedSonarr = sonarrByAbsolute.get(ep + baseOffset);
        }
        if (!matchedSonarr && (epType === 'ova' || epType === 'special' || epType === 'movie')) {
          const specials = sonarrList.filter((s) => Number(s.seasonNumber) === 0);
          matchedSonarr =
            specials.find((s) => tokenJaccard(s.title, anime.title) >= 0.45) ||
            specials[ep - 1] ||
            null;
          if (matchedSonarr) {
            extSeason = 0;
            extEpisode = Number(matchedSonarr.episodeNumber || ep);
            confidence = tokenJaccard(matchedSonarr.title, anime.title) >= 0.45 ? 0.92 : 0.72;
            source = 'sonarr_special_match';
          }
        }

        if (matchedSonarr) {
          extSeason = Number(matchedSonarr.seasonNumber ?? extSeason);
          extEpisode = Number(matchedSonarr.episodeNumber ?? extEpisode);
          absEp = matchedSonarr.absoluteEpisodeNumber
            ? Number(matchedSonarr.absoluteEpisodeNumber)
            : absEp;
          episodeTitle = String(matchedSonarr.title || '');
          airDate = matchedSonarr.airDateUtc || matchedSonarr.airDate || null;
          if (/\brecap\b/i.test(episodeTitle)) resolvedType = 'recap';
          confidence = Math.max(confidence, 0.93);
          source = source === 'community_rule' ? 'community_rule+sonarr' : 'sonarr_verified';
        }
      }

      await tx.run(
        `INSERT INTO episode_mappings (
           canonical_anime_id, provider, canonical_season, canonical_episode,
           external_season, external_episode, absolute_episode, episode_type,
           episode_title, air_date, mapping_source, confidence, is_manual_override, updated_at
         ) VALUES (
           @canonical_anime_id, @provider, @canonical_season, @canonical_episode,
           @external_season, @external_episode, @absolute_episode, @episode_type,
           @episode_title, @air_date, @mapping_source, @confidence, 0, datetime('now')
         )
         ON CONFLICT(canonical_anime_id, provider, canonical_season, canonical_episode) DO UPDATE SET
           external_season = excluded.external_season,
           external_episode = excluded.external_episode,
           absolute_episode = excluded.absolute_episode,
           episode_type = excluded.episode_type,
           episode_title = CASE WHEN excluded.episode_title != '' THEN excluded.episode_title ELSE episode_mappings.episode_title END,
           air_date = COALESCE(excluded.air_date, episode_mappings.air_date),
           mapping_source = excluded.mapping_source,
           confidence = excluded.confidence,
           updated_at = datetime('now')
         WHERE episode_mappings.is_manual_override = 0`,
        {
          canonical_anime_id: canonical.id,
          provider,
          canonical_season: canonicalSeason,
          canonical_episode: ep,
          external_season: extSeason,
          external_episode: extEpisode,
          absolute_episode: absEp,
          episode_type: resolvedType,
          episode_title: episodeTitle,
          air_date: airDate,
          mapping_source: source,
          confidence,
        }
      );
    }
  });

  const mappings = await getEpisodeMappingsForCanonical(canonical.id, provider);
  return { canonical, mappings };
}

export async function getEpisodeMappingsForCanonical(canonicalAnimeId, provider = null) {
  const rows = provider
    ? await db.all(
        `SELECT * FROM episode_mappings
         WHERE canonical_anime_id = ? AND provider = ?
         ORDER BY canonical_season ASC, canonical_episode ASC`,
        canonicalAnimeId,
        provider
      )
    : await db.all(
        `SELECT * FROM episode_mappings
         WHERE canonical_anime_id = ?
         ORDER BY provider ASC, canonical_season ASC, canonical_episode ASC`,
        canonicalAnimeId
      );
  return rows.map((r) => ({
    ...r,
    id: Number(r.id),
    canonical_anime_id: Number(r.canonical_anime_id),
    canonical_season: Number(r.canonical_season),
    canonical_episode: Number(r.canonical_episode),
    external_season: Number(r.external_season),
    external_episode: Number(r.external_episode),
    absolute_episode: r.absolute_episode !== null ? Number(r.absolute_episode) : null,
    confidence: Number(r.confidence || 0),
    is_manual_override: Boolean(r.is_manual_override),
  }));
}

/**
 * Translates an external (season, episode) from Plex/Jellyfin/Sonarr into canonical (season, episode),
 * honoring manual overrides first, then stored mappings, then canonical offset fallback.
 */
export async function mapExternalToCanonicalEpisode(canonicalAnimeId, provider, externalSeason, externalEpisode) {
  const exact = await db.get(
    `SELECT * FROM episode_mappings
     WHERE canonical_anime_id = ? AND provider IN (?, 'tvdb')
       AND external_season = ? AND external_episode = ?
     ORDER BY is_manual_override DESC, CASE WHEN provider = ? THEN 0 ELSE 1 END
     LIMIT 1`,
    canonicalAnimeId,
    provider,
    Number(externalSeason),
    Number(externalEpisode),
    provider
  );
  if (exact) {
    return {
      canonical_season: Number(exact.canonical_season),
      canonical_episode: Number(exact.canonical_episode),
      episode_type: exact.episode_type || 'regular',
      mapping_source: exact.mapping_source,
      confidence: Number(exact.confidence || 0.9),
      is_manual_override: Boolean(exact.is_manual_override),
    };
  }

  const canonical = await db.get('SELECT * FROM canonical_anime WHERE id = ?', canonicalAnimeId);
  if (canonical) {
    const defSeason = canonical.default_tvdb_season !== null ? Number(canonical.default_tvdb_season) : 1;
    const offset = Number(canonical.tvdb_episode_offset || 0);
    if (Number(externalSeason) === defSeason && offset > 0 && Number(externalEpisode) > offset) {
      return {
        canonical_season: 1,
        canonical_episode: Number(externalEpisode) - offset,
        episode_type: defSeason === 0 ? 'special' : 'regular',
        mapping_source: canonical.mapping_source || 'offset_fallback',
        confidence: Number(canonical.mapping_confidence || 0.75),
        is_manual_override: Boolean(canonical.manual_override),
      };
    }
  }

  return {
    canonical_season: Number(externalSeason),
    canonical_episode: Number(externalEpisode),
    episode_type: Number(externalSeason) === 0 ? 'special' : 'regular',
    mapping_source: 'passthrough',
    confidence: 0.6,
    is_manual_override: false,
  };
}

/**
 * Translates a canonical (season, episode) into external (TVDB/Sonarr) season & episode.
 */
export async function mapCanonicalToExternalEpisode(canonicalAnimeId, provider, canonicalSeason, canonicalEpisode) {
  const exact = await db.get(
    `SELECT * FROM episode_mappings
     WHERE canonical_anime_id = ? AND provider IN (?, 'tvdb')
       AND canonical_season = ? AND canonical_episode = ?
     ORDER BY is_manual_override DESC, CASE WHEN provider = ? THEN 0 ELSE 1 END
     LIMIT 1`,
    canonicalAnimeId,
    provider,
    Number(canonicalSeason),
    Number(canonicalEpisode),
    provider
  );
  if (exact) {
    return {
      external_season: Number(exact.external_season),
      external_episode: Number(exact.external_episode),
      absolute_episode: exact.absolute_episode !== null ? Number(exact.absolute_episode) : null,
      episode_type: exact.episode_type || 'regular',
      mapping_source: exact.mapping_source,
      confidence: Number(exact.confidence || 0.9),
      is_manual_override: Boolean(exact.is_manual_override),
    };
  }

  const canonical = await db.get('SELECT * FROM canonical_anime WHERE id = ?', canonicalAnimeId);
  if (canonical) {
    const defSeason = canonical.default_tvdb_season !== null ? Number(canonical.default_tvdb_season) : Number(canonicalSeason);
    const offset = Number(canonical.tvdb_episode_offset || 0);
    return {
      external_season: defSeason,
      external_episode: Number(canonicalEpisode) + offset,
      absolute_episode: defSeason > 0 ? Number(canonicalEpisode) + offset : null,
      episode_type: defSeason === 0 ? 'special' : 'regular',
      mapping_source: canonical.mapping_source || 'offset_rule',
      confidence: Number(canonical.mapping_confidence || 0.75),
      is_manual_override: Boolean(canonical.manual_override),
    };
  }

  return {
    external_season: Number(canonicalSeason),
    external_episode: Number(canonicalEpisode),
    absolute_episode: Number(canonicalEpisode),
    episode_type: Number(canonicalSeason) === 0 ? 'special' : 'regular',
    mapping_source: 'passthrough',
    confidence: 0.5,
    is_manual_override: false,
  };
}

/**
 * Persists a manual canonical identity or episode mapping override so sync never corrupts it.
 */
export async function saveManualCanonicalOverride(anime, patch, userId = null) {
  const { canonical } = await resolveOrCreateCanonicalIdentity(anime);
  const previousSnapshot = {
    anilist_id: canonical.anilist_id,
    mal_id: canonical.mal_id,
    anidb_id: canonical.anidb_id,
    tvdb_id: canonical.tvdb_id,
    tmdb_id: canonical.tmdb_id,
    imdb_id: canonical.imdb_id,
    sonarr_series_id: canonical.sonarr_series_id,
    default_tvdb_season: canonical.default_tvdb_season,
    tvdb_episode_offset: canonical.tvdb_episode_offset,
    mapping_source: canonical.mapping_source,
    manual_override: canonical.manual_override,
  };
  await db.run(
    `UPDATE canonical_anime SET
       anilist_id = COALESCE(@anilist_id, anilist_id),
       mal_id = COALESCE(@mal_id, mal_id),
       anidb_id = COALESCE(@anidb_id, anidb_id),
       tvdb_id = COALESCE(@tvdb_id, tvdb_id),
       tmdb_id = COALESCE(@tmdb_id, tmdb_id),
       imdb_id = COALESCE(@imdb_id, imdb_id),
       sonarr_series_id = COALESCE(@sonarr_series_id, sonarr_series_id),
       default_tvdb_season = COALESCE(@default_tvdb_season, default_tvdb_season),
       tvdb_episode_offset = COALESCE(@tvdb_episode_offset, tvdb_episode_offset),
       mapping_source = 'manual',
       mapping_confidence = 1.0,
       manual_override = 1,
       updated_at = datetime('now')
     WHERE id = @id`,
    {
      id: canonical.id,
      anilist_id: patch.anilist_id !== undefined ? (patch.anilist_id ? Number(patch.anilist_id) : null) : null,
      mal_id: patch.mal_id !== undefined ? (patch.mal_id ? Number(patch.mal_id) : null) : null,
      anidb_id: patch.anidb_id !== undefined ? (patch.anidb_id ? Number(patch.anidb_id) : null) : null,
      tvdb_id: patch.tvdb_id !== undefined ? (patch.tvdb_id ? Number(patch.tvdb_id) : null) : null,
      tmdb_id: patch.tmdb_id !== undefined ? (patch.tmdb_id ? String(patch.tmdb_id) : null) : null,
      imdb_id: patch.imdb_id !== undefined ? (patch.imdb_id ? String(patch.imdb_id) : null) : null,
      sonarr_series_id:
        patch.sonarr_series_id !== undefined ? (patch.sonarr_series_id ? Number(patch.sonarr_series_id) : null) : null,
      default_tvdb_season:
        patch.default_tvdb_season !== undefined && patch.default_tvdb_season !== ''
          ? Number(patch.default_tvdb_season)
          : null,
      tvdb_episode_offset:
        patch.tvdb_episode_offset !== undefined && patch.tvdb_episode_offset !== ''
          ? Number(patch.tvdb_episode_offset)
          : null,
    }
  );

  // Sync updated external IDs back to the user's anime row too
  if (anime.id) {
    await db.run(
      `UPDATE anime SET
         anilist_id = COALESCE(@anilist_id, anilist_id),
         mal_id = COALESCE(@mal_id, mal_id),
         anidb_id = COALESCE(@anidb_id, anidb_id),
         tvdb_id = COALESCE(@tvdb_id, tvdb_id),
         tmdb_id = COALESCE(@tmdb_id, tmdb_id),
         imdb_id = COALESCE(@imdb_id, imdb_id),
         sonarr_series_id = COALESCE(@sonarr_series_id, sonarr_series_id),
         updated_at = datetime('now')
       WHERE id = @id`,
      {
        id: anime.id,
        anilist_id: patch.anilist_id !== undefined ? (patch.anilist_id ? Number(patch.anilist_id) : null) : null,
        mal_id: patch.mal_id !== undefined ? (patch.mal_id ? Number(patch.mal_id) : null) : null,
        anidb_id: patch.anidb_id !== undefined ? (patch.anidb_id ? Number(patch.anidb_id) : null) : null,
        tvdb_id: patch.tvdb_id !== undefined ? (patch.tvdb_id ? Number(patch.tvdb_id) : null) : null,
        tmdb_id: patch.tmdb_id !== undefined ? (patch.tmdb_id ? String(patch.tmdb_id) : null) : null,
        imdb_id: patch.imdb_id !== undefined ? (patch.imdb_id ? String(patch.imdb_id) : null) : null,
        sonarr_series_id:
          patch.sonarr_series_id !== undefined ? (patch.sonarr_series_id ? Number(patch.sonarr_series_id) : null) : null,
      }
    );
  }

  const updatedCanonical = await db.get('SELECT * FROM canonical_anime WHERE id = ?', canonical.id);
  await db
    .run(
      `INSERT INTO canonical_mapping_history (canonical_anime_id, user_id, action, previous_json, next_json, reason)
       VALUES (?, ?, 'manual_override', ?, ?, ?)`,
      canonical.id,
      userId || anime.user_id || null,
      JSON.stringify(previousSnapshot),
      JSON.stringify({
        anilist_id: updatedCanonical.anilist_id,
        mal_id: updatedCanonical.mal_id,
        anidb_id: updatedCanonical.anidb_id,
        tvdb_id: updatedCanonical.tvdb_id,
        default_tvdb_season: updatedCanonical.default_tvdb_season,
        tvdb_episode_offset: updatedCanonical.tvdb_episode_offset,
      }),
      String(patch.reason || 'Manual canonical mapping override').slice(0, 240)
    )
    .catch(() => {});

  return updatedCanonical;
}

export async function saveManualEpisodeMapping(anime, entry) {
  const { canonical } = await resolveOrCreateCanonicalIdentity(anime);
  const provider = String(entry.provider || 'tvdb').toLowerCase();
  const cSeason = Math.max(0, Number(entry.canonical_season ?? 1));
  const cEp = Math.max(1, Number(entry.canonical_episode));
  const eSeason = Math.max(0, Number(entry.external_season ?? cSeason));
  const eEp = Math.max(1, Number(entry.external_episode ?? cEp));
  const absEp = entry.absolute_episode !== undefined && entry.absolute_episode !== null && entry.absolute_episode !== ''
    ? Number(entry.absolute_episode)
    : null;
  const epType = ['regular', 'ova', 'ona', 'special', 'movie', 'recap'].includes(String(entry.episode_type || '').toLowerCase())
    ? String(entry.episode_type).toLowerCase()
    : 'regular';

  await db.run(
    `INSERT INTO episode_mappings (
       canonical_anime_id, provider, canonical_season, canonical_episode,
       external_season, external_episode, absolute_episode, episode_type,
       episode_title, air_date, mapping_source, confidence, is_manual_override, notes, updated_at
     ) VALUES (
       @canonical_anime_id, @provider, @canonical_season, @canonical_episode,
       @external_season, @external_episode, @absolute_episode, @episode_type,
       @episode_title, @air_date, 'manual', 1.0, 1, @notes, datetime('now')
     )
     ON CONFLICT(canonical_anime_id, provider, canonical_season, canonical_episode) DO UPDATE SET
       external_season = excluded.external_season,
       external_episode = excluded.external_episode,
       absolute_episode = excluded.absolute_episode,
       episode_type = excluded.episode_type,
       episode_title = CASE WHEN excluded.episode_title != '' THEN excluded.episode_title ELSE episode_mappings.episode_title END,
       air_date = COALESCE(excluded.air_date, episode_mappings.air_date),
       mapping_source = 'manual',
       confidence = 1.0,
       is_manual_override = 1,
       notes = excluded.notes,
       updated_at = datetime('now')`,
    {
      canonical_anime_id: canonical.id,
      provider,
      canonical_season: cSeason,
      canonical_episode: cEp,
      external_season: eSeason,
      external_episode: eEp,
      absolute_episode: absEp,
      episode_type: epType,
      episode_title: String(entry.episode_title || ''),
      air_date: entry.air_date || null,
      notes: String(entry.notes || '').slice(0, 240),
    }
  );
  return getEpisodeMappingsForCanonical(canonical.id, provider);
}
