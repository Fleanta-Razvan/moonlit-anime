import db, { safeJsonParse, getAllAnimeForUser, getAnimeByIdForUser } from '../db.js';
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

  // Multi-hop BFS Interactive Graph (up to 2 hops from cached anime_relations, cycle-safe, capped at 35 nodes)
  const MAX_GRAPH_NODES = 35;
  const nodesMap = new Map();
  const edgesList = [];
  const edgeDedup = new Set();
  let cycleCount = 0;
  let truncated = false;

  const rootAlId = anime.anilist_id ? Number(anime.anilist_id) : 0;
  const rootKey = rootAlId ? `al:${rootAlId}` : `local:${anime.id}`;
  nodesMap.set(rootKey, {
    id: rootKey,
    anilist_id: rootAlId || null,
    title: anime.title,
    format: anime.format || 'TV',
    year: anime.release_year || null,
    episodes: anime.episodes_total || null,
    poster_url: anime.poster_url || null,
    status: anime.airing_status || 'UNKNOWN',
    in_library: true,
    local_anime_id: anime.id,
    watch_status: anime.watch_status || 'wishlist',
    tier: anime.tier || null,
    is_root: true,
    hop: 0,
    provider: 'moonlit',
  });

  if (rootAlId > 0) {
    const visitedAl = new Set([rootAlId]);
    const queue = [{ alId: rootAlId, hop: 0 }];

    while (queue.length > 0 && nodesMap.size < MAX_GRAPH_NODES) {
      const { alId, hop } = queue.shift();
      if (hop >= 2) continue;
      const rows =
        hop === 0
          ? storedEdges
          : await db.all(
              'SELECT * FROM anime_relations WHERE source_anilist_id = ? ORDER BY target_year ASC, id ASC',
              alId
            );
      const fromKey = `al:${alId}`;

      for (const e of rows) {
        const targetId = Number(e.target_anilist_id);
        if (!targetId) continue;
        const toKey = `al:${targetId}`;

        const edgeKey = `${fromKey}->${toKey}:${e.relation_type}`;
        if (!edgeDedup.has(edgeKey)) {
          edgeDedup.add(edgeKey);
          edgesList.push({
            id: edgeKey,
            source: fromKey,
            target: toKey,
            relation_type: e.relation_type,
            relation_label: RELATION_LABELS[e.relation_type] || e.relation_type,
            provider: 'anilist',
          });
        }

        if (visitedAl.has(targetId)) {
          if (targetId === rootAlId || hop >= 1) cycleCount += 1;
          continue;
        }
        if (nodesMap.size >= MAX_GRAPH_NODES) {
          truncated = true;
          continue;
        }

        visitedAl.add(targetId);
        const inLib = byAniList.get(targetId) || null;
        nodesMap.set(toKey, {
          id: toKey,
          anilist_id: targetId,
          title: e.target_title,
          format: e.target_format || 'TV',
          year: e.target_year ? Number(e.target_year) : null,
          episodes: e.target_episodes ? Number(e.target_episodes) : null,
          poster_url: e.target_poster_url || null,
          status: e.target_status || 'UNKNOWN',
          in_library: Boolean(inLib),
          local_anime_id: inLib?.id || null,
          watch_status: inLib?.watch_status || null,
          tier: inLib?.tier || null,
          is_root: false,
          hop: hop + 1,
          relation_from_root: hop === 0 ? e.relation_type : 'RELATED',
          provider: 'anilist',
        });
        if (hop + 1 < 2) {
          queue.push({ alId: targetId, hop: hop + 1 });
        }
      }
    }
  }

  // Detect missing predecessors & unwatched sequels for immediate library guidance
  const missingPredecessors = prequels.filter((p) => !p.in_library || p.watch_status !== 'completed');
  const unwatchedSequels = sequels.filter((s) => !s.in_library || s.watch_status === 'wishlist');

  const currentNode = {
    step: prequels.length + 1,
    role: 'current',
    required: true,
    order_confidence: 'verified',
    order_reason: 'Selected anime entry',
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
  };

  // Build 4 grounded Watch-Order views distinguishing verified vs uncertain relationships
  const hasCycle = cycleCount > 0;
  const watchOrder = [
    ...prequels.map((p, idx) => ({
      step: idx + 1,
      role: 'prequel',
      required: true,
      order_confidence: hasCycle ? 'uncertain' : 'verified',
      order_reason: hasCycle
        ? 'Direct prequel edge from AniList (franchise contains cyclic links — verify placement)'
        : 'Direct AniList PREQUEL link — watch before this entry',
      note: 'Watch before this entry',
      ...p,
    })),
    currentNode,
    ...sequels.map((s, idx) => ({
      step: prequels.length + 2 + idx,
      role: 'sequel',
      required: true,
      order_confidence: hasCycle ? 'uncertain' : 'verified',
      order_reason: hasCycle
        ? 'Direct sequel edge from AniList (franchise contains cyclic links — verify placement)'
        : 'Direct AniList SEQUEL link — direct story continuation',
      note: 'Direct continuation',
      ...s,
    })),
    ...sideStories.map((s, idx) => ({
      step: prequels.length + sequels.length + 2 + idx,
      role: 'optional',
      required: false,
      order_confidence: s.release_year ? 'inferred' : 'uncertain',
      order_reason: s.release_year
        ? `Optional ${s.relation_label.toLowerCase()} (${s.release_year}) — can be watched anytime after parent story`
        : `Optional ${s.relation_label.toLowerCase()} with unknown air date`,
      note: 'Optional side story / spin-off',
      ...s,
    })),
  ];

  const mainStoryOrder = watchOrder.filter((w) => w.required);
  const releaseOrder = [...watchOrder]
    .sort((a, b) => (a.release_year || 9999) - (b.release_year || 9999))
    .map((item, idx) => ({
      ...item,
      step: idx + 1,
      order_confidence: item.release_year ? 'verified' : 'uncertain',
      order_reason: item.release_year ? `Released in ${item.release_year}` : 'Release year missing in provider metadata',
    }));
  const chronologicalOrder = [...watchOrder].map((item, idx) => ({
    ...item,
    step: idx + 1,
    order_confidence: item.role === 'prequel' || item.role === 'sequel' || item.role === 'current' ? (hasCycle ? 'uncertain' : 'verified') : 'uncertain',
    order_reason:
      item.role === 'prequel'
        ? 'Takes place before current entry per prequel relation'
        : item.role === 'sequel'
        ? 'Continues timeline after current entry per sequel relation'
        : item.role === 'current'
        ? 'Anchor entry'
        : 'Timeline placement of side stories/spin-offs is not strictly verified by metadata',
  }));

  return {
    animeId: anime.id,
    anilistId: anime.anilist_id || null,
    studio: anime.studio || null,
    totalRelations: annotated.length,
    watchOrder,
    watchOrders: {
      recommended: watchOrder,
      mainStory: mainStoryOrder,
      release: releaseOrder,
      chronological: chronologicalOrder,
    },
    alerts: {
      missingPredecessors: missingPredecessors.map((m) => ({
        anilist_id: m.anilist_id,
        title: m.title,
        watch_status: m.watch_status || 'not_in_library',
      })),
      unwatchedSequels: unwatchedSequels.map((s) => ({
        anilist_id: s.anilist_id,
        title: s.title,
        watch_status: s.watch_status || 'not_in_library',
      })),
    },
    graph: {
      rootId: rootKey,
      nodes: [...nodesMap.values()],
      edges: edgesList,
      truncated,
      maxNodes: MAX_GRAPH_NODES,
      cycleCount,
    },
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
 * Expands relations for any AniList node inside the interactive graph (cached via AniList SWR).
 */
export async function expandFranchiseNode(userId, anilistId, { forceRefresh = false } = {}) {
  const idNum = Number(anilistId);
  if (!Number.isFinite(idNum) || idNum <= 0) throw new Error('Valid AniList ID is required.');
  const { relations } = await fetchAndStoreAnimeRelations(idNum, { forceRefresh });
  const userLibrary = await getAllAnimeForUser(userId);
  const byAniList = new Map(userLibrary.filter((a) => a.anilist_id).map((a) => [Number(a.anilist_id), a]));

  const nodes = [];
  const edges = [];
  for (const e of relations || []) {
    const tid = Number(e.target_anilist_id);
    if (!tid) continue;
    const inLib = byAniList.get(tid) || null;
    nodes.push({
      id: `al:${tid}`,
      anilist_id: tid,
      title: e.target_title,
      format: e.target_format || 'TV',
      year: e.target_year ? Number(e.target_year) : null,
      episodes: e.target_episodes ? Number(e.target_episodes) : null,
      poster_url: e.target_poster_url || null,
      status: e.target_status || 'UNKNOWN',
      in_library: Boolean(inLib),
      local_anime_id: inLib?.id || null,
      watch_status: inLib?.watch_status || null,
      tier: inLib?.tier || null,
      is_root: false,
      provider: 'anilist',
    });
    edges.push({
      id: `al:${idNum}->al:${tid}:${e.relation_type}`,
      source: `al:${idNum}`,
      target: `al:${tid}`,
      relation_type: e.relation_type,
      relation_label: RELATION_LABELS[e.relation_type] || e.relation_type,
      provider: 'anilist',
    });
  }
  return { sourceId: `al:${idNum}`, nodes, edges };
}

/**
 * Adds a related franchise node directly to the user's watchlist (idempotent — returns existing if already present).
 */
export async function addRelatedNodeToLibrary(userId, node, { watchStatus = 'wishlist' } = {}) {
  const title = String(node?.title || '').trim();
  const alId = node?.anilist_id ? Number(node.anilist_id) : null;
  if (!title) throw new Error('Anime title is required.');

  if (alId) {
    const existing = await db.get('SELECT id, title, watch_status FROM anime WHERE user_id = ? AND anilist_id = ? LIMIT 1', userId, alId);
    if (existing) {
      if (watchStatus === 'completed' && existing.watch_status !== 'completed') {
        await db.run(
          `UPDATE anime SET watch_status = 'completed', date_completed = COALESCE(date_completed, datetime('now')), updated_at = datetime('now') WHERE id = ?`,
          existing.id
        );
      }
      return { ok: true, alreadyExisted: true, animeId: Number(existing.id) };
    }
  }

  const allowedStatus = ['wishlist', 'watching', 'completed', 'on_hold'].includes(watchStatus) ? watchStatus : 'wishlist';
  const epsTotal = node?.episodes ? Number(node.episodes) : null;
  const epsWatched = allowedStatus === 'completed' && epsTotal ? epsTotal : 0;
  const newId = await db.insertReturningId(
    `INSERT INTO anime (
       user_id, anilist_id, title, format, release_year, episodes_total, episodes_watched,
       watch_status, poster_url, airing_status, date_added, date_completed
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'), ?)`,
    userId,
    alId,
    title,
    String(node?.format || 'TV').slice(0, 24),
    node?.year ? Number(node.year) : null,
    epsTotal,
    epsWatched,
    allowedStatus,
    node?.poster_url || null,
    String(node?.status || 'UNKNOWN').slice(0, 32),
    allowedStatus === 'completed' ? new Date().toISOString() : null
  );
  const anime = await getAnimeByIdForUser(Number(newId), userId);
  return { ok: true, created: true, alreadyExisted: false, animeId: Number(newId), anime };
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
