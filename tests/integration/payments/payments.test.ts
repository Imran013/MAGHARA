import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  auditLog,
  carts,
  orders,
  paymentEvents,
  payments,
  refunds,
  stockReservations,
} from '@/db/schema';
import {
  GET as returnGet,
  POST as returnPost,
} from '@/app/odenis/return/[locale]/[orderNumber]/route';
import { createAdminPaymentRoutes } from '@/server/admin-api';
import { createLogger } from '@/server/http';
import { expireOrders, issueLookupAccess } from '@/server/orders';
import { sha256 } from '@/server/shared';
import {
  createPaymentRoutes,
  createPaymentRuntime,
  reconcileDue,
  reconcileOrder,
  recordEvent,
  retryEvents,
  startPayment,
  type PaymentProvider,
  type PaymentRuntime,
  type ProviderPaymentStatus,
} from '@/server/payments';
import { ORIGIN } from '../../helpers/http';
import { signedInCustomer } from '../../helpers/customer';
import { adminRequest, signedIn, withId } from '../../helpers/staff';
import { makeItem, shopRequest } from '../cart/helpers';
import {
  cartWith,
  clearRateLimits,
  createCheckoutEnv,
  orderBody,
  orderByNumber,
  placeOrder,
  stockOf,
  testPayments,
  type CheckoutEnv,
} from '../checkout/helpers';

let env: CheckoutEnv;
let item: Awaited<ReturnType<typeof makeItem>>;
let finance: { id: string; cookie: string };
let adminRoutes: ReturnType<typeof createAdminPaymentRoutes>;
const silent = createLogger('silent');
const DELIVERY = 700;

beforeAll(async () => {
  env = await createCheckoutEnv();
  item = await makeItem(env);
  finance = await signedIn(env.c.env, 'Payment Staff', ['payments.read', 'payments.refund']);
  // Same adapter instance as the storefront routes, so tests can stub the provider once.
  adminRoutes = createAdminPaymentRoutes({
    deps: env.c.env.deps,
    payments: env.payments,
    cursorKey: new Uint8Array(32).fill(7),
  });
}, 60_000);
afterAll(async () => {
  await env.close();
});
beforeEach(() => clearRateLimits(env));

const db = () => env.c.env.handle.db;
const now = () => env.c.env.clock.now;
const sandbox = () => env.payments.sandbox!;
const total = () => item.priceMinor + DELIVERY;

const attempts = (orderId: string) =>
  db().select().from(payments).where(eq(payments.orderId, orderId)).orderBy(payments.initiatedAt);
const paymentOf = async (id: string) =>
  (await db().select().from(payments).where(eq(payments.id, id)))[0]!;

async function place(session?: string) {
  const own = await cartWith(env, item.variantId, 1, session);
  const cart = [session, own].filter(Boolean).join('; ');
  const res = await placeOrder(env, orderBody(env, total()), cart);
  expect(res.status).toBe(201);
  const body = (await res.json()) as { orderNumber: string; paymentRedirectUrl: string };
  const order = await orderByNumber(env, body.orderNumber);
  const [payment] = await attempts(order.id);
  // A signed-in customer gets no order-access cookie.
  const oa = res.headers.get('set-cookie')?.split(';', 1)[0];
  return {
    order,
    payment: payment!,
    cookie: [cart, oa].filter(Boolean).join('; '),
    url: body.paymentRedirectUrl,
  };
}
type Placed = Awaited<ReturnType<typeof place>>;

const orderOf = (placed: Placed) => orderByNumber(env, placed.order.number);
const outcomes = async (paymentId: string) =>
  (
    await db()
      .select()
      .from(paymentEvents)
      .where(eq(paymentEvents.paymentId, paymentId))
      .orderBy(paymentEvents.receivedAt, paymentEvents.id)
  ).map((e) => e.outcome);

