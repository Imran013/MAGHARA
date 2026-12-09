import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  CONFIG_KEYS,
  ConfigError,
  decodeSecretKey,
  isDevSurfaceEnabled,
  isSandboxPaymentsEnabled,
  parseCidrList,
  parseConfig,
} from './config';

/** `.env.example` is unreadable inside the agent sandbox by design; those checks then skip. */
function readEnvExample(): string | null {
  const path =
    process.env['ENV_EXAMPLE_PATH'] ??
    fileURLToPath(new URL('../../.env.example', import.meta.url));
  try {
    return readFileSync(path, 'utf8');
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code;
    if (code === 'EPERM' || code === 'EACCES') return null;
    throw e;
  }
}

const hex = (ch: string, bytes = 32) => ch.repeat(bytes * 2);
const valid = {
  APP_ENV: 'test',
  APP_ORIGIN: 'http://localhost:3000',
  ADMIN_ORIGIN: 'http://admin.localhost:3000',
  DATABASE_URL: 'pglite://./.data/pglite',
  CURSOR_SECRET: hex('a'),
  TOTP_ENC_KEY: hex('b'),
  LOG_HMAC_KEY: hex('c'),
  PAYMENT_PROVIDER: 'sandbox',
  SANDBOX_WEBHOOK_SECRET: hex('d'),
  MAIL_FROM: 'noreply@example.invalid',
  MEDIA_ROOT: './.data/media',
};
// A production-valid env: real-looking distinct keys, https, smtp, non-sandbox provider.
const prod = {
  ...valid,
  APP_ENV: 'production',
  APP_ORIGIN: 'https://shop.test',
  ADMIN_ORIGIN: 'https://admin.shop.test',
  CURSOR_SECRET: '1f'.repeat(32),
  TOTP_ENC_KEY: '2b'.repeat(32),
  LOG_HMAC_KEY: '3c'.repeat(32),
  SANDBOX_WEBHOOK_SECRET: '4a'.repeat(32),
  PAYMENT_PROVIDER: 'provider-x',
  MAIL_TRANSPORT: 'smtp',
  SMTP_URL: 'smtps://mailer.invalid:465',
  JOBS_ENABLED: 'true',
  TRUSTED_PROXY_CIDRS: '172.28.0.10/32',
};

function keysOf(env: Record<string, string>): {
  missing: string[];
  invalid: string[];
  text: string;
} {
  try {
    parseConfig(env);
  } catch (e) {
    const err = e as ConfigError;
    expect(err).toBeInstanceOf(ConfigError);
    return { missing: [...err.missing], invalid: [...err.invalid], text: err.message };
  }
  throw new Error('expected parseConfig to throw');
}

describe('parseConfig', () => {
  it('parses a valid env and applies defaults', () => {
    const c = parseConfig(valid);
    expect(c.JOBS_ENABLED).toBe(false);
    expect(c.LOG_LEVEL).toBe('info');
    expect(c.MAIL_TRANSPORT).toBe('file');
    expect(c.TRUSTED_PROXY_CIDRS).toEqual([]);
  });

  it('parses booleans explicitly ("false" is false)', () => {
    expect(parseConfig({ ...valid, JOBS_ENABLED: 'true' }).JOBS_ENABLED).toBe(true);
    expect(parseConfig({ ...valid, JOBS_ENABLED: 'false' }).JOBS_ENABLED).toBe(false);
  });

  it('lists missing keys without echoing any value', () => {
    const partial: Record<string, string> = { ...valid };
    delete partial['CURSOR_SECRET'];
    delete partial['MEDIA_ROOT'];
    const r = keysOf(partial);
    expect(r.missing).toEqual(['CURSOR_SECRET', 'MEDIA_ROOT']);
    expect(r.text).not.toContain(hex('a'));
  });

  it('reports invalid keys by name only, never values', () => {
    const leaky = 'short-secret-value-123';
    const r = keysOf({ ...valid, CURSOR_SECRET: leaky, APP_ORIGIN: 'not a url' });
    expect(r.invalid).toEqual(['APP_ORIGIN', 'CURSOR_SECRET']);
    expect(r.text).not.toContain(leaky);
    expect(r.text).not.toContain('not a url');
  });

  it('requires SMTP_URL when MAIL_TRANSPORT=smtp', () => {
    expect(() => parseConfig({ ...valid, MAIL_TRANSPORT: 'smtp' })).toThrow(/SMTP_URL/);
  });

  it('treats empty strings (placeholders in .env.example) as unset', () => {
    expect(
      parseConfig({ ...valid, SMTP_URL: '', TRUSTED_PROXY_CIDRS: '' }).SMTP_URL,
    ).toBeUndefined();
  });

  it('ignores the retired SESSION_SECRET (sessions are DB-backed, ADR-005)', () => {
    expect(CONFIG_KEYS).not.toContain('SESSION_SECRET');
    expect(parseConfig({ ...valid, SESSION_SECRET: 'whatever' })).not.toHaveProperty(
      'SESSION_SECRET',
    );
  });

  it('exposes the documented key set', () => {
    expect([...CONFIG_KEYS].sort()).toEqual(
      [
        'APP_ENV',
        'APP_ORIGIN',
        'ADMIN_ORIGIN',
        'DATABASE_URL',
        'CURSOR_SECRET',
        'TOTP_ENC_KEY',
        'TOTP_KEY_ID',
        'LOG_HMAC_KEY',
        'PAYMENT_PROVIDER',
        'SANDBOX_WEBHOOK_SECRET',
        'MAIL_TRANSPORT',
        'SMTP_URL',
        'MAIL_FROM',
        'MEDIA_ROOT',
        'JOBS_ENABLED',
        'LOG_LEVEL',
        'TRUSTED_PROXY_CIDRS',
      ].sort(),
    );
  });
});

