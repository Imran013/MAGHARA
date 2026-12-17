// Request/response contracts for `/api/v1/account/**` (api-contracts.md sections 5.2 and 5.9, S7.1).
// Safe to import from client code (no `server-only`).
import { z } from 'zod';
import { nonEmptyPatch, zLine, zMultiline } from './catalog-admin-common';
import {
  customerFullName,
  customerLocaleSchema,
  customerNewPassword,
  customerPhone,
} from './customer-auth';

/** Email is deliberately absent: it changes through the email-change flow only. */
export const profilePatchBody = z
  .strictObject({
    fullName: customerFullName.optional(),
    phone: customerPhone.nullable().optional(),
    preferredLocale: customerLocaleSchema.optional(),
    marketingConsent: z.boolean().optional(),
  })
  .refine(nonEmptyPatch, { message: 'empty_patch' });

export const passwordChangeBody = z.strictObject({
  currentPassword: z.string().min(1).max(1024),
  newPassword: customerNewPassword,
});

export const emailChangeBody = z.strictObject({
  newEmail: z.string().max(300).trim().pipe(z.email().max(254)),
  currentPassword: z.string().min(1).max(1024),
  locale: customerLocaleSchema.optional(),
});

export const emailChangeConfirmBody = z.strictObject({ token: z.string().min(16).max(128) });

export const accountDeletionBody = z.strictObject({
  currentPassword: z.string().min(1).max(1024),
});

const addressFields = {
  label: zLine(60).nullable(),
  recipientName: zLine(120),
  phone: customerPhone,
  city: zLine(80),
  district: zLine(80).nullable(),
  streetLine: zLine(200),
  building: zLine(40).nullable(),
  apartment: zLine(40).nullable(),
  notes: zMultiline(300).nullable(),
};

export const addressCreateBody = z.strictObject({
  ...addressFields,
  label: addressFields.label.optional(),
  district: addressFields.district.optional(),
  building: addressFields.building.optional(),
  apartment: addressFields.apartment.optional(),
  notes: addressFields.notes.optional(),
  isDefault: z.boolean().optional(),
});

export const addressPatchBody = z
  .strictObject({ ...addressFields, isDefault: z.boolean() })
  .partial()
  .refine(nonEmptyPatch, { message: 'empty_patch' });

export const addressParams = z.strictObject({ id: z.uuid() });

export type ProfilePatchBody = z.output<typeof profilePatchBody>;
export type PasswordChangeBody = z.output<typeof passwordChangeBody>;
export type EmailChangeBody = z.output<typeof emailChangeBody>;
export type EmailChangeConfirmBody = z.output<typeof emailChangeConfirmBody>;
export type AccountDeletionBody = z.output<typeof accountDeletionBody>;
export type AddressCreateBody = z.output<typeof addressCreateBody>;
export type AddressPatchBody = z.output<typeof addressPatchBody>;

export interface AccountProfile {
  email: string;
  emailVerified: boolean;
  fullName: string;
  phone: string | null;
  preferredLocale: string;
  marketingConsent: boolean;
}

export interface CustomerAddress {
  id: string;
  label: string | null;
  recipientName: string;
  phone: string;
  city: string;
  district: string | null;
  streetLine: string;
  building: string | null;
  apartment: string | null;
  notes: string | null;
  isDefault: boolean;
}
