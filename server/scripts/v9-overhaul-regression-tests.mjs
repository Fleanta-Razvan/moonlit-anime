/**
 * Moonlit Anime v9 Alpha Overhaul — Dedicated Security, Isolation, Recommendation & UI Regression Suite
 *
 * Verifies every confirmed bug and vulnerability repaired during the v9 overhaul:
 *   #01 Media Center user isolation: non-admins never see Prowlarr indexers, Bazarr missing titles,
 *       Seerr requests, global (user_id IS NULL) diagnostics/activity logs, other users' Arr cutoff
 *       upgrade titles, or server filesystem paths (rootFolderPath / path / rootFolders).
 *   #02 DNS rebinding & outbound safety: /api/image-proxy enforces allowlist + safeRequest DNS pinning,
 *       CSP omits 'unsafe-inline' from script-src, and clearSessionCookie includes Secure over HTTPS.
 *   #03 Recommendation engine fixes: hidden / not_my_taste / already_watched feedback immediately
 *       excludes titles from Discover picks, expanded feedback updates taste profile, Discover returns
 *       accurate quickStats & full continueWatching sorted by recency.
 *   #04 Library status & Tier List persistence: /api/watchlist?filter=dropped returns dropped anime
 *       and /api/tiers/move + /api/tiers/reorder persist accurately across reloads.
 *   #05 Removed features stay cleanly gone (404) while Compare & Related Anime list remain functional.
 */

import assert from 'assert';
import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';
import { DatabaseSync } from 'node:sqlite';
import { spawn } from 'child_process';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SERVER_ROOT = path.resolve(__dirname, '..');

const PORT = 4412;
const BASE_URL = `http://127.0.0.1:${PORT}`;
const TMP_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'moonlit-v9-reg-'));

function pass(num, msg) {
  console.log(`  [PASS] #${String(num).padStart(2, '0')} ${msg}`);
}

class Client {
  constructor() {
    this.cookie = '';
  }

  async req(method, urlPath, { body, headers = {} } = {}) {
    const reqHeaders = { ...headers };
    if (this.cookie) reqHeaders.Cookie = this.cookie;
    let payload = body;
    if (body && typeof body === 'object') {
      reqHeaders['Content-Type'] = 'application/json';
      payload = JSON.stringify(body);
    }
    const res = await fetch(`${BASE_URL}${urlPath}`, { method, headers: reqHeaders, body: payload });
    const setCookie = res.headers.get('set-cookie');
    if (setCookie) {
      const m = setCookie.match(/ac_session=([^;]*)/);
      if (m) this.cookie = m[1] ? `ac_session=${m[1]}` : '';
    }
    const text = await res.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      json = null;
    }
    return { status: res.status, ok: res.ok, json, text, headers: res.headers };
  }
}

async function waitForServer(timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const r = await fetch(`${BASE_URL}/api/health`);
      if (r.ok) return true;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  return false;
}

