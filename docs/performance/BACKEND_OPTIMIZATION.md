# Backend Performance Optimization — Koharu Atelier

**Server Stack:** Express `^4.21.2` on Node.js `v24.21.0` (`server/app.ts`, `dist-server/index.js` `113.2 kB`).

---

## 1. Optimizations Implemented

1. **Pre-Compressed & ETag-Indexed Read-Through Cache ([server/cache/cacheManager.ts](file:///C:/Users/nauval%20jaiz/Downloads/nobuhiko-fashion/server/cache/cacheManager.ts)):**
   - `GET /api/products`, `GET /api/products/:productId`, and `GET /api/shipping/rates` pre-serialize JSON, compute SHA-256 strong `ETag`s, and pre-compress both `br` (Brotli quality 4) and `gzip` (level 6) buffers once per cache fill.
   - Conditional `If-None-Match` requests short-circuit with `304 Not Modified` and `0` payload bytes (`2,693.9 RPS` observed at 50 concurrency).
2. **Brotli / Gzip Compression Middleware ([server/middleware/compression.ts](file:///C:/Users/nauval%20jaiz/Downloads/nobuhiko-fashion/server/middleware/compression.ts)):**
   - Zero-dependency `node:zlib` compression for dynamic API responses and static text assets `>= 512 bytes`, reducing `GET /api/products` from `6,374 B` to `1,924 B` (`-69.8%`) and `GET /api/shipping/rates` from `1,619 B` to `565 B` (`-65.1%`).
3. **Split Rate Limiting ([server/app.ts](file:///C:/Users/nauval%20jaiz/Downloads/nobuhiko-fashion/server/app.ts)):**
   - Separated `publicReadLimiter` (`1,200 req/min/IP`) for cacheable `GET /api/products`, `/api/shipping/rates`, `/api/health` from `generalLimiter` (`180 req/min/IP`), `authLimiter` (`30 req/15m`), `checkoutLimiter` (`15 req/min`), and `voucherLimiter` (`15 req/min`).
4. **Session Touch Write-Throttling ([server/services/sessionManager.ts](file:///C:/Users/nauval%20jaiz/Downloads/nobuhiko-fashion/server/services/sessionManager.ts)):**
   - `validateSession` throttles sliding idle-timeout updates to once per 60 seconds (`ACTIVITY_TOUCH_THROTTLE_MS = 60_000`), avoiding session-store writes on every request.
5. **External Network Timeouts:**
   - Google JWKS fetcher enforces `AbortSignal.timeout(5000)` and caches JWKS keys per `Cache-Control: max-age` (capped at 1 hour).
6. **Production Static Delivery Tiers ([server/app.ts](file:///C:/Users/nauval%20jaiz/Downloads/nobuhiko-fashion/server/app.ts)):**
   - `/assets/*`: `maxAge: 365d, immutable: true`
   - `/src/assets/images/*`: `public, max-age=86400, stale-while-revalidate=604800`
   - `index.html`: `public, max-age=0, must-revalidate`
7. **Runtime Observability Endpoint:**
   - `GET /api/admin/performance` (Owner Admin + MFA) reports live `cache` hit/miss/eviction metrics, `sessions` lifecycle counts, RSS/heap memory, and process uptime without exposing secrets or PII.
