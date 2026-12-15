import { describe, expect, it } from 'vitest';
import type { CategoryDto } from '@/contracts/catalog-taxonomy';
import {
  buildTree,
  defaultExpanded,
  filterTree,
  flattenTree,
  orderBody,
  parentOptions,
  restrictionLabel,
  subtreeIds,
} from './category-tree';

function cat(id: string, parentId: string | null, position: number, extra = {}): CategoryDto {
  return {
    id,
    parentId,
    position,
    status: 'published',
    ageRestricted: false,
    restrictedSalesEnabled: false,
    effective: { isRestricted: false, salesEnabled: false },
    productCount: 0,
    translations: {
      az: { name: `Ad ${id}`, slug: id, description: null, seoTitle: null, seoDescription: null },
      en: null,
    },
    version: 2,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
    ...extra,
  };
}

const list = [
  cat('b', null, 1),
  cat('a', null, 0),
  cat('a2', 'a', 1),
  cat('a1', 'a', 0),
  cat('a1x', 'a1', 0),
  cat('orphan', 'missing', 5),
];

describe('buildTree', () => {
  it('sorts siblings by position and nests children with depth', () => {
    const tree = buildTree(list);
    expect(tree.map((n) => n.category.id)).toEqual(['a', 'b', 'orphan']);
    expect(tree[0]!.children.map((n) => n.category.id)).toEqual(['a1', 'a2']);
    expect(tree[0]!.children[0]!.children[0]!.depth).toBe(2);
  });

  it('flattens parents before children', () => {
    expect(flattenTree(buildTree(list)).map((n) => n.category.id)).toEqual([
      'a',
      'a1',
      'a1x',
      'a2',
      'b',
      'orphan',
    ]);
  });
});

describe('parent select', () => {
  it('collects a subtree', () => {
    expect([...subtreeIds(list, 'a')].sort()).toEqual(['a', 'a1', 'a1x', 'a2']);
  });

  it('excludes the edited category and its descendants', () => {
    const ids = parentOptions(list, 'a1').map((o) => o.id);
    expect(ids).toEqual(['a', 'a2', 'b', 'orphan']);
  });

  it('lists everything when creating, with depth for indentation', () => {
    const options = parentOptions(list, null);
    expect(options).toHaveLength(6);
    expect(options.find((o) => o.id === 'a1x')!.depth).toBe(2);
  });
});

describe('restrictionLabel', () => {
  it('distinguishes direct, inherited and none', () => {
    expect(restrictionLabel(cat('x', null, 0, { ageRestricted: true }))).toBe('direct');
    expect(
      restrictionLabel(
        cat('x', 'p', 0, { effective: { isRestricted: true, salesEnabled: false } }),
      ),
    ).toBe('inherited');
    expect(restrictionLabel(cat('x', null, 0))).toBeNull();
  });
});

describe('filterTree', () => {
  it('keeps matches and their ancestors, case-insensitively', () => {
    const { visible, matches } = filterTree(list, 'AD A1X');
    expect(matches).toBe(1);
    expect([...visible].sort()).toEqual(['a', 'a1', 'a1x']);
  });

  it('returns nothing for an empty query', () => {
    expect(filterTree(list, '  ').visible.size).toBe(0);
  });
});

describe('defaultExpanded', () => {
  it('opens roots that have children', () => {
    expect([...defaultExpanded(buildTree(list))]).toEqual(['a']);
  });
});

describe('orderBody', () => {
  it('builds the PUT body with each sibling version', () => {
    expect(orderBody(list, 'a', ['a2', 'a1'])).toEqual({
      parentId: 'a',
      items: [
        { id: 'a2', version: 2 },
        { id: 'a1', version: 2 },
      ],
    });
  });

  it('rejects a partial, duplicate or foreign order', () => {
    expect(orderBody(list, 'a', ['a1'])).toBeNull();
    expect(orderBody(list, 'a', ['a1', 'a1'])).toBeNull();
    expect(orderBody(list, 'a', ['a1', 'b'])).toBeNull();
  });

  it('uses a null parent for the root group', () => {
    expect(orderBody(list, null, ['b', 'a'])).toEqual({
      parentId: null,
      items: [
        { id: 'b', version: 2 },
        { id: 'a', version: 2 },
      ],
    });
  });
});