type Status = 'paid' | 'failed' | 'cancelled' | 'refunded';
function signed(
  placed: Placed,
  status: Status,
  extra: { amountMinor?: number; eventId?: string; occurredAt?: Date; signedAt?: Date } = {},
) {
  return sandbox().sign(
    {
      providerRef: `sbx_${placed.payment.id}`,
      paymentId: placed.payment.id,
      status,
      amountMinor: extra.amountMinor ?? placed.payment.amountMinor,
      occurredAt: extra.occurredAt ?? now(),
      ...(extra.eventId ? { eventId: extra.eventId } : {}),
    },
    extra.signedAt ?? now(),
  );
}
const send = (
  delivery: { headers: Headers; rawBody: Uint8Array },
  provider = 'sandbox',
  routes = env.paymentRoutes,
) =>
  routes.webhook(
    new Request(`${ORIGIN}/api/v1/payments/webhooks/${provider}`, {
      method: 'POST',
      headers: { ...Object.fromEntries(delivery.headers), host: new URL(ORIGIN).host },
      body: Buffer.from(delivery.rawBody),
    }),
    { params: Promise.resolve({ provider }) },
  );

const decide = (placed: Placed, decision: string, cookie = placed.cookie) =>
  env.paymentRoutes.sandboxDecide(
    shopRequest(`/api/v1/payments/sandbox/${placed.payment.id}`, {
      method: 'POST',
      body: { decision },
      cookie,
    }),
    { params: Promise.resolve({ paymentId: placed.payment.id }) },
  );

const retry = (placed: Placed, key: string = crypto.randomUUID(), cookie = placed.cookie) =>
  env.paymentRoutes.retry(
    shopRequest(`/api/v1/orders/${placed.order.number}/payments`, {
      method: 'POST',
      body: {},
      cookie,
      headers: { 'idempotency-key': key },
    }),
    { params: Promise.resolve({ orderNumber: placed.order.number }) },
  );

const admin = (
  action: 'refund' | 'resolve' | 'reconcile',
  paymentId: string,
  body: unknown,
  key: string = crypto.randomUUID(),
) =>
  adminRoutes[action](
    adminRequest(
      `/api/v1/admin/payments/${paymentId}/${action === 'refund' ? 'refunds' : action}`,
      { body, cookie: finance.cookie, headers: { 'idempotency-key': key } },
    ),
    withId(paymentId),
  );

/** A provider whose status query answers are chosen by the test. */
function stubbed(state: () => Promise<ProviderPaymentStatus>): PaymentRuntime {
  return { ...env.payments, provider: { ...env.payments.provider, fetchStatus: state } };
}

describe('placement and retry (S6.1, S6.3)', () => {
  it('creates a test payment for the stored total and returns an own-origin redirect', async () => {
    const placed = await place();
    expect(placed.url).toBe(`${ORIGIN}/odenis/sandbox/${placed.payment.id}`);
    expect(placed.payment).toMatchObject({
      status: 'pending',
      amountMinor: total(),
      isTest: true,
      providerRef: `sbx_${placed.payment.id}`,
    });
    expect((await orderOf(placed)).paymentStatus).toBe('pending');
  });

  it('never returns a redirect outside the adapter allowlist (SEC-21)', async () => {
    const placed = await place();
    const rogue: PaymentRuntime = {
      ...env.payments,
      provider: {
        ...env.payments.provider,
        createPayment: async () => ({ providerRef: 'x', redirectUrl: 'https://evil.example/p' }),
      },
    };
    expect(await startPayment(db(), rogue, placed.order.id, now(), silent)).toBeNull();
  });

  it('keeps the order after a decline and retries into one new attempt per key', async () => {
    const placed = await place();
    expect((await decide(placed, 'decline')).status).toBe(200);
    expect(await orderOf(placed)).toMatchObject({
      status: 'pending_payment',
      paymentStatus: 'failed',
    });
    const key = crypto.randomUUID();
    const first = await retry(placed, key);
    expect(first.status).toBe(200);
    const again = await retry(placed, key);
    expect(await again.json()).toEqual(await first.json());
    expect((await attempts(placed.order.id)).map((p) => p.status)).toEqual(['failed', 'pending']);
    expect((await orderOf(placed)).paymentStatus).toBe('pending');
  });

  it('refuses a retry without access and after confirmation', async () => {
    const placed = await place();
    expect((await retry(placed, crypto.randomUUID(), '')).status).toBe(404);
    expect((await decide(placed, 'approve', '')).status).toBe(404);
    await decide(placed, 'approve');
    expect((await retry(placed)).status).toBe(409);
    expect((await decide(placed, 'decline')).status).toBe(409);
  });

  const paymentView = (placed: Placed, cookie: string) =>
    env.paymentRoutes.sandboxView(
      shopRequest(`/api/v1/payments/sandbox/${placed.payment.id}`, { cookie }),
      { params: Promise.resolve({ paymentId: placed.payment.id }) },
    );

  it('gives a lookup token no payment action', async () => {
    const placed = await place();
    const issued = await issueLookupAccess(db(), placed.order.id, now());
    const lookup = issued.split(';', 1)[0]!;
    expect((await paymentView(placed, lookup)).status).toBe(404);
    expect((await decide(placed, 'approve', lookup)).status).toBe(404);
    expect((await retry(placed, crypto.randomUUID(), lookup)).status).toBe(404);
    expect(await orderOf(placed)).toMatchObject({
      status: 'pending_payment',
      paymentStatus: 'pending',
    });
    expect(await attempts(placed.order.id)).toHaveLength(1);
  });

  it('lets the owning customer pay without an order token, and no other customer', async () => {
    const owner = (await signedInCustomer(env.customers)).cookie;
    const other = (await signedInCustomer(env.customers)).cookie;
    const placed = await place(owner);
    expect((await decide(placed, 'decline', other)).status).toBe(404);
    expect((await paymentView(placed, owner)).status).toBe(200);
    expect((await decide(placed, 'decline', owner)).status).toBe(200);
    expect((await retry(placed, crypto.randomUUID(), owner)).status).toBe(200);
  });
});

