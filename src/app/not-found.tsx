import Link from 'next/link';
import { ErrorView } from '@/components/content/ErrorView';
import { RootDocument } from '@/components/layout/RootDocument';
import { DEFAULT_LOCALE } from '@/contracts/locales';
import az from '@/messages/az.json';

/** Fallback 404 for paths that match no route (no locale context available): default locale text. */
export default function NotFound() {
  return (
    <RootDocument lang={DEFAULT_LOCALE}>
      <main id="main">
        <ErrorView code="404" title={az.notFound.title} text={az.notFound.text}>
          <Link href="/">{az.notFound.home}</Link>
        </ErrorView>
      </main>
    </RootDocument>
  );
}
