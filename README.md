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

Moonlit Anime runs out of the box with zero external API keys required: SQLite by default (with optional PostgreSQL), local ONNX sentence-transformer embeddings (`Xenova/all-MiniLM-L6-v2`) with negation/contradiction awareness and natural-language mood discovery, idempotent **Plex, Jellyfin & Emby** watch-history sync (with dry-run mode and multi-instance registry), **Sonarr & Radarr** season monitoring with preference-scored release search and live download progress, canonical split-cour/OVA episode mapping with franchise watch-order graphs and rollback, custom & smart lists, bulk actions, completion goals, advanced viewing analytics, a spoiler-aware personal anime journal, side-by-side comparison, 7+ import formats with rollback, and AES-256-GCM encrypted backups.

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
- **Written Notes Directly Shape Rankings:** Separate positive and negative note fields (*What I Liked*, *What I Disliked*, *What I Wish Was Different*, *Relationship Dynamics*, *Favorite Characters/Moments*, *Story Notes*, and *General Notes*) with sentence-level negation & conditional detection, contradiction tracking, and user-editable/dismissible inferred preferences distinguish execution nuances (for example, enjoying romance with real post-confession development while penalizing shows that stall until a final-episode confession).
- **Natural-Language Mood Discovery & Local-First Controls:** Describe what you want to watch in plain English (e.g. *"short emotional romance without love triangles"*) or combine 14 discovery mood chips — excludes already-watched anime by default unless rewatches are requested, and respects a per-user `ai_enabled` toggle (`DISABLE_AI=true` supported globally).
- **Explainable Hybrid Scoring & Feedback Loop:** Combines tier anchors, overall ratings, custom sub-ratings, positive/negative note embeddings, metadata embeddings, explicit preferences, rewatches, and MMR diversity. Every recommendation explains why it was chosen, which notes influenced it, and potential conflicts — and lets you submit persistent feedback (*Excellent*, *Not Interested*, *Already Watched*, *Not My Taste*, *Wrong Reasons*) that directly updates future scores.
- **Complete AI Preference Export:** Markdown exports for external AI assistants include every written note (positive, negative, detailed, and rewatch session notes), custom sub-ratings, tier anchors, and dealbreakers.

### Unified Media Center (`#media`) — Plex, Jellyfin, Emby, Sonarr, Radarr & Companion Apps
- **Dedicated 9-Tab Media Center Dashboard:** Manage **Overview** (live service health, versions, API latency, active playback sessions), **Libraries** (discovered libraries, targeted scans, indexed stream/HDR/subtitle traits, unmatched, duplicates, inaccessible, removed, uncertain matches), **Acquisition** (missing episodes/movies/OVAs, unindexed Arr imports, cutoff quality upgrades, bulk & franchise monitoring), **Downloads** (live multi-instance queue with stalled/pending-import/failed detection, retry, cancel, qBittorrent controls, import history), **Release Search** (interactive & auto-select best release), **Synchronization** (cursors, dry-run, dead-letter job retry), **Activity & Logs**, **Diagnostics** (with redacted JSON export), and **Settings**.
- **True First-Class Plex & Jellyfin Parity (Multi-Instance):** Full video/codec/HDR/Dolby Vision/audio/subtitle/file/accessibility/duplicate inspection across multiple servers, targeted library refreshes, active playback sessions, strictly idempotent watch-history sync with stale-event timestamp guards, replay-protected webhooks, and watch-state write-back for both **Plex** and **Jellyfin** (`PlayedItems`).
- **Complete Sonarr & Radarr Anime Acquisition:** Multi-instance execution with reverse-proxy URL base paths and scoped self-signed TLS; root folder, quality/language profile & download-client discovery; quality-profile, root-folder & monitoring-strategy switching; anime fansub/absolute-episode release parsing with duplicate-release & mapping-mismatch warnings; preference-based **Auto-Select Best Release**; stalled/failed/pending-import detection with blocklist + re-search retry; cutoff quality upgrade recommendations; and bulk/franchise acquisition.
- **Strictly Separated 7-State Media Availability:** Independently tracks *Monitored*, *Missing*, *Downloading*, *Imported*, *Indexed*, *Playable*, and *Watched* per episode/movie — never marking an Arr-imported file playable until Plex or Jellyfin indexes it.
- **Optional Companion Integrations (Zero Mandatory Dependencies):** Optional support for **Prowlarr** (indexers & sync), **Bazarr** (missing subtitles), **Seerr** (request approvals), and **qBittorrent** (torrent monitoring & pause/resume). See [docs/MEDIA_INTEGRATIONS.md](docs/MEDIA_INTEGRATIONS.md) for setup and troubleshooting.

### Canonical Anime Identity, Franchise Graph & Episode Mapping
- Tracks AniList, MyAnimeList, AniDB, TVDB, TMDB, IMDB, Sonarr, Plex, Jellyfin, and Emby IDs alongside canonical internal anime and episode records.
- Handles split cours (e.g., *Attack on Titan Season 3 Part 2* → TVDB Season 3 with +12 episode offset), multi-season entries, OVAs, ONAs, specials (Season 0), movies, recaps, and absolute numbering.
- Includes **Franchise Relationship Graphs & Recommended Watch Order** (sequels, prequels, spin-offs, adaptations), **Rating & Tier Change History**, and **Canonical Mapping Audit History with one-click Rollback** inside **Anime Details → Franchise & History**.

