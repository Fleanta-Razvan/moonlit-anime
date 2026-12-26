/**
 * Genre-aware Anime Taste Rubric & Curated Profiles (v3-genre branch)
 *
 * - Romance keeps the original 6-dimension model (pacing, post-confession, chemistry, atmosphere, payoff, cringe).
 * - Other genres get genre-specific dimension sets, dealbreakers, moods, and scoring cues.
 * - Existing user data is preserved via key-migration helpers (old romance dim/rule keys still work).
 */

export const DROP_REASON_CHIPS = [
  { id: 'slow_pacing', label: 'Slow pacing / dragged out' },
  { id: 'too_cringy', label: 'Too cringy / overthinking' },
  { id: 'no_payoff', label: 'No payoff / weak milestones' },
  { id: 'expressionless', label: 'Expressionless / stiff leads' },
  { id: 'repetitive_loop', label: 'Repetitive episodic loop' },
  { id: 'bad_dub', label: 'No EN dub / weak dub' },
  { id: 'weak_atmosphere', label: 'Bland vibe / weak atmosphere' },
  { id: 'excessive_fanservice', label: 'Too much fanservice / ecchi' },
  { id: 'harem_triangle', label: 'Harem / love-triangle fatigue' },
  { id: 'incomplete_ending', label: 'Incomplete / no real ending' },
  { id: 'too_gory', label: 'Too gory / violent' },
  { id: 'bad_cgi', label: 'Bad / distracting CGI' },
  { id: 'filler_drag', label: 'Filler / dragged arcs' },
  { id: 'tone_mismatch', label: 'Tone mismatch for me' },
];

// Genre-specific dealbreakers. "appliesTo" limits which genres a toggle affects (null = all).
export const DEALBREAKER_DEFS = [
  { key: 'hide_no_dub', label: 'Hard-hide anime with no English dub', description: 'Automatically removes sub-only shows from Discover & main Watchlist.', appliesTo: null, default: true },
  { key: 'penalize_slow_burn', label: 'Penalize slow-burn stalemates', description: 'Romance: heavy penalty when mutual feelings drag 24+ episodes with no progress.', appliesTo: ['romance'], default: true, legacy: true },
  { key: 'penalize_cringe', label: 'Penalize high cringe / awkward comedy', description: 'Flags overthinking, forced gags, or painful secondhand embarrassment.', appliesTo: ['romance', 'comedy', 'slice_of_life'], default: true, legacy: true },
  { key: 'penalize_no_milestones', label: 'Penalize missing payoff / milestones', description: 'Romance: flags ambiguous romance lacking confessions, kisses, or real resolution.', appliesTo: ['romance'], default: true, legacy: true },
  { key: 'penalize_episodic_loop', label: 'Penalize repetitive episodic loops', description: 'Moderate penalty for problem-of-the-week pacing with little progression.', appliesTo: null, default: true, legacy: true },
  { key: 'penalize_fanservice', label: 'Penalize excessive fanservice / ecchi', description: 'Downranks shows driven by fanservice, panty shots, or ecchi gags over story.', appliesTo: null, default: false },
  { key: 'penalize_harem', label: 'Penalize harem / love-triangle fatigue', description: 'Flags indecisive multi-love-interest setups that stall commitment.', appliesTo: ['romance', 'comedy', 'fantasy', 'isekai', 'action'], default: false },
  { key: 'penalize_incomplete', label: 'Penalize incomplete / no-ending stories', description: 'Downranks anime that end on cliffhangers or never adapt the real ending.', appliesTo: null, default: false },
  { key: 'penalize_gore', label: 'Penalize excessive gore / brutality', description: 'Flags extreme violence/gore when you want a lighter watch.', appliesTo: ['action', 'fantasy', 'thriller', 'horror', 'sci_fi'], default: false },
  { key: 'penalize_cgi', label: 'Penalize bad / heavy CGI', description: 'Flags shows where distracting CGI hurts the experience.', appliesTo: null, default: false },
  { key: 'penalize_filler', label: 'Penalize filler / dragged pacing', description: 'Downranks long padding arcs and sluggish progression (general, not romance-stalemate).', appliesTo: ['action', 'fantasy', 'isekai', 'sci_fi', 'sports', 'thriller'], default: false },
];

export const DEFAULT_DEALBREAKER_SETTINGS = Object.fromEntries(
  DEALBREAKER_DEFS.map((d) => [d.key, d.default])
);

// Mood options per genre profile. "any" is always present.
const BASE_MOODS = [{ id: 'any', label: 'Best Overall' }];

export const GENRE_PROFILES = {
  romance: {
    key: 'romance',
    label: 'Romance',
    dimDefs: [
      { key: 'romance_pacing', label: 'Romance Pacing', inverted: false },
      { key: 'post_confession', label: 'Post-Confession', inverted: false },
      { key: 'chemistry', label: 'Chemistry', inverted: false },
      { key: 'atmosphere', label: 'Atmosphere', inverted: false },
      { key: 'emotional_payoff', label: 'Emotional Payoff', inverted: false },
      { key: 'cringe_risk', label: 'Cringe Risk', inverted: true },
    ],
    moods: [
      ...BASE_MOODS,
      { id: 'sweet_fluffy', label: 'Sweet & Post-Confession' },
      { id: 'emotional_deep', label: 'Emotional & Deep' },
      { id: 'atmospheric', label: 'Atmospheric Vibe' },
      { id: 'romcom_banter', label: 'Sharp Banter & Comedy' },
      { id: 'quick_binge', label: 'Quick 1-Cour Binge' },
    ],
  },
  action: {
    key: 'action',
    label: 'Action',
    dimDefs: [
      { key: 'pacing', label: 'Pacing', inverted: false },
      { key: 'hype_payoff', label: 'Hype / Payoff', inverted: false },
      { key: 'character_depth', label: 'Character Depth', inverted: false },
      { key: 'visuals', label: 'Visuals / Animation', inverted: false },
      { key: 'story_engagement', label: 'Story Engagement', inverted: false },
      { key: 'frustration_risk', label: 'Frustration Risk', inverted: true },
    ],
    moods: [
      ...BASE_MOODS,
      { id: 'hype', label: 'Hype & Adrenaline' },
      { id: 'story_heavy', label: 'Story-Heavy' },
      { id: 'dark_gritty', label: 'Dark & Gritty' },
      { id: 'easy_watch', label: 'Easy Watch' },
      { id: 'quick_binge', label: 'Quick 1-Cour Binge' },
    ],
  },
  fantasy: {
    key: 'fantasy',
    label: 'Fantasy / Isekai',
    dimDefs: [
      { key: 'pacing', label: 'Pacing', inverted: false },
      { key: 'worldbuilding', label: 'Worldbuilding', inverted: false },
      { key: 'character_depth', label: 'Character Depth', inverted: false },
      { key: 'atmosphere', label: 'Atmosphere / Visuals', inverted: false },
      { key: 'payoff', label: 'Payoff / Stakes', inverted: false },
      { key: 'frustration_risk', label: 'Frustration Risk', inverted: true },
    ],
    moods: [
      ...BASE_MOODS,
      { id: 'epic_adventure', label: 'Epic Adventure' },
      { id: 'cozy_escape', label: 'Cozy Escape' },
      { id: 'dark_gritty', label: 'Dark & Gritty' },
      { id: 'story_heavy', label: 'Story-Heavy' },
      { id: 'quick_binge', label: 'Quick 1-Cour Binge' },
    ],
  },
  comedy: {
    key: 'comedy',
    label: 'Comedy',
    dimDefs: [
      { key: 'comedy_timing', label: 'Comedy Timing', inverted: false },
      { key: 'charm', label: 'Charm / Chemistry', inverted: false },
      { key: 'story_payoff', label: 'Story / Payoff', inverted: false },
      { key: 'atmosphere', label: 'Vibe / Atmosphere', inverted: false },
      { key: 'freshness', label: 'Freshness', inverted: false },
      { key: 'cringe_risk', label: 'Cringe Risk', inverted: true },
    ],
    moods: [
      ...BASE_MOODS,
      { id: 'feel_good', label: 'Feel-Good & Light' },
      { id: 'romcom_banter', label: 'Sharp Banter' },
      { id: 'chaotic', label: 'Chaotic / Absurd' },
      { id: 'quick_binge', label: 'Quick 1-Cour Binge' },
    ],
  },
  drama: {
    key: 'drama',
    label: 'Drama / Slice of Life',
    dimDefs: [
      { key: 'pacing', label: 'Pacing', inverted: false },
      { key: 'emotional_payoff', label: 'Emotional Payoff', inverted: false },
      { key: 'character_depth', label: 'Character Depth', inverted: false },
      { key: 'atmosphere', label: 'Atmosphere / Vibe', inverted: false },
      { key: 'story_engagement', label: 'Story Engagement', inverted: false },
      { key: 'heaviness', label: 'Heaviness Risk', inverted: true },
    ],
    moods: [
      ...BASE_MOODS,
      { id: 'cozy_comfort', label: 'Cozy & Comforting' },
      { id: 'emotional_deep', label: 'Emotional & Deep' },
      { id: 'atmospheric', label: 'Atmospheric Vibe' },
      { id: 'uplifting', label: 'Uplifting' },
      { id: 'quick_binge', label: 'Quick 1-Cour Binge' },
    ],
  },
  thriller: {
    key: 'thriller',
    label: 'Thriller / Mystery',
    dimDefs: [
      { key: 'pacing', label: 'Pacing', inverted: false },
      { key: 'tension', label: 'Tension / Suspense', inverted: false },
      { key: 'payoff', label: 'Payoff / Resolution', inverted: false },
      { key: 'character_depth', label: 'Character Depth', inverted: false },
      { key: 'atmosphere', label: 'Atmosphere', inverted: false },
      { key: 'confusion_risk', label: 'Confusion Risk', inverted: true },
    ],
    moods: [
      ...BASE_MOODS,
      { id: 'mind_bending', label: 'Mind-Bending' },
      { id: 'dark_gritty', label: 'Dark & Gritty' },
      { id: 'adrenaline', label: 'High Tension' },
      { id: 'quick_binge', label: 'Quick 1-Cour Binge' },
    ],
  },
  sports: {
    key: 'sports',
    label: 'Sports',
    dimDefs: [
      { key: 'pacing', label: 'Pacing', inverted: false },
      { key: 'hype_payoff', label: 'Hype / Payoff', inverted: false },
      { key: 'team_chemistry', label: 'Team / Character Chemistry', inverted: false },
      { key: 'character_depth', label: 'Character Growth', inverted: false },
      { key: 'atmosphere', label: 'Atmosphere / Visuals', inverted: false },
      { key: 'frustration_risk', label: 'Frustration Risk', inverted: true },
    ],
    moods: [
      ...BASE_MOODS,
      { id: 'hype', label: 'Hype & Adrenaline' },
      { id: 'feel_good', label: 'Feel-Good' },
      { id: 'story_heavy', label: 'Character-Driven' },
      { id: 'quick_binge', label: 'Quick 1-Cour Binge' },
    ],
  },
  default: {
    key: 'default',
    label: 'General',
    dimDefs: [
      { key: 'pacing', label: 'Pacing', inverted: false },
      { key: 'story_engagement', label: 'Story Engagement', inverted: false },
      { key: 'character_depth', label: 'Character Depth', inverted: false },
      { key: 'atmosphere', label: 'Atmosphere / Visuals', inverted: false },
      { key: 'payoff', label: 'Payoff / Satisfaction', inverted: false },
      { key: 'frustration_risk', label: 'Frustration Risk', inverted: true },
    ],
    moods: [
      ...BASE_MOODS,
      { id: 'hype', label: 'Hype & Adrenaline' },
      { id: 'emotional_deep', label: 'Emotional & Deep' },
      { id: 'cozy_comfort', label: 'Cozy & Comforting' },
      { id: 'dark_gritty', label: 'Dark & Gritty' },
      { id: 'quick_binge', label: 'Quick 1-Cour Binge' },
    ],
  },
};

