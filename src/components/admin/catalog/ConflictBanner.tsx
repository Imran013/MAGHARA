'use client';
import { useTranslations } from 'next-intl';
import { useEffect, useRef } from 'react';
import styles from '../Admin.module.css';

/**
 * 412 version conflict. The typed input stays in the owner's state; the heading takes focus so the
 * change is announced. `onApply` re-sends the owner's changes against the reloaded version.
 */
export function ConflictBanner({
  message,
  onApply,
  onShowServer,
}: {
  message: string;
  onApply?: () => void;
  onShowServer?: () => void;
}) {
  const t = useTranslations('admin.catalog.conflict');
  const heading = useRef<HTMLParagraphElement>(null);
  useEffect(() => heading.current?.focus(), []);
  return (
    <div role="alert" className={`${styles.notice} ${styles.noticeError}`}>
      <p ref={heading} tabIndex={-1} className={styles.bannerText}>
        {message}
      </p>
      {(onApply || onShowServer) && (
        <div className={styles.actions}>
          {onApply && (
            <button
              type="button"
              className={`${styles.button} ${styles.primary}`}
              onClick={onApply}
            >
              {t('apply')}
            </button>
          )}
          {onShowServer && (
            <button type="button" className={styles.button} onClick={onShowServer}>
              {t('showServer')}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
