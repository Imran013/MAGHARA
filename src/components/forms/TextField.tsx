'use client';
import { useId, useState, type HTMLInputAutoCompleteAttribute } from 'react';
import styles from './Form.module.css';

export interface TextFieldProps {
  /** Stable DOM id; the error summary links to it. */
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  autoComplete: HTMLInputAutoCompleteAttribute;
  type?: 'text' | 'email' | 'tel' | 'password';
  inputMode?: 'text' | 'email' | 'tel';
  hint?: string;
  error?: string | undefined;
  /** Password fields only: labels of the show/hide toggle. */
  toggleLabels?: { show: string; hide: string };
}

/** Labelled native input (no placeholder-as-label). Paste is never blocked. */
export function TextField({
  id,
  label,
  value,
  onChange,
  autoComplete,
  type = 'text',
  inputMode,
  hint,
  error,
  toggleLabels,
}: TextFieldProps) {
  const uid = useId();
  const hintId = `${uid}-hint`;
  const errorId = `${uid}-error`;
  const [shown, setShown] = useState(false);
  const describedBy = [hint ? hintId : null, error ? errorId : null].filter(Boolean).join(' ');
  return (
    <div className={styles.field}>
      <label className={styles.label} htmlFor={id}>
        {label}
      </label>
      {hint ? (
        <p className={styles.hint} id={hintId}>
          {hint}
        </p>
      ) : null}
      <div className={styles.control}>
        <input
          className={styles.input}
          id={id}
          name={id}
          type={type === 'password' && shown ? 'text' : type}
          inputMode={inputMode}
          autoComplete={autoComplete}
          autoCapitalize="none"
          spellCheck={false}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy || undefined}
        />
        {type === 'password' && toggleLabels ? (
          <button
            type="button"
            className={styles.toggle}
            aria-pressed={shown}
            aria-controls={id}
            onClick={() => setShown((s) => !s)}
          >
            {shown ? toggleLabels.hide : toggleLabels.show}
          </button>
        ) : null}
      </div>
      {error ? (
        <p className={styles.error} id={errorId}>
          {error}
        </p>
      ) : null}
    </div>
  );
}
