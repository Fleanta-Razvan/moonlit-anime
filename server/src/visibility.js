/**
 * Visibility policy for data that comes from shared homelab services.
 *
 * - Administrators see everything.
 * - `allow_non_admin_arr=true` (the administrator's existing opt-in) shares download data:
 *   the Sonarr/Radarr queue and history, and qBittorrent torrents.
 * - Otherwise a user sees only progress for titles in their own library, without release
 *   names, paths, indexers or client details.
 * - Other people's playback sessions and Seerr requests are always administrator-only.
 */
import { getAppConfig } from './db.js';

export async function canUseArrDownloads(user) {
  if (!user) return false;
  if (user.role === 'admin') return true;
  return (await getAppConfig('allow_non_admin_arr', 'false')) === 'true';
}

export function restrictQueueToLibrary(queue) {
  return {
    ...queue,
    errors: [],
    items: (queue.items || [])
      .filter((item) => item.animeId)
      .map((item) => ({
        ...item,
        instanceName: '',
        releaseTitle: '',
        outputPath: '',
        indexer: '',
        downloadClient: '',
        errorMessage: item.errorMessage ? 'Download needs administrator attention.' : null,
      })),
  };
}

export async function scopeQueueForUser(queue, user) {
  return (await canUseArrDownloads(user)) ? queue : restrictQueueToLibrary(queue);
}

/** Strips topology, paths and other users' activity from a service health entry. */
export function sanitizeServiceForUser(service, user) {
  if (user?.role === 'admin') return service;
  const out = { ...service, url: undefined };
  for (const key of ['activeSessions', 'rootFolders', 'downloadClients', 'healthWarnings', 'requests']) {
    if (Array.isArray(out[key])) out[key] = [];
  }
  if (out.error) out.error = 'Service unavailable. An administrator can see the details.';
  return out;
}
