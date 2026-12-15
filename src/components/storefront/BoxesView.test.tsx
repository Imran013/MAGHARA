import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { renderAz } from '../../../tests/helpers/components';
import { BoxesView } from './BoxesView';

const crumbs = [
  { name: 'Ana səhifə', href: '/' },
  { name: 'Hədiyyə qutuları', href: '/hediyye-qutulari' },
];

describe('BoxesView', () => {
  it('shows an honest empty state with a way back to the catalog', () => {
    renderAz(<BoxesView boxes={[]} crumbs={crumbs} catalogHref="/kataloq" />);
    expect(screen.getByRole('heading', { level: 1, name: 'Hədiyyə qutuları' })).toBeTruthy();
    expect(screen.getByRole('heading', { level: 2, name: 'Qutular tezliklə' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Hədiyyələrə bax' }).getAttribute('href')).toBe(
      '/kataloq',
    );
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('renders the box list slot when boxes are provided', () => {
    renderAz(
      <BoxesView
        boxes={[
          {
            id: '1',
            name: 'Yol qutusu',
            href: '/hediyye-qutulari/yol',
            itemCount: 4,
            price: '129,00 ₼',
          },
        ]}
        crumbs={crumbs}
        catalogHref="/kataloq"
      />,
    );
    expect(screen.getByRole('link', { name: /Yol qutusu/ }).getAttribute('href')).toBe(
      '/hediyye-qutulari/yol',
    );
    expect(screen.queryByText('Qutular tezliklə')).toBeNull();
  });
});
