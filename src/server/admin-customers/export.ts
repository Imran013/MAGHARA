import 'server-only';
import { asc, ne } from 'drizzle-orm';
import { customers } from '@/db/schema';
import type { AdminCustomerExportRow, AdminCustomerStatus } from '@/contracts/admin-customers';
import { writeAudit, type AuditRequestMeta } from '../audit';
import type { Db } from '../context';

/** Hard cap so one request cannot read the whole table into memory. */
export const EXPORT_MAX_ROWS = 50_000;

/**
 * `customers.export`: every non-anonymised customer with contact data. The audit row holds the row
 * count and format only, never the data, and commits with the read.
 */
export async function exportCustomers(
  db: Db,
  input: { staffId: string; format: 'json' | 'csv'; request: AuditRequestMeta },
): Promise<AdminCustomerExportRow[]> {
  return db.transaction(async (tx) => {
    const rows = await tx
      .select()
      .from(customers)
      .where(ne(customers.status, 'anonymised'))
      .orderBy(asc(customers.createdAt), asc(customers.id))
      .limit(EXPORT_MAX_ROWS);
    await writeAudit(tx, {
      actor: { type: 'staff', id: input.staffId },
      permission: 'customers.export',
      action: 'customer.export',
      entityType: 'customer',
      metadata: { rowCount: rows.length, format: input.format },
      request: input.request,
    });
    return rows.map((c) => ({
      id: c.id,
      fullName: c.fullName,
      email: c.email,
      phone: c.phone,
      status: c.status as AdminCustomerStatus,
      emailVerified: c.emailVerifiedAt !== null,
      marketingConsent: c.marketingConsent,
      preferredLocale: c.preferredLocale,
      createdAt: c.createdAt.toISOString(),
      lastLoginAt: c.lastLoginAt?.toISOString() ?? null,
    }));
  });
}

const COLUMNS = [
  'id',
  'fullName',
  'email',
  'phone',
  'status',
  'emailVerified',
  'marketingConsent',
  'preferredLocale',
  'createdAt',
  'lastLoginAt',
] as const satisfies readonly (keyof AdminCustomerExportRow)[];

/** RFC 4180 quoting plus a leading quote on cells a spreadsheet would run as a formula. */
function cell(value: string | boolean | null): string {
  if (value === null) return '';
  let text = String(value);
  if (/^[=+\-@\t\r]/.test(text) && !/^\+[0-9]{8,15}$/.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function formatCustomerExport(
  rows: readonly AdminCustomerExportRow[],
  format: 'json' | 'csv',
): { body: string; contentType: string; filename: string } {
  if (format === 'json') {
    return {
      body: JSON.stringify({ items: rows }),
      contentType: 'application/json; charset=utf-8',
      filename: 'customers.json',
    };
  }
  const lines = [COLUMNS.join(',')];
  for (const row of rows) lines.push(COLUMNS.map((k) => cell(row[k])).join(','));
  return {
    body: `${lines.join('\r\n')}\r\n`,
    contentType: 'text/csv; charset=utf-8',
    filename: 'customers.csv',
  };
}
