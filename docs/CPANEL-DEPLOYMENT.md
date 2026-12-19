# Al Bazar — cPanel deployment

This runbook deploys the demo application on the actual domain you supplied. The public storefront remains at `albazarbd.com`; the independent administration frontend is at `control.albazarbd.com`. No extra testing subdomains are required.

## 1. Domain layout

Use the existing domain and only one subdomain:

- Public storefront and backend: `https://albazarbd.com`
- Independent Control: `https://control.albazarbd.com`

Create only `control.albazarbd.com` in cPanel, with its own document root, and ensure valid SSL certificates are active for both hostnames. The existing storefront domain is used directly; no `staging` hostname is needed.

## 2. Confirm Node.js support first

The app requires a supported patched runtime. The production runtime policy accepts:

- Node.js 22.24.0 or newer within the 22.x line;
- Node.js 24.24.0 or newer within the 24.x line;
- Node.js 26.15.0 or newer within the 26.x line.

Choose the highest supported version shown by your hosting provider that meets one of those floors. The repository pins Node.js 26.15.0 for its standard build/CI environment, but the runtime policy also accepts the stated 22.x and 24.x floors. Do not select an older version just because cPanel lists it.

The Node version available depends on the host OS and its configuration. Standard cPanel EasyApache documentation currently lists Node.js 22 among its packages; CloudLinux Node.js Selector has additional version availability depending on the installed CloudLinux release. Ask the hosting provider to confirm the exact `node -v` and npm version available to your account if the selector does not show a qualifying runtime.

References checked 18 December 2026:

- cPanel Node.js application setup: https://docs.cpanel.net/knowledge-base/web-services/how-to-install-a-node.js-application/
- cPanel Node.js availability: https://support.cpanel.net/hc/en-us/articles/360052155074-What-version-of-NodeJS-does-cPanel-offer
- CloudLinux Node.js Selector supported versions: https://docs.cloudlinux.com/cloudlinuxos/cloudlinux_os_components/

If the host cannot provide a runtime accepted by `scripts/runtime-policy.mjs`, **do not deploy this application there**. Do not weaken the runtime guard to force an unsupported version.

## 3. Build the two release archives on your computer

Download the current source ZIP from the GitHub repository, extract it to a working folder, and use a supported Node.js + npm installation with internet access.

1. Copy `control/.env.example` to `control/.env.production.local`.
2. Set its two non-secret production-build values for the actual domain:

   ```dotenv
   VITE_API_BASE_URL=https://albazarbd.com
   VITE_STOREFRONT_URL=https://albazarbd.com
   ```

3. From the repository root, run:

   ```powershell
   npm ci --include=dev
   npm run lint
   npm run build
   python build.py --skip-build --out .\build\deploy
   ```

   If dependencies are already present but you need a clean lockfile install, run `python build.py --install --out .\build\deploy` instead; that command installs dependencies, cleans and builds before packaging. Do not use `--skip-build` unless the complete current release build has already succeeded.

4. The script creates two ZIPs in `build/deploy/`:
   - `albazar-cpanel-deploy-*.zip` — public storefront + bundled backend + production launcher.
   - `albazar-control-static-*.zip` — Control static website only.

The packager validates both archives, checks ZIP integrity, and rejects `.env`, database files, uploads, backups, `node_modules`, and Control source from the public app package. The generated main archive includes `app.js`, which Passenger expects as its default startup entry, and the guarded production launcher.

The production Control Vite build fails unless both origins are valid HTTPS origins. If a build or verification step fails, do not upload its output.

## 4. Create the cPanel Node.js application

1. In cPanel, open **Setup Node.js App**, **Node.js Selector**, or the provider's equivalent application screen.
2. Create an application using the qualifying Node.js version, production mode, and the existing domain `albazarbd.com`.
3. Set the application root to a private folder under your home directory, for example:

   ```text
   /home/CPANEL_USERNAME/albazar-app
   ```

   Do not put `.env`, the database, backups, or private evidence under `public_html` or another web-accessible document root.

4. Set the startup file to `app.js`. This is important: cPanel Passenger looks for `app.js` by default unless a custom startup file is configured.
5. Upload and extract the **main application ZIP** into that application root. Do not extract the Control ZIP here.
6. Create `.env` in the application root from `.env.example`. Do not upload the example file as the real `.env` and do not put secrets in a frontend build variable.

## 5. Configure the production-mode demo backend environment

Set these required values in the cPanel Node app environment interface or the private `.env` in the application root. Use values/paths that actually exist for your account:

```dotenv
NODE_ENV=production
PORT=3000
TRUST_PROXY_HOPS=1
COOKIE_SECURE=true
CONTROL_ORIGIN=https://control.albazarbd.com
JWT_SECRET=GENERATE_A_UNIQUE_RANDOM_SECRET_AT_LEAST_32_BYTES
ADMIN_MFA_ENCRYPTION_KEY=GENERATE_64_HEX_CHARACTERS
ADMIN_EMAIL=YOUR_OWNER_EMAIL
ADMIN_PASSWORD=YOUR_TEMPORARY_STRONG_PASSWORD
SETUP_TOKEN=
DB_PATH=/home/CPANEL_USERNAME/albazar-data/albazar.db
BACKUPS_DIR=/home/CPANEL_USERNAME/albazar-data/backups
UPLOADS_DIR=/home/CPANEL_USERNAME/albazar-data/uploads
EVIDENCE_PRIVATE_DIR=/home/CPANEL_USERNAME/albazar-private/evidence
STORAGE_DRIVER=local
EVIDENCE_UPLOADS_ENABLED=false
PAYMENT_BKASH_ENABLED=false
PAYMENT_NAGAD_ENABLED=false
CORS_ORIGIN=
```

