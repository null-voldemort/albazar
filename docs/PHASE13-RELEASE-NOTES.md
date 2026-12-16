# Phase 13 release notes — marketplace workflow verification

## Changed

- Enforced an explicit server-side fulfillment lifecycle: `pending → confirmed → packed → out_for_delivery → delivered → returned`. Orders may be cancelled before dispatch; cancelled orders may only be reopened as pending or confirmed; returned orders are final.
- Kept seller and administrator order-status selectors aligned with the same allowed transitions. Invalid options are disabled in the UI, while the server remains authoritative.
- Expanded HTTP integration coverage for customer signup/login, authenticated cart persistence, customer order history and ownership, guest tracking, order cancellation, seller application/approval, seller catalogue/location management, cross-shop resource isolation, and administrator/seller order fulfillment.
- Expanded order lifecycle unit coverage for permitted and rejected state transitions.

## Compatibility and data safety

- No database migration is required. This phase changes request validation and UI affordances only; existing order records are not rewritten.
- Existing cancelled Cash on Delivery orders may be reopened as pending or confirmed by authorized operators, subject to stock revalidation. Cancelled bank-transfer orders cannot be reopened because their payment intent is terminal; place a new order instead.
- A delivered order can only move to returned. A returned order cannot be reopened. A dispatched order cannot be cancelled.
- Cash collection remains an administrator operation and can only be recorded for delivered Cash on Delivery orders.
- bKash and Nagad remain disabled and are not part of these checkout workflows.

## Verification boundary

- TypeScript/TSX syntax transpilation: 157 files, zero syntax diagnostics.
- API contract suite: 13/13 passed using Node.js 22 type stripping.
- Isolated migration verification for the Phase 8, 15 and 16 database changes passed. OpenAPI JSON validation passed.
- The expanded HTTP integration suite is included but was not executed because `npm ci` could not complete in this build environment.
- Full semantic typecheck, complete runtime tests, production client/server build, and dependency audit remain required in a network-enabled CI/staging environment.
