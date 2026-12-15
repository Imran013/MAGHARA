'use client';
import { useTranslations } from 'next-intl';
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { moveItem, orderChanged } from './catalog-codes';
import styles from '../Admin.module.css';

export interface ReorderItem {
  id: string;
  /** Plain name, used in button names and the live announcement. */
  label: string;
  content: ReactNode;
  /** Row buttons after Up/Down (edit, delete); the owner disables them while an order is staged. */
  actions?: ReactNode;
}

interface Move {
  id: string;
  dir: 'up' | 'down';
}

/**
 * Ordered list with button reordering (WCAG 2.5.7): Up/Down per row, Alt+Arrow as a shortcut, polite
 * live announcements, a staged order saved in one request. Read-only lists render plain rows.
 * `onSave` resolves true on success; the owner then supplies the new saved order through `items`.
 */
export function ReorderList({
  items,
  label,
  canReorder,
  onSave,
  banner,
  onStagedChange,
}: {
  items: readonly ReorderItem[];
  label: string;
  canReorder: boolean;
  onSave: (orderedIds: string[]) => Promise<boolean>;
  banner?: ReactNode;
  /** Tells the owner whether an unsaved order exists (to disable other actions and guard leaving). */
  onStagedChange?: (staged: boolean) => void;
}) {
  const t = useTranslations('admin.catalog.reorder');
  const savedIds = items.map((item) => item.id);
  const savedIdsText = savedIds.join('|');
  // A staged order only applies to the saved list it was made from; reloaded data drops it.
  const [stagedState, setStaged] = useState<{ from: string; order: readonly string[] } | null>(
    null,
  );
  const staged =
    stagedState !== null && stagedState.from === savedIdsText ? stagedState.order : null;
  const [announce, setAnnounce] = useState('');
  const [busy, setBusy] = useState(false);
  const focusAfter = useRef<Move | null>(null);
  const root = useRef<HTMLOListElement>(null);

  const order = staged ?? savedIds;
  const byId = new Map(items.map((item) => [item.id, item]));
  const rows = order.map((id) => byId.get(id)).filter((item): item is ReorderItem => !!item);
  const dirty = staged !== null && orderChanged(savedIds, staged);

  useEffect(() => {
    onStagedChange?.(dirty);
  }, [dirty, onStagedChange]);
  useEffect(() => () => onStagedChange?.(false), [onStagedChange]);

  useLayoutEffect(() => {
    const target = focusAfter.current;
    if (target === null) return;
    focusAfter.current = null;
    root.current?.querySelector<HTMLElement>(`[data-move="${target.id}:${target.dir}"]`)?.focus();
  });

  function move(id: string, dir: 'up' | 'down') {
    const next = moveItem(order, order.indexOf(id), dir === 'up' ? -1 : 1);
    if (next === order) return;
    setStaged({ from: savedIdsText, order: next });
    focusAfter.current = { id, dir };
    setAnnounce(
      t('moved', {
        name: byId.get(id)?.label ?? '',
        position: next.indexOf(id) + 1,
        total: next.length,
      }),
    );
  }

  function onKeyDown(event: KeyboardEvent<HTMLLIElement>, id: string) {
    if (!canReorder || !event.altKey) return;
    if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      event.preventDefault();
      move(id, event.key === 'ArrowUp' ? 'up' : 'down');
    }
  }

  async function save() {
    if (staged === null || busy) return;
    setBusy(true);
    const ok = await onSave([...staged]);
    setBusy(false);
    if (ok) setAnnounce(t('saved'));
  }

  return (
    <div className={styles.reorder}>
      {banner}
      {canReorder && dirty && (
        <div className={`${styles.notice} ${styles.reorderBar}`}>
          <p>{t('staged')}</p>
          <div className={styles.actions}>
            <button
              type="button"
              className={`${styles.button} ${styles.primary}`}
              disabled={busy}
              onClick={save}
            >
              {t('save')}
            </button>
            <button
              type="button"
              className={styles.button}
              disabled={busy}
              onClick={() => setStaged(null)}
            >
              {t('cancel')}
            </button>
          </div>
        </div>
      )}
      <ol ref={root} className={styles.reorderList} aria-label={label}>
        {rows.map((item, index) => (
          <li key={item.id} className={styles.reorderRow} onKeyDown={(e) => onKeyDown(e, item.id)}>
            <div className={styles.reorderContent}>{item.content}</div>
            {canReorder && (
              <div className={styles.reorderButtons}>
                <button
                  type="button"
                  className={styles.moveButton}
                  data-move={`${item.id}:up`}
                  aria-disabled={index === 0 ? true : undefined}
                  aria-label={t('itemUp', { name: item.label })}
                  onClick={() => index > 0 && move(item.id, 'up')}
                >
                  <span aria-hidden="true">{'↑'}</span>
                </button>
                <button
                  type="button"
                  className={styles.moveButton}
                  data-move={`${item.id}:down`}
                  aria-disabled={index === rows.length - 1 ? true : undefined}
                  aria-label={t('itemDown', { name: item.label })}
                  onClick={() => index < rows.length - 1 && move(item.id, 'down')}
                >
                  <span aria-hidden="true">{'↓'}</span>
                </button>
              </div>
            )}
            {item.actions && <div className={styles.reorderActions}>{item.actions}</div>}
          </li>
        ))}
      </ol>
      <p role="status" className={styles.srOnly}>
        {announce}
      </p>
    </div>
  );
}
