import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  foreignKey,
  index,
  inet,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  smallint,
  text,
  unique,
  uniqueIndex,
  uuid,
  bigint,
} from 'drizzle-orm/pg-core';
import { locales } from './platform';
import { bytea, citext, tstz } from './types';

const id = () =>
  uuid()
    .primaryKey()
    .default(sql`uuidv7()`);

/** Customer accounts (realm: storefront). Personal data: email, full_name, phone. Owner: customers. */
export const customers = pgTable(
  'customers',
  {
    id: id(),
    email: citext().notNull(),
    // argon2id PHC string; NULL only when anonymised.
    passwordHash: text('password_hash'),
    fullName: text('full_name').notNull(),
    phone: text(),
    emailVerifiedAt: tstz('email_verified_at'),
    marketingConsent: boolean('marketing_consent').notNull().default(false),
    marketingConsentAt: tstz('marketing_consent_at'),
    termsAcceptedAt: tstz('terms_accepted_at').notNull(),
    // Version of the terms text accepted at registration (MG-063); NULL for rows created before 0004.
    termsVersion: text('terms_version'),
    preferredLocale: text('preferred_locale').notNull().default('az'),
    status: text().notNull().default('active'),
    lastLoginAt: tstz('last_login_at'),
    anonymisedAt: tstz('anonymised_at'),
    isDemo: boolean('is_demo').notNull().default(false),
    version: integer().notNull().default(1),
    createdAt: tstz('created_at').notNull().defaultNow(),
    updatedAt: tstz('updated_at').notNull().defaultNow(),
  },
  (t) => [
    unique('customers_email_uq').on(t.email),
    foreignKey({
      name: 'customers_preferred_locale_fk',
      columns: [t.preferredLocale],
      foreignColumns: [locales.code],
    }).onDelete('restrict'),
    check('customers_email_ck', sql`char_length(${t.email}) <= 254`),
    check('customers_terms_version_ck', sql`char_length(${t.termsVersion}) BETWEEN 1 AND 40`),
    check('customers_full_name_ck', sql`char_length(${t.fullName}) BETWEEN 1 AND 120`),
    check('customers_phone_ck', sql`${t.phone} ~ '^\\+[1-9][0-9]{7,14}$'`),
    check(
      'customers_marketing_consent_ck',
      sql`${t.marketingConsent} = false OR ${t.marketingConsentAt} IS NOT NULL`,
    ),
    check('customers_status_ck', sql`${t.status} IN ('active','disabled','anonymised')`),
    check(
      'customers_anonymised_at_ck',
      sql`(${t.status} = 'anonymised') = (${t.anonymisedAt} IS NOT NULL)`,
    ),
    check(
      'customers_password_hash_ck',
      sql`(${t.status} = 'anonymised') = (${t.passwordHash} IS NULL)`,
    ),
    index('customers_created_idx').on(sql`${t.createdAt} DESC`, sql`${t.id} DESC`),
    index('customers_phone_idx')
      .on(t.phone)
      .where(sql`${t.phone} IS NOT NULL`),
    index('customers_name_trgm_idx').using('gin', sql`lower(${t.fullName}) gin_trgm_ops`),
  ],
);

/** Saved delivery addresses, at most 10 per customer (trigger limit_addresses). Personal data. */
export const customerAddresses = pgTable(
  'customer_addresses',
  {
    id: id(),
    customerId: uuid('customer_id').notNull(),
    label: text(),
    recipientName: text('recipient_name').notNull(),
    phone: text().notNull(),
    city: text().notNull(),
    district: text(),
    streetLine: text('street_line').notNull(),
    building: text(),
    apartment: text(),
    notes: text(),
    isDefault: boolean('is_default').notNull().default(false),
    createdAt: tstz('created_at').notNull().defaultNow(),
    updatedAt: tstz('updated_at').notNull().defaultNow(),
  },
  (t) => [
    foreignKey({
      name: 'customer_addresses_customer_id_fk',
      columns: [t.customerId],
      foreignColumns: [customers.id],
    }).onDelete('cascade'),
    check('customer_addresses_label_ck', sql`char_length(${t.label}) <= 60`),
    check(
      'customer_addresses_recipient_name_ck',
      sql`char_length(${t.recipientName}) BETWEEN 1 AND 120`,
    ),
    check('customer_addresses_phone_ck', sql`${t.phone} ~ '^\\+[1-9][0-9]{7,14}$'`),
    check('customer_addresses_city_ck', sql`char_length(${t.city}) BETWEEN 1 AND 80`),
    check('customer_addresses_district_ck', sql`char_length(${t.district}) <= 80`),
    check('customer_addresses_street_line_ck', sql`char_length(${t.streetLine}) BETWEEN 1 AND 200`),
    check('customer_addresses_building_ck', sql`char_length(${t.building}) <= 40`),
    check('customer_addresses_apartment_ck', sql`char_length(${t.apartment}) <= 40`),
    check('customer_addresses_notes_ck', sql`char_length(${t.notes}) <= 300`),
    uniqueIndex('customer_addresses_default_uq')
      .on(t.customerId)
      .where(sql`${t.isDefault}`),
    index('customer_addresses_customer_idx').on(t.customerId),
  ],
);

