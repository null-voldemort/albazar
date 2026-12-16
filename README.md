# Al Bazar

Al Bazar is a configurable, multi-vendor commerce platform with a customer storefront, seller workspace, and administrative console. The current implementation uses React, Vite, TypeScript, Node.js, Express, and SQLite.

## Project capabilities

- Customer registration, sign-in, account profile, saved addresses, cart, checkout, and order tracking.
- Customer wishlists, immutable saved-cart snapshots, price/stock alerts, product questions, seller answers, and per-channel notification preferences.
- Shop-level aggregate ratings from published verified-purchase reviews, customer marketplace abuse reports, and an administrator moderation console.
- Product catalogue, categories, product images, search, filtering, pagination, and product import/export.
- Seller applications, approval workflow, seller shops, shop categories, product management, service locations, fees, and order fulfillment.
- Administrative management of products, categories, sellers, shops, customers, orders, delivery zones, delivery slots, coupons, banners, staff permissions, appearance, legal content, and store settings.
- Cash-on-delivery and owner-enabled manual bank-transfer order processing, order status history, shop-level order grouping, commission calculation, seller net amount calculation, server-enforced checkout limits, and administrator-configurable inventory policy. Order transitions enforce terminal return handling and stock revalidation; cash collection is recorded only after delivery.
- Cookie-based authentication, password hashing, session revocation, request validation, rate limiting, CSRF checks, security headers, and activity logs.
- SQLite migrations, foreign-key enforcement, scoped checkout and payout idempotency, live database diagnostics, and verified database backups with integrity and foreign-key checks.
- An immutable double-entry financial ledger with integer minor-unit money mirrors, delivery/COD/return journals, seller payable statements, evidence-backed historical opening balances, administrator-controlled payout review, customer refund requests with manual payment recording, customer refund requests governed by owner-configurable refund windows/request limits, and manually maintained shipment tracking governed by an owner-controlled switch. Database-level guards serialize refund reservations and preserve audit-reference integrity. Manual bank-transfer intents, customer reference submission, administrator verification, normalized signed webhook receivers, and carrier event ingestion are available; direct payment-provider SDKs, bank settlement lookup, courier account adapters, label generation, and automated disbursements are not integrated.
- Locally resolved system-font stacks; the storefront does not request remote font assets.

## Requirements

- Node.js 26.15.0 is the pinned CI baseline. Production preflight accepts only patched LTS floors: Node 22.24.0+, 24.24.0+, or 26.15.0+. Use the newest security patch in the selected LTS line.
- npm compatible with the installed Node.js release.
- A persistent writable directory for the SQLite database, backups, and uploaded images.
- HTTPS in production.

## Local setup

```bash
npm install
```

Copy `.env.example` to `.env` using your operating system file manager or shell.

Set the required environment variables before starting the server. Do not commit `.env` or production secrets.

```bash
npm run dev
```

A fresh database is initialized without demo products or sample orders. To explicitly load the demonstration catalogue in a non-production environment, run `npm run seed:demo`.

The storefront is served at the configured application origin. The administrative console is available at `/admin`. The OpenAPI route inventory is available at `/api/openapi.json`. See `docs/API.md` for complete customer engagement endpoint, schema, permission, CSRF, response and error contracts.

## Production build

```bash
npm ci --include=dev
npm run verify:release
npm prune --omit=dev
npm start
```

Install development dependencies explicitly for the release verification/build stage, even when the host sets `NODE_ENV=production`. After the full release gate has produced the frontend in `dist/` and bundled server in `dist-server/`, `npm prune --omit=dev` removes build/test tooling while retaining runtime dependencies. `npm start` runs a fail-closed production preflight before the server starts. The preflight checks runtime version, bootstrap secrets, HTTPS cookie policy, exact CORS origins, integration secret pairing, disabled wallet gateways, persistent storage permissions and build artifacts. It does not replace database restore drills, staging checkout tests or provider sandbox verification.

## Environment configuration

