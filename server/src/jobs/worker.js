import {
  claimNextJob,
  completeJob,
  failOrRetryJob,
  recoverStaleJobs,
  updateJobProgress,
  pruneOldJobs,
} from './queue.js';

const handlers = new Map();
let pollTimer = null;
let maintenanceTimer = null;
let activeCount = 0;
const MAX_CONCURRENCY = Math.max(1, Math.min(4, Number(process.env.JOB_CONCURRENCY || 2)));
let stopped = false;

export function registerJobHandler(jobType, handlerFn) {
  handlers.set(jobType, handlerFn);
}

export async function processOneJob(allowedTypes = null) {
  const job = await claimNextJob(allowedTypes);
  if (!job) return null;

  const handler = handlers.get(job.job_type);
  if (!handler) {
    const err = new Error(`No job handler registered for "${job.job_type}"`);
    err.retryable = false;
    await failOrRetryJob(job, err);
    return { job, status: 'failed', error: err.message };
  }

  try {
    const result = await handler(job, {
      reportProgress: (pct, msg) => updateJobProgress(job.id, pct, msg),
    });
    await completeJob(job.id, result || {});
    return { job, status: 'completed', result };
  } catch (err) {
    const outcome = await failOrRetryJob(job, err);
    return { job, status: outcome.status, error: err?.message || String(err) };
  }
}

async function pumpQueue() {
  if (stopped) return;
  while (!stopped && activeCount < MAX_CONCURRENCY) {
    activeCount += 1;
    let worked = false;
    try {
      const outcome = await processOneJob();
      worked = Boolean(outcome);
    } catch (err) {
      console.error('[JobWorker] Pump error:', err.message);
    } finally {
      activeCount -= 1;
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
  // Always recover stale leases on startup so crashes never leave stuck jobs
  await recoverStaleJobs(0).catch((err) => console.error('[JobWorker] Startup recovery error:', err.message));

  if (process.env.DISABLE_SCHEDULER === 'true') return;

  if (!pollTimer) {
    pollTimer = setInterval(() => {
      pumpQueue().catch((err) => console.error('[JobWorker] Poll error:', err.message));
    }, 2500);
  }
  if (!maintenanceTimer) {
    maintenanceTimer = setInterval(async () => {
      await recoverStaleJobs().catch(() => {});
      await pruneOldJobs(14).catch(() => {});
    }, 10 * 60 * 1000);
  }
  triggerWorkerNow();
}

export function stopJobWorker() {
  stopped = true;
  if (pollTimer) {
    clearInterval(pollTimer);
    pollTimer = null;
  }
  if (maintenanceTimer) {
    clearInterval(maintenanceTimer);
    maintenanceTimer = null;
  }
}
