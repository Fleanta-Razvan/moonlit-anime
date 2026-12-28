# Moonlit Anime Roadmap

> [!danger] Core / Architecture
> - [ ] Rewrite backend/search core in Rust (or compiled language) for faster anime lookup, adding entries, and overall smoothness
> - [ ] Improve Plex / Jellyfin integration (make syncing strictly idempotent keyed on `(media_id, season, episode)` to prevent duplicate watch history)
> - [ ] Improve Sonarr / Radarr integration (add one-click season monitoring, interactive search, and live download progress inside the watchlist UI)
> - [ ] Map AniList / MAL / AniDB IDs to Sonarr's TVDB numbering (handle multi-cour seasons, splits, and OVAs without desyncing)
> - [ ] Implement local metadata caching with backoff/retry queues (prevent AniList/MAL rate limits from breaking page loads)
> - [ ] Default to SQLite out of the box (keep PostgreSQL optional via environment variable)
> - [ ] Ship a one-command `docker-compose.yml` with sane defaults and persistent volume mounts

> [!info] v3.1.0 – v3.7.0 (Data & Customization)
> - [x] Add genre-specific warnings / dealbreakers
> - [x] Add genre-specific rating anchors / scoring criteria
> - [x] Fix episode airing calendar & add automated internet search for announcements
> - [x] Add episodic rating, and with that info to automaticly update the prediction of the anime and for other animes
> - [ ] To take on consideration what i weite in the notes of the anime (in the what i like and didnt like)
> - [ ] When exporting the anime prefrence to ai it should also include the notes you wrote
> - [ ] Still problems with anime recommendations
> - [ ] Build weighted sub-rating templates (custom criteria weights, auto-computed score, compare vs. MAL/AniList)
> - [ ] Support rewatch tracking and seasonal charts tied directly to Sonarr monitoring status
> - [ ] Add one-click XML/CSV importers (MAL, AniList, and Yamtrack)
> - [ ] Build lossless JSON and CSV export (include custom sub-ratings, notes, and tier-list positions)

> [!tip] v4.0.0 – v5.0.0 (UI & Discovery)
> - [ ] Add Anime News page (filterable by genre or tracked titles)
> - [x] Audit and standardize UI consistency across the app for a cleaner, more polished look
> - [ ] Add crisp screenshots to the top of the README (tier list builder, sub-rating breakdown, and Plex/Sonarr status view)
> - [ ] Add one-click PNG export for tier lists (clean, styled shareable image for Discord or Reddit)
> - [ ] Add lightweight Discord / ntfy webhooks & `.ics` calendar feed (alert on newly aired episodes ready in Plex/Jellyfin)

> [!example] v8.0.0 – v10.0.0 (Mobile & Native)
> - [ ] Build native iOS and Android apps
> - [ ] Add Home Screen and Lock Screen widgets