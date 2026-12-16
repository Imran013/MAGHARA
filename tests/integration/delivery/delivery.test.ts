import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { auditLog } from '@/db/schema';
import { createDeliveryRoutes } from '@/server/delivery';
import { adminRequest, createRole, createStaff, fullLogin, withId } from '../../helpers/staff';
import { added, createCartEnv, makeItem, shopRequest, type CartEnv } from '../cart/helpers';

let env: CartEnv;
let admin = '';
let quoteRoute: ReturnType<typeof createDeliveryRoutes>['quote'];
beforeAll(async () => {
  env = await createCartEnv();
  await createRole(env.c.env, 'Delivery editor', ['delivery.read', 'delivery.write']);
  const user = await createStaff(env.c.env, { role: 'Delivery editor' });
  admin = (await fullLogin(env.c.env, user)).cookie;
  quoteRoute = createDeliveryRoutes({
    deps: env.c.env.deps,
    limiter: { hit: () => undefined },
  }).quote;
});
afterAll(async () => {
  await env.close();
});

const api = () => env.c.env.delivery;
type Handler = (r: Request) => Promise<Response>;
const call = (
  handler: Handler,
  path: string,
  init: { body?: unknown; method?: string; match?: number; id?: string } = {},
) =>
  (handler as (r: Request, c?: never) => Promise<Response>)(
    adminRequest(`/api/v1/admin/delivery/${path}`, {
      cookie: admin,
      method: (init.method ?? (init.body === undefined ? 'GET' : 'POST')) as 'GET',
      ...(init.body !== undefined ? { body: init.body } : {}),
      ...(init.match !== undefined ? { headers: { 'if-match': `"${init.match}"` } } : {}),
    }),
    (init.id ? withId(init.id) : undefined) as never,
  );

async function create(handler: Handler, path: string, body: unknown) {
  const res = await call(handler, path, { body });
  if (res.status !== 201) throw new Error(`${path} ${res.status} ${await res.text()}`);
  return (await res.json()) as { id: string; version: number };
}

const zone = (city: string, district?: string, extra: object = {}) =>
  create(api().zoneCreate, 'zones', {
    translations: { az: { name: `${city} ${district ?? ''}`.trim() } },
    areas: [{ city, ...(district ? { district } : {}) }],
    ...extra,
  });
const method = (code: string, type = 'courier') =>
  create(api().methodCreate, 'methods', {
    code,
    type,
    translations: { az: { name: `${code} az` }, en: { name: `${code} en` } },
  });
const rate = (methodId: string, zoneId: string, priceMinor: number, freeOverMinor?: number) =>
  create(api().rateCreate, 'rates', {
    methodId,
    zoneId,
    priceMinor,
    ...(freeOverMinor === undefined ? {} : { freeOverMinor }),
  });

const quote = (body: unknown, cookie = '', query = '') =>
  quoteRoute(shopRequest(`/api/v1/delivery/quote${query}`, { method: 'POST', body, cookie }));

interface Quote {
  subtotal: { amountMinor: number };
  methods: {
    code: string;
    name: string;
    price: { amountMinor: number };
    pickupPoints: { name: string; address: string | null }[];
  }[];
}
const quoted = async (body: unknown, cookie = '', query = '') =>
  (await (await quote(body, cookie, query)).json()) as Quote;
const prices = (q: Quote) => q.methods.map((m) => [m.code, m.price.amountMinor]);

