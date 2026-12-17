// Request/response contracts for the content API (M9): public reads under `/api/v1/content/**`
// and staff administration under `/api/v1/admin/{pages,home-blocks,navigation,settings}`.
// Framework-free: safe for client code.
import { z } from 'zod';
import { LOCALES, type Locale } from './locales';

export const CONTENT_SLUG_RULE = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const slug = z.string().max(80).regex(CONTENT_SLUG_RULE);
const locale = z.enum(LOCALES).default('az');
const version = z.int().min(1).max(2_147_483_647);
const instant = z.iso.datetime({ offset: true });

/** Link target: `https://...` or a site-relative path. Never `javascript:`, `data:`, `//host`. */
export function isSafeHref(value: string): boolean {
  if (value.length === 0 || value.length > 500) return false;
  if (/[\u0000-\u0020\u007f-\u009f\\]/.test(value)) return false;
  if (value.startsWith('/')) return !value.startsWith('//');
  return /^https:\/\/[^/]/i.test(value);
}
export const safeHref = z.string().refine(isSafeHref, 'Must be an https URL or a relative path.');

// ---- Markdown AST (output of the server-side renderer; never HTML) ---------------------------

export type MdInline =
  | { type: 'text'; text: string }
  | { type: 'code'; text: string }
  | { type: 'strong'; children: MdInline[] }
  | { type: 'em'; children: MdInline[] }
  | { type: 'link'; href: string; children: MdInline[] }
  | { type: 'break' };

export type MdBlock =
  | { type: 'paragraph'; children: MdInline[] }
  | { type: 'heading'; level: 1 | 2 | 3 | 4 | 5 | 6; children: MdInline[] }
  | { type: 'list'; ordered: boolean; items: MdInline[][] }
  | { type: 'blockquote'; children: MdBlock[] }
  | { type: 'code'; text: string }
  | { type: 'rule' };

// ---- Home block configs ----------------------------------------------------------------------

const mediaId = z.uuid();

/** Language-neutral part of a block (`home_blocks.config`). */
export const blockConfigSchemas = {
  hero: z.strictObject({
    mediaId: mediaId.nullable().default(null),
    align: z.enum(['left', 'center']).default('left'),
    ctaHref: safeHref.nullable().default(null),
  }),
  collection: z.strictObject({
    categoryId: z.uuid().nullable().default(null),
    productIds: z.array(z.uuid()).max(12).default([]),
    limit: z.int().min(1).max(12).default(8),
  }),
  category_tiles: z.strictObject({
    categoryIds: z.array(z.uuid()).min(1).max(12),
  }),
  banner: z.strictObject({
    href: safeHref.nullable().default(null),
    mediaId: mediaId.nullable().default(null),
    tone: z.enum(['info', 'promo']).default('info'),
  }),
  rich_text: z.strictObject({}),
} as const;

const text = (max: number) => z.string().trim().min(1).max(max);

/** Per-locale part of a block (`home_block_translations.content`). */
export const blockContentSchemas = {
  hero: z.strictObject({
    title: text(120),
    subtitle: text(300).nullable().default(null),
    ctaLabel: text(40).nullable().default(null),
  }),
  collection: z.strictObject({ title: text(120) }),
  category_tiles: z.strictObject({ title: text(120).nullable().default(null) }),
  banner: z.strictObject({
    text: text(300),
    ctaLabel: text(40).nullable().default(null),
  }),
  rich_text: z.strictObject({ bodyMarkdown: z.string().min(1).max(20_000) }),
} as const;

export const BLOCK_TYPES = ['hero', 'collection', 'category_tiles', 'banner', 'rich_text'] as const;
export type BlockType = (typeof BLOCK_TYPES)[number];

/** One block as stored: type plus validated config and content (discriminated by `type`). */
export const storedBlockSchema = z.discriminatedUnion('type', [
  z.strictObject({
    type: z.literal('hero'),
    config: blockConfigSchemas.hero,
    content: blockContentSchemas.hero,
  }),
  z.strictObject({
    type: z.literal('collection'),
    config: blockConfigSchemas.collection,
    content: blockContentSchemas.collection,
  }),
  z.strictObject({
    type: z.literal('category_tiles'),
    config: blockConfigSchemas.category_tiles,
    content: blockContentSchemas.category_tiles,
  }),
  z.strictObject({
    type: z.literal('banner'),
    config: blockConfigSchemas.banner,
    content: blockContentSchemas.banner,
  }),
  z.strictObject({
    type: z.literal('rich_text'),
    config: blockConfigSchemas.rich_text,
    content: blockContentSchemas.rich_text,
  }),
]);
export type StoredBlock = z.output<typeof storedBlockSchema>;

// ---- Public read -----------------------------------------------------------------------------

export const publicContentQuery = z.looseObject({ locale });
export type PublicContentQuery = z.output<typeof publicContentQuery>;
export const publicPageParams = z.object({ slug: z.string().max(200) });

