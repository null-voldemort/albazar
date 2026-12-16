# Phase 20 — Identity directory and account activity

## Delivered

- Customer, seller and staff directory reads now use Promise-based methods on the existing database-neutral `IdentityRepository` contract.
- The SQLite adapter preserves customer search, filters, sorting, pagination and userbase aggregates.
- The SQLite adapter preserves seller status/search filters and seller/shop operational metrics.
- Staff permission strings are decoded defensively; malformed stored JSON resolves to an empty permission set rather than crashing the directory.
- Added an owner-only identity timeline endpoint for customers, sellers and staff.
- The timeline combines account creation, matching security events, matching administrator audit-log entries and (for customers) order placement and order-status history.
- Added a shared Account Activity drawer to customer, seller and staff administration lists. The action is only rendered for the primary administrator.
- Added migration 21 indexes for admin audit lookups and customer order timelines.
- Updated the API reference, OpenAPI contract, security guidance, roadmap and release verification scripts.

## Security properties

- The timeline endpoint requires the primary-admin guard in the route and verifies the actor again in the controller.
- Account type is validated against `customer`, `seller`, or `staff`; IDs must be positive integers.
- Timeline result count is capped at 100 (default 50).
- Staff session events are correctly queried under the persisted `admin` authentication account type.
- The timeline omits raw IP addresses, session IDs, token values and authentication secrets.
- Timeline reads are themselves recorded in `admin_logs` (`VIEW_IDENTITY_TIMELINE`) without injecting a self-referential event into the account timeline.
- The endpoint uses existing owner-restricted security and admin audit stores; no new public account-history endpoint is introduced.
- Frontend timeline requests are cancelled when the drawer closes or the selected account changes.

## Migration

Migration 21 creates these indexes:

- `idx_admin_logs_entity_timeline`
- `idx_orders_user_timeline`
- `idx_order_history_timeline`

No customer, seller, staff, order, payment or ledger rows are modified.

## Verification

Run:

```bash
npm run verify:identity:directory
npm run verify:identity
```

The phase includes a repository contract test, a fake-database adapter test, a SQLite migration/index test, and the prior identity/security regression checks.

## Remaining work

This phase moves identity *directory reads* behind the asynchronous repository boundary. Account mutations (customer block/password reset, seller review/suspension, and staff creation/update/deletion) still have direct SQLite operations in their controllers and should be moved in later, individually tested slices. PostgreSQL is not enabled by this phase. Full semantic typechecking, all HTTP/runtime tests, browser QA, production build and dependency audit must still be completed in a dependency-complete staging environment before production certification.
