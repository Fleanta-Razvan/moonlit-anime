import db, { safeJsonParse } from '../db.js';
import { enqueueJob } from '../jobs/queue.js';

const inFlight = new Map();
const providerThrottleChains = new Map();
const providerLastRequest = new Map();

const PROVIDER_MIN_GAPS_MS = {
  anilist: 750,
  jikan: 450,
  anidb: 2200,
  tvdb: 300,
  fribb: 1000,
  default: 250,
};

export const DEFAULT_CACHE_TTL_MS = Number(process.env.METADATA_CACHE_TTL_MS || 24 * 60 * 60 * 1000);
export const DEFAULT_STALE_WINDOW_MS = Number(
  process.env.METADATA_STALE_WINDOW_MS || 30 * 24 * 60 * 60 * 1000
);

export class ProviderRateLimitError extends Error {
  constructor(provider, retryAfterMs, status = 429) {
    super(`${provider} rate limited (HTTP ${status}); retry in ${Math.ceil(retryAfterMs / 1000)}s`);
    this.name = 'ProviderRateLimitError';
    this.provider = provider;
    this.status = status;
    this.retryAfterMs = retryAfterMs;
    this.retryable = true;
  }
}

function throttleProvider(provider) {
  const minGap = PROVIDER_MIN_GAPS_MS[provider] ?? PROVIDER_MIN_GAPS_MS.default;
  const prev = providerThrottleChains.get(provider) || Promise.resolve();
  const slot = prev.then(async () => {
    const now = Date.now();
    const last = providerLastRequest.get(provider) || 0;
    const wait = minGap - (now - last);
    if (wait > 0) {
      await new Promise((r) => setTimeout(r, wait));
    }
    providerLastRequest.set(provider, Date.now());
  });
  providerThrottleChains.set(provider, slot.catch(() => {}));
  return slot;
}

export async function getProviderRateLimitState(provider) {
  const row = await db.get('SELECT * FROM provider_rate_limits WHERE provider = ?', provider);
  if (!row) return null;
  return {
    ...row,
    remaining: row.remaining !== null && row.remaining !== undefined ? Number(row.remaining) : null,
    consecutive_failures: Number(row.consecutive_failures || 0),
    last_status: row.last_status !== null && row.last_status !== undefined ? Number(row.last_status) : null,
    in_cooldown: Boolean(row.retry_after_until && new Date(row.retry_after_until).getTime() > Date.now()),
  };
}

export async function recordProviderSuccess(provider, headers = null) {
  const remainingRaw = headers?.get?.('x-ratelimit-remaining');
  const resetRaw = headers?.get?.('x-ratelimit-reset');
  const remaining = remainingRaw !== null && remainingRaw !== undefined ? Number(remainingRaw) : null;
  const resetAt =
    resetRaw && Number.isFinite(Number(resetRaw))
      ? new Date(Number(resetRaw) * 1000).toISOString()
      : null;

  await db.run(
    `INSERT INTO provider_rate_limits (provider, remaining, reset_at, retry_after_until, consecutive_failures, last_status, updated_at)
     VALUES (?, ?, ?, NULL, 0, 200, datetime('now'))
     ON CONFLICT(provider) DO UPDATE SET
       remaining = excluded.remaining,
       reset_at = excluded.reset_at,
       retry_after_until = NULL,
       consecutive_failures = 0,
       last_status = 200,
       updated_at = datetime('now')`,
    provider,
    Number.isFinite(remaining) ? remaining : null,
    resetAt
  );
}

export async function recordProviderFailure(provider, status = 500, retryAfterHeader = null) {
  const prev = await getProviderRateLimitState(provider);
  const failures = (prev?.consecutive_failures || 0) + 1;
  let backoffMs;
  if (retryAfterHeader) {
    const parsedSec = Number(retryAfterHeader);
    if (Number.isFinite(parsedSec) && parsedSec > 0) {
      backoffMs = Math.min(15 * 60 * 1000, parsedSec * 1000);
    } else {
      const targetMs = Date.parse(retryAfterHeader);
      backoffMs = Number.isFinite(targetMs) ? Math.max(1000, targetMs - Date.now()) : 15000;
    }
  } else if (status === 429) {
    backoffMs = Math.min(15 * 60 * 1000, 15000 * Math.pow(2, Math.min(5, failures - 1)));
  } else {
    backoffMs = Math.min(10 * 60 * 1000, 5000 * Math.pow(2, Math.min(5, failures - 1)));
  }
  const retryAfterUntil = new Date(Date.now() + backoffMs).toISOString();

  await db.run(
    `INSERT INTO provider_rate_limits (provider, remaining, reset_at, retry_after_until, consecutive_failures, last_status, updated_at)
     VALUES (?, 0, ?, ?, ?, ?, datetime('now'))
     ON CONFLICT(provider) DO UPDATE SET
       remaining = CASE WHEN excluded.last_status = 429 THEN 0 ELSE provider_rate_limits.remaining END,
       retry_after_until = excluded.retry_after_until,
       consecutive_failures = excluded.consecutive_failures,
       last_status = excluded.last_status,
       updated_at = datetime('now')`,
    provider,
    retryAfterUntil,
    retryAfterUntil,
    failures,
    status
  );
  return { backoffMs, retryAfterUntil, failures };
}

