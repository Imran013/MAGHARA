// Audit action codes that have an Azerbaijani label. Pure: no React, no I/O. Unknown codes (or codes
// added on the server later) fall back to the raw code so the viewer never hides an entry.

export const KNOWN_AUDIT_ACTIONS = [
  'auth.customer.email_verified',
  'auth.customer.login.failed',
  'auth.customer.login.locked',
  'auth.customer.login.ok',
  'auth.customer.logout',
  'auth.customer.logout_all',
  'auth.customer.password_reset.completed',
  'auth.customer.password_reset.requested',
  'auth.customer.registered',
  'auth.customer.verification.resent',
  'auth.staff.bootstrap',
  'auth.staff.invite.accepted',
  'auth.staff.login.failed',
  'auth.staff.login.locked',
  'auth.staff.login.ok',
  'auth.staff.login.password_ok',
  'auth.staff.logout',
  'auth.staff.password_reset.completed',
  'auth.staff.password_reset.requested',
  'auth.staff.recover',
  'auth.staff.recovery_code.failed',
  'auth.staff.recovery_code.used',
  'auth.staff.recovery_codes.generated',
  'auth.staff.step_up.ok',
  'auth.staff.totp.enrol_started',
  'auth.staff.totp.enrolled',
  'auth.staff.totp.failed',
  'customer.background_failed',
  'staff.invite_mail_failed',
  'staff.last_owner_guard',
  'staff.reset_mail_failed',
  'staff.role.created',
  'staff.role.deleted',
  'staff.role.updated',
  'staff.user.disabled',
  'staff.user.enabled',
  'staff.user.invite_resent',
  'staff.user.invite_revoked',
  'staff.user.invited',
  'staff.user.role_changed',
  'staff.user.sessions_revoked',
  'staff.user.unlocked',
  'staff.user.updated',
] as const;

const KNOWN = new Set<string>(KNOWN_AUDIT_ACTIONS);

/** Message key suffix (under `admin.audit.actionLabels`): the code with dots replaced by underscores. */
type DotsToUnderscores<S extends string> = S extends `${infer A}.${infer B}`
  ? `${A}_${DotsToUnderscores<B>}`
  : S;
export type AuditLabelKey = DotsToUnderscores<(typeof KNOWN_AUDIT_ACTIONS)[number]>;

/** Message key for a known action code; null when unknown. */
export function auditActionMessageKey(code: string): AuditLabelKey | null {
  if (!KNOWN.has(code)) return null;
  return code.replaceAll('.', '_') as AuditLabelKey;
}

/** Label for an action code: the translated label when known, otherwise the raw code. */
export function auditActionLabel(code: string, translate: (key: AuditLabelKey) => string): string {
  const key = auditActionMessageKey(code);
  return key === null ? code : translate(key);
}
