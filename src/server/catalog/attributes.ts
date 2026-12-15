import 'server-only';
import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import {
  attributeOptionTranslations,
  attributeOptions,
  attributeTranslations,
  attributes,
} from '@/db/schema';
import {
  SELECT_TYPES,
  type AttributeCreateBody,
  type AttributeDto,
  type AttributeOptionDto,
  type AttributePatchBody,
  type AttributeType,
  type OptionCreateBody,
  type OptionOrderBody,
  type OptionPatchBody,
} from '@/contracts/catalog-attributes';
import { writeAudit } from '../audit';
import type { Db, StaffPrincipal } from '../context';
import { AppError, pgViolation, sanitizeText } from '../shared';
import type { AuthRequest } from '../staff';
import { compareAz, fieldError, isForeignKeyViolation } from './shared';

const iso = (d: Date) => d.toISOString();
const notFound = () => new AppError('not-found', 'Not found.');
const stale = () => new AppError('version-mismatch', 'The attribute was changed by someone else.');
const clean = (v: string) => sanitizeText(v).trim();
const conflict = (pointer: string, code: string, detail: string, message: string) =>
  new AppError('conflict', detail, [{ pointer, code, message }]);
const inUse = (pointer: string, detail: string) =>
  conflict(pointer, 'in-use', detail, 'Bu element istifadə olunur.');
const codeTaken = (pointer: string) =>
  conflict(pointer, 'code-taken', 'This code is already in use.', 'Bu kod artıq istifadə olunur.');

type AttrRow = typeof attributes.$inferSelect;

// ---- Reads -----------------------------------------------------------------------------------

async function buildDtos(db: Db, ids?: readonly string[]): Promise<AttributeDto[]> {
  const rows = ids
    ? await db
        .select()
        .from(attributes)
        .where(inArray(attributes.id, [...ids]))
    : await db.select().from(attributes);
  if (rows.length === 0) return [];
  const attrIds = rows.map((r) => r.id);
  const [names, options] = await Promise.all([
    db
      .select()
      .from(attributeTranslations)
      .where(inArray(attributeTranslations.attributeId, attrIds)),
    db
      .select()
      .from(attributeOptions)
      .where(inArray(attributeOptions.attributeId, attrIds))
      .orderBy(asc(attributeOptions.position), asc(attributeOptions.id)),
  ]);
  const labels =
    options.length === 0
      ? []
      : await db
          .select()
          .from(attributeOptionTranslations)
          .where(
            inArray(
              attributeOptionTranslations.optionId,
              options.map((o) => o.id),
            ),
          );
  const nameOf = (attributeId: string, locale: string) => {
    const t = names.find((n) => n.attributeId === attributeId && n.locale === locale);
    return t ? { name: t.name } : null;
  };
  const labelOf = (optionId: string, locale: string) => {
    const t = labels.find((n) => n.optionId === optionId && n.locale === locale);
    return t ? { label: t.label } : null;
  };
  return rows
    .map((r): AttributeDto => ({
      id: r.id,
      code: r.code,
      type: r.type as AttributeType,
      unit: r.unit,
      isFilterable: r.isFilterable,
      isDiscovery: r.isDiscovery,
      showOnPdp: r.showOnPdp,
      isVariantAxis: r.isVariantAxis,
      position: r.position,
      translations: { az: nameOf(r.id, 'az'), en: nameOf(r.id, 'en') },
      options: options
        .filter((o) => o.attributeId === r.id)
        .map((o): AttributeOptionDto => ({
          id: o.id,
          code: o.code,
          position: o.position,
          translations: { az: labelOf(o.id, 'az'), en: labelOf(o.id, 'en') },
        })),
      version: r.version,
      createdAt: iso(r.createdAt),
      updatedAt: iso(r.updatedAt),
    }))
    .sort(
      (a, b) =>
        a.position - b.position ||
        compareAz(a.translations.az?.name ?? a.code, b.translations.az?.name ?? b.code) ||
        a.id.localeCompare(b.id),
    );
}

