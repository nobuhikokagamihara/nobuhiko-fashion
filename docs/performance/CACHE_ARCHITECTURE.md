# Multi-Layer Cache Architecture — Koharu Atelier

**Design Principle:** Maximize speed for public catalog, shipping estimates, and static assets while strictly prohibiting shared caching of customer PII, orders, payment state, and admin data.

---

## 1. Architecture Overview (4 Layers)

```
Browser (Layer 1)
  ├── Hashed JS/CSS (/assets/*.[hash].*) -> immutable 1y (public, max-age=31536000, immutable)
  ├── Product Images (/src/assets/images/*) -> 1d + 7d SWR
  ├── HTML (index.html) -> max-age=0, must-revalidate
  └── Public APIs (GET /api/products, /api/shipping/rates) -> ETag + short max-age + SWR
        │
CDN / Edge Proxy (Layer 2)
  ├── Caches ONLY public, unpersonalized GET responses (no Cookie/Authorization variance)
  ├── Respects origin Cache-Control (s-maxage, stale-while-revalidate)
  └── Bypasses / never caches Cache-Control: private, no-store responses
        │
Application Cache (Layer 3 — server/cache/cacheManager.ts)
  ├── Bounded LRU + TTL cache (maxEntries=500, maxObjectBytes=512 KB)
  ├── Namespaces: catalog:*, shipping:* (STRICTLY public data only)
  ├── Single-flight in-flight coalescing (prevents cache stampedes)
  ├── Negative/invalid input bounds (prevents cache penetration)
  └── Pre-computed ETag + Brotli/Gzip compressed buffers
        │
Database / Authoritative Store (Layer 4 — StoreEngine & Cloud Firestore)
  ├── Authoritative pricing, stock, voucher quotas, orders, payment ledger
  ├── Composite indexes in firestore.indexes.json (orders, chatThreads, paymentLedger)
  └── Checkout & payment confirmation ALWAYS bypass cache and read authoritative state
```

---

## 2. Why In-Memory Pluggable `CacheStore` Instead of Mandatory Redis
- **Architecture Fit:** The project runs as a Vite + React SPA with a single Express backend and Firebase Auth/Firestore, with no Redis daemon provisioned.
- **Zero-Overhead Evaluation:** An in-process bounded LRU + TTL `CacheManager` delivers sub-millisecond reads without network serialization overhead or new infrastructure dependencies.
- **Horizontal Scaling Path:** `CacheManager` implements a clean `CacheStore` interface (`get`, `set`, `delete`, `invalidatePrefix`) so a Redis adapter can be swapped in with zero route changes when scaling across multiple server instances.

---

## 3. Stampede, Penetration & Memory Protections
1. **Cache Stampede Prevention:** `getOrCompute(key, ttlMs, loader)` tracks `inFlight` Promises per key so 100 concurrent cache misses trigger only **1** computation.
2. **Cache Penetration Prevention:** Shipping queries validate `cityId` against `INDONESIAN_CITIES` and clamp `weightGrams` / `subtotal` before generating cache keys; unknown product IDs are not cached unboundedly.
3. **Bounded Memory:** Hard cap (`maxEntries: 500`, `maxObjectBytes: 512 * 1024`) with LRU eviction on access/insert.
4. **Failure Isolation:** If cache lookup/write fails, routes fall back directly to `StoreEngine` without breaking checkout or browsing.
