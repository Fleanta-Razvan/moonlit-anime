import {
  inferTasteProfile,
  DROP_REASON_CHIPS,
  DEALBREAKER_DEFS,
  detectGenreKey,
  getDimDefsForGenre,
  normalizeDimsForGenre,
} from './tasteRubric.js';
import {
  getSignalContext,
  applySignalsToIdeal,
  applyTrajectoryToIdeal,
  computeEpisodeStats,
  forecastRatings,
  getEpisodeProgress,
  SIGNAL_VOCAB,
} from './feedback.js';
import {
  buildHybridRecommendationContext,
  applyHybridSemanticScoring,
  diversifyRecommendations,
} from './ai/recommender.js';

export const TIERS = ['S', 'A+', 'A', 'B', 'C', 'DROPPED'];

const TIER_ANCHOR_WEIGHTS = {
  S: 1.0,
  'A+': 0.65,
  A: 0.15,
  B: -0.55,
  C: -0.85,
  DROPPED: -1.1,
};

function clamp(n, min, max) {
  return Math.max(min, Math.min(max, n));
}

function getCommunityRating(anime) {
  const scores = [];
  if (typeof anime.mal_score === 'number' && anime.mal_score > 0) scores.push(anime.mal_score);
  if (typeof anime.anilist_score === 'number' && anime.anilist_score > 0) scores.push(anime.anilist_score);
  if (typeof anime.imdb_score === 'number' && anime.imdb_score > 0) scores.push(anime.imdb_score);
  if (!scores.length) return null;
  return Number((scores.reduce((a, b) => a + b, 0) / scores.length).toFixed(1));
}

export function getAnimeGenreKey(anime) {
  const profile = inferTasteProfile(anime);
  return profile.genreKey || detectGenreKey(anime);
}

function getEffectiveProfile(anime) {
  const base = inferTasteProfile(anime);
  const genreKey = base.genreKey || detectGenreKey(anime);
  const stored =
    anime.taste_dimensions && typeof anime.taste_dimensions === 'object'
      ? normalizeDimsForGenre(anime.taste_dimensions, genreKey)
      : null;
  if (stored) {
    return { ...base, dims: { ...base.dims, ...stored } };
  }
  return base;
}

function dimVectorSimilarity(aDims, bDims, dimDefs) {
  let diffSum = 0;
  const keys = dimDefs.map((d) => d.key);
  for (const k of keys) {
    diffSum += Math.abs((aDims[k] ?? 5) - (bDims[k] ?? 5)) / 10;
  }
  return Math.max(0, 1 - diffSum / Math.max(1, keys.length));
}

function tagOverlapSimilarity(a, b) {
  const aTags = new Set((a.tags || []).map((t) => (typeof t === 'string' ? t : t.name).toLowerCase()));
  const bTags = new Set((b.tags || []).map((t) => (typeof t === 'string' ? t : t.name).toLowerCase()));
  if (!aTags.size || !bTags.size) return 0;
  let inter = 0;
  for (const t of aTags) if (bTags.has(t)) inter += 1;
  return inter / new Set([...aTags, ...bTags]).size;
}

function genreAffinityKeys(ga, gb) {
  if (ga === gb) return 1;
  const related = {
    romance: ['drama', 'comedy'],
    drama: ['romance', 'thriller'],
    comedy: ['romance', 'default'],
    action: ['fantasy', 'sports', 'thriller'],
    fantasy: ['action', 'drama'],
    thriller: ['action', 'drama'],
    sports: ['action', 'drama'],
    default: [],
  };
  return (related[ga] || []).includes(gb) ? 0.45 : 0;
}

function dimRole(key) {
  const k = String(key);
  if (k.includes('cringe') || k.includes('frustration') || k.includes('heaviness') || k.includes('confusion')) return 'risk';
  if (k.includes('pacing') || k === 'comedy_timing') return 'pacing';
  if (k.includes('payoff') || k.includes('hype') || k.includes('emotional')) return 'payoff';
  if (k.includes('chemistry') || k.includes('charm') || k.includes('character') || k.includes('team')) return 'character';
  if (k.includes('atmosphere') || k.includes('visual') || k.includes('world')) return 'vibe';
  if (k.includes('story') || k.includes('tension') || k.includes('freshness')) return 'engagement';
  return k;
}

