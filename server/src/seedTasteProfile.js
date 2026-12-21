import db from './db.js';

/**
 * Claims any unclaimed (user_id IS NULL) anime rows (e.g. staged via optional SEED_CSV_PATH)
 * for the newly created first admin user without overwriting existing data.
 */
export function claimAndSeedAdminLibrary(userId) {
  const tx = db.transaction(() => {
    const res = db
      .prepare(`UPDATE anime SET user_id = ?, updated_at = datetime('now') WHERE user_id IS NULL`)
      .run(userId);
    return Number(res.changes || 0);
  });
  return tx();
}
