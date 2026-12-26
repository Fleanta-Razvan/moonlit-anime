/**
 * v3.2 Episode-rating trajectory, note-signal extraction (offline lexicon +
 * optional local LLM), and the local calibration layer.
 *
 * All text analysis stays on the homelab unless the user explicitly configures
 * an external OpenAI-compatible endpoint. Saving anime notes never blocks on the
 * model: the lexicon is instant and LLM analysis is bounded by a short timeout.
 */
import {
  getIntegrationSettings,
  getSignalCalibrationForUser,
  getAllEpisodeRatingsForUser,
  getEpisodeProgress,
  getAnimeSignalsForUser,
  replaceAnimeSignals,
  recordSignalSeen,
  recordSignalDismissed,
  resetSignalCalibrationForUser,
  default as db,
} from './db.js';
import { DIM_ROLE_MAP, getDimDefsForGenre, detectGenreKey } from './tasteRubric.js';

const FIELD_WEIGHTS = {
  liked_summary: 1.0,
  disliked_summary: 1.0,
  personal_notes: 0.35,
};

// Canonical signal vocabulary. Every extracted signal maps onto the existing
// 6 genre dimensions and/or dealbreaker flags — no parallel taxonomy.
export const SIGNAL_VOCAB = [
  {
    key: 'pacing_fast',
    label: 'Snappy Pacing',
    polarity: 'praise',
    dimKeys: ['pacing', 'romance_pacing', 'comedy_timing'],
    patterns: [/\b(fast[- ]?paced|snappy|propulsive|tight pacing|never drags|quick progression|moves fast|fast[- ]?moving)\b/i],
  },
  {
    key: 'pacing_slow',
    label: 'Slow / Dragging Pacing',
    polarity: 'complaint',
    dimKeys: ['pacing', 'romance_pacing', 'comedy_timing'],
    dealbreakerKey: 'filler',
    patterns: [/\b(slow[- ]?burn|dragged|dragging|drags on|too slow|sluggish|stalled|status quo|padded|filler)\b/i],
  },
  {
    key: 'chemistry_strong',
    label: 'Strong Chemistry',
    polarity: 'praise',
    dimKeys: ['chemistry', 'charm', 'team_chemistry', 'character_depth'],
    patterns: [/\b(great chemistry|amazing chemistry|\bchemistry\b|believable couple|natural banter|great banter|lovable cast|strong bond|real connection)\b/i],
  },
  {
    key: 'chemistry_weak',
    label: 'Weak Chemistry',
    polarity: 'complaint',
    dimKeys: ['chemistry', 'charm', 'team_chemistry', 'character_depth'],
    patterns: [/\b(no chemistry|weak chemistry|forced romance|flat characters|unlikable|thin chemistry|stiff leads|expressionless|wooden acting)\b/i],
  },
  {
    key: 'milestones_good',
    label: 'Real Milestones / Payoff',
    polarity: 'praise',
    dimKeys: ['post_confession', 'emotional_payoff', 'hype_payoff', 'story_payoff', 'payoff'],
    patterns: [/\b(early confession|confession|\bkiss(?:es)?\b|actually date|post[- ]?confession|couple life|real resolution|satisfying ending|huge payoff|earned payoff|good ending)\b/i],
  },
  {
    key: 'milestones_missing',
    label: 'Missing Milestones / Payoff',
    polarity: 'complaint',
    dimKeys: ['post_confession', 'emotional_payoff', 'hype_payoff', 'story_payoff', 'payoff'],
    dealbreakerKey: 'no_milestones',
    patterns: [/\b(no confession|no payoff|weak ending|unresolved|never gets together|no milestone|cliffhanger)\b/i],
  },
  {
    key: 'atmosphere_strong',
    label: 'Great Atmosphere / Visuals',
    polarity: 'praise',
    dimKeys: ['atmosphere', 'visuals', 'worldbuilding'],
    patterns: [/\b(gorgeous|beautiful visuals|stunning|atmospheric|cozy vibe|great vibe|lush world|worldbuilding|amazing animation|hypnotic|neon)\b/i],
  },
  {
    key: 'atmosphere_weak',
    label: 'Weak Atmosphere / Visuals',
    polarity: 'complaint',
    dimKeys: ['atmosphere', 'visuals', 'worldbuilding'],
    dealbreakerKey: 'cgi',
    patterns: [/\b(bland|generic visuals|weak atmosphere|dull vibe|bad cgi|distracting cgi|ugly cgi|cheap animation)\b/i],
  },
  {
    key: 'cringe_high',
    label: 'High Cringe / Frustration',
    polarity: 'complaint',
    dimKeys: ['cringe_risk', 'frustration_risk', 'heaviness', 'confusion_risk'],
    dealbreakerKey: 'cringe',
    patterns: [/\b(cringy|\bcringe\b|secondhand embarrassment|overthinking|awkward comedy|painful|forced gags|miscommunication|frustrating|annoying protagonist)\b/i],
  },
  {
    key: 'cringe_low',
    label: 'Low Cringe / Clear Communication',
    polarity: 'praise',
    dimKeys: ['cringe_risk', 'frustration_risk', 'heaviness', 'confusion_risk'],
    patterns: [/\b(zero cringe|no cringe|not cringy|comfortable|wholesome|clean communication|mature leads|no overthinking)\b/i],
  },
  {
    key: 'fanservice_excessive',
    label: 'Excessive Fanservice',
    polarity: 'complaint',
    dimKeys: ['cringe_risk', 'frustration_risk'],
    dealbreakerKey: 'fanservice',
    patterns: [/\b(fanservice|fan service|ecchi|panty shots|lewd)\b/i],
  },
  {
    key: 'fanservice_low',
    label: 'Low / No Fanservice',
    polarity: 'praise',
    dimKeys: ['cringe_risk', 'frustration_risk'],
    patterns: [/\b(no fanservice|zero fanservice|no fan service|not ecchi|no ecchi|clean visuals)\b/i],
  },
  {
    key: 'harem_triangle',
    label: 'Harem / Love Triangle',
    polarity: 'complaint',
    dimKeys: ['cringe_risk', 'frustration_risk'],
    dealbreakerKey: 'harem',
    patterns: [/\b(harem|love triangle|indecisive|multiple love interests|too many girls)\b/i],
  },
  {
    key: 'episodic_loop',
    label: 'Repetitive Episodic Loop',
    polarity: 'complaint',
    dimKeys: ['story_engagement', 'freshness', 'story_payoff'],
    dealbreakerKey: 'episodic_loop',
    patterns: [/\b(repetitive|problem[- ]of[- ]the[- ]week|same thing every episode|predictable|no overarching plot|status quo loop)\b/i],
  },
  {
    key: 'gore_heavy',
    label: 'Heavy Gore / Brutality',
    polarity: 'complaint',
    dimKeys: ['heaviness', 'frustration_risk'],
    dealbreakerKey: 'gore',
    patterns: [/\b(too gory|extreme violence|brutal|graphic|heavy gore|blood and guts)\b/i],
  },
  {
    key: 'incomplete',
    label: 'Incomplete / Unresolved Story',
    polarity: 'complaint',
    dimKeys: ['payoff', 'story_payoff', 'emotional_payoff'],
    dealbreakerKey: 'incomplete',
    patterns: [/\b(incomplete|open[- ]ended|never adapted|stops early|no real ending|unfinished)\b/i],
  },
  {
    key: 'tension_strong',
    label: 'Gripping Tension',
    polarity: 'praise',
    dimKeys: ['tension', 'story_engagement', 'hype_payoff'],
    patterns: [/\b(gripping|tense|suspenseful|edge[- ]of[- ]my[- ]seat|thrilling|mind[- ]bending|great twists?)\b/i],
  },
  {
    key: 'character_growth',
    label: 'Strong Character Depth',
    polarity: 'praise',
    dimKeys: ['character_depth', 'story_engagement', 'emotional_payoff'],
    patterns: [/\b(character growth|character depth|well[- ]written|deep characters|relatable|emotional depth|heartfelt|devastating|moving)\b/i],
  },
  {
    key: 'comedy_good',
    label: 'Sharp Comedy',
    polarity: 'praise',
    dimKeys: ['comedy_timing', 'freshness', 'charm'],
    patterns: [/\b(funny|hilarious|sharp comedy|great timing|laugh[- ]out[- ]loud|witty|snappy dialogue)\b/i],
  },
  {
    key: 'comedy_weak',
    label: 'Weak / Unfunny Comedy',
    polarity: 'complaint',
    dimKeys: ['comedy_timing', 'freshness', 'charm'],
    patterns: [/\b(unfunny|not funny|flat jokes|forced humor|boring comedy)\b/i],
  },
];

