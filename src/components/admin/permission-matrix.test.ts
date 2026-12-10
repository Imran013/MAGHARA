import { describe, expect, it } from 'vitest';
import {
  buildMatrix,
  groupCodes,
  requiredFor,
  setPermission,
  setPermissions,
} from './permission-matrix';

const CATALOG = [
  'catalog.read',
  'catalog.write',
  'catalog.publish',
  'orders.read',
  'orders.cancel',
  'staff.read',
  'staff.manage',
];
const codes = new Set(CATALOG);

describe('buildMatrix', () => {
  it('derives areas in catalog order and actions in the fixed order', () => {
    const matrix = buildMatrix(CATALOG);
    expect(matrix.areas).toEqual(['catalog', 'orders', 'staff']);
    expect(matrix.actions).toEqual(['read', 'write', 'publish', 'cancel', 'manage']);
  });
});

describe('dependencies', () => {
  it('requires the area read permission for non-read actions only', () => {
    expect(requiredFor('catalog.write', codes)).toEqual(['catalog.read']);
    expect(requiredFor('catalog.read', codes)).toEqual([]);
    expect(requiredFor('media.write', codes)).toEqual([]);
  });

  it('switching on a write also switches on its read and reports it', () => {
    const change = setPermission(new Set(), codes, 'catalog.write', true);
    expect([...change.selected].sort()).toEqual(['catalog.read', 'catalog.write']);
    expect(change.added).toEqual(['catalog.read']);
  });

  it('switching off a read removes the other permissions of that area', () => {
    const start = new Set(['catalog.read', 'catalog.write', 'orders.read']);
    const change = setPermission(start, codes, 'catalog.read', false);
    expect([...change.selected]).toEqual(['orders.read']);
    expect(change.added).toEqual([]);
  });

  it('bulk select-all of a row selects it whole without reporting auto-added reads', () => {
    const row = groupCodes(codes, 'catalog');
    const change = setPermissions(new Set(), codes, row, true);
    expect(change.selected).toEqual(new Set(row));
    expect(change.added).toEqual([]);
  });

  it('bulk select of a write column reports the read it pulled in', () => {
    const column = groupCodes(codes, undefined, 'write');
    const change = setPermissions(new Set(), codes, column, true);
    expect([...change.selected].sort()).toEqual(['catalog.read', 'catalog.write']);
    expect(change.added).toEqual(['catalog.read']);
  });

  it('clearing the read column also clears the dependent actions of each area', () => {
    const start = new Set(CATALOG);
    const column = groupCodes(codes, undefined, 'read');
    const change = setPermissions(start, codes, column, false);
    expect([...change.selected]).toEqual([]);
  });
});
