import { inferTasteProfile, DROP_REASON_CHIPS } from './tasteRubric.js';

export const TIERS = ['S', 'A+', 'A', 'B', 'C', 'DROPPED'];

const TIER_ANCHOR_WEIGHTS = {
  S: 1.0,
  'A+': 0.65,
  A: 0.15,
  B: -0.55,
  C: -0.85,
  DROPPED: -1.1,
};

const DIM_KEYS = [
  'romance_pacing',
  'post_confession',
  'chemistry',
  'atmosphere',
  'emotional_payoff',
  'cringe_risk',
];

function getCommunityRating(anime) {
  const scores = [];
  if (typeof anime.mal_score === 'number' && anime.mal_score > 0) scores.push(anime.mal_score);
  if (typeof anime.anilist_score === 'number' && anime.anilist_score > 0) scores.push(anime.anilist_score);
  if (typeof anime.imdb_score === 'number' && anime.imdb_score > 0) scores.push(anime.imdb_score);
  if (!scores.length) return null;
  return Number((scores.reduce((a, b) => a + b, 0) / scores.length).toFixed(1));
}

function getEffectiveProfile(anime) {
  const base = inferTasteProfile(anime);
  if (anime.taste_dimensions && typeof anime.taste_dimensions === 'object') {
    return {
      ...base,
      dims: { ...base.dims, ...anime.taste_dimensions },
    };
  }
  return base;
}

function dimVectorSimilarity(aDims, bDims) {
  // Normalized inverse L1 distance on 0..10 scale -> 0..1 similarity
  let diffSum = 0;
  for (const k of DIM_KEYS) {
    diffSum += Math.abs((aDims[k] ?? 5) - (bDims[k] ?? 5)) / 10;
  }
  return Math.max(0, 1 - diffSum / DIM_KEYS.length);
}

function tagOverlapSimilarity(a, b) {
  const aTags = new Set((a.tags || []).map((t) => (typeof t === 'string' ? t : t.name).toLowerCase()));
  const bTags = new Set((b.tags || []).map((t) => (typeof t === 'string' ? t : t.name).toLowerCase()));
  if (!aTags.size || !bTags.size) return 0;
  let inter = 0;
  for (const t of aTags) if (bTags.has(t)) inter += 1;
  return inter / new Set([...aTags, ...bTags]).size;
}

/**
 * Builds the user's Tier-List-Anchored Taste Model from all anime placed in S, A+, A, B, C, or DROPPED.
 */
export function buildTierAnchorModel(allAnime) {
  const anchored = allAnime
    .filter((a) => a.tier && TIER_ANCHOR_WEIGHTS[a.tier] !== undefined)
    .map((a) => ({
      anime: a,
      tier: a.tier,
      weight: TIER_ANCHOR_WEIGHTS[a.tier],
      profile: getEffectiveProfile(a),
    }));

  const sAnchors = anchored.filter((x) => x.tier === 'S');
  const topAnchors = anchored.filter((x) => x.tier === 'S' || x.tier === 'A+');
  const negativeAnchors = anchored.filter((x) => x.tier === 'B' || x.tier === 'C' || x.tier === 'DROPPED');

  // Ideal S/A+ centroid across the 6 Taste Dimensions
  const idealDims = {
    romance_pacing: 9.0,
    post_confession: 8.5,
    chemistry: 9.4,
    atmosphere: 8.8,
    emotional_payoff: 9.2,
    cringe_risk: 2.0,
  };

  if (topAnchors.length > 0) {
    for (const k of DIM_KEYS) {
      let wSum = 0;
      let valSum = 0;
      for (const a of topAnchors) {
        const w = a.tier === 'S' ? 1.0 : 0.55;
        valSum += (a.profile.dims[k] ?? 5) * w;
        wSum += w;
      }
      if (wSum > 0) {
        idealDims[k] = Number((valSum / wSum).toFixed(2));
      }
    }
  }

  // Count learned Drop Reason Chips across DROPPED (and B/C) entries
  const dropReasonCounts = {};
  for (const chip of DROP_REASON_CHIPS) dropReasonCounts[chip.id] = 0;
  for (const a of allAnime) {
    if (a.tier === 'DROPPED' || a.watch_status === 'dropped') {
      for (const r of a.drop_reasons || []) {
        dropReasonCounts[r] = (dropReasonCounts[r] || 0) + 1;
      }
    }
  }

  return {
    anchored,
    sAnchors,
    topAnchors,
    negativeAnchors,
    idealDims,
    dropReasonCounts,
    tierCounts: {
      S: sAnchors.length,
      'A+': anchored.filter((x) => x.tier === 'A+').length,
      A: anchored.filter((x) => x.tier === 'A').length,
      B: anchored.filter((x) => x.tier === 'B').length,
      C: anchored.filter((x) => x.tier === 'C').length,
      DROPPED: anchored.filter((x) => x.tier === 'DROPPED').length,
    },
  };
}

