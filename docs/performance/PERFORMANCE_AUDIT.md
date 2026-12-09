# Performance Audit — Koharu Atelier (`nobuhiko-fashion`)

**Audit Date:** 2026-12-10  
**Target Architecture:** React 19 + Vite 8 SPA backed by Express API + Firebase Auth / Cloud Firestore.

---

## Root-Cause Bottlenecks Identified

1. **Monolithic Frontend Bundle (`1,145.74 kB` / `335.82 kB` gzip):**
   - `src/App.tsx` statically imports every view (`CatalogView`, `ProductDetailView`, `ShippingCalculatorView`, `OrderHistoryView`, `ProfileView`, `AdminPortalView`, `AdminDashboardView`, `CheckoutModal`, `LiveChatWidget`). First-time mobile visitors on the storefront download Admin Portal, Order Tracking SVGs, and Checkout logic upfront.
   - `vite.config.ts` does not configure `manualChunks` / `codeSplitting` to isolate vendor chunks (`firebase`, `motion`, `lucide-react`, `react-dom`).
2. **All `/api/*` Endpoints Forced to `no-store` (`securityHeaders.ts`):**
   - Public read-only catalog (`GET /api/products`) and shipping tariff quotes (`GET /api/shipping/rates`) inherit `Cache-Control: no-store, no-cache, must-revalidate, private`, preventing browser memory/disk caching, CDN edge caching (`s-maxage` + `stale-while-revalidate`), and conditional `304 Not Modified` responses.
3. **No Response Compression (Brotli / Gzip) on Express Server:**
   - API JSON payloads (`6.4 kB` catalog, orders, audit logs) and static assets served by Express in production (`server/app.ts`) are sent uncompressed (`content-encoding: null`).
4. **Overly Restrictive Shared Rate Limiter on Public Reads:**
   - `generalLimiter` (120 req/min/IP) applies equally to cacheable `GET /api/products` / `GET /api/shipping/rates` and dynamic endpoints, causing false-positive `429` errors under normal storefront traffic bursts.
5. **Zero Application-Level Read-Through Cache / Pre-Serialized Catalog:**
   - `engine.listProducts()` clones arrays and re-serializes JSON on every request (`1,345 RPS` baseline) instead of serving a bounded, TTL + event-invalidated `CacheManager` entry with precomputed strong ETag and Brotli/Gzip buffers.
6. **Stateless-Only Session Cookie Without Server Lifecycle Controls:**
   - `POST /api/auth/logout` clears the cookie in the browser but **never revokes the session ID server-side** (the `revokedSessionIds` set was never populated!).
   - No idle timeout (`idleTimeoutSec`), no session rotation on authentication/privilege change, no multi-device session tracking (`GET /api/auth/sessions`), and no "logout all devices" (`POST /api/auth/logout-all`).
7. **Unbounded Frontend Image Loading & Missing Resource Hints:**
   - Product/lookbook `<img>` tags lack `decoding="async"`, explicit `loading="lazy"` on below-the-fold/secondary thumbnails, and `fetchPriority="high"` on the critical hero LCP image.
   - `index.html` loads 3 full Google Font families across wide weight ranges (`400..700`) and omits `<link rel="preload">` for the hero LCP image.
8. **Missing Firestore Composite Indexes & Query Field Discipline:**
   - No `firestore.indexes.json` exists for `orders` (`userId` + `createdAt` desc) and `chatThreads` (`userId` + `updatedAt` desc), forcing client-side sorting (`loaded.sort(...)` in `StoreContext.tsx`).
   - `StoreContext` executes `setCart(sanitizeCartItems(...))` on every `products` state update even when cart items didn't change, causing redundant re-renders and `localStorage` writes.
