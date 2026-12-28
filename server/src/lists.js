import db, { safeJsonParse, getAllAnimeForUser } from './db.js';

/**
 * Evaluates a Smart List rule object against a hydrated user anime library.
 * Supported rules: status, genres[], format, minRating, maxEpisodes, minEpisodes,
 * onlyLocalMedia, onlyDubbed, onlyRewatched, tier, searchText, airingStatus.
 */
export function evaluateSmartList(animeList, rules = {}) {
  return animeList.filter((a) => {
    if (rules.status && rules.status !== 'all' && a.watch_status !== rules.status) return false;
    if (rules.tier && rules.tier !== 'all' && a.tier !== rules.tier) return false;
    if (rules.format && rules.format !== 'all' && String(a.format || '').toUpperCase() !== String(rules.format).toUpperCase()) return false;
    if (rules.airingStatus && rules.airingStatus !== 'all' && a.airing_status !== rules.airingStatus) return false;
    if (rules.minRating && Number(a.personal_rating || a.weighted_score || 0) < Number(rules.minRating)) return false;
    if (rules.maxEpisodes && (!a.episodes_total || Number(a.episodes_total) > Number(rules.maxEpisodes))) return false;
    if (rules.minEpisodes && (!a.episodes_total || Number(a.episodes_total) < Number(rules.minEpisodes))) return false;
    if ((rules.onlyLocalMedia || rules.availableLocally) && !(a.plex_available || a.jellyfin_available || a.emby_available)) return false;
    if ((rules.onlyDubbed || rules.dubOnly) && (a.effective_dub_status || a.dub_status) !== 'available') return false;
    if ((rules.onlyRewatched || rules.rewatchedOnly) && Number(a.rewatch_count || 0) <= 0) return false;
    if (Array.isArray(rules.genres) && rules.genres.length > 0) {
      const aGenres = new Set((a.genres || []).map((g) => String(g).toLowerCase()));
      if (!rules.genres.every((g) => aGenres.has(String(g).toLowerCase()))) return false;
    }
    if (rules.searchText && String(rules.searchText).trim()) {
      const q = String(rules.searchText).trim().toLowerCase();
      const hay = `${a.title} ${(a.alt_titles || []).join(' ')} ${a.personal_notes || ''} ${a.liked_summary || ''} ${(a.user_tags || []).join(' ')}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

export async function getListsForUser(userId) {
  const [lists, items, allAnime] = await Promise.all([
    db.all('SELECT * FROM custom_lists WHERE user_id = ? ORDER BY sort_order ASC, id ASC', userId),
    db.all(
      `SELECT cli.list_id, cli.anime_id, cli.position, cli.note, cli.added_at
       FROM custom_list_items cli
       JOIN custom_lists cl ON cl.id = cli.list_id
       WHERE cl.user_id = ?
       ORDER BY cli.position ASC, cli.id ASC`,
      userId
    ),
    getAllAnimeForUser(userId),
  ]);

  const itemsByList = new Map();
  for (const it of items) {
    const lid = Number(it.list_id);
    if (!itemsByList.has(lid)) itemsByList.set(lid, []);
    itemsByList.get(lid).push({
      anime_id: Number(it.anime_id),
      position: Number(it.position || 0),
      note: it.note || '',
      added_at: it.added_at,
    });
  }

  return lists.map((l) => {
    const id = Number(l.id);
    const isSmart = Boolean(l.is_smart);
    const smartRules = safeJsonParse(l.smart_rules_json, {});
    const manualItems = itemsByList.get(id) || [];
    const matchedIds = isSmart
      ? evaluateSmartList(allAnime, smartRules).map((a) => a.id)
      : manualItems.map((m) => m.anime_id);
    return {
      id,
      user_id: Number(l.user_id),
      name: l.name,
      description: l.description || '',
      icon: l.icon || 'bookmark',
      color: l.color || 'violet',
      is_smart: isSmart,
      smart_rules: smartRules,
      sort_order: Number(l.sort_order || 0),
      anime_ids: matchedIds,
      item_ids: matchedIds,
      item_count: matchedIds.length,
      created_at: l.created_at,
      updated_at: l.updated_at,
    };
  });
}

export async function createCustomList(userId, payload) {
  const name = String(payload?.name || '').trim().slice(0, 80);
  if (!name) throw new Error('List name is required.');
  const id = await db.insertReturningId(
    `INSERT INTO custom_lists (user_id, name, description, icon, color, is_smart, smart_rules_json)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    userId,
    name,
    String(payload?.description || '').trim().slice(0, 300),
    String(payload?.icon || 'bookmark').slice(0, 32),
    String(payload?.color || 'violet').slice(0, 32),
    payload?.is_smart ? 1 : 0,
    JSON.stringify(payload?.smart_rules && typeof payload.smart_rules === 'object' ? payload.smart_rules : {})
  );
  const all = await getListsForUser(userId);
  return all.find((l) => l.id === id);
}

export async function updateCustomList(userId, listId, payload) {
  const existing = await db.get('SELECT * FROM custom_lists WHERE id = ? AND user_id = ?', Number(listId), userId);
  if (!existing) return null;
  await db.run(
    `UPDATE custom_lists SET
       name = ?, description = ?, icon = ?, color = ?, is_smart = ?, smart_rules_json = ?, updated_at = datetime('now')
     WHERE id = ? AND user_id = ?`,
    payload?.name !== undefined ? String(payload.name).trim().slice(0, 80) || existing.name : existing.name,
    payload?.description !== undefined ? String(payload.description).trim().slice(0, 300) : existing.description,
    payload?.icon !== undefined ? String(payload.icon).slice(0, 32) : existing.icon,
    payload?.color !== undefined ? String(payload.color).slice(0, 32) : existing.color,
    payload?.is_smart !== undefined ? (payload.is_smart ? 1 : 0) : existing.is_smart,
    payload?.smart_rules !== undefined ? JSON.stringify(payload.smart_rules || {}) : existing.smart_rules_json,
    Number(listId),
    userId
  );
  const all = await getListsForUser(userId);
  return all.find((l) => l.id === Number(listId));
}

export async function deleteCustomList(userId, listId) {
  const res = await db.run('DELETE FROM custom_lists WHERE id = ? AND user_id = ?', Number(listId), userId);
  return res.changes > 0;
}

export async function addAnimeToList(userId, listId, animeIds = []) {
  const list = await db.get('SELECT * FROM custom_lists WHERE id = ? AND user_id = ?', Number(listId), userId);
  if (!list) throw new Error('List not found.');
  if (list.is_smart) throw new Error('Smart lists populate automatically based on rules.');
  const ids = [...new Set((Array.isArray(animeIds) ? animeIds : [animeIds]).map(Number).filter((n) => n > 0))];
  let added = 0;
  await db.transaction(async (tx) => {
    for (const aid of ids) {
      const owned = await tx.get('SELECT id FROM anime WHERE id = ? AND user_id = ?', aid, userId);
      if (!owned) continue;
      const r = await tx.run(
        `INSERT INTO custom_list_items (list_id, anime_id, position)
         VALUES (?, ?, 0) ON CONFLICT(list_id, anime_id) DO NOTHING`,
        Number(listId),
        aid
      );
      if (r.changes > 0) added += 1;
    }
  });
  return { ok: true, added };
}

export async function removeAnimeFromList(userId, listId, animeId) {
  const list = await db.get('SELECT id FROM custom_lists WHERE id = ? AND user_id = ?', Number(listId), userId);
  if (!list) return false;
  const res = await db.run(
    'DELETE FROM custom_list_items WHERE list_id = ? AND anime_id = ?',
    Number(listId),
    Number(animeId)
  );
  return res.changes > 0;
}

/**
 * Bulk anime operations (status, tier, addToList, addTag, delete) inside one atomic transaction.
 */
export async function executeBulkAnimeAction(userId, { animeIds = [], action, value = null }) {
  const ids = [...new Set((Array.isArray(animeIds) ? animeIds : []).map(Number).filter((n) => n > 0))];
  if (!ids.length) throw new Error('Select at least one anime.');

  const allowedStatuses = ['wishlist', 'watching', 'completed', 'on_hold', 'dropped'];
  const allowedTiers = ['S', 'A+', 'A', 'B', 'C', 'DROPPED', null, ''];
  let affected = 0;

  if (action === 'add_to_list') {
    const res = await addAnimeToList(userId, Number(value), ids);
    return { ok: true, action, affected: res.added };
  }

  await db.transaction(async (tx) => {
    for (const id of ids) {
      const row = await tx.get('SELECT * FROM anime WHERE id = ? AND user_id = ?', id, userId);
      if (!row) continue;

      if (action === 'set_status') {
        if (!allowedStatuses.includes(value)) throw new Error(`Invalid status: ${value}`);
        await tx.run(
          `UPDATE anime SET
             watch_status = ?,
             date_completed = CASE WHEN ? = 'completed' THEN COALESCE(date_completed, datetime('now')) ELSE date_completed END,
             updated_at = datetime('now')
           WHERE id = ? AND user_id = ?`,
          value,
          value,
          id,
          userId
        );
        affected += 1;
      } else if (action === 'set_tier') {
        if (!allowedTiers.includes(value)) throw new Error(`Invalid tier: ${value}`);
        const nextTier = value || null;
        await tx.run(
          `UPDATE anime SET tier = ?, updated_at = datetime('now') WHERE id = ? AND user_id = ?`,
          nextTier,
          id,
          userId
        );
        affected += 1;
      } else if (action === 'add_tag') {
        const tag = String(value || '').trim().slice(0, 40);
        if (!tag) throw new Error('Tag text is required.');
        const existingTags = safeJsonParse(row.user_tags, []);
        if (!existingTags.includes(tag)) {
          existingTags.push(tag);
          await tx.run(
            `UPDATE anime SET user_tags = ?, updated_at = datetime('now') WHERE id = ? AND user_id = ?`,
            JSON.stringify(existingTags),
            id,
            userId
          );
          affected += 1;
        }
      } else if (action === 'delete') {
        const r = await tx.run('DELETE FROM anime WHERE id = ? AND user_id = ?', id, userId);
        if (r.changes > 0) affected += 1;
      } else {
        throw new Error(`Unsupported bulk action "${action}".`);
      }
    }
  });

  return { ok: true, action, affected };
}

/**
 * Completion Goals & Watch Reminders with live real-data progress calculation.
 */
export async function getGoalsWithProgress(userId) {
  const [goals, animeList] = await Promise.all([
    db.all('SELECT * FROM user_goals WHERE user_id = ? ORDER BY id DESC', userId),
    getAllAnimeForUser(userId),
  ]);

  return goals.map((g) => {
    const targetYear = g.year ? Number(g.year) : null;
    const filtered = animeList.filter((a) => {
      if (!targetYear) return true;
      const dt = a.date_completed || a.updated_at || a.date_added;
      return dt && String(dt).startsWith(String(targetYear));
    });

    let current = 0;
    if (g.goal_type === 'episodes_watched') {
      current = filtered.reduce((s, a) => s + Number(a.episodes_watched || 0), 0);
    } else if (g.goal_type === 'rewatches') {
      current = filtered.reduce((s, a) => s + Number(a.rewatch_count || 0), 0);
    } else {
      current = filtered.filter((a) => a.watch_status === 'completed').length;
    }

    const target = Math.max(1, Number(g.target_value || 1));
    const percent = Math.min(100, Math.round((current / target) * 100));
    return {
      ...g,
      id: Number(g.id),
      target_value: target,
      current_value: current,
      percent,
      progress_pct: percent,
      achieved: current >= target,
    };
  });
}

export async function createGoal(userId, payload) {
  const title = String(payload?.title || '').trim().slice(0, 120);
  if (!title) throw new Error('Goal title is required.');
  const allowedTypes = ['anime_completed', 'episodes_watched', 'rewatches'];
  const goalType = allowedTypes.includes(payload?.goal_type) ? payload.goal_type : 'anime_completed';
  const targetValue = Math.max(1, Math.min(10000, Math.round(Number(payload?.target_value) || 12)));

  const id = await db.insertReturningId(
    `INSERT INTO user_goals (user_id, title, goal_type, target_value, year, season, deadline)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    userId,
    title,
    goalType,
    targetValue,
    payload?.year ? Number(payload.year) : new Date().getFullYear(),
    payload?.season ? String(payload.season).toUpperCase().slice(0, 12) : null,
    payload?.deadline ? String(payload.deadline).slice(0, 32) : null
  );
  const all = await getGoalsWithProgress(userId);
  return all.find((g) => g.id === id);
}

export async function deleteGoal(userId, goalId) {
  const res = await db.run('DELETE FROM user_goals WHERE id = ? AND user_id = ?', Number(goalId), userId);
  return res.changes > 0;
}
