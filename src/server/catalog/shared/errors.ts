import 'server-only';
import { AppError, pgViolation } from '../../shared';

/** Gate callbacks supplied by the HTTP adapter; they throw `AppError` (403/401) when not satisfied. */
export interface PublishGate {
  /** The actor holds `catalog.publish`. */
  requirePublish(): void;
  /** The actor holds `catalog.publish` and has a fresh TOTP verification (step-up). */
  requireStepUp(): void;
}

export const slugTaken = (pointer: string) =>
  new AppError('conflict', 'This slug is already in use.', [
    { pointer, code: 'slug-taken', message: 'Bu slug artıq istifadə olunur.' },
  ]);

export const nameTaken = (pointer: string) =>
  new AppError('conflict', 'This name is already in use.', [
    { pointer, code: 'name-taken', message: 'Bu ad artıq istifadə olunur.' },
  ]);

export const inUse = (detail: string) =>
  new AppError('conflict', detail, [
    { pointer: '/params/id', code: 'in-use', message: 'Bu element istifadə olunur.' },
  ]);

export const invalidParent = (detail: string, code = 'invalid-parent') =>
  new AppError('validation', detail, [
    { pointer: '/body/parentId', code, message: 'Yuxarı kateqoriya düzgün deyil.' },
  ]);

export const fieldError = (pointer: string, code: string, detail: string) =>
  new AppError('validation', detail, [{ pointer, code, message: 'Dəyər düzgün deyil.' }]);

const SLUG_CONSTRAINTS: ReadonlySet<string> = new Set([
  'slug_registry_entity_type_slug_uq',
  'category_translations_locale_slug_uq',
]);
const TREE_CONSTRAINTS: ReadonlySet<string> = new Set([
  'categories_no_cycle_ck',
  'categories_depth_ck',
]);

/**
 * Maps the DB constraints this slice relies on to domain errors (never a generic 23505 catch).
 * Returns undefined when the error is not one of them (the caller rethrows it).
 */
export function mapCatalogConstraint(
  error: unknown,
  options: { slugPointer?: string } = {},
): AppError | undefined {
  const v = pgViolation(error);
  if (!v) return undefined;
  if (v.code === '23505') {
    if (v.constraint !== undefined && SLUG_CONSTRAINTS.has(v.constraint)) {
      return slugTaken(options.slugPointer ?? '/body/translations/az/slug');
    }
    if (v.constraint === 'brands_slug_uq') return slugTaken('/body/slug');
    if (v.constraint === 'brands_name_uq') return nameTaken('/body/name');
    return undefined;
  }
  if (v.code === '23514') {
    if (v.constraint === 'categories_no_cycle_ck' || /category tree cycle/.test(v.message)) {
      return invalidParent('A category cannot be placed under itself or its descendants.');
    }
    if (v.constraint === 'categories_depth_ck' || /category tree depth/.test(v.message)) {
      return invalidParent('The category tree can be at most 4 levels deep.');
    }
    if (v.constraint !== undefined && TREE_CONSTRAINTS.has(v.constraint)) {
      return invalidParent('Invalid category parent.');
    }
  }
  return undefined;
}

/**
 * True for a foreign-key violation, optionally of one constraint. `ON DELETE RESTRICT` raises
 * 23001 (restrict_violation), NO ACTION and inserts raise 23503; both mean "referenced".
 */
export function isForeignKeyViolation(error: unknown, constraint?: string): boolean {
  const v = pgViolation(error);
  if (v?.code !== '23503' && v?.code !== '23001') return false;
  return constraint === undefined || v.constraint === constraint || v.message.includes(constraint);
}
