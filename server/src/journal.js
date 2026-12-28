import db, { getAnimeByIdForUser, getAllAnimeForUser, safeJsonParse } from './db.js';
import { getAnimeSubRatings } from './ratings/templates.js';
import { buildAnimeMetadataText, computeDeterministicSemanticVector, cosineSimilarity } from './ai/embeddings.js';
import { emitAppEvent } from './events/bus.js';

const VALID_ENTRY_TYPES = new Set(['anime', 'episode', 'movie', 'rewatch', 'milestone', 'reflection', 'general']);

function normalizeTags(raw) {
  if (!raw) return [];
  const arr = Array.isArray(raw) ? raw : String(raw).split(',');
  const out = [];
  const seen = new Set();
  for (const item of arr) {
    const clean = String(item || '').trim().toLowerCase().slice(0, 32);
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    out.push(clean);
    if (out.length >= 12) break;
  }
  return out;
}

function hydrateJournalRow(r) {
  if (!r) return null;
  const tags = Array.isArray(r.tags) ? r.tags : safeJsonParse(r.tags_json, []);
  return {
    ...r,
    id: Number(r.id),
    user_id: Number(r.user_id),
    anime_id: r.anime_id ? Number(r.anime_id) : null,
    episode_number: r.episode_number ? Number(r.episode_number) : null,
    session_id: r.session_id ? Number(r.session_id) : null,
    rating: r.rating !== null && r.rating !== undefined ? Number(r.rating) : null,
    tags: Array.isArray(tags) ? tags : [],
    has_spoiler: Boolean(r.has_spoiler),
    is_milestone: Boolean(r.is_milestone),
    is_private: r.is_private === undefined || r.is_private === null ? true : Boolean(r.is_private),
  };
}

export async function listJournalEntries(
  userId,
  {
    animeId = null,
    search = '',
    year = null,
    mood = '',
    tag = '',
    entryType = '',
    from = null,
    to = null,
    milestonesOnly = false,
    includeSpoilers = true,
    page = 1,
    limit = 150,
  } = {}
) {
  const clauses = ['j.user_id = ?'];
  const params = [userId];
  if (animeId) {
    clauses.push('j.anime_id = ?');
    params.push(Number(animeId));
  }
  if (!includeSpoilers) {
    clauses.push('j.has_spoiler = 0');
  }
  if (milestonesOnly) {
    clauses.push('j.is_milestone = 1');
  }
  if (mood && String(mood).trim()) {
    clauses.push('LOWER(COALESCE(j.mood_tag, \'\')) = ?');
    params.push(String(mood).trim().toLowerCase());
  }
  if (entryType && String(entryType).trim()) {
    clauses.push('LOWER(j.entry_type) = ?');
    params.push(String(entryType).trim().toLowerCase());
  }
  if (tag && String(tag).trim()) {
    clauses.push('LOWER(COALESCE(j.tags_json, \'[]\')) LIKE ?');
    params.push(`%"${String(tag).trim().toLowerCase()}"%`);
  }
  if (year) {
    clauses.push('(j.watched_date LIKE ? OR j.created_at LIKE ?)');
    params.push(`${year}%`, `${year}%`);
  }
  if (from && String(from).trim()) {
    clauses.push('COALESCE(j.watched_date, SUBSTR(j.created_at, 1, 10)) >= ?');
    params.push(String(from).trim().slice(0, 10));
  }
  if (to && String(to).trim()) {
    clauses.push('COALESCE(j.watched_date, SUBSTR(j.created_at, 1, 10)) <= ?');
    params.push(String(to).trim().slice(0, 10));
  }
  if (search && String(search).trim()) {
    const like = `%${String(search).trim().toLowerCase()}%`;
    clauses.push(
      `(LOWER(j.title) LIKE ? OR LOWER(j.body) LIKE ? OR LOWER(j.favorite_scene) LIKE ? OR LOWER(j.favorite_character) LIKE ? OR LOWER(COALESCE(j.tags_json, '')) LIKE ? OR LOWER(COALESCE(a.title, '')) LIKE ?)`
    );
    params.push(like, like, like, like, like, like);
  }

  const safeLimit = Math.min(200, Math.max(1, Number(limit) || 150));
  const safeOffset = Math.max(0, (Math.max(1, Number(page) || 1) - 1) * safeLimit);

  const [rows, countRow, facetRows] = await Promise.all([
    db.all(
      `SELECT j.*, a.title AS anime_title, a.poster_url AS anime_poster_url, a.tier AS anime_tier
       FROM journal_entries j
       LEFT JOIN anime a ON a.id = j.anime_id
       WHERE ${clauses.join(' AND ')}
       ORDER BY COALESCE(j.watched_date, j.created_at) DESC, j.id DESC
       LIMIT ? OFFSET ?`,
      ...params,
      safeLimit,
      safeOffset
    ),
    db.get(
      `SELECT COUNT(*) AS c
       FROM journal_entries j
       LEFT JOIN anime a ON a.id = j.anime_id
       WHERE ${clauses.join(' AND ')}`,
      ...params
    ),
    db.all('SELECT mood_tag, tags_json FROM journal_entries WHERE user_id = ?', userId),
  ]);

  const tagSet = new Set();
  const moodSet = new Set();
  for (const f of facetRows) {
    if (f.mood_tag && String(f.mood_tag).trim()) moodSet.add(String(f.mood_tag).trim());
    for (const t of safeJsonParse(f.tags_json, [])) {
      if (t) tagSet.add(String(t));
    }
  }

  // Also search across built-in anime personal notes when `search` is active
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
    entries: rows.map(hydrateJournalRow),
    totalCount: Number(countRow?.c || rows.length),
    allTags: [...tagSet].sort(),
    allMoods: [...moodSet].sort(),
    noteHits: noteHits.slice(0, 40),
  };
}