export function scoreCandidateWithTierAnchors(anime, model, dealbreakers, mood = 'any') {
  const profile = getEffectiveProfile(anime);
  const { dims, flags } = profile;
  const communityRating = getCommunityRating(anime);

  // 1. Similarity to user's ideal S/A+ Taste Dimension centroid (0–100)
  const centroidSim = dimVectorSimilarity(dims, model.idealDims);

  // Direct weighted comparison against individual S/A+ anchors
  const sComparisons = model.topAnchors
    .filter((x) => x.anime.id !== anime.id)
    .map((x) => {
      const dSim = dimVectorSimilarity(dims, x.profile.dims);
      const tSim = tagOverlapSimilarity(anime, x.anime);
      const combined = dSim * 0.78 + tSim * 0.22;
      return {
        id: x.anime.id,
        title: x.anime.title,
        tier: x.tier,
        similarity: Number(combined.toFixed(3)),
      };
    })
    .sort((a, b) => b.similarity - a.similarity);

  const closestSTiers = sComparisons.filter((x) => x.tier === 'S').slice(0, 2);
  const closestTopAnchors = sComparisons.slice(0, 2);

  const topAnchorAvg =
    closestTopAnchors.length > 0
      ? closestTopAnchors.reduce((s, x) => s + x.similarity, 0) / closestTopAnchors.length
      : centroidSim;

  // Base anchor score (0–100) weighted heavily toward S-tier alignment + romance quality pillars
  const qualityIndex =
    (dims.romance_pacing * 0.24 +
      dims.post_confession * 0.22 +
      dims.chemistry * 0.20 +
      dims.emotional_payoff * 0.18 +
      dims.atmosphere * 0.16) *
    10;

  let score = centroidSim * 44 + topAnchorAvg * 24 + qualityIndex * 0.32;

  // 2. Repulsion from Negative Anchors (B / C / DROPPED)
  let closestWarningAnchor = null;
  if (model.negativeAnchors.length > 0) {
    const negComparisons = model.negativeAnchors
      .filter((x) => x.anime.id !== anime.id)
      .map((x) => {
        const dSim = dimVectorSimilarity(dims, x.profile.dims);
        const tSim = tagOverlapSimilarity(anime, x.anime);
        return {
          id: x.anime.id,
          title: x.anime.title,
          tier: x.tier,
          similarity: dSim * 0.75 + tSim * 0.25,
          dropReasons: x.anime.drop_reasons || [],
        };
      })
      .sort((a, b) => b.similarity - a.similarity);

    const worst = negComparisons[0];
    if (worst && worst.similarity >= 0.78) {
      const penalty = worst.tier === 'DROPPED' ? (worst.similarity - 0.72) * 42 : (worst.similarity - 0.75) * 26;
      score -= penalty;
      closestWarningAnchor = {
        title: worst.title,
        tier: worst.tier,
        similarity: Math.round(worst.similarity * 100),
      };
    }
  }

  // 3. Enforce all 5 Dealbreakers + Learned Drop Reason Amplifiers
  const warnings = [];
  const dr = model.dropReasonCounts;

  const effectiveDub = anime.effective_dub_status || anime.dub_status || 'unknown';
  const isNoDub = effectiveDub === 'sub_only' || effectiveDub === 'unavailable';
  const hiddenByDubRule = Boolean(dealbreakers.hide_no_dub && isNoDub);
  if (isNoDub) {
    warnings.push({
      code: 'no_dub',
      severity: 'critical',
      label: 'No English Dub',
    });
    score -= 14 + (dr.bad_dub || 0) * 4;
  } else if (effectiveDub === 'unknown') {
    warnings.push({
      code: 'dub_unknown',
      severity: 'info',
      label: 'EN Dub Unverified',
    });
  }

  // Episode 1-3 Thumbs Up / Thumbs Down quality gate
  if (anime.ep_feedback === 'UP') {
    score += 7;
  } else if (anime.ep_feedback === 'DOWN') {
    score -= 22;
    warnings.push({
      code: 'ep_feedback_down',
      severity: 'high',
      label: 'Not Feeling It (Ep 1–3)',
    });
  }

  if (flags.slow_burn_stalemate || dims.romance_pacing <= 4.5) {
    warnings.push({
      code: 'slow_burn',
      severity: 'high',
      label: 'Slow-Burn Stalemate Risk',
    });
    if (dealbreakers.penalize_slow_burn) {
      score -= 16 + (dr.slow_pacing || 0) * 4;
    }
  }

  if (flags.high_cringe || dims.cringe_risk >= 6.5) {
    warnings.push({
      code: 'high_cringe',
      severity: 'high',
      label: 'High Cringe / Deadpan Risk',
    });
    if (dealbreakers.penalize_cringe) {
      score -= 16 + ((dr.too_cringy || 0) + (dr.expressionless || 0)) * 4;
    }
  }

  if (flags.no_milestones || dims.emotional_payoff <= 5.2) {
    warnings.push({
      code: 'no_milestones',
      severity: 'high',
      label: 'Low Romance Milestones',
    });
    if (dealbreakers.penalize_no_milestones) {
      score -= 15 + (dr.no_payoff || 0) * 4;
    }
  }

  if (flags.episodic_loop) {
    warnings.push({
      code: 'episodic_loop',
      severity: 'medium',
      label: 'Episodic / Repetitive Loop',
    });
    if (dealbreakers.penalize_episodic_loop) {
      score -= 8 + (dr.repetitive_loop || 0) * 3;
    }
  }

  // Upcoming / unreleased cannot take Tonight's Pick #1 spot
  if (anime.airing_status === 'NOT_YET_RELEASED') {
    warnings.push({
      code: 'upcoming',
      severity: 'info',
      label: 'Not Yet Released',
    });
    score -= 22;
  }

  // 4. Mood Switcher Boost (real-time on Discover)
  if (mood === 'sweet_fluffy') {
    score += (dims.post_confession - 6) * 2.2 + (dims.chemistry - 7) * 1.5 - (dims.cringe_risk - 3) * 1.0;
  } else if (mood === 'emotional_deep') {
    score += (dims.emotional_payoff - 6.5) * 2.5 + (dims.atmosphere - 7) * 1.5;
  } else if (mood === 'atmospheric') {
    score += (dims.atmosphere - 6.5) * 3.2;
  } else if (mood === 'romcom_banter') {
    const hasComedy = (anime.genres || []).some((g) => g.toLowerCase() === 'comedy');
    score += (hasComedy ? 6 : -4) + (dims.chemistry - 7) * 1.8 - (dims.cringe_risk - 3) * 1.2;
  } else if (mood === 'quick_binge') {
    const eps = anime.episodes_total || 12;
    if (eps <= 13 || anime.format === 'MOVIE') score += 9;
    else if (eps >= 25) score -= 7;
  }

  // Mild community rating tie-breaker (max ±3 points — never overrides taste!)
  if (communityRating !== null) {
    score += Math.max(-3, Math.min(3, (communityRating - 7.3) * 1.8));
  }

  const matchScore = Math.round(Math.max(10, Math.min(99, score)));

  // 5. Predicted Tier (S / A+ / A / B / C)
  let predictedTier = 'B';
  let predictedTierNote = 'Risky Fit';
  if (matchScore >= 85 && warnings.filter((w) => w.severity === 'high').length === 0) {
    predictedTier = 'S';
    predictedTierNote = 'S-Tier Potential';
  } else if (matchScore >= 75) {
    predictedTier = 'A+';
    predictedTierNote = 'Strong A+ Fit';
  } else if (matchScore >= 60) {
    predictedTier = 'A';
    predictedTierNote = 'Solid A Fit';
  } else if (matchScore >= 44) {
    predictedTier = 'B';
    predictedTierNote = 'Mixed / B-Tier Risk';
  } else {
    predictedTier = 'C';
    predictedTierNote = 'Likely Drop Risk';
  }

  // 6. Crisp 1-line "Why it fits your S-Tiers" explanation
  const benchmarkNames = (closestSTiers.length ? closestSTiers : closestTopAnchors)
    .map((x) => x.title)
    .join(' & ');

  const strengths = [];
  if (dims.post_confession >= 8.0) strengths.push('strong post-confession couple payoff');
  if (dims.romance_pacing >= 8.2) strengths.push('fast, stall-free pacing');
  if (dims.atmosphere >= 8.5) strengths.push('distinctive atmosphere');
  if (dims.chemistry >= 8.8) strengths.push('warm, natural chemistry');
  if (dims.emotional_payoff >= 8.5) strengths.push('meaningful romantic milestones');

  let whyItFits = '';
  if (warnings.some((w) => w.severity === 'high')) {
    const highWarn = warnings
      .filter((w) => w.severity === 'high')
      .map((w) => w.label.toLowerCase())
      .join(' & ');
    whyItFits = benchmarkNames
      ? `Shares some appeal with ${benchmarkNames}, but flagged for ${highWarn}.`
      : `Caution: flagged for ${highWarn}.`;
  } else if (benchmarkNames && strengths.length > 0) {
    whyItFits = `Matches your S-Tier anchors (${benchmarkNames}) with ${strengths.slice(0, 2).join(' and ')}.`;
  } else if (strengths.length > 0) {
    whyItFits = `Strong fit for your taste profile: ${strengths.slice(0, 2).join(' and ')}.`;
  } else {
    whyItFits = profile.vibe_summary;
  }

  // 6 Visual Taste Fit Bars for the Discover Hero
  const fitBars = [
    { key: 'romance_pacing', label: 'Romance Pacing', value: dims.romance_pacing, inverted: false },
    { key: 'post_confession', label: 'Post-Confession', value: dims.post_confession, inverted: false },
    { key: 'chemistry', label: 'Chemistry', value: dims.chemistry, inverted: false },
    { key: 'atmosphere', label: 'Atmosphere', value: dims.atmosphere, inverted: false },
    { key: 'emotional_payoff', label: 'Emotional Payoff', value: dims.emotional_payoff, inverted: false },
    { key: 'cringe_risk', label: 'Cringe Risk', value: dims.cringe_risk, inverted: true },
  ];

  return {
    ...anime,
    community_rating: communityRating,
    match_score: matchScore,
    predicted_tier: predictedTier,
    predicted_tier_note: predictedTierNote,
    why_it_fits: whyItFits,
    vibe_summary: profile.vibe_summary,
    pacing_note: profile.pacing_note,
    profile_source: profile.source,
    fit_bars: fitBars,
    warnings,
    hidden_by_dub_rule: hiddenByDubRule,
    closest_s_tiers: closestSTiers,
    closest_warning_anchor: closestWarningAnchor,
  };
}

