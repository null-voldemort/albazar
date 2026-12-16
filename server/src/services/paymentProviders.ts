/**
 * Provider-agnostic mobile-wallet / gateway adapter layer.
 *
 * Nothing here talks to a real gateway. It defines the contract a real bKash / Nagad /
 * card adapter must satisfy, ships a deterministic mock for development and tests, and
 * registers fail-closed placeholders until a provider-native adapter is implemented.
 * Credentials alone never activate a gateway; a real adapter and verified callback
 * mapping are also required before the provider can be advertised at checkout.
 */
import crypto from 'crypto';
import {config} from '../config.ts';

export type ProviderChargeStatus = 'pending' | 'succeeded' | 'failed' | 'cancelled';

export interface CreateChargeInput {
  /** Our payment_intents.intent_number; also the idempotency key at the provider. */
  intentNumber: string;
  amountMinor: number;
  currencyCode: string;
  /** Where the provider sends the customer back after authorisation. */
  returnUrl: string;
  customerPhone?: string;
}

export interface CreateChargeResult {
  providerReference: string;
  status: ProviderChargeStatus;
  /** Hosted-checkout URL the customer must visit, when the provider uses redirects. */
  redirectUrl?: string;
}

export interface ProviderEvent {
  providerCode: string;
  /** Provider's unique event id, used for de-duplication. */
  eventId: string;
  providerReference: string;
  intentNumber: string;
  status: ProviderChargeStatus;
  amountMinor: number;
  currencyCode: string;
}

export interface RefundInput {
  providerReference: string;
  amountMinor: number;
  currencyCode: string;
  /** Stable key so a retried refund is never paid twice. */
  idempotencyKey: string;
}

export interface RefundResult {
  providerRefundReference: string;
  status: 'pending' | 'succeeded' | 'failed';
}

export interface PaymentProvider {
  readonly code: string;
  readonly displayName: string;
  readonly currencies: readonly string[];
  createCharge(input: CreateChargeInput): Promise<CreateChargeResult>;
  /** Verify authenticity of a raw callback body and normalise it. Must throw if untrusted. */
  parseCallback(rawBody: Buffer, headers: Record<string, string | undefined>): ProviderEvent;
  refund(input: RefundInput): Promise<RefundResult>;
}

export class ProviderNotConfiguredError extends Error {
  readonly status = 503;
  constructor(code: string) {
    super(`Payment provider "${code}" is not configured.`);
  }
}

export function assertValidCharge(input: CreateChargeInput, provider: Pick<PaymentProvider, 'currencies' | 'code'>): void {
  if (!Number.isSafeInteger(input.amountMinor) || input.amountMinor <= 0) {
    throw new RangeError('Charge amount must be a positive integer in minor units.');
  }
  if (!provider.currencies.includes(input.currencyCode)) {
    throw new RangeError(`Provider "${provider.code}" does not support ${input.currencyCode}.`);
  }
  if (!/^[A-Za-z0-9._-]{6,64}$/.test(input.intentNumber)) throw new TypeError('Invalid intent number.');
  let url: URL;
  try { url = new URL(input.returnUrl); } catch { throw new TypeError('returnUrl must be an absolute URL.'); }
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && url.hostname === 'localhost')) {
    throw new TypeError('returnUrl must use HTTPS.');
  }
}

/** Placeholder for a real gateway: every call fails with a clear 503 until implemented. */
export class NotConfiguredProvider implements PaymentProvider {
  readonly currencies = ['BDT'] as const;
  constructor(readonly code: string, readonly displayName: string) {}
  async createCharge(): Promise<CreateChargeResult> { throw new ProviderNotConfiguredError(this.code); }
  parseCallback(): ProviderEvent { throw new ProviderNotConfiguredError(this.code); }
  async refund(): Promise<RefundResult> { throw new ProviderNotConfiguredError(this.code); }
}

/**
 * Deterministic in-memory wallet for development and tests. Refuses to run in production
 * so it can never be mistaken for a real payment path.
 */
export class MockWalletProvider implements PaymentProvider {
  readonly code = 'mock_wallet';
  readonly displayName = 'Mock Wallet (development only)';
  readonly currencies = ['BDT'] as const;
  private readonly charges = new Map<string, CreateChargeResult & {intentNumber: string; amountMinor: number}>();
  private readonly refunds = new Map<string, RefundResult>();

  constructor(private readonly secret = 'mock-wallet-secret-for-tests-only-0000') {
    if (config.isProd) throw new Error('MockWalletProvider must not be used in production.');
  }

