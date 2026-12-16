import { fireEvent, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { renderAz } from '../../helpers/components';
import { CapacityMeter, PriceRows } from '@/components/box-builder/BuilderSummary';
import type { BuilderCtx } from '@/components/box-builder/ctx';
import { SelectedList } from '@/components/box-builder/SelectedList';
import { EMPTY_DRAFT } from '@/lib/box-builder-ui/draft';
import { mapErrors } from '@/lib/box-builder-ui/errors';
import { formatMinor } from '@/lib/box-builder-ui/format';

const A = '11111111-1111-4111-8111-111111111111';

const ctx = (over: Partial<BuilderCtx> = {}): BuilderCtx => ({
  locale: 'az',
  draft: {
    ...EMPTY_DRAFT,
    items: [
      { variantId: A, quantity: 3, name: 'Kisə', variantLabel: null, image: null, lang: 'az' },
    ],
  },
  dispatch: vi.fn(),
  packaging: null,
  capacity: 2,
  used: 3,
  validation: { phase: 'ready', result: null, variants: [], answered: null },
  errors: [],
  fmt: (m) => formatMinor(m, 'az'),
  announce: vi.fn(),
  goToStep: vi.fn(),
  errorText: (e) => `xəta:${e.key}`,
  boxesHref: '/hediyye-qutulari',
  ...over,
});

describe('capacity and price', () => {
  it('states over capacity in text and in the meter value', () => {
    renderAz(<CapacityMeter ctx={ctx()} />);
    const meter = screen.getByRole('meter');
    expect(meter.getAttribute('aria-valuetext')).toBe('3 / 2 yer istifadə olunub');
    expect(screen.getByText('Qutuya 3 yer lazımdır, tutum 2')).toBeTruthy();
  });

  it('shows a dash, never 0, without a server price', () => {
    renderAz(<PriceRows ctx={ctx()} />);
    expect(screen.getAllByText('—')).toHaveLength(3);
    expect(screen.getByText('qiymət yoxdur')).toBeTruthy();
  });
});

describe('selected list errors', () => {
  it('links a row error to the row buttons and offers the fix', () => {
    const dispatch = vi.fn();
    const errors = mapErrors([{ path: '/items/0', code: 'insufficient-stock', available: 1 }], [A]);
    renderAz(<SelectedList ctx={ctx({ errors, dispatch })} />);
    const remove = screen.getByRole('button', { name: 'Sil: Kisə' });
    const id = remove.getAttribute('aria-describedby') ?? '';
    expect(document.getElementById(id)?.textContent).toContain('xəta:insufficientStock');
    fireEvent.click(screen.getByRole('button', { name: 'Say: 1' }));
    expect(dispatch).toHaveBeenCalledWith({ type: 'quantity', variantId: A, quantity: 1 });
  });
});
