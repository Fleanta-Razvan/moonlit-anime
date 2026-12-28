<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="client/public/logo-stacked-white.svg" />
    <img src="docs/logo-light.svg" alt="Moonlit Anime" width="200" />
  </picture>
</p>

<p align="center">
  <strong>Self-hosted anime tracking, unified homelab Media Center (Plex · Jellyfin · Emby · Sonarr · Radarr), and 100% local note-aware AI recommendations.</strong>
</p>

<p align="center">
  <a href="https://github.com/Fleanta-Razvan/moonlit-anime/actions/workflows/release.yml"><img src="https://github.com/Fleanta-Razvan/moonlit-anime/actions/workflows/release.yml/badge.svg" alt="CI and Docker release" /></a>
  <a href="https://github.com/Fleanta-Razvan/moonlit-anime/releases/latest"><img src="https://img.shields.io/github/v/release/Fleanta-Razvan/moonlit-anime?color=7C3AED&label=release" alt="Latest release" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue.svg" alt="MIT license" /></a>
  <img src="https://img.shields.io/badge/Docker-amd64%20%7C%20arm64-2496ED?logo=docker&logoColor=white" alt="Docker amd64 and arm64" />
  <img src="https://img.shields.io/badge/DB-SQLite%20%7C%20PostgreSQL%2016-10B981" alt="SQLite and PostgreSQL 16" />
</p>

