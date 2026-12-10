import 'server-only';
import { and, count, eq, inArray, isNull, sql } from 'drizzle-orm';
import { categories, categoryTranslations, productCategories } from '@/db/schema';
import type {
  CategoryCreateBody,
  CategoryDto,
  CategoryOrderBody,
  CategoryOrderResult,
  CategoryPatchBody,
  CategoryStatus,
} from '@/contracts/catalog-taxonomy';
import type { TranslationDto } from '@/contracts/catalog-admin-common';
import type { Locale } from '@/contracts/locales';
import { writeAudit } from '../audit';
import type { Db, StaffPrincipal } from '../context';
import { buildSearchDocument } from '../search';
import { AppError, sanitizeText } from '../shared';
import type { AuthRequest } from '../staff';
import {
  fieldError,
  inUse,
  invalidParent,
  isForeignKeyViolation,
  mapCatalogConstraint,
  releaseCategoryRedirect,
  resolveSlug,
  retireCategorySlug,
  type PublishGate,
} from './shared';

type TrRow = typeof categoryTranslations.$inferSelect;
type CatRow = typeof categories.$inferSelect;
type LocalePatch = NonNullable<NonNullable<CategoryPatchBody['translations']>['az']>;

const iso = (d: Date) => d.toISOString();
const notFound = () => new AppError('not-found', 'Not found.');
const stale = () => new AppError('version-mismatch', 'The category was changed by someone else.');
const clean = (v: string) => sanitizeText(v).trim();
const cleanMulti = (v: string) => sanitizeText(v, { multiline: true }).trim();

interface Effective {
  readonly isRestricted: boolean;
  readonly salesEnabled: boolean;
}

const toTranslationDto = (r: TrRow): TranslationDto => ({
  name: r.name,
  slug: r.slug,
  description: r.description,
  seoTitle: r.seoTitle,
  seoDescription: r.seoDescription,
});

/** Effective flags from `category_age_effective_v` (walks up the tree, applies the global switch). */
async function readEffective(db: Db, ids: readonly string[]): Promise<Map<string, Effective>> {
  if (ids.length === 0) return new Map();
  const rows = await db
    .select({
      id: sql<string>`category_id`,
      isRestricted: sql<boolean>`is_restricted`,
      salesEnabled: sql<boolean>`sales_enabled`,
    })
    .from(sql`category_age_effective_v`)
    .where(inArray(sql`category_id`, [...ids]));
  return new Map(
    rows.map((r) => [r.id, { isRestricted: r.isRestricted, salesEnabled: r.salesEnabled }]),
  );
}

async function buildDtos(db: Db, ids?: readonly string[]): Promise<CategoryDto[]> {
  const rows = ids
    ? await db
        .select()
        .from(categories)
        .where(inArray(categories.id, [...ids]))
    : await db.select().from(categories);
  if (rows.length === 0) return [];
  const rowIds = rows.map((r) => r.id);
  const [trs, effective, counts] = await Promise.all([
    db.select().from(categoryTranslations).where(inArray(categoryTranslations.categoryId, rowIds)),
    readEffective(db, rowIds),
    db
      .select({ categoryId: productCategories.categoryId, n: count() })
      .from(productCategories)
      .where(inArray(productCategories.categoryId, rowIds))
      .groupBy(productCategories.categoryId),
  ]);
  const byCategory = new Map<string, Partial<Record<Locale, TrRow>>>();
  for (const t of trs) {
    const entry = byCategory.get(t.categoryId) ?? {};
    entry[t.locale as Locale] = t;
    byCategory.set(t.categoryId, entry);
  }
  const productCount = new Map(counts.map((c) => [c.categoryId, c.n]));
  const dtos = rows.map((r): CategoryDto => {
    const t = byCategory.get(r.id) ?? {};
    const eff = effective.get(r.id);
    return {
      id: r.id,
      parentId: r.parentId,
      position: r.position,
      status: r.status as CategoryStatus,
      ageRestricted: r.ageRestricted,
      restrictedSalesEnabled: r.restrictedSalesEnabled,
      effective: {
        isRestricted: eff?.isRestricted ?? r.ageRestricted,
        salesEnabled: eff?.salesEnabled ?? !r.ageRestricted,
      },
      productCount: productCount.get(r.id) ?? 0,
      translations: {
        az: t.az ? toTranslationDto(t.az) : null,
        en: t.en ? toTranslationDto(t.en) : null,
      },
      version: r.version,
      createdAt: iso(r.createdAt),
      updatedAt: iso(r.updatedAt),
    };
  });
  return dtos.sort(
    (a, b) =>
      (a.parentId ?? '').localeCompare(b.parentId ?? '') ||
      a.position - b.position ||
      a.id.localeCompare(b.id),
  );
}

