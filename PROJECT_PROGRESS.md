# Moonlit Anime — Upgrade Progress Tracker

> **Release:** Moonlit Anime v5.0 Platform Upgrade  
> **Aligned Engineering Decisions:**
> - **Runtime & Database:** Node.js 24+ & Express with unified async SQL dialect adapter (`node:sqlite` default in `DATA_DIR/anime_compass.sqlite` + optional `pg` via `DATABASE_URL`) and versioned migrations (`schema_migrations`, currently v1–v7). Sections below are a historical log; `docs/ARCHITECTURE.md` describes the current design.
> - **Local AI & Embeddings:** `@huggingface/transformers` (ONNX Runtime) running `Xenova/all-MiniLM-L6-v2` (384-dim, cached locally in `DATA_DIR/models`), with content-hash DB caching, automatic deterministic 384-dim semantic fallback, and optional Ollama override.
> - **Background Jobs:** Persistent DB-backed job queue (`background_jobs` with dedupe keys, leases, retries, exponential backoff, and startup crash recovery) running in-process inside the single container.
> - **Canonical IDs & Episode Mapping:** Zero-key hybrid resolver using locally cached community datasets (Fribb `anime-lists` + `anime-list-full` offsets), offline curated split-cour/OVA rules, Sonarr episode reconciliation, and persistent manual identity/episode overrides.
> - **Multi-User Permissions & Isolation:** Admin manages shared integration URLs/keys; per-user `user_media_server_links` strictly isolate Plex/Jellyfin watch history; admin controls `allow_non_admin_arr` RBAC toggle for Sonarr/Radarr acquisition.
> - **Weighted Sub-Ratings:** Custom templates & criteria with normalized weights (unrated `null` criteria excluded, never treated as zero), auto-syncing normalized 0–10 `personal_rating`, feeding into recommendations, and suggesting (never auto-overwriting) Tiers.
> - **Navigation & Account Center:** Dedicated full-page `#account` center with standardized sidebar across all 11 categories; Seasonal Charts + Live Downloads integrated cleanly into Discover and Watchlist.
> - **Docker Compose:** Standardized on service/container `moonlit-anime`, default port `${PORT:-3001}`, `./data:/app/data` persistence, non-root execution via `docker-entrypoint.sh` + `gosu`, and optional `--profile postgres`.

---

## 1. Repository Audit & Setup
- [x] Inspect entire backend (`server/src/*`), frontend (`client/src/*`), Docker files, scripts, and tests
- [x] Verify baseline tests pass (`engine-unit-tests.mjs` 11/11 suites + `smoke-test.mjs`)
- [x] Initialize and continuously maintain `PROJECT_PROGRESS.md`
- [x] Install required server dependencies (`pg`, `@huggingface/transformers`, `fast-xml-parser`, `fflate`) and bump `server/package.json` to `5.0.0`

## 2. Core Architecture (Database, Docker, Background Jobs)
- [x] Async unified SQL database abstraction (`server/src/db/adapter.js`) supporting `node:sqlite` (default, WAL, busy_timeout, serialized tx mutex + `AsyncLocalStorage` nested savepoints) and `pg` (`DATABASE_URL` + SQL dialect translator)
- [x] Versioned migration runner (`server/src/db/migrations.js`) with `schema_migrations`, backward-compatible upgrades for existing SQLite databases, indexes, and DB-level uniqueness constraints
- [x] Migrate all existing server modules & routes cleanly to async DB operations while preserving existing API contracts
- [x] Persistent background job queue (`server/src/jobs/queue.js`, `server/src/jobs/worker.js`, `server/src/scheduler.js`) with dedupe keys, leases, retries, exponential backoff, startup crash recovery, and API/UI status visibility
- [x] Standardized `Dockerfile` (`node:24-slim`, `gosu` + `docker-entrypoint.sh` bind-mount permission fix dropping to non-root `node`, `/app/data/{avatars,models,backups}`), `docker-compose.yml` (`moonlit-anime`, port `${PORT:-3001}`, optional `--profile postgres`, healthchecks), `docker-compose.ghcr.yml`, and `.env.example`

