import compression from 'compression';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import express from 'express';
import fs from 'fs';
import helmet from 'helmet';
import path from 'path';
import {config, ROOT_DIR} from './config.ts';
import {seedDatabase} from './db/seed.ts';
import {verifyCsrf} from './middleware/auth.ts';
import {enforcePlatformMaintenance} from './middleware/platformControls.ts';
import {errorHandler} from './middleware/errorHandler.ts';
import {generalApiLimiter} from './middleware/rateLimit.ts';
import accountRoutes from './routes/accountRoutes.ts';
import adminRoutes from './routes/adminRoutes.ts';
import authRoutes from './routes/authRoutes.ts';
import cartRoutes from './routes/cartRoutes.ts';
import orderRoutes from './routes/orderRoutes.ts';
import sellerRoutes from './routes/sellerRoutes.ts';
import storeRoutes from './routes/storeRoutes.ts';
import {createDatabaseBackup, startBackupSchedule} from './services/backup.ts';
import {getLocalWorkerHealth, registerJobHandler, startJobWorker, stopJobWorker} from './services/jobs.ts';
import {requestObservability} from './services/observability.ts';
import {deliverNotificationJob} from './services/notifications.ts';
import {scanMarketplaceProductAlerts} from './services/marketplaceEngagement.ts';
import {enqueueEvidenceRetentionSweep, expireTrustEvidence, startEvidenceRetentionSchedule} from './services/trustEvidenceMaintenance.ts';
import {receivePaymentWebhook} from './controllers/paymentController.ts';
import {receiveShipmentWebhook} from './controllers/shipmentController.ts';
import db from './db/database.ts';
import {MIGRATIONS} from './db/migrations/index.ts';

