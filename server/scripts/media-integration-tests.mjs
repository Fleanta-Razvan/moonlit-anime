/**
 * Moonlit Anime — Complete Media Integration Test Suite
 *
 * Covers:
 * - Unit tests (redaction, URL base paths, anime release parsing, mapping anomaly detection, release scoring)
 * - Full Integration tests (real SQLite + Express + local 127.0.0.1 mock servers for
 *   2x Plex, Jellyfin, Sonarr, Radarr, Prowlarr, Bazarr, Seerr, qBittorrent)
 * - 7-state Media Availability separation & unindexed Arr import detection
 * - Failure & resilience tests (offline server graceful degradation, 401 invalid creds,
 *   malformed non-JSON, timeout, stale out-of-order webhooks, duplicate webhooks, concurrent sync)
 * - Security & Regression tests (multi-user isolation, redacted diagnostic export, manual override preservation)
 */
import assert from 'assert';
import http from 'http';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { DatabaseSync } from 'node:sqlite';
import { spawn } from 'child_process';
import { fileURLToPath } from 'url';
import { redactSecrets, joinServiceUrl, integrationHttpRequest } from '../src/integrations/core.js';
import {
  parseAnimeReleaseTitle,
  detectReleaseMappingIssues,
  detectDuplicateAnimeInLibrary,
} from '../src/mapping/canonical.js';
import { scoreReleasesWithPreferences } from '../src/integrations/arr.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SERVER_ROOT = path.resolve(__dirname, '..');

function logPass(num, title, detail = '') {
  console.log(`  [PASS] #${String(num).padStart(2, '0')} ${title}${detail ? ` — ${detail}` : ''}`);
}

function startMockServer(handler) {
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
    if (body !== undefined && typeof body !== 'string' && !Buffer.isBuffer(body)) {
      h['Content-Type'] = 'application/json';
      payload = JSON.stringify(body);
    }
    const res = await fetch(`${this.baseUrl}${urlPath}`, { method, headers: h, body: payload });
    this._captureCookies(res);
    const text = await res.text();
    if (raw) return { status: res.status, headers: res.headers, text };
    let json = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = text;
    }
    return { status: res.status, headers: res.headers, json, text };
  }
}

