import 'server-only';
import { purgeExpiredGuestCarts } from '../cart';
import { getConfig } from '../config';
import { getDb } from '../context';
import { createLogger } from '../http';
import { getMailer } from '../mail';
import { sendDueEmails } from '../notifications';
import { expireOrders } from '../orders';
import { getPaymentRuntime, reconcileDue, reconcileOrder } from '../payments';

const EXPIRY_EVERY_MS = 60_000;
let started = false;

/**
 * In-process scheduler. The work is idempotent and row-locked, so overlapping instances are
 * safe. ponytail: a plain timer; move to pg-boss (ADR-008) with the first job that needs a queue.
 */
export function startJobs(): void {
  if (started || !getConfig().JOBS_ENABLED) return;
  started = true;
  const logger = createLogger(getConfig().LOG_LEVEL);
  let running = false;
  const failed = (error: unknown) =>
    logger.error({ err: error, event: 'jobs.failed' }, 'job failed');
  setInterval(() => {
    if (running) return;
    running = true;
    void getDb()
      .then(async (db) => {
        // One job failing must not stop the other.
        const payments = getPaymentRuntime();
        const results = await Promise.allSettled([
          expireOrders(db, new Date(), logger, (orderId) =>
            reconcileOrder(db, payments, orderId, new Date(), logger),
          ),
          reconcileDue(db, payments, new Date(), logger),
          purgeExpiredGuestCarts(db, new Date()),
          sendDueEmails(db, getMailer(), getConfig().APP_ORIGIN, new Date(), logger),
        ]);
        for (const r of results) if (r.status === 'rejected') failed(r.reason);
      })
      .catch(failed)
      .finally(() => {
        running = false;
      });
  }, EXPIRY_EVERY_MS).unref();
}
