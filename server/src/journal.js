import db, { getAnimeByIdForUser, getAllAnimeForUser } from './db.js';
import { getAnimeSubRatings } from './ratings/templates.js';
import { buildAnimeMetadataText, computeDeterministicSemanticVector, cosineSimilarity } from './ai/embeddings.js';

export async function listJournalEntries(userId, { animeId = null, search = '', year = null, includeSpoilers = true } = {}) {
  const clauses = ['j.user_id = ?'];
  const params = [userId];
  if (animeId) {
    clauses.push('j.anime_id = ?');
    params.push(Number(animeId));
  }
  if (!includeSpoilers) {
    clauses.push('j.has_spoiler = 0');
  }
  if (year) {
    clauses.push('(j.watched_date LIKE ? OR j.created_at LIKE ?)');
    params.push(`${year}%`, `${year}%`);
  }
  if (search && String(search).trim()) {
    const like = `%${String(search).trim().toLowerCase()}%`;
    clauses.push(
      '(LOWER(j.title) LIKE ? OR LOWER(j.body) LIKE ? OR LOWER(j.favorite_scene) LIKE ? OR LOWER(j.favorite_character) LIKE ? OR LOWER(COALESCE(a.title, \'\')) LIKE ?)'
    );
    params.push(like, like, like, like, like);
  }

  const rows = await db.all(
    `SELECT j.*, a.title AS anime_title, a.poster_url AS anime_poster_url, a.tier AS anime_tier
     FROM journal_entries j
     LEFT JOIN anime a ON a.id = j.anime_id
     WHERE ${clauses.join(' AND ')}
     ORDER BY COALESCE(j.watched_date, j.created_at) DESC, j.id DESC
     LIMIT 150`,
    ...params
  );

  // Also search across built-in anime personal notes & rewatch session notes when `search` is active
  let noteHits = [];
  if (search && String(search).trim() && !animeId) {
    const q = String(search).trim().toLowerCase();
    const allAnime = await getAllAnimeForUser(userId);
    for (const a of allAnime) {
      const fields = [
        ['Personal Notes', a.personal_notes],
        ['What I Liked', a.liked_summary],
        ['What I Disliked', a.disliked_summary],
        ['Favorite Characters', a.favorite_characters],
        ['Favorite Moments', a.favorite_moments],
        ['Relationship Notes', a.relationship_notes],
        ['Story Notes', a.story_notes],
      ];
      for (const [label, text] of fields) {
        if (text && text.toLowerCase().includes(q)) {
          noteHits.push({
            anime_id: a.id,
            anime_title: a.title,
            anime_poster_url: a.poster_url,
            field: label,
            snippet: text.slice(0, 240),
          });
        }
      }
    }
  }

  return {
    entries: rows.map((r) => ({
      ...r,
      id: Number(r.id),
      anime_id: r.anime_id ? Number(r.anime_id) : null,
      episode_number: r.episode_number ? Number(r.episode_number) : null,
      has_spoiler: Boolean(r.has_spoiler),
    })),
    noteHits: noteHits.slice(0, 40),
  };
}