/** All attributes with their options (small set, no pagination). */
export const listAttributes = (db: Db): Promise<AttributeDto[]> => buildDtos(db);

export async function getAttribute(db: Db, id: string): Promise<AttributeDto | null> {
  return (await buildDtos(db, [id]))[0] ?? null;
}

// ---- Rules and snapshots ---------------------------------------------------------------------

interface AttributeState {
  type: AttributeType;
  unit: string | null;
  isFilterable: boolean;
  isDiscovery: boolean;
  isVariantAxis: boolean;
}

/** Mirrors the attribute CHECKs so a violation is a 422 before the database (plan section 3.3). */
function assertTypeRules(s: AttributeState): void {
  if (s.unit !== null && s.type !== 'number') {
    throw fieldError(
      '/body/unit',
      'unit-requires-number',
      'A unit is allowed only on number attributes.',
    );
  }
  if (s.isVariantAxis && s.type !== 'single_select') {
    throw fieldError(
      '/body/isVariantAxis',
      'axis-requires-single-select',
      'Only single_select attributes can be a variant axis.',
    );
  }
  if (s.type === 'text' && s.isFilterable) {
    throw fieldError(
      '/body/isFilterable',
      'text-not-filterable',
      'Text attributes cannot be filterable.',
    );
  }
  if (s.type === 'text' && s.isDiscovery) {
    throw fieldError(
      '/body/isDiscovery',
      'text-not-filterable',
      'Text attributes cannot be discovery.',
    );
  }
}

const snapshot = (a: AttributeDto | AttrRow, names?: { az: string | null; en: string | null }) => ({
  code: a.code,
  type: a.type,
  unit: a.unit,
  isFilterable: a.isFilterable,
  isDiscovery: a.isDiscovery,
  showOnPdp: a.showOnPdp,
  isVariantAxis: a.isVariantAxis,
  position: a.position,
  ...(names ? { names } : {}),
});

const namesOf = (dto: AttributeDto) => ({
  az: dto.translations.az?.name ?? null,
  en: dto.translations.en?.name ?? null,
});

const optionSnapshot = (o: AttributeOptionDto) => ({
  code: o.code,
  labels: { az: o.translations.az?.label ?? null, en: o.translations.en?.label ?? null },
});

function mapAttributeError(error: unknown): AppError | undefined {
  const v = pgViolation(error);
  if (!v) return undefined;
  if (v.code === '23505') {
    if (v.constraint === 'attributes_code_uq') return codeTaken('/body/code');
    if (v.constraint === 'attribute_options_attribute_code_uq') return codeTaken('/body/code');
  }
  if (v.code === '23514' && v.constraint === 'attributes_type_immutable_ck') {
    return inUse(
      '/body/type',
      'The type or variant axis cannot change once products use the attribute.',
    );
  }
  if (isForeignKeyViolation(error, 'product_attribute_values_attribute_fk')) {
    return inUse(
      '/body/type',
      'The type or variant axis cannot change once products use the attribute.',
    );
  }
  return undefined;
}

// ---- Translation helpers ---------------------------------------------------------------------

async function writeNames(
  tx: Db,
  attributeId: string,
  tr: { az?: { name: string } | undefined; en?: { name: string } | null | undefined },
): Promise<void> {
  for (const locale of ['az', 'en'] as const) {
    const v = tr[locale];
    if (v === undefined) continue;
    if (v === null) {
      await tx
        .delete(attributeTranslations)
        .where(
          and(
            eq(attributeTranslations.attributeId, attributeId),
            eq(attributeTranslations.locale, locale),
          ),
        );
    } else {
      const name = clean(v.name);
      await tx
        .insert(attributeTranslations)
        .values({ attributeId, locale, name })
        .onConflictDoUpdate({
          target: [attributeTranslations.attributeId, attributeTranslations.locale],
          set: { name },
        });
    }
  }
}

