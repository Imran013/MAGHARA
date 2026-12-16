import 'server-only';
import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import type { Logger } from 'pino';
import { orders, paymentEvents, payments, refunds } from '@/db/schema';
import type { OrderStatus, PaymentStatus } from '@/contracts/orders';
import type {
  AdminPaymentListItem,
  AdminPaymentListQuery,
  AdminPaymentView,
  RefundBody,
  RefundView,
  ResolvePaymentBody,
} from '@/contracts/payments';
import { DEFAULT_ADMIN_PAGE, type Page } from '@/contracts/staff-admin';
import { writeAudit, type AuditRequestMeta } from '../audit';
import { azn } from '../catalog-public';
import type { Db } from '../context';
import { runIdempotent } from '../idempotency';
import { AppError, signCursor, verifyCursor } from '../shared';
import { withTimeout } from './provider';
import { reconcilePayment } from './reconcile';
import type { PaymentRuntime } from './registry';
import {
  CAPTURED,
  lockPayment,
  markPaid,
  mirrorStatus,
  settleRefunded,
  updatePayment,
} from './settle';

export interface StaffCall {
  readonly staffId: string;
  readonly now: Date;
  readonly logger: Logger;
  readonly request: AuditRequestMeta;
}

const refundView = (r: typeof refunds.$inferSelect): RefundView => ({
  id: r.id,
  amount: azn(r.amountMinor),
  reason: r.reason,
  mode: r.mode as RefundView['mode'],
  status: r.status as RefundView['status'],
  staffUserId: r.staffUserId,
  createdAt: r.createdAt.toISOString(),
  completedAt: r.completedAt?.toISOString() ?? null,
});

/** All payments, newest first, keyset `(initiated_at, id)` descending (S6.5). */
export async function listPayments(
  db: Db,
  cursorKey: Uint8Array,
  query: AdminPaymentListQuery,
): Promise<Page<AdminPaymentListItem>> {
  const limit = query.limit ?? DEFAULT_ADMIN_PAGE;
  // A cursor is only valid for the filters it was issued with.
  const filters = [query.status, query.reviewFlagged, query.orderNumber];
  const scope = `payments:${filters.map((f) => f ?? '').join(':')}`;
  const openReview = sql`(${orders.reviewRequiredAt} IS NOT NULL AND ${orders.reviewResolvedAt} IS NULL)`;
  const conds: ReturnType<typeof sql>[] = [];
  if (query.status !== undefined) conds.push(eq(payments.status, query.status));
  if (query.orderNumber !== undefined) conds.push(eq(orders.number, query.orderNumber));
  if (query.reviewFlagged !== undefined) {
    conds.push(query.reviewFlagged ? openReview : sql`NOT ${openReview}`);
  }
  if (query.cursor !== undefined) {
    const v = verifyCursor(cursorKey, scope, query.cursor);
    const [ts, id] = v ?? [];
    if (ts === undefined || id === undefined || v?.length !== 2) {
      throw new AppError('validation', 'Request validation failed.', [
        { pointer: '/query/cursor', code: 'invalid_cursor', message: 'Kursor düzgün deyil.' },
      ]);
    }
    conds.push(sql`(${payments.initiatedAt}, ${payments.id}) < (${ts}::timestamptz, ${id}::uuid)`);
  }
  const rows = await db
    .select({
      payment: payments,
      // Full microsecond precision for the cursor; a `Date` would drop it.
      atText: sql<string>`${payments.initiatedAt}::text`,
      orderNumber: orders.number,
      orderStatus: orders.status,
      reviewReason: sql<
        AdminPaymentListItem['reviewReason']
      >`CASE WHEN ${openReview} THEN ${orders.reviewReason} END`,
    })
    .from(payments)
    .innerJoin(orders, eq(orders.id, payments.orderId))
    .where(and(...conds))
    .orderBy(desc(payments.initiatedAt), desc(payments.id))
    .limit(limit + 1);
  const page = rows.slice(0, limit);
  const last = page[page.length - 1];
  return {
    items: page.map(({ payment: p, ...row }) => ({
      id: p.id,
      orderId: p.orderId,
      orderNumber: row.orderNumber,
      orderStatus: row.orderStatus as OrderStatus,
      reviewReason: row.reviewReason,
      provider: p.provider,
      status: p.status as PaymentStatus,
      isTest: p.isTest,
      amount: azn(p.amountMinor),
      refunded: azn(p.refundedMinor),
      initiatedAt: p.initiatedAt.toISOString(),
      paidAt: p.paidAt?.toISOString() ?? null,
      completedAt: p.completedAt?.toISOString() ?? null,
    })),
    nextCursor:
      rows.length > limit && last
        ? signCursor(cursorKey, scope, [last.atText, last.payment.id])
        : null,
  };
}

