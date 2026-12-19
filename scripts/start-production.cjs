// All supported production launch paths pass through the same fail-closed gate.
process.env.NODE_ENV = 'production';

import('./preflight-production.mjs')
  .then(() => import('../build/server/index.js'))
  .catch((error) => {
    console.error('Production startup failed:', error);
    process.exit(1);
  });
