import { describe, expect, it } from 'vitest';
import { parseScriptEnv, resolveOwnerRole } from '../../../scripts/db/env';

const env = (o: Record<string, string>) =>
  parseScriptEnv({ DATABASE_URL: 'postgres://u@h/d', APP_ENV: 'production', ...o });

describe('migrate owner role (A5 guard wiring)', () => {
  it('defaults to mg_owner on staging/production', () => {
    expect(resolveOwnerRole(env({}))).toBe('mg_owner');
    expect(resolveOwnerRole(env({ APP_ENV: 'staging' }))).toBe('mg_owner');
  });
  it('is off in development/test unless DB_OWNER_ROLE is set', () => {
    expect(resolveOwnerRole(env({ APP_ENV: 'test' }))).toBeUndefined();
    expect(resolveOwnerRole(env({ APP_ENV: 'test', DB_OWNER_ROLE: 'mg_owner' }))).toBe('mg_owner');
  });
  it('never applies to PGlite and rejects malformed role names', () => {
    expect(resolveOwnerRole(env({ DATABASE_URL: 'pglite://memory' }))).toBeUndefined();
    expect(() => env({ DB_OWNER_ROLE: 'x; DROP' })).toThrow();
  });
});
