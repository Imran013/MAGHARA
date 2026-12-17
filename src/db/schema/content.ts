import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  type PgTableExtraConfigValue,
  primaryKey,
  text,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import { categories } from './catalog';
import { staffUsers } from './identity';
import { locales } from './platform';
import { tstz } from './types';

const id = () =>
  uuid()
    .primaryKey()
    .default(sql`uuidv7()`);

/** Slug rule (schema.md conventions): lowercase words joined by single hyphens, at most 80 chars. */
const slugOk = (col: unknown) => sql`${col} ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND length(${col}) <= 80`;

/**
 * Editable content (M9, S9.1-S9.3). Pages, homepage blocks, navigation and site settings.
 * `jsonb` payloads are validated by Zod in the app; the database only guarantees they are objects.
 * Owner: content.
 */

/** Informational pages. `key` marks the seeded legal/footer pages; custom pages leave it NULL. */
export const contentPages = pgTable(
  'content_pages',
  {
    id: id(),
    key: text(),
    status: text().notNull().default('draft'),
    publishedAt: tstz('published_at'),
    version: integer().notNull().default(1),
    createdByStaffId: uuid('created_by_staff_id'),
    updatedByStaffId: uuid('updated_by_staff_id'),
    createdAt: tstz('created_at').notNull().defaultNow(),
    updatedAt: tstz('updated_at').notNull().defaultNow(),
  },
  (t): PgTableExtraConfigValue[] => [
    foreignKey({
      name: 'content_pages_created_by_staff_id_fk',
      columns: [t.createdByStaffId],
      foreignColumns: [staffUsers.id],
    }).onDelete('set null'),
    foreignKey({
      name: 'content_pages_updated_by_staff_id_fk',
      columns: [t.updatedByStaffId],
      foreignColumns: [staffUsers.id],
    }).onDelete('set null'),
    unique('content_pages_key_uq').on(t.key),
    check('content_pages_key_ck', sql`${t.key} IS NULL OR ${t.key} ~ '^[a-z][a-z0-9_]{1,40}$'`),
    check('content_pages_status_ck', sql`${t.status} IN ('draft','published','archived')`),
    check(
      'content_pages_published_at_ck',
      sql`coalesce(${t.status} <> 'published' OR ${t.publishedAt} IS NOT NULL, false)`,
    ),
  ],
);

