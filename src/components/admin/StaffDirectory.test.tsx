import { fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { navigation } from '../../../tests/helpers/next-navigation';
import { flushPromises, renderAz, stubFetch } from '../../../tests/helpers/components';
import { StaffDirectory } from './StaffDirectory';

const SEARCH_LABEL = 'Ad və ya e-poçt ilə axtar';

function pushedUrl(): URL {
  const first = navigation.router.push.mock.calls[0]?.[0] as string;
  return new URL(first, 'https://admin.magara.example');
}

describe('StaffDirectory search', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    stubFetch((_method, path) =>
      path === '/api/v1/admin/staff'
        ? { status: 200, body: { items: [], nextCursor: null } }
        : { status: 200, body: { items: [] } },
    );
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('applies q to the URL only after 300 ms of quiet and clears the cursor, keeping other filters', async () => {
    // Real app: the URL and useSearchParams agree; applySearch reads window.location, so mirror both.
    window.history.replaceState(null, '', '/admin/istifadeciler?status=active&cursor=abc123');
    navigation.params = new URLSearchParams('status=active&cursor=abc123');

    renderAz(<StaffDirectory canManage={false} />);
    await flushPromises();

    const input = screen.getByRole('searchbox', { name: SEARCH_LABEL });
    fireEvent.change(input, { target: { value: 'a' } });
    vi.advanceTimersByTime(200);
    fireEvent.change(input, { target: { value: 'al' } });

    // Debounce restarts on each keystroke: 299 ms after the last one is still too early.
    vi.advanceTimersByTime(299);
    expect(navigation.router.push).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1);
    expect(navigation.router.push).toHaveBeenCalledTimes(1);

    const url = pushedUrl();
    expect(url.pathname).toBe('/admin/istifadeciler');
    expect(url.searchParams.get('q')).toBe('al');
    expect(url.searchParams.get('status')).toBe('active');
    expect(url.searchParams.has('cursor')).toBe(false);
  });
});
