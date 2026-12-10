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
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { staffUsers } from './identity';
import { locales } from './platform';
import { bytea, tstz } from './types';

const id = () =>
  uuid()
    .primaryKey()
    .default(sql`uuidv7()`);

/**
 * Media asset metadata (schema.md section 4, ADR-020). The original upload is never stored: every file
 * is a row in `media_variants`. Owner: media.
 */
export const mediaAssets = pgTable(
  'media_assets',
  {
    id: id(),
    mime: text().notNull(),
    width: integer().notNull(),
    height: integer().notNull(),
    bytes: integer().notNull(),
    sha256: bytea().notNull(),
    uploadedByStaffId: uuid('uploaded_by_staff_id'),
    isDemo: boolean('is_demo').notNull().default(false),
    createdAt: tstz('created_at').notNull().defaultNow(),
    updatedAt: tstz('updated_at').notNull().defaultNow(),
  },
  (t) => [
    foreignKey({
      name: 'media_assets_uploaded_by_staff_id_fk',
      columns: [t.uploadedByStaffId],
      foreignColumns: [staffUsers.id],
    }).onDelete('set null'),
    check('media_assets_mime_ck', sql`${t.mime} IN ('image/jpeg','image/png','image/webp')`),
    check('media_assets_width_ck', sql`${t.width} BETWEEN 320 AND 20000`),
    check('media_assets_height_ck', sql`${t.height} BETWEEN 1 AND 20000`),
    check('media_assets_bytes_ck', sql`${t.bytes} BETWEEN 1 AND 10485760`),
    check('media_assets_sha256_ck', sql`octet_length(${t.sha256}) = 32`),
    // Indexed, not unique: the same file may be uploaded with different alt text.
    index('media_assets_sha256_idx').on(t.sha256),
    index('media_assets_uploaded_by_idx')
      .on(t.uploadedByStaffId)
      .where(sql`${t.uploadedByStaffId} IS NOT NULL`),
  ],
);

/** Alt text per locale. `az` is required (ADR-022 section 1.2); other locales fall back per field. */
export const mediaAssetTranslations = pgTable(
  'media_asset_translations',
  {
    assetId: uuid('asset_id').notNull(),
    locale: text().notNull(),
    alt: text(),
  },
  (t) => [
    primaryKey({ name: 'media_asset_translations_pk', columns: [t.assetId, t.locale] }),
    foreignKey({
      name: 'media_asset_translations_asset_id_fk',
      columns: [t.assetId],
      foreignColumns: [mediaAssets.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'media_asset_translations_locale_fk',
      columns: [t.locale],
      foreignColumns: [locales.code],
    }).onDelete('restrict'),
    check('media_asset_translations_alt_ck', sql`char_length(${t.alt}) BETWEEN 1 AND 300`),
    check('media_asset_translations_az_alt_ck', sql`${t.locale} <> 'az' OR ${t.alt} IS NOT NULL`),
    index('media_asset_translations_locale_idx').on(t.locale),
  ],
);

/** One stored file per (asset, width, format); closed width set (ADR-020 clarification 2026-12-09). */
export const mediaVariants = pgTable(
  'media_variants',
  {
    id: id(),
    assetId: uuid('asset_id').notNull(),
    width: integer().notNull(),
    format: text().notNull(),
    storageKey: text('storage_key').notNull(),
    bytes: integer(),
  },
  (t) => [
    foreignKey({
      name: 'media_variants_asset_id_fk',
      columns: [t.assetId],
      foreignColumns: [mediaAssets.id],
    }).onDelete('cascade'),
    unique('media_variants_storage_key_uq').on(t.storageKey),
    unique('media_variants_asset_width_format_uq').on(t.assetId, t.width, t.format),
    check('media_variants_format_ck', sql`${t.format} IN ('avif','webp','jpeg')`),
    check('media_variants_width_ck', sql`${t.width} IN (320,640,960,1440,2048)`),
    check(
      'media_variants_storage_key_ck',
      sql`${t.storageKey} ~ '^[0-9a-f]{2}/[0-9a-f-]{36}-(320|640|960|1440|2048)\\.(avif|webp|jpg)$'`,
    ),
    check(
      'media_variants_storage_key_ext_ck',
      sql`(${t.format} = 'jpeg' AND ${t.storageKey} LIKE '%.jpg') OR (${t.format} = 'avif' AND ${t.storageKey} LIKE '%.avif') OR (${t.format} = 'webp' AND ${t.storageKey} LIKE '%.webp')`,
    ),
    check('media_variants_storage_key_dots_ck', sql`${t.storageKey} !~ '\\.\\.'`),
    check(
      'media_variants_storage_key_width_ck',
      sql`${t.storageKey} LIKE '%-' || ${t.width}::text || '.%'`,
    ),
    check('media_variants_jpeg_width_ck', sql`${t.format} <> 'jpeg' OR ${t.width} <= 1440`),
    check('media_variants_bytes_ck', sql`${t.bytes} IS NULL OR ${t.bytes} > 0`),
    // Exactly one JPEG fallback per asset; serves the <picture> fallback lookup (Q-MED-1).
    uniqueIndex('media_variants_one_jpeg_uq')
      .on(t.assetId)
      .where(sql`${t.format} = 'jpeg'`),
  ],
);
