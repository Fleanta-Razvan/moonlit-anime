import crypto from 'crypto';
import db, { getAnimeByIdForUser, getAppConfig, safeJsonParse } from '../db.js';
import { addAnimeToList, removeAnimeFromList } from '../lists.js';
import { createJournalEntry } from '../journal.js';
import { sendNotification } from '../integrations/notifications.js';
import { triggerMediaServerRefresh, requestAnimeViaArr } from '../integrations/arr.js';
import { APP_EVENTS, registerEventSubscriber, emitAppEvent } from '../events/bus.js';

const MAX_AUTOMATION_DEPTH = 2;

export const AUTOMATION_TRIGGERS = [
  { id: APP_EVENTS.ANIME_ADDED, label: 'Anime Added', category: 'Library', description: 'Fires when an anime is added to your library.' },
  { id: APP_EVENTS.ANIME_STATUS_CHANGED, label: 'Watch Status Changed', category: 'Library', description: 'Fires when an anime moves to watching, completed, dropped, etc.' },
  { id: APP_EVENTS.ANIME_RATED, label: 'Anime Rated', category: 'Ratings', description: 'Fires when you give or update an anime rating or tier.' },
  { id: APP_EVENTS.EPISODE_WATCHED, label: 'Episode Watched', category: 'Tracking', description: 'Fires when episode progress increases.' },
  { id: APP_EVENTS.EPISODE_RATED, label: 'Episode Rated', category: 'Ratings', description: 'Fires when you rate an individual episode.' },
  { id: APP_EVENTS.AIRING_RELEASED, label: 'New Episode Aired', category: 'Calendar', description: 'Fires when a tracked airing episode releases.' },
  { id: APP_EVENTS.MEDIA_AVAILABLE, label: 'Media Available Locally', category: 'Media Server', description: 'Fires when Plex/Jellyfin/Emby indexes playable media.' },
  { id: APP_EVENTS.DOWNLOAD_COMPLETED, label: 'Download Completed', category: 'Acquisition', description: 'Fires when Sonarr/Radarr completes a download.' },
  { id: APP_EVENTS.RECOMMENDATION_FEEDBACK, label: 'Recommendation Feedback Given', category: 'AI', description: 'Fires when you rate or reject a recommendation.' },
  { id: APP_EVENTS.IMPORT_COMPLETED, label: 'Import Completed', category: 'Data', description: 'Fires after a library import finishes.' },
  { id: APP_EVENTS.DIARY_CREATED, label: 'Diary Entry Created', category: 'Diary', description: 'Fires when a new personal diary entry is saved.' },
  { id: APP_EVENTS.SCHEDULE_TICK, label: 'Scheduled Trigger', category: 'Schedule', description: 'Fires on a manual or scheduled check.' },
];

export const AUTOMATION_CONDITIONS = [
  { id: 'rating', label: 'Personal Rating', operators: ['>=', '<=', '==', '>'], valueType: 'number' },
  { id: 'status', label: 'Watch Status', operators: ['==', '!='], valueType: 'select', options: ['wishlist', 'watching', 'completed', 'on_hold', 'dropped'] },
  { id: 'genre', label: 'Genre', operators: ['includes', 'excludes'], valueType: 'text' },
  { id: 'tag', label: 'User Tag', operators: ['includes', 'excludes'], valueType: 'text' },
  { id: 'rec_score', label: 'Recommendation Match %', operators: ['>=', '<='], valueType: 'number' },
  { id: 'media_available', label: 'Available on Plex/Jellyfin', operators: ['is'], valueType: 'boolean' },
  { id: 'time_window', label: 'Hour of Day (UTC)', operators: ['between'], valueType: 'text' },
  { id: 'in_list', label: 'In Custom List ID', operators: ['==', '!='], valueType: 'number' },
];

