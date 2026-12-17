'use client';
import { useTranslations } from 'next-intl';
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import {
  BLOCK_TYPES,
  type AdminBlockPreviewItem,
  type AdminBlockView,
  type BlockType,
} from '@/contracts/content';
import { adminFetch, type AdminFailure } from '../admin-api';
import { AdminDialog } from '../AdminDialog';
import { ErrorState, FailureText, LoadingRows } from '../admin-states';
import { ReorderList } from '../catalog/ReorderList';
import { formatDateTime } from '../format-date';
import { useAdminQuery } from '../use-admin-query';
import { useStepUp } from '../StepUp';
import { bakuToIso } from '../promotions/promotions-view';
import {
  blockTitle,
  buildConfig,
  buildContent,
  CONTENT_SPECS,
  draftFromView,
  newDraft,
  scheduleIso,
  validateDraft,
  type BlockDraft,
} from './block-form';
import { BLOCKS_API, blockWindow } from './content-view';
import styles from '../Admin.module.css';
import local from './Content.module.css';

interface ListBody {
  items: AdminBlockView[];
}
interface PreviewBody {
  at: string;
  items: AdminBlockPreviewItem[];
}

type Editing = { mode: 'new'; type: BlockType } | { mode: 'edit'; view: AdminBlockView } | null;

/** Home page blocks: ordered list with keyboard reordering, add / edit / delete, schedule, preview. */
export function HomeBlocks() {
  const t = useTranslations('admin.content');
  const run = useStepUp();
  const query = useAdminQuery<ListBody>(BLOCKS_API);
  const result = query.result;
  const [items, setItems] = useState<AdminBlockView[] | null>(null);
  const [seen, setSeen] = useState<ListBody | null>(null);
  if (result?.ok && seen !== result.data) {
    setSeen(result.data);
    setItems(result.data.items);
  }
  const [editing, setEditing] = useState<Editing>(null);
  const [newType, setNewType] = useState<BlockType>('hero');
  const [deleting, setDeleting] = useState<AdminBlockView | null>(null);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<AdminFailure | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const messageRef = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (message) messageRef.current?.focus();
  }, [message]);
  const [now] = useState(() => Date.now());

  async function reorder(ids: string[]): Promise<boolean> {
    setFailure(null);
    setMessage(null);
    const r = await run(() =>
      adminFetch<ListBody>('PUT', `${BLOCKS_API}/reorder`, { body: { ids } }),
    );
    if (!r.ok) {
      setFailure(r);
      return false;
    }
    setItems(r.data.items);
    setMessage(t('blocks.reordered'));
    return true;
  }

  async function remove() {
    if (!deleting || busy) return;
    setBusy(true);
    const r = await run(() => adminFetch('DELETE', `${BLOCKS_API}/${deleting.id}`));
    setBusy(false);
    setDeleting(null);
    if (!r.ok) {
      setFailure(r);
      return;
    }
    setMessage(t('blocks.deleted'));
    query.reload();
  }

  return (
    <section className={styles.page} aria-labelledby="blocks-title">
      <div className={styles.header}>
        <h1 id="blocks-title" className={styles.title}>
          {t('blocks.title')}
        </h1>
        <div className={styles.actions}>
          <label className={styles.srOnly} htmlFor="new-block-type">
            {t('blocks.fieldType')}
          </label>
          <select
            id="new-block-type"
            className={styles.select}
            value={newType}
            onChange={(e) => setNewType(BLOCK_TYPES.find((b) => b === e.target.value) ?? 'hero')}
          >
            {BLOCK_TYPES.map((type) => (
              <option key={type} value={type}>
                {t(`blocks.type.${type}`)}
              </option>
            ))}
          </select>
          <button
            type="button"
            className={`${styles.button} ${styles.primary}`}
            onClick={() => setEditing({ mode: 'new', type: newType })}
          >
            {t('blocks.add')}
          </button>
        </div>
      </div>

      {message && (
        <p ref={messageRef} role="status" tabIndex={-1} className={styles.notice}>
          {message}
        </p>
      )}
      {failure && (
        <p role="alert" className={styles.error}>
          <FailureText failure={failure} />
        </p>
      )}
      {result === null && <LoadingRows rows={5} />}
      {result && !result.ok && <ErrorState failure={result} onRetry={query.reload} />}
      {items && items.length === 0 && (
        <p role="status" className={styles.notice}>
          {t('blocks.empty')}
        </p>
      )}
      {items && items.length > 0 && (
        <ReorderList
          label={t('blocks.listLabel')}
          canReorder
          onSave={reorder}
          items={items.map((view) => ({
            id: view.id,
            label: blockTitle(view) || t(`blocks.type.${view.type}`),
            content: <BlockSummary view={view} now={now} />,
            actions: (
              <div className={styles.reorderActions}>
                <button
                  type="button"
                  className={styles.button}
                  aria-label={`${t('blocks.edit')}: ${blockTitle(view) || t(`blocks.type.${view.type}`)}`}
                  onClick={() => setEditing({ mode: 'edit', view })}
                >
                  {t('blocks.edit')}
                </button>
                <button
                  type="button"
                  className={`${styles.button} ${styles.danger}`}
                  aria-label={`${t('blocks.delete')}: ${blockTitle(view) || t(`blocks.type.${view.type}`)}`}
                  onClick={() => setDeleting(view)}
                >
                  {t('blocks.delete')}
                </button>
              </div>
            ),
          }))}
        />
      )}

      <PreviewPanel />

      <AdminDialog
        open={editing !== null}
        title={editing?.mode === 'edit' ? t('blocks.editTitle') : t('blocks.addTitle')}
        variant="drawer"
        onClose={() => setEditing(null)}
        onCancelRequest={() => setEditing(null)}
      >
        {editing && (
          <BlockForm
            editing={editing}
            onCancel={() => setEditing(null)}
            onSaved={() => {
              setEditing(null);
              setMessage(t('blocks.saved'));
              query.reload();
            }}
          />
        )}
      </AdminDialog>

      <AdminDialog
        open={deleting !== null}
        title={t('blocks.deleteTitle')}
        onClose={() => setDeleting(null)}
        onCancelRequest={() => {
          if (!busy) setDeleting(null);
        }}
      >
        <div className={styles.dialogBody}>
          <p>{t('blocks.deleteBody')}</p>
          <div className={styles.dialogActions}>
            <button type="button" className={styles.button} onClick={() => setDeleting(null)}>
              {t('blocks.cancel')}
            </button>
            <button
              type="button"
              className={`${styles.button} ${styles.danger}`}
              aria-disabled={busy}
              onClick={() => void remove()}
            >
              {busy ? t('blocks.deleting') : t('blocks.deleteConfirm')}
            </button>
          </div>
        </div>
      </AdminDialog>
    </section>
  );
}

