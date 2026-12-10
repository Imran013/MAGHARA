import 'server-only';
import { count, eq, ilike, inArray } from 'drizzle-orm';
import { brands, products } from '@/db/schema';
import type {
  BrandCreateBody,
  BrandDto,
  BrandListQuery,
  BrandPatchBody,
} from '@/contracts/catalog-taxonomy';
import { writeAudit } from '../audit';
import type { Db, StaffPrincipal } from '../context';
import { AppError, escapeLike, sanitizeText } from '../shared';
import type { AuthRequest } from '../staff';
import {
  compareAz,
  inUse,
  isForeignKeyViolation,
  mapCatalogConstraint,
  resolveSlug,
} from './shared';

const iso = (d: Date) => d.toISOString();
const notFound = () => new AppError('not-found', 'Not found.');
const stale = () => new AppError('version-mismatch', 'The brand was changed by someone else.');
const clean = (v: string) => sanitizeText(v).trim();

type Row = typeof brands.$inferSelect;

async function buildDtos(
  db: Db,
  options: { ids?: readonly string[]; q?: string } = {},
): Promise<BrandDto[]> {
  const base = db.select().from(brands);
  const rows: Row[] = options.ids
    ? await base.where(inArray(brands.id, [...options.ids]))
    : options.q !== undefined
      ? await base.where(ilike(brands.name, `%${escapeLike(options.q)}%`))
      : await base;
  if (rows.length === 0) return [];
  const counts = await db
    .select({ brandId: products.brandId, n: count() })
    .from(products)
    .where(
      inArray(
        products.brandId,
        rows.map((r) => r.id),
      ),
    )
    .groupBy(products.brandId);
  const productCount = new Map(counts.map((c) => [c.brandId, c.n]));
  return rows
    .map((r): BrandDto => ({
      id: r.id,
      name: r.name,
      slug: r.slug,
      productCount: productCount.get(r.id) ?? 0,
      version: r.version,
      createdAt: iso(r.createdAt),
      updatedAt: iso(r.updatedAt),
    }))
    .sort((a, b) => compareAz(a.name, b.name) || a.id.localeCompare(b.id));
}

/** All brands (small set, no pagination), optional case-insensitive name filter. */
export const listBrands = (db: Db, query: BrandListQuery = {}): Promise<BrandDto[]> =>
  buildDtos(db, query.q === undefined ? {} : { q: query.q });

export async function getBrand(db: Db, id: string): Promise<BrandDto | null> {
  return (await buildDtos(db, { ids: [id] }))[0] ?? null;
}

const snapshot = (r: Pick<Row, 'name' | 'slug'>) => ({ name: r.name, slug: r.slug });

export async function createBrand(
  db: Db,
  req: AuthRequest,
  actor: StaffPrincipal,
  body: BrandCreateBody,
): Promise<BrandDto> {
  const name = clean(body.name);
  const slug = resolveSlug(body.slug, name, '/body/slug');
  try {
    const id = await db.transaction(async (tx) => {
      const [row] = await tx.insert(brands).values({ name, slug }).returning();
      if (!row) throw new Error('brand insert returned no row');
      await writeAudit(tx, {
        actor: { type: 'staff', id: actor.userId },
        permission: 'catalog.write',
        action: 'brand.create',
        entityType: 'brand',
        entityId: row.id,
        after: snapshot(row),
        request: req,
      });
      return row.id;
    });
    const dto = await getBrand(db, id);
    if (!dto) throw new Error('created brand vanished');
    return dto;
  } catch (error) {
    throw mapCatalogConstraint(error) ?? error;
  }
}

export async function updateBrand(
  db: Db,
  req: AuthRequest,
  actor: StaffPrincipal,
  id: string,
  expectedVersion: number,
  patch: BrandPatchBody,
): Promise<BrandDto> {
  try {
    await db.transaction(async (tx) => {
      const [row] = await tx.select().from(brands).where(eq(brands.id, id)).for('update');
      if (!row) throw notFound();
      if (row.version !== expectedVersion) throw stale();
      const name = patch.name === undefined ? row.name : clean(patch.name);
      // Brand slugs are only facet values: a change needs no redirect.
      const slug = patch.slug ?? row.slug;
      await tx.update(brands).set({ name, slug }).where(eq(brands.id, id));
      await writeAudit(tx, {
        actor: { type: 'staff', id: actor.userId },
        permission: 'catalog.write',
        action: 'brand.update',
        entityType: 'brand',
        entityId: id,
        before: snapshot(row),
        after: { name, slug },
        request: req,
      });
    });
  } catch (error) {
    throw mapCatalogConstraint(error) ?? error;
  }
  const dto = await getBrand(db, id);
  if (!dto) throw notFound();
  return dto;
}

export async function deleteBrand(
  db: Db,
  req: AuthRequest,
  actor: StaffPrincipal,
  id: string,
  expectedVersion: number,
): Promise<void> {
  try {
    await db.transaction(async (tx) => {
      const [row] = await tx.select().from(brands).where(eq(brands.id, id)).for('update');
      if (!row) throw notFound();
      if (row.version !== expectedVersion) throw stale();
      await tx.delete(brands).where(eq(brands.id, id));
      await writeAudit(tx, {
        actor: { type: 'staff', id: actor.userId },
        permission: 'catalog.write',
        action: 'brand.delete',
        entityType: 'brand',
        entityId: id,
        before: snapshot(row),
        request: req,
      });
    });
  } catch (error) {
    if (isForeignKeyViolation(error))
      throw inUse('The brand is used by products and cannot be deleted.');
    throw error;
  }
}
