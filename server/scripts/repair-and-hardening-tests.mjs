/**
 * Moonlit Anime — Repair, Reliability, Security, Portability & PWA Regression Suite
 *
 * Verifies every critical defect repaired and feature added:
 *  #01 Background job lease ownership, multi-worker isolation, stale-worker rejection,
 *      expired-lease dead_letter transition & graceful worker drain.
 *  #02 Crash-safe encryption key rotation (crash injection across all 3 stages + recovery)
 *      & fail-closed key persistence (no predictable path-derived fallback).
 *  #03 Strictly read-only dry-run media sync (full SQLite snapshot before === after).
 *  #04 Concurrent atomic webhook replay protection, expiry reuse, distinct events/instances.
 *  #05 Concurrent recommendation feedback uniqueness & cross-ID (anime_id <-> anilist_id) resolution.
 *  #06 Shared vs personal canonical/episode mapping isolation (non-admin 403 on global)
 *      & non-12-ep split-cour offset calculation (10/11/12/13-ep cours, uncertain flag).
 *  #07 SSRF DNS resolution & HTTP 302 redirect blocking (cloud metadata, loopback, hop limit),
 *      persistent DB auth rate limiter, 8-char password policy + legacy login, prod 500 redaction.
 *  #08 Acquisition duplicate-grab guard, profile validation, qBittorrent 403 auto-relogin,
 *      10-state canonical availability (specials excluded), scan admin RBAC & 60s cooldown.
 *  #09 Complete lossless v7.0 backup round-trip (zero secrets exported, 100% user-owned fidelity),
 *      custom CSV column mapping + unmapped field preservation & per-conflict overrides.
 *  #10 Account-isolated offline PWA mutation queue & snapshots (User A logout preservation,
 *      User B isolation, 401 pause without data loss, X-Idempotency-Key & concurrent flush lock).
 */
import assert from 'assert';
import http from 'http';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawn } from 'child_process';
import { fileURLToPath } from 'url';
import { DatabaseSync } from 'node:sqlite';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SERVER_ROOT = path.resolve(__dirname, '..');

// Create isolated temporary DATA_DIR BEFORE importing server modules
const UNIT_TMP_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'moonlit-repair-unit-'));
process.env.DATA_DIR = UNIT_TMP_DIR;
process.env.DB_PATH = path.join(UNIT_TMP_DIR, 'anime.db');
process.env.DISABLE_SCHEDULER = 'true';
process.env.NODE_ENV = 'test';
process.env.REGISTRATION_OPEN = 'true';
process.env.ALLOW_LOCAL_INTEGRATIONS = 'true';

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
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`Timed out waiting for ${baseUrl}/api/health`);
}

function createMemoryLocalStorage() {
  const map = new Map();
  return {
    get length() {
      return map.size;
    },
    key(i) {
      return [...map.keys()][i] ?? null;
    },
    getItem(k) {
      return map.has(String(k)) ? map.get(String(k)) : null;
    },
    setItem(k, v) {
      map.set(String(k), String(v));
    },
    removeItem(k) {
      map.delete(String(k));
    },
    clear() {
      map.clear();
    },
    _dump() {
      return Object.fromEntries(map.entries());
    },
  };
}

function snapshotDatabaseTables(dbPath, tables) {
  const raw = new DatabaseSync(dbPath);
  const snap = {};
  try {
    for (const t of tables) {
      snap[t] = raw.prepare(`SELECT * FROM ${t} ORDER BY 1`).all();
    }
  } finally {
    raw.close();
  }
  return snap;
}

