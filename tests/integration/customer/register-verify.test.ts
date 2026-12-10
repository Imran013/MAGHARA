import { eq } from 'drizzle-orm';
import * as argon2 from '@node-rs/argon2';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { auditLog, authTokens, consentRecord, customers } from '@/db/schema';
import { PRIVACY_NOTICE_VERSION, TERMS_VERSION } from '@/server/customer/constants';
import { sha256 } from '@/server/shared';
import {
  CUSTOMER_PASSWORD,
  createCustomerEnv,
  customerEmail,
  customerRequest,
  mailToken,
  registerBodyFor,
  signedInCustomer,
  type CustomerEnv,
} from '../../helpers/customer';
import { problemOf } from '../../helpers/staff';

vi.mock('@node-rs/argon2', async (importOriginal) => {
  const actual = await importOriginal<typeof argon2>();
  return { ...actual, hash: vi.fn(actual.hash) };
});

let env: CustomerEnv;
beforeAll(async () => {
  env = await createCustomerEnv();
});
afterAll(async () => {
  await env.close();
});

const REGISTER = '/api/v1/auth/register';
const register = (body: unknown, ip?: string) =>
  env.routes.register(customerRequest(REGISTER, { body, ...(ip ? { ip } : {}) }));
const verify = (token: string) =>
  env.routes.verifyEmail(customerRequest('/api/v1/auth/verify-email', { body: { token } }));
const sentTo = (email: string) => env.mail.sent.filter((m) => m.to === email);
const settle = () => new Promise((resolve) => setTimeout(resolve, 40));

const rowOf = async (email: string) => {
  const [row] = await env.handle.db.select().from(customers).where(eq(customers.email, email));
  return row;
};

