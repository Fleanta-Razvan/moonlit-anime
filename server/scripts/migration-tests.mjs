import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moonlit-mig-'));
process.env.DATA_DIR = dir;
const { default: db, initDatabase } = await import('../src/db.js');
const { runMigrations, MIGRATIONS } = await import('../src/migrations.js');
const version = () => db.prepare('PRAGMA user_version').get().user_version;
const backups = () => (fs.existsSync(path.join(dir, 'backups')) ? fs.readdirSync(path.join(dir, 'backups')) : []);

initDatabase();
assert.equal(version(), MIGRATIONS.at(-1).version);
assert.equal(backups().length, 0, 'fresh install needs no backup');

db.exec('DROP TABLE watch_sessions; PRAGMA user_version = 0'); // what a v4.1.0 database looks like
initDatabase();
assert.equal(backups().length, 1, 'existing database is backed up once');
initDatabase();
assert.equal(backups().length, 1, 'no backup when already up to date');

const broken = [...MIGRATIONS, { version: 3, up: (d) => { d.exec('CREATE TABLE half (x)'); throw new Error('boom'); } }];
assert.throws(() => runMigrations(db, dir, () => {}, broken), /boom/);
assert.equal(version(), MIGRATIONS.at(-1).version, 'failed migration keeps the old version');
assert.ok(!db.prepare("SELECT 1 AS x FROM sqlite_master WHERE name = 'half'").get(), 'and rolls back');

db.exec('PRAGMA user_version = 99');
assert.throws(() => initDatabase(), /newer than this app/);
console.log('MIGRATION TESTS PASSED');
process.exit(0);
