import Link from 'next/link';
import { RootDocument } from '@/components/layout/RootDocument';
import { DEFAULT_LOCALE } from '@/contracts/locales';
import az from '@/messages/az.json';
import styles from '@/components/layout/NotFound.module.css';

/** Fallback 404 for paths that match no route (no locale context available): default locale text. */
export default function NotFound() {
  return (
    <RootDocument lang={DEFAULT_LOCALE}>
      <main className={styles.page}>
        <h1>{az.notFound.title}</h1>
        <p>{az.notFound.text}</p>
        <Link className={styles.link} href="/">
          {az.notFound.home}
        </Link>
      </main>
    </RootDocument>
  );
}
