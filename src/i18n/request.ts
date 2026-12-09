import { getRequestConfig } from 'next-intl/server';
import { DEFAULT_LOCALE, isLocale } from '@/contracts/locales';
import az from '@/messages/az.json';
import en from '@/messages/en.json';

const MESSAGES = { az, en } as const;

export default getRequestConfig(async ({ requestLocale }) => {
  // Only a value from the LOCALES constant is ever used; anything else falls back to the default.
  const requested = await requestLocale;
  const locale = isLocale(requested) ? requested : DEFAULT_LOCALE;
  return { locale, messages: MESSAGES[locale] };
});
