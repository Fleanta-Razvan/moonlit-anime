import db, { getAllAnimeForUser, getUserDealbreakers, safeJsonParse, updateUserDealbreakers } from './db.js';
import { getUserTasteProfile, saveUserTasteProfile } from './ai/tasteProfile.js';
import { buildHybridRecommendationContext, diversifyRecommendations } from './ai/recommender.js';
import { buildTierAnchorModel, scoreCandidateWithTierAnchors } from './tierEngine.js';

/**
 * Curated recognizable calibration & starter-discovery catalog (100% offline-safe, real AniList IDs).
 * Used during Onboarding Step 6 (Rating Calibration) and Step 7 (First Personalized Picks)
 * so new users immediately get genuinely tailored, grounded recommendations even with zero imports.
 */
export const CALIBRATION_ANIME = [
  {
    anilist_id: 154587,
    title: "Frieren: Beyond Journey's End",
    release_year: 2023,
    episodes_total: 28,
    format: 'TV',
    genres: ['Adventure', 'Drama', 'Fantasy'],
    tags: ['Atmospheric', 'Travel', 'Melancholy', 'Character Growth', 'Strong Ending'],
    synopsis: 'An elven mage retraces her legendary party’s ten-year quest to understand humanity, grief, and quiet bonds.',
    community_rating: 9.1,
    poster_url: 'https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx154587-qQTzQnEJJ3oB.jpg',
    vibe: 'Atmospheric Fantasy',
  },
  {
    anilist_id: 124080,
    title: 'Horimiya',
    release_year: 2021,
    episodes_total: 13,
    format: 'TV',
    genres: ['Comedy', 'Romance', 'Slice of Life'],
    tags: ['Post-Confession Romance', 'Character Chemistry', 'Wholesome', 'School'],
    synopsis: 'Two classmates discover each other’s hidden sides and develop an honest, warm post-confession relationship.',
    community_rating: 8.2,
    poster_url: 'https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx124080-3i22mRVPBS0T.jpg',
    vibe: 'Honest Romance',
  },
  {
    anilist_id: 16498,
    title: 'Attack on Titan',
    release_year: 2013,
    episodes_total: 25,
    format: 'TV',
    genres: ['Action', 'Drama', 'Fantasy', 'Mystery'],
    tags: ['Dark', 'High Stakes', 'Plot Twists', 'Survival'],
    synopsis: 'Humanity fights for survival behind towering walls against man-eating Titans while uncovering a brutal conspiracy.',
    community_rating: 8.5,
    poster_url: 'https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx16498-buvcRTBx4NSm.jpg',
    vibe: 'High-Stakes Action Mystery',
  },
  {
    anilist_id: 130003,
    title: 'Bocchi the Rock!',
    release_year: 2022,
    episodes_total: 12,
    format: 'TV',
    genres: ['Comedy', 'Music', 'Slice of Life'],
    tags: ['Found Family', 'Social Anxiety', 'Expressive Animation', 'Feel-Good'],
    synopsis: 'An intensely shy guitarist joins an indie rock band and finds confidence through live-house friendships.',
    community_rating: 8.7,
    poster_url: 'https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx130003-HTDmeL4RGeJ4.png',
    vibe: 'Feel-Good Comedy',
  },
  {
    anilist_id: 9253,
    title: 'Steins;Gate',
    release_year: 2011,
    episodes_total: 24,
    format: 'TV',
    genres: ['Drama', 'Psychological', 'Sci-Fi', 'Thriller'],
    tags: ['Time Travel', 'Complex Story', 'Slow Burn', 'Strong Ending'],
    synopsis: 'An eccentric lab accidentally invents time-traveling messages and races to undo catastrophic worldline ripples.',
    community_rating: 8.9,
    poster_url: 'https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx9253-tIUXF2gfU8Sg.jpg',
    vibe: 'Mind-Bending Sci-Fi',
  },
  {
    anilist_id: 101348,
    title: 'Vinland Saga',
    release_year: 2019,
    episodes_total: 24,
    format: 'TV',
    genres: ['Action', 'Adventure', 'Drama'],
    tags: ['Historical', 'Character Development', 'Moral Complexity', 'Mature'],
    synopsis: 'Raised on vengeance in a Viking warband, young Thorfinn confronts the true cost of violence and redemption.',
    community_rating: 8.7,
    poster_url: 'https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx101348-2fhDFPCuMNiz.jpg',
    vibe: 'Character-Driven Drama',
  },
];

