# Al Bazar Control

Al Bazar Control is the independent administration frontend for the Al Bazar marketplace. Its source is maintained in this repository under `control/`, while its static production build is deployed to the separate Control document root.

## Local development

Run the backend/storefront first with `npm run dev`. Create `control/.env.local` with the backend and storefront development origins:

```dotenv
VITE_API_BASE_URL=http://localhost:3000
VITE_STOREFRONT_URL=http://localhost:3000
```

Then run `npm run dev:control`. Control uses port `4174` by default.

## Production build

Create `control/.env.production.local` with the exact HTTPS origins for the backend and storefront:

```dotenv
VITE_API_BASE_URL=https://your-marketplace-domain.example
VITE_STOREFRONT_URL=https://your-marketplace-domain.example
```

From the repository root, run:

```bash
npm ci --include=dev
npm run build:control
```

The static site is written to `build/control/`. The build generates a restrictive `.htaccess` Content Security Policy using the exact configured API origin. Upload the **contents** of `build/control/` to the Control document root; do not upload the source directory.

## Security and authority

The frontend does not grant itself authority. The backend enforces admin authentication, mandatory TOTP MFA, staff permissions, owner-only checks, rate limits and CSRF protection for every privileged action. The production backend must use an exact `CONTROL_ORIGIN` matching the deployed Control origin. Keep the separate hosting access gate enabled during cPanel hosting; it is an additional perimeter, not a substitute for backend checks.

See the root [`README.md`](../README.md), [`docs/SECURITY.md`](../docs/SECURITY.md) and [`docs/CPANEL-DEPLOYMENT.md`](../docs/CPANEL-DEPLOYMENT.md) for the complete setup and deployment process.
