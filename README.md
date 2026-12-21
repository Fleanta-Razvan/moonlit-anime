<p align="center">
  <img src="client/public/logo-stacked-white.svg" alt="Moonlit Anime" width="220" />
</p>

<h1 align="center">Moonlit Anime</h1>

<p align="center">
  <strong>Self-hosted, Tier-List-Anchored Anime Watchlist Intelligence & Homelab Companion</strong>
</p>

<p align="center">
  <a href="https://github.com/Fleanta-Razvan/moonlit-anime/actions/workflows/release.yml">
    <img src="https://github.com/Fleanta-Razvan/moonlit-anime/actions/workflows/release.yml/badge.svg" alt="CI & Docker Release" />
  </a>
  <a href="https://github.com/Fleanta-Razvan/moonlit-anime/releases/latest">
    <img src="https://img.shields.io/github/v/release/Fleanta-Razvan/moonlit-anime?color=7C3AED&label=release" alt="Latest Release" />
  </a>
  <a href="LICENSE">
    <img src="https://img.shields.io/badge/license-MIT-blue.svg" alt="MIT License" />
  </a>
  <img src="https://img.shields.io/badge/Docker-amd64%20%7C%20arm64-2496ED?logo=docker&logoColor=white" alt="Multi-Arch Docker" />
</p>

---

**Moonlit Anime** removes decision fatigue when picking your next show. Instead of sorting by generic MAL/IMDb popularity, it learns from your **S / A+ / A / B / C / Dropped Tier List** and **dealbreaker rules**, integrates directly with **Plex, Sonarr, and Radarr**, verifies real **English dub audio tracks**, and delivers a sleek dark-mode **Desktop + iOS PWA** experience on your Homelab.

---

## Screenshots

### Discover — Tonight's Pick & Taste Fit
<p align="center">
  <img src="docs/screenshots/discover.png" alt="Moonlit Anime Discover View" width="100%" />
</p>

### Drag-and-Drop Tier List (with 2x Retina PNG Export)
<p align="center">
  <img src="docs/screenshots/tiers.png" alt="Moonlit Anime Tier List Builder" width="100%" />
</p>

### Ranked Watchlist & Dealbreaker Filtering
<p align="center">
  <img src="docs/screenshots/watchlist.png" alt="Moonlit Anime Watchlist" width="100%" />
</p>

---

## Key Features

- **Tier-List-Anchored Recommendation Engine**: Rank shows into `S`, `A+`, `A`, `B`, `C`, or `DROPPED` (with drag-and-drop on desktop & 200ms hold-and-drag on iOS, Head-to-Head tie-breakers, and 2x PNG export). Unwatched shows are scored across 6 taste dimensions against your S/A+ anchors.
- **Weekly *Discover New* Tab**: Automatically scans AniList recommendations from your S & A+ tier shows every week—filtered through your dealbreakers—without cluttering your Watchlist.
- **Episode 1–3 Check-in Gate**: Quick 👍 **Keep Watching** / 👎 **Not Feeling It** prompt after Episodes 1–3 that immediately boosts or demotes the pick.
- **Plex Media Server Integration** *(No Plex Pass required)*:
  - Configurable periodic polling (15–30 min) + manual **Sync Now**.
  - **Two-way watch progress sync** (furthest episode wins; never overwrites Dropped).
  - **Real English audio stream verification** (`streamType === 2` inspection) + permanent 1-click manual Dub/Sub override.
  - **On Plex** badge + **Watch on Plex** deep-links and **one-click import** of your Plex Anime library.
- **Direct Sonarr & Radarr Requests**: Request missing TV series (Sonarr) or movies (Radarr) in one click—no Overseerr/Jellyseerr required.
- **Episode Airing Calendar & Push Alerts**: Live AniList airing tracker, dismissible **Now Airing** sequel banner, subscribable `.ics` calendar feed for Apple/Google Calendar, and **ntfy** / **Discord Webhook** push alerts.
- **Zero-Dependency SQLite & Multi-User Auth**: Built on Node 24's built-in `node:sqlite`, salted `scrypt` password hashing, `HttpOnly` sessions, and installable iOS/Android PWA.

---

## Quick Start (Docker — Recommended)

Every tagged release automatically publishes a multi-architecture Docker image (`linux/amd64` and `linux/arm64`) to **GitHub Container Registry**.

### 1. Download `docker-compose.ghcr.yml`
```bash
mkdir moonlit-anime && cd moonlit-anime
curl -fsSLO https://raw.githubusercontent.com/Fleanta-Razvan/moonlit-anime/main/docker-compose.ghcr.yml
mv docker-compose.ghcr.yml docker-compose.yml
```

### 2. Start Moonlit Anime
```bash
docker compose up -d
```

Open **`http://<your-server-ip>:3001`** in your browser. The first account you register becomes the Homelab **Admin**.

### 3. Automatic Updates for Everyone (Watchtower)
To keep your self-hosted instance automatically updated whenever a new Moonlit Anime version is released, uncomment the `watchtower` service in `docker-compose.yml` and run `docker compose up -d`:

```yaml
  watchtower:
    image: containrrr/watchtower:latest
    container_name: moonlit-watchtower
    restart: unless-stopped
    volumes:
      - /var/run/docker.sock:/var/run/docker.sock
    command: --label-enable --cleanup --interval 21600
```

Or update manually anytime:
```bash
docker compose pull && docker compose up -d
```

---

## Local Development (Without Docker)

Requires **Node.js 24+** (uses built-in `node:sqlite` — no C++ compiler needed).

```bash
git clone https://github.com/Fleanta-Razvan/moonlit-anime.git
cd moonlit-anime

# Install & build frontend
cd client && npm ci && npm run build && cd ..

# Install & start backend (serves API + built frontend on :3001)
cd server && npm install --omit=dev && npm start
```

Run the automated smoke test:
```bash
cd server && npm run smoke
```

---

## Configuration

| Environment Variable | Default | Description |
| :--- | :--- | :--- |
| `PORT` | `3001` | HTTP port exposed by the server |
| `DATA_DIR` | `/app/data` | Persistent directory for SQLite DB |
| `COOKIE_SECURE` | `false` | Set `true` when serving over HTTPS |
| `REGISTRATION_OPEN` | `true` | Allow additional users to register (can also be toggled in Admin UI) |
| `TZ` | `UTC` | Container timezone (e.g. `Europe/Bucharest`, `America/New_York`) |

All **Plex, Sonarr, Radarr, ntfy, and Discord** settings are configured securely inside the app under **Account → Plex/Arr** (admin-only; tokens are stored server-side and masked in API responses).

---

## Remote Access & HTTPS (Tailscale Recommended)

Avoid port-forwarding `3001` directly to the internet. For secure remote access and iOS Web Push support, use **Tailscale**:

```bash
sudo tailscale serve --bg --https=443 http://127.0.0.1:3001
```

Then set `COOKIE_SECURE=true` in your `.env` and restart the container.

---

## Tech Stack

- **Frontend:** React 18, TypeScript, Tailwind CSS, Vite, Lucide Icons, Installable PWA
- **Backend:** Node.js 24, Express, Built-in `node:sqlite`, Multer 2.x, AniList GraphQL API
- **Integrations:** Plex Media Server API, Sonarr v3 API, Radarr v3 API, ntfy, Discord Webhooks, RFC 5545 `.ics`
- **CI/CD:** GitHub Actions → Smoke Test → Multi-Arch GHCR Docker Build (`amd64` / `arm64`) → Automatic GitHub Releases

---

## License

Released under the [MIT License](LICENSE).