export const ONBOARDING_DISCOVERY_POOL = [
  ...CALIBRATION_ANIME,
  {
    anilist_id: 141391,
    title: 'Call of the Night',
    release_year: 2022,
    episodes_total: 13,
    format: 'TV',
    genres: ['Romance', 'Slice of Life', 'Supernatural'],
    tags: ['Atmospheric', 'Nighttime', 'Slow-Burn Romance', 'Character Chemistry', 'Soundtrack'],
    synopsis: 'An insomniac teenager wanders neon-lit Tokyo streets at night and forms an atmospheric bond with a carefree vampire.',
    community_rating: 7.9,
    poster_url: 'https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx141391-M3ZgUKTPENUk.jpg',
  },
  {
    anilist_id: 143653,
    title: 'Insomniacs After School',
    release_year: 2023,
    episodes_total: 13,
    format: 'TV',
    genres: ['Romance', 'Slice of Life'],
    tags: ['Atmospheric', 'Emotional Development', 'Post-Confession Romance', 'Wholesome', 'Coming of Age'],
    synopsis: 'Two sleepless high schoolers turn an abandoned observatory into their quiet refuge, building genuine emotional trust.',
    community_rating: 8.0,
    poster_url: 'https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx143653-uq3motvR9kb4.png',
  },
  {
    anilist_id: 161645,
    title: 'The Apothecary Diaries',
    release_year: 2023,
    episodes_total: 24,
    format: 'TV',
    genres: ['Drama', 'Mystery'],
    tags: ['Historical', 'Detective', 'Witty Banter', 'Character Chemistry', 'Palace Intrigue'],
    synopsis: 'A poison-obsessed apothecary unravels layered mysteries inside the imperial court with sharp wit and deduction.',
    community_rating: 8.8,
    poster_url: 'https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx161645-QLbzHXiYRgV2.jpg',
  },
  {
    anilist_id: 141911,
    title: 'Skip and Loafer',
    release_year: 2023,
    episodes_total: 12,
    format: 'TV',
    genres: ['Comedy', 'Drama', 'Romance', 'Slice of Life'],
    tags: ['Coming of Age', 'Character Development', 'Wholesome', 'Found Family', 'Feel-Good'],
    synopsis: 'An earnest small-town honor student navigates Tokyo high school, bringing warmth and honesty to everyone around her.',
    community_rating: 8.1,
    poster_url: 'https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx141911-o6Jwav7hRPPM.jpg',
  },
  {
    anilist_id: 153518,
    title: 'Delicious in Dungeon',
    release_year: 2024,
    episodes_total: 24,
    format: 'TV',
    genres: ['Adventure', 'Comedy', 'Fantasy'],
    tags: ['Worldbuilding', 'Found Family', 'Cooking', 'Cohesive Ecology', 'Strong Pacing'],
    synopsis: 'To rescue his sister deep inside a living dungeon, an adventurer and his party learn to cook dungeon monsters.',
    community_rating: 8.5,
    poster_url: 'https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx153518-IVXPDY5ph3kO.jpg',
  },
  {
    anilist_id: 131586,
    title: '86 EIGHTY-SIX',
    release_year: 2021,
    episodes_total: 23,
    format: 'TV',
    genres: ['Action', 'Drama', 'Mecha', 'Sci-Fi'],
    tags: ['Emotional Impact', 'Direction', 'Soundtrack', 'Strong Ending', 'Character Chemistry'],
    synopsis: 'A principled handler and the disenfranchised pilots fighting beyond the walls forge an unforgettable bond across war.',
    community_rating: 8.6,
    poster_url: 'https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx131586-JhC0wcBi09EZ.jpg',
  },
  {
    anilist_id: 113415,
    title: 'JUJUTSU KAISEN',
    release_year: 2020,
    episodes_total: 24,
    format: 'TV',
    genres: ['Action', 'Drama', 'Supernatural'],
    tags: ['Fast Pacing', 'Animation', 'Fight Choreography', 'Dark'],
    synopsis: 'A teenager swallows a cursed talisman and joins sorcerers fighting malevolent curses with kinetic choreography.',
    community_rating: 8.5,
    poster_url: 'https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx113415-LHBAeoZDIsnF.jpg',
  },
  {
    anilist_id: 153152,
    title: 'The Dangers in My Heart',
    release_year: 2023,
    episodes_total: 12,
    format: 'TV',
    genres: ['Comedy', 'Romance', 'Slice of Life'],
    tags: ['Relationship Development', 'Emotional Growth', 'Character Chemistry', 'Sweet'],
    synopsis: 'A guarded introvert slowly opens up through sincere everyday moments with an unexpectedly kind classmate.',
    community_rating: 8.3,
    poster_url: 'https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx153152-Xnwmx7wuoIWV.jpg',
  },
  {
    anilist_id: 125367,
    title: 'Kaguya-sama: Love is War',
    release_year: 2019,
    episodes_total: 12,
    format: 'TV',
    genres: ['Comedy', 'Psychological', 'Romance'],
    tags: ['Witty Banter', 'Character Chemistry', 'Strong Ending', 'Comedy'],
    synopsis: 'Two proud student council geniuses wage hilarious mind games to make the other confess first.',
    community_rating: 8.6,
    poster_url: 'https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx125367-1yuq9NFcQuLI.png',
  },
  {
    anilist_id: 21827,
    title: 'Violet Evergarden',
    release_year: 2018,
    episodes_total: 13,
    format: 'TV',
    genres: ['Drama', 'Fantasy', 'Slice of Life'],
    tags: ['Emotional Impact', 'Atmospheric', 'Visual Masterpiece', 'Healing', 'Completed Story'],
    synopsis: 'A former child soldier writes letters for others after war ends, discovering the meaning of love and grief.',
    community_rating: 8.5,
    poster_url: 'https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx21827-ubzq619ZA2E9.png',
  },
  {
    anilist_id: 140960,
    title: 'SPY x FAMILY',
    release_year: 2022,
    episodes_total: 12,
    format: 'TV',
    genres: ['Action', 'Comedy', 'Slice of Life'],
    tags: ['Found Family', 'Feel-Good', 'Wholesome', 'Comedy'],
    synopsis: 'A master spy, an assassin, and a telepathic child form a fake family that becomes genuinely warm and chaotic.',
    community_rating: 8.4,
    poster_url: 'https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx140960-Kb6R5nYQfjmP.jpg',
  },
  {
    anilist_id: 108465,
    title: 'Mushoku Tensei: Jobless Reincarnation',
    release_year: 2021,
    episodes_total: 23,
    format: 'TV',
    genres: ['Adventure', 'Drama', 'Fantasy'],
    tags: ['Worldbuilding', 'Animation', 'Coming of Age', 'Long Journey'],
    synopsis: 'Reborn into a vividly realized fantasy world, a flawed protagonist slowly rebuilds a life through hard-won lessons.',
    community_rating: 8.3,
    poster_url: 'https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx108465-1ANspF1EWyFx.jpg',
  },
];

