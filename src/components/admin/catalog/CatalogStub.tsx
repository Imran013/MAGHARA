'use client';
import { useTranslations } from 'next-intl';
import styles from '../Admin.module.css';

/** Placeholder page for a catalog area whose screens are built in a later slice. */
export function CatalogStub({ area }: { area: 'categories' | 'attributes' | 'products' }) {
  const t = useTranslations('admin.catalog');
  return (
    <section className={styles.page} aria-labelledby="catalog-stub-title">
      <div className={styles.header}>
        <h1 id="catalog-stub-title" className={styles.title}>
          {t(`${area}.title`)}
        </h1>
      </div>
      <p className={styles.notice}>{t('stub')}</p>
    </section>
  );
}