export const AUTOMATION_ACTIONS = [
  { id: 'add_to_list', label: 'Add to Custom List', requiresPermission: 'user', params: ['listId'] },
  { id: 'remove_from_list', label: 'Remove from Custom List', requiresPermission: 'user', params: ['listId'] },
  { id: 'change_status', label: 'Change Watch Status', requiresPermission: 'user', params: ['status'] },
  { id: 'add_tag', label: 'Add Tag', requiresPermission: 'user', params: ['tag'] },
  { id: 'create_diary_entry', label: 'Create Diary Prompt / Entry', requiresPermission: 'user', params: ['title', 'body', 'isMilestone'] },
  { id: 'send_notification', label: 'Send Notification', requiresPermission: 'user', params: ['title', 'message'] },
  { id: 'refresh_metadata', label: 'Queue Metadata Refresh', requiresPermission: 'user', params: [] },
  { id: 'trigger_media_scan', label: 'Trigger Media Server Refresh', requiresPermission: 'admin', params: [] },
  { id: 'request_acquisition', label: 'Request in Sonarr / Radarr', requiresPermission: 'arr', params: [] },
  { id: 'update_preferences', label: 'Add Taste Preference Signal', requiresPermission: 'user', params: ['tag'] },
];

export const STARTER_TEMPLATES = [
  {
    key: 'high-rated-milestone-diary',
    name: 'Masterpiece Diary Milestone',
    description: 'When an anime is rated >= 9, tag it as "favorite" and create a private milestone diary entry.',
    trigger_type: APP_EVENTS.ANIME_RATED,
    conditions: { combinator: 'AND', rules: [{ type: 'rating', operator: '>=', value: 9 }] },
    actions: [
      { type: 'add_tag', config: { tag: 'favorite' } },
      { type: 'create_diary_entry', config: { title: 'Masterpiece Milestone', body: 'Rated 9+ — capture why this anime resonated!', isMilestone: true } },
    ],
    cooldown_sec: 60,
  },
  {
    key: 'episode-media-ready-notify',
    name: 'Notify When Episode Is Playable Locally',
    description: 'When media becomes available on Plex/Jellyfin for a Watching anime, send a notification.',
    trigger_type: APP_EVENTS.MEDIA_AVAILABLE,
    conditions: { combinator: 'AND', rules: [{ type: 'status', operator: '==', value: 'watching' }] },
    actions: [
      { type: 'send_notification', config: { title: 'New Episode Ready to Watch', message: '{{title}} is now indexed and playable locally!' } },
    ],
    cooldown_sec: 120,
  },
  {
    key: 'completed-reflection-tag',
    name: 'Completion Reflection Reminder',
    description: 'When an anime status changes to completed, create a diary reflection entry.',
    trigger_type: APP_EVENTS.ANIME_STATUS_CHANGED,
    conditions: { combinator: 'AND', rules: [{ type: 'status', operator: '==', value: 'completed' }] },
    actions: [
      { type: 'create_diary_entry', config: { title: 'Finished {{title}}', body: 'Completed series — record final thoughts and favorite moments.', isMilestone: true } },
    ],
    cooldown_sec: 60,
  },
  {
    key: 'romance-wishlist-tag',
    name: 'Auto-Tag Romance Additions',
    description: 'When a Romance anime is added, automatically apply the "cozy-romance" tag.',
    trigger_type: APP_EVENTS.ANIME_ADDED,
    conditions: { combinator: 'AND', rules: [{ type: 'genre', operator: 'includes', value: 'Romance' }] },
    actions: [{ type: 'add_tag', config: { tag: 'cozy-romance' } }],
    cooldown_sec: 0,
  },
  {
    key: 'download-complete-refresh',
    name: 'Refresh Media Server After Download (Admin)',
    description: 'When a Sonarr/Radarr download completes, trigger a media library refresh and notify.',
    trigger_type: APP_EVENTS.DOWNLOAD_COMPLETED,
    conditions: { combinator: 'AND', rules: [] },
    actions: [
      { type: 'trigger_media_scan', config: {} },
      { type: 'send_notification', config: { title: 'Download Ready', message: 'Finished downloading {{title}} and triggered library refresh.' } },
    ],
    cooldown_sec: 180,
  },
];

