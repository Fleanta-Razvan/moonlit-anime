import crypto from 'crypto';
import db, { safeJsonParse } from '../db.js';

const WORKER_ID = `worker-${process.pid}-${crypto.randomBytes(4).toString('hex')}`;
export const LEASE_TIMEOUT_MS = Math.max(5000, Number(process.env.JOB_LEASE_TIMEOUT_MS || 5 * 60 * 1000));

function computeBackoffMs(attempt) {
  const base = Math.min(30 * 60 * 1000, 3000 * Math.pow(2, Math.max(0, attempt - 1)));
  const jitter = Math.floor(Math.random() * 1000);
  return base + jitter;
}

export function hydrateJob(row) {
  if (!row) return null;
  return {
    id: Number(row.id),
    job_type: row.job_type,
    dedupe_key: row.dedupe_key,
    user_id: row.user_id !== null && row.user_id !== undefined ? Number(row.user_id) : null,
    payload: safeJsonParse(row.payload_json, {}),
    status: row.status,
    priority: Number(row.priority || 10),
    attempts: Number(row.attempts || 0),
    max_attempts: Number(row.max_attempts || 4),
    run_after: row.run_after,
    locked_by: row.locked_by,
    locked_at: row.locked_at,
    lease_token: row.lease_token || null,
    lease_expires_at: row.lease_expires_at || null,
    started_at: row.started_at,
    finished_at: row.finished_at,
    progress_pct: Number(row.progress_pct || 0),
    progress_msg: row.progress_msg || '',
    result: safeJsonParse(row.result_json, null),
    last_error: row.last_error,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

/**
 * Enqueues a persistent background job with optional deduplication.
 * If an active ('queued' or 'running') job already exists with the same dedupeKey,
 * returns that job without creating a duplicate.
 */
export async function enqueueJob({
  jobType,
  userId = null,
  payload = {},
  dedupeKey = null,
  priority = 10,
  maxAttempts = 4,
  delayMs = 0,
}) {
  const runAfter = new Date(Date.now() + Math.max(0, delayMs)).toISOString();
  return db.transaction(async (tx) => {
    if (dedupeKey) {
      const existing = await tx.get(
        `SELECT * FROM background_jobs
         WHERE dedupe_key = ? AND status IN ('queued', 'running')
         ORDER BY id DESC LIMIT 1`,
        dedupeKey
      );
      if (existing) {
        return { job: hydrateJob(existing), deduplicated: true };
      }
    }

    const id = await tx.insertReturningId(
      `INSERT INTO background_jobs (
         job_type, dedupe_key, user_id, payload_json, status, priority,
         attempts, max_attempts, run_after, created_at, updated_at
       ) VALUES (?, ?, ?, ?, 'queued', ?, 0, ?, ?, ?, ?)`,
      jobType,
      dedupeKey,
      userId,
      JSON.stringify(payload || {}),
      priority,
      maxAttempts,
      runAfter,
      new Date().toISOString(),
      new Date().toISOString()
    );
    const created = await tx.get('SELECT * FROM background_jobs WHERE id = ?', id);
    return { job: hydrateJob(created), deduplicated: false };
  });
}

/**
 * Recovers ONLY truly expired 'running' jobs whose `lease_expires_at` (or fallback `locked_at`)
 * has passed. Never reclaims actively leased jobs owned by live sibling workers.
 * Exhausted jobs consistently transition to `dead_letter`.
 */
export async function recoverStaleJobs(leaseMs = LEASE_TIMEOUT_MS) {
  const effectiveLeaseMs = Math.max(1, Number(leaseMs) || LEASE_TIMEOUT_MS);
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const cutoffIso = new Date(nowMs - effectiveLeaseMs).toISOString();

  const stale = await db.all(
    `SELECT * FROM background_jobs
     WHERE status = 'running'
       AND (
         (lease_expires_at IS NOT NULL AND lease_expires_at < ?)
         OR (lease_expires_at IS NULL AND (locked_at IS NULL OR locked_at < ?))
       )`,
    nowIso,
    cutoffIso
  );

  let recovered = 0;
  let deadLettered = 0;
  for (const row of stale) {
    const attempts = Number(row.attempts || 0);
    const maxAttempts = Number(row.max_attempts || 4);
    if (attempts >= maxAttempts) {
      const res = await db.run(
        `UPDATE background_jobs
         SET status = 'dead_letter',
             finished_at = ?,
             last_error = ?,
             locked_by = NULL,
             locked_at = NULL,
             lease_token = NULL,
             lease_expires_at = NULL,
             updated_at = ?
         WHERE id = ? AND status = 'running'
           AND (lease_token IS ? OR lease_token = ?)`,
        nowIso,
        row.last_error || 'Worker lease expired after max attempts',
        nowIso,
        row.id,
        row.lease_token || null,
        row.lease_token || ''
      );
      if (res.changes > 0) deadLettered += 1;
    } else {
      const nextRunAfter = new Date(nowMs + computeBackoffMs(attempts + 1)).toISOString();
      const res = await db.run(
        `UPDATE background_jobs
         SET status = 'queued',
             run_after = ?,
             locked_by = NULL,
             locked_at = NULL,
             lease_token = NULL,
             lease_expires_at = NULL,
             last_error = COALESCE(last_error, 'Recovered after worker lease expiration'),
             updated_at = ?
         WHERE id = ? AND status = 'running'
           AND (lease_token IS ? OR lease_token = ?)`,
        nextRunAfter,
        nowIso,
        row.id,
        row.lease_token || null,
        row.lease_token || ''
      );
      if (res.changes > 0) recovered += 1;
    }
  }
  return { recovered, failed: deadLettered, deadLettered };
}

/**
 * Atomically claims the next eligible queued job with a unique lease ownership token
 * and explicit `lease_expires_at` timestamp.
 */
export async function claimNextJob(allowedTypes = null, { workerId = WORKER_ID, leaseMs = LEASE_TIMEOUT_MS } = {}) {
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const effectiveLeaseMs = Math.max(1000, Number(leaseMs) || LEASE_TIMEOUT_MS);
  const leaseExpiresIso = new Date(nowMs + effectiveLeaseMs).toISOString();
  const leaseToken = crypto.randomUUID();

  return db.transaction(async (tx) => {
    let row;
    if (Array.isArray(allowedTypes) && allowedTypes.length > 0) {
      const placeholders = allowedTypes.map(() => '?').join(', ');
      row = await tx.get(
        `SELECT * FROM background_jobs
         WHERE status = 'queued' AND run_after <= ? AND job_type IN (${placeholders})
         ORDER BY priority ASC, id ASC
         LIMIT 1`,
        nowIso,
        ...allowedTypes
      );
    } else {
      row = await tx.get(
        `SELECT * FROM background_jobs
         WHERE status = 'queued' AND run_after <= ?
         ORDER BY priority ASC, id ASC
         LIMIT 1`,
        nowIso
      );
    }
    if (!row) return null;

    const updated = await tx.run(
      `UPDATE background_jobs
       SET status = 'running',
           attempts = attempts + 1,
           locked_by = ?,
           locked_at = ?,
           lease_token = ?,
           lease_expires_at = ?,
           started_at = COALESCE(started_at, ?),
           updated_at = ?
       WHERE id = ? AND status = 'queued'`,
      workerId,
      nowIso,
      leaseToken,
      leaseExpiresIso,
      nowIso,
      nowIso,
      row.id
    );
    if (!updated.changes) return null;
    const claimed = await tx.get('SELECT * FROM background_jobs WHERE id = ?', row.id);
    return hydrateJob(claimed);
  });
}

/**
 * Renews a job's lease ONLY if the caller still holds the active `leaseToken`.
 */
export async function renewJobLease(jobId, leaseToken, leaseMs = LEASE_TIMEOUT_MS) {
  if (!leaseToken) return { renewed: false };
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const nextExpiryIso = new Date(nowMs + Math.max(1000, Number(leaseMs) || LEASE_TIMEOUT_MS)).toISOString();
  const res = await db.run(
    `UPDATE background_jobs
     SET locked_at = ?, lease_expires_at = ?, updated_at = ?
     WHERE id = ? AND status = 'running' AND lease_token = ?`,
    nowIso,
    nextExpiryIso,
    nowIso,
    jobId,
    leaseToken
  );
  return { renewed: res.changes > 0, lease_expires_at: nextExpiryIso };
}

/**
 * Updates job progress ONLY if the caller still owns the active lease token.
 */
export async function updateJobProgress(jobId, progressPct, progressMsg = '', leaseToken = null, leaseMs = LEASE_TIMEOUT_MS) {
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const nextExpiryIso = new Date(nowMs + Math.max(1000, Number(leaseMs) || LEASE_TIMEOUT_MS)).toISOString();
  const pct = Math.max(0, Math.min(100, Math.round(Number(progressPct) || 0)));
  const msg = String(progressMsg || '').slice(0, 240);

  if (leaseToken) {
    const res = await db.run(
      `UPDATE background_jobs
       SET progress_pct = ?, progress_msg = ?, locked_at = ?, lease_expires_at = ?, updated_at = ?
       WHERE id = ? AND status = 'running' AND lease_token = ?`,
      pct,
      msg,
      nowIso,
      nextExpiryIso,
      nowIso,
      jobId,
      leaseToken
    );
    return { updated: res.changes > 0 };
  }

  // Reject unauthenticated progress mutation if job currently has an active lease_token
  const res = await db.run(
    `UPDATE background_jobs
     SET progress_pct = ?, progress_msg = ?, locked_at = ?, lease_expires_at = ?, updated_at = ?
     WHERE id = ? AND status = 'running' AND lease_token IS NULL`,
    pct,
    msg,
    nowIso,
    nextExpiryIso,
    nowIso,
    jobId
  );
  return { updated: res.changes > 0 };
}

/**
 * Completes a job ONLY if the caller still owns the active `leaseToken`.
 * A stale worker that lost its lease can NEVER overwrite a newer worker's state.
 */
export async function completeJob(jobId, result = {}, leaseToken = null) {
  const nowIso = new Date().toISOString();
  const res = leaseToken
    ? await db.run(
        `UPDATE background_jobs
         SET status = 'completed',
             progress_pct = 100,
             result_json = ?,
             last_error = NULL,
             locked_by = NULL,
             locked_at = NULL,
             lease_token = NULL,
             lease_expires_at = NULL,
             finished_at = ?,
             updated_at = ?
         WHERE id = ? AND status = 'running' AND lease_token = ?`,
        JSON.stringify(result || {}),
        nowIso,
        nowIso,
        jobId,
        leaseToken
      )
    : await db.run(
        `UPDATE background_jobs
         SET status = 'completed',
             progress_pct = 100,
             result_json = ?,
             last_error = NULL,
             locked_by = NULL,
             locked_at = NULL,
             lease_token = NULL,
             lease_expires_at = NULL,
             finished_at = ?,
             updated_at = ?
         WHERE id = ? AND status = 'running' AND lease_token IS NULL`,
        JSON.stringify(result || {}),
        nowIso,
        nowIso,
        jobId
      );
  return { completed: res.changes > 0 };
}

/**
 * Fails or requeues a job ONLY if the caller still owns the active `leaseToken`.
 */
export async function failOrRetryJob(job, err, leaseToken = null) {
  const effectiveToken = leaseToken ?? job?.lease_token ?? null;
  const nowIso = new Date().toISOString();
  const message = String(err?.message || err || 'Unknown job error').slice(0, 1000);
  const retryable = err?.retryable !== false && job.attempts < job.max_attempts;

  if (retryable) {
    const delayMs = Number(err?.retryAfterMs) > 0 ? Number(err.retryAfterMs) : computeBackoffMs(job.attempts);
    const nextRun = new Date(Date.now() + delayMs).toISOString();
    const res = effectiveToken
      ? await db.run(
          `UPDATE background_jobs
           SET status = 'queued',
               run_after = ?,
               locked_by = NULL,
               locked_at = NULL,
               lease_token = NULL,
               lease_expires_at = NULL,
               last_error = ?,
               updated_at = ?
           WHERE id = ? AND status = 'running' AND lease_token = ?`,
          nextRun,
          message,
          nowIso,
          job.id,
          effectiveToken
        )
      : await db.run(
          `UPDATE background_jobs
           SET status = 'queued',
               run_after = ?,
               locked_by = NULL,
               locked_at = NULL,
               lease_token = NULL,
               lease_expires_at = NULL,
               last_error = ?,
               updated_at = ?
           WHERE id = ? AND status = 'running' AND lease_token IS NULL`,
          nextRun,
          message,
          nowIso,
          job.id
        );
    return { status: res.changes > 0 ? 'queued' : 'lease_lost', updated: res.changes > 0, nextRun };
  }

  const finalStatus = job.attempts >= job.max_attempts ? 'dead_letter' : 'failed';
  const res = effectiveToken
    ? await db.run(
        `UPDATE background_jobs
         SET status = ?,
             locked_by = NULL,
             locked_at = NULL,
             lease_token = NULL,
             lease_expires_at = NULL,
             last_error = ?,
             finished_at = ?,
             updated_at = ?
         WHERE id = ? AND status = 'running' AND lease_token = ?`,
        finalStatus,
        message,
        nowIso,
        nowIso,
        job.id,
        effectiveToken
      )
    : await db.run(
        `UPDATE background_jobs
         SET status = ?,
             locked_by = NULL,
             locked_at = NULL,
             lease_token = NULL,
             lease_expires_at = NULL,
             last_error = ?,
             finished_at = ?,
             updated_at = ?
         WHERE id = ? AND status = 'running' AND lease_token IS NULL`,
        finalStatus,
        message,
        nowIso,
        nowIso,
        job.id
      );
  return { status: res.changes > 0 ? finalStatus : 'lease_lost', updated: res.changes > 0 };
}

export async function listJobs({ userId = null, isAdmin = false, limit = 30, jobType = null } = {}) {
  const clauses = [];
  const params = [];
  if (!isAdmin && userId !== null) {
    clauses.push('user_id = ?');
    params.push(userId);
  }
  if (jobType) {
    clauses.push('job_type = ?');
    params.push(jobType);
  }
  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  const rows = await db.all(
    `SELECT * FROM background_jobs ${where} ORDER BY id DESC LIMIT ?`,
    ...params,
    Math.min(100, Math.max(1, Number(limit) || 30))
  );
  return rows.map(hydrateJob);
}

export async function getJobById(jobId) {
  const row = await db.get('SELECT * FROM background_jobs WHERE id = ?', jobId);
  return hydrateJob(row);
}

export async function retryJobById(jobId, { userId = null, isAdmin = false } = {}) {
  const job = await getJobById(jobId);
  if (!job) return null;
  if (!isAdmin && job.user_id !== userId) return null;
  if (job.status === 'running') {
    throw new Error('Job is currently running and cannot be retried.');
  }
  const nowIso = new Date().toISOString();
  await db.run(
    `UPDATE background_jobs
     SET status = 'queued',
         attempts = 0,
         run_after = ?,
         locked_by = NULL,
         locked_at = NULL,
         lease_token = NULL,
         lease_expires_at = NULL,
         finished_at = NULL,
         progress_pct = 0,
         progress_msg = 'Manually queued for retry',
         last_error = NULL,
         updated_at = ?
     WHERE id = ?`,
    nowIso,
    nowIso,
    job.id
  );
  return getJobById(job.id);
}

export async function cancelJobById(jobId, { userId = null, isAdmin = false } = {}) {
  const job = await getJobById(jobId);
  if (!job) return null;
  if (!isAdmin && job.user_id !== userId) return null;
  if (job.status !== 'queued') {
    throw new Error(`Cannot cancel job in "${job.status}" state.`);
  }
  const nowIso = new Date().toISOString();
  await db.run(
    `UPDATE background_jobs
     SET status = 'cancelled', finished_at = ?, progress_msg = 'Cancelled by user', updated_at = ?
     WHERE id = ? AND status = 'queued'`,
    nowIso,
    nowIso,
    job.id
  );
  return getJobById(job.id);
}

export async function pruneOldJobs(daysToKeep = 14) {
  const cutoff = new Date(Date.now() - daysToKeep * 24 * 60 * 60 * 1000).toISOString();
  const res = await db.run(
    `DELETE FROM background_jobs
     WHERE status IN ('completed', 'failed', 'cancelled') AND updated_at < ?`,
    cutoff
  );
  return res.changes;
}
