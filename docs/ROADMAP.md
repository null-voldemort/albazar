# Al Bazar engineering roadmap

This roadmap separates existing functionality from work that still needs implementation and verification. It is intentionally incremental; existing customer, seller, and admin workflows should remain intact while each phase is delivered.

## Phase 1 — Foundation and safety

- [x] Remove generated development artifacts and unused capability declarations.
- [x] Remove external social-network fields from storefront and admin settings.
- [x] Remove remote font-host requests; keep local/system font fallbacks.
- [x] Prevent production startup from automatically repopulating demonstration catalogue data.
- [x] Strengthen session secret and initial administrator setup requirements.
- [x] Strengthen customer password policy and one-time password reset claiming.
- [x] Enable SQLite full synchronous durability, startup quick-check, and serialized migration execution.
- [x] Verify backup snapshots before exposing them for download.
- [x] Add API route inventory, OpenAPI JSON, and route coverage test.
- [ ] Generate and commit a complete dependency lockfile in a network-enabled build environment.
- [ ] Run full typecheck, automated tests, production build, dependency audit, and staging smoke tests.

## Phase 2 — Complete administrative control plane

- [x] Centralize configurable checkout, order, tax, delivery, seller, commission, fee, and inventory controls for the currently implemented workflows; return lifecycle still needs implementation.
- [x] Add strict server-side settings allowlisting, field validation, transactional persistence, and admin action logging; sensitive-setting preview is still pending.
- [ ] Add configurable customer and seller verification requirements.
- [x] Add administrative controls for the currently supported payment method (COD), guest checkout, order limits, delivery slots, and stock tracking; online payment provider configuration remains pending.
- [x] Enforce transactional order-status inventory effects; returned orders are terminal, cannot be cancelled after dispatch, and returned stock is not automatically made sellable. COD collection is restricted to delivered COD orders and logged atomically.
- [x] Restrict line-item edits to pending/confirmed orders to prevent post-fulfillment inventory and accounting mutations.
- [x] Make automatic backup enablement, interval (1–168 hours), and verified snapshot retention (1–90) administrator-configurable; restore automation remains pending.
- [ ] Add a guarded restore/reset workflow with pre-operation backup, typed confirmation, restart orchestration, audit trail, and recovery procedure. Read-only integrity diagnostics and backup verification are implemented.
- [ ] Add configurable notification templates and delivery channels.

## Phase 3 — Financial correctness

- [x] Add a double-entry immutable journal, chart of accounts, balanced-posting triggers, and order-delivery/COD-collection/return postings.
- [x] Add integer minor-unit mirrors for product, order and order-item money columns, with compatibility triggers and reconciliation checks; legacy floating-point fields remain for compatibility.
- [x] Add manual bank-transfer payment intents, customer reference submission, owner verification, signed normalized event inbox, event deduplication, and integer-minor-unit matching; provider-native authorization/capture, direct settlement lookup, automated gateway refund, chargeback, and provider reconciliation adapters remain pending.
- [x] Add seller payable statements, payout requests, reserved-balance checks, primary-admin approval/rejection, manual paid confirmation and payout journals. Automated bank/mobile-money disbursement and actual gateway refunds remain pending.
- [x] Add an evidence-backed, immutable opening-balance reconciliation workflow for historical seller deliveries; automatic legacy posting remains intentionally disabled.
- [x] Add 30-day order idempotency, unique payment intent per order, signed webhook event deduplication, and notification outbox idempotency; provider-side settlement and payout idempotency still require real adapters.
- [x] Add automated tests for balanced journals, posted-entry immutability, minor-unit mirrors, delivery recognition, COD collection, return accounting and seller payout balance reservations. Partial refunds, chargebacks and concurrent settlement tests remain pending.
- [ ] Complete endpoint-specific success/error response schemas for the full API inventory; financial, refund, shipment and newly added settings controls have explicit contracts, but several existing legacy endpoints still need exact response envelopes.