export interface PublicPageView {
  readonly slug: string;
  readonly locale: Locale;
  readonly title: string;
  readonly body: MdBlock[];
  readonly seoTitle: string | null;
  readonly seoDescription: string | null;
  readonly noindex: boolean;
  readonly publishedAt: string;
  /** Other locales this page exists in, with their slugs (hreflang). */
  readonly alternates: { locale: Locale; slug: string }[];
}

export interface PublicHomeBlock {
  readonly id: string;
  readonly type: BlockType;
  readonly position: number;
  readonly config: Record<string, unknown>;
  /** Localised text; for `rich_text` the Markdown is replaced by `body` (AST). */
  readonly content: Record<string, unknown>;
  /** Locale of `content` (`az` when the requested locale has no translation). */
  readonly contentLocale: Locale;
}
export interface PublicHomeView {
  readonly locale: Locale;
  readonly blocks: PublicHomeBlock[];
}

export type PublicNavTarget =
  | { kind: 'page'; slug: string }
  | { kind: 'category'; slug: string }
  | { kind: 'url'; url: string };
export interface PublicNavItem {
  readonly id: string;
  readonly label: string;
  readonly target: PublicNavTarget;
  readonly children: PublicNavItem[];
}
export interface PublicNavigationView {
  readonly locale: Locale;
  readonly menus: { header: PublicNavItem[]; footer: PublicNavItem[] };
}

// ---- Contact settings ------------------------------------------------------------------------

const contactText = (max: number) => z.string().trim().min(1).max(max);
export const contactSettingsSchema = z.strictObject({
  legalName: contactText(160),
  taxId: contactText(40),
  address: contactText(300),
  phone: contactText(40),
  email: contactText(120).refine(
    (v) => v.startsWith('[DEMO]') || z.email().safeParse(v).success,
    'Must be an email address.',
  ),
  workingHours: contactText(200),
});
export type ContactSettings = z.output<typeof contactSettingsSchema>;

/** Shown until the owner answers Q-01. Clearly marked, never presented as real data. */
export const CONTACT_DEFAULTS: ContactSettings = {
  legalName: '[DEMO] MAĞARA MMC',
  taxId: '[DEMO] 0000000000',
  address: '[DEMO] Bakı, Azərbaycan',
  phone: '[DEMO] +994 00 000 00 00',
  email: '[DEMO] info@example.invalid',
  workingHours: '[DEMO] B.e-Cümə 10:00-19:00',
};

export const adminSettingsPatchBody = z.strictObject({
  contact: contactSettingsSchema
    .partial()
    .refine((v) => Object.keys(v).length > 0, 'At least one field is required.'),
});
export type AdminSettingsPatchBody = z.output<typeof adminSettingsPatchBody>;
export interface AdminSettingsView {
  readonly contact: ContactSettings;
  readonly updatedAt: string | null;
}

// ---- Admin pages -----------------------------------------------------------------------------

export const adminPageTranslationBody = z.strictObject({
  slug: slug.optional(),
  title: z.string().trim().min(1).max(160),
  bodyMarkdown: z.string().max(100_000).default(''),
  seoTitle: z.string().trim().min(1).max(70).nullable().default(null),
  seoDescription: z.string().trim().min(1).max(200).nullable().default(null),
  noindex: z.boolean().default(false),
});
export type AdminPageTranslationBody = z.output<typeof adminPageTranslationBody>;

export const adminPageCreateBody = z.strictObject({
  translations: z.strictObject({
    az: adminPageTranslationBody,
    en: adminPageTranslationBody.optional(),
  }),
});
export type AdminPageCreateBody = z.output<typeof adminPageCreateBody>;

/** `en: null` removes the English translation; `az` can be replaced but not removed. */
export const adminPageUpdateBody = z.strictObject({
  version,
  translations: z.strictObject({
    az: adminPageTranslationBody.optional(),
    en: adminPageTranslationBody.nullable().optional(),
  }),
});
export type AdminPageUpdateBody = z.output<typeof adminPageUpdateBody>;

export const adminVersionBody = z.strictObject({ version });
export type AdminVersionBody = z.output<typeof adminVersionBody>;

export const adminPageListQuery = z.strictObject({
  limit: z
    .string()
    .regex(/^\d{1,3}$/)
    .transform(Number)
    .pipe(z.int().min(1).max(200))
    .optional(),
  offset: z
    .string()
    .regex(/^\d{1,6}$/)
    .transform(Number)
    .optional(),
  q: z.string().trim().min(1).max(100).optional(),
  status: z.enum(['draft', 'published', 'archived']).optional(),
});
export type AdminPageListQuery = z.output<typeof adminPageListQuery>;

export interface AdminPageTranslationView {
  readonly slug: string;
  readonly title: string;
  readonly bodyMarkdown: string;
  readonly seoTitle: string | null;
  readonly seoDescription: string | null;
  readonly noindex: boolean;
}
export interface AdminPageView {
  readonly id: string;
  readonly key: string | null;
  readonly status: 'draft' | 'published' | 'archived';
  readonly publishedAt: string | null;
  readonly version: number;
  readonly translations: { az?: AdminPageTranslationView; en?: AdminPageTranslationView };
  readonly createdAt: string;
  readonly updatedAt: string;
}
export interface AdminPageListItem {
  readonly id: string;
  readonly key: string | null;
  readonly status: 'draft' | 'published' | 'archived';
  readonly title: string | null;
  readonly slug: string | null;
  readonly locales: Locale[];
  readonly publishedAt: string | null;
  readonly version: number;
  readonly updatedAt: string;
}

