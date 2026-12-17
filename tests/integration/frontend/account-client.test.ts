import { afterEach, describe, expect, it, vi } from 'vitest';
import { passwordFieldKey } from '@/components/account/PasswordSection';
import { accountRequest } from '@/components/account/request';
import az from '@/messages/az.json';
import en from '@/messages/en.json';

afterEach(() => vi.unstubAllGlobals());

describe('account client', () => {
  it('keeps the status so 404 and 409 can be told apart', async () => {
    for (const status of [404, 409]) {
      vi.stubGlobal('fetch', async () => new Response('{}', { status }));
      expect(await accountRequest('DELETE', '/x')).toEqual({
        ok: false,
        failure: { kind: 'server' },
        status,
      });
    }
  });

  it('reports a rejected fetch as a network failure', async () => {
    vi.stubGlobal('fetch', async () => Promise.reject(new TypeError('offline')));
    expect(await accountRequest('PATCH', '/x', {})).toMatchObject({
      failure: { kind: 'network' },
      status: 0,
    });
  });

  it('names a wrong current password', () => {
    expect(passwordFieldKey('currentPassword', 'invalid_password')).toBe('wrongPassword');
    expect(passwordFieldKey('newPassword', 'too_short')).toBe('passwordShort');
    expect(az.forms.wrongPassword).toBeTruthy();
    expect(en.forms.wrongPassword).toBeTruthy();
  });
});