async function writeLabels(
  tx: Db,
  optionId: string,
  tr: { az?: { label: string } | undefined; en?: { label: string } | null | undefined },
): Promise<void> {
  for (const locale of ['az', 'en'] as const) {
    const v = tr[locale];
    if (v === undefined) continue;
    if (v === null) {
      await tx
        .delete(attributeOptionTranslations)
        .where(
          and(
            eq(attributeOptionTranslations.optionId, optionId),
            eq(attributeOptionTranslations.locale, locale),
          ),
        );
    } else {
      const label = clean(v.label);
      await tx
        .insert(attributeOptionTranslations)
        .values({ optionId, locale, label })
        .onConflictDoUpdate({
          target: [attributeOptionTranslations.optionId, attributeOptionTranslations.locale],
          set: { label },
        });
    }
  }
}

// ---- Attribute writes ------------------------------------------------------------------------

async function lockAttribute(tx: Db, id: string, expectedVersion: number): Promise<AttrRow> {
  const [row] = await tx.select().from(attributes).where(eq(attributes.id, id)).for('update');
  if (!row) throw notFound();
  if (row.version !== expectedVersion) throw stale();
  return row;
}

/** Touch the parent so a side-table edit (options, translations) bumps the version. */
const touch = (tx: Db, id: string) =>
  tx
    .update(attributes)
    .set({ updatedAt: sql`now()` })
    .where(eq(attributes.id, id));

async function loadInTx(tx: Db, id: string): Promise<AttributeDto> {
  const dto = await getAttribute(tx, id);
  if (!dto) throw notFound();
  return dto;
}

export async function createAttribute(
  db: Db,
  req: AuthRequest,
  actor: StaffPrincipal,
  body: AttributeCreateBody,
): Promise<AttributeDto> {
  const state: AttributeState = {
    type: body.type,
    unit: body.unit ?? null,
    isFilterable: body.isFilterable ?? false,
    isDiscovery: body.isDiscovery ?? false,
    isVariantAxis: body.isVariantAxis ?? false,
  };
  assertTypeRules(state);
  try {
    return await db.transaction(async (tx) => {
      const [row] = await tx
        .insert(attributes)
        .values({
          code: body.code,
          type: state.type,
          unit: state.unit === null ? null : clean(state.unit),
          isFilterable: state.isFilterable,
          isDiscovery: state.isDiscovery,
          showOnPdp: body.showOnPdp ?? false,
          isVariantAxis: state.isVariantAxis,
          position: body.position ?? 0,
        })
        .returning();
      if (!row) throw new Error('attribute insert returned no row');
      await writeNames(tx, row.id, {
        az: body.translations.az,
        ...(body.translations.en ? { en: body.translations.en } : {}),
      });
      const dto = await loadInTx(tx, row.id);
      await writeAudit(tx, {
        actor: { type: 'staff', id: actor.userId },
        permission: 'catalog.write',
        action: 'attribute.create',
        entityType: 'attribute',
        entityId: row.id,
        after: snapshot(dto, namesOf(dto)),
        request: req,
      });
      return dto;
    });
  } catch (error) {
    throw mapAttributeError(error) ?? error;
  }
}

