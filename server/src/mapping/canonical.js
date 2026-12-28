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
 * Never assumes every cour has 12 episodes: accepts `previousPartEpisodes` (supporting 10/11/12/13+ ep cours)
 * and marks heuristic guesses explicitly with `offsetUncertain: true` so uncertain offsets are never presented as verified.
 */
export function inferSeasonAndCourHints(anime, { previousPartEpisodes = null } = {}) {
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
      offsetUncertain: false,
      reason: `Format ${fmt} maps to Specials (Season 0) by default`,
    };
  }
  if (fmt === 'MOVIE') {
    return {
      episodeType: 'movie',
      inferredTvdbSeason: 0,
      inferredEpisodeOffset: 0,
      isSplitCour: false,
      offsetUncertain: false,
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

  let inferredOffset = 0;
  let offsetUncertain = false;
  let offsetReason = '';
  if (isSplitCour) {
    const knownPrev = Number(previousPartEpisodes || 0);
    if (knownPrev > 0 && Number.isFinite(knownPrev)) {
      // Exact cumulative episode count from Part 1 / previous cours (handles 10, 11, 12, 13, 16, etc.)
      inferredOffset = knownPrev;
      offsetUncertain = false;
      offsetReason = `derived from preceding cour episode count (${knownPrev} eps)`;
    } else {
      // Do NOT silently treat a guessed 12-ep offset as verified: mark uncertain explicitly!
      inferredOffset = 0;
      offsetUncertain = true;
      offsetReason = `split cour Part ${partNum} detected without verified preceding episode count (confirm offset manually or via crossref/Sonarr)`;
    }
  }

  return {
    episodeType: 'regular',
    inferredTvdbSeason: season,
    inferredEpisodeOffset: inferredOffset,
    isSplitCour,
    offsetUncertain,
    partNumber: partNum,
    reason: isSplitCour
      ? `Detected split cour (Season ${season}, Part/Cour ${partNum}) — ${offsetReason}`
      : season > 1
      ? `Detected Season ${season}`
      : 'Default Season 1',
  };
}

/**
 * Looks up the cumulative episode count of preceding cour(s) for a split-cour anime
 * from the user's library / anime_relations (strictly read-only).
 */
async function findPrecedingCourEpisodeCount(anime, season, partNum) {
  if (!partNum || partNum < 2) return null;
  try {
    const baseTitle = normalizeCompareTitle(
      String(anime.title || '').replace(/\b(?:part|cour)\s*\d+\b/gi, '')
    );
    if (!baseTitle) return null;

    // 1. Check anime_relations PREQUEL link if AniList ID is known
    if (anime.anilist_id && (await db.tableExists('anime_relations'))) {
      const prequel = await db.get(
        `SELECT target_episodes, target_title FROM anime_relations
         WHERE source_anilist_id = ? AND relation_type = 'PREQUEL' AND target_episodes > 0
         LIMIT 1`,
        Number(anime.anilist_id)
      );
      if (prequel?.target_episodes) {
        const preqNorm = normalizeCompareTitle(
          String(prequel.target_title || '').replace(/\b(?:part|cour)\s*\d+\b/gi, '')
        );
        if (preqNorm && tokenJaccard(preqNorm, baseTitle) >= 0.65) {
          return Number(prequel.target_episodes);
        }
      }
    }

    // 2. Check user's own anime rows for Part 1..Part (N-1) of the same season
    if (anime.user_id) {
      const siblings = await db.all(
        `SELECT id, title, episodes_total, format FROM anime
         WHERE user_id = ? AND id != ? AND episodes_total > 0`,
        anime.user_id,
        anime.id || -1
      );
      let sum = 0;
      for (const s of siblings) {
        if (String(s.format || 'TV').toUpperCase() !== 'TV') continue;
        const sSeasonMatch = String(s.title || '').match(/\bseason\s*(\d+)\b/i);
        const sSeason = sSeasonMatch ? Number(sSeasonMatch[1]) : 1;
        if (sSeason !== season) continue;
        const sPartMatch = String(s.title || '').match(/\b(?:part|cour)\s*(\d+)\b/i);
        const sPart = sPartMatch ? Number(sPartMatch[1]) : 1;
        if (sPart >= partNum) continue;
        const sNorm = normalizeCompareTitle(
          String(s.title || '').replace(/\b(?:part|cour)\s*\d+\b/gi, '')
        );
        if (sNorm && tokenJaccard(sNorm, baseTitle) >= 0.75) {
          sum += Number(s.episodes_total);
        }
      }
      if (sum > 0) return sum;
    }
  } catch {
    // non-fatal read-only lookup
  }
  return null;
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

export async function lookupCrossref({ anilist_id, mal_id, anidb_id, tvdb_id, imdb_id, tmdb_id }, { readOnly = false } = {}) {
  if (!readOnly) {
    await ensureBuiltinCrossrefSeed();
  }
  const searchInDb = async () => {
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
  };

  const fromDb = await searchInDb();
  if (fromDb) return fromDb;

  // Read-only fallback directly against built-in crossref seed (zero DB writes!)
  const hit = BUILTIN_CROSSREF_SEED.find(
    (s) =>
      (anilist_id && s.anilist_id === Number(anilist_id)) ||
      (mal_id && s.mal_id === Number(mal_id)) ||
      (anidb_id && s.anidb_id === Number(anidb_id))
  );
  if (hit) {
    return hydrateCrossref({ ...hit, tmdb_id: null, imdb_id: null, mapping_rules_json: '[]' });
  }
  return null;
}

export async function getUserCanonicalOverride(userId, animeId) {
  if (!userId || !animeId) return null;
  try {
    return (
      (await db.get(
        'SELECT * FROM user_canonical_overrides WHERE user_id = ? AND anime_id = ?',
        Number(userId),
        Number(animeId)
      )) || null
    );
  } catch {
    return null;
  }
}

function applyUserCanonicalOverlay(canonicalObj, userOverride) {
  if (!userOverride) return { ...canonicalObj, has_user_override: false, mapping_scope: 'global' };
  return {
    ...canonicalObj,
    anilist_id: userOverride.anilist_id ?? canonicalObj.anilist_id,
    mal_id: userOverride.mal_id ?? canonicalObj.mal_id,
    anidb_id: userOverride.anidb_id ?? canonicalObj.anidb_id,
    tvdb_id: userOverride.tvdb_id ?? canonicalObj.tvdb_id,
    tmdb_id: userOverride.tmdb_id ?? canonicalObj.tmdb_id,
    imdb_id: userOverride.imdb_id ?? canonicalObj.imdb_id,
    sonarr_series_id: userOverride.sonarr_series_id ?? canonicalObj.sonarr_series_id,
    default_tvdb_season:
      userOverride.default_tvdb_season !== null && userOverride.default_tvdb_season !== undefined
        ? Number(userOverride.default_tvdb_season)
        : canonicalObj.default_tvdb_season,
    tvdb_episode_offset:
      userOverride.tvdb_episode_offset !== null && userOverride.tvdb_episode_offset !== undefined
        ? Number(userOverride.tvdb_episode_offset)
        : canonicalObj.tvdb_episode_offset,
    mapping_source: 'user_override',
    mapping_confidence: 1.0,
    manual_override: true,
    has_user_override: true,
    mapping_scope: 'personal',
    user_override_notes: userOverride.notes || '',
  };
}

/**
 * Pure read-only canonical identity resolver for dry-run synchronization and previews.
 * Guarantees ZERO database writes (never inserts/updates canonical_anime, anime_id_crossref, or anime).
 */
export async function resolveCanonicalIdentityReadOnly(anime, { userId = null } = {}) {
  const effectiveUserId = userId || anime?.user_id || null;
  const crossref = await lookupCrossref(
    {
      anilist_id: anime.anilist_id,
      mal_id: anime.mal_id,
      anidb_id: anime.anidb_id,
      tvdb_id: anime.tvdb_id,
      imdb_id: anime.imdb_id,
      tmdb_id: anime.tmdb_id,
    },
    { readOnly: true }
  );

  const initialHints = inferSeasonAndCourHints(anime);
  const prevCourEps = initialHints.isSplitCour
    ? await findPrecedingCourEpisodeCount(anime, initialHints.inferredTvdbSeason, initialHints.partNumber)
    : null;
  const hints = prevCourEps
    ? inferSeasonAndCourHints(anime, { previousPartEpisodes: prevCourEps })
    : initialHints;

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

  const defaultSeason = existing?.manual_override
    ? Number(existing.default_tvdb_season ?? 1)
    : crossref?.default_tvdb_season ?? existing?.default_tvdb_season ?? hints.inferredTvdbSeason;
  const episodeOffset = existing?.manual_override
    ? Number(existing.tvdb_episode_offset || 0)
    : crossref?.default_tvdb_season !== null && crossref?.default_tvdb_season !== undefined
    ? Number(crossref.episode_offset || 0)
    : existing?.tvdb_episode_offset ?? hints.inferredEpisodeOffset;
  const source = existing?.manual_override
    ? 'manual'
    : crossref
    ? 'community_crossref'
    : hints.offsetUncertain
    ? 'heuristic_uncertain'
    : 'heuristic';
  const confidence = existing?.manual_override
    ? 1.0
    : crossref
    ? 0.95
    : hints.offsetUncertain
    ? 0.5
    : hints.isSplitCour
    ? 0.8
    : 0.75;

  const baseCanonical = existing
    ? {
        ...existing,
        id: Number(existing.id),
        default_tvdb_season: defaultSeason !== null ? Number(defaultSeason) : 1,
        tvdb_episode_offset: Number(episodeOffset || 0),
        manual_override: Boolean(existing.manual_override),
        mapping_source: source,
        mapping_confidence: confidence,
        offset_uncertain: Boolean(!existing.manual_override && !crossref && hints.offsetUncertain),
      }
    : {
        id: null,
        primary_title: anime.title,
        format: anime.format || 'TV',
        release_year: anime.release_year || null,
        episodes_total: anime.episodes_total || null,
        anilist_id: anime.anilist_id || crossref?.anilist_id || null,
        mal_id: anime.mal_id || crossref?.mal_id || null,
        anidb_id: anime.anidb_id || crossref?.anidb_id || null,
        tvdb_id: anime.tvdb_id || crossref?.tvdb_id || null,
        tmdb_id: anime.tmdb_id || crossref?.tmdb_id || null,
        imdb_id: anime.imdb_id || crossref?.imdb_id || null,
        sonarr_series_id: anime.sonarr_series_id || null,
        default_tvdb_season: defaultSeason !== null ? Number(defaultSeason) : 1,
        tvdb_episode_offset: Number(episodeOffset || 0),
        manual_override: false,
        mapping_source: source,
        mapping_confidence: confidence,
        offset_uncertain: Boolean(!crossref && hints.offsetUncertain),
      };

  const userOverride = await getUserCanonicalOverride(effectiveUserId, anime.id);
  const canonical = applyUserCanonicalOverlay(baseCanonical, userOverride);
  return { canonical, crossref, hints };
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
 * merging external IDs from crossref without overwriting manual overrides,
 * and applying the user's personal canonical override (if any) strictly for that user.
 */
export async function resolveOrCreateCanonicalIdentity(anime, { userId = null } = {}) {
  const effectiveUserId = userId || anime?.user_id || null;
  const crossref = await lookupCrossref({
    anilist_id: anime.anilist_id,
    mal_id: anime.mal_id,
    anidb_id: anime.anidb_id,
    tvdb_id: anime.tvdb_id,
    imdb_id: anime.imdb_id,
    tmdb_id: anime.tmdb_id,
  });
  const initialHints = inferSeasonAndCourHints(anime);
  const prevCourEps = initialHints.isSplitCour
    ? await findPrecedingCourEpisodeCount(anime, initialHints.inferredTvdbSeason, initialHints.partNumber)
    : null;
  const hints = prevCourEps
    ? inferSeasonAndCourHints(anime, { previousPartEpisodes: prevCourEps })
    : initialHints;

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
    : hints.offsetUncertain
    ? 'heuristic_uncertain'
    : 'heuristic';
  const confidence = existing?.manual_override
    ? 1.0
    : crossref
    ? 0.95
    : hints.offsetUncertain
    ? 0.5
    : hints.isSplitCour
    ? 0.8
    : 0.75;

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
  const baseCanonical = {
    ...canonical,
    id: Number(canonical.id),
    default_tvdb_season:
      canonical.default_tvdb_season !== null ? Number(canonical.default_tvdb_season) : 1,
    tvdb_episode_offset: Number(canonical.tvdb_episode_offset || 0),
    manual_override: Boolean(canonical.manual_override),
    mapping_confidence: Number(canonical.mapping_confidence || 0.5),
    offset_uncertain: Boolean(!canonical.manual_override && !crossref && hints.offsetUncertain),
  };
  const userOverride = await getUserCanonicalOverride(effectiveUserId, anime.id);
  return {
    canonical: applyUserCanonicalOverlay(baseCanonical, userOverride),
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

export async function getEpisodeMappingsForCanonical(
  canonicalAnimeId,
  provider = null,
  { userId = null, animeId = null } = {}
) {
  const rows = canonicalAnimeId
    ? provider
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
        )
    : [];

  const merged = new Map();
  for (const r of rows) {
    const item = {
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
      mapping_scope: 'global',
    };
    merged.set(`${item.provider}:${item.canonical_season}:${item.canonical_episode}`, item);
  }

  // Overlay per-user episode mapping overrides (strictly isolated to this user)
  if (userId && animeId) {
    const userRows = provider
      ? await db.all(
          `SELECT * FROM user_episode_mapping_overrides
           WHERE user_id = ? AND anime_id = ? AND provider = ?
           ORDER BY canonical_season ASC, canonical_episode ASC`,
          Number(userId),
          Number(animeId),
          provider
        )
      : await db.all(
          `SELECT * FROM user_episode_mapping_overrides
           WHERE user_id = ? AND anime_id = ?
           ORDER BY provider ASC, canonical_season ASC, canonical_episode ASC`,
          Number(userId),
          Number(animeId)
        );
    for (const u of userRows) {
      const key = `${u.provider}:${Number(u.canonical_season)}:${Number(u.canonical_episode)}`;
      merged.set(key, {
        id: Number(u.id),
        canonical_anime_id: canonicalAnimeId ? Number(canonicalAnimeId) : null,
        user_id: Number(u.user_id),
        anime_id: Number(u.anime_id),
        provider: u.provider,
        canonical_season: Number(u.canonical_season),
        canonical_episode: Number(u.canonical_episode),
        external_season: Number(u.external_season),
        external_episode: Number(u.external_episode),
        absolute_episode: u.absolute_episode !== null ? Number(u.absolute_episode) : null,
        episode_type: u.episode_type || 'regular',
        episode_title: u.episode_title || '',
        air_date: u.air_date || null,
        mapping_source: 'user_override',
        confidence: 1.0,
        is_manual_override: true,
        mapping_scope: 'personal',
        notes: u.notes || '',
        updated_at: u.updated_at,
      });
    }
  }

  return [...merged.values()].sort(
    (a, b) =>
      String(a.provider).localeCompare(String(b.provider)) ||
      a.canonical_season - b.canonical_season ||
      a.canonical_episode - b.canonical_episode
  );
}

/**
 * Translates an external (season, episode) from Plex/Jellyfin/Sonarr into canonical (season, episode),
 * honoring personal user overrides first, then global manual/stored mappings, then canonical offset fallback.
 * Read-only safe (never mutates DB).
 */
export async function mapExternalToCanonicalEpisode(
  canonicalAnimeId,
  provider,
  externalSeason,
  externalEpisode,
  { userId = null, animeId = null, canonicalOverride = null } = {}
) {
  // 1. User-specific episode override takes absolute precedence for this user
  if (userId && animeId) {
    const userEp = await db
      .get(
        `SELECT * FROM user_episode_mapping_overrides
         WHERE user_id = ? AND anime_id = ? AND provider IN (?, 'tvdb')
           AND external_season = ? AND external_episode = ?
         ORDER BY CASE WHEN provider = ? THEN 0 ELSE 1 END
         LIMIT 1`,
        Number(userId),
        Number(animeId),
        provider,
        Number(externalSeason),
        Number(externalEpisode),
        provider
      )
      .catch(() => null);
    if (userEp) {
      return {
        canonical_season: Number(userEp.canonical_season),
        canonical_episode: Number(userEp.canonical_episode),
        episode_type: userEp.episode_type || 'regular',
        mapping_source: 'user_override',
        confidence: 1.0,
        is_manual_override: true,
        mapping_scope: 'personal',
      };
    }

    const userCanon = await getUserCanonicalOverride(userId, animeId);
    if (
      userCanon &&
      userCanon.default_tvdb_season !== null &&
      userCanon.tvdb_episode_offset !== null &&
      Number(externalSeason) === Number(userCanon.default_tvdb_season) &&
      Number(userCanon.tvdb_episode_offset) > 0 &&
      Number(externalEpisode) > Number(userCanon.tvdb_episode_offset)
    ) {
      return {
        canonical_season: 1,
        canonical_episode: Number(externalEpisode) - Number(userCanon.tvdb_episode_offset),
        episode_type: Number(userCanon.default_tvdb_season) === 0 ? 'special' : 'regular',
        mapping_source: 'user_override',
        confidence: 1.0,
        is_manual_override: true,
        mapping_scope: 'personal',
      };
    }
  }

  // 2. Shared global episode mapping
  if (canonicalAnimeId) {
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
        mapping_scope: 'global',
      };
    }
  }

  // 3. Canonical offset fallback (from in-memory read-only canonical or DB)
  const canonical =
    canonicalOverride ||
    (canonicalAnimeId ? await db.get('SELECT * FROM canonical_anime WHERE id = ?', canonicalAnimeId) : null);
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
        mapping_scope: canonical.mapping_scope || 'global',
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
    mapping_scope: 'global',
  };
}

/**
 * Translates a canonical (season, episode) into external (TVDB/Sonarr) season & episode,
 * honoring per-user overrides first before falling back to shared global mappings.
 */
export async function mapCanonicalToExternalEpisode(
  canonicalAnimeId,
  provider,
  canonicalSeason,
  canonicalEpisode,
  { userId = null, animeId = null } = {}
) {
  if (userId && animeId) {
    const userEp = await db
      .get(
        `SELECT * FROM user_episode_mapping_overrides
         WHERE user_id = ? AND anime_id = ? AND provider IN (?, 'tvdb')
           AND canonical_season = ? AND canonical_episode = ?
         ORDER BY CASE WHEN provider = ? THEN 0 ELSE 1 END
         LIMIT 1`,
        Number(userId),
        Number(animeId),
        provider,
        Number(canonicalSeason),
        Number(canonicalEpisode),
        provider
      )
      .catch(() => null);
    if (userEp) {
      return {
        external_season: Number(userEp.external_season),
        external_episode: Number(userEp.external_episode),
        absolute_episode: userEp.absolute_episode !== null ? Number(userEp.absolute_episode) : null,
        episode_type: userEp.episode_type || 'regular',
        mapping_source: 'user_override',
        confidence: 1.0,
        is_manual_override: true,
        mapping_scope: 'personal',
      };
    }

    const userCanon = await getUserCanonicalOverride(userId, animeId);
    if (
      userCanon &&
      (userCanon.default_tvdb_season !== null || userCanon.tvdb_episode_offset !== null)
    ) {
      const defSeason =
        userCanon.default_tvdb_season !== null
          ? Number(userCanon.default_tvdb_season)
          : Number(canonicalSeason);
      const offset = Number(userCanon.tvdb_episode_offset || 0);
      return {
        external_season: defSeason,
        external_episode: Number(canonicalEpisode) + offset,
        absolute_episode: defSeason > 0 ? Number(canonicalEpisode) + offset : null,
        episode_type: defSeason === 0 ? 'special' : 'regular',
        mapping_source: 'user_override',
        confidence: 1.0,
        is_manual_override: true,
        mapping_scope: 'personal',
      };
    }
  }

  if (canonicalAnimeId) {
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
        mapping_scope: 'global',
      };
    }
  }

  const canonical = canonicalAnimeId
    ? await db.get('SELECT * FROM canonical_anime WHERE id = ?', canonicalAnimeId)
    : null;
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
      mapping_scope: 'global',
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
    mapping_scope: 'global',
  };
}

