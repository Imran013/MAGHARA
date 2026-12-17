import type { ReactNode } from 'react';
import styles from './ErrorView.module.css';

/**
 * Shared body of the 404 and 500 pages: a cave-arch window carrying the status code, the message and
 * the ways out. Server- and client-safe (no hooks); it never shows error details, only fixed copy.
 */
export function ErrorView({
  code,
  title,
  text,
  children,
}: {
  code: '404' | '500';
  title: string;
  text: string;
  children: ReactNode;
}) {
  return (
    <div className={styles.page} data-surface="deep">
      <div className={styles.arch} aria-hidden="true">
        <span>{code}</span>
      </div>
      <div className={styles.copy}>
        <h1>{title}</h1>
        <p>{text}</p>
        <div className={styles.actions}>{children}</div>
      </div>
    </div>
  );
}
