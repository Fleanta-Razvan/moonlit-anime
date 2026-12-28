import { zipSync, strToU8 } from 'fflate';
import db, { getAllAnimeForUser, getUserDealbreakers, getAllEpisodeRatingsForUser } from './db.js';
import { DROP_REASON_CHIPS, GENRE_PROFILES } from './tasteRubric.js';
import { getRatingTemplatesForUser, getAllSubRatingsForUser } from './ratings/templates.js';
import { getAllWatchSessionsForUser } from './rewatches/sessions.js';
import { getUserTasteProfile, TASTE_AXES } from './ai/tasteProfile.js';
import { getRecommendationFeedbackForUser } from './ai/recommender.js';

const CHIP_MAP = new Map(DROP_REASON_CHIPS.map((c) => [c.id, c.label]));

function escapeCsv(val) {
  const s = val === null || val === undefined ? '' : String(val);
  if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

function toCsv(headers, rows) {
  const lines = [headers.map(escapeCsv).join(',')];
  for (const row of rows) {
    lines.push(row.map(escapeCsv).join(','));
  }
  return lines.join('\n');
}

function appendAnimeNotesMarkdown(lines, a, subRatingsByAnime, sessionsByAnime) {
  const ratingStr =
    a.weighted_score !== null && a.weighted_score !== undefined
      ? ` · Score: ${a.weighted_score}/${a.weighted_score_scale || 10}`
      : a.personal_rating
      ? ` · Score: ${a.personal_rating}/10`
      : '';
  const rewatchStr = Number(a.rewatch_count || 0) > 0 ? ` · Rewatched ${a.rewatch_count}×` : '';
  lines.push(
    `- **${a.title}**${a.release_year ? ` (${a.release_year})` : ''} [${a.watch_status}${a.tier ? ` · Tier ${a.tier}` : ''}${ratingStr}${rewatchStr}]`
  );

  // NEVER omit any note field even if others are present!
  if (a.liked_summary) lines.push(`  - *What I liked:* ${a.liked_summary}`);
  if (a.disliked_summary) lines.push(`  - *What I disliked:* ${a.disliked_summary}`);
  if (a.wish_different) lines.push(`  - *What I wish was different:* ${a.wish_different}`);
  if (a.favorite_characters) lines.push(`  - *Favorite characters:* ${a.favorite_characters}`);
  if (a.favorite_moments) lines.push(`  - *Favorite moments:* ${a.favorite_moments}`);
  if (a.relationship_notes) lines.push(`  - *Relationship dynamics:* ${a.relationship_notes}`);
  if (a.story_notes) lines.push(`  - *Story elements:* ${a.story_notes}`);
  if (a.personal_notes) lines.push(`  - *General notes:* ${a.personal_notes.replace(/\n+/g, ' ')}`);
  if (a.drop_reasons?.length) {
    lines.push(`  - *Drop reasons:* ${a.drop_reasons.map((r) => CHIP_MAP.get(r) || r).join(', ')}`);
  }

  const subs = (subRatingsByAnime?.get(a.id) || []).filter((s) => s.score !== null);
  if (subs.length > 0) {
    lines.push(
      `  - *Sub-ratings:* ${subs.map((s) => `${s.label} ${s.score}/${s.scale_max} (w:${s.weight})`).join(' · ')}`
    );
  }

  const sessions = (sessionsByAnime?.get(a.id) || []).filter((s) => s.notes || s.session_number > 1);
  for (const s of sessions) {
    const label = s.session_number === 1 ? 'First watch' : `Rewatch #${s.session_number - 1}`;
    const notePart = s.notes ? ` — "${s.notes.replace(/\n+/g, ' ')}"` : '';
    const rPart = s.rating !== null ? ` (${s.rating}/10)` : '';
    lines.push(`  - *${label}${rPart}:* ${s.status}${notePart}`);
  }
}

/**
 * Rich, structured AI preference export guaranteed to include ALL written notes,
 * sub-ratings, tier positions, rewatches, explicit taste axes, and dealbreakers.
 */
export function buildTasteMarkdown(user, data, extras = {}) {
  const dateStr = new Date().toISOString().slice(0, 10);
  const { idealDimsByGenre, dropReasonCounts } = data.tierSummary;
  const subRatingsByAnime = extras.subRatingsByAnime || new Map();
  const sessionsByAnime = extras.sessionsByAnime || new Map();
  const tasteProfile = extras.tasteProfile || null;
  const feedbackRows = extras.feedbackRows || [];

  const lines = [
    `# Anime Taste Profile & Written Notes — ${user.display_name}`,
    ``,
    `> Exported from **Moonlit Anime v5.0** on ${dateStr}`,
    `> Anchored shows: **${data.counts.totalAnchored}** · Watchable queue: **${data.counts.eligibleQueue}** · Total library: **${data.counts.totalLibrary}**`,
    ``,
    `---`,
    ``,
    `## 1. Explicit Taste Profile & Personal Dealbreakers`,
    ``,
    `### Active Dealbreaker Rules`,
    `- Hard-hide anime with no English dub: **${data.dealbreakers.hide_no_dub ? 'ON' : 'OFF'}**`,
    `- Penalize slow-burn stalemates: **${data.dealbreakers.penalize_slow_burn ? 'ON' : 'OFF'}**`,
    `- Penalize high cringe / awkward comedy: **${data.dealbreakers.penalize_cringe ? 'ON' : 'OFF'}**`,
    `- Penalize missing romantic milestones / confession stalling: **${data.dealbreakers.penalize_no_milestones ? 'ON' : 'OFF'}**`,
    `- Penalize repetitive episodic loops: **${data.dealbreakers.penalize_episodic_loop ? 'ON' : 'OFF'}**`,
    `- Penalize excessive fanservice / ecchi: **${data.dealbreakers.penalize_fanservice ? 'ON' : 'OFF'}**`,
    `- Penalize harem / love-triangle fatigue: **${data.dealbreakers.penalize_harem ? 'ON' : 'OFF'}**`,
    `- Penalize incomplete / unresolved endings: **${data.dealbreakers.penalize_incomplete ? 'ON' : 'OFF'}**`,
    `- Penalize excessive gore: **${data.dealbreakers.penalize_gore ? 'ON' : 'OFF'}**`,
    `- Penalize distracting CGI: **${data.dealbreakers.penalize_cgi ? 'ON' : 'OFF'}**`,
    `- Penalize filler / dragged arcs: **${data.dealbreakers.penalize_filler ? 'ON' : 'OFF'}**`,
    ``,
  ];

  const exp = tasteProfile?.explicit_preferences;
  if (exp) {
    if (exp.freeform_taste_statement) {
      lines.push(`### Personal Taste Statement`, ``, `> ${exp.freeform_taste_statement}`, ``);
    }
    const execFlags = Object.entries(exp.execution_preferences || {})
      .filter(([, v]) => Boolean(v))
      .map(([k]) => k.replace(/_/g, ' '));
    if (execFlags.length > 0) {
      lines.push(`### Execution Preferences`, ...execFlags.map((f) => `- ${f}`), ``);
    }
    const axisNotes = [];
    for (const axis of TASTE_AXES) {
      const val = exp.axes?.[axis.key];
      if (!val) continue;
      const parts = [];
      if (Array.isArray(val.loved) && val.loved.length) parts.push(`Loved: ${val.loved.join(', ')}`);
      if (Array.isArray(val.avoided) && val.avoided.length) parts.push(`Avoided: ${val.avoided.join(', ')}`);
      if (Array.isArray(val.list) && val.list.length) parts.push(val.list.join(', '));
      if (val.preferred) parts.push(val.preferred);
      if (val.notes) parts.push(val.notes);
      if (parts.length) axisNotes.push(`- **${axis.label}:** ${parts.join(' · ')}`);
    }
    if (axisNotes.length > 0) {
      lines.push(`### Detailed Taste Axes`, ...axisNotes, ``);
    }
  }

  for (const [key, dims] of Object.entries(idealDimsByGenre || {})) {
    const profile = GENRE_PROFILES[key];
    if (!profile) continue;
    lines.push(`### ${profile.label} Target DNA`, ``, `| Dimension | Target (0–10) |`, `| :--- | :---: |`);
    for (const def of profile.dimDefs) {
      const val = Number(dims?.[def.key] ?? (def.inverted ? 2 : 8.2)).toFixed(1);
      lines.push(`| ${def.label}${def.inverted ? ' *(lower is better)*' : ''} | ${val}/10 |`);
    }
    lines.push(``);
  }

  const activeDrops = Object.entries(dropReasonCounts || {}).filter(([, c]) => c > 0);
  if (activeDrops.length > 0) {
    lines.push(`### Learned Drop Triggers`);
    for (const [id, count] of activeDrops) {
      lines.push(`- **${CHIP_MAP.get(id) || id}** (×${count})`);
    }
    lines.push(``);
  }

  lines.push(`---`, ``, `## 2. Tier List Rankings, Sub-Ratings & Full Personal Notes`, ``);

  const tierLabels = [
    ['S', 'S Tier (Peak Favorites)'],
    ['A+', 'A+ Tier'],
    ['A', 'A Tier'],
    ['B', 'B Tier'],
    ['C', 'C Tier'],
    ['DROPPED', 'Dropped (Hard Negative Anchors)'],
  ];

  const includedIds = new Set();
  for (const [key, label] of tierLabels) {
    const items = data.tierBoard[key] || [];
    if (!items.length) continue;
    lines.push(`### ${label} (${items.length})`);
    for (const a of items) {
      includedIds.add(a.id);
      appendAnimeNotesMarkdown(lines, a, subRatingsByAnime, sessionsByAnime);
    }
    lines.push(``);
  }

  // Include ALL remaining watched / watching / wishlist anime that have ratings, sub-ratings, or written notes!
  const unrankedWithContext = (data.scoredAll || []).filter(
    (a) =>
      !includedIds.has(a.id) &&
      (a.watch_status === 'completed' ||
        a.watch_status === 'watching' ||
        a.personal_rating ||
        a.liked_summary ||
        a.disliked_summary ||
        a.wish_different ||
        a.favorite_characters ||
        a.favorite_moments ||
        a.relationship_notes ||
        a.story_notes ||
        a.personal_notes ||
        (subRatingsByAnime.get(a.id) || []).length > 0)
  );
  if (unrankedWithContext.length > 0) {
    lines.push(`### Other Watched / Noted Anime (${unrankedWithContext.length})`);
    for (const a of unrankedWithContext) {
      appendAnimeNotesMarkdown(lines, a, subRatingsByAnime, sessionsByAnime);
    }
    lines.push(``);
  }

  if (feedbackRows.length > 0) {
    lines.push(`---`, ``, `## 3. Recommendation Feedback History`, ``);
    for (const fb of feedbackRows.slice(0, 30)) {
      lines.push(`- **${fb.title}** — \`${fb.feedback_type}\`${fb.reason_note ? `: ${fb.reason_note}` : ''}`);
    }
    lines.push(``);
  }

  lines.push(`---`, ``, `## 4. Episode & Note Signals`, ``);
  const signalContext = data.signalContext || { byAnime: new Map(), calibration: {}, episodesByAnime: new Map() };
  const titleById = new Map((data.scoredAll || []).map((a) => [a.id, a.title]));
  const allSignals = [];
  const allEpisodes = [];
  for (const [animeId, rows] of signalContext.byAnime?.entries() || []) {
    for (const s of rows) {
      allSignals.push({ ...s, title: titleById.get(animeId) || `Anime #${animeId}` });
    }
  }
  for (const [animeId, rows] of signalContext.episodesByAnime?.entries() || []) {
    for (const ep of rows) {
      allEpisodes.push({ ...ep, title: titleById.get(animeId) || `Anime #${animeId}` });
    }
  }

  if (allEpisodes.length > 0) {
    lines.push(`### Per-Episode 1–10 Ratings (${allEpisodes.length})`, ``);
    lines.push(`| Show | Ep | Score |`, `| :--- | :---: | :---: |`);
    for (const ep of allEpisodes) {
      lines.push(`| ${ep.title} | S${ep.season_number}E${ep.episode_number} | ${Number(ep.rating).toFixed(0)}/10 |`);
    }
    lines.push(``);
  }

  if (allSignals.length > 0) {
    lines.push(`### Extracted Note Signals (${allSignals.length})`, ``);
    lines.push(`| Show | Signal | Direction | Field | Status |`, `| :--- | :--- | :---: | :--- | :--- |`);
    for (const s of allSignals) {
      lines.push(
        `| ${s.title} | ${s.label} | ${s.direction === 1 ? '+' : '−'} | ${s.source_field} | ${s.dismissed ? 'dismissed' : 'active'} |`
      );
    }
    lines.push(``);
  }

  lines.push(
    ``,
    `---`,
    `*Prompt hint: Use my explicit taste profile, positive & negative written notes, sub-ratings, and tier anchors above to recommend anime that match my preferred narrative execution and avoid my specific dislikes.*`
  );

  return lines.join('\n');
}

export function buildMlDatasetRecords(allScored, extras = {}) {
  const tierToLabel = { S: 5, 'A+': 4, A: 3, B: 2, C: 1, DROPPED: 0 };
  const subRatingsByAnime = extras.subRatingsByAnime || new Map();
  const sessionsByAnime = extras.sessionsByAnime || new Map();
  return allScored.map((a) => {
    const dimObj = {};
    for (const bar of a.fit_bars || []) dimObj[bar.key] = bar.value;
    return {
      id: a.id,
      anilist_id: a.anilist_id,
      mal_id: a.mal_id,
      anidb_id: a.anidb_id,
      tvdb_id: a.tvdb_id,
      title: a.title,
      genre_key: a.genre_key || 'default',
      genre_profile_label: a.genre_profile_label || 'General',
      release_year: a.release_year,
      format: a.format,
      episodes_watched: a.episodes_watched,
      episodes_total: a.episodes_total,
      dub_status: a.effective_dub_status || a.dub_status,
      genres: a.genres,
      tags: (a.tags || []).map((t) => (typeof t === 'string' ? t : t.name)),
      user_tags: a.user_tags || [],
      community_rating: a.community_rating,
      personal_rating: a.personal_rating,
      weighted_score: a.weighted_score,
      watch_status: a.watch_status,
      tier: a.tier,
      tier_position: a.tier_position ?? 0,
      tier_numeric_target: a.tier ? tierToLabel[a.tier] ?? null : null,
      predicted_tier: a.predicted_tier,
      match_score: a.match_score,
      rewatch_count: a.rewatch_count || 0,
      taste_dimensions: dimObj,
      warnings: (a.warnings || []).map((w) => w.code),
      drop_reasons: a.drop_reasons || [],
      liked_summary: a.liked_summary || '',
      disliked_summary: a.disliked_summary || '',
      wish_different: a.wish_different || '',
      favorite_characters: a.favorite_characters || '',
      favorite_moments: a.favorite_moments || '',
      relationship_notes: a.relationship_notes || '',
      story_notes: a.story_notes || '',
      personal_notes: a.personal_notes || '',
      synopsis: a.synopsis || '',
      sub_ratings: subRatingsByAnime.get(a.id) || [],
      watch_sessions: sessionsByAnime.get(a.id) || [],
      episode_ratings: a.episode_ratings || [],
      note_signals: a.note_signals || [],
    };
  });
}

export function buildPreferencesCsv(records) {
  const headers = [
    'ID',
    'AniList ID',
    'MAL ID',
    'TVDB ID',
    'Title',
    'Tier',
    'Tier Position',
    'Watch Status',
    'Episodes Watched',
    'Episodes Total',
    'Personal Rating',
    'Weighted Score',
    'Rewatches',
    'Predicted Tier',
    'Match %',
    'Dub Status',
    'Year',
    'Genres',
    'Liked Summary',
    'Disliked Summary',
    'Wish Different',
    'Favorite Characters',
    'Favorite Moments',
    'Relationship Notes',
    'Story Notes',
    'General Notes',
    'Drop Reasons',
    'User Tags',
  ];
  const rows = records.map((r) => [
    r.id ?? '',
    r.anilist_id ?? '',
    r.mal_id ?? '',
    r.tvdb_id ?? '',
    r.title,
    r.tier || '',
    r.tier_position ?? '',
    r.watch_status,
    r.episodes_watched ?? 0,
    r.episodes_total ?? '',
    r.personal_rating ?? '',
    r.weighted_score ?? '',
    r.rewatch_count ?? 0,
    r.predicted_tier || '',
    r.match_score ?? '',
    r.dub_status || '',
    r.release_year ?? '',
    (r.genres || []).join('; '),
    r.liked_summary || '',
    r.disliked_summary || '',
    r.wish_different || '',
    r.favorite_characters || '',
    r.favorite_moments || '',
    r.relationship_notes || '',
    r.story_notes || '',
    r.personal_notes || '',
    (r.drop_reasons || []).join('; '),
    (r.user_tags || []).join('; '),
  ]);
  return toCsv(headers, rows);
}

/**
 * Authoritative Versioned Lossless JSON Export (Schema v7.0).
 * Preserves ALL user-owned data (anime, episodes, ratings, templates, tiers, notes,
 * journal entries, rewatch sessions, watch history, custom/smart lists, completion goals,
 * dealbreakers, taste profile, inferred preferences, feedback, note signals, and
 * user-specific canonical/episode mapping overrides) so export -> re-import is 100% lossless.
 *
 * Strictly excludes installation secrets, password hashes, session tokens, API keys, and encryption keys.
 */
export async function buildLosslessExportJson(user) {
  const userId = user.id;
  const [
    anime,
    dealbreakers,
    tasteProfile,
    ratingTemplates,
    subRatingsData,
    watchSessions,
    episodesProgress,
    watchHistory,
    recommendationFeedback,
    noteSignals,
    journalEntries,
    customListsRows,
    customListItemsRows,
    goals,
    inferredPreferences,
    userCanonicalOverrides,
    userEpisodeMappingOverrides,
  ] = await Promise.all([
    getAllAnimeForUser(userId),
    getUserDealbreakers(userId),
    getUserTasteProfile(userId),
    getRatingTemplatesForUser(userId),
    getAllSubRatingsForUser(userId),
    getAllWatchSessionsForUser(userId),
    db.all(
      `SELECT ep.*, a.title AS anime_title FROM episodes_progress ep
       JOIN anime a ON a.id = ep.anime_id
       WHERE a.user_id = ?
       ORDER BY ep.anime_id ASC, ep.season_number ASC, ep.episode_number ASC`,
      userId
    ),
    db.all(
      `SELECT wh.*, a.title AS anime_title FROM watch_history wh
       JOIN anime a ON a.id = wh.anime_id
       WHERE wh.user_id = ?
       ORDER BY wh.anime_id ASC, wh.session_number ASC, wh.season_number ASC, wh.episode_number ASC`,
      userId
    ),
    getRecommendationFeedbackForUser(userId),
    db.all('SELECT * FROM anime_signals WHERE user_id = ? ORDER BY anime_id, id', userId),
    db
      .all(
        `SELECT je.*, a.title AS anime_title FROM journal_entries je
         LEFT JOIN anime a ON a.id = je.anime_id
         WHERE je.user_id = ?
         ORDER BY je.created_at ASC, je.id ASC`,
        userId
      )
      .catch(() => []),
    db.all('SELECT * FROM custom_lists WHERE user_id = ? ORDER BY id ASC', userId).catch(() => []),
    db
      .all(
        `SELECT cli.*, a.title AS anime_title FROM custom_list_items cli
         JOIN custom_lists cl ON cl.id = cli.list_id
         JOIN anime a ON a.id = cli.anime_id
         WHERE cl.user_id = ?
         ORDER BY cli.list_id ASC, cli.position ASC, cli.id ASC`,
        userId
      )
      .catch(() => []),
    db.all('SELECT * FROM user_goals WHERE user_id = ? ORDER BY id ASC', userId).catch(() => []),
    db
      .all('SELECT * FROM user_inferred_preferences WHERE user_id = ? ORDER BY id ASC', userId)
      .catch(() => []),
    db
      .all(
        `SELECT uco.*, a.title AS anime_title FROM user_canonical_overrides uco
         JOIN anime a ON a.id = uco.anime_id
         WHERE uco.user_id = ?
         ORDER BY uco.anime_id ASC`,
        userId
      )
      .catch(() => []),
    db
      .all(
        `SELECT ueo.*, a.title AS anime_title FROM user_episode_mapping_overrides ueo
         JOIN anime a ON a.id = ueo.anime_id
         WHERE ueo.user_id = ?
         ORDER BY ueo.anime_id ASC, ueo.canonical_season ASC, ueo.canonical_episode ASC`,
        userId
      )
      .catch(() => []),
  ]);

  const titleById = new Map(anime.map((a) => [a.id, a.title]));
  const subRatings = [];
  for (const [animeId, list] of subRatingsData.byAnime.entries()) {
    for (const s of list) {
      subRatings.push({
        anime_id: animeId,
        anime_title: titleById.get(animeId) || '',
        ...s,
      });
    }
  }

  const listItemsByListId = new Map();
  for (const item of customListItemsRows) {
    const lid = Number(item.list_id);
    if (!listItemsByListId.has(lid)) listItemsByListId.set(lid, []);
    listItemsByListId.get(lid).push({
      anime_id: Number(item.anime_id),
      anime_title: item.anime_title || titleById.get(Number(item.anime_id)) || '',
      position: Number(item.position || 0),
      note: item.note || '',
      added_at: item.added_at || null,
    });
  }

  const customLists = customListsRows.map((l) => ({
    id: Number(l.id),
    name: l.name,
    description: l.description || '',
    icon: l.icon || 'bookmark',
    color: l.color || 'violet',
    is_smart: Boolean(l.is_smart),
    smart_rules_json: l.smart_rules_json || '{}',
    sort_order: Number(l.sort_order || 0),
    items: listItemsByListId.get(Number(l.id)) || [],
  }));

  return {
    schemaVersion: '7.0',
    format: 'moonlit-anime-lossless',
    portableOnly: true,
    excludesSecrets: true,
    exportedAt: new Date().toISOString(),
    user: {
      username: user.username,
      display_name: user.display_name,
      bio: user.bio || '',
      profile_theme: user.profile_theme || 'midnight',
      accent_color: user.accent_color || 'violet',
      language: user.language || 'en',
      timezone: user.timezone || 'UTC',
      display_prefs: user.display_prefs || {},
      privacy_prefs: user.privacy_prefs || {},
      notification_prefs: user.notification_prefs || {},
    },
    dealbreakers,
    tasteProfile: {
      explicit_preferences: tasteProfile.explicit_preferences,
    },
    inferredPreferences,
    ratingTemplates,
    anime,
    subRatings,
    watchSessions: watchSessions.map((s) => ({ ...s, anime_title: titleById.get(s.anime_id) || '' })),
    episodesProgress,
    watchHistory,
    journalEntries,
    customLists,
    goals,
    recommendationFeedback,
    noteSignals: noteSignals.map((ns) => ({ ...ns, anime_title: titleById.get(Number(ns.anime_id)) || '' })),
    userCanonicalOverrides,
    userEpisodeMappingOverrides,
  };
}

/**
 * Generates a multi-table CSV ZIP archive containing separate documented CSV files
 * for relational completeness.
 */
export function buildLosslessCsvZip(losslessPayload) {
  const animeCsv = toCsv(
    [
      'id', 'anilist_id', 'mal_id', 'anidb_id', 'tvdb_id', 'tmdb_id', 'imdb_id',
      'title', 'format', 'watch_status', 'tier', 'tier_position',
      'episodes_watched', 'episodes_total', 'rewatch_count',
      'personal_rating', 'weighted_score', 'weighted_score_scale',
      'release_year', 'genres', 'user_tags',
      'liked_summary', 'disliked_summary', 'wish_different',
      'favorite_characters', 'favorite_moments', 'relationship_notes', 'story_notes', 'personal_notes',
      'drop_reasons', 'date_added', 'date_completed',
    ],
    (losslessPayload.anime || []).map((a) => [
      a.id, a.anilist_id ?? '', a.mal_id ?? '', a.anidb_id ?? '', a.tvdb_id ?? '', a.tmdb_id ?? '', a.imdb_id ?? '',
      a.title, a.format, a.watch_status, a.tier || '', a.tier_position ?? 0,
      a.episodes_watched, a.episodes_total ?? '', a.rewatch_count ?? 0,
      a.personal_rating ?? '', a.weighted_score ?? '', a.weighted_score_scale ?? 10,
      a.release_year ?? '', (a.genres || []).join('; '), (a.user_tags || []).join('; '),
      a.liked_summary || '', a.disliked_summary || '', a.wish_different || '',
      a.favorite_characters || '', a.favorite_moments || '', a.relationship_notes || '', a.story_notes || '', a.personal_notes || '',
      (a.drop_reasons || []).join('; '), a.date_added || '', a.date_completed || '',
    ])
  );

  const sessionsCsv = toCsv(
    ['anime_id', 'anime_title', 'session_number', 'status', 'started_at', 'completed_at', 'rating', 'episodes_watched', 'notes', 'source'],
    (losslessPayload.watchSessions || []).map((s) => [
      s.anime_id, s.anime_title || '', s.session_number, s.status, s.started_at || '', s.completed_at || '',
      s.rating ?? '', s.episodes_watched ?? 0, s.notes || '', s.source || '',
    ])
  );

  const subRatingsCsv = toCsv(
    ['anime_id', 'anime_title', 'template_name', 'criterion_key', 'criterion_label', 'weight', 'scale_max', 'score', 'score_10', 'note'],
    (losslessPayload.subRatings || []).map((s) => [
      s.anime_id, s.anime_title || '', s.template_name || '', s.key || '', s.label || '',
      s.weight ?? '', s.scale_max ?? 10, s.score ?? '', s.score10 ?? '', s.note || '',
    ])
  );

  const templatesRows = [];
  for (const t of losslessPayload.ratingTemplates || []) {
    for (const c of t.criteria || []) {
      templatesRows.push([t.id, t.name, t.scale_max, t.scale_step, t.is_default ? 'true' : 'false', c.key, c.label, c.weight, c.sort_order]);
    }
  }
  const templatesCsv = toCsv(
    ['template_id', 'template_name', 'scale_max', 'scale_step', 'is_default', 'criterion_key', 'criterion_label', 'weight', 'sort_order'],
    templatesRows
  );

  const episodesCsv = toCsv(
    ['anime_id', 'anime_title', 'season_number', 'episode_number', 'episode_title', 'watched', 'watched_at', 'rating', 'rated_at'],
    (losslessPayload.episodesProgress || []).map((e) => [
      e.anime_id, e.anime_title || '', e.season_number, e.episode_number, e.episode_title || '',
      e.watched ? '1' : '0', e.watched_at || '', e.rating ?? '', e.rated_at || '',
    ])
  );

  const feedbackCsv = toCsv(
    ['anime_id', 'anilist_id', 'title', 'feedback_type', 'reason_note', 'created_at'],
    (losslessPayload.recommendationFeedback || []).map((f) => [
      f.anime_id ?? '', f.anilist_id ?? '', f.title || '', f.feedback_type, f.reason_note || '', f.created_at || '',
    ])
  );

  const journalCsv = toCsv(
    ['anime_id', 'anime_title', 'episode_number', 'entry_type', 'title', 'body', 'mood_tag', 'has_spoiler', 'favorite_scene', 'favorite_character', 'watched_date', 'created_at'],
    (losslessPayload.journalEntries || []).map((j) => [
      j.anime_id ?? '', j.anime_title || '', j.episode_number ?? '', j.entry_type || 'reflection',
      j.title || '', j.body || '', j.mood_tag || '', j.has_spoiler ? '1' : '0',
      j.favorite_scene || '', j.favorite_character || '', j.watched_date || '', j.created_at || '',
    ])
  );

  const customListsRows = [];
  for (const l of losslessPayload.customLists || []) {
    if (!l.items?.length) {
      customListsRows.push([l.name, l.description || '', l.is_smart ? '1' : '0', l.smart_rules_json || '{}', '', '', '', '']);
    } else {
      for (const it of l.items) {
        customListsRows.push([l.name, l.description || '', l.is_smart ? '1' : '0', l.smart_rules_json || '{}', it.anime_id ?? '', it.anime_title || '', it.position ?? 0, it.note || '']);
      }
    }
  }
  const customListsCsv = toCsv(
    ['list_name', 'description', 'is_smart', 'smart_rules_json', 'anime_id', 'anime_title', 'position', 'note'],
    customListsRows
  );

  const goalsCsv = toCsv(
    ['title', 'goal_type', 'target_value', 'year', 'season', 'deadline', 'completed_at', 'created_at'],
    (losslessPayload.goals || []).map((g) => [
      g.title || '', g.goal_type || '', g.target_value ?? 0, g.year ?? '', g.season || '', g.deadline || '', g.completed_at || '', g.created_at || '',
    ])
  );

  const readmeTxt = [
    'Moonlit Anime v7.0 — Multi-Table CSV Export',
    `Exported: ${losslessPayload.exportedAt}`,
    `User: ${losslessPayload.user?.username || ''}`,
    '',
    'Files included:',
    '- anime.csv: Full anime library with external IDs, tiers, ratings, and all written notes.',
    '- watch_sessions.csv: First watches and subsequent rewatch sessions.',
    '- sub_ratings.csv: Individual weighted criterion ratings per anime.',
    '- rating_templates.csv: Custom rating templates and criterion weights.',
    '- episodes_progress.csv: Per-episode watch status and 1-10 ratings.',
    '- journal_entries.csv: Personal journal reflections and episode-linked notes.',
    '- custom_lists.csv: Custom lists, smart lists, and list items.',
    '- goals.csv: Completion goals.',
    '- recommendation_feedback.csv: User feedback on recommendations.',
    '',
    'Note: For 100% lossless round-trip restoration, use the Moonlit Lossless JSON (v7.0) export.',
    'Security: Passwords, sessions, API keys, and encryption keys are NEVER included in user backups.',
  ].join('\n');

  const zipped = zipSync({
    'README.txt': strToU8(readmeTxt),
    'anime.csv': strToU8(animeCsv),
    'watch_sessions.csv': strToU8(sessionsCsv),
    'sub_ratings.csv': strToU8(subRatingsCsv),
    'rating_templates.csv': strToU8(templatesCsv),
    'episodes_progress.csv': strToU8(episodesCsv),
    'journal_entries.csv': strToU8(journalCsv),
    'custom_lists.csv': strToU8(customListsCsv),
    'goals.csv': strToU8(goalsCsv),
    'recommendation_feedback.csv': strToU8(feedbackCsv),
  });
  return Buffer.from(zipped);
}
