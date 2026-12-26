import { spawn } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SERVER_DIR = path.resolve(__dirname, '..');
const PORT = 3987 + Math.floor(Math.random() * 500);
const BASE = `http://127.0.0.1:${PORT}`;
const TMP_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'moonlit-smoke-'));

function assert(cond, msg) {
  if (!cond) throw new Error(`Smoke test assertion failed: ${msg}`);
}

async function waitForHealth(timeoutMs = 10000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${BASE}/api/health`);
      if (res.ok) return await res.json();
    } catch {}
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error('Server did not become healthy in time');
}

const child = spawn(process.execPath, ['src/index.js'], {
  cwd: SERVER_DIR,
  env: {
    ...process.env,
    PORT: String(PORT),
    HOST: '127.0.0.1',
    DATA_DIR: TMP_DATA,
    COOKIE_SECURE: 'false',
    DISABLE_SCHEDULER: 'true',
  },
  stdio: ['ignore', 'pipe', 'pipe'],
});

let stderrBuf = '';
child.stderr.on('data', (d) => {
  stderrBuf += d.toString();
});

try {
  // 1. Health check
  const health = await waitForHealth();
  assert(health.status === 'ok', 'health.status === ok');
  assert(typeof health.version === 'string' && health.version.length > 0, 'health.version present');

  // 2. Auth gate + malformed cookie & JSON + security headers + CORS hardening
  const unauth = await fetch(`${BASE}/api/discover`);
  assert(unauth.status === 401, `unauthenticated /api/discover returned ${unauth.status}, expected 401`);
  assert(unauth.headers.get('x-content-type-options') === 'nosniff', 'X-Content-Type-Options security header present');
  assert(unauth.headers.get('x-frame-options') === 'SAMEORIGIN', 'X-Frame-Options security header present');

  const badCookieRes = await fetch(`${BASE}/api/discover`, {
    headers: { Cookie: 'ac_session=%E0%A4%A; broken=%ZZ' },
  });
  assert(badCookieRes.status === 401, `malformed cookie returned ${badCookieRes.status}, expected 401 (never 500)`);

  const evilCorsRes = await fetch(`${BASE}/api/health`, {
    headers: { Origin: 'https://evil-attacker.example' },
  });
  assert(
    evilCorsRes.headers.get('access-control-allow-origin') !== 'https://evil-attacker.example',
    'CORS must NOT reflect arbitrary third-party origins'
  );

  const badJsonRes = await fetch(`${BASE}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{broken-json',
  });
  assert(badJsonRes.status === 400, `malformed JSON returned ${badJsonRes.status}, expected 400`);

  const unauthProxyRes = await fetch(`${BASE}/api/image-proxy?url=https%3A%2F%2Fs4.anilist.co%2Ftest.jpg`);
  assert(unauthProxyRes.status === 401, 'image-proxy requires authentication');

  // 3. Register temp admin & capture session cookie
  const regRes = await fetch(`${BASE}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      username: 'smoketest',
      displayName: 'Smoke Tester',
      password: 'SmokeTestPassword123!',
    }),
  });
  assert(regRes.ok, `register failed: ${regRes.status}`);
  const setCookie = regRes.headers.get('set-cookie') || '';
  const cookiePair = setCookie.split(';')[0];
  assert(cookiePair.includes('='), 'session cookie issued');

  // 4. Authenticated endpoints
  const headers = { Cookie: cookiePair };
  const discRes = await fetch(`${BASE}/api/discover`, { headers });
  assert(discRes.ok, `authenticated /api/discover failed: ${discRes.status}`);
  const disc = await discRes.json();
  assert(disc && typeof disc.counts === 'object', 'discover payload valid');
  assert(Array.isArray(disc.dealbreakerDefs) && disc.dealbreakerDefs.length >= 11, 'genre dealbreaker defs exposed');
  assert(disc.dealbreakerDefs.some((d) => d.key === 'penalize_fanservice'), 'fanservice dealbreaker exposed');
  assert(Array.isArray(disc.genreProfiles) && disc.genreProfiles.some((p) => p.key === 'fantasy'), 'genre profiles exposed for UI');

  const dbRes = await fetch(`${BASE}/api/dealbreakers`, { headers });
  assert(dbRes.ok, `/api/dealbreakers failed: ${dbRes.status}`);
  const dbJson = await dbRes.json();
  assert(dbJson.settings && dbJson.settings.penalize_fanservice === false, 'new dealbreaker default is false');
  const saveDbRes = await fetch(`${BASE}/api/dealbreakers`, {
    method: 'PUT',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({ penalize_fanservice: true, penalize_gore: true }),
  });
  assert(saveDbRes.ok, `PUT /api/dealbreakers failed: ${saveDbRes.status}`);
  const savedDb = await saveDbRes.json();
  assert(savedDb.penalize_fanservice === true && savedDb.penalize_gore === true, 'new dealbreakers persist');

  const tiersRes = await fetch(`${BASE}/api/tiers`, { headers });
  assert(tiersRes.ok, `authenticated /api/tiers failed: ${tiersRes.status}`);
  const tiersJson = await tiersRes.json();
  const moveCandidate = Object.entries(tiersJson.board)
    .filter(([key]) => !['UNRANKED_WATCHLIST', 'UNRANKED_WATCHED'].includes(key))
    .flatMap(([, list]) => list)[0];
  if (moveCandidate) {
    const moveRes = await fetch(`${BASE}/api/tiers/move`, {
      method: 'PUT',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({ animeId: moveCandidate.id, targetTier: 'A', beforeAnimeId: null }),
    });
    assert(moveRes.ok, `single-round-trip /api/tiers/move failed: ${moveRes.status}`);
    const moveJson = await moveRes.json();
    assert(
      (moveJson.board.A || []).some((a) => a.id === moveCandidate.id),
      '/api/tiers/move returns the updated board with the moved anime'
    );
  }

  // 5. Multer 2.x CSV upload check
  const fd = new FormData();
  const sampleCsv = 'Title,Media Type,Status,Rating\nSmoke Test Anime,Anime,Wishlist,\n';
  fd.append('file', new Blob([sampleCsv], { type: 'text/csv' }), 'smoke.csv');
  const csvRes = await fetch(`${BASE}/api/import/csv`, {
    method: 'POST',
    headers,
    body: fd,
  });
  assert(csvRes.ok, `Multer CSV upload failed: ${csvRes.status}`);

  // 5b. Genre-aware scoring & focus filters (regression guard)
  for (const payload of [
    { title: 'Smoke Fantasy', genres: ['Fantasy'], tags: ['Adventure'], watch_status: 'wishlist' },
    { title: 'Smoke Romance', genres: ['Romance'], tags: [], watch_status: 'wishlist' },
  ]) {
    const addRes = await fetch(`${BASE}/api/anime`, {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    assert(addRes.ok, `could not seed genre test anime: ${addRes.status}`);
  }

  const fantasyDiscRes = await fetch(`${BASE}/api/discover?genre=fantasy`, { headers });
  assert(fantasyDiscRes.ok, `genre-focused /api/discover failed: ${fantasyDiscRes.status}`);
  const fantasyDisc = await fantasyDiscRes.json();
  assert(fantasyDisc.activeGenre === 'fantasy', 'discover reports active genre focus');
  assert(
    fantasyDisc.tonightsPick && fantasyDisc.tonightsPick.genre_key === 'fantasy',
    'genre focus keeps only matching picks'
  );
  assert(
    Array.isArray(fantasyDisc.tonightsPick.fit_bars) &&
      fantasyDisc.tonightsPick.fit_bars.some((b) => b.label === 'Worldbuilding') &&
      !fantasyDisc.tonightsPick.fit_bars.some((b) => b.label === 'Romance Pacing'),
    'fantasy anime uses fantasy dimensions, not romance dimensions'
  );

  const romanceDisc = await (await fetch(`${BASE}/api/discover?genre=romance`, { headers })).json();
  assert(
    romanceDisc.tonightsPick && romanceDisc.tonightsPick.genre_key === 'romance' &&
      romanceDisc.tonightsPick.fit_bars.some((b) => b.label === 'Romance Pacing'),
    'romance anime keeps original romance dimensions'
  );

  const emptyGenre = await (await fetch(`${BASE}/api/discover?genre=thriller`, { headers })).json();
  assert(emptyGenre.activeGenre === 'thriller' && emptyGenre.tonightsPick === null, 'empty genre focus is safe');

  const genreWlRes = await fetch(`${BASE}/api/watchlist?genre_key=romance`, { headers });
  const genreWl = await genreWlRes.json();
  assert(
    Array.isArray(genreWl.items) && genreWl.items.length === 1 && genreWl.items[0].genre_key === 'romance',
    'watchlist genre filter keeps only matching genres'
  );
  assert(
    Array.isArray(genreWl.genreProfiles) && genreWl.genreProfiles.length >= 7,
    'watchlist exposes genre profiles for the filter UI'
  );

  // 5c. v3.2: per-episode ratings, live prediction, note signals, analyze-library
  const addAnimeRes = await fetch(`${BASE}/api/anime`, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({ title: 'V3 Test Anime', genres: ['Fantasy'], watch_status: 'wishlist' }),
  });
  assert(addAnimeRes.ok, `could not seed v3 test anime: ${addAnimeRes.status}`);
  const v3Anime = await addAnimeRes.json();

  // PATCH with liked_summary triggers instant offline lexicon analysis
  const patchRes = await fetch(`${BASE}/api/anime/${v3Anime.id}`, {
    method: 'PATCH',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({ liked_summary: 'Great early confession, snappy pacing, strong chemistry' }),
  });
  assert(patchRes.ok, `PATCH /api/anime/:id failed: ${patchRes.status}`);

  const detailRes = await fetch(`${BASE}/api/anime/${v3Anime.id}`, { headers });
  assert(detailRes.ok, `GET /api/anime/:id failed: ${detailRes.status}`);
  const detail = await detailRes.json();
  assert(detail.prediction, 'detail response includes live prediction');
  assert(
    Array.isArray(detail.prediction.forecast) && detail.prediction.forecast.length > 0,
    'live prediction includes next-episode forecast'
  );
  assert(
    Array.isArray(detail.prediction.top_reasons) && detail.prediction.top_reasons.length > 0,
    'live prediction includes top reasons'
  );
  assert(
    Array.isArray(detail.prediction.active_signals) && detail.prediction.active_signals.length > 0,
    'lexicon signals extracted from liked_summary (snappy pacing / early confession / chemistry)'
  );

  // Episode rating: 1–10, marks watched + auto-next
  const epRes = await fetch(`${BASE}/api/anime/${v3Anime.id}/episode-rating`, {
    method: 'PUT',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({ season_number: 1, episode_number: 1, rating: 8 }),
  });
  assert(epRes.ok, `PUT /api/anime/:id/episode-rating failed: ${epRes.status}`);
  const epJson = await epRes.json();
  assert(
    Array.isArray(epJson.episodes) && epJson.episodes.some((e) => e.episode_number === 1 && e.rating === 8),
    'episode rating (1–10) stored on episodes_progress'
  );
  assert(epJson.anime && epJson.anime.episodes_watched === 1, 'rating Ep 1 marks it watched (progress = 1, Up Next = Ep 2)');
  assert(Array.isArray(epJson.anime?.fit_bars) && Array.isArray(epJson.anime?.warnings),
    'episode-rating response returns fully scored anime shape (fit_bars + warnings)');
  assert(epJson.prediction && Array.isArray(epJson.prediction.forecast) && epJson.prediction.forecast.length > 0,
    'prediction after episode rating');
  assert(epJson.prediction.forecast[0].episode_number === 2,
    'forecast continues from the next unwatched episode (Ep 2, no skipped episode)');

  const ep2Res = await fetch(`${BASE}/api/anime/${v3Anime.id}/episode-rating`, {
    method: 'PUT',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({ season_number: 1, episode_number: 2, rating: 9 }),
  });
  assert(ep2Res.ok, `PUT /api/anime/:id/episode-rating (Ep 2) failed: ${ep2Res.status}`);
  const ep2Json = await ep2Res.json();
  assert(ep2Json.anime.episodes_watched === 2, 'rating Ep 2 auto-advances progress to 2 (Up Next = Ep 3)');
  assert(ep2Json.prediction.forecast[0].episode_number === 3, 'forecast advances to Ep 3');

  // Invalid rating rejected
  const badEpRes = await fetch(`${BASE}/api/anime/${v3Anime.id}/episode-rating`, {
    method: 'PUT',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({ season_number: 1, episode_number: 1, rating: 11 }),
  });
  assert(badEpRes.status === 400, 'rating 11 is rejected');

  // Dedicated prediction endpoint
  const predRes = await fetch(`${BASE}/api/anime/${v3Anime.id}/prediction`, { headers });
  assert(predRes.ok, `/api/anime/:id/prediction failed: ${predRes.status}`);
  const pred = await predRes.json();
  assert(pred.predicted_tier && typeof pred.confidence === 'number', 'prediction endpoint returns tier + confidence');

  // One-time "Analyze my library" (lexicon mode)
  const libRes = await fetch(`${BASE}/api/signals/analyze-library`, { method: 'POST', headers });
  assert(libRes.ok, `/api/signals/analyze-library failed: ${libRes.status}`);
  const lib = await libRes.json();
  assert(lib.ok && lib.analyzed >= 1, 'analyze-library analyzed at least one titled anime');

  // Signal dismissal: removes chip, sets weight to 0.7 (not 1.0), and persists across re-save
  const sigDetailRes = await fetch(`${BASE}/api/anime/${v3Anime.id}`, { headers });
  const sigDetail = await sigDetailRes.json();
  const sig = (sigDetail.prediction?.active_signals || [])[0];
  if (sig) {
    const disRes = await fetch(`${BASE}/api/anime/${v3Anime.id}/signals/dismiss`, {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({ signal_id: sig.id }),
    });
    assert(disRes.ok, `POST /api/anime/:id/signals/dismiss failed: ${disRes.status}`);
    const dis = await disRes.json();
    assert(!dis.prediction.active_signals.some((s) => s.signal_key === sig.signal_key), 'dismissed signal removed from active signals');
    assert(
      dis.dismissed?.calibration && Math.abs(dis.dismissed.calibration.weight - 0.7) < 0.001,
      `1st dismissal must set calibration weight to 0.7 (got ${dis.dismissed?.calibration?.weight})`
    );

    // Re-saving notes must NOT resurrect the dismissed signal chip
    const rePatchRes = await fetch(`${BASE}/api/anime/${v3Anime.id}`, {
      method: 'PATCH',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({ liked_summary: 'Great early confession, snappy pacing, strong chemistry!' }),
    });
    assert(rePatchRes.ok, 're-save PATCH after dismissal succeeded');
    const afterRePatch = await (await fetch(`${BASE}/api/anime/${v3Anime.id}`, { headers })).json();
    assert(
      !afterRePatch.prediction.active_signals.some((s) => s.signal_key === sig.signal_key),
      'dismissed signal stays dismissed after re-saving notes'
    );

    // Calibration reset restores dismissed signals
    const resetCalRes = await fetch(`${BASE}/api/signals/calibration/reset`, {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    assert(resetCalRes.ok, 'calibration reset endpoint works');
  }

  // Clearing an episode rating leaves rating=null (never 0)
  const clearEpRes = await fetch(`${BASE}/api/anime/${v3Anime.id}/episode-rating`, {
    method: 'PUT',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({ season_number: 1, episode_number: 2, rating: null }),
  });
  assert(clearEpRes.ok, 'clearing episode rating succeeded');
  const clearEpJson = await clearEpRes.json();
  const ep2Row = clearEpJson.episodes.find((e) => e.episode_number === 2);
  assert(ep2Row && ep2Row.rating === null, 'cleared episode rating stored as null');

  // dub-override & ep-feedback return full scored anime (fit_bars + warnings)
  const dubOvRes = await fetch(`${BASE}/api/anime/${v3Anime.id}/dub-override`, {
    method: 'PUT',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({ dub_override: 'DUB' }),
  });
  assert(dubOvRes.ok, 'dub-override succeeded');
  const dubOvJson = await dubOvRes.json();
  assert(
    dubOvJson.anime?.effective_dub_status === 'available' &&
      Array.isArray(dubOvJson.anime?.fit_bars) &&
      Array.isArray(dubOvJson.anime?.warnings),
    'dub-override returns full scored anime shape'
  );

  const epFbRes = await fetch(`${BASE}/api/anime/${v3Anime.id}/ep-feedback`, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({ feedback: 'UP' }),
  });
  assert(epFbRes.ok, 'ep-feedback succeeded');
  const epFbJson = await epFbRes.json();
  assert(
    epFbJson.anime?.ep_feedback === 'UP' &&
      Array.isArray(epFbJson.anime?.fit_bars) &&
      Array.isArray(epFbJson.anime?.warnings),
    'ep-feedback returns full scored anime shape'
  );

  // Non-romance mood persists and continueWatching includes in-progress show
  const hypeDisc = await (await fetch(`${BASE}/api/discover?mood=hype`, { headers })).json();
  assert(hypeDisc.mood === 'hype' && hypeDisc.dealbreakers.active_mood === 'hype', 'non-romance mood persists to dealbreakers');
  assert(
    Array.isArray(hypeDisc.continueWatching) && hypeDisc.continueWatching.some((a) => a.id === v3Anime.id),
    'discover returns continueWatching array including watching show'
  );

  // Image proxy rejects non-allowlisted host when authenticated
  const badHostProxy = await fetch(`${BASE}/api/image-proxy?url=https%3A%2F%2Fexample.com%2Fx.png`, { headers });
  assert(badHostProxy.status === 403, 'image-proxy rejects disallowed host with 403');

  // Invalid URL scheme rejected in integration settings
  const badUrlInt = await fetch(`${BASE}/api/integrations/settings`, {
    method: 'PUT',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({ plex_url: 'ftp://invalid.local' }),
  });
  assert(badUrlInt.status === 400, 'invalid integration URL protocol rejected with 400');

  // LLM settings are accepted in the allowed list and masked in responses
  const intV1PutRes = await fetch(`${BASE}/api/integrations/settings`, {
    method: 'PUT',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      llm_base_url: 'http://127.0.0.1:11434',
      llm_model: 'llama3.2',
      llm_timeout_ms: '2500',
      llm_api_key: 'test-secret-1234',
    }),
  });
  assert(intV1PutRes.ok, `PUT /api/integrations/settings (llm) failed: ${intV1PutRes.status}`);
  const intV2Res = await fetch(`${BASE}/api/integrations/settings`, { headers });
  const intV2 = await intV2Res.json();
  assert(intV2.settings.llm_base_url !== undefined, 'llm_base_url setting exposed');
  assert(intV2.settings.llm_model !== undefined, 'llm_model setting exposed');
  assert(intV2.settings.llm_api_key_configured === true, 'llm_api_key masked (configured)');
  assert(intV2.settings.llm_api_key_hint === '••••1234', 'llm_api_key hint masked');
  assert(!('llm_api_key' in intV2.settings), 'raw llm_api_key is never returned');

  // Export preferences now include the Episode & Note Signals section
  const expRes = await fetch(`${BASE}/api/export/preferences?format=md&raw=1`, { headers });
  assert(expRes.ok, `export preferences failed: ${expRes.status}`);
  const exp = await expRes.json();
  assert(exp.content.includes('## 4. Episode & Note Signals'), 'taste export contains Episode & Note Signals section');

  // 6. V3 endpoints (integrations, discovery, calendar, .ics)
  const intRes = await fetch(`${BASE}/api/integrations/settings`, { headers });
  assert(intRes.ok, `/api/integrations/settings failed: ${intRes.status}`);
  const intJson = await intRes.json();
  assert(typeof intJson.calendarToken === 'string' && intJson.calendarToken.length >= 16, 'calendarToken generated');

  const saveIntRes = await fetch(`${BASE}/api/integrations/settings`, {
    method: 'PUT',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({ plex_poll_interval_min: '20' }),
  });
  assert(saveIntRes.ok, `PUT /api/integrations/settings failed: ${saveIntRes.status}`);

  const dNewRes = await fetch(`${BASE}/api/discovery`, { headers });
  assert(dNewRes.ok, `/api/discovery failed: ${dNewRes.status}`);

  const calRes = await fetch(`${BASE}/api/calendar`, { headers });
  assert(calRes.ok, `/api/calendar failed: ${calRes.status}`);

  const icsRes = await fetch(`${BASE}/api/calendar/ics?token=${encodeURIComponent(intJson.calendarToken)}`);
  assert(icsRes.ok, `/api/calendar/ics failed: ${icsRes.status}`);
  const icsText = await icsRes.text();
  assert(icsText.includes('BEGIN:VCALENDAR'), 'valid ICS output');

  // 7. Multi-user data isolation, admin gating, and password-change session revocation
  const regBRes = await fetch(`${BASE}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      username: 'seconduser',
      displayName: 'Second User',
      password: 'SecondPassword123!',
    }),
  });
  assert(regBRes.status === 201, `register second user failed: ${regBRes.status}`);
  const cookieB1 = (regBRes.headers.get('set-cookie') || '').split(';')[0];
  const headersB1 = { Cookie: cookieB1 };

  // User B cannot view, patch, or delete User A's anime
  const crossGet = await fetch(`${BASE}/api/anime/${v3Anime.id}`, { headers: headersB1 });
  assert(crossGet.status === 404, `User B must not see User A anime (got ${crossGet.status})`);
  const crossPatch = await fetch(`${BASE}/api/anime/${v3Anime.id}`, {
    method: 'PATCH',
    headers: { ...headersB1, 'Content-Type': 'application/json' },
    body: JSON.stringify({ personal_notes: 'hacked' }),
  });
  assert(crossPatch.status === 404, `User B must not patch User A anime (got ${crossPatch.status})`);

  // User B cannot see admin integration URLs or sync logs
  const intB = await (await fetch(`${BASE}/api/integrations/settings`, { headers: headersB1 })).json();
  assert(intB.isAdmin === false, 'User B is non-admin');
  assert(Object.keys(intB.settings || {}).length === 0, 'non-admin does not receive internal integration URLs');
  assert(Array.isArray(intB.logs) && intB.logs.length === 0, 'non-admin does not receive admin sync logs');

  const putIntB = await fetch(`${BASE}/api/integrations/settings`, {
    method: 'PUT',
    headers: { ...headersB1, 'Content-Type': 'application/json' },
    body: JSON.stringify({ plex_url: 'http://127.0.0.1:32400' }),
  });
  assert(putIntB.status === 403, 'non-admin blocked from PUT /api/integrations/settings');

  // Second login creates Session B2; changing password from B2 revokes B1 while keeping B2 valid
  const loginB2 = await fetch(`${BASE}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'seconduser', password: 'SecondPassword123!' }),
  });
  assert(loginB2.ok, 'second login for User B succeeded');
  const cookieB2 = (loginB2.headers.get('set-cookie') || '').split(';')[0];
  const headersB2 = { Cookie: cookieB2 };

  const pwChangeRes = await fetch(`${BASE}/api/auth/password`, {
    method: 'PUT',
    headers: { ...headersB2, 'Content-Type': 'application/json' },
    body: JSON.stringify({ currentPassword: 'SecondPassword123!', newPassword: 'NewStrongPassword456!' }),
  });
  assert(pwChangeRes.ok, 'password change succeeded');

  const b2StillOk = await fetch(`${BASE}/api/discover`, { headers: headersB2 });
  assert(b2StillOk.ok, 'current session stays active after password change');
  const b1Revoked = await fetch(`${BASE}/api/discover`, { headers: headersB1 });
  assert(b1Revoked.status === 401, `other session must be revoked after password change (got ${b1Revoked.status})`);

  console.log(`SMOKE TEST PASSED (v${health.version}, port ${PORT})`);
} catch (err) {
  console.error('SMOKE TEST FAILED:', err.message);
  if (stderrBuf) console.error('Server stderr:\n', stderrBuf);
  process.exitCode = 1;
} finally {
  child.kill('SIGTERM');
  await new Promise((r) => setTimeout(r, 300));
  try {
    fs.rmSync(TMP_DATA, { recursive: true, force: true });
  } catch {}
}