describe('delivery admin and quote', () => {
  it('quotes the most specific zone with free-over pricing from the server cart', async () => {
    const city = await zone('Gəncə');
    const district = await zone('Gəncə', 'Kəpəz');
    const courier = await method('express');
    await rate(courier.id, city.id, 700, 100);
    await rate(courier.id, district.id, 900);
    const pickup = await method('pickup-gence', 'pickup');
    await rate(pickup.id, city.id, 0);

    const address = { city: 'GƏNCƏ' };
    // A pickup method without an active point is not offered.
    expect(prices(await quoted({ address }))).toEqual([['express', 700]]);
    await create(api().pickupPointCreate, 'pickup-points', {
      methodId: pickup.id,
      translations: { az: { name: 'Merkez', address: 'Kuce 1', hours: '10-18' } },
    });
    const en = await quoted({ address }, '', '?locale=en');
    expect(en.methods.map((m) => m.name)).toEqual(['express en', 'pickup-gence en']);
    expect(en.methods[1]!.pickupPoints).toMatchObject([{ name: 'Merkez', address: 'Kuce 1' }]);
    expect(prices(await quoted({ address: { city: 'Gəncə', district: 'kəpəz' } }))).toEqual([
      ['express', 900],
    ]);

    const item = await makeItem(env);
    const cart = await added(env, { variantId: item.variantId, quantity: 1 });
    const free = await quoted({ address }, cart.cookie);
    expect(free.subtotal.amountMinor).toBe(item.priceMinor);
    expect(prices(free)[0]).toEqual(['express', 0]);
  });

  it('offers nothing outside zones or for an inactive district zone, and validates input', async () => {
    const city = await zone('Şəki');
    const off = await zone('Şəki', 'Bağlı', { status: 'inactive' });
    const m = await method('sheki');
    await rate(m.id, city.id, 100);
    await rate(m.id, off.id, 100);
    expect((await quoted({ address: { city: 'Atlantis' } })).methods).toEqual([]);
    expect((await quoted({ address: { city: 'Şəki', district: 'Bağlı' } })).methods).toEqual([]);
    for (const body of [
      { address: { city: 'x'.repeat(81) } },
      { address: { city: 'Şəki' }, phone: '+99450123' },
      { address: { city: 'Şəki' }, totalMinor: 1 },
    ]) {
      expect((await quote(body)).status, JSON.stringify(body)).toBe(422);
    }
    expect((await quote({ address: { city: 'Şəki' }, phone: '+994 50 123 45 67' })).status).toBe(
      200,
    );
  });

  it('limits quotes per IP with 429 and Retry-After (SEC-54)', async () => {
    const limited = createDeliveryRoutes({ deps: env.c.env.deps }).quote;
    let last = new Response();
    for (let i = 0; i < 31; i++) {
      const req = shopRequest('/api/v1/delivery/quote', {
        method: 'POST',
        body: { address: { city: 'Atlantis' } },
        headers: { 'x-forwarded-for': '203.0.113.9' },
      });
      last = await limited(req);
    }
    expect(last.status).toBe(429);
    expect(last.headers.get('retry-after')).toBeTruthy();
  });

  it('versions updates, rejects conflicts and audits every mutation', async () => {
    const z = await zone('Quba');
    const patch = (match: number, body: unknown) =>
      call(api().zonePatch, `zones/${z.id}`, { method: 'PATCH', body, match, id: z.id });
    const first = await patch(z.version, { areas: [{ city: 'Quba' }, { city: 'Qusar' }] });
    expect(first.status).toBe(200);
    expect(first.headers.get('etag')).toBe(`"${z.version + 1}"`);
    expect((await patch(z.version, { position: 3 })).status).toBe(412);

    const dup = await call(api().zoneCreate, 'zones', {
      body: { translations: { az: { name: 'Dup' } }, areas: [{ city: 'qusar' }] },
    });
    expect(dup.status).toBe(409);
    expect((await method('dup-code')).id).toBeTruthy();
    const dupCode = await call(api().methodCreate, 'methods', {
      body: { code: 'DUP-CODE', type: 'courier', translations: { az: { name: 'x' } } },
    });
    expect(dupCode.status).toBe(409);

    const courier = await method('audit-courier');
    const badRate = await call(api().rateCreate, 'rates', {
      body: { methodId: courier.id, zoneId: crypto.randomUUID(), priceMinor: 1 },
    });
    expect(badRate.status).toBe(422);
    const badPoint = await call(api().pickupPointCreate, 'pickup-points', {
      body: {
        methodId: courier.id,
        translations: { az: { name: 'n', address: 'a', hours: 'h' } },
      },
    });
    expect(badPoint.status).toBe(422);

    const r = await rate(courier.id, z.id, 250);
    const gone = await call(api().rateDelete, `rates/${r.id}`, {
      method: 'DELETE',
      match: r.version,
      id: r.id,
    });
    expect(gone.status).toBe(204);
    expect((await call(api().rateGet, `rates/${r.id}`, { id: r.id })).status).toBe(404);

    const actions = (await env.c.env.handle.db.select().from(auditLog)).map((a) => a.action);
    for (const action of [
      'delivery.zone.create',
      'delivery.zone.update',
      'delivery.method.create',
      'delivery.rate.create',
      'delivery.rate.delete',
    ]) {
      expect(actions).toContain(action);
    }
  });
});
