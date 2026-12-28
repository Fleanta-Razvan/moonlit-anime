import db, { safeJsonParse } from '../db.js';
import {
  buildAnimeMetadataText,
  computeDeterministicSemanticVector,
  cosineSimilarity,
  getStoredEmbeddingsMap,
} from './embeddings.js';
import {
  EXECUTION_TRAITS,
  buildNuancedNoteProfile,
  getUserTasteProfile,
  getUserInferredPreferences,
} from './tasteProfile.js';
import { getAllSubRatingsForUser } from '../ratings/templates.js';
import { getAllWatchSessionsForUser } from '../rewatches/sessions.js';

function clamp(n, min, max) {
  return Math.max(min, Math.min(max, n));
}

export const FEEDBACK_TYPES = [
  'excellent',
  'not_interested',
  'already_watched',
  'not_my_taste',
  'wrong_reasons',
];

export async function recordRecommendationFeedback(
  userId,
  { animeId = null, anilistId = null, title = '', feedbackType, reasonNote = '', context = {} }
) {
  if (!FEEDBACK_TYPES.includes(feedbackType)) {
    throw new Error(`Invalid feedback type. Allowed: ${FEEDBACK_TYPES.join(', ')}`);
  }

  return db.transaction(async (tx) => {
    let resolvedAnimeId = animeId ? Number(animeId) : null;
    let resolvedAnilistId = anilistId ? Number(anilistId) : null;
    let resolvedTitle = String(title || '').slice(0, 200);

    // Consistently reconcile anime_id <-> anilist_id so feedback for the same show never splits across two rows
    if (resolvedAnimeId) {
      const animeRow = await tx.get(
        'SELECT id, anilist_id, title FROM anime WHERE id = ? AND user_id = ?',
        resolvedAnimeId,
        userId
      );
      if (animeRow) {
        if (!resolvedAnilistId && animeRow.anilist_id) resolvedAnilistId = Number(animeRow.anilist_id);
        if (!resolvedTitle) resolvedTitle = String(animeRow.title || '').slice(0, 200);
      }
    } else if (resolvedAnilistId) {
      const animeRow = await tx.get(
        'SELECT id, anilist_id, title FROM anime WHERE user_id = ? AND anilist_id = ? LIMIT 1',
        userId,
        resolvedAnilistId
      );
      if (animeRow) {
        resolvedAnimeId = Number(animeRow.id);
        if (!resolvedTitle) resolvedTitle = String(animeRow.title || '').slice(0, 200);
      }
    }

    const targetKey = resolvedAnimeId
      ? `anime:${resolvedAnimeId}`
      : resolvedAnilistId
      ? `anilist:${resolvedAnilistId}`
      : `title:${resolvedTitle.trim().toLowerCase() || 'unknown'}`;

    // Also absorb any legacy row keyed solely by anilist:<id> when the anime was later added to the user's library
    if (resolvedAnimeId && resolvedAnilistId) {
      await tx.run(
        `DELETE FROM recommendation_feedback
         WHERE user_id = ? AND target_key = ? AND target_key != ?`,
        userId,
        `anilist:${resolvedAnilistId}`,
        targetKey
      );
    }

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
      resolvedAnimeId,
      resolvedAnilistId,
      targetKey,
      resolvedTitle,
      feedbackType,
      String(reasonNote || '').slice(0, 400),
      JSON.stringify(context || {})
    );

    if (resolvedAnilistId && ['not_interested', 'already_watched', 'not_my_taste'].includes(feedbackType)) {
      await tx.run(
        'UPDATE discovery_candidates SET dismissed = 1 WHERE user_id = ? AND anilist_id = ?',
        userId,
        resolvedAnilistId
      );
    }

    return tx.get(
      'SELECT * FROM recommendation_feedback WHERE user_id = ? AND target_key = ?',
      userId,
      targetKey
    );
  });
}

export async function getRecommendationFeedbackForUser(userId) {
  const rows = await db.all(
    'SELECT * FROM recommendation_feedback WHERE user_id = ? ORDER BY updated_at DESC',
    userId
  );
  return rows.map((r) => ({
    ...r,
    id: Number(r.id),
    anime_id: r.anime_id ? Number(r.anime_id) : null,
    anilist_id: r.anilist_id ? Number(r.anilist_id) : null,
    context: safeJsonParse(r.context_json, {}),
  }));
}

