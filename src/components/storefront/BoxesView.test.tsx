import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { renderAz } from '../../../tests/helpers/components';
import type { CardView } from '@/lib/storefront/cards';
import { BoxesView } from './BoxesView';

const crumbs = [
  { name: 'Ana səhifə', href: '/' },
  { name: 'Hədiyyə qutuları', href: '/hediyye-qutulari' },
];

const card = (over: Partial<CardView> = {}): CardView => ({
  id: '1',
  href: '/hediyye-qutulari/yol',
  name: 'Yol qutusu',
  brand: '4 məhsul',
  image: null,
  price: '129,00 ₼',
  compareAt: null,
  onSale: false,
  inStock: true,
  ageRestricted: false,
  ...over,
});

describe('BoxesView', () => {
  it('shows an honest empty state with a way back to the catalog', () => {
    renderAz(
      <BoxesView cards={[]} total={0} crumbs={crumbs} catalogHref="/kataloq" moreHref={null} />,
    );
    expect(screen.getByRole('heading', { level: 1, name: 'Hədiyyə qutuları' })).toBeTruthy();
    expect(screen.getByRole('heading', { level: 2, name: 'Qutular tezliklə' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Hədiyyələrə bax' }).getAttribute('href')).toBe(
      '/kataloq',
    );
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('renders cards with contents count, price and a text badge for unavailable boxes', () => {
    renderAz(
      <BoxesView
        cards={[
          card(),
          card({ id: '2', name: 'Bitmiş qutu', href: '/hediyye-qutulari/b', inStock: false }),
        ]}
        total={2}
        crumbs={crumbs}
        catalogHref="/kataloq"
        moreHref={null}
      />,
    );
    expect(screen.getByRole('link', { name: 'Yol qutusu' }).getAttribute('href')).toBe(
      '/hediyye-qutulari/yol',
    );
    expect(screen.getAllByText('4 məhsul')).toHaveLength(2);
    expect(screen.getAllByText('129,00 ₼')).toHaveLength(2);
    expect(screen.getByText('Stokda yoxdur')).toBeTruthy();
    expect(screen.queryByText('Qutular tezliklə')).toBeNull();
    expect(screen.queryByRole('link', { name: 'Daha çox göstər' })).toBeNull();
  });

  it('offers a plain link to load one more page when the list continues', () => {
    renderAz(
      <BoxesView
        cards={[card()]}
        total={30}
        crumbs={crumbs}
        catalogHref="/kataloq"
        moreHref="/hediyye-qutulari?pages=2"
      />,
    );
    expect(screen.getByRole('link', { name: 'Daha çox göstər' }).getAttribute('href')).toBe(
      '/hediyye-qutulari?pages=2',
    );
    expect(screen.getByRole('status').textContent).toBe('30 qutudan 1 göstərilir');
  });
});
