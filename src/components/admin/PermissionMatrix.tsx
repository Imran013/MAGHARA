'use client';
import { useTranslations } from 'next-intl';
import { useEffect, useRef } from 'react';
import type az from '@/messages/az.json';
import {
  buildMatrix,
  groupCodes,
  splitCode,
  type PermissionMatrix as Matrix,
} from './permission-matrix';
import styles from './Admin.module.css';

type AreaMessageKey = `areas.${keyof typeof az.admin.roles.areas}`;
type ActionMessageKey = `actions.${keyof typeof az.admin.roles.actions}`;

/** Select-all checkbox that shows the mixed state when only part of its group is selected. */
function GroupCheckbox({
  label,
  checked,
  partial,
  disabled,
  onChange,
}: {
  label: string;
  checked: boolean;
  partial: boolean;
  disabled: boolean;
  onChange: (on: boolean) => void;
}) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = partial && !checked;
  }, [partial, checked]);
  return (
    <input
      ref={ref}
      type="checkbox"
      aria-label={label}
      checked={checked}
      disabled={disabled}
      onChange={(e) => onChange(e.target.checked)}
    />
  );
}

/**
 * Role permission matrix: rows are areas, columns are actions. Each cell is a checkbox labelled
 * "{area}: {action}"; row and column headers hold select-all checkboxes. Cells without a catalog
 * permission are empty. Dependent permissions are handled by the caller through `onChange`.
 */
export function PermissionMatrix({
  catalog,
  selected,
  disabled,
  onChange,
}: {
  catalog: readonly string[];
  selected: ReadonlySet<string>;
  disabled: boolean;
  /** Called once per user action with every code it touches (a single cell or a whole row/column). */
  onChange: (codes: readonly string[], on: boolean) => void;
}) {
  const t = useTranslations('admin.roles');
  const matrix: Matrix = buildMatrix(catalog);
  const codes = matrix.codes;
  // Unknown codes fall back to the raw code so a new catalog entry is still usable before its text ships.
  const areaName = (area: string) => {
    const key = `areas.${area}` as AreaMessageKey;
    return t.has(key) ? t(key) : area;
  };
  const actionName = (action: string) => {
    const key = `actions.${action}` as ActionMessageKey;
    return t.has(key) ? t(key) : action;
  };

  const groupState = (group: string[]) => {
    const on = group.filter((code) => selected.has(code)).length;
    return { checked: group.length > 0 && on === group.length, partial: on > 0 };
  };

  return (
    <div className={styles.scroll} role="region" aria-label={t('matrixScroll')} tabIndex={0}>
      <table className={`${styles.table} ${styles.matrixTable}`}>
        <caption className={styles.srOnly}>{t('matrixLabel')}</caption>
        <thead>
          <tr>
            <th scope="col">{t('area')}</th>
            {matrix.actions.map((action) => {
              const group = groupCodes(codes, undefined, action);
              if (group.length === 0) return <th key={action} scope="col" />;
              const state = groupState(group);
              return (
                <th key={action} scope="col" className={styles.matrixCell}>
                  <span className={styles.matrixHead}>
                    <GroupCheckbox
                      label={t('allInColumn', { action: actionName(action) })}
                      checked={state.checked}
                      partial={state.partial}
                      disabled={disabled}
                      onChange={(on) => onChange(group, on)}
                    />{' '}
                    {actionName(action)}
                  </span>
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {matrix.areas.map((area) => {
            const row = groupCodes(codes, area);
            const state = groupState(row);
            return (
              <tr key={area}>
                <th scope="row">
                  <span className={styles.matrixHead}>
                    <GroupCheckbox
                      label={t('allInRow', { area: areaName(area) })}
                      checked={state.checked}
                      partial={state.partial}
                      disabled={disabled}
                      onChange={(on) => onChange(row, on)}
                    />{' '}
                    {areaName(area)}
                  </span>
                </th>
                {matrix.actions.map((action) => {
                  const code = `${area}.${action}`;
                  if (!codes.has(code)) return <td key={action} />;
                  return (
                    <td key={action} className={styles.matrixCell}>
                      <input
                        type="checkbox"
                        aria-label={t('cell', {
                          area: areaName(splitCode(code).area),
                          action: actionName(action),
                        })}
                        checked={selected.has(code)}
                        disabled={disabled}
                        onChange={(e) => onChange([code], e.target.checked)}
                      />
                    </td>
                  );
                })}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
