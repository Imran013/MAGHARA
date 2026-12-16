import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { auditLog, carts, deliveryMethods, deliveryZones } from '@/db/schema';
import { createDeliveryRoutes } from '@/server/delivery';
import { adminRequest } from '../../helpers/staff';
import { createCartEnv, shopRequest, type CartEnv } from '../cart/helpers';

let env: CartEnv;
beforeAll(async () => {
  env = await createCartEnv();
});
afterAll(async () => {
  await env.close();
});

type Handler = (r: Request, c: never) => Promise<Response>;

const storefront = (): [string, string, Handler][] => [
  ['POST', 'cart/lines', env.routes.lineCreate as Handler],
  ['PATCH', 'cart/lines/x', env.routes.linePatch as Handler],
  ['DELETE', 'cart/lines/x', env.routes.lineDelete as Handler],
  ['POST', 'delivery/quote', createDeliveryRoutes({ deps: env.c.env.deps }).quote as Handler],
];
const admin = (): [string, string, Handler][] =>
  Object.entries(env.c.env.delivery).flatMap(([name, handler]) => {
    const verb = /(Create|Patch|Delete)$/.exec(name)?.[1];
    if (!verb) return [];
    const method = verb === 'Create' ? 'POST' : verb.toUpperCase();
    return [[method, `admin/delivery/${name}`, handler as Handler]];
  });

const CASES: Record<string, string>[] = [
  { origin: '' },
  { origin: 'https://evil.example' },
  { origin: 'null' },
  { 'content-type': 'text/plain' },
  { 'content-type': 'application/x-www-form-urlencoded' },
  { 'content-type': 'multipart/form-data; boundary=x' },
  { 'sec-fetch-site': 'cross-site' },
];

describe('CSRF on every M5 mutation route (SEC-09, VC-M5-08)', () => {
  it('rejects the VC-M0-07 cases without writing anything', async () => {
    const counts = async () => {
      const db = env.c.env.handle.db;
      const tables = [carts, deliveryZones, deliveryMethods, auditLog];
      return Promise.all(tables.map(async (t) => (await db.select().from(t)).length));
    };
    const before = await counts();
    const routes = [...storefront(), ...admin()];
    expect(routes).toHaveLength(16);
    for (const [method, path, handler] of routes) {
      for (const headers of CASES) {
        const url = `/api/v1/${path}`;
        const init = { method: method as 'POST', body: {}, headers };
        // Admin routes answer only on the admin origin (ADR-016).
        const req = path.startsWith('admin/') ? adminRequest(url, init) : shopRequest(url, init);
        if (headers.origin === '') req.headers.delete('origin');
        const res = await handler(req, undefined as never);
        expect(res.status, `${method} ${path} ${JSON.stringify(headers)}`).toBe(403);
        expect(((await res.json()) as { type: string }).type).toMatch(/csrf-rejected$/);
      }
    }
    expect(await counts()).toEqual(before);
  });
});