export async function listOrderPayments(db: Db, orderId: string) {
  const [order] = await db.select({ id: orders.id }).from(orders).where(eq(orders.id, orderId));
  if (!order) throw new AppError('not-found', 'Not found.');
  const rows = await db
    .select()
    .from(payments)
    .where(eq(payments.orderId, orderId))
    .orderBy(desc(payments.initiatedAt));
  const ids = rows.map((p) => p.id);
  const events = ids.length
    ? await db
        .select()
        .from(paymentEvents)
        .where(inArray(paymentEvents.paymentId, ids))
        .orderBy(asc(paymentEvents.receivedAt))
    : [];
  const done = await db
    .select()
    .from(refunds)
    .where(eq(refunds.orderId, orderId))
    .orderBy(asc(refunds.createdAt));
  const items: AdminPaymentView[] = rows.map((p) => ({
    id: p.id,
    provider: p.provider,
    providerRef: p.providerRef,
    method: p.method,
    status: p.status as PaymentStatus,
    isTest: p.isTest,
    amount: azn(p.amountMinor),
    refunded: azn(p.refundedMinor),
    initiatedAt: p.initiatedAt.toISOString(),
    paidAt: p.paidAt?.toISOString() ?? null,
    events: events
      .filter((e) => e.paymentId === p.id)
      .map((e) => ({
        id: e.id,
        type: e.type,
        amountMinor: e.amountMinor,
        occurredAt: e.occurredAt?.toISOString() ?? null,
        receivedAt: e.receivedAt.toISOString(),
        outcome: e.outcome,
        attempts: e.attempts,
      })),
    refunds: done.filter((r) => r.paymentId === p.id).map(refundView),
  }));
  return { items };
}

export async function manualReconcile(
  db: Db,
  runtime: PaymentRuntime,
  paymentId: string,
  call: StaffCall,
) {
  const [payment] = await db.select().from(payments).where(eq(payments.id, paymentId));
  if (!payment) throw new AppError('not-found', 'Not found.');
  if (payment.provider !== runtime.provider.id || payment.providerRef === null) {
    throw new AppError('conflict', 'This payment cannot be queried at the provider.');
  }
  let result;
  try {
    result = await reconcilePayment(
      db,
      runtime,
      { id: payment.id, providerRef: payment.providerRef },
      call.now,
      call.logger,
    );
  } catch (error) {
    call.logger.error({ err: error, event: 'payment.reconcile_failed', paymentId }, 'query failed');
    throw new AppError('service-unavailable', 'The payment provider did not answer.');
  }
  await writeAudit(db, {
    actor: { type: 'staff', id: call.staffId },
    permission: 'payments.refund',
    action: 'payments.reconciled',
    entityType: 'payment',
    entityId: paymentId,
    metadata: { result },
    request: call.request,
  });
  const [after] = await db
    .select({ status: payments.status })
    .from(payments)
    .where(eq(payments.id, paymentId));
  return { paymentId, status: after!.status as PaymentStatus, result };
}

