'use client';
import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState, type ChangeEvent, type KeyboardEvent } from 'react';
import type { MediaDto } from '@/contracts/media-admin';
import { Detached } from './Detached';
import { MediaAltDialog } from './MediaAltDialog';
import { MediaUploadDialog } from './MediaUploadDialog';
import {
  MEDIA_LIMIT,
  appendMedia,
  atLimit,
  loadMedia,
  moveMedia,
  removeMedia,
  restoreMedia,
  type MediaState,
} from './media-gallery';
import { MEDIA_ACCEPT, checkFile } from './media-upload';
import styles from '../Admin.module.css';
import local from './Products.module.css';

/** `srcset` from the avif/webp/jpeg variants; the picture falls back to the widest jpeg. */
function Picture({ media, alt, lazy }: { media: MediaDto; alt: string; lazy: boolean }) {
  const sets = (['avif', 'webp', 'jpeg'] as const).map((format) => ({
    format,
    list: media.variants.filter((v) => v.format === format && v.width <= 640),
  }));
  const fallback = sets.find((s) => s.format === 'jpeg')?.list.at(-1);
  return (
    <picture>
      {sets
        .filter((s) => s.format !== 'jpeg' && s.list.length > 0)
        .map((s) => (
          <source
            key={s.format}
            type={`image/${s.format}`}
            srcSet={s.list.map((v) => `${v.url} ${v.width}w`).join(', ')}
            sizes="(min-width: 768px) 14rem, 45vw"
          />
        ))}
      <img
        src={fallback?.url ?? media.variants[0]?.url}
        alt={alt}
        width={media.width}
        height={media.height}
        loading={lazy ? 'lazy' : undefined}
        className={local.galleryImg}
      />
    </picture>
  );
}

