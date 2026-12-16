import 'server-only';
import { and, asc, count, desc, eq } from 'drizzle-orm';
import { consentRecord, customerAddresses, customers } from '@/db/schema';
import type {
  AccountProfile,
  AddressCreateBody,
  AddressPatchBody,
  CustomerAddress,
  ProfilePatchBody,
} from '@/contracts/account';
import { writeAudit } from '../audit';
import type { Db } from '../context';
import { AppError } from '../shared';
import { MAX_ADDRESSES, PRIVACY_NOTICE_VERSION } from './constants';
import type { CustomerRequest } from './service';

// Every function takes the customer id from the session, never from the request (object-level authz).

const notFound = () => new AppError('not-found', 'Not found.');

const profileColumns = {
  email: customers.email,
  emailVerifiedAt: customers.emailVerifiedAt,
  fullName: customers.fullName,
  phone: customers.phone,
  preferredLocale: customers.preferredLocale,
  marketingConsent: customers.marketingConsent,
};

function toProfile(
  row: Omit<AccountProfile, 'emailVerified'> & { emailVerifiedAt: Date | null },
): AccountProfile {
  const { emailVerifiedAt, ...rest } = row;
  return { ...rest, emailVerified: emailVerifiedAt !== null };
}

export async function getProfile(db: Db, customerId: string): Promise<AccountProfile> {
  const [row] = await db.select(profileColumns).from(customers).where(eq(customers.id, customerId));
  if (!row) throw notFound();
  return toProfile(row);
}

/**
 * `PATCH /account`. A changed marketing choice updates the cached value and appends a ledger row in
 * the same transaction; repeating the current value appends nothing, so a retry is harmless.
 */
export async function updateProfile(
  db: Db,
  req: CustomerRequest,
  customerId: string,
  patch: ProfilePatchBody,
): Promise<AccountProfile> {
  return db.transaction(async (tx) => {
    const [current] = await tx
      .select({ marketingConsent: customers.marketingConsent })
      .from(customers)
      .where(eq(customers.id, customerId))
      .for('no key update');
    if (!current) throw notFound();
    const { marketingConsent, ...fields } = patch;
    const consent =
      marketingConsent !== undefined && marketingConsent !== current.marketingConsent
        ? marketingConsent
        : undefined;
    const [row] = await tx
      .update(customers)
      .set({
        ...fields,
        ...(consent === undefined
          ? {}
          : { marketingConsent: consent, marketingConsentAt: consent ? req.now : null }),
        updatedAt: req.now,
      })
      .where(eq(customers.id, customerId))
      .returning(profileColumns);
    if (!row) throw notFound();
    if (consent !== undefined) {
      await tx.insert(consentRecord).values({
        customerId,
        purpose: 'marketing_email',
        granted: consent,
        noticeVersion: PRIVACY_NOTICE_VERSION,
        source: 'account_settings',
        requestId: req.requestId?.slice(0, 128) ?? null,
      });
    }
    await writeAudit(tx, {
      actor: { type: 'customer', id: customerId },
      action: 'account.profile.updated',
      entityType: 'customer',
      entityId: customerId,
      // Field names only, never values (personal data).
      metadata: { fields: Object.keys(patch) },
      request: req,
    });
    return toProfile(row);
  });
}

const addressColumns = {
  id: customerAddresses.id,
  label: customerAddresses.label,
  recipientName: customerAddresses.recipientName,
  phone: customerAddresses.phone,
  city: customerAddresses.city,
  district: customerAddresses.district,
  streetLine: customerAddresses.streetLine,
  building: customerAddresses.building,
  apartment: customerAddresses.apartment,
  notes: customerAddresses.notes,
  isDefault: customerAddresses.isDefault,
};

const owned = (customerId: string, id: string) =>
  and(eq(customerAddresses.id, id), eq(customerAddresses.customerId, customerId));

/** Serialises address writes of one customer (same lock as the `limit_addresses` trigger). */
async function lockCustomer(tx: Db, customerId: string): Promise<void> {
  await tx
    .select({ id: customers.id })
    .from(customers)
    .where(eq(customers.id, customerId))
    .for('no key update');
}

async function clearDefault(tx: Db, customerId: string, now: Date): Promise<void> {
  await tx
    .update(customerAddresses)
    .set({ isDefault: false, updatedAt: now })
    .where(
      and(eq(customerAddresses.customerId, customerId), eq(customerAddresses.isDefault, true)),
    );
}

async function auditAddress(
  tx: Db,
  req: CustomerRequest,
  customerId: string,
  action: 'created' | 'updated' | 'deleted',
  id: string,
): Promise<void> {
  await writeAudit(tx, {
    actor: { type: 'customer', id: customerId },
    action: `account.address.${action}`,
    entityType: 'customer_address',
    entityId: id,
    request: req,
  });
}

export async function listAddresses(db: Db, customerId: string): Promise<CustomerAddress[]> {
  return db
    .select(addressColumns)
    .from(customerAddresses)
    .where(eq(customerAddresses.customerId, customerId))
    .orderBy(
      desc(customerAddresses.isDefault),
      asc(customerAddresses.createdAt),
      asc(customerAddresses.id),
    );
}

export async function createAddress(
  db: Db,
  req: CustomerRequest,
  customerId: string,
  input: AddressCreateBody,
): Promise<CustomerAddress> {
  return db.transaction(async (tx) => {
    await lockCustomer(tx, customerId);
    const [existing] = await tx
      .select({ n: count() })
      .from(customerAddresses)
      .where(eq(customerAddresses.customerId, customerId));
    if ((existing?.n ?? 0) >= MAX_ADDRESSES) {
      throw new AppError('conflict', `At most ${MAX_ADDRESSES} addresses can be saved.`);
    }
    if (input.isDefault) await clearDefault(tx, customerId, req.now);
    const [row] = await tx
      .insert(customerAddresses)
      .values({ ...input, customerId, createdAt: req.now, updatedAt: req.now })
      .returning(addressColumns);
    if (!row) throw new Error('address insert returned no row');
    await auditAddress(tx, req, customerId, 'created', row.id);
    return row;
  });
}

export async function updateAddress(
  db: Db,
  req: CustomerRequest,
  customerId: string,
  id: string,
  patch: AddressPatchBody,
): Promise<CustomerAddress> {
  return db.transaction(async (tx) => {
    await lockCustomer(tx, customerId);
    // Ownership first: a foreign or unknown id must not touch this customer's default.
    const [found] = await tx
      .select({ id: customerAddresses.id })
      .from(customerAddresses)
      .where(owned(customerId, id));
    if (!found) throw notFound();
    if (patch.isDefault) await clearDefault(tx, customerId, req.now);
    const [row] = await tx
      .update(customerAddresses)
      .set({ ...patch, updatedAt: req.now })
      .where(owned(customerId, id))
      .returning(addressColumns);
    if (!row) throw notFound();
    await auditAddress(tx, req, customerId, 'updated', id);
    return row;
  });
}

/** Deleting the default leaves no default; nothing is promoted. */
export async function deleteAddress(
  db: Db,
  req: CustomerRequest,
  customerId: string,
  id: string,
): Promise<void> {
  await db.transaction(async (tx) => {
    const deleted = await tx
      .delete(customerAddresses)
      .where(owned(customerId, id))
      .returning({ id: customerAddresses.id });
    if (deleted.length === 0) throw notFound();
    await auditAddress(tx, req, customerId, 'deleted', id);
  });
}
