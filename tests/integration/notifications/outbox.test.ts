import { mkdtemp, readdir, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import pino from 'pino';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { emailOutbox, orders } from '@/db/schema';
import { createFileMailer, type Mailer } from '@/server/mail';
import {
  BACKOFF_MS,
  ORDER_MAIL_TEMPLATES,
  renderOrderMail,
  sendDueEmails,
} from '@/server/notifications';
import { recordStatusEvent } from '@/server/orders';
import { makeItem } from '../cart/helpers';
import {
  cartWith,
  clearRateLimits,
  createCheckoutEnv,
  orderBody,
  orderByNumber,
  placeOrder,
  type CheckoutEnv,
} from '../checkout/helpers';

const ORIGIN = 'https://magara.example';
const EMAIL = 'buyer@example.invalid';
let env: CheckoutEnv;
let item: Awaited<ReturnType<typeof makeItem>>;
const db = () => env.c.env.handle.db;
const T0 = new Date('2026-12-17T10:00:00Z');
const at = (ms: number) => new Date(T0.getTime() + ms);

const place = async () => {
  await clearRateLimits(env);
  const res = await placeOrder(
    env,
    orderBody(env, item.priceMinor + 700),
    await cartWith(env, item.variantId),
  );
  expect(res.status).toBe(201);
  return orderByNumber(env, ((await res.json()) as { orderNumber: string }).orderNumber);
};
const rows = (orderId: string) =>
  db().select().from(emailOutbox).where(eq(emailOutbox.orderId, orderId));
const event = (
  orderId: string,
  kind: 'order' | 'payment' | 'delivery',
  from: string | null,
  to: string,
) =>
  db().transaction((tx) =>
    recordStatusEvent(tx, { orderId, kind, from, to, actor: { type: 'system' }, at: T0 }),
  );
const capture = () => {
  const lines: string[] = [];
  const logger = pino({ level: 'debug' }, { write: (l: string) => void lines.push(l) });
  return { logger, lines };
};

beforeAll(async () => {
  env = await createCheckoutEnv();
  item = await makeItem(env, 500);
}, 60_000);
afterAll(async () => {
  await env.close();
});
beforeEach(async () => {
  await db().delete(emailOutbox);
});

describe('templates', () => {
  const base = { to: EMAIL, orderNumber: 'MG-1', appOrigin: `${ORIGIN}/`, hasAccount: true };
  it('renders every template in az and en with the locale link', () => {
    for (const template of ORDER_MAIL_TEMPLATES) {
      const az = renderOrderMail({ ...base, template, locale: 'az' });
      const en = renderOrderMail({ ...base, template, locale: 'en' });
      expect(az.subject).toContain('MG-1');
      expect(az.text).toContain(`${ORIGIN}/hesab/sifarisler/MG-1`);
      expect(en.text).toContain(`${ORIGIN}/en/hesab/sifarisler/MG-1`);
      expect(en.subject).not.toBe(az.subject);
    }
  });
  it('falls back to az and links guests to the lookup page', () => {
    const m = renderOrderMail({
      ...base,
      template: 'order_shipped',
      locale: 'de',
      hasAccount: false,
    });
    expect(m.text).toContain('Salam,');
    expect(m.text).toContain(`${ORIGIN}/sifaris-axtar`);
  });
});

describe('enqueue', () => {
  it('queues order_received at placement, once', async () => {
    const o = await place();
    const r = await rows(o.id);
    expect(r.map((x) => x.template)).toEqual(['order_received']);
    expect(r[0]).toMatchObject({ toEmail: EMAIL, status: 'pending', locale: o.locale });
    await event(o.id, 'order', null, 'pending_payment');
    expect(await rows(o.id)).toHaveLength(1);
  });
  it.each([
    ['payment', 'initiated', 'paid', 'payment_confirmed'],
    ['payment', 'pending', 'failed', 'payment_failed'],
    ['delivery', 'preparing', 'out_for_delivery', 'order_shipped'],
    ['delivery', 'out_for_delivery', 'delivered', 'order_delivered'],
    ['order', 'pending_payment', 'cancelled', 'order_cancelled'],
    ['order', 'pending_payment', 'expired', 'order_cancelled'],
    ['payment', 'paid', 'refunded', 'order_refunded'],
  ] as const)('%s %s -> %s queues %s', async (kind, from, to, template) => {
    const o = await place();
    await db().delete(emailOutbox);
    await event(o.id, kind, from, to);
    await event(o.id, kind, from, to);
    expect((await rows(o.id)).map((x) => x.template)).toEqual([template]);
  });
  it('queues nothing for unmapped moves', async () => {
    const o = await place();
    await db().delete(emailOutbox);
    await event(o.id, 'payment', 'initiated', 'pending');
    await event(o.id, 'order', 'pending_payment', 'confirmed');
    expect(await rows(o.id)).toEqual([]);
  });
  it('queues nothing for an anonymised order without a contact email', async () => {
    const o = await place();
    await db().delete(emailOutbox);
    await db()
      .update(orders)
      .set({ anonymisedAt: T0, contactEmail: null })
      .where(eq(orders.id, o.id));
    await event(o.id, 'payment', 'initiated', 'paid');
    expect(await rows(o.id)).toEqual([]);
  });
  it('rolls the email back with the event', async () => {
    const o = await place();
    await db().delete(emailOutbox);
    await db()
      .transaction(async (tx) => {
        await recordStatusEvent(tx, {
          orderId: o.id,
          kind: 'payment',
          from: null,
          to: 'paid',
          actor: { type: 'system' },
          at: T0,
        });
        throw new Error('abort');
      })
      .catch(() => undefined);
    expect(await rows(o.id)).toEqual([]);
  });
});

describe('send job', () => {
  it('writes the message through the file adapter and marks sent', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'outbox-'));
    const o = await place();
    const { logger } = capture();
    expect(
      await sendDueEmails(
        db(),
        createFileMailer(dir, 'no-reply@magara.example'),
        ORIGIN,
        at(0),
        logger,
      ),
    ).toBe(1);
    const [r] = await rows(o.id);
    expect(r).toMatchObject({ status: 'sent', attempts: 1, lastErrorCode: null });
    const [file] = await readdir(dir);
    const body = await readFile(join(dir, file!), 'utf8');
    expect(body).toContain(`To: ${EMAIL}`);
    expect(body).toContain(o.number);
    expect(
      await sendDueEmails(db(), createFileMailer(dir, 'x@y.z'), ORIGIN, at(1000), logger),
    ).toBe(0);
  });

  it('retries with backoff then fails after 5 attempts, without PII in logs or error code', async () => {
    const o = await place();
    const { logger, lines } = capture();
    const failing: Mailer = { send: () => Promise.reject(new Error(`smtp refused ${EMAIL}`)) };
    let now = at(0);
    for (let i = 0; i < 5; i++) {
      // Not yet due one second before the backoff elapses.
      if (i > 0)
        expect(
          await sendDueEmails(
            db(),
            failing,
            ORIGIN,
            at(now.getTime() - T0.getTime() - 1000 - BACKOFF_MS[i - 1]!),
            logger,
          ),
        ).toBe(0);
      await sendDueEmails(db(), failing, ORIGIN, now, logger);
      const [r] = await rows(o.id);
      expect(r!.attempts).toBe(i + 1);
      if (i < 4) {
        expect(r!.status).toBe('pending');
        expect(r!.nextAttemptAt.getTime()).toBe(now.getTime() + BACKOFF_MS[i]!);
        now = r!.nextAttemptAt;
      }
    }
    const [r] = await rows(o.id);
    expect(r).toMatchObject({ status: 'failed', attempts: 5, lastErrorCode: 'send_failed' });
    expect(await sendDueEmails(db(), failing, ORIGIN, at(10 ** 9), logger)).toBe(0);
    const logged = lines.join('\n');
    expect(logged).toContain('notifications.send_failed');
    expect(logged).not.toContain('example.invalid');
    expect(logged).not.toContain(o.number);
  });
});