describe('SEC-01 secret strength (VC-M0-01)', () => {
  it('rejects a 16-byte TOTP_ENC_KEY and names the key without its value', () => {
    const short = '9e'.repeat(16);
    const r = keysOf({ ...valid, TOTP_ENC_KEY: short });
    expect(r.invalid).toEqual(['TOTP_ENC_KEY']);
    expect(r.text).toContain('TOTP_ENC_KEY');
    expect(r.text).not.toContain(short);
  });

  it('requires TOTP_ENC_KEY to be exactly 32 bytes', () => {
    expect(() => parseConfig({ ...valid, TOTP_ENC_KEY: hex('e', 48) })).toThrow(/TOTP_ENC_KEY/);
    expect(parseConfig({ ...valid, TOTP_ENC_KEY: hex('e', 32) }).TOTP_ENC_KEY).toBe(hex('e', 32));
  });

  it('requires at least 32 decoded bytes for HMAC keys', () => {
    expect(() => parseConfig({ ...valid, CURSOR_SECRET: hex('a', 31) })).toThrow(/CURSOR_SECRET/);
    expect(() => parseConfig({ ...valid, LOG_HMAC_KEY: hex('a', 31) })).toThrow(/LOG_HMAC_KEY/);
    expect(parseConfig({ ...valid, CURSOR_SECRET: hex('a', 64) }).APP_ENV).toBe('test');
  });

  it('rejects non-key text (spaces, punctuation)', () => {
    expect(decodeSecretKey('not a key!')).toBeNull();
    expect(() => parseConfig({ ...valid, LOG_HMAC_KEY: 'x y '.repeat(20) })).toThrow(
      /LOG_HMAC_KEY/,
    );
  });

  it.each(['change-me', 'example', 'dev'])(
    'refuses a %s-looking secret in production and staging',
    (word) => {
      // Placeholders are checked on the textual form, so use base64 text.
      const b64 = `${word}-${'Z'.repeat(50)}`;
      for (const env of ['production', 'staging']) {
        const r = keysOf({ ...prod, APP_ENV: env, CURSOR_SECRET: b64 });
        expect(r.invalid).toEqual(['CURSOR_SECRET']);
        expect(r.text).not.toContain(b64);
      }
      // the same text is accepted outside staging/production
      expect(parseConfig({ ...valid, CURSOR_SECRET: b64 }).APP_ENV).toBe('test');
    },
  );

  it.skipIf(readEnvExample() === null)(
    'refuses the .env.example placeholders in production',
    () => {
      const example = readEnvExample() ?? '';
      const placeholder = /^CURSOR_SECRET=(.*)$/m.exec(example)?.[1] ?? '';
      expect(placeholder).toMatch(/change-me/);
      const r = keysOf({ ...prod, CURSOR_SECRET: placeholder });
      expect(r.invalid).toContain('CURSOR_SECRET');
    },
  );

  it('refuses the same value for two secrets in production (one purpose per secret)', () => {
    const r = keysOf({ ...prod, LOG_HMAC_KEY: prod.CURSOR_SECRET });
    expect(r.invalid).toEqual(['LOG_HMAC_KEY']);
    expect(parseConfig({ ...valid, LOG_HMAC_KEY: valid.CURSOR_SECRET }).APP_ENV).toBe('test');
  });

  it('requires TOTP_ENC_KEY to be exactly 64 hex characters (base64 is refused)', () => {
    expect(parseConfig({ ...valid, TOTP_ENC_KEY: hex('a') }).TOTP_ENC_KEY).toBe(hex('a'));
    const b64 = Buffer.alloc(32, 7).toString('base64');
    expect(keysOf({ ...valid, TOTP_ENC_KEY: b64 }).invalid).toEqual(['TOTP_ENC_KEY']);
    expect(keysOf({ ...valid, TOTP_ENC_KEY: hex('a', 31) }).invalid).toEqual(['TOTP_ENC_KEY']);
    expect(keysOf({ ...valid, TOTP_ENC_KEY: `${hex('a')}00` }).invalid).toEqual(['TOTP_ENC_KEY']);
    expect(keysOf({ ...valid, TOTP_ENC_KEY: `${'g'.repeat(64)}` }).invalid).toEqual([
      'TOTP_ENC_KEY',
    ]);
  });

  it('refuses a placeholder only as a whole token, not as a substring of a random key', () => {
    // "dev" inside a base64 key is fine; "dev" as its own token is not.
    const random = `${'A'.repeat(20)}dev${'B'.repeat(22)}`;
    expect(parseConfig({ ...prod, CURSOR_SECRET: random }).CURSOR_SECRET).toBe(random);
    for (const bad of [
      'dev-secret-value-'.repeat(3),
      'my.example.key'.repeat(4),
      'x_change-me_y'.repeat(4),
    ]) {
      expect(keysOf({ ...prod, CURSOR_SECRET: bad }).invalid).toEqual(['CURSOR_SECRET']);
    }
  });

  it('accepts a clean production env', () => {
    expect(parseConfig(prod).APP_ENV).toBe('production');
  });
});

