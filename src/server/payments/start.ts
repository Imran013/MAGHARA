import 'server-only';
import { and, desc, eq, inArray, isNull } from 'drizzle-orm';
import type { Logger } from 'pino';
import { orders, payments } from '@/db/schema';
import type { Db } from '../context';
import { runIdempotent } from '../idempotency';
import { recordStatusEvent } from '../orders';
import { AppError } from '../shared';
import { withTimeout } from './provider';
import type { PaymentRuntime } from './registry';
import { lockPayment, mirrorStatus, OPEN, updatePayment } from './settle';

/** A new `initiated` attempt for the stored order total (SEC-69). */
export async function insertPayment(
  tx: Db,
  order: { id: string; totalMinor: number },
  runtime: Pick<PaymentRuntime, 'provider'>,
  now: Date,
): Promise<void> {
  await tx.insert(payments).values({
    orderId: order.id,
    provider: runtime.provider.id,
    method: 'online',
    amountMinor: order.totalMinor,
    isTest: runtime.provider.testMode,
    initiatedAt: now,
    createdAt: now,
    updatedAt: now,
  });
}

/**
 * Asks the provider for the open attempt's redirect. Safe to repeat (same provider idempotency
 * key). Returns `null` when there is nothing to pay or the provider did not answer usably.
 */
export async function startPayment(
  db: Db,
  runtime: PaymentRuntime,
  orderId: string,
  now: Date,
  logger: Logger,
): Promise<string | null> {
  const [row] = await db
    .select()
    .from(payments)
    .innerJoin(orders, eq(orders.id, payments.orderId))
    .where(
      and(
        eq(payments.orderId, orderId),
        eq(payments.provider, runtime.provider.id),
        inArray(payments.status, [...OPEN]),
      ),
    )
    .orderBy(desc(payments.initiatedAt));
  if (!row || row.orders.status !== 'pending_payment') return null;
  const { payments: payment, orders: order } = row;
  try {
    const created = await withTimeout(
      runtime.provider.createPayment({
        paymentId: payment.id,
        orderNumber: order.number,
        amountMinor: payment.amountMinor,
        currency: 'AZN',
        description: `MAĞARA ${order.number}`,
        returnUrl: `${runtime.appOrigin}/odenis/return/${order.locale}/${order.number}`,
        callbackUrl: `${runtime.appOrigin}/api/v1/payments/webhooks/${runtime.provider.id}`,
        customer: {
          ...(order.contactEmail ? { email: order.contactEmail } : {}),
          ...(order.contactPhone ? { phone: order.contactPhone } : {}),
        },
        idempotencyKey: payment.providerIdempotencyKey,
      }),
    );
    if (!runtime.provider.redirectOrigins.includes(new URL(created.redirectUrl).origin)) {
      throw new Error('redirect origin not allowed');
    }
    await db.transaction(async (tx) => {
      const locked = await lockPayment(tx, payment.id);
      const s = { tx, ...locked, actor: { type: 'system' as const }, now, logger };
      // A webhook may have settled the attempt meanwhile; then only the reference is missing.
      if (s.payment.status === 'initiated') {
        await updatePayment(s, { status: 'pending', providerRef: created.providerRef });
        await mirrorStatus(s, 'pending');
      } else {
        await tx
          .update(payments)
          .set({ providerRef: created.providerRef })
          .where(and(eq(payments.id, payment.id), isNull(payments.providerRef)));
      }
    });
    // The sandbox page is ours and localized; a real provider's URL is used as given.
    const redirect = new URL(created.redirectUrl);
    if (runtime.sandbox && order.locale === 'en') redirect.pathname = `/en${redirect.pathname}`;
    return redirect.href;
  } catch (error) {
    logger.error(
      { err: error, event: 'payment.create_failed', paymentId: payment.id },
      'provider did not create the payment',
    );
    return null;
  }
}

/**
 * The attempt to pay for a retry (S6.3): the open one, or a new one after a failed or cancelled
 * attempt. The order row lock and the one-open-attempt index keep a double click to one attempt.
 */
export async function prepareRetry(
  db: Db,
  runtime: PaymentRuntime,
  input: { orderId: string; key: string; now: Date },
): Promise<void> {
  await runIdempotent(db, {
    scope: `order:${input.orderId}`,
    key: input.key,
    endpoint: 'POST /orders/{orderNumber}/payments',
    body: {},
    now: input.now,
    work: async (tx) => {
      const [order] = await tx
        .select()
        .from(orders)
        .where(eq(orders.id, input.orderId))
        .for('update');
      if (order?.status !== 'pending_payment') {
        throw new AppError('conflict', 'This order cannot be paid.');
      }
      const attempts = await tx
        .select({ status: payments.status })
        .from(payments)
        .where(eq(payments.orderId, order.id));
      // Money of a wrong amount may already be held: staff resolve it first.
      if (attempts.some((a) => a.status === 'failed_verification')) {
        throw new AppError('conflict', 'This payment is under review.');
      }
      if (!attempts.some((a) => OPEN.includes(a.status))) {
        await insertPayment(tx, order, runtime, input.now);
        await tx
          .update(orders)
          .set({ paymentStatus: 'initiated', updatedAt: input.now })
          .where(eq(orders.id, order.id));
        await recordStatusEvent(tx, {
          orderId: order.id,
          kind: 'payment',
          from: order.paymentStatus,
          to: 'initiated',
          actor: { type: 'customer', id: order.customerId },
          at: input.now,
        });
      }
      return { status: 200, body: {} };
    },
  });
}
