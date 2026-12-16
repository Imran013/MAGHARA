// Gift box view models (MG-154). Pure and framework-free so it is unit-testable: the server loader
// supplies the money formatter (ADR-013) and the absolute-URL helper, the UI gets plain strings.
import type { PublicMoney } from '@/contracts/catalog-public';
import type {
  BoxUnavailableReason,
  PublicBoxDetail,
  PublicBoxItem,
} from '@/contracts/storefront-boxes';
import type { CardView } from './cards';
import { toCardImage } from './cards';
import { toDecimal, toGalleryImage, type GalleryImage } from './product-model';

export type Money = (m: PublicMoney) => string;

/** Boxes per list page; "load more" adds one more page of this size. */
export const BOX_PAGE_SIZE = 12;
/** Upper bound of `?pages=` so a hand-edited URL cannot walk the whole catalog. */
export const MAX_BOX_PAGES = 20;

/** `?pages=N` (N >= 1): how many list pages are shown. Anything else is page 1. */
export function parseBoxPages(raw: string | string[] | undefined): number {
  const v = typeof raw === 'string' ? raw : undefined;
  if (v === undefined || !/^\d{1,3}$/.test(v)) return 1;
  return Math.min(MAX_BOX_PAGES, Math.max(1, Number(v)));
}

export const boxHref = (base: string, slug: string): string =>
  `${base}/${encodeURIComponent(slug)}`;

export function toBoxCard(
  b: PublicBoxItem,
  o: { fmt: Money; base: string; itemsLabel: (count: number) => string },
): CardView {
  const onSale = b.compareAt !== null && b.compareAt.amountMinor > b.price.amountMinor;
  return {
    id: b.id,
    href: boxHref(o.base, b.slug),
    name: b.name,
    // The card's small line above the name shows the contents count.
    brand: b.itemCount > 0 ? o.itemsLabel(b.itemCount) : null,
    image: b.image ? toCardImage(b.image, b.name) : null,
    price: o.fmt(b.price),
    compareAt: onSale && b.compareAt ? o.fmt(b.compareAt) : null,
    onSale,
    inStock: b.available,
    ageRestricted: b.ageRestricted,
  };
}

export interface BoxComponentView {
  readonly key: string;
  readonly name: string;
  readonly href: string;
  readonly quantity: number;
  readonly available: boolean;
  readonly image: GalleryImage | null;
}

export interface BoxModel {
  readonly name: string;
  readonly ageRestricted: boolean;
  readonly paragraphs: readonly string[];
  readonly images: readonly GalleryImage[];
  readonly price: string;
  readonly compareAt: string | null;
  readonly defaultVariantId: string | null;
  readonly available: boolean;
  readonly reason: BoxUnavailableReason | null;
  /** Shown only when a few boxes are left. */
  readonly lowUnits: number | null;
  readonly itemCount: number;
  readonly components: readonly BoxComponentView[];
  readonly packaging: { readonly name: string; readonly image: GalleryImage | null } | null;
  readonly crumbs: readonly { name: string; href: string }[];
}

const LOW_UNITS = 3;

export function toBoxModel(
  b: PublicBoxDetail,
  o: {
    fmt: Money;
    productBase: string;
    homeCrumb: { name: string; href: string };
    boxesCrumb: { name: string; href: string };
  },
): BoxModel {
  const onSale = b.compareAt !== null && b.compareAt.amountMinor > b.price.amountMinor;
  return {
    name: b.name,
    ageRestricted: b.ageRestricted,
    paragraphs: (b.description ?? '')
      .split(/\n{2,}/)
      .map((s) => s.trim())
      .filter((s) => s !== ''),
    images: b.media.flatMap((m) => {
      const g = toGalleryImage(m, b.name);
      return g ? [g] : [];
    }),
    price: o.fmt(b.price),
    compareAt: onSale && b.compareAt ? o.fmt(b.compareAt) : null,
    defaultVariantId: b.defaultVariantId,
    available: b.available,
    reason: b.available ? null : (b.unavailableReason ?? 'stock'),
    lowUnits:
      b.available && b.availableUnits > 0 && b.availableUnits <= LOW_UNITS
        ? b.availableUnits
        : null,
    itemCount: b.itemCount,
    components: b.components.map((c) => ({
      key: c.productSlug,
      name: c.name,
      href: boxHref(o.productBase, c.productSlug),
      quantity: c.quantity,
      available: c.available,
      image: c.image ? toGalleryImage(c.image, c.name) : null,
    })),
    packaging: b.packaging
      ? {
          name: b.packaging.name,
          image: b.packaging.image ? toGalleryImage(b.packaging.image, b.packaging.name) : null,
        }
      : null,
    crumbs: [o.homeCrumb, o.boxesCrumb],
  };
}

/** Product + BreadcrumbList structured data from real data (AZN, availability from the API). */
export function boxJsonLd(
  b: PublicBoxDetail,
  m: BoxModel,
  o: { url: string; absolute: (path: string) => string },
): unknown[] {
  const firstImage = m.images[0];
  return [
    {
      '@context': 'https://schema.org',
      '@type': 'Product',
      name: b.name,
      ...(b.description ? { description: b.description.slice(0, 500) } : {}),
      ...(firstImage ? { image: [o.absolute(firstImage.src)] } : {}),
      offers: {
        '@type': 'Offer',
        url: o.url,
        price: toDecimal(b.price.amountMinor),
        priceCurrency: 'AZN',
        availability: b.available ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock',
      },
    },
    {
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: [...m.crumbs, { name: b.name, href: o.url }].map((c, i) => ({
        '@type': 'ListItem',
        position: i + 1,
        name: c.name,
        item: o.absolute(c.href),
      })),
    },
  ];
}