function getDimValueForAnchor(profile, targetDef, targetGenreKey) {
  const dims = profile.dims || {};
  if (typeof dims[targetDef.key] === 'number') return dims[targetDef.key];
  const role = dimRole(targetDef.key);
  const srcDefs = getDimDefsForGenre(profile.genreKey || targetGenreKey);
  for (const sd of srcDefs) {
    if (dimRole(sd.key) === role && typeof dims[sd.key] === 'number') return dims[sd.key];
  }
  if (targetDef.inverted) {
    for (const sd of srcDefs) {
      if (sd.inverted && typeof dims[sd.key] === 'number') return dims[sd.key];
    }
    return 3;
  }
  return null;
}

/**
 * Pure synchronous builder for the user's Tier-List-Anchored Taste Model.
 * Pass a pre-fetched `signalContext` object (from `await getSignalContext(userId)`).
 */
export function buildTierAnchorModel(allAnime, signalContextInput = null) {
  const signalContext =
    signalContextInput && typeof signalContextInput === 'object'
      ? signalContextInput
      : { byAnime: new Map(), calibration: {}, episodesByAnime: new Map(), textDealbreakers: {} };

  const profileCache = new Map();
  const animeWithProfiles = allAnime.map((a) => {
    const profile = getEffectiveProfile(a);
    const genreKey = profile.genreKey || detectGenreKey(a);
    profileCache.set(a.id, { profile, genreKey });
    return { anime: a, profile, genreKey };
  });

  const anchored = animeWithProfiles
    .filter(({ anime: a }) => a.tier && TIER_ANCHOR_WEIGHTS[a.tier] !== undefined)
    .map(({ anime: a, profile, genreKey }) => ({
      anime: a,
      tier: a.tier,
      weight: TIER_ANCHOR_WEIGHTS[a.tier] * (1 + Math.min(0.6, Number(a.rewatch_count || 0) * 0.2)),
      profile,
      genreKey,
    }));

  const topAnchors = anchored.filter((x) => x.tier === 'S' || x.tier === 'A+');
  const negativeAnchors = anchored.filter((x) => x.tier === 'B' || x.tier === 'C' || x.tier === 'DROPPED');

  const episodesByGenre = new Map();
  const signalsByGenre = new Map();
  let totalRatedEpisodes = 0;
  let ratedEpisodeSum = 0;
  for (const { anime: a, profile, genreKey } of animeWithProfiles) {
    const eps = signalContext.episodesByAnime?.get(a.id);
    if (eps && eps.length > 0) {
      const stats = computeEpisodeStats(eps);
      if (stats.rated_count > 0) {
        totalRatedEpisodes += stats.rated_count;
        ratedEpisodeSum += stats.avg * stats.rated_count;
        if (!episodesByGenre.has(genreKey)) episodesByGenre.set(genreKey, []);
        episodesByGenre.get(genreKey).push({ profile, stats });
      }
    }
    const signals = signalContext.byAnime?.get(a.id);
    if (signals && signals.length > 0) {
      if (!signalsByGenre.has(genreKey)) signalsByGenre.set(genreKey, []);
      signalsByGenre.get(genreKey).push(...signals);
    }
  }

  const idealDimsByGenre = {};
  function getIdealForGenre(genreKey) {
    if (idealDimsByGenre[genreKey]) return idealDimsByGenre[genreKey];
    const defs = getDimDefsForGenre(genreKey);
    const ideal = {};
    for (const d of defs) ideal[d.key] = d.inverted ? 2.0 : 8.2;
    if (genreKey === 'romance') {
      Object.assign(ideal, {
        romance_pacing: 9.0,
        post_confession: 8.5,
        chemistry: 9.4,
        atmosphere: 8.8,
        emotional_payoff: 9.2,
        cringe_risk: 2.0,
      });
    }
    const sameGenreTop = topAnchors.filter((x) => x.genreKey === genreKey);
    const source = sameGenreTop.length > 0 ? sameGenreTop : topAnchors;
    if (source.length > 0) {
      for (const d of defs) {
        let wSum = 0;
        let valSum = 0;
        for (const a of source) {
          const w =
            (a.tier === 'S' ? 1.0 : 0.55) *
            (a.genreKey === genreKey ? 1.0 : 0.35) *
            (1 + Math.min(0.5, Number(a.anime.rewatch_count || 0) * 0.2));
          const val = getDimValueForAnchor(a.profile, d, genreKey);
          if (typeof val === 'number') {
            valSum += val * w;
            wSum += w;
          }
        }
        if (wSum > 0) ideal[d.key] = Number((valSum / wSum).toFixed(2));
      }
    }

    const anchorBaseline = { ...ideal };
    for (const { profile, stats } of episodesByGenre.get(genreKey) || []) {
      applyTrajectoryToIdeal(ideal, profile, stats, 0.9, anchorBaseline);
    }
    const genreSignals = signalsByGenre.get(genreKey) || [];
    applySignalsToIdeal(ideal, genreKey, genreSignals, signalContext.calibration, 1.0, anchorBaseline);
    for (const d of defs) ideal[d.key] = Number(clamp(ideal[d.key], 0.5, 10).toFixed(2));

    idealDimsByGenre[genreKey] = ideal;
    return ideal;
  }

  const dropReasonCounts = {};
  for (const chip of DROP_REASON_CHIPS) dropReasonCounts[chip.id] = 0;
  for (const a of allAnime) {
    if (a.tier === 'DROPPED' || a.watch_status === 'dropped') {
      for (const r of a.drop_reasons || []) {
        dropReasonCounts[r] = (dropReasonCounts[r] || 0) + 1;
      }
    }
  }

  const genreCounts = {};
  for (const { genreKey } of animeWithProfiles) {
    genreCounts[genreKey] = (genreCounts[genreKey] || 0) + 1;
  }

  return {
    anchored,
    topAnchors: topAnchors.slice(0, 40),
    negativeAnchors: negativeAnchors.slice(0, 30),
    idealDimsByGenre,
    getIdealForGenre,
    profileCache,
    signalSummary: {
      textDealbreakers: signalContext.textDealbreakers || {},
      calibration: signalContext.calibration || {},
      activeSignalCount: signalContext.byAnime
        ? [...signalContext.byAnime.values()].reduce((s, rows) => s + rows.filter((r) => !r.dismissed).length, 0)
        : 0,
      totalRatedEpisodes,
      avgEpisodeScore: totalRatedEpisodes > 0 ? Number((ratedEpisodeSum / totalRatedEpisodes).toFixed(1)) : null,
      genreCounts,
      vocab: SIGNAL_VOCAB.map((v) => ({ key: v.key, label: v.label })),
    },
    dropReasonCounts,
    tierCounts: {
      S: anchored.filter((x) => x.tier === 'S').length,
      'A+': anchored.filter((x) => x.tier === 'A+').length,
      A: anchored.filter((x) => x.tier === 'A').length,
      B: anchored.filter((x) => x.tier === 'B').length,
      C: anchored.filter((x) => x.tier === 'C').length,
      DROPPED: anchored.filter((x) => x.tier === 'DROPPED').length,
    },
  };
}