// Alias keys used by detector
GENRE_PROFILES.isekai = { ...GENRE_PROFILES.fantasy, key: 'fantasy', label: 'Fantasy / Isekai' };
GENRE_PROFILES.sci_fi = { ...GENRE_PROFILES.action, key: 'action', label: 'Action / Sci-Fi' };

export function getGenreProfile(key) {
  return GENRE_PROFILES[key] || GENRE_PROFILES.default;
}

export function getDimDefsForGenre(key) {
  return getGenreProfile(key).dimDefs;
}

export function getMoodOptionsForGenre(key) {
  return getGenreProfile(key).moods;
}

// Union of all moods for the global UI (deduped, "any" first)
export function getAllMoodOptions() {
  const seen = new Set();
  const out = [];
  for (const p of Object.values(GENRE_PROFILES)) {
    for (const m of p.moods) {
      if (seen.has(m.id)) continue;
      seen.add(m.id);
      out.push(m);
    }
  }
  return out;
}

export const MOOD_OPTIONS = getAllMoodOptions();

function lower(arr) { return (arr || []).map((g) => (typeof g === 'string' ? g : g.name || '').toLowerCase()); }

export function detectGenreKey(anime) {
  const genres = new Set(lower(anime.genres));
  const tags = new Set(lower(anime.tags));
  const has = (s) => genres.has(s) || tags.has(s);
  const isRomance = genres.has('romance') || tags.has('romance');
  const isSports = genres.has('sports') || tags.has('sports');
  const isHorror = genres.has('horror') || tags.has('horror') || tags.has('psychological horror');
  const isThriller = genres.has('thriller') || genres.has('mystery') || genres.has('psychological') || tags.has('detective') || tags.has('crime');
  const isComedy = genres.has('comedy');
  const isAction = genres.has('action');
  const isFantasy = genres.has('fantasy') || genres.has('adventure') || tags.has('isekai') || tags.has('magic');
  const isSciFi = genres.has('sci-fi') || tags.has('space') || tags.has('mecha');
  const isDrama = genres.has('drama') || genres.has('slice of life');

  // Romance stays romance (preserves existing behavior) unless it's clearly not romance-primary
  if (isRomance) return 'romance';
  if (isSports) return 'sports';
  if (isHorror) return 'thriller';
  if (isThriller && !isAction && !isFantasy) return 'thriller';
  if (isComedy && !isAction && !isFantasy && !isDrama) return 'comedy';
  if ((isAction || isSciFi) && !isDrama) return 'action';
  if (isFantasy) return 'fantasy';
  if (isDrama) return 'drama';
  if (isComedy) return 'comedy';
  if (isAction) return 'action';
  if (isThriller) return 'thriller';
  return 'default';
}

// Map old romance-only dim keys into the target genre's dim keys (for legacy stored data)
const LEGACY_DIM_MAP = {
  romance_pacing: { romance: 'romance_pacing', action: 'pacing', fantasy: 'pacing', comedy: 'comedy_timing', drama: 'pacing', thriller: 'pacing', sports: 'pacing', default: 'pacing' },
  post_confession: { romance: 'post_confession', action: 'hype_payoff', fantasy: 'payoff', comedy: 'story_payoff', drama: 'emotional_payoff', thriller: 'payoff', sports: 'hype_payoff', default: 'payoff' },
  chemistry: { romance: 'chemistry', action: 'character_depth', fantasy: 'character_depth', comedy: 'charm', drama: 'character_depth', thriller: 'character_depth', sports: 'team_chemistry', default: 'character_depth' },
  atmosphere: { romance: 'atmosphere', action: 'visuals', fantasy: 'atmosphere', comedy: 'atmosphere', drama: 'atmosphere', thriller: 'atmosphere', sports: 'atmosphere', default: 'atmosphere' },
  emotional_payoff: { romance: 'emotional_payoff', action: 'story_engagement', fantasy: 'worldbuilding', comedy: 'freshness', drama: 'story_engagement', thriller: 'tension', sports: 'character_depth', default: 'story_engagement' },
  cringe_risk: { romance: 'cringe_risk', action: 'frustration_risk', fantasy: 'frustration_risk', comedy: 'cringe_risk', drama: 'heaviness', thriller: 'confusion_risk', sports: 'frustration_risk', default: 'frustration_risk' },
};

