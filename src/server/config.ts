import 'server-only';
import { isIP } from 'node:net';
import { z } from 'zod';

/** Explicit boolean parsing (z.coerce.boolean would turn "false" into true). */
const boolText = z.enum(['true', 'false']);

/**
 * Key material format (SEC-01): lowercase/uppercase hex (what `scripts/ops/gen-secrets.sh`
 * prints) or base64/base64url. Returns the decoded bytes, or null if the text is neither.
 */
export function decodeSecretKey(value: string): Buffer | null {
  if (/^(?:[0-9a-fA-F]{2})+$/.test(value)) return Buffer.from(value, 'hex');
  if (/^[A-Za-z0-9+/_-]+={0,2}$/.test(value)) return Buffer.from(value, 'base64');
  return null;
}

/** Exactly 64 hex characters (32 bytes), the only accepted TOTP key format (ADR-019 AR-9). */
const hexKey32 = z.string().regex(/^[0-9a-fA-F]{64}$/, { message: 'key_length' });

/** HMAC key: at least `minBytes` decoded bytes. */
const keyBytes = (minBytes: number) =>
  z
    .string()
    .max(512)
    .refine(
      (v) => {
        const bytes = decodeSecretKey(v);
        return bytes !== null && bytes.length >= minBytes;
      },
      { message: 'key_length' },
    );

/** Every secret has exactly one purpose and is checked against placeholders (SEC-01, SEC-02). */
const SECRET_KEYS = [
  'CURSOR_SECRET',
  'TOTP_ENC_KEY',
  'SANDBOX_WEBHOOK_SECRET',
  'LOG_HMAC_KEY',
] as const;

/**
 * Values that look like `.env.example` placeholders or dev leftovers (staging/production only).
 * Whole tokens only: the word must be delimited by start/end or a non-alphanumeric character, so a
 * random key that merely contains "dev" is not refused.
 */
const PLACEHOLDER = /(?:^|[^a-z0-9])(?:change-?me|example|dev)(?:$|[^a-z0-9])/i;

const ORIGIN_PROTOCOLS = new Set(['http:', 'https:']);

/** Scheme + host (+ port) only: no path, query, fragment, credentials or trailing slash. */
function isPlainOrigin(value: string): boolean {
  try {
    const u = new URL(value);
    return ORIGIN_PROTOCOLS.has(u.protocol) && u.origin === value;
  } catch {
    return false;
  }
}

/** Hostname (no port), or null when the text is not a URL (the format check reports that). */
function hostOf(origin: string): string | null {
  try {
    return new URL(origin).hostname.toLowerCase();
  } catch {
    return null;
  }
}

/** Parses `a.b.c.d/nn, ::1/128`; returns null when any entry is malformed or trusts everything. */
export function parseCidrList(text: string): string[] | null {
  const out: string[] = [];
  for (const raw of text.split(',')) {
    const entry = raw.trim();
    if (entry === '') continue;
    const [addr = '', prefixText, ...rest] = entry.split('/');
    const family = isIP(addr);
    if (family === 0 || rest.length > 0) return null;
    const max = family === 4 ? 32 : 128;
    if (prefixText !== undefined) {
      if (!/^\d{1,3}$/.test(prefixText)) return null;
      const prefix = Number(prefixText);
      if (prefix < 1 || prefix > max) return null; // /0 would trust the whole internet
    }
    out.push(prefixText === undefined ? `${addr}/${max}` : entry);
  }
  return out;
}

const base = z.object({
  APP_ENV: z.enum(['development', 'test', 'staging', 'production']),
  APP_ORIGIN: z.url().max(200).refine(isPlainOrigin, { message: 'origin_format' }),
  // ADR-016: the admin is served on its own origin by the same app.
  ADMIN_ORIGIN: z.url().max(200).refine(isPlainOrigin, { message: 'origin_format' }),
  DATABASE_URL: z.string().min(1).max(500),
  CURSOR_SECRET: keyBytes(32),
  TOTP_ENC_KEY: hexKey32,
  // Current TOTP key id (staff_users.totp_key_id is a smallint). Rotation design: M11.
  TOTP_KEY_ID: z
    .string()
    .regex(/^\d{1,5}$/)
    .default('1')
    .refine((v) => Number(v) >= 1 && Number(v) <= 32767, { message: 'key_id_range' }),
  LOG_HMAC_KEY: keyBytes(32),
  PAYMENT_PROVIDER: z.string().regex(/^[a-z][a-z0-9-]{0,30}$/),
  SANDBOX_WEBHOOK_SECRET: keyBytes(32),
  MAIL_TRANSPORT: z.enum(['file', 'smtp']).default('file'),
  SMTP_URL: z.string().max(500).optional(),
  MAIL_FROM: z.string().min(3).max(200),
  MEDIA_ROOT: z.string().min(1).max(500),
  // Optional here so production can require an explicit choice (SEC-05).
  JOBS_ENABLED: boolText.optional(),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  TRUSTED_PROXY_CIDRS: z
    .string()
    .max(1000)
    .refine((v) => parseCidrList(v) !== null, { message: 'cidr_list' })
    .optional(),
});

