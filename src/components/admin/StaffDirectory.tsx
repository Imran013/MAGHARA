'use client';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import {
  STAFF_STATUSES,
  type Page,
  type RoleDto,
  type StaffUserDto,
} from '@/contracts/staff-admin';
import { adminFetch, failureKind, type AdminFailure } from './admin-api';
import {
  buildSearch,
  cleanSearch,
  parseTrail,
  stepBack,
  trailForNext,
  isUuid,
} from './admin-query';
import { AdminDialog } from './AdminDialog';
import { ErrorState, FailureText, LoadingRows } from './admin-states';
import { InviteStaffDialog } from './InviteStaffDialog';
import { useStepUp } from './StepUp';
import { useAdminQuery } from './use-admin-query';
import styles from './Admin.module.css';

type ActionKey =
  | 'deactivate'
  | 'enable'
  | 'unlock'
  | 'reset2fa'
  | 'revokeSessions'
  | 'resendInvite'
  | 'revokeInvite';

/** Account-state actions: endpoint suffix under /api/v1/admin/staff/{id}. All are POST with `{}`. */
const ACTION_PATH: Record<ActionKey, string> = {
  deactivate: 'disable',
  enable: 'enable',
  unlock: 'unlock',
  reset2fa: 'reset-2fa',
  revokeSessions: 'sessions/revoke',
  resendInvite: 'invitation/resend',
  revokeInvite: 'invitation/revoke',
};

/** Which actions a row offers. Only staff.manage holders see any. */
function actionsFor(user: StaffUserDto, canManage: boolean): ActionKey[] {
  if (!canManage) return [];
  if (user.status === 'invited') return ['resendInvite', 'revokeInvite'];
  if (user.status === 'disabled') return ['enable', 'unlock'];
  const actions: ActionKey[] = ['deactivate', 'unlock'];
  if (user.totpEnabled) actions.push('reset2fa');
  actions.push('revokeSessions');
  return actions;
}

const STATUS_KEY = {
  invited: 'statusInvited',
  active: 'statusActive',
  disabled: 'statusDisabled',
} as const;

function isStatus(value: string): value is (typeof STAFF_STATUSES)[number] {
  return (STAFF_STATUSES as readonly string[]).includes(value);
}

