# Al Bazar Phase 11 — Authentication and request-origin hardening

## Changes

- Added `server/src/services/loginAttempts.ts` as the shared account lockout service for customers, sellers and administrators.
- Failed-password updates now run in an SQLite `BEGIN IMMEDIATE` transaction. This prevents concurrent login attempts from overwriting increments and skipping the account lockout threshold.
- Preserved the existing policy: five failed attempts trigger a 15-minute lock. Expired or malformed lock timestamps reset the failure sequence.
- Replaced raw `X-Forwarded-Host` use in CORS and CSRF same-origin checks with the actual HTTP `Host` header. Explicit `CORS_ORIGIN` allowlists continue to work.
- Added unit coverage for customer/seller lockout thresholds, concurrent-lock observations, and expiry reset.
- Added HTTP integration coverage for a spoofed `X-Forwarded-Host` header and a finance staff account attempting to approve seller payouts.

## Deployment notes

No database migration is required. Existing `failed_login_attempts` and `locked_until` fields are reused. When the application is behind a reverse proxy, configure the proxy to preserve the public `Host` header. When a separate trusted frontend origin is required, configure its exact HTTPS origin in `CORS_ORIGIN`.

## Compatibility

No API paths or request/response payloads changed. Authentication continues to use the same cookies and the same five-failure / 15-minute account lockout policy.
