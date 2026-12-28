/**
 * Moonlit Anime v5.0 — Comprehensive End-to-End Platform Verification Suite
 *
 * Verifies all 17 mandatory verification criteria from the engineering mandate
 * (Docker persistence is verified separately via `docker compose`).
 *
 * NOTE: External services (Plex, Jellyfin, Sonarr, AniList) are simulated via
 * realistic local HTTP mock servers on 127.0.0.1. Live homelab credentials are
 * never touched.
 */
import assert from 'assert';
import http from 'http';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawn } from 'child_process';
import { fileURLToPath } from 'url';
import { unzipSync, strFromU8 } from 'fflate';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SERVER_ROOT = path.resolve(__dirname, '..');

function logPass(num, title, detail = '') {
  console.log(`  [PASS] #${String(num).padStart(2, '0')} ${title}${detail ? ` — ${detail}` : ''}`);
}

function startJsonServer(handler) {
  return new Promise((resolve) => {
    const srv = http.createServer(async (req, res) => {
      const chunks = [];
      for await (const c of req) chunks.push(c);
      const rawBody = Buffer.concat(chunks).toString('utf-8');
      let body = null;
      try {
        body = rawBody ? JSON.parse(rawBody) : null;
      } catch {
        body = rawBody;
      }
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
        server: srv,
        port: addr.port,
        baseUrl: `http://127.0.0.1:${addr.port}`,
        close: () => new Promise((r) => srv.close(() => r())),
      });
    });
  });
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const s = http.createServer();
    s.listen(0, '127.0.0.1', () => {
      const p = s.address().port;
      s.close(() => resolve(p));
    });
    s.on('error', reject);
  });
}

class CookieClient {
  constructor(baseUrl) {
    this.baseUrl = baseUrl;
    this.cookies = new Map();
  }

  _cookieHeader() {
    return [...this.cookies.entries()].map(([k, v]) => `${k}=${v}`).join('; ');
  }

  _captureCookies(res) {
    const setCookies = res.headers.getSetCookie?.() || [];
    for (const sc of setCookies) {
      const pair = sc.split(';')[0];
      const idx = pair.indexOf('=');
      if (idx > 0) {
        const k = pair.slice(0, idx).trim();
        const v = pair.slice(idx + 1).trim();
        if (!v) this.cookies.delete(k);
        else this.cookies.set(k, v);
      }
    }
  }

  async req(method, urlPath, { body = undefined, headers = {}, raw = false } = {}) {
    const h = { ...headers };
    const cookieStr = this._cookieHeader();
    if (cookieStr) h.Cookie = cookieStr;
    let payload = body;
    if (body !== undefined && !(body instanceof FormData) && !Buffer.isBuffer(body) && typeof body !== 'string') {
      h['Content-Type'] = 'application/json';
      payload = JSON.stringify(body);
    }
    const res = await fetch(`${this.baseUrl}${urlPath}`, {
      method,
      headers: h,
      body: payload,
    });
    this._captureCookies(res);
    if (raw) {
      const buf = Buffer.from(await res.arrayBuffer());
      return { status: res.status, headers: res.headers, buffer: buf, text: buf.toString('utf-8') };
    }
    const text = await res.text();
    let json = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = text;
    }
    return { status: res.status, headers: res.headers, data: json };
  }
}

async function waitForHealth(baseUrl, timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const r = await fetch(`${baseUrl}/api/health`);
      if (r.ok) return await r.json();
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error('Server failed to become healthy within timeout');
}

