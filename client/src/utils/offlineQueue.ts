export interface QueuedMutation {
  id: string;
  idempotencyKey: string;
  userId: number;
  method: 'PATCH' | 'PUT' | 'POST';
  url: string;
  body: Record<string, unknown>;
  animeId?: number;
  label: string;
  createdAt: string;
  expectedUpdatedAt?: string | null;
}

export interface OfflineFlushResult {
  synced: number;
  failed: number;
  conflicts: string[];
  remaining: number;
  authExpired: boolean;
  accountMismatch: boolean;
}

const LEGACY_QUEUE_KEY = 'moonlit_offline_mutation_queue_v1';
const LEGACY_SNAPSHOT_PREFIX = 'moonlit_offline_snapshot_v1:';
const QUEUE_PREFIX = 'moonlit_offline_queue_v2:u:';
const SNAPSHOT_PREFIX = 'moonlit_offline_snapshot_v2:u:';

let activeUserId: number | null = null;
let flushInFlight: Promise<OfflineFlushResult> | null = null;
let legacyPurged = false;
const listeners = new Set<() => void>();

function getStorage(): Storage | null {
  try {
    if (typeof globalThis !== 'undefined' && 'localStorage' in globalThis && globalThis.localStorage) {
      return globalThis.localStorage;
    }
  } catch {
    // storage disabled or sandboxed
  }
  return null;
}

function purgeLegacyUnscopedKeys() {
  if (legacyPurged) return;
  legacyPurged = true;
  const storage = getStorage();
  if (!storage) return;
  try {
    storage.removeItem(LEGACY_QUEUE_KEY);
    for (let i = storage.length - 1; i >= 0; i -= 1) {
      const k = storage.key(i);
      if (k && k.startsWith(LEGACY_SNAPSHOT_PREFIX)) {
        storage.removeItem(k);
      }
    }
  } catch {
    // ignore storage errors
  }
}

function queueKeyForUser(userId: number): string {
  return `${QUEUE_PREFIX}${userId}`;
}

function snapshotKeyForUser(userId: number, key: string): string {
  return `${SNAPSHOT_PREFIX}${userId}:${key}`;
}

function notify() {
  for (const fn of listeners) {
    try {
      fn();
    } catch {
      // ignore subscriber errors
    }
  }
}

