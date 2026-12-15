import { eq, sql } from 'drizzle-orm';
import { brands, categories, products } from '@/db/schema';
import { createPublicCatalogRoutes } from '@/server/catalog-public';
import { hostReq, ORIGIN } from '../../helpers/http';
import { CURSOR_KEY } from '../../helpers/staff';
import {
  addVariant,
  adjustStock,
  createCatalogEnv,
  lifecycle,
  makeCategory,
  makeProduct,
  seedMedia,
  uniq,
  type CatalogEnv,
  type ProductJson,
} from '../catalog-products/helpers';

export { uniq };
export type { CatalogEnv, ProductJson };

export interface PublicEnv {
  c: CatalogEnv;
  routes: ReturnType<typeof createPublicCatalogRoutes>;
  close(): Promise<void>;
}

export async function createPublicEnv(): Promise<PublicEnv> {
  const c = await createCatalogEnv();
  const routes = createPublicCatalogRoutes({ deps: c.env.deps, cursorKey: CURSOR_KEY });
  return { c, routes, close: () => c.env.close() };
}

export const url = (path: string, query = '') => `${ORIGIN}${path}${query ? `?${query}` : ''}`;

export const getList = (e: PublicEnv, query = '') =>
  e.routes.productsList(hostReq(url('/api/v1/products', query)));

export const getCategories = (e: PublicEnv, query = '') =>
  e.routes.categoriesList(hostReq(url('/api/v1/categories', query)));

export const getDetail = (e: PublicEnv, slug: string, query = '') =>
  e.routes.productGet(hostReq(url(`/api/v1/products/${slug}`, query), { redirect: 'manual' }), {
    params: Promise.resolve({ slug }),
  } as never);

export interface ListBody {
  items: {
    id: string;
    slug: string;
    name: string;
    kind: string;
    brand: { slug: string; name: string } | null;
    priceFrom: { amountMinor: number };
    inStock: boolean;
    contentLocale: string;
    variantCount: number;
    ageRestricted: boolean;
    image: { alt: string | null } | null;
  }[];
  nextCursor: string | null;
  facets?: (
    | {
        kind: 'brand';
        values: { value: string; label: string; count: number; selected: boolean }[];
      }
    | { kind: 'price'; min: { amountMinor: number } | null; max: { amountMinor: number } | null }
  )[];
  total?: number;
  appliedFilters: Record<string, unknown>;
}

export async function listOk(e: PublicEnv, query = ''): Promise<ListBody> {
  const res = await getList(e, query);
  if (res.status !== 200) throw new Error(`list ${query}: ${res.status} ${await res.text()}`);
  return (await res.json()) as ListBody;
}

export async function seedBrand(e: PublicEnv, name: string): Promise<{ id: string; slug: string }> {
  const slug = `${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${Math.random().toString(36).slice(2, 6)}`;
  const [row] = await e.c.env.handle.db
    .insert(brands)
    .values({ name: `${name} ${slug}`, slug })
    .returning({ id: brands.id, slug: brands.slug });
  if (!row) throw new Error('brand insert failed');
  return row;
}

export async function seedCategory(
  e: PublicEnv,
  body: Record<string, unknown> = {},
): Promise<{ id: string; slug: string }> {
  const cat = await makeCategory(e.c, { status: 'published', ...body });
  return { id: cat.id, slug: cat.translations.az?.slug ?? '' };
}

export interface SeedProduct {
  name?: string;
  enName?: string;
  priceMinor?: number;
  categoryId: string;
  brandId?: string;
  stock?: number;
  publish?: boolean;
  boxEligible?: boolean;
  soldSeparately?: boolean;
}

/** Creates a product through the admin routes, optionally stocks and publishes it. */
export async function seedProduct(e: PublicEnv, o: SeedProduct): Promise<ProductJson> {
  const media = await seedMedia(e.c);
  const p = await makeProduct(e.c, {
    translations: {
      az: { name: o.name ?? uniq('Mehsul ') },
      ...(o.enName ? { en: { name: o.enName } } : {}),
    },
    categoryIds: [o.categoryId],
    primaryCategoryId: o.categoryId,
    media: [media],
    ...(o.brandId ? { brandId: o.brandId } : {}),
    ...(o.boxEligible ? { boxEligible: true } : {}),
    ...(o.soldSeparately === false ? { soldSeparately: false } : {}),
  });
  const withVariant = await addVariant(e.c, p, { priceMinor: o.priceMinor ?? 1000 });
  const itemId = withVariant.variants[0]?.inventory?.itemId;
  if (o.stock && itemId) await adjustStock(e.c, itemId, o.stock);
  if (o.publish === false) return withVariant;
  const res = await lifecycle(e.c, e.c.publisher, withVariant, 'publish');
  if (res.status !== 200) throw new Error(`publish failed: ${res.status} ${await res.text()}`);
  return withVariant;
}

export const setProductStatus = (e: PublicEnv, id: string, status: 'draft' | 'archived') =>
  e.c.env.handle.db.update(products).set({ status, publishedAt: null }).where(eq(products.id, id));

/** Marks a category age-restricted (sales stay off while the global switch is off). */
export const restrictCategory = (e: PublicEnv, id: string) =>
  e.c.env.handle.db.update(categories).set({ ageRestricted: true }).where(eq(categories.id, id));

export const setGlobalSwitch = (e: PublicEnv, on: boolean) =>
  e.c.env.handle.db.execute(
    sql`UPDATE store_settings SET value = ${on ? 'true' : 'false'}::jsonb WHERE key = 'catalog.age_restricted_sales_enabled'`,
  );

export const enableCategorySales = (e: PublicEnv, id: string) =>
  e.c.env.handle.db
    .update(categories)
    .set({ restrictedSalesEnabled: true })
    .where(eq(categories.id, id));

export { createCatalogEnv };
