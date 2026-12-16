import 'server-only';
import { and, asc, eq, inArray, isNotNull, lte } from 'drizzle-orm';
import type { Logger } from 'pino';
import { paymentEvents, payments } from '@/db/schema';
import { writeAudit } from '../audit';
import type { Db } from '../context';
import { sha256 } from '../shared';
import { processEvent, recordEvent, retryEvents, type EventOutcome } from './inbox';
import { withTimeout, type ProviderEventStatus } from './provider';
import type { PaymentRuntime } from './registry';
import { OPEN } from './settle';

export const RECONCILE_AFTER_MS = 15 * 60 * 1000;

/** `pending`: the provider has nothing final yet, so nothing was recorded. */
export type ReconcileResult = EventOutcome | 'pending';

/**
 * One server-side status query through the same inbox and rules as a webhook (SEC-74). Refunds are
 * confirmed by events only. Provider errors propagate.
 */
export async function reconcilePayment(
  db: Db,
  runtime: PaymentRuntime,
  payment: { id: string; providerRef: string },
  now: Date,
  logger: Logger,
): Promise<ReconcileResult> {
  const state = await withTimeout(runtime.provider.fetchStatus(payment.providerRef));
  let result: ReconcileResult = 'pending';
  if (state.status !== 'pending' && state.status !== 'refunded') {
    const fingerprint = `${payment.providerRef}|${state.status}|${state.amountMinor}|${state.currency}`;
    const record = (eventId: string) =>
      recordEvent(
        db,
        runtime.provider.id,
        {
          eventId,
          providerRef: payment.providerRef,
          paymentId: payment.id,
          status: state.status as ProviderEventStatus,
          amountMinor: state.amountMinor,
          currency: state.currency,
          occurredAt: state.occurredAt ?? now,
        },
        'status_query',
        now,
      );
    // An event closed as `error` is immutable evidence, so the next query records a new one.
    for (let key = fingerprint; ;) {
      const eventId = `status:${sha256(key).toString('hex')}`;
      const inserted = await record(eventId);
      if (inserted) {
        result = (await processEvent(db, inserted, now, logger)) ?? 'error';
        break;
      }
      const [seen] = await db
        .select({ id: paymentEvents.id, outcome: paymentEvents.outcome })
        .from(paymentEvents)
        .where(
          and(
            eq(paymentEvents.provider, runtime.provider.id),
            eq(paymentEvents.providerEventId, eventId),
          ),
        );
      if (seen!.outcome === 'error') {
        key = `${fingerprint}|${seen!.id}`;
        continue;
      }
      result =
        (seen!.outcome as EventOutcome | null) ??
        (await processEvent(db, seen!.id, now, logger)) ??
        'error';
      break;
    }
  }
  logger.info({ event: 'payment.reconciled', paymentId: payment.id, result }, 'reconciled');
  return result;
}

const openAttempts = (db: Db, runtime: PaymentRuntime, extra: ReturnType<typeof eq>) =>
  db
    .select({ id: payments.id, providerRef: payments.providerRef })
    .from(payments)
    .where(
      and(
        eq(payments.provider, runtime.provider.id),
        inArray(payments.status, [...OPEN]),
        isNotNull(payments.providerRef),
        extra,
      ),
    )
    .orderBy(asc(payments.initiatedAt))
    .limit(100);

async function reconcileAll(
  db: Db,
  runtime: PaymentRuntime,
  due: { id: string; providerRef: string | null }[],
  now: Date,
  logger: Logger,
) {
  for (const p of due) {
    try {
      const result = await reconcilePayment(
        db,
        runtime,
        { id: p.id, providerRef: p.providerRef! },
        now,
        logger,
      );
      if (result !== 'pending') {
        await writeAudit(db, {
          actor: { type: 'system' },
          action: 'payments.reconciled',
          entityType: 'payment',
          entityId: p.id,
          metadata: { result },
        });
      }
    } catch (error) {
      logger.error(
        { err: error, event: 'payment.reconcile_failed', paymentId: p.id },
        'status query failed',
      );
    }
  }
}

/** ADR-017: one status query before an unpaid order expires. Errors never block the expiry. */
export async function reconcileOrder(
  db: Db,
  runtime: PaymentRuntime,
  orderId: string,
  now: Date,
  logger: Logger,
): Promise<void> {
  const due = await openAttempts(db, runtime, eq(payments.orderId, orderId));
  await reconcileAll(db, runtime, due, now, logger);
}

/** Job `payments.reconcile`: stuck events, then attempts still open after 15 minutes. */
export async function reconcileDue(
  db: Db,
  runtime: PaymentRuntime,
  now: Date,
  logger: Logger,
): Promise<void> {
  await retryEvents(db, now, logger);
  const cutoff = new Date(now.getTime() - RECONCILE_AFTER_MS);
  const due = await openAttempts(db, runtime, lte(payments.initiatedAt, cutoff));
  await reconcileAll(db, runtime, due, now, logger);
}
