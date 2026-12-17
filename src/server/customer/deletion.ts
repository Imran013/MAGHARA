import 'server-only';
import { and, eq, inArray, isNull } from 'drizzle-orm';
import {
  authTokens,
  consentRecord,
  customerAddresses,
  customers,
  orderAccessTokens,
  orderAddresses,
  orderLines,
  orders,
} from '@/db/schema';
import type { AccountDeletionBody } from '@/contracts/account';
import { writeAudit } from '../audit';
import type { CustomerPrincipal, Db } from '../context';
import { failClosed, hit } from '../ratelimit';
import { AppError, verifyPassword } from '../shared';
import {
  PASSWORD_CHANGE_LIMIT,
  PASSWORD_CHANGE_WINDOW_MS,
  PRIVACY_NOTICE_VERSION,
} from './constants';
import { accountDeletedMail, asMailLocale } from './mail';
import { dispatch, limitIp, rateLimited, type CustomerRequest, type MailDeps } from './service';
import { revokeAllCustomerSessions } from './sessions';

export type DeletionResult = { ok: true } | { ok: false; reason: 'invalid_password' };

/**
 * `POST /account/deletion` (SEC-31, NFR-02). One transaction anonymises the customer, deletes saved
 * addresses, revokes sessions and tokens, strips contact data from the customer's orders (totals,
 * lines and payments stay) and writes one audit row without personal data. The confirmation goes to
 * the pre-anonymisation address only after the commit. The row is locked `FOR UPDATE` and the
 * verified hash is re-checked, so a concurrent login, password change or second deletion either
 * finishes first (this request then answers 401 and changes nothing) or waits and sees `anonymised`.
 */
export async function deleteCustomerAccount(
  db: Db,
  req: CustomerRequest,
  deps: MailDeps,
  principal: CustomerPrincipal,
  input: AccountDeletionBody,
): Promise<DeletionResult> {
  const { customerId } = principal;
  const stale = () => new AppError('unauthenticated', 'Authentication required.');
  await limitIp(db, req, 'account-deletion');
  const attempts = await failClosed(() =>
    hit(db, `customer-account-deletion-acct:${customerId}`, PASSWORD_CHANGE_WINDOW_MS, req.now),
  );
  if (attempts > PASSWORD_CHANGE_LIMIT) throw rateLimited(req.now, PASSWORD_CHANGE_WINDOW_MS);

  const [user] = await db
    .select({ passwordHash: customers.passwordHash, locale: customers.preferredLocale })
    .from(customers)
    .where(and(eq(customers.id, customerId), eq(customers.status, 'active')));
  const storedHash = user?.passwordHash;
  if (!user || !storedHash) throw stale();
  if (!(await verifyPassword(storedHash, input.currentPassword, 'customer'))) {
    await writeAudit(db, {
      actor: { type: 'customer', id: customerId },
      action: 'account.deletion.failed',
      entityType: 'customer',
      entityId: customerId,
      request: req,
    });
    return { ok: false, reason: 'invalid_password' };
  }

  await db.transaction(async (tx) => {
    const [locked] = await tx
      .select({
        passwordHash: customers.passwordHash,
        marketingConsent: customers.marketingConsent,
      })
      .from(customers)
      .where(and(eq(customers.id, customerId), eq(customers.status, 'active')))
      .for('update');
    if (!locked || locked.passwordHash !== storedHash) throw stale();

    await tx
      .update(customers)
      .set({
        status: 'anonymised',
        anonymisedAt: req.now,
        // The id is random and not personal; the `.invalid` TLD can never deliver or resolve.
        email: `anonymised-${customerId}@anonymised.invalid`,
        fullName: 'Anonymised',
        phone: null,
        passwordHash: null,
        emailVerifiedAt: null,
        marketingConsent: false,
        marketingConsentAt: null,
        updatedAt: req.now,
      })
      .where(eq(customers.id, customerId));
    if (locked.marketingConsent) {
      await tx.insert(consentRecord).values({
        customerId,
        purpose: 'marketing_email',
        granted: false,
        noticeVersion: PRIVACY_NOTICE_VERSION,
        source: 'account_settings',
        requestId: req.requestId?.slice(0, 128) ?? null,
      });
    }
    await tx.delete(customerAddresses).where(eq(customerAddresses.customerId, customerId));
    await revokeAllCustomerSessions(tx, customerId, req.now);
    // Deleted, not closed: an unused `email_change` row carries the new address in `target_email`.
    await tx
      .delete(authTokens)
      .where(and(eq(authTokens.customerId, customerId), isNull(authTokens.usedAt)));

    // Orders stay (financial records); only contact and address snapshots and gift messages go.
    // The parent order is marked anonymised first: the immutability triggers allow the rest then.
    const orderIds = tx
      .select({ id: orders.id })
      .from(orders)
      .where(eq(orders.customerId, customerId));
    await tx
      .update(orders)
      .set({
        anonymisedAt: req.now,
        contactEmail: null,
        contactPhone: null,
        contactName: null,
        notesCustomer: null,
      })
      .where(and(eq(orders.customerId, customerId), isNull(orders.anonymisedAt)));
    await tx
      .update(orderAddresses)
      .set({
        recipientName: null,
        phone: null,
        city: null,
        district: null,
        streetLine: null,
        building: null,
        apartment: null,
        notes: null,
      })
      .where(inArray(orderAddresses.orderId, orderIds));
    await tx
      .update(orderLines)
      .set({ giftMessage: null })
      .where(inArray(orderLines.orderId, orderIds));
    await tx
      .update(orderAccessTokens)
      .set({ revokedAt: req.now })
      .where(
        and(inArray(orderAccessTokens.orderId, orderIds), isNull(orderAccessTokens.revokedAt)),
      );

    // SEAM (ADR-021 section 2, MG-190): null `customers.analytics_subject_id` and call
    // `analytics.erase_subject(...)` here. Neither the column nor the definer functions exist yet
    // (analytics schema not migrated), so nothing is erased; a follow-up must add both.

    await writeAudit(tx, {
      actor: { type: 'customer', id: customerId },
      action: 'account.deletion.completed',
      entityType: 'customer',
      entityId: customerId,
      request: req,
    });
  });

  dispatch(
    deps,
    accountDeletedMail({
      to: principal.email,
      fullName: principal.emailVerified ? principal.fullName : null,
      locale: asMailLocale(user.locale),
    }),
  );
  return { ok: true };
}
