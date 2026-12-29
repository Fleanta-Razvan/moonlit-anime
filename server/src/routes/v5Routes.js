import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import multer from 'multer';
import db, {
  DATA_DIR,
  getAllAnimeForUser,
  getAnimeByIdForUser,
  getAppConfig,
  setAppConfig,
  getIntegrationSettings,
  getSyncRunsForUser,
  getAllUserMediaServerLinks,
  upsertUserMediaServerLink,
} from '../db.js';
import {
  requireAuth,
  requireAdmin,
  hydrateUserProfile,
  normalizeProfileMeta,
  listUserSessions,
  revokeSessionByPrefix,
  revokeOtherUserSessions,
} from '../auth.js';
import { enqueueJob, listJobs, getJobById, retryJobById, cancelJobById } from '../jobs/queue.js';
import { validateOutboundUrl, checkAndRecordWebhookReplay, timingSafeCompare } from '../security.js';
import { triggerWorkerNow } from '../jobs/worker.js';
import { getMetadataCacheHealth } from '../metadata/cache.js';
import {
  resolveOrCreateCanonicalIdentity,
  getEpisodeMappingsForCanonical,
  generateEpisodeMappings,
  saveManualCanonicalOverride,
  saveManualEpisodeMapping,
  saveUserCanonicalOverride,
  saveUserEpisodeMappingOverride,
} from '../mapping/canonical.js';
import {
  handlePlexWebhook,
  getLivePlexWatchlist,
  pushAllWatchProgressToPlex,
  syncPlexForUser,
} from '../integrations/plex.js';
import {
  testJellyfinConnection,
  syncJellyfinForUser,
  getUnimportedJellyfinItems,
  importJellyfinItems,
  handleJellyfinWebhook,
  buildJellyfinDeepLink,
} from '../integrations/jellyfin.js';
import { getWatchHistoryForAnime } from '../integrations/mediaSync.js';
import {
  getArrDetailsForAnime,
  requestAnimeViaArr,
  toggleSonarrEpisodeMonitoring,
  searchArrReleases,
  grabArrRelease,
  getArrDownloadQueue,
  syncArrStatusForUser,
} from '../integrations/arr.js';
import { getSeasonalChartWithStatus } from '../airing.js';
import {
  getRatingTemplatesForUser,
  createRatingTemplate,
  updateRatingTemplate,
  deleteRatingTemplate,
  getAnimeSubRatings,
  saveAnimeSubRatings,
} from '../ratings/templates.js';
import {
  getWatchSessionsForAnime,
  startRewatchSession,
  updateWatchSession,
  deleteWatchSession,
} from '../rewatches/sessions.js';
import { getEmbeddingEngineStatus } from '../ai/embeddings.js';
import { getUserTasteProfile, saveUserTasteProfile } from '../ai/tasteProfile.js';
import {
  recordRecommendationFeedback,
  deleteRecommendationFeedback,
  resetRecommendationLearning,
  getRecommendationFeedbackForUser,
  FEEDBACK_REASON_CODES,
  FEEDBACK_WEIGHTS,
} from '../ai/recommender.js';
import { previewImport, executeImport, fetchAniListPublicList } from '../importers/index.js';
import { emitAppEvent } from '../events/bus.js';
import { buildLosslessExportJson, buildLosslessCsvZip } from '../exporters.js';
import { canUseArrDownloads, scopeQueueForUser, sanitizeArrDetailsForUser } from '../visibility.js';

const AVATARS_DIR = path.join(DATA_DIR, 'avatars');
if (!fs.existsSync(AVATARS_DIR)) {
  fs.mkdirSync(AVATARS_DIR, { recursive: true });
}

const avatarUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
});

const importUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 25 * 1024 * 1024 },
});

const webhookUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 2 * 1024 * 1024 },
});

/**
 * Validates actual image magic bytes (never trusts client MIME or filename extension).
 */
function detectSafeImageFormat(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 12) return null;
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    return { ext: 'png', mime: 'image/png' };
  }
  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return { ext: 'jpg', mime: 'image/jpeg' };
  }
  // GIF: GIF87a / GIF89a
  if (buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x38) {
    return { ext: 'gif', mime: 'image/gif' };
  }
  // WebP: RIFF....WEBP
  if (
    buf.toString('ascii', 0, 4) === 'RIFF' &&
    buf.toString('ascii', 8, 12) === 'WEBP'
  ) {
    return { ext: 'webp', mime: 'image/webp' };
  }
  return null;
}