export async function createJournalEntry(userId, payload) {
  const body = String(payload?.body || '').trim();
  const title = String(payload?.title || '').trim().slice(0, 140);
  if (!body && !title && !payload?.favorite_scene && !payload?.favorite_character) {
    throw new Error('Write a note, favorite scene, or reflection before saving.');
  }

  const animeId = payload?.anime_id ? Number(payload.anime_id) : null;
  if (animeId) {
    const owned = await getAnimeByIdForUser(animeId, userId);
    if (!owned) throw new Error('Referenced anime not found in your library.');
  }

  const rawType = String(payload?.entry_type || (payload?.episode_number ? 'episode' : animeId ? 'anime' : 'reflection')).toLowerCase();
  const entryType = VALID_ENTRY_TYPES.has(rawType) ? rawType : 'reflection';
  const tags = normalizeTags(payload?.tags);
  const ratingVal =
    payload?.rating !== undefined && payload?.rating !== null && payload?.rating !== ''
      ? Math.max(0.5, Math.min(10, Number(payload.rating)))
      : null;
  const rating = ratingVal !== null && Number.isFinite(ratingVal) ? Number(ratingVal.toFixed(1)) : null;
  const sessionId = payload?.session_id ? Number(payload.session_id) : null;
  const isMilestone = payload?.is_milestone ? 1 : entryType === 'milestone' ? 1 : 0;
  // Diary entries are ALWAYS private by default unless explicitly toggled
  const isPrivate = payload?.is_private === false ? 0 : 1;

  const id = await db.insertReturningId(
    `INSERT INTO journal_entries (
       user_id, anime_id, episode_number, title, body, mood_tag, has_spoiler,
       favorite_scene, favorite_character, entry_type, watched_date,
       rating, tags_json, session_id, is_milestone, is_private
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    userId,
    animeId,
    payload?.episode_number ? Number(payload.episode_number) : null,
    title || (payload?.episode_number ? `Episode ${payload.episode_number} Note` : 'Viewing Reflection'),
    body.slice(0, 8000),
    String(payload?.mood_tag || '').trim().slice(0, 40),
    payload?.has_spoiler ? 1 : 0,
    String(payload?.favorite_scene || '').trim().slice(0, 500),
    String(payload?.favorite_character || '').trim().slice(0, 140),
    entryType,
    payload?.watched_date ? String(payload.watched_date).slice(0, 32) : new Date().toISOString().slice(0, 10),
    rating,
    JSON.stringify(tags),
    sessionId,
    isMilestone,
    isPrivate
  );

  const created = hydrateJournalRow(
    await db.get(
      `SELECT j.*, a.title AS anime_title, a.poster_url AS anime_poster_url, a.tier AS anime_tier
       FROM journal_entries j LEFT JOIN anime a ON a.id = j.anime_id WHERE j.id = ?`,
      id
    )
  );

  emitAppEvent('diary.created', {
    userId,
    payload: {
      entryId: created.id,
      animeId: created.anime_id,
      episodeNumber: created.episode_number,
      entryType: created.entry_type,
      rating: created.rating,
      moodTag: created.mood_tag,
      tags: created.tags,
      isMilestone: created.is_milestone,
    },
  }).catch(() => {});

  return created;
}

export async function updateJournalEntry(userId, entryId, patch = {}) {
  const existing = await db.get(
    'SELECT * FROM journal_entries WHERE id = ? AND user_id = ?',
    Number(entryId),
    userId
  );
  if (!existing) return null;

  const nextAnimeId = patch.anime_id !== undefined ? (patch.anime_id ? Number(patch.anime_id) : null) : existing.anime_id;
  if (nextAnimeId && nextAnimeId !== existing.anime_id) {
    const owned = await getAnimeByIdForUser(nextAnimeId, userId);
    if (!owned) throw new Error('Referenced anime not found in your library.');
  }

  const nextTypeRaw = patch.entry_type !== undefined ? String(patch.entry_type).toLowerCase() : existing.entry_type;
  const nextType = VALID_ENTRY_TYPES.has(nextTypeRaw) ? nextTypeRaw : existing.entry_type;
  const nextRatingRaw =
    patch.rating !== undefined
      ? patch.rating === null || patch.rating === ''
        ? null
        : Math.max(0.5, Math.min(10, Number(patch.rating)))
      : existing.rating;
  const nextRating =
    nextRatingRaw !== null && Number.isFinite(Number(nextRatingRaw))
      ? Number(Number(nextRatingRaw).toFixed(1))
      : null;

  await db.run(
    `UPDATE journal_entries SET
       anime_id = ?,
       episode_number = ?,
       title = ?,
       body = ?,
       mood_tag = ?,
       has_spoiler = ?,
       favorite_scene = ?,
       favorite_character = ?,
       entry_type = ?,
       watched_date = ?,
       rating = ?,
       tags_json = ?,
       session_id = ?,
       is_milestone = ?,
       is_private = ?,
       updated_at = datetime('now')
     WHERE id = ? AND user_id = ?`,
    nextAnimeId,
    patch.episode_number !== undefined ? (patch.episode_number ? Number(patch.episode_number) : null) : existing.episode_number,
    patch.title !== undefined ? String(patch.title || '').trim().slice(0, 140) || existing.title : existing.title,
    patch.body !== undefined ? String(patch.body || '').trim().slice(0, 8000) : existing.body,
    patch.mood_tag !== undefined ? String(patch.mood_tag || '').trim().slice(0, 40) : existing.mood_tag,
    patch.has_spoiler !== undefined ? (patch.has_spoiler ? 1 : 0) : existing.has_spoiler,
    patch.favorite_scene !== undefined ? String(patch.favorite_scene || '').trim().slice(0, 500) : existing.favorite_scene,
    patch.favorite_character !== undefined ? String(patch.favorite_character || '').trim().slice(0, 140) : existing.favorite_character,
    nextType,
    patch.watched_date !== undefined ? String(patch.watched_date || '').slice(0, 32) || existing.watched_date : existing.watched_date,
    nextRating,
    patch.tags !== undefined ? JSON.stringify(normalizeTags(patch.tags)) : existing.tags_json,
    patch.session_id !== undefined ? (patch.session_id ? Number(patch.session_id) : null) : existing.session_id,
    patch.is_milestone !== undefined ? (patch.is_milestone ? 1 : 0) : existing.is_milestone,
    patch.is_private !== undefined ? (patch.is_private ? 1 : 0) : existing.is_private,
    Number(entryId),
    userId
  );

  return hydrateJournalRow(
    await db.get(
      `SELECT j.*, a.title AS anime_title, a.poster_url AS anime_poster_url, a.tier AS anime_tier
       FROM journal_entries j LEFT JOIN anime a ON a.id = j.anime_id WHERE j.id = ?`,
      Number(entryId)
    )
  );
}

export async function deleteJournalEntry(userId, entryId) {
  const res = await db.run('DELETE FROM journal_entries WHERE id = ? AND user_id = ?', Number(entryId), userId);
  return res.changes > 0;
}

/**
 * Evidence-based Memories & Reflections derived strictly from the user's own logged ratings,
 * diary entries, favorite scenes/characters, and real milestones. Never fabricates memories.
 */
export async function buildPersonalMemories(userId) {
  const [entriesRes, allAnime, topEpisodes] = await Promise.all([
    listJournalEntries(userId, { includeSpoilers: true, limit: 200 }),
    getAllAnimeForUser(userId),
    db.all(
      `SELECT ep.anime_id, ep.season_number, ep.episode_number, ep.episode_title, ep.rating, ep.rated_at,
              a.title AS anime_title, a.poster_url AS anime_poster_url
       FROM episodes_progress ep
       JOIN anime a ON a.id = ep.anime_id
       WHERE a.user_id = ? AND ep.rating IS NOT NULL AND ep.rating >= 8.5
       ORDER BY ep.rating DESC, ep.rated_at DESC
       LIMIT 12`,
      userId
    ),
  ]);

  const entries = entriesRes.entries;

  const favoriteMoments = [];
  for (const e of entries) {
    if (e.favorite_scene) {
      favoriteMoments.push({
        source: 'diary',
        entry_id: e.id,
        anime_id: e.anime_id,
        anime_title: e.anime_title || e.title,
        poster_url: e.anime_poster_url || null,
        episode_number: e.episode_number,
        text: e.favorite_scene,
        date: e.watched_date || String(e.created_at || '').slice(0, 10),
      });
    }
  }
  for (const a of allAnime) {
    if (a.favorite_moments && String(a.favorite_moments).trim()) {
      favoriteMoments.push({
        source: 'anime_notes',
        entry_id: null,
        anime_id: a.id,
        anime_title: a.title,
        poster_url: a.poster_url || null,
        episode_number: null,
        text: String(a.favorite_moments).trim(),
        date: a.date_completed || String(a.updated_at || '').slice(0, 10),
      });
    }
  }

  const favoriteCharacters = [];
  for (const e of entries) {
    if (e.favorite_character) {
      favoriteCharacters.push({
        source: 'diary',
        entry_id: e.id,
        anime_id: e.anime_id,
        anime_title: e.anime_title || e.title,
        poster_url: e.anime_poster_url || null,
        character: e.favorite_character,
        date: e.watched_date || String(e.created_at || '').slice(0, 10),
      });
    }
  }
  for (const a of allAnime) {
    if (a.favorite_characters && String(a.favorite_characters).trim()) {
      favoriteCharacters.push({
        source: 'anime_notes',
        entry_id: null,
        anime_id: a.id,
        anime_title: a.title,
        poster_url: a.poster_url || null,
        character: String(a.favorite_characters).trim(),
        date: a.date_completed || String(a.updated_at || '').slice(0, 10),
      });
    }
  }

  const milestones = entries
    .filter((e) => e.is_milestone || e.entry_type === 'milestone' || e.entry_type === 'rewatch')
    .slice(0, 20)
    .map((e) => ({
      id: e.id,
      title: e.title,
      anime_id: e.anime_id,
      anime_title: e.anime_title || null,
      poster_url: e.anime_poster_url || null,
      entry_type: e.entry_type,
      rating: e.rating,
      date: e.watched_date || String(e.created_at || '').slice(0, 10),
      snippet: e.body.slice(0, 200),
    }));

  const moodCounts = new Map();
  for (const e of entries) {
    if (e.mood_tag) {
      moodCounts.set(e.mood_tag, (moodCounts.get(e.mood_tag) || 0) + 1);
    }
  }
  const moodHighlights = [...moodCounts.entries()]
    .map(([mood, count]) => ({ mood, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 10);

  return {
    highestRatedEpisodes: topEpisodes.map((ep) => ({
      anime_id: Number(ep.anime_id),
      anime_title: ep.anime_title,
      poster_url: ep.anime_poster_url || null,
      episode_number: Number(ep.episode_number),
      rating: Number(ep.rating),
      notes: ep.episode_title || '',
      date: String(ep.rated_at || '').slice(0, 10),
    })),
    favoriteMoments: favoriteMoments.slice(0, 24),
    favoriteCharacters: favoriteCharacters.slice(0, 24),
    milestones,
    moodHighlights,
    totalDiaryEntries: entriesRes.totalCount,
  };
}

/**
 * Exports a user's personal anime diary as lossless JSON or readable Markdown.
 */
export async function exportDiary(userId, format = 'json') {
  const { entries } = await listJournalEntries(userId, { includeSpoilers: true, limit: 200 });
  const fmt = String(format || 'json').toLowerCase();
  if (fmt === 'markdown' || fmt === 'md') {
    const lines = [
      '# Moonlit Anime — Personal Viewing Diary',
      `Exported: ${new Date().toISOString()}`,
      `Entries: ${entries.length}`,
      '',
    ];
    for (const e of entries) {
      const heading = [
        `## ${e.watched_date || String(e.created_at || '').slice(0, 10)} — ${e.title}`,
        e.anime_title ? `(${e.anime_title}${e.episode_number ? ` · Ep ${e.episode_number}` : ''})` : '',
      ]
        .filter(Boolean)
        .join(' ');
      lines.push(heading);
      const meta = [];
      meta.push(`Type: ${e.entry_type}`);
      if (e.rating !== null) meta.push(`Rating: ${e.rating}/10`);
      if (e.mood_tag) meta.push(`Mood: ${e.mood_tag}`);
      if (e.is_milestone) meta.push('Milestone');
      if (e.has_spoiler) meta.push('Spoiler');
      if (e.tags?.length) meta.push(`Tags: ${e.tags.map((t) => `#${t}`).join(' ')}`);
      lines.push(`*${meta.join(' · ')}*`);
      lines.push('');
      if (e.body) lines.push(e.body, '');
      if (e.favorite_scene) lines.push(`> **Favorite Scene:** ${e.favorite_scene}`, '');
      if (e.favorite_character) lines.push(`> **Favorite Character:** ${e.favorite_character}`, '');
      lines.push('---', '');
    }
    return {
      format: 'markdown',
      filename: `moonlit-diary-${new Date().toISOString().slice(0, 10)}.md`,
      contentType: 'text/markdown; charset=utf-8',
      content: lines.join('\n'),
    };
  }

  return {
    format: 'json',
    filename: `moonlit-diary-${new Date().toISOString().slice(0, 10)}.json`,
    contentType: 'application/json; charset=utf-8',
    content: JSON.stringify(
      {
        schema: 'moonlit-diary-v1',
        exported_at: new Date().toISOString(),
        entry_count: entries.length,
        entries,
      },
      null,
      2
    ),
  };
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