const VOCAB_BY_KEY = new Map(SIGNAL_VOCAB.map((v) => [v.key, v]));

const OPPOSITE_SIGNAL_KEY = {
  pacing_fast: 'pacing_slow',
  pacing_slow: 'pacing_fast',
  chemistry_strong: 'chemistry_weak',
  chemistry_weak: 'chemistry_strong',
  milestones_good: 'milestones_missing',
  milestones_missing: 'milestones_good',
  atmosphere_strong: 'atmosphere_weak',
  atmosphere_weak: 'atmosphere_strong',
  cringe_low: 'cringe_high',
  cringe_high: 'cringe_low',
  fanservice_low: 'fanservice_excessive',
  fanservice_excessive: 'fanservice_low',
  comedy_good: 'comedy_weak',
  comedy_weak: 'comedy_good',
};

function clamp(n, min, max) { return Math.max(min, Math.min(max, n)); }

function isNegated(text, matchIndex) {
  const before = text.slice(Math.max(0, matchIndex - 36), matchIndex).toLowerCase();
  return /\b(no|not|zero|without|never|lacks?|avoid(?:s|ed)?|free of)\s+(?:\w+\s+){0,2}$/.test(before);
}

/** Deterministic offline keyword/phrase lexicon — instant, zero external calls. */
export function extractLexiconSignals(anime) {
  const fields = [
    ['liked_summary', anime.liked_summary || ''],
    ['disliked_summary', anime.disliked_summary || ''],
    ['personal_notes', anime.personal_notes || ''],
  ];
  const found = new Map();
  for (const [field, rawText] of fields) {
    const text = String(rawText).trim();
    if (!text) continue;
    for (const entry of SIGNAL_VOCAB) {
      let hit = null;
      for (const pattern of entry.patterns) {
        const m = pattern.exec(text);
        if (m) { hit = m; break; }
      }
      if (!hit) continue;

      const negated = isNegated(text, hit.index);
      let resolved = entry;
      if (negated) {
        const oppKey = OPPOSITE_SIGNAL_KEY[entry.key];
        if (oppKey && VOCAB_BY_KEY.has(oppKey)) {
          // Remap negated phrases ("no confession" -> milestones_missing,
          // "no cringe" -> cringe_low, "not funny" -> comedy_weak) cleanly
          // so they never double-flip polarity or duplicate the opposite entry.
          resolved = VOCAB_BY_KEY.get(oppKey);
        } else if (entry.polarity === 'complaint' && field !== 'disliked_summary') {
          // E.g. "no harem", "not too gory" in liked_summary or personal_notes:
          // absence of a dealbreaker must never be recorded as a complaint.
          continue;
        }
      }

      // Field context is authoritative for liked_summary (+1) and disliked_summary (-1);
      // personal_notes uses the resolved signal's intrinsic polarity.
      let direction;
      if (field === 'liked_summary') direction = 1;
      else if (field === 'disliked_summary') direction = -1;
      else direction = resolved.polarity === 'praise' ? 1 : -1;

      // Guard against inverted non-paired match in disliked_summary ("not gripping")
      if (negated && !OPPOSITE_SIGNAL_KEY[entry.key] && field === 'personal_notes') {
        direction = -direction;
      }

      const key = `${resolved.key}:${field}`;
      const isDirectMatch = resolved.key === entry.key;
      const existing = found.get(key);
      // Prefer direct phrase match (e.g. "no confession") over a remapped substring match ("confession")
      if (!existing || (isDirectMatch && !existing._direct)) {
        found.set(key, {
          signal_key: resolved.key,
          label: resolved.label,
          kind: resolved.dealbreakerKey ? 'dealbreaker' : 'dim',
          direction,
          strength: 1.0,
          source_field: field,
          phrase: hit[0],
          source: 'lexicon',
          dimKeys: resolved.dimKeys,
          dealbreakerKey: resolved.dealbreakerKey || null,
          _direct: isDirectMatch,
        });
      }
    }
  }
  return [...found.values()].map(({ _direct, ...sig }) => sig);
}

