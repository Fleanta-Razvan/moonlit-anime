/**
 * Deep Anime Taste Rubric & Curated Profiles
 *
 * Evaluates what ACTUALLY determines enjoyment for romance/character-driven viewers:
 *   - romance_pacing    (1–10): Fast, natural romantic progress vs. dragged-out stalemate
 *   - post_confession   (1–10): Amount of actual dating / couple / life-together content
 *   - chemistry         (1–10): Natural warmth, banter, intimacy, emotional connection
 *   - atmosphere        (1–10): Memorable world, mood, visual direction, soundtrack feel
 *   - emotional_payoff  (1–10): Concrete milestones (confessions, kisses, catharsis)
 *   - cringe_risk       (1–10): Higher = MORE secondhand embarrassment / overthinking / expressionless gags
 */

export const DROP_REASON_CHIPS = [
  { id: 'slow_pacing', label: 'Slow pacing / dragged out' },
  { id: 'too_cringy', label: 'Too cringy / overthinking' },
  { id: 'no_payoff', label: 'No romance payoff / milestones' },
  { id: 'expressionless', label: 'Expressionless / stiff leads' },
  { id: 'repetitive_loop', label: 'Repetitive episodic loop' },
  { id: 'bad_dub', label: 'No EN dub / weak dub' },
  { id: 'weak_atmosphere', label: 'Bland vibe / weak atmosphere' },
];

export const MOOD_OPTIONS = [
  { id: 'any', label: 'Best Overall' },
  { id: 'sweet_fluffy', label: 'Sweet & Post-Confession' },
  { id: 'emotional_deep', label: 'Emotional & Deep' },
  { id: 'atmospheric', label: 'Atmospheric Vibe' },
  { id: 'romcom_banter', label: 'Sharp Banter & Comedy' },
  { id: 'quick_binge', label: 'Quick 1-Cour Binge' },
];

