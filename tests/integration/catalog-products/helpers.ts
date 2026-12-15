import { eq } from 'drizzle-orm';
import {
  attributeOptions,
  attributes,
  mediaAssetTranslations,
  mediaAssets,
  products,
} from '@/db/schema';
import { adminRequest, signedIn } from '../../helpers/staff';
import {
  auditRows,
  createCatalogEnv,
  expectProblem,
  makeCategory,
  uniq,
  type CatalogEnv,
  type CategoryJson,
} from '../catalog-taxonomy/helpers';

export { auditRows, createCatalogEnv, expectProblem, makeCategory, uniq };
export type { CatalogEnv, CategoryJson };

export const PRODUCTS = '/api/v1/admin/products';

type User = CatalogEnv['writer'];
type Handler = (request: Request, ctx?: never) => Promise<Response>;

interface CallOptions {
  cookie: string;
  body?: unknown;
  ifMatch?: number | string | null;
  query?: string;
  params?: { id?: string; variantId?: string };
}

/** Calls a product handler with route params. */
export function callP(
  handler: Handler,
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
  path: string,
  o: CallOptions,
): Promise<Response> {
  const headers: Record<string, string> =
    o.ifMatch === undefined || o.ifMatch === null ? {} : { 'if-match': `"${String(o.ifMatch)}"` };
  const request = adminRequest(`${path}${o.query ?? ''}`, {
    method,
    cookie: o.cookie,
    headers,
    ...(method === 'GET' ? {} : { body: o.body ?? {} }),
  });
  return o.params
    ? handler(request, { params: Promise.resolve(o.params) } as never)
    : handler(request);
}

export interface VariantJson {
  id: string;
  productId: string;
  sku: string;
  priceMinor: number;
  compareAtMinor: number | null;
  status: string;
  axisValues: Record<string, string>;
  inventory: { itemId: string; onHand: number; reserved: number; available: number } | null;
  version: number;
}

export interface ProductJson {
  id: string;
  kind: string;
  status: string;
  primaryCategoryId: string | null;
  categoryIds: string[];
  brandId: string | null;
  featured: boolean;
  publishedAt: string | null;
  priceFromMinor: number | null;
  priceToMinor: number | null;
  translations: {
    az: { name: string; slug: string } | null;
    en: { name: string; slug: string } | null;
  };
  media: { mediaId: string; position: number }[];
  attributeValues: {
    attributeId: string;
    type: string;
    optionIds: string[];
    number: number | null;
    boolean: boolean | null;
    text: { az: string; en: string | null } | null;
  }[];
  variants: VariantJson[];
  effective: { isRestricted: boolean; salesEnabled: boolean };
  version: number;
}

export async function makeProduct(
  c: CatalogEnv,
  body: Record<string, unknown> = {},
  user: User = c.writer,
): Promise<ProductJson> {
  const res = await callP(c.env.products.productCreate, 'POST', PRODUCTS, {
    cookie: user.cookie,
    body: { translations: { az: { name: uniq('Mehsul ') } }, ...body },
  });
  if (res.status !== 201) {
    throw new Error(`product create failed: ${res.status} ${JSON.stringify(await res.json())}`);
  }
  return (await res.json()) as ProductJson;
}

export const getProduct = async (c: CatalogEnv, id: string): Promise<ProductJson> =>
  (await (
    await callP(c.env.products.productGet, 'GET', `${PRODUCTS}/${id}`, {
      cookie: c.reader.cookie,
      params: { id },
    })
  ).json()) as ProductJson;

export const patchProduct = (
  c: CatalogEnv,
  user: User,
  p: { id: string; version: number },
  body: unknown,
  ifMatch: number | null = p.version,
) =>
  callP(c.env.products.productPatch, 'PATCH', `${PRODUCTS}/${p.id}`, {
    cookie: user.cookie,
    body,
    ifMatch,
    params: { id: p.id },
  });

export const lifecycle = (
  c: CatalogEnv,
  user: User,
  p: { id: string; version: number },
  action: 'publish' | 'unpublish' | 'archive',
  ifMatch: number | null = p.version,
) => {
  const handler = {
    publish: c.env.products.productPublish,
    unpublish: c.env.products.productUnpublish,
    archive: c.env.products.productArchive,
  }[action];
  return callP(handler, 'POST', `${PRODUCTS}/${p.id}/${action}`, {
    cookie: user.cookie,
    body: {},
    ifMatch,
    params: { id: p.id },
  });
};

let skuCounter = 0;
export const uniqSku = () => `SKU-${++skuCounter}-${Math.random().toString(36).slice(2, 6)}`;

/** Creates a variant (needs the product's current version); returns the refreshed product. */
export async function addVariant(
  c: CatalogEnv,
  p: { id: string; version: number },
  body: Record<string, unknown> = {},
  user: User = c.writer,
): Promise<ProductJson> {
  const res = await callP(c.env.products.variantCreate, 'POST', `${PRODUCTS}/${p.id}/variants`, {
    cookie: user.cookie,
    body: { sku: uniqSku(), priceMinor: 1000, ...body },
    ifMatch: p.version,
    params: { id: p.id },
  });
  if (res.status !== 201) {
    throw new Error(`variant create failed: ${res.status} ${JSON.stringify(await res.json())}`);
  }
  return (await res.json()) as ProductJson;
}

