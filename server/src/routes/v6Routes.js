import multer from 'multer';
import db, {
  getAllAnimeForUser,
  getAnimeByIdForUser,
  getAppConfig,
  getUserDealbreakers,
  getIntegrationSettings,
  getRatingHistoryForAnime,
  listIntegrationInstances,
  saveIntegrationInstance,
  deleteIntegrationInstance,
  SECRET_INTEGRATION_KEYS,
} from '../db.js';
import { requireAuth, requireAdmin, verifyPassword, clearSessionCookie } from '../auth.js';
import {
  validateOutboundUrl,
  timingSafeCompare,
  checkAndRecordWebhookReplay,
  rotateMasterEncryptionKey,
} from '../security.js';
import {
  runDatabaseIntegrityCheck,
  createBackupSnapshot,
  listBackupSnapshots,
  verifyBackupSnapshot,
  readBackupSnapshotFile,
  restoreFromBackupContent,
  deleteBackupSnapshot,
} from '../backups.js';
import { retryJobById, cancelJobById } from '../jobs/queue.js';
import { triggerWorkerNow } from '../jobs/worker.js';
import {
  testEmbyConnection,
  syncEmbyForUser,
  getUnimportedEmbyItems,
  importEmbyItems,
  handleEmbyWebhook,
  buildEmbyDeepLink,
} from '../integrations/emby.js';
import { cancelArrDownload, triggerMediaServerRefresh } from '../integrations/arr.js';
import { resolveOrCreateCanonicalIdentity } from '../mapping/canonical.js';
import {
  buildAnimeRelationshipGraph,
  expandFranchiseNode,
  addRelatedNodeToLibrary,
  getCanonicalMappingHistory,
  rollbackCanonicalMapping,
  listUncertainMatches,
  resolveUncertainMatch,
} from '../mapping/relations.js';
import {
  DISCOVERY_INTENT_CHIPS,
  rankByNaturalLanguageDiscovery,
} from '../ai/nlDiscovery.js';
import {
  getUserInferredPreferences,
  updateUserInferredPreference,
} from '../ai/tasteProfile.js';
import { buildDiscoverAndQueue } from '../tierEngine.js';
import {
  getListsForUser,
  createCustomList,
  updateCustomList,
  deleteCustomList,
  addAnimeToList,
  removeAnimeFromList,
  executeBulkAnimeAction,
  getGoalsWithProgress,
  createGoal,
  deleteGoal,
} from '../lists.js';
import { listImportBatches, rollbackImportBatch } from '../importers/index.js';
import { computeUserAnalytics, invalidateAnalyticsCache } from '../analytics.js';
import {
  listJournalEntries,
  createJournalEntry,
  updateJournalEntry,
  deleteJournalEntry,
  buildYearlyRetrospective,
  buildPersonalMemories,
  exportDiary,
  compareTwoAnime,
} from '../journal.js';
import { emitAppEvent } from '../events/bus.js';

const backupUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 50 * 1024 * 1024 },
});

async function canUseArrDownloads(user) {
  if (!user) return false;
  if (user.role === 'admin') return true;
  const allow = await getAppConfig('allow_non_admin_arr', 'false');
  return allow === 'true';
}