const LEGACY_BROKEN_POSTERS = new Set([
  'https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx154587-g5z8c2y2z1zP.jpg',
  'https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx124080-h8EPH92OCUcS.jpg',
  'https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx16498-73IhOXpJZiMF.jpg',
  'https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx130003-5kwh9d0m1q0f.jpg',
  'https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx9253-7pdcVzQSkCdT.jpg',
  'https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx101348-QE3w3B5V4eT8.jpg',
]);

const VERIFIED_POSTER_BY_AL_ID = new Map(
  ONBOARDING_DISCOVERY_POOL.filter((item) => item.poster_url).map((item) => [item.anilist_id, item.poster_url])
);

const healedUsers = new Set();

export async function healBrokenOnboardingPosters(userId) {
  if (!userId || healedUsers.has(userId)) return;
  healedUsers.add(userId);
  try {
    const rows = await db.all(
      `SELECT id, anilist_id, poster_url FROM anime WHERE user_id = ? AND anilist_id IS NOT NULL`,
      userId
    );
    for (const r of rows) {
      const verified = VERIFIED_POSTER_BY_AL_ID.get(Number(r.anilist_id));
      if (!verified) continue;
      if (!r.poster_url || LEGACY_BROKEN_POSTERS.has(String(r.poster_url))) {
        await db.run(
          `UPDATE anime SET poster_url = ?, updated_at = datetime('now') WHERE id = ? AND user_id = ?`,
          verified,
          r.id,
          userId
        );
      }
    }
  } catch {
    healedUsers.delete(userId);
  }
}

