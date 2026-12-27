# Moonlit Anime: handoff (27 December 2026)

Goal: a 7-phase upgrade plan from the owner. Ask for it and save it as `PLAN.md`; it is not in the repo. Only a small part is done.

## State
- `origin/main`: v4.1.0, tagged. README has real screenshots.
- The upgrade work below is **not on GitHub** (no `upgrade` branch exists). It is in `moonlit-upgrade.zip`. Unzip over a checkout of `main`, then commit on a branch `upgrade`.
- Do not merge to `main` casually: every push to `main` publishes the `latest` Docker image.
- Owner: Windows, PowerShell. Server needs Node 24+.

## Already shipped in v4.1.0
- Discover tabs and profile sheet no longer jump; Add preview opens without scrolling.
- Desktop performance work (no backdrop blur, offscreen posters skipped, cached tab data).
- Popup focus, Ctrl+F, stale search and hero mouse-drag fixes; Docker health check uses `$PORT`.

## Done on the upgrade work (npm test passes)
| Area | Files |
| --- | --- |
| Versioned migrations (`PRAGMA user_version`), backup to `DATA_DIR/backups/` before upgrading, rollback, refuses newer database | `server/src/migrations.js`, `db.js` |
| Plex sync no longer overwrites progress/status/dub override edited during a sync | `integrations/plex.js` |
| Rewatch sessions: migration 2, `GET/POST /api/anime/:id/sessions`, `PATCH .../:sessionId`, included in JSON export | `sessions.js`, `index.js` |

Tests are in `server/scripts/{migration,plex-sync,session}-tests.mjs`. Plex was tested only against a mock.

## Known gaps in that work
- Rewatches have no UI, Plex does not update them, and there is no delete. Session routes have no HTTP-level test.
- Plex sync still writes `plex_available` and `arr_status` from data read before waiting, and may mark episode rows from a stale count if progress is lowered mid-sync.
- Migration backups are never pruned. Restore: stop the app, replace `anime_compass.sqlite`, remove its `-wal` and `-shm` files.

## Remaining, in suggested order
1. **Finish audit:** auth, user isolation, security, export completeness, performance.
2. **Infrastructure:** persistent job queue with retries, metadata cache (stale-while-revalidate, 429 handling), Docker review. PostgreSQL: ask the owner first, because all database calls are synchronous.
3. **Identity and episode mapping** (before the items that depend on it): AniList, MAL, AniDB, TVDB, Sonarr, Plex, Jellyfin; split cours, specials, manual overrides.
4. **Integrations:** Jellyfin behind a shared media-server interface; sync status screen; Sonarr/Radarr season monitoring, interactive search, live progress.
5. **User data:** rewatch UI, rating templates, MAL/AniList/Yamtrack importers with preview, versioned lossless JSON and CSV export with re-import.
6. **Local AI:** embeddings, taste profile from notes, explainable hybrid scoring, feedback.
7. **Account and UI:** avatars, settings center, account security, accessibility.
8. **Verification and docs:** regression list from the plan, Docker and migration checks, README.

## Rules
- Never wipe or overwrite user data. Schema changes now go in a new entry in `MIGRATIONS` (append only), not new `ensureColumn` calls.
- Keep `node:sqlite`; do not add `better-sqlite3`.
- Never commit secrets, `data/`, databases, LAN IPs or personal watchlists. Never ask for passwords or tokens in chat. Integration secrets stay server-side and masked.
- Screenshots come from a demo database, never a personal library.
- UI: keep safe-area classes, 16px mobile inputs, `.ac-view-enter` fill mode `backwards`, overlays portalled to `body`. Bump `CACHE_NAME` in `client/public/sw.js` on UI changes.
- PowerShell may block `npm.ps1`: use `cmd /c npm ...`.
- The owner may have a local `AGENTS.md` with more rules; read it.

## Verify
```bash
cd client && npm ci && npm run build
cd ../server && npm ci && npm test
```
