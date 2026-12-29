// Captures the v6.0.0 README flagship screenshots using real AniList posters/metadata
// and clean local mock homelab services (zero personal data or private IPs).
//
// Run from moonlit-anime folder:
//   node make-screenshots.mjs [--skip-build]
//
// Needs Node 24+, internet access (for AniList artwork), and Microsoft Edge (or BROWSER_CHANNEL=chrome).
import { execSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const skipBuild = process.argv.includes('--skip-build');

// Curated showcase library by AniList ID (fetched in 1 fast GraphQL batch!)
const SHOWS = [
  {
    anilistId: 154587, // Frieren: Beyond Journey's End
    tier: 'S',
    status: 'completed',
    rating: 9.8,
    watched: 28,
    rewatches: 2,
    liked: 'Contemplative pacing, bittersweet emotional resonance, gorgeous Evan Call soundtrack, and earned character warmth.',
    disliked: 'First-class mage exam arc slows down slightly around episode 19 before roaring back.',
    relationship: 'Frieren, Fern, and Stark grow organically through quiet travel moments rather than forced drama.',
    notes: 'My gold standard for atmospheric fantasy. Every rewatch reveals subtle foreshadowing from Himmel.',
    subRatings: { story: 9.5, characters: 10, pacing: 9.5, emotional_impact: 10, animation: 9.5, soundtrack: 10, ending: 9.5 },
    episodeRatings: [[1, 10], [2, 9], [3, 9], [4, 9], [10, 10], [14, 10], [26, 10], [28, 10]],
  },
  {
    anilistId: 124080, // Horimiya
    tier: 'S',
    status: 'completed',
    rating: 9.4,
    watched: 13,
    rewatches: 1,
    liked: 'Refreshingly honest early confession with genuine post-confession relationship growth and zero artificial love-triangle stalling.',
    disliked: 'Second half shifts focus toward side couples a bit abruptly.',
    relationship: 'Hori and Miyamura communicate like real people and actually spend the season growing together.',
    notes: 'Exactly the kind of romance execution I want recommended more often.',
    subRatings: { story: 9.0, characters: 9.5, pacing: 9.5, emotional_impact: 9.5, animation: 9.0, soundtrack: 8.5, ending: 9.5 },
    episodeRatings: [[1, 9], [4, 10], [7, 10], [13, 9]],
  },
  {
    anilistId: 125367, // Kaguya-sama: Love is War -Ultra Romantic-
    tier: 'S',
    status: 'completed',
    rating: 9.6,
    watched: 13,
    liked: 'Razor-sharp comedic timing paired with a genuinely moving romantic payoff that respects every setup from Seasons 1 and 2.',
    disliked: 'Almost nothing — peak rom-com craftsmanship.',
    subRatings: { story: 9.5, characters: 10, pacing: 9.5, emotional_impact: 9.5, animation: 9.5, soundtrack: 9.0, ending: 10 },
  },
  {
    anilistId: 124194, // Fruits Basket: The Final
    tier: 'S',
    status: 'completed',
    rating: 9.5,
    watched: 13,
    liked: 'Cathartic emotional closure for every single character arc with unforgettable voice acting.',
    disliked: 'Some dramatic monologues run slightly heavy back-to-back.',
  },
  {
    anilistId: 161645, // The Apothecary Diaries
    tier: 'A+',
    status: 'watching',
    rating: 9.2,
    watched: 16,
    liked: 'Maomao is an endlessly charismatic detective lead; episodic palace mysteries weave neatly into an overarching court intrigue.',
    disliked: 'Occasional info-dump pacing during side court politics.',
    relationship: 'Witty push-and-pull banter between Maomao and Jinshi never feels cheap.',
    notes: 'Currently watching S1 on Plex — crisp 1080p Dual Audio.',
    episodeRatings: [[1, 9], [2, 9], [3, 9], [4, 8], [5, 9], [12, 10], [15, 9], [16, 9]],
  },
  {
    anilistId: 140960, // SPY x FAMILY
    tier: 'A+',
    status: 'completed',
    rating: 8.9,
    watched: 12,
    liked: 'Effortless comfort-watch charm, expressive comedy, and endearing found-family chemistry.',
  },
  {
    anilistId: 132405, // My Dress-Up Darling
    tier: 'A+',
    status: 'completed',
    rating: 8.8,
    watched: 12,
    liked: 'Genuine enthusiasm for cosplay craft paired with warm, supportive chemistry between Gojo and Marin.',
  },
  {
    anilistId: 20665, // Your Lie in April
    tier: 'A+',
    status: 'completed',
    rating: 9.0,
    watched: 22,
    liked: 'Devastating classical music performances and heartfelt coming-of-age grief arc.',
  },
  {
    anilistId: 101348, // Vinland Saga
    tier: 'A',
    status: 'completed',
    rating: 9.1,
    watched: 24,
    liked: 'Askeladd is one of anime’s finest morally grey antagonists; brutal historical worldbuilding with real thematic weight.',
  },
  {
    anilistId: 130003, // Bocchi the Rock!
    tier: 'A',
    status: 'completed',
    rating: 9.0,
    watched: 12,
    liked: 'Inventive mixed-media visual gags, hilarious social-anxiety comedy, and killer live-house music.',
  },
  {
    anilistId: 4224, // Toradora!
    tier: 'A',
    status: 'completed',
    rating: 8.6,
    watched: 25,
    liked: 'Classic slow-burn character growth with a memorable Christmas Eve turning point.',
  },
  {
    anilistId: 16498, // Attack on Titan
    tier: 'B',
    status: 'completed',
    rating: 8.2,
    watched: 25,
    liked: 'Relentless kinetic ODM gear animation and hook-heavy mystery setup.',
  },
  {
    anilistId: 101922, // Demon Slayer
    tier: 'B',
    status: 'completed',
    rating: 8.0,
    watched: 26,
    liked: 'Jaw-dropping ufotable visuals and crisp fight choreography.',
    disliked: 'Loud slapstick screaming disrupts tension in early arcs.',
  },
  {
    anilistId: 11757, // Sword Art Online
    tier: 'C',
    status: 'completed',
    rating: 6.5,
    watched: 25,
    liked: 'Fun Aincrad premise and great Yuki Kajiura OST.',
    disliked: 'Rushed time-skips and uneven second-half villain writing.',
  },
  {
    anilistId: 141911, // Skip and Loafer
    tier: null,
    status: 'wishlist',
    rating: null,
    watched: 0,
  },
  {
    anilistId: 9253, // Steins;Gate
    tier: null,
    status: 'wishlist',
    rating: null,
    watched: 0,
  },
  {
    anilistId: 153518, // Delicious in Dungeon
    tier: null,
    status: 'wishlist',
    rating: null,
    watched: 0,
  },
  {
    anilistId: 21827, // Violet Evergarden
    tier: null,
    status: 'wishlist',
    rating: null,
    watched: 0,
  },
  {
    anilistId: 166794, // A Sign of Affection
    tier: null,
    status: 'wishlist',
    rating: null,
    watched: 0,
  },
  {
    anilistId: 153152, // The Dangers in My Heart
    tier: null,
    status: 'watching',
    rating: 8.9,
    watched: 7,
    liked: 'Surprisingly sweet and thoughtful middle-school romance with steady episode-by-episode character maturity.',
    episodeRatings: [[1, 8], [2, 8], [3, 9], [4, 9], [5, 9], [6, 9], [7, 10]],
  },
  {
    anilistId: 171018, // DAN DA DAN
    tier: null,
    status: 'watching',
    rating: 9.1,
    watched: 6,
    liked: 'Wild Science SARU sakuga, electric color palettes, and hilarious Momo/Okarun banter.',
    episodeRatings: [[1, 9], [2, 9], [3, 8], [4, 10], [5, 9], [6, 9]],
  },
  {
    anilistId: 21, // ONE PIECE (currently airing -> populates Calendar)
    tier: null,
    status: 'watching',
    rating: 9.0,
    watched: 12,
  },
  {
    anilistId: 235, // Case Closed (currently airing -> populates Calendar)
    tier: null,
    status: 'watching',
    rating: 8.4,
    watched: 8,
  },
];

const root = process.cwd();
const out = path.join(root, 'docs', 'screenshots');
const port = 3999;
const base = `http://127.0.0.1:${port}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const run = (cmd, cwd) => execSync(cmd, { cwd, stdio: 'inherit' });

if (!fs.existsSync(path.join(root, 'client', 'src', 'pages', 'MediaCenterPage.tsx'))) {
  console.error('Run this inside the moonlit-anime root directory.');
  process.exit(1);
}

if (!skipBuild || !fs.existsSync(path.join(root, 'client', 'dist', 'index.html'))) {
  console.log('Building frontend...');
  run('npm run build', path.join(root, 'client'));
}

// Install playwright-core once in a stable temp dir (reused across runs to save time)
const pwDir = path.join(os.tmpdir(), 'moonlit-playwright-cache');
fs.mkdirSync(pwDir, { recursive: true });
if (!fs.existsSync(path.join(pwDir, 'node_modules', 'playwright-core'))) {
  console.log('Installing playwright-core into temp cache...');
  run('npm init -y', pwDir);
  run('npm install playwright-core@1.59.1', pwDir);
}
const { chromium } = createRequire(path.join(pwDir, 'package.json'))('playwright-core');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'moonlit-v6-shots-'));

function startMockServer(handler) {
  return new Promise((resolve) => {
    const srv = http.createServer(async (req, res) => {
      const chunks = [];
      for await (const c of req) chunks.push(c);
      const rawBody = Buffer.concat(chunks).toString('utf-8');
      let body = null;
      try { body = rawBody ? JSON.parse(rawBody) : null; } catch { body = rawBody; }
      const urlObj = new URL(req.url, 'http://127.0.0.1');
      try {
        await handler(req, res, { url: urlObj, body, rawBody });
      } catch (err) {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: err.message }));
      }
    });
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      resolve({
        port: addr.port,
        baseUrl: `http://127.0.0.1:${addr.port}`,
        close: () => new Promise((r) => srv.close(() => r())),
      });
    });
  });
}