/** Weighted least-squares trajectory over 1–10 episode scores (Ep 1–3 discounted). */
export function computeEpisodeStats(episodes) {
  const rated = (episodes || [])
    .filter((e) => e.rating !== null && e.rating !== undefined && Number.isFinite(Number(e.rating)))
    .map((e) => ({
      season: Number(e.season_number || 1),
      episode: Number(e.episode_number || 0),
      rating: clamp(Number(e.rating), 1, 10),
    }))
    .sort((a, b) => a.season - b.season || a.episode - b.episode);

  const count = rated.length;
  if (count === 0) {
    return {
      rated_count: 0,
      early_count: 0,
      early_only: true,
      avg: null,
      recent_avg: null,
      slope: 0,
      trend: 'none',
      confidence: 0,
      last_season: 1,
      last_episode: 0,
    };
  }

  const earlyCount = rated.filter((r) => r.season === 1 && r.episode <= 3).length;
  const earlyOnly = earlyCount === count;
  const avg = Number((rated.reduce((s, r) => s + r.rating, 0) / count).toFixed(2));
  const recent = rated.slice(-3);
  const recentAvg = Number((recent.reduce((s, r) => s + r.rating, 0) / recent.length).toFixed(2));
  const last = rated[count - 1];

  let slope = 0;
  if (count >= 2) {
    // index-weighted regression so gaps between episode numbers don't distort the trend
    let wSum = 0, xSum = 0, ySum = 0, xySum = 0, xxSum = 0;
    rated.forEach((r, idx) => {
      const w = (r.season === 1 && r.episode <= 3) ? 0.35 : 1;
      wSum += w; xSum += w * idx; ySum += w * r.rating;
      xySum += w * idx * r.rating; xxSum += w * idx * idx;
    });
    const denom = wSum * xxSum - xSum * xSum;
    if (Math.abs(denom) > 1e-6) slope = (wSum * xySum - xSum * ySum) / denom;
    slope = clamp(slope, -1.5, 1.5);
  }

  const trend = count < 2 || Math.abs(slope) < 0.12 ? 'steady' : (slope > 0 ? 'rising' : 'falling');
  const confidence = clamp((count / 6) * (earlyOnly ? 0.45 : 1), 0, 1);
  return {
    rated_count: count,
    early_count: earlyCount,
    early_only: earlyOnly,
    avg,
    recent_avg: recentAvg,
    slope: Number(slope.toFixed(3)),
    trend,
    confidence: Number(confidence.toFixed(2)),
    last_season: last.season,
    last_episode: last.episode,
  };
}

