# Moonlit Anime — REST API Reference (`docs/API.md`)

All `/api/*` endpoints (except `/api/health`, `/api/auth/status`, `/api/auth/login`, `/api/auth/register`, `/api/calendar/ics`, and secret-authenticated `/api/webhooks/*`) require an authenticated HttpOnly session cookie (`SameSite=Lax`). State-changing `/api/*` requests also enforce same-origin CSRF validation (`Origin` / `Referer` vs `Host`).

---

## Authentication, Account & Security

| Method | Endpoint | Access | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/health` | Public | Server version, DB dialect (`sqlite`/`postgres`), user/anime counts, DB health |
| `GET` | `/api/auth/status` | Public | Current auth state, setup flag, user profile |
| `POST` | `/api/auth/register` | Public / Open | Create account (first account becomes `admin`) |
| `POST` | `/api/auth/login` | Public | Authenticate and set HttpOnly session cookie |
| `POST` | `/api/auth/logout` | Public | Revoke current session and clear cookie |
| `PUT` | `/api/auth/password` | Auth | Change password and revoke other sessions |
| `GET` | `/api/auth/sessions` | Auth | List active sessions across devices |
| `DELETE` | `/api/auth/sessions/:prefix` | Auth | Revoke a specific session |
| `POST` | `/api/auth/sessions/revoke-others` | Auth | Revoke all other sessions |
| `GET` / `PUT` | `/api/profile` | Auth | Read/update profile, theme (`midnight`/`obsidian`/`aurora`/`slate`/`light`), language, timezone, privacy (`ai_enabled`), display & notification prefs |
| `POST` / `DELETE` | `/api/profile/avatar` | Auth | Upload (magic-byte validated PNG/JPEG/WebP/GIF ≤2MB) or delete avatar |
| `DELETE` | `/api/profile/account` | Auth | Permanently delete own account (requires password; blocks deleting last admin) |
| `POST` | `/api/security/rotate-keys` | Admin | Rotate master AES-256-GCM encryption key and atomically re-encrypt all stored secrets |
| `GET` | `/api/system/integrity` | Admin | Run SQLite `PRAGMA integrity_check` + `PRAGMA foreign_key_check` (or PG health check) |

---

## Library, Watchlist, Lists, Bulk Operations & Goals

| Method | Endpoint | Access | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/discover` | Auth | Tonight's Pick, Continue Watching, ranked alternatives, tier summary, dealbreakers |
| `GET` | `/api/watchlist` | Auth | Filterable, searchable, optionally paginated (`?page=1&limit=60`) watchlist (`all`, `watching`, `wishlist`, `on_hold`, `completed`, `dropped`, `hidden`) |
| `POST` | `/api/anime` | Auth | Add anime (validates episode/rating bounds, seeds initial watch session) |
| `GET` / `PATCH` / `DELETE` | `/api/anime/:id` | Auth | Inspect, update (strict bounds validation, `date_completed`, `manual_status_lock`, `rating_history`), or delete anime |
| `POST` | `/api/anime/bulk` | Auth | Bulk actions (`set_status`, `set_tier`, `add_to_list`, `add_tag`, `delete`) across `animeIds[]` |
| `GET` | `/api/anime/:id/rating-history` | Auth | Historical rating & tier changes for an anime |
| `GET` / `POST` | `/api/lists` | Auth | List or create Custom Lists & Smart Lists (`is_smart`, `smart_rules`) |
| `PUT` / `DELETE` | `/api/lists/:id` | Auth | Update or delete a custom/smart list |
| `POST` / `DELETE` | `/api/lists/:id/items(/:animeId)` | Auth | Add or remove anime from a manual list |
| `GET` / `POST` / `DELETE` | `/api/goals(/:id)` | Auth | Create/delete completion goals (`anime_completed`, `episodes_watched`, `rewatches`) with live progress |

---

## Local AI, Taste Profile & Natural-Language Discovery

