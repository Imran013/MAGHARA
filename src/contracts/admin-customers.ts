// Request/response contracts for `/api/v1/admin/customers/**` (api-contracts.md S7.6, ADR-021).
// Safe to import from client code (no `server-only`).
import { z } from 'zod';
import type { PublicMoney } from './catalog-public';
import type { DeliveryProgressStatus, OrderStatus, PaymentStatus } from './orders';

export const CUSTOMER_STATUSES = ['active', 'disabled', 'anonymised'] as const;
export type AdminCustomerStatus = (typeof CUSTOMER_STATUSES)[number];

const limit = z
  .string()
  .regex(/^\d{1,3}$/)
  .transform(Number)
  .pipe(z.int().min(1).max(200))
  .optional();

/** `q` is a case-insensitive substring of name, email or phone. */
export const adminCustomerListQuery = z.strictObject({
  limit,
  cursor: z.string().min(1).max(512).optional(),
  q: z.string().trim().min(2).max(100).optional(),
  status: z.enum(CUSTOMER_STATUSES).optional(),
});
export type AdminCustomerListQuery = z.output<typeof adminCustomerListQuery>;

const note = z.string().trim().min(3).max(300);

export const adminCustomerDisableBody = z.strictObject({ reason: note.optional() });
export type AdminCustomerDisableBody = z.output<typeof adminCustomerDisableBody>;

/** Where and how the erasure request was received (outside the site); recorded in the audit trail. */
export const adminCustomerErasureBody = z.strictObject({ note });
export type AdminCustomerErasureBody = z.output<typeof adminCustomerErasureBody>;

export const adminCustomerExportQuery = z.strictObject({
  format: z.enum(['json', 'csv']).optional(),
});
export type AdminCustomerExportQuery = z.output<typeof adminCustomerExportQuery>;

/** Anonymised customers carry no personal data: name, email and phone are null. */
export interface AdminCustomerListItem {
  readonly id: string;
  readonly status: AdminCustomerStatus;
  readonly fullName: string | null;
  readonly email: string | null;
  readonly phone: string | null;
  readonly createdAt: string;
  readonly lastLoginAt: string | null;
}

export interface AdminCustomerOrderSummary {
  readonly id: string;
  readonly orderNumber: string;
  readonly status: OrderStatus;
  readonly paymentStatus: PaymentStatus;
  readonly deliveryStatus: DeliveryProgressStatus;
  readonly total: PublicMoney;
  readonly placedAt: string;
}

export interface AdminCustomerDetailView extends AdminCustomerListItem {
  readonly emailVerified: boolean;
  readonly marketingConsent: boolean;
  readonly preferredLocale: string;
  readonly termsAcceptedAt: string;
  readonly anonymisedAt: string | null;
  readonly orderCount: number;
  /** Newest first, at most 50. */
  readonly orders: readonly AdminCustomerOrderSummary[];
}

export interface AdminCustomerStatusResult {
  readonly id: string;
  readonly status: AdminCustomerStatus;
}

export interface AdminCustomerErasureResult {
  readonly id: string;
  readonly recorded: true;
}

export interface AdminCustomerExportRow {
  readonly id: string;
  readonly fullName: string;
  readonly email: string;
  readonly phone: string | null;
  readonly status: AdminCustomerStatus;
  readonly emailVerified: boolean;
  readonly marketingConsent: boolean;
  readonly preferredLocale: string;
  readonly createdAt: string;
  readonly lastLoginAt: string | null;
}