export const ONBOARDING_PREFERENCE_OPTIONS = {
  genres: [
    'Romance',
    'Comedy',
    'Drama',
    'Mystery',
    'Psychological',
    'Sci-Fi',
    'Fantasy',
    'Slice of Life',
    'Action',
    'Supernatural',
    'Coming of Age',
  ],
  executionTraits: [
    { key: 'relationship_development', label: 'Meaningful Relationship Development' },
    { key: 'character_chemistry', label: 'Strong Character Chemistry' },
    { key: 'tight_pacing', label: 'Tight, Purposeful Pacing' },
    { key: 'atmosphere', label: 'Immersive Atmosphere & Mood' },
    { key: 'emotional_intensity', label: 'Deep Emotional Impact' },
    { key: 'story_complexity', label: 'Layered Story Complexity' },
    { key: 'strong_endings', label: 'Satisfying Complete Endings' },
    { key: 'character_development', label: 'Earned Character Development' },
  ],
  dislikes: [
    { key: 'romance_stalling', label: 'Romance that takes forever to progress', dealbreaker: 'penalize_no_milestones' },
    { key: 'unresolved_endings', label: 'Unresolved / incomplete endings', dealbreaker: 'penalize_incomplete' },
    { key: 'excessive_fanservice', label: 'Excessive fanservice', dealbreaker: 'penalize_fanservice' },
    { key: 'love_triangles', label: 'Dragged-out love triangles', dealbreaker: 'penalize_no_milestones' },
    { key: 'excessive_comedy', label: 'Loud / cringey slapstick comedy', dealbreaker: 'penalize_cringe' },
    { key: 'slow_pacing', label: 'Slow filler pacing', dealbreaker: 'penalize_slow_burn' },
    { key: 'harem_tropes', label: 'Harem tropes', dealbreaker: 'penalize_harem' },
    { key: 'heavy_gore', label: 'Excessive gore', dealbreaker: 'penalize_gore' },
  ],
};

function computeAdaptiveGuidance(allAnime, savedState) {
  const importedCount = allAnime.length;
  const ratedCount = allAnime.filter((a) => a.personal_rating || a.tier).length;
  const skippedSteps = [];
  if (importedCount >= 8) {
    skippedSteps.push('favorites');
  }
  if (ratedCount >= 5) {
    skippedSteps.push('calibration');
  }
  const hasSavedStep = Number.isFinite(Number(savedState?.currentStep)) && Number(savedState.currentStep) > 0;
  return {
    importedCount,
    ratedCount,
    skippedSteps,
    suggestedStartStep: hasSavedStep ? Number(savedState.currentStep) : 1,
    hasEnoughHistoryForInstantPicks: importedCount >= 5 && ratedCount >= 3,
  };
}

