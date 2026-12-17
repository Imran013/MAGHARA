import type { AdminBlockView, BlockType } from '@/contracts/content';
import { bakuToIso, isoToBaku } from '../promotions/promotions-view';
import { isSafeHref, isUuid, splitLines } from './content-view';

export type ContentKey = 'title' | 'subtitle' | 'ctaLabel' | 'text' | 'bodyMarkdown';

export interface ContentSpec {
  key: ContentKey;
  label: 'fieldTitle' | 'fieldSubtitle' | 'fieldCtaLabel' | 'fieldText' | 'fieldBody';
  max: number;
  required: boolean;
  multiline: boolean;
}

const spec = (
  key: ContentKey,
  label: ContentSpec['label'],
  max: number,
  required: boolean,
  multiline = false,
): ContentSpec => ({ key, label, max, required, multiline });

/** Per-locale text fields of each block type (mirrors `blockContentSchemas`). */
export const CONTENT_SPECS: Record<BlockType, readonly ContentSpec[]> = {
  hero: [
    spec('title', 'fieldTitle', 120, true),
    spec('subtitle', 'fieldSubtitle', 300, false),
    spec('ctaLabel', 'fieldCtaLabel', 40, false),
  ],
  collection: [spec('title', 'fieldTitle', 120, true)],
  category_tiles: [spec('title', 'fieldTitle', 120, false)],
  banner: [
    spec('text', 'fieldText', 300, true, true),
    spec('ctaLabel', 'fieldCtaLabel', 40, false),
  ],
  rich_text: [spec('bodyMarkdown', 'fieldBody', 20_000, true, true)],
};

export interface BlockDraft {
  status: 'draft' | 'published';
  startsAt: string;
  endsAt: string;
  config: Record<string, string>;
  az: Record<string, string>;
  en: Record<string, string> | null;
}

const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const lines = (v: unknown): string => (Array.isArray(v) ? v.map(String).join('\n') : '');

export function emptyContent(type: BlockType): Record<string, string> {
  return Object.fromEntries(CONTENT_SPECS[type].map((s) => [s.key, '']));
}

export function newDraft(type: BlockType): BlockDraft {
  return {
    status: 'draft',
    startsAt: '',
    endsAt: '',
    config: { align: 'left', tone: 'info', limit: '8' },
    az: emptyContent(type),
    en: null,
  };
}

function contentDraft(type: BlockType, raw: Record<string, unknown> | undefined) {
  return Object.fromEntries(CONTENT_SPECS[type].map((s) => [s.key, str(raw?.[s.key])]));
}

export function draftFromView(view: AdminBlockView): BlockDraft {
  const c = view.config;
  return {
    status: view.status,
    startsAt: view.startsAt ? isoToBaku(view.startsAt) : '',
    endsAt: view.endsAt ? isoToBaku(view.endsAt) : '',
    config: {
      mediaId: str(c['mediaId']),
      align: str(c['align']) || 'left',
      ctaHref: str(c['ctaHref']),
      categoryId: str(c['categoryId']),
      productIds: lines(c['productIds']),
      limit: String(c['limit'] ?? 8),
      categoryIds: lines(c['categoryIds']),
      href: str(c['href']),
      tone: str(c['tone']) || 'info',
    },
    az: contentDraft(view.type, view.translations.az),
    en: view.translations.en ? contentDraft(view.type, view.translations.en) : null,
  };
}

/** Config object sent to the API, trimmed to the keys the type allows (the schema is strict). */
export function buildConfig(type: BlockType, c: Record<string, string>): Record<string, unknown> {
  const nul = (v: string | undefined) => (v && v.trim() ? v.trim() : null);
  switch (type) {
    case 'hero':
      return {
        mediaId: nul(c['mediaId']),
        align: c['align'] === 'center' ? 'center' : 'left',
        ctaHref: nul(c['ctaHref']),
      };
    case 'collection':
      return {
        categoryId: nul(c['categoryId']),
        productIds: splitLines(c['productIds'] ?? ''),
        limit: Number(c['limit'] || 8),
      };
    case 'category_tiles':
      return { categoryIds: splitLines(c['categoryIds'] ?? '') };
    case 'banner':
      return {
        href: nul(c['href']),
        mediaId: nul(c['mediaId']),
        tone: c['tone'] === 'promo' ? 'promo' : 'info',
      };
    case 'rich_text':
      return {};
  }
}

export function buildContent(type: BlockType, d: Record<string, string>): Record<string, unknown> {
  return Object.fromEntries(
    CONTENT_SPECS[type].flatMap((s): [string, string | null][] => {
      const v = (d[s.key] ?? '').trim();
      if (v) return [[s.key, v]];
      return s.required ? [[s.key, '']] : [[s.key, null]];
    }),
  );
}

export type BlockErrorKey = 'required' | 'href' | 'uuid' | 'schedule';
/** Field id -> error key; empty when the draft can be sent. */
export function validateDraft(type: BlockType, d: BlockDraft): Record<string, BlockErrorKey> {
  const out: Record<string, BlockErrorKey> = {};
  const checkContent = (prefix: string, values: Record<string, string>) => {
    for (const s of CONTENT_SPECS[type]) {
      if (s.required && !(values[s.key] ?? '').trim()) out[`${prefix}.${s.key}`] = 'required';
    }
  };
  checkContent('az', d.az);
  if (d.en) checkContent('en', d.en);
  const c = d.config;
  for (const key of ['mediaId', 'categoryId'] as const) {
    const v = (c[key] ?? '').trim();
    if (v && !isUuid(v) && (type !== 'banner' || key === 'mediaId')) out[key] = 'uuid';
  }
  for (const key of ['productIds', 'categoryIds'] as const) {
    if (
      type === 'category_tiles' &&
      key === 'categoryIds' &&
      splitLines(c[key] ?? '').length === 0
    ) {
      out[key] = 'required';
    }
    if (splitLines(c[key] ?? '').some((id) => !isUuid(id))) out[key] = 'uuid';
  }
  for (const key of ['ctaHref', 'href'] as const) {
    const v = (c[key] ?? '').trim();
    if (v && !isSafeHref(v)) out[key] = 'href';
  }
  const starts = d.startsAt ? bakuToIso(d.startsAt) : null;
  const ends = d.endsAt ? bakuToIso(d.endsAt) : null;
  if (starts && ends && Date.parse(ends) <= Date.parse(starts)) out['endsAt'] = 'schedule';
  return out;
}

export function scheduleIso(local: string): string | null {
  return local ? bakuToIso(local) : null;
}

/** Display title of a stored block for lists (first text field of the az content). */
export function blockTitle(view: AdminBlockView): string {
  const az = view.translations.az ?? {};
  for (const key of ['title', 'text', 'bodyMarkdown'] as const) {
    const v = az[key];
    if (typeof v === 'string' && v.trim()) return v.trim().slice(0, 80);
  }
  return '';
}