## 3. Metadata Caching, Canonical Identity & Episode Mapping
- [x] Persistent DB-backed metadata cache (`server/src/metadata/cache.js`) with configurable TTL, stale-while-revalidate, in-flight request deduplication, per-provider rate-limit tracking, HTTP 429 exponential backoff, retry scheduling, and graceful degradation
- [x] Canonical anime identity & episode mapping engine (`server/src/mapping/canonical.js`) covering AniList, MAL, AniDB, TVDB, TMDB, IMDB, Sonarr, Plex, Jellyfin, split cours, multi-season, OVAs, ONAs, specials, movies, recaps, and absolute numbering
- [x] Local cached Fribb `anime-lists` + `anime-list-full` offset resolver + Sonarr episode reconciliation + persistent manual identity & per-episode override CRUD & UI

## 4. Plex & Jellyfin Synchronization
- [x] Shared media-server watch-history sync core (`server/src/integrations/mediaSync.js`) with strict DB-level idempotency on `(user_id, media_id, season_number, episode_number, session_number, provider, server_id)` and transactional upserts
- [x] Upgraded Plex provider (`server/src/integrations/plex.js`): episode-level progress, completion tracking, rewatch separation, idempotent webhook endpoint (`/api/webhooks/plex`), per-user scope, detailed sync stats
- [x] Comprehensive Jellyfin provider (`server/src/integrations/jellyfin.js`): config, API key management, connection test, user & library discovery, anime & episode matching, watch-history & playback progress sync, audio stream inspection, deep links, idempotent webhook endpoint (`/api/webhooks/jellyfin`), manual & scheduled sync
- [x] Synchronization telemetry UI in `IntegrationsPanel.tsx` displaying last sync, live status, imported/updated/skipped/duplicates-prevented/failed counts, error details, and per-user Jellyfin mapping

## 5. Sonarr & Radarr Acquisition & Seasonal Charts
- [x] Upgraded `server/src/integrations/arr.js`: one-click series/season/episode monitoring, enable/disable controls, duplicate series prevention, split-cour & OVA mapping via canonical mapper
- [x] Interactive release search (`GET /api/anime/:id/arr-releases` strictly separated from `POST /api/anime/:id/arr-grab`; shows release title, quality, languages, size, indexer, protocol, seeders, and rejection reasons)
- [x] Live download progress (`GET /api/arr/queue`, `LiveDownloadsBar.tsx`, and inline `PosterCard.tsx` overlays) inside Watchlist with visibility-aware polling (no page reloads) showing queued/downloading/paused/completed/failed status, %, downloaded/total size, speed, and ETA
- [x] Seasonal Charts (`SeasonalChartsView.tsx` + `GET /api/seasonal`) & Airing Calendar (`CalendarView.tsx`) tied directly to Sonarr/Plex/Jellyfin acquisition status (`Not Monitored`, `Monitored`, `Missing`, `Downloading`, `Available Locally`, `Fully Acquired`)

## 6. Local AI, Semantic Embeddings & Hybrid Recommendations
- [x] Local embedding engine (`server/src/ai/embeddings.js`): `@huggingface/transformers` ONNX Runtime (`Xenova/all-MiniLM-L6-v2`, 384-dim) cached in `DATA_DIR/models`, content-hash DB caching, deterministic 384-dim semantic fallback, and optional Ollama override
- [x] Structured 18-axis taste profile & deep positive/negative note understanding (`server/src/ai/tasteProfile.js`) distinguishing execution nuances (e.g., post-confession relationship development vs confession-only stalling)
- [x] Explainable hybrid recommendation engine (`server/src/ai/recommender.js`): combines overall ratings, tiers, custom sub-ratings, positive/negative note vectors & traits, metadata embeddings, explicit preferences, rewatches, and recommendation feedback with MMR diversity and rich explanations
- [x] Persistent recommendation feedback loop (`excellent`, `not_interested`, `already_watched`, `not_my_taste`, `wrong_reasons`) wired in `DiscoverPage`, `DiscoverNewView`, and `AnimeDetailModal`
- [x] Upgraded AI preference export (`server/src/exporters.js`) guaranteeing ALL written notes (liked, disliked, wish_different, favorite_characters, favorite_moments, relationship_notes, story_notes, personal_notes, rewatch session notes), custom sub-ratings, templates, tiers, explicit preferences, and dealbreakers are included

