'use client';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { PromotionForm } from './PromotionForm';
import { PROMOTIONS_PAGE } from './promotions-view';
import styles from '../Admin.module.css';

/** New promotion. After the first save the screen moves to the detail page for targets and coupons. */
export function PromotionCreate({ defaultStart }: { defaultStart: string }) {
  const t = useTranslations('admin.promotions');
  const router = useRouter();
  return (
    <section className={styles.page} aria-labelledby="promotion-new-title">
      <div>
        <Link href={PROMOTIONS_PAGE} className={styles.cellLink}>
          {t('back')}
        </Link>
      </div>
      <div className={styles.header}>
        <h1 id="promotion-new-title" className={styles.title}>
          {t('createTitle')}
        </h1>
      </div>
      <PromotionForm
        promotion={null}
        defaultStart={defaultStart}
        readOnly={false}
        onSaved={(view) => router.push(`${PROMOTIONS_PAGE}/${view.id}`)}
      />
    </section>
  );
}
