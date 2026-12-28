import fs from 'fs';
import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';
import db, { safeJsonParse, DATA_DIR } from '../db.js';
import { sendNotification } from '../integrations/notifications.js';
import { registerEventSubscriber, APP_EVENTS } from '../events/bus.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const MOONLIT_PLUGIN_API_VERSION = '6.0.0';
const PLUGIN_EXEC_TIMEOUT_MS = 3000;

export const PLUGIN_PERMISSIONS = [
  { id: 'read:library', label: 'Read Anime Library', risk: 'low', description: 'Read anime titles, studios, genres, and watch statuses (no personal diary or credentials).' },
  { id: 'read:watch_history', label: 'Read Watch History', risk: 'medium', description: 'Read recent episode viewing timestamps and playback progress.' },
  { id: 'read:ratings', label: 'Read Ratings & Tiers', risk: 'low', description: 'Read anime scores, tiers, and sub-rating averages.' },
  { id: 'write:progress', label: 'Update Episode Progress', risk: 'high', description: 'Update episode watch progress via controlled API.' },
  { id: 'write:anime', label: 'Modify Anime Tags', risk: 'high', description: 'Add custom tags to anime entries via controlled API.' },
  { id: 'register:metadata', label: 'Provide Metadata Hints', risk: 'medium', description: 'Supply supplementary metadata fields for anime.' },
  { id: 'access:integrations', label: 'Read Integration Status', risk: 'medium', description: 'Read sanitized media-server health (never API keys or tokens).' },
  { id: 'send:notifications', label: 'Send Notifications', risk: 'medium', description: 'Dispatch user-configured notifications.' },
];

const VALID_PERMISSION_SET = new Set(PLUGIN_PERMISSIONS.map((p) => p.id));

export const EXTENSION_POINTS = [
  'metadata_provider',
  'recommender',
  'tracker',
  'media_server',
  'acquisition',
  'notifications',
  'analytics',
  'import_export',
  'dashboard_widget',
  'automation_action',
];
const VALID_EXTENSION_SET = new Set(EXTENSION_POINTS);
const VALID_EVENT_SET = new Set(Object.values(APP_EVENTS));

const loadedModules = new Map(); // plugin_id -> module exports
let runtimeInitialized = false;

function compareSemver(a, b) {
  const pa = String(a || '0.0.0').split('.').map((n) => parseInt(n, 10) || 0);
  const pb = String(b || '0.0.0').split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i++) {
    if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) - (pb[i] || 0);
  }
  return 0;
}

