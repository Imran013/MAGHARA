import { beforeEach, describe, expect, it, vi } from 'vitest';
import { generateMetadata } from '@/app/[locale]/odenis/sandbox/[paymentId]/page';

/** MG-178: the sandbox page is 404 unless the sandbox is the enabled provider (SEC-76). */
const runtime = vi.hoisted(() => vi.fn());

vi.mock('@/server/payments', () => ({ getPaymentRuntime: runtime }));
vi.mock('@/components/layout/StorefrontShell', () => ({ StorefrontShell: () => null }));
vi.mock('@/components/payments/SandboxPayment', () => ({ SandboxPayment: () => null }));
vi.mock('@/i18n/navigation', () => ({ getPathname: () => '/' }));
vi.mock('next-intl/server', () => ({
  getTranslations: async () => (key: string) => key,
  setRequestLocale: () => {},
}));
vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('NOT_FOUND');
  },
}));

const metadata = (paymentId = '00000000-0000-4000-8000-000000000000') =>
  generateMetadata({ params: Promise.resolve({ locale: 'az', paymentId }) });

describe('sandbox payment page gate', () => {
  beforeEach(() => {
    runtime.mockReset();
  });

  it('renders, unindexed, while the sandbox is enabled', async () => {
    runtime.mockReturnValue({ sandbox: {} });
    await expect(metadata()).resolves.toMatchObject({ robots: { index: false } });
    await expect(metadata('nope')).rejects.toThrow('NOT_FOUND');
  });

  it('is 404 for another provider or an unusable payment config', async () => {
    runtime.mockReturnValue({});
    await expect(metadata()).rejects.toThrow('NOT_FOUND');
    runtime.mockImplementation(() => {
      throw new Error('PAYMENT_PROVIDER is not available.');
    });
    await expect(metadata()).rejects.toThrow('NOT_FOUND');
  });
});
