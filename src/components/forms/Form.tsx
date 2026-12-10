'use client';
import { useSyncExternalStore, type FormEvent, type ReactNode } from 'react';
import { ErrorSummary, type SummaryItem } from './ErrorSummary';
import styles from './Form.module.css';

const noop = () => () => undefined;

/** Form frame: error summary on top, children, one submit button. `noValidate`: errors come from our own checks. */
export function Form({
  summaryTitle,
  items,
  formMessage,
  attempt,
  busy,
  submitLabel,
  busyLabel,
  onSubmit,
  children,
}: {
  summaryTitle: string;
  items: SummaryItem[];
  formMessage: string | null;
  attempt: number;
  busy: boolean;
  submitLabel: string;
  busyLabel: string;
  onSubmit: () => void;
  children: ReactNode;
}) {
  // False on the server and during hydration: the submit stays disabled so no native submit can run.
  const hydrated = useSyncExternalStore(
    noop,
    () => true,
    () => false,
  );
  return (
    <form
      method="post"
      className={styles.form}
      noValidate
      aria-busy={busy}
      onSubmit={(event: FormEvent) => {
        event.preventDefault();
        if (!busy) onSubmit();
      }}
    >
      <ErrorSummary
        title={summaryTitle}
        items={items}
        formMessage={formMessage}
        attempt={attempt}
      />
      {children}
      <button type="submit" className={styles.submit} disabled={busy || !hydrated}>
        {busy ? busyLabel : submitLabel}
      </button>
    </form>
  );
}