## 7. Weighted Sub-Rating Templates & Rewatch Tracking
- [x] Customizable weighted sub-rating templates (`server/src/ratings/templates.js`, `RatingTemplatesPanel.tsx`, `SubRatingPanel.tsx`): create/rename/delete/reorder criteria, custom weights, rating scales, multiple templates, default template, normalized weights excluding unrated `null` criteria, MAL/AniList deltas, and recommendation integration
- [x] Rewatch session tracking (`server/src/rewatches/sessions.js`, `RewatchSessionsPanel.tsx`): first watch + subsequent rewatches, start/completion dates, individual ratings, session notes, episode progress, protected from Plex/Jellyfin overwrites, and used as a positive recommendation signal

## 8. Multi-Format Import & Lossless Export
- [x] One-click importers (`server/src/importers/index.js`, `DataManagementPanel.tsx`): auto-detection, validation, dry-run preview (added/updated/skipped/merged/conflicts), conflict strategies, and safe transactional import for MAL XML, MAL CSV, AniList JSON, Yamtrack CSV/JSON, Sequel CSV, and Moonlit Lossless JSON v5.0
- [x] Authoritative versioned Lossless JSON export (`/api/export/lossless`, schema `5.0`) + flat CSV + multi-table documented CSV ZIP (`/api/export/csv-zip`) with verified round-trip fidelity

## 9. Account Center, Profile UI & Security Hardening
- [x] Profile customization: display name, username change, bio, avatar upload/preview/replace/remove (magic-byte PNG/JPEG/WebP/GIF validation, 2 MB limit, stored under `DATA_DIR/avatars`), appearance theme/accent, language, timezone, display preferences
- [x] Full-page `#account` Center (`AccountCenterPage.tsx` + `SettingsPrimitives.tsx`) with unified sidebar across all 11 categories (General, Profile, Appearance, Privacy, Anime Preferences, Ratings, Notifications, Integrations, AI & Recommendations, Data Management, Account Security)
- [x] Security audit & hardening: strict per-user data isolation, private avatar access control, admin-only secret storage & masking, active session listing & revocation, timing-safe webhook secret validation, and `allow_non_admin_arr` RBAC enforcement

## 10. Frontend Integration, Performance, Testing & Documentation
- [x] Integrate all new backend capabilities across `App.tsx`, `FloatingNav.tsx`, `DiscoverPage.tsx`, `WatchlistPage.tsx`, `PosterCard.tsx`, `AnimeDetailModal.tsx`, `CalendarView.tsx`, `DiscoverNewView.tsx`, `TasteExportModal.tsx`, `CommandMenu.tsx`, and `AccountCenterPage.tsx`
- [x] Frontend TypeScript (`tsc --noEmit`) & Vite production build verified cleanly
- [x] Comprehensive automated verification suite (`server/scripts/v5-platform-tests.mjs`) plus existing `engine-unit-tests.mjs` and `smoke-test.mjs` all passing
- [x] Local ONNX Runtime (`Xenova/all-MiniLM-L6-v2`) 384-dim CPU inference verified directly
- [x] Docker Compose schema validation (`docker compose config` default & `--profile postgres`) + full server restart persistence test against `DATA_DIR`
- [x] Update `README.md` accurately reflecting all implemented v5.0 features

---

## Files Created / Modified

