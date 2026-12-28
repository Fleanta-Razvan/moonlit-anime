import db, { safeJsonParse, getAllAnimeForUser } from '../db.js';
import { fetchWithMetadataCache, rateLimitedFetch } from '../metadata/cache.js';

const ANILIST_URL = 'https://graphql.anilist.co';

const RELATIONS_QUERY = `
query ($id: Int) {
  Media(id: $id, type: ANIME) {
    id
    title { english romaji native }
    format
    episodes
    seasonYear
    status
    coverImage { large }
    studios(isMain: true) { nodes { name } }
    relations {
      edges {
        relationType
        node {
          id
          type
          title { english romaji native }
          format
          episodes
          seasonYear
          status
          coverImage { large }
        }
      }
    }
  }
}
`;

const RELATION_LABELS = {
  PREQUEL: 'Prequel (Watch Before)',
  SEQUEL: 'Sequel (Watch Next)',
  PARENT: 'Parent Story',
  SIDE_STORY: 'Side Story / OVA',
  SPIN_OFF: 'Spin-Off',
  ALTERNATIVE: 'Alternate Adaptation / Retelling',
  SUMMARY: 'Compilation / Recap Movie',
  COMPILATION: 'Compilation',
  ADAPTATION: 'Source Material (Manga / Light Novel)',
  CHARACTER: 'Shared Universe / Cameo',
  OTHER: 'Related Entry',
};

/**
 * Fetches & persists AniList franchise relations (cached locally with stale-while-revalidate).
 */
export async function fetchAndStoreAnimeRelations(anilistId, { forceRefresh = false } = {}) {
  const idNum = Number(anilistId);
  if (!Number.isFinite(idNum) || idNum <= 0) return { relations: [], studio: null };

  const cached = await fetchWithMetadataCache({
    provider: 'anilist',
    cacheKey: `anilist:relations:${idNum}`,
    ttlMs: 7 * 24 * 60 * 60 * 1000,
    staleWindowMs: 30 * 24 * 60 * 60 * 1000,
    forceRefresh,
    fetcher: async () => {
      const res = await rateLimitedFetch(
        'anilist',
        ANILIST_URL,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({ query: RELATIONS_QUERY, variables: { id: idNum } }),
        },
        { timeoutMs: 12000 }
      );
      if (!res.ok) throw new Error(`AniList HTTP ${res.status}`);
      const json = await res.json();
      return json?.data?.Media || null;
    },
  }).catch(() => ({ data: null }));

  const media = cached?.data;
  if (!media) {
    const existing = await db.all(
      'SELECT * FROM anime_relations WHERE source_anilist_id = ? ORDER BY target_year ASC, id ASC',
      idNum
    );
    return { relations: existing, studio: null };
  }

  const studio = media.studios?.nodes?.[0]?.name || null;
  const edges = Array.isArray(media.relations?.edges) ? media.relations.edges : [];

  await db.transaction(async (tx) => {
    for (const edge of edges) {
      const node = edge?.node;
      if (!node?.id) continue;
      const title = node.title?.english || node.title?.romaji || node.title?.native || `AniList #${node.id}`;
      await tx.run(
        `INSERT INTO anime_relations (
           source_anilist_id, target_anilist_id, relation_type, target_title,
           target_format, target_year, target_episodes, target_poster_url, target_status, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
         ON CONFLICT(source_anilist_id, target_anilist_id, relation_type) DO UPDATE SET
           target_title = excluded.target_title,
           target_format = excluded.target_format,
           target_year = excluded.target_year,
           target_episodes = excluded.target_episodes,
           target_poster_url = excluded.target_poster_url,
           target_status = excluded.target_status,
           updated_at = datetime('now')`,
        idNum,
        Number(node.id),
        String(edge.relationType || 'OTHER'),
        title,
        String(node.format || node.type || 'TV'),
        node.seasonYear ? Number(node.seasonYear) : null,
        node.episodes ? Number(node.episodes) : null,
        node.coverImage?.large || null,
        String(node.status || 'UNKNOWN')
      );
    }
  });

  const stored = await db.all(
    'SELECT * FROM anime_relations WHERE source_anilist_id = ? ORDER BY target_year ASC, id ASC',
    idNum
  );
  return { relations: stored, studio };
}

/**
 * Builds an annotated Franchise Relationship Graph & Recommended Watch Order for an anime.
 */
