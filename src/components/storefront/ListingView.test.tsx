import { screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderAz } from '../../../tests/helpers/components';
import { parseListingParams } from '@/lib/storefront/params';
import { ListingView, type ListingViewProps } from './ListingView';

// MG-137 QA: the error state (catalog data could not be loaded) had no coverage.
const base = (over: Partial<ListingViewProps>): ListingViewProps => ({
  state: parseListingParams({ sort: 'price-desc', brand: ['e2e-alfa'] }),
  basePath: '/kataloq/e2e-cuzdanlar',
  crumbs: [
    { name: 'Ana səhifə', href: '/' },
    { name: 'E2E Cüzdanlar', href: '/kataloq/e2e-cuzdanlar' },
  ],
  title: 'E2E Cüzdanlar',
  lead: null,
  subcategories: [],
  popular: [],
  data: null,
  ...over,
});

describe('ListingView error state', () => {
  beforeEach(() => {
    vi.stubGlobal('matchMedia', () => ({
      matches: false,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }));
  });

  it('announces the failure, hides toolbar/filters and retries the same URL state', () => {
    renderAz(<ListingView {...base({})} />);
    const alert = screen.getByRole('alert');
    expect(alert.textContent).toContain('Məhsulları yükləmək mümkün olmadı.');
    const retry = screen.getByRole('link', { name: 'Yenidən cəhd et' });
    expect(retry.getAttribute('href')).toBe(
      '/kataloq/e2e-cuzdanlar?sort=price-desc&brand=e2e-alfa',
    );
    expect(screen.getByRole('heading', { level: 1, name: 'E2E Cüzdanlar' })).toBeTruthy();
    expect(screen.queryByRole('status')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Filtrlər' })).toBeNull();
    expect(screen.queryByText('0 məhsul')).toBeNull();
  });

  it('shows no error alert when data loaded', () => {
    renderAz(
      <ListingView
        {...base({
          data: { cards: [], total: 0, pages: 0, brands: [], rangeMin: null, rangeMax: null },
        })}
      />,
    );
    expect(screen.queryByText('Məhsulları yükləmək mümkün olmadı.')).toBeNull();
  });
});
