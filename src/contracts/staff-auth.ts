// Framework-free request/response contracts for staff auth (api-contracts.md section 5.3).
// Safe to import from client code (no `server-only`).
import { z } from 'zod';

/** Code points, not UTF-16 units (SEC-23). */
const codePoints = (s: string): number => [...s].length;

export const STAFF_PASSWORD_MIN = 12;
export const STAFF_PASSWORD_MAX = 128;
/** Login accepts any bounded string: policy is enforced where a password is set, never at login. */
const LOGIN_PASSWORD_MAX_UNITS = 1024;

const email = z.string().max(300).trim().pipe(z.email().max(254));

/** Six digits; the UI may show a space in the middle, it is removed before parsing. */
export const totpCodeSchema = z
  .string()
  .max(16)
  .transform((v) => v.replace(/[\s-]/g, ''))
  .pipe(z.string().regex(/^\d{6}$/));

/** 24 base32 characters (shown in groups of 4); separators are tolerated. */
export const recoveryCodeSchema = z
  .string()
  .max(48)
  .transform((v) => v.replace(/[\s-]/g, '').toUpperCase())
  .pipe(z.string().regex(/^[A-Z2-7]{24}$/));

export const staffLoginBody = z.strictObject({
  email,
  password: z.string().min(1).max(LOGIN_PASSWORD_MAX_UNITS),
});

export const staffTotpBody = z.strictObject({ code: totpCodeSchema });

/** Enrolment is two calls: `{}` starts it (returns the secret once), `{ code }` activates it. */
export const staffEnrollBody = z.union([
  z.strictObject({ code: totpCodeSchema }),
  z.strictObject({}),
]);

export const staffRecoveryBody = z.strictObject({ recoveryCode: recoveryCodeSchema });

export const staffStepUpBody = z.union([
  z.strictObject({ totpCode: totpCodeSchema }),
  z.strictObject({ recoveryCode: recoveryCodeSchema }),
]);

export const staffInviteAcceptBody = z.strictObject({
  token: z.string().min(16).max(128),
  newPassword: z
    .string()
    .max(LOGIN_PASSWORD_MAX_UNITS)
    .refine((v) => codePoints(v.normalize('NFKC')) >= STAFF_PASSWORD_MIN, {
      message: 'too_short',
    })
    .refine((v) => codePoints(v.normalize('NFKC')) <= STAFF_PASSWORD_MAX, {
      message: 'too_long',
    }),
});

export type StaffLoginBody = z.output<typeof staffLoginBody>;
export type StaffEnrollBody = z.output<typeof staffEnrollBody>;
export type StaffStepUpBody = z.output<typeof staffStepUpBody>;

/** Body of a 200 from login: the next step of the second factor. */
export interface StaffLoginResult {
  state: 'two-factor-required';
  /** `verify`: enter a TOTP or recovery code. `enroll`: TOTP is not set up yet. */
  method: 'verify' | 'enroll';
}

export interface StaffMe {
  id: string;
  email: string;
  fullName: string;
  role: { id: string; name: string; isOwner: boolean };
  permissions: string[];
  session: { expiresAt: string; absoluteExpiresAt: string; twoFactorVerifiedAt: string | null };
}
