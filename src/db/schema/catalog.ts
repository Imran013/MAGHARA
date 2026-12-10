import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  customType,
  foreignKey,
  index,
  integer,
  numeric,
  pgTable,
  primaryKey,
  text,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { mediaAssets } from './media';
import { moneyMinor } from './money';
import { locales } from './platform';
import { citext, tstz } from './types';

/** tsvector (generated search column, read-only from the app). */
const tsvector = customType<{ data: string }>({ dataType: () => 'tsvector' });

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
    // Target of the composite FK from product_attribute_values (MG-092).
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

/** Options of select-type attributes. Deleting an option or attribute in use is blocked by RESTRICT FKs from values (MG-092). */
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
    // Target of the composite FK (option_id, attribute_id) from product_attribute_values (MG-092).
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
 * product_id -> products(id) ON DELETE CASCADE (MG-092).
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
    foreignKey({
      name: 'slug_registry_product_id_fk',
      columns: [t.productId],
      foreignColumns: [products.id],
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
 * (composite FK). product_id -> products (MG-092); TODO(M9): FK page_id -> content_pages.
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
      name: 'slug_redirects_product_id_fk',
      columns: [t.productId],
      foreignColumns: [products.id],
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
    index('slug_redirects_product_idx')
      .on(t.productId)
      .where(sql`${t.productId} IS NOT NULL`),
    index('slug_redirects_category_idx')
      .on(t.categoryId)
      .where(sql`${t.categoryId} IS NOT NULL`),
    index('slug_redirects_registry_idx').on(t.entityType, t.oldSlug, t.entityId),
  ],
);

/**
 * Products (schema.md section 5, ADR-022). Custom SQL (0010): immutable `kind`, deferrable primary-category FK
 * into product_categories, publish guard, price_from/to maintenance. Owner: catalog.
 */
