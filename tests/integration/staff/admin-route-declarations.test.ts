import { readdirSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PUBLIC_ADMIN_ROUTES, type RouteMeta } from '@/server/http';
import {
  adminRequest,
  createRole,
  createStaff,
  createStaffEnv,
  fullLogin,
  type StaffEnv,
} from '../../helpers/staff';

/**
 * SEC-43: every route file under src/app/api/v1/admin exports only handlers built by
 * `defineRoute`, whose declared route template matches the file path, and each is either on the
 * explicit public allowlist or declares a permission. A new admin route that forgets to declare
 * access fails here. The matrix below then calls every declared route as anonymous (401), as a
 * caller without the permission (403), and as a caller holding exactly that permission (neither).
 */
const ROOT = join(process.cwd(), 'src/app/api/v1/admin');
const METHODS = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE']);
const MUTATING = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

function routeFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true, recursive: true })
    .filter((e) => e.isFile() && e.name === 'route.ts')
    .map((e) => join(e.parentPath, e.name));
}

/** `staff/[id]/disable` -> `/api/v1/admin/staff/{id}/disable` */
function templateOf(file: string): string {
  const segments = relative(ROOT, file).split(sep).slice(0, -1);
  return `/api/v1/admin/${segments.map((s) => s.replace(/^\[(.+)\]$/, '{$1}')).join('/')}`;
}

/** Problems with one declared handler; empty means it is acceptable. */
export function accessProblems(
  method: string,
  template: string,
  meta: RouteMeta | undefined,
): string[] {
  if (!meta) return ['not built by defineRoute'];
  const problems: string[] = [];
  if (meta.route !== template)
    problems.push(`route template ${meta.route} does not match ${template}`);
  if (meta.auth === 'public') {
    if (!PUBLIC_ADMIN_ROUTES.has(template)) problems.push('public but not on the allowlist');
  } else {
    if (meta.permission === null) problems.push('no permission declared');
    if (meta.permission === 'authenticated' && !template.startsWith('/api/v1/admin/auth/')) {
      problems.push("'authenticated' is only allowed for /admin/auth/* endpoints");
    }
    if (MUTATING.has(method) && meta.permission?.endsWith('.read')) {
      problems.push('a mutation must not be guarded by a read permission');
    }
  }
  return problems;
}

interface Found {
  file: string;
  template: string;
  method: string;
  meta: RouteMeta | undefined;
}

async function collect(): Promise<Found[]> {
  const found: Found[] = [];
  for (const file of routeFiles(ROOT)) {
    const mod = (await import(file)) as Record<string, unknown>;
    for (const key of Object.keys(mod)) {
      expect(METHODS.has(key) || key === 'dynamic', `${file} exports ${key}`).toBe(true);
    }
    for (const [method, handler] of Object.entries(mod).filter(([name]) => METHODS.has(name))) {
      found.push({
        file,
        template: templateOf(file),
        method,
        meta: (handler as { meta?: RouteMeta }).meta,
      });
    }
  }
  return found;
}

