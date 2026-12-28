import {
  buildAnimeMetadataText,
  computeDeterministicSemanticVector,
  cosineSimilarity,
} from './embeddings.js';

export const DISCOVERY_INTENT_CHIPS = [
  { id: 'feel_good', label: 'Feel-Good', keywords: /\b(feel[- ]?good|cozy|wholesome|comfort|healing|iyashikei|heartwarming|uplifting)\b/i },
  { id: 'emotional', label: 'Emotional', keywords: /\b(emotional|cry|tearjerker|bittersweet|poignant|moving|heartfelt|tragic|deep)\b/i },
  { id: 'romantic', label: 'Romantic', keywords: /\b(romance|romantic|love story|couple|dating|romcom|sweetheart)\b/i },
  { id: 'atmospheric', label: 'Atmospheric', keywords: /\b(atmospheric|moody|ambient|immersive|scenic|aesthetic|melancholic|quiet)\b/i },
  { id: 'dark', label: 'Dark & Intense', keywords: /\b(dark|gritty|psychological|thriller|bleak|intense|mature|noir|seinen)\b/i },
  { id: 'funny', label: 'Funny', keywords: /\b(funny|comedy|hilarious|laugh|witty|banter|gag|humorous)\b/i },
  { id: 'short', label: 'Short (≤13 eps)', keywords: /\b(short|quick|one[- ]?season|single[- ]?cour|mini|weekend|binge|12[- ]?ep|13[- ]?ep)\b/i },
  { id: 'long', label: 'Long Journey (24+ eps)', keywords: /\b(long|epic|multi[- ]?season|saga|24\+|slow epic|big journey)\b/i },
  { id: 'completed_story', label: 'Completed Stories', keywords: /\b(completed|finished|concluded|full adaptation|not airing|ended)\b/i },
  { id: 'strong_ending', label: 'Strong Endings', keywords: /\b(strong ending|satisfying ending|great finale|closure|sticks the landing)\b/i },
  { id: 'character_focused', label: 'Character-Focused', keywords: /\b(character[- ]?focused|character[- ]?driven|great cast|chemistry|ensemble|character growth)\b/i },
  { id: 'relationship_focused', label: 'Relationship Development', keywords: /\b(relationship development|post[- ]?confession|actually date|couple growth|dating|progression)\b/i },
  { id: 'currently_airing', label: 'Currently Airing', keywords: /\b(currently airing|airing now|simulcast|this season|releasing|weekly)\b/i },
  { id: 'ready_now', label: 'Ready to Watch Now', keywords: /\b(ready|watch now|immediately|tonight|on plex|on jellyfin|on emby|local|available)\b/i },
];

/**
 * Parses a natural-language discovery prompt into positive intent chips,
 * negated avoidance terms ("no love triangles", "without harem"), and a semantic vector.
 */
export function parseNaturalLanguageDiscoveryQuery(rawQuery = '', explicitChips = []) {
  const query = String(rawQuery || '').trim();
  const chips = new Set(Array.isArray(explicitChips) ? explicitChips : []);
  const avoidTerms = [];
  let includeRewatches = /\b(rewatch|re-watch|watch again|revisit)\b/i.test(query);

  // Extract explicit negations ("no X", "without X", "not X", "avoid X")
  const negPattern = /\b(?:no|without|not|avoid|minus|zero)\s+([a-z0-9][a-z0-9\s-]{1,32}?)(?=(?:,|;|\.|and\b|with\b|but\b|$))/gi;
  let m;
  while ((m = negPattern.exec(query)) !== null) {
    const phrase = m[1].trim().toLowerCase();
    if (phrase.length >= 2) avoidTerms.push(phrase);
  }

  // Strip negated segments before matching positive intent chips so "not dark" doesn't activate "dark"!
  const cleanedPositive = query.replace(negPattern, ' ');
  for (const chip of DISCOVERY_INTENT_CHIPS) {
    if (chip.keywords.test(cleanedPositive)) {
      chips.add(chip.id);
    }
  }

  return {
    query,
    cleanedPositive: cleanedPositive.trim(),
    chips: [...chips],
    avoidTerms,
    includeRewatches,
    queryVector: cleanedPositive.trim()
      ? computeDeterministicSemanticVector(cleanedPositive)
      : null,
  };
}

/**
 * Ranks candidate anime locally against natural-language intent, mood chips,
 * negative constraints, and existing hybrid taste score.
 * Never recommends already-watched anime unless `includeRewatches` is true.
 */
