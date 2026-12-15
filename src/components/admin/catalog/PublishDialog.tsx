'use client';
import { useTranslations } from 'next-intl';
import { FailureText } from '../admin-states';
import { AdminDialog } from '../AdminDialog';
import type { LifecycleAction, LifecycleOutcome, Requirement } from './publish-requirements';
import styles from '../Admin.module.css';
import local from './Products.module.css';

/** Confirm modal for publish, unpublish, archive, restore and delete; shows the failure branch inline. */
export function PublishDialog({
  action,
  name,
  busy,
  outcome,
  onConfirm,
  onCancel,
  onLink,
  onRefresh,
  onArchiveInstead,
}: {
  action: LifecycleAction | null;
  name: string;
  busy: boolean;
  outcome: LifecycleOutcome | null;
  onConfirm: () => void;
  onCancel: () => void;
  onLink: (targetId: string) => void;
  onRefresh: () => void;
  onArchiveInstead: () => void;
}) {
  const t = useTranslations('admin.catalog.products.lifecycle');
  return (
    <AdminDialog
      open={action !== null}
      title={action ? t(`title.${action}`) : ''}
      onClose={onCancel}
      onCancelRequest={busy ? () => undefined : onCancel}
    >
      {action && (
        <div className={styles.dialogBody}>
          <p>{t(`body.${action}`, { name })}</p>
          {busy ? (
            <p role="status" className={styles.hint}>
              {t(action === 'publish' ? 'publishing' : 'working')}
            </p>
          ) : (
            outcome && (
              <Outcome
                action={action}
                outcome={outcome}
                onLink={onLink}
                onRefresh={onRefresh}
                onArchiveInstead={onArchiveInstead}
              />
            )
          )}
          <div className={styles.dialogActions}>
            <button
              data-autofocus
              type="button"
              className={styles.button}
              onClick={onCancel}
              disabled={busy}
            >
              {t('cancel')}
            </button>
            <button
              type="button"
              className={`${styles.button} ${action === 'delete' ? styles.danger : styles.primary}`}
              disabled={busy}
              aria-busy={busy || undefined}
              onClick={onConfirm}
            >
              {t(`action.${action}`)}
            </button>
          </div>
        </div>
      )}
    </AdminDialog>
  );
}

function Outcome({
  action,
  outcome,
  onLink,
  onRefresh,
  onArchiveInstead,
}: {
  action: LifecycleAction;
  outcome: LifecycleOutcome;
  onLink: (targetId: string) => void;
  onRefresh: () => void;
  onArchiveInstead: () => void;
}) {
  const t = useTranslations('admin.catalog.products.lifecycle');
  const c = useTranslations('admin.common');
  if (outcome.kind === 'checklist') {
    return (
      <div role="alert" className={`${styles.notice} ${styles.noticeError}`}>
        <Checklist items={outcome.items} onLink={onLink} />
      </div>
    );
  }
  if (outcome.kind === 'conflict') return null;
  return (
    <div role="alert" className={`${styles.notice} ${styles.noticeError}`}>
      <p className={local.noMargin}>
        {outcome.kind === 'twoFactor' && t('twoFactor')}
        {outcome.kind === 'forbidden' && c('forbidden')}
        {outcome.kind === 'stale' && t(action === 'publish' ? 'staleState' : 'staleTransition')}
        {outcome.kind === 'notDraft' && t('deleteNotDraft')}
        {outcome.kind === 'inUse' && t('deleteInUse')}
        {outcome.kind === 'failure' && <FailureText failure={outcome.failure} />}
      </p>
      {outcome.kind === 'stale' && (
        <button type="button" className={styles.button} onClick={onRefresh}>
          {t('refresh')}
        </button>
      )}
      {outcome.kind === 'inUse' && (
        <button type="button" className={styles.button} onClick={onArchiveInstead}>
          {t('action.archive')}
        </button>
      )}
    </div>
  );
}

/** Checklist of unmet publish requirements; each line links to the place that fixes it. */
export function Checklist({
  items,
  onLink,
}: {
  items: Requirement[];
  onLink: (targetId: string) => void;
}) {
  const t = useTranslations('admin.catalog.products.lifecycle');
  return (
    <>
      <p className={local.checklistTitle}>{t('checklistTitle')}</p>
      <ul className={local.checklist}>
        {items.map(({ key, targetId }) => (
          <li key={key}>
            {targetId ? (
              <a
                href={`#${targetId}`}
                onClick={(ev) => {
                  ev.preventDefault();
                  onLink(targetId);
                }}
              >
                {t(`requirement.${key}`)}
              </a>
            ) : (
              t(`requirement.${key}`)
            )}
          </li>
        ))}
      </ul>
    </>
  );
}
