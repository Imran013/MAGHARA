import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  authTokens,
  auditLog,
  customers,
  rateLimits,
  staffRecoveryCodes,
  staffSessions,
  staffUsers,
} from '@/db/schema';
import { sha256 } from '@/server/staff/tokens';
import { runBootstrap, runRecover, type CliIo } from '../../../scripts/staff/cli';
import { parseStaffCliEnv } from '../../../scripts/staff/env';
import { ADMIN_ORIGIN } from '../../helpers/http';
import {
  adminRequest,
  cookieOf,
  createStaff,
  createStaffEnv,
  fullLogin,
  problemOf,
  uniqueEmail,
  type StaffEnv,
} from '../../helpers/staff';

let env: StaffEnv;
beforeAll(async () => {
  env = await createStaffEnv();
});
afterAll(async () => {
  await env.close();
});

function capture(prompt?: CliIo['prompt']) {
  const out: string[] = [];
  const err: string[] = [];
  const io: CliIo = { out: (l) => out.push(l), err: (l) => err.push(l), prompt };
  return { io, out, err };
}

const run = (
  fn: typeof runBootstrap,
  argv: string[],
  io: CliIo,
  extraEnv: Record<string, string> = {},
) =>
  fn({
    argv,
    env: { ADMIN_ORIGIN, ...extraEnv },
    io,
    now: () => env.clock.now,
    handle: env.handle,
  });

