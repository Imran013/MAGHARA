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
import { moneyMinor } from './money';
import { locales } from './platform';
import { citext, tstz } from './types';

const id = () =>
  uuid()
    .primaryKey()
    .default(sql`uuidv7()`);

/** Delivery configuration (schema.md section 11, M5). Owner: delivery. */
export const deliveryZones = pgTable(
  'delivery_zones',
  {
    id: id(),
    status: text().notNull().default('active'),
    position: integer().notNull().default(0),
    isDemo: boolean('is_demo').notNull().default(false),
    version: integer().notNull().default(1),
    createdAt: tstz('created_at').notNull().defaultNow(),
    updatedAt: tstz('updated_at').notNull().defaultNow(),
  },
  (t) => [check('delivery_zones_status_ck', sql`${t.status} IN ('active','inactive')`)],
);

export const deliveryZoneTranslations = pgTable(
  'delivery_zone_translations',
  {
    zoneId: uuid('zone_id').notNull(),
    locale: text().notNull(),
    name: text().notNull(),
  },
  (t) => [
    primaryKey({ name: 'delivery_zone_translations_pk', columns: [t.zoneId, t.locale] }),
    foreignKey({
      name: 'delivery_zone_translations_zone_id_fk',
      columns: [t.zoneId],
      foreignColumns: [deliveryZones.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'delivery_zone_translations_locale_fk',
      columns: [t.locale],
      foreignColumns: [locales.code],
    }).onDelete('restrict'),
    check('delivery_zone_translations_name_ck', sql`char_length(${t.name}) BETWEEN 1 AND 120`),
    index('delivery_zone_translations_locale_idx').on(t.locale),
  ],
);

/** An area belongs to one zone; a NULL district means the whole city. */
export const deliveryZoneAreas = pgTable(
  'delivery_zone_areas',
  {
    id: id(),
    zoneId: uuid('zone_id').notNull(),
    city: text().notNull(),
    district: text(),
  },
  (t) => [
    foreignKey({
      name: 'delivery_zone_areas_zone_id_fk',
      columns: [t.zoneId],
      foreignColumns: [deliveryZones.id],
    }).onDelete('cascade'),
    // Q-CHK-9
    unique('delivery_zone_areas_city_district_uq').on(t.city, t.district).nullsNotDistinct(),
    check('delivery_zone_areas_city_ck', sql`char_length(${t.city}) BETWEEN 1 AND 80`),
    check('delivery_zone_areas_district_ck', sql`char_length(${t.district}) BETWEEN 1 AND 80`),
    index('delivery_zone_areas_zone_idx').on(t.zoneId),
  ],
);

export const deliveryMethods = pgTable(
  'delivery_methods',
  {
    id: id(),
    code: citext().notNull(),
    type: text().notNull(),
    status: text().notNull().default('active'),
    position: integer().notNull().default(0),
    isDemo: boolean('is_demo').notNull().default(false),
    version: integer().notNull().default(1),
    createdAt: tstz('created_at').notNull().defaultNow(),
    updatedAt: tstz('updated_at').notNull().defaultNow(),
  },
  (t) => [
    unique('delivery_methods_code_uq').on(t.code),
    unique('delivery_methods_id_type_uq').on(t.id, t.type),
    check('delivery_methods_code_ck', sql`char_length(${t.code}) BETWEEN 1 AND 40`),
    check('delivery_methods_type_ck', sql`${t.type} IN ('courier','pickup')`),
    check('delivery_methods_status_ck', sql`${t.status} IN ('active','inactive')`),
  ],
);

export const deliveryMethodTranslations = pgTable(
  'delivery_method_translations',
  {
    methodId: uuid('method_id').notNull(),
    locale: text().notNull(),
    name: text().notNull(),
    description: text(),
    leadTime: text('lead_time'),
  },
  (t) => [
    primaryKey({ name: 'delivery_method_translations_pk', columns: [t.methodId, t.locale] }),
    foreignKey({
      name: 'delivery_method_translations_method_id_fk',
      columns: [t.methodId],
      foreignColumns: [deliveryMethods.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'delivery_method_translations_locale_fk',
      columns: [t.locale],
      foreignColumns: [locales.code],
    }).onDelete('restrict'),
    check('delivery_method_translations_name_ck', sql`char_length(${t.name}) BETWEEN 1 AND 120`),
    check(
      'delivery_method_translations_description_ck',
      sql`char_length(${t.description}) <= 1000`,
    ),
    check('delivery_method_translations_lead_time_ck', sql`char_length(${t.leadTime}) <= 120`),
    index('delivery_method_translations_locale_idx').on(t.locale),
  ],
);

export const deliveryRates = pgTable(
  'delivery_rates',
  {
    id: id(),
    methodId: uuid('method_id').notNull(),
    zoneId: uuid('zone_id').notNull(),
    priceMinor: moneyMinor('price_minor').notNull(),
    freeOverMinor: moneyMinor('free_over_minor'),
    version: integer().notNull().default(1),
    createdAt: tstz('created_at').notNull().defaultNow(),
    updatedAt: tstz('updated_at').notNull().defaultNow(),
  },
  (t) => [
    foreignKey({
      name: 'delivery_rates_method_id_fk',
      columns: [t.methodId],
      foreignColumns: [deliveryMethods.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'delivery_rates_zone_id_fk',
      columns: [t.zoneId],
      foreignColumns: [deliveryZones.id],
    }).onDelete('cascade'),
    unique('delivery_rates_method_zone_uq').on(t.methodId, t.zoneId),
    index('delivery_rates_zone_idx').on(t.zoneId),
  ],
);

export const pickupPoints = pgTable(
  'pickup_points',
  {
    id: id(),
    methodId: uuid('method_id').notNull(),
    // Pins the composite FK so only pickup methods can own points.
    methodType: text('method_type').generatedAlwaysAs(sql`'pickup'::text`),
    status: text().notNull().default('active'),
    position: integer().notNull().default(0),
    isDemo: boolean('is_demo').notNull().default(false),
    createdAt: tstz('created_at').notNull().defaultNow(),
    updatedAt: tstz('updated_at').notNull().defaultNow(),
  },
  (t) => [
    foreignKey({
      name: 'pickup_points_method_fk',
      columns: [t.methodId, t.methodType],
      foreignColumns: [deliveryMethods.id, deliveryMethods.type],
    }).onDelete('cascade'),
    check('pickup_points_status_ck', sql`${t.status} IN ('active','inactive')`),
    index('pickup_points_method_idx').on(t.methodId),
  ],
);

export const pickupPointTranslations = pgTable(
  'pickup_point_translations',
  {
    pickupPointId: uuid('pickup_point_id').notNull(),
    locale: text().notNull(),
    name: text().notNull(),
    address: text(),
    hours: text(),
  },
  (t) => [
    primaryKey({ name: 'pickup_point_translations_pk', columns: [t.pickupPointId, t.locale] }),
    foreignKey({
      name: 'pickup_point_translations_pickup_point_id_fk',
      columns: [t.pickupPointId],
      foreignColumns: [pickupPoints.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'pickup_point_translations_locale_fk',
      columns: [t.locale],
      foreignColumns: [locales.code],
    }).onDelete('restrict'),
    check('pickup_point_translations_name_ck', sql`char_length(${t.name}) BETWEEN 1 AND 120`),
    check('pickup_point_translations_address_ck', sql`char_length(${t.address}) <= 300`),
    check('pickup_point_translations_hours_ck', sql`char_length(${t.hours}) <= 200`),
    check(
      'pickup_point_translations_az_address_ck',
      sql`${t.locale} <> 'az' OR ${t.address} IS NOT NULL`,
    ),
    check(
      'pickup_point_translations_az_hours_ck',
      sql`${t.locale} <> 'az' OR ${t.hours} IS NOT NULL`,
    ),
    index('pickup_point_translations_locale_idx').on(t.locale),
  ],
);
