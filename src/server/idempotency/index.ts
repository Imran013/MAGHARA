import 'server-only';
import { createHash } from 'node:crypto';
import { and, eq, lte } from 'drizzle-orm';
import { idempotencyRecords } from '@/db/schema';
import type { Db } from '../context';
import { AppError } from '../shared';

/** Replay window (api-contracts.md section 1). */
export const IDEMPOTENCY_TTL_MS = 24 * 60 * 60 * 1000;

/** JSON with sorted keys, so the same logical body always has the same fingerprint. */
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`).join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

export interface IdempotentOutcome<T> {
  readonly replay: boolean;
  readonly status: number;
  readonly body: T;
}

/**
 * Runs `work` once per (scope, key) inside one transaction that also stores the response, so the
 * business write and the replay record commit or roll back together. A retry with the same key and
 * body gets the stored response; the same key with another body is `idempotency-key-reused`.
 * `scope` must contain the actor (a replay is only returned to the same actor scope).
 */
export async function runIdempotent<T>(
  db: Db,
  input: {
    scope: string;
    key: string;
    endpoint: string;
    body: unknown;
    now: Date;
    work: (tx: Db) => Promise<{ status: number; body: T }>;
  },
): Promise<IdempotentOutcome<T>> {
  const requestHash = createHash('sha256').update(canonical(input.body)).digest();
  return db.transaction(async (tx) => {
    // An expired record frees its key.
    await tx
      .delete(idempotencyRecords)
      .where(
        and(
          eq(idempotencyRecords.scope, input.scope),
          eq(idempotencyRecords.key, input.key),
          lte(idempotencyRecords.expiresAt, input.now),
        ),
      );
    const claimed = await tx
      .insert(idempotencyRecords)
      .values({
        scope: input.scope,
        key: input.key,
        endpoint: input.endpoint,
        requestHash,
        createdAt: input.now,
        expiresAt: new Date(input.now.getTime() + IDEMPOTENCY_TTL_MS),
      })
      .onConflictDoNothing()
      .returning({ id: idempotencyRecords.id });
    const claim = claimed[0];
    if (claim) {
      const result = await input.work(tx);
      await tx
        .update(idempotencyRecords)
        .set({ responseStatus: result.status, responseBody: result.body })
        .where(eq(idempotencyRecords.id, claim.id));
      return { replay: false, status: result.status, body: result.body };
    }
    const [existing] = await tx
      .select()
      .from(idempotencyRecords)
      .where(and(eq(idempotencyRecords.scope, input.scope), eq(idempotencyRecords.key, input.key)));
    if (
      !existing ||
      existing.endpoint !== input.endpoint ||
      Buffer.compare(Buffer.from(existing.requestHash), requestHash) !== 0
    ) {
      throw new AppError(
        'idempotency-key-reused',
        'This Idempotency-Key was already used with a different request.',
      );
    }
    if (existing.responseStatus === null) {
      throw new AppError('conflict', 'The original request is still being processed.');
    }
    return { replay: true, status: existing.responseStatus, body: existing.responseBody as T };
  });
}