| Variable | Purpose |
| --- | --- |
| `NODE_ENV` | `development`, `test`, or `production`. |
| `PORT` | HTTP listener port; defaults to `3000`. |
| `JWT_SECRET` | Required in production; use at least 32 random characters. |
| `CORS_ORIGIN` | Optional comma-separated exact origins when cross-origin access is required. Prefer same-origin deployment. |
| `COOKIE_SECURE` | `auto`, `true`, or `false`; production deployments should use HTTPS. |
| `ADMIN_EMAIL` | Optional initial administrator email for first-time provisioning. |
| `ADMIN_PASSWORD` | Optional initial administrator password for first-time provisioning. |
| `SETUP_TOKEN` | Initial administrator setup token; at least 32 characters while the database has no primary administrator. It can be removed after the first administrator is created; production startup then verifies that an administrator already exists. |
| `TRUST_PROXY_HOPS` | Exact number of trusted reverse proxies in front of Express (`0`–`5`); configure to match the host. |
| `DB_PATH` | SQLite database path; defaults to `./data/albazar.db`. |
| `BACKUPS_DIR` | Private persistent directory for verified database backups. |
| `UPLOADS_DIR` | Persistent writable directory for optimized product and seller images. |
| `STORAGE_DRIVER` | Currently `local`; unsupported values stop startup rather than silently falling back. |
| `ASSET_PUBLIC_BASE_URL` | Optional HTTPS CDN base that serves the same `/uploads` objects; must not contain credentials/query/fragment. |
| `PAYMENT_BKASH_ENABLED` | Requested bKash enable switch; keep `false` until its provider-native adapter is implemented and tested. |
| `PAYMENT_BKASH_BASE_URL`, `PAYMENT_BKASH_APP_KEY`, `PAYMENT_BKASH_APP_SECRET`, `PAYMENT_BKASH_USERNAME`, `PAYMENT_BKASH_PASSWORD`, `PAYMENT_BKASH_CALLBACK_URL` | Empty server-side bKash merchant credential/configuration slots. |
| `PAYMENT_NAGAD_ENABLED` | Requested Nagad enable switch; keep `false` until its provider-native adapter is implemented and tested. |
| `PAYMENT_NAGAD_BASE_URL`, `PAYMENT_NAGAD_MERCHANT_ID`, `PAYMENT_NAGAD_MERCHANT_PRIVATE_KEY`, `PAYMENT_NAGAD_PG_PUBLIC_KEY`, `PAYMENT_NAGAD_CALLBACK_URL` | Empty server-side Nagad merchant credential/configuration slots. |

## Database safety

Migration 11 adds durable background-job records, HMAC-keyed API rate-limit state, and composite indexes for common catalogue and order timelines. Migration 12 adds bank-transfer payment intents, signed webhook inboxes, notification outbox records, and database-level guards that prevent unpaid bank-transfer delivery and cancellation after verified payment. Migration 15 extends the notification outbox with dispatch-time preference snapshots and terminal suppression for queued messages after opt-out. See `docs/PHASE6-OPERATIONS-RUNBOOK.md` before changing proxy hops, moving storage paths, or running load tests. The job worker runs scheduled database backups and the durable notification outbox. Payment verification is synchronous and journaled; signed carrier/payment event receivers deduplicate provider event IDs and compare payload hashes. This queue is not a general external task broker; new external handlers require provider idempotency and reconciliation.

- Schema changes are tracked in `schema_migrations` and each migration runs in a transaction.
- SQLite foreign keys are enabled and write durability uses `synchronous=FULL` with WAL journaling.
- Backups are created from SQLite's online backup API and checked with `PRAGMA integrity_check` and `PRAGMA foreign_key_check` before being offered for download.
- Backup files are stored outside the public web root. The primary administrator controls the automatic backup switch, backup interval (1–168 hours), and retained verified snapshots (1–90). The scheduler reads these settings dynamically. Keep the database, backup, and upload directories persistent and writable by the application process only.
- Before applying a release that changes the schema, create and download a fresh backup. Test restoration on a separate copy before replacing production data.
- Never manually delete the database, WAL, or shared-memory files while the application is running.

