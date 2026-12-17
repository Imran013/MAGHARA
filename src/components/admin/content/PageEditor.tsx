'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import type {
  AdminPageTranslationBody,
  AdminPageTranslationView,
  AdminPageView,
} from '@/contracts/content';
import { adminFetch, type AdminFailure } from '../admin-api';
import { ErrorState, FailureText, LoadingRows } from '../admin-states';
import { useStepUp } from '../StepUp';
import { isSlug, PAGES_API, PAGES_ROUTE, slugify } from './content-view';
import styles from '../Admin.module.css';
import local from './Content.module.css';

interface Draft {
  slug: string;
  title: string;
  bodyMarkdown: string;
  seoTitle: string;
  seoDescription: string;
  noindex: boolean;
}
const EMPTY: Draft = {
  slug: '',
  title: '',
  bodyMarkdown: '',
  seoTitle: '',
  seoDescription: '',
  noindex: false,
};
type LocaleKey = 'az' | 'en';
type Errors = Partial<
  Record<`${LocaleKey}.${'slug' | 'title' | 'seoTitle' | 'seoDescription'}`, string>
>;

function toDraft(v: AdminPageTranslationView | undefined): Draft {
  return v
    ? {
        slug: v.slug,
        title: v.title,
        bodyMarkdown: v.bodyMarkdown,
        seoTitle: v.seoTitle ?? '',
        seoDescription: v.seoDescription ?? '',
        noindex: v.noindex,
      }
    : EMPTY;
}

function toBody(d: Draft): AdminPageTranslationBody {
  return {
    slug: d.slug.trim(),
    title: d.title.trim(),
    bodyMarkdown: d.bodyMarkdown,
    seoTitle: d.seoTitle.trim() || null,
    seoDescription: d.seoDescription.trim() || null,
    noindex: d.noindex,
  };
}

type Load =
  | { kind: 'loading' }
  | { kind: 'ready'; view: AdminPageView }
  | { kind: 'failed'; failure: AdminFailure };

