'use client';
import { useTranslations } from 'next-intl';
import { useState, type ReactNode } from 'react';
import { failureKind, type AdminFailure } from '../admin-api';
import { AdminDialog } from '../AdminDialog';
import { ErrorState, FailureText, LoadingRows } from '../admin-states';
import { ConflictBanner } from '../catalog/ConflictBanner';
import { formatMinor } from '../catalog/money';
import { useStepUp } from '../StepUp';
import { useAdminQuery } from '../use-admin-query';
import {
  deleteRate,
  patchRecord,
  PATHS,
  type Kind,
  type ListOf,
  type Rate,
  type Records,
} from './delivery-api';
import { DeliveryDialog } from './DeliveryDialog';
import styles from '../Admin.module.css';
import products from '../catalog/Products.module.css';
import own from './Delivery.module.css';

interface Column<R> {
  label: string;
  numeric?: boolean;
  cell: (row: R) => ReactNode;
}

type Toggleable = 'zone' | 'method' | 'point';

/** Zones, methods, rates and pickup points (`/admin/catdirilma`). */
export function DeliveryWorkspace({ canWrite }: { canWrite: boolean }) {
  const t = useTranslations('admin.delivery');
  const c = useTranslations('admin.common');
  const stepUp = useStepUp();

  const zones = useAdminQuery<ListOf<'zone'>>(PATHS.zone);
  const methods = useAdminQuery<ListOf<'method'>>(PATHS.method);
  const rates = useAdminQuery<ListOf<'rate'>>(PATHS.rate);
  const points = useAdminQuery<ListOf<'point'>>(PATHS.point);
  const queries = { zone: zones, method: methods, rate: rates, point: points };
  const zoneItems = zones.result?.ok ? zones.result.data.items : [];
  const methodItems = methods.result?.ok ? methods.result.data.items : [];

  const [editing, setEditing] = useState<{ kind: Kind; row: Records[Kind] | null } | null>(null);
  const [status, setStatus] = useState('');
  const [alert, setAlert] = useState<AdminFailure | null>(null);
  const [listConflict, setListConflict] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<{ row: Rate; name: string } | null>(null);
  const [deleteFailure, setDeleteFailure] = useState<AdminFailure | null>(null);

  const zoneName = (id: string) => zoneItems.find((z) => z.id === id)?.translations.az?.name ?? '-';
  const methodName = (id: string) =>
    methodItems.find((m) => m.id === id)?.translations.az?.name ?? '-';
  const badge = (value: 'active' | 'inactive') => (
    <span className={styles.badge}>{t(`status.${value}`)}</span>
  );

  function begin() {
    setStatus('');
    setAlert(null);
    setListConflict(false);
  }

  function open(kind: Kind, row: Records[Kind] | null) {
    begin();
    setEditing({ kind, row });
  }

  async function toggle(kind: Toggleable, row: Records[Toggleable]) {
    begin();
    setBusyId(row.id);
    const next = row.status === 'active' ? 'inactive' : 'active';
    const result = await stepUp(() => patchRecord(kind, row, { status: next }));
    setBusyId(null);
    if (result.ok) setStatus(t(next === 'active' ? 'activated' : 'deactivated'));
    else if (failureKind(result) === 'version') setListConflict(true);
    else setAlert(result);
    queries[kind].reload();
  }

  async function confirmDelete() {
    if (deleting === null) return;
    const target = deleting.row;
    setDeleteFailure(null);
    setBusyId(target.id);
    const result = await stepUp(() => deleteRate(target));
    setBusyId(null);
    if (!result.ok && failureKind(result) !== 'version') {
      setDeleteFailure(result);
      return;
    }
    setDeleting(null);
    if (result.ok) setStatus(t('deleted'));
    else setListConflict(true);
    rates.reload();
  }

  function section<K extends Kind>(
    kind: K,
    columns: readonly Column<Records[K]>[],
    nameOf: (row: Records[K]) => string,
  ) {
    const query = queries[kind];
    const result = query.result;
    const items = result?.ok ? (result.data.items as Records[K][]) : null;
    const titleId = `dlv-${kind}-title`;
    return (
      <section className={own.section} aria-labelledby={titleId}>
        <div className={own.sectionHead}>
          <h2 id={titleId} className={styles.sectionTitle}>
            {t(`section.${kind as Kind}`)}
          </h2>
          {canWrite && (
            <button type="button" className={styles.button} onClick={() => open(kind, null)}>
              {t(`dialog.${kind as Kind}.new`)}
            </button>
          )}
        </div>
        {result === null && <LoadingRows rows={3} />}
        {result && !result.ok && <ErrorState failure={result} onRetry={query.reload} />}
        {items?.length === 0 && <p className={styles.notice}>{t(`empty.${kind as Kind}`)}</p>}
        {items && items.length > 0 && (
          <div
            className={`${styles.scroll} ${products.scrollBox}`}
            role="region"
            aria-label={t(`section.${kind as Kind}`)}
            tabIndex={0}
          >
            <table className={`${styles.table} ${styles.stackTable} ${own.table}`}>
              <caption className={styles.srOnly}>{t(`section.${kind as Kind}`)}</caption>
              <thead>
                <tr>
                  {columns.map((col) => (
                    <th key={col.label} scope="col" className={col.numeric ? styles.numeric : ''}>
                      {col.label}
                    </th>
                  ))}
                  <th scope="col">{t('colActions')}</th>
                </tr>
              </thead>
              <tbody>
                {items.map((row) => {
                  const name = nameOf(row);
                  return (
                    <tr key={row.id}>
                      {columns.map((col, i) =>
                        i === 0 ? (
                          <th
                            key={col.label}
                            scope="row"
                            data-label={col.label}
                            className={styles.cellName}
                          >
                            {col.cell(row)}
                          </th>
                        ) : (
                          <td
                            key={col.label}
                            data-label={col.label}
                            className={col.numeric ? styles.numeric : ''}
                          >
                            {col.cell(row)}
                          </td>
                        ),
                      )}
                      <td data-label={t('colActions')} className={own.actionsCell}>
                        <div
                          className={styles.rowActions}
                          role="group"
                          aria-label={t('rowActions', { name })}
                        >
                          <button
                            type="button"
                            className={styles.rowButton}
                            onClick={() => open(kind, row)}
                          >
                            {canWrite ? t('edit') : t('view')}
                          </button>
                          {canWrite && 'status' in row && (
                            <button
                              type="button"
                              className={styles.rowButton}
                              disabled={busyId === row.id}
                              onClick={() =>
                                void toggle(kind as Toggleable, row as Records[Toggleable])
                              }
                            >
                              {t(row.status === 'active' ? 'deactivate' : 'activate')}
                            </button>
                          )}
                          {canWrite && kind === 'rate' && (
                            <button
                              type="button"
                              className={styles.rowButton}
                              onClick={() => {
                                begin();
                                setDeleteFailure(null);
                                setDeleting({ row: row as Rate, name });
                              }}
                            >
                              {t('delete')}
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    );
  }

  return (
    <div className={styles.page}>
      <div className={styles.header}>
        <h1 className={styles.title}>{t('title')}</h1>
      </div>
      <p role="status" className={status !== '' ? styles.notice : styles.srOnly}>
        {status}
      </p>
      {listConflict && (
        <ConflictBanner message={t('conflictList')} onShowServer={() => setListConflict(false)} />
      )}
      {alert && (
        <p role="alert" className={`${styles.notice} ${styles.noticeError}`}>
          <FailureText failure={alert} />
        </p>
      )}

      {section(
        'zone',
        [
          { label: t('field.name'), cell: (z) => z.translations.az?.name },
          {
            label: t('field.areas'),
            cell: (z) =>
              z.areas.map((a) => (a.district ? `${a.city}, ${a.district}` : a.city)).join('; ') ||
              '-',
          },
          { label: t('field.status'), cell: (z) => badge(z.status) },
        ],
        (z) => z.translations.az?.name ?? '',
      )}
      {section(
        'method',
        [
          { label: t('field.name'), cell: (m) => m.translations.az?.name },
          { label: t('field.code'), cell: (m) => <span className={styles.mono}>{m.code}</span> },
          { label: t('field.type'), cell: (m) => t(`type.${m.type}`) },
          { label: t('field.status'), cell: (m) => badge(m.status) },
        ],
        (m) => m.translations.az?.name ?? m.code,
      )}
      {section(
        'rate',
        [
          { label: t('field.methodId'), cell: (r) => methodName(r.methodId) },
          { label: t('field.zoneId'), cell: (r) => zoneName(r.zoneId) },
          { label: t('colPrice'), numeric: true, cell: (r) => formatMinor(r.priceMinor) },
          {
            label: t('colFreeOver'),
            numeric: true,
            cell: (r) => (r.freeOverMinor === null ? '-' : formatMinor(r.freeOverMinor)),
          },
        ],
        (r) => `${methodName(r.methodId)}, ${zoneName(r.zoneId)}`,
      )}
      {section(
        'point',
        [
          { label: t('field.name'), cell: (p) => p.translations.az?.name },
          { label: t('field.methodId'), cell: (p) => methodName(p.methodId) },
          { label: t('field.address'), cell: (p) => p.translations.az?.address },
          { label: t('field.status'), cell: (p) => badge(p.status) },
        ],
        (p) => p.translations.az?.name ?? '',
      )}

      {editing && (
        <DeliveryDialog
          key={`${editing.kind}:${editing.row?.id ?? 'new'}`}
          kind={editing.kind}
          row={editing.row}
          zones={zoneItems}
          methods={methodItems}
          canWrite={canWrite}
          onClose={() => setEditing(null)}
          onSaved={(kind, created) => {
            setEditing(null);
            setStatus(t(created ? 'created' : 'saved'));
            queries[kind].reload();
          }}
        />
      )}

      <AdminDialog
        open={deleting !== null}
        title={t('deleteTitle')}
        onClose={() => setDeleting(null)}
        onCancelRequest={() => setDeleting(null)}
      >
        {deleting && (
          <div className={styles.dialogBody}>
            <p>{t('deleteBody', { name: deleting.name })}</p>
            {deleteFailure && (
              <p role="alert" className={styles.error}>
                <FailureText failure={deleteFailure} />
              </p>
            )}
            <div className={styles.dialogActions}>
              <button
                data-autofocus
                type="button"
                className={styles.button}
                onClick={() => setDeleting(null)}
              >
                {c('cancel')}
              </button>
              <button
                type="button"
                className={`${styles.button} ${styles.danger}`}
                disabled={busyId === deleting.row.id}
                onClick={() => void confirmDelete()}
              >
                {t('delete')}
              </button>
            </div>
          </div>
        )}
      </AdminDialog>
    </div>
  );
}