## Deployment notes

1. Deploy with Node.js 26.15.0 (preferred) or another patched LTS release accepted by production preflight and a persistent filesystem. SQLite requires a single application writer; keep the supplied PM2 configuration at one instance.
2. In the release/build directory, install the lockfile exactly with development tooling: `npm ci --include=dev`, then run `npm run verify:release`. This produces `dist/` and `dist-server/` and audits the complete dependency tree. If this same directory will run production, execute `npm prune --omit=dev` after the build/test/audit gate; do not prune before building.
3. Configure production environment variables in the hosting control panel or a private `.env` file. Set a unique `JWT_SECRET` of at least 32 random bytes, provision the initial administrator through `ADMIN_EMAIL` + `ADMIN_PASSWORD` or `SETUP_TOKEN` (then remove bootstrap secrets after the admin has been created), and use HTTPS with `COOKIE_SECURE=true` (or `auto` only when the trusted proxy forwards the HTTPS scheme correctly).
4. Configure `TRUST_PROXY_HOPS` to the exact number of trusted reverse proxies. Leave `CORS_ORIGIN` empty for same-origin hosting; otherwise list exact HTTPS origins without wildcards or paths.
5. Keep `DB_PATH`, `BACKUPS_DIR`, and `UPLOADS_DIR` persistent and writable by the application account. The database and backups must remain outside `dist/`, `public/`, `src/assets/`, and the upload directory. Never put `.env`, the database or backups in a public document root.
6. Start the application with `npm start` or `pm2 start ecosystem.config.cjs`. Both launch paths use the same fail-closed production preflight before the server binds its port.
7. After the first deployment, verify `/api/health` and `/api/ready`, complete customer/seller/admin smoke journeys, download a verified backup, and restore it to a separate staging copy before accepting real orders.

Production preflight checks settings and local filesystem readiness, not external service reachability, database restore viability, or merchant payment verification. Do not enable bKash/Nagad; the current adapters and checkout settlement flow are deliberately inactive until provider-native integration is implemented and sandbox-tested.

Order placement accepts an optional `Idempotency-Key` header. A key is scoped to the customer or normalized guest phone and retained for 30 days to prevent duplicate checkout creation when a client retries the same request.

The owner-only Integrations page manages payment-reference review, bKash/Nagad readiness slots and notification delivery retries. The wallet slots are intentionally fail-closed placeholders: credentials alone do not create a payment connection or expose the methods at checkout; a tested provider-native adapter is still required. Bank-transfer settings and webhook enablement are owner-controlled; webhook signing secrets and email/SMS gateway credentials remain server environment variables and are never stored in public settings. Generic webhook receivers require a provider adapter to normalize and sign upstream events.

The administration console includes a Financial Control page for chart-of-account balances, ledger reconciliation, historical seller opening balances, and seller payout approvals. Only the primary administrator can approve/reject requests, confirm an externally completed manual payout, or record a historical opening balance.

The financial ledger assumes two-decimal currency precision; do not configure zero- or three-decimal currencies for seller settlement. Legacy delivered/returned seller orders are not automatically posted as liabilities; reconcile off-platform settlements with evidence before recording an opening balance.

Customer refund requests and shipment tracking are available in customer accounts and the administration console. The primary administrator controls whether new refund requests are accepted, the request window (1–365 days), the maximum requests per order (1–20), and whether manual shipment updates are enabled. Disabling a workflow does not erase its existing financial or shipment history. For the complete endpoint inventory, authentication requirements, request validation rules, and current response behavior, see `docs/API.md` and `docs/openapi.json`. Review `docs/SECURITY.md` and `docs/ROADMAP.md` before production rollout.

## Verification

```bash
npm ci --include=dev
npm run verify:release
npm prune --omit=dev  # only after verification, when preparing this directory to run production
```