function BlockSummary({ view, now }: { view: AdminBlockView; now: number }) {
  const t = useTranslations('admin.content.blocks');
  const state = blockWindow(view, now);
  const badge = {
    hidden: t('badgeHidden'),
    live: t('badgeLive'),
    scheduled: t('badgeScheduled'),
    expired: t('badgeExpired'),
  }[state];
  return (
    <div className={local.rowMain}>
      <div className={local.rowTop}>
        <strong>{blockTitle(view) || t(`type.${view.type}`)}</strong>
        <span className={styles.badge}>{t(`type.${view.type}`)}</span>
        <span className={styles.badge}>{badge}</span>
      </div>
      {(view.startsAt || view.endsAt) && (
        <p className={local.muted}>
          {view.startsAt ? formatDateTime(view.startsAt, true) : '-'}
          {' – '}
          {view.endsAt ? formatDateTime(view.endsAt, true) : '-'}
        </p>
      )}
    </div>
  );
}

/** Which blocks a visitor would see at a chosen Baku time (server decides, the page only shows it). */
function PreviewPanel() {
  const t = useTranslations('admin.content.blocks');
  const uid = useId();
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState('');
  const [applied, setApplied] = useState('');
  const iso = applied ? bakuToIso(applied) : null;
  const path = open
    ? `${BLOCKS_API}/preview?locale=az${iso ? `&at=${encodeURIComponent(iso)}` : ''}`
    : null;
  const query = useAdminQuery<PreviewBody>(path);
  const result = query.result;
  return (
    <details className={styles.localeGroup} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary className={styles.groupTitle}>{t('previewTitle')}</summary>
      <div className={styles.localeInner}>
        <form
          className={styles.toolbar}
          onSubmit={(e) => {
            e.preventDefault();
            setApplied(at);
          }}
        >
          <div className={styles.field}>
            <label className={styles.label} htmlFor={`${uid}-at`}>
              {t('previewAt')}
            </label>
            <input
              id={`${uid}-at`}
              type="datetime-local"
              className={styles.input}
              value={at}
              onChange={(e) => setAt(e.target.value)}
            />
          </div>
          <button type="submit" className={styles.button}>
            {t('preview')}
          </button>
        </form>
        {result === null && open && <LoadingRows rows={3} />}
        {result && !result.ok && <ErrorState failure={result} onRetry={query.reload} />}
        {result?.ok && result.data.items.length === 0 && (
          <p role="status" className={local.muted}>
            {t('previewEmpty')}
          </p>
        )}
        {result?.ok && result.data.items.length > 0 && (
          <ul className={local.previewList}>
            {result.data.items.map((item) => (
              <li key={item.id} className={local.previewItem}>
                <span>{item.block === null ? t('previewInvalid') : t(`type.${item.type}`)}</span>
                <span className={styles.badge}>
                  {item.visible ? t('previewVisible') : t('previewNotVisible')}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </details>
  );
}

function BlockForm({
  editing,
  onCancel,
  onSaved,
}: {
  editing: NonNullable<Editing>;
  onCancel: () => void;
  onSaved: () => void;
}) {
  const t = useTranslations('admin.content.blocks');
  const tc = useTranslations('admin.content');
  const run = useStepUp();
  const uid = useId();
  const view = editing.mode === 'edit' ? editing.view : null;
  const type: BlockType = view ? view.type : (editing as { type: BlockType }).type;
  const [draft, setDraft] = useState<BlockDraft>(() =>
    view ? draftFromView(view) : newDraft(type),
  );
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<AdminFailure | null>(null);

  const cfg = (key: string, value: string) =>
    setDraft((d) => ({ ...d, config: { ...d.config, [key]: value } }));
  const errText = (key: string) =>
    errors[key] ? t(`errors.${errors[key] as 'required' | 'href' | 'uuid' | 'schedule'}`) : null;
  const fieldErr = (key: string) => ({
    'aria-invalid': errors[key] ? (true as const) : undefined,
    'aria-describedby': errors[key] ? `${uid}-${key}-error` : undefined,
  });
  const errorLine = (key: string) =>
    errors[key] ? (
      <p id={`${uid}-${key}-error`} role="alert" className={styles.error}>
        {errText(key)}
      </p>
    ) : null;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    const found = validateDraft(type, draft);
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    setBusy(true);
    setFailure(null);
    const startsAt = scheduleIso(draft.startsAt);
    const endsAt = scheduleIso(draft.endsAt);
    const config = buildConfig(type, draft.config);
    const az = buildContent(type, draft.az);
    const en = draft.en ? buildContent(type, draft.en) : null;
    const result = await run(() =>
      view
        ? adminFetch<AdminBlockView>('PATCH', `${BLOCKS_API}/${view.id}`, {
            body: {
              version: view.version,
              status: draft.status,
              startsAt,
              endsAt,
              config,
              translations: { az, en },
            },
          })
        : adminFetch<AdminBlockView>('POST', BLOCKS_API, {
            body: {
              type,
              status: draft.status,
              startsAt,
              endsAt,
              config,
              translations: { az, ...(en ? { en } : {}) },
            },
          }),
    );
    setBusy(false);
    if (!result.ok) {
      setFailure(result);
      return;
    }
    onSaved();
  }

  const text = (key: string, label: string, opts: { multiline?: boolean; max?: number } = {}) => (
    <div className={styles.field}>
      <label className={styles.label} htmlFor={`${uid}-${key}`}>
        {label}
      </label>
      {opts.multiline ? (
        <textarea
          id={`${uid}-${key}`}
          className={styles.textarea}
          value={draft.config[key] ?? ''}
          onChange={(e) => cfg(key, e.target.value)}
          {...fieldErr(key)}
        />
      ) : (
        <input
          id={`${uid}-${key}`}
          className={styles.input}
          value={draft.config[key] ?? ''}
          maxLength={opts.max ?? 500}
          autoComplete="off"
          spellCheck={false}
          onChange={(e) => cfg(key, e.target.value)}
          {...fieldErr(key)}
        />
      )}
      {errorLine(key)}
    </div>
  );

  const contentGroup = (locale: 'az' | 'en') => {
    const values = locale === 'az' ? draft.az : draft.en;
    if (!values) return null;
    return (
      <fieldset className={styles.localeGroup} lang={locale}>
        <legend className={styles.groupTitle}>
          {locale === 'az' ? tc('localeAz') : tc('localeEn')}
        </legend>
        {CONTENT_SPECS[type].map((s) => {
          const id = `${locale}.${s.key}`;
          const set = (value: string) =>
            setDraft((d) => ({ ...d, [locale]: { ...(d[locale] ?? {}), [s.key]: value } }));
          return (
            <div className={styles.field} key={id}>
              <label className={styles.label} htmlFor={`${uid}-${id}`}>
                {t(s.label)}
              </label>
              {s.multiline ? (
                <textarea
                  id={`${uid}-${id}`}
                  className={styles.textarea}
                  value={values[s.key] ?? ''}
                  maxLength={s.max}
                  onChange={(e) => set(e.target.value)}
                  {...fieldErr(id)}
                />
              ) : (
                <input
                  id={`${uid}-${id}`}
                  className={styles.input}
                  value={values[s.key] ?? ''}
                  maxLength={s.max}
                  onChange={(e) => set(e.target.value)}
                  {...fieldErr(id)}
                />
              )}
              {errorLine(id)}
            </div>
          );
        })}
        {locale === 'en' && (
          <div>
            <button
              type="button"
              className={`${styles.button} ${styles.danger}`}
              onClick={() => setDraft((d) => ({ ...d, en: null }))}
            >
              {t('removeEn')}
            </button>
          </div>
        )}
      </fieldset>
    );
  };

  return (
    <form className={local.dialogForm} onSubmit={submit} noValidate>
      <p className={local.muted}>{t(`type.${type}`)}</p>
      {failure && (
        <p role="alert" className={styles.error}>
          <FailureText failure={failure} />
        </p>
      )}
      <div className={styles.field}>
        <label className={styles.label} htmlFor={`${uid}-status`}>
          {t('fieldStatus')}
        </label>
        <select
          id={`${uid}-status`}
          className={styles.select}
          value={draft.status}
          onChange={(e) =>
            setDraft((d) => ({
              ...d,
              status: e.target.value === 'published' ? 'published' : 'draft',
            }))
          }
        >
          <option value="draft">{t('badgeHidden')}</option>
          <option value="published">{t('badgeLive')}</option>
        </select>
      </div>
      <fieldset className={styles.localeGroup}>
        <legend className={styles.groupTitle}>{t('schedule')}</legend>
        <div className={styles.fieldPair}>
          <div className={styles.field}>
            <label className={styles.label} htmlFor={`${uid}-starts`}>
              {t('fieldStarts')}
            </label>
            <input
              id={`${uid}-starts`}
              type="datetime-local"
              className={styles.input}
              value={draft.startsAt}
              onChange={(e) => setDraft((d) => ({ ...d, startsAt: e.target.value }))}
            />
          </div>
          <div className={styles.field}>
            <label className={styles.label} htmlFor={`${uid}-ends`}>
              {t('fieldEnds')}
            </label>
            <input
              id={`${uid}-ends`}
              type="datetime-local"
              className={styles.input}
              value={draft.endsAt}
              onChange={(e) => setDraft((d) => ({ ...d, endsAt: e.target.value }))}
              {...fieldErr('endsAt')}
            />
            {errorLine('endsAt')}
          </div>
        </div>
        <p className={styles.hint}>{t('scheduleHint')}</p>
      </fieldset>

      {type === 'hero' && (
        <>
          {text('ctaHref', t('fieldCtaHref'))}
          {text('mediaId', t('fieldMedia'))}
          <div className={styles.field}>
            <label className={styles.label} htmlFor={`${uid}-align`}>
              {t('fieldAlign')}
            </label>
            <select
              id={`${uid}-align`}
              className={styles.select}
              value={draft.config['align'] ?? 'left'}
              onChange={(e) => cfg('align', e.target.value)}
            >
              <option value="left">{t('alignLeft')}</option>
              <option value="center">{t('alignCenter')}</option>
            </select>
          </div>
        </>
      )}
      {type === 'collection' && (
        <>
          {text('categoryId', t('fieldCategory'))}
          {text('productIds', t('fieldProducts'), { multiline: true })}
          <div className={styles.field}>
            <label className={styles.label} htmlFor={`${uid}-limit`}>
              {t('fieldLimit')}
            </label>
            <input
              id={`${uid}-limit`}
              type="number"
              min={1}
              max={12}
              className={styles.input}
              value={draft.config['limit'] ?? '8'}
              onChange={(e) => cfg('limit', e.target.value)}
            />
          </div>
        </>
      )}
      {type === 'category_tiles' && text('categoryIds', t('fieldCategories'), { multiline: true })}
      {type === 'banner' && (
        <>
          {text('href', t('fieldHref'))}
          {text('mediaId', t('fieldMedia'))}
          <div className={styles.field}>
            <label className={styles.label} htmlFor={`${uid}-tone`}>
              {t('fieldTone')}
            </label>
            <select
              id={`${uid}-tone`}
              className={styles.select}
              value={draft.config['tone'] ?? 'info'}
              onChange={(e) => cfg('tone', e.target.value)}
            >
              <option value="info">{t('toneInfo')}</option>
              <option value="promo">{t('tonePromo')}</option>
            </select>
          </div>
        </>
      )}

      {contentGroup('az')}
      {draft.en ? (
        contentGroup('en')
      ) : (
        <div>
          <button
            type="button"
            className={styles.button}
            onClick={() =>
              setDraft((d) => ({
                ...d,
                en: Object.fromEntries(CONTENT_SPECS[type].map((s) => [s.key, ''])),
              }))
            }
          >
            {t('addEn')}
          </button>
        </div>
      )}

      <div className={styles.dialogActions}>
        <button type="button" className={styles.button} onClick={onCancel}>
          {t('cancel')}
        </button>
        <button type="submit" className={`${styles.button} ${styles.primary}`} aria-disabled={busy}>
          {busy ? t('saving') : t('save')}
        </button>
      </div>
    </form>
  );
}
