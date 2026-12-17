// Product card view model (MG-137). Server components format money (ADR-013) and hand strings to the UI.
import type { PublicImage, PublicMoney, PublicProductItem } from '@/contracts/catalog-public';
import type { Locale } from '@/contracts/locales';

export interface CardImage {
  readonly alt: string;
  readonly width: number;
  readonly height: number;
  readonly src: string;
  readonly sources: readonly { type: string; srcSet: string }[];
}

export interface CardView {
  readonly id: string;
  readonly href: string;
  readonly name: string;
  readonly brand: string | null;
  readonly image: CardImage | null;
  readonly price: string;
  readonly compareAt: string | null;
  readonly onSale: boolean;
  /** Promotion price (current) and its label; `price`/`compareAt` then show struck through. */
  readonly discounted?: string | null;
  readonly promotionLabel?: string | null;
  readonly inStock: boolean;
  readonly ageRestricted: boolean;
}

const MIME = { avif: 'image/avif', webp: 'image/webp', jpeg: 'image/jpeg' } as const;

export function toCardImage(img: PublicImage, fallbackAlt: string): CardImage | null {
  const jpeg = img.variants.filter((v) => v.format === 'jpeg');
  const pool = jpeg.length > 0 ? jpeg : img.variants;
  // Largest <= 640 wide is plenty for a card; else the smallest available.
  const sorted = [...pool].sort((a, b) => a.width - b.width);
  const src = [...sorted].reverse().find((v) => v.width <= 640) ?? sorted[0];
  if (!src) return null;
  const sources = (['avif', 'webp'] as const).flatMap((format) => {
    const vs = img.variants.filter((v) => v.format === format).sort((a, b) => a.width - b.width);
    return vs.length === 0
      ? []
      : [{ type: MIME[format], srcSet: vs.map((v) => `${v.url} ${v.width}w`).join(', ') }];
  });
  return {
    alt: img.alt ?? fallbackAlt,
    width: img.width,
    height: img.height,
    src: src.url,
    sources,
  };
}

export type Money = (m: PublicMoney) => string;

/** `49,90 – 89,90 ₼` (az) / `₼49.90 – ₼89.90` (en) when the price spans variants. */
export function priceLabel(from: PublicMoney, to: PublicMoney, fmt: Money, locale: Locale): string {
  if (to.amountMinor <= from.amountMinor) return fmt(from);
  if (locale === 'en') return `${fmt(from)} – ${fmt(to)}`;
  return `${fmt(from).replace(/\s?₼$/, '')} – ${fmt(to)}`;
}

export function toCard(
  p: PublicProductItem,
  opts: { locale: Locale; fmt: Money; productBase: string },
): CardView {
  const onSale = p.compareAt !== null && p.compareAt.amountMinor > p.priceFrom.amountMinor;
  return {
    id: p.id,
    href: `${opts.productBase}/${encodeURIComponent(p.slug)}`,
    name: p.name,
    brand: p.brand?.name ?? null,
    image: p.image ? toCardImage(p.image, p.name) : null,
    price: priceLabel(p.priceFrom, p.priceTo, opts.fmt, opts.locale),
    compareAt: onSale && p.compareAt ? opts.fmt(p.compareAt) : null,
    onSale,
    discounted: p.discountedPrice ? opts.fmt(p.discountedPrice) : null,
    promotionLabel: p.discountedPrice ? (p.promotionLabel ?? null) : null,
    inStock: p.inStock,
    ageRestricted: p.ageRestricted,
  };
}
