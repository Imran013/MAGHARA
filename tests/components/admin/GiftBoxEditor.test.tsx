import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { GiftBoxEditor } from '@/components/admin/giftboxes/GiftBoxEditor';
import { StepUpProvider } from '@/components/admin/StepUp';
import { flushPromises, problem, renderAz, stubFetch } from '../../helpers/components';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => '/admin/hediyye-qutulari/b1',
}));

const PACKAGING = '22222222-2222-4222-8222-222222222222';

const box = {
  id: 'b1',
  kind: 'gift_box',
  status: 'draft',
  primaryCategoryId: null,
  categoryIds: [],
  brandId: null,
  boxEligible: false,
  soldSeparately: true,
  featured: false,
  publishedAt: null,
  priceFromMinor: 5000,
  priceToMinor: 5000,
  translations: {
    az: {
      name: 'Bayram qutusu',
      slug: 'bayram',
      description: null,
      seoTitle: null,
      seoDescription: null,
    },
    en: null,
  },
  media: [],
  attributeValues: [],
  variants: [
    {
      id: 'v1',
      productId: 'b1',
      sku: 'BOX-1',
      priceMinor: 5000,
      status: 'active',
      inventory: null,
      version: 1,
    },
  ],
  effective: { isRestricted: false, salesEnabled: true },
  version: 3,
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-02T00:00:00Z',
  composition: {
    packaging: { id: PACKAGING, sku: 'PK', status: 'draft', name: 'Qab', available: 0 },
    components: [],
  },
  availableUnits: null,
};

const packaging = {
  id: PACKAGING,
  sku: 'PK',
  capacitySlots: 4,
  priceMinor: 100,
  status: 'draft',
  builderVisible: false,
  position: 0,
  primaryMediaId: null,
  mediaIds: [],
  translations: { az: { name: 'Qab', description: null }, en: null },
  stock: null,
  version: 1,
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:00Z',
};

function stubApi(publish: { status: number; body?: unknown }) {
  return stubFetch((method, path) => {
    if (path === '/api/v1/admin/gift-boxes/b1' && method === 'GET')
      return { status: 200, body: box };
    if (path === '/api/v1/admin/categories')
      return { status: 200, body: { items: [], nextCursor: null } };
    if (path === '/api/v1/admin/packaging') {
      return { status: 200, body: { items: [packaging], nextCursor: null } };
    }
    if (path.endsWith('/publish')) return publish;
    return { status: 404, body: problem('not-found') };
  });
}

function setup(canWrite: boolean, canPublish: boolean) {
  renderAz(
    <StepUpProvider>
      <GiftBoxEditor id="b1" canWrite={canWrite} canPublish={canPublish} />
    </StepUpProvider>,
  );
}

afterEach(() => vi.unstubAllGlobals());

describe('GiftBoxEditor', () => {
  it('is read-only without catalog.write', async () => {
    stubApi({ status: 200 });
    setup(false, false);
    await flushPromises();
    expect(screen.getByText(/Yalnız oxuma rejimi/)).not.toBeNull();
    expect(screen.queryByRole('button', { name: 'Yadda saxla' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Məhsul əlavə et' })).toBeNull();
    expect((document.getElementById('box-sku') as HTMLInputElement).disabled).toBe(true);
    expect(screen.getByText('Statusu dəyişmək üçün dərc etmə icazəniz yoxdur.')).not.toBeNull();
    expect(document.getElementById('life-publish')).toBeNull();
  });

  it('lists the box-specific publish reasons in plain Azerbaijani', async () => {
    stubApi({
      status: 422,
      body: {
        type: 'https://magara.example/problems/validation',
        errors: [
          { pointer: '/composition/packaging', code: 'packaging-not-active' },
          { pointer: '/composition/components', code: 'components-required' },
        ],
      },
    });
    const user = userEvent.setup();
    setup(true, true);
    await flushPromises();
    await user.click(document.getElementById('life-publish') as HTMLElement);
    const dialog = screen.getByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Dərc et' }));
    await flushPromises();
    expect(within(dialog).getByText('Dərc üçün çatışmayanlar:')).not.toBeNull();
    expect(within(dialog).getByText('Aktiv qablaşdırma seçilməlidir.')).not.toBeNull();
    expect(within(dialog).getByText('Qutuda ən azı bir tərkib hissəsi lazımdır.')).not.toBeNull();
  });

  it('blocks status changes while edits are unsaved', async () => {
    stubApi({ status: 200 });
    const user = userEvent.setup();
    setup(true, true);
    await flushPromises();
    await user.type(document.getElementById('box-sku') as HTMLElement, 'X');
    const publish = document.getElementById('life-publish') as HTMLButtonElement;
    expect(publish.disabled).toBe(true);
    expect(screen.getByText(/Əvvəlcə yadda saxlayın/)).not.toBeNull();
  });

  it('clears the quantity error as soon as the value is valid', async () => {
    const saved = box.composition.components;
    (box.composition as { components: unknown[] }).components = [
      {
        id: 'c1',
        variantId: 'v9',
        productId: 'p9',
        sku: 'S-9',
        name: 'Şokolad',
        productStatus: 'published',
        quantity: 2,
        available: 5,
      },
    ];
    try {
      stubApi({ status: 200 });
      const user = userEvent.setup();
      setup(true, true);
      await flushPromises();
      const qty = screen.getByLabelText('Şokolad sayı');
      await user.clear(qty);
      await user.type(qty, '0');
      await user.click(screen.getByRole('button', { name: 'Yadda saxla' }));
      expect(
        screen.getAllByText('Say 1 ilə 100 arasında tam ədəd olmalıdır.').length,
      ).toBeGreaterThan(0);
      await user.clear(qty);
      await user.type(qty, '3');
      expect(screen.queryAllByText('Say 1 ilə 100 arasında tam ədəd olmalıdır.')).toHaveLength(0);
      expect(qty.getAttribute('aria-invalid')).toBeNull();
    } finally {
      (box.composition as { components: unknown[] }).components = saved;
    }
  });
});