export function buildDiscoverAndQueue(allAnime, dealbreakers, moodOverride = null) {
  const mood = moodOverride || dealbreakers.active_mood || 'any';
  const model = buildTierAnchorModel(allAnime);

  const scoredAll = allAnime.map((a) => scoreCandidateWithTierAnchors(a, model, dealbreakers, mood));

  // Unwatched/active queue = wishlist + watching (exclude completed & dropped & anything already placed in a completed tier)
  const queueAll = scoredAll.filter(
    (a) => a.watch_status !== 'completed' && a.watch_status !== 'dropped' && a.tier !== 'DROPPED'
  );

  const hiddenNoDub = queueAll.filter((a) => a.hidden_by_dub_rule);
  const eligible = queueAll
    .filter((a) => !a.hidden_by_dub_rule)
    .sort((a, b) => {
      // Skipped items gently move behind unskipped items during Discover cycling
      const aSkip = a.skipped_at ? new Date(a.skipped_at).getTime() : 0;
      const bSkip = b.skipped_at ? new Date(b.skipped_at).getTime() : 0;
      if ((aSkip > 0) !== (bSkip > 0)) return aSkip > 0 ? 1 : -1;
      if (b.match_score !== a.match_score) return b.match_score - a.match_score;
      return (b.community_rating || 0) - (a.community_rating || 0);
    });

  // Clean queue sorted purely by match_score (ignoring temporary Discover skips)
  const rankedQueue = [...queueAll.filter((a) => !a.hidden_by_dub_rule)].sort((a, b) => {
    if (b.match_score !== a.match_score) return b.match_score - a.match_score;
    return (b.community_rating || 0) - (a.community_rating || 0);
  });

  // Tier Board grouping (sorted by persisted left-to-right tier_position)
  const sortByPos = (arr) =>
    [...arr].sort((a, b) => {
      const pa = a.tier_position ?? 0;
      const pb = b.tier_position ?? 0;
      if (pa !== pb) return pa - pb;
      return a.title.localeCompare(b.title);
    });

  const tierBoard = {
    S: sortByPos(scoredAll.filter((a) => a.tier === 'S')),
    'A+': sortByPos(scoredAll.filter((a) => a.tier === 'A+')),
    A: sortByPos(scoredAll.filter((a) => a.tier === 'A')),
    B: sortByPos(scoredAll.filter((a) => a.tier === 'B')),
    C: sortByPos(scoredAll.filter((a) => a.tier === 'C')),
    DROPPED: sortByPos(scoredAll.filter((a) => a.tier === 'DROPPED' || a.watch_status === 'dropped')),
    UNRANKED_WATCHED: scoredAll.filter((a) => a.watch_status === 'completed' && !a.tier),
    UNRANKED_WATCHLIST: scoredAll
      .filter((a) => a.watch_status !== 'completed' && a.watch_status !== 'dropped' && !a.tier)
      .sort((a, b) => b.match_score - a.match_score),
    UNRANKED_COMPLETED: scoredAll.filter((a) => a.watch_status === 'completed' && !a.tier),
  };

  return {
    mood,
    dealbreakers,
    tonightsPick: eligible[0] || null,
    alternatives: eligible.slice(1, 9),
    rankedQueue,
    hiddenNoDub,
    tierBoard,
    tierSummary: {
      counts: model.tierCounts,
      idealDims: model.idealDims,
      dropReasonCounts: model.dropReasonCounts,
    },
    counts: {
      eligibleQueue: rankedQueue.length,
      hiddenNoDub: hiddenNoDub.length,
      watching: rankedQueue.filter((a) => a.watch_status === 'watching').length,
      totalAnchored: model.anchored.length,
      totalLibrary: scoredAll.length,
    },
    scoredAll,
  };
}