function applyMoodBoost(score, anime, dims, genreKey, mood) {
  if (!mood || mood === 'any') return score;
  const eps = anime.episodes_total || 12;
  const hasComedy = (anime.genres || []).some((g) => g.toLowerCase() === 'comedy');
  const hasAction = (anime.genres || []).some((g) => ['action', 'sports'].includes(g.toLowerCase()));
  const hasDark = (anime.tags || []).some((t) =>
    String(typeof t === 'string' ? t : t.name).toLowerCase().match(/dark|psychological|tragedy|gore/)
  );

  if (mood === 'quick_binge') {
    if (eps <= 13 || anime.format === 'MOVIE') score += 9;
    else if (eps >= 25) score -= 7;
    return score;
  }
  if (mood === 'dark_gritty') {
    score += hasDark ? 8 : -2;
    score += ((dims.atmosphere ?? dims.visuals ?? 6) - 6.5) * 1.2;
    return score;
  }
  if (mood === 'emotional_deep') {
    score += ((dims.emotional_payoff ?? dims.payoff ?? dims.story_engagement ?? 6) - 6.5) * 2.2;
    score += ((dims.character_depth ?? dims.chemistry ?? 6) - 6.5) * 1.4;
    return score;
  }
  if (mood === 'atmospheric') {
    score += ((dims.atmosphere ?? dims.visuals ?? dims.worldbuilding ?? 6) - 6.5) * 3.0;
    return score;
  }
  if (mood === 'cozy_comfort' || mood === 'feel_good' || mood === 'uplifting') {
    score += ((dims.atmosphere ?? 6) - 6) * 1.2;
    score += (10 - (dims.frustration_risk ?? dims.cringe_risk ?? dims.heaviness ?? 3)) * 0.8;
    if (hasDark) score -= 5;
    return score;
  }
  if (mood === 'hype' || mood === 'adrenaline') {
    score += ((dims.hype_payoff ?? dims.pacing ?? 6) - 6.5) * 2.4;
    if (hasAction) score += 5;
    return score;
  }
  if (mood === 'story_heavy' || mood === 'mind_bending') {
    score += ((dims.story_engagement ?? dims.payoff ?? dims.tension ?? 6) - 6.5) * 2.2;
    score += ((dims.character_depth ?? 6) - 6.5) * 1.2;
    return score;
  }
  if (genreKey === 'romance') {
    if (mood === 'sweet_fluffy') {
      score +=
        ((dims.post_confession ?? 6) - 6) * 2.2 +
        ((dims.chemistry ?? 7) - 7) * 1.5 -
        ((dims.cringe_risk ?? 3) - 3) * 1.0;
    } else if (mood === 'romcom_banter') {
      score += (hasComedy ? 6 : -4) + ((dims.chemistry ?? 7) - 7) * 1.8 - ((dims.cringe_risk ?? 3) - 3) * 1.2;
    }
    return score;
  }
  if (genreKey === 'comedy') {
    if (mood === 'romcom_banter') score += ((dims.charm ?? 6) - 6) * 2.0 + (hasComedy ? 4 : 0);
    if (mood === 'chaotic') score += ((dims.freshness ?? 6) - 6) * 2.0 + ((dims.comedy_timing ?? 6) - 6) * 1.5;
  }
  return score;
}

