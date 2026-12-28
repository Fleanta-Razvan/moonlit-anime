# Moonlit Anime — System Architecture (`docs/ARCHITECTURE.md`)

## 1. High-Level Stack
- **Backend:** Node.js 24+ (ESM), Express 4, built-in `node:sqlite` (`DatabaseSync`, WAL mode) as the zero-config default database, with optional PostgreSQL (`pg`) via `DATABASE_URL` through a unified dialect adapter (`server/src/db/adapter.js`).
- **Frontend:** React 18, TypeScript, Tailwind CSS v3, Motion, Vite 6 with route-level and modal `React.lazy()` code splitting, SWR caching (`useSwrCache.ts`), and an offline-first PWA shell (`client/public/sw.js` + `client/src/utils/offlineQueue.ts`).
- **Local AI:** `@huggingface/transformers` (ONNX Runtime `Xenova/all-MiniLM-L6-v2` 384-dim embeddings cached in `DATA_DIR/models` and SQLite `embeddings_cache`), paired with a deterministic 384-dim offline semantic encoder fallback and sentence-level negation/conditional/contradiction note analysis (`server/src/ai/`).

---

## 2. Database & Migration Architecture
- **Abstraction (`server/src/db/adapter.js`):** Translates `@named` / `?` parameters and dialect differences (`datetime('now')` becomes the same UTC text format on PostgreSQL, because timestamps are stored as `TEXT`; `INSERT ... RETURNING id`, `AsyncLocalStorage`-scoped serialized transactions on SQLite and pooled transactions on PostgreSQL).
- **Versioned Migrations (`server/src/db/migrations.js`):** Tracked in `schema_migrations` (currently **v1 through v7**):
  - **v1–v4:** Core users/sessions, anime library, watch history, watch sessions, canonical identity & episode mappings, sub-rating templates, embeddings cache, metadata cache, rate-limit state, background jobs, sync runs.
  - **v5 (`v6_platform_evolution_security_emby_lists_analytics_journal`):** Additive `anime` columns (`emby_*`, `studio`, `manual_status_lock`), 5 scalability indexes (`idx_anime_user_updated`, `idx_anime_user_title`, `idx_anime_user_rating`, `idx_anime_emby_id`, `idx_watch_history_user_date`), and 14 new tables (`rating_history`, `custom_lists`, `custom_list_items`, `user_goals`, `anime_relations`, `canonical_mapping_history`, `uncertain_matches`, `integration_instances`, `webhook_events`, `notification_log`, `import_batches`, `backup_snapshots`, `journal_entries`, `user_inferred_preferences`).
  - **v6 (`v7_unified_media_availability_cursors_activity_extras`):** Additive `integration_instances` columns (`server_version`, `last_latency_ms`, `allow_insecure_tls`) and 3 new tables (`media_availability` with per-server/episode stream & file metadata, `sync_cursors`, and `media_activity_log`).
  - **v7 (`v8_reliability_security_user_mappings_feedback_uniqueness`):** Database-backed auth rate limiter, per-user canonical identity and mapping overrides, and recommendation-feedback uniqueness.
- **Integrity & Backups (`server/src/backups.js`):**
  - `PRAGMA integrity_check` + `PRAGMA foreign_key_check` exposed via `GET /api/system/integrity`.
  - Atomic write-then-rename snapshots with read-back SHA-256 verification, optional `scrypt` + AES-256-GCM passphrase encryption, configurable retention pruning, and a single-flight lock preventing concurrent backup/restore corruption.

---

