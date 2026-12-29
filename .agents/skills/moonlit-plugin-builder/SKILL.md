---
name: moonlit-plugin-builder
description: >-
  Build, configure, validate, and test sandboxed local plugins for Moonlit Anime
  (SDK v6.0.0). Use whenever the user asks to create a Moonlit Anime plugin,
  write a dashboard widget, build an event-driven anime automation/tagger/notifier
  plugin, debug manifest.json validation errors, or extend Moonlit's plugin SDK.
---

# Moonlit Anime Plugin Builder (SDK v6.0.0)

Build safe, least-privilege local plugins for **Moonlit Anime** that run inside the app's administrator-approved, capability-scoped Node.js ESM plugin runtime (`server/src/plugins/manager.js`).

> **Core Security Invariant:** Plugins NEVER receive raw SQLite/PostgreSQL handles, filesystem paths, `process.env`, encryption keys, session cookies, or Plex/Jellyfin/Sonarr/Radarr API keys. Every interaction goes through the frozen capability-scoped `api` object injected into lifecycle hooks.

---

## 1. Plugin Directory Layout & Discovery

Moonlit discovers local plugins automatically from two directories:

| Purpose | Path |
| --- | --- |
| Built-in / repo-tracked examples | `server/src/plugins/examples/<plugin-id>/` |
| User / self-hosted / Docker plugins (recommended) | `<DATA_DIR>/plugins/<plugin-id>/` (default Docker volume: `/app/data/plugins/<plugin-id>/`) |

Every plugin folder MUST contain:

```text
<plugin-id>/
├── manifest.json   # Required metadata, permissions, events, configSchema
└── plugin.js       # Required ESM entry module (or custom relative "entry" filename)
```

Path traversal (`..`) or absolute paths in `manifest.entry` are rejected by the loader.

---

## 2. `manifest.json` Specification & Validation Rules

`validatePluginManifest()` in `server/src/plugins/manager.js` strictly enforces these rules:

```json
{
  "id": "my-anime-plugin",
  "name": "My Anime Plugin",
  "version": "1.0.0",
  "author": "Your Name",
  "description": "Concise description shown in Account Center -> Plugins.",
  "minMoonlitVersion": "6.0.0",
  "entry": "plugin.js",
  "permissions": ["read:library", "read:ratings"],
  "extensionPoints": ["dashboard_widget", "analytics"],
  "subscribedEvents": ["anime.status_changed", "anime.rated"],
  "configSchema": [
    {
      "key": "minRating",
      "label": "Minimum Rating Threshold",
      "type": "number",
      "default": 8,
      "description": "Only highlight shows rated at or above this score."
    }
  ]
}
```

### Exact Field Constraints

- `id` *(required)*: Must match `/^[a-z0-9][a-z0-9-_]{1,48}$/` (2–49 lowercase letters, digits, hyphens, underscores). Must be unique across discovery roots.
- `name` *(required)*: Non-empty string (at least 2 characters).
- `version` *(required)*: Strict semver `X.Y.Z` (`/^\d+\.\d+\.\d+$/`).
- `minMoonlitVersion` / `maxMoonlitVersion` *(optional)*: Strict semver `X.Y.Z`. Current host SDK version is `MOONLIT_PLUGIN_API_VERSION = "6.0.0"`.
- `entry` *(optional, default `"plugin.js"`)*: Relative filename inside the plugin directory. No `..`, no absolute paths.
- `permissions` *(optional array)*: Only IDs from the Valid Permissions table below.
- `extensionPoints` *(required, >= 1 item)*: Only IDs from the Valid Extension Points list below.
- `subscribedEvents` *(optional array)*: Only event names from `APP_EVENTS` below.
- `configSchema` *(optional array)*: Rendered dynamically in **Account Center → Plugins** (`PluginManagerPanel.tsx`). Each item supports `{ key, label, type: "text" | "number", default, description }`.

---

## 3. Permissions & Exact Scoped SDK (`api`) Reference

Request the **minimum** set of permissions required. Admins can inspect risk levels and grant a subset of declared permissions; calling an ungranted method throws `Error` with `err.code === 'PLUGIN_PERMISSION_DENIED'`.

### Valid Permission IDs (`PLUGIN_PERMISSIONS`)

