// Framework-free request/response contracts for customer auth (api-contracts.md section 5.2).
// Safe to import from client code (no `server-only`).
import { z } from 'zod';

const codePoints = (s: string): number => [...s].length;

export const CUSTOMER_PASSWORD_MIN = 10;
export const CUSTOMER_PASSWORD_MAX = 128;
/** Login accepts any bounded string: policy is enforced where a password is set, never at login. */
const LOGIN_PASSWORD_MAX_UNITS = 1024;

const email = z.string().max(300).trim().pipe(z.email().max(254));

/** SEC-23: 10-128 code points after NFKC; common-password and context checks run in the service. */
export const customerNewPassword = z
  .string()
  .max(LOGIN_PASSWORD_MAX_UNITS)
  .refine((v) => codePoints(v.normalize('NFKC')) >= CUSTOMER_PASSWORD_MIN, {
    message: 'too_short',
  })
  .refine((v) => codePoints(v.normalize('NFKC')) <= CUSTOMER_PASSWORD_MAX, {
    message: 'too_long',
  });

/** Display name: no control or format (bidi) characters, 1-120 code points after trimming. */
export const customerFullName = z
  .string()
  .max(400)
  .transform((v) => v.normalize('NFC').trim())
  .pipe(
    z
      .string()
      .min(1)
      .refine((v) => codePoints(v) <= 120, { message: 'too_long' })
      .refine((v) => !/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(v), { message: 'invalid_characters' }),
  );

/** E.164 after removing spaces, dashes, dots and parentheses (matches `customers_phone_ck`). */
export const customerPhone = z
  .string()
  .max(40)
  .transform((v) => v.replace(/[\s\-().]/g, ''))
  .pipe(z.string().regex(/^\+[1-9][0-9]{7,14}$/));

export const customerLocaleSchema = z.enum(['az', 'en']);

export const registerBody = z.strictObject({
  email,
  password: customerNewPassword,
  fullName: customerFullName,
  phone: customerPhone.optional(),
  /** Terms must be accepted explicitly (S1.6). */
  termsAccepted: z.literal(true),
  /** Unchecked by default (ADR-021): absent means no consent. */
  marketingConsent: z.boolean().default(false),
  locale: customerLocaleSchema.optional(),
});

export const loginBody = z.strictObject({
  email,
  password: z.string().min(1).max(LOGIN_PASSWORD_MAX_UNITS),
});

export const tokenField = z.string().min(16).max(128);

export const verifyEmailBody = z.strictObject({ token: tokenField });
export const resendVerificationBody = z.strictObject({ locale: customerLocaleSchema.optional() });

export const passwordResetRequestBody = z.strictObject({
  email,
  locale: customerLocaleSchema.optional(),
});
export const passwordResetConfirmBody = z.strictObject({
  token: tokenField,
  newPassword: customerNewPassword,
});

export type RegisterBody = z.output<typeof registerBody>;
export type LoginBody = z.output<typeof loginBody>;
export type PasswordResetConfirmBody = z.output<typeof passwordResetConfirmBody>;

/** Body of `GET /auth/me`. */
export interface CustomerMe {
  id: string;
  email: string;
  fullName: string;
  phone: string | null;
  emailVerified: boolean;
  marketingConsent: boolean;
  preferredLocale: string;
  session: { expiresAt: string; absoluteExpiresAt: string };
}
