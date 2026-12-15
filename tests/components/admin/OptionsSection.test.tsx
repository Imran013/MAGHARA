import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { AttributeDto, AttributeOptionDto } from '@/contracts/catalog-attributes';
import { AttributeEditor } from '@/components/admin/catalog/AttributeEditor';
import { flushPromises, problem, renderAz, stubFetch } from '../../helpers/components';

const option = (id: string, label: string, position: number): AttributeOptionDto => ({
  id,
  code: label.toLowerCase(),
  position,
  translations: { az: { label }, en: null },
});

const attribute: AttributeDto = {
  id: 'a1',
  code: 'size',
  type: 'single_select',
  unit: null,
  isFilterable: true,
  isDiscovery: false,
  showOnPdp: true,
  isVariantAxis: false,
  position: 0,
  translations: { az: { name: 'Ölçü' }, en: null },
  options: [option('o1', 'S', 0), option('o2', 'M', 1), option('o3', 'L', 2)],
  version: 4,
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-02T00:00:00Z',
};

function setup(props: Partial<Parameters<typeof AttributeEditor>[0]> = {}) {
  const onOptionsChanged = vi.fn();
  renderAz(
    <AttributeEditor
      attribute={attribute}
      canWrite
      layout="inline"
      onClose={vi.fn()}
      onSaved={vi.fn()}
      onDelete={vi.fn()}
      onOptionsChanged={onOptionsChanged}
      {...props}
    />,
  );
  return { onOptionsChanged };
}

const calls = (mock: ReturnType<typeof vi.fn>) =>
  mock.mock.calls.map(([url, init]) => ({
    url: url as string,
    method: (init as RequestInit).method,
    ifMatch: ((init as RequestInit).headers as Record<string, string>)['if-match'],
    body: (init as RequestInit).body as string | undefined,
  }));

const codeInput = () => screen.getByLabelText('Kod', { selector: '#option-code' });
const saveInDialog = (user: ReturnType<typeof userEvent.setup>) =>
  user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Yadda saxla' }));