## Phase 4 — Logistics and post-order operations

- [x] Add a normalized, HMAC-signed carrier event receiver, provider-scoped event deduplication, exact tracking-number matching, append-only event history, and server-side transition checks; direct courier adapters, provider credentials, and label generation remain pending.
- [ ] Add courier label generation and provider-synchronized tracking events; manual shipment records, HTTPS tracking URLs, transition validation, append-only event history, and order-delivery prerequisites are implemented.
- [ ] Add partial fulfillment and split shipment support.
- [x] Add customer-owned partial/full refund requests, an owner-reviewed queue, evidence-backed manual paid confirmation, refund liability journals, and payout-reservation safeguards.
- [ ] Add customer return authorization, inspection, replacement, dispute and evidence workflows beyond the existing terminal order-return accounting state.
- [ ] Add warehouse and multi-location stock reservation and transfer workflows.
- [x] Add owner-configurable refund enablement, request window (1–365 days), request count (1–20), and manual shipment tracking enablement; server and SQLite enforce these policies and historical records remain readable.

## Phase 5 — Marketplace trust and customer experience

- [x] Add verified-purchase product reviews, seller responses, public review summaries, moderation, and immutable purchase evidence.
- [x] Add customer support cases, customer/admin message threads, private internal notes, assignment, priority, status history, and owner-configurable open-ticket limits.
- [x] Add order disputes with customer submission, seller response, administrator resolution, delivery-window enforcement, and immutable evidence.
- [x] Add owner-configurable review, support, dispute, and risk policies with server-side and SQLite enforcement.
- [x] Add configurable risk signals for order/refund velocity and order totals, deduplicated evidence, and an administrator review queue; signals are review-only and never automatically block accounts or funds.
- [x] Add dedicated staff assignment lookup that exposes only active staff IDs and display names to authorized trust operators.
- [x] Add field-level API documentation and OpenAPI contracts for all new trust/safety operations, plus endpoint coverage tests.
- [x] Add shop-level aggregate ratings from published verified-purchase reviews to shop and product responses.
- [x] Add product questions and seller answers with administrator moderation, plus structured marketplace abuse reports.
- [x] Add wishlist, immutable saved-cart snapshots, price/stock alerts, and per-customer notification preferences.
- [x] Enforce owner-controlled feature switches and per-customer caps in both server validation and SQLite triggers.
- [x] Apply order-update preferences to order receipts and carrier events, and support-update preferences to non-internal staff replies; product alerts also honor per-channel preferences.
- [x] Add private evidence uploads for support/dispute cases with case-scoped authorization, content-signature validation, mandatory ClamAV scanning, private storage, retention expiry, orphan cleanup, and verified backup sidecars.

## Phase 6 — Scale and operations

- [x] Add SQLite query-plan review scripts and a read-only HTTP load-test harness; realistic financial concurrency tests and capacity thresholds remain pending.
- [x] Add shared-database rate-limit storage and durable lease-based background jobs with retries and scheduled backup work.
- [x] Add a local storage adapter and optional HTTPS CDN URL prefix; remote object storage remains pending.
- [x] Add structured request/operation metrics, health diagnostics and an owner-only operations dashboard; distributed tracing and alerting remain pending.
- [ ] Move to a client/server database architecture only when measured workload, concurrency, backup, or operational needs justify it.
- [ ] Add disaster recovery, off-host backups, restore automation, and release rollback drills.

## Release gate

Every phase must include migration review, backward compatibility review, endpoint documentation updates, authorization tests, data-integrity tests, staging verification, and a rollback/restore plan. No phase is complete merely because the interface has been added.

## Phase 7 — Payment, shipment events, and notification delivery

