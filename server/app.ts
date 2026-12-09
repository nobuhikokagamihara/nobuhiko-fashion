import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { INDONESIAN_CITIES } from '../src/data/seedCatalog';
import type { DecryptedPii } from '../src/types/store';
import { calculateShippingRates } from '../src/utils/shipping';
import {
  buildCachedHttpPayload,
  CacheManager,
  type CachedPayload,
} from './cache/cacheManager';
import { loadServerConfig, type ServerConfig } from './config';
import {
  createAuthMiddleware,
  extractSessionIdFromRequest,
  getSessionCookieName,
  signSessionCookieToken,
  verifyFirebaseIdToken,
  type JwksFetcher,
} from './middleware/auth';
import { compressionMiddleware, selectAcceptedEncoding } from './middleware/compression';
import {
  clearCsrfCookie,
  createCorsAndCsrfMiddleware,
  issueCsrfToken,
} from './middleware/corsAndCsrf';
import { createRateLimiter } from './middleware/rateLimit';
import { createSecurityHeadersMiddleware } from './middleware/securityHeaders';
import { SESSION_POLICIES, SessionManager } from './services/sessionManager';
import { StoreBusinessError, StoreEngine } from './services/storeEngine';
import { SecurityAuditLogger } from './utils/auditLog';
import {
  ALLOWED_ORDER_STATUSES,
  cleanText,
  isValidDocumentId,
  isValidIndonesianPhone,
  isValidPostalCode,
  sanitizePlainObject,
  validateCreateOrderInput,
  validateProductInput,
} from './utils/validation';

export interface AppBundle {
  app: express.Express;
  config: ServerConfig;
  audit: SecurityAuditLogger;
  engine: StoreEngine;
  cache: CacheManager;
  sessions: SessionManager;
}

const VALID_CITY_IDS = new Set(INDONESIAN_CITIES.map((c) => c.id));

function sendCachedPayload(
  req: Request,
  res: Response,
  cached: CachedPayload,
  cacheControlHeader: string
): void {
  res.setHeader('Cache-Control', cacheControlHeader);
  res.setHeader('ETag', cached.etag);
  res.setHeader('Vary', 'Accept-Encoding');

  const ifNoneMatch = req.headers['if-none-match'];
  if (typeof ifNoneMatch === 'string' && ifNoneMatch.split(',').map((s) => s.trim()).includes(cached.etag)) {
    res.status(304).end();
    return;
  }

  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  const enc = selectAcceptedEncoding(
    typeof req.headers['accept-encoding'] === 'string' ? req.headers['accept-encoding'] : undefined
  );
  if (enc === 'br') {
    res.setHeader('Content-Encoding', 'br');
    res.setHeader('Content-Length', String(cached.brotliBuffer.byteLength));
    res.status(200).end(cached.brotliBuffer);
    return;
  }
  if (enc === 'gzip') {
    res.setHeader('Content-Encoding', 'gzip');
    res.setHeader('Content-Length', String(cached.gzipBuffer.byteLength));
    res.status(200).end(cached.gzipBuffer);
    return;
  }
  res.setHeader('Content-Length', String(cached.jsonBuffer.byteLength));
  res.status(200).end(cached.jsonBuffer);
}

function setSessionCookie(
  res: Response,
  token: string,
  role: 'owner' | 'customer',
  config: ServerConfig
): void {
  const maxAgeMs = SESSION_POLICIES[role].absoluteTimeoutMs;
  res.cookie(getSessionCookieName(config), token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: config.isProduction,
    path: '/',
    maxAge: maxAgeMs,
  });
}

