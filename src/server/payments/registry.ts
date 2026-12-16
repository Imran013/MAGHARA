import 'server-only';
import { decodeSecretKey, getConfig, isSandboxPaymentsEnabled, type Config } from '../config';
import type { PaymentProvider } from './provider';
import { createSandboxProvider, type SandboxProvider } from './providers/sandbox';

export interface PaymentRuntime {
  readonly provider: PaymentProvider;
  /** `APP_ORIGIN`: base of `returnUrl` and `callbackUrl` (SEC-69). */
  readonly appOrigin: string;
  /** Set only while the sandbox is the enabled provider; gates every sandbox surface. */
  readonly sandbox?: SandboxProvider | undefined;
}

type RuntimeConfig = Pick<
  Config,
  'APP_ENV' | 'APP_ORIGIN' | 'PAYMENT_PROVIDER' | 'SANDBOX_WEBHOOK_SECRET'
>;

/** Adapters are registered here. An unknown or disallowed provider throws (S6.1, SEC-05). */
export function createPaymentRuntime(config: RuntimeConfig): PaymentRuntime {
  if (config.PAYMENT_PROVIDER === 'sandbox' && isSandboxPaymentsEnabled(config)) {
    const secret = decodeSecretKey(config.SANDBOX_WEBHOOK_SECRET);
    if (!secret) throw new Error('SANDBOX_WEBHOOK_SECRET is not usable.');
    const sandbox = createSandboxProvider({ secret, appOrigin: config.APP_ORIGIN });
    return { provider: sandbox, sandbox, appOrigin: config.APP_ORIGIN };
  }
  throw new Error(`PAYMENT_PROVIDER "${config.PAYMENT_PROVIDER}" is not available.`);
}

let cached: PaymentRuntime | undefined;

export function getPaymentRuntime(): PaymentRuntime {
  cached ??= createPaymentRuntime(getConfig());
  return cached;
}