- [x] Add owner-controlled manual bank-transfer checkout, customer payment-reference submission, and a primary-admin verification queue.
- [x] Derive payment intent amounts from persisted integer minor units and enforce paid-before-delivery / refund-before-cancellation rules in application code and SQLite triggers.
- [x] Distinguish customer advances from delivered-order receivable clearing, and recognize a refund liability when a paid advance order is returned.
- [x] Add signed normalized payment and carrier webhook boundaries with timestamp freshness, HMAC verification over provider identity plus exact request bytes, event deduplication, and durable outcomes.
- [x] Add a durable notification outbox with immutable payloads, idempotency keys, bounded retries, generic email/SMS gateway contracts, and owner retry controls.
- [x] Document new API operations and request/response schemas in OpenAPI 3.1 and `docs/API.md`; route and static contract tests cover the new boundaries.
- [ ] Implement provider-native payment and courier adapters, settlement/chargeback reconciliation, courier labels, and provider-side signature verification/mapping.
- [ ] Run live end-to-end staging tests with real merchant/courier credentials and full dependency-installed build/test commands.


## Phase 8 — Customer engagement and marketplace retention

- [x] Add customer-owned wishlist entries with unique product membership and owner-configurable per-customer caps.
- [x] Add saved-cart snapshots using integer minor-unit prices; restore merges into the live cart and revalidates current stock and limits.
- [x] Add price-below and back-in-stock subscriptions with immutable subscription identity, database state-transition guards, idempotent background scans, and channel-preference checks.
- [x] Add customer product questions, seller-only one-time answers, administrator moderation, and customer question history.
- [x] Add shop-level rating count and average based on published verified-purchase reviews.
- [x] Add customer abuse reporting, one-report-per-target constraint, owner-configured daily caps, and private administrator resolution notes.
- [x] Add customer notification preferences and apply them to order receipt, shipment updates, support replies, and product alerts.
- [x] Add primary-administrator controls for enablement and all customer limits; expose only public enablement flags to storefront clients.
- [x] Document each new endpoint, request/response model, auth/CSRF behavior, error condition, and owner setting in `docs/API.md` and OpenAPI 3.1.
- [x] Add private evidence-file storage with malware scanning, retention policy, and matching evidence backup snapshots.
- [ ] Implement a marketing campaign sender; promotional preferences are stored but no campaign dispatch is included in this phase.
- [ ] Run full dependency-installed typecheck, full runtime suite, production build, browser end-to-end tests and concurrent staging tests.


## Phase 9 — API contract completion and release verification

- [ ] Replace remaining generic success envelopes with exact field-level response schemas for the 118 legacy operations identified by the Phase 8 OpenAPI audit.
- [x] Re-check customer notification preferences immediately before outbox delivery; opted-out or ineligible accounts suppress queued records in a terminal outbox state.
- [ ] Add executable request/response contract tests for account, authentication, catalogue, admin, seller, cart and order operations.
- [ ] Complete dependency-installed lint, runtime tests and client/server production builds.
- [ ] Run browser end-to-end checks and database-backed concurrency tests against a disposable staging database.
- [ ] Document and verify migration/backup/restore procedures on the actual hosting environment.
- [x] Add fail-closed bKash and Nagad provider slots with server-side credential placeholders, safe readiness reporting and explicit adapter registration seams; actual provider-native APIs remain pending.


## Phase 10 — Production release baseline

- [x] Add a fail-closed production startup preflight for runtime, bootstrap secrets, HTTPS cookies, CORS, integration secrets, payment gateway switches, writable storage and build artifacts.
- [x] Pin the tested Node runtime baseline and declare supported Node engine requirements.
- [x] Add a single release verification command for typechecking, full tests, production build and dependency audit.
- [x] Expand CI to run the complete dependency audit and production preflight using isolated CI-only values.
- [ ] Complete a green network-enabled CI run with all dependencies installed.
- [ ] Complete staging browser journeys, financial concurrency/reconciliation tests, verified restore and rollback drills.


## Phase 11 — Authentication and request-origin hardening

