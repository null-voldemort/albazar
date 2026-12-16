# Phase 22 release notes — checkout repository boundary

## Summary

Phase 22 moves checkout preview/pricing and order creation behind an asynchronous repository contract while retaining SQLite as the only supported database runtime.

## Included changes

- Added `CheckoutRepository` Promise-based contract and SQLite adapter.
- Extracted checkout pricing into a pure function over `CheckoutPricingSnapshot`.
- Moved the checkout write transaction into the SQLite adapter.
- Preserved atomic inventory, coupon, order, order-item, Bank Transfer payment-intent/event, order-history, cart cleanup and idempotency writes.
- Preserved post-commit risk and notification processing in the controller.
- Added idempotency replay before current order-intake checks, so a successful client retry returns the original response without duplicating writes.
- Added pure pricing tests and a dependency-backed SQLite repository integration suite.
- Added `npm run verify:checkout` and included it in `verify:release`.
- Updated API idempotency documentation and the repository-boundary/PostgreSQL roadmap.

## Database and payment compatibility

No schema migration was required. The implementation uses the current SQLite migrations and remains wired only to `SqliteCheckoutRepository`. PostgreSQL is not an available runtime. bKash and Nagad remain disabled and are not connected to checkout.

## Operator notes

- Install the locked dependencies with `npm ci` in a network-enabled environment.
- Run `npm run verify:checkout` and `npm test`.
- Run `npm run lint` and `npm run build` before deployment.
- Rehearse checkout, duplicate idempotency requests, coupon/stock races, bank-transfer intent creation, and rollback in a staging database before production rollout.

No production certification is implied by the dependency-free checks alone.
