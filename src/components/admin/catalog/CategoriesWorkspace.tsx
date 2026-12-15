'use client';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type MouseEvent,
} from 'react';
import type { CategoryDto } from '@/contracts/catalog-taxonomy';
import { failureKind, type AdminFailure } from '../admin-api';
import { buildSearch } from '../admin-query';
import { AdminDialog } from '../AdminDialog';
import { ErrorState, FailureText, LoadingRows } from '../admin-states';
import { useStepUp } from '../StepUp';
import { useAdminQuery } from '../use-admin-query';
import {
  CATEGORIES_PATH,
  deleteCategory,
  reorderCategories,
  type CategoriesPage,
} from './categories-api';
import { CategoryEditor } from './CategoryEditor';
import { CategoryTree, type StagedOrder } from './CategoryTree';
import {
  buildTree,
  categoryName,
  defaultExpanded,
  filterTree,
  flattenTree,
  orderBody,
} from './category-tree';
import { ConflictBanner } from './ConflictBanner';
import { UnsavedDialog } from './UnsavedDialog';
import styles from '../Admin.module.css';

const WIDE = '(min-width: 1024px)';
const EXPANDED_KEY = 'mg-admin-categories-expanded';

/** True from 1024px: tree plus inline editor. Below it the editor is a drawer. */
function useWide(): boolean {
  return useSyncExternalStore(
    (notify) => {
      const query = window.matchMedia(WIDE);
      query.addEventListener('change', notify);
      return () => query.removeEventListener('change', notify);
    },
    () => window.matchMedia(WIDE).matches,
    () => false,
  );
}

function readExpanded(): Set<string> | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(EXPANDED_KEY);
    const parsed: unknown = raw === null ? null : JSON.parse(raw);
    return Array.isArray(parsed) ? new Set(parsed.filter((x) => typeof x === 'string')) : null;
  } catch {
    return null;
  }
}

function writeExpanded(ids: ReadonlySet<string>) {
  try {
    window.sessionStorage.setItem(EXPANDED_KEY, JSON.stringify([...ids]));
  } catch {
    // Storage can be unavailable (private mode); expansion then simply is not remembered.
  }
}