export async function getOnboardingState(userId) {
  await healBrokenOnboardingPosters(userId);
  const [userRow, allAnime] = await Promise.all([
    db.get('SELECT onboarding_completed, onboarding_state_json FROM users WHERE id = ?', userId),
    getAllAnimeForUser(userId),
  ]);
  const state = safeJsonParse(userRow?.onboarding_state_json, {});
  // Also auto-heal any saved favorites inside onboarding_state_json that carried legacy dead URLs
  const fixedFavorites = Array.isArray(state.favorites)
    ? state.favorites.map((fav) => {
        const verified = fav?.anilist_id ? VERIFIED_POSTER_BY_AL_ID.get(Number(fav.anilist_id)) : null;
        if (verified && (!fav.poster_url || LEGACY_BROKEN_POSTERS.has(String(fav.poster_url)))) {
          return { ...fav, poster_url: verified };
        }
        return fav;
      })
    : [];
  const adaptive = computeAdaptiveGuidance(allAnime, state);
  return {
    completed: Boolean(userRow?.onboarding_completed),
    state: {
      currentStep: Number(state.currentStep || 1),
      importedSource: state.importedSource || null,
      favorites: fixedFavorites,
      lovedGenres: Array.isArray(state.lovedGenres) ? state.lovedGenres : [],
      executionTraits: Array.isArray(state.executionTraits) ? state.executionTraits : [],
      dislikes: Array.isArray(state.dislikes) ? state.dislikes : [],
      customDislikes: Array.isArray(state.customDislikes) ? state.customDislikes : [],
      avoidedGenres: Array.isArray(state.avoidedGenres) ? state.avoidedGenres : [],
      calibrationRatings: state.calibrationRatings && typeof state.calibrationRatings === 'object' ? state.calibrationRatings : {},
    },
    adaptive,
    options: ONBOARDING_PREFERENCE_OPTIONS,
    calibrationAnime: CALIBRATION_ANIME,
  };
}

export async function saveOnboardingProgress(userId, patch = {}) {
  const current = await getOnboardingState(userId);
  const merged = {
    ...current.state,
    ...(patch || {}),
    updatedAt: new Date().toISOString(),
  };
  await db.run(
    `UPDATE users SET onboarding_state_json = ? WHERE id = ?`,
    JSON.stringify(merged),
    userId
  );
  return getOnboardingState(userId);
}

