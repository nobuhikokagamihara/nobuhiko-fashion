import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import type { ServerConfig } from '../config';
import type { SecurityAuditLogger } from '../utils/auditLog';

export const CSRF_COOKIE_NAME = 'koharu_csrf';
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  if (!cookieHeader) return {};
  const result: Record<string, string> = {};
  for (const part of cookieHeader.split(';')) {
    const eq = part.indexOf('=');
    if (eq <= 0) continue;
    const key = part.slice(0, eq).trim();
    const val = decodeURIComponent(part.slice(eq + 1).trim());
    result[key] = val;
  }
  return result;
}

export function issueCsrfToken(res: Response, config: ServerConfig): string {
  const token = crypto.randomBytes(24).toString('hex');
  res.cookie(CSRF_COOKIE_NAME, token, {
    httpOnly: false, // Double-submit pattern: JS reads cookie and echoes in X-CSRF-Token header
    sameSite: 'lax',
    secure: config.isProduction,
    path: '/',
    maxAge: 1000 * 60 * 60 * 4,
  });
  return token;
}

export function clearCsrfCookie(res: Response, config: ServerConfig): void {
  res.clearCookie(CSRF_COOKIE_NAME, {
    httpOnly: false,
    sameSite: 'lax',
    secure: config.isProduction,
    path: '/',
  });
}

export function createCorsAndCsrfMiddleware(config: ServerConfig, audit: SecurityAuditLogger) {
  const allowedOriginSet = new Set(config.allowedOrigins);

  return function corsAndCsrf(req: Request, res: Response, next: NextFunction): void {
    const origin = typeof req.headers.origin === 'string' ? req.headers.origin.replace(/\/+$/, '') : '';

    if (origin) {
      if (allowedOriginSet.has(origin)) {
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Vary', 'Origin');
        res.setHeader('Access-Control-Allow-Credentials', 'true');
        res.setHeader(
          'Access-Control-Allow-Headers',
          'Content-Type, Authorization, X-CSRF-Token, X-Admin-Totp, Idempotency-Key'
        );
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
      } else {
        audit.record({
          severity: 'WARN',
          eventType: 'CSRF_REJECTED',
          ip: req.ip,
          resource: req.originalUrl,
          outcome: 'DENIED',
          metadata: { reason: 'DISALLOWED_CORS_ORIGIN', origin },
        });
        res.status(403).json({ error: 'Origin tidak diizinkan oleh kebijakan CORS.' });
        return;
      }
    }

    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }

    // External signed webhook endpoint uses HMAC-SHA256 signature auth instead of browser CSRF
    if (req.path === '/api/payments/webhook') {
      next();
      return;
    }

    if (!SAFE_METHODS.has(req.method) && req.path.startsWith('/api/')) {
      // If Origin header is present, it was already verified against allowedOriginSet above.
      // For cookie-based sessions (or when CSRF cookie is present), require matching X-CSRF-Token.
      const cookies = parseCookies(req.headers.cookie);
      const hasSessionCookie = Boolean(cookies.koharu_session || cookies.__Host_koharu_session);
      const csrfCookie = cookies[CSRF_COOKIE_NAME];
      const csrfHeader = typeof req.headers['x-csrf-token'] === 'string' ? req.headers['x-csrf-token'] : '';

      if (hasSessionCookie || csrfCookie) {
        if (
          !csrfCookie ||
          !csrfHeader ||
          csrfCookie.length !== csrfHeader.length ||
          !crypto.timingSafeEqual(Buffer.from(csrfCookie), Buffer.from(csrfHeader))
        ) {
          audit.record({
            severity: 'WARN',
            eventType: 'CSRF_REJECTED',
            ip: req.ip,
            resource: req.originalUrl,
            outcome: 'DENIED',
            metadata: { reason: 'INVALID_CSRF_TOKEN' },
          });
          res.status(403).json({ error: 'Token CSRF tidak valid atau kedaluwarsa.' });
          return;
        }
      } else if (!origin && req.headers['sec-fetch-site'] === 'cross-site') {
        audit.record({
          severity: 'WARN',
          eventType: 'CSRF_REJECTED',
          ip: req.ip,
          resource: req.originalUrl,
          outcome: 'DENIED',
          metadata: { reason: 'CROSS_SITE_FETCH_BLOCKED' },
        });
        res.status(403).json({ error: 'Permintaan lintas situs diblokir.' });
        return;
      }
    }

    next();
  };
}
