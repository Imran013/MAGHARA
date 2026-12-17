import type { Locale } from '@/contracts/locales';

/** Storefront path in a locale: az is unprefixed, en lives under /en (ADR-022 §1.1). */
export const localePath = (locale: Locale | string, path: string): string =>
  locale === 'en' ? `/en${path}` : path;

export const ACCOUNT = '/hesab';
export const LOGIN = '/hesab/daxil-ol';
export const REGISTER = '/hesab/qeydiyyat';
export const RESET = '/hesab/sifre-berpasi';
export const EMAIL_CHANGE = '/hesab/email-deyisimi';
export const VERIFY = '/hesab/tesdiq';

/** Values for the `{min}` / `{max}` placeholders in field messages. */
export const FIELD_PARAMS = { min: 10, max: 128 } as const;