// Semantic role mapping so text signals and episode trajectories transfer across genres
export const DIM_ROLE_MAP = {
  cringe_risk: 'risk',
  frustration_risk: 'risk',
  heaviness: 'risk',
  confusion_risk: 'risk',
  pacing: 'pacing',
  romance_pacing: 'pacing',
  comedy_timing: 'pacing',
  payoff: 'payoff',
  hype_payoff: 'payoff',
  emotional_payoff: 'payoff',
  story_payoff: 'payoff',
  chemistry: 'character',
  charm: 'character',
  character_depth: 'character',
  team_chemistry: 'character',
  atmosphere: 'vibe',
  visuals: 'vibe',
  worldbuilding: 'vibe',
  story_engagement: 'engagement',
  tension: 'engagement',
  freshness: 'engagement',
  post_confession: 'engagement',
};

export function normalizeDimsForGenre(storedDims, genreKey) {
  if (!storedDims || typeof storedDims !== 'object') return null;
  const defs = getDimDefsForGenre(genreKey);
  const out = {};
  let any = false;
  for (const def of defs) {
    if (typeof storedDims[def.key] === 'number') { out[def.key] = storedDims[def.key]; any = true; continue; }
    // try legacy romance keys
    let found = null;
    for (const [oldKey, mapping] of Object.entries(LEGACY_DIM_MAP)) {
      if (mapping[genreKey] === def.key && typeof storedDims[oldKey] === 'number') { found = storedDims[oldKey]; break; }
    }
    if (found !== null) { out[def.key] = found; any = true; }
  }
  return any ? out : null;
}

