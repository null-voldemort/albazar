# Phase 15 release notes — storefront and workspace UI refinement

## Delivered

### Storefront

- Refined the shared visual tokens to a calmer evergreen / ivory palette with higher-contrast headings, consistent borders, larger corner radii and restrained surface shadows.
- Rebuilt the home hero as a responsive split composition with a soft green canvas, stronger editorial heading scale and a dedicated image panel.
- Expanded category browsing to a responsive six-column layout on wide screens.
- Increased the home curated-product request from six to eight so the four-column desktop layout fills evenly.
- Reworked product cards with square media, clearer product/category hierarchy, a more visible offer label, stronger price treatment and a clearer add-to-cart action. The previous discount percentage badge was removed; the sale price and original price remain visible.
- Applied the same responsive four-column product grid to catalogue and shop storefront listings.
- Refined product detail media proportions and the sticky purchase summary surface.
- Compressed the navigation stack: 24px desktop utility strip, 44px main bar and 32px category bar; mobile search also uses a shorter control row.
- Updated footer surfaces and spacing while retaining existing dynamic links, contact details, language controls and payment information.

### Seller and administrator workspaces

- Added a shared, restrained workspace shell: sticky side navigation, compact sticky top bar, clearer active states, more consistent card surfaces, table headings, hover feedback and form-control radii.
- Applied the shared KPI treatment to administrator and seller overview metrics.
- Preserved all route definitions, permission checks, data flows, and business actions.

### Frontend performance and accessibility

- Added asynchronous image decoding, browser fetch priority for explicitly eager images, and disabled image dragging in the shared `MediaImage` component.
- Retained lazy loading for non-eager images and eager loading for explicitly requested lead imagery.
- Added reduced-motion overrides for the newly introduced card and image transitions.
- Added a dependency-free visual contract verifier and included it in `verify:release`.

## Compatibility

- No database migration was added.
- No API contract, payment configuration, authorization rule or marketplace workflow was changed.
- bKash and Nagad remain disabled and unavailable at checkout until provider-native integration is completed and tested.

## Verification boundary

Run `npm run verify:ui` for the dependency-free Phase 15 source/style contract checks. Run `npm run verify:release` on a network-enabled Node.js 26.15.0 or supported patched LTS host for semantic typechecking, the full test suite, production client/server builds and dependency audit.

The automated visual contract checks do not replace responsive browser review. Verify the storefront, product detail, checkout, customer account, seller workspace and administrator console at mobile (360–430px), tablet (768px) and desktop (1280px and 1440px) widths before deployment.
