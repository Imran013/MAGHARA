// Public gift box read API (backlog S2.8/S4.2 public side). Framework-free: safe for client code.
import { z } from 'zod';
import { LOCALES, type Locale } from './locales';
import {
  DEFAULT_PUBLIC_LIMIT,
  MAX_CURSOR_CHARS,
  productDetailParams,
  productDetailQuery,
  type PublicImage,
  type PublicMoney,
} from './catalog-public';

export const BOX_SORTS = ['newest', 'price', '-price'] as const;
export type BoxSort = (typeof BOX_SORTS)[number];

const CURSOR_CHARS = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;

/** Unknown parameters are ignored, as on the product listing. */
export const boxListQuery = z.looseObject({
  locale: z.enum(LOCALES).default('az'),
  sort: z.enum(BOX_SORTS).default('newest'),
  limit: z
    .string()
    .regex(/^\d{1,3}$/)
    .transform(Number)
    .pipe(z.int().min(1).max(100))
    .optional()
    .transform((v) => v ?? DEFAULT_PUBLIC_LIMIT),
  cursor: z.string().max(MAX_CURSOR_CHARS).regex(CURSOR_CHARS).optional(),
});
export type BoxListQuery = z.output<typeof boxListQuery>;

export const boxDetailQuery = productDetailQuery;
export const boxDetailParams = productDetailParams;

/** Why a box cannot be bought now; null when it can. */
export type BoxUnavailableReason = 'no-contents' | 'packaging' | 'component' | 'stock';

export interface PublicBoxItem {
  readonly id: string;
  readonly slug: string;
  readonly name: string;
  readonly price: PublicMoney;
  readonly compareAt: PublicMoney | null;
  readonly image: PublicImage | null;
  readonly ageRestricted: boolean;
  /** Boxes that can be assembled and sold now. */
  readonly availableUnits: number;
  readonly available: boolean;
  readonly unavailableReason: BoxUnavailableReason | null;
  /** Number of pieces inside (sum of component quantities). */
  readonly itemCount: number;
  readonly defaultVariantId: string | null;
  readonly contentLocale: Locale;
}

export interface PublicBoxList {
  readonly items: readonly PublicBoxItem[];
  readonly nextCursor: string | null;
  /** First page only: number of published boxes. */
  readonly total?: number;
}

export interface PublicBoxComponent {
  readonly productSlug: string;
  readonly name: string;
  readonly quantity: number;
  readonly image: PublicImage | null;
  readonly available: boolean;
}

export interface PublicBoxPackaging {
  readonly name: string;
  readonly image: PublicImage | null;
}

export interface PublicBoxDetail extends PublicBoxItem {
  readonly description: string | null;
  readonly seoTitle: string | null;
  readonly seoDescription: string | null;
  readonly breadcrumb: readonly { readonly slug: string; readonly name: string }[];
  readonly media: readonly PublicImage[];
  readonly packaging: PublicBoxPackaging | null;
  /** Visible (published) components only; hidden ones never appear, they only make the box unavailable. */
  readonly components: readonly PublicBoxComponent[];
}
