import 'server-only';
import type { Invalidate } from '../content';
import type { AuditRequestMeta } from '../audit';
import { AppError, pgViolation } from '../shared';

export interface ContentActor {
  readonly staffId: string;
  readonly now: Date;
  readonly request: AuditRequestMeta;
  /** Called after the transaction commits with the cache tags the change touched. */
  readonly invalidate: Invalidate;
}

export const notFound = () => new AppError('not-found', 'Not found.');
export const invalid = (pointer: string, message: string, code = 'invalid') =>
  new AppError('validation', 'Request validation failed.', [{ pointer, code, message }]);
export const versionMismatch = (what: string) =>
  new AppError('version-mismatch', `The ${what} changed; reload and retry.`);

/** Maps unique (23505) and foreign-key (23503) violations to client-safe errors; else rethrows. */
export function mapViolation(
  error: unknown,
  map: { unique?: AppError; foreignKey?: AppError },
): never {
  const v = pgViolation(error);
  if (v?.code === '23505' && map.unique) throw map.unique;
  if ((v?.code === '23503' || v?.code === '23001') && map.foreignKey) throw map.foreignKey;
  throw error;
}

/** Invalidation after commit; never lets a cache failure turn a committed change into an error. */
export async function invalidateAfter(actor: ContentActor, tags: readonly string[]): Promise<void> {
  try {
    await actor.invalidate([...new Set(tags)]);
  } catch {
    // The change is committed; the tags expire on their own TTL.
  }
}