| Permission | Risk | Scope | Active Scoped `api` Methods (SDK v6.0.0) |
| --- | --- | --- | --- |
| `read:library` | `low` | Read anime titles, studios, formats, genres, watch statuses, episode counts (never private notes/diary) | `api.library.getSummary(userId)` |
| `read:ratings` | `low` | Read anime scores (`weighted_score ?? personal_rating`) and tiers | `api.ratings.getSummary(userId)` |
| `read:watch_history` | `medium` | Read recent episode viewing timestamps and completion flags | `api.watchHistory.getRecent(userId, limit)` |
| `write:anime` | `high` | Add custom user tags (`<= 32` chars, lowercased) to a user's anime entry | `api.anime.addTag(userId, animeId, tag)` |
| `send:notifications` | `medium` | Dispatch alerts through user-configured Moonlit notification channels | `api.notifications.send({ title, message, dedupeKey })` |
| `write:progress` | `high` | Reserved capability for controlled episode progress updates | *(Check `createScopedPluginApi` before calling; add host method if extending core)* |
| `register:metadata` | `medium` | Reserved capability for supplementary metadata hints | *(Check `createScopedPluginApi` before calling; add host method if extending core)* |
| `access:integrations` | `medium` | Reserved capability for sanitized media-server health | *(Check `createScopedPluginApi` before calling; add host method if extending core)* |

> **IMPORTANT:** Never invent SDK methods that do not exist on `createScopedPluginApi()` in `server/src/plugins/manager.js`. If a user specifically requests a new host capability (for example, calling a `write:progress` helper), extend `createScopedPluginApi()` in `server/src/plugins/manager.js` WITH an `assertPerm(...)` guard and add an automated permission-denial test first.

### Always-Available Base Methods on `api`

- `api.pluginId` *(string)* — The plugin's manifest `id`.
- `api.moonlitVersion` *(string)* — Current host SDK version (`"6.0.0"`).
- `api.getConfig()` — Returns a frozen config object merged from `configSchema` defaults + admin-saved settings.
- `api.hasPermission(permId)` — Returns `boolean`. Always check before invoking optional capabilities.
- `await api.log(level, message, meta?)` — Writes to `plugin_logs` (`level`: `'debug' | 'info' | 'warn' | 'error'`, message capped at 1000 chars, meta JSON capped at 4000 chars). Visible to admins in **Account Center → Plugins → Logs**.

### Capability-Gated Methods on `api`

1. **`await api.library.getSummary(userId)`** *(requires `read:library`)*
   - Returns up to 500 most recently updated anime for `userId`:
     ```js
     { id, anilist_id, title, studio, format, genres, watch_status, episodes_watched, episodes_total }
     ```
2. **`await api.ratings.getSummary(userId)`** *(requires `read:ratings`)*
   - Returns up to 500 rated or tiered anime for `userId`:
     ```js
     { id, title, tier, rating }
     ```
3. **`await api.watchHistory.getRecent(userId, limit = 25)`** *(requires `read:watch_history`)*
   - Returns up to 100 recent episode rows ordered by `last_watched_at DESC`:
     ```js
     { anime_id, season_number, episode_number, completed, last_watched_at }
     ```
4. **`await api.anime.addTag(userId, animeId, tag)`** *(requires `write:anime`)*
   - Trims, lowercases, and caps `tag` to 32 chars; idempotently appends to `anime.user_tags`.
   - Returns `{ ok: true, tags: [...] }` or `{ ok: false }`.
5. **`await api.notifications.send({ title, message, dedupeKey })`** *(requires `send:notifications`)*
   - Automatically prefixes title with `[Plugin: <pluginId>]` and scopes `dedupeKey` under `plugin:<pluginId>:<dedupeKey>`. Always pass a deterministic `dedupeKey` to avoid notification spam!

---

## 4. Valid Extension Points & Subscribed Events

### Valid `extensionPoints` (`EXTENSION_POINTS`)

`metadata_provider`, `recommender`, `tracker`, `media_server`, `acquisition`, `notifications`, `analytics`, `import_export`, `dashboard_widget`, `automation_action`.

> Tip: Include `"dashboard_widget"` whenever your plugin exports `getWidgetData(userId, api)` so the **Preview** button renders in **Account Center → Plugins**.

### Valid `subscribedEvents` (`APP_EVENTS` in `server/src/events/bus.js`)