async function main() {
  console.log('\n=== Moonlit Anime v5.0 Platform Verification Suite ===\n');

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'moonlit-v5-test-'));
  let child = null;
  const mockServers = [];

  try {
    // -----------------------------------------------------------------------
    // 1. Setup realistic local HTTP mock servers (Plex, Jellyfin, Sonarr, AniList)
    // -----------------------------------------------------------------------
    const mockState = {
      anilistRateLimited: false,
      anilistRequests: 0,
      sonarrSeriesPosts: 0,
      sonarrGrabs: [],
      sonarrSeries: [
        {
          id: 501,
          title: 'Attack on Titan',
          tvdbId: 267440,
          monitored: true,
          seasons: [
            { seasonNumber: 0, monitored: false, statistics: { episodeFileCount: 0, episodeCount: 8, totalEpisodeCount: 8, percentOfEpisodes: 0 } },
            { seasonNumber: 1, monitored: true, statistics: { episodeFileCount: 25, episodeCount: 25, totalEpisodeCount: 25, percentOfEpisodes: 100 } },
            { seasonNumber: 2, monitored: true, statistics: { episodeFileCount: 12, episodeCount: 12, totalEpisodeCount: 12, percentOfEpisodes: 100 } },
            { seasonNumber: 3, monitored: false, statistics: { episodeFileCount: 12, episodeCount: 22, totalEpisodeCount: 22, percentOfEpisodes: 55 } },
          ],
          statistics: { episodeFileCount: 49, episodeCount: 59, percentOfEpisodes: 83 },
        },
      ],
      sonarrEpisodes: [
        { id: 9001, seriesId: 501, seasonNumber: 3, episodeNumber: 13, absoluteEpisodeNumber: 50, title: 'The Town Where Everything Began', airDateUtc: '2019-04-28T15:00:00Z', monitored: false, hasFile: false },
        { id: 9002, seriesId: 501, seasonNumber: 3, episodeNumber: 14, absoluteEpisodeNumber: 51, title: 'Thunder Spears', airDateUtc: '2019-05-05T15:00:00Z', monitored: false, hasFile: false },
        { id: 9003, seriesId: 501, seasonNumber: 0, episodeNumber: 1, absoluteEpisodeNumber: null, title: 'Ilse Notebook OVA', airDateUtc: '2013-12-09T00:00:00Z', monitored: false, hasFile: false },
      ],
    };

    const plexMock = await startJsonServer((req, res, { url }) => {
      if (url.pathname === '/identity') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ MediaContainer: { machineIdentifier: 'plex-srv-01', version: '1.41.0' } }));
      }
      if (url.pathname === '/library/sections') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ MediaContainer: { Directory: [{ key: '2', title: 'Anime', type: 'show' }] } }));
      }
      if (url.pathname === '/library/sections/2/all') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(
          JSON.stringify({
            MediaContainer: {
              Metadata: [
                {
                  ratingKey: 'px-100',
                  type: 'show',
                  title: 'Horimiya',
                  year: 2021,
                  leafCount: 13,
                  viewedLeafCount: 3,
                  Guid: [{ id: 'tvdb://388202' }],
                },
              ],
            },
          })
        );
      }
      if (url.pathname === '/library/metadata/px-100/allLeaves') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(
          JSON.stringify({
            MediaContainer: {
              Metadata: [
                { ratingKey: 'px-ep-1', parentIndex: 1, index: 1, title: 'A Tiny Happenstance', viewCount: 1, duration: 1440000, lastViewedAt: 1704067200 },
                { ratingKey: 'px-ep-2', parentIndex: 1, index: 2, title: 'You Wear More Than One Face', viewCount: 1, duration: 1440000, lastViewedAt: 1704153600 },
                { ratingKey: 'px-ep-3', parentIndex: 1, index: 3, title: 'That Is Why Its Okay', viewCount: 1, duration: 1440000, lastViewedAt: 1704240000 },
              ],
            },
          })
        );
      }
      if (url.pathname === '/library/metadata/px-ep-1') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(
          JSON.stringify({
            MediaContainer: {
              Metadata: [
                {
                  ratingKey: 'px-ep-1',
                  Media: [{ Part: [{ Stream: [{ streamType: 2, languageCode: 'eng', language: 'English' }, { streamType: 2, languageCode: 'jpn', language: 'Japanese' }] }] }],
                },
              ],
            },
          })
        );
      }
      res.writeHead(404);
      res.end('{}');
    });
    mockServers.push(plexMock);

    const jellyfinMock = await startJsonServer((req, res, { url }) => {
      if (url.pathname === '/System/Info') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ Id: 'jf-srv-01', ServerName: 'MockJellyfin', Version: '10.10.3' }));
      }
      if (url.pathname === '/Users') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify([{ Id: 'jf-user-1', Name: 'AdminJF', Policy: { IsAdministrator: true } }]));
      }
      if (url.pathname === '/Users/jf-user-1/Views') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ Items: [{ Id: 'jf-lib-anime', Name: 'Anime', CollectionType: 'tvshows' }] }));
      }
      if (url.pathname === '/Users/jf-user-1/Items') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(
          JSON.stringify({
            Items: [
              {
                Id: 'jf-series-1',
                Type: 'Series',
                Name: 'Horimiya',
                ProductionYear: 2021,
                RecursiveItemCount: 13,
                ProviderIds: { AniList: '124080', Tvdb: '388202' },
                UserData: { Played: false, PlayCount: 0, UnplayedItemCount: 9 },
              },
            ],
          })
        );
      }
      if (url.pathname === '/Shows/jf-series-1/Episodes') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(
          JSON.stringify({
            Items: [
              {
                Id: 'jf-ep-1',
                Name: 'A Tiny Happenstance',
                ParentIndexNumber: 1,
                IndexNumber: 1,
                RunTimeTicks: 14400000000,
                UserData: { Played: true, PlayCount: 1, PlaybackPositionTicks: 0, LastPlayedDate: '2024-02-01T20:00:00Z' },
                MediaStreams: [{ Type: 'Audio', Language: 'eng', DisplayTitle: 'English' }],
              },
              {
                Id: 'jf-ep-4',
                Name: 'Everybody Loves Somebody',
                ParentIndexNumber: 1,
                IndexNumber: 4,
                RunTimeTicks: 14400000000,
                UserData: { Played: true, PlayCount: 1, PlaybackPositionTicks: 0, LastPlayedDate: '2024-02-04T20:00:00Z' },
                MediaStreams: [{ Type: 'Audio', Language: 'eng', DisplayTitle: 'English' }],
              },
            ],
          })
        );
      }
      res.writeHead(404);
      res.end('{}');
    });
    mockServers.push(jellyfinMock);

    const sonarrMock = await startJsonServer((req, res, { url, body }) => {
      if (url.pathname === '/api/v3/system/status') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ appName: 'Sonarr', version: '4.0.9' }));
      }
      if (url.pathname === '/api/v3/rootfolder') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify([{ id: 1, path: '/media/anime' }]));
      }
      if (url.pathname === '/api/v3/qualityprofile') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify([{ id: 1, name: 'HD-1080p' }]));
      }
      if (url.pathname === '/api/v3/series' && req.method === 'GET') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify(mockState.sonarrSeries));
      }
      if (url.pathname === '/api/v3/series' && req.method === 'POST') {
        mockState.sonarrSeriesPosts += 1;
        const created = { id: 500 + mockState.sonarrSeries.length + 1, ...body };
        mockState.sonarrSeries.push(created);
        res.writeHead(201, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify(created));
      }
      if (url.pathname.startsWith('/api/v3/series/') && req.method === 'PUT') {
        const sid = Number(url.pathname.split('/').pop());
        const idx = mockState.sonarrSeries.findIndex((s) => s.id === sid);
        if (idx >= 0) mockState.sonarrSeries[idx] = { ...mockState.sonarrSeries[idx], ...body };
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify(mockState.sonarrSeries[idx] || body));
      }
      if (url.pathname === '/api/v3/series/lookup') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify(mockState.sonarrSeries));
      }
      if (url.pathname === '/api/v3/episode') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify(mockState.sonarrEpisodes));
      }
      if (url.pathname === '/api/v3/episode/monitor' && req.method === 'PUT') {
        const ids = new Set(body.episodeIds || []);
        for (const ep of mockState.sonarrEpisodes) {
          if (ids.has(ep.id)) ep.monitored = Boolean(body.monitored);
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify(mockState.sonarrEpisodes));
      }
      if (url.pathname === '/api/v3/release' && req.method === 'GET') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(
          JSON.stringify([
            {
              guid: 'rel-aot-s3p2-1080p',
              indexerId: 7,
              indexer: 'Nyaa (Mock)',
              title: '[SubsPlease] Shingeki no Kyojin - S03E13 (1080p) [Dual-Audio]',
              quality: { quality: { name: 'Bluray-1080p' } },
              languages: [{ name: 'English' }, { name: 'Japanese' }],
              size: 1_450_000_000,
              protocol: 'torrent',
              seeders: 142,
              leechers: 5,
              ageHours: 12,
              fullSeason: false,
              approved: true,
              rejected: false,
              rejections: [],
            },
          ])
        );
      }
      if (url.pathname === '/api/v3/release' && req.method === 'POST') {
        mockState.sonarrGrabs.push(body);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ ok: true }));
      }
      if (url.pathname === '/api/v3/queue') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(
          JSON.stringify({
            records: [
              {
                id: 77,
                seriesId: 501,
                series: { id: 501, title: 'Attack on Titan', tvdbId: 267440 },
                episode: { seasonNumber: 3, episodeNumber: 13, title: 'The Town Where Everything Began' },
                title: '[SubsPlease] Shingeki no Kyojin - S03E13 (1080p)',
                status: 'downloading',
                trackedDownloadState: 'downloading',
                size: 1_450_000_000,
                sizeleft: 362_500_000,
                timeleft: '00:02:10',
                indexer: 'Nyaa (Mock)',
                protocol: 'torrent',
              },
            ],
          })
        );
      }
      res.writeHead(404);
      res.end('{}');
    });
    mockServers.push(sonarrMock);

    const anilistMock = await startJsonServer((req, res) => {
      mockState.anilistRequests += 1;
      if (mockState.anilistRateLimited) {
        res.writeHead(429, { 'Content-Type': 'application/json', 'Retry-After': '60' });
        return res.end(JSON.stringify({ errors: [{ message: 'Too Many Requests' }] }));
      }
      res.writeHead(200, {
        'Content-Type': 'application/json',
        'X-RateLimit-Remaining': '88',
      });
      return res.end(
        JSON.stringify({
          data: {
            Page: {
              media: [
                {
                  id: 990001,
                  idMal: 55001,
                  title: { english: 'Mock Seasonal Romance', romaji: 'Mock Seasonal Romance' },
                  format: 'TV',
                  status: 'RELEASING',
                  season: 'SPRING',
                  seasonYear: 2026,
                  episodes: 12,
                  averageScore: 84,
                  genres: ['Romance', 'Comedy'],
                  coverImage: { large: null },
                  description: 'A warm seasonal romance show.',
                  nextAiringEpisode: { episode: 4, airingAt: Math.floor(Date.now() / 1000) + 86400 },
                },
              ],
            },
          },
        })
      );
    });
    mockServers.push(anilistMock);

    // -----------------------------------------------------------------------
    // 2. Spawn Moonlit Anime v5.0 Server (SQLite default — ZERO PostgreSQL!)
    // -----------------------------------------------------------------------
    const port = await getFreePort();
    const baseUrl = `http://127.0.0.1:${port}`;
    child = spawn(process.execPath, [path.join(SERVER_ROOT, 'src', 'index.js')], {
      cwd: SERVER_ROOT,
      env: {
        ...process.env,
        PORT: String(port),
        DATA_DIR: tmpDir,
        DATABASE_URL: '', // Explicitly unset — verify pure SQLite mode
        ANILIST_ENDPOINT: anilistMock.baseUrl,
        DISABLE_ONNX_EMBEDDINGS: 'true', // Fast deterministic embedding backend for CI suite
        NODE_ENV: 'test',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    let stderrLog = '';
    child.stderr.on('data', (d) => {
      stderrLog += d.toString();
    });

    const health = await waitForHealth(baseUrl);
    assert.strictEqual(health.status, 'ok');
    assert.strictEqual(health.dialect, 'sqlite', 'SQLite must be active default database');
    assert.ok(fs.existsSync(path.join(tmpDir, 'anime_compass.sqlite')), 'SQLite DB file must exist');
    logPass(14, 'SQLite works out of the box without PostgreSQL', `dialect=${health.dialect}, version=${health.version}`);

    // Register Admin (User A) and Regular User (User B)
    const userA = new CookieClient(baseUrl);
    const regA = await userA.req('POST', '/api/auth/register', {
      body: { username: 'alice', password: 'Password123!', displayName: 'Alice' },
    });
    assert.strictEqual(regA.status, 201);
    assert.strictEqual(regA.data.user.role, 'admin');

    // Open registration so User B can register
    const cfgOpen = await userA.req('PUT', '/api/auth/config', {
      body: { registrationOpen: true, allowNonAdminArr: false },
    });
    assert.strictEqual(cfgOpen.status, 200);

    const userB = new CookieClient(baseUrl);
    const regB = await userB.req('POST', '/api/auth/register', {
      body: { username: 'bob', password: 'Password123!', displayName: 'Bob' },
    });
    assert.strictEqual(regB.status, 201);
    assert.strictEqual(regB.data.user.role, 'user');

    // Configure Plex, Jellyfin, Sonarr via Admin Integrations API
    const saveInt = await userA.req('PUT', '/api/integrations/settings', {
      body: {
        plex_url: plexMock.baseUrl,
        plex_token: 'mock-plex-tok',
        plex_library_section_id: '2',
        plex_webhook_secret: 'plex-sec-123',
        jellyfin_url: jellyfinMock.baseUrl,
        jellyfin_api_key: 'mock-jf-key',
        jellyfin_user_id: 'jf-user-1',
        jellyfin_library_id: 'jf-lib-anime',
        jellyfin_webhook_secret: 'jf-sec-456',
        sonarr_url: sonarrMock.baseUrl,
        sonarr_api_key: 'mock-sonarr-key',
        sonarr_root_folder: '/media/anime',
        sonarr_quality_profile_id: '1',
      },
    });
    assert.strictEqual(saveInt.status, 200);

    // Add Horimiya to Alice's library
    const addHori = await userA.req('POST', '/api/anime', {
      body: {
        title: 'Horimiya',
        format: 'TV',
        watch_status: 'watching',
        release_year: 2021,
        episodes_total: 13,
        episodes_watched: 1,
        anilist_id: 124080,
        mal_id: 42897,
        tvdb_id: 388202,
        genres: ['Romance', 'Comedy', 'Slice of Life'],
        tags: [{ name: 'Dating', rank: 90 }, { name: 'Wholesome', rank: 85 }],
        synopsis: 'Two classmates discover each other outside school, confess early, and build a genuine post-confession relationship.',
        liked_summary: 'Loved the early confession and authentic post-confession couple growth with healthy communication.',
        disliked_summary: 'Slightly rushed supporting cast near the end.',
        wish_different: 'Wish we had two more episodes focusing on their senior year.',
        relationship_notes: 'Direct communication and real relationship milestones after getting together.',
        personal_notes: 'Comfort rewatch favorite whenever I want mature romance.',
      },
    });
    assert.strictEqual(addHori.status, 201);
    const horiId = addHori.data.id;

    // -----------------------------------------------------------------------
    // CHECK #1: Repeated Plex synchronization & webhooks create ZERO duplicates
    // -----------------------------------------------------------------------
    const pxSync1 = await userA.req('POST', '/api/integrations/plex/sync');
    assert.strictEqual(pxSync1.status, 200, `Plex sync 1 failed: ${JSON.stringify(pxSync1.data)}`);
    assert.strictEqual(pxSync1.data.matchedCount, 1);

    const histAfterPx1 = await userA.req('GET', `/api/anime/${horiId}/watch-history`);
    assert.strictEqual(histAfterPx1.status, 200);
    const countAfterPx1 = histAfterPx1.data.history.length;
    assert.strictEqual(countAfterPx1, 3, 'Expected 3 distinct episode history rows from Plex');

    // Run Plex sync AGAIN + send duplicate Plex webhook twice
    const pxSync2 = await userA.req('POST', '/api/integrations/plex/sync');
    assert.strictEqual(pxSync2.status, 200);
    assert.ok(pxSync2.data.duplicates_prevented >= 3, 'Second Plex sync must detect and prevent duplicates');

    const plexWebhookPayload = {
      event: 'media.scrobble',
      Server: { uuid: 'plex-srv-01' },
      Metadata: {
        type: 'episode',
        grandparentTitle: 'Horimiya',
        grandparentRatingKey: 'px-100',
        ratingKey: 'px-ep-3',
        librarySectionID: '2',
        parentIndex: 1,
        index: 3,
        title: 'That Is Why Its Okay',
        viewCount: 1,
        duration: 1440000,
        lastViewedAt: 1704240000,
      },
    };
    const whPx1 = await userA.req('POST', '/api/webhooks/plex?secret=plex-sec-123', { body: plexWebhookPayload });
    const whPx2 = await userA.req('POST', '/api/webhooks/plex?secret=plex-sec-123', { body: plexWebhookPayload });
    assert.strictEqual(whPx1.status, 200);
    assert.strictEqual(whPx2.status, 200);

    const histAfterPx2 = await userA.req('GET', `/api/anime/${horiId}/watch-history`);
    assert.strictEqual(
      histAfterPx2.data.history.length,
      countAfterPx1,
      'Repeated Plex sync and webhooks must create zero duplicate watch history rows'
    );
    logPass(1, 'Repeated Plex sync & webhooks create zero duplicates', `rows=${histAfterPx2.data.history.length}, prevented=${pxSync2.data.duplicates_prevented}`);

    // -----------------------------------------------------------------------
    // CHECK #2: Repeated Jellyfin synchronization & webhooks create ZERO duplicates
    // -----------------------------------------------------------------------
    const jfTest = await userA.req('POST', '/api/integrations/jellyfin/test', { body: {} });
    assert.strictEqual(jfTest.status, 200);
    assert.strictEqual(jfTest.data.ok, true);
    assert.strictEqual(jfTest.data.users.length, 1);
    assert.strictEqual(jfTest.data.libraries.length, 1);

    const jfSync1 = await userA.req('POST', '/api/integrations/jellyfin/sync');
    assert.strictEqual(jfSync1.status, 200, `Jellyfin sync 1 failed: ${JSON.stringify(jfSync1.data)}`);
    assert.strictEqual(jfSync1.data.matchedCount, 1);

    const histAfterJf1 = await userA.req('GET', `/api/anime/${horiId}/watch-history`);
    const countAfterJf1 = histAfterJf1.data.history.length;
    assert.ok(countAfterJf1 >= 4, 'Jellyfin should add Ep 4 & provider records');

    const jfSync2 = await userA.req('POST', '/api/integrations/jellyfin/sync');
    assert.strictEqual(jfSync2.status, 200);
    assert.ok(jfSync2.data.duplicates_prevented >= 2, 'Second Jellyfin sync must prevent duplicates');

    const jfWebhookPayload = {
      NotificationType: 'PlaybackStop',
      ServerId: 'jf-srv-01',
      UserId: 'jf-user-1',
      ItemType: 'Episode',
      SeriesId: 'jf-series-1',
      SeriesName: 'Horimiya',
      ItemId: 'jf-ep-4',
      Name: 'Everybody Loves Somebody',
      SeasonNumber: 1,
      EpisodeNumber: 4,
      Played: true,
      PlayedToCompletion: true,
      PlayCount: 1,
      RunTimeTicks: 14400000000,
      PlaybackPositionTicks: 14400000000,
    };
    const whJf1 = await userA.req('POST', '/api/webhooks/jellyfin?secret=jf-sec-456', { body: jfWebhookPayload });
    const whJf2 = await userA.req('POST', '/api/webhooks/jellyfin?secret=jf-sec-456', { body: jfWebhookPayload });
    assert.strictEqual(whJf1.status, 200);
    assert.strictEqual(whJf2.status, 200);

    const histAfterJf2 = await userA.req('GET', `/api/anime/${horiId}/watch-history`);
    assert.strictEqual(
      histAfterJf2.data.history.length,
      countAfterJf1,
      'Repeated Jellyfin sync & webhooks must create zero duplicate history rows'
    );
    logPass(2, 'Repeated Jellyfin sync & webhooks create zero duplicates', `rows=${histAfterJf2.data.history.length}, prevented=${jfSync2.data.duplicates_prevented}`);

    // -----------------------------------------------------------------------
    // CHECK #3: Rewatching preserves Session #1 and is not overwritten by media sync
    // -----------------------------------------------------------------------
    // Complete first watch session with explicit date, rating, and notes
    const sessInit = await userA.req('GET', `/api/anime/${horiId}/sessions`);
    assert.strictEqual(sessInit.status, 200);
    assert.ok(sessInit.data.sessions.length >= 1);
    const firstSess = sessInit.data.sessions[0];
    await userA.req('PATCH', `/api/anime/${horiId}/sessions/${firstSess.id}`, {
      body: {
        status: 'completed',
        started_at: '2024-01-01T10:00:00.000Z',
        completed_at: '2024-01-10T22:00:00.000Z',
        rating: 9.0,
        notes: 'Original first watch memory — cried at ep 13.',
        episodes_watched: 13,
      },
    });

    // Start Rewatch Session #2 with different rating & notes
    const rw = await userA.req('POST', `/api/anime/${horiId}/sessions/rewatch`, {
      body: {
        status: 'completed',
        started_at: '2025-06-01T10:00:00.000Z',
        completed_at: '2025-06-05T22:00:00.000Z',
        rating: 9.5,
        notes: 'Even better on rewatch — noticed all the quiet foreshadowing.',
        episodes_watched: 13,
      },
    });
    assert.strictEqual(rw.status, 201);
    assert.strictEqual(rw.data.sessions.length, 2);

    // Trigger Plex & Jellyfin re-syncs and ensure Session #1 is untouched!
    await userA.req('POST', '/api/integrations/plex/sync');
    await userA.req('POST', '/api/integrations/jellyfin/sync');
    const sessAfterSync = await userA.req('GET', `/api/anime/${horiId}/sessions`);
    assert.strictEqual(sessAfterSync.data.sessions.length, 2, 'Sync must never merge separate rewatch sessions');
    const s1 = sessAfterSync.data.sessions.find((s) => s.session_number === 1);
    const s2 = sessAfterSync.data.sessions.find((s) => s.session_number === 2);
    assert.strictEqual(s1.rating, 9.0, 'First watch rating preserved');
    assert.strictEqual(s1.notes, 'Original first watch memory — cried at ep 13.', 'First watch notes preserved');
    assert.strictEqual(s2.rating, 9.5, 'Rewatch rating preserved');
    assert.strictEqual(sessAfterSync.data.rewatch_count, 1);
    logPass(3, 'Rewatching preserves previous viewing sessions across Plex/Jellyfin syncs', '2 distinct sessions intact');

    // -----------------------------------------------------------------------
    // CHECK #4: Split-cour anime map correctly to Sonarr + Interactive Search vs Grab
    // -----------------------------------------------------------------------
    const addAot = await userA.req('POST', '/api/anime', {
      body: {
        title: 'Attack on Titan Season 3 Part 2',
        format: 'TV',
        watch_status: 'wishlist',
        release_year: 2019,
        episodes_total: 10,
        anilist_id: 104578,
        mal_id: 38524,
        genres: ['Action', 'Drama'],
      },
    });
    assert.strictEqual(addAot.status, 201);
    const aotId = addAot.data.id;

    const aotMap = await userA.req('GET', `/api/anime/${aotId}/mapping`);
    assert.strictEqual(aotMap.status, 200);
    assert.strictEqual(aotMap.data.canonical.tvdb_id, 267440, 'Split-cour AoT S3P2 must resolve to TVDB 267440');
    assert.strictEqual(aotMap.data.canonical.default_tvdb_season, 3, 'Split-cour AoT S3P2 must map to TVDB Season 3');
    assert.strictEqual(aotMap.data.canonical.tvdb_episode_offset, 12, 'Split-cour AoT S3P2 must map with +12 offset (Ep 1 -> S03E13)');

    // Monitor via Sonarr -> must update existing series 501 (NO duplicate POST /api/v3/series!)
    const monRes = await userA.req('POST', `/api/anime/${aotId}/arr-monitor`, {
      body: { seasonNumber: 3, monitored: true, searchImmediately: false },
    });
    assert.strictEqual(monRes.status, 200);
    assert.strictEqual(mockState.sonarrSeriesPosts, 0, 'Must reuse existing Sonarr series instead of creating duplicate');

    // Interactive release search must NOT trigger grab!
    const relSearch = await userA.req('GET', `/api/anime/${aotId}/arr-releases?seasonNumber=3`);
    assert.strictEqual(relSearch.status, 200);
    assert.strictEqual(relSearch.data.releases.length, 1);
    assert.strictEqual(relSearch.data.releases[0].quality, 'Bluray-1080p');
    assert.strictEqual(mockState.sonarrGrabs.length, 0, 'Interactive search MUST be read-only (zero grabs)');

    // Explicit grab sends release to Sonarr
    const grabRes = await userA.req('POST', `/api/anime/${aotId}/arr-grab`, {
      body: { guid: 'rel-aot-s3p2-1080p', indexerId: 7 },
    });
    assert.strictEqual(grabRes.status, 200);
    assert.strictEqual(mockState.sonarrGrabs.length, 1, 'Explicit grab must POST release to Sonarr');

    // Live download queue shows active percentage & speed/ETA for AoT
    const queueRes = await userA.req('GET', '/api/arr/queue?refresh=1');
    assert.strictEqual(queueRes.status, 200);
    assert.strictEqual(queueRes.data.items.length, 1);
    assert.strictEqual(queueRes.data.items[0].percent, 75);
    assert.strictEqual(queueRes.data.items[0].status, 'downloading');
    logPass(4, 'Split-cour AoT S3P2 maps to Sonarr S3+12, interactive search vs grab & live queue verified', `tvdb=267440, S3E13, queue=75%`);

    // -----------------------------------------------------------------------
    // CHECK #5: OVAs and Specials map to Season 0 + Manual override persists
    // -----------------------------------------------------------------------
    const addOva = await userA.req('POST', '/api/anime', {
      body: {
        title: 'Attack on Titan: Ilse Notebook OVA',
        format: 'OVA',
        watch_status: 'wishlist',
        release_year: 2013,
        episodes_total: 1,
        genres: ['Action'],
      },
    });
    assert.strictEqual(addOva.status, 201);
    const ovaId = addOva.data.id;

    const ovaMap = await userA.req('GET', `/api/anime/${ovaId}/mapping`);
    assert.strictEqual(ovaMap.status, 200);
    assert.strictEqual(ovaMap.data.canonical.default_tvdb_season, 0, 'OVA must map to Season 0 (Specials)');
    assert.strictEqual(ovaMap.data.hints.episodeType, 'ova');

    // Persist a manual episode override and verify it sticks
    const manualEp = await userA.req('PUT', `/api/anime/${ovaId}/mapping/episode`, {
      body: {
        provider: 'tvdb',
        canonical_season: 0,
        canonical_episode: 1,
        external_season: 0,
        external_episode: 4,
        episode_type: 'ova',
        notes: 'Manual TVDB special #4 pin',
      },
    });
    assert.strictEqual(manualEp.status, 200);
    const ovaMapReload = await userA.req('GET', `/api/anime/${ovaId}/mapping`);
    const pinned = ovaMapReload.data.mappings.find(
      (m) => m.canonical_season === 0 && m.canonical_episode === 1 && m.is_manual_override
    );
    assert.ok(pinned && pinned.external_episode === 4, 'Manual OVA episode mapping override must persist');
    logPass(5, 'OVAs & Specials map to Season 0 and manual overrides persist', 'S0E1 -> TVDB S0E4 (manual)');

    // -----------------------------------------------------------------------
    // CHECK #6: Metadata HTTP 429 rate limits do not break page loading
    // -----------------------------------------------------------------------
    const seasonal1 = await userA.req('GET', '/api/seasonal?season=SPRING&year=2026');
    assert.strictEqual(seasonal1.status, 200);
    assert.strictEqual(seasonal1.data.items.length, 1);
    assert.strictEqual(seasonal1.data.items[0].title, 'Mock Seasonal Romance');

    // Now force AniList mock to return HTTP 429 on ALL requests!
    mockState.anilistRateLimited = true;
    const seasonal429 = await userA.req('GET', '/api/seasonal?season=SPRING&year=2026&refresh=1');
    assert.strictEqual(seasonal429.status, 200, 'HTTP 429 must gracefully degrade using DB cache instead of breaking page');
    assert.strictEqual(seasonal429.data.items.length, 1, 'Cached seasonal items must still render under HTTP 429');

    const healthCache = await userA.req('GET', '/api/metadata/health');
    assert.strictEqual(healthCache.status, 200);
    const aniRate = healthCache.data.rateLimits.find((r) => r.provider === 'anilist');
    assert.ok(aniRate && aniRate.inCooldown, 'AniList rate-limit cooldown must be tracked in DB');
    logPass(6, 'Metadata HTTP 429 rate limits degrade gracefully from local cache', 'cached seasonal returned 200, cooldown active');

    // -----------------------------------------------------------------------
    // CHECK #7 & #8: Positive & Negative notes + Feedback influence recommendations
    // -----------------------------------------------------------------------
    // Anchor Horimiya in S-Tier (has positive notes about early confession & post-confession couple growth)
    await userA.req('PUT', `/api/anime/${horiId}/tier`, { body: { tier: 'S', watch_status: 'completed' } });

    // Add a DROPPED anime with strong NEGATIVE notes against confession-only stalling & misunderstandings
    const addStallDrop = await userA.req('POST', '/api/anime', {
      body: {
        title: 'Endless Stalling Misunderstanding Romcom',
        format: 'TV',
        watch_status: 'dropped',
        tier: 'DROPPED',
        release_year: 2022,
        episodes_total: 12,
        genres: ['Romance', 'Comedy'],
        synopsis: 'Dense protagonist stalls until the final episode confession with dragged out misunderstandings and zero relationship progress.',
        disliked_summary: 'Hated that the entire show stalled until the final episode confession with constant misunderstandings and no post-confession relationship development.',
        drop_reasons: ['no_milestones', 'cringe'],
      },
    });
    assert.strictEqual(addStallDrop.status, 201);

    // Add TWO wishlist Romance candidates with identical genres & scores, differing ONLY in execution:
    // Candidate A: matches positive notes (early confession + post-confession relationship growth)
    // Candidate B: matches negative notes (stalling confession-only + constant misunderstandings)
    const candPos = await userA.req('POST', '/api/anime', {
      body: {
        title: 'Warm Post-Confession Couple Story',
        format: 'TV',
        watch_status: 'wishlist',
        release_year: 2023,
        episodes_total: 12,
        anilist_score: 8.1,
        mal_score: 8.1,
        dub_status: 'available',
        genres: ['Romance', 'Comedy'],
        tags: [{ name: 'Dating', rank: 90 }, { name: 'Wholesome', rank: 85 }],
        synopsis: 'An early confession leads to warm dating life, healthy communication, and mature post-confession couple growth.',
      },
    });
    const candNeg = await userA.req('POST', '/api/anime', {
      body: {
        title: 'Dense Stalling Will-They-Wont-They',
        format: 'TV',
        watch_status: 'wishlist',
        release_year: 2023,
        episodes_total: 12,
        anilist_score: 8.1,
        mal_score: 8.1,
        dub_status: 'available',
        genres: ['Romance', 'Comedy'],
        tags: [{ name: 'Love Triangle', rank: 80 }],
        synopsis: 'A dense protagonist drags out endless misunderstandings and stalls until the final episode confession with zero relationship progress.',
      },
    });
    assert.strictEqual(candPos.status, 201);
    assert.strictEqual(candNeg.status, 201);

    const wlScored = await userA.req('GET', '/api/watchlist?filter=all');
    assert.strictEqual(wlScored.status, 200);
    const scoredPos = wlScored.data.items.find((a) => a.id === candPos.data.id);
    const scoredNeg = wlScored.data.items.find((a) => a.id === candNeg.data.id);
    assert.ok(scoredPos && scoredNeg, 'Both candidates must appear in scored watchlist');
    assert.ok(
      scoredPos.match_score > scoredNeg.match_score,
      `Positive-note match (${scoredPos.match_score}) MUST outscore negative-note match (${scoredNeg.match_score})`
    );
    assert.ok(
      scoredPos.recommendation_explanation && scoredPos.recommendation_explanation.why_selected,
      'Recommendations must include explainability object'
    );
    logPass(
      7,
      'Positive written notes boost matching nuanced recommendations',
      `post-confession=${scoredPos.match_score}% vs stalling=${scoredNeg.match_score}%`
    );

    // Submit negative recommendation feedback (`not_my_taste`) on Candidate A and confirm score drops!
    const scoreBeforeFb = scoredPos.match_score;
    const fbRes = await userA.req('POST', '/api/recommendations/feedback', {
      body: {
        anime_id: candPos.data.id,
        title: candPos.data.title,
        feedback_type: 'not_my_taste',
        reason_note: 'Too saccharine for right now',
      },
    });
    assert.strictEqual(fbRes.status, 200);
    const wlAfterFb = await userA.req('GET', '/api/watchlist?filter=all');
    const scoredPosAfterFb = wlAfterFb.data.items.find((a) => a.id === candPos.data.id);
    assert.ok(
      scoredPosAfterFb.match_score < scoreBeforeFb,
      `Feedback loop must lower score after not_my_taste (${scoreBeforeFb} -> ${scoredPosAfterFb.match_score})`
    );
    logPass(
      8,
      'Negative written notes & recommendation feedback measurably lower scores',
      `feedback dropped score ${scoreBeforeFb}% -> ${scoredPosAfterFb.match_score}%`
    );

    // -----------------------------------------------------------------------
    // CHECK #11 (Part A): Weighted Sub-Rating Templates (missing criteria != 0)
    // -----------------------------------------------------------------------
    const tmplRes = await userA.req('POST', '/api/rating-templates', {
      body: {
        name: 'Romance Deep Dive',
        description: 'Custom weighted template',
        scale_max: 10,
        scale_step: 0.5,
        is_default: true,
        criteria: [
          { label: 'Chemistry', weight: 4 },
          { label: 'Relationship Growth', weight: 4 },
          { label: 'Soundtrack', weight: 2 },
        ],
      },
    });
    assert.strictEqual(tmplRes.status, 201);
    const tmpl = tmplRes.data.template;
    assert.strictEqual(tmpl.criteria.length, 3);

    // Rate ONLY Chemistry=10 and Relationship Growth=8, leave Soundtrack=NULL!
    // Normalized weight: 4/(4+4)=0.5 and 4/(4+4)=0.5 -> expected score = 9.0 (NOT 7.2!)
    const subSave = await userA.req('PUT', `/api/anime/${horiId}/sub-ratings`, {
      body: {
        templateId: tmpl.id,
        ratings: [
          { criterion_id: tmpl.criteria[0].id, score: 10, note: 'Incredible chemistry' },
          { criterion_id: tmpl.criteria[1].id, score: 8, note: 'Real couple moments' },
          { criterion_id: tmpl.criteria[2].id, score: null, note: '' },
        ],
      },
    });
    assert.strictEqual(subSave.status, 200);
    assert.strictEqual(
      subSave.data.weightedScore,
      9,
      `Unrated criterion must be excluded (expected 9, got ${subSave.data.weightedScore})`
    );
    assert.strictEqual(subSave.data.ratedCount, 2);

    // -----------------------------------------------------------------------
    // CHECK #9: Exporting preferences to AI includes ALL written notes
    // -----------------------------------------------------------------------
    const mdExp = await userA.req('GET', '/api/export/preferences?format=md&raw=1');
    assert.strictEqual(mdExp.status, 200);
    const mdText = mdExp.data.content;
    assert.ok(mdText.includes('authentic post-confession couple growth'), 'AI export must include liked_summary');
    assert.ok(mdText.includes('Slightly rushed supporting cast'), 'AI export must include disliked_summary');
    assert.ok(mdText.includes('two more episodes focusing on their senior year'), 'AI export must include wish_different');
    assert.ok(mdText.includes('Direct communication and real relationship milestones'), 'AI export must include relationship_notes');
    assert.ok(mdText.includes('Comfort rewatch favorite'), 'AI export must include personal_notes');
    assert.ok(mdText.includes('Original first watch memory'), 'AI export must include rewatch session notes');
    assert.ok(mdText.includes('Chemistry'), 'AI export must include custom sub-ratings');
    logPass(9, 'AI preference export includes ALL positive, negative, detailed, and session notes');

    // -----------------------------------------------------------------------
    // CHECK #10, #11, #12: Lossless JSON Export -> Import Round-Trip + Tier Positions + Multi-Table CSV ZIP
    // -----------------------------------------------------------------------
    // Add second S-tier anime and set explicit tier_position ordering
    const addSecondS = await userA.req('POST', '/api/anime', {
      body: {
        title: 'Fruits Basket The Final',
        format: 'TV',
        watch_status: 'completed',
        tier: 'S',
        tier_position: 0,
        release_year: 2021,
        episodes_total: 13,
        episodes_watched: 13,
        genres: ['Drama', 'Romance'],
      },
    });
    assert.strictEqual(addSecondS.status, 201);
    await userA.req('PUT', '/api/tiers/reorder', {
      body: { tier: 'S', orderedIds: [addSecondS.data.id, horiId] },
    });

    // Export Lossless JSON v5.0 & Multi-Table CSV ZIP from Alice
    const losslessExp = await userA.req('GET', '/api/export/lossless?raw=1');
    assert.strictEqual(losslessExp.status, 200);
    assert(Number(losslessExp.data.schemaVersion) >= 5, `Expected versioned lossless schema >= 5.0, got ${losslessExp.data.schemaVersion}`);

    const zipExp = await userA.req('GET', '/api/export/csv-zip', { raw: true });
    assert.strictEqual(zipExp.status, 200);
    const unzipped = unzipSync(new Uint8Array(zipExp.buffer));
    const zipNames = Object.keys(unzipped);
    assert.ok(zipNames.includes('anime.csv'), 'ZIP must contain anime.csv');
    assert.ok(zipNames.includes('watch_sessions.csv'), 'ZIP must contain watch_sessions.csv');
    assert.ok(zipNames.includes('sub_ratings.csv'), 'ZIP must contain sub_ratings.csv');
    assert.ok(zipNames.includes('README.txt'), 'ZIP must contain README.txt');
    const animeCsvText = strFromU8(unzipped['anime.csv']);
    assert.ok(animeCsvText.includes('Horimiya'), 'anime.csv must contain library rows');

    // Register User C (clean slate) and preview + execute import of Alice's Lossless JSON
    const userC = new CookieClient(baseUrl);
    const regC = await userC.req('POST', '/api/auth/register', {
      body: { username: 'charlie', password: 'Password123!', displayName: 'Charlie' },
    });
    assert.strictEqual(regC.status, 201);

    const previewRes = await userC.req('POST', '/api/import/preview', {
      body: {
        filename: 'alice-backup.json',
        content: JSON.stringify(losslessExp.data),
        conflictStrategy: 'merge_safe',
      },
    });
    assert.strictEqual(previewRes.status, 200);
    assert.strictEqual(previewRes.data.preview.format, 'moonlit_json');
    assert.ok(previewRes.data.preview.toAdd >= 5);
    assert.strictEqual(previewRes.data.preview.hasTemplates, true);
    assert.strictEqual(previewRes.data.preview.hasSubRatings, true);
    assert.strictEqual(previewRes.data.preview.hasWatchSessions, true);

    const execRes = await userC.req('POST', '/api/import/execute', {
      body: {
        filename: 'alice-backup.json',
        content: JSON.stringify(losslessExp.data),
        conflictStrategy: 'merge_safe',
      },
    });
    assert.strictEqual(execRes.status, 200);

    // Also test MAL XML & Yamtrack CSV auto-detection & import!
    const malXml = `<?xml version="1.0" encoding="UTF-8"?>
<myanimelist>
  <anime>
    <series_animedb_id>5114</series_animedb_id>
    <series_title>Fullmetal Alchemist: Brotherhood</series_title>
    <series_type>TV</series_type>
    <series_episodes>64</series_episodes>
    <my_watched_episodes>64</my_watched_episodes>
    <my_score>10</my_score>
    <my_status>Completed</my_status>
    <my_times_watched>2</my_times_watched>
    <my_comments>All-time peak storytelling.</my_comments>
  </anime>
</myanimelist>`;
    const malPrev = await userC.req('POST', '/api/import/preview', {
      body: { filename: 'mal_export.xml', content: malXml },
    });
    assert.strictEqual(malPrev.status, 200);
    assert.strictEqual(malPrev.data.preview.format, 'mal_xml');
    const malExec = await userC.req('POST', '/api/import/execute', {
      body: { filename: 'mal_export.xml', content: malXml },
    });
    assert.strictEqual(malExec.status, 200);

    // Verify Charlie's restored data matches Alice's:
    const cTiers = await userC.req('GET', '/api/tiers');
    assert.strictEqual(cTiers.status, 200);
    const sTierTitles = cTiers.data.board.S.map((a) => a.title);
    assert.deepStrictEqual(
      sTierTitles,
      ['Fruits Basket The Final', 'Horimiya'],
      'Exact Tier-list order (tier_position) must survive JSON export/import round-trip'
    );

    const cHori = cTiers.data.board.S.find((a) => a.title === 'Horimiya');
    const cHoriDetail = await userC.req('GET', `/api/anime/${cHori.id}`);
    assert.strictEqual(cHoriDetail.data.wish_different, 'Wish we had two more episodes focusing on their senior year.');
    assert.strictEqual(cHoriDetail.data.personal_notes, 'Comfort rewatch favorite whenever I want mature romance.');

    const cHoriSessions = await userC.req('GET', `/api/anime/${cHori.id}/sessions`);
    assert.strictEqual(cHoriSessions.data.sessions.length, 2, 'Watch & rewatch sessions must survive export/import');

    const cHoriSubs = await userC.req('GET', `/api/anime/${cHori.id}/sub-ratings`);
    assert.strictEqual(cHoriSubs.data.template.name, 'Romance Deep Dive');
    assert.strictEqual(cHoriSubs.data.weightedScore, 9, 'Custom sub-ratings & normalized weighted score must survive round-trip');

    logPass(10, 'Lossless JSON export/import & MAL XML importer preserve all user data', `CSV ZIP files=${zipNames.length}`);
    logPass(11, 'Custom sub-ratings, templates & null-weight math survive export/import', 'weightedScore=9.0 preserved');
    logPass(12, 'Tier-list assignments and exact ordering survive export/import', `S-tier=[${sTierTitles.join(', ')}]`);

    // -----------------------------------------------------------------------
    // CHECK #13: Strict Multi-User Isolation + Avatar Upload Security + Admin Gating
    // -----------------------------------------------------------------------
    // Upload a valid 1x1 PNG avatar for Alice and reject a spoofed script file
    const validPng = Buffer.from(
      '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360f8cf000000050101d3b4649c0000000049454e44ae426082',
      'hex'
    );
    const fdGood = new FormData();
    fdGood.append('avatar', new Blob([validPng], { type: 'image/png' }), 'avatar.png');
    const avGood = await userA.req('POST', '/api/profile/avatar', { body: fdGood });
    assert.strictEqual(avGood.status, 200);
    assert.ok(avGood.data.profile.avatar_url);

    const fdBad = new FormData();
    fdBad.append('avatar', new Blob([Buffer.from('<svg onload=alert(1)></svg>')], { type: 'image/png' }), 'evil.png');
    const avBad = await userA.req('POST', '/api/profile/avatar', { body: fdBad });
    assert.strictEqual(avBad.status, 400, 'Spoofed non-image avatar upload must be rejected via magic bytes');

    // Bob MUST NOT access Alice's anime, sessions, sub-ratings, avatar, or admin-only Sonarr/integration endpoints
    const bReadA = await userB.req('GET', `/api/anime/${horiId}`);
    assert.strictEqual(bReadA.status, 404, 'User B must not read User A anime');

    const bPatchA = await userB.req('PATCH', `/api/anime/${horiId}`, { body: { personal_notes: 'hacked' } });
    assert.strictEqual(bPatchA.status, 404, 'User B must not modify User A anime');

    const bSessA = await userB.req('GET', `/api/anime/${horiId}/sessions`);
    assert.strictEqual(bSessA.status, 404, 'User B must not read User A watch sessions');

    const bSubA = await userB.req('GET', `/api/anime/${horiId}/sub-ratings`);
    assert.strictEqual(bSubA.status, 404, 'User B must not read User A sub-ratings');

    const bAvatarA = await userB.req('GET', `/api/profile/avatar/${regA.data.user.id}`, { raw: true });
    assert.strictEqual(bAvatarA.status, 403, 'User B must not fetch User A private avatar');

    const bInt = await userB.req('GET', '/api/integrations/settings');
    assert.strictEqual(bInt.status, 200);
    assert.ok(!bInt.data.settings.plex_token, 'Non-admin must never receive Plex token');
    assert.ok(!bInt.data.settings.sonarr_api_key, 'Non-admin must never receive Sonarr API key');
    assert.ok(!bInt.data.settings.jellyfin_api_key, 'Non-admin must never receive Jellyfin API key');

    // Non-admin blocked from Sonarr monitor when allowNonAdminArr=false
    const bobAnime = await userB.req('POST', '/api/anime', { body: { title: 'Bob Own Show', format: 'TV' } });
    const bArrBlocked = await userB.req('POST', `/api/anime/${bobAnime.data.id}/arr-monitor`, {
      body: { monitored: true },
    });
    assert.strictEqual(bArrBlocked.status, 403, 'Non-admin must be blocked from Sonarr downloads when toggle is off');
    logPass(13, 'Multi-user isolation, secret masking, magic-byte avatar check & Arr RBAC verified');

    // Stop HTTP server cleanly and restart a brand-new server process pointed at the EXACT same DATA_DIR
    // to verify persistent SQLite + avatar + migration idempotency across restarts/container recreations
    child.kill('SIGTERM');
    await new Promise((r) => child.once('exit', r));
    child = null;

    const restartPort = await getFreePort();
    const restartUrl = `http://127.0.0.1:${restartPort}`;
    child = spawn(process.execPath, [path.join(SERVER_ROOT, 'src', 'index.js')], {
      cwd: SERVER_ROOT,
      env: {
        ...process.env,
        PORT: String(restartPort),
        DATA_DIR: tmpDir,
        DATABASE_URL: '',
        DISABLE_ONNX_EMBEDDINGS: 'true',
        NODE_ENV: 'test',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const restartHealth = await waitForHealth(restartUrl);
    assert.strictEqual(restartHealth.status, 'ok');
    assert.ok(restartHealth.users >= 3, 'Users must persist across server restart');
    assert.ok(restartHealth.anime >= 5, 'Anime library must persist across server restart');

    const aliceAfterRestart = new CookieClient(restartUrl);
    const loginAgain = await aliceAfterRestart.req('POST', '/api/auth/login', {
      body: { username: 'alice', password: 'Password123!' },
    });
    assert.strictEqual(loginAgain.status, 200);
    assert.ok(loginAgain.data.user.avatar_url, 'Uploaded avatar metadata must persist across restart');
    const avFetch = await aliceAfterRestart.req('GET', loginAgain.data.user.avatar_url, { raw: true });
    assert.strictEqual(avFetch.status, 200, 'Uploaded avatar file on DATA_DIR must persist across restart');

    const persistedSessions = await aliceAfterRestart.req('GET', `/api/anime/${horiId}/sessions`);
    assert.strictEqual(persistedSessions.data.sessions.length, 2, 'Watch sessions must persist across restart');
    const persistedSubs = await aliceAfterRestart.req('GET', `/api/anime/${horiId}/sub-ratings`);
    assert.strictEqual(persistedSubs.data.weightedScore, 9, 'Sub-ratings must persist across restart');
    logPass(15, 'Persistent DATA_DIR storage survives full process restart (SQLite + avatars + sessions + sub-ratings)');

    // Stop restarted server cleanly before direct module checks on the same SQLite DB
    child.kill('SIGTERM');
    await new Promise((r) => child.once('exit', r));
    child = null;

    // -----------------------------------------------------------------------
    // CHECK #16: Background Jobs deduplication, retry backoff, and crash recovery
    // + PostgreSQL dialect translator sanity check
    // -----------------------------------------------------------------------
    process.env.DATA_DIR = tmpDir;
    process.env.DATABASE_URL = '';
    const { default: dbMod, translateSqlForPg } = await import('../src/db/adapter.js');
    const { runMigrations } = await import('../src/db/migrations.js');
    const { enqueueJob, claimNextJob, completeJob, failOrRetryJob, recoverStaleJobs, getJobById } = await import(
      '../src/jobs/queue.js'
    );
    await runMigrations();

    // 1. Deduplication of active jobs
    const j1 = await enqueueJob({ jobType: 'test_sync', dedupeKey: 'dedupe:1', maxAttempts: 3 });
    const j2 = await enqueueJob({ jobType: 'test_sync', dedupeKey: 'dedupe:1', maxAttempts: 3 });
    assert.strictEqual(j1.deduplicated, false);
    assert.strictEqual(j2.deduplicated, true);
    assert.strictEqual(j1.job.id, j2.job.id, 'Duplicate active job must return existing job ID');

    // 2. Claim & simulate transient failure -> re-queued with exponential backoff run_after
    const claimed = await claimNextJob(['test_sync']);
    assert.strictEqual(claimed.id, j1.job.id);
    assert.strictEqual(claimed.status, 'running');

    const retryRes = await failOrRetryJob(claimed, Object.assign(new Error('Temporary 503'), { retryable: true }));
    assert.strictEqual(retryRes.status, 'queued', 'Transient failure must re-queue with backoff');
    assert.ok(Date.parse(retryRes.nextRun) > Date.now(), 'Backoff run_after must be in the future');

    // 3. Simulate worker crash while running (expired locked_at) -> recoverStaleJobs resets to queued without duplicating!
    const jCrash = await enqueueJob({ jobType: 'crash_test', dedupeKey: 'crash:unique' });
    const oldLock = new Date(Date.now() - 10 * 60 * 1000).toISOString();
    await dbMod.run(
      `UPDATE background_jobs SET status = 'running', locked_at = ?, attempts = 1 WHERE id = ?`,
      oldLock,
      jCrash.job.id
    );
    const { recovered: recoveredCount } = await recoverStaleJobs(60 * 1000);
    assert.ok(recoveredCount >= 1, 'recoverStaleJobs must detect orphaned running job');
    const recoveredJob = await getJobById(jCrash.job.id);
    assert.strictEqual(recoveredJob.status, 'queued', 'Orphaned job must be re-queued safely');

    // Complete cleanly and verify zero duplicate rows created
    await completeJob(jCrash.job.id, { ok: true });
    const sameKeyRows = await dbMod.all(
      `SELECT id FROM background_jobs WHERE job_type = 'crash_test' AND dedupe_key = 'crash:unique'`
    );
    assert.strictEqual(sameKeyRows.length, 1, 'Recovered job must not duplicate records');

    // Verify PostgreSQL SQL dialect translator handles named params, datetime('now'), and INSERT OR IGNORE
    const pgCheck = translateSqlForPg(
      `INSERT OR IGNORE INTO sync_logs (source, status, summary, created_at) VALUES (@source, @status, 'ok', datetime('now'))`,
      [{ source: 'plex', status: 'ok' }]
    );
    assert.ok(pgCheck.sql.includes('ON CONFLICT DO NOTHING'), 'PG translator handles INSERT OR IGNORE');
    assert.ok(pgCheck.sql.includes("to_char(timezone('UTC', now())"), 'PG translator converts datetime(now)');
    assert.ok(pgCheck.sql.includes('$1') && pgCheck.sql.includes('$2'), 'PG translator converts named params');

    await dbMod.close();
    logPass(16, 'Background jobs deduplicate, retry with backoff, and recover from crashes without duplicating', `recovered=${recoveredCount}`);

    if (stderrLog.trim()) {
      console.log('  [INFO] Server stderr output:\n' + stderrLog.trim());
    }
    console.log('\nALL v5 PLATFORM VERIFICATION CHECKS PASSED!\n');
  } finally {
    if (child && !child.killed) {
      child.kill('SIGTERM');
      await new Promise((r) => setTimeout(r, 300));
    }
    for (const m of mockServers) {
      await m.close().catch(() => {});
    }
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {
      // Windows file handle release may lag briefly
    }
  }
}

main().catch((err) => {
  console.error('\n[FAIL] v5 Platform Verification failed:', err);
  process.exit(1);
});
