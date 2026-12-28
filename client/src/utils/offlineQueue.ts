export interface QueuedMutation {
  id: string;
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
}

const QUEUE_KEY = 'moonlit_offline_mutation_queue_v1';
const SNAPSHOT_PREFIX = 'moonlit_offline_snapshot_v1:';
const listeners = new Set<() => void>();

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

export function saveOfflineSnapshot(key: string, data: unknown) {
  if (typeof window === 'undefined' || !window.localStorage) return;
  // Only persist library/discover/analytics snapshots (keep storage compact)
  if (!key.startsWith('discover:') && !key.startsWith('watchlist:') && !key.startsWith('analytics')) {
    return;
  }
  try {
    window.localStorage.setItem(
      `${SNAPSHOT_PREFIX}${key}`,
      JSON.stringify({ savedAt: Date.now(), data })
    );
  } catch {
    // localStorage quota exceeded — silently ignore
  }
}

export function loadOfflineSnapshot<T>(key: string): T | undefined {
  if (typeof window === 'undefined' || !window.localStorage) return undefined;
  try {
    const raw = window.localStorage.getItem(`${SNAPSHOT_PREFIX}${key}`);
    if (!raw) return undefined;
    const parsed = JSON.parse(raw);
    return parsed?.data as T | undefined;
  } catch {
    return undefined;
  }
}

export function clearOfflineSnapshots() {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    for (let i = window.localStorage.length - 1; i >= 0; i -= 1) {
      const k = window.localStorage.key(i);
      if (k && k.startsWith(SNAPSHOT_PREFIX)) {
        window.localStorage.removeItem(k);
      }
    }
  } catch {
    // ignore
  }
}

export function listOfflineMutations(): QueuedMutation[] {
  if (typeof window === 'undefined' || !window.localStorage) return [];
  try {
    const raw = window.localStorage.getItem(QUEUE_KEY);
    if (!raw) return [];
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? arr : [];
  } catch {
    return [];
  }
}

function writeQueue(items: QueuedMutation[]) {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(QUEUE_KEY, JSON.stringify(items));
  } catch {
    // ignore
  }
  notify();
}

export function enqueueOfflineMutation(
  entry: Omit<QueuedMutation, 'id' | 'createdAt'>
): QueuedMutation {
  const queue = listOfflineMutations();
  const next: QueuedMutation = {
    ...entry,
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    createdAt: new Date().toISOString(),
  };

  // Coalesce consecutive PATCH mutations to the same anime URL to keep replay clean
  const existingIdx = queue.findIndex((q) => q.method === next.method && q.url === next.url);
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
  writeQueue(queue);
  return next;
}

export function clearOfflineQueue() {
  writeQueue([]);
}

/**
 * Replays queued offline mutations when connectivity returns.
 * Checks live episode counts to avoid regressing progress if another device synced ahead.
 */
export async function flushOfflineQueue(): Promise<OfflineFlushResult> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return { synced: 0, failed: 0, conflicts: [], remaining: listOfflineMutations().length };
  }

  const queue = listOfflineMutations();
  if (!queue.length) return { synced: 0, failed: 0, conflicts: [], remaining: 0 };

  let synced = 0;
  let failed = 0;
  const conflicts: string[] = [];
  const remaining: QueuedMutation[] = [];

  for (const item of queue) {
    try {
      const payloadToSend = { ...item.body };

      // Conflict detection for anime progress updates
      if (item.method === 'PATCH' && item.animeId && payloadToSend.episodes_watched !== undefined) {
        const liveRes = await fetch(`/api/anime/${item.animeId}`, { credentials: 'include' });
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

      const res = await fetch(item.url, {
        method: item.method,
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payloadToSend),
      });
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

  writeQueue(remaining);
  return { synced, failed, conflicts, remaining: remaining.length };
}