/** The whole tree as flat nodes (`parentId`, `position`); small set, never paginated. */
export const listCategories = (db: Db): Promise<CategoryDto[]> => buildDtos(db);

export async function getCategory(db: Db, id: string): Promise<CategoryDto | null> {
  return (await buildDtos(db, [id]))[0] ?? null;
}

// ---- helpers ---------------------------------------------------------------------------------

interface Snapshot {
  parentId: string | null;
  status: string;
  ageRestricted: boolean;
  restrictedSalesEnabled: boolean;
  translations: { az: TranslationDto | null; en: TranslationDto | null };
}

/** Audit snapshot: never contains `search_*` columns. */
const snapshotOf = (row: CatRow, trs: readonly TrRow[]): Snapshot => ({
  parentId: row.parentId,
  status: row.status,
  ageRestricted: row.ageRestricted,
  restrictedSalesEnabled: row.restrictedSalesEnabled,
  translations: {
    az: toTranslationDto(trs.find((t) => t.locale === 'az') ?? emptyTr),
    en: ((t) => (t ? toTranslationDto(t) : null))(trs.find((t) => t.locale === 'en')),
  },
});
const emptyTr: TrRow = {
  categoryId: '',
  locale: 'az',
  name: '',
  slug: '',
  description: null,
  seoTitle: null,
  seoDescription: null,
  searchName: '',
  slugEntityType: 'category',
};

async function nextPosition(tx: Db, parentId: string | null): Promise<number> {
  const [row] = await tx
    .select({ max: sql<number | null>`max(${categories.position})` })
    .from(categories)
    .where(parentId === null ? isNull(categories.parentId) : eq(categories.parentId, parentId));
  return (row?.max ?? -1) + 1;
}

async function assertParentExists(tx: Db, parentId: string): Promise<void> {
  const [row] = await tx
    .select({ id: categories.id })
    .from(categories)
    .where(eq(categories.id, parentId))
    // Lock the new parent so a concurrent delete or move of it cannot slip in before commit.
    .for('update');
  if (!row) throw invalidParent('The parent category does not exist.');
}

function descendantsOf(all: readonly { id: string; parentId: string | null }[], root: string) {
  const out = [root];
  for (let i = 0; i < out.length; i++) {
    for (const c of all) if (c.parentId === out[i]) out.push(c.id);
    if (out.length > all.length) break; // defensive: a cycle would never reach here (trigger)
  }
  return out;
}

const salesWithoutAge = () =>
  fieldError(
    '/body/restrictedSalesEnabled',
    'requires-age-restricted',
    'restrictedSalesEnabled requires ageRestricted.',
  );

