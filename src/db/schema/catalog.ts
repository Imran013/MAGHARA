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
import { mediaAssets } from './media';
import { locales } from './platform';
import { citext, tstz } from './types';

const id = () =>
  uuid()
    .primaryKey()
    .default(sql`uuidv7()`);

/** Slug rule (schema.md conventions): lowercase words joined by single hyphens, at most 80 chars. */
const slugOk = (col: unknown) => sql`${col} ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND length(${col}) <= 80`;

/** Category tree: no cycles, depth <= 4 (trigger `categories_tree_guard`, custom migration). Owner: catalog. */
export const categories = pgTable(
  'categories',
  {
    id: id(),
    parentId: uuid('parent_id'),
    position: integer().notNull().default(0),
    status: text().notNull().default('draft'),
    imageMediaId: uuid('image_media_id'),
    // ADR-022 section 4: age restriction flags; the effective value is computed up the tree (view).
    ageRestricted: boolean('age_restricted').notNull().default(false),
    restrictedSalesEnabled: boolean('restricted_sales_enabled').notNull().default(false),
    isDemo: boolean('is_demo').notNull().default(false),
    version: integer().notNull().default(1),
    createdAt: tstz('created_at').notNull().defaultNow(),
    updatedAt: tstz('updated_at').notNull().defaultNow(),
  },
  (t) => [
    foreignKey({
      name: 'categories_parent_id_fk',
      columns: [t.parentId],
      foreignColumns: [t.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'categories_image_media_id_fk',
      columns: [t.imageMediaId],
      foreignColumns: [mediaAssets.id],
    }).onDelete('set null'),
    check('categories_parent_not_self_ck', sql`${t.parentId} IS DISTINCT FROM ${t.id}`),
    check('categories_status_ck', sql`${t.status} IN ('draft','published')`),
    check(
      'categories_restricted_sales_ck',
      sql`${t.ageRestricted} OR NOT ${t.restrictedSalesEnabled}`,
    ),
    index('categories_parent_idx').on(t.parentId, t.position),
    index('categories_image_media_idx')
      .on(t.imageMediaId)
      .where(sql`${t.imageMediaId} IS NOT NULL`),
  ],
);

/**
 * Category names/slugs per locale. Slugs claim a row in `slug_registry` (trigger `claim_slug`) and
 * reference it through the composite FK added in the custom migration.
 */
export const categoryTranslations = pgTable(
  'category_translations',
  {
    categoryId: uuid('category_id').notNull(),
    locale: text().notNull(),
    name: text().notNull(),
    slug: text().notNull(),
    description: text(),
    seoTitle: text('seo_title'),
    seoDescription: text('seo_description'),
    // App-normalised name (normalizeAz); filled by the repository.
    searchName: text('search_name').notNull(),
    slugEntityType: text('slug_entity_type')
      .notNull()
      .generatedAlwaysAs(sql`'category'::text`),
  },
  (t) => [
    primaryKey({ name: 'category_translations_pk', columns: [t.categoryId, t.locale] }),
    foreignKey({
      name: 'category_translations_category_id_fk',
      columns: [t.categoryId],
      foreignColumns: [categories.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'category_translations_locale_fk',
      columns: [t.locale],
      foreignColumns: [locales.code],
    }).onDelete('restrict'),
    unique('category_translations_locale_slug_uq').on(t.locale, t.slug),
    check('category_translations_slug_ck', slugOk(t.slug)),
    check('category_translations_name_ck', sql`char_length(${t.name}) BETWEEN 1 AND 120`),
    check('category_translations_description_ck', sql`char_length(${t.description}) <= 2000`),
    check('category_translations_seo_title_ck', sql`char_length(${t.seoTitle}) <= 70`),
    check('category_translations_seo_description_ck', sql`char_length(${t.seoDescription}) <= 200`),
    index('category_translations_locale_idx').on(t.locale),
  ],
);

/** Filterable/descriptive product attributes (M2). Owner: catalog. */
export const attributes = pgTable(
  'attributes',
  {
    id: id(),
    code: citext().notNull(),
    type: text().notNull(),
    unit: text(),
    isFilterable: boolean('is_filterable').notNull().default(false),
    isDiscovery: boolean('is_discovery').notNull().default(false),
    showOnPdp: boolean('show_on_pdp').notNull().default(false),
    isVariantAxis: boolean('is_variant_axis').notNull().default(false),
    position: integer().notNull().default(0),
    isDemo: boolean('is_demo').notNull().default(false),
    version: integer().notNull().default(1),
    createdAt: tstz('created_at').notNull().defaultNow(),
    updatedAt: tstz('updated_at').notNull().defaultNow(),
  },
  (t) => [
    unique('attributes_code_uq').on(t.code),
    // Target of the composite FK from product_attribute_values (MG-085).
    unique('attributes_id_type_axis_uq').on(t.id, t.type, t.isVariantAxis),
    check('attributes_code_ck', sql`${t.code} ~ '^[a-z][a-z0-9_]{1,40}$'`),
    check(
      'attributes_type_ck',
      sql`${t.type} IN ('single_select','multi_select','number','boolean','text')`,
    ),
    check(
      'attributes_unit_ck',
      sql`${t.unit} IS NULL OR (${t.type} = 'number' AND char_length(${t.unit}) BETWEEN 1 AND 20)`,
    ),
    check('attributes_variant_axis_ck', sql`NOT ${t.isVariantAxis} OR ${t.type} = 'single_select'`),
    check(
      'attributes_text_not_filterable_ck',
      sql`NOT (${t.isFilterable} OR ${t.isDiscovery}) OR ${t.type} <> 'text'`,
    ),
  ],
);

export const attributeTranslations = pgTable(
  'attribute_translations',
  {
    attributeId: uuid('attribute_id').notNull(),
    locale: text().notNull(),
    name: text().notNull(),
  },
  (t) => [
    primaryKey({ name: 'attribute_translations_pk', columns: [t.attributeId, t.locale] }),
    foreignKey({
      name: 'attribute_translations_attribute_id_fk',
      columns: [t.attributeId],
      foreignColumns: [attributes.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'attribute_translations_locale_fk',
      columns: [t.locale],
      foreignColumns: [locales.code],
    }).onDelete('restrict'),
    check('attribute_translations_name_ck', sql`char_length(${t.name}) BETWEEN 1 AND 80`),
    index('attribute_translations_locale_idx').on(t.locale),
  ],
);

/** Options of select-type attributes. Deleting an option or attribute in use is blocked by RESTRICT FKs from values (MG-085). */
export const attributeOptions = pgTable(
  'attribute_options',
  {
    id: id(),
    attributeId: uuid('attribute_id').notNull(),
    code: citext().notNull(),
    position: integer().notNull().default(0),
  },
  (t) => [
    foreignKey({
      name: 'attribute_options_attribute_id_fk',
      columns: [t.attributeId],
      foreignColumns: [attributes.id],
    }).onDelete('cascade'),
    unique('attribute_options_attribute_code_uq').on(t.attributeId, t.code),
    // Target of the composite FK (option_id, attribute_id) from product_attribute_values (MG-085).
    unique('attribute_options_id_attribute_uq').on(t.id, t.attributeId),
    check('attribute_options_code_ck', sql`${t.code} ~ '^[a-z0-9][a-z0-9_-]{0,60}$'`),
    index('attribute_options_attribute_position_idx').on(t.attributeId, t.position),
  ],
);

export const attributeOptionTranslations = pgTable(
  'attribute_option_translations',
  {
    optionId: uuid('option_id').notNull(),
    locale: text().notNull(),
    label: text().notNull(),
  },
  (t) => [
    primaryKey({ name: 'attribute_option_translations_pk', columns: [t.optionId, t.locale] }),
    foreignKey({
      name: 'attribute_option_translations_option_id_fk',
      columns: [t.optionId],
      foreignColumns: [attributeOptions.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'attribute_option_translations_locale_fk',
      columns: [t.locale],
      foreignColumns: [locales.code],
    }).onDelete('restrict'),
    check('attribute_option_translations_label_ck', sql`char_length(${t.label}) BETWEEN 1 AND 80`),
    index('attribute_option_translations_locale_idx').on(t.locale),
  ],
);

/** Product brands (ADR-022 section 2.2). Proper nouns, not translated, own slug namespace (no registry entry). */
export const brands = pgTable(
  'brands',
  {
    id: id(),
    name: citext().notNull(),
    slug: text().notNull(),
    isDemo: boolean('is_demo').notNull().default(false),
    version: integer().notNull().default(1),
    createdAt: tstz('created_at').notNull().defaultNow(),
    updatedAt: tstz('updated_at').notNull().defaultNow(),
  },
  (t) => [
    unique('brands_name_uq').on(t.name),
    unique('brands_slug_uq').on(t.slug),
    check('brands_name_ck', sql`char_length(${t.name}) BETWEEN 1 AND 80`),
    check('brands_slug_ck', slugOk(t.slug)),
  ],
);

/**
 * Slug registry (schema.md section 5.2, ADR-022 section 1.3): one row per claimed (entity type, slug),
 * live or retired. The primary key is the cross-locale uniqueness arbiter.
 * TODO(MG-085): add FK product_id -> products(id) ON DELETE CASCADE.
 * TODO(M9): add FK page_id -> content_pages(id) ON DELETE CASCADE.
 */
export const slugRegistry = pgTable(
  'slug_registry',
  {
    entityType: text('entity_type').notNull(),
    slug: text().notNull(),
    productId: uuid('product_id'),
    categoryId: uuid('category_id'),
    pageId: uuid('page_id'),
    entityId: uuid('entity_id').generatedAlwaysAs(sql`COALESCE(product_id, category_id, page_id)`),
    createdAt: tstz('created_at').notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ name: 'slug_registry_entity_type_slug_uq', columns: [t.entityType, t.slug] }),
    unique('slug_registry_entity_type_slug_entity_uq').on(t.entityType, t.slug, t.entityId),
    foreignKey({
      name: 'slug_registry_category_id_fk',
      columns: [t.categoryId],
      foreignColumns: [categories.id],
    }).onDelete('cascade'),
    check('slug_registry_entity_type_ck', sql`${t.entityType} IN ('product','category','page')`),
    check('slug_registry_slug_ck', slugOk(t.slug)),
    check(
      'slug_registry_one_entity_ck',
      sql`num_nonnulls(${t.productId}, ${t.categoryId}, ${t.pageId}) = 1`,
    ),
    check(
      'slug_registry_entity_type_match_ck',
      sql`(${t.entityType} = 'product') = (${t.productId} IS NOT NULL) AND (${t.entityType} = 'category') = (${t.categoryId} IS NOT NULL) AND (${t.entityType} = 'page') = (${t.pageId} IS NOT NULL)`,
    ),
    index('slug_registry_entity_idx').on(t.entityId),
  ],
);

/**
 * Permanent redirects from retired slugs. Every redirect slug stays claimed in `slug_registry`
 * (composite FK). TODO(MG-085): FK product_id -> products; TODO(M9): FK page_id -> content_pages.
 */
export const slugRedirects = pgTable(
  'slug_redirects',
  {
    id: id(),
    entityType: text('entity_type').notNull(),
    locale: text().notNull(),
    oldSlug: text('old_slug').notNull(),
    productId: uuid('product_id'),
    categoryId: uuid('category_id'),
    pageId: uuid('page_id'),
    entityId: uuid('entity_id').generatedAlwaysAs(sql`COALESCE(product_id, category_id, page_id)`),
    createdAt: tstz('created_at').notNull().defaultNow(),
  },
  (t) => [
    unique('slug_redirects_entity_type_locale_old_slug_uq').on(t.entityType, t.locale, t.oldSlug),
    foreignKey({
      name: 'slug_redirects_locale_fk',
      columns: [t.locale],
      foreignColumns: [locales.code],
    }).onDelete('restrict'),
    foreignKey({
      name: 'slug_redirects_category_id_fk',
      columns: [t.categoryId],
      foreignColumns: [categories.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'slug_redirects_registry_fk',
      columns: [t.entityType, t.oldSlug, t.entityId],
      foreignColumns: [slugRegistry.entityType, slugRegistry.slug, slugRegistry.entityId],
    }).onDelete('cascade'),
    check('slug_redirects_entity_type_ck', sql`${t.entityType} IN ('product','category','page')`),
    check('slug_redirects_old_slug_ck', slugOk(t.oldSlug)),
    check(
      'slug_redirects_one_entity_ck',
      sql`num_nonnulls(${t.productId}, ${t.categoryId}, ${t.pageId}) = 1`,
    ),
    check(
      'slug_redirects_entity_type_match_ck',
      sql`(${t.entityType} = 'product') = (${t.productId} IS NOT NULL) AND (${t.entityType} = 'category') = (${t.categoryId} IS NOT NULL) AND (${t.entityType} = 'page') = (${t.pageId} IS NOT NULL)`,
    ),
    index('slug_redirects_locale_idx').on(t.locale),
    index('slug_redirects_category_idx')
      .on(t.categoryId)
      .where(sql`${t.categoryId} IS NOT NULL`),
    index('slug_redirects_registry_idx').on(t.entityType, t.oldSlug, t.entityId),
  ],
);