/** Closes a pending provider refund; `failed` gives the reserved capacity back (SEC-75). */
async function closeRefund(
  db: Db,
  refundId: string,
  result: { status: 'succeeded' | 'failed'; providerRef?: string | undefined },
  call: StaffCall,
) {
  await db.transaction(async (tx) => {
    const [ref] = await tx
      .select({ paymentId: refunds.paymentId })
      .from(refunds)
      .where(eq(refunds.id, refundId));
    const locked = await lockPayment(tx, ref!.paymentId);
    const [closed] = await tx
      .update(refunds)
      .set({ status: result.status, providerRef: result.providerRef, completedAt: call.now })
      .where(and(eq(refunds.id, refundId), eq(refunds.status, 'pending')))
      .returning();
    if (!closed) return;
    if (result.status === 'failed') {
      await tx
        .update(payments)
        .set({ refundedMinor: sql`${payments.refundedMinor} - ${closed.amountMinor}` })
        .where(eq(payments.id, closed.paymentId));
    }
    const actor = { type: 'staff' as const, id: call.staffId };
    await settleRefunded({ tx, ...locked, actor, now: call.now, logger: call.logger });
    await writeAudit(tx, {
      actor,
      permission: 'payments.refund',
      action: `payments.refund_${result.status}`,
      entityType: 'payment',
      entityId: closed.paymentId,
      metadata: { refundId, amountMinor: closed.amountMinor },
      request: call.request,
    });
  });
}

/**
 * `POST /admin/payments/{id}/refunds`. Capacity is reserved under the row lock before the provider
 * is called. An unanswered call leaves the refund `pending` (the money stays reserved); repeating
 * the request with the same key asks the provider again with the same key.
 */
export async function createRefund(
  db: Db,
  runtime: PaymentRuntime,
  input: StaffCall & { paymentId: string; body: RefundBody; key: string },
) {
  const out = await runIdempotent(db, {
    scope: `staff:${input.staffId}`,
    key: input.key,
    endpoint: 'POST /admin/payments/{id}/refunds',
    body: { paymentId: input.paymentId, ...input.body },
    now: input.now,
    work: async (tx) => {
      const locked = await lockPayment(tx, input.paymentId);
      const { payment, order } = locked;
      // `refunds.idempotency_key` is unique for good, unlike the 24 h replay record.
      const [used] = await tx
        .select({ id: refunds.id })
        .from(refunds)
        .where(eq(refunds.idempotencyKey, input.key));
      if (used) {
        throw new AppError('idempotency-key-reused', 'This Idempotency-Key was already used.');
      }
      if (!CAPTURED.includes(payment.status)) {
        throw new AppError('invalid-state-transition', 'This payment cannot be refunded.');
      }
      const { amountMinor, reason } = input.body;
      const [reserved] = await tx
        .update(payments)
        .set({
          refundedMinor: sql`${payments.refundedMinor} + ${amountMinor}`,
          version: sql`${payments.version} + 1`,
          updatedAt: input.now,
        })
        .where(
          and(
            eq(payments.id, payment.id),
            sql`${payments.refundedMinor} + ${amountMinor} <= ${payments.amountMinor}`,
          ),
        )
        .returning({ id: payments.id });
      if (!reserved) {
        throw new AppError('validation', 'The refund exceeds the remaining amount.', [
          { pointer: '/body/amountMinor', code: 'too_big', message: 'Məbləğ qalıqdan çoxdur.' },
        ]);
      }
      const viaProvider = payment.provider === runtime.provider.id && !!runtime.provider.refund;
      const [refund] = await tx
        .insert(refunds)
        .values({
          paymentId: payment.id,
          orderId: order.id,
          amountMinor,
          reason,
          mode: viaProvider ? 'provider' : 'manual',
          status: viaProvider ? 'pending' : 'succeeded',
          staffUserId: input.staffId,
          idempotencyKey: input.key,
          createdAt: input.now,
          completedAt: viaProvider ? null : input.now,
        })
        .returning({ id: refunds.id });
      const actor = { type: 'staff' as const, id: input.staffId };
      await writeAudit(tx, {
        actor,
        permission: 'payments.refund',
        action: 'payments.refund',
        entityType: 'payment',
        entityId: payment.id,
        metadata: { refundId: refund!.id, amountMinor, reason },
        request: input.request,
      });
      if (!viaProvider) {
        await settleRefunded({ tx, ...locked, actor, now: input.now, logger: input.logger });
      }
      return { status: 201, body: { refundId: refund!.id } };
    },
  });

  const row = await askProvider(db, runtime, out.body.refundId, input);
  return { status: out.status, body: refundView(row.refund) };
}

