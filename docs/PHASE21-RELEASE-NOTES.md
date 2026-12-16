# Phase 21 — Transactional identity administration

## Delivered

- Added Promise-based identity repository contracts for staff, customer security and seller review mutations.
- Moved staff creation, access/permission updates, deletion and session revocation from controllers into the SQLite identity adapter.
- Moved customer block/unblock, administrator-issued reset-token creation and temporary-password updates into the repository.
- Moved seller approval, rejection, suspension and unsuspension into the repository.
- Made identity change, session revocation, security event (where appropriate) and administrator audit writes atomic in immediate transactions.
- Added last-active-owner, self-disable, self-downgrade and self-delete safeguards in the repository transaction.
- New administrator reset tokens invalidate earlier unused reset links; only the token hash is stored. The one-time response uses no-store/no-referrer headers, and the reset page removes the token query parameter from browser history after copying it into component state.
- Updated legacy verification contracts to recognize repository-owned revocation and added Phase 21 release gates.

## Compatibility

No schema migration is required. Existing API paths and request shapes are preserved. SQLite remains the only supported runtime adapter.

## Deployment note

No new environment variables are required. Deploy the complete application build and run the normal migration runner (no new migration in this phase). The raw reset token remains available in the one-time administrator response only. That response is marked no-store/no-referrer, and the reset page removes the token query parameter from browser history once it has read the token.

## Verification

See `docs/PHASE21-VERIFICATION.md`. Full semantic typecheck, complete HTTP suite, production build, dependency audit and browser QA still require a dependency-complete staging environment.
