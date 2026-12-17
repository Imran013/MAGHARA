// Public catalog read API (ADR-022 section 2.4, backlog S2.6/S2.7). Framework-free: safe for client code.
import { z } from 'zod';
import { LOCALES, type Locale } from './locales';

export const PUBLIC_KINDS = ['standard', 'gift_box'] as const;
export type PublicKind = (typeof PUBLIC_KINDS)[number];

/** Sort keys the listing accepts. `relevance` belongs to search and is rejected here. `position` = newest. */
export const PUBLIC_SORTS = ['newest', 'price', '-price', 'position'] as const;
export type PublicSort = (typeof PUBLIC_SORTS)[number];

export const MAX_BRANDS = 20;
export const MAX_ATTR_KEYS = 10;
export const MAX_ATTR_VALUES = 20;
export const MAX_QUERY_PARAMS = 64;
export const MAX_QUERY_BYTES = 2048;
export const MAX_CURSOR_CHARS = 512;
export const DEFAULT_PUBLIC_LIMIT = 24;
export const MAX_PRICE_MINOR = 1_000_000_000_000;

export const SLUG_RULE = /^[a-z0-9][a-z0-9-]{0,79}$/;
const ATTR_CODE = /^[a-z0-9_]{1,40}$/;
const OPTION_CODE = /^[a-z0-9][a-z0-9_-]{0,60}$/;
/** Base64url payload, a dot, base64url MAC. Checked before anything is decoded. */
const CURSOR_CHARS = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;

const locale = z.enum(LOCALES).default('az');
const slug = z.string().regex(SLUG_RULE);

/** A parameter that may repeat; always an array. */
const repeated = <T extends z.ZodType>(item: T, max: number) =>
  z.preprocess((v) => (v === undefined || Array.isArray(v) ? v : [v]), z.array(item).max(max));

/** Whole qepik parsed from digits only (never `z.coerce.number()`), within the money cap. */
const minor = z
  .string()
  .regex(/^\d{1,13}$/)
  .transform(Number)
  .pipe(z.int().min(0).max(MAX_PRICE_MINOR));

const limit = z
  .string()
  .regex(/^\d{1,3}$/)
  .transform(Number)
  .pipe(z.int().min(1).max(100));

export interface PublicAttrFilter {
  readonly code: string;
  readonly values: readonly string[];
}

export const productListQuery = z
  .looseObject({
    locale,
    category: slug.optional(),
    kind: z.enum(PUBLIC_KINDS).optional(),
    boxEligible: z.literal('true').optional(),
    brand: repeated(slug, MAX_BRANDS).optional(),
    priceMin: minor.optional(),
    priceMax: minor.optional(),
    inStock: z.literal('true').optional(),
    sort: z.enum(PUBLIC_SORTS).default('newest'),
    limit: limit.default(DEFAULT_PUBLIC_LIMIT),
    cursor: z.string().max(MAX_CURSOR_CHARS).regex(CURSOR_CHARS).optional(),
  })
  .transform((raw, ctx) => {
    const {
      locale: loc,
      category,
      kind,
      boxEligible,
      brand,
      priceMin,
      priceMax,
      inStock,
      sort,
      limit: lim,
      cursor,
      ...rest
    } = raw;
    if (priceMin !== undefined && priceMax !== undefined && priceMin > priceMax) {
      ctx.addIssue({ code: 'custom', path: ['priceMin'], message: 'priceMin_gt_priceMax' });
    }
    if (boxEligible !== undefined && kind === 'gift_box') {
      ctx.addIssue({ code: 'custom', path: ['kind'], message: 'boxEligible_requires_standard' });
    }
    const attr: PublicAttrFilter[] = [];
    for (const [key, value] of Object.entries(rest)) {
      if (!key.startsWith('attr.')) continue; // unknown parameters are ignored
      const code = key.slice(5);
      if (!ATTR_CODE.test(code)) {
        ctx.addIssue({
          code: 'invalid_format',
          format: 'regex',
          path: [key],
          message: 'attr_code',
        });
        continue;
      }
      const list = Array.isArray(value) ? value : [value];
      if (
        typeof value !== 'string' &&
        !(Array.isArray(value) && value.every((v) => typeof v === 'string'))
      ) {
        ctx.addIssue({ code: 'invalid_type', expected: 'string', path: [key], input: value });
        continue;
      }
      if (list.length > MAX_ATTR_VALUES) {
        ctx.addIssue({
          code: 'too_big',
          origin: 'array',
          maximum: MAX_ATTR_VALUES,
          path: [key],
          input: list,
        });
        continue;
      }
      if (!list.every((v) => OPTION_CODE.test(v))) {
        ctx.addIssue({
          code: 'invalid_format',
          format: 'regex',
          path: [key],
          message: 'attr_value',
        });
        continue;
      }
      attr.push({ code, values: [...new Set(list)].sort() });
    }
    if (attr.length > MAX_ATTR_KEYS) {
      ctx.addIssue({
        code: 'too_big',
        origin: 'array',
        maximum: MAX_ATTR_KEYS,
        path: ['attr'],
        input: attr,
      });
    }
    attr.sort((a, b) => (a.code < b.code ? -1 : a.code > b.code ? 1 : 0));
    return {
      locale: loc,
      ...(category !== undefined ? { category } : {}),
      ...(kind !== undefined ? { kind } : {}),
      boxEligible: boxEligible === 'true',
      brand: [...new Set(brand ?? [])].sort(),
      ...(priceMin !== undefined ? { priceMin } : {}),
      ...(priceMax !== undefined ? { priceMax } : {}),
      attr: attr as readonly PublicAttrFilter[],
      inStock: inStock === 'true',
      sort,
      limit: lim,
      ...(cursor !== undefined ? { cursor } : {}),
    };
  });
