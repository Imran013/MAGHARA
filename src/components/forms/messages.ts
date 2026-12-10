import type az from '@/messages/az.json';
import type { Failure } from './api';

/** Every key of the `forms` message namespace. */
export type FormKey = keyof typeof az.forms;

/** Translator shape shared by next-intl's `useTranslations` (namespace `forms`). */
export type Translate = (key: FormKey, values?: Record<string, string | number>) => string;

const PASSWORD_FIELDS = new Set(['password', 'newPassword']);

/**
 * Message key (namespace `forms`) for a field problem. `code` is a local contract issue or a server
 * problem `errors[].code`; the server's own `message` text is never shown.
 */
export function fieldMessageKey(field: string, code: string): FormKey {
  if (PASSWORD_FIELDS.has(field)) {
    if (code === 'too_short') return 'passwordShort';
    if (code === 'too_long') return 'passwordLong';
    if (code === 'context_word') return 'passwordContext';
    if (code === 'too_common') return 'passwordCommon';
  }
  if (code === 'too_long' && field === 'fullName') return 'nameLong';
  if (code === 'invalid_characters') return 'nameChars';
  if (field === 'email') return 'email';
  if (field === 'phone') return 'phone';
  if (field === 'termsAccepted') return 'terms';
  if (code === 'too_small') return 'required';
  return 'invalid';
}

/** Form-level text for a failure that is not tied to one field. Field failures use `fieldMessageKey`. */
export function failureMessage(failure: Failure, t: Translate): string {
  switch (failure.kind) {
    case 'rate':
      return failure.minutes === undefined
        ? t('rateLimited')
        : t('rateLimitedMinutes', { minutes: failure.minutes });
    case 'network':
      return t('networkError');
    default:
      return t('serverError');
  }
}
