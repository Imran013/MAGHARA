import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { CategoryDto } from '@/contracts/catalog-taxonomy';
import { CategoryEditor } from '@/components/admin/catalog/CategoryEditor';
import { StepUpProvider } from '@/components/admin/StepUp';
import { flushPromises, problem, renderAz, stubFetch } from '../../helpers/components';

function cat(id: string, parentId: string | null, name: string, extra = {}): CategoryDto {
  return {
    id,
    parentId,
    position: 0,
    status: 'draft',
    ageRestricted: false,
    restrictedSalesEnabled: false,
    effective: { isRestricted: false, salesEnabled: false },
    productCount: 0,
    translations: {
      az: { name, slug: id, description: null, seoTitle: null, seoDescription: null },
      en: null,
    },
    version: 4,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-02T00:00:00Z',
    ...extra,
  };
}

const wine = cat('wine', null, 'Şərab', {
  ageRestricted: true,
  effective: { isRestricted: true, salesEnabled: false },
});
const red = cat('red', 'wine', 'Qırmızı', {
  effective: { isRestricted: true, salesEnabled: false },
});
const tea = cat('tea', null, 'Çay');
const all = [wine, red, tea];

function setup(props: Partial<Parameters<typeof CategoryEditor>[0]> = {}) {
  const handlers = [vi.fn(), vi.fn(), vi.fn()];
  renderAz(
    <StepUpProvider>
      <CategoryEditor
        category={null}
        categories={all}
        canWrite
        canPublish
        layout="inline"
        onClose={handlers[0]!}
        onSaved={handlers[1]!}
        onDelete={handlers[2]!}
        {...props}
      />
    </StepUpProvider>,
  );
  return handlers;
}

const nameInput = () => document.getElementById('cat-az-name') as HTMLInputElement;

function patchBodyOf(fetchMock: ReturnType<typeof stubFetch>): unknown {
  const call = fetchMock.mock.calls.find(([, init]) => (init as RequestInit).method === 'PATCH');
  return JSON.parse((call?.[1] as RequestInit).body as string);
}