/** Inserts or updates one locale. `existing` undefined means a new row (name required). */
async function writeLocale(
  tx: Db,
  categoryId: string,
  locale: Locale,
  existing: TrRow | undefined,
  patch: LocalePatch,
): Promise<void> {
  const base = `/body/translations/${locale}`;
  if (!existing && patch.name === undefined) {
    throw fieldError(`${base}/name`, 'required', 'A name is required for a new translation.');
  }
  const name = clean(patch.name ?? existing?.name ?? '');
  const slug =
    existing && patch.slug === undefined
      ? existing.slug
      : resolveSlug(patch.slug, name, `${base}/slug`);
  const pick = <T>(next: T | null | undefined, prev: T | null | undefined): T | null =>
    next === undefined ? (prev ?? null) : next;
  const description = pick(patch.description, existing?.description);
  const seoTitle = pick(patch.seoTitle, existing?.seoTitle);
  const seoDescription = pick(patch.seoDescription, existing?.seoDescription);
  const values = {
    name,
    slug,
    description: description === null ? null : cleanMulti(description),
    seoTitle: seoTitle === null ? null : clean(seoTitle),
    seoDescription: seoDescription === null ? null : clean(seoDescription),
    searchName: buildSearchDocument({ locale, name }).searchName,
  };
  try {
    if (existing?.slug !== slug) await releaseCategoryRedirect(tx, categoryId, locale, slug);
    if (existing) {
      await tx
        .update(categoryTranslations)
        .set(values)
        .where(
          and(
            eq(categoryTranslations.categoryId, categoryId),
            eq(categoryTranslations.locale, locale),
          ),
        );
      if (existing.slug !== slug) await retireCategorySlug(tx, categoryId, locale, existing.slug);
    } else {
      await tx.insert(categoryTranslations).values({ categoryId, locale, ...values });
    }
  } catch (error) {
    throw mapCatalogConstraint(error, { slugPointer: `${base}/slug` }) ?? error;
  }
}

async function removeLocale(tx: Db, categoryId: string, locale: Locale, existing: TrRow) {
  await tx
    .delete(categoryTranslations)
    .where(
      and(eq(categoryTranslations.categoryId, categoryId), eq(categoryTranslations.locale, locale)),
    );
  // The slug stays claimed in the registry; it redirects to the live category (schema 5.2).
  await retireCategorySlug(tx, categoryId, locale, existing.slug);
}

// ---- create ----------------------------------------------------------------------------------

export async function createCategory(
  db: Db,
  req: AuthRequest,
  actor: StaffPrincipal,
  body: CategoryCreateBody,
  gate: PublishGate,
): Promise<CategoryDto> {
  const ageRestricted = body.ageRestricted ?? false;
  const sales = body.restrictedSalesEnabled ?? false;
  if (sales && !ageRestricted) throw salesWithoutAge();
  const status = body.status ?? 'draft';
  try {
    const id = await db.transaction(async (tx) => {
      let usedPublish = false;
      if (status !== 'draft') {
        gate.requirePublish();
        usedPublish = true;
      }
      if (body.parentId) await assertParentExists(tx, body.parentId);
      const parentId = body.parentId ?? null;
      const [row] = await tx
        .insert(categories)
        .values({
          parentId,
          position: await nextPosition(tx, parentId),
          status,
          ageRestricted,
          restrictedSalesEnabled: sales,
        })
        .returning();
      if (!row) throw new Error('category insert returned no row');
      await writeLocale(tx, row.id, 'az', undefined, body.translations.az);
      if (body.translations.en)
        await writeLocale(tx, row.id, 'en', undefined, body.translations.en);
      if (sales) {
        gate.requireStepUp();
        usedPublish = true;
      }
      const trs = await tx
        .select()
        .from(categoryTranslations)
        .where(eq(categoryTranslations.categoryId, row.id));
      await writeAudit(tx, {
        actor: { type: 'staff', id: actor.userId },
        permission: usedPublish ? 'catalog.publish' : 'catalog.write',
        action: 'category.create',
        entityType: 'category',
        entityId: row.id,
        after: snapshotOf(row, trs),
        request: req,
      });
      return row.id;
    });
    const dto = await getCategory(db, id);
    if (!dto) throw new Error('created category vanished');
    return dto;
  } catch (error) {
    throw mapCatalogConstraint(error) ?? error;
  }
}

// ---- update ----------------------------------------------------------------------------------