/**
 * Loads all user-level semantic context once (zero N+1 queries!) for scoring any candidate set.
 */
export async function buildHybridRecommendationContext(userId, allAnime) {
  // Respect global or per-user AI disable preference cleanly
  if (process.env.DISABLE_AI === 'true') return null;
  const userRow = await db.get('SELECT privacy_prefs FROM users WHERE id = ?', userId).catch(() => null);
  const priv = safeJsonParse(userRow?.privacy_prefs, {});
  if (priv?.ai_enabled === false) return null;

  const [
    tasteProfile,
    subRatingsData,
    allSessions,
    feedbackRows,
    inferredOverrides,
    storedMetaEmb,
    storedPosEmb,
    storedNegEmb,
  ] = await Promise.all([
    getUserTasteProfile(userId),
    getAllSubRatingsForUser(userId),
    getAllWatchSessionsForUser(userId),
    getRecommendationFeedbackForUser(userId),
    getUserInferredPreferences(userId).catch(() => []),
    getStoredEmbeddingsMap('anime_meta', 0),
    getStoredEmbeddingsMap('user_pos_notes', userId),
    getStoredEmbeddingsMap('user_neg_notes', userId),
  ]);

  const sessionsByAnime = new Map();
  for (const s of allSessions) {
    if (!sessionsByAnime.has(s.anime_id)) sessionsByAnime.set(s.anime_id, []);
    sessionsByAnime.get(s.anime_id).push(s);
  }

  const noteProfile = buildNuancedNoteProfile(
    allAnime,
    sessionsByAnime,
    tasteProfile,
    feedbackRows,
    inferredOverrides
  );

  // Resolve embedding vectors for every anime in library (using stored ONNX vector if available, else fast deterministic semantic vector)
  const metaVecByKey = new Map();
  const getMetaVec = (anime) => {
    const key = anime.anilist_id ? `anilist:${anime.anilist_id}` : `anime:${anime.id}`;
    if (metaVecByKey.has(key)) return metaVecByKey.get(key);
    const stored = storedMetaEmb.get(key);
    const vec = stored?.vector || computeDeterministicSemanticVector(buildAnimeMetadataText(anime));
    metaVecByKey.set(key, vec);
    return vec;
  };

  // Loved anchors: S/A+ tiers, high weighted/personal ratings (>= 8.0), and rewatched anime!
  const lovedAnchors = [];
  const dislikedAnchors = [];

  for (const a of allAnime) {
    const rewatchCount = Math.max(
      Number(a.rewatch_count || 0),
      (sessionsByAnime.get(a.id) || []).filter((s) => s.session_number > 1).length
    );
    const effRating = a.weighted_score !== null && a.weighted_score !== undefined
      ? (Number(a.weighted_score) / Math.max(1, Number(a.weighted_score_scale || 10))) * 10
      : a.personal_rating
      ? Number(a.personal_rating)
      : null;
    const isLoved =
      a.tier === 'S' ||
      a.tier === 'A+' ||
      (effRating !== null && effRating >= 8.2) ||
      rewatchCount > 0;
    const isDisliked =
      a.tier === 'DROPPED' ||
      a.tier === 'C' ||
      a.watch_status === 'dropped' ||
      (effRating !== null && effRating <= 5.2);

    if (!isLoved && !isDisliked) continue;
    const posNoteStored = storedPosEmb.get(`anime:${a.id}`);
    const negNoteStored = storedNegEmb.get(`anime:${a.id}`);

    if (isLoved && !isDisliked) {
      const weight =
        (a.tier === 'S' ? 1.4 : a.tier === 'A+' ? 1.15 : 0.95) *
        (1 + Math.min(0.75, rewatchCount * 0.25)) *
        (effRating ? 0.7 + (effRating / 10) * 0.5 : 1);
      lovedAnchors.push({
        anime: a,
        vector: null,
        posNoteVector: posNoteStored?.vector || null,
        weight,
        rewatchCount,
        effRating,
        subRatings: subRatingsData.byAnime.get(a.id) || [],
      });
    } else if (isDisliked) {
      const weight =
        (a.tier === 'DROPPED' || a.watch_status === 'dropped' ? 1.45 : 1.05) *
        (effRating ? 1.3 - effRating / 10 : 1);
      dislikedAnchors.push({
        anime: a,
        vector: null,
        negNoteVector: negNoteStored?.vector || null,
        weight,
        effRating,
      });
    }
  }

  // Keep the strongest anchors so scoring remains O(Q) even on 10,000+ anime libraries
  lovedAnchors.sort((a, b) => b.weight - a.weight);
  const cappedLoved = lovedAnchors.slice(0, 48);
  for (const item of cappedLoved) item.vector = getMetaVec(item.anime);

  dislikedAnchors.sort((a, b) => b.weight - a.weight);
  const cappedDisliked = dislikedAnchors.slice(0, 32);
  for (const item of cappedDisliked) item.vector = getMetaVec(item.anime);

  // Index feedback by anime_id & anilist_id for direct adjustment
  const feedbackByAnimeId = new Map();
  const feedbackByAniListId = new Map();
  for (const fb of feedbackRows) {
    if (fb.anime_id) feedbackByAnimeId.set(fb.anime_id, fb);
    if (fb.anilist_id) feedbackByAniListId.set(fb.anilist_id, fb);
  }

  return {
    userId,
    tasteProfile,
    noteProfile,
    subRatingsData,
    sessionsByAnime,
    feedbackRows,
    feedbackByAnimeId,
    feedbackByAniListId,
    lovedAnchors: cappedLoved,
    dislikedAnchors: cappedDisliked,
    getMetaVec,
  };
}

