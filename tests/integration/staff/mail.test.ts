import { mkdtempSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createFileMailer, createSmtpMailer } from '@/server/mail';

const dir = () => join(mkdtempSync(join(tmpdir(), 'mg-outbox-')), 'outbox');

describe('file mailer (development transport)', () => {
  it('writes one 0600 file per message in a 0700 directory, named without the address', async () => {
    const outbox = dir();
    const mailer = createFileMailer(outbox, 'noreply@example.invalid');
    await mailer.send({ to: 'person@example.invalid', subject: 'Hello', text: 'link #t=ABC' });
    const files = readdirSync(outbox);
    expect(files).toHaveLength(1);
    expect(files[0]).toMatch(/^\d+-[0-9a-f]{12}\.eml$/);
    expect(files[0]).not.toContain('person');
    expect(statSync(join(outbox, files[0]!)).mode & 0o777).toBe(0o600);
    expect(statSync(outbox).mode & 0o777).toBe(0o700);
    const text = readFileSync(join(outbox, files[0]!), 'utf8');
    expect(text).toContain('To: person@example.invalid');
    expect(text).toContain('link #t=ABC');
  });

  it('cannot be used to inject headers through the recipient or subject', async () => {
    const outbox = dir();
    const mailer = createFileMailer(outbox, 'noreply@example.invalid');
    await mailer.send({
      to: 'a@example.invalid\r\nBcc: evil@example.invalid',
      subject: 'Hi\r\nX-Injected: 1',
      text: 'body',
    });
    const text = readFileSync(join(outbox, readdirSync(outbox)[0]!), 'utf8');
    const headers = text.split('\r\n\r\n')[0]!.split('\r\n');
    expect(headers.some((h) => h.startsWith('Bcc:'))).toBe(false);
    expect(headers.some((h) => h.startsWith('X-Injected:'))).toBe(false);
  });
});

describe('smtp mailer placeholder', () => {
  it('fails closed with a client-safe 503 instead of pretending to send', async () => {
    await expect(
      createSmtpMailer().send({ to: 'a@b.co', subject: 's', text: 't' }),
    ).rejects.toMatchObject({
      slug: 'service-unavailable',
    });
  });
});