type VariantRef = { id: string; productId: string; version: number };

export const patchVariant = (
  c: CatalogEnv,
  user: User,
  v: VariantRef,
  body: unknown,
  ifMatch: number | null = v.version,
) =>
  callP(c.env.products.variantPatch, 'PATCH', `${PRODUCTS}/${v.productId}/variants/${v.id}`, {
    cookie: user.cookie,
    body,
    ifMatch,
    params: { id: v.productId, variantId: v.id },
  });

export const deleteVariant = (
  c: CatalogEnv,
  user: User,
  v: VariantRef,
  ifMatch: number | null = v.version,
) =>
  callP(c.env.products.variantDelete, 'DELETE', `${PRODUCTS}/${v.productId}/variants/${v.id}`, {
    cookie: user.cookie,
    ifMatch,
    params: { id: v.productId, variantId: v.id },
  });

/** Inserts a media asset (az alt by default) directly; the upload pipeline is not under test. */
export async function seedMedia(c: CatalogEnv, alt: string | null = 'Alt mətni'): Promise<string> {
  const db = c.env.handle.db;
  const [row] = await db
    .insert(mediaAssets)
    .values({
      mime: 'image/jpeg',
      width: 640,
      height: 480,
      bytes: 1000,
      sha256: Buffer.alloc(32, 7),
    })
    .returning({ id: mediaAssets.id });
  if (!row) throw new Error('media insert failed');
  if (alt !== null) {
    await db.insert(mediaAssetTranslations).values({ assetId: row.id, locale: 'az', alt });
  }
  return row.id;
}

let attrCounter = 0;
/** Inserts an attribute (and options for select types) directly. */
export async function seedAttribute(
  c: CatalogEnv,
  type: 'single_select' | 'multi_select' | 'number' | 'boolean' | 'text',
  opts: { axis?: boolean; options?: number } = {},
): Promise<{ id: string; optionIds: string[] }> {
  const db = c.env.handle.db;
  const [attr] = await db
    .insert(attributes)
    .values({
      code: `attr_${++attrCounter}_${Math.random().toString(36).slice(2, 6)}`,
      type,
      isVariantAxis: opts.axis ?? false,
    })
    .returning({ id: attributes.id });
  if (!attr) throw new Error('attribute insert failed');
  const optionIds: string[] = [];
  const n = type === 'single_select' || type === 'multi_select' ? (opts.options ?? 2) : 0;
  for (let i = 0; i < n; i++) {
    const [o] = await db
      .insert(attributeOptions)
      .values({ attributeId: attr.id, code: `opt${i}`, position: i })
      .returning({ id: attributeOptions.id });
    if (o) optionIds.push(o.id);
  }
  return { id: attr.id, optionIds };
}

/** A draft product that meets every publish requirement (category, image with alt, active variant). */
export async function makePublishable(
  c: CatalogEnv,
  extra: Record<string, unknown> = {},
): Promise<ProductJson> {
  const cat = await makeCategory(c, {}, c.writer);
  const media = await seedMedia(c);
  const p = await makeProduct(c, {
    categoryIds: [cat.id],
    primaryCategoryId: cat.id,
    media: [media],
    ...extra,
  });
  return addVariant(c, p);
}

export async function rawProduct(c: CatalogEnv, id: string) {
  const [row] = await c.env.handle.db.select().from(products).where(eq(products.id, id));
  return row;
}

let adjuster: Awaited<ReturnType<typeof signedIn>> | undefined;
/** Posts a stock adjustment through the inventory route (creates ledger history). */
export async function adjustStock(c: CatalogEnv, itemId: string, delta: number): Promise<void> {
  adjuster ??= await signedIn(c.env, 'Stock Adjuster', ['inventory.read', 'inventory.adjust']);
  const res = await c.env.inventory.inventoryAdjust(
    adminRequest(`/api/v1/admin/inventory/${itemId}/adjustments`, {
      cookie: adjuster.cookie,
      body: { delta, reason: 'test adjustment' },
      headers: { 'idempotency-key': crypto.randomUUID() },
    }),
    { params: Promise.resolve({ itemId }) } as never,
  );
  if (res.status !== 201) throw new Error(`adjust failed: ${res.status}`);
}

/** Inserts a gift_box product directly (the API refuses to create one in M2). */
export async function seedGiftBox(c: CatalogEnv): Promise<ProductJson> {
  const [row] = await c.env.handle.db
    .insert(products)
    .values({ kind: 'gift_box', soldSeparately: true })
    .returning({ id: products.id });
  if (!row) throw new Error('gift box insert failed');
  return getProduct(c, row.id);
}