/** Storefront sessions: SHA-256 of the cookie token only. Sliding idle expiry plus absolute cap (G-1). */
export const customerSessions = pgTable(
  'customer_sessions',
  {
    id: id(),
    customerId: uuid('customer_id').notNull(),
    tokenHash: bytea('token_hash').notNull(),
    createdAt: tstz('created_at').notNull().defaultNow(),
    lastSeenAt: tstz('last_seen_at').notNull().defaultNow(),
    expiresAt: tstz('expires_at').notNull(),
    absoluteExpiresAt: tstz('absolute_expires_at').notNull(),
    revokedAt: tstz('revoked_at'),
    ipPrefix: text('ip_prefix'),
    userAgentHash: bytea('user_agent_hash'),
  },
  (t) => [
    unique('customer_sessions_token_hash_uq').on(t.tokenHash),
    foreignKey({
      name: 'customer_sessions_customer_id_fk',
      columns: [t.customerId],
      foreignColumns: [customers.id],
    }).onDelete('cascade'),
    check('customer_sessions_token_hash_ck', sql`octet_length(${t.tokenHash}) = 32`),
    check(
      'customer_sessions_user_agent_hash_ck',
      sql`${t.userAgentHash} IS NULL OR octet_length(${t.userAgentHash}) = 32`,
    ),
    check('customer_sessions_ip_prefix_ck', sql`char_length(${t.ipPrefix}) <= 45`),
    check('customer_sessions_expiry_ck', sql`${t.expiresAt} <= ${t.absoluteExpiresAt}`),
    index('customer_sessions_customer_idx').on(t.customerId),
    index('customer_sessions_expires_idx').on(t.expiresAt),
  ],
);

/** Permission catalog (reference data written only by migrations; mirrors src/db/seed/catalog.ts). */
export const permissions = pgTable(
  'permissions',
  {
    code: text().primaryKey(),
    description: text(),
  },
  (t) => [
    check('permissions_code_ck', sql`${t.code} ~ '^[a-z]+\\.[a-z]+$'`),
    check('permissions_description_ck', sql`char_length(${t.description}) <= 300`),
  ],
);

/** Staff roles. Exactly one Owner role; system roles cannot be deleted (guard triggers, G-9). */
export const staffRoles = pgTable(
  'staff_roles',
  {
    id: id(),
    name: citext().notNull(),
    description: text(),
    isSystem: boolean('is_system').notNull().default(false),
    isOwner: boolean('is_owner').notNull().default(false),
    version: integer().notNull().default(1),
    createdAt: tstz('created_at').notNull().defaultNow(),
    updatedAt: tstz('updated_at').notNull().defaultNow(),
  },
  (t) => [
    unique('staff_roles_name_uq').on(t.name),
    check('staff_roles_name_ck', sql`char_length(${t.name}) BETWEEN 1 AND 60`),
    check('staff_roles_description_ck', sql`char_length(${t.description}) <= 300`),
    check('staff_roles_owner_system_ck', sql`NOT ${t.isOwner} OR ${t.isSystem}`),
    uniqueIndex('staff_roles_owner_uq')
      .on(sql`(true)`)
      .where(sql`${t.isOwner}`),
  ],
);

