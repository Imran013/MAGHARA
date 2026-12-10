'use client';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import {
  staffLoginBody,
  staffRecoveryBody,
  staffTotpBody,
  type StaffLoginResult,
} from '@/contracts/staff-auth';
import { api } from '@/components/forms/api';
import { Form } from '@/components/forms/Form';
import { fieldMessageKey } from '@/components/forms/messages';
import { TextField } from '@/components/forms/TextField';
import { useFormErrors } from '@/components/forms/useFormErrors';
import { validateWith } from '@/components/forms/validate';
import { safeNextPath } from './session-timing';
import styles from './SignIn.module.css';
import { TotpEnrollment } from './TotpEnrollment';

type Step = 'password' | 'totp' | 'recovery' | 'enroll';

/**
 * Staff sign-in: password, then the second factor (TOTP or recovery code). Every failure from the
 * API is generic (no account enumeration); the server answer decides the step, never the client.
 */
export function SignInForm({ next }: { next?: string | undefined }) {
  const router = useRouter();
  const t = useTranslations('admin.signIn');
  const tf = useTranslations('forms');
  const [step, setStep] = useState<Step>('password');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [recoveryCode, setRecoveryCode] = useState('');
  const [busy, setBusy] = useState(false);
  const errors = useFormErrors(tf);

  const text = (field: string) => (errors.fields[field] ? tf(errors.fields[field]) : undefined);

  async function submit() {
    errors.clear();
    if (step === 'password') {
      const checked = validateWith(staffLoginBody, { email, password });
      if (!checked.ok) return errors.fail(checked.errors);
      await send('/api/v1/admin/auth/login', checked.data, (data) =>
        setStep((data as StaffLoginResult | null)?.method === 'enroll' ? 'enroll' : 'totp'),
      );
      return;
    }
    if (step === 'totp') {
      const checked = validateWith(staffTotpBody, { code });
      if (!checked.ok) return errors.fail(checked.errors);
      await send('/api/v1/admin/auth/totp', checked.data, finish);
      return;
    }
    const checked = validateWith(staffRecoveryBody, { recoveryCode });
    if (!checked.ok) return errors.fail(checked.errors);
    await send('/api/v1/admin/auth/recovery', checked.data, finish);
  }

  async function send(path: string, body: unknown, onOk: (data: unknown) => void) {
    setBusy(true);
    const result = await api('POST', path, body);
    setBusy(false);
    if (result.ok) return onOk(result.data);
    if (result.failure.kind === 'rate') {
      const minutes = result.failure.minutes;
      return errors.fail(
        {},
        minutes === undefined ? t('rateLimited') : t('rateLimitedMinutes', { minutes }),
      );
    }
    // 401 means one generic answer for every credential problem (unknown address included).
    errors.failWith(result.failure, {
      fieldKey: fieldMessageKey,
      unauthenticated: t('failed'),
    });
  }

  function finish() {
    router.replace(safeNextPath(next));
    router.refresh();
  }

  const items = Object.keys(errors.fields).flatMap((id) => {
    const message = text(id);
    return message === undefined ? [] : [{ id, message }];
  });

  if (step === 'enroll') {
    return (
      <section className={styles.panel}>
        <TotpEnrollment onDone={finish} />
      </section>
    );
  }

  return (
    <section className={styles.panel} aria-labelledby="signin-heading">
      <h1 id="signin-heading" className={styles.heading}>
        {t('heading')}
      </h1>
      <Form
        summaryTitle={tf('summaryTitle')}
        items={items}
        formMessage={errors.form}
        attempt={errors.attempt}
        busy={busy}
        submitLabel={step === 'password' ? t('submit') : t('totpSubmit')}
        busyLabel={tf('busy')}
        onSubmit={submit}
      >
        {step === 'password' && (
          <>
            <TextField
              id="email"
              label={t('email')}
              type="email"
              inputMode="email"
              autoComplete="username"
              value={email}
              onChange={setEmail}
              error={text('email')}
            />
            <TextField
              id="password"
              label={t('password')}
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={setPassword}
              error={text('password')}
              toggleLabels={{ show: tf('showPassword'), hide: tf('hidePassword') }}
            />
          </>
        )}
        {step === 'totp' && (
          <TextField
            id="code"
            label={t('totpLabel')}
            type="text"
            autoComplete="one-time-code"
            value={code}
            onChange={setCode}
            error={text('code')}
          />
        )}
        {step === 'recovery' && (
          <TextField
            id="recoveryCode"
            label={t('recoveryLabel')}
            type="text"
            autoComplete="off"
            value={recoveryCode}
            onChange={setRecoveryCode}
            error={text('recoveryCode')}
          />
        )}
      </Form>
      {step !== 'password' && (
        <button
          type="button"
          className={styles.switch}
          onClick={() => setStep(step === 'totp' ? 'recovery' : 'totp')}
        >
          {step === 'totp' ? t('useRecovery') : t('useTotp')}
        </button>
      )}
    </section>
  );
}