  async createCharge(input: CreateChargeInput): Promise<CreateChargeResult> {
    assertValidCharge(input, this);
    const existing = this.charges.get(input.intentNumber);
    if (existing) {
      if (existing.amountMinor !== input.amountMinor) throw new Error('Intent already charged with a different amount.');
      return {providerReference: existing.providerReference, status: existing.status, redirectUrl: existing.redirectUrl};
    }
    const providerReference = `MW-${crypto.createHash('sha256').update(input.intentNumber).digest('hex').slice(0, 12).toUpperCase()}`;
    const result = {providerReference, status: 'pending' as const, redirectUrl: `https://mock-wallet.invalid/pay/${providerReference}`};
    this.charges.set(input.intentNumber, {...result, intentNumber: input.intentNumber, amountMinor: input.amountMinor});
    return result;
  }

  /** Test helper: build a signed callback body exactly as parseCallback expects it. */
  signEvent(event: Omit<ProviderEvent, 'providerCode'>): {body: Buffer; headers: Record<string, string>} {
    const body = Buffer.from(JSON.stringify(event));
    return {body, headers: {'x-mock-signature': this.sign(body)}};
  }

  parseCallback(rawBody: Buffer, headers: Record<string, string | undefined>): ProviderEvent {
    const given = headers['x-mock-signature'] || '';
    const expected = this.sign(rawBody);
    const a = Buffer.from(given);
    const b = Buffer.from(expected);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) throw new Error('Invalid callback signature.');
    const parsed = JSON.parse(rawBody.toString('utf8')) as Omit<ProviderEvent, 'providerCode'>;
    return {...parsed, providerCode: this.code};
  }

  async refund(input: RefundInput): Promise<RefundResult> {
    const prior = this.refunds.get(input.idempotencyKey);
    if (prior) return prior;
    if (!Number.isSafeInteger(input.amountMinor) || input.amountMinor <= 0) throw new RangeError('Refund amount must be a positive integer.');
    const result: RefundResult = {
      providerRefundReference: `MR-${crypto.createHash('sha256').update(input.idempotencyKey).digest('hex').slice(0, 12).toUpperCase()}`,
      status: 'succeeded',
    };
    this.refunds.set(input.idempotencyKey, result);
    return result;
  }

  private sign(body: Buffer): string {
    return crypto.createHmac('sha256', this.secret).update(body).digest('hex');
  }
}

const registry = new Map<string, PaymentProvider>();

export function registerProvider(provider: PaymentProvider): void {
  if (!/^[a-z][a-z0-9_]{1,31}$/.test(provider.code)) throw new TypeError('Invalid provider code.');
  registry.set(provider.code, provider);
}

export function getProvider(code: string): PaymentProvider {
  const provider = registry.get(code);
  if (!provider) throw new ProviderNotConfiguredError(code);
  return provider;
}

export function listProviders(): Array<{code: string; displayName: string}> {
  return [...registry.values()].map(({code, displayName}) => ({code, displayName}));
}

/** Safe operational summary: never returns credential values or private keys. */
export function getPaymentGatewayReadiness() {
  const configured = (values: string[]) => values.every((value) => Boolean(value));
  const bkash = config.paymentGateways.bkash;
  const nagad = config.paymentGateways.nagad;
  // The provider adapter contract exists, but Al Bazar's current checkout/payment-intent
  // schema is still limited to Bank Transfer. Keep this false until a real wallet flow,
  // callback route and ledger settlement path are implemented and verified end-to-end.
  const checkoutFlowIntegrated = false;
  const entries = [
    {
      code: 'bkash', displayName: 'bKash', requestedEnabled: bkash.requestedEnabled,
      credentialsConfigured: configured([bkash.baseUrl, bkash.appKey, bkash.appSecret, bkash.username, bkash.password, bkash.callbackUrl]),
    },
    {
      code: 'nagad', displayName: 'Nagad', requestedEnabled: nagad.requestedEnabled,
      credentialsConfigured: configured([nagad.baseUrl, nagad.merchantId, nagad.merchantPrivateKey, nagad.pgPublicKey, nagad.callbackUrl]),
    },
  ] as const;
  return entries.map((entry) => {
    const provider = registry.get(entry.code);
    const adapterImplemented = Boolean(provider && !(provider instanceof NotConfiguredProvider));
    const ready = entry.requestedEnabled && entry.credentialsConfigured && adapterImplemented && checkoutFlowIntegrated;
    return {
      code: entry.code,
      displayName: entry.displayName,
      requestedEnabled: entry.requestedEnabled,
      credentialsConfigured: entry.credentialsConfigured,
      adapterImplemented,
      checkoutFlowIntegrated,
      ready,
      checkoutAvailable: ready,
      state: ready ? 'ready' : !entry.requestedEnabled ? 'disabled'
        : !entry.credentialsConfigured ? 'credentials_incomplete'
        : !adapterImplemented ? 'adapter_required' : 'checkout_integration_required',
    };
  });
}

/** Real adapters replace these placeholders by calling registerProvider() with the same code. */
registerProvider(new NotConfiguredProvider('bkash', 'bKash'));
registerProvider(new NotConfiguredProvider('nagad', 'Nagad'));
if (!config.isProd) registerProvider(new MockWalletProvider());
