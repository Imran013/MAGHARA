'use client';
import { useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { StaffMe } from '@/contracts/staff-auth';
import { adminFetch } from './admin-api';
import { AdminDialog } from './AdminDialog';
import { effectiveDeadline, sessionPhase } from './session-timing';
import styles from './Admin.module.css';

const TICK_MS = 5_000;

/**
 * Keeps track of the staff session deadline reported by `/admin/auth/me`. Shows a warning dialog in the
 * last two minutes; "Stay signed in" re-reads `/me` (the server slides the idle window on that call).
 * At the deadline, or when the server reports no session, it sends the user to sign-in with `next`.
 */
/** One read of `/admin/auth/me`. `deadline` null with `signedOut` false means "keep the current value". */
async function readSession(): Promise<{ signedOut: boolean; deadline: number | null }> {
  const result = await adminFetch<StaffMe>('GET', '/api/v1/admin/auth/me');
  if (!result.ok) return { signedOut: result.status === 401, deadline: null };
  const deadline = effectiveDeadline(
    result.data.session.expiresAt,
    result.data.session.absoluteExpiresAt,
  );
  return { signedOut: deadline === null, deadline };
}

export function SessionGuard() {
  const t = useTranslations('admin.session');
  const router = useRouter();
  const [deadline, setDeadline] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [dismissedFor, setDismissedFor] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const checkedFor = useRef<number | null>(null);

  const toSignIn = useCallback(() => {
    const next = `${window.location.pathname}${window.location.search}`;
    router.replace(`/admin/giris?next=${encodeURIComponent(next)}`);
    router.refresh();
  }, [router]);

  useEffect(() => {
    let active = true;
    void readSession().then((reading) => {
      if (!active) return;
      if (reading.signedOut) toSignIn();
      else if (reading.deadline !== null) setDeadline(reading.deadline);
    });
    return () => {
      active = false;
    };
  }, [toSignIn]);

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), TICK_MS);
    return () => window.clearInterval(id);
  }, []);

  const phase = deadline === null ? 'ok' : sessionPhase(now, deadline);

  // Before warning, re-read the session once per deadline: other requests may have slid it already.
  useEffect(() => {
    if (phase !== 'warning' || deadline === null || checkedFor.current === deadline) return;
    checkedFor.current = deadline;
    void readSession().then((reading) => {
      if (reading.signedOut) toSignIn();
      else if (reading.deadline !== null) setDeadline(reading.deadline);
    });
  }, [phase, deadline, toSignIn]);

  useEffect(() => {
    if (phase === 'expired') toSignIn();
  }, [phase, toSignIn]);

  async function staySignedIn() {
    setBusy(true);
    const reading = await readSession();
    setBusy(false);
    if (reading.signedOut) {
      toSignIn();
      return;
    }
    if (reading.deadline !== null) setDeadline(reading.deadline);
    setDismissedFor(null);
  }

  async function signOut() {
    setBusy(true);
    await adminFetch('POST', '/api/v1/admin/auth/logout', { body: {} });
    setBusy(false);
    router.replace('/admin/giris');
    router.refresh();
  }

  const open = phase === 'warning' && dismissedFor !== deadline;
  const minutes = deadline === null ? 0 : Math.max(1, Math.ceil((deadline - now) / 60_000));

  return (
    <AdminDialog
      open={open}
      title={t('title')}
      // Only a user dismissal (Escape) counts; closing because the session was extended must not.
      onClose={() => {
        if (open) setDismissedFor(deadline);
      }}
    >
      <div className={styles.dialogBody}>
        <p>{t('body', { minutes })}</p>
        <div className={styles.dialogActions}>
          <button type="button" className={styles.button} disabled={busy} onClick={signOut}>
            {t('signOut')}
          </button>
          <button
            type="button"
            className={`${styles.button} ${styles.primary}`}
            disabled={busy}
            onClick={staySignedIn}
          >
            {t('stay')}
          </button>
        </div>
      </div>
    </AdminDialog>
  );
}
