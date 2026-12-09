import type { NextFunction, Request, Response } from 'express';
import type { SecurityAuditLogger } from '../utils/auditLog';

export interface RateLimitOptions {
  name: string;
  windowMs: number;
  maxRequests: number;
  keyFn?: (req: Request) => string;
}

interface BucketState {
  timestamps: number[];
}

export function createRateLimiter(options: RateLimitOptions, audit?: SecurityAuditLogger) {
  const buckets = new Map<string, BucketState>();

  // Periodic cleanup to avoid unbounded memory growth
  const cleanupTimer = setInterval(() => {
    const cutoff = Date.now() - options.windowMs;
    for (const [key, bucket] of buckets.entries()) {
      bucket.timestamps = bucket.timestamps.filter((t) => t > cutoff);
      if (bucket.timestamps.length === 0) {
        buckets.delete(key);
      }
    }
  }, Math.max(options.windowMs, 30_000));
  cleanupTimer.unref?.();

  return function rateLimitMiddleware(req: Request, res: Response, next: NextFunction): void {
    const now = Date.now();
    const cutoff = now - options.windowMs;
    const clientKey = options.keyFn
      ? options.keyFn(req)
      : `${options.name}:${req.ip || req.socket.remoteAddress || 'unknown'}`;

    const bucket = buckets.get(clientKey) || { timestamps: [] };
    bucket.timestamps = bucket.timestamps.filter((t) => t > cutoff);

    if (bucket.timestamps.length >= options.maxRequests) {
      const oldest = bucket.timestamps[0] || now;
      const retryAfterSec = Math.max(1, Math.ceil((oldest + options.windowMs - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));

      audit?.record({
        severity: 'WARN',
        eventType: 'RATE_LIMIT_EXCEEDED',
        ip: req.ip,
        resource: req.originalUrl,
        outcome: 'DENIED',
        metadata: { limiter: options.name, retryAfterSec },
      });

      res.status(429).json({
        error: 'Terlalu banyak permintaan. Silakan tunggu beberapa saat sebelum mencoba lagi.',
        retryAfterSeconds: retryAfterSec,
      });
      return;
    }

    bucket.timestamps.push(now);
    buckets.set(clientKey, bucket);
    next();
  };
}