describe('TOTP_KEY_ID', () => {
  it('defaults to 1 and parses a small integer', () => {
    expect(parseConfig(valid).TOTP_KEY_ID).toBe(1);
    expect(parseConfig({ ...valid, TOTP_KEY_ID: '2' }).TOTP_KEY_ID).toBe(2);
    expect(parseConfig({ ...valid, TOTP_KEY_ID: '32767' }).TOTP_KEY_ID).toBe(32767);
  });

  it.each(['0', '32768', '-1', '1.5', 'x', '100000'])('refuses %s', (v) => {
    expect(keysOf({ ...valid, TOTP_KEY_ID: v }).invalid).toEqual(['TOTP_KEY_ID']);
  });
});

describe('ADMIN_ORIGIN (ADR-016)', () => {
  it('is required and must be a plain origin', () => {
    const noAdmin: Record<string, string> = { ...valid };
    delete noAdmin['ADMIN_ORIGIN'];
    expect(keysOf(noAdmin).missing).toEqual(['ADMIN_ORIGIN']);
    expect(keysOf({ ...valid, ADMIN_ORIGIN: 'http://admin.localhost:3000/' }).invalid).toEqual([
      'ADMIN_ORIGIN',
    ]);
    expect(keysOf({ ...valid, ADMIN_ORIGIN: 'http://admin.localhost/x' }).invalid).toEqual([
      'ADMIN_ORIGIN',
    ]);
  });

  it('must use a different host than APP_ORIGIN', () => {
    expect(keysOf({ ...valid, ADMIN_ORIGIN: valid.APP_ORIGIN }).invalid).toEqual(['ADMIN_ORIGIN']);
    // Same host, different port is still the same host (cookies are not port-isolated).
    expect(keysOf({ ...valid, ADMIN_ORIGIN: 'http://localhost:4000' }).invalid).toEqual([
      'ADMIN_ORIGIN',
    ]);
  });

  it('requires https in staging and production', () => {
    expect(keysOf({ ...prod, ADMIN_ORIGIN: 'http://admin.shop.test' }).invalid).toEqual([
      'ADMIN_ORIGIN',
    ]);
    const staging = { ...prod, APP_ENV: 'staging' };
    expect(keysOf({ ...staging, ADMIN_ORIGIN: 'http://admin.shop.test' }).invalid).toEqual([
      'ADMIN_ORIGIN',
    ]);
    expect(keysOf({ ...staging, APP_ORIGIN: 'http://shop.test' }).invalid).toEqual(['APP_ORIGIN']);
    expect(parseConfig(staging).ADMIN_ORIGIN).toBe('https://admin.shop.test');
  });
});