describe('admin API route declarations (SEC-43)', () => {
  let found: Found[];
  beforeAll(async () => {
    found = await collect();
  });

  it('finds the whole admin surface', () => {
    expect(found.length).toBeGreaterThanOrEqual(28);
    expect(new Set(found.map((f) => f.file)).size).toBe(routeFiles(ROOT).length);
  });

  it('every handler declares its access correctly', () => {
    const bad = found.flatMap((f) =>
      accessProblems(f.method, f.template, f.meta).map((p) => `${f.method} ${f.template}: ${p}`),
    );
    expect(bad).toEqual([]);
  });

  it('every public route is on the allowlist and the allowlist has no stale entries', () => {
    const publicSeen = found.filter((f) => f.meta?.auth === 'public').map((f) => f.template);
    expect([...PUBLIC_ADMIN_ROUTES].sort()).toEqual([...new Set(publicSeen)].sort());
    expect([...PUBLIC_ADMIN_ROUTES].sort()).toEqual([
      '/api/v1/admin/auth/invite/accept',
      '/api/v1/admin/auth/login',
      '/api/v1/admin/auth/password-reset',
      '/api/v1/admin/auth/password-reset/confirm',
    ]);
  });

  it('the checker itself fails on missing or wrong declarations', () => {
    const meta = (over: Partial<RouteMeta>): RouteMeta => ({
      route: '/api/v1/admin/x',
      auth: 'staff',
      permission: 'staff.read',
      stepUp: false,
      ...over,
    });
    expect(accessProblems('GET', '/api/v1/admin/x', undefined)).toHaveLength(1);
    expect(accessProblems('GET', '/api/v1/admin/x', meta({ permission: null }))).toContain(
      'no permission declared',
    );
    expect(
      accessProblems('GET', '/api/v1/admin/x', meta({ auth: 'public', permission: null })),
    ).toContain('public but not on the allowlist');
    expect(
      accessProblems('GET', '/api/v1/admin/x', meta({ permission: 'authenticated' })),
    ).toHaveLength(1);
    expect(accessProblems('POST', '/api/v1/admin/x', meta({}))).toHaveLength(1);
    expect(accessProblems('GET', '/api/v1/admin/y', meta({}))).toHaveLength(1);
    expect(accessProblems('GET', '/api/v1/admin/x', meta({}))).toEqual([]);
  });

  describe('enforcement matrix', () => {
    let env: StaffEnv;
    let nobody: { id: string; email: string; password: string; cookie: string };
    const holders = new Map<string, { cookie: string }>();
    beforeAll(async () => {
      env = await createStaffEnv();
      await createRole(env, 'Matrix nobody', []);
      const user = await createStaff(env, { role: 'Matrix nobody' });
      nobody = { ...user, cookie: (await fullLogin(env, user)).cookie };
    });
    afterAll(async () => {
      await env.close();
    });

    /** Method for each handler of the test environment; a new route must be added here. */
    const HANDLERS: Record<
      string,
      [string, () => ((r: Request, c?: never) => Promise<Response>) & { meta: RouteMeta }]
    > = {};
    const registerAll = () => {
      const m: Record<string, string> = {
        permissions: 'GET',
        rolesList: 'GET',
        roleCreate: 'POST',
        roleGet: 'GET',
        rolePatch: 'PATCH',
        roleDelete: 'DELETE',
        staffList: 'GET',
        staffGet: 'GET',
        staffPatch: 'PATCH',
        invite: 'POST',
        inviteResend: 'POST',
        inviteRevoke: 'POST',
        disable: 'POST',
        enable: 'POST',
        unlock: 'POST',
        reset2fa: 'POST',
        sessionsRevoke: 'POST',
        audit: 'GET',
      };
      expect(Object.keys(env.admin).sort()).toEqual(Object.keys(m).sort());
      for (const [name, method] of Object.entries(m)) {
        HANDLERS[name] = [method, () => (env.admin as never)[name]];
      }
      const catalog: Record<string, string> = {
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
      expect(Object.keys(env.catalog).sort()).toEqual(Object.keys(catalog).sort());
      for (const [name, method] of Object.entries(catalog)) {
        HANDLERS[`catalog.${name}`] = [method, () => (env.catalog as never)[name]];
      }
      const attributes: Record<string, string> = {
        attributesList: 'GET',
        attributeCreate: 'POST',
        attributeGet: 'GET',
        attributePatch: 'PATCH',
        attributeDelete: 'DELETE',
        optionCreate: 'POST',
        optionPatch: 'PATCH',
        optionDelete: 'DELETE',
        optionsOrder: 'PUT',
      };
      expect(Object.keys(env.attributes).sort()).toEqual(Object.keys(attributes).sort());
      for (const [name, method] of Object.entries(attributes)) {
        HANDLERS[`attributes.${name}`] = [method, () => (env.attributes as never)[name]];
      }
      const products: Record<string, string> = {
        productsList: 'GET',
        productCreate: 'POST',
        productGet: 'GET',
        productPatch: 'PATCH',
        productDelete: 'DELETE',
        productPublish: 'POST',
        productUnpublish: 'POST',
        productArchive: 'POST',
        variantCreate: 'POST',
        variantPatch: 'PATCH',
        variantDelete: 'DELETE',
      };
      expect(Object.keys(env.products).sort()).toEqual(Object.keys(products).sort());
      for (const [name, method] of Object.entries(products)) {
        HANDLERS[`products.${name}`] = [method, () => (env.products as never)[name]];
      }
      const inventory: Record<string, string> = {
        inventoryList: 'GET',
        inventoryAdjust: 'POST',
        inventoryMovements: 'GET',
      };
      expect(Object.keys(env.inventory).sort()).toEqual(Object.keys(inventory).sort());
      for (const [name, method] of Object.entries(inventory)) {
        HANDLERS[`inventory.${name}`] = [method, () => (env.inventory as never)[name]];
      }
      const packaging: Record<string, string> = {
        packagingList: 'GET',
        packagingCreate: 'POST',
        packagingGet: 'GET',
        packagingPatch: 'PATCH',
        packagingDelete: 'DELETE',
      };
      expect(Object.keys(env.packaging).sort()).toEqual(Object.keys(packaging).sort());
      for (const [name, method] of Object.entries(packaging)) {
        HANDLERS[`packaging.${name}`] = [method, () => (env.packaging as never)[name]];
      }
      const giftBoxes: Record<string, string> = {
        giftBoxesList: 'GET',
        giftBoxCreate: 'POST',
        giftBoxGet: 'GET',
        giftBoxPatch: 'PATCH',
        giftBoxDelete: 'DELETE',
        giftBoxPublish: 'POST',
        giftBoxUnpublish: 'POST',
        giftBoxArchive: 'POST',
      };
      expect(Object.keys(env.giftBoxes).sort()).toEqual(Object.keys(giftBoxes).sort());
      for (const [name, method] of Object.entries(giftBoxes)) {
        HANDLERS[`giftBoxes.${name}`] = [method, () => (env.giftBoxes as never)[name]];
      }
      const discovery: Record<string, string> = {
        flowsList: 'GET',
        flowCreate: 'POST',
        flowGet: 'GET',
        flowPatch: 'PATCH',
        flowDelete: 'DELETE',
        flowActivate: 'POST',
        stepCreate: 'POST',
        stepReplace: 'PUT',
        stepDelete: 'DELETE',
        stepsOrder: 'PUT',
      };
      expect(Object.keys(env.discovery).sort()).toEqual(Object.keys(discovery).sort());
      for (const [name, method] of Object.entries(discovery)) {
        HANDLERS[`discovery.${name}`] = [method, () => (env.discovery as never)[name]];
      }
      const delivery: Record<string, string> = {
        zoneList: 'GET',
        zoneCreate: 'POST',
        zoneGet: 'GET',
        zonePatch: 'PATCH',
        zoneDelete: 'DELETE',
        methodList: 'GET',
        methodCreate: 'POST',
        methodGet: 'GET',
        methodPatch: 'PATCH',
        methodDelete: 'DELETE',
        rateList: 'GET',
        rateCreate: 'POST',
        rateGet: 'GET',
        ratePatch: 'PATCH',
        rateDelete: 'DELETE',
        pickupPointList: 'GET',
        pickupPointCreate: 'POST',
        pickupPointGet: 'GET',
        pickupPointPatch: 'PATCH',
        pickupPointDelete: 'DELETE',
      };
      expect(Object.keys(env.delivery).sort()).toEqual(Object.keys(delivery).sort());
      for (const [name, method] of Object.entries(delivery)) {
        HANDLERS[`delivery.${name}`] = [method, () => (env.delivery as never)[name]];
      }
      const orders: Record<string, string> = {
        list: 'GET',
        get: 'GET',
        transition: 'POST',
        cancel: 'POST',
        note: 'POST',
        reinstate: 'POST',
        reviewResolve: 'POST',
        shipmentTransition: 'POST',
        shipmentUpdate: 'PATCH',
      };
      expect(Object.keys(env.orders).sort()).toEqual(Object.keys(orders).sort());
      for (const [name, method] of Object.entries(orders)) {
        HANDLERS[`orders.${name}`] = [method, () => (env.orders as never)[name]];
      }
      const customers: Record<string, string> = {
        list: 'GET',
        get: 'GET',
        disable: 'POST',
        analyticsErasure: 'POST',
        export: 'GET',
      };
      expect(Object.keys(env.customers).sort()).toEqual(Object.keys(customers).sort());
      for (const [name, method] of Object.entries(customers)) {
        HANDLERS[`customers.${name}`] = [method, () => (env.customers as never)[name]];
      }
      const promotions: Record<string, string> = {
        list: 'GET',
        create: 'POST',
        get: 'GET',
        update: 'PATCH',
        schedule: 'POST',
        targets: 'PUT',
        couponCreate: 'POST',
        couponDisable: 'POST',
        usage: 'GET',
      };
      expect(Object.keys(env.promotions).sort()).toEqual(Object.keys(promotions).sort());
      for (const [name, method] of Object.entries(promotions)) {
        HANDLERS[`promotions.${name}`] = [method, () => (env.promotions as never)[name]];
      }
      const content: Record<string, string> = {
        pagesList: 'GET',
        pageCreate: 'POST',
        pageGet: 'GET',
        pagePatch: 'PATCH',
        pageDelete: 'DELETE',
        pagePublish: 'POST',
        pageUnpublish: 'POST',
        blocksList: 'GET',
        blockCreate: 'POST',
        blockGet: 'GET',
        blockPatch: 'PATCH',
        blockDelete: 'DELETE',
        blocksReorder: 'PUT',
        blocksPreview: 'GET',
        navigationGet: 'GET',
        navigationPut: 'PUT',
        settingsGet: 'GET',
        settingsPatch: 'PATCH',
      };
      expect(Object.keys(env.content).sort()).toEqual(Object.keys(content).sort());
      for (const [name, method] of Object.entries(content)) {
        HANDLERS[`content.${name}`] = [method, () => (env.content as never)[name]];
      }
      const payments: Record<string, string> = {
        list: 'GET',
        orderPayments: 'GET',
        reconcile: 'POST',
        refund: 'POST',
        reask: 'POST',
        resolve: 'POST',
      };
      expect(Object.keys(env.payments).sort()).toEqual(Object.keys(payments).sort());
      for (const [name, method] of Object.entries(payments)) {
        HANDLERS[`payments.${name}`] = [method, () => (env.payments as never)[name]];
      }
      const media: Record<string, string> = {
        mediaUpload: 'POST',
        mediaGet: 'GET',
        mediaPatch: 'PATCH',
        mediaDelete: 'DELETE',
      };
      expect(Object.keys(env.media).sort()).toEqual(Object.keys(media).sort());
      for (const [name, method] of Object.entries(media)) {
        HANDLERS[`media.${name}`] = [method, () => (env.media as never)[name]];
      }
    };

    it('covers every staff-protected route of the route files', async () => {
      registerAll();
      const fromFiles = found
        .filter((f) => f.meta?.auth === 'staff' && f.meta.permission !== 'authenticated')
        .map((f) => `${f.method} ${f.template}`)
        .sort();
      const fromEnv = Object.values(HANDLERS)
        .map(([method, get]) => `${method} ${get().meta.route}`)
        .sort();
      expect(fromEnv).toEqual(fromFiles);
    });

    const call = (
      method: string,
      template: string,
      handler: (r: Request, c?: never) => Promise<Response>,
      cookie: string,
    ) => {
      const id = crypto.randomUUID();
      const optionId = crypto.randomUUID();
      const variantId = crypto.randomUUID();
      const path = template
        .replace('{id}', id)
        .replace('{itemId}', id)
        .replace('{couponId}', optionId)
        .replace('{variantId}', variantId)
        .replace('{optionId}', optionId)
        .replace('{stepId}', optionId);
      const init = { method: method as 'GET', cookie, ...(method === 'GET' ? {} : { body: {} }) };
      return handler(adminRequest(path, init), {
        params: Promise.resolve({
          id,
          itemId: id,
          couponId: optionId,
          optionId,
          variantId,
          stepId: optionId,
        }),
      } as never);
    };

    it('anonymous callers get 401, callers without the permission get 403, holders pass the guard', async () => {
      registerAll();
      for (const [name, [method, get]] of Object.entries(HANDLERS)) {
        const handler = get();
        const { route, permission } = handler.meta;
        expect(permission, name).not.toBeNull();
        expect((await call(method, route, handler, '')).status, `${name} anonymous`).toBe(401);
        expect(
          (await call(method, route, handler, nobody.cookie)).status,
          `${name} without permission`,
        ).toBe(403);

        const code = permission as string;
        let holder = holders.get(code);
        if (!holder) {
          await createRole(env, `Only ${code}`, [code]);
          const u = await createStaff(env, { role: `Only ${code}` });
          holder = { cookie: (await fullLogin(env, u)).cookie };
          holders.set(code, holder);
        }
        const status = (await call(method, route, handler, holder.cookie)).status;
        expect([401, 403], `${name} with exactly ${code} -> ${status}`).not.toContain(status);
      }
    });
  });
});
