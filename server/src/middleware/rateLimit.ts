import crypto from 'crypto';
import type {NextFunction, Request, Response} from 'express';
import db from '../db/database.ts';
import {config} from '../config.ts';

type LimiterOptions = {
  name: string;
  windowMs: number;
  max: number;
  message: string;
  skipSuccessfulRequests?: boolean;
};

let incrementBucket: ReturnType<typeof db.prepare> | undefined;
let decrementBucket: ReturnType<typeof db.prepare> | undefined;
let cleanupBuckets: ReturnType<typeof db.prepare> | undefined;

function getIncrementBucket() {
  // Prepare lazily: migrations run after route modules are imported.
  return incrementBucket ??= db.prepare(`
  INSERT INTO api_rate_limits (bucket_key, window_started_at, hit_count, expires_at)
  VALUES (?, ?, 1, ?)
  ON CONFLICT(bucket_key) DO UPDATE SET
    hit_count = CASE
      WHEN api_rate_limits.window_started_at = excluded.window_started_at
      THEN api_rate_limits.hit_count + 1 ELSE 1 END,
    window_started_at = excluded.window_started_at,
    expires_at = excluded.expires_at
  RETURNING hit_count
`);
}

function getDecrementBucket() {
  return decrementBucket ??= db.prepare(`
  UPDATE api_rate_limits SET hit_count = CASE WHEN hit_count > 0 THEN hit_count - 1 ELSE 0 END
  WHERE bucket_key = ? AND window_started_at = ?
`);
}

function getCleanupBuckets() {
  return cleanupBuckets ??= db.prepare('DELETE FROM api_rate_limits WHERE expires_at < ?');
}

let nextCleanupAt = 0;

function getClientKey(req: Request, limiterName: string): string {
  // Hash the client address so raw IP addresses are not persisted in the database.
  const address = String(req.ip || req.socket.remoteAddress || 'unknown').slice(0, 128);
  return crypto.createHmac('sha256', config.jwtSecret).update(`${limiterName}:${address}`).digest('hex');
}

function persistentRateLimit(options: LimiterOptions) {
  if (!Number.isInteger(options.windowMs) || options.windowMs < 1000 || !Number.isInteger(options.max) || options.max < 1) {
    throw new Error(`Invalid rate-limit configuration for ${options.name}.`);
  }

  return (req: Request, res: Response, next: NextFunction): void => {
    const now = Date.now();
    const windowStartedAt = Math.floor(now / options.windowMs) * options.windowMs;
    const resetAt = windowStartedAt + options.windowMs;
    const bucketKey = getClientKey(req, options.name);

    try {
      const row = getIncrementBucket().get(bucketKey, windowStartedAt, resetAt + options.windowMs * 2) as {hit_count: number};
      const hits = Number(row.hit_count);
      const remaining = Math.max(0, options.max - hits);
      res.setHeader('RateLimit-Policy', `${options.max};w=${Math.ceil(options.windowMs / 1000)}`);
      res.setHeader('RateLimit-Limit', String(options.max));
      res.setHeader('RateLimit-Remaining', String(remaining));
      res.setHeader('RateLimit-Reset', String(Math.max(0, Math.ceil((resetAt - now) / 1000))));

      if (nextCleanupAt <= now) {
        nextCleanupAt = now + 60_000;
        getCleanupBuckets().run(now);
      }

      if (options.skipSuccessfulRequests) {
        let decremented = false;
        const decrement = () => {
          if (decremented) return;
          decremented = true;
          if (res.statusCode < 400) getDecrementBucket().run(bucketKey, windowStartedAt);
        };
        res.once('finish', decrement);
        res.once('close', decrement);
      }

      if (hits > options.max) {
        res.setHeader('Retry-After', String(Math.max(1, Math.ceil((resetAt - now) / 1000))));
        res.status(429).json({error: options.message});
        return;
      }
      next();
    } catch (error) {
      // A rate-limit database error must fail closed for sensitive endpoints.
      // For the general limiter, availability is still secondary to preventing
      // an unbounded bypass: all configured limiters fail closed.
      next(error);
    }
  };
}