// Curated profiles calibrated to the user's real Taste Profile + verified anime pacing reality.
// Keys are normalized lowercase substrings matched against anime title.
const CURATED_PROFILES = {
  // === S TIER BENCHMARKS ===
  'call of the night': {
    dims: { romance_pacing: 8.5, post_confession: 6.5, chemistry: 9.8, atmosphere: 10, emotional_payoff: 9.2, cringe_risk: 2.0 },
    flags: { slow_burn_stalemate: false, no_milestones: false, high_cringe: false, episodic_loop: false },
    vibe_summary: 'Hypnotic late-night Tokyo neon atmosphere with effortless chemistry between two insomniacs.',
    pacing_note: 'Organic nocturnal chemistry and memorable emotional payoff.',
  },
  'darling in the franxx': {
    dims: { romance_pacing: 8.5, post_confession: 8.0, chemistry: 9.5, atmosphere: 9.2, emotional_payoff: 9.5, cringe_risk: 2.5 },
    flags: { slow_burn_stalemate: false, no_milestones: false, high_cringe: false, episodic_loop: false },
    vibe_summary: 'Intense character attachment and raw emotional stakes wrapped in a melancholic sci-fi romance.',
    pacing_note: 'Strong couple bond early on with huge emotional payoff.',
  },
  'you and i are polar opposites': {
    dims: { romance_pacing: 9.6, post_confession: 9.5, chemistry: 9.6, atmosphere: 8.0, emotional_payoff: 9.2, cringe_risk: 2.0 },
    flags: { slow_burn_stalemate: false, no_milestones: false, high_cringe: false, episodic_loop: false },
    vibe_summary: 'Energetic extrovert and quiet realist start dating almost immediately with hilarious, genuine communication.',
    pacing_note: 'Confession in Episode 1 — pure post-confession couple growth.',
  },
  'seihantai na kimi to boku': {
    dims: { romance_pacing: 9.5, post_confession: 9.5, chemistry: 9.5, atmosphere: 8.0, emotional_payoff: 9.2, cringe_risk: 2.0 },
    flags: { slow_burn_stalemate: false, no_milestones: false, high_cringe: false, episodic_loop: false },
    vibe_summary: 'Continuation of your S-tier couple — warm, funny, zero-stall dating progression.',
    pacing_note: 'Post-confession gold standard.',
  },
  'the dangers in my heart': {
    dims: { romance_pacing: 8.8, post_confession: 7.5, chemistry: 9.8, atmosphere: 8.6, emotional_payoff: 9.8, cringe_risk: 3.5 },
    flags: { slow_burn_stalemate: false, no_milestones: false, high_cringe: false, episodic_loop: false },
    vibe_summary: 'Deeply earned emotional growth with unstoppable romantic momentum and unforgettable milestones.',
    pacing_note: 'Every episode moves the relationship visibly forward — zero status-quo reset.',
  },
  'kaguya-sama': {
    dims: { romance_pacing: 8.0, post_confession: 6.5, chemistry: 9.5, atmosphere: 8.5, emotional_payoff: 9.5, cringe_risk: 2.5 },
    flags: { slow_burn_stalemate: false, no_milestones: false, high_cringe: false, episodic_loop: false },
    vibe_summary: 'Razor-sharp romantic comedy mind games that pay off in one of anime’s all-time peak confessions.',
    pacing_note: 'Comedy stays fresh while delivering genuine emotional payoff.',
  },
  'tonikawa': {
    dims: { romance_pacing: 10, post_confession: 10, chemistry: 9.5, atmosphere: 8.2, emotional_payoff: 9.0, cringe_risk: 1.5 },
    flags: { slow_burn_stalemate: false, no_milestones: false, high_cringe: false, episodic_loop: false },
    vibe_summary: 'Married in Episode 1 — nonstop sweet domestic newlywed life, kisses, and zero artificial stalling.',
    pacing_note: 'Instant marriage & pure post-confession bliss.',
  },
  'horimiya': {
    dims: { romance_pacing: 9.8, post_confession: 9.5, chemistry: 9.6, atmosphere: 8.4, emotional_payoff: 9.0, cringe_risk: 1.5 },
    flags: { slow_burn_stalemate: false, no_milestones: false, high_cringe: false, episodic_loop: false },
    vibe_summary: 'Fast, authentic high-school couple who actually date, communicate, and share intimate everyday moments.',
    pacing_note: 'Confession early in S1 with rich couple life afterward.',
  },
  'love, chunibyo': {
    dims: { romance_pacing: 7.8, post_confession: 8.0, chemistry: 9.0, atmosphere: 8.5, emotional_payoff: 8.8, cringe_risk: 7.5 },
    flags: { slow_burn_stalemate: false, no_milestones: false, high_cringe: true, episodic_loop: false },
    vibe_summary: 'Kyoto Animation heart and fantasy whimsy tied directly into Rikka’s emotional backstory and couple growth.',
    pacing_note: 'Becomes a real couple with heartfelt progression, though intentionally high secondhand embarrassment.',
  },

  // === A+ / A / B BENCHMARKS ===
  'insomniacs after school': {
    dims: { romance_pacing: 8.5, post_confession: 7.5, chemistry: 9.0, atmosphere: 9.5, emotional_payoff: 8.5, cringe_risk: 1.5 },
    flags: { slow_burn_stalemate: false, no_milestones: false, high_cringe: false, episodic_loop: false },
    vibe_summary: 'Quiet, intimate stargazing nights between two sleepless teens with warm, natural chemistry.',
    pacing_note: 'Grounded, zero-cringe progression with strong Call-of-the-Night-adjacent atmosphere.',
  },
  'my teen romantic comedy snafu': {
    dims: { romance_pacing: 6.8, post_confession: 5.5, chemistry: 8.6, atmosphere: 8.4, emotional_payoff: 8.8, cringe_risk: 3.0 },
    flags: { slow_burn_stalemate: false, no_milestones: false, high_cringe: false, episodic_loop: false },
    vibe_summary: 'Sharp character psychology and cynical wit building toward an earned emotional resolution.',
    pacing_note: 'Deep character drama; confession arrives in final season.',
  },
  'the fragrant flower blooms with dignity': {
    dims: { romance_pacing: 8.6, post_confession: 7.8, chemistry: 9.4, atmosphere: 8.8, emotional_payoff: 9.2, cringe_risk: 1.5 },
    flags: { slow_burn_stalemate: false, no_milestones: false, high_cringe: false, episodic_loop: false },
    vibe_summary: 'Sincere, tender romance built on kindness, communication, and heartfelt emotional openness.',
    pacing_note: 'Clear forward momentum and zero toxic misunderstandings.',
  },
  'mysterious girlfriend x': {
    dims: { romance_pacing: 8.8, post_confession: 8.8, chemistry: 8.5, atmosphere: 8.8, emotional_payoff: 8.0, cringe_risk: 4.5 },
    flags: { slow_burn_stalemate: false, no_milestones: false, high_cringe: false, episodic_loop: false },
    vibe_summary: 'Weirdly intimate, dreamy early-dating romance with a distinct nostalgic mood.',
    pacing_note: 'Dating from the start with memorable, quirky intimacy.',
  },
  'blue box': {
    dims: { romance_pacing: 4.5, post_confession: 3.5, chemistry: 8.6, atmosphere: 8.8, emotional_payoff: 7.8, cringe_risk: 2.0 },
    flags: { slow_burn_stalemate: true, no_milestones: false, high_cringe: false, episodic_loop: false },
    vibe_summary: 'Relatable sports-and-romance drama under one roof — great heart, very slow confession timeline.',
    pacing_note: 'Takes 30+ episodes to confess despite living together.',
  },
  'rascal does not dream': {
    dims: { romance_pacing: 8.5, post_confession: 7.5, chemistry: 9.0, atmosphere: 8.5, emotional_payoff: 8.0, cringe_risk: 2.0 },
    flags: { slow_burn_stalemate: false, no_milestones: false, high_cringe: false, episodic_loop: true },
    vibe_summary: 'Witty couple banter wrapped inside supernatural adolescence mysteries.',
    pacing_note: 'Early couple, but arc-of-the-week mystery loop limits pure couple focus.',
  },
  'toradora': {
    dims: { romance_pacing: 4.2, post_confession: 3.0, chemistry: 8.2, atmosphere: 8.0, emotional_payoff: 8.2, cringe_risk: 3.5 },
    flags: { slow_burn_stalemate: true, no_milestones: false, high_cringe: false, episodic_loop: false },
    vibe_summary: 'Classic emotional rom-com drama whose real couple payoff waits until the final four episodes.',
    pacing_note: 'Confession and romance saved for the very end.',
  },
  'maid sama': {
    dims: { romance_pacing: 3.5, post_confession: 2.5, chemistry: 8.0, atmosphere: 7.0, emotional_payoff: 6.2, cringe_risk: 3.5 },
    flags: { slow_burn_stalemate: true, no_milestones: false, high_cringe: false, episodic_loop: true },
    vibe_summary: 'Classic teasing chemistry, but drags obvious mutual feelings across ~25 episodic installments.',
    pacing_note: 'Textbook slow-burn stalemate (~25 eps to real milestone).',
  },
  'aharen-san': {
    dims: { romance_pacing: 5.5, post_confession: 5.0, chemistry: 6.2, atmosphere: 6.5, emotional_payoff: 5.5, cringe_risk: 8.8 },
    flags: { slow_burn_stalemate: false, no_milestones: false, high_cringe: true, episodic_loop: true },
    vibe_summary: 'Deadpan comedy driven by over-the-top internal overthinking and nearly expressionless reactions.',
    pacing_note: 'High cringe/overthinking & deadpan friction.',
  },
  'irina: the vampire cosmonaut': {
    dims: { romance_pacing: 4.5, post_confession: 2.0, chemistry: 7.2, atmosphere: 6.8, emotional_payoff: 4.0, cringe_risk: 2.0 },
    flags: { slow_burn_stalemate: false, no_milestones: true, high_cringe: false, episodic_loop: false },
    vibe_summary: 'Alt-history space-race drama with endearing leads but almost no explicit romantic milestones.',
    pacing_note: 'Unspoken feelings — lacks confessions, kisses, or concrete romantic payoff.',
  },

  // === WATCHLIST CANDIDATES (DEEP CURATED PROFILES) ===
  'a sign of affection': {
    dims: { romance_pacing: 9.5, post_confession: 9.2, chemistry: 9.5, atmosphere: 9.0, emotional_payoff: 9.3, cringe_risk: 1.2 },
    flags: { slow_burn_stalemate: false, no_milestones: false, high_cringe: false, episodic_loop: false },
    vibe_summary: 'Warm, luminous college romance where a deaf student and a worldly traveler fall fast with tender, explicit milestones.',
    pacing_note: 'Confession mid-season with genuine dating, kisses, and zero cringe or stalling.',
  },
  'the angel next door spoils me rotten': {
    dims: { romance_pacing: 8.2, post_confession: 7.8, chemistry: 9.4, atmosphere: 8.3, emotional_payoff: 8.8, cringe_risk: 2.0 },
    flags: { slow_burn_stalemate: false, no_milestones: false, high_cringe: false, episodic_loop: false },
    vibe_summary: 'Pure domestic comfort — two neighbors cooking, opening up, and practically acting like a couple every episode.',
    pacing_note: 'Consistent weekly closeness culminating in a clear S1 confession in 12 episodes.',
  },
  'my love story with yamada-kun at lv999': {
    dims: { romance_pacing: 8.8, post_confession: 7.5, chemistry: 9.0, atmosphere: 8.2, emotional_payoff: 8.8, cringe_risk: 2.0 },
    flags: { slow_burn_stalemate: false, no_milestones: false, high_cringe: false, episodic_loop: false },
    vibe_summary: 'Bright, charming college-meets-pro-gamer romance with natural comedy and genuine emotional maturity.',
    pacing_note: 'Clean 13-episode arc that actually reaches a real confession & couple status.',
  },
  'golden time': {
    dims: { romance_pacing: 9.0, post_confession: 9.2, chemistry: 8.6, atmosphere: 8.2, emotional_payoff: 8.8, cringe_risk: 3.5 },
    flags: { slow_burn_stalemate: false, no_milestones: false, high_cringe: false, episodic_loop: false },
    vibe_summary: 'College romance that gets the leads together early and spends most of the series navigating real relationship drama.',
    pacing_note: 'Dating by Episode 6 — heavy post-confession life and big emotional swings.',
    dub_override: { dub_status: 'available', dub_source: 'Verified Sentai Filmworks English dub' },
  },
  'shikimori': {
    dims: { romance_pacing: 9.0, post_confession: 9.5, chemistry: 8.0, atmosphere: 7.5, emotional_payoff: 7.2, cringe_risk: 4.0 },
    flags: { slow_burn_stalemate: false, no_milestones: false, high_cringe: false, episodic_loop: true },
    vibe_summary: 'Already dating from Episode 1 — cool, protective girlfriend and sweet boyfriend in breezy slice-of-life dates.',
    pacing_note: '100% post-confession fluff, though light on overarching dramatic plot.',
  },
  'tomo-chan is a girl': {
    dims: { romance_pacing: 8.4, post_confession: 5.5, chemistry: 9.0, atmosphere: 7.6, emotional_payoff: 8.8, cringe_risk: 2.5 },
    flags: { slow_burn_stalemate: false, no_milestones: false, high_cringe: false, episodic_loop: false },
    vibe_summary: 'Punchy, laugh-out-loud childhood-friends rom-com that wraps up the entire manga story in one tight 13-ep season.',
    pacing_note: 'Complete story in 13 episodes with a real confession & kiss payoff.',
  },
  'the duke of death and his maid': {
    dims: { romance_pacing: 8.6, post_confession: 8.5, chemistry: 9.0, atmosphere: 8.6, emotional_payoff: 9.2, cringe_risk: 2.5 },
    flags: { slow_burn_stalemate: false, no_milestones: false, high_cringe: false, episodic_loop: false },
    vibe_summary: 'Gothic-fairytale romance where both leads openly love each other from Episode 1 while trying to break a no-touch curse.',
    pacing_note: 'Complete 3-season adaptation with huge romantic & emotional payoff (note: stylized 3D CGI).',
  },
  'more than a married couple': {
    dims: { romance_pacing: 8.4, post_confession: 7.8, chemistry: 9.0, atmosphere: 8.2, emotional_payoff: 8.0, cringe_risk: 3.5 },
    flags: { slow_burn_stalemate: false, no_milestones: false, high_cringe: false, episodic_loop: false },
    vibe_summary: 'Vibrant neon-pastel fake-marriage cohabitation bursting with physical tension, kisses, and fast chemistry.',
    pacing_note: 'Early physical/romantic sparks (note: anime ends before manga resolution).',
  },
  'an archdemon\'s dilemma': {
    dims: { romance_pacing: 8.2, post_confession: 7.8, chemistry: 8.4, atmosphere: 7.8, emotional_payoff: 8.0, cringe_risk: 3.5 },
    flags: { slow_burn_stalemate: false, no_milestones: false, high_cringe: false, episodic_loop: false },
    vibe_summary: 'Socially awkward sorcerer and quiet elf bride living together in a warm, surprisingly sweet fantasy romance.',
    pacing_note: 'Mutual affection is clear early on with cozy cohabitation and light fantasy action.',
  },
  'lovely★complex': {
    dims: { romance_pacing: 6.2, post_confession: 6.8, chemistry: 9.0, atmosphere: 7.6, emotional_payoff: 8.5, cringe_risk: 3.5 },
    flags: { slow_burn_stalemate: false, no_milestones: false, high_cringe: false, episodic_loop: false },
    vibe_summary: 'Iconic loud-and-funny Osaka banter between two height-mismatched best friends who become a real couple mid-series.',
    pacing_note: 'Takes ~17 eps to get together, then gives you genuine dating episodes afterward.',
  },
  'from me to you': {
    dims: { romance_pacing: 4.0, post_confession: 6.0, chemistry: 8.4, atmosphere: 8.6, emotional_payoff: 8.5, cringe_risk: 3.5 },
    flags: { slow_burn_stalemate: true, no_milestones: false, high_cringe: false, episodic_loop: false },
    vibe_summary: 'Heartfelt shoujo classic about a misunderstood girl blooming through love — gorgeous emotion, famously slow S1–S2 misunderstandings.',
    pacing_note: 'Confession drags deep into Season 2 before post-confession S3 payoff.',
  },
  'the pet girl of sakurasou': {
    dims: { romance_pacing: 5.0, post_confession: 2.5, chemistry: 8.2, atmosphere: 8.4, emotional_payoff: 8.0, cringe_risk: 4.5 },
    flags: { slow_burn_stalemate: true, no_milestones: true, high_cringe: false, episodic_loop: false },
    vibe_summary: 'Passionate coming-of-age dorm drama about creative jealousy and dreams — great emotion, minimal couple payoff in the anime.',
    pacing_note: 'Strong drama, but anime ends without real couple dating life.',
  },
  'the quintessential quintuplets': {
    dims: { romance_pacing: 5.5, post_confession: 2.0, chemistry: 8.2, atmosphere: 7.8, emotional_payoff: 8.4, cringe_risk: 3.0 },
    flags: { slow_burn_stalemate: true, no_milestones: false, high_cringe: false, episodic_loop: false },
    vibe_summary: 'Mystery-driven 5-sister rom-com where the entire series builds up to choosing the bride in the finale movie.',
    pacing_note: 'Zero post-confession dating during the TV seasons (all saved for the movie).',
  },
  'komi can\'t communicate': {
    dims: { romance_pacing: 3.0, post_confession: 1.5, chemistry: 7.4, atmosphere: 7.8, emotional_payoff: 4.8, cringe_risk: 6.5 },
    flags: { slow_burn_stalemate: true, no_milestones: true, high_cringe: true, episodic_loop: true },
    vibe_summary: 'Stylish slice-of-life comedy about making 100 friends — cute, but episodic and zero confession across 24 episodes.',
    pacing_note: 'Slow-burn stalemate + quiet/expressionless lead + no romantic milestones in anime.',
  },
  'nisekoi': {
    dims: { romance_pacing: 2.2, post_confession: 1.0, chemistry: 7.4, atmosphere: 8.0, emotional_payoff: 3.5, cringe_risk: 4.0 },
    flags: { slow_burn_stalemate: true, no_milestones: true, high_cringe: false, episodic_loop: true },
    vibe_summary: 'Flashy Shaft visuals and fake-dating slapstick, notorious for 32 episodes of status-quo stalling without an ending.',
    pacing_note: 'Peak slow-burn stalemate + incomplete anime with zero romantic resolution.',
  },
  'the girl i like forgot her glasses': {
    dims: { romance_pacing: 3.8, post_confession: 1.5, chemistry: 7.2, atmosphere: 7.5, emotional_payoff: 4.5, cringe_risk: 7.2 },
    flags: { slow_burn_stalemate: true, no_milestones: true, high_cringe: true, episodic_loop: true },
    vibe_summary: 'Sweet premise about a forgetful classmate, but leans heavily on repetitive gags, overthinking, and zero confession.',
    pacing_note: 'High overthinking/cringe risk (similar to Aharen-san) and no EN dub.',
  },
  'inexpressive kashiwada': {
    dims: { romance_pacing: 4.0, post_confession: 1.5, chemistry: 6.5, atmosphere: 6.5, emotional_payoff: 4.0, cringe_risk: 7.5 },
    flags: { slow_burn_stalemate: true, no_milestones: true, high_cringe: true, episodic_loop: true },
    vibe_summary: 'Expressionless-girl gag comedy — eliminated by your Taste Profile (no English dub + deadpan/expressionless premise).',
    pacing_note: 'No English dub + expressionless comedy risk.',
  },
  'the klutzy class monitor': {
    dims: { romance_pacing: 5.5, post_confession: 2.5, chemistry: 7.6, atmosphere: 7.2, emotional_payoff: 5.2, cringe_risk: 4.5 },
    flags: { slow_burn_stalemate: false, no_milestones: true, high_cringe: false, episodic_loop: false },
    vibe_summary: 'Cheerful rom-com with confirmed EN dub, playing out as meeting → friends → budding crush across 12 episodes.',
    pacing_note: 'No established couple in S1 — moderate risk of feeling light on milestones like Irina.',
  },
  'the dreaming boy is a realist': {
    dims: { romance_pacing: 4.5, post_confession: 2.0, chemistry: 6.4, atmosphere: 6.5, emotional_payoff: 4.8, cringe_risk: 5.5 },
    flags: { slow_burn_stalemate: true, no_milestones: true, high_cringe: false, episodic_loop: false },
    vibe_summary: 'Boy suddenly stops chasing his crush, leaving her flustered — frustrating miscommunication and minimal romance payoff.',
    pacing_note: 'Heavy miscommunication & lacks concrete couple resolution.',
  },
  'sankarea': {
    dims: { romance_pacing: 6.0, post_confession: 4.0, chemistry: 7.4, atmosphere: 8.2, emotional_payoff: 5.8, cringe_risk: 4.0 },
    flags: { slow_burn_stalemate: false, no_milestones: true, high_cringe: false, episodic_loop: false },
    vibe_summary: 'Moody supernatural romance with a zombie girl — distinct gothic vibe, but anime stops early without full payoff.',
    pacing_note: 'Incomplete 12-ep adaptation with open-ended romance.',
  },
  'sword art online': {
    dims: { romance_pacing: 8.5, post_confession: 8.0, chemistry: 8.0, atmosphere: 8.8, emotional_payoff: 8.2, cringe_risk: 3.5 },
    flags: { slow_burn_stalemate: false, no_milestones: false, high_cringe: false, episodic_loop: false },
    vibe_summary: 'High-stakes trapped-in-a-VR-world action adventure featuring a fast-moving, devoted main couple in Arc 1.',
    pacing_note: 'Aincrad arc has strong early romance & living together, though later arcs shift toward action/harem.',
  },
  'the ramparts of ice': {
    dims: { romance_pacing: 7.2, post_confession: 6.0, chemistry: 8.5, atmosphere: 8.0, emotional_payoff: 8.2, cringe_risk: 2.0 },
    flags: { slow_burn_stalemate: false, no_milestones: false, high_cringe: false, episodic_loop: false },
    vibe_summary: 'Sensitive, heartfelt coming-of-age school drama about melting emotional walls with warm, genuine communication.',
    pacing_note: 'Grounded emotional progression without cheap cringe.',
  },
  'i want to end this love game': {
    dims: { romance_pacing: 7.8, post_confession: 5.5, chemistry: 8.8, atmosphere: 7.8, emotional_payoff: 8.0, cringe_risk: 3.0 },
    flags: { slow_burn_stalemate: false, no_milestones: false, high_cringe: false, episodic_loop: false },
    vibe_summary: 'Childhood friends playing a flirty "make the other blush first" game that spirals into real romantic tension.',
    pacing_note: 'Strong Kaguya-sama-style banter with genuine mutual warmth.',
  },
  'rascal does not dream of a dear friend': {
    dims: { romance_pacing: 8.0, post_confession: 7.5, chemistry: 8.8, atmosphere: 8.5, emotional_payoff: 8.4, cringe_risk: 2.0 },
    flags: { slow_burn_stalemate: false, no_milestones: false, high_cringe: false, episodic_loop: false },
    vibe_summary: 'Feature film continuation of Sakuta and Mai’s story with emotional supernatural stakes.',
    pacing_note: 'Upcoming movie — watch after the TV series & earlier films.',
  },
  'kubo won\'t let me be invisible': {
    dims: { romance_pacing: 3.5, post_confession: 1.5, chemistry: 7.8, atmosphere: 7.6, emotional_payoff: 4.5, cringe_risk: 4.0 },
    flags: { slow_burn_stalemate: true, no_milestones: true, high_cringe: false, episodic_loop: true },
    vibe_summary: 'Ultra-gentle teasing slice-of-life — relaxing, but episodic with zero confession in Season 1.',
    pacing_note: 'Cute fluff, but slow-burn stalemate with no S1 milestones.',
  },
};

