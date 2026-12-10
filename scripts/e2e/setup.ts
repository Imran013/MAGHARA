/**
 * E2E scratch-database setup (run by the Playwright webServer command before the app starts).
 * Recreates `<tmp>/maghara-e2e`, migrates + seeds a PGlite database, creates an active Owner and an
 * active Support user with known test passwords and generated TOTP secrets, and writes them to
 * state.json for the specs. Run with: node --conditions react-server --import tsx scripts/e2e/setup.ts
 */
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { eq } from 'drizzle-orm';
import { createDb } from '../../src/db/driver';
import { runMigrations } from '../../src/db/migrate';
import { runSeeds } from '../../src/db/seed';
import { staffRoles, staffUsers } from '../../src/db/schema';
import { hashPassword } from '../../src/server/staff/password';
import { encryptTotpSecret, newTotpSecret, secretToBase32 } from '../../src/server/staff/totp';
import { E2E_DIR, E2E_STATE_FILE, E2E_TOTP_ENC_KEY, e2eEnv, type E2eAccount } from './env';

if (!E2E_DIR.endsWith('maghara-e2e')) throw new Error('unexpected scratch dir');
rmSync(E2E_DIR, { recursive: true, force: true });
mkdirSync(E2E_DIR, { recursive: true, mode: 0o700 });

const env = e2eEnv();
const handle = await createDb(env.DATABASE_URL!, { poolMax: 1 });
try {
  await runMigrations(handle, {});
  await runSeeds(handle.db, { appEnv: 'test' });
  const key = { id: 1, key: Buffer.from(E2E_TOTP_ENC_KEY, 'hex') };

  async function createAccount(email: string, fullName: string, role: string): Promise<E2eAccount> {
    const [r] = await handle.db
      .select({ id: staffRoles.id })
      .from(staffRoles)
      .where(eq(staffRoles.name, role));
    if (!r) throw new Error(`role ${role} missing`);
    const password = `E2e-${randomBytes(9).toString('base64url')}-pw1`;
    const secret = newTotpSecret();
    const id = randomUUID();
    await handle.db.insert(staffUsers).values({
      id,
      email,
      fullName,
      roleId: r.id,
      status: 'active',
      passwordHash: await hashPassword(password),
      totpSecretEnc: encryptTotpSecret(secret, id, key),
      totpKeyId: key.id,
      totpEnabledAt: new Date(),
    });
    return { email, password, totpSecret: secretToBase32(secret), fullName, role };
  }

  const owner = await createAccount('owner@e2e.example.invalid', 'Ələsgər Məmmədov', 'Owner');
  const support = await createAccount('support@e2e.example.invalid', 'Şəfəq Qasımlı', 'Support');
  const signer = await createAccount('signer@e2e.example.invalid', 'Çınar Üzeyirov', 'Manager');
  writeFileSync(E2E_STATE_FILE, JSON.stringify({ owner, support, signer }), { mode: 0o600 });
  console.log('e2e setup: scratch database ready');
} finally {
  await handle.close();
}