describe('registration', () => {
  it('accepts locale en and stores it as preferred_locale (FK to seeded locales row)', async () => {
    const email = customerEmail();
    const res = await register(registerBodyFor(email, { locale: 'en' }));
    expect(res.status).toBe(202);
    expect((await rowOf(email))?.preferredLocale).toBe('en');
  });

  it('creates an unverified account with terms recorded and marketing consent off by default', async () => {
    const email = customerEmail();
    const res = await register(registerBodyFor(email, { phone: '+994 50 123 45 67' }));
    expect(res.status).toBe(202);
    expect(res.headers.get('set-cookie')).toBeNull();
    expect(res.headers.get('cache-control')).toBe('private, no-store');
    const row = await rowOf(email);
    expect(row?.emailVerifiedAt).toBeNull();
    expect(row?.status).toBe('active');
    expect(row?.marketingConsent).toBe(false);
    expect(row?.marketingConsentAt).toBeNull();
    expect(row?.termsAcceptedAt).toEqual(env.clock.now);
    expect(row?.phone).toBe('+994501234567');
    expect(row?.passwordHash).toMatch(/^\$argon2id\$/);
    expect(row?.passwordHash).not.toContain(CUSTOMER_PASSWORD);
    await mailToken(env, email);
  });

  it.each([true, false])(
    'writes one marketing_email consent row (granted=%s) with the server notice version and DB-set time',
    async (choice) => {
      const email = customerEmail();
      expect((await register(registerBodyFor(email, { marketingConsent: choice }))).status).toBe(
        202,
      );
      const row = await rowOf(email);
      expect(row?.termsVersion).toBe(TERMS_VERSION);
      const rows = await env.handle.db
        .select()
        .from(consentRecord)
        .where(eq(consentRecord.customerId, row!.id));
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        purpose: 'marketing_email',
        granted: choice,
        noticeVersion: PRIVACY_NOTICE_VERSION,
        source: 'registration',
        visitorId: null,
      });
      // recorded_at comes from the DB trigger (real now()), not from the controllable request clock.
      expect(rows[0]?.recordedAt.getTime()).not.toBe(env.clock.now.getTime());
    },
  );

  it('stores an explicit marketing opt-in with its timestamp and audits it without PII', async () => {
    const email = customerEmail();
    expect((await register(registerBodyFor(email, { marketingConsent: true }))).status).toBe(202);
    const row = await rowOf(email);
    expect(row?.marketingConsent).toBe(true);
    expect(row?.marketingConsentAt).toEqual(env.clock.now);
    const audits = await env.handle.db
      .select()
      .from(auditLog)
      .where(eq(auditLog.action, 'auth.customer.registered'));
    const mine = audits.find((a) => a.entityId === row?.id);
    expect(mine?.metadata).toMatchObject({ termsAccepted: true, marketingConsent: true });
    expect(JSON.stringify(mine)).not.toContain(email);
    expect(JSON.stringify(mine)).not.toContain('Aysel');
  });

  it.each([
    ['terms not accepted', { termsAccepted: false }, '/body/termsAccepted'],
    ['terms missing', { termsAccepted: undefined }, '/body/termsAccepted'],
    ['unknown field', { role: 'admin' }, '/body'],
    ['bad email', { email: 'nope' }, '/body/email'],
    ['bad phone', { phone: '12345' }, '/body/phone'],
    ['empty name', { fullName: '   ' }, '/body/fullName'],
    ['bidi in name', { fullName: 'Ali‮evil' }, '/body/fullName'],
    ['short password', { password: 'short-pw' }, '/body/password'],
    ['long password', { password: 'a'.repeat(129) }, '/body/password'],
  ])('rejects %s with 422', async (_name, patch, pointer) => {
    const before = await env.handle.db.select({ id: customers.id }).from(customers);
    const res = await register({ ...registerBodyFor(customerEmail()), ...patch });
    expect(res.status).toBe(422);
    const problem = await problemOf(res);
    expect(problem.errors?.some((e) => e.pointer.startsWith(pointer))).toBe(true);
    expect(await env.handle.db.select({ id: customers.id }).from(customers)).toHaveLength(
      before.length,
    );
  });

  it('rejects common passwords and context words without creating an account', async () => {
    const email = customerEmail('maria');
    for (const [password, code] of [
      ['password123', 'too_common'],
      ['my-maghara-pass-1', 'context_word'],
      [`${email.split('@')[0]}-xyz-99`, 'context_word'],
    ] as const) {
      const res = await register(registerBodyFor(email, { password }));
      expect(res.status).toBe(422);
      expect((await problemOf(res)).errors?.[0]?.code).toBe(code);
    }
    expect(await rowOf(email)).toBeUndefined();
  });

  it('gives a duplicate address the same 202 and mails the owner instead (SEC-25)', async () => {
    const email = customerEmail();
    const first = await register(registerBodyFor(email));
    const second = await register(registerBodyFor(email, { fullName: 'Someone Else' }));
    const unknown = await register(registerBodyFor(customerEmail()));
    expect(second.status).toBe(202);
    expect(await second.text()).toBe(await first.text());
    expect(await unknown.text()).toBe('{"state":"verification-sent"}');
    expect([...second.headers.keys()].sort()).toEqual([...first.headers.keys()].sort());
    await settle();
    const mails = sentTo(email);
    expect(mails).toHaveLength(2);
    expect(mails[1]?.text).toContain('/hesab/daxil-ol');
    expect(mails[1]?.text).not.toMatch(/#t=/);
    expect((await rowOf(email))?.fullName).toBe('Aysel Mammadova'); // untouched
  });

  it('treats a case/whitespace variant of an existing address as a duplicate', async () => {
    const email = customerEmail();
    await register(registerBodyFor(email));
    const res = await register(registerBodyFor(`  ${email.toUpperCase()} `));
    expect(res.status).toBe(202);
    expect(
      await env.handle.db.select().from(customers).where(eq(customers.email, email)),
    ).toHaveLength(1);
  });

  it('hashes exactly once for a new and for an existing address (202 each)', async () => {
    const taken = customerEmail();
    await register(registerBodyFor(taken));
    const spy = vi.mocked(argon2.hash);
    const hashesFor = async (email: string) => {
      spy.mockClear();
      expect((await register(registerBodyFor(email))).status).toBe(202);
      return spy.mock.calls.length;
    };
    expect(await hashesFor(customerEmail())).toBe(1);
    expect(await hashesFor(taken)).toBe(1);
  });

  it('verification of a disabled account returns invalid (400) and does not verify it', async () => {
    const email = customerEmail();
    await register(registerBodyFor(email));
    await settle();
    const token = await mailToken(env, email);
    await env.handle.db
      .update(customers)
      .set({ status: 'disabled' })
      .where(eq(customers.email, email));
    const res = await verify(token);
    expect(res.status).toBeGreaterThanOrEqual(400);
    expect((await rowOf(email))?.emailVerifiedAt).toBeNull();
  });

  it('greets neutrally: the verification mail never contains the submitted name', async () => {
    const email = customerEmail();
    await register(registerBodyFor(email, { fullName: 'Click http://evil.example now' }));
    await settle();
    const text = sentTo(email)[0]?.text ?? '';
    expect(text).not.toContain('evil.example');
    expect(text).toMatch(/^(Salam|Hello),\n/);
  });

  it('limits registration to 5/hour per IP', async () => {
    const ip = '203.0.113.50';
    for (let i = 0; i < 5; i++)
      expect((await register(registerBodyFor(customerEmail()), ip)).status).toBe(202);
    const res = await register(registerBodyFor(customerEmail()), ip);
    expect(res.status).toBe(429);
    expect(res.headers.get('retry-after')).not.toBeNull();
  });

  it('limits registration to 5/hour per email, counting existing addresses too', async () => {
    const email = customerEmail();
    for (let i = 0; i < 5; i++) expect((await register(registerBodyFor(email))).status).toBe(202);
    expect((await register(registerBodyFor(email))).status).toBe(429);
  });

  it('rejects the registration request from another origin (CSRF)', async () => {
    const res = await env.routes.register(
      customerRequest(REGISTER, {
        body: registerBodyFor(customerEmail()),
        headers: { origin: 'https://evil.example', 'sec-fetch-site': 'cross-site' },
      }),
    );
    expect(res.status).toBe(403);
  });
});