Important:

- Replace `CPANEL_USERNAME` with the real account name and create the directories outside the public document root. Make sure the Node app user can write to them.
- Set `TRUST_PROXY_HOPS` to the actual number of trusted proxy hops used by the host. `1` is an example, not a universal value. Ask the host if unknown.
- Use `COOKIE_SECURE=true` only when the external request is HTTPS and the hosting proxy passes the correct HTTPS scheme to Passenger. The app refuses `COOKIE_SECURE=false` in production.
- Generate fresh random secrets. On a trusted local computer with Node.js, run `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"` for `JWT_SECRET`, and `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"` for `ADMIN_MFA_ENCRYPTION_KEY`.
- Set either `ADMIN_EMAIL` + `ADMIN_PASSWORD`, or a random 32-byte `SETUP_TOKEN` for first-owner bootstrap. Do not keep bootstrap secrets after the owner has been provisioned.
- Keep `EVIDENCE_UPLOADS_ENABLED=false` until private ClamAV scanning is configured and verified. Keep wallet integrations disabled until the actual provider flow has been implemented and sandbox-tested.
- `CONTROL_ORIGIN` is mandatory in production and must match `https://control.albazarbd.com` exactly, without a trailing slash.

## 6. Install dependencies and verify native modules

Use the cPanel application's **Run NPM Install** action (or the host's equivalent) from the app root. The included `.npmrc` disables dependency lifecycle scripts; the locked native packages include prebuilt binaries, but do not assume this without checking the actual host runtime.

Before accepting traffic, run this from the app root using the exact Node version selected for the cPanel application:

```bash
node scripts/verify-cpanel-runtime.mjs
```

It opens an in-memory SQLite database and exercises bcrypt. If this check fails, stop and send the exact failure to the hosting provider/developer. Do not enable the app and do not try to fix it by disabling production preflight.

Start/restart the application through cPanel. The `app.js` Passenger entry delegates to `scripts/start-production.cjs`, which runs the fail-closed production preflight before loading the backend bundle.

## 7. Deploy the separate Control static site

1. Set `control.albazarbd.com`'s document root to a separate folder, for example `public_html/control`.
2. Upload and extract the **Control-only ZIP** into that document root. Its `index.html`, assets, and `.htaccess` must be at the document-root top level—not inside an additional nested folder.
3. Enable SSL for the Control hostname.
4. In cPanel **Directory Privacy**, password-protect the complete `control` document root. Use a separate strong hosting username/password; do not reuse the Al Bazar administrator password.
5. Verify the Control `.htaccess` still contains the SPA fallback and security headers after Directory Privacy is enabled.

Directory Privacy modifies `.htaccess`. **On future Control static releases, do not overwrite the cPanel-generated authorization block.** Extract the new static files while preserving the existing `.htaccess`, or merge the project SPA/security rules with the cPanel authentication rules. After each release, retest both blocked unauthenticated access and authorized access.

The hosting Basic Auth layer is only an additional perimeter. Administrator password + mandatory MFA and backend route-level authorization remain required.

## 8. Read-only deployment acceptance test

From a trusted computer with a supported Node.js runtime, set these PowerShell environment variables (do not paste Basic Auth credentials into chat or source files):

```powershell
$env:PUBLIC_URL = "https://albazarbd.com"
$env:CONTROL_URL = "https://control.albazarbd.com"
$env:CONTROL_BASIC_USER = "YOUR_CPANEL_DIRECTORY_PRIVACY_USER"
$env:CONTROL_BASIC_PASSWORD = "YOUR_CPANEL_DIRECTORY_PRIVACY_PASSWORD"
node .\scripts\cpanel-deployment-check.mjs
```

The script checks:

- API liveness and readiness;
- `/admin` and `/admin/orders` return HTTP 404;
- production `/api/openapi.json` returns HTTP 404;
- unauthenticated `/api/admin/auth/me` is rejected;
- Control is blocked without its separate hosting password and loads with it;
- Control emits cache and frame/CSP protections;
- the exact Control origin receives credentialed CORS for admin APIs;
- an unrelated origin receives no admin CORS grant.

All checks must pass. The script is read-only; it does not log in or modify orders/customers. It checks the actual domain pair, not additional test subdomains.

## 9. Functional demo tests

After the read-only checks pass, manually test using dedicated demo accounts and demo data:

- Owner login, TOTP MFA enrollment, recovery-code storage, logout and session revocation.
- Every Control page and owner-only operation; confirm all existing marketplace controls are still available.
- Customer registration/login, product browsing, cart, checkout, order lookup/tracking and cancellation.
- Seller onboarding and all seller operations.
- Image upload, product images and static asset paths.
- Backups, backup download and a restore drill into a separate test directory.
- Browser console/network errors and responsive layouts at desktop and mobile widths.

This is a demo deployment: use demo accounts and do not enable real payments or live courier/SMS/email credentials. Keep bKash/Nagad disabled. Verify a backup before any future production migration.

## 10. Rollback and production cutover

This is the demo deployment on the actual domain. Use dedicated demo accounts and keep payment-provider integrations disabled until their real merchant integrations have been completed and verified.

The domain layout for this deployment is:

- public/backend: `https://albazarbd.com`
- Control: `https://control.albazarbd.com`
- `CONTROL_ORIGIN=https://control.albazarbd.com`
- Control build values `VITE_API_BASE_URL=https://albazarbd.com` and `VITE_STOREFRONT_URL=https://albazarbd.com`.

The later VPN migration will move only the Control frontend and its private access gateway. The public storefront, backend API and database can remain on cPanel.
