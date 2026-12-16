# Repository boundaries and database portability

## Purpose

AlBazar is still a SQLite application. This document defines the incremental route toward a PostgreSQL-capable persistence layer without changing the supported production database prematurely.

## Phase 17: first asynchronous repository port

The administrator global-settings read/write path is the first bounded repository slice:

- Contract: `server/src/repositories/platformSettingsRepository.ts`
- SQLite implementation: `server/src/db/sqlite/platformSettingsRepository.ts`
- Composition root: `server/src/repositories/index.ts`
- HTTP use: `getAdminSettings` and `updateAdminSettings` in `adminCatalogController.ts`

The repository contract returns Promises. This is the interface future asynchronous adapters must implement. The current SQLite adapter still uses `better-sqlite3` synchronously internally; wrapping it in a Promise-based interface does not make SQLite I/O non-blocking. It does, however, prevent the settings controller from depending on SQLite query syntax and allows a later PostgreSQL adapter to be introduced behind the same contract.

The current composition root always selects `SqlitePlatformSettingsRepository`. There is no database URL selector, PostgreSQL package, PostgreSQL runtime, or automatic fallback.

## Transaction and audit invariants

Updating global settings must retain these invariants:

1. Previous values are read under the same write lock as the mutation.
2. All supplied settings are persisted in one transaction.
3. The corresponding `admin_logs` event is written in the same transaction.
4. If the audit insert fails, the settings mutation rolls back.
5. A no-op save still creates an audit event, but returns an empty `changedKeys` list.
6. Owner-only read filtering and write authorization stay in the application policy layer, not in a database adapter.

The SQLite adapter uses `better-sqlite3`'s `transaction().immediate()` to preserve the existing serialization model. A future PostgreSQL adapter must use one database transaction and an isolation/locking strategy that provides equivalent behavior. It must not split settings and audit events into separate commits.

## Rules for future repository ports

- Keep HTTP request/response types out of repository contracts.
- Keep permissions, validation, and business policy in services/controllers, not adapters.
- Expose explicit transaction boundaries for inventory, orders, refunds and finance; do not hide multi-write workflows behind unrelated generic query helpers.
- Use integer minor units for financial values.
- Prefer domain-specific methods over a generic `query(sql)` interface.
- Do not expose `better-sqlite3` statement/result types outside `server/src/db/sqlite`.
- Do not add PostgreSQL connection configuration until a working PostgreSQL adapter and migration set exist.
- Port one domain at a time, preserving API behavior and running the same behavioral tests against each adapter.

## Remaining scope

The application still has significant direct SQLite access. Phases 18 and 21 moved selected identity/session reads and writes, and Phase 22 moved checkout pricing/order creation. This does not mean the entire identity or order domains are migrated. Catalogue, cart operations, order tracking and lifecycle transitions, inventory administration, finance, fulfilment, trust/safety, notifications, background jobs and operational tooling still contain direct database access. The PostgreSQL readiness report is the baseline and should be compared after each port.

## Phase 17 portability snapshot

The revised source audit scans 85 backend TypeScript/JavaScript files and reports 52 tables in the SQLite migration history. It identifies one file under the approved SQLite repository-adapter directory and 55 non-adapter source files that still contain SQLite-specific coupling. The full source count remains 494 synchronous `prepare()` calls and 62 synchronous transaction wrappers: three prepare calls and one transaction wrapper are now inside the platform-settings adapter; the other 491 prepare calls and 61 transaction wrappers remain outside it. SQLite-specific migrations and startup configuration also remain dialect-specific by design.

The purpose of the audit is progress tracking, not to imply that all non-adapter files should become database-neutral. Migrations and database bootstrap must remain adapter-specific; the long-term target is to remove direct driver access from controllers, domain services and application workflows.

## Phase 22: checkout pricing and order creation

The customer checkout write path is the next bounded repository port:

- Contract: `server/src/repositories/checkoutRepository.ts`
- SQLite implementation: `server/src/db/sqlite/checkoutRepository.ts`
- Composition root: `server/src/repositories/index.ts`
- Pure pricing domain: `server/src/utils/checkoutPricing.ts`
- HTTP use: `previewOrder` and `placeOrder` in `orderController.ts`

The pricing calculator consumes a plain `CheckoutPricingSnapshot`. It does not read the database, inspect environment variables, or depend on SQLite. The SQLite adapter loads the product, coupon, delivery, fee and settings snapshot and performs checkout creation under one immediate transaction. That transaction owns inventory deduction, coupon consumption, order and line-item creation, initial bank-transfer payment-intent/event creation, order history, cart cleanup and idempotency response persistence.

The repository contract is Promise-based. The SQLite adapter remains synchronous internally because it uses `better-sqlite3`; it is not a non-blocking SQLite implementation and does not make PostgreSQL available. Controllers no longer perform direct SQL for checkout preview or order creation. Order tracking and other order lifecycle operations are not yet ported.

### Checkout invariants

1. The pricing input is a snapshot supplied to a pure calculator. Tests can exercise pricing without opening a database.
2. The pricing snapshot and order writes occur under the same `BEGIN IMMEDIATE` transaction so product stock and coupon availability cannot be changed by another SQLite writer between validation and deduction.
3. Stock deductions, coupon usage, orders, order items, payment intent/event, order history, cart clearing and idempotency response are committed together or rolled back together.
4. Idempotency is scoped to the customer identity or normalized guest phone. An exact retry replays the original response before current order-intake settings are re-evaluated. A reused key with a different request hash returns HTTP 409. A replay never consumes stock/coupon usage or creates another order/payment intent.
5. Notifications and risk-signal updates run after commit. They cannot roll back an already committed order; failures are handled by the existing post-commit processing path.
6. The first payment-intent creation in this path is still Bank Transfer only. bKash and Nagad remain disabled and are not represented as implemented gateways.

The current composition root still selects only `SqliteCheckoutRepository`. A future PostgreSQL adapter must implement the same contract and pass the same behavioral suite, using appropriate row locking/isolation for inventory, coupon and idempotency races. Do not add a database URL selector or claim PostgreSQL support until that adapter and the full migration/reconciliation path exist.

## Phase 22 portability snapshot

The current audit scans 95 backend source files and identifies 54 tables declared across the SQLite migration history. It recognizes three approved SQLite repository-adapter files. The audit reports 549 synchronous `prepare()` calls and 76 synchronous transaction wrappers overall; 448 prepare calls and 57 transaction wrappers remain outside the approved adapter directory. SQLite migrations, bootstrap and other explicitly dialect-specific infrastructure remain SQLite-specific by design. The checkout port moved the order-creation transaction into its adapter; 54 non-adapter files still contain SQLite coupling, so this is a bounded vertical slice rather than a completed repository migration.

The checkout repository has no schema migration of its own. It uses the existing migration history and current SQLite production schema. Existing SQLite remains the only supported runtime.