export async function readMetadataCacheEntry(cacheKey) {
  const row = await db.get('SELECT * FROM metadata_cache WHERE cache_key = ?', cacheKey);
  if (!row) return null;
  const now = Date.now();
  const expiresMs = new Date(row.expires_at).getTime();
  const staleMs = new Date(row.stale_until).getTime();
  return {
    cacheKey: row.cache_key,
    provider: row.provider,
    payload: safeJsonParse(row.payload_json, null),
    etag: row.etag,
    fetchedAt: row.fetched_at,
    expiresAt: row.expires_at,
    staleUntil: row.stale_until,
    failureCount: Number(row.failure_count || 0),
    lastError: row.last_error,
    isFresh: now < expiresMs,
    isUsableStale: now < staleMs,
  };
}

export async function writeMetadataCacheEntry({
  cacheKey,
  provider,
  payload,
  ttlMs = DEFAULT_CACHE_TTL_MS,
  staleWindowMs = DEFAULT_STALE_WINDOW_MS,
  etag = null,
}) {
  const now = Date.now();
  const fetchedAt = new Date(now).toISOString();
  const expiresAt = new Date(now + Math.max(1000, ttlMs)).toISOString();
  const staleUntil = new Date(now + Math.max(ttlMs, staleWindowMs)).toISOString();
  await db.run(
    `INSERT INTO metadata_cache (
       cache_key, provider, payload_json, etag, fetched_at, expires_at, stale_until,
       failure_count, next_retry_at, last_error
     ) VALUES (?, ?, ?, ?, ?, ?, ?, 0, NULL, NULL)
     ON CONFLICT(cache_key) DO UPDATE SET
       provider = excluded.provider,
       payload_json = excluded.payload_json,
       etag = excluded.etag,
       fetched_at = excluded.fetched_at,
       expires_at = excluded.expires_at,
       stale_until = excluded.stale_until,
       failure_count = 0,
       next_retry_at = NULL,
       last_error = NULL`,
    cacheKey,
    provider,
    JSON.stringify(payload),
    etag,
    fetchedAt,
    expiresAt,
    staleUntil
  );
}

export async function recordCacheEntryFailure(cacheKey, errorMsg, delayMs = 30000) {
  const nextRetry = new Date(Date.now() + delayMs).toISOString();
  await db.run(
    `UPDATE metadata_cache
     SET failure_count = failure_count + 1,
         next_retry_at = ?,
         last_error = ?
     WHERE cache_key = ?`,
    nextRetry,
    String(errorMsg || '').slice(0, 400),
    cacheKey
  );
}

/**
 * Performs a rate-limit-aware fetch with HTTP 429 exponential backoff handling.
 */
export async function rateLimitedFetch(provider, url, options = {}, { maxRetries = 2, timeoutMs = 12000 } = {}) {
  const state = await getProviderRateLimitState(provider);
  if (state?.in_cooldown) {
    const remainingMs = Math.max(1000, new Date(state.retry_after_until).getTime() - Date.now());
    throw new ProviderRateLimitError(provider, remainingMs, state.last_status || 429);
  }

  let attempt = 0;
  let lastError = null;
  while (attempt <= maxRetries) {
    await throttleProvider(provider);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, {
        ...options,
        signal: controller.signal,
      });

      if (res.status === 429) {
        const retryHeader = res.headers.get('retry-after');
        const { backoffMs } = await recordProviderFailure(provider, 429, retryHeader);
        if (attempt < maxRetries && backoffMs <= 4000) {
          attempt += 1;
          await new Promise((r) => setTimeout(r, backoffMs));
          continue;
        }
        throw new ProviderRateLimitError(provider, backoffMs, 429);
      }

      if (res.status >= 500) {
        const { backoffMs } = await recordProviderFailure(provider, res.status, null);
        if (attempt < maxRetries && backoffMs <= 3000) {
          attempt += 1;
          await new Promise((r) => setTimeout(r, backoffMs));
          continue;
        }
        const text = await res.text().catch(() => '');
        const err = new Error(`${provider} HTTP ${res.status}: ${text.slice(0, 180)}`);
        err.status = res.status;
        err.retryAfterMs = backoffMs;
        throw err;
      }

      if (res.ok) {
        await recordProviderSuccess(provider, res.headers);
      }
      return res;
    } catch (err) {
      lastError = err;
      if (err instanceof ProviderRateLimitError) throw err;
      if (attempt < maxRetries && (err.name === 'AbortError' || err.code === 'ECONNRESET')) {
        attempt += 1;
        await new Promise((r) => setTimeout(r, 600 * Math.pow(2, attempt)));
        continue;
      }
      await recordProviderFailure(provider, err.status || 503, null).catch(() => {});
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastError || new Error(`${provider} fetch failed`);
}