/**
 * Enhances a base scored anime candidate with local semantic embeddings,
 * positive & negative note influence, sub-rating affinity, explicit taste profile,
 * rewatch signals, and recommendation feedback — producing full explainability.
 */
export function applyHybridSemanticScoring(baseScored, candidateAnime, hybridCtx) {
  if (!hybridCtx) return baseScored;

  const candidateText = buildAnimeMetadataText({
    ...candidateAnime,
    vibe_summary: baseScored.vibe_summary,
    pacing_note: baseScored.pacing_note,
  });
  const candidateVec = hybridCtx.getMetaVec(candidateAnime);
  const candidateDetVec = computeDeterministicSemanticVector(candidateText);

  let semanticDelta = 0;
  const breakdown = {
    baseAnchorScore: baseScored.match_score,
    lovedSimilarityBoost: 0,
    dislikedSimilarityPenalty: 0,
    positiveNotesDelta: 0,
    negativeNotesDelta: 0,
    subRatingAffinityDelta: 0,
    explicitPreferenceDelta: 0,
    feedbackDelta: 0,
  };

  const matchedPreferences = [];
  const influencedByNotes = [];
  const potentialConflicts = [];
  const resembles = [];

  // 1. Semantic similarity to highly rated / S-tier / rewatched anime
  const lovedSims = hybridCtx.lovedAnchors
    .filter((anc) => anc.anime.id !== candidateAnime.id)
    .map((anc) => {
      const sim =
        anc.vector.length === candidateVec.length
          ? cosineSimilarity(candidateVec, anc.vector)
          : cosineSimilarity(candidateDetVec, computeDeterministicSemanticVector(buildAnimeMetadataText(anc.anime)));
      return { anc, sim };
    })
    .sort((a, b) => b.sim - a.sim);

  if (lovedSims.length > 0) {
    const topLoved = lovedSims.slice(0, 3);
    const weightedAvg =
      topLoved.reduce((s, x) => s + x.sim * x.anc.weight, 0) /
      Math.max(1e-6, topLoved.reduce((s, x) => s + x.anc.weight, 0));
    const boost = clamp((weightedAvg - 0.16) * 26, -2, 12);
    breakdown.lovedSimilarityBoost = Number(boost.toFixed(1));
    semanticDelta += boost;

    for (const { anc, sim } of topLoved.slice(0, 2)) {
      if (sim >= 0.16) {
        resembles.push({
          id: anc.anime.id,
          title: anc.anime.title,
          tier: anc.anime.tier,
          rewatchCount: anc.rewatchCount,
          similarity: Math.round(clamp(sim * 100, 10, 99)),
        });
      }
    }
  }

  // 2. Semantic repulsion from disliked / dropped anime
  const dislikedSims = hybridCtx.dislikedAnchors
    .filter((anc) => anc.anime.id !== candidateAnime.id)
    .map((anc) => {
      const sim =
        anc.vector.length === candidateVec.length
          ? cosineSimilarity(candidateVec, anc.vector)
          : cosineSimilarity(candidateDetVec, computeDeterministicSemanticVector(buildAnimeMetadataText(anc.anime)));
      return { anc, sim };
    })
    .sort((a, b) => b.sim - a.sim);

  if (dislikedSims.length > 0 && dislikedSims[0].sim >= 0.24) {
    const worst = dislikedSims[0];
    const penalty = clamp((worst.sim - 0.2) * 32 * worst.anc.weight, 0, 16);
    breakdown.dislikedSimilarityPenalty = Number((-penalty).toFixed(1));
    semanticDelta -= penalty;
    potentialConflicts.push(
      `Semantically similar (${Math.round(worst.sim * 100)}%) to disliked title "${worst.anc.anime.title}"`
    );
  }

  // 3. POSITIVE NOTES semantic influence (vector similarity + execution trait matching!)
  const { positiveNotes, negativeNotes, desiredTraits, dislikedTraits, explicitPreferences } =
    hybridCtx.noteProfile;

  let posNoteBest = null;
  for (const pn of positiveNotes) {
    if (pn.animeId && pn.animeId === candidateAnime.id) continue;
    const sim = cosineSimilarity(candidateDetVec, pn.vector);
    if (!posNoteBest || sim * pn.weight > posNoteBest.weightedSim) {
      posNoteBest = { note: pn, sim, weightedSim: sim * pn.weight };
    }
  }
  if (posNoteBest && posNoteBest.sim >= 0.12) {
    const boost = clamp((posNoteBest.sim - 0.08) * 38 * Math.min(1.5, posNoteBest.note.weight), 0, 15);
    breakdown.positiveNotesDelta += Number(boost.toFixed(1));
    semanticDelta += boost;
    influencedByNotes.push({
      polarity: 'positive',
      sourceTitle: posNoteBest.note.title,
      snippet: posNoteBest.note.text.slice(0, 120),
      impact: `+${boost.toFixed(1)}`,
    });
  }

  // 4. NEGATIVE NOTES semantic influence (reduces candidates sharing disliked characteristics!)
  let negNoteBest = null;
  for (const nn of negativeNotes) {
    if (nn.animeId && nn.animeId === candidateAnime.id) continue;
    const sim = cosineSimilarity(candidateDetVec, nn.vector);
    if (!negNoteBest || sim * nn.weight > negNoteBest.weightedSim) {
      negNoteBest = { note: nn, sim, weightedSim: sim * nn.weight };
    }
  }
  if (negNoteBest && negNoteBest.sim >= 0.12) {
    const penalty = clamp((negNoteBest.sim - 0.08) * 44 * Math.min(1.6, negNoteBest.note.weight), 0, 19);
    breakdown.negativeNotesDelta -= Number(penalty.toFixed(1));
    semanticDelta -= penalty;
    influencedByNotes.push({
      polarity: 'negative',
      sourceTitle: negNoteBest.note.title,
      snippet: negNoteBest.note.text.slice(0, 120),
      impact: `-${penalty.toFixed(1)}`,
    });
    potentialConflicts.push(
      `Shares traits mentioned in your negative notes on "${negNoteBest.note.title}"`
    );
  }

  // 5. Execution-nuance trait matching (e.g. post-confession depth vs confession-only stalling!)
  const candLowerText = candidateText.toLowerCase();
  for (const trait of EXECUTION_TRAITS) {
    const candMatchesTrait = trait.candidateSignals.some((rx) => rx.test(candLowerText));
    if (!candMatchesTrait) continue;

    const desired = desiredTraits.get(trait.key);
    if (desired) {
      const boost = clamp(5.5 * Math.min(2.2, desired.weight), 3, 13);
      breakdown.positiveNotesDelta = Number((breakdown.positiveNotesDelta + boost).toFixed(1));
      semanticDelta += boost;
      matchedPreferences.push(trait.label);
      influencedByNotes.push({
        polarity: 'positive',
        sourceTitle: desired.sources[0] || 'Your Notes',
        snippet: `Matches desired trait: ${trait.label}`,
        impact: `+${boost.toFixed(1)}`,
      });
    }

    const disliked = dislikedTraits.get(trait.key);
    if (disliked) {
      const penalty = clamp(7.0 * Math.min(2.4, disliked.weight), 4, 17);
      breakdown.negativeNotesDelta = Number((breakdown.negativeNotesDelta - penalty).toFixed(1));
      semanticDelta -= penalty;
      potentialConflicts.push(`Conflicts with your dislike of ${trait.label.toLowerCase()}`);
      influencedByNotes.push({
        polarity: 'negative',
        sourceTitle: disliked.sources[0] || 'Your Notes',
        snippet: `Penalized for disliked pattern: ${trait.label}`,
        impact: `-${penalty.toFixed(1)}`,
      });
    }
  }

  // 6. Custom Sub-Rating Affinity (uses individual sub-ratings, not just overall score!)
  const subSummary = hybridCtx.subRatingsData?.summary || {};
  const highPriorityCriteria = Object.values(subSummary)
    .filter((c) => c.count >= 1 && c.avgScore10 >= 8.0)
    .sort((a, b) => b.avgWeight * b.avgScore10 - a.avgWeight * a.avgScore10)
    .slice(0, 4);

  if (highPriorityCriteria.length > 0 && Array.isArray(baseScored.fit_bars)) {
    let subDelta = 0;
    for (const crit of highPriorityCriteria) {
      // Match criterion key/label to candidate fit_bar or synopsis strength
      const bar = baseScored.fit_bars.find(
        (b) =>
          !b.inverted &&
          (b.key.includes(crit.key.split('_')[0]) ||
            crit.key.includes(b.key.split('_')[0]) ||
            b.label.toLowerCase().includes(crit.label.toLowerCase().split(' ')[0]))
      );
      if (bar) {
        const diff = (bar.value - 6.8) * 1.1;
        subDelta += diff;
        if (bar.value >= 8.0) {
          matchedPreferences.push(`Strong ${crit.label} (your top sub-rating criterion)`);
        }
      }
    }
    const clampedSub = clamp(subDelta, -5, 7);
    breakdown.subRatingAffinityDelta = Number(clampedSub.toFixed(1));
    semanticDelta += clampedSub;
  }

  // 7. Explicit Taste Profile Genres & Themes
  const expGenresLoved = (explicitPreferences?.axes?.genres?.loved || []).map((g) => g.toLowerCase());
  const expGenresAvoid = (explicitPreferences?.axes?.genres?.avoided || []).map((g) => g.toLowerCase());
  const candGenres = (candidateAnime.genres || []).map((g) => g.toLowerCase());
  let expDelta = 0;
  for (const g of candGenres) {
    if (expGenresLoved.includes(g)) {
      expDelta += 3.5;
      matchedPreferences.push(`Loved genre: ${g}`);
    }
    if (expGenresAvoid.includes(g)) {
      expDelta -= 9;
      potentialConflicts.push(`Includes avoided genre: ${g}`);
    }
  }
  const clampedExp = clamp(expDelta, -14, 8);
  breakdown.explicitPreferenceDelta = Number(clampedExp.toFixed(1));
  semanticDelta += clampedExp;

  // 8. Recommendation Feedback Loop (direct & similarity-based)
  const directFb =
    (candidateAnime.id && hybridCtx.feedbackByAnimeId.get(candidateAnime.id)) ||
    (candidateAnime.anilist_id && hybridCtx.feedbackByAniListId.get(Number(candidateAnime.anilist_id))) ||
    null;

  let fbDelta = 0;
  if (directFb) {
    if (directFb.feedback_type === 'excellent') {
      fbDelta += 10;
      matchedPreferences.push('Marked "Excellent" in recommendation feedback');
    } else if (directFb.feedback_type === 'not_my_taste') {
      fbDelta -= 28;
      potentialConflicts.push('You previously marked this "Not my taste"');
    } else if (directFb.feedback_type === 'not_interested') {
      fbDelta -= 22;
      potentialConflicts.push('You marked this "Not interested"');
    } else if (directFb.feedback_type === 'wrong_reasons') {
      fbDelta -= 15;
      potentialConflicts.push('You flagged this as "Recommended for the wrong reasons"');
    } else if (directFb.feedback_type === 'already_watched') {
      fbDelta -= 20;
    }
  }
  breakdown.feedbackDelta = Number(fbDelta.toFixed(1));
  semanticDelta += fbDelta;

  const finalScore = Math.round(clamp(baseScored.match_score + semanticDelta, 10, 99));

  // Recompute predicted tier from hybrid score
  const highWarnCount = (baseScored.warnings || []).filter(
    (w) => w.severity === 'high' || w.severity === 'critical'
  ).length;
  let predictedTier = 'B';
  let predictedTierNote = 'Mixed / B-Tier Risk';
  if (finalScore >= 85 && highWarnCount === 0 && potentialConflicts.length === 0) {
    predictedTier = 'S';
    predictedTierNote = 'S-Tier Potential';
  } else if (finalScore >= 75 && highWarnCount <= 1) {
    predictedTier = 'A+';
    predictedTierNote = 'Strong A+ Fit';
  } else if (finalScore >= 60) {
    predictedTier = 'A';
    predictedTierNote = 'Solid A Fit';
  } else if (finalScore < 44) {
    predictedTier = 'C';
    predictedTierNote = 'Likely Drop Risk';
  }

  // Confidence reflects amount of evidence (anchors + notes + sub-ratings)
  const evidencePts =
    Math.min(40, hybridCtx.lovedAnchors.length * 8) +
    Math.min(25, (positiveNotes.length + negativeNotes.length) * 5) +
    Math.min(20, Object.keys(subSummary).length * 4) +
    (candidateAnime.is_enriched || (candidateAnime.tags || []).length > 0 ? 15 : 5);
  const confidence = Math.round(clamp(evidencePts, 28, 97));

  const whyParts = [];
  if (matchedPreferences.length > 0) whyParts.push(`Matches ${matchedPreferences.slice(0, 2).join(' & ')}`);
  if (resembles.length > 0) whyParts.push(`Resembles ${resembles[0].title}${resembles[0].rewatchCount ? ' (rewatched)' : ''}`);
  if (influencedByNotes.some((n) => n.polarity === 'positive')) {
    const firstPos = influencedByNotes.find((n) => n.polarity === 'positive');
    whyParts.push(`Boosted by your notes on ${firstPos.sourceTitle}`);
  }
  if (potentialConflicts.length > 0) whyParts.push(`Watch-out: ${potentialConflicts[0]}`);

  const explanation = {
    why_selected: whyParts.length > 0 ? `${whyParts.join('. ')}.` : baseScored.why_it_fits,
    matched_preferences: [...new Set(matchedPreferences)].slice(0, 5),
    resembles,
    influenced_by_notes: influencedByNotes.slice(0, 4),
    potential_conflicts: [...new Set(potentialConflicts)].slice(0, 4),
    confidence,
    confidence_label: confidence >= 80 ? 'High confidence' : confidence >= 55 ? 'Moderate confidence' : 'Early profile',
    score_breakdown: breakdown,
    user_feedback: directFb ? directFb.feedback_type : null,
  };

  return {
    ...baseScored,
    match_score: finalScore,
    predicted_tier: predictedTier,
    predicted_tier_note: predictedTierNote,
    why_it_fits: explanation.why_selected,
    recommendation_explanation: explanation,
  };
}

