import type {NextFunction, Request, Response} from 'express';
import db from '../db/database.ts';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
const MAINTENANCE_EXEMPT_PATHS = new Set([
  '/auth/logout',
  '/seller/auth/logout',
]);

/**
 * Read-only maintenance mode: public and seller write requests are paused,
 * while admin operations, health checks and signed server-to-server webhooks
 * continue to work. Logout remains available so users can end sessions.
 */
export function enforcePlatformMaintenance(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  if (SAFE_METHODS.has(req.method.toUpperCase())) {
    next();
    return;
  }

  const path = req.path || '';
  if (path.startsWith('/admin/') || path === '/admin' || MAINTENANCE_EXEMPT_PATHS.has(path)) {
    next();
    return;
  }

  const control = db.prepare(
    "SELECT value FROM settings WHERE key = 'platform_maintenance_enabled'"
  ).get() as {value: string} | undefined;
  if (control?.value !== 'true') {
    next();
    return;
  }

  const messageRow = db.prepare(
    "SELECT value FROM settings WHERE key = 'platform_maintenance_message'"
  ).get() as {value: string} | undefined;

  res.status(503).json({
    error: messageRow?.value || 'The marketplace is temporarily in read-only maintenance mode.',
    code: 'PLATFORM_MAINTENANCE',
  });
}
