// Versioned schema migrations. The version lives in SQLite's PRAGMA user_version.
import fs from 'node:fs';
import path from 'node:path';

// Append only: never edit or reorder a released migration.
export const MIGRATIONS = [
  { version: 1, name: 'baseline (v4.1.0 schema)', up: () => {} },
  {
    version: 2,
    name: 'watch sessions for rewatches',
    up: (db) => db.exec(`
      CREATE TABLE watch_sessions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        anime_id INTEGER NOT NULL REFERENCES anime(id) ON DELETE CASCADE,
        number INTEGER NOT NULL,
        started_at TEXT,
        finished_at TEXT,
        is_open INTEGER NOT NULL DEFAULT 1,
        episodes_watched INTEGER NOT NULL DEFAULT 0,
        rating REAL,
        notes TEXT NOT NULL DEFAULT '',
        UNIQUE (anime_id, number)
      );
      CREATE UNIQUE INDEX one_open_session ON watch_sessions (anime_id) WHERE is_open = 1;
    `),
  },
];

export function runMigrations(db, dataDir, baseline, migrations = MIGRATIONS) {
  const version = () => db.prepare('PRAGMA user_version').get().user_version;
  const latest = migrations.at(-1).version;
  const current = version();
  if (current > latest) {
    throw new Error(`Database is version ${current}, newer than this app (${latest}). Update the app or restore a backup.`);
  }

  // Copy an existing database before anything changes it. VACUUM INTO includes WAL data.
  const hasData = db.prepare("SELECT 1 AS x FROM sqlite_master WHERE type = 'table' AND name = 'users'").get();
  if (hasData && current < latest) {
    const dir = path.join(dataDir, 'backups');
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, `pre-migration-v${current}-${Date.now()}.sqlite`);
    db.exec(`VACUUM INTO '${file.replaceAll("'", "''")}'`);
    console.log(`Database backed up to ${file}`);
  }

  baseline();
  for (const m of migrations.filter((x) => x.version > current)) {
    db.transaction(() => {
      m.up(db);
      db.exec(`PRAGMA user_version = ${m.version}`);
    })();
  }
}
