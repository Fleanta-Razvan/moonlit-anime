# Progress

Phase: 1 (audit) partly done, 2 (database) started.

- [x] Versioned migrations, automatic backup, rollback, newer-database guard, tests
- [x] Plex sync: repeat runs add nothing; edits made during a sync are kept (tested with a mock Plex)
- [ ] Finish audit: auth, user isolation, export completeness
- [ ] Background jobs, metadata cache, Docker review
- [ ] Episode identity mapping
- [ ] Jellyfin, Sonarr/Radarr search and progress
- [ ] Rewatches: server done (sessions, API, JSON export); no screen yet, and Plex does not update sessions
- [ ] Rating templates, importers, lossless export/import
- [ ] Local embeddings and recommendations
- [ ] Account center, UI polish, performance, full verification, docs, HANDOFF.md

Next: rewatch screen in the show details, then episode identity mapping.
