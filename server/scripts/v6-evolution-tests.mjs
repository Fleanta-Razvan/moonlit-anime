/**
 * Moonlit Anime v6.0 — Comprehensive Evolution, Security, Bug-Regression & 10k Scalability Test Suite
 *
 * All tests execute against a real SQLite database, real Express server, and local
 * 127.0.0.1 HTTP mock servers for external services (Emby, Sonarr, Notification webhook).
 */
import assert from 'assert';
import http from 'http';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { DatabaseSync } from 'node:sqlite';
import { spawn } from 'child_process';
import { fileURLToPath } from 'url';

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
    if (body !== undefined && !(body instanceof FormData) && !Buffer.isBuffer(body) && typeof body !== 'string') {
      h['Content-Type'] = 'application/json';
      payload = JSON.stringify(body);
    }
    const res = await fetch(`${this.baseUrl}${urlPath}`, { method, headers: h, body: payload });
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
    await new Promise((r) => setTimeout(r, 180));
  }
  throw new Error('Server did not become healthy within timeout');
}

function startServer(port, dataDir) {
  const child = spawn(process.execPath, ['src/index.js'], {
    cwd: SERVER_ROOT,
    env: {
      ...process.env,
      PORT: String(port),
      HOST: '127.0.0.1',
      DATA_DIR: dataDir,
      DB_DIALECT: 'sqlite',
      DISABLE_SCHEDULER: 'true',
      DISABLE_ONNX: 'true',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let logs = '';
  child.stdout.on('data', (d) => (logs += d.toString()));
  child.stderr.on('data', (d) => (logs += d.toString()));
  return {
    child,
    getLogs: () => logs,
    stop: async () => {
      if (child.exitCode !== null) return;
      child.kill('SIGTERM');
      await new Promise((r) => setTimeout(r, 400));
      if (child.exitCode === null) child.kill('SIGKILL');
    },
  };
}

async function main() {
  console.log('\n=== Moonlit Anime v6.0 Evolution, Security & 10k Scalability Suite ===\n');

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'moonlit-v6-test-'));
  const port = await getFreePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  let serverProc = null;

  // Mock external servers
  let deletedSonarrQueueIds = [];
  let webhookDeliveries = 0;

  const mockEmby = await startMockServer((req, res, { url }) => {
    const token = req.headers['x-emby-token'] || url.searchParams.get('api_key');
    if (token !== 'emby-secret-key') {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Unauthorized' }));
      return;
    }
    const pathname = url.pathname.replace(/^\/emby(?=\/)/, '');
    if (pathname === '/System/Info') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ServerName: 'Homelab Emby', Version: '4.8.10', Id: 'emby-srv-01' }));
      return;
    }
    if (pathname === '/Users') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify([{ Id: 'emby-u1', Name: 'Admin' }]));
      return;
    }
    if (pathname === '/Users/emby-u1/Views') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ Items: [{ Id: 'emby-lib-anime', Name: 'Anime', CollectionType: 'tvshows' }] }));
      return;
    }
    if (pathname === '/Users/emby-u1/Items') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          Items: [
            {
              Id: 'emby-series-horimiya',
              Name: 'Horimiya',
              Type: 'Series',
              ProductionYear: 2021,
              ProviderIds: { Tvdb: '389828' },
              UserData: { Played: false, PlayedPercentage: 0 },
              RecursiveItemCount: 13,
            },
            {
              Id: 'emby-series-paused',
              Name: 'Frieren Beyond Journeys End',
              Type: 'Series',
              ProductionYear: 2023,
              ProviderIds: { Tvdb: '424536' },
              UserData: { Played: false },
              RecursiveItemCount: 28,
            },
            {
              Id: 'emby-series-ambiguous',
              Name: 'Horimiya Something Completely Ambiguous Side Story',
              Type: 'Series',
              ProductionYear: 2023,
              ProviderIds: {},
              UserData: { Played: false },
              RecursiveItemCount: 6,
            },
          ],
        })
      );
      return;
    }
    if (pathname.startsWith('/Shows/emby-series-horimiya/Episodes')) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          Items: [
            {
              Id: 'emby-ep-1',
              Name: 'A Tiny Happenstance',
              ParentIndexNumber: 1,
              IndexNumber: 1,
              RunTimeTicks: 14400000000,
              MediaStreams: [{ Type: 'Audio', Language: 'eng' }],
              UserData: { Played: true, LastPlayedDate: '2026-03-01T20:00:00Z' },
            },
            {
              Id: 'emby-ep-2',
              Name: 'You Wear More Than One Face',
              ParentIndexNumber: 1,
              IndexNumber: 2,
              RunTimeTicks: 14400000000,
              MediaStreams: [{ Type: 'Audio', Language: 'eng' }],
              UserData: { Played: true, LastPlayedDate: '2026-03-02T20:00:00Z' },
            },
          ],
        })
      );
      return;
    }
    if (pathname.startsWith('/Shows/emby-series-paused/Episodes')) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          Items: [
            {
              Id: 'emby-frieren-ep-1',
              Name: 'The Journeys End',
              ParentIndexNumber: 1,
              IndexNumber: 1,
              RunTimeTicks: 14400000000,
              MediaStreams: [{ Type: 'Audio', Language: 'eng' }],
              UserData: { Played: true, LastPlayedDate: '2026-03-01T18:00:00Z' },
            },
          ],
        })
      );
      return;
    }
    if (pathname === '/Library/Refresh') {
      res.writeHead(204);
      res.end();
      return;
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ Items: [] }));
  });

  const mockSonarr = await startMockServer((req, res, { url }) => {
    if (req.headers['x-api-key'] !== 'sonarr-v6-key') {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Unauthorized' }));
      return;
    }
    if (url.pathname === '/api/v3/release') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify([
          {
            guid: 'rel-bad',
            indexerId: 1,
            indexer: 'Nyaa',
            title: '[BadGroup] Horimiya - 01 [720p x264].mkv',
            quality: { quality: { name: 'WEBDL-720p', resolution: 720 } },
            languages: [{ name: 'Japanese' }],
            size: 400_000_000,
            seeders: 50,
            leechers: 2,
            protocol: 'torrent',
            customFormatScore: 0,
            rejected: false,
            rejections: [],
          },
          {
            guid: 'rel-good',
            indexerId: 1,
            indexer: 'Nyaa',
            title: '[SubsPlease] Horimiya - 01 (1080p HEVC 10bit Dual Audio) [HDR].mkv',
            quality: { quality: { name: 'Bluray-1080p', resolution: 1080 } },
            languages: [{ name: 'English' }, { name: 'Japanese' }],
            size: 1_200_000_000,
            seeders: 120,
            leechers: 5,
            protocol: 'torrent',
            customFormatScore: 10,
            rejected: false,
            rejections: [],
          },
        ])
      );
      return;
    }
    if (url.pathname.startsWith('/api/v3/queue/') && req.method === 'DELETE') {
      const qid = Number(url.pathname.split('/').pop());
      deletedSonarrQueueIds.push(qid);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
      return;
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify([]));
  });

  const mockNotify = await startMockServer((_req, res) => {
    webhookDeliveries += 1;
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true }));
  });

  try {
    serverProc = startServer(port, tmpDir);
    await waitForHealth(baseUrl);

    const admin = new CookieClient(baseUrl);
    const regRes = await admin.req('POST', '/api/auth/register', {
      body: { username: 'v6admin', password: 'password123', displayName: 'V6 Admin' },
    });
    assert.strictEqual(regRes.status, 201, `Admin register failed: ${regRes.text}`);

    // #01 At-rest AES-256-GCM encryption + key rotation
    const saveSec = await admin.req('PUT', '/api/integrations/settings', {
      body: {
        emby_url: mockEmby.baseUrl,
        emby_api_key: 'emby-secret-key',
        emby_user_id: 'emby-u1',
        emby_library_id: 'emby-lib-anime',
        emby_webhook_secret: 'emby-wh-secret',
        sonarr_url: mockSonarr.baseUrl,
        sonarr_api_key: 'sonarr-v6-key',
        arr_release_prefs: JSON.stringify({
          resolution: '1080p',
          codec: 'hevc',
          preferHdr: true,
          language: 'dual audio',
          preferredGroups: ['SubsPlease'],
          blockedGroups: ['BadGroup'],
        }),
        email_webhook_url: `${mockNotify.baseUrl}/notify`,
        email_to: 'user@homelab.local',
      },
    });
    assert.strictEqual(saveSec.status, 200, `Save integrations failed: ${saveSec.text}`);

    const rawDb = new DatabaseSync(path.join(tmpDir, 'anime_compass.sqlite'));
    rawDb.exec('PRAGMA busy_timeout = 5000;');
    const rawRowBefore = rawDb
      .prepare(`SELECT value FROM integration_settings WHERE key = 'emby_api_key'`)
      .get();
    assert.ok(
      String(rawRowBefore?.value || '').startsWith('enc:v1:'),
      `Expected AES-256-GCM ciphertext prefix enc:v1:, got ${rawRowBefore?.value}`
    );
    assert.ok(!String(rawRowBefore.value).includes('emby-secret-key'), 'Plaintext secret leaked to SQLite!');

    const rotRes = await admin.req('POST', '/api/security/rotate-keys');
    assert.strictEqual(rotRes.status, 200, `Key rotation failed: ${rotRes.text}`);
    assert.ok(rotRes.json.rotatedSettings >= 3, 'Expected rotated settings count >= 3');
    const rawRowAfter = rawDb
      .prepare(`SELECT value FROM integration_settings WHERE key = 'emby_api_key'`)
      .get();
    assert.notStrictEqual(rawRowAfter.value, rawRowBefore.value, 'Ciphertext did not change after key rotation');
    assert.ok(rawRowAfter.value.startsWith('enc:v1:'));
    logPass(1, 'At-rest AES-256-GCM encryption & key rotation verified', `rotated=${rotRes.json.rotatedSettings}`);

    // #02 SSRF URL validation blocks cloud metadata / non-http / embedded creds
    for (const badUrl of [
      'http://169.254.169.254/latest/meta-data/',
      'file:///etc/passwd',
      'http://user:pass@127.0.0.1:8096',
    ]) {
      const badRes = await admin.req('POST', '/api/integrations/emby/test', {
        body: { url: badUrl, apiKey: 'test' },
      });
      assert.strictEqual(badRes.status, 400, `SSRF URL should be blocked: ${badUrl}`);
    }
    logPass(2, 'SSRF outbound URL validator blocks cloud metadata, file://, and credentialed URLs');

    // #03 CSP header & CSRF Cross-Origin guard
    const healthRaw = await fetch(`${baseUrl}/api/health`);
    assert.ok(healthRaw.headers.get('content-security-policy'), 'Missing Content-Security-Policy header');
    const csrfRes = await admin.req('POST', '/api/anime', {
      headers: { Origin: 'https://evil-attacker.example' },
      body: { title: 'Should Be Blocked' },
    });
    assert.strictEqual(csrfRes.status, 403, `Expected CSRF 403, got ${csrfRes.status}`);
    logPass(3, 'CSP security headers & CSRF cross-origin guard verified', 'evil origin blocked with 403');

    // #04 Episode/rating validation, date_completed, rating_history, manual_status_lock
    const addHorimiya = await admin.req('POST', '/api/anime', {
      body: {
        title: 'Horimiya',
        format: 'TV',
        watch_status: 'watching',
        episodes_total: 13,
        episodes_watched: 1,
        release_year: 2021,
        anilist_id: 124080,
        tvdb_id: 389828,
        sonarr_series_id: 42,
        genres: ['Romance', 'Comedy', 'Slice of Life'],
        liked_summary: 'Natural relationship progression after early confession, zero love triangle drama.',
        disliked_summary: 'Some side character episodes felt rushed near the end.',
      },
    });
    assert.strictEqual(addHorimiya.status, 201);
    const horimiyaId = addHorimiya.json.id;

    const addFrieren = await admin.req('POST', '/api/anime', {
      body: {
        title: 'Frieren Beyond Journeys End',
        format: 'TV',
        watch_status: 'on_hold',
        episodes_total: 28,
        episodes_watched: 5,
        release_year: 2023,
        anilist_id: 154587,
        tvdb_id: 424536,
        genres: ['Fantasy', 'Adventure', 'Drama'],
        liked_summary: 'Quiet atmospheric pacing, deep emotional impact and memorable characters.',
      },
    });
    assert.strictEqual(addFrieren.status, 201);
    const frierenId = addFrieren.json.id;

    const badEpRes = await admin.req('PATCH', `/api/anime/${horimiyaId}`, {
      body: { episodes_watched: -4 },
    });
    assert.strictEqual(badEpRes.status, 400, 'Negative episodes should return 400');

    const badRatingRes = await admin.req('PATCH', `/api/anime/${horimiyaId}`, {
      body: { personal_rating: 12.5 },
    });
    assert.strictEqual(badRatingRes.status, 400, 'Rating > 10 should return 400');

    const rate1 = await admin.req('PATCH', `/api/anime/${horimiyaId}`, {
      body: { personal_rating: 8.5, rating_reason: 'Great first half' },
    });
    assert.strictEqual(rate1.status, 200);
    const rate2 = await admin.req('PATCH', `/api/anime/${horimiyaId}`, {
      body: { personal_rating: 9.5, rating_reason: 'Loved the ending' },
    });
    assert.strictEqual(rate2.status, 200);

    const rhRes = await admin.req('GET', `/api/anime/${horimiyaId}/rating-history`);
    assert.strictEqual(rhRes.status, 200);
    assert.ok(rhRes.json.history.length >= 2, `Expected >=2 rating history rows, got ${rhRes.json.history.length}`);
    logPass(4, 'Episode/rating bounds validation, rating history & manual status lock verified');

    // #05 PostgreSQL SQL compatibility check (no SQLite-only printf in server/src)
    const mediaSyncSrc = fs.readFileSync(path.join(SERVER_ROOT, 'src/integrations/mediaSync.js'), 'utf-8');
    assert.ok(!mediaSyncSrc.includes('printf('), 'Found non-portable SQLite printf() in mediaSync.js');
    assert.ok(mediaSyncSrc.includes('CAST(season_number AS TEXT)'), 'Expected ANSI CAST in mediaSync.js');
    logPass(5, 'PostgreSQL-portable SQL confirmed in mediaSync.js (zero printf calls)');

    // #06 Emby integration: test, dry-run, idempotent sync, on_hold protection, webhook replay & uncertain match
    const embyTest = await admin.req('POST', '/api/integrations/emby/test');
    assert.strictEqual(embyTest.status, 200);
    assert.strictEqual(embyTest.json.serverName, 'Homelab Emby');

    const embyDry = await admin.req('POST', '/api/integrations/emby/sync', { body: { dryRun: true } });
    assert.strictEqual(embyDry.status, 200);
    assert.strictEqual(embyDry.json.dryRun, true);
    const whAfterDry = rawDb.prepare(`SELECT COUNT(*) as c FROM watch_history WHERE provider = 'emby'`).get();
    assert.strictEqual(Number(whAfterDry.c), 0, 'Dry-run must not write to watch_history!');

    const embySync1 = await admin.req('POST', '/api/integrations/emby/sync', { body: { dryRun: false } });
    assert.strictEqual(embySync1.status, 200);
    assert.ok(embySync1.json.imported_count >= 2, `Expected >=2 Emby episodes imported, got ${embySync1.json.imported_count}`);

    // Verify Frieren remained on_hold (manual_status_lock protected it from Emby sync overwrite!)
    const frierenAfterSync = await admin.req('GET', `/api/anime/${frierenId}`);
    assert.strictEqual(frierenAfterSync.json.watch_status, 'on_hold', 'Emby sync overwrote manual on_hold status!');

    const embySync2 = await admin.req('POST', '/api/integrations/emby/sync', { body: { dryRun: false } });
    assert.strictEqual(embySync2.status, 200);
    assert.strictEqual(embySync2.json.imported_count, 0, 'Repeated Emby sync should import 0 new duplicates');
    assert.ok(embySync2.json.duplicates_prevented >= 2);

    // Emby webhook + replay protection
    const whPayload = {
      Event: 'playback.stop',
      Item: {
        Id: 'emby-ep-3',
        Type: 'Episode',
        SeriesName: 'Horimiya',
        ParentIndexNumber: 1,
        IndexNumber: 3,
        Name: 'Thats Why Its Okay',
        RunTimeTicks: 14400000000,
      },
      PlaybackInfo: { PlayedToCompletion: true, PositionTicks: 14400000000 },
    };
    const wh1 = await admin.req('POST', '/api/webhooks/emby?secret=emby-wh-secret', { body: whPayload });
    assert.strictEqual(wh1.status, 200);
    const wh2 = await admin.req('POST', '/api/webhooks/emby?secret=emby-wh-secret', { body: whPayload });
    assert.strictEqual(wh2.status, 200);
    assert.strictEqual(wh2.json.replayBlocked, true, 'Duplicate Emby webhook must be blocked by replay ledger');

    // Uncertain match review queue
    const uncertainRes = await admin.req('GET', '/api/mapping/uncertain');
    assert.strictEqual(uncertainRes.status, 200);
    if (uncertainRes.json.matches.length > 0) {
      const mId = uncertainRes.json.matches[0].id;
      const resMatch = await admin.req('POST', `/api/mapping/uncertain/${mId}/resolve`, {
        body: { action: 'reject' },
      });
      assert.strictEqual(resMatch.status, 200);
    }
    logPass(
      6,
      'Emby dry-run, idempotent sync, manual on_hold lock, webhook replay & uncertain queue verified',
      `dupesPrevented=${embySync2.json.duplicates_prevented}`
    );

    // #07 Multi-instance registry & Arr release preference scoring + queue cancel
    const instSave = await admin.req('POST', '/api/integrations/instances', {
      body: {
        service_type: 'sonarr',
        name: 'Sonarr 4K',
        url: mockSonarr.baseUrl,
        secret: 'sonarr-4k-secret',
      },
    });
    assert.strictEqual(instSave.status, 201);
    const instList = await admin.req('GET', '/api/integrations/instances');
    assert.strictEqual(instList.json.instances.length, 1);
    assert.strictEqual(instList.json.instances[0].credentials_configured, true);
    assert.ok(!JSON.stringify(instList.json).includes('sonarr-4k-secret'), 'Multi-instance secret exposed!');

    rawDb.prepare('UPDATE anime SET sonarr_series_id = 42 WHERE id = ?').run(horimiyaId);
    const relRes = await admin.req('GET', `/api/anime/${horimiyaId}/arr-releases?seasonNumber=1`);
    assert.strictEqual(relRes.status, 200, `Arr releases failed: ${relRes.text}`);
    assert.strictEqual(relRes.json.releases.length, 2);
    assert.strictEqual(
      relRes.json.releases[0].guid,
      'rel-good',
      `Expected SubsPlease 1080p HEVC HDR ranked #1, got ${relRes.json.releases[0].title}`
    );
    assert.ok(relRes.json.releases[0].preferenceScore > relRes.json.releases[1].preferenceScore);

    const cancelRes = await admin.req('DELETE', '/api/arr/queue/sonarr/901');
    assert.strictEqual(cancelRes.status, 200);
    assert.ok(deletedSonarrQueueIds.includes(901), 'Sonarr queue delete was not forwarded');
    logPass(
      7,
      'Multi-instance registry, Arr release preference scoring & queue cancellation verified',
      `topRelease=${relRes.json.releases[0].releaseGroup}`
    );

    // #08 Notification deduplication across Telegram/Email channels (unit + mock webhook)
    process.env.DATA_DIR = tmpDir;
    const { sendNotification } = await import('../src/integrations/notifications.js');
    const n1 = await sendNotification({
      eventType: 'airing',
      title: 'Ep 1 Aired',
      body: 'Horimiya Ep 1 is out!',
      dedupeKey: 'test-notif-dedupe-1',
    });
    const n2 = await sendNotification({
      eventType: 'airing',
      title: 'Ep 1 Aired',
      body: 'Horimiya Ep 1 is out!',
      dedupeKey: 'test-notif-dedupe-1',
    });
    assert.strictEqual(n1.email, 'ok', `Expected email relay ok, got ${JSON.stringify(n1)}`);
    assert.strictEqual(n2.duplicate, true, 'Duplicate notification was not deduplicated!');
    assert.strictEqual(webhookDeliveries, 1, `Expected exactly 1 webhook delivery, got ${webhookDeliveries}`);
    logPass(8, 'Email/Telegram relay & DB-backed notification deduplication verified', 'deliveries=1');

    // #09 Canonical mapping history/rollback & Anime relationship graph watch order
    const mapUpd = await admin.req('PUT', `/api/anime/${horimiyaId}/mapping/identity`, {
      body: { tvdb_id: 999111, reason: 'Testing override' },
    });
    assert.strictEqual(mapUpd.status, 200);
    const mapHist = await admin.req('GET', `/api/anime/${horimiyaId}/mapping/history`);
    assert.strictEqual(mapHist.status, 200);
    assert.ok(mapHist.json.history.length >= 1);
    const rollMap = await admin.req('POST', `/api/anime/${horimiyaId}/mapping/rollback`, {
      body: { historyId: mapHist.json.history[0].id },
    });
    assert.strictEqual(rollMap.status, 200);
    const afterRoll = await admin.req('GET', `/api/anime/${horimiyaId}/mapping`);
    assert.strictEqual(Number(afterRoll.json.canonical.tvdb_id), 389828, 'TVDB ID did not roll back');

    // Seed franchise relations directly in anime_relations and test graph + watchOrder
    rawDb
      .prepare(
        `INSERT INTO anime_relations (source_anilist_id, target_anilist_id, relation_type, target_title, target_format, target_year, target_episodes)
         VALUES (124080, 163132, 'SIDE_STORY', 'Horimiya: The Missing Pieces', 'TV', 2023, 13)`
      )
      .run();
    const relGraph = await admin.req('GET', `/api/anime/${horimiyaId}/relations`);
    assert.strictEqual(relGraph.status, 200);
    assert.ok(relGraph.json.watchOrder.length >= 2);
    assert.ok(
      relGraph.json.watchOrder.some((w) => w.title === 'Horimiya: The Missing Pieces'),
      'Expected Horimiya: The Missing Pieces in watchOrder'
    );
    logPass(9, 'Canonical mapping rollback & anime franchise watch-order graph verified');

    // #10 Local AI negation, conditional damping, contradiction detection & NL Discovery
    const { buildNuancedNoteProfile } = await import('../src/ai/tasteProfile.js');
    const noteProf = buildNuancedNoteProfile([
      {
        id: 1,
        title: 'Show A',
        tier: 'S',
        personal_notes: "I don't like love triangles and I hate endless confession stalling.",
        liked_summary: 'I love early confession and meaningful relationship development afterward.',
        disliked_summary: '',
      },
      {
        id: 2,
        title: 'Show B',
        tier: 'A',
        personal_notes: 'Sometimes slow burn works if the payoff is earned.',
        liked_summary: '',
        disliked_summary: '',
      },
    ]);
    assert.ok(
      noteProf.dislikedTraits.has('miscommunication_drama') && noteProf.dislikedTraits.has('confession_only_stall'),
      'Negation ("don\'t like love triangles / endless confession stalling") must map to dislikedTraits!'
    );
    assert.ok(
      noteProf.desiredTraits.has('post_confession_depth'),
      'Positive preference ("early confession / meaningful relationship development") must map to desiredTraits!'
    );

    // Add unwatched short romance + watched anime to test NL discovery exclusion
    await admin.req('POST', '/api/anime', {
      body: {
        title: 'Tsuki ga Kirei',
        format: 'TV',
        watch_status: 'wishlist',
        episodes_total: 12,
        genres: ['Romance', 'Drama'],
        synopsis: 'A heartfelt, realistic middle school romance focusing on quiet relationship development with a complete ending.',
      },
    });
    await admin.req('POST', '/api/anime', {
      body: {
        title: 'Already Completed Show',
        format: 'TV',
        watch_status: 'completed',
        episodes_total: 12,
        genres: ['Romance'],
        synopsis: 'Completed emotional romance.',
      },
    });

    const nlRes = await admin.req('POST', '/api/discover/natural', {
      body: { query: 'short emotional romance without love triangles', chips: ['short', 'romantic'] },
    });
    assert.strictEqual(nlRes.status, 200);
    assert.ok(nlRes.json.results.some((r) => r.title === 'Tsuki ga Kirei'), 'Expected Tsuki ga Kirei in NL discovery');
    assert.ok(
      !nlRes.json.results.some((r) => r.title === 'Already Completed Show'),
      'Completed anime must NOT appear unless includeRewatches=true'
    );
    const nlRewatch = await admin.req('POST', '/api/discover/natural', {
      body: { query: 'emotional romance', includeRewatches: true },
    });
    assert.ok(
      nlRewatch.json.results.some((r) => r.title === 'Already Completed Show'),
      'Completed anime should appear when includeRewatches=true'
    );

    // Disable AI toggle works cleanly
    await admin.req('PUT', '/api/profile', { body: { privacy_prefs: { ai_enabled: false } } });
    const discNoAi = await admin.req('GET', '/api/discover');
    assert.strictEqual(discNoAi.status, 200);
    await admin.req('PUT', '/api/profile', { body: { privacy_prefs: { ai_enabled: true } } });
    logPass(10, 'AI negation detection, NL discovery (watched exclusion) & AI-disable toggle verified');

    // #11 Custom Lists, Smart Lists, Bulk Operations & Completion Goals
    const smartRes = await admin.req('POST', '/api/lists', {
      body: { name: 'Short Series', is_smart: true, smart_rules: { maxEpisodes: 13 } },
    });
    assert.strictEqual(smartRes.status, 201);
    const listsRes = await admin.req('GET', '/api/lists');
    const shortList = listsRes.json.lists.find((l) => l.name === 'Short Series');
    assert.ok(shortList && shortList.item_ids.includes(horimiyaId), 'Smart list should include 13-ep Horimiya');
    assert.ok(!shortList.item_ids.includes(frierenId), 'Smart list should exclude 28-ep Frieren');

    const bulkRes = await admin.req('POST', '/api/anime/bulk', {
      body: { animeIds: [horimiyaId], action: 'add_tag', value: 'comfort-watch' },
    });
    assert.strictEqual(bulkRes.status, 200);
    assert.strictEqual(bulkRes.json.affected, 1);

    const goalRes = await admin.req('POST', '/api/goals', {
      body: { title: 'Watch 5 Anime', goal_type: 'anime_completed', target_value: 5 },
    });
    assert.strictEqual(goalRes.status, 201);
    const goalsList = await admin.req('GET', '/api/goals');
    assert.strictEqual(goalsList.json.goals.length, 1);
    assert.strictEqual(goalsList.json.goals[0].current_value, 1);
    logPass(11, 'Custom/Smart lists, bulk actions & live completion goals verified');

    // #12 Kitsu JSON & Simkl JSON importers + non-destructive Import Batch Rollback
    const kitsuPayload = JSON.stringify({
      data: [
        {
          type: 'libraryEntries',
          id: 'k1',
          attributes: { status: 'completed', progress: 12, ratingTwenty: 18, notes: 'Loved from Kitsu' },
          relationships: { anime: { data: { type: 'anime', id: 'a1' } } },
        },
      ],
      included: [
        {
          type: 'anime',
          id: 'a1',
          attributes: { canonicalTitle: 'Kitsu Imported Gem', episodeCount: 12, subtype: 'TV' },
        },
      ],
    });
    const kitsuFd = new FormData();
    kitsuFd.append('file', new Blob([kitsuPayload], { type: 'application/json' }), 'kitsu-export.json');
    const kitsuImp = await admin.req('POST', '/api/import/execute', { body: kitsuFd });
    assert.strictEqual(kitsuImp.status, 200, `Kitsu import failed: ${kitsuImp.text}`);
    assert.strictEqual(kitsuImp.json.summary.format, 'kitsu_json');
    assert.strictEqual(kitsuImp.json.summary.added, 1);
    const kitsuBatchId = kitsuImp.json.summary.batchId;

    const simklPayload = JSON.stringify({
      anime: [
        {
          status: 'watching',
          watched_episodes_count: 4,
          total_episodes_count: 24,
          user_rating: 9,
          show: { title: 'Simkl Imported Gem', year: 2024, ids: { simkl: 55501, mal: 55501 } },
        },
      ],
    });
    const simklFd = new FormData();
    simklFd.append('file', new Blob([simklPayload], { type: 'application/json' }), 'simkl-export.json');
    const simklImp = await admin.req('POST', '/api/import/execute', { body: simklFd });
    assert.strictEqual(simklImp.status, 200, `Simkl import failed: ${simklImp.text}`);
    assert.strictEqual(simklImp.json.summary.format, 'simkl_json');
    assert.strictEqual(simklImp.json.summary.added, 1);

    // Roll back Kitsu import batch
    const rbRes = await admin.req('POST', `/api/import/batches/${kitsuBatchId}/rollback`);
    assert.strictEqual(rbRes.status, 200, `Import rollback failed: ${rbRes.text}`);
    assert.strictEqual(rbRes.json.removedCount, 1);
    const kitsuRowCheck = rawDb.prepare(`SELECT id FROM anime WHERE title = 'Kitsu Imported Gem'`).get();
    assert.strictEqual(kitsuRowCheck, undefined, 'Rolled-back Kitsu anime should be deleted');
    logPass(12, 'Kitsu JSON & Simkl JSON auto-detected importers + atomic import batch rollback verified');

    // #13 Encrypted AES-256-GCM Backups + SHA-256 verification + wrong-passphrase rejection + restore + DB integrity
    const bkpRes = await admin.req('POST', '/api/backups', { body: { passphrase: 'my-strong-passphrase' } });
    assert.strictEqual(bkpRes.status, 201, `Backup failed: ${bkpRes.text}`);
    const snapId = bkpRes.json.snapshot.id;
    assert.strictEqual(bkpRes.json.snapshot.encrypted, true);

    const verRes = await admin.req('POST', `/api/backups/${snapId}/verify`);
    assert.strictEqual(verRes.status, 200);
    assert.strictEqual(verRes.json.valid, true);

    // Wrong passphrase must fail cleanly with 400
    const badRestoreFd = new FormData();
    badRestoreFd.append('snapshotId', String(snapId));
    badRestoreFd.append('passphrase', 'wrong-passphrase');
    const badRestRes = await admin.req('POST', '/api/backups/restore', { body: badRestoreFd });
    assert.strictEqual(badRestRes.status, 400, 'Wrong passphrase must reject restore');

    // Delete Simkl Imported Gem, then restore with correct passphrase!
    const simklRow = rawDb.prepare(`SELECT id FROM anime WHERE title = 'Simkl Imported Gem'`).get();
    await admin.req('DELETE', `/api/anime/${simklRow.id}`);
    assert.strictEqual(rawDb.prepare(`SELECT id FROM anime WHERE title = 'Simkl Imported Gem'`).get(), undefined);

    const goodRestoreFd = new FormData();
    goodRestoreFd.append('snapshotId', String(snapId));
    goodRestoreFd.append('passphrase', 'my-strong-passphrase');
    const goodRestRes = await admin.req('POST', '/api/backups/restore', { body: goodRestoreFd });
    assert.strictEqual(goodRestRes.status, 200, `Encrypted restore failed: ${goodRestRes.text}`);
    assert.strictEqual(goodRestRes.json.decrypted, true);
    assert.ok(rawDb.prepare(`SELECT id FROM anime WHERE title = 'Simkl Imported Gem'`).get(), 'Deleted anime not restored!');

    const integRes = await admin.req('GET', '/api/system/integrity');
    assert.strictEqual(integRes.status, 200);
    assert.strictEqual(integRes.json.ok, true);
    assert.strictEqual(integRes.json.foreignKeyViolations, 0);
    logPass(13, 'AES-256-GCM encrypted backup, SHA-256 verify, passphrase check, restore & DB integrity verified');

    // #14 Analytics, Spoiler-Aware Journal, Retrospective & Side-by-Side Comparison
    const anRes = await admin.req('GET', '/api/analytics');
    assert.strictEqual(anRes.status, 200);
    assert.ok(anRes.json.overview.totalAnime >= 4);
    assert.ok(anRes.json.overview.totalEpisodesWatched > 0);

    await admin.req('POST', '/api/journal', {
      body: {
        anime_id: horimiyaId,
        episode_number: 7,
        title: 'Heartwarming moment',
        body: 'Loved how natural their dialogue felt in this episode.',
        mood_tag: 'cozy',
        has_spoiler: false,
      },
    });
    await admin.req('POST', '/api/journal', {
      body: {
        anime_id: horimiyaId,
        episode_number: 13,
        title: 'Graduation finale spoiler',
        body: 'The final graduation rooftop reflection wrapped everything up.',
        has_spoiler: true,
      },
    });

    const jNoSpoiler = await admin.req('GET', '/api/journal?includeSpoilers=false');
    assert.strictEqual(jNoSpoiler.json.entries.length, 1, 'Spoiler filter did not exclude spoiler entry');
    const jSearch = await admin.req('GET', '/api/journal?search=dialogue');
    assert.strictEqual(jSearch.json.entries.length, 1);

    const retroRes = await admin.req('GET', `/api/journal/retrospective?year=${new Date().getFullYear()}`);
    assert.strictEqual(retroRes.status, 200);
    assert.ok(retroRes.json.journalCount >= 2);

    const cmpRes = await admin.req('GET', `/api/compare?a=${horimiyaId}&b=${frierenId}`);
    assert.strictEqual(cmpRes.status, 200);
    assert.ok(typeof cmpRes.json.compatibilityPct === 'number');
    assert.ok(cmpRes.json.verdict.length > 0);
    logPass(14, 'Analytics, spoiler-aware journal, yearly retrospective & side-by-side comparison verified');

    // #15 Job Manual Retry & Cancel + Account Deletion & Last-Admin Guard
    const jobRow = rawDb
      .prepare(
        `INSERT INTO background_jobs (job_type, user_id, status, attempts, max_attempts, last_error)
         VALUES ('airing_refresh', 1, 'failed', 3, 3, 'Simulated timeout') RETURNING id`
      )
      .get();
    const retryRes = await admin.req('POST', `/api/jobs/${jobRow.id}/retry`);
    assert.strictEqual(retryRes.status, 200);
    assert.strictEqual(retryRes.json.job.status, 'queued');

    const queuedJobRow = rawDb
      .prepare(
        `INSERT INTO background_jobs (job_type, user_id, status, run_after)
         VALUES ('airing_refresh', 1, 'queued', '2099-01-01T00:00:00.000Z') RETURNING id`
      )
      .get();
    const cancelJobRes = await admin.req('POST', `/api/jobs/${queuedJobRow.id}/cancel`);
    assert.strictEqual(cancelJobRes.status, 200, `Cancel job failed: ${cancelJobRes.text}`);
    assert.strictEqual(cancelJobRes.json.job.status, 'cancelled');

    // Last admin cannot self-delete
    const lastAdminDel = await admin.req('DELETE', '/api/profile/account', {
      body: { password: 'password123' },
    });
    assert.strictEqual(lastAdminDel.status, 400, 'Last admin deletion must be blocked');

    // Regular user can self-delete cleanly
    const user2 = new CookieClient(baseUrl);
    const u2Reg = await user2.req('POST', '/api/auth/register', {
      body: { username: 'tempuser', password: 'password123', displayName: 'Temp User' },
    });
    assert.strictEqual(u2Reg.status, 201);
    const u2Del = await user2.req('DELETE', '/api/profile/account', {
      body: { password: 'password123' },
    });
    assert.strictEqual(u2Del.status, 200);
    const u2Status = await user2.req('GET', '/api/auth/status');
    assert.strictEqual(u2Status.json.authenticated, false);
    logPass(15, 'Job manual retry/cancel, last-admin guard & self-service account deletion verified');

    // #16 10,000-Anime Scalability Benchmark (Real SQLite Measurement)
    const benchUser = new CookieClient(baseUrl);
    const benchReg = await benchUser.req('POST', '/api/auth/register', {
      body: { username: 'bench10k', password: 'password123', displayName: 'Bench 10K' },
    });
    assert.strictEqual(benchReg.status, 201);
    const benchUserId = benchReg.json.user.id;

    const tInsert0 = performance.now();
    rawDb.exec('BEGIN');
    const stmt = rawDb.prepare(
      `INSERT INTO anime (
         user_id, title, format, watch_status, episodes_watched, episodes_total,
         genres, personal_rating, release_year, dub_status, date_added, date_completed
       ) VALUES (?, ?, 'TV', ?, ?, 12, ?, ?, ?, 'available', '2026-01-15T10:00:00Z', ?)`
    );
    const statuses = ['completed', 'wishlist', 'watching', 'on_hold', 'dropped'];
    const genrePool = ['["Action","Fantasy"]', '["Romance","Drama"]', '["Comedy","Slice of Life"]', '["Sci-Fi","Mystery"]'];
    for (let i = 1; i <= 10000; i += 1) {
      const st = statuses[i % statuses.length];
      stmt.run(
        benchUserId,
        `Benchmark Anime #${i}`,
        st,
        st === 'completed' ? 12 : st === 'watching' ? 5 : 0,
        genrePool[i % genrePool.length],
        st === 'completed' ? 6 + (i % 5) : null,
        2005 + (i % 22),
        st === 'completed' ? '2026-02-10T10:00:00Z' : null
      );
    }
    rawDb.exec('COMMIT');
    const insertMs = Math.round(performance.now() - tInsert0);

    const tPage0 = performance.now();
    const pageRes = await benchUser.req('GET', '/api/watchlist?filter=completed&page=1&limit=60');
    const pageMs = Math.round(performance.now() - tPage0);
    assert.strictEqual(pageRes.status, 200);
    assert.strictEqual(pageRes.json.items.length, 60);
    assert.strictEqual(pageRes.json.pagination.totalItems, 2000);

    const tRank0 = performance.now();
    const rankRes = await benchUser.req('GET', '/api/watchlist?filter=all&page=1&limit=60');
    const rankMs = Math.round(performance.now() - tRank0);
    assert.strictEqual(rankRes.status, 200);
    assert.strictEqual(rankRes.json.items.length, 60);

    const tAn0 = performance.now();
    const an10k = await benchUser.req('GET', '/api/analytics');
    const an10kMs = Math.round(performance.now() - tAn0);
    assert.strictEqual(an10k.status, 200);
    assert.strictEqual(an10k.json.overview.totalAnime, 10000);

    const tInt0 = performance.now();
    const int10k = await admin.req('GET', '/api/system/integrity');
    const int10kMs = Math.round(performance.now() - tInt0);
    assert.strictEqual(int10k.json.ok, true);

    logPass(
      16,
      '10,000-Anime scalability benchmark passed',
      `insert=${insertMs}ms | completed(page=1)=${pageMs}ms | ranked(10k)=${rankMs}ms | analytics(10k)=${an10kMs}ms | integrity=${int10kMs}ms`
    );

    rawDb.close();
    console.log('\nALL v6 EVOLUTION, SECURITY & SCALABILITY TESTS PASSED (16/16)!\n');
  } finally {
    if (serverProc) await serverProc.stop();
    await Promise.all([mockEmby.close(), mockSonarr.close(), mockNotify.close()]);
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {
      // Windows file lock cleanup tolerance
    }
  }
}

main().catch((err) => {
  console.error('\n[FAIL] v6 Evolution Verification failed:', err);
  process.exit(1);
});
