/**
 * Regression: deleting an anime and undoing it must restore every related row,
 * not just the anime record.
 */
import assert from 'assert';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawn } from 'child_process';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 4421;
const BASE = `http://127.0.0.1:${PORT}`;
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'moonlit-undo-'));
process.env.DATA_DIR = DATA;

const env = { ...process.env, PORT: String(PORT), DATABASE_URL: '', REGISTRATION_OPEN: 'true' };
const server = spawn(process.execPath, ['src/index.js'], { cwd: ROOT, env, stdio: 'ignore' });

async function call(cookie, method, url, body) {
  const res = await fetch(BASE + url, {
    method,
    headers: { 'Content-Type': 'application/json', Origin: BASE, ...(cookie ? { Cookie: cookie } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, body: await res.json().catch(() => ({})), res };
}
async function register(username) {
  const r = await call(null, 'POST', '/api/auth/register', { username, password: 'undo-test-password-1!' });
  assert.ok(r.status < 300, `register ${r.status} ${JSON.stringify(r.body)}`);
  return r.res.headers.get('set-cookie').split(';')[0];
}

try {
  for (let i = 0; i < 80; i += 1) {
    if (await fetch(`${BASE}/api/health`).then((r) => r.ok).catch(() => false)) break;
    await new Promise((r) => setTimeout(r, 250));
  }
  const owner = await register('undoowner');
  const other = await register('undoother');

  await call(owner, 'PUT', '/api/profile', { profile_meta: { tagline: 'survives reload' } });
  const status = await call(owner, 'GET', '/api/auth/status');
  assert.strictEqual(status.body.user.profile_meta.tagline, 'survives reload');
  console.log('  [PASS] the signed-in user carries the saved profile_meta');

  const made = await call(owner, 'POST', '/api/anime', { title: 'Undo Fixture', episodes_total: 12 });
  assert.ok(made.status < 300);
  const id = made.body.id ?? made.body.anime?.id;
  assert.ok(id, 'anime id');

  assert.strictEqual((await call(owner, 'PUT', '/api/tiers/move', { animeId: id, targetTier: 'S' })).status, 200);
  await call(owner, 'PUT', `/api/anime/${id}/episode-rating`, { episode_number: 1, rating: 9 });
  await call(owner, 'PATCH', `/api/anime/${id}`, { personal_notes: 'keep me', liked_summary: 'pacing' });
  const list = await call(owner, 'POST', '/api/lists', { name: 'Keepers' });
  const listId = list.body.id ?? list.body.list?.id;
  assert.ok((await call(owner, 'POST', `/api/lists/${listId}/items`, { animeId: id, anime_id: id })).status < 300);
  await call(owner, 'POST', `/api/anime/${id}/sessions/rewatch`, {});

  const db = new DatabaseSync(path.join(DATA, 'anime_compass.sqlite'));

  // Every table that references anime must be covered, or a new migration silently loses data.
  const { CASCADE_TABLES, DETACHED_TABLES } = await import('../src/libraryTrash.js');
  const covered = new Set([...CASCADE_TABLES, ...DETACHED_TABLES].map(([t, c]) => `${t}.${c}`));
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map((r) => r.name);
  const referencing = tables.flatMap((t) =>
    db.prepare(`PRAGMA foreign_key_list(${t})`).all().filter((f) => f.table === 'anime').map((f) => `${t}.${f.from}`)
  );
  assert.deepStrictEqual(referencing.filter((r) => !covered.has(r)), [], 'uncovered foreign keys to anime');
  console.log(`  [PASS] all ${referencing.length} foreign keys to anime are covered by undo`);

  const dump = () =>
    Object.fromEntries(
      referencing.concat('anime.id').map((ref) => {
        const [table, column] = ref.split('.');
        return [ref, db.prepare(`SELECT * FROM ${table} WHERE ${column} = ? ORDER BY id`).all(id)];
      })
    );
  const before = dump();
  const related = Object.entries(before).filter(([k, v]) => k !== 'anime.id' && v.length).map(([k]) => k);
  assert.ok(related.length >= 3, `fixture should populate related tables, got ${related}`);

  assert.strictEqual((await call(other, 'DELETE', `/api/anime/${id}`)).status, 404);
  const del = await call(owner, 'DELETE', `/api/anime/${id}`);
  assert.strictEqual(del.status, 200);
  assert.ok(del.body.undoToken);
  assert.strictEqual(dump()['anime.id'].length, 0);

  assert.strictEqual((await call(other, 'POST', '/api/anime/restore', { undoToken: del.body.undoToken })).status, 410);
  const [a, b] = await Promise.all([
    call(owner, 'POST', '/api/anime/restore', { undoToken: del.body.undoToken }),
    call(owner, 'POST', '/api/anime/restore', { undoToken: del.body.undoToken }),
  ]);
  assert.deepStrictEqual([a.status, b.status].sort(), [200, 410], 'double undo restores once');
  assert.deepStrictEqual(dump(), before);
  console.log(`  [PASS] undo restored the anime and ${related.join(', ')} exactly; other users cannot use the token`);
  db.close();
  console.log('ALL LIBRARY UNDO TESTS PASSED');
} finally {
  const exited = new Promise((r) => server.once('exit', r));
  server.kill();
  await Promise.race([exited, new Promise((r) => setTimeout(r, 2000))]);
  try {
    fs.rmSync(DATA, { recursive: true, force: true, maxRetries: 5, retryDelay: 150 });
  } catch {
    // Ignore transient Windows temp handle cleanup lock
  }
}
