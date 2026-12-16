# Phase 15 verification record

## Executed in this workspace

| Check | Result |
|---|---:|
| `npm run verify:ui` | 11/11 passed |
| Dependency-free Phase 6/7/8/10/17 regression suites | 36/36 passed |
| TypeScript/TSX syntax transpilation (client, server and tests) | 168 files, no syntax diagnostics |
| CSS delimiter balance | 128 opening / 128 closing braces |
| Phase 17 evidence migration verifier | Passed |
| Phase 16 financial migration verifier | Passed |
| Phase 15 notification migration verifier | Passed |
| Phase 13 marketplace engagement migration verifier | Passed |
| `package.json` JSON parse | Passed |
| OpenAPI JSON parse | Passed |
| ZIP archive integrity | To be verified after packaging with `unzip -t` |

The TypeScript transpilation check verifies parsing/emission syntax only; it is not a semantic typecheck.

## Not executed in this workspace

- `npm ci` and dependency installation.
- `npm run lint` semantic TypeScript check.
- Full `npm test` through the project's `tsx` runner.
- Vite client build and bundled Express server build.
- `npm audit` against the current registry advisory database.
- Visual browser screenshots, keyboard walkthrough and assistive-technology checks.
- Real-device responsive checks and network-throttled performance measurements.

The working archive contains no `node_modules`; therefore dependency-backed build and browser checks must be run on a network-enabled Node.js 26.15.0 or supported patched LTS host. The UI source contract tests and syntax transpilation do not certify visual correctness at every viewport.

## Required staging review

Check these routes at 360px, 390px, 768px, 1280px and 1440px widths:

- `/` — home hero, category grid, product cards, footer and compact navigation.
- `/shop` — filters, search suggestions, product grid and pagination.
- `/product/:slug` — gallery, sticky purchase panel, quantity controls and related products.
- `/checkout` — form, address and order summary at narrow widths.
- `/account` — customer navigation, order history and trust/engagement panels.
- `/seller` and authenticated seller pages — sidebar, top bar, dashboard metrics, forms and data tables.
- `/admin` and authenticated admin pages — permissions, sidebar, top bar, dashboard, tables, finance and trust tools.

Also test slow image delivery, broken images, keyboard focus, reduced-motion settings, Bengali locale text wrapping, long product/shop names, empty states, loading states and error states. Do not deploy until the full release gate and this staging review are green.
