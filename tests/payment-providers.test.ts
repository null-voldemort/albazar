import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';

process.env.DB_PATH = path.join(os.tmpdir(), `albazar-providers-${process.pid}.db`);
const {
  MockWalletProvider, ProviderNotConfiguredError, getProvider, listProviders, registerProvider, assertValidCharge, getPaymentGatewayReadiness,
} = await import('../server/src/services/paymentProviders.ts');

const charge = {intentNumber: 'PAY-20261216-ABCD1234', amountMinor: 125000, currencyCode: 'BDT', returnUrl: 'https://shop.example/return'};

test('mock wallet charges are idempotent per intent and reject amount changes', async () => {
  const wallet = new MockWalletProvider();
  const first = await wallet.createCharge(charge);
  const second = await wallet.createCharge(charge);
  assert.equal(first.providerReference, second.providerReference);
  assert.match(first.providerReference, /^MW-[0-9A-F]{12}$/);
  await assert.rejects(wallet.createCharge({...charge, amountMinor: 1}), /different amount/);
});

test('charge validation rejects bad amounts, currencies, intents and insecure return URLs', async () => {
  const wallet = new MockWalletProvider();
  for (const amountMinor of [0, -5, 10.5, Number.NaN, Number.MAX_SAFE_INTEGER + 1]) {
    await assert.rejects(wallet.createCharge({...charge, amountMinor}), /positive integer/);
  }
  await assert.rejects(wallet.createCharge({...charge, currencyCode: 'USD'}), /does not support USD/);
  await assert.rejects(wallet.createCharge({...charge, intentNumber: 'x'}), /Invalid intent/);
  await assert.rejects(wallet.createCharge({...charge, returnUrl: 'http://evil.example/'}), /HTTPS/);
  await assert.rejects(wallet.createCharge({...charge, returnUrl: 'not a url'}), /absolute URL/);
  assert.doesNotThrow(() => assertValidCharge({...charge, returnUrl: 'http://localhost:3000/r'}, wallet));
});

test('callbacks verify the HMAC signature and reject tampering', () => {
  const wallet = new MockWalletProvider();
  const event = {eventId: 'evt_1', providerReference: 'MW-1', intentNumber: charge.intentNumber, status: 'succeeded' as const, amountMinor: 125000, currencyCode: 'BDT'};
  const {body, headers} = wallet.signEvent(event);
  const parsed = wallet.parseCallback(body, headers);
  assert.equal(parsed.providerCode, 'mock_wallet');
  assert.equal(parsed.status, 'succeeded');
  const tampered = Buffer.from(body.toString().replace('125000', '1'));
  assert.throws(() => wallet.parseCallback(tampered, headers), /Invalid callback signature/);
  assert.throws(() => wallet.parseCallback(body, {}), /Invalid callback signature/);
  assert.throws(() => wallet.parseCallback(body, {'x-mock-signature': 'abc'}), /Invalid callback signature/);
});

test('refunds are idempotent and positive-only', async () => {
  const wallet = new MockWalletProvider();
  const input = {providerReference: 'MW-1', amountMinor: 5000, currencyCode: 'BDT', idempotencyKey: 'refund-1'};
  const a = await wallet.refund(input);
  const b = await wallet.refund(input);
  assert.deepEqual(a, b);
  await assert.rejects(wallet.refund({...input, idempotencyKey: 'refund-2', amountMinor: 0}), /positive integer/);
});

test('bKash and Nagad placeholders fail closed with a 503 until a real adapter is registered', async () => {
  for (const code of ['bkash', 'nagad']) {
    const provider = getProvider(code);
    await assert.rejects(provider.createCharge(charge), (e: Error & {status?: number}) => e instanceof ProviderNotConfiguredError && e.status === 503);
    assert.throws(() => provider.parseCallback(Buffer.alloc(0), {}), ProviderNotConfiguredError);
  }
  assert.throws(() => getProvider('unknown'), ProviderNotConfiguredError);
  assert.ok(listProviders().some((p) => p.code === 'mock_wallet'));
  assert.throws(() => registerProvider({...getProvider('bkash'), code: 'Bad Code'} as never), /Invalid provider code/);
});


test('bKash and Nagad readiness fails closed without credentials and a native adapter', () => {
  const readiness = getPaymentGatewayReadiness();
  assert.deepEqual(readiness.map((gateway: any) => gateway.code), ['bkash', 'nagad']);
  for (const gateway of readiness) {
    assert.equal(gateway.checkoutAvailable, false);
    assert.equal(gateway.adapterImplemented, false);
    assert.equal(gateway.ready, false);
    assert.equal('appSecret' in gateway, false);
    assert.equal('merchantPrivateKey' in gateway, false);
  }
});