async function persistOnboardingSignals(userId, state) {
  const existingAnime = await getAllAnimeForUser(userId);
  const existingByAl = new Map(existingAnime.filter((a) => a.anilist_id).map((a) => [Number(a.anilist_id), a]));
  const existingByTitle = new Map(existingAnime.map((a) => [String(a.title || '').toLowerCase(), a]));

  // 1. Add user-selected favorites as Completed S-tier anchors (non-destructive if already in library)
  for (const fav of state.favorites || []) {
    const title = String(fav?.title || '').trim();
    if (!title) continue;
    const alId = fav?.anilist_id ? Number(fav.anilist_id) : null;
    const exists = (alId && existingByAl.get(alId)) || existingByTitle.get(title.toLowerCase());
    if (exists) {
      if (!exists.tier) {
        await db.run(
          `UPDATE anime SET tier = 'S', personal_rating = COALESCE(personal_rating, 9.5), updated_at = datetime('now') WHERE id = ? AND user_id = ?`,
          exists.id,
          userId
        );
      }
      continue;
    }
    await db.run(
      `INSERT INTO anime (
         user_id, anilist_id, title, format, release_year, episodes_total, episodes_watched,
         watch_status, tier, personal_rating, genres, tags, synopsis, poster_url, liked_summary, date_added
       ) VALUES (?, ?, ?, ?, ?, ?, ?, 'completed', 'S', 9.5, ?, ?, ?, ?, ?, datetime('now'))`,
      userId,
      alId,
      title,
      fav.format || 'TV',
      fav.release_year || null,
      fav.episodes_total || 12,
      fav.episodes_total || 12,
      JSON.stringify(Array.isArray(fav.genres) ? fav.genres : []),
      JSON.stringify(Array.isArray(fav.tags) ? fav.tags : []),
      String(fav.synopsis || '').slice(0, 1200),
      fav.poster_url || null,
      'Selected as an all-time favorite during onboarding'
    );
  }

  // 2. Persist calibration ratings (non-destructive)
  const calMap = new Map(CALIBRATION_ANIME.map((c) => [String(c.anilist_id), c]));
  for (const [alKey, rawScore] of Object.entries(state.calibrationRatings || {})) {
    const score = Number(rawScore);
    if (!Number.isFinite(score) || score < 1 || score > 10) continue;
    const meta = calMap.get(String(alKey));
    if (!meta) continue;
    const exists = existingByAl.get(meta.anilist_id) || existingByTitle.get(meta.title.toLowerCase());
    const tier = score >= 9 ? 'S' : score >= 8 ? 'A+' : score >= 7 ? 'A' : score >= 5.5 ? 'B' : 'C';
    if (exists) {
      await db.run(
        `UPDATE anime SET personal_rating = COALESCE(personal_rating, ?), tier = COALESCE(tier, ?), updated_at = datetime('now') WHERE id = ? AND user_id = ?`,
        score,
        tier,
        exists.id,
        userId
      );
    } else {
      await db.run(
        `INSERT INTO anime (
           user_id, anilist_id, title, format, release_year, episodes_total, episodes_watched,
           watch_status, tier, personal_rating, genres, tags, synopsis, poster_url, date_added
         ) VALUES (?, ?, ?, ?, ?, ?, ?, 'completed', ?, ?, ?, ?, ?, ?, datetime('now'))`,
        userId,
        meta.anilist_id,
        meta.title,
        meta.format,
        meta.release_year,
        meta.episodes_total,
        meta.episodes_total,
        tier,
        score,
        JSON.stringify(meta.genres),
        JSON.stringify(meta.tags),
        meta.synopsis,
        meta.poster_url
      );
    }
  }

  // 3. Persist explicit genres, execution traits & custom dislikes into user_taste_profile
  const existingProfile = await getUserTasteProfile(userId);
  const prevExp = existingProfile?.explicit_preferences || {};
  const traitLabels = (state.executionTraits || [])
    .map((k) => ONBOARDING_PREFERENCE_OPTIONS.executionTraits.find((t) => t.key === k)?.label || k)
    .filter(Boolean);
  const dislikeLabels = [
    ...(state.dislikes || []).map((k) => ONBOARDING_PREFERENCE_OPTIONS.dislikes.find((d) => d.key === k)?.label || k),
    ...(state.customDislikes || []),
  ].filter(Boolean);

  await saveUserTasteProfile(userId, {
    explicit_preferences: {
      ...prevExp,
      axes: {
        ...(prevExp.axes || {}),
        genres: {
          loved: [...new Set([...(prevExp.axes?.genres?.loved || []), ...(state.lovedGenres || [])])],
          avoided: [...new Set([...(prevExp.axes?.genres?.avoided || []), ...(state.avoidedGenres || [])])],
        },
      },
      romance_post_confession:
        (state.executionTraits || []).includes('relationship_development') || prevExp.romance_post_confession,
      avoid_confession_stalling:
        (state.dislikes || []).includes('romance_stalling') || prevExp.avoid_confession_stalling,
      prefer_character_chemistry:
        (state.executionTraits || []).includes('character_chemistry') || prevExp.prefer_character_chemistry,
      prefer_completed_stories:
        (state.executionTraits || []).includes('strong_endings') ||
        (state.dislikes || []).includes('unresolved_endings') ||
        prevExp.prefer_completed_stories,
      onboarding_traits: traitLabels,
      onboarding_dislikes: dislikeLabels,
      summary:
        prevExp.summary ||
        (traitLabels.length || dislikeLabels.length
          ? `Enjoys ${traitLabels.join(', ') || (state.lovedGenres || []).join(', ')}. Avoids ${dislikeLabels.join(', ') || 'nothing specific'}.`
          : ''),
    },
  });

  // 4. Sync matching dealbreaker flags
  const dbPatch = {};
  for (const key of state.dislikes || []) {
    const def = ONBOARDING_PREFERENCE_OPTIONS.dislikes.find((d) => d.key === key);
    if (def?.dealbreaker) dbPatch[def.dealbreaker] = true;
  }
  if (Object.keys(dbPatch).length > 0) {
    await updateUserDealbreakers(userId, dbPatch);
  }
}

