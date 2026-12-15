'use client';
import { useTranslations } from 'next-intl';
import styles from '../Admin.module.css';

/** Placeholder for the stock screen until the inventory workspace (slice F12) lands. */
export function InventoryStub() {
  const t = useTranslations('admin');
  return (
    <section className={styles.page} aria-labelledby="inventory-stub-title">
      <div className={styles.header}>
        <h1 id="inventory-stub-title" className={styles.title}>
          {t('inventory.title')}
        </h1>
      </div>
      <p className={styles.notice}>{t('catalog.stub')}</p>
    </section>
  );
}
