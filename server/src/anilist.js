import { getCachedApi, setCachedApi } from './db.js';

const ANILIST_ENDPOINT = 'https://graphql.anilist.co';
const JIKAN_BASE = 'https://api.jikan.moe/v4';

const SEARCH_QUERY = `
query ($search: String, $perPage: Int) {
  Page(page: 1, perPage: $perPage) {
    media(search: $search, type: ANIME, sort: [SEARCH_MATCH, POPULARITY_DESC]) {
      id
      idMal
      title {
        romaji
        english
        native
      }
      format
      status
      seasonYear
      startDate { year month day }
      episodes
      duration
      averageScore
      genres
      coverImage {
        extraLarge
        large
      }
      bannerImage
      description(asHtml: false)
    }
  }
}
`;

const DETAILS_BY_ID_QUERY = `
query ($id: Int) {
  Media(id: $id, type: ANIME) {
    id
    idMal
    title {
      romaji
      english
      native
    }
    synonyms
    format
    status
    seasonYear
    startDate { year month day }
    episodes
    duration
    countryOfOrigin
    averageScore
    meanScore
    popularity
    genres
    tags {
      name
      rank
      category
      isMediaSpoiler
    }
    coverImage {
      extraLarge
      large
    }
    bannerImage
    description(asHtml: false)
    siteUrl
    externalLinks {
      site
      url
      language
    }
    relations {
      edges {
        relationType
        node {
          id
          type
          format
          status
          episodes
          title { romaji english }
        }
      }
    }
    characters(perPage: 12, sort: [ROLE, RELEVANCE]) {
      edges {
        role
        voiceActors(language: ENGLISH) {
          id
          name { full }
        }
      }
    }
    jpCast: characters(perPage: 6, sort: [ROLE, RELEVANCE]) {
      edges {
        voiceActors(language: JAPANESE) {
          id
        }
      }
    }
  }
}
`;

const DETAILS_BY_SEARCH_QUERY = `
query ($search: String) {
  Media(search: $search, type: ANIME) {
    id
    idMal
    title {
      romaji
      english
      native
    }
    synonyms
    format
    status
    seasonYear
    startDate { year month day }
    episodes
    duration
    countryOfOrigin
    averageScore
    meanScore
    popularity
    genres
    tags {
      name
      rank
      category
      isMediaSpoiler
    }
    coverImage {
      extraLarge
      large
    }
    bannerImage
    description(asHtml: false)
    siteUrl
    externalLinks {
      site
      url
      language
    }
    relations {
      edges {
        relationType
        node {
          id
          type
          format
          status
          episodes
          title { romaji english }
        }
      }
    }
    characters(perPage: 12, sort: [ROLE, RELEVANCE]) {
      edges {
        role
        voiceActors(language: ENGLISH) {
          id
          name { full }
        }
      }
    }
    jpCast: characters(perPage: 6, sort: [ROLE, RELEVANCE]) {
      edges {
        voiceActors(language: JAPANESE) {
          id
        }
      }
    }
  }
}
`;

let lastAniListRequest = 0;
let aniListThrottleChain = Promise.resolve();

function throttleAniList() {
  const minGap = 720; // polite rate limit (< 90 req/min)
  const slot = aniListThrottleChain.then(async () => {
    const now = Date.now();
    const wait = minGap - (now - lastAniListRequest);
    if (wait > 0) {
      await new Promise((r) => setTimeout(r, wait));
    }
    lastAniListRequest = Date.now();
  });
  aniListThrottleChain = slot.catch(() => {});
  return slot;
}

async function queryAniList(query, variables, retries = 2) {
  await throttleAniList();
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12000);
  try {
    const res = await fetch(ANILIST_ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'User-Agent': 'MoonlitAnime/3.3',
      },
      body: JSON.stringify({ query, variables }),
      signal: controller.signal,
    });

    if (res.status === 429 && retries > 0) {
      const retryAfter = Number(res.headers.get('Retry-After') || 3);
      await new Promise((r) => setTimeout(r, Math.min(retryAfter, 10) * 1000));
      return queryAniList(query, variables, retries - 1);
    }

    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new Error(`AniList HTTP ${res.status}: ${text.slice(0, 200)}`);
    }

    const json = await res.json();
    if (json.errors?.length && !json.data) {
      throw new Error(`AniList GraphQL error: ${json.errors[0].message}`);
    }
    return json.data;
  } finally {
    clearTimeout(timeout);
  }
}

