# Moonlit Anime — Media Integration Audit & Implementation Tracker (`MEDIA_INTEGRATION_IMPLEMENTATION.md`)

**Baseline:** Moonlit Anime `v5.0.0` + v6 Evolution (SQLite WAL default + optional PostgreSQL, Node 24, React 18 / TypeScript / Vite 6)
**Scope:** Complete audit, rebuild, and end-to-end implementation of Plex, Jellyfin, Sonarr, Radarr, anime-specific episode resolution, unified 7-state media availability, centralized sync orchestration, optional integrations (Prowlarr, Bazarr, Seerr, qBittorrent), dedicated Media Center dashboard, enhanced Anime Detail Availability & Acquisition panel, and automated unit/integration/failure/regression test suites.

---

## 1. Initial Codebase Audit Classification

| Area / Feature | Baseline Classification | Root Cause / Gaps Found | Target Status |
| :--- | :--- | :--- | :--- |
| Multi-instance Plex / Jellyfin / Sonarr / Radarr execution | **Partially implemented** | `integration_instances` table existed, but adapters only queried primary `integration_settings` singletons and lacked per-instance latency, version, & self-signed TLS options | Implementing in `core.js` + adapters |
| Unified episode-level 7-state Media Availability (`monitored`, `missing`, `downloading`, `imported`, `indexed`, `playable`, `watched`) | **Missing** | Only series-level booleans (`plex_available`, `jellyfin_available`) existed; no per-episode indexed file table, no subtitle/codec/HDR/duplicate/inaccessible/unindexed-import tracking | Implementing in Migration v6 + `core.js` + adapters |
| Plex Adapter (libraries, streams, HDR/codecs/subtitles, active sessions, write-back, targeted scan, removed/duplicate detection) | **Implemented, needs improvement** | Only inspected first episode's audio streams; no subtitles/codec/HDR/file info, no active sessions, no targeted library scan, no multi-server tracking, no stale event guard | Upgrading `plex.js` |
| Jellyfin Adapter (first-class parity, write-back scrobble/unscrobble, active sessions, streams/HDR/subtitles, targeted scan) | **Implemented, needs improvement** | Missing watch-state write-back (`PlayedItems`), missing active sessions (`/Sessions`), missing full video/audio/subtitle/HDR/file extraction, missing targeted refresh | Upgrading `jellyfin.js` |
| Sonarr Adapter (download clients, language profiles, quality/root folder change, monitoring strategies, history, retry/pause/resume, quality upgrades, auto-select release, bulk ops, franchise monitoring) | **Implemented, needs improvement** | Only supported single-series add/monitor/search/grab/queue/cancel; missing bulk ops, quality profile/root folder edits, download clients, history, stalled/unimported detection, upgrade recommendations, auto-select | Upgrading `arr.js` |
| Radarr Adapter (movie-specific parity, bulk ops, quality/root folder edits, history, auto-select, upgrades, retry) | **Partially implemented** | Minimal movie add/search/grab; lacked Radarr-specific quality profile/root folder edits, movie history, upgrade comparison, auto-select, bulk movie management | Upgrading `arr.js` |
| Anime-Specific Intelligence (absolute numbering, fansub groups, release-mapping validation, duplicate detection, manual override protection) | **Implemented, needs improvement** | Good split-cour/OVA offsets in `canonical.js`, but lacked release-title absolute episode parser, incorrect release-mapping detector, and duplicate release/media detector | Extending `canonical.js` + `arr.js` |
| Centralized Sync Engine (cursors, incremental vs full reconciliation, jitter backoff, dead-letter queue, stale-event guard, activity timeline) | **Partially implemented** | Had idempotent `watch_history` upserts and job queue, but lacked `sync_cursors`, `media_activity_log`, dead-letter handling, backoff jitter, and stale-event timestamp protection | Upgrading `mediaSync.js`, `jobs/queue.js`, `core.js` |
| Optional Integrations (Prowlarr, Bazarr, Seerr, qBittorrent) | **Missing** | Not present in baseline | Implementing in `server/src/integrations/extras.js` |
| Dedicated Media Center Dashboard (9 sections) | **Missing** | Integration settings buried inside `AccountCenterPage`; no Overview/Libraries/Acquisition/Downloads/Release Search/Sync/Activity/Diagnostics hub | Building `MediaCenterPage.tsx` |
| Anime Detail Page Availability & Acquisition Section | **Partially implemented** | `ArrAcquisitionPanel.tsx` showed Sonarr/Radarr seasons & search, but lacked 7-state availability, media server stream/codec/HDR/subtitle/duplicate details, quality profile switcher, upgrade recommendations, and sync/refresh actions | Upgrading `ArrAcquisitionPanel.tsx` |
| Comprehensive Automated Tests (unit, integration, failure, regression) | **Partially implemented** | Existing suites tested v5 & v6 basics; need dedicated tests for multi-instance, 7-state availability, Plex/Jellyfin write-back & streams, Sonarr/Radarr bulk/upgrades/history, optional integrations, and failure scenarios (timeout, 401, malformed JSON, stale webhook, concurrent sync) | Building `media-integration-tests.mjs` |

---

## 2. Database Changes (Migration v6)
- `media_availability` table (per-server, per-episode/movie indexed files, resolution, video/audio codecs, audio/subtitle languages, HDR, size, path, accessibility, copy count, removal tracking) + unique constraint & indexes.
- `sync_cursors` table (incremental & full reconciliation cursors per user/provider/instance/library).
- `media_activity_log` table (unified chronological activity & failure timeline).
- Additive columns on `integration_instances`: `server_version`, `last_latency_ms`, `allow_insecure_tls`.

---

## 3. Execution Progress
- [x] Initial repository audit & gap classification
- [ ] Migration v6 + shared integration core (`core.js`, `db.js`, `queue.js`, `mediaSync.js`)
- [ ] Upgraded Plex & Jellyfin adapters (full stream inspection, active sessions, write-back, targeted scans, multi-instance, 7-state availability indexing)
- [ ] Upgraded Sonarr & Radarr adapters + Anime release-mapping intelligence (bulk ops, quality/root folder change, download clients, history, stalled/pending-import detection, upgrade detection, auto-select)
- [ ] Optional Prowlarr, Bazarr, Seerr, qBittorrent adapters (`extras.js`)
- [ ] Unified Media Center REST routes (`mediaCenterRoutes.js`) & Diagnostics export
- [ ] Dedicated Media Center UI (`MediaCenterPage.tsx`, 9 tabs) + Upgraded `ArrAcquisitionPanel.tsx`
- [ ] Automated unit, integration, failure & regression tests (`media-integration-tests.mjs`) + full test suite pass
- [ ] Documentation updates (`README.md`, `docs/API.md`, `docs/ARCHITECTURE.md`, `docs/MEDIA_INTEGRATIONS.md`)

---

## 4. External Dependencies & Real-World Verification Requirements
- Live Plex, Jellyfin, Sonarr, Radarr, Prowlarr, Bazarr, Seerr, and qBittorrent servers require operator-provided host URLs and API credentials. Automated verification uses realistic local `127.0.0.1` mock servers covering happy paths and failure modes; real-world verification commands and checklist will be documented in the Final Report.