async function fetchAniListBatch(ids) {
  const query = `
    query ($ids: [Int]) {
      Page(page: 1, perPage: 50) {
        media(id_in: $ids, type: ANIME) {
          id
          idMal
          title { romaji english native }
          synonyms
          format
          status
          episodes
          seasonYear
          startDate { year }
          averageScore
          genres
          tags { name rank isMediaSpoiler }
          description(asHtml: false)
          coverImage { extraLarge large }
          bannerImage
          studios(isMain: true) { nodes { name } }
          siteUrl
          nextAiringEpisode { episode airingAt }
        }
      }
    }
  `;
  const res = await fetch('https://graphql.anilist.co', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ query, variables: { ids } }),
  });
  if (!res.ok) throw new Error(`AniList batch returned HTTP ${res.status}`);
  const data = await res.json();
  const map = new Map();
  for (const m of data?.data?.Page?.media || []) {
    const cleanSynopsis = String(m.description || '').replace(/<[^>]+>/g, '').replace(/\n{3,}/g, '\n\n').trim();
    const title = m.title?.english || m.title?.romaji || m.title?.native || `Anime ${m.id}`;
    const altTitles = [...new Set([m.title?.romaji, m.title?.english, m.title?.native, ...(m.synonyms || [])].filter(Boolean))];
    map.set(m.id, {
      anilist_id: m.id,
      mal_id: m.idMal || null,
      title,
      alt_titles: altTitles,
      format: m.format || 'TV',
      airing_status: m.status || 'FINISHED',
      episodes_total: m.episodes || null,
      release_year: m.seasonYear || m.startDate?.year || null,
      community_rating: m.averageScore ? Number((m.averageScore / 10).toFixed(1)) : null,
      genres: m.genres || [],
      tags: (m.tags || []).filter((t) => !t.isMediaSpoiler && t.rank >= 60).slice(0, 12).map((t) => t.name),
      synopsis: cleanSynopsis,
      poster_url: m.coverImage?.extraLarge || m.coverImage?.large || null,
      banner_url: m.bannerImage || null,
      studio: m.studios?.nodes?.[0]?.name || '',
      external_links: { anilist: m.siteUrl || `https://anilist.co/anime/${m.id}` },
      dub_status: 'available',
      dub_confidence: 'CONFIRMED',
    });
  }
  return map;
}

