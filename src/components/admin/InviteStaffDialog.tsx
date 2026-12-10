'use client';
import { useTranslations } from 'next-intl';
import { useState, type FormEvent, type ReactNode } from 'react';
import type { StaffUserDto } from '@/contracts/staff-admin';
import { adminFetch, failureKind, type AdminFailure } from './admin-api';
import { AdminDialog } from './AdminDialog';
import { useStepUp } from './StepUp';
import { FailureText } from './admin-states';
import styles from './Admin.module.css';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export interface InviteRole {
  id: string;
  name: string;
}

/** "Dəvət et" dialog: e-mail, full name and role. The Idempotency-Key is fixed per dialog mount. */
export function InviteStaffDialog({
  open,
  roles,
  onClose,
  onInvited,
}: {
  open: boolean;
  roles: readonly InviteRole[];
  onClose: () => void;
  onInvited: (deliveryFailed: boolean) => void;
}) {
  const t = useTranslations('admin.users');
  return (
    <AdminDialog open={open} title={t('inviteTitle')} onClose={onClose}>
      <InviteForm roles={roles} onClose={onClose} onInvited={onInvited} />
    </AdminDialog>
  );
}

function InviteForm({
  roles,
  onClose,
  onInvited,
}: {
  roles: readonly InviteRole[];
  onClose: () => void;
  onInvited: (deliveryFailed: boolean) => void;
}) {
  const t = useTranslations('admin.users');
  const c = useTranslations('admin.common');
  const [idempotencyKey] = useState(() => crypto.randomUUID());
  const [email, setEmail] = useState('');
  const [fullName, setFullName] = useState('');
  const [roleId, setRoleId] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [failure, setFailure] = useState<AdminFailure | null>(null);
  const [busy, setBusy] = useState(false);

  function localErrors(): Record<string, string> {
    const found: Record<string, string> = {};
    if (!EMAIL.test(email.trim()) || email.trim().length > 254) found.email = t('emailInvalid');
    const name = fullName.trim();
    if (name.length === 0) found.fullName = t('required');
    else if (name.length > 120) found.fullName = t('nameLong');
    if (roleId === '') found.roleId = t('required');
    return found;
  }

  const stepUp = useStepUp();

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const found = localErrors();
    setErrors(found);
    setFailure(null);
    if (Object.keys(found).length > 0) return;
    setBusy(true);
    const result = await stepUp(() =>
      adminFetch<{ user: StaffUserDto; delivery: string }>(
        'POST',
        '/api/v1/admin/staff/invitations',
        {
          body: { email: email.trim(), fullName: fullName.trim(), roleId },
          idempotencyKey,
        },
      ),
    );
    setBusy(false);
    if (result.ok) {
      onInvited(result.data.delivery === 'failed');
      onClose();
      return;
    }
    if (failureKind(result) === 'restricted' && result.slug === 'conflict') {
      setErrors({ email: t('emailExists') });
      return;
    }
    if (failureKind(result) === 'validation') {
      const mapped: Record<string, string> = {};
      for (const [field, code] of Object.entries(result.fields)) {
        if (field === 'email') mapped.email = t('emailInvalid');
        else if (field === 'fullName')
          mapped.fullName = code.includes('long') ? t('nameLong') : t('required');
        else if (field === 'roleId') mapped.roleId = t('required');
      }
      if (Object.keys(mapped).length > 0) {
        setErrors(mapped);
        return;
      }
    }
    setFailure(result);
  }

  return (
    <form className={styles.dialogBody} onSubmit={submit} noValidate>
      <Field id="invite-email" label={t('inviteEmail')} error={errors.email}>
        <input
          id="invite-email"
          className={styles.input}
          type="email"
          autoComplete="off"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          aria-invalid={errors.email ? true : undefined}
        />
      </Field>
      <Field id="invite-name" label={t('inviteFullName')} error={errors.fullName}>
        <input
          id="invite-name"
          className={styles.input}
          type="text"
          autoComplete="off"
          value={fullName}
          onChange={(e) => setFullName(e.target.value)}
          aria-invalid={errors.fullName ? true : undefined}
        />
      </Field>
      <Field id="invite-role" label={t('inviteRole')} error={errors.roleId}>
        <select
          id="invite-role"
          className={styles.select}
          value={roleId}
          onChange={(e) => setRoleId(e.target.value)}
          aria-invalid={errors.roleId ? true : undefined}
        >
          <option value="">{t('inviteRolePlaceholder')}</option>
          {roles.map((role) => (
            <option key={role.id} value={role.id}>
              {role.name}
            </option>
          ))}
        </select>
      </Field>
      {failure && (
        <p role="alert" className={styles.error}>
          <FailureText failure={failure} />
        </p>
      )}
      <div className={styles.dialogActions}>
        <button type="button" className={styles.button} onClick={onClose}>
          {c('cancel')}
        </button>
        <button type="submit" className={`${styles.button} ${styles.primary}`} disabled={busy}>
          {t('inviteSubmit')}
        </button>
      </div>
    </form>
  );
}

function Field({
  id,
  label,
  error,
  children,
}: {
  id: string;
  label: string;
  error: string | undefined;
  children: ReactNode;
}) {
  return (
    <div className={styles.field}>
      <label className={styles.label} htmlFor={id}>
        {label}
      </label>
      {children}
      {error ? (
        <p className={styles.error} id={`${id}-error`}>
          {error}
        </p>
      ) : null}
    </div>
  );
}
