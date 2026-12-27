import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'moonlit-ses-'));
const { default: db, initDatabase } = await import('../src/db.js');
const { listSessions, startRewatch, updateSession } = await import('../src/sessions.js');
initDatabase();
const userId = db.prepare("INSERT INTO users (username, display_name, password_hash) VALUES ('t', 't', 'x')").run().lastInsertRowid;
const id = Number(db.prepare("INSERT INTO anime (user_id, title, episodes_watched) VALUES (?, 'Show', 12)").run(userId).lastInsertRowid);
const anime = { id, episodes_watched: 12 };

const s = startRewatch(anime);
assert.equal(startRewatch(anime).id, s.id, 'starting twice does not duplicate');
assert.equal(listSessions(id).length, 2);
updateSession(id, s.id, { episodes_watched: 4, rating: 9 });
assert.equal(listSessions(id)[0].episodes_watched, 12, 'first viewing untouched');
assert.throws(() => updateSession(id, s.id, { rating: 11 }), RangeError);
assert.equal(updateSession(id + 1, s.id, {}), null, 'session belongs to its show');
updateSession(id, s.id, { finished: true });
assert.equal(startRewatch(anime).number, 3);
console.log('SESSION TESTS PASSED');
process.exit(0);
