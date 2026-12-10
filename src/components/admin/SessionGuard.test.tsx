import { act, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { navigation } from '../../../tests/helpers/next-navigation';
import { flushPromises, renderAz, stubFetch } from '../../../tests/helpers/components';
import { SessionGuard } from './SessionGuard';

const START = new Date('2026-12-10T10:00:00.000Z');
const MINUTE = 60_000;

/** Server reply for /admin/auth/me with a fixed idle deadline (10 min) and absolute limit (1 h). */
function fixedMeReply() {
  return {
    status: 200,
    body: {
      session: {
        expiresAt: new Date(START.getTime() + 10 * MINUTE).toISOString(),
        absoluteExpiresAt: new Date(START.getTime() + 60 * MINUTE).toISOString(),
      },
    },
  };
}

/** Same as fixedMeReply, but each call slides the idle window like sessions.ts does on an authenticated request. */
function slidingMeReply() {
  const now = Date.now();
  return {
    status: 200,
    body: {
      session: {
        expiresAt: new Date(now + 10 * MINUTE).toISOString(),
        absoluteExpiresAt: new Date(START.getTime() + 60 * MINUTE).toISOString(),
      },
    },
  };
}

function dialogOpen(): boolean {
  return document.querySelector('dialog')?.hasAttribute('open') === true;
}

async function advance(ms: number): Promise<void> {
  await act(async () => {
    vi.advanceTimersByTime(ms);
  });
  await flushPromises();
}

describe('SessionGuard', () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: START });
    window.history.replaceState(null, '', '/admin/istifadeciler?tab=1');
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('shows the warning dialog exactly at the 2-minute threshold', async () => {
    stubFetch((_method, path) =>
      path === '/api/v1/admin/auth/me' ? fixedMeReply() : { status: 404, body: {} },
    );
    renderAz(<SessionGuard />);
    await flushPromises();
    expect(dialogOpen()).toBe(false);

    // 8 min remaining before the 10 min deadline is not yet the warning window: 7 min 55 s elapsed.
    await advance(7 * MINUTE + 55_000);
    expect(dialogOpen()).toBe(false);

    // 5 s later: 2 min remaining, which is the threshold (inclusive).
    await advance(5_000);
    expect(dialogOpen()).toBe(true);
    expect(screen.getByRole('heading', { name: 'Sessiyanın müddəti bitir' })).toBeTruthy();
    expect(screen.getByText(/təxminən 2 dəqiqə/)).toBeTruthy();
    expect(navigation.router.replace).not.toHaveBeenCalled();
  });

  // Regression for MG-088-D1: the component must not re-read /auth/me before the warning, because the
  // server slides the idle window on that call. An idle tab must still reach the warning at the threshold.
  it('shows the warning at the threshold when the server slides the idle window on each /me call', async () => {
    const fetchMock = stubFetch((_method, path) =>
      path === '/api/v1/admin/auth/me' ? slidingMeReply() : { status: 404, body: {} },
    );
    renderAz(<SessionGuard />);
    await flushPromises();
    await advance(8 * MINUTE);
    expect(dialogOpen()).toBe(true);
    const meCalls = fetchMock.mock.calls.filter(([input]) =>
      String(input).includes('/api/v1/admin/auth/me'),
    );
    expect(meCalls).toHaveLength(1);
  });

  it('redirects to sign-in with the current admin path when the deadline passes', async () => {
    stubFetch((_method, path) =>
      path === '/api/v1/admin/auth/me' ? fixedMeReply() : { status: 404, body: {} },
    );
    renderAz(<SessionGuard />);
    await flushPromises();

    await advance(10 * MINUTE);

    expect(navigation.router.replace).toHaveBeenCalledWith(
      '/admin/giris?next=%2Fadmin%2Fistifadeciler%3Ftab%3D1',
    );
    expect(navigation.router.refresh).toHaveBeenCalled();
  });
});