/**
 * `POST /admin/payments/{id}/refunds/{refundId}/reask`: asks the provider about an existing pending
 * refund with its stored key, so no second refund can result. A settled refund is returned as is.
 */
export async function reaskRefund(
  db: Db,
  runtime: PaymentRuntime,
  input: StaffCall & { paymentId: string; refundId: string },
): Promise<RefundView> {
  const [found] = await db
    .select({ refund: refunds, provider: payments.provider, providerRef: payments.providerRef })
    .from(refunds)
    .innerJoin(payments, eq(payments.id, refunds.paymentId))
    .where(and(eq(refunds.id, input.refundId), eq(refunds.paymentId, input.paymentId)));
  if (!found) throw new AppError('not-found', 'Not found.');
  if (found.refund.status !== 'pending') return refundView(found.refund);
  if (
    found.refund.mode !== 'provider' ||
    found.providerRef === null ||
    found.provider !== runtime.provider.id ||
    !runtime.provider.refund
  ) {
    throw new AppError('conflict', 'This refund cannot be asked at the provider.');
  }
  await writeAudit(db, {
    actor: { type: 'staff', id: input.staffId },
    permission: 'payments.refund',
    action: 'payments.refund_reasked',
    entityType: 'payment',
    entityId: input.paymentId,
    metadata: { refundId: input.refundId },
    request: input.request,
  });
  return refundView((await askProvider(db, runtime, input.refundId, input)).refund);
}

/**
 * Sends a pending refund to the provider under the refund's own key and closes it on a final
 * answer. No answer leaves it `pending`. Returns the row as it stands afterwards.
 */
async function askProvider(db: Db, runtime: PaymentRuntime, refundId: string, call: StaffCall) {
  const load = async () => {
    const [row] = await db
      .select({ refund: refunds, providerRef: payments.providerRef })
      .from(refunds)
      .innerJoin(payments, eq(payments.id, refunds.paymentId))
      .where(eq(refunds.id, refundId));
    return row!;
  };
  const row = await load();
  if (row.refund.status !== 'pending' || row.providerRef === null || !runtime.provider.refund) {
    return row;
  }
  try {
    const result = await withTimeout(
      runtime.provider.refund({
        providerRef: row.providerRef,
        amountMinor: row.refund.amountMinor,
        idempotencyKey: row.refund.idempotencyKey,
      }),
    );
    if (result.status !== 'pending') {
      const { status, providerRef } = result;
      await closeRefund(db, refundId, { status, providerRef }, call);
    }
  } catch (error) {
    call.logger.error(
      { err: error, event: 'payment.refund_unconfirmed', refundId },
      'provider did not confirm the refund',
    );
  }
  return load();
}

/** `failed_verification` exit (ADR-017, G-8): staff only, with a reason in the audit row. */
export async function resolvePayment(
  db: Db,
  input: StaffCall & { paymentId: string; body: ResolvePaymentBody },
) {
  return db.transaction(async (tx) => {
    const locked = await lockPayment(tx, input.paymentId);
    if (locked.payment.status !== 'failed_verification') {
      throw new AppError('invalid-state-transition', 'This payment needs no resolution.');
    }
    const actor = { type: 'staff' as const, id: input.staffId };
    const s = { tx, ...locked, actor, now: input.now, logger: input.logger };
    if (input.body.to === 'paid') await markPaid(s, null);
    else {
      await updatePayment(s, { status: 'failed', completedAt: input.now });
      await mirrorStatus(s, 'failed');
    }
    await writeAudit(tx, {
      actor,
      permission: 'payments.refund',
      action: 'payments.resolve',
      entityType: 'payment',
      entityId: input.paymentId,
      before: { status: 'failed_verification' },
      after: { status: input.body.to },
      metadata: { reason: input.body.reason },
      request: input.request,
    });
    return { paymentId: input.paymentId, status: input.body.to as PaymentStatus };
  });
}
