import { fetchWithMetadataCache, rateLimitedFetch } from './metadata/cache.js';

const ANILIST_ENDPOINT = process.env.ANILIST_ENDPOINT || 'https://graphql.anilist.co';
const JIKAN_BASE = process.env.JIKAN_BASE || 'https://api.jikan.moe/v4';

const SEARCH_QUERY = `
query ($search: String, $perPage: Int) {
  Page(page: 1, perPage: $perPage) {
    media(search: $search, type: ANIME, sort: [SEARCH_MATCH, POPULARITY_DESC]) {
      id
      idMal
      title { romaji english native }
      format
      status
      season
      seasonYear
      startDate { year month day }
      episodes
      duration
      averageScore
      genres
      coverImage { extraLarge large }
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
    title { romaji english native }
    synonyms
    format
    status
    season
    seasonYear
    startDate { year month day }
    episodes
    duration
    countryOfOrigin
    averageScore
    meanScore
    popularity
    genres
    tags { name rank category isMediaSpoiler }
    coverImage { extraLarge large }
    bannerImage
    description(asHtml: false)
    siteUrl
    externalLinks { site url language }
    nextAiringEpisode { airingAt episode timeUntilAiring }
    relations {
      edges {
        relationType
        node {
          id
          idMal
          type
          format
          status
          episodes
          seasonYear
          title { romaji english }
        }
      }
    }
    characters(perPage: 12, sort: [ROLE, RELEVANCE]) {
      edges {
        role
        voiceActors(language: ENGLISH) { id name { full } }
      }
    }
    jpCast: characters(perPage: 6, sort: [ROLE, RELEVANCE]) {
      edges {
        voiceActors(language: JAPANESE) { id }
      }
    }
  }
}
`;

const DETAILS_BY_MAL_QUERY = `
query ($idMal: Int) {
  Media(idMal: $idMal, type: ANIME) {
    id
    idMal
    title { romaji english native }
    synonyms
    format
    status
    season
    seasonYear
    startDate { year month day }
    episodes
    duration
    countryOfOrigin
    averageScore
    meanScore
    popularity
    genres
    tags { name rank category isMediaSpoiler }
    coverImage { extraLarge large }
    bannerImage
    description(asHtml: false)
    siteUrl
    externalLinks { site url language }
    nextAiringEpisode { airingAt episode timeUntilAiring }
    relations {
      edges {
        relationType
        node {
          id
          idMal
          type
          format
          status
          episodes
          seasonYear
          title { romaji english }
        }
      }
    }
    characters(perPage: 12, sort: [ROLE, RELEVANCE]) {
      edges {
        role
        voiceActors(language: ENGLISH) { id name { full } }
      }
    }
    jpCast: characters(perPage: 6, sort: [ROLE, RELEVANCE]) {
      edges {
        voiceActors(language: JAPANESE) { id }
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
    title { romaji english native }
    synonyms
    format
    status
    season
    seasonYear
    startDate { year month day }
    episodes
    duration
    countryOfOrigin
    averageScore
    meanScore
    popularity
    genres
    tags { name rank category isMediaSpoiler }
    coverImage { extraLarge large }
    bannerImage
    description(asHtml: false)
    siteUrl
    externalLinks { site url language }
    nextAiringEpisode { airingAt episode timeUntilAiring }
    relations {
      edges {
        relationType
        node {
          id
          idMal
          type
          format
          status
          episodes
          seasonYear
          title { romaji english }
        }
      }
    }
    characters(perPage: 12, sort: [ROLE, RELEVANCE]) {
      edges {
        role
        voiceActors(language: ENGLISH) { id name { full } }
      }
    }
    jpCast: characters(perPage: 6, sort: [ROLE, RELEVANCE]) {
      edges {
        voiceActors(language: JAPANESE) { id }
      }
    }
  }
}
`;

