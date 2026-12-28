import db, { getIntegrationSettings, getAllAnimeForUser } from './db.js';
import { enqueueJob } from './jobs/queue.js';
import { registerJobHandler, startJobWorker, stopJobWorker, triggerWorkerNow } from './jobs/worker.js';
import { syncPlexForUser } from './integrations/plex.js';
import { syncJellyfinForUser } from './integrations/jellyfin.js';
import { syncEmbyForUser } from './integrations/emby.js';
import { syncArrStatusForUser } from './integrations/arr.js';
import { refreshWeeklyDiscovery } from './discovery.js';
import { refreshAiringSchedule } from './airing.js';
import { runMetadataRefreshJob } from './anilist.js';
import { syncCommunityMappingDataset } from './mapping/canonical.js';
import { rebuildUserEmbeddings } from './ai/tasteProfile.js';
import { getAllWatchSessionsForUser } from './rewatches/sessions.js';
import { createBackupSnapshot } from './backups.js';

let plexTimer = null;
let jellyfinTimer = null;
let embyTimer = null;
let arrTimer = null;
let airingInitTimer = null;
let airingTimer = null;
let discoveryTimer = null;
let mappingTimer = null;
let backupTimer = null;

async function getAllUsers() {
  return db.all(`SELECT id, role FROM users ORDER BY id ASC`);
}

async function getAutoSyncUsersForProvider(provider) {
  const users = await getAllUsers();
  const links = await db.all(
    `SELECT user_id, enabled, auto_sync, external_user_id FROM user_media_server_links WHERE provider = ?`,
    provider
  );
  const byUser = new Map(links.map((l) => [Number(l.user_id), l]));
  const eligible = [];

  for (const u of users) {
    const uid = Number(u.id);
    const link = byUser.get(uid);
    if (link) {
      if (Number(link.enabled) === 1 && Number(link.auto_sync) === 1) {
        eligible.push(uid);
      }
    } else if (u.role === 'admin') {
      // Only admin defaults to auto-sync until other users explicitly link their own media account!
      eligible.push(uid);
    }
  }
  return eligible;
}

export function registerAllBackgroundHandlers() {
  registerJobHandler('plex_sync', async (job, { reportProgress }) => {
    await reportProgress(15, 'Connecting to Plex Media Server');
    const res = await syncPlexForUser(job.user_id, { triggerType: job.payload?.triggerType || 'scheduled' });
    await reportProgress(100, res.summary || 'Plex sync completed');
    return res;
  });

  registerJobHandler('jellyfin_sync', async (job, { reportProgress }) => {
    await reportProgress(15, 'Connecting to Jellyfin Server');
    const res = await syncJellyfinForUser(job.user_id, { triggerType: job.payload?.triggerType || 'scheduled' });
    await reportProgress(100, res.summary || 'Jellyfin sync completed');
    return res;
  });

  registerJobHandler('emby_sync', async (job, { reportProgress }) => {
    await reportProgress(15, 'Connecting to Emby Server');
    const res = await syncEmbyForUser(job.user_id, { triggerType: job.payload?.triggerType || 'scheduled' });
    await reportProgress(100, res.summary || 'Emby sync completed');
    return res;
  });

  registerJobHandler('scheduled_backup', async (job, { reportProgress }) => {
    await reportProgress(25, 'Creating verified backup snapshot');
    const settings = await getIntegrationSettings();
    const keepCount = Math.max(1, Math.min(50, Number(settings.backup_retention_count || 10)));
    const snap = await createBackupSnapshot(job.user_id, {
      createdBy: 'scheduled',
      keepCount,
    });
    await reportProgress(100, `Backup saved (${snap.filename})`);
    return snap;
  });

  registerJobHandler('arr_sync', async (job, { reportProgress }) => {
    await reportProgress(20, 'Syncing Sonarr & Radarr monitoring status');
    const res = await syncArrStatusForUser(job.user_id);
    await reportProgress(100, `Synced ${res.matched || 0} series`);
    return res;
  });

  registerJobHandler('airing_refresh', async (job, { reportProgress }) => {
    await reportProgress(20, 'Refreshing airing calendar from AniList');
    const res = await refreshAiringSchedule(job.user_id);
    await reportProgress(100, `Checked ${res.checked} tracked shows`);
    return res;
  });

  registerJobHandler('discovery_refresh', async (job, { reportProgress }) => {
    await reportProgress(20, 'Computing hybrid weekly recommendations');
    const res = await refreshWeeklyDiscovery(job.user_id, { force: Boolean(job.payload?.force) });
    await reportProgress(100, `Generated ${res.count || 0} recommendations`);
    return res;
  });

  registerJobHandler('metadata_refresh', async (job) => {
    return runMetadataRefreshJob(job.payload || {});
  });

  registerJobHandler('mapping_sync', async (_job, { reportProgress }) => {
    await reportProgress(20, 'Refreshing anime ID cross-reference index');
    const res = await syncCommunityMappingDataset();
    await reportProgress(100, `Indexed ${res.fribbCount || 0} cross-references`);
    return res;
  });

  registerJobHandler('embeddings_rebuild', async (job, { reportProgress }) => {
    const userId = job.user_id;
    const [allAnime, allSessions] = await Promise.all([
      getAllAnimeForUser(userId),
      getAllWatchSessionsForUser(userId),
    ]);
    const sessionsByAnime = new Map();
    for (const s of allSessions) {
      if (!sessionsByAnime.has(s.anime_id)) sessionsByAnime.set(s.anime_id, []);
      sessionsByAnime.get(s.anime_id).push(s);
    }
    return rebuildUserEmbeddings(userId, allAnime, sessionsByAnime, { reportProgress });
  });
}