describe('webhook (SEC-70, SEC-71)', () => {
  it('confirms the order, sells the stock and converts the cart, once', async () => {
    const before = await stockOf(env, item.itemId);
    const placed = await place();
    const delivery = signed(placed, 'paid', { eventId: `evt-${placed.payment.id}` });
    expect((await send(delivery)).status).toBe(200);
    expect((await send(delivery)).status).toBe(200);
    expect(await orderOf(placed)).toMatchObject({ status: 'confirmed', paymentStatus: 'paid' });
    expect(await outcomes(placed.payment.id)).toEqual(['applied']);
    expect(await stockOf(env, item.itemId)).toEqual({
      onHand: before.onHand - 1,
      reserved: before.reserved,
    });
    const [held] = await db()
      .select()
      .from(stockReservations)
      .where(eq(stockReservations.orderId, placed.order.id));
    expect(held!.status).toBe('converted');
    const [cart] = await db().select().from(carts).where(eq(carts.id, placed.order.cartId!));
    expect(cart).toMatchObject({ status: 'converted', convertedOrderId: placed.order.id });
  });

  it('rejects a bad signature, a stale timestamp and a foreign provider without writing', async () => {
    const placed = await place();
    const forged = signed(placed, 'paid');
    forged.rawBody[forged.rawBody.length - 2]! ^= 1;
    const old = signed(placed, 'paid', { signedAt: new Date(now().getTime() - 6 * 60_000) });
    for (const delivery of [forged, old]) {
      const res = await send(delivery);
      expect(res.status).toBe(401);
      expect(((await res.json()) as { detail: string }).detail).toBe('');
    }
    expect((await send(signed(placed, 'paid'), 'acme')).status).toBe(404);
    expect(await outcomes(placed.payment.id)).toEqual([]);
    expect((await orderOf(placed)).status).toBe('pending_payment');
  });

  it('ignores a failure that arrives after the success', async () => {
    const placed = await place();
    await send(signed(placed, 'paid'));
    await send(signed(placed, 'failed'));
    expect(await outcomes(placed.payment.id)).toEqual(['applied', 'duplicate_state']);
    expect((await paymentOf(placed.payment.id)).status).toBe('paid');
  });

  it('still applies a success that is older than an earlier failure', async () => {
    const placed = await place();
    await send(signed(placed, 'failed'));
    await send(signed(placed, 'paid', { occurredAt: new Date(now().getTime() - 1000) }));
    expect((await paymentOf(placed.payment.id)).status).toBe('paid');
    expect((await orderOf(placed)).status).toBe('confirmed');
  });

  it('records an unknown payment and changes nothing', async () => {
    const delivery = sandbox().sign(
      { providerRef: 'nobody', status: 'paid', amountMinor: 1, occurredAt: now() },
      now(),
    );
    expect((await send(delivery)).status).toBe(200);
    const rows = await db()
      .select()
      .from(paymentEvents)
      .where(eq(paymentEvents.outcome, 'unknown_payment'));
    expect(rows).toHaveLength(1);
    expect(rows[0]!.paymentId).toBeNull();
  });

  it('never marks a wrong amount paid, and staff resolve it with an audit row (SEC-50)', async () => {
    const placed = await place();
    await send(signed(placed, 'paid', { amountMinor: placed.payment.amountMinor - 1 }));
    expect((await paymentOf(placed.payment.id)).status).toBe('failed_verification');
    expect((await orderOf(placed)).status).toBe('pending_payment');
    expect(await outcomes(placed.payment.id)).toEqual(['amount_mismatch']);
    expect((await retry(placed)).status).toBe(409);
    await send(signed(placed, 'paid'));
    expect((await paymentOf(placed.payment.id)).status).toBe('failed_verification');

    const res = await admin('resolve', placed.payment.id, { to: 'paid', reason: 'bank statement' });
    expect(res.status).toBe(200);
    expect((await orderOf(placed)).status).toBe('confirmed');
    const rows = await db().select().from(auditLog).where(eq(auditLog.entityId, placed.payment.id));
    expect(rows.map((a) => a.action)).toEqual(
      expect.arrayContaining(['payments.failed_verification', 'payments.resolve']),
    );
  });
});