const SEASONAL_CHART_QUERY = `
query ($season: MediaSeason, $seasonYear: Int, $page: Int, $perPage: Int) {
  Page(page: $page, perPage: $perPage) {
    media(season: $season, seasonYear: $seasonYear, type: ANIME, sort: [POPULARITY_DESC, SCORE_DESC]) {
      id
      idMal
      title { romaji english native }
      format
      status
      season
      seasonYear
      startDate { year month day }
      episodes
      averageScore
      popularity
      genres
      tags { name rank isMediaSpoiler }
      coverImage { extraLarge large }
      bannerImage
      description(asHtml: false)
      nextAiringEpisode { airingAt episode timeUntilAiring }
    }
  }
}
`;

export async function queryAniList(query, variables) {
  const res = await rateLimitedFetch(
    'anilist',
    ANILIST_ENDPOINT,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'User-Agent': 'MoonlitAnime/5.0',
      },
      body: JSON.stringify({ query, variables }),
    },
    { maxRetries: 2, timeoutMs: 12000 }
  );

  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`AniList HTTP ${res.status}: ${text.slice(0, 200)}`);
  }

  const json = await res.json();
  if (json.errors?.length && !json.data) {
    throw new Error(`AniList GraphQL error: ${json.errors[0].message}`);
  }
  return json.data;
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

  const relations = (media.relations?.edges || [])
    .filter((e) => e?.node?.type === 'ANIME')
    .map((e) => ({
      relationType: e.relationType,
      anilist_id: e.node.id,
      mal_id: e.node.idMal || null,
      format: mapFormat(e.node.format),
      status: e.node.status,
      episodes: e.node.episodes || null,
      year: e.node.seasonYear || null,
      title: e.node.title?.english || e.node.title?.romaji || '',
    }));

  return {
    title: primaryTitle,
    romaji_title: media.title?.romaji || null,
    native_title: media.title?.native || null,
    alt_titles: Array.from(altSet),
    format: mapFormat(media.format),
    airing_status: media.status || 'UNKNOWN',
    season_name: media.season && year ? `${media.season} ${year}` : null,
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
    next_airing_at: media.nextAiringEpisode?.airingAt
      ? new Date(media.nextAiringEpisode.airingAt * 1000).toISOString()
      : null,
    next_airing_episode: media.nextAiringEpisode?.episode || null,
    external_links: links,
    relations,
  };
}

export async function fetchJikanScoreOptional(malId) {
  if (!malId) return null;
  const cacheKey = `jikan:score:${malId}`;
  try {
    const { data } = await fetchWithMetadataCache({
      cacheKey,
      provider: 'jikan',
      ttlMs: 7 * 24 * 60 * 60 * 1000,
      backgroundRefreshJob: { action: 'jikan_score', malId: Number(malId) },
      fetcher: async () => {
        const res = await rateLimitedFetch(
          'jikan',
          `${JIKAN_BASE}/anime/${malId}`,
          { headers: { 'User-Agent': 'MoonlitAnime/5.0' } },
          { maxRetries: 1, timeoutMs: 3500 }
        );
        if (!res.ok) return null;
        const json = await res.json();
        return json?.data?.score ?? null;
      },
    });
    return data ?? null;
  } catch {
    return null;
  }
}

