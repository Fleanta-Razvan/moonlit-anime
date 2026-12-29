import db, {
  getAllAnimeForUser,
  getAnimeByIdForUser,
  getIntegrationSettings,
  getSyncRunsForUser,
  getAllUserMediaServerLinks,
  safeJsonParse,
} from '../db.js';
import { requireAuth, requireAdmin } from '../auth.js';
import {
  canUseArrDownloads,
  sanitizeServiceForUser,
  sanitizeArrDetailsForUser,
  scopeQueueForUser,
} from '../visibility.js';
import { listJobs, retryJobById } from '../jobs/queue.js';
import { triggerWorkerNow } from '../jobs/worker.js';
import { listUncertainMatches } from '../mapping/relations.js';
import { detectDuplicateAnimeInLibrary } from '../mapping/canonical.js';
import {
  resolveInstancesForService,
  getMediaActivityLog,
  listSyncCursors,
  buildUnifiedAnimeAvailability,
  redactSecrets,
} from '../integrations/core.js';
import {
  getPlexServerDiagnostics,
  refreshPlexLibrarySection,
  syncPlexForUser,
  scrobblePlexProgress,
} from '../integrations/plex.js';
import {
  getJellyfinServerDiagnostics,
  refreshJellyfinLibrary,
  syncJellyfinForUser,
  scrobbleJellyfinProgress,
} from '../integrations/jellyfin.js';
import {
  getArrInstanceDiagnostics,
  getArrDetailsForAnime,
  updateArrItemSettings,
  executeBulkArrOperation,
  autoSelectAndGrabBestRelease,
  getArrDownloadQueue,
  getArrDownloadHistory,
  retryFailedArrDownload,
  detectQualityUpgrades,
  detectUnindexedImports,
  triggerMediaServerRefresh,
} from '../integrations/arr.js';
import {
  testProwlarrConnection,
  getProwlarrOverview,
  triggerProwlarrSync,
  testBazarrConnection,
  getBazarrOverview,
  testSeerrConnection,
  getSeerrOverview,
  updateSeerrRequestStatus,
  testQbittorrentConnection,
  getQbittorrentOverview,
  controlQbittorrentTorrent,
} from '../integrations/extras.js';

async function collectAllServiceHealth({ includeLiveProbe = true } = {}) {
  const [plexInsts, jfInsts, sonarrInsts, radarrInsts] = await Promise.all([
    resolveInstancesForService('plex'),
    resolveInstancesForService('jellyfin'),
    resolveInstancesForService('sonarr'),
    resolveInstancesForService('radarr'),
  ]);

  if (!includeLiveProbe) {
    const mapCached = (inst) => ({
      ok: inst.last_status !== 'error',
      provider: inst.service_type,
      instanceId: inst.id,
      name: inst.name,
      url: inst.url,
      serverVersion: inst.server_version || '',
      latencyMs: inst.last_latency_ms ?? null,
      status: inst.last_status || 'configured',
      error: inst.last_error || null,
    });
    return {
      plex: plexInsts.map(mapCached),
      jellyfin: jfInsts.map(mapCached),
      sonarr: sonarrInsts.map(mapCached),
      radarr: radarrInsts.map(mapCached),
    };
  }

  // Run all probes in parallel so one down server never slows or breaks the others!
  const [plex, jellyfin, sonarr, radarr] = await Promise.all([
    Promise.all(plexInsts.map((i) => getPlexServerDiagnostics(i))),
    Promise.all(jfInsts.map((i) => getJellyfinServerDiagnostics(i))),
    Promise.all(sonarrInsts.map((i) => getArrInstanceDiagnostics(i))),
    Promise.all(radarrInsts.map((i) => getArrInstanceDiagnostics(i))),
  ]);

  return { plex, jellyfin, sonarr, radarr };
}

const activeLibraryScans = new Set();
const SCAN_COOLDOWN_MS = Math.max(5000, Number(process.env.MEDIA_SCAN_COOLDOWN_MS || 60_000));

async function checkScanCooldown(provider, instanceId = 0, libraryId = '') {
  const lockKey = `${provider}:${Number(instanceId || 0)}:${String(libraryId || '')}`;
  if (activeLibraryScans.has(lockKey)) {
    return { allowed: false, status: 409, error: `A library scan for ${provider} is already in progress.` };
  }
  const recent = await db
    .get(
      `SELECT id, started_at, status FROM media_scan_log
       WHERE provider = ? AND instance_id = ? AND library_id = ?
       ORDER BY id DESC LIMIT 1`,
      provider,
      Number(instanceId || 0),
      String(libraryId || '')
    )
    .catch(() => null);
  if (recent?.started_at) {
    const elapsed = Date.now() - Date.parse(recent.started_at);
    if (Number.isFinite(elapsed) && elapsed >= 0 && elapsed < SCAN_COOLDOWN_MS) {
      const waitSec = Math.max(1, Math.ceil((SCAN_COOLDOWN_MS - elapsed) / 1000));
      return {
        allowed: false,
        status: 429,
        retryAfterSec: waitSec,
        error: `Scan cooldown active for ${provider}. Try again in ${waitSec}s.`,
      };
    }
  }
  return { allowed: true, lockKey };
}

