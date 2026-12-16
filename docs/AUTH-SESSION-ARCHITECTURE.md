# AlBazar authentication and session architecture

## Phase 18 status

Phase 18 introduces a database-neutral, Promise-based identity repository and persistent server-side sessions for customer, administrator/staff, and seller accounts. SQLite remains the only supported database adapter.

## Session model

The browser continues to receive an HttpOnly JWT cookie. The signed JWT now contains:

- `sub`: account identifier
- `role` and `tokenType`: identity type
- `tv`: current account token version
- `sid`: random UUID identifying one persisted session
- JWT expiry: seven days

Migration 19 creates `auth_sessions`. The database stores the session ID, identity type and ID, token version, creation time, last activity, expiry and revocation metadata. Session records intentionally do not store IP addresses or raw user-agent strings.

On each authenticated request, middleware verifies the JWT and then checks that the matching server-side session exists, belongs to the same identity/type, has the same token version, has not been revoked and has not expired. A valid session's `last_seen_at` is refreshed at most once per five minutes to limit write amplification.

## Invalidation behavior

- Logout revokes the current session before clearing the cookie.
- Password changes revoke all prior sessions, then create a new session for the current browser.
- Customer password reset increments the account token version and revokes all persisted sessions.
- Administrator session revocation invalidates the account token version and revokes stored sessions. The owner-only staff session-revocation endpoint uses the same Express async error wrapper as the other mutation handlers.
- Customer block/unblock transitions increment token version through a database trigger. Unblocking does not restore old cookies.
- Seller block/status transitions increment token version. Approval, rejection, suspension and unsuspension require a fresh sign-in.
- Deleting a user or seller removes the matching stored session records through database triggers.
- Expired and old revoked session records are pruned opportunistically during session creation. They are not used for authentication once expired/revoked.

## Deployment impact

Migration 19 is additive to the existing SQLite database. Existing JWTs do not contain `sid` and are intentionally rejected after this release. Customers, sellers, staff and administrators will need to sign in again once after deployment. Existing accounts, passwords, orders and financial records are not modified by this migration.

Take a verified backup before deploying any migration. Verify that migration 19 appears in the SQLite migration history after migration 18.

## Repository boundary

- Contract: `server/src/repositories/identityRepository.ts`
- SQLite adapter: `server/src/db/sqlite/identityRepository.ts`
- Composition root: `server/src/repositories/index.ts`
- Session service: `server/src/services/authSessions.ts`
- Lockout service: `server/src/services/loginAttempts.ts`

The contract is asynchronous so it can be implemented by a future PostgreSQL adapter. The SQLite adapter currently uses `better-sqlite3` synchronous calls internally, serialized write transactions and the existing SQLite account/token-version columns.

## Current limitations

- PostgreSQL is not an active runtime option. Identity account creation, password reset storage and profile updates still have direct SQLite operations outside this repository slice.
- The platform does not yet expose a per-device session list or self-service "sign out other devices" interface.
- The seven-day session lifetime is fixed in code in this phase; administrator-configurable session policy and per-role concurrent-session limits are not yet implemented.
- Session records store an account type and ID rather than a direct foreign key because users and sellers are separate identity tables. Deletion triggers maintain cleanup.

Do not configure `DATABASE_URL` or deploy a PostgreSQL adapter based on this groundwork alone.

## Verification

Run:

```bash
npm run verify:identity
```

The verification set covers repository contracts, adapter behavior, session scope/revocation and migration 19 constraints/triggers. Full application tests, semantic typechecking and production builds remain separate release gates.
