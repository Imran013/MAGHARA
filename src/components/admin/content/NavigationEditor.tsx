'use client';
import { useTranslations } from 'next-intl';
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import type { AdminNavItemView, AdminNavigationView, AdminPageListItem } from '@/contracts/content';
import { adminFetch, type AdminFailure } from '../admin-api';
import { ErrorState, FailureText, LoadingRows } from '../admin-states';
import { useAdminQuery } from '../use-admin-query';
import { useStepUp } from '../StepUp';
import { isSafeHref, isUuid, moveAt, NAV_API, PAGES_API } from './content-view';
import styles from '../Admin.module.css';
import local from './Content.module.css';

type Kind = 'page' | 'category' | 'url';
interface Node {
  key: string;
  kind: Kind;
  pageId: string;
  categoryId: string;
  url: string;
  az: string;
  en: string;
  published: boolean;
  children: Node[];
}
type MenuKey = 'header' | 'footer';
type Menus = Record<MenuKey, Node[]>;

let counter = 0;
const blank = (): Node => ({
  key: `n${++counter}`,
  kind: 'url',
  pageId: '',
  categoryId: '',
  url: '',
  az: '',
  en: '',
  published: true,
  children: [],
});

function fromView(item: AdminNavItemView): Node {
  return {
    key: `n${++counter}`,
    kind: item.kind,
    pageId: item.pageId ?? '',
    categoryId: item.categoryId ?? '',
    url: item.url ?? '',
    az: item.labels.az ?? '',
    en: item.labels.en ?? '',
    published: item.status === 'published',
    children: item.children.map(fromView),
  };
}

function toBody(n: Node, withChildren: boolean): Record<string, unknown> {
  const labels = { az: n.az.trim(), ...(n.en.trim() ? { en: n.en.trim() } : {}) };
  const target =
    n.kind === 'page'
      ? { pageId: n.pageId }
      : n.kind === 'category'
        ? { categoryId: n.categoryId.trim() }
        : { url: n.url.trim() };
  return {
    kind: n.kind,
    ...target,
    labels,
    status: n.published ? 'published' : 'draft',
    ...(withChildren ? { children: n.children.map((c) => toBody(c, false)) } : {}),
  };
}

function nodeProblem(n: Node): 'required' | 'href' | 'uuid' | null {
  if (!n.az.trim()) return 'required';
  if (n.kind === 'page' && !n.pageId) return 'required';
  if (n.kind === 'category' && !isUuid(n.categoryId)) return 'uuid';
  if (n.kind === 'url' && !isSafeHref(n.url.trim())) return 'href';
  return null;
}

/** Header and footer menus, one level of children, saved together with PUT. */
export function NavigationEditor() {
  const t = useTranslations('admin.content.menus');
  const query = useAdminQuery<AdminNavigationView>(NAV_API);
  const result = query.result;
  return (
    <section className={styles.page} aria-labelledby="nav-title">
      <div className={styles.header}>
        <h1 id="nav-title" className={styles.title}>
          {t('title')}
        </h1>
      </div>
      {result === null && <LoadingRows rows={6} />}
      {result && !result.ok && <ErrorState failure={result} onRetry={query.reload} />}
      {result?.ok && <MenusForm view={result.data} />}
    </section>
  );
}

function MenusForm({ view }: { view: AdminNavigationView }) {
  const t = useTranslations('admin.content.menus');
  const run = useStepUp();
  const pagesQuery = useAdminQuery<{ items: AdminPageListItem[] }>(`${PAGES_API}?limit=200`);
  const pages = pagesQuery.result?.ok ? pagesQuery.result.data.items : [];
  const [menus, setMenus] = useState<Menus>(() => ({
    header: view.header.map(fromView),
    footer: view.footer.map(fromView),
  }));
  const [problems, setProblems] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<AdminFailure | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const messageRef = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (message) messageRef.current?.focus();
  }, [message]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    const found: Record<string, string> = {};
    for (const menu of ['header', 'footer'] as const) {
      for (const n of menus[menu]) {
        const own = nodeProblem(n);
        if (own) found[n.key] = own;
        for (const c of n.children) {
          const p = nodeProblem(c);
          if (p) found[c.key] = p;
        }
      }
    }
    setProblems(found);
    if (Object.keys(found).length > 0) return;
    setBusy(true);
    setFailure(null);
    setMessage(null);
    const body = {
      header: menus.header.map((n) => toBody(n, true)),
      footer: menus.footer.map((n) => toBody(n, true)),
    };
    const r = await run(() => adminFetch<AdminNavigationView>('PUT', NAV_API, { body }));
    setBusy(false);
    if (!r.ok) {
      setFailure(r);
      return;
    }
    setMenus({ header: r.data.header.map(fromView), footer: r.data.footer.map(fromView) });
    setMessage(t('saved'));
  }

  return (
    <form className={styles.localeStack} onSubmit={submit} noValidate>
      {message && (
        <p ref={messageRef} role="status" tabIndex={-1} className={styles.notice}>
          {message}
        </p>
      )}
      {failure && (
        <p role="alert" className={styles.error}>
          <FailureText failure={failure} />
        </p>
      )}
      {(['header', 'footer'] as const).map((menu) => (
        <MenuGroup
          key={menu}
          menu={menu}
          nodes={menus[menu]}
          pages={pages}
          problems={problems}
          onChange={(next) => setMenus((m) => ({ ...m, [menu]: next }))}
        />
      ))}
      <div className={styles.actions}>
        <button type="submit" className={`${styles.button} ${styles.primary}`} aria-disabled={busy}>
          {busy ? t('saving') : t('save')}
        </button>
      </div>
    </form>
  );
}

