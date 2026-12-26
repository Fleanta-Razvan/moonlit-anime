import db, { getIntegrationSettings } from './db.js';
import { syncPlexForUser } from './integrations/plex.js';
import { refreshWeeklyDiscovery } from './discovery.js';
import { refreshAiringSchedule } from './airing.js';

let plexTimer = null;
let airingInitTimer = null;
let airingTimer = null;
let discoveryTimer = null;
const running = { plex: false, airing: false, discovery: false };

function getScheduledUsers() {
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
    if (running.plex) return;
    running.plex = true;
    try {
      for (const u of getScheduledUsers()) {
        try {
          await syncPlexForUser(u.id);
        } catch (err) {
          console.error('[Scheduler] Plex poll error:', err.message);
        }
      }
    } finally {
      running.plex = false;
    }
  }, clampedMins * 60 * 1000);
}

export function startBackgroundScheduler() {
  if (process.env.DISABLE_SCHEDULER === 'true') return;

  restartPlexPolling();

  const runAiring = async () => {
    if (running.airing) return;
    running.airing = true;
    try {
      for (const u of getScheduledUsers()) {
        await refreshAiringSchedule(u.id).catch(() => {});
      }
    } finally {
      running.airing = false;
    }
  };

  // Check airing schedule every 6 hours (initial gentle run after 45s)
  airingInitTimer = setTimeout(() => {
    airingInitTimer = null;
    runAiring();
  }, 45000);

  airingTimer = setInterval(runAiring, 6 * 60 * 60 * 1000);

  // Weekly discovery check every 12 hours (idempotent per ISO week)
  discoveryTimer = setInterval(async () => {
    if (running.discovery) return;
    running.discovery = true;
    try {
      for (const u of getScheduledUsers()) {
        await refreshWeeklyDiscovery(u.id, { force: false }).catch(() => {});
      }
    } finally {
      running.discovery = false;
    }
  }, 12 * 60 * 60 * 1000);
}

export function stopBackgroundScheduler() {
  if (plexTimer) { clearInterval(plexTimer); plexTimer = null; }
  if (airingInitTimer) { clearTimeout(airingInitTimer); airingInitTimer = null; }
  if (airingTimer) { clearInterval(airingTimer); airingTimer = null; }
  if (discoveryTimer) { clearInterval(discoveryTimer); discoveryTimer = null; }
}