function getGenreProfileLabel(key) {
  const labels = {
    romance: 'Romance',
    action: 'Action / Sci-Fi',
    fantasy: 'Fantasy / Isekai',
    comedy: 'Comedy',
    drama: 'Drama / Slice of Life',
    thriller: 'Thriller / Mystery',
    sports: 'Sports',
    default: 'General',
  };
  return labels[key] || 'General';
}

export function scoreCandidateWithTierAnchors(anime, model, dealbreakers, mood = 'any', hybridCtx = null) {
  const cached = model?.profileCache?.get(anime.id);
  const profile = cached ? cached.profile : getEffectiveProfile(anime);
  const { dims, flags } = profile;
  const genreKey = cached ? cached.genreKey : profile.genreKey || detectGenreKey(anime);
  const dimDefs = getDimDefsForGenre(genreKey);
  const communityRating = getCommunityRating(anime);

  const idealDims = model.getIdealForGenre ? model.getIdealForGenre(genreKey) : model.idealDimsByGenre?.[genreKey] || {};
  const centroidSim = dimVectorSimilarity(dims, idealDims, dimDefs);

  const anchorComparisons = (model.topAnchors || [])
    .filter((x) => x.anime.id !== anime.id)
    .map((x) => {
      const anchorDimsInCandidateSpace = {};
      for (const def of dimDefs) {
        anchorDimsInCandidateSpace[def.key] = getDimValueForAnchor(x.profile, def, genreKey) ?? 6.5;
      }
      const dSim = dimVectorSimilarity(dims, anchorDimsInCandidateSpace, dimDefs);
      const tSim = tagOverlapSimilarity(anime, x.anime);
      const gAff = genreAffinityKeys(genreKey, x.genreKey);
      const sameGenreBoost = x.genreKey === genreKey ? 0.12 : 0;
      const combined = clamp(dSim * 0.62 + tSim * 0.18 + gAff * 0.2 + sameGenreBoost, 0, 1);
      return {
        id: x.anime.id,
        title: x.anime.title,
        tier: x.tier,
        similarity: Number(combined.toFixed(3)),
        genreKey: x.genreKey,
      };
    })
    .sort((a, b) => b.similarity - a.similarity);

  const closestTopAnchors = anchorComparisons.slice(0, 2);
  const topAnchorAvg =
    closestTopAnchors.length > 0
      ? closestTopAnchors.reduce((s, x) => s + x.similarity, 0) / closestTopAnchors.length
      : centroidSim;

  let posSum = 0;
  let posCount = 0;
  for (const def of dimDefs) {
    const v = dims[def.key] ?? 6.5;
    posSum += def.inverted ? 10 - v : v;
    posCount += 1;
  }
  const qualityIndex = (posSum / Math.max(1, posCount)) * 10;

  let score = centroidSim * 42 + topAnchorAvg * 26 + qualityIndex * 0.32;

  let closestWarningAnchor = null;
  if ((model.negativeAnchors || []).length > 0) {
    const negComparisons = model.negativeAnchors
      .filter((x) => x.anime.id !== anime.id)
      .map((x) => {
        const anchorDimsInCandidateSpace = {};
        for (const def of dimDefs) {
          anchorDimsInCandidateSpace[def.key] = getDimValueForAnchor(x.profile, def, genreKey) ?? 6.5;
        }
        const dSim = dimVectorSimilarity(dims, anchorDimsInCandidateSpace, dimDefs);
        const tSim = tagOverlapSimilarity(anime, x.anime);
        const gAff = genreAffinityKeys(genreKey, x.genreKey);
        return {
          id: x.anime.id,
          title: x.anime.title,
          tier: x.tier,
          similarity: dSim * 0.65 + tSim * 0.15 + gAff * 0.2,
          dropReasons: x.anime.drop_reasons || [],
          genreKey: x.genreKey,
        };
      })
      .sort((a, b) => b.similarity - a.similarity);
    const worst = negComparisons[0];
    if (worst && worst.similarity >= 0.76) {
      const penaltyBase = worst.tier === 'DROPPED' ? 42 : 26;
      const penalty = (worst.similarity - 0.72) * penaltyBase * (worst.genreKey === genreKey ? 1.1 : 0.85);
      score -= penalty;
      closestWarningAnchor = { title: worst.title, tier: worst.tier, similarity: Math.round(worst.similarity * 100) };
    }
  }

  const warnings = [];
  const dr = model.dropReasonCounts || {};
  const isRomance = genreKey === 'romance';

  const effectiveDub = anime.effective_dub_status || anime.dub_status || 'unknown';
  const isNoDub = effectiveDub === 'sub_only' || effectiveDub === 'unavailable';
  const hiddenByDubRule = Boolean(dealbreakers.hide_no_dub && isNoDub);
  if (isNoDub) {
    warnings.push({ code: 'no_dub', severity: 'critical', label: 'No English Dub' });
    score -= 14 + (dr.bad_dub || 0) * 4;
  } else if (effectiveDub === 'unknown') {
    warnings.push({ code: 'dub_unknown', severity: 'info', label: 'EN Dub Unverified' });
  }

  if (anime.ep_feedback === 'UP') score += 7;
  else if (anime.ep_feedback === 'DOWN') {
    score -= 22;
    warnings.push({ code: 'ep_feedback_down', severity: 'high', label: 'Not Feeling It (Ep 1-3)' });
  }

  if (isRomance && (flags.slow_burn_stalemate || (dims.romance_pacing ?? 10) <= 4.5)) {
    warnings.push({ code: 'slow_burn', severity: 'high', label: 'Slow-Burn Stalemate Risk' });
    if (dealbreakers.penalize_slow_burn) score -= 16 + (dr.slow_pacing || 0) * 4;
  }
  if (isRomance && (flags.no_milestones || (dims.post_confession ?? 10) <= 3.0 || (dims.emotional_payoff ?? 10) <= 5.2)) {
    warnings.push({ code: 'no_milestones', severity: 'high', label: 'Low Romance Milestones' });
    if (dealbreakers.penalize_no_milestones) score -= 15 + (dr.no_payoff || 0) * 4;
  }
  if ((flags.high_cringe || (dims.cringe_risk ?? 0) >= 6.5) && (isRomance || genreKey === 'comedy')) {
    warnings.push({ code: 'high_cringe', severity: 'high', label: 'High Cringe / Awkward Comedy' });
    if (dealbreakers.penalize_cringe) score -= 16 + ((dr.too_cringy || 0) + (dr.expressionless || 0)) * 4;
  }

  if (flags.episodic_loop) {
    warnings.push({ code: 'episodic_loop', severity: 'medium', label: 'Episodic / Repetitive Loop' });
    if (dealbreakers.penalize_episodic_loop) score -= 8 + (dr.repetitive_loop || 0) * 3;
  }
  if (flags.excessive_fanservice) {
    warnings.push({ code: 'fanservice', severity: 'medium', label: 'Excessive Fanservice / Ecchi' });
    if (dealbreakers.penalize_fanservice) score -= 14 + (dr.excessive_fanservice || 0) * 4;
  }
  if (flags.harem_triangle) {
    warnings.push({ code: 'harem', severity: 'medium', label: 'Harem / Love-Triangle Risk' });
    if (dealbreakers.penalize_harem) score -= 12 + (dr.harem_triangle || 0) * 3;
  }
  if (flags.incomplete_ending) {
    warnings.push({ code: 'incomplete', severity: 'high', label: 'Incomplete / No Real Ending' });
    if (dealbreakers.penalize_incomplete) score -= 14 + (dr.incomplete_ending || 0) * 4;
  }
  if (flags.heavy_gore && ['action', 'fantasy', 'thriller', 'default'].includes(genreKey)) {
    warnings.push({ code: 'gore', severity: 'medium', label: 'Heavy Gore / Violence' });
    if (dealbreakers.penalize_gore) score -= 12 + (dr.too_gory || 0) * 4;
  }
  if (flags.bad_cgi) {
    warnings.push({ code: 'bad_cgi', severity: 'medium', label: 'Distracting CGI' });
    if (dealbreakers.penalize_cgi) score -= 10 + (dr.bad_cgi || 0) * 3;
  }
  if (flags.filler_drag || ((dims.pacing ?? 10) <= 4.2 && !isRomance && (anime.episodes_total || 0) >= 24)) {
    warnings.push({ code: 'filler_drag', severity: 'medium', label: 'Filler / Draggy Pacing' });
    if (dealbreakers.penalize_filler) score -= 10 + (dr.filler_drag || 0) * 3;
  }

  const textDb = model.signalSummary?.textDealbreakers || {};
  const textFlagMap = {
    cringe: flags.high_cringe,
    filler: flags.filler_drag,
    no_milestones: flags.no_milestones || flags.slow_burn_stalemate,
    fanservice: flags.excessive_fanservice,
    harem: flags.harem_triangle,
    episodic_loop: flags.episodic_loop,
    gore: flags.heavy_gore,
    cgi: flags.bad_cgi,
    incomplete: flags.incomplete_ending,
  };
  for (const [key, present] of Object.entries(textFlagMap)) {
    if (present && textDb[key]) {
      score -= Math.min(10, textDb[key] * 4);
      if (!warnings.some((w) => w.code === `note_${key}`)) {
        warnings.push({ code: `note_${key}`, severity: 'medium', label: `Flagged in Your Notes: ${key.replace('_', ' ')}` });
      }
    }
  }

  if (anime.airing_status === 'NOT_YET_RELEASED') {
    warnings.push({ code: 'upcoming', severity: 'info', label: 'Not Yet Released' });
    score -= 22;
  }

  score = applyMoodBoost(score, anime, dims, genreKey, mood);

  if (communityRating !== null) {
    score += Math.max(-3, Math.min(3, (communityRating - 7.3) * 1.8));
  }

  const matchScore = Math.round(clamp(score, 10, 99));

  let predictedTier = 'B';
  let predictedTierNote = 'Risky Fit';
  const highWarnCount = warnings.filter((w) => w.severity === 'high' || w.severity === 'critical').length;
  if (matchScore >= 85 && highWarnCount === 0) {
    predictedTier = 'S';
    predictedTierNote = 'S-Tier Potential';
  } else if (matchScore >= 75 && highWarnCount <= 1) {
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

  const benchmarkNames = closestTopAnchors.map((x) => x.title).join(' & ');
  const strengths = [];
  for (const def of dimDefs) {
    if (def.inverted) continue;
    const v = dims[def.key] ?? 0;
    if (v >= 8.4) strengths.push(def.label.toLowerCase());
  }
  for (const def of dimDefs) {
    if (!def.inverted) continue;
    const v = dims[def.key] ?? 10;
    if (v <= 2.5) strengths.push(`low ${def.label.toLowerCase()}`);
  }

  let whyItFits = '';
  const highWarns = warnings.filter((w) => w.severity === 'high' || (w.severity === 'critical' && w.code !== 'no_dub'));
  if (highWarns.length > 0) {
    const warnText = highWarns.map((w) => w.label.toLowerCase()).join(' & ');
    whyItFits = benchmarkNames
      ? `Shares some appeal with ${benchmarkNames}, but flagged for ${warnText}.`
      : `Caution: flagged for ${warnText}.`;
  } else if (benchmarkNames && strengths.length > 0) {
    whyItFits = `Matches your anchors (${benchmarkNames}) with ${strengths.slice(0, 2).join(' and ')}.`;
  } else if (strengths.length > 0) {
    whyItFits = `Strong fit for your taste: ${strengths.slice(0, 2).join(' and ')}.`;
  } else {
    whyItFits = profile.vibe_summary;
  }

  const fitBars = dimDefs.map((def) => ({
    key: def.key,
    label: def.label,
    value: dims[def.key] ?? 6.5,
    inverted: def.inverted,
  }));

  const baseScored = {
    ...anime,
    genre_key: genreKey,
    genre_profile_label: getGenreProfileLabel(genreKey),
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
    closest_s_tiers: closestTopAnchors.filter((x) => x.tier === 'S').slice(0, 2),
    closest_warning_anchor: closestWarningAnchor,
  };

  return hybridCtx ? applyHybridSemanticScoring(baseScored, anime, hybridCtx) : baseScored;
}

export async function buildDiscoverAndQueue(allAnime, dealbreakers, moodOverride = null, genreOverride = null, userId = null) {
  const mood = moodOverride || dealbreakers.active_mood || 'any';
  const activeGenre = genreOverride && genreOverride !== 'all' ? genreOverride : 'all';

  const [signalContext, hybridCtx] = await Promise.all([
    getSignalContext(userId),
    userId ? buildHybridRecommendationContext(userId, allAnime) : Promise.resolve(null),
  ]);

  const model = buildTierAnchorModel(allAnime, signalContext);
  const scoredAll = allAnime.map((a) => {
    const isActiveQueue = a.watch_status !== 'completed' && a.watch_status !== 'dropped' && a.tier !== 'DROPPED';
    return scoreCandidateWithTierAnchors(a, model, dealbreakers, mood, isActiveQueue ? hybridCtx : null);
  });

  const queueAll = scoredAll.filter(
    (a) => a.watch_status !== 'completed' && a.watch_status !== 'dropped' && a.tier !== 'DROPPED'
  );

  const hiddenNoDub = queueAll.filter((a) => a.hidden_by_dub_rule);
  const DISMISSED_FEEDBACK = new Set(['hide', 'already_watched', 'not_interested', 'not_my_taste']);
  const eligibleRaw = queueAll
    .filter((a) => {
      if (a.hidden_by_dub_rule) return false;
      const exp = a.recommendation_explanation;
      if (exp?.hidden) return false;
      if (exp?.user_feedback && DISMISSED_FEEDBACK.has(exp.user_feedback)) return false;
      return true;
    })
    .sort((a, b) => {
      const aSkip = a.skipped_at ? new Date(a.skipped_at).getTime() : 0;
      const bSkip = b.skipped_at ? new Date(b.skipped_at).getTime() : 0;
      if ((aSkip > 0) !== (bSkip > 0)) return aSkip > 0 ? 1 : -1;
      if (b.match_score !== a.match_score) return b.match_score - a.match_score;
      return (b.community_rating || 0) - (a.community_rating || 0);
    });

  // Apply MMR diversity to unskipped top picks so alternatives aren't repetitive clones
  const unskipped = eligibleRaw.filter((a) => !a.skipped_at);
  const skipped = eligibleRaw.filter((a) => Boolean(a.skipped_at));
  const diversifiedUnskipped = diversifyRecommendations(unskipped, hybridCtx, { lambda: 0.8, limit: 15 });
  const eligible = [...diversifiedUnskipped, ...skipped];

  let focusedEligible = eligible;
  let rankedQueue = [...queueAll.filter((a) => !a.hidden_by_dub_rule)].sort((a, b) => {
    if (b.match_score !== a.match_score) return b.match_score - a.match_score;
    return (b.community_rating || 0) - (a.community_rating || 0);
  });

  if (activeGenre !== 'all') {
    focusedEligible = eligible.filter((a) => a.genre_key === activeGenre);
    rankedQueue = rankedQueue.filter((a) => a.genre_key === activeGenre);
  }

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
    activeGenre,
    dealbreakers,
    tonightsPick: focusedEligible[0] || null,
    alternatives: focusedEligible.slice(1, 9),
    rankedQueue,
    hiddenNoDub,
    tierBoard,
    tierSummary: {
      counts: model.tierCounts,
      idealDimsByGenre: model.idealDimsByGenre,
      dropReasonCounts: model.dropReasonCounts,
      signalSummary: model.signalSummary,
    },
    counts: {
      eligibleQueue: rankedQueue.length,
      hiddenNoDub: hiddenNoDub.length,
      watching: rankedQueue.filter((a) => a.watch_status === 'watching').length,
      totalAnchored: model.anchored.length,
      totalLibrary: scoredAll.length,
    },
    scoredAll,
    signalContext,
    hybridCtx,
  };
}

