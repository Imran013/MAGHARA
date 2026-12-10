import { createElement, type FunctionComponent } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { loginBody, passwordResetConfirmBody, registerBody } from '@/contracts/customer-auth';
import { parseFragmentToken, takeFragmentToken } from '@/components/auth/fragment';
import { snapshot, trackConsumer } from '@/components/auth/useFragmentToken';
import { LoginForm } from '@/components/auth/LoginForm';
import { RegisterForm } from '@/components/auth/RegisterForm';
import { api, classifyResponse } from '@/components/forms/api';
import { failureMessage, fieldMessageKey } from '@/components/forms/messages';
import { validateWith } from '@/components/forms/validate';
import az from '@/messages/az.json';
import en from '@/messages/en.json';

vi.mock('next/navigation', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  useRouter: () => ({ replace: vi.fn(), refresh: vi.fn() }),
}));

const TOKEN = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const problem = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/problem+json', ...headers },
  });

afterEach(() => vi.unstubAllGlobals());

describe('fragment token', () => {
  it('reads a well-formed #t= token and rejects anything else', () => {
    expect(parseFragmentToken(`#t=${TOKEN}`)).toBe(TOKEN);
    expect(parseFragmentToken('')).toBeNull();
    expect(parseFragmentToken('#t=short')).toBeNull();
    expect(parseFragmentToken(`#x=${TOKEN}`)).toBeNull();
    expect(parseFragmentToken(`#t=${TOKEN}<script>`)).toBeNull();
  });

  it('takes the token and clears the fragment from the URL and history', () => {
    const replaceState = vi.fn();
    vi.stubGlobal('window', {
      location: { hash: `#t=${TOKEN}`, pathname: '/hesab/tesdiq', search: '?a=1' },
      history: { replaceState },
    });
    expect(takeFragmentToken()).toBe(TOKEN);
    expect(replaceState).toHaveBeenCalledWith(null, '', '/hesab/tesdiq?a=1');
  });

  it('clears a malformed fragment too and leaves a clean URL alone', () => {
    const replaceState = vi.fn();
    const win = {
      location: { hash: '#junk', pathname: '/hesab/sifre-berpasi', search: '' },
      history: { replaceState },
    };
    vi.stubGlobal('window', win);
    expect(takeFragmentToken()).toBeNull();
    expect(replaceState).toHaveBeenCalledTimes(1);
    win.location.hash = '';
    expect(takeFragmentToken()).toBeNull();
    expect(replaceState).toHaveBeenCalledTimes(1);
  });
});

describe('validation against the contract', () => {
  it('login only requires non-empty values (policy is not applied at login)', () => {
    expect(validateWith(loginBody, { email: 'a@b.az', password: 'x' }).ok).toBe(true);
    const r = validateWith(loginBody, { email: 'nope', password: '' });
    expect(r).toEqual({ ok: false, errors: { email: 'email', password: 'required' } });
  });

  it('register enforces name, password length, phone format and terms', () => {
    const base = {
      email: 'a@b.az',
      password: 'a long enough passphrase',
      fullName: 'Aysel M',
      termsAccepted: true,
      marketingConsent: false,
    };
    expect(validateWith(registerBody, base).ok).toBe(true);
    const r = validateWith(registerBody, {
      ...base,
      password: 'short',
      fullName: '  ',
      phone: '12',
      termsAccepted: false,
    });
    expect(r).toEqual({
      ok: false,
      errors: {
        password: 'passwordShort',
        fullName: 'required',
        phone: 'phone',
        termsAccepted: 'terms',
      },
    });
  });

  it('reset confirm checks the password length with the shared minimum', () => {
    const r = validateWith(passwordResetConfirmBody, { token: TOKEN, newPassword: 'tiny' });
    expect(r).toEqual({ ok: false, errors: { newPassword: 'passwordShort' } });
  });
});

