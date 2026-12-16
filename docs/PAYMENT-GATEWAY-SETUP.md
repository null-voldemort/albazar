# bKash and Nagad payment integration slots

Al Bazar now contains a **fail-closed integration shell** for bKash and Nagad. It reserves the server configuration names, reports readiness in the owner-only Integrations page, and defines the provider adapter contract. It does not contain either provider's actual payment implementation.

## Current checkout behavior

- Cash on Delivery and the existing Bank Transfer workflow remain unchanged.
- bKash and Nagad are not offered at checkout.
- Both gateway switches default to `false`.
- Adding credentials or changing a switch does not create a charge, accept a callback, or mark an order paid.
- The Integrations page can report `Disabled`, `Credentials incomplete`, or `Adapter required`. It should report `Ready for checkout` only after all server configuration is present and a tested provider-native adapter replaces the placeholder.

## Reserved server configuration

Add these variables to the private application environment (for example, the hosting control panel's Node.js application environment or the server's uncommitted `.env` file). Do not put them in frontend variables, public store settings, source code, screenshots, support tickets, or Git.

```dotenv
# Keep disabled until a provider-native adapter has been implemented and tested.
PAYMENT_BKASH_ENABLED=false
PAYMENT_BKASH_BASE_URL=
PAYMENT_BKASH_APP_KEY=
PAYMENT_BKASH_APP_SECRET=
PAYMENT_BKASH_USERNAME=
PAYMENT_BKASH_PASSWORD=
PAYMENT_BKASH_CALLBACK_URL=

PAYMENT_NAGAD_ENABLED=false
PAYMENT_NAGAD_BASE_URL=
PAYMENT_NAGAD_MERCHANT_ID=
PAYMENT_NAGAD_MERCHANT_PRIVATE_KEY=
PAYMENT_NAGAD_PG_PUBLIC_KEY=
PAYMENT_NAGAD_CALLBACK_URL=
```

Use only endpoints, keys, merchant identifiers and key formats issued in the merchant's official integration pack. Start with the provider's sandbox, not live credentials. The Nagad private key accepts PEM text; literal `\\n` sequences are converted to line breaks by the server config loader. Base and callback URLs must use HTTPS, without embedded credentials, query strings or fragments. Callback URLs should remain blank until the corresponding authenticated callback endpoint has been implemented.

After the actual adapter and callback route exist, populate the provider's fields, restart the server, and set the matching `PAYMENT_*_ENABLED=true`. The enable flag records an operator request; it is not a substitute for the adapter. With the current placeholder installed, the readiness page will continue to say **Adapter required**, and checkout remains unavailable.

## What remains before a real gateway can go live

A provider-specific implementation must be written against the current merchant documentation and sandbox. It must cover:

1. Official authentication and token renewal, with secrets kept server-side.
2. Initiate/create and execute/confirm operations, including provider return/redirect behavior.
3. Authenticated callbacks or status lookups; never trust a browser redirect as proof of payment.
4. Binding the provider transaction to the exact Al Bazar intent, order, integer minor-unit amount and currency.
5. Idempotency for repeated create, execute, callback and refund requests.
6. Timeout recovery, duplicate/out-of-order event handling and reconciliation against the provider's transaction status.
7. Refund behavior and journal posting only after a verified provider result.
8. Sandbox tests for success, cancellation, failure, tampered callbacks, wrong amounts, wrong orders, replay, retry, timeout and partial/full refunds.

The adapter seam is `server/src/services/paymentProviders.ts`. A real implementation must satisfy `PaymentProvider` and replace the matching `bkash` or `nagad` placeholder during server startup. That alone is not sufficient: the current payment-intent schema and order checkout flow only support Bank Transfer. A future release must extend and connect checkout, payment-intent status transitions, authenticated provider callback processing and financial ledger settlement. The readiness response therefore includes `checkoutFlowIntegrated=false` and will not show a wallet as ready until that separate integration is completed and verified. The existing generic webhook receiver is not by itself a bKash or Nagad adapter.

## Credential rotation

Treat merchant credentials and private keys as production secrets. Rotate them through the provider's merchant process, update the private hosting environment, restart the application, and verify the owner-only readiness view. Never commit a populated `.env` file. Keep the flags off during key rotation or adapter maintenance.
