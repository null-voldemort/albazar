# Phase 14 release notes — private trust evidence and operations

## Delivered

- Added migration 17, `private_trust_evidence_uploads`, with metadata-only evidence records, uploader/case ownership guards, seller scoping, an eight-active-file cap, immutable metadata and retention-only state transitions.
- Added customer, seller and trust-staff evidence list/upload/download endpoints. Downloads are case-authorized, attachment-only, `no-store`, and `nosniff`; staff uploads and successful downloads are audited.
- Added server-side file-signature detection and extension normalization for PDF, JPEG, PNG and WebP. MIME headers are not treated as proof of file type.
- Added a bounded ClamAV `clamd` INSTREAM client. Scanner timeout, unavailable scanner, invalid replies and malware detections fail closed. The response parser correctly handles clamd's NUL-terminated `stream: OK` and `FOUND` replies.
- Added a private local object store using UUID object keys, `0700` directories and `0600` file permissions. Public upload URLs and raw filesystem paths are not exposed. Downloads verify stored byte length and SHA-256 before serving, use the content-type-specific canonical extension, and send an ASCII fallback plus RFC 5987 UTF-8 filename for international filenames.
- Added a persistent upload rate limiter, 10 MiB upload limit, one-part multipart validation and 12 uploads per IP per hour.
- Added daily retention maintenance, batched expiry, and cleanup for aged orphan objects left by interrupted uploads.
- Integrated verified evidence copies into database backup sets: each `.db` snapshot is paired with a `.evidence` manifest; SHA-256-addressed backup blobs are stored under `BACKUPS_DIR/evidence-objects/` and deduplicated between retained snapshots. Backup verification now checks the manifest and every referenced blob checksum, not just SQLite integrity.
- Updated customer, seller and admin trust interfaces, `docs/API.md`, OpenAPI 3.1 and the Phase 5/8 roadmap.

## Configuration

Evidence uploads remain **disabled by default**. Do not set `EVIDENCE_UPLOADS_ENABLED=true` until a reachable ClamAV daemon is configured on a private network. See `docs/API.md` for the full configuration and restore requirements. The ClamAV daemon must accept INSTREAM uploads of at least 10 MiB.

The bKash and Nagad payment gateway slots remain disabled and unchanged.

## Database and compatibility

- Migration 17 is additive; it creates `trust_evidence_files` and associated indexes/triggers.
- Existing support tickets, disputes, messages, reviews, risk records, orders and financial journals are not rewritten.
- Evidence files are stored separately from the database. Restore the database snapshot together with its matching `.evidence` manifest directory and the complete `evidence-objects/` directory. A database-only restore is incomplete when evidence records exist.
- Existing installs should take a verified database backup before applying the migration.

## Verification boundary

See `docs/PHASE14-VERIFICATION.md`. The isolated migration verifier and static/source checks are included. Thirty-six dependency-free source/contract tests across the Phase 6, 7, 8, 10 and 17 suites passed, alongside the isolated migration scripts, OpenAPI validation and syntax transpilation. Full dependency-backed tests, semantic TypeScript typechecking, production builds, npm audit, a live ClamAV integration test and staging restore drills still require a dependency-complete deployment environment. This phase is not a production certification.