export const products = pgTable(
  'products',
  {
    id: id(),
    kind: text().notNull(),
    status: text().notNull().default('draft'),
    primaryCategoryId: uuid('primary_category_id'),
    boxEligible: boolean('box_eligible').notNull().default(false),
    soldSeparately: boolean('sold_separately').notNull().default(true),
    brandId: uuid('brand_id'),
    featured: boolean().notNull().default(false),
    publishedAt: tstz('published_at'),
    priceFromMinor: moneyMinor('price_from_minor'),
    priceToMinor: moneyMinor('price_to_minor'),
    isDemo: boolean('is_demo').notNull().default(false),
    version: integer().notNull().default(1),
    createdAt: tstz('created_at').notNull().defaultNow(),
    updatedAt: tstz('updated_at').notNull().defaultNow(),
  },
  (t) => [
    unique('products_id_kind_uq').on(t.id, t.kind),
    foreignKey({
      name: 'products_primary_category_id_fk',
      columns: [t.primaryCategoryId],
      foreignColumns: [categories.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'products_brand_id_fk',
      columns: [t.brandId],
      foreignColumns: [brands.id],
    }).onDelete('restrict'),
    check('products_kind_ck', sql`${t.kind} IN ('standard','gift_box')`),
    check('products_status_ck', sql`${t.status} IN ('draft','published','archived')`),
    check(
      'products_primary_category_ck',
      sql`${t.status} = 'draft' OR ${t.primaryCategoryId} IS NOT NULL`,
    ),
    check('products_box_eligible_ck', sql`NOT ${t.boxEligible} OR ${t.kind} = 'standard'`),
    check(
      'products_sold_separately_or_box_eligible_ck',
      sql`${t.soldSeparately} OR ${t.boxEligible}`,
    ),
    check(
      'products_gift_box_sold_separately_ck',
      sql`${t.kind} <> 'gift_box' OR ${t.soldSeparately}`,
    ),
    check(
      'products_published_at_ck',
      sql`(${t.status} = 'published') = (${t.publishedAt} IS NOT NULL) OR ${t.status} = 'archived'`,
    ),
    check('products_price_range_ck', sql`${t.priceToMinor} >= ${t.priceFromMinor}`),
    // Q-LIST-1
    index('products_published_idx')
      .on(t.publishedAt.desc(), t.id.desc())
      .where(sql`${t.status} = 'published'`),
    // Q-LIST-2
    index('products_kind_price_idx')
      .on(t.kind, t.priceFromMinor, t.id)
      .where(sql`${t.status} = 'published'`),
    // Q-LIST-3
    index('products_kind_published_idx')
      .on(t.kind, t.publishedAt.desc(), t.id.desc())
      .where(sql`${t.status} = 'published'`),
    // Q-LIST-10
    index('products_box_eligible_idx')
      .on(t.publishedAt.desc(), t.id.desc())
      .where(sql`${t.status} = 'published' AND ${t.boxEligible}`),
    // Q-LIST-11 (also the RESTRICT check on brand delete)
    index('products_brand_idx')
      .on(t.brandId)
      .where(sql`${t.brandId} IS NOT NULL`),
    // Q-ADM-1
    index('products_status_updated_idx').on(t.status, t.updatedAt.desc(), t.id.desc()),
    // FK column: RESTRICT check on category delete.
    index('products_primary_category_idx')
      .on(t.primaryCategoryId)
      .where(sql`${t.primaryCategoryId} IS NOT NULL`),
  ],
);

/**
 * Product names/slugs per locale plus the search document (ADR-007; written only by buildSearchDocument()).
 * Slugs claim a row in `slug_registry` (trigger `claim_slug`) through the composite FK added in 0010.
 * The two search GIN indexes are built in M3.
 */
export const productTranslations = pgTable(
  'product_translations',
  {
    productId: uuid('product_id').notNull(),
    locale: text().notNull(),
    name: text().notNull(),
    slug: text().notNull(),
    description: text(),
    seoTitle: text('seo_title'),
    seoDescription: text('seo_description'),
    searchName: text('search_name').notNull().default(''),
    searchText: text('search_text').notNull().default(''),
    searchVector: tsvector('search_vector').generatedAlwaysAs(
      sql`to_tsvector('simple'::regconfig, search_text)`,
    ),
    slugEntityType: text('slug_entity_type')
      .notNull()
      .generatedAlwaysAs(sql`'product'::text`),
  },
  (t) => [
    primaryKey({ name: 'product_translations_pk', columns: [t.productId, t.locale] }),
    foreignKey({
      name: 'product_translations_product_id_fk',
      columns: [t.productId],
      foreignColumns: [products.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'product_translations_locale_fk',
      columns: [t.locale],
      foreignColumns: [locales.code],
    }).onDelete('restrict'),
    unique('product_translations_locale_slug_uq').on(t.locale, t.slug),
    check('product_translations_slug_ck', slugOk(t.slug)),
    check('product_translations_name_ck', sql`char_length(${t.name}) BETWEEN 1 AND 160`),
    check('product_translations_description_ck', sql`char_length(${t.description}) <= 10000`),
    check('product_translations_seo_title_ck', sql`char_length(${t.seoTitle}) <= 70`),
    check('product_translations_seo_description_ck', sql`char_length(${t.seoDescription}) <= 200`),
    index('product_translations_locale_idx').on(t.locale),
  ],
);

/** Sellable variants (a gift box has exactly one). Price denormalisation lives on `products` (trigger). */
export const productVariants = pgTable(
  'product_variants',
  {
    id: id(),
    productId: uuid('product_id').notNull(),
    productKind: text('product_kind').notNull(),
    sku: citext().notNull(),
    priceMinor: moneyMinor('price_minor').notNull(),
    compareAtMinor: moneyMinor('compare_at_minor'),
    weightG: integer('weight_g'),
    position: integer().notNull().default(0),
    status: text().notNull().default('active'),
    isDemo: boolean('is_demo').notNull().default(false),
    version: integer().notNull().default(1),
    createdAt: tstz('created_at').notNull().defaultNow(),
    updatedAt: tstz('updated_at').notNull().defaultNow(),
  },
  (t) => [
    // Single FK: proves the kind and cascades from the product (replaces a redundant plain product_id FK).
    foreignKey({
      name: 'product_variants_product_kind_fk',
      columns: [t.productId, t.productKind],
      foreignColumns: [products.id, products.kind],
    }).onDelete('cascade'),
    unique('product_variants_sku_uq').on(t.sku),
    unique('product_variants_id_kind_uq').on(t.id, t.productKind),
    unique('product_variants_id_product_uq').on(t.id, t.productId),
    check('product_variants_sku_ck', sql`${t.sku} ~ '^[A-Za-z0-9._-]{2,40}$'`),
    check(
      'product_variants_compare_at_ck',
      sql`${t.compareAtMinor} IS NULL OR ${t.compareAtMinor} > ${t.priceMinor}`,
    ),
    check('product_variants_weight_ck', sql`${t.weightG} BETWEEN 0 AND 100000`),
    check('product_variants_status_ck', sql`${t.status} IN ('active','inactive')`),
    // A gift box has exactly one variant (holds its price).
    uniqueIndex('product_variants_gift_box_single_uq')
      .on(t.productId)
      .where(sql`${t.productKind} = 'gift_box'`),
    index('product_variants_product_idx').on(t.productId, t.position),
    // Q-SRCH-5 prefix search.
    index('product_variants_sku_prefix_idx').on(sql`lower(${t.sku}::text) text_pattern_ops`),
  ],
);

export const productCategories = pgTable(
  'product_categories',
  {
    productId: uuid('product_id').notNull(),
    categoryId: uuid('category_id').notNull(),
  },
  (t) => [
    primaryKey({ name: 'product_categories_pk', columns: [t.productId, t.categoryId] }),
    foreignKey({
      name: 'product_categories_product_id_fk',
      columns: [t.productId],
      foreignColumns: [products.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'product_categories_category_id_fk',
      columns: [t.categoryId],
      foreignColumns: [categories.id],
    }).onDelete('restrict'),
    // Q-LIST-1 (reverse of the PK)
    index('product_categories_category_idx').on(t.categoryId, t.productId),
  ],
);

export const productMedia = pgTable(
  'product_media',
  {
    productId: uuid('product_id').notNull(),
    mediaId: uuid('media_id').notNull(),
    position: integer().notNull().default(0),
  },
  (t) => [
    primaryKey({ name: 'product_media_pk', columns: [t.productId, t.mediaId] }),
    foreignKey({
      name: 'product_media_product_id_fk',
      columns: [t.productId],
      foreignColumns: [products.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'product_media_media_id_fk',
      columns: [t.mediaId],
      foreignColumns: [mediaAssets.id],
    }).onDelete('restrict'),
    index('product_media_product_position_idx').on(t.productId, t.position),
    index('product_media_media_idx').on(t.mediaId),
  ],
);

/**
 * Attribute values. Uniqueness (NULLS NOT DISTINCT) and the text-az deferred trigger are in 0010.
 * `attribute_type` / `attribute_is_variant_axis` are copies pinned by the composite FK.
 */
export const productAttributeValues = pgTable(
  'product_attribute_values',
  {
    id: id(),
    productId: uuid('product_id').notNull(),
    variantId: uuid('variant_id'),
    attributeId: uuid('attribute_id').notNull(),
    attributeType: text('attribute_type').notNull(),
    attributeIsVariantAxis: boolean('attribute_is_variant_axis').notNull(),
    optionId: uuid('option_id'),
    valueNumber: numeric('value_number', { precision: 18, scale: 4 }),
    valueBoolean: boolean('value_boolean'),
    createdAt: tstz('created_at').notNull().defaultNow(),
    updatedAt: tstz('updated_at').notNull().defaultNow(),
  },
  (t) => [
    foreignKey({
      name: 'product_attribute_values_product_id_fk',
      columns: [t.productId],
      foreignColumns: [products.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'product_attribute_values_variant_fk',
      columns: [t.variantId, t.productId],
      foreignColumns: [productVariants.id, productVariants.productId],
    }).onDelete('cascade'),
    foreignKey({
      name: 'product_attribute_values_attribute_fk',
      columns: [t.attributeId, t.attributeType, t.attributeIsVariantAxis],
      foreignColumns: [attributes.id, attributes.type, attributes.isVariantAxis],
    }).onDelete('restrict'),
    foreignKey({
      name: 'product_attribute_values_option_fk',
      columns: [t.optionId, t.attributeId],
      foreignColumns: [attributeOptions.id, attributeOptions.attributeId],
    }).onDelete('restrict'),
    check(
      'product_attribute_values_axis_ck',
      sql`${t.attributeIsVariantAxis} = (${t.variantId} IS NOT NULL)`,
    ),
    check(
      'product_attribute_values_option_ck',
      sql`(${t.attributeType} IN ('single_select','multi_select')) = (${t.optionId} IS NOT NULL)`,
    ),
    check(
      'product_attribute_values_number_ck',
      sql`(${t.attributeType} = 'number') = (${t.valueNumber} IS NOT NULL)`,
    ),
    check(
      'product_attribute_values_boolean_ck',
      sql`(${t.attributeType} = 'boolean') = (${t.valueBoolean} IS NOT NULL)`,
    ),
    // Q-LIST-4
    index('pav_attr_option_idx').on(t.attributeId, t.optionId, t.productId),
    index('pav_attr_number_idx')
      .on(t.attributeId, t.valueNumber, t.productId)
      .where(sql`${t.valueNumber} IS NOT NULL`),
    index('pav_attr_bool_idx')
      .on(t.attributeId, t.valueBoolean, t.productId)
      .where(sql`${t.valueBoolean} IS NOT NULL`),
    // FK columns
    index('pav_product_attribute_idx').on(t.productId, t.attributeId),
    index('pav_variant_idx')
      .on(t.variantId)
      .where(sql`${t.variantId} IS NOT NULL`),
    index('pav_option_idx')
      .on(t.optionId, t.attributeId)
      .where(sql`${t.optionId} IS NOT NULL`),
  ],
);

/** Localised values of `text` attributes (an `az` row is required at commit, trigger in 0010). */
export const productAttributeValueTexts = pgTable(
  'product_attribute_value_texts',
  {
    valueId: uuid('value_id').notNull(),
    locale: text().notNull(),
    text: text().notNull(),
  },
  (t) => [
    primaryKey({ name: 'product_attribute_value_texts_pk', columns: [t.valueId, t.locale] }),
    foreignKey({
      name: 'product_attribute_value_texts_value_id_fk',
      columns: [t.valueId],
      foreignColumns: [productAttributeValues.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'product_attribute_value_texts_locale_fk',
      columns: [t.locale],
      foreignColumns: [locales.code],
    }).onDelete('restrict'),
    check('product_attribute_value_texts_text_ck', sql`char_length(${t.text}) BETWEEN 1 AND 500`),
    index('product_attribute_value_texts_locale_idx').on(t.locale),
  ],
);