### Custom & Smart Lists, Bulk Actions, Insights, Journal & Comparison
- **Custom & Smart Lists + Bulk Watchlist Actions:** Create manual lists or dynamic rule-based Smart Lists (max episodes, min rating, EN dub only, local server availability), filter by Paused/Completed/Watching/Unwatched, and multi-select anime for bulk status, tier, list, tag, or delete operations.
- **Insights Hub (`#insights`):**
  - **Advanced Analytics & Completion Goals:** Real-data watch hours/days, streaks, personal records, genre/studio/rating/tier/drop charts, monthly/yearly/seasonal trends, recommendation hit rate, year filters, and progress-tracked completion goals.
  - **Personal Anime Journal & Yearly Retrospectives:** Episode-linked reflections with spoiler blur/hide controls, favorite scenes & characters, full-text search across both journal entries and anime notes, and yearly retrospectives.
  - **Side-by-Side Anime Comparison:** Compare any two anime across ratings, sub-rating deltas, shared vs unique genres, thematic similarity %, notes, and an explainable verdict.

### Multi-Format Importers, Rollback & Encrypted Backups
- **One-Click Importers with Dry-Run Preview & Rollback:** Auto-detects **MyAnimeList XML/CSV**, **AniList JSON**, **Kitsu JSON**, **Simkl JSON**, **Yamtrack CSV/JSON**, **Sequel CSV**, and **Moonlit Lossless JSON**. Every import saves a non-destructive batch snapshot so any import can be rolled back atomically.
- **Verified & AES-256-GCM Encrypted Backups:** Create atomic, SHA-256 verified server backup snapshots (plain or passphrase-encrypted via `scrypt` + AES-256-GCM) with configurable retention, scheduled backup support, one-click restore, multi-table CSV ZIP exports, and on-demand SQLite `PRAGMA integrity_check` + `foreign_key_check`.

### Account Center, Light & Dark Themes, Offline PWA & Security
- Full-page `#account` center across **11 standardized categories** with **5 themes** (*Midnight*, *Obsidian*, *Aurora*, *Slate*, and *Daylight Crisp Light*), custom avatars (magic-byte validated), self-service account deletion (with last-admin protection), active session revocation, and admin AES-256-GCM key rotation.
- **Offline-Capable PWA:** Caches built shell assets and library snapshots locally, queues offline episode/status updates, and automatically replays them on reconnect with progress-conflict protection.
- **Defense in Depth:** AES-256-GCM at-rest secret encryption, SSRF outbound URL validation, CSP & `Permissions-Policy` headers, same-origin CSRF guard, and webhook replay protection. See [docs/API.md](docs/API.md) and [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for technical documentation.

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
| `MOONLIT_ENCRYPTION_KEY` | *(auto-generated in `DATA_DIR/.secret.key`)* | Optional 64-hex-char (32-byte) master key for AES-256-GCM at-rest secret encryption |
| `DISABLE_AI` | `false` | Set `true` to disable local semantic AI recommendations globally |
| `DISABLE_ONNX_EMBEDDINGS` | `false` | Set `true` on ultra-low-RAM hosts to use the built-in 384-dim deterministic semantic encoder |
| `METADATA_CACHE_TTL_MS` | `86400000` (24h) | Fresh TTL for locally cached AniList/Jikan metadata |
| `CORS_ORIGINS` | *(empty)* | Comma-separated extra allowed origins |
| `TZ` | `UTC` | Server timezone (e.g. `Europe/Bucharest`, `America/New_York`) |

---

## Database Migrations

Moonlit Anime automatically runs versioned transactional migrations tracked in the `schema_migrations` table on startup (currently schema v1–v7). Existing `anime_compass.sqlite` installations upgrade automatically without losing anime entries, tier lists, ratings, or notes.

---

## Integrations & Webhooks

Configure integrations inside **Account Center → Integrations** (admin-only for server URLs and credentials; secrets are never exposed to the frontend):

- **Plex Webhook URL:** `POST http://<moonlit-host>:3001/api/webhooks/plex?secret=<your_plex_webhook_secret>`
- **Jellyfin Webhook URL:** `POST http://<moonlit-host>:3001/api/webhooks/jellyfin?secret=<your_jellyfin_webhook_secret>`
- **Emby Webhook URL:** `POST http://<moonlit-host>:3001/api/webhooks/emby?secret=<your_emby_webhook_secret>`
- **Multi-User Jellyfin Mapping:** Non-admin users map their own Jellyfin User ID inside **Account Center → Integrations** so scheduled and webhook syncs update only their own watch history.
- **Sonarr / Radarr Permissions:** One administrator setting (`allow_non_admin_arr`) controls whether non-admins can monitor and grab releases **and** see the shared download queue, history and qBittorrent torrents. When it is off, they see progress only for titles in their own library, without release names or paths. Other users' playback sessions and Seerr requests are always administrator-only.
- **Outbound URL rules:** Every administrator-configured URL (media servers, *arr, webhooks, Ollama and LLM endpoints) is DNS-checked on the connection itself. In production, a `localhost` service needs `ALLOW_LOCAL_INTEGRATIONS=true`. Redirects never carry credentials to a different origin, so configure the final URL of a service.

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

Run the full backend suite (engine units, outbound-request security, cross-account visibility, v5 platform, v6 evolution, media integration, repair and hardening, and the server smoke test):

```bash
cd server
npm test

# Optional: the dialect-independent suites against PostgreSQL (the role needs CREATEDB)
POSTGRES_ADMIN_URL=postgres://postgres:postgres@127.0.0.1:5432/postgres npm run test:postgres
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
