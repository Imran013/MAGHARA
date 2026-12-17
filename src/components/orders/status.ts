import type { useTranslations } from 'next-intl';

type Translate = ReturnType<typeof useTranslations<'orders'>>;
type Key = Parameters<Translate>[0];

/** Customer-facing label of the three status axes; unknown values fall back to a neutral word. */
export function statusLabel(
  t: Translate,
  kind: 'order' | 'payment' | 'delivery',
  status: string,
): string {
  const group =
    kind === 'order' ? 'status' : kind === 'payment' ? 'paymentStatus' : 'deliveryStatus';
  const key = `${group}.${status}`;
  return t.has(key as Key) ? t(key as Key) : t('unknownStatus');
}

const pad = (n: number) => String(n).padStart(2, '0');

/** Numeric dd.mm.yyyy in Baku time: small ICU builds lack az month names. */
function format(iso: string, withTime: boolean): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
      timeZone: 'Asia/Baku',
    })
      .formatToParts(date)
      .map((p) => [p.type, p.value]),
  );
  const day = `${parts['day']}.${parts['month']}.${parts['year']}`;
  return withTime ? `${day} ${pad(Number(parts['hour']))}:${parts['minute']}` : day;
}

export const formatDate = (iso: string) => format(iso, false);

export const formatDateTime = (iso: string) => format(iso, true);
