// Rewatch sessions. They never change the show's own progress, rating or notes.
import db from './db.js';

export function listSessions(animeId) {
  return db.prepare('SELECT * FROM watch_sessions WHERE anime_id = ? ORDER BY number').all(animeId);
}

/** Starts a rewatch. Repeating the call while one is open returns that one. */
export function startRewatch(anime) {
  return db.transaction(() => {
    const sessions = listSessions(anime.id);
    const open = sessions.find((s) => s.is_open);
    if (open) return open;
    const add = db.prepare(
      'INSERT INTO watch_sessions (anime_id, number, started_at, is_open, episodes_watched) VALUES (?, ?, ?, ?, ?)'
    );
    // Keep the first viewing as its own record. Its dates are unknown, so none are invented.
    if (!sessions.length) add.run(anime.id, 1, null, 0, anime.episodes_watched || 0);
    add.run(anime.id, (sessions.at(-1)?.number || 1) + 1, new Date().toISOString(), 1, 0);
    return listSessions(anime.id).at(-1);
  })();
}

export function updateSession(animeId, id, { episodes_watched, rating, notes, finished }) {
  const s = listSessions(animeId).find((x) => x.id === id);
  if (!s) return null;
  if (episodes_watched !== undefined && !(Number.isInteger(episodes_watched) && episodes_watched >= 0)) {
    throw new RangeError('episodes_watched must be a whole number, 0 or more');
  }
  if (rating != null && !(typeof rating === 'number' && rating >= 1 && rating <= 10)) {
    throw new RangeError('rating must be from 1 to 10');
  }
  db.prepare(
    'UPDATE watch_sessions SET episodes_watched = ?, rating = ?, notes = ?, is_open = ?, finished_at = ? WHERE id = ?'
  ).run(
    episodes_watched ?? s.episodes_watched,
    rating === undefined ? s.rating : rating,
    notes === undefined ? s.notes : String(notes).slice(0, 5000),
    finished ? 0 : s.is_open,
    finished && s.is_open ? new Date().toISOString() : s.finished_at,
    id
  );
  return listSessions(animeId).find((x) => x.id === id);
}
