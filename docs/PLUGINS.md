# Moonlit Anime Plugin Architecture & Authoring Guide

Moonlit Anime supports a **controlled, administrator-approved, least-privilege plugin architecture**. Plugins extend Moonlit cleanly without unrestricted access to the database, filesystem, environment variables, or encrypted integration credentials.

## 1. Security Model

- **Admin-only lifecycle**: Only authenticated administrators can install, enable, disable, configure, or uninstall plugins.
- **Explicit permissions**: Every plugin declares required permissions in `manifest.json`. Admins review and grant permissions at install/configuration time.
- **Capability-scoped SDK**: Plugins receive a frozen `api` object exposing only methods authorized by their granted permissions. Undeclared calls throw `PermissionDenied`.
- **Zero raw secrets**: Plugins never receive database handles, `process.env`, encryption keys, session cookies, or media-server API tokens.
- **Timeout & error isolation**: Every plugin hook runs inside a 3-second timeout and isolated error boundary. Failures are recorded in `plugin_logs` and never crash Moonlit.

## 2. Manifest Format (`manifest.json`)

```json
{
  "id": "my-plugin",
  "name": "My Plugin",
  "version": "1.0.0",
  "author": "Your Name",
  "description": "What this plugin does.",
  "minMoonlitVersion": "6.0.0",
  "entry": "plugin.js",
  "permissions": ["read:library", "read:ratings"],
  "extensionPoints": ["dashboard_widget", "analytics"],
  "subscribedEvents": ["anime.status_changed", "anime.rated"],
  "configSchema": [
    {
      "key": "milestoneThreshold",
      "label": "Milestone Threshold",
      "type": "number",
      "default": 3,
      "description": "Custom configuration field"
    }
  ]
}
```

### Supported Permissions

| Permission | Scope |
| --- | --- |
| `read:library` | Read anime titles, studios, formats, genres, statuses, and episode counts (excludes private notes & diary). |
| `read:ratings` | Read user anime scores and tiers. |
| `read:watch_history` | Read recent episode playback timestamps. |
| `write:progress` | Controlled episode progress updates. |
| `write:anime` | Controlled tag additions on user anime entries. |
| `register:metadata` | Supply supplementary metadata hints. |
| `access:integrations` | Read sanitized integration health status (no credentials). |
| `send:notifications` | Send notifications through configured Moonlit channels. |

### Supported Extension Points

`metadata_provider`, `recommender`, `tracker`, `media_server`, `acquisition`, `notifications`, `analytics`, `import_export`, `dashboard_widget`, `automation_action`.

## 3. Lifecycle Hooks (`plugin.js`)

- `export async function onEnable(api)` — Runs when an admin enables the plugin.
- `export async function onDisable(api)` — Runs when an admin disables or uninstalls the plugin.
- `export async function onEvent(event, api)` — Runs when an event listed in `subscribedEvents` fires (`event = { type, userId, payload }`).
- `export async function getWidgetData(userId, api)` — Optional dashboard widget data loader.

## 4. Installing Local Plugins

Place plugin folders inside `<DATA_DIR>/plugins/<plugin-id>/` (containing `manifest.json` and `plugin.js`), then open **Account Center → Plugins** as an administrator to review permissions, install, configure, and enable.

See the built-in reference implementation in `server/src/plugins/examples/studio-spotlight/`.
