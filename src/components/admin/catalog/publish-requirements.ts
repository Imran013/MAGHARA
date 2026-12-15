// Lifecycle helpers for the product status block (design 3.5): publish 422 `errors[]` -> checklist with
// link targets, outcome mapping per action, and the step-up wrapped call. Pure, so it is unit-testable.
import type { ProductDto } from '@/contracts/catalog-products';
import { failureKind, type AdminFailure, type AdminResult } from '../admin-api';
import { deleteProduct, transitionProduct } from './products-api';

export type LifecycleAction = 'publish' | 'unpublish' | 'archive' | 'restore' | 'delete';

export type RequirementKey =
  'name' | 'slug' | 'azTexts' | 'primaryCategory' | 'variants' | 'media' | 'other';

export interface Requirement {
  key: RequirementKey;
  /** DOM id to focus; null when the line has no link (unknown pointer). */
  targetId: string | null;
}

const TARGETS: Record<RequirementKey, string | null> = {
  name: 'prod-az-name',
  slug: 'prod-az-slug',
  azTexts: 'prod-az-name',
  primaryCategory: 'prod-primary',
  variants: 'sec-variants-title',
  media: 'sec-media-title',
  other: null,
};
const ORDER: RequirementKey[] = [
  'name',
  'slug',
  'azTexts',
  'primaryCategory',
  'variants',
  'media',
  'other',
];

/** The API names the field by the last pointer segment and the reason by `code`; both are matched. */
function requirementOf(field: string, code: string): RequirementKey {
  const f = field.toLowerCase();
  const c = code.toLowerCase();
  if (f === 'az' || c === 'az-required') return 'azTexts';
  if (f === 'name') return 'name';
  if (f === 'slug') return 'slug';
  if (f === 'primarycategoryid' || c.includes('primary-category')) return 'primaryCategory';
  if (f === 'variants' || c.includes('variant')) return 'variants';
  if (f === 'media' || f === 'alt' || c.includes('image')) return 'media';
  return 'other';
}

/** One checklist line per distinct requirement, in page order; unknown pointers fall back to one generic line. */
export function publishRequirements(fields: Record<string, string>): Requirement[] {
  const found = new Set<RequirementKey>();
  for (const [field, code] of Object.entries(fields)) found.add(requirementOf(field, code));
  if (found.size === 0) found.add('other');
  return ORDER.filter((key) => found.has(key)).map((key) => ({ key, targetId: TARGETS[key] }));
}

export type LifecycleOutcome =
  | { kind: 'checklist'; items: Requirement[] }
  | { kind: 'conflict' }
  | { kind: 'stale' }
  | { kind: 'notDraft' }
  | { kind: 'inUse' }
  | { kind: 'twoFactor' }
  | { kind: 'forbidden' }
  | { kind: 'failure'; failure: AdminFailure };

/** Maps a failed lifecycle call to the branch the UI shows (design 3.5 steps 4-7). */
export function lifecycleOutcome(action: LifecycleAction, failure: AdminFailure): LifecycleOutcome {
  const kind = failureKind(failure);
  if (kind === 'version') return { kind: 'conflict' };
  if (kind === 'twoFactor') return { kind: 'twoFactor' };
  if (kind === 'forbidden') return { kind: 'forbidden' };
  if (action === 'publish' && kind === 'validation') {
    return { kind: 'checklist', items: publishRequirements(failure.fields) };
  }
  if (failure.status === 409 || kind === 'restricted') {
    if (action === 'delete') {
      return failure.slug === 'invalid-state-transition' ? { kind: 'notDraft' } : { kind: 'inUse' };
    }
    return { kind: 'stale' };
  }
  return { kind: 'failure', failure };
}

/** Lifecycle POSTs act on the saved aggregate, so unsaved edits are offered a save first. */
export function lifecycleStart(dirty: boolean): 'ask-save' | 'confirm' {
  return dirty ? 'ask-save' : 'confirm';
}

type StepUpRun = <T>(call: () => Promise<AdminResult<T>>) => Promise<AdminResult<T>>;

/**
 * Sends the lifecycle request through the step-up wrapper (it retries once after a verified code and
 * never weakens the server check). `version` is read per call so a retry uses the current ETag.
 */
export function runLifecycle(
  run: StepUpRun,
  action: LifecycleAction,
  id: string,
  version: () => number,
): Promise<AdminResult<ProductDto | null>> {
  return run<ProductDto | null>(() =>
    action === 'delete'
      ? deleteProduct(id, version())
      : transitionProduct(id, version(), action === 'restore' ? 'unpublish' : action),
  );
}

export const SUCCESS_KEY = {
  publish: 'donePublished',
  unpublish: 'doneUnpublished',
  restore: 'doneUnpublished',
  archive: 'doneArchived',
  delete: 'doneDeleted',
} as const satisfies Record<LifecycleAction, string>;