export type ProductListQuery = z.output<typeof productListQuery>;

export const categoryListQuery = z.looseObject({
  locale,
  boxEligible: z.literal('true').optional(),
  category: slug.optional(),
});
export type CategoryListQuery = z.output<typeof categoryListQuery>;

export const productDetailQuery = z.looseObject({ locale });
export type ProductDetailQuery = z.output<typeof productDetailQuery>;

export const productDetailParams = z.object({ slug: z.string().max(200) });

// ---- Response shapes -------------------------------------------------------------------------

export interface PublicMoney {
  readonly amountMinor: number;
  readonly currency: 'AZN';
}

export interface PublicImageVariant {
  readonly width: number;
  readonly format: 'avif' | 'webp' | 'jpeg';
  readonly url: string;
}

export interface PublicImage {
  readonly mediaId: string;
  readonly alt: string | null;
  readonly width: number;
  readonly height: number;
  readonly variants: readonly PublicImageVariant[];
}

export interface PublicBrand {
  readonly slug: string;
  readonly name: string;
}

export interface PublicProductItem {
  readonly id: string;
  readonly slug: string;
  readonly kind: PublicKind;
  readonly name: string;
  readonly brand: PublicBrand | null;
  readonly priceFrom: PublicMoney;
  readonly priceTo: PublicMoney;
  readonly compareAt: PublicMoney | null;
  /** `priceFrom` after the best automatic promotion; when set, show it as current and `priceFrom` struck through. */
  readonly discountedPrice?: PublicMoney | null;
  readonly promotionLabel?: string | null;
  readonly image: PublicImage | null;
  readonly inStock: boolean;
  readonly boxEligible: boolean;
  readonly ageRestricted: boolean;
  readonly defaultVariantId: string | null;
  readonly variantCount: number;
  readonly contentLocale: Locale;
}

export interface BrandFacet {
  readonly kind: 'brand';
  readonly display: 'checkbox';
  readonly values: readonly {
    readonly value: string;
    readonly label: string;
    readonly count: number;
    readonly selected: boolean;
  }[];
}

export interface PriceFacet {
  readonly kind: 'price';
  readonly display: 'range';
  readonly min: PublicMoney | null;
  readonly max: PublicMoney | null;
}

export interface AppliedFilters {
  readonly locale: Locale;
  readonly category: string | null;
  readonly kind: PublicKind | null;
  readonly boxEligible: boolean;
  readonly brand: readonly string[];
  readonly priceMin: number | null;
  readonly priceMax: number | null;
  readonly attr: Readonly<Record<string, readonly string[]>>;
  readonly inStock: boolean;
  readonly sort: PublicSort;
}

export interface PublicProductList {
  readonly items: readonly PublicProductItem[];
  readonly nextCursor: string | null;
  /** First page only. */
  readonly facets?: readonly (BrandFacet | PriceFacet)[];
  /** First page only: number of products matching every filter. */
  readonly total?: number;
  readonly appliedFilters: AppliedFilters;
}

export interface PublicCategoryNode {
  readonly id: string;
  readonly slug: string;
  readonly name: string;
  readonly position: number;
  readonly image: PublicImage | null;
  readonly contentLocale: Locale;
  readonly children: readonly PublicCategoryNode[];
}

export interface PublicCategoryTree {
  readonly items: readonly PublicCategoryNode[];
  /** Present when `category` is given: root-to-category path. */
  readonly breadcrumb?: readonly { readonly slug: string; readonly name: string }[];
}

export interface PublicVariant {
  readonly id: string;
  readonly sku: string;
  readonly price: PublicMoney;
  readonly compareAt: PublicMoney | null;
  /** `price` after the best automatic promotion; when set, show it as current and `price` struck through. */
  readonly discountedPrice?: PublicMoney | null;
  readonly promotionLabel?: string | null;
  readonly available: number;
  readonly inStock: boolean;
  readonly options: readonly {
    readonly attribute: { readonly code: string; readonly name: string };
    readonly option: { readonly code: string; readonly label: string };
  }[];
}

export interface PublicAttribute {
  readonly code: string;
  readonly name: string;
  readonly type: 'single_select' | 'multi_select' | 'number' | 'boolean' | 'text';
  readonly options?: readonly { readonly code: string; readonly label: string }[];
  readonly number?: number;
  readonly boolean?: boolean;
  readonly text?: string;
}

export interface PublicProductDetail {
  readonly id: string;
  readonly slug: string;
  readonly kind: PublicKind;
  readonly name: string;
  readonly description: string | null;
  readonly seoTitle: string | null;
  readonly seoDescription: string | null;
  readonly brand: PublicBrand | null;
  readonly breadcrumb: readonly { readonly slug: string; readonly name: string }[];
  readonly media: readonly PublicImage[];
  readonly variants: readonly PublicVariant[];
  readonly attributes: readonly PublicAttribute[];
  readonly priceFrom: PublicMoney;
  readonly priceTo: PublicMoney;
  readonly inStock: boolean;
  readonly boxEligible: boolean;
  readonly soldSeparately: boolean;
  readonly ageRestricted: boolean;
  readonly defaultVariantId: string | null;
  readonly contentLocale: Locale;
  readonly alternates: { readonly az: string; readonly en: string | null };
}
