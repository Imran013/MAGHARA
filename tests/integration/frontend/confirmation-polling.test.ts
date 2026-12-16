// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Confirmation } from '@/components/checkout/Confirmation';
import az from '@/messages/az.json';

const { call } = vi.hoisted(() => ({ call: vi.fn() }));
vi.mock('@/lib/cart-ui/api', () => ({ call, getCart: vi.fn() }));
vi.mock('@/i18n/navigation', () => ({ Link: () => null }));

const order = (status: string, paymentStatus: string) => ({
  ok: true,
  data: { orderNumber: 'MG-2026-000001', status, paymentStatus, total: { amountMinor: 100 } },
});
const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('confirmation status polling', () => {
  it('keeps polling slowly while pending and stops once paid', async () => {
    vi.useFakeTimers();
    call.mockResolvedValue(order('pending_payment', 'pending'));
    const children = createElement(Confirmation, { orderNumber: 'MG-2026-000001' });
    const props = { locale: 'az' as const, messages: az, timeZone: 'Asia/Baku', children };
    render(createElement(NextIntlClientProvider, props));
    // Well past the old 20-read stop, one 30 s step at a time.
    for (let i = 0; i < 60; i += 1) await pass(30_000);
    const reads = call.mock.calls.length;
    expect(reads).toBeGreaterThan(40);
    await pass(30_000);
    await pass(30_000);
    expect(call.mock.calls.length).toBe(reads + 2);

    call.mockResolvedValue(order('confirmed', 'paid'));
    await pass(30_000);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(
      az.checkout.confirm.view.paid.title,
    );
    const settled = call.mock.calls.length;
    await pass(120_000);
    expect(call.mock.calls.length).toBe(settled);
  });
});
