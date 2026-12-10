'use client';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useId, useState } from 'react';
import { api } from '@/components/forms/api';
import styles from './UserMenu.module.css';

/** Account disclosure in the top bar. Sign-out calls the logout endpoint, then returns to sign-in. */
export function UserMenu({ fullName, roleName }: { fullName: string; roleName: string }) {
  const t = useTranslations('admin.shell');
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const id = useId();

  async function logout() {
    setBusy(true);
    await api('POST', '/api/v1/admin/auth/logout');
    router.replace('/admin/giris');
    router.refresh();
  }

  return (
    <div className={styles.root}>
      <button
        type="button"
        className={styles.trigger}
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((v) => !v)}
      >
        <span>{fullName}</span>
        <span className={styles.role}>{roleName}</span>
      </button>
      {open && (
        <div id={id} className={styles.panel}>
          <p className={styles.label}>{t('account')}</p>
          <button type="button" className={styles.item} onClick={logout} disabled={busy}>
            {busy ? t('loggingOut') : t('logout')}
          </button>
        </div>
      )}
    </div>
  );
}
