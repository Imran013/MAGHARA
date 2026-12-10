'use client';
import { useCallback, useState } from 'react';
import { failureMessage, type FormKey, type Translate } from './messages';
import type { Failure } from './api';
import type { FieldErrors } from './validate';

interface State {
  fields: FieldErrors;
  form: string | null;
  attempt: number;
}

/** Field + form-level errors plus the `attempt` counter that triggers focus management. */
export function useFormErrors(t: Translate) {
  const [state, setState] = useState<State>({ fields: {}, form: null, attempt: 0 });
  const fail = useCallback(
    (fields: FieldErrors, form: string | null = null) =>
      setState((s) => ({ fields, form, attempt: s.attempt + 1 })),
    [],
  );
  const clear = useCallback(() => setState((s) => ({ ...s, fields: {}, form: null })), []);
  /** Field-keyed failures from the server map to field messages; the rest become one form message. */
  const failWith = useCallback(
    (
      failure: Failure,
      opts: { fieldKey: (field: string, code: string) => FormKey; unauthenticated?: string },
    ) => {
      if (failure.kind === 'field') {
        const fields: FieldErrors = {};
        for (const [field, code] of Object.entries(failure.fields)) {
          fields[field] = opts.fieldKey(field, code);
        }
        fail(fields);
      } else if (failure.kind === 'unauthenticated' && opts.unauthenticated) {
        fail({}, opts.unauthenticated);
      } else {
        fail({}, failureMessage(failure, t));
      }
    },
    [fail, t],
  );
  return { ...state, fail, clear, failWith };
}
