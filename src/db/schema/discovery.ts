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
import { attributeOptions, attributes, categories } from './catalog';
import { mediaAssets } from './media';
import { moneyMinor } from './money';
import { locales } from './platform';
import { tstz } from './types';

const id = () =>
  uuid()
    .primaryKey()
    .default(sql`uuidv7()`);

/** Guided gift discovery flows (schema.md section 8). At most one is active. Owner: catalog. */
export const discoveryFlows = pgTable(
  'discovery_flows',
  {
    id: id(),
    name: text().notNull(),
    status: text().notNull().default('draft'),
    isDemo: boolean('is_demo').notNull().default(false),
    version: integer().notNull().default(1),
    createdAt: tstz('created_at').notNull().defaultNow(),
    updatedAt: tstz('updated_at').notNull().defaultNow(),
  },
  (t) => [
    check('discovery_flows_name_ck', sql`char_length(${t.name}) BETWEEN 1 AND 120`),
    check('discovery_flows_status_ck', sql`${t.status} IN ('draft','active','archived')`),
    uniqueIndex('discovery_flows_one_active_uq')
      .on(t.status)
      .where(sql`${t.status} = 'active'`),
  ],
);

export const discoverySteps = pgTable(
  'discovery_steps',
  {
    id: id(),
    flowId: uuid('flow_id').notNull(),
    position: integer().notNull(),
    type: text().notNull(),
    attributeId: uuid('attribute_id'),
    isSkippable: boolean('is_skippable').notNull().default(true),
    selection: text().notNull(),
    version: integer().notNull().default(1),
    createdAt: tstz('created_at').notNull().defaultNow(),
    updatedAt: tstz('updated_at').notNull().defaultNow(),
  },
  (t) => [
    foreignKey({
      name: 'discovery_steps_flow_id_fk',
      columns: [t.flowId],
      foreignColumns: [discoveryFlows.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'discovery_steps_attribute_id_fk',
      columns: [t.attributeId],
      foreignColumns: [attributes.id],
    }).onDelete('restrict'),
    // Targets of the composite FKs from discovery_step_options.
    unique('discovery_steps_id_type_uq').on(t.id, t.type),
    unique('discovery_steps_id_attribute_uq').on(t.id, t.attributeId),
    check('discovery_steps_type_ck', sql`${t.type} IN ('attribute','category_set','price_band')`),
    check('discovery_steps_selection_ck', sql`${t.selection} IN ('single','multi')`),
    check(
      'discovery_steps_attribute_ck',
      sql`(${t.type} = 'attribute') = (${t.attributeId} IS NOT NULL)`,
    ),
    check(
      'discovery_steps_price_single_ck',
      sql`${t.type} <> 'price_band' OR ${t.selection} = 'single'`,
    ),
    index('discovery_steps_flow_position_idx').on(t.flowId, t.position),
    index('discovery_steps_attribute_idx')
      .on(t.attributeId)
      .where(sql`${t.attributeId} IS NOT NULL`),
  ],
);

export const discoveryStepTranslations = pgTable(
  'discovery_step_translations',
  {
    stepId: uuid('step_id').notNull(),
    locale: text().notNull(),
    title: text().notNull(),
    helperText: text('helper_text'),
  },
  (t) => [
    primaryKey({ name: 'discovery_step_translations_pk', columns: [t.stepId, t.locale] }),
    foreignKey({
      name: 'discovery_step_translations_step_id_fk',
      columns: [t.stepId],
      foreignColumns: [discoverySteps.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'discovery_step_translations_locale_fk',
      columns: [t.locale],
      foreignColumns: [locales.code],
    }).onDelete('restrict'),
    check('discovery_step_translations_title_ck', sql`char_length(${t.title}) BETWEEN 1 AND 120`),
    check('discovery_step_translations_helper_ck', sql`char_length(${t.helperText}) <= 300`),
    index('discovery_step_translations_locale_idx').on(t.locale),
  ],
);

/**
 * One selectable answer. `step_type` and `step_attribute_id` copy the step so that the CHECK and the
 * composite FKs can pin the target shape to the step type and the option to the step's attribute.
 */
export const discoveryStepOptions = pgTable(
  'discovery_step_options',
  {
    id: id(),
    stepId: uuid('step_id').notNull(),
    stepType: text('step_type').notNull(),
    stepAttributeId: uuid('step_attribute_id'),
    position: integer().notNull().default(0),
    isActive: boolean('is_active').notNull().default(true),
    attributeOptionId: uuid('attribute_option_id'),
    categoryId: uuid('category_id'),
    minMinor: moneyMinor('min_minor'),
    maxMinor: moneyMinor('max_minor'),
    mediaId: uuid('media_id'),
  },
  (t) => [
    foreignKey({
      name: 'discovery_step_options_step_fk',
      columns: [t.stepId, t.stepType],
      foreignColumns: [discoverySteps.id, discoverySteps.type],
    }).onDelete('cascade'),
    foreignKey({
      name: 'discovery_step_options_step_attribute_fk',
      columns: [t.stepId, t.stepAttributeId],
      foreignColumns: [discoverySteps.id, discoverySteps.attributeId],
    }).onDelete('cascade'),
    foreignKey({
      name: 'discovery_step_options_attribute_option_fk',
      columns: [t.attributeOptionId, t.stepAttributeId],
      foreignColumns: [attributeOptions.id, attributeOptions.attributeId],
    }).onDelete('restrict'),
    foreignKey({
      name: 'discovery_step_options_category_id_fk',
      columns: [t.categoryId],
      foreignColumns: [categories.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'discovery_step_options_media_id_fk',
      columns: [t.mediaId],
      foreignColumns: [mediaAssets.id],
    }).onDelete('set null'),
    check(
      'discovery_step_options_target_ck',
      sql`CASE ${t.stepType} WHEN 'attribute' THEN ${t.attributeOptionId} IS NOT NULL AND ${t.stepAttributeId} IS NOT NULL AND num_nonnulls(${t.categoryId}, ${t.minMinor}, ${t.maxMinor}) = 0 WHEN 'category_set' THEN ${t.categoryId} IS NOT NULL AND num_nonnulls(${t.attributeOptionId}, ${t.stepAttributeId}, ${t.minMinor}, ${t.maxMinor}) = 0 WHEN 'price_band' THEN num_nonnulls(${t.minMinor}, ${t.maxMinor}) >= 1 AND num_nonnulls(${t.attributeOptionId}, ${t.stepAttributeId}, ${t.categoryId}) = 0 AND (${t.minMinor} IS NULL OR ${t.maxMinor} IS NULL OR ${t.minMinor} < ${t.maxMinor}) ELSE false END`,
    ),
    index('discovery_step_options_step_position_idx').on(t.stepId, t.position),
    index('discovery_step_options_attribute_option_idx')
      .on(t.attributeOptionId)
      .where(sql`${t.attributeOptionId} IS NOT NULL`),
    index('discovery_step_options_category_idx')
      .on(t.categoryId)
      .where(sql`${t.categoryId} IS NOT NULL`),
    index('discovery_step_options_media_idx')
      .on(t.mediaId)
      .where(sql`${t.mediaId} IS NOT NULL`),
  ],
);

export const discoveryStepOptionTranslations = pgTable(
  'discovery_step_option_translations',
  {
    optionId: uuid('option_id').notNull(),
    locale: text().notNull(),
    label: text().notNull(),
  },
  (t) => [
    primaryKey({ name: 'discovery_step_option_translations_pk', columns: [t.optionId, t.locale] }),
    foreignKey({
      name: 'discovery_step_option_translations_option_id_fk',
      columns: [t.optionId],
      foreignColumns: [discoveryStepOptions.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'discovery_step_option_translations_locale_fk',
      columns: [t.locale],
      foreignColumns: [locales.code],
    }).onDelete('restrict'),
    check(
      'discovery_step_option_translations_label_ck',
      sql`char_length(${t.label}) BETWEEN 1 AND 80`,
    ),
    index('discovery_step_option_translations_locale_idx').on(t.locale),
  ],
);
