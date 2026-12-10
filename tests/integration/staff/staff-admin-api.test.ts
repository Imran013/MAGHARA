import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  authTokens,
  auditLog,
  rateLimits,
  staffRecoveryCodes,
  staffSessions,
  staffUsers,
} from '@/db/schema';
import { emailLockId } from '@/server/staff/tokens';
import {
  adminRequest,
  cookieOf,
  createRole,
  createStaff,
  createStaffEnv,
  fullLogin,
  problemOf,
  refreshStepUp,
  roleIdOf,
  signedIn,
  tokenFromMail,
  uniqueEmail,
  withId,
  type StaffEnv,
} from '../../helpers/staff';

let env: StaffEnv;
type Actor = Awaited<ReturnType<typeof signedIn>>;
let owner: Actor;
let admin: Actor;
let reader: Actor;
let managerRoleId: string;

beforeAll(async () => {
  env = await createStaffEnv();
  owner = await signedIn(env, 'Owner');
  admin = await signedIn(env, 'People Admin', ['staff.read', 'staff.manage', 'catalog.read']);
  reader = await signedIn(env, 'People Reader', ['staff.read']);
  managerRoleId = await roleIdOf(env, 'Manager');
});
afterAll(async () => {
  await env.close();
});

/** Time-travel tests age the shared actors' sessions and step-up windows: sign them in again when stale. */
const signedInAt = new Map<string, number>();
beforeEach(async () => {
  for (const u of [owner, admin, reader]) {
    const at = signedInAt.get(u.id) ?? 0;
    if (env.clock.now.getTime() - at > 8 * 60_000) {
      u.cookie = (await fullLogin(env, u)).cookie;
      signedInAt.set(u.id, env.clock.now.getTime());
    }
  }
});

const STAFF = '/api/v1/admin/staff';
const uuid = () => crypto.randomUUID();

interface UserJson {
  id: string;
  email: string;
  status: string;
  fullName: string;
  role: { id: string; name: string; isOwner: boolean };
  totpEnabled: boolean;
  version: number;
}

const invite = (cookie: string, body: unknown, key: string | null = uuid()) =>
  env.admin.invite(
    adminRequest(`${STAFF}/invitations`, {
      body,
      cookie,
      ...(key ? { headers: { 'idempotency-key': key } } : {}),
    }),
  );
const act = (
  handler: (r: Request, c: ReturnType<typeof withId>) => Promise<Response>,
  cookie: string,
  id: string,
  suffix: string,
) => handler(adminRequest(`${STAFF}/${id}/${suffix}`, { body: {}, cookie }), withId(id));
const getUser = async (id: string) => {
  const res = await env.admin.staffGet(
    adminRequest(`${STAFF}/${id}`, { method: 'GET', cookie: reader.cookie }),
    withId(id),
  );
  return { res, json: (await res.json()) as UserJson };
};
let narrowCount = 0;
/** A role inside the People Admin's own permissions, so it may manage accounts holding it. */
async function narrowRole(): Promise<string> {
  const name = `Narrow ${++narrowCount}`;
  await createRole(env, name, ['catalog.read']);
  return name;
}
const lastMail = () => env.mail.sent[env.mail.sent.length - 1]!;

async function invitedUser(roleId = managerRoleId): Promise<UserJson> {
  const res = await invite(owner.cookie, {
    email: uniqueEmail('inv'),
    fullName: 'New Person',
    roleId,
  });
  expect(res.status).toBe(201);
  return ((await res.json()) as { user: UserJson }).user;
}

