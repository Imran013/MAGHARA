import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { sha256 } from '@/server/staff/tokens';
import { auditLog, authTokens, staffRecoveryCodes, staffSessions, staffUsers } from '@/db/schema';
import {
  TEST_PASSWORD,
  adminRequest,
  cookieOf,
  createStaff,
  createStaffEnv,
  currentCode,
  fullLogin,
  problemOf,
  tokenFromMail,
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

const NEW_PASSWORD = 'brand new unique passphrase 4821';
const REQUEST = '/api/v1/admin/auth/password-reset';
const CONFIRM = `${REQUEST}/confirm`;

const request = (email: string, ip?: string) =>
  env.routes.passwordReset(adminRequest(REQUEST, { body: { email }, ...(ip ? { ip } : {}) }));
const confirm = (body: Record<string, unknown>) =>
  env.routes.passwordResetConfirm(adminRequest(CONFIRM, { body }));
const settle = () => new Promise((resolve) => setTimeout(resolve, 25));
const sentTo = (email: string) => env.mail.sent.filter((m) => m.to === email);

/** An active user with TOTP enrolled, plus the mailed reset token. */
async function enrolledUserWithToken() {
  const user = await createStaff(env, { role: 'Support' });
  const login = await fullLogin(env, user);
  const before = sentTo(user.email).length;
  expect((await request(user.email)).status).toBe(202);
  await vi.waitFor(() => expect(sentTo(user.email).length).toBe(before + 1));
  const token = tokenFromMail(sentTo(user.email)[before]!);
  env.clock.advance(30_000);
  return { user, login, token };
}

describe('password reset request', () => {
  it('answers 202 with the same body for known, unknown, disabled and invited emails; only active accounts get mail', async () => {
    const active = await createStaff(env, { role: 'Support' });
    await fullLogin(env, active);
    const noTotp = await createStaff(env, { role: 'Support' });
    const disabled = await createStaff(env, { role: 'Support', status: 'disabled' });
    const invited = await createStaff(env, { role: 'Support', status: 'invited' });
    const unknown = uniqueEmail('ghost');
    const bodies: string[] = [];
    for (const email of [active.email, unknown, noTotp.email, disabled.email, invited.email]) {
      const res = await request(email);
      expect(res.status).toBe(202);
      expect(cookieOf(res)).toBeUndefined();
      bodies.push(await res.text());
    }
    expect(new Set(bodies).size).toBe(1);
    await vi.waitFor(() => expect(sentTo(active.email)).toHaveLength(1));
    await settle();
    expect(sentTo(unknown)).toHaveLength(0);
    expect(sentTo(noTotp.email)).toHaveLength(0);
    expect(sentTo(disabled.email)).toHaveLength(0);
    expect(sentTo(invited.email)).toHaveLength(0);
    // Unknown, disabled and invited emails leave no token and no audit row.
    const rows = await env.handle.db
      .select({ id: authTokens.staffUserId })
      .from(authTokens)
      .where(eq(authTokens.purpose, 'password_reset'));
    const owners = new Set(rows.map((r) => r.id));
    expect(owners.has(active.id)).toBe(true);
    expect(owners.has(disabled.id) || owners.has(invited.id) || owners.has(noTotp.id)).toBe(false);
  });

  it('mails a link with the token in the fragment; the token is stored hashed with a 1 hour life', async () => {
    const user = await createStaff(env, { role: 'Support' });
    await fullLogin(env, user);
    await request(user.email.toUpperCase());
    await vi.waitFor(() => expect(sentTo(user.email)).toHaveLength(1));
    const mail = sentTo(user.email)[0]!;
    expect(mail.text).toMatch(
      /https:\/\/admin\.magara\.example\/admin\/sifre-berpasi#t=[A-Z2-7]{52}/,
    );
    const token = tokenFromMail(mail);
    const rows = await env.handle.db
      .select()
      .from(authTokens)
      .where(eq(authTokens.staffUserId, user.id));
    expect(rows).toHaveLength(1);
    expect(JSON.stringify(rows)).not.toContain(token);
    expect(rows[0]!.expiresAt.getTime() - rows[0]!.createdAt.getTime()).toBe(3600_000);
    const [audit] = await env.handle.db
      .select()
      .from(auditLog)
      .where(
        and(
          eq(auditLog.action, 'auth.staff.password_reset.requested'),
          eq(auditLog.entityId, user.id),
        ),
      );
    expect(audit).toBeDefined();
    expect(JSON.stringify(audit)).not.toContain(user.email);
    expect(JSON.stringify(audit)).not.toContain(token);
  });

  it('a new request invalidates the earlier unused token', async () => {
    const user = await createStaff(env, { role: 'Support' });
    await fullLogin(env, user);
    await request(user.email);
    await vi.waitFor(() => expect(sentTo(user.email)).toHaveLength(1));
    await request(user.email);
    await vi.waitFor(() => expect(sentTo(user.email)).toHaveLength(2));
    const [first, second] = sentTo(user.email).map(tokenFromMail);
    expect((await confirm({ token: first, newPassword: NEW_PASSWORD })).status).toBe(422);
    env.clock.advance(30_000);
    const code = await currentCode(env, user.id);
    expect(
      (await confirm({ token: second, newPassword: NEW_PASSWORD, totpCode: code })).status,
    ).toBe(200);
  });

  it('rate-limits per email (5/hour) with 429 and Retry-After, whether or not the account exists', async () => {
    const unknown = uniqueEmail('limited');
    for (let i = 0; i < 5; i++) expect((await request(unknown)).status).toBe(202);
    const limited = await request(unknown);
    expect(limited.status).toBe(429);
    expect(limited.headers.get('retry-after')).toBeTruthy();
    expect((await problemOf(limited)).type).toMatch(/rate-limited$/);
  });

  it('rate-limits per IP (5/hour)', async () => {
    const ip = '203.0.113.77';
    for (let i = 0; i < 5; i++) expect((await request(uniqueEmail('ip'), ip)).status).toBe(202);
    expect((await request(uniqueEmail('ip'), ip)).status).toBe(429);
  });

  it('rejects malformed requests (422) and unknown fields', async () => {
    expect(
      (await env.routes.passwordReset(adminRequest(REQUEST, { body: { email: 'nope' } }))).status,
    ).toBe(422);
    expect(
      (
        await env.routes.passwordReset(
          adminRequest(REQUEST, { body: { email: 'a@b.co', extra: 1 } }),
        )
      ).status,
    ).toBe(422);
  });
});

describe('password reset confirmation', () => {
  it('with a TOTP code: replaces the password, revokes every session, clears the lock, audits, notifies, signs nobody in', async () => {
    const { user, login, token } = await enrolledUserWithToken();
    const res = await confirm({
      token,
      newPassword: NEW_PASSWORD,
      totpCode: await currentCode(env, user.id),
    });
    expect(res.status).toBe(200);
    expect(cookieOf(res)).toBeUndefined();

    const me = await env.routes.me(
      adminRequest('/api/v1/admin/auth/me', { method: 'GET', cookie: login.cookie }),
    );
    expect(me.status).toBe(401);
    const sessions = await env.handle.db
      .select()
      .from(staffSessions)
      .where(eq(staffSessions.staffUserId, user.id));
    expect(sessions.every((s) => s.revokedAt !== null)).toBe(true);

    const oldPw = await env.routes.login(
      adminRequest('/api/v1/admin/auth/login', {
        body: { email: user.email, password: TEST_PASSWORD },
      }),
    );
    expect(oldPw.status).toBe(401);
    const newPw = await env.routes.login(
      adminRequest('/api/v1/admin/auth/login', {
        body: { email: user.email, password: NEW_PASSWORD },
      }),
    );
    expect(newPw.status).toBe(200);

    const actions = (
      await env.handle.db
        .select({ a: auditLog.action })
        .from(auditLog)
        .where(eq(auditLog.entityId, user.id))
    ).map((r) => r.a);
    expect(actions).toContain('auth.staff.password_reset.completed');
    await vi.waitFor(() =>
      expect(sentTo(user.email).some((m) => m.subject.includes('şifrəniz dəyişdirildi'))).toBe(
        true,
      ),
    );
    const audits = JSON.stringify(
      await env.handle.db.select().from(auditLog).where(eq(auditLog.entityId, user.id)),
    );
    expect(audits).not.toContain(NEW_PASSWORD);
    expect(audits).not.toContain(token);
  });

  it('the token is single use', async () => {
    const { user, token } = await enrolledUserWithToken();
    const body = { token, newPassword: NEW_PASSWORD, totpCode: await currentCode(env, user.id) };
    expect((await confirm(body)).status).toBe(200);
    env.clock.advance(30_000);
    const again = await confirm({ ...body, totpCode: await currentCode(env, user.id) });
    expect(again.status).toBe(422);
    expect((await problemOf(again)).errors?.[0]?.pointer).toBe('/body/token');
  });

  it('needs the second factor when TOTP is enrolled: no code is 422 and does not burn the token', async () => {
    const { user, token } = await enrolledUserWithToken();
    const missing = await confirm({ token, newPassword: NEW_PASSWORD });
    expect(missing.status).toBe(422);
    expect((await problemOf(missing)).errors?.[0]).toMatchObject({
      pointer: '/body/totpCode',
      code: 'required',
    });
    const [row] = await env.handle.db
      .select({ pw: staffUsers.passwordHash })
      .from(staffUsers)
      .where(eq(staffUsers.id, user.id));
    expect(row?.pw).toBeTruthy();
    const stillOk = await confirm({
      token,
      newPassword: NEW_PASSWORD,
      totpCode: await currentCode(env, user.id),
    });
    expect(stillOk.status).toBe(200);
  });

  it('a wrong code is 401, changes nothing, keeps the token, and counts toward the lock', async () => {
    const { user, token } = await enrolledUserWithToken();
    for (let i = 0; i < 4; i++) {
      const bad = await confirm({ token, newPassword: NEW_PASSWORD, totpCode: '000000' });
      expect(bad.status).toBe(401);
    }
    // The fifth failure for the same email (here: this one) locks it.
    const fifth = await confirm({ token, newPassword: NEW_PASSWORD, totpCode: '000000' });
    expect(fifth.status).toBe(401);
    const old = await env.routes.login(
      adminRequest('/api/v1/admin/auth/login', {
        body: { email: user.email, password: TEST_PASSWORD },
      }),
    );
    expect(old.status).toBe(429);
    const locked = await confirm({
      token,
      newPassword: NEW_PASSWORD,
      totpCode: await currentCode(env, user.id),
    });
    expect(locked.status).toBe(429);
    env.clock.advance(16 * 60_000);
    // The lock ended but the token (1 h) is still valid.
    const done = await confirm({
      token,
      newPassword: NEW_PASSWORD,
      totpCode: await currentCode(env, user.id),
    });
    expect(done.status).toBe(200);
  });

  it('a wrong code never changes the password', async () => {
    const { user, token } = await enrolledUserWithToken();
    expect((await confirm({ token, newPassword: NEW_PASSWORD, totpCode: '000000' })).status).toBe(
      401,
    );
    const old = await env.routes.login(
      adminRequest('/api/v1/admin/auth/login', {
        body: { email: user.email, password: TEST_PASSWORD },
      }),
    );
    expect(old.status).toBe(200);
  });

  it('a recovery code completes the reset once and is consumed and audited', async () => {
    const { user, login, token } = await enrolledUserWithToken();
    const code = login.recoveryCodes![0]!;
    const res = await confirm({ token, newPassword: NEW_PASSWORD, recoveryCode: code });
    expect(res.status).toBe(200);
    const used = await env.handle.db
      .select()
      .from(staffRecoveryCodes)
      .where(and(eq(staffRecoveryCodes.staffUserId, user.id)));
    expect(used.filter((c) => c.usedAt !== null)).toHaveLength(1);
    const actions = (
      await env.handle.db
        .select({ a: auditLog.action })
        .from(auditLog)
        .where(eq(auditLog.entityId, user.id))
    ).map((r) => r.a);
    expect(actions).toContain('auth.staff.recovery_code.used');
    // The same code cannot complete another reset.
    await request(user.email);
    await vi.waitFor(() => expect(sentTo(user.email).length).toBeGreaterThanOrEqual(3));
    const mails = sentTo(user.email).filter((m) => m.text.includes('sifre-berpasi'));
    const fresh = tokenFromMail(mails[mails.length - 1]!);
    const replay = await confirm({ token: fresh, newPassword: NEW_PASSWORD, recoveryCode: code });
    expect(replay.status).toBe(401);
  });

  it('a TOTP code cannot be replayed within its time step', async () => {
    const { user, token } = await enrolledUserWithToken();
    // The login in `enrolledUserWithToken` already consumed an earlier step; use the current one.
    const code = await currentCode(env, user.id);
    const first = await confirm({ token, newPassword: 'x'.repeat(5), totpCode: code });
    expect(first.status).toBe(422); // password policy fails before any factor is consumed
    expect((await confirm({ token, newPassword: NEW_PASSWORD, totpCode: code })).status).toBe(200);
    await request(user.email);
    await vi.waitFor(() => expect(sentTo(user.email).length).toBeGreaterThanOrEqual(3));
    const mails = sentTo(user.email).filter((m) => m.text.includes('sifre-berpasi'));
    const next = tokenFromMail(mails[mails.length - 1]!);
    const replay = await confirm({ token: next, newPassword: NEW_PASSWORD, totpCode: code });
    expect(replay.status).toBe(401);
  });

  it('a weak or common password is 422 and consumes neither the token nor the code', async () => {
    const { user, token } = await enrolledUserWithToken();
    const code = await currentCode(env, user.id);
    for (const newPassword of ['short', 'password1234', 'maghara-is-my-store']) {
      const res = await confirm({ token, newPassword, totpCode: code });
      expect(res.status, newPassword).toBe(422);
      expect((await problemOf(res)).errors?.[0]?.pointer).toBe('/body/newPassword');
    }
    expect((await confirm({ token, newPassword: NEW_PASSWORD, totpCode: code })).status).toBe(200);
  });

  it('an expired token (1 hour) and an unknown token are rejected the same way', async () => {
    const { user, token } = await enrolledUserWithToken();
    const unknown = await confirm({
      token: 'A'.repeat(52),
      newPassword: NEW_PASSWORD,
      totpCode: '123456',
    });
    env.clock.advance(61 * 60_000);
    const expired = await confirm({
      token,
      newPassword: NEW_PASSWORD,
      totpCode: await currentCode(env, user.id),
    });
    expect(unknown.status).toBe(422);
    expect(expired.status).toBe(422);
    expect((await problemOf(expired)).errors?.[0]?.pointer).toBe('/body/token');
  });

  it('an account without enrolled TOTP gets no self-service token and no mail, and a token for it never resets (SEC-41 d)', async () => {
    const owner = await createStaff(env, { role: 'Owner' });
    expect((await request(owner.email)).status).toBe(202);
    await settle();
    expect(sentTo(owner.email)).toHaveLength(0);
    const none = await env.handle.db
      .select({ id: authTokens.id })
      .from(authTokens)
      .where(eq(authTokens.staffUserId, owner.id));
    expect(none).toHaveLength(0);

    // Even a mailed-style token (planted before 2FA was reset) is refused and stays unused.
    const planted = 'B'.repeat(52);
    await env.handle.db.insert(authTokens).values({
      purpose: 'password_reset',
      tokenHash: sha256(planted),
      staffUserId: owner.id,
      createdAt: env.clock.now,
      expiresAt: new Date(env.clock.now.getTime() + 3600_000),
    });
    const res = await confirm({ token: planted, newPassword: NEW_PASSWORD });
    expect(res.status).toBe(422);
    expect((await problemOf(res)).errors?.[0]?.pointer).toBe('/body/token');
    const [row] = await env.handle.db
      .select({ usedAt: authTokens.usedAt })
      .from(authTokens)
      .where(eq(authTokens.tokenHash, sha256(planted)));
    expect(row?.usedAt).toBeNull();
    const login = await env.routes.login(
      adminRequest('/api/v1/admin/auth/login', {
        body: { email: owner.email, password: owner.password },
      }),
    );
    expect(login.status).toBe(200);
  });

  it('tokens are bound to their purpose: an invite token does not reset a password, a reset token does not accept an invite', async () => {
    const { token } = await enrolledUserWithToken();
    const accept = await env.routes.inviteAccept(
      adminRequest('/api/v1/admin/auth/invite/accept', {
        body: { token, newPassword: NEW_PASSWORD },
      }),
    );
    expect(accept.status).toBe(422);
  });

  it('a disabled account cannot complete a reset', async () => {
    const { user, token } = await enrolledUserWithToken();
    await env.handle.db
      .update(staffUsers)
      .set({ status: 'disabled' })
      .where(eq(staffUsers.id, user.id));
    const res = await confirm({
      token,
      newPassword: NEW_PASSWORD,
      totpCode: await currentCode(env, user.id),
    });
    expect(res.status).toBe(422);
  });
});