describe('staff:bootstrap', () => {
  it('creates the first Owner invite, prints the link once to stdout only, then the invite signs nobody in', async () => {
    const solo = await createStaffEnv();
    try {
      const email = uniqueEmail('owner');
      const c = capture();
      const code = await runBootstrap({
        argv: ['--email', email, '--name', 'First Owner'],
        env: { ADMIN_ORIGIN },
        io: c.io,
        now: () => solo.clock.now,
        handle: solo.handle,
      });
      expect(code).toBe(0);
      expect(c.out).toHaveLength(1);
      const link = c.out[0]!;
      expect(link).toMatch(new RegExp(`^${ADMIN_ORIGIN}/admin/davet#t=[A-Z2-7]{52}$`));
      const token = link.split('#t=')[1]!;
      expect(c.err.join('\n')).not.toContain(token);

      const [user] = await solo.handle.db
        .select({ status: staffUsers.status, hash: staffUsers.passwordHash })
        .from(staffUsers)
        .where(eq(staffUsers.email, email));
      expect(user).toEqual({ status: 'invited', hash: null });
      const audit = await solo.handle.db
        .select()
        .from(auditLog)
        .where(eq(auditLog.action, 'auth.staff.bootstrap'));
      expect(audit).toHaveLength(1);
      expect(audit[0]?.actorType).toBe('system');
      expect(JSON.stringify(audit)).not.toContain(token);
      const stored = await solo.handle.db.select({ h: authTokens.tokenHash }).from(authTokens);
      expect(JSON.stringify(stored)).not.toContain(token);

      // An invited account cannot log in with anything.
      const login = await solo.routes.login(
        adminRequest('/api/v1/admin/auth/login', {
          body: { email, password: 'whatever password 1' },
        }),
      );
      expect(login.status).toBe(401);

      // Accept: policy first, then the token works exactly once.
      const accept = (newPassword: string) =>
        solo.routes.inviteAccept(
          adminRequest('/api/v1/admin/auth/invite/accept', { body: { token, newPassword } }),
        );
      expect((await accept('short')).status).toBe(422);
      const ctx = await accept(`${email.split('@')[0]}-extra-long`);
      expect(ctx.status).toBe(422); // contains the email local part
      expect((await accept('a perfectly fine passphrase 42')).status).toBe(200);
      const reuse = await accept('another fine passphrase 43');
      expect(reuse.status).toBe(422);
      expect((await problemOf(reuse)).errors?.[0]?.pointer).toBe('/body/token');

      // Signing in now forces TOTP enrolment.
      const first = await solo.routes.login(
        adminRequest('/api/v1/admin/auth/login', {
          body: { email, password: 'a perfectly fine passphrase 42' },
        }),
      );
      expect(await first.json()).toEqual({ state: 'two-factor-required', method: 'enroll' });
      expect(cookieOf(first)).toBeDefined();
    } finally {
      await solo.close();
    }
  });

  it('refuses when an active Owner exists, and a second run invalidates the earlier invite', async () => {
    const solo = await createStaffEnv();
    try {
      const email = uniqueEmail('owner');
      const first = capture();
      const second = capture();
      const rt = (c: ReturnType<typeof capture>, e: string) => ({
        argv: ['--email', e],
        env: { ADMIN_ORIGIN },
        io: c.io,
        now: () => solo.clock.now,
        handle: solo.handle,
      });
      expect(await runBootstrap(rt(first, email))).toBe(0);
      expect(await runBootstrap(rt(second, email))).toBe(0);
      const tokenOf = (c: ReturnType<typeof capture>) => c.out[0]!.split('#t=')[1]!;
      const body = (token: string) => ({ token, newPassword: 'a perfectly fine passphrase 42' });
      const old = await solo.routes.inviteAccept(
        adminRequest('/api/v1/admin/auth/invite/accept', { body: body(tokenOf(first)) }),
      );
      expect(old.status).toBe(422);
      const fresh = await solo.routes.inviteAccept(
        adminRequest('/api/v1/admin/auth/invite/accept', { body: body(tokenOf(second)) }),
      );
      expect(fresh.status).toBe(200);

      // Now an active Owner exists: a second Owner is refused, with no token printed.
      const third = capture();
      expect(await runBootstrap(rt(third, uniqueEmail('second')))).toBe(1);
      expect(third.out).toEqual([]);
      expect(third.err.join(' ')).toMatch(/active Owner already exists/);
      const owners = await solo.handle.db.select({ id: staffUsers.id }).from(staffUsers);
      expect(owners).toHaveLength(1);
    } finally {
      await solo.close();
    }
  });

  it('refuses a pending invite for a different address', async () => {
    const solo = await createStaffEnv();
    try {
      const rt = (c: ReturnType<typeof capture>, e: string) => ({
        argv: ['--email', e],
        env: { ADMIN_ORIGIN },
        io: c.io,
        now: () => solo.clock.now,
        handle: solo.handle,
      });
      expect(await runBootstrap(rt(capture(), uniqueEmail('a')))).toBe(0);
      const other = capture();
      expect(await runBootstrap(rt(other, uniqueEmail('b')))).toBe(1);
      expect(other.err.join(' ')).toMatch(/another email/);
    } finally {
      await solo.close();
    }
  });

  it('prints usage for bad arguments and never echoes values', async () => {
    const c = capture();
    expect(await run(runBootstrap, ['--email', 'not-an-email'], c.io)).toBe(2);
    expect(await run(runBootstrap, ['--bogus'], capture().io)).toBe(1);
    expect(c.err.join(' ')).not.toContain('not-an-email');
  });

  it('script env refuses a missing or malformed environment without printing values', () => {
    expect(() => parseStaffCliEnv({ DATABASE_URL: 'x', APP_ENV: 'test' })).toThrow(/ADMIN_ORIGIN/);
    expect(() =>
      parseStaffCliEnv({ DATABASE_URL: 'secret-conn', APP_ENV: 'test', ADMIN_ORIGIN: 'nope' }),
    ).toThrow(/values are not shown/);
    expect(
      parseStaffCliEnv({ DATABASE_URL: 'x', APP_ENV: 'test', ADMIN_ORIGIN: ADMIN_ORIGIN })
        .ADMIN_ORIGIN,
    ).toBe(ADMIN_ORIGIN);
  });
});