// Curated profiles. Keys are lowercase substrings matched against title.
// "genre" pins the profile to a genre key (so romance entries keep romance dims).
const CURATED_PROFILES = {
  // === ROMANCE (S/A+ anchors, preserved) ===
  'call of the night': { genre: 'romance', dims: { romance_pacing: 8.5, post_confession: 6.5, chemistry: 9.8, atmosphere: 10, emotional_payoff: 9.2, cringe_risk: 2.0 }, flags: { slow_burn_stalemate: false, no_milestones: false, high_cringe: false, episodic_loop: false, excessive_fanservice: false, harem_triangle: false, incomplete_ending: false, heavy_gore: false, bad_cgi: false, filler_drag: false }, vibe_summary: 'Hypnotic late-night Tokyo neon atmosphere with effortless chemistry between two insomniacs.', pacing_note: 'Organic nocturnal chemistry and memorable emotional payoff.' },
  'darling in the franxx': { genre: 'romance', dims: { romance_pacing: 8.5, post_confession: 8.0, chemistry: 9.5, atmosphere: 9.2, emotional_payoff: 9.5, cringe_risk: 2.5 }, flags: { slow_burn_stalemate: false, no_milestones: false, high_cringe: false, episodic_loop: false, excessive_fanservice: false, harem_triangle: false, incomplete_ending: false, heavy_gore: false, bad_cgi: false, filler_drag: false }, vibe_summary: 'Intense character attachment and raw emotional stakes wrapped in a melancholic sci-fi romance.', pacing_note: 'Strong couple bond early on with huge emotional payoff.' },
  'you and i are polar opposites': { genre: 'romance', dims: { romance_pacing: 9.6, post_confession: 9.5, chemistry: 9.6, atmosphere: 8.0, emotional_payoff: 9.2, cringe_risk: 2.0 }, flags: { slow_burn_stalemate: false, no_milestones: false, high_cringe: false, episodic_loop: false, excessive_fanservice: false, harem_triangle: false, incomplete_ending: false, heavy_gore: false, bad_cgi: false, filler_drag: false }, vibe_summary: 'Energetic extrovert and quiet realist start dating almost immediately with hilarious, genuine communication.', pacing_note: 'Confession in Episode 1 - pure post-confession couple growth.' },
  'seihantai na kimi to boku': { genre: 'romance', dims: { romance_pacing: 9.5, post_confession: 9.5, chemistry: 9.5, atmosphere: 8.0, emotional_payoff: 9.2, cringe_risk: 2.0 }, flags: { slow_burn_stalemate: false, no_milestones: false, high_cringe: false, episodic_loop: false, excessive_fanservice: false, harem_triangle: false, incomplete_ending: false, heavy_gore: false, bad_cgi: false, filler_drag: false }, vibe_summary: 'Continuation of your S-tier couple - warm, funny, zero-stall dating progression.', pacing_note: 'Post-confession gold standard.' },
  'the dangers in my heart': { genre: 'romance', dims: { romance_pacing: 8.8, post_confession: 7.5, chemistry: 9.8, atmosphere: 8.6, emotional_payoff: 9.8, cringe_risk: 3.5 }, flags: { slow_burn_stalemate: false, no_milestones: false, high_cringe: false, episodic_loop: false, excessive_fanservice: false, harem_triangle: false, incomplete_ending: false, heavy_gore: false, bad_cgi: false, filler_drag: false }, vibe_summary: 'Deeply earned emotional growth with unstoppable romantic momentum and unforgettable milestones.', pacing_note: 'Every episode moves the relationship visibly forward - zero status-quo reset.' },
  'kaguya-sama': { genre: 'romance', dims: { romance_pacing: 8.0, post_confession: 6.5, chemistry: 9.5, atmosphere: 8.5, emotional_payoff: 9.5, cringe_risk: 2.5 }, flags: { slow_burn_stalemate: false, no_milestones: false, high_cringe: false, episodic_loop: false, excessive_fanservice: false, harem_triangle: false, incomplete_ending: false, heavy_gore: false, bad_cgi: false, filler_drag: false }, vibe_summary: "Razor-sharp romantic comedy mind games that pay off in one of anime's all-time peak confessions.", pacing_note: 'Comedy stays fresh while delivering genuine emotional payoff.' },
  'tonikawa': { genre: 'romance', dims: { romance_pacing: 10, post_confession: 10, chemistry: 9.5, atmosphere: 8.2, emotional_payoff: 9.0, cringe_risk: 1.5 }, flags: { slow_burn_stalemate: false, no_milestones: false, high_cringe: false, episodic_loop: false, excessive_fanservice: false, harem_triangle: false, incomplete_ending: false, heavy_gore: false, bad_cgi: false, filler_drag: false }, vibe_summary: 'Married in Episode 1 - nonstop sweet domestic newlywed life, kisses, and zero artificial stalling.', pacing_note: 'Instant marriage & pure post-confession bliss.' },
  'horimiya': { genre: 'romance', dims: { romance_pacing: 9.8, post_confession: 9.5, chemistry: 9.6, atmosphere: 8.4, emotional_payoff: 9.0, cringe_risk: 1.5 }, flags: { slow_burn_stalemate: false, no_milestones: false, high_cringe: false, episodic_loop: false, excessive_fanservice: false, harem_triangle: false, incomplete_ending: false, heavy_gore: false, bad_cgi: false, filler_drag: false }, vibe_summary: 'Fast, authentic high-school couple who actually date, communicate, and share intimate everyday moments.', pacing_note: 'Confession early in S1 with rich couple life afterward.' },
  'love, chunibyo': { genre: 'romance', dims: { romance_pacing: 7.8, post_confession: 8.0, chemistry: 9.0, atmosphere: 8.5, emotional_payoff: 8.8, cringe_risk: 7.5 }, flags: { slow_burn_stalemate: false, no_milestones: false, high_cringe: true, episodic_loop: false, excessive_fanservice: false, harem_triangle: false, incomplete_ending: false, heavy_gore: false, bad_cgi: false, filler_drag: false }, vibe_summary: "Kyoto Animation heart and fantasy whimsy tied directly into Rikka's emotional backstory and couple growth.", pacing_note: 'Becomes a real couple with heartfelt progression, though intentionally high secondhand embarrassment.' },
  'insomniacs after school': { genre: 'romance', dims: { romance_pacing: 8.5, post_confession: 7.5, chemistry: 9.0, atmosphere: 9.5, emotional_payoff: 8.5, cringe_risk: 1.5 }, flags: { slow_burn_stalemate: false, no_milestones: false, high_cringe: false, episodic_loop: false, excessive_fanservice: false, harem_triangle: false, incomplete_ending: false, heavy_gore: false, bad_cgi: false, filler_drag: false }, vibe_summary: 'Quiet, intimate stargazing nights between two sleepless teens with warm, natural chemistry.', pacing_note: 'Grounded, zero-cringe progression with strong atmosphere.' },
  'my teen romantic comedy snafu': { genre: 'romance', dims: { romance_pacing: 6.8, post_confession: 5.5, chemistry: 8.6, atmosphere: 8.4, emotional_payoff: 8.8, cringe_risk: 3.0 }, flags: { slow_burn_stalemate: false, no_milestones: false, high_cringe: false, episodic_loop: false, excessive_fanservice: false, harem_triangle: false, incomplete_ending: false, heavy_gore: false, bad_cgi: false, filler_drag: false }, vibe_summary: 'Sharp character psychology and cynical wit building toward an earned emotional resolution.', pacing_note: 'Deep character drama; confession arrives in final season.' },
  'the fragrant flower blooms with dignity': { genre: 'romance', dims: { romance_pacing: 8.6, post_confession: 7.8, chemistry: 9.4, atmosphere: 8.8, emotional_payoff: 9.2, cringe_risk: 1.5 }, flags: { slow_burn_stalemate: false, no_milestones: false, high_cringe: false, episodic_loop: false, excessive_fanservice: false, harem_triangle: false, incomplete_ending: false, heavy_gore: false, bad_cgi: false, filler_drag: false }, vibe_summary: 'Sincere, tender romance built on kindness, communication, and heartfelt emotional openness.', pacing_note: 'Clear forward momentum and zero toxic misunderstandings.' },
  'mysterious girlfriend x': { genre: 'romance', dims: { romance_pacing: 8.8, post_confession: 8.8, chemistry: 8.5, atmosphere: 8.8, emotional_payoff: 8.0, cringe_risk: 4.5 }, flags: { slow_burn_stalemate: false, no_milestones: false, high_cringe: false, episodic_loop: false, excessive_fanservice: false, harem_triangle: false, incomplete_ending: false, heavy_gore: false, bad_cgi: false, filler_drag: false }, vibe_summary: 'Weirdly intimate, dreamy early-dating romance with a distinct nostalgic mood.', pacing_note: 'Dating from the start with memorable, quirky intimacy.' },
  'blue box': { genre: 'romance', dims: { romance_pacing: 4.5, post_confession: 3.5, chemistry: 8.6, atmosphere: 8.8, emotional_payoff: 7.8, cringe_risk: 2.0 }, flags: { slow_burn_stalemate: true, no_milestones: false, high_cringe: false, episodic_loop: false, excessive_fanservice: false, harem_triangle: false, incomplete_ending: false, heavy_gore: false, bad_cgi: false, filler_drag: false }, vibe_summary: 'Relatable sports-and-romance drama under one roof - great heart, very slow confession timeline.', pacing_note: 'Takes 30+ episodes to confess despite living together.' },
  'rascal does not dream': { genre: 'romance', dims: { romance_pacing: 8.5, post_confession: 7.5, chemistry: 9.0, atmosphere: 8.5, emotional_payoff: 8.0, cringe_risk: 2.0 }, flags: { slow_burn_stalemate: false, no_milestones: false, high_cringe: false, episodic_loop: true, excessive_fanservice: false, harem_triangle: false, incomplete_ending: false, heavy_gore: false, bad_cgi: false, filler_drag: false }, vibe_summary: 'Witty couple banter wrapped inside supernatural adolescence mysteries.', pacing_note: 'Early couple, but arc-of-the-week mystery loop limits pure couple focus.' },
  'toradora': { genre: 'romance', dims: { romance_pacing: 4.2, post_confession: 3.0, chemistry: 8.2, atmosphere: 8.0, emotional_payoff: 8.2, cringe_risk: 3.5 }, flags: { slow_burn_stalemate: true, no_milestones: false, high_cringe: false, episodic_loop: false, excessive_fanservice: false, harem_triangle: false, incomplete_ending: false, heavy_gore: false, bad_cgi: false, filler_drag: false }, vibe_summary: 'Classic emotional rom-com drama whose real couple payoff waits until the final four episodes.', pacing_note: 'Confession and romance saved for the very end.' },
  'maid sama': { genre: 'romance', dims: { romance_pacing: 3.5, post_confession: 2.5, chemistry: 8.0, atmosphere: 7.0, emotional_payoff: 6.2, cringe_risk: 3.5 }, flags: { slow_burn_stalemate: true, no_milestones: false, high_cringe: false, episodic_loop: true, excessive_fanservice: false, harem_triangle: false, incomplete_ending: false, heavy_gore: false, bad_cgi: false, filler_drag: false }, vibe_summary: 'Classic teasing chemistry, but drags obvious mutual feelings across ~25 episodic installments.', pacing_note: 'Textbook slow-burn stalemate (~25 eps to real milestone).' },
  'aharen-san': { genre: 'romance', dims: { romance_pacing: 5.5, post_confession: 5.0, chemistry: 6.2, atmosphere: 6.5, emotional_payoff: 5.5, cringe_risk: 8.8 }, flags: { slow_burn_stalemate: false, no_milestones: false, high_cringe: true, episodic_loop: true, excessive_fanservice: false, harem_triangle: false, incomplete_ending: false, heavy_gore: false, bad_cgi: false, filler_drag: false }, vibe_summary: 'Deadpan comedy driven by over-the-top internal overthinking and nearly expressionless reactions.', pacing_note: 'High cringe/overthinking & deadpan friction.' },
  'irina: the vampire cosmonaut': { genre: 'romance', dims: { romance_pacing: 4.5, post_confession: 2.0, chemistry: 7.2, atmosphere: 6.8, emotional_payoff: 4.0, cringe_risk: 2.0 }, flags: { slow_burn_stalemate: false, no_milestones: true, high_cringe: false, episodic_loop: false, excessive_fanservice: false, harem_triangle: false, incomplete_ending: false, heavy_gore: false, bad_cgi: false, filler_drag: false }, vibe_summary: 'Alt-history space-race drama with endearing leads but almost no explicit romantic milestones.', pacing_note: 'Unspoken feelings - lacks confessions, kisses, or concrete romantic payoff.' },
  'a sign of affection': { genre: 'romance', dims: { romance_pacing: 9.5, post_confession: 9.2, chemistry: 9.5, atmosphere: 9.0, emotional_payoff: 9.3, cringe_risk: 1.2 }, flags: { slow_burn_stalemate: false, no_milestones: false, high_cringe: false, episodic_loop: false, excessive_fanservice: false, harem_triangle: false, incomplete_ending: false, heavy_gore: false, bad_cgi: false, filler_drag: false }, vibe_summary: 'Warm, luminous college romance where a deaf student and a worldly traveler fall fast with tender, explicit milestones.', pacing_note: 'Confession mid-season with genuine dating, kisses, and zero cringe or stalling.' },
  'the angel next door spoils me rotten': { genre: 'romance', dims: { romance_pacing: 8.2, post_confession: 7.8, chemistry: 9.4, atmosphere: 8.3, emotional_payoff: 8.8, cringe_risk: 2.0 }, flags: { slow_burn_stalemate: false, no_milestones: false, high_cringe: false, episodic_loop: false, excessive_fanservice: false, harem_triangle: false, incomplete_ending: false, heavy_gore: false, bad_cgi: false, filler_drag: false }, vibe_summary: 'Pure domestic comfort - two neighbors cooking, opening up, and practically acting like a couple every episode.', pacing_note: 'Consistent weekly closeness culminating in a clear S1 confession in 12 episodes.' },
  'my love story with yamada-kun at lv999': { genre: 'romance', dims: { romance_pacing: 8.8, post_confession: 7.5, chemistry: 9.0, atmosphere: 8.2, emotional_payoff: 8.8, cringe_risk: 2.0 }, flags: { slow_burn_stalemate: false, no_milestones: false, high_cringe: false, episodic_loop: false, excessive_fanservice: false, harem_triangle: false, incomplete_ending: false, heavy_gore: false, bad_cgi: false, filler_drag: false }, vibe_summary: 'Bright, charming college-meets-pro-gamer romance with natural comedy and genuine emotional maturity.', pacing_note: 'Clean 13-episode arc that actually reaches a real confession & couple status.' },
  'golden time': { genre: 'romance', dims: { romance_pacing: 9.0, post_confession: 9.2, chemistry: 8.6, atmosphere: 8.2, emotional_payoff: 8.8, cringe_risk: 3.5 }, flags: { slow_burn_stalemate: false, no_milestones: false, high_cringe: false, episodic_loop: false, excessive_fanservice: false, harem_triangle: false, incomplete_ending: false, heavy_gore: false, bad_cgi: false, filler_drag: false }, vibe_summary: 'College romance that gets the leads together early and spends most of the series navigating real relationship drama.', pacing_note: 'Dating by Episode 6 - heavy post-confession life and big emotional swings.', dub_override: { dub_status: 'available', dub_source: 'Verified Sentai Filmworks English dub' } },
  'shikimori': { genre: 'romance', dims: { romance_pacing: 9.0, post_confession: 9.5, chemistry: 8.0, atmosphere: 7.5, emotional_payoff: 7.2, cringe_risk: 4.0 }, flags: { slow_burn_stalemate: false, no_milestones: false, high_cringe: false, episodic_loop: true, excessive_fanservice: false, harem_triangle: false, incomplete_ending: false, heavy_gore: false, bad_cgi: false, filler_drag: false }, vibe_summary: 'Already dating from Episode 1 - cool, protective girlfriend and sweet boyfriend in breezy slice-of-life dates.', pacing_note: '100% post-confession fluff, though light on overarching dramatic plot.' },
  'tomo-chan is a girl': { genre: 'romance', dims: { romance_pacing: 8.4, post_confession: 5.5, chemistry: 9.0, atmosphere: 7.6, emotional_payoff: 8.8, cringe_risk: 2.5 }, flags: { slow_burn_stalemate: false, no_milestones: false, high_cringe: false, episodic_loop: false, excessive_fanservice: false, harem_triangle: false, incomplete_ending: false, heavy_gore: false, bad_cgi: false, filler_drag: false }, vibe_summary: 'Punchy, laugh-out-loud childhood-friends rom-com that wraps up the entire manga story in one tight 13-ep season.', pacing_note: 'Complete story in 13 episodes with a real confession & kiss payoff.' },
  'the duke of death and his maid': { genre: 'romance', dims: { romance_pacing: 8.6, post_confession: 8.5, chemistry: 9.0, atmosphere: 8.6, emotional_payoff: 9.2, cringe_risk: 2.5 }, flags: { slow_burn_stalemate: false, no_milestones: false, high_cringe: false, episodic_loop: false, excessive_fanservice: false, harem_triangle: false, incomplete_ending: false, heavy_gore: false, bad_cgi: true, filler_drag: false }, vibe_summary: 'Gothic-fairytale romance where both leads openly love each other from Episode 1 while trying to break a no-touch curse.', pacing_note: 'Complete 3-season adaptation with huge romantic & emotional payoff (note: stylized 3D CGI).' },
  'more than a married couple': { genre: 'romance', dims: { romance_pacing: 8.4, post_confession: 7.8, chemistry: 9.0, atmosphere: 8.2, emotional_payoff: 8.0, cringe_risk: 3.5 }, flags: { slow_burn_stalemate: false, no_milestones: false, high_cringe: false, episodic_loop: false, excessive_fanservice: false, harem_triangle: true, incomplete_ending: true, heavy_gore: false, bad_cgi: false, filler_drag: false }, vibe_summary: 'Vibrant neon-pastel fake-marriage cohabitation bursting with physical tension, kisses, and fast chemistry.', pacing_note: 'Early physical/romantic sparks (note: anime ends before manga resolution).' },
  "an archdemon's dilemma": { genre: 'romance', dims: { romance_pacing: 8.2, post_confession: 7.8, chemistry: 8.4, atmosphere: 7.8, emotional_payoff: 8.0, cringe_risk: 3.5 }, flags: { slow_burn_stalemate: false, no_milestones: false, high_cringe: false, episodic_loop: false, excessive_fanservice: false, harem_triangle: false, incomplete_ending: false, heavy_gore: false, bad_cgi: false, filler_drag: false }, vibe_summary: 'Socially awkward sorcerer and quiet elf bride living together in a warm, surprisingly sweet fantasy romance.', pacing_note: 'Mutual affection is clear early on with cozy cohabitation and light fantasy action.' },
  'lovely complex': { genre: 'romance', dims: { romance_pacing: 6.2, post_confession: 6.8, chemistry: 9.0, atmosphere: 7.6, emotional_payoff: 8.5, cringe_risk: 3.5 }, flags: { slow_burn_stalemate: false, no_milestones: false, high_cringe: false, episodic_loop: false, excessive_fanservice: false, harem_triangle: false, incomplete_ending: false, heavy_gore: false, bad_cgi: false, filler_drag: false }, vibe_summary: 'Iconic loud-and-funny Osaka banter between two height-mismatched best friends who become a real couple mid-series.', pacing_note: 'Takes ~17 eps to get together, then gives you genuine dating episodes afterward.' },
  'from me to you': { genre: 'romance', dims: { romance_pacing: 4.0, post_confession: 6.0, chemistry: 8.4, atmosphere: 8.6, emotional_payoff: 8.5, cringe_risk: 3.5 }, flags: { slow_burn_stalemate: true, no_milestones: false, high_cringe: false, episodic_loop: false, excessive_fanservice: false, harem_triangle: false, incomplete_ending: false, heavy_gore: false, bad_cgi: false, filler_drag: false }, vibe_summary: 'Heartfelt shoujo classic about a misunderstood girl blooming through love - gorgeous emotion, famously slow S1-S2 misunderstandings.', pacing_note: 'Confession drags deep into Season 2 before post-confession S3 payoff.' },
  'the pet girl of sakurasou': { genre: 'romance', dims: { romance_pacing: 5.0, post_confession: 2.5, chemistry: 8.2, atmosphere: 8.4, emotional_payoff: 8.0, cringe_risk: 4.5 }, flags: { slow_burn_stalemate: true, no_milestones: true, high_cringe: false, episodic_loop: false, excessive_fanservice: false, harem_triangle: true, incomplete_ending: true, heavy_gore: false, bad_cgi: false, filler_drag: false }, vibe_summary: 'Passionate coming-of-age dorm drama about creative jealousy and dreams - great emotion, minimal couple payoff in the anime.', pacing_note: 'Strong drama, but anime ends without real couple dating life.' },
  'the quintessential quintuplets': { genre: 'romance', dims: { romance_pacing: 5.5, post_confession: 2.0, chemistry: 8.2, atmosphere: 7.8, emotional_payoff: 8.4, cringe_risk: 3.0 }, flags: { slow_burn_stalemate: true, no_milestones: false, high_cringe: false, episodic_loop: false, excessive_fanservice: false, harem_triangle: true, incomplete_ending: false, heavy_gore: false, bad_cgi: false, filler_drag: false }, vibe_summary: 'Mystery-driven 5-sister rom-com where the entire series builds up to choosing the bride in the finale movie.', pacing_note: 'Zero post-confession dating during the TV seasons (all saved for the movie).' },
  "komi can't communicate": { genre: 'romance', dims: { romance_pacing: 3.0, post_confession: 1.5, chemistry: 7.4, atmosphere: 7.8, emotional_payoff: 4.8, cringe_risk: 6.5 }, flags: { slow_burn_stalemate: true, no_milestones: true, high_cringe: true, episodic_loop: true, excessive_fanservice: false, harem_triangle: false, incomplete_ending: true, heavy_gore: false, bad_cgi: false, filler_drag: false }, vibe_summary: 'Stylish slice-of-life comedy about making 100 friends - cute, but episodic and zero confession across 24 episodes.', pacing_note: 'Slow-burn stalemate + quiet/expressionless lead + no romantic milestones in anime.' },
  'nisekoi': { genre: 'romance', dims: { romance_pacing: 2.2, post_confession: 1.0, chemistry: 7.4, atmosphere: 8.0, emotional_payoff: 3.5, cringe_risk: 4.0 }, flags: { slow_burn_stalemate: true, no_milestones: true, high_cringe: false, episodic_loop: true, excessive_fanservice: false, harem_triangle: true, incomplete_ending: true, heavy_gore: false, bad_cgi: false, filler_drag: false }, vibe_summary: 'Flashy Shaft visuals and fake-dating slapstick, notorious for 32 episodes of status-quo stalling without an ending.', pacing_note: 'Peak slow-burn stalemate + incomplete anime with zero romantic resolution.' },
  'the girl i like forgot her glasses': { genre: 'romance', dims: { romance_pacing: 3.8, post_confession: 1.5, chemistry: 7.2, atmosphere: 7.5, emotional_payoff: 4.5, cringe_risk: 7.2 }, flags: { slow_burn_stalemate: true, no_milestones: true, high_cringe: true, episodic_loop: true, excessive_fanservice: false, harem_triangle: false, incomplete_ending: true, heavy_gore: false, bad_cgi: true, filler_drag: false }, vibe_summary: 'Sweet premise about a forgetful classmate, but leans heavily on repetitive gags, overthinking, and zero confession.', pacing_note: 'High overthinking/cringe risk and no EN dub.' },
  'inexpressive kashiwada': { genre: 'romance', dims: { romance_pacing: 4.0, post_confession: 1.5, chemistry: 6.5, atmosphere: 6.5, emotional_payoff: 4.0, cringe_risk: 7.5 }, flags: { slow_burn_stalemate: true, no_milestones: true, high_cringe: true, episodic_loop: true, excessive_fanservice: false, harem_triangle: false, incomplete_ending: false, heavy_gore: false, bad_cgi: false, filler_drag: false }, vibe_summary: 'Expressionless-girl gag comedy - high deadpan/expressionless friction and no dub.', pacing_note: 'No English dub + expressionless comedy risk.' },
  'the klutzy class monitor': { genre: 'romance', dims: { romance_pacing: 5.5, post_confession: 2.5, chemistry: 7.6, atmosphere: 7.2, emotional_payoff: 5.2, cringe_risk: 4.5 }, flags: { slow_burn_stalemate: false, no_milestones: true, high_cringe: false, episodic_loop: false, excessive_fanservice: false, harem_triangle: false, incomplete_ending: false, heavy_gore: false, bad_cgi: false, filler_drag: false }, vibe_summary: 'Cheerful rom-com with confirmed EN dub, playing out as meeting -> friends -> budding crush across 12 episodes.', pacing_note: 'No established couple in S1 - moderate risk of feeling light on milestones.' },
  'the dreaming boy is a realist': { genre: 'romance', dims: { romance_pacing: 4.5, post_confession: 2.0, chemistry: 6.4, atmosphere: 6.5, emotional_payoff: 4.8, cringe_risk: 5.5 }, flags: { slow_burn_stalemate: true, no_milestones: true, high_cringe: false, episodic_loop: false, excessive_fanservice: false, harem_triangle: false, incomplete_ending: true, heavy_gore: false, bad_cgi: false, filler_drag: false }, vibe_summary: 'Boy suddenly stops chasing his crush, leaving her flustered - frustrating miscommunication and minimal romance payoff.', pacing_note: 'Heavy miscommunication & lacks concrete couple resolution.' },
  'sankarea': { genre: 'romance', dims: { romance_pacing: 6.0, post_confession: 4.0, chemistry: 7.4, atmosphere: 8.2, emotional_payoff: 5.8, cringe_risk: 4.0 }, flags: { slow_burn_stalemate: false, no_milestones: true, high_cringe: false, episodic_loop: false, excessive_fanservice: false, harem_triangle: false, incomplete_ending: true, heavy_gore: false, bad_cgi: false, filler_drag: false }, vibe_summary: 'Moody supernatural romance with a zombie girl - distinct gothic vibe, but anime stops early without full payoff.', pacing_note: 'Incomplete 12-ep adaptation with open-ended romance.' },
  'sword art online': { genre: 'romance', dims: { romance_pacing: 8.5, post_confession: 8.0, chemistry: 8.0, atmosphere: 8.8, emotional_payoff: 8.2, cringe_risk: 3.5 }, flags: { slow_burn_stalemate: false, no_milestones: false, high_cringe: false, episodic_loop: false, excessive_fanservice: false, harem_triangle: true, incomplete_ending: false, heavy_gore: false, bad_cgi: false, filler_drag: false }, vibe_summary: 'High-stakes trapped-in-a-VR-world action adventure featuring a fast-moving, devoted main couple in Arc 1.', pacing_note: 'Aincrad arc has strong early romance & living together, though later arcs shift toward action/harem.' },
  'the ramparts of ice': { genre: 'romance', dims: { romance_pacing: 7.2, post_confession: 6.0, chemistry: 8.5, atmosphere: 8.0, emotional_payoff: 8.2, cringe_risk: 2.0 }, flags: { slow_burn_stalemate: false, no_milestones: false, high_cringe: false, episodic_loop: false, excessive_fanservice: false, harem_triangle: false, incomplete_ending: false, heavy_gore: false, bad_cgi: false, filler_drag: false }, vibe_summary: 'Sensitive, heartfelt coming-of-age school drama about melting emotional walls with warm, genuine communication.', pacing_note: 'Grounded emotional progression without cheap cringe.' },
  'i want to end this love game': { genre: 'romance', dims: { romance_pacing: 7.8, post_confession: 5.5, chemistry: 8.8, atmosphere: 7.8, emotional_payoff: 8.0, cringe_risk: 3.0 }, flags: { slow_burn_stalemate: false, no_milestones: false, high_cringe: false, episodic_loop: false, excessive_fanservice: false, harem_triangle: false, incomplete_ending: false, heavy_gore: false, bad_cgi: false, filler_drag: false }, vibe_summary: 'Childhood friends playing a flirty "make the other blush first" game that spirals into real romantic tension.', pacing_note: 'Strong Kaguya-sama-style banter with genuine mutual warmth.' },
  'rascal does not dream of a dear friend': { genre: 'romance', dims: { romance_pacing: 8.0, post_confession: 7.5, chemistry: 8.8, atmosphere: 8.5, emotional_payoff: 8.4, cringe_risk: 2.0 }, flags: { slow_burn_stalemate: false, no_milestones: false, high_cringe: false, episodic_loop: false, excessive_fanservice: false, harem_triangle: false, incomplete_ending: false, heavy_gore: false, bad_cgi: false, filler_drag: false }, vibe_summary: "Feature film continuation of Sakuta and Mai's story with emotional supernatural stakes.", pacing_note: 'Upcoming movie - watch after the TV series & earlier films.' },
  "kubo won't let me be invisible": { genre: 'romance', dims: { romance_pacing: 3.5, post_confession: 1.5, chemistry: 7.8, atmosphere: 7.6, emotional_payoff: 4.5, cringe_risk: 4.0 }, flags: { slow_burn_stalemate: true, no_milestones: true, high_cringe: false, episodic_loop: true, excessive_fanservice: false, harem_triangle: false, incomplete_ending: true, heavy_gore: false, bad_cgi: false, filler_drag: false }, vibe_summary: 'Ultra-gentle teasing slice-of-life - relaxing, but episodic with zero confession in Season 1.', pacing_note: 'Cute fluff, but slow-burn stalemate with no S1 milestones.' },

  // === ACTION / SHONEN ANCHORS ===
  'fullmetal alchemist: brotherhood': { genre: 'action', dims: { pacing: 9.5, hype_payoff: 9.6, character_depth: 9.4, visuals: 8.8, story_engagement: 9.8, frustration_risk: 1.5 }, flags: { slow_burn_stalemate: false, no_milestones: false, high_cringe: false, episodic_loop: false, excessive_fanservice: false, harem_triangle: false, incomplete_ending: false, heavy_gore: false, bad_cgi: false, filler_drag: false }, vibe_summary: 'Tight, complete action-adventure with huge emotional payoffs, memorable cast, and almost zero filler.', pacing_note: 'Consistently propulsive with a fully resolved ending.' },
  'attack on titan': { genre: 'action', dims: { pacing: 8.8, hype_payoff: 9.8, character_depth: 8.8, visuals: 9.2, story_engagement: 9.7, frustration_risk: 3.0 }, flags: { slow_burn_stalemate: false, no_milestones: false, high_cringe: false, episodic_loop: false, excessive_fanservice: false, harem_triangle: false, incomplete_ending: false, heavy_gore: true, bad_cgi: false, filler_drag: false }, vibe_summary: 'Relentless mystery-box action with massive twists, brutal stakes, and unforgettable hype moments.', pacing_note: 'High tension throughout; dark and violent.' },
  'demon slayer': { genre: 'action', dims: { pacing: 8.2, hype_payoff: 9.4, character_depth: 7.6, visuals: 9.9, story_engagement: 8.0, frustration_risk: 2.5 }, flags: { slow_burn_stalemate: false, no_milestones: false, high_cringe: false, episodic_loop: false, excessive_fanservice: false, harem_triangle: false, incomplete_ending: false, heavy_gore: true, bad_cgi: false, filler_drag: false }, vibe_summary: 'Spectacle-first action with top-tier animation and clean emotional beats.', pacing_note: 'Simple but effective story; huge visual payoff.' },
  'jujutsu kaisen': { genre: 'action', dims: { pacing: 8.8, hype_payoff: 9.2, character_depth: 7.8, visuals: 9.2, story_engagement: 8.6, frustration_risk: 2.8 }, flags: { slow_burn_stalemate: false, no_milestones: false, high_cringe: false, episodic_loop: false, excessive_fanservice: false, harem_triangle: false, incomplete_ending: false, heavy_gore: true, bad_cgi: false, filler_drag: false }, vibe_summary: 'Stylish modern shonen with sharp fights, dark turns, and strong ensemble chemistry.', pacing_note: 'Fast-moving arcs with big hype peaks.' },
  'one punch man': { genre: 'action', dims: { pacing: 9.0, hype_payoff: 9.0, character_depth: 7.0, visuals: 9.2, story_engagement: 8.0, frustration_risk: 2.0 }, flags: { slow_burn_stalemate: false, no_milestones: false, high_cringe: false, episodic_loop: true, excessive_fanservice: false, harem_triangle: false, incomplete_ending: false, heavy_gore: false, bad_cgi: false, filler_drag: false }, vibe_summary: 'Hilarious, hype action parody with god-tier S1 animation and effortless fun.', pacing_note: 'Episodic but consistently entertaining (S1 strongest).' },

  // === FANTASY / ISEKAI ANCHORS ===
  'frieren': { genre: 'fantasy', dims: { pacing: 8.4, worldbuilding: 9.2, character_depth: 9.6, atmosphere: 9.8, payoff: 9.2, frustration_risk: 1.5 }, flags: { slow_burn_stalemate: false, no_milestones: false, high_cringe: false, episodic_loop: false, excessive_fanservice: false, harem_triangle: false, incomplete_ending: false, heavy_gore: false, bad_cgi: false, filler_drag: false }, vibe_summary: 'Quiet, beautiful fantasy about time, grief, and connection with stunning atmosphere and earned emotional payoffs.', pacing_note: 'Deliberate but never dull; every episode lands emotionally.' },
  'mushoku tensei': { genre: 'fantasy', dims: { pacing: 8.2, worldbuilding: 9.4, character_depth: 8.6, atmosphere: 8.8, payoff: 8.8, frustration_risk: 4.0 }, flags: { slow_burn_stalemate: false, no_milestones: false, high_cringe: false, episodic_loop: false, excessive_fanservice: true, harem_triangle: true, incomplete_ending: false, heavy_gore: false, bad_cgi: false, filler_drag: false }, vibe_summary: 'Lush isekai worldbuilding and character growth with real consequences, marred for some by fanservice.', pacing_note: 'Strong long-form progression; polarizing protagonist.' },
  're:zero': { genre: 'fantasy', dims: { pacing: 7.8, worldbuilding: 8.8, character_depth: 9.0, atmosphere: 8.6, payoff: 9.0, frustration_risk: 5.5 }, flags: { slow_burn_stalemate: false, no_milestones: false, high_cringe: false, episodic_loop: false, excessive_fanservice: false, harem_triangle: false, incomplete_ending: false, heavy_gore: true, bad_cgi: false, filler_drag: false }, vibe_summary: 'High-stakes time-loop fantasy with brutal emotional lows and cathartic breakthroughs.', pacing_note: 'Can feel punishing/slow mid-arc but payoff hits hard.' },
  'konosuba': { genre: 'fantasy', dims: { pacing: 8.8, worldbuilding: 7.0, character_depth: 7.5, atmosphere: 7.8, payoff: 7.8, frustration_risk: 2.5 }, flags: { slow_burn_stalemate: false, no_milestones: false, high_cringe: false, episodic_loop: true, excessive_fanservice: true, harem_triangle: false, incomplete_ending: false, heavy_gore: false, bad_cgi: false, filler_drag: false }, vibe_summary: 'Chaotic comedy-isekai party shenanigans that are consistently funny and easy to binge.', pacing_note: 'Episodic comedy first, plot second.' },

  // === THRILLER / MYSTERY ANCHORS ===
  'steins;gate': { genre: 'thriller', dims: { pacing: 7.0, tension: 9.2, payoff: 9.8, character_depth: 9.2, atmosphere: 8.8, confusion_risk: 3.0 }, flags: { slow_burn_stalemate: false, no_milestones: false, high_cringe: false, episodic_loop: false, excessive_fanservice: false, harem_triangle: false, incomplete_ending: false, heavy_gore: false, bad_cgi: false, filler_drag: false }, vibe_summary: 'Slow-burn sci-fi thriller that turns into an all-time payoff machine once it clicks.', pacing_note: 'Slow first half, god-tier second half.' },
  'death note': { genre: 'thriller', dims: { pacing: 8.8, tension: 9.6, payoff: 7.5, character_depth: 8.4, atmosphere: 8.8, confusion_risk: 2.0 }, flags: { slow_burn_stalemate: false, no_milestones: false, high_cringe: false, episodic_loop: false, excessive_fanservice: false, harem_triangle: false, incomplete_ending: false, heavy_gore: false, bad_cgi: false, filler_drag: false }, vibe_summary: 'Cat-and-mouse mind games with iconic tension and momentum (best in the first arc).', pacing_note: 'Peaks early/mid; later arc divides fans.' },

  // === SPORTS ANCHORS ===
  'haikyuu': { genre: 'sports', dims: { pacing: 9.0, hype_payoff: 9.6, team_chemistry: 9.8, character_depth: 9.0, atmosphere: 9.0, frustration_risk: 1.5 }, flags: { slow_burn_stalemate: false, no_milestones: false, high_cringe: false, episodic_loop: false, excessive_fanservice: false, harem_triangle: false, incomplete_ending: false, heavy_gore: false, bad_cgi: false, filler_drag: false }, vibe_summary: 'Peak hype sports anime with lovable team chemistry and constant earned growth.', pacing_note: 'Fast, rewarding, and endlessly rewatchable.' },

  // === DRAMA / COMEDY ANCHORS ===
  'violet evergarden': { genre: 'drama', dims: { pacing: 7.8, emotional_payoff: 9.8, character_depth: 9.2, atmosphere: 9.8, story_engagement: 8.6, heaviness: 4.5 }, flags: { slow_burn_stalemate: false, no_milestones: false, high_cringe: false, episodic_loop: true, excessive_fanservice: false, harem_triangle: false, incomplete_ending: false, heavy_gore: false, bad_cgi: false, filler_drag: false }, vibe_summary: 'Gorgeous, emotionally devastating episodic stories about grief, love, and healing.', pacing_note: 'Episodic letters format; heavy but cathartic.' },
  'bocchi the rock': { genre: 'comedy', dims: { comedy_timing: 9.8, charm: 9.6, story_payoff: 8.8, atmosphere: 9.0, freshness: 9.5, cringe_risk: 4.0 }, flags: { slow_burn_stalemate: false, no_milestones: false, high_cringe: false, episodic_loop: false, excessive_fanservice: false, harem_triangle: false, incomplete_ending: false, heavy_gore: false, bad_cgi: false, filler_drag: false }, vibe_summary: 'Inventive comedy about social anxiety with explosive visual creativity and a real band-growth arc.', pacing_note: 'Fast, funny, and surprisingly heartfelt.' },
};



