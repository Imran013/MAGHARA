import type { Dispatch } from 'react';
import type { BuilderPackaging } from '@/contracts/box-builder';
import type { Locale } from '@/contracts/locales';
import type { Draft, DraftAction } from '@/lib/box-builder-ui/draft';
import type { MappedError } from '@/lib/box-builder-ui/errors';
import type { ValidationState } from '@/lib/box-builder-ui/use-validation';

/** Shared builder state handed to each step (the root owns it). */
export interface BuilderCtx {
  readonly locale: Locale;
  readonly draft: Draft;
  readonly dispatch: Dispatch<DraftAction>;
  readonly packaging: BuilderPackaging | null;
  readonly capacity: number;
  readonly used: number;
  readonly validation: ValidationState;
  /** Errors of the latest response, mapped to rows and fields. */
  readonly errors: readonly MappedError[];
  readonly fmt: (minor: number) => string;
  /** Polite one-shot announcement (add, remove, step). */
  readonly announce: (text: string) => void;
  readonly goToStep: (step: 1 | 2 | 3 | 4) => void;
  /** Shows the localized text of a mapped error. */
  readonly errorText: (e: MappedError) => string;
  readonly boxesHref: string;
}
