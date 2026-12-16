import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { cartLines, orderStatusEvents, orders } from '@/db/schema';
import type { OrderDetailView, OrderSummaryView } from '@/contracts/orders';
import { createOrderRoutes } from '@/server/orders';
import { makeItem, shopRequest } from '../cart/helpers';
import { signedInCustomer } from '../../helpers/customer';
import { problemOf } from '../../helpers/staff';
import {
  cartWith,
  clearRateLimits,
  createCheckoutEnv,
  orderBody,
  placeOrder,
  tokenRows,
  type CheckoutEnv,
} from '../checkout/helpers';

let env: CheckoutEnv;
let routes: ReturnType<typeof createOrderRoutes>;
let alice: string;
let bob: string;
/** Alice's three orders, oldest first. */
let mine: string[];
let guest: { number: string; cookie: string };
let lineTotal: number;

const params = (orderNumber: string) => ({ params: Promise.resolve({ orderNumber }) }) as never;
const view = (number: string, cookie = '') =>
  routes.view(shopRequest(`/api/v1/orders/${number}`, { cookie }), params(number));
const detail = (number: string, cookie = '') =>
  routes.accountDetail(shopRequest(`/api/v1/account/orders/${number}`, { cookie }), params(number));
const list = (cookie: string, query = '') =>
  routes.accountList(shopRequest(`/api/v1/account/orders${query}`, { cookie }));
const lookup = (body: unknown, headers: Record<string, string> = {}) =>
  routes.lookup(shopRequest('/api/v1/orders/lookup', { method: 'POST', body, headers }));
const page = async (res: Response) =>
  (await res.json()) as { items: OrderSummaryView[]; nextCursor: string | null };
const cookieOf = (res: Response) => res.headers.get('set-cookie')?.split(';', 1)[0] ?? '';

beforeAll(async () => {
  env = await createCheckoutEnv();
  routes = createOrderRoutes({ deps: env.c.env.deps, cursorKey: new Uint8Array(32).fill(7) });
  const item = await makeItem(env);
  lineTotal = item.priceMinor * 2;
  const place = async (session: string) => {
    await clearRateLimits(env);
    // A customer's cart keeps its lines until payment; start each order from an empty one.
    await env.c.env.handle.db.delete(cartLines);
    const cart = await cartWith(env, item.variantId, 2, session);
    const cookie = [session, cart].filter(Boolean).join('; ');
    const res = await placeOrder(env, orderBody(env, lineTotal + 700), cookie);
    expect(res.status).toBe(201);
    const { orderNumber } = (await res.json()) as { orderNumber: string };
    return { number: orderNumber, cookie: cookieOf(res) };
  };
  alice = (await signedInCustomer(env.customers)).cookie;
  bob = (await signedInCustomer(env.customers)).cookie;
  mine = [];
  for (let i = 0; i < 3; i++) mine.push((await place(alice)).number);
  guest = await place('');
}, 60_000);
afterAll(async () => {
  await env.close();
});
beforeEach(async () => {
  await clearRateLimits(env);
});

describe('account order history', () => {
  it('pages the customer own orders, newest first', async () => {
    const first = await page(await list(alice, '?limit=2'));
    expect(first.items.map((o) => o.orderNumber)).toEqual([mine[2], mine[1]]);
    const second = await page(await list(alice, `?limit=2&cursor=${first.nextCursor}`));
    expect(second.items.map((o) => o.orderNumber)).toEqual([mine[0]]);
    expect(second.nextCursor).toBeNull();
    // A cursor is bound to the customer that received it.
    expect((await list(bob, `?cursor=${first.nextCursor}`)).status).toBe(422);
    expect((await page(await list(bob))).items).toEqual([]);
  });

  it('needs a session and a valid query', async () => {
    expect((await list('')).status).toBe(401);
    expect((await detail(mine[0]!)).status).toBe(401);
    expect((await list(alice, '?limit=101')).status).toBe(422);
    expect((await list(alice, '?cursor=forged.value')).status).toBe(422);
  });

  it('shows full detail to the owner only, without internal fields', async () => {
    const [row] = await env.c.env.handle.db
      .select({ id: orders.id })
      .from(orders)
      .where(eq(orders.number, mine[0]!));
    await env.c.env.handle.db.insert(orderStatusEvents).values({
      orderId: row!.id,
      kind: 'order',
      fromStatus: 'pending_payment',
      toStatus: 'cancelled',
      actorType: 'staff',
      reason: 'internal staff note',
      customerVisible: false,
    });
    const res = await detail(mine[0]!, alice);
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).not.toMatch(/internal staff note|actor|reason|cancelled/);
    const body = JSON.parse(text) as OrderDetailView;
    expect(body.masked).toBe(false);
    expect(body.contact.email).toBe('buyer@example.invalid');
    expect(body.address?.streetLine).toBe('Nizami küç. 1');
    expect(body.lines).toHaveLength(1);
    expect(body.lines[0]).toMatchObject({ quantity: 2, lineTotal: { amountMinor: lineTotal } });
    expect(body.totals.total.amountMinor).toBe(lineTotal + 700);
    expect(body.timeline.map((e) => `${e.kind}:${e.status}`)).toEqual(
      expect.arrayContaining(['order:pending_payment', 'payment:initiated']),
    );
    expect((await view(mine[0]!, alice)).status).toBe(200);

    for (const denied of [
      await detail(mine[0]!, bob),
      await detail(guest.number, bob),
      await detail('MG-2026-999999', bob),
      await view(mine[0]!, bob),
      await view(mine[0]!, guest.cookie),
      await view(mine[0]!),
    ]) {
      expect(denied.status).toBe(404);
    }
  });
});

