import 'server-only';
import { and, eq, inArray, isNull, isNotNull } from 'drizzle-orm';
import {
  attributeOptions,
  attributes,
  productAttributeValues,
  productAttributeValueTexts,
} from '@/db/schema';
import type {
  AttributeValueInput,
  AttributeValuesInput,
  ProductAttributeValueDto,
} from '@/contracts/catalog-products';
import type { AttributeType } from '@/contracts/catalog-attributes';
import type { Db } from '../context';
import { sanitizeText } from '../shared';
import { fieldError } from './shared';

type AttrRow = typeof attributes.$inferSelect;

const clean = (v: string) => sanitizeText(v).trim();

async function loadAttributes(tx: Db, ids: readonly string[], base: string) {
  if (ids.length === 0) return new Map<string, AttrRow>();
  const rows = await tx
    .select()
    .from(attributes)
    .where(inArray(attributes.id, [...ids]));
  const byId = new Map(rows.map((r) => [r.id, r]));
  for (const id of ids) {
    if (!byId.has(id)) {
      throw fieldError(`${base}/${id}`, 'unknown-attribute', 'The attribute does not exist.');
    }
  }
  return byId;
}

/** Every option id must belong to the attribute (the composite FK would otherwise raise a 500). */
async function assertOptions(
  tx: Db,
  attributeId: string,
  optionIds: readonly string[],
  at: string,
) {
  const unique = [...new Set(optionIds)];
  const rows = await tx
    .select({ id: attributeOptions.id })
    .from(attributeOptions)
    .where(
      and(eq(attributeOptions.attributeId, attributeId), inArray(attributeOptions.id, unique)),
    );
  if (rows.length !== unique.length) {
    throw fieldError(at, 'invalid-option', 'An option does not belong to this attribute.');
  }
}

const mismatch = (at: string) =>
  fieldError(at, 'type-mismatch', 'The value does not match the attribute type.');

/**
 * Replace-set per key for product-level values (`variant_id` NULL): a key replaces that attribute's
 * values, `null` removes them. Axis attributes are variant-level and rejected here.
 */
export async function replaceProductValues(
  tx: Db,
  productId: string,
  input: AttributeValuesInput,
  base = '/body/attributeValues',
): Promise<void> {
  const ids = Object.keys(input);
  const attrs = await loadAttributes(tx, ids, base);
  for (const attributeId of ids) {
    const attr = attrs.get(attributeId);
    const value = input[attributeId];
    if (!attr || value === undefined) continue;
    const at = `${base}/${attributeId}`;
    if (attr.isVariantAxis) {
      throw fieldError(at, 'axis-attribute', 'A variant-axis attribute is set on variants.');
    }
    if (value !== null) await assertShape(tx, attr, value, at);
    await tx
      .delete(productAttributeValues)
      .where(
        and(
          eq(productAttributeValues.productId, productId),
          isNull(productAttributeValues.variantId),
          eq(productAttributeValues.attributeId, attributeId),
        ),
      );
    if (value === null) continue;
    await insertValue(tx, productId, attr, value);
  }
}

async function assertShape(tx: Db, attr: AttrRow, value: AttributeValueInput, at: string) {
  const type = attr.type as AttributeType;
  if (type === 'single_select' || type === 'multi_select') {
    if (!('optionIds' in value)) throw mismatch(at);
    if (type === 'single_select' && new Set(value.optionIds).size !== 1) {
      throw fieldError(at, 'single-option', 'A single-select attribute takes exactly one option.');
    }
    await assertOptions(tx, attr.id, value.optionIds, at);
    return;
  }
  if (type === 'number' && !('number' in value)) throw mismatch(at);
  if (type === 'boolean' && !('boolean' in value)) throw mismatch(at);
  if (type === 'text' && !('text' in value)) throw mismatch(at);
}

async function insertValue(tx: Db, productId: string, attr: AttrRow, value: AttributeValueInput) {
  const base = {
    productId,
    attributeId: attr.id,
    attributeType: attr.type,
    attributeIsVariantAxis: false,
  };
  if ('optionIds' in value) {
    await tx
      .insert(productAttributeValues)
      .values([...new Set(value.optionIds)].map((optionId) => ({ ...base, optionId })));
  } else if ('number' in value) {
    await tx
      .insert(productAttributeValues)
      .values({ ...base, valueNumber: value.number.toFixed(4) });
  } else if ('boolean' in value) {
    await tx.insert(productAttributeValues).values({ ...base, valueBoolean: value.boolean });
  } else {
    const [row] = await tx
      .insert(productAttributeValues)
      .values(base)
      .returning({ id: productAttributeValues.id });
    if (!row) throw new Error('attribute value insert returned no row');
    const texts = [{ valueId: row.id, locale: 'az', text: clean(value.text.az) }];
    if (value.text.en) texts.push({ valueId: row.id, locale: 'en', text: clean(value.text.en) });
    await tx.insert(productAttributeValueTexts).values(texts);
  }
}

