<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="client/public/logo-stacked-white.svg" />
    <img src="docs/logo-light.svg" alt="Moonlit Anime" width="200" />
  </picture>
</p>

<p align="center">
  <strong>A self-hosted anime watchlist that picks what to watch next, based on your own tier list.</strong>
</p>

<p align="center">
  <a href="https://github.com/Fleanta-Razvan/moonlit-anime/actions/workflows/release.yml"><img src="https://github.com/Fleanta-Razvan/moonlit-anime/actions/workflows/release.yml/badge.svg" alt="CI and Docker release" /></a>
  <a href="https://github.com/Fleanta-Razvan/moonlit-anime/releases/latest"><img src="https://img.shields.io/github/v/release/Fleanta-Razvan/moonlit-anime?color=7C3AED&label=release" alt="Latest release" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue.svg" alt="MIT license" /></a>
  <img src="https://img.shields.io/badge/Docker-amd64%20%7C%20arm64-2496ED?logo=docker&logoColor=white" alt="Docker amd64 and arm64" />
</p>

![Tonight's Pick on the Discover screen](docs/screenshots/discover.png)

Rank what you've seen, set your dealbreakers, and Moonlit Anime scores everything else against your favorites. It runs on your own server, works in the browser and as a phone home screen app, and can connect to Plex, Sonarr and Radarr.

<sub>Anime data and artwork in the screenshots come from AniList and belong to their owners.</sub>

## On your phone

![Discover, Watchlist and Tier List on a phone](docs/screenshots/mobile.png)

## What you can do

### Rank your shows

Drag posters into S, A+, A, B, C or Dropped. On touch screens, hold and drag. Settle close calls with head-to-head matchups and export the board as a PNG.

![Tier list builder](docs/screenshots/tiers.png)

### See your watchlist by match

Every unwatched show gets a match score. Filter by predicted tier, genre or English dub, and sort by match, rating, length, Plex availability or title.

![Watchlist ranked by match score](docs/screenshots/watchlist.png)

### Check the fit and rate as you watch

Each show breaks down into six taste measures. Rate episodes from 1 to 10 and the predicted tier updates as you go. A quick check after episodes 1 to 3 moves a show up or down your queue.

![Show details with taste fit and episode ratings](docs/screenshots/details.png)

### Find something new

Weekly picks come from AniList recommendations for your S and A+ shows, filtered through your dealbreakers and kept apart from your watchlist.

![Weekly Discover New picks](docs/screenshots/discover-new.png)

### Keep up with new episodes

Follow airing times, subscribe from Apple or Google Calendar with an `.ics` link, and get alerts through ntfy or Discord.

![Episode airing calendar](docs/screenshots/calendar.png)

### And more

- **Plex:** two-way watch progress, English audio track checks, library import and "Watch on Plex" links.
- **Sonarr and Radarr:** request a missing series or movie in one click.
- **Your notes count:** what you write about liking or disliking a show feeds into scoring. You can optionally connect a language model to read them.
- **Exports:** your taste profile as Markdown, JSONL, JSON or CSV.
- **Multiple users:** each account has its own library, and the first one is the admin.
- **Shortcuts:** `Ctrl K` or `⌘K` searches everything, `1` to `4` switch tabs, `F` opens filters.

## Install with Docker

```bash
mkdir moonlit-anime && cd moonlit-anime
curl -fsSL -o docker-compose.yml https://raw.githubusercontent.com/Fleanta-Razvan/moonlit-anime/main/docker-compose.ghcr.yml
docker compose up -d
```

Open `http://<your-server-ip>:3001` and create your account.

To update:

```bash
docker compose pull && docker compose up -d
```

For automatic updates, uncomment the `watchtower` service in `docker-compose.yml`.

## Settings

| Variable | Default with Docker Compose | What it does |
| :--- | :--- | :--- |
| `PORT` | `3001` | Web port |
| `DATA_DIR` | `/app/data` | Where the database is stored |
| `COOKIE_SECURE` | `false` | Set to `true` when you use HTTPS |
| `REGISTRATION_OPEN` | `true` | Lets new users sign up |
| `TZ` | `UTC` | Time zone, for example `Europe/Bucharest` |
| `CORS_ORIGINS` | empty | Extra allowed origins, separated by commas |

Set up Plex, Sonarr, Radarr, ntfy and Discord inside the app, in your profile under **Plex/Arr**. These settings are admin only, and tokens stay on the server.

## Remote access

Don't forward the port to the internet. [Tailscale](https://tailscale.com/) gives you private HTTPS access:

```bash
sudo tailscale serve --bg --https=443 http://127.0.0.1:3001
```

Then set `COOKIE_SECURE=true` and restart the container.

## Run from source

You need Node.js 24 or newer.

```bash
git clone https://github.com/Fleanta-Razvan/moonlit-anime.git
cd moonlit-anime

cd client && npm ci && npm run build && cd ..
cd server && npm ci && PORT=3001 npm start
```

Run the tests from `server/` with `npm test`.

**Built with** React, TypeScript, Tailwind CSS and Vite on the front end, and Node.js, Express and SQLite on the back end.

## License

[MIT](LICENSE)
