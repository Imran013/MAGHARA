import { desc, eq } from 'drizzle-orm';
import { auditLog } from '@/db/schema';
import { createAdminCatalogAttributeRoutes } from '@/server/admin-api';
import {
  adminRequest,
  createStaffEnv,
  problemOf,
  signedIn,
  type Problem,
  type StaffEnv,
} from '../../helpers/staff';

export const ATTRS = '/api/v1/admin/attributes';

type User = Awaited<ReturnType<typeof signedIn>>;
type Handler = (request: Request, ctx?: never) => Promise<Response>;

export interface AttrEnv {
  env: StaffEnv;
  routes: ReturnType<typeof createAdminCatalogAttributeRoutes>;
  /** catalog.read + catalog.write. */
  writer: User;
  /** catalog.read only. */
  reader: User;
}

export async function createAttrEnv(): Promise<AttrEnv> {
  const env = await createStaffEnv();
  const routes = createAdminCatalogAttributeRoutes({ deps: env.deps });
  const writer = await signedIn(env, 'Attr Writer', ['catalog.read', 'catalog.write']);
  const reader = await signedIn(env, 'Attr Reader', ['catalog.read']);
  return { env, routes, writer, reader };
}

export interface OptionJson {
  id: string;
  code: string;
  position: number;
  translations: { az: { label: string } | null; en: { label: string } | null };
}
export interface AttrJson {
  id: string;
  code: string;
  type: string;
  unit: string | null;
  isFilterable: boolean;
  isDiscovery: boolean;
  isVariantAxis: boolean;
  translations: { az: { name: string } | null; en: { name: string } | null };
  options: OptionJson[];
  version: number;
}

interface CallOptions {
  cookie: string;
  body?: unknown;
  ifMatch?: number | null;
  params?: { id: string; optionId?: string };
}

/** Calls a handler with route params; `PUT` keeps its method. */
export function call(
  handler: Handler,
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
  path: string,
  o: CallOptions,
): Promise<Response> {
  const headers: Record<string, string> =
    o.ifMatch === undefined || o.ifMatch === null ? {} : { 'if-match': `"${String(o.ifMatch)}"` };
  const sent = method === 'PUT' ? 'POST' : method;
  const base = adminRequest(path, {
    method: sent,
    cookie: o.cookie,
    headers,
    ...(method === 'GET' || o.body === undefined ? {} : { body: o.body }),
    ...(method === 'DELETE' && o.body === undefined ? { body: {} } : {}),
  });
  const request =
    method === 'PUT'
      ? new Request(base.url, {
          method: 'PUT',
          headers: base.headers,
          body: JSON.stringify(o.body),
        })
      : base;
  return o.params
    ? handler(request, { params: Promise.resolve(o.params) } as never)
    : handler(request);
}

let counter = 0;
export const uniqCode = (prefix: string) => `${prefix}${++counter}`;

export async function makeAttribute(
  a: AttrEnv,
  body: Record<string, unknown> = {},
  user: User = a.writer,
): Promise<AttrJson> {
  const code = uniqCode('attr_');
  const res = await call(a.routes.attributeCreate, 'POST', ATTRS, {
    cookie: user.cookie,
    body: { code, type: 'single_select', translations: { az: { name: `Ad ${code}` } }, ...body },
  });
  if (res.status !== 201) {
    throw new Error(`attribute create failed: ${res.status} ${JSON.stringify(await res.json())}`);
  }
  return (await res.json()) as AttrJson;
}

export const getAttr = async (a: AttrEnv, id: string): Promise<AttrJson> =>
  (await (
    await call(a.routes.attributeGet, 'GET', `${ATTRS}/${id}`, {
      cookie: a.reader.cookie,
      params: { id },
    })
  ).json()) as AttrJson;

export async function makeOption(
  a: AttrEnv,
  attr: { id: string; version: number },
  code = uniqCode('opt-'),
): Promise<AttrJson> {
  const res = await call(a.routes.optionCreate, 'POST', `${ATTRS}/${attr.id}/options`, {
    cookie: a.writer.cookie,
    ifMatch: attr.version,
    params: { id: attr.id },
    body: { code, translations: { az: { label: `Etiket ${code}` } } },
  });
  if (res.status !== 201) {
    throw new Error(`option create failed: ${res.status} ${JSON.stringify(await res.json())}`);
  }
  return (await res.json()) as AttrJson;
}

export async function auditRows(a: AttrEnv, action: string, entityId?: string) {
  const rows = await a.env.handle.db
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
