# Security and database operations

## Implemented safeguards

- Production startup rejects a missing or short session-signing secret.
- Initial administrator environment credentials must be supplied together; configured passwords require at least eight characters with a letter and a digit.
- Production refuses first startup without either valid environment-based administrator provisioning or a separate high-entropy setup token. After a primary administrator exists, bootstrap secrets can be removed; the database startup guard prevents an empty production instance from exposing tokenless administrator setup.
- Customer, seller, staff, and administrator sessions use separate HttpOnly cookies and versioned sessions.
- Passwords are hashed with bcrypt. Password reset tokens are stored as SHA-256 hashes, expire, and are claimed once inside an immediate transaction.
- Unsafe API requests pass origin/referer or custom-header CSRF checks.
- SQLite foreign keys, WAL journaling, full synchronous durability, a bounded busy timeout, and startup quick-check are enabled.
- Schema migrations re-check their ledger inside immediate transactions to serialize concurrent application starts.
- Backups use SQLite's online backup API and are integrity-checked before being made available; backup directories and files receive restrictive POSIX permissions where supported.
- Image decoding is constrained by file size, format, and pixel count; accepted images are resized and re-encoded.
- Admin and seller API responses are marked non-cacheable.
- Administrator settings updates use a strict key allowlist, per-field validation, an immediate database transaction, and an administrative audit entry committed in the same transaction.
- Order creation supports scoped 30-day idempotency keys to prevent duplicate orders on client retries.
- Inventory deduction/restoration follows the configured stock-tracking policy consistently across checkout, customer cancellation, administrator status changes, seller status changes, and administrator order edits. Returned orders are terminal; dispatched orders cannot be cancelled; returned goods are not automatically restored to sellable stock; order item edits are limited to pending/confirmed orders.
- Backup snapshots are verified using both SQLite integrity and foreign-key checks; administrators can run read-only live database and backup diagnostics. Backup listing, pruning, and download resolution reject symbolic links and non-regular files.
- Seller onboarding can be paused by an administrator; new seller commission, fee, minimum-order, and service-scope defaults are administrator-configurable and range-validated on the server.
- Payment and shipment webhooks require a fresh timestamp and HMAC-SHA256 over timestamp, provider code, and exact raw request bytes; provider event IDs are deduplicated and payload-hash mismatches return a conflict.
- Manual bank-transfer references are globally unique across payment intents, and SQLite prevents an unpaid transfer order from being delivered or a paid transfer order from being cancelled without refund handling.
- Notification messages are persisted in an immutable outbox with stable idempotency keys; configured gateway requests have bounded timeouts and retry limits.

## Required production controls

1. Use HTTPS and set `COOKIE_SECURE=true`.
2. Generate a unique `JWT_SECRET` of at least 32 characters. Never reuse a development secret.
3. On first startup, provision the primary administrator with `ADMIN_EMAIL` + `ADMIN_PASSWORD` or a unique `SETUP_TOKEN` of at least 32 characters. Remove bootstrap secrets after the administrator has been created; future production starts verify that the database already contains a primary administrator.
4. Keep `data/`, `backups/`, and `uploads/` outside any directly served static directory. Restrict filesystem access to the application account.
5. Keep the application to one active writer process while using SQLite. Do not run multiple independent app instances against a shared SQLite file on network storage.
6. Create a backup before each release. Periodically restore a backup to a separate staging database and verify application-level records, not just SQLite integrity.
7. Keep production secrets out of source control, logs, screenshots, and support messages.
8. Configure exact CORS origins only when cross-origin browser access is required.
9. Monitor disk space, database size, backup age, process memory, error rates, and failed authentication attempts.
10. Run `npm ci` and `npm run verify:release` in the release pipeline. The production launcher and PM2 profile also run `scripts/preflight-production.mjs` before starting the server.

## Known limits that must be addressed before high-volume financial operations

