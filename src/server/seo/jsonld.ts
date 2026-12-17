import 'server-only';
import type { ContactSettings } from '@/contracts/content';

const isReal = (v: string | null | undefined): v is string =>
  typeof v === 'string' && v.trim() !== '' && !v.startsWith('[DEMO]');

/** Organization JSON-LD from the contact settings; `[DEMO]` placeholders are omitted. */
export function organizationJsonLd(input: {
  origin: string;
  contact: ContactSettings;
  logoUrl?: string | null;
}): Record<string, unknown> {
  const { contact } = input;
  const ld: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': 'Organization',
    url: input.origin,
  };
  if (isReal(contact.legalName)) ld['name'] = contact.legalName;
  if (input.logoUrl) ld['logo'] = input.logoUrl;
  if (isReal(contact.address)) {
    ld['address'] = { '@type': 'PostalAddress', streetAddress: contact.address };
  }
  const point: Record<string, unknown> = {
    '@type': 'ContactPoint',
    contactType: 'customer service',
  };
  if (isReal(contact.phone)) point['telephone'] = contact.phone;
  if (isReal(contact.email)) point['email'] = contact.email;
  if (isReal(contact.workingHours)) point['hoursAvailable'] = contact.workingHours;
  if (Object.keys(point).length > 2) ld['contactPoint'] = [point];
  return ld;
}

/** JSON for an inline ld+json script: `<` and U+2028/9 are escaped so no `</script>` can form. */
export function serializeJsonLd(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}
