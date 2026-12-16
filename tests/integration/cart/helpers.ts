import { eq } from 'drizzle-orm';
import { productVariants } from '@/db/schema';
import { createCartRoutes } from '@/server/cart';
import { ORIGIN } from '../../helpers/http';
import { createCustomerEnv, type CustomerEnv } from '../../helpers/customer';
import { adminRequest, freshIp, withId } from '../../helpers/staff';
import {
  adjustStock,
  createCatalogEnv,
  lifecycle,
  makeCategory,
  makePublishable,
  seedMedia,
  uniq,
  type CatalogEnv,
} from '../catalog-products/helpers';

export interface CartEnv {
  c: CatalogEnv;
  customers: CustomerEnv;
  routes: ReturnType<typeof createCartRoutes>;
  close(): Promise<void>;
}

export async function createCartEnv(): Promise<CartEnv> {
  const c = await createCatalogEnv();
  const customers = await createCustomerEnv(undefined, c.env.handle);
  const routes = createCartRoutes({ deps: c.env.deps });
  return { c, customers, routes, close: () => c.env.close() };
}

export function shopRequest(
  path: string,
  init: { method?: string; body?: unknown; cookie?: string; headers?: Record<string, string> } = {},
): Request {
  const method = init.method ?? 'GET';
  return new Request(`${ORIGIN}${path}`, {
    method,
    headers: {
      host: new URL(ORIGIN).host,
      'x-forwarded-for': freshIp(),
      ...(method !== 'GET'
        ? { origin: ORIGIN, 'sec-fetch-site': 'same-origin', 'content-type': 'application/json' }
        : {}),
      ...(init.cookie ? { cookie: init.cookie } : {}),
      ...init.headers,
    },
    ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
  });
}

export interface CartBody {
  lines: {
    id: string;
    type: string;
    quantity: number;
    giftMessage: string | null;
    name: string | null;
    unitPrice: { amountMinor: number } | null;
    lineTotal: { amountMinor: number } | null;
    issues: { code: string; available?: number }[];
  }[];
  subtotal: { amountMinor: number };
  hasIssues: boolean;
}

const cookieOf = (res: Response) => res.headers.get('set-cookie')?.split(';', 1)[0] ?? '';
const lineParams = (lineId: string) => ({ params: Promise.resolve({ lineId }) }) as never;

export const addLine = async (env: CartEnv, body: unknown, cookie = '') => {
  const res = await env.routes.lineCreate(
    shopRequest('/api/v1/cart/lines', { method: 'POST', body, cookie }),
  );
  return { res, cookie: cookieOf(res) || cookie };
};

export async function added(env: CartEnv, body: unknown, cookie = '') {
  const out = await addLine(env, body, cookie);
  if (out.res.status !== 201) throw new Error(`add ${out.res.status} ${await out.res.text()}`);
  return { cart: (await out.res.json()) as CartBody, cookie: out.cookie };
}

export async function readCart(env: CartEnv, cookie = ''): Promise<CartBody> {
  const res = await env.routes.cartGet(shopRequest('/api/v1/cart', { cookie }));
  if (res.status !== 200) throw new Error(`cart ${res.status}`);
  return (await res.json()) as CartBody;
}

export const patchLine = (env: CartEnv, lineId: string, body: unknown, cookie: string) =>
  env.routes.linePatch(
    shopRequest(`/api/v1/cart/lines/${lineId}`, { method: 'PATCH', body, cookie }),
    lineParams(lineId),
  );

export const deleteLine = (env: CartEnv, lineId: string, cookie: string) =>
  env.routes.lineDelete(
    shopRequest(`/api/v1/cart/lines/${lineId}`, { method: 'DELETE', cookie }),
    lineParams(lineId),
  );

/** A published, box-eligible standard product with one variant and `stock` units. */
export async function makeItem(env: CartEnv, stock = 50) {
  const p = await makePublishable(env.c, { boxEligible: true });
  const variant = p.variants[0];
  if (!variant?.inventory) throw new Error('no stock row');
  if (stock > 0) await adjustStock(env.c, variant.inventory.itemId, stock);
  const res = await lifecycle(env.c, env.c.publisher, p, 'publish');
  if (res.status !== 200) throw new Error(`publish ${res.status} ${await res.text()}`);
  return {
    productId: p.id,
    variantId: variant.id,
    itemId: variant.inventory.itemId,
    priceMinor: variant.priceMinor,
  };
}

export async function makePackaging(env: CartEnv, stock = 20, capacity = 4) {
  const res = await env.c.env.packaging.packagingCreate(
    adminRequest('/api/v1/admin/packaging', {
      cookie: env.c.writer.cookie,
      body: {
        sku: `CART-${crypto.randomUUID().slice(0, 8)}`,
        capacitySlots: capacity,
        priceMinor: 500,
        status: 'active',
        builderVisible: true,
        translations: { az: { name: uniq('Qutu ') } },
      },
    }),
  );
  if (res.status !== 201) throw new Error(`packaging ${res.status}`);
  const p = (await res.json()) as { id: string; stock: { itemId: string } };
  if (stock > 0) await adjustStock(env.c, p.stock.itemId, stock);
  return p.id;
}

/** A published gift box holding `quantity` units of one component. */
export async function makeGiftBox(
  env: CartEnv,
  packagingId: string,
  variantId: string,
  quantity: number,
) {
  const cat = await makeCategory(env.c, {}, env.c.writer);
  const res = await env.c.env.giftBoxes.giftBoxCreate(
    adminRequest('/api/v1/admin/gift-boxes', {
      cookie: env.c.writer.cookie,
      body: {
        sku: `CART-BOX-${crypto.randomUUID().slice(0, 8)}`,
        priceMinor: 4500,
        packagingOptionId: packagingId,
        translations: { az: { name: uniq('Qutu ') } },
        categoryIds: [cat.id],
        primaryCategoryId: cat.id,
        media: [await seedMedia(env.c)],
        components: [{ variantId, quantity }],
      },
    }),
  );
  if (res.status !== 201) throw new Error(`box ${res.status} ${await res.text()}`);
  const box = (await res.json()) as { id: string; version: number };
  const published = await env.c.env.giftBoxes.giftBoxPublish(
    adminRequest(`/api/v1/admin/gift-boxes/${box.id}/publish`, {
      cookie: env.c.publisher.cookie,
      body: {},
      headers: { 'if-match': `"${box.version}"` },
    }),
    withId(box.id) as never,
  );
  if (published.status !== 200) throw new Error(`box publish ${published.status}`);
  const [variant] = await env.c.env.handle.db
    .select({ id: productVariants.id })
    .from(productVariants)
    .where(eq(productVariants.productId, box.id));
  return { variantId: variant!.id };
}
