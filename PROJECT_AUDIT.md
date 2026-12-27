# Project audit (first pass, not exhaustive)

Checked: schema and startup, file layout, tests, JSON export route. Not yet reviewed: auth, sync idempotency, security, UI.

## Architecture
React/Vite client; Express server; SQLite via `node:sqlite`. `server/src/index.js` (about 1,700 lines) holds the routes.

## Findings
- No schema version or pre-upgrade backup (fixed: `migrations.js`).
- The JSON export has no import path, so it cannot restore an account. Its completeness is unverified.
- `episodes_progress` is unique per (anime, season, episode): no room for separate rewatch sessions.
- `node:sqlite` is synchronous. Optional PostgreSQL means making every database call async: the largest hidden cost in the plan.
- No Jellyfin support or episode-mapping layer found in the files listed.

## Suggested order changes
1. Episode identity mapping before Jellyfin, Sonarr progress and rewatches, which all depend on it.
2. Decide whether PostgreSQL is worth the async refactor before starting it.

## Risks
Wrong episode mapping corrupting history; local embedding model size on small servers.
