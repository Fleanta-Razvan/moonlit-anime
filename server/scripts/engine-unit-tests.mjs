/**
 * Engine, Math, Lexicon, Database & Auth Unit Tests (zero external network calls).
 * Runs against an isolated temporary DATA_DIR and cleans up on exit.
 */
import fs from 'fs';
import os from 'os';
import path from 'path';

const TMP_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'moonlit-unit-'));
process.env.DATA_DIR = TMP_DATA;

function assert(cond, msg) {
  if (!cond) throw new Error(`Unit test assertion failed: ${msg}`);
}

try {
  const { default: db, initDatabase, recordSignalSeen, recordSignalDismissed, syncWatchedEpisodesProgress, getEpisodeProgress } =
    await import('../src/db.js');
  const { parseCookies } = await import('../src/auth.js');
  const {
    extractLexiconSignals,
    computeEpisodeStats,
    forecastRatings,
    applySignalsToIdeal,
    applyTrajectoryToIdeal,
  } = await import('../src/feedback.js');
  const { buildTierAnchorModel, scoreCandidateWithTierAnchors } = await import('../src/tierEngine.js');
  const { sanitizeHttpHeaderValue } = await import('../src/integrations/notifications.js');

  // 1. Idempotent DB init (run twice safely)
  await initDatabase();
  await initDatabase();

  // 2. Nested transaction SAVEPOINT support
  await db.exec(`CREATE TABLE IF NOT EXISTS _unit_tx (v TEXT)`);
  await db.transaction(async (tx) => {
    await tx.run(`INSERT INTO _unit_tx (v) VALUES ('outer')`);
    let innerFailed = false;
    try {
      await db.transaction(async (txInner) => {
        await txInner.run(`INSERT INTO _unit_tx (v) VALUES ('inner_rollback')`);
        throw new Error('force inner rollback');
      });
    } catch {
      innerFailed = true;
    }
    assert(innerFailed, 'inner transaction threw and rolled back to savepoint');
    await db.transaction(async (txInner2) => {
      await txInner2.run(`INSERT INTO _unit_tx (v) VALUES ('inner_commit')`);
    });
  });
  const txRows = (await db.all(`SELECT v FROM _unit_tx`)).map((r) => r.v);
  assert(
    txRows.length === 2 && txRows.includes('outer') && txRows.includes('inner_commit'),
    `nested SAVEPOINT transaction preserved outer+inner_commit only (got ${JSON.stringify(txRows)})`
  );

  // 3. parseCookies handles malformed percent-encoding without throwing URIError
  const parsedCookies = parseCookies('ac_session=%E0%A4%A; valid=hello%20world; broken=%ZZ');
  assert(parsedCookies.valid === 'hello world', 'valid cookie decoded');
  assert(parsedCookies.ac_session === '%E0%A4%A', 'malformed cookie fell back safely without crash');

  // 4. ntfy non-ASCII header sanitization (ByteString safety)
  const cleanTitle = sanitizeHttpHeaderValue('Moonlit Anime — Test Alert 🌙✨');
  assert(cleanTitle === 'Moonlit Anime - Test Alert', `sanitized header value: "${cleanTitle}"`);
  // Must not throw when passed to Fetch Headers constructor
  const hdrs = new Headers({ Title: cleanTitle });
  assert(hdrs.get('Title') === 'Moonlit Anime - Test Alert', 'Headers accepted sanitized title');

  // 5. forecastRatings convex weight normalization (wRecent + wPrior === 1.0)
  const oneEpStats = computeEpisodeStats([{ season_number: 1, episode_number: 1, rating: 10 }]);
  const forecast10 = forecastRatings({ current_season: 1, episodes_watched: 1, episodes_total: 12 }, oneEpStats, 10, 3);
  assert(forecast10.length === 3, 'forecast produced 3 episodes');
  assert(
    forecast10[0].predicted === 10,
    `recent_avg=10 & prior=10 must predict 10.0, not under-weighted (got ${forecast10[0].predicted})`
  );

  const oneEpLow = computeEpisodeStats([{ season_number: 1, episode_number: 1, rating: 2 }]);
  const forecast2 = forecastRatings({ current_season: 1, episodes_watched: 1, episodes_total: 12 }, oneEpLow, 2, 3);
  assert(forecast2[0].predicted === 2, `recent_avg=2 & prior=2 must predict 2.0 (got ${forecast2[0].predicted})`);

  // 6. extractLexiconSignals negation & overlapping-phrase accuracy
  const negDislike = extractLexiconSignals({
    liked_summary: '',
    disliked_summary: 'no confession, dragged on too much, not funny at all',
    personal_notes: '',
  });
  const negKeys = new Map(negDislike.map((s) => [s.signal_key, s.direction]));
  assert(negKeys.get('milestones_missing') === -1, '"no confession" in disliked -> milestones_missing (-1)');
  assert(!negKeys.has('milestones_good'), '"no confession" must NOT emit milestones_good praise');
  assert(negKeys.get('pacing_slow') === -1, '"dragged" in disliked -> pacing_slow (-1)');
  assert(negKeys.get('comedy_weak') === -1, '"not funny" in disliked -> comedy_weak (-1)');
  assert(!negKeys.has('comedy_good'), '"not funny" must NOT emit comedy_good praise');

  const negLike = extractLexiconSignals({
    liked_summary: 'zero cringe, no fanservice, great chemistry and no harem',
    disliked_summary: '',
    personal_notes: 'not too gory',
  });
  const likeKeys = new Map(negLike.map((s) => [s.signal_key, s.direction]));
  assert(likeKeys.get('cringe_low') === 1, '"zero cringe" in liked -> cringe_low (+1)');
  assert(!likeKeys.has('cringe_high'), '"zero cringe" must NOT emit cringe_high complaint');
  assert(likeKeys.get('fanservice_low') === 1, '"no fanservice" in liked -> fanservice_low (+1)');
  assert(!likeKeys.has('fanservice_excessive'), '"no fanservice" must NOT emit fanservice_excessive');
  assert(!likeKeys.has('harem_triangle'), '"no harem" in liked must NOT emit harem_triangle');
  assert(!likeKeys.has('gore_heavy'), '"not too gory" in notes must NOT emit gore_heavy');

  // 7. applySignalsToIdeal unified sign math
  const romanceIdeal = {
    romance_pacing: 8.0,
    post_confession: 8.0,
    chemistry: 8.0,
    atmosphere: 8.0,
    emotional_payoff: 8.0,
    cringe_risk: 3.0,
  };
  applySignalsToIdeal(
    romanceIdeal,
    'romance',
    [
      { signal_key: 'pacing_slow', direction: -1, strength: 1, source_field: 'disliked_summary', dismissed: 0 },
      { signal_key: 'cringe_high', direction: -1, strength: 1, source_field: 'disliked_summary', dismissed: 0 },
    ],
    {},
    1.0
  );
  assert(
    romanceIdeal.romance_pacing > 8.0,
    `complaining about slow pacing must RAISE ideal.romance_pacing (got ${romanceIdeal.romance_pacing})`
  );
  assert(
    romanceIdeal.cringe_risk < 3.0,
    `complaining about high cringe must LOWER ideal.cringe_risk (got ${romanceIdeal.cringe_risk})`
  );

  // Praising slow burn in liked_summary lowers ideal pacing; praising high cringe raises cringe tolerance
  const slowBurnIdeal = { romance_pacing: 8.0, cringe_risk: 3.0 };
  applySignalsToIdeal(
    slowBurnIdeal,
    'romance',
    [
      { signal_key: 'pacing_slow', direction: 1, strength: 1, source_field: 'liked_summary', dismissed: 0 },
      { signal_key: 'cringe_high', direction: 1, strength: 1, source_field: 'liked_summary', dismissed: 0 },
    ],
    {},
    1.0
  );
  assert(slowBurnIdeal.romance_pacing < 8.0, 'liking slow burn lowers ideal.romance_pacing');
  assert(slowBurnIdeal.cringe_risk > 3.0, 'liking cringe comedy raises ideal.cringe_risk');

  // 8. Cumulative trajectory drift strictly capped against anchor baseline
  const baselineAnchor = { pacing: 8.0, worldbuilding: 8.0, character_depth: 8.0, atmosphere: 8.0, payoff: 8.0, frustration_risk: 2.0 };
  const driftingIdeal = { ...baselineAnchor };
  const risingStats = computeEpisodeStats([
    { season_number: 1, episode_number: 1, rating: 5 },
    { season_number: 1, episode_number: 2, rating: 6 },
    { season_number: 1, episode_number: 3, rating: 7 },
    { season_number: 1, episode_number: 4, rating: 8 },
    { season_number: 1, episode_number: 5, rating: 9 },
    { season_number: 1, episode_number: 6, rating: 10 },
  ]);
  const strongProfile = {
    genreKey: 'fantasy',
    dims: { pacing: 9.8, worldbuilding: 9.9, character_depth: 9.7, atmosphere: 9.8, payoff: 9.9, frustration_risk: 1.0 },
  };
  for (let i = 0; i < 12; i++) {
    applyTrajectoryToIdeal(driftingIdeal, strongProfile, risingStats, 0.9, baselineAnchor);
  }
  for (const [k, v] of Object.entries(driftingIdeal)) {
    assert(
      Math.abs(v - baselineAnchor[k]) <= 0.901,
      `cumulative trajectory drift on ${k} exceeded cap 0.9: baseline=${baselineAnchor[k]}, got=${v}`
    );
  }

  // 9. Engine edge cases: 0 anchors, malformed taste_dimensions, empty metadata
  const edgeAnime = [
    {
      id: 1,
      title: 'Empty Metadata Mystery',
      genres: [],
      tags: [],
      taste_dimensions: { bogus_dim: 99, romance_pacing: 'not-a-number' },
      watch_status: 'wishlist',
      dub_status: 'unknown',
    },
    {
      id: 2,
      title: 'Solo S-Tier Anchor',
      genres: ['Action', 'Sci-Fi'],
      tags: ['Mecha'],
      tier: 'S',
      watch_status: 'completed',
      dub_status: 'available',
    },
  ];
  const emptyModel = buildTierAnchorModel([edgeAnime[0]]);
  const scoredEmpty = scoreCandidateWithTierAnchors(edgeAnime[0], emptyModel, { hide_no_dub: false });
  assert(Number.isFinite(scoredEmpty.match_score) && scoredEmpty.fit_bars.length === 6, '0-anchor edge case scores cleanly');

  const soloModel = buildTierAnchorModel(edgeAnime);
  const scoredWithSolo = scoreCandidateWithTierAnchors(edgeAnime[0], soloModel, { hide_no_dub: false });
  assert(Number.isFinite(scoredWithSolo.match_score), '1-anchor cross-genre edge case scores cleanly');

  // 10. Signal dismissal off-by-one check in DB (seen first, then dismissed once -> weight 0.7)
  const uid = await db.insertReturningId(
    `INSERT INTO users (username, display_name, password_hash, role) VALUES ('unituser', 'Unit', 'x:y', 'user')`
  );
  await recordSignalSeen(uid, 'pacing_fast');
  const after1stDismiss = await recordSignalDismissed(uid, 'pacing_fast');
  assert(
    after1stDismiss.dismissed_count === 1 && Math.abs(after1stDismiss.weight - 0.7) < 0.001,
    `1st dismissal after seen must yield weight 0.7 (got count=${after1stDismiss.dismissed_count}, weight=${after1stDismiss.weight})`
  );

  // 11. syncWatchedEpisodesProgress preserves existing ratings
  const aid = await db.insertReturningId(
    `INSERT INTO anime (user_id, title, watch_status) VALUES (?, 'Plex Sync Test', 'watching')`,
    uid
  );
  await db.run(
    `INSERT INTO episodes_progress (anime_id, season_number, episode_number, watched, rating) VALUES (?, 1, 2, 1, 9)`,
    aid
  );
  await syncWatchedEpisodesProgress(aid, 1, 4);
  const eps = await getEpisodeProgress(aid);
  assert(eps.length === 4, `syncWatchedEpisodesProgress created 4 rows (got ${eps.length})`);
  assert(eps.find((e) => e.episode_number === 2)?.rating === 9, 'existing rating on Ep 2 preserved during Plex backfill');
  assert(eps.find((e) => e.episode_number === 4)?.rating === null, 'backfilled Ep 4 has null rating (not 0)');

  console.log('ENGINE UNIT TESTS PASSED (11/11 suites)');
} catch (err) {
  console.error('ENGINE UNIT TESTS FAILED:', err.message);
  process.exitCode = 1;
} finally {
  try {
    fs.rmSync(TMP_DATA, { recursive: true, force: true });
  } catch {}
}
