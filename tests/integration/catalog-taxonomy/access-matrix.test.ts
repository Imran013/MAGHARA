import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { RouteMeta } from '@/server/http';
import { createRole, createStaff, fullLogin } from '../../helpers/staff';
import { call, createCatalogEnv, type CatalogEnv } from './helpers';

/**
 * SEC-43 enforcement matrix for the catalog taxonomy routes: anonymous 401, a staff member without
 * the declared permission 403, a holder of exactly that permission passes the guard. (The generic
 * route-file scan in tests/integration/staff already checks every file's declaration.)
 */
let c: CatalogEnv;
let nobody: string;
const holders = new Map<string, string>();

beforeAll(async () => {
  c = await createCatalogEnv();
  await createRole(c.env, 'Catalog nobody', []);
  const user = await createStaff(c.env, { role: 'Catalog nobody' });
  nobody = (await fullLogin(c.env, user)).cookie;
});
afterAll(async () => {
  await c.env.close();
});

const METHOD: Record<string, 'GET' | 'POST' | 'PATCH' | 'DELETE' | 'PUT'> = {
  categoriesList: 'GET',
  categoryCreate: 'POST',
  categoryGet: 'GET',
  categoryPatch: 'PATCH',
  categoryDelete: 'DELETE',
  categoriesOrder: 'PUT',
  brandsList: 'GET',
  brandCreate: 'POST',
  brandGet: 'GET',
  brandPatch: 'PATCH',
  brandDelete: 'DELETE',
};

type Handler = ((r: Request, ctx?: never) => Promise<Response>) & { meta: RouteMeta };

describe('catalog taxonomy route access (SEC-43)', () => {
  it('covers every handler of the factory', () => {
    expect(Object.keys(c.routes).sort()).toEqual(Object.keys(METHOD).sort());
  });

  it('401 anonymous, 403 without the permission, guard passed with exactly that permission', async () => {
    for (const [name, method] of Object.entries(METHOD)) {
      const handler = (c.routes as unknown as Record<string, Handler>)[name] as Handler;
      const { route, permission } = handler.meta;
      expect(permission, name).toMatch(/^catalog\.(read|write)$/);
      if (method !== 'GET') expect(permission, name).not.toMatch(/\.read$/);
      const id = crypto.randomUUID();
      const path = route.replace('{id}', id);
      const run = (cookie: string) =>
        call(
          handler as never,
          method,
          path,
          { cookie, body: {} },
          route.includes('{id}') ? id : undefined,
        );

      expect((await run('')).status, `${name} anonymous`).toBe(401);
      expect((await run(nobody)).status, `${name} without permission`).toBe(403);

      const code = permission as string;
      let cookie = holders.get(code);
      if (!cookie) {
        await createRole(c.env, `Only ${code}`, [code]);
        const user = await createStaff(c.env, { role: `Only ${code}` });
        cookie = (await fullLogin(c.env, user)).cookie;
        holders.set(code, cookie);
      }
      const status = (await run(cookie)).status;
      expect([401, 403], `${name} with exactly ${code} -> ${status}`).not.toContain(status);
    }
  });
});