/** Product-level values, one entry per attribute (select values list every chosen option). */
export async function readProductValues(
  db: Db,
  productId: string,
): Promise<ProductAttributeValueDto[]> {
  const rows = await db
    .select()
    .from(productAttributeValues)
    .where(
      and(
        eq(productAttributeValues.productId, productId),
        isNull(productAttributeValues.variantId),
      ),
    );
  if (rows.length === 0) return [];
  const textRows = await db
    .select()
    .from(productAttributeValueTexts)
    .where(
      inArray(
        productAttributeValueTexts.valueId,
        rows.map((r) => r.id),
      ),
    );
  const out = new Map<string, ProductAttributeValueDto & { optionIds: string[] }>();
  for (const r of rows) {
    const entry =
      out.get(r.attributeId) ??
      ({
        attributeId: r.attributeId,
        type: r.attributeType as AttributeType,
        optionIds: [],
        number: null,
        boolean: null,
        text: null,
      } satisfies ProductAttributeValueDto);
    if (r.optionId) entry.optionIds.push(r.optionId);
    const mutable = entry as { number: number | null; boolean: boolean | null; text: unknown };
    if (r.valueNumber !== null) mutable.number = Number(r.valueNumber);
    if (r.valueBoolean !== null) mutable.boolean = r.valueBoolean;
    if (r.attributeType === 'text') {
      const mine = textRows.filter((t) => t.valueId === r.id);
      const az = mine.find((t) => t.locale === 'az')?.text;
      if (az !== undefined) {
        mutable.text = { az, en: mine.find((t) => t.locale === 'en')?.text ?? null };
      }
    }
    out.set(r.attributeId, entry);
  }
  return [...out.values()]
    .map((v) => ({ ...v, optionIds: [...v.optionIds].sort() }))
    .sort((a, b) => a.attributeId.localeCompare(b.attributeId));
}

// ---- Variant axes ----------------------------------------------------------------------------

/** attribute id -> option id for each variant. */
export async function readAxisValues(
  db: Db,
  variantIds: readonly string[],
): Promise<Map<string, Record<string, string>>> {
  const out = new Map<string, Record<string, string>>();
  if (variantIds.length === 0) return out;
  const rows = await db
    .select({
      variantId: productAttributeValues.variantId,
      attributeId: productAttributeValues.attributeId,
      optionId: productAttributeValues.optionId,
    })
    .from(productAttributeValues)
    .where(
      and(
        inArray(productAttributeValues.variantId, [...variantIds]),
        isNotNull(productAttributeValues.optionId),
      ),
    );
  for (const r of rows) {
    if (!r.variantId || !r.optionId) continue;
    const entry = out.get(r.variantId) ?? {};
    entry[r.attributeId] = r.optionId;
    out.set(r.variantId, entry);
  }
  return out;
}

/** Sets or (`null`) removes the axis values of one variant; only variant-axis attributes are allowed. */
export async function replaceVariantAxis(
  tx: Db,
  productId: string,
  variantId: string,
  input: Readonly<Record<string, string | null>>,
  base = '/body/axisValues',
): Promise<void> {
  const ids = Object.keys(input);
  const attrs = await loadAttributes(tx, ids, base);
  for (const attributeId of ids) {
    const attr = attrs.get(attributeId);
    const optionId = input[attributeId];
    if (!attr || optionId === undefined) continue;
    const at = `${base}/${attributeId}`;
    if (!attr.isVariantAxis) {
      throw fieldError(
        at,
        'not-axis-attribute',
        'Only variant-axis attributes are set on variants.',
      );
    }
    if (optionId !== null) await assertOptions(tx, attributeId, [optionId], at);
    await tx
      .delete(productAttributeValues)
      .where(
        and(
          eq(productAttributeValues.variantId, variantId),
          eq(productAttributeValues.attributeId, attributeId),
        ),
      );
    if (optionId === null) continue;
    await tx.insert(productAttributeValues).values({
      productId,
      variantId,
      attributeId,
      attributeType: attr.type,
      attributeIsVariantAxis: true,
      optionId,
    });
  }
}