/** Forecast the next `horizon` episodes using linear trajectory + taste-dim prior. */
export function forecastRatings(anime, stats, tastePriorScore, horizon = 3) {
  const prior = clamp(Number(tastePriorScore) || 6.5, 1, 10);
  const sampleConf = stats.confidence || 0;
  // Convex weights strictly sum to 1.0 (0.35->0.85 recent_avg, 0.65->0.15 taste prior)
  const wRecent = 0.35 + 0.50 * sampleConf;
  const wPrior = 1 - wRecent;
  const base = stats.rated_count > 0
    ? clamp(stats.recent_avg * wRecent + prior * wPrior, 1, 10)
    : prior;
  const slope = clamp(stats.slope || 0, -0.9, 0.9) * sampleConf;
  const season = stats.last_season || Number(anime.current_season || 1);
  const startEpisode = Math.max(stats.last_episode || 0, Number(anime.episodes_watched || 0)) + 1;
  const maxTotal = Number(anime.episodes_total || 0) || Infinity;
  const out = [];
  for (let k = 1; k <= horizon; k += 1) {
    const episodeNumber = startEpisode + k - 1;
    if (episodeNumber > maxTotal) break;
    const dampedSlope = slope * Math.pow(0.85, k - 1);
    const predicted = clamp(base + dampedSlope * k, 1, 10);
    const band = (0.65 + 0.45 * k) * (1.15 - 0.55 * sampleConf);
    out.push({
      season_number: season,
      episode_number: episodeNumber,
      label: `S${season}E${episodeNumber}`,
      predicted: Number(predicted.toFixed(1)),
      low: Number(clamp(predicted - band, 1, 10).toFixed(1)),
      high: Number(clamp(predicted + band, 1, 10).toFixed(1)),
    });
  }
  return out;
}

