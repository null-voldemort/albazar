# Al Bazar Phase 8 — Customer Engagement Release Notes

## Scope

Phase 8 adds customer engagement capabilities to the existing multi-vendor marketplace while keeping ownership, feature switches, customer limits and moderation enforcement on the server and in SQLite.

## Delivered capabilities

- Customer wishlists with unique customer/product membership and an owner-configurable item cap.
- Saved cart snapshots. Snapshot prices are stored as integer minor units; restore merges quantities into the live cart and revalidates product availability, stock policy and maximum quantity.
- Back-in-stock and price-below alerts with idempotent background scans after material product changes.
- Product questions, customer question history, one-time answers from the original approved seller, and administrator moderation.
- Shop-level review count and average rating based on published verified-purchase reviews. The directory and shop storefront now display the aggregate.
- Customer abuse reports with one report per target, daily customer limits, administrator review and private internal notes.
- Per-account email/SMS preferences for order updates, product alerts, support updates and promotional communications. Order, shipment, support and alert notification enqueue paths consult the relevant preference.
- Primary-administrator-only controls for feature switches and customer limits. Public storefront bootstrap exposes enablement flags only, not numeric caps.

## Additional hardening

- Moderation state transitions are checked by the controller before the SQLite transition triggers run, so invalid transitions return a controlled `409` response.
- A queued product-alert scan exits without delivery when the owner disables product alerts.
- Customer account navigation moves to an available tab when the owner disables the currently selected feature.
- Administrator moderation notes use separate local state keys for questions and reports to prevent cross-record note contamination.
- Public Q&A returns an empty list while the questions feature is disabled.
- OpenAPI references were repaired; shop directory rating fields now have an explicit response schema.

## Database change

Migration 13 creates the engagement tables, indexes, policies and product-change-to-background-job trigger. Existing customer, product, order and financial records are not intentionally rewritten by this migration. Apply migrations only through the application migration runner after creating and verifying a backup of the actual database.

## API documentation

`docs/API.md` documents the Phase 8 request fields, response envelopes, role/ownership requirements, CSRF behavior, status transitions, errors and owner settings. `docs/openapi.json` contains 163 paths, 204 operations and 200 component schemas, with no unresolved schema references or duplicate operation IDs in the current audit.

The route inventory maps all registered Express routes. However, the OpenAPI audit still found 118 legacy operations whose success responses retain generic descriptions rather than exact response-body schemas. Those older contracts remain a Phase 9 task; this release does not claim the entire historical API has field-level response coverage.

## Follow-up hardening in Phase 9

Migration 15 adds immutable preference snapshots to notification outbox records and a terminal `suppressed` state. The worker rechecks the current customer preference immediately before dispatch and does not call the email/SMS gateway when the customer has opted out or the account is no longer eligible. See `docs/PHASE9-RELEASE-NOTES.md`.