describe('error mapping', () => {
  it('maps server reason codes to field messages, never to server text', () => {
    expect(fieldMessageKey('password', 'too_common')).toBe('passwordCommon');
    expect(fieldMessageKey('newPassword', 'context_word')).toBe('passwordContext');
    expect(fieldMessageKey('password', 'custom')).toBe('invalid');
  });

  it('classifies RFC 9457 problems by status and error pointers', async () => {
    const field = await classifyResponse(
      problem(422, { errors: [{ pointer: '/body/password', code: 'too_common', message: 'x' }] }),
    );
    expect(field).toEqual({
      ok: false,
      failure: { kind: 'field', fields: { password: 'too_common' } },
    });
    expect(await classifyResponse(problem(401, {}))).toEqual({
      ok: false,
      failure: { kind: 'unauthenticated' },
    });
    expect(await classifyResponse(problem(429, {}, { 'retry-after': '90' }))).toEqual({
      ok: false,
      failure: { kind: 'rate', minutes: 2 },
    });
    expect(await classifyResponse(problem(403, {}))).toEqual({
      ok: false,
      failure: { kind: 'server' },
    });
    expect(await classifyResponse(problem(500, {}))).toEqual({
      ok: false,
      failure: { kind: 'server' },
    });
  });

  it('turns a network failure into a failure value and keeps the token out of the URL', async () => {
    const fetchMock = vi.fn().mockRejectedValueOnce(new Error('offline'));
    vi.stubGlobal('fetch', fetchMock);
    expect(await api('POST', '/api/v1/auth/verify-email', { token: TOKEN })).toEqual({
      ok: false,
      failure: { kind: 'network' },
    });
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/api/v1/auth/verify-email');
    expect(JSON.parse(init.body as string)).toEqual({ token: TOKEN });
  });

  it('gives form-level texts for rate limit, network and server failures', () => {
    const t = (key: string, v?: Record<string, string | number>) =>
      `${key}${v ? JSON.stringify(v) : ''}`;
    expect(failureMessage({ kind: 'rate', minutes: 3 }, t as never)).toBe(
      'rateLimitedMinutes{"minutes":3}',
    );
    expect(failureMessage({ kind: 'rate' }, t as never)).toBe('rateLimited');
    expect(failureMessage({ kind: 'network' }, t as never)).toBe('networkError');
    expect(failureMessage({ kind: 'server' }, t as never)).toBe('serverError');
  });
});

describe('rendered forms', () => {
  const render = (locale: 'az' | 'en', element: Parameters<typeof createElement>[0]) =>
    renderToStaticMarkup(
      createElement(
        NextIntlClientProvider as FunctionComponent<Record<string, unknown>>,
        { locale, messages: locale === 'az' ? az : en },
        createElement(element as never),
      ),
    );

  it('register: labelled fields, correct autocomplete, consent boxes unchecked', () => {
    const html = render('az', RegisterForm);
    for (const ac of ['name', 'email', 'tel', 'new-password']) {
      expect(html).toContain(`autoComplete="${ac}"`);
    }
    expect(html).toMatch(/<label[^>]*for="password"/);
    expect(html).not.toMatch(/type="checkbox"[^>]*checked/);
    expect(html).toContain('id="marketingConsent"');
  });

  it('posts natively and keeps submit disabled before hydration (no credentials in a URL)', () => {
    const html = render('en', LoginForm);
    expect(html).toMatch(/<form[^>]*method="post"/);
    expect(html).toMatch(/<button[^>]*type="submit"[^>]*disabled/);
  });

  it('login: username + current-password and an English render', () => {
    const html = render('en', LoginForm);
    expect(html).toContain('autoComplete="username"');
    expect(html).toContain('autoComplete="current-password"');
    expect(html).toContain('Forgot password');
  });
});

describe('fragment token cache lifetime', () => {
  it('drops the cached token once the last consumer is gone, but survives a Strict Mode remount', async () => {
    vi.useFakeTimers();
    try {
      const w = {
        location: { hash: `#t=${TOKEN}`, pathname: '/hesab/tesdiq', search: '' },
        history: { replaceState: vi.fn() },
      };
      vi.stubGlobal('window', w);
      expect(snapshot().token).toBe(TOKEN);
      w.location.hash = '';
      expect(snapshot().token).toBe(TOKEN); // cached: the fragment itself is already gone

      const first = trackConsumer();
      first();
      const second = trackConsumer(); // Strict Mode remount before the deferred check
      await vi.runAllTimersAsync();
      expect(snapshot().token).toBe(TOKEN);

      second();
      await vi.runAllTimersAsync();
      expect(snapshot().token).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
});
