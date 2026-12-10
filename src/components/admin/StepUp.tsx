'use client';
import { useTranslations } from 'next-intl';
import {
  createContext,
  useCallback,
  useContext,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from 'react';
import { totpCodeSchema } from '@/contracts/staff-auth';
import { adminFetch, failureKind, type AdminFailure, type AdminResult } from './admin-api';
import { AdminDialog } from './AdminDialog';
import { FailureText } from './admin-states';
import styles from './Admin.module.css';

type Run = <T>(call: () => Promise<AdminResult<T>>) => Promise<AdminResult<T>>;

const TWO_FACTOR_SLUG = 'two-factor-required';
const StepUpContext = createContext<Run | null>(null);

/**
 * Wraps an admin mutation. When it fails with 401 `two-factor-required`, asks for a TOTP code, refreshes
 * the step-up window through the existing endpoint, and retries the same call once. Any other result,
 * or a cancelled dialog, is returned unchanged.
 */
export function StepUpProvider({ children }: { children: ReactNode }) {
  const [request, setRequest] = useState<{ resolve: (verified: boolean) => void } | null>(null);
  const pending = useRef(false);

  const run = useCallback<Run>(async (call) => {
    const first = await call();
    if (first.ok || first.slug !== TWO_FACTOR_SLUG || pending.current) return first;
    pending.current = true;
    const verified = await new Promise<boolean>((resolve) => setRequest({ resolve }));
    pending.current = false;
    if (!verified) return first;
    return call();
  }, []);

  function finish(verified: boolean) {
    request?.resolve(verified);
    setRequest(null);
  }

  return (
    <StepUpContext.Provider value={run}>
      {children}
      <StepUpDialog open={request !== null} onDone={finish} />
    </StepUpContext.Provider>
  );
}

/** Returns the step-up wrapper; outside a provider the call runs unchanged. */
export function useStepUp(): Run {
  const run = useContext(StepUpContext);
  return run ?? (async (call) => call());
}

function StepUpDialog({ open, onDone }: { open: boolean; onDone: (verified: boolean) => void }) {
  const t = useTranslations('admin.stepUp');
  return (
    <AdminDialog open={open} title={t('title')} onClose={() => onDone(false)}>
      <StepUpForm onDone={onDone} />
    </AdminDialog>
  );
}

function StepUpForm({ onDone }: { onDone: (verified: boolean) => void }) {
  const t = useTranslations('admin.stepUp');
  const c = useTranslations('admin.common');
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [failure, setFailure] = useState<AdminFailure | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const parsed = totpCodeSchema.safeParse(code);
    if (!parsed.success) {
      setFailure(null);
      setError(t('invalidCode'));
      return;
    }
    setError(null);
    setFailure(null);
    setBusy(true);
    const result = await adminFetch('POST', '/api/v1/admin/auth/step-up', {
      body: { totpCode: parsed.data },
    });
    setBusy(false);
    if (result.ok) {
      onDone(true);
      return;
    }
    if (result.status === 401 || result.status === 422 || failureKind(result) === 'validation') {
      setError(t('rejected'));
      return;
    }
    setFailure(result);
  }

  return (
    <form className={styles.dialogBody} onSubmit={submit} noValidate>
      <p>{t('body')}</p>
      <div className={styles.field}>
        <label className={styles.label} htmlFor="step-up-code">
          {t('codeLabel')}
        </label>
        <input
          id="step-up-code"
          className={styles.input}
          type="text"
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={12}
          value={code}
          aria-invalid={error !== null || undefined}
          aria-describedby={error !== null ? 'step-up-error' : undefined}
          onChange={(e) => setCode(e.target.value)}
        />
      </div>
      {error !== null && (
        <p id="step-up-error" role="alert" className={styles.error}>
          {error}
        </p>
      )}
      {failure !== null && (
        <p role="alert" className={styles.error}>
          <FailureText failure={failure} />
        </p>
      )}
      <div className={styles.dialogActions}>
        <button type="button" className={styles.button} onClick={() => onDone(false)}>
          {c('cancel')}
        </button>
        <button type="submit" className={`${styles.button} ${styles.primary}`} disabled={busy}>
          {t('submit')}
        </button>
      </div>
    </form>
  );
}
