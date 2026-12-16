# Phase 14 verification checklist

Run from the exact release archive on a clean Node.js 26.15.0 or supported patched LTS host with network access:

```bash
npm ci
npm run lint
npm test
npm run build
npm audit --audit-level=high
python scripts/verify-phase17-evidence.py
node --experimental-strip-types --test tests/phase17-evidence-contract.test.ts
```

## Isolated checks

The following checks do not require Node native modules:

```bash
python scripts/verify-phase17-evidence.py
node --experimental-strip-types --test tests/phase17-evidence-contract.test.ts
python scripts/verify-phase16-migration.py
python scripts/verify-phase15-migration.py
python scripts/verify-phase8-migration.py
python -m json.tool docs/openapi.json > /dev/null
```

## ClamAV staging checks

1. Keep `EVIDENCE_UPLOADS_ENABLED=false` during initial deployment.
2. Install/operate ClamAV with `clamd` reachable only from the application host/private network; configure an INSTREAM maximum of at least 10 MiB.
3. Set `EVIDENCE_CLAMAV_HOST`, `EVIDENCE_CLAMAV_PORT`, `EVIDENCE_CLAMAV_TIMEOUT_MS`, `EVIDENCE_PRIVATE_DIR`, and a 30–3650 day `EVIDENCE_RETENTION_DAYS` value.
4. Confirm the ClamAV daemon is reachable from the Node process before setting `EVIDENCE_UPLOADS_ENABLED=true`.
5. Upload a harmless PDF, JPEG, PNG and WebP to an owned open case; confirm each is listed and downloaded only by the customer, matching seller (disputes only), and authorized trust staff.
6. Verify a known harmless EICAR test signature is rejected by ClamAV in a non-production staging environment; never upload malware samples to the live marketplace.
7. Test unsupported file signatures, extension spoofing, >10 MiB uploads, missing file parts, closed cases, cross-customer access, cross-seller access, blocked staff, the ninth file, the upload rate limit, scanner timeout and scanner outage. Confirm no object or database record is created for rejected uploads.
8. Inspect private storage permissions and verify evidence is not reachable through the public `/uploads` static mount or application static routes.
9. Create a database backup; use the administrator verification endpoint to verify SQLite integrity, the matching `.evidence` manifest and `evidence-objects/` hashes. Restore the `.db` plus its evidence set into an isolated staging environment and download a restored file.
10. Advance a test record beyond its retention deadline in a disposable database; run the retention job and verify the object is deleted while immutable metadata is retained as `expired`.
11. Interrupt a test upload between object write and metadata insertion; confirm the aged orphan sweep removes the unreferenced object.
12. Back up the complete `BACKUPS_DIR` off-host. Verify that a restore uses the `.db`, the exact `.evidence` sidecar and the full `evidence-objects/` directory as one set.

## Checks performed in this build environment

- Migration 17 executed against an isolated SQLite database with ownership, seller scope, blocked staff, case closure, eight-file cap, immutability, expiry and no-delete assertions.
- Migration 16, 15 and 13 verification scripts passed.
- OpenAPI JSON parsed successfully; trust evidence policy endpoints were checked for JSON policy responses and evidence operations for unique operation IDs.
- Dependency-free source/contract tests across the Phase 6, 7, 8, 10 and 17 suites: 36/36 passed with Node's built-in TypeScript stripping.
- TypeScript/TSX syntax transpilation: 168 files, zero syntax diagnostics.

## Not executed here

The project has no installed `node_modules` in this build workspace. The full npm test suite, semantic typecheck, production client/server builds, npm dependency audit, live ClamAV protocol test and staging restore drill have not been executed here. Do not mark the project production-certified until all items above pass in a real staging environment.