// Start realistic local mock homelab services so Media Center & Downloads showcase real UI states
const mocks = [];
const plexMock = await startMockServer((req, res, { url }) => {
  res.writeHead(200, { 'Content-Type': 'application/json' });
  if (url.pathname === '/' || url.pathname === '/identity') {
    return res.end(JSON.stringify({ MediaContainer: { friendlyName: 'Home Plex', version: '1.41.5.9522', machineIdentifier: 'plex-demo-01' } }));
  }
  if (url.pathname === '/status/sessions') {
    return res.end(JSON.stringify({
      MediaContainer: {
        Metadata: [
          {
            ratingKey: '4401',
            grandparentTitle: "Frieren: Beyond Journey's End",
            title: 'Privilege of the Young',
            parentIndex: 1,
            index: 14,
            duration: 1440000,
            viewOffset: 980000,
            User: { title: 'Demo' },
            Player: { title: 'Apple TV 4K', state: 'playing', product: 'Plex for Apple TV' },
            Media: [{ videoResolution: '1080', videoCodec: 'hevc' }],
          },
        ],
      },
    }));
  }
  if (url.pathname === '/library/sections') {
    return res.end(JSON.stringify({
      MediaContainer: {
        Directory: [
          { key: '1', type: 'show', title: 'Anime Series', refreshing: false },
          { key: '2', type: 'movie', title: 'Anime Movies', refreshing: false },
        ],
      },
    }));
  }
  if (url.pathname === '/library/sections/1/all') {
    return res.end(JSON.stringify({
      MediaContainer: {
        Metadata: [
          {
            ratingKey: '101',
            title: "Frieren: Beyond Journey's End",
            year: 2023,
            type: 'show',
            leafCount: 28,
            viewedLeafCount: 28,
            Guid: [{ id: 'tvdb://424536' }],
          },
          {
            ratingKey: '102',
            title: 'The Apothecary Diaries',
            year: 2023,
            type: 'show',
            leafCount: 24,
            viewedLeafCount: 16,
            Guid: [{ id: 'tvdb://430656' }],
          },
          {
            ratingKey: '103',
            title: 'Horimiya',
            year: 2021,
            type: 'show',
            leafCount: 13,
            viewedLeafCount: 13,
            Guid: [{ id: 'tvdb://388504' }],
          },
        ],
      },
    }));
  }
  if (url.pathname.endsWith('/allLeaves')) {
    const count = url.pathname.includes('/101/') ? 28 : url.pathname.includes('/102/') ? 24 : 13;
    const watched = url.pathname.includes('/102/') ? 16 : count;
    const leaves = Array.from({ length: count }, (_, idx) => ({
      ratingKey: `${url.pathname.split('/')[3]}_${idx + 1}`,
      parentIndex: 1,
      index: idx + 1,
      title: `Episode ${idx + 1}`,
      viewCount: idx < watched ? 1 : 0,
      lastViewedAt: idx < watched ? Math.floor(Date.now() / 1000) - (count - idx) * 86400 : undefined,
      duration: 1440000,
      Media: [{
        videoResolution: '1080',
        videoCodec: 'hevc',
        Part: [{
          size: 840_000_000,
          file: `/media/anime/Show/S01E${String(idx + 1).padStart(2, '0')}.mkv`,
          Stream: [
            { streamType: 1, codec: 'hevc', height: 1080, colorTransfer: 'smpte2084' },
            { streamType: 2, codec: 'aac', languageCode: 'jpn', language: 'Japanese' },
            { streamType: 2, codec: 'aac', languageCode: 'eng', language: 'English' },
            { streamType: 3, codec: 'ass', languageCode: 'eng', language: 'English' },
          ],
        }],
      }],
    }));
    return res.end(JSON.stringify({ MediaContainer: { Metadata: leaves } }));
  }
  res.end(JSON.stringify({ MediaContainer: { Metadata: [] } }));
});
mocks.push(plexMock);

const jellyfinMock = await startMockServer((req, res, { url }) => {
  res.writeHead(200, { 'Content-Type': 'application/json' });
  if (url.pathname === '/System/Info') {
    return res.end(JSON.stringify({ ServerName: 'Anime Jellyfin', Version: '10.10.6', Id: 'jf-demo-01' }));
  }
  if (url.pathname === '/Users') {
    return res.end(JSON.stringify([{ Id: 'jf-user-1', Name: 'Demo' }]));
  }
  if (url.pathname === '/Sessions') {
    return res.end(JSON.stringify([]));
  }
  if (url.pathname === '/Library/VirtualFolders' || url.pathname === '/Users/jf-user-1/Views') {
    return res.end(JSON.stringify({
      Items: [{ Id: 'jf-lib-1', Name: 'Anime 1080p', CollectionType: 'tvshows' }],
    }));
  }
  if (url.pathname === '/ScheduledTasks') {
    return res.end(JSON.stringify([{ Name: 'Scan Media Library', State: 'Idle' }]));
  }
  if (url.pathname === '/Users/jf-user-1/Items') {
    return res.end(JSON.stringify({ Items: [] }));
  }
  res.end(JSON.stringify({ Items: [] }));
});
mocks.push(jellyfinMock);

