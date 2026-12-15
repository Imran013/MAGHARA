'use client';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
} from 'react';
import styles from './Filters.module.css';

interface Ctx {
  open: boolean;
  setOpen: (v: boolean) => void;
  toggleRef: RefObject<HTMLButtonElement | null>;
}
const FiltersCtx = createContext<Ctx | null>(null);
const useFilters = (): Ctx => {
  const c = useContext(FiltersCtx);
  if (!c) throw new Error('Filters components must be inside FiltersProvider');
  return c;
};

const DESKTOP = '(min-width: 64rem)';

/** Shares the mobile sheet's open state between the toolbar button and the sheet. */
export function FiltersProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const toggleRef = useRef<HTMLButtonElement | null>(null);
  useEffect(() => {
    const mq = window.matchMedia(DESKTOP);
    const onChange = () => {
      if (mq.matches) setOpen(false);
    };
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);
  const value = useMemo(() => ({ open, setOpen, toggleRef }), [open]);
  return <FiltersCtx.Provider value={value}>{children}</FiltersCtx.Provider>;
}

export function FilterToggle({ activeCount }: { activeCount: number }) {
  const t = useTranslations('listing');
  const { open, setOpen, toggleRef } = useFilters();
  return (
    <button
      ref={toggleRef}
      type="button"
      className={styles.toggle}
      aria-expanded={open}
      aria-controls="filters"
      onClick={() => setOpen(!open)}
    >
      <svg
        aria-hidden="true"
        viewBox="0 0 24 24"
        width="20"
        height="20"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.75"
      >
        <path d="M4 7h16M7 12h10M10 17h4" />
      </svg>
      {t('filters')}
      {activeCount > 0 ? <span className={styles.badge}>{activeCount}</span> : null}
    </button>
  );
}

export interface BrandOption {
  value: string;
  label: string;
  count: number;
  selected: boolean;
}

export interface FilterAsideProps {
  action: string;
  sort: string;
  brands: readonly BrandOption[];
  priceMin: string;
  priceMax: string;
  rangeMin: string | null;
  rangeMax: string | null;
  inStock: boolean;
  resetHref: string;
  formKey: string;
}

export function FilterAside(props: FilterAsideProps) {
  const t = useTranslations('listing');
  const router = useRouter();
  const { open, setOpen, toggleRef } = useFilters();
  const ref = useRef<HTMLElement | null>(null);

  const close = useCallback(() => {
    setOpen(false);
    toggleRef.current?.focus();
  }, [setOpen, toggleRef]);

  useEffect(() => {
    if (!open) return;
    ref.current?.querySelector<HTMLElement>('[data-autofocus]')?.focus();
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, [open]);

  const onKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    if (!open) return;
    if (e.key === 'Escape') {
      e.stopPropagation();
      close();
      return;
    }
    if (e.key !== 'Tab') return;
    const focusable = [
      ...e.currentTarget.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled]), input:not([disabled]), select, summary',
      ),
    ].filter((n) => n.offsetParent !== null);
    const firstEl = focusable[0];
    const lastEl = focusable[focusable.length - 1];
    if (!firstEl || !lastEl) return;
    if (e.shiftKey && document.activeElement === firstEl) {
      e.preventDefault();
      lastEl.focus();
    } else if (!e.shiftKey && document.activeElement === lastEl) {
      e.preventDefault();
      firstEl.focus();
    }
  };

  // Progressive enhancement: with JS, build a clean URL (no empty params) and navigate softly.
  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    const q = new URLSearchParams();
    for (const [k, v] of data.entries()) {
      if (typeof v === 'string' && v.trim() !== '') q.append(k, v.trim());
    }
    const qs = q.toString();
    setOpen(false);
    router.push(qs === '' ? props.action : `${props.action}?${qs}`, { scroll: false });
  };

  const live = props.brands.filter((b) => b.count > 0 || b.selected);
  const empty = props.brands.filter((b) => b.count === 0 && !b.selected);

  return (
    <>
      <div className={styles.scrim} data-open={open} onClick={close} aria-hidden="true" />
      <aside
        id="filters"
        ref={ref}
        className={styles.sheet}
        data-open={open}
        aria-label={t('filters')}
        {...(open ? { role: 'dialog', 'aria-modal': true } : {})}
        onKeyDown={onKeyDown}
      >
        <div className={styles.head}>
          <h2>{t('filters')}</h2>
          <button
            type="button"
            className={styles.close}
            aria-label={t('closeFilters')}
            data-autofocus
            onClick={close}
          >
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              width="20"
              height="20"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.75"
            >
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </div>
        <form
          key={props.formKey}
          method="get"
          action={props.action}
          onSubmit={onSubmit}
          className={styles.form}
        >
          {props.sort !== 'recommended' ? (
            <input type="hidden" name="sort" value={props.sort} />
          ) : null}
          <div className={styles.body}>
            {props.brands.length > 0 ? (
              <details className={styles.group} open>
                <summary>{t('brand')}</summary>
                <ul className={styles.list}>
                  {[...live, ...empty].map((b) => {
                    const off = b.count === 0 && !b.selected;
                    return (
                      <li key={b.value}>
                        <label className={styles.check} data-disabled={off}>
                          <input
                            type="checkbox"
                            name="brand"
                            value={b.value}
                            defaultChecked={b.selected}
                            disabled={off}
                          />
                          <span className={styles.box} aria-hidden="true" />
                          <span className={styles.label}>{b.label}</span>
                          <span className={styles.n}>{b.count}</span>
                        </label>
                      </li>
                    );
                  })}
                </ul>
              </details>
            ) : null}
            <details className={styles.group} open>
              <summary>{t('price')}</summary>
              <div className={styles.price}>
                <div className={styles.field}>
                  <label htmlFor="f-pmin">{t('priceMin')}</label>
                  <input
                    id="f-pmin"
                    name="priceMin"
                    inputMode="decimal"
                    autoComplete="off"
                    defaultValue={props.priceMin}
                    placeholder={props.rangeMin ?? ''}
                  />
                </div>
                <div className={styles.field}>
                  <label htmlFor="f-pmax">{t('priceMax')}</label>
                  <input
                    id="f-pmax"
                    name="priceMax"
                    inputMode="decimal"
                    autoComplete="off"
                    defaultValue={props.priceMax}
                    placeholder={props.rangeMax ?? ''}
                  />
                </div>
              </div>
            </details>
            <details className={styles.group} open>
              <summary>{t('stock')}</summary>
              <label className={styles.check}>
                <input type="checkbox" name="inStock" value="true" defaultChecked={props.inStock} />
                <span className={styles.box} aria-hidden="true" />
                <span className={styles.label}>{t('inStockOnly')}</span>
              </label>
            </details>
          </div>
          <div className={styles.foot}>
            <a className={styles.reset} href={props.resetHref}>
              {t('resetFilters')}
            </a>
            <button type="submit" className={styles.apply}>
              {t('applyFilters')}
            </button>
          </div>
        </form>
      </aside>
    </>
  );
}
