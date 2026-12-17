import { useTranslations } from 'next-intl';
import type { ContactSettings } from '@/contracts/content';
import styles from './ContactBlock.module.css';

const telHref = (v: string) => `tel:${v.replace(/[^+\d]/g, '')}`;

/** Contact settings as a definition list. `[DEMO]` values stay visible: they are placeholders. */
export function ContactBlock({ contact }: { contact: ContactSettings }) {
  const t = useTranslations('footer');
  const demo = (v: string) => v.startsWith('[DEMO]');
  return (
    <dl className={styles.list}>
      <div>
        <dt>{t('legal')}</dt>
        <dd>{contact.legalName}</dd>
      </div>
      <div>
        <dt>{t('address')}</dt>
        <dd>{contact.address}</dd>
      </div>
      <div>
        <dt>{t('phone')}</dt>
        <dd>
          {demo(contact.phone) ? (
            contact.phone
          ) : (
            <a className="mg-link" href={telHref(contact.phone)}>
              {contact.phone}
            </a>
          )}
        </dd>
      </div>
      <div>
        <dt>{t('email')}</dt>
        <dd>
          {demo(contact.email) ? (
            contact.email
          ) : (
            <a className="mg-link" href={`mailto:${contact.email}`}>
              {contact.email}
            </a>
          )}
        </dd>
      </div>
      <div>
        <dt>{t('hours')}</dt>
        <dd>{contact.workingHours}</dd>
      </div>
    </dl>
  );
}