### Backend (`server/`)
- **Created:**
  - `server/src/db/adapter.js` — Unified async SQLite (`node:sqlite`) & PostgreSQL (`pg`) adapter + SQL dialect translator
  - `server/src/db/migrations.js` — Versioned migrations (`schema_migrations` v1–v4 at the time of this entry)
  - `server/src/jobs/queue.js` — Persistent DB-backed job queue (dedupe, leases, backoff, crash recovery)
  - `server/src/jobs/worker.js` — In-process concurrent background worker
  - `server/src/metadata/cache.js` — Persistent SWR metadata cache, dedupe, HTTP 429 backoff, provider health
  - `server/src/mapping/canonical.js` — Canonical identity & split-cour/OVA/special episode mapping engine
  - `server/src/integrations/mediaSync.js` — Shared idempotent watch-history sync core
  - `server/src/integrations/jellyfin.js` — Complete Jellyfin integration + webhooks
  - `server/src/ratings/templates.js` — Weighted sub-rating templates & normalized scoring
  - `server/src/rewatches/sessions.js` — Independent viewing & rewatch session tracking
  - `server/src/ai/embeddings.js` — Local ONNX (`Xenova/all-MiniLM-L6-v2`) + deterministic fallback + DB vector cache
  - `server/src/ai/tasteProfile.js` — 18-axis taste profile & execution-nuance note analyzer
  - `server/src/ai/recommender.js` — Explainable hybrid recommendation scorer + MMR diversity + feedback loop
  - `server/src/importers/index.js` — Multi-format auto-detecting preview/execute importers
  - `server/src/routes/v5Routes.js` — All v5 REST, webhook, avatar, import/export, and acquisition endpoints
  - `server/scripts/v5-platform-tests.mjs` — Comprehensive 16-point automated v5 verification suite
- **Modified:** `server/package.json`, `server/package-lock.json`, `server/src/db.js`, `server/src/auth.js`, `server/src/index.js`, `server/src/scheduler.js`, `server/src/anilist.js`, `server/src/airing.js`, `server/src/discovery.js`, `server/src/exporters.js`, `server/src/feedback.js`, `server/src/tierEngine.js`, `server/src/csvImporter.js`, `server/src/seedTasteProfile.js`, `server/src/integrations/plex.js`, `server/src/integrations/arr.js`, `server/src/integrations/notifications.js`, `server/scripts/engine-unit-tests.mjs`

### Frontend (`client/`)
- **Created:**
  - `client/src/pages/AccountCenterPage.tsx` — Standardized 11-category `#account` center & profile/avatar management
  - `client/src/components/settings/SettingsPrimitives.tsx` — Reusable settings UI primitives & `UserAvatar`
  - `client/src/components/settings/RatingTemplatesPanel.tsx` — Weighted sub-rating template editor
  - `client/src/components/settings/DataManagementPanel.tsx` — Multi-format import preview/executor, exports & cache health
  - `client/src/components/settings/AiTastePanel.tsx` — 18-axis taste profile, ONNX embedding status & feedback log
  - `client/src/components/SeasonalChartsView.tsx` — Seasonal charts with 6 Sonarr/local acquisition badges
  - `client/src/components/LiveDownloadsBar.tsx` — Visibility-aware live Sonarr/Radarr downloads strip & hook
  - `client/src/components/detail/SubRatingPanel.tsx` — Per-anime weighted sub-rating scorer & community comparison
  - `client/src/components/detail/RewatchSessionsPanel.tsx` — Independent first-watch & rewatch session manager
  - `client/src/components/detail/ArrAcquisitionPanel.tsx` — Season/episode monitoring, interactive release search vs grab, and manual canonical/episode mapping overrides
- **Modified:** `client/src/types.ts`, `client/src/api.ts`, `client/src/App.tsx`, `client/src/components/FloatingNav.tsx`, `client/src/components/AnimeDetailModal.tsx`, `client/src/components/IntegrationsPanel.tsx`, `client/src/components/PosterCard.tsx`, `client/src/components/CalendarView.tsx`, `client/src/components/DiscoverNewView.tsx`, `client/src/components/TasteExportModal.tsx`, `client/src/components/CommandMenu.tsx`, `client/src/pages/DiscoverPage.tsx`, `client/src/pages/WatchlistPage.tsx`

### Infrastructure & Docs
- **Created:** `docker-entrypoint.sh`, `PROJECT_PROGRESS.md`
- **Modified:** `Dockerfile`, `docker-compose.yml`, `docker-compose.ghcr.yml`, `.env.example`, `README.md`

---

## Tests Executed & Actual Results

