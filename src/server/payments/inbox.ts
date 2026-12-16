import 'server-only';
import { and, asc, eq, isNull, lte, sql } from 'drizzle-orm';
import type { Logger } from 'pino';
import { paymentEvents, payments, refunds } from '@/db/schema';
import { writeAudit } from '../audit';
import type { Db } from '../context';
import type { StatusActor } from '../orders';
import type { ProviderEvent } from './provider';
import {
  auditActor,
  CAPTURED,
  failVerification,
  lockPayment,
  markPaid,
  mirrorStatus,
  OPEN,
  settleRefunded,
  updatePayment,
  type Settlement,
} from './settle';

/** Two-transaction inbox (schema.md section 9, SEC-71). Only verified events get here. */

export type EventOutcome =
  | 'applied'
  | 'duplicate_state'
  | 'stale'
  | 'amount_mismatch'
  | 'unknown_payment'
  | 'late_success'
  | 'error';

const MAX_ATTEMPTS = 5;
const RETRY_AFTER_MS = 60_000;

/** By `providerRef`; by our echoed id only while the reference is not stored yet. */
async function findPayment(db: Db, provider: string, event: ProviderEvent) {
  const [byRef] = await db
    .select({ id: payments.id })
    .from(payments)
    .where(and(eq(payments.provider, provider), eq(payments.providerRef, event.providerRef)));
  if (byRef) return event.paymentId && event.paymentId !== byRef.id ? null : byRef.id;
  if (!event.paymentId) return null;
  const [byId] = await db
    .select({ id: payments.id })
    .from(payments)
    .where(
      and(
        eq(payments.id, event.paymentId),
        eq(payments.provider, provider),
        isNull(payments.providerRef),
      ),
    );
  return byId?.id ?? null;
}

/**
 * Tx A. The stored payload is an allowlist of fields, never the raw body. Returns the new row id,
 * or `null` for an event already recorded.
 */
export async function recordEvent(
  db: Db,
  provider: string,
  event: ProviderEvent,
  source: 'webhook' | 'status_query',
  now: Date,
): Promise<string | null> {
  const [row] = await db
    .insert(paymentEvents)
    .values({
      paymentId: await findPayment(db, provider, event),
      provider,
      providerEventId: event.eventId,
      type: source === 'webhook' ? event.status : 'status_query',
      amountMinor: event.amountMinor,
      currency: event.currency,
      occurredAt: event.occurredAt,
      receivedAt: now,
      payloadRedacted: {
        providerRef: event.providerRef,
        paymentId: event.paymentId ?? null,
        status: event.status,
        amountMinor: event.amountMinor,
        currency: event.currency,
        occurredAt: event.occurredAt.toISOString(),
        refundRef: event.refundRef ?? null,
      },
    })
    .onConflictDoNothing()
    .returning({ id: paymentEvents.id });
  return row?.id ?? null;
}

type EventRow = typeof paymentEvents.$inferSelect;

/**
 * Matched by the provider's refund reference, so the event that follows a refund already confirmed
 * by the API call is not counted twice.
 */
async function applyRefunded(
  s: Settlement,
  amount: number,
  refundRef: string | null,
): Promise<EventOutcome> {
  // A refund can overtake its `paid` event: fail so the job retries it after the capture.
  if (!CAPTURED.includes(s.payment.status)) throw new Error('refund before capture');
  const own = and(eq(refunds.paymentId, s.payment.id), eq(refunds.mode, 'provider'));
  if (refundRef !== null) {
    // The payment row lock serialises this check with any other event of the same refund.
    const [seen] = await s.tx
      .select({ id: paymentEvents.id })
      .from(paymentEvents)
      .where(
        and(
          eq(paymentEvents.paymentId, s.payment.id),
          eq(paymentEvents.outcome, 'applied'),
          sql`${paymentEvents.payloadRedacted} ->> 'status' = 'refunded'`,
          sql`${paymentEvents.payloadRedacted} ->> 'refundRef' = ${refundRef}`,
        ),
      )
      .limit(1);
    if (seen) return 'duplicate_state';
    const [known] = await s.tx
      .select({ status: refunds.status })
      .from(refunds)
      .where(and(own, eq(refunds.providerRef, refundRef)));
    if (known?.status === 'succeeded') return 'duplicate_state';
    if (known?.status === 'failed') {
      s.logger.error(
        { event: 'payment.refund_conflict', paymentId: s.payment.id },
        'provider confirms a refund recorded as failed',
      );
      return 'error';
    }
  }
  const [pending] = await s.tx
    .select({ id: refunds.id })
    .from(refunds)
    .where(and(own, eq(refunds.status, 'pending'), eq(refunds.amountMinor, amount)))
    .orderBy(asc(refunds.createdAt))
    .limit(1);
  if (pending) {
    await s.tx
      .update(refunds)
      .set({ status: 'succeeded', providerRef: refundRef, completedAt: s.now })
      .where(eq(refunds.id, pending.id));
  } else if (refundRef === null) {
    // Without a reference it cannot be told apart from a refund already counted.
    s.logger.error(
      { event: 'payment.unmatched_refund', paymentId: s.payment.id },
      'refund event needs staff attention',
    );
    return 'error';
  } else {
    // A refund made outside this system: the money left, so the capacity is taken too.
    if (amount <= 0 || amount > s.payment.amountMinor - s.payment.refundedMinor) {
      s.logger.warn(
        { event: 'payment.amount_mismatch', paymentId: s.payment.id },
        'refund exceeds the captured amount',
      );
      return 'amount_mismatch';
    }
    await updatePayment(s, { refundedMinor: s.payment.refundedMinor + amount });
    s.logger.warn(
      { event: 'payment.external_refund', paymentId: s.payment.id },
      'refund made at the provider',
    );
  }
  await writeAudit(s.tx, {
    actor: auditActor(s.actor),
    action: 'payments.refund_confirmed',
    entityType: 'payment',
    entityId: s.payment.id,
    metadata: { amountMinor: amount },
  });
  await settleRefunded(s);
  return 'applied';
}