export function rankByNaturalLanguageDiscovery(scoredAnimeList, { query = '', chips = [], includeRewatches = false, limit = 24 } = {}) {
  const parsed = parseNaturalLanguageDiscoveryQuery(query, chips);
  const allowWatched = Boolean(includeRewatches || parsed.includeRewatches);

  const candidates = scoredAnimeList.filter((a) => {
    if (a.watch_status === 'dropped' || a.tier === 'DROPPED') return false;
    if (!allowWatched && a.watch_status === 'completed') return false;
    return true;
  });

  const results = candidates.map((a) => {
    const metaText = buildAnimeMetadataText(a).toLowerCase();
    const genres = (a.genres || []).map((g) => String(g).toLowerCase());
    const eps = Number(a.episodes_total || 0);
    let intentBoost = 0;
    const matchedChips = [];
    const warnings = [];

    const checkChip = (chipId) => {
      switch (chipId) {
        case 'feel_good':
          if (genres.some((g) => ['slice of life', 'comedy'].includes(g)) || /\b(warm|cozy|wholesome|healing|gentle|heartwarming)\b/i.test(metaText)) {
            intentBoost += 14;
            matchedChips.push('Feel-Good');
          }
          break;
        case 'emotional':
          if (genres.includes('drama') || /\b(emotional|grief|bittersweet|moving|cathar|heartfelt|coming of age)\b/i.test(metaText)) {
            intentBoost += 14;
            matchedChips.push('Emotional');
          }
          break;
        case 'romantic':
          if (genres.includes('romance') || /\b(romance|love|couple|dating|crush)\b/i.test(metaText)) {
            intentBoost += 16;
            matchedChips.push('Romantic');
          } else {
            intentBoost -= 10;
          }
          break;
        case 'atmospheric':
          if (/\b(atmospher|quiet|scenic|journey|melanchol|mood|music|ambient|fantasy|mystery)\b/i.test(metaText)) {
            intentBoost += 13;
            matchedChips.push('Atmospheric');
          }
          break;
        case 'dark':
          if (genres.some((g) => ['thriller', 'psychological', 'horror'].includes(g)) || /\b(dark|murder|grim|survival|conspiracy|bleak|seinen)\b/i.test(metaText)) {
            intentBoost += 16;
            matchedChips.push('Dark & Intense');
          } else {
            intentBoost -= 8;
          }
          break;
        case 'funny':
          if (genres.includes('comedy') || /\b(comedy|hilarious|humor|banter|parody|witty)\b/i.test(metaText)) {
            intentBoost += 14;
            matchedChips.push('Funny');
          }
          break;
        case 'short':
          if (eps > 0 && eps <= 13) {
            intentBoost += 14;
            matchedChips.push(`Short (${eps} eps)`);
          } else if (eps > 24) {
            intentBoost -= 14;
          }
          break;
        case 'long':
          if (eps >= 24 || (a.seasons_count || 0) >= 2) {
            intentBoost += 14;
            matchedChips.push(`Long Journey (${eps || '24+'} eps)`);
          } else if (eps > 0 && eps <= 13) {
            intentBoost -= 10;
          }
          break;
        case 'completed_story':
          if (a.airing_status === 'FINISHED') {
            intentBoost += 12;
            matchedChips.push('Completed Story');
          } else if (a.airing_status === 'RELEASING' || a.airing_status === 'NOT_YET_RELEASED') {
            intentBoost -= 12;
          }
          break;
        case 'strong_ending':
          if (a.airing_status === 'FINISHED' && (Number(a.community_rating || a.anilist_score || 0) >= 7.8 || /\b(closure|original|complete|finale)\b/i.test(metaText))) {
            intentBoost += 12;
            matchedChips.push('Strong Ending');
          }
          break;
        case 'character_focused':
          if (/\b(character|chemistry|cast|friendship|ensemble|growth|coming of age|slice of life)\b/i.test(metaText)) {
            intentBoost += 13;
            matchedChips.push('Character-Focused');
          }
          break;
        case 'relationship_focused':
          if (/\b(couple|dating|girlfriend|boyfriend|relationship|married|post[- ]?confession|confess)\b/i.test(metaText)) {
            intentBoost += 16;
            matchedChips.push('Relationship Development');
          }
          break;
        case 'currently_airing':
          if (a.airing_status === 'RELEASING') {
            intentBoost += 22;
            matchedChips.push('Currently Airing');
          } else {
            intentBoost -= 20;
          }
          break;
        case 'ready_now':
          if (a.plex_available || a.jellyfin_available || a.emby_available) {
            intentBoost += 18;
            matchedChips.push('Available Locally Now');
          } else {
            intentBoost -= 12;
          }
          break;
        default:
          break;
      }
    };

    for (const c of parsed.chips) checkChip(c);

    // Semantic similarity against natural-language query
    let semanticSim = 0;
    if (parsed.queryVector) {
      const vec = computeDeterministicSemanticVector(metaText);
      semanticSim = cosineSimilarity(parsed.queryVector, vec);
      intentBoost += Math.max(-4, Math.min(20, (semanticSim - 0.08) * 55));
    }

    // Apply explicit negative constraints ("no love triangles", "without harem")
    for (const term of parsed.avoidTerms) {
      if (metaText.includes(term)) {
        intentBoost -= 24;
        warnings.push(`Contains avoided term "${term}"`);
      }
    }

    const combinedScore = Math.max(5, Math.min(99, Math.round((a.match_score || 50) * 0.65 + 35 * 0.65 + intentBoost)));
    const confidence = Math.min(98, Math.max(35, Math.round(50 + matchedChips.length * 14 + semanticSim * 45)));

    const explanation =
      matchedChips.length > 0
        ? `Matches ${matchedChips.join(' · ')} (${a.match_score || 50}% base taste fit)`
        : parsed.query
        ? `Semantically aligns with "${parsed.query}" (${a.match_score || 50}% base taste fit)`
        : a.why_it_fits || `${a.match_score || 50}% taste match`;

    return {
      ...a,
      discovery_score: combinedScore,
      nl_score: combinedScore,
      discovery_confidence: confidence,
      matched_intent_chips: matchedChips,
      nl_reasons: matchedChips.length > 0 ? matchedChips : [explanation],
      discovery_warnings: warnings,
      nl_warnings: warnings,
      discovery_explanation: explanation,
    };
  });

  results.sort((a, b) => b.discovery_score - a.discovery_score || (b.match_score || 0) - (a.match_score || 0));
  const sliced = results.slice(0, Math.max(1, Math.min(100, Number(limit) || 24)));

  return {
    query,
    parsed: {
      ...parsed,
      activeChips: parsed.chips,
      negativeKeywords: parsed.avoidTerms,
      positiveKeywords: [],
    },
    availableChips: DISCOVERY_INTENT_CHIPS.map(({ id, label }) => ({ id, label, description: label })),
    totalMatched: results.length,
    results: sliced,
    items: sliced,
  };
}