1. **Frontend TypeScript Check:** `.\client\node_modules\.bin\tsc.cmd -p client\tsconfig.json --noEmit` → **PASS (0 errors)**
2. **Frontend Production Build:** `npm.cmd --prefix client run build` → **PASS** (`dist/index.html` + chunked bundles built in 7.47s)
3. **Engine Unit Tests:** `node server/scripts/engine-unit-tests.mjs` → **PASS (11/11 suites)**
4. **v5 Platform Verification Suite:** `node server/scripts/v5-platform-tests.mjs` → **PASS (all 16 automated checks):**
   - `#01` Repeated Plex sync & webhooks: 0 duplicates (`rows=3, prevented=3`)
   - `#02` Repeated Jellyfin sync & webhooks: 0 duplicates (`rows=5, prevented=2`)
   - `#03` Rewatching preserves Session #1 across Plex/Jellyfin re-syncs (`2 distinct sessions intact`)
   - `#04` Split-cour *Attack on Titan S3 Part 2* maps to Sonarr TVDB `267440` S3 +12 offset (`S03E13`), zero duplicate adds, read-only interactive release search vs explicit grab, live queue `75%`
   - `#05` OVAs/Specials map to Season 0 & manual episode override persists (`S0E1 -> TVDB S0E4`)
   - `#06` AniList HTTP 429 degrades gracefully from persistent DB cache with cooldown recorded
   - `#07` Positive written notes boost nuanced match (`post-confession=79%` vs `stalling=36%`)
   - `#08` Negative written notes & `not_my_taste` feedback lower score (`79% -> 46%`)
   - `#09` AI Markdown export includes all positive, negative, wish-different, relationship, general, sub-rating, and rewatch session notes
   - `#10` Lossless JSON export/import round-trip + MAL XML auto-detect import + multi-table CSV ZIP (7 valid files)
   - `#11` Custom weighted sub-ratings exclude unrated `null` criteria (`weightedScore=9.0`) & survive export/import
   - `#12` Exact Tier-list assignments and `tier_position` ordering survive export/import
   - `#13` Multi-user isolation, secret masking, magic-byte avatar rejection (`<svg>` rejected with 400), and `allow_non_admin_arr` 403 enforcement
   - `#14` Default SQLite works out of the box with `DATABASE_URL` unset
   - `#15` Full server stop & restart against persistent `DATA_DIR` preserves SQLite DB, users, avatars, sessions, and sub-ratings
   - `#16` Background jobs deduplicate active keys, retry with future exponential backoff, and recover orphaned `running` leases without duplicating rows; PG SQL dialect translator verified
5. **Existing Regression Smoke Test:** `node server/scripts/smoke-test.mjs` → **PASS (v5.0.0)**
6. **Local ONNX Embedding Probe:** Live inference with `@huggingface/transformers` → **PASS** (`{"dim":384,"activeBackend":"onnx:Xenova/all-MiniLM-L6-v2","onnxLoadError":null}`)
7. **Docker Compose Validation & Live Container Deployment (`192.168.1.6:3002`):**
   - `docker compose config --quiet` (default & `--profile postgres`) → **PASS**
   - Live Docker multi-stage build, v4.1.0 → v5.0.0 SQLite migration (cloned `VACUUM INTO` snapshot from port 3001: 1 user `razvan`, 48 anime, `schema_migrations` v1–v4), non-root `gosu` runtime (`Uid: 1000`), and `docker compose restart` persistence → **PASS** (`{"status":"ok","version":"5.0.0","dialect":"sqlite","users":1,"anime":48}`)

---

## Remaining Limitations & External Verification Required

- **Live External Media/Arr/PostgreSQL Instances:** Plex, Jellyfin, Sonarr, Radarr, and AniList 429 flows were thoroughly verified against realistic local HTTP mock servers on `127.0.0.1`, and PostgreSQL SQL translation was unit-tested (`translateSqlForPg`), while live Plex/Jellyfin/Sonarr/Radarr sync tests against production homelab services and a live PostgreSQL 16 instance remain to be exercised from the UI when desired.
- **Unused Legacy File Retained:** `client/src/components/AccountModal.tsx` is no longer mounted (`App.tsx` now routes to the full-page `AccountCenterPage.tsx`) and can be deleted cleanly if desired once you confirm no external references rely on it.
