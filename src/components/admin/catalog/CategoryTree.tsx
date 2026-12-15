'use client';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
} from 'react';
import type { CategoryDto } from '@/contracts/catalog-taxonomy';
import { moveItem } from './catalog-codes';
import { categoryName, restrictionLabel, type CategoryNode } from './category-tree';
import styles from '../Admin.module.css';

export interface StagedOrder {
  parentId: string | null;
  order: readonly string[];
}

export interface CategoryTreeProps {
  nodes: readonly CategoryNode[];
  expanded: ReadonlySet<string>;
  /** When set (filter active) only these ids show, all expanded. */
  visible: ReadonlySet<string> | null;
  selectedId: string | null;
  canWrite: boolean;
  reorderMode: boolean;
  staged: StagedOrder | null;
  onToggle: (id: string) => void;
  onStage: (parentId: string | null, order: readonly string[], movedId: string) => void;
  hrefFor: (id: string) => string;
  onLinkClick: (href: string) => (event: MouseEvent<HTMLAnchorElement>) => void;
  onEdit: (category: CategoryDto) => void;
  onAddChild: (category: CategoryDto) => void;
  onDelete: (category: CategoryDto) => void;
}

interface Move {
  id: string;
  dir: 'up' | 'down';
}

/** Nested plain lists with real buttons (no `role="tree"`), see design 2.1-2.2. */
export function CategoryTree(props: CategoryTreeProps) {
  const focusAfter = useRef<Move | null>(null);
  const root = useRef<HTMLUListElement>(null);

  useLayoutEffect(() => {
    const target = focusAfter.current;
    if (target === null) return;
    focusAfter.current = null;
    root.current?.querySelector<HTMLElement>(`[data-move="${target.id}:${target.dir}"]`)?.focus();
  });

  return (
    <ul ref={root} className={styles.tree}>
      <Branch
        {...props}
        parentId={null}
        group={props.nodes}
        remember={(move) => {
          focusAfter.current = move;
        }}
      />
    </ul>
  );
}

function Branch(
  props: CategoryTreeProps & {
    parentId: string | null;
    group: readonly CategoryNode[];
    remember: (move: Move) => void;
  },
) {
  const t = useTranslations('admin.catalog.categories');
  const r = useTranslations('admin.catalog.reorder');
  const { parentId, group, staged, visible, reorderMode, canWrite, expanded } = props;

  const stagedHere = staged !== null && staged.parentId === parentId ? staged.order : null;
  const byId = new Map(group.map((n) => [n.category.id, n]));
  const ordered = stagedHere
    ? stagedHere.map((id) => byId.get(id)).filter((n): n is CategoryNode => !!n)
    : [...group];
  const canMove = reorderMode && canWrite && visible === null;
  const order = ordered.map((n) => n.category.id);
  // One sibling group is staged at a time; other groups' buttons wait for save or cancel.
  const lockedByOther = staged !== null && staged.parentId !== parentId;
  const locked = staged !== null; // an order is staged somewhere: opening and editing wait

  function move(id: string, dir: 'up' | 'down') {
    const next = moveItem(order, order.indexOf(id), dir === 'up' ? -1 : 1);
    if (next === order) return;
    props.remember({ id, dir });
    props.onStage(parentId, next, id);
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>, id: string) {
    if (!canMove || lockedByOther || !event.altKey) return;
    if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      event.preventDefault();
      move(id, event.key === 'ArrowUp' ? 'up' : 'down');
    }
  }

  return (
    <>
      {ordered
        .filter((n) => visible === null || visible.has(n.category.id))
        .map((node, index, shown) => {
          const { category } = node;
          const name = categoryName(category);
          const hasChildren = node.children.length > 0;
          const open = hasChildren && (visible !== null || expanded.has(category.id));
          const label = restrictionLabel(category);
          const href = props.hrefFor(category.id);
          return (
            <li key={category.id} className={styles.treeNode}>
              <div
                className={styles.treeRow}
                data-selected={category.id === props.selectedId ? 'true' : undefined}
                onKeyDown={(e) => onKeyDown(e, category.id)}
              >
                {hasChildren ? (
                  <button
                    type="button"
                    className={styles.treeToggle}
                    aria-expanded={open}
                    aria-label={t(open ? 'collapse' : 'expand', { name })}
                    disabled={visible !== null}
                    onClick={() => props.onToggle(category.id)}
                  >
                    <span aria-hidden="true">{open ? '▾' : '▸'}</span>
                  </button>
                ) : (
                  <span className={styles.treeSpacer} aria-hidden="true" />
                )}
                {locked ? (
                  <button
                    type="button"
                    className={`${styles.rowButton} ${styles.treeName}`}
                    disabled
                  >
                    {name}
                  </button>
                ) : (
                  <Link
                    href={href}
                    onClick={props.onLinkClick(href)}
                    aria-current={category.id === props.selectedId ? 'page' : undefined}
                    className={`${styles.rowButton} ${styles.treeName}`}
                  >
                    {name}
                  </Link>
                )}
                <span className={styles.chipRow}>
                  <span className={styles.chip}>
                    {t(category.status === 'published' ? 'statusPublished' : 'statusDraft')}
                  </span>
                  {label && (
                    <span className={styles.chip}>
                      {t(label === 'direct' ? 'restricted' : 'restrictedInherited')}
                    </span>
                  )}
                </span>
                <span className={styles.treeEnd}>
                  <span className={styles.treeMeta}>
                    {t('products', { count: category.productCount })}
                  </span>
                  {canMove && (
                    <>
                      <button
                        type="button"
                        className={styles.moveButton}
                        data-move={`${category.id}:up`}
                        disabled={lockedByOther}
                        aria-disabled={index === 0 ? true : undefined}
                        aria-label={r('itemUp', { name })}
                        onClick={() => index > 0 && move(category.id, 'up')}
                      >
                        <span aria-hidden="true">{'↑'}</span>
                      </button>
                      <button
                        type="button"
                        className={styles.moveButton}
                        data-move={`${category.id}:down`}
                        disabled={lockedByOther}
                        aria-disabled={index === shown.length - 1 ? true : undefined}
                        aria-label={r('itemDown', { name })}
                        onClick={() => index < shown.length - 1 && move(category.id, 'down')}
                      >
                        <span aria-hidden="true">{'↓'}</span>
                      </button>
                    </>
                  )}
                  {canWrite && (
                    <RowMenu
                      name={name}
                      disabled={locked}
                      onEdit={() => props.onEdit(category)}
                      onAddChild={() => props.onAddChild(category)}
                      onDelete={() => props.onDelete(category)}
                    />
                  )}
                </span>
              </div>
              {open && (
                <ul className={styles.treeChildren}>
                  <Branch {...props} parentId={category.id} group={node.children} />
                </ul>
              )}
            </li>
          );
        })}
    </>
  );
}