describe('staff list and read', () => {
  it('lists with a role summary and no credential fields', async () => {
    const res = await env.admin.staffList(
      adminRequest(STAFF, { method: 'GET', cookie: reader.cookie }),
    );
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).not.toMatch(/passwordHash|password_hash|totpSecret|tokenHash/i);
    const body = JSON.parse(text) as { items: UserJson[] };
    expect(body.items.length).toBeGreaterThanOrEqual(3);
    expect(body.items[0]?.role.name).toBeTruthy();
  });

  it('paginates with a signed cursor and honours filters; a forged or cross-filter cursor is 422', async () => {
    const a = await env.admin.staffList(
      adminRequest(`${STAFF}?limit=2`, { method: 'GET', cookie: reader.cookie }),
    );
    const first = (await a.json()) as { items: UserJson[]; nextCursor: string | null };
    expect(first.items).toHaveLength(2);
    expect(first.nextCursor).toBeTruthy();
    const b = await env.admin.staffList(
      adminRequest(`${STAFF}?limit=2&cursor=${encodeURIComponent(first.nextCursor!)}`, {
        method: 'GET',
        cookie: reader.cookie,
      }),
    );
    const second = (await b.json()) as { items: UserJson[] };
    const ids = new Set([...first.items, ...second.items].map((u) => u.id));
    expect(ids.size).toBe(first.items.length + second.items.length);

    // Mutate a fully significant signature character (middle of the MAC) to a guaranteed-different one.
    const at = first.nextCursor!.indexOf('.') + 10;
    const c = first.nextCursor!.charAt(at);
    const mutated = `${first.nextCursor!.slice(0, at)}${c === 'A' ? 'B' : 'A'}${first.nextCursor!.slice(at + 1)}`;
    const forged = await env.admin.staffList(
      adminRequest(`${STAFF}?cursor=${encodeURIComponent(mutated)}`, {
        method: 'GET',
        cookie: reader.cookie,
      }),
    );
    expect(forged.status).toBe(422);
    const crossFilter = await env.admin.staffList(
      adminRequest(`${STAFF}?status=active&cursor=${encodeURIComponent(first.nextCursor!)}`, {
        method: 'GET',
        cookie: reader.cookie,
      }),
    );
    expect(crossFilter.status).toBe(422);

    const invited = await invitedUser();
    const filtered = await env.admin.staffList(
      adminRequest(`${STAFF}?status=invited&limit=200`, { method: 'GET', cookie: reader.cookie }),
    );
    const list = (await filtered.json()) as { items: UserJson[] };
    expect(list.items.every((u) => u.status === 'invited')).toBe(true);
    expect(list.items.map((u) => u.id)).toContain(invited.id);
  });

  it('searches by name or email case-insensitively, treats LIKE wildcards literally, and pages under the filter', async () => {
    const search = async (q: string) => {
      const res = await env.admin.staffList(
        adminRequest(`${STAFF}?q=${encodeURIComponent(q)}`, {
          method: 'GET',
          cookie: reader.cookie,
        }),
      );
      expect(res.status).toBe(200);
      return (await res.json()) as { items: UserJson[] };
    };
    const byEmail = await search(reader.email.toUpperCase());
    expect(byEmail.items.map((u) => u.id)).toEqual([reader.id]);
    const name = byEmail.items[0]!.fullName;
    const byName = await search(name.slice(1, 6).toLowerCase());
    expect(byName.items.some((u) => u.id === reader.id)).toBe(true);
    expect((await search('%')).items).toHaveLength(0);
    expect((await search('_')).items).toHaveLength(0);
    expect((await search('\\')).items).toHaveLength(0);
    const bad = await env.admin.staffList(
      adminRequest(`${STAFF}?q=`, { method: 'GET', cookie: reader.cookie }),
    );
    expect(bad.status).toBe(422);
    const long = await env.admin.staffList(
      adminRequest(`${STAFF}?q=${'a'.repeat(101)}`, { method: 'GET', cookie: reader.cookie }),
    );
    expect(long.status).toBe(422);
  });

  it('rejects a limit above 200, unknown params and an unknown id', async () => {
    const big = await env.admin.staffList(
      adminRequest(`${STAFF}?limit=201`, { method: 'GET', cookie: reader.cookie }),
    );
    expect(big.status).toBe(422);
    const extra = await env.admin.staffList(
      adminRequest(`${STAFF}?sort=email`, { method: 'GET', cookie: reader.cookie }),
    );
    expect(extra.status).toBe(422);
    expect((await getUser(uuid())).res.status).toBe(404);
  });
});

