# Phase 19 — Primary administrator Security Centre

## Delivered

- Added migration 20 with request IP/user-agent columns on persistent sessions and a constrained `security_events` audit table.
- Extended the asynchronous identity repository and SQLite adapter with owner-facing session inventory, per-session and account-level revocation, security event history, active lockout inventory, lockout clearing and security overview queries.
- Record masked identifiers for failed authentication attempts across customers, sellers and administrators; capture session connection metadata at creation.
- Write security events transactionally with session creation/revocation and owner-directed session/lockout actions.
- Added `/admin/security`, protected by `SuperAdminGate`, with active/revoked/expired session filters, account search, session revocation, activity filters, lockout inventory and lockout-only unlock.
- Added owner-only API endpoints under `/api/admin/security/*`, protected by the existing admin authentication, CSRF and sensitive-action rate-limit middleware.
- Preserve the current primary administrator session when revoking all sessions for their own account; block direct revocation of the currently used session.
- Keep security event history for 90 days and expose connection metadata only to the primary administrator.
- Updated API/OpenAPI documentation, release checks and migration verifiers.

## Security behavior

- Revoking a session invalidates it on its next authenticated API request. It cannot remotely clear browser content already cached on the device.
- Clearing a login lockout resets the failed-password counter and lock timestamp only. It does not lift an account block or seller suspension.
- Existing sessions created before migration 20 remain in the table with empty IP/user-agent fields; newly created sessions capture request metadata.
- Failed-login identifiers are masked before persistence. IP and user-agent data are considered sensitive operational metadata and retained in the security event window.
- The 24-hour failed-sign-in metric counts `login_failed` records only. The separate `account_locked` event remains visible in the event feed without double-counting the attempt that caused it.

## Deployment notes

1. Back up the SQLite database before deployment.
2. Deploy the complete Phase 19 source and allow migration 20 to apply.
3. Existing session cookies remain valid; no forced global sign-in is introduced by migration 20. Sessions with old metadata display `Not recorded` until a new session is created.
4. Verify owner-only access to `/admin/security` and `/api/admin/security/*` using an owner account and a moderator account.
5. Revoke a test session, verify that the next authenticated request is rejected, and confirm that the currently used owner session cannot be revoked from the page.
6. Test lockout clearing on a staging account and verify that suspension/block state remains unchanged.

## Verification status

Dependency-free contract checks, SQLite migration simulations, repository adapter checks and TypeScript syntax transpilation pass in the development environment. Full semantic typecheck, full HTTP authentication/security suite, production builds, dependency audit and browser QA still require dependency installation and a staging environment. This phase is not a production certification.