export async function generateOnboardingRecommendations(userId, opts = {}) {
  const limit = Math.min(12, Math.max(3, Number(opts?.limit || 6)));
  if (opts && typeof opts === 'object' && (opts.favorites || opts.lovedGenres || opts.dislikes || opts.calibrationRatings)) {
    await saveOnboardingProgress(userId, opts);
  }
  const ob = await getOnboardingState(userId);
  await persistOnboardingSignals(userId, ob.state);

  const [allAnime, dealbreakers] = await Promise.all([
    getAllAnimeForUser(userId),
    getUserDealbreakers(userId),
  ]);
  const ownedAl = new Set(allAnime.filter((a) => a.anilist_id).map((a) => Number(a.anilist_id)));
  const ownedTitles = new Set(allAnime.map((a) => String(a.title || '').toLowerCase()));

  const candidates = ONBOARDING_DISCOVERY_POOL.filter(
    (c) => !ownedAl.has(c.anilist_id) && !ownedTitles.has(c.title.toLowerCase())
  ).map((c, idx) => ({
    ...c,
    id: -(idx + 1),
    watch_status: 'wishlist',
    is_enriched: true,
    personal_notes: '',
    liked_summary: '',
    disliked_summary: '',
    drop_reasons: [],
  }));

  if (candidates.length === 0) {
    return { recommendations: [], profileSummary: ob.adaptive };
  }

  const hybridCtx = await buildHybridRecommendationContext(userId, allAnime);
  const anchorModel = buildTierAnchorModel(allAnime);
  const scoredDealbreakers = { ...dealbreakers, hide_no_dub: false };

  let results = candidates.map((c) =>
    scoreCandidateWithTierAnchors(c, anchorModel, scoredDealbreakers, 'any', hybridCtx)
  );

  results = results
    .filter((r) => !r.recommendation_explanation?.hidden)
    .sort((a, b) => Number(b.match_score || 0) - Number(a.match_score || 0));

  const diversified = hybridCtx ? diversifyRecommendations(results, hybridCtx, { limit }) : results.slice(0, limit);
  return {
    recommendations: diversified.slice(0, limit),
    profileSummary: {
      lovedGenres: ob.state.lovedGenres,
      executionTraits: ob.state.executionTraits,
      dislikes: [...(ob.state.dislikes || []), ...(ob.state.customDislikes || [])],
      libraryCount: allAnime.length,
    },
  };
}

export async function completeOnboarding(userId, finalPatch = null) {
  const saved = finalPatch ? await saveOnboardingProgress(userId, finalPatch) : await getOnboardingState(userId);
  await persistOnboardingSignals(userId, saved.state);
  await db.run(`UPDATE users SET onboarding_completed = 1 WHERE id = ?`, userId);
  return getOnboardingState(userId);
}

export async function restartOnboarding(userId) {
  await db.run(
    `UPDATE users SET onboarding_completed = 0, onboarding_state_json = ? WHERE id = ?`,
    JSON.stringify({ currentStep: 1 }),
    userId
  );
  return getOnboardingState(userId);
}