let sonarrQueuePolls = 0;
const sonarrMock = await startMockServer((req, res, { url }) => {
  res.writeHead(200, { 'Content-Type': 'application/json' });
  if (url.pathname === '/api/v3/system/status') {
    return res.end(JSON.stringify({ appName: 'Sonarr', version: '4.0.12.2823' }));
  }
  if (url.pathname === '/api/v3/rootfolder') {
    return res.end(JSON.stringify([{ id: 1, path: '/media/anime', accessible: true, freeSpace: 2_450_000_000_000 }]));
  }
  if (url.pathname === '/api/v3/qualityprofile') {
    return res.end(JSON.stringify([
      { id: 1, name: 'Anime 1080p Dual Audio' },
      { id: 2, name: 'Bluray-1080p Remux' },
    ]));
  }
  if (url.pathname === '/api/v3/downloadclient') {
    return res.end(JSON.stringify([{ id: 1, name: 'qBittorrent', implementation: 'QBittorrent', protocol: 'torrent', enable: true }]));
  }
  if (url.pathname === '/api/v3/health') {
    return res.end(JSON.stringify([]));
  }
  if (url.pathname === '/api/v3/series') {
    return res.end(JSON.stringify([
      { id: 10, title: "Frieren: Beyond Journey's End", tvdbId: 424536, monitored: true, qualityProfileId: 1, rootFolderPath: '/media/anime', statistics: { episodeFileCount: 28, episodeCount: 28, totalEpisodeCount: 28 } },
      { id: 11, title: 'The Apothecary Diaries', tvdbId: 430656, monitored: true, qualityProfileId: 1, rootFolderPath: '/media/anime', statistics: { episodeFileCount: 22, episodeCount: 24, totalEpisodeCount: 24 } },
      { id: 12, title: 'DAN DA DAN', tvdbId: 441812, monitored: true, qualityProfileId: 1, rootFolderPath: '/media/anime', statistics: { episodeFileCount: 10, episodeCount: 12, totalEpisodeCount: 12 } },
    ]));
  }
  if (url.pathname === '/api/v3/queue') {
    sonarrQueuePolls += 1;
    const delta = sonarrQueuePolls * 18_500_000;
    return res.end(JSON.stringify({
      records: [
        {
          id: 501,
          seriesId: 11,
          series: { id: 11, title: 'The Apothecary Diaries', tvdbId: 430656 },
          episode: { seasonNumber: 1, episodeNumber: 23, title: 'Balsam and Woodsorrel' },
          title: '[SubsPlease] Kusuriya no Hitorigoto - 23 (1080p) [HEVC].mkv',
          status: 'downloading',
          trackedDownloadStatus: 'ok',
          trackedDownloadState: 'downloading',
          size: 1_120_000_000,
          sizeleft: Math.max(40_000_000, 290_000_000 - delta),
          timeleft: '00:01:42',
          downloadClient: 'qBittorrent',
          indexer: 'Nyaa.si (Prowlarr)',
          quality: { quality: { name: 'WEBDL-1080p' } },
        },
        {
          id: 502,
          seriesId: 12,
          series: { id: 12, title: 'DAN DA DAN', tvdbId: 441812 },
          episode: { seasonNumber: 1, episodeNumber: 11, title: 'First Love' },
          title: '[Judas] DAN DA DAN - S01E11 [1080p][HEVC x265 10bit][Dual-Audio].mkv',
          status: 'downloading',
          trackedDownloadStatus: 'ok',
          trackedDownloadState: 'downloading',
          size: 890_000_000,
          sizeleft: Math.max(90_000_000, 540_000_000 - Math.round(delta * 0.65)),
          timeleft: '00:03:18',
          downloadClient: 'qBittorrent',
          indexer: 'Nyaa.si (Prowlarr)',
          quality: { quality: { name: 'Bluray-1080p' } },
        },
        {
          id: 503,
          seriesId: 11,
          series: { id: 11, title: 'The Apothecary Diaries', tvdbId: 430656 },
          episode: { seasonNumber: 1, episodeNumber: 24, title: 'Jinshi and Maomao' },
          title: '[SubsPlease] Kusuriya no Hitorigoto - 24 (1080p) [HEVC].mkv',
          status: 'completed',
          trackedDownloadStatus: 'ok',
          trackedDownloadState: 'importPending',
          size: 1_050_000_000,
          sizeleft: 0,
          downloadClient: 'qBittorrent',
          indexer: 'Nyaa.si (Prowlarr)',
          quality: { quality: { name: 'WEBDL-1080p' } },
        },
      ],
    }));
  }
  if (url.pathname === '/api/v3/history') {
    return res.end(JSON.stringify({
      records: [
        { id: 901, eventType: 'downloadFolderImported', date: new Date(Date.now() - 1800_000).toISOString(), sourceTitle: '[SubsPlease] Sousou no Frieren - 28 (1080p) [HEVC].mkv', quality: { quality: { name: 'Bluray-1080p' } }, series: { title: "Frieren: Beyond Journey's End" } },
        { id: 902, eventType: 'grabbed', date: new Date(Date.now() - 3600_000).toISOString(), sourceTitle: '[Judas] DAN DA DAN - S01E11 [1080p][Dual-Audio].mkv', quality: { quality: { name: 'Bluray-1080p' } }, series: { title: 'DAN DA DAN' } },
      ],
    }));
  }
  if (url.pathname === '/api/v3/wanted/cutoff') {
    return res.end(JSON.stringify({
      records: [
        { id: 701, seriesId: 12, seasonNumber: 1, episodeNumber: 4, title: 'Kicking Turbo Granny’s Ass', series: { id: 12, title: 'DAN DA DAN' }, episodeFile: { quality: { quality: { name: 'WEBDL-720p' } } } },
      ],
    }));
  }
  res.end(JSON.stringify([]));
});
mocks.push(sonarrMock);

const radarrMock = await startMockServer((req, res, { url }) => {
  res.writeHead(200, { 'Content-Type': 'application/json' });
  if (url.pathname === '/api/v3/system/status') return res.end(JSON.stringify({ appName: 'Radarr', version: '5.18.4.9674' }));
  if (url.pathname === '/api/v3/rootfolder') return res.end(JSON.stringify([{ id: 1, path: '/media/anime-movies', accessible: true, freeSpace: 2_450_000_000_000 }]));
  if (url.pathname === '/api/v3/qualityprofile') return res.end(JSON.stringify([{ id: 1, name: 'Remux-1080p Anime' }]));
  if (url.pathname === '/api/v3/downloadclient') return res.end(JSON.stringify([{ id: 1, name: 'qBittorrent', implementation: 'QBittorrent', protocol: 'torrent', enable: true }]));
  if (url.pathname === '/api/v3/movie') return res.end(JSON.stringify([]));
  if (url.pathname === '/api/v3/queue') return res.end(JSON.stringify({ records: [] }));
  if (url.pathname === '/api/v3/history') return res.end(JSON.stringify({ records: [] }));
  res.end(JSON.stringify([]));
});
mocks.push(radarrMock);

const prowlarrMock = await startMockServer((req, res, { url }) => {
  res.writeHead(200, { 'Content-Type': 'application/json' });
  if (url.pathname === '/api/v1/system/status') return res.end(JSON.stringify({ version: '1.31.2.4975' }));
  if (url.pathname === '/api/v1/indexer') {
    return res.end(JSON.stringify([
      { id: 1, name: 'Nyaa.si', protocol: 'torrent', enable: true },
      { id: 2, name: 'AnimeTosho', protocol: 'torrent', enable: true },
      { id: 3, name: 'SubsPlease RSS', protocol: 'torrent', enable: true },
    ]));
  }
  res.end(JSON.stringify([]));
});
mocks.push(prowlarrMock);