`npm run verify:release` runs semantic TypeScript checking, the full automated test suite, client/server production builds and a full dependency audit. `npm start` separately runs `npm run preflight:production` before boot. The GitHub Actions workflow runs the same checks on pushes and pull requests. The supplied PM2 configuration runs one server instance through the same guarded launcher and allows active background work to finish during shutdown. Run the documented API smoke tests, payment/manual-bank-transfer test and database restore drill in a staging environment before production release.

## Financial control and seller settlements

Phase 3 introduces an append-only double-entry ledger, integer minor-unit mirrors for catalogue/order money values, automatic delivery/COD/return journals, seller payable statements, payout idempotency, and administrator-only payout review. The admin console also includes evidence-backed opening-balance reconciliation for historical seller deliveries and returns. Historical records are never automatically converted into new seller liabilities: reconcile old off-platform settlements first to avoid duplicate payments.

Payout approval is not a money transfer. The current `mark_paid` action records a manual transfer after an administrator supplies an external reference; automated bank/mobile-financial-service disbursement and gateway refunds are still pending. The current accounting scale assumes two decimal places (100 minor units per major unit); currencies with zero or three decimal places must not be used for settlement until currency exponent configuration is implemented.

Phase 8 release notes and verification results are available in `docs/PHASE8-RELEASE-NOTES.md` and `docs/PHASE8-VERIFICATION.md`. Phase 9 adds fail-closed bKash/Nagad integration slots and dispatch-time notification preference checks; see `docs/PHASE9-RELEASE-NOTES.md`, `docs/PHASE9-VERIFICATION.md`, and `docs/PAYMENT-GATEWAY-SETUP.md`. The policy simulations can be repeated with `python scripts/verify-phase8-migration.py` and `python scripts/verify-phase15-migration.py`.


The Phase 15 storefront and workspace UI refinement is documented in `docs/PHASE15-RELEASE-NOTES.md`. Run `npm run verify:ui` for its dependency-free UI contract checks; full responsive browser verification is still required before production deployment.


## Platform governance and future database migration

- Primary administrators can manage platform-wide availability, onboarding, checkout, marketplace features, trust policies, messaging and backup scheduling from `/admin/control-center`.
- Read-only maintenance mode blocks customer/seller write APIs while preserving admin recovery access and signed provider webhooks.
- SQLite remains the current database engine. See `docs/POSTGRESQL-MIGRATION-ROADMAP.md` before planning a PostgreSQL cutover; the current application is not PostgreSQL-compatible merely by changing an environment variable.
- Platform governance and runtime controls are documented in `docs/PLATFORM-CONTROL-MATRIX.md`; review `docs/PHASE16-RELEASE-NOTES.md` and `docs/PHASE16-VERIFICATION.md` before deployment.
- Run `npm run db:audit:postgresql` to measure SQLite coupling. After a verified backup and during a planned write freeze, `npm run db:export:sqlite` creates a consistent, integrity-checked JSONL snapshot and SHA-256 manifest under a private directory. The export contains sensitive production data and must be encrypted before transfer.
- See `docs/PLATFORM-CONTROL-MATRIX.md` for the server-enforced scope of every platform switch.

## Database portability status

The application currently supports SQLite only. Phase 17 introduces the first Promise-based repository boundary for administrator platform settings while keeping the existing SQLite adapter active. This is migration groundwork, not PostgreSQL runtime support. See `docs/architecture/REPOSITORY-BOUNDARIES.md` and `docs/POSTGRESQL-MIGRATION-ROADMAP.md`. Run `npm run verify:phase17` to check the repository contract, SQLite transaction simulation and current portability audit.
The Phase 17 repository-port release notes are in `docs/PHASE17-RELEASE-NOTES.md`.

## Checkout and operations architecture