/**
 * Maximal Marginal Relevance (MMR) diversity re-ranking so recommendations
 * don't stack 5 identical clones in a row.
 */
export function diversifyRecommendations(scoredList, hybridCtx, { lambda = 0.78, limit = 20 } = {}) {
  if (!Array.isArray(scoredList) || scoredList.length <= 2) return scoredList;
  const remaining = [...scoredList];
  const selected = [];
  const vecCache = new Map();

  const getVec = (item) => {
    if (!vecCache.has(item.id || item.anilist_id)) {
      vecCache.set(
        item.id || item.anilist_id,
        hybridCtx?.getMetaVec
          ? hybridCtx.getMetaVec(item)
          : computeDeterministicSemanticVector(buildAnimeMetadataText(item))
      );
    }
    return vecCache.get(item.id || item.anilist_id);
  };

  // Always pick #1 highest relevance first
  selected.push(remaining.shift());

  while (remaining.length > 0 && selected.length < limit) {
    let bestIdx = 0;
    let bestMmr = -Infinity;
    for (let i = 0; i < remaining.length; i += 1) {
      const cand = remaining[i];
      const rel = (cand.match_score || 50) / 100;
      const candVec = getVec(cand);
      let maxSim = 0;
      for (const prev of selected) {
        const sim = cosineSimilarity(candVec, getVec(prev));
        if (sim > maxSim) maxSim = sim;
      }
      const mmr = lambda * rel - (1 - lambda) * maxSim;
      if (mmr > bestMmr) {
        bestMmr = mmr;
        bestIdx = i;
      }
    }
    selected.push(remaining.splice(bestIdx, 1)[0]);
  }

  return [...selected, ...remaining];
}
