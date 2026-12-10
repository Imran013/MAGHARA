import 'server-only';
import { and, eq, gt, sql } from 'drizzle-orm';
import { rateLimits } from '@/db/schema';
import type { Db } from '../context';
import { writeAudit, type AuditRequestMeta } from '../audit';
import { AppError } from '../shared';

/**
 * PostgreSQL-backed counters for security buckets (ADR-019 AR-11, api-contracts section 3).
 * Fixed windows aligned to the window length. Callers decide what a database error means: security
 * buckets fail closed (the route answers 503), never open.
 */
const alignedStart = (now: Date, windowMs: number) =>
  new Date(Math.floor(now.getTime() / windowMs) * windowMs);

/** Atomically counts one event in the current window and returns the new count. */
export async function hit(db: Db, key: string, windowMs: number, now: Date): Promise<number> {
  const windowStart = alignedStart(now, windowMs);
  const [row] = await db
    .insert(rateLimits)
    .values({ key, windowStart, count: 1 })
    .onConflictDoUpdate({
      target: [rateLimits.key, rateLimits.windowStart],
      set: { count: sql`${rateLimits.count} + 1` },
    })
    .returning({ count: rateLimits.count });
  return row?.count ?? 1;
}

/** Count in the current window without counting a new event. */
export async function peek(db: Db, key: string, windowMs: number, now: Date): Promise<number> {
  const [row] = await db
    .select({ count: rateLimits.count })
    .from(rateLimits)
    .where(and(eq(rateLimits.key, key), eq(rateLimits.windowStart, alignedStart(now, windowMs))));
  return row?.count ?? 0;
}

/** Seconds left in the current window (for `Retry-After`). */
export function windowRetryAfter(now: Date, windowMs: number): number {
  return Math.max(
    1,
    Math.ceil((alignedStart(now, windowMs).getTime() + windowMs - now.getTime()) / 1000),
  );
}

/** Starts a lock: the marker row's `window_start` is the lock start (ADR-019 G-2). */
export async function setLock(db: Db, key: string, now: Date): Promise<void> {
  await db.insert(rateLimits).values({ key, windowStart: now, count: 1 }).onConflictDoNothing();
}

/** Remaining lock time in ms, or 0 when the key is not locked. */
export async function lockRemainingMs(
  db: Db,
  key: string,
  lockMs: number,
  now: Date,
): Promise<number> {
  const since = new Date(now.getTime() - lockMs);
  const rows = await db
    .select({ windowStart: rateLimits.windowStart })
    .from(rateLimits)
    .where(and(eq(rateLimits.key, key), gt(rateLimits.windowStart, since)));
  let start = 0;
  for (const r of rows) start = Math.max(start, r.windowStart.getTime());
  return start === 0 ? 0 : Math.max(0, start + lockMs - now.getTime());
}

/** Deletes every row of a key (unlock, successful login, 2FA reset). */
export async function clear(db: Db, key: string): Promise<void> {
  await db.delete(rateLimits).where(eq(rateLimits.key, key));
}

/** Security buckets fail closed: a database fault becomes 503, never "allowed" (ADR-019). */
export async function failClosed<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError('service-unavailable', 'The service is temporarily unavailable.');
  }
}

/** SEC-26: more than this many login failures per minute across all accounts is a spike. */
export const FAILURE_SPIKE_THRESHOLD = 50;
export const FAILURE_SPIKE_WINDOW_MS = 60_000;

/**
 * Counts one login failure for the whole realm and, on the failure that crosses the threshold,
 * writes one `auth.<realm>.login.failure_spike` audit event per window (credential-stuffing
 * signal). The event carries only the threshold and window: no email, IP or account data.
 * Runs in the caller's transaction so it commits with the failure it counts.
 */
export async function recordFailureSpike(
  tx: Db,
  realm: 'customer' | 'staff',
  now: Date,
  request?: AuditRequestMeta,
): Promise<boolean> {
  const count = await hit(tx, `login-fail-all:${realm}`, FAILURE_SPIKE_WINDOW_MS, now);
  if (count !== FAILURE_SPIKE_THRESHOLD + 1) return false;
  await writeAudit(tx, {
    actor: { type: 'system' },
    action: `auth.${realm}.login.failure_spike`,
    metadata: {
      threshold: FAILURE_SPIKE_THRESHOLD,
      windowSeconds: FAILURE_SPIKE_WINDOW_MS / 1000,
    },
    ...(request?.requestId ? { request: { requestId: request.requestId } } : {}),
  });
  return true;
}