export function subscribeOfflineState(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/**
 * Binds offline queues and snapshots strictly to the currently authenticated account.
 * Passing `null` on logout detaches the active user WITHOUT deleting their queued mutations,
 * so User A's offline edits remain safely isolated and ready when User A signs back in.
 */
export function setActiveOfflineUser(userId: number | null) {
  purgeLegacyUnscopedKeys();
  const normalized =
    userId !== null && userId !== undefined && Number.isFinite(Number(userId)) && Number(userId) > 0
      ? Number(userId)
      : null;
  if (activeUserId === normalized) return;
  activeUserId = normalized;
  notify();
}

export function getActiveOfflineUser(): number | null {
  return activeUserId;
}

export function saveOfflineSnapshot(key: string, data: unknown, userIdOverride?: number | null) {
  const uid = userIdOverride ?? activeUserId;
  if (!uid) return;
  const storage = getStorage();
  if (!storage) return;
  if (!key.startsWith('discover:') && !key.startsWith('watchlist:') && !key.startsWith('analytics')) {
    return;
  }
  try {
    storage.setItem(snapshotKeyForUser(uid, key), JSON.stringify({ savedAt: Date.now(), userId: uid, data }));
  } catch {
    // localStorage quota exceeded — ignore gracefully
  }
}

export function loadOfflineSnapshot<T>(key: string, userIdOverride?: number | null): T | undefined {
  const uid = userIdOverride ?? activeUserId;
  if (!uid) return undefined;
  const storage = getStorage();
  if (!storage) return undefined;
  try {
    const raw = storage.getItem(snapshotKeyForUser(uid, key));
    if (!raw) return undefined;
    const parsed = JSON.parse(raw);
    if (parsed?.userId !== undefined && Number(parsed.userId) !== uid) return undefined;
    return parsed?.data as T | undefined;
  } catch {
    return undefined;
  }
}

export function clearOfflineSnapshots(userIdOverride?: number | null) {
  const storage = getStorage();
  if (!storage) return;
  const uid = userIdOverride ?? activeUserId;
  const prefix = uid ? `${SNAPSHOT_PREFIX}${uid}:` : SNAPSHOT_PREFIX;
  try {
    for (let i = storage.length - 1; i >= 0; i -= 1) {
      const k = storage.key(i);
      if (k && k.startsWith(prefix)) {
        storage.removeItem(k);
      }
    }
  } catch {
    // ignore
  }
}

export function listOfflineMutations(userIdOverride?: number | null): QueuedMutation[] {
  purgeLegacyUnscopedKeys();
  const uid = userIdOverride ?? activeUserId;
  if (!uid) return [];
  const storage = getStorage();
  if (!storage) return [];
  try {
    const raw = storage.getItem(queueKeyForUser(uid));
    if (!raw) return [];
    const arr = JSON.parse(raw);
    if (!Array.isArray(arr)) return [];
    // Strict account ownership guard on read
    return arr.filter((item) => item && Number(item.userId) === uid);
  } catch {
    return [];
  }
}

function writeQueueForUser(uid: number, items: QueuedMutation[]) {
  const storage = getStorage();
  if (!storage) return;
  try {
    const safeItems = items.filter((item) => Number(item.userId) === uid);
    if (safeItems.length === 0) {
      storage.removeItem(queueKeyForUser(uid));
    } else {
      storage.setItem(queueKeyForUser(uid), JSON.stringify(safeItems));
    }
  } catch {
    // ignore
  }
  notify();
}

export function enqueueOfflineMutation(
  entry: Omit<QueuedMutation, 'id' | 'idempotencyKey' | 'createdAt' | 'userId'>,
  userIdOverride?: number | null
): QueuedMutation | null {
  const uid = userIdOverride ?? activeUserId;
  if (!uid) return null;

  const queue = listOfflineMutations(uid);
  const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const next: QueuedMutation = {
    ...entry,
    userId: uid,
    id,
    idempotencyKey: `offline-u${uid}-${id}`,
    createdAt: new Date().toISOString(),
  };

  // Coalesce consecutive PATCH mutations to the same anime URL for the same user
  const existingIdx = queue.findIndex(
    (q) => q.userId === uid && q.method === next.method && q.url === next.url
  );
  if (existingIdx >= 0 && next.method === 'PATCH') {
    queue[existingIdx] = {
      ...queue[existingIdx],
      body: { ...queue[existingIdx].body, ...next.body },
      label: next.label,
      createdAt: next.createdAt,
    };
  } else {
    queue.push(next);
  }
  writeQueueForUser(uid, queue);
  return next;
}

export function clearOfflineQueue(userIdOverride?: number | null) {
  const uid = userIdOverride ?? activeUserId;
  if (!uid) return;
  writeQueueForUser(uid, []);
}

/**
 * Replays queued offline mutations strictly for the currently authenticated user.
 * Guarantees:
 * - Never replays User A's mutations under User B's session.
 * - Pauses cleanly on HTTP 401 (expired session) without discarding queued mutations.
 * - Prevents duplicate concurrent flush runs.
 * - Checks live episode counts to avoid regressing progress if another device synced ahead.
 */
export async function flushOfflineQueue(
  expectedUserId?: number | null,
  fetchImpl: typeof fetch = fetch
): Promise<OfflineFlushResult> {
  const uid = expectedUserId ?? activeUserId;
  if (!uid || activeUserId === null || uid !== activeUserId) {
    return {
      synced: 0,
      failed: 0,
      conflicts: [],
      remaining: uid ? listOfflineMutations(uid).length : 0,
      authExpired: false,
      accountMismatch: Boolean(expectedUserId && activeUserId !== expectedUserId),
    };
  }

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return {
      synced: 0,
      failed: 0,
      conflicts: [],
      remaining: listOfflineMutations(uid).length,
      authExpired: false,
      accountMismatch: false,
    };
  }

  if (flushInFlight) return flushInFlight;

  const runner = (async (): Promise<OfflineFlushResult> => {
    const queue = listOfflineMutations(uid);
    if (!queue.length) {
      return { synced: 0, failed: 0, conflicts: [], remaining: 0, authExpired: false, accountMismatch: false };
    }

    let synced = 0;
    let failed = 0;
    let authExpired = false;
    let accountMismatch = false;
    const conflicts: string[] = [];
    const remaining: QueuedMutation[] = [];

    for (let i = 0; i < queue.length; i += 1) {
      const item = queue[i];

      // Abort immediately if the signed-in account changed mid-flush!
      if (activeUserId !== uid || Number(item.userId) !== uid) {
        accountMismatch = true;
        remaining.push(...queue.slice(i));
        break;
      }

      try {
        const payloadToSend = { ...item.body };

        // Conflict detection for anime progress updates
        if (item.method === 'PATCH' && item.animeId && payloadToSend.episodes_watched !== undefined) {
          const liveRes = await fetchImpl(`/api/anime/${item.animeId}`, { credentials: 'include' });
          if (liveRes.status === 401) {
            authExpired = true;
            remaining.push(...queue.slice(i));
            break;
          }
          if (liveRes.ok) {
            const live = await liveRes.json();
            const liveEp = Number(live?.episodes_watched || 0);
            const queuedEp = Number(payloadToSend.episodes_watched || 0);
            if (liveEp > queuedEp) {
              payloadToSend.episodes_watched = liveEp;
              conflicts.push(
                `"${live.title || item.label}": kept newer server progress (Ep ${liveEp} > offline Ep ${queuedEp})`
              );
            }
          }
        }

        const res = await fetchImpl(item.url, {
          method: item.method,
          credentials: 'include',
          headers: {
            'Content-Type': 'application/json',
            'X-Idempotency-Key': item.idempotencyKey || item.id,
          },
          body: JSON.stringify(payloadToSend),
        });

        if (res.status === 401) {
          // Session expired — pause flush and preserve EVERY remaining mutation safely!
          authExpired = true;
          remaining.push(...queue.slice(i));
          break;
        }

        if (!res.ok) {
          if (res.status >= 400 && res.status < 500) {
            const errBody = await res.json().catch(() => ({}));
            conflicts.push(`${item.label}: ${errBody.error || `HTTP ${res.status}`}`);
            failed += 1;
          } else {
            remaining.push(item);
            failed += 1;
          }
        } else {
          synced += 1;
        }
      } catch {
        remaining.push(item);
        failed += 1;
      }
    }

    writeQueueForUser(uid, remaining);
    return { synced, failed, conflicts, remaining: remaining.length, authExpired, accountMismatch };
  })();

  flushInFlight = runner;
  try {
    return await runner;
  } finally {
    flushInFlight = null;
  }
}
