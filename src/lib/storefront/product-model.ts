// Product detail view model (MG-138). Pure and framework-free so it is unit-testable: the server loader
// supplies the money formatter (ADR-013) and the absolute-URL helper, the UI gets plain strings.
import type {
  PublicAttribute,
  PublicImage,
  PublicMoney,
  PublicProductDetail,
  PublicVariant,
} from '@/contracts/catalog-public';
import { joinPath } from './categories';

export interface GalleryImage {
  readonly alt: string;
  readonly width: number;
  readonly height: number;
  readonly src: string;
  readonly sources: readonly { type: string; srcSet: string }[];
}

export interface VariantView {
  readonly id: string;
  readonly label: string;
  readonly price: string;
  readonly compareAt: string | null;
  readonly discounted?: string | null;
  readonly promotionLabel?: string | null;
  readonly available: boolean;
}

export interface SpecRow {
  readonly name: string;
  readonly value: string;
}

export interface ProductModel {
  readonly name: string;
  readonly brand: string | null;
  readonly ageRestricted: boolean;
  readonly paragraphs: readonly string[];
  readonly images: readonly GalleryImage[];
  readonly variants: readonly VariantView[];
  readonly initialVariantId: string;
  /** Legend of the variant radio group, e.g. "Ölçü, Rəng"; null when variants carry no options. */
  readonly variantLegend: string | null;
  readonly showVariants: boolean;
  readonly specs: readonly SpecRow[];
  readonly crumbs: readonly { name: string; href: string }[];
}

const MIME = { avif: 'image/avif', webp: 'image/webp', jpeg: 'image/jpeg' } as const;
/** Gallery photos are shown up to ~720 CSS px wide; 1280 covers 2x without shipping the original. */
const MAX_WIDTH = 1280;

export function toGalleryImage(img: PublicImage, fallbackAlt: string): GalleryImage | null {
  const jpeg = img.variants.filter((v) => v.format === 'jpeg');
  const pool = (jpeg.length > 0 ? jpeg : img.variants).slice().sort((a, b) => a.width - b.width);
  const src = [...pool].reverse().find((v) => v.width <= MAX_WIDTH) ?? pool[0];
  if (!src) return null;
  const sources = (['avif', 'webp'] as const).flatMap((format) => {
    const vs = img.variants
      .filter((v) => v.format === format && v.width <= MAX_WIDTH)
      .sort((a, b) => a.width - b.width);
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

export function variantLabel(v: PublicVariant): string {
  const parts = v.options.map((o) => o.option.label);
  return parts.length > 0 ? parts.join(' / ') : v.sku;
}

export function specValue(a: PublicAttribute, yes: string, no: string): string | null {
  switch (a.type) {
    case 'single_select':
    case 'multi_select': {
      const labels = (a.options ?? []).map((o) => o.label);
      return labels.length > 0 ? labels.join(', ') : null;
    }
    case 'number':
      return a.number === undefined ? null : String(a.number);
    case 'boolean':
      return a.boolean === undefined ? null : a.boolean ? yes : no;
    case 'text':
      return a.text && a.text.trim() !== '' ? a.text : null;
  }
}

export function toVariantView(v: PublicVariant, fmt: (m: PublicMoney) => string): VariantView {
  const onSale = v.compareAt !== null && v.compareAt.amountMinor > v.price.amountMinor;
  return {
    id: v.id,
    label: variantLabel(v),
    price: fmt(v.price),
    compareAt: onSale && v.compareAt ? fmt(v.compareAt) : null,
    discounted: v.discountedPrice ? fmt(v.discountedPrice) : null,
    promotionLabel: v.discountedPrice ? (v.promotionLabel ?? null) : null,
    available: v.inStock,
  };
}

export function toProductModel(
  p: PublicProductDetail,
  o: {
    fmt: (m: PublicMoney) => string;
    catalogBase: string;
    homeCrumb: { name: string; href: string };
    catalogCrumb: { name: string; href: string };
    yes: string;
    no: string;
  },
): ProductModel {
  const variants = p.variants.map((v) => toVariantView(v, o.fmt));
  const initial =
    variants.find((v) => v.id === p.defaultVariantId) ??
    variants.find((v) => v.available) ??
    variants[0];
  const legend = [
    ...new Set(p.variants.flatMap((v) => v.options.map((x) => x.attribute.name))),
  ].join(', ');
  const specs = p.attributes.flatMap((a) => {
    const value = specValue(a, o.yes, o.no);
    return value === null ? [] : [{ name: a.name, value }];
  });
  return {
    name: p.name,
    brand: p.brand?.name ?? null,
    ageRestricted: p.ageRestricted,
    paragraphs: (p.description ?? '')
      .split(/\n{2,}/)
      .map((s) => s.trim())
      .filter((s) => s !== ''),
    images: p.media.flatMap((m) => {
      const g = toGalleryImage(m, p.name);
      return g ? [g] : [];
    }),
    variants,
    initialVariantId: initial?.id ?? '',
    variantLegend: legend === '' ? null : legend,
    showVariants: variants.length > 1,
    specs,
    crumbs: [
      o.homeCrumb,
      o.catalogCrumb,
      ...p.breadcrumb.map((n, i) => ({
        name: n.name,
        href: joinPath(
          o.catalogBase,
          p.breadcrumb.slice(0, i + 1).map((x) => x.slug),
        ),
      })),
    ],
  };
}

export const toDecimal = (minor: number): string => (minor / 100).toFixed(2);

/** Product + BreadcrumbList structured data from real data (AZN, availability per variant). */
export function productJsonLd(
  p: PublicProductDetail,
  m: ProductModel,
  o: { url: string; absolute: (path: string) => string },
): unknown[] {
  const firstImage = m.images[0];
  const sku = p.variants.find((v) => v.id === p.defaultVariantId)?.sku ?? p.variants[0]?.sku;
  const offers = p.variants.map((v) => ({
    '@type': 'Offer',
    sku: v.sku,
    url: o.url,
    price: toDecimal(v.price.amountMinor),
    priceCurrency: 'AZN',
    availability: v.inStock ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock',
  }));
  return [
    {
      '@context': 'https://schema.org',
      '@type': 'Product',
      name: p.name,
      ...(p.description ? { description: p.description.slice(0, 500) } : {}),
      ...(sku ? { sku } : {}),
      ...(p.brand ? { brand: { '@type': 'Brand', name: p.brand.name } } : {}),
      ...(firstImage ? { image: [o.absolute(firstImage.src)] } : {}),
      offers: offers.length === 1 ? offers[0] : offers,
    },
    {
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: [...m.crumbs, { name: p.name, href: o.url }].map((c, i) => ({
        '@type': 'ListItem',
        position: i + 1,
        name: c.name,
        item: o.absolute(c.href),
      })),
    },
  ];
}

export const productHref = (base: string, slug: string): string =>
  `${base}/${encodeURIComponent(slug)}`;