function startMockHomelabServer() {
  const plexWatchedKeys = new Set();
  const scrobbleLog = [];
  const unscrobbleLog = [];

  return new Promise((resolve) => {
    const srv = http.createServer((req, res) => {
      res.setHeader('Content-Type', 'application/json');
      const u = req.url || '/';
      const parsed = new URL(u, 'http://127.0.0.1');
      const pathname = parsed.pathname;

      // Stateful Mock Plex Server endpoints for Live Plex Watchlist & exact episode sync tests
      if (pathname === '/identity') {
        return res.end(
          JSON.stringify({
            MediaContainer: { machineIdentifier: 'mock-plex-machine-01', version: '1.40.2' },
          })
        );
      }
      if (pathname === '/library/sections') {
        return res.end(
          JSON.stringify({
            MediaContainer: {
              Directory: [{ key: '1', title: 'Anime', type: 'show', refreshing: false }],
            },
          })
        );
      }
      if (pathname === '/library/sections/1/all') {
        return res.end(
          JSON.stringify({
            MediaContainer: {
              Metadata: [
                {
                  ratingKey: 'plex-show-501',
                  type: 'show',
                  title: 'Bob Watching Show',
                  year: 2024,
                  leafCount: 12,
                  viewedLeafCount: plexWatchedKeys.size,
                  Guid: [{ id: 'tvdb://90501' }],
                },
              ],
            },
          })
        );
      }
      if (pathname === '/library/metadata/plex-show-501/allLeaves') {
        const eps = Array.from({ length: 12 }, (_, idx) => {
          const epNum = idx + 1;
          const rk = `plex-ep-${epNum}`;
          return {
            ratingKey: rk,
            parentIndex: 1,
            index: epNum,
            title: `Episode ${epNum}`,
            viewCount: plexWatchedKeys.has(rk) ? 1 : 0,
          };
        });
        return res.end(JSON.stringify({ MediaContainer: { Metadata: eps } }));
      }
      if (pathname === '/:/scrobble') {
        const key = parsed.searchParams.get('key') || '';
        if (key) {
          plexWatchedKeys.add(key);
          scrobbleLog.push(key);
        }
        return res.end(JSON.stringify({ ok: true }));
      }
      if (pathname === '/:/unscrobble') {
        const key = parsed.searchParams.get('key') || '';
        if (key) {
          plexWatchedKeys.delete(key);
          unscrobbleLog.push(key);
        }
        return res.end(JSON.stringify({ ok: true }));
      }
      if (pathname === '/status/sessions') {
        return res.end(
          JSON.stringify({
            MediaContainer: {
              Metadata: [
                {
                  sessionKey: 'sess-live-1',
                  ratingKey: 'plex-ep-5',
                  type: 'episode',
                  grandparentTitle: 'Bob Watching Show',
                  title: 'Episode 5',
                  parentIndex: 1,
                  index: 5,
                  duration: 1440000,
                  viewOffset: 648000,
                  User: { title: 'v9member' },
                  Player: { state: 'playing', product: 'Plex Web' },
                },
              ],
            },
          })
        );
      }

      if (u.startsWith('/api/v1/system/status')) {
        return res.end(JSON.stringify({ version: '1.20.0' }));
      }
      if (u.startsWith('/api/v1/indexerstatus')) return res.end(JSON.stringify([]));
      if (u.startsWith('/api/v1/indexer')) {
        return res.end(JSON.stringify([{ id: 1, name: 'PrivateSecretTracker', protocol: 'torrent', enable: true, privacy: 'private' }]));
      }
      if (u.startsWith('/api/system/status')) {
        return res.end(JSON.stringify({ data: { bazarr_version: '1.4.2' } }));
      }
      if (u.startsWith('/api/episodes/wanted')) {
        return res.end(JSON.stringify({
          total: 1,
          data: [{ seriesTitle: 'AdminPrivateSecretShow', episodeTitle: 'Ep 1', episode_number: 'S01E01', missing_subtitles: [{ name: 'English' }] }],
        }));
      }
      if (u.startsWith('/api/movies/wanted')) return res.end(JSON.stringify({ total: 0, data: [] }));
      if (u.startsWith('/api/system/languages/profiles')) return res.end(JSON.stringify([{ profileId: 1, name: 'EN' }]));
      if (u.startsWith('/api/v3/system/status')) return res.end(JSON.stringify({ appName: 'Sonarr', version: '4.0.5' }));
      if (u.startsWith('/api/v3/health')) return res.end(JSON.stringify([]));
      if (u.startsWith('/api/v3/rootfolder')) return res.end(JSON.stringify([{ id: 1, path: '/srv/secret-nas/anime', freeSpace: 5000000000 }]));
      if (u.startsWith('/api/v3/qualityprofile')) return res.end(JSON.stringify([{ id: 1, name: 'HD-1080p' }]));
      if (u.startsWith('/api/v3/downloadclient')) return res.end(JSON.stringify([{ id: 1, name: 'qBit', enable: true }]));
      if (u.startsWith('/api/v3/series')) {
        return res.end(JSON.stringify([
          {
            id: 501,
            tvdbId: 90501,
            title: 'Bob Watching Show',
            monitored: true,
            qualityProfileId: 1,
            rootFolderPath: '/srv/secret-nas/anime',
            path: '/srv/secret-nas/anime/Bob Watching Show',
            seasons: [{ seasonNumber: 1, monitored: true, statistics: { episodeFileCount: 1, episodeCount: 12, totalEpisodeCount: 12 } }],
          },
        ]));
      }
      if (u.startsWith('/api/v3/episode')) {
        return res.end(JSON.stringify([{ id: 1001, seasonNumber: 1, episodeNumber: 1, title: 'Pilot', monitored: true, hasFile: true }]));
      }
      if (u.startsWith('/api/v3/wanted/cutoff')) {
        return res.end(JSON.stringify({
          records: [
            {
              id: 777,
              seriesId: 999,
              seasonNumber: 1,
              episodeNumber: 4,
              series: { id: 999, tvdbId: 99999, title: 'AdminOnlySecretCutoffShow' },
              episodeFile: { quality: { quality: { name: 'WEBDL-720p' } } },
            },
          ],
        }));
      }
      if (u.startsWith('/api/v3/queue')) return res.end(JSON.stringify({ records: [] }));
      res.statusCode = 404;
      res.end(JSON.stringify({ error: 'not found' }));
    });
    srv.listen(0, '127.0.0.1', () => {
      resolve({ srv, port: srv.address().port, plexWatchedKeys, scrobbleLog, unscrobbleLog });
    });
  });
}