describe('expiry, late success and reconcile (ADR-017, SEC-72, SEC-74)', () => {
  const later = () => new Date(now().getTime() + 2 * 60 * 60 * 1000);
  const paidStatus = (placed: Placed): ProviderPaymentStatus => ({
    status: 'paid',
    amountMinor: placed.payment.amountMinor,
    currency: 'AZN',
  });

  it('records money for an expired order and flags it without confirming', async () => {
    const placed = await place();
    await expireOrders(db(), later(), silent);
    expect((await paymentOf(placed.payment.id)).status).toBe('expired');
    const stock = await stockOf(env, item.itemId);
    await send(signed(placed, 'paid'));
    expect(await orderOf(placed)).toMatchObject({
      status: 'expired',
      paymentStatus: 'paid',
      reviewReason: 'late_payment',
    });
    expect(await outcomes(placed.payment.id)).toEqual(['late_success']);
    expect(await stockOf(env, item.itemId)).toEqual(stock);

    const res = await admin('refund', placed.payment.id, {
      amountMinor: placed.payment.amountMinor,
      reason: 'late',
    });
    expect(res.status).toBe(201);
    expect((await orderOf(placed)).reviewResolvedAt).not.toBeNull();
  });

  it('asks the provider before expiring and confirms a paid order', async () => {
    const placed = await place();
    const paid = stubbed(async () => paidStatus(placed));
    await expireOrders(db(), later(), silent, async (id) => {
      if (id === placed.order.id) await reconcileOrder(db(), paid, id, now(), silent);
    });
    expect((await orderOf(placed)).status).toBe('confirmed');
  });

  it('expires as before when the status query fails', async () => {
    const placed = await place();
    const down = stubbed(() => Promise.reject(new Error('down')));
    await expireOrders(db(), later(), silent, (id) =>
      reconcileOrder(db(), down, id, now(), silent),
    );
    expect((await orderOf(placed)).status).toBe('expired');
  });

  it('reconciles only attempts older than 15 minutes, and a manual run is audited', async () => {
    const placed = await place();
    let calls = 0;
    const paid = stubbed(async () => {
      calls += 1;
      return paidStatus(placed);
    });
    await reconcileDue(db(), paid, new Date(now().getTime() + 60_000), silent);
    expect(calls).toBe(0);
    await reconcileDue(db(), paid, new Date(now().getTime() + 16 * 60_000), silent);
    expect((await orderOf(placed)).status).toBe('confirmed');

    const other = await place();
    const res = await admin('reconcile', other.payment.id, {});
    expect(await res.json()).toMatchObject({ result: 'pending', status: 'pending' });
    const rows = await db().select().from(auditLog).where(eq(auditLog.entityId, other.payment.id));
    expect(rows.map((r) => r.action)).toContain('payments.reconciled');
  });
});

