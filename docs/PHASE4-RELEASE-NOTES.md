# Phase 4 release notes

## Added

- Customer-owned partial and full refund requests with server-side order ownership checks, request idempotency and remaining-refundable-amount reservations.
- Administrative refund review with approval, rejection and evidence-backed manual payment recording.
- Refund liability accounting, including partial refund allocations across seller payable and marketplace revenue accounts.
- Seller payout reservation protection: refund approval and order-return posting are blocked when they would consume seller funds already reserved for an outstanding payout.
- Corrected refund liability settlement so paid amounts are not deducted twice from the available liability balance.
- Corrected the partial-refund-then-full-return path so the return journal reverses only the remaining amount.
- Manual shipment records, HTTPS tracking URLs, shipment state transitions and append-only shipment history.
- Customer-owned shipment views that exclude internal shipment notes and shipping cost.
- Administrative shipment queue, tracking updates and audit events.
- Field-level refund and shipment request/response schemas in the OpenAPI contract and API reference.
- Owner-only admin controls for refund enablement, request window (1–365 days), maximum requests per order (1–20), and manual shipment tracking enablement.
- Server-side and SQLite-level enforcement of refund policy, request counts and aggregate refund reservations; new refund creation runs inside an immediate write transaction to serialize competing submissions.
- Customer refund-list responses no longer expose internal administrator notes or manual transfer references.
- A follow-on migration repairs nullable audit-actor foreign-key cleanup while keeping financial reconciliation fields immutable.

## Security and operational boundaries

- Payment gateway and courier provider adapters are not configured or activated. No request is represented as an external transfer or carrier confirmation unless staff records that evidence.
- Refund approval and payment recording are restricted to the primary administrator. Staff with finance permission can read the refund queue.
- Shipment changes require delivery permission; customer endpoints verify ownership using the authenticated session. The owner can disable manual shipment writes without deleting prior tracking history.
- Refund requests, journals and shipment events cannot be deleted. Posted journals and shipment event history remain append-only.
- Shipment tracking URLs require HTTPS. Customer-visible event notes must not contain private payment, identity or security information.
- A refund cannot consume seller payable already reserved for an outstanding payout request.

## Migration

Migration 8 adds `order_refund_requests`, `order_shipments`, and `shipment_events`, together with status, immutability, uniqueness and supporting-index protections. Migration 9 adds database-level refund policy/reservation guards and makes nullable audit-actor foreign-key cleanup compatible with financial immutability. Both migrations are additive and preserve existing order rows.

## Verification boundary

The source includes regression tests for refund idempotency, payout reservation conflicts, partial refunds followed by returns, journal balance, shipment transition rules, migration records and append-only shipment history. In the current build environment, npm dependency installation did not complete because the package registry timed out; therefore dependency-based typechecking, runtime tests and production builds must still be run in an environment with installed dependencies before production deployment.
