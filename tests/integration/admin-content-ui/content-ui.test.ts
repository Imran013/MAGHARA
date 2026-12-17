import { describe, expect, it } from 'vitest';
import { ADMIN_SECTIONS } from '@/components/admin/sections';
import { hasPermission } from '@/components/admin/access';
import {
  buildConfig,
  buildContent,
  newDraft,
  validateDraft,
} from '@/components/admin/content/block-form';
import {
  blockWindow,
  isSlug,
  moveAt,
  slugify,
  splitLines,
} from '@/components/admin/content/content-view';
import az from '@/messages/az.json';
import en from '@/messages/en.json';

const leaves = (value: unknown, prefix = ''): string[] =>
  value !== null && typeof value === 'object'
    ? Object.entries(value).flatMap(([k, v]) => leaves(v, `${prefix}${k}.`))
    : [prefix];

describe('admin content navigation', () => {
  const hrefs = ['/admin/sehifeler', '/admin/ana-sehife', '/admin/naviqasiya', '/admin/ayarlar'];
  it('lists the four sections with the permission the API enforces', () => {
    const found = ADMIN_SECTIONS.filter((s) => hrefs.includes(s.href));
    expect(found.map((s) => [s.href, s.permission])).toEqual([
      ['/admin/sehifeler', 'content.write'],
      ['/admin/ana-sehife', 'content.write'],
      ['/admin/naviqasiya', 'content.write'],
      ['/admin/ayarlar', 'settings.read'],
    ]);
  });
  it('hides them without the permission', () => {
    const visible = ADMIN_SECTIONS.filter((s) => hasPermission(['catalog.read'], s.permission));
    expect(visible.some((s) => hrefs.includes(s.href))).toBe(false);
  });
  it('has az/en message parity for admin.content', () => {
    expect(leaves(en.admin.content).sort()).toEqual(leaves(az.admin.content).sort());
  });
});

describe('content helpers', () => {
  it('slugifies Azerbaijani titles to valid slugs', () => {
    expect(slugify('Çatdırılma şərtləri')).toBe('catdirilma-sertleri');
    expect(isSlug(slugify('Çatdırılma şərtləri'))).toBe(true);
    expect(isSlug('Bad Slug')).toBe(false);
  });
  it('splits ID lines and moves items within range', () => {
    expect(splitLines(' a \n\nb\r\n')).toEqual(['a', 'b']);
    expect(moveAt([1, 2, 3], 0, -1)).toEqual([1, 2, 3]);
    expect(moveAt([1, 2, 3], 0, 1)).toEqual([2, 1, 3]);
  });
  it('classifies the schedule window', () => {
    const now = Date.parse('2026-12-17T10:00:00Z');
    const base = { status: 'published' as const, startsAt: null, endsAt: null };
    expect(blockWindow({ ...base, status: 'draft' }, now)).toBe('hidden');
    expect(blockWindow(base, now)).toBe('live');
    expect(blockWindow({ ...base, startsAt: '2026-12-18T00:00:00Z' }, now)).toBe('scheduled');
    expect(blockWindow({ ...base, endsAt: '2026-12-17T09:00:00Z' }, now)).toBe('expired');
  });
});

describe('block form', () => {
  it('requires the title of a hero and rejects unsafe links', () => {
    const draft = newDraft('hero');
    draft.config['ctaHref'] = 'javascript:alert(1)';
    expect(validateDraft('hero', draft)).toMatchObject({
      'az.title': 'required',
      ctaHref: 'href',
    });
  });
  it('rejects an end before the start (Baku time)', () => {
    const draft = newDraft('banner');
    draft.az['text'] = 'Sale';
    draft.startsAt = '2026-12-20T10:00';
    draft.endsAt = '2026-12-19T10:00';
    expect(validateDraft('banner', draft)).toEqual({ endsAt: 'schedule' });
  });
  it('builds strict configs per type', () => {
    expect(buildConfig('rich_text', { align: 'left' })).toEqual({});
    expect(buildConfig('hero', { align: 'center', ctaHref: ' /x ' })).toEqual({
      mediaId: null,
      align: 'center',
      ctaHref: '/x',
    });
    expect(buildContent('hero', { title: ' Hi ', subtitle: '', ctaLabel: '' })).toEqual({
      title: 'Hi',
      subtitle: null,
      ctaLabel: null,
    });
  });
});
