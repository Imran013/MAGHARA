import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { auditLog, customers } from '@/db/schema';
import {
  adminRequest,
  createStaffEnv,
  problemOf,
  signedIn,
  type StaffEnv,
} from '../../helpers/staff';

let env: StaffEnv;
let auditor: Awaited<ReturnType<typeof signedIn>>;
let reader: Awaited<ReturnType<typeof signedIn>>;

const A1 = '018f0000-0000-7000-8000-0000000000a1';
const A2 = '018f0000-0000-7000-8000-0000000000a2';
const E1 = '018f0000-0000-7000-8000-0000000000e1';

beforeAll(async () => {
  env = await createStaffEnv();
  auditor = await signedIn(env, 'Auditor', ['audit.read']);
  reader = await signedIn(env, 'Staff reader', ['staff.read']);
  const day = (n: number) => `2026-11-${String(n).padStart(2, '0')} 10:00:00+00`;
  // 10 rows, one per day; even days by A1 (entity E1), odd days by A2.
  for (let n = 1; n <= 10; n++) {
    await env.handle.db.insert(auditLog).values({
      at: sql`${day(n)}::timestamptz`,
      actorType: 'staff',
      actorId: n % 2 === 0 ? A1 : A2,
      permission: 'staff.manage',
      action: n % 2 === 0 ? 'staff.role.updated' : 'staff.user.disabled',
      entityType: n % 2 === 0 ? 'staff_role' : 'staff_user',
      entityId: n % 2 === 0 ? E1 : null,
      // Written without the redactor on purpose: the viewer must still hide these keys.
      before: { name: `n${n}`, passwordHash: 'leak-me', nested: { totpSecret: 'leak-me-too' } },
      after: { token: 'leak', status: 'ok' },
      metadata: { uaHash: 'abc', via: 'test' },
      requestId: `req-${n}`,
    });
  }
  // Five rows inside one millisecond: only the microseconds differ.
  for (let us = 1; us <= 5; us++) {
    await env.handle.db.insert(auditLog).values({
      at: sql`${`2026-12-01 10:00:00.1230${us}0+00`}::timestamptz`,
      actorType: 'system',
      action: 'test.micro',
    });
  }
});
afterAll(async () => {
  await env.close();
});

interface Entry {
  id: string;
  at: string;
  actorId: string | null;
  action: string;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  metadata: Record<string, unknown> | null;
}
interface PageJson {
  items: Entry[];
  nextCursor: string | null;
}
const list = (cookie: string, qs = '') =>
  env.admin.audit(adminRequest(`/api/v1/admin/audit-log${qs}`, { method: 'GET', cookie }));
const page = async (cookie: string, qs = ''): Promise<PageJson> =>
  (await list(cookie, qs)).json() as Promise<PageJson>;

describe('audit viewer access', () => {
  it('needs audit.read: 401 anonymous, 403 for staff.read only, 200 for the auditor', async () => {
    expect((await list('')).status).toBe(401);
    expect((await list(reader.cookie)).status).toBe(403);
    expect((await list(auditor.cookie)).status).toBe(200);
  });
});

describe('audit viewer output', () => {
  it('lists newest first and redacts secret-looking keys even in rows written without the redactor', async () => {
    const body = await page(auditor.cookie, '?action=staff.user.disabled&limit=200');
    const days = body.items.map((i) => i.at.slice(0, 10));
    expect(days).toEqual([...days].sort().reverse());
    const text = JSON.stringify(body);
    expect(text).not.toMatch(/leak|passwordHash|totpSecret|"token"|uaHash/);
    expect(body.items[0]?.before).toEqual({ name: 'n9', nested: {} });
    expect(body.items[0]?.after).toEqual({ status: 'ok' });
    expect(body.items[0]?.metadata).toEqual({ via: 'test' });
  });

  it('filters by actor, action, entity type, entity id and a half-open date range', async () => {
    const byActor = await page(auditor.cookie, `?actorId=${A1}&limit=200`);
    expect(byActor.items).toHaveLength(5);
    expect(byActor.items.every((i) => i.actorId === A1)).toBe(true);
    const byAction = await page(auditor.cookie, '?action=staff.role.updated&limit=200');
    expect(byAction.items).toHaveLength(5);
    const byType = await page(auditor.cookie, `?entityType=staff_user&actorId=${A2}&limit=200`);
    expect(byType.items).toHaveLength(5);
    const byEntity = await page(auditor.cookie, `?entityId=${E1}&limit=200`);
    expect(byEntity.items).toHaveLength(5);
    const range = await page(
      auditor.cookie,
      `?from=${encodeURIComponent('2026-11-03T10:00:00Z')}&to=${encodeURIComponent('2026-11-06T10:00:00Z')}&limit=200`,
    );
    expect(range.items.map((i) => i.before?.['name'])).toEqual(['n5', 'n4', 'n3']);
    const combined = await page(
      auditor.cookie,
      `?actorId=${A1}&action=staff.role.updated&limit=200`,
    );
    expect(combined.items).toHaveLength(5);
    const none = await page(auditor.cookie, `?actorId=${A1}&action=staff.user.disabled`);
    expect(none.items).toHaveLength(0);
    expect(none.nextCursor).toBeNull();
  });
});