- Sensitive rate-limit counters are stored as HMAC-keyed records in the local SQLite database and shared by processes using the same database file. The general high-volume API limiter remains process-local. Multi-host deployments still require a dedicated shared rate-limit store.
- SQLite serializes writes. Current SQLite operation is suitable for a controlled single-instance deployment, but throughput and lock behavior must be load-tested using realistic concurrent checkouts before committing to a traffic target.
- Legacy catalogue/order columns retain SQLite `REAL` compatibility fields, while the financial ledger and payment-intent snapshots use validated integer minor units. The configured accounting scale currently assumes two decimal places; other currency exponents need explicit support before settlement.
- Checkout supports Cash on Delivery and owner-enabled manual Bank Transfer. Transfer references require primary-admin verification or a trusted normalized webhook; the system does not include a direct payment-provider SDK, online card/mobile-wallet authorization/capture, automatic refund disbursement, or automatic seller payouts. Manual refund and payout records are not proof of external transfer unless staff records verified evidence.
- Backups are integrity-checked, but automated restore drills and off-host backup replication still need operational setup.
- The test suite is an initial foundation, not comprehensive integration, authorization, provider, concurrency, or load coverage. This release has focused static contract tests and a migration simulation; full dependency-installed tests/build and staging provider tests remain release gates.

Do not describe the system as production-certified or high-scale-ready until these limits have been tested and closed.


## Backup policy controls

The primary administrator can enable or disable automatic snapshots, set an interval of 1–168 hours, and retain 1–90 verified snapshots. The scheduler re-reads policy settings every five minutes while running. Manual backup creation remains separate from the automatic schedule. Snapshot pruning occurs only after a new snapshot has been created and verified.


### Origin validation and login lockout

- Same-origin CORS and CSRF checks compare the request `Origin`/`Referer` with the actual HTTP `Host` header or an explicit `CORS_ORIGIN` allowlist. The application does not use raw client-supplied `X-Forwarded-Host` values for those security decisions. Configure the reverse proxy to preserve the public `Host` header, or set the exact public origin in `CORS_ORIGIN` when the upstream changes it.
- Customer, seller and administrator failed-password counters are incremented inside an SQLite `BEGIN IMMEDIATE` transaction. This prevents parallel login attempts from overwriting one another and bypassing the five-failure, 15-minute account lockout. Expired lock timestamps start a new failure sequence.

## Persistent authentication sessions (Phase 18)

Customer, seller and administrator/staff JWT cookies are now backed by persisted server-side `auth_sessions` records. Every authenticated request validates the session ID, identity type, identity ID, token version, revocation state and expiry. A cookie alone is not sufficient to authorize a request.

Logout revokes the current session. Password changes and resets revoke prior sessions. Account block/unblock and seller access-status changes rotate token versions so a previously blocked or suspended identity cannot regain access with an old cookie. Existing pre-Phase-18 JWTs do not contain session IDs and must be replaced by a fresh sign-in after deployment.

See `docs/AUTH-SESSION-ARCHITECTURE.md` for the session data model, deployment behavior, and remaining limitations.


## Security Centre and session operations (Phase 19)

The primary administrator can inspect active, revoked and expired customer/seller/staff sessions at `/admin/security`, revoke individual sessions, revoke sessions for an account, review sign-in events, and clear login lockouts. All `/api/admin/security/*` routes require the primary administrator; moderator permissions are insufficient. The current owner session is protected from revocation, including when the owner revokes all sessions for their own account.

Session IP addresses and user-agent strings are sensitive operational metadata. The Security Centre is owner-only, failed-login identifiers are masked before storage, and security events are purged after 90 days when new events are written. Clearing a lockout does not unblock a disabled customer/staff account or unsuspend a seller. A revoked session is rejected on its next authenticated request; already-rendered or cached browser content cannot be remotely withdrawn.

See `docs/PHASE19-RELEASE-NOTES.md` and `docs/PHASE19-VERIFICATION.md` for behavior and release checks.

## Identity timelines and account administration (Phase 20)

The customer, seller and staff directory read paths are routed through the asynchronous identity repository interface. SQLite is still the active implementation. The primary-administrator-only `/api/admin/identity/:accountType/:accountId/timeline` endpoint combines account creation, security events, administrator audit actions and customer order history. It excludes raw IP addresses, session IDs and authentication secrets. Timeline views are themselves recorded in the administrator audit log. Account timelines must not be exposed to moderator roles or public account endpoints.
