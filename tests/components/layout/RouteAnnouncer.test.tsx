import { act, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RouteAnnouncer } from '@/components/layout/RouteAnnouncer';
import { ROUTE_EVENT } from '@/components/layout/routeEvent';

let pathname = '/';
vi.mock('next/navigation', () => ({ usePathname: () => pathname }));

const region = () => document.querySelector<HTMLElement>('[data-route-announcer]')!;

function page() {
  document.body.innerHTML = '<main id="main"><h1>Yeni</h1></main>';
}
function route(type: 'push' | 'traverse') {
  act(() => {
    window.dispatchEvent(new CustomEvent(ROUTE_EVENT, { detail: { type, to: '/b' } }));
  });
}

describe('RouteAnnouncer', () => {
  let scroll: ReturnType<typeof vi.fn>;
  beforeEach(() => {
    vi.useFakeTimers();
    pathname = '/';
    page();
    scroll = vi.fn();
    vi.stubGlobal('scrollTo', scroll);
    document.title = 'Yeni | MAĞARA';
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  function mount() {
    const view = render(<RouteAnnouncer />, {
      container: document.body.appendChild(document.createElement('div')),
    });
    return view;
  }

  it('is an always-mounted polite status region, empty on first load, no focus change', () => {
    mount();
    expect(region().getAttribute('role')).toBe('status');
    expect(region().getAttribute('aria-live')).toBe('polite');
    expect(region().textContent).toBe('');
    expect(document.activeElement).toBe(document.body);
    expect(scroll).not.toHaveBeenCalled();
  });

  it('on push: scrolls to top, focuses the h1 immediately, announces the title', async () => {
    const view = mount();
    route('push');
    pathname = '/b';
    view.rerender(<RouteAnnouncer />);
    const h1 = document.querySelector('h1')!;
    expect(scroll).toHaveBeenCalledWith(0, 0);
    expect(document.activeElement).toBe(h1);
    expect(h1.getAttribute('tabindex')).toBe('-1');
    expect(region().textContent).toBe('');
    await act(() => vi.advanceTimersByTimeAsync(200));
    expect(region().textContent).toBe('Yeni | MAĞARA');
  });

  it('on traverse: keeps scroll, still moves focus and announces', async () => {
    const view = mount();
    route('traverse');
    pathname = '/b';
    view.rerender(<RouteAnnouncer />);
    expect(scroll).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(document.querySelector('h1'));
    await act(() => vi.advanceTimersByTimeAsync(200));
    expect(region().textContent).toBe('Yeni | MAĞARA');
  });

  it('falls back to main when there is no h1', () => {
    document.body.innerHTML = '<main id="main">x</main>';
    const view = mount();
    route('push');
    pathname = '/b';
    view.rerender(<RouteAnnouncer />);
    expect(document.activeElement).toBe(document.querySelector('main'));
  });
});
