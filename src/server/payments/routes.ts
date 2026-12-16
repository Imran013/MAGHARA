import 'server-only';
import { and, eq } from 'drizzle-orm';
import { orders, payments } from '@/db/schema';
import { orderNumberParams, type PaymentStatus } from '@/contracts/orders';
import {
  retryPaymentBody,
  sandboxDecisionBody,
  sandboxPaymentParams,
  webhookParams,
  type SandboxPaymentView,
} from '@/contracts/payments';
import { resolveCartActor } from '../cart';
import { azn } from '../catalog-public';
import type { Ctx, Db } from '../context';
import {
  defineRoute,
  idempotencyKey,
  json,
  readBodyBytes,
  type RouteDeps,
  type RouteGuard,
} from '../http';
import { authorizedOrder } from '../orders';
import { failClosed, hit, windowRetryAfter } from '../ratelimit';
import { AppError } from '../shared';
import { processEvent, recordEvent } from './inbox';
import { WebhookRejected } from './provider';
import { getPaymentRuntime, type PaymentRuntime } from './registry';
import { OPEN } from './settle';
import { prepareRetry, startPayment } from './start';

export interface PaymentRouteOptions {
  /** Test seam: route deps (clock, logger, db). Production reads validated config. */
  readonly deps?: RouteDeps;
  /** Test seam: replaces the configured provider. */
  readonly payments?: PaymentRuntime;
}

/** api-contracts.md section 3: payment retry, per IP and per customer. */
export const RETRY_LIMIT = 10;
const HOUR_MS = 60 * 60 * 1000;
const notFound = () => new AppError('not-found', 'Not found.');

/** Verify, record (Tx A), apply (Tx B). Sandbox decisions take the very same path. */
async function deliver(
  runtime: PaymentRuntime,
  ctx: Ctx,
  delivery: { headers: Headers; rawBody: Uint8Array },
): Promise<void> {
  const now = ctx.now();
  let event;
  try {
    event = await runtime.provider.verifyWebhook({ ...delivery, now });
  } catch (error) {
    if (!(error instanceof WebhookRejected)) throw error;
    ctx.logger.warn(
      { event: 'security.webhook_rejected', reason: error.reason },
      'webhook rejected',
    );
    throw new AppError('unauthenticated', '');
  }
  const id = await recordEvent(ctx.db, runtime.provider.id, event, 'webhook', now);
  // A duplicate has no side effect; an unfinished earlier one is picked up by the job.
  if (id !== null) await processEvent(ctx.db, id, now, ctx.logger);
}

async function sandboxPayment(db: Db, paymentId: string, cookie: string | null, now: Date) {
  const [row] = await db
    .select({ payment: payments, number: orders.number })
    .from(payments)
    .innerJoin(orders, eq(orders.id, payments.orderId))
    .where(and(eq(payments.id, paymentId), eq(payments.provider, 'sandbox')));
  if (!row) throw notFound();
  // A `lookup` token proves only order number + contact: it must never decide a payment.
  await authorizedOrder(db, row.number, cookie, now, 'checkout');
  return row;
}

const retryGuard: RouteGuard = async ({ ctx, request, clientIp }) => {
  const now = ctx.now();
  const limit = async (key: string) => {
    if ((await failClosed(() => hit(ctx.db, key, HOUR_MS, now))) > RETRY_LIMIT) {
      throw new AppError('rate-limited', 'Too many attempts. Try again later.', undefined, {
        retryAfterSeconds: windowRetryAfter(now, HOUR_MS),
      });
    }
  };
  await limit(`pay-retry:ip:${clientIp ?? 'unknown'}`);
  const actor = await resolveCartActor(ctx.db, request.headers.get('cookie'), now);
  if (actor.kind === 'customer') await limit(`pay-retry:customer:${actor.customerId}`);
};

/**
 * Webhook, payment retry and the sandbox decision API. Order routes are declared `public` for
 * `defineRoute`; access is decided per order. Sandbox routes are 404 unless the sandbox is the
 * configured provider, which the registry allows outside production only (SEC-76).
 */
export function createPaymentRoutes(options: PaymentRouteOptions = {}) {
  const deps = options.deps ? { deps: options.deps } : {};
  const runtimeOf = () => options.payments ?? getPaymentRuntime();
  const sandboxOf = () => {
    const runtime = runtimeOf();
    if (!runtime.sandbox) throw notFound();
    return { runtime, sandbox: runtime.sandbox };
  };

  /** Provider signature only: no cookies, session or CSRF (SEC-70). */
  const webhook = defineRoute({
    route: '/api/v1/payments/webhooks/{provider}',
    auth: 'public',
    csrf: 'webhook',
    input: { params: webhookParams },
    ...deps,
    handler: async ({ ctx, request, params }) => {
      const runtime = runtimeOf();
      if (params.provider !== runtime.provider.id) throw notFound();
      const rawBody = await readBodyBytes(request);
      await deliver(runtime, ctx, { headers: request.headers, rawBody });
      return json({});
    },
  });

  const retry = defineRoute({
    route: '/api/v1/orders/{orderNumber}/payments',
    auth: 'public',
    guards: [retryGuard],
    input: { params: orderNumberParams, body: retryPaymentBody },
    ...deps,
    handler: async ({ ctx, request, params }) => {
      const now = ctx.now();
      const order = await authorizedOrder(
        ctx.db,
        params.orderNumber,
        request.headers.get('cookie'),
        now,
        'checkout',
      );
      const key = idempotencyKey(request);
      const runtime = runtimeOf();
      await prepareRetry(ctx.db, runtime, { orderId: order.id, key, now });
      const url = await startPayment(ctx.db, runtime, order.id, now, ctx.logger);
      if (url === null) {
        throw new AppError('service-unavailable', 'The payment could not be started. Try again.');
      }
      return json({ paymentRedirectUrl: url });
    },
  });

  const sandboxView = defineRoute({
    route: '/api/v1/payments/sandbox/{paymentId}',
    auth: 'public',
    input: { params: sandboxPaymentParams },
    ...deps,
    handler: async ({ ctx, request, params }) => {
      sandboxOf();
      const { payment, number } = await sandboxPayment(
        ctx.db,
        params.paymentId,
        request.headers.get('cookie'),
        ctx.now(),
      );
      const view: SandboxPaymentView = {
        orderNumber: number,
        status: payment.status as PaymentStatus,
        amount: azn(payment.amountMinor),
      };
      return json(view);
    },
  });

  const sandboxDecide = defineRoute({
    route: '/api/v1/payments/sandbox/{paymentId}',
    auth: 'public',
    input: { params: sandboxPaymentParams, body: sandboxDecisionBody },
    ...deps,
    handler: async ({ ctx, request, params, body }) => {
      const { runtime, sandbox } = sandboxOf();
      const now = ctx.now();
      const { payment, number } = await sandboxPayment(
        ctx.db,
        params.paymentId,
        request.headers.get('cookie'),
        now,
      );
      if (!OPEN.includes(payment.status)) {
        throw new AppError('conflict', 'This payment is already finished.');
      }
      const delivery = sandbox.decide(
        {
          paymentId: payment.id,
          providerRef: payment.providerRef ?? `sbx_${payment.id}`,
          amountMinor: payment.amountMinor,
        },
        body.decision,
        now,
      );
      if (delivery) await deliver(runtime, ctx, delivery);
      return json({ orderNumber: number });
    },
  });

  return { webhook, retry, sandboxView, sandboxDecide };
}
