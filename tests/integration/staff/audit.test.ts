import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { auditLog, staffUsers } from '@/db/schema';
import { pickAllowed, redactAuditPayload, writeAudit } from '@/server/audit';
import { createStaff, createStaffEnv, type StaffEnv } from '../../helpers/staff';

let env: StaffEnv;
beforeAll(async () => {
  env = await createStaffEnv();
});
afterAll(async () => {
  await env.close();
});

describe('audit writer (SEC-49)', () => {
  it('rolls back with the business change when the transaction fails', async () => {
    const user = await createStaff(env);
    await expect(
      env.handle.db.transaction(async (tx) => {
        await tx.update(staffUsers).set({ fullName: 'Changed' }).where(eq(staffUsers.id, user.id));
        await writeAudit(tx, {
          actor: { type: 'staff', id: user.id },
          action: 'staff.test.rollback',
          entityType: 'staff_user',
          entityId: user.id,
        });
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');
    const rows = await env.handle.db
      .select({ action: auditLog.action })
      .from(auditLog)
      .where(eq(auditLog.action, 'staff.test.rollback'));
    expect(rows).toHaveLength(0);
    const [row] = await env.handle.db
      .select({ name: staffUsers.fullName })
      .from(staffUsers)
      .where(eq(staffUsers.id, user.id));
    expect(row?.name).toBe('Test Staff');
  });

  it('a failing audit insert rolls the business change back too', async () => {
    const user = await createStaff(env);
    await expect(
      env.handle.db.transaction(async (tx) => {
        await tx.update(staffUsers).set({ fullName: 'Changed' }).where(eq(staffUsers.id, user.id));
        // Violates audit_log_action_ck (1..120 chars).
        await writeAudit(tx, { actor: { type: 'staff', id: user.id }, action: '' });
      }),
    ).rejects.toThrow();
    const [row] = await env.handle.db
      .select({ name: staffUsers.fullName })
      .from(staffUsers)
      .where(eq(staffUsers.id, user.id));
    expect(row?.name).toBe('Test Staff');
  });

  it('commits the audit row together with the change and records request context', async () => {
    const user = await createStaff(env);
    await env.handle.db.transaction(async (tx) => {
      await tx.update(staffUsers).set({ fullName: 'Renamed' }).where(eq(staffUsers.id, user.id));
      await writeAudit(tx, {
        actor: { type: 'staff', id: user.id },
        permission: 'staff.manage',
        action: 'staff.test.commit',
        entityType: 'staff_user',
        entityId: user.id,
        before: { fullName: 'Test Staff', passwordHash: '$argon2id$secret' },
        after: { fullName: 'Renamed' },
        request: { requestId: 'req-1234', ip: '203.0.113.9', userAgent: 'vitest' },
      });
    });
    const [row] = await env.handle.db
      .select()
      .from(auditLog)
      .where(eq(auditLog.action, 'staff.test.commit'));
    expect(row?.requestId).toBe('req-1234');
    expect(row?.ip).toBe('203.0.113.9');
    expect(row?.before).toEqual({ fullName: 'Test Staff' });
    expect(row?.after).toEqual({ fullName: 'Renamed' });
    expect((row?.metadata as { uaHash: string }).uaHash).toMatch(/^[0-9a-f]{64}$/);
  });

  it('drops a non-IP address instead of failing the insert', async () => {
    await writeAudit(env.handle.db, {
      actor: { type: 'system' },
      action: 'auth.test.bad_ip',
      request: { ip: 'not-an-ip' },
    });
    const [row] = await env.handle.db
      .select({ ip: auditLog.ip })
      .from(auditLog)
      .where(eq(auditLog.action, 'auth.test.bad_ip'));
    expect(row?.ip).toBeNull();
  });

  it('no auth event leaves a credential in any audit row', async () => {
    const user = await createStaff(env, { role: 'Manager' });
    const { fullLogin } = await import('../../helpers/staff');
    const { cookie, recoveryCodes } = await fullLogin(env, user);
    const all = JSON.stringify(await env.handle.db.select().from(auditLog));
    expect(all).not.toContain(user.password);
    expect(all).not.toContain(cookie.split('=')[1]!);
    expect(all).not.toMatch(/\$argon2/);
    for (const c of recoveryCodes!) expect(all).not.toContain(c.replaceAll('-', ''));
    expect(all).not.toContain(user.email);
  });
});

describe('redaction', () => {
  it('drops secret-looking keys at any depth and secret-looking values', () => {
    const out = redactAuditPayload({
      name: 'x',
      password: 'p',
      passwordHash: 'h',
      totpSecretEnc: 'e',
      nested: { tokenHash: 't', recoveryCode: 'r', ok: 1, list: [{ cookie: 'c', keep: true }] },
      note: '$argon2id$v=19$abc',
      bearer: 'Bearer abc',
      when: new Date('2026-12-09T00:00:00Z'),
    });
    expect(out).toEqual({
      name: 'x',
      nested: { ok: 1, list: [{ keep: true }] },
      when: '2026-12-09T00:00:00.000Z',
    });
  });

  it('is safe against __proto__ keys', () => {
    const out = redactAuditPayload(JSON.parse('{"__proto__":{"polluted":true},"a":1}')) as object;
    expect(out).toEqual({ a: 1 });
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });

  it('pickAllowed copies only listed keys and refuses to list a secret key', () => {
    expect(pickAllowed({ a: 1, b: 2, c: 3 }, ['a', 'c'])).toEqual({ a: 1, c: 3 });
    expect(() => pickAllowed({ passwordHash: 'x' }, ['passwordHash'])).toThrow();
  });
});