describe('email verification', () => {
  it('stores only the token hash with a 24 h expiry and verifies once', async () => {
    const email = customerEmail();
    await register(registerBodyFor(email));
    const token = await mailToken(env, email);
    const row = await rowOf(email);
    const [stored] = await env.handle.db
      .select()
      .from(authTokens)
      .where(eq(authTokens.customerId, row!.id));
    expect(stored?.purpose).toBe('email_verify');
    expect(Buffer.from(stored!.tokenHash).equals(sha256(token))).toBe(true);
    expect(stored!.expiresAt.getTime() - stored!.createdAt.getTime()).toBe(24 * 3600_000);

    const ok = await verify(token);
    expect(ok.status).toBe(200);
    expect(ok.headers.get('set-cookie')).toBeNull();
    expect((await rowOf(email))?.emailVerifiedAt).toEqual(env.clock.now);
    expect(await ok.json()).toEqual({ state: 'email-verified', alreadyVerified: false });
    // The used link of an account that is verified now answers neutrally instead of failing.
    const replay = await verify(token);
    expect(replay.status).toBe(200);
    expect(await replay.json()).toEqual({ state: 'email-verified', alreadyVerified: true });
  });

  it('an expired link of an already verified account is neutral; of an unverified one it fails', async () => {
    const email = customerEmail();
    await register(registerBodyFor(email));
    const token = await mailToken(env, email);
    env.clock.advance(25 * 3600_000);
    expect((await verify(token)).status).toBe(422);
    await env.handle.db
      .update(customers)
      .set({ emailVerifiedAt: env.clock.now })
      .where(eq(customers.email, email));
    const res = await verify(token);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ state: 'email-verified', alreadyVerified: true });
  });

  it('mails the verification link under the stored locale prefix (en under /en, az unprefixed)', async () => {
    const enEmail = customerEmail();
    await register({ ...registerBodyFor(enEmail), locale: 'en' });
    await settle();
    expect(sentTo(enEmail).at(-1)?.text).toContain('/en/hesab/tesdiq#t=');
    const azEmail = customerEmail();
    await register(registerBodyFor(azEmail));
    await settle();
    const azText = sentTo(azEmail).at(-1)?.text ?? '';
    expect(azText).toContain('/hesab/tesdiq#t=');
    expect(azText).not.toContain('/en/');
  });

  it('rejects an expired token', async () => {
    const email = customerEmail();
    await register(registerBodyFor(email));
    const token = await mailToken(env, email);
    env.clock.advance(24 * 3600_000 + 1000);
    expect((await verify(token)).status).toBe(422);
    expect((await rowOf(email))?.emailVerifiedAt).toBeNull();
  });

  it('rejects unknown tokens and tokens of another purpose', async () => {
    expect((await verify('A'.repeat(52))).status).toBe(422);
    const email = customerEmail();
    await register(registerBodyFor(email));
    const row = await rowOf(email);
    await env.handle.db.insert(authTokens).values({
      purpose: 'password_reset',
      tokenHash: sha256('WRONGPURPOSETOKENWRONGPURPOSETOKENWRONGPURPOSE'),
      customerId: row!.id,
      createdAt: env.clock.now,
      expiresAt: new Date(env.clock.now.getTime() + 3600_000),
    });
    expect((await verify('WRONGPURPOSETOKENWRONGPURPOSETOKENWRONGPURPOSE')).status).toBe(422);
    expect((await rowOf(email))?.emailVerifiedAt).toBeNull();
  });

  it('lets only one of two concurrent requests consume the token', async () => {
    const email = customerEmail();
    await register(registerBodyFor(email));
    const token = await mailToken(env, email);
    const results = await Promise.all([verify(token), verify(token)]);
    // Exactly one request consumes the token; the loser sees the neutral already-verified state.
    expect(results.map((r) => r.status)).toEqual([200, 200]);
    const flags = (await Promise.all(results.map((r) => r.json()))).map(
      (b) => (b as { alreadyVerified: boolean }).alreadyVerified,
    );
    expect(flags.sort()).toEqual([false, true]);
  });

  it('resend: needs a session, voids the old token, mails a new one, 1/min per account', async () => {
    const { email, cookie } = await signedInCustomer(env);
    const old = await mailToken(env, email);
    const unauth = await env.routes.resend(
      customerRequest('/api/v1/auth/verify-email/resend', { body: {} }),
    );
    expect(unauth.status).toBe(401);

    env.clock.advance(61_000);
    const res = await env.routes.resend(
      customerRequest('/api/v1/auth/verify-email/resend', { body: {}, cookie }),
    );
    expect(res.status).toBe(202);
    const fresh = await mailToken(env, email);
    expect(fresh).not.toBe(old);
    expect((await verify(old)).status).toBe(422);

    const again = await env.routes.resend(
      customerRequest('/api/v1/auth/verify-email/resend', { body: {}, cookie }),
    );
    expect(again.status).toBe(429);
    expect((await verify(fresh)).status).toBe(200);
  });

  it('resend for an already verified account answers 202 and sends nothing', async () => {
    const { email, cookie } = await signedInCustomer(env, { verify: true });
    const before = sentTo(email).length;
    env.clock.advance(61_000);
    const res = await env.routes.resend(
      customerRequest('/api/v1/auth/verify-email/resend', { body: {}, cookie }),
    );
    expect(res.status).toBe(202);
    await settle();
    expect(sentTo(email)).toHaveLength(before);
  });

  it('resend is limited to 5/hour per email', async () => {
    const { cookie } = await signedInCustomer(env);
    const statuses: number[] = [];
    for (let i = 0; i < 6; i++) {
      env.clock.advance(61_000); // clears the 1/min account limit, stays inside the hour window
      const res = await env.routes.resend(
        customerRequest('/api/v1/auth/verify-email/resend', { body: {}, cookie }),
      );
      statuses.push(res.status);
    }
    expect(statuses).toEqual([202, 202, 202, 202, 202, 429]);
  });
});