async function startServer() {
  // Run migrations and seed idempotently before accepting requests
  await seedDatabase();

  // Scheduled maintenance runs through the durable SQLite-backed job queue.
  registerJobHandler('maintenance.database_backup', async () => createDatabaseBackup());
  registerJobHandler('notifications.deliver', deliverNotificationJob);
  registerJobHandler('marketplace.product_alert_scan', scanMarketplaceProductAlerts);
  registerJobHandler('trust.evidence_retention', expireTrustEvidence);
  startJobWorker();
  try { enqueueEvidenceRetentionSweep(); } catch (error) { console.error(JSON.stringify({type: 'trust_evidence_retention_initial_enqueue_failed', error: String(error instanceof Error ? error.message : error).slice(0, 250)})); }
  const evidenceRetentionTimer = startEvidenceRetentionSchedule();
  const backupScheduleTimer = startBackupSchedule();

  const app = express();
  app.set('trust proxy', config.trustProxyHops);
  app.use(requestObservability);

  // Gzip compression
  app.use(compression());

  // Security headers: strict CSP & frameguard in production; relaxed in dev for preview iframe
  if (config.isProd) {
    app.use(
      helmet({
        contentSecurityPolicy: {
          directives: {
            defaultSrc: ["'self'"],
            scriptSrc: ["'self'"],
            styleSrc: ["'self'", "'unsafe-inline'"],
            fontSrc: ["'self'", 'data:'],
            imgSrc: ["'self'", 'data:', 'blob:'],
            connectSrc: ["'self'"],
            objectSrc: ["'none'"],
            frameAncestors: ["'self'"],
            upgradeInsecureRequests: null,
          },
        },
        frameguard: {action: 'sameorigin'},
        crossOriginEmbedderPolicy: false,
      })
    );
  } else {
    app.use(
      helmet({
        contentSecurityPolicy: false,
        frameguard: false,
        crossOriginEmbedderPolicy: false,
      })
    );
  }

  // CORS is deliberately route-aware. The separate Control origin may call
  // privileged admin APIs and only the small public read surface that its shell
  // needs; it is not granted browser access to customer/seller write APIs.
  function isSameRequestOrigin(req: express.Request, rawOrigin: string): boolean {
    try {
      const parsed = new URL(rawOrigin);
      const host = req.get('host');
      return Boolean(host && parsed.host.toLowerCase() === host.toLowerCase() && parsed.protocol === `${req.protocol}:`);
    } catch {
      return false;
    }
  }

  function isAdminApiPath(pathname: string): boolean {
    return /^\/api\/admin(?:\/|$)/.test(pathname);
  }

  function isControlPublicReadPath(pathname: string): boolean {
    return pathname === '/api/store/bootstrap';
  }

  app.use(
    cors((req, callback) => {
      const origin = req.get('origin');
      if (!origin) {
        callback(null, {origin: false, credentials: true});
        return;
      }

      const pathname = req.path;
      const sameOrigin = isSameRequestOrigin(req, origin);
      const isAdminApi = isAdminApiPath(pathname);
      const isControlOrigin = Boolean(config.controlOrigin && origin === config.controlOrigin);
      const generalOrigins = config.corsOrigin.split(',').map((value) => value.trim()).filter(Boolean);

      let allowed = sameOrigin;
      if (isAdminApi) {
        // Never let the general CORS list grant a third-party site admin API access.
        allowed = allowed || isControlOrigin;
      } else if (isControlPublicReadPath(pathname)) {
        allowed = allowed || isControlOrigin || generalOrigins.includes(origin);
      } else {
        allowed = allowed || generalOrigins.includes(origin);
      }

      callback(null, {origin: allowed, credentials: true});
    })
  );

  app.use(cookieParser());
  app.use(express.json({limit: '1mb', verify: (req, _res, buffer) => { (req as typeof req & {rawBody?: Buffer}).rawBody = Buffer.from(buffer); }}));
  app.use(express.urlencoded({extended: true, limit: '1mb'}));

  // Static uploads & generated assets with long cache headers and safe content headers
  app.use(
    '/uploads',
    express.static(config.uploadsDir, {
      maxAge: '7d',
      immutable: true,
      setHeaders: (res) => {
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Content-Security-Policy', "default-src 'none'");
      },
    })
  );
  if (fs.existsSync(config.srcAssetsDir)) {
    app.use(
      '/src/assets',
      express.static(config.srcAssetsDir, {
        maxAge: '7d',
      })
    );
  }

  // Signed server-to-server event receivers use the raw request body for HMAC verification.
  // They are separate from browser cookie/CSRF flows and enforce timestamped signatures.
  app.post('/api/webhooks/payments', generalApiLimiter, receivePaymentWebhook);
  app.post('/api/webhooks/shipments', generalApiLimiter, receiveShipmentWebhook);

  // API rate limiting + CSRF protection
  app.use('/api', generalApiLimiter, verifyCsrf, enforcePlatformMaintenance);

  // Healthcheck
  // Liveness only: the process is running and can accept requests.
  app.get('/api/health', (_req, res) => {
    res.json({status: 'ok', service: 'Al Bazar'});
  });

  // Readiness includes a lightweight database check; it intentionally avoids
  // running a full integrity_check on every health probe.
  app.get('/api/ready', (_req, res) => {
    let databaseReady = false;
    let appliedMigrationId = 0;
    let schemaReady = false;
    try {
      db.prepare('SELECT 1 AS ready').get();
      databaseReady = true;
      const row = db.prepare('SELECT id, name FROM schema_migrations ORDER BY id DESC LIMIT 1').get() as {id: number; name: string} | undefined;
      appliedMigrationId = Number(row?.id || 0);
      const expectedMigration = MIGRATIONS[MIGRATIONS.length - 1];
      schemaReady = Boolean(expectedMigration && row?.id === expectedMigration.id && row?.name === expectedMigration.name);
    } catch {
      databaseReady = false;
      schemaReady = false;
    }
    const worker = getLocalWorkerHealth();
    const workerReady = worker.online;
    const checks = {database: databaseReady ? 'ready' : 'unavailable', schema: schemaReady ? 'current' : 'outdated', worker: workerReady ? 'ready' : 'unavailable'};
    const ready = databaseReady && schemaReady && workerReady;
    res.status(ready ? 200 : 503).json({status: ready ? 'ready' : 'not_ready', checks, migrationVersion: appliedMigrationId, expectedMigrationVersion: MIGRATIONS[MIGRATIONS.length - 1]?.id ?? 0});
  });

  // Keep the machine-readable route inventory out of production responses.
  // It is useful in local development (the file lives in the git-ignored dev/ folder), but advertising privileged API paths
  // from the public storefront gives unauthenticated visitors unnecessary
  // reconnaissance data. Backend authorization remains mandatory regardless.
  app.get('/api/openapi.json', (_req, res) => {
    if (config.isProd) {
      res
        .status(404)
        .set({
          'Cache-Control': 'no-store, max-age=0',
          'X-Robots-Tag': 'noindex, nofollow',
          'X-Content-Type-Options': 'nosniff',
        })
        .end();
      return;
    }
    const specPath = path.join(ROOT_DIR, 'dev', 'docs', 'openapi.json');
    if (!fs.existsSync(specPath)) {
      res.status(404).end();
      return;
    }
    res.type('application/json').sendFile(specPath);
  });

  // API Routes
  app.use('/api/auth', authRoutes);
  app.use('/api/store', storeRoutes);
  app.use('/api/cart', cartRoutes);
  app.use('/api/orders', orderRoutes);
  app.use('/api/account', accountRoutes);
  app.use('/api/seller', sellerRoutes);
  app.use('/api/admin', adminRoutes);

  // Unknown API routes -> 404 JSON
  app.all('/api/*', (_req, res) => {
    res.status(404).json({error: 'API endpoint not found.'});
  });

  // The public marketplace no longer serves an administrator frontend.
  // Admin APIs remain mounted separately at /api/admin for the private Control app.
  // This explicit 404 also prevents the SPA fallback from returning the storefront shell
  // for legacy /admin deep links.
  app.use('/admin', (_req, res) => {
    res
      .status(404)
      .set({
        'Cache-Control': 'no-store, max-age=0',
        'X-Robots-Tag': 'noindex, nofollow',
        'X-Content-Type-Options': 'nosniff',
      })
      .type('text/plain')
      .send('Not found.');
  });

  // Global error handler
  app.use(errorHandler);

  // Frontend serving (Vite dev middleware in dev, static dist in prod)
  if (!config.isProd) {
    const {createServer: createViteServer} = await import('vite');
    const vite = await createViteServer({
      configFile: path.join(config.clientDir, 'vite.config.ts'),
      server: {middlewareMode: true},
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(
      express.static(config.distDir, {
        maxAge: '7d',
        index: false,
      })
    );
    app.get('*', (_req, res) => {
      res.sendFile(path.join(config.distDir, 'index.html'));
    });
  }

  const server = app.listen(config.port, '0.0.0.0', () => {
    console.log(JSON.stringify({type: 'server_started', service: 'Al Bazar', port: config.port, pid: process.pid}));
  });

  let shuttingDown = false;
  const shutdown = (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(JSON.stringify({type: 'server_shutdown_started', signal}));
    clearInterval(backupScheduleTimer);
    clearInterval(evidenceRetentionTimer);
    server.close(() => {
      void stopJobWorker().then(() => {
        try {
          db.pragma('wal_checkpoint(PASSIVE)');
          db.close();
          console.log(JSON.stringify({type: 'server_shutdown_complete', signal}));
          process.exit(0);
        } catch (error) {
          console.error(JSON.stringify({type: 'server_shutdown_error', error: String(error instanceof Error ? error.message : error).slice(0, 300)}));
          process.exit(1);
        }
      });
    });
  };
  process.once('SIGTERM', () => shutdown('SIGTERM'));
  process.once('SIGINT', () => shutdown('SIGINT'));
}

startServer().catch((err) => {
  console.error('Failed to start Al Bazar server:', err);
  process.exit(1);
});