const qbitMock = await startMockServer((req, res, { url }) => {
  if (url.pathname === '/api/v2/auth/login') {
    res.writeHead(200, { 'Set-Cookie': 'SID=demo_qbit_sid; Path=/' });
    return res.end('Ok.');
  }
  if (url.pathname === '/api/v2/app/version') {
    res.writeHead(200, { 'Content-Type': 'text/plain' });
    return res.end('v5.0.3');
  }
  res.writeHead(200, { 'Content-Type': 'application/json' });
  if (url.pathname === '/api/v2/transfer/info') {
    return res.end(JSON.stringify({ dl_info_speed: 14_800_000, up_info_speed: 3_200_000, connection_status: 'connected' }));
  }
  if (url.pathname === '/api/v2/torrents/info') {
    return res.end(JSON.stringify([
      { hash: 'a1b2c3d4', name: '[SubsPlease] Kusuriya no Hitorigoto - 23 (1080p) [HEVC].mkv', progress: 0.76, dlspeed: 9_600_000, upspeed: 1_200_000, eta: 102, state: 'downloading', size: 1_120_000_000, category: 'anime' },
      { hash: 'e5f6a7b8', name: '[Judas] DAN DA DAN - S01E11 [1080p][Dual-Audio].mkv', progress: 0.42, dlspeed: 5_200_000, upspeed: 850_000, eta: 198, state: 'downloading', size: 890_000_000, category: 'anime' },
      { hash: 'c9d0e1f2', name: '[SubsPlease] Sousou no Frieren - 28 (1080p) [HEVC].mkv', progress: 1.0, dlspeed: 0, upspeed: 1_150_000, eta: 8640000, state: 'uploading', size: 1_340_000_000, category: 'anime' },
    ]));
  }
  res.end(JSON.stringify({}));
});
mocks.push(qbitMock);

const server = spawn(process.execPath, ['src/index.js'], {
  cwd: path.join(root, 'server'),
  env: {
    ...process.env,
    PORT: String(port),
    DATA_DIR: path.join(tmp, 'data'),
    DISABLE_SCHEDULER: 'true',
    DISABLE_ONNX_EMBEDDINGS: 'true',
    ALLOW_LOCAL_INTEGRATIONS: 'true',
    REGISTRATION_OPEN: 'true',
    COOKIE_SECURE: 'false',
    SEED_CSV_PATH: '',
  },
  stdio: ['ignore', 'ignore', 'inherit'],
});

