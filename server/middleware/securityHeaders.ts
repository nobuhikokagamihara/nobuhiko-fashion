import type { NextFunction, Request, Response } from 'express';
import type { ServerConfig } from '../config';

export function buildContentSecurityPolicy(isProduction: boolean): string {
  const directives = [
    "default-src 'self'",
    // Avoid unsafe-inline / unsafe-eval for scripts; Vite production build emits external module scripts
    isProduction ? "script-src 'self'" : "script-src 'self' 'unsafe-inline'",
    // Tailwind & Google Fonts stylesheets
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com data:",
    "img-src 'self' data: https:",
    "connect-src 'self' https://*.googleapis.com https://*.firebaseio.com wss://*.firebaseio.com https://identitytoolkit.googleapis.com https://securetoken.googleapis.com",
    "frame-src 'self' https://*.firebaseapp.com https://accounts.google.com",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ];

  if (isProduction) {
    directives.push('upgrade-insecure-requests');
  }

  return directives.join('; ');
}

export function createSecurityHeadersMiddleware(config: ServerConfig) {
  const csp = buildContentSecurityPolicy(config.isProduction);

  return function securityHeaders(req: Request, res: Response, next: NextFunction): void {
    res.removeHeader('X-Powered-By');
    res.setHeader('Content-Security-Policy', csp);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader(
      'Permissions-Policy',
      'camera=(), microphone=(), geolocation=(), payment=(self), usb=(), interest-cohort=()'
    );
    // Allows Google Sign-In OAuth popup communication while isolating cross-origin openers
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    res.setHeader('X-DNS-Prefetch-Control', 'off');

    if (config.isProduction || req.secure || req.headers['x-forwarded-proto'] === 'https') {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains; preload');
    }

    if (req.path.startsWith('/api/')) {
      const isPublicCacheableRead =
        req.method === 'GET' &&
        (req.path === '/api/products' ||
          req.path.startsWith('/api/products/') ||
          req.path === '/api/shipping/rates');
      if (!isPublicCacheableRead) {
        res.setHeader('Cache-Control', 'private, no-store, no-cache, must-revalidate');
        res.setHeader('Pragma', 'no-cache');
        res.setHeader('Vary', 'Authorization, Cookie, Origin');
      }
    }

    next();
  };
}
