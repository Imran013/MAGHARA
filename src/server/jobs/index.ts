import 'server-only';
import { getConfig } from '../config';
import { getDb } from '../context';
import { createLogger } from '../http';
import { expireOrders } from '../orders';

const EXPIRY_EVERY_MS = 60_000;
let started = false;

/**
 * In-process scheduler. The expiry work is idempotent and row-locked, so overlapping instances are
 * safe. ponytail: a plain timer; move to pg-boss (ADR-008) with the first job that needs a queue.
 */
export function startJobs(): void {
  if (started || !getConfig().JOBS_ENABLED) return;
  started = true;
  const logger = createLogger(getConfig().LOG_LEVEL);
  let running = false;
  setInterval(() => {
    if (running) return;
    running = true;
    void getDb()
      .then((db) => expireOrders(db, new Date(), logger))
      .catch((error: unknown) => logger.error({ err: error, event: 'jobs.failed' }, 'job failed'))
      .finally(() => {
        running = false;
      });
  }, EXPIRY_EVERY_MS).unref();
}