const memoryBuckets = new Map<string, {hits: number; resetAt: number}>();
const MAX_MEMORY_BUCKETS = 50_000;
let memoryCleanupAt = 0;
function cleanupMemoryBuckets(now: number): void {
  if (now < memoryCleanupAt) return;
  memoryCleanupAt = now + 60_000;
  for (const [storedKey, storedBucket] of memoryBuckets) {
    if (storedBucket.resetAt <= now) memoryBuckets.delete(storedKey);
  }
}

function processLocalRateLimit(options: LimiterOptions) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const now = Date.now();
    const resetAt = Math.floor(now / options.windowMs) * options.windowMs + options.windowMs;
    const key = getClientKey(req, options.name);
    cleanupMemoryBuckets(now);
    let bucket = memoryBuckets.get(key);
    if (!bucket || bucket.resetAt <= now) {
      if (!bucket && memoryBuckets.size >= MAX_MEMORY_BUCKETS) {
        // Bound attacker-controlled key cardinality. Reject new buckets rather
        // than allow unbounded memory growth or silently evict active limits.
        res.setHeader('RateLimit-Policy', `${options.max};w=${Math.ceil(options.windowMs / 1000)}`);
        res.setHeader('RateLimit-Limit', String(options.max));
        res.setHeader('RateLimit-Remaining', '0');
        res.setHeader('RateLimit-Reset', String(Math.max(1, Math.ceil(options.windowMs / 1000))));
        res.setHeader('Retry-After', String(Math.max(1, Math.ceil(options.windowMs / 1000))));
        res.status(429).json({error: 'Temporary request capacity reached. Please retry shortly.'});
        return;
      }
      bucket = {hits: 0, resetAt};
      memoryBuckets.set(key, bucket);
    }
    bucket.hits += 1;
    const hitsAtRequest = bucket.hits;
    res.setHeader('RateLimit-Policy', `${options.max};w=${Math.ceil(options.windowMs / 1000)}`);
    res.setHeader('RateLimit-Limit', String(options.max));
    res.setHeader('RateLimit-Remaining', String(Math.max(0, options.max - bucket.hits)));
    res.setHeader('RateLimit-Reset', String(Math.max(0, Math.ceil((resetAt - now) / 1000))));
    if (options.skipSuccessfulRequests) {
      let settled = false;
      const decrement = () => {
        if (settled) return;
        settled = true;
        if (res.statusCode < 400 && bucket && bucket.resetAt === resetAt) bucket.hits = Math.max(0, bucket.hits - 1);
      };
      res.once('finish', decrement);
      res.once('close', decrement);
    }
    if (hitsAtRequest > options.max) {
      res.setHeader('Retry-After', String(Math.max(1, Math.ceil((resetAt - now) / 1000))));
      res.status(429).json({error: options.message});
      return;
    }
    next();
  };
}

export const authStrictLimiter = persistentRateLimit({
  name: 'auth',
  windowMs: 15 * 60 * 1000,
  max: 20,
  message: 'Too many authentication attempts. Please try again in 15 minutes.',
});

export const adminAuthLimiter = persistentRateLimit({
  name: 'admin-auth',
  windowMs: 15 * 60 * 1000,
  max: 8,
  skipSuccessfulRequests: true,
  message: 'Too many admin sign-in attempts. Please wait 15 minutes before retrying.',
});

export const adminSensitiveLimiter = persistentRateLimit({
  name: 'admin-sensitive',
  windowMs: 15 * 60 * 1000,
  max: 40,
  message: 'Too many administrative security actions. Please slow down.',
});

export const trackOrderLimiter = persistentRateLimit({
  name: 'track-order',
  windowMs: 15 * 60 * 1000,
  max: 10,
  message: 'Too many order lookup attempts. Please wait 15 minutes before trying again.',
});

export const orderWriteLimiter = persistentRateLimit({
  name: 'order-write',
  windowMs: 10 * 60 * 1000,
  max: 40,
  message: 'Too many requests. Please slow down and try again shortly.',
});

export const generalApiLimiter = processLocalRateLimit({
  name: 'general-api',
  windowMs: 60 * 1000,
  max: 300,
  message: 'Rate limit exceeded. Please try again in a moment.',
});

export const evidenceUploadLimiter = persistentRateLimit({
  name: 'trust-evidence-upload',
  windowMs: 60 * 60 * 1000,
  max: 12,
  message: 'Evidence upload limit reached. Please try again later.',
});
