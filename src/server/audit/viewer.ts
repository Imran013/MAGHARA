import 'server-only';
import { and, desc, eq, gte, ilike, lt, or, sql } from 'drizzle-orm';
import { auditLog, customers, staffUsers } from '@/db/schema';
import {
  DEFAULT_ADMIN_PAGE,
  type AuditEntryDto,
  type AuditListQuery,
  type Page,
} from '@/contracts/staff-admin';
import type { Db } from '../context';
import { AppError, escapeLike, signCursor, verifyCursor } from '../shared';
import { redactAuditPayload } from './redact';

/** `audit.read` listing: newest first, filters, signed cursor bound to the filter set. */
export async function listAudit(
  db: Db,
  cursorKey: Uint8Array,
  query: AuditListQuery,
  options: { includeCustomers?: boolean } = {},
): Promise<Page<AuditEntryDto>> {
  const limit = query.limit ?? DEFAULT_ADMIN_PAGE;
  const scope = `audit:${JSON.stringify([
    query.actorId ?? null,
    query.actorQ ?? null,
    options.includeCustomers === true,
    query.action ?? null,
    query.entityType ?? null,
    query.entityId ?? null,
    query.from?.toISOString() ?? null,
    query.to?.toISOString() ?? null,
  ])}`;
  const conds: ReturnType<typeof sql>[] = [];
  if (query.actorId) conds.push(eq(auditLog.actorId, query.actorId));
  if (query.actorQ) {
    const pattern = `%${escapeLike(query.actorQ)}%`;
    const staffMatch = sql`(${auditLog.actorType} = 'staff' AND ${auditLog.actorId} IN (
        SELECT ${staffUsers.id} FROM ${staffUsers}
        WHERE ${or(ilike(staffUsers.fullName, pattern), ilike(staffUsers.email, pattern))}))`;
    // Customer identities need `customers.read`; audit.read alone only resolves staff actors.
    conds.push(
      options.includeCustomers
        ? sql`(${staffMatch}
          OR (${auditLog.actorType} = 'customer' AND ${auditLog.actorId} IN (
            SELECT ${customers.id} FROM ${customers}
            WHERE ${or(ilike(customers.fullName, pattern), ilike(customers.email, pattern))})))`
        : staffMatch,
    );
  }
  if (query.action) conds.push(eq(auditLog.action, query.action));
  if (query.entityType) conds.push(eq(auditLog.entityType, query.entityType));
  if (query.entityId) conds.push(eq(auditLog.entityId, query.entityId));
  if (query.from) conds.push(gte(auditLog.at, query.from));
  if (query.to) conds.push(lt(auditLog.at, query.to));
  if (query.cursor !== undefined) {
    const v = verifyCursor(cursorKey, scope, query.cursor);
    const [ts, id] = v ?? [];
    if (ts === undefined || id === undefined || v?.length !== 2) {
      throw new AppError('validation', 'Request validation failed.', [
        { pointer: '/query/cursor', code: 'invalid_cursor', message: 'Kursor düzgün deyil.' },
      ]);
    }
    conds.push(sql`(${auditLog.at}, ${auditLog.id}) < (${ts}::timestamptz, ${id}::uuid)`);
  }
  const rows = await db
    .select({ row: auditLog, atText: sql<string>`${auditLog.at}::text` })
    .from(auditLog)
    .where(and(...conds))
    .orderBy(desc(auditLog.at), desc(auditLog.id))
    .limit(limit + 1);
  const page = rows.slice(0, limit);
  const last = page[page.length - 1];
  return {
    items: page.map(({ row: r }) => ({
      id: r.id,
      at: r.at.toISOString(),
      actorType: r.actorType,
      actorId: r.actorId,
      permission: r.permission,
      action: r.action,
      entityType: r.entityType,
      entityId: r.entityId,
      // Rows are redacted when written; the viewer redacts again (defence in depth, SEC-49).
      before: redactAuditPayload(r.before ?? null),
      after: redactAuditPayload(r.after ?? null),
      metadata: redactAuditPayload(r.metadata ?? null),
      requestId: r.requestId,
      ip: r.ip,
    })),
    nextCursor:
      rows.length > limit && last ? signCursor(cursorKey, scope, [last.atText, last.row.id]) : null,
  };
}