/**
 * Stale-while-revalidate database-backed cache with request deduplication,
 * background refresh scheduling, and graceful degradation on provider failure / 429.
 */
export async function fetchWithMetadataCache({
  cacheKey,
  provider,
  ttlMs = DEFAULT_CACHE_TTL_MS,
  staleWindowMs = DEFAULT_STALE_WINDOW_MS,
  fetcher,
  allowStaleOnError = true,
  backgroundRefreshJob = null,
  forceRefresh = false,
}) {
  const existing = await readMetadataCacheEntry(cacheKey);

  // 1. Fresh cache hit -> instant return
  if (!forceRefresh && existing && existing.isFresh && existing.payload !== null) {
    return { data: existing.payload, source: 'cache_fresh', stale: false, error: null };
  }

  // 2. Stale-while-revalidate -> return cached immediately and refresh asynchronously
  if (!forceRefresh && existing && existing.isUsableStale && existing.payload !== null) {
    if (!inFlight.has(cacheKey)) {
      const bg = (async () => {
        try {
          const fresh = await fetcher();
          if (fresh !== null && fresh !== undefined) {
            await writeMetadataCacheEntry({ cacheKey, provider, payload: fresh, ttlMs, staleWindowMs });
          }
        } catch (err) {
          await recordCacheEntryFailure(cacheKey, err.message, err.retryAfterMs || 60000).catch(() => {});
          if (backgroundRefreshJob) {
            await enqueueJob({
              jobType: 'metadata_refresh',
              dedupeKey: `meta:${cacheKey}`,
              payload: { cacheKey, provider, ...backgroundRefreshJob },
              delayMs: err.retryAfterMs || 30000,
              priority: 20,
            }).catch(() => {});
          }
        } finally {
          inFlight.delete(cacheKey);
        }
      })();
      inFlight.set(cacheKey, bg);
    }
    return { data: existing.payload, source: 'cache_stale_revalidating', stale: true, error: null };
  }

  // 3. Deduplicate concurrent misses for the exact same key
  if (inFlight.has(cacheKey)) {
    try {
      const data = await inFlight.get(cacheKey);
      return { data, source: 'deduplicated_live', stale: false, error: null };
    } catch (err) {
      if (allowStaleOnError && existing?.payload !== null && existing?.payload !== undefined) {
        return { data: existing.payload, source: 'cache_degraded_fallback', stale: true, error: err.message };
      }
      throw err;
    }
  }

  const livePromise = (async () => {
    const fresh = await fetcher();
    if (fresh !== null && fresh !== undefined) {
      await writeMetadataCacheEntry({ cacheKey, provider, payload: fresh, ttlMs, staleWindowMs });
    }
    return fresh;
  })();

  inFlight.set(cacheKey, livePromise);
  try {
    const data = await livePromise;
    return { data, source: 'live', stale: false, error: null };
  } catch (err) {
    await recordCacheEntryFailure(cacheKey, err.message, err.retryAfterMs || 60000).catch(() => {});
    if (backgroundRefreshJob) {
      await enqueueJob({
        jobType: 'metadata_refresh',
        dedupeKey: `meta:${cacheKey}`,
        payload: { cacheKey, provider, ...backgroundRefreshJob },
        delayMs: err.retryAfterMs || 30000,
        priority: 20,
      }).catch(() => {});
    }
    if (allowStaleOnError && existing?.payload !== null && existing?.payload !== undefined) {
      return { data: existing.payload, source: 'cache_degraded_fallback', stale: true, error: err.message };
    }
    throw err;
  } finally {
    inFlight.delete(cacheKey);
  }
}

export async function getMetadataCacheHealth() {
  const counts = await db.all(
    `SELECT provider, COUNT(*) AS entries,
            SUM(CASE WHEN failure_count > 0 THEN 1 ELSE 0 END) AS failing_entries
     FROM metadata_cache
     GROUP BY provider`
  );
  const limits = await db.all('SELECT * FROM provider_rate_limits ORDER BY provider ASC');
  return {
    providers: counts.map((c) => ({
      provider: c.provider,
      entries: Number(c.entries || 0),
      failingEntries: Number(c.failing_entries || 0),
    })),
    rateLimits: limits.map((l) => ({
      provider: l.provider,
      remaining: l.remaining !== null ? Number(l.remaining) : null,
      inCooldown: Boolean(l.retry_after_until && new Date(l.retry_after_until).getTime() > Date.now()),
      retryAfterUntil: l.retry_after_until,
      consecutiveFailures: Number(l.consecutive_failures || 0),
      lastStatus: l.last_status !== null ? Number(l.last_status) : null,
    })),
  };
}
