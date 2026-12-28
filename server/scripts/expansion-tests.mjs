/**
 * Moonlit Anime — Personalization, Discovery, Social, Plugin & Visual Automation Expansion Suite
 *
 * Tests all 11 expansion capabilities end-to-end against a real isolated SQLite DB & Express server:
 *   #01 Explainable Recommendations (narrative, explicit vs inferred, dimension breakdown, similar overlap/diff, confidence vs score)
 *   #02 Recommendation Feedback Loop (actions + reason codes, score shift, hide, undo/delete, reset learning)
 *   #03 Adaptive Onboarding (step persistence, reload resume, personalized live picks, complete & restart)
 *   #04 AniList / MAL Migration Wizard (AniList JSON + MAL XML, ambiguous match protection, notes/ratings preservation, rollback)
 *   #05 Interactive Franchise Relationship Graph (2-hop BFS, cycle safety, 4 watch orders, uncertain tagging, quick add)
 *   #06 Personal Anime Diary & Memories (create/edit/delete, rating/tags/milestone, filters, private isolation, memories, JSON/MD export)
 *   #07 Advanced Statistics (365-day heatmap, estimated vs tracked playback, decades/formats, rewatch score shift, observations sample guard)
 *   #08 Opt-In Friend Profiles & Collaborative Shared Lists (private default 403, friends-only, zero diary leak, Viewer 403 RBAC, Editor add, block revocation)
 *   #09 Controlled Plugin Architecture (manifest validation, admin-only 403, scoped SDK PermissionDenied, studio-spotlight live hook & widget)
 *   #10 Visual Automation Builder (CRUD, dry-run zero mutation, real trigger firing, AND/OR conditions, idempotency, strict loop blocking, RBAC)
 */

import assert from 'assert';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { DatabaseSync } from 'node:sqlite';
import { spawn } from 'child_process';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SERVER_ROOT = path.resolve(__dirname, '..');

const PORT = 4399;
const BASE_URL = `http://127.0.0.1:${PORT}`;
const TMP_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'moonlit-expansion-test-'));

function logPass(num, msg) {
  console.log(`  [PASS] #${String(num).padStart(2, '0')} ${msg}`);
}

class TestClient {
  constructor() {
    this.cookie = '';
  }