const VALID_TRIGGER_SET = new Set(AUTOMATION_TRIGGERS.map((t) => t.id));
const VALID_ACTION_SET = new Set(AUTOMATION_ACTIONS.map((a) => a.id));
let engineInitialized = false;

function hydrateWorkflow(row) {
  if (!row) return null;
  return {
    id: Number(row.id),
    user_id: Number(row.user_id),
    name: row.name,
    description: row.description || '',
    enabled: Boolean(row.enabled),
    is_draft: Boolean(row.is_draft),
    trigger_type: row.trigger_type,
    trigger_config: safeJsonParse(row.trigger_config_json, {}),
    conditions: safeJsonParse(row.conditions_json, { combinator: 'AND', rules: [] }),
    actions: safeJsonParse(row.actions_json, []),
    graph: safeJsonParse(row.graph_json, {}),
    cooldown_sec: Number(row.cooldown_sec || 0),
    run_count: Number(row.run_count || 0),
    last_run_at: row.last_run_at || null,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

function interpolateTemplate(str, ctx) {
  return String(str || '')
    .replace(/\{\{title\}\}/gi, ctx.anime?.title || ctx.payload?.title || 'Anime')
    .replace(/\{\{status\}\}/gi, ctx.anime?.watch_status || ctx.payload?.watchStatus || '')
    .replace(/\{\{rating\}\}/gi, String(ctx.rating ?? ''))
    .replace(/\{\{episode\}\}/gi, String(ctx.payload?.episodeNumber ?? ctx.anime?.episodes_watched ?? ''));
}

export async function listWorkflows(userId) {
  const rows = await db.all(
    'SELECT * FROM automation_workflows WHERE user_id = ? ORDER BY updated_at DESC, id DESC',
    userId
  );
  return rows.map(hydrateWorkflow);
}

export async function createWorkflow(userId, payload = {}) {
  const name = String(payload.name || '').trim().slice(0, 100);
  if (!name) throw new Error('Workflow name is required.');
  const triggerType = String(payload.trigger_type || '');
  if (!VALID_TRIGGER_SET.has(triggerType)) {
    throw new Error(`Unsupported trigger_type: ${triggerType}`);
  }
  const actions = Array.isArray(payload.actions) ? payload.actions : [];
  for (const a of actions) {
    if (!a || !VALID_ACTION_SET.has(a.type)) {
      throw new Error(`Unsupported action type: ${a?.type || 'unknown'}`);
    }
  }
  const conditions =
    payload.conditions && typeof payload.conditions === 'object'
      ? {
          combinator: String(payload.conditions.combinator || 'AND').toUpperCase() === 'OR' ? 'OR' : 'AND',
          rules: Array.isArray(payload.conditions.rules) ? payload.conditions.rules : [],
        }
      : { combinator: 'AND', rules: [] };

  const id = await db.insertReturningId(
    `INSERT INTO automation_workflows (
       user_id, name, description, enabled, is_draft, trigger_type, trigger_config_json,
       conditions_json, actions_json, graph_json, cooldown_sec
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    userId,
    name,
    String(payload.description || '').trim().slice(0, 400),
    payload.enabled && !payload.is_draft ? 1 : 0,
    payload.is_draft ? 1 : 0,
    triggerType,
    JSON.stringify(payload.trigger_config || {}),
    JSON.stringify(conditions),
    JSON.stringify(actions),
    JSON.stringify(payload.graph || {}),
    Math.max(0, Math.min(86400, Number(payload.cooldown_sec || 0)))
  );
  return hydrateWorkflow(await db.get('SELECT * FROM automation_workflows WHERE id = ?', id));
}

export async function updateWorkflow(userId, workflowId, patch = {}) {
  const existing = await db.get(
    'SELECT * FROM automation_workflows WHERE id = ? AND user_id = ?',
    Number(workflowId),
    userId
  );
  if (!existing) return null;

  const nextTrigger = patch.trigger_type !== undefined ? String(patch.trigger_type) : existing.trigger_type;
  if (!VALID_TRIGGER_SET.has(nextTrigger)) throw new Error(`Unsupported trigger_type: ${nextTrigger}`);

  let nextActionsJson = existing.actions_json;
  if (patch.actions !== undefined) {
    const actions = Array.isArray(patch.actions) ? patch.actions : [];
    for (const a of actions) {
      if (!a || !VALID_ACTION_SET.has(a.type)) throw new Error(`Unsupported action type: ${a?.type}`);
    }
    nextActionsJson = JSON.stringify(actions);
  }

  const nextIsDraft = patch.is_draft !== undefined ? (patch.is_draft ? 1 : 0) : existing.is_draft;
  const nextEnabled =
    nextIsDraft === 1 ? 0 : patch.enabled !== undefined ? (patch.enabled ? 1 : 0) : existing.enabled;

  await db.run(
    `UPDATE automation_workflows SET
       name = ?, description = ?, enabled = ?, is_draft = ?, trigger_type = ?,
       trigger_config_json = ?, conditions_json = ?, actions_json = ?, graph_json = ?,
       cooldown_sec = ?, updated_at = datetime('now')
     WHERE id = ? AND user_id = ?`,
    patch.name !== undefined ? String(patch.name).trim().slice(0, 100) || existing.name : existing.name,
    patch.description !== undefined ? String(patch.description).trim().slice(0, 400) : existing.description,
    nextEnabled,
    nextIsDraft,
    nextTrigger,
    patch.trigger_config !== undefined ? JSON.stringify(patch.trigger_config || {}) : existing.trigger_config_json,
    patch.conditions !== undefined ? JSON.stringify(patch.conditions || { combinator: 'AND', rules: [] }) : existing.conditions_json,
    nextActionsJson,
    patch.graph !== undefined ? JSON.stringify(patch.graph || {}) : existing.graph_json,
    patch.cooldown_sec !== undefined ? Math.max(0, Math.min(86400, Number(patch.cooldown_sec || 0))) : existing.cooldown_sec,
    Number(workflowId),
    userId
  );
  return hydrateWorkflow(await db.get('SELECT * FROM automation_workflows WHERE id = ?', Number(workflowId)));
}

export async function deleteWorkflow(userId, workflowId) {
  const res = await db.run(
    'DELETE FROM automation_workflows WHERE id = ? AND user_id = ?',
    Number(workflowId),
    userId
  );
  return res.changes > 0;
}

export async function listExecutions(userId, { workflowId = null, limit = 50 } = {}) {
  const safeLimit = Math.min(200, Math.max(1, Number(limit) || 50));
  const rows = workflowId
    ? await db.all(
        `SELECT e.*, w.name AS workflow_name
         FROM automation_executions e
         JOIN automation_workflows w ON w.id = e.workflow_id
         WHERE e.user_id = ? AND e.workflow_id = ?
         ORDER BY e.id DESC LIMIT ?`,
        userId,
        Number(workflowId),
        safeLimit
      )
    : await db.all(
        `SELECT e.*, w.name AS workflow_name
         FROM automation_executions e
         JOIN automation_workflows w ON w.id = e.workflow_id
         WHERE e.user_id = ?
         ORDER BY e.id DESC LIMIT ?`,
        userId,
        safeLimit
      );
  return rows.map((r) => ({
    id: Number(r.id),
    workflow_id: Number(r.workflow_id),
    workflow_name: r.workflow_name,
    trigger_event: r.trigger_event,
    event_id: r.event_id,
    status: r.status,
    depth: Number(r.depth || 0),
    matched_conditions: Boolean(r.matched_conditions),
    actions_log: safeJsonParse(r.actions_log_json, []),
    error: r.error || null,
    duration_ms: Number(r.duration_ms || 0),
    created_at: r.created_at,
  }));
}

function evaluateSingleRule(rule, ctx) {
  if (!rule || typeof rule !== 'object') return true;
  if (rule.combinator && Array.isArray(rule.rules)) {
    return evaluateConditions(rule, ctx).matched;
  }
  const type = String(rule.type || '');
  const op = String(rule.operator || '==');
  const val = rule.value;

  if (type === 'rating') {
    const rating = Number(ctx.rating ?? 0);
    const target = Number(val);
    if (!Number.isFinite(target) || rating <= 0) return false;
    if (op === '>=') return rating >= target;
    if (op === '>') return rating > target;
    if (op === '<=') return rating <= target;
    if (op === '<') return rating < target;
    return rating === target;
  }
  if (type === 'status') {
    const actual = String(ctx.status || '').toLowerCase();
    const expected = String(val || '').toLowerCase();
    return op === '!=' ? actual !== expected : actual === expected;
  }
  if (type === 'genre') {
    const genres = (ctx.anime?.genres || ctx.payload?.genres || []).map((g) => String(g).toLowerCase());
    const needle = String(val || '').trim().toLowerCase();
    const has = genres.includes(needle);
    return op === 'excludes' ? !has : has;
  }
  if (type === 'tag') {
    const tags = (ctx.anime?.user_tags || ctx.payload?.tags || []).map((t) => String(t).toLowerCase());
    const needle = String(val || '').trim().toLowerCase();
    const has = tags.includes(needle);
    return op === 'excludes' ? !has : has;
  }
  if (type === 'rec_score') {
    const score = Number(ctx.payload?.matchScore ?? ctx.payload?.score ?? 0);
    const target = Number(val);
    return op === '<=' ? score <= target : score >= target;
  }
  if (type === 'media_available') {
    const avail = Boolean(
      ctx.anime?.plex_available || ctx.anime?.jellyfin_available || ctx.anime?.emby_available || ctx.payload?.mediaAvailable
    );
    const want = val === true || String(val) === 'true';
    return avail === want;
  }
  if (type === 'time_window') {
    const parts = String(val || '0-23').split('-').map((n) => parseInt(n, 10));
    const hour = new Date().getUTCHours();
    const start = Number.isFinite(parts[0]) ? parts[0] : 0;
    const end = Number.isFinite(parts[1]) ? parts[1] : 23;
    return start <= end ? hour >= start && hour <= end : hour >= start || hour <= end;
  }
  if (type === 'in_list') {
    const targetListId = Number(val);
    const inIt = ctx.listIds.has(targetListId);
    return op === '!=' ? !inIt : inIt;
  }
  return true;
}

export function evaluateConditions(conditionGroup, ctx) {
  const rules = Array.isArray(conditionGroup?.rules) ? conditionGroup.rules : [];
  if (rules.length === 0) {
    return { matched: true, trace: [{ rule: 'none', matched: true }] };
  }
  const combinator = String(conditionGroup?.combinator || 'AND').toUpperCase() === 'OR' ? 'OR' : 'AND';
  const trace = rules.map((r) => ({
    type: r.type || r.combinator || 'rule',
    operator: r.operator || null,
    value: r.value ?? null,
    matched: evaluateSingleRule(r, ctx),
  }));
  const matched = combinator === 'OR' ? trace.some((t) => t.matched) : trace.every((t) => t.matched);
  return { matched, combinator, trace };
}

export async function executeWorkflow(workflow, eventEnvelope, { dryRun = false } = {}) {
  const startMs = Date.now();
  const userId = Number(workflow.user_id);
  const depth = Number(eventEnvelope?.depth || 0);
  const eventId = String(eventEnvelope?.eventId || `evt_${crypto.randomUUID()}`);
  const triggerEvent = String(eventEnvelope?.type || workflow.trigger_type);

  // 1. Strict infinite-loop prevention
  if (depth >= MAX_AUTOMATION_DEPTH || Number(eventEnvelope?.originWorkflowId || 0) === workflow.id) {
    const reason =
      Number(eventEnvelope?.originWorkflowId || 0) === workflow.id
        ? 'Blocked self-triggering workflow recursion.'
        : `Blocked workflow chain exceeding maximum recursion depth (${MAX_AUTOMATION_DEPTH}).`;
    if (!dryRun) {
      await db.run(
        `INSERT INTO automation_executions (
           workflow_id, user_id, trigger_event, event_id, status, depth, matched_conditions,
           actions_log_json, error, duration_ms
         ) VALUES (?, ?, ?, ?, 'loop_blocked', ?, 0, '[]', ?, ?)
         ON CONFLICT(workflow_id, event_id) DO NOTHING`,
        workflow.id,
        userId,
        triggerEvent,
        eventId,
        depth,
        reason,
        Date.now() - startMs
      );
    }
    return { executed: false, status: 'loop_blocked', reason, dryRun, actionsLog: [] };
  }

  // 2. Cooldown guard (skipped on dryRun)
  if (!dryRun && workflow.cooldown_sec > 0 && workflow.last_run_at) {
    const lastMs = Date.parse(workflow.last_run_at);
    if (Number.isFinite(lastMs) && Date.now() - lastMs < workflow.cooldown_sec * 1000) {
      return { executed: false, status: 'cooldown_skipped', dryRun, actionsLog: [] };
    }
  }

  // 3. Idempotency claim on (workflow_id, event_id) before executing real side effects
  if (!dryRun) {
    const claim = await db.run(
      `INSERT INTO automation_executions (
         workflow_id, user_id, trigger_event, event_id, status, depth, matched_conditions, actions_log_json, duration_ms
       ) VALUES (?, ?, ?, ?, 'running', ?, 0, '[]', 0)
       ON CONFLICT(workflow_id, event_id) DO NOTHING`,
      workflow.id,
      userId,
      triggerEvent,
      eventId,
      depth
    );
    if (claim.changes === 0) {
      return { executed: false, status: 'duplicate_event_skipped', dryRun, actionsLog: [] };
    }
  }

  // 4. Hydrate execution context strictly scoped to workflow owner
  const payload = eventEnvelope?.payload || {};
  const animeId = payload.animeId ? Number(payload.animeId) : null;
  const anime = animeId ? await getAnimeByIdForUser(animeId, userId) : null;
  const listRows = anime
    ? await db.all('SELECT list_id FROM custom_list_items WHERE anime_id = ?', anime.id)
    : [];
  const ctx = {
    userId,
    payload,
    anime,
    status: payload.watchStatus || payload.watch_status || anime?.watch_status || '',
    rating:
      payload.rating ??
      payload.personal_rating ??
      anime?.weighted_score ??
      anime?.personal_rating ??
      null,
    listIds: new Set(listRows.map((r) => Number(r.list_id))),
  };

  // 5. Evaluate conditions
  const condResult = evaluateConditions(workflow.conditions, ctx);
  if (!condResult.matched) {
    if (!dryRun) {
      await db.run(
        `UPDATE automation_executions SET status = 'skipped_conditions', matched_conditions = 0, duration_ms = ?
         WHERE workflow_id = ? AND event_id = ?`,
        Date.now() - startMs,
        workflow.id,
        eventId
      );
    }
    return {
      executed: false,
      status: 'skipped_conditions',
      dryRun,
      conditions: condResult,
      actionsLog: [],
    };
  }

  // 6. Execute actions with permission checks & error isolation
  const userRow = await db.get('SELECT id, role FROM users WHERE id = ?', userId);
  const isAdmin = userRow?.role === 'admin';
  const allowArr = isAdmin || (await getAppConfig('allow_non_admin_arr', 'false')) === 'true';

  const actionsLog = [];
  let hadError = false;
  let lastError = null;

  for (const action of workflow.actions || []) {
    const type = String(action?.type || '');
    const cfg = action?.config || {};
    try {
      if (type === 'add_to_list') {
        const listId = Number(cfg.listId);
        if (!listId || !anime) throw new Error('Requires valid listId and target anime.');
        if (dryRun) {
          actionsLog.push({ type, ok: true, simulated: true, detail: `Would add "${anime.title}" to list #${listId}.` });
        } else {
          await addAnimeToList(userId, listId, [anime.id]);
          actionsLog.push({ type, ok: true, detail: `Added "${anime.title}" to list #${listId}.` });
        }
      } else if (type === 'remove_from_list') {
        const listId = Number(cfg.listId);
        if (!listId || !anime) throw new Error('Requires valid listId and target anime.');
        if (dryRun) {
          actionsLog.push({ type, ok: true, simulated: true, detail: `Would remove "${anime.title}" from list #${listId}.` });
        } else {
          await removeAnimeFromList(userId, listId, anime.id);
          actionsLog.push({ type, ok: true, detail: `Removed "${anime.title}" from list #${listId}.` });
        }
      } else if (type === 'change_status') {
        const nextStatus = String(cfg.status || '').toLowerCase();
        if (!['wishlist', 'watching', 'completed', 'on_hold', 'dropped'].includes(nextStatus) || !anime) {
          throw new Error('Requires valid status and target anime.');
        }
        if (dryRun) {
          actionsLog.push({ type, ok: true, simulated: true, detail: `Would change "${anime.title}" status to "${nextStatus}".` });
        } else {
          await db.run(
            `UPDATE anime SET watch_status = ?, updated_at = datetime('now') WHERE id = ? AND user_id = ?`,
            nextStatus,
            anime.id,
            userId
          );
          actionsLog.push({ type, ok: true, detail: `Changed "${anime.title}" status to "${nextStatus}".` });
          emitAppEvent(APP_EVENTS.ANIME_STATUS_CHANGED, {
            userId,
            depth: depth + 1,
            originWorkflowId: workflow.id,
            payload: { animeId: anime.id, title: anime.title, watchStatus: nextStatus },
          }).catch(() => {});
        }
      } else if (type === 'add_tag' || type === 'update_preferences') {
        const cleanTag = String(cfg.tag || '').trim().toLowerCase().slice(0, 32);
        if (!cleanTag || !anime) throw new Error('Requires tag and target anime.');
        if (dryRun) {
          actionsLog.push({ type, ok: true, simulated: true, detail: `Would add tag "#${cleanTag}" to "${anime.title}".` });
        } else {
          const tags = [...new Set([...(anime.user_tags || []), cleanTag])];
          await db.run(
            `UPDATE anime SET user_tags = ?, updated_at = datetime('now') WHERE id = ? AND user_id = ?`,
            JSON.stringify(tags),
            anime.id,
            userId
          );
          actionsLog.push({ type, ok: true, detail: `Added tag "#${cleanTag}" to "${anime.title}".` });
        }
      } else if (type === 'create_diary_entry') {
        const title = interpolateTemplate(cfg.title || 'Automation Reflection', ctx);
        const body = interpolateTemplate(cfg.body || 'Logged by automation workflow.', ctx);
        if (dryRun) {
          actionsLog.push({ type, ok: true, simulated: true, detail: `Would create private diary entry "${title}".` });
        } else {
          const entry = await createJournalEntry(userId, {
            anime_id: anime?.id || null,
            title,
            body,
            entry_type: cfg.isMilestone ? 'milestone' : 'reflection',
            is_milestone: Boolean(cfg.isMilestone),
            is_private: true,
          });
          actionsLog.push({ type, ok: true, detail: `Created diary entry #${entry.id}: "${title}".` });
        }
      } else if (type === 'send_notification') {
        const title = interpolateTemplate(cfg.title || workflow.name, ctx);
        const message = interpolateTemplate(cfg.message || 'Automation triggered.', ctx);
        if (dryRun) {
          actionsLog.push({ type, ok: true, simulated: true, detail: `Would send notification "${title}": ${message}` });
        } else {
          const res = await sendNotification({
            title,
            message,
            dedupeKey: `wf:${workflow.id}:${eventId}`,
            eventType: 'automation_notification',
          });
          actionsLog.push({ type, ok: true, detail: `Notification processed (${res?.sent ? 'sent' : 'recorded/skipped'}).` });
        }
      } else if (type === 'refresh_metadata') {
        if (!anime) throw new Error('Requires target anime.');
        if (dryRun) {
          actionsLog.push({ type, ok: true, simulated: true, detail: `Would mark "${anime.title}" for metadata refresh.` });
        } else {
          await db.run('UPDATE anime SET is_enriched = 0 WHERE id = ? AND user_id = ?', anime.id, userId);
          actionsLog.push({ type, ok: true, detail: `Marked "${anime.title}" for metadata refresh.` });
        }
      } else if (type === 'trigger_media_scan') {
        if (!isAdmin) throw new Error('PermissionDenied: trigger_media_scan requires administrator privileges.');
        if (dryRun) {
          actionsLog.push({ type, ok: true, simulated: true, detail: 'Would trigger configured media-server library refresh.' });
        } else {
          const res = await triggerMediaServerRefresh({ userId });
          actionsLog.push({ type, ok: true, detail: `Media refresh invoked (${res?.triggered?.length || 0} servers).` });
        }
      } else if (type === 'request_acquisition') {
        if (!allowArr) throw new Error('PermissionDenied: Sonarr/Radarr acquisition is restricted by administrator.');
        if (!anime) throw new Error('Requires target anime.');
        if (dryRun) {
          actionsLog.push({ type, ok: true, simulated: true, detail: `Would request "${anime.title}" in Sonarr/Radarr.` });
        } else {
          await requestAnimeViaArr(anime, { monitor: true, searchForMissing: true });
          actionsLog.push({ type, ok: true, detail: `Requested "${anime.title}" via Sonarr/Radarr.` });
        }
      } else {
        throw new Error(`Unknown action type: ${type}`);
      }
    } catch (err) {
      hadError = true;
      lastError = String(err?.message || err).slice(0, 400);
      actionsLog.push({ type, ok: false, error: lastError });
    }
  }

  const finalStatus = hadError ? 'partial_error' : 'ok';
  const durationMs = Date.now() - startMs;

  if (!dryRun) {
    await db.run(
      `UPDATE automation_executions
       SET status = ?, matched_conditions = 1, actions_log_json = ?, error = ?, duration_ms = ?
       WHERE workflow_id = ? AND event_id = ?`,
      finalStatus,
      JSON.stringify(actionsLog),
      lastError,
      durationMs,
      workflow.id,
      eventId
    );
    await db.run(
      `UPDATE automation_workflows SET run_count = run_count + 1, last_run_at = datetime('now') WHERE id = ?`,
      workflow.id
    );
  }

  return {
    executed: true,
    status: finalStatus,
    dryRun,
    conditions: condResult,
    actionsLog,
    error: lastError,
    durationMs,
  };
}

