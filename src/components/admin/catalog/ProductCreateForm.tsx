'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useRef, useState, type FormEvent } from 'react';
import { failureKind, type AdminFailure } from '../admin-api';
import { ErrorState, FailureText, LoadingRows } from '../admin-states';
import { useStepUp } from '../StepUp';
import { useAdminQuery } from '../use-admin-query';
import { BRANDS_PATH, type BrandsPage } from './brands-api';
import { CATEGORIES_PATH, type CategoriesPage } from './categories-api';
import { ErrorSummary, type SummaryError } from './ErrorSummary';
import { LocaleFields, type Locale, type LocaleField } from './LocaleFields';
import { ProductClassificationFields } from './ProductClassificationFields';
import { createProduct } from './products-api';
import {
  CREATE_LOCALE_FIELDS,
  PRODUCT_LIMITS,
  createBody,
  draftFromProduct,
  errorFieldId,
  localeFieldErrors,
  orderedErrorKeys,
  productDirty,
  serverFieldErrors,
  validateProduct,
  type ProductDraft,
  type ProductErrorKey,
  type ProductErrors,
} from './product-form';
import { UnsavedDialog } from './UnsavedDialog';
import { useUnsavedGuard } from './use-unsaved-guard';
import styles from '../Admin.module.css';
import local from './Products.module.css';

const LIST_PATH = '/admin/mehsullar';

/** Create form (`/admin/mehsullar/yeni`, design 3.2): the minimum for a first save; always a draft. */
export function ProductCreateForm() {
  const t = useTranslations('admin.catalog.products');
  const e = useTranslations('admin.catalog.products.errors');
  const c = useTranslations('admin.common');
  const router = useRouter();
  const stepUp = useStepUp();

  const categories = useAdminQuery<CategoriesPage>(CATEGORIES_PATH);
  const brands = useAdminQuery<BrandsPage>(BRANDS_PATH);

  const [draft, setDraft] = useState<ProductDraft>(() => draftFromProduct(null));
  const [errors, setErrors] = useState<ProductErrors>({});
  const [summaryKey, setSummaryKey] = useState(0);
  const [failure, setFailure] = useState<AdminFailure | null>(null);
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState(false);
  const submitting = useRef(false);

  const dirty = !created && productDirty(draft, null);
  const guard = useUnsavedGuard(dirty, () => router.push(LIST_PATH));

  const message = (key: ProductErrorKey, field?: LocaleField) =>
    e(key, { max: PRODUCT_LIMITS[field ?? 'name'] });

  function change(next: ProductDraft) {
    setDraft(next);
    setFailure(null);
  }
  function setText(locale: Locale, field: LocaleField, value: string) {
    setDraft((d) => ({ ...d, [locale]: { ...d[locale], [field]: value } }));
    setFailure(null);
  }

  const summary: SummaryError[] = orderedErrorKeys(errors).map((key) => ({
    fieldId: errorFieldId(key),
    message: message(errors[key] as ProductErrorKey, key.split('.')[1] as LocaleField),
  }));

  async function submit(event?: FormEvent) {
    event?.preventDefault();
    if (busy || submitting.current) return;
    setFailure(null);
    const found = validateProduct(draft);
    setErrors(found);
    if (Object.keys(found).length > 0) {
      setSummaryKey((k) => k + 1);
      return;
    }
    submitting.current = true;
    setBusy(true);
    const result = await stepUp(() => createProduct(createBody(draft)));
    setBusy(false);
    submitting.current = false;
    if (result.ok) {
      setCreated(true);
      router.push(`${LIST_PATH}/${result.data.id}?created=1`);
      return;
    }
    const server = serverFieldErrors(result, draft, null);
    if (Object.keys(server).length > 0) {
      setErrors(server);
      setSummaryKey((k) => k + 1);
      return;
    }
    setFailure(result);
  }

  const loading = categories.result === null || brands.result === null;

  return (
    <section className={styles.page} aria-labelledby="product-create-title">
      <div className={styles.header}>
        <h1 id="product-create-title" className={styles.title}>
          {t('createTitle')}
        </h1>
        <Link
          href={LIST_PATH}
          className={styles.button}
          onClick={(ev) => {
            if (dirty) {
              ev.preventDefault();
              guard.requestClose();
            }
          }}
        >
          {t('back')}
        </Link>
      </div>

      {loading ? (
        <LoadingRows rows={6} />
      ) : (
        <form className={`${styles.dialogBody} ${local.formColumn}`} onSubmit={submit} noValidate>
          <ErrorSummary errors={summary} focusKey={summaryKey} />

          <LocaleFields
            idPrefix="prod"
            fields={CREATE_LOCALE_FIELDS}
            limits={PRODUCT_LIMITS}
            az={draft.az}
            en={draft.en}
            enExists={false}
            enRemoved={false}
            errors={localeFieldErrors(errors, message)}
            onChange={setText}
            onRemoveEn={() => undefined}
            onUndoRemoveEn={() => undefined}
          />
          <p className={styles.hint}>{t('slugHint')}</p>

          {categories.result && !categories.result.ok && (
            <ErrorState failure={categories.result} onRetry={categories.reload} />
          )}
          {brands.result && !brands.result.ok && (
            <ErrorState failure={brands.result} onRetry={brands.reload} />
          )}
          <ProductClassificationFields
            draft={draft}
            categories={categories.result?.ok ? categories.result.data.items : null}
            brands={brands.result?.ok ? brands.result.data.items : null}
            errors={errors}
            disabled={busy}
            onChange={change}
          />

          {failure && (
            <p role="alert" className={styles.error}>
              {failureKind(failure) === 'forbidden' ? (
                c('forbidden')
              ) : (
                <FailureText failure={failure} />
              )}
            </p>
          )}
          {busy && (
            <p role="status" className={styles.srOnly}>
              {t('saving')}
            </p>
          )}

          <div className={`${styles.dialogActions} ${styles.inlineActions}`}>
            <button type="button" className={styles.button} onClick={guard.requestClose}>
              {c('cancel')}
            </button>
            <button
              type="submit"
              className={`${styles.button} ${styles.primary}`}
              disabled={busy}
              aria-busy={busy || undefined}
            >
              {c('save')}
            </button>
          </div>
        </form>
      )}

      <UnsavedDialog
        open={guard.confirming}
        busy={busy}
        onSave={() => {
          guard.stay();
          void submit();
        }}
        onDiscard={guard.discard}
        onStay={guard.stay}
      />
    </section>
  );
}
