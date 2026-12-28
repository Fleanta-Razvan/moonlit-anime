# Moonlit Anime — Engineering Audit, Repair & Evolution Status (`IMPLEMENTATION_STATUS.md`)

**Baseline Audited:** `v5.0.0` (commit `9928f3d`, SQLite default + optional PostgreSQL, Node.js 24, React 18 / Vite 6 / Tailwind v3)
**Final Verification Run:**
- `npm --prefix server test`: **PASSED** — 11/11 engine unit tests, 16/16 v5 platform verification checks, 16/16 v6 evolution/security/scalability checks, and server smoke test.
- `tsc -p client/tsconfig.json --noEmit`: **PASSED** (0 TypeScript errors).
- `npm --prefix client run build`: **PASSED** (initial app JS chunk reduced from `379.78 kB` / `93.13 kB` gzip to `150.33 kB` / `41.60 kB` gzip — **-60.4% raw / -55.3% gzip**).

---

## 1. Confirmed Bugs Found & Repaired

| ID | Area | Confirmed Root Cause | Status | Verification Evidence |
| :--- | :--- | :--- | :--- | :--- |
| BUG-01 | `server/src/integrations/mediaSync.js` | `COUNT(DISTINCT (season_number \|\| ':' \|\| episode_number))` fails under PostgreSQL strict typing (`integer \|\| unknown`) | **VERIFIED** | Replaced with ANSI `CAST(season_number AS TEXT) \|\| ':' \|\| CAST(episode_number AS TEXT)`; verified in `v6-evolution-tests.mjs` #05 |
| BUG-02 | `server/src/integrations/mediaSync.js` | `reconcileAnimeProgressFromHistory` could advance `episodes_watched` past known `episodes_total` and overwrite `on_hold` status; lacked `dryRun` mode | **VERIFIED** | Added clamping, `manual_status_lock` protection for `on_hold`/`dropped`, and `dryRun` support; verified in `v6-evolution-tests.mjs` #04 & #06 |
| BUG-03 | `server/src/index.js` | `PATCH /api/anime/:id` lacked strict bounds validation on `episodes_watched` / `personal_rating`, omitted `date_completed` on completion, and lacked rating history audit | **VERIFIED** | Added strict validation (`400` on invalid values), automatic `date_completed`/`rated_on`, `manual_status_lock`, and `rating_history` logging; verified in `v6-evolution-tests.mjs` #04 |
| BUG-04 | `server/src/index.js` | `POST /api/anime` did not clamp episode/rating bounds or create an initial `watch_sessions` record when added as `watching`/`completed` | **VERIFIED** | Added validation, clamping, and initial `watch_sessions` creation; verified in `v6-evolution-tests.mjs` #04 |
| BUG-05 | `server/src/integrations/arr.js` | `speedTracker` Map grew unboundedly across historical queue items (memory leak over long uptime) | **VERIFIED** | Pruned stale/inactive `speedTracker` entries on every queue refresh (`arr.js`) |
| BUG-06 | `server/src/ai/tasteProfile.js` | `EXECUTION_TRAITS` regex matcher lacked negation/conditional detection and contradiction tracking | **VERIFIED** | Added `analyzeMatchContext` sentence-level negation/conditional parser, contradiction detection, and broader patterns; verified in `v6-evolution-tests.mjs` #10 |
| BUG-07 | `client/src/components/AccountModal.tsx` | Unused 412-line legacy modal superseded by `AccountCenterPage.tsx` (dead code) | **VERIFIED** | Deleted dead file; `tsc --noEmit` & Vite build pass cleanly |
| BUG-08 | `server/src/jobs/queue.js` | No manual retry or cancel API for failed/queued jobs | **VERIFIED** | Added `retryJobById`, `cancelJobById`, `POST /api/jobs/:id/retry`, `POST /api/jobs/:id/cancel`, and UI buttons; verified in `v6-evolution-tests.mjs` #15 |
| BUG-09 | `server/src/mapping/relations.js` | Discovered during v6 testing: `rollbackCanonicalMapping` restored `canonical_anime` without syncing external IDs back to the user's `anime` row | **VERIFIED** | Updated transaction to sync rolled-back IDs back to `anime` row; verified in `v6-evolution-tests.mjs` #09 |
| BUG-10 | `server/src/ai/recommender.js` & `server/src/index.js` | Discovered during 10,000-anime benchmark: uncapped anchor vectors caused O(N × A) scoring (`18.9s` on 10k rows) | **VERIFIED** | Lazily computed & capped top 48 loved / 32 disliked anchors, skipped hybrid scoring on completed/dropped archive rows, added watchlist fast-path (`18,962ms` → `352ms` completed / `2,279ms` full ranked 10k); verified in `v6-evolution-tests.mjs` #16 |

