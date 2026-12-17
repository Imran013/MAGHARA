import 'server-only';
import { eq } from 'drizzle-orm';
import { customers } from '@/db/schema';
import type {
  AdminCustomerDisableBody,
  AdminCustomerErasureBody,
  AdminCustomerErasureResult,
  AdminCustomerStatusResult,
} from '@/contracts/admin-customers';
import { writeAudit, type AuditRequestMeta } from '../audit';
import type { Db } from '../context';
import { revokeAllCustomerSessions } from '../customer';
import { AppError } from '../shared';

interface StaffAction {
  readonly customerId: string;
  readonly staffId: string;
  readonly now: Date;
  readonly request: AuditRequestMeta;
}

async function lockCustomer(tx: Db, id: string) {
  const [row] = await tx
    .select({ id: customers.id, status: customers.status })
    .from(customers)
    .where(eq(customers.id, id))
    .for('update');
  if (!row) throw new AppError('not-found', 'Not found.');
  return row;
}

/**
 * `customers.write`: sets `disabled`, ends every session and audits, in one transaction. Repeating
 * it on a disabled customer changes nothing and writes nothing. An anonymised customer cannot be
 * disabled (409).
 */
export async function disableCustomer(
  db: Db,
  input: StaffAction & { body: AdminCustomerDisableBody },
): Promise<AdminCustomerStatusResult> {
  const { customerId, staffId, now, body } = input;
  return db.transaction(async (tx) => {
    const row = await lockCustomer(tx, customerId);
    if (row.status === 'disabled') return { id: row.id, status: 'disabled' as const };
    if (row.status !== 'active') {
      throw new AppError('invalid-state-transition', 'This status change is not allowed.');
    }
    await tx
      .update(customers)
      .set({ status: 'disabled', updatedAt: now })
      .where(eq(customers.id, customerId));
    await revokeAllCustomerSessions(tx, customerId, now);
    await writeAudit(tx, {
      actor: { type: 'staff', id: staffId },
      permission: 'customers.write',
      action: 'customer.disable',
      entityType: 'customer',
      entityId: customerId,
      before: { status: row.status },
      after: { status: 'disabled' },
      metadata: body.reason === undefined ? {} : { reasonLength: body.reason.length },
      request: input.request,
    });
    return { id: row.id, status: 'disabled' as const };
  });
}

/**
 * `customers.write`: records that an analytics-erasure request arrived outside the site (ADR-021).
 * Audit entry only; the erasure itself stays a separate, marked seam. The note is not stored,
 * only its length, because it may contain personal data.
 */
export async function requestAnalyticsErasure(
  db: Db,
  input: StaffAction & { body: AdminCustomerErasureBody },
): Promise<AdminCustomerErasureResult> {
  const { customerId, staffId, body } = input;
  return db.transaction(async (tx) => {
    await lockCustomer(tx, customerId);
    await writeAudit(tx, {
      actor: { type: 'staff', id: staffId },
      permission: 'customers.write',
      action: 'customer.analytics_erasure.request',
      entityType: 'customer',
      entityId: customerId,
      metadata: { noteLength: body.note.length },
      request: input.request,
    });
    return { id: customerId, recorded: true as const };
  });
}
