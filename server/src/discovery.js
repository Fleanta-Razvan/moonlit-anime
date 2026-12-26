import db, {
  getAllAnimeForUser,
  getUserDealbreakers,
  safeJsonParse,
  addSyncLog,
} from './db.js';
import { buildTierAnchorModel, scoreCandidateWithTierAnchors } from './tierEngine.js';
import { sendNotification } from './integrations/notifications.js';

const ANILIST_ENDPOINT = 'https://graphql.anilist.co';

const ANCHOR_RECS_QUERY = `
query ($id: Int) {
  Media(id: $id, type: ANIME) {
    id
    title { english romaji }
    recommendations(page: 1, perPage: 10, sort: [RATING_DESC]) {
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
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    const res = await fetch(ANILIST_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ query: ANCHOR_RECS_QUERY, variables: { id: Number(anilistId) } }),
      signal: controller.signal,
    });
    if (!res.ok) return [];
    const json = await res.json();
    const nodes = json?.data?.Media?.recommendations?.nodes || [];
    return nodes
      .filter((n) => n?.mediaRecommendation && n.mediaRecommendation.type === 'ANIME')
      .map((n) => ({
        rating: n.rating || 0,
        media: n.mediaRecommendation,
      }));
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

export async function refreshWeeklyDiscovery(userId, { force = false } = {}) {
  const weekKey = getIsoWeekKey();
  if (!force) {
    const existing = db
      .prepare('SELECT COUNT(*) as c FROM discovery_candidates WHERE user_id = ? AND week_key = ?')
      .get(userId, weekKey);
    if (existing && existing.c > 0) {
      return { skipped: true, weekKey, count: existing.c };
    }
  }

  const allAnime = getAllAnimeForUser(userId);
  const dealbreakers = getUserDealbreakers(userId);
  const model = buildTierAnchorModel(allAnime, userId);

  const anchors = allAnime
    .filter((a) => (a.tier === 'S' || a.tier === 'A+') && a.anilist_id)
    .slice(0, 8);

  if (anchors.length === 0) {
    return { skipped: false, weekKey, count: 0, message: 'Place anime in S or A+ tier to power weekly discovery.' };
  }

  const knownAniListIds = new Set(allAnime.map((a) => a.anilist_id).filter(Boolean));
  const knownTitles = new Set(allAnime.map((a) => String(a.title || '').toLowerCase().trim()));
  const dismissedRows = db
    .prepare('SELECT anilist_id FROM discovery_candidates WHERE user_id = ? AND dismissed = 1')
    .all(userId);
  const dismissedIds = new Set(dismissedRows.map((r) => r.anilist_id));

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

      const scored = scoreCandidateWithTierAnchors(synthetic, model, dealbreakers, 'any');
      if (scored.hidden_by_dub_rule) continue;

      const scoreNum = Number(scored.match_score || 0);
      const prev = candidateMap.get(media.id);
      if (!prev || scoreNum > prev.match_score) {
        candidateMap.set(media.id, {
          anilist_id: media.id,
          title,
          cover_image: media.coverImage?.extraLarge || media.coverImage?.large || null,
          format: media.format || 'TV',
          episodes: media.episodes || null,
          year: media.seasonYear || null,
          genres: media.genres || [],
          match_score: scoreNum,
          source_anchor_title: anchor.title,
          reason: scored.why_it_fits || `Recommended from your ${anchor.tier}-tier pick ${anchor.title}`,
          dub_confidence: dubConfidence,
        });
      }
    }
    // Gentle throttle between AniList calls
    await new Promise((r) => setTimeout(r, 450));
  }

  const ranked = [...candidateMap.values()]
    .sort((a, b) => b.match_score - a.match_score)
    .slice(0, 20);

  const upsert = db.prepare(`
    INSERT INTO discovery_candidates (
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
    WHERE discovery_candidates.dismissed = 0
  `);

  db.transaction(() => {
    for (const c of ranked) {
      upsert.run({
        ...c,
        user_id: userId,
        genres: JSON.stringify(c.genres),
        week_key: weekKey,
      });
    }
  })();

  addSyncLog('discovery', 'ok', `Generated ${ranked.length} weekly picks for ${weekKey} from ${anchors.length} S/A+ anchors`);
  if (ranked.length > 0 && !force) {
    sendNotification({
      eventType: 'weekly_discovery',
      title: `Moonlit Weekly Picks (${weekKey})`,
      body: `${ranked.length} new shows matched your S/A+ Taste DNA — top pick: ${ranked[0].title} (${Math.round(ranked[0].match_score)}% match).`,
      imageUrl: ranked[0].cover_image || '',
    }).catch(() => {});
  }

  return { skipped: false, weekKey, count: ranked.length };
}

export function getDiscoveryCandidates(userId) {
  const rows = db
    .prepare(`
      SELECT * FROM discovery_candidates
      WHERE user_id = ? AND dismissed = 0
      ORDER BY week_key DESC, match_score DESC
      LIMIT 30
    `)
    .all(userId);
  return rows.map((r) => ({
    ...r,
    genres: safeJsonParse(r.genres, []),
    dismissed: Boolean(r.dismissed),
  }));
}