---

## 2. Confirmed Security Findings & Fixes

| ID | Severity | Finding & Remediation | Status | Verification Evidence |
| :--- | :--- | :--- | :--- | :--- |
| SEC-01 | High | Integration secrets stored in plaintext in `integration_settings` → implemented AES-256-GCM at-rest encryption (`server/src/security.js`), persisted `0600` key in `DATA_DIR/.secret.key` (or `MOONLIT_ENCRYPTION_KEY`), backward-compatible plaintext migration, and live key rotation (`POST /api/security/rotate-keys`) | **VERIFIED** | `v6-evolution-tests.mjs` #01 inspects raw SQLite rows (`enc:v1:` prefix) and rotates keys cleanly |
| SEC-02 | High | SSRF risk on integration URLs and `/test` endpoints → added `validateOutboundUrl` blocking non-`http(s)`, embedded credentials, cloud metadata IPs (`169.254.169.254`, `metadata.google.internal`, `0.0.0.0`, link-local `fe80::`) while permitting homelab LAN hosts | **VERIFIED** | `v6-evolution-tests.mjs` #02 confirms `400` rejections for metadata/file/credentialed URLs |
| SEC-03 | High | Webhook endpoints lacked replay protection → added `webhook_events` SHA-256 fingerprint ledger with TTL (`checkAndRecordWebhookReplay`) across Plex, Jellyfin, and Emby webhooks | **VERIFIED** | `v6-evolution-tests.mjs` #06 confirms duplicate Emby webhook returns `replayBlocked: true` |
| SEC-04 | Medium | Missing CSP, `Permissions-Policy`, and CSRF Origin guard → added strict headers + `createOriginGuardMiddleware` enforcing Origin/Host matching on cookie-authenticated state-changing `/api/*` requests | **VERIFIED** | `v6-evolution-tests.mjs` #03 confirms CSP header present and forged cross-origin `POST` returns `403` |
| SEC-05 | Medium | Missing self-service account deletion → implemented `DELETE /api/profile/account` with password check, cascading deletion, session clearing, and last-admin protection + UI danger zone | **VERIFIED** | `v6-evolution-tests.mjs` #15 verifies last-admin `400` block and regular user deletion `200` + session revocation |

---

## 3. Architectural & Product Evolution Status

