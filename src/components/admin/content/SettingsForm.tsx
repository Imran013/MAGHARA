'use client';
import { useTranslations } from 'next-intl';
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import type { AdminSettingsView, ContactSettings } from '@/contracts/content';
import { adminFetch, type AdminFailure } from '../admin-api';
import { ErrorState, FailureText, LoadingRows } from '../admin-states';
import { formatDateTime } from '../format-date';
import { useAdminQuery } from '../use-admin-query';
import { useStepUp } from '../StepUp';
import { SETTINGS_API } from './content-view';
import styles from '../Admin.module.css';
import local from './Content.module.css';

const FIELDS = ['legalName', 'taxId', 'address', 'phone', 'email', 'workingHours'] as const;
const MAX: Record<(typeof FIELDS)[number], number> = {
  legalName: 160,
  taxId: 40,
  address: 300,
  phone: 40,
  email: 120,
  workingHours: 200,
};
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Contact settings (Q-01 placeholders are `[DEMO]`); saving needs a fresh step-up. */
export function SettingsForm({ canWrite }: { canWrite: boolean }) {
  const query = useAdminQuery<AdminSettingsView>(SETTINGS_API);
  const t = useTranslations('admin.content.settings');
  const result = query.result;
  return (
    <section className={styles.page} aria-labelledby="settings-title">
      <div className={styles.header}>
        <h1 id="settings-title" className={styles.title}>
          {t('title')}
        </h1>
      </div>
      {result === null && <LoadingRows rows={6} />}
      {result && !result.ok && <ErrorState failure={result} onRetry={query.reload} />}
      {result?.ok && <ContactForm view={result.data} canWrite={canWrite} />}
    </section>
  );
}

function ContactForm({ view, canWrite }: { view: AdminSettingsView; canWrite: boolean }) {
  const t = useTranslations('admin.content.settings');
  const uid = useId();
  const run = useStepUp();
  const [saved, setSaved] = useState(view);
  const [draft, setDraft] = useState<ContactSettings>(view.contact);
  const [errors, setErrors] = useState<Partial<Record<(typeof FIELDS)[number], string>>>({});
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<AdminFailure | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const messageRef = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (message) messageRef.current?.focus();
  }, [message]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || !canWrite) return;
    const next: typeof errors = {};
    for (const key of FIELDS) {
      const value = draft[key].trim();
      if (!value) next[key] = t('errors.required');
      else if (key === 'email' && !value.startsWith('[DEMO]') && !EMAIL.test(value)) {
        next[key] = t('errors.email');
      }
    }
    setErrors(next);
    if (Object.keys(next).length > 0) return;
    setBusy(true);
    setFailure(null);
    setMessage(null);
    const contact = Object.fromEntries(FIELDS.map((k) => [k, draft[k].trim()]));
    const result = await run(() =>
      adminFetch<AdminSettingsView>('PATCH', SETTINGS_API, { body: { contact } }),
    );
    setBusy(false);
    if (!result.ok) {
      setFailure(result);
      return;
    }
    setSaved(result.data);
    setDraft(result.data.contact);
    setMessage(t('saved'));
  }

  return (
    <form className={styles.localeStack} onSubmit={submit} noValidate>
      <p className={styles.notice}>{t('demoNote')}</p>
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
      <fieldset className={styles.localeGroup}>
        <legend className={styles.groupTitle}>{t('contact')}</legend>
        <div className={styles.fieldPair}>
          {FIELDS.map((key) => (
            <div className={styles.field} key={key}>
              <label className={styles.label} htmlFor={`${uid}-${key}`}>
                {t(key)}
              </label>
              <input
                id={`${uid}-${key}`}
                className={styles.input}
                value={draft[key]}
                maxLength={MAX[key]}
                readOnly={!canWrite}
                autoComplete="off"
                type={key === 'email' ? 'text' : 'text'}
                inputMode={key === 'phone' ? 'tel' : undefined}
                aria-invalid={errors[key] ? true : undefined}
                aria-describedby={errors[key] ? `${uid}-${key}-error` : undefined}
                onChange={(e) => setDraft((d) => ({ ...d, [key]: e.target.value }))}
              />
              {errors[key] && (
                <p id={`${uid}-${key}-error`} role="alert" className={styles.error}>
                  {errors[key]}
                </p>
              )}
            </div>
          ))}
        </div>
        <p className={local.muted}>
          {t('updated')}
          {': '}
          {saved.updatedAt ? formatDateTime(saved.updatedAt, false) : t('never')}
        </p>
      </fieldset>
      {canWrite ? (
        <div className={styles.actions}>
          <button
            type="submit"
            className={`${styles.button} ${styles.primary}`}
            aria-disabled={busy}
          >
            {busy ? t('saving') : t('save')}
          </button>
        </div>
      ) : (
        <p className={local.muted}>{t('readOnly')}</p>
      )}
    </form>
  );
}
