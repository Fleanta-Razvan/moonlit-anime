import db, { getAllAnimeForUser } from './db.js';

const ANALYTICS_CACHE = new Map();
const ANALYTICS_CACHE_TTL_MS = 15_000;

export function invalidateAnalyticsCache(userId = null) {
  if (userId === null || userId === undefined) {
    ANALYTICS_CACHE.clear();
    return;
  }
  const prefix = `${userId}:`;
  for (const key of ANALYTICS_CACHE.keys()) {
    if (key.startsWith(prefix)) ANALYTICS_CACHE.delete(key);
  }
}

function resolveDateRange({ preset = 'all', from = null, to = null, year = null } = {}) {
  const now = new Date();
  const y = now.getUTCFullYear();
  const m = now.getUTCMonth(); // 0-based
  const p = String(preset || 'all').toLowerCase();

  if (year) {
    return {
      preset: 'year',
      label: String(year),
      fromMs: Date.parse(`${year}-01-01T00:00:00Z`),
      toMs: Date.parse(`${year}-12-31T23:59:59Z`),
    };
  }
  if (p === 'this_year') {
    return {
      preset: p,
      label: `This Year (${y})`,
      fromMs: Date.UTC(y, 0, 1, 0, 0, 0),
      toMs: Date.UTC(y, 11, 31, 23, 59, 59),
    };
  }
  if (p === 'last_year') {
    return {
      preset: p,
      label: `Last Year (${y - 1})`,
      fromMs: Date.UTC(y - 1, 0, 1, 0, 0, 0),
      toMs: Date.UTC(y - 1, 11, 31, 23, 59, 59),
    };
  }
  if (p === 'this_month') {
    return {
      preset: p,
      label: 'This Month',
      fromMs: Date.UTC(y, m, 1, 0, 0, 0),
      toMs: Date.UTC(y, m + 1, 0, 23, 59, 59),
    };
  }
  if (p === 'last_month') {
    return {
      preset: p,
      label: 'Last Month',
      fromMs: Date.UTC(y, m - 1, 1, 0, 0, 0),
      toMs: Date.UTC(y, m, 0, 23, 59, 59),
    };
  }
  if (from || to) {
    return {
      preset: 'custom',
      label: `${from || 'Start'} to ${to || 'Present'}`,
      fromMs: from ? Date.parse(from) : null,
      toMs: to ? Date.parse(`${String(to).slice(0, 10)}T23:59:59Z`) : null,
    };
  }
  return { preset: 'all', label: 'All Time', fromMs: null, toMs: null };
}

function toLocalDayKey(isoOrMs, tzOffsetMin = 0) {
  const ms = typeof isoOrMs === 'number' ? isoOrMs : Date.parse(isoOrMs);
  if (!Number.isFinite(ms)) return null;
  const shifted = new Date(ms - Number(tzOffsetMin || 0) * 60_000);
  return shifted.toISOString().slice(0, 10);
}

/**
 * Computes comprehensive real-data analytics derived solely from the user's database records.
 * Supports time presets (`all`, `this_year`, `last_year`, `this_month`, `last_month`, `custom`),
 * explicit ISO `from`/`to`, `year`, and optional `tzOffsetMin`.
 */
