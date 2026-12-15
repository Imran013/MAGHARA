'use client';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import type { InventoryItemDto, InventoryMovementDto } from '@/contracts/inventory-admin';
import { adminFetch, type AdminFailure, type AdminResult } from '../admin-api';
import { AdminDialog } from '../AdminDialog';
import { ErrorState, FailureText, LoadingRows } from '../admin-states';
import { mergePage } from '../catalog/products-query';
import { formatDateTime } from '../format-date';
import { useAdminQuery } from '../use-admin-query';
import { AdjustDialog } from './AdjustDialog';
import { movementsPath, type MovementsPage } from './inventory-api';
import { movementTypeKey, signed } from './movement-types';
import styles from '../Admin.module.css';
import local from './Inventory.module.css';

export interface MovementsDrawerProps {
  open: boolean;
  item: InventoryItemDto;
  canAdjust: boolean;
  onClose: () => void;
  /** An adjustment made from inside the drawer succeeded. */
  onAdjusted: (item: InventoryItemDto) => void;
}

/** Newest-first movement history of one stock row. Info only, so a click outside closes it. */
export function MovementsDrawer(props: MovementsDrawerProps) {
  const t = useTranslations('admin.inventory');
  return (
    <AdminDialog
      open={props.open}
      title={t('movementsTitle', { sku: props.item.sku })}
      variant="drawer"
      dismissOnBackdrop
      onClose={props.onClose}
    >
      <MovementsBody {...props} />
    </AdminDialog>
  );
}

interface More {
  base: AdminResult<MovementsPage>;
  items: InventoryMovementDto[];
  nextCursor: string | null;
}

function MovementsBody({ item, canAdjust, onAdjusted }: MovementsDrawerProps) {
  const t = useTranslations('admin.inventory');
  const [current, setCurrent] = useState(item);
  const [adjusting, setAdjusting] = useState(false);
  const list = useAdminQuery<MovementsPage>(movementsPath(item.id));
  const [more, setMore] = useState<More | null>(null);
  const [busy, setBusy] = useState(false);
  const [moreFailure, setMoreFailure] = useState<AdminFailure | null>(null);
  const [status, setStatus] = useState('');

  const first = list.result?.ok ? list.result.data : null;
  const extra = more !== null && more.base === list.result ? more : null;
  const items = first ? (extra ? extra.items : first.items) : null;
  const nextCursor = first ? (extra ? extra.nextCursor : first.nextCursor) : null;

  async function loadMore() {
    if (items === null || nextCursor === null || busy || list.result === null) return;
    setBusy(true);
    setMoreFailure(null);
    const result = await adminFetch<MovementsPage>('GET', movementsPath(item.id, nextCursor));
    setBusy(false);
    if (!result.ok) {
      setMoreFailure(result);
      return;
    }
    const merged = mergePage({ items, nextCursor }, result.data);
    setMore({ base: list.result, items: merged.items, nextCursor: merged.nextCursor });
    setStatus(t('loadedRows', { count: merged.added }));
  }

  function typeLabel(type: string): string {
    const key = movementTypeKey(type);
    return key ? t(key) : type;
  }

  return (
    <div className={styles.dialogBody}>
      <dl className={styles.defs}>
        <dt>{t('colProduct')}</dt>
        <dd>{current.productName ?? t('unnamed')}</dd>
        <dt>{t('colOnHand')}</dt>
        <dd className={local.num}>{current.onHand}</dd>
        <dt>{t('colReserved')}</dt>
        <dd className={local.num}>{current.reserved}</dd>
        <dt>{t('colAvailable')}</dt>
        <dd className={local.num}>{current.available}</dd>
      </dl>

      {canAdjust && (
        <div>
          <button type="button" className={styles.button} onClick={() => setAdjusting(true)}>
            {t('adjust')}
          </button>
        </div>
      )}

      <p role="status" className={status === '' ? styles.srOnly : styles.hint}>
        {status}
      </p>

      {list.result === null && <LoadingRows rows={6} />}
      {list.result && !list.result.ok && <ErrorState failure={list.result} onRetry={list.reload} />}
      {items && items.length === 0 && <p className={styles.notice}>{t('movementsEmpty')}</p>}

      {items && items.length > 0 && (
        <ul className={local.movements} aria-label={t('movementsList')}>
          {items.map((m) => (
            <li key={m.id} className={local.movement}>
              <div className={local.movementHead}>
                <span className={styles.nowrap}>{formatDateTime(m.at, false)}</span>
                <span className={styles.chip}>{typeLabel(m.type)}</span>
              </div>
              <dl className={local.movementFacts}>
                <div>
                  <dt>{t('colDeltaOnHand')}</dt>
                  <dd className={local.num}>{signed(m.deltaOnHand)}</dd>
                </div>
                <div>
                  <dt>{t('colDeltaReserved')}</dt>
                  <dd className={local.num}>{signed(m.deltaReserved)}</dd>
                </div>
                <div>
                  <dt>{t('colOnHandAfter')}</dt>
                  <dd className={local.num}>{m.onHandAfter}</dd>
                </div>
                <div>
                  <dt>{t('colReservedAfter')}</dt>
                  <dd className={local.num}>{m.reservedAfter}</dd>
                </div>
              </dl>
              <p className={local.reason}>
                <span className={local.factLabel}>{t('colReason')}</span> {m.reason ?? '-'}
              </p>
              <p className={local.reason}>
                <span className={local.factLabel}>{t('colStaff')}</span>{' '}
                {m.staffUserId === null ? t('system') : m.staffUserId.slice(0, 8)}
              </p>
            </li>
          ))}
        </ul>
      )}

      {moreFailure && (
        <p role="alert" className={styles.error}>
          <FailureText failure={moreFailure} />
        </p>
      )}
      {nextCursor !== null && (
        <div>
          <button type="button" className={styles.button} aria-disabled={busy} onClick={loadMore}>
            {busy ? t('loadingMore') : t('loadMore')}
          </button>
        </div>
      )}

      <AdjustDialog
        open={adjusting}
        item={current}
        onClose={() => setAdjusting(false)}
        onMissing={() => setAdjusting(false)}
        onRefreshed={setCurrent}
        onAdjusted={(fresh) => {
          setAdjusting(false);
          setCurrent(fresh);
          setMore(null);
          list.reload();
          onAdjusted(fresh);
        }}
      />
    </div>
  );
}
