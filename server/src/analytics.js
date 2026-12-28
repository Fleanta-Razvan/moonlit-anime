import db, { getAllAnimeForUser } from './db.js';

/**
 * Computes comprehensive real-data analytics derived solely from the user's database records.
 * Supports optional date range filtering (`from`, `to` ISO dates or `year`).
 */
export async function computeUserAnalytics(userId, { from = null, to = null, year = null } = {}) {
  const [animeList, watchHistory, watchSessions, ratingHistory, feedbackRows] = await Promise.all([
    getAllAnimeForUser(userId),
    db.all(
      'SELECT * FROM watch_history WHERE user_id = ? ORDER BY last_watched_at ASC',
      userId
    ),
    db.all(
      'SELECT * FROM watch_sessions WHERE user_id = ? ORDER BY started_at ASC',
      userId
    ),
    db.all(
      'SELECT * FROM rating_history WHERE user_id = ? ORDER BY created_at ASC',
      userId
    ),
    db.all(
      'SELECT * FROM recommendation_feedback WHERE user_id = ? ORDER BY created_at ASC',
      userId
    ),
  ]);

  const fromMs = year
    ? Date.parse(`${year}-01-01T00:00:00Z`)
    : from
    ? Date.parse(from)
    : null;
  const toMs = year
    ? Date.parse(`${year}-12-31T23:59:59Z`)
    : to
    ? Date.parse(to)
    : null;

  const inRange = (iso) => {
    if (!fromMs && !toMs) return true;
    if (!iso) return false;
    const ms = Date.parse(iso);
    if (!Number.isFinite(ms)) return false;
    if (fromMs && ms < fromMs) return false;
    if (toMs && ms > toMs) return false;
    return true;
  };

  const scopedAnime = animeList.filter((a) => {
    if (!fromMs && !toMs) return true;
    return inRange(a.date_completed) || inRange(a.date_added) || inRange(a.updated_at);
  });

  // 1. Core Totals & Estimated Watch Time (using real runtime_min, defaulting to 24 min TV / 100 min Movie)
  let episodesWatched = 0;
  let totalMinutes = 0;
  let totalRewatches = 0;
  const statusCounts = { completed: 0, watching: 0, wishlist: 0, on_hold: 0, dropped: 0 };
  const tierCounts = { S: 0, 'A+': 0, A: 0, B: 0, C: 0, DROPPED: 0 };
  const genreStats = new Map();
  const studioStats = new Map();
  const ratingBuckets = new Map();
  const monthlyMap = new Map();
  const yearlyMap = new Map();
  const seasonalMap = new Map();
  const dropReasonCounts = new Map();

  let ratedSum = 0;
  let ratedCount = 0;
  let longestSeries = null;
  let highestRated = null;
  let mostRewatched = null;

  for (const a of scopedAnime) {
    const st = a.watch_status || 'wishlist';
    statusCounts[st] = (statusCounts[st] || 0) + 1;
    if (a.tier && tierCounts[a.tier] !== undefined) tierCounts[a.tier] += 1;

    const eps = Number(a.episodes_watched || 0);
    const rw = Number(a.rewatch_count || 0);
    episodesWatched += eps;
    totalRewatches += rw;

    const minPerEp =
      Number(a.runtime_min) > 0
        ? Number(a.runtime_min)
        : String(a.format || '').toUpperCase() === 'MOVIE'
        ? 100
        : 24;
    const effectiveEps = eps * (1 + rw);
    totalMinutes += effectiveEps * minPerEp;

    if (!longestSeries || eps > longestSeries.episodes) {
      if (eps > 0) longestSeries = { id: a.id, title: a.title, episodes: eps };
    }
    if (!mostRewatched || rw > mostRewatched.rewatches) {
      if (rw > 0) mostRewatched = { id: a.id, title: a.title, rewatches: rw };
    }

    const effRating =
      a.weighted_score !== null && a.weighted_score !== undefined
        ? (Number(a.weighted_score) / Math.max(1, Number(a.weighted_score_scale || 10))) * 10
        : a.personal_rating !== null && a.personal_rating !== undefined
        ? Number(a.personal_rating)
        : null;

    if (effRating !== null && Number.isFinite(effRating) && effRating > 0) {
      ratedSum += effRating;
      ratedCount += 1;
      const bucket = Math.min(10, Math.max(1, Math.round(effRating)));
      ratingBuckets.set(bucket, (ratingBuckets.get(bucket) || 0) + 1);
      if (!highestRated || effRating > highestRated.rating) {
        highestRated = { id: a.id, title: a.title, rating: Number(effRating.toFixed(2)) };
      }
    }

    for (const g of a.genres || []) {
      const rec = genreStats.get(g) || { genre: g, count: 0, completed: 0, ratingSum: 0, ratedCount: 0, episodes: 0 };
      rec.count += 1;
      if (st === 'completed') rec.completed += 1;
      rec.episodes += eps;
      if (effRating !== null) {
        rec.ratingSum += effRating;
        rec.ratedCount += 1;
      }
      genreStats.set(g, rec);
    }

    if (a.studio) {
      const rec = studioStats.get(a.studio) || { studio: a.studio, count: 0, ratingSum: 0, ratedCount: 0 };
      rec.count += 1;
      if (effRating !== null) {
        rec.ratingSum += effRating;
        rec.ratedCount += 1;
      }
      studioStats.set(a.studio, rec);
    }

    if (st === 'dropped') {
      for (const dr of a.drop_reasons || []) {
        dropReasonCounts.set(dr, (dropReasonCounts.get(dr) || 0) + 1);
      }
    }

    // Monthly / Yearly / Seasonal completions
    const dt = a.date_completed || (st === 'completed' ? a.updated_at : null);
    if (dt && st === 'completed') {
      const d = new Date(dt);
      if (!Number.isNaN(d.getTime())) {
        const y = d.getUTCFullYear();
        const m = d.getUTCMonth() + 1;
        const ym = `${y}-${String(m).padStart(2, '0')}`;
        const seasonName = m <= 3 ? 'Winter' : m <= 6 ? 'Spring' : m <= 9 ? 'Summer' : 'Fall';
        const sy = `${seasonName} ${y}`;

        const mRec = monthlyMap.get(ym) || { month: ym, completed: 0, episodes: 0, ratingSum: 0, ratedCount: 0 };
        mRec.completed += 1;
        mRec.episodes += eps;
        if (effRating !== null) {
          mRec.ratingSum += effRating;
          mRec.ratedCount += 1;
        }
        monthlyMap.set(ym, mRec);

        const yRec = yearlyMap.get(y) || { year: y, completed: 0, episodes: 0, ratingSum: 0, ratedCount: 0 };
        yRec.completed += 1;
        yRec.episodes += eps;
        if (effRating !== null) {
          yRec.ratingSum += effRating;
          yRec.ratedCount += 1;
        }
        yearlyMap.set(y, yRec);

        const sRec = seasonalMap.get(sy) || { season: sy, completed: 0, episodes: 0 };
        sRec.completed += 1;
        sRec.episodes += eps;
        seasonalMap.set(sy, sRec);
      }
    }
  }

  // 2. Watch Streaks from real watch_history + date_completed timestamps
  const activeDaySet = new Set();
  for (const h of watchHistory) {
    if (h.last_watched_at && inRange(h.last_watched_at)) {
      activeDaySet.add(String(h.last_watched_at).slice(0, 10));
    }
  }
  for (const a of scopedAnime) {
    if (a.date_completed) activeDaySet.add(String(a.date_completed).slice(0, 10));
  }
  const sortedDays = [...activeDaySet].filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort();
  let longestStreak = 0;
  let currentStreak = 0;
  let prevDayMs = null;
  for (const dayStr of sortedDays) {
    const ms = Date.parse(`${dayStr}T00:00:00Z`);
    if (prevDayMs !== null && ms - prevDayMs === 86400000) {
      currentStreak += 1;
    } else {
      currentStreak = 1;
    }
    if (currentStreak > longestStreak) longestStreak = currentStreak;
    prevDayMs = ms;
  }
  // Check if current streak touches today or yesterday
  const todayStr = new Date().toISOString().slice(0, 10);
  const yesterdayStr = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
  const activeCurrentStreak =
    sortedDays.length > 0 && (sortedDays[sortedDays.length - 1] === todayStr || sortedDays[sortedDays.length - 1] === yesterdayStr)
      ? currentStreak
      : 0;

  // 3. Completion & Drop Rates
  const startedCount = statusCounts.completed + statusCounts.watching + statusCounts.on_hold + statusCounts.dropped;
  const completionRate = startedCount > 0 ? Math.round((statusCounts.completed / startedCount) * 100) : 0;
  const dropRate = startedCount > 0 ? Math.round((statusCounts.dropped / startedCount) * 100) : 0;

  // 4. Average Rating Evolution over Time (monthly)
  const monthlyStats = [...monthlyMap.values()]
    .sort((a, b) => a.month.localeCompare(b.month))
    .map((m) => ({
      month: m.month,
      completed: m.completed,
      episodes: m.episodes,
      avgRating: m.ratedCount > 0 ? Number((m.ratingSum / m.ratedCount).toFixed(2)) : null,
    }));

  const yearlyStats = [...yearlyMap.values()]
    .sort((a, b) => a.year - b.year)
    .map((y) => ({
      year: y.year,
      completed: y.completed,
      episodes: y.episodes,
      avgRating: y.ratedCount > 0 ? Number((y.ratingSum / y.ratedCount).toFixed(2)) : null,
    }));

  // 5. Recommendation Feedback Performance
  const recFeedbackSummary = {
    total: feedbackRows.length,
    excellent: feedbackRows.filter((f) => f.feedback_type === 'excellent').length,
    not_interested: feedbackRows.filter((f) => f.feedback_type === 'not_interested').length,
    not_my_taste: feedbackRows.filter((f) => f.feedback_type === 'not_my_taste').length,
    wrong_reasons: feedbackRows.filter((f) => f.feedback_type === 'wrong_reasons').length,
    already_watched: feedbackRows.filter((f) => f.feedback_type === 'already_watched').length,
  };
  const positiveFeedbackDenom =
    recFeedbackSummary.excellent + recFeedbackSummary.not_my_taste + recFeedbackSummary.wrong_reasons;
  const recommendationHitRate =
    positiveFeedbackDenom > 0 ? Math.round((recFeedbackSummary.excellent / positiveFeedbackDenom) * 100) : null;

  const genresList = [...genreStats.values()]
    .map((g) => ({
      name: g.genre,
      genre: g.genre,
      count: g.count,
      completed: g.completed,
      episodes: g.episodes,
      avgRating: g.ratedCount > 0 ? Number((g.ratingSum / g.ratedCount).toFixed(2)) : null,
    }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 15);

  const studiosList = [...studioStats.values()]
    .map((s) => ({
      name: s.studio,
      studio: s.studio,
      count: s.count,
      avgRating: s.ratedCount > 0 ? Number((s.ratingSum / s.ratedCount).toFixed(2)) : null,
    }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 12);

  const ratingsList = Array.from({ length: 10 }, (_, idx) => ({
    bucket: `${idx + 1}/10`,
    score: idx + 1,
    count: ratingBuckets.get(idx + 1) || 0,
  }));

  const tiersList = Object.entries(tierCounts).map(([tier, count]) => ({ tier, count }));
  const dropReasonsList = [...dropReasonCounts.entries()]
    .map(([reason, count]) => ({ reason, count }))
    .sort((a, b) => b.count - a.count);

  const estHours = Number((totalMinutes / 60).toFixed(1));
  const estDays = Number((totalMinutes / 1440).toFixed(1));
  const avgRating = ratedCount > 0 ? Number((ratedSum / ratedCount).toFixed(2)) : null;
  const rewatchedSeriesCount = scopedAnime.filter((a) => Number(a.rewatch_count || 0) > 0).length;

  return {
    filters: { from, to, year },
    overview: {
      totalAnime: scopedAnime.length,
      totalLibrary: scopedAnime.length,
      completedCount: statusCounts.completed,
      completed: statusCounts.completed,
      watchingCount: statusCounts.watching,
      watching: statusCounts.watching,
      wishlistCount: statusCounts.wishlist,
      wishlist: statusCounts.wishlist,
      onHoldCount: statusCounts.on_hold,
      onHold: statusCounts.on_hold,
      droppedCount: statusCounts.dropped,
      dropped: statusCounts.dropped,
      totalEpisodesWatched: episodesWatched,
      episodesWatched,
      estimatedHours: estHours,
      estimatedWatchHours: estHours,
      estimatedDays: estDays,
      estimatedWatchDays: estDays,
      averageRating: avgRating,
      ratedCount,
      totalRewatches,
      rewatchedSeriesCount,
      rewatchSessionsCount: watchSessions.filter((s) => Number(s.session_number) > 1).length,
      completionRatePct: completionRate,
      completionRate,
      dropRatePct: dropRate,
      dropRate,
      ratingChangesCount: ratingHistory.length,
    },
    streaks: {
      currentStreakDays: activeCurrentStreak,
      longestStreakDays: longestStreak,
      activeDaysTotal: sortedDays.length,
      activeDaysLogged: sortedDays.length,
    },
    personalRecords: {
      longestAnime: longestSeries
        ? { id: longestSeries.id, title: longestSeries.title, episodes: longestSeries.episodes }
        : null,
      highestRated: highestRated
        ? { id: highestRated.id, title: highestRated.title, rating: highestRated.rating }
        : null,
      mostRewatched: mostRewatched
        ? { id: mostRewatched.id, title: mostRewatched.title, rewatches: mostRewatched.rewatches }
        : null,
      mostRecentCompleted: null,
    },
    records: {
      longestSeries,
      highestRated,
      mostRewatched,
    },
    distributions: {
      genres: genresList,
      studios: studiosList,
      ratings: ratingsList,
      tiers: tiersList,
      dropReasons: dropReasonsList,
    },
    trends: {
      monthly: monthlyStats,
      yearly: yearlyStats,
      seasonal: [...seasonalMap.values()].slice(-12),
    },
    tierDistribution: tiersList,
    ratingDistribution: ratingsList,
    genreDistribution: genresList,
    studioDistribution: studiosList,
    dropReasons: dropReasonsList,
    monthlyStats,
    yearlyStats,
    seasonalStats: [...seasonalMap.values()].slice(-12),
    ratingChangesCount: ratingHistory.length,
    recommendationPerformance: {
      ...recFeedbackSummary,
      totalFeedback: recFeedbackSummary.total,
      rejected: recFeedbackSummary.not_interested + recFeedbackSummary.not_my_taste + recFeedbackSummary.wrong_reasons,
      hitRatePct: recommendationHitRate,
      hitRatePercent: recommendationHitRate,
    },
  };
}