export async function testWorkflowDryRun(userId, workflowId, samplePayload = {}) {
  const row = await db.get(
    'SELECT * FROM automation_workflows WHERE id = ? AND user_id = ?',
    Number(workflowId),
    userId
  );
  if (!row) throw new Error('Workflow not found.');
  const wf = hydrateWorkflow(row);
  return executeWorkflow(
    wf,
    {
      eventId: `dryrun_${crypto.randomUUID()}`,
      type: wf.trigger_type,
      userId,
      depth: 0,
      payload: samplePayload || {},
    },
    { dryRun: true }
  );
}

export function initAutomationEngine() {
  if (engineInitialized) return;
  engineInitialized = true;
  registerEventSubscriber('automation-engine', async (eventEnvelope) => {
    if (!eventEnvelope?.userId) return;
    const rows = await db.all(
      `SELECT * FROM automation_workflows
       WHERE user_id = ? AND trigger_type = ? AND enabled = 1 AND is_draft = 0`,
      Number(eventEnvelope.userId),
      String(eventEnvelope.type || eventEnvelope.eventType)
    );
    for (const row of rows) {
      const wf = hydrateWorkflow(row);
      await executeWorkflow(wf, eventEnvelope, { dryRun: false }).catch((err) => {
        console.error(`[Automation] Workflow #${wf.id} failed:`, err?.message || err);
      });
    }
  });
}
