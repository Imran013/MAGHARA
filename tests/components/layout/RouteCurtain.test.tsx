import { act, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextIntlClientProvider } from 'next-intl';
import { renderAz } from '../../helpers/components';
import messages from '@/messages/az.json';
import { RouteCurtain } from '@/components/layout/RouteCurtain';
import { ROUTE_EVENT } from '@/components/layout/routeEvent';
import { onRouterTransitionStart } from '../../../src/instrumentation-client';

let pathname = '/';
vi.mock('next/navigation', () => ({ usePathname: () => pathname }));

function stubMedia(reduced: boolean) {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: reduced && query.includes('reduce'),
    media: query,
  }));
}
const root = () => document.querySelector<HTMLElement>('[data-state]')!;
const push = (to: string, type: 'push' | 'traverse' = 'push') =>
  act(() => {
    window.dispatchEvent(new CustomEvent(ROUTE_EVENT, { detail: { type, to } }));
  });
const tick = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

describe('RouteCurtain', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    pathname = '/';
    stubMedia(false);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('is aria-hidden, idle on load and has an always-mounted empty status region', () => {
    renderAz(<RouteCurtain />);
    expect(root().dataset['state']).toBe('idle');
    expect(root().getAttribute('aria-hidden')).toBe('true');
    expect(screen.getAllByRole('status')[0]!.textContent).toBe('');
  });

  it('closes on push, keeps covering until 720ms after closing began, then opens and returns to idle', async () => {
    const view = renderAz(<RouteCurtain />);
    push('/kataloq');
    expect(root().dataset['state']).toBe('closing');
    await tick(50);
    pathname = '/kataloq';
    view.rerender(
      <NextIntlClientProvider locale="az" messages={messages}>
        <RouteCurtain />
      </NextIntlClientProvider>,
    );
    await tick(100);
    expect(root().dataset['state']).toBe('closing');
    await tick(500);
    expect(root().dataset['state']).toBe('closing');
    await tick(100);
    expect(root().dataset['state']).toBe('opening');
    await tick(900);
    expect(root().dataset['state']).toBe('idle');
  });

  it('opens at the 1200ms cap and announces a slow page; clears on commit', async () => {
    const view = renderAz(<RouteCurtain />);
    push('/kataloq');
    await tick(1200);
    expect(root().dataset['state']).toBe('opening');
    expect(screen.getAllByRole('status')[0]!.textContent).toBe('Səhifə yüklənir…');
    pathname = '/kataloq';
    view.rerender(
      <NextIntlClientProvider locale="az" messages={messages}>
        <RouteCurtain />
      </NextIntlClientProvider>,
    );
    await tick(0);
    expect(screen.getAllByRole('status')[0]!.textContent).toBe('');
  });

  it('a second push while closing does not extend the cap', async () => {
    renderAz(<RouteCurtain />);
    push('/kataloq');
    await tick(800);
    push('/hediyye-tap');
    await tick(400);
    expect(root().dataset['state']).toBe('opening');
  });

  it('Escape and Tab open at once; traverse resets without a phase', async () => {
    renderAz(<RouteCurtain />);
    push('/kataloq');
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    });
    expect(root().dataset['state']).toBe('opening');
    push('/kataloq');
    expect(root().dataset['state']).toBe('closing');
    push('/', 'traverse');
    expect(root().dataset['state']).toBe('idle');
  });

  it('a push back to the current pathname opens at once', () => {
    renderAz(<RouteCurtain />);
    push('/kataloq');
    push('/');
    expect(root().dataset['state']).toBe('opening');
  });

  it('reduced motion: no overlay, but the slow-page status still appears', async () => {
    stubMedia(true);
    renderAz(<RouteCurtain />);
    push('/kataloq');
    expect(root().dataset['state']).toBe('idle');
    await tick(1200);
    expect(screen.getAllByRole('status')[0]!.textContent).toBe('Səhifə yüklənir…');
    await tick(10_000);
    expect(screen.getAllByRole('status')[0]!.textContent).toBe('');
  });
});

describe('onRouterTransitionStart', () => {
  it('forwards push and traverse, ignores replace and other origins', () => {
    const seen: unknown[] = [];
    const listener = (e: Event) => seen.push((e as CustomEvent).detail);
    window.addEventListener(ROUTE_EVENT, listener);
    onRouterTransitionStart('/kataloq?x=1#a', 'push');
    onRouterTransitionStart('/kataloq', 'replace');
    onRouterTransitionStart('https://example.com/x', 'push');
    onRouterTransitionStart('/en', 'traverse');
    window.removeEventListener(ROUTE_EVENT, listener);
    expect(seen).toEqual([
      { type: 'push', to: '/kataloq' },
      { type: 'traverse', to: '/en' },
    ]);
  });
});