- [x] Serialize failed-login counter updates for customer, seller and administrator accounts so concurrent failures cannot lose increments.
- [x] Reset expired login lockouts safely and retain the existing five-failure / 15-minute lockout policy.
- [x] Stop trusting raw `X-Forwarded-Host` request headers in same-origin CORS and CSRF checks; rely on the HTTP `Host` authority or explicit CORS allowlist.
- [x] Add source-contract and HTTP integration regression coverage for spoofed forwarded-host headers and finance-staff payout restrictions.
- [ ] Run dependency-backed database, server integration, full typecheck and production build in a network-enabled CI environment.


## Phase 12 — Financial identity and reconciliation hardening

- [x] Freeze order money, payment identity and order items after payment-intent creation or financial posting at the SQLite trigger layer.
- [x] Create bank-transfer payment intents after initial order lines are committed within the checkout transaction.
- [x] Reject admin item edits for bank-transfer orders and orders with financial postings while keeping administrative notes editable.
- [x] Make journal idempotency content-aware so source-key replays with changed financial entries fail closed.
- [x] Add reconciliation counters for payment-intent amount/currency mismatches, receipt status/journal mismatches, payout journal mismatches, refund disbursement mismatches and payout reservations above payable.
- [x] Block seller payout approval and payment while any reconciliation counter is non-zero; allow rejection to release a reservation.
- [x] Add focused runtime tests and an isolated SQLite migration-verification script.
- [ ] Run dependency-backed Phase 12 tests, semantic typecheck, production build and staging financial workflows in network-enabled CI.


## Phase 13 — End-to-end marketplace workflow hardening

- [x] Enforce a strict order fulfillment transition matrix in the server for customer/admin/seller workflows.
- [x] Align seller and administrator order status controls with server transition rules.
- [x] Add HTTP integration scenarios for customer cart/order ownership/cancellation and guest tracking.
- [x] Add seller onboarding, administrator approval, catalogue setup, and shop-tenant isolation scenarios.
- [x] Add administrator and seller order fulfillment plus COD collection scenarios.
- [ ] Execute the expanded HTTP suite, full typecheck, production builds and dependency audit on a clean network-enabled runner.
- [ ] Run multi-shop checkout, concurrent stock contention, customer browser journey and seller browser journey on staging.


## Phase 14 — Private trust evidence and operations

- [x] Add case-scoped customer, seller and trust-staff evidence upload/list/download operations.
- [x] Validate file signatures, scan uploads through ClamAV, and fail closed on scanner outage or invalid responses.
- [x] Store evidence outside public uploads with restricted permissions, checksums, expiry and orphan cleanup.
- [x] Include evidence manifests and content-addressed blobs in verified backup sets.
- [ ] Run live ClamAV, cross-role access, retention, backup verification and full staging restore drills.

## Phase 15 — Storefront and workspace user experience

- [x] Establish a cohesive evergreen/ivory visual system with consistent surface, border, radius and shadow tokens.
- [x] Refine the responsive home hero, category browsing, curated product grid, shop cards and secondary promotional banner.
- [x] Rebuild product cards with clearer information hierarchy, offer labels, pricing and add-to-cart actions.
- [x] Apply responsive product-grid and product-detail refinements to catalogue and shop pages.
- [x] Reduce the storefront navigation height while preserving search, category, cart, account and language access.
- [x] Apply a shared visual shell to seller and administrator navigation, headers, KPI cards, tables and form surfaces.
- [x] Add asynchronous image decoding and eager-image fetch priority in the shared media component.
- [x] Add a dependency-free UI contract verifier to the release gate.
- [ ] Complete browser-based responsive review and accessibility checks at mobile, tablet and desktop breakpoints.
- [ ] Complete dependency-installed semantic typecheck, full runtime suite, production builds, npm audit and staging performance tests.


## Phase 16 — Platform governance and PostgreSQL migration readiness