let cookie = '';
async function api(urlPath, body, method = body ? 'POST' : 'GET') {
  const res = await fetch(base + urlPath, {
    method,
    headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const setCookies = res.headers.getSetCookie?.() || [];
  if (setCookies.length) cookie = setCookies.map((c) => c.split(';')[0]).join('; ');
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error || `HTTP ${res.status} ${urlPath}`);
  return json;
}

let browser;
try {
  for (let i = 0; ; i += 1) {
    try { await api('/api/health'); break; } catch (e) { if (i > 60) throw e; await sleep(250); }
  }

  console.log('Registering demo admin account...');
  await api('/api/auth/register', { username: 'demo', password: 'DemoPassword1!', displayName: 'Elena' });
  await api('/api/onboarding/complete', {}).catch(() => {});

  console.log('Fetching real AniList metadata in 1 batch query...');
  const alMap = await fetchAniListBatch(SHOWS.map((s) => s.anilistId));
  console.log(`Loaded ${alMap.size}/${SHOWS.length} shows from AniList.`);
  if (alMap.size < 16) throw new Error('Too few shows returned from AniList.');

  const animeByAnilist = new Map();
  for (const s of SHOWS) {
    const meta = alMap.get(s.anilistId);
    if (!meta) continue;
    const saved = await api('/api/anime', {
      ...meta,
      tier: s.tier,
      watch_status: s.status,
      personal_rating: s.rating,
      episodes_watched: s.watched || 0,
      rewatch_count: s.rewatches || 0,
      liked_summary: s.liked || '',
      disliked_summary: s.disliked || '',
      relationship_notes: s.relationship || '',
      personal_notes: s.notes || '',
      sonarr_monitored: ['watching', 'completed'].includes(s.status),
    });
    animeByAnilist.set(s.anilistId, saved);

    // Seed per-episode 1-10 ratings
    if (s.episodeRatings) {
      for (const [ep, r] of s.episodeRatings) {
        await api(`/api/anime/${saved.id}/episode-rating`, { episode_number: ep, rating: r }, 'PUT');
      }
    }
  }

  // Seed Weighted Sub-Ratings on Frieren, Horimiya & Kaguya-sama
  const templatesRes = await api('/api/rating-templates');
  const defTpl = (templatesRes.templates || [])[0];
  if (defTpl) {
    for (const s of SHOWS.filter((x) => x.subRatings)) {
      const a = animeByAnilist.get(s.anilistId);
      if (!a) continue;
      const ratings = (defTpl.criteria || [])
        .map((c) => {
          const val = s.subRatings[c.key || c.criterion_key];
          return val !== undefined ? { criterion_id: c.id, score: val } : null;
        })
        .filter(Boolean);
      if (ratings.length) {
        await api(`/api/anime/${a.id}/sub-ratings`, { templateId: defTpl.id, ratings }, 'PUT');
      }
    }
  }

  // Seed independent Rewatch Session on Frieren
  const frieren = animeByAnilist.get(154587);
  const apothecary = animeByAnilist.get(161645);
  const horimiya = animeByAnilist.get(124080);
  const dandadan = animeByAnilist.get(171018);

  if (frieren) {
    await api(`/api/anime/${frieren.id}/sessions/rewatch`, {
      status: 'completed',
      rating: 10,
      episodes_watched: 28,
      started_at: '2026-09-02',
      completed_at: '2026-09-18',
      notes: 'Even richer on a rewatch — noticing Himmel’s expressions in Episode 1 hits twice as hard.',
    });
  }

  // Seed rich Profile Studio metadata (tagline, favorite quote, pinned S-tier showcases)
  if (frieren && horimiya) {
    await api(
      '/api/profile',
      {
        bio: 'Atmospheric fantasy & honest romance enthusiast. Self-hosting my anime vault on Plex + Sonarr.',
        profile_visibility: 'friends',
        profile_meta: {
          tagline: 'Late-night atmospheric fantasy & cozy rom-coms',
          location: 'Night Owl · EU',
          favorite_character: 'Frieren',
          banner_style: 'nebula',
          pinned_anime_ids: [frieren.id, horimiya.id],
        },
      },
      'PUT'
    ).catch((e) => console.log('  Profile meta note:', e.message));
  }

  // Seed Completion Goals & Custom/Smart Lists
  await api('/api/goals', { title: 'Complete 25 Anime in 2026', goal_type: 'anime_completed', target_value: 25, year: 2026 });
  await api('/api/goals', { title: 'Watch 300 Episodes This Year', goal_type: 'episodes_watched', target_value: 300, year: 2026 });

  const cozyList = await api('/api/lists', { name: 'Comfort Rewatches', description: 'Warm character-driven favorites', icon: 'heart', color: 'violet' });
  if (cozyList?.list?.id && frieren && horimiya) {
    await api(`/api/lists/${cozyList.list.id}/items`, { anime_id: frieren.id });
    await api(`/api/lists/${cozyList.list.id}/items`, { anime_id: horimiya.id });
  }
  await api('/api/lists', {
    name: 'Short 1-Cour Gems (≤13 eps)',
    description: 'High-rated single-cour shows',
    icon: 'sparkles',
    color: 'emerald',
    is_smart: true,
    smart_rules: { maxEpisodes: 13, minRating: 8.5 },
  });

  // Register clean mock homelab integration instances & run initial Plex sync so Media Center looks full and real!
  console.log('Configuring local mock homelab services (Plex, Jellyfin, Sonarr, Radarr, Prowlarr, qBittorrent)...');
  await api('/api/integrations/instances', { service_type: 'plex', name: 'Home Plex Server', url: plexMock.baseUrl, secret: 'demo-plex-token', is_default: true, config: { sectionId: '1' } });
  await api('/api/integrations/instances', { service_type: 'jellyfin', name: 'Anime Jellyfin', url: jellyfinMock.baseUrl, secret: 'demo-jf-key', is_default: true, config: { userId: 'jf-user-1', libraryId: 'jf-lib-1' } });
  await api('/api/integrations/instances', { service_type: 'sonarr', name: 'Sonarr 1080p', url: sonarrMock.baseUrl, secret: 'demo-sonarr-key', is_default: true });
  await api('/api/integrations/instances', { service_type: 'radarr', name: 'Radarr Anime Movies', url: radarrMock.baseUrl, secret: 'demo-radarr-key', is_default: true });
  await api('/api/integrations/instances', { service_type: 'prowlarr', name: 'Prowlarr Indexers', url: prowlarrMock.baseUrl, secret: 'demo-prowlarr-key', is_default: true });
  await api('/api/integrations/instances', { service_type: 'qbittorrent', name: 'qBittorrent', url: qbitMock.baseUrl, secret: 'demo-qbit-pass', is_default: true, config: { username: 'admin' } });

  // Sync Plex & Sonarr once to populate real 10-state indexed media_availability rows & monitored series counts!
  await api('/api/integrations/plex/sync', {}).catch((e) => console.log('  Plex mock sync note:', e.message));
  await api('/api/arr/sync', {}).catch((e) => console.log('  Arr mock sync note:', e.message));

  // Populate Elena's Local AI Taste Profile & trigger deterministic embeddings so Account AI looks active & rich
  await api('/api/taste-profile', {
    explicit_preferences: {
      romance_post_confession: true,
      avoid_confession_stalling: true,
      prefer_character_chemistry: true,
      prefer_completed_stories: true,
      summary: 'I love contemplative fantasy and heartfelt romances where couples actually date and communicate honestly instead of stalling until the final episode.',
    },
  }, 'PUT').catch((e) => console.log('  Taste profile note:', e.message));
  await api('/api/ai/embeddings/rebuild', {}).catch(() => {});

  // Prime queue speedTracker with two quick polls so Media Center shows live MB/s download speeds (0 stalled!)
  await api('/api/arr/queue?refresh=1').catch(() => {});
  await sleep(600);
  await api('/api/arr/queue?refresh=1').catch(() => {});

  // Refresh Seasonal, Discovery & Calendar caches
  console.log('Refreshing Seasonal, Discover New & Calendar...');
  await api('/api/seasonal').catch((e) => console.log('  Seasonal note:', e.message));
  await api('/api/discovery/refresh', {}).catch((e) => console.log('  Discovery note:', e.message));
  await api('/api/calendar/refresh', {}).catch((e) => console.log('  Calendar note:', e.message));
  await api('/api/media-center/overview?live=true').catch(() => {});

  // Launch headless Edge/Chrome
  const launchOpts = process.env.BROWSER_PATH
    ? { executablePath: process.env.BROWSER_PATH }
    : { channel: process.env.BROWSER_CHANNEL || 'msedge' };
  browser = await chromium.launch(launchOpts);
  fs.mkdirSync(out, { recursive: true });

  async function openContext(phone) {
    const context = await browser.newContext({
      viewport: phone ? { width: 390, height: 844 } : { width: 1440, height: 900 },
      deviceScaleFactor: phone ? 2 : 1.5,
      hasTouch: phone,
      isMobile: phone,
      serviceWorkers: 'block',
    });
    const page = await context.newPage();
    await page.addInitScript(() => {
      try {
        window.localStorage.setItem('moonlit:tutorial_done:u1', '1');
      } catch {}
    });
    await page.request.post(`${base}/api/auth/login`, { data: { username: 'demo', password: 'DemoPassword1!' } });
    await page.goto(`${base}/#discover`, { waitUntil: 'networkidle' });
    return { context, page };
  }

  async function waitImagesAndShot(page, file, extraMs = 1100) {
    await page.waitForTimeout(extraMs);
    await page
      .waitForFunction(
        () =>
          [...document.images].every((img) => {
            const r = img.getBoundingClientRect();
            const vis = r.width > 0 && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth;
            return !vis || img.complete;
          }),
        null,
        { timeout: 25_000 }
      )
      .catch(() => console.log(`  Some images slow on ${path.basename(file)}`));
    await page.mouse.move(0, 0);
    await page.waitForTimeout(450);
    await page.screenshot({ path: file });
    console.log(`  [SHOT] ${path.relative(root, file)}`);
  }

  console.log('\nCapturing Desktop Showcase Screenshots (1440x900 @ 1.5x)...');
  const { context: deskCtx, page: desk } = await openContext(false);

  // 1. Discover Hero (For You)
  await waitImagesAndShot(desk, path.join(out, 'discover.png'), 1400);

  // 2. Discover -> Seasonal Charts & Acquisition
  await desk.getByRole('tab', { name: /Seasonal/i }).click();
  await waitImagesAndShot(desk, path.join(out, 'seasonal.png'), 1500);

  // 3. Discover -> Calendar
  await desk.getByRole('tab', { name: /Calendar/i }).click();
  await waitImagesAndShot(desk, path.join(out, 'calendar.png'), 1200);

  // 4. Watchlist Poster Wall (with Live Downloads bar + Custom/Smart Lists)
  await desk.goto(`${base}/#watchlist`, { waitUntil: 'networkidle' });
  await waitImagesAndShot(desk, path.join(out, 'watchlist.png'), 1400);

  // 5. Drag-and-Drop Tier List
  await desk.goto(`${base}/#tiers`, { waitUntil: 'networkidle' });
  await waitImagesAndShot(desk, path.join(out, 'tiers.png'), 1300);

  // 6. Media Center -> Overview (Plex, Jellyfin, Sonarr, Radarr, Active Playback Session, Optional Services)
  await desk.goto(`${base}/#media`, { waitUntil: 'networkidle' });
  await waitImagesAndShot(desk, path.join(out, 'media-center.png'), 1800);

  // 7. Media Center -> Downloads (Live Queue, Progress Bars, Speeds, ETA, Import History, qBittorrent)
  await desk.getByRole('button', { name: /Downloads/i }).first().click();
  await waitImagesAndShot(desk, path.join(out, 'media-downloads.png'), 1500);

  // 8. Insights -> Analytics & Completion Goals
  await desk.goto(`${base}/#insights`, { waitUntil: 'networkidle' });
  await waitImagesAndShot(desk, path.join(out, 'insights-analytics.png'), 1600);

  // 9. Insights -> Side-by-Side Compare (Frieren vs Horimiya with full 7-axis sub-ratings & MoonlitSelect poster dropdown!)
  const compareTab = desk.locator('button, [role="tab"]', { hasText: /Compare/i }).first();
  if (await compareTab.count()) {
    await compareTab.click();
    await desk.waitForTimeout(900);
  }
  const comboboxes = desk.getByRole('combobox');
  if ((await comboboxes.count()) >= 2) {
    await comboboxes.nth(0).click();
    await desk.waitForTimeout(350);
    const search0 = desk.locator('input[placeholder*="Search"], input[placeholder*="Filter"]').first();
    if (await search0.count()) {
      await search0.fill('Frieren');
      await desk.waitForTimeout(250);
    }
    const opt0 = desk.locator('[role="option"]', { hasText: /Frieren/i }).first();
    if (await opt0.count()) await opt0.click();
    await desk.waitForTimeout(300);

    await comboboxes.nth(1).click();
    await desk.waitForTimeout(350);
    const search1 = desk.locator('input[placeholder*="Search"], input[placeholder*="Filter"]').first();
    if (await search1.count()) {
      await search1.fill('Horimiya');
      await desk.waitForTimeout(250);
    }
    const opt1 = desk.locator('[role="option"]', { hasText: /Horimiya/i }).first();
    if (await opt1.count()) await opt1.click();
    await desk.waitForTimeout(300);

    // Click the purple Compare action button to load full 7-criterion sub-rating deltas!
    const cmpBtn = desk.locator('button', { hasText: /^Compare$/ }).last();
    if (await cmpBtn.count()) {
      await cmpBtn.click();
      await desk.waitForTimeout(1100);
    }

    // Open the second MoonlitSelect dropdown so BOTH the filled 7-criterion Frieren vs Horimiya breakdown AND the searchable poster dropdown are visible!
    await comboboxes.nth(1).click();
    await desk.waitForTimeout(500);
  }
  await waitImagesAndShot(desk, path.join(out, 'insights-compare.png'), 600);
  await desk.keyboard.press('Escape');

  // 10. Redesigned Anime Detail Modal -> Overview + Direct Inline Episode Rating popover open!
  await desk.goto(`${base}/#watchlist`, { waitUntil: 'networkidle' });
  await desk.waitForTimeout(1000);
  const apothBtn = desk.locator('button:has(img[alt*="Apothecary"])').first();
  if (await apothBtn.count()) {
    await apothBtn.click();
    await desk.waitForTimeout(1200);
    // Open the sleek 1-10 inline episode rating popover directly inside Overview!
    const modal = desk.locator('[role="dialog"]');
    const ep16Btn = modal.locator('button', { hasText: /Ep 16/ }).first();
    if (await ep16Btn.count()) {
      await ep16Btn.click();
      await desk.waitForTimeout(500);
    }
    await waitImagesAndShot(desk, path.join(out, 'details-overview.png'), 600);
    await desk.keyboard.press('Escape'); // closes popover
    await desk.waitForTimeout(350);

    // 11. Personal Notes Tab
    const notesTabBtn = modal.locator('button', { hasText: /Notes/i }).first();
    if (await notesTabBtn.count()) {
      await notesTabBtn.click();
      await waitImagesAndShot(desk, path.join(out, 'details-notes.png'), 1000);
    }
    await desk.keyboard.press('Escape'); // closes modal
    await desk.waitForTimeout(400);
  }

  // 12. Open Frieren (from Completed filter tab) for Weighted Sub-Ratings & Rewatch Sessions screenshots
  const completedFilter = desk.locator('button', { hasText: /^Completed/ }).first();
  if (await completedFilter.count()) {
    await completedFilter.click();
    await desk.waitForTimeout(800);
  }
  const frierenBtn = desk.locator('button:has(img[alt*="Frieren"])').first();
  if (await frierenBtn.count()) {
    await frierenBtn.click();
    await desk.waitForTimeout(1100);
    const subTab = desk.locator('button', { hasText: /^Ratings$/ }).first();
    if (await subTab.count()) {
      await subTab.click();
      await waitImagesAndShot(desk, path.join(out, 'subratings.png'), 900);
    }
    const rewTab = desk.locator('button', { hasText: /Episodes & Rewatches/i }).first();
    if (await rewTab.count()) {
      await rewTab.click();
      await waitImagesAndShot(desk, path.join(out, 'rewatches.png'), 900);
    }
    await desk.keyboard.press('Escape');
    await desk.waitForTimeout(300);
  }

  // 13. Account Center -> Profile Studio (with Live Friend Preview & PNG Export)
  await desk.goto(`${base}/#account`, { waitUntil: 'networkidle' });
  await desk.waitForTimeout(900);
  const profileNav = desk.getByRole('button', { name: /Profile/i }).first();
  if (await profileNav.count()) {
    await profileNav.click();
    await waitImagesAndShot(desk, path.join(out, 'profile-studio.png'), 1100);
  }

  // 14. Account Center -> Local AI & 18-Axis Taste Profile
  const aiNav = desk.getByRole('button', { name: /AI & Recommendations/i }).first();
  if (await aiNav.count()) {
    await aiNav.click();
    await waitImagesAndShot(desk, path.join(out, 'account-ai.png'), 1100);
  }

  // 15. Account Center -> Data Management (v7.0 Lossless Backup, Encrypted Snapshots, Custom CSV Mapper)
  const dataNav = desk.getByRole('button', { name: /Data Management/i }).first();
  if (await dataNav.count()) {
    await dataNav.click();
    await waitImagesAndShot(desk, path.join(out, 'account-data.png'), 1100);
  }

  // 16. Interactive Matte Spotlight Tutorial (step 3 over #1 Best Recommendation)
  await desk.goto(`${base}/#discover`, { waitUntil: 'networkidle' });
  await desk.waitForTimeout(900);
  const hubBtn = desk.locator('[data-tour="nav-hub"]').first();
  if (await hubBtn.count()) {
    await hubBtn.click();
    await desk.waitForTimeout(300);
    const tutBtn = desk.getByText(/Feature Tutorial/i).first();
    if (await tutBtn.count()) {
      await tutBtn.click();
      await desk.waitForTimeout(600);
      // Advance 2 steps so the spotlight highlights #1 Recommendation
      const nextBtn = desk.locator('[role="dialog"]').getByRole('button', { name: /Next/i }).first();
      if (await nextBtn.count()) {
        await nextBtn.click();
        await desk.waitForTimeout(350);
        await nextBtn.click();
        await desk.waitForTimeout(450);
      }
      await waitImagesAndShot(desk, path.join(out, 'tutorial.png'), 500);
      await desk.keyboard.press('Escape');
      await desk.waitForTimeout(300);
    }
  }

  // 17. Daylight Crisp Light Theme Showcase (Watchlist + Live Downloads in crisp Light Mode!)
  await desk.request.put(`${base}/api/profile`, { data: { profile_theme: 'light' } }).catch(() => {});
  await desk.goto(`${base}/#watchlist`, { waitUntil: 'networkidle' });
  await desk.evaluate(() => { document.documentElement.dataset.theme = 'light'; });
  await waitImagesAndShot(desk, path.join(out, 'light-theme.png'), 1200);
  // Restore Midnight dark theme for mobile PWA shots
  await desk.request.put(`${base}/api/profile`, { data: { profile_theme: 'midnight' } }).catch(() => {});
  await deskCtx.close();

  // 18. Dedicated Mobile PWA Showcases (390x844 @ 2x DPR with realistic phone frames + captions)
  console.log('\nCapturing Mobile PWA Showcase Composites (390x844 @ 2x)...');
  const { context: phoneCtx, page: phone } = await openContext(true);

  async function renderPhoneTriptych(entries, outFile) {
    const cards = [];
    for (const entry of entries) {
      const pngBuf = fs.readFileSync(entry.file);
      cards.push(`
        <div class="phone-col">
          <div class="frame">
            <img src="data:image/png;base64,${pngBuf.toString('base64')}" />
          </div>
          <div class="cap">${entry.label}</div>
        </div>
      `);
    }
    const sheet = await browser.newPage({ viewport: { width: 1360, height: 970 }, deviceScaleFactor: 1.5 });
    await sheet.setContent(
      `<style>
        * { box-sizing: border-box; }
        body {
          margin: 0;
          display: flex;
          justify-content: center;
          align-items: flex-start;
          gap: 32px;
          padding: 32px 36px 28px;
          background: transparent;
          font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
        }
        .phone-col { display: flex; flex-direction: column; align-items: center; gap: 14px; }
        .frame {
          width: 402px;
          height: 856px;
          padding: 6px;
          border-radius: 46px;
          background: linear-gradient(155deg, #3b426a 0%, #1c2038 55%, #2d3356 100%);
          box-shadow: 0 28px 64px rgba(0, 0, 0, 0.55), 0 0 0 1px rgba(255, 255, 255, 0.08);
        }
        .frame img {
          display: block;
          width: 390px;
          height: 844px;
          border-radius: 40px;
        }
        .cap {
          font-size: 15px;
          font-weight: 700;
          letter-spacing: 0.01em;
          color: #cbd5e1;
          background: rgba(15, 18, 36, 0.88);
          border: 1px solid rgba(255, 255, 255, 0.12);
          padding: 7px 16px;
          border-radius: 999px;
        }
      </style>${cards.join('')}`
    );
    await sheet.screenshot({ path: outFile, omitBackground: true });
    await sheet.close();
    console.log(`  [SHOT] ${path.relative(root, outFile)}`);
  }

  // PWA Triptych 1: Core Mobile App (Discover #1 Pick + Discover New 2-Col Grid + Watchlist Poster Wall)
  await phone.goto(`${base}/#discover`, { waitUntil: 'networkidle' });
  const pwaDiscover = path.join(tmp, 'pwa-discover.png');
  await waitImagesAndShot(phone, pwaDiscover, 1400);

  const newTab = phone.getByRole('tab', { name: /New/i }).first();
  if (await newTab.count()) {
    await newTab.click();
    await phone.waitForTimeout(1200);
  }
  const pwaNew = path.join(tmp, 'pwa-new.png');
  await waitImagesAndShot(phone, pwaNew, 1200);

  await phone.goto(`${base}/#watchlist`, { waitUntil: 'networkidle' });
  const pwaWatchlist = path.join(tmp, 'pwa-watchlist.png');
  await waitImagesAndShot(phone, pwaWatchlist, 1400);

  await renderPhoneTriptych(
    [
      { file: pwaDiscover, label: 'Discover · #1 Best Pick + Dock' },
      { file: pwaNew, label: 'Discover New · 2-Col Poster Grid' },
      { file: pwaWatchlist, label: 'Watchlist · Live Downloads & Sync' },
    ],
    path.join(out, 'mobile.png')
  );

  // PWA Triptych 2: Power Features on Phone (Tier List + 365-Day Insights + Media Center)
  await phone.goto(`${base}/#tiers`, { waitUntil: 'networkidle' });
  const pwaTiers = path.join(tmp, 'pwa-tiers.png');
  await waitImagesAndShot(phone, pwaTiers, 1300);

  await phone.goto(`${base}/#insights`, { waitUntil: 'networkidle' });
  const pwaInsights = path.join(tmp, 'pwa-insights.png');
  await waitImagesAndShot(phone, pwaInsights, 1400);

  await phone.goto(`${base}/#media`, { waitUntil: 'networkidle' });
  const pwaMedia = path.join(tmp, 'pwa-media.png');
  await waitImagesAndShot(phone, pwaMedia, 1500);

  await renderPhoneTriptych(
    [
      { file: pwaTiers, label: 'Tier List · Touch Reorder' },
      { file: pwaInsights, label: 'Insights · 365-Day Heatmap' },
      { file: pwaMedia, label: 'Media Center · Plex & Sonarr' },
    ],
    path.join(out, 'mobile-power.png')
  );

  await phoneCtx.close();

  void dandadan;
  console.log('\nALL v6.0.0 FLAGSHIP + PWA SCREENSHOTS CAPTURED SUCCESSFULLY!\n');
} finally {
  await browser?.close().catch(() => {});
  server.kill();
  await Promise.allSettled(mocks.map((m) => m.close()));
  await sleep(600);
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* ignore Windows handle release */ }
}