- `anime.added`
- `anime.status_changed`
- `anime.rated`
- `episode.watched`
- `episode.rated`
- `recommendation.generated`
- `recommendation.feedback`
- `episode.aired`
- `media.available`
- `download.completed`
- `import.completed`
- `diary.created`
- `schedule.tick`

Every `onEvent(event, api)` invocation receives:

```js
{
  type: 'anime.status_changed', // exact APP_EVENTS string
  userId: 1,                    // numeric user ID (may be null on system ticks — always guard!)
  payload: { ... }              // event-specific metadata (animeId, status, rating, etc.)
}
```

---

## 5. Lifecycle Hooks (`plugin.js`, ESM)

Export named async functions (or a default object containing them). Every hook runs inside a **3000 ms hard timeout** (`PLUGIN_EXEC_TIMEOUT_MS`) and isolated error boundary.

```js
export async function onEnable(api) {
  await api.log('info', `${api.pluginId} enabled.`, { config: api.getConfig() });
}

export async function onDisable(api) {
  await api.log('info', `${api.pluginId} disabled.`);
}

export async function onEvent(event, api) {
  if (!event?.userId) return null;
  // Handle subscribed event quickly (< 3000ms)
  return { handled: true };
}

export async function getWidgetData(userId, api) {
  // Return any JSON-serializable object for /api/plugins/:pluginId/widget
  return { title: 'My Widget', items: [] };
}
```

---

## 6. Copy-Paste Starter Templates

### Template A — Read-Only Analytics & Dashboard Widget Plugin

Reference implementation: `server/src/plugins/examples/studio-spotlight/`.

**`manifest.json`**
```json
{
  "id": "genre-balance-widget",
  "name": "Genre Balance Widget",
  "version": "1.0.0",
  "author": "Community",
  "description": "Summarizes your top completed genres and average rating per genre.",
  "minMoonlitVersion": "6.0.0",
  "entry": "plugin.js",
  "permissions": ["read:library", "read:ratings"],
  "extensionPoints": ["dashboard_widget", "analytics"],
  "subscribedEvents": ["anime.status_changed", "anime.rated"],
  "configSchema": [
    {
      "key": "topCount",
      "label": "Top Genres to Show",
      "type": "number",
      "default": 6,
      "description": "Maximum genres returned in the widget."
    }
  ]
}
```

**`plugin.js`**
```js
export async function onEnable(api) {
  await api.log('info', 'Genre Balance Widget activated.');
}

export async function getWidgetData(userId, api) {
  const cfg = api.getConfig();
  const limit = Math.min(15, Math.max(1, Number(cfg.topCount ?? 6)));
  const [library, ratings] = await Promise.all([
    api.library.getSummary(userId),
    api.ratings.getSummary(userId),
  ]);

  const scoreById = new Map(ratings.map((r) => [r.id, r.rating]));
  const stats = new Map();

  for (const anime of library) {
    if (anime.watch_status !== 'completed') continue;
    const score = scoreById.get(anime.id);
    for (const genre of anime.genres || []) {
      const entry = stats.get(genre) || { genre, completed: 0, ratingSum: 0, rated: 0 };
      entry.completed += 1;
      if (score !== null && score !== undefined) {
        entry.ratingSum += Number(score);
        entry.rated += 1;
      }
      stats.set(genre, entry);
    }
  }

  const genres = [...stats.values()]
    .map((g) => ({
      genre: g.genre,
      completed: g.completed,
      avgRating: g.rated > 0 ? Number((g.ratingSum / g.rated).toFixed(2)) : null,
    }))
    .sort((a, b) => b.completed - a.completed || (b.avgRating ?? 0) - (a.avgRating ?? 0))
    .slice(0, limit);

  return { title: 'Genre Balance', genres };
}
```

### Template B — Event-Driven Auto-Tagger & Milestone Notifier

