import type { ReactNode } from 'react';
import '@fontsource-variable/archivo/wdth.css';
import '@fontsource-variable/source-serif-4/wght.css';
import '@/styles/tokens.css';
import '@/styles/base.css';

/** The only place `<html>` and `<body>` are rendered; `lang` always comes from the LOCALES constant. */
export function RootDocument({ lang, children }: { lang: 'az' | 'en'; children: ReactNode }) {
  return (
    <html lang={lang}>
      <body>{children}</body>
    </html>
  );
}
