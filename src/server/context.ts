import 'server-only';
import type { Logger } from 'pino';
import type { Db } from '@/db/driver';
import type { Clock } from './shared/time';

export type Actor =
  | { readonly kind: 'anonymous' }
  | { readonly kind: 'customer'; readonly id: string }
  | { readonly kind: 'staff'; readonly id: string }
  | { readonly kind: 'system'; readonly name: string };

/**
 * Per-unit-of-work context (request, job, test). `defineRoute` and the job runner always set `db`;
 * a route that declares `db: false` (health probes) gets a stub that throws on use.
 */
export interface Ctx {
  readonly actor: Actor;
  readonly requestId: string;
  readonly now: Clock;
  readonly logger: Logger;
  readonly db: Db;
}

export const ANONYMOUS: Actor = { kind: 'anonymous' };

export type { Db } from '@/db/driver';

/**
 * Database entry points for route handlers (src/app may not import `@/db` directly).
 * Loaded lazily so importing this file for types or ANONYMOUS stays cheap.
 */
export async function getDb(): Promise<Db> {
  return (await import('@/db/client')).getDb();
}

export async function checkDatabaseReadiness(): Promise<
  { ready: true } | { ready: false; reason: 'database_unreachable' | 'migrations_behind' }
> {
  const [{ checkReadiness }, db] = await Promise.all([import('@/db/ready'), getDb()]);
  return checkReadiness(db);
}
