/**
 * Short-lived, lossless undo for library deletion.
 *
 * Deleting an anime cascades into ratings, rewatches, history, journal, list and
 * mapping tables. Re-creating the anime row alone cannot bring those back, so the
 * whole graph is captured in the same transaction as the delete and can be
 * re-inserted with its original ids (ids are AUTOINCREMENT / BIGSERIAL and are
 * never reused). Snapshots live in process memory: a restart ends the undo window.
 */
import crypto from 'node:crypto';
import db from './db.js';

const UNDO_TTL_MS = 10 * 60 * 1000;
const MAX_SNAPSHOTS = 200;

// Insert order matters: watch_history.session_id references watch_sessions.
export const CASCADE_TABLES = [
  ['watch_sessions', 'anime_id'],
  ['watch_history', 'anime_id'],
  ['episodes_progress', 'anime_id'],
  ['anime_signals', 'anime_id'],
  ['anime_sub_ratings', 'anime_id'],
  ['rating_history', 'anime_id'],
  ['custom_list_items', 'anime_id'],
  ['uncertain_matches', 'candidate_anime_id'],
  ['journal_entries', 'anime_id'],
  ['media_availability', 'anime_id'],
  ['user_canonical_overrides', 'anime_id'],
  ['user_episode_mapping_overrides', 'anime_id'],
  ['shared_list_comments', 'anime_id'],
];
// ON DELETE SET NULL: the rows survive, only the link has to be re-attached.
export const DETACHED_TABLES = [
  ['recommendation_feedback', 'anime_id'],
  ['media_activity_log', 'anime_id'],
];

const snapshots = new Map();

function prune() {
  const now = Date.now();
  for (const [token, snap] of snapshots) {
    if (snap.expiresAt <= now) snapshots.delete(token);
  }
  while (snapshots.size >= MAX_SNAPSHOTS) snapshots.delete(snapshots.keys().next().value);
}

async function insertRow(tx, table, row) {
  const columns = Object.keys(row);
  await tx.run(
    `INSERT INTO ${table} (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`,
    ...columns.map((c) => row[c])
  );
}

/** Deletes the anime and returns an undo token, or null when it is not this user's. */
export async function deleteAnimeWithUndo(animeId, userId) {
  const snapshot = await db.transaction(async (tx) => {
    const anime = await tx.get('SELECT * FROM anime WHERE id = ? AND user_id = ?', animeId, userId);
    if (!anime) return null;
    const children = [];
    for (const [table, column] of CASCADE_TABLES) {
      const rows = await tx.all(`SELECT * FROM ${table} WHERE ${column} = ?`, animeId);
      if (rows.length) children.push({ table, rows });
    }
    const detached = [];
    for (const [table, column] of DETACHED_TABLES) {
      const rows = await tx.all(`SELECT id FROM ${table} WHERE ${column} = ?`, animeId);
      if (rows.length) detached.push({ table, column, ids: rows.map((r) => r.id) });
    }
    await tx.run('DELETE FROM anime WHERE id = ? AND user_id = ?', animeId, userId);
    return { anime, children, detached };
  });
  if (!snapshot) return null;

  prune();
  const token = crypto.randomBytes(24).toString('hex');
  snapshots.set(token, { ...snapshot, userId, expiresAt: Date.now() + UNDO_TTL_MS });
  return token;
}

/** Restores a deletion. Returns { status, id? , error? } for the route to relay. */
export async function restoreDeletedAnime(token, userId) {
  prune();
  const snap = snapshots.get(token);
  if (!snap || snap.userId !== userId) {
    return { status: 410, error: 'This delete can no longer be undone.' };
  }
  // Claim before awaiting so a double-clicked Undo cannot insert twice.
  snapshots.delete(token);
  try {
    return await db.transaction(async (tx) => {
      const clash = await tx.get(
        'SELECT id FROM anime WHERE user_id = ? AND LOWER(title) = LOWER(?)',
        userId,
        snap.anime.title
      );
      if (clash) {
        return { status: 409, error: `"${snap.anime.title}" was added again, so the old copy was not restored.` };
      }
      await insertRow(tx, 'anime', snap.anime);
      for (const { table, rows } of snap.children) {
        for (const row of rows) await insertRow(tx, table, row);
      }
      for (const { table, column, ids } of snap.detached) {
        for (const id of ids) {
          await tx.run(`UPDATE ${table} SET ${column} = ? WHERE id = ?`, snap.anime.id, id);
        }
      }
      return { status: 200, id: Number(snap.anime.id) };
    });
  } catch (err) {
    snapshots.set(token, snap); // keep the undo available for a retry
    throw err;
  }
}