function MenuGroup({
  menu,
  nodes,
  pages,
  problems,
  onChange,
}: {
  menu: MenuKey;
  nodes: Node[];
  pages: AdminPageListItem[];
  problems: Record<string, string>;
  onChange: (next: Node[]) => void;
}) {
  const t = useTranslations('admin.content.menus');
  const headingId = useId();
  const name = t(menu);
  return (
    <section className={styles.localeGroup} aria-labelledby={headingId}>
      <h2 id={headingId} className={styles.groupTitle}>
        {name}
      </h2>
      {nodes.length === 0 && <p className={local.muted}>{t('empty')}</p>}
      <ol className={local.menuTree} aria-label={name}>
        {nodes.map((node, index) => (
          <li key={node.key} className={local.menuItem}>
            <ItemEditor
              node={node}
              index={index}
              total={nodes.length}
              pages={pages}
              problems={problems}
              onChange={(next) => onChange(nodes.map((n) => (n.key === node.key ? next : n)))}
              onMove={(delta) => onChange(moveAt(nodes, index, delta))}
              onRemove={() => onChange(nodes.filter((n) => n.key !== node.key))}
            />
            {node.children.length > 0 && (
              <ol className={local.menuChildren} aria-label={node.az || name}>
                {node.children.map((child, ci) => (
                  <li key={child.key} className={local.menuItem}>
                    <ItemEditor
                      node={child}
                      index={ci}
                      total={node.children.length}
                      pages={pages}
                      problems={problems}
                      onChange={(next) =>
                        onChange(
                          nodes.map((n) =>
                            n.key === node.key
                              ? {
                                  ...n,
                                  children: n.children.map((c) => (c.key === child.key ? next : c)),
                                }
                              : n,
                          ),
                        )
                      }
                      onMove={(delta) =>
                        onChange(
                          nodes.map((n) =>
                            n.key === node.key
                              ? { ...n, children: moveAt(n.children, ci, delta) }
                              : n,
                          ),
                        )
                      }
                      onRemove={() =>
                        onChange(
                          nodes.map((n) =>
                            n.key === node.key
                              ? { ...n, children: n.children.filter((c) => c.key !== child.key) }
                              : n,
                          ),
                        )
                      }
                    />
                  </li>
                ))}
              </ol>
            )}
            {node.children.length < 20 && (
              <div>
                <button
                  type="button"
                  className={styles.button}
                  onClick={() =>
                    onChange(
                      nodes.map((n) =>
                        n.key === node.key ? { ...n, children: [...n.children, blank()] } : n,
                      ),
                    )
                  }
                >
                  {t('addChild')}
                </button>
              </div>
            )}
          </li>
        ))}
      </ol>
      <div>
        <button
          type="button"
          className={styles.button}
          onClick={() => onChange([...nodes, blank()])}
        >
          {t('addItem')}
        </button>
      </div>
    </section>
  );
}

const KINDS: readonly Kind[] = ['page', 'category', 'url'];