export async function restartMediaPolling() {
  if (plexTimer) {
    clearInterval(plexTimer);
    plexTimer = null;
  }
  if (jellyfinTimer) {
    clearInterval(jellyfinTimer);
    jellyfinTimer = null;
  }
  if (embyTimer) {
    clearInterval(embyTimer);
    embyTimer = null;
  }
  if (arrTimer) {
    clearInterval(arrTimer);
    arrTimer = null;
  }
  if (backupTimer) {
    clearInterval(backupTimer);
    backupTimer = null;
  }
  if (process.env.DISABLE_SCHEDULER === 'true') return;

  const settings = await getIntegrationSettings();

  const plexMins = Number(settings.plex_poll_interval_min ?? 20);
  if (settings.plex_url && settings.plex_token && settings.plex_library_section_id && plexMins > 0) {
    const clamped = Math.max(5, Math.min(180, plexMins));
    plexTimer = setInterval(async () => {
      const userIds = await getAutoSyncUsersForProvider('plex');
      for (const uid of userIds) {
        await enqueueJob({
          jobType: 'plex_sync',
          userId: uid,
          dedupeKey: `plex_sync:${uid}`,
          payload: { triggerType: 'scheduled' },
          priority: 15,
        }).catch(() => {});
      }
      triggerWorkerNow();
    }, clamped * 60 * 1000);
  }

  const jfMins = Number(settings.jellyfin_poll_interval_min ?? 20);
  if (settings.jellyfin_url && settings.jellyfin_api_key && jfMins > 0) {
    const clamped = Math.max(5, Math.min(180, jfMins));
    jellyfinTimer = setInterval(async () => {
      const userIds = await getAutoSyncUsersForProvider('jellyfin');
      for (const uid of userIds) {
        await enqueueJob({
          jobType: 'jellyfin_sync',
          userId: uid,
          dedupeKey: `jellyfin_sync:${uid}`,
          payload: { triggerType: 'scheduled' },
          priority: 15,
        }).catch(() => {});
      }
      triggerWorkerNow();
    }, clamped * 60 * 1000);
  }

  const embyMins = Number(settings.emby_poll_interval_min ?? 20);
  if (settings.emby_url && settings.emby_api_key && embyMins > 0) {
    const clamped = Math.max(5, Math.min(180, embyMins));
    embyTimer = setInterval(async () => {
      const userIds = await getAutoSyncUsersForProvider('emby');
      for (const uid of userIds) {
        await enqueueJob({
          jobType: 'emby_sync',
          userId: uid,
          dedupeKey: `emby_sync:${uid}`,
          payload: { triggerType: 'scheduled' },
          priority: 15,
        }).catch(() => {});
      }
      triggerWorkerNow();
    }, clamped * 60 * 1000);
  }

  if (settings.backup_schedule_enabled === 'true') {
    const intervalHours = Math.max(6, Math.min(168, Number(settings.backup_interval_hours || 24)));
    backupTimer = setInterval(async () => {
      const users = await getAllUsers();
      for (const u of users) {
        await enqueueJob({
          jobType: 'scheduled_backup',
          userId: Number(u.id),
          dedupeKey: `scheduled_backup:${u.id}`,
          priority: 60,
        }).catch(() => {});
      }
      triggerWorkerNow();
    }, intervalHours * 60 * 60 * 1000);
  }

  if (settings.sonarr_url && settings.sonarr_api_key) {
    arrTimer = setInterval(async () => {
      const users = await getAllUsers();
      for (const u of users) {
        await enqueueJob({
          jobType: 'arr_sync',
          userId: Number(u.id),
          dedupeKey: `arr_sync:${u.id}`,
          priority: 25,
        }).catch(() => {});
      }
      triggerWorkerNow();
    }, 30 * 60 * 1000);
  }
}

