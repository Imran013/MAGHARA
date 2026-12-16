import 'server-only';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { categories, categoryTranslations, productCategories, products } from '@/db/schema';
import type {
  CategoryListQuery,
  PublicCategoryNode,
  PublicCategoryTree,
} from '@/contracts/catalog-public';
import type { Locale } from '@/contracts/locales';
import type { Db } from '../context';
import { loadImages, notFound } from './common';
import { baseVisible } from './predicates';

interface CatRow {
  readonly id: string;
  readonly parentId: string | null;
  readonly position: number;
  readonly imageMediaId: string | null;
  readonly slug: string;
  readonly name: string;
  readonly contentLocale: Locale;
}

/**
 * Published categories whose whole ancestor chain is published and whose effective age-restriction
 * sales are enabled (fail closed through `category_age_effective_v`). Orphans of a draft parent are
 * dropped.
 */
async function loadVisible(db: Db, locale: Locale): Promise<Map<string, CatRow>> {
  const tl = alias(categoryTranslations, 'tl');
  const az = alias(categoryTranslations, 'az');
  const rows = await db
    .select({
      id: categories.id,
      parentId: categories.parentId,
      position: categories.position,
      imageMediaId: categories.imageMediaId,
      azSlug: az.slug,
      azName: az.name,
      slug: tl.slug,
      name: tl.name,
    })
    .from(categories)
    .innerJoin(az, and(eq(az.categoryId, categories.id), eq(az.locale, 'az')))
    .leftJoin(tl, and(eq(tl.categoryId, categories.id), eq(tl.locale, locale)))
    .where(
      and(
        eq(categories.status, 'published'),
        sql`EXISTS (SELECT 1 FROM category_age_effective_v a WHERE a.category_id = ${categories.id} AND a.sales_enabled)`,
      ),
    );
  const all = new Map<string, CatRow>();
  for (const r of rows) {
    const own = r.name !== null && r.slug !== null;
    all.set(r.id, {
      id: r.id,
      parentId: r.parentId,
      position: r.position,
      imageMediaId: r.imageMediaId,
      slug: own ? (r.slug as string) : r.azSlug,
      name: own ? (r.name as string) : r.azName,
      contentLocale: own ? locale : 'az',
    });
  }
  const ok = new Map<string, CatRow>();
  const reachable = (row: CatRow, depth: number): boolean => {
    if (row.parentId === null) return true;
    const parent = all.get(row.parentId);
    return parent !== undefined && depth < 8 && reachable(parent, depth + 1);
  };
  for (const r of all.values()) if (reachable(r, 0)) ok.set(r.id, r);
  return ok;
}

/** Ids of a visible category and all its visible descendants, or null when it is not visible. */
export async function resolveCategorySubtree(db: Db, slug: string): Promise<string[] | null> {
  const [hit] = await db
    .select({ id: categoryTranslations.categoryId })
    .from(categoryTranslations)
    .where(eq(categoryTranslations.slug, slug));
  if (!hit) return null;
  const visible = await loadVisible(db, 'az');
  if (!visible.has(hit.id)) return null;
  return subtreeOf(visible, hit.id);
}

function subtreeOf(visible: Map<string, CatRow>, rootId: string): string[] {
  const out = [rootId];
  for (let i = 0; i < out.length; i++) {
    for (const r of visible.values()) if (r.parentId === out[i]) out.push(r.id);
  }
  return out;
}

/** Visible subtree of each category id (empty when the category is not visible). One tree load. */
export async function categorySubtrees(
  db: Db,
  ids: readonly string[],
): Promise<Map<string, string[]>> {
  if (ids.length === 0) return new Map();
  const visible = await loadVisible(db, 'az');
  return new Map(ids.map((id) => [id, visible.has(id) ? subtreeOf(visible, id) : []]));
}

export async function listPublicCategories(
  db: Db,
  query: CategoryListQuery,
): Promise<PublicCategoryTree> {
  const { locale } = query;
  const visible = await loadVisible(db, locale);
  let keep: ReadonlySet<string> = new Set(visible.keys());
  if (query.boxEligible === 'true') {
    // Categories holding at least one visible box-eligible product, plus their ancestors.
    const set = new Set<string>();
    if (visible.size > 0) {
      const hits = await db
        .selectDistinct({ id: productCategories.categoryId })
        .from(productCategories)
        .innerJoin(products, eq(products.id, productCategories.productId))
        .where(
          and(
            baseVisible({ boxEligible: true }),
            inArray(productCategories.categoryId, [...visible.keys()]),
          ),
        );
      for (const h of hits) {
        for (let cur = visible.get(h.id); cur && !set.has(cur.id);) {
          set.add(cur.id);
          cur = cur.parentId === null ? undefined : visible.get(cur.parentId);
        }
      }
    }
    keep = set;
  }
  const rows = [...visible.values()].filter((r) => keep.has(r.id));
  const images = await loadImages(
    db,
    rows.flatMap((r) => (r.imageMediaId ? [r.imageMediaId] : [])),
    locale,
  );
  const byParent = new Map<string | null, CatRow[]>();
  for (const r of rows) {
    const list = byParent.get(r.parentId) ?? [];
    list.push(r);
    byParent.set(r.parentId, list);
  }
  const build = (parent: string | null): PublicCategoryNode[] =>
    (byParent.get(parent) ?? [])
      .sort((a, b) => a.position - b.position || (a.id < b.id ? -1 : 1))
      .map((r) => ({
        id: r.id,
        slug: r.slug,
        name: r.name,
        position: r.position,
        image: r.imageMediaId ? (images.get(r.imageMediaId) ?? null) : null,
        contentLocale: r.contentLocale,
        children: build(r.id),
      }));
  const tree: PublicCategoryTree = { items: build(null) };
  if (query.category === undefined) return tree;
  const target = await resolveCategoryRow(db, visible, query.category);
  if (!target) throw notFound();
  const path: { slug: string; name: string }[] = [];
  for (let cur: CatRow | undefined = target; cur;) {
    path.unshift({ slug: cur.slug, name: cur.name });
    cur = cur.parentId === null ? undefined : visible.get(cur.parentId);
  }
  return { ...tree, breadcrumb: path };
}

async function resolveCategoryRow(
  db: Db,
  visible: Map<string, CatRow>,
  slug: string,
): Promise<CatRow | undefined> {
  const [hit] = await db
    .select({ id: categoryTranslations.categoryId })
    .from(categoryTranslations)
    .where(eq(categoryTranslations.slug, slug));
  return hit ? visible.get(hit.id) : undefined;
}

/** Root-to-category path of a visible category id (used by the product page breadcrumb). */
export async function breadcrumbOf(
  db: Db,
  categoryId: string,
  locale: Locale,
): Promise<{ slug: string; name: string }[]> {
  const visible = await loadVisible(db, locale);
  const path: { slug: string; name: string }[] = [];
  for (let cur = visible.get(categoryId); cur;) {
    path.unshift({ slug: cur.slug, name: cur.name });
    cur = cur.parentId === null ? undefined : visible.get(cur.parentId);
  }
  return path;
}
