import { vi } from 'vitest';

/** Fake state behind the mocked `next/navigation` hooks (wired in components-setup.ts). */
export const navigation = {
  pathname: '/admin/istifadeciler',
  params: new URLSearchParams(),
  router: {
    push: vi.fn(),
    replace: vi.fn(),
    refresh: vi.fn(),
    back: vi.fn(),
    forward: vi.fn(),
    prefetch: vi.fn(),
  },
};

export function resetNavigation(): void {
  navigation.pathname = '/admin/istifadeciler';
  navigation.params = new URLSearchParams();
  for (const fn of Object.values(navigation.router)) fn.mockReset();
}
