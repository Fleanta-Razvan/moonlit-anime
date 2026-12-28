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
import { emitAppEvent } from '../events/bus.js';

function clamp(n, min, max) {
  return Math.max(min, Math.min(max, n));
}

export const FEEDBACK_TYPES = [
  // Core & legacy types
  'excellent',
  'not_interested',
  'already_watched',
  'not_my_taste',
  'wrong_reasons',
  // Expanded granular feedback loop types
  'interested',
  'added_to_watchlist',
  'watched_enjoyed',
  'watched_disliked',
  'not_relevant',
  'more_like_this',
  'something_different',
  'hide',
];

export const FEEDBACK_REASON_CODES = [
  { code: 'not_my_genre', label: 'Not my genre' },
  { code: 'too_slow', label: 'Too slow' },
  { code: 'too_much_romance', label: 'Too much romance' },
  { code: 'weak_characters', label: 'Not enough character development' },
  { code: 'seen_similar', label: 'Already seen something similar' },
  { code: 'premise', label: 'Not interested in the premise' },
  { code: 'too_dark', label: 'Too dark or heavy' },
  { code: 'unresolved_ending', label: 'Unresolved / incomplete ending' },
];

/**
 * Configurable feedback weights separating explicit rejection, explicit enjoyment,
 * watchlist interest (light signal, never proof of enjoyment), neutral watched state,
 * and discovery steering.
 */
export const FEEDBACK_WEIGHTS = {
  excellent: { directDelta: 12, similarityWeight: 0.9, polarity: 1, dismissCandidate: false, hide: false },
  watched_enjoyed: { directDelta: 14, similarityWeight: 1.0, polarity: 1, dismissCandidate: false, hide: false },
  more_like_this: { directDelta: 10, similarityWeight: 1.1, polarity: 1, dismissCandidate: false, hide: false },
  interested: { directDelta: 6, similarityWeight: 0.45, polarity: 1, dismissCandidate: false, hide: false },
  added_to_watchlist: { directDelta: 4, similarityWeight: 0.25, polarity: 1, dismissCandidate: false, hide: false },
  already_watched: { directDelta: -20, similarityWeight: 0, polarity: 0, dismissCandidate: true, hide: false },
  something_different: { directDelta: -8, similarityWeight: 0.55, polarity: -1, dismissCandidate: false, hide: false },
  wrong_reasons: { directDelta: -15, similarityWeight: 0.5, polarity: -1, dismissCandidate: false, hide: false },
  not_relevant: { directDelta: -18, similarityWeight: 0.65, polarity: -1, dismissCandidate: true, hide: false },
  not_interested: { directDelta: -22, similarityWeight: 0.75, polarity: -1, dismissCandidate: true, hide: false },
  not_my_taste: { directDelta: -28, similarityWeight: 0.95, polarity: -1, dismissCandidate: true, hide: false },
  watched_disliked: { directDelta: -30, similarityWeight: 1.0, polarity: -1, dismissCandidate: true, hide: false },
  hide: { directDelta: -35, similarityWeight: 0.6, polarity: -1, dismissCandidate: true, hide: true },
};