/** The state machine decides what a verified event may change (out-of-order ones are ignored). */
async function apply(s: Settlement, event: EventRow): Promise<EventOutcome> {
  const status =
    event.type === 'status_query'
      ? (event.payloadRedacted as { status: string }).status
      : event.type;
  const amount = event.amountMinor ?? -1;
  if (status === 'refunded') {
    if (event.currency !== s.payment.currency) return 'amount_mismatch';
    const { refundRef } = event.payloadRedacted as { refundRef: string | null };
    return applyRefunded(s, amount, refundRef);
  }
  if (amount !== s.payment.amountMinor || event.currency !== s.payment.currency) {
    await failVerification(s);
    return 'amount_mismatch';
  }
  if (CAPTURED.includes(s.payment.status)) return 'duplicate_state';
  if (status === 'paid') {
    // Staff resolve a failed verification (ADR-017). A success is never dropped as stale.
    if (s.payment.status === 'failed_verification') {
      s.logger.warn(
        { event: 'payment.paid_after_failed_verification', paymentId: s.payment.id },
        'needs staff resolution',
      );
      return 'duplicate_state';
    }
    return markPaid(s, event.occurredAt);
  }
  if (
    event.occurredAt &&
    s.payment.lastEventAt &&
    event.occurredAt.getTime() < s.payment.lastEventAt.getTime()
  ) {
    return 'stale';
  }
  const to = status === 'authorized' ? 'pending' : status === 'failed' ? 'failed' : 'cancelled';
  if (to === s.payment.status) return 'duplicate_state';
  if (!OPEN.includes(s.payment.status)) return 'stale';
  // The reservation stays until its TTL, so the buyer can retry the payment.
  await updatePayment(s, {
    status: to,
    lastEventAt: event.occurredAt,
    ...(to === 'pending' ? {} : { completedAt: s.now }),
  });
  await mirrorStatus(s, to);
  return 'applied';
}

/**
 * Tx B. A second worker skips the locked row. A failure rolls everything back, counts an attempt
 * and leaves the event for the reconcile job; after `MAX_ATTEMPTS` it is closed as `error`.
 */
export async function processEvent(
  db: Db,
  eventId: string,
  now: Date,
  logger: Logger,
): Promise<EventOutcome | null> {
  const unprocessed = and(eq(paymentEvents.id, eventId), isNull(paymentEvents.processedAt));
  try {
    return await db.transaction(async (tx) => {
      const [event] = await tx
        .select()
        .from(paymentEvents)
        .where(unprocessed)
        .for('update', { skipLocked: true });
      if (!event) return null;
      let outcome: EventOutcome = 'unknown_payment';
      if (event.paymentId === null) {
        logger.warn({ event: 'payment.unknown_payment', eventId }, 'event for no known payment');
      } else {
        const locked = await lockPayment(tx, event.paymentId);
        const actor: StatusActor = {
          type: event.type === 'status_query' ? 'system' : 'provider',
        };
        const s = { tx, ...locked, actor, now, logger };
        if (s.payment.providerRef === null) {
          const { providerRef } = event.payloadRedacted as { providerRef: string };
          await updatePayment(s, { providerRef });
        }
        outcome = await apply(s, event);
      }
      await tx.update(paymentEvents).set({ processedAt: now, outcome }).where(unprocessed);
      return outcome;
    });
  } catch (error) {
    logger.error({ err: error, event: 'payment.event_failed', eventId }, 'event not applied');
    const [row] = await db
      .update(paymentEvents)
      .set({
        attempts: sql`${paymentEvents.attempts} + 1`,
        lastError: error instanceof Error ? error.name : 'NonError',
      })
      .where(unprocessed)
      .returning({ attempts: paymentEvents.attempts });
    if (row && row.attempts >= MAX_ATTEMPTS) {
      await db.update(paymentEvents).set({ processedAt: now, outcome: 'error' }).where(unprocessed);
      logger.error({ event: 'payment.event_abandoned', eventId }, 'event needs attention');
    }
    return null;
  }
}

/** Events recorded but not applied (crash or error between Tx A and Tx B). */
export async function retryEvents(db: Db, now: Date, logger: Logger): Promise<void> {
  const due = await db
    .select({ id: paymentEvents.id })
    .from(paymentEvents)
    .where(
      and(
        isNull(paymentEvents.processedAt),
        lte(paymentEvents.receivedAt, new Date(now.getTime() - RETRY_AFTER_MS)),
      ),
    )
    .orderBy(asc(paymentEvents.receivedAt))
    .limit(100);
  for (const { id } of due) await processEvent(db, id, now, logger);
}
