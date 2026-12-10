// Framework-free request/response contracts for staff management (api-contracts.md section 5.4):
// roles, staff users, invitations, audit viewer; plus staff password reset (section 5.3).
// Safe to import from client code (no `server-only`).
import { z } from 'zod';
import {
  STAFF_PASSWORD_MAX,
  STAFF_PASSWORD_MIN,
  recoveryCodeSchema,
  totpCodeSchema,
} from './staff-auth';

const codePoints = (s: string): number => [...s].length;

/** No control or format (bidi) characters in names; the value is trimmed and bounded. */
const NO_CONTROL = /^[^\p{Cc}\p{Cf}]*$/u;
const name = (max: number) =>
  z
    .string()
    .max(max * 4)
    .transform((v) => v.normalize('NFC').trim())
    .pipe(z.string().min(1).max(max).regex(NO_CONTROL));

const email = z.string().max(300).trim().pipe(z.email().max(254));

/** A permission code from the catalog (`area.action`); membership is checked against the catalog server-side. */
const permissionCode = z
  .string()
  .max(60)
  .regex(/^[a-z]+\.[a-z]+$/);

export const MAX_ADMIN_PAGE = 200;
export const DEFAULT_ADMIN_PAGE = 24;

const limit = z
  .string()
  .regex(/^\d{1,3}$/)
  .transform(Number)
  .pipe(z.int().min(1).max(MAX_ADMIN_PAGE))
  .optional();
const cursor = z.string().min(1).max(512).optional();

export const idParams = z.strictObject({ id: z.uuid() });

// ---- Roles -----------------------------------------------------------------------------------

export const roleCreateBody = z.strictObject({
  name: name(60),
  description: z
    .string()
    .max(1200)
    .transform((v) => v.normalize('NFC').trim())
    .pipe(z.string().max(300).regex(NO_CONTROL))
    .nullable()
    .optional(),
  permissions: z.array(permissionCode).max(64),
});

/** JSON Merge Patch: absent = unchanged; `description: null` clears it; `permissions` replaces the set. */
export const rolePatchBody = z
  .strictObject({
    name: name(60).optional(),
    description: roleCreateBody.shape.description,
    permissions: z.array(permissionCode).max(64).optional(),
  })
  .refine((v) => Object.keys(v).length > 0, { message: 'empty_patch' });

// ---- Staff users -----------------------------------------------------------------------------

export const STAFF_STATUSES = ['invited', 'active', 'disabled'] as const;

/** Free-text search term: trimmed, 1-100 characters, no control characters. */
export const searchTerm = z
  .string()
  .trim()
  .min(1)
  .max(100)
  .refine((v) => !/[\p{Cc}\p{Cf}]/u.test(v), { message: 'invalid_characters' });

export const staffListQuery = z.strictObject({
  limit,
  cursor,
  q: searchTerm.optional(),
  status: z.enum(STAFF_STATUSES).optional(),
  roleId: z.uuid().optional(),
});

export const staffInviteBody = z.strictObject({
  email,
  fullName: name(120),
  roleId: z.uuid(),
});

/** JSON Merge Patch for a staff user. `roleId` is the role assignment (step-up, escalation guard). */
export const staffPatchBody = z
  .strictObject({ fullName: name(120).optional(), roleId: z.uuid().optional() })
  .refine((v) => Object.keys(v).length > 0, { message: 'empty_patch' });

export const emptyBody = z.strictObject({});

// ---- Audit viewer ----------------------------------------------------------------------------

const isoInstant = z.iso.datetime({ offset: true }).transform((v) => new Date(v));

export const auditListQuery = z
  .strictObject({
    limit,
    cursor,
    actorId: z.uuid().optional(),
    /** Matches the actor's name or email (staff or customer), case-insensitive substring. */
    actorQ: searchTerm.optional(),
    action: z
      .string()
      .min(1)
      .max(120)
      .regex(/^[a-z0-9_.:-]+$/)
      .optional(),
    entityType: z
      .string()
      .min(1)
      .max(60)
      .regex(/^[a-z0-9_.:-]+$/)
      .optional(),
    entityId: z.uuid().optional(),
    from: isoInstant.optional(),
    to: isoInstant.optional(),
  })
  .refine((v) => v.from === undefined || v.to === undefined || v.from < v.to, {
    message: 'range_order',
    path: ['to'],
  });

// ---- Staff password reset (SEC-29, SEC-41 d) -------------------------------------------------

export const staffPasswordResetRequestBody = z.strictObject({ email });

const newPassword = z
  .string()
  .max(1024)
  .refine((v) => codePoints(v.normalize('NFKC')) >= STAFF_PASSWORD_MIN, { message: 'too_short' })
  .refine((v) => codePoints(v.normalize('NFKC')) <= STAFF_PASSWORD_MAX, { message: 'too_long' });

const resetBase = { token: z.string().min(16).max(128), newPassword };

/**
 * Self-service reset always needs a TOTP or recovery code (SEC-41 d): an account without enrolled
 * TOTP gets no mailed token, and a token for it is refused with `invalid_token`. The only token
 * that works without a factor is the operator link printed by `staff:recover --issue-reset-link`
 * (the service recognises it by its `OP-` prefix; the factor fields stay absent). One factor at most.
 */
export const staffPasswordResetConfirmBody = z
  .strictObject({
    ...resetBase,
    totpCode: totpCodeSchema.optional(),
    recoveryCode: recoveryCodeSchema.optional(),
  })
  .refine((v) => v.totpCode === undefined || v.recoveryCode === undefined, {
    message: 'one_factor_only',
    path: ['recoveryCode'],
  });

// ---- Responses -------------------------------------------------------------------------------

export interface RoleDto {
  id: string;
  name: string;
  description: string | null;
  isSystem: boolean;
  isOwner: boolean;
  /** Sorted; for the Owner role this is the whole catalog (resolved in code). */
  permissions: string[];
  userCount: number;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface StaffUserDto {
  id: string;
  email: string;
  fullName: string;
  status: (typeof STAFF_STATUSES)[number];
  role: { id: string; name: string; isOwner: boolean };
  totpEnabled: boolean;
  lastLoginAt: string | null;
  invitedByStaffId: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface AuditEntryDto {
  id: string;
  at: string;
  actorType: string;
  actorId: string | null;
  permission: string | null;
  action: string;
  entityType: string | null;
  entityId: string | null;
  before: unknown;
  after: unknown;
  metadata: unknown;
  requestId: string | null;
  ip: string | null;
}

export interface Page<T> {
  items: T[];
  nextCursor: string | null;
}

export type RoleCreateBody = z.output<typeof roleCreateBody>;
export type RolePatchBody = z.output<typeof rolePatchBody>;
export type StaffInviteBody = z.output<typeof staffInviteBody>;
export type StaffPatchBody = z.output<typeof staffPatchBody>;
export type StaffListQuery = z.output<typeof staffListQuery>;
export type AuditListQuery = z.output<typeof auditListQuery>;
export type StaffPasswordResetConfirmBody = z.output<typeof staffPasswordResetConfirmBody>;