- [x] Add owner-only Platform Control Center for platform availability, checkout, seller/customer onboarding, marketplace features, trust controls, communications, event receivers and backup policy.
- [x] Add server-enforced read-only maintenance mode that preserves owner administration, safe reads, logout and signed webhook handling.
- [x] Add owner-controlled customer registration switch and enforce it on the signup endpoint.
- [x] Enforce the existing accepting-orders switch at the final server-side order-placement boundary.
- [x] Surface maintenance state and customer-registration availability in the storefront; provide seller/customer-facing maintenance notices.
- [x] Record control changes through the existing transactional administrator settings audit path; keep secrets in server environment configuration.
- [x] Add SQLite-to-PostgreSQL coupling audit and a checksum/row-count manifest export utility for a future controlled migration.
- [x] Document a PostgreSQL repository refactor, schema translation, snapshot import, reconciliation, cutover and rollback strategy.
- [ ] Introduce asynchronous repositories and move raw SQLite statements out of controllers/services.
- [ ] Author and test the complete PostgreSQL migration set and importer; PostgreSQL is not a supported runtime dialect yet.
- [ ] Run dependency-backed full typecheck, runtime tests, production build, browser QA, live backup restore and staging security/concurrency tests.


## Phase 17 — PostgreSQL repository groundwork

- [x] Introduce an asynchronous repository contract for platform settings and preserve atomic settings/audit writes in SQLite.
- [x] Add a static PostgreSQL coupling audit and migration-snapshot export.
- [ ] Continue moving all account, commerce, finance, trust and operations SQL out of controllers/services.

## Phase 18 — Identity and persistent session foundation

- [x] Add an asynchronous identity repository contract and SQLite adapter for customer, administrator/staff and seller authentication lookups.
- [x] Persist server-side sessions and require a matching `sid` record on every authenticated request.
- [x] Revoke the current session on logout; revoke prior sessions on password changes and customer password reset.
- [x] Rotate token versions after customer block/unblock and seller status/access changes.
- [x] Add account deletion cleanup triggers and migration/adaptor verification.
- [ ] Move customer/seller account creation, profiles, password-reset persistence and staff CRUD behind repositories.
- [x] Add owner-facing active session inspection and per-session revocation controls (Phase 19).
- [ ] Complete dependency-backed HTTP authentication tests, semantic typecheck, production builds and staging security tests.


## Phase 19 — Security Centre and identity operations

- [x] Record session IP/user-agent metadata and masked failed-login events with a 90-day security event retention window.
- [x] Add owner-only session inventory, per-session/account revocation, lockout inventory and lockout clearing.
- [x] Add Security Centre UI, event filters, activity metrics and explicit owner-session preservation.
- [x] Add migration, adapter, route-contract and API/OpenAPI verification.
- [ ] Complete dependency-backed HTTP route tests, semantic typecheck, production builds, dependency audit and browser QA.
- [ ] Move customer/seller/staff identity mutation operations and password-reset storage behind asynchronous repositories (Phase 21+).


## Phase 20 — Identity directory and account activity

- [x] Route customer, seller and staff directory reads through the asynchronous identity repository contract.
- [x] Preserve customer search/filter/sort/pagination and userbase metrics in the SQLite adapter.
- [x] Preserve seller status/search filters and merchant metrics in the SQLite adapter.
- [x] Add primary-administrator-only account activity timelines combining account, security, administrator and customer order events.
- [x] Add shared Account Activity UI to customer, seller and staff administration lists.
- [x] Add migration 21 timeline indexes and OpenAPI coverage.
- [ ] Move customer block/unblock and password-reset persistence behind identity repositories.
- [ ] Move seller review/suspension transaction and session invalidation behind identity repositories.
- [ ] Move staff create/update/delete and role invariants behind identity repositories.
- [ ] Add editable identity profile operations with verified-contact safeguards.
- [ ] Complete dependency-backed semantic typecheck, runtime suite and production build.

## Phase 21 — Transactional identity administration