export async function searchExternalAnime(query, limit = 10) {
  const trimmed = String(query || '').trim();
  if (!trimmed) return [];
  const cacheKey = `anilist:search:${trimmed.toLowerCase()}:${limit}`;

  const { data } = await fetchWithMetadataCache({
    cacheKey,
    provider: 'anilist',
    ttlMs: 24 * 60 * 60 * 1000,
    backgroundRefreshJob: { action: 'search', query: trimmed, limit },
    fetcher: async () => {
      const resp = await queryAniList(SEARCH_QUERY, { search: trimmed, perPage: limit });
      return (resp?.Page?.media || []).map((m) => ({
        anilist_id: m.id,
        mal_id: m.idMal || null,
        title: m.title?.english || m.title?.romaji || m.title?.native || 'Untitled',
        romaji_title: m.title?.romaji || null,
        native_title: m.title?.native || null,
        format: mapFormat(m.format),
        airing_status: m.status || 'UNKNOWN',
        season_name: m.season && m.seasonYear ? `${m.season} ${m.seasonYear}` : null,
        release_year: m.seasonYear || m.startDate?.year || null,
        episodes_total: m.episodes || null,
        anilist_score: m.averageScore ? Number((m.averageScore / 10).toFixed(1)) : null,
        genres: m.genres || [],
        poster_url: m.coverImage?.extraLarge || m.coverImage?.large || null,
        banner_url: m.bannerImage || null,
        synopsis: cleanDescription(m.description).slice(0, 260),
      }));
    },
  });
  return Array.isArray(data) ? data : [];
}

export async function fetchExternalAnimeDetailsById(anilistId, { forceRefresh = false } = {}) {
  const idNum = Number(anilistId);
  if (!idNum) throw new Error('Invalid AniList ID');
  const cacheKey = `anilist:details:id:${idNum}`;

  const { data } = await fetchWithMetadataCache({
    cacheKey,
    provider: 'anilist',
    ttlMs: 3 * 24 * 60 * 60 * 1000,
    forceRefresh,
    backgroundRefreshJob: { action: 'details_id', anilistId: idNum },
    fetcher: async () => {
      const resp = await queryAniList(DETAILS_BY_ID_QUERY, { id: idNum });
      const normalized = normalizeAniListMedia(resp?.Media);
      if (!normalized) return null;
      if (normalized.mal_id) {
        const malScore = await fetchJikanScoreOptional(normalized.mal_id);
        if (malScore) normalized.mal_score = malScore;
      }
      return normalized;
    },
  });
  return data;
}

export async function fetchExternalAnimeDetailsByMalId(malId) {
  const idNum = Number(malId);
  if (!idNum) return null;
  const cacheKey = `anilist:details:mal:${idNum}`;
  const { data } = await fetchWithMetadataCache({
    cacheKey,
    provider: 'anilist',
    ttlMs: 7 * 24 * 60 * 60 * 1000,
    backgroundRefreshJob: { action: 'details_mal', malId: idNum },
    fetcher: async () => {
      const resp = await queryAniList(DETAILS_BY_MAL_QUERY, { idMal: idNum });
      const normalized = normalizeAniListMedia(resp?.Media);
      if (!normalized) return null;
      const malScore = await fetchJikanScoreOptional(idNum);
      if (malScore) normalized.mal_score = malScore;
      return normalized;
    },
  });
  return data;
}

export async function fetchExternalAnimeDetailsByTitle(title, yearHint = null) {
  const trimmed = String(title || '').trim();
  if (!trimmed) return null;
  const cacheKey = `anilist:details:title:${trimmed.toLowerCase()}${yearHint ? `:${yearHint}` : ''}`;

  const { data } = await fetchWithMetadataCache({
    cacheKey,
    provider: 'anilist',
    ttlMs: 7 * 24 * 60 * 60 * 1000,
    backgroundRefreshJob: { action: 'details_title', title: trimmed, yearHint },
    fetcher: async () => {
      const resp = await queryAniList(DETAILS_BY_SEARCH_QUERY, { search: trimmed });
      return normalizeAniListMedia(resp?.Media);
    },
  });
  return data;
}

export function getCurrentAnimeSeason(date = new Date()) {
  const month = date.getUTCMonth() + 1;
  const year = date.getUTCFullYear();
  if (month <= 3) return { season: 'WINTER', year };
  if (month <= 6) return { season: 'SPRING', year };
  if (month <= 9) return { season: 'SUMMER', year };
  return { season: 'FALL', year };
}