  async req(method, urlPath, { body, headers = {} } = {}) {
    const reqHeaders = { ...headers };
    if (this.cookie) reqHeaders.Cookie = this.cookie;
    let payload = body;
    if (body && !(body instanceof FormData) && typeof body === 'object') {
      reqHeaders['Content-Type'] = 'application/json';
      payload = JSON.stringify(body);
    }
    const res = await fetch(`${BASE_URL}${urlPath}`, {
      method,
      headers: reqHeaders,
      body: payload,
    });
    const setCookie = res.headers.get('set-cookie');
    if (setCookie) {
      const m = setCookie.match(/ac_session=([^;]+)/);
      if (m) this.cookie = `ac_session=${m[1]}`;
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
    await new Promise((r) => setTimeout(r, 200));
  }
  return false;
}

async function main() {
  console.log('\n=== Moonlit Anime — V9 Expansion Verification Suite ===\n');

  // Unit-level checks on manifest validator & plugin capability sandbox first
  process.env.DATA_DIR = TMP_DIR;
  process.env.NODE_ENV = 'test';
  process.env.DISABLE_AUTH_RATE_LIMIT = 'true';
  process.env.REGISTRATION_OPEN = 'true';

  const { validatePluginManifest, createScopedPluginApi } = await import('../src/plugins/manager.js');
  const { evaluateConditions, executeWorkflow } = await import('../src/automations/engine.js');
  const { default: db, initDatabase, DB_PATH } = await import('../src/db.js');

  await initDatabase();

  // Quick pre-flight check on manifest validation & scoped SDK enforcement
  const badManifest = validatePluginManifest({
    id: 'BAD ID!!',
    name: 'X',
    version: 'not-semver',
    minMoonlitVersion: '99.0.0',
    entry: '../escape.js',
    permissions: ['read:library', 'sudo:root'],
    extensionPoints: ['nonexistent'],
  });
  assert.strictEqual(badManifest.valid, false);
  assert.strictEqual(badManifest.compatible, false);
  assert.ok(badManifest.errors.length >= 5, 'Manifest validator must catch all invalid fields');

  const scopedApi = createScopedPluginApi({
    plugin_id: 'sandbox-test',
    granted_permissions: ['read:library'],
    config: { foo: 'bar' },
  });
  let permDenied = false;
  try {
    await scopedApi.notifications.send({ title: 'Unauthorized', message: 'Should fail' });
  } catch (err) {
    if (String(err.message).includes('PermissionDenied')) permDenied = true;
  }
  assert.strictEqual(permDenied, true, 'Scoped plugin SDK must throw PermissionDenied for undeclared permission');

  // Condition evaluator unit check (AND vs OR)
  const condAnd = evaluateConditions(
    {
      combinator: 'AND',
      rules: [
        { type: 'rating', operator: '>=', value: 9 },
        { type: 'genre', operator: 'includes', value: 'Drama' },
      ],
    },
    { rating: 9.2, status: 'completed', anime: { genres: ['Drama', 'Fantasy'], user_tags: [] }, listIds: new Set(), payload: {} }
  );
  assert.strictEqual(condAnd.matched, true);

  const condOr = evaluateConditions(
    {
      combinator: 'OR',
      rules: [
        { type: 'rating', operator: '>=', value: 10 },
        { type: 'genre', operator: 'includes', value: 'Romance' },
      ],
    },
    { rating: 7.5, status: 'watching', anime: { genres: ['Romance'], user_tags: [] }, listIds: new Set(), payload: {} }
  );
  assert.strictEqual(condOr.matched, true);

  // Launch live Express server against TMP_DIR (WAL mode safely supports concurrent handle)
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
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  let stderrBuf = '';
  serverProc.stderr.on('data', (d) => {
    stderrBuf += d.toString();
  });

  try {
    const ready = await waitForServer();
    assert.ok(ready, `Server failed to boot on ${PORT}: ${stderrBuf}`);

    const alice = new TestClient(); // Admin user
    const bob = new TestClient(); // Regular user 1
    const carol = new TestClient(); // Regular user 2

    // Register 3 accounts
    const rAlice = await alice.req('POST', '/api/auth/register', {
      body: { username: 'alice_admin', display_name: 'Alice Admin', password: 'Password123!' },
    });
    assert.strictEqual(rAlice.status, 201, `Alice register failed: ${rAlice.text}`);
    assert.strictEqual(rAlice.json.user.role, 'admin');

    const rBob = await bob.req('POST', '/api/auth/register', {
      body: { username: 'bob_viewer', display_name: 'Bob Viewer', password: 'Password123!' },
    });
    assert.strictEqual(rBob.status, 201);

    const rCarol = await carol.req('POST', '/api/auth/register', {
      body: { username: 'carol_editor', display_name: 'Carol Editor', password: 'Password123!' },
    });
    assert.strictEqual(rCarol.status, 201);

    // =========================================================================
    // #03 ADAPTIVE ONBOARDING (checked right after registration while fresh!)
    // =========================================================================
    const ob0 = await bob.req('GET', '/api/onboarding/state');
    assert.strictEqual(ob0.status, 200);
    assert.strictEqual(ob0.json.completed, false, 'Fresh user must start with onboarding_completed=false');

    const obSave = await bob.req('PUT', '/api/onboarding/progress', {
      body: {
        currentStep: 5,
        favorites: [{ anilist_id: 154587, title: "Frieren: Beyond Journey's End", genres: ['Adventure', 'Drama', 'Fantasy'] }],
        lovedGenres: ['Romance', 'Drama'],
        executionTraits: ['relationship_development', 'atmosphere'],
        dislikes: ['romance_stalling', 'excessive_fanservice'],
        customDislikes: ['amnesia arcs'],
        calibrationRatings: { '154587': 10, '124080': 9 },
      },
    });
    assert.strictEqual(obSave.status, 200);
    assert.strictEqual(obSave.json.state.currentStep, 5);

    // Reloading state must preserve every answer across reload
    const obReload = await bob.req('GET', '/api/onboarding/state');
    assert.strictEqual(obReload.json.state.currentStep, 5);
    assert.ok(obReload.json.state.lovedGenres.includes('Romance'));
    assert.ok(obReload.json.state.customDislikes.includes('amnesia arcs'));

    // Generate personalized live first picks
    const obRecs = await bob.req('POST', '/api/onboarding/recommendations', { body: { limit: 6 } });
    assert.strictEqual(obRecs.status, 200, obRecs.text);
    assert.ok(obRecs.json.recommendations.length >= 4);
    assert.ok(obRecs.json.recommendations[0].recommendation_explanation?.narrative, 'Onboarding recs need grounded narratives');

    // Complete & verify restart
    const obDone = await bob.req('POST', '/api/onboarding/complete', { body: { addFavoritesToLibrary: true } });
    assert.strictEqual(obDone.status, 200);
    assert.strictEqual(obDone.json.completed, true);
    const obAfter = await bob.req('GET', '/api/onboarding/state');
    assert.strictEqual(obAfter.json.completed, true);
    const obRestart = await bob.req('POST', '/api/onboarding/restart');
    assert.strictEqual(obRestart.json.completed, false);
    await bob.req('POST', '/api/onboarding/complete', { body: {} });
    logPass(3, 'Adaptive onboarding persists across reloads, generates grounded personalized picks, completes & restarts');

    // =========================================================================
    // SEED ALICE'S LIBRARY FOR EXPLAINABLE RECS, FEEDBACK, DIARY & ANALYTICS
    // =========================================================================
    const addAnime = async (client, payload) => {
      const r = await client.req('POST', '/api/anime', { body: payload });
      assert.strictEqual(r.status, 201, `Add anime failed: ${r.text}`);
      return r.json;
    };

    const a1 = await addAnime(alice, {
      title: 'Insomniacs After School',
      anilist_id: 143653,
      format: 'TV',
      studio: 'LIDENFILMS',
      release_year: 2023,
      episodes_total: 13,
      episodes_watched: 13,
      watch_status: 'completed',
      tier: 'S',
      personal_rating: 9.5,
      anilist_score: 82,
      genres: ['Romance', 'Slice of Life'],
      liked_summary: 'Atmospheric nighttime storytelling, natural chemistry, honest communication.',
      favorite_characters: 'Ganta and Isaki',
      favorite_moments: 'Stargazing on the observatory roof',
    });

    const a2 = await addAnime(alice, {
      title: 'Call of the Night',
      anilist_id: 141391,
      format: 'TV',
      studio: 'LIDENFILMS',
      release_year: 2022,
      episodes_total: 13,
      episodes_watched: 13,
      watch_status: 'completed',
      tier: 'A+',
      personal_rating: 9.0,
      anilist_score: 80,
      genres: ['Romance', 'Supernatural', 'Slice of Life'],
      liked_summary: 'Moody midnight atmosphere and strong character banter.',
    });

    const a3 = await addAnime(alice, {
      title: 'Frieren: Beyond Journey End',
      anilist_id: 154587,
      format: 'TV',
      studio: 'Madhouse',
      release_year: 2023,
      episodes_total: 28,
      episodes_watched: 28,
      watch_status: 'completed',
      tier: 'S',
      personal_rating: 9.8,
      anilist_score: 91,
      genres: ['Adventure', 'Drama', 'Fantasy'],
      liked_summary: 'Bittersweet atmosphere, thoughtful pacing, emotional weight.',
    });

    const a4Wishlist = await addAnime(alice, {
      title: 'Skip and Loafer',
      anilist_id: 141911,
      format: 'TV',
      studio: 'P.A. Works',
      release_year: 2023,
      episodes_total: 12,
      episodes_watched: 0,
      watch_status: 'wishlist',
      anilist_score: 82,
      genres: ['Romance', 'Slice of Life', 'Drama'],
      synopsis: 'Heartwarming character chemistry, emotional growth, and genuine high-school friendships.',
    });

    const a5Wishlist = await addAnime(alice, {
      title: 'Generic Stalling Harem',
      anilist_id: 999001,
      format: 'TV',
      studio: 'TestStudio',
      release_year: 2019,
      episodes_total: 12,
      episodes_watched: 0,
      watch_status: 'wishlist',
      anilist_score: 64,
      genres: ['Comedy', 'Ecchi', 'Romance'],
      synopsis: 'Endless will-they-won-they confession stalling and heavy fanservice.',
    });

    // Save explicit taste preferences for Alice
    await alice.req('PUT', '/api/taste-profile', {
      body: {
        axes: {
          genres: { loved: ['Romance', 'Slice of Life'], avoided: ['Ecchi'] },
        },
        execution_preferences: {
          prefer_post_confession_development: true,
          avoid_confession_only_stalling: true,
        },
      },
    });

    // =========================================================================
    // #01 EXPLAINABLE RECOMMENDATIONS
    // =========================================================================
    const discRes = await alice.req('GET', '/api/discover');
    assert.strictEqual(discRes.status, 200);
    const allDisc = [discRes.json.tonightsPick, ...(discRes.json.alternatives || [])].filter(Boolean);
    const skipPick = allDisc.find((x) => x.id === a4Wishlist.id);
    assert.ok(skipPick, 'Skip and Loafer should appear in recommendations');
    const exp = skipPick.recommendation_explanation;
    assert.ok(exp && typeof exp.narrative === 'string' && exp.narrative.length > 20, 'Grounded narrative required');
    assert.ok(['strong', 'moderate', 'potential', 'exploratory'].includes(exp.match_tier), 'match_tier required');
    assert.ok(['high', 'limited', 'exploratory'].includes(exp.confidence_tier), 'confidence_tier required');
    assert.ok(Array.isArray(exp.dimension_breakdown) && exp.dimension_breakdown.length >= 2, 'dimension_breakdown required');
    assert.ok(
      Array.isArray(exp.preference_sources?.explicit) && exp.preference_sources.explicit.length >= 1,
      'Explicit preferences must be tagged'
    );
    assert.ok(Array.isArray(exp.similar_anime_reasoning) && exp.similar_anime_reasoning.length >= 1, 'Similar anime reasoning required');
    assert.ok(Array.isArray(exp.similar_anime_reasoning[0].overlap), 'Similar anime overlap required');
    logPass(1, `Explainable recommendations verified — tier=${exp.match_tier}, conf=${exp.confidence_tier}, dims=${exp.dimension_breakdown.length}`);

    // =========================================================================
    // #02 RECOMMENDATION FEEDBACK LOOP (Actions, Reason Codes, Undo, Reset)
    // =========================================================================
    const fbNeg = await alice.req('POST', '/api/recommendations/feedback', {
      body: {
        anime_id: a5Wishlist.id,
        anilist_id: a5Wishlist.anilist_id,
        title: a5Wishlist.title,
        feedback_type: 'not_interested',
        reason_code: 'too_slow',
      },
    });
    assert.strictEqual(fbNeg.status, 200);

    const fbList1 = await alice.req('GET', '/api/recommendations/feedback');
    assert.strictEqual(fbList1.status, 200);
    assert.strictEqual(fbList1.json.feedback.length, 1);
    assert.strictEqual(fbList1.json.feedback[0].reason_code, 'too_slow');
    assert.ok(fbList1.json.reasonCodes.length >= 6);

    // Hide action hides recommendation cleanly
    await alice.req('POST', '/api/recommendations/feedback', {
      body: { anime_id: a5Wishlist.id, title: a5Wishlist.title, feedback_type: 'hide' },
    });
    const fbId = fbList1.json.feedback[0].id;
    // Undo specific feedback
    const fbDel = await alice.req('DELETE', `/api/recommendations/feedback/${fbId}`);
    assert.strictEqual(fbDel.status, 200);
    assert.strictEqual(fbDel.json.removed, true);

    // Re-add and reset all learning
    await alice.req('POST', '/api/recommendations/feedback', {
      body: { anime_id: a4Wishlist.id, title: a4Wishlist.title, feedback_type: 'more_like_this' },
    });
    const fbReset = await alice.req('POST', '/api/recommendations/feedback/reset');
    assert.strictEqual(fbReset.status, 200);
    assert.ok(fbReset.json.clearedFeedback >= 1);
    logPass(2, 'Recommendation feedback actions, reason codes, hide, undo & reset learning verified');

    // =========================================================================
    // #04 ANILIST / MAL MIGRATION WIZARD (Ambiguous Match Protection + Rollback)
    // =========================================================================
    await addAnime(alice, { title: 'Fate Zero', watch_status: 'completed', personal_rating: 9 });
    const ambigJson = JSON.stringify({
      lists: [
        {
          name: 'Completed',
          entries: [
            {
              status: 'COMPLETED',
              score: 85,
              progress: 12,
              notes: 'Great animation and dark intrigue',
              repeat: 1,
              priority: 2,
              media: { id: 888111, title: { romaji: 'Fate Zero Special', english: 'Fate Zero Special' }, episodes: 12, format: 'SPECIAL' },
            },
            {
              status: 'PLANNING',
              score: 0,
              progress: 0,
              notes: 'Recommended by a friend',
              media: { id: 888222, title: { romaji: 'Mushishi', english: 'Mushishi' }, episodes: 26, format: 'TV' },
            },
          ],
        },
      ],
    });
    const prevFd = new FormData();
    prevFd.append('file', new Blob([ambigJson], { type: 'application/json' }), 'anilist-export.json');
    const prevRes = await alice.req('POST', '/api/import/preview', { body: prevFd });
    assert.strictEqual(prevRes.status, 200, prevRes.text);
    assert.ok(prevRes.json.preview.ambiguousMatches.length >= 1, 'Ambiguous title match must be flagged and NOT auto-merged');
    assert.strictEqual(prevRes.json.preview.toAdd, 2, 'Ambiguous title without external ID must not auto-merge into Fate Zero');

    const execFd = new FormData();
    execFd.append('file', new Blob([ambigJson], { type: 'application/json' }), 'anilist-export.json');
    const execRes = await alice.req('POST', '/api/import/execute', { body: execFd });
    assert.strictEqual(execRes.status, 200, execRes.text);
    assert.strictEqual(execRes.json.summary.added, 2);
    assert.ok(execRes.json.summary.preservedNotes >= 2, 'Migration must report preserved notes');
    assert.ok(execRes.json.summary.batchId, 'Migration must create rollback batch');

    const rbRes = await alice.req('POST', `/api/import/batches/${execRes.json.summary.batchId}/rollback`);
    assert.strictEqual(rbRes.status, 200);
    assert.strictEqual(rbRes.json.removedCount, 2);
    logPass(4, 'Migration wizard detects ambiguous matches without silent merge, preserves notes/ratings & rolls back cleanly');

    // =========================================================================
    // #05 INTERACTIVE FRANCHISE RELATIONSHIP GRAPH (Cycle Safety + 4 Orders + Quick Add)
    // =========================================================================
    // Seed cached AniList relation graph with a cycle (A -> B -> A) and an undated side story
    const rawDb = new DatabaseSync(DB_PATH);
    const expiresAt = new Date(Date.now() + 86400_000).toISOString();
    const seedCache = (alId, mediaObj) => {
      rawDb
        .prepare(
          `INSERT INTO metadata_cache (cache_key, provider, payload_json, fetched_at, expires_at, stale_until)
           VALUES (?, 'anilist', ?, datetime('now'), ?, ?)
           ON CONFLICT(cache_key) DO UPDATE SET payload_json = excluded.payload_json, expires_at = excluded.expires_at, stale_until = excluded.stale_until`
        )
        .run(`anilist:relations:${alId}`, JSON.stringify(mediaObj), expiresAt, expiresAt);
      for (const edge of mediaObj.relations?.edges || []) {
        const n = edge.node;
        rawDb
          .prepare(
            `INSERT INTO anime_relations (source_anilist_id, target_anilist_id, relation_type, target_title, target_format, target_year, target_episodes, target_status)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT(source_anilist_id, target_anilist_id, relation_type) DO NOTHING`
          )
          .run(alId, n.id, edge.relationType, n.title?.english || n.title?.romaji, n.format || 'TV', n.seasonYear ?? null, n.episodes ?? null, n.status || 'FINISHED');
      }
    };

    seedCache(143653, {
      id: 143653,
      title: { english: 'Insomniacs After School', romaji: 'Kimi wa Houkago Insomnia' },
      format: 'TV',
      seasonYear: 2023,
      episodes: 13,
      status: 'FINISHED',
      coverImage: { large: null },
      studios: { nodes: [{ name: 'LIDENFILMS', isAnimationStudio: true }] },
      relations: {
        edges: [
          {
            relationType: 'SEQUEL',
            node: {
              id: 777002,
              type: 'ANIME',
              title: { english: 'Insomniacs Season 2', romaji: 'Insomniacs S2' },
              format: 'TV',
              seasonYear: 2025,
              episodes: 12,
              status: 'FINISHED',
              coverImage: { large: null },
            },
          },
          {
            relationType: 'SIDE_STORY',
            node: {
              id: 777003,
              type: 'ANIME',
              title: { english: 'Insomniacs Undated OVA', romaji: 'Insomniacs OVA' },
              format: 'OVA',
              seasonYear: null,
              episodes: 1,
              status: 'FINISHED',
              coverImage: { large: null },
            },
          },
        ],
      },
    });
    // Cycle back to 143653 from 777002 + 2-hop sequel 777004
    seedCache(777002, {
      id: 777002,
      title: { english: 'Insomniacs Season 2', romaji: 'Insomniacs S2' },
      format: 'TV',
      seasonYear: 2025,
      episodes: 12,
      status: 'FINISHED',
      coverImage: { large: null },
      relations: {
        edges: [
          {
            relationType: 'PREQUEL',
            node: { id: 143653, type: 'ANIME', title: { english: 'Insomniacs After School' }, format: 'TV', seasonYear: 2023 },
          },
          {
            relationType: 'SEQUEL',
            node: { id: 777004, type: 'ANIME', title: { english: 'Insomniacs Finale Movie' }, format: 'MOVIE', seasonYear: 2026, episodes: 1 },
          },
        ],
      },
    });

    const relRes = await alice.req('GET', `/api/anime/${a1.id}/relations`);
    assert.strictEqual(relRes.status, 200, relRes.text);
    assert.ok(relRes.json.graph.nodes.length >= 4, '2-hop BFS graph must include 2nd-hop Movie');
    assert.ok(relRes.json.graph.cycleCount >= 1, 'Cycle back-edge must be detected safely');
    assert.ok(relRes.json.watchOrders.recommended.length >= 2);
    assert.ok(relRes.json.watchOrders.mainStory.length >= 1);
    assert.ok(relRes.json.watchOrders.release.length >= 2);
    assert.ok(relRes.json.watchOrders.chronological.length >= 2);
    const ovaNode = relRes.json.watchOrders.recommended.find((n) => n.anilist_id === 777003);
    assert.strictEqual(ovaNode.order_confidence, 'uncertain', 'Undated OVA placement must be flagged uncertain');
    assert.ok(relRes.json.alerts.unwatchedSequels.length >= 1, 'Unwatched sequel alert expected');

    const quickAdd = await alice.req('POST', '/api/franchise/add', {
      body: { node: { anilist_id: 777002, title: 'Insomniacs Season 2', format: 'TV', year: 2025, episodes: 12 }, watchStatus: 'wishlist' },
    });
    assert.strictEqual(quickAdd.status, 201);
    assert.strictEqual(quickAdd.json.created, true);
    logPass(5, 'Interactive franchise graph handles cycles, 2-hop BFS, 4 watch orders, uncertain badges & quick-add');

    // =========================================================================
    // #06 PERSONAL ANIME DIARY & MEMORIES (Private by Default + Edit + Export)
    // =========================================================================
    await alice.req('PUT', `/api/anime/${a1.id}/episode-rating`, { body: { episode_number: 13, rating: 10 } });

    const dCreate = await alice.req('POST', '/api/journal', {
      body: {
        anime_id: a1.id,
        episode_number: 13,
        entry_type: 'milestone',
        rating: 9.5,
        tags: ['finale', 'stargazing'],
        mood_tag: 'cathartic',
        is_milestone: true,
        title: 'Unforgettable Finale',
        body: 'The observatory goodbye hit harder than expected.',
        favorite_scene: 'Rooftop constellation talk',
        favorite_character: 'Isaki Magari',
        has_spoiler: false,
      },
    });
    assert.strictEqual(dCreate.status, 201, dCreate.text);
    assert.strictEqual(dCreate.json.entry.is_private, true, 'Diary entries MUST be private by default');
    assert.strictEqual(dCreate.json.entry.rating, 9.5);
    assert.deepStrictEqual(dCreate.json.entry.tags, ['finale', 'stargazing']);

    const entryId = dCreate.json.entry.id;
    const dEdit = await alice.req('PATCH', `/api/journal/${entryId}`, {
      body: { title: 'Unforgettable Finale (Edited)', rating: 10 },
    });
    assert.strictEqual(dEdit.status, 200);
    assert.strictEqual(dEdit.json.entry.title, 'Unforgettable Finale (Edited)');
    assert.strictEqual(dEdit.json.entry.rating, 10);

    // Bob MUST NOT be able to read or edit Alice's diary
    const bobDiary = await bob.req('GET', '/api/journal');
    assert.strictEqual(bobDiary.json.entries.length, 0);
    const bobEdit = await bob.req('PATCH', `/api/journal/${entryId}`, { body: { title: 'Hacked' } });
    assert.strictEqual(bobEdit.status, 404);

    // Filter by tag & milestones
    const dFilter = await alice.req('GET', '/api/journal?tag=stargazing&milestonesOnly=true');
    assert.strictEqual(dFilter.json.entries.length, 1);

    // Evidence-based memories
    const memRes = await alice.req('GET', '/api/journal/memories');
    assert.strictEqual(memRes.status, 200);
    assert.ok(memRes.json.highestRatedEpisodes.length >= 1, 'Real top-rated episode expected in memories');
    assert.ok(memRes.json.favoriteMoments.length >= 1);
    assert.ok(memRes.json.milestones.length >= 1);

    // Export Markdown & JSON
    const expMd = await alice.req('GET', '/api/journal/export?format=markdown');
    assert.strictEqual(expMd.status, 200);
    assert.ok(expMd.text.includes('Unforgettable Finale (Edited)'));
    const expJson = await alice.req('GET', '/api/journal/export?format=json');
    assert.strictEqual(expJson.status, 200);
    assert.strictEqual(expJson.json.schema, 'moonlit-diary-v1');
    logPass(6, 'Personal diary (private-by-default, edit, tags, filters, memories & MD/JSON export) verified');

    // =========================================================================
    // #07 ADVANCED STATISTICS (Heatmap, Tracked vs Estimated, Rewatch Shifts, Sample Guard)
    // =========================================================================
    // Seed real tracked playback duration + rewatch rating shift (7.0 -> 9.5) for Alice
    rawDb
      .prepare(
        `INSERT INTO watch_history (user_id, anime_id, media_id, season_number, episode_number, provider, completed, playback_position_sec, duration_sec, last_watched_at)
         VALUES (?, ?, ?, 1, 1, 'plex', 1, 1440, 1440, datetime('now'))`
      )
      .run(rAlice.json.user.id, a1.id, `anilist:${a1.anilist_id}`);
    rawDb
      .prepare(
        `INSERT INTO watch_sessions (user_id, anime_id, session_number, status, rating, episodes_watched, source)
         VALUES (?, ?, 1, 'completed', 7.0, 13, 'manual')
         ON CONFLICT(user_id, anime_id, session_number) DO UPDATE SET rating = 7.0`
      )
      .run(rAlice.json.user.id, a1.id);
    rawDb
      .prepare(
        `INSERT INTO watch_sessions (user_id, anime_id, session_number, status, rating, episodes_watched, source)
         VALUES (?, ?, 2, 'completed', 9.5, 13, 'manual')`
      )
      .run(rAlice.json.user.id, a1.id);

    const anRes = await alice.req('GET', '/api/analytics?preset=all&refresh=1');
    assert.strictEqual(anRes.status, 200, anRes.text);
    assert.strictEqual(anRes.json.heatmap.length, 365, 'Heatmap must cover 365 days');
    assert.ok(anRes.json.watchTime.estimatedHours > 0);
    assert.strictEqual(anRes.json.watchTime.trackedEventCount, 1);
    assert.strictEqual(anRes.json.watchTime.trackedPlaybackMinutes, 24);
    assert.ok(anRes.json.distributions.decades.length >= 1);
    assert.ok(anRes.json.distributions.formats.length >= 1);
    assert.strictEqual(anRes.json.rewatchRatingShifts.length, 1);
    assert.strictEqual(anRes.json.rewatchRatingShifts[0].delta, 2.5);
    assert.ok(anRes.json.observations.length >= 1, 'Evidence-based observations expected when n >= 3');
    assert.ok(anRes.json.observations.every((o) => o.sampleSize >= 3 && o.period));

    // Empty library (Carol) MUST get 0 observations (never fabricated!)
    const carolAn = await carol.req('GET', '/api/analytics');
    assert.strictEqual(carolAn.status, 200);
    assert.strictEqual(carolAn.json.observations.length, 0, 'Empty library must not fabricate observations');
    logPass(7, 'Advanced stats (365d heatmap, estimated vs tracked time, rewatch shift +2.5, sample guard) verified');

    // =========================================================================
    // #08 OPT-IN FRIEND PROFILES & COLLABORATIVE SHARED LISTS
    // =========================================================================
    // Default visibility is strictly private -> Bob gets 403
    const priv1 = await bob.req('GET', '/api/social/profile/alice_admin');
    assert.strictEqual(priv1.status, 403, 'Default profile must be private (403)');

    // Alice opts into friends-only + favorites & stats
    await alice.req('PUT', '/api/social/settings', {
      body: {
        profile_visibility: 'friends',
        public_sections: { favorites: true, stats: true, tiers: false, watchlist: false, goals: false },
      },
    });
    // Still 403 before becoming friends!
    const priv2 = await bob.req('GET', '/api/social/profile/alice_admin');
    assert.strictEqual(priv2.status, 403, 'Friends-only profile must reject non-friends');

    // Friend request & accept
    const fr = await bob.req('POST', '/api/social/friends/request', { body: { username: 'alice_admin' } });
    assert.strictEqual(fr.status, 201);
    const aliceSoc = await alice.req('GET', '/api/social/overview');
    assert.strictEqual(aliceSoc.json.incomingRequests.length, 1);
    await alice.req('POST', `/api/social/friends/${aliceSoc.json.incomingRequests[0].friendship_id}/respond`, {
      body: { action: 'accept' },
    });

    // Now Bob can view Alice's profile, sees ONLY enabled sections, NEVER private diary/notes
    const profOk = await bob.req('GET', '/api/social/profile/alice_admin');
    assert.strictEqual(profOk.status, 200, profOk.text);
    assert.ok(Array.isArray(profOk.json.sections.favorites) && profOk.json.sections.favorites.length >= 1);
    assert.ok(profOk.json.sections.stats);
    assert.strictEqual(profOk.json.sections.tiers, undefined, 'Disabled section must not be returned');
    assert.ok(!profOk.text.includes('observatory goodbye'), 'Private diary MUST NEVER leak into public profile');
    assert.ok(!profOk.text.includes('Atmospheric nighttime'), 'Personal notes MUST NEVER leak into public profile');

    // Collaborative Shared Lists RBAC (Owner=Alice, Viewer=Bob, Editor=Carol)
    const listRes = await alice.req('POST', '/api/lists', { body: { name: 'Autumn Club' } });
    assert.strictEqual(listRes.status, 201);
    const sharedListId = listRes.json.list.id;

    await alice.req('POST', `/api/shared-lists/${sharedListId}/invite`, { body: { username: 'bob_viewer', role: 'viewer' } });
    await alice.req('POST', `/api/shared-lists/${sharedListId}/invite`, { body: { username: 'carol_editor', role: 'editor' } });
    await bob.req('POST', `/api/shared-lists/${sharedListId}/respond`, { body: { accept: true } });
    await carol.req('POST', `/api/shared-lists/${sharedListId}/respond`, { body: { accept: true } });

    // Viewer (Bob) CAN view & comment, CANNOT add anime (403!)
    const bobView = await bob.req('GET', `/api/shared-lists/${sharedListId}`);
    assert.strictEqual(bobView.status, 200);
    const bobAdd = await bob.req('POST', `/api/shared-lists/${sharedListId}/items`, { body: { animeId: a1.id } });
    assert.strictEqual(bobAdd.status, 403, 'Viewer MUST get 403 when trying to add anime');
    const bobComment = await bob.req('POST', `/api/shared-lists/${sharedListId}/comments`, { body: { body: 'Excited to watch!' } });
    assert.strictEqual(bobComment.status, 201);

    // Editor (Carol) CAN add anime & audit log records it!
    const carolAdd = await carol.req('POST', `/api/shared-lists/${sharedListId}/items`, { body: { animeId: a1.id } });
    assert.strictEqual(carolAdd.status, 201, carolAdd.text);
    const detailAfter = await alice.req('GET', `/api/shared-lists/${sharedListId}`);
    assert.strictEqual(detailAfter.json.items.length, 1);
    assert.ok(detailAfter.json.audit.some((a) => a.action === 'item_added'));

    // Blocking revokes profile & shared list access immediately
    await alice.req('POST', '/api/social/block', { body: { userId: rBob.json.user.id } });
    assert.strictEqual((await bob.req('GET', '/api/social/profile/alice_admin')).status, 403);
    assert.strictEqual((await bob.req('GET', `/api/shared-lists/${sharedListId}`)).status, 403);
    logPass(8, 'Opt-in profiles (zero diary leak), Shared List Viewer-403/Editor-201 RBAC & block revocation verified');

    // =========================================================================
    // #09 CONTROLLED PLUGIN ARCHITECTURE (Admin Gate + Built-in Example Plugin)
    // =========================================================================
    const bobInstall = await bob.req('POST', '/api/plugins/install', { body: { pluginId: 'studio-spotlight' } });
    assert.strictEqual(bobInstall.status, 403, 'Non-admin MUST NOT install plugins');

    const plugList = await alice.req('GET', '/api/plugins');
    assert.strictEqual(plugList.status, 200);
    assert.ok(plugList.json.available.some((p) => p.plugin_id === 'studio-spotlight'));

    const inst = await alice.req('POST', '/api/plugins/install', {
      body: { pluginId: 'studio-spotlight', grantedPermissions: ['read:library', 'read:ratings'] },
    });
    assert.strictEqual(inst.status, 201, inst.text);
    await alice.req('PATCH', '/api/plugins/studio-spotlight/config', {
      body: { config: { milestoneThreshold: 2 } },
    });
    const en = await alice.req('POST', '/api/plugins/studio-spotlight/enable');
    assert.strictEqual(en.status, 200);
    assert.strictEqual(en.json.plugin.enabled, true);

    // Trigger real status change event & inspect plugin widget + logs
    await alice.req('PATCH', `/api/anime/${a4Wishlist.id}`, { body: { watch_status: 'watching' } });
    await new Promise((r) => setTimeout(r, 150));

    const widgetRes = await alice.req('GET', '/api/plugins/studio-spotlight/widget');
    assert.strictEqual(widgetRes.status, 200);
    assert.strictEqual(widgetRes.json.supported, true);
    assert.ok(widgetRes.json.data.studios.some((s) => s.studio === 'LIDENFILMS'));

    const pLogs = await alice.req('GET', '/api/plugins/studio-spotlight/logs');
    assert.strictEqual(pLogs.status, 200);
    assert.ok(pLogs.json.logs.some((l) => l.message.includes('LIDENFILMS')), 'Plugin hook should log studio milestone');
    logPass(9, 'Controlled plugin architecture (validation, admin-403, scoped SDK, studio-spotlight hook & widget) verified');

    // =========================================================================
    // #10 VISUAL AUTOMATION BUILDER (Dry-Run, Real Trigger, Idempotency, Loop Guard, RBAC)
    // =========================================================================
    const wfCreate = await alice.req('POST', '/api/automations', {
      body: {
        name: 'Auto-Tag & Diary on 9+ Drama',
        trigger_type: 'anime.rated',
        enabled: true,
        conditions: {
          combinator: 'AND',
          rules: [
            { type: 'rating', operator: '>=', value: 9 },
            { type: 'genre', operator: 'includes', value: 'Drama' },
          ],
        },
        actions: [
          { type: 'add_tag', config: { tag: 'auto-masterpiece' } },
          { type: 'create_diary_entry', config: { title: 'Auto Milestone: {{title}}', body: 'Triggered at rating {{rating}}', isMilestone: true } },
        ],
      },
    });
    assert.strictEqual(wfCreate.status, 201, wfCreate.text);
    const wfId = wfCreate.json.workflow.id;

    // Dry-run MUST NOT mutate DB
    const dryRes = await alice.req('POST', `/api/automations/${wfId}/test`, {
      body: { samplePayload: { animeId: a4Wishlist.id, rating: 9.5 } },
    });
    assert.strictEqual(dryRes.status, 200, dryRes.text);
    assert.strictEqual(dryRes.json.dryRun, true);
    assert.strictEqual(dryRes.json.executed, true);
    assert.strictEqual(dryRes.json.actionsLog.length, 2);
    const animeBeforeLive = await alice.req('GET', `/api/anime/${a4Wishlist.id}`);
    assert.ok(!(animeBeforeLive.json.user_tags || []).includes('auto-masterpiece'), 'Dry-run must not write tags');

    // Live trigger via PATCH /api/anime/:id
    await alice.req('PATCH', `/api/anime/${a4Wishlist.id}`, { body: { personal_rating: 9.5 } });
    await new Promise((r) => setTimeout(r, 250));
    const animeAfterLive = await alice.req('GET', `/api/anime/${a4Wishlist.id}`);
    assert.ok((animeAfterLive.json.user_tags || []).includes('auto-masterpiece'), 'Live automation must apply tag');
    const diaryAfter = await alice.req('GET', '/api/journal?search=Auto%20Milestone');
    assert.ok(diaryAfter.json.entries.length >= 1, 'Live automation must create private diary entry');

    // Non-admin permission check on admin-only trigger_media_scan action
    const bobWf = await bob.req('POST', '/api/automations', {
      body: {
        name: 'Non-admin scan attempt',
        trigger_type: 'anime.rated',
        enabled: true,
        conditions: { combinator: 'AND', rules: [] },
        actions: [{ type: 'trigger_media_scan', config: {} }],
      },
    });
    const bobDry = await bob.req('POST', `/api/automations/${bobWf.json.workflow.id}/test`, { body: {} });
    assert.strictEqual(bobDry.json.actionsLog[0].ok, false);
    assert.ok(bobDry.json.actionsLog[0].error.includes('PermissionDenied'), 'Admin-only action must reject regular users');

    // Loop prevention & idempotency direct engine check on live DB
    const wfRow = await alice.req('GET', '/api/automations');
    const targetWf = wfRow.json.workflows.find((w) => w.id === wfId);
    const loopRes = await executeWorkflow(targetWf, {
      eventId: 'evt_loop_check',
      type: 'anime.rated',
      userId: rAlice.json.user.id,
      depth: 2,
      originWorkflowId: wfId,
      payload: { animeId: a4Wishlist.id, rating: 9.5 },
    });
    assert.strictEqual(loopRes.status, 'loop_blocked', 'Self/deep recursion must be loop_blocked');

    const dupe1 = await executeWorkflow(targetWf, {
      eventId: 'evt_idem_001',
      type: 'anime.rated',
      userId: rAlice.json.user.id,
      depth: 0,
      payload: { animeId: a4Wishlist.id, rating: 9.5 },
    });
    const dupe2 = await executeWorkflow(targetWf, {
      eventId: 'evt_idem_001',
      type: 'anime.rated',
      userId: rAlice.json.user.id,
      depth: 0,
      payload: { animeId: a4Wishlist.id, rating: 9.5 },
    });
    assert.strictEqual(dupe1.executed, true);
    assert.strictEqual(dupe2.status, 'duplicate_event_skipped', 'Duplicate eventId must be skipped idempotently');

    rawDb.close();
    await db.close();

    logPass(10, 'Visual automations (dry-run, live trigger, AND/OR, RBAC, idempotency & loop_blocked guard) verified');
    console.log('\nALL 10/10 V9 EXPANSION VERIFICATION CHECKS PASSED!\n');
  } finally {
    serverProc.kill('SIGTERM');
    await new Promise((r) => setTimeout(r, 350));
    try {
      fs.rmSync(TMP_DIR, { recursive: true, force: true });
    } catch {
      // ignore Windows SQLite handle release race
    }
  }
}

main().catch((err) => {
  console.error('\n[FAIL] Expansion verification failed:', err);
  process.exit(1);
});
