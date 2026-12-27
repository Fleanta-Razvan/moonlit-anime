<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="client/public/logo-stacked-white.svg" />
    <img src="docs/logo-light.svg" alt="Moonlit Anime" width="200" />
  </picture>
</p>

<p align="center">
  <strong>A self-hosted anime management, acquisition, and local-AI recommendation platform built around your personal taste.</strong>
</p>

<p align="center">
  <a href="https://github.com/Fleanta-Razvan/moonlit-anime/actions/workflows/release.yml"><img src="https://github.com/Fleanta-Razvan/moonlit-anime/actions/workflows/release.yml/badge.svg" alt="CI and Docker release" /></a>
  <a href="https://github.com/Fleanta-Razvan/moonlit-anime/releases/latest"><img src="https://img.shields.io/github/v/release/Fleanta-Razvan/moonlit-anime?color=7C3AED&label=release" alt="Latest release" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue.svg" alt="MIT license" /></a>
  <img src="https://img.shields.io/badge/Docker-amd64%20%7C%20arm64-2496ED?logo=docker&logoColor=white" alt="Docker amd64 and arm64" />
</p>

![Tonight's Pick on the Discover screen](docs/screenshots/discover.png)

Moonlit Anime v5.0 runs out of the box with zero external API keys required: SQLite by default (with optional PostgreSQL), local ONNX sentence-transformer embeddings (`Xenova/all-MiniLM-L6-v2`) that understand your written likes and dislikes, idempotent Plex & Jellyfin watch-history synchronization, Sonarr & Radarr season monitoring with interactive release search and live download progress, canonical split-cour/OVA episode mapping, customizable weighted sub-rating templates, independent rewatch session tracking, multi-format importers, and lossless backups.

<sub>Anime metadata and artwork in screenshots come from AniList/Jikan and belong to their respective owners.</sub>

---

## Screenshots

### Seasonal Charts & Sonarr/Radarr Acquisition
Browse seasonal anime with one-click Watchlist & Sonarr/Radarr monitoring, live acquisition badges (*Not Monitored*, *Monitored*, *Missing*, *Downloading*, *Available Locally*, *Fully Acquired*), and status filtering.

![Seasonal Charts and Acquisition](docs/screenshots/seasonal.png)

### Weighted Sub-Ratings & Independent Rewatch Sessions
Create custom weighted rating rubrics with normalized score calculation (unrated criteria never count as zero), community score deltas, and independent First Watch / Rewatch session logs.

| Weighted Sub-Ratings | Independent Rewatch Sessions |
| :---: | :---: |
| ![Weighted Sub-Ratings inside Anime Details](docs/screenshots/subratings.png) | ![Independent Rewatch Sessions inside Anime Details](docs/screenshots/rewatches.png) |

### Unified Account Center — Local AI, Integrations & Lossless Backups
Manage your 18-axis local AI taste profile, Plex & Jellyfin idempotent watch-history sync, Sonarr/Radarr configuration, multi-format importers (MAL XML/CSV, AniList, Yamtrack), and lossless JSON/CSV-ZIP backups from one standardized settings center.

![Account Center — Local AI and 18-Axis Taste Profile](docs/screenshots/account-ai.png)

| Plex, Jellyfin & Arr Integrations | Importers, Lossless Exports & Metadata Cache |
| :---: | :---: |
| ![Account Center — Media Server and Arr Integrations](docs/screenshots/account-integrations.png) | ![Account Center — Data Management and Lossless Backups](docs/screenshots/account-data.png) |

### Mobile PWA Experience
Designed for installed iOS & Android standalone webapps with safe-area awareness, swipe gestures, and touch-friendly controls across Discover, Seasonal Charts, and Watchlist.

<p align="center">
  <img src="docs/screenshots/mobile.png" alt="Moonlit Anime Mobile PWA — For You, Seasonal Charts, and Watchlist" width="760" />
</p>

<details>
<summary><strong>More screenshots: Watchlist, Tier List, Discover New &amp; Airing Calendar</strong></summary>

| Watchlist Poster Wall | Drag-and-Drop Tier List |
| :---: | :---: |
| ![Watchlist Poster Wall](docs/screenshots/watchlist.png) | ![Tier List Builder](docs/screenshots/tiers.png) |

| Weekly Discover New | Episode Airing Calendar |
| :---: | :---: |
| ![Weekly Discover New](docs/screenshots/discover-new.png) | ![Episode Airing Calendar](docs/screenshots/calendar.png) |

</details>

---

## Core Features

### Local AI & Note-Aware Semantic Recommendations
- **100% Local Embeddings:** Runs `Xenova/all-MiniLM-L6-v2` (384-dim) locally via `@huggingface/transformers` (ONNX Runtime) cached in `DATA_DIR/models`, with content-hash DB caching, automatic deterministic local semantic fallback, and optional Ollama override. Personal notes never leave your server by default.
- **Structured 18-Axis Taste Profile:** Captures nuanced preferences across genres, themes, atmosphere, character dynamics, relationship development, pacing, emotional impact, story structure, worldbuilding, animation, soundtrack, ending satisfaction, rewatchability, and personal dealbreakers.
- **Written Notes Directly Shape Rankings:** Separate positive and negative note fields (*What I Liked*, *What I Disliked*, *What I Wish Was Different*, *Relationship Dynamics*, *Favorite Characters/Moments*, *Story Notes*, and *General Notes*) distinguish execution nuances (for example, enjoying romance with real post-confession development while penalizing shows that stall until a final-episode confession).
- **Explainable Hybrid Scoring & Feedback Loop:** Combines tier anchors, overall ratings, custom sub-ratings, positive/negative note embeddings, metadata embeddings, explicit preferences, rewatches, and MMR diversity. Every recommendation explains why it was chosen, which notes influenced it, and potential conflicts — and lets you submit persistent feedback (*Excellent*, *Not Interested*, *Already Watched*, *Not My Taste*, *Wrong Reasons*) that directly updates future scores.
- **Complete AI Preference Export:** Markdown exports for external AI assistants include every written note (positive, negative, detailed, and rewatch session notes), custom sub-ratings, tier anchors, and dealbreakers.

### Plex & Jellyfin Integration (Strictly Idempotent)
- **Shared Idempotent Watch-History Engine:** Keyed at the database level on `(user_id, media_id, season_number, episode_number, session_number, provider, server_id)` with transactional upserts so repeated syncs, overlapping runs, and duplicate webhooks never create duplicate history rows or overwrite historical watch dates.
- **Full Jellyfin & Upgraded Plex Support:** Server configuration, API key / token management, connection testing, user & library discovery, per-user media-server mapping (strict multi-user isolation), episode-level playback progress & completion tracking, English audio stream verification, direct playback links, and secret-authenticated webhooks (`/api/webhooks/plex` and `/api/webhooks/jellyfin`).
- **Synchronization Telemetry Dashboard:** Inspect last sync status, imported/updated/skipped counts, duplicates prevented, failed operations, and detailed errors in **Account Center → Integrations**.

### Sonarr & Radarr Acquisition + Seasonal Charts
- **Series, Season & Episode Monitoring:** One-click monitoring with duplicate-add prevention and multi-cour awareness.
- **Interactive Release Search:** Inspect release titles, quality, languages, file size, indexer, protocol/seeders, and rejection notes in a read-only search view, then explicitly click **Send to Sonarr/Radarr** to grab a chosen release.
- **Live Download Progress in Watchlist:** Displays queued, downloading, paused, completed, and failed items with live percentage bars, downloaded/total size, speed, and ETA directly inside the Watchlist (both in a top strip and inline on matching poster cards) using visibility-aware polling with zero page reloads.
- **Seasonal Charts & Airing Calendar:** Browse seasonal charts and your airing schedule (with `.ics` calendar subscription and ntfy/Discord alerts) enriched with six acquisition states: *Not Monitored*, *Monitored*, *Missing*, *Downloading*, *Available Locally*, and *Fully Acquired*.

### Canonical Anime Identity & Episode Mapping
- Tracks AniList, MyAnimeList, AniDB, TVDB, TMDB, IMDB, Sonarr, Plex, and Jellyfin IDs alongside canonical internal anime and episode records.
- Handles split cours (e.g., *Attack on Titan Season 3 Part 2* → TVDB Season 3 with +12 episode offset), multi-season entries, OVAs, ONAs, specials (Season 0), movies, recaps, and absolute numbering.
- Uses locally cached community datasets (Fribb `anime-lists` + `anime-list-full` offsets), Sonarr episode reconciliation, and persistent manual identity/episode overrides inside **Anime Details → Acquisition & Mapping**.

### Weighted Sub-Rating Templates & Rewatch Tracking
- **Custom Sub-Rating Templates:** Create multiple rating templates with custom criteria, weights, and scales (0–5, 0–10, 0–100). Missing/unrated (`null`) criteria are excluded from weight normalization and never treated as zero. Displays per-criterion point contributions, MAL/AniList community score deltas, and an optional suggested tier (never auto-overwriting your tier).
- **Independent Rewatch Sessions:** Preserves your original first watch and every subsequent rewatch as separate sessions with start/completion dates, independent session ratings, episode counts, and session notes — protected from Plex/Jellyfin overwrites and factored into recommendations.

### Multi-Format Importers & Lossless Backups
- **One-Click Importers with Dry-Run Preview:** Automatically detects and validates **MyAnimeList XML**, **MyAnimeList CSV**, **AniList JSON**, **Yamtrack CSV/JSON**, **Sequel CSV**, and **Moonlit Lossless JSON v5.0**. Shows exactly what will be added, updated, merged, or skipped with conflict resolution strategies before writing to the database.
- **Lossless JSON & Multi-Table CSV ZIP Exports:** Versioned JSON (`schemaVersion: "5.0"`) preserves all IDs, watch sessions, rewatches, sub-ratings, templates, all written notes, tier positions, feedback, taste profiles, and settings for lossless round-trip restoration. Also provides documented multi-table CSV ZIP archives (`/api/export/csv-zip`) and flat CSV exports.

### Standardized Account Center & Security
- Full-page `#account` center with a unified sidebar across **11 categories**: *General, Profile, Appearance, Privacy, Anime Preferences, Ratings, Notifications, Integrations, AI & Recommendations, Data Management, and Account Security*.
- Custom profile pictures with upload, preview, replacement, removal, strict magic-byte validation (PNG/JPEG/WebP/GIF, max 2 MB), and persistent storage in `DATA_DIR/avatars`.
- Strict multi-user isolation, active session management & revocation, admin-only secret storage, and configurable `allow_non_admin_arr` download permissions.

---

## Quick Start with Docker

### Standard Installation (SQLite Default — Zero External Database Required)

```bash
git clone https://github.com/Fleanta-Razvan/moonlit-anime.git
cd moonlit-anime
docker compose up -d
```

Open `http://<your-server-ip>:3001` and register the first user (automatically assigned as administrator).

> Using prebuilt images from GHCR instead of building locally? Use `docker-compose.ghcr.yml`:
> ```bash
> curl -fsSL -o docker-compose.yml https://raw.githubusercontent.com/Fleanta-Razvan/moonlit-anime/main/docker-compose.ghcr.yml
> docker compose up -d
> ```

### Optional PostgreSQL Deployment

To run with PostgreSQL 16 instead of SQLite, set `DATABASE_URL` and activate the `postgres` Compose profile:

```bash
cp .env.example .env
# Edit .env and set:
# DATABASE_URL=postgres://moonlit:your_strong_password@postgres:5432/moonlit
# POSTGRES_PASSWORD=your_strong_password

docker compose --profile postgres up -d
```

### Persistent Storage Layout (`/app/data`)

All application state lives under the mounted `./data:/app/data` volume and survives restarts, image updates, and container recreation:

```text
data/
├── anime_compass.sqlite   # SQLite database (WAL mode, default)
├── avatars/               # Uploaded user profile pictures
├── models/                # Cached local ONNX embedding model weights (Xenova/all-MiniLM-L6-v2)
└── backups/               # Optional local backup snapshots
```

`docker-entrypoint.sh` initializes persistent subdirectories, ensures volume ownership, and immediately drops privileges via `gosu` so the Node.js server always runs as the unprivileged `node` user.

---

## Environment Variables

Copy `.env.example` to `.env` to customize deployment settings:

| Variable | Default | Description |
| :--- | :--- | :--- |
| `PORT` | `3001` | HTTP listening port |
| `HOST` | `0.0.0.0` | Network bind address |
| `DATA_DIR` | `/app/data` (Docker) / `./server/data` (source) | Persistent storage root for SQLite DB, avatars, and ONNX models |
| `DATABASE_URL` | *(empty)* | Leave empty for built-in SQLite; set `postgres://user:pass@host:5432/db` for PostgreSQL |
| `COOKIE_SECURE` | `false` | Set to `true` when serving over HTTPS (reverse proxy / Tailscale) |
| `REGISTRATION_OPEN` | `true` | Allow new user sign-ups (can also be toggled inside Account Center → Security) |
| `LOCAL_EMBEDDINGS_MODEL` | `Xenova/all-MiniLM-L6-v2` | Local HuggingFace ONNX sentence-transformer model cached in `DATA_DIR/models` |
| `DISABLE_ONNX_EMBEDDINGS` | `false` | Set `true` on ultra-low-RAM hosts to use the built-in 384-dim deterministic semantic encoder |
| `METADATA_CACHE_TTL_MS` | `86400000` (24h) | Fresh TTL for locally cached AniList/Jikan metadata |
| `CORS_ORIGINS` | *(empty)* | Comma-separated extra allowed origins |
| `TZ` | `UTC` | Server timezone (e.g. `Europe/Bucharest`, `America/New_York`) |

---

## Database Migrations

Moonlit Anime automatically runs versioned transactional migrations tracked in the `schema_migrations` table on startup (currently schema v1–v4). Existing v4.x `anime_compass.sqlite` installations upgrade automatically without losing anime entries, tier lists, ratings, or notes.

---

## Integrations & Webhooks

Configure integrations inside **Account Center → Integrations** (admin-only for server URLs and credentials; secrets are never exposed to the frontend):

- **Plex Webhook URL:** `POST http://<moonlit-host>:3001/api/webhooks/plex?secret=<your_plex_webhook_secret>`
- **Jellyfin Webhook URL:** `POST http://<moonlit-host>:3001/api/webhooks/jellyfin?secret=<your_jellyfin_webhook_secret>`
- **Multi-User Jellyfin Mapping:** Non-admin users map their own Jellyfin User ID inside **Account Center → Integrations** so scheduled and webhook syncs update only their own watch history.
- **Sonarr / Radarr Permissions:** Admins can enable or disable non-admin download/monitoring controls under **Account Center → Account Security**.

---

## Backups & Recovery

1. **In-App Lossless Backup:** Download **Account Center → Data Management → Lossless JSON (v5.0)** or **Multi-Table CSV ZIP**. Re-import into any Moonlit Anime account with full preview and safe merging.
2. **Volume Backup (SQLite):** Stop the container or use SQLite's online backup API, then archive `./data` (containing `anime_compass.sqlite` and `avatars/`).
3. **PostgreSQL Backup:** Run `docker compose exec postgres pg_dump -U moonlit moonlit > backup.sql`.

---

## Run from Source & Run Tests

Requires **Node.js 24+** (for built-in `node:sqlite`).

```bash
git clone https://github.com/Fleanta-Razvan/moonlit-anime.git
cd moonlit-anime

# Build frontend
cd client && npm ci && npm run build && cd ..

# Install & start backend (serves built frontend automatically)
cd server && npm ci && PORT=3001 npm start
```

Run the full automated verification suite (engine unit tests, 16-point v5 platform/integration suite with local HTTP mocks, and server smoke test):

```bash
cd server
npm test
```

---

## Troubleshooting

- **First-run local AI embedding warm-up:** On first recommendation rebuild, `@huggingface/transformers` downloads `Xenova/all-MiniLM-L6-v2` (~23 MB quantized) into `DATA_DIR/models`. Subsequent startups load directly from disk with zero network calls. If offline or memory-constrained, Moonlit automatically falls back to its built-in local 384-dim semantic encoder (or set `DISABLE_ONNX_EMBEDDINGS=true`).
- **AniList rate limits (HTTP 429):** Moonlit persists provider responses in `metadata_cache`, applies exponential backoff, and continues serving cached data seamlessly until the cooldown clears. View provider health under **Account Center → Data Management**.
- **HTTPS login loop:** Ensure `COOKIE_SECURE=true` is only enabled when accessing Moonlit over HTTPS (e.g., via Tailscale Serve, Caddy, Traefik, or Nginx Proxy Manager).
- **Split-cour / OVA episode mismatch in Sonarr:** Open **Anime Details → Acquisition & Mapping** to inspect detected TVDB season/offset rules or pin a persistent manual TVDB ID, season offset, or per-episode override.

---

## Remote Access (Recommended)

Avoid exposing raw ports directly to the public internet. Use [Tailscale](https://tailscale.com/) for private HTTPS access:

```bash
sudo tailscale serve --bg --https=443 http://127.0.0.1:3001
```

Then set `COOKIE_SECURE=true` in `.env` and restart with `docker compose up -d`.

**Built with** React, TypeScript, Tailwind CSS, Motion, and Vite on the frontend; Node.js, Express, SQLite / PostgreSQL, and ONNX Runtime (`@huggingface/transformers`) on the backend.

## License

[MIT](LICENSE)