export async function createJournalEntry(userId, payload) {
  const body = String(payload?.body || '').trim();
  const title = String(payload?.title || '').trim().slice(0, 140);
  if (!body && !title && !payload?.favorite_scene && !payload?.favorite_character) {
    throw new Error('Write a note, favorite scene, or reflection before saving.');
  }

  let animeId = payload?.anime_id ? Number(payload.anime_id) : null;
  if (animeId) {
    const owned = await getAnimeByIdForUser(animeId, userId);
    if (!owned) throw new Error('Referenced anime not found in your library.');
  }

  const id = await db.insertReturningId(
    `INSERT INTO journal_entries (
       user_id, anime_id, episode_number, title, body, mood_tag, has_spoiler,
       favorite_scene, favorite_character, entry_type, watched_date
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    userId,
    animeId,
    payload?.episode_number ? Number(payload.episode_number) : null,
    title || 'Viewing Reflection',
    body.slice(0, 5000),
    String(payload?.mood_tag || '').slice(0, 40),
    payload?.has_spoiler ? 1 : 0,
    String(payload?.favorite_scene || '').slice(0, 400),
    String(payload?.favorite_character || '').slice(0, 120),
    String(payload?.entry_type || 'reflection').slice(0, 32),
    payload?.watched_date ? String(payload.watched_date).slice(0, 32) : new Date().toISOString().slice(0, 10)
  );

  return db.get(
    `SELECT j.*, a.title AS anime_title, a.poster_url AS anime_poster_url
     FROM journal_entries j LEFT JOIN anime a ON a.id = j.anime_id WHERE j.id = ?`,
    id
  );
}

export async function deleteJournalEntry(userId, entryId) {
  const res = await db.run('DELETE FROM journal_entries WHERE id = ? AND user_id = ?', Number(entryId), userId);
  return res.changes > 0;
}

/**
 * Generates a Yearly Viewing Retrospective from real completions, ratings, rewatches, and journal entries.
 */
export async function buildYearlyRetrospective(userId, year = new Date().getFullYear()) {
  const yr = Number(year) || new Date().getFullYear();
  const [allAnime, journalRes] = await Promise.all([
    getAllAnimeForUser(userId),
    listJournalEntries(userId, { year: yr, includeSpoilers: true }),
  ]);

  const completedInYear = allAnime.filter(
    (a) => a.watch_status === 'completed' && String(a.date_completed || a.updated_at || '').startsWith(String(yr))
  );
  const topRated = [...completedInYear]
    .filter((a) => (a.weighted_score || a.personal_rating) !== null)
    .sort((a, b) => Number(b.weighted_score || b.personal_rating || 0) - Number(a.weighted_score || a.personal_rating || 0))
    .slice(0, 5)
    .map((a) => ({
      id: a.id,
      title: a.title,
      poster_url: a.poster_url,
      tier: a.tier,
      rating: a.weighted_score ?? a.personal_rating,
      liked_summary: a.liked_summary,
    }));

  const sTierYear = completedInYear.filter((a) => a.tier === 'S');
  const totalEpisodes = completedInYear.reduce((s, a) => s + Number(a.episodes_watched || 0), 0);
  const genreCounts = new Map();
  for (const a of completedInYear) {
    for (const g of a.genres || []) genreCounts.set(g, (genreCounts.get(g) || 0) + 1);
  }
  const topGenres = [...genreCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([genre, count]) => ({ genre, count }));

  return {
    year: yr,
    completedCount: completedInYear.length,
    sTierCount: sTierYear.length,
    episodesWatched: totalEpisodes,
    totalEpisodes,
    estimatedHours: Number(((totalEpisodes * 24) / 60).toFixed(1)),
    topGenre: topGenres[0]?.genre || null,
    topGenres,
    topAnime: topRated.map((t) => ({ ...t, personal_rating: t.rating })),
    topRated,
    journalCount: journalRes.entries.length,
    journalEntryCount: journalRes.entries.length,
    highlights: journalRes.entries.slice(0, 6),
    recentMemories: journalRes.entries.slice(0, 6),
  };
}

/**
 * Side-by-Side Explainable Anime Comparison across metadata, sub-ratings, genres, notes, and semantic similarity.
 */
export async function compareTwoAnime(userId, animeIdA, animeIdB) {
  const [a, b] = await Promise.all([
    getAnimeByIdForUser(Number(animeIdA), userId),
    getAnimeByIdForUser(Number(animeIdB), userId),
  ]);
  if (!a || !b) {
    throw new Error('Both anime must exist in your library to compare.');
  }

  const [subA, subB] = await Promise.all([
    getAnimeSubRatings(userId, a.id).catch(() => null),
    getAnimeSubRatings(userId, b.id).catch(() => null),
  ]);

  const genresA = new Set(a.genres || []);
  const genresB = new Set(b.genres || []);
  const sharedGenres = [...genresA].filter((g) => genresB.has(g));
  const uniqueA = [...genresA].filter((g) => !genresB.has(g));
  const uniqueB = [...genresB].filter((g) => !genresA.has(g));

  const vecA = computeDeterministicSemanticVector(buildAnimeMetadataText(a));
  const vecB = computeDeterministicSemanticVector(buildAnimeMetadataText(b));
  const semanticSimilarity = Math.round(Math.max(0, Math.min(99, cosineSimilarity(vecA, vecB) * 100)));

  const scoreA = a.weighted_score ?? a.personal_rating ?? null;
  const scoreB = b.weighted_score ?? b.personal_rating ?? null;
  const commA = a.anilist_score ?? a.mal_score ?? null;
  const commB = b.anilist_score ?? b.mal_score ?? null;

  // Align shared sub-rating criteria by label
  const criteriaMap = new Map();
  for (const row of subA?.breakdown || []) {
    criteriaMap.set(row.label, { label: row.label, scoreA: row.score, scoreB: null });
  }
  for (const row of subB?.breakdown || []) {
    const curr = criteriaMap.get(row.label) || { label: row.label, scoreA: null, scoreB: null };
    curr.scoreB = row.score;
    criteriaMap.set(row.label, curr);
  }

  const differences = [];
  if (scoreA !== null && scoreB !== null && Math.abs(scoreA - scoreB) >= 0.5) {
    differences.push(
      scoreA > scoreB
        ? `You rated ${a.title} higher by +${(scoreA - scoreB).toFixed(2)} points.`
        : `You rated ${b.title} higher by +${(scoreB - scoreA).toFixed(2)} points.`
    );
  }
  if (a.episodes_total && b.episodes_total && Math.abs(a.episodes_total - b.episodes_total) >= 6) {
    const shorter = a.episodes_total < b.episodes_total ? a : b;
    const longer = shorter === a ? b : a;
    differences.push(
      `${shorter.title} is a tighter ${shorter.episodes_total}-episode commitment vs ${longer.episodes_total} episodes for ${longer.title}.`
    );
  }
  if (sharedGenres.length > 0) {
    differences.push(`Shared DNA: ${sharedGenres.join(', ')} (${semanticSimilarity}% thematic overlap).`);
  } else {
    differences.push(`Distinct genres (${uniqueA.slice(0, 2).join(', ')} vs ${uniqueB.slice(0, 2).join(', ')}).`);
  }

  const leftObj = {
    id: a.id,
    title: a.title,
    poster_url: a.poster_url,
    format: a.format,
    release_year: a.release_year,
    episodes_total: a.episodes_total,
    episodes_watched: a.episodes_watched,
    watch_status: a.watch_status,
    tier: a.tier,
    personal_rating: scoreA,
    personal_score: scoreA,
    community_score: commA,
    rewatch_count: a.rewatch_count || 0,
    studio: a.studio || '',
    genres: a.genres || [],
    liked_summary: a.liked_summary || '',
    disliked_summary: a.disliked_summary || '',
    personal_notes: a.personal_notes || '',
  };
  const rightObj = {
    id: b.id,
    title: b.title,
    poster_url: b.poster_url,
    format: b.format,
    release_year: b.release_year,
    episodes_total: b.episodes_total,
    episodes_watched: b.episodes_watched,
    watch_status: b.watch_status,
    tier: b.tier,
    personal_rating: scoreB,
    personal_score: scoreB,
    community_score: commB,
    rewatch_count: b.rewatch_count || 0,
    studio: b.studio || '',
    genres: b.genres || [],
    liked_summary: b.liked_summary || '',
    disliked_summary: b.disliked_summary || '',
    personal_notes: b.personal_notes || '',
  };
  const subRatingComparison = [...criteriaMap.values()].map((c) => ({
    criterion: c.label,
    label: c.label,
    scoreA: c.scoreA,
    scoreB: c.scoreB,
    delta: c.scoreA !== null && c.scoreB !== null ? Number((c.scoreA - c.scoreB).toFixed(2)) : null,
  }));
  const verdict =
    scoreA !== null && scoreB !== null
      ? scoreA > scoreB
        ? `You favor ${a.title} (+${(scoreA - scoreB).toFixed(2)}) with ${semanticSimilarity}% thematic overlap.`
        : scoreB > scoreA
        ? `You favor ${b.title} (+${(scoreB - scoreA).toFixed(2)}) with ${semanticSimilarity}% thematic overlap.`
        : `${a.title} and ${b.title} are tied in your ratings (${semanticSimilarity}% thematic overlap).`
      : `${a.title} and ${b.title} share ${semanticSimilarity}% thematic compatibility${sharedGenres.length ? ` via ${sharedGenres.join(', ')}` : ''}.`;

  return {
    animeA: leftObj,
    animeB: rightObj,
    left: leftObj,
    right: rightObj,
    sharedGenres,
    uniqueToA: uniqueA,
    uniqueToB: uniqueB,
    uniqueLeftGenres: uniqueA,
    uniqueRightGenres: uniqueB,
    compatibilityPct: semanticSimilarity,
    semanticSimilarity,
    subRatingComparison,
    criteriaComparison: subRatingComparison,
    differences,
    explainableDifferences: differences,
    verdict,
  };
}