describe('refunds (SEC-42, SEC-75)', () => {
  async function paid() {
    const placed = await place();
    await send(signed(placed, 'paid'));
    return placed;
  }

  it('caps refunds at the captured amount and replays a key once', async () => {
    const placed = await paid();
    const key = crypto.randomUUID();
    const body = { amountMinor: 100, reason: 'damaged' };
    const first = await admin('refund', placed.payment.id, body, key);
    const replay = await admin('refund', placed.payment.id, body, key);
    expect(first.status).toBe(201);
    expect(await replay.json()).toEqual(await first.json());
    expect(await paymentOf(placed.payment.id)).toMatchObject({
      status: 'partially_refunded',
      refundedMinor: 100,
    });
    const over = { amountMinor: total() - 99, reason: 'too much' };
    expect((await admin('refund', placed.payment.id, over)).status).toBe(422);
    const rest = { amountMinor: total() - 100, reason: 'rest' };
    expect((await admin('refund', placed.payment.id, rest)).status).toBe(201);
    expect((await paymentOf(placed.payment.id)).status).toBe('refunded');
    expect((await orderOf(placed)).paymentStatus).toBe('refunded');
  });

  it('reserves the full amount while the provider is silent, then releases it on failure', async () => {
    const placed = await paid();
    const key = crypto.randomUUID();
    const body = { amountMinor: total(), reason: 'all' };
    const provider = env.payments.provider as { refund?: PaymentProvider['refund'] };
    const refund = provider.refund!;
    try {
      provider.refund = () => Promise.reject(new Error('down'));
      const first = await admin('refund', placed.payment.id, body, key);
      expect(await first.json()).toMatchObject({ status: 'pending' });
      expect(await paymentOf(placed.payment.id)).toMatchObject({
        status: 'paid',
        refundedMinor: total(),
      });
      const more = { amountMinor: 1, reason: 'x' };
      expect((await admin('refund', placed.payment.id, more)).status).toBe(422);
      provider.refund = async () => ({ status: 'failed' });
      const second = await admin('refund', placed.payment.id, body, key);
      expect(await second.json()).toMatchObject({ status: 'failed' });
      expect((await paymentOf(placed.payment.id)).refundedMinor).toBe(0);
    } finally {
      provider.refund = refund;
    }
    const rows = await db().select().from(refunds).where(eq(refunds.paymentId, placed.payment.id));
    expect(rows).toHaveLength(1);
  });

  const reask = (paymentId: string, refundId: string, cookie = finance.cookie) =>
    adminRoutes.reask(
      adminRequest(`/api/v1/admin/payments/${paymentId}/refunds/${refundId}/reask`, {
        body: {},
        cookie,
      }),
      { params: Promise.resolve({ id: paymentId, refundId }) },
    );
  const provider = () => env.payments.provider as { refund?: PaymentProvider['refund'] };
  const rowsOf = (paymentId: string) =>
    db().select().from(refunds).where(eq(refunds.paymentId, paymentId));

  /** A paid payment with one refund of 100 that the provider has not confirmed. */
  async function unconfirmed(key: string = crypto.randomUUID()) {
    const placed = await paid();
    const refund = provider().refund!;
    try {
      provider().refund = () => Promise.reject(new Error('down'));
      const body = { amountMinor: 100, reason: 'damaged' };
      const first = await admin('refund', placed.payment.id, body, key);
      return { placed, id: ((await first.json()) as { id: string }).id };
    } finally {
      provider().refund = refund;
    }
  }

  it('re-asks under the stored key and releases a declined refund once, concurrently', async () => {
    const key = crypto.randomUUID();
    const { placed, id } = await unconfirmed(key);
    const refund = provider().refund!;
    const asked: string[] = [];
    try {
      provider().refund = async (input) => {
        asked.push(input.idempotencyKey);
        return { status: 'failed' };
      };
      const both = await Promise.all([reask(placed.payment.id, id), reask(placed.payment.id, id)]);
      expect(both.map((res) => res.status)).toEqual([200, 200]);
      expect((await paymentOf(placed.payment.id)).refundedMinor).toBe(0);
      expect(new Set(asked)).toEqual(new Set([key]));
      const calls = asked.length;
      expect(await (await reask(placed.payment.id, id)).json()).toMatchObject({ status: 'failed' });
      expect(asked).toHaveLength(calls);
    } finally {
      provider().refund = refund;
    }
    expect(await rowsOf(placed.payment.id)).toHaveLength(1);
  });

  it('confirms a re-asked refund once when asked concurrently', async () => {
    const { placed, id } = await unconfirmed();
    const both = await Promise.all([reask(placed.payment.id, id), reask(placed.payment.id, id)]);
    for (const res of both) expect(await res.json()).toMatchObject({ status: 'succeeded' });
    expect(await paymentOf(placed.payment.id)).toMatchObject({
      status: 'partially_refunded',
      refundedMinor: 100,
    });
    expect(await rowsOf(placed.payment.id)).toHaveLength(1);
  });

  it('keeps the refund pending when a re-ask is not answered', async () => {
    const { placed, id } = await unconfirmed();
    const refund = provider().refund!;
    try {
      provider().refund = () => Promise.reject(new Error('down'));
      const res = await reask(placed.payment.id, id);
      expect(res.status).toBe(200);
      expect(await res.json()).toMatchObject({ status: 'pending' });
    } finally {
      provider().refund = refund;
    }
    expect((await paymentOf(placed.payment.id)).refundedMinor).toBe(100);
  });

  it('refuses a re-ask of a foreign refund, without permission or a fresh step-up', async () => {
    const { placed, id } = await unconfirmed();
    const other = await paid();
    const reader = await signedIn(env.c.env, 'Payment Reader', ['payments.read']);
    expect((await reask(other.payment.id, id)).status).toBe(404);
    expect((await reask(placed.payment.id, id, reader.cookie)).status).toBe(403);
    env.c.env.clock.advance(11 * 60_000);
    expect((await reask(placed.payment.id, id)).status).toBe(401);
    expect((await rowsOf(placed.payment.id))[0]!.status).toBe('pending');
    // Later tests use the same staff session.
    env.c.env.clock.advance(-11 * 60_000);
  });

  it('does not count the event of an already confirmed refund twice', async () => {
    const placed = await paid();
    await admin('refund', placed.payment.id, { amountMinor: 100, reason: 'damaged' });
    const [row] = await db().select().from(refunds).where(eq(refunds.paymentId, placed.payment.id));
    const event = (refundRef?: string) =>
      sandbox().sign(
        {
          providerRef: `sbx_${placed.payment.id}`,
          status: 'refunded',
          amountMinor: 100,
          occurredAt: now(),
          ...(refundRef ? { refundRef } : {}),
        },
        now(),
      );
    await send(event(row!.providerRef!));
    await send(event());
    expect((await paymentOf(placed.payment.id)).refundedMinor).toBe(100);
    await send(event('made-at-provider'));
    expect((await paymentOf(placed.payment.id)).refundedMinor).toBe(200);
  });

  const refundEvent = (placed: Placed, refundRef: string) =>
    sandbox().sign(
      {
        providerRef: `sbx_${placed.payment.id}`,
        status: 'refunded',
        amountMinor: 100,
        occurredAt: now(),
        refundRef,
      },
      now(),
    );

  it('counts an external refund once, even under a second event id', async () => {
    const placed = await paid();
    await send(refundEvent(placed, 'ext-1'));
    await send(refundEvent(placed, 'ext-1'));
    expect((await paymentOf(placed.payment.id)).refundedMinor).toBe(100);
    expect(await outcomes(placed.payment.id)).toEqual(['applied', 'applied', 'duplicate_state']);
  });

  it('keeps a refund event that overtook its paid event and applies it later', async () => {
    const placed = await place();
    await send(refundEvent(placed, 'early-1'));
    expect(await outcomes(placed.payment.id)).toEqual([null]);
    await send(signed(placed, 'paid'));
    await retryEvents(db(), new Date(now().getTime() + 2 * 60_000), silent);
    expect(await paymentOf(placed.payment.id)).toMatchObject({
      status: 'partially_refunded',
      refundedMinor: 100,
    });
  });

  it('records a new status event after one was closed as error', async () => {
    const placed = await place();
    const amount = placed.payment.amountMinor;
    const providerRef = `sbx_${placed.payment.id}`;
    const eventId = `status:${sha256(`${providerRef}|paid|${amount}|AZN`).toString('hex')}`;
    const id = await recordEvent(
      db(),
      'sandbox',
      {
        eventId,
        providerRef,
        status: 'paid',
        amountMinor: amount,
        currency: 'AZN',
        occurredAt: now(),
      },
      'status_query',
      now(),
    );
    await db()
      .update(paymentEvents)
      .set({ processedAt: now(), outcome: 'error' })
      .where(eq(paymentEvents.id, id!));
    const paidAtProvider: PaymentRuntime = {
      ...env.payments,
      provider: {
        ...env.payments.provider,
        fetchStatus: async () => ({ status: 'paid', amountMinor: amount, currency: 'AZN' }),
      },
    };
    await reconcileOrder(db(), paidAtProvider, placed.order.id, now(), silent);
    expect((await paymentOf(placed.payment.id)).status).toBe('paid');
  });

  it('lets the buyer of a paid cart start a new one with the same cookie', async () => {
    const placed = await paid();
    await cartWith(env, item.variantId, 1, placed.cookie);
  });

  it('requires a fresh step-up', async () => {
    const placed = await paid();
    env.c.env.clock.advance(11 * 60_000);
    const res = await admin('refund', placed.payment.id, { amountMinor: 1, reason: 'late' });
    expect(res.status).toBe(401);
    expect((await paymentOf(placed.payment.id)).refundedMinor).toBe(0);
  });
});