/**
 * Lightweight tier-board builder for /api/tiers, /api/tiers/move, and /api/tiers/reorder.
 * Skips embedding loads, hybrid semantic scoring, and MMR diversity so tier drags return in milliseconds.
 */
export async function buildTierBoardFast(allAnime, dealbreakers, userId = null) {
  const mood = dealbreakers?.active_mood || 'any';
  const signalContext = await getSignalContext(userId);
  const model = buildTierAnchorModel(allAnime, signalContext);
  const scoredAll = allAnime.map((a) => scoreCandidateWithTierAnchors(a, model, dealbreakers, mood, null));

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
    tierBoard,
    tierSummary: {
      counts: model.tierCounts,
      idealDimsByGenre: model.idealDimsByGenre,
      dropReasonCounts: model.dropReasonCounts,
      signalSummary: model.signalSummary,
    },
  };
}

export async function buildLivePrediction(anime, allAnime, dealbreakers, userId, mood = 'any', precomputed = null) {
  const signalContext = precomputed?.signalContext || (await getSignalContext(userId));
  const hybridCtx = precomputed?.hybridCtx || (userId ? await buildHybridRecommendationContext(userId, allAnime) : null);
  const model = precomputed?.model || buildTierAnchorModel(allAnime, signalContext);
  const scored = precomputed?.scored || scoreCandidateWithTierAnchors(anime, model, dealbreakers, mood, hybridCtx);
  const episodes = precomputed?.episodes || (await getEpisodeProgress(anime.id));
  const stats = computeEpisodeStats(episodes);
  const priorScore = clamp(1 + scored.match_score / 11.1, 1, 10);
  const forecast = forecastRatings(anime, stats, priorScore, 3);

  const sampleConf = stats.confidence || 0;
  const episodeImpliedScore =
    stats.rated_count > 0 ? clamp((stats.recent_avg ?? stats.avg) + stats.slope, 1, 10) : priorScore;
  const agreement = clamp(1 - Math.abs(episodeImpliedScore - priorScore) / 4, 0, 1);
  const confidence =
    stats.rated_count === 0
      ? scored.recommendation_explanation?.confidence ?? 36
      : Math.round(clamp(0.22 + 0.46 * sampleConf + 0.32 * agreement, 0, 0.98) * 100);
  const isEarly = stats.rated_count <= 3;
  const confidenceLabel =
    stats.rated_count === 0
      ? scored.recommendation_explanation?.confidence_label || 'Taste-model baseline'
      : isEarly
      ? 'Early signal'
      : confidence >= 75
      ? 'Confident'
      : 'Calibrating';

  const blendedMatch = Math.round(clamp(scored.match_score * 0.72 + (forecast[0]?.predicted ?? priorScore) * 10 * 0.28, 10, 99));
  const highWarnCount = scored.warnings.filter((w) => w.severity === 'high' || w.severity === 'critical').length;
  let predictedTier = 'B';
  if (blendedMatch >= 85 && highWarnCount === 0) predictedTier = 'S';
  else if (blendedMatch >= 75 && highWarnCount <= 1) predictedTier = 'A+';
  else if (blendedMatch >= 60) predictedTier = 'A';
  else if (blendedMatch < 44) predictedTier = 'C';

  const topReasons = [];
  if (stats.rated_count > 0) {
    const trendWord = stats.trend === 'rising' ? 'Rising' : stats.trend === 'falling' ? 'Falling' : 'Steady';
    topReasons.push(
      `${trendWord} 1–10 curve (${stats.avg}/10 avg, ${stats.slope >= 0 ? '+' : ''}${stats.slope}/ep across ${stats.rated_count} ep${stats.rated_count === 1 ? '' : 's'})`
    );
  } else {
    topReasons.push(scored.recommendation_explanation?.why_selected || 'Prediction from your S/A+ anchors & local embeddings');
  }
  if (isEarly && stats.rated_count > 0) topReasons.push('Early signal: Ep 1–3 carry reduced weight');

  const signals = signalContext.byAnime?.get(anime.id) || [];
  const activeSignals = signals.filter((s) => !s.dismissed);
  const praise = activeSignals.filter((s) => s.direction === 1).slice(0, 2).map((s) => `+${s.label}`);
  const complaints = activeSignals.filter((s) => s.direction === -1).slice(0, 2).map((s) => `−${s.label}`);
  if (praise.length) topReasons.push(`Notes: ${praise.join(', ')}`);
  if (complaints.length) topReasons.push(`Notes: ${complaints.join(', ')}`);
  if (scored.recommendation_explanation?.potential_conflicts?.length) {
    topReasons.push(`Watch-out: ${scored.recommendation_explanation.potential_conflicts[0]}`);
  }

  return {
    predicted_tier: predictedTier,
    match_score: blendedMatch,
    anchor_match_score: scored.match_score,
    confidence,
    confidence_label: confidenceLabel,
    early_signal: isEarly,
    top_reasons: topReasons.slice(0, 5),
    episode_stats: stats,
    forecast,
    signals,
    active_signals: activeSignals,
    calibration: signalContext.calibration || {},
    text_dealbreakers: model.signalSummary?.textDealbreakers || {},
    fit_bars: scored.fit_bars,
    warnings: scored.warnings,
    why_it_fits: scored.why_it_fits,
    recommendation_explanation: scored.recommendation_explanation || null,
  };
}

export function getDefaultDealbreakers(userId) {
  const base = { user_id: userId, active_mood: 'any' };
  for (const def of DEALBREAKER_DEFS) base[def.key] = def.default;
  return base;
}