export function validatePluginManifest(manifest) {
  const errors = [];
  if (!manifest || typeof manifest !== 'object') {
    return { valid: false, compatible: false, errors: ['Manifest must be a valid JSON object.'] };
  }
  if (!/^[a-z0-9][a-z0-9-_]{1,48}$/.test(String(manifest.id || ''))) {
    errors.push('Manifest "id" must be 2–49 lowercase alphanumeric/hyphen/underscore characters.');
  }
  if (!manifest.name || String(manifest.name).trim().length < 2) {
    errors.push('Manifest "name" is required.');
  }
  if (!/^\d+\.\d+\.\d+$/.test(String(manifest.version || ''))) {
    errors.push('Manifest "version" must follow semantic versioning (e.g. 1.0.0).');
  }
  if (manifest.minMoonlitVersion && !/^\d+\.\d+\.\d+$/.test(String(manifest.minMoonlitVersion))) {
    errors.push('Manifest "minMoonlitVersion" must follow semantic versioning.');
  }
  const perms = Array.isArray(manifest.permissions) ? manifest.permissions : [];
  for (const p of perms) {
    if (!VALID_PERMISSION_SET.has(p)) {
      errors.push(`Unknown or forbidden permission requested: "${p}".`);
    }
  }
  const extPoints = Array.isArray(manifest.extensionPoints) ? manifest.extensionPoints : [];
  if (!extPoints.length) {
    errors.push('Manifest must declare at least one valid extensionPoint.');
  }
  for (const ep of extPoints) {
    if (!VALID_EXTENSION_SET.has(ep)) {
      errors.push(`Unknown extensionPoint: "${ep}".`);
    }
  }
  const subEvents = Array.isArray(manifest.subscribedEvents) ? manifest.subscribedEvents : [];
  for (const ev of subEvents) {
    if (!VALID_EVENT_SET.has(ev)) {
      errors.push(`Unknown subscribedEvent: "${ev}".`);
    }
  }
  if (manifest.entry && (String(manifest.entry).includes('..') || path.isAbsolute(String(manifest.entry)))) {
    errors.push('Manifest "entry" must be a relative filename inside the plugin directory.');
  }

  let compatible = true;
  let compatibilityReason = 'Compatible';
  if (manifest.minMoonlitVersion && compareSemver(MOONLIT_PLUGIN_API_VERSION, manifest.minMoonlitVersion) < 0) {
    compatible = false;
    compatibilityReason = `Requires Moonlit Anime >= ${manifest.minMoonlitVersion} (current: ${MOONLIT_PLUGIN_API_VERSION}).`;
    errors.push(compatibilityReason);
  }
  if (manifest.maxMoonlitVersion && compareSemver(MOONLIT_PLUGIN_API_VERSION, manifest.maxMoonlitVersion) > 0) {
    compatible = false;
    compatibilityReason = `Only compatible up to Moonlit Anime ${manifest.maxMoonlitVersion}.`;
    errors.push(compatibilityReason);
  }

  return { valid: errors.length === 0, compatible, compatibilityReason, errors };
}

function getPluginSearchRoots() {
  const roots = [path.resolve(__dirname, 'examples')];
  if (DATA_DIR) {
    const userDir = path.join(DATA_DIR, 'plugins');
    if (fs.existsSync(userDir)) roots.push(userDir);
  }
  return roots;
}

export async function recordPluginLog(pluginId, level, message, meta = {}) {
  try {
    await db.run(
      `INSERT INTO plugin_logs (plugin_id, level, message, meta_json) VALUES (?, ?, ?, ?)`,
      String(pluginId).slice(0, 64),
      ['debug', 'info', 'warn', 'error'].includes(level) ? level : 'info',
      String(message || '').slice(0, 1000),
      JSON.stringify(meta && typeof meta === 'object' ? meta : {}).slice(0, 4000)
    );
  } catch {
    // Logging must never crash host
  }
}

/**
 * Creates a strictly least-privilege, capability-scoped SDK for a plugin.
 * Plugins receive ZERO raw database access, ZERO filesystem access, ZERO env/secret access.
 */
