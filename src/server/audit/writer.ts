import 'server-only';
import { createHash } from 'node:crypto';
import { isIP } from 'node:net';
import { auditLog } from '@/db/schema';
import type { Db } from '../context';
import { redactAuditPayload } from './redact';

export interface AuditRequestMeta {
  readonly requestId?: string | undefined;
  /** Trusted client IP (SEC-12); anything that is not an IP address is dropped. */
  readonly ip?: string | undefined;
  readonly userAgent?: string | undefined;
}

export interface AuditEntry {
  readonly actor:
    | { readonly type: 'staff' | 'customer'; readonly id: string | null }
    | { readonly type: 'system' | 'provider' };
  /** Permission used for the action; omitted for auth events. */
  readonly permission?: string;
  /** Stable action code. `actor_id` may be NULL only for `auth.*` actions (table CHECK). */
  readonly action: string;
  readonly entityType?: string;
  readonly entityId?: string | null;
  readonly before?: object | null;
  readonly after?: object | null;
  readonly metadata?: Record<string, unknown>;
  readonly request?: AuditRequestMeta;
}

const clean = (v: object | null | undefined): Record<string, unknown> | null => {
  if (v === null || v === undefined) return null;
  return redactAuditPayload(v) as Record<string, unknown>;
};

/**
 * Appends one audit row using the caller's transaction handle (`tx`), so the row commits or rolls
 * back together with the change it describes (SEC-49). If the insert fails the caller's
 * transaction fails. Payloads are redacted here, whatever the caller passed.
 */
export async function writeAudit(tx: Db, entry: AuditEntry): Promise<void> {
  // `uaHash` (a SHA-256 of the user agent, G-12) is added after redaction: its key name would
  // otherwise match the secret-looking `hash` rule.
  const ua = entry.request?.userAgent;
  const metadata = {
    ...(clean(entry.metadata) ?? {}),
    ...(ua ? { uaHash: createHash('sha256').update(ua).digest('hex') } : {}),
  };
  const ip = entry.request?.ip;
  await tx.insert(auditLog).values({
    actorType: entry.actor.type,
    actorId: 'id' in entry.actor ? entry.actor.id : null,
    permission: entry.permission ?? null,
    action: entry.action,
    entityType: entry.entityType ?? null,
    entityId: entry.entityId ?? null,
    before: clean(entry.before),
    after: clean(entry.after),
    metadata: Object.keys(metadata).length > 0 ? metadata : null,
    requestId: entry.request?.requestId?.slice(0, 128) ?? null,
    ip: ip !== undefined && isIP(ip) !== 0 ? ip : null,
  });
}