export async function updateCategory(
  db: Db,
  req: AuthRequest,
  actor: StaffPrincipal,
  id: string,
  expectedVersion: number,
  patch: CategoryPatchBody,
  gate: PublishGate,
): Promise<CategoryDto> {
  try {
    await db.transaction(async (tx) => {
      const [row] = await tx.select().from(categories).where(eq(categories.id, id)).for('update');
      if (!row) throw notFound();
      if (row.version !== expectedVersion) throw stale();
      const trs = await tx
        .select()
        .from(categoryTranslations)
        .where(eq(categoryTranslations.categoryId, id));
      const before = snapshotOf(row, trs);

      // Effective flags of the node and its subtree, before the change.
      const flagsChange =
        (patch.ageRestricted !== undefined && patch.ageRestricted !== row.ageRestricted) ||
        (patch.restrictedSalesEnabled !== undefined &&
          patch.restrictedSalesEnabled !== row.restrictedSalesEnabled);
      const parentChange = patch.parentId !== undefined && patch.parentId !== row.parentId;
      const restrictionAffected = flagsChange || parentChange;
      // The subtree and its effective flags are read before the row lock of any concurrent tree
      // edit is held; the tree trigger serialises moves, and a stale read here only makes the
      // step-up decision conservative for that rare race (never more permissive than the DB state).
      const subtree = restrictionAffected
        ? descendantsOf(
            await tx.select({ id: categories.id, parentId: categories.parentId }).from(categories),
            id,
          )
        : [];
      const effectiveBefore = await readEffective(tx, subtree);

      const ageRestricted = patch.ageRestricted ?? row.ageRestricted;
      if (patch.restrictedSalesEnabled === true && !ageRestricted) throw salesWithoutAge();
      // Clearing the flag also clears restricted sales in the same UPDATE (CHECK constraint).
      const sales = ageRestricted
        ? (patch.restrictedSalesEnabled ?? row.restrictedSalesEnabled)
        : false;

      let usedPublish = false;
      const status = patch.status ?? row.status;
      if (status !== row.status) {
        gate.requirePublish();
        usedPublish = true;
      }

      let parentId = row.parentId;
      let position = row.position;
      if (parentChange) {
        parentId = patch.parentId ?? null;
        if (parentId === id) throw invalidParent('A category cannot be its own parent.');
        if (parentId !== null) await assertParentExists(tx, parentId);
        position = await nextPosition(tx, parentId);
      }

      // Always touch the row so side-table edits (translations) also bump the version.
      await tx
        .update(categories)
        .set({
          parentId,
          position,
          status,
          ageRestricted,
          restrictedSalesEnabled: sales,
          updatedAt: sql`now()`,
        })
        .where(eq(categories.id, id));

      const tr = patch.translations;
      if (tr?.az)
        await writeLocale(
          tx,
          id,
          'az',
          trs.find((t) => t.locale === 'az'),
          tr.az,
        );
      if (tr?.en)
        await writeLocale(
          tx,
          id,
          'en',
          trs.find((t) => t.locale === 'en'),
          tr.en,
        );
      if (tr?.en === null) {
        const existing = trs.find((t) => t.locale === 'en');
        if (existing) await removeLocale(tx, id, 'en', existing);
      }

      let metadata: Record<string, unknown> | undefined;
      if (restrictionAffected) {
        const effectiveAfter = await readEffective(tx, subtree);
        const lost = subtree.filter(
          (n) => effectiveBefore.get(n)?.isRestricted && !effectiveAfter.get(n)?.isRestricted,
        );
        const salesTurnedOn = !row.restrictedSalesEnabled && sales;
        // Effective sales gained on a still-restricted node (reparent out from under a sales-off
        // ancestor, or clearing an ancestor's flag) is as sensitive as turning the switch on.
        const salesGained = subtree.some((n) => {
          const b = effectiveBefore.get(n);
          const a = effectiveAfter.get(n);
          return !!a && a.isRestricted && a.salesEnabled && !!b && !b.salesEnabled;
        });
        if (lost.length > 0 || salesTurnedOn || salesGained) {
          gate.requireStepUp();
          usedPublish = true;
        }
        metadata = {
          effectiveBefore: effectiveBefore.get(id) ?? null,
          effectiveAfter: effectiveAfter.get(id) ?? null,
          ...(lost.length > 0 ? { lostRestriction: lost } : {}),
        };
      }

      const [after] = await tx.select().from(categories).where(eq(categories.id, id));
      const afterTrs = await tx
        .select()
        .from(categoryTranslations)
        .where(eq(categoryTranslations.categoryId, id));
      await writeAudit(tx, {
        actor: { type: 'staff', id: actor.userId },
        permission: usedPublish ? 'catalog.publish' : 'catalog.write',
        action: 'category.update',
        entityType: 'category',
        entityId: id,
        before,
        after: snapshotOf(after ?? row, afterTrs),
        ...(metadata ? { metadata } : {}),
        request: req,
      });
    });
  } catch (error) {
    throw mapCatalogConstraint(error) ?? error;
  }
  const dto = await getCategory(db, id);
  if (!dto) throw notFound();
  return dto;
}

