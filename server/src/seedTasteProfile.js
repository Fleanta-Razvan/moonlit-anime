import db from './db.js';

/**
 * Claims any unclaimed (user_id IS NULL) anime rows (e.g. staged via optional SEED_CSV_PATH)
 * for the newly created first admin user without overwriting existing data.
 */
export async function claimAndSeedAdminLibrary(userId) {
  return db.transaction(async (tx) => {
    const res = await tx.run(
      `UPDATE anime SET user_id = ?, updated_at = datetime('now') WHERE user_id IS NULL`,
      userId
    );
    return Number(res.changes || 0);
  });
}
