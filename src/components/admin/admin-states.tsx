'use client';
import { useTranslations } from 'next-intl';
import type { AdminFailure, FailureKind } from './admin-api';
import { failureKind } from './admin-api';
import styles from './Admin.module.css';

/** Loading skeleton: announced once through a polite status region. */
export function LoadingRows({ rows = 8 }: { rows?: number }) {
  const t = useTranslations('admin.common');
  return (
    <div className={styles.skeleton} role="status" aria-busy="true">
      <span className={styles.srOnly}>{t('loading')}</span>
      {Array.from({ length: rows }, (_, index) => (
        <div key={index} className={styles.skeletonRow} aria-hidden="true" />
      ))}
    </div>
  );
}

const KIND_KEYS = {
  session: 'session',
  twoFactor: 'twoFactor',
  restricted: 'restricted',
  forbidden: 'forbidden',
  version: 'version',
  validation: 'validation',
  network: 'network',
  server: 'server',
} as const;

/** Text for a failure. Rate limits show minutes when the server sent `Retry-After`. */
export function FailureText({ failure }: { failure: AdminFailure }) {
  const t = useTranslations('admin.common');
  const kind: FailureKind = failureKind(failure);
  if (kind === 'rate') {
    return failure.retryAfter === undefined ? (
      <>{t('rateLimited')}</>
    ) : (
      <>{t('rateLimitedMinutes', { minutes: Math.ceil(failure.retryAfter / 60) })}</>
    );
  }
  if (kind in KIND_KEYS) {
    return <>{t(KIND_KEYS[kind as keyof typeof KIND_KEYS])}</>;
  }
  return <>{t('server')}</>;
}

/** Error state with retry. Used for list loads; action failures use FailureText inline. */
export function ErrorState({ failure, onRetry }: { failure: AdminFailure; onRetry: () => void }) {
  const t = useTranslations('admin.common');
  return (
    <div role="alert" className={`${styles.notice} ${styles.noticeError}`}>
      <p>
        {t('loadFailed')} <FailureText failure={failure} />
      </p>
      <button type="button" className={styles.button} onClick={onRetry}>
        {t('retry')}
      </button>
    </div>
  );
}
