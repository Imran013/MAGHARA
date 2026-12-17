import 'server-only';
import { and, eq, lte } from 'drizzle-orm';
import type { Logger } from 'pino';
import { emailOutbox, orders } from '@/db/schema';
import type { Db } from '../context';
import type { Mailer } from '../mail';
import { isOrderMailTemplate, renderOrderMail } from './templates';

const BATCH = 20;
const MINUTE = 60_000;
/** Delay before attempt 2..5 after the 1st..4th failure; the 5th failure ends in `failed`. */
export const BACKOFF_MS = [
  1 * MINUTE,
  5 * MINUTE,
  30 * MINUTE,
  120 * MINUTE,
  360 * MINUTE,
] as const;
export const MAX_ATTEMPTS = 5;
/** A claimed row is hidden from other workers this long; a crashed worker's row then retries. */
const LEASE_MS = 5 * MINUTE;

/** Only a short fixed code is stored: error messages can carry the address or body. */
const errorCode = (error: unknown): string => {
  const slug = (error as { slug?: unknown } | null)?.slug;
  return typeof slug === 'string' && /^[a-z0-9-]{1,40}$/.test(slug)
    ? `send_${slug}`
    : 'send_failed';
};

/**
 * Sends due outbox mail (S7.7). The claim is a short transaction (FOR UPDATE SKIP LOCKED plus a
 * lease on `next_attempt_at`); the network send happens after it commits. Returns the sent count.
 */
export async function sendDueEmails(
  db: Db,
  mailer: Mailer,
  appOrigin: string,
  now: Date,
  logger: Logger,
): Promise<number> {
  const claimed = await db.transaction(async (tx) => {
    const rows = await tx
      .select({
        id: emailOutbox.id,
        template: emailOutbox.template,
        to: emailOutbox.toEmail,
        locale: emailOutbox.locale,
        attempts: emailOutbox.attempts,
        orderNumber: orders.number,
        customerId: orders.customerId,
      })
      .from(emailOutbox)
      .innerJoin(orders, eq(orders.id, emailOutbox.orderId))
      .where(and(eq(emailOutbox.status, 'pending'), lte(emailOutbox.nextAttemptAt, now)))
      .orderBy(emailOutbox.nextAttemptAt)
      .limit(BATCH)
      .for('update', { of: emailOutbox, skipLocked: true });
    for (const r of rows) {
      await tx
        .update(emailOutbox)
        .set({ nextAttemptAt: new Date(now.getTime() + LEASE_MS) })
        .where(eq(emailOutbox.id, r.id));
    }
    return rows;
  });

  let sent = 0;
  for (const r of claimed) {
    try {
      if (!isOrderMailTemplate(r.template) || r.to === null) throw new Error('bad_row');
      await mailer.send(
        renderOrderMail({
          template: r.template,
          to: r.to,
          locale: r.locale,
          orderNumber: r.orderNumber,
          appOrigin,
          hasAccount: r.customerId !== null,
        }),
      );
      await db
        .update(emailOutbox)
        .set({ status: 'sent', sentAt: now, attempts: r.attempts + 1, lastErrorCode: null })
        .where(eq(emailOutbox.id, r.id));
      sent += 1;
    } catch (error) {
      const attempts = r.attempts + 1;
      const final = attempts >= MAX_ATTEMPTS;
      const code = errorCode(error);
      await db
        .update(emailOutbox)
        .set({
          attempts,
          lastErrorCode: code,
          ...(final
            ? { status: 'failed' }
            : { nextAttemptAt: new Date(now.getTime() + BACKOFF_MS[attempts - 1]!) }),
        })
        .where(eq(emailOutbox.id, r.id));
      // Never the address, body or error message.
      logger.warn(
        {
          event: 'notifications.send_failed',
          outboxId: r.id,
          template: r.template,
          attempts,
          code,
        },
        final ? 'email failed permanently' : 'email send failed, will retry',
      );
    }
  }
  return sent;
}