export function registerV6Routes(app) {
  // =========================================================================
  // 1. ACCOUNT DELETION, KEY ROTATION & DB INTEGRITY
  // =========================================================================

  app.delete('/api/profile/account', requireAuth, async (req, res, next) => {
    try {
      const password = String(req.body?.password || '');
      if (!password) {
        return res.status(400).json({ error: 'Current password is required to delete your account.' });
      }
      const userRow = await db.get('SELECT id, role, password_hash FROM users WHERE id = ?', req.user.id);
      if (!userRow || !verifyPassword(password, userRow.password_hash)) {
        return res.status(401).json({ error: 'Incorrect password.' });
      }
      if (userRow.role === 'admin') {
        const adminCount = await db.get(`SELECT COUNT(*) as c FROM users WHERE role = 'admin'`);
        if (Number(adminCount?.c || 0) <= 1) {
          return res.status(400).json({
            error: 'Cannot delete the only administrator account. Promote another admin first.',
          });
        }
      }
      await db.run('DELETE FROM users WHERE id = ?', req.user.id);
      await clearSessionCookie(res, req);
      res.json({ ok: true, deleted: true });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/security/rotate-keys', requireAdmin, async (_req, res, next) => {
    try {
      const result = await rotateMasterEncryptionKey(SECRET_INTEGRATION_KEYS);
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/system/integrity', requireAdmin, async (_req, res, next) => {
    try {
      const result = await runDatabaseIntegrityCheck();
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  // =========================================================================
  // 2. JOB RETRY & CANCELLATION CONTROLS
  // =========================================================================

  app.post('/api/jobs/:id/retry', requireAuth, async (req, res) => {
    try {
      const job = await retryJobById(Number(req.params.id), {
        userId: req.user.id,
        isAdmin: req.user.role === 'admin',
      });
      triggerWorkerNow();
      res.json({ ok: true, job });
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  app.post('/api/jobs/:id/cancel', requireAuth, async (req, res) => {
    try {
      const job = await cancelJobById(Number(req.params.id), {
        userId: req.user.id,
        isAdmin: req.user.role === 'admin',
      });
      res.json({ ok: true, job });
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  // =========================================================================
  // 3. EMBY INTEGRATION & MULTI-INSTANCE SERVERS
  // =========================================================================

  app.post('/api/integrations/emby/test', requireAdmin, async (req, res) => {
    try {
      const saved = await getIntegrationSettings();
      const url = validateOutboundUrl(req.body?.url || saved.emby_url, 'emby_url');
      const apiKey = req.body?.apiKey || saved.emby_api_key;
      const result = await testEmbyConnection({ url, apiKey });
      res.json(result);
    } catch (err) {
      res.status(400).json({ ok: false, error: err.message });
    }
  });

  app.post('/api/integrations/emby/sync', requireAuth, async (req, res) => {
    try {
      const result = await syncEmbyForUser(req.user.id, {
        triggerType: 'manual',
        dryRun: Boolean(req.body?.dryRun),
      });
      res.json(result);
    } catch (err) {
      res.status(400).json({ ok: false, error: err.message });
    }
  });

  app.get('/api/integrations/emby/unimported', requireAuth, async (req, res) => {
    try {
      const items = await getUnimportedEmbyItems(req.user.id);
      res.json({ items });
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  app.post('/api/integrations/emby/import', requireAuth, async (req, res) => {
    try {
      const itemIds = Array.isArray(req.body?.itemIds) ? req.body.itemIds : [];
      if (!itemIds.length) return res.status(400).json({ error: 'Select at least one anime to import.' });
      const result = await importEmbyItems(req.user.id, itemIds);
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  app.get('/api/anime/:id/emby-link', requireAuth, async (req, res, next) => {
    try {
      const anime = await getAnimeByIdForUser(Number(req.params.id), req.user.id);
      if (!anime) return res.status(404).json({ error: 'Anime not found' });
      const link = buildEmbyDeepLink(anime, await getIntegrationSettings());
      res.json({ link });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/webhooks/emby', async (req, res) => {
    try {
      const settings = await getIntegrationSettings();
      const configuredSecret = settings.emby_webhook_secret;
      const providedSecret = req.query.secret || req.headers['x-webhook-secret'] || '';
      if (!configuredSecret || !timingSafeCompare(providedSecret, configuredSecret)) {
        return res.status(401).json({ error: 'Invalid or unconfigured Emby webhook secret' });
      }
      const payload = req.body || {};
      const replayCheck = await checkAndRecordWebhookReplay('emby', payload, 300);
      if (replayCheck.replay) {
        return res.json({ ok: true, action: 'duplicate_prevented', replayBlocked: true });
      }
      let targetUserId = Number(req.query.userId) || null;
      const extUid = payload?.User?.Id || payload?.UserId;
      if (!targetUserId && extUid) {
        const mapped = await db.get(
          `SELECT user_id FROM user_media_server_links WHERE provider = 'emby' AND external_user_id = ? LIMIT 1`,
          String(extUid)
        );
        if (mapped) targetUserId = Number(mapped.user_id);
      }
      if (!targetUserId) {
        targetUserId = (await db.get(`SELECT id FROM users WHERE role = 'admin' ORDER BY id ASC LIMIT 1`))?.id;
      }
      if (!targetUserId) return res.status(404).json({ error: 'No target user found' });
      const result = await handleEmbyWebhook(payload, Number(targetUserId));
      res.json(result);
    } catch (err) {
      res.status(400).json({ ok: false, error: err.message });
    }
  });

  app.get('/api/integrations/instances', requireAdmin, async (req, res, next) => {
    try {
      const serviceType = req.query.service_type ? String(req.query.service_type) : null;
      const instances = await listIntegrationInstances(serviceType);
      res.json({ instances });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/integrations/instances', requireAdmin, async (req, res) => {
    try {
      const id = await saveIntegrationInstance(req.body || {});
      const instances = await listIntegrationInstances();
      res.status(req.body?.id ? 200 : 201).json({ ok: true, id, instances });
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  app.delete('/api/integrations/instances/:id', requireAdmin, async (req, res, next) => {
    try {
      const ok = await deleteIntegrationInstance(Number(req.params.id));
      res.json({ ok });
    } catch (err) {
      next(err);
    }
  });

  // =========================================================================
  // 4. ARR DOWNLOAD CANCEL & POST-ACQUISITION LIBRARY REFRESH
  // =========================================================================

  app.delete('/api/arr/queue/:service/:queueId', requireAuth, async (req, res) => {
    try {
      if (!(await canUseArrDownloads(req.user))) {
        return res.status(403).json({ error: 'Admin has restricted Sonarr/Radarr download management.' });
      }
      const service = String(req.params.service || '').toLowerCase();
      if (!['sonarr', 'radarr'].includes(service)) {
        return res.status(400).json({ error: 'Service must be sonarr or radarr.' });
      }
      const result = await cancelArrDownload(service, Number(req.params.queueId), {
        removeFromClient: req.query.removeFromClient !== 'false',
        blocklist: req.query.blocklist === 'true',
      });
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  app.post('/api/integrations/refresh-libraries', requireAdmin, async (req, res, next) => {
    try {
      const result = await triggerMediaServerRefresh({ userId: req.user.id });
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  // =========================================================================
  // 5. ANIME RELATIONS GRAPH, MAPPING HISTORY/ROLLBACK & UNCERTAIN MATCHES
  // =========================================================================

  app.get('/api/anime/:id/relations', requireAuth, async (req, res, next) => {
    try {
      const anime = await getAnimeByIdForUser(Number(req.params.id), req.user.id);
      if (!anime) return res.status(404).json({ error: 'Anime not found' });
      const graph = await buildAnimeRelationshipGraph(req.user.id, anime, {
        forceRefresh: req.query.refresh === '1',
      });
      res.json(graph);
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/franchise/expand/:anilistId', requireAuth, async (req, res, next) => {
    try {
      const anilistId = Number(req.params.anilistId);
      if (!anilistId) return res.status(400).json({ error: 'Valid anilistId is required.' });
      const result = await expandFranchiseNode(req.user.id, anilistId);
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/franchise/add', requireAuth, async (req, res) => {
    try {
      const node = req.body?.node || req.body || {};
      const watchStatus = String(req.body?.watchStatus || req.body?.watch_status || 'wishlist');
      const result = await addRelatedNodeToLibrary(req.user.id, node, { watchStatus });
      invalidateAnalyticsCache(req.user.id);
      if (result.created && result.anime) {
        emitAppEvent('anime.added', {
          userId: req.user.id,
          payload: {
            animeId: result.anime.id,
            title: result.anime.title,
            watchStatus: result.anime.watch_status,
            source: 'franchise_graph',
          },
        }).catch(() => {});
      }
      res.status(result.created ? 201 : 200).json(result);
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  app.get('/api/anime/:id/mapping/history', requireAuth, async (req, res, next) => {
    try {
      const anime = await getAnimeByIdForUser(Number(req.params.id), req.user.id);
      if (!anime) return res.status(404).json({ error: 'Anime not found' });
      const { canonical } = await resolveOrCreateCanonicalIdentity(anime, { userId: req.user.id });
      const history = await getCanonicalMappingHistory(canonical.id);
      res.json({ canonicalId: canonical.id, history });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/anime/:id/mapping/rollback', requireAuth, async (req, res) => {
    try {
      const anime = await getAnimeByIdForUser(Number(req.params.id), req.user.id);
      if (!anime) return res.status(404).json({ error: 'Anime not found' });
      // Non-admin users can only clear their own personal override; global canonical rollback requires admin
      if (req.user.role !== 'admin') {
        if (req.body?.scope === 'personal' || !req.body?.historyId) {
          await db.run(
            'DELETE FROM user_canonical_overrides WHERE user_id = ? AND anime_id = ?',
            req.user.id,
            anime.id
          );
          return res.json({ ok: true, scope: 'personal', cleared: true });
        }
        return res.status(403).json({
          error: 'Only administrators can roll back shared global canonical mappings.',
        });
      }
      const { canonical } = await resolveOrCreateCanonicalIdentity(anime, { userId: req.user.id });
      const historyId = Number(req.body?.historyId);
      if (!historyId) return res.status(400).json({ error: 'historyId is required.' });
      const result = await rollbackCanonicalMapping(canonical.id, historyId, req.user.id, anime.id);
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  app.get('/api/mapping/uncertain', requireAuth, async (req, res, next) => {
    try {
      const status = String(req.query.status || 'pending');
      const matches = await listUncertainMatches(req.user.id, status);
      res.json({ matches });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/mapping/uncertain/:id/resolve', requireAuth, async (req, res) => {
    try {
      const result = await resolveUncertainMatch(req.user.id, Number(req.params.id), {
        action: req.body?.action,
        animeId: req.body?.animeId ? Number(req.body.animeId) : null,
      });
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  // =========================================================================
  // 6. NATURAL-LANGUAGE MOOD DISCOVERY, INFERRED PREFERENCES & RATING HISTORY
  // =========================================================================

  app.get('/api/discover/chips', requireAuth, (_req, res) => {
    res.json({ chips: DISCOVERY_INTENT_CHIPS });
  });

  app.post('/api/discover/natural', requireAuth, async (req, res, next) => {
    try {
      const { query = '', chips = [], includeRewatches = false, limit = 24 } = req.body || {};
      const [allAnime, dealbreakers] = await Promise.all([
        getAllAnimeForUser(req.user.id),
        getUserDealbreakers(req.user.id),
      ]);
      const data = await buildDiscoverAndQueue(allAnime, dealbreakers, null, null, req.user.id);
      const scoredPool = includeRewatches
        ? [...data.rankedQueue, ...(data.hiddenNoDub || []), ...allAnime.filter((a) => a.watch_status === 'completed')]
        : [...data.rankedQueue, ...(data.hiddenNoDub || [])];

      // Deduplicate pool by id
      const byId = new Map();
      for (const a of scoredPool) {
        if (a && !byId.has(a.id)) byId.set(a.id, a);
      }

      const result = rankByNaturalLanguageDiscovery([...byId.values()], {
        query,
        chips: Array.isArray(chips) ? chips : [],
        includeRewatches: Boolean(includeRewatches),
        limit: Math.min(60, Math.max(1, Number(limit) || 24)),
      });
      res.json({ ...result, availableChips: DISCOVERY_INTENT_CHIPS });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/taste-profile/inferred', requireAuth, async (req, res, next) => {
    try {
      const preferences = await getUserInferredPreferences(req.user.id);
      res.json({ preferences });
    } catch (err) {
      next(err);
    }
  });

  app.patch('/api/taste-profile/inferred/:prefKey', requireAuth, async (req, res) => {
    try {
      const updated = await updateUserInferredPreference(req.user.id, req.params.prefKey, req.body || {});
      res.json({ ok: true, preference: updated });
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  app.get('/api/anime/:id/rating-history', requireAuth, async (req, res, next) => {
    try {
      const anime = await getAnimeByIdForUser(Number(req.params.id), req.user.id);
      if (!anime) return res.status(404).json({ error: 'Anime not found' });
      const history = await getRatingHistoryForAnime(req.user.id, anime.id);
      res.json({ history });
    } catch (err) {
      next(err);
    }
  });

  // =========================================================================
  // 7. CUSTOM LISTS, SMART LISTS, BULK OPERATIONS & COMPLETION GOALS
  // =========================================================================

  app.get('/api/lists', requireAuth, async (req, res, next) => {
    try {
      const lists = await getListsForUser(req.user.id);
      res.json({ lists });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/lists', requireAuth, async (req, res) => {
    try {
      const list = await createCustomList(req.user.id, req.body || {});
      res.status(201).json({ ok: true, list });
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  app.put('/api/lists/:id', requireAuth, async (req, res) => {
    try {
      const list = await updateCustomList(req.user.id, Number(req.params.id), req.body || {});
      res.json({ ok: true, list });
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  app.delete('/api/lists/:id', requireAuth, async (req, res, next) => {
    try {
      const ok = await deleteCustomList(req.user.id, Number(req.params.id));
      res.json({ ok });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/lists/:id/items', requireAuth, async (req, res) => {
    try {
      const animeIds = Array.isArray(req.body?.animeIds)
        ? req.body.animeIds
        : req.body?.animeId
        ? [req.body.animeId]
        : [];
      const result = await addAnimeToList(req.user.id, Number(req.params.id), animeIds);
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  app.delete('/api/lists/:id/items/:animeId', requireAuth, async (req, res) => {
    try {
      const result = await removeAnimeFromList(req.user.id, Number(req.params.id), Number(req.params.animeId));
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  app.post('/api/anime/bulk', requireAuth, async (req, res) => {
    try {
      const result = await executeBulkAnimeAction(req.user.id, req.body || {});
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  app.get('/api/goals', requireAuth, async (req, res, next) => {
    try {
      const goals = await getGoalsWithProgress(req.user.id);
      res.json({ goals });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/goals', requireAuth, async (req, res) => {
    try {
      const goal = await createGoal(req.user.id, req.body || {});
      res.status(201).json({ ok: true, goal });
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  app.delete('/api/goals/:id', requireAuth, async (req, res, next) => {
    try {
      const ok = await deleteGoal(req.user.id, Number(req.params.id));
      res.json({ ok });
    } catch (err) {
      next(err);
    }
  });

  // =========================================================================
  // 8. IMPORT ROLLBACK & ENCRYPTED/VERIFIED BACKUPS
  // =========================================================================

  app.get('/api/import/batches', requireAuth, async (req, res, next) => {
    try {
      const batches = await listImportBatches(req.user.id);
      res.json({ batches });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/import/batches/:id/rollback', requireAuth, async (req, res) => {
    try {
      const result = await rollbackImportBatch(req.user.id, Number(req.params.id));
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  app.get('/api/backups', requireAuth, async (req, res, next) => {
    try {
      const snapshots = await listBackupSnapshots(req.user.id);
      res.json({ snapshots });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/backups', requireAuth, async (req, res) => {
    try {
      const passphrase = req.body?.passphrase ? String(req.body.passphrase) : null;
      const keepCount = req.body?.keepCount ? Number(req.body.keepCount) : 10;
      const snapshot = await createBackupSnapshot(req.user, {
        passphrase,
        createdBy: 'manual',
        keepCount,
      });
      res.status(201).json({ ok: true, snapshot });
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  app.get('/api/backups/:id/download', requireAuth, async (req, res) => {
    try {
      const { filename, buffer } = await readBackupSnapshotFile(req.user.id, Number(req.params.id));
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.send(buffer);
    } catch (err) {
      res.status(404).json({ error: err.message });
    }
  });

  app.post('/api/backups/:id/verify', requireAuth, async (req, res) => {
    try {
      const result = await verifyBackupSnapshot(req.user.id, Number(req.params.id));
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  app.post('/api/backups/restore', requireAuth, backupUpload.single('file'), async (req, res) => {
    try {
      let rawBuffer = req.file?.buffer || null;
      let filename = req.file?.originalname || 'backup.json';
      if (!rawBuffer && req.body?.snapshotId) {
        const snap = await readBackupSnapshotFile(req.user.id, Number(req.body.snapshotId));
        rawBuffer = snap.buffer;
        filename = snap.filename;
      }
      if (!rawBuffer && typeof req.body?.content === 'string') {
        rawBuffer = Buffer.from(req.body.content, 'utf-8');
      }
      if (!rawBuffer) {
        return res.status(400).json({ error: 'Upload a backup file or choose an existing snapshotId.' });
      }
      const passphrase = req.body?.passphrase ? String(req.body.passphrase) : null;
      const conflictStrategy = String(req.body?.conflictStrategy || 'merge_safe');
      const result = await restoreFromBackupContent(req.user.id, rawBuffer, {
        passphrase,
        conflictStrategy,
        filename,
      });
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  app.delete('/api/backups/:id', requireAuth, async (req, res) => {
    try {
      const ok = await deleteBackupSnapshot(req.user.id, Number(req.params.id));
      res.json({ ok });
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  // =========================================================================
  // 9. ADVANCED ANALYTICS, PERSONAL JOURNAL & SIDE-BY-SIDE COMPARISON
  // =========================================================================

  app.get('/api/analytics', requireAuth, async (req, res, next) => {
    try {
      const data = await computeUserAnalytics(req.user.id, {
        from: req.query.from ? String(req.query.from) : null,
        to: req.query.to ? String(req.query.to) : null,
        year: req.query.year ? Number(req.query.year) : null,
        preset: req.query.preset ? String(req.query.preset) : 'all',
        tzOffsetMin: req.query.tzOffsetMin ? Number(req.query.tzOffsetMin) : 0,
        bypassCache: req.query.refresh === '1',
      });
      res.json(data);
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/journal', requireAuth, async (req, res, next) => {
    try {
      const data = await listJournalEntries(req.user.id, {
        animeId: req.query.animeId ? Number(req.query.animeId) : null,
        search: req.query.search ? String(req.query.search) : '',
        year: req.query.year ? Number(req.query.year) : null,
        mood: req.query.mood ? String(req.query.mood) : '',
        tag: req.query.tag ? String(req.query.tag) : '',
        entryType: req.query.entryType ? String(req.query.entryType) : '',
        from: req.query.from ? String(req.query.from) : null,
        to: req.query.to ? String(req.query.to) : null,
        milestonesOnly: req.query.milestonesOnly === 'true' || req.query.milestonesOnly === '1',
        includeSpoilers: req.query.includeSpoilers !== 'false',
        page: req.query.page ? Number(req.query.page) : 1,
        limit: req.query.limit ? Number(req.query.limit) : 150,
      });
      res.json(data);
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/journal/memories', requireAuth, async (req, res, next) => {
    try {
      const data = await buildPersonalMemories(req.user.id);
      res.json(data);
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/journal/export', requireAuth, async (req, res, next) => {
    try {
      const fmt = String(req.query.format || 'json');
      const data = await exportDiary(req.user.id, fmt);
      res.setHeader('Content-Type', data.contentType);
      res.setHeader('Content-Disposition', `attachment; filename="${data.filename}"`);
      res.send(data.content);
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/journal', requireAuth, async (req, res) => {
    try {
      const entry = await createJournalEntry(req.user.id, req.body || {});
      invalidateAnalyticsCache(req.user.id);
      res.status(201).json({ ok: true, entry });
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  app.patch('/api/journal/:id', requireAuth, async (req, res) => {
    try {
      const entry = await updateJournalEntry(req.user.id, Number(req.params.id), req.body || {});
      if (!entry) return res.status(404).json({ error: 'Diary entry not found' });
      res.json({ ok: true, entry });
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  app.delete('/api/journal/:id', requireAuth, async (req, res, next) => {
    try {
      const ok = await deleteJournalEntry(req.user.id, Number(req.params.id));
      invalidateAnalyticsCache(req.user.id);
      res.json({ ok });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/journal/retrospective', requireAuth, async (req, res, next) => {
    try {
      const year = req.query.year ? Number(req.query.year) : new Date().getFullYear();
      const data = await buildYearlyRetrospective(req.user.id, year);
      res.json(data);
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/compare', requireAuth, async (req, res) => {
    try {
      const a = Number(req.query.a);
      const b = Number(req.query.b);
      if (!a || !b || a === b) {
        return res.status(400).json({ error: 'Provide two distinct anime IDs (?a=ID&b=ID).' });
      }
      const result = await compareTwoAnime(req.user.id, a, b);
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });
}