- Checkout order creation is handled by an asynchronous `CheckoutRepository`; the SQLite adapter owns the stock, coupon, order, manual bank-transfer intent, history, cart cleanup and idempotency transaction. The pricing calculator is database-independent and consumes a read-only snapshot.
- The owner-only Operations page reports worker heartbeats, queue backlog/leases, database and storage diagnostics, backup freshness and runtime pressure. `/api/health` is liveness; `/api/ready` checks database reachability, the registered migration level and the local worker heartbeat.
- Run `npm run ops:restore-drill -- <backup-file>` to verify and open an isolated copy of a database/evidence backup. Run `SMOKE_BASE_URL=https://staging.example.com npm run ops:smoke-test` against a deployed HTTPS staging origin.
- See `docs/PHASE22-RELEASE-NOTES.md`, `docs/PHASE23-RELEASE-NOTES.md`, `docs/PHASE23-VERIFICATION.md` and `docs/PRODUCTION-DEPLOYMENT-CHECKLIST.md`.

## Final release status — Phase 24

The source release includes a pinned Node.js 26.15.0 LTS CI baseline, patched LTS runtime preflight, strict npm policy, a consolidated contract suite, a clean-install CI release gate, and Dependabot update configuration. The production release gate is `npm run verify:release`; it runs contract/migration checks, semantic TypeScript checking, the full runtime suite, client/server builds and `npm audit --audit-level=high`. Production startup is guarded by `npm run preflight:production` through `npm start`.

**Current release decision: NO-GO / not production-certified.** The dependency registry was unreachable from the build workspace, so a clean dependency install, semantic typecheck, full runtime suite, production bundles and current dependency audit could not be completed here. Browser E2E, native restore, and actual-host staging tests also remain deployment gates. Do not bypass the runtime preflight or describe this archive as a certified production build. Read `docs/PHASE24-RELEASE-NOTES.md`, `docs/PHASE24-VERIFICATION.md` and complete `docs/PRODUCTION-DEPLOYMENT-CHECKLIST.md` before accepting live orders.

The default runtime is Node.js 26.15.0 LTS (npm 11.21.3). The preflight also accepts patched Node.js 24.24.0+ or 22.24.0+ LTS releases. These minimum floors reflect the official 9 December 2026 security releases; update `scripts/runtime-policy.mjs` only after checking the Node.js security release page. Sources: [Node.js 26.15.0 archive](https://nodejs.org/en/download/archive/v26.15.0), [Node.js release schedule](https://nodejs.org/en/about/previous-releases), [December 2026 security releases](https://nodejs.org/en/blog/vulnerability/december-2026-security-releases).

## Identity and security operations

- The primary administrator has an owner-only Security Centre at `/admin/security` for reviewing sessions, revoking individual/account sessions, reviewing sign-in events and clearing login lockouts.
- Session connection metadata is visible only to the primary administrator; failed-login identifiers are masked and security events are retained for 90 days.
- Migration 20 adds the security event store and session metadata. Review `docs/PHASE19-RELEASE-NOTES.md`, `docs/PHASE19-VERIFICATION.md` and `docs/SECURITY.md` before deploying.


### Phase 20 — Identity administration

Customer, seller and staff directory reads now use the asynchronous identity repository contract. The primary administrator can open a cross-domain account activity timeline from each identity list. SQLite remains the only supported runtime adapter; PostgreSQL is not yet enabled. See `docs/PHASE20-RELEASE-NOTES.md` and `docs/API.md`.


### Phase 21 — Transactional identity administration

Staff creation, role/permission updates, staff deletion, staff-wide session revocation, customer blocking, customer password-reset administration, and seller approval/rejection/suspension now use the asynchronous identity repository. Each operation commits its identity change, session invalidation, and administrator audit record in one immediate transaction. Administrator-issued reset links invalidate previously unused reset links; only token hashes are stored. The one-time raw token is delivered with `Cache-Control: no-store, private` and `Pragma: no-cache` headers. SQLite remains the only supported runtime adapter. See `docs/PHASE21-RELEASE-NOTES.md` and `docs/PHASE21-VERIFICATION.md`.