const schema = base
  .superRefine((c, ctx) => {
    const issue = (path: string, message: string) =>
      ctx.addIssue({ code: 'custom', path: [path], message });

    if (c.MAIL_TRANSPORT === 'smtp' && !c.SMTP_URL) issue('SMTP_URL', 'required');

    // ADR-016: distinct hosts, so one origin can never be mistaken for the other.
    const appHost = hostOf(c.APP_ORIGIN);
    if (appHost !== null && appHost === hostOf(c.ADMIN_ORIGIN)) issue('ADMIN_ORIGIN', 'same_host');

    const strict = c.APP_ENV === 'production' || c.APP_ENV === 'staging';
    if (c.APP_ENV === 'production') {
      // SEC-05: the sandbox is never allowed in production, whatever the flag says.
      if (c.PAYMENT_PROVIDER === 'sandbox') issue('PAYMENT_PROVIDER', 'sandbox_in_production');
      if (c.MAIL_TRANSPORT === 'file') issue('MAIL_TRANSPORT', 'file_mail_in_production');
      if (c.JOBS_ENABLED === undefined) issue('JOBS_ENABLED', 'required');
    }
    if (strict) {
      if (!c.APP_ORIGIN.startsWith('https://')) issue('APP_ORIGIN', 'https_required');
      if (!c.ADMIN_ORIGIN.startsWith('https://')) issue('ADMIN_ORIGIN', 'https_required');
      // Without it every client collapses into one `unknown` per-IP bucket.
      if ((parseCidrList(c.TRUSTED_PROXY_CIDRS ?? '') ?? []).length === 0) {
        issue('TRUSTED_PROXY_CIDRS', 'required');
      }
    }
    if (strict) {
      const seen = new Map<string, string>();
      for (const key of SECRET_KEYS) {
        const value = c[key];
        if (PLACEHOLDER.test(value)) issue(key, 'placeholder_secret');
        const other = seen.get(value);
        if (other !== undefined) issue(key, 'duplicate_secret');
        seen.set(value, key);
      }
    }
  })
  .transform((c) => ({
    ...c,
    TOTP_KEY_ID: Number(c.TOTP_KEY_ID),
    JOBS_ENABLED: c.JOBS_ENABLED === 'true',
    TRUSTED_PROXY_CIDRS: parseCidrList(c.TRUSTED_PROXY_CIDRS ?? '') ?? [],
  }));

export type Config = z.output<typeof schema>;
export const CONFIG_KEYS = Object.keys(base.shape) as readonly string[];
/** Keys that hold secrets (never logged, never `NEXT_PUBLIC_*`). */
export const SECRET_CONFIG_KEYS: readonly string[] = SECRET_KEYS;

/** Lists offending keys only. Values are never included. */
export class ConfigError extends Error {
  readonly missing: readonly string[];
  readonly invalid: readonly string[];

  constructor(missing: string[], invalid: string[]) {
    super(
      `Invalid configuration. Missing: [${missing.join(', ')}]. Invalid: [${invalid.join(', ')}].`,
    );
    this.name = 'ConfigError';
    this.missing = missing;
    this.invalid = invalid;
  }
}

/** Pure: parses a given env object; throws ConfigError (keys only) on failure. */
export function parseConfig(env: Readonly<Record<string, string | undefined>>): Config {
  // Treat empty strings as unset so `.env.example` placeholders like `SMTP_URL=` behave.
  const input: Record<string, string> = {};
  for (const [k, v] of Object.entries(env)) if (v !== undefined && v !== '') input[k] = v;
  const result = schema.safeParse(input);
  if (result.success) return result.data;
  const missing = new Set<string>();
  const invalid = new Set<string>();
  for (const issue of result.error.issues) {
    const key = String(issue.path[0] ?? '(root)');
    if (issue.code === 'invalid_type' && !(key in input)) missing.add(key);
    else if (issue.code === 'custom' && issue.message === 'required') missing.add(key);
    else invalid.add(key);
  }
  throw new ConfigError([...missing].sort(), [...invalid].sort());
}

/** Dev-only surfaces (dev media route, test helpers, seed) exist only outside staging/production. */
export function isDevSurfaceEnabled(config: Pick<Config, 'APP_ENV'>): boolean {
  return config.APP_ENV === 'development' || config.APP_ENV === 'test';
}

/** ADR-019 AR-5: the sandbox payment adapter, page and webhook exist only outside production. */
export function isSandboxPaymentsEnabled(config: Pick<Config, 'APP_ENV'>): boolean {
  return (
    config.APP_ENV === 'development' || config.APP_ENV === 'test' || config.APP_ENV === 'staging'
  );
}

let cached: Config | undefined;

/** The one place `process.env` is read. Fails fast on first use. */
export function getConfig(): Config {
  cached ??= parseConfig(process.env);
  return cached;
}

/** Test helper: drop the cached config. */
export function resetConfigCache(): void {
  cached = undefined;
}