describe('environment guards (SEC-05, SEC-76)', () => {
  const config = {
    APP_ORIGIN: ORIGIN,
    PAYMENT_PROVIDER: 'sandbox',
    SANDBOX_WEBHOOK_SECRET: 'ab'.repeat(32),
  };

  it('refuses the sandbox in production and any unknown provider', () => {
    expect(() => createPaymentRuntime({ ...config, APP_ENV: 'production' })).toThrow();
    expect(() =>
      createPaymentRuntime({ ...config, APP_ENV: 'test', PAYMENT_PROVIDER: 'acme' }),
    ).toThrow();
  });

  it('answers 404 on sandbox surfaces when the sandbox is not the provider', async () => {
    const { provider, appOrigin } = testPayments();
    const routes = createPaymentRoutes({
      deps: env.c.env.deps,
      payments: { provider: { ...provider, id: 'acme' }, appOrigin },
    });
    const placed = await place();
    expect((await send(signed(placed, 'paid'), 'sandbox', routes)).status).toBe(404);
    const res = await routes.sandboxView(
      shopRequest(`/api/v1/payments/sandbox/${placed.payment.id}`, { cookie: placed.cookie }),
      { params: Promise.resolve({ paymentId: placed.payment.id }) },
    );
    expect(res.status).toBe(404);
    const decided = await routes.sandboxDecide(
      shopRequest(`/api/v1/payments/sandbox/${placed.payment.id}`, {
        method: 'POST',
        cookie: placed.cookie,
        body: { decision: 'approve' },
      }),
      { params: Promise.resolve({ paymentId: placed.payment.id }) },
    );
    expect(decided.status).toBe(404);
    expect((await paymentOf(placed.payment.id)).status).toBe(placed.payment.status);
  });
});