describe('guest lookup', () => {
  it('returns the masked view and a 1 h cookie bound to that order', async () => {
    const contacts = [{ email: ' Buyer@Example.invalid ' }, { phone: '+994 (50) 123-45-67' }];
    for (const contact of contacts) {
      const res = await lookup({ orderNumber: guest.number, ...contact });
      expect(res.status).toBe(200);
      expect(res.headers.get('set-cookie')).toMatch(
        /^__Host-mg_oa=.+; Max-Age=3600; Path=\/; Secure; HttpOnly; SameSite=Lax$/,
      );
      const text = await res.text();
      expect(text).not.toMatch(/buyer@|501234567|Nizami|Mammadova/);
      const body = JSON.parse(text) as OrderDetailView;
      expect(body.masked).toBe(true);
      expect(body.contact).toEqual({
        name: 'A***',
        email: null,
        phone: null,
      });
      expect(body.address).toMatchObject({ city: 'Bakı', streetLine: null, phone: null });

      const seen = (await (await view(guest.number, cookieOf(res))).json()) as OrderDetailView;
      expect(seen.masked).toBe(true);
      expect((await view(mine[0]!, cookieOf(res))).status).toBe(404);
    }
    const origins = (await tokenRows(env)).map((t) => t.origin);
    expect(origins.filter((o) => o === 'lookup')).toHaveLength(2);
  });

  it('gives the checkout token the full view and expires the lookup token', async () => {
    const full = (await (await view(guest.number, guest.cookie)).json()) as OrderDetailView;
    expect(full.masked).toBe(false);
    const res = await lookup({ orderNumber: guest.number, email: 'buyer@example.invalid' });
    env.c.env.clock.advance(60 * 60 * 1000 + 1);
    expect((await view(guest.number, cookieOf(res))).status).toBe(404);
  });

  it('answers every mismatch with the same 404 and no cookie', async () => {
    const attempts = [
      { orderNumber: guest.number, email: 'other@example.invalid' },
      { orderNumber: guest.number, phone: '+994501234568' },
      { orderNumber: 'MG-2026-999999', email: 'buyer@example.invalid' },
    ];
    const seen = new Set<string>();
    for (const body of attempts) {
      const res = await lookup(body);
      expect(res.status).toBe(404);
      expect(res.headers.get('set-cookie')).toBeNull();
      seen.add(JSON.stringify({ ...(await problemOf(res)), requestId: undefined }));
    }
    expect(seen.size).toBe(1);
  });

  it('rejects bad input and cross-origin requests', async () => {
    const orderNumber = guest.number;
    const email = 'buyer@example.invalid';
    expect((await lookup({ orderNumber })).status).toBe(422);
    expect((await lookup({ orderNumber, email, phone: '+994501234567' })).status).toBe(422);
    expect((await lookup({ orderNumber, email, extra: 1 })).status).toBe(422);
    const crossOrigin = await lookup({ orderNumber, email }, { origin: 'https://evil.example' });
    expect(crossOrigin.status).toBe(403);
  });

  it('limits attempts per order number to 5 per hour, even from other addresses', async () => {
    const body = { orderNumber: guest.number, email: 'other@example.invalid' };
    const ip = (n: number) => ({ 'x-forwarded-for': `203.0.113.${n}` });
    for (let i = 1; i <= 5; i++) expect((await lookup(body, ip(i))).status).toBe(404);
    const blocked = await lookup({ ...body, email: 'buyer@example.invalid' }, ip(6));
    expect(blocked.status).toBe(429);
    expect(Number(blocked.headers.get('retry-after'))).toBeGreaterThan(0);
  });

  it('limits attempts per address to 10 per hour', async () => {
    const headers = { 'x-forwarded-for': '203.0.113.50' };
    const attempt = (n: number) =>
      lookup(
        { orderNumber: `MG-2026-9${String(n).padStart(5, '0')}`, email: 'a@example.invalid' },
        headers,
      );
    for (let i = 0; i < 10; i++) expect((await attempt(i)).status).toBe(404);
    expect((await attempt(10)).status).toBe(429);
  });
});