/** Map signal dim keys onto the target genre's dimension keys by key or semantic role. */
export function mapSignalDimKeys(dimKeys, targetGenreKey) {
  const defs = getDimDefsForGenre(targetGenreKey);
  const direct = new Set(dimKeys || []);
  const roles = new Set((dimKeys || []).map((k) => DIM_ROLE_MAP[k] || k));
  return defs.filter((d) => direct.has(d.key) || roles.has(DIM_ROLE_MAP[d.key] || d.key)).map((d) => d.key);
}

/** Apply note-derived signal nudges to a genre's ideal dimension vector (anchors win). */
export function applySignalsToIdeal(ideal, targetGenreKey, signals, calibration, limitPerDim = 1.2, anchorBaseline = null) {
  const baseline = anchorBaseline || { ...ideal };
  const defs = getDimDefsForGenre(targetGenreKey);
  for (const s of signals || []) {
    if (s.dismissed) continue;
    const calWeight = calibration?.[s.signal_key]?.weight;
    if (calWeight !== undefined && calWeight < 0.15) continue;
    const vocab = VOCAB_BY_KEY.get(s.signal_key);
    const fieldWeight = FIELD_WEIGHTS[s.source_field] ?? 0.35;
    const effectiveStrength = fieldWeight * (calWeight !== undefined ? calWeight : 1) * (s.strength || 1);
    const keys = mapSignalDimKeys(s.dimKeys || vocab?.dimKeys || [], targetGenreKey);
    // Unified polarity math:
    // traitSign = +1 for desirable high-quality signals (pacing_fast, cringe_low), -1 for flaws (pacing_slow, cringe_high).
    // If user complains (direction=-1) about slow pacing (traitSign=-1), traitSign*direction = +1 -> raise ideal.pacing.
    // If inverted dim (cringe_risk), negate shiftSign so hating high cringe or praising low cringe BOTH lower ideal.cringe_risk.
    const traitSign = vocab?.polarity === 'complaint' ? -1 : 1;
    const dir = s.direction === -1 ? -1 : 1;
    for (const key of keys) {
      const def = defs.find((d) => d.key === key);
      if (!def) continue;
      const shiftSign = (def.inverted ? -1 : 1) * traitSign * dir;
      const delta = shiftSign * effectiveStrength * 0.55;
      const baseVal = baseline[key] ?? (def.inverted ? 2 : 8);
      ideal[key] = clamp((ideal[key] ?? baseVal) + delta, baseVal - limitPerDim, baseVal + limitPerDim);
    }
  }
  return ideal;
}

/** Rising reinforces this anime's strong dims; falling penalizes its weak dims. */
export function applyTrajectoryToIdeal(ideal, animeProfile, stats, limitPerDim = 1.2, anchorBaseline = null) {
  if (!stats || stats.rated_count === 0 || !animeProfile?.dims) return ideal;
  const genreKey = animeProfile.genreKey || detectGenreKey(animeProfile);
  const defs = getDimDefsForGenre(genreKey);
  const targetKeys = mapSignalDimKeys(defs.map((d) => d.key), genreKey);
  const baseline = anchorBaseline || { ...ideal };
  const sampleConf = stats.confidence || 0;
  const magnitude = Math.min(1, Math.abs(stats.slope || 0) * 1.25) * sampleConf * 1.6;
  if (magnitude < 0.01) return ideal;

  for (const key of targetKeys) {
    const def = defs.find((d) => d.key === key);
    if (!def) continue;
    const raw = animeProfile.dims[key];
    if (typeof raw !== 'number') continue;
    const effectiveDim = def.inverted ? 10 - raw : raw;
    const deltaFromMid = (effectiveDim - 6) / 4;
    const baseVal = baseline[key] ?? (def.inverted ? 2 : 8);
    let targetEffective = def.inverted ? 10 - (ideal[key] ?? baseVal) : (ideal[key] ?? baseVal);
    if (stats.slope > 0 && deltaFromMid > 0) targetEffective += magnitude * deltaFromMid;
    else if (stats.slope < 0 && deltaFromMid < 0) targetEffective -= magnitude * Math.abs(deltaFromMid);
    else continue;
    const next = def.inverted ? 10 - targetEffective : targetEffective;
    ideal[key] = clamp(next, baseVal - limitPerDim, baseVal + limitPerDim);
  }
  return ideal;
}