export function createScopedPluginApi(pluginRecord) {
  const granted = new Set(
    Array.isArray(pluginRecord.granted_permissions)
      ? pluginRecord.granted_permissions
      : safeJsonParse(pluginRecord.granted_permissions_json, [])
  );
  const config = Object.freeze({
    ...(typeof pluginRecord.config === 'object' && pluginRecord.config
      ? pluginRecord.config
      : safeJsonParse(pluginRecord.config_json, {})),
  });
  const pluginId = pluginRecord.plugin_id;

  const assertPerm = (perm) => {
    if (!granted.has(perm)) {
      const err = new Error(`PermissionDenied: plugin "${pluginId}" lacks required permission "${perm}".`);
      err.code = 'PLUGIN_PERMISSION_DENIED';
      throw err;
    }
  };

  return Object.freeze({
    pluginId,
    moonlitVersion: MOONLIT_PLUGIN_API_VERSION,
    getConfig: () => config,
    hasPermission: (perm) => granted.has(perm),
    log: async (level, message, meta = {}) => {
      await recordPluginLog(pluginId, level, message, meta);
    },
    library: Object.freeze({
      getSummary: async (userId) => {
        assertPerm('read:library');
        const rows = await db.all(
          `SELECT id, anilist_id, title, studio, format, genres, watch_status, episodes_watched, episodes_total
           FROM anime WHERE user_id = ? ORDER BY updated_at DESC LIMIT 500`,
          Number(userId)
        );
        return rows.map((r) => ({
          id: Number(r.id),
          anilist_id: r.anilist_id ? Number(r.anilist_id) : null,
          title: r.title,
          studio: r.studio || '',
          format: r.format || 'TV',
          genres: safeJsonParse(r.genres, []),
          watch_status: r.watch_status,
          episodes_watched: Number(r.episodes_watched || 0),
          episodes_total: r.episodes_total ? Number(r.episodes_total) : null,
        }));
      },
    }),
    ratings: Object.freeze({
      getSummary: async (userId) => {
        assertPerm('read:ratings');
        const rows = await db.all(
          `SELECT id, title, tier, personal_rating, weighted_score
           FROM anime WHERE user_id = ? AND (personal_rating IS NOT NULL OR weighted_score IS NOT NULL OR tier IS NOT NULL)
           LIMIT 500`,
          Number(userId)
        );
        return rows.map((r) => ({
          id: Number(r.id),
          title: r.title,
          tier: r.tier,
          rating: r.weighted_score ?? r.personal_rating ?? null,
        }));
      },
    }),
    watchHistory: Object.freeze({
      getRecent: async (userId, limit = 25) => {
        assertPerm('read:watch_history');
        const rows = await db.all(
          `SELECT anime_id, season_number, episode_number, completed, last_watched_at
           FROM watch_history WHERE user_id = ? ORDER BY last_watched_at DESC LIMIT ?`,
          Number(userId),
          Math.min(100, Math.max(1, Number(limit) || 25))
        );
        return rows;
      },
    }),
    anime: Object.freeze({
      addTag: async (userId, animeId, tag) => {
        assertPerm('write:anime');
        const cleanTag = String(tag || '').trim().toLowerCase().slice(0, 32);
        if (!cleanTag) return { ok: false };
        const row = await db.get('SELECT id, user_tags FROM anime WHERE id = ? AND user_id = ?', Number(animeId), Number(userId));
        if (!row) return { ok: false };
        const existing = safeJsonParse(row.user_tags, []);
        if (!existing.includes(cleanTag)) {
          existing.push(cleanTag);
          await db.run(
            `UPDATE anime SET user_tags = ?, updated_at = datetime('now') WHERE id = ? AND user_id = ?`,
            JSON.stringify(existing),
            Number(animeId),
            Number(userId)
          );
        }
        return { ok: true, tags: existing };
      },
    }),
    notifications: Object.freeze({
      send: async ({ title, message, dedupeKey }) => {
        assertPerm('send:notifications');
        return sendNotification({
          title: `[Plugin: ${pluginId}] ${String(title || '').slice(0, 120)}`,
          message: String(message || '').slice(0, 500),
          dedupeKey: dedupeKey ? `plugin:${pluginId}:${dedupeKey}` : `plugin:${pluginId}:${Date.now()}`,
          eventType: 'plugin_notification',
        });
      },
    }),
  });
}

export async function discoverLocalPlugins() {
  const installedRows = await db.all('SELECT * FROM installed_plugins');
  const installedById = new Map(installedRows.map((r) => [r.plugin_id, r]));

  const discovered = [];
  const seen = new Set();
  for (const root of getPluginSearchRoots()) {
    if (!fs.existsSync(root)) continue;
    for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const dirPath = path.join(root, entry.name);
      const manifestPath = path.join(dirPath, 'manifest.json');
      if (!fs.existsSync(manifestPath)) continue;
      try {
        const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf-8'));
        const validation = validatePluginManifest(manifest);
        if (!manifest.id || seen.has(manifest.id)) continue;
        seen.add(manifest.id);
        const inst = installedById.get(manifest.id) || null;
        discovered.push({
          plugin_id: manifest.id,
          source_path: dirPath,
          manifest,
          validation,
          installed: Boolean(inst),
          enabled: inst ? Boolean(inst.enabled) : false,
          status: inst ? inst.status : 'available',
        });
      } catch (err) {
        discovered.push({
          plugin_id: entry.name,
          source_path: dirPath,
          manifest: { id: entry.name, name: entry.name, version: '0.0.0' },
          validation: { valid: false, compatible: false, errors: [`Invalid manifest.json: ${err.message}`] },
          installed: false,
          enabled: false,
          status: 'invalid',
        });
      }
    }
  }
  return discovered;
}

