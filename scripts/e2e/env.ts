import { tmpdir } from 'node:os';
import { join } from 'node:path';

/**
 * Test-only environment for the E2E app server and its setup script. Every value here is a throwaway
 * fixture for a scratch database under the OS temp dir; nothing is read from `.env` or real data.
 */
export const E2E_PORT = 3100;
export const E2E_DIR = join(tmpdir(), 'maghara-e2e');
export const E2E_STATE_FILE = join(E2E_DIR, 'state.json');
export const E2E_APP_ORIGIN = `http://localhost:${E2E_PORT}`;
export const E2E_ADMIN_ORIGIN = `http://admin.localhost:${E2E_PORT}`;

/** Test key: 32 bytes of hex, only valid with APP_ENV=test on the scratch database. */
export const E2E_TOTP_ENC_KEY = 'e2e0'.repeat(16);

export function e2eEnv(): Record<string, string> {
  return {
    APP_ENV: 'test',
    APP_ORIGIN: E2E_APP_ORIGIN,
    ADMIN_ORIGIN: E2E_ADMIN_ORIGIN,
    DATABASE_URL: `pglite://${join(E2E_DIR, 'db')}`,
    CURSOR_SECRET: 'c0'.repeat(32),
    TOTP_ENC_KEY: E2E_TOTP_ENC_KEY,
    TOTP_KEY_ID: '1',
    LOG_HMAC_KEY: 'a1'.repeat(32),
    PAYMENT_PROVIDER: 'sandbox',
    SANDBOX_WEBHOOK_SECRET: 'b2'.repeat(32),
    MAIL_TRANSPORT: 'file',
    MAIL_FROM: 'e2e@example.invalid',
    MEDIA_ROOT: join(E2E_DIR, 'media'),
    JOBS_ENABLED: 'false',
    // Lets each test present its own client IP (X-Forwarded-For) so the 5/min/IP auth limit does not
    // couple unrelated sign-ins. Loopback only.
    TRUSTED_PROXY_CIDRS: '127.0.0.1/32, ::1/128',
    LOG_LEVEL: 'silent',
    PORT: String(E2E_PORT),
    NEXT_TELEMETRY_DISABLED: '1',
  };
}

export interface E2eAccount {
  email: string;
  password: string;
  /** Base32 TOTP secret (test fixture). */
  totpSecret: string;
  fullName: string;
  role: string;
}

export interface E2eState {
  owner: E2eAccount;
  support: E2eAccount;
  /** Used only by the interactive sign-in specs (a TOTP step is single-use per account). */
  signer: E2eAccount;
}
