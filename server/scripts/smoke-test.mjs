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

  // 2. Auth gate
  const unauth = await fetch(`${BASE}/api/discover`);
  assert(unauth.status === 401, `unauthenticated /api/discover returned ${unauth.status}, expected 401`);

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

  const tiersRes = await fetch(`${BASE}/api/tiers`, { headers });
  assert(tiersRes.ok, `authenticated /api/tiers failed: ${tiersRes.status}`);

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