/**
 * Persists a personal per-user canonical identity override strictly isolated to `userId` & `anime.id`.
 * NEVER mutates shared global `canonical_anime` rows belonging to other users.
 */
export async function saveUserCanonicalOverride(userId, anime, patch) {
  const uid = Number(userId || anime.user_id);
  const { canonical: baseCanonical } = await resolveOrCreateCanonicalIdentity(anime, { userId: uid });

  const parseNumOrNull = (val) =>
    val !== undefined && val !== '' && val !== null && Number.isFinite(Number(val)) ? Number(val) : null;
  const parseStrOrNull = (val) =>
    val !== undefined && val !== '' && val !== null ? String(val).trim() : null;

  await db.run(
    `INSERT INTO user_canonical_overrides (
       user_id, anime_id, anilist_id, mal_id, anidb_id, tvdb_id, tmdb_id, imdb_id,
       sonarr_series_id, default_tvdb_season, tvdb_episode_offset, notes, updated_at
     ) VALUES (
       @user_id, @anime_id, @anilist_id, @mal_id, @anidb_id, @tvdb_id, @tmdb_id, @imdb_id,
       @sonarr_series_id, @default_tvdb_season, @tvdb_episode_offset, @notes, datetime('now')
     )
     ON CONFLICT(user_id, anime_id) DO UPDATE SET
       anilist_id = COALESCE(excluded.anilist_id, user_canonical_overrides.anilist_id),
       mal_id = COALESCE(excluded.mal_id, user_canonical_overrides.mal_id),
       anidb_id = COALESCE(excluded.anidb_id, user_canonical_overrides.anidb_id),
       tvdb_id = COALESCE(excluded.tvdb_id, user_canonical_overrides.tvdb_id),
       tmdb_id = COALESCE(excluded.tmdb_id, user_canonical_overrides.tmdb_id),
       imdb_id = COALESCE(excluded.imdb_id, user_canonical_overrides.imdb_id),
       sonarr_series_id = COALESCE(excluded.sonarr_series_id, user_canonical_overrides.sonarr_series_id),
       default_tvdb_season = COALESCE(excluded.default_tvdb_season, user_canonical_overrides.default_tvdb_season),
       tvdb_episode_offset = COALESCE(excluded.tvdb_episode_offset, user_canonical_overrides.tvdb_episode_offset),
       notes = CASE WHEN excluded.notes != '' THEN excluded.notes ELSE user_canonical_overrides.notes END,
       updated_at = datetime('now')`,
    {
      user_id: uid,
      anime_id: Number(anime.id),
      anilist_id: parseNumOrNull(patch.anilist_id),
      mal_id: parseNumOrNull(patch.mal_id),
      anidb_id: parseNumOrNull(patch.anidb_id),
      tvdb_id: parseNumOrNull(patch.tvdb_id),
      tmdb_id: parseStrOrNull(patch.tmdb_id),
      imdb_id: parseStrOrNull(patch.imdb_id),
      sonarr_series_id: parseNumOrNull(patch.sonarr_series_id),
      default_tvdb_season: parseNumOrNull(patch.default_tvdb_season),
      tvdb_episode_offset: parseNumOrNull(patch.tvdb_episode_offset),
      notes: String(patch.notes || patch.reason || '').slice(0, 240),
    }
  );

  // Sync updated external IDs ONLY onto this user's own anime row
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
       WHERE id = @id AND user_id = @user_id`,
      {
        id: Number(anime.id),
        user_id: uid,
        anilist_id: parseNumOrNull(patch.anilist_id),
        mal_id: parseNumOrNull(patch.mal_id),
        anidb_id: parseNumOrNull(patch.anidb_id),
        tvdb_id: parseNumOrNull(patch.tvdb_id),
        tmdb_id: parseStrOrNull(patch.tmdb_id),
        imdb_id: parseStrOrNull(patch.imdb_id),
        sonarr_series_id: parseNumOrNull(patch.sonarr_series_id),
      }
    );
  }

  const userOverride = await getUserCanonicalOverride(uid, anime.id);
  return applyUserCanonicalOverlay(baseCanonical, userOverride);
}

/**
 * Persists a personal per-user episode mapping override strictly isolated to `userId` & `anime.id`.
 */
export async function saveUserEpisodeMappingOverride(userId, anime, entry) {
  const uid = Number(userId || anime.user_id);
  const { canonical } = await resolveOrCreateCanonicalIdentity(anime, { userId: uid });
  const provider = String(entry.provider || 'tvdb').toLowerCase();
  const cSeason = Math.max(0, Number(entry.canonical_season ?? 1));
  const cEp = Math.max(1, Number(entry.canonical_episode));
  const eSeason = Math.max(0, Number(entry.external_season ?? cSeason));
  const eEp = Math.max(1, Number(entry.external_episode ?? cEp));
  const absEp =
    entry.absolute_episode !== undefined && entry.absolute_episode !== null && entry.absolute_episode !== ''
      ? Number(entry.absolute_episode)
      : null;
  const epType = ['regular', 'ova', 'ona', 'special', 'movie', 'recap'].includes(
    String(entry.episode_type || '').toLowerCase()
  )
    ? String(entry.episode_type).toLowerCase()
    : 'regular';

  await db.run(
    `INSERT INTO user_episode_mapping_overrides (
       user_id, anime_id, provider, canonical_season, canonical_episode,
       external_season, external_episode, absolute_episode, episode_type,
       episode_title, air_date, notes, updated_at
     ) VALUES (
       @user_id, @anime_id, @provider, @canonical_season, @canonical_episode,
       @external_season, @external_episode, @absolute_episode, @episode_type,
       @episode_title, @air_date, @notes, datetime('now')
     )
     ON CONFLICT(user_id, anime_id, provider, canonical_season, canonical_episode) DO UPDATE SET
       external_season = excluded.external_season,
       external_episode = excluded.external_episode,
       absolute_episode = excluded.absolute_episode,
       episode_type = excluded.episode_type,
       episode_title = CASE WHEN excluded.episode_title != '' THEN excluded.episode_title ELSE user_episode_mapping_overrides.episode_title END,
       air_date = COALESCE(excluded.air_date, user_episode_mapping_overrides.air_date),
       notes = excluded.notes,
       updated_at = datetime('now')`,
    {
      user_id: uid,
      anime_id: Number(anime.id),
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

  return getEpisodeMappingsForCanonical(canonical.id, provider, { userId: uid, animeId: anime.id });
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

/**
 * Parses fansub/anime release titles to extract release group, season, episode,
 * absolute episode numbering, resolution, codec, HDR, audio/subtitle traits, batch & special flags.
 */
export function parseAnimeReleaseTitle(rawTitle) {
  const title = String(rawTitle || '').trim();
  const clean = title.replace(/\.(mkv|mp4|avi|ts|m4v|webm)$/i, '');

  // Fansub [Group] prefix or scene -Group suffix
  const bracketGroup = clean.match(/^\[([^\]]{1,40})\]/);
  const suffixGroup = !bracketGroup ? clean.match(/-([A-Za-z0-9][A-Za-z0-9._]{1,24})(?:\s*\[[^\]]+\])?$/) : null;
  const releaseGroup = bracketGroup ? bracketGroup[1].trim() : suffixGroup ? suffixGroup[1].trim() : null;

  // Season & episode parsing (SxxExx, Season X, or anime " - 1071 " / " - 05 ")
  let seasonNumber = null;
  let episodeNumber = null;
  let absoluteEpisodeNumber = null;

  const sxe = clean.match(/\bS(\d{1,2})\s*E(\d{1,4})(?:v\d)?\b/i);
  if (sxe) {
    seasonNumber = Number(sxe[1]);
    episodeNumber = Number(sxe[2]);
  } else {
    const seasonWord = clean.match(/\b(?:Season|S)\s*0?(\d{1,2})\b/i) || clean.match(/\b(\d)(?:nd|rd|th)\s+Season\b/i);
    if (seasonWord) seasonNumber = Number(seasonWord[1]);

    // Anime fansub convention: "[Group] Show Title - 1071 (1080p)" or " - 05v2 "
    const dashEp = clean.match(/\s-\s0*(\d{1,4})(?:v(\d))?(?:\s|\[|\(|$)/i);
    const epWord = !dashEp ? clean.match(/\b(?:Ep(?:isode)?\.?\s*|E)0*(\d{1,4})(?:v\d)?\b/i) : null;
    const rawEp = dashEp ? Number(dashEp[1]) : epWord ? Number(epWord[1]) : null;
    if (rawEp !== null && Number.isFinite(rawEp)) {
      episodeNumber = rawEp;
      if (seasonNumber === null || rawEp >= 25) {
        absoluteEpisodeNumber = rawEp;
      }
    }
  }

  const versionMatch = clean.match(/\bv(\d)\b/i);
  const version = versionMatch ? Number(versionMatch[1]) : 1;

  const t = clean.toLowerCase();
  const resolution = /\b(2160p|4k|uhd)\b/i.test(t)
    ? '2160p'
    : /\b1080p\b/i.test(t)
    ? '1080p'
    : /\b720p\b/i.test(t)
    ? '720p'
    : /\b(480p|576p|sd)\b/i.test(t)
    ? '480p'
    : null;

  const videoCodec = /\bav1\b/i.test(t)
    ? 'AV1'
    : /\b(hevc|x265|h\.?265)\b/i.test(t)
    ? 'HEVC/x265'
    : /\b(x264|h\.?264|avc)\b/i.test(t)
    ? 'x264'
    : null;

  const hdrFormat = /\b(dovi|dolby\.?\s?vision|\bdv\b)\b/i.test(t)
    ? 'Dolby Vision'
    : /\bhdr10\+\b/i.test(t)
    ? 'HDR10+'
    : /\bhdr10\b/i.test(t)
    ? 'HDR10'
    : /\bhdr\b/i.test(t)
    ? 'HDR'
    : /\b10[- ]?bit\b/i.test(t)
    ? '10-bit'
    : null;

  const audioLanguages = [];
  const dualAudio = /\b(dual[- .]?audio|multi[- .]?audio|eng\+jpn|jpn\+eng|dub\+sub)\b/i.test(t);
  if (dualAudio) {
    audioLanguages.push('English', 'Japanese');
  } else {
    if (/\b(english|eng\s*dub|\bdub(?:bed)?\b)\b/i.test(t)) audioLanguages.push('English');
    if (/\b(japanese|jpn|jap)\b/i.test(t)) audioLanguages.push('Japanese');
  }

  const subtitleLanguages = [];
  if (/\b(multi[- .]?subs?|multiple\s*subtitles?)\b/i.test(t)) subtitleLanguages.push('Multi-Sub');
  if (/\b(eng[- .]?subs?|english\s*subs?|subbed|softsub|ass)\b/i.test(t)) subtitleLanguages.push('English');

  const isBatch =
    /\b(batch|complete|season\s*\d+\s*complete|s\d{1,2}\s*complete)\b/i.test(t) ||
    /\b\d{2}\s*[-~]\s*\d{2,3}\b/.test(clean);
  const isSpecial =
    seasonNumber === 0 ||
    /\b(ova|oad|specials?|sp\d{1,2}|ncop|nced|extras?)\b/i.test(t);
  const isRecap = /\b(recap|summary)\b/i.test(t) || /\s-\s\d+\.5\b/.test(clean);

  // Strip bracket tags & technical tokens to obtain clean show title for similarity checking
  const strippedTitle = clean
    .replace(/^\[[^\]]+\]\s*/, '')
    .replace(/\[[^\]]*\]|\([^)]*\)/g, ' ')
    .replace(/\bS\d{1,2}E\d{1,4}(?:v\d)?\b.*$/i, '')
    .replace(/\s-\s0*\d{1,4}(?:v\d)?\b.*$/i, '')
    .replace(/\b(2160p|1080p|720p|480p|hevc|x265|x264|h\.?264|h\.?265|av1|bluray|web-dl|webrip|bdrip|dual[- .]?audio|10[- ]?bit|flac|aac).*$/i, '')
    .replace(/[._]+/g, ' ')
    .trim();

  return {
    releaseGroup,
    seasonNumber,
    episodeNumber,
    absoluteEpisodeNumber,
    version,
    resolution,
    videoCodec,
    hdrFormat,
    dualAudio,
    audioLanguages: [...new Set(audioLanguages)],
    subtitleLanguages: [...new Set(subtitleLanguages)],
    isBatch,
    isSpecial,
    isRecap,
    strippedTitle,
  };
}

/**
 * Flags potentially incorrect season, episode, special/OVA, or title mappings in an Arr release.
 */
export function detectReleaseMappingIssues(release, anime, { canonical = null, targetSeason = null } = {}) {
  const warnings = [];
  const parsed = parseAnimeReleaseTitle(release?.title || '');
  const fmt = String(anime?.format || 'TV').toUpperCase();
  const effectiveSeason =
    targetSeason !== null && targetSeason !== undefined
      ? Number(targetSeason)
      : canonical?.default_tvdb_season !== null && canonical?.default_tvdb_season !== undefined
      ? Number(canonical.default_tvdb_season)
      : null;

  if (parsed.seasonNumber !== null && effectiveSeason !== null && parsed.seasonNumber !== effectiveSeason) {
    warnings.push(
      `Season mismatch: release indicates S${String(parsed.seasonNumber).padStart(2, '0')} but mapped target is S${String(effectiveSeason).padStart(2, '0')}`
    );
  }

  if (['OVA', 'SPECIAL'].includes(fmt) && !parsed.isSpecial && parsed.seasonNumber !== null && parsed.seasonNumber > 0) {
    warnings.push(`Type mismatch: ${fmt} anime matched against regular Season ${parsed.seasonNumber} release`);
  }

  const totalEps = Number(anime?.episodes_total || 0);
  const offset = Number(canonical?.tvdb_episode_offset || 0);
  if (
    fmt !== 'MOVIE' &&
    totalEps > 0 &&
    parsed.episodeNumber !== null &&
    !parsed.isBatch &&
    parsed.episodeNumber > totalEps + offset + 2 &&
    parsed.absoluteEpisodeNumber === null
  ) {
    warnings.push(
      `Episode #${parsed.episodeNumber} exceeds expected range (1..${totalEps + offset}) — verify episode offset`
    );
  }

  if (anime?.title && parsed.strippedTitle) {
    const candidates = [anime.title, ...(anime.alt_titles || [])].filter(Boolean);
    const bestSim = Math.max(...candidates.map((c) => tokenJaccard(c, parsed.strippedTitle)), 0);
    if (bestSim < 0.18 && parsed.strippedTitle.length >= 4) {
      warnings.push(`Low title similarity (${Math.round(bestSim * 100)}%) — possible incorrect indexer match`);
    }
  }

  return { parsed, warnings };
}

