import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), 'utf8');
const [css, home, productCard, navbar, footer, adminLayout, sellerLayout, mediaImage, productPage, packageJson] = await Promise.all([
  read('client/src/index.css'),
  read('client/src/pages/store/HomePage.tsx'),
  read('client/src/components/common/ProductCard.tsx'),
  read('client/src/components/layout/Navbar.tsx'),
  read('client/src/components/layout/Footer.tsx'),
  read('client/src/components/admin/AdminLayout.tsx'),
  read('client/src/pages/seller/SellerPortalApp.tsx'),
  read('client/src/components/common/MediaImage.tsx'),
  read('client/src/pages/store/ProductsPage.tsx'),
  read('package.json'),
]);

const checks = [
  ['premium storefront theme tokens', /--ab-primary: #08784E/.test(css) && /--ab-radius-card: 18px/.test(css)],
  ['responsive storefront hero', /ab-home-hero/.test(css) && /ab-home-hero-copy/.test(home)],
  ['wider product collection grid', /xl:grid-cols-4/.test(home) && /limit: '8'/.test(home)],
  ['product card no longer displays noisy discount percentages', /Special offer/.test(productCard) && !/Math\.round\(\(\(product\.price/.test(productCard)],
  ['compact store navigation', /h-6 flex items-center/.test(navbar) && /h-11 flex items-center/.test(navbar) && /h-8 flex items-stretch/.test(navbar)],
  ['redesigned footer surfaces', /ab-footer-brandmark/.test(css) && /ab-footer-perks/.test(footer)],
  ['admin workspace visual shell', /workspace-sidebar/.test(adminLayout) && /workspace-topbar/.test(adminLayout) && /workspace-content/.test(adminLayout)],
  ['seller workspace visual shell', /workspace-sidebar/.test(sellerLayout) && /workspace-topbar/.test(sellerLayout) && /workspace-content/.test(sellerLayout)],
  ['image loading hints', /fetchPriority=\{eager \? 'high' : 'auto'\}/.test(mediaImage) && /decoding="async"/.test(mediaImage)],
  ['search suggestion requests abort when input changes', /controller\.abort\(\)/.test(navbar) && /controller\.abort\(\)/.test(productPage)],
  ['release gate includes UI contract checks', /"verify:ui"/.test(packageJson) && /npm run verify:ui/.test(packageJson)],
];

for (const [name, passed] of checks) {
  console.log(`${passed ? 'PASS' : 'FAIL'} ${name}`);
  assert.ok(passed, name);
}
console.log(`\n${checks.length}/${checks.length} Phase 15 UI checks passed.`);
