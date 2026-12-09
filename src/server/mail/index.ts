import 'server-only';
import { randomBytes } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { getConfig } from '../config';
import { AppError } from '../shared';

export interface MailMessage {
  readonly to: string;
  readonly subject: string;
  /** Plain-text body. It may hold a one-time link: never log it. */
  readonly text: string;
}

/** Outbound mail port. Callers send after their transaction commits (no network in a transaction). */
export interface Mailer {
  send(message: MailMessage): Promise<void>;
}

/** Header values must be one line: CR/LF would let a value inject headers. */
const oneLine = (v: string): string => v.replace(/[\r\n]+/g, ' ').trim();

/**
 * Development adapter (`MAIL_TRANSPORT=file`): writes each message to a file in `dir` (mode 0600,
 * directory 0700). File names are random and carry no address. The link inside is the only place
 * a token ever leaves the process; nothing is logged.
 */
export function createFileMailer(dir: string, from: string): Mailer {
  return {
    async send(message) {
      await mkdir(dir, { recursive: true, mode: 0o700 });
      const name = `${Date.now()}-${randomBytes(6).toString('hex')}.eml`;
      const body = [
        `From: ${oneLine(from)}`,
        `To: ${oneLine(message.to)}`,
        `Subject: ${oneLine(message.subject)}`,
        'Content-Type: text/plain; charset=utf-8',
        '',
        message.text,
        '',
      ].join('\r\n');
      await writeFile(join(dir, name), body, { encoding: 'utf8', mode: 0o600, flag: 'wx' });
    },
  };
}

/** Production transport placeholder: configuration is validated, delivery lands with the mail job (M11). */
export function createSmtpMailer(): Mailer {
  return {
    send() {
      return Promise.reject(
        new AppError('service-unavailable', 'The mail transport is not available.'),
      );
    },
  };
}

let cached: Mailer | undefined;
/** Mailer chosen by validated config; `MEDIA_ROOT`'s sibling `outbox/` receives file mail. */
export function getMailer(): Mailer {
  if (!cached) {
    const c = getConfig();
    cached =
      c.MAIL_TRANSPORT === 'smtp'
        ? createSmtpMailer()
        : createFileMailer(join(dirname(c.MEDIA_ROOT), 'outbox'), c.MAIL_FROM);
  }
  return cached;
}
