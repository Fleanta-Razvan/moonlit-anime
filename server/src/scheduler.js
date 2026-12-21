import db, { getIntegrationSettings } from './db.js';
import { syncPlexForUser } from './integrations/plex.js';
import { refreshWeeklyDiscovery } from './discovery.js';
import { refreshAiringSchedule } from './airing.js';

let plexTimer = null;
let airingTimer = null;
let discoveryTimer = null;

function getAdminUsers() {
  return db.prepare(`SELECT id FROM users ORDER BY id ASC LIMIT 5`).all();
}

export function restartPlexPolling() {
  if (plexTimer) {
    clearInterval(plexTimer);
    plexTimer = null;
  }
  if (process.env.DISABLE_SCHEDULER === 'true') return;

  const settings = getIntegrationSettings();
  const mins = Number(settings.plex_poll_interval_min ?? 20);
  if (!settings.plex_url || !settings.plex_token || !settings.plex_library_section_id || mins <= 0) {
    return;
  }
  const clampedMins = Math.max(5, Math.min(180, mins));
  plexTimer = setInterval(async () => {
    for (const u of getAdminUsers()) {
      try {
        await syncPlexForUser(u.id);
      } catch (err) {
        console.error('[Scheduler] Plex poll error:', err.message);
      }
    }
  }, clampedMins * 60 * 1000);
}

export function startBackgroundScheduler() {
  if (process.env.DISABLE_SCHEDULER === 'true') return;

  restartPlexPolling();

  // Check airing schedule every 6 hours (initial gentle run after 45s)
  setTimeout(async () => {
    for (const u of getAdminUsers()) {
      await refreshAiringSchedule(u.id).catch(() => {});
    }
  }, 45000);

  airingTimer = setInterval(async () => {
    for (const u of getAdminUsers()) {
      await refreshAiringSchedule(u.id).catch(() => {});
    }
  }, 6 * 60 * 60 * 1000);

  // Weekly discovery check every 12 hours (idempotent per ISO week)
  discoveryTimer = setInterval(async () => {
    for (const u of getAdminUsers()) {
      await refreshWeeklyDiscovery(u.id, { force: false }).catch(() => {});
    }
  }, 12 * 60 * 60 * 1000);
}

export function stopBackgroundScheduler() {
  if (plexTimer) clearInterval(plexTimer);
  if (airingTimer) clearInterval(airingTimer);
  if (discoveryTimer) clearInterval(discoveryTimer);
}
