import { describe, expect, it } from 'vitest';
import type { VariantDto } from '@/contracts/catalog-products';
import type { AdminFailure } from '../admin-api';
import {
  createVariantBody,
  deactivateBlock,
  deleteBlock,
  draftFromVariant,
  patchVariantBody,
  serverVariantErrors,
  validateVariant,
  variantDirty,
  variantIfMatch,
} from './variant-form';

const A1 = '0197a1b2-c3d4-7e5f-8a9b-000000000001';
const O1 = '0197a1b2-c3d4-7e5f-8a9b-000000000011';
const O2 = '0197a1b2-c3d4-7e5f-8a9b-000000000012';

const variant: VariantDto = {
  id: '0197a1b2-c3d4-7e5f-8a9b-000000000100',
  productId: '0197a1b2-c3d4-7e5f-8a9b-000000000200',
  sku: 'ABC-1',
  priceMinor: 1250,
  compareAtMinor: 1500,
  weightG: 300,
  position: 2,
  status: 'active',
  axisValues: { [A1]: O1 },
  inventory: null,
  version: 7,
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:00Z',
};
const failure = (status: number, fields: Record<string, string>): AdminFailure => ({
  ok: false,
  status,
  slug: status === 409 ? 'conflict' : 'validation',
  fields,
});

describe('validateVariant', () => {
  const ok = draftFromVariant(variant);
  it('accepts a saved variant', () => expect(validateVariant(ok)).toEqual({}));
  it('trims the sku before the pattern', () => {
    expect(validateVariant({ ...ok, sku: '  AB  ' })).toEqual({});
    expect(validateVariant({ ...ok, sku: 'A' }).sku).toBe('skuPattern');
    expect(validateVariant({ ...ok, sku: 'a b' }).sku).toBe('skuPattern');
    expect(validateVariant({ ...ok, sku: 'x'.repeat(41) }).sku).toBe('skuPattern');
  });
  it('rejects bad money, weight and position', () => {
    expect(validateVariant({ ...ok, price: '' }).price).toBe('price');
    expect(validateVariant({ ...ok, price: '1,234' }).price).toBe('price');
    expect(validateVariant({ ...ok, compareAt: '-1' }).compareAt).toBe('compareAtFormat');
    expect(validateVariant({ ...ok, weight: '100001' }).weight).toBe('weight');
    expect(validateVariant({ ...ok, weight: '1.5' }).weight).toBe('weight');
    expect(validateVariant({ ...ok, position: '100001' }).position).toBe('position');
  });
});

describe('request bodies', () => {
  it('create converts manat to qepik and omits blanks and empty axes', () => {
    const draft = { ...draftFromVariant(null), sku: ' NEW-1 ', price: '12,5', axis: { [A1]: '' } };
    expect(createVariantBody(draft)).toEqual({ sku: 'NEW-1', priceMinor: 1250, status: 'active' });
    expect(
      createVariantBody({ ...draft, compareAt: '15', weight: '10', axis: { [A1]: O2 } }),
    ).toMatchObject({ compareAtMinor: 1500, weightG: 10, axisValues: { [A1]: O2 } });
  });
  it('patch sends only changed keys and null on clear', () => {
    const same = draftFromVariant(variant);
    expect(patchVariantBody(same, variant)).toBeNull();
    expect(patchVariantBody({ ...same, price: '13' }, variant)).toEqual({ priceMinor: 1300 });
    expect(patchVariantBody({ ...same, compareAt: '', weight: '' }, variant)).toEqual({
      compareAtMinor: null,
      weightG: null,
    });
    expect(patchVariantBody({ ...same, axis: { [A1]: '' } }, variant)).toEqual({
      axisValues: { [A1]: null },
    });
    expect(patchVariantBody({ ...same, axis: { [A1]: O2 } }, variant)).toEqual({
      axisValues: { [A1]: O2 },
    });
    expect(patchVariantBody({ ...same, status: 'inactive', sku: ' ABC-1 ' }, variant)).toEqual({
      status: 'inactive',
    });
  });
  it('dirty state', () => {
    expect(variantDirty(draftFromVariant(null), null)).toBe(false);
    expect(variantDirty({ ...draftFromVariant(null), sku: 'x' }, null)).toBe(true);
    expect(variantDirty(draftFromVariant(variant), variant)).toBe(false);
  });
});

describe('version threading', () => {
  it('create uses the product version, patch and delete the variant version', () => {
    expect(variantIfMatch('create', { version: 3 }, null)).toBe(3);
    expect(variantIfMatch('patch', { version: 3 }, variant)).toBe(7);
    expect(variantIfMatch('delete', { version: 3 }, variant)).toBe(7);
  });
});

describe('server errors', () => {
  it('maps sku-taken and compare-at', () => {
    expect(serverVariantErrors(failure(409, { sku: 'sku-taken' }))).toEqual({ sku: 'skuTaken' });
    expect(serverVariantErrors(failure(422, { compareAtMinor: 'compare-at-too-low' }))).toEqual({
      compareAt: 'compareAtLow',
    });
    expect(serverVariantErrors(failure(500, {}))).toEqual({});
  });
  it('maps deactivate and delete blocks', () => {
    expect(deactivateBlock(failure(409, { status: 'last-active-variant' }))).toBe('lastActive');
    expect(deactivateBlock(failure(409, { id: 'in-use' }))).toBeNull();
    expect(deleteBlock(failure(409, { variantId: 'last-active-variant' }))).toBe('lastVariant');
    expect(deleteBlock(failure(409, { id: 'in-use' }))).toBe('inUse');
    expect(deleteBlock(failure(422, { id: 'in-use' }))).toBeNull();
  });
});