![Tonight's Pick on the Discover screen](docs/screenshots/discover.png)

Moonlit Anime is an all-in-one self-hosted anime platform built for enthusiasts and homelab owners. It runs out of the box with **zero external API keys required** (SQLite default, optional PostgreSQL 16) and unifies **local ONNX semantic recommendations that actually read your positive & negative notes**, a **9-tab Media Center** for multi-instance **Plex, Jellyfin, Emby, Sonarr, Radarr, Prowlarr, Bazarr, Seerr & qBittorrent**, canonical split-cour/OVA episode mapping, direct inline episode ratings, custom weighted rubrics, a spoiler-aware anime journal, side-by-side comparisons, lossless `v7.0` data portability, and an account-isolated offline-capable PWA.

<sub>Anime metadata and artwork in screenshots come from AniList/Jikan and belong to their respective owners. Media server & download screenshots use local synthetic mock services — no personal homelab data is shown.</sub>

---

## Why Moonlit Anime?

| Capability | Moonlit Anime `v6.0` | Typical Self-Hosted Trackers |
| :--- | :--- | :--- |
| **Local AI Recommendations** | Local 384-dim ONNX (`all-MiniLM-L6-v2`) + note-aware positive/negative signal extraction, negation detection, natural-language mood search & learning feedback loop | Genre/popularity filters or paid external LLM keys |
| **Unified Homelab Media Center** | Dedicated 9-tab control plane for multi-instance **Plex, Jellyfin, Emby, Sonarr, Radarr** + optional **Prowlarr, Bazarr, Seerr & qBittorrent** with **10-state canonical availability** | Separate tools or basic single-server scrobbling |
| **Anime-Aware Acquisition** | Split-cour/OVA/Season 0 TVDB mapping, fansub/Dual-Audio/HDR release scoring, auto-select grab, live Watchlist download progress & cutoff upgrades | Generic TV episode numbers that break on split cours |
| **Ratings, Notes & Rewatches** | Direct inline 1–10 episode rating on Overview, custom weighted rubrics (missing criteria never count as 0), autosaved General + Episode-linked spoiler journal, independent rewatch sessions | Single overall score and one flat comment box |
| **Data Portability & Backups** | Lossless `v7.0` JSON round-trip (zero secrets exported), 10-file CSV ZIP, 7+ tracker importers, **Custom CSV Column Mapper** with per-conflict overrides, atomic rollback & AES-256-GCM snapshots | Basic CSV/MAL import with silent overwrites |
| **Security & Multi-User Isolation** | Pinned-DNS SSRF (`safeRequest.js`), cross-account visibility policies, personal vs admin global mappings, DB-backed auth rate limits, crash-safe AES-256-GCM key rotation & account-isolated PWA offline queues | Single-user assumptions or unpinned outbound fetches |

---

## Visual Tour

### Unified Media Center — Plex, Jellyfin, Emby, Sonarr, Radarr & Companion Apps
Monitor all connected homelab servers, live API latency, active Plex/Jellyfin playback sessions, **10-state canonical availability** (*Monitored, Missing, Requested, Searching, Downloading, Downloaded, Imported, Indexed, Playable, Watched*), and live Sonarr/Radarr + qBittorrent download queues with retry, cancel, and import history.

![Media Center Overview — Multi-Instance Plex, Jellyfin, Sonarr, Radarr & Active Sessions](docs/screenshots/media-center.png)

![Media Center Downloads — Live Sonarr/Radarr Queue, qBittorrent Torrents & Import History](docs/screenshots/media-downloads.png)

### Redesigned Editorial Overview, Direct Inline Episode Rating & Unified Notes
Rate episodes 1–10 directly from the Overview progress card without switching tabs (optimistic updates with rollback and quick *"Note Ep X"* jump), and keep General Anime Notes (with autosave & unsaved-change protection) cleanly separated from your episode-linked spoiler-aware watch log.

| Editorial Overview & Direct Inline Episode Rating | Unified Notes & Episode Journal |
| :---: | :---: |
| ![Anime Detail Overview with Direct Inline Episode Rating Popover](docs/screenshots/details-overview.png) | ![Anime Detail Notes Tab with General Notes and Episode Log](docs/screenshots/details-notes.png) |

### Insights Hub — Real Viewing Analytics, Completion Goals & Side-by-Side Compare
Explore real watch hours, streaks, genre/tier breakdowns, and progress-tracked yearly goals — or compare any two anime from your full library using searchable poster dropdowns (`MoonlitSelect`) across weighted sub-rating deltas, shared DNA, and personal notes.

![Insights Hub — Real Viewing Analytics, Completion Goals & Genre Breakdown](docs/screenshots/insights-analytics.png)

![Insights Hub — Side-by-Side Anime Comparison with Searchable Poster Selectors](docs/screenshots/insights-compare.png)

### Seasonal Charts, Weighted Sub-Ratings & Independent Rewatch Sessions
Browse seasonal anime with one-click Watchlist & Sonarr/Radarr monitoring badges, build custom weighted rating templates (normalized weights so unrated axes never drag down your score), and preserve every First Watch and subsequent Rewatch session independently across media-server syncs.

![Seasonal Charts & Sonarr/Radarr Acquisition](docs/screenshots/seasonal.png)

| Weighted Sub-Ratings | Independent Rewatch Sessions |
| :---: | :---: |
| ![Weighted Sub-Ratings inside Anime Details](docs/screenshots/subratings.png) | ![Independent Rewatch Sessions inside Anime Details](docs/screenshots/rewatches.png) |

### Local AI Taste Profile, Lossless `v7.0` Portability & Daylight Light Theme
Keep personal notes 100% local, migrate effortlessly with `v7.0` lossless backups and the interactive Custom CSV Column Mapper, and switch seamlessly between 4 Dark Cinema themes and **Daylight Crisp Light** mode.

| Local AI & 18-Axis Taste Profile | Lossless `v7.0` Backups & Custom CSV Importer |
| :---: | :---: |
| ![Account Center — Local AI and 18-Axis Taste Profile](docs/screenshots/account-ai.png) | ![Account Center — Data Management, v7.0 Lossless Backups and Importers](docs/screenshots/account-data.png) |

![Daylight Crisp Light Theme — Watchlist and Live Sonarr/Radarr Downloads](docs/screenshots/light-theme.png)

### Mobile PWA Experience (Account-Isolated Offline Queue)
Engineered for installed iOS & Android standalone webapps with safe-area support, touch-friendly sheets, account-scoped offline mutation queues & snapshots (preserving User A's offline edits cleanly across logout without ever replaying under User B), and automatic conflict-safe sync on reconnect.

<p align="center">
  <img src="docs/screenshots/mobile.png" alt="Moonlit Anime Mobile PWA — Discover, Media Center, and Watchlist with Live Downloads" width="780" />
</p>

<details>
<summary><strong>More screenshots: Watchlist Poster Wall, Drag-and-Drop Tier List &amp; Episode Airing Calendar</strong></summary>

| Watchlist Poster Wall & Live Downloads | Drag-and-Drop Tier List |
| :---: | :---: |
| ![Watchlist Poster Wall with Custom Lists and Live Downloads](docs/screenshots/watchlist.png) | ![Drag-and-Drop Tier List Builder](docs/screenshots/tiers.png) |

![Episode Airing Calendar with iCal Subscription](docs/screenshots/calendar.png)

</details>

---

## Core Feature Highlights

### 1. Local AI & Note-Aware Semantic Recommendations
- **100% Local Embeddings:** Runs `Xenova/all-MiniLM-L6-v2` (384-dim) locally via `@huggingface/transformers` (ONNX Runtime) cached in `DATA_DIR/models`, with content-hash DB caching, automatic 384-dim deterministic semantic fallback, and optional Ollama override. Personal notes never leave your server.
- **Structured 18-Axis Taste Profile:** Models execution nuance across pacing, atmosphere, character chemistry, post-confession relationship development, worldbuilding, animation, soundtrack, ending satisfaction, rewatchability, and personal dealbreakers.
- **Written Notes Directly Shape Rankings:** Positive, negative, and structured note fields feed sentence-level negation/conditional extraction, contradiction detection, and editable inferred preferences.
- **Natural-Language Mood Discovery & Learning Feedback:** Describe what you want in plain English (e.g. *"short emotional romance without love triangles"*) or combine 14 discovery mood chips. Excludes watched titles by default, explains every pick, and atomically records unique feedback (*Excellent, Not Interested, Already Watched, Not My Taste, Wrong Reasons*) that actively adjusts future scores.
- **Complete External AI Export:** Markdown taste exports include every written note (positive, negative, structured, and rewatch session notes), weighted sub-ratings, tier anchors, and dealbreakers.

### 2. Unified Media Center (`#media`) & Acquisition Workflow
- **9-Tab Control Plane:** *Overview, Libraries, Acquisition, Downloads, Release Search, Synchronization, Activity & Logs, Diagnostics* (with redacted JSON export), and *Settings*.
- **First-Class Multi-Instance Plex, Jellyfin & Emby:** Discovers libraries, tracks stream/codec/HDR/Dolby Vision/audio/subtitle/duplicate/inaccessible/removed items, displays active playback sessions, performs strictly idempotent watch-history sync (`(user_id, media_id, season, episode, session, provider, server)`), supports strictly read-only **Dry-Run Sync** (zero DB writes), replay-protected webhooks, and watch-state write-back for Plex and Jellyfin.
- **Complete Sonarr & Radarr Acquisition:** Multi-instance execution with reverse-proxy subpaths and scoped self-signed TLS; root folder, quality/language profile & download-client discovery; fansub/absolute-episode release parsing & configurable preference scoring; duplicate-grab deduplication, timeout queue reconciliation, profile/root validation, resolution downgrade protection, stalled/failed retry, cutoff upgrades, and bulk/franchise operations.
- **10-State Canonical Availability:** Independently tracks *Monitored, Missing, Requested, Searching, Downloading, Downloaded, Imported, Indexed, Playable,* and *Watched* — excluding Season 0 specials and duplicate copies from regular episode percentages, and never marking an Arr-imported file playable until a media server indexes it.
- **Optional Companion Services:** Zero-dependency optional adapters for **Prowlarr**, **Bazarr**, **Seerr**, and **qBittorrent** (with cached session cookies and transparent HTTP 403 auto-relogin). See [docs/MEDIA_INTEGRATIONS.md](docs/MEDIA_INTEGRATIONS.md).

### 3. Canonical Anime Identity & Personal vs. Global Mapping Isolation
- Tracks AniList, MyAnimeList, AniDB, TVDB, TMDB, IMDb, Sonarr, Plex, Jellyfin, and Emby IDs.
- Resolves split cours (inspecting actual 10/11/12/13+ episode preceding cours instead of blindly assuming 12, and explicitly flagging unknown offsets as uncertain), multi-season entries, OVAs, ONAs, Season 0 specials, movies, recaps, and absolute numbering.
- Separates **personal user overrides** (`user_canonical_overrides`, `user_episode_mapping_overrides`) from **admin-managed global canonical mappings** (non-admin global mutations/rollbacks return HTTP `403`).
- Includes **Franchise Watch-Order Graphs**, **Rating/Tier Audit History**, and **One-Click Canonical Mapping Rollback**.

### 4. Complete Data Portability (`v7.0`), Backups & Importers
- **Lossless Native Backup (`v7.0` JSON):** Preserves 100% of user-owned tables — library, statuses, episode progress & 1–10 ratings, rating templates & weighted sub-ratings, rewatch sessions, watch history, journal entries, custom & smart lists, completion goals, taste profile, inferred preferences, recommendation feedback, note signals, and personal mapping overrides — while **strictly excluding** passwords, sessions, API keys, and encryption keys.
- **Multi-Format Importers + Custom CSV Column Mapper:** Auto-detects **Moonlit `v5`/`v7` JSON**, **MyAnimeList XML/CSV**, **AniList JSON**, **Kitsu JSON**, **Simkl JSON**, **Yamtrack CSV/JSON**, **Sequel CSV**, and arbitrary **Custom CSV** files with interactive column mapping, unmapped column preservation in notes, read-only preview, per-item conflict overrides, and atomic import batch rollback.
- **Verified & AES-256-GCM Encrypted Server Snapshots:** Atomic write-then-rename snapshots with SHA-256 verification, optional `scrypt` + AES-256-GCM passphrase encryption, configurable retention, 10-file multi-table CSV ZIP exports, and on-demand DB integrity checks.

### 5. Reliability, Security & Multi-User Hardening
- **Pinned-DNS SSRF Protection (`server/src/safeRequest.js`):** Every admin-configured outbound URL resolves DNS once inside the socket `lookup` hook, validates all returned IPv4/IPv6 addresses (including IPv4-mapped, NAT64, and 6to4 spellings), re-validates every redirect hop (max 3), strips credentials across origins, caps response sizes, and enforces total deadlines.
- **Cross-Account Visibility Policy (`server/src/visibility.js`):** Centralized `allow_non_admin_arr` gate controls shared download queue/history/qBittorrent visibility; other users' playback sessions and Seerr requests remain strictly admin-only.
- **Crash-Safe Encryption & Job Leases:** AES-256-GCM at-rest secret encryption with staged, crash-recoverable master key rotation (`DATA_DIR/.secret.key`, fail-closed); UUID lease-tokenized background jobs with heartbeat renewal, stale-worker rejection, `dead_letter` recovery, and graceful shutdown draining; DB-backed authentication rate limiting (`auth_rate_limits`); 8-character registration password policy (preserving legacy logins); explicit `TRUST_PROXY` and production error redaction. See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) and [docs/API.md](docs/API.md).

---

## Quick Start with Docker

### Standard Installation (SQLite Default — Zero External Database Required)

```bash
git clone https://github.com/Fleanta-Razvan/moonlit-anime.git
cd moonlit-anime
docker compose up -d
```

Open `http://<your-server-ip>:3001` and register the first user (automatically assigned as administrator; public sign-ups close automatically afterward unless `REGISTRATION_OPEN=true`).

> **Using prebuilt multi-arch images from GHCR (`amd64` / `arm64`)?**
> ```bash
> curl -fsSL -o docker-compose.yml https://raw.githubusercontent.com/Fleanta-Razvan/moonlit-anime/main/docker-compose.ghcr.yml
> docker compose up -d
> ```

### Optional PostgreSQL 16 Deployment

```bash
cp .env.example .env
# Edit .env and set a strong password:
# POSTGRES_PASSWORD=your_strong_password
# DATABASE_URL=postgres://moonlit:your_strong_password@postgres:5432/moonlit

docker compose --profile postgres up -d
```

### Persistent Storage Layout (`/app/data`)

All application state lives under `./data:/app/data` and survives restarts, updates, and container recreation:

```text
data/
├── anime_compass.sqlite   # SQLite database (WAL mode, default)
├── .secret.key            # Auto-generated 256-bit AES-GCM key (0600)
├── avatars/               # Uploaded user profile pictures (magic-byte validated)
├── models/                # Cached local ONNX embedding weights (Xenova/all-MiniLM-L6-v2)
└── backups/               # Optional local verified / encrypted backup snapshots
```

`docker-entrypoint.sh` initializes directories, enforces ownership, and drops privileges via `gosu` so the Node.js server runs unprivileged as `node`.

---

## Environment Variables

Copy `.env.example` to `.env` to customize your deployment:

| Variable | Default | Description |
| :--- | :--- | :--- |
| `PORT` | `3001` | HTTP listening port |
| `HOST` | `0.0.0.0` | Network bind address |
| `DATA_DIR` | `/app/data` (Docker) / `./server/data` (source) | Persistent storage root for SQLite DB, `.secret.key`, avatars, models & backups |
| `DATABASE_URL` | *(empty)* | Leave empty for built-in SQLite; set `postgres://user:pass@host:5432/db` for PostgreSQL 16 |
| `POSTGRES_PASSWORD` | *(required for `--profile postgres`)* | Required non-empty superuser password when activating the optional PostgreSQL Compose profile |
| `COOKIE_SECURE` | `false` | Set `true` when serving over HTTPS (Caddy, Traefik, Nginx Proxy Manager, or Tailscale Serve) |
| `TRUST_PROXY` | `false` | Explicit Express proxy trust (`false`, `1`, `loopback`, or trusted CIDR). Keep `false` when exposed directly |
| `REGISTRATION_OPEN` | `false` | Closed by default after first-admin bootstrap; set `true` only if you want open sign-ups |
| `ALLOW_PRIVATE_LAN` | `true` | Permits private RFC1918 homelab LAN integrations (Plex/Jellyfin/Sonarr/Radarr) |
| `ALLOW_LOCAL_INTEGRATIONS` | `false` | Set `true` in production only if integrations run on `127.0.0.1` / `localhost` |
| `MOONLIT_ENCRYPTION_KEY` | *(auto-generated in `DATA_DIR/.secret.key`)* | Optional 64-hex-char (32-byte) master key for AES-256-GCM at-rest secret encryption |
| `LOCAL_EMBEDDINGS_MODEL` | `Xenova/all-MiniLM-L6-v2` | Local HuggingFace ONNX sentence-transformer model cached in `DATA_DIR/models` |
| `DISABLE_AI` | `false` | Set `true` to disable local semantic AI recommendations globally |
| `DISABLE_ONNX_EMBEDDINGS` | `false` | Set `true` on ultra-low-RAM hosts to use the built-in 384-dim deterministic semantic encoder |
| `METADATA_CACHE_TTL_MS` | `86400000` (24h) | Fresh TTL for locally cached AniList/Jikan metadata |
| `CORS_ORIGINS` | *(empty)* | Comma-separated extra allowed origins |
| `TZ` | `UTC` | Server timezone (e.g. `Europe/Bucharest`, `America/New_York`) |

---

## Database Migrations

Moonlit Anime automatically runs versioned transactional migrations tracked in `schema_migrations` on startup (currently **v1–v7**). Existing SQLite installations upgrade smoothly without losing anime entries, tier lists, sub-ratings, notes, or watch history.

---

## Integrations, Webhooks & Outbound Security

Configure integrations inside **Account Center → Integrations** or **Media Center → Settings** (admin-only for server URLs and API keys; secrets are encrypted at rest and never exposed to the frontend):

- **Plex Webhook:** `POST http://<moonlit-host>:3001/api/webhooks/plex?secret=<your_plex_webhook_secret>`
- **Jellyfin Webhook:** `POST http://<moonlit-host>:3001/api/webhooks/jellyfin?secret=<your_jellyfin_webhook_secret>`
- **Emby Webhook:** `POST http://<moonlit-host>:3001/api/webhooks/emby?secret=<your_emby_webhook_secret>`
- **Multi-User Jellyfin Mapping:** Non-admin users map their own Jellyfin User ID under **Account Center → Integrations** so scheduled and webhook syncs update only their own watch history.
- **Sonarr / Radarr & Queue Visibility:** One admin setting (`allow_non_admin_arr`) controls whether non-admins can monitor/grab releases and view the shared download queue, history, and qBittorrent torrents. When disabled, non-admins see progress only for titles in their own library without release names or paths. Other users' playback sessions and Seerr requests are always admin-only.
- **Outbound URL Policy:** Every admin-configured URL (media servers, *arr, webhooks, Ollama/LLM) is DNS-pinned at connect time via `server/src/safeRequest.js`. Redirects never forward credentials cross-origin — configure the final URL of each service.

---

## Run from Source & Run Automated Tests

Requires **Node.js 24+** (for built-in `node:sqlite`).

```bash
git clone https://github.com/Fleanta-Razvan/moonlit-anime.git
cd moonlit-anime

# Typecheck & build frontend
cd client && npm ci && npx tsc --noEmit && npm run build && cd ..

# Install & start backend (serves built frontend automatically)
cd server && npm ci && PORT=3001 npm start
```

Run the full **8-suite backend verification pipeline** (engine units, pinned-DNS outbound security, cross-account visibility, v5 platform, v6 evolution + 10k scalability, media integrations, repair & hardening, and smoke test):

```bash
cd server
npm test

# Optional: run dialect-independent suites + 453-query PREPARE check against PostgreSQL 16 (role needs CREATEDB)
POSTGRES_ADMIN_URL=postgres://postgres:postgres@127.0.0.1:5432/postgres npm run test:postgres
```

---

## Backups & Recovery

1. **In-App Lossless Backup:** Download **Account Center → Data Management → Lossless JSON Archive (v7.0)** or **Multi-Table CSV ZIP** (10 files). Re-import into any Moonlit Anime account with read-only preview and per-item conflict resolution.
2. **Encrypted Server Snapshots:** Trigger SHA-256 verified or AES-256-GCM passphrase-encrypted snapshots directly from **Account Center → Data Management**.
3. **Volume / PostgreSQL Backups:** Archive `./data` (SQLite + `.secret.key` + `avatars/`) or run `docker compose exec postgres pg_dump -U moonlit moonlit > backup.sql`.

---

## Troubleshooting

- **First-run local AI embedding warm-up:** On first recommendation rebuild, `@huggingface/transformers` caches `Xenova/all-MiniLM-L6-v2` (~23 MB quantized) in `DATA_DIR/models`. Subsequent startups run offline from disk. On memory-constrained hosts, set `DISABLE_ONNX_EMBEDDINGS=true` to use the built-in 384-dim deterministic encoder.
- **AniList rate limits (HTTP 429):** Moonlit serves cached responses from `metadata_cache` with stale-while-revalidate and exponential backoff until the cooldown clears.
- **HTTPS login loop:** Enable `COOKIE_SECURE=true` only when accessing Moonlit over HTTPS (e.g., Tailscale Serve, Caddy, Traefik, or Nginx Proxy Manager).
- **Split-cour / OVA episode mismatch in Sonarr:** Open **Anime Details → Acquisition** to review detected TVDB season/offset rules or save a persistent personal (or admin global) TVDB ID, season offset, or per-episode override.

---

## Remote Access (Recommended)

Avoid exposing raw ports directly to the public internet. Use [Tailscale](https://tailscale.com/) for private HTTPS access:

```bash
sudo tailscale serve --bg --https=443 http://127.0.0.1:3001
```

Then set `COOKIE_SECURE=true` (and `TRUST_PROXY=loopback`) in `.env` and restart with `docker compose up -d`.

**Built with** React, TypeScript, Tailwind CSS, Motion, and Vite on the frontend; Node.js 24, Express, SQLite / PostgreSQL 16, and ONNX Runtime (`@huggingface/transformers`) on the backend.

## License

[MIT](LICENSE)
