import assert from 'node:assert';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'moonlit-plex-'));
const { default: db, initDatabase } = await import('../src/db.js');
const { syncPlexForUser } = await import('../src/integrations/plex.js');
initDatabase();

let onRequest = () => {};
const server = http.createServer((req, res) => {
  onRequest(req.url);
  const show = { ratingKey: '1', type: 'show', title: 'Test Show', leafCount: 12, viewedLeafCount: 3 };
  const body = req.url.includes('/all') ? { Metadata: [show] } : { machineIdentifier: 'm', Metadata: [] };
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify({ MediaContainer: body }));
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));

const set = db.prepare('INSERT OR REPLACE INTO integration_settings (key, value) VALUES (?, ?)');
set.run('plex_url', `http://127.0.0.1:${server.address().port}`);
set.run('plex_token', 'test');
set.run('plex_library_section_id', '1');
const userId = db.prepare("INSERT INTO users (username, display_name, password_hash) VALUES ('t', 't', 'x')").run().lastInsertRowid;
db.prepare("INSERT INTO anime (user_id, title, watch_status) VALUES (?, 'Test Show', 'wishlist')").run(userId);
const show = () => db.prepare('SELECT episodes_watched AS n, watch_status AS s FROM anime').get();
const rows = () => db.prepare('SELECT episode_number, watched_at FROM episodes_progress ORDER BY 1').all();

await syncPlexForUser(userId);
assert.deepEqual({ ...show() }, { n: 3, s: 'watching' });
const first = rows();
assert.equal(first.length, 3);
await syncPlexForUser(userId);
assert.deepEqual(rows(), first, 'second sync adds nothing and keeps timestamps');

// The user finishes more episodes while a sync is waiting on Plex
db.exec("UPDATE anime SET episodes_watched = 0, watch_status = 'wishlist'");
onRequest = (url) => {
  if (url.includes('/library/metadata/')) db.exec("UPDATE anime SET episodes_watched = 7, watch_status = 'dropped'");
};
await syncPlexForUser(userId);
assert.deepEqual({ ...show() }, { n: 7, s: 'dropped' }, 'sync must not overwrite a newer edit');

server.close();
console.log('PLEX SYNC TESTS PASSED');
process.exit(0);
