/**
 * Cross-account visibility of shared homelab data, exercised over real HTTP
 * against a running server and a mock Sonarr + qBittorrent.
 */
import assert from 'assert/strict';
import { spawn } from 'child_process';
import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';

const SERVER_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'moonlit-visibility-'));
const PORT = 4600 + Math.floor(Math.random() * 300);
const BASE = `http://127.0.0.1:${PORT}`;
const PRIVATE = 'Someone.Elses.Private.Release';

const upstream = http.createServer((req, res) => {
  const send = (body) => {
    res.writeHead(200, { 'Content-Type': 'application/json', 'Set-Cookie': 'SID=test; path=/' });
    res.end(JSON.stringify(body));
  };
  if (req.url.startsWith('/api/v3/queue')) {
    return send({ records: [{ id: 1, title: PRIVATE, seriesId: 99, series: { title: PRIVATE }, outputPath: '/srv/private', size: 10, sizeleft: 5 }] });
  }
  if (req.url.startsWith('/api/v3/history')) return send({ records: [{ id: 1, sourceTitle: PRIVATE, eventType: 'grabbed' }] });
  if (req.url.startsWith('/api/v2/torrents/info')) return send([{ hash: 'a', name: PRIVATE, progress: 0.5 }]);
  return send({});
});
await new Promise((r) => upstream.listen(0, '127.0.0.1', r));
const upstreamUrl = `http://127.0.0.1:${upstream.address().port}`;

const child = spawn(process.execPath, ['src/index.js'], {
  cwd: SERVER_DIR,
  env: {
    ...process.env,
    PORT: String(PORT),
    HOST: '127.0.0.1',
    DATA_DIR: dataDir,
    COOKIE_SECURE: 'false',
    DISABLE_SCHEDULER: 'true',
    ALLOW_LOCAL_INTEGRATIONS: 'true',
  },
  stdio: ['ignore', 'ignore', 'inherit'],
});

async function call(url, { cookie, method = 'GET', body } = {}) {
  return fetch(`${BASE}${url}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
}
async function register(username) {
  const res = await call('/api/auth/register', {
    method: 'POST',
    body: { username, displayName: username, password: 'VisibilityTest123!' },
  });
  assert.ok(res.ok, `register ${username}: ${res.status}`);
  return res.headers.get('set-cookie').split(';')[0];
}
const ENDPOINTS = ['/api/media-center/downloads?fresh=true', '/api/arr/queue?refresh=1', '/api/media-center/overview'];

try {
  for (let i = 0; ; i += 1) {
    if ((await call('/api/health').catch(() => null))?.ok) break;
    assert.ok(i < 60, 'server did not start');
    await new Promise((r) => setTimeout(r, 200));
  }
  const admin = await register('admin1');
  const saved = await call('/api/integrations/settings', {
    method: 'PUT',
    cookie: admin,
    body: {
      sonarr_url: upstreamUrl,
      sonarr_api_key: 'k',
      qbittorrent_url: upstreamUrl,
      qbittorrent_password: 'p',
    },
  });
  assert.ok(saved.ok, `save settings: ${saved.status}`);
  await call('/api/auth/config', { method: 'PUT', cookie: admin, body: { registrationOpen: true } });
  const user = await register('viewer1');

  for (const endpoint of ENDPOINTS) {
    const asAdmin = await (await call(endpoint, { cookie: admin })).text();
    if (!endpoint.includes('overview')) assert.ok(asAdmin.includes(PRIVATE), `admin sees data on ${endpoint}`);
    const res = await call(endpoint, { cookie: user });
    assert.equal(res.status, 200, endpoint);
    const asUser = await res.text();
    for (const secret of [PRIVATE, '/srv/private', upstreamUrl]) {
      assert.ok(!asUser.includes(secret), `${secret} leaked to non-admin via ${endpoint}`);
    }
  }
  console.log('  [PASS] Non-admins cannot read global queue, history or torrents');

  const opt = await call('/api/integrations/settings', { method: 'PUT', cookie: admin, body: { allow_non_admin_arr: true } });
  assert.ok(opt.ok, `opt-in: ${opt.status}`);
  const shared = await (await call(ENDPOINTS[0], { cookie: user })).json();
  assert.equal(shared.restricted, false);
  assert.equal(shared.history[0].sourceTitle, PRIVATE);
  assert.equal(shared.qbittorrent.torrents[0].name, PRIVATE);
  console.log('  [PASS] allow_non_admin_arr shares download data with non-admins');
  console.log('\nVISIBILITY TESTS PASSED!');
} finally {
  child.kill();
  await new Promise((r) => {
    const t = setTimeout(r, 1500);
    child.once('exit', () => {
      clearTimeout(t);
      r();
    });
  });
  upstream.closeAllConnections();
  upstream.close();
  try {
    fs.rmSync(dataDir, { recursive: true, force: true });
  } catch {
    // Windows may still be releasing file handles
  }
}
