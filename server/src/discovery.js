import db, {
  getAllAnimeForUser,
  getUserDealbreakers,
  safeJsonParse,
  addSyncLog,
} from './db.js';
import { queryAniList } from './anilist.js';
import { getSignalContext } from './feedback.js';
import { buildTierAnchorModel, scoreCandidateWithTierAnchors } from './tierEngine.js';
import { buildHybridRecommendationContext, diversifyRecommendations } from './ai/recommender.js';
import { sendNotification } from './integrations/notifications.js';

const ANCHOR_RECS_QUERY = `
query ($id: Int) {
  Media(id: $id, type: ANIME) {
    id
    title { english romaji }
    recommendations(page: 1, perPage: 12, sort: [RATING_DESC]) {
      nodes {
        rating
        mediaRecommendation {
          id
          idMal
          type
          format
          status
          seasonYear
          episodes
          averageScore
          genres
          tags { name rank isMediaSpoiler }
          title { english romaji native }
          coverImage { extraLarge large }
          description(asHtml: false)
          characters(perPage: 6, sort: [ROLE, RELEVANCE]) {
            edges {
              voiceActors(language: ENGLISH) { id }
            }
          }
        }
      }
    }
  }
}
`;

export function getIsoWeekKey(date = new Date()) {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((d - yearStart) / 86400000 + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

async function fetchRecsForAniListId(anilistId) {
  try {
    const data = await queryAniList(ANCHOR_RECS_QUERY, { id: Number(anilistId) });
    const nodes = data?.Media?.recommendations?.nodes || [];
    return nodes
      .filter((n) => n?.mediaRecommendation && n.mediaRecommendation.type === 'ANIME')
      .map((n) => ({
        rating: n.rating || 0,
        media: n.mediaRecommendation,
      }));
  } catch {
    return [];
  }
}

export async function refreshWeeklyDiscovery(userId, { force = false } = {}) {
  const weekKey = getIsoWeekKey();
  if (!force) {
    const existing = await db.get(
      'SELECT COUNT(*) as c FROM discovery_candidates WHERE user_id = ? AND week_key = ?',
      userId,
      weekKey
    );
    if (existing && Number(existing.c) > 0) {
      return { skipped: true, weekKey, count: Number(existing.c) };
    }
  }

  const allAnime = await getAllAnimeForUser(userId);
  const dealbreakers = await getUserDealbreakers(userId);
  const [signalContext, hybridCtx] = await Promise.all([
    getSignalContext(userId),
    buildHybridRecommendationContext(userId, allAnime),
  ]);
  const model = buildTierAnchorModel(allAnime, signalContext);

  // Pull anchors from S/A+, high weighted ratings, and rewatched shows
  const anchors = allAnime
    .filter(
      (a) =>
        a.anilist_id &&
        (a.tier === 'S' || a.tier === 'A+' || Number(a.rewatch_count || 0) > 0 || (a.personal_rating && a.personal_rating >= 8.5))
    )
    .sort((a, b) => (b.rewatch_count || 0) - (a.rewatch_count || 0) || (b.personal_rating || 0) - (a.personal_rating || 0))
    .slice(0, 8);

  if (anchors.length === 0) {
    return {
      skipped: false,
      weekKey,
      count: 0,
      message: 'Place anime in S or A+ tier (or rate shows 8.5+) to power weekly discovery.',
    };
  }

  const knownAniListIds = new Set(allAnime.map((a) => a.anilist_id).filter(Boolean));
  const knownTitles = new Set(allAnime.map((a) => String(a.title || '').toLowerCase().trim()));
  const dismissedRows = await db.all(
    'SELECT anilist_id FROM discovery_candidates WHERE user_id = ? AND dismissed = 1',
    userId
  );
  const dismissedIds = new Set(dismissedRows.map((r) => Number(r.anilist_id)));

  // Also suppress titles rejected via recommendation_feedback
  for (const fb of hybridCtx.feedbackRows || []) {
    if (fb.anilist_id && ['not_interested', 'already_watched', 'not_my_taste'].includes(fb.feedback_type)) {
      dismissedIds.add(Number(fb.anilist_id));
    }
  }

  const candidateMap = new Map();

  for (const anchor of anchors) {
    const recs = await fetchRecsForAniListId(anchor.anilist_id);
    for (const { media } of recs) {
      if (!media?.id) continue;
      if (knownAniListIds.has(media.id) || dismissedIds.has(media.id)) continue;
      const title = media.title?.english || media.title?.romaji || media.title?.native || '';
      if (!title || knownTitles.has(title.toLowerCase().trim())) continue;

      const enVaCount = (media.characters?.edges || []).reduce(
        (sum, e) => sum + (e.voiceActors?.length || 0),
        0
      );
      const dubStatus = enVaCount > 0 ? 'available' : 'unknown';
      const dubConfidence = enVaCount >= 3 ? 'CONFIRMED' : enVaCount > 0 ? 'LIKELY' : 'UNKNOWN';

      const synthetic = {
        id: -media.id,
        anilist_id: media.id,
        title,
        format: media.format || 'TV',
        episodes_total: media.episodes || null,
        release_year: media.seasonYear || null,
        genres: media.genres || [],
        tags: (media.tags || []).filter((t) => !t.isMediaSpoiler).slice(0, 14),
        synopsis: media.description || '',
        anilist_score: media.averageScore ? Number((media.averageScore / 10).toFixed(1)) : null,
        dub_status: dubStatus,
        effective_dub_status: dubStatus,
        watch_status: 'wishlist',
      };

      const scored = scoreCandidateWithTierAnchors(synthetic, model, dealbreakers, 'any', hybridCtx);
      if (scored.hidden_by_dub_rule) continue;

      const scoreNum = Number(scored.match_score || 0);
      const prev = candidateMap.get(media.id);
      if (!prev || scoreNum > prev.match_score) {
        candidateMap.set(media.id, {
          ...synthetic,
          anilist_id: media.id,
          title,
          cover_image: media.coverImage?.extraLarge || media.coverImage?.large || null,
          format: media.format || 'TV',
          episodes: media.episodes || null,
          year: media.seasonYear || null,
          genres: media.genres || [],
          match_score: scoreNum,
          source_anchor_title: anchor.title,
          reason:
            scored.recommendation_explanation?.why_selected ||
            scored.why_it_fits ||
            `Recommended from your ${anchor.tier || 'top'} pick ${anchor.title}`,
          dub_confidence: dubConfidence,
        });
      }
    }
  }

  const sorted = [...candidateMap.values()].sort((a, b) => b.match_score - a.match_score);
  const ranked = diversifyRecommendations(sorted, hybridCtx, { lambda: 0.78, limit: 24 }).slice(0, 24);

  await db.transaction(async (tx) => {
    for (const c of ranked) {
      await tx.run(
        `INSERT INTO discovery_candidates (
           user_id, anilist_id, title, cover_image, format, episodes, year, genres,
           match_score, source_anchor_title, reason, dub_confidence, dismissed, week_key
         ) VALUES (
           @user_id, @anilist_id, @title, @cover_image, @format, @episodes, @year, @genres,
           @match_score, @source_anchor_title, @reason, @dub_confidence, 0, @week_key
         )
         ON CONFLICT(user_id, anilist_id) DO UPDATE SET
           match_score = excluded.match_score,
           source_anchor_title = excluded.source_anchor_title,
           reason = excluded.reason,
           dub_confidence = excluded.dub_confidence,
           week_key = excluded.week_key
         WHERE discovery_candidates.dismissed = 0`,
        {
          user_id: userId,
          anilist_id: c.anilist_id,
          title: c.title,
          cover_image: c.cover_image,
          format: c.format,
          episodes: c.episodes,
          year: c.year,
          genres: JSON.stringify(c.genres),
          match_score: c.match_score,
          source_anchor_title: c.source_anchor_title,
          reason: c.reason,
          dub_confidence: c.dub_confidence,
          week_key: weekKey,
        }
      );
    }
  });

  await addSyncLog(
    'discovery',
    'ok',
    `Generated ${ranked.length} hybrid weekly picks for ${weekKey} from ${anchors.length} anchors`
  );

  if (ranked.length > 0 && !force) {
    sendNotification({
      eventType: 'weekly_discovery',
      title: `Moonlit Weekly Picks (${weekKey})`,
      body: `${ranked.length} new shows matched your Taste DNA & notes — top pick: ${ranked[0].title} (${Math.round(ranked[0].match_score)}% match).`,
      imageUrl: ranked[0].cover_image || '',
    }).catch(() => {});
  }

  return { skipped: false, weekKey, count: ranked.length };
}

export async function getDiscoveryCandidates(userId) {
  const rows = await db.all(
    `SELECT * FROM discovery_candidates
     WHERE user_id = ? AND dismissed = 0
     ORDER BY week_key DESC, match_score DESC
     LIMIT 30`,
    userId
  );
  return rows.map((r) => ({
    ...r,
    id: Number(r.id),
    anilist_id: Number(r.anilist_id),
    match_score: Number(r.match_score || 0),
    genres: safeJsonParse(r.genres, []),
    dismissed: Boolean(r.dismissed),
  }));
}