export async function updateAttribute(
  db: Db,
  req: AuthRequest,
  actor: StaffPrincipal,
  id: string,
  expectedVersion: number,
  patch: AttributePatchBody,
): Promise<AttributeDto> {
  try {
    return await db.transaction(async (tx) => {
      const row = await lockAttribute(tx, id, expectedVersion);
      const before = await loadInTx(tx, id);
      const state: AttributeState = {
        type: patch.type ?? (row.type as AttributeType),
        unit: patch.unit === undefined ? row.unit : patch.unit,
        isFilterable: patch.isFilterable ?? row.isFilterable,
        isDiscovery: patch.isDiscovery ?? row.isDiscovery,
        isVariantAxis: patch.isVariantAxis ?? row.isVariantAxis,
      };
      assertTypeRules(state);
      if (!SELECT_TYPES.has(state.type) && before.options.length > 0) {
        throw fieldError(
          '/body/type',
          'has-options',
          'Remove the options before changing to a non-select type.',
        );
      }
      // type and is_variant_axis are only set when changed (trigger guards products using them).
      await tx
        .update(attributes)
        .set({
          ...(patch.type !== undefined && patch.type !== row.type ? { type: patch.type } : {}),
          ...(patch.isVariantAxis !== undefined && patch.isVariantAxis !== row.isVariantAxis
            ? { isVariantAxis: patch.isVariantAxis }
            : {}),
          unit: state.unit === null ? null : clean(state.unit),
          isFilterable: state.isFilterable,
          isDiscovery: state.isDiscovery,
          showOnPdp: patch.showOnPdp ?? row.showOnPdp,
          position: patch.position ?? row.position,
          updatedAt: sql`now()`,
        })
        .where(eq(attributes.id, id));
      if (patch.translations) await writeNames(tx, id, patch.translations);
      const after = await loadInTx(tx, id);
      await writeAudit(tx, {
        actor: { type: 'staff', id: actor.userId },
        permission: 'catalog.write',
        action: 'attribute.update',
        entityType: 'attribute',
        entityId: id,
        before: snapshot(before, namesOf(before)),
        after: snapshot(after, namesOf(after)),
        request: req,
      });
      return after;
    });
  } catch (error) {
    throw mapAttributeError(error) ?? error;
  }
}

export async function deleteAttribute(
  db: Db,
  req: AuthRequest,
  actor: StaffPrincipal,
  id: string,
  expectedVersion: number,
): Promise<void> {
  try {
    await db.transaction(async (tx) => {
      await lockAttribute(tx, id, expectedVersion);
      const before = await loadInTx(tx, id);
      await tx.delete(attributes).where(eq(attributes.id, id));
      await writeAudit(tx, {
        actor: { type: 'staff', id: actor.userId },
        permission: 'catalog.write',
        action: 'attribute.delete',
        entityType: 'attribute',
        entityId: id,
        before: snapshot(before, namesOf(before)),
        request: req,
      });
    });
  } catch (error) {
    if (isForeignKeyViolation(error)) {
      throw inUse('/params/id', 'The attribute is used by products and cannot be deleted.');
    }
    throw error;
  }
}

// ---- Option writes (If-Match is the attribute's version; the attribute is touched) -----------

function assertSelect(row: AttrRow): void {
  if (!SELECT_TYPES.has(row.type as AttributeType)) {
    throw fieldError('/params/id', 'not-select-type', 'Only select attributes have options.');
  }
}

export async function createOption(
  db: Db,
  req: AuthRequest,
  actor: StaffPrincipal,
  attributeId: string,
  expectedVersion: number,
  body: OptionCreateBody,
): Promise<{ attribute: AttributeDto; optionId: string }> {
  try {
    return await db.transaction(async (tx) => {
      const row = await lockAttribute(tx, attributeId, expectedVersion);
      assertSelect(row);
      const [last] = await tx
        .select({ position: attributeOptions.position })
        .from(attributeOptions)
        .where(eq(attributeOptions.attributeId, attributeId))
        .orderBy(sql`${attributeOptions.position} DESC`)
        .limit(1);
      const [option] = await tx
        .insert(attributeOptions)
        .values({
          attributeId,
          code: body.code,
          position: last ? last.position + 1 : 0,
        })
        .returning();
      if (!option) throw new Error('option insert returned no row');
      await writeLabels(tx, option.id, {
        az: body.translations.az,
        ...(body.translations.en ? { en: body.translations.en } : {}),
      });
      await touch(tx, attributeId);
      const attribute = await loadInTx(tx, attributeId);
      const created = attribute.options.find((o) => o.id === option.id);
      await writeAudit(tx, {
        actor: { type: 'staff', id: actor.userId },
        permission: 'catalog.write',
        action: 'attribute_option.create',
        entityType: 'attribute_option',
        entityId: option.id,
        after: { attributeId, ...(created ? optionSnapshot(created) : {}) },
        request: req,
      });
      return { attribute, optionId: option.id };
    });
  } catch (error) {
    throw mapAttributeError(error) ?? error;
  }
}

