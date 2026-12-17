'use client';
import { useTranslations } from 'next-intl';
import { useCallback, useEffect, useState } from 'react';
import type { CustomerAddress } from '@/contracts/account';
import { failureMessage } from '@/components/forms/messages';
import { AddressForm } from './AddressForm';
import { accountRequest, type AccountResult } from './request';
import styles from './Account.module.css';

export const MAX_ADDRESSES = 10;
const PATH = '/api/v1/account/addresses';

export function AddressBook({ onSignedOut }: { onSignedOut: () => void }) {
  const t = useTranslations('auth.account.addresses');
  const tf = useTranslations('forms');
  const [items, setItems] = useState<CustomerAddress[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  const [problem, setProblem] = useState('');
  /** `'new'`, an address id, or closed. */
  const [editing, setEditing] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  /** DOM id to focus after the next render (the control that was focused is gone). */
  const [focusId, setFocusId] = useState<string | null>(null);

  const load = useCallback(async () => {
    const result = await accountRequest<{ items: CustomerAddress[] }>('GET', PATH);
    if (result.ok) {
      setItems(result.data.items);
      setLoadError(null);
    } else if (result.failure.kind === 'unauthenticated') onSignedOut();
    else setLoadError(failureMessage(result.failure, tf));
  }, [onSignedOut, tf]);

  useEffect(() => {
    void Promise.resolve().then(load);
  }, [load]);

  useEffect(() => {
    if (focusId === null) return;
    const target = document.getElementById(focusId) as HTMLButtonElement | null;
    if (!target || target.disabled) return;
    target.focus();
    setFocusId(null);
  }, [focusId, items, editing, confirming, busy]);

  function reset() {
    setNotice('');
    setProblem('');
    setConfirming(null);
  }

  function open(id: string) {
    reset();
    setEditing(id);
  }

  /** Closes the editor/confirmation, shows the outcome and re-reads the list. */
  async function settle(outcome: { notice?: string; problem?: string }, focus: string) {
    setEditing(null);
    setConfirming(null);
    setNotice(outcome.notice ?? '');
    setProblem(outcome.problem ?? '');
    await load();
    setFocusId(focus);
  }

  async function act(run: () => Promise<AccountResult<unknown>>, done: string, focus: string) {
    reset();
    setBusy(true);
    const result = await run();
    if (result.ok) await settle({ notice: done }, 'addresses-title');
    else if (result.failure.kind === 'unauthenticated') onSignedOut();
    else if (result.status === 404) await settle({ problem: t('gone') }, 'addresses-title');
    else {
      setProblem(failureMessage(result.failure, tf));
      setFocusId(focus);
    }
    setBusy(false);
  }

  const full = items !== null && items.length >= MAX_ADDRESSES;

  const editor = (address: CustomerAddress | null) => {
    const trigger = address ? `edit-${address.id}` : 'address-add';
    return (
      <AddressForm
        address={address}
        onDone={() => void settle({ notice: t('saved') }, 'addresses-title')}
        onCancel={() => {
          setEditing(null);
          setFocusId(trigger);
        }}
        onGone={() => void settle({ problem: t('gone') }, 'addresses-title')}
        onLimit={() =>
          void settle({ problem: t('limit', { max: MAX_ADDRESSES }) }, 'addresses-title')
        }
        onUncertain={() => void load()}
        onSignedOut={onSignedOut}
      />
    );
  };

  return (
    <section className={styles.section} aria-labelledby="addresses-title">
      <h2 id="addresses-title" tabIndex={-1}>
        {t('title')}
      </h2>
      <p role="status" className={styles.success}>
        {notice}
      </p>
      {problem ? (
        <p role="alert" className={styles.failure}>
          {problem}
        </p>
      ) : null}
      {loadError !== null ? (
        <div className={styles.stack}>
          <p role="alert" className={styles.failure}>
            {loadError}
          </p>
          <button type="button" className={styles.secondary} onClick={() => void load()}>
            {t('retry')}
          </button>
        </div>
      ) : items === null ? (
        <p aria-busy="true" className={styles.muted}>
          {t('loading')}
        </p>
      ) : (
        <>
          {items.length === 0 && editing === null ? (
            <p className={styles.muted}>{t('empty')}</p>
          ) : null}
          <ul className={styles.list}>
            {items.map((a) => {
              if (editing === a.id) return <li key={a.id}>{editor(a)}</li>;
              const headingId = `address-${a.id}-title`;
              const button = (
                id: string,
                label: string,
                onClick: () => void,
                className = styles.secondary,
              ) => (
                <button
                  type="button"
                  id={id}
                  className={className}
                  disabled={busy}
                  aria-describedby={headingId}
                  onClick={onClick}
                >
                  {label}
                </button>
              );
              return (
                <li key={a.id} className={styles.card}>
                  <h3 id={headingId}>{a.label ?? a.recipientName}</h3>
                  {a.isDefault ? <p className={styles.badge}>{t('default')}</p> : null}
                  <address className={styles.address}>
                    <span>{a.recipientName}</span>
                    <span>{a.phone}</span>
                    <span>{[a.city, a.district].filter(Boolean).join(', ')}</span>
                    <span>
                      {[
                        a.streetLine,
                        a.building && `${t('fields.building')}: ${a.building}`,
                        a.apartment && `${t('fields.apartment')}: ${a.apartment}`,
                      ]
                        .filter(Boolean)
                        .join(', ')}
                    </span>
                    {a.notes ? <span>{a.notes}</span> : null}
                  </address>
                  {confirming === a.id ? (
                    <div className={styles.stack} role="group" aria-labelledby={`ask-${a.id}`}>
                      <p id={`ask-${a.id}`}>{t('confirmDelete')}</p>
                      <div className={styles.actions}>
                        {button(
                          `confirm-${a.id}`,
                          t('confirm'),
                          () =>
                            void act(
                              () => accountRequest('DELETE', `${PATH}/${a.id}`),
                              t('deleted'),
                              `delete-${a.id}`,
                            ),
                          styles.danger,
                        )}
                        {button(`keep-${a.id}`, t('cancel'), () => {
                          setConfirming(null);
                          setFocusId(`delete-${a.id}`);
                        })}
                      </div>
                    </div>
                  ) : (
                    <div className={styles.actions}>
                      {button(`edit-${a.id}`, t('edit'), () => open(a.id))}
                      {button(`delete-${a.id}`, t('delete'), () => {
                        reset();
                        setConfirming(a.id);
                        setFocusId(`keep-${a.id}`);
                      })}
                      {a.isDefault
                        ? null
                        : button(
                            `default-${a.id}`,
                            t('setDefault'),
                            () =>
                              void act(
                                () =>
                                  accountRequest('PATCH', `${PATH}/${a.id}`, { isDefault: true }),
                                t('defaultSet'),
                                `default-${a.id}`,
                              ),
                          )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
          {editing === 'new' ? (
            editor(null)
          ) : full ? (
            <p className={styles.muted}>{t('limit', { max: MAX_ADDRESSES })}</p>
          ) : (
            <button
              type="button"
              id="address-add"
              className={styles.secondary}
              onClick={() => open('new')}
            >
              {t('add')}
            </button>
          )}
        </>
      )}
    </section>
  );
}
