import { z } from 'zod';
import { MAX_BOX_SLOTS, MAX_GIFT_MESSAGE } from '@/contracts/box-builder';

/** Draft kept in sessionStorage (docs/design/box-builder.md section 2). Prices are never stored. */
export const STORAGE_KEY = 'mg.box-builder.v1';
export type Step = 1 | 2 | 3 | 4;

const line = z.strictObject({
  variantId: z.uuid(),
  quantity: z.int().min(1).max(MAX_BOX_SLOTS),
  /** Display-only metadata so the list survives a reload without refetching the catalog. */
  name: z.string().max(300),
  variantLabel: z.string().max(300).nullable(),
  image: z.string().max(600).nullable(),
  lang: z.enum(['az', 'en']).nullable(),
});
export type DraftLine = z.output<typeof line>;

const draftSchema = z.strictObject({
  packagingId: z.uuid().nullable(),
  items: z.array(line).max(MAX_BOX_SLOTS),
  giftMessage: z.string().max(1000),
  step: z.int().min(1).max(4),
});
export interface Draft {
  readonly packagingId: string | null;
  readonly items: readonly DraftLine[];
  readonly giftMessage: string;
  readonly step: Step;
}

export const EMPTY_DRAFT: Draft = { packagingId: null, items: [], giftMessage: '', step: 1 };

/** Invalid or stale storage is dropped silently. */
export function parseDraft(raw: string | null): Draft | null {
  if (!raw) return null;
  try {
    const parsed = draftSchema.safeParse(JSON.parse(raw));
    if (!parsed.success) return null;
    const d = parsed.data;
    const seen = new Set<string>();
    for (const i of d.items) {
      if (seen.has(i.variantId)) return null;
      seen.add(i.variantId);
    }
    return { ...d, step: d.step as Step };
  } catch {
    return null;
  }
}

export type DraftAction =
  | { type: 'hydrate'; draft: Draft }
  | { type: 'packaging'; id: string }
  | { type: 'clearPackaging' }
  | { type: 'add'; line: DraftLine }
  | { type: 'quantity'; variantId: string; quantity: number }
  | { type: 'remove'; variantId: string }
  | { type: 'move'; variantId: string; by: -1 | 1 }
  | { type: 'message'; text: string }
  | { type: 'step'; step: Step }
  | { type: 'reset' };

export function usedSlots(items: readonly { quantity: number }[]): number {
  return items.reduce((n, i) => n + i.quantity, 0);
}

/** Highest step the draft allows (step 2 needs packaging, 3 needs an item, 4 follows 3). */
export function maxStep(d: Pick<Draft, 'packagingId' | 'items'>): Step {
  if (!d.packagingId) return 1;
  if (d.items.length === 0) return 2;
  return 4;
}

export function clampStep(step: number, d: Pick<Draft, 'packagingId' | 'items'>): Step {
  const s = Math.min(Math.max(Math.trunc(step) || 1, 1), maxStep(d));
  return s as Step;
}

export function draftReducer(state: Draft, a: DraftAction): Draft {
  switch (a.type) {
    case 'hydrate':
      return a.draft;
    case 'packaging':
      return { ...state, packagingId: a.id };
    case 'clearPackaging':
      return { ...state, packagingId: null, step: 1 };
    case 'add': {
      const hit = state.items.find((i) => i.variantId === a.line.variantId);
      const items = hit
        ? state.items.map((i) => (i === hit ? { ...i, quantity: i.quantity + a.line.quantity } : i))
        : [...state.items, a.line];
      return { ...state, items };
    }
    case 'quantity': {
      if (a.quantity <= 0) return draftReducer(state, { type: 'remove', variantId: a.variantId });
      return {
        ...state,
        items: state.items.map((i) =>
          i.variantId === a.variantId ? { ...i, quantity: a.quantity } : i,
        ),
      };
    }
    case 'remove':
      return { ...state, items: state.items.filter((i) => i.variantId !== a.variantId) };
    case 'move': {
      const at = state.items.findIndex((i) => i.variantId === a.variantId);
      const to = at + a.by;
      if (at < 0 || to < 0 || to >= state.items.length) return state;
      const items = [...state.items];
      const [moved] = items.splice(at, 1);
      if (moved) items.splice(to, 0, moved);
      return { ...state, items };
    }
    case 'message':
      return { ...state, giftMessage: a.text };
    case 'step':
      return { ...state, step: clampStep(a.step, state) };
    case 'reset':
      return EMPTY_DRAFT;
  }
}

/** Gift message length in code points, as the server counts it. */
export const messageLength = (text: string): number => [...text].length;
export const messageOver = (text: string): number =>
  Math.max(0, messageLength(text) - MAX_GIFT_MESSAGE);