function RowMenu({
  name,
  disabled,
  onEdit,
  onAddChild,
  onDelete,
}: {
  name: string;
  disabled: boolean;
  onEdit: () => void;
  onAddChild: () => void;
  onDelete: () => void;
}) {
  const t = useTranslations('admin.catalog.categories');
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLSpanElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLUListElement>(null);

  const items = () =>
    Array.from(list.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? []);

  useEffect(() => {
    if (open) items()[0]?.focus();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const away = (event: PointerEvent) => {
      if (!wrap.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', away);
    return () => document.removeEventListener('pointerdown', away);
  }, [open]);

  function close(refocus: boolean) {
    setOpen(false);
    if (refocus) button.current?.focus();
  }

  function onKeyDown(event: KeyboardEvent<HTMLUListElement>) {
    const all = items();
    const at = all.indexOf(document.activeElement as HTMLElement);
    const go = (i: number) => {
      event.preventDefault();
      all[(i + all.length) % all.length]?.focus();
    };
    if (event.key === 'ArrowDown') go(at + 1);
    else if (event.key === 'ArrowUp') go(at - 1);
    else if (event.key === 'Home') go(0);
    else if (event.key === 'End') go(all.length - 1);
    else if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      close(true);
    } else if (event.key === 'Tab') close(false);
  }

  function pick(action: () => void) {
    close(false);
    action();
  }

  return (
    <span ref={wrap} className={styles.menuWrap}>
      <button
        ref={button}
        type="button"
        className={styles.menuButton}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={t('menuFor', { name })}
        disabled={disabled}
        onClick={() => setOpen((v) => !v)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' && !open) {
            e.preventDefault();
            setOpen(true);
          }
        }}
      >
        <span aria-hidden="true">{'⋯'}</span>
      </button>
      {open && (
        <ul
          ref={list}
          role="menu"
          aria-label={t('menu')}
          className={styles.menuList}
          onKeyDown={onKeyDown}
        >
          <li role="none">
            <button
              type="button"
              role="menuitem"
              tabIndex={-1}
              className={styles.menuItem}
              onClick={() => pick(onEdit)}
            >
              {t('edit')}
            </button>
          </li>
          <li role="none">
            <button
              type="button"
              role="menuitem"
              tabIndex={-1}
              className={styles.menuItem}
              onClick={() => pick(onAddChild)}
            >
              {t('addChild')}
            </button>
          </li>
          <li role="none">
            <button
              type="button"
              role="menuitem"
              tabIndex={-1}
              className={`${styles.menuItem} ${styles.menuItemDanger}`}
              onClick={() => pick(onDelete)}
            >
              {t('delete')}
            </button>
          </li>
        </ul>
      )}
    </span>
  );
}