export async function computeUserAnalytics(
  userId,
  { from = null, to = null, year = null, preset = 'all', tzOffsetMin = 0, bypassCache = false } = {}
) {
  const cacheKey = `${userId}:${preset || 'all'}:${from || ''}:${to || ''}:${year || ''}:${Number(tzOffsetMin || 0)}`;
  if (!bypassCache) {
    const cached = ANALYTICS_CACHE.get(cacheKey);
    if (cached && Date.now() - cached.at < ANALYTICS_CACHE_TTL_MS) {
      return cached.data;
    }
  }

  const [animeList, watchHistory, watchSessions, ratingHistory, feedbackRows, subRatings, journalRows] =
    await Promise.all([
      getAllAnimeForUser(userId),
      db.all('SELECT * FROM watch_history WHERE user_id = ? ORDER BY last_watched_at ASC', userId),
      db.all('SELECT * FROM watch_sessions WHERE user_id = ? ORDER BY session_number ASC, started_at ASC', userId),
      db.all('SELECT * FROM rating_history WHERE user_id = ? ORDER BY created_at ASC', userId),
      db.all('SELECT * FROM recommendation_feedback WHERE user_id = ? ORDER BY created_at ASC', userId),
      db.all(
        `SELECT sr.anime_id, sr.score, rc.label, rt.scale_max
         FROM anime_sub_ratings sr
         JOIN rating_template_criteria rc ON rc.id = sr.criterion_id
         JOIN rating_templates rt ON rt.id = rc.template_id
         WHERE sr.user_id = ? AND sr.score IS NOT NULL`,
        userId
      ),
      db.all(
        'SELECT id, watched_date, created_at FROM journal_entries WHERE user_id = ?',
        userId
      ),
    ]);

  const range = resolveDateRange({ preset, from, to, year });
  const { fromMs, toMs } = range;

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

  // 1. Core Totals & Estimated vs Tracked Watch Time
  let episodesWatched = 0;
  let totalMinutes = 0;
  let totalRewatches = 0;
  let moviesWatched = 0;
  let specialsWatched = 0;
  const statusCounts = { completed: 0, watching: 0, wishlist: 0, on_hold: 0, dropped: 0 };
  const tierCounts = { S: 0, 'A+': 0, A: 0, B: 0, C: 0, DROPPED: 0 };
  const genreStats = new Map();
  const studioStats = new Map();
  const decadeStats = new Map();
  const formatStats = new Map();
  const ratingBuckets = new Map();
  const monthlyMap = new Map();
  const yearlyMap = new Map();
  const seasonalMap = new Map();
  const dropReasonCounts = new Map();

  let ratedSum = 0;
  let ratedCount = 0;
  let communitySum = 0;
  let communityDeltaSum = 0;
  let communityPairedCount = 0;
  let longestSeries = null;
  let highestRated = null;
  let lowestRated = null;
  let mostRewatched = null;
  let mostRecentCompleted = null;

  const animeById = new Map();
  for (const a of animeList) animeById.set(a.id, a);

  for (const a of scopedAnime) {
    const st = a.watch_status || 'wishlist';
    statusCounts[st] = (statusCounts[st] || 0) + 1;
    if (a.tier && tierCounts[a.tier] !== undefined) tierCounts[a.tier] += 1;

    const fmt = String(a.format || 'TV').toUpperCase();
    const eps = Number(a.episodes_watched || 0);
    const rw = Number(a.rewatch_count || 0);
    episodesWatched += eps;
    totalRewatches += rw;
    if (fmt === 'MOVIE' && (st === 'completed' || eps > 0)) moviesWatched += 1;
    if (['OVA', 'ONA', 'SPECIAL'].includes(fmt) && (st === 'completed' || eps > 0)) specialsWatched += 1;

    const minPerEp =
      Number(a.runtime_min) > 0 ? Number(a.runtime_min) : fmt === 'MOVIE' ? 100 : 24;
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

    const commRating =
      a.anilist_score !== null && a.anilist_score !== undefined && Number(a.anilist_score) > 0
        ? Number(a.anilist_score) > 10
          ? Number(a.anilist_score) / 10
          : Number(a.anilist_score)
        : a.mal_score !== null && a.mal_score !== undefined && Number(a.mal_score) > 0
        ? Number(a.mal_score)
        : null;

    if (effRating !== null && Number.isFinite(effRating) && effRating > 0) {
      ratedSum += effRating;
      ratedCount += 1;
      const bucket = Math.min(10, Math.max(1, Math.round(effRating)));
      ratingBuckets.set(bucket, (ratingBuckets.get(bucket) || 0) + 1);
      if (!highestRated || effRating > highestRated.rating) {
        highestRated = { id: a.id, title: a.title, rating: Number(effRating.toFixed(2)) };
      }
      if (!lowestRated || effRating < lowestRated.rating) {
        lowestRated = { id: a.id, title: a.title, rating: Number(effRating.toFixed(2)) };
      }
      if (commRating !== null && Number.isFinite(commRating)) {
        communitySum += commRating;
        communityDeltaSum += effRating - commRating;
        communityPairedCount += 1;
      }
    }

    // Format distribution
    const fRec = formatStats.get(fmt) || { format: fmt, count: 0, completed: 0, ratingSum: 0, ratedCount: 0 };
    fRec.count += 1;
    if (st === 'completed') fRec.completed += 1;
    if (effRating !== null) {
      fRec.ratingSum += effRating;
      fRec.ratedCount += 1;
    }
    formatStats.set(fmt, fRec);

    // Release Decade distribution
    const relYear = Number(a.release_year || 0);
    if (relYear >= 1960 && relYear <= 2040) {
      const decade = `${Math.floor(relYear / 10) * 10}s`;
      const dRec = decadeStats.get(decade) || { decade, count: 0, ratingSum: 0, ratedCount: 0 };
      dRec.count += 1;
      if (effRating !== null) {
        dRec.ratingSum += effRating;
        dRec.ratedCount += 1;
      }
      decadeStats.set(decade, dRec);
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
      const rec = studioStats.get(a.studio) || { studio: a.studio, count: 0, completed: 0, episodes: 0, ratingSum: 0, ratedCount: 0 };
      rec.count += 1;
      if (st === 'completed') rec.completed += 1;
      rec.episodes += eps;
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
      if (!mostRecentCompleted || String(dt) > String(mostRecentCompleted.date)) {
        mostRecentCompleted = { id: a.id, title: a.title, date: String(dt).slice(0, 10) };
      }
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

  // Real tracked playback duration from watch_history (explicitly separated from estimated runtime)
  let trackedPlaybackSeconds = 0;
  let trackedEventCount = 0;
  const activityCountsByDay = new Map();

  for (const h of watchHistory) {
    if (h.last_watched_at && inRange(h.last_watched_at)) {
      const day = toLocalDayKey(h.last_watched_at, tzOffsetMin);
      if (day) activityCountsByDay.set(day, (activityCountsByDay.get(day) || 0) + 1);
      const durSec = Number(h.duration_sec || 0);
      const posSec = Number(h.playback_position_sec || 0);
      const credited = h.completed && durSec > 0 ? durSec : posSec > 0 ? posSec : 0;
      if (credited > 0) {
        trackedPlaybackSeconds += credited;
        trackedEventCount += 1;
      }
    }
  }
  for (const a of scopedAnime) {
    if (a.date_completed) {
      const day = String(a.date_completed).slice(0, 10);
      if (/^\d{4}-\d{2}-\d{2}$/.test(day)) {
        activityCountsByDay.set(day, (activityCountsByDay.get(day) || 0) + 1);
      }
    }
  }
  for (const j of journalRows) {
    const dt = j.watched_date || j.created_at;
    if (dt && inRange(dt)) {
      const day = String(dt).slice(0, 10);
      if (/^\d{4}-\d{2}-\d{2}$/.test(day)) {
        activityCountsByDay.set(day, (activityCountsByDay.get(day) || 0) + 1);
      }
    }
  }

  // 2. Watch Streaks & 365-day Activity Heatmap
  const sortedDays = [...activityCountsByDay.keys()].filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort();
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
  const todayStr = toLocalDayKey(Date.now(), tzOffsetMin) || new Date().toISOString().slice(0, 10);
  const yesterdayStr = toLocalDayKey(Date.now() - 86400000, tzOffsetMin) || new Date(Date.now() - 86400000).toISOString().slice(0, 10);
  const activeCurrentStreak =
    sortedDays.length > 0 && (sortedDays[sortedDays.length - 1] === todayStr || sortedDays[sortedDays.length - 1] === yesterdayStr)
      ? currentStreak
      : 0;

  // Build 365-day heatmap ending today
  const heatmap = [];
  const todayMidnightMs = Date.parse(`${todayStr}T00:00:00Z`);
  for (let offset = 364; offset >= 0; offset -= 1) {
    const dayStr = new Date(todayMidnightMs - offset * 86400000).toISOString().slice(0, 10);
    const count = activityCountsByDay.get(dayStr) || 0;
    const level = count === 0 ? 0 : count === 1 ? 1 : count <= 3 ? 2 : count <= 5 ? 3 : 4;
    heatmap.push({ date: dayStr, count, level });
  }

  // Average episodes per active day
  const avgEpisodesPerDay =
    sortedDays.length > 0 ? Number((episodesWatched / sortedDays.length).toFixed(2)) : 0;

  // 3. Sub-rating dimensions averages
  const scopedIdSet = new Set(scopedAnime.map((a) => a.id));
  const subDimMap = new Map();
  for (const sr of subRatings) {
    if (!scopedIdSet.has(Number(sr.anime_id))) continue;
    const norm = (Number(sr.score) / Math.max(1, Number(sr.scale_max || 10))) * 10;
    if (!Number.isFinite(norm)) continue;
    const rec = subDimMap.get(sr.label) || { label: sr.label, sum: 0, count: 0 };
    rec.sum += norm;
    rec.count += 1;
    subDimMap.set(sr.label, rec);
  }
  const subRatingDimensions = [...subDimMap.values()]
    .map((d) => ({
      label: d.label,
      avgScore: Number((d.sum / d.count).toFixed(2)),
      sampleSize: d.count,
    }))
    .sort((a, b) => b.avgScore - a.avgScore);

  // 4. Rewatch Rating Shifts (Session 1 vs Latest Rewatch Session)
  const sessionsByAnime = new Map();
  for (const s of watchSessions) {
    const aid = Number(s.anime_id);
    if (!scopedIdSet.has(aid)) continue;
    if (!sessionsByAnime.has(aid)) sessionsByAnime.set(aid, []);
    sessionsByAnime.get(aid).push(s);
  }
  const rewatchRatingShifts = [];
  for (const [aid, sessions] of sessionsByAnime.entries()) {
    if (sessions.length < 2) continue;
    const rated = sessions.filter((s) => s.rating !== null && s.rating !== undefined);
    if (rated.length < 2) continue;
    const first = Number(rated[0].rating);
    const latest = Number(rated[rated.length - 1].rating);
    const anime = animeById.get(aid);
    rewatchRatingShifts.push({
      animeId: aid,
      title: anime?.title || `Anime #${aid}`,
      firstRating: Number(first.toFixed(2)),
      latestRating: Number(latest.toFixed(2)),
      delta: Number((latest - first).toFixed(2)),
      sessionsCount: sessions.length,
    });
  }
  rewatchRatingShifts.sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta));

  // 5. Completion & Drop Rates
  const startedCount = statusCounts.completed + statusCounts.watching + statusCounts.on_hold + statusCounts.dropped;
  const completionRate = startedCount > 0 ? Math.round((statusCounts.completed / startedCount) * 100) : 0;
  const dropRate = startedCount > 0 ? Math.round((statusCounts.dropped / startedCount) * 100) : 0;

  // 6. Average Rating Evolution over Time (monthly / yearly)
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

  // 7. Recommendation Feedback Performance
  const positiveTypes = new Set(['excellent', 'interested', 'watched_enjoyed', 'more_like_this']);
  const negativeTypes = new Set(['not_interested', 'not_my_taste', 'wrong_reasons', 'watched_disliked', 'not_relevant']);
  const recFeedbackSummary = {
    total: feedbackRows.length,
    excellent: feedbackRows.filter((f) => positiveTypes.has(f.feedback_type)).length,
    not_interested: feedbackRows.filter((f) => f.feedback_type === 'not_interested').length,
    not_my_taste: feedbackRows.filter((f) => f.feedback_type === 'not_my_taste' || f.feedback_type === 'watched_disliked').length,
    wrong_reasons: feedbackRows.filter((f) => f.feedback_type === 'wrong_reasons' || f.feedback_type === 'not_relevant').length,
    already_watched: feedbackRows.filter((f) => f.feedback_type === 'already_watched').length,
  };
  const positiveFeedbackDenom =
    recFeedbackSummary.excellent +
    feedbackRows.filter((f) => negativeTypes.has(f.feedback_type)).length;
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
      completed: s.completed,
      episodes: s.episodes,
      avgRating: s.ratedCount > 0 ? Number((s.ratingSum / s.ratedCount).toFixed(2)) : null,
    }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 12);

  const decadesList = [...decadeStats.values()]
    .map((d) => ({
      decade: d.decade,
      count: d.count,
      avgRating: d.ratedCount > 0 ? Number((d.ratingSum / d.ratedCount).toFixed(2)) : null,
    }))
    .sort((a, b) => a.decade.localeCompare(b.decade));

  const formatsList = [...formatStats.values()]
    .map((f) => ({
      format: f.format,
      count: f.count,
      completed: f.completed,
      avgRating: f.ratedCount > 0 ? Number((f.ratingSum / f.ratedCount).toFixed(2)) : null,
    }))
    .sort((a, b) => b.count - a.count);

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
  const trackedMinutes = Math.round(trackedPlaybackSeconds / 60);
  const trackedHours = Number((trackedPlaybackSeconds / 3600).toFixed(1));
  const avgRating = ratedCount > 0 ? Number((ratedSum / ratedCount).toFixed(2)) : null;
  const communityRatingAvg =
    communityPairedCount > 0 ? Number((communitySum / communityPairedCount).toFixed(2)) : null;
  const personalVsCommunityDelta =
    communityPairedCount > 0 ? Number((communityDeltaSum / communityPairedCount).toFixed(2)) : null;
  const rewatchedSeriesCount = scopedAnime.filter((a) => Number(a.rewatch_count || 0) > 0).length;

  // 8. Strictly Evidence-Based Observations (NEVER emitted when sampleSize < 3)
  const observations = [];
  const periodLabel = range.label;
  const topRatedGenre = [...genreStats.values()]
    .filter((g) => g.ratedCount >= 3)
    .sort((a, b) => b.ratingSum / b.ratedCount - a.ratingSum / a.ratedCount)[0];
  if (topRatedGenre) {
    const gAvg = (topRatedGenre.ratingSum / topRatedGenre.ratedCount).toFixed(2);
    observations.push({
      id: 'top-rated-genre',
      category: 'genre',
      period: periodLabel,
      sampleSize: topRatedGenre.ratedCount,
      text: `${topRatedGenre.genre} is your highest-rated genre at ${gAvg}/10 across ${topRatedGenre.ratedCount} rated titles (${periodLabel}).`,
    });
  }
  if (communityPairedCount >= 3 && personalVsCommunityDelta !== null) {
    const dir = personalVsCommunityDelta >= 0 ? 'higher' : 'lower';
    observations.push({
      id: 'community-delta',
      category: 'ratings',
      period: periodLabel,
      sampleSize: communityPairedCount,
      text: `Your ratings average ${Math.abs(personalVsCommunityDelta).toFixed(2)} points ${dir} than community scores across ${communityPairedCount} rated titles (${periodLabel}).`,
    });
  }
  const topStudio = studiosList.find((s) => s.count >= 3 && s.avgRating !== null);
  if (topStudio) {
    observations.push({
      id: 'favorite-studio',
      category: 'studio',
      period: periodLabel,
      sampleSize: topStudio.count,
      text: `You have tracked ${topStudio.count} anime from ${topStudio.studio} with an average score of ${topStudio.avgRating}/10 (${periodLabel}).`,
    });
  }
  if (startedCount >= 3) {
    observations.push({
      id: 'completion-rate',
      category: 'completion',
      period: periodLabel,
      sampleSize: startedCount,
      text: `You completed ${completionRate}% of the ${startedCount} anime you started (${statusCounts.completed} completed, ${statusCounts.dropped} dropped in ${periodLabel}).`,
    });
  }
  if (subRatingDimensions.length > 0 && subRatingDimensions[0].sampleSize >= 3) {
    const topDim = subRatingDimensions[0];
    observations.push({
      id: 'top-sub-rating',
      category: 'sub_ratings',
      period: periodLabel,
      sampleSize: topDim.sampleSize,
      text: `Your highest-scoring sub-rating dimension is ${topDim.label} (${topDim.avgScore}/10 across ${topDim.sampleSize} rated anime).`,
    });
  }

  const result = {
    filters: { from, to, year, preset: range.preset, label: periodLabel },
    watchTime: {
      estimatedMinutes: Math.round(totalMinutes),
      estimatedHours: estHours,
      estimatedDays: estDays,
      trackedPlaybackSeconds: Math.round(trackedPlaybackSeconds),
      trackedPlaybackMinutes: trackedMinutes,
      trackedPlaybackHours: trackedHours,
      trackedEventCount,
    },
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
      avgEpisodesPerDay,
      moviesWatched,
      specialsWatched,
      estimatedHours: estHours,
      estimatedWatchHours: estHours,
      estimatedDays: estDays,
      estimatedWatchDays: estDays,
      trackedPlaybackHours: trackedHours,
      averageRating: avgRating,
      communityRatingAvg,
      personalVsCommunityDelta,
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
    heatmap,
    personalRecords: {
      longestAnime: longestSeries
        ? { id: longestSeries.id, title: longestSeries.title, episodes: longestSeries.episodes }
        : null,
      highestRated: highestRated
        ? { id: highestRated.id, title: highestRated.title, rating: highestRated.rating }
        : null,
      lowestRated: lowestRated
        ? { id: lowestRated.id, title: lowestRated.title, rating: lowestRated.rating }
        : null,
      mostRewatched: mostRewatched
        ? { id: mostRewatched.id, title: mostRewatched.title, rewatches: mostRewatched.rewatches }
        : null,
      mostRecentCompleted,
    },
    records: {
      longestSeries,
      highestRated,
      lowestRated,
      mostRewatched,
    },
    distributions: {
      genres: genresList,
      studios: studiosList,
      ratings: ratingsList,
      tiers: tiersList,
      dropReasons: dropReasonsList,
      decades: decadesList,
      formats: formatsList,
      subRatingDimensions,
    },
    trends: {
      monthly: monthlyStats,
      yearly: yearlyStats,
      seasonal: [...seasonalMap.values()].slice(-12),
    },
    rewatchRatingShifts: rewatchRatingShifts.slice(0, 12),
    franchiseEngagement: studiosList.filter((s) => s.count >= 2).slice(0, 10),
    observations,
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

  ANALYTICS_CACHE.set(cacheKey, { at: Date.now(), data: result });
  return result;
}