/** Create (`id` null) or edit one page: az and optional en translation, SEO, publish / unpublish. */
export function PageEditor({ id, canWrite }: { id: string | null; canWrite: boolean }) {
  const t = useTranslations('admin.content');
  const router = useRouter();
  const run = useStepUp();
  const [load, setLoad] = useState<Load>(id === null ? { kind: 'loading' } : { kind: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (id === null) return;
    let active = true;
    void adminFetch<AdminPageView>('GET', `${PAGES_API}/${id}`).then((r) => {
      if (active) setLoad(r.ok ? { kind: 'ready', view: r.data } : { kind: 'failed', failure: r });
    });
    return () => {
      active = false;
    };
  }, [id, attempt]);

  const [message, setMessage] = useState<string | null>(null);
  const [failure, setFailure] = useState<AdminFailure | null>(null);
  const [busy, setBusy] = useState<'save' | 'publish' | null>(null);
  const messageRef = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (message) messageRef.current?.focus();
  }, [message]);

  const view = load.kind === 'ready' ? load.view : null;
  const [az, setAz] = useState<Draft>(EMPTY);
  const [en, setEn] = useState<Draft | null>(null);
  const [errors, setErrors] = useState<Errors>({});
  const [synced, setSynced] = useState<AdminPageView | null>(null);
  if (view !== null && synced !== view) {
    // Adopt server state (initial load, save, publish) into the form.
    setSynced(view);
    setAz(toDraft(view.translations.az));
    setEn(view.translations.en ? toDraft(view.translations.en) : null);
  }

  const readOnly = !canWrite;
  const slugAuto = useRef(id === null);

  function validate(): boolean {
    const next: Errors = {};
    const check = (key: LocaleKey, d: Draft) => {
      if (!d.title.trim()) next[`${key}.title`] = t('pages.errors.required');
      if (!d.slug.trim()) next[`${key}.slug`] = t('pages.errors.required');
      else if (!isSlug(d.slug.trim())) next[`${key}.slug`] = t('pages.errors.slug');
      if (d.seoTitle.length > 70) next[`${key}.seoTitle`] = t('pages.errors.slug');
      if (d.seoDescription.length > 200) next[`${key}.seoDescription`] = t('pages.errors.slug');
    };
    check('az', az);
    if (en) check('en', en);
    setErrors(next);
    return Object.keys(next).length === 0;
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    if (busy || readOnly || !validate()) return;
    setFailure(null);
    setMessage(null);
    setBusy('save');
    const result = await run(() =>
      id === null
        ? adminFetch<AdminPageView>('POST', PAGES_API, {
            body: { translations: { az: toBody(az), ...(en ? { en: toBody(en) } : {}) } },
          })
        : adminFetch<AdminPageView>('PATCH', `${PAGES_API}/${id}`, {
            body: {
              version: view?.version,
              translations: { az: toBody(az), en: en ? toBody(en) : null },
            },
          }),
    );
    setBusy(null);
    if (!result.ok) {
      setFailure(result);
      return;
    }
    if (id === null) {
      router.replace(`${PAGES_ROUTE}/${result.data.id}`);
      return;
    }
    setLoad({ kind: 'ready', view: result.data });
    setMessage(t('pages.saved'));
  }

  async function toggle(action: 'publish' | 'unpublish') {
    if (!view || busy) return;
    setFailure(null);
    setMessage(null);
    setBusy('publish');
    const result = await run(() =>
      adminFetch<AdminPageView>('POST', `${PAGES_API}/${view.id}/${action}`, {
        body: { version: view.version },
      }),
    );
    setBusy(null);
    if (!result.ok) {
      setFailure(result);
      return;
    }
    setLoad({ kind: 'ready', view: result.data });
    setMessage(action === 'publish' ? t('pages.published') : t('pages.unpublished'));
  }

  const heading =
    id === null ? t('pages.newTitle') : (view?.translations.az?.title ?? t('pages.editTitle'));
  const legalDraft = view !== null && view.key !== null && view.status === 'draft';

  return (
    <section className={styles.page} aria-labelledby="page-editor-title">
      <div>
        <Link href={PAGES_ROUTE} className={styles.cellLink}>
          {t('back')}
        </Link>
      </div>
      {id !== null && load.kind === 'loading' && <LoadingRows rows={6} />}
      {load.kind === 'failed' && load.failure.status === 404 && (
        <>
          <h1 id="page-editor-title" className={styles.title}>
            {t('pages.notFoundTitle')}
          </h1>
          <p role="status" className={styles.notice}>
            {t('pages.notFound')}
          </p>
        </>
      )}
      {load.kind === 'failed' && load.failure.status !== 404 && (
        <ErrorState failure={load.failure} onRetry={() => setAttempt((n) => n + 1)} />
      )}

      {(id === null || view) && (
        <>
          <div className={styles.header}>
            <div className={local.titleRow}>
              <h1 id="page-editor-title" className={styles.title}>
                {heading}
              </h1>
              {view && <span className={styles.badge}>{t(`status.${view.status}`)}</span>}
              {legalDraft && <span className={styles.badge}>{t('pages.legalDraft')}</span>}
            </div>
            {view && canWrite && view.status !== 'archived' && (
              <button
                type="button"
                className={`${styles.button} ${view.status === 'published' ? '' : styles.primary}`}
                aria-disabled={busy === 'publish'}
                onClick={() => void toggle(view.status === 'published' ? 'unpublish' : 'publish')}
              >
                {view.status === 'published'
                  ? busy === 'publish'
                    ? t('pages.unpublishing')
                    : t('pages.unpublish')
                  : busy === 'publish'
                    ? t('pages.publishing')
                    : t('pages.publish')}
              </button>
            )}
          </div>
          {message && (
            <p ref={messageRef} role="status" tabIndex={-1} className={styles.notice}>
              {message}
            </p>
          )}
          {failure && (
            <p role="alert" className={styles.error}>
              {failure.slug === 'conflict' ? (
                t('pages.errors.slugTaken')
              ) : failure.slug === 'invalid-state-transition' ? (
                t('pages.errors.state')
              ) : (
                <FailureText failure={failure} />
              )}
            </p>
          )}

          <form className={styles.localeStack} onSubmit={save} noValidate>
            <LocaleFields
              heading={t('localeAz')}
              code="az"
              draft={az}
              errors={errors}
              readOnly={readOnly}
              onChange={(next) => {
                if (slugAuto.current && next.title !== az.title) next.slug = slugify(next.title);
                setAz(next);
              }}
              onSlugEdit={() => {
                slugAuto.current = false;
              }}
            />
            {en ? (
              <LocaleFields
                heading={t('localeEn')}
                code="en"
                draft={en}
                errors={errors}
                readOnly={readOnly}
                onChange={setEn}
                onSlugEdit={() => undefined}
                onRemove={() => setEn(null)}
              />
            ) : (
              <div className={styles.localeGroup}>
                <h2 className={styles.groupTitle}>{t('localeEn')}</h2>
                <p className={local.muted}>{t('pages.enOff')}</p>
                {!readOnly && (
                  <div>
                    <button type="button" className={styles.button} onClick={() => setEn(EMPTY)}>
                      {t('pages.addEn')}
                    </button>
                  </div>
                )}
              </div>
            )}
            {canWrite && (
              <div className={styles.actions}>
                <button
                  type="submit"
                  className={`${styles.button} ${styles.primary}`}
                  aria-disabled={busy === 'save'}
                >
                  {busy === 'save' ? t('pages.saving') : t('pages.save')}
                </button>
              </div>
            )}
          </form>
        </>
      )}
    </section>
  );
}