describe('provider return route (SEC-73)', () => {
  const to = (locale: string, orderNumber: string) => ({
    params: Promise.resolve({ locale, orderNumber }),
  });

  it('answers GET and a cross-site POST with 303 and changes nothing', async () => {
    const placed = await place();
    const before = { order: await orderOf(placed), payments: await attempts(placed.order.id) };
    const number = placed.order.number;
    for (const [handler, method] of [
      [returnGet, 'GET'],
      [returnPost, 'POST'],
    ] as const) {
      const request = () =>
        new Request(`${ORIGIN}/odenis/return/az/${number}?status=paid`, {
          method,
          headers: { origin: 'https://provider.example' },
          ...(method === 'POST' ? { body: 'status=paid' } : {}),
        });
      const res = await handler(request(), to('az', number));
      expect(res.status).toBe(303);
      expect(res.headers.get('location')).toBe(`/sifaris/tesdiq/${number}`);
      const en = await handler(request(), to('en', number));
      expect(en.headers.get('location')).toBe(`/en/checkout/confirmation/${number}`);
    }
    expect({ order: await orderOf(placed), payments: await attempts(placed.order.id) }).toEqual(
      before,
    );
  });

  it('is 404 for an unknown locale or a malformed order number', async () => {
    const request = new Request(`${ORIGIN}/odenis/return/x/y`);
    expect((await returnGet(request, to('de', 'MG-2026-000001'))).status).toBe(404);
    expect((await returnGet(request, to('az', '//evil.example'))).status).toBe(404);
  });
});