export function registerV5Routes(app) {
  // =========================================================================
  // 1. PROFILE, AVATAR UPLOAD & ACCOUNT SECURITY
  // =========================================================================

  app.get('/api/profile', requireAuth, async (req, res, next) => {
    try {
      const row = await db.get('SELECT * FROM users WHERE id = ?', req.user.id);
      const counts = await db.get(
        `SELECT
           COUNT(*) AS total,
           SUM(CASE WHEN watch_status = 'completed' THEN 1 ELSE 0 END) AS completed,
           SUM(CASE WHEN watch_status = 'watching' THEN 1 ELSE 0 END) AS watching,
           SUM(COALESCE(episodes_watched, 0)) AS episodes_watched,
           SUM(COALESCE(rewatch_count, 0)) AS total_rewatches
         FROM anime WHERE user_id = ?`,
        req.user.id
      );
      res.json({
        profile: hydrateUserProfile(row),
        stats: {
          total: Number(counts?.total || 0),
          completed: Number(counts?.completed || 0),
          watching: Number(counts?.watching || 0),
          episodes_watched: Number(counts?.episodes_watched || 0),
          total_rewatches: Number(counts?.total_rewatches || 0),
        },
        allowNonAdminArr: (await getAppConfig('allow_non_admin_arr', 'false')) === 'true',
      });
    } catch (err) {
      next(err);
    }
  });

  app.put('/api/profile', requireAuth, async (req, res, next) => {
    try {
      const b = req.body || {};
      const existing = await db.get('SELECT * FROM users WHERE id = ?', req.user.id);
      if (!existing) return res.status(404).json({ error: 'User not found' });

      let nextUsername = existing.username;
      if (b.username !== undefined && String(b.username).trim().toLowerCase() !== existing.username) {
        const cleanUser = String(b.username).trim().toLowerCase();
        if (!/^[a-z0-9._-]{3,32}$/.test(cleanUser)) {
          return res.status(400).json({ error: 'Username must be 3–32 characters (letters, numbers, ".", "_", or "-").' });
        }
        const conflict = await db.get('SELECT id FROM users WHERE username = ? AND id != ?', cleanUser, req.user.id);
        if (conflict) {
          return res.status(409).json({ error: 'That username is already taken.' });
        }
        nextUsername = cleanUser;
      }

      const nextDisplay =
        b.display_name !== undefined
          ? String(b.display_name).trim().slice(0, 48) || nextUsername
          : existing.display_name;
      const nextBio = b.bio !== undefined ? String(b.bio).trim().slice(0, 400) : existing.bio || '';
      const allowedThemes = ['midnight', 'obsidian', 'aurora', 'slate', 'sakura', 'light'];
      const nextTheme = allowedThemes.includes(b.profile_theme) ? b.profile_theme : existing.profile_theme || 'midnight';
      const allowedAccents = ['violet', 'sky', 'emerald', 'rose', 'amber', 'crimson', 'indigo'];
      const nextAccent = allowedAccents.includes(b.accent_color) ? b.accent_color : existing.accent_color || 'violet';
      const nextLang = b.language !== undefined ? String(b.language).trim().slice(0, 16) || 'en' : existing.language || 'en';
      const nextTz = b.timezone !== undefined ? String(b.timezone).trim().slice(0, 64) || 'UTC' : existing.timezone || 'UTC';

      const displayPrefs =
        b.display_prefs !== undefined && typeof b.display_prefs === 'object'
          ? JSON.stringify(b.display_prefs)
          : existing.display_prefs || '{}';
      const privacyPrefs =
        b.privacy_prefs !== undefined && typeof b.privacy_prefs === 'object'
          ? JSON.stringify(b.privacy_prefs)
          : existing.privacy_prefs || '{}';
      const notificationPrefs =
        b.notification_prefs !== undefined && typeof b.notification_prefs === 'object'
          ? JSON.stringify(b.notification_prefs)
          : existing.notification_prefs || '{}';

      let profileMetaJson = existing.profile_meta_json || '{}';
      if (b.profile_meta !== undefined && typeof b.profile_meta === 'object' && b.profile_meta !== null) {
        let existingMeta = {};
        try {
          existingMeta = JSON.parse(existing.profile_meta_json || '{}');
        } catch {
          existingMeta = {};
        }
        const merged = normalizeProfileMeta({ ...existingMeta, ...b.profile_meta });
        // Enforce ownership on banner_anime_id & pinned_anime_ids so users cannot reference other users' anime rows
        if (merged.banner_anime_id) {
          const ownedBanner = await db.get(
            'SELECT id FROM anime WHERE id = ? AND user_id = ?',
            merged.banner_anime_id,
            req.user.id
          );
          if (!ownedBanner) merged.banner_anime_id = null;
        }
        if (merged.pinned_anime_ids.length > 0) {
          const ownedRows = await db.all(
            `SELECT id FROM anime WHERE user_id = ?`,
            req.user.id
          );
          const ownedSet = new Set(ownedRows.map((r) => Number(r.id)));
          merged.pinned_anime_ids = merged.pinned_anime_ids.filter((id) => ownedSet.has(id));
        }
        profileMetaJson = JSON.stringify(merged);
      }

      await db.run(
        `UPDATE users SET
           username = @username,
           display_name = @display_name,
           bio = @bio,
           profile_theme = @profile_theme,
           accent_color = @accent_color,
           language = @language,
           timezone = @timezone,
           display_prefs = @display_prefs,
           privacy_prefs = @privacy_prefs,
           notification_prefs = @notification_prefs,
           profile_meta_json = @profile_meta_json,
           updated_at = datetime('now')
         WHERE id = @id`,
        {
          id: req.user.id,
          username: nextUsername,
          display_name: nextDisplay,
          bio: nextBio,
          profile_theme: nextTheme,
          accent_color: nextAccent,
          language: nextLang,
          timezone: nextTz,
          display_prefs: displayPrefs,
          privacy_prefs: privacyPrefs,
          notification_prefs: notificationPrefs,
          profile_meta_json: profileMetaJson,
        }
      );

      const updated = await db.get('SELECT * FROM users WHERE id = ?', req.user.id);
      res.json({ ok: true, profile: hydrateUserProfile(updated) });
    } catch (err) {
      next(err);
    }
  });

  app.post(
    '/api/profile/avatar',
    requireAuth,
    (req, res, next) => {
      avatarUpload.single('avatar')(req, res, (err) => {
        if (!err) return next();
        if (err.code === 'LIMIT_FILE_SIZE') {
          return res.status(413).json({
            error: 'Image exceeds the 5 MB upload limit even after compression. Try a smaller photo.',
          });
        }
        return res.status(400).json({ error: err.message || 'Avatar upload failed.' });
      });
    },
    async (req, res, next) => {
    try {
      if (!req.file?.buffer) {
        return res.status(400).json({ error: 'No image file provided.' });
      }
      const detected = detectSafeImageFormat(req.file.buffer);
      if (!detected) {
        return res.status(400).json({ error: 'Unsupported or invalid image file. Use PNG, JPEG, WebP, or GIF (max 5 MB).' });
      }

      const existing = await db.get('SELECT avatar_path FROM users WHERE id = ?', req.user.id);
      const filename = `u${req.user.id}-${crypto.randomBytes(12).toString('hex')}.${detected.ext}`;
      const fullPath = path.join(AVATARS_DIR, filename);
      fs.writeFileSync(fullPath, req.file.buffer);

      // Clean up previous avatar safely
      if (existing?.avatar_path) {
        const oldSafe = path.basename(existing.avatar_path);
        const oldFull = path.join(AVATARS_DIR, oldSafe);
        if (fs.existsSync(oldFull)) {
          try {
            fs.unlinkSync(oldFull);
          } catch {
            // ignore cleanup failure
          }
        }
      }

      const stamp = new Date().toISOString();
      await db.run(
        `UPDATE users SET avatar_path = ?, avatar_updated_at = ?, updated_at = datetime('now') WHERE id = ?`,
        filename,
        stamp,
        req.user.id
      );

      const updated = await db.get('SELECT * FROM users WHERE id = ?', req.user.id);
      res.json({ ok: true, profile: hydrateUserProfile(updated) });
    } catch (err) {
      next(err);
    }
  });

  app.delete('/api/profile/avatar', requireAuth, async (req, res, next) => {
    try {
      const existing = await db.get('SELECT avatar_path FROM users WHERE id = ?', req.user.id);
      if (existing?.avatar_path) {
        const oldFull = path.join(AVATARS_DIR, path.basename(existing.avatar_path));
        if (fs.existsSync(oldFull)) {
          try {
            fs.unlinkSync(oldFull);
          } catch {}
        }
      }
      await db.run(
        `UPDATE users SET avatar_path = NULL, avatar_updated_at = NULL, updated_at = datetime('now') WHERE id = ?`,
        req.user.id
      );
      const updated = await db.get('SELECT * FROM users WHERE id = ?', req.user.id);
      res.json({ ok: true, profile: hydrateUserProfile(updated) });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/profile/avatar/:userId', requireAuth, async (req, res, next) => {
    try {
      const targetId = Number(req.params.userId);
      if (targetId !== req.user.id && req.user.role !== 'admin') {
        const friendOrPublic = await db
          .get(
            `SELECT u.id FROM users u
             LEFT JOIN user_friendships f ON (
               ((f.requester_id = ? AND f.addressee_id = u.id) OR (f.requester_id = u.id AND f.addressee_id = ?))
               AND f.status = 'accepted'
             )
             WHERE u.id = ? AND (u.profile_visibility = 'public' OR f.id IS NOT NULL)
             LIMIT 1`,
            req.user.id,
            req.user.id,
            targetId
          )
          .catch(() => null);
        if (!friendOrPublic) {
          return res.status(403).json({ error: 'Access denied' });
        }
      }
      const row = await db.get('SELECT avatar_path FROM users WHERE id = ?', targetId);
      if (!row?.avatar_path) return res.status(404).send('Avatar not found');

      const safeName = path.basename(row.avatar_path);
      const fullPath = path.join(AVATARS_DIR, safeName);
      if (!fs.existsSync(fullPath)) return res.status(404).send('Avatar file missing');

      const buf = fs.readFileSync(fullPath);
      const detected = detectSafeImageFormat(buf);
      res.setHeader('Content-Type', detected?.mime || 'application/octet-stream');
      res.setHeader('Content-Disposition', 'inline');
      res.setHeader('Cache-Control', 'private, max-age=3600');
      res.send(buf);
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/auth/sessions', requireAuth, async (req, res, next) => {
    try {
      const sessions = await listUserSessions(req, req.user.id);
      res.json({ sessions });
    } catch (err) {
      next(err);
    }
  });

  app.delete('/api/auth/sessions/:idPrefix', requireAuth, async (req, res, next) => {
    try {
      const ok = await revokeSessionByPrefix(req.user.id, req.params.idPrefix);
      if (!ok) return res.status(404).json({ error: 'Session not found' });
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/auth/sessions/revoke-others', requireAuth, async (req, res, next) => {
    try {
      await revokeOtherUserSessions(req, req.user.id);
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  // =========================================================================
  // 2. BACKGROUND JOBS & METADATA CACHE HEALTH
  // =========================================================================

  app.get('/api/jobs', requireAuth, async (req, res, next) => {
    try {
      const jobs = await listJobs({
        userId: req.user.id,
        isAdmin: req.user.role === 'admin',
        limit: Number(req.query.limit || 30),
        jobType: req.query.type ? String(req.query.type) : null,
      });
      res.json({ jobs });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/jobs/:id', requireAuth, async (req, res, next) => {
    try {
      const job = await getJobById(Number(req.params.id));
      if (!job) return res.status(404).json({ error: 'Job not found' });
      if (req.user.role !== 'admin' && job.user_id !== req.user.id) {
        return res.status(404).json({ error: 'Job not found' });
      }
      res.json({ job });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/metadata/health', requireAuth, async (_req, res, next) => {
    try {
      res.json(await getMetadataCacheHealth());
    } catch (err) {
      next(err);
    }
  });

  // =========================================================================
  // 3. CANONICAL IDENTITY & EPISODE MAPPING
  // =========================================================================

  app.get('/api/anime/:id/mapping', requireAuth, async (req, res, next) => {
    try {
      const anime = await getAnimeByIdForUser(Number(req.params.id), req.user.id);
      if (!anime) return res.status(404).json({ error: 'Anime not found' });

      const { canonical, crossref, hints } = await resolveOrCreateCanonicalIdentity(anime, {
        userId: req.user.id,
      });
      let mappings = await getEpisodeMappingsForCanonical(canonical.id, null, {
        userId: req.user.id,
        animeId: anime.id,
      });
      if (mappings.length === 0) {
        const gen = await generateEpisodeMappings(anime, { provider: 'tvdb' });
        mappings = gen.mappings;
      }
      res.json({
        canonical,
        crossref,
        hints,
        mappings,
        canEditGlobal: req.user.role === 'admin',
      });
    } catch (err) {
      next(err);
    }
  });

  app.put('/api/anime/:id/mapping/identity', requireAuth, async (req, res, next) => {
    try {
      const anime = await getAnimeByIdForUser(Number(req.params.id), req.user.id);
      if (!anime) return res.status(404).json({ error: 'Anime not found' });

      const requestedScope = String(req.body?.scope || '').toLowerCase();
      const isAdmin = req.user.role === 'admin';
      if (requestedScope === 'global' && !isAdmin) {
        return res.status(403).json({
          error: 'Only administrators can modify shared global canonical mappings. Save a personal override instead.',
        });
      }

      // Non-admins ALWAYS save strictly to their personal user_canonical_overrides table.
      // Admins default to global unless explicitly specifying scope: 'personal'.
      const useGlobal = isAdmin && requestedScope !== 'personal';
      const canonical = useGlobal
        ? await saveManualCanonicalOverride(anime, req.body || {}, req.user.id)
        : await saveUserCanonicalOverride(req.user.id, anime, req.body || {});

      const refreshedAnime = await getAnimeByIdForUser(anime.id, req.user.id);
      let mappings;
      if (useGlobal) {
        const gen = await generateEpisodeMappings(refreshedAnime, { provider: 'tvdb' });
        mappings = gen.mappings;
      } else {
        mappings = await getEpisodeMappingsForCanonical(canonical.id, 'tvdb', {
          userId: req.user.id,
          animeId: anime.id,
        });
      }
      res.json({
        ok: true,
        scope: useGlobal ? 'global' : 'personal',
        canonical,
        mappings,
      });
    } catch (err) {
      next(err);
    }
  });

  app.put('/api/anime/:id/mapping/episode', requireAuth, async (req, res, next) => {
    try {
      const anime = await getAnimeByIdForUser(Number(req.params.id), req.user.id);
      if (!anime) return res.status(404).json({ error: 'Anime not found' });

      const requestedScope = String(req.body?.scope || '').toLowerCase();
      const isAdmin = req.user.role === 'admin';
      if (requestedScope === 'global' && !isAdmin) {
        return res.status(403).json({
          error: 'Only administrators can modify shared global episode mappings. Save a personal override instead.',
        });
      }

      const useGlobal = isAdmin && requestedScope !== 'personal';
      const mappings = useGlobal
        ? await saveManualEpisodeMapping(anime, req.body || {})
        : await saveUserEpisodeMappingOverride(req.user.id, anime, req.body || {});
      res.json({ ok: true, scope: useGlobal ? 'global' : 'personal', mappings });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/mapping/sync-dataset', requireAdmin, async (req, res, next) => {
    try {
      const { job, deduplicated } = await enqueueJob({
        jobType: 'mapping_sync',
        userId: req.user.id,
        dedupeKey: 'mapping_sync:global',
        priority: 15,
      });
      triggerWorkerNow();
      res.json({ ok: true, job, deduplicated });
    } catch (err) {
      next(err);
    }
  });

  // =========================================================================
  // 4. PLEX & JELLYFIN SYNC STATUS, USER MAPPING, JELLYFIN & WEBHOOKS
  // =========================================================================

  app.get('/api/plex/live-watchlist', requireAuth, async (req, res, next) => {
    try {
      res.json(await getLivePlexWatchlist(req.user.id));
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/plex/push-progress', requireAuth, async (req, res, next) => {
    try {
      const b = req.body || {};
      const animeIds = b.animeId
        ? [Number(b.animeId)]
        : Array.isArray(b.animeIds)
        ? b.animeIds.map(Number).filter(Boolean)
        : null;
      const result = await pushAllWatchProgressToPlex(req.user.id, {
        animeIds,
        allowUnscrobble: Boolean(b.allowUnscrobble),
        dryRun: Boolean(b.dryRun),
      });
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err.message || 'Could not push watch progress to Plex.' });
    }
  });

  app.post('/api/plex/live-sync', requireAuth, async (req, res, next) => {
    try {
      const b = req.body || {};
      const pull = await syncPlexForUser(req.user.id, { triggerType: 'live_watchlist' }).catch((err) => ({
        ok: false,
        error: err.message,
      }));
      const push = await pushAllWatchProgressToPlex(req.user.id, {
        allowUnscrobble: Boolean(b.allowUnscrobble),
      }).catch((err) => ({
        ok: false,
        error: err.message,
      }));
      const watchlist = await getLivePlexWatchlist(req.user.id);
      res.json({ ok: true, pull, push, watchlist });
    } catch (err) {
      res.status(400).json({ error: err.message || 'Live Plex sync failed.' });
    }
  });

  app.get('/api/integrations/sync-status', requireAuth, async (req, res, next) => {
    try {
      const [links, runs] = await Promise.all([
        getAllUserMediaServerLinks(req.user.id),
        getSyncRunsForUser(req.user.id, { limit: 20 }),
      ]);
      const byProvider = {};
      for (const l of links) byProvider[l.provider] = l;
      res.json({
        links: byProvider,
        runs,
      });
    } catch (err) {
      next(err);
    }
  });

  app.put('/api/integrations/user-link/:provider', requireAuth, async (req, res, next) => {
    try {
      const p = String(req.params.provider || '').toLowerCase();
      const provider = p === 'jellyfin' ? 'jellyfin' : p === 'emby' ? 'emby' : 'plex';
      const updated = await upsertUserMediaServerLink(req.user.id, provider, {
        external_user_id: req.body?.external_user_id,
        external_username: req.body?.external_username,
        enabled: req.body?.enabled,
        auto_sync: req.body?.auto_sync,
        sync_progress: req.body?.sync_progress,
      });
      res.json({ ok: true, link: updated });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/integrations/jellyfin/test', requireAdmin, async (req, res) => {
    try {
      const saved = await getIntegrationSettings();
      const url = validateOutboundUrl(req.body?.url || saved.jellyfin_url, 'jellyfin_url');
      const apiKey = req.body?.apiKey || saved.jellyfin_api_key;
      const result = await testJellyfinConnection({ url, apiKey });
      res.json(result);
    } catch (err) {
      res.status(400).json({ ok: false, error: err.message });
    }
  });

  app.post('/api/integrations/jellyfin/sync', requireAuth, async (req, res) => {
    try {
      const result = await syncJellyfinForUser(req.user.id, {
        triggerType: 'manual',
        dryRun: Boolean(req.body?.dryRun),
      });
      res.json(result);
    } catch (err) {
      res.status(400).json({ ok: false, error: err.message });
    }
  });

  app.get('/api/integrations/jellyfin/unimported', requireAuth, async (req, res) => {
    try {
      const items = await getUnimportedJellyfinItems(req.user.id);
      res.json({ items });
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  app.post('/api/integrations/jellyfin/import', requireAuth, async (req, res) => {
    try {
      const itemIds = Array.isArray(req.body?.itemIds) ? req.body.itemIds : [];
      if (!itemIds.length) return res.status(400).json({ error: 'Select at least one anime to import.' });
      const result = await importJellyfinItems(req.user.id, itemIds);
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  app.get('/api/anime/:id/jellyfin-link', requireAuth, async (req, res, next) => {
    try {
      const anime = await getAnimeByIdForUser(Number(req.params.id), req.user.id);
      if (!anime) return res.status(404).json({ error: 'Anime not found' });
      const link = buildJellyfinDeepLink(anime, await getIntegrationSettings());
      res.json({ link });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/anime/:id/watch-history', requireAuth, async (req, res, next) => {
    try {
      const anime = await getAnimeByIdForUser(Number(req.params.id), req.user.id);
      if (!anime) return res.status(404).json({ error: 'Anime not found' });
      const history = await getWatchHistoryForAnime(req.user.id, anime.id);
      res.json({ history });
    } catch (err) {
      next(err);
    }
  });

  // Strictly idempotent Plex Webhook (supports multipart `payload` field or JSON)
  app.post('/api/webhooks/plex', webhookUpload.any(), async (req, res) => {
    try {
      const settings = await getIntegrationSettings();
      const configuredSecret = settings.plex_webhook_secret;
      const providedSecret = req.query.secret || req.headers['x-webhook-secret'] || '';
      if (!configuredSecret || !timingSafeCompare(providedSecret, configuredSecret)) {
        return res.status(401).json({ error: 'Invalid or unconfigured Plex webhook secret' });
      }
      const rawPayload = req.body?.payload ? JSON.parse(req.body.payload) : req.body;
      const replayCheck = await checkAndRecordWebhookReplay('plex', rawPayload, 300);
      if (replayCheck.replay) {
        return res.json({ ok: true, action: 'duplicate_prevented', replayBlocked: true });
      }
      const targetUserId = Number(req.query.userId) || (await db.get(`SELECT id FROM users WHERE role = 'admin' ORDER BY id ASC LIMIT 1`))?.id;
      if (!targetUserId) return res.status(404).json({ error: 'No target user found' });
      const result = await handlePlexWebhook(rawPayload, Number(targetUserId));
      res.json(result);
    } catch (err) {
      res.status(400).json({ ok: false, error: err.message });
    }
  });

  // Strictly idempotent Jellyfin Webhook
  app.post('/api/webhooks/jellyfin', async (req, res) => {
    try {
      const settings = await getIntegrationSettings();
      const configuredSecret = settings.jellyfin_webhook_secret;
      const providedSecret = req.query.secret || req.headers['x-webhook-secret'] || '';
      if (!configuredSecret || !timingSafeCompare(providedSecret, configuredSecret)) {
        return res.status(401).json({ error: 'Invalid or unconfigured Jellyfin webhook secret' });
      }
      const payload = req.body || {};
      const replayCheck = await checkAndRecordWebhookReplay('jellyfin', payload, 300);
      if (replayCheck.replay) {
        return res.json({ ok: true, action: 'duplicate_prevented', replayBlocked: true });
      }
      let targetUserId = Number(req.query.userId) || null;
      if (!targetUserId && payload.UserId) {
        const mapped = await db.get(
          `SELECT user_id FROM user_media_server_links WHERE provider = 'jellyfin' AND external_user_id = ? LIMIT 1`,
          String(payload.UserId)
        );
        if (mapped) targetUserId = Number(mapped.user_id);
      }
      if (!targetUserId) {
        targetUserId = (await db.get(`SELECT id FROM users WHERE role = 'admin' ORDER BY id ASC LIMIT 1`))?.id;
      }
      if (!targetUserId) return res.status(404).json({ error: 'No target user found' });
      const result = await handleJellyfinWebhook(payload, Number(targetUserId));
      res.json(result);
    } catch (err) {
      res.status(400).json({ ok: false, error: err.message });
    }
  });

  // =========================================================================
  // 5. SONARR / RADARR MONITORING, INTERACTIVE SEARCH, LIVE QUEUE & SEASONAL
  // =========================================================================

  app.get('/api/anime/:id/arr-details', requireAuth, async (req, res) => {
    try {
      const anime = await getAnimeByIdForUser(Number(req.params.id), req.user.id);
      if (!anime) return res.status(404).json({ error: 'Anime not found' });
      const details = await getArrDetailsForAnime(anime);
      res.json({
        ...sanitizeArrDetailsForUser(details, req.user),
        canManageDownloads: await canUseArrDownloads(req.user),
      });
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  app.post('/api/anime/:id/arr-monitor', requireAuth, async (req, res) => {
    try {
      if (!(await canUseArrDownloads(req.user))) {
        return res.status(403).json({ error: 'Admin has restricted Sonarr/Radarr acquisition controls.' });
      }
      const anime = await getAnimeByIdForUser(Number(req.params.id), req.user.id);
      if (!anime) return res.status(404).json({ error: 'Anime not found' });
      const result = await requestAnimeViaArr(anime, {
        seasonNumber: req.body?.seasonNumber !== undefined ? req.body.seasonNumber : null,
        monitored: req.body?.monitored !== undefined ? Boolean(req.body.monitored) : true,
        searchImmediately: req.body?.searchImmediately !== undefined ? Boolean(req.body.searchImmediately) : false,
      });
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  app.put('/api/anime/:id/arr-episodes', requireAuth, async (req, res) => {
    try {
      if (!(await canUseArrDownloads(req.user))) {
        return res.status(403).json({ error: 'Admin has restricted Sonarr/Radarr acquisition controls.' });
      }
      const anime = await getAnimeByIdForUser(Number(req.params.id), req.user.id);
      if (!anime) return res.status(404).json({ error: 'Anime not found' });
      const result = await toggleSonarrEpisodeMonitoring(
        anime,
        req.body?.episodeIds || [],
        Boolean(req.body?.monitored)
      );
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  app.get('/api/anime/:id/arr-releases', requireAuth, async (req, res) => {
    try {
      const anime = await getAnimeByIdForUser(Number(req.params.id), req.user.id);
      if (!anime) return res.status(404).json({ error: 'Anime not found' });
      const seasonNumber =
        req.query.seasonNumber !== undefined && req.query.seasonNumber !== ''
          ? Number(req.query.seasonNumber)
          : null;
      const episodeId =
        req.query.episodeId !== undefined && req.query.episodeId !== ''
          ? Number(req.query.episodeId)
          : null;
      const result = await searchArrReleases(anime, { seasonNumber, episodeId });
      res.json({ ...result, canManageDownloads: await canUseArrDownloads(req.user) });
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  app.post('/api/anime/:id/arr-grab', requireAuth, async (req, res) => {
    try {
      if (!(await canUseArrDownloads(req.user))) {
        return res.status(403).json({ error: 'Admin has restricted Sonarr/Radarr downloads.' });
      }
      const anime = await getAnimeByIdForUser(Number(req.params.id), req.user.id);
      if (!anime) return res.status(404).json({ error: 'Anime not found' });
      const result = await grabArrRelease(anime, {
        guid: req.body?.guid,
        indexerId: req.body?.indexerId,
      });
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  app.get('/api/arr/queue', requireAuth, async (req, res) => {
    try {
      const queue = await getArrDownloadQueue(req.user.id, {
        bypassCache: req.query.refresh === '1',
      });
      res.json(await scopeQueueForUser(queue, req.user));
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  app.post('/api/arr/sync', requireAuth, async (req, res) => {
    try {
      const result = await syncArrStatusForUser(req.user.id);
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  app.get('/api/seasonal', requireAuth, async (req, res, next) => {
    try {
      const result = await getSeasonalChartWithStatus(req.user.id, {
        season: req.query.season ? String(req.query.season) : undefined,
        year: req.query.year ? Number(req.query.year) : undefined,
        forceRefresh: req.query.refresh === '1',
      });
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  // =========================================================================
  // 6. WEIGHTED SUB-RATING TEMPLATES
  // =========================================================================

  app.get('/api/rating-templates', requireAuth, async (req, res, next) => {
    try {
      const templates = await getRatingTemplatesForUser(req.user.id);
      res.json({ templates });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/rating-templates', requireAuth, async (req, res) => {
    try {
      const template = await createRatingTemplate(req.user.id, req.body || {});
      res.status(201).json({ ok: true, template });
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  app.put('/api/rating-templates/:id', requireAuth, async (req, res) => {
    try {
      const template = await updateRatingTemplate(req.user.id, Number(req.params.id), req.body || {});
      if (!template) return res.status(404).json({ error: 'Template not found' });
      res.json({ ok: true, template });
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  app.delete('/api/rating-templates/:id', requireAuth, async (req, res, next) => {
    try {
      const result = await deleteRatingTemplate(req.user.id, Number(req.params.id));
      if (!result.deleted) return res.status(404).json({ error: 'Template not found' });
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/anime/:id/sub-ratings', requireAuth, async (req, res, next) => {
    try {
      const data = await getAnimeSubRatings(
        req.user.id,
        Number(req.params.id),
        req.query.templateId ? Number(req.query.templateId) : null
      );
      if (!data) return res.status(404).json({ error: 'Anime not found' });
      res.json(data);
    } catch (err) {
      next(err);
    }
  });

  app.put('/api/anime/:id/sub-ratings', requireAuth, async (req, res) => {
    try {
      const anime = await getAnimeByIdForUser(Number(req.params.id), req.user.id);
      if (!anime) return res.status(404).json({ error: 'Anime not found' });
      const data = await saveAnimeSubRatings(req.user.id, anime.id, {
        templateId: req.body?.templateId,
        ratings: req.body?.ratings || [],
      });
      res.json({ ok: true, ...data });
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  // =========================================================================
  // 7. REWATCH TRACKING SESSIONS
  // =========================================================================

  app.get('/api/anime/:id/sessions', requireAuth, async (req, res, next) => {
    try {
      const anime = await getAnimeByIdForUser(Number(req.params.id), req.user.id);
      if (!anime) return res.status(404).json({ error: 'Anime not found' });
      const sessions = await getWatchSessionsForAnime(req.user.id, anime.id);
      res.json({ sessions, rewatch_count: anime.rewatch_count || 0 });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/anime/:id/sessions/rewatch', requireAuth, async (req, res) => {
    try {
      const anime = await getAnimeByIdForUser(Number(req.params.id), req.user.id);
      if (!anime) return res.status(404).json({ error: 'Anime not found' });
      const session = await startRewatchSession(req.user.id, anime, {
        startedAt: req.body?.started_at,
        completedAt: req.body?.completed_at,
        rating: req.body?.rating,
        notes: req.body?.notes,
        episodesWatched: req.body?.episodes_watched,
        status: req.body?.status || 'watching',
        source: 'manual',
      });
      const sessions = await getWatchSessionsForAnime(req.user.id, anime.id);
      res.status(201).json({ ok: true, session, sessions });
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  app.patch('/api/anime/:id/sessions/:sessionId', requireAuth, async (req, res) => {
    try {
      const anime = await getAnimeByIdForUser(Number(req.params.id), req.user.id);
      if (!anime) return res.status(404).json({ error: 'Anime not found' });
      const updated = await updateWatchSession(
        req.user.id,
        anime.id,
        Number(req.params.sessionId),
        req.body || {}
      );
      if (!updated) return res.status(404).json({ error: 'Viewing session not found' });
      const sessions = await getWatchSessionsForAnime(req.user.id, anime.id);
      res.json({ ok: true, session: updated, sessions });
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  app.delete('/api/anime/:id/sessions/:sessionId', requireAuth, async (req, res) => {
    try {
      const anime = await getAnimeByIdForUser(Number(req.params.id), req.user.id);
      if (!anime) return res.status(404).json({ error: 'Anime not found' });
      const result = await deleteWatchSession(req.user.id, anime.id, Number(req.params.sessionId));
      if (!result.deleted) {
        return res.status(result.reason === 'cannot_delete_first_watch' ? 400 : 404).json({
          error:
            result.reason === 'cannot_delete_first_watch'
              ? 'First watch session cannot be deleted.'
              : 'Viewing session not found.',
        });
      }
      const sessions = await getWatchSessionsForAnime(req.user.id, anime.id);
      res.json({ ok: true, sessions });
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  // =========================================================================
  // 8. LOCAL AI, TASTE PROFILE & RECOMMENDATION FEEDBACK
  // =========================================================================

  app.get('/api/ai/status', requireAuth, async (_req, res, next) => {
    try {
      res.json(await getEmbeddingEngineStatus());
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/ai/embeddings/rebuild', requireAuth, async (req, res, next) => {
    try {
      const { job, deduplicated } = await enqueueJob({
        jobType: 'embeddings_rebuild',
        userId: req.user.id,
        dedupeKey: `embeddings_rebuild:${req.user.id}`,
        priority: 20,
      });
      triggerWorkerNow();
      res.json({ ok: true, job, deduplicated });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/taste-profile', requireAuth, async (req, res, next) => {
    try {
      res.json(await getUserTasteProfile(req.user.id));
    } catch (err) {
      next(err);
    }
  });

  app.put('/api/taste-profile', requireAuth, async (req, res, next) => {
    try {
      const saved = await saveUserTasteProfile(req.user.id, req.body || {});
      res.json({ ok: true, ...saved });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/recommendations/feedback', requireAuth, async (req, res, next) => {
    try {
      const feedback = await getRecommendationFeedbackForUser(req.user.id);
      res.json({ feedback, reasonCodes: FEEDBACK_REASON_CODES, weights: FEEDBACK_WEIGHTS });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/recommendations/feedback', requireAuth, async (req, res) => {
    try {
      const b = req.body || {};
      let title = b.title || '';
      let context = b.context || {};
      if (b.anime_id) {
        const anime = await getAnimeByIdForUser(Number(b.anime_id), req.user.id);
        if (!anime) return res.status(404).json({ error: 'Anime not found' });
        title = title || anime.title;
        context = {
          genres: anime.genres,
          tags: (anime.tags || []).map((t) => (typeof t === 'string' ? t : t.name)),
          synopsis: (anime.synopsis || '').slice(0, 400),
          ...context,
        };
      }
      const record = await recordRecommendationFeedback(req.user.id, {
        animeId: b.anime_id || null,
        anilistId: b.anilist_id || null,
        title,
        feedbackType: b.feedback_type,
        reasonCode: b.reason_code || '',
        reasonNote: b.reason_note || '',
        context,
      });
      res.json({ ok: true, record });
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  app.delete('/api/recommendations/feedback/:id', requireAuth, async (req, res, next) => {
    try {
      const result = await deleteRecommendationFeedback(req.user.id, Number(req.params.id));
      if (!result.deleted) return res.status(404).json({ error: 'Feedback entry not found.' });
      res.json({ ok: true, removed: true, ...result });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/recommendations/feedback/reset', requireAuth, async (req, res, next) => {
    try {
      const result = await resetRecommendationLearning(req.user.id);
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  // Live AniList public username list fetch for Migration Wizard (official GraphQL API, zero passwords)
  app.post('/api/import/fetch-anilist', requireAuth, async (req, res) => {
    try {
      const username = String(req.body?.username || '').trim();
      if (!username || username.length > 60) {
        return res.status(400).json({ error: 'Provide a valid AniList username.' });
      }
      const fetched = await fetchAniListPublicList(username);
      const buf = Buffer.from(JSON.stringify(fetched.rawCollection), 'utf-8');
      const preview = await previewImport({
        contentBuffer: buf,
        filename: `anilist-${username}.json`,
        userId: req.user.id,
        formatOverride: 'anilist_json',
        conflictStrategy: req.body?.conflictStrategy || 'merge_safe',
      });
      res.json({
        ok: true,
        username,
        content: JSON.stringify(fetched.rawCollection),
        filename: `anilist-${username}.json`,
        favoritesCount: fetched.favoritesCount,
        preview,
      });
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  // =========================================================================
  // 9. MULTI-FORMAT IMPORTERS & LOSSLESS EXPORT (JSON + CSV ZIP)
  // =========================================================================

  app.post('/api/import/preview', requireAuth, importUpload.single('file'), async (req, res) => {
    try {
      const buf = req.file?.buffer
        ? req.file.buffer
        : req.body?.content
        ? Buffer.from(String(req.body.content), 'utf-8')
        : null;
      if (!buf) return res.status(400).json({ error: 'No import file or content provided.' });
      const filename = req.file?.originalname || req.body?.filename || 'import';
      const formatOverride = req.body?.format || 'auto';
      const conflictStrategy = req.body?.conflictStrategy || 'merge_safe';
      let columnMapping = null;
      if (req.body?.columnMapping) {
        columnMapping =
          typeof req.body.columnMapping === 'string'
            ? JSON.parse(req.body.columnMapping)
            : req.body.columnMapping;
      }
      const preview = await previewImport({
        contentBuffer: buf,
        filename,
        userId: req.user.id,
        formatOverride,
        conflictStrategy,
        columnMapping,
      });
      res.json({ ok: true, preview });
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  app.post('/api/import/execute', requireAuth, importUpload.single('file'), async (req, res) => {
    try {
      const buf = req.file?.buffer
        ? req.file.buffer
        : req.body?.content
        ? Buffer.from(String(req.body.content), 'utf-8')
        : null;
      if (!buf) return res.status(400).json({ error: 'No import file or content provided.' });
      const filename = req.file?.originalname || req.body?.filename || 'import';
      const formatOverride = req.body?.format || 'auto';
      const conflictStrategy = req.body?.conflictStrategy || 'merge_safe';
      let columnMapping = null;
      if (req.body?.columnMapping) {
        columnMapping =
          typeof req.body.columnMapping === 'string'
            ? JSON.parse(req.body.columnMapping)
            : req.body.columnMapping;
      }
      let conflictOverrides = null;
      if (req.body?.conflictOverrides) {
        conflictOverrides =
          typeof req.body.conflictOverrides === 'string'
            ? JSON.parse(req.body.conflictOverrides)
            : req.body.conflictOverrides;
      }
      const summary = await executeImport({
        contentBuffer: buf,
        filename,
        userId: req.user.id,
        formatOverride,
        conflictStrategy,
        columnMapping,
        conflictOverrides,
      });
      res.json({ ok: true, summary });
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  app.get('/api/import/history', requireAuth, async (req, res, next) => {
    try {
      const rows = await db.all(
        `SELECT * FROM import_history WHERE user_id = ? ORDER BY id DESC LIMIT 20`,
        req.user.id
      );
      res.json({ history: rows });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/export/lossless', requireAuth, async (req, res, next) => {
    try {
      const payload = await buildLosslessExportJson(req.user);
      const slug = req.user.username.replace(/[^a-z0-9_-]/gi, '');
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      if (req.query.raw !== '1') {
        res.setHeader('Content-Disposition', `attachment; filename="moonlit-lossless-${slug}.json"`);
      }
      res.json(payload);
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/export/csv-zip', requireAuth, async (req, res, next) => {
    try {
      const payload = await buildLosslessExportJson(req.user);
      const zipBuf = buildLosslessCsvZip(payload);
      const slug = req.user.username.replace(/[^a-z0-9_-]/gi, '');
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', `attachment; filename="moonlit-export-${slug}.zip"`);
      res.send(zipBuf);
    } catch (err) {
      next(err);
    }
  });
}
