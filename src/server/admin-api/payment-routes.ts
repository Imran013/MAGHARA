import 'server-only';
import {
  adminPaymentListQuery,
  reaskRefundBody,
  reaskRefundParams,
  reconcileBody,
  refundBody,
  resolvePaymentBody,
} from '@/contracts/payments';
import { idParams } from '@/contracts/staff-admin';
import { decodeSecretKey, getConfig } from '../config';
import type { Ctx } from '../context';
import { defineRoute, json, type RouteDeps } from '../http';
import {
  createRefund,
  getPaymentRuntime,
  listOrderPayments,
  listPayments,
  manualReconcile,
  reaskRefund,
  resolvePayment,
  type PaymentRuntime,
  type StaffCall,
} from '../payments';
import { idempotencyKey, requestMeta, staffOf } from './common';

export interface AdminPaymentRouteOptions {
  /** Test seam: route deps (clock, logger, db). Production reads validated config. */
  readonly deps?: RouteDeps;
  /** Test seam: replaces the configured provider. */
  readonly payments?: PaymentRuntime;
  /** Test seam: `CURSOR_SECRET` bytes. */
  readonly cursorKey?: Uint8Array;
}

const staffCall = (ctx: Ctx, request: Request, ip: string | undefined): StaffCall => ({
  staffId: staffOf(ctx).userId,
  now: ctx.now(),
  logger: ctx.logger,
  request: requestMeta(ctx, request, ip),
});

/** HTTP adapter for payment administration (S6.5). */
export function createAdminPaymentRoutes(options: AdminPaymentRouteOptions = {}) {
  const deps = options.deps ? { deps: options.deps } : {};
  const runtime = () => options.payments ?? getPaymentRuntime();

  const cursorKey = (): Uint8Array =>
    options.cursorKey ?? (decodeSecretKey(getConfig().CURSOR_SECRET) as Uint8Array);

  const list = defineRoute({
    route: '/api/v1/admin/payments',
    auth: 'staff',
    permission: 'payments.read',
    input: { query: adminPaymentListQuery },
    ...deps,
    handler: async ({ ctx, query }) => json(await listPayments(ctx.db, cursorKey(), query)),
  });

  const orderPayments = defineRoute({
    route: '/api/v1/admin/orders/{id}/payments',
    auth: 'staff',
    permission: 'payments.read',
    input: { params: idParams },
    ...deps,
    handler: async ({ ctx, params }) => json(await listOrderPayments(ctx.db, params.id)),
  });

  const reconcile = defineRoute({
    route: '/api/v1/admin/payments/{id}/reconcile',
    auth: 'staff',
    permission: 'payments.refund',
    input: { params: idParams, body: reconcileBody },
    ...deps,
    handler: async ({ ctx, request, clientIp, params }) =>
      json(await manualReconcile(ctx.db, runtime(), params.id, staffCall(ctx, request, clientIp))),
  });

  const refund = defineRoute({
    route: '/api/v1/admin/payments/{id}/refunds',
    auth: 'staff',
    permission: 'payments.refund',
    stepUp: true,
    input: { params: idParams, body: refundBody },
    ...deps,
    handler: async ({ ctx, request, clientIp, params, body }) => {
      const out = await createRefund(ctx.db, runtime(), {
        ...staffCall(ctx, request, clientIp),
        paymentId: params.id,
        body,
        key: idempotencyKey(request),
      });
      return json(out.body, { status: out.status });
    },
  });

  const reask = defineRoute({
    route: '/api/v1/admin/payments/{id}/refunds/{refundId}/reask',
    auth: 'staff',
    permission: 'payments.refund',
    stepUp: true,
    input: { params: reaskRefundParams, body: reaskRefundBody },
    ...deps,
    handler: async ({ ctx, request, clientIp, params }) =>
      json(
        await reaskRefund(ctx.db, runtime(), {
          ...staffCall(ctx, request, clientIp),
          paymentId: params.id,
          refundId: params.refundId,
        }),
      ),
  });

  const resolve = defineRoute({
    route: '/api/v1/admin/payments/{id}/resolve',
    auth: 'staff',
    permission: 'payments.refund',
    stepUp: true,
    input: { params: idParams, body: resolvePaymentBody },
    ...deps,
    handler: async ({ ctx, request, clientIp, params, body }) =>
      json(
        await resolvePayment(ctx.db, {
          ...staffCall(ctx, request, clientIp),
          paymentId: params.id,
          body,
        }),
      ),
  });

  return { list, orderPayments, reconcile, refund, reask, resolve };
}
