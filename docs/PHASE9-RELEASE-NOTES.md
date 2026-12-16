# Al Bazar Phase 9 — Integration and release hardening

## Delivered in this source pass

### bKash and Nagad integration slots

- Added empty, server-only environment fields for bKash and Nagad merchant configuration.
- Added separate requested-enable flags. Both default to `false`.
- Added readiness reporting that exposes only booleans and status codes, never credential values, URLs, merchant IDs or private keys.
- Added owner-only integration UI cards for credential completeness, adapter registration and effective checkout availability.
- Kept the `NotConfiguredProvider` placeholders fail-closed. Merely adding credentials or setting an enable flag cannot start a payment or mark an order as paid.
- Explicitly report `checkoutFlowIntegrated=false`: the existing payment-intent schema and checkout route only support Bank Transfer, so registering a provider adapter by itself cannot accidentally report a wallet as checkout-ready.
- Preserved the existing manual Bank Transfer flow and Cash on Delivery flow.

The integration slot is intentionally not a fake payment integration. Before checkout can offer bKash/Nagad, a provider-native adapter must implement authentication/token renewal, create/execute/verify, callback authentication and mapping, amount/currency/order binding, timeout recovery, idempotency, refund behavior and reconciliation against the merchant's current official integration specification and sandbox. The order checkout, payment-intent schema/state machine, verified callback and ledger settlement paths must also be extended; this phase intentionally does not pretend those connections exist.

### Notification preference enforcement

- Added migration 15 to preserve the notification outbox while adding immutable `preference_user_id` and `preference_purpose` snapshots.
- The delivery worker rechecks the current account eligibility and channel preference immediately before making the outbound HTTP request.
- Messages queued before an opt-out become terminal `suppressed` records; no gateway request is made.
- Added a migration simulation script at `scripts/verify-phase15-migration.py`.
- Updated the admin outbox/API schema to expose the `suppressed` status without allowing manual retries.

## Database migration

Migration 15 rebuilds `notification_outbox` transactionally to add the two preference snapshot fields and the terminal `suppressed` state. Existing outbox IDs, message bodies, idempotency keys, attempts, statuses and timestamps are copied. The migration does not send messages or modify payment/financial journals. Because pre-migration pending/failed outbox rows do not identify the customer's preference category, the migration conservatively moves those pending rows to `suppressed`; already-sent and already-terminal rows retain their status. New notification events enqueue fresh rows with preference snapshots.

Always take and verify a fresh backup before deploying the release. Apply the migration through the application startup migration runner, not by manually editing the production schema. Restore and verify a separate backup copy before replacing production data.

## Verification limitations

The new migration passed the isolated Python SQLite simulation. Source-level tests and OpenAPI static contracts were updated. A clean `npm ci` could not complete because the npm registry request failed with DNS resolution error `EAI_AGAIN`; therefore the full TypeScript typecheck, full runtime suite, production client/server build, browser end-to-end tests and database-backed concurrency tests were not run for this source pass. This release is not production-certified until those gates pass in a network-enabled environment with the native SQLite dependency installed.
