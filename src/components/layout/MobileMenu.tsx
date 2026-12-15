'use client';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import styles from './SiteHeader.module.css';

/** Disclosure for the small-screen menu: a button with aria-expanded controlling a nav region. */
export function MobileMenu({
  openLabel,
  closeLabel,
  navLabel,
  children,
}: {
  openLabel: string;
  closeLabel: string;
  navLabel: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const btn = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setOpen(false);
      btn.current?.focus();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);
  return (
    <>
      <button
        ref={btn}
        type="button"
        className={`${styles.iconBtn} ${styles.menuBtn}`}
        aria-expanded={open}
        aria-controls={id}
        aria-label={open ? closeLabel : openLabel}
        onClick={() => setOpen((v) => !v)}
      >
        <svg className={styles.icon} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
          <path d={open ? 'M5 5l14 14M19 5L5 19' : 'M3 7h18M3 12h18M3 17h18'} />
        </svg>
      </button>
      <nav className={styles.mnav} id={id} aria-label={navLabel} hidden={!open}>
        <div className={styles.mnavInner}>{children}</div>
      </nav>
    </>
  );
}