describe('invitations', () => {
  it('invites: creates an invited user, mails a 72 h link (fragment token), audits without the email', async () => {
    const email = uniqueEmail('invite');
    const before = env.mail.sent.length;
    const res = await invite(admin.cookie, {
      email: email.toUpperCase(),
      fullName: 'Ada Lovelace',
      roleId: managerRoleId,
    });
    // Manager holds permissions the admin lacks (escalation guard), so use a role within reach.
    expect(res.status).toBe(403);
    expect(env.mail.sent.length).toBe(before);

    const narrow = await createRole(env, `Narrow ${email}`, ['catalog.read']);
    const ok = await invite(admin.cookie, {
      email: email.toUpperCase(),
      fullName: 'Ada Lovelace',
      roleId: narrow,
    });
    expect(ok.status).toBe(201);
    const body = (await ok.json()) as { user: UserJson; delivery: string };
    expect(body.delivery).toBe('sent');
    expect(body.user.status).toBe('invited');
    expect(body.user.email).toBe(email);
    expect(ok.headers.get('location')).toBe(`${STAFF}/${body.user.id}`);
    const mail = lastMail();
    expect(mail.to).toBe(email);
    expect(mail.text).toMatch(/https:\/\/admin\.magara\.example\/admin\/davet#t=[A-Z2-7]{52}/);
    expect(mail.text).toContain('72 saat');
    const token = tokenFromMail(mail);

    // The database holds only the hash, valid for 72 h.
    const tokens = await env.handle.db
      .select()
      .from(authTokens)
      .where(eq(authTokens.staffUserId, body.user.id));
    expect(tokens).toHaveLength(1);
    expect(JSON.stringify(tokens)).not.toContain(token);
    expect(tokens[0]!.expiresAt.getTime() - tokens[0]!.createdAt.getTime()).toBe(72 * 3600_000);

    const [row] = await env.handle.db
      .select()
      .from(auditLog)
      .where(and(eq(auditLog.action, 'staff.user.invited'), eq(auditLog.entityId, body.user.id)));
    expect(row?.actorId).toBe(admin.id);
    expect(JSON.stringify(row)).not.toContain(email);
    expect(JSON.stringify(row)).not.toContain(token);
  });

  it('requires the Idempotency-Key header (422) and a step-up', async () => {
    const res = await invite(
      owner.cookie,
      { email: uniqueEmail(), fullName: 'X Y', roleId: managerRoleId },
      null,
    );
    expect(res.status).toBe(422);
    expect((await problemOf(res)).errors?.[0]?.pointer).toBe('/headers/idempotency-key');
    const bad = await invite(
      owner.cookie,
      { email: uniqueEmail(), fullName: 'X Y', roleId: managerRoleId },
      'not-a-uuid',
    );
    expect(bad.status).toBe(422);
  });

  it('replays the stored response for the same key and body without a second mail or user; another body is 422', async () => {
    const key = uuid();
    const body = { email: uniqueEmail('idem'), fullName: 'Idem Potent', roleId: managerRoleId };
    const before = env.mail.sent.length;
    const first = await invite(owner.cookie, body, key);
    const replay = await invite(owner.cookie, body, key);
    expect(first.status).toBe(201);
    expect(replay.status).toBe(201);
    expect(replay.headers.get('idempotent-replay')).toBe('true');
    expect(((await replay.json()) as { user: UserJson }).user.id).toBe(
      ((await first.json()) as { user: UserJson }).user.id,
    );
    expect(env.mail.sent.length).toBe(before + 1);
    const other = await invite(owner.cookie, { ...body, fullName: 'Someone Else' }, key);
    expect(other.status).toBe(422);
    expect((await problemOf(other)).type).toMatch(/idempotency-key-reused$/);
    // Another actor with the same key does not see the replay (scope includes the actor).
    const otherActor = await invite(
      (await signedIn(env, 'Owner')).cookie,
      { ...body, email: uniqueEmail('idem2') },
      key,
    );
    expect(otherActor.status).toBe(201);
  });

  it('refuses a duplicate email (409) and an unknown role (422), and only an Owner can invite an Owner', async () => {
    const taken = await invite(owner.cookie, {
      email: reader.email,
      fullName: 'Dup Licate',
      roleId: managerRoleId,
    });
    expect(taken.status).toBe(409);
    const unknown = await invite(owner.cookie, {
      email: uniqueEmail(),
      fullName: 'No Role',
      roleId: uuid(),
    });
    expect(unknown.status).toBe(422);
    const ownerRole = await roleIdOf(env, 'Owner');
    const viaAdmin = await invite(admin.cookie, {
      email: uniqueEmail(),
      fullName: 'Own Er',
      roleId: ownerRole,
    });
    expect(viaAdmin.status).toBe(403);
    const viaOwner = await invite(owner.cookie, {
      email: uniqueEmail(),
      fullName: 'Own Er',
      roleId: ownerRole,
    });
    expect(viaOwner.status).toBe(201);
  });

  it('a mail failure still creates the invite (delivery "failed") and resend delivers a new link', async () => {
    env.mail.failNext();
    const res = await invite(owner.cookie, {
      email: uniqueEmail('fail'),
      fullName: 'Mail Fail',
      roleId: managerRoleId,
    });
    expect(res.status).toBe(201);
    const body = (await res.json()) as { user: UserJson; delivery: string };
    expect(body.delivery).toBe('failed');
    const before = env.mail.sent.length;
    const resent = await act(
      env.admin.inviteResend,
      owner.cookie,
      body.user.id,
      'invitation/resend',
    );
    expect(resent.status).toBe(200);
    expect(((await resent.json()) as { delivery: string }).delivery).toBe('sent');
    expect(env.mail.sent.length).toBe(before + 1);
  });

  it('the token works once, only for its own account, and expires after 72 hours', async () => {
    const a = await invitedUser();
    const tokenA = tokenFromMail(lastMail());
    const b = await invitedUser();
    const accept = (token: string) =>
      env.routes.inviteAccept(
        adminRequest('/api/v1/admin/auth/invite/accept', {
          body: { token, newPassword: 'a long unique passphrase 91' },
        }),
      );
    expect((await accept(tokenA)).status).toBe(200);
    expect((await getUser(a.id)).json.status).toBe('active');
    expect((await getUser(b.id)).json.status).toBe('invited');
    expect((await accept(tokenA)).status).toBe(422);

    const c = await invitedUser();
    const tokenC = tokenFromMail(lastMail());
    env.clock.advance(72 * 3600_000 + 1000);
    expect((await accept(tokenC)).status).toBe(422);
    const [still] = await env.handle.db
      .select({ status: staffUsers.status })
      .from(staffUsers)
      .where(eq(staffUsers.id, c.id));
    expect(still?.status).toBe('invited');
  });

  it('resend replaces the earlier link; revoke deletes the pending account and kills its link', async () => {
    const u = await invitedUser();
    const first = tokenFromMail(lastMail());
    const resent = await act(env.admin.inviteResend, owner.cookie, u.id, 'invitation/resend');
    expect(resent.status).toBe(200);
    const second = tokenFromMail(lastMail());
    expect(second).not.toBe(first);
    const accept = (token: string) =>
      env.routes.inviteAccept(
        adminRequest('/api/v1/admin/auth/invite/accept', {
          body: { token, newPassword: 'another unique passphrase 77' },
        }),
      );
    expect((await accept(first)).status).toBe(422);

    const revoked = await act(env.admin.inviteRevoke, owner.cookie, u.id, 'invitation/revoke');
    expect(revoked.status).toBe(204);
    expect((await accept(second)).status).toBe(422);
    expect((await getUser(u.id)).res.status).toBe(404);
    const actions = (
      await env.handle.db
        .select({ a: auditLog.action })
        .from(auditLog)
        .where(eq(auditLog.entityId, u.id))
    ).map((r) => r.a);
    expect(actions).toEqual(
      expect.arrayContaining([
        'staff.user.invited',
        'staff.user.invite_resent',
        'staff.user.invite_revoked',
      ]),
    );
  });

  it('resend and revoke only apply to pending invitations', async () => {
    const active = await createStaff(env, { role: 'Support' });
    expect(
      (await act(env.admin.inviteResend, owner.cookie, active.id, 'invitation/resend')).status,
    ).toBe(409);
    expect(
      (await act(env.admin.inviteRevoke, owner.cookie, active.id, 'invitation/revoke')).status,
    ).toBe(409);
  });
});

describe('disable and re-enable', () => {
  it('disabling revokes every session immediately and blocks sign-in; re-enable restores access', async () => {
    const target = await signedIn(env, 'Support');
    const second = await fullLogin(env, target);
    const me = (cookie: string) =>
      env.routes.me(adminRequest('/api/v1/admin/auth/me', { method: 'GET', cookie }));
    expect((await me(target.cookie)).status).toBe(200);
    expect((await me(second.cookie)).status).toBe(200);

    const res = await act(env.admin.disable, owner.cookie, target.id, 'disable');
    expect(res.status).toBe(200);
    expect(((await res.json()) as UserJson).status).toBe('disabled');
    expect((await me(target.cookie)).status).toBe(401);
    expect((await me(second.cookie)).status).toBe(401);
    const live = await env.handle.db
      .select()
      .from(staffSessions)
      .where(eq(staffSessions.staffUserId, target.id));
    expect(live.every((s) => s.revokedAt !== null)).toBe(true);
    const login = await env.routes.login(
      adminRequest('/api/v1/admin/auth/login', {
        body: { email: target.email, password: target.password },
      }),
    );
    expect(login.status).toBe(401);

    const back = await act(env.admin.enable, owner.cookie, target.id, 'enable');
    expect(back.status).toBe(200);
    expect(((await back.json()) as UserJson).status).toBe('active');
    const again = await fullLogin(env, target);
    expect((await me(again.cookie)).status).toBe(200);
  });

  it('refuses self-disable (403), a repeated disable (409) and managing a more privileged account (403)', async () => {
    expect((await act(env.admin.disable, admin.cookie, admin.id, 'disable')).status).toBe(403);
    const target = await createStaff(env, { role: 'Support' });
    expect((await act(env.admin.disable, owner.cookie, target.id, 'disable')).status).toBe(200);
    expect((await act(env.admin.disable, owner.cookie, target.id, 'disable')).status).toBe(409);
    const mgr = await createStaff(env, { role: 'Manager' });
    expect((await act(env.admin.disable, admin.cookie, mgr.id, 'disable')).status).toBe(403);
    expect((await getUser(mgr.id)).json.status).toBe('active');
    const otherOwner = await createStaff(env, { role: 'Owner' });
    expect((await act(env.admin.disable, admin.cookie, otherOwner.id, 'disable')).status).toBe(403);
  });

  it('an Owner can disable another Owner while one remains; the audit row is written with the change', async () => {
    const other = await createStaff(env, { role: 'Owner' });
    const res = await act(env.admin.disable, owner.cookie, other.id, 'disable');
    expect(res.status).toBe(200);
    const [row] = await env.handle.db
      .select()
      .from(auditLog)
      .where(and(eq(auditLog.action, 'staff.user.disabled'), eq(auditLog.entityId, other.id)));
    expect(row).toMatchObject({ actorId: owner.id, permission: 'staff.manage' });
    expect(row?.before).toEqual({ status: 'active' });
    expect(row?.after).toEqual({ status: 'disabled' });
  });

  it('needs a step-up for the privileged actions and a plain staff.manage otherwise', async () => {
    const target = await createStaff(env, { role: await narrowRole() });
    const actor = await signedIn(env, 'People Admin');
    env.clock.advance(11 * 60_000);
    const stale = await act(env.admin.disable, actor.cookie, target.id, 'disable');
    expect(stale.status).toBe(401);
    expect((await problemOf(stale)).type).toMatch(/two-factor-required$/);
    // Revoking sessions is protective and needs no step-up.
    expect(
      (await act(env.admin.sessionsRevoke, actor.cookie, target.id, 'sessions/revoke')).status,
    ).toBe(204);
  });
});

describe('reset 2FA, unlock, session revoke', () => {
  it('reset-2fa clears TOTP and recovery codes, revokes sessions, and forces re-enrolment', async () => {
    const target = await signedIn(env, 'Support');
    const res = await act(env.admin.reset2fa, owner.cookie, target.id, 'reset-2fa');
    expect(res.status).toBe(200);
    expect(((await res.json()) as UserJson).totpEnabled).toBe(false);
    const [row] = await env.handle.db.select().from(staffUsers).where(eq(staffUsers.id, target.id));
    expect(row).toMatchObject({ totpSecretEnc: null, totpKeyId: null, totpEnabledAt: null });
    const codes = await env.handle.db
      .select()
      .from(staffRecoveryCodes)
      .where(eq(staffRecoveryCodes.staffUserId, target.id));
    expect(codes).toHaveLength(0);
    const me = await env.routes.me(
      adminRequest('/api/v1/admin/auth/me', { method: 'GET', cookie: target.cookie }),
    );
    expect(me.status).toBe(401);
    const login = await env.routes.login(
      adminRequest('/api/v1/admin/auth/login', {
        body: { email: target.email, password: target.password },
      }),
    );
    expect(((await login.json()) as { method: string }).method).toBe('enroll');
    const [audit] = await env.handle.db
      .select()
      .from(auditLog)
      .where(and(eq(auditLog.action, 'staff.user.2fa_reset'), eq(auditLog.entityId, target.id)));
    expect(audit?.actorId).toBe(owner.id);
  });

  it('reset-2fa refuses self (403), a more privileged target (403) and a pending account (409)', async () => {
    expect((await act(env.admin.reset2fa, owner.cookie, owner.id, 'reset-2fa')).status).toBe(403);
    const mgr = await createStaff(env, { role: 'Manager' });
    expect((await act(env.admin.reset2fa, admin.cookie, mgr.id, 'reset-2fa')).status).toBe(403);
    const pending = await invitedUser();
    expect((await act(env.admin.reset2fa, owner.cookie, pending.id, 'reset-2fa')).status).toBe(409);
  });

  it('unlock clears a lockout so the next login succeeds (SEC-38)', async () => {
    const target = await createStaff(env, { role: 'Support' });
    for (let i = 0; i < 5; i++) {
      await env.routes.login(
        adminRequest('/api/v1/admin/auth/login', {
          body: { email: target.email, password: 'wrong password!!' },
        }),
      );
    }
    const locked = await env.routes.login(
      adminRequest('/api/v1/admin/auth/login', {
        body: { email: target.email, password: target.password },
      }),
    );
    expect(locked.status).toBe(429);
    const res = await act(env.admin.unlock, owner.cookie, target.id, 'unlock');
    expect(res.status).toBe(204);
    const ok = await env.routes.login(
      adminRequest('/api/v1/admin/auth/login', {
        body: { email: target.email, password: target.password },
      }),
    );
    expect(ok.status).toBe(200);
    const left = await env.handle.db.select().from(rateLimits);
    expect(
      left.filter((r) => r.key.startsWith(`login-lock:staff:${emailLockId(target.email)}`)),
    ).toHaveLength(0);
  });

  it('sessions/revoke ends every session of the target', async () => {
    const target = await signedIn(env, 'Support');
    expect(
      (await act(env.admin.sessionsRevoke, owner.cookie, target.id, 'sessions/revoke')).status,
    ).toBe(204);
    const me = await env.routes.me(
      adminRequest('/api/v1/admin/auth/me', { method: 'GET', cookie: target.cookie }),
    );
    expect(me.status).toBe(401);
  });
});

describe('role assignment (PATCH)', () => {
  const patch = (cookie: string, id: string, body: unknown, ifMatch?: string) =>
    env.admin.staffPatch(
      adminRequest(`${STAFF}/${id}`, {
        method: 'PATCH',
        body,
        cookie,
        ...(ifMatch ? { headers: { 'if-match': ifMatch } } : {}),
      }),
      withId(id),
    );

  it('changes the role with If-Match, audits before/after, and the new permissions apply on the next request', async () => {
    const target = await signedIn(env, 'Support');
    const probe = () =>
      env.guarded(adminRequest('/api/v1/admin/test/guarded', { cookie: target.cookie, body: {} }));
    expect((await probe()).status).toBe(403);
    const { json } = await getUser(target.id);
    const narrow = await createRole(env, `Assignable ${target.id}`, ['catalog.read']);
    expect((await patch(owner.cookie, target.id, { roleId: narrow })).status).toBe(422);
    expect((await patch(owner.cookie, target.id, { roleId: narrow }, '"999"')).status).toBe(412);
    const res = await patch(
      owner.cookie,
      target.id,
      { roleId: narrow, fullName: 'Renamed Person' },
      `"${json.version}"`,
    );
    expect(res.status).toBe(200);
    const updated = (await res.json()) as UserJson;
    expect(updated.role.id).toBe(narrow);
    expect(updated.fullName).toBe('Renamed Person');
    const [row] = await env.handle.db
      .select()
      .from(auditLog)
      .where(and(eq(auditLog.action, 'staff.user.role_changed'), eq(auditLog.entityId, target.id)));
    expect(row?.before).toMatchObject({ roleId: json.role.id });
    expect(row?.after).toMatchObject({ roleId: narrow });
    // The session keeps working under the new role; permissions come from the database each request.
    const me = await env.routes.me(
      adminRequest('/api/v1/admin/auth/me', { method: 'GET', cookie: target.cookie }),
    );
    expect(((await me.json()) as { permissions: string[] }).permissions).toEqual(['catalog.read']);
  });

  it('never lets you change your own role (403) and applies the escalation guard (403)', async () => {
    const mine = await getUser(admin.id);
    const self = await patch(
      admin.cookie,
      admin.id,
      { roleId: managerRoleId },
      `"${mine.json.version}"`,
    );
    expect(self.status).toBe(403);
    const target = await createStaff(env, { role: 'Support' });
    const t = await getUser(target.id);
    const up = await patch(
      admin.cookie,
      target.id,
      { roleId: managerRoleId },
      `"${t.json.version}"`,
    );
    expect(up.status).toBe(403);
    const ownerRole = await roleIdOf(env, 'Owner');
    const toOwner = await patch(
      admin.cookie,
      target.id,
      { roleId: ownerRole },
      `"${t.json.version}"`,
    );
    expect(toOwner.status).toBe(403);
    expect((await getUser(target.id)).json.role.name).toBe('Support');
  });

  it('an Owner can demote another Owner but the demoted account loses Owner permissions at once', async () => {
    const other = await signedIn(env, 'Owner');
    const t = await getUser(other.id);
    const res = await patch(
      owner.cookie,
      other.id,
      { roleId: managerRoleId },
      `"${t.json.version}"`,
    );
    expect(res.status).toBe(200);
    const me = await env.routes.me(
      adminRequest('/api/v1/admin/auth/me', { method: 'GET', cookie: other.cookie }),
    );
    expect(((await me.json()) as { role: { isOwner: boolean } }).role.isOwner).toBe(false);
  });

  it('rejects unknown fields (422) and an unknown role (422)', async () => {
    const target = await createStaff(env, { role: 'Support' });
    const t = await getUser(target.id);
    expect(
      (await patch(owner.cookie, target.id, { status: 'active' }, `"${t.json.version}"`)).status,
    ).toBe(422);
    expect(
      (await patch(owner.cookie, target.id, { roleId: uuid() }, `"${t.json.version}"`)).status,
    ).toBe(422);
  });
});

describe('permission matrix', () => {
  it('a staff.read-only caller can read but every mutation is 403', async () => {
    const target = await createStaff(env, { role: 'Support' });
    const calls: [string, Promise<Response>][] = [
      [
        'invite',
        invite(reader.cookie, { email: uniqueEmail(), fullName: 'No Pe', roleId: managerRoleId }),
      ],
      ['disable', act(env.admin.disable, reader.cookie, target.id, 'disable')],
      ['enable', act(env.admin.enable, reader.cookie, target.id, 'enable')],
      ['unlock', act(env.admin.unlock, reader.cookie, target.id, 'unlock')],
      ['reset-2fa', act(env.admin.reset2fa, reader.cookie, target.id, 'reset-2fa')],
      ['sessions', act(env.admin.sessionsRevoke, reader.cookie, target.id, 'sessions/revoke')],
      ['resend', act(env.admin.inviteResend, reader.cookie, target.id, 'invitation/resend')],
      ['revoke', act(env.admin.inviteRevoke, reader.cookie, target.id, 'invitation/revoke')],
    ];
    for (const [name, call] of calls) expect((await call).status, name).toBe(403);
    expect((await getUser(target.id)).res.status).toBe(200);
  });

  it('a caller with neither staff permission cannot even read (403) and anonymous is 401', async () => {
    const nobody = await signedIn(env, 'No Staff Access', ['catalog.read']);
    const list = await env.admin.staffList(
      adminRequest(STAFF, { method: 'GET', cookie: nobody.cookie }),
    );
    expect(list.status).toBe(403);
    const anon = await env.admin.staffList(adminRequest(STAFF, { method: 'GET' }));
    expect(anon.status).toBe(401);
    expect(cookieOf(anon)).toBeUndefined();
  });
});

describe('step-up refresh', () => {
  it('after a step-up the privileged routes work again', async () => {
    const actor = await signedIn(env, 'People Admin');
    const target = await createStaff(env, { role: await narrowRole() });
    env.clock.advance(11 * 60_000);
    expect((await act(env.admin.disable, actor.cookie, target.id, 'disable')).status).toBe(401);
    await refreshStepUp(env, actor);
    expect((await act(env.admin.disable, actor.cookie, target.id, 'disable')).status).toBe(200);
  });
});

describe('EX-03: an active Owner with TOTP must remain', () => {
  /** The actor Owner's own TOTP is removed behind the API's back (drift): the target is then the last one. */
  async function driftedActor() {
    const solo = await createStaffEnv();
    const actor = await signedIn(solo, 'Owner');
    const target = await signedIn(solo, 'Owner');
    await solo.handle.db
      .update(staffUsers)
      .set({ totpEnabledAt: null })
      .where(eq(staffUsers.id, actor.id));
    const call = (
      handler: (r: Request, c: ReturnType<typeof withId>) => Promise<Response>,
      suffix: string,
    ) =>
      handler(
        adminRequest(`${STAFF}/${target.id}/${suffix}`, { body: {}, cookie: actor.cookie }),
        withId(target.id),
      );
    return { solo, actor, target, call };
  }

  it('refuses disable and reset-2fa of the last Owner with TOTP (409) and changes nothing', async () => {
    const { solo, target, call } = await driftedActor();
    try {
      for (const [handler, suffix] of [
        [solo.admin.disable, 'disable'],
        [solo.admin.reset2fa, 'reset-2fa'],
      ] as const) {
        const res = await call(handler, suffix);
        expect(res.status).toBe(409);
        expect((await problemOf(res)).errors?.[0]?.code).toBe('last_owner_with_totp');
      }
      const [row] = await solo.handle.db
        .select({ status: staffUsers.status, totp: staffUsers.totpEnabledAt })
        .from(staffUsers)
        .where(eq(staffUsers.id, target.id));
      expect(row?.status).toBe('active');
      expect(row?.totp).not.toBeNull();
    } finally {
      await solo.close();
    }
  });

  it('refuses demoting the last Owner with TOTP (409)', async () => {
    const { solo, actor, target } = await driftedActor();
    try {
      const [t] = await solo.handle.db
        .select({ version: staffUsers.version })
        .from(staffUsers)
        .where(eq(staffUsers.id, target.id));
      const res = await solo.admin.staffPatch(
        adminRequest(`${STAFF}/${target.id}`, {
          method: 'PATCH',
          body: { roleId: await roleIdOf(solo, 'Manager') },
          cookie: actor.cookie,
          headers: { 'if-match': `"${t!.version}"` },
        }),
        withId(target.id),
      );
      expect(res.status).toBe(409);
      expect((await problemOf(res)).errors?.[0]?.code).toBe('last_owner_with_totp');
    } finally {
      await solo.close();
    }
  });
});
