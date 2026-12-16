import 'server-only';

/** Payment provider abstraction (ADR-006, overview.md section 6). */

export interface CreatePaymentInput {
  readonly paymentId: string;
  readonly orderNumber: string;
  readonly amountMinor: number;
  readonly currency: 'AZN';
  readonly description: string;
  readonly returnUrl: string;
  readonly callbackUrl: string;
  readonly customer: { readonly email?: string; readonly phone?: string };
  /** Same key, same payment: a repeated call returns the same reference and redirect. */
  readonly idempotencyKey: string;
}

export type ProviderEventStatus = 'authorized' | 'paid' | 'failed' | 'cancelled' | 'refunded';

export interface ProviderEvent {
  readonly eventId: string;
  readonly providerRef: string;
  /** Our payment id, when the provider echoes it. */
  readonly paymentId?: string | undefined;
  readonly status: ProviderEventStatus;
  /** Payment amount; for `refunded`, the amount refunded by this event. */
  readonly amountMinor: number;
  readonly currency: string;
  readonly occurredAt: Date;
  /** For `refunded`: the provider's reference of that refund (`RefundResult.providerRef`). */
  readonly refundRef?: string | undefined;
}

export interface ProviderPaymentStatus {
  readonly status: ProviderEventStatus | 'pending';
  readonly amountMinor: number;
  readonly currency: string;
  readonly occurredAt?: Date | undefined;
}

export interface RefundResult {
  readonly status: 'succeeded' | 'pending' | 'failed';
  readonly providerRef?: string;
}

export interface PaymentProvider {
  readonly id: string;
  /** Payments are flagged `is_test`. */
  readonly testMode: boolean;
  /** The only origins a `redirectUrl` may point to (SEC-21). */
  readonly redirectOrigins: readonly string[];
  createPayment(input: CreatePaymentInput): Promise<{ providerRef: string; redirectUrl: string }>;
  /** Throws `WebhookRejected` on a bad signature, stale timestamp or unreadable body. */
  verifyWebhook(req: { headers: Headers; rawBody: Uint8Array; now: Date }): Promise<ProviderEvent>;
  fetchStatus(providerRef: string): Promise<ProviderPaymentStatus>;
  refund?(input: {
    providerRef: string;
    amountMinor: number;
    idempotencyKey: string;
  }): Promise<RefundResult>;
}

export class WebhookRejected extends Error {
  constructor(readonly reason: 'signature' | 'timestamp' | 'body') {
    super('Webhook rejected.');
    this.name = 'WebhookRejected';
  }
}

/** SEC-69: every outbound provider call is bounded. */
export const PROVIDER_TIMEOUT_MS = 10_000;

export async function withTimeout<T>(work: Promise<T>, ms = PROVIDER_TIMEOUT_MS): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      work,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('payment provider timeout')), ms);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}
