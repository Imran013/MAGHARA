import { describe, expect, it, vi } from 'vitest';
import type { AdminFailure, AdminResult } from '../admin-api';
import { transitionProduct } from './products-api';
import {
  lifecycleOutcome,
  lifecycleStart,
  publishRequirements,
  runLifecycle,
} from './publish-requirements';

vi.mock('./products-api', () => ({
  transitionProduct: vi.fn(),
  deleteProduct: vi.fn(),
}));

const fail = (status: number, slug: string, fields: Record<string, string> = {}): AdminFailure => ({
  ok: false,
  status,
  slug,
  fields,
});

describe('publishRequirements', () => {
  it('maps the real pointers in page order', () => {
    const items = publishRequirements({
      media: 'image-with-alt-required',
      variants: 'active-variant-required',
      primaryCategoryId: 'primary-category-required',
      az: 'az-required',
    });
    expect(items.map((i) => i.key)).toEqual(['azTexts', 'primaryCategory', 'variants', 'media']);
    expect(items[0]?.targetId).toBe('prod-az-name');
    expect(items[3]?.targetId).toBe('sec-media-title');
  });

  it('maps name and slug by suffix', () => {
    expect(publishRequirements({ slug: 'x', name: 'y' }).map((i) => i.key)).toEqual([
      'name',
      'slug',
    ]);
  });

  it('falls back to one generic line without a link for unknown pointers', () => {
    expect(publishRequirements({ weird: 'nope', other: 'nope' })).toEqual([
      { key: 'other', targetId: null },
    ]);
  });

  it('falls back to the generic line when the list is empty', () => {
    expect(publishRequirements({})).toEqual([{ key: 'other', targetId: null }]);
  });
});

describe('lifecycleOutcome', () => {
  it('turns a publish 422 into a checklist', () => {
    expect(lifecycleOutcome('publish', fail(422, 'validation', { variants: 'x' }))).toEqual({
      kind: 'checklist',
      items: [{ key: 'variants', targetId: 'sec-variants-title' }],
    });
  });
  it('handles 412, 403 and 401 two-factor', () => {
    expect(lifecycleOutcome('archive', fail(412, 'version-mismatch')).kind).toBe('conflict');
    expect(lifecycleOutcome('publish', fail(403, 'forbidden')).kind).toBe('forbidden');
    expect(lifecycleOutcome('publish', fail(401, 'two-factor-required')).kind).toBe('twoFactor');
  });
  it('handles 409 per action', () => {
    expect(lifecycleOutcome('publish', fail(409, 'invalid-state-transition')).kind).toBe('stale');
    expect(lifecycleOutcome('unpublish', fail(409, 'invalid-state-transition')).kind).toBe('stale');
    expect(lifecycleOutcome('delete', fail(409, 'invalid-state-transition')).kind).toBe('notDraft');
    expect(lifecycleOutcome('delete', fail(409, 'conflict')).kind).toBe('inUse');
  });
  it('keeps unknown failures as failures', () => {
    expect(lifecycleOutcome('archive', fail(500, 'internal')).kind).toBe('failure');
  });
});

describe('lifecycleStart', () => {
  it('asks to save first only when the form is dirty', () => {
    expect(lifecycleStart(true)).toBe('ask-save');
    expect(lifecycleStart(false)).toBe('confirm');
  });
});

describe('runLifecycle step-up', () => {
  it('retries once after 401 two-factor with the current version and never loops', async () => {
    const send = vi.mocked(transitionProduct);
    send.mockResolvedValueOnce(fail(401, 'two-factor-required'));
    send.mockResolvedValueOnce({ ok: true, status: 200, data: {} as never });
    let version = 3;
    // Same contract as StepUpProvider: one retry after a verified code, nothing more.
    const run = async <T>(call: () => Promise<AdminResult<T>>) => {
      const first = await call();
      if (first.ok || first.slug !== 'two-factor-required') return first;
      version = 4;
      return call();
    };
    const result = await runLifecycle(run, 'restore', 'p1', () => version);
    expect(result.ok).toBe(true);
    expect(send).toHaveBeenCalledTimes(2);
    expect(send).toHaveBeenNthCalledWith(1, 'p1', 3, 'unpublish');
    expect(send).toHaveBeenNthCalledWith(2, 'p1', 4, 'unpublish');
  });
});
