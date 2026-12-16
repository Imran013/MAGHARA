import type { PublicImage } from '@/contracts/catalog-public';
import type { Locale } from '@/contracts/locales';

/** Display only, same output as the server formatter: `49,90 ₼` (az) and `₼49.90` (en). */
export function formatMinor(amountMinor: number, locale: Locale): string {
  const abs = Math.abs(amountMinor);
  const sep = locale === 'en' ? ',' : '.';
  const whole = Math.trunc(abs / 100)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, sep);
  const frac = String(abs % 100).padStart(2, '0');
  const sign = amountMinor < 0 ? '-' : '';
  return locale === 'en' ? `${sign}₼${whole}.${frac}` : `${sign}${whole},${frac} ₼`;
}

/** Smallest jpeg/webp variant of at least `min` px, else the widest available. */
export function imageUrl(image: PublicImage | null, min = 240): string | null {
  if (!image || image.variants.length === 0) return null;
  const nonAvif = [...image.variants].filter((v) => v.format !== 'avif');
  const pool = (nonAvif.length > 0 ? nonAvif : [...image.variants]).sort(
    (a, b) => a.width - b.width,
  );
  return (pool.find((v) => v.width >= min) ?? pool[pool.length - 1])?.url ?? null;
}