function LocaleFields({
  heading,
  code,
  draft,
  errors,
  readOnly,
  onChange,
  onSlugEdit,
  onRemove,
}: {
  heading: string;
  code: LocaleKey;
  draft: Draft;
  errors: Errors;
  readOnly: boolean;
  onChange: (next: Draft) => void;
  onSlugEdit: () => void;
  onRemove?: () => void;
}) {
  const t = useTranslations('admin.content');
  const uid = useId();
  const set = (patch: Partial<Draft>) => onChange({ ...draft, ...patch });
  const err = (field: 'slug' | 'title' | 'seoTitle' | 'seoDescription') =>
    errors[`${code}.${field}`];
  const fieldProps = (field: 'slug' | 'title' | 'seoTitle' | 'seoDescription') => ({
    id: `${uid}-${field}`,
    'aria-invalid': err(field) ? (true as const) : undefined,
    'aria-describedby': err(field) ? `${uid}-${field}-error` : undefined,
    readOnly,
  });
  const errorText = (field: 'slug' | 'title' | 'seoTitle' | 'seoDescription') =>
    err(field) ? (
      <p id={`${uid}-${field}-error`} role="alert" className={styles.error}>
        {err(field)}
      </p>
    ) : null;

  return (
    <fieldset className={styles.localeGroup} lang={code}>
      <legend className={styles.groupTitle}>{heading}</legend>
      <div className={styles.fieldPair}>
        <div className={styles.field}>
          <label className={styles.label} htmlFor={`${uid}-title`}>
            {t('pages.fieldTitle')}
          </label>
          <input
            {...fieldProps('title')}
            className={styles.input}
            value={draft.title}
            maxLength={160}
            onChange={(e) => set({ title: e.target.value })}
          />
          {errorText('title')}
        </div>
        <div className={styles.field}>
          <label className={styles.label} htmlFor={`${uid}-slug`}>
            {t('pages.fieldSlug')}
          </label>
          <input
            {...fieldProps('slug')}
            className={styles.input}
            value={draft.slug}
            maxLength={80}
            autoCapitalize="none"
            spellCheck={false}
            onChange={(e) => {
              onSlugEdit();
              set({ slug: e.target.value });
            }}
          />
          <p className={styles.hint}>{t('pages.slugHint')}</p>
          {errorText('slug')}
        </div>
      </div>
      <div className={styles.field}>
        <label className={styles.label} htmlFor={`${uid}-body`}>
          {t('pages.fieldBody')}
        </label>
        <textarea
          id={`${uid}-body`}
          className={`${styles.textarea} ${local.body}`}
          value={draft.bodyMarkdown}
          maxLength={100000}
          readOnly={readOnly}
          aria-describedby={`${uid}-body-hint`}
          spellCheck
          onChange={(e) => set({ bodyMarkdown: e.target.value })}
        />
        <p id={`${uid}-body-hint`} className={styles.hint}>
          {t('pages.bodyHint')}
        </p>
      </div>
      <div className={styles.fieldPair}>
        <div className={styles.field}>
          <label className={styles.label} htmlFor={`${uid}-seoTitle`}>
            {t('pages.fieldSeoTitle')}
          </label>
          <input
            {...fieldProps('seoTitle')}
            className={styles.input}
            value={draft.seoTitle}
            maxLength={70}
            onChange={(e) => set({ seoTitle: e.target.value })}
          />
          {errorText('seoTitle')}
        </div>
        <div className={styles.field}>
          <label className={styles.label} htmlFor={`${uid}-seoDescription`}>
            {t('pages.fieldSeoDescription')}
          </label>
          <input
            {...fieldProps('seoDescription')}
            className={styles.input}
            value={draft.seoDescription}
            maxLength={200}
            onChange={(e) => set({ seoDescription: e.target.value })}
          />
          {errorText('seoDescription')}
        </div>
      </div>
      <label className={styles.checkRow}>
        <input
          type="checkbox"
          checked={draft.noindex}
          disabled={readOnly}
          onChange={(e) => set({ noindex: e.target.checked })}
        />
        <span>{t('pages.fieldNoindex')}</span>
      </label>
      {onRemove && !readOnly && (
        <div>
          <button type="button" className={`${styles.button} ${styles.danger}`} onClick={onRemove}>
            {t('pages.removeEn')}
          </button>
        </div>
      )}
    </fieldset>
  );
}