export async function buildAnimeRelationshipGraph(userId, anime, { forceRefresh = false } = {}) {
  const userLibrary = await getAllAnimeForUser(userId);
  const byAniList = new Map();
  for (const a of userLibrary) {
    if (a.anilist_id) byAniList.set(Number(a.anilist_id), a);
  }

  let storedEdges = [];
  if (anime.anilist_id) {
    const existing = await db.all(
      'SELECT * FROM anime_relations WHERE source_anilist_id = ? ORDER BY target_year ASC, id ASC',
      Number(anime.anilist_id)
    );
    if (existing.length > 0 && !forceRefresh) {
      storedEdges = existing;
    } else {
      const fetched = await fetchAndStoreAnimeRelations(anime.anilist_id, { forceRefresh });
      storedEdges = fetched.relations || [];
      if (fetched.studio && !anime.studio) {
        await db.run('UPDATE anime SET studio = ? WHERE id = ? AND user_id = ?', fetched.studio, anime.id, userId).catch(() => {});
      }
    }
  }

  const annotate = (edge) => {
    const inLib = byAniList.get(Number(edge.target_anilist_id)) || null;
    const yr = edge.target_year ? Number(edge.target_year) : null;
    const eps = edge.target_episodes ? Number(edge.target_episodes) : null;
    return {
      anilist_id: Number(edge.target_anilist_id),
      target_anilist_id: Number(edge.target_anilist_id),
      relation_type: edge.relation_type,
      relation_label: RELATION_LABELS[edge.relation_type] || edge.relation_type,
      title: edge.target_title,
      format: edge.target_format,
      year: yr,
      release_year: yr,
      episodes: eps,
      episodes_total: eps,
      poster_url: edge.target_poster_url || null,
      status: edge.target_status || 'UNKNOWN',
      airing_status: edge.target_status || 'UNKNOWN',
      in_library: Boolean(inLib),
      local_anime_id: inLib?.id || null,
      library_anime_id: inLib?.id || null,
      local_watch_status: inLib?.watch_status || null,
      watch_status: inLib?.watch_status || null,
      local_tier: inLib?.tier || null,
      tier: inLib?.tier || null,
    };
  };

  const annotated = storedEdges.map(annotate);
  const prequels = annotated.filter((e) => e.relation_type === 'PREQUEL').sort((a, b) => (a.release_year || 9999) - (b.release_year || 9999));
  const sequels = annotated.filter((e) => e.relation_type === 'SEQUEL').sort((a, b) => (a.release_year || 9999) - (b.release_year || 9999));
  const sideStories = annotated.filter((e) => ['SIDE_STORY', 'SPIN_OFF', 'PARENT', 'CHARACTER'].includes(e.relation_type));
  const adaptations = annotated.filter((e) => ['ADAPTATION', 'ALTERNATIVE', 'SUMMARY', 'COMPILATION'].includes(e.relation_type));

  // Build recommended watch order sequence (Prequels -> Current -> Sequels -> Optional Side Stories)
  const watchOrder = [
    ...prequels.map((p, idx) => ({
      step: idx + 1,
      role: 'prequel',
      required: true,
      note: 'Watch before this entry',
      ...p,
    })),
    {
      step: prequels.length + 1,
      role: 'current',
      required: true,
      note: 'Current entry',
      anilist_id: anime.anilist_id || 0,
      target_anilist_id: anime.anilist_id || null,
      relation_type: 'CURRENT',
      relation_label: 'Current Entry',
      title: anime.title,
      format: anime.format,
      year: anime.release_year || null,
      release_year: anime.release_year,
      episodes: anime.episodes_total || null,
      episodes_total: anime.episodes_total,
      poster_url: anime.poster_url,
      status: anime.airing_status,
      airing_status: anime.airing_status,
      in_library: true,
      local_anime_id: anime.id,
      library_anime_id: anime.id,
      local_watch_status: anime.watch_status,
      watch_status: anime.watch_status,
      local_tier: anime.tier,
      tier: anime.tier,
    },
    ...sequels.map((s, idx) => ({
      step: prequels.length + 2 + idx,
      role: 'sequel',
      required: true,
      note: 'Direct continuation',
      ...s,
    })),
    ...sideStories.map((s, idx) => ({
      step: prequels.length + sequels.length + 2 + idx,
      role: 'optional',
      required: false,
      note: 'Optional side story / spin-off',
      ...s,
    })),
  ];

  return {
    animeId: anime.id,
    anilistId: anime.anilist_id || null,
    studio: anime.studio || null,
    totalRelations: annotated.length,
    watchOrder,
    groups: {
      prequels,
      sequels,
      sideStories,
      adaptations,
    },
    relations: annotated,
  };
}

/**
 * Mapping history & rollback support for canonical_anime.
 */
export async function getCanonicalMappingHistory(canonicalAnimeId) {
  const rows = await db.all(
    `SELECT * FROM canonical_mapping_history
     WHERE canonical_anime_id = ?
     ORDER BY id DESC LIMIT 30`,
    Number(canonicalAnimeId)
  );
  return rows.map((r) => ({
    id: Number(r.id),
    canonical_anime_id: Number(r.canonical_anime_id),
    user_id: r.user_id ? Number(r.user_id) : null,
    action: r.action,
    previous: safeJsonParse(r.previous_json, {}),
    next: safeJsonParse(r.next_json, {}),
    reason: r.reason || '',
    created_at: r.created_at,
  }));
}

