import db, { safeJsonParse } from '../db.js';
import {
  computeDeterministicSemanticVector,
  cosineSimilarity,
  getOrCreateEmbedding,
  buildAnimeMetadataText,
  buildPositiveNotesText,
  buildNegativeNotesText,
} from './embeddings.js';

export const TASTE_AXES = [
  { key: 'genres', label: 'Genres', description: 'Favorite genres and genre blends' },
  { key: 'themes', label: 'Themes', description: 'Recurring motifs, philosophies, and narrative subjects' },
  { key: 'atmosphere', label: 'Atmosphere', description: 'Mood, tone, lighting, and immersion' },
  { key: 'character_dynamics', label: 'Character Dynamics', description: 'Banter, chemistry, ensemble energy, and rivalries' },
  { key: 'relationship_development', label: 'Relationship Development', description: 'Pacing of romantic/interpersonal milestones & post-confession depth' },
  { key: 'pacing', label: 'Pacing', description: 'Episode momentum, arc length, and narrative efficiency' },
  { key: 'emotional_impact', label: 'Emotional Impact', description: 'Catharsis, warmth, tension, and resonance' },
  { key: 'story_structure', label: 'Story Structure', description: 'Serialized arcs vs episodic, twists, and cohesion' },
  { key: 'comedy', label: 'Comedy', description: 'Timing, wit, banter vs slapstick/cringe tolerance' },
  { key: 'drama', label: 'Drama', description: 'Grounded stakes vs melodrama/miscommunication' },
  { key: 'mystery', label: 'Mystery', description: 'Foreshadowing, detective intrigue, and payoff' },
  { key: 'worldbuilding', label: 'Worldbuilding', description: 'Lore depth, magic/sci-fi rules, and setting richness' },
  { key: 'animation', label: 'Animation', description: 'Fluidity, sakuga, direction, and choreography' },
  { key: 'art_style', label: 'Art Style', description: 'Character design, color palette, and visual identity' },
  { key: 'soundtrack', label: 'Soundtrack', description: 'OST presence, OP/ED quality, and voice performances' },
  { key: 'ending_satisfaction', label: 'Ending Satisfaction', description: 'Complete closure vs cliffhangers' },
  { key: 'rewatchability', label: 'Rewatchability', description: 'Comfort value and layered details on revisit' },
  { key: 'dealbreakers', label: 'Personal Dealbreakers', description: 'Hard tropes or execution patterns to avoid' },
];

export function defaultExplicitPreferences() {
  return {
    axes: {
      genres: { loved: [], avoided: [], notes: '' },
      themes: { loved: [], avoided: [], notes: '' },
      atmosphere: { preferred: '', notes: '' },
      character_dynamics: { preferred: '', notes: '' },
      relationship_development: { preferred: '', notes: '' },
      pacing: { preferred: '', notes: '' },
      emotional_impact: { preferred: '', notes: '' },
      story_structure: { preferred: '', notes: '' },
      comedy: { preferred: '', notes: '' },
      drama: { preferred: '', notes: '' },
      mystery: { preferred: '', notes: '' },
      worldbuilding: { preferred: '', notes: '' },
      animation: { preferred: '', notes: '' },
      art_style: { preferred: '', notes: '' },
      soundtrack: { preferred: '', notes: '' },
      ending_satisfaction: { preferred: '', notes: '' },
      rewatchability: { preferred: '', notes: '' },
      dealbreakers: { list: [], notes: '' },
    },
    execution_preferences: {
      prefer_post_confession_development: false,
      avoid_confession_only_stalling: false,
      prefer_complete_adaptations: false,
      prefer_mature_communication: false,
      prefer_serialized_over_episodic: false,
    },
    freeform_taste_statement: '',
  };
}

export async function getUserTasteProfile(userId) {
  const row = await db.get('SELECT * FROM user_taste_profiles WHERE user_id = ?', userId);
  const defaults = defaultExplicitPreferences();
  if (!row) {
    return {
      user_id: userId,
      axes_meta: TASTE_AXES,
      explicit_preferences: defaults,
      computed_profile: {},
      updated_at: null,
    };
  }
  const savedExplicit = safeJsonParse(row.explicit_preferences_json, {});
  return {
    user_id: userId,
    axes_meta: TASTE_AXES,
    explicit_preferences: {
      ...defaults,
      ...savedExplicit,
      axes: { ...defaults.axes, ...(savedExplicit.axes || {}) },
      execution_preferences: {
        ...defaults.execution_preferences,
        ...(savedExplicit.execution_preferences || {}),
      },
    },
    computed_profile: safeJsonParse(row.computed_profile_json, {}),
    updated_at: row.updated_at,
  };
}

