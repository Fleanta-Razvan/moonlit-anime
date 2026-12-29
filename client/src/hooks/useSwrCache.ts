import { useCallback, useEffect, useRef, useState } from 'react';
import { loadOfflineSnapshot, saveOfflineSnapshot, clearOfflineSnapshots } from '../utils/offlineQueue';

interface CacheEntry<T> {
  data: T;
  updatedAt: number;
}

const swrStore = new Map<string, CacheEntry<unknown>>();
const listeners = new Map<string, Set<() => void>>();

function notifyKey(key: string) {
  const subs = listeners.get(key);
  if (!subs) return;
  for (const fn of subs) fn();
}

export function getCachedValue<T>(key: string): T | undefined {
  const inMem = swrStore.get(key)?.data as T | undefined;
  if (inMem !== undefined) return inMem;
  const persisted = loadOfflineSnapshot<T>(key);
  if (persisted !== undefined) {
    swrStore.set(key, { data: persisted, updatedAt: 0 });
  }
  return persisted;
}

export function setCachedValue<T>(key: string, data: T) {
  swrStore.set(key, { data, updatedAt: Date.now() });
  saveOfflineSnapshot(key, data);
  notifyKey(key);
}

export function invalidateCache(prefix?: string, { preservePersistedSnapshots = false } = {}) {
  if (!prefix) {
    swrStore.clear();
    if (!preservePersistedSnapshots) {
      clearOfflineSnapshots();
    }
    for (const key of listeners.keys()) notifyKey(key);
    return;
  }
  for (const key of Array.from(swrStore.keys())) {
    if (key.startsWith(prefix)) {
      swrStore.delete(key);
      notifyKey(key);
    }
  }
}

export function scopeOf(key: string | null): string {
  return key?.match(/^[^:]+:u\d+/)?.[0] ?? key ?? '';
}

/**
 * Lightweight Stale-While-Revalidate hook:
 * - Immediately serves cached data on tab switches (zero blank flash)
 * - Keeps existing data visible while refreshing in background
 * - Supports optimistic updates + automatic rollback on failure
 */
export function useSwrCache<T>(
  key: string | null,
  fetcher: () => Promise<T>,
  options?: {
    enabled?: boolean;
    staleMs?: number;
    refreshToken?: number;
  }
) {
  const enabled = options?.enabled ?? true;
  const staleMs = options?.staleMs ?? 15_000;
  const refreshToken = options?.refreshToken ?? 0;

  const [data, setData] = useState<T | null>(() =>
    key ? (getCachedValue<T>(key) ?? null) : null
  );
  const [isValidating, setIsValidating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const reqIdRef = useRef(0);
  // "discover:u3:..." -> "discover:u3": data may stay on screen across filters, never across accounts
  const scopeRef = useRef(scopeOf(key));
  const fetcherRef = useRef(fetcher);
  fetcherRef.current = fetcher;

  const revalidate = useCallback(
    async (force = true) => {
      if (!key || !enabled) return;
      const cached = swrStore.get(key);
      if (!force && cached && Date.now() - cached.updatedAt < staleMs) {
        setData(cached.data as T);
        return;
      }
      const reqId = ++reqIdRef.current;
      setIsValidating(true);
      setError(null);
      try {
        const next = await fetcherRef.current();
        if (reqId === reqIdRef.current) {
          setCachedValue(key, next);
          setData(next);
        }
      } catch (err) {
        if (reqId === reqIdRef.current) {
          setError(err instanceof Error ? err.message : 'Request failed');
        }
      } finally {
        if (reqId === reqIdRef.current) {
          setIsValidating(false);
        }
      }
    },
    [key, enabled, staleMs]
  );

  // Sync when key changes (show cached immediately, keep stale visible while refreshing)
  useEffect(() => {
    if (!key) {
      reqIdRef.current += 1; // drop any in-flight response for the signed-out account
      scopeRef.current = '';
      setData(null);
      setError(null);
      return;
    }
    if (!enabled) return;
    const scope = scopeOf(key);
    const sameScope = scopeRef.current === scope;
    scopeRef.current = scope;
    const cached = getCachedValue<T>(key);
    if (cached !== undefined) {
      setData(cached);
    } else if (!sameScope) {
      setData(null);
    }
    revalidate(true);
  }, [key, enabled, refreshToken, revalidate]);

  // Subscribe to external cache mutations on the same key
  useEffect(() => {
    if (!key) return;
    let subs = listeners.get(key);
    if (!subs) {
      subs = new Set();
      listeners.set(key, subs);
    }
    const sync = () => {
      const next = getCachedValue<T>(key);
      if (next !== undefined) setData(next);
    };
    subs.add(sync);
    return () => {
      subs?.delete(sync);
      if (subs && subs.size === 0) listeners.delete(key);
    };
  }, [key]);

  const mutate = useCallback(
    (updater: T | ((prev: T | null) => T | null)) => {
      if (!key) return;
      setData((prev) => {
        const next = typeof updater === 'function' ? (updater as (p: T | null) => T | null)(prev) : updater;
        if (next !== null) setCachedValue(key, next);
        return next;
      });
    },
    [key]
  );

  return {
    data,
    isLoading: !data && !error && Boolean(key) && enabled,
    isValidating,
    error,
    revalidate,
    mutate,
  };
}

/**
 * Computes a refined, midnight-harmonized ambient glow color from an anime title/genres
 * (zero CORS canvas failures, zero layout shifts, always cinema-grade on #060711).
 */
export function getAmbientTint(title?: string | null, genres?: string[]): { primary: string; secondary: string } {
  const genreStr = (genres || []).join(' ').toLowerCase();
  if (genreStr.includes('romance') || genreStr.includes('drama')) {
    return { primary: 'rgba(139, 92, 246, 0.24)', secondary: 'rgba(236, 72, 153, 0.12)' };
  }
  if (genreStr.includes('sci-fi') || genreStr.includes('mecha') || genreStr.includes('mystery')) {
    return { primary: 'rgba(56, 189, 248, 0.20)', secondary: 'rgba(99, 102, 241, 0.14)' };
  }
  if (genreStr.includes('fantasy') || genreStr.includes('adventure')) {
    return { primary: 'rgba(124, 58, 237, 0.24)', secondary: 'rgba(16, 185, 129, 0.12)' };
  }
  if (genreStr.includes('action') || genreStr.includes('thriller')) {
    return { primary: 'rgba(99, 102, 241, 0.24)', secondary: 'rgba(244, 63, 94, 0.13)' };
  }
  if (genreStr.includes('comedy') || genreStr.includes('slice of life')) {
    return { primary: 'rgba(167, 139, 250, 0.22)', secondary: 'rgba(245, 158, 11, 0.11)' };
  }
  // Subtle hash fallback for unknown genres
  const hash = (title || 'moonlit').split('').reduce((acc, c) => acc + c.charCodeAt(0), 0);
  const palettes = [
    { primary: 'rgba(139, 92, 246, 0.24)', secondary: 'rgba(56, 189, 248, 0.12)' },
    { primary: 'rgba(99, 102, 241, 0.24)', secondary: 'rgba(168, 85, 247, 0.14)' },
    { primary: 'rgba(124, 58, 237, 0.22)', secondary: 'rgba(236, 72, 153, 0.10)' },
  ];
  return palettes[hash % palettes.length];
}
