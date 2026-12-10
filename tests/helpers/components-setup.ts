import { cleanup } from '@testing-library/react';
import { afterEach, vi } from 'vitest';

// Setup for the `components` project (jsdom). Loaded before every component test file.

// next/navigation hooks read the shared fake in next-navigation.ts; tests set its fields per case.
vi.mock('next/navigation', async () => {
  const { navigation } = await import('./next-navigation');
  return {
    useRouter: () => navigation.router,
    usePathname: () => navigation.pathname,
    useSearchParams: () => navigation.params,
  };
});

// jsdom does not implement the modal <dialog> API that AdminDialog uses; this mirrors its observable
// behaviour (open attribute, close event) for tests only.
if (
  typeof HTMLDialogElement !== 'undefined' &&
  typeof HTMLDialogElement.prototype.showModal !== 'function'
) {
  HTMLDialogElement.prototype.showModal = function showModal() {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function close() {
    if (!this.hasAttribute('open')) return;
    this.removeAttribute('open');
    this.dispatchEvent(new Event('close'));
  };
}

afterEach(async () => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  const { resetNavigation } = await import('./next-navigation');
  resetNavigation();
});
