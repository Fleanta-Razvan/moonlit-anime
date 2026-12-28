# Moonlit Anime — `alpha` Branch Release Summary

**Branch:** `alpha`
**Base:** `v5.0.0` (`main` commit `9928f3d`)
**Purpose:** Active development snapshot combining the completed & verified **v6 Evolution** release and the initial **Media Integration Audit & Unified Core** foundation.

---

## 1. Completed & Verified (v6 Evolution)

- **Security & Privacy Hardening (`server/src/security.js`):**
  - AES-256-GCM at-rest encryption for integration secrets (`enc:v1:`) with live key rotation (`POST /api/security/rotate-keys`).
  - SSRF protection (`validateOutboundUrl`) blocking cloud metadata IPs, link-local, and embedded credentials while permitting homelab LAN hosts.
  - Webhook replay protection ledger (`webhook_events`) across Plex, Jellyfin, and Emby webhooks.
  - Strict CSP, `Permissions-Policy`, and CSRF Origin guard middleware.
  - Self-service account deletion (`DELETE /api/profile/account`) with password confirmation and last-admin protection.
- **Database, Backups & Reliability (`server/src/backups.js`, `server/src/db/migrations.js`):**
  - Additive Schema v5 migration (14 new tables + 5 indexes) and SQLite/PostgreSQL ANSI compatibility fixes.
  - `PRAGMA integrity_check` & `foreign_key_check`, atomic SHA-256 verified backups, optional AES-256-GCM encrypted backups (`scrypt`), retention policy, scheduled backup job, and restore lock.
  - Job queue manual retry & cancel endpoints (`POST /api/jobs/:id/retry`, `POST /api/jobs/:id/cancel`).
- **Media Server & Acquisition Upgrades (`server/src/integrations/`):**
  - **Emby** full integration (`emby.js`: test, sync, dry-run, webhook, unimported picker, deep link, scheduler).
  - Plex & Jellyfin dry-run sync and multi-instance server registry (`integration_instances`).
  - Sonarr/Radarr release preference scoring (resolution, codec, HDR, language, preferred/blocked groups), queue cancellation, and post-acquisition media library refresh.
  - **Telegram Bot** & **Email/SMTP-Relay** notification channels with DB-backed deduplication (`notification_log`).
- **Canonical Metadata & Relationship Graph (`server/src/mapping/relations.js`):**
  - Mapping audit history & transactional rollback (`canonical_mapping_history`) synced back to `anime` rows.
  - Uncertain Match Review Queue (`uncertain_matches`).
  - Anime Relationship Graph & Watch Order (`anime_relations` + `RelationsAndHistoryPanel.tsx`).
- **Local AI & Natural-Language Discovery (`server/src/ai/`):**
  - Sentence-level negation & conditional detection, contradiction tracking, editable/dismissible inferred preferences, and `ai_enabled` toggle.
  - Natural-Language Mood Discovery bar (`NaturalDiscoveryBar.tsx`, `nlDiscovery.js`) with 14 intent chips and negative constraints.
- **Tracking, Lists, Importers & Analytics:**
  - Custom Lists & Smart Lists (`lists.js`), bulk watchlist operations, completion goals, rating history, and `on_hold`/`manual_status_lock` sync protection.
  - **Kitsu JSON** & **Simkl JSON** auto-detected importers + atomic import batch rollback (`import_batches`).
  - **Insights Page** (`InsightsPage.tsx`): real-data Analytics (`analytics.js`), Personal Anime Journal (`journal.js`) with spoiler filter & FTS, and Side-by-Side Anime Comparison.
- **Performance, UI & Offline PWA:**
  - Route-level & modal `React.lazy()` code splitting (initial app JS chunk reduced from `379.78 kB` to `150.33 kB`, **-60.4% raw / -55.3% gzip**).
  - Light theme (`data-theme="light"`), offline PWA snapshot cache & reconnect mutation queue (`sw.js`, `offlineQueue.ts`).
  - 10,000-anime scalability optimization (capped anchor vectors & watchlist fast-path).
  - Removed unused legacy `AccountModal.tsx`.
- **Previous Verification:**
  - `npm --prefix server test`: 11/11 engine unit, 16/16 v5 platform, 16/16 v6 evolution tests, and smoke test PASSED.
  - `tsc -p client/tsconfig.json --noEmit` & `npm --prefix client run build`: PASSED.

---

## 2. Added Foundation (Media Integration Rebuild — In Progress)

- **Audit & Tracker:** Added `MEDIA_INTEGRATION_IMPLEMENTATION.md` classifying baseline gaps across Plex, Jellyfin, Sonarr, Radarr, anime numbering, sync orchestration, and optional integrations.
- **Database Migration v6 (`server/src/db/migrations.js`):**
  - Additive columns on `integration_instances`: `server_version`, `last_latency_ms`, `allow_insecure_tls`.
  - New `media_availability` table for per-server, per-episode/movie indexed inventory & stream metadata.
  - New `sync_cursors` table for incremental & full reconciliation cursors.
  - New `media_activity_log` table for unified activity & failure timeline.
- **Shared Integration Core (`server/src/integrations/core.js`):**
  - Secret redaction (`redactSecrets`), URL normalization/joining with subpath support, resilient `integrationHttpRequest` (SSRF-guarded, scoped `allowInsecureTls`, backoff + jitter, measured latency).
  - `resolveInstancesForService` merging primary `integration_settings` with `integration_instances`.
  - Activity logging, sync cursor helpers, and unified **7-state availability model** (`buildUnifiedAnimeAvailability`: `monitored`, `missing`, `downloading`, `imported`, `indexed`, `playable`, `watched`).
- **DB & Sync Engine Prep (`server/src/db.js`, `server/src/jobs/queue.js`, `server/src/integrations/mediaSync.js`):**
  - Added secret/URL keys for optional Prowlarr, Bazarr, Seerr, and qBittorrent services.
  - Extended `integration_instances` CRUD for all 9 service types and health telemetry columns.
  - Added `dead_letter` terminal job status after max retries in `jobs/queue.js`.
  - Added stale out-of-order event timestamp guard in `upsertCanonicalWatchEvent`.

> **Note:** The Media Integration Rebuild foundation above is **in progress** and has not yet been re-tested with the upcoming adapter upgrades (`plex.js`, `jellyfin.js`, `arr.js`, `extras.js`, `mediaCenterRoutes.js`, `MediaCenterPage.tsx`, and `media-integration-tests.mjs`).

---

## 3. Repository Workflow Rule Added

- Added `AGENTS.md` establishing that **after every coding session, updated code must be automatically committed and pushed to the `alpha` branch on GitHub (`origin/alpha`)**.
