import Link from 'next/link';
import { notFound } from 'next/navigation';
import { hasLocale } from 'next-intl';
import { getTranslations } from 'next-intl/server';
import { LOCALES } from '@/contracts/locales';
import { localePath } from '@/components/auth/paths';
import { OrdersLayout, ordersMetadata } from '@/components/orders/OrdersLayout';
import styles from '@/components/orders/Orders.module.css';

type Props = { params: Promise<{ locale: string }> };

export const generateMetadata = ({ params }: Props) => ordersMetadata(params, 'deleted');

export default async function Page({ params }: Props) {
  const { locale } = await params;
  if (!hasLocale(LOCALES, locale)) notFound();
  const t = await getTranslations({ locale, namespace: 'auth.account.deletion' });
  return (
    <OrdersLayout params={params} path="/hesab/hesab-silindi" heading="deleted">
      {(resolved) => (
        <div className={styles.stack}>
          <p role="status">{t('doneBody')}</p>
          <Link className={styles.action} href={localePath(resolved, '/')}>
            {t('home')}
          </Link>
        </div>
      )}
    </OrdersLayout>
  );
}