function ItemEditor({
  node,
  index,
  total,
  pages,
  problems,
  onChange,
  onMove,
  onRemove,
}: {
  node: Node;
  index: number;
  total: number;
  pages: AdminPageListItem[];
  problems: Record<string, string>;
  onChange: (next: Node) => void;
  onMove: (delta: -1 | 1) => void;
  onRemove: () => void;
}) {
  const t = useTranslations('admin.content.menus');
  const uid = useId();
  const set = (patch: Partial<Node>) => onChange({ ...node, ...patch });
  const problem = problems[node.key];
  const label = t('itemLabel', {
    name: node.az || t(`kinds.${node.kind}`),
    position: index + 1,
    total,
  });
  const err = (when: boolean, id: string) =>
    when && problem ? (
      <p id={`${uid}-${id}-error`} role="alert" className={styles.error}>
        {t(`errors.${problem as 'required' | 'href' | 'uuid'}`)}
      </p>
    ) : null;
  const targetBad =
    (problem === 'href' && node.kind === 'url') ||
    (problem === 'uuid' && node.kind === 'category') ||
    (problem === 'required' && node.kind === 'page' && node.az.trim() !== '');
  const labelBad = problem === 'required' && node.az.trim() === '';

  return (
    <>
      <div className={local.itemBar}>
        <strong>{label}</strong>
        <div className={styles.reorderButtons}>
          <button
            type="button"
            className={styles.moveButton}
            aria-label={`${t('up')}: ${label}`}
            aria-disabled={index === 0}
            onClick={() => onMove(-1)}
          >
            <span aria-hidden="true">{'↑'}</span>
          </button>
          <button
            type="button"
            className={styles.moveButton}
            aria-label={`${t('down')}: ${label}`}
            aria-disabled={index === total - 1}
            onClick={() => onMove(1)}
          >
            <span aria-hidden="true">{'↓'}</span>
          </button>
          <button
            type="button"
            className={`${styles.button} ${styles.danger}`}
            aria-label={`${t('remove')}: ${label}`}
            onClick={onRemove}
          >
            {t('remove')}
          </button>
        </div>
      </div>
      <div className={styles.fieldPair}>
        <div className={styles.field}>
          <label className={styles.label} htmlFor={`${uid}-az`}>
            {t('labelAz')}
          </label>
          <input
            id={`${uid}-az`}
            className={styles.input}
            value={node.az}
            maxLength={80}
            lang="az"
            aria-invalid={labelBad || undefined}
            aria-describedby={labelBad ? `${uid}-az-error` : undefined}
            onChange={(e) => set({ az: e.target.value })}
          />
          {err(labelBad, 'az')}
        </div>
        <div className={styles.field}>
          <label className={styles.label} htmlFor={`${uid}-en`}>
            {t('labelEn')}
          </label>
          <input
            id={`${uid}-en`}
            className={styles.input}
            value={node.en}
            maxLength={80}
            lang="en"
            onChange={(e) => set({ en: e.target.value })}
          />
        </div>
      </div>
      <div className={styles.fieldPair}>
        <div className={styles.field}>
          <label className={styles.label} htmlFor={`${uid}-kind`}>
            {t('kind')}
          </label>
          <select
            id={`${uid}-kind`}
            className={styles.select}
            value={node.kind}
            onChange={(e) => set({ kind: KINDS.find((k) => k === e.target.value) ?? 'url' })}
          >
            {KINDS.map((k) => (
              <option key={k} value={k}>
                {t(`kinds.${k}`)}
              </option>
            ))}
          </select>
        </div>
        <div className={styles.field}>
          {node.kind === 'page' ? (
            <>
              <label className={styles.label} htmlFor={`${uid}-target`}>
                {t('fieldPage')}
              </label>
              <select
                id={`${uid}-target`}
                className={styles.select}
                value={node.pageId}
                aria-invalid={targetBad || undefined}
                aria-describedby={targetBad ? `${uid}-target-error` : undefined}
                onChange={(e) => set({ pageId: e.target.value })}
              >
                <option value="">{t('pickPage')}</option>
                {pages.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.title ?? p.slug ?? p.id}
                  </option>
                ))}
              </select>
            </>
          ) : (
            <>
              <label className={styles.label} htmlFor={`${uid}-target`}>
                {node.kind === 'category' ? t('fieldCategory') : t('fieldUrl')}
              </label>
              <input
                id={`${uid}-target`}
                className={styles.input}
                value={node.kind === 'category' ? node.categoryId : node.url}
                maxLength={500}
                autoComplete="off"
                spellCheck={false}
                aria-invalid={targetBad || undefined}
                aria-describedby={targetBad ? `${uid}-target-error` : undefined}
                onChange={(e) =>
                  set(
                    node.kind === 'category'
                      ? { categoryId: e.target.value }
                      : { url: e.target.value },
                  )
                }
              />
            </>
          )}
          {err(targetBad, 'target')}
        </div>
      </div>
      <label className={styles.checkRow}>
        <input
          type="checkbox"
          checked={node.published}
          onChange={(e) => set({ published: e.target.checked })}
        />
        <span>{t('published')}</span>
      </label>
    </>
  );
}