// ---- Admin home blocks -----------------------------------------------------------------------

const blockStatus = z.enum(['draft', 'published']);
const rawObject = z.record(z.string(), z.unknown());

const blockTranslations = z.strictObject({
  az: rawObject,
  en: rawObject.optional(),
});

const blockSchedule = {
  startsAt: instant.nullable().default(null),
  endsAt: instant.nullable().default(null),
};

export const adminBlockCreateBody = z.strictObject({
  type: z.enum(BLOCK_TYPES),
  status: blockStatus.default('draft'),
  ...blockSchedule,
  config: rawObject.default({}),
  translations: blockTranslations,
});
export type AdminBlockCreateBody = z.output<typeof adminBlockCreateBody>;

export const adminBlockUpdateBody = z.strictObject({
  version,
  status: blockStatus.optional(),
  startsAt: instant.nullable().optional(),
  endsAt: instant.nullable().optional(),
  config: rawObject.optional(),
  translations: z
    .strictObject({
      az: rawObject.optional(),
      en: rawObject.nullable().optional(),
    })
    .optional(),
});
export type AdminBlockUpdateBody = z.output<typeof adminBlockUpdateBody>;

export const adminBlockReorderBody = z.strictObject({
  ids: z.array(z.uuid()).min(1).max(200),
});
export type AdminBlockReorderBody = z.output<typeof adminBlockReorderBody>;

export const adminBlockPreviewQuery = z.strictObject({
  locale,
  at: instant.optional(),
});
export type AdminBlockPreviewQuery = z.output<typeof adminBlockPreviewQuery>;

export interface AdminBlockView {
  readonly id: string;
  readonly type: BlockType;
  readonly position: number;
  readonly status: 'draft' | 'published';
  readonly startsAt: string | null;
  readonly endsAt: string | null;
  readonly config: Record<string, unknown>;
  readonly translations: { az?: Record<string, unknown>; en?: Record<string, unknown> };
  readonly version: number;
  readonly createdAt: string;
  readonly updatedAt: string;
}
export interface AdminBlockPreviewItem {
  readonly id: string;
  readonly type: BlockType;
  readonly position: number;
  readonly status: 'draft' | 'published';
  readonly startsAt: string | null;
  readonly endsAt: string | null;
  /** Would a visitor see it at the preview instant (published and inside its schedule). */
  readonly visible: boolean;
  /** Rendered block; null when the stored config is invalid. */
  readonly block: PublicHomeBlock | null;
}

// ---- Admin navigation ------------------------------------------------------------------------

const navLabels = z.strictObject({ az: text(80), en: text(80).optional() });

const navLeaf = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('page'),
    pageId: z.uuid(),
    labels: navLabels,
    status: blockStatus.default('published'),
  }),
  z.strictObject({
    kind: z.literal('category'),
    categoryId: z.uuid(),
    labels: navLabels,
    status: blockStatus.default('published'),
  }),
  z.strictObject({
    kind: z.literal('url'),
    url: safeHref,
    labels: navLabels,
    status: blockStatus.default('published'),
  }),
]);
export type AdminNavLeafBody = z.output<typeof navLeaf>;

/** One level of children only: a child cannot have children (the schema has no such key). */
const navItem = z.union([
  z.strictObject({
    kind: z.literal('page'),
    pageId: z.uuid(),
    labels: navLabels,
    status: blockStatus.default('published'),
    children: z.array(navLeaf).max(20).default([]),
  }),
  z.strictObject({
    kind: z.literal('category'),
    categoryId: z.uuid(),
    labels: navLabels,
    status: blockStatus.default('published'),
    children: z.array(navLeaf).max(20).default([]),
  }),
  z.strictObject({
    kind: z.literal('url'),
    url: safeHref,
    labels: navLabels,
    status: blockStatus.default('published'),
    children: z.array(navLeaf).max(20).default([]),
  }),
]);
export type AdminNavItemBody = z.output<typeof navItem>;

export const adminNavigationPutBody = z
  .strictObject({
    header: z.array(navItem).max(20).optional(),
    footer: z.array(navItem).max(40).optional(),
  })
  .refine((v) => v.header !== undefined || v.footer !== undefined, 'Provide header and/or footer.');
export type AdminNavigationPutBody = z.output<typeof adminNavigationPutBody>;

export interface AdminNavItemView {
  readonly id: string;
  readonly kind: 'page' | 'category' | 'url';
  readonly pageId: string | null;
  readonly categoryId: string | null;
  readonly url: string | null;
  readonly status: 'draft' | 'published';
  readonly labels: { az?: string; en?: string };
  readonly children: AdminNavItemView[];
}
export interface AdminNavigationView {
  readonly header: AdminNavItemView[];
  readonly footer: AdminNavItemView[];
}
