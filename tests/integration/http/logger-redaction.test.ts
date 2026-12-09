import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { defineRoute, json, pseudonymize, serializeError } from '@/server/http';
import { makeDeps, post } from '../../helpers/http';

describe('logger redaction (S0.4)', () => {
  it('redacts password, token, authorization, cookie, email and phone at any shallow depth', () => {
    const { deps, lines } = makeDeps();
    deps.logger.info(
      {
        password: 'p1',
        token: 't1',
        authorization: 'Bearer a1',
        cookie: 'c1',
        email: 'a@b.az',
        phone: '+994501234567',
        user: { email: 'u@b.az', phone: '+994', password: 'p2' },
        req: { headers: { authorization: 'Bearer a2', cookie: 'c2' } },
        safe: 'visible',
      },
      'probe',
    );
    const line = JSON.stringify(lines()[0]);
    for (const leaked of ['p1', 't1', 'Bearer', 'c1', 'a@b.az', '+994', 'u@b.az', 'p2', 'c2']) {
      expect(line).not.toContain(leaked);
    }
    expect(line).toContain('visible');
    expect(line).toContain('[REDACTED]');
  });
});

const KEY = new Uint8Array(32).fill(7);

describe('logger redaction per SEC-52 (VC-M0-16)', () => {
  it('redacts every SEC-52 field family at any depth, in any case/style', () => {
    const { deps, lines } = makeDeps({}, KEY);
    const canary = (n: string) => `CANARY-${n}`;
    deps.logger.info(
      {
        currentPassword: canary('a'),
        new_password: canary('b'),
        accessToken: canary('c'),
        refreshToken: canary('d'),
        sessionId: canary('e'),
        t: canary('f'),
        code: canary('g'),
        recoveryCode: canary('h'),
        totpCode: canary('i'),
        totp_secret_enc: canary('j'),
        'set-cookie': canary('k'),
        address: canary('l'),
        giftMessage: canary('m'),
        recipientName: canary('n'),
        recipientPhone: canary('o'),
        providerSecret: canary('p'),
        apiKey: canary('q'),
        nested: { deeper: { deepest: { password: canary('r'), list: [{ token: canary('s') }] } } },
      },
      'probe',
    );
    const line = JSON.stringify(lines()[0]);
    expect(line).not.toContain('CANARY');
    expect(line).toContain('[REDACTED]');
  });

  it('pseudonymises emails and phones as a truncated HMAC, stable per value', () => {
    const { deps, lines } = makeDeps({}, KEY);
    deps.logger.info({ email: 'Ali@Example.test', user: { phone: '+994501234567' } }, 'probe');
    deps.logger.info({ email: 'ali@example.test ' }, 'probe');
    const [a, b] = lines();
    const email = a?.['email'] as string;
    expect(email).toMatch(/^h:[0-9a-f]{16}$/);
    expect(email).toBe(pseudonymize('ali@example.test', KEY));
    expect(b?.['email']).toBe(email);
    expect(JSON.stringify(a)).not.toMatch(/ali@|example\.test|994501234567/i);
    expect((a?.['user'] as { phone: string }).phone).toMatch(/^h:[0-9a-f]{16}$/);
  });

  it('redacts emails entirely when no HMAC key is available', () => {
    const { deps, lines } = makeDeps();
    deps.logger.info({ email: 'ali@example.test' }, 'probe');
    expect(JSON.stringify(lines()[0])).not.toContain('ali@');
  });

  it('caps user strings at 200 characters', () => {
    const { deps, lines } = makeDeps();
    deps.logger.info({ note: 'x'.repeat(10_240), nested: { s: 'y'.repeat(500) } }, 'probe');
    const l = lines()[0] as { note: string; nested: { s: string } };
    expect(l.note.length).toBeLessThanOrEqual(200);
    expect(l.nested.s.length).toBeLessThanOrEqual(200);
  });

  it('strips query strings and fragments from logged URLs', () => {
    const { deps, lines } = makeDeps();
    deps.logger.info(
      { url: 'https://x.test/a/b?t=CANARY&x=1#t=CANARY2', path: '/p?q=CANARY3' },
      'probe',
    );
    expect(JSON.stringify(lines()[0])).not.toContain('CANARY');
    expect((lines()[0] as { url: string }).url).toBe('https://x.test/a/b');
  });

  it('never leaks request body canaries or the query string through a real request', async () => {
    const t = makeDeps({}, KEY);
    const h = defineRoute({
      route: '/api/v1/auth/login',
      auth: 'public',
      input: { body: z.looseObject({}) },
      deps: t.deps,
      handler: ({ body, ctx, request }) => {
        // a careless handler logging everything it received
        ctx.logger.info(
          { body, url: request.url, headers: Object.fromEntries(request.headers) },
          'received',
        );
        return json({ ok: true });
      },
    });
    const res = await h(
      post(
        '/api/v1/auth/login?t=CANARY-QUERY',
        {
          password: 'CANARY-PW',
          token: 'CANARY-TOKEN',
          email: 'canary@example.test',
          phone: '+994500000000',
        },
        { cookie: 'sid=CANARY-COOKIE', authorization: 'Bearer CANARY-AUTH' },
      ),
    );
    expect(res.status).toBe(200);
    const all = JSON.stringify(t.lines());
    expect(all).not.toContain('CANARY');
    expect(all).not.toContain('canary@example.test');
    expect(all).not.toContain('+994500000000');
    const done = t.lines().find((l) => l['msg'] === 'request completed');
    expect(done?.['route']).toBe('/api/v1/auth/login');
  });
});

describe('serializeError drops the message header before filtering frames', () => {
  it('does not let a frame-shaped message line through', () => {
    const err = new Error('boom\n    at leak (/srv/app/private/file.ts:12:34)');
    const stack = String(serializeError(err)['stack']);
    expect(stack).not.toContain('leak');
    expect(stack).not.toContain('/srv/app/private/file.ts');
    expect(stack).toMatch(/^at /m); // the real frames are still there
  });

  it('also holds when the message changed after the stack was captured', () => {
    const err = new Error('first');
    err.message = 'changed\n    at leak2 (/srv/app/other.ts:1:1)';
    const stack = String(serializeError(err)['stack']);
    expect(stack).not.toContain('leak2');
    expect(stack).not.toContain('/srv/app/other.ts');
  });

  it('keeps frames of an error with an empty message', () => {
    expect(String(serializeError(new Error(''))['stack'])).toMatch(/^at /m);
  });
});
