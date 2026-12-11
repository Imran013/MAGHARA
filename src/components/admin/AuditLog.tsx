'use client';
import { useLocale, useTranslations } from 'next-intl';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import type { AuditEntryDto, Page } from '@/contracts/staff-admin';
import { auditActionLabel, KNOWN_AUDIT_ACTIONS } from './audit-labels';
import {
  buildSearch,
  auditDiff,
  cleanSearch,
  isRangeInverted,
  isUuid,
  localToIso,
  metadataRows,
  parseTrail,
  stepBack,
  trailForNext,
} from './admin-query';
import { AdminDialog } from './AdminDialog';
import { ErrorState, LoadingRows } from './admin-states';
import { useAdminQuery } from './use-admin-query';
import styles from './Admin.module.css';

const FILTER_KEYS = ['actor', 'actorQ', 'action', 'entityType', 'entityId', 'from', 'to'] as const;
type FilterKey = (typeof FILTER_KEYS)[number];
const API_KEY: Record<FilterKey, string> = {
  actor: 'actorId',
  actorQ: 'actorQ',
  action: 'action',
  entityType: 'entityType',
  entityId: 'entityId',
  from: 'from',
  to: 'to',
};
const ACTION_LIST_ID = 'audit-action-codes';

/** Read-only audit viewer: URL-held filters and cursor paging; the drawer shows metadata and diff. */
export function AuditLog() {
  const t = useTranslations('admin.audit');
  const c = useTranslations('admin.common');
  const locale = useLocale();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const label = (code: string) => auditActionLabel(code, (key) => t(`actionLabels.${key}`));

  const filters = Object.fromEntries(
    FILTER_KEYS.map((key) => [key, params.get(key) ?? '']),
  ) as Record<FilterKey, string>;
  const cursor = params.get('cursor');
  const trail = parseTrail(params.get('trail'));

  const query = new URLSearchParams();
  for (const key of FILTER_KEYS) {
    const value =
      key === 'from' || key === 'to'
        ? localToIso(filters[key])
        : key === 'actorQ'
          ? cleanSearch(filters[key])
          : filters[key];
    if (value) query.set(API_KEY[key], value);
  }
  if (cursor) query.set('cursor', cursor);
  const list = useAdminQuery<Page<AuditEntryDto>>(`/api/v1/admin/audit-log?${query.toString()}`);

  const [draft, setDraft] = useState<Record<FilterKey, string>>(filters);
  const [draftError, setDraftError] = useState<string | null>(null);
  const [selected, setSelected] = useState<AuditEntryDto | null>(null);

  function go(updates: Record<string, string | null | undefined>) {
    router.push(`${pathname}${buildSearch(new URLSearchParams(params.toString()), updates)}`, {
      scroll: false,
    });
  }

  function apply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const invalid =
      (draft.actor !== '' && !isUuid(draft.actor)) ||
      (draft.entityId !== '' && !isUuid(draft.entityId));
    if (invalid) {
      setDraftError(t('invalidId'));
      return;
    }
    if (isRangeInverted(draft.from, draft.to)) {
      setDraftError(t('rangeInverted'));
      return;
    }
    setDraftError(null);
    const updates: Record<string, string | null> = { cursor: null, trail: null };
    for (const key of FILTER_KEYS) {
      const value = key === 'actorQ' ? cleanSearch(draft[key]) : draft[key];
      updates[key] = value === '' ? null : value;
    }
    go(updates);
  }

  function clear() {
    const empty = Object.fromEntries(FILTER_KEYS.map((key) => [key, ''])) as Record<
      FilterKey,
      string
    >;
    setDraft(empty);
    setDraftError(null);
    const updates: Record<string, null> = { cursor: null, trail: null };
    for (const key of FILTER_KEYS) updates[key] = null;
    go(updates);
  }

  const page = list.result?.ok ? list.result.data : null;
  const dateFormat = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'medium' });

  return (
    <section className={styles.page} aria-labelledby="audit-title">
      <div className={styles.header}>
        <h1 id="audit-title" className={styles.title}>
          {t('title')}
        </h1>
      </div>
      <p className={styles.hint}>{t('readOnly')}</p>

      <form className={styles.toolbar} onSubmit={apply} noValidate>
        <FilterInput
          id="audit-actor"
          label={t('filterActor')}
          value={draft.actor}
          onChange={(value) => setDraft({ ...draft, actor: value })}
        />
        <FilterInput
          id="audit-actor-q"
          label={t('filterActorQ')}
          value={draft.actorQ}
          maxLength={100}
          onChange={(value) => setDraft({ ...draft, actorQ: value })}
        />
        <FilterInput
          id="audit-action"
          label={t('filterAction')}
          value={draft.action}
          list={ACTION_LIST_ID}
          onChange={(value) => setDraft({ ...draft, action: value })}
        />
        <datalist id={ACTION_LIST_ID}>
          {KNOWN_AUDIT_ACTIONS.map((code) => (
            <option key={code} value={code} label={label(code)} />
          ))}
        </datalist>
        <FilterInput
          id="audit-type"
          label={t('filterEntityType')}
          value={draft.entityType}
          onChange={(value) => setDraft({ ...draft, entityType: value })}
        />
        <FilterInput
          id="audit-entity"
          label={t('filterEntityId')}
          value={draft.entityId}
          onChange={(value) => setDraft({ ...draft, entityId: value })}
        />
        <FilterInput
          id="audit-from"
          label={t('filterFrom')}
          type="datetime-local"
          value={draft.from}
          onChange={(value) => setDraft({ ...draft, from: value })}
        />
        <FilterInput
          id="audit-to"
          label={t('filterTo')}
          type="datetime-local"
          value={draft.to}
          onChange={(value) => setDraft({ ...draft, to: value })}
        />
        <div className={styles.actions}>
          <button type="submit" className={`${styles.button} ${styles.primary}`}>
            {c('apply')}
          </button>
          <button type="button" className={styles.button} onClick={clear}>
            {c('clear')}
          </button>
        </div>
      </form>
      {draftError && (
        <p role="alert" className={styles.error}>
          {draftError}
        </p>
      )}

      {list.result === null && <LoadingRows />}
      {list.result && !list.result.ok && <ErrorState failure={list.result} onRetry={list.reload} />}
      {page && page.items.length === 0 && <p className={styles.notice}>{t('empty')}</p>}
      {page && page.items.length > 0 && (
        <>
          <div className={styles.scroll} role="region" aria-label={t('tableLabel')} tabIndex={0}>
            <table className={`${styles.table} ${styles.tableWide}`}>
              <caption className={styles.srOnly}>{t('tableLabel')}</caption>
              <thead>
                <tr>
                  <th scope="col">{t('colAt')}</th>
                  <th scope="col">{t('colActor')}</th>
                  <th scope="col">{t('colAction')}</th>
                  <th scope="col">{t('colObject')}</th>
                  <th scope="col">{t('colIp')}</th>
                  <th scope="col">
                    <span className={styles.srOnly}>{t('open')}</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {page.items.map((entry) => (
                  <tr key={entry.id}>
                    <td className={styles.nowrap}>{dateFormat.format(new Date(entry.at))}</td>
                    <td className={styles.mono}>
                      {entry.actorType === 'system' || entry.actorId === null
                        ? t('system')
                        : entry.actorId}
                    </td>
                    <td>
                      {label(entry.action)}
                      <div className={styles.mono}>{entry.action}</div>
                    </td>
                    <td className={styles.mono}>
                      {entry.entityType ?? '—'}
                      {entry.entityId ? ` · ${entry.entityId}` : ''}
                    </td>
                    <td className={`${styles.mono} ${styles.nowrap}`}>{entry.ip ?? '—'}</td>
                    <td>
                      <button
                        type="button"
                        className={styles.rowButton}
                        onClick={() => setSelected(entry)}
                      >
                        {t('open')}
                      </button>
                    </td>
                  </tr>
                ))}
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
        open={selected !== null}
        title={t('drawerTitle')}
        variant="drawer"
        onClose={() => setSelected(null)}
      >
        {selected && (
          <EntryDetail entry={selected} formatDate={(v) => dateFormat.format(new Date(v))} />
        )}
      </AdminDialog>
    </section>
  );
}

function FilterInput({
  id,
  label,
  value,
  onChange,
  type = 'text',
  maxLength,
  list,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  type?: 'text' | 'datetime-local';
  maxLength?: number;
  list?: string;
}) {
  return (
    <div className={styles.field}>
      <label className={styles.label} htmlFor={id}>
        {label}
      </label>
      <input
        id={id}
        className={styles.input}
        type={type}
        value={value}
        autoComplete="off"
        maxLength={maxLength}
        list={list}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  );
}

function EntryDetail({
  entry,
  formatDate,
}: {
  entry: AuditEntryDto;
  formatDate: (value: string) => string;
}) {
  const t = useTranslations('admin.audit');
  const meta = metadataRows(entry.metadata);
  const diff = auditDiff(entry.before, entry.after);
  return (
    <div className={styles.dialogBody}>
      <dl className={styles.defs}>
        <dt>{t('colAt')}</dt>
        <dd>{formatDate(entry.at)}</dd>
        <dt>{t('colAction')}</dt>
        <dd>
          {auditActionLabel(entry.action, (key) => t(`actionLabels.${key}`))}
          <div className={styles.mono}>{entry.action}</div>
        </dd>
        <dt>{t('colActor')}</dt>
        <dd className={styles.mono}>{entry.actorId ?? t('system')}</dd>
        <dt>{t('colObject')}</dt>
        <dd className={styles.mono}>
          {entry.entityType ?? '—'} {entry.entityId ?? ''}
        </dd>
        <dt>{t('colIp')}</dt>
        <dd className={styles.mono}>{entry.ip ?? '—'}</dd>
      </dl>

      <section aria-labelledby="audit-meta-title">
        <h3 id="audit-meta-title">{t('metadata')}</h3>
        {meta.length === 0 ? (
          <p className={styles.hint}>{t('noMetadata')}</p>
        ) : (
          <dl className={styles.defs}>
            {meta.map((row) => (
              <div key={row.key} style={{ display: 'contents' }}>
                <dt className={styles.mono}>{row.key}</dt>
                <dd>{row.value}</dd>
              </div>
            ))}
          </dl>
        )}
      </section>

      <section aria-labelledby="audit-diff-title">
        <h3 id="audit-diff-title">{t('diff')}</h3>
        {diff.length === 0 ? (
          <p className={styles.hint}>{t('noDiff')}</p>
        ) : (
          <table className={styles.table}>
            <thead>
              <tr>
                <th scope="col">{t('diffField')}</th>
                <th scope="col">{t('diffBefore')}</th>
                <th scope="col">{t('diffAfter')}</th>
              </tr>
            </thead>
            <tbody>
              {diff.map((row) => (
                <tr key={row.field}>
                  <th scope="row" className={styles.mono}>
                    {row.field}
                  </th>
                  <td className={styles.mono}>{row.before}</td>
                  <td className={styles.mono}>
                    {row.after}{' '}
                    <span className={styles.hint}>
                      {row.changed ? `(${t('changed')})` : `(${t('unchanged')})`}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}
