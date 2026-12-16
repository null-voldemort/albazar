# Al Bazar Phase 3 — Financial Core & Settlement Controls

## Included

- Additive SQLite migration 7 with integer minor-unit mirrors for product, order and order-item money fields.
- Safe-range migration preflight runs while the migration holds an immediate write transaction.
- Database triggers keep minor-unit mirrors synchronized and reject values outside JavaScript's safe integer range.
- Seeded chart of accounts for cash, COD receivable, payout clearing, seller payable, customer refund payable, commission revenue, official-shop revenue and opening-balance equity.
- Double-entry journal service with idempotent source keys, balanced posting checks and immutable posted journals/entries.
- Order delivery recognition, COD collection transfer and return accounting; these are posted inside the order/status transaction.
- Historical delivered/returned seller-order reconciliation through a single immutable opening balance per shop, with evidence reference and administrator audit log.
- Seller earnings page, payout request history and idempotent payout request submission.
- Administrator financial control page, ledger reconciliation counters, opening balance controls and payout request approval/rejection/manual-paid recording.
- Seller payout amount reservations, ownership checks, status-transition triggers and immutable financial request fields.
- New financial endpoints documented in `docs/API.md` and `docs/openapi.json`.
- Replaced the default brand mark with a plain shopping-bag icon; storefront name text is rendered separately from the configured store name.

## Accounting safeguards

- Historical seller orders are not automatically posted as new liabilities. Reconcile previous off-platform settlements and refunds with evidence before confirming an opening balance.
- A manual payout confirmation is only a record of an external transfer already completed; it does not send money.
- Return accounting creates a customer refund payable when COD was already collected. The actual refund workflow/provider integration remains pending.
- A seller payable can become negative when a returned order has already been paid out. Negative balances are displayed and cannot be requested as payouts.
- The current money conversion assumes two decimal places (100 minor units per major unit). Zero- and three-decimal currency exponent support is not implemented.

## Verification performed in this build environment

- All 7 SQL migrations parsed and applied to an in-memory SQLite database with foreign keys enabled and `trusted_schema=OFF`.
- SQLite-level tests exercised monetary mirror triggers, safe-range guards, balanced journal posting, posted-entry immutability, seller/shop dimension checks, payout state transitions, and immutable opening-balance records.
- A SQLite accounting simulation exercised delivered-order recognition, COD collection, returned-order refund liability, payout posting and historical opening-balance reconciliation.
- All 96 TypeScript/TSX source and test files passed TypeScript transpilation/syntax diagnostics.
- OpenAPI JSON parsed, local schema references resolved, and every statically registered route operation was represented in the OpenAPI path inventory.
- Application-content review found no unapproved external promotional branding; the default marketplace artwork was replaced.

## Not verified

The package registry request timed out, so dependencies could not be installed in this environment. Therefore full TypeScript type-checking, automated Node runtime tests and the Vite production build were not run. The checks above do not substitute for those commands against the installed dependency tree.

Automated payment-provider collection/disbursement, customer refund execution, chargebacks, partial refunds, multi-currency exponent configuration, complete legacy API response schemas and production load testing remain subsequent work.