export function findCuratedProfile(title) {
  const lower = String(title || '').toLowerCase();
  for (const [key, profile] of Object.entries(CURATED_PROFILES)) {
    if (lower.includes(key)) {
      return profile;
    }
  }
  return null;
}

/**
 * Fallback heuristic for brand-new anime added via AniList search that aren't in CURATED_PROFILES.
 */
export function inferTasteProfile(anime) {
  const curated = findCuratedProfile(anime.title);
  if (curated) {
    return {
      ...curated,
      source: 'curated',
    };
  }

  const genres = new Set((anime.genres || []).map((g) => g.toLowerCase()));
  const tags = new Set((anime.tags || []).map((t) => (typeof t === 'string' ? t : t.name).toLowerCase()));
  const syn = String(anime.synopsis || '').toLowerCase();

  const isRomance = genres.has('romance') || tags.has('heterosexual');
  const isDrama = genres.has('drama');
  const isComedy = genres.has('comedy');
  const isEpisodic = tags.has('episodic');
  const hasCohab = tags.has('cohabitation') || syn.includes('live together') || syn.includes('married');
  const hasHarem = tags.has('female harem') || tags.has('love triangle');
  const hasSlapstick = tags.has('slapstick') || tags.has('surreal comedy') || tags.has('chibi');
  const hasKuudere = tags.has('kuudere');
  const hasAtmosphere =
    genres.has('supernatural') ||
    genres.has('sci-fi') ||
    genres.has('fantasy') ||
    tags.has('urban') ||
    tags.has('iyashikei') ||
    tags.has('coming of age');

  const eps = anime.episodes_total || 12;

  let romance_pacing = isRomance ? 6.5 : 4.0;
  let post_confession = isRomance ? 4.5 : 2.0;
  let chemistry = isRomance ? 7.2 : 6.0;
  let atmosphere = hasAtmosphere ? 7.8 : 6.6;
  let emotional_payoff = isDrama ? 7.5 : 6.4;
  let cringe_risk = 3.0;

  if (hasCohab) {
    romance_pacing += 1.5;
    post_confession += 2.2;
    chemistry += 0.8;
  }
  if (syn.includes('married') || syn.includes('dating') || syn.includes('girlfriend') || syn.includes('couple')) {
    post_confession += 2.0;
    romance_pacing += 1.0;
  }
  if (hasHarem) {
    romance_pacing -= 1.4;
    post_confession -= 1.8;
  }
  if (isEpisodic) {
    romance_pacing -= 1.3;
    post_confession -= 1.0;
  }
  if (hasSlapstick) cringe_risk += 2.2;
  if (hasKuudere && isComedy && isEpisodic) cringe_risk += 2.0;
  if (eps <= 13 && isRomance && !isEpisodic) romance_pacing += 0.8;
  if (eps >= 24 && hasHarem) romance_pacing -= 1.2;

  const clamp = (v) => Number(Math.max(1, Math.min(10, v)).toFixed(1));
  const dims = {
    romance_pacing: clamp(romance_pacing),
    post_confession: clamp(post_confession),
    chemistry: clamp(chemistry),
    atmosphere: clamp(atmosphere),
    emotional_payoff: clamp(emotional_payoff),
    cringe_risk: clamp(cringe_risk),
  };

  const flags = {
    slow_burn_stalemate: isRomance && (dims.romance_pacing <= 4.5 || (eps >= 24 && hasHarem)),
    no_milestones: isRomance && dims.post_confession <= 3.0 && isEpisodic,
    high_cringe: dims.cringe_risk >= 6.5,
    episodic_loop: isEpisodic,
  };

  const gList = (anime.genres || []).slice(0, 3).join(', ') || 'Anime';
  const tList = (anime.tags || []).slice(0, 3).map((t) => (typeof t === 'string' ? t : t.name)).join(', ');

  return {
    dims,
    flags,
    vibe_summary: tList
      ? `${gList} featuring ${tList.toLowerCase()} elements.`
      : `${gList} series (${eps ? `${eps} episodes` : 'length TBA'}).`,
    pacing_note: flags.slow_burn_stalemate
      ? 'Estimated slow-burn pacing from AniList tags — verify before committing.'
      : 'Estimated from AniList metadata & tags.',
    source: 'inferred',
  };
}
