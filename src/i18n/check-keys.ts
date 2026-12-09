/** Message catalogue parity (ADR-022 §1.7): same key set and same ICU placeholders in every locale. */
type Tree = { [key: string]: string | Tree };

export function flatten(tree: Tree, prefix = ''): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(tree)) {
    const key = prefix === '' ? k : `${prefix}.${k}`;
    if (typeof v === 'string') out[key] = v;
    else Object.assign(out, flatten(v, key));
  }
  return out;
}

const placeholders = (s: string) =>
  [...s.matchAll(/\{\s*(\w+)/g)]
    .map((m) => m[1])
    .sort()
    .join(',');

export function compareCatalogues(base: Tree, other: Tree): string[] {
  const a = flatten(base);
  const b = flatten(other);
  const problems: string[] = [];
  for (const k of Object.keys(a)) if (!(k in b)) problems.push(`missing in other: ${k}`);
  for (const k of Object.keys(b)) if (!(k in a)) problems.push(`missing in base: ${k}`);
  for (const k of Object.keys(a)) {
    const bv = b[k];
    if (bv === undefined) continue;
    if (bv.trim() === '') problems.push(`empty value: ${k}`);
    if (placeholders(a[k] ?? '') !== placeholders(bv)) problems.push(`placeholder mismatch: ${k}`);
  }
  return problems;
}
