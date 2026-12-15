'use client';
import { useTranslations } from 'next-intl';
import { useRef, useState, type FormEvent } from 'react';
import type { MediaDto } from '@/contracts/media-admin';
import { failureKind, type AdminFailure } from '../admin-api';
import { AdminDialog } from '../AdminDialog';
import { FailureText } from '../admin-states';
import { deleteMedia, patchMedia } from './media-api';
import { ALT_MAX, checkAlt, type UploadErrorKey } from './media-upload';
import styles from '../Admin.module.css';

export interface MediaAltDialogProps {
  open: boolean;
  media: MediaDto | null;
  canWrite: boolean;
  onClose: () => void;
  onSaved: (media: MediaDto) => void;
  onDeleted: (id: string) => void;
}

/** Alt text edit (saves at once, last write wins) and permanent delete of an unlinked asset. */
export function MediaAltDialog(props: MediaAltDialogProps) {
  const t = useTranslations('admin.catalog.media');
  return (
    <AdminDialog
      open={props.open && props.media !== null}
      title={t('altTitle')}
      onClose={props.onClose}
      onCancelRequest={props.onClose}
    >
      {props.media && <AltForm {...props} media={props.media} />}
    </AdminDialog>
  );
}

function AltForm({
  media,
  canWrite,
  onClose,
  onSaved,
  onDeleted,
}: MediaAltDialogProps & { media: MediaDto }) {
  const t = useTranslations('admin.catalog.media');
  const e = useTranslations('admin.catalog.media.errors');
  const c = useTranslations('admin.common');
  const [az, setAz] = useState(media.alt.az);
  const [en, setEn] = useState(media.alt.en ?? '');
  const [errors, setErrors] = useState<{ az?: UploadErrorKey; en?: UploadErrorKey }>({});
  const [failure, setFailure] = useState<AdminFailure | null>(null);
  const [inUse, setInUse] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);

  async function save(event: FormEvent) {
    event.preventDefault();
    if (busyRef.current || !canWrite) return;
    const found = checkAlt(az, en);
    setErrors(found);
    if (found.az || found.en) return;
    busyRef.current = true;
    setBusy(true);
    setFailure(null);
    const result = await patchMedia(media.id, {
      alt: { az: az.trim(), en: en.trim() === '' ? null : en.trim() },
    });
    busyRef.current = false;
    setBusy(false);
    if (result.ok) {
      onSaved(result.data);
      onClose();
      return;
    }
    setFailure(result);
  }

  async function remove() {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setFailure(null);
    setInUse(false);
    const result = await deleteMedia(media.id);
    busyRef.current = false;
    setBusy(false);
    if (result.ok) {
      onDeleted(media.id);
      onClose();
      return;
    }
    setConfirming(false);
    if (result.status === 409 || failureKind(result) === 'restricted') setInUse(true);
    else setFailure(result);
  }

  if (confirming) {
    return (
      <div className={styles.dialogBody}>
        <h3 className={styles.sectionTitle}>{t('deleteTitle')}</h3>
        <p>{t('deleteBody')}</p>
        <div className={styles.dialogActions}>
          <button
            type="button"
            data-autofocus
            className={styles.button}
            onClick={() => setConfirming(false)}
          >
            {c('cancel')}
          </button>
          <button
            type="button"
            className={`${styles.button} ${styles.danger}`}
            disabled={busy}
            onClick={remove}
          >
            {t('deleteConfirm')}
          </button>
        </div>
      </div>
    );
  }

  return (
    <form className={styles.dialogBody} onSubmit={save} noValidate>
      <p className={styles.hint}>{t('altImmediate')}</p>
      <div className={styles.field}>
        <label className={styles.label} htmlFor="media-edit-az">
          {t('altAz')}
        </label>
        <input
          id="media-edit-az"
          data-autofocus
          className={styles.input}
          value={az}
          disabled={!canWrite}
          autoComplete="off"
          aria-required="true"
          aria-invalid={errors.az ? true : undefined}
          aria-describedby={errors.az ? 'media-edit-az-error' : undefined}
          onChange={(ev) => setAz(ev.target.value)}
        />
        <span className={styles.hint}>{t('altCount', { n: [...az].length, max: ALT_MAX })}</span>
        {errors.az && (
          <span id="media-edit-az-error" className={styles.error}>
            {e(errors.az)}
          </span>
        )}
      </div>
      <div className={styles.field}>
        <label className={styles.label} htmlFor="media-edit-en">
          {t('altEn')}
        </label>
        <input
          id="media-edit-en"
          lang="en"
          className={styles.input}
          value={en}
          disabled={!canWrite}
          autoComplete="off"
          aria-invalid={errors.en ? true : undefined}
          aria-describedby={errors.en ? 'media-edit-en-error' : undefined}
          onChange={(ev) => setEn(ev.target.value)}
        />
        {errors.en && (
          <span id="media-edit-en-error" className={styles.error}>
            {e(errors.en)}
          </span>
        )}
      </div>
      {inUse && (
        <p role="alert" className={styles.error}>
          {t('deleteInUse')}
        </p>
      )}
      {failure && (
        <p role="alert" className={styles.error}>
          <FailureText failure={failure} />
        </p>
      )}
      <div className={styles.dialogActions}>
        {canWrite && (
          <button
            type="button"
            className={`${styles.button} ${styles.danger}`}
            disabled={busy}
            onClick={() => setConfirming(true)}
          >
            {t('delete')}
          </button>
        )}
        <button type="button" className={styles.button} onClick={onClose}>
          {c('cancel')}
        </button>
        {canWrite && (
          <button
            type="submit"
            className={`${styles.button} ${styles.primary}`}
            disabled={busy}
            aria-busy={busy || undefined}
          >
            {c('save')}
          </button>
        )}
      </div>
    </form>
  );
}