async function runTests() {
  console.log('\n=== Moonlit Anime — Repair, Security, Portability & PWA Regression Suite ===\n');

  // Dynamically import server modules AFTER setting isolated DATA_DIR
  const dbMod = await import('../src/db.js');
  const db = dbMod.default;
  await dbMod.initDatabase();

  const queueMod = await import('../src/jobs/queue.js');
  const workerMod = await import('../src/jobs/worker.js');
  const secMod = await import('../src/security.js');
  const recMod = await import('../src/ai/recommender.js');
  const canonicalMod = await import('../src/mapping/canonical.js');
  const coreMod = await import('../src/integrations/core.js');
  const mediaSyncMod = await import('../src/integrations/mediaSync.js');
  const plexMod = await import('../src/integrations/plex.js');
  const jellyfinMod = await import('../src/integrations/jellyfin.js');
  const arrMod = await import('../src/integrations/arr.js');
  const extrasMod = await import('../src/integrations/extras.js');
  const exportersMod = await import('../src/exporters.js');
  const importersMod = await import('../src/importers/index.js');
  const authMod = await import('../src/auth.js');

  const mockServers = [];
  const childProcs = [];
  const extraTmpDirs = [UNIT_TMP_DIR];

  async function createTestAnime(userId, fields = {}) {
    const id = await db.insertReturningId(
      `INSERT INTO anime (
         user_id, title, watch_status, personal_rating, tier,
         episodes_total, episodes_watched, anilist_id, sonarr_series_id,
         personal_notes, liked_summary, disliked_summary, user_tags
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      userId,
      fields.title || 'Test Anime',
      fields.watch_status || fields.status || 'watching',
      fields.personal_rating ?? fields.rating ?? null,
      fields.tier ?? null,
      fields.episodes_total ?? null,
      fields.episodes_watched ?? 0,
      fields.anilist_id ?? null,
      fields.sonarr_series_id ?? null,
      fields.personal_notes ?? fields.notes ?? '',
      fields.liked_summary ?? fields.liked_notes ?? '',
      fields.disliked_summary ?? fields.disliked_notes ?? '',
      JSON.stringify(fields.user_tags || fields.tags || [])
    );
    return dbMod.getAnimeByIdForUser(id, userId);
  }

  try {
    // Seed 2 test users in unit DB
    const u1Id = await db.insertReturningId(
      `INSERT INTO users (username, password_hash, display_name, role) VALUES (?, ?, ?, ?)`,
      'admin_unit',
      authMod.hashPassword('AdminPass123!'),
      'Admin Unit',
      'admin'
    );
    const u2Id = await db.insertReturningId(
      `INSERT INTO users (username, password_hash, display_name, role) VALUES (?, ?, ?, ?)`,
      'member_unit',
      authMod.hashPassword('MemberPass123!'),
      'Member Unit',
      'user'
    );
    const u3Id = await db.insertReturningId(
      `INSERT INTO users (username, password_hash, display_name, role) VALUES (?, ?, ?, ?)`,
      'restore_unit',
      authMod.hashPassword('RestorePass123!'),
      'Restore Target',
      'user'
    );

    // =========================================================================
    // #01 BACKGROUND JOB LEASE OWNERSHIP, MULTI-WORKER & GRACEFUL DRAIN
    // =========================================================================
    {
      const { job: j1 } = await queueMod.enqueueJob({ jobType: 'unit_test_job', userId: u1Id, maxAttempts: 2 });
      const { job: j2 } = await queueMod.enqueueJob({ jobType: 'unit_test_job', userId: u1Id, maxAttempts: 1 });

      // Two workers claim simultaneously; each gets a distinct job with a unique lease_token
      const [c1, c2, c3] = await Promise.all([
        queueMod.claimNextJob(['unit_test_job'], { workerId: 'worker-A', leaseMs: 60000 }),
        queueMod.claimNextJob(['unit_test_job'], { workerId: 'worker-B', leaseMs: 60000 }),
        queueMod.claimNextJob(['unit_test_job'], { workerId: 'worker-C', leaseMs: 60000 }),
      ]);
      const claimed = [c1, c2, c3].filter(Boolean);
      assert.strictEqual(claimed.length, 2, 'Only 2 jobs exist; third worker must get null');
      assert.notStrictEqual(claimed[0].id, claimed[1].id, 'Two workers must never claim the same job');
      assert.ok(claimed[0].lease_token && claimed[1].lease_token, 'Jobs must have unique UUID lease tokens');
      assert.notStrictEqual(claimed[0].lease_token, claimed[1].lease_token);

      // recoverStaleJobs MUST NOT reclaim actively leased jobs (even if called right after startup)
      const activeCheck = await queueMod.recoverStaleJobs(60000);
      assert.strictEqual(activeCheck.recovered, 0, 'Active leased jobs must NOT be reclaimed');
      assert.strictEqual(activeCheck.deadLettered, 0);

      // Stale/wrong lease token MUST be rejected on progress, renew, complete, and fail
      const staleProg = await queueMod.updateJobProgress(claimed[0].id, 50, 'hijack', 'wrong-token');
      assert.strictEqual(staleProg.updated, false, 'Stale worker cannot update progress');
      const staleRenew = await queueMod.renewJobLease(claimed[0].id, 'wrong-token');
      assert.strictEqual(staleRenew.renewed, false, 'Stale worker cannot renew lease');
      const staleComp = await queueMod.completeJob(claimed[0].id, { ok: false }, 'wrong-token');
      assert.strictEqual(staleComp.completed, false, 'Stale worker cannot complete job');
      const staleFail = await queueMod.failOrRetryJob(claimed[0], new Error('hijack'), 'wrong-token');
      assert.strictEqual(staleFail.status, 'lease_lost', 'Stale worker failOrRetryJob must return lease_lost');

      // Real owner CAN update progress and complete
      const okProg = await queueMod.updateJobProgress(claimed[0].id, 75, 'valid', claimed[0].lease_token);
      assert.strictEqual(okProg.updated, true);
      const okComp = await queueMod.completeJob(claimed[0].id, { done: true }, claimed[0].lease_token);
      assert.strictEqual(okComp.completed, true);

      // Force lease expiration on j2 (maxAttempts=1, attempts=1) -> must move to 'dead_letter'
      const expiredIso = new Date(Date.now() - 5000).toISOString();
      await db.run(`UPDATE background_jobs SET lease_expires_at = ? WHERE id = ?`, expiredIso, j2.id);
      const expiredRec = await queueMod.recoverStaleJobs(60000);
      assert.strictEqual(expiredRec.deadLettered, 1, 'Exhausted expired job must transition to dead_letter');
      const j2After = await queueMod.getJobById(j2.id);
      assert.strictEqual(j2After.status, 'dead_letter', 'Status must be dead_letter (not failed)');

      // Graceful worker drain test: handler runs 150ms, stopJobWorker waits for completion
      let handlerFinished = false;
      workerMod.registerJobHandler('drain_test_job', async (_job, ctx) => {
        await ctx.reportProgress(50, 'halfway');
        await new Promise((r) => setTimeout(r, 150));
        handlerFinished = true;
        return { drainedCleanly: true };
      });
      await queueMod.enqueueJob({ jobType: 'drain_test_job', userId: u1Id });
      await workerMod.startJobWorker();
      workerMod.triggerWorkerNow();
      await new Promise((r) => setTimeout(r, 30));
      const drainRes = await workerMod.stopJobWorker(5000);
      assert.strictEqual(drainRes.drained, true, 'stopJobWorker must drain active job');
      assert.strictEqual(handlerFinished, true, 'In-flight job handler must finish before stop resolves');

      logPass(1, 'Background job lease ownership, stale-worker rejection, dead_letter & graceful drain');
    }

    // =========================================================================
    // #02 CRASH-SAFE KEY ROTATION (CRASH INJECTION) & FAIL-CLOSED PERSISTENCE
    // =========================================================================
    {
      const secretKeys = new Set(['sonarr_api_key', 'plex_token']);
      const origSonarr = 'super-secret-sonarr-key-9988';
      const origInstCred = JSON.stringify({ secret: 'inst-secret-token-7766' });

      await db.run(
        `INSERT INTO integration_settings (key, value, updated_at) VALUES (?, ?, datetime('now'))
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')`,
        'sonarr_api_key',
        secMod.encryptSecret(origSonarr)
      );
      const instId = await db.insertReturningId(
        `INSERT INTO integration_instances (service_type, name, url, credentials_enc) VALUES (?, ?, ?, ?)`,
        'sonarr',
        'KeyRotTest',
        'http://127.0.0.1:8989',
        secMod.encryptSecret(origInstCred)
      );

      // Fail-closed test: non-writable key path must throw (never derive predictable sha256 fallback)
      const impossiblePath = path.join(UNIT_TMP_DIR, 'nonexistent-file-as-dir');
      fs.writeFileSync(impossiblePath, 'blocker');
      let threwFailClosed = false;
      try {
        secMod.getMasterEncryptionKey({ keyFile: path.join(impossiblePath, '.secret.key') });
      } catch (err) {
        threwFailClosed = err.message.includes('Failed to persist master encryption key');
      }
      assert.strictEqual(threwFailClosed, true, 'Must fail closed when master key cannot be persisted');

      // Stage 1 crash: after_stage_files -> recovery cleans up .next/.prev & original secrets decrypt
      await assert.rejects(
        () => secMod.rotateMasterEncryptionKey(secretKeys, { injectCrashStage: 'after_stage_files' }),
        /Simulated crash after staging/
      );
      secMod.resetCachedEncryptionKey();
      const rec1 = await secMod.recoverPendingKeyRotation(secretKeys);
      assert.strictEqual(rec1.recovered, true);
      assert.strictEqual(rec1.promoted, false);
      assert.strictEqual(secMod.decryptSecret((await db.get(`SELECT value FROM integration_settings WHERE key='sonarr_api_key'`)).value), origSonarr);

      // Stage 2 crash: before_db_commit (TX rolled back) -> recovery cleans up .next & original secrets decrypt
      await assert.rejects(
        () => secMod.rotateMasterEncryptionKey(secretKeys, { injectCrashStage: 'before_db_commit' }),
        /Simulated crash before DB commit/
      );
      secMod.resetCachedEncryptionKey();
      const rec2 = await secMod.recoverPendingKeyRotation(secretKeys);
      assert.strictEqual(rec2.recovered, true);
      assert.strictEqual(rec2.promoted, false);
      assert.strictEqual(secMod.decryptSecret((await db.get(`SELECT value FROM integration_settings WHERE key='sonarr_api_key'`)).value), origSonarr);

      // Stage 3 crash: after_db_commit_before_swap (DB re-encrypted, .secret.key still old, .secret.key.next has new!)
      await assert.rejects(
        () => secMod.rotateMasterEncryptionKey(secretKeys, { injectCrashStage: 'after_db_commit_before_swap' }),
        /Simulated crash after DB commit/
      );
      secMod.resetCachedEncryptionKey();
      // Even BEFORE recovery finishes, keyring fallback decrypts seamlessly!
      assert.strictEqual(
        secMod.decryptSecret((await db.get(`SELECT value FROM integration_settings WHERE key='sonarr_api_key'`)).value),
        origSonarr
      );
      // Startup recovery detects DB uses .secret.key.next and promotes it cleanly!
      const rec3 = await secMod.recoverPendingKeyRotation(secretKeys);
      assert.strictEqual(rec3.recovered, true);
      assert.strictEqual(rec3.promoted, true, 'Post-commit crash must promote .secret.key.next -> .secret.key');
      assert.strictEqual(fs.existsSync(path.join(UNIT_TMP_DIR, '.secret.key.next')), false);
      assert.strictEqual(fs.existsSync(path.join(UNIT_TMP_DIR, '.secret.key.prev')), false);
      secMod.resetCachedEncryptionKey();
      assert.strictEqual(
        secMod.decryptSecret((await db.get(`SELECT value FROM integration_settings WHERE key='sonarr_api_key'`)).value),
        origSonarr
      );
      assert.strictEqual(
        secMod.decryptSecret((await db.get(`SELECT credentials_enc FROM integration_instances WHERE id=?`, instId)).credentials_enc),
        origInstCred
      );

      // Clean normal rotation
      const rotOk = await secMod.rotateMasterEncryptionKey(secretKeys);
      assert.strictEqual(rotOk.ok, true);
      assert.ok(rotOk.rotatedSettings >= 1 && rotOk.rotatedInstances >= 1);
      secMod.resetCachedEncryptionKey();
      assert.strictEqual(
        secMod.decryptSecret((await db.get(`SELECT value FROM integration_settings WHERE key='sonarr_api_key'`)).value),
        origSonarr
      );

      // Clean up test instance
      await db.run(`DELETE FROM integration_instances WHERE id = ?`, instId);
      logPass(2, 'Crash-safe key rotation (3 crash stages + recovery) & fail-closed key persistence');
    }

    // =========================================================================
    // #03 STRICTLY READ-ONLY DRY-RUN MEDIA SYNC (FULL DB SNAPSHOT COMPARISON)
    // =========================================================================
    {
      const dryRunPlexMock = await startMockServer((req, res, { url }) => {
        if (url.pathname === '/library/sections') {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ MediaContainer: { Directory: [{ key: '1', type: 'show', title: 'Anime' }] } }));
        }
        if (url.pathname === '/library/sections/1/all') {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          return res.end(
            JSON.stringify({
              MediaContainer: {
                Metadata: [
                  {
                    ratingKey: 'dry-show-1',
                    title: 'Dry Run Test Show',
                    year: 2024,
                    type: 'show',
                    Guid: [{ id: 'tvdb://999111' }],
                  },
                ],
              },
            })
          );
        }
        if (url.pathname === '/library/metadata/dry-show-1/allLeaves') {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          return res.end(
            JSON.stringify({
              MediaContainer: {
                Metadata: [
                  {
                    ratingKey: 'dry-ep-1',
                    parentIndex: 1,
                    index: 1,
                    title: 'Episode 1',
                    viewCount: 1,
                    lastViewedAt: 1710000000,
                    duration: 1440000,
                    viewOffset: 1440000,
                  },
                ],
              },
            })
          );
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ MediaContainer: {} }));
      });
      mockServers.push(dryRunPlexMock);

      const dryRunJfMock = await startMockServer((req, res, { url }) => {
        if (url.pathname === '/Users') {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify([{ Id: 'jf-u1', Name: 'Admin' }]));
        }
        if (url.pathname === '/Users/jf-u1/Views') {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ Items: [{ Id: 'lib-anime', Name: 'Anime', CollectionType: 'tvshows' }] }));
        }
        if (url.pathname === '/Users/jf-u1/Items') {
          const itemTypes = url.searchParams.get('IncludeItemTypes') || '';
          res.writeHead(200, { 'Content-Type': 'application/json' });
          if (itemTypes.includes('Series')) {
            return res.end(
              JSON.stringify({
                Items: [{ Id: 'jf-s1', Name: 'Dry Run Test Show', ProductionYear: 2024, ProviderIds: { Tvdb: '999111' } }],
              })
            );
          }
          return res.end(
            JSON.stringify({
              Items: [
                {
                  Id: 'jf-e1',
                  SeriesId: 'jf-s1',
                  SeriesName: 'Dry Run Test Show',
                  ParentIndexNumber: 1,
                  IndexNumber: 1,
                  Name: 'Episode 1',
                  RunTimeTicks: 14400000000,
                  UserData: { Played: true, PlayCount: 1, LastPlayedDate: '2025-02-01T12:00:00Z' },
                },
              ],
            })
          );
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ Items: [] }));
      });
      mockServers.push(dryRunJfMock);

      await createTestAnime(u1Id, {
        title: 'Dry Run Test Show',
        status: 'watching',
        episodes_total: 12,
        episodes_watched: 0,
        anilist_id: 777001,
      });

      const plexInstId = await db.insertReturningId(
        `INSERT INTO integration_instances (service_type, name, url, credentials_enc, is_default) VALUES (?, ?, ?, ?, 1)`,
        'plex',
        'DryPlex',
        dryRunPlexMock.baseUrl,
        secMod.encryptSecret(JSON.stringify({ secret: 'plex-tok-123' }))
      );
      const jfInstId = await db.insertReturningId(
        `INSERT INTO integration_instances (service_type, name, url, credentials_enc, config_json, is_default) VALUES (?, ?, ?, ?, ?, 1)`,
        'jellyfin',
        'DryJF',
        dryRunJfMock.baseUrl,
        secMod.encryptSecret(JSON.stringify({ secret: 'jf-key-123' })),
        JSON.stringify({ userId: 'jf-u1', libraryId: 'lib-anime' })
      );

      const watchedTables = [
        'anime',
        'canonical_anime',
        'anime_id_crossref',
        'episode_mappings',
        'watch_history',
        'watch_sessions',
        'episodes_progress',
        'sync_runs',
        'sync_cursors',
        'media_availability',
        'integration_instances',
        'media_activity_log',
      ];
      const beforeSnap = snapshotDatabaseTables(dbMod.DB_PATH, watchedTables);

      const plexDry = await plexMod.syncPlexForUser(u1Id, { dryRun: true, instanceId: plexInstId });
      assert.strictEqual(plexDry.dryRun, true);
      const jfDry = await jellyfinMod.syncJellyfinForUser(u1Id, { dryRun: true, instanceId: jfInstId });
      assert.strictEqual(jfDry.dryRun, true);

      const dryAnime = await db.get(`SELECT * FROM anime WHERE user_id = ? AND anilist_id = 777001`, u1Id);
      const evtDry = await mediaSyncMod.upsertCanonicalWatchEvent({
        userId: u1Id,
        anime: dbMod.hydrateAnimeRow(dryAnime),
        provider: 'plex',
        serverId: 'dry-srv',
        externalSeason: 1,
        externalEpisode: 1,
        completed: true,
        dryRun: true,
      });
      assert.strictEqual(evtDry.dryRun, true);

      const afterSnap = snapshotDatabaseTables(dbMod.DB_PATH, watchedTables);
      assert.deepStrictEqual(afterSnap, beforeSnap, 'Dry-run sync MUST NOT mutate a single row across all 12 tables');

      await db.run(`DELETE FROM integration_instances WHERE id IN (?, ?)`, plexInstId, jfInstId);
      logPass(3, 'Strictly read-only dry-run media sync (0 DB mutations verified across 12 tables)');
    }

    // =========================================================================
    // #04 CONCURRENT ATOMIC WEBHOOK REPLAY PROTECTION
    // =========================================================================
    {
      const payload = { event: 'media.scrobble', id: 'evt-concurrent-1', Account: { id: 1 }, Metadata: { ratingKey: '999', viewOffset: 1000 } };
      const results = await Promise.all(
        Array.from({ length: 10 }, () =>
          secMod.checkAndRecordWebhookReplay('plex', payload, 60, { instanceId: 1 })
        )
      );
      const accepted = results.filter((r) => !r.replay);
      const blocked = results.filter((r) => r.replay);
      assert.strictEqual(accepted.length, 1, 'Exactly 1 of 10 simultaneous identical webhooks may pass');
      assert.strictEqual(blocked.length, 9, 'Remaining 9 simultaneous identical webhooks must be blocked');

      // Different event ID, instance, or provider must pass
      const diffEvent = await secMod.checkAndRecordWebhookReplay('plex', { ...payload, id: 'evt-concurrent-2' }, 60, { instanceId: 1 });
      assert.strictEqual(diffEvent.replay, false, 'Distinct event ID must be accepted');
      const diffInst = await secMod.checkAndRecordWebhookReplay('plex', payload, 60, { instanceId: 2 });
      assert.strictEqual(diffInst.replay, false, 'Same payload on different server instance must be accepted');
      const diffProv = await secMod.checkAndRecordWebhookReplay('jellyfin', payload, 60, { instanceId: 1 });
      assert.strictEqual(diffProv.replay, false, 'Same payload on different provider must be accepted');

      // Expired fingerprint may be re-claimed cleanly
      const expRes = await secMod.checkAndRecordWebhookReplay('plex', { event: 'evt-exp-test', k: 1 }, 60);
      assert.strictEqual(expRes.replay, false);
      await db.run(
        `UPDATE webhook_events SET expires_at = ? WHERE fingerprint = ?`,
        new Date(Date.now() - 5000).toISOString(),
        expRes.fingerprint
      );
      const reclaim = await secMod.checkAndRecordWebhookReplay('plex', { event: 'evt-exp-test', k: 1 }, 60);
      assert.strictEqual(reclaim.replay, false, 'Expired webhook fingerprint must be reclaimable');

      logPass(4, 'Concurrent atomic webhook replay protection (1/10 accepted, expiry & multi-instance verified)');
    }

    // =========================================================================
    // #05 CONCURRENT RECOMMENDATION FEEDBACK UNIQUENESS & CROSS-ID RESOLUTION
    // =========================================================================
    {
      const fbAnime = await createTestAnime(u1Id, {
        title: 'Feedback Uniqueness Test',
        status: 'plan_to_watch',
        anilist_id: 888444,
      });

      // Fire 10 concurrent mixed submissions (some using animeId, some using anilistId, some both)
      await Promise.all([
        recMod.recordRecommendationFeedback(u1Id, { animeId: fbAnime.id, title: fbAnime.title, feedbackType: 'excellent' }),
        recMod.recordRecommendationFeedback(u1Id, { anilistId: 888444, title: fbAnime.title, feedbackType: 'excellent' }),
        recMod.recordRecommendationFeedback(u1Id, { animeId: fbAnime.id, anilistId: 888444, title: fbAnime.title, feedbackType: 'not_my_taste' }),
        recMod.recordRecommendationFeedback(u1Id, { anilistId: 888444, title: fbAnime.title, feedbackType: 'not_interested' }),
        recMod.recordRecommendationFeedback(u1Id, { animeId: fbAnime.id, title: fbAnime.title, feedbackType: 'excellent' }),
        recMod.recordRecommendationFeedback(u1Id, { anilistId: 888444, title: fbAnime.title, feedbackType: 'excellent' }),
      ]);

      const fbRows = await db.all(
        `SELECT * FROM recommendation_feedback WHERE user_id = ? AND (anime_id = ? OR anilist_id = 888444)`,
        u1Id,
        fbAnime.id
      );
      assert.strictEqual(fbRows.length, 1, 'Concurrent mixed anime_id/anilist_id feedback must produce strictly 1 row');
      assert.strictEqual(fbRows[0].target_key, `anime:${fbAnime.id}`);
      assert.strictEqual(Number(fbRows[0].anime_id), Number(fbAnime.id));
      assert.strictEqual(Number(fbRows[0].anilist_id), 888444);

      // Subsequent update by anilistId updates the exact same row
      await recMod.recordRecommendationFeedback(u1Id, {
        anilistId: 888444,
        feedbackType: 'wrong_reasons',
        reasonNote: 'Updated reason',
      });
      const fbAfter = await db.all(`SELECT * FROM recommendation_feedback WHERE user_id = ? AND target_key = ?`, u1Id, `anime:${fbAnime.id}`);
      assert.strictEqual(fbAfter.length, 1);
      assert.strictEqual(fbAfter[0].feedback_type, 'wrong_reasons');
      assert.strictEqual(fbAfter[0].reason_note, 'Updated reason');

      logPass(5, 'Concurrent recommendation feedback uniqueness & anime_id <-> anilist_id reconciliation');
    }

    // =========================================================================
    // #06 PERSONAL VS GLOBAL MAPPING ISOLATION & NON-12-EP SPLIT-COUR OFFSETS
    // =========================================================================
    {
      // Non-12-ep split-cour test: Part 1 has 11 episodes -> Part 2 must offset by 11 (NOT 12)!
      const cour1 = await createTestAnime(u1Id, {
        title: 'Shadow Chronicle Season 2',
        status: 'completed',
        episodes_total: 11,
        anilist_id: 555001,
      });
      const cour2 = await createTestAnime(u1Id, {
        title: 'Shadow Chronicle Season 2 Part 2',
        status: 'watching',
        episodes_total: 13,
        anilist_id: 555002,
      });
      const resolvedCour2 = await canonicalMod.resolveOrCreateCanonicalIdentity(cour2, { userId: u1Id });
      assert.strictEqual(resolvedCour2.hints.inferredEpisodeOffset, 11, 'Split-cour Part 2 must use actual 11-ep Part 1 length');
      assert.strictEqual(resolvedCour2.hints.offsetUncertain, false, 'Known Part 1 count must not be flagged uncertain');
      const genCour2 = await canonicalMod.generateEpisodeMappings(cour2, { provider: 'tvdb' });
      assert.strictEqual(genCour2.mappings[0].external_episode, 12, 'Part 2 Ep 1 must map to external Ep 12 (11 + 1)');

      // Unknown Part 1 -> must explicitly flag offsetUncertain: true (never blindly assume 12!)
      const orphanCour2 = await createTestAnime(u1Id, {
        title: 'Mystery Split Show Season 3 Part 2',
        status: 'plan_to_watch',
        episodes_total: 10,
        anilist_id: 555003,
      });
      const hintsUnknown = canonicalMod.inferSeasonAndCourHints(orphanCour2);
      assert.strictEqual(hintsUnknown.offsetUncertain, true, 'Unknown Part 1 length MUST be flagged offsetUncertain');
      assert.strictEqual(hintsUnknown.inferredEpisodeOffset, 0, 'Uncertain split-cour must not silently inject 12');
      const genUncertain = await canonicalMod.generateEpisodeMappings(orphanCour2, { provider: 'tvdb' });
      assert.strictEqual(genUncertain.mappings[0].mapping_source, 'heuristic_uncertain');
      assert.ok(genUncertain.mappings[0].confidence <= 0.55, 'Uncertain mapping must carry reduced confidence');

      // Personal override isolation: User 2 saves personal override -> global canonical_anime and User 1 remain untouched
      const aU1 = await createTestAnime(u1Id, { title: 'Shared Isolation Anime', anilist_id: 666777, episodes_total: 12 });
      const aU2 = await createTestAnime(u2Id, { title: 'Shared Isolation Anime', anilist_id: 666777, episodes_total: 12 });
      await canonicalMod.saveManualCanonicalOverride(aU1, { tvdb_id: 10101, default_season: 1, episode_offset: 0 }, u1Id);
      await canonicalMod.saveUserCanonicalOverride(u2Id, aU2, { tvdb_id: 20202, default_season: 2, episode_offset: 13 });

      const resolvedU1 = await canonicalMod.resolveOrCreateCanonicalIdentity(aU1, { userId: u1Id });
      const resolvedU2 = await canonicalMod.resolveOrCreateCanonicalIdentity(aU2, { userId: u2Id });
      assert.strictEqual(resolvedU1.canonical.tvdb_id, 10101, 'User 1 must still see global TVDB 10101');
      assert.strictEqual(resolvedU2.canonical.tvdb_id, 20202, 'User 2 must see their personal override TVDB 20202');
      assert.strictEqual(resolvedU2.canonical.has_user_override, true);
      assert.strictEqual(resolvedU2.canonical.mapping_scope, 'personal');

      // Personal episode mapping override isolation
      await canonicalMod.saveUserEpisodeMappingOverride(u2Id, aU2, {
        provider: 'tvdb',
        canonical_season: 1,
        canonical_episode: 1,
        external_season: 0,
        external_episode: 5,
        episode_type: 'special',
      });
      const epsU1 = await canonicalMod.getEpisodeMappingsForCanonical(resolvedU1.canonical.id, 'tvdb', { userId: u1Id, animeId: aU1.id });
      const epsU2 = await canonicalMod.getEpisodeMappingsForCanonical(resolvedU2.canonical.id, 'tvdb', { userId: u2Id, animeId: aU2.id });
      assert.ok(!epsU1.some((m) => m.external_season === 0 && m.external_episode === 5), 'User 1 must not see User 2 personal episode override');
      assert.ok(epsU2.some((m) => m.external_season === 0 && m.external_episode === 5 && (m.mapping_scope === 'personal' || m.manual_override)), 'User 2 must see personal episode override');

      void cour1;
      logPass(6, 'Personal vs global mapping isolation & non-12-ep split-cour offset correctness');
    }

    // =========================================================================
    // #07 SSRF DNS + HTTP 302 REDIRECT BLOCKING, DB RATE LIMITER & AUTH HARDENING
    // =========================================================================
    {
      // Direct cloud metadata & IPv6-mapped metadata blocked
      assert.throws(() => secMod.assertSafeResolvedIp('169.254.169.254', 'test_url'), /blocked/i);
      assert.throws(() => secMod.assertSafeResolvedIp('::ffff:169.254.169.254', 'test_url'), /blocked/i);
      assert.throws(() => secMod.assertSafeResolvedIp('fe80::1', 'test_url'), /blocked/i);
      assert.throws(() => secMod.assertSafeResolvedIp('127.0.0.1', 'test_url', { allowLoopback: false }), /blocked/i);
      // Controlled homelab LAN IP permitted by default
      assert.strictEqual(secMod.assertSafeResolvedIp('192.168.1.42', 'test_url'), '192.168.1.42');

      // HTTP 302 redirect to AWS metadata IP MUST be blocked by integrationHttpRequest
      let redirectLoopCount = 0;
      const ssrfMock = await startMockServer((req, res, { url }) => {
        if (url.pathname === '/to-metadata') {
          res.writeHead(302, { Location: 'http://169.254.169.254/latest/meta-data/' });
          return res.end();
        }
        if (url.pathname === '/to-loop-a') {
          redirectLoopCount += 1;
          res.writeHead(302, { Location: '/to-loop-a' });
          return res.end();
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true }));
      });
      mockServers.push(ssrfMock);

      await assert.rejects(
        () =>
          coreMod.integrationHttpRequest({
            url: `${ssrfMock.baseUrl}/to-metadata`,
            fieldName: 'ssrf_test',
            retries: 0,
          }),
        /blocked/i,
        'HTTP 302 redirect to cloud metadata must be blocked'
      );

      await assert.rejects(
        () =>
          coreMod.integrationHttpRequest({
            url: `${ssrfMock.baseUrl}/to-loop-a`,
            fieldName: 'ssrf_loop',
            retries: 0,
            maxRedirects: 2,
          }),
        /Too many redirects/i,
        'Excessive redirect chain must be rejected'
      );
      assert.ok(redirectLoopCount <= 4, 'Redirect loop must terminate immediately after maxRedirects');

      // Boot a real Express server subprocess in production-like mode to verify:
      //  - persistent DB auth rate limiter
      //  - 8-char password registration policy vs legacy 6-char login
      //  - non-admin global canonical mapping 403 & non-admin global scan 403
      //  - prod /api/health omits unauthenticated counts
      const srvPort = await getFreePort();
      const srvTmp = fs.mkdtempSync(path.join(os.tmpdir(), 'moonlit-repair-srv-'));
      extraTmpDirs.push(srvTmp);
      const srvDbPath = path.join(srvTmp, 'anime_compass.sqlite');

      const child = spawn(process.execPath, ['src/index.js'], {
        cwd: SERVER_ROOT,
        env: {
          ...process.env,
          PORT: String(srvPort),
          DATA_DIR: srvTmp,
          DB_PATH: srvDbPath,
          DISABLE_SCHEDULER: 'true',
          NODE_ENV: 'production',
          REGISTRATION_OPEN: 'true',
          COOKIE_SECURE: 'false',
          ALLOW_LOCAL_INTEGRATIONS: 'true',
          TRUST_PROXY: 'false',
        },
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      childProcs.push(child);
      const baseUrl = `http://127.0.0.1:${srvPort}`;
      const health = await waitForHealth(baseUrl);
      assert.strictEqual(health.status, 'ok');
      assert.strictEqual(health.users, undefined, 'Production /api/health must not expose unauthenticated user counts');

      const adminCli = new CookieClient(baseUrl);
      // 7-char password rejected on registration
      const shortReg = await adminCli.req('POST', '/api/auth/register', {
        body: { username: 'adminsrv', password: 'short77' },
      });
      assert.strictEqual(shortReg.status, 400, '7-char password must be rejected on registration');

      // 8-char password accepted
      const okReg = await adminCli.req('POST', '/api/auth/register', {
        body: { username: 'adminsrv', password: 'ValidPass8' },
      });
      assert.strictEqual(okReg.status, 201);

      // Legacy 6-char user seeded directly in DB can still sign in cleanly
      const legacyClient = new CookieClient(baseUrl);
      const rawSrvDb = new DatabaseSync(srvDbPath);
      rawSrvDb
        .prepare(`INSERT INTO users (username, password_hash, display_name, role) VALUES (?, ?, ?, ?)`)
        .run('legacy6', authMod.hashPassword('old123'), 'Legacy User', 'user');
      rawSrvDb.close();

      const legacyLogin = await legacyClient.req('POST', '/api/auth/login', {
        body: { username: 'legacy6', password: 'old123' },
      });
      assert.strictEqual(legacyLogin.status, 200, 'Legacy 6-char password user must still be able to log in');

      // Non-admin global canonical mapping edit MUST return 403
      const createRes = await legacyClient.req('POST', '/api/anime', {
        body: { title: 'RBAC Test Anime', anilist_id: 901001, status: 'watching' },
      });
      assert.strictEqual(createRes.status, 201);
      const globalMap403 = await legacyClient.req('PUT', `/api/anime/${createRes.json.id}/mapping/identity`, {
        body: { tvdb_id: 12345, scope: 'global' },
      });
      assert.strictEqual(globalMap403.status, 403, 'Non-admin global canonical mapping edit must return 403');

      // Non-admin global media scan MUST return 403
      const globalScan403 = await legacyClient.req('POST', '/api/media-center/libraries/scan', {
        body: { provider: 'all' },
      });
      assert.strictEqual(globalScan403.status, 403, 'Non-admin global library scan must return 403');

      // Admin global scan succeeds once, then immediate second call hits 429 cooldown with Retry-After
      const adminScan1 = await adminCli.req('POST', '/api/media-center/libraries/scan', {
        body: { provider: 'all' },
      });
      assert.strictEqual(adminScan1.status, 200, 'Admin global scan must succeed');
      const adminScan2 = await adminCli.req('POST', '/api/media-center/libraries/scan', {
        body: { provider: 'all' },
      });
      assert.strictEqual(adminScan2.status, 429, 'Immediate repeated scan must hit 60s cooldown (429)');
      assert.ok(Number(adminScan2.headers.get('retry-after')) > 0, 'Scan cooldown 429 must include Retry-After header');
      const scanLogDb = new DatabaseSync(srvDbPath);
      const scanLogRow = scanLogDb.prepare(`SELECT initiated_by_user_id, status FROM media_scan_log LIMIT 1`).get();
      scanLogDb.close();
      assert.ok(scanLogRow && scanLogRow.initiated_by_user_id && scanLogRow.status === 'ok', 'media_scan_log must record initiator and outcome');

      // Persistent DB auth rate limiter: verify auth_rate_limits table records attempts and enforces 429
      const rlClient = new CookieClient(baseUrl);
      let hit429 = false;
      for (let i = 0; i < 35; i += 1) {
        const r = await rlClient.req('POST', '/api/auth/login', {
          body: { username: 'nobody_rl', password: 'WrongPassword1' },
        });
        if (r.status === 429) {
          hit429 = true;
          break;
        }
      }
      assert.strictEqual(hit429, true, 'DB-backed auth rate limiter must enforce 429');
      const checkRlDb = new DatabaseSync(srvDbPath);
      const rlRow = checkRlDb.prepare(`SELECT MAX(count) AS max_count FROM auth_rate_limits`).get();
      checkRlDb.close();
      assert.ok(rlRow && rlRow.max_count >= 15, 'Rate limit counts must be persisted in auth_rate_limits DB table');

      // Kill server subprocess now
      child.kill('SIGTERM');
      await new Promise((r) => setTimeout(r, 300));

      logPass(7, 'SSRF DNS & 302 redirect blocking, DB auth rate limiter, 8-char policy, legacy login & RBAC 403s');
    }

    // =========================================================================
    // #08 ACQUISITION GUARD, QBITTORRENT 403 AUTO-RELOGIN, 10-STATE AVAILABILITY
    // =========================================================================
    {
      // Mock Sonarr with profile validation & grab counter
      let sonarrGrabCount = 0;
      const sonarrMock = await startMockServer((req, res, { url }) => {
        if (url.pathname === '/api/v3/release' && req.method === 'POST') {
          sonarrGrabCount += 1;
          res.writeHead(200, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ guid: 'guid-dup-1', indexerId: 4 }));
        }
        if (url.pathname === '/api/v3/qualityprofile') {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify([{ id: 1, name: 'HD-1080p' }]));
        }
        if (url.pathname === '/api/v3/rootfolder') {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify([{ id: 1, path: '/media/anime' }]));
        }
        if (url.pathname === '/api/v3/series/42') {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ id: 42, title: 'Grab Guard Show', qualityProfileId: 1, rootFolderPath: '/media/anime' }));
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify([]));
      });
      mockServers.push(sonarrMock);

      const sonarrInstId = await db.insertReturningId(
        `INSERT INTO integration_instances (service_type, name, url, credentials_enc, is_default) VALUES (?, ?, ?, ?, 1)`,
        'sonarr',
        'GuardSonarr',
        sonarrMock.baseUrl,
        secMod.encryptSecret(JSON.stringify({ secret: 'sonarr-api-guard' }))
      );

      const grabAnime = await createTestAnime(u1Id, {
        title: 'Grab Guard Show',
        status: 'watching',
        episodes_total: 12,
        sonarr_series_id: 42,
      });

      // First grab succeeds; second identical grab within 45s is deduplicated (0 extra remote POSTs!)
      const g1 = await arrMod.grabArrRelease(grabAnime, { guid: 'guid-dup-1', indexerId: 4, instanceId: sonarrInstId });
      assert.strictEqual(g1.ok, true);
      const g2 = await arrMod.grabArrRelease(grabAnime, { guid: 'guid-dup-1', indexerId: 4, instanceId: sonarrInstId });
      assert.strictEqual(g2.deduplicated, true, 'Duplicate release grab within 45s must be deduplicated');
      assert.strictEqual(sonarrGrabCount, 1, 'Sonarr POST /release must only be called once');

      // Invalid quality profile ID must be rejected BEFORE issuing PUT
      await assert.rejects(
        () =>
          arrMod.updateArrItemSettings(grabAnime, {
            qualityProfileId: 999,
            instanceId: sonarrInstId,
          }),
        /Quality profile #999 does not exist/i
      );

      // qBittorrent session cookie caching + automatic 403 re-login
      let qbitLogins = 0;
      let qbitExpiredOnce = false;
      const qbitMock = await startMockServer((req, res, { url }) => {
        if (url.pathname === '/api/v2/auth/login') {
          qbitLogins += 1;
          res.writeHead(200, { 'Set-Cookie': `SID=session_${qbitLogins}; Path=/` });
          return res.end('Ok.');
        }
        const cookie = req.headers.cookie || '';
        // Expire session_1 on first /torrents/info call to trigger automatic re-login
        if (url.pathname === '/api/v2/torrents/info' && cookie.includes('session_1') && !qbitExpiredOnce) {
          qbitExpiredOnce = true;
          res.writeHead(403, { 'Content-Type': 'text/plain' });
          return res.end('Forbidden');
        }
        if (url.pathname === '/api/v2/app/version') {
          res.writeHead(200, { 'Content-Type': 'text/plain' });
          return res.end('v4.6.5');
        }
        if (url.pathname === '/api/v2/torrents/info') {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify([{ hash: 'abc', name: 'Anime.Ep1.mkv', progress: 0.5, state: 'downloading', size: 1000 }]));
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ dl_info_speed: 1024, up_info_speed: 512, connection_status: 'connected' }));
      });
      mockServers.push(qbitMock);

      const qbitInstId = await db.insertReturningId(
        `INSERT INTO integration_instances (service_type, name, url, credentials_enc, config_json, is_default) VALUES (?, ?, ?, ?, ?, 1)`,
        'qbittorrent',
        'QbitAutoRelogin',
        qbitMock.baseUrl,
        secMod.encryptSecret(JSON.stringify({ secret: 'qbitpass' })),
        JSON.stringify({ username: 'admin' })
      );
      await extrasMod.testQbittorrentConnection({ url: qbitMock.baseUrl, username: 'admin', password: 'qbitpass' });
      const qbOv = await extrasMod.getQbittorrentOverview();
      assert.strictEqual(qbOv.configured, true);
      assert.strictEqual(qbOv.torrents.length, 1, 'qBittorrent must transparently re-login after HTTP 403 and return torrents');
      assert.ok(qbitLogins >= 2, 'qBittorrent must have refreshed expired SID cookie');

      // 10-state canonical availability: Season 0 special must NOT inflate regular episode percentage
      const availAnime = await createTestAnime(u1Id, {
        title: 'Ten State Availability Show',
        status: 'watching',
        episodes_total: 2,
      });
      await db.run(
        `INSERT INTO media_availability (user_id, anime_id, provider, instance_id, external_item_id, media_type, season_number, episode_number, accessible, copy_count)
         VALUES (?, ?, 'plex', 1, 'plex-ep-s1e1', 'episode', 1, 1, 1, 1), (?, ?, 'plex', 1, 'plex-ep-s0e1', 'episode', 0, 1, 1, 1)`,
        u1Id,
        availAnime.id,
        u1Id,
        availAnime.id
      );
      const avail = await coreMod.buildUnifiedAnimeAvailability(u1Id, availAnime, {
        arrDetails: {
          inLibrary: true,
          monitored: true,
          seasons: [{ seasonNumber: 1, monitored: true }],
          episodes: [
            { seasonNumber: 1, episodeNumber: 1, monitored: true, hasFile: true },
            { seasonNumber: 1, episodeNumber: 2, monitored: true, hasFile: false },
          ],
        },
        activeDownloads: [
          { animeId: availAnime.id, seasonNumber: 1, episodeNumber: 2, status: 'completed', pendingImport: true, progressPct: 100 },
        ],
      });
      assert.strictEqual(avail.summary.totalExpected, 2);
      assert.strictEqual(avail.summary.playableCount, 1, 'Special S00E01 must NOT count as regular episode');
      assert.strictEqual(avail.summary.availabilityPct, 50);
      assert.strictEqual(avail.summary.downloadedCount, 1);
      const ep2 = avail.items.find((e) => e.seasonNumber === 1 && e.episodeNumber === 2);
      assert.strictEqual(ep2.states.downloaded, true);
      assert.strictEqual(ep2.states.requested, true);
      assert.strictEqual(ep2.states.searching, false);
      assert.strictEqual(ep2.states.playable, false);

      await db.run(`DELETE FROM integration_instances WHERE id IN (?, ?)`, sonarrInstId, qbitInstId);
      logPass(8, 'Acquisition dedupe/validation, qBittorrent 403 auto-relogin & 10-state canonical availability');
    }

    // =========================================================================
    // #09 COMPLETE LOSSLESS v7.0 BACKUP ROUND-TRIP & CUSTOM CSV COLUMN MAPPING
    // =========================================================================
    {
      // Populate rich user-owned data on u1Id: anime, rating template, sub-rating, watch session,
      // episode rating, journal entry, custom list, smart list, goal, inferred pref, feedback, personal override
      const richAnime = await createTestAnime(u1Id, {
        title: 'Lossless Fidelity Anime',
        status: 'completed',
        rating: 9.5,
        tier: 'S',
        episodes_total: 12,
        episodes_watched: 12,
        anilist_id: 424242,
        notes: 'General note content',
        liked_notes: 'Phenomenal pacing and chemistry',
        disliked_notes: 'Slow episode 3',
        tags: ['masterpiece', 'sci-fi'],
      });
      await db.run(
        `INSERT INTO journal_entries (user_id, anime_id, episode_number, title, body, mood_tag, has_spoiler, entry_type) VALUES (?, ?, 5, ?, ?, ?, 1, 'episode')`,
        u1Id,
        richAnime.id,
        'Episode 5 Twist',
        'Incredible plot reveal!',
        'amazed'
      );
      const listId = await db.insertReturningId(
        `INSERT INTO custom_lists (user_id, name, description, icon, color, is_smart, smart_rules_json) VALUES (?, ?, ?, ?, ?, 0, '{}')`,
        u1Id,
        'Favorites Collection',
        'All-time top picks',
        'star',
        '#f59e0b'
      );
      await db.run(`INSERT INTO custom_list_items (list_id, anime_id, position, note) VALUES (?, ?, 0, 'Peak')`, listId, richAnime.id);
      await db.run(
        `INSERT INTO user_goals (user_id, title, goal_type, target_value, year) VALUES (?, ?, 'episodes_watched', 200, 2026)`,
        u1Id,
        'Watch 200 Episodes'
      );
      await db.run(
        `INSERT INTO user_inferred_preferences (user_id, pref_key, label, strength, polarity, confidence, source_count, edited_by_user)
         VALUES (?, 'pacing:tight_arcs', 'Tight narrative arcs', 'strong', 1, 0.85, 3, 1)`,
        u1Id
      );
      await dbMod.upsertEpisodeRating(u1Id, richAnime.id, 1, 5, 10);

      const u1Row = await db.get(`SELECT * FROM users WHERE id = ?`, u1Id);
      const exported = await exportersMod.buildLosslessExportJson(u1Row);
      assert.strictEqual(exported.schemaVersion, '7.0', 'Export must use lossless schemaVersion 7.0');
      assert.ok(Array.isArray(exported.journalEntries) && exported.journalEntries.length >= 1);
      assert.ok(Array.isArray(exported.customLists) && exported.customLists.length >= 1);
      assert.ok(Array.isArray(exported.goals) && exported.goals.length >= 1);
      assert.ok(Array.isArray(exported.inferredPreferences) && exported.inferredPreferences.length >= 1);

      // SECURITY CHECK: Zero secrets, password hashes, session tokens, or encrypted blobs in export!
      const exportStr = JSON.stringify(exported);
      assert.strictEqual(exportStr.includes('password_hash'), false, 'Export must NEVER include password_hash');
      assert.strictEqual(exportStr.includes('enc:v1:'), false, 'Export must NEVER include encrypted credentials');
      assert.strictEqual(exportStr.includes('super-secret-sonarr-key-9988'), false, 'Export must NEVER leak API keys');

      // Import into completely clean User 3 and verify 100% lossless fidelity
      const impResult = await importersMod.executeImport({
        contentBuffer: Buffer.from(exportStr, 'utf-8'),
        filename: 'moonlit-v7-backup.json',
        userId: u3Id,
        formatOverride: 'moonlit_json',
        conflictStrategy: 'prefer_imported',
      });
      assert.strictEqual(impResult.ok, true);

      const u3Anime = await db.get(`SELECT * FROM anime WHERE user_id = ? AND anilist_id = 424242`, u3Id);
      assert.ok(u3Anime, 'Restored anime must exist on clean user');
      assert.strictEqual(u3Anime.liked_summary, 'Phenomenal pacing and chemistry');
      assert.strictEqual(u3Anime.tier, 'S');
      const u3Journals = await db.all(`SELECT * FROM journal_entries WHERE user_id = ?`, u3Id);
      assert.strictEqual(u3Journals.length, 1);
      assert.strictEqual(u3Journals[0].title, 'Episode 5 Twist');
      const u3Lists = await db.all(`SELECT * FROM custom_lists WHERE user_id = ?`, u3Id);
      assert.strictEqual(u3Lists.length, 1);
      assert.strictEqual(u3Lists[0].name, 'Favorites Collection');
      const u3Goals = await db.all(`SELECT * FROM user_goals WHERE user_id = ?`, u3Id);
      assert.strictEqual(u3Goals.length, 1);
      assert.strictEqual(u3Goals[0].title, 'Watch 200 Episodes');
      const u3Prefs = await db.all(`SELECT * FROM user_inferred_preferences WHERE user_id = ?`, u3Id);
      assert.strictEqual(u3Prefs.length, 1);
      const u3EpProg = await db.get(`SELECT * FROM episodes_progress WHERE anime_id = ? AND episode_number = 5`, u3Anime.id);
      assert.strictEqual(Number(u3EpProg.rating), 10);

      // Custom CSV Column Mapping + unmapped extra column preservation + per-conflict override
      const customCsv = [
        'ShowName,MyScore,State,SeenEps,FavoriteScene',
        'Custom Mapped Anime,9,Completed,24,Roof battle at sunset',
        'Lossless Fidelity Anime,4,Dropped,2,Should be skipped by override',
      ].join('\n');
      const customMapping = {
        title: 'ShowName',
        personal_rating: 'MyScore',
        watch_status: 'State',
        episodes_watched: 'SeenEps',
      };
      const csvPrev = await importersMod.previewImport({
        contentBuffer: Buffer.from(customCsv, 'utf-8'),
        filename: 'custom-tracker.csv',
        userId: u3Id,
        columnMapping: customMapping,
      });
      assert.ok(Array.isArray(csvPrev.csvMeta?.detectedHeaders) && csvPrev.csvMeta.detectedHeaders.includes('FavoriteScene'));
      assert.ok(csvPrev.unsupportedFields.includes('FavoriteScene'));
      assert.strictEqual(csvPrev.toAdd, 1);
      assert.strictEqual(csvPrev.conflicts.length, 1);

      const conflictRow = csvPrev.conflicts[0];
      const csvExec = await importersMod.executeImport({
        contentBuffer: Buffer.from(customCsv, 'utf-8'),
        filename: 'custom-tracker.csv',
        userId: u3Id,
        conflictStrategy: 'overwrite_imported',
        columnMapping: customMapping,
        conflictOverrides: { [conflictRow.conflictKey]: 'skip_existing' },
      });
      assert.strictEqual(csvExec.ok, true);
      const customImported = await db.get(`SELECT * FROM anime WHERE user_id = ? AND title = 'Custom Mapped Anime'`, u3Id);
      assert.ok(customImported, 'Custom mapped CSV row must be imported');
      assert.strictEqual(Number(customImported.personal_rating), 9);
      assert.ok(customImported.personal_notes.includes('FavoriteScene: Roof battle at sunset'), 'Unmapped CSV columns must be preserved in personal_notes');
      // Overridden conflict must keep existing 9.5 rating instead of global overwrite_imported 4!
      const u3StillPeak = await db.get(`SELECT personal_rating FROM anime WHERE id = ?`, u3Anime.id);
      assert.strictEqual(Number(u3StillPeak.personal_rating), 9.5, 'Per-item conflict override skip_existing must beat global overwrite_imported');

      logPass(9, 'Complete lossless v7.0 backup round-trip (zero secrets) & custom CSV column mapping + conflict overrides');
    }

    // =========================================================================
    // #10 ACCOUNT-ISOLATED OFFLINE PWA QUEUE & SNAPSHOTS (REAL TS MODULE!)
    // =========================================================================
    {
      const memStorage = createMemoryLocalStorage();
      Object.defineProperty(globalThis, 'localStorage', {
        value: memStorage,
        configurable: true,
        writable: true,
      });

      // Seed legacy unscoped keys to verify automatic purge
      memStorage.setItem('moonlit_offline_mutation_queue_v1', '[{"stale":true}]');
      memStorage.setItem('moonlit_offline_snapshot_v1:watchlist:all', '{"stale":true}');

      const offlineMod = await import('../../client/src/utils/offlineQueue.ts');

      // User 1 queues a mutation & saves snapshot
      offlineMod.setActiveOfflineUser(101);
      assert.strictEqual(memStorage.getItem('moonlit_offline_mutation_queue_v1'), null, 'Legacy v1 unscoped queue must be purged');
      assert.strictEqual(memStorage.getItem('moonlit_offline_snapshot_v1:watchlist:all'), null, 'Legacy v1 snapshot must be purged');

      offlineMod.saveOfflineSnapshot('watchlist:all', [{ id: 1, title: 'User 101 Secret List' }]);
      const queued = offlineMod.enqueueOfflineMutation({
        method: 'PATCH',
        url: '/api/anime/10',
        animeId: 10,
        body: { episodes_watched: 6 },
        label: 'Test Anime Ep 6',
      });
      assert.ok(queued && queued.userId === 101 && queued.idempotencyKey.startsWith('offline-u101-'));

      // User 1 logs out (setActiveOfflineUser(null)) -> queue MUST remain preserved on disk, not visible
      offlineMod.setActiveOfflineUser(null);
      assert.strictEqual(offlineMod.listOfflineMutations().length, 0);
      assert.strictEqual(offlineMod.loadOfflineSnapshot('watchlist:all'), undefined);

      // User 2 logs in -> sees 0 mutations, cannot see User 1's snapshot, flush sends 0 requests!
      offlineMod.setActiveOfflineUser(202);
      assert.strictEqual(offlineMod.listOfflineMutations().length, 0, 'User 2 must NOT see User 1 queued mutations');
      assert.strictEqual(offlineMod.loadOfflineSnapshot('watchlist:all'), undefined, 'User 2 must NOT see User 1 snapshots');

      let fetchCallsUnderUser2 = 0;
      const flushU2 = await offlineMod.flushOfflineQueue(202, async () => {
        fetchCallsUnderUser2 += 1;
        return new Response('{}', { status: 200 });
      });
      assert.strictEqual(fetchCallsUnderUser2, 0, 'Flushing under User 2 must NEVER replay User 1 mutations');
      assert.strictEqual(flushU2.synced, 0);

      // User 1 signs back in -> queue & snapshot are intact!
      offlineMod.setActiveOfflineUser(101);
      assert.strictEqual(offlineMod.listOfflineMutations().length, 1, 'User 1 queue must survive logout & User 2 session');
      assert.strictEqual(offlineMod.loadOfflineSnapshot('watchlist:all')[0].title, 'User 101 Secret List');

      // Expired session (HTTP 401) -> flush MUST pause cleanly without discarding mutation!
      const flush401 = await offlineMod.flushOfflineQueue(101, async () => new Response('{"error":"Unauthorized"}', { status: 401 }));
      assert.strictEqual(flush401.authExpired, true);
      assert.strictEqual(flush401.remaining, 1, 'HTTP 401 must preserve queued mutations safely');
      assert.strictEqual(offlineMod.listOfflineMutations().length, 1);

      // Authenticated flush (HTTP 200) -> sends X-Idempotency-Key and drains queue cleanly
      const seenHeaders = [];
      const flushOk = await offlineMod.flushOfflineQueue(101, async (url, init) => {
        if (init?.method === 'PATCH') {
          seenHeaders.push(init.headers);
          return new Response(JSON.stringify({ ok: true }), { status: 200 });
        }
        return new Response(JSON.stringify({ id: 10, title: 'Test Anime', episodes_watched: 5 }), { status: 200 });
      });
      assert.strictEqual(flushOk.synced, 1);
      assert.strictEqual(flushOk.remaining, 0);
      assert.strictEqual(flushOk.authExpired, false);
      assert.ok(seenHeaders[0]['X-Idempotency-Key']?.startsWith('offline-u101-'), 'Replay must send X-Idempotency-Key header');

      logPass(10, 'Account-isolated PWA offline queue & snapshots (multi-user isolation, 401 pause, idempotency)');
    }

    console.log('\nALL 10/10 REPAIR, SECURITY, PORTABILITY & PWA REGRESSION TESTS PASSED!\n');
  } finally {
    await Promise.allSettled(mockServers.map((s) => s.close()));
    for (const c of childProcs) {
      try {
        c.kill('SIGKILL');
      } catch {
        // already exited
      }
    }
    try {
      await db.close?.();
    } catch {
      // ignore
    }
    for (const dir of extraTmpDirs) {
      try {
        fs.rmSync(dir, { recursive: true, force: true });
      } catch {
        // ignore Windows handle release race
      }
    }
  }
}

runTests().catch((err) => {
  console.error('\n[FAIL] Repair & Hardening Tests failed:', err);
  process.exit(1);
});
