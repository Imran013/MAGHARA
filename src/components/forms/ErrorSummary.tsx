'use client';
import { useEffect, useId, useRef } from 'react';
import styles from './Form.module.css';

export interface SummaryItem {
  id: string;
  message: string;
}

/**
 * Error summary. Each time `attempt` changes (a failed submit) focus moves to the first invalid
 * field, or to the summary itself when the problem is form-level (WCAG 3.3.1, 2.4.3).
 */
export function ErrorSummary({
  title,
  items,
  formMessage,
  attempt,
}: {
  title: string;
  items: SummaryItem[];
  formMessage: string | null;
  attempt: number;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const firstId = items[0]?.id;
  useEffect(() => {
    if (attempt === 0) return;
    const field = firstId ? document.getElementById(firstId) : null;
    (field ?? ref.current)?.focus();
  }, [attempt, firstId]);
  if (items.length === 0 && !formMessage) return null;
  return (
    <div
      ref={ref}
      className={styles.summary}
      tabIndex={-1}
      role="alert"
      aria-labelledby={titleId}
    >
      <h2 id={titleId}>{title}</h2>
      {formMessage ? <p>{formMessage}</p> : null}
      {items.length > 0 ? (
        <ul>
          {items.map((item) => (
            <li key={item.id}>
              <a
                href={`#${item.id}`}
                onClick={(event) => {
                  event.preventDefault();
                  document.getElementById(item.id)?.focus();
                }}
              >
                {item.message}
              </a>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
