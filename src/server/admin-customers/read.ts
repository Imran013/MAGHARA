import 'server-only';
import { and, desc, eq, ilike, or, sql } from 'drizzle-orm';
import { customers, orders } from '@/db/schema';
import type {
  AdminCustomerDetailView,
  AdminCustomerListItem,
  AdminCustomerListQuery,
  AdminCustomerStatus,
} from '@/contracts/admin-customers';
import type { DeliveryProgressStatus, OrderStatus, PaymentStatus } from '@/contracts/orders';
import { DEFAULT_ADMIN_PAGE, type Page } from '@/contracts/staff-admin';
import { azn } from '../catalog-public';
import type { Db } from '../context';
import { AppError, escapeLike, signCursor, verifyCursor } from '../shared';

type CustomerRow = typeof customers.$inferSelect;

/** Anonymised rows keep a placeholder name and email; the API shows no personal data for them. */
function toListItem(c: CustomerRow): AdminCustomerListItem {
  const gone = c.status === 'anonymised';
  return {
    id: c.id,
    status: c.status as AdminCustomerStatus,
    fullName: gone ? null : c.fullName,
    email: gone ? null : c.email,
    phone: gone ? null : c.phone,
    createdAt: c.createdAt.toISOString(),
    lastLoginAt: c.lastLoginAt?.toISOString() ?? null,
  };
}

/** Newest first, keyset `(created_at, id)` descending. A cursor fits only its filters. */
export async function listAdminCustomers(
  db: Db,
  cursorKey: Uint8Array,
  query: AdminCustomerListQuery,
): Promise<Page<AdminCustomerListItem>> {
  const limit = query.limit ?? DEFAULT_ADMIN_PAGE;
  const scope = `admin-customers:${query.q ?? ''}|${query.status ?? ''}`;
  let after;
  if (query.cursor !== undefined) {
    const v = verifyCursor(cursorKey, scope, query.cursor);
    const [ts, id] = v ?? [];
    if (ts === undefined || id === undefined || v?.length !== 2) {
      throw new AppError('validation', 'Request validation failed.', [
        { pointer: '/query/cursor', code: 'invalid_cursor', message: 'Kursor düzgün deyil.' },
      ]);
    }
    after = sql`(${customers.createdAt}, ${customers.id}) < (${ts}::timestamptz, ${id}::uuid)`;
  }
  const like = query.q === undefined ? undefined : `%${escapeLike(query.q)}%`;
  const rows = await db
    .select({ customer: customers, atText: sql<string>`${customers.createdAt}::text` })
    .from(customers)
    .where(
      and(
        query.status ? eq(customers.status, query.status) : undefined,
        like === undefined
          ? undefined
          : or(
              ilike(customers.fullName, like),
              ilike(sql`${customers.email}::text`, like),
              ilike(customers.phone, like),
            ),
        after,
      ),
    )
    .orderBy(desc(customers.createdAt), desc(customers.id))
    .limit(limit + 1);
  const page = rows.slice(0, limit);
  const last = page[page.length - 1];
  return {
    items: page.map((r) => toListItem(r.customer)),
    nextCursor:
      rows.length > limit && last
        ? signCursor(cursorKey, scope, [last.atText, last.customer.id])
        : null,
  };
}

const ORDER_SUMMARY_LIMIT = 50;

/** Profile, status and recent order summaries. Never selects credentials or session data. */
export async function getAdminCustomer(db: Db, id: string): Promise<AdminCustomerDetailView> {
  const [customer] = await db.select().from(customers).where(eq(customers.id, id));
  if (!customer) throw new AppError('not-found', 'Not found.');
  const [recent, [counted]] = await Promise.all([
    db
      .select()
      .from(orders)
      .where(eq(orders.customerId, id))
      .orderBy(desc(orders.placedAt), desc(orders.id))
      .limit(ORDER_SUMMARY_LIMIT),
    db
      .select({ n: sql<number>`count(*)::int` })
      .from(orders)
      .where(eq(orders.customerId, id)),
  ]);
  const gone = customer.status === 'anonymised';
  return {
    ...toListItem(customer),
    emailVerified: !gone && customer.emailVerifiedAt !== null,
    marketingConsent: customer.marketingConsent,
    preferredLocale: customer.preferredLocale,
    termsAcceptedAt: customer.termsAcceptedAt.toISOString(),
    anonymisedAt: customer.anonymisedAt?.toISOString() ?? null,
    orderCount: counted?.n ?? 0,
    orders: recent.map((o) => ({
      id: o.id,
      orderNumber: o.number,
      status: o.status as OrderStatus,
      paymentStatus: o.paymentStatus as PaymentStatus,
      deliveryStatus: o.deliveryStatus as DeliveryProgressStatus,
      total: azn(o.totalMinor),
      placedAt: o.placedAt.toISOString(),
    })),
  };
}