describe('CategoryEditor', () => {
  it('shows an error summary for an empty create form', async () => {
    const user = userEvent.setup();
    stubFetch(() => ({ status: 500 }));
    setup();
    await user.click(screen.getByRole('button', { name: 'Yadda saxla' }));
    expect(
      within(screen.getByRole('alert')).getByText('1 xəta var. Düzəldin və yenidən saxlayın.'),
    ).not.toBeNull();
    expect(nameInput().getAttribute('aria-invalid')).toBe('true');
  });

  it('parent select hides the category and its descendants', () => {
    setup({ category: wine });
    const select = screen.getByLabelText('Üst kateqoriya') as HTMLSelectElement;
    const labels = Array.from(select.options).map((o) => o.textContent);
    expect(labels).toEqual(['Üst səviyyə (kök)', 'Çay']);
  });

  it('indents children in the parent select when creating', () => {
    setup();
    const labels = Array.from(
      (screen.getByLabelText('Üst kateqoriya') as HTMLSelectElement).options,
    ).map((o) => o.textContent);
    expect(labels).toContain('— Qırmızı');
  });

  it('sends only changed fields on PATCH with the version', async () => {
    const user = userEvent.setup();
    const fetchMock = stubFetch(() => ({ status: 200, body: { ...tea, version: 5 } }));
    const [, onSaved] = setup({ category: tea });
    await user.clear(nameInput());
    await user.type(nameInput(), 'Qara çay');
    await user.click(screen.getByRole('button', { name: 'Yadda saxla' }));
    await flushPromises();
    expect(patchBodyOf(fetchMock)).toEqual({ translations: { az: { name: 'Qara çay' } } });
    const call = fetchMock.mock.calls.find(([, init]) => (init as RequestInit).method === 'PATCH');
    expect(((call?.[1] as RequestInit).headers as Record<string, string>)['if-match']).toBe('"4"');
    expect(onSaved).toHaveBeenCalledOnce();
  });

  it('says "Dəyişiklik yoxdur." and does not call the API for an unchanged form', async () => {
    const user = userEvent.setup();
    const fetchMock = stubFetch(() => ({ status: 200, body: tea }));
    setup({ category: tea });
    await user.click(screen.getByRole('button', { name: 'Yadda saxla' }));
    expect(screen.getByText('Dəyişiklik yoxdur.')).not.toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('warns before submit when restriction is lowered and retries after step-up', async () => {
    const user = userEvent.setup();
    let patches = 0;
    const fetchMock = stubFetch((method, path) => {
      if (method === 'PATCH') {
        patches += 1;
        return patches === 1
          ? { status: 401, body: problem('two-factor-required') }
          : { status: 200, body: { ...wine, ageRestricted: false, version: 5 } };
      }
      if (path.endsWith('/auth/step-up')) return { status: 200, body: {} };
      return { status: 404, body: {} };
    });
    const [, onSaved] = setup({ category: wine });
    await user.click(screen.getByLabelText('Yaş məhdudiyyəti', { selector: 'input' }));
    expect(screen.getByText(/yaş məhdudiyyətini azaldır/)).not.toBeNull();
    await user.click(screen.getByRole('button', { name: 'Yadda saxla' }));
    await flushPromises();
    await user.type(screen.getByLabelText('Doğrulama kodu'), '123456');
    await user.click(screen.getByRole('button', { name: 'Təsdiq et' }));
    await flushPromises();
    expect(patches).toBe(2);
    expect(patchBodyOf(fetchMock)).toEqual({ ageRestricted: false });
    expect(onSaved).toHaveBeenCalledOnce();
  });

  it('unticking age restriction clears and announces the sales switch', async () => {
    const user = userEvent.setup();
    setup({ category: { ...wine, restrictedSalesEnabled: true } });
    await user.click(screen.getByLabelText('Yaş məhdudiyyəti', { selector: 'input' }));
    const sales = screen.getByLabelText('Məhdud satışa icazə') as HTMLInputElement;
    expect(sales.checked).toBe(false);
    expect(sales.disabled).toBe(true);
    expect(screen.getByText('Məhdud satış da söndürüldü.')).not.toBeNull();
  });

  it('keeps typed input on 412 and offers the server version', async () => {
    const user = userEvent.setup();
    stubFetch((method) =>
      method === 'PATCH'
        ? { status: 412, body: problem('version-mismatch') }
        : {
            status: 200,
            body: {
              ...tea,
              translations: {
                ...tea.translations,
                az: { ...tea.translations.az!, name: 'Yaşıl çay' },
              },
              version: 5,
            },
          },
    );
    setup({ category: tea });
    await user.clear(nameInput());
    await user.type(nameInput(), 'Qara çay');
    await user.click(screen.getByRole('button', { name: 'Yadda saxla' }));
    await flushPromises();
    expect(screen.getByText(/başqa istifadəçi tərəfindən dəyişdirilib/)).not.toBeNull();
    expect(nameInput().value).toBe('Qara çay');
    expect(screen.getByText('Serverdə dəyişib: Yaşıl çay')).not.toBeNull();
    await user.click(screen.getByRole('button', { name: 'Yeni versiyanı göstər' }));
    expect(nameInput().value).toBe('Yaşıl çay');
  });

  it('maps invalid-parent to the select', async () => {
    const user = userEvent.setup();
    stubFetch(() => ({
      status: 422,
      body: {
        ...(problem('validation') as object),
        errors: [{ pointer: '/body/parentId', code: 'invalid-parent' }],
      },
    }));
    setup({ category: tea });
    await user.selectOptions(screen.getByLabelText('Üst kateqoriya'), 'wine');
    await user.click(screen.getByRole('button', { name: 'Yadda saxla' }));
    await flushPromises();
    expect(screen.getAllByText(/Bu üst kateqoriya seçilə bilməz/).length).toBeGreaterThan(0);
  });

  it('read-only mode disables controls and offers no save or delete', () => {
    setup({ category: tea, canWrite: false });
    expect(screen.getByText(/Yalnız oxuma rejimi/)).not.toBeNull();
    expect(nameInput().disabled).toBe(true);
    expect((screen.getByLabelText('Üst kateqoriya') as HTMLSelectElement).disabled).toBe(true);
    expect(screen.queryByRole('button', { name: 'Yadda saxla' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Sil' })).toBeNull();
  });

  it('disables the status select without the publish permission', () => {
    setup({ category: tea, canPublish: false });
    expect((screen.getByLabelText('Status') as HTMLSelectElement).disabled).toBe(true);
    expect(screen.getByText('Statusu dəyişmək üçün dərc etmə icazəsi lazımdır.')).not.toBeNull();
  });
});
