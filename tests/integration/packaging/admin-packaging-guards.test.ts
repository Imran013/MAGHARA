import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { inventoryItems } from '@/db/schema';
import {
  adminRequest,
  problemOf,
  signedIn,
  withId,
  createStaffEnv,
  type StaffEnv,
} from '../../helpers/staff';

const BASE = '/api/v1/admin/packaging';
type Handler = (request: Request, ctx?: never) => Promise<Response>;

let env: StaffEnv;
let writer: { cookie: string };
let reader: { cookie: string };
let stocker: { cookie: string };
let n = 0;

beforeAll(async () => {
  env = await createStaffEnv();
  writer = await signedIn(env, 'Guard Writer', ['catalog.read', 'catalog.write']);
  reader = await signedIn(env, 'Guard Reader', ['catalog.read']);
  stocker = await signedIn(env, 'Guard Stocker', ['inventory.read', 'inventory.adjust']);
});
afterAll(async () => {
  await env.close();
});

const body = (extra: Record<string, unknown> = {}) => ({
  sku: `GRD-${Date.now().toString(36)}-${++n}`,
  capacitySlots: 4,
  priceMinor: 100,
  translations: { az: { name: 'Qutu' } },
  ...extra,
});
async function make(extra: Record<string, unknown> = {}) {
  const res = await env.packaging.packagingCreate(
    adminRequest(BASE, { cookie: writer.cookie, body: body(extra) }),
  );
  expect(res.status).toBe(201);
  return (await res.json()) as {
    id: string;
    sku: string;
    version: number;
    stock: { itemId: string };
  };
}

const ID = '019ab1b0-0000-7000-8000-000000000000';
const routes = (): [string, Handler, 'GET' | 'POST' | 'PATCH' | 'DELETE', boolean, boolean][] => [
  // name, handler, method, needsId, write
  ['list', env.packaging.packagingList as Handler, 'GET', false, false],
  ['create', env.packaging.packagingCreate as Handler, 'POST', false, true],
  ['get', env.packaging.packagingGet as Handler, 'GET', true, false],
  ['patch', env.packaging.packagingPatch as Handler, 'PATCH', true, true],
  ['delete', env.packaging.packagingDelete as Handler, 'DELETE', true, true],
];

function call(
  h: Handler,
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
  needsId: boolean,
  o: { cookie?: string; headers?: Record<string, string>; id?: string } = {},
) {
  const id = o.id ?? ID;
  const req = adminRequest(`${BASE}${needsId ? `/${id}` : ''}`, {
    method,
    ...(o.cookie ? { cookie: o.cookie } : {}),
    headers: { 'if-match': '"1"', ...o.headers },
    ...(method === 'POST'
      ? { body: body() }
      : method === 'PATCH'
        ? { body: { priceMinor: 1 } }
        : {}),
  });
  return needsId ? h(req, withId(id) as never) : h(req);
}

describe('packaging route guards', () => {
  it('every route is 401 anonymous, 403 without catalog.read/write', async () => {
    for (const [name, h, m, needsId, write] of routes()) {
      expect((await call(h, m, needsId)).status, `${name} anon`).toBe(401);
      if (write)
        expect((await call(h, m, needsId, { cookie: reader.cookie })).status, `${name} ro`).toBe(
          403,
        );
      expect((await call(h, m, needsId, { cookie: stocker.cookie })).status, `${name} other`).toBe(
        403,
      );
    }
  });

  it('unsafe methods reject a foreign or missing origin (csrf) before any change', async () => {
    const p = await make();
    for (const [name, h, m, needsId, write] of routes()) {
      if (!write) continue;
      for (const headers of [
        { origin: 'https://evil.example' },
        { origin: '' },
        { 'sec-fetch-site': 'cross-site' },
      ]) {
        const res = await call(h, m, needsId, { cookie: writer.cookie, headers, id: p.id });
        expect(res.status, `${name} ${JSON.stringify(headers)}`).toBe(403);
        expect((await problemOf(res)).type).toMatch(/csrf/);
      }
    }
  });

  it('non-uuid and oversized ids are 422/404, never 500', async () => {
    for (const id of ['abc', 'x'.repeat(5000), '0', '%00', ID]) {
      for (const [name, h, m, needsId] of routes()) {
        if (!needsId) continue;
        const res = await call(h, m, needsId, {
          cookie: writer.cookie,
          id: encodeURIComponent(id),
        });
        expect([404, 412, 422], `${name} ${id.slice(0, 10)}`).toContain(res.status);
      }
    }
  });

  it('sku: trimmed, case-insensitive unique; inner whitespace and bad chars rejected', async () => {
    const a = await make({ sku: '  Pad-Case-1  ' });
    expect(a.sku).toBe('Pad-Case-1');
    for (const bad of ['has space', 'a', 'x'.repeat(41), 'ünicode', 'a/b', '']) {
      const res = await env.packaging.packagingCreate(
        adminRequest(BASE, { cookie: writer.cookie, body: body({ sku: bad }) }),
      );
      expect(res.status, bad).toBe(422);
    }
    const dup = await env.packaging.packagingCreate(
      adminRequest(BASE, { cookie: writer.cookie, body: body({ sku: ' PAD-case-1' }) }),
    );
    expect(dup.status).toBe(409);
  });

  it('PATCH and DELETE without If-Match are rejected and change nothing', async () => {
    const p = await make();
    for (const [m, h] of [
      ['PATCH', env.packaging.packagingPatch],
      ['DELETE', env.packaging.packagingDelete],
    ] as const) {
      const req = adminRequest(`${BASE}/${p.id}`, {
        method: m,
        cookie: writer.cookie,
        ...(m === 'PATCH' ? { body: { priceMinor: 5 } } : {}),
      });
      const res = await (h as Handler)(req, withId(p.id) as never);
      expect(res.status).toBe(422);
    }
    const got = await env.packaging.packagingGet(
      adminRequest(`${BASE}/${p.id}`, { method: 'GET', cookie: writer.cookie }),
      withId(p.id) as never,
    );
    expect(((await got.json()) as { version: number }).version).toBe(p.version);
  });

  it('inventory q treats % and _ literally; adjusting below reserved is refused', async () => {
    const a = await make({ sku: 'LIKE-AB1' });
    await make({ sku: 'LIKE-A_1' });
    const list = async (q: string) =>
      (
        (await (
          await env.inventory.inventoryList(
            adminRequest(`/api/v1/admin/inventory?q=${encodeURIComponent(q)}`, {
              method: 'GET',
              cookie: stocker.cookie,
            }),
          )
        ).json()) as { items: { sku: string }[] }
      ).items.map((i) => i.sku);
    expect(await list('%')).toEqual([]);
    expect(await list('LIKE-A_1')).toEqual(['LIKE-A_1']);
    expect(await list('A_1')).toEqual(['LIKE-A_1']);

    await env.handle.db
      .update(inventoryItems)
      .set({ onHand: 5, reserved: 4 })
      .where(eq(inventoryItems.id, a.stock.itemId));
    const res = await (env.inventory.inventoryAdjust as Handler)(
      adminRequest(`/api/v1/admin/inventory/${a.stock.itemId}/adjustments`, {
        cookie: stocker.cookie,
        body: { delta: -2, reason: 'Below reserved' },
        headers: { 'idempotency-key': crypto.randomUUID() },
      }),
      { params: Promise.resolve({ itemId: a.stock.itemId }) } as never,
    );
    expect(res.status).toBeGreaterThanOrEqual(400);
    expect(res.status).toBeLessThan(500);
  });
});
