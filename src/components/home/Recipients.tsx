import { getTranslations } from 'next-intl/server';
import { Link } from '@/i18n/navigation';
import styles from './Recipients.module.css';

const KEYS = [
  'recipientFather',
  'recipientPartner',
  'recipientColleague',
  'recipientFriend',
] as const;

/** Large-link list (motion.md "Large link"). No recipient filter exists in the catalogue yet: every row opens /kataloq. */
export async function Recipients() {
  const t = await getTranslations('home');
  return (
    <section className={styles.band} aria-labelledby="home-recipients">
      <div className={styles.inner}>
        <h2 id="home-recipients">{t('recipientsTitle')}</h2>
        <ul className={styles.list}>
          {KEYS.map((key) => (
            <li key={key}>
              <Link className={styles.row} href="/kataloq">
                <span className={styles.marker} aria-hidden="true" />
                <span className={styles.label}>{t(key)}</span>
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
