import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DiscoveryFlowDto } from '@/contracts/discovery';
import { DiscoveryWorkspace } from '@/components/admin/discovery/DiscoveryWorkspace';
import { draftFrom, stepBody, validateStep } from '@/components/admin/discovery/discovery-form';
import { flushPromises, problem, renderAz, stubFetch } from '../../helpers/components';

const nav = vi.hoisted(() => ({ search: '' }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn() }),
  usePathname: () => '/admin/hediyye-tap',
  useSearchParams: () => new URLSearchParams(nav.search),
}));

const option = (id: string, label: string, max: number, matchingProducts: number) => ({
  id,
  isActive: true,
  mediaId: null,
  attributeOptionId: null,
  categoryId: null,
  minMinor: null,
  maxMinor: max,
  translations: { az: { label }, en: null },
  matchingProducts,
});

const flow: DiscoveryFlowDto = {
  id: 'f1',
  name: 'Əsas',
  status: 'draft',
  version: 4,
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:00Z',
  steps: [
    {
      id: 's1',
      type: 'price_band',
      attributeId: null,
      selection: 'single',
      isSkippable: true,
      translations: { az: { title: 'Büdcə?', helperText: null }, en: null },
      options: [option('o1', 'Ucuz', 2000, 3), option('o2', 'Baha', 9000, 0)],
    },
  ],
};

function setup(canWrite = true, write = { status: 200, body: flow as unknown }) {
  const fetch = stubFetch((method, path) => {
    if (method !== 'GET') return write;
    if (path.endsWith('/discovery-flows')) {
      return { status: 200, body: { items: [{ ...flow, stepCount: 1 }] } };
    }
    if (path.endsWith('/discovery-flows/f1')) return { status: 200, body: flow };
    return { status: 200, body: { items: [] } };
  });
  renderAz(<DiscoveryWorkspace canWrite={canWrite} />);
  return fetch;
}

beforeEach(() => {
  nav.search = 'step=s1';
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
    this.open = true;
  };
  HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
    this.open = false;
  };
});

describe('DiscoveryWorkspace', () => {
  it('shows match counts and the zero warning', async () => {
    setup();
    await flushPromises();
    expect(screen.getByText('3 məhsul')).not.toBeNull();
    // The row chip and the option line.
    expect(screen.getAllByText('0 məhsul')).toHaveLength(2);
  });

  it('has no write controls without discovery.write', async () => {
    setup(false);
    await flushPromises();
    expect(screen.queryByRole('button', { name: 'Yeni axın' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Yadda saxla' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Aktivləşdir' })).toBeNull();
    expect(screen.getByDisplayValue('Büdcə?').closest('fieldset')?.disabled).toBe(true);
  });

  it('saves the step with the flow version', async () => {
    const user = userEvent.setup();
    const fetch = setup();
    await flushPromises();
    await user.type(screen.getByLabelText('Sual'), ' 2');
    await user.click(screen.getByRole('button', { name: 'Yadda saxla' }));
    await flushPromises();
    const put = fetch.mock.calls.find(([, init]) => init?.method === 'PUT');
    expect(put?.[0]).toBe('/api/v1/admin/discovery-flows/f1/steps/s1');
    expect((put?.[1].headers as Record<string, string>)['if-match']).toBe('"4"');
    expect(screen.getByText('Addım yadda saxlanıldı.')).not.toBeNull();
  });

  it('keeps typed input on a version conflict and offers to apply it', async () => {
    const user = userEvent.setup();
    setup(true, { status: 412, body: problem('version-mismatch') });
    await flushPromises();
    await user.type(screen.getByLabelText('Sual'), ' 2');
    await user.click(screen.getByRole('button', { name: 'Yadda saxla' }));
    await flushPromises();
    const alert = screen.getByRole('alert');
    expect(
      within(alert).getByRole('button', { name: 'Dəyişikliklərimi tətbiq et' }),
    ).not.toBeNull();
    expect(screen.getByDisplayValue('Büdcə? 2')).not.toBeNull();
  });

  it('asks before leaving an edited step', async () => {
    const user = userEvent.setup();
    setup();
    await flushPromises();
    await user.type(screen.getByLabelText('Sual'), ' 2');
    await user.click(screen.getByRole('button', { name: 'Bağla' }));
    expect(screen.getByRole('button', { name: 'Ataraq çıx' })).not.toBeNull();
  });
});

describe('discovery step form', () => {
  it('requires a price bound and min below max', () => {
    const draft = draftFrom(flow.steps[0]!);
    draft.options[0]!.max = '';
    draft.options[1]!.min = '100';
    draft.options[1]!.max = '50';
    expect(validateStep(draft)).toEqual({ 'o1.min': 'required', 'o2.max': 'range' });
  });

  it('keeps option ids, order and English text in the replace body', () => {
    const draft = draftFrom(flow.steps[0]!);
    draft.titleEn = 'Budget?';
    draft.options.reverse();
    const body = stepBody(draft);
    expect(body.options.map((o) => o.id)).toEqual(['o2', 'o1']);
    expect(body.translations.en).toEqual({ title: 'Budget?', helperText: null });
  });
});
