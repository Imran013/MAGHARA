'use client';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import type { RoleDto } from '@/contracts/staff-admin';
import { adminFetch, failureKind, type AdminFailure, type AdminResult } from './admin-api';
import { useStepUp } from './StepUp';
import { buildSearch } from './admin-query';
import { AdminDialog } from './AdminDialog';
import { ErrorState, FailureText, LoadingRows } from './admin-states';
import { PermissionMatrix } from './PermissionMatrix';
import { setPermissions } from './permission-matrix';
import { useAdminQuery } from './use-admin-query';
import styles from './Admin.module.css';

interface CatalogEntry {
  code: string;
  description: string;
}

/** Role list (left) and editor (right). Selection lives in the URL as `?role=<id>` or `?role=new`. */
export function RolesWorkspace({ canManage }: { canManage: boolean }) {
  const t = useTranslations('admin.roles');
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const selectedId = params.get('role');

  const roles = useAdminQuery<{ items: RoleDto[] }>('/api/v1/admin/roles');
  const catalog = useAdminQuery<{ items: CatalogEntry[] }>('/api/v1/admin/permissions');

  const items = roles.result?.ok ? roles.result.data.items : null;
  const selected = items?.find((role) => role.id === selectedId) ?? null;
  const creating = selectedId === 'new' && canManage;
  const codes = catalog.result?.ok ? catalog.result.data.items.map((entry) => entry.code) : null;

  return (
    <section className={styles.page} aria-labelledby="roles-title">
      <div className={styles.header}>
        <h1 id="roles-title" className={styles.title}>
          {t('title')}
        </h1>
        {canManage && (
          <Link
            href={`${pathname}${buildSearch(new URLSearchParams(params.toString()), { role: 'new' })}`}
            className={`${styles.button} ${styles.primary}`}
          >
            {t('newRole')}
          </Link>
        )}
      </div>

      {roles.result === null && <LoadingRows rows={4} />}
      {roles.result && !roles.result.ok && (
        <ErrorState failure={roles.result} onRetry={roles.reload} />
      )}
      {catalog.result && !catalog.result.ok && (
        <ErrorState failure={catalog.result} onRetry={catalog.reload} />
      )}

      {items && codes && (
        <div className={styles.layout}>
          <nav aria-label={t('listLabel')}>
            <ul className={styles.roleList}>
              {items.map((role) => (
                <li key={role.id}>
                  <Link
                    href={`${pathname}${buildSearch(new URLSearchParams(params.toString()), { role: role.id })}`}
                    aria-current={role.id === selectedId ? 'page' : undefined}
                    className={styles.rowButton}
                  >
                    <span className={styles.rowName}>{role.name}</span>
                    <span
                      className={styles.badge}
                      title={t('colUsers')}
                    >{`${t('colUsers')}: ${role.userCount}`}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </nav>

          <div>
            {creating && (
              <RoleEditor
                key="new"
                role={null}
                codes={codes}
                canManage={canManage}
                onSaved={(id) => {
                  router.push(`${pathname}${buildSearch(new URLSearchParams(), { role: id })}`);
                  roles.reload();
                }}
                onChanged={roles.reload}
              />
            )}
            {!creating && selected && (
              <RoleEditor
                key={selected.id}
                role={selected}
                codes={codes}
                canManage={canManage}
                onSaved={roles.reload}
                onChanged={roles.reload}
              />
            )}
            {!creating && !selected && <p className={styles.notice}>{t('selectHint')}</p>}
          </div>
        </div>
      )}
    </section>
  );
}

/** Editor for one role (or a new one). Owner is read-only; system roles keep their name. */
function RoleEditor({
  role,
  codes,
  canManage,
  onSaved,
  onChanged,
}: {
  role: RoleDto | null;
  codes: readonly string[];
  canManage: boolean;
  onSaved: (id: string) => void;
  onChanged: () => void;
}) {
  const t = useTranslations('admin.roles');
  const c = useTranslations('admin.common');
  const catalogSet = new Set(codes);
  const isOwner = role?.isOwner === true;
  const editable = canManage && !isOwner;

  const [name, setName] = useState(role?.name ?? '');
  const [description, setDescription] = useState(role?.description ?? '');
  const [selected, setSelected] = useState<Set<string>>(() => new Set(role?.permissions ?? []));
  const [added, setAdded] = useState<string[]>([]);
  const [nameError, setNameError] = useState<string | null>(null);
  const [failure, setFailure] = useState<AdminFailure | null>(null);
  const [formNote, setFormNote] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState<string | null>(null);

  const original = new Set(role?.permissions ?? []);
  const permissionsChanged =
    selected.size !== original.size || [...selected].some((code) => !original.has(code));
  const nameLocked = role?.isSystem === true;

  function changePermissions(group: readonly string[], on: boolean) {
    const change = setPermissions(selected, catalogSet, group, on);
    setSelected(change.selected);
    setAdded(change.added);
    setSaved(null);
  }

  function prepare(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFailure(null);
    setFormNote(null);
    setSaved(null);
    const trimmed = name.trim();
    if (!nameLocked && (trimmed.length === 0 || trimmed.length > 60)) {
      setNameError(t('nameRequired'));
      return;
    }
    setNameError(null);
    const nameChanged = !nameLocked && trimmed !== (role?.name ?? '');
    const descriptionChanged = description.trim() !== (role?.description ?? '');
    if (role !== null && !nameChanged && !descriptionChanged && !permissionsChanged) {
      setFormNote(t('unchanged'));
      return;
    }
    setConfirmOpen(true);
  }

  const stepUp = useStepUp();

  async function save() {
    setBusy(true);
    setFailure(null);
    const trimmed = name.trim();
    const trimmedDescription = description.trim();
    const permissions = [...selected].sort();
    let result: AdminResult<RoleDto>;
    if (role === null) {
      result = await stepUp(() =>
        adminFetch<RoleDto>('POST', '/api/v1/admin/roles', {
          body: {
            name: trimmed,
            permissions,
            ...(trimmedDescription === '' ? {} : { description: trimmedDescription }),
          },
        }),
      );
    } else {
      const body: Record<string, unknown> = {};
      if (!nameLocked && trimmed !== role.name) body.name = trimmed;
      if (trimmedDescription !== (role.description ?? '')) {
        body.description = trimmedDescription === '' ? null : trimmedDescription;
      }
      if (permissionsChanged) body.permissions = permissions;
      const target = `/api/v1/admin/roles/${role.id}`;
      result = await stepUp(() =>
        adminFetch<RoleDto>('PATCH', target, { body, ifMatch: role.version }),
      );
    }
    setBusy(false);
    setConfirmOpen(false);
    if (result.ok) {
      if (role === null) {
        setAdded([]);
        onSaved(result.data.id);
      } else {
        setSaved(t('saved'));
        setAdded([]);
        onSaved(role.id);
      }
      return;
    }
    if (failureKind(result) === 'restricted' && result.slug === 'conflict') {
      setFormNote(t('nameTaken'));
      return;
    }
    if (failureKind(result) === 'version') onChanged();
    setFailure(result);
  }

  return (
    <form className={styles.page} onSubmit={prepare} noValidate aria-labelledby="role-editor-title">
      <h2 id="role-editor-title" className={styles.editorTitle}>
        {role === null ? t('newTitle') : t('editorTitle')}
      </h2>
      {isOwner && <p className={styles.notice}>{t('ownerReadOnly')}</p>}
      {!isOwner && !canManage && <p className={styles.notice}>{t('readOnlyNote')}</p>}

      <div className={`${styles.toolbar} ${styles.toolbarStart}`}>
        <label className={styles.field}>
          <span className={styles.label}>{t('name')}</span>
          <input
            className={styles.input}
            value={name}
            disabled={!editable || nameLocked}
            maxLength={120}
            onChange={(e) => setName(e.target.value)}
            aria-invalid={nameError ? true : undefined}
            aria-describedby={nameError ? 'role-name-error' : undefined}
          />
          {nameLocked && <span className={styles.hint}>{t('nameLocked')}</span>}
          {nameError && (
            <span id="role-name-error" className={styles.error}>
              {nameError}
            </span>
          )}
        </label>
        <label className={styles.field}>
          <span className={styles.label}>{t('description')}</span>
          <textarea
            className={styles.textarea}
            value={description}
            disabled={!editable}
            maxLength={300}
            onChange={(e) => setDescription(e.target.value)}
          />
        </label>
      </div>

      <h3 className={styles.sectionTitle}>{t('permissions')}</h3>
      <PermissionMatrix
        catalog={codes}
        selected={selected}
        disabled={!editable}
        onChange={changePermissions}
      />
      {added.length > 0 && (
        <p role="status" className={styles.hint}>
          {t('autoAdded', { list: added.join(', ') })}
        </p>
      )}

      {formNote && (
        <p role="status" className={styles.notice}>
          {formNote}
        </p>
      )}
      {saved && (
        <p role="status" className={styles.notice}>
          {saved}
        </p>
      )}
      {failure && (
        <p role="alert" className={styles.error}>
          {failureKind(failure) === 'forbidden' ? (
            t('forbiddenPermission')
          ) : (
            <FailureText failure={failure} />
          )}
        </p>
      )}

      {editable && (
        <div className={styles.dialogActions}>
          <button type="submit" className={`${styles.button} ${styles.primary}`} disabled={busy}>
            {c('save')}
          </button>
        </div>
      )}

      <AdminDialog open={confirmOpen} title={t('saveTitle')} onClose={() => setConfirmOpen(false)}>
        <div className={styles.dialogBody}>
          <p>{t('saveBody')}</p>
          {role !== null && permissionsChanged && <p>{t('affected', { count: role.userCount })}</p>}
          <div className={styles.dialogActions}>
            <button type="button" className={styles.button} onClick={() => setConfirmOpen(false)}>
              {c('cancel')}
            </button>
            <button
              type="button"
              className={`${styles.button} ${styles.primary}`}
              disabled={busy}
              onClick={save}
            >
              {c('save')}
            </button>
          </div>
        </div>
      </AdminDialog>
    </form>
  );
}
