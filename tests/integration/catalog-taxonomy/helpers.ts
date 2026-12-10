import { desc, eq } from 'drizzle-orm';
import { auditLog } from '@/db/schema';
import { createAdminCatalogTaxonomyRoutes } from '@/server/admin-api';
import {
  adminRequest,
  createStaffEnv,
  problemOf,
  signedIn,
  withId,
  type Problem,
  type StaffEnv,
} from '../../helpers/staff';

export const CATS = '/api/v1/admin/categories';
export const BRANDS = '/api/v1/admin/brands';

type User = Awaited<ReturnType<typeof signedIn>>;
type Method = 'GET' | 'POST' | 'PATCH' | 'DELETE';
type Handler = (request: Request, ctx?: never) => Promise<Response>;

export interface CatalogEnv {
  env: StaffEnv;
  routes: ReturnType<typeof createAdminCatalogTaxonomyRoutes>;
  /** catalog.read + catalog.write only. */
  writer: User;
  /** catalog.read + write + publish. */
  publisher: User;
  /** catalog.read only. */
  reader: User;
}

export async function createCatalogEnv(): Promise<CatalogEnv> {
  const env = await createStaffEnv();
  const routes = createAdminCatalogTaxonomyRoutes({ deps: env.deps });
  const writer = await signedIn(env, 'Catalog Writer', ['catalog.read', 'catalog.write']);
  const publisher = await signedIn(env, 'Catalog Publisher', [
    'catalog.read',
    'catalog.write',
    'catalog.publish',
  ]);
  const reader = await signedIn(env, 'Catalog Reader', ['catalog.read']);
  return { env, routes, writer, publisher, reader };
}

interface CallOptions {
  cookie: string;
  body?: unknown;
  ifMatch?: number | string;
  query?: string;
}

/** Calls a handler; `PUT` is sent as a POST-shaped request with the method overridden. */
export function call(
  handler: Handler,
  method: Method | 'PUT',
  path: string,
  options: CallOptions,
  id?: string,
): Promise<Response> {
  const headers: Record<string, string> =
    options.ifMatch === undefined ? {} : { 'if-match': `"${String(options.ifMatch)}"` };
  const sent = method === 'PUT' ? 'POST' : method;
  const base = adminRequest(`${path}${options.query ?? ''}`, {
    method: sent,
    cookie: options.cookie,
    headers,
    ...(method === 'GET' || options.body === undefined ? {} : { body: options.body }),
    ...(method === 'DELETE' && options.body === undefined ? { body: {} } : {}),
  });
  const request =
    method === 'PUT'
      ? new Request(base.url, {
          method: 'PUT',
          headers: base.headers,
          body: JSON.stringify(options.body),
        })
      : base;
  return id === undefined ? handler(request) : handler(request, withId(id) as never);
}

export interface CategoryJson {
  id: string;
  parentId: string | null;
  position: number;
  status: string;
  ageRestricted: boolean;
  restrictedSalesEnabled: boolean;
  effective: { isRestricted: boolean; salesEnabled: boolean };
  productCount: number;
  translations: {
    az: { name: string; slug: string } | null;
    en: { name: string; slug: string } | null;
  };
  version: number;
}

let counter = 0;
export const uniq = (prefix: string) => `${prefix}${++counter}`;

/** Creates a category through the API and returns its JSON (fails the test on non-201). */
export async function makeCategory(
  c: CatalogEnv,
  body: Record<string, unknown> = {},
  user: User = c.publisher,
): Promise<CategoryJson> {
  const name = uniq('Kateqoriya ');
  const res = await call(c.routes.categoryCreate, 'POST', CATS, {
    cookie: user.cookie,
    body: { translations: { az: { name } }, ...body },
  });
  if (res.status !== 201) {
    throw new Error(`category create failed: ${res.status} ${JSON.stringify(await res.json())}`);
  }
  return (await res.json()) as CategoryJson;
}

export const getCategory = async (c: CatalogEnv, id: string): Promise<CategoryJson> =>
  (await (
    await call(c.routes.categoryGet, 'GET', `${CATS}/${id}`, { cookie: c.writer.cookie }, id)
  ).json()) as CategoryJson;

export const patchCategory = (
  c: CatalogEnv,
  user: User,
  cat: { id: string; version: number },
  body: unknown,
  ifMatch: number | null = cat.version,
) =>
  call(
    c.routes.categoryPatch,
    'PATCH',
    `${CATS}/${cat.id}`,
    { cookie: user.cookie, body, ...(ifMatch === null ? {} : { ifMatch }) },
    cat.id,
  );

export async function auditRows(c: CatalogEnv, action: string, entityId?: string) {
  const rows = await c.env.handle.db
    .select()
    .from(auditLog)
    .where(eq(auditLog.action, action))
    .orderBy(desc(auditLog.at));
  return entityId === undefined ? rows : rows.filter((r) => r.entityId === entityId);
}

export async function expectProblem(
  res: Response,
  status: number,
  type?: string,
): Promise<Problem> {
  const p = await problemOf(res);
  if (res.status !== status || (type !== undefined && !p.type.endsWith(`/${type}`))) {
    throw new Error(`expected ${status} ${type ?? ''}, got ${res.status} ${JSON.stringify(p)}`);
  }
  return p;
}