export function StaffDirectory({ canManage }: { canManage: boolean }) {
  const t = useTranslations('admin.users');
  const c = useTranslations('admin.common');
  const locale = useLocale();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();

  const status = params.get('status') ?? '';
  const roleId = params.get('role') ?? '';
  const q = cleanSearch(params.get('q') ?? '');
  const cursor = params.get('cursor');
  const trail = parseTrail(params.get('trail'));

  const apiQuery = new URLSearchParams();
  if (isStatus(status)) apiQuery.set('status', status);
  if (isUuid(roleId)) apiQuery.set('roleId', roleId);
  if (q !== '') apiQuery.set('q', q);
  if (cursor) apiQuery.set('cursor', cursor);
  const listPath = `/api/v1/admin/staff?${apiQuery.toString()}`;

  const list = useAdminQuery<Page<StaffUserDto>>(listPath);
  const roles = useAdminQuery<{ items: RoleDto[] }>('/api/v1/admin/roles');

  const [pending, setPending] = useState<{ user: StaffUserDto; action: ActionKey } | null>(null);
  const [actionBusy, setActionBusy] = useState(false);
  const [actionFailure, setActionFailure] = useState<AdminFailure | null>(null);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [search, setSearch] = useState(q);
  const searchTimer = useRef<number | null>(null);
  const stepUp = useStepUp();

  useEffect(
    () => () => {
      if (searchTimer.current !== null) window.clearTimeout(searchTimer.current);
    },
    [],
  );

  function go(updates: Record<string, string | null | undefined>) {
    router.push(`${pathname}${buildSearch(new URLSearchParams(params.toString()), updates)}`, {
      scroll: false,
    });
  }

  /** Applies the search term to the URL; reads the live query so other filters are kept. */
  function applySearch(value: string) {
    if (searchTimer.current !== null) window.clearTimeout(searchTimer.current);
    searchTimer.current = null;
    const live = new URLSearchParams(window.location.search);
    router.push(
      `${pathname}${buildSearch(live, { q: cleanSearch(value), cursor: null, trail: null })}`,
      { scroll: false },
    );
  }

  function onSearchChange(value: string) {
    setSearch(value);
    if (searchTimer.current !== null) window.clearTimeout(searchTimer.current);
    searchTimer.current = window.setTimeout(() => applySearch(value), 300);
  }

  async function runAction() {
    if (pending === null) return;
    setActionBusy(true);
    setActionFailure(null);
    const target = `/api/v1/admin/staff/${pending.user.id}/${ACTION_PATH[pending.action]}`;
    const result = await stepUp(() => adminFetch('POST', target, { body: {} }));
    setActionBusy(false);
    if (result.ok) {
      setPending(null);
      setNotice(c('done'));
      list.reload();
      return;
    }
    setActionFailure(result);
  }

  const roleOptions = roles.result?.ok ? roles.result.data.items : [];
  const filtered = status !== '' || roleId !== '' || q !== '';
  const page = list.result?.ok ? list.result.data : null;

  return (
    <section className={styles.page} aria-labelledby="staff-title">
      <div className={styles.header}>
        <h1 id="staff-title" className={styles.title}>
          {t('title')}
        </h1>
        {canManage && (
          <button
            type="button"
            className={`${styles.button} ${styles.primary}`}
            onClick={() => setInviteOpen(true)}
          >
            {t('invite')}
          </button>
        )}
      </div>

      {notice && (
        <p role="status" className={styles.notice}>
          {notice}
        </p>
      )}

      <div className={styles.toolbar}>
        <form
          role="search"
          className={styles.field}
          onSubmit={(event) => {
            event.preventDefault();
            applySearch(search);
          }}
        >
          <label className={styles.label} htmlFor="staff-search">
            {t('searchLabel')}
          </label>
          <input
            id="staff-search"
            type="search"
            className={styles.input}
            value={search}
            maxLength={100}
            autoComplete="off"
            onChange={(event) => onSearchChange(event.target.value)}
          />
        </form>
        <label className={styles.field}>
          <span className={styles.label}>{t('filterStatus')}</span>
          <select
            className={styles.select}
            value={isStatus(status) ? status : ''}
            onChange={(e) => go({ status: e.target.value, cursor: null, trail: null })}
          >
            <option value="">{t('allStatuses')}</option>
            {STAFF_STATUSES.map((value) => (
              <option key={value} value={value}>
                {t(STATUS_KEY[value])}
              </option>
            ))}
          </select>
        </label>
        <label className={styles.field}>
          <span className={styles.label}>{t('filterRole')}</span>
          <select
            className={styles.select}
            value={isUuid(roleId) ? roleId : ''}
            onChange={(e) => go({ role: e.target.value, cursor: null, trail: null })}
          >
            <option value="">{t('allRoles')}</option>
            {roleOptions.map((role) => (
              <option key={role.id} value={role.id}>
                {role.name}
              </option>
            ))}
          </select>
        </label>
        {filtered && (
          <button
            type="button"
            className={styles.button}
            onClick={() => {
              setSearch('');
              go({ status: null, role: null, q: null, cursor: null, trail: null });
            }}
          >
            {t('clearFilters')}
          </button>
        )}
      </div>

      {list.result === null && <LoadingRows />}
      {list.result && !list.result.ok && <ErrorState failure={list.result} onRetry={list.reload} />}
      {page && page.items.length === 0 && (
        <p className={styles.notice}>{filtered ? t('emptyFiltered') : t('emptyFirst')}</p>
      )}
      {page && page.items.length > 0 && (
        <>
          <div className={styles.scroll} role="region" aria-label={t('tableLabel')} tabIndex={0}>
            <table className={styles.table}>
              <caption className={styles.srOnly}>{t('tableLabel')}</caption>
              <thead>
                <tr>
                  <th scope="col">{t('colName')}</th>
                  <th scope="col">{t('colEmail')}</th>
                  <th scope="col">{t('colRole')}</th>
                  <th scope="col">{t('colLastLogin')}</th>
                  <th scope="col">{t('colStatus')}</th>
                  <th scope="col">{t('colActions')}</th>
                </tr>
              </thead>
              <tbody>
                {page.items.map((user) => {
                  const actions = actionsFor(user, canManage);
                  return (
                    <tr key={user.id}>
                      <th scope="row">{user.fullName}</th>
                      <td className={`${styles.mono} ${styles.nowrap}`}>{user.email}</td>
                      <td className={styles.nowrap}>{user.role.name}</td>
                      <td className={styles.nowrap}>
                        {user.lastLoginAt
                          ? new Intl.DateTimeFormat(locale, {
                              dateStyle: 'medium',
                              timeStyle: 'short',
                            }).format(new Date(user.lastLoginAt))
                          : t('neverLoggedIn')}
                      </td>
                      <td className={styles.nowrap}>
                        <span className={styles.chip}>{t(STATUS_KEY[user.status])}</span>
                        {user.status === 'active' && (
                          <div className={styles.hint}>
                            {user.totpEnabled ? t('totpOn') : t('totpOff')}
                          </div>
                        )}
                      </td>
                      <td>
                        {actions.length > 0 && (
                          <div
                            className={styles.rowActions}
                            role="group"
                            aria-label={t('rowActions', { name: user.fullName })}
                          >
                            {actions.map((action) => (
                              <button
                                key={action}
                                type="button"
                                className={styles.rowButton}
                                onClick={() => {
                                  setActionFailure(null);
                                  setPending({ user, action });
                                }}
                              >
                                {t(`act.${action}`)}
                              </button>
                            ))}
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className={styles.pager}>
            <button
              type="button"
              className={styles.button}
              disabled={cursor === null}
              onClick={() => {
                const back = stepBack(trail);
                go({ cursor: back.cursor, trail: back.trail.join(',') || null });
              }}
            >
              {c('previous')}
            </button>
            <button
              type="button"
              className={styles.button}
              disabled={page.nextCursor === null}
              onClick={() =>
                go({
                  cursor: page.nextCursor,
                  trail: trailForNext(trail, cursor).join(',') || null,
                })
              }
            >
              {c('next')}
            </button>
          </div>
        </>
      )}

      <AdminDialog
        open={pending !== null}
        title={pending ? t(`confirm.${pending.action}Title`) : ''}
        onClose={() => setPending(null)}
      >
        {pending && (
          <div className={styles.dialogBody}>
            <p>{t(`confirm.${pending.action}Body`, { name: pending.user.fullName })}</p>
            {actionFailure && (
              <p role="alert" className={styles.error}>
                <FailureText failure={actionFailure} />
                {failureKind(actionFailure) === 'twoFactor' && (
                  <>
                    {' '}
                    <Link href="/admin/giris">{c('signInAgain')}</Link>
                  </>
                )}
              </p>
            )}
            <div className={styles.dialogActions}>
              <button type="button" className={styles.button} onClick={() => setPending(null)}>
                {c('cancel')}
              </button>
              <button
                type="button"
                className={`${styles.button} ${styles.danger}`}
                disabled={actionBusy}
                onClick={runAction}
              >
                {t(`act.${pending.action}`)}
              </button>
            </div>
          </div>
        )}
      </AdminDialog>

      <InviteStaffDialog
        open={inviteOpen}
        roles={roleOptions}
        onClose={() => setInviteOpen(false)}
        onInvited={(deliveryFailed) => {
          setNotice(deliveryFailed ? t('inviteDeliveryFailed') : t('inviteDone'));
          list.reload();
        }}
      />
      {roles.result && !roles.result.ok && (
        <p role="alert" className={styles.error}>
          {t('rolesUnavailable')}
        </p>
      )}
    </section>
  );
}
