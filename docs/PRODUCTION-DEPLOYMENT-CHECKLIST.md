# AlBazar — Production deployment checklist

This document is the operator checklist for the SQLite production candidate. Complete every required item before accepting customer orders.

## 1. Runtime and dependencies

- [ ] Use Node.js 26.15.0 LTS (the pinned CI baseline) or another patched LTS floor explicitly accepted by `scripts/runtime-policy.mjs`.
- [ ] Use npm 11.21.3 with the pinned baseline.
- [ ] Run `npm ci --include=dev` from a clean build/release directory even when `NODE_ENV=production`; build and verify before running `npm prune --omit=dev` for a same-directory production runtime. Do not deploy a partial `node_modules` tree.
- [ ] Run `npm run verify:release` and retain its complete output with the release artifact. Prune development dependencies only after this command has passed and the compiled `dist/` and `dist-server/` artifacts are preserved.
- [ ] Confirm `npm audit --audit-level=high` exits successfully. Remediate all high/critical findings; document and review any lower-severity exceptions.
- [ ] Build with `npm run build`; preserve `dist/` and `dist-server/` from that same tested build.

## 2. Persistent storage

- [ ] Configure `DB_PATH`, `BACKUPS_DIR`, `UPLOADS_DIR` and `EVIDENCE_PRIVATE_DIR` on persistent storage writable by the application account.
- [ ] Keep the live SQLite database on a single-host local filesystem. Do not place it on NFS, SMB, shared object storage or a multi-writer filesystem.
- [ ] Keep database and backups outside `dist/`, `public/`, `src/assets/` and `UPLOADS_DIR`.
- [ ] Keep private trust evidence outside public uploads. Leave `EVIDENCE_UPLOADS_ENABLED=false` until ClamAV is reachable and clean/infected/error/timeout test cases pass on the host.
- [ ] Keep private uploads/evidence, database, backups and `.env` out of release archives and version control.
- [ ] Configure an encrypted off-site backup destination and verify access to its decryption key. The built-in backup system only writes local backup files.
- [ ] Rehearse recovery of the database, uploaded product media, private evidence, environment secrets and host configuration as one recovery procedure.

## 3. Secrets and network

- [ ] Create a fresh random `JWT_SECRET` with at least 32 bytes of entropy. Never reuse the CI example secret.
- [ ] Provision the initial owner with `ADMIN_EMAIL` + `ADMIN_PASSWORD` or a random `SETUP_TOKEN`; remove bootstrap values after the first owner is securely created.
- [ ] Use HTTPS and set `COOKIE_SECURE=true` when the proxy correctly forwards the external HTTPS scheme.
- [ ] Set `TRUST_PROXY_HOPS` to the exact trusted proxy count; do not guess or set it to an unbounded value.
- [ ] Leave `CORS_ORIGIN` empty for same-origin hosting. Otherwise list exact HTTPS origins only.
- [ ] Keep webhook secrets, email/SMS keys and payment credentials in the host's secret store or private `.env`; never in frontend variables or admin settings.
- [ ] Keep `PAYMENT_BKASH_ENABLED=false` and `PAYMENT_NAGAD_ENABLED=false` until provider-native checkout, callback verification, refunds/voids, reconciliation and ledger posting have passed merchant sandbox and production verification.

## 4. Database and business safeguards

- [ ] Start from an empty staging database and verify that all migrations apply in sequence.
- [ ] Upgrade a copy of the previous production database and verify row counts, foreign keys, migration history and financial reconciliation.
- [ ] Verify financial journals balance and investigate every non-zero reconciliation result before releasing seller payouts.
- [ ] Test concurrent stock contention, duplicate checkout idempotency, coupon exhaustion, refunds, cancellation, delivery and COD collection.
- [ ] Confirm the store currency uses two decimal minor-unit precision; do not use zero- or three-decimal settlement currencies with the current ledger.
- [ ] Verify bank-transfer references and payment receipts in staging. Manual payout approval is not an automated transfer.

## 5. Application and browser testing

- [ ] Test customer registration, login, logout, password recovery, cart, wishlist, checkout, order history and cancellation.
- [ ] Test guest checkout policy, customer privacy boundaries and cross-account access restrictions.
- [ ] Test seller onboarding, approval, product management, inventory, orders and payout statements.
- [ ] Test administrator owner/staff roles, Security Centre, Identity Management, Platform Control Center, Operations, moderation, support and disputes.
- [ ] Test mobile, tablet and desktop layouts, keyboard navigation, focus visibility, reduced motion, labels and error/loading/empty states.
- [ ] Run browser tests for CSRF, session revocation, maintenance mode, payment webhooks, upload scanning, evidence access and admin permissions.

## 6. Deploy and operate

- [ ] Run `npm run preflight:production` with the actual production environment and built artifacts.
- [ ] Use the guarded launcher (`npm start` or `pm2 start ecosystem.config.cjs`). Keep a single server instance while SQLite is the database.
- [ ] Verify `/api/health` and `/api/ready`; readiness must report database, latest migration and worker as ready.
- [ ] Run `SMOKE_BASE_URL=https://your-staging-origin npm run ops:smoke-test` against the real staging host.
- [ ] Confirm background jobs are completing and worker heartbeats remain fresh.
- [ ] Verify a fresh backup, run `npm run ops:restore-drill -- <backup-file>` on the host, and restore it into a separate staging location.
- [ ] Observe logs, error rates, queue depth, storage capacity and event-loop pressure during a controlled load test.
- [ ] Document the rollback release, database restore point, owner contact and incident response steps before opening the storefront.

## 7. Explicit current limitations

- SQLite is the only supported runtime database. PostgreSQL migration work is incomplete; do not set a `DATABASE_URL` and assume the app can use PostgreSQL.
- bKash and Nagad are disabled integration slots, not working payment methods.
- Automated seller payouts and automated provider refunds are not available.
- Local backups are not off-site backups.
- Phase 24 cannot be marked GO until clean install, semantic typecheck, full tests, production builds, dependency audit, native restore, browser E2E and actual staging checks all pass.
