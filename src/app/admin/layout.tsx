import { NextIntlClientProvider } from 'next-intl';
import { getTranslations } from 'next-intl/server';
import type { ReactNode } from 'react';
import { AdminShell } from '@/components/layout/AdminShell';
import { RootDocument } from '@/components/layout/RootDocument';
import { DEFAULT_LOCALE } from '@/contracts/locales';

export const dynamic = 'force-dynamic';

export async function generateMetadata() {
  const t = await getTranslations({ locale: DEFAULT_LOCALE, namespace: 'admin' });
  // Staff pages are never indexed.
  return { title: t('title'), robots: { index: false, follow: false } };
}

/** Admin UI is Azerbaijani-only and has no locale prefix (ADR-022 §1.1). */
export default function AdminLayout({ children }: { children: ReactNode }) {
  return (
    <RootDocument lang={DEFAULT_LOCALE}>
      <NextIntlClientProvider locale={DEFAULT_LOCALE}>
        <AdminShell>{children}</AdminShell>
      </NextIntlClientProvider>
    </RootDocument>
  );
}