| ID | Category | Capability | Status | Verification Evidence |
| :--- | :--- | :--- | :--- | :--- |
| ARCH-01 | Database & Backups | Schema v5 additive migration (14 new tables + 5 indexes), `PRAGMA integrity_check` + `foreign_key_check`, atomic SHA-256 verified backups, AES-256-GCM encrypted backups (`scrypt`), retention policy, scheduled backup job, restore lock | **VERIFIED** | `v6-evolution-tests.mjs` #13 & #16 |
| ARCH-02 | Media Servers | **Emby** full integration (test, sync, dry-run, webhook, unimported picker, deep link, scheduler), **Plex/Jellyfin dry-run sync**, **Multi-Instance Server Registry** (`integration_instances`) | **VERIFIED** (mock servers) / **NEEDS MANUAL VERIFICATION** (live servers) | `v6-evolution-tests.mjs` #06 & #07 (local HTTP mocks); live homelab verification checklist in Final Report |
| ARCH-03 | Sonarr & Radarr | Release preference scoring/filtering (resolution, codec, HDR, language, preferred/blocked groups), download queue cancellation (`DELETE /api/arr/queue/:service/:id`), post-acquisition media library refresh (`POST /api/integrations/refresh-libraries`), multi-instance support | **VERIFIED** (mock server) / **NEEDS MANUAL VERIFICATION** (live server) | `v6-evolution-tests.mjs` #07 + `LiveDownloadsBar.tsx` + `V6IntegrationsAddon.tsx` |
| ARCH-04 | Notifications | **Telegram Bot** & **Email/SMTP-Relay Webhook** channels alongside ntfy & Discord + DB-backed **duplicate notification prevention** (`notification_log`) | **VERIFIED** (mock webhook) / **NEEDS MANUAL VERIFICATION** (live Telegram/SMTP) | `v6-evolution-tests.mjs` #08 confirms 1 delivery on duplicate `dedupeKey` |
| ARCH-05 | Canonical Metadata & Graph | Mapping audit history & transactional rollback (`canonical_mapping_history`), **Uncertain Match Review Queue** (`uncertain_matches`), and **Anime Relationship Graph & Watch Order** (`anime_relations`) | **VERIFIED** | `v6-evolution-tests.mjs` #06 & #09 + `RelationsAndHistoryPanel.tsx` |
| ARCH-06 | Local AI & Recommendations | Negation & conditional detection, contradiction tracking, editable/dismissible inferred preferences (`user_inferred_preferences`), `ai_enabled` disable toggle, **Natural-Language Mood Discovery** (14 intent chips + negative constraints, watched exclusion by default) | **VERIFIED** | `v6-evolution-tests.mjs` #10 + `NaturalDiscoveryBar.tsx` + `AiTastePanel.tsx` |
| ARCH-07 | Tracking, Lists & Ratings | **Custom Lists & Smart Lists**, **Bulk Watchlist Operations**, **Completion Goals**, **Rating History**, **Paused/On-Hold** segment & manual sync protection | **VERIFIED** | `v6-evolution-tests.mjs` #04 & #11 + `WatchlistPage.tsx` + `InsightsPage.tsx` |
| ARCH-08 | Importers & Rollback | **Kitsu JSON** & **Simkl JSON** auto-detected importers + atomic **Import Batch Rollback** (`import_batches`) | **VERIFIED** | `v6-evolution-tests.mjs` #12 + `DataManagementPanel.tsx` |
| ARCH-09 | Advanced Analytics | Full real-data Analytics backend & UI (watch hours/days, streaks, personal records, genre/studio/rating/tier/drop distributions, monthly/yearly/seasonal trends, recommendation hit rate, year filters) | **VERIFIED** | `v6-evolution-tests.mjs` #14 & #16 (`358ms` on 10k rows) + `InsightsPage.tsx` |
| ARCH-10 | Unique Differentiators | **Personal Anime Journal** (spoiler blur/filter, episode-linked, FTS search across journal + anime notes, yearly retrospective) + **Side-by-Side Anime Comparison** (compatibility %, shared/unique genres, sub-rating deltas, explainable differences, verdict) | **VERIFIED** | `v6-evolution-tests.mjs` #14 + `InsightsPage.tsx` |
| ARCH-11 | Performance, Light Theme & Offline PWA | Route-level & modal `React.lazy()` code splitting (-60.4% initial chunk), **Light Theme** (`data-theme="light"`), **Offline PWA library snapshot cache & mutation queue** with reconnect replay + conflict notice (`sw.js` v18, `offlineQueue.ts`), windowed watchlist rendering, 10,000-anime scalability verified | **VERIFIED** (build + benchmark) / **NEEDS MANUAL VERIFICATION** (physical iOS Safari & Android Chrome PWA install) | Vite build (`150.33 kB` vs `379.78 kB` baseline), `v6-evolution-tests.mjs` #16 |
| ARCH-12 | Documentation | Updated `README.md`, `IMPLEMENTATION_STATUS.md`, `docs/API.md`, `docs/ARCHITECTURE.md` matching verified functionality | **VERIFIED** | All docs updated to match actual code & tests |

---

## 4. Items Requiring External Credentials or Physical Hardware for Manual Verification
1. **Live Media Servers (Plex, Jellyfin, Emby):** Automated tests use realistic local `127.0.0.1` HTTP mock servers; live LAN server tokens/API keys must be verified by the operator in **Account Center → Integrations**.
2. **Live Acquisition Services (Sonarr, Radarr):** Interactive release search, preference scoring, grab, and queue cancellation verified against a local mock Sonarr v3 server; live indexer grabs require operator's Sonarr/Radarr instance.
3. **Live Notification Endpoints (Telegram Bot API, Discord Webhook, ntfy, Email Relay):** Deduplication and webhook delivery verified against a local HTTP sink; live chat/inbox delivery requires operator credentials.
4. **PostgreSQL 16 Live Engine:** ANSI SQL portability fixes verified statically and via SQLite dialect tests; full live PostgreSQL integration requires a running PostgreSQL instance (`docker compose --profile postgres up -d`).
5. **Physical iOS Safari & Android Chrome Offline PWA:** Service worker v18, `localStorage` offline snapshots, and `offlineQueue.ts` compile cleanly and handle `online`/`offline` events; physical airplane-mode home-screen testing requires real iOS/Android hardware.
