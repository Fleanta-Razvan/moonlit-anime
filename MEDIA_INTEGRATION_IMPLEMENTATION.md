# Moonlit Anime — Media Integration Audit & Implementation Tracker (`MEDIA_INTEGRATION_IMPLEMENTATION.md`)

**Baseline:** Moonlit Anime `v5.0.0` + v6 Evolution (SQLite WAL default + optional PostgreSQL, Node 24, React 18 / TypeScript / Vite 6)
**Completed Scope:** Full audit, architectural unification, bug fixes, Plex/Jellyfin/Sonarr/Radarr rebuild, anime release/mapping intelligence, 7-state episode-level media availability, centralized sync cursors & dead-letter recovery, optional Prowlarr/Bazarr/Seerr/qBittorrent integrations, dedicated 9-tab Media Center UI, upgraded Anime Detail Availability & Acquisition panel, automated unit/integration/failure/regression test suite, and complete documentation.

---

## 1. Audit Classification & Final Verification Status

| Area / Feature | Baseline | Final Status | Verification Evidence |
| :--- | :--- | :--- | :--- |
| Unified Integration Core (`core.js`: multi-instance, reverse-proxy subpaths, scoped self-signed TLS, latency, retries w/ jitter, secret redaction) | Partially implemented | **VERIFIED** (mocked) / **NEEDS MANUAL VERIFICATION** (live TLS homelab) | `media-integration-tests.mjs` #01, #04, #07, #11, #12 |
| Unified 7-State Media Availability (`monitored`, `missing`, `downloading`, `imported`, `indexed`, `playable`, `watched` + unindexed import detection) | Missing | **VERIFIED** | `media-integration-tests.mjs` #06 (`ep6` imported=true, indexed=false, playable=false, unindexedImport=true) |
| Plex Adapter (multi-instance, full stream/HDR/DV/subtitles/file/duplicate/inaccessible/removed extraction, active sessions, targeted scan, write-back, webhooks) | Implemented, needed improvement | **VERIFIED** (mocked) / **NEEDS MANUAL VERIFICATION** (real Plex) | `media-integration-tests.mjs` #04, #11, #12 + `v5-platform-tests.mjs` #01 |
| Jellyfin Adapter (first-class parity, multi-instance, full stream extraction, active sessions, scheduled scan status, targeted refresh, **`PlayedItems` write-back**, webhooks) | Implemented, needed improvement | **VERIFIED** (mocked) / **NEEDS MANUAL VERIFICATION** (real Jellyfin) | `media-integration-tests.mjs` #05, #11, #13 + `v5-platform-tests.mjs` #02 |
| Sonarr Adapter (multi-instance, root/quality/language/download-client discovery, profile/root/strategy switching, scored + auto-select releases, stalled/pending-import queue, retry failed, history, cutoff upgrades, bulk & franchise ops) | Implemented, needed improvement | **VERIFIED** (mocked) / **NEEDS MANUAL VERIFICATION** (real Sonarr) | `media-integration-tests.mjs` #07, #08, #09 + `v5-platform-tests.mjs` #04 + `v6-evolution-tests.mjs` #07 |
| Radarr Adapter (multi-instance, movie-specific profile/root edits, discovery, release scoring/auto-select, queue/retry/history, upgrades, bulk ops) | Partially implemented | **VERIFIED** (mocked) / **NEEDS MANUAL VERIFICATION** (real Radarr) | `media-integration-tests.mjs` #06, #07, #08 |
| Anime-Specific Intelligence (fansub group & absolute episode parser, split-cour/OVA mismatch warnings, duplicate release & duplicate anime detection, manual override protection) | Implemented, needed improvement | **VERIFIED** | `media-integration-tests.mjs` #02, #03, #14 + `v5-platform-tests.mjs` #04, #05 |
| Centralized Sync Engine (`sync_cursors`, `media_activity_log`, stale out-of-order webhook guard, concurrent coalescing, `dead_letter` job queue + manual recovery) | Partially implemented | **VERIFIED** | `media-integration-tests.mjs` #11, #13, #14 + `v5-platform-tests.mjs` #16 |
| Optional Companion Integrations (Prowlarr, Bazarr, Seerr, qBittorrent) | Missing | **VERIFIED** (mocked) / **NEEDS MANUAL VERIFICATION** (live servers) | `media-integration-tests.mjs` #10 |
| Dedicated Media Center Dashboard (`MediaCenterPage.tsx`, 9 tabs + `#media` nav + CommandMenu) | Missing | **VERIFIED** (TS + Vite build + API wiring) | `tsc --noEmit` (0 errors) + `vite build` (`MediaCenterPage` 11.60 kB gzip) |
| Upgraded Anime Detail Availability & Acquisition Panel (`ArrAcquisitionPanel.tsx`) | Partially implemented | **VERIFIED** (TS + Vite build + API wiring) | `tsc --noEmit` + `vite build` |