describe('staff:recover', () => {
  async function enrolledUser() {
    const user = await createStaff(env, { role: 'Manager' });
    const { cookie } = await fullLogin(env, user);
    return { user, cookie };
  }

  it('needs explicit confirmation and does nothing without it', async () => {
    const { user } = await enrolledUser();
    const c = capture();
    expect(await run(runRecover, ['--email', user.email], c.io)).toBe(2);
    expect(
      await run(runRecover, ['--email', user.email, '--confirm', 'other@example.invalid'], c.io),
    ).toBe(2);
    const [row] = await env.handle.db
      .select({ enabled: staffUsers.totpEnabledAt })
      .from(staffUsers)
      .where(eq(staffUsers.id, user.id));
    expect(row?.enabled).not.toBeNull();
  });

  it('accepts a retyped email at the prompt', async () => {
    const { user } = await enrolledUser();
    const c = capture(async () => user.email.toUpperCase());
    expect(await run(runRecover, ['--email', user.email], c.io)).toBe(0);
  });

  it('resets 2FA, deletes recovery codes, revokes sessions, clears the lock, audits as system', async () => {
    const { user, cookie } = await enrolledUser();
    // Lock the account first.
    for (let i = 0; i < 5; i++) {
      await env.routes.login(
        adminRequest('/api/v1/admin/auth/login', {
          body: { email: user.email, password: 'wrong password!!' },
        }),
      );
    }
    const locked = await env.routes.login(
      adminRequest('/api/v1/admin/auth/login', {
        body: { email: user.email, password: user.password },
      }),
    );
    expect(locked.status).toBe(429);

    const c = capture();
    expect(await run(runRecover, ['--email', user.email, '--confirm', user.email], c.io)).toBe(0);
    expect(c.out).toEqual([]);

    const [row] = await env.handle.db
      .select({
        enc: staffUsers.totpSecretEnc,
        keyId: staffUsers.totpKeyId,
        enabled: staffUsers.totpEnabledAt,
        step: staffUsers.totpLastUsedStep,
      })
      .from(staffUsers)
      .where(eq(staffUsers.id, user.id));
    expect(row).toEqual({ enc: null, keyId: null, enabled: null, step: null });
    expect(
      await env.handle.db
        .select()
        .from(staffRecoveryCodes)
        .where(eq(staffRecoveryCodes.staffUserId, user.id)),
    ).toHaveLength(0);
    const sessions = await env.handle.db
      .select({ revokedAt: staffSessions.revokedAt })
      .from(staffSessions)
      .where(eq(staffSessions.staffUserId, user.id));
    expect(sessions.every((s) => s.revokedAt !== null)).toBe(true);
    const me = await env.routes.me(
      adminRequest('/api/v1/admin/auth/me', { method: 'GET', cookie }),
    );
    expect(me.status).toBe(401);

    // Unlocked, and the next login forces enrolment again.
    const again = await env.routes.login(
      adminRequest('/api/v1/admin/auth/login', {
        body: { email: user.email, password: user.password },
      }),
    );
    expect(await again.json()).toEqual({ state: 'two-factor-required', method: 'enroll' });

    const audit = await env.handle.db
      .select()
      .from(auditLog)
      .where(eq(auditLog.action, 'auth.staff.recover'));
    const mine = audit.filter((a) => a.entityId === user.id);
    expect(mine).toHaveLength(1);
    expect(mine[0]?.actorType).toBe('system');
    expect(mine[0]?.metadata).toMatchObject({ via: 'cli' });
    void rateLimits;
  });

  describe('--issue-reset-link (lost password and lost 2FA)', () => {
    const NEW_PASSWORD = 'operator issued unique passphrase 9137';
    const confirm = (body: Record<string, unknown>) =>
      env.routes.passwordResetConfirm(
        adminRequest('/api/v1/admin/auth/password-reset/confirm', { body }),
      );
    const issue = async (email: string) => {
      const c = capture();
      const code = await run(
        runRecover,
        ['--email', email, '--confirm', email, '--issue-reset-link'],
        c.io,
      );
      return { c, code, token: c.out[0]?.split('#t=')[1] ?? '' };
    };

    it('prints a one-time link to stdout only, resets 2FA, and the link resets the password with no second factor', async () => {
      const owner = await createStaff(env, { role: 'Owner' });
      const { cookie } = await fullLogin(env, owner);
      const { c, code, token } = await issue(owner.email);
      expect(code).toBe(0);
      expect(c.out).toHaveLength(1);
      expect(c.out[0]).toMatch(
        new RegExp(`^${ADMIN_ORIGIN}/admin/sifre-berpasi#t=OP-[A-Z2-7]{52}$`),
      );
      expect(c.err.join('\n')).not.toContain(token);
      const rows = await env.handle.db
        .select()
        .from(authTokens)
        .where(eq(authTokens.staffUserId, owner.id));
      expect(JSON.stringify(rows)).not.toContain(token);
      expect(rows).toHaveLength(1);
      expect(rows[0]!.expiresAt.getTime() - rows[0]!.createdAt.getTime()).toBe(3600_000);

      const res = await confirm({ token, newPassword: NEW_PASSWORD });
      expect(res.status).toBe(200);
      // Single use.
      expect((await confirm({ token, newPassword: NEW_PASSWORD })).status).toBe(422);
      // Old session dead, new password works (forced enrolment next).
      const me = await env.routes.me(
        adminRequest('/api/v1/admin/auth/me', { method: 'GET', cookie }),
      );
      expect(me.status).toBe(401);
      const login = await env.routes.login(
        adminRequest('/api/v1/admin/auth/login', {
          body: { email: owner.email, password: NEW_PASSWORD },
        }),
      );
      expect(login.status).toBe(200);
      const audit = await env.handle.db
        .select()
        .from(auditLog)
        .where(eq(auditLog.action, 'auth.staff.password_reset.completed'));
      expect(audit.find((a) => a.entityId === owner.id)?.metadata).toMatchObject({ via: 'cli' });
    });

    it('the link expires after 1 hour', async () => {
      const user = await createStaff(env, { role: 'Support' });
      const { token } = await issue(user.email);
      env.clock.advance(61 * 60_000);
      expect((await confirm({ token, newPassword: NEW_PASSWORD })).status).toBe(422);
    });

    it('is bound to its purpose: the operator prefix cannot be added to a mailed token, and the link is no invite token', async () => {
      const user = await createStaff(env, { role: 'Support' });
      // A self-service style token (no TOTP: planted) is refused, and "OP-" + it is simply unknown.
      const mailed = 'C'.repeat(52);
      await env.handle.db.insert(authTokens).values({
        purpose: 'password_reset',
        tokenHash: sha256(mailed),
        staffUserId: user.id,
        createdAt: env.clock.now,
        expiresAt: new Date(env.clock.now.getTime() + 3600_000),
      });
      expect((await confirm({ token: mailed, newPassword: NEW_PASSWORD })).status).toBe(422);
      expect((await confirm({ token: `OP-${mailed}`, newPassword: NEW_PASSWORD })).status).toBe(
        422,
      );
      const { token } = await issue(user.email);
      const accept = await env.routes.inviteAccept(
        adminRequest('/api/v1/admin/auth/invite/accept', {
          body: { token, newPassword: NEW_PASSWORD },
        }),
      );
      expect(accept.status).toBe(422);
    });

    it('stores the link with purpose operator_password_reset and redeems it', async () => {
      const user = await createStaff(env, { role: 'Support' });
      const { token } = await issue(user.email);
      const rows = await env.handle.db
        .select()
        .from(authTokens)
        .where(eq(authTokens.staffUserId, user.id));
      expect(rows.map((r) => r.purpose)).toEqual(['operator_password_reset']);
      expect((await confirm({ token, newPassword: NEW_PASSWORD })).status).toBe(200);
    });

    it('still redeems a legacy OP- row stored as password_reset, once', async () => {
      const user = await createStaff(env, { role: 'Support' });
      const legacy = `OP-${'D'.repeat(52)}`;
      await env.handle.db.insert(authTokens).values({
        purpose: 'password_reset',
        tokenHash: sha256(legacy),
        staffUserId: user.id,
        createdAt: env.clock.now,
        expiresAt: new Date(env.clock.now.getTime() + 3600_000),
      });
      expect((await confirm({ token: legacy, newPassword: NEW_PASSWORD })).status).toBe(200);
      expect((await confirm({ token: legacy, newPassword: NEW_PASSWORD })).status).toBe(422);
    });

    it('does not let a customer token redeem as an operator token', async () => {
      const user = await createStaff(env, { role: 'Support' });
      const [cust] = await env.handle.db
        .insert(customers)
        .values({
          email: `x-${user.email}`,
          passwordHash: 'x',
          fullName: 'Cross Realm',
          termsAcceptedAt: env.clock.now,
        })
        .returning({ id: customers.id });
      const planted = `OP-${'E'.repeat(52)}`;
      await env.handle.db.insert(authTokens).values({
        purpose: 'password_reset',
        tokenHash: sha256(planted),
        customerId: cust!.id,
        createdAt: env.clock.now,
        expiresAt: new Date(env.clock.now.getTime() + 3600_000),
      });
      expect((await confirm({ token: planted, newPassword: NEW_PASSWORD })).status).toBe(422);
    });

    it('refuses accounts that are not active and prints nothing', async () => {
      const disabled = await createStaff(env, { role: 'Support', status: 'disabled' });
      const { c, code } = await issue(disabled.email);
      expect(code).toBe(1);
      expect(c.out).toEqual([]);
    });
  });

  it('reports an unknown email without leaking anything else', async () => {
    const c = capture();
    const email = uniqueEmail('nobody');
    expect(await run(runRecover, ['--email', email, '--confirm', email], c.io)).toBe(1);
    expect(c.err.join(' ')).toMatch(/No staff user/);
  });
});