export async function saveUserTasteProfile(userId, explicitPatch) {
  const current = await getUserTasteProfile(userId);
  const merged = {
    ...current.explicit_preferences,
    ...explicitPatch,
    axes: {
      ...current.explicit_preferences.axes,
      ...(explicitPatch?.axes || {}),
    },
    execution_preferences: {
      ...current.explicit_preferences.execution_preferences,
      ...(explicitPatch?.execution_preferences || {}),
    },
  };

  await db.run(
    `INSERT INTO user_taste_profiles (user_id, explicit_preferences_json, computed_profile_json, updated_at)
     VALUES (?, ?, ?, datetime('now'))
     ON CONFLICT(user_id) DO UPDATE SET
       explicit_preferences_json = excluded.explicit_preferences_json,
       updated_at = datetime('now')`,
    userId,
    JSON.stringify(merged),
    JSON.stringify(current.computed_profile || {})
  );
  return getUserTasteProfile(userId);
}

/**
 * Extracts nuanced execution traits directly from free-form notes & synopsis text
 * so the recommender understands *how* a genre is executed, not just genre labels.
 */
export const EXECUTION_TRAITS = [
  {
    key: 'post_confession_depth',
    label: 'Post-confession / actual dating progression',
    positivePatterns: [
      /\b(post[- ]?confession|after confession|actually date|early confession|couple life|dating early|established couple|relationship development afterward|meaningful relationship development|watching them date|grow as a couple|married life)\b/i,
    ],
    candidateSignals: [
      /\b(couple|dating|girlfriend|boyfriend|married|fianc[eé]|newlywed|living together|confess(?:es|ion)? early|relationship develops|lovers|cohabitation|post[- ]?confession)\b/i,
    ],
  },
  {
    key: 'confession_only_stall',
    label: 'Will-they-won\'t-they / confession-only stalling',
    positivePatterns: [
      /\b(revolves around (?:eventually )?confessing|without (?:meaningful )?relationship development|never confess|only confess(?:es)? at the end|will[- ]they[- ]won'?t[- ]they|endless teasing|confession stalling|stalled romance|status quo|dense mc|oblivious protagonist|dragged out romance|zero romantic progress)\b/i,
    ],
    candidateSignals: [
      /\b(try to make the other confess|secret crush|too shy to confess|unrequited|misunderstandings keep them apart|will they ever confess|teasing master|dense|oblivious|status quo|episodic teasing|slow burn)\b/i,
    ],
  },
  {
    key: 'healthy_communication',
    label: 'Mature / honest communication',
    positivePatterns: [
      /\b(mature communication|clear communication|talk(?:s|ing)? things out|honest leads|healthy relationship|no dumb misunderstandings|adult leads|emotionally mature)\b/i,
    ],
    candidateSignals: [
      /\b(adult cast|workplace|mature|honest|supportive|communication|office romance|college|slice of life)\b/i,
    ],
  },
  {
    key: 'miscommunication_drama',
    label: 'Contrived miscommunication / melodrama',
    positivePatterns: [
      /\b(miscommunication|contrived drama|forced drama|love triangles?(?: drama)?|annoying misunderstandings|soap opera|melodrama)\b/i,
    ],
    candidateSignals: [
      /\b(love triangle|misunderstanding|melodrama|jealous rival|soap opera|love polygon)\b/i,
    ],
  },
  {
    key: 'found_family_warmth',
    label: 'Found family & strong ensemble bonds',
    positivePatterns: [
      /\b(found family|ensemble cast|great cast|strong bonds|supportive friends|warm group|loyal companions|party chemistry)\b/i,
    ],
    candidateSignals: [
      /\b(party|companions|found family|ensemble|guild|club|friendship|journey together|bonds)\b/i,
    ],
  },
  {
    key: 'bittersweet_catharsis',
    label: 'Deep emotional payoff & catharsis',
    positivePatterns: [
      /\b(emotional impact|made me cry|heartfelt|cathartic|devastating|deeply moving|bittersweet|poignant|grief|healing)\b/i,
    ],
    candidateSignals: [
      /\b(tragedy|grief|healing|coming of age|bittersweet|emotional|loss|memory|mortality|drama)\b/i,
    ],
  },
  {
    key: 'rich_worldbuilding',
    label: 'Rich worldbuilding & lore',
    positivePatterns: [
      /\b(worldbuilding|world[- ]building|deep lore|magic system|political intrigue|immersive world|rich setting)\b/i,
    ],
    candidateSignals: [
      /\b(empire|kingdom|magic system|politics|lore|continent|civilization|ancient|world|fantasy|factions)\b/i,
    ],
  },
  {
    key: 'snappy_zero_filler',
    label: 'Tight pacing & zero filler',
    positivePatterns: [
      /\b(snappy pacing|tight pacing|zero filler|no filler|fast[- ]paced|propulsive|always moving forward|every episode matters)\b/i,
    ],
    candidateSignals: [
      /\b(fast[- ]paced|thriller|suspense|tightly plotted|12 episodes|13 episodes)\b/i,
    ],
  },
  {
    key: 'overpowered_generic_isekai',
    label: 'Generic overpowered isekai tropes',
    positivePatterns: [
      /\b(generic isekai|op mc|overpowered protagonist|cheat skill|cookie[- ]cutter isekai|bland self[- ]insert|power fantasy slop)\b/i,
    ],
    candidateSignals: [
      /\b(reincarnated|another world|cheat skill|overpowered|level up|harem|demon lord|isekai)\b/i,
    ],
  },
  {
    key: 'satisfying_closure',
    label: 'Complete & satisfying ending',
    positivePatterns: [
      /\b(satisfying ending|great ending|complete story|real closure|nailed the ending|earned finale)\b/i,
    ],
    candidateSignals: [
      /\b(original anime|complete|concluding|final season|closure)\b/i,
    ],
  },
];

function extractDislikedAndLikedNoteRecords(allAnime, sessionsByAnime = new Map()) {
  const safeSessions = sessionsByAnime instanceof Map ? sessionsByAnime : new Map();
  const positiveNotes = [];
  const negativeNotes = [];

  for (const a of allAnime) {
    const sessions = safeSessions.get(a.id) || [];
    const posText = buildPositiveNotesText(a, sessions);
    const negText = buildNegativeNotesText(a, sessions);
    const rewatchBoost = 1 + Math.min(0.8, Number(a.rewatch_count || 0) * 0.25);
    const tierW =
      a.tier === 'S'
        ? 1.5
        : a.tier === 'A+'
        ? 1.25
        : a.tier === 'A'
        ? 0.9
        : a.personal_rating && a.personal_rating >= 8
        ? 1.15
        : 0.75;

    if (posText) {
      positiveNotes.push({
        animeId: a.id,
        title: a.title,
        text: posText,
        weight: tierW * rewatchBoost,
        vector: computeDeterministicSemanticVector(posText),
      });
    }
    if (negText) {
      const negTierW =
        a.tier === 'DROPPED' || a.watch_status === 'dropped'
          ? 1.5
          : a.tier === 'C' || (a.personal_rating && a.personal_rating <= 5)
          ? 1.2
          : 1.0;
      negativeNotes.push({
        animeId: a.id,
        title: a.title,
        text: negText,
        weight: negTierW,
        vector: computeDeterministicSemanticVector(negText),
      });
    }
  }

  return { positiveNotes, negativeNotes };
}

/**
 * Detects sentence-level negation or conditional phrasing right before a regex match
 * (e.g. "I don't like slow burn", "not a fan of love triangles", "only if the comedy is subtle").
 */
export function analyzeMatchContext(text, regex) {
  const m = regex.exec(String(text || ''));
  if (!m) return { matched: false, negated: false, conditional: false };
  const idx = m.index;
  // Inspect up to 48 chars before the match within the same clause
  const before = String(text || '').slice(Math.max(0, idx - 48), idx);
  const clause = before.split(/[.!?;,\n]/).pop() || before;
  const negated = /\b(not|no|never|without|don'?t|doesn'?t|didn'?t|hate|dislike|avoid|can'?t stand|sick of|tired of|less|minus|zero)\b/i.test(
    clause
  );
  const conditional = /\b(unless|except|only if|sometimes|occasionally|depends|when done well|rarely)\b/i.test(
    clause
  );
  return { matched: true, negated, conditional };
}

/**
 * Classifies inferred trait strength based on evidence weight and source count.
 */
function classifyPreferenceTier(weight, isDislike, isDealbreaker = false) {
  if (isDislike) {
    if (isDealbreaker || weight >= 2.2) return 'dealbreaker';
    if (weight >= 1.2) return 'strong_dislike';
    return 'mild_dislike';
  }
  if (weight >= 2.0) return 'strong_prefer';
  if (weight >= 1.1) return 'moderate_prefer';
  return 'mild_prefer';
}

/**
 * Loads user-edited & dismissed inferred preferences from DB.
 */
export async function getUserInferredPreferences(userId) {
  const rows = await db.all(
    'SELECT * FROM user_inferred_preferences WHERE user_id = ? ORDER BY dismissed ASC, confidence DESC, id ASC',
    userId
  );
  return rows.map((r) => {
    const polNum = Number(r.polarity || 1);
    return {
      ...r,
      id: Number(r.id),
      polarity_num: polNum,
      polarity: polNum < 0 ? 'negative' : 'positive',
      confidence: Number(r.confidence || 0.65),
      source_count: Number(r.source_count || 1),
      evidence_count: Number(r.source_count || 1),
      edited_by_user: Boolean(r.edited_by_user),
      user_edited: Boolean(r.edited_by_user),
      dismissed: Boolean(r.dismissed),
    };
  });
}

export async function updateUserInferredPreference(userId, prefKey, patch = {}) {
  const existing = await db.get(
    'SELECT * FROM user_inferred_preferences WHERE user_id = ? AND pref_key = ?',
    userId,
    prefKey
  );
  if (!existing) return null;
  const nextStrength = patch.strength || existing.strength;
  let nextPolarity = Number(existing.polarity || 1);
  if (patch.polarity !== undefined) {
    if (patch.polarity === 'negative' || Number(patch.polarity) < 0) nextPolarity = -1;
    else nextPolarity = 1;
  }
  const nextDismissed = patch.dismissed !== undefined ? (patch.dismissed ? 1 : 0) : existing.dismissed;
  const nextLabel = patch.label !== undefined ? String(patch.label).slice(0, 120) : existing.label;
  await db.run(
    `UPDATE user_inferred_preferences
     SET label = ?, strength = ?, polarity = ?, dismissed = ?, edited_by_user = 1, updated_at = datetime('now')
     WHERE id = ? AND user_id = ?`,
    nextLabel,
    nextStrength,
    nextPolarity,
    nextDismissed,
    existing.id,
    userId
  );
  return db.get('SELECT * FROM user_inferred_preferences WHERE id = ?', existing.id);
}

export async function syncInferredPreferencesForUser(userId, noteProfile) {
  const existingRows = await getUserInferredPreferences(userId);
  const existingByKey = new Map(existingRows.map((r) => [r.pref_key, r]));
  const combinedKeys = new Set([
    ...noteProfile.desiredTraits.keys(),
    ...noteProfile.dislikedTraits.keys(),
  ]);

  for (const key of combinedKeys) {
    const prev = existingByKey.get(key);
    if (prev?.edited_by_user || prev?.dismissed) continue; // Never overwrite user edits or re-enable dismissed traits

    const pos = noteProfile.desiredTraits.get(key);
    const neg = noteProfile.dislikedTraits.get(key);
    const posW = pos?.weight || 0;
    const negW = neg?.weight || 0;
    const isDislike = negW > posW;
    const dominant = isDislike ? neg : pos;
    const sources = dominant?.sources || [];
    const contradiction =
      posW > 0.6 && negW > 0.6
        ? `Mixed signals: liked in ${pos.sources.slice(0, 2).join(', ')} but disliked in ${neg.sources.slice(0, 2).join(', ')}`
        : '';
    const strength = classifyPreferenceTier(dominant.weight, isDislike);
    const confidence = Number(
      Math.min(0.98, Math.max(0.4, 0.48 + sources.length * 0.14 - (contradiction ? 0.18 : 0))).toFixed(2)
    );

    await db.run(
      `INSERT INTO user_inferred_preferences (
         user_id, pref_key, label, strength, polarity, confidence, source_count, contradiction_note, edited_by_user, dismissed, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 0, datetime('now'))
       ON CONFLICT(user_id, pref_key) DO UPDATE SET
         label = excluded.label,
         strength = excluded.strength,
         polarity = excluded.polarity,
         confidence = excluded.confidence,
         source_count = excluded.source_count,
         contradiction_note = excluded.contradiction_note,
         updated_at = datetime('now')
       WHERE user_inferred_preferences.edited_by_user = 0 AND user_inferred_preferences.dismissed = 0`,
      userId,
      key,
      dominant.label,
      strength,
      isDislike ? -1 : 1,
      confidence,
      Math.max(1, sources.length),
      contradiction
    );
  }
  return getUserInferredPreferences(userId);
}

/**
 * Analyzes execution-level trait preferences from both explicit taste profile and all written notes,
 * with sentence-level negation/conditional awareness, contradiction detection, and user overrides.
 */
export function buildNuancedNoteProfile(
  allAnime,
  sessionsByAnime = new Map(),
  explicitProfile = null,
  feedbackRows = [],
  userInferredOverrides = []
) {
  const { positiveNotes, negativeNotes } = extractDislikedAndLikedNoteRecords(allAnime, sessionsByAnime);

  // Add explicit freeform statement & axis notes to positive/negative pools
  const exp = explicitProfile?.explicit_preferences || defaultExplicitPreferences();
  const expPosTexts = [
    exp.freeform_taste_statement,
    exp.axes?.relationship_development?.preferred,
    exp.axes?.character_dynamics?.preferred,
    exp.axes?.atmosphere?.preferred,
    exp.axes?.pacing?.preferred,
    exp.axes?.story_structure?.preferred,
    exp.axes?.ending_satisfaction?.preferred,
    ...(exp.axes?.themes?.loved || []),
  ].filter(Boolean);
  if (expPosTexts.length > 0) {
    const combined = expPosTexts.join('. ');
    positiveNotes.push({
      animeId: null,
      title: 'Explicit Taste Profile',
      text: combined,
      weight: 1.4,
      vector: computeDeterministicSemanticVector(combined),
    });
  }

  const expNegTexts = [
    ...(exp.axes?.dealbreakers?.list || []),
    exp.axes?.dealbreakers?.notes,
    ...(exp.axes?.themes?.avoided || []),
    ...(exp.axes?.genres?.avoided || []),
  ].filter(Boolean);
  if (expNegTexts.length > 0) {
    const combined = expNegTexts.join('. ');
    negativeNotes.push({
      animeId: null,
      title: 'Explicit Dealbreakers',
      text: combined,
      weight: 1.5,
      vector: computeDeterministicSemanticVector(combined),
    });
  }

  // Incorporate recommendation feedback notes/context into positive & negative semantic pools
  for (const fb of feedbackRows || []) {
    const ctx = safeJsonParse(fb.context_json, {});
    const fbText = [
      fb.title,
      (ctx.genres || []).join(', '),
      (ctx.tags || []).join(', '),
      ctx.synopsis || '',
      fb.reason_note || '',
    ]
      .filter(Boolean)
      .join('. ');
    if (!fbText) continue;

    if (fb.feedback_type === 'excellent' || fb.feedback_type === 'watched_enjoyed' || fb.feedback_type === 'more_like_this') {
      positiveNotes.push({
        animeId: fb.anime_id || null,
        title: `Liked Rec: ${fb.title}`,
        text: fbText,
        weight: fb.feedback_type === 'watched_enjoyed' ? 1.45 : 1.35,
        vector: computeDeterministicSemanticVector(fbText),
      });
    } else if (
      fb.feedback_type === 'not_my_taste' ||
      fb.feedback_type === 'wrong_reasons' ||
      fb.feedback_type === 'watched_disliked' ||
      fb.feedback_type === 'not_interested' ||
      fb.feedback_type === 'not_relevant' ||
      fb.feedback_type === 'hide'
    ) {
      negativeNotes.push({
        animeId: fb.anime_id || null,
        title: `Rejected Rec: ${fb.title}`,
        text: fbText,
        weight: fb.feedback_type === 'not_my_taste' || fb.feedback_type === 'watched_disliked' ? 1.45 : 1.2,
        vector: computeDeterministicSemanticVector(fbText),
      });
    }
  }

  // Detect execution traits desired vs disliked across positive & negative note pools
  const desiredTraits = new Map();
  const dislikedTraits = new Map();

  if (exp.execution_preferences?.prefer_post_confession_development) {
    desiredTraits.set('post_confession_depth', { label: 'Post-confession / actual dating progression', weight: 1.4, sources: ['Explicit Preference'] });
  }
  if (exp.execution_preferences?.avoid_confession_only_stalling) {
    dislikedTraits.set('confession_only_stall', { label: 'Confession-only stalling', weight: 1.5, sources: ['Explicit Preference'] });
  }
  if (exp.execution_preferences?.prefer_mature_communication) {
    desiredTraits.set('healthy_communication', { label: 'Mature / honest communication', weight: 1.2, sources: ['Explicit Preference'] });
  }

  const NEGATIVE_INTRINSIC_TRAITS = new Set([
    'confession_only_stall',
    'miscommunication_drama',
    'overpowered_generic_isekai',
  ]);

  for (const note of positiveNotes) {
    for (const trait of EXECUTION_TRAITS) {
      for (const rx of trait.positivePatterns) {
        const ctx = analyzeMatchContext(note.text, rx);
        if (!ctx.matched) continue;
        // Conditional phrasing ("sometimes", "unless") halves permanent preference weight so one sentence never dominates
        const factor = ctx.conditional ? 0.45 : 1.0;
        const intrinsicallyNegative = NEGATIVE_INTRINSIC_TRAITS.has(trait.key);
        // Negating a positive trait ("don't like slow burn") flips to disliked; negating a negative trait ("no love triangle") reinforces disliked
        const goesToDisliked = intrinsicallyNegative || ctx.negated;
        const targetMap = goesToDisliked ? dislikedTraits : desiredTraits;
        const curr = targetMap.get(trait.key) || { label: trait.label, weight: 0, sources: [] };
        curr.weight += note.weight * factor;
        if (note.title && !curr.sources.includes(note.title)) curr.sources.push(note.title);
        targetMap.set(trait.key, curr);
        break;
      }
    }
  }

  for (const note of negativeNotes) {
    for (const trait of EXECUTION_TRAITS) {
      for (const rx of trait.positivePatterns) {
        const ctx = analyzeMatchContext(note.text, rx);
        if (!ctx.matched) continue;
        const factor = ctx.conditional ? 0.5 : 1.0;
        // "Wish it didn't lack closure" -> negated positive trait in negative notes means they WANT that trait!
        const negatedPositiveWish = !NEGATIVE_INTRINSIC_TRAITS.has(trait.key) && ctx.negated;
        const targetMap = negatedPositiveWish ? desiredTraits : dislikedTraits;
        const curr = targetMap.get(trait.key) || { label: trait.label, weight: 0, sources: [] };
        curr.weight += note.weight * 1.15 * factor;
        if (note.title && !curr.sources.includes(note.title)) curr.sources.push(note.title);
        targetMap.set(trait.key, curr);
        // Semantic inversion: disliking confession-only stalling implies preferring post-confession depth
        if (trait.key === 'confession_only_stall' && !ctx.negated) {
          const boost = desiredTraits.get('post_confession_depth') || {
            label: 'Post-confession / actual dating progression',
            weight: 0,
            sources: [],
          };
          boost.weight += note.weight * 0.85 * factor;
          if (note.title && !boost.sources.includes(note.title)) boost.sources.push(note.title);
          desiredTraits.set('post_confession_depth', boost);
        }
        break;
      }
    }
  }

  // Detect contradictions where both positive and negative evidence exist for the same trait
  const contradictions = [];
  for (const [key, pos] of desiredTraits.entries()) {
    const neg = dislikedTraits.get(key);
    if (neg && pos.weight >= 0.6 && neg.weight >= 0.6) {
      contradictions.push({
        traitKey: key,
        label: pos.label,
        positiveSources: pos.sources.slice(0, 3),
        negativeSources: neg.sources.slice(0, 3),
        message: `Mixed signals for "${pos.label}" (liked in ${pos.sources.slice(0, 2).join(', ')}; disliked in ${neg.sources.slice(0, 2).join(', ')})`,
      });
    }
  }

  // Apply user-edited or dismissed inferred preference overrides
  for (const ov of userInferredOverrides || []) {
    if (ov.dismissed) {
      desiredTraits.delete(ov.pref_key);
      dislikedTraits.delete(ov.pref_key);
      continue;
    }
    if (ov.edited_by_user) {
      const strengthW =
        ov.strength === 'dealbreaker'
          ? 2.4
          : ov.strength === 'strong' || ov.strength === 'strong_prefer' || ov.strength === 'strong_dislike'
          ? 1.9
          : ov.strength === 'mild' || ov.strength === 'mild_prefer' || ov.strength === 'mild_dislike'
          ? 0.7
          : 1.3;
      desiredTraits.delete(ov.pref_key);
      dislikedTraits.delete(ov.pref_key);
      const isNeg = ov.polarity === 'negative' || Number(ov.polarity_num ?? ov.polarity) < 0 || ov.strength === 'dislike' || ov.strength === 'dealbreaker';
      const target = isNeg ? dislikedTraits : desiredTraits;
      target.set(ov.pref_key, { label: ov.label, weight: strengthW, sources: ['User Edited'] });
    }
  }

  // Build weighted centroid vectors for positive notes & negative notes
  const buildCentroid = (list) => {
    if (!list.length) return null;
    const dim = list[0].vector.length;
    const acc = new Array(dim).fill(0);
    let wSum = 0;
    for (const item of list) {
      const w = item.weight || 1;
      wSum += w;
      for (let i = 0; i < dim; i += 1) acc[i] += item.vector[i] * w;
    }
    if (wSum <= 0) return null;
    let normSq = 0;
    for (let i = 0; i < dim; i += 1) {
      acc[i] /= wSum;
      normSq += acc[i] * acc[i];
    }
    const norm = Math.sqrt(normSq);
    return norm > 1e-9 ? acc.map((v) => v / norm) : null;
  };

  return {
    positiveNotes,
    negativeNotes,
    positiveCentroid: buildCentroid(positiveNotes),
    negativeCentroid: buildCentroid(negativeNotes),
    desiredTraits,
    dislikedTraits,
    contradictions,
    explicitPreferences: exp,
  };
}

/**
 * Rebuilds persistent ONNX/local embeddings for all anime & user notes in a background job.
 */
export async function rebuildUserEmbeddings(userId, allAnime, sessionsByAnime, { reportProgress } = {}) {
  let processed = 0;
  let generated = 0;
  const total = Math.max(1, allAnime.length);

  for (const anime of allAnime) {
    const metaText = buildAnimeMetadataText(anime);
    const metaEmb = await getOrCreateEmbedding({
      entityType: 'anime_meta',
      entityId: anime.anilist_id ? `anilist:${anime.anilist_id}` : `anime:${anime.id}`,
      userId: 0,
      text: metaText,
    });
    if (metaEmb && !metaEmb.fromCache) generated += 1;

    const sessions = sessionsByAnime.get(anime.id) || [];
    const posText = buildPositiveNotesText(anime, sessions);
    if (posText) {
      const posEmb = await getOrCreateEmbedding({
        entityType: 'user_pos_notes',
        entityId: `anime:${anime.id}`,
        userId,
        text: posText,
      });
      if (posEmb && !posEmb.fromCache) generated += 1;
    }

    const negText = buildNegativeNotesText(anime, sessions);
    if (negText) {
      const negEmb = await getOrCreateEmbedding({
        entityType: 'user_neg_notes',
        entityId: `anime:${anime.id}`,
        userId,
        text: negText,
      });
      if (negEmb && !negEmb.fromCache) generated += 1;
    }

    processed += 1;
    if (reportProgress && processed % 5 === 0) {
      await reportProgress(Math.round((processed / total) * 100), `Embedded ${processed}/${total} titles`);
    }
  }

  return { processed, generated };
}

export { cosineSimilarity };
