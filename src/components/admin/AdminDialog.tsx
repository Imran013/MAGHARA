'use client';
import { useEffect, useId, useRef, type ReactNode } from 'react';
import styles from './Admin.module.css';

/**
 * Native modal dialog. `showModal()` traps focus, closes on Escape and returns focus to the opener;
 * `onClose` keeps React state in sync when the browser closes the dialog. Children mount only while
 * open, so form state starts fresh each time.
 */
export function AdminDialog({
  open,
  title,
  onClose,
  variant = 'modal',
  children,
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  variant?: 'modal' | 'drawer';
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (dialog === null) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      className={variant === 'drawer' ? styles.drawer : styles.dialog}
      onClose={onClose}
    >
      <h2 id={titleId} className={styles.dialogTitle}>
        {title}
      </h2>
      {open ? children : null}
    </dialog>
  );
}
