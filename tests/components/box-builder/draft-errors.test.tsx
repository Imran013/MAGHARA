import { describe, expect, it } from 'vitest';
import { BUILDER_ERROR_CODES, type BuilderError } from '@/contracts/box-builder';
import {
  EMPTY_DRAFT,
  clampStep,
  draftReducer,
  messageLength,
  parseDraft,
  type Draft,
  type DraftLine,
} from '@/lib/box-builder-ui/draft';
import { ERROR_TABLE, firstErrorStep, mapErrors } from '@/lib/box-builder-ui/errors';
import { formatMinor } from '@/lib/box-builder-ui/format';
import { bodyOf } from '@/lib/box-builder-ui/use-validation';
import az from '@/messages/az.json';
import en from '@/messages/en.json';

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const line = (variantId: string, quantity = 1): DraftLine => ({
  variantId,
  quantity,
  name: 'Kisə',
  variantLabel: null,
  image: null,
  lang: 'az',
});
const draft: Draft = { ...EMPTY_DRAFT, packagingId: A, items: [line(A), line(B, 2)] };

describe('draft reducer', () => {
  it('merges repeated adds, removes at zero and reorders', () => {
    const added = draftReducer(draft, { type: 'add', line: line(A, 2) });
    expect(added.items.map((i) => i.quantity)).toEqual([3, 2]);
    const gone = draftReducer(added, { type: 'quantity', variantId: A, quantity: 0 });
    expect(gone.items.map((i) => i.variantId)).toEqual([B]);
    const moved = draftReducer(draft, { type: 'move', variantId: B, by: -1 });
    expect(moved.items.map((i) => i.variantId)).toEqual([B, A]);
  });

  it('never goes past the highest valid step', () => {
    expect(clampStep(4, EMPTY_DRAFT)).toBe(1);
    expect(clampStep(3, { packagingId: A, items: [] })).toBe(2);
    expect(clampStep(4, draft)).toBe(4);
    expect(clampStep(Number.NaN, draft)).toBe(1);
  });

  it('drops invalid, priced or duplicated storage', () => {
    expect(parseDraft(JSON.stringify(draft))).toEqual(draft);
    expect(parseDraft('{')).toBeNull();
    expect(parseDraft(JSON.stringify({ ...draft, priceMinor: 1 }))).toBeNull();
    expect(parseDraft(JSON.stringify({ ...draft, items: [line(A), line(A)] }))).toBeNull();
  });

  it('counts code points and builds the request without display data', () => {
    expect(messageLength('ə😀ç')).toBe(3);
    expect(bodyOf(draft)).toEqual({
      packagingId: A,
      items: [
        { variantId: A, quantity: 1 },
        { variantId: B, quantity: 2 },
      ],
    });
    expect(bodyOf(EMPTY_DRAFT)).toBeNull();
  });
});

describe('error mapping', () => {
  it('covers every server code with copy in both languages', () => {
    for (const code of BUILDER_ERROR_CODES) {
      const { key } = ERROR_TABLE[code];
      expect(az.builder.errors, code).toHaveProperty(key);
      expect(en.builder.errors, code).toHaveProperty(key);
    }
  });

  it('maps a row path to the variant sent at that index, unknown codes to generic', () => {
    const mapped = mapErrors(
      [
        { path: '/items/1/quantity', code: 'insufficient-stock', available: 1 },
        { path: '/x', code: 'brand-new' as BuilderError['code'] },
      ],
      [A, B],
    );
    expect(mapped[0]?.variantId).toBe(B);
    expect(mapped[1]).toMatchObject({ key: 'generic', spec: null, variantId: null });
    expect(firstErrorStep(mapped)).toBe(2);
  });

  it('formats qepik like the server', () => {
    expect(formatMinor(4990, 'az')).toBe('49,90 ₼');
    expect(formatMinor(123456, 'en')).toBe('₼1,234.56');
  });
});
