'use client';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { AdminPromotionView } from '@/contracts/admin-promotions';
import { adminFetch, type AdminFailure } from '../admin-api';
import { AdminDialog } from '../AdminDialog';
import { ErrorState, FailureText, LoadingRows } from '../admin-states';
import { useStepUp } from '../StepUp';
import { CouponsPanel } from './CouponsPanel';
import { PromotionForm } from './PromotionForm';
import { PROMOTIONS_PAGE, PROMOTIONS_PATH, splitKind } from './promotions-view';
import { TargetsPanel } from './TargetsPanel';
import { UsagePanel } from './UsagePanel';
import styles from '../Admin.module.css';
import local from './Promotions.module.css';

type Load =
  | { kind: 'loading' }
  | { kind: 'ready'; view: AdminPromotionView }
  | { kind: 'failed'; failure: AdminFailure };

/** One promotion: details form, targets, coupons, usage, and the activate / archive transitions. */
export function PromotionDetail({ id, canWrite }: { id: string; canWrite: boolean }) {
  const t = useTranslations('admin.promotions');
  const c = useTranslations('admin.common');
  const run = useStepUp();
  const [load, setLoad] = useState<Load>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [busy, setBusy] = useState<'activate' | 'archive' | null>(null);
  const [failure, setFailure] = useState<AdminFailure | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const messageRef = useRef<HTMLParagraphElement>(null);

  const fetchView = useCallback(async () => {
    const result = await adminFetch<AdminPromotionView>('GET', `${PROMOTIONS_PATH}/${id}`);
    return result;
  }, [id]);

  useEffect(() => {
    let active = true;
    void fetchView().then((result) => {
      if (!active) return;
      setLoad(
        result.ok ? { kind: 'ready', view: result.data } : { kind: 'failed', failure: result },
      );
    });
    return () => {
      active = false;
    };
  }, [fetchView, attempt]);

  useEffect(() => {
    if (message) messageRef.current?.focus();
  }, [message]);

  const view = load.kind === 'ready' ? load.view : null;
  const loadFailure = load.kind === 'failed' ? load.failure : null;
  const adopt = (next: AdminPromotionView) => setLoad({ kind: 'ready', view: next });
  const refetch = useCallback(async () => {
    const result = await fetchView();
    if (result.ok) setLoad({ kind: 'ready', view: result.data });
  }, [fetchView]);

  async function transition(status: 'active' | 'archived') {
    if (!view || busy) return;
    setFailure(null);
    setMessage(null);
    setBusy(status === 'active' ? 'activate' : 'archive');
    const result = await run(() =>
      adminFetch<AdminPromotionView>('PATCH', `${PROMOTIONS_PATH}/${id}`, {
        body: { version: view.version, status },
      }),
    );
    setBusy(null);
    if (status === 'archived') setArchiveOpen(false);
    if (!result.ok) {
      setFailure(result);
      return;
    }
    adopt(result.data);
    setMessage(status === 'active' ? t('activated') : t('archived'));
  }

  const productScoped =
    view !== null && splitKind(view.kind).scope === 'product' && view.kind !== 'free_delivery';

  return (
    <section className={styles.page} aria-labelledby="promotion-title">
      <div>
        <Link href={PROMOTIONS_PAGE} className={styles.cellLink}>
          {t('back')}
        </Link>
      </div>

      {load.kind === 'loading' && <LoadingRows rows={6} />}
      {loadFailure && loadFailure.status === 404 && (
        <>
          <h1 id="promotion-title" className={styles.title}>
            {t('notFoundTitle')}
          </h1>
          <p role="status" className={styles.notice}>
            {t('notFound')}
          </p>
        </>
      )}
      {loadFailure && loadFailure.status !== 404 && (
        <ErrorState failure={loadFailure} onRetry={() => setAttempt((n) => n + 1)} />
      )}

      {message && (
        <p ref={messageRef} role="status" tabIndex={-1} className={styles.notice}>
          {message}
        </p>
      )}

      {view && (
        <>
          <div className={styles.header}>
            <div className={local.titleRow}>
              <h1 id="promotion-title" className={styles.title}>
                {view.name}
              </h1>
              <span className={styles.badge}>{t(`status.${view.status}`)}</span>
            </div>
            {canWrite && view.status !== 'archived' && (
              <div className={styles.actions}>
                {view.status === 'draft' && (
                  <button
                    type="button"
                    className={`${styles.button} ${styles.primary}`}
                    aria-disabled={busy === 'activate'}
                    onClick={() => void transition('active')}
                  >
                    {busy === 'activate' ? t('activating') : t('activate')}
                  </button>
                )}
                <button
                  type="button"
                  className={`${styles.button} ${styles.danger}`}
                  onClick={() => setArchiveOpen(true)}
                >
                  {t('archive')}
                </button>
              </div>
            )}
          </div>
          <p className={local.muted}>{t(`kind.${view.kind}`)}</p>
          {failure && (
            <p role="alert" className={styles.error}>
              {failure.slug === 'conflict' || failure.slug === 'invalid-state-transition' ? (
                t('errors.state')
              ) : failure.status === 422 ? (
                t('errors.activateInvalid')
              ) : (
                <FailureText failure={failure} />
              )}
            </p>
          )}

          <PromotionForm promotion={view} defaultStart="" readOnly={!canWrite} onSaved={adopt} />
          {productScoped && (
            <TargetsPanel
              promotion={view}
              canEdit={canWrite && view.status === 'draft'}
              onSaved={adopt}
            />
          )}
          <CouponsPanel promotion={view} canWrite={canWrite} onChanged={() => void refetch()} />
          <UsagePanel id={view.id} limitTotal={view.usageLimitTotal} />

          <AdminDialog
            open={archiveOpen}
            title={t('archiveTitle')}
            onClose={() => setArchiveOpen(false)}
            onCancelRequest={() => {
              if (busy !== 'archive') setArchiveOpen(false);
            }}
          >
            <div className={styles.dialogBody}>
              <p>{t('archiveBody', { name: view.name })}</p>
              <div className={styles.dialogActions}>
                <button
                  type="button"
                  className={styles.button}
                  disabled={busy === 'archive'}
                  onClick={() => setArchiveOpen(false)}
                >
                  {c('cancel')}
                </button>
                <button
                  type="button"
                  className={`${styles.button} ${styles.danger}`}
                  aria-disabled={busy === 'archive'}
                  onClick={() => void transition('archived')}
                >
                  {busy === 'archive' ? t('archiving') : t('archiveConfirm')}
                </button>
              </div>
            </div>
          </AdminDialog>
        </>
      )}
    </section>
  );
}
