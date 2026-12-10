import 'server-only';
export {
  fieldError,
  inUse,
  invalidParent,
  isForeignKeyViolation,
  mapCatalogConstraint,
  nameTaken,
  slugTaken,
  type PublishGate,
} from './errors';
export { releaseCategoryRedirect, resolveSlug, retireCategorySlug } from './slugs';

/** Admin alphabetical order for Azerbaijani names (PGlite has no ICU collation, so sort in code). */
const collator = new Intl.Collator('az');
export const compareAz = (a: string, b: string): number => collator.compare(a, b);
