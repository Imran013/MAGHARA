'use client';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useRef, useState } from 'react';
import type { AttributeDto } from '@/contracts/catalog-attributes';
import type { ProductDto, VariantDto } from '@/contracts/catalog-products';
import { failureKind, type AdminFailure } from '../admin-api';
import { AdminDialog } from '../AdminDialog';
import { FailureText } from '../admin-states';
import { useStepUp } from '../StepUp';
import { formatMinor } from './money';
import { deleteVariant, patchVariant } from './products-api';
import { Detached } from './Detached';
import { VariantDialog } from './VariantDialog';
import { deleteBlock, variantIfMatch } from './variant-form';
import styles from '../Admin.module.css';
import local from './Products.module.css';

export interface VariantsSectionProps {
  product: ProductDto;
  /** Every attribute; axis ones (`isVariantAxis`) feed the dialog and the chips. */
  attributes: readonly AttributeDto[];
  canWrite: boolean;
  canReadInventory: boolean;
  canAdjust: boolean;
  /** Reloads the product aggregate (its version and variant set changed). */
  onChanged: () => Promise<void>;
}

/** Editor section 5: variants table (cards on phones) with add, edit and delete dialogs. */
export function VariantsSection(props: VariantsSectionProps) {
  const { product, attributes, canWrite, canReadInventory, canAdjust, onChanged } = props;
  const t = useTranslations('admin.catalog.products.variants');
  const c = useTranslations('admin.common');
  const stepUp = useStepUp();

  const [editing, setEditing] = useState<VariantDto | 'new' | null>(null);
  const [deleting, setDeleting] = useState<VariantDto | null>(null);
  const [deleteFailure, setDeleteFailure] = useState<AdminFailure | null>(null);
  const [staleDelete, setStaleDelete] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const addButton = useRef<HTMLButtonElement>(null);

  const axes = attributes.filter((a) => a.isVariantAxis);
  const variants = [...product.variants].sort(
    (a, b) => a.position - b.position || a.sku.localeCompare(b.sku),
  );
  const axisText = (variant: VariantDto) =>
    Object.entries(variant.axisValues).flatMap(([attributeId, optionId]) => {
      const attribute = attributes.find((a) => a.id === attributeId);
      const option = attribute?.options.find((o) => o.id === optionId);
      return attribute && option
        ? [
            {
              key: attributeId,
              text: `${attribute.translations.az?.name ?? attribute.code}: ${option.translations.az?.label ?? option.code}`,
            },
          ]
        : [];
    });

  function closeDelete() {
    setDeleting(null);
    setDeleteFailure(null);
    setStaleDelete(false);
  }

  async function confirmDelete(deactivate: boolean) {
    if (deleting === null || busy) return;
    setBusy(true);
    setDeleteFailure(null);
    setStaleDelete(false);
    const variant = deleting;
    const version = variantIfMatch('delete', product, variant);
    const result = await stepUp(() =>
      deactivate
        ? patchVariant(product.id, variant.id, version, { status: 'inactive' })
        : deleteVariant(product.id, variant.id, version),
    );
    if (result.ok) {
      await onChanged();
      setBusy(false);
      closeDelete();
      setNote(
        deactivate ? t('deactivated', { sku: variant.sku }) : t('deleted', { sku: variant.sku }),
      );
      // The row is gone, so focus goes to the add button.
      if (!deactivate) requestAnimationFrame(() => addButton.current?.focus());
      return;
    }
    setBusy(false);
    if (failureKind(result) === 'version') {
      await onChanged();
      setStaleDelete(true);
      return;
    }
    setDeleteFailure(result);
  }

  const block = deleteFailure === null ? null : deleteBlock(deleteFailure);

  return (
    <>
      {note && (
        <p role="status" className={styles.hint}>
          {note}
        </p>
      )}
      {canWrite && (
        <div className={styles.actions}>
          <button
            ref={addButton}
            type="button"
            className={`${styles.button} ${styles.primary}`}
            onClick={() => {
              setNote(null);
              setEditing('new');
            }}
          >
            {t('add')}
          </button>
        </div>
      )}

      {variants.length === 0 ? (
        <div className={styles.notice}>
          <p className={styles.emptyTitle}>{t('empty')}</p>
          <p>{t('emptyHint')}</p>
        </div>
      ) : (
        <div
          className={`${styles.scroll} ${local.scrollBox}`}
          role="region"
          aria-label={t('tableLabel')}
          tabIndex={0}
        >
          <table className={`${styles.table} ${styles.stackTable} ${local.variantsTable}`}>
            <caption className={styles.srOnly}>{t('tableLabel')}</caption>
            <thead>
              <tr>
                <th scope="col">{t('colSku')}</th>
                <th scope="col">{t('colAxes')}</th>
                <th scope="col">{t('colPrice')}</th>
                <th scope="col">{t('colWeight')}</th>
                <th scope="col">{t('colStatus')}</th>
                <th scope="col">{t('colStock')}</th>
                {canWrite && <th scope="col">{t('colActions')}</th>}
              </tr>
            </thead>
            <tbody>
              {variants.map((variant) => (
                <tr key={variant.id}>
                  <th scope="row" data-label={t('colSku')} className={styles.mono}>
                    {variant.sku}
                  </th>
                  <td data-label={t('colAxes')}>
                    <span className={styles.chipRow}>
                      {axisText(variant).map((axis) => (
                        <span key={axis.key} className={styles.chip}>
                          {axis.text}
                        </span>
                      ))}
                    </span>
                  </td>
                  <td data-label={t('colPrice')}>
                    {formatMinor(variant.priceMinor)}
                    {variant.compareAtMinor !== null && (
                      <span className={local.compareAt}>
                        {' '}
                        {t('before')} <s>{formatMinor(variant.compareAtMinor)}</s>
                      </span>
                    )}
                  </td>
                  <td data-label={t('colWeight')}>
                    {variant.weightG === null ? '-' : t('grams', { value: variant.weightG })}
                  </td>
                  <td data-label={t('colStatus')}>
                    <span className={styles.chip}>
                      {variant.status === 'active' ? t('statusActive') : t('statusInactive')}
                    </span>
                  </td>
                  <td data-label={t('colStock')}>
                    {variant.inventory === null ? (
                      t('noStock')
                    ) : (
                      <>
                        {t('available', { count: variant.inventory.available })}
                        <span className={styles.hint}>
                          {' '}
                          {t('stockDetail', {
                            onHand: variant.inventory.onHand,
                            reserved: variant.inventory.reserved,
                          })}
                        </span>
                      </>
                    )}
                    {canReadInventory && variant.inventory !== null && (
                      <>
                        {' '}
                        <Link href={`/admin/stok?q=${encodeURIComponent(variant.sku)}`}>
                          {t('viewStock')}
                          <span className={styles.srOnly}> {variant.sku}</span>
                        </Link>
                      </>
                    )}
                  </td>
                  {canWrite && (
                    <td data-label={t('colActions')}>
                      <div
                        className={styles.rowActions}
                        role="group"
                        aria-label={t('rowActions', { sku: variant.sku })}
                      >
                        <button
                          type="button"
                          className={styles.rowButton}
                          onClick={() => {
                            setNote(null);
                            setEditing(variant);
                          }}
                        >
                          {t('edit')}
                        </button>
                        <button
                          type="button"
                          className={styles.rowButton}
                          onClick={() => {
                            setNote(null);
                            setDeleting(variant);
                          }}
                        >
                          {t('delete')}
                        </button>
                      </div>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Detached>
        <VariantDialog
          open={editing !== null}
          product={product}
          variant={editing === 'new' ? null : editing}
          axes={axes}
          canAdjust={canAdjust}
          onClose={() => setEditing(null)}
          onSaved={async (created) => {
            setEditing(null);
            await onChanged();
            setNote(created ? t('createdNote') : t('saved'));
          }}
          onDelete={(variant) => {
            setEditing(null);
            setDeleting(variant);
          }}
        />

        <AdminDialog
          open={deleting !== null}
          title={t('deleteTitle')}
          onClose={closeDelete}
          onCancelRequest={closeDelete}
        >
          {deleting && (
            <div className={styles.dialogBody}>
              <p>{t('deleteBody', { sku: deleting.sku })}</p>
              {staleDelete && (
                <p role="alert" className={styles.error}>
                  {t('deleteStale')}
                </p>
              )}
              {deleteFailure && (
                <p role="alert" className={styles.error}>
                  {block === 'lastVariant' ? (
                    t('deleteLast')
                  ) : block === 'inUse' ? (
                    t('deleteInUse')
                  ) : (
                    <FailureText failure={deleteFailure} />
                  )}
                </p>
              )}
              <div className={styles.dialogActions}>
                <button
                  data-autofocus
                  type="button"
                  className={styles.button}
                  onClick={closeDelete}
                >
                  {c('cancel')}
                </button>
                {block === 'inUse' && deleting.status === 'active' && (
                  <button
                    type="button"
                    className={styles.button}
                    disabled={busy}
                    onClick={() => void confirmDelete(true)}
                  >
                    {t('deactivate')}
                  </button>
                )}
                <button
                  type="button"
                  className={`${styles.button} ${styles.danger}`}
                  disabled={busy}
                  aria-busy={busy || undefined}
                  onClick={() => void confirmDelete(false)}
                >
                  {t('delete')}
                </button>
              </div>
            </div>
          )}
        </AdminDialog>
      </Detached>
    </>
  );
}
