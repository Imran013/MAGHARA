import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ComponentsEditor } from '@/components/admin/giftboxes/ComponentsEditor';
import type { BoxErrors, ComponentDraft } from '@/components/admin/giftboxes/giftbox-form';
import { flushPromises, renderAz, stubFetch } from '../../helpers/components';

const VARIANT = '11111111-1111-4111-8111-111111111111';

const existing: ComponentDraft = {
  variantId: 'v-old',
  quantity: '2',
  sku: 'OLD-1',
  name: 'Köhnə məhsul',
  productStatus: 'draft',
  available: 3,
};

function Harness({
  start = [],
  capacity = 4,
  disabled = false,
  errors = {},
}: {
  start?: ComponentDraft[];
  capacity?: number | null;
  disabled?: boolean;
  errors?: BoxErrors;
}) {
  const [components, setComponents] = useState<ComponentDraft[]>(start);
  return (
    <ComponentsEditor
      components={components}
      capacity={capacity}
      disabled={disabled}
      errors={errors}
      errorText={(key) => (errors[key] ? 'Say 1 ilə 100 arasında tam ədəd olmalıdır.' : undefined)}
      onChange={setComponents}
    />
  );
}

function stubProducts() {
  stubFetch((_method, path) => {
    if (path === '/api/v1/admin/products') {
      return {
        status: 200,
        body: {
          items: [{ id: 'p1', kind: 'standard', status: 'published', name: 'Şokolad' }],
          nextCursor: null,
        },
      };
    }
    return {
      status: 200,
      body: {
        id: 'p1',
        status: 'published',
        translations: { az: { name: 'Şokolad' }, en: null },
        variants: [
          {
            id: VARIANT,
            sku: 'CHOC-1',
            priceMinor: 900,
            status: 'active',
            inventory: { available: 7 },
          },
          { id: 'v-off', sku: 'CHOC-OFF', priceMinor: 900, status: 'inactive', inventory: null },
        ],
      },
    };
  });
}

afterEach(() => vi.unstubAllGlobals());

describe('ComponentsEditor', () => {
  it('shows an empty hint and the capacity line', () => {
    renderAz(<Harness />);
    expect(screen.getByText(/Qutuda hələ məhsul yoxdur/)).not.toBeNull();
    expect(screen.getByText('Qutuda 0 ədəd var, qablaşdırmada 4 yuva var.')).not.toBeNull();
  });

  it('warns, without blocking, when the pieces exceed the packaging slots', () => {
    renderAz(<Harness start={[{ ...existing, quantity: '6' }]} />);
    expect(screen.getByText(/qablaşdırmada yalnız 4 yuva var/)).not.toBeNull();
  });

  it('adds an active variant once and announces it', async () => {
    stubProducts();
    const user = userEvent.setup();
    renderAz(<Harness />);
    await user.click(screen.getByRole('button', { name: 'Məhsul əlavə et' }));
    await flushPromises();
    const dialog = screen.getByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: /Şokolad/ }));
    await flushPromises();
    expect(within(dialog).queryByText('CHOC-OFF')).toBeNull();
    await user.click(within(dialog).getByRole('button', { name: 'Əlavə et: CHOC-1' }));
    const added = within(dialog).getByRole('button', { name: 'Əlavə olunub: CHOC-1' });
    expect((added as HTMLButtonElement).disabled).toBe(true);
    expect(within(dialog).getByText('Şokolad qutuya əlavə olundu.')).not.toBeNull();
    await user.click(within(dialog).getByRole('button', { name: 'Hazırdır' }));
    expect(screen.getAllByText('CHOC-1').length).toBeGreaterThan(0);
    expect(screen.getByLabelText('Şokolad sayı')).toHaveProperty('value', '1');
  });

  it('edits the quantity and removes a row, moving focus to the add button', async () => {
    const user = userEvent.setup();
    renderAz(<Harness start={[existing]} />);
    expect(screen.getByText('Qaralama')).not.toBeNull();
    const qty = screen.getByLabelText('Köhnə məhsul sayı');
    await user.clear(qty);
    await user.type(qty, '3');
    expect(screen.getByText('Qutuda 3 ədəd var, qablaşdırmada 4 yuva var.')).not.toBeNull();
    await user.click(screen.getByRole('button', { name: 'Çıxar: Köhnə məhsul' }));
    expect(screen.queryByText('OLD-1')).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Məhsul əlavə et' }));
  });

  it('shows the quantity error on the field', () => {
    renderAz(<Harness start={[existing]} errors={{ 'qty:v-old': 'quantity' }} />);
    const qty = screen.getByLabelText('Köhnə məhsul sayı');
    expect(qty.getAttribute('aria-invalid')).toBe('true');
    expect(qty.getAttribute('aria-describedby')).toBe('box-qty-v-old-error');
  });

  it('is read-only without write access', () => {
    renderAz(<Harness start={[existing]} disabled />);
    expect(screen.queryByRole('button', { name: 'Məhsul əlavə et' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Çıxar/ })).toBeNull();
    expect((screen.getByLabelText('Köhnə məhsul sayı') as HTMLInputElement).disabled).toBe(true);
  });
});