function hydrateInstalledRow(r) {
  const manifest = safeJsonParse(r.manifest_json, {});
  return {
    id: Number(r.id),
    plugin_id: r.plugin_id,
    name: r.name,
    version: r.version,
    source_path: r.source_path,
    manifest,
    config: safeJsonParse(r.config_json, {}),
    granted_permissions: safeJsonParse(r.granted_permissions_json, []),
    enabled: Boolean(r.enabled),
    status: r.status,
    last_error: r.last_error || null,
    installed_at: r.installed_at,
    updated_at: r.updated_at,
  };
}

export async function listInstalledPlugins() {
  const rows = await db.all('SELECT * FROM installed_plugins ORDER BY name ASC');
  return rows.map(hydrateInstalledRow);
}

async function loadPluginModule(pluginRecord) {
  const manifest = pluginRecord.manifest || safeJsonParse(pluginRecord.manifest_json, {});
  const entryFile = path.resolve(pluginRecord.source_path, String(manifest.entry || 'plugin.js'));
  // Ensure entry stays strictly within pluginRecord.source_path (no path traversal)
  const resolvedRoot = path.resolve(pluginRecord.source_path);
  if (!entryFile.startsWith(resolvedRoot + path.sep) && entryFile !== resolvedRoot) {
    throw new Error('Plugin entry file escapes plugin directory.');
  }
  if (!fs.existsSync(entryFile)) {
    throw new Error(`Plugin entry file not found: ${manifest.entry || 'plugin.js'}`);
  }
  const mod = await import(`${pathToFileURL(entryFile).href}?v=${Date.now()}`);
  const exported = mod.default || mod;
  loadedModules.set(pluginRecord.plugin_id, exported);
  return exported;
}

export async function installLocalPlugin(adminUserId, pluginId, { grantedPermissions = null, config = {} } = {}) {
  const discovered = await discoverLocalPlugins();
  const match = discovered.find((d) => d.plugin_id === pluginId);
  if (!match) throw new Error(`Plugin "${pluginId}" was not found in local plugin directories.`);
  if (!match.validation.valid || !match.validation.compatible) {
    throw new Error(`Plugin manifest failed validation: ${match.validation.errors.join(' ')}`);
  }

  const declared = match.manifest.permissions || [];
  const granted = Array.isArray(grantedPermissions)
    ? grantedPermissions.filter((p) => declared.includes(p) && VALID_PERMISSION_SET.has(p))
    : declared;

  // Build defaults from configSchema
  const mergedConfig = {};
  for (const field of match.manifest.configSchema || []) {
    if (field.default !== undefined) mergedConfig[field.key] = field.default;
  }
  Object.assign(mergedConfig, config || {});

  await db.run(
    `INSERT INTO installed_plugins (
       plugin_id, name, version, source_path, manifest_json, config_json,
       granted_permissions_json, enabled, status, installed_by, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, 0, 'installed', ?, datetime('now'))
     ON CONFLICT(plugin_id) DO UPDATE SET
       name = excluded.name,
       version = excluded.version,
       source_path = excluded.source_path,
       manifest_json = excluded.manifest_json,
       config_json = excluded.config_json,
       granted_permissions_json = excluded.granted_permissions_json,
       status = 'installed',
       last_error = NULL,
       updated_at = datetime('now')`,
    match.plugin_id,
    match.manifest.name,
    match.manifest.version,
    match.source_path,
    JSON.stringify(match.manifest),
    JSON.stringify(mergedConfig),
    JSON.stringify(granted),
    adminUserId
  );

  await recordPluginLog(match.plugin_id, 'info', `Plugin installed by admin user #${adminUserId}`, {
    version: match.manifest.version,
    grantedPermissions: granted,
  });

  const row = await db.get('SELECT * FROM installed_plugins WHERE plugin_id = ?', match.plugin_id);
  return hydrateInstalledRow(row);
}

