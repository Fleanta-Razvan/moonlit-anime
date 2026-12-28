# Moonlit Anime — Media Integration Guide (`docs/MEDIA_INTEGRATIONS.md`)

Moonlit Anime integrates **Plex**, **Jellyfin**, **Emby**, **Sonarr**, and **Radarr** (plus optional **Prowlarr**, **Bazarr**, **Seerr**, and **qBittorrent**) through a unified orchestration layer (`server/src/integrations/core.js`) and dedicated **Media Center** dashboard (`#media`).

---

## 1. Unified Architecture

- **Independent Adapters, Shared Core:** `plex.js`, `jellyfin.js`, `emby.js`, `arr.js`, and `extras.js` implement provider-specific APIs without collapsing service behavior into a lowest common denominator, while sharing:
  - `integrationHttpRequest` (SSRF-validated URLs, custom ports, reverse-proxy URL base paths like `/sonarr` or `/jellyfin`, HTTPS, scoped per-instance self-signed TLS `allow_insecure_tls`, configurable timeouts, exponential backoff with jitter retries, malformed non-JSON rejection, measured API latency `latencyMs`, and secret redaction).
  - `resolveInstancesForService` (seamlessly merges primary `integration_settings` as instance `#0` with all enabled multi-instance `integration_instances` rows).
  - AES-256-GCM at-rest secret encryption (`server/src/security.js`).
  - Graceful per-service degradation: an offline Plex server reports `ok: false` with its redacted error without affecting other Plex instances, Jellyfin, Sonarr, or Radarr.

---

## 2. Supported Services & Versions

| Service | Minimum Recommended Version | Capabilities |
| :--- | :--- | :--- |
| **Plex Media Server** | 1.32+ (tested against 1.40/1.41 API) | Multi-server discovery, library stats, targeted section scans, active sessions, video/codec/HDR/Dolby Vision/audio/subtitle/file/accessibility/multi-copy extraction, idempotent watch-history sync, scrobble write-back, replay-protected webhooks, direct playback links |
| **Jellyfin** | 10.9+ / 10.10+ | First-class parity: multi-server & multi-user discovery, scheduled scan status, active sessions, targeted library refresh, full `MediaStreams`/`MediaSources` extraction, idempotent watch-history sync, **`PlayedItems` write-back**, replay-protected webhooks, direct web links |
| **Emby** | 4.8+ | Multi-user sync, dry-run previews, webhook replay protection, uncertain match queue, direct web links |
| **Sonarr** | v3 / v4 (`API v3`) | Multi-instance, root folder (`freeSpace`), quality & language profiles (v4 404 safe), download clients, series/season/episode monitoring, monitoring strategies (`all`/`future`/`missing`/`existing`/`firstSeason`/`latestSeason`/`none`), quality profile & root folder switching, split-cour & Season 0 OVA mapping, scored & auto-select release search, stalled/failed/pending-import queue detection, failed retry (blocklist + targeted re-search), download history, cutoff quality upgrades, bulk & franchise monitoring |
| **Radarr** | v4 / v5 (`API v3`) | Multi-instance, root folders, quality profiles, download clients, movie add/monitor/unmonitor, quality profile & root folder switching, interactive & auto-select release search, download queue/cancel/retry, history, cutoff quality upgrades, bulk movie management |
| **Prowlarr** *(optional)* | v1 (`API v1`) | Indexer discovery, failing-indexer status, one-click `ApplicationIndexerSync` |
| **Bazarr** *(optional)* | v1.4+ | Missing episode & movie subtitle counts/details, language profile discovery |
| **Seerr (Jellyseerr/Overseerr)** *(optional)* | v1.33+ / v2+ | Pending media request overview and admin approve/decline actions |
| **qBittorrent** *(optional)* | v4.5+ / v5+ (`WebUI API v2`) | Cookie-session auth (`/api/v2/auth/login`), transfer speeds, active/stalled/failed/completed torrents, pause/resume/delete |

---

## 3. Unified 7-State Media Availability Model

Moonlit tracks individual indexed episodes and movies in `media_availability` (`UNIQUE(user_id, provider, server_id, external_item_id)`) and exposes **7 strictly independent states** via `GET /api/anime/:id/availability`:

1. **Monitored** — Series/season/episode or movie is monitored in Sonarr/Radarr.
2. **Missing** — Not indexed, not imported by Arr, and not actively downloading.
3. **Downloading** — Present in active Sonarr/Radarr download queue (`queued`/`downloading`/`paused`).
4. **Imported** — Reported as `hasFile: true` by Sonarr or Radarr.
5. **Indexed** — Present in at least one connected Plex or Jellyfin library scan (`media_availability`).
6. **Playable** — Indexed AND marked accessible on disk (`accessible = 1` on Plex/Jellyfin).
7. **Watched** — Completed in canonical `watch_history` / `episodes_progress`.

