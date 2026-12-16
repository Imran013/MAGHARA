import { LOCALES } from '@/contracts/locales';
import { orderNumberParams } from '@/contracts/orders';

export const dynamic = 'force-dynamic';

/**
 * SEC-73: where the provider sends the buyer back, by GET or by a cross-site POST. It reads no body,
 * cookie or query and changes nothing; the confirmation page asks the server for the real state.
 */
async function back(
  _request: Request,
  { params }: { params: Promise<{ locale: string; orderNumber: string }> },
): Promise<Response> {
  const { locale, orderNumber } = await params;
  const known = LOCALES.some((l) => l === locale);
  if (!known || !orderNumberParams.safeParse({ orderNumber }).success) {
    return new Response(null, { status: 404 });
  }
  const path = locale === 'en' ? '/en/checkout/confirmation/' : '/sifaris/tesdiq/';
  // Relative, so no request header can pick the destination host.
  return new Response(null, {
    status: 303,
    headers: { location: `${path}${orderNumber}`, 'cache-control': 'no-store' },
  });
}

export const GET = back;
export const POST = back;
