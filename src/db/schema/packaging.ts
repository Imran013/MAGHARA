import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  foreignKey,
  index,
  integer,
  pgTable,
  primaryKey,
  text,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import { productVariants, products } from './catalog';
import { mediaAssets } from './media';
import { moneyMinor } from './money';
import { locales } from './platform';
import { citext, tstz } from './types';

const id = () =>
  uuid()
    .primaryKey()
    .default(sql`uuidv7()`);

/**
 * Packaging options (schema.md section 7, M4): the box/wrapping a gift box or custom box ships in.
 * Stock lives in `inventory_items.packaging_option_id`. Owner: catalog.
 */
export const packagingOptions = pgTable(
  'packaging_options',
  {
    id: id(),
    sku: citext().notNull(),
    capacitySlots: integer('capacity_slots').notNull(),
    priceMinor: moneyMinor('price_minor').notNull(),
    status: text().notNull().default('draft'),
    builderVisible: boolean('builder_visible').notNull().default(false),
    position: integer().notNull().default(0),
    primaryMediaId: uuid('primary_media_id'),
    isDemo: boolean('is_demo').notNull().default(false),
    version: integer().notNull().default(1),
    createdAt: tstz('created_at').notNull().defaultNow(),
    updatedAt: tstz('updated_at').notNull().defaultNow(),
  },
  (t) => [
    unique('packaging_options_sku_uq').on(t.sku),
    foreignKey({
      name: 'packaging_options_primary_media_id_fk',
      columns: [t.primaryMediaId],
      foreignColumns: [mediaAssets.id],
    }).onDelete('set null'),
    check('packaging_options_sku_ck', sql`${t.sku} ~ '^[A-Za-z0-9._-]{2,40}$'`),
    check('packaging_options_capacity_slots_ck', sql`${t.capacitySlots} BETWEEN 1 AND 100`),
    check('packaging_options_status_ck', sql`${t.status} IN ('draft','active','archived')`),
    check(
      'packaging_options_builder_visible_ck',
      sql`NOT ${t.builderVisible} OR ${t.status} = 'active'`,
    ),
    // Builder listing: visible options in display order.
    index('packaging_options_builder_idx')
      .on(t.position, t.id)
      .where(sql`${t.builderVisible}`),
    // FK column: SET NULL on media delete.
    index('packaging_options_primary_media_idx')
      .on(t.primaryMediaId)
      .where(sql`${t.primaryMediaId} IS NOT NULL`),
  ],
);

export const packagingOptionTranslations = pgTable(
  'packaging_option_translations',
  {
    packagingOptionId: uuid('packaging_option_id').notNull(),
    locale: text().notNull(),
    name: text().notNull(),
    description: text(),
  },
  (t) => [
    primaryKey({
      name: 'packaging_option_translations_pk',
      columns: [t.packagingOptionId, t.locale],
    }),
    foreignKey({
      name: 'packaging_option_translations_packaging_option_id_fk',
      columns: [t.packagingOptionId],
      foreignColumns: [packagingOptions.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'packaging_option_translations_locale_fk',
      columns: [t.locale],
      foreignColumns: [locales.code],
    }).onDelete('restrict'),
    check('packaging_option_translations_name_ck', sql`char_length(${t.name}) BETWEEN 1 AND 120`),
    check(
      'packaging_option_translations_description_ck',
      sql`char_length(${t.description}) <= 1000`,
    ),
    index('packaging_option_translations_locale_idx').on(t.locale),
  ],
);

export const packagingMedia = pgTable(
  'packaging_media',
  {
    packagingOptionId: uuid('packaging_option_id').notNull(),
    mediaId: uuid('media_id').notNull(),
    position: integer().notNull().default(0),
  },
  (t) => [
    primaryKey({ name: 'packaging_media_pk', columns: [t.packagingOptionId, t.mediaId] }),
    foreignKey({
      name: 'packaging_media_packaging_option_id_fk',
      columns: [t.packagingOptionId],
      foreignColumns: [packagingOptions.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'packaging_media_media_id_fk',
      columns: [t.mediaId],
      foreignColumns: [mediaAssets.id],
    }).onDelete('restrict'),
    index('packaging_media_option_position_idx').on(t.packagingOptionId, t.position),
    index('packaging_media_media_idx').on(t.mediaId),
  ],
);

/**
 * Curated gift box = product of kind `gift_box` + one packaging option. The generated `product_kind`
 * pins the composite FK so only gift-box products can have a composition.
 */
export const giftBoxCompositions = pgTable(
  'gift_box_compositions',
  {
    productId: uuid('product_id').primaryKey(),
    productKind: text('product_kind').generatedAlwaysAs(sql`'gift_box'::text`),
    packagingOptionId: uuid('packaging_option_id').notNull(),
    createdAt: tstz('created_at').notNull().defaultNow(),
    updatedAt: tstz('updated_at').notNull().defaultNow(),
  },
  (t) => [
    foreignKey({
      name: 'gift_box_compositions_product_fk',
      columns: [t.productId, t.productKind],
      foreignColumns: [products.id, products.kind],
    }).onDelete('cascade'),
    foreignKey({
      name: 'gift_box_compositions_packaging_option_id_fk',
      columns: [t.packagingOptionId],
      foreignColumns: [packagingOptions.id],
    }).onDelete('restrict'),
    // FK column: RESTRICT check on packaging delete.
    index('gift_box_compositions_packaging_idx').on(t.packagingOptionId),
  ],
);

/** Contents of a curated gift box. Only standard variants (generated `variant_kind` + composite FK): no nested boxes. */
export const giftBoxComponents = pgTable(
  'gift_box_components',
  {
    id: id(),
    productId: uuid('product_id').notNull(),
    variantId: uuid('variant_id').notNull(),
    variantKind: text('variant_kind').generatedAlwaysAs(sql`'standard'::text`),
    quantity: integer().notNull(),
  },
  (t) => [
    unique('gift_box_components_product_variant_uq').on(t.productId, t.variantId),
    foreignKey({
      name: 'gift_box_components_product_id_fk',
      columns: [t.productId],
      foreignColumns: [giftBoxCompositions.productId],
    }).onDelete('cascade'),
    foreignKey({
      name: 'gift_box_components_variant_fk',
      columns: [t.variantId, t.variantKind],
      foreignColumns: [productVariants.id, productVariants.productKind],
    }).onDelete('restrict'),
    check('gift_box_components_quantity_ck', sql`${t.quantity} BETWEEN 1 AND 100`),
    // FK column: RESTRICT check on variant delete and "which boxes contain this variant".
    index('gift_box_components_variant_idx').on(t.variantId),
  ],
);
