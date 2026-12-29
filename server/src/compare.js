import { getAnimeByIdForUser } from './db.js';
import { getAnimeSubRatings } from './ratings/templates.js';
import { buildAnimeMetadataText, computeDeterministicSemanticVector, cosineSimilarity } from './ai/embeddings.js';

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

  const formatEntry = (item, personalScore, communityScore) => ({
    id: item.id,
    title: item.title,
    poster_url: item.poster_url,
    format: item.format,
    release_year: item.release_year,
    episodes_total: item.episodes_total,
    episodes_watched: item.episodes_watched,
    watch_status: item.watch_status,
    tier: item.tier,
    personal_rating: personalScore,
    personal_score: personalScore,
    community_score: communityScore,
    rewatch_count: item.rewatch_count || 0,
    studio: item.studio || '',
    genres: item.genres || [],
    liked_summary: item.liked_summary || '',
    disliked_summary: item.disliked_summary || '',
    personal_notes: item.personal_notes || '',
  });

  const leftObj = formatEntry(a, scoreA, commA);
  const rightObj = formatEntry(b, scoreB, commB);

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