export async function rollbackCanonicalMapping(canonicalAnimeId, historyId, userId, animeId = null) {
  const entry = await db.get(
    `SELECT * FROM canonical_mapping_history WHERE id = ? AND canonical_anime_id = ?`,
    Number(historyId),
    Number(canonicalAnimeId)
  );
  if (!entry) return null;
  const current = await db.get('SELECT * FROM canonical_anime WHERE id = ?', Number(canonicalAnimeId));
  if (!current) return null;

  const target = safeJsonParse(entry.previous_json, {});
  await db.transaction(async (tx) => {
    await tx.run(
      `UPDATE canonical_anime SET
         anilist_id = ?, mal_id = ?, anidb_id = ?, tvdb_id = ?, tmdb_id = ?, imdb_id = ?,
         default_tvdb_season = ?, tvdb_episode_offset = ?, mapping_source = ?, manual_override = ?,
         updated_at = datetime('now')
       WHERE id = ?`,
      target.anilist_id ?? null,
      target.mal_id ?? null,
      target.anidb_id ?? null,
      target.tvdb_id ?? null,
      target.tmdb_id ?? null,
      target.imdb_id ?? null,
      target.default_tvdb_season ?? null,
      Number(target.tvdb_episode_offset || 0),
      target.mapping_source || 'rollback',
      target.manual_override ? 1 : 0,
      Number(canonicalAnimeId)
    );
    if (animeId) {
      await tx.run(
        `UPDATE anime SET
           anilist_id = ?, mal_id = ?, anidb_id = ?, tvdb_id = ?, tmdb_id = ?, imdb_id = ?,
           updated_at = datetime('now')
         WHERE id = ? AND user_id = ?`,
        target.anilist_id ?? null,
        target.mal_id ?? null,
        target.anidb_id ?? null,
        target.tvdb_id ?? null,
        target.tmdb_id ?? null,
        target.imdb_id ?? null,
        Number(animeId),
        userId
      );
    }
    await tx.run(
      `INSERT INTO canonical_mapping_history (canonical_anime_id, user_id, action, previous_json, next_json, reason)
       VALUES (?, ?, 'rollback', ?, ?, ?)`,
      Number(canonicalAnimeId),
      userId,
      JSON.stringify({
        anilist_id: current.anilist_id,
        mal_id: current.mal_id,
        anidb_id: current.anidb_id,
        tvdb_id: current.tvdb_id,
        default_tvdb_season: current.default_tvdb_season,
        tvdb_episode_offset: current.tvdb_episode_offset,
      }),
      JSON.stringify(target),
      `Rolled back to snapshot #${historyId}`
    );
  });

  return db.get('SELECT * FROM canonical_anime WHERE id = ?', Number(canonicalAnimeId));
}

export async function listUncertainMatches(userId, status = 'pending') {
  const rows = await db.all(
    `SELECT u.*, a.title AS candidate_title, a.poster_url AS candidate_poster_url, a.release_year AS candidate_year
     FROM uncertain_matches u
     LEFT JOIN anime a ON a.id = u.candidate_anime_id
     WHERE u.user_id = ? AND u.status = ?
     ORDER BY u.confidence DESC, u.id DESC LIMIT 50`,
    userId,
    status
  );
  return rows.map((r) => ({
    ...r,
    id: Number(r.id),
    candidate_anime_id: r.candidate_anime_id ? Number(r.candidate_anime_id) : null,
    confidence: Number(r.confidence || 0),
    payload: safeJsonParse(r.payload_json, {}),
  }));
}

export async function resolveUncertainMatch(userId, matchId, { action, animeId = null }) {
  const row = await db.get(
    'SELECT * FROM uncertain_matches WHERE id = ? AND user_id = ?',
    Number(matchId),
    userId
  );
  if (!row) return null;

  if (action === 'approve') {
    const targetAnimeId = Number(animeId || row.candidate_anime_id);
    if (!targetAnimeId) throw new Error('Select a target anime to approve this match.');
    const col =
      row.provider === 'emby'
        ? 'emby_item_id'
        : row.provider === 'jellyfin'
        ? 'jellyfin_item_id'
        : 'plex_rating_key';
    await db.run(
      `UPDATE anime SET ${col} = ?, updated_at = datetime('now') WHERE id = ? AND user_id = ?`,
      row.external_item_id,
      targetAnimeId,
      userId
    );
    await db.run(
      `UPDATE uncertain_matches SET status = 'approved', candidate_anime_id = ?, resolved_at = datetime('now') WHERE id = ?`,
      targetAnimeId,
      row.id
    );
    return { ok: true, status: 'approved', animeId: targetAnimeId };
  }

  await db.run(
    `UPDATE uncertain_matches SET status = 'rejected', resolved_at = datetime('now') WHERE id = ?`,
    row.id
  );
  return { ok: true, status: 'rejected' };
}