- [x] Move staff creation/update/deletion, customer blocking and password-reset mutations, and seller approval/rejection/suspension behind the asynchronous identity repository.
- [x] Commit account state, session invalidation, security events and administrator audit records in one immediate SQLite transaction.
- [x] Preserve last-owner safeguards and single-active reset-token behavior.
- [x] Prevent credential-bearing reset responses from being cached; remove reset tokens from browser history after capture.
- [ ] Complete dependency-backed identity HTTP tests, semantic typecheck and browser verification.

## Phase 22 — Checkout transaction architecture

- [x] Introduce asynchronous `CheckoutRepository` contract and retain SQLite as the only active adapter.
- [x] Extract pure pricing calculation over an immutable snapshot.
- [x] Make idempotency replay return the original committed order before current checkout policy/pricing side effects.
- [x] Commit stock deduction, coupon use, order/item writes, manual bank-transfer intent, status history, cart clearing and replay response in one immediate transaction.
- [ ] Add and execute real SQLite checkout integration, parallel stock contention and browser checkout tests on a dependency-complete staging environment.
- [ ] Add PostgreSQL checkout adapter only after equivalent row-locking and constraint tests exist.

## Phase 23 — Production operations and deployment readiness

- [x] Add durable worker heartbeat registry, lifecycle state and stale-worker diagnostics (migration 22).
- [x] Make `/api/ready` check database reachability, exact registered migration and local worker heartbeat; keep `/api/health` as liveness only.
- [x] Add owner-only operational view for process/event-loop metrics, queue backlog/leases/failures, worker fleet, backup age and storage availability.
- [x] Add isolated SQLite/evidence restore drill that verifies hashes and opens a temporary restored copy without touching the live database.
- [x] Add read-only staging smoke test for liveness, readiness and OpenAPI; require HTTPS for non-loopback hosts.
- [x] Add operations and smoke contract tests to the CI/release scripts.
- [ ] Execute semantic typecheck, full runtime tests, production bundles, dependency audit and native restore drill on a network-enabled runner.
- [ ] Rehearse off-host backup recovery, browser E2E, load/concurrency tests and target-host staging deployment.

## Phase 24 — Final production release gate

- [x] Pin the CI baseline to patched Node.js 26.15.0 LTS and make production preflight reject outdated or non-LTS runtimes; document patched 22.x/24.x fallback floors.
- [x] Move TypeScript declaration packages and frontend build-only packages into `devDependencies` so production installs do not include build tooling.
- [x] Add strict npm engine, TLS and peer-dependency policy; add weekly Dependabot updates for npm and GitHub Actions.
- [x] Consolidate dependency-free source, migration, repository, security, checkout, worker and operations checks into `npm run verify:contracts`.
- [x] Define `npm run verify:release` as the full release gate and run it in CI after `npm ci`; run production preflight with isolated CI storage paths.
- [x] Repair stale source-contract tests that still expected checkout and settings SQL in their pre-repository controller/service locations.
- [x] Add release notes, a deployment checklist, an explicit verification report and a fail-closed NO-GO decision when required gates are unverified.
- [x] Run the complete dependency-free contract chain; validate package/lock/OpenAPI JSON, CI/Dependabot YAML, script syntax and TypeScript syntax.
- [ ] Complete clean dependency installation on Node.js 26.15.0 and resolve all semantic typecheck, full-test, build and vulnerability findings.
- [ ] Run every migration from an empty database and rehearse an upgrade from the latest Phase 23 snapshot using the complete native dependency set.
- [ ] Execute native backup/restore and rollback drills, including uploads, private evidence, secrets and deployment configuration.
- [ ] Execute customer, seller, administrator, checkout, order, refund, shipment, support and trust workflows in browser-based staging tests.
- [ ] Run security, authorization, concurrency, performance and accessibility verification on the target host.
- [ ] Deploy to the actual hosting environment and pass liveness/readiness/smoke checks.
- [x] Record a formal go/no-go report; release remains NO-GO while critical release gates are unverified.
