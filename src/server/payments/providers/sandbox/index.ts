import 'server-only';
import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import type { SandboxDecision } from '@/contracts/payments';
import {
  WebhookRejected,
  type PaymentProvider,
  type ProviderEventStatus,
  type ProviderPaymentStatus,
} from '../../provider';

export const SANDBOX_SIGNATURE_HEADER = 'x-sandbox-signature';
export const SANDBOX_TIMESTAMP_HEADER = 'x-sandbox-timestamp';
const MAX_SKEW_MS = 5 * 60 * 1000;
const DECIDED = { approve: 'paid', decline: 'failed', cancel: 'cancelled' } as const;

const eventBody = z.strictObject({
  eventId: z.string().min(1).max(200),
  providerRef: z.string().min(1).max(200),
  paymentId: z.uuid().optional(),
  status: z.enum(['authorized', 'paid', 'failed', 'cancelled', 'refunded']),
  amountMinor: z.int().min(0).max(1_000_000_000_000),
  currency: z.string().length(3),
  occurredAt: z.iso.datetime(),
  refundRef: z.string().min(1).max(200).optional(),
});

export interface SandboxEvent {
  readonly providerRef: string;
  readonly paymentId?: string;
  readonly status: ProviderEventStatus;
  readonly amountMinor: number;
  readonly currency?: string;
  readonly occurredAt: Date;
  readonly eventId?: string;
  readonly refundRef?: string;
}

export interface SandboxProvider extends PaymentProvider {
  /** Builds a delivery exactly as the webhook receives it, signed at `signedAt`. */
  sign(event: SandboxEvent, signedAt: Date): { headers: Headers; rawBody: Uint8Array };
  /** The tester's choice. `timeout` sends nothing. */
  decide(
    payment: { providerRef: string; paymentId: string; amountMinor: number },
    decision: SandboxDecision,
    now: Date,
  ): { headers: Headers; rawBody: Uint8Array } | null;
}

export function createSandboxProvider(options: {
  secret: Uint8Array;
  appOrigin: string;
}): SandboxProvider {
  // ponytail: provider-side state lives in memory; after a restart a payment reads `pending`.
  const states = new Map<string, ProviderPaymentStatus>();
  const mac = (timestamp: string, body: Uint8Array) =>
    createHmac('sha256', options.secret).update(`${timestamp}.`).update(body).digest();

  const sign: SandboxProvider['sign'] = (event, signedAt) => {
    const rawBody = new TextEncoder().encode(
      JSON.stringify({
        ...event,
        eventId: event.eventId ?? `sbx_evt_${randomUUID()}`,
        currency: event.currency ?? 'AZN',
        occurredAt: event.occurredAt.toISOString(),
      }),
    );
    const timestamp = String(Math.floor(signedAt.getTime() / 1000));
    const headers = new Headers({
      'content-type': 'application/json',
      [SANDBOX_TIMESTAMP_HEADER]: timestamp,
      [SANDBOX_SIGNATURE_HEADER]: mac(timestamp, rawBody).toString('hex'),
    });
    return { headers, rawBody };
  };

  return {
    id: 'sandbox',
    testMode: true,
    redirectOrigins: [options.appOrigin],
    createPayment: ({ paymentId }) =>
      Promise.resolve({
        providerRef: `sbx_${paymentId}`,
        redirectUrl: `${options.appOrigin}/odenis/sandbox/${paymentId}`,
      }),
    verifyWebhook: async ({ headers, rawBody, now }) => {
      const timestamp = headers.get(SANDBOX_TIMESTAMP_HEADER) ?? '';
      const signature = headers.get(SANDBOX_SIGNATURE_HEADER) ?? '';
      if (!/^\d{1,12}$/.test(timestamp) || !/^[0-9a-f]{64}$/.test(signature)) {
        throw new WebhookRejected('signature');
      }
      if (!timingSafeEqual(mac(timestamp, rawBody), Buffer.from(signature, 'hex'))) {
        throw new WebhookRejected('signature');
      }
      if (Math.abs(now.getTime() - Number(timestamp) * 1000) > MAX_SKEW_MS) {
        throw new WebhookRejected('timestamp');
      }
      let parsed: unknown;
      try {
        parsed = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(rawBody));
      } catch {
        throw new WebhookRejected('body');
      }
      const body = eventBody.safeParse(parsed);
      if (!body.success) throw new WebhookRejected('body');
      return { ...body.data, occurredAt: new Date(body.data.occurredAt) };
    },
    fetchStatus: (providerRef) =>
      Promise.resolve(
        states.get(providerRef) ?? { status: 'pending', amountMinor: 0, currency: 'AZN' },
      ),
    refund: ({ idempotencyKey }) =>
      Promise.resolve({ status: 'succeeded', providerRef: `sbx_rf_${idempotencyKey}` }),
    sign,
    decide: (payment, decision, now) => {
      if (decision === 'timeout') return null;
      const state = {
        status: DECIDED[decision],
        amountMinor: payment.amountMinor,
        currency: 'AZN',
        occurredAt: now,
      };
      states.set(payment.providerRef, state);
      return sign(
        { ...state, providerRef: payment.providerRef, paymentId: payment.paymentId },
        now,
      );
    },
  };
}
