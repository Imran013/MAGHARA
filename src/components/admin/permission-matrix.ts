// Permission matrix model: rows are areas, columns are actions. Dependencies follow the rule in the
// admin design spec: any non-read permission in an area needs `<area>.read` in the same area.
// Pure functions only; the server remains the authority for the catalog and for escalation checks.

export const ACTION_ORDER: readonly string[] = [
  'read',
  'write',
  'update',
  'publish',
  'adjust',
  'cancel',
  'refund',
  'export',
  'manage',
];

export interface PermissionMatrix {
  areas: string[];
  actions: string[];
  /** Codes that exist in the catalog. */
  codes: ReadonlySet<string>;
}

export function splitCode(code: string): { area: string; action: string } {
  const at = code.indexOf('.');
  return at === -1
    ? { area: code, action: '' }
    : { area: code.slice(0, at), action: code.slice(at + 1) };
}

export function buildMatrix(catalog: readonly string[]): PermissionMatrix {
  const areas: string[] = [];
  const actions: string[] = [];
  for (const code of catalog) {
    const { area, action } = splitCode(code);
    if (!areas.includes(area)) areas.push(area);
    if (!actions.includes(action)) actions.push(action);
  }
  const rank = (action: string) => {
    const at = ACTION_ORDER.indexOf(action);
    return at === -1 ? ACTION_ORDER.length : at;
  };
  actions.sort((x, y) => rank(x) - rank(y) || x.localeCompare(y));
  return { areas, actions, codes: new Set(catalog) };
}

/** The `<area>.read` code a non-read permission depends on, when the catalog has it. */
export function requiredFor(code: string, codes: ReadonlySet<string>): string[] {
  const { area, action } = splitCode(code);
  if (action === '' || action === 'read') return [];
  const read = `${area}.read`;
  return codes.has(read) ? [read] : [];
}

export interface MatrixChange {
  selected: Set<string>;
  /** Dependencies that were switched on automatically by this change. */
  added: string[];
}

/**
 * Switches one permission. Turning a permission on also turns on its read dependency. Turning
 * `<area>.read` off also turns off every other permission of that area, because they cannot work
 * without it.
 */
export function setPermission(
  selected: ReadonlySet<string>,
  codes: ReadonlySet<string>,
  code: string,
  on: boolean,
): MatrixChange {
  const next = new Set(selected);
  const added: string[] = [];
  if (on) {
    next.add(code);
    for (const dep of requiredFor(code, codes)) {
      if (!next.has(dep)) {
        next.add(dep);
        added.push(dep);
      }
    }
    return { selected: next, added };
  }
  next.delete(code);
  const { area, action } = splitCode(code);
  if (action === 'read') {
    for (const other of next) {
      if (splitCode(other).area === area) next.delete(other);
    }
  }
  return { selected: next, added };
}

/** Bulk version of `setPermission` for row and column select-all. */
export function setPermissions(
  selected: ReadonlySet<string>,
  codes: ReadonlySet<string>,
  group: readonly string[],
  on: boolean,
): MatrixChange {
  let current: MatrixChange = { selected: new Set(selected), added: [] };
  const added = new Set<string>();
  for (const code of group) {
    if (!codes.has(code)) continue;
    current = setPermission(current.selected, codes, code, on);
    for (const dep of current.added) added.add(dep);
  }
  return { selected: current.selected, added: [...added] };
}

/** Catalog codes of one matrix cell row or column, in catalog order. */
export function groupCodes(codes: ReadonlySet<string>, area?: string, action?: string): string[] {
  return [...codes].filter((code) => {
    const parts = splitCode(code);
    return (
      (area === undefined || parts.area === area) &&
      (action === undefined || parts.action === action)
    );
  });
}