---

## 2. Confirmed Bugs Fixed During Audit
1. **Plex Refresh Broken Key (`server/src/integrations/arr.js`):** `triggerMediaServerRefresh()` checked `settings.plex_section_id`, whereas the stored setting key is `plex_library_section_id`. Fixed to iterate all configured Plex, Jellyfin, and Emby instances via `resolveInstancesForService` with correct section/library IDs.
2. **Arr Non-Admin Permission Key Mismatch (`server/src/routes/v6Routes.js`):** `canUseArrDownloads()` read `settings.arr_allow_non_admin` from `integration_settings`, whereas `index.js` & `v5Routes.js` store `allow_non_admin_arr` in `app_config`. Unified across `v6Routes.js` and `mediaCenterRoutes.js`.
3. **Stale Out-of-Order Playback Webhooks (`server/src/integrations/mediaSync.js`):** Older non-completed playback webhooks could previously update records out of order. Added a 5-second timestamp freshness guard returning `{ action: 'stale_ignored' }`.
4. **Silent Exhausted Background Jobs (`server/src/jobs/queue.js`):** Exhausted jobs transitioned to `failed` identically to retryable errors. Exhausted jobs now transition to explicit `dead_letter` status with manual recovery via `POST /api/media-center/jobs/:id/retry`.
5. **Single-Instance Only Execution (`plex.js`, `jellyfin.js`, `arr.js`):** Existing `integration_instances` rows were stored in DB but ignored by adapters. All adapters now resolve primary + multi-instance servers through `resolveInstancesForService()`.

---

## 3. Database Changes (Migration v6 — Non-Destructive & Additive)
- `integration_instances`: added `server_version`, `last_latency_ms`, `allow_insecure_tls`.
- `media_availability`: per-server, per-episode/movie indexed inventory with resolution, video codec, audio codecs/languages, subtitle languages, HDR format, file path/size, accessibility, copy count, `last_seen_at`, `removed_at`, and `UNIQUE(user_id, provider, server_id, external_item_id)`.
- `sync_cursors`: incremental & full reconciliation cursors per `(user_id, provider, instance_id, library_id)`.
- `media_activity_log`: bounded chronological activity & diagnostics timeline per user.

---

## 4. Files Created & Modified
- **Created:**
  - `server/src/integrations/core.js`
  - `server/src/integrations/extras.js`
  - `server/src/routes/mediaCenterRoutes.js`
  - `server/scripts/media-integration-tests.mjs`
  - `client/src/pages/MediaCenterPage.tsx`
  - `docs/MEDIA_INTEGRATIONS.md`
  - `MEDIA_INTEGRATION_IMPLEMENTATION.md`
- **Modified:**
  - `server/src/db/migrations.js`, `server/src/db.js`, `server/src/jobs/queue.js`, `server/src/integrations/mediaSync.js`
  - `server/src/integrations/plex.js`, `server/src/integrations/jellyfin.js`, `server/src/integrations/arr.js`, `server/src/mapping/canonical.js`
  - `server/src/index.js`, `server/src/routes/v6Routes.js`, `server/package.json`
  - `client/src/types.ts`, `client/src/api.ts`, `client/src/components/detail/ArrAcquisitionPanel.tsx`
  - `client/src/components/FloatingNav.tsx`, `client/src/components/CommandMenu.tsx`, `client/src/App.tsx`
  - `README.md`, `docs/API.md`, `docs/ARCHITECTURE.md`

---

## 5. Remaining Manual / Real-World Verification Checklist
Automated tests verify all adapters, endpoints, failure modes, and UI builds using realistic local `127.0.0.1` mock HTTP servers. Real-world homelab verification against live operator servers remains:
1. Test live **Plex** server(s) (verify real `Media.Part.Stream` HDR/DV & multi-copy detection, active stream playback display, targeted section refresh, and scrobble write-back).
2. Test live **Jellyfin** server(s) (verify `PlayedItems` write-back, `/Sessions` active playback, scheduled library scan progress, and Jellyfin Webhook Plugin delivery).
3. Test live **Sonarr v3/v4** & **Radarr v4/v5** (verify real indexer release search, auto-select grab, quality profile/root folder edits, stalled/failed retry, and cutoff quality upgrade list).
4. Optional: Verify live **Prowlarr**, **Bazarr**, **Seerr**, and **qBittorrent** connectivity & controls if used in your stack.
5. Verify a live homelab server behind a reverse proxy subpath (e.g. `https://media.lan/sonarr`) with a self-signed certificate (`allow_insecure_tls = true`).

## Update 2026-12-29

Integration requests now go through `server/src/safeRequest.js` (pinned DNS, safe redirects), and shared download data follows `server/src/visibility.js`. Verified against local HTTP mocks only, not live services.