## 3. Security Controls (`server/src/security.js`, `server/src/auth.js`)
- **At-Rest Secret Encryption:** All integration tokens/API keys/webhook secrets are encrypted with AES-256-GCM (`enc:v1:<iv>:<tag>:<ciphertext>`) using a 256-bit key stored in `DATA_DIR/.secret.key` (`0600`) or `MOONLIT_ENCRYPTION_KEY`, with live atomic key rotation (`POST /api/security/rotate-keys`).
- **SSRF Protection:** `validateOutboundUrl` rejects non-`http(s)` protocols, embedded credentials, cloud metadata endpoints (`169.254.169.254`, `metadata.google.internal`, `100.100.100.200`), link-local IPv4/IPv6 ranges, and `0.0.0.0` while allowing homelab LAN servers. IPv6 spellings that carry an IPv4 destination (mapped, compatible, NAT64, 6to4) are judged by the IPv4 rules.
- **Connection pinning (`server/src/safeRequest.js`):** DNS is resolved once, inside the socket's `lookup` hook, and every returned address is validated there. Redirects (max 3) repeat the check, never forward credentials to another origin, and refuse to resend a request body cross-origin. Responses are size-capped and each hop has a total deadline. Fixed provider hosts (metadata APIs, Telegram, image proxy) use `fetch` directly.
- **Cross-account visibility (`server/src/visibility.js`):** A single policy for shared download data, playback sessions and service diagnostics.
- **Transport & Browser Hardening:** HttpOnly `SameSite=Lax` sessions (SHA-256 hashed tokens), `Content-Security-Policy`, `Permissions-Policy`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN` (CSP `frame-ancestors 'self'`), and `createOriginGuardMiddleware` CSRF protection on cookie-authenticated mutations.
- **Webhook Replay Guard:** Constant-time secret checks (`crypto.timingSafeEqual`) + SHA-256 event fingerprinting persisted in `webhook_events` with automatic TTL cleanup.

---

## 4. Synchronization, Acquisition & Background Worker
- **Unified Media Integration Core (`server/src/integrations/core.js`):** Shared HTTP client with pinned SSRF validation, reverse-proxy URL base paths, scoped self-signed TLS (`allow_insecure_tls`), exponential backoff with jitter retries, latency measurement, secret redaction, multi-instance resolution (`resolveInstancesForService`), `sync_cursors`, `media_activity_log`, and the **7-state media availability engine** (`monitored`, `missing`, `downloading`, `imported`, `indexed`, `playable`, `watched`).
- **Idempotent Media Sync (`server/src/integrations/mediaSync.js`, `plex.js`, `jellyfin.js`, `emby.js`):** Transactional upsert engine keyed on `(user_id, media_id, season_number, episode_number, session_number, provider, server_id)` with stale out-of-order event rejection, `manual_status_lock` protection, full stream/codec/HDR/subtitle/file/duplicate/inaccessible/removed tracking, active sessions, targeted library scans, and watch-state write-back for both Plex and Jellyfin.
- **Sonarr, Radarr & Optional Extras (`server/src/integrations/arr.js`, `extras.js`):** Multi-instance execution, root folder/quality/language/download-client discovery, quality-profile & root-folder switching, monitoring strategies, anime fansub release parsing + mapping anomaly & duplicate release detection, auto-select release grab, stalled/pending-import queue detection, failed retry (blocklist + search), download history, cutoff quality upgrades, bulk & franchise acquisition, plus optional Prowlarr, Bazarr, Seerr, and qBittorrent adapters.
- **Background Jobs (`server/src/jobs/` & `server/src/scheduler.js`):** Persistent SQLite/PG job table with deduplication keys, crash lease recovery, exponential backoff with jitter retries, `dead_letter` terminal queue with manual recovery (`POST /api/media-center/jobs/:id/retry`), and scheduled sync/airing/backup jobs. See [docs/MEDIA_INTEGRATIONS.md](MEDIA_INTEGRATIONS.md) for full details.

---

## 5. Local AI & Performance Scalability
- **Recommendation Pipeline:** Combines genre-aware tier anchors, weighted sub-ratings, positive/negative note embeddings, sentence-level negation/conditional/contradiction parsing, user-editable inferred preferences, rewatch boosts, explicit dealbreakers, and recommendation feedback. Respects `DISABLE_AI=true` and per-user `privacy_prefs.ai_enabled = false`.
- **10,000-Anime Scalability Optimizations:**
  - Anchor capping (top 48 loved / 32 disliked weighted anchors; top 40 / 30 tier anchors) keeps hybrid scoring O(Q) rather than O(N²).
  - Active-queue-only hybrid scoring + fast-path status filtering in `GET /api/watchlist` reduced 10,000-row paginated `completed` latency from **18,962 ms → 352 ms** (53.9× speedup) and full 10,000-row ranked watchlist from **18,962 ms → 2,279 ms** (8.3× speedup).
  - Route-level & modal `React.lazy()` code splitting cut the initial frontend JS bundle from **379.78 kB (93.13 kB gzip)** → **150.33 kB (41.60 kB gzip)** (-60.4% raw / -55.3% gzip), paired with windowed poster rendering (60 cards/chunk) in `WatchlistPage`.
- **Offline PWA (`client/public/sw.js` v18 + `client/src/utils/offlineQueue.ts`):** Caches static Vite `/assets/*` bundles and library snapshots in `localStorage`; queues offline episode/status updates and automatically replays them on reconnect with episode-progress conflict protection.
