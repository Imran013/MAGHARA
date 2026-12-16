// Pure helpers of the checkout form: address body and the mapping of server pointers to fields.

export interface Values {
  name: string;
  email: string;
  phone: string;
  city: string;
  district: string;
  streetLine: string;
  building: string;
  apartment: string;
  notes: string;
}

/** `[field, message key, autocomplete]` in form order. */
export const ADDRESS_FIELDS = [
  ['city', 'city', 'address-level2'],
  ['district', 'district', 'address-level3'],
  ['streetLine', 'street', 'street-address'],
  ['building', 'building', 'off'],
  ['apartment', 'apartment', 'off'],
  ['notes', 'notes', 'off'],
] as const;

/** Only filled fields are sent: the contract is strict and rejects empty strings. */
export function addressOf(v: Values) {
  const optional = Object.fromEntries(
    (['district', 'streetLine', 'building', 'apartment', 'notes'] as const)
      .map((k) => [k, v[k].trim()])
      .filter(([, value]) => value !== ''),
  );
  return { city: v.city.trim(), ...optional };
}

const KNOWN = new Set<string>(['name', 'email', 'phone', ...ADDRESS_FIELDS.map(([f]) => f)]);

export function fieldOfPointer(pointer: string): string | null {
  const last = pointer.split('/').pop() ?? '';
  if (last === 'deliveryMethodId') return 'method';
  if (last === 'pickupPointId') return 'point';
  return KNOWN.has(last) ? last : null;
}

export const stepOfField = (field: string): 1 | 2 =>
  field === 'name' || field === 'email' || field === 'phone' ? 1 : 2;
