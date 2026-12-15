'use client';
import { useTranslations } from 'next-intl';
import { useEffect, useRef } from 'react';
import styles from '../Admin.module.css';
import local from './Products.module.css';

export interface SummaryError {
  /** DOM id of the invalid control. */
  fieldId: string;
  message: string;
}

/** Form-level error list. Takes focus when shown; each entry moves focus to its field. */
export function ErrorSummary({
  errors,
  focusKey,
}: {
  errors: readonly SummaryError[];
  focusKey: number;
}) {
  const t = useTranslations('admin.catalog');
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    // Focus moves once per failed submit (the counter), not on every edit that changes the list.
    if (focusKey > 0) heading.current?.focus();
  }, [focusKey]);
  if (errors.length === 0) return null;
  return (
    <div role="alert" className={`${styles.notice} ${styles.noticeError}`}>
      <h3 ref={heading} tabIndex={-1} className={styles.summaryTitle}>
        {t('errors.summary', { count: errors.length })}
      </h3>
      <ul className={`${styles.summaryList} ${local.summaryList}`}>
        {errors.map((error) => (
          <li key={error.fieldId}>
            <a
              href={`#${error.fieldId}`}
              onClick={(event) => {
                event.preventDefault();
                document.getElementById(error.fieldId)?.focus();
              }}
            >
              {error.message}
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}