describe('OptionsSection', () => {
  it('shows a note for non-select attributes', () => {
    setup({ attribute: { ...attribute, type: 'text', options: [] } });
    expect(screen.getByText('Bu tipin seçimləri yoxdur.')).not.toBeNull();
  });

  it('asks to save a new attribute first', () => {
    setup({ attribute: null });
    expect(
      screen.getByText('Seçimləri əlavə etmək üçün əvvəlcə atributu saxlayın.'),
    ).not.toBeNull();
  });

  it('shows the empty state with the add button', () => {
    setup({ attribute: { ...attribute, options: [] } });
    expect(screen.getByText('Hələ seçim yoxdur.')).not.toBeNull();
    expect(screen.getByRole('button', { name: 'Seçim əlavə et' })).not.toBeNull();
  });

  it('prefills the code, adds an option and sends the attribute version', async () => {
    const user = userEvent.setup();
    const added = option('o4', 'XL', 3);
    const next = { ...attribute, version: 5, options: [...attribute.options, added] };
    const fetchMock = stubFetch(() => ({ status: 201, body: next }));
    const { onOptionsChanged } = setup();
    await user.click(screen.getByRole('button', { name: 'Seçim əlavə et' }));
    await user.type(document.getElementById('option-az-name') as HTMLElement, 'Çox böyük');
    expect((codeInput() as HTMLInputElement).value).toBe('cox-boyuk');
    await saveInDialog(user);
    await flushPromises();
    const [call] = calls(fetchMock);
    expect(call).toMatchObject({
      url: '/api/v1/admin/attributes/a1/options',
      method: 'POST',
      ifMatch: '"4"',
    });
    expect(JSON.parse(call!.body!)).toEqual({
      code: 'cox-boyuk',
      translations: { az: { label: 'Çox böyük' } },
    });
    expect(onOptionsChanged).toHaveBeenCalledWith(next);
    expect(screen.getByText('XL')).not.toBeNull();
  });

  it('threads the returned version into the next option call', async () => {
    const user = userEvent.setup();
    let version = 4;
    const fetchMock = stubFetch(() => {
      version += 1;
      return { status: 200, body: { ...attribute, version } };
    });
    setup();
    for (const code of ['s2', 's3']) {
      await user.click(screen.getByRole('button', { name: 'Redaktə et: S' }));
      await user.clear(codeInput());
      await user.type(codeInput(), code);
      await saveInDialog(user);
      await flushPromises();
    }
    expect(calls(fetchMock).map((c) => c.ifMatch)).toEqual(['"4"', '"5"']);
  });

  it('maps code-taken onto the code field and keeps the dialog data', async () => {
    const user = userEvent.setup();
    stubFetch(() => ({
      status: 409,
      body: {
        ...(problem('conflict') as object),
        errors: [{ pointer: '/body/code', code: 'code-taken' }],
      },
    }));
    setup();
    await user.click(screen.getByRole('button', { name: 'Redaktə et: S' }));
    await user.clear(codeInput());
    await user.type(codeInput(), 'm');
    await saveInDialog(user);
    await flushPromises();
    expect(screen.getAllByText('Bu kod artıq mövcuddur.').length).toBeGreaterThan(0);
    expect((codeInput() as HTMLInputElement).value).toBe('m');
  });

  it('keeps the dialog data on 412 and re-sends with the reloaded version', async () => {
    const user = userEvent.setup();
    let patches = 0;
    const fetchMock = stubFetch((method) => {
      if (method === 'PATCH') {
        patches += 1;
        return patches === 1
          ? { status: 412, body: problem('version-mismatch') }
          : { status: 200, body: { ...attribute, version: 8 } };
      }
      return { status: 200, body: { ...attribute, version: 7 } };
    });
    setup();
    await user.click(screen.getByRole('button', { name: 'Redaktə et: S' }));
    await user.clear(codeInput());
    await user.type(codeInput(), 'small');
    await saveInDialog(user);
    await flushPromises();
    expect(screen.getByText(/başqa istifadəçi tərəfindən dəyişdirilib/)).not.toBeNull();
    expect((codeInput() as HTMLInputElement).value).toBe('small');
    await user.click(screen.getByRole('button', { name: 'Dəyişikliklərimi tətbiq et' }));
    await flushPromises();
    const patchCalls = calls(fetchMock).filter((c) => c.method === 'PATCH');
    expect(patchCalls.map((c) => c.ifMatch)).toEqual(['"4"', '"7"']);
  });

  it('shows the in-use alert when an option is used by products', async () => {
    const user = userEvent.setup();
    stubFetch(() => ({
      status: 409,
      body: {
        ...(problem('conflict') as object),
        errors: [{ pointer: '/option', code: 'in-use' }],
      },
    }));
    setup();
    await user.click(screen.getByRole('button', { name: 'Sil: M' }));
    const confirm = screen.getByRole('dialog', { name: 'Seçimi sil' });
    await user.click(within(confirm).getByRole('button', { name: 'Sil' }));
    await flushPromises();
    expect(screen.getByText('Bu seçimi silmək olmaz: məhsullarda istifadə olunur.')).not.toBeNull();
  });

  it('reorders with buttons and saves one PUT with every id', async () => {
    const user = userEvent.setup();
    const [s, m, l] = attribute.options as [
      AttributeOptionDto,
      AttributeOptionDto,
      AttributeOptionDto,
    ];
    const fetchMock = stubFetch(() => ({
      status: 200,
      body: { ...attribute, version: 5, options: [m, s, l] },
    }));
    setup();
    await user.click(screen.getByRole('button', { name: 'S: aşağı apar' }));
    expect(screen.getByText('Sıralama dəyişdirildi, hələ saxlanılmayıb.')).not.toBeNull();
    const edit = screen.getByRole('button', { name: 'Redaktə et: S' }) as HTMLButtonElement;
    expect(edit.disabled).toBe(true);
    const add = screen.getByRole('button', { name: 'Seçim əlavə et' }) as HTMLButtonElement;
    expect(add.disabled).toBe(true);
    await user.click(screen.getByRole('button', { name: 'Sıranı saxla' }));
    await flushPromises();
    const [call] = calls(fetchMock);
    expect(call).toMatchObject({
      url: '/api/v1/admin/attributes/a1/options/order',
      method: 'PUT',
      ifMatch: '"4"',
    });
    expect(JSON.parse(call!.body!)).toEqual({ optionIds: ['o2', 'o1', 'o3'] });
  });

  it('disables add at 500 options and shows the limit', () => {
    const many = Array.from({ length: 500 }, (_, i) => option(`o${i}`, `V${i}`, i));
    setup({ attribute: { ...attribute, options: many } });
    const add = screen.getByRole('button', { name: 'Seçim əlavə et' }) as HTMLButtonElement;
    expect(add.disabled).toBe(true);
    expect(screen.getByText('Ən çox 500 seçim ola bilər.')).not.toBeNull();
  });

  it('read-only mode shows no add, edit, delete or move buttons', () => {
    setup({ canWrite: false });
    expect(screen.getByText('S')).not.toBeNull();
    expect(screen.queryByRole('button', { name: 'Seçim əlavə et' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Redaktə et:/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /aşağı apar/ })).toBeNull();
  });

  it('focuses "Seçim əlavə et" after a new select attribute was saved', () => {
    setup({ focusAddOption: true });
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Seçim əlavə et' }));
  });
});
