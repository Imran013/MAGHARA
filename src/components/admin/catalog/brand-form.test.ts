import { describe, expect, it } from 'vitest';
import type { BrandDto } from '@/contracts/catalog-taxonomy';
import type { AdminFailure } from '../admin-api';
import { brandBody, brandDirty, isInUse, serverFieldErrors, validateBrand } from './brand-form';

const brand: BrandDto = {
  id: 'b1',
  name: 'Nike',
  slug: 'nike',
  productCount: 2,
  version: 3,
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-02T00:00:00Z',
};
const failure = (status: number, slug: string, fields: Record<string, string>): AdminFailure => ({
  ok: false,
  status,
  slug,
  fields,
});

describe('validateBrand', () => {
  it('requires a name and checks the slug pattern', () => {
    expect(validateBrand({ name: '  ', slug: '' })).toEqual({ name: 'empty' });
    expect(validateBrand({ name: 'A', slug: 'Bad Slug' })).toEqual({ slug: 'slug' });
    expect(validateBrand({ name: 'A', slug: 'good-slug' })).toEqual({});
  });
  it('limits by code points and rejects control characters', () => {
    expect(validateBrand({ name: 'a'.repeat(81), slug: '' }).name).toBe('tooLong');
    expect(validateBrand({ name: '😀'.repeat(80), slug: '' })).toEqual({});
    expect(validateBrand({ name: 'a‮b', slug: '' }).name).toBe('control');
  });
});

describe('brandBody', () => {
  it('create omits an empty slug', () => {
    expect(brandBody({ name: ' Nike ', slug: '' }, null)).toEqual({ name: 'Nike' });
    expect(brandBody({ name: 'Nike', slug: 'n' }, null)).toEqual({ name: 'Nike', slug: 'n' });
  });
  it('patch sends only changed fields and null when nothing changed', () => {
    expect(brandBody({ name: 'Nike', slug: 'nike' }, brand)).toBeNull();
    expect(brandBody({ name: 'Adidas', slug: 'nike' }, brand)).toEqual({ name: 'Adidas' });
    expect(brandBody({ name: 'Nike', slug: 'air' }, brand)).toEqual({ slug: 'air' });
  });
  it('dirty tracks edits', () => {
    expect(brandDirty({ name: 'Nike', slug: 'nike' }, brand)).toBe(false);
    expect(brandDirty({ name: 'Nike2', slug: 'nike' }, brand)).toBe(true);
    expect(brandDirty({ name: '', slug: '' }, null)).toBe(false);
  });
});

describe('server mapping', () => {
  it('maps taken codes to fields', () => {
    expect(serverFieldErrors(failure(409, 'conflict', { name: 'name-taken' }))).toEqual({
      name: 'nameTaken',
    });
    expect(serverFieldErrors(failure(409, 'conflict', { slug: 'slug-taken' }))).toEqual({
      slug: 'slugTaken',
    });
  });
  it('detects in-use', () => {
    expect(isInUse(failure(409, 'conflict', { id: 'in-use' }))).toBe(true);
    expect(isInUse(failure(409, 'conflict', { slug: 'slug-taken' }))).toBe(false);
  });
});