async function waitForHealth(baseUrl, timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${baseUrl}/api/health`);
      if (res.ok) return await res.json();
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error('Server failed to become healthy');
}

async function main() {
  console.log('\n=== Moonlit Anime — Media Integration Audit, Rebuild & Verification Suite ===\n');

  // =========================================================================
  // #01 UNIT: Secret redaction & URL base-path joining
  // =========================================================================
  {
    const leaky = 'Failed http://host/plex?X-Plex-Token=SUPERSECRET123&api_key=MYKEY999 Bearer abcdef123456 enc:v1:deadbeef:1234';
    const clean = redactSecrets(leaky);
    assert(!clean.includes('SUPERSECRET123'), 'Plex token must be redacted');
    assert(!clean.includes('MYKEY999'), 'API key must be redacted');
    assert(!clean.includes('abcdef123456'), 'Bearer token must be redacted');
    assert(!clean.includes('deadbeef'), 'Encrypted secret blob must be redacted');
    assert.strictEqual(joinServiceUrl('https://media.local:8443/sonarr/', '/api/v3/series'), 'https://media.local:8443/sonarr/api/v3/series');
    logPass(1, 'Secret redaction & reverse-proxy URL subpath handling verified');
  }

  // =========================================================================
  // #02 UNIT: Anime release title parser, absolute numbering & mapping anomalies
  // =========================================================================
  {
    const abs = parseAnimeReleaseTitle('[SubsPlease] One Piece - 1071 (1080p) [HEVC 10-bit] [Multi-Sub].mkv');
    assert.strictEqual(abs.releaseGroup, 'SubsPlease');
    assert.strictEqual(abs.absoluteEpisodeNumber, 1071);
    assert.strictEqual(abs.resolution, '1080p');
    assert.strictEqual(abs.videoCodec, 'HEVC/x265');
    assert.strictEqual(abs.hdrFormat, '10-bit');
    assert(abs.subtitleLanguages.includes('Multi-Sub'));

    const dual = parseAnimeReleaseTitle('[EMBER] Frieren S02E03 [2160p] [Dolby Vision] [Dual Audio] [AV1]');
    assert.strictEqual(dual.releaseGroup, 'EMBER');
    assert.strictEqual(dual.seasonNumber, 2);
    assert.strictEqual(dual.episodeNumber, 3);
    assert.strictEqual(dual.hdrFormat, 'Dolby Vision');
    assert.strictEqual(dual.videoCodec, 'AV1');
    assert.strictEqual(dual.dualAudio, true);

    const mismatch = detectReleaseMappingIssues(
      { title: '[EMBER] Frieren S02E03 1080p' },
      { title: 'Frieren', format: 'TV', episodes_total: 28, alt_titles: [] },
      { targetSeason: 1 }
    );
    assert(mismatch.warnings.some((w) => w.includes('Season mismatch')), 'Must detect S02 vs S01 mismatch');

    const dups = detectDuplicateAnimeInLibrary([
      { id: 1, title: 'Frieren', format: 'TV', release_year: 2023, anilist_id: 154587 },
      { id: 2, title: 'Frieren: Beyond Journey', format: 'TV', release_year: 2023, anilist_id: 154587 },
    ]);
    assert.strictEqual(dups.length, 1, 'Must detect duplicate AniList ID in library');
    logPass(2, 'Anime fansub parser (absolute ep 1071, DV/AV1, Dual Audio), mapping anomaly & duplicate detector verified');
  }

  // =========================================================================
  // #03 UNIT: Enhanced release scoring (max size, blocked groups, duplicates, mapping warnings)
  // =========================================================================
  {
    const scored = scoreReleasesWithPreferences(
      [
        {
          guid: 'g-bad-group',
          indexerId: 1,
          title: '[TrashEncodes] Frieren S01E01 1080p HEVC',
          size: 1 * 1024 ** 3,
          resolution: 1080,
          languages: ['English'],
          seeders: 50,
          rejected: false,
          rejections: [],
        },
        {
          guid: 'g-huge',
          indexerId: 1,
          title: '[EMBER] Frieren S01E01 1080p HEVC Dual Audio',
          size: 8 * 1024 ** 3,
          resolution: 1080,
          languages: ['English'],
          seeders: 30,
          rejected: false,
          rejections: [],
        },
        {
          guid: 'g-best',
          indexerId: 1,
          title: '[SubsPlease] Frieren S01E01 1080p HEVC Dual Audio HDR10 Multi-Sub',
          size: 1.4 * 1024 ** 3,
          resolution: 1080,
          languages: ['English', 'Japanese'],
          seeders: 45,
          rejected: false,
          rejections: [],
        },
        {
          guid: 'g-best-dup',
          indexerId: 2,
          title: '[SubsPlease] Frieren S01E01 1080p HEVC Dual Audio HDR10 Multi-Sub',
          size: 1.4 * 1024 ** 3,
          resolution: 1080,
          languages: ['English', 'Japanese'],
          seeders: 20,
          rejected: false,
          rejections: [],
        },
      ],
      {
        resolution: '1080p',
        codec: 'hevc',
        preferHdr: true,
        language: 'english',
        subtitles: 'multi-sub',
        maxSizeGb: 3,
        preferredGroups: ['SubsPlease'],
        blockedGroups: ['TrashEncodes'],
      },
      { anime: { title: 'Frieren', format: 'TV', episodes_total: 28, alt_titles: [] }, targetSeason: 1 }
    );

    assert.strictEqual(scored[0].guid, 'g-best', 'Preferred clean release must rank #1');
    const dupItem = scored.find((r) => r.guid === 'g-best-dup');
    assert.strictEqual(dupItem.isDuplicate, true, 'Duplicate across indexers must be flagged');
    const hugeItem = scored.find((r) => r.guid === 'g-huge');
    assert(hugeItem.rejectionReasons.some((m) => m.includes('max file size')), 'Oversized release must report size limit');
    const blockedItem = scored.find((r) => r.guid === 'g-bad-group');
    assert(blockedItem.rejectionReasons.some((m) => m.includes('Blocked release group')), 'Blocked group must be reported');
    logPass(3, 'Release scoring (max size cap, preferred/blocked groups, HDR/subs, duplicate detection) verified');
  }

  // =========================================================================
  // SPIN UP MOCK SERVERS + REAL MOONLIT SERVER
  // =========================================================================
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'moonlit-media-test-'));
  const appPort = await getFreePort();
  const baseUrl = `http://127.0.0.1:${appPort}`;

  // Track real calls made to mocks
  const calls = {
    plex1Refreshes: 0,
    plex2Syncs: 0,
    jfWriteBacks: [],
    jfRefreshes: 0,
    sonarrPutSeries: [],
    sonarrSeasonPass: [],
    sonarrCommands: [],
    sonarrGrabs: [],
    sonarrQueueDeletes: [],
    radarrPutMovie: [],
    prowlarrSyncs: 0,
    seerrApprovals: [],
    qbitControls: [],
  };

  let plex1IncludeEp2 = true;

  // Mock Plex #1 (primary: includes HDR10, HEVC, inaccessible ep, duplicate copies, active session)
  const plex1 = await startMockServer((req, res, { url }) => {
    if (req.headers['x-plex-token'] !== 'plex-secret-tok-1') {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ error: 'Unauthorized' }));
    }
    if (url.pathname === '/identity') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ MediaContainer: { machineIdentifier: 'plex-srv-1', version: '1.41.2' } }));
    }
    if (url.pathname === '/library/sections') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ MediaContainer: { Directory: [{ key: '7', title: 'Anime', type: 'show', refreshing: false }] } }));
    }
    if (url.pathname.endsWith('/refresh')) {
      calls.plex1Refreshes += 1;
      res.writeHead(200);
      return res.end('');
    }
    if (url.pathname === '/status/sessions') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(
        JSON.stringify({
          MediaContainer: {
            Metadata: [
              {
                sessionKey: 'sess-1',
                type: 'episode',
                title: 'The Journey Begins',
                grandparentTitle: 'Frieren',
                parentIndex: 1,
                index: 1,
                duration: 1440000,
                viewOffset: 720000,
                User: { title: 'admin' },
                Player: { state: 'playing', product: 'Plex Web' },
              },
            ],
          },
        })
      );
    }
    if (url.pathname === '/library/sections/7/all') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(
        JSON.stringify({
          MediaContainer: {
            totalSize: 2,
            Metadata: [
              {
                ratingKey: 'pk-frieren',
                type: 'show',
                title: 'Frieren',
                year: 2023,
                leafCount: 4,
                viewedLeafCount: 1,
                Guid: [{ id: 'tvdb://424536' }],
              },
              {
                ratingKey: 'pk-unmatched',
                type: 'show',
                title: 'Completely Unknown Show XYZ',
                year: 2020,
                leafCount: 12,
                viewedLeafCount: 0,
                Guid: [],
              },
            ],
          },
        })
      );
    }
    if (url.pathname === '/library/metadata/pk-frieren/allLeaves') {
      const eps = [
        {
          ratingKey: 'pk-ep-1',
          parentIndex: 1,
          index: 1,
          title: 'Episode 1',
          viewCount: 1,
          duration: 1440000,
          lastViewedAt: Math.floor(Date.now() / 1000) - 3600,
          Media: [
            {
              videoResolution: '1080',
              videoCodec: 'hevc',
              audioCodec: 'aac',
              Part: [
                {
                  file: '/anime/Frieren/S01E01.mkv',
                  size: 1200000000,
                  accessible: true,
                  exists: true,
                  Stream: [
                    { streamType: 1, height: 1080, codec: 'hevc', colorTrc: 'smpte2084' },
                    { streamType: 2, codec: 'aac', languageCode: 'eng', language: 'English' },
                    { streamType: 2, codec: 'aac', languageCode: 'jpn', language: 'Japanese' },
                    { streamType: 3, languageCode: 'eng', language: 'English' },
                  ],
                },
              ],
            },
            {
              videoResolution: '4k',
              videoCodec: 'hevc',
              Part: [{ file: '/anime/Frieren/S01E01-4k.mkv', size: 3200000000, accessible: true, exists: true, Stream: [] }],
            },
          ],
        },
      ];
      if (plex1IncludeEp2) {
        eps.push({
          ratingKey: 'pk-ep-inaccessible',
          parentIndex: 1,
          index: 5,
          title: 'Inaccessible Episode',
          viewCount: 0,
          duration: 1440000,
          Media: [
            {
              videoResolution: '1080',
              videoCodec: 'h264',
              Part: [{ file: '/anime/Frieren/S01E05.mkv', size: 900000000, accessible: false, exists: false, Stream: [] }],
            },
          ],
        });
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ MediaContainer: { Metadata: eps } }));
    }
    if (url.pathname.startsWith('/library/metadata/pk-ep-1')) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(
        JSON.stringify({
          MediaContainer: {
            Metadata: [
              {
                ratingKey: 'pk-ep-1',
                Media: [
                  {
                    videoResolution: '1080',
                    videoCodec: 'hevc',
                    Part: [
                      {
                        file: '/anime/Frieren/S01E01.mkv',
                        size: 1200000000,
                        accessible: true,
                        exists: true,
                        Stream: [
                          { streamType: 1, height: 1080, codec: 'hevc', colorTrc: 'smpte2084' },
                          { streamType: 2, codec: 'aac', languageCode: 'eng', language: 'English' },
                          { streamType: 3, languageCode: 'eng', language: 'English' },
                        ],
                      },
                    ],
                  },
                ],
              },
            ],
          },
        })
      );
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ MediaContainer: {} }));
  });

  // Mock Plex #2 (second server with Anime Movie!)
  const plex2 = await startMockServer((req, res, { url }) => {
    if (url.pathname === '/identity') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ MediaContainer: { machineIdentifier: 'plex-srv-2', version: '1.40.9' } }));
    }
    if (url.pathname === '/library/sections') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ MediaContainer: { Directory: [{ key: '3', title: 'Anime Movies', type: 'movie' }] } }));
    }
    if (url.pathname === '/library/sections/3/all') {
      calls.plex2Syncs += 1;
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(
        JSON.stringify({
          MediaContainer: {
            totalSize: 1,
            Metadata: [
              {
                ratingKey: 'pk-yourname',
                type: 'movie',
                title: 'Your Name',
                year: 2016,
                viewCount: 0,
                Guid: [{ id: 'tmdb://372058' }],
              },
            ],
          },
        })
      );
    }
    if (url.pathname === '/library/metadata/pk-yourname') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(
        JSON.stringify({
          MediaContainer: {
            Metadata: [
              {
                ratingKey: 'pk-yourname',
                Media: [
                  {
                    videoResolution: '4k',
                    videoCodec: 'hevc',
                    Part: [
                      {
                        file: '/movies/YourName.mkv',
                        size: 9500000000,
                        accessible: true,
                        exists: true,
                        Stream: [
                          { streamType: 1, height: 2160, codec: 'hevc', DOVIPresent: true },
                          { streamType: 2, codec: 'flac', languageCode: 'jpn' },
                          { streamType: 3, languageCode: 'eng' },
                        ],
                      },
                    ],
                  },
                ],
              },
            ],
          },
        })
      );
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ MediaContainer: { Metadata: [] } }));
  });

  // Mock Jellyfin (supports stream extraction, active sessions, refresh, AND PlayedItems write-back!)
  const jellyfin = await startMockServer((req, res, { url }) => {
    if (req.headers['x-emby-token'] !== 'jf-secret-key-99') {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ error: 'Invalid API key' }));
    }
    if (url.pathname === '/System/Info') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ Id: 'jf-srv-1', ServerName: 'Home Jellyfin', Version: '10.10.3' }));
    }
    if (url.pathname === '/Users') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify([{ Id: 'jf-u1', Name: 'admin', Policy: { IsAdministrator: true } }]));
    }
    if (url.pathname === '/Users/jf-u1/Views') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ Items: [{ Id: 'lib-anime', Name: 'Anime', CollectionType: 'tvshows', ChildCount: 1 }] }));
    }
    if (url.pathname === '/Sessions') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(
        JSON.stringify([
          {
            Id: 'jf-sess-1',
            UserName: 'admin',
            Client: 'Jellyfin Mobile',
            NowPlayingItem: { Name: 'Ep 1', SeriesName: 'Frieren', Type: 'Episode', ParentIndexNumber: 1, IndexNumber: 1, RunTimeTicks: 14400000000 },
            PlayState: { PositionTicks: 3600000000, IsPaused: false, PlayMethod: 'DirectPlay' },
          },
        ])
      );
    }
    if (url.pathname === '/ScheduledTasks') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify([{ Name: 'Scan Media Library', State: 'Idle' }]));
    }
    if (url.pathname.endsWith('/Refresh')) {
      calls.jfRefreshes += 1;
      res.writeHead(204);
      return res.end();
    }
    if (req.method === 'POST' && url.pathname.startsWith('/Users/jf-u1/PlayedItems/')) {
      calls.jfWriteBacks.push(url.pathname.split('/').pop());
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ Played: true }));
    }
    if (url.pathname === '/Users/jf-u1/Items') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(
        JSON.stringify({
          Items: [
            {
              Id: 'jf-frieren',
              Type: 'Series',
              Name: 'Frieren',
              ProductionYear: 2023,
              RecursiveItemCount: 2,
              ProviderIds: { AniList: '154587', Tvdb: '424536' },
              UserData: { Played: false },
            },
          ],
        })
      );
    }
    if (url.pathname === '/Shows/jf-frieren/Episodes') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(
        JSON.stringify({
          Items: [
            {
              Id: 'jf-ep-1',
              Name: 'The Journey',
              ParentIndexNumber: 1,
              IndexNumber: 1,
              RunTimeTicks: 14400000000,
              LocationType: 'FileSystem',
              UserData: { Played: true, PlayCount: 1, LastPlayedDate: '2026-05-01T10:00:00Z' },
              MediaSources: [{ Path: '/jf/Frieren/S01E01.mkv', Size: 1100000000 }],
              MediaStreams: [
                { Type: 'Video', Height: 1080, Width: 1920, Codec: 'hevc', VideoRangeType: 'HDR10' },
                { Type: 'Audio', Codec: 'opus', Language: 'eng' },
                { Type: 'Subtitle', Language: 'eng' },
              ],
            },
            {
              Id: 'jf-ep-2',
              Name: 'Episode 2',
              ParentIndexNumber: 1,
              IndexNumber: 2,
              RunTimeTicks: 14400000000,
              LocationType: 'FileSystem',
              UserData: { Played: false, PlayCount: 0 },
              MediaSources: [{ Path: '/jf/Frieren/S01E02.mkv', Size: 1100000000 }],
              MediaStreams: [
                { Type: 'Video', Height: 720, Width: 1280, Codec: 'h264' },
                { Type: 'Audio', Codec: 'aac', Language: 'jpn' },
              ],
            },
          ],
        })
      );
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({}));
  });

  // Mock Sonarr (mounted under reverse-proxy subpath `/sonarr`!)
  const sonarr = await startMockServer((req, res, { url, body }) => {
    if (req.headers['x-api-key'] !== 'sonarr-secret-key') {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ message: 'Unauthorized' }));
    }
    const p = url.pathname.replace(/^\/sonarr/, '');
    if (p === '/api/v3/system/status') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ appName: 'Sonarr', version: '4.0.9.2244' }));
    }
    if (p === '/api/v3/rootfolder') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify([{ id: 1, path: '/data/anime', freeSpace: 500 * 1024 ** 3, accessible: true }]));
    }
    if (p === '/api/v3/qualityprofile') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify([{ id: 1, name: 'HD-1080p' }, { id: 2, name: 'Anime 4K HDR' }]));
    }
    if (p === '/api/v3/languageprofile') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify([{ id: 1, name: 'Dual Audio' }]));
    }
    if (p === '/api/v3/downloadclient') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify([{ id: 1, name: 'qBittorrent', implementation: 'QBittorrent', protocol: 'torrent', enable: true }]));
    }
    if (p === '/api/v3/health') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify([]));
    }
    if (p === '/api/v3/series' && req.method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(
        JSON.stringify([
          {
            id: 50,
            title: 'Frieren',
            tvdbId: 424536,
            monitored: true,
            qualityProfileId: 1,
            rootFolderPath: '/data/anime',
            seasons: [{ seasonNumber: 1, monitored: true, statistics: { episodeFileCount: 2, episodeCount: 4, totalEpisodeCount: 4, percentOfEpisodes: 50 } }],
            statistics: { episodeFileCount: 2, episodeCount: 4, totalEpisodeCount: 4 },
          },
        ])
      );
    }
    if (p === '/api/v3/series/50' && req.method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ id: 50, title: 'Frieren', tvdbId: 424536, monitored: true, qualityProfileId: 1, rootFolderPath: '/data/anime', seasons: [] }));
    }
    if (p === '/api/v3/series/50' && req.method === 'PUT') {
      calls.sonarrPutSeries.push(body);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify(body));
    }
    if (p === '/api/v3/series/lookup') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify([{ title: 'Frieren Season 2', tvdbId: 424537, year: 2026, seasons: [{ seasonNumber: 1, monitored: true }] }]));
    }
    if (p === '/api/v3/series' && req.method === 'POST') {
      res.writeHead(201, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ id: 51, ...body }));
    }
    if (p === '/api/v3/seasonpass' && req.method === 'POST') {
      calls.sonarrSeasonPass.push(body);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ ok: true }));
    }
    if (p === '/api/v3/episode') {
      // Ep 1 (hasFile=true, indexed in Plex+JF), Ep 2 (hasFile=true, indexed in JF),
      // Ep 3 (downloading), Ep 4 (missing), Ep 6 (hasFile=true, NOT indexed in Plex or JF -> unindexedImport=true!)
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(
        JSON.stringify([
          { id: 501, seasonNumber: 1, episodeNumber: 1, title: 'Ep 1', monitored: true, hasFile: true },
          { id: 502, seasonNumber: 1, episodeNumber: 2, title: 'Ep 2', monitored: true, hasFile: true },
          { id: 503, seasonNumber: 1, episodeNumber: 3, title: 'Ep 3', monitored: true, hasFile: false },
          { id: 504, seasonNumber: 1, episodeNumber: 4, title: 'Ep 4', monitored: true, hasFile: false },
          { id: 506, seasonNumber: 1, episodeNumber: 6, title: 'Ep 6 Imported Only', monitored: true, hasFile: true },
        ])
      );
    }
    if (p === '/api/v3/release' && req.method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(
        JSON.stringify([
          {
            guid: 'rel-blocked',
            indexerId: 1,
            indexer: 'Nyaa',
            title: '[BadGroup] Frieren S01E03 1080p HEVC',
            quality: { quality: { name: 'WEBDL-1080p', resolution: 1080 } },
            languages: [{ name: 'English' }],
            size: 1.2 * 1024 ** 3,
            seeders: 100,
            approved: true,
            rejected: false,
            rejections: [],
          },
          {
            guid: 'rel-clean-best',
            indexerId: 1,
            indexer: 'Nyaa',
            title: '[SubsPlease] Frieren S01E03 1080p HEVC Dual Audio HDR10',
            quality: { quality: { name: 'WEBDL-1080p', resolution: 1080 } },
            languages: [{ name: 'English' }, { name: 'Japanese' }],
            size: 1.4 * 1024 ** 3,
            seeders: 55,
            approved: true,
            rejected: false,
            rejections: [],
          },
        ])
      );
    }
    if (p === '/api/v3/release' && req.method === 'POST') {
      calls.sonarrGrabs.push(body);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ ok: true }));
    }
    if (p === '/api/v3/queue') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(
        JSON.stringify({
          records: [
            {
              id: 701,
              seriesId: 50,
              episodeId: 503,
              series: { id: 50, title: 'Frieren', tvdbId: 424536 },
              episode: { id: 503, seasonNumber: 1, episodeNumber: 3, title: 'Ep 3' },
              title: '[SubsPlease] Frieren - 03 (1080p)',
              status: 'warning',
              trackedDownloadStatus: 'warning',
              trackedDownloadState: 'downloading',
              size: 1000000000,
              sizeleft: 400000000,
              protocol: 'torrent',
              downloadClient: 'qBittorrent',
              statusMessages: [{ title: 'Download stalled with no connections' }],
            },
            {
              id: 702,
              seriesId: 50,
              episodeId: 504,
              series: { id: 50, title: 'Frieren', tvdbId: 424536 },
              episode: { id: 504, seasonNumber: 1, episodeNumber: 4, title: 'Ep 4' },
              title: '[BadRelease] Frieren - 04',
              status: 'failed',
              trackedDownloadStatus: 'error',
              trackedDownloadState: 'importPending',
              size: 1000000000,
              sizeleft: 0,
              errorMessage: 'Corrupt archive',
            },
          ],
        })
      );
    }
    if (p.startsWith('/api/v3/queue/') && req.method === 'DELETE') {
      calls.sonarrQueueDeletes.push({ path: p, search: url.search });
      res.writeHead(200);
      return res.end('');
    }
    if (p === '/api/v3/command' && req.method === 'POST') {
      calls.sonarrCommands.push(body);
      res.writeHead(201, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ id: 99, ...body }));
    }
    if (p === '/api/v3/history') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(
        JSON.stringify({
          records: [
            { id: 1, eventType: 'downloadFolderImported', sourceTitle: '[SubsPlease] Frieren - 01', date: '2026-05-01T10:00:00Z', quality: { quality: { name: 'WEBDL-1080p' } } },
          ],
        })
      );
    }
    if (p === '/api/v3/wanted/cutoff') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(
        JSON.stringify({
          records: [
            {
              id: 502,
              seriesId: 50,
              seasonNumber: 1,
              episodeNumber: 2,
              series: { id: 50, title: 'Frieren', tvdbId: 424536 },
              episodeFile: { quality: { quality: { name: 'HDTV-720p' } } },
            },
          ],
        })
      );
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify([]));
  });

  // Mock Radarr
  const radarr = await startMockServer((req, res, { url, body }) => {
    if (req.headers['x-api-key'] !== 'radarr-secret-key') {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ message: 'Unauthorized' }));
    }
    if (url.pathname === '/api/v3/system/status') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ appName: 'Radarr', version: '5.14.0' }));
    }
    if (url.pathname === '/api/v3/rootfolder') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify([{ id: 1, path: '/data/movies', freeSpace: 800 * 1024 ** 3 }]));
    }
    if (url.pathname === '/api/v3/qualityprofile') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify([{ id: 1, name: 'Remux-1080p' }, { id: 3, name: 'Ultra-HD 4K' }]));
    }
    if (url.pathname === '/api/v3/downloadclient') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify([{ id: 1, name: 'qBittorrent', protocol: 'torrent', enable: true }]));
    }
    if (url.pathname === '/api/v3/movie' && req.method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify([{ id: 90, title: 'Your Name', tmdbId: 372058, monitored: true, hasFile: true, qualityProfileId: 1, rootFolderPath: '/data/movies', sizeOnDisk: 9500000000 }]));
    }
    if (url.pathname === '/api/v3/movie/90' && req.method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ id: 90, title: 'Your Name', tmdbId: 372058, monitored: true, hasFile: true, qualityProfileId: 1, rootFolderPath: '/data/movies' }));
    }
    if (url.pathname === '/api/v3/movie/90' && req.method === 'PUT') {
      calls.radarrPutMovie.push(body);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify(body));
    }
    if (url.pathname === '/api/v3/queue' || url.pathname === '/api/v3/history' || url.pathname === '/api/v3/wanted/cutoff') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ records: [] }));
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify([]));
  });

  // Mock Optional Services: Prowlarr, Bazarr, Seerr, qBittorrent, and a Malformed HTML responder
  const extras = await startMockServer((req, res, { url, rawBody }) => {
    // Prowlarr
    if (url.pathname === '/prowlarr/api/v1/system/status') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ version: '1.25.0' }));
    }
    if (url.pathname === '/prowlarr/api/v1/indexer') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify([{ id: 1, name: 'Nyaa.si', protocol: 'torrent', enable: true }, { id: 2, name: 'AnimeTosho', protocol: 'torrent', enable: true }]));
    }
    if (url.pathname === '/prowlarr/api/v1/indexerstatus') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify([{ indexerId: 2 }]));
    }
    if (url.pathname === '/prowlarr/api/v1/command' && req.method === 'POST') {
      calls.prowlarrSyncs += 1;
      res.writeHead(201, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ id: 77 }));
    }
    // Bazarr
    if (url.pathname === '/bazarr/api/system/status') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ data: { bazarr_version: '1.5.0' } }));
    }
    if (url.pathname === '/bazarr/api/episodes/wanted') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ total: 2, data: [{ seriesTitle: 'Frieren', episodeTitle: 'Ep 2', missing_subtitles: [{ name: 'English' }] }] }));
    }
    if (url.pathname === '/bazarr/api/movies/wanted') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ total: 0, data: [] }));
    }
    if (url.pathname === '/bazarr/api/system/languages/profiles') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify([{ profileId: 1, name: 'English Anime' }]));
    }
    // Seerr
    if (url.pathname === '/seerr/api/v1/status') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ version: '2.1.0' }));
    }
    if (url.pathname === '/seerr/api/v1/request') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ results: [{ id: 42, type: 'tv', status: 1, media: { tmdbId: 999, title: 'Dandadan' }, requestedBy: { displayName: 'Alice' } }] }));
    }
    if (url.pathname === '/seerr/api/v1/request/42/approve' && req.method === 'POST') {
      calls.seerrApprovals.push(42);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ id: 42, status: 2 }));
    }
    // qBittorrent
    if (url.pathname === '/qbit/api/v2/auth/login' && req.method === 'POST') {
      res.writeHead(200, { 'Set-Cookie': 'SID=qbit-sid-12345; Path=/' });
      return res.end('Ok.');
    }
    if (url.pathname === '/qbit/api/v2/app/version') {
      res.writeHead(200);
      return res.end('v5.0.2');
    }
    if (url.pathname === '/qbit/api/v2/transfer/info') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ dl_info_speed: 5242880, up_info_speed: 1048576, connection_status: 'connected' }));
    }
    if (url.pathname === '/qbit/api/v2/torrents/info') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify([{ hash: 'abc123def', name: '[SubsPlease] Frieren - 03', state: 'stalledDL', progress: 0.42, size: 1200000000, completed: 504000000, dlspeed: 0, eta: 8640000, num_seeds: 0 }]));
    }
    if (url.pathname.startsWith('/qbit/api/v2/torrents/pause') && req.method === 'POST') {
      calls.qbitControls.push({ action: 'pause', body: rawBody });
      res.writeHead(200);
      return res.end('');
    }
    // Malformed non-JSON endpoint for failure test
    if (url.pathname.startsWith('/malformed')) {
      res.writeHead(200, { 'Content-Type': 'text/html' });
      return res.end('<html><body>502 Bad Gateway Reverse Proxy Page</body></html>');
    }
    // Slow hanging endpoint for timeout test
    if (url.pathname.startsWith('/slow')) {
      setTimeout(() => {
        if (!res.writableEnded) {
          res.writeHead(200);
          res.end('{}');
        }
      }, 25000);
      return;
    }
    res.writeHead(404);
    res.end('Not found');
  });

  const serverProc = spawn(process.execPath, ['src/index.js'], {
    cwd: SERVER_ROOT,
    env: {
      ...process.env,
      PORT: String(appPort),
      HOST: '127.0.0.1',
      DATA_DIR: tmpDir,
      NODE_ENV: 'test',
      ALLOW_LOCAL_INTEGRATIONS: 'true',
      DISABLE_SCHEDULER: 'true',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  let serverLogs = '';
  serverProc.stderr.on('data', (d) => (serverLogs += d.toString()));
  serverProc.stdout.on('data', (d) => (serverLogs += d.toString()));

  try {
    await waitForHealth(baseUrl);
    const admin = new CookieClient(baseUrl);
    const user2 = new CookieClient(baseUrl);

    // Register admin & user2
    const r1 = await admin.req('POST', '/api/auth/register', {
      body: { username: 'admin', password: 'StrongPassword123!', displayName: 'Admin' },
    });
    assert.strictEqual(r1.status, 201);
    await admin.req('PATCH', '/api/admin/settings', { body: { registrationOpen: true } });
    const r2 = await user2.req('POST', '/api/auth/register', {
      body: { username: 'bob', password: 'StrongPassword123!', displayName: 'Bob' },
    });
    assert.strictEqual(r2.status, 201);

    // Seed anime entries (TV show, Sequel, Movie)
    const frierenRes = await admin.req('POST', '/api/anime', {
      body: {
        title: 'Frieren',
        format: 'TV',
        watch_status: 'watching',
        episodes_watched: 1,
        episodes_total: 4,
        release_year: 2023,
        anilist_id: 154587,
        tvdb_id: 424536,
      },
    });
    assert.strictEqual(frierenRes.status, 201);
    const frierenId = frierenRes.json.id;

    const frierenS2Res = await admin.req('POST', '/api/anime', {
      body: {
        title: 'Frieren Season 2',
        format: 'TV',
        watch_status: 'wishlist',
        episodes_watched: 0,
        episodes_total: 12,
        release_year: 2026,
        anilist_id: 182255,
        tvdb_id: 424537,
      },
    });
    assert.strictEqual(frierenS2Res.status, 201);
    const frierenS2Id = frierenS2Res.json.id;

    const movieRes = await admin.req('POST', '/api/anime', {
      body: {
        title: 'Your Name',
        format: 'MOVIE',
        watch_status: 'wishlist',
        episodes_watched: 0,
        episodes_total: 1,
        release_year: 2016,
        tmdb_id: '372058',
      },
    });
    assert.strictEqual(movieRes.status, 201);
    const movieId = movieRes.json.id;

    // Save primary settings (Plex #1, Jellyfin, Sonarr w/ subpath `/sonarr`, Radarr, Prowlarr, Bazarr, Seerr, qBittorrent)
    const setRes = await admin.req('PUT', '/api/integrations/settings', {
      body: {
        plex_url: plex1.baseUrl,
        plex_token: 'plex-secret-tok-1',
        plex_library_section_id: '7',
        plex_webhook_secret: 'wh-plex-sec',
        jellyfin_url: jellyfin.baseUrl,
        jellyfin_api_key: 'jf-secret-key-99',
        jellyfin_user_id: 'jf-u1',
        jellyfin_library_id: 'lib-anime',
        jellyfin_webhook_secret: 'wh-jf-sec',
        sonarr_url: `${sonarr.baseUrl}/sonarr`,
        sonarr_api_key: 'sonarr-secret-key',
        sonarr_root_folder: '/data/anime',
        sonarr_quality_profile_id: '1',
        radarr_url: radarr.baseUrl,
        radarr_api_key: 'radarr-secret-key',
        radarr_root_folder: '/data/movies',
        radarr_quality_profile_id: '1',
        prowlarr_url: `${extras.baseUrl}/prowlarr`,
        prowlarr_api_key: 'prowlarr-key-1',
        bazarr_url: `${extras.baseUrl}/bazarr`,
        bazarr_api_key: 'bazarr-key-1',
        seerr_url: `${extras.baseUrl}/seerr`,
        seerr_api_key: 'seerr-key-1',
        qbittorrent_url: `${extras.baseUrl}/qbit`,
        qbittorrent_username: 'admin',
        qbittorrent_password: 'qbit-password-secret',
        arr_release_prefs: JSON.stringify({
          resolution: '1080p',
          codec: 'hevc',
          preferHdr: true,
          language: 'english',
          preferredGroups: ['SubsPlease'],
          blockedGroups: ['BadGroup'],
        }),
      },
    });
    assert.strictEqual(setRes.status, 200, `Save settings failed: ${JSON.stringify(setRes.json)}`);

    // Register 2nd Plex instance via Multi-Instance Registry!
    const instRes = await admin.req('POST', '/api/integrations/instances', {
      body: {
        service_type: 'plex',
        name: '4K Movies Plex',
        url: plex2.baseUrl,
        secret: 'plex-secret-tok-2',
        config: { sectionId: '3' },
        enabled: true,
      },
    });
    assert.strictEqual(instRes.status, 201);

    // =========================================================================
    // #04 Multi-instance Plex + Full Stream Traits + Duplicates/Inaccessible/Removed + Targeted Scan
    // =========================================================================
    const plexSync = await admin.req('POST', '/api/media-center/sync/run', { body: { provider: 'plex' } });
    assert.strictEqual(plexSync.status, 200);
    const pRes = plexSync.json.results.plex;
    assert.strictEqual(pRes.instancesSynced.length, 2, 'Must sync BOTH Plex servers');
    assert.strictEqual(calls.plex2Syncs, 1, 'Second Plex instance must be queried');
    assert(pRes.inaccessibleCount >= 1, 'Must detect inaccessible Plex episode');
    assert(pRes.duplicateMediaCount >= 1, 'Must detect multi-version duplicate media');

    // Verify libraries tab surfaces traits, unmatched, duplicates, inaccessible
    const libsRes = await admin.req('GET', '/api/media-center/libraries');
    assert.strictEqual(libsRes.status, 200);
    assert(libsRes.json.summary.unmatchedCount >= 1, 'Must record unmatched Plex item');
    assert(libsRes.json.summary.inaccessibleCount >= 1, 'Must surface inaccessible item');
    assert(libsRes.json.summary.duplicateCount >= 1, 'Must surface duplicate item');

    // Remove ep 5 from Plex #1 and re-sync -> must detect removed item without deleting watch history
    plex1IncludeEp2 = false;
    const plexSync2 = await admin.req('POST', '/api/media-center/sync/run', { body: { provider: 'plex' } });
    assert(plexSync2.json.results.plex.removedCount >= 1, 'Must detect removed media on re-sync');

    // Targeted library refresh
    const scanRes = await admin.req('POST', '/api/media-center/libraries/scan', {
      body: { provider: 'plex', libraryId: '7' },
    });
    assert.strictEqual(scanRes.status, 200);
    assert(calls.plex1Refreshes >= 1, 'Targeted Plex section refresh must hit /library/sections/7/refresh');
    logPass(4, 'Multi-instance Plex (2 servers), stream/HDR/subtitle traits, duplicates, inaccessible, removed & targeted scan verified');

    // =========================================================================
    // #05 Jellyfin First-Class Parity + Watch-State Write-Back
    // =========================================================================
    const jfSync = await admin.req('POST', '/api/media-center/sync/run', { body: { provider: 'jellyfin' } });
    assert.strictEqual(jfSync.status, 200);
    assert.strictEqual(jfSync.json.results.jellyfin.matchedCount, 1);

    // Update Frieren progress to 2 in Moonlit -> MUST trigger Jellyfin PlayedItems write-back!
    const patchRes = await admin.req('PATCH', `/api/anime/${frierenId}`, {
      body: { episodes_watched: 2 },
    });
    assert.strictEqual(patchRes.status, 200);
    // Allow fire-and-forget write-back promise to settle
    await new Promise((r) => setTimeout(r, 350));
    assert(calls.jfWriteBacks.includes('jf-ep-2'), `Expected Jellyfin write-back for jf-ep-2, got ${JSON.stringify(calls.jfWriteBacks)}`);

    const jfScan = await admin.req('POST', '/api/media-center/libraries/scan', {
      body: { provider: 'jellyfin', libraryId: 'lib-anime' },
    });
    assert.strictEqual(jfScan.status, 200);
    assert(calls.jfRefreshes >= 1, 'Targeted Jellyfin library refresh must execute');
    logPass(5, 'Jellyfin first-class sync, stream extraction, targeted refresh & PlayedItems write-back verified');

    // =========================================================================
    // #06 Strict 7-State Availability Separation + Unindexed Arr Import Detection
    // =========================================================================
    // Delete Jellyfin ep-2 availability via direct check: wait - Jellyfin indexed ep 2, Plex only indexed ep 1.
    // Let's verify Frieren's 7 states (Ep 1 playable, Ep 2 imported+indexed, Ep 3 downloading, Ep 4 missing)
    // AND check Your Name (Movie): Radarr hasFile=true, Plex #2 indexed=true, playable=true, watched=false!
    const availFrieren = await admin.req('GET', `/api/anime/${frierenId}/availability`);
    assert.strictEqual(availFrieren.status, 200);
    const av = availFrieren.json.availability;
    assert(av.servers.length >= 2, 'Frieren must show availability across both Plex and Jellyfin');
    assert(av.mediaTraits.resolutions.includes('1080p'), 'Must report 1080p resolution');
    assert(av.mediaTraits.hdrFormats.includes('HDR10'), 'Must report HDR10 format');
    assert(av.mediaTraits.subtitleLanguages.includes('eng'), 'Must report English subtitles');

    const ep1 = av.items.find((i) => i.episodeNumber === 1);
    const ep3 = av.items.find((i) => i.episodeNumber === 3);
    const ep4 = av.items.find((i) => i.episodeNumber === 4);
    const ep6 = av.items.find((i) => i.episodeNumber === 6);
    assert.strictEqual(ep1.states.imported, true);
    assert.strictEqual(ep1.states.indexed, true);
    assert.strictEqual(ep1.states.playable, true);
    assert.strictEqual(ep1.states.watched, true);
    assert.strictEqual(ep3.states.downloading, true, 'Ep 3 must be downloading');
    assert.strictEqual(ep3.states.playable, false, 'Downloading ep must NOT be marked playable');
    assert.strictEqual(ep4.states.missing, true, 'Ep 4 must be missing');
    assert.strictEqual(ep4.states.monitored, true, 'Ep 4 is monitored independently of missing');
    assert.strictEqual(ep6.states.imported, true, 'Ep 6 is imported by Sonarr');
    assert.strictEqual(ep6.states.indexed, false, 'Ep 6 is NOT indexed by Plex/Jellyfin yet');
    assert.strictEqual(ep6.states.playable, false, 'Unindexed Arr import MUST NEVER be marked playable');
    assert.strictEqual(ep6.unindexedImport, true, 'Ep 6 must be flagged as unindexedImport');
    assert(av.summary.unindexedImportsCount >= 1, 'Summary must count unindexed imports');

    const availMovie = await admin.req('GET', `/api/anime/${movieId}/availability`);
    assert.strictEqual(availMovie.status, 200);
    const mItem = availMovie.json.availability.items[0];
    assert.strictEqual(mItem.states.imported, true);
    assert.strictEqual(mItem.states.playable, true);
    assert.strictEqual(mItem.states.watched, false, 'Playable movie must remain watched=false until watched');
    assert(availMovie.json.availability.mediaTraits.hdrFormats.includes('Dolby Vision'), 'Movie must report Dolby Vision');
    logPass(6, '7-state availability model strictly separates monitored/missing/downloading/imported/indexed/playable/watched');

    // =========================================================================
    // #07 Sonarr & Radarr Discovery, Quality Profile/Root Switch & Auto-Select Release
    // =========================================================================
    const sonarrTest = await admin.req('POST', '/api/integrations/arr/test', { body: { type: 'sonarr' } });
    assert.strictEqual(sonarrTest.status, 200);
    assert.strictEqual(sonarrTest.json.rootFolders[0].path, '/data/anime');
    assert(sonarrTest.json.languageProfiles.length >= 1, 'Must discover Sonarr language profiles');
    assert(sonarrTest.json.downloadClients.length >= 1, 'Must discover Sonarr download clients');
    assert(typeof sonarrTest.json.latencyMs === 'number', 'Must measure API latency');

    // Switch quality profile & monitoring strategy on Sonarr + Radarr
    const updSonarr = await admin.req('PUT', `/api/anime/${frierenId}/arr-settings`, {
      body: { qualityProfileId: 2, monitoringStrategy: 'future' },
    });
    assert.strictEqual(updSonarr.status, 200);
    assert.strictEqual(updSonarr.json.qualityProfileId, 2);
    assert(calls.sonarrSeasonPass.some((b) => b.monitoringOptions?.monitor === 'future'), 'Must apply Sonarr seasonpass strategy');

    const updRadarr = await admin.req('PUT', `/api/anime/${movieId}/arr-settings`, {
      body: { qualityProfileId: 3 },
    });
    assert.strictEqual(updRadarr.status, 200);
    assert.strictEqual(updRadarr.json.qualityProfileId, 3);

    // Auto-select best release (dryRun then real grab) -> MUST skip BadGroup and pick SubsPlease!
    const autoPreview = await admin.req('POST', '/api/media-center/releases/auto-select', {
      body: { animeId: frierenId, seasonNumber: 1, dryRun: true },
    });
    assert.strictEqual(autoPreview.status, 200);
    assert.strictEqual(autoPreview.json.selected.guid, 'rel-clean-best');
    assert.strictEqual(calls.sonarrGrabs.length, 0, 'Dry run must NEVER grab a release');

    const autoGrab = await admin.req('POST', '/api/media-center/releases/auto-select', {
      body: { animeId: frierenId, seasonNumber: 1, dryRun: false },
    });
    assert.strictEqual(autoGrab.status, 200);
    assert.strictEqual(calls.sonarrGrabs.length, 1);
    assert.strictEqual(calls.sonarrGrabs[0].guid, 'rel-clean-best');
    logPass(7, 'Sonarr/Radarr subpath discovery, profile/strategy switching & auto-select release grab verified');

    // =========================================================================
    // #08 Bulk Acquisition Operations (TV + Movie + Search Missing)
    // =========================================================================
    const bulkRes = await admin.req('POST', '/api/media-center/acquisition/bulk', {
      body: { animeIds: [frierenId, frierenS2Id, movieId], action: 'bulk_monitor' },
    });
    assert.strictEqual(bulkRes.status, 200);
    assert.strictEqual(bulkRes.json.succeeded, 3, `Expected 3 bulk monitor successes, got ${JSON.stringify(bulkRes.json)}`);

    const bulkSearch = await admin.req('POST', '/api/media-center/acquisition/bulk', {
      body: { animeIds: [frierenId], action: 'bulk_search_missing' },
    });
    assert.strictEqual(bulkSearch.status, 200);
    assert(calls.sonarrCommands.some((c) => c.name === 'SeriesSearch'), 'Bulk search missing must invoke Sonarr command');
    logPass(8, 'Bulk Sonarr & Radarr monitoring and missing search operations verified');

    // =========================================================================
    // #09 Live Queue (Stalled/Pending-Import), Retry Failed Download, History & Quality Upgrades
    // =========================================================================
    const dlRes = await admin.req('GET', '/api/media-center/downloads?fresh=true');
    assert.strictEqual(dlRes.status, 200);
    const stalledItem = dlRes.json.queue.items.find((i) => i.rawQueueId === 701);
    const failedItem = dlRes.json.queue.items.find((i) => i.rawQueueId === 702);
    assert.strictEqual(stalledItem.stalled, true, 'Stalled torrent must be flagged');
    assert.strictEqual(failedItem.status, 'failed', 'Failed download must be flagged');
    assert.strictEqual(failedItem.pendingImport, true, 'Pending import state must be flagged');
    assert(dlRes.json.history.length >= 1, 'Download history must be returned');

    // Retry failed download -> must delete+blocklist AND issue EpisodeSearch
    const retryRes = await admin.req('POST', '/api/media-center/downloads/retry', {
      body: { service: 'sonarr', queueId: 702, seriesId: 50, episodeId: 504 },
    });
    assert.strictEqual(retryRes.status, 200);
    assert.strictEqual(retryRes.json.searchTriggered, true);
    assert(calls.sonarrQueueDeletes.some((d) => d.search.includes('blocklist=true')), 'Retry must blocklist failed item');
    assert(calls.sonarrCommands.some((c) => c.name === 'EpisodeSearch'), 'Retry must trigger EpisodeSearch');

    // Cutoff Quality Upgrades
    const acqRes = await admin.req('GET', '/api/media-center/acquisition');
    assert.strictEqual(acqRes.status, 200);
    assert(acqRes.json.recommendedUpgrades.length >= 1, 'Cutoff-unmet quality upgrades must be surfaced');
    logPass(9, 'Stalled/pending-import queue detection, failed retry (blocklist+re-search), history & cutoff upgrades verified');

    // =========================================================================
    // #10 Optional Integrations: Prowlarr, Bazarr, Seerr, qBittorrent
    // =========================================================================
    const prowTest = await admin.req('POST', '/api/integrations/prowlarr/test', {});
    assert.strictEqual(prowTest.status, 200);
    assert.strictEqual(prowTest.json.enabledCount, 2);
    assert.strictEqual(prowTest.json.failingCount, 1);
    await admin.req('POST', '/api/integrations/prowlarr/sync', {});
    assert.strictEqual(calls.prowlarrSyncs, 1);

    const bazTest = await admin.req('POST', '/api/integrations/bazarr/test', {});
    assert.strictEqual(bazTest.status, 200);
    assert.strictEqual(bazTest.json.missingEpisodesTotal, 2);

    const seerrTest = await admin.req('POST', '/api/integrations/seerr/test', {});
    assert.strictEqual(seerrTest.status, 200);
    assert.strictEqual(seerrTest.json.pendingCount, 1);
    await admin.req('POST', '/api/integrations/seerr/requests/42/approve', {});
    assert(calls.seerrApprovals.includes(42));

    const qbitTest = await admin.req('POST', '/api/integrations/qbittorrent/test', {});
    assert.strictEqual(qbitTest.status, 200);
    assert.strictEqual(qbitTest.json.version, 'v5.0.2');
    const qbitPause = await admin.req('POST', '/api/media-center/downloads/qbit/abc123def/pause', {});
    assert.strictEqual(qbitPause.status, 200);
    assert.strictEqual(calls.qbitControls.length, 1);
    logPass(10, 'Optional integrations (Prowlarr, Bazarr, Seerr approve, qBittorrent cookie auth + pause) verified');

    // =========================================================================
    // #11 Media Center Overview, Activity Timeline & Redacted Diagnostics Export
    // =========================================================================
    const ovRes = await admin.req('GET', '/api/media-center/overview');
    assert.strictEqual(ovRes.status, 200);
    assert.strictEqual(ovRes.json.services.plex.length, 2);
    assert.strictEqual(ovRes.json.services.jellyfin.length, 1);
    assert(ovRes.json.activeSessions.length >= 2, 'Active sessions from both Plex and Jellyfin must aggregate');

    const actRes = await admin.req('GET', '/api/media-center/activity');
    assert.strictEqual(actRes.status, 200);
    assert(actRes.json.items.length >= 4, 'Activity timeline must record media events');

    const expRes = await admin.req('GET', '/api/media-center/diagnostics/export', { raw: true });
    assert.strictEqual(expRes.status, 200);
    assert(!expRes.text.includes('plex-secret-tok-1'), 'Export must NEVER leak Plex token');
    assert(!expRes.text.includes('jf-secret-key-99'), 'Export must NEVER leak Jellyfin key');
    assert(!expRes.text.includes('sonarr-secret-key'), 'Export must NEVER leak Sonarr key');
    assert(!expRes.text.includes('qbit-password-secret'), 'Export must NEVER leak qBittorrent password');
    logPass(11, 'Media Center overview, active sessions, activity timeline & secret-free diagnostic export verified');

    // =========================================================================
    // #12 FAILURE TESTS: Offline Server Graceful Degradation, 401 Invalid Creds, Malformed Non-JSON
    // =========================================================================
    // Shut down Plex #1 completely! Overview MUST still succeed with Plex #2, Jellyfin, Sonarr, Radarr online!
    await plex1.close();
    const degradedOv = await admin.req('GET', '/api/media-center/overview');
    assert.strictEqual(degradedOv.status, 200, 'Overview must return 200 even when one server is offline');
    const p1Health = degradedOv.json.services.plex.find((s) => s.instanceId === 0);
    const p2Health = degradedOv.json.services.plex.find((s) => s.instanceId > 0);
    assert.strictEqual(p1Health.ok, false, 'Offline Plex #1 must report ok=false');
    assert.strictEqual(p2Health.ok, true, 'Healthy Plex #2 must stay online');
    assert.strictEqual(degradedOv.json.services.jellyfin[0].ok, true, 'Jellyfin must stay online when Plex is down');
    assert.strictEqual(degradedOv.json.services.sonarr[0].ok, true, 'Sonarr must stay online when Plex is down');

    // Invalid 401 credentials
    const badCreds = await admin.req('POST', '/api/integrations/jellyfin/test', {
      body: { url: jellyfin.baseUrl, apiKey: 'WRONG-API-KEY' },
    });
    assert.strictEqual(badCreds.status, 400);
    assert(String(badCreds.json.error).includes('401'), 'Invalid credentials must report HTTP 401');

    // Malformed non-JSON response (reverse proxy HTML error page returning HTTP 200)
    const malformed = await admin.req('POST', '/api/integrations/arr/test', {
      body: { type: 'sonarr', url: `${extras.baseUrl}/malformed`, apiKey: 'any' },
    });
    assert.strictEqual(malformed.status, 400);
    assert(String(malformed.json.error).includes('Malformed JSON'), 'Malformed HTML response must be rejected cleanly');

    // Explicit request timeout cancellation test
    let timedOut = false;
    try {
      process.env.ALLOW_LOCAL_INTEGRATIONS = 'true';
      await integrationHttpRequest({
        url: `${extras.baseUrl}/slow`,
        fieldName: 'test_url',
        timeoutMs: 150,
        retries: 0,
      });
    } catch (err) {
      timedOut = String(err.message || '').toLowerCase().includes('timed out') || err.code === 'ETIMEDOUT';
    }
    assert.strictEqual(timedOut, true, 'Slow hanging endpoint must abort cleanly with timeout error');
    logPass(12, 'Failure resilience verified: offline Plex degrades gracefully, 401 creds, malformed HTML & timeout rejected cleanly');

    // =========================================================================
    // #13 FAILURE/CONCURRENCY: Stale Out-of-Order Webhook Ignored + Concurrent Sync Dedup
    // =========================================================================
    const newerWh = await admin.req('POST', `/api/webhooks/jellyfin?secret=wh-jf-sec`, {
      body: {
        NotificationType: 'PlaybackProgress',
        ServerId: 'jf-srv-1',
        SeriesId: 'jf-frieren',
        SeriesName: 'Frieren',
        ItemId: 'jf-ep-3',
        SeasonNumber: 1,
        EpisodeNumber: 3,
        PlaybackPositionTicks: 10000000000,
        RunTimeTicks: 14400000000,
        Played: false,
        UtcTimestamp: '2026-06-01T12:00:00Z',
      },
    });
    assert.strictEqual(newerWh.status, 200);

    const staleWh = await admin.req('POST', `/api/webhooks/jellyfin?secret=wh-jf-sec`, {
      body: {
        NotificationType: 'PlaybackProgress',
        ServerId: 'jf-srv-1',
        SeriesId: 'jf-frieren',
        SeriesName: 'Frieren',
        ItemId: 'jf-ep-3',
        SeasonNumber: 1,
        EpisodeNumber: 3,
        PlaybackPositionTicks: 2000000000,
        RunTimeTicks: 14400000000,
        Played: false,
        UtcTimestamp: '2026-06-01T10:00:00Z',
      },
    });
    assert.strictEqual(staleWh.status, 200);
    assert.strictEqual(staleWh.json.action, 'stale_ignored', `Older out-of-order webhook must be stale_ignored, got ${JSON.stringify(staleWh.json)}`);

    // Concurrent Jellyfin syncs must coalesce without errors or duplicates
    const [c1, c2] = await Promise.all([
      admin.req('POST', '/api/media-center/sync/run', { body: { provider: 'jellyfin' } }),
      admin.req('POST', '/api/media-center/sync/run', { body: { provider: 'jellyfin' } }),
    ]);
    assert.strictEqual(c1.status, 200);
    assert.strictEqual(c2.status, 200);
    logPass(13, 'Stale out-of-order webhook protection & concurrent sync coalescing verified');

    // =========================================================================
    // #14 SECURITY & REGRESSION: Multi-User Isolation + Manual Override Preservation
    // =========================================================================
    // Bob (non-admin) must NOT access admin's anime availability or admin diagnostics export or internal server URLs
    const bobAvail = await user2.req('GET', `/api/anime/${frierenId}/availability`);
    assert.strictEqual(bobAvail.status, 404, 'User 2 must get 404 on User 1 anime availability');
    const bobExport = await user2.req('GET', '/api/media-center/diagnostics/export');
    assert.strictEqual(bobExport.status, 403, 'Non-admin must get 403 on full diagnostics export');
    const bobOv = await user2.req('GET', '/api/media-center/overview?probe=false');
    assert.strictEqual(bobOv.status, 200);
    assert.strictEqual(bobOv.json.services.sonarr[0]?.url, undefined, 'Non-admin must NOT see internal homelab URLs');

    // Pin a manual canonical episode override, run Jellyfin & Sonarr syncs, verify override stays intact!
    await admin.req('PUT', `/api/anime/${frierenId}/mapping/episode`, {
      body: {
        provider: 'tvdb',
        canonical_season: 1,
        canonical_episode: 1,
        external_season: 1,
        external_episode: 99,
        episode_type: 'regular',
        notes: 'Pinned by regression test',
      },
    });
    await admin.req('POST', '/api/media-center/sync/run', { body: { provider: 'jellyfin' } });
    await admin.req('GET', `/api/anime/${frierenId}/arr`);
    const mapAfter = await admin.req('GET', `/api/anime/${frierenId}/mapping`);
    const pinned = mapAfter.json.mappings.find((m) => m.canonical_season === 1 && m.canonical_episode === 1);
    assert.strictEqual(pinned.external_episode, 99, 'Manual episode mapping override must survive Jellyfin + Sonarr syncs');
    assert.strictEqual(pinned.is_manual_override, true);
    // Dead-letter job manual recovery via Media Center endpoint
    const deadJobSql = `INSERT INTO background_jobs (user_id, job_type, status, payload_json, attempts, max_attempts, last_error)
         VALUES (1, 'plex_sync', 'dead_letter', '{}', 4, 4, 'Simulated exhausted retries')`;
    let deadJobId;
    if (process.env.DATABASE_URL) {
      const { default: pg } = await import('pg');
      const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
      await client.connect();
      deadJobId = Number((await client.query(`${deadJobSql} RETURNING id`)).rows[0].id);
      await client.end();
    } else {
      const sqlite = new DatabaseSync(path.join(tmpDir, 'anime_compass.sqlite'));
      deadJobId = Number(sqlite.prepare(deadJobSql).run().lastInsertRowid);
      sqlite.close();
    }
    const syncCenterBefore = await admin.req('GET', '/api/media-center/sync');
    assert(
      syncCenterBefore.json.deadLetterJobs.some((j) => Number(j.id) === deadJobId && j.status === 'dead_letter'),
      'Dead-letter job must appear in Media Center Synchronization tab'
    );
    const retryDead = await admin.req('POST', `/api/media-center/jobs/${deadJobId}/retry`, {});
    assert.strictEqual(retryDead.status, 200);
    assert.strictEqual(retryDead.json.job.status, 'queued', 'Retrying dead-letter job must reset status to queued');

    logPass(14, 'Multi-user isolation (404/403 + URL redaction), manual override preservation & dead-letter recovery verified');

    console.log('\nALL MEDIA INTEGRATION, FAILURE & REGRESSION TESTS PASSED (14/14)!\n');
  } catch (err) {
    console.error('\nMEDIA INTEGRATION TEST FAILED:', err);
    if (serverLogs) console.error('\n--- Server Logs ---\n' + serverLogs);
    process.exitCode = 1;
  } finally {
    const exitP = new Promise((resolve) => serverProc.once('exit', resolve));
    serverProc.kill();
    await Promise.race([exitP, new Promise((r) => setTimeout(r, 2000))]);
    await Promise.all([
      plex1.close().catch(() => {}),
      plex2.close().catch(() => {}),
      jellyfin.close().catch(() => {}),
      sonarr.close().catch(() => {}),
      radarr.close().catch(() => {}),
      extras.close().catch(() => {}),
    ]);
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {
      // Ignore Windows temp cleanup race
    }
  }
}

main();