export const restartPlexPolling = restartMediaPolling;

export async function startBackgroundScheduler() {
  registerAllBackgroundHandlers();
  await startJobWorker();

  if (process.env.DISABLE_SCHEDULER === 'true') return;

  await restartMediaPolling();

  const enqueueAiring = async () => {
    const users = await getAllUsers();
    for (const u of users) {
      await enqueueJob({
        jobType: 'airing_refresh',
        userId: Number(u.id),
        dedupeKey: `airing:${u.id}`,
        priority: 30,
      }).catch(() => {});
    }
    triggerWorkerNow();
  };

  airingInitTimer = setTimeout(() => {
    airingInitTimer = null;
    enqueueAiring().catch(() => {});
  }, 45_000);

  airingTimer = setInterval(() => {
    enqueueAiring().catch(() => {});
  }, 6 * 60 * 60 * 1000);

  discoveryTimer = setInterval(async () => {
    const users = await getAllUsers();
    for (const u of users) {
      await enqueueJob({
        jobType: 'discovery_refresh',
        userId: Number(u.id),
        dedupeKey: `discovery:${u.id}`,
        payload: { force: false },
        priority: 40,
      }).catch(() => {});
    }
    triggerWorkerNow();
  }, 12 * 60 * 60 * 1000);

  mappingTimer = setInterval(async () => {
    await enqueueJob({
      jobType: 'mapping_sync',
      dedupeKey: 'mapping_sync:global',
      priority: 50,
    }).catch(() => {});
    triggerWorkerNow();
  }, 7 * 24 * 60 * 60 * 1000);
}

export async function stopBackgroundScheduler() {
  if (plexTimer) { clearInterval(plexTimer); plexTimer = null; }
  if (jellyfinTimer) { clearInterval(jellyfinTimer); jellyfinTimer = null; }
  if (embyTimer) { clearInterval(embyTimer); embyTimer = null; }
  if (arrTimer) { clearInterval(arrTimer); arrTimer = null; }
  if (airingInitTimer) { clearTimeout(airingInitTimer); airingInitTimer = null; }
  if (airingTimer) { clearInterval(airingTimer); airingTimer = null; }
  if (discoveryTimer) { clearInterval(discoveryTimer); discoveryTimer = null; }
  if (mappingTimer) { clearInterval(mappingTimer); mappingTimer = null; }
  if (backupTimer) { clearInterval(backupTimer); backupTimer = null; }
  await stopJobWorker();
}