| Method | Endpoint | Access | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/discover/chips` | Auth | List 14 built-in mood & discovery intent chips |
| `POST` | `/api/discover/natural` | Auth | Natural-language + mood-chip discovery with negative constraint parsing (`"no love triangles"`), excluding completed shows unless `includeRewatches: true` |
| `GET` / `PUT` | `/api/taste-profile` | Auth | Read/save 18-axis explicit taste profile & execution preferences |
| `GET` | `/api/taste-profile/inferred` | Auth | List inferred note preferences with confidence & evidence |
| `PATCH` | `/api/taste-profile/inferred/:prefKey` | Auth | Edit strength/polarity or dismiss/restore an inferred preference |
| `POST` | `/api/ai/rebuild-embeddings` | Auth | Enqueue local ONNX (`Xenova/all-MiniLM-L6-v2`) embedding rebuild job |
| `GET` | `/api/ai/status` | Auth | Local embedding model, runtime backend, and cached vector count |
| `GET` / `POST` | `/api/recommendations/feedback` | Auth | Submit or list persistent recommendation feedback (`excellent`, `not_interested`, `already_watched`, `not_my_taste`, `wrong_reasons`) |

---

## Media Servers (Plex, Jellyfin, Emby), Sonarr/Radarr & Webhooks

| Method | Endpoint | Access | Description |
| :--- | :--- | :--- | :--- |
| `GET` / `PUT` | `/api/integrations/settings` | Auth / Admin | Read masked settings or save encrypted settings (SSRF-validated URLs) |
| `GET` / `POST` / `DELETE` | `/api/integrations/instances(/:id)` | Admin | Multi-instance server registry (Plex, Jellyfin, Emby, Sonarr, Radarr, Prowlarr, Bazarr, Seerr, qBittorrent; supports `allow_insecure_tls`) |
| `POST` | `/api/integrations/{plex,jellyfin,emby}/test` | Admin | Test server connectivity, measure latency, and discover users/libraries with stats |
| `POST` | `/api/integrations/{plex,jellyfin,emby}/sync` | Auth | Strictly idempotent watch-history sync (accepts `{ dryRun: true, instanceId }` for non-mutating preview) |
| `GET` / `POST` | `/api/integrations/{plex,jellyfin,emby}/{unimported,import}` | Auth | Browse and selectively import unlinked media server anime |
| `POST` | `/api/integrations/refresh-libraries` | Auth | Trigger library scan across all configured Plex/Jellyfin/Emby instances |
| `POST` | `/api/webhooks/{plex,jellyfin,emby}` | Secret | Timing-safe secret-verified webhooks with replay deduplication (`webhook_events`) & stale-event timestamp guard |
| `GET` / `POST` | `/api/anime/:id/arr-{details,monitor,releases,grab}` | Auth / RBAC | Inspect Sonarr/Radarr series/movies, toggle monitoring, score releases (max size, groups, duplicates, mapping anomalies), and grab releases |
| `GET` / `PUT` / `POST` | `/api/anime/:id/{availability,arr-settings,sync-watch-state}` | Auth / RBAC | Unified **7-state availability**, Sonarr/Radarr quality profile / root folder / monitoring strategy edits, and watch-state write-back |
| `GET` / `DELETE` | `/api/arr/queue(/:service/:queueId)` | Auth / RBAC | Multi-instance live download queue polling (stalled/pending-import detection) and cancellation |
| `GET` | `/api/media-center/{overview,libraries,acquisition,downloads,sync,activity,diagnostics}` | Auth | Dedicated Media Center endpoints for health/latency/sessions, library inventory/anomalies, missing/unindexed/upgrades, queue/history, cursors/dead-letter, activity log, and diagnostics |
| `GET` | `/api/media-center/diagnostics/export` | Admin | Download secret-redacted JSON diagnostic bundle |
| `POST` | `/api/media-center/{libraries/scan,acquisition/bulk,releases/auto-select,downloads/retry,sync/run,jobs/:id/retry}` | Auth / RBAC | Targeted library scan, bulk/franchise Arr ops, preference-based auto-select release, retry failed download (blocklist + search), targeted sync, and dead-letter job retry |
| `POST` | `/api/integrations/{prowlarr,bazarr,seerr,qbittorrent}/test` | Admin | Optional companion service tests (plus `/prowlarr/sync`, `/seerr/requests/:id/:action`, `/media-center/downloads/qbit/:hash/:action`) |

---

## Canonical Mapping, Franchise Relations & Uncertain Matches

| Method | Endpoint | Access | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/anime/:id/relations` | Auth | Franchise relationship graph & recommended watch order (cached via AniList) |
| `GET` / `PUT` | `/api/anime/:id/mapping(/identity\|/episode)` | Auth | Inspect or persist manual AniList/MAL/AniDB/TVDB/episode-offset overrides |
| `GET` / `POST` | `/api/anime/:id/mapping/{history,rollback}` | Auth | View canonical override audit ledger and transactionally roll back to a prior snapshot |
| `GET` / `POST` | `/api/mapping/uncertain(/:id/resolve)` | Auth | Review and approve/reject low-confidence media server matches |

---

## Importers, Rollback, Encrypted Backups, Analytics, Journal & Comparison

| Method | Endpoint | Access | Description |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/import/{preview,execute}` | Auth | Auto-detecting dry-run preview & transactional import (MAL XML/CSV, AniList JSON, Kitsu JSON, Simkl JSON, Yamtrack CSV/JSON, Sequel CSV, Moonlit JSON) |
| `GET` / `POST` | `/api/import/batches(/:id/rollback)` | Auth | List recent import batches and atomically undo an import batch |
| `GET` / `POST` / `DELETE` | `/api/backups(/:id)` | Auth | Create (plain or AES-256-GCM passphrase-encrypted), list, or delete server backup snapshots |
| `GET` / `POST` | `/api/backups/:id/{download,verify}` | Auth | Download snapshot or verify its SHA-256 checksum on disk |
| `POST` | `/api/backups/restore` | Auth | Restore uploaded or stored plain/encrypted backup snapshot (mutex-protected) |
| `GET` | `/api/analytics` | Auth | Real-data viewing analytics (`?year=&from=&to=`) |
| `GET` / `POST` / `DELETE` | `/api/journal(/:id)` | Auth | Spoiler-aware personal anime journal with cross-note FTS search (`?search=&includeSpoilers=`) |
| `GET` | `/api/journal/retrospective` | Auth | Yearly viewing retrospective (`?year=`) |
| `GET` | `/api/compare` | Auth | Explainable side-by-side comparison (`?a=ID&b=ID`) |
| `GET` / `POST` | `/api/jobs(/:id/{retry,cancel})` | Auth | Inspect background job queue, retry failed jobs, or cancel queued jobs |
