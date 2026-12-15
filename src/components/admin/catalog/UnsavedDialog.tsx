'use client';
import { useTranslations } from 'next-intl';
import { AdminDialog } from '../AdminDialog';
import styles from '../Admin.module.css';

/** "Unsaved changes" choice. Default focus is the safe "Qal" button, never a destructive one. */
export function UnsavedDialog({
  open,
  busy,
  onSave,
  onDiscard,
  onStay,
  warning,
}: {
  open: boolean;
  /** Extra line, e.g. an upload that is not linked to the product yet. */
  warning?: string | undefined;
  busy?: boolean | undefined;
  onSave?: (() => void) | undefined;
  onDiscard: () => void;
  onStay: () => void;
}) {
  const t = useTranslations('admin.catalog.unsaved');
  return (
    <AdminDialog open={open} title={t('title')} onClose={onStay} onCancelRequest={onStay}>
      <UnsavedBody busy={busy} onSave={onSave} onDiscard={onDiscard} onStay={onStay} warning={warning} />
    </AdminDialog>
  );
}

function UnsavedBody({
  busy,
  onSave,
  onDiscard,
  onStay,
  warning,
}: {
  warning?: string | undefined;
  busy?: boolean | undefined;
  onSave?: (() => void) | undefined;
  onDiscard: () => void;
  onStay: () => void;
}) {
  const t = useTranslations('admin.catalog.unsaved');
  return (
    <div className={styles.dialogBody}>
      <p>{t('body')}</p>
      {warning && <p role="note">{warning}</p>}
      <div className={`${styles.dialogActions} ${styles.unsavedActions}`}>
        <button data-autofocus type="button" className={styles.button} onClick={onStay}>
          {t('stay')}
        </button>
        <button type="button" className={`${styles.button} ${styles.danger}`} onClick={onDiscard}>
          {t('discard')}
        </button>
        {onSave && (
          <button
            type="button"
            className={`${styles.button} ${styles.primary}`}
            disabled={busy}
            onClick={onSave}
          >
            {t('save')}
          </button>
        )}
      </div>
    </div>
  );
}
