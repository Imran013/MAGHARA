import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { BrandDto } from '@/contracts/catalog-taxonomy';
import { BrandDialog } from '@/components/admin/catalog/BrandDialog';
import { flushPromises, problem, renderAz, stubFetch } from '../../helpers/components';

const brand: BrandDto = {
  id: 'b1',
  name: 'Nike',
  slug: 'nike',
  productCount: 3,
  version: 4,
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-02T00:00:00Z',
};

function setup(overrides: Partial<Parameters<typeof BrandDialog>[0]> = {}) {
  const props = {
    open: true,
    brand: null as BrandDto | null,
    canWrite: true,
    onClose: vi.fn(),
    onSaved: vi.fn(),
    onDelete: vi.fn(),
    ...overrides,
  };
  renderAz(<BrandDialog {...props} />);
  return props;
}

describe('BrandDialog', () => {
  it('shows an error summary and keeps focus flow for an empty name', async () => {
    const user = userEvent.setup();
    stubFetch(() => ({ status: 500 }));
    setup();
    await user.click(screen.getByRole('button', { name: 'Yadda saxla' }));
    const alert = screen.getByRole('alert');
    expect(within(alert).getByText('1 xəta var. Düzəldin və yenidən saxlayın.')).not.toBeNull();
    expect(screen.getByLabelText('Ad').getAttribute('aria-invalid')).toBe('true');
    await user.click(within(alert).getByRole('link', { name: 'Bu sahə boş ola bilməz.' }));
    expect(document.activeElement).toBe(screen.getByLabelText('Ad'));
  });

  it('creates a brand and maps name-taken to the name field with input kept', async () => {
    const user = userEvent.setup();
    const fetchMock = stubFetch((method) =>
      method === 'POST'
        ? {
            status: 409,
            body: {
              ...(problem('conflict') as object),
              errors: [{ pointer: '/name', code: 'name-taken' }],
            },
          }
        : { status: 500 },
    );
    const props = setup();
    await user.type(screen.getByLabelText('Ad'), 'Nike');
    await user.click(screen.getByRole('button', { name: 'Yadda saxla' }));
    await flushPromises();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(screen.getAllByText('Bu ad artıq mövcuddur.').length).toBeGreaterThan(0);
    expect((screen.getByLabelText('Ad') as HTMLInputElement).value).toBe('Nike');
    expect(props.onSaved).not.toHaveBeenCalled();
  });

  it('on 412 keeps typed input, reloads and offers to apply the changes against the new version', async () => {
    const user = userEvent.setup();
    const fresh = { ...brand, name: 'Nike Inc', version: 5 };
    const calls: string[] = [];
    stubFetch((method, _path, body) => {
      calls.push(`${method} ${JSON.stringify(body ?? null)}`);
      if (method === 'PATCH' && calls.filter((c) => c.startsWith('PATCH')).length === 1) {
        return { status: 412, body: problem('version-mismatch') };
      }
      if (method === 'GET') return { status: 200, body: fresh };
      return { status: 200, body: { ...fresh, slug: 'air' } };
    });
    const props = setup({ brand });
    await user.clear(screen.getByLabelText('Keçid (slug)'));
    await user.type(screen.getByLabelText('Keçid (slug)'), 'air');
    await user.click(screen.getByRole('button', { name: 'Yadda saxla' }));
    await flushPromises();

    expect((screen.getByLabelText('Keçid (slug)') as HTMLInputElement).value).toBe('air');
    expect(screen.getByText('Serverdə dəyişib: Nike Inc')).not.toBeNull();
    await user.click(screen.getByRole('button', { name: 'Dəyişikliklərimi tətbiq et' }));
    await flushPromises();
    expect(calls.at(-1)).toBe('PATCH {"slug":"air"}');
    expect(props.onSaved).toHaveBeenCalledOnce();
  });

  it('is read-only without catalog.write', () => {
    setup({ brand, canWrite: false });
    expect(screen.getByText(/Yalnız oxuma rejimi/)).not.toBeNull();
    expect((screen.getByLabelText('Ad') as HTMLInputElement).disabled).toBe(true);
    expect(screen.queryByRole('button', { name: 'Yadda saxla' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Sil' })).toBeNull();
  });

  it('asks before dropping edits and defaults to the safe button', async () => {
    const user = userEvent.setup();
    const props = setup({ brand });
    await user.type(screen.getByLabelText('Ad'), 'x');
    await user.click(screen.getByRole('button', { name: 'Ləğv et' }));
    expect(props.onClose).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Qal' }));
    await user.click(screen.getByRole('button', { name: 'Ataraq çıx' }));
    expect(props.onClose).toHaveBeenCalledOnce();
  });
});