**`manifest.json`**
```json
{
  "id": "masterpiece-tagger",
  "name": "Masterpiece Auto-Tagger",
  "version": "1.0.0",
  "author": "Community",
  "description": "Automatically tags 9.5+ rated anime and sends a deduped milestone alert.",
  "minMoonlitVersion": "6.0.0",
  "entry": "plugin.js",
  "permissions": ["read:ratings", "write:anime", "send:notifications"],
  "extensionPoints": ["automation_action", "notifications"],
  "subscribedEvents": ["anime.rated"],
  "configSchema": [
    {
      "key": "minScore",
      "label": "Masterpiece Score Cutoff",
      "type": "number",
      "default": 9.5,
      "description": "Minimum rating required to apply the tag."
    },
    {
      "key": "tagName",
      "label": "Tag to Apply",
      "type": "text",
      "default": "masterpiece",
      "description": "Lowercase tag added to matching anime (max 32 chars)."
    }
  ]
}
```

**`plugin.js`**
```js
export async function onEvent(event, api) {
  if (!event?.userId || event.type !== 'anime.rated') return null;

  const cfg = api.getConfig();
  const minScore = Number(cfg.minScore ?? 9.5);
  const tagName = String(cfg.tagName || 'masterpiece').trim().toLowerCase().slice(0, 32);

  const animeId = Number(event.payload?.animeId || event.payload?.id || 0);
  const score = Number(event.payload?.rating ?? event.payload?.personal_rating ?? 0);
  if (!animeId || !Number.isFinite(score) || score < minScore) return { tagged: false };

  let tagged = false;
  if (api.hasPermission('write:anime')) {
    const res = await api.anime.addTag(event.userId, animeId, tagName);
    tagged = Boolean(res?.ok);
  }

  if (tagged && api.hasPermission('send:notifications')) {
    await api.notifications.send({
      title: `Tagged #${animeId} as "${tagName}"`,
      message: `Rated ${score}/10 — automatically tagged by ${api.pluginId}.`,
      dedupeKey: `tag:${event.userId}:${animeId}:${tagName}`,
    });
  }

  await api.log('info', `Processed rating ${score} for anime #${animeId}`, { tagged, tagName });
  return { tagged, animeId, score };
}
```

---

## 7. Authoring Workflow & Quality Checklist

Follow this exact sequence whenever building a Moonlit Anime plugin:

1. **Choose the right folder:**
   - For bundled repo examples: `server/src/plugins/examples/<plugin-id>/`
   - For user-installed plugins: `<DATA_DIR>/plugins/<plugin-id>/` (e.g., `server/data/plugins/<plugin-id>/` or `/app/data/plugins/<plugin-id>/` in Docker)
2. **Design minimal permissions first:** Prefer `low`-risk read permissions (`read:library`, `read:ratings`) over `high`-risk write permissions unless writes are explicitly requested.
3. **Write `manifest.json` and `plugin.js`:**
   - Guard against `event.userId == null`.
   - Clamp and validate all values from `api.getConfig()`.
   - Keep hooks fast (`< 500ms` typical, strictly `< 3000ms`). Never block on unbounded network fetches or `setInterval`.
   - Never import Moonlit internals (`../db.js`, `fs`, `child_process`, `process.env`).
   - Always check `api.hasPermission(...)` before optional calls so partial permission grants degrade gracefully.
4. **Verify via API & automated tests:**
   - Call `validatePluginManifest(manifest)` and assert `valid === true && compatible === true`.
   - Test full admin lifecycle via `server/src/plugins/manager.js` or REST endpoints:
     - `GET /api/plugins` (discovers plugin in `available`)
     - `POST /api/plugins/install` `{ pluginId, grantedPermissions, config }` *(admin)*
     - `POST /api/plugins/:pluginId/enable` *(admin)*
     - `PATCH /api/plugins/:pluginId/config` `{ config, grantedPermissions }` *(admin)*
     - `GET /api/plugins/:pluginId/widget` *(authenticated user, if `getWidgetData` implemented)*
     - `GET /api/plugins/:pluginId/logs` *(admin)*
     - `POST /api/plugins/:pluginId/disable` & `DELETE /api/plugins/:pluginId` *(admin)*
   - Verify least-privilege enforcement: call `createScopedPluginApi({ plugin_id, granted_permissions: [], config: {} })` and assert restricted methods throw `PLUGIN_PERMISSION_DENIED`.
   - Run `npm --prefix server test` to confirm all Moonlit suites (including `expansion-tests.mjs` plugin tests) remain green.
5. **Activate in the UI:**
   - Open **Account Center → Plugins** as an administrator, review the risk badges on requested permissions, click **Install**, click **Enable**, adjust any `configSchema` fields, and test **Preview** and **Logs**.