/** Categories (`/admin/kateqoriyalar`). Selection lives in the URL: `?category=<id>|new[&parent=<id>]`. */
export function CategoriesWorkspace({
  canWrite,
  canPublish,
}: {
  canWrite: boolean;
  canPublish: boolean;
}) {
  const t = useTranslations('admin.catalog.categories');
  const r = useTranslations('admin.catalog.reorder');
  const c = useTranslations('admin.common');
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const stepUp = useStepUp();
  const wideNow = useWide();

  const selected = params.get('category');
  const parentParam = params.get('parent');
  const list = useAdminQuery<CategoriesPage>(CATEGORIES_PATH);
  const items = useMemo(() => (list.result?.ok ? list.result.data.items : null), [list.result]);
  const tree = useMemo(() => buildTree(items ?? []), [items]);

  const heading = useRef<HTMLHeadingElement>(null);
  const focusHeading = useRef(false);
  const cancel = useRef<() => void>(() => {});
  const submitRef = useRef<() => Promise<boolean>>(async () => false);
  const dirty = useRef(false);
  const onDirtyChange = useCallback((value: boolean) => {
    dirty.current = value;
  }, []);
  const [pending, setPending] = useState<string | null>(null);
  const [leaveBusy, setLeaveBusy] = useState(false);

  const [status, setStatus] = useState('');
  const [announce, setAnnounce] = useState('');
  const [alertText, setAlertText] = useState<string | null>(null);
  const [listConflict, setListConflict] = useState<'delete' | 'order' | null>(null);
  const [created, setCreated] = useState<CategoryDto | null>(null);
  const [deleting, setDeleting] = useState<CategoryDto | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteFailure, setDeleteFailure] = useState<AdminFailure | null>(null);
  const [orderFailure, setOrderFailure] = useState<AdminFailure | null>(null);

  const [stored, setStored] = useState<Set<string> | null>(readExpanded);
  const expanded = useMemo(() => stored ?? defaultExpanded(tree), [stored, tree]);
  const [query, setQuery] = useState('');
  const [reorderMode, setReorderMode] = useState(false);
  const [staged, setStaged] = useState<StagedOrder | null>(null);
  const [orderBusy, setOrderBusy] = useState(false);

  const filter = useMemo(() => filterTree(items ?? [], query), [items, query]);
  const filtering = query.trim() !== '';

  const creating = selected === 'new' && canWrite;
  const editing =
    selected && selected !== 'new'
      ? (items?.find((x) => x.id === selected) ?? (created?.id === selected ? created : null))
      : null;
  const notFound = selected !== null && selected !== 'new' && items !== null && editing === null;
  const editorOpen = items !== null && (creating || editing !== null);
  const defaultParent =
    creating && parentParam !== null && items?.some((x) => x.id === parentParam)
      ? parentParam
      : null;

  // Inline editor or drawer is decided when the editor opens and kept until it closes: a resize
  // across 1024px must not remount the form and drop what the owner typed.
  const [latched, setLatched] = useState<boolean | null>(null);
  if (editorOpen && latched === null) setLatched(wideNow);
  if (!editorOpen && latched !== null) setLatched(null);
  const wide = latched ?? wideNow;

  useEffect(() => {
    if (focusHeading.current && deleting === null && !editorOpen) {
      focusHeading.current = false;
      heading.current?.focus();
    }
  }, [deleting, editorOpen, items]);

  useEffect(() => {
    if (staged === null) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [staged]);

  function go(updates: Record<string, string | null>) {
    router.push(`${pathname}${buildSearch(new URLSearchParams(params.toString()), updates)}`, {
      scroll: false,
    });
  }
  const hrefWith = (updates: Record<string, string | null>) =>
    `${pathname}${buildSearch(new URLSearchParams(params.toString()), updates)}`;
  const hrefFor = (id: string) => hrefWith({ category: id, parent: null });
  const newHref = hrefWith({ category: 'new', parent: null });

  /** Opens `href`; an inline editor with unsaved input asks first. */
  function navigate(href: string) {
    if (wide && dirty.current) setPending(href);
    else router.push(href, { scroll: false });
  }
  const guardClick = (href: string) => (event: MouseEvent<HTMLAnchorElement>) => {
    if (!wide || !dirty.current || event.metaKey || event.ctrlKey || event.shiftKey) return;
    event.preventDefault();
    setPending(href);
  };

  function setExpanded(next: Set<string>) {
    setStored(next);
    writeExpanded(next);
  }
  function toggle(id: string) {
    const next = new Set(expanded);
    if (!next.delete(id)) next.add(id);
    setExpanded(next);
  }
  const anyChildren = tree.some((n) => n.children.length > 0);
  const canReorder = (() => {
    const counts = new Map<string | null, number>();
    for (const c of items ?? []) counts.set(c.parentId, (counts.get(c.parentId) ?? 0) + 1);
    return [...counts.values()].some((n) => n > 1);
  })();
  const allParents = () =>
    new Set(
      flattenTree(tree)
        .filter((n) => n.children.length > 0)
        .map((n) => n.category.id),
    );

  function stage(parentId: string | null, order: readonly string[], movedId: string) {
    setStaged({ parentId, order });
    const byId = new Map((items ?? []).map((x) => [x.id, x]));
    setAnnounce(
      r('moved', {
        name: byId.has(movedId) ? categoryName(byId.get(movedId) as CategoryDto) : '',
        position: order.indexOf(movedId) + 1,
        total: order.length,
      }),
    );
  }

  async function saveOrder() {
    if (staged === null || items === null || orderBusy) return;
    const body = orderBody(items, staged.parentId, staged.order);
    if (body === null) {
      setStaged(null);
      list.reload();
      return;
    }
    setOrderBusy(true);
    setOrderFailure(null);
    const result = await stepUp(() => reorderCategories(body));
    setOrderBusy(false);
    if (result.ok) {
      setStaged(null);
      setListConflict(null);
      setStatus(t('orderSaved'));
      list.reload();
      return;
    }
    if (failureKind(result) === 'version' || result.status === 422) {
      setStaged(null);
      setListConflict('order');
      list.reload();
      return;
    }
    setOrderFailure(result);
  }

  async function confirmDelete() {
    if (deleting === null) return;
    setDeleteBusy(true);
    setDeleteFailure(null);
    const target = deleting;
    const result = await stepUp(() => deleteCategory(target.id, target.version));
    setDeleteBusy(false);
    if (result.ok) {
      setDeleting(null);
      setAlertText(null);
      setListConflict(null);
      setStatus(t('deleted'));
      setCreated(null);
      go({ category: null, parent: null });
      list.reload();
      focusHeading.current = true;
      return;
    }
    if (result.status === 409 && Object.values(result.fields).includes('in-use')) {
      setDeleting(null);
      setAlertText(t('deleteInUse'));
      return;
    }
    if (failureKind(result) === 'version') {
      setDeleting(null);
      setListConflict('delete');
      go({ category: null, parent: null });
      list.reload();
      return;
    }
    setDeleteFailure(result);
  }

  function onSaved(category: CategoryDto, wasCreated: boolean) {
    setAlertText(null);
    setListConflict(null);
    setStatus(wasCreated ? t('created') : t('saved'));
    if (category.parentId !== null && !expanded.has(category.parentId)) {
      setExpanded(new Set([...expanded, category.parentId]));
    }
    if (wasCreated) {
      setCreated(category);
      go({ category: category.id, parent: null });
    }
    list.reload();
  }

  const close = () => go({ category: null, parent: null });
  const drawerTitle = creating ? t('editorNew') : canWrite ? t('editorEdit') : t('editorView');
  const hasItems = items !== null && items.length > 0;
  const editorProps = {
    categories: items ?? [],
    defaultParentId: defaultParent,
    canWrite,
    canPublish,
    onClose: close,
    onSaved,
    onDelete: (category: CategoryDto) => {
      setDeleteFailure(null);
      setDeleting(category);
    },
  };

  return (
    <section className={styles.page} aria-labelledby="categories-title">
      <div className={styles.header}>
        <h1 ref={heading} tabIndex={-1} id="categories-title" className={styles.title}>
          {t('title')}
        </h1>
        {canWrite &&
          (staged === null ? (
            <Link
              href={newHref}
              onClick={guardClick(newHref)}
              className={`${styles.button} ${styles.primary}`}
            >
              {t('newCategory')}
            </Link>
          ) : (
            <button type="button" className={`${styles.button} ${styles.primary}`} disabled>
              {t('newCategory')}
            </button>
          ))}
      </div>

      <p
        role="status"
        className={status !== '' ? styles.notice : hasItems ? styles.hint : styles.srOnly}
      >
        {status || (hasItems ? t('count', { count: items.length }) : '')}
      </p>
      <p role="status" className={styles.srOnly}>
        {announce}
      </p>

      {listConflict && (
        <ConflictBanner
          message={listConflict === 'order' ? t('conflictOrder') : t('conflictList')}
          onShowServer={() => setListConflict(null)}
        />
      )}
      {alertText && (
        <p role="alert" className={`${styles.notice} ${styles.noticeError}`}>
          {alertText}
        </p>
      )}
      {orderFailure && (
        <p role="alert" className={styles.error}>
          <FailureText failure={orderFailure} />
        </p>
      )}
      {notFound && <p className={styles.notice}>{t('notFound')}</p>}

      {list.result === null && <LoadingRows rows={6} />}
      {list.result && !list.result.ok && <ErrorState failure={list.result} onRetry={list.reload} />}

      {items && items.length === 0 && !creating && (
        <div className={styles.notice}>
          <p className={styles.emptyTitle}>{t('emptyTitle')}</p>
          <p className={styles.hint}>{t('emptyBody')}</p>
          {canWrite && (
            <Link
              href={newHref}
              className={`${styles.button} ${styles.primary} ${styles.emptyAction}`}
            >
              {t('newCategory')}
            </Link>
          )}
        </div>
      )}

      {items && (items.length > 0 || creating) && (
        <div className={`${styles.layout} ${styles.treeLayout}`}>
          <div className={styles.page}>
            <div className={styles.treeTools}>
              <div className={styles.treeSearch}>
                <label className={styles.srOnly} htmlFor="category-filter">
                  {t('filterLabel')}
                </label>
                <input
                  id="category-filter"
                  type="search"
                  className={styles.input}
                  placeholder={t('filterLabel')}
                  value={query}
                  autoComplete="off"
                  onChange={(ev) => setQuery(ev.target.value)}
                />
              </div>
              <button
                type="button"
                className={styles.button}
                disabled={!anyChildren || filtering}
                onClick={() => setExpanded(allParents())}
              >
                {t('expandAll')}
              </button>
              <button
                type="button"
                className={styles.button}
                disabled={!anyChildren || filtering}
                onClick={() => setExpanded(new Set())}
              >
                {t('collapseAll')}
              </button>
              {canWrite && canReorder && (
                <button
                  type="button"
                  className={styles.button}
                  aria-pressed={reorderMode}
                  disabled={staged !== null}
                  onClick={() => setReorderMode((v) => !v)}
                >
                  {t('reorderMode')}
                </button>
              )}
            </div>
            <p role="status" className={filtering ? styles.hint : styles.srOnly}>
              {filtering && filter.matches > 0 ? t('filterCount', { count: filter.matches }) : ''}
            </p>

            {staged !== null && (
              <div className={`${styles.notice} ${styles.reorderBar}`}>
                <p>{r('staged')}</p>
                <div className={styles.actions}>
                  <button
                    type="button"
                    className={`${styles.button} ${styles.primary}`}
                    disabled={orderBusy}
                    onClick={saveOrder}
                  >
                    {r('save')}
                  </button>
                  <button
                    type="button"
                    className={styles.button}
                    disabled={orderBusy}
                    onClick={() => setStaged(null)}
                  >
                    {r('cancel')}
                  </button>
                </div>
              </div>
            )}

            {filtering && filter.matches === 0 ? (
              <div className={styles.notice} role="status">
                <p className={styles.emptyTitle}>{t('filterEmpty')}</p>
                <button type="button" className={styles.button} onClick={() => setQuery('')}>
                  {t('filterClear')}
                </button>
              </div>
            ) : (
              <nav aria-label={t('treeLabel')}>
                <CategoryTree
                  nodes={tree}
                  expanded={expanded}
                  visible={filtering ? filter.visible : null}
                  selectedId={creating ? null : selected}
                  canWrite={canWrite}
                  reorderMode={reorderMode}
                  staged={staged}
                  onToggle={toggle}
                  onStage={stage}
                  hrefFor={hrefFor}
                  onLinkClick={guardClick}
                  onEdit={(category) => navigate(hrefFor(category.id))}
                  onAddChild={(category) =>
                    navigate(hrefWith({ category: 'new', parent: category.id }))
                  }
                  onDelete={(category) => {
                    setDeleteFailure(null);
                    setDeleting(category);
                  }}
                />
              </nav>
            )}
          </div>

          {wide && (
            <div>
              {editorOpen ? (
                <CategoryEditor
                  key={`${editing?.id ?? 'new'}:${defaultParent ?? ''}`}
                  category={editing}
                  layout="inline"
                  onDirtyChange={onDirtyChange}
                  submitRef={submitRef}
                  {...editorProps}
                />
              ) : (
                !notFound && <p className={styles.notice}>{t('selectHint')}</p>
              )}
            </div>
          )}
        </div>
      )}

      {!wide && (
        <AdminDialog
          variant="drawer"
          open={editorOpen}
          title={drawerTitle}
          onClose={close}
          onCancelRequest={() => cancel.current()}
        >
          <CategoryEditor
            key={`${editing?.id ?? 'new'}:${defaultParent ?? ''}`}
            category={editing}
            layout="drawer"
            cancelRef={cancel}
            {...editorProps}
          />
        </AdminDialog>
      )}

      <UnsavedDialog
        open={pending !== null}
        busy={leaveBusy}
        onSave={async () => {
          const target = pending;
          setLeaveBusy(true);
          const ok = await submitRef.current();
          setLeaveBusy(false);
          if (ok && target !== null) router.push(target, { scroll: false });
          setPending(null);
        }}
        onDiscard={() => {
          const target = pending;
          dirty.current = false;
          setPending(null);
          if (target !== null) router.push(target, { scroll: false });
        }}
        onStay={() => setPending(null)}
      />

      <AdminDialog
        open={deleting !== null}
        title={t('deleteTitle')}
        onClose={() => setDeleting(null)}
        onCancelRequest={() => setDeleting(null)}
      >
        {deleting && (
          <div className={styles.dialogBody}>
            <p>{t('deleteBody', { name: categoryName(deleting) })}</p>
            {deleting.productCount > 0 && (
              <p>{t('deleteProducts', { count: deleting.productCount })}</p>
            )}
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
                disabled={deleteBusy}
                onClick={confirmDelete}
              >
                {t('delete')}
              </button>
            </div>
          </div>
        )}
      </AdminDialog>
    </section>
  );
}