export async function enablePlugin(pluginId) {
  const row = await db.get('SELECT * FROM installed_plugins WHERE plugin_id = ?', pluginId);
  if (!row) throw new Error('Plugin is not installed.');
  const hydrated = hydrateInstalledRow(row);
  const validation = validatePluginManifest(hydrated.manifest);
  if (!validation.valid || !validation.compatible) {
    throw new Error(`Plugin is incompatible: ${validation.errors.join(' ')}`);
  }

  try {
    const mod = await loadPluginModule(hydrated);
    if (typeof mod.onEnable === 'function') {
      await runWithTimeout(() => mod.onEnable(createScopedPluginApi(hydrated)), PLUGIN_EXEC_TIMEOUT_MS);
    }
    await db.run(
      `UPDATE installed_plugins SET enabled = 1, status = 'active', last_error = NULL, updated_at = datetime('now')
       WHERE plugin_id = ?`,
      pluginId
    );
    await recordPluginLog(pluginId, 'info', 'Plugin enabled and active.');
    return hydrateInstalledRow(await db.get('SELECT * FROM installed_plugins WHERE plugin_id = ?', pluginId));
  } catch (err) {
    await db.run(
      `UPDATE installed_plugins SET enabled = 0, status = 'error', last_error = ?, updated_at = datetime('now')
       WHERE plugin_id = ?`,
      String(err.message || err).slice(0, 500),
      pluginId
    );
    await recordPluginLog(pluginId, 'error', `Failed to enable plugin: ${err.message}`);
    throw err;
  }
}

export async function disablePlugin(pluginId) {
  const row = await db.get('SELECT * FROM installed_plugins WHERE plugin_id = ?', pluginId);
  if (!row) throw new Error('Plugin is not installed.');
  const hydrated = hydrateInstalledRow(row);
  const mod = loadedModules.get(pluginId);
  if (mod && typeof mod.onDisable === 'function') {
    try {
      await runWithTimeout(() => mod.onDisable(createScopedPluginApi(hydrated)), PLUGIN_EXEC_TIMEOUT_MS);
    } catch (err) {
      await recordPluginLog(pluginId, 'warn', `onDisable error ignored safely: ${err.message}`);
    }
  }
  loadedModules.delete(pluginId);
  await db.run(
    `UPDATE installed_plugins SET enabled = 0, status = 'disabled', updated_at = datetime('now') WHERE plugin_id = ?`,
    pluginId
  );
  await recordPluginLog(pluginId, 'info', 'Plugin disabled.');
  return hydrateInstalledRow(await db.get('SELECT * FROM installed_plugins WHERE plugin_id = ?', pluginId));
}

export async function configurePlugin(pluginId, { config, grantedPermissions } = {}) {
  const row = await db.get('SELECT * FROM installed_plugins WHERE plugin_id = ?', pluginId);
  if (!row) throw new Error('Plugin is not installed.');
  const hydrated = hydrateInstalledRow(row);
  const nextConfig = config !== undefined ? { ...hydrated.config, ...config } : hydrated.config;
  const declared = hydrated.manifest.permissions || [];
  const nextPerms = Array.isArray(grantedPermissions)
    ? grantedPermissions.filter((p) => declared.includes(p) && VALID_PERMISSION_SET.has(p))
    : hydrated.granted_permissions;

  await db.run(
    `UPDATE installed_plugins SET config_json = ?, granted_permissions_json = ?, updated_at = datetime('now')
     WHERE plugin_id = ?`,
    JSON.stringify(nextConfig),
    JSON.stringify(nextPerms),
    pluginId
  );
  await recordPluginLog(pluginId, 'info', 'Plugin configuration updated.', { grantedPermissions: nextPerms });
  return hydrateInstalledRow(await db.get('SELECT * FROM installed_plugins WHERE plugin_id = ?', pluginId));
}