function cleanDescription(desc) {
  if (!desc) return '';
  return desc
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/?[^>]+(>|$)/g, '')
    .replace(/&mdash;/g, '—')
    .replace(/&ndash;/g, '–')
    .replace(/&hellip;/g, '…')
    .replace(/&rsquo;|&#039;|&apos;/g, "'")
    .replace(/&lsquo;/g, "'")
    .replace(/&ldquo;|&rdquo;|&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/&nbsp;/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function detectDubStatus(media) {
  const englishVAs = new Set();
  for (const edge of media.characters?.edges || []) {
    for (const va of edge.voiceActors || []) {
      if (va?.id) englishVAs.add(va.id);
    }
  }

  const japaneseVAs = new Set();
  for (const edge of media.jpCast?.edges || []) {
    for (const va of edge.voiceActors || []) {
      if (va?.id) japaneseVAs.add(va.id);
    }
  }

  if (englishVAs.size >= 1) {
    return {
      dub_status: 'available',
      dub_source: `Verified via AniList (${englishVAs.size} English voice actor${englishVAs.size === 1 ? '' : 's'} listed)`,
    };
  }

  if (media.status === 'NOT_YET_RELEASED') {
    return {
      dub_status: 'unknown',
      dub_source: 'Not yet released',
    };
  }

  if (japaneseVAs.size >= 2 && media.status === 'FINISHED') {
    return {
      dub_status: 'sub_only',
      dub_source: 'Japanese voice cast verified on AniList; no English dub cast listed',
    };
  }

  return {
    dub_status: 'unknown',
    dub_source: 'Dub availability unverified',
  };
}

function estimateSeasons(media) {
  if (media.format === 'MOVIE') return 1;
  let tvSeasons = 1;
  for (const edge of media.relations?.edges || []) {
    if (
      (edge.relationType === 'SEQUEL' || edge.relationType === 'PREQUEL') &&
      edge.node?.type === 'ANIME' &&
      edge.node?.format === 'TV'
    ) {
      tvSeasons += 1;
    }
  }
  return tvSeasons;
}

function mapFormat(format) {
  if (!format) return 'UNKNOWN';
  const upper = String(format).toUpperCase();
  if (upper === 'TV_SHORT') return 'TV';
  if (['TV', 'MOVIE', 'OVA', 'ONA', 'SPECIAL'].includes(upper)) return upper;
  return 'UNKNOWN';
}

function mapLanguage(country) {
  if (country === 'JP') return 'Japanese';
  if (country === 'CN') return 'Chinese';
  if (country === 'KR') return 'Korean';
  return country || 'Japanese';
}

export function normalizeAniListMedia(media) {
  if (!media) return null;
  const { dub_status, dub_source } = detectDubStatus(media);

  const primaryTitle = media.title?.english || media.title?.romaji || media.title?.native || 'Untitled';
  const altSet = new Set();
  if (media.title?.romaji && media.title.romaji !== primaryTitle) altSet.add(media.title.romaji);
  if (media.title?.english && media.title.english !== primaryTitle) altSet.add(media.title.english);
  if (media.title?.native && media.title.native !== primaryTitle) altSet.add(media.title.native);
  for (const syn of media.synonyms || []) {
    if (syn && syn !== primaryTitle) altSet.add(syn);
  }

  const tags = (media.tags || [])
    .filter((t) => !t.isMediaSpoiler && t.rank >= 40)
    .slice(0, 18)
    .map((t) => ({ name: t.name, rank: t.rank, category: t.category || '' }));

  const links = {};
  if (media.siteUrl) links.anilist = media.siteUrl;
  if (media.idMal) links.mal = `https://myanimelist.net/anime/${media.idMal}`;
  for (const l of media.externalLinks || []) {
    if (l.site && l.url && !links[l.site.toLowerCase()]) {
      links[l.site.toLowerCase()] = l.url;
    }
  }

  const year = media.seasonYear || media.startDate?.year || null;
  let releaseDate = null;
  if (media.startDate?.year) {
    const m = String(media.startDate.month || 1).padStart(2, '0');
    const d = String(media.startDate.day || 1).padStart(2, '0');
    releaseDate = `${media.startDate.year}-${m}-${d}`;
  }

  return {
    title: primaryTitle,
    alt_titles: Array.from(altSet),
    format: mapFormat(media.format),
    airing_status: media.status || 'UNKNOWN',
    release_year: year,
    release_date: releaseDate,
    episodes_total: media.episodes || null,
    seasons_count: estimateSeasons(media),
    runtime_min: media.duration || null,
    genres: media.genres || [],
    tags,
    synopsis: cleanDescription(media.description),
    poster_url: media.coverImage?.extraLarge || media.coverImage?.large || null,
    banner_url: media.bannerImage || null,
    dub_status,
    dub_source,
    original_language: mapLanguage(media.countryOfOrigin),
    anilist_id: media.id || null,
    mal_id: media.idMal || null,
    anilist_score: media.averageScore ? Number((media.averageScore / 10).toFixed(1)) : null,
    mal_score: null,
    external_links: links,
  };
}

export async function fetchJikanScoreOptional(malId) {
  if (!malId) return null;
  const cacheKey = `jikan:score:${malId}`;
  const cached = getCachedApi(cacheKey);
  if (cached !== null) return cached;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 2500);
  try {
    const res = await fetch(`${JIKAN_BASE}/anime/${malId}`, {
      headers: { 'User-Agent': 'AnimeCompass/1.0' },
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const json = await res.json();
    const score = json?.data?.score ?? null;
    if (score !== null) {
      setCachedApi(cacheKey, 'jikan', score);
    }
    return score;
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

export async function searchExternalAnime(query, limit = 10) {
  const trimmed = String(query || '').trim();
  if (!trimmed) return [];

  const cacheKey = `anilist:search:${trimmed.toLowerCase()}:${limit}`;
  const cached = getCachedApi(cacheKey, 24 * 60 * 60 * 1000);
  if (cached) return cached;

  const data = await queryAniList(SEARCH_QUERY, { search: trimmed, perPage: limit });
  const results = (data?.Page?.media || []).map((m) => ({
    anilist_id: m.id,
    mal_id: m.idMal || null,
    title: m.title?.english || m.title?.romaji || m.title?.native || 'Untitled',
    romaji_title: m.title?.romaji || null,
    native_title: m.title?.native || null,
    format: mapFormat(m.format),
    airing_status: m.status || 'UNKNOWN',
    release_year: m.seasonYear || m.startDate?.year || null,
    episodes_total: m.episodes || null,
    anilist_score: m.averageScore ? Number((m.averageScore / 10).toFixed(1)) : null,
    genres: m.genres || [],
    poster_url: m.coverImage?.extraLarge || m.coverImage?.large || null,
    banner_url: m.bannerImage || null,
    synopsis: cleanDescription(m.description).slice(0, 260),
  }));

  setCachedApi(cacheKey, 'anilist', results);
  return results;
}

export async function fetchExternalAnimeDetailsById(anilistId) {
  const idNum = Number(anilistId);
  if (!idNum) throw new Error('Invalid AniList ID');

  const cacheKey = `anilist:details:id:${idNum}`;
  const cached = getCachedApi(cacheKey);
  if (cached) return cached;

  const data = await queryAniList(DETAILS_BY_ID_QUERY, { id: idNum });
  const normalized = normalizeAniListMedia(data?.Media);
  if (!normalized) return null;

  if (normalized.mal_id) {
    const malScore = await fetchJikanScoreOptional(normalized.mal_id);
    if (malScore) normalized.mal_score = malScore;
  }

  setCachedApi(cacheKey, 'anilist', normalized);
  return normalized;
}

export async function fetchExternalAnimeDetailsByTitle(title) {
  const trimmed = String(title || '').trim();
  if (!trimmed) return null;

  const cacheKey = `anilist:details:title:${trimmed.toLowerCase()}`;
  const cached = getCachedApi(cacheKey);
  if (cached) return cached;

  const data = await queryAniList(DETAILS_BY_SEARCH_QUERY, { search: trimmed });
  const normalized = normalizeAniListMedia(data?.Media);
  if (!normalized) return null;

  setCachedApi(cacheKey, 'anilist', normalized);
  return normalized;
}