describe('TRUSTED_PROXY_CIDRS in strict environments', () => {
  it.each(['production', 'staging'])('requires a non-empty list in %s', (env) => {
    const without: Record<string, string> = { ...prod };
    delete without['TRUSTED_PROXY_CIDRS'];
    expect(keysOf({ ...without, APP_ENV: env }).missing).toEqual(['TRUSTED_PROXY_CIDRS']);
    expect(keysOf({ ...prod, APP_ENV: env, TRUSTED_PROXY_CIDRS: '' }).missing).toEqual([
      'TRUSTED_PROXY_CIDRS',
    ]);
    expect(parseConfig({ ...prod, APP_ENV: env }).TRUSTED_PROXY_CIDRS).toHaveLength(1);
  });

  it('stays optional in development and test', () => {
    expect(parseConfig({ ...valid, TRUSTED_PROXY_CIDRS: '' }).TRUSTED_PROXY_CIDRS).toEqual([]);
    expect(parseConfig(valid).TRUSTED_PROXY_CIDRS).toEqual([]);
  });
});

describe('SEC-05 environment guards (VC-M0-04)', () => {
  it('refuses MAIL_TRANSPORT=file in production', () => {
    expect(keysOf({ ...prod, MAIL_TRANSPORT: 'file' }).invalid).toEqual(['MAIL_TRANSPORT']);
    expect(parseConfig({ ...valid, MAIL_TRANSPORT: 'file' }).MAIL_TRANSPORT).toBe('file');
  });

  it('refuses a non-https APP_ORIGIN in production only', () => {
    expect(keysOf({ ...prod, APP_ORIGIN: 'http://shop.test' }).invalid).toEqual(['APP_ORIGIN']);
    expect(parseConfig({ ...valid, APP_ORIGIN: 'http://localhost:3000' }).APP_ENV).toBe('test');
  });

  it('requires JOBS_ENABLED to be set explicitly in production', () => {
    const noJobs: Record<string, string> = { ...prod };
    delete noJobs['JOBS_ENABLED'];
    expect(keysOf(noJobs).missing).toEqual(['JOBS_ENABLED']);
    expect(parseConfig({ ...prod, JOBS_ENABLED: 'false' }).JOBS_ENABLED).toBe(false);
  });

  it('refuses the sandbox provider in production and has no flag to allow it (ADR-019 AR-5)', () => {
    expect(keysOf({ ...prod, PAYMENT_PROVIDER: 'sandbox' }).invalid).toEqual(['PAYMENT_PROVIDER']);
    // The retired flag changes nothing.
    const r = keysOf({ ...prod, PAYMENT_PROVIDER: 'sandbox', PAYMENTS_ALLOW_SANDBOX: 'true' });
    expect(r.invalid).toEqual(['PAYMENT_PROVIDER']);
    expect(CONFIG_KEYS).not.toContain('PAYMENTS_ALLOW_SANDBOX');
  });

  it('allows the sandbox provider in staging without any flag', () => {
    const staging = { ...prod, APP_ENV: 'staging', PAYMENT_PROVIDER: 'sandbox' };
    expect(parseConfig(staging).PAYMENT_PROVIDER).toBe('sandbox');
  });

  it('enables sandbox payments only in development, test and staging', () => {
    expect(isSandboxPaymentsEnabled({ APP_ENV: 'development' })).toBe(true);
    expect(isSandboxPaymentsEnabled({ APP_ENV: 'test' })).toBe(true);
    expect(isSandboxPaymentsEnabled({ APP_ENV: 'staging' })).toBe(true);
    expect(isSandboxPaymentsEnabled({ APP_ENV: 'production' })).toBe(false);
  });

  it('enables dev-only surfaces only in development and test', () => {
    expect(isDevSurfaceEnabled({ APP_ENV: 'development' })).toBe(true);
    expect(isDevSurfaceEnabled({ APP_ENV: 'test' })).toBe(true);
    expect(isDevSurfaceEnabled({ APP_ENV: 'staging' })).toBe(false);
    expect(isDevSurfaceEnabled({ APP_ENV: 'production' })).toBe(false);
  });
});

