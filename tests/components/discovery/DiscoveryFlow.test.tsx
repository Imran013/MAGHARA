import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { useSyncExternalStore } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DiscoveryFlow } from '@/components/discovery/DiscoveryFlow';
import type { PublicDiscoveryStep } from '@/contracts/discovery';
import { parseState, stateSearch } from '@/lib/discovery/url';
import { renderAz, stubFetch } from '../../helpers/components';

// Like Next: useSearchParams follows native pushState / replaceState / popstate.
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());
vi.mock('next/navigation', () => ({
  useSearchParams: () => {
    const search = useSyncExternalStore(
      (l) => {
        listeners.add(l);
        window.addEventListener('popstate', l);
        return () => {
          listeners.delete(l);
          window.removeEventListener('popstate', l);
        };
      },
      () => window.location.search,
    );
    return new URLSearchParams(search);
  },
  usePathname: () => '/hediyye-tap',
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));

const step = (
  id: string,
  selection: 'single' | 'multi',
  skippable: boolean,
): PublicDiscoveryStep => ({
  id,
  type: 'category_set',
  selection,
  skippable,
  title: `Sual ${id}`,
  helperText: null,
  options: ['a', 'b'].map((o) => ({ id: `${id}-${o}`, label: `Seçim ${id}-${o}`, image: null })),
});
const STEPS = [step('1', 'single', false), step('2', 'multi', true)];

const reply = (over: Record<string, unknown> = {}) => ({
  status: 200,
  body: {
    items: [],
    nextCursor: null,
    relaxedStepIds: [],
    appliedFilters: {},
    total: 0,
    stepCounts: [],
    ...over,
  },
});

const view = () => renderAz(<DiscoveryFlow locale="az" steps={STEPS} catalogHref="/kataloq" />);
const h1 = () => screen.getByRole('heading', { level: 1 });
const button = (name: string) => screen.getByRole('button', { name });

beforeEach(() => {
  window.history.replaceState(null, '', '/hediyye-tap');
  window.scrollTo = vi.fn();
  for (const name of ['pushState', 'replaceState'] as const) {
    const original = History.prototype[name];
    vi.spyOn(window.history, name).mockImplementation((...args) => {
      original.apply(window.history, args);
      queueMicrotask(() => act(notify));
    });
  }
});

describe('discovery URL state', () => {
  it('drops unknown ids, keeps one per single step and round-trips', () => {
    const q = new URLSearchParams('step=result&option=1-b&option=1-a&option=x&relax=false');
    const state = parseState(STEPS, q);
    expect(state).toEqual({ view: 'result', ids: ['1-a'], relax: false });
    expect(stateSearch(state)).toBe('?step=result&option=1-a&relax=false');
    expect(parseState(STEPS, new URLSearchParams('step=99')).view).toBe(1);
    expect(stateSearch({ view: 0, ids: [], relax: true })).toBe('');
  });
});

describe('DiscoveryFlow', () => {
  it('blocks a required step, moves focus, skips and returns with answers kept', async () => {
    stubFetch(() => reply({ total: 7 }));
    view();
    expect(h1().textContent).toBe('Sual 1');
    expect(button('Davam et').getAttribute('aria-disabled')).toBe('true');
    expect(screen.queryByRole('button', { name: 'Keç' })).toBeNull();
    fireEvent.click(button('Davam et'));
    expect(h1().textContent).toBe('Sual 1');

    fireEvent.click(screen.getByRole('radio', { name: 'Seçim 1-a' }));
    await screen.findByText('Seçimlərinizə uyğun nəticə: 7');
    fireEvent.click(button('Davam et'));
    await waitFor(() => expect(h1().textContent).toBe('Sual 2'));
    expect(document.activeElement).toBe(h1());
    expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('2');
    expect(screen.getAllByRole('checkbox')).toHaveLength(2);

    act(() => window.history.back());
    await waitFor(() => expect(h1().textContent).toBe('Sual 1'));
    expect(screen.getByRole<HTMLInputElement>('radio', { name: 'Seçim 1-a' }).checked).toBe(true);
  });

  it('shows relaxation with undo, then the zero state', async () => {
    const fetchMock = vi.fn(async (input: string) => {
      const relaxed = !input.includes('relax=false');
      const body = reply(
        relaxed
          ? {
              relaxedStepIds: ['2'],
              total: 1,
              items: [
                {
                  id: 'p',
                  slug: 'p',
                  kind: 'standard',
                  name: 'Kisə',
                  brand: null,
                  priceFrom: { amountMinor: 1000 },
                  priceTo: { amountMinor: 1000 },
                  compareAt: null,
                  image: null,
                  inStock: true,
                  ageRestricted: false,
                },
              ],
            }
          : {},
      ).body;
      return { ok: true, status: 200, json: async () => body };
    });
    vi.stubGlobal('fetch', fetchMock);
    window.history.replaceState(null, '', '?step=result&option=1-a&option=2-b');
    view();
    expect((await screen.findByRole('alert')).textContent).toContain('“Sual 2” meyarını');
    expect(screen.getByRole('link', { name: 'Kisə' }).getAttribute('href')).toBe('/mehsul/p');

    fireEvent.click(button('Geri qaytar'));
    await screen.findByText('Bu seçimlərə uyğun məhsul yoxdur.');
    expect(window.location.search).toContain('relax=false');

    fireEvent.click(button('Cavabı sil: Seçim 2-b'));
    await waitFor(() => expect(window.location.search).toBe('?step=result&option=1-a'));
  });

  it('offers retry after a failed request and states an unavailable flow', async () => {
    let status = 500;
    stubFetch(() => (status === 200 ? reply() : { status }));
    window.history.replaceState(null, '', '?step=result');
    const { unmount } = view();
    await screen.findByText('Nəticələri yükləmək alınmadı.');
    status = 200;
    fireEvent.click(button('Yenidən cəhd et'));
    await screen.findByText('Bu seçimlərə uyğun məhsul yoxdur.');
    unmount();
    renderAz(<DiscoveryFlow locale="az" steps={[]} catalogHref="/kataloq" />);
    expect(h1().textContent).toBe('Hədiyyə tap hazırda əlçatan deyil');
  });
});