> **Important Guarantee:** An episode imported by Sonarr (`hasFile: true`) is **never** automatically marked `playable` until Plex or Jellyfin actually indexes it. Imported-but-not-yet-indexed files are surfaced under **Unindexed Imports** with a one-click **Refresh Library** action.

---

## 4. Anime-Specific Identity, Mapping & Release Intelligence

- **Canonical Identities & Episode Offsets (`server/src/mapping/canonical.js`):**
  - Maps AniList, MAL, AniDB, TVDB, TMDB, IMDb, Sonarr, Plex, and Jellyfin IDs.
  - Handles split cours (e.g. *Attack on Titan S3P2* → TVDB S3 +12 offset), multi-season shows, OVAs/ONAs/Specials (Season 0), and movies.
  - **Manual Override Precedence:** Any manual identity or episode override (`manual_override = 1` / `is_manual_override = 1`) is unconditionally preserved across all automatic Plex, Jellyfin, and Sonarr syncs.
- **Release Title Intelligence (`parseAnimeReleaseTitle`, `detectReleaseMappingIssues`):**
  - Parses fansub groups (`[SubsPlease]`, `[EMBER]`, `-Group`), absolute episode numbers (`- 1071`), season/episode numbers, resolution, codec (`AV1`, `HEVC`, `x264`), HDR (`Dolby Vision`, `HDR10+`, `HDR10`, `10-bit`), Dual Audio, subtitles, and batch/special tags.
  - Detects duplicate releases across indexers, enforces `maxSizeGb` caps and `blockedGroups`, and emits explicit warnings when a release's season/episode/title appears mismatched against the target anime's canonical mapping.

---

## 5. Synchronization, Webhooks & Recovery

- **Idempotency & Stale Protection (`server/src/integrations/mediaSync.js`):**
  - Watch events use transactional upserts keyed by `(user_id, media_id, season_number, episode_number, session_number, provider, server_id)`.
  - Out-of-order older progress webhooks (`watchedAt < existing.last_watched_at - 5s`) return `stale_ignored` instead of regressing newer state.
  - Duplicate webhooks within the 300s window are blocked via SHA-256 fingerprints in `webhook_events`.
- **Cursors, Dead-Letter Jobs & Reconciliation:**
  - `sync_cursors` records per-server/library reconciliation timestamps, seen/added/removed item counts, and measured latency.
  - Background jobs retry with exponential backoff + jitter and move to `dead_letter` once `max_attempts` is exhausted, where they can be inspected and manually re-queued in **Media Center → Synchronization**.
- **Webhook Endpoints:**
  - Plex: `POST /api/webhooks/plex?secret=<plex_webhook_secret>`
  - Jellyfin: `POST /api/webhooks/jellyfin?secret=<jellyfin_webhook_secret>`
  - Emby: `POST /api/webhooks/emby?secret=<emby_webhook_secret>`

---

## 6. Database Migration (v6) & Environment Variables

- **Migration v6 (`v7_unified_media_availability_cursors_activity_extras`):** Runs automatically on server startup without modifying or deleting any existing user records. Adds `media_availability`, `sync_cursors`, `media_activity_log`, and additive columns (`server_version`, `last_latency_ms`, `allow_insecure_tls`) on `integration_instances`.
- **Relevant Environment Variables:**
  - `ALLOW_LOCAL_INTEGRATIONS`: Set to `true` only if you run Plex/Jellyfin/Arr on `127.0.0.1` loopback alongside Moonlit (LAN IPs like `192.168.x.x` work out of the box; cloud metadata endpoints remain permanently blocked).
  - `MOONLIT_ENCRYPTION_KEY`: Optional 64-hex-char AES-256-GCM master key (auto-generated into `DATA_DIR/.secret.key` if omitted).
  - Per-instance self-signed HTTPS certificates are configured per server via `allow_insecure_tls` in **Media Center → Settings** (never disabling TLS globally).

---

## 7. Testing & Troubleshooting

Run the full automated verification suite (unit, v5 platform, v6 evolution/security/10k scalability, 14-suite media integration/failure/regression tests, and smoke test):

```bash
npm --prefix server test
npm --prefix client run build
```

- **Troubleshooting:**
  - Open **Media Center → Diagnostics** to verify live connectivity, API latency, root folders, download clients, webhook secret status, unindexed imports, and duplicate anime, or click **Export Diagnostic JSON** (all API keys, tokens, and encrypted blobs are automatically redacted).
  - **Self-signed HTTPS error:** Enable *Allow self-signed HTTPS certificate for this homelab server only* on the instance in **Media Center → Settings**.
  - **Imported episode not showing playable:** Check **Media Center → Acquisition → Unindexed Imports** and click **Refresh Media Servers**, then run a Plex/Jellyfin sync.