describe('APP_ORIGIN format', () => {
  it.each([
    'https://shop.test/',
    'https://shop.test/path',
    'https://shop.test?x=1',
    'https://shop.test#frag',
    'https://user:pw@shop.test',
    'ftp://shop.test',
    'javascript:alert(1)',
    'HTTPS://SHOP.TEST',
  ])('rejects %s', (origin) => {
    expect(keysOf({ ...valid, APP_ORIGIN: origin }).invalid).toEqual(['APP_ORIGIN']);
  });

  it.each(['http://localhost:3000', 'https://shop.test', 'https://shop.test:8443'])(
    'accepts %s',
    (origin) => {
      expect(parseConfig({ ...valid, APP_ORIGIN: origin }).APP_ORIGIN).toBe(origin);
    },
  );
});

describe('TRUSTED_PROXY_CIDRS (SEC-12)', () => {
  it('parses a comma-separated list, defaulting bare addresses to a host prefix', () => {
    expect(parseCidrList('172.28.0.10/32, 10.0.0.1 ,::1')).toEqual([
      '172.28.0.10/32',
      '10.0.0.1/32',
      '::1/128',
    ]);
    expect(
      parseConfig({ ...valid, TRUSTED_PROXY_CIDRS: '172.28.0.10/32' }).TRUSTED_PROXY_CIDRS,
    ).toEqual(['172.28.0.10/32']);
  });

  it.each(['0.0.0.0/0', '::/0', '10.0.0.0/33', 'nope', '10.0.0.0/24/1', '10.0.0.0/x'])(
    'rejects %s',
    (cidr) => {
      expect(parseCidrList(cidr)).toBeNull();
      expect(keysOf({ ...valid, TRUSTED_PROXY_CIDRS: cidr }).invalid).toEqual([
        'TRUSTED_PROXY_CIDRS',
      ]);
    },
  );
});

describe.skipIf(readEnvExample() === null)('.env.example (VC-M0-02)', () => {
  const example = readEnvExample() ?? '';
  const keys = new Set(
    example
      .split('\n')
      .map((l) => /^([A-Z][A-Z0-9_]*)=/.exec(l)?.[1])
      .filter((k): k is string => k !== undefined),
  );

  it('lists every config key and the compose keys', () => {
    for (const k of CONFIG_KEYS) expect(keys.has(k), `${k} missing`).toBe(true);
    for (const k of [
      'POSTGRES_PASSWORD',
      'MG_OWNER_PASSWORD',
      'MG_APP_PASSWORD',
      'MG_READONLY_PASSWORD',
      'SITE_ADDRESS',
      'CURSOR_SECRET',
      'SANDBOX_WEBHOOK_SECRET',
      'MAIL_TRANSPORT',
      'SMTP_URL',
      'MAIL_FROM',
      'JOBS_ENABLED',
      'LOG_LEVEL',
      'TRUSTED_PROXY_CIDRS',
      'MEDIA_ROOT',
      'TOTP_ENC_KEY',
      'TOTP_KEY_ID',
      'ADMIN_ORIGIN',
      'LOG_HMAC_KEY',
    ]) {
      expect(keys.has(k), `${k} missing`).toBe(true);
    }
    expect(keys.has('SESSION_SECRET')).toBe(false);
  });

  it('holds placeholders only: every secret placeholder says change-me', () => {
    for (const k of ['CURSOR_SECRET', 'TOTP_ENC_KEY', 'LOG_HMAC_KEY', 'SANDBOX_WEBHOOK_SECRET']) {
      expect(new RegExp(`^${k}=.*change-me`, 'm').test(example)).toBe(true);
    }
    expect(/^(MG_\w+_PASSWORD|POSTGRES_PASSWORD)=change-me/m.test(example)).toBe(true);
  });

  it('documents the proxy default and container media root', () => {
    // Empty for local `next dev`; compose sets the edge network CIDR itself.
    expect(example).toMatch(/^TRUSTED_PROXY_CIDRS=$/m);
    expect(example).toContain('172.28.0.10/32');
    expect(example).toContain('/data/media');
  });
});