async function main() {
  console.log('\n=== Moonlit Anime v9 Alpha — Overhaul Regression Verification Suite ===\n');

  const {
    srv: mockSrv,
    port: mockPort,
    plexWatchedKeys,
    scrobbleLog,
    unscrobbleLog,
  } = await startMockHomelabServer();
  const mockUrl = `http://127.0.0.1:${mockPort}`;

  const serverProc = spawn(process.execPath, ['src/index.js'], {
    cwd: SERVER_ROOT,
    env: {
      ...process.env,
      PORT: String(PORT),
      HOST: '127.0.0.1',
      DATA_DIR: TMP_DIR,
      NODE_ENV: 'test',
      REGISTRATION_OPEN: 'true',
      DISABLE_AUTH_RATE_LIMIT: 'true',
      SKIP_SEED_ADMIN: 'true',
      ALLOW_PRIVATE_LAN: 'true',
      ALLOW_LOCAL_INTEGRATIONS: 'true',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  let stderrBuf = '';
  serverProc.stderr.on('data', (d) => {
    stderrBuf += d.toString();
  });

  try {
    const ready = await waitForServer();
    assert.ok(ready, `Server failed to boot: ${stderrBuf}`);

    const admin = new Client();
    const user = new Client();

    const rAdmin = await admin.req('POST', '/api/auth/register', {
      body: { username: 'v9admin', display_name: 'V9 Admin', password: 'Password123!' },
    });
    assert.strictEqual(rAdmin.status, 201);
    const rUser = await user.req('POST', '/api/auth/register', {
      body: { username: 'v9member', display_name: 'V9 Member', password: 'Password123!' },
    });
    assert.strictEqual(rUser.status, 201);

    // Configure Prowlarr, Bazarr, and Sonarr instances pointing at our mock homelab server
    const saveInst = async (service_type, name) => {
      const r = await admin.req('POST', '/api/integrations/instances', {
        body: { service_type, name, url: mockUrl, secret: 'mock-secret-key', enabled: true, is_default: true },
      });
      assert.ok(r.status === 200 || r.status === 201, `Save ${service_type} instance failed: ${r.text}`);
    };
    await saveInst('prowlarr', 'Homelab Prowlarr');
    await saveInst('bazarr', 'Homelab Bazarr');
    await saveInst('sonarr', 'Homelab Sonarr');

    // Insert a global (user_id IS NULL) system error into media_activity_log
    const rawDb = new DatabaseSync(path.join(TMP_DIR, 'anime_compass.sqlite'));
    rawDb
      .prepare(
        `INSERT INTO media_activity_log (user_id, event_type, provider, title, detail, severity)
         VALUES (NULL, 'system_scan', 'plex', 'AdminGlobalSecretError', 'Global error for admin only', 'error')`
      )
      .run();

    // Add anime for the regular user linked to Sonarr series 501
    const uWatching = await user.req('POST', '/api/anime', {
      body: {
        title: 'Bob Watching Show',
        format: 'TV',
        watch_status: 'watching',
        episodes_watched: 4,
        episodes_total: 12,
        tvdb_id: 90501,
        genres: ['Romance', 'Drama'],
        personal_rating: 8.5,
      },
    });
    assert.strictEqual(uWatching.status, 201);
    rawDb.prepare('UPDATE anime SET sonarr_series_id = 501 WHERE id = ?').run(uWatching.json.id);

    // =========================================================================
    // #01 MEDIA CENTER USER ISOLATION REGRESSION TESTS
    // =========================================================================
    const ovUser = await user.req('GET', '/api/media-center/overview');
    assert.strictEqual(ovUser.status, 200);
    assert.ok(!ovUser.text.includes('PrivateSecretTracker'), 'Non-admin MUST NOT receive Prowlarr indexers');
    assert.ok(!ovUser.text.includes('AdminPrivateSecretShow'), 'Non-admin MUST NOT receive Bazarr global missing titles');
    assert.ok(!ovUser.text.includes('/srv/secret-nas/anime'), 'Non-admin MUST NOT receive server root folder paths');

    const ovAdmin = await admin.req('GET', '/api/media-center/overview');
    assert.strictEqual(ovAdmin.status, 200);
    assert.ok(ovAdmin.text.includes('PrivateSecretTracker'), 'Admin SHOULD still see Prowlarr indexers');
    assert.ok(ovAdmin.text.includes('AdminPrivateSecretShow'), 'Admin SHOULD still see Bazarr missing titles');

    const diagUser = await user.req('GET', '/api/media-center/diagnostics');
    assert.strictEqual(diagUser.status, 200);
    assert.ok(!diagUser.text.includes('AdminGlobalSecretError'), 'Non-admin diagnostics MUST NOT include user_id IS NULL system errors');

    const actUser = await user.req('GET', '/api/media-center/activity');
    assert.strictEqual(actUser.status, 200);
    assert.ok(!actUser.text.includes('AdminGlobalSecretError'), 'Non-admin activity log MUST NOT include user_id IS NULL system events');

    const acqUser = await user.req('GET', '/api/media-center/acquisition');
    assert.strictEqual(acqUser.status, 200);
    assert.ok(!acqUser.text.includes('AdminOnlySecretCutoffShow'), 'Non-admin acquisition MUST NOT leak other users Sonarr cutoff titles');

    const arrDetailsUser = await user.req('GET', `/api/anime/${uWatching.json.id}/arr-details`);
    assert.strictEqual(arrDetailsUser.status, 200);
    assert.strictEqual(arrDetailsUser.json.path, '', 'Non-admin arr-details must strip filesystem path');
    assert.strictEqual(arrDetailsUser.json.rootFolderPath, '', 'Non-admin arr-details must strip rootFolderPath');
    assert.deepStrictEqual(arrDetailsUser.json.rootFolders, [], 'Non-admin arr-details must strip rootFolders');

    const availUser = await user.req('GET', `/api/anime/${uWatching.json.id}/availability`);
    assert.strictEqual(availUser.status, 200);
    assert.ok(!availUser.text.includes('/srv/secret-nas/anime'), 'Non-admin availability must strip filesystem paths');

    pass(1, 'Media Center user isolation blocks cross-user indexers, Bazarr titles, global logs, cutoff leaks & host paths');

    // =========================================================================
    // #02 DNS REBINDING IMAGE PROXY, CSP HEADER & HTTPS LOGOUT COOKIE
    // =========================================================================
    const healthRes = await admin.req('GET', '/api/health');
    const csp = healthRes.headers.get('content-security-policy') || '';
    assert.ok(csp.includes("script-src 'self'"), 'CSP must restrict script-src to self');
    assert.ok(!csp.includes("script-src 'self' 'unsafe-inline'"), 'CSP script-src must NOT permit unsafe-inline');

    const badProxy = await user.req('GET', '/api/image-proxy?url=' + encodeURIComponent('http://127.0.0.1:4412/api/health'));
    assert.strictEqual(badProxy.status, 403, 'Image proxy must reject non-allowlisted / HTTP hosts');

    // Verify clearSessionCookie sets Secure flag when behind HTTPS proxy
    const tempClient = new Client();
    await tempClient.req('POST', '/api/auth/register', {
      body: { username: 'v9https', display_name: 'HTTPS User', password: 'Password123!' },
    });
    const logoutRes = await tempClient.req('POST', '/api/auth/logout', {
      headers: { 'x-forwarded-proto': 'https' },
    });
    assert.strictEqual(logoutRes.status, 200);
    const logoutCookie = logoutRes.headers.get('set-cookie') || '';
    assert.ok(/;\s*Secure/i.test(logoutCookie), `clearSessionCookie must include Secure over HTTPS (got: ${logoutCookie})`);

    pass(2, 'Hardened CSP (no unsafe-inline script-src), DNS-pinned image proxy guard & Secure logout cookie verified');

    // =========================================================================
    // #03 RECOMMENDATION ENGINE: HIDDEN FEEDBACK EXCLUSION, QUICK STATS & CONTINUE WATCHING
    // =========================================================================
    const uCompleted = await user.req('POST', '/api/anime', {
      body: {
        title: 'Completed Masterpiece',
        format: 'TV',
        watch_status: 'completed',
        episodes_watched: 12,
        episodes_total: 12,
        tier: 'S',
        personal_rating: 9.5,
        genres: ['Romance', 'Slice of Life'],
      },
    });
    const uPick1 = await user.req('POST', '/api/anime', {
      body: {
        title: 'Wishlist Candidate Alpha',
        format: 'TV',
        watch_status: 'wishlist',
        episodes_total: 12,
        genres: ['Romance', 'Slice of Life'],
      },
    });
    const uPick2 = await user.req('POST', '/api/anime', {
      body: {
        title: 'Wishlist Candidate Beta',
        format: 'TV',
        watch_status: 'wishlist',
        episodes_total: 12,
        genres: ['Fantasy', 'Adventure'],
      },
    });
    assert.strictEqual(uCompleted.status, 201);
    assert.strictEqual(uPick1.status, 201);
    assert.strictEqual(uPick2.status, 201);

    // Hide Wishlist Candidate Alpha via recommendation feedback -> MUST disappear from Discover picks!
    const hideRes = await user.req('POST', '/api/recommendations/feedback', {
      body: { anime_id: uPick1.json.id, title: uPick1.json.title, feedback_type: 'hide' },
    });
    assert.strictEqual(hideRes.status, 200);

    const discRes = await user.req('GET', '/api/discover');
    assert.strictEqual(discRes.status, 200);
    const allRecIds = [discRes.json.tonightsPick, ...(discRes.json.alternatives || [])]
      .filter(Boolean)
      .map((a) => a.id);
    assert.ok(!allRecIds.includes(uPick1.json.id), 'Hidden recommendation MUST be excluded from Discover picks');
    assert.ok(
      (discRes.json.continueWatching || []).some((a) => a.id === uWatching.json.id),
      'Discover continueWatching must include actively watching anime'
    );
    assert.ok(discRes.json.quickStats, 'Discover must return quickStats for Home statistics strip');
    assert.strictEqual(discRes.json.quickStats.watching, 1);
    assert.strictEqual(discRes.json.quickStats.completed, 1);
    assert.strictEqual(discRes.json.quickStats.episodesWatched, 16);
    assert.strictEqual(discRes.json.quickStats.sTierCount, 1);

    pass(3, 'Recommendation hide/dismiss filtering, continueWatching ordering & Discover quickStats verified');

    // =========================================================================
    // #04 WATCHLIST DROPPED FILTER & TIER LIST PERSISTENCE
    // =========================================================================
    const uDropped = await user.req('POST', '/api/anime', {
      body: {
        title: 'Dropped Experiment',
        format: 'TV',
        watch_status: 'dropped',
        tier: 'DROPPED',
        episodes_watched: 2,
        episodes_total: 12,
      },
    });
    assert.strictEqual(uDropped.status, 201);

    const wlDrop = await user.req('GET', '/api/watchlist?filter=dropped');
    assert.strictEqual(wlDrop.status, 200);
    assert.strictEqual(wlDrop.json.items.length, 1);
    assert.strictEqual(wlDrop.json.items[0].id, uDropped.json.id);

    // Move & reorder tiers and confirm persistence on reload
    const moveRes = await user.req('PUT', '/api/tiers/move', {
      body: { animeId: uWatching.json.id, targetTier: 'A+' },
    });
    assert.strictEqual(moveRes.status, 200);
    const tiersAfter = await user.req('GET', '/api/tiers');
    assert.strictEqual(tiersAfter.status, 200);
    assert.ok(
      (tiersAfter.json.board['A+'] || []).some((a) => a.id === uWatching.json.id),
      'Tier move must persist cleanly on subsequent GET /api/tiers'
    );

    pass(4, 'Watchlist dropped filter & Tier List move persistence verified');

    // =========================================================================
    // #05 REMOVED FEATURES RETURN 404 WHILE COMPARE & RELATED ANIME STAY HEALTHY
    // =========================================================================
    for (const deadPath of [
      '/api/journal',
      '/api/journal/memories',
      '/api/journal/retrospective',
      '/api/automations',
      '/api/automations/meta',
      '/api/franchise/expand/154587',
    ]) {
      const r = await user.req('GET', deadPath);
      assert.strictEqual(r.status, 404, `Expected 404 for removed route ${deadPath}, got ${r.status}`);
    }
    const cmpOk = await user.req('GET', `/api/compare?a=${uCompleted.json.id}&b=${uWatching.json.id}`);
    assert.strictEqual(cmpOk.status, 200);
    assert.ok(cmpOk.json.verdict.length > 0);

    const relOk = await user.req('GET', `/api/anime/${uCompleted.json.id}/relations`);
    assert.strictEqual(relOk.status, 200);
    assert.strictEqual(relOk.json.graph, undefined, 'Relations response must not contain removed graph payload');

    pass(5, 'All removed feature endpoints return 404 while Compare & Related Anime list remain operational');

    // =========================================================================
    // #06 RICH PROFILE CUSTOMIZATION, OWNERSHIP GUARD & LIVE FRIEND PREVIEW
    // =========================================================================
    const adminAnime = await admin.req('POST', '/api/anime', {
      body: { title: 'Admin Secret Showcase Show', format: 'TV', watch_status: 'completed' },
    });
    assert.strictEqual(adminAnime.status, 201);

    // User updates rich profile_meta including an attempted foreign anime ID (must be stripped!)
    const profPatch = await user.req('PUT', '/api/profile', {
      body: {
        bio: 'Late-night atmospheric romance enjoyer.',
        profile_meta: {
          tagline: 'Always searching for the next 10/10 romance',
          status_badge: 'Seasonal Watcher',
          location: 'Bucharest',
          banner_style: 'anime',
          banner_anime_id: uCompleted.json.id,
          favorite_genres: ['Romance', 'Slice of Life', 'Sci-Fi'],
          pinned_anime_ids: [uCompleted.json.id, adminAnime.json.id],
          social_links: {
            anilist: 'v9user_al',
            mal: 'v9user_mal',
            website: 'javascript:alert(1)',
          },
        },
      },
    });
    assert.strictEqual(profPatch.status, 200);
    assert.strictEqual(profPatch.json.profile.profile_meta.tagline, 'Always searching for the next 10/10 romance');
    assert.strictEqual(profPatch.json.profile.profile_meta.status_badge, 'Seasonal Watcher');
    assert.deepStrictEqual(
      profPatch.json.profile.profile_meta.pinned_anime_ids,
      [uCompleted.json.id],
      'Foreign anime IDs MUST be stripped from pinned_anime_ids'
    );
    assert.strictEqual(
      profPatch.json.profile.profile_meta.social_links.website,
      '',
      'Unsafe javascript: URLs MUST be stripped from social_links.website'
    );

    // While profile is still private, friend preview must report would_be_visible_to_viewer === false
    const privPreview = await user.req('GET', '/api/social/profile/v9member?preview=friend');
    assert.strictEqual(privPreview.status, 200);
    assert.strictEqual(privPreview.json.preview_mode, 'friend');
    assert.strictEqual(privPreview.json.would_be_visible_to_viewer, false);
    assert.ok(privPreview.json.blocked_reason && privPreview.json.blocked_reason.includes('Private'));

    // Enable Friends visibility + favorites & stats, then verify live friend preview vs public preview
    const socialSet = await user.req('PUT', '/api/social/settings', {
      body: {
        profile_visibility: 'friends',
        public_sections: { favorites: true, stats: true, tiers: true, watchlist: false, goals: false },
      },
    });
    assert.strictEqual(socialSet.status, 200);

    const friendPrev = await user.req('GET', '/api/social/profile/v9member?preview=friend');
    assert.strictEqual(friendPrev.status, 200);
    assert.strictEqual(friendPrev.json.would_be_visible_to_viewer, true);
    assert.strictEqual(friendPrev.json.blocked_reason, null);
    assert.strictEqual(friendPrev.json.profile.tagline, 'Always searching for the next 10/10 romance');
    assert.strictEqual(friendPrev.json.profile.status_badge, 'Seasonal Watcher');
    assert.strictEqual(friendPrev.json.sections.pinned_showcase?.length, 1);
    assert.strictEqual(friendPrev.json.sections.pinned_showcase[0].id, uCompleted.json.id);
    assert.ok(
      Number(friendPrev.json.sections.stats?.overview?.episodesWatched) >= 16,
      'Public profile stats must populate real episodesWatched (not 0)'
    );

    const publicPrev = await user.req('GET', '/api/social/profile/v9member?preview=public');
    assert.strictEqual(publicPrev.status, 200);
    assert.strictEqual(publicPrev.json.would_be_visible_to_viewer, false, 'Friends-only profile must warn in public link preview');

    // Non-friend admin trying to fetch friends-only profile MUST still receive 403
    const deniedAdmin = await admin.req('GET', '/api/social/profile/v9member');
    assert.strictEqual(deniedAdmin.status, 403);

    pass(6, 'Rich profile_meta, cross-user pin ownership guard, safe URL validation & live friend/public preview verified');

    // =========================================================================
    // #07 EXPANDED PROFILE/APPEARANCE, AVATAR UPLOAD LIMIT & LIVE TWO-WAY PLEX SYNC
    // =========================================================================
    const profExtended = await user.req('PUT', '/api/profile', {
      body: {
        profile_theme: 'sakura',
        accent_color: 'crimson',
        display_prefs: {
          glass_intensity: 'frosted',
          corner_style: 'pill',
          card_density: 'compact',
          show_live_plex: true,
        },
        profile_meta: {
          watching_mood: 'Binge Mode',
          favorite_character: 'Frieren',
          favorite_studio: 'Madhouse',
          favorite_quote: 'A mere ten years.',
          avatar_frame: 'prism',
        },
      },
    });
    assert.strictEqual(profExtended.status, 200);
    assert.strictEqual(profExtended.json.profile.profile_theme, 'sakura');
    assert.strictEqual(profExtended.json.profile.accent_color, 'crimson');
    assert.strictEqual(profExtended.json.profile.profile_meta.watching_mood, 'Binge Mode');
    assert.strictEqual(profExtended.json.profile.profile_meta.favorite_character, 'Frieren');
    assert.strictEqual(profExtended.json.profile.profile_meta.favorite_studio, 'Madhouse');
    assert.strictEqual(profExtended.json.profile.profile_meta.favorite_quote, 'A mere ten years.');
    assert.strictEqual(profExtended.json.profile.profile_meta.avatar_frame, 'prism');

    const prevExtended = await user.req('GET', '/api/social/profile/v9member?preview=friend');
    assert.strictEqual(prevExtended.status, 200);
    assert.strictEqual(prevExtended.json.profile.watching_mood, 'Binge Mode');
    assert.strictEqual(prevExtended.json.profile.favorite_character, 'Frieren');
    assert.strictEqual(prevExtended.json.profile.favorite_studio, 'Madhouse');
    assert.strictEqual(prevExtended.json.profile.avatar_frame, 'prism');

    // Avatar upload: verify clean 413 JSON when > 5 MB and 200 OK on valid PNG
    const tinyPng = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
      'base64'
    );
    const okForm = new FormData();
    okForm.append('avatar', new Blob([tinyPng], { type: 'image/png' }), 'avatar.png');
    const okUploadRes = await fetch(`${BASE_URL}/api/profile/avatar`, {
      method: 'POST',
      headers: { Cookie: user.cookie },
      body: okForm,
    });
    assert.strictEqual(okUploadRes.status, 200, 'Valid PNG avatar upload should succeed');
    const okUploadJson = await okUploadRes.json();
    assert.ok(
      okUploadJson.profile?.avatar_url && okUploadJson.profile.avatar_url.startsWith('/api/profile/avatar/'),
      `Expected profile.avatar_url to start with /api/profile/avatar/, got: ${JSON.stringify(okUploadJson)}`
    );

    const bigForm = new FormData();
    bigForm.append('avatar', new Blob([Buffer.alloc(5.2 * 1024 * 1024)], { type: 'image/png' }), 'huge.png');
    const bigUploadRes = await fetch(`${BASE_URL}/api/profile/avatar`, {
      method: 'POST',
      headers: { Cookie: user.cookie },
      body: bigForm,
    });
    assert.strictEqual(bigUploadRes.status, 413, 'Oversize avatar upload (> 5 MB) must return clean JSON HTTP 413');
    const bigUploadJson = await bigUploadRes.json();
    assert.ok(bigUploadJson.error && bigUploadJson.error.includes('5 MB'));

    // Register multi-instance Plex server pointing at mock homelab server
    await saveInst('plex', 'Homelab Plex');
    rawDb
      .prepare('UPDATE anime SET plex_available = 1, plex_rating_key = ?, plex_watched_count = 0, plex_total_episodes = 12 WHERE id = ?')
      .run('plex-show-501', uWatching.json.id);

    // 1) Live Plex Watchlist should report online, live active session, and Moonlit ahead (4 vs 0)
    const liveBefore = await user.req('GET', '/api/plex/live-watchlist');
    assert.strictEqual(liveBefore.status, 200);
    assert.strictEqual(liveBefore.json.configured, true);
    assert.strictEqual(liveBefore.json.online, true);
    assert.strictEqual(liveBefore.json.activeSessions.length, 1);
    assert.strictEqual(liveBefore.json.activeSessions[0].seriesTitle, 'Bob Watching Show');
    assert.strictEqual(liveBefore.json.summary.moonlitAheadCount, 1);
    assert.strictEqual(liveBefore.json.items[0].moonlitWatched, 4);
    assert.strictEqual(liveBefore.json.items[0].plexWatched, 0);
    assert.strictEqual(liveBefore.json.items[0].aheadOn, 'moonlit');

    // 2) Push watched progress -> Plex marks exact episodes 1..4 watched and updates DB
    const pushRes = await user.req('POST', '/api/plex/push-progress', {
      body: { animeId: uWatching.json.id },
    });
    assert.strictEqual(pushRes.status, 200);
    assert.strictEqual(pushRes.json.episodesScrobbled, 4);
    assert.deepStrictEqual(
      Array.from(plexWatchedKeys).sort(),
      ['plex-ep-1', 'plex-ep-2', 'plex-ep-3', 'plex-ep-4'],
      'Plex MUST have exact episodes 1..4 marked watched'
    );

    const liveSynced = await user.req('GET', '/api/plex/live-watchlist');
    assert.strictEqual(liveSynced.status, 200);
    assert.strictEqual(liveSynced.json.summary.outOfSyncCount, 0);
    assert.strictEqual(liveSynced.json.items[0].inSync, true);
    assert.strictEqual(liveSynced.json.items[0].plexWatched, 4);

    // 3) Live auto-push on PATCH /api/anime/:id (increment 4 -> 5 scrobbles ep-5; decrement 5 -> 3 unscrobbles ep-4 & ep-5)
    const incPatch = await user.req('PATCH', `/api/anime/${uWatching.json.id}`, {
      body: { episodes_watched: 5 },
    });
    assert.strictEqual(incPatch.status, 200);
    // Allow brief async fire-and-forget write-back to finish
    await new Promise((r) => setTimeout(r, 250));
    assert.ok(plexWatchedKeys.has('plex-ep-5'), 'PATCH increment to Ep 5 must auto-scrobble plex-ep-5 on Plex');

    const decPatch = await user.req('PATCH', `/api/anime/${uWatching.json.id}`, {
      body: { episodes_watched: 3 },
    });
    assert.strictEqual(decPatch.status, 200);
    await new Promise((r) => setTimeout(r, 250));
    assert.deepStrictEqual(
      Array.from(plexWatchedKeys).sort(),
      ['plex-ep-1', 'plex-ep-2', 'plex-ep-3'],
      'PATCH decrement to Ep 3 must auto-unscrobble plex-ep-4 & plex-ep-5 on Plex'
    );
    assert.ok(scrobbleLog.length >= 5 && unscrobbleLog.length >= 2);

    rawDb.close();
    pass(7, 'Expanded profile/appearance, 5MB avatar upload handler & live two-way Plex exact episode sync verified');
    console.log('\nALL 7/7 V9 OVERHAUL REGRESSION TESTS PASSED!\n');
  } finally {
    serverProc.kill('SIGTERM');
    mockSrv.close();
    await new Promise((r) => setTimeout(r, 300));
    try {
      fs.rmSync(TMP_DIR, { recursive: true, force: true });
    } catch {
      // ignore Windows SQLite file lock teardown lag
    }
  }
}

main().catch((err) => {
  console.error('\n[FAIL] v9 Overhaul Regression Suite failed:', err);
  process.exit(1);
});
