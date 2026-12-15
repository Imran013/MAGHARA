import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { AttributeDto } from '@/contracts/catalog-attributes';
import { AttributeEditor } from '@/components/admin/catalog/AttributeEditor';
import { flushPromises, problem, renderAz, stubFetch } from '../../helpers/components';

const attribute: AttributeDto = {
  id: 'a1',
  code: 'size',
  type: 'single_select',
  unit: null,
  isFilterable: true,
  isDiscovery: false,
  showOnPdp: true,
  isVariantAxis: true,
  position: 3,
  translations: { az: { name: 'Ölçü' }, en: null },
  options: [],
  version: 4,
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-02T00:00:00Z',
};

function setup(
  props: Partial<Parameters<typeof AttributeEditor>[0]> = {},
): ReturnType<typeof vi.fn>[] {
  const handlers = [vi.fn(), vi.fn(), vi.fn()];
  renderAz(
    <AttributeEditor
      attribute={null}
      canWrite
      layout="inline"
      onClose={handlers[0]!}
      onSaved={handlers[1]!}
      onDelete={handlers[2]!}
      {...props}
    />,
  );
  return handlers;
}

describe('AttributeEditor', () => {
  it('shows an error summary for an empty create form', async () => {
    const user = userEvent.setup();
    stubFetch(() => ({ status: 500 }));
    setup();
    await user.click(screen.getByRole('button', { name: 'Yadda saxla' }));
    const alert = screen.getByRole('alert');
    expect(within(alert).getByText('2 xəta var. Düzəldin və yenidən saxlayın.')).not.toBeNull();
    expect(screen.getByLabelText('Kod').getAttribute('aria-invalid')).toBe('true');
  });

  it('switching to Mətn unticks and disables filter, discovery and variant axis', async () => {
    const user = userEvent.setup();
    setup();
    await user.click(screen.getByLabelText('Filtrdə göstər'));
    await user.selectOptions(screen.getByLabelText('Tip'), 'text');
    const filter = screen.getByLabelText('Filtrdə göstər') as HTMLInputElement;
    expect(filter.checked).toBe(false);
    expect(filter.disabled).toBe(true);
    expect((screen.getByLabelText('Variant oxu') as HTMLInputElement).disabled).toBe(true);
    expect(screen.getByText('Uyğun olmayan seçimlər söndürüldü.')).not.toBeNull();
    expect(screen.queryByLabelText('Ölçü vahidi')).toBeNull();
  });

  it('shows the unit only for Rəqəm and sends it on create', async () => {
    const user = userEvent.setup();
    const fetchMock = stubFetch(() => ({ status: 201, body: attribute }));
    const [, onSaved] = setup();
    await user.type(screen.getByLabelText('Kod'), 'weight');
    await user.selectOptions(screen.getByLabelText('Tip'), 'number');
    await user.type(screen.getByLabelText('Ölçü vahidi'), 'kq');
    await user.type(document.getElementById('attr-az-name') as HTMLElement, 'Çəki');
    await user.click(screen.getByRole('button', { name: 'Yadda saxla' }));
    await flushPromises();
    const call = fetchMock.mock.calls.find(([, init]) => (init as RequestInit).method === 'POST');
    const body = JSON.parse((call?.[1] as RequestInit).body as string) as Record<string, unknown>;
    expect(body).toMatchObject({ code: 'weight', type: 'number', unit: 'kq' });
    expect(onSaved).toHaveBeenCalledOnce();
  });

  it('maps code-taken to the code field and keeps the input', async () => {
    const user = userEvent.setup();
    stubFetch(() => ({
      status: 409,
      body: {
        ...(problem('conflict') as object),
        errors: [{ pointer: '/body/code', code: 'code-taken' }],
      },
    }));
    setup();
    await user.type(screen.getByLabelText('Kod'), 'size');
    await user.type(document.getElementById('attr-az-name') as HTMLElement, 'Ölçü');
    await user.click(screen.getByRole('button', { name: 'Yadda saxla' }));
    await flushPromises();
    expect(screen.getAllByText('Bu kod artıq mövcuddur.').length).toBeGreaterThan(0);
    expect((screen.getByLabelText('Kod') as HTMLInputElement).value).toBe('size');
  });

  it('keeps typed input on 412 and offers the server version', async () => {
    const user = userEvent.setup();
    stubFetch((method) =>
      method === 'PATCH'
        ? { status: 412, body: problem('version-mismatch') }
        : { status: 200, body: { ...attribute, position: 9, version: 5 } },
    );
    setup({ attribute });
    await user.clear(screen.getByLabelText('Mövqe'));
    await user.type(screen.getByLabelText('Mövqe'), '1');
    await user.click(screen.getByRole('button', { name: 'Yadda saxla' }));
    await flushPromises();
    expect(screen.getByText(/başqa istifadəçi tərəfindən dəyişdirilib/)).not.toBeNull();
    expect((screen.getByLabelText('Mövqe') as HTMLInputElement).value).toBe('1');
    expect(screen.getByText('Serverdə dəyişib: 9')).not.toBeNull();
    await user.click(screen.getByRole('button', { name: 'Yeni versiyanı göstər' }));
    expect((screen.getByLabelText('Mövqe') as HTMLInputElement).value).toBe('9');
  });

  it('read-only mode disables every control and offers no save or delete', () => {
    setup({ attribute, canWrite: false });
    expect(screen.getByText(/Yalnız oxuma rejimi/)).not.toBeNull();
    expect((screen.getByLabelText('Tip') as HTMLSelectElement).disabled).toBe(true);
    expect((screen.getByLabelText('Mövqe') as HTMLInputElement).disabled).toBe(true);
    expect(screen.queryByRole('button', { name: 'Yadda saxla' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Sil' })).toBeNull();
  });

  it('locks the type when the attribute has options', () => {
    setup({
      attribute: {
        ...attribute,
        options: [
          { id: 'o', code: 's', position: 0, translations: { az: { label: 'S' }, en: null } },
        ],
      },
    });
    expect((screen.getByLabelText('Tip') as HTMLSelectElement).disabled).toBe(true);
    expect(screen.getByText('Tip dəyişdirilə bilməz: bu atributun seçimləri var.')).not.toBeNull();
  });
});
