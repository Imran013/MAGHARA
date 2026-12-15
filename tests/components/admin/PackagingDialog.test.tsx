import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { PackagingDto } from '@/lib/packaging/contract';
import { PackagingDialog } from '@/components/admin/packaging/PackagingDialog';
import { flushPromises, problem, renderAz, stubFetch } from '../../helpers/components';

const item: PackagingDto = {
  id: 'p1',
  sku: 'BOX-S',
  capacitySlots: 4,
  priceMinor: 1250,
  status: 'active',
  builderVisible: false,
  position: 0,
  primaryMediaId: null,
  mediaIds: [],
  translations: { az: { name: 'Kiçik qutu', description: null }, en: null },
  stock: { itemId: 'i1', onHand: 10, reserved: 2, available: 8 },
  version: 3,
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-02T00:00:00Z',
};

function setup(overrides: Partial<Parameters<typeof PackagingDialog>[0]> = {}) {
  const props = {
    open: true,
    packaging: null as PackagingDto | null,
    canWrite: true,
    canSeeStock: true,
    onClose: vi.fn(),
    onSaved: vi.fn(),
    onDelete: vi.fn(),
    ...overrides,
  };
  renderAz(<PackagingDialog {...props} />);
  return props;
}

describe('PackagingDialog', () => {
  it('shows an error summary for an empty form', async () => {
    const user = userEvent.setup();
    stubFetch(() => ({ status: 500 }));
    setup();
    await user.click(screen.getByRole('button', { name: 'Yadda saxla' }));
    const alert = screen.getByRole('alert');
    expect(within(alert).getByText('4 xəta var. Düzəldin və yenidən saxlayın.')).not.toBeNull();
    expect(screen.getByLabelText('SKU').getAttribute('aria-invalid')).toBe('true');
  });

  it('maps sku-taken from the server to the SKU field and keeps the input', async () => {
    const user = userEvent.setup();
    stubFetch((method) =>
      method === 'POST'
        ? {
            status: 409,
            body: {
              ...(problem('conflict') as object),
              errors: [{ pointer: '/body/sku', code: 'sku-taken' }],
            },
          }
        : { status: 500 },
    );
    const props = setup();
    await user.type(screen.getByLabelText('SKU'), 'BOX-S');
    await user.type(document.getElementById('pkg-az-name') as HTMLElement, 'Kiçik');
    await user.type(screen.getByLabelText('Tutum (yuva sayı)'), '4');
    await user.type(screen.getByLabelText('Qiymət (AZN)'), '12,5');
    await user.click(screen.getByRole('button', { name: 'Yadda saxla' }));
    await flushPromises();
    expect(screen.getAllByText('Bu SKU artıq istifadə olunur.').length).toBeGreaterThan(0);
    expect((screen.getByLabelText('SKU') as HTMLInputElement).value).toBe('BOX-S');
    expect(props.onSaved).not.toHaveBeenCalled();
  });

  it('sends If-Match with only the changed field on edit', async () => {
    const user = userEvent.setup();
    const fetchMock = stubFetch(() => ({ status: 200, body: { ...item, priceMinor: 2000 } }));
    const props = setup({ packaging: item });
    const price = screen.getByLabelText('Qiymət (AZN)');
    await user.clear(price);
    await user.type(price, '20');
    await user.click(screen.getByRole('button', { name: 'Yadda saxla' }));
    await flushPromises();
    const [, init] = fetchMock.mock.calls.find(([, i]) => i?.method === 'PATCH') ?? [];
    expect(JSON.parse(init.body as string)).toEqual({ priceMinor: 2000 });
    expect(new Headers(init.headers).get('If-Match')).toContain('3');
    expect(props.onSaved).toHaveBeenCalled();
  });

  it('is read-only without catalog.write and links to the inventory screen', () => {
    setup({ packaging: item, canWrite: false });
    expect(screen.getByText(/Yalnız oxuma rejimi/)).not.toBeNull();
    expect((screen.getByLabelText('SKU') as HTMLInputElement).disabled).toBe(true);
    expect(screen.queryByRole('button', { name: 'Yadda saxla' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Sil' })).toBeNull();
    const link = screen.getByRole('link', { name: 'Stoku stok ekranında düzəlt' });
    expect(link.getAttribute('href')).toBe('/admin/stok?q=BOX-S');
  });

  it('disables the builder flag unless the status is active', async () => {
    const user = userEvent.setup();
    setup({ packaging: item });
    const box = screen.getByLabelText('Konstruktorda göstər') as HTMLInputElement;
    expect(box.disabled).toBe(false);
    await user.selectOptions(screen.getByLabelText('Status'), 'archived');
    expect(box.disabled).toBe(true);
    expect(box.checked).toBe(false);
  });
});