// ---- delete ----------------------------------------------------------------------------------

export async function deleteCategory(
  db: Db,
  req: AuthRequest,
  actor: StaffPrincipal,
  id: string,
  expectedVersion: number,
): Promise<void> {
  try {
    await db.transaction(async (tx) => {
      const [row] = await tx.select().from(categories).where(eq(categories.id, id)).for('update');
      if (!row) throw notFound();
      if (row.version !== expectedVersion) throw stale();
      const trs = await tx
        .select()
        .from(categoryTranslations)
        .where(eq(categoryTranslations.categoryId, id));
      await tx.delete(categories).where(eq(categories.id, id));
      await writeAudit(tx, {
        actor: { type: 'staff', id: actor.userId },
        permission: 'catalog.write',
        action: 'category.delete',
        entityType: 'category',
        entityId: id,
        before: snapshotOf(row, trs),
        request: req,
      });
    });
  } catch (error) {
    if (isForeignKeyViolation(error)) {
      throw inUse('The category has child categories or products and cannot be deleted.');
    }
    throw error;
  }
}

// ---- reorder ---------------------------------------------------------------------------------

/** Sets the sibling order of one parent; the body lists exactly the current siblings with their versions. */
export async function reorderCategories(
  db: Db,
  req: AuthRequest,
  actor: StaffPrincipal,
  body: CategoryOrderBody,
): Promise<CategoryOrderResult> {
  await db.transaction(async (tx) => {
    const siblings = await tx
      .select()
      .from(categories)
      .where(
        body.parentId === null
          ? isNull(categories.parentId)
          : eq(categories.parentId, body.parentId),
      )
      .orderBy(categories.id)
      .for('update');
    const wanted = body.items.map((i) => i.id);
    const known = new Set(siblings.map((s) => s.id));
    if (
      new Set(wanted).size !== wanted.length ||
      wanted.length !== siblings.length ||
      !wanted.every((w) => known.has(w))
    ) {
      throw fieldError(
        '/body/items',
        'siblings-mismatch',
        'The list must contain every current sibling exactly once.',
      );
    }
    const versions = new Map(siblings.map((s) => [s.id, s]));
    for (const item of body.items) {
      if (versions.get(item.id)?.version !== item.version) throw stale();
    }
    for (const [position, item] of body.items.entries()) {
      if (versions.get(item.id)?.position !== position) {
        await tx.update(categories).set({ position }).where(eq(categories.id, item.id));
      }
    }
    await writeAudit(tx, {
      actor: { type: 'staff', id: actor.userId },
      permission: 'catalog.write',
      action: 'category.reorder',
      entityType: 'category',
      entityId: body.parentId,
      before: { ids: [...siblings].sort((a, b) => a.position - b.position).map((s) => s.id) },
      after: { parentId: body.parentId, ids: wanted },
      request: req,
    });
  });
  const rows = await db
    .select({ id: categories.id, position: categories.position, version: categories.version })
    .from(categories)
    .where(
      inArray(
        categories.id,
        body.items.map((i) => i.id),
      ),
    );
  return {
    parentId: body.parentId,
    items: rows.sort((a, b) => a.position - b.position),
  };
}
