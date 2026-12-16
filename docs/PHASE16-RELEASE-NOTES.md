# Phase 16 release notes — Platform governance and PostgreSQL readiness

## Platform control plane

- Added an owner-only Platform Control Center at `/admin/control-center`.
- Grouped existing server-backed controls into availability, checkout/fulfilment, marketplace experience, trust/support/risk, messaging/webhooks and data-protection sections.
- Added a read-only maintenance switch and public maintenance announcement editor.
- Added owner-controlled customer registration availability and enforced it on the customer signup endpoint.
- Enforced the existing seller registration switch as a primary-administrator setting for both settings reads and writes.
- Enforced the existing accepting-orders switch at the final order-placement boundary.
- Added platform maintenance enforcement to unsafe API requests outside administrator endpoints and signed payment/shipment webhooks. Safe reads and logout remain available so customers can browse and users can end sessions.
- Paused guest and authenticated cart mutations in the UI while maintenance is active; customer sign-in, registration and password recovery also show an explicit paused state.
- Kept administrator recovery operations available so the owner can turn maintenance mode off.
- Kept merchant credentials, webhook secrets, private keys and provider tokens outside the general settings UI.

## PostgreSQL migration preparation

- Added `npm run db:audit:postgresql` to measure current SQLite coupling in backend source.
- Added `npm run db:export:sqlite` for a read-only consistent snapshot after backup and write freeze.
- Export includes JSONL table data, source SQLite schema objects, applied migration history, sequence values, row/byte counts and SHA-256 checksums.
- Export refuses public/static destinations and symbolic-link path components, uses restrictive file permissions, and requires SQLite integrity and foreign-key checks to pass.
- Added a detailed migration strategy covering asynchronous repository refactoring, separate PostgreSQL migrations/importer, data reconciliation, cutover and rollback.
- PostgreSQL remains a future target. The application still supports SQLite only.

## Security and operational notes

- Added `private-data/` to `.gitignore` so evidence and migration exports are not committed accidentally.
- Added labels to the Control Center switch controls for assistive technology.
- Added dependency-free source-contract and migration-default checks.

## Important limitations

This phase does not implement PostgreSQL runtime support, a PostgreSQL importer, an online payment gateway, or a production cutover. The full semantic typecheck, runtime suite, production build, dependency audit, browser QA and live database export require a dependency-complete environment and a representative staging database.
