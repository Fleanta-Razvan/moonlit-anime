import {
  LEASE_TIMEOUT_MS,
  claimNextJob,
  completeJob,
  failOrRetryJob,
  recoverStaleJobs,
  renewJobLease,
  updateJobProgress,
  pruneOldJobs,
} from './queue.js';

const handlers = new Map();
let pollTimer = null;
let maintenanceTimer = null;
const activeJobs = new Set();
const MAX_CONCURRENCY = Math.max(1, Math.min(4, Number(process.env.JOB_CONCURRENCY || 2)));
let stopped = false;

export function registerJobHandler(jobType, handlerFn) {
  handlers.set(jobType, handlerFn);
}

export async function processOneJob(allowedTypes = null, options = {}) {
  const leaseMs = Math.max(1000, Number(options.leaseMs || LEASE_TIMEOUT_MS));
  const job = await claimNextJob(allowedTypes, { workerId: options.workerId, leaseMs });
  if (!job) return null;

  const leaseToken = job.lease_token;
  const handler = handlers.get(job.job_type);
  if (!handler) {
    const err = new Error(`No job handler registered for "${job.job_type}"`);
    err.retryable = false;
    await failOrRetryJob(job, err, leaseToken);
    return { job, status: 'failed', error: err.message };
  }

  // Heartbeat lease renewal while long-running handlers execute
  let leaseLost = false;
  const renewIntervalMs = Math.max(500, Math.floor(leaseMs / 3));
  const renewTimer = setInterval(async () => {
    try {
      const res = await renewJobLease(job.id, leaseToken, leaseMs);
      if (!res.renewed) leaseLost = true;
    } catch {
      // ignore transient heartbeat failure; final completion still verifies lease_token
    }
  }, renewIntervalMs);
  renewTimer.unref?.();

  try {
    const result = await handler(job, {
      leaseToken,
      isLeaseLost: () => leaseLost,
      reportProgress: (pct, msg) => updateJobProgress(job.id, pct, msg, leaseToken, leaseMs),
    });
    const comp = await completeJob(job.id, result || {}, leaseToken);
    if (!comp.completed) {
      return { job, status: 'lease_lost', result };
    }
    return { job, status: 'completed', result };
  } catch (err) {
    const outcome = await failOrRetryJob(job, err, leaseToken);
    return { job, status: outcome.status, error: err?.message || String(err) };
  } finally {
    clearInterval(renewTimer);
  }
}

async function pumpQueue() {
  if (stopped) return;
  while (!stopped && activeJobs.size < MAX_CONCURRENCY) {
    let worked = false;
    const task = (async () => {
      try {
        const outcome = await processOneJob();
        worked = Boolean(outcome);
      } catch (err) {
        console.error('[JobWorker] Pump error:', err.message);
      }
    })();
    activeJobs.add(task);
    try {
      await task;
    } finally {
      activeJobs.delete(task);
    }
    if (!worked) break;
  }
}

export function triggerWorkerNow() {
  if (stopped) return;
  setImmediate(() => {
    pumpQueue().catch((err) => console.error('[JobWorker] Trigger error:', err.message));
  });
}

export async function startJobWorker() {
  stopped = false;
  // Recover ONLY genuinely expired leases (never leaseMs=0!) so sibling workers are never disrupted
  await recoverStaleJobs(LEASE_TIMEOUT_MS).catch((err) =>
    console.error('[JobWorker] Startup recovery error:', err.message)
  );

  if (process.env.DISABLE_SCHEDULER === 'true') return;

  if (!pollTimer) {
    pollTimer = setInterval(() => {
      pumpQueue().catch((err) => console.error('[JobWorker] Poll error:', err.message));
    }, 2500);
    pollTimer.unref?.();
  }
  if (!maintenanceTimer) {
    maintenanceTimer = setInterval(async () => {
      await recoverStaleJobs(LEASE_TIMEOUT_MS).catch(() => {});
      await pruneOldJobs(14).catch(() => {});
    }, 10 * 60 * 1000);
    maintenanceTimer.unref?.();
  }
  triggerWorkerNow();
}

/**
 * Gracefully stops polling and waits for in-flight jobs to drain up to `drainTimeoutMs`.
 */
export async function stopJobWorker(drainTimeoutMs = 15000) {
  stopped = true;
  if (pollTimer) {
    clearInterval(pollTimer);
    pollTimer = null;
  }
  if (maintenanceTimer) {
    clearInterval(maintenanceTimer);
    maintenanceTimer = null;
  }
  if (activeJobs.size > 0) {
    const pending = Promise.allSettled([...activeJobs]);
    const timeout = new Promise((resolve) => setTimeout(resolve, Math.max(100, drainTimeoutMs)));
    await Promise.race([pending, timeout]);
  }
  return { drained: activeJobs.size === 0, remaining: activeJobs.size };
}