/**
 * Detects duplicate anime records in a user's library (shared AniList/MAL/TVDB IDs or normalized title+year).
 */
export function detectDuplicateAnimeInLibrary(animeList) {
  const duplicates = [];
  const seenPairs = new Set();

  const byKey = new Map();
  const addKey = (key, reason, anime) => {
    if (!byKey.has(key)) byKey.set(key, { reason, items: [] });
    byKey.get(key).items.push(anime);
  };

  for (const a of animeList || []) {
    if (a.anilist_id) addKey(`anilist:${a.anilist_id}`, 'Shared AniList ID', a);
    if (a.mal_id) addKey(`mal:${a.mal_id}`, 'Shared MyAnimeList ID', a);
    const norm = normalizeCompareTitle(a.title);
    if (norm) {
      addKey(`title:${norm}:${a.release_year || ''}:${String(a.format || 'TV').toUpperCase()}`, 'Identical Title & Year', a);
    }
  }

  for (const group of byKey.values()) {
    if (group.items.length < 2) continue;
    const idsKey = group.items
      .map((i) => i.id)
      .sort((a, b) => a - b)
      .join(',');
    if (seenPairs.has(idsKey)) continue;
    seenPairs.add(idsKey);
    duplicates.push({
      reason: group.reason,
      items: group.items.map((i) => ({
        id: i.id,
        title: i.title,
        format: i.format,
        release_year: i.release_year,
        anilist_id: i.anilist_id,
        mal_id: i.mal_id,
        watch_status: i.watch_status,
      })),
    });
  }

  return duplicates;
}

