'use client';
import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { MediaDto } from '@/contracts/media-admin';
import { AdminDialog } from '../AdminDialog';
import { uploadMedia, type UploadHandle } from './media-api';
import {
  ALT_MAX,
  checkAlt,
  checkDimensions,
  checkFile,
  formatMb,
  secondsLeft,
  uploadErrorKey,
  type UploadErrorKey,
} from './media-upload';
import styles from '../Admin.module.css';
import local from './Products.module.css';

export interface MediaUploadDialogProps {
  open: boolean;
  file: File | null;
  /** 1-based position in the queue and its length ("Fayl i / n"). */
  index: number;
  total: number;
  onUploaded: (media: MediaDto) => void;
  /** Closes this file without uploading (skip or cancel); the queue moves on. */
  onClose: () => void;
}

/** Per-file upload modal: preview, required az alt text, determinate progress, 429 countdown. */
export function MediaUploadDialog(props: MediaUploadDialogProps) {
  const t = useTranslations('admin.catalog.media');
  const abort = useRef<() => void>(props.onClose);
  return (
    <AdminDialog
      open={props.open && props.file !== null}
      title={t('uploadTitle')}
      onClose={props.onClose}
      onCancelRequest={() => abort.current()}
    >
      {props.file && <UploadForm {...props} file={props.file} abortRef={abort} />}
    </AdminDialog>
  );
}

function UploadForm({
  file,
  index,
  total,
  onUploaded,
  onClose,
  abortRef,
}: MediaUploadDialogProps & { file: File; abortRef: { current: () => void } }) {
  const t = useTranslations('admin.catalog.media');
  const e = useTranslations('admin.catalog.media.errors');
  const c = useTranslations('admin.common');
  const [az, setAz] = useState('');
  const [en, setEn] = useState('');
  const [altErrors, setAltErrors] = useState<{ az?: UploadErrorKey; en?: UploadErrorKey }>({});
  const [fileError, setFileError] = useState<UploadErrorKey | null>(checkFile(file));
  const [preview, setPreview] = useState<string | null>(null);
  const [percent, setPercent] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<UploadErrorKey | null>(null);
  const [until, setUntil] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [status, setStatus] = useState('');
  const handle = useRef<UploadHandle | null>(null);
  const sent = useRef(false);

  // Preview and decoded-size checks (width, megapixels). The preview is decorative (alt="").
  useEffect(() => {
    if (fileError !== null) return;
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      setPreview(url);
      setFileError(checkDimensions(img.naturalWidth, img.naturalHeight));
    };
    img.src = url;
    return () => URL.revokeObjectURL(url);
  }, [file, fileError]);

  // Countdown for a 429; announced once on start and once at zero (below), not every second.
  useEffect(() => {
    if (until === null) return;
    const timer = setInterval(() => {
      const current = Date.now();
      setNow(current);
      if (secondsLeft(until, current) === 0) {
        clearInterval(timer);
        setUntil(null);
        setError(null);
        setStatus(t('rateReady'));
      }
    }, 500);
    return () => clearInterval(timer);
  }, [until, t]);

  useEffect(() => {
    abortRef.current = () => {
      handle.current?.abort();
      onClose();
    };
  });
  useEffect(() => () => handle.current?.abort(), []);

  const waiting = until !== null && secondsLeft(until, now) > 0;

  async function submit(event?: FormEvent) {
    event?.preventDefault();
    if (busy || waiting || fileError !== null || sent.current) return;
    const found = checkAlt(az, en);
    setAltErrors(found);
    if (found.az || found.en) {
      document.getElementById(found.az ? 'media-alt-az' : 'media-alt-en')?.focus();
      return;
    }
    sent.current = true;
    setBusy(true);
    setError(null);
    setPercent(0);
    setStatus(t('started'));
    const upload = uploadMedia(file, { az: az.trim(), en: en.trim() }, setPercent);
    handle.current = upload;
    const result = await upload.result;
    handle.current = null;
    sent.current = false;
    setBusy(false);
    if (result.ok) {
      onUploaded(result.data);
      return;
    }
    if (result.slug === 'aborted') return;
    const mapped = uploadErrorKey(result);
    setError(mapped.key);
    if (mapped.key === 'rate') {
      const seconds = mapped.seconds ?? 30;
      setNow(Date.now());
      setUntil(Date.now() + seconds * 1000);
      setStatus(e('rate', { n: seconds }));
    } else {
      setStatus('');
    }
  }

  const shown = fileError ?? error;
  const processing = busy && percent >= 100;
  return (
    <form className={styles.dialogBody} onSubmit={submit} noValidate>
      {total > 1 && <p className={styles.hint}>{t('queue', { i: index, n: total })}</p>}
      <div className={local.uploadPreview}>
        {preview && (
          <img src={preview} alt="" className={local.uploadThumb} />
        )}
        <p>
          <span className={styles.mono}>{file.name}</span>
          <br />
          <span className={styles.hint}>{t('fileSize', { n: formatMb(file.size) })}</span>
        </p>
      </div>

      <div className={styles.field}>
        <label className={styles.label} htmlFor="media-alt-az">
          {t('altAz')}
        </label>
        <input
          id="media-alt-az"
          data-autofocus
          className={styles.input}
          value={az}
          maxLength={ALT_MAX + 50}
          autoComplete="off"
          aria-required="true"
          aria-invalid={altErrors.az ? true : undefined}
          aria-describedby={`media-alt-az-hint${altErrors.az ? ' media-alt-az-error' : ''}`}
          onChange={(ev) => setAz(ev.target.value)}
        />
        <span id="media-alt-az-hint" className={styles.hint}>
          {t('altHint')}
        </span>
        {altErrors.az && (
          <span id="media-alt-az-error" className={styles.error}>
            {e(altErrors.az)}
          </span>
        )}
      </div>
      <div className={styles.field}>
        <label className={styles.label} htmlFor="media-alt-en">
          {t('altEn')}
        </label>
        <input
          id="media-alt-en"
          lang="en"
          className={styles.input}
          value={en}
          autoComplete="off"
          aria-invalid={altErrors.en ? true : undefined}
          aria-describedby={altErrors.en ? 'media-alt-en-error' : undefined}
          onChange={(ev) => setEn(ev.target.value)}
        />
        {altErrors.en && (
          <span id="media-alt-en-error" className={styles.error}>
            {e(altErrors.en)}
          </span>
        )}
      </div>

      {busy && (
        <div className={local.progress}>
          <div
            role="progressbar"
            aria-label={t('progressLabel')}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={percent}
            className={local.progressTrack}
          >
            <div className={local.progressFill} style={{ inlineSize: `${percent}%` }} />
          </div>
          <span className={styles.hint}>
            {processing ? t('processing') : t('uploading', { p: percent })}
          </span>
        </div>
      )}
      {shown && (
        <p role="alert" className={styles.error}>
          {shown === 'rate' ? e('rate', { n: until ? secondsLeft(until, now) : 0 }) : e(shown)}
        </p>
      )}
      <p role="status" className={styles.srOnly}>
        {status}
      </p>

      <div className={styles.dialogActions}>
        <button
          type="submit"
          className={`${styles.button} ${styles.primary}`}
          disabled={busy || waiting || fileError !== null}
          aria-busy={busy || undefined}
        >
          {error === 'retry' ? t('retry') : t('upload')}
        </button>
        <button
          type="button"
          className={styles.button}
          onClick={() => {
            handle.current?.abort();
            onClose();
          }}
        >
          {total > 1 ? t('skip') : c('cancel')}
        </button>
      </div>
    </form>
  );
}