export async function updateOption(
  db: Db,
  req: AuthRequest,
  actor: StaffPrincipal,
  attributeId: string,
  optionId: string,
  expectedVersion: number,
  patch: OptionPatchBody,
): Promise<AttributeDto> {
  try {
    return await db.transaction(async (tx) => {
      await lockAttribute(tx, attributeId, expectedVersion);
      const before = (await loadInTx(tx, attributeId)).options.find((o) => o.id === optionId);
      if (!before) throw notFound();
      if (patch.code !== undefined && patch.code !== before.code) {
        await tx
          .update(attributeOptions)
          .set({ code: patch.code })
          .where(eq(attributeOptions.id, optionId));
      }
      if (patch.translations) await writeLabels(tx, optionId, patch.translations);
      await touch(tx, attributeId);
      const attribute = await loadInTx(tx, attributeId);
      const after = attribute.options.find((o) => o.id === optionId);
      await writeAudit(tx, {
        actor: { type: 'staff', id: actor.userId },
        permission: 'catalog.write',
        action: 'attribute_option.update',
        entityType: 'attribute_option',
        entityId: optionId,
        before: { attributeId, ...optionSnapshot(before) },
        after: { attributeId, ...(after ? optionSnapshot(after) : {}) },
        request: req,
      });
      return attribute;
    });
  } catch (error) {
    throw mapAttributeError(error) ?? error;
  }
}

export async function deleteOption(
  db: Db,
  req: AuthRequest,
  actor: StaffPrincipal,
  attributeId: string,
  optionId: string,
  expectedVersion: number,
): Promise<AttributeDto> {
  try {
    return await db.transaction(async (tx) => {
      await lockAttribute(tx, attributeId, expectedVersion);
      const before = (await loadInTx(tx, attributeId)).options.find((o) => o.id === optionId);
      if (!before) throw notFound();
      await tx.delete(attributeOptions).where(eq(attributeOptions.id, optionId));
      await touch(tx, attributeId);
      await writeAudit(tx, {
        actor: { type: 'staff', id: actor.userId },
        permission: 'catalog.write',
        action: 'attribute_option.delete',
        entityType: 'attribute_option',
        entityId: optionId,
        before: { attributeId, ...optionSnapshot(before) },
        request: req,
      });
      return loadInTx(tx, attributeId);
    });
  } catch (error) {
    if (isForeignKeyViolation(error)) {
      throw inUse('/params/optionId', 'The option is used by products and cannot be deleted.');
    }
    throw error;
  }
}

export async function reorderOptions(
  db: Db,
  req: AuthRequest,
  actor: StaffPrincipal,
  attributeId: string,
  expectedVersion: number,
  body: OptionOrderBody,
): Promise<AttributeDto> {
  return db.transaction(async (tx) => {
    const row = await lockAttribute(tx, attributeId, expectedVersion);
    assertSelect(row);
    const current = await tx
      .select()
      .from(attributeOptions)
      .where(eq(attributeOptions.attributeId, attributeId))
      .orderBy(asc(attributeOptions.position), asc(attributeOptions.id))
      .for('update');
    const wanted = body.optionIds;
    const known = new Set(current.map((o) => o.id));
    if (
      new Set(wanted).size !== wanted.length ||
      wanted.length !== current.length ||
      !wanted.every((w) => known.has(w))
    ) {
      throw fieldError(
        '/body/optionIds',
        'options-mismatch',
        'The list must contain every option of the attribute exactly once.',
      );
    }
    const byId = new Map(current.map((o) => [o.id, o]));
    for (const [position, optionId] of wanted.entries()) {
      if (byId.get(optionId)?.position !== position) {
        await tx
          .update(attributeOptions)
          .set({ position })
          .where(eq(attributeOptions.id, optionId));
      }
    }
    await touch(tx, attributeId);
    await writeAudit(tx, {
      actor: { type: 'staff', id: actor.userId },
      permission: 'catalog.write',
      action: 'attribute_option.reorder',
      entityType: 'attribute',
      entityId: attributeId,
      before: { optionIds: current.map((o) => o.id) },
      after: { optionIds: wanted },
      request: req,
    });
    return loadInTx(tx, attributeId);
  });
}