export async function recordRecommendationFeedback(
  userId,
  {
    animeId = null,
    anilistId = null,
    title = '',
    feedbackType,
    reasonCode = '',
    reasonNote = '',
    context = {},
  }
) {
  if (!FEEDBACK_TYPES.includes(feedbackType)) {
    throw new Error(`Invalid feedback type. Allowed: ${FEEDBACK_TYPES.join(', ')}`);
  }

  const weightCfg = FEEDBACK_WEIGHTS[feedbackType] || FEEDBACK_WEIGHTS.interested;
  const cleanReasonCode = String(reasonCode || '').trim().slice(0, 64);

  const saved = await db.transaction(async (tx) => {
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

    // Absorb any legacy row keyed solely by anilist:<id> when the anime was later added to the user's library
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
         user_id, anime_id, anilist_id, target_key, title, feedback_type, reason_code, reason_note, strength, hidden, context_json, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
       ON CONFLICT(user_id, target_key) DO UPDATE SET
         anime_id = COALESCE(excluded.anime_id, recommendation_feedback.anime_id),
         anilist_id = COALESCE(excluded.anilist_id, recommendation_feedback.anilist_id),
         title = COALESCE(NULLIF(excluded.title, ''), recommendation_feedback.title),
         feedback_type = excluded.feedback_type,
         reason_code = excluded.reason_code,
         reason_note = excluded.reason_note,
         strength = excluded.strength,
         hidden = excluded.hidden,
         context_json = excluded.context_json,
         updated_at = datetime('now')`,
      userId,
      resolvedAnimeId,
      resolvedAnilistId,
      targetKey,
      resolvedTitle,
      feedbackType,
      cleanReasonCode,
      String(reasonNote || '').slice(0, 400),
      weightCfg.similarityWeight,
      weightCfg.hide ? 1 : 0,
      JSON.stringify(context || {})
    );

    if (resolvedAnilistId) {
      if (weightCfg.dismissCandidate) {
        await tx.run(
          'UPDATE discovery_candidates SET dismissed = 1 WHERE user_id = ? AND anilist_id = ?',
          userId,
          resolvedAnilistId
        );
      } else if (weightCfg.polarity > 0) {
        await tx.run(
          'UPDATE discovery_candidates SET dismissed = 0 WHERE user_id = ? AND anilist_id = ?',
          userId,
          resolvedAnilistId
        );
      }
    }

    return tx.get(
      'SELECT * FROM recommendation_feedback WHERE user_id = ? AND target_key = ?',
      userId,
      targetKey
    );
  });

  emitAppEvent('recommendation.feedback', {
    userId,
    payload: {
      feedbackId: saved?.id ? Number(saved.id) : null,
      animeId: saved?.anime_id ? Number(saved.anime_id) : null,
      anilistId: saved?.anilist_id ? Number(saved.anilist_id) : null,
      title: saved?.title || title,
      feedbackType,
      reasonCode: cleanReasonCode,
    },
  }).catch(() => {});

  return saved;
}

export async function deleteRecommendationFeedback(userId, feedbackId) {
  const existing = await db.get(
    'SELECT * FROM recommendation_feedback WHERE id = ? AND user_id = ?',
    Number(feedbackId),
    userId
  );
  if (!existing) return { deleted: false };
  await db.transaction(async (tx) => {
    await tx.run('DELETE FROM recommendation_feedback WHERE id = ? AND user_id = ?', Number(feedbackId), userId);
    if (existing.anilist_id) {
      await tx.run(
        'UPDATE discovery_candidates SET dismissed = 0 WHERE user_id = ? AND anilist_id = ?',
        userId,
        Number(existing.anilist_id)
      );
    }
  });
  return { deleted: true, undone: existing };
}

export async function resetRecommendationLearning(userId) {
  return db.transaction(async (tx) => {
    const fbDel = await tx.run('DELETE FROM recommendation_feedback WHERE user_id = ?', userId);
    let prefDel = { changes: 0 };
    if (await tx.tableExists('user_inferred_preferences')) {
      prefDel = await tx.run('DELETE FROM user_inferred_preferences WHERE user_id = ? AND edited_by_user = 0', userId);
    }
    await tx.run('UPDATE discovery_candidates SET dismissed = 0 WHERE user_id = ?', userId).catch(() => {});
    return {
      ok: true,
      clearedFeedback: Number(fbDel.changes || 0),
      clearedInferredPreferences: Number(prefDel.changes || 0),
    };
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
    reason_code: r.reason_code || '',
    strength: r.strength !== null && r.strength !== undefined ? Number(r.strength) : null,
    hidden: Boolean(r.hidden),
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

  // 8. Recommendation Feedback Loop (direct & bounded similarity-based learning)
  const directFb =
    (candidateAnime.id && hybridCtx.feedbackByAnimeId.get(candidateAnime.id)) ||
    (candidateAnime.anilist_id && hybridCtx.feedbackByAniListId.get(Number(candidateAnime.anilist_id))) ||
    null;

  let fbDelta = 0;
  let isHiddenByFeedback = false;
  if (directFb) {
    const cfg = FEEDBACK_WEIGHTS[directFb.feedback_type];
    if (cfg) {
      fbDelta += cfg.directDelta;
      isHiddenByFeedback = Boolean(cfg.hide || directFb.hidden);
      if (cfg.polarity > 0) {
        matchedPreferences.push(`Positive feedback ("${directFb.feedback_type.replace(/_/g, ' ')}")`);
      } else if (cfg.polarity < 0) {
        const reasonSuffix = directFb.reason_code ? ` (${directFb.reason_code.replace(/_/g, ' ')})` : '';
        potentialConflicts.push(`Feedback: ${directFb.feedback_type.replace(/_/g, ' ')}${reasonSuffix}`);
      }
    }
  }

  // Similarity propagation from other feedback items (bounded so negative signals never overwhelm discovery!)
  if (Array.isArray(hybridCtx.feedbackRows) && hybridCtx.feedbackRows.length > 0) {
    let simFbNudge = 0;
    for (const fb of hybridCtx.feedbackRows) {
      if (directFb && fb.id === directFb.id) continue;
      const cfg = FEEDBACK_WEIGHTS[fb.feedback_type];
      if (!cfg || !cfg.polarity || !cfg.similarityWeight) continue;
      const ctxGenres = (fb.context?.genres || []).map((g) => String(g).toLowerCase());
      const ctxTags = (fb.context?.tags || []).map((t) => String(t).toLowerCase());
      const ctxText = `${fb.title || ''} ${ctxGenres.join(' ')} ${ctxTags.join(' ')} ${fb.context?.synopsis || ''} ${fb.reason_note || ''}`.trim();
      if (!ctxText) continue;
      const sim = cosineSimilarity(candidateDetVec, computeDeterministicSemanticVector(ctxText));
      if (sim >= 0.24) {
        simFbNudge += cfg.polarity * cfg.similarityWeight * (sim - 0.18) * 14;
      }
    }
    // Cap propagated feedback cleanly within [-11, +9] to prevent filter bubbles
    fbDelta += clamp(simFbNudge, -11, 9);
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

  // Confidence strictly measures evidence density — NEVER confused with predicted enjoyment (`finalScore`)
  const evidencePts =
    Math.min(40, hybridCtx.lovedAnchors.length * 8) +
    Math.min(25, (positiveNotes.length + negativeNotes.length) * 5) +
    Math.min(20, Object.keys(subSummary).length * 4) +
    (candidateAnime.is_enriched || (candidateAnime.tags || []).length > 0 ? 15 : 5);
  const confidence = Math.round(clamp(evidencePts, 28, 97));

  const topSim = lovedSims[0]?.sim || 0;
  const isExploratory =
    (topSim < 0.22 && finalScore >= 58 && potentialConflicts.length === 0) ||
    (expGenresLoved.length > 0 && !candGenres.some((g) => expGenresLoved.includes(g)) && finalScore >= 64);

  const confidenceTier = confidence >= 78 ? 'high' : isExploratory ? 'exploratory' : 'limited';
  const recommendationType = isExploratory ? 'exploratory' : finalScore >= 80 && confidence >= 72 ? 'safe' : 'balanced';
  const matchTier =
    isExploratory
      ? 'exploratory'
      : finalScore >= 82
      ? 'strong'
      : finalScore >= 68
      ? 'moderate'
      : 'potential';

  // Distinguish explicit preferences vs inferred preferences cleanly
  const explicitMatches = [];
  const inferredMatches = [];
  for (const m of [...new Set(matchedPreferences)]) {
    if (m.startsWith('Loved genre:') || m.startsWith('Positive feedback') || m.startsWith('Marked ')) {
      explicitMatches.push(m);
    } else {
      inferredMatches.push(m);
    }
  }

  // Build Similar-Anime Overlap & Difference Reasoning grounded in real genres/tags/lengths
  const candGenreSet = new Set(candidateAnime.genres || []);
  const candTagSet = new Set((candidateAnime.tags || []).map((t) => (typeof t === 'string' ? t : t.name)));
  const similarAnimeReasoning = lovedSims
    .slice(0, 2)
    .filter(({ sim }) => sim >= 0.14)
    .map(({ anc, sim }) => {
      const aGenres = anc.anime.genres || [];
      const aTags = (anc.anime.tags || []).map((t) => (typeof t === 'string' ? t : t.name));
      const overlap = [
        ...aGenres.filter((g) => candGenreSet.has(g)),
        ...aTags.filter((t) => candTagSet.has(t)).slice(0, 3),
      ].slice(0, 5);
      const uniqueCand = [...candGenreSet].filter((g) => !aGenres.includes(g)).slice(0, 3);
      const differences = [];
      if (uniqueCand.length > 0) differences.push(`Adds ${uniqueCand.join(' & ')} elements`);
      if (candidateAnime.episodes_total && anc.anime.episodes_total) {
        const diffEps = Number(candidateAnime.episodes_total) - Number(anc.anime.episodes_total);
        if (Math.abs(diffEps) >= 10) {
          differences.push(
            diffEps < 0
              ? `Tighter commitment (${candidateAnime.episodes_total} vs ${anc.anime.episodes_total} eps)`
              : `Longer journey (${candidateAnime.episodes_total} vs ${anc.anime.episodes_total} eps)`
          );
        }
      }
      if (differences.length === 0) differences.push('Fresh cast, setting, and narrative arc');

      const whyDespite =
        overlap.length > 0
          ? `Shares core ${overlap.slice(0, 2).join(' and ')} appeal while offering ${differences[0].toLowerCase()}.`
          : `Semantic metadata & tone align closely (${Math.round(clamp(sim * 100, 10, 99))}%) with why you rated ${anc.anime.title} highly.`;

      return {
        id: anc.anime.id,
        title: anc.anime.title,
        tier: anc.anime.tier,
        rewatchCount: anc.rewatchCount,
        similarity: Math.round(clamp(sim * 100, 10, 99)),
        overlap,
        differences,
        why_despite_differences: whyDespite,
      };
    });

  // Understandable relative-contribution Dimension Breakdown (never meaningless raw model numbers)
  const describeDelta = (val) =>
    val >= 5 ? 'strong_positive' : val > 0.5 ? 'positive' : val <= -4 ? 'negative' : 'neutral';
  const relPct = (val, maxAbs = 14) => Math.round(clamp((Math.abs(val) / maxAbs) * 100, 8, 100));

  const dimensionBreakdown = [];
  if (candGenres.length > 0) {
    const matchedG = (candidateAnime.genres || []).filter((g) => expGenresLoved.includes(g.toLowerCase()));
    const avoidedG = (candidateAnime.genres || []).filter((g) => expGenresAvoid.includes(g.toLowerCase()));
    dimensionBreakdown.push({
      key: 'genre_compatibility',
      label: 'Genre Compatibility',
      contribution: avoidedG.length > 0 ? 'negative' : matchedG.length > 0 ? 'strong_positive' : 'positive',
      relative_pct: avoidedG.length > 0 ? 78 : matchedG.length > 0 ? 88 : 58,
      description:
        avoidedG.length > 0
          ? `Contains avoided genre (${avoidedG.join(', ')})`
          : matchedG.length > 0
          ? `Matches your explicit favorite genres (${matchedG.join(', ')})`
          : `Aligned with your watched genres (${(candidateAnime.genres || []).slice(0, 3).join(', ')})`,
      source: matchedG.length > 0 || avoidedG.length > 0 ? 'explicit' : 'history',
    });
  }
  if (resembles.length > 0) {
    dimensionBreakdown.push({
      key: 'loved_similarity',
      label: 'Similarity to Favorites',
      contribution: describeDelta(breakdown.lovedSimilarityBoost),
      relative_pct: relPct(breakdown.lovedSimilarityBoost, 12),
      description: `Close thematic/story resonance with ${resembles.map((r) => r.title).join(' & ')}`,
      source: 'history',
    });
  }
  if (Array.isArray(baseScored.fit_bars)) {
    for (const bar of baseScored.fit_bars.slice(0, 4)) {
      if (bar.inverted) continue;
      const contrib = bar.value >= 8.2 ? 'strong_positive' : bar.value >= 6.8 ? 'positive' : bar.value < 5.0 ? 'negative' : 'neutral';
      dimensionBreakdown.push({
        key: bar.key,
        label: bar.label,
        contribution: contrib,
        relative_pct: Math.round(clamp((bar.value / 10) * 100, 15, 98)),
        description:
          bar.value >= 8.0
            ? `Strong alignment on ${bar.label.toLowerCase()} based on your ratings`
            : `Moderate fit on ${bar.label.toLowerCase()}`,
        source: 'inferred',
      });
    }
  }
  if (breakdown.positiveNotesDelta > 0) {
    dimensionBreakdown.push({
      key: 'positive_notes',
      label: 'Personal Positive Notes',
      contribution: describeDelta(breakdown.positiveNotesDelta),
      relative_pct: relPct(breakdown.positiveNotesDelta, 15),
      description: `Boosted by what you praised in ${influencedByNotes.find((n) => n.polarity === 'positive')?.sourceTitle || 'your notes'}`,
      source: 'inferred',
    });
  }
  if (breakdown.negativeNotesDelta < 0 || breakdown.dislikedSimilarityPenalty < 0) {
    const negTotal = breakdown.negativeNotesDelta + breakdown.dislikedSimilarityPenalty;
    dimensionBreakdown.push({
      key: 'negative_penalties',
      label: 'Negative Preference & Dealbreaker Check',
      contribution: 'negative',
      relative_pct: relPct(negTotal, 18),
      description: potentialConflicts[0] || 'Shares traits you previously noted disliking',
      source: 'inferred',
    });
  }
  if (breakdown.subRatingAffinityDelta !== 0) {
    dimensionBreakdown.push({
      key: 'personal_rating_similarity',
      label: 'Weighted Sub-Rating Alignment',
      contribution: describeDelta(breakdown.subRatingAffinityDelta),
      relative_pct: relPct(breakdown.subRatingAffinityDelta, 7),
      description: 'Weighted toward the criteria you score highest in your custom rating rubric',
      source: 'explicit',
    });
  }
  if (isExploratory) {
    dimensionBreakdown.push({
      key: 'exploration_value',
      label: 'Discovery & Exploration Value',
      contribution: 'positive',
      relative_pct: 72,
      description: 'Expands beyond your usual cluster while avoiding known dealbreakers',
      source: 'exploration',
    });
  }

  const whyParts = [];
  if (matchedPreferences.length > 0) whyParts.push(`Matches ${matchedPreferences.slice(0, 2).join(' & ')}`);
  if (resembles.length > 0) whyParts.push(`Resembles ${resembles[0].title}${resembles[0].rewatchCount ? ' (rewatched)' : ''}`);
  if (influencedByNotes.some((n) => n.polarity === 'positive')) {
    const firstPos = influencedByNotes.find((n) => n.polarity === 'positive');
    whyParts.push(`Boosted by your notes on ${firstPos.sourceTitle}`);
  }
  if (potentialConflicts.length > 0) whyParts.push(`Watch-out: ${potentialConflicts[0]}`);

  // Grounded human-readable narrative sentence(s)
  const narrativeParts = [];
  if (resembles.length >= 2) {
    narrativeParts.push(`Recommended because you enjoyed ${resembles[0].title} and ${resembles[1].title}.`);
  } else if (resembles.length === 1) {
    narrativeParts.push(`Recommended because you enjoyed ${resembles[0].title}${resembles[0].rewatchCount ? ' (rewatched)' : ''}.`);
  } else if (explicitMatches.length > 0) {
    narrativeParts.push(`Selected to match your explicit preference for ${explicitMatches[0].replace(/^Loved genre:\s*/i, '')}.`);
  } else {
    narrativeParts.push(
      isExploratory
        ? 'Exploratory discovery pick chosen to broaden your watchlist while respecting your dealbreakers.'
        : 'Selected from your taste profile and watched history.'
    );
  }
  if (matchedPreferences.length > 0) {
    narrativeParts.push(`Highlights: ${[...new Set(matchedPreferences)].slice(0, 3).join(', ')}.`);
  }
  if (potentialConflicts.length > 0) {
    narrativeParts.push(`Heads-up: ${potentialConflicts[0]}.`);
  }

  const normalizedDimensions = dimensionBreakdown.map((d) => ({
    ...d,
    direction: d.contribution === 'negative' ? 'negative' : d.contribution === 'neutral' ? 'neutral' : 'positive',
    strength: d.contribution === 'strong_positive' ? 'strong' : d.contribution === 'neutral' ? 'mild' : 'moderate',
    relativePct: d.relative_pct,
  }));

  const explanation = {
    why_selected: whyParts.length > 0 ? `${whyParts.join('. ')}.` : baseScored.why_it_fits,
    narrative: narrativeParts.join(' '),
    match_tier: matchTier,
    recommendation_type: recommendationType,
    is_exploratory: isExploratory,
    matched_preferences: [...new Set(matchedPreferences)].slice(0, 6),
    preference_sources: {
      explicit: explicitMatches.slice(0, 4),
      inferred: inferredMatches.slice(0, 4),
    },
    resembles,
    similar_anime_reasoning: similarAnimeReasoning,
    dimension_breakdown: normalizedDimensions,
    influenced_by_notes: influencedByNotes.slice(0, 4),
    potential_conflicts: [...new Set(potentialConflicts)].slice(0, 4),
    confidence,
    confidence_tier: confidenceTier,
    confidence_label:
      confidenceTier === 'high'
        ? 'High confidence'
        : confidenceTier === 'exploratory'
        ? 'Exploratory pick'
        : 'Based on limited history',
    score_breakdown: breakdown,
    user_feedback: directFb ? directFb.feedback_type : null,
    user_feedback_id: directFb ? directFb.id : null,
    user_feedback_reason: directFb ? directFb.reason_code || directFb.reason_note || '' : '',
    hidden: isHiddenByFeedback,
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