/** Collect active signals + calibration + episode ratings for a user (one query set). */
export function getSignalContext(userId) {
  if (!userId) return { byAnime: new Map(), calibration: {}, episodesByAnime: new Map(), textDealbreakers: {} };
  const all = getAnimeSignalsForUser(userId);
  const byAnime = new Map();
  const textDealbreakers = {};
  for (const row of all) {
    if (!byAnime.has(row.anime_id)) byAnime.set(row.anime_id, []);
    byAnime.get(row.anime_id).push(row);
    const vocab = VOCAB_BY_KEY.get(row.signal_key);
    if (!row.dismissed && vocab?.dealbreakerKey && row.direction === -1) {
      textDealbreakers[vocab.dealbreakerKey] = (textDealbreakers[vocab.dealbreakerKey] || 0) + 1;
    }
  }
  const calibration = getSignalCalibrationForUser(userId);
  const episodesByAnime = new Map();
  for (const ep of getAllEpisodeRatingsForUser(userId)) {
    if (!episodesByAnime.has(ep.anime_id)) episodesByAnime.set(ep.anime_id, []);
    episodesByAnime.get(ep.anime_id).push(ep);
  }
  return { byAnime, calibration, episodesByAnime, textDealbreakers };
}

/** Optional small local LLM (Ollama) or user-configured OpenAI-compatible endpoint. */
export async function callLlmForSignals(anime, settings, fewShot = []) {
  const baseUrl = String(settings.llm_base_url || '').trim().replace(/\/+$/, '');
  const model = String(settings.llm_model || '').trim();
  if (!baseUrl || !model) return null;
  const timeoutMs = clamp(Number(settings.llm_timeout_ms) || 2500, 500, 10000);
  const apiKey = String(settings.llm_api_key || '').trim();
  const useOpenAi = settings.llm_provider === 'openai' || Boolean(apiKey);

  const allowed = SIGNAL_VOCAB.map((v) => `- ${v.key}: ${v.label}`).join('\n');
  const examples = fewShot.length
    ? `\nUser calibration examples (past ratings):\n${fewShot.map((e) => `- "${e.text}" → ${e.rating}/10`).join('\n')}\n`
    : '';
  const system = `You are a compact anime-taste analyzer. Given the user's notes, return ONLY JSON: {"signals":[{"key":...,"label":...,"sentiment":"praise"|"complaint","source_field":"liked_summary"|"disliked_summary"|"personal_notes","phrase":...}]}. Use ONLY these signal keys:\n${allowed}\nReturn at most 6 signals. No markdown, no explanation.`;
  const userText = [
    `Title: ${anime.title}`,
    `What I Liked: ${anime.liked_summary || ''}`,
    `What I Didn't Like: ${anime.disliked_summary || ''}`,
    `General Notes: ${anime.personal_notes || ''}`,
  ].join('\n');

  try {
    let body;
    let url;
    const headers = { 'Content-Type': 'application/json' };
    if (useOpenAi) {
      url = `${baseUrl}/v1/chat/completions`;
      if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
      body = {
        model,
        temperature: 0.1,
        max_tokens: 320,
        messages: [{ role: 'system', content: system + examples }, { role: 'user', content: userText }],
      };
    } else {
      url = `${baseUrl}/api/generate`;
      body = {
        model,
        format: 'json',
        stream: false,
        options: { temperature: 0.1, num_predict: 320 },
        prompt: `${system}${examples}\n\n${userText}\n\nJSON:`,
      };
    }
    const res = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) return null;
    const json = await res.json();
    const raw = useOpenAi ? json?.choices?.[0]?.message?.content : json?.response;
    if (!raw) return null;
    const start = String(raw).indexOf('{');
    const end = String(raw).lastIndexOf('}');
    if (start < 0 || end <= start) return null;
    const parsed = JSON.parse(String(raw).slice(start, end + 1));
    if (!Array.isArray(parsed?.signals)) return null;
    return parsed.signals
      .filter((s) => VOCAB_BY_KEY.has(s.key))
      .slice(0, 8)
      .map((s) => {
        const vocab = VOCAB_BY_KEY.get(s.key);
        const field = ['liked_summary', 'disliked_summary', 'personal_notes'].includes(s.source_field)
          ? s.source_field
          : 'personal_notes';
        let direction = s.sentiment === 'praise' ? 1 : -1;
        if (field === 'liked_summary') direction = 1;
        if (field === 'disliked_summary') direction = -1;
        return {
          signal_key: s.key,
          label: vocab.label,
          kind: vocab.dealbreakerKey ? 'dealbreaker' : 'dim',
          direction,
          strength: 1,
          source_field: field,
          phrase: String(s.phrase || '').slice(0, 120),
          source: 'llm',
          dimKeys: vocab.dimKeys,
          dealbreakerKey: vocab.dealbreakerKey || null,
        };
      });
  } catch {
    return null;
  }
}