async function recordScanStart({ provider, instanceId = 0, libraryId = '', userId = null }) {
  try {
    return await db.insertReturningId(
      `INSERT INTO media_scan_log (provider, instance_id, library_id, initiated_by_user_id, status, started_at)
       VALUES (?, ?, ?, ?, 'running', ?)`,
      provider,
      Number(instanceId || 0),
      String(libraryId || ''),
      userId ? Number(userId) : null,
      new Date().toISOString()
    );
  } catch {
    return null;
  }
}

async function recordScanFinish(logId, { status = 'ok', detail = '' }) {
  if (!logId) return;
  await db
    .run(
      `UPDATE media_scan_log SET status = ?, detail = ?, finished_at = ? WHERE id = ?`,
      status,
      redactSecrets(String(detail || '')).slice(0, 400),
      new Date().toISOString(),
      logId
    )
    .catch(() => {});
}

export function registerMediaCenterRoutes(app) {
  // =========================================================================
  // 1. MEDIA CENTER OVERVIEW (Health, Active Sessions, Library Stats, Jobs)
  // =========================================================================
  app.get('/api/media-center/overview', requireAuth, async (req, res, next) => {
    try {
      const liveProbe = req.query.probe !== 'false';
      const userId = req.user.id;
      const isAdmin = req.user.role === 'admin';
      const sharesDownloads = await canUseArrDownloads(req.user);

      const cachedOptionalSummary = async (svcType) => {
        const insts = await resolveInstancesForService(svcType).catch(() => []);
        if (!insts.length) return { configured: false, instances: [] };
        return {
          configured: true,
          instances: insts.map((i) => ({
            instanceId: i.id,
            name: i.name,
            ok: i.last_status !== 'error',
            version: i.server_version || '',
            latencyMs: i.last_latency_ms ?? null,
            error: i.last_error ? 'Service unavailable. An administrator can see the details.' : null,
          })),
        };
      };

      const [
        services,
        userAnime,
        availSummaryRow,
        queue,
        syncRuns,
        jobs,
        prowlarr,
        bazarr,
        seerr,
        qbittorrent,
        unindexedImports,
      ] = await Promise.all([
        collectAllServiceHealth({ includeLiveProbe: liveProbe }),
        getAllAnimeForUser(userId),
        db.get(
          `SELECT
             COUNT(*) AS total_indexed_rows,
             COUNT(DISTINCT CASE WHEN anime_id IS NOT NULL AND media_type = 'episode' AND season_number > 0 AND accessible = 1 THEN CAST(anime_id AS TEXT) || ':' || CAST(season_number AS TEXT) || ':' || CAST(episode_number AS TEXT) END) AS playable_episodes,
             COUNT(DISTINCT CASE WHEN anime_id IS NOT NULL AND media_type = 'movie' AND accessible = 1 THEN anime_id END) AS playable_movies,
             COUNT(DISTINCT CASE WHEN anime_id IS NOT NULL AND (media_type = 'special' OR season_number = 0) AND accessible = 1 THEN CAST(anime_id AS TEXT) || ':' || CAST(season_number AS TEXT) || ':' || CAST(episode_number AS TEXT) END) AS playable_specials,
             SUM(CASE WHEN anime_id IS NULL THEN 1 ELSE 0 END) AS unmatched_records,
             SUM(CASE WHEN accessible = 0 THEN 1 ELSE 0 END) AS inaccessible_records,
             SUM(CASE WHEN copy_count > 1 THEN 1 ELSE 0 END) AS duplicate_version_records
           FROM media_availability
           WHERE user_id = ? AND removed_at IS NULL`,
          userId
        ),
        getArrDownloadQueue(userId)
          .catch(() => ({ configured: false, items: [], errors: [] }))
          .then((q) => scopeQueueForUser(q, req.user)),
        getSyncRunsForUser(userId, 10),
        listJobs({ userId, limit: 30 }),
        liveProbe && isAdmin
          ? getProwlarrOverview().catch(() => ({ configured: false, instances: [] }))
          : cachedOptionalSummary('prowlarr'),
        liveProbe && isAdmin
          ? getBazarrOverview().catch(() => ({ configured: false, instances: [] }))
          : cachedOptionalSummary('bazarr'),
        liveProbe && isAdmin
          ? getSeerrOverview().catch(() => ({ configured: false, instances: [] }))
          : cachedOptionalSummary('seerr'),
        liveProbe && sharesDownloads
          ? getQbittorrentOverview().catch(() => ({ configured: false, instances: [], torrents: [] }))
          : cachedOptionalSummary('qbittorrent').then((s) => ({ ...s, torrents: [] })),
        detectUnindexedImports(userId).catch(() => []),
      ]);

      const activeSessions = [
        ...services.plex.flatMap((p) => p.activeSessions || []),
        ...services.jellyfin.flatMap((j) => j.activeSessions || []),
      ];

      const tvShows = userAnime.filter((a) => String(a.format || 'TV').toUpperCase() !== 'MOVIE');
      const movies = userAnime.filter((a) => String(a.format || '').toUpperCase() === 'MOVIE');
      const expectedEpisodes = tvShows.reduce((s, a) => s + Number(a.episodes_total || a.sonarr_episode_count || 0), 0);
      const playableEpisodes = Number(availSummaryRow?.playable_episodes || 0);
      const monitoredSeries = tvShows.filter((a) => a.sonarr_monitored).length;
      const monitoredMovies = movies.filter((a) => a.sonarr_monitored || a.radarr_movie_id).length;

      const lastSuccessByProvider = {};
      for (const run of syncRuns) {
        if (run.status === 'ok' && !lastSuccessByProvider[run.provider]) {
          lastSuccessByProvider[run.provider] = run.finished_at || run.started_at;
        }
      }

      const pendingJobs = jobs.filter((j) => ['queued', 'pending', 'running'].includes(j.status)).length;
      const failedJobs = jobs.filter((j) => ['failed', 'dead_letter'].includes(j.status)).length;
      const deadLetterJobs = jobs.filter((j) => j.status === 'dead_letter').length;

      // Non-admins never receive internal topology or other users' activity
      const sanitizeList = (list) => list.map((item) => sanitizeServiceForUser(item, req.user));
      // Torrent activity totals follow the same rule as the torrent list itself
      const qbitInstances = sanitizeList(qbittorrent.instances || []).map((q) =>
        sharesDownloads
          ? q
          : { instanceId: q.instanceId, name: q.name, ok: q.ok, version: q.version, latencyMs: q.latencyMs, error: q.error }
      );

      res.json({
        services: {
          plex: sanitizeList(services.plex),
          jellyfin: sanitizeList(services.jellyfin),
          sonarr: sanitizeList(services.sonarr),
          radarr: sanitizeList(services.radarr),
        },
        optionalServices: {
          prowlarr: { ...prowlarr, instances: sanitizeList(prowlarr.instances || []) },
          bazarr: { ...bazarr, instances: sanitizeList(bazarr.instances || []) },
          seerr: { ...seerr, instances: sanitizeList(seerr.instances || []) },
          qbittorrent: {
            ...qbittorrent,
            instances: qbitInstances,
            torrents: sharesDownloads ? qbittorrent.torrents || [] : [],
          },
        },
        activeSessions: isAdmin ? activeSessions : [],
        stats: {
          totalAnime: userAnime.length,
          totalMovies: movies.length,
          totalExpectedEpisodes: expectedEpisodes,
          availableEpisodes: playableEpisodes,
          availableMovies: Number(availSummaryRow?.playable_movies || 0),
          missingEpisodes: Math.max(0, expectedEpisodes - playableEpisodes),
          monitoredSeries,
          monitoredMovies,
          activeDownloads: (queue.items || []).filter((q) => ['downloading', 'queued'].includes(q.status)).length,
          stalledDownloads: (queue.items || []).filter((q) => q.stalled).length,
          failedDownloads: (queue.items || []).filter((q) => q.status === 'failed').length,
          pendingImports: (queue.items || []).filter((q) => q.pendingImport).length,
          unindexedImports: unindexedImports.length,
          unmatchedRecords: Number(availSummaryRow?.unmatched_records || 0),
          inaccessibleRecords: Number(availSummaryRow?.inaccessible_records || 0),
          duplicateMediaRecords: Number(availSummaryRow?.duplicate_version_records || 0),
          pendingJobs,
          failedJobs,
          deadLetterJobs,
        },
        lastSuccessByProvider,
      });
    } catch (err) {
      next(err);
    }
  });

  // =========================================================================
  // 2. LIBRARIES (Discovered Libraries, Indexed Inventory, Issues, Scans)
  // =========================================================================
  app.get('/api/media-center/libraries', requireAuth, async (req, res, next) => {
    try {
      const userId = req.user.id;
      const [plexInsts, jfInsts, indexedRows, removedRows, uncertain] = await Promise.all([
        resolveInstancesForService('plex'),
        resolveInstancesForService('jellyfin'),
        db.all(
          `SELECT ma.*, a.title AS anime_title, a.poster_url
           FROM media_availability ma
           LEFT JOIN anime a ON a.id = ma.anime_id
           WHERE ma.user_id = ? AND ma.removed_at IS NULL
           ORDER BY ma.updated_at DESC
           LIMIT 500`,
          userId
        ),
        db.all(
          `SELECT ma.*, a.title AS anime_title
           FROM media_availability ma
           LEFT JOIN anime a ON a.id = ma.anime_id
           WHERE ma.user_id = ? AND ma.removed_at IS NOT NULL
           ORDER BY ma.removed_at DESC
           LIMIT 100`,
          userId
        ),
        listUncertainMatches(userId, 'pending'),
      ]);

      const [plexDiags, jfDiags] = await Promise.all([
        Promise.all(plexInsts.map((i) => getPlexServerDiagnostics(i))),
        Promise.all(jfInsts.map((i) => getJellyfinServerDiagnostics(i))),
      ]);

      const hydrateRow = (r) => ({
        ...r,
        id: Number(r.id),
        anime_id: r.anime_id ? Number(r.anime_id) : null,
        accessible: Boolean(r.accessible),
        copy_count: Number(r.copy_count || 1),
        audio_codecs: safeJsonParse(r.audio_codecs_json, []),
        audio_languages: safeJsonParse(r.audio_languages_json, []),
        subtitle_languages: safeJsonParse(r.subtitle_languages_json, []),
      });

      const hydrated = indexedRows.map(hydrateRow);
      const unmatched = hydrated.filter((r) => !r.anime_id);
      const inaccessible = hydrated.filter((r) => !r.accessible);
      const duplicates = hydrated.filter((r) => r.copy_count > 1);

      const cleanDiag = (d) => sanitizeServiceForUser(d, req.user);

      res.json({
        servers: [...plexDiags.map(cleanDiag), ...jfDiags.map(cleanDiag)],
        summary: {
          totalIndexed: hydrated.length,
          unmatchedCount: unmatched.length,
          inaccessibleCount: inaccessible.length,
          duplicateCount: duplicates.length,
          removedCount: removedRows.length,
          uncertainCount: uncertain.length,
        },
        recentIndexed: hydrated.slice(0, 60),
        unmatched: unmatched.slice(0, 80),
        inaccessible: inaccessible.slice(0, 80),
        duplicates: duplicates.slice(0, 80),
        removed: removedRows.map(hydrateRow),
        uncertainMatches: uncertain,
      });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/media-center/libraries/scan', requireAuth, async (req, res) => {
    const provider = String(req.body?.provider || 'all').toLowerCase();
    const instanceId = req.body?.instanceId !== undefined && req.body?.instanceId !== null ? Number(req.body.instanceId) : 0;
    const libraryId = String(req.body?.libraryId || '');

    // Restrict expensive global library scans to administrators
    if ((provider === 'all' || !libraryId) && req.user.role !== 'admin') {
      return res.status(403).json({
        ok: false,
        error: 'Only administrators can trigger global or full-server library scans.',
      });
    }

    if (!['plex', 'jellyfin', 'all'].includes(provider)) {
      return res.status(400).json({ error: 'Provider must be plex, jellyfin, or all.' });
    }

    const guard = await checkScanCooldown(provider, instanceId, libraryId);
    if (!guard.allowed) {
      if (guard.retryAfterSec) res.setHeader('Retry-After', String(guard.retryAfterSec));
      return res.status(guard.status || 429).json({ ok: false, error: guard.error });
    }

    activeLibraryScans.add(guard.lockKey);
    const logId = await recordScanStart({ provider, instanceId, libraryId, userId: req.user.id });
    try {
      if (provider === 'all') {
        const result = await triggerMediaServerRefresh({ userId: req.user.id });
        await recordScanFinish(logId, { status: 'ok', detail: (result.triggered || []).join(', ') });
        return res.json({ ok: true, ...result });
      }
      if (provider === 'plex') {
        const insts = await resolveInstancesForService('plex', {
          instanceId: req.body?.instanceId !== undefined ? Number(req.body.instanceId) : null,
        });
        const inst = insts[0];
        if (!inst) {
          await recordScanFinish(logId, { status: 'error', detail: 'Plex server not found' });
          return res.status(400).json({ error: 'Plex server not found.' });
        }
        const result = await refreshPlexLibrarySection({
          url: inst.url,
          token: inst.secret,
          sectionId: libraryId || inst.config?.sectionId || '',
          allowInsecureTls: inst.allow_insecure_tls,
          userId: req.user.id,
          instanceId: inst.id,
        });
        await recordScanFinish(logId, { status: 'ok', detail: `Refreshed Plex ${inst.name}` });
        return res.json(result);
      }
      const insts = await resolveInstancesForService('jellyfin', {
        instanceId: req.body?.instanceId !== undefined ? Number(req.body.instanceId) : null,
      });
      const inst = insts[0];
      if (!inst) {
        await recordScanFinish(logId, { status: 'error', detail: 'Jellyfin server not found' });
        return res.status(400).json({ error: 'Jellyfin server not found.' });
      }
      const result = await refreshJellyfinLibrary({
        url: inst.url,
        apiKey: inst.secret,
        libraryId: libraryId || inst.config?.libraryId || '',
        allowInsecureTls: inst.allow_insecure_tls,
        userId: req.user.id,
        instanceId: inst.id,
      });
      await recordScanFinish(logId, { status: 'ok', detail: `Refreshed Jellyfin ${inst.name}` });
      return res.json(result);
    } catch (err) {
      const msg = redactSecrets(err.message);
      await recordScanFinish(logId, { status: 'error', detail: msg });
      res.status(400).json({ ok: false, error: msg });
    } finally {
      activeLibraryScans.delete(guard.lockKey);
    }
  });

  // =========================================================================
  // 3. UNIFIED 7-STATE ANIME AVAILABILITY, ARR SETTINGS & WATCH-STATE SYNC
  // =========================================================================
  app.get('/api/anime/:id/availability', requireAuth, async (req, res, next) => {
    try {
      const anime = await getAnimeByIdForUser(Number(req.params.id), req.user.id);
      if (!anime) return res.status(404).json({ error: 'Anime not found' });

      const includeArr = req.query.includeArr !== 'false';
      const [arrDetails, queue, episodesProgress] = await Promise.all([
        includeArr ? getArrDetailsForAnime(anime).catch(() => null) : Promise.resolve(null),
        getArrDownloadQueue(req.user.id)
          .catch(() => ({ items: [] }))
          .then((q) => scopeQueueForUser(q, req.user)),
        db.all('SELECT * FROM episodes_progress WHERE anime_id = ?', anime.id),
      ]);

      const availability = await buildUnifiedAnimeAvailability(req.user.id, anime, {
        arrDetails,
        activeDownloads: queue.items || [],
        episodesProgress,
      });

      res.json({
        ok: true,
        availability,
        arr: sanitizeArrDetailsForUser(arrDetails, req.user),
      });
    } catch (err) {
      next(err);
    }
  });

  app.put('/api/anime/:id/arr-settings', requireAuth, async (req, res) => {
    try {
      if (!(await canUseArrDownloads(req.user))) {
        return res.status(403).json({ error: 'Admin has restricted Sonarr/Radarr acquisition controls.' });
      }
      const anime = await getAnimeByIdForUser(Number(req.params.id), req.user.id);
      if (!anime) return res.status(404).json({ error: 'Anime not found' });
      const result = await updateArrItemSettings(anime, {
        qualityProfileId: req.body?.qualityProfileId ?? null,
        rootFolderPath: req.body?.rootFolderPath ?? null,
        monitored: req.body?.monitored,
        monitoringStrategy: req.body?.monitoringStrategy ?? null,
        instanceId: req.body?.instanceId ?? null,
      });
      res.json(result);
    } catch (err) {
      res.status(400).json({ ok: false, error: redactSecrets(err.message) });
    }
  });

  app.post('/api/anime/:id/sync-watch-state', requireAuth, async (req, res) => {
    try {
      const anime = await getAnimeByIdForUser(Number(req.params.id), req.user.id);
      if (!anime) return res.status(404).json({ error: 'Anime not found' });
      const results = {};
      if (anime.plex_rating_key) {
        results.plex = await scrobblePlexProgress(anime, Number(anime.episodes_watched || 0));
      }
      if (anime.jellyfin_item_id) {
        results.jellyfin = await scrobbleJellyfinProgress(anime, Number(anime.episodes_watched || 0), req.user.id);
      }
      res.json({ ok: true, animeId: anime.id, results });
    } catch (err) {
      res.status(400).json({ ok: false, error: redactSecrets(err.message) });
    }
  });

  // =========================================================================
  // 4. ACQUISITION OVERVIEW, BULK OPERATIONS, AUTO-SELECT & QUALITY UPGRADES
  // =========================================================================
  app.get('/api/media-center/acquisition', requireAuth, async (req, res, next) => {
    try {
      const userId = req.user.id;
      const [userAnime, queue, unindexedImports, upgrades, indexedRows] = await Promise.all([
        getAllAnimeForUser(userId),
        getArrDownloadQueue(userId)
          .catch(() => ({ items: [] }))
          .then((q) => scopeQueueForUser(q, req.user)),
        detectUnindexedImports(userId).catch(() => []),
        detectQualityUpgrades(userId, { isAdmin: req.user.role === 'admin' }).catch(() => []),
        db.all(
          `SELECT anime_id, media_type, COUNT(DISTINCT season_number || ':' || episode_number) AS playable_cnt
           FROM media_availability
           WHERE user_id = ? AND anime_id IS NOT NULL AND removed_at IS NULL AND accessible = 1
           GROUP BY anime_id, media_type`,
          userId
        ),
      ]);

      const playableMap = new Map();
      for (const r of indexedRows) {
        const key = Number(r.anime_id);
        playableMap.set(key, (playableMap.get(key) || 0) + Number(r.playable_cnt || 0));
      }

      const missingAnime = [];
      const missingMovies = [];
      const missingOvasSpecials = [];

      for (const a of userAnime) {
        const fmt = String(a.format || 'TV').toUpperCase();
        const expected = fmt === 'MOVIE' ? 1 : Number(a.episodes_total || a.sonarr_episode_count || 0);
        const playable = playableMap.get(Number(a.id)) || 0;
        const missing = Math.max(0, expected - playable);
        if (missing <= 0 && (a.plex_available || a.jellyfin_available)) continue;
        if (missing === 0 && expected === 0 && (a.plex_available || a.jellyfin_available)) continue;

        const item = {
          animeId: a.id,
          title: a.title,
          posterUrl: a.poster_url,
          format: fmt,
          watchStatus: a.watch_status,
          monitored: Boolean(a.sonarr_monitored),
          arrStatus: a.arr_status,
          expectedCount: expected,
          playableCount: playable,
          missingCount: missing || (expected === 0 ? 1 : 0),
          sonarrSeriesId: a.sonarr_series_id,
          radarrMovieId: a.radarr_movie_id,
        };
        if (fmt === 'MOVIE') missingMovies.push(item);
        else if (['OVA', 'ONA', 'SPECIAL'].includes(fmt)) missingOvasSpecials.push(item);
        else missingAnime.push(item);
      }

      res.json({
        summary: {
          missingSeriesCount: missingAnime.length,
          missingMoviesCount: missingMovies.length,
          missingOvasSpecialsCount: missingOvasSpecials.length,
          activeDownloadsCount: (queue.items || []).filter((q) => ['downloading', 'queued'].includes(q.status)).length,
          failedDownloadsCount: (queue.items || []).filter((q) => q.status === 'failed').length,
          pendingImportsCount: (queue.items || []).filter((q) => q.pendingImport).length,
          unindexedImportsCount: unindexedImports.length,
          recommendedUpgradesCount: upgrades.length,
        },
        missingSeries: missingAnime.slice(0, 80),
        missingMovies: missingMovies.slice(0, 60),
        missingOvasSpecials: missingOvasSpecials.slice(0, 60),
        unindexedImports,
        recommendedUpgrades: upgrades.slice(0, 60),
      });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/media-center/acquisition/bulk', requireAuth, async (req, res) => {
    try {
      if (!(await canUseArrDownloads(req.user))) {
        return res.status(403).json({ error: 'Admin has restricted Sonarr/Radarr bulk operations.' });
      }
      const result = await executeBulkArrOperation(req.user.id, req.body || {});
      res.json(result);
    } catch (err) {
      res.status(400).json({ ok: false, error: redactSecrets(err.message) });
    }
  });

  app.post('/api/media-center/releases/auto-select', requireAuth, async (req, res) => {
    try {
      if (!(await canUseArrDownloads(req.user))) {
        return res.status(403).json({ error: 'Admin has restricted Sonarr/Radarr acquisition controls.' });
      }
      const anime = await getAnimeByIdForUser(Number(req.body?.animeId), req.user.id);
      if (!anime) return res.status(404).json({ error: 'Anime not found' });
      const result = await autoSelectAndGrabBestRelease(anime, {
        seasonNumber: req.body?.seasonNumber ?? null,
        episodeId: req.body?.episodeId ?? null,
        dryRun: Boolean(req.body?.dryRun),
        instanceId: req.body?.instanceId ?? null,
      });
      res.json(result);
    } catch (err) {
      res.status(400).json({ ok: false, error: redactSecrets(err.message) });
    }
  });

  // =========================================================================
  // 5. DOWNLOADS (Queue, History, Retry Failed, qBittorrent Controls)
  // =========================================================================
  app.get('/api/media-center/downloads', requireAuth, async (req, res, next) => {
    try {
      const bypassCache = req.query.fresh === 'true';
      const shared = await canUseArrDownloads(req.user);
      // Restricted users never trigger the global history/torrent fetches at all
      const [queue, history, qbit] = await Promise.all([
        getArrDownloadQueue(req.user.id, { bypassCache })
          .catch(() => ({ configured: false, items: [], errors: [] }))
          .then((q) => scopeQueueForUser(q, req.user)),
        shared
          ? getArrDownloadHistory({ pageSize: Number(req.query.historyLimit || 40) }).catch(() => ({ records: [], errors: [] }))
          : { records: [], errors: [] },
        shared
          ? getQbittorrentOverview().catch(() => ({ configured: false, instances: [], torrents: [] }))
          : { configured: false, instances: [], torrents: [] },
      ]);

      res.json({
        restricted: !shared,
        queue,
        history: history.records,
        historyErrors: history.errors,
        qbittorrent: {
          configured: qbit.configured,
          torrents: qbit.torrents || [],
        },
      });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/media-center/downloads/retry', requireAuth, async (req, res) => {
    try {
      if (!(await canUseArrDownloads(req.user))) {
        return res.status(403).json({ error: 'Admin has restricted download retry operations.' });
      }
      const { service, queueId, seriesId, seasonNumber, episodeId, movieId, instanceId } = req.body || {};
      const result = await retryFailedArrDownload(service, queueId, {
        seriesId,
        seasonNumber,
        episodeId,
        movieId,
        instanceId,
        userId: req.user.id,
      });
      res.json(result);
    } catch (err) {
      res.status(400).json({ ok: false, error: redactSecrets(err.message) });
    }
  });

  app.post('/api/media-center/downloads/qbit/:hash/:action', requireAdmin, async (req, res) => {
    try {
      const result = await controlQbittorrentTorrent(req.params.hash, req.params.action, {
        instanceId: req.body?.instanceId ?? null,
        userId: req.user.id,
      });
      res.json(result);
    } catch (err) {
      res.status(400).json({ ok: false, error: redactSecrets(err.message) });
    }
  });

  // =========================================================================
  // 6. SYNCHRONIZATION ENGINE (Cursors, Runs, Dead-Letter, Targeted Sync)
  // =========================================================================
  app.get('/api/media-center/sync', requireAuth, async (req, res, next) => {
    try {
      const userId = req.user.id;
      const [cursors, runs, links, jobs, uncertain] = await Promise.all([
        listSyncCursors(userId),
        getSyncRunsForUser(userId, 30),
        getAllUserMediaServerLinks(userId),
        listJobs({ userId, limit: 40 }),
        listUncertainMatches(userId, 'pending'),
      ]);

      res.json({
        cursors,
        runs,
        links,
        deadLetterJobs: jobs.filter((j) => j.status === 'dead_letter' || j.status === 'failed'),
        activeJobs: jobs.filter((j) => ['queued', 'pending', 'running'].includes(j.status)),
        uncertainMatches: uncertain,
      });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/media-center/sync/run', requireAuth, async (req, res) => {
    try {
      const provider = String(req.body?.provider || 'all').toLowerCase();
      const dryRun = Boolean(req.body?.dryRun);
      const instanceId = req.body?.instanceId !== undefined && req.body?.instanceId !== null ? Number(req.body.instanceId) : null;
      const results = {};

      if (provider === 'plex' || provider === 'all') {
        try {
          results.plex = await syncPlexForUser(req.user.id, { triggerType: 'manual', dryRun, instanceId });
        } catch (err) {
          results.plex = { ok: false, error: redactSecrets(err.message) };
          if (provider === 'plex') return res.status(400).json(results.plex);
        }
      }
      if (provider === 'jellyfin' || provider === 'all') {
        try {
          results.jellyfin = await syncJellyfinForUser(req.user.id, { triggerType: 'manual', dryRun, instanceId });
        } catch (err) {
          results.jellyfin = { ok: false, error: redactSecrets(err.message) };
          if (provider === 'jellyfin') return res.status(400).json(results.jellyfin);
        }
      }
      res.json({ ok: true, dryRun, results });
    } catch (err) {
      res.status(400).json({ ok: false, error: redactSecrets(err.message) });
    }
  });

  app.post('/api/media-center/jobs/:id/retry', requireAuth, async (req, res) => {
    try {
      const job = await retryJobById(Number(req.params.id), {
        userId: req.user.id,
        isAdmin: req.user.role === 'admin',
      });
      if (!job) return res.status(404).json({ error: 'Job not found or not retryable.' });
      triggerWorkerNow();
      res.json({ ok: true, job });
    } catch (err) {
      res.status(400).json({ error: redactSecrets(err.message) });
    }
  });

  // =========================================================================
  // 7. ACTIVITY TIMELINE & DIAGNOSTICS (Including Redacted Export)
  // =========================================================================
  app.get('/api/media-center/activity', requireAuth, async (req, res, next) => {
    try {
      const items = await getMediaActivityLog(req.user.id, {
        limit: Number(req.query.limit || 60),
        eventType: req.query.eventType ? String(req.query.eventType) : null,
        provider: req.query.provider ? String(req.query.provider) : null,
        includeGlobal: req.user.role === 'admin',
      });
      res.json({ items });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/media-center/diagnostics', requireAuth, async (req, res, next) => {
    try {
      const userId = req.user.id;
      const isAdmin = req.user.role === 'admin';
      const [services, userAnime, unindexedImports, uncertainMatches, cursors, recentErrors, settings] =
        await Promise.all([
          collectAllServiceHealth({ includeLiveProbe: true }),
          getAllAnimeForUser(userId),
          detectUnindexedImports(userId).catch(() => []),
          listUncertainMatches(userId, 'pending'),
          listSyncCursors(userId),
          db.all(
            isAdmin
              ? `SELECT * FROM media_activity_log
                 WHERE (user_id = ? OR user_id IS NULL) AND severity IN ('error', 'warning')
                 ORDER BY id DESC LIMIT 30`
              : `SELECT * FROM media_activity_log
                 WHERE user_id = ? AND severity IN ('error', 'warning')
                 ORDER BY id DESC LIMIT 30`,
            userId
          ),
          getIntegrationSettings(),
        ]);

      const duplicateAnime = detectDuplicateAnimeInLibrary(userAnime);
      const webhookStatus = {
        plexConfigured: Boolean(settings.plex_webhook_secret),
        jellyfinConfigured: Boolean(settings.jellyfin_webhook_secret),
        embyConfigured: Boolean(settings.emby_webhook_secret),
      };

      const sanitize = (list) => list.map((i) => sanitizeServiceForUser(i, req.user));

      res.json({
        generatedAt: new Date().toISOString(),
        services: {
          plex: sanitize(services.plex),
          jellyfin: sanitize(services.jellyfin),
          sonarr: sanitize(services.sonarr),
          radarr: sanitize(services.radarr),
        },
        webhooks: webhookStatus,
        unindexedImports,
        duplicateAnime,
        uncertainMatchesCount: uncertainMatches.length,
        syncCursors: cursors,
        recentErrors: recentErrors.map((e) => ({
          ...e,
          detail: redactSecrets(e.detail),
        })),
      });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/media-center/diagnostics/export', requireAdmin, async (req, res, next) => {
    try {
      const userId = req.user.id;
      const [services, cursors, activity, unindexedImports, userAnime] = await Promise.all([
        collectAllServiceHealth({ includeLiveProbe: true }),
        listSyncCursors(userId),
        getMediaActivityLog(userId, { limit: 150, includeGlobal: true }),
        detectUnindexedImports(userId).catch(() => []),
        getAllAnimeForUser(userId),
      ]);

      const report = {
        exportedAt: new Date().toISOString(),
        redacted: true,
        services,
        syncCursors: cursors,
        unindexedImports,
        duplicateAnime: detectDuplicateAnimeInLibrary(userAnime),
        recentActivity: activity,
      };
      // Double-pass redaction across serialized JSON so no token or API key can EVER leak
      const safeJson = redactSecrets(JSON.stringify(report, null, 2));
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="moonlit-media-diagnostics.json"');
      res.send(safeJson);
    } catch (err) {
      next(err);
    }
  });

  // =========================================================================
  // 8. OPTIONAL INTEGRATIONS (PROWLARR, BAZARR, SEERR, QBITTORRENT)
  // =========================================================================
  app.post('/api/integrations/prowlarr/test', requireAdmin, async (req, res) => {
    try {
      const saved = await getIntegrationSettings();
      const result = await testProwlarrConnection({
        url: req.body?.url || saved.prowlarr_url,
        apiKey: req.body?.apiKey || saved.prowlarr_api_key,
        allowInsecureTls: Boolean(req.body?.allowInsecureTls ?? saved.prowlarr_allow_insecure_tls === 'true'),
      });
      res.json(result);
    } catch (err) {
      res.status(400).json({ ok: false, error: redactSecrets(err.message) });
    }
  });

  app.post('/api/integrations/prowlarr/sync', requireAdmin, async (req, res) => {
    try {
      const result = await triggerProwlarrSync({ instanceId: req.body?.instanceId ?? null, userId: req.user.id });
      res.json(result);
    } catch (err) {
      res.status(400).json({ ok: false, error: redactSecrets(err.message) });
    }
  });

  app.post('/api/integrations/bazarr/test', requireAdmin, async (req, res) => {
    try {
      const saved = await getIntegrationSettings();
      const result = await testBazarrConnection({
        url: req.body?.url || saved.bazarr_url,
        apiKey: req.body?.apiKey || saved.bazarr_api_key,
        allowInsecureTls: Boolean(req.body?.allowInsecureTls ?? saved.bazarr_allow_insecure_tls === 'true'),
      });
      res.json(result);
    } catch (err) {
      res.status(400).json({ ok: false, error: redactSecrets(err.message) });
    }
  });

  app.post('/api/integrations/seerr/test', requireAdmin, async (req, res) => {
    try {
      const saved = await getIntegrationSettings();
      const result = await testSeerrConnection({
        url: req.body?.url || saved.seerr_url,
        apiKey: req.body?.apiKey || saved.seerr_api_key,
        allowInsecureTls: Boolean(req.body?.allowInsecureTls ?? saved.seerr_allow_insecure_tls === 'true'),
      });
      res.json(result);
    } catch (err) {
      res.status(400).json({ ok: false, error: redactSecrets(err.message) });
    }
  });

  app.post('/api/integrations/seerr/requests/:id/:action', requireAdmin, async (req, res) => {
    try {
      const result = await updateSeerrRequestStatus(req.params.id, req.params.action, {
        instanceId: req.body?.instanceId ?? null,
        userId: req.user.id,
      });
      res.json(result);
    } catch (err) {
      res.status(400).json({ ok: false, error: redactSecrets(err.message) });
    }
  });

  app.post('/api/integrations/qbittorrent/test', requireAdmin, async (req, res) => {
    try {
      const saved = await getIntegrationSettings();
      const result = await testQbittorrentConnection({
        url: req.body?.url || saved.qbittorrent_url,
        username: req.body?.username ?? saved.qbittorrent_username ?? 'admin',
        password: req.body?.password ?? saved.qbittorrent_password ?? '',
        allowInsecureTls: Boolean(req.body?.allowInsecureTls ?? saved.qbittorrent_allow_insecure_tls === 'true'),
      });
      res.json(result);
    } catch (err) {
      res.status(400).json({ ok: false, error: redactSecrets(err.message) });
    }
  });
}
