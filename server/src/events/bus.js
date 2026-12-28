import crypto from 'crypto';

/**
 * Centralized Internal Event Bus connecting Moonlit Anime subsystems
 * (library, episodes, ratings, recommendations, diary, imports, media servers)
 * to the Visual Automation Engine and Controlled Plugin Runtime.
 *
 * Guarantees:
 * - Every event carries a deterministic or unique `eventId` for idempotency.
 * - Tracks recursion `depth` and `originWorkflowId` so automations & plugins
 *   can NEVER create infinite trigger loops.
 * - Subscriber failures are strictly isolated and never break core API responses.
 */

export const APP_EVENTS = Object.freeze({
  ANIME_ADDED: 'anime.added',
  ANIME_STATUS_CHANGED: 'anime.status_changed',
  ANIME_RATED: 'anime.rated',
  EPISODE_WATCHED: 'episode.watched',
  EPISODE_RATED: 'episode.rated',
  RECOMMENDATION_GENERATED: 'recommendation.generated',
  RECOMMENDATION_FEEDBACK: 'recommendation.feedback',
  AIRING_RELEASED: 'episode.aired',
  MEDIA_AVAILABLE: 'media.available',
  DOWNLOAD_COMPLETED: 'download.completed',
  IMPORT_COMPLETED: 'import.completed',
  DIARY_CREATED: 'diary.created',
  SCHEDULE_TICK: 'schedule.tick',
});

const listeners = new Map(); // subscriberId -> { events: Set|null, fn }
const recentEvents = [];
const MAX_RECENT_EVENTS = 100;

export function registerEventSubscriber(subscriberId, handlerFn, events = null) {
  listeners.set(subscriberId, {
    events: Array.isArray(events) && events.length > 0 ? new Set(events) : null,
    fn: handlerFn,
  });
}

export function unregisterEventSubscriber(subscriberId) {
  listeners.delete(subscriberId);
}

export function getRecentBusEvents(limit = 30) {
  return recentEvents.slice(-Math.max(1, Math.min(100, Number(limit) || 30))).reverse();
}

/**
 * Emits an internal domain event asynchronously with strict loop-depth & error isolation.
 * Callers can await `emitAppEvent` (e.g. in tests or deterministic flows) or fire-and-forget.
 */
export async function emitAppEvent(
  eventType,
  {
    userId = null,
    payload = {},
    eventId = null,
    depth = 0,
    originWorkflowId = null,
    originPluginId = null,
  } = {}
) {
  if (!eventType) return { dispatched: 0, results: [] };
  const safeDepth = Number(depth || 0);
  if (safeDepth > 3) {
    return { dispatched: 0, blockedByDepth: true, results: [] };
  }

  const envelope = {
    eventId: eventId || `${eventType}:${userId ?? 'sys'}:${crypto.randomUUID()}`,
    type: eventType,
    eventType,
    userId: userId !== null && userId !== undefined ? Number(userId) : null,
    payload: payload || {},
    depth: safeDepth,
    originWorkflowId: originWorkflowId ? Number(originWorkflowId) : null,
    originPluginId: originPluginId || null,
    timestamp: new Date().toISOString(),
  };

  recentEvents.push({
    eventId: envelope.eventId,
    eventType: envelope.eventType,
    userId: envelope.userId,
    depth: envelope.depth,
    timestamp: envelope.timestamp,
  });
  if (recentEvents.length > MAX_RECENT_EVENTS) {
    recentEvents.splice(0, recentEvents.length - MAX_RECENT_EVENTS);
  }

  const results = [];
  for (const [subId, sub] of listeners.entries()) {
    if (sub.events && !sub.events.has(eventType)) continue;
    try {
      const r = await sub.fn(envelope);
      results.push({ subscriberId: subId, ok: true, result: r });
    } catch (err) {
      results.push({ subscriberId: subId, ok: false, error: err?.message || String(err) });
    }
  }
  return { dispatched: results.length, eventId: envelope.eventId, results };
}
