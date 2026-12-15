'use client';
import { useTranslations } from 'next-intl';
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
  dismissOnBackdrop = false,
  onCancelRequest,
  children,
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  variant?: 'modal' | 'drawer';
  /** Info-only panels may close on an outside click; dialogs with input or confirmations must not. */
  dismissOnBackdrop?: boolean;
  /**
   * Dialogs with unsaved input: Escape and the drawer's close button call this instead of closing,
   * so the owner can ask before data is dropped. The owner then closes through `open`.
   */
  onCancelRequest?: () => void;
  children: ReactNode;
}) {
  const c = useTranslations('admin.common');
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const pressedOutside = useRef(false);

  const isOutside = (dialog: HTMLDialogElement, x: number, y: number) => {
    const r = dialog.getBoundingClientRect();
    return x < r.left || x > r.right || y < r.top || y > r.bottom;
  };

  useEffect(() => {
    const dialog = ref.current;
    if (dialog === null) return;
    if (open && !dialog.open) {
      dialog.showModal();
      // Dialogs that need a safe default (confirmations) mark it; showModal would pick the first control.
      dialog.querySelector<HTMLElement>('[data-autofocus]')?.focus();
    }
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      className={variant === 'drawer' ? styles.drawer : styles.dialog}
      onClose={(e) => {
        // `close` bubbles through React from a nested dialog (e.g. the unsaved-changes prompt).
        if (e.target === e.currentTarget) onClose();
      }}
      onCancel={(e) => {
        if (onCancelRequest === undefined || e.target !== e.currentTarget) return;
        e.preventDefault();
        onCancelRequest();
      }}
      onPointerDown={(e) => {
        pressedOutside.current =
          e.target === e.currentTarget && isOutside(e.currentTarget, e.clientX, e.clientY);
      }}
      onClick={(e) => {
        // Close only when the press AND the release both landed on the backdrop (text selection that
        // ends outside the panel must not close it).
        const startedOutside = pressedOutside.current;
        pressedOutside.current = false;
        if (
          dismissOnBackdrop &&
          startedOutside &&
          e.target === e.currentTarget &&
          isOutside(e.currentTarget, e.clientX, e.clientY)
        ) {
          e.currentTarget.close();
        }
      }}
    >
      <div className={styles.dialogHeader}>
        <h2 id={titleId} className={styles.dialogTitle}>
          {title}
        </h2>
        {/* Drawers are full width on phones and have no action row, so they carry their own close. */}
        {variant === 'drawer' && (
          <button
            type="button"
            className={styles.button}
            onClick={() => (onCancelRequest ? onCancelRequest() : ref.current?.close())}
          >
            {c('close')}
          </button>
        )}
      </div>
      {open ? children : null}
    </dialog>
  );
}
