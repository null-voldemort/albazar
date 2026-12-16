# Phase 18 release notes — Identity and persistent sessions

## Summary

Introduces a database-neutral identity repository and persistent server-side session records for customer, seller and administrator/staff identities. SQLite remains the only supported runtime database.

## Changes

- Added the Promise-based `IdentityRepository` contract and SQLite adapter.
- Moved customer, administrator and seller sign-in lookups behind the repository.
- Moved failed-login increments and successful-login counter reset behind the repository.
- Added migration 19 with `auth_sessions`, expiry/account indexes, account state invalidation triggers and identity deletion cleanup triggers.
- Added random session identifiers (`sid`) to signed JWTs.
- Updated customer/admin/seller authentication middleware to verify live server-side sessions asynchronously.
- Logout revokes the current session. Password changes and customer password reset revoke all prior sessions.
- Updated Express 4 routes to wrap asynchronous authentication, account-change, customer-block, seller-review and staff-session-revocation handlers so rejected promises reach the centralized error handler.
- Added repository, migration and identity contract verification scripts.

## Deployment note

Migration 19 is additive. Existing cookies do not contain a session ID and will be rejected after the release. All account types must sign in again once after deployment. Back up the SQLite database before deployment and verify migration 19 is applied.

## Not included

PostgreSQL runtime support, account creation/profile/password reset repository conversion, per-device session management UI, configurable session lifetime and full dependency-backed release certification are not included in Phase 18.