export async function uninstallPlugin(pluginId) {
  await disablePlugin(pluginId).catch(() => {});
  const res = await db.run('DELETE FROM installed_plugins WHERE plugin_id = ?', pluginId);
  await recordPluginLog(pluginId, 'info', 'Plugin uninstalled.');
  return { ok: true, removed: res.changes > 0 };
}

export async function getPluginLogs(pluginId = null, limit = 60) {
  const safeLimit = Math.min(200, Math.max(1, Number(limit) || 60));
  const rows = pluginId
    ? await db.all(
        'SELECT * FROM plugin_logs WHERE plugin_id = ? ORDER BY id DESC LIMIT ?',
        pluginId,
        safeLimit
      )
    : await db.all('SELECT * FROM plugin_logs ORDER BY id DESC LIMIT ?', safeLimit);
  return rows.map((r) => ({
    id: Number(r.id),
    plugin_id: r.plugin_id,
    level: r.level,
    message: r.message,
    meta: safeJsonParse(r.meta_json, {}),
    created_at: r.created_at,
  }));
}

function runWithTimeout(fn, timeoutMs) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Plugin execution timed out after ${timeoutMs}ms.`)), timeoutMs);
    Promise.resolve()
      .then(fn)
      .then(
        (res) => {
          clearTimeout(timer);
          resolve(res);
        },
        (err) => {
          clearTimeout(timer);
          reject(err);
        }
      );
  });
}

export async function dispatchEventToPlugins(eventEnvelope) {
  const activeRows = await db.all('SELECT * FROM installed_plugins WHERE enabled = 1');
  if (!activeRows.length) return [];
  const results = [];
  for (const row of activeRows) {
    const hydrated = hydrateInstalledRow(row);
    const subscribed = hydrated.manifest.subscribedEvents || [];
    if (!subscribed.includes(eventEnvelope.type)) continue;
    try {
      let mod = loadedModules.get(hydrated.plugin_id);
      if (!mod) mod = await loadPluginModule(hydrated);
      if (typeof mod.onEvent !== 'function') continue;
      const api = createScopedPluginApi(hydrated);
      const output = await runWithTimeout(
        () => mod.onEvent({ type: eventEnvelope.type, userId: eventEnvelope.userId, payload: eventEnvelope.payload }, api),
        PLUGIN_EXEC_TIMEOUT_MS
      );
      results.push({ plugin_id: hydrated.plugin_id, ok: true, output: output ?? null });
    } catch (err) {
      const msg = String(err?.message || err).slice(0, 500);
      await db.run(
        `UPDATE installed_plugins SET last_error = ?, updated_at = datetime('now') WHERE plugin_id = ?`,
        msg,
        hydrated.plugin_id
      ).catch(() => {});
      await recordPluginLog(hydrated.plugin_id, 'error', `Hook failed on ${eventEnvelope.type}: ${msg}`);
      results.push({ plugin_id: hydrated.plugin_id, ok: false, error: msg });
    }
  }
  return results;
}

export async function runPluginWidget(pluginId, userId) {
  const row = await db.get('SELECT * FROM installed_plugins WHERE plugin_id = ? AND enabled = 1', pluginId);
  if (!row) throw new Error('Plugin is not installed or enabled.');
  const hydrated = hydrateInstalledRow(row);
  let mod = loadedModules.get(hydrated.plugin_id);
  if (!mod) mod = await loadPluginModule(hydrated);
  if (typeof mod.getWidgetData !== 'function') {
    return { supported: false, data: null };
  }
  const api = createScopedPluginApi(hydrated);
  const data = await runWithTimeout(() => mod.getWidgetData(userId, api), PLUGIN_EXEC_TIMEOUT_MS);
  return { supported: true, data };
}

export function initPluginRuntime() {
  if (runtimeInitialized) return;
  runtimeInitialized = true;
  registerEventSubscriber('plugin-runtime', async (eventEnvelope) => {
    await dispatchEventToPlugins(eventEnvelope);
  });
}
