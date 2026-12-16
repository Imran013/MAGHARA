import 'server-only';
import { and, count, sql } from 'drizzle-orm';
import { productAttributeValues, products } from '@/db/schema';
import { baseVisible, categorySubtrees, filterConditions, type Cond } from '../catalog-public';
import type { Db } from '../context';

export interface OptionTarget {
  readonly attributeOptionId: string | null;
  readonly categoryId: string | null;
  readonly minMinor: number | null;
  readonly maxMinor: number | null;
}

/** Discovery lists what the single-product listing lists: standard products and gift boxes. */
export const discoveryBase = (): Cond => baseVisible({ boxEligible: false });

export async function subtreesFor(
  db: Db,
  targets: readonly OptionTarget[],
): Promise<Map<string, string[]>> {
  return categorySubtrees(db, [
    ...new Set(targets.flatMap((t) => (t.categoryId ? [t.categoryId] : []))),
  ]);
}

/** One option as a condition; the category and price forms reuse the listing filters. */
function optionCondition(t: OptionTarget, subtrees: Map<string, string[]>): Cond {
  if (t.attributeOptionId !== null) {
    return sql`EXISTS (SELECT 1 FROM ${productAttributeValues} pav WHERE pav.product_id = ${products.id} AND pav.option_id = ${t.attributeOptionId}::uuid)`;
  }
  const categoryIds = t.categoryId === null ? undefined : (subtrees.get(t.categoryId) ?? []);
  if (categoryIds?.length === 0) return sql`false`;
  return and(
    ...filterConditions({
      categoryIds,
      priceMin: t.minMinor ?? undefined,
      priceMax: t.maxMinor ?? undefined,
      attr: [],
      inStock: false,
    }),
  ) as Cond;
}

/** OR across the chosen options of one step. */
export function stepCondition(
  chosen: readonly OptionTarget[],
  subtrees: Map<string, string[]>,
): Cond {
  return sql`(${sql.join(
    chosen.map((t) => sql`(${optionCondition(t, subtrees)})`),
    sql` OR `,
  )})`;
}

/** Visible items matching every condition; the base predicate is always applied. */
export async function countMatches(db: Db, conditions: readonly Cond[]): Promise<number> {
  const [row] = await db
    .select({ n: count() })
    .from(products)
    .where(and(discoveryBase(), ...conditions));
  return row?.n ?? 0;
}