export function createApp(overrides?: {
  config?: ServerConfig;
  jwksFetcher?: JwksFetcher;
}): AppBundle {
  const config = overrides?.config || loadServerConfig();
  const audit = new SecurityAuditLogger();
  const cache = new CacheManager({ maxEntries: 500, maxObjectBytes: 512 * 1024 });
  const sessions = new SessionManager();
  const engine = new StoreEngine(config, audit, {
    onCatalogMutated: () => {
      cache.invalidateNamespace('catalog:');
    },
  });
  const { requireAuth, requireAdmin } = createAuthMiddleware(config, audit, sessions, {
    jwksFetcher: overrides?.jwksFetcher,
  });

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  // Capture rawBody ONLY for signed payment webhook HMAC verification
  app.use(
    express.json({
      limit: '64kb',
      verify: (req, _res, buf) => {
        (req as Request & { rawBody?: string }).rawBody = buf.toString('utf8');
      },
    })
  );

  app.use(createSecurityHeadersMiddleware(config));
  app.use(createCorsAndCsrfMiddleware(config, audit));

  // Compress dynamic API JSON (for endpoints not already serving pre-compressed CachedPayload) & static assets
  app.use(compressionMiddleware);

  const publicReadLimiter = createRateLimiter(
    { name: 'public-read', windowMs: 60_000, maxRequests: 1200 },
    audit
  );
  const generalLimiter = createRateLimiter(
    { name: 'api-general', windowMs: 60_000, maxRequests: 180 },
    audit
  );
  const authLimiter = createRateLimiter(
    { name: 'auth-session', windowMs: 15 * 60_000, maxRequests: 30 },
    audit
  );
  const checkoutLimiter = createRateLimiter(
    { name: 'checkout', windowMs: 60_000, maxRequests: 15 },
    audit
  );
  const voucherLimiter = createRateLimiter(
    { name: 'voucher', windowMs: 60_000, maxRequests: 15 },
    audit
  );

  app.use('/api', (req, res, next) => {
    const isPublicRead =
      req.method === 'GET' &&
      (req.path === '/products' ||
        req.path.startsWith('/products/') ||
        req.path === '/shipping/rates' ||
        req.path === '/health');
    return isPublicRead ? publicReadLimiter(req, res, next) : generalLimiter(req, res, next);
  });

  // Health & CSRF bootstrap
  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      service: 'koharu-atelier-api',
      paymentMode: config.paymentMode,
      timestamp: new Date().toISOString(),
    });
  });

  app.get('/api/csrf', (req, res) => {
    const csrfToken = issueCsrfToken(res, config);
    res.json({ csrfToken, origin: config.appUrl });
  });

  // Exchange verified Firebase ID token for server-managed HttpOnly signed session cookie
  app.post('/api/auth/session', authLimiter, async (req, res) => {
    try {
      const body = sanitizePlainObject(req.body);
      const idToken = typeof body?.idToken === 'string' ? body.idToken.trim() : '';
      if (!idToken) {
        res.status(400).json({ error: 'Token autentikasi diperlukan.' });
        return;
      }

      const actor = await verifyFirebaseIdToken(
        idToken,
        config.firebaseProjectId,
        overrides?.jwksFetcher
      );
      if (!actor.emailVerified) {
        audit.record({
          severity: 'WARN',
          eventType: 'AUTH_LOGIN_FAILED',
          actorUid: actor.uid,
          ip: req.ip,
          resource: '/api/auth/session',
          outcome: 'DENIED',
          metadata: { reason: 'EMAIL_NOT_VERIFIED' },
        });
        res.status(403).json({ error: 'Email akun harus terverifikasi.' });
        return;
      }

      // Rotate any prior session cookie to prevent session fixation
      const priorSid = extractSessionIdFromRequest(req, config);
      if (priorSid) {
        sessions.revokeSession(priorSid);
      }

      const session = sessions.createSession({
        uid: actor.uid,
        email: actor.email,
        emailVerified: actor.emailVerified,
        role: actor.role,
        mfaVerified: actor.mfaVerified,
        userAgent: typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : undefined,
      });

      const cookieToken = signSessionCookieToken(session, config);
      setSessionCookie(res, cookieToken, session.role, config);
      const csrfToken = issueCsrfToken(res, config);

      audit.record({
        severity: 'INFO',
        eventType: 'AUTH_LOGIN_SUCCESS',
        actorUid: actor.uid,
        actorRole: actor.role,
        ip: req.ip,
        resource: '/api/auth/session',
        outcome: 'SUCCESS',
      });

      res.json({
        authenticated: true,
        role: actor.role,
        mfaVerified: actor.mfaVerified,
        expiresAt: new Date(session.absoluteExpiresAt).toISOString(),
        idleTimeoutSeconds: Math.floor(SESSION_POLICIES[session.role].idleTimeoutMs / 1000),
        csrfToken,
      });
    } catch {
      audit.record({
        severity: 'WARN',
        eventType: 'AUTH_LOGIN_FAILED',
        ip: req.ip,
        resource: '/api/auth/session',
        outcome: 'DENIED',
      });
      res.status(401).json({ error: 'Token login tidak valid.' });
    }
  });

  // Explicit session rotation endpoint (for privilege changes or periodic client renewal)
  app.post('/api/auth/rotate', authLimiter, requireAuth, (req, res) => {
    const oldSid = req.actor?.sessionId;
    if (!oldSid) {
      res.status(400).json({ error: 'Rotasi hanya tersedia untuk sesi cookie aktif.' });
      return;
    }
    const rotated = sessions.rotateSession(oldSid, {
      userAgent: typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : undefined,
    });
    if (!rotated) {
      res.status(401).json({ error: 'Sesi sudah kedaluwarsa atau dicabut.' });
      return;
    }
    const cookieToken = signSessionCookieToken(rotated, config);
    setSessionCookie(res, cookieToken, rotated.role, config);
    const csrfToken = issueCsrfToken(res, config);
    res.json({
      rotated: true,
      expiresAt: new Date(rotated.absoluteExpiresAt).toISOString(),
      csrfToken,
    });
  });

  // Multi-device session listing & revocation
  app.get('/api/auth/sessions', requireAuth, (req, res) => {
    const list = sessions.listUserSessions(req.actor!.uid, req.actor!.sessionId);
    res.json({ sessions: list });
  });

  app.delete('/api/auth/sessions/:sessionId', requireAuth, (req, res) => {
    const pubId = String(req.params.sessionId || '').trim();
    if (!/^[0-9a-f]{16}$/.test(pubId)) {
      res.status(400).json({ error: 'ID sesi tidak valid.' });
      return;
    }
    const revoked = sessions.revokeByPublicSessionId(req.actor!.uid, pubId);
    if (!revoked) {
      res.status(404).json({ error: 'Sesi tidak ditemukan.' });
      return;
    }
    audit.record({
      severity: 'INFO',
      eventType: 'SESSION_REVOKED',
      actorUid: req.actor!.uid,
      actorRole: req.actor!.role,
      ip: req.ip,
      resource: `/api/auth/sessions/${pubId}`,
      outcome: 'SUCCESS',
    });
    res.json({ revoked: true });
  });

  app.post('/api/auth/logout', (req, res) => {
    const sid = extractSessionIdFromRequest(req, config);
    if (sid) {
      sessions.revokeSession(sid);
    }
    res.clearCookie(getSessionCookieName(config), {
      httpOnly: true,
      sameSite: 'lax',
      secure: config.isProduction,
      path: '/',
    });
    clearCsrfCookie(res, config);
    audit.record({
      severity: 'INFO',
      eventType: 'SESSION_REVOKED',
      actorUid: req.actor?.uid,
      ip: req.ip,
      resource: '/api/auth/logout',
      outcome: 'SUCCESS',
    });
    res.json({ ok: true });
  });

  app.post('/api/auth/logout-all', requireAuth, (req, res) => {
    const count = sessions.revokeAllUserSessions(req.actor!.uid);
    res.clearCookie(getSessionCookieName(config), {
      httpOnly: true,
      sameSite: 'lax',
      secure: config.isProduction,
      path: '/',
    });
    clearCsrfCookie(res, config);
    audit.record({
      severity: 'INFO',
      eventType: 'SESSION_REVOKED',
      actorUid: req.actor!.uid,
      actorRole: req.actor!.role,
      ip: req.ip,
      resource: '/api/auth/logout-all',
      outcome: 'SUCCESS',
      metadata: { revokedCount: count },
    });
    res.json({ ok: true, revokedCount: count });
  });

  // Public catalog & shipping quote (Multi-layer cached + ETag + Pre-compressed br/gzip)
  app.get('/api/products', async (req, res, next) => {
    try {
      const payload = await cache.getOrCompute('catalog:all', 60_000, () => {
        const built = buildCachedHttpPayload({ products: engine.listProducts() });
        return { value: built, byteSize: built.byteSize };
      });
      sendCachedPayload(req, res, payload, 'public, max-age=30, s-maxage=60, stale-while-revalidate=120');
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/products/:productId', async (req, res, next) => {
    try {
      const productId = String(req.params.productId || '');
      if (!isValidDocumentId(productId)) {
        res.status(400).json({ error: 'ID produk tidak valid.' });
        return;
      }
      // Penetration defense: verify existence before caching
      const exists = engine.getProduct(productId);
      if (!exists) {
        res.status(404).json({ error: 'Produk tidak ditemukan.' });
        return;
      }
      const payload = await cache.getOrCompute(`catalog:item:${productId}`, 60_000, () => {
        const built = buildCachedHttpPayload({ product: exists });
        return { value: built, byteSize: built.byteSize };
      });
      sendCachedPayload(req, res, payload, 'public, max-age=30, s-maxage=60, stale-while-revalidate=120');
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/shipping/rates', async (req, res, next) => {
    try {
      const rawCityId = typeof req.query.cityId === 'string' ? req.query.cityId.trim() : 'jakarta-selatan';
      const cityId = VALID_CITY_IDS.has(rawCityId) ? rawCityId : 'jakarta-selatan';
      // Normalize weight & threshold buckets so cache keys cannot explode unboundedly (penetration defense)
      const weightGrams = Math.min(50_000, Math.max(50, Math.round(Number(req.query.weightGrams) || 300)));
      const rawSubtotal = Math.min(500_000_000, Math.max(0, Math.round(Number(req.query.subtotal) || 0)));
      const freeShipBucket = rawSubtotal >= 650_000 ? 'free' : 'std';
      const chargeableKgBucket = weightGrams <= 1300 ? 1 : 1 + Math.ceil((weightGrams - 1300) / 1000);

      const cacheKey = `shipping:${cityId}:${chargeableKgBucket}:${freeShipBucket}`;
      const payload = await cache.getOrCompute(cacheKey, 300_000, () => {
        const rates = calculateShippingRates(cityId, weightGrams, rawSubtotal);
        const built = buildCachedHttpPayload({ rates });
        return { value: built, byteSize: built.byteSize };
      });
      sendCachedPayload(req, res, payload, 'public, max-age=300, s-maxage=600, stale-while-revalidate=1800');
    } catch (err) {
      next(err);
    }
  });

  // Authenticated voucher validation
  app.post('/api/vouchers/validate', voucherLimiter, requireAuth, (req, res) => {
    const body = sanitizePlainObject(req.body);
    const code = typeof body?.code === 'string' ? body.code.trim().toUpperCase() : '';
    const subtotal = Number(body?.subtotal);
    if (!/^[A-Z0-9_-]{3,32}$/.test(code) || !Number.isFinite(subtotal) || subtotal < 0) {
      res.status(400).json({ valid: false, error: 'Kode promo atau subtotal tidak valid.' });
      return;
    }
    const check = engine.validateVoucherForUser(req.actor!.uid, code, subtotal);
    if ('reason' in check) {
      res.status(400).json({ valid: false, error: check.reason });
      return;
    }
    res.json({
      valid: true,
      code: check.rule.code,
      percent: check.rule.percent,
      label: check.rule.label,
      discountAmount: check.discountAmount,
    });
  });

  // Admin product CRUD
  app.post('/api/products', requireAdmin, async (req, res, next) => {
    try {
      const parsed = validateProductInput(req.body);
      if ('error' in parsed) {
        res.status(400).json({ error: parsed.error });
        return;
      }
      const product = await engine.saveProduct(req.actor!.uid, parsed.data, undefined, req.ip);
      res.status(201).json({ product });
    } catch (err) {
      next(err);
    }
  });

  app.put('/api/products/:productId', requireAdmin, async (req, res, next) => {
    try {
      const productId = String(req.params.productId || '');
      if (!isValidDocumentId(productId)) {
        res.status(400).json({ error: 'ID produk tidak valid.' });
        return;
      }
      const parsed = validateProductInput(req.body);
      if ('error' in parsed) {
        res.status(400).json({ error: parsed.error });
        return;
      }
      const product = await engine.saveProduct(req.actor!.uid, parsed.data, productId, req.ip);
      res.json({ product });
    } catch (err) {
      next(err);
    }
  });

  app.delete('/api/products/:productId', requireAdmin, async (req, res, next) => {
    try {
      const productId = String(req.params.productId || '');
      if (!isValidDocumentId(productId)) {
        res.status(400).json({ error: 'ID produk tidak valid.' });
        return;
      }
      const deleted = await engine.deleteProduct(req.actor!.uid, productId, req.ip);
      if (!deleted) {
        res.status(404).json({ error: 'Produk tidak ditemukan.' });
        return;
      }
      res.json({ deleted: true });
    } catch (err) {
      next(err);
    }
  });

  // Orders & Authoritative Checkout (NEVER cached in shared caches)
  app.get('/api/orders', requireAuth, (req, res) => {
    const orders = engine.listOrdersForActor(req.actor!.uid, req.actor!.role === 'owner');
    res.json({ orders });
  });

  app.get('/api/orders/:orderId', requireAuth, (req, res) => {
    const orderId = String(req.params.orderId || '');
    if (!isValidDocumentId(orderId)) {
      res.status(400).json({ error: 'ID pesanan tidak valid.' });
      return;
    }
    const order = engine.getOrderForActor(orderId, req.actor!.uid, req.actor!.role === 'owner');
    if (!order) {
      res.status(404).json({ error: 'Pesanan tidak ditemukan.' });
      return;
    }
    res.json({ order });
  });

  app.post('/api/orders', checkoutLimiter, requireAuth, async (req, res, next) => {
    try {
      const headerIdem =
        typeof req.headers['idempotency-key'] === 'string'
          ? req.headers['idempotency-key']
          : undefined;
      const bodyWithIdem =
        req.body && typeof req.body === 'object'
          ? { ...req.body, idempotencyKey: req.body.idempotencyKey || headerIdem }
          : req.body;

      const parsed = validateCreateOrderInput(bodyWithIdem);
      if ('error' in parsed) {
        res.status(400).json({ error: parsed.error });
        return;
      }

      const result = await engine.createOrder(req.actor!.uid, parsed.data, req.ip);
      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  });

  app.patch('/api/orders/:orderId/status', requireAuth, async (req, res, next) => {
    try {
      const orderId = String(req.params.orderId || '');
      if (!isValidDocumentId(orderId)) {
        res.status(400).json({ error: 'ID pesanan tidak valid.' });
        return;
      }
      const body = sanitizePlainObject(req.body);
      const newStatus = body?.orderStatus;
      if (typeof newStatus !== 'string' || !ALLOWED_ORDER_STATUSES.includes(newStatus as never)) {
        res.status(400).json({ error: 'Status pesanan tidak valid.' });
        return;
      }

      const trackingNumber =
        typeof body?.trackingNumber === 'string' ? body.trackingNumber.trim().slice(0, 64) : undefined;

      const updated = await engine.updateOrderStatus({
        orderId,
        actorUid: req.actor!.uid,
        isOwnerAdmin: req.actor!.role === 'owner',
        newStatus: newStatus as never,
        trackingNumber,
        ip: req.ip,
      });
      res.json({ order: updated });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/orders/:orderId/refund', requireAdmin, async (req, res, next) => {
    try {
      const orderId = String(req.params.orderId || '');
      if (!isValidDocumentId(orderId)) {
        res.status(400).json({ error: 'ID pesanan tidak valid.' });
        return;
      }
      const body = sanitizePlainObject(req.body);
      const reason = cleanText(body?.reason, 3, 200);
      if (!reason) {
        res.status(400).json({ error: 'Alasan refund harus diisi (3–200 karakter).' });
        return;
      }

      const refunded = await engine.refundOrder({
        orderId,
        adminUid: req.actor!.uid,
        reason,
        ip: req.ip,
      });
      res.json({ order: refunded });
    } catch (err) {
      next(err);
    }
  });

  // Payment Webhook
  app.post('/api/payments/webhook', async (req, res, next) => {
    try {
      const rawBody = (req as Request & { rawBody?: string }).rawBody || JSON.stringify(req.body || {});
      const signatureHex =
        typeof req.headers['x-webhook-signature'] === 'string'
          ? req.headers['x-webhook-signature'].trim()
          : '';
      const timestampHeader =
        typeof req.headers['x-webhook-timestamp'] === 'string'
          ? req.headers['x-webhook-timestamp'].trim()
          : '';

      const result = await engine.processPaymentWebhook({
        rawBody,
        signatureHex,
        timestampHeader,
        ip: req.ip,
      });
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  // Sandbox payment confirmation
  app.post('/api/payments/sandbox-confirm', checkoutLimiter, requireAuth, async (req, res, next) => {
    try {
      const body = sanitizePlainObject(req.body);
      const intentId = typeof body?.intentId === 'string' ? body.intentId.trim() : '';
      if (!intentId || intentId.length > 100) {
        res.status(400).json({ error: 'ID payment intent tidak valid.' });
        return;
      }
      const order = await engine.confirmSandboxPayment(req.actor!.uid, intentId, req.ip);
      res.json({ order });
    } catch (err) {
      next(err);
    }
  });

  // Profile PII Vault & UU No. 27 Tahun 2022 Privacy Rights
  app.put('/api/profile/pii', requireAuth, (req, res) => {
    const body = sanitizePlainObject(req.body);
    if (!body) {
      res.status(400).json({ error: 'Payload profil tidak valid.' });
      return;
    }
    const displayName = cleanText(body.displayName, 2, 80);
    if (!displayName) {
      res.status(400).json({ error: 'Nama tampilan harus 2–80 karakter.' });
      return;
    }
    if (!isValidIndonesianPhone(body.whatsapp)) {
      res.status(400).json({ error: 'Nomor WhatsApp tidak valid.' });
      return;
    }
    const address = cleanText(body.address, 0, 500) ?? '';
    const postalCode =
      typeof body.postalCode === 'string' && body.postalCode.trim()
        ? isValidPostalCode(body.postalCode)
        : '';
    if (postalCode === null) {
      res.status(400).json({ error: 'Kode pos harus 5 digit angka.' });
      return;
    }
    const cityId = cleanText(body.cityId, 2, 64) || 'jakarta-selatan';
    const notes = cleanText(body.notes, 0, 300) || '';

    const pii: DecryptedPii = {
      whatsapp: (body.whatsapp as string).trim(),
      address,
      postalCode,
      cityId,
      notes,
    };
    const stored = engine.upsertUserPii(
      req.actor!.uid,
      req.actor!.email,
      displayName,
      pii,
      req.ip
    );
    res.json({ saved: true, ...stored });
  });

  app.get('/api/privacy/export', requireAuth, (req, res) => {
    const exported = engine.exportUserPersonalData(req.actor!.uid, req.ip);
    res.json(exported);
  });

  app.delete('/api/privacy/erase', requireAuth, (req, res) => {
    const result = engine.eraseUserPersonalData(req.actor!.uid, req.ip);
    res.json({ erased: true, ...result });
  });

  // Admin Security Audit Logs, Payment Ledger & Cache/Session Observability
  app.get('/api/admin/audit-logs', requireAdmin, (req, res) => {
    const limitCount = Math.min(200, Math.max(1, Number(req.query.limit) || 50));
    res.json({
      chainValid: audit.verifyChainIntegrity(),
      entries: audit.listRecent(limitCount),
    });
  });

  app.get('/api/admin/payment-ledger', requireAdmin, (_req, res) => {
    res.json({ ledger: engine.getPaymentLedgerForAdmin() });
  });

  app.get('/api/admin/performance', requireAdmin, (_req, res) => {
    const mem = process.memoryUsage();
    res.json({
      cache: cache.getStats(),
      sessions: sessions.getStats(),
      memoryMB: {
        rss: Number((mem.rss / 1_048_576).toFixed(2)),
        heapUsed: Number((mem.heapUsed / 1_048_576).toFixed(2)),
        heapTotal: Number((mem.heapTotal / 1_048_576).toFixed(2)),
      },
      uptimeSeconds: Math.round(process.uptime()),
    });
  });

  // Serve built SPA in production with tiered browser/CDN cache policies
  const distDir = path.resolve(import.meta.dirname, '..', 'dist');
  if (config.isProduction && fs.existsSync(distDir)) {
    // Tier 1: Immutable 1-year caching for Vite content-hashed JS/CSS bundles
    app.use(
      '/assets',
      express.static(path.join(distDir, 'assets'), {
        maxAge: '365d',
        immutable: true,
        etag: true,
        lastModified: true,
        index: false,
      })
    );
    // Tier 2: 24h + 7d stale-while-revalidate for product images
    app.use(
      '/src/assets/images',
      express.static(path.join(distDir, 'src', 'assets', 'images'), {
        etag: true,
        lastModified: true,
        index: false,
        setHeaders: (res) => {
          res.setHeader('Cache-Control', 'public, max-age=86400, stale-while-revalidate=604800');
        },
      })
    );
    app.use(express.static(distDir, { index: false, etag: true, maxAge: '1h' }));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/')) {
        next();
        return;
      }
      res.setHeader('Cache-Control', 'public, max-age=0, must-revalidate');
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  // API 404 fallback
  app.use('/api/*', (_req, res) => {
    res.status(404).json({ error: 'Endpoint API tidak ditemukan.' });
  });

  // Sanitized global error handler
  app.use((err: unknown, req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof StoreBusinessError) {
      res.status(err.statusCode).json({ error: err.message, code: err.code });
      return;
    }
    if (err && typeof err === 'object' && 'type' in err && (err as { type: string }).type === 'entity.parse.failed') {
      res.status(400).json({ error: 'Payload JSON tidak valid.' });
      return;
    }
    if (err && typeof err === 'object' && 'type' in err && (err as { type: string }).type === 'entity.too.large') {
      res.status(413).json({ error: 'Ukuran payload melebihi batas maksimum.' });
      return;
    }
    audit.record({
      severity: 'HIGH',
      eventType: 'ACCESS_DENIED',
      actorUid: req.actor?.uid,
      ip: req.ip,
      resource: req.originalUrl,
      outcome: 'ERROR',
      metadata: { message: err instanceof Error ? err.message : 'Unexpected server error' },
    });
    res.status(500).json({ error: 'Terjadi kesalahan internal server.' });
  });

  return { app, config, audit, engine, cache, sessions };
}