function buildFewShotExamples(userId, excludeAnimeId) {
  const rows = db.prepare(`
    SELECT a.liked_summary, a.disliked_summary, a.personal_notes,
           MAX(ep.rating) AS peak, MIN(ep.rating) AS low, AVG(ep.rating) AS avg_rating
    FROM anime a
    JOIN episodes_progress ep ON ep.anime_id = a.id AND ep.rating IS NOT NULL
    WHERE a.user_id = ? AND a.id != ?
    GROUP BY a.id
    ORDER BY avg_rating DESC
    LIMIT 10
  `).all(userId, excludeAnimeId);
  const flat = rows
    .map((r) => {
      const text = [r.liked_summary, r.disliked_summary, r.personal_notes].filter(Boolean).join(' / ').slice(0, 180);
      return text ? { text, rating: Number((Number(r.avg_rating)).toFixed(1)) } : null;
    })
    .filter(Boolean);
  return [...flat.slice(0, 2), ...flat.slice(-2)];
}

/**
 * Extract + persist signals for one anime. Offline lexicon always works; when
 * `allowLlm` is true and a model is configured, LLM results replace lexicon ones.
 */
export async function analyzeAnimeSignals(userId, anime, { allowLlm = false } = {}) {
  const settings = getIntegrationSettings();
  let signals = [];
  let source = 'lexicon';
  if (allowLlm && settings.llm_base_url && settings.llm_model && hasText(anime)) {
    const llmSignals = await callLlmForSignals(anime, settings, buildFewShotExamples(userId, anime.id));
    if (llmSignals && llmSignals.length > 0) {
      signals = llmSignals;
      source = 'llm';
    }
  }
  if (!signals.length) signals = extractLexiconSignals(anime);
  const calibration = getSignalCalibrationForUser(userId);
  // Filter suppressed phrases, but keep stored strength normalized at 1.0 so
  // applySignalsToIdeal applies fieldWeight and calibration.weight exactly once.
  const filtered = signals
    .filter((s) => (calibration[s.signal_key]?.weight ?? 1) >= 0.15)
    .map((s) => ({ ...s, strength: clamp(Number(s.strength || 1), 0.1, 2) }));

  // Replace cleanly across sources when LLM succeeds (avoiding UNIQUE collisions
  // between lexicon and llm rows for the same signal_key + source_field).
  replaceAnimeSignals(userId, anime.id, filtered, source, { replaceAllSources: source === 'llm' });
  for (const s of filtered) recordSignalSeen(userId, s.signal_key);
  return { source, signals: getAnimeSignalsForUser(userId, anime.id) };
}

function hasText(anime) {
  return Boolean((anime.liked_summary || '').trim() || (anime.disliked_summary || '').trim() || (anime.personal_notes || '').trim());
}

/** Dismiss a chip for this anime + down-weight its phrase globally for this user. */
export function dismissAnimeSignal(userId, animeId, signalId) {
  const row = db
    .prepare('SELECT * FROM anime_signals WHERE id = ? AND user_id = ? AND anime_id = ?')
    .get(signalId, userId, animeId);
  if (!row) return null;
  db.prepare('UPDATE anime_signals SET dismissed = 1 WHERE user_id = ? AND anime_id = ? AND signal_key = ?').run(
    userId,
    animeId,
    row.signal_key
  );
  const calib = recordSignalDismissed(userId, row.signal_key);
  return { signal_key: row.signal_key, calibration: calib };
}

export function resetSignalCalibration(userId, phraseKey = null) {
  resetSignalCalibrationForUser(userId, phraseKey);
  return getSignalCalibrationForUser(userId);
}

export { getEpisodeProgress };