/** Role -> permission grants. The Owner role never has rows (resolved in code, G-9). */
export const staffRolePermissions = pgTable(
  'staff_role_permissions',
  {
    roleId: uuid('role_id').notNull(),
    permissionCode: text('permission_code').notNull(),
  },
  (t) => [
    primaryKey({ name: 'staff_role_permissions_pk', columns: [t.roleId, t.permissionCode] }),
    foreignKey({
      name: 'staff_role_permissions_role_id_fk',
      columns: [t.roleId],
      foreignColumns: [staffRoles.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'staff_role_permissions_permission_code_fk',
      columns: [t.permissionCode],
      foreignColumns: [permissions.code],
    }).onDelete('restrict'),
    index('staff_role_permissions_permission_idx').on(t.permissionCode),
  ],
);

/** Staff accounts (realm: admin). No credentials are ever seeded (ADR-018). Personal data: email, full_name. */
export const staffUsers = pgTable(
  'staff_users',
  {
    id: id(),
    email: citext().notNull(),
    passwordHash: text('password_hash'),
    fullName: text('full_name').notNull(),
    roleId: uuid('role_id').notNull(),
    status: text().notNull(),
    // AES-256-GCM nonce || ciphertext || tag; AAD = staffUserId || keyId (G-5). Key lives in env only.
    totpSecretEnc: bytea('totp_secret_enc'),
    totpKeyId: smallint('totp_key_id'),
    totpEnabledAt: tstz('totp_enabled_at'),
    totpLastUsedStep: bigint('totp_last_used_step', { mode: 'number' }),
    lastLoginAt: tstz('last_login_at'),
    invitedByStaffId: uuid('invited_by_staff_id'),
    isDemo: boolean('is_demo').notNull().default(false),
    version: integer().notNull().default(1),
    createdAt: tstz('created_at').notNull().defaultNow(),
    updatedAt: tstz('updated_at').notNull().defaultNow(),
  },
  (t) => [
    unique('staff_users_email_uq').on(t.email),
    foreignKey({
      name: 'staff_users_role_id_fk',
      columns: [t.roleId],
      foreignColumns: [staffRoles.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'staff_users_invited_by_staff_id_fk',
      columns: [t.invitedByStaffId],
      foreignColumns: [t.id],
    }).onDelete('set null'),
    check('staff_users_email_ck', sql`char_length(${t.email}) <= 254`),
    check('staff_users_full_name_ck', sql`char_length(${t.fullName}) BETWEEN 1 AND 120`),
    check('staff_users_status_ck', sql`${t.status} IN ('invited','active','disabled')`),
    check(
      'staff_users_password_hash_ck',
      sql`${t.status} = 'invited' OR ${t.passwordHash} IS NOT NULL`,
    ),
    check('staff_users_totp_key_ck', sql`(${t.totpSecretEnc} IS NULL) = (${t.totpKeyId} IS NULL)`),
    check(
      'staff_users_totp_enabled_ck',
      sql`${t.totpEnabledAt} IS NULL OR ${t.totpSecretEnc} IS NOT NULL`,
    ),
    index('staff_users_role_idx').on(t.roleId),
    index('staff_users_invited_by_idx')
      .on(t.invitedByStaffId)
      .where(sql`${t.invitedByStaffId} IS NOT NULL`),
  ],
);

/** One-time 2FA recovery codes (SHA-256 of >= 24 base32 chars, G-6). */
export const staffRecoveryCodes = pgTable(
  'staff_recovery_codes',
  {
    id: id(),
    staffUserId: uuid('staff_user_id').notNull(),
    codeHash: bytea('code_hash').notNull(),
    usedAt: tstz('used_at'),
    createdAt: tstz('created_at').notNull().defaultNow(),
  },
  (t) => [
    unique('staff_recovery_codes_staff_user_id_code_hash_uq').on(t.staffUserId, t.codeHash),
    foreignKey({
      name: 'staff_recovery_codes_staff_user_id_fk',
      columns: [t.staffUserId],
      foreignColumns: [staffUsers.id],
    }).onDelete('cascade'),
    check('staff_recovery_codes_code_hash_ck', sql`octet_length(${t.codeHash}) = 32`),
  ],
);

/** Admin sessions: idle 30 min, absolute 12 h; partial until two_factor_verified_at is set. */
export const staffSessions = pgTable(
  'staff_sessions',
  {
    id: id(),
    staffUserId: uuid('staff_user_id').notNull(),
    tokenHash: bytea('token_hash').notNull(),
    createdAt: tstz('created_at').notNull().defaultNow(),
    lastSeenAt: tstz('last_seen_at').notNull().defaultNow(),
    expiresAt: tstz('expires_at').notNull(),
    absoluteExpiresAt: tstz('absolute_expires_at').notNull(),
    twoFactorVerifiedAt: tstz('two_factor_verified_at'),
    revokedAt: tstz('revoked_at'),
    ipPrefix: text('ip_prefix'),
    userAgentHash: bytea('user_agent_hash'),
  },
  (t) => [
    unique('staff_sessions_token_hash_uq').on(t.tokenHash),
    foreignKey({
      name: 'staff_sessions_staff_user_id_fk',
      columns: [t.staffUserId],
      foreignColumns: [staffUsers.id],
    }).onDelete('cascade'),
    check('staff_sessions_token_hash_ck', sql`octet_length(${t.tokenHash}) = 32`),
    check(
      'staff_sessions_user_agent_hash_ck',
      sql`${t.userAgentHash} IS NULL OR octet_length(${t.userAgentHash}) = 32`,
    ),
    check('staff_sessions_ip_prefix_ck', sql`char_length(${t.ipPrefix}) <= 45`),
    check('staff_sessions_expiry_ck', sql`${t.expiresAt} <= ${t.absoluteExpiresAt}`),
    index('staff_sessions_staff_idx').on(t.staffUserId),
    index('staff_sessions_expires_idx').on(t.expiresAt),
  ],
);

/** Single-use tokens (SHA-256 only). A token of one purpose is rejected for every other purpose (G-3). */
export const authTokens = pgTable(
  'auth_tokens',
  {
    id: id(),
    purpose: text().notNull(),
    tokenHash: bytea('token_hash').notNull(),
    customerId: uuid('customer_id'),
    staffUserId: uuid('staff_user_id'),
    targetEmail: citext('target_email'),
    expiresAt: tstz('expires_at').notNull(),
    usedAt: tstz('used_at'),
    createdAt: tstz('created_at').notNull().defaultNow(),
  },
  (t) => [
    unique('auth_tokens_token_hash_uq').on(t.tokenHash),
    foreignKey({
      name: 'auth_tokens_customer_id_fk',
      columns: [t.customerId],
      foreignColumns: [customers.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'auth_tokens_staff_user_id_fk',
      columns: [t.staffUserId],
      foreignColumns: [staffUsers.id],
    }).onDelete('cascade'),
    check(
      'auth_tokens_purpose_ck',
      sql`${t.purpose} IN ('email_verify','password_reset','staff_invite','email_change','operator_password_reset')`,
    ),
    check('auth_tokens_token_hash_ck', sql`octet_length(${t.tokenHash}) = 32`),
    check('auth_tokens_subject_ck', sql`num_nonnulls(${t.customerId}, ${t.staffUserId}) = 1`),
    check(
      'auth_tokens_target_email_ck',
      sql`(${t.purpose} = 'email_change') = (${t.targetEmail} IS NOT NULL)`,
    ),
    check(
      'auth_tokens_staff_invite_ck',
      sql`${t.purpose} NOT IN ('staff_invite','operator_password_reset') OR ${t.staffUserId} IS NOT NULL`,
    ),
    check(
      'auth_tokens_customer_purpose_ck',
      sql`${t.purpose} NOT IN ('email_verify','email_change') OR ${t.customerId} IS NOT NULL`,
    ),
    check('auth_tokens_expiry_ck', sql`${t.expiresAt} > ${t.createdAt}`),
    index('auth_tokens_expires_idx').on(t.expiresAt),
    index('auth_tokens_customer_idx')
      .on(t.customerId, t.purpose)
      .where(sql`${t.customerId} IS NOT NULL`),
    index('auth_tokens_staff_idx')
      .on(t.staffUserId, t.purpose)
      .where(sql`${t.staffUserId} IS NOT NULL`),
  ],
);

/** Append-only audit trail (privileges + triggers, schema.md section 3). No FK on actor_id on purpose. */
export const auditLog = pgTable(
  'audit_log',
  {
    id: id(),
    at: tstz('at').notNull().defaultNow(),
    actorType: text('actor_type').notNull(),
    actorId: uuid('actor_id'),
    permission: text(),
    action: text().notNull(),
    entityType: text('entity_type'),
    entityId: uuid('entity_id'),
    // before/after are redacted by the audit module: no hashes, tokens, passwords, TOTP material.
    before: jsonb(),
    after: jsonb(),
    metadata: jsonb(),
    requestId: text('request_id'),
    ip: inet(),
  },
  (t) => [
    check(
      'audit_log_actor_type_ck',
      sql`${t.actorType} IN ('staff','customer','system','provider')`,
    ),
    check(
      'audit_log_actor_id_ck',
      sql`${t.actorType} = 'system' OR ${t.actorType} = 'provider' OR ${t.actorId} IS NOT NULL OR ${t.action} LIKE 'auth.%'`,
    ),
    check(
      'audit_log_payload_size_ck',
      sql`octet_length(${t.before}::text) <= 65536 AND octet_length(${t.after}::text) <= 65536 AND octet_length(${t.metadata}::text) <= 65536`,
    ),
    check('audit_log_request_id_ck', sql`char_length(${t.requestId}) <= 128`),
    check('audit_log_permission_ck', sql`char_length(${t.permission}) <= 60`),
    check('audit_log_entity_type_ck', sql`char_length(${t.entityType}) <= 60`),
    check('audit_log_action_ck', sql`char_length(${t.action}) BETWEEN 1 AND 120`),
    index('audit_log_at_idx').on(sql`${t.at} DESC`, sql`${t.id} DESC`),
    index('audit_log_actor_idx')
      .on(t.actorId, sql`${t.at} DESC`)
      .where(sql`${t.actorId} IS NOT NULL`),
    index('audit_log_entity_idx').on(t.entityType, t.entityId, sql`${t.at} DESC`),
    index('audit_log_action_idx').on(t.action, sql`${t.at} DESC`),
  ],
);

/**
 * Consent ledger (ADR-021, MG-063): append-only, own guard trigger consent_record_guard() + forbid_truncate()
 * (migration 0004). Personal data (pseudonymous ids): customer_id, visitor_id. Owner: customers.
 */
export const consentRecord = pgTable(
  'consent_record',
  {
    id: id(),
    customerId: uuid('customer_id'),
    visitorId: uuid('visitor_id'),
    purpose: text().notNull(),
    granted: boolean().notNull(),
    noticeVersion: text('notice_version').notNull(),
    source: text().notNull(),
    recordedAt: tstz('recorded_at').notNull().defaultNow(),
    requestId: text('request_id'),
  },
  (t) => [
    foreignKey({
      name: 'consent_record_customer_id_fk',
      columns: [t.customerId],
      foreignColumns: [customers.id],
    }).onDelete('restrict'),
    check('consent_record_subject_ck', sql`num_nonnulls(${t.customerId}, ${t.visitorId}) >= 1`),
    check('consent_record_purpose_ck', sql`${t.purpose} IN ('analytics','marketing_email')`),
    check(
      'consent_record_marketing_customer_ck',
      sql`${t.purpose} <> 'marketing_email' OR ${t.customerId} IS NOT NULL`,
    ),
    check(
      'consent_record_notice_version_ck',
      sql`char_length(${t.noticeVersion}) BETWEEN 1 AND 40`,
    ),
    check(
      'consent_record_source_ck',
      sql`${t.source} IN ('banner','account_settings','checkout','admin_on_request','registration')`,
    ),
    index('consent_record_customer_idx')
      .on(t.customerId, t.purpose, sql`${t.recordedAt} DESC`, sql`${t.id} DESC`)
      .where(sql`${t.customerId} IS NOT NULL`),
    index('consent_record_visitor_idx')
      .on(t.visitorId, t.purpose, sql`${t.recordedAt} DESC`, sql`${t.id} DESC`)
      .where(sql`${t.visitorId} IS NOT NULL`),
  ],
);
