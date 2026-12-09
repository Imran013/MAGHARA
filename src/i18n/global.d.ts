import type { Locale } from '@/contracts/locales';
import type az from '@/messages/az.json';

declare module 'next-intl' {
  interface AppConfig {
    Locale: Locale;
    Messages: typeof az;
  }
}