describe('admin payment list (S6.5)', () => {
  const list = (query = '', cookie = finance.cookie) =>
    adminRoutes.list(adminRequest(`/api/v1/admin/payments${query}`, { method: 'GET', cookie }));
  type Body = { items: Record<string, unknown>[]; nextCursor: string | null };
  const read = async (query: string) => {
    const res = await list(query);
    expect(res.status).toBe(200);
    return (await res.json()) as Body;
  };

  it('requires payments.read', async () => {
    const other = await signedIn(env.c.env, 'No Payments', ['inventory.read']);
    expect((await list('', other.cookie)).status).toBe(403);
    expect((await list('', '')).status).toBe(401);
  });

  it('filters by order number and status without customer data', async () => {
    const placed = await place();
    await decide(placed, 'decline');
    await retry(placed);
    const byOrder = `?orderNumber=${placed.order.number}`;
    expect((await read(byOrder)).items).toHaveLength(2);
    const { items } = await read(`${byOrder}&status=failed`);
    expect(items).toEqual([
      {
        id: placed.payment.id,
        orderId: placed.order.id,
        orderNumber: placed.order.number,
        orderStatus: 'pending_payment',
        reviewReason: null,
        provider: 'sandbox',
        status: 'failed',
        isTest: true,
        amount: expect.anything(),
        refunded: expect.anything(),
        initiatedAt: expect.any(String),
        paidAt: null,
        completedAt: expect.any(String),
      },
    ]);
  });

  it('filters on the open review flag', async () => {
    const placed = await place();
    const byOrder = `?orderNumber=${placed.order.number}`;
    const flag = (set: Partial<typeof orders.$inferInsert>) =>
      db().update(orders).set(set).where(eq(orders.id, placed.order.id));
    await flag({ reviewRequiredAt: now(), reviewReason: 'late_payment' });
    const flagged = await read(`${byOrder}&reviewFlagged=true`);
    expect(flagged.items).toMatchObject([{ reviewReason: 'late_payment' }]);
    expect((await read(`${byOrder}&reviewFlagged=false`)).items).toEqual([]);
    await flag({ reviewResolvedAt: now() });
    expect((await read(`${byOrder}&reviewFlagged=true`)).items).toEqual([]);
    expect((await read(`${byOrder}&reviewFlagged=false`)).items).toMatchObject([
      { reviewReason: null },
    ]);
  });

  it('pages newest first without gaps or repeats', async () => {
    await place();
    await place();
    await place();
    const all = (await read('?limit=100')).items.map((p) => p.id);
    const seen: unknown[] = [];
    let cursor: string | null = null;
    do {
      const page: Body = await read(`?limit=2${cursor ? `&cursor=${cursor}` : ''}`);
      expect(page.items.length).toBeLessThanOrEqual(2);
      seen.push(...page.items.map((p) => p.id));
      cursor = page.nextCursor;
    } while (cursor);
    expect(seen).toEqual(all);
  });

  it('rejects a bad, foreign-filter or unknown query', async () => {
    await place();
    await place();
    const { nextCursor } = await read('?limit=1');
    for (const query of [
      '?cursor=nope',
      `?status=paid&cursor=${nextCursor}`,
      '?status=unknown',
      '?limit=0',
      '?email=a',
    ]) {
      expect((await list(query)).status, query).toBe(422);
    }
  });
});