export const contentPageTranslations = pgTable(
  'content_page_translations',
  {
    pageId: uuid('page_id').notNull(),
    locale: text().notNull(),
    slug: text().notNull(),
    title: text().notNull(),
    bodyMarkdown: text('body_markdown').notNull().default(''),
    seoTitle: text('seo_title'),
    seoDescription: text('seo_description'),
    noindex: boolean().notNull().default(false),
  },
  (t): PgTableExtraConfigValue[] => [
    primaryKey({ name: 'content_page_translations_pk', columns: [t.pageId, t.locale] }),
    foreignKey({
      name: 'content_page_translations_page_id_fk',
      columns: [t.pageId],
      foreignColumns: [contentPages.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'content_page_translations_locale_fk',
      columns: [t.locale],
      foreignColumns: [locales.code],
    }).onDelete('restrict'),
    unique('content_page_translations_locale_slug_uq').on(t.locale, t.slug),
    check('content_page_translations_slug_ck', slugOk(t.slug)),
    check('content_page_translations_title_ck', sql`char_length(${t.title}) BETWEEN 1 AND 160`),
    check('content_page_translations_body_ck', sql`char_length(${t.bodyMarkdown}) <= 100000`),
    check('content_page_translations_seo_title_ck', sql`char_length(${t.seoTitle}) <= 70`),
    check(
      'content_page_translations_seo_description_ck',
      sql`char_length(${t.seoDescription}) <= 200`,
    ),
    index('content_page_translations_locale_idx').on(t.locale),
  ],
);

/** Homepage blocks. Visible when published and now() is inside [starts_at, ends_at). */
export const homeBlocks = pgTable(
  'home_blocks',
  {
    id: id(),
    type: text().notNull(),
    position: integer().notNull().default(0),
    status: text().notNull().default('draft'),
    startsAt: tstz('starts_at'),
    endsAt: tstz('ends_at'),
    config: jsonb()
      .notNull()
      .default(sql`'{}'::jsonb`),
    version: integer().notNull().default(1),
    createdByStaffId: uuid('created_by_staff_id'),
    updatedByStaffId: uuid('updated_by_staff_id'),
    createdAt: tstz('created_at').notNull().defaultNow(),
    updatedAt: tstz('updated_at').notNull().defaultNow(),
  },
  (t): PgTableExtraConfigValue[] => [
    foreignKey({
      name: 'home_blocks_created_by_staff_id_fk',
      columns: [t.createdByStaffId],
      foreignColumns: [staffUsers.id],
    }).onDelete('set null'),
    foreignKey({
      name: 'home_blocks_updated_by_staff_id_fk',
      columns: [t.updatedByStaffId],
      foreignColumns: [staffUsers.id],
    }).onDelete('set null'),
    check(
      'home_blocks_type_ck',
      sql`${t.type} IN ('hero','collection','category_tiles','banner','rich_text')`,
    ),
    check('home_blocks_status_ck', sql`${t.status} IN ('draft','published')`),
    check('home_blocks_position_ck', sql`${t.position} >= 0`),
    check(
      'home_blocks_schedule_ck',
      sql`${t.startsAt} IS NULL OR ${t.endsAt} IS NULL OR ${t.endsAt} > ${t.startsAt}`,
    ),
    check('home_blocks_config_ck', sql`coalesce(jsonb_typeof(${t.config}) = 'object', false)`),
    index('home_blocks_status_position_idx').on(t.status, t.position),
  ],
);

export const homeBlockTranslations = pgTable(
  'home_block_translations',
  {
    blockId: uuid('block_id').notNull(),
    locale: text().notNull(),
    content: jsonb()
      .notNull()
      .default(sql`'{}'::jsonb`),
  },
  (t): PgTableExtraConfigValue[] => [
    primaryKey({ name: 'home_block_translations_pk', columns: [t.blockId, t.locale] }),
    foreignKey({
      name: 'home_block_translations_block_id_fk',
      columns: [t.blockId],
      foreignColumns: [homeBlocks.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'home_block_translations_locale_fk',
      columns: [t.locale],
      foreignColumns: [locales.code],
    }).onDelete('restrict'),
    check(
      'home_block_translations_content_ck',
      sql`coalesce(jsonb_typeof(${t.content}) = 'object', false)`,
    ),
  ],
);

/** Navigation menus: `header` and `footer`. */
export const navMenus = pgTable(
  'nav_menus',
  {
    id: id(),
    key: text().notNull(),
    createdAt: tstz('created_at').notNull().defaultNow(),
    updatedAt: tstz('updated_at').notNull().defaultNow(),
  },
  (t): PgTableExtraConfigValue[] => [
    unique('nav_menus_key_uq').on(t.key),
    check('nav_menus_key_ck', sql`${t.key} IN ('header','footer')`),
  ],
);

/**
 * Menu entries, at most one level deep (trigger `nav_items_tree_guard`, custom migration:
 * the parent must be a top-level item of the same menu, and an item with children cannot get a parent).
 * `kind` decides which single target column is set.
 */
export const navItems = pgTable(
  'nav_items',
  {
    id: id(),
    menuId: uuid('menu_id').notNull(),
    parentId: uuid('parent_id'),
    position: integer().notNull().default(0),
    kind: text().notNull(),
    targetPageId: uuid('target_page_id'),
    targetCategoryId: uuid('target_category_id'),
    url: text(),
    status: text().notNull().default('published'),
    createdAt: tstz('created_at').notNull().defaultNow(),
    updatedAt: tstz('updated_at').notNull().defaultNow(),
  },
  (t): PgTableExtraConfigValue[] => [
    foreignKey({
      name: 'nav_items_menu_id_fk',
      columns: [t.menuId],
      foreignColumns: [navMenus.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'nav_items_parent_id_fk',
      columns: [t.parentId],
      foreignColumns: [t.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'nav_items_target_page_id_fk',
      columns: [t.targetPageId],
      foreignColumns: [contentPages.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'nav_items_target_category_id_fk',
      columns: [t.targetCategoryId],
      foreignColumns: [categories.id],
    }).onDelete('restrict'),
    check('nav_items_parent_not_self_ck', sql`${t.parentId} IS DISTINCT FROM ${t.id}`),
    check('nav_items_position_ck', sql`${t.position} >= 0`),
    check('nav_items_status_ck', sql`${t.status} IN ('draft','published')`),
    check(
      'nav_items_target_ck',
      sql`coalesce(
        (${t.kind} = 'page' AND ${t.targetPageId} IS NOT NULL AND ${t.targetCategoryId} IS NULL AND ${t.url} IS NULL)
        OR (${t.kind} = 'category' AND ${t.targetCategoryId} IS NOT NULL AND ${t.targetPageId} IS NULL AND ${t.url} IS NULL)
        OR (${t.kind} = 'url' AND ${t.url} IS NOT NULL AND ${t.targetPageId} IS NULL AND ${t.targetCategoryId} IS NULL), false)`,
    ),
    check(
      'nav_items_url_ck',
      sql`${t.url} IS NULL OR (char_length(${t.url}) <= 500 AND ${t.url} ~ '^(/[^/]|/$|https://|mailto:|tel:)')`,
    ),
    index('nav_items_menu_idx').on(t.menuId, t.parentId, t.position),
    index('nav_items_parent_idx').on(t.parentId),
    index('nav_items_target_page_idx')
      .on(t.targetPageId)
      .where(sql`${t.targetPageId} IS NOT NULL`),
    index('nav_items_target_category_idx')
      .on(t.targetCategoryId)
      .where(sql`${t.targetCategoryId} IS NOT NULL`),
  ],
);

export const navItemTranslations = pgTable(
  'nav_item_translations',
  {
    itemId: uuid('item_id').notNull(),
    locale: text().notNull(),
    label: text().notNull(),
  },
  (t): PgTableExtraConfigValue[] => [
    primaryKey({ name: 'nav_item_translations_pk', columns: [t.itemId, t.locale] }),
    foreignKey({
      name: 'nav_item_translations_item_id_fk',
      columns: [t.itemId],
      foreignColumns: [navItems.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'nav_item_translations_locale_fk',
      columns: [t.locale],
      foreignColumns: [locales.code],
    }).onDelete('restrict'),
    check('nav_item_translations_label_ck', sql`char_length(${t.label}) BETWEEN 1 AND 80`),
  ],
);

/**
 * Content settings (contact details from Q-01, footer text). Values are public storefront content,
 * never secrets. No access for mg_analytics (public schema is closed to it).
 */
export const siteSettings = pgTable(
  'site_settings',
  {
    key: text().primaryKey(),
    value: jsonb().notNull(),
    updatedByStaffId: uuid('updated_by_staff_id'),
    updatedAt: tstz('updated_at').notNull().defaultNow(),
  },
  (t): PgTableExtraConfigValue[] => [
    foreignKey({
      name: 'site_settings_updated_by_staff_id_fk',
      columns: [t.updatedByStaffId],
      foreignColumns: [staffUsers.id],
    }).onDelete('set null'),
    check('site_settings_key_ck', sql`${t.key} ~ '^[a-z][a-z0-9_.]{1,80}$'`),
    check('site_settings_value_ck', sql`jsonb_typeof(${t.value}) <> 'null'`),
  ],
);
