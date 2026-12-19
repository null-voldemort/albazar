# Al Bazar

Al Bazar is a multi-vendor marketplace with a public storefront, seller workspace, a separately deployed administration frontend (Al Bazar Control), and a shared Node.js API.

The project is maintained as one Git repository. The Control frontend lives in `control/` and is built/deployed separately; it is not a second backend or a separate source-of-truth repository.

## Features

- Customer accounts, saved addresses, cart, checkout, order history and order tracking.
- Product catalogue, categories, search, filtering, product images and shop storefronts.
- Seller applications, seller shops, product management, service areas, delivery fees and order fulfillment.
- Independent Control frontend for products, categories, shops, sellers, customers, orders, coupons, delivery, finance, trust and safety, platform settings, staff permissions, security and operations.
- Cash on Delivery and owner-enabled manual bank transfer, with order status history and server-side checkout validation.
- Double-entry financial ledger, seller payable statements, payout approval records, customer refund requests and manual shipment tracking.
- Cookie-based sessions, administrator TOTP MFA, authorization checks, CSRF protection, rate limits, security headers and audit history.
- SQLite migrations, durable background jobs, verified database backups and private support/dispute evidence storage.

**Payment limitation:** bKash and Nagad are configuration placeholders, not working checkout integrations. Automated seller payouts and automatic payment-provider refunds are not implemented. Do not enable the wallet flags or accept real payment credentials until provider-native integrations have been completed and independently tested.

## Technology

- Node.js, Express and TypeScript
- React, Vite and Tailwind CSS
- SQLite (`better-sqlite3`)

## Requirements

- Node.js **26.15.0** is the pinned development/CI version (`.nvmrc`). The production launcher also accepts patched LTS floors defined in `scripts/runtime-policy.mjs` (22.24.0+, 24.24.0+ or 26.15.0+).
- npm 11.21.3 is the pinned package-manager version in `package.json`.
- Python 3 to run `build.py` (the deployment packager).
- A persistent, writable local filesystem for the SQLite database, backups, uploaded images and private evidence.
- HTTPS for production.

Use the pinned runtime before installing dependencies. The production app uses one SQLite writer process; do not run multiple app instances against the same database.

## Local development

```bash
nvm use
npm ci --include=dev
```

Create `.env` from `.env.example` and set `NODE_ENV=development`. Keep the development database and uploads in local, non-public folders. Then start the storefront/API:

```bash
npm run dev
```

The storefront and API use the Vite development middleware on the configured `PORT` (default `3000`). To work on the separate Control frontend, create `control/.env.local` with local development origins:

```dotenv
VITE_API_BASE_URL=http://localhost:3000
VITE_STOREFRONT_URL=http://localhost:3000
```

Start Control in another terminal:

```bash
npm run dev:control
```

Control uses port `4174`. Its API requests go to the backend on port `3000`; the backend must be running. For demo catalogue data only, run `npm run seed:demo` against a non-production database.

## Build and verification

```bash
npm run lint     # TypeScript check
npm run build    # storefront + Control + backend
```

Automated tests and the other developer-only checks live in the local, git-ignored `dev/` folder (see `dev/README.md` if you have it). They are never committed or deployed.

For a production Control build, create `control/.env.production.local` (or supply the same variables in the build environment) with the exact HTTPS origins:

```dotenv
VITE_API_BASE_URL=https://your-marketplace-domain.example
VITE_STOREFRONT_URL=https://your-marketplace-domain.example
```

Then build with:

```bash
npm run build
```

All generated output goes into `build/`: `build/client/` (storefront), `build/control/` (Control static site), `build/server/` (bundled backend) and `build/deploy/` (zips from `build.py`). Runtime data (database, uploads, backups, private evidence) defaults to `storage/`. Do not commit generated build output.

## Production deployment

The cPanel deployment guide describes the two deployment artifacts, private Node.js application root, environment configuration, separate Control document root and acceptance checks. Read it before deploying: [`docs/CPANEL-DEPLOYMENT.md`](docs/CPANEL-DEPLOYMENT.md).

The source packager creates a backend/storefront deployment ZIP and a Control-only static ZIP:

```bash
python build.py
```

The packager builds the project unless `--skip-build` is supplied, validates both archives, and excludes real environment files, databases, private keys, logs, uploads, backups, `node_modules` and private evidence. Do not use `--skip-build` unless the current build has already completed successfully.

Production startup is guarded by `npm start`, which runs the fail-closed preflight before loading the backend bundle. Configure the exact `CONTROL_ORIGIN`, strong secrets, HTTPS cookies, trusted proxy hops and persistent storage paths. The sample `.env.example` is a template, not a ready-to-use production environment.

## Database and operational limits

SQLite is the only supported runtime database. PostgreSQL is not enabled by changing a connection string or setting `DATABASE_URL`. Use one app instance and a local persistent filesystem. The built-in backup scheduler stores local verified backups; configure a separate encrypted off-site backup process and rehearse restores.

See [`docs/OPERATIONS.md`](docs/OPERATIONS.md) for health checks, background jobs, backups, restore drills and release gates. See [`docs/SECURITY.md`](docs/SECURITY.md) for authentication, authorization, MFA, session, deployment and security limitations.

## API documentation

The API reference (`API.md`) and OpenAPI contract (`openapi.json`) are kept locally in `dev/docs/` and are not committed.

The production server intentionally returns 404 for `/api/openapi.json`; in local development it serves `dev/docs/openapi.json` if that file exists. Update the API reference and OpenAPI contract whenever routes, request schemas, permissions or response behavior change.

## Project layout

```text
client/       Public storefront React application
control/      Independent Al Bazar Control React application
server/       Express API, controllers, services, repositories and SQLite migrations
src/assets/   Shared storefront and seeded product images served by the API
scripts/      Production launcher, preflight and cPanel deployment scripts
docs/         Security, deployment, payment and operations documentation
dev/          LOCAL ONLY (git-ignored): tests, verify scripts, test tools, API reference docs
build/        GENERATED (git-ignored): client/, control/, server/ builds and deploy/ zips
storage/      RUNTIME DATA (git-ignored): database, uploads, backups, private evidence
node_modules/ Installed packages (git-ignored)
```

Everything the tools create lives in `build/`, `storage/` or `node_modules/`; nothing is written loose into the project root. Run `npm run clean` to empty `build/` output.

## GitHub checks

GitHub Actions runs `npm ci`, `npm run lint` and `npm run build` on pushes and pull requests to `main`, followed by the production configuration preflight. Keep secrets in the hosting environment or GitHub Actions secrets; never commit `.env`, database files, backups, uploaded files or generated deployment archives.
