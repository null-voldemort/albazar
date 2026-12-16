# Phase 19 verification

Run the focused checks from the repository root:

```bash
node scripts/verify-phase19-security.mjs
python scripts/verify-phase20-security.py
node --experimental-strip-types scripts/verify-phase18-identity-adapter.mjs
```

Run the regression chain for prior phases:

```bash
node scripts/verify-phase15-ui.mjs
node scripts/verify-phase18-platform.mjs
python scripts/verify-phase18-platform.py
node scripts/verify-phase17-repository.mjs
node --experimental-strip-types scripts/verify-phase17-repository-adapter.mjs
python scripts/verify-phase17-repository.py
node scripts/verify-phase18-identity.mjs
python scripts/verify-phase19-identity.py
```

The Phase 19 checks cover the migration, session connection metadata, masked failed-login identifiers, owner-only Security Centre API and UI, owner-session preservation, session/account revocation, lockout-only unlock, 90-day event retention, event metrics and OpenAPI registration.

The Python SQLite verifier executes the migration SQL against an in-memory SQLite database and tests the new schema and key query/transition contracts. The JavaScript identity adapter verifier uses a deterministic fake database surface for repository behavior. These checks do not replace the complete HTTP route suite, semantic TypeScript checking, browser QA, production builds or a staging database restore.

A complete release gate remains:

```bash
npm ci
npm run verify:release
```