export async function fetchSeasonalChart({ season, year, perPage = 40, forceRefresh = false } = {}) {
  const fallback = getCurrentAnimeSeason();
  const cleanSeason = ['WINTER', 'SPRING', 'SUMMER', 'FALL'].includes(String(season || '').toUpperCase())
    ? String(season).toUpperCase()
    : fallback.season;
  const cleanYear = Number(year) >= 1970 && Number(year) <= 2035 ? Number(year) : fallback.year;
  const cacheKey = `anilist:seasonal:${cleanYear}:${cleanSeason}:${perPage}`;

  try {
    const { data, stale, source, error } = await fetchWithMetadataCache({
      cacheKey,
      provider: 'anilist',
      ttlMs: 6 * 60 * 60 * 1000,
      staleWindowMs: 14 * 24 * 60 * 60 * 1000,
      forceRefresh,
      backgroundRefreshJob: { action: 'seasonal_chart', season: cleanSeason, year: cleanYear, perPage },
      fetcher: async () => {
        const resp = await queryAniList(SEASONAL_CHART_QUERY, {
          season: cleanSeason,
          seasonYear: cleanYear,
          page: 1,
          perPage,
        });
        return (resp?.Page?.media || []).map((m) => ({
          anilist_id: m.id,
          mal_id: m.idMal || null,
          title: m.title?.english || m.title?.romaji || m.title?.native || 'Untitled',
          romaji_title: m.title?.romaji || null,
          format: mapFormat(m.format),
          airing_status: m.status || 'UNKNOWN',
          season: m.season || cleanSeason,
          release_year: m.seasonYear || cleanYear,
          episodes_total: m.episodes || null,
          anilist_score: m.averageScore ? Number((m.averageScore / 10).toFixed(1)) : null,
          popularity: m.popularity || 0,
          genres: m.genres || [],
          tags: (m.tags || []).filter((t) => !t.isMediaSpoiler).slice(0, 10),
          poster_url: m.coverImage?.extraLarge || m.coverImage?.large || null,
          banner_url: m.bannerImage || null,
          synopsis: cleanDescription(m.description).slice(0, 320),
          next_airing_at: m.nextAiringEpisode?.airingAt
            ? new Date(m.nextAiringEpisode.airingAt * 1000).toISOString()
            : null,
          next_airing_episode: m.nextAiringEpisode?.episode || null,
        }));
      },
    });
    return {
      season: cleanSeason,
      year: cleanYear,
      items: Array.isArray(data) ? data : [],
      stale: Boolean(stale),
      cacheSource: source,
      warning: error || null,
    };
  } catch (err) {
    // Graceful degradation: never crash page rendering when AniList is rate-limited
    return {
      season: cleanSeason,
      year: cleanYear,
      items: [],
      stale: true,
      cacheSource: 'degraded_empty',
      warning: `AniList temporarily unavailable (${err.message}). Showing local tracked titles only.`,
    };
  }
}

export async function runMetadataRefreshJob(payload) {
  if (payload.action === 'details_id' && payload.anilistId) {
    return fetchExternalAnimeDetailsById(payload.anilistId, { forceRefresh: true });
  }
  if (payload.action === 'details_mal' && payload.malId) {
    return fetchExternalAnimeDetailsByMalId(payload.malId);
  }
  if (payload.action === 'details_title' && payload.title) {
    return fetchExternalAnimeDetailsByTitle(payload.title, payload.yearHint);
  }
  if (payload.action === 'seasonal_chart') {
    return fetchSeasonalChart({
      season: payload.season,
      year: payload.year,
      perPage: payload.perPage || 40,
      forceRefresh: true,
    });
  }
  if (payload.action === 'jikan_score' && payload.malId) {
    return fetchJikanScoreOptional(payload.malId);
  }
  if (payload.action === 'search' && payload.query) {
    return searchExternalAnime(payload.query, payload.limit || 10);
  }
  return { skipped: true };
}