/** Editor section "Şəkillər": upload queue, staged order, alt edit. Order is part of the product form. */
export function MediaSection({
  ids,
  canWrite,
  onChange,
  onUploaded,
}: {
  ids: readonly string[];
  canWrite: boolean;
  onChange: (ids: string[]) => void;
  /** Reports an uploaded (not yet linked) asset so the unsaved dialog can warn about it. */
  onUploaded: (id: string) => void;
}) {
  const t = useTranslations('admin.catalog.media');
  const r = useTranslations('admin.catalog.reorder');
  const [states, setStates] = useState<Record<string, MediaState>>({});
  const [queue, setQueue] = useState<File[]>([]);
  const [queueTotal, setQueueTotal] = useState(0);
  const [removed, setRemoved] = useState<{ id: string; at: number }[]>([]);
  const [editing, setEditing] = useState<string | null>(null);
  const [announce, setAnnounce] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const [pickError, setPickError] = useState<string | null>(null);
  const requested = useRef(new Set<string>());
  const input = useRef<HTMLInputElement>(null);
  const root = useRef<HTMLOListElement>(null);
  const focusAfter = useRef<string | null>(null);

  const idsKey = ids.join('|');
  function fetchIds(list: readonly string[]) {
    const fresh = list.filter((id) => !requested.current.has(id));
    if (fresh.length === 0) return;
    fresh.forEach((id) => requested.current.add(id));
    setStates((s) => ({
      ...s,
      ...Object.fromEntries(fresh.map((id) => [id, { state: 'loading' as const }])),
    }));
    void loadMedia(fresh, (id, state) => setStates((s) => ({ ...s, [id]: state })));
  }
  useEffect(() => {
    fetchIds(idsKey === '' ? [] : idsKey.split('|'));
  }, [idsKey]);
  useEffect(() => {
    const target = focusAfter.current;
    if (target === null) return;
    focusAfter.current = null;
    root.current?.querySelector<HTMLElement>(`[data-move="${target}"]`)?.focus();
  });

  const ready = (id: string) => {
    const s = states[id];
    return s?.state === 'ready' ? s.media : null;
  };
  const altOf = (id: string) => ready(id)?.alt.az ?? t('unnamed');

  function move(id: string, dir: 'up' | 'down') {
    const next = moveMedia(ids, id, dir);
    if (next === ids) return;
    onChange([...next]);
    focusAfter.current = `${id}:${dir}`;
    setAnnounce(
      r('moved', { name: altOf(id), position: next.indexOf(id) + 1, total: next.length }),
    );
  }
  function onKeyDown(event: KeyboardEvent<HTMLLIElement>, id: string) {
    if (!canWrite || !event.altKey) return;
    if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      event.preventDefault();
      move(id, event.key === 'ArrowUp' ? 'up' : 'down');
    }
  }
  function remove(id: string) {
    const out = removeMedia(ids, id);
    onChange(out.ids);
    setRemoved((list) => [...list, { id, at: out.at }]);
    setAnnounce(t('removedAnnounce'));
  }
  function restore(item: { id: string; at: number }) {
    onChange(restoreMedia(ids, item.id, item.at));
    setRemoved((list) => list.filter((x) => x.id !== item.id));
  }

  function pick(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? []);
    event.target.value = '';
    addFiles(files);
  }
  function addFiles(files: File[]) {
    const room = MEDIA_LIMIT - ids.length - queue.length;
    const valid = files.filter((f) => checkFile(f) === null).slice(0, Math.max(0, room));
    // Wrong type or size is refused right here; the upload dialog repeats the checks for the rest.
    const refused = files.find((f) => checkFile(f) !== null);
    setPickError(refused ? checkFile(refused) : null);
    if (valid.length === 0) return;
    setNotice(null);
    setQueue((q) => [...q, ...valid]);
    setQueueTotal((n) => n + valid.length);
  }
  function nextFile() {
    setQueue((q) => {
      const rest = q.slice(1);
      if (rest.length === 0) setQueueTotal(0);
      return rest;
    });
  }
  function uploaded(media: MediaDto) {
    requested.current.add(media.id);
    setStates((s) => ({ ...s, [media.id]: { state: 'ready', media } }));
    onChange(appendMedia(ids, media.id));
    onUploaded(media.id);
    setNotice(t('uploadedNote'));
    setAnnounce(t('uploadedAnnounce'));
    nextFile();
  }

  const e = useTranslations('admin.catalog.media.errors');
  const full = atLimit(ids.length);
  const index = queueTotal - queue.length + 1;
  const editingMedia = editing === null ? null : ready(editing);

  return (
    <div className={local.media}>
      {canWrite && (
        <div className={local.dropZone}>
          <input
            ref={input}
            type="file"
            accept={MEDIA_ACCEPT}
            multiple
            hidden
            tabIndex={-1}
            onChange={pick}
          />
          <button
            type="button"
            className={styles.button}
            disabled={full}
            aria-describedby={full ? 'media-limit' : undefined}
            onClick={() => input.current?.click()}
          >
            {t('uploadButton')}
          </button>
          <p
            className={local.dropText}
            onDragOver={(ev) => ev.preventDefault()}
            onDrop={(ev) => {
              ev.preventDefault();
              if (!full) addFiles(Array.from(ev.dataTransfer.files));
            }}
          >
            {t('dropText')}
          </p>
        </div>
      )}
      {full && (
        <p id="media-limit" className={styles.hint}>
          {t('limit', { max: MEDIA_LIMIT })}
        </p>
      )}
      {pickError && (
        <p role="alert" className={styles.error}>
          {e(pickError as 'type')}
        </p>
      )}
      {notice && (
        <p role="status" className={styles.hint}>
          {notice}
        </p>
      )}

      {ids.length === 0 ? (
        <div className={styles.notice}>
          <p>{t('empty')}</p>
          <p className={styles.hint}>{t('emptyHint')}</p>
        </div>
      ) : (
        <ol ref={root} className={local.gallery} aria-label={t('galleryLabel')}>
          {ids.map((id, index) => {
            const state = states[id] ?? { state: 'loading' as const };
            const media = state.state === 'ready' ? state.media : null;
            const name = altOf(id);
            return (
              <li
                key={id}
                className={local.galleryCard}
                aria-busy={state.state === 'loading' || undefined}
                onKeyDown={(ev) => onKeyDown(ev, id)}
              >
                <div className={local.galleryFrame}>
                  {media ? (
                    <Picture media={media} alt={media.alt.az} lazy={index > 3} />
                  ) : state.state === 'loading' ? (
                    <div className={`${styles.skeleton} ${local.galleryImg}`} />
                  ) : null}
                  <span className={local.badge}>{index + 1}</span>
                </div>
                {index === 0 && <span className={styles.chip}>{t('primary')}</span>}
                {state.state === 'error' ? (
                  <div role="alert">
                    <p className={styles.error}>{t('loadFailed')}</p>
                    <button
                      type="button"
                      className={styles.button}
                      onClick={() => {
                        requested.current.delete(id);
                        fetchIds([id]);
                      }}
                    >
                      {t('retry')}
                    </button>
                  </div>
                ) : (
                  media && (
                    <>
                      <p className={local.altText}>{media.alt.az}</p>
                      {media.alt.en === null && <span className={styles.chip}>{t('noEn')}</span>}
                    </>
                  )
                )}
                <div className={local.cardActions}>
                  {canWrite && (
                    <>
                      <button
                        type="button"
                        className={styles.moveButton}
                        data-move={`${id}:up`}
                        aria-disabled={index === 0 ? true : undefined}
                        aria-label={r('itemUp', { name })}
                        onClick={() => index > 0 && move(id, 'up')}
                      >
                        <span aria-hidden="true">{'↑'}</span>
                      </button>
                      <button
                        type="button"
                        className={styles.moveButton}
                        data-move={`${id}:down`}
                        aria-disabled={index === ids.length - 1 ? true : undefined}
                        aria-label={r('itemDown', { name })}
                        onClick={() => index < ids.length - 1 && move(id, 'down')}
                      >
                        <span aria-hidden="true">{'↓'}</span>
                      </button>
                    </>
                  )}
                  {media && (
                    <button type="button" className={styles.button} onClick={() => setEditing(id)}>
                      {t('editAlt')}
                    </button>
                  )}
                  {canWrite && (
                    <button type="button" className={styles.button} onClick={() => remove(id)}>
                      {t('remove')}
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ol>
      )}

      {removed.length > 0 && (
        <ul className={local.undoList}>
          {removed.map((item) => (
            <li key={item.id}>
              {t('removedNote')}{' '}
              <button type="button" className={styles.button} onClick={() => restore(item)}>
                {t('undo')}
              </button>
            </li>
          ))}
        </ul>
      )}
      <p role="status" className={styles.srOnly}>
        {announce}
      </p>

      <Detached>
        <MediaUploadDialog
          open={queue.length > 0}
          file={queue[0] ?? null}
          index={index}
          total={queueTotal}
          onUploaded={uploaded}
          onClose={nextFile}
        />
        <MediaAltDialog
          open={editing !== null}
          media={editingMedia}
          canWrite={canWrite}
          onClose={() => setEditing(null)}
          onSaved={(media) => {
            setStates((s) => ({ ...s, [media.id]: { state: 'ready', media } }));
            setAnnounce(t('altSaved'));
          }}
          onDeleted={(id) => {
            onChange(ids.filter((x) => x !== id));
            setRemoved((list) => list.filter((x) => x.id !== id));
          }}
        />
      </Detached>
    </div>
  );
}
