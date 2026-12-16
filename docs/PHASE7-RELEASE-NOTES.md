# Phase 7 release notes — payments, shipment events, notifications

## Scope

Phase 7 adds a provider-neutral integration boundary while preserving manual operational review. It does not claim a live bank, payment processor, courier, or messaging-provider integration.

## Implemented

- Owner-enabled manual bank-transfer checkout for authenticated customers.
- A unique payment intent per order; amount and currency are sourced from the persisted order, preferring `total_amount_minor`. Transfer references are globally unique (case-insensitive) and may only change while the request is awaiting or returning to review.
- Customer transfer-reference submission and customer-safe payment status history.
- Primary-administrator payment review and verification. Verification posts an immutable receipt journal in the same immediate transaction as the payment state transition.
- Signed normalized payment and carrier webhook endpoints. The provider code, timestamp, and exact raw body are covered by HMAC-SHA256; timestamp freshness and timing-safe signature comparison are enforced. Webhook event IDs are deduplicated in a durable inbox, and reusing an event ID with a different payload hash returns a conflict. Webhook identity and payload hashes are immutable.
- Bank-transfer advances and post-delivery receivable clearing use distinct accounts. Returns after a pre-delivery advance create a customer refund liability rather than reversing the advance incorrectly.
- Database-level guards prevent an unpaid bank-transfer order from becoming delivered and prevent a paid bank-transfer order from being cancelled without first processing a refund. Seller, admin and customer cancellation/delivery routes enforce the same rules. Seller, admin, and customer paths follow the same lifecycle constraints.
- Durable email/SMS notification outbox with idempotency, bounded timeouts, retry jobs, and owner-controlled retry. Gateway credentials remain in server environment variables.
- Owner-only Integrations screen and settings; secret values are not included in public store bootstrap settings.
- OpenAPI and human-readable API documentation updated.

## Provider contract

A trusted adapter must validate the upstream provider event, map it to the normalized request, and sign: `UTF8(timestamp + "." + provider_code + ".") || exact_raw_HTTP_request_body`. The normalized receiver is not itself proof that a provider settled funds unless the adapter has independently verified the upstream transaction.

## Database

Migration 12 adds `payment_intents`, immutable payment history, `integration_webhook_events`, `notification_outbox`, payment accounts, shipment provider identifiers, and bank-transfer order lifecycle guards. Migration is additive; do not reset an existing production database.

## Operational limitations

- Bank Transfer is manually reviewed unless a separately deployed trusted adapter calls the signed webhook.
- No payment provider SDK, bank settlement lookup, online card/mobile wallet capture, automatic bank payout, refund disbursement, courier label API, or live courier-account connector is included.
- Email/SMS delivery requires a compatible generic JSON gateway URL and credentials. The gateway must honor the supplied idempotency key to suppress duplicate sends after ambiguous network failures.
- Secrets are configured in the server environment, not entered into the browser admin panel.
- Full dependency-based typecheck, runtime tests, and production build were not available in this workspace.
