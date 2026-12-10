'use client';
import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';
import { staffTotpBody } from '@/contracts/staff-auth';
import { api } from '@/components/forms/api';
import { CheckboxField } from '@/components/forms/CheckboxField';
import { Form } from '@/components/forms/Form';
import { fieldMessageKey } from '@/components/forms/messages';
import { TextField } from '@/components/forms/TextField';
import { useFormErrors } from '@/components/forms/useFormErrors';
import { validateWith } from '@/components/forms/validate';
import styles from './SignIn.module.css';
import { QrCode } from './QrCode';
import { groupSecret, recoveryCodesText } from './staff-auth-flow';

const ENROLL_PATH = '/api/v1/admin/auth/totp/enroll';

/**
 * Two-factor enrolment for a signed-in partial session: shows a QR code and the manual key once,
 * confirms a 6-digit code, then shows the recovery codes once. The QR is rendered in the browser
 * from the otpauth URI; the URI is kept in component state only, never logged or persisted.
 */
export function TotpEnrollment({ onDone }: { onDone: () => void }) {
  const t = useTranslations('admin.staffAuth');
  const tf = useTranslations('forms');
  const errors = useFormErrors(tf);
  const started = useRef(false);
  const [enrolment, setEnrolment] = useState<{ secret: string; otpauthUri: string } | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [recovery, setRecovery] = useState<string[] | null>(null);
  const [saved, setSaved] = useState(false);
  const [copied, setCopied] = useState(false);

  // Starting enrolment is a state change on the server, so it runs once per mount.
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void (async () => {
      const result = await api<{ secret: string; otpauthUri: string }>('POST', ENROLL_PATH, {});
      if (result.ok) setEnrolment(result.data);
      else setUnavailable(true);
    })();
  }, []);

  const text = (field: string) => (errors.fields[field] ? tf(errors.fields[field]) : undefined);

  async function submit() {
    errors.clear();
    const checked = validateWith(staffTotpBody, { code });
    if (!checked.ok) return errors.fail(checked.errors);
    setBusy(true);
    const result = await api<{ recoveryCodes: string[] }>('POST', ENROLL_PATH, checked.data);
    setBusy(false);
    if (result.ok) return setRecovery(result.data.recoveryCodes);
    errors.failWith(result.failure, {
      fieldKey: fieldMessageKey,
      unauthenticated: t('enrollFailed'),
    });
  }

  async function copyCodes() {
    if (!recovery) return;
    try {
      await navigator.clipboard.writeText(recoveryCodesText(recovery));
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  function downloadCodes() {
    if (!recovery) return;
    const url = URL.createObjectURL(
      new Blob([recoveryCodesText(recovery)], { type: 'text/plain' }),
    );
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = 'bərpa-kodları.txt';
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    // Revoke after the browser has started the download.
    setTimeout(() => URL.revokeObjectURL(url), 0);
  }

  if (recovery) {
    return (
      <section aria-labelledby="recovery-heading">
        <h2 id="recovery-heading" className={styles.heading}>
          {t('recoveryHeading')}
        </h2>
        <p>{t('recoveryIntro')}</p>
        <ol className={styles.codes}>
          {recovery.map((item) => (
            <li key={item}>
              <code>{item}</code>
            </li>
          ))}
        </ol>
        <div className={styles.actions}>
          <button type="button" onClick={copyCodes}>
            {copied ? t('copied') : t('copyCodes')}
          </button>
          <button type="button" onClick={downloadCodes}>
            {t('downloadCodes')}
          </button>
        </div>
        <CheckboxField id="saved" checked={saved} onChange={setSaved}>
          {t('savedCodes')}
        </CheckboxField>
        <button type="button" className={styles.primary} disabled={!saved} onClick={onDone}>
          {t('toPanel')}
        </button>
      </section>
    );
  }

  return (
    <section aria-labelledby="enroll-heading">
      <h2 id="enroll-heading" className={styles.heading}>
        {t('enrollHeading')}
      </h2>
      {unavailable && <p role="alert">{t('enrollUnavailable')}</p>}
      {enrolment !== null && (
        <>
          <p>{t('enrollIntro')}</p>
          <QrCode value={enrolment.otpauthUri} label={t('enrollQrLabel')} />
          <p className={styles.keyLabel}>{t('secretLabel')}</p>
          <p className={styles.secret}>{groupSecret(enrolment.secret)}</p>
          <Form
            summaryTitle={tf('summaryTitle')}
            items={Object.keys(errors.fields).flatMap((id) => {
              const message = text(id);
              return message === undefined ? [] : [{ id, message }];
            })}
            formMessage={errors.form}
            attempt={errors.attempt}
            busy={busy}
            submitLabel={t('enrollSubmit')}
            busyLabel={tf('busy')}
            onSubmit={submit}
          >
            <TextField
              id="code"
              label={t('enrollCode')}
              type="text"
              autoComplete="one-time-code"
              value={code}
              onChange={setCode}
              error={text('code')}
            />
          </Form>
        </>
      )}
    </section>
  );
}