export function findCuratedProfile(title) {
  const lower = String(title || '').toLowerCase();
  for (const [key, profile] of Object.entries(CURATED_PROFILES)) {
    if (lower.includes(key)) return { ...profile, key };
  }
  return null;
}

function clamp(v) { return Number(Math.max(1, Math.min(10, v)).toFixed(1)); }

function buildDims(genreKey, raw) {
  const defs = getDimDefsForGenre(genreKey);
  const out = {};
  for (const d of defs) out[d.key] = clamp(raw[d.key] ?? 6.5);
  return out;
}

export function inferTasteProfile(anime) {
  const curated = findCuratedProfile(anime.title);
  if (curated) {
    const genreKey = curated.genre || detectGenreKey(anime);
    return {
      genreKey,
      dims: { ...buildDims(genreKey, curated.dims) },
      flags: { ...(curated.flags || {}) },
      vibe_summary: curated.vibe_summary,
      pacing_note: curated.pacing_note,
      source: 'curated',
    };
  }

  const genres = new Set(lower(anime.genres));
  const tags = new Set(lower(anime.tags));
  const syn = String(anime.synopsis || '').toLowerCase();
  const has = (s) => genres.has(s) || tags.has(s) || syn.includes(s);
  const genreKey = detectGenreKey(anime);
  const eps = anime.episodes_total || 12;
  const isLong = eps >= 50;
  const isShort = eps > 0 && eps <= 13;

  const flags = {
    slow_burn_stalemate: false,
    no_milestones: false,
    high_cringe: false,
    episodic_loop: !!(has('episodic') || has('slice of life')),
    excessive_fanservice: !!(has('ecchi') || has('fanservice') || has('harem')),
    harem_triangle: !!(has('harem') || has('love triangle') || has('love polygon')),
    incomplete_ending: /not adapted|unfinished|continues in manga|no ending|cliffhanger/i.test(String(anime.synopsis || '')),
    heavy_gore: !!(has('gore') || has('guro') || has('graphic violence')),
    bad_cgi: !!(has('cgi') || has('full cgi')),
    filler_drag: !!(isLong && (has('shounen') || has('shonen') || has('battle shounen'))),
  };

  let dims;
  if (genreKey === 'romance') {
    const isRomance = true;
    const isComedy = genres.has('comedy');
    const isDrama = genres.has('drama');
    const isEpisodic = flags.episodic_loop;
    const hasCohab = has('cohabitation') || has('married') || has('marriage');
    const hasHarem = flags.harem_triangle;
    const hasSlapstick = has('slapstick') || has('surreal comedy') || has('chibi');
    const hasKuudere = has('kuudere');
    const hasAtmosphere = genres.has('supernatural') || genres.has('sci-fi') || genres.has('fantasy') || has('urban') || has('iyashikei') || has('coming of age');
    let romance_pacing = 6.5, post_confession = 4.5, chemistry = 7.2, atmosphere = hasAtmosphere ? 7.8 : 6.6, emotional_payoff = isDrama ? 7.5 : 6.4, cringe_risk = 3.0;
    if (hasCohab) { romance_pacing += 1.5; post_confession += 2.2; chemistry += 0.8; }
    if (has('married') || has('dating') || has('girlfriend') || has('couple')) { post_confession += 2.0; romance_pacing += 1.0; }
    if (hasHarem) { romance_pacing -= 1.4; post_confession -= 1.8; }
    if (isEpisodic) { romance_pacing -= 1.3; post_confession -= 1.0; }
    if (hasSlapstick) cringe_risk += 2.2;
    if (hasKuudere && isComedy && isEpisodic) cringe_risk += 2.0;
    if (isShort && isRomance && !isEpisodic) romance_pacing += 0.8;
    if (eps >= 24 && hasHarem) romance_pacing -= 1.2;
    dims = buildDims('romance', { romance_pacing, post_confession, chemistry, atmosphere, emotional_payoff, cringe_risk });
    flags.slow_burn_stalemate = isRomance && (dims.romance_pacing <= 4.5 || (eps >= 24 && hasHarem));
    flags.no_milestones = isRomance && dims.post_confession <= 3.0 && isEpisodic;
    flags.high_cringe = dims.cringe_risk >= 6.5;
  } else if (genreKey === 'action') {
    let pacing = 7.0, hype_payoff = 7.2, character_depth = 6.8, visuals = 7.0, story_engagement = 7.0, frustration_risk = 3.0;
    if (has('isekai')) { story_engagement -= 0.5; frustration_risk += 0.5; }
    if (has('military') || has('psychological')) { character_depth += 0.8; story_engagement += 0.6; }
    if (isLong) { pacing -= 1.0; frustration_risk += 1.2; flags.filler_drag = true; }
    if (isShort) pacing += 0.5;
    if (flags.heavy_gore) frustration_risk += 0.5;
    dims = buildDims('action', { pacing, hype_payoff, character_depth, visuals, story_engagement, frustration_risk });
  } else if (genreKey === 'fantasy') {
    let pacing = 6.8, worldbuilding = 7.5, character_depth = 6.8, atmosphere = 7.5, payoff = 6.8, frustration_risk = 3.2;
    if (has('isekai')) { worldbuilding += 0.5; frustration_risk += 0.8; }
    if (has('adventure')) { pacing += 0.6; payoff += 0.4; }
    if (has('dark fantasy')) { atmosphere += 0.8; frustration_risk += 0.5; }
    if (isLong) { pacing -= 0.8; frustration_risk += 0.8; }
    dims = buildDims('fantasy', { pacing, worldbuilding, character_depth, atmosphere, payoff, frustration_risk });
  } else if (genreKey === 'comedy') {
    let comedy_timing = 7.0, charm = 7.0, story_payoff = 6.0, atmosphere = 6.8, freshness = 6.8, cringe_risk = 3.5;
    if (has('parody') || has('gag humor')) { comedy_timing += 0.8; freshness += 0.6; }
    if (has('slapstick') || has('surreal comedy')) { cringe_risk += 1.8; freshness -= 0.3; }
    if (flags.episodic_loop) { story_payoff -= 1.0; }
    if (has('romance')) { charm += 0.8; story_payoff += 0.5; }
    dims = buildDims('comedy', { comedy_timing, charm, story_payoff, atmosphere, freshness, cringe_risk });
    flags.high_cringe = dims.cringe_risk >= 6.5;
  } else if (genreKey === 'drama') {
    let pacing = 6.8, emotional_payoff = 7.5, character_depth = 7.5, atmosphere = 7.2, story_engagement = 7.2, heaviness = 3.5;
    if (has('slice of life') || has('iyashikei')) { heaviness -= 1.0; pacing -= 0.3; atmosphere += 0.6; }
    if (has('tragedy') || has('psychological')) { heaviness += 2.0; emotional_payoff += 0.6; }
    if (flags.episodic_loop) { story_engagement -= 0.6; }
    dims = buildDims('drama', { pacing, emotional_payoff, character_depth, atmosphere, story_engagement, heaviness });
  } else if (genreKey === 'thriller') {
    let pacing = 7.2, tension = 7.5, payoff = 6.8, character_depth = 7.0, atmosphere = 7.6, confusion_risk = 3.0;
    if (has('psychological') || has('mind game')) { tension += 1.0; confusion_risk += 0.8; }
    if (has('mystery') || has('detective')) { payoff += 0.5; }
    if (has('horror')) { atmosphere += 0.8; confusion_risk += 0.4; }
    dims = buildDims('thriller', { pacing, tension, payoff, character_depth, atmosphere, confusion_risk });
  } else if (genreKey === 'sports') {
    let pacing = 7.5, hype_payoff = 7.8, team_chemistry = 7.5, character_depth = 7.2, atmosphere = 7.2, frustration_risk = 2.8;
    if (isLong) { pacing -= 0.8; frustration_risk += 0.8; }
    if (has('school')) { team_chemistry += 0.5; }
    dims = buildDims('sports', { pacing, hype_payoff, team_chemistry, character_depth, atmosphere, frustration_risk });
  } else {
    let pacing = 7.0, story_engagement = 7.0, character_depth = 7.0, atmosphere = 7.0, payoff = 7.0, frustration_risk = 3.0;
    if (isLong) { pacing -= 0.8; frustration_risk += 0.8; }
    dims = buildDims('default', { pacing, story_engagement, character_depth, atmosphere, payoff, frustration_risk });
  }

  const gList = (anime.genres || []).slice(0, 3).join(', ') || 'Anime';
  const tList = (anime.tags || []).slice(0, 3).map((t) => (typeof t === 'string' ? t : t.name)).join(', ');
  const vibe_summary = tList ? (gList + ' featuring ' + tList.toLowerCase() + ' elements.') : (gList + ' series (' + (eps ? eps + ' episodes' : 'length TBA') + ').');

  return {
    genreKey,
    dims,
    flags,
    vibe_summary,
    pacing_note: 'Estimated from AniList metadata & tags.',
    source: 'inferred',
  };
}