describe('audit viewer actor search', () => {
  it('matches the actor name or email case-insensitively and treats wildcards literally', async () => {
    const mine = await page(auditor.cookie, `?actorId=${reader.id}&limit=200`);
    expect(mine.items.length).toBeGreaterThan(0);
    const byEmail = await page(
      auditor.cookie,
      `?actorQ=${encodeURIComponent(reader.email.toUpperCase())}&limit=200`,
    );
    expect(byEmail.items.length).toBe(mine.items.length);
    expect(byEmail.items.every((i) => i.actorId === reader.id)).toBe(true);
    expect((await page(auditor.cookie, '?actorQ=%25')).items).toHaveLength(0);
    expect((await page(auditor.cookie, '?actorQ=_')).items).toHaveLength(0);
    expect((await list(auditor.cookie, '?actorQ=')).status).toBe(422);
    expect((await list(auditor.cookie, `?actorQ=${'a'.repeat(101)}`)).status).toBe(422);
  });

  it('resolves customer actors only for a principal with customers.read', async () => {
    const [cust] = await env.handle.db
      .insert(customers)
      .values({
        email: 'audit-cust@example.test',
        fullName: 'Audit Customer',
        passwordHash: 'not-a-real-hash',
        termsAcceptedAt: env.clock.now,
      })
      .returning({ id: customers.id });
    await env.handle.db.insert(auditLog).values({
      actorType: 'customer',
      actorId: cust!.id,
      action: 'auth.customer.login',
      entityType: 'customer',
      entityId: cust!.id,
    });
    const both = await signedIn(env, 'Audit and customers', ['audit.read', 'customers.read']);
    const q = `?actorQ=${encodeURIComponent('AUDIT-CUST@EXAMPLE')}&limit=200`;
    expect((await page(auditor.cookie, q)).items).toHaveLength(0);
    const withRead = await page(both.cookie, q);
    expect(withRead.items.length).toBeGreaterThan(0);
    expect(withRead.items.every((i) => i.actorId === cust!.id)).toBe(true);
  });

  it('a cursor issued under one actorQ is rejected under another', async () => {
    const q = encodeURIComponent(reader.email);
    const first = await page(auditor.cookie, `?actorQ=${q}&limit=1`);
    if (first.nextCursor === null) return;
    const res = await list(
      auditor.cookie,
      `?actorQ=${encodeURIComponent(auditor.email)}&limit=1&cursor=${encodeURIComponent(first.nextCursor)}`,
    );
    expect(res.status).toBe(422);
  });
});

describe('audit viewer pagination', () => {
  it('pages without gaps or duplicates, including rows that differ only in microseconds', async () => {
    const seen: string[] = [];
    let cursor: string | null = null;
    let pages = 0;
    do {
      const qs: string = `?limit=3${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`;
      const body: PageJson = await page(auditor.cookie, qs);
      seen.push(...body.items.map((i) => i.id));
      cursor = body.nextCursor;
      pages++;
    } while (cursor && pages < 50);
    const all = await page(auditor.cookie, '?limit=200');
    expect(seen).toEqual(all.items.map((i) => i.id));
    expect(new Set(seen).size).toBe(seen.length);
    expect(seen.length).toBeGreaterThanOrEqual(15);
    const micro = all.items.filter((i) => i.action === 'test.micro');
    expect(micro).toHaveLength(5);
  });

  it('rejects a forged cursor, a cursor reused with other filters, and bad parameters (422)', async () => {
    const first = await page(auditor.cookie, '?limit=2');
    const cursor = first.nextCursor!;
    expect(
      (await list(auditor.cookie, `?limit=2&cursor=${encodeURIComponent(cursor + 'x')}`)).status,
    ).toBe(422);
    expect((await list(auditor.cookie, `?limit=2&cursor=garbage`)).status).toBe(422);
    const other = await list(
      auditor.cookie,
      `?limit=2&action=staff.role.updated&cursor=${encodeURIComponent(cursor)}`,
    );
    expect(other.status).toBe(422);
    expect((await problemOf(other)).errors?.[0]?.pointer).toBe('/query/cursor');
    for (const qs of [
      '?limit=201',
      '?limit=0',
      '?actorId=nope',
      '?from=yesterday',
      '?unknown=1',
      '?action=A%20B',
    ]) {
      expect((await list(auditor.cookie, qs)).status, qs).toBe(422);
    }
    const reversed = `?from=${encodeURIComponent('2026-11-06T00:00:00Z')}&to=${encodeURIComponent('2026-11-03T00:00:00Z')}`;
    expect((await list(auditor.cookie, reversed)).status).toBe(422);
  });
});
