# Performance Baseline — Koharu Atelier (`nobuhiko-fashion`)

**Measurement Date:** 2026-12-10  
**Runtime Environment:** Node.js `v24.21.0` on Windows (local loopback `127.0.0.1`), Vite `v8.4.2`, Express `^4.21.2`, Firebase SDK `^13.4.0`.  
**Methodology:** Measured directly against the pre-optimization codebase (`npm run build` + `createApp()` HTTP loopback benchmarks at 10 concurrency / 100 requests per endpoint, and 20 concurrency / 400 requests burst). Laboratory Core Web Vitals (LCP/INP/CLS) from real browser RUM are marked **NOT VERIFIED** where no live headless Chromium/production RUM telemetry is connected.

---

## 1. Baseline Frontend Bundle & Asset Sizes (Observed)

| Asset Category | File / Path | Uncompressed Size | Gzip Size | Notes |
|---|---|---:|---:|---|
| Main Entry JS | `dist/assets/index--cYSXL6i.js` | 1,145,746 bytes (1,145.74 kB) | 335.82 kB | Single monolithic chunk bundling React, Motion, Firebase Auth, Firestore, Storefront, Catalog, PDP, Checkout, Admin Portal & Dashboard |
| Main CSS | `dist/assets/index-C23rEHMl.css` | 78,164 bytes (78.16 kB) | 13.07 kB | Tailwind CSS v4 bundle |
| HTML Entry | `dist/index.html` | 1,640 bytes (1.64 kB) | 0.77 kB | Loads Google Fonts stylesheet (`Fraunces`, `JetBrains Mono`, `Plus Jakarta Sans`) |
| `src/assets/images/` (27 files) | Copied verbatim into `dist/src/assets/images/` | 15,094,817 bytes (15.09 MB) | — | Unoptimized PNG/JPG up to 936.7 kB/file (`product_natsu_linen_set_1796818292454.jpg`, `hero_sakura_editorial_1796814673966.jpg` 735.3 kB) |
| `public/assets/aistudio/` (5 files) | Copied into `dist/assets/` | 485,723 bytes (485.7 kB) | — | Static assets in `public/assets` |
| Backend Bundle | `dist-server/index.js` | 92.0 kB | — | Bundled ESM Express server (`--packages=external`) |

---

## 2. Baseline Server API Latency, Throughput & Headers (Observed)

Measured with 100 requests @ 10 concurrent workers on `http://127.0.0.1` (isolated fresh server per endpoint to avoid the 120 req/min general limiter):

| Endpoint | RPS | p50 (ms) | p95 (ms) | p99 (ms) | Avg Payload | `Cache-Control` | `Content-Encoding` | RSS Memory |
|---|---:|---:|---:|---:|---:|---|---|---:|
| `GET /api/health` | 859.9 | 8.26 | 41.13 | 44.71 | 109 B | `no-store, no-cache, must-revalidate, private` | `none` | 76.13 MB |
| `GET /api/products` | 1,345.2 | 5.70 | 18.64 | 19.99 | 6,374 B | `no-store, no-cache, must-revalidate, private` | `none` | 82.16 MB |
| `GET /api/shipping/rates` | 1,332.9 | 6.03 | 15.31 | 17.70 | 1,619 B | `no-store, no-cache, must-revalidate, private` | `none` | 84.21 MB |

### Burst Test (400 requests @ 20 concurrent workers)
- **Observed Result:** All endpoints shared a single 120 req/min IP rate limiter (`generalLimiter`), causing **280+ out of 400 requests (up to 100% on subsequent endpoint burst)** to fail with HTTP `429`!
- **Cache Hit Ratio:** `0%` (no server read-through cache, no `304 Not Modified` ETag short-circuiting on catalog/shipping JSON, and `Cache-Control: no-store` blocked browser/CDN caching on public catalog & shipping endpoints).

---

## 3. Baseline Session, Cookie & Database Findings
- **Sessions:** Stateless signed cookie (`koharu_session`, 4h flat TTL) with empty `revokedSessionIds` set in `auth.ts` (never populated on `/api/auth/logout`, no server-side session registry, no idle timeout, no session rotation on login/privilege change, no multi-device session listing/revocation).
- **Cookies:** `koharu_session` (HttpOnly, SameSite=Lax), `koharu_csrf` (12h TTL, non-HttpOnly double-submit token).
- **Frontend Auth & Persistence:** Firebase SDK persists auth state in IndexedDB; `StoreContext` stores `koharu_cart_v2`, `koharu_products_v3`, `koharu_vouchers_v1`, `koharu_wishlist_v1`, `koharu_favorites_v1` in `localStorage`.
- **Database Queries:** `StoreContext` runs `getDocs(query(collection(db, 'products'), where('price', '>=', 0), limit(40)))` on mount, and `orders` uses `onSnapshot` (`where('userId', '==', uid), limit(50)` for customers; `limit(50)` for admin). No server-side Firestore composite index definition (`firestore.indexes.json`) exists in the repository.

---

## 4. Core Web Vitals & Field Telemetry Status
- **LCP / INP / CLS (Mobile & Desktop p75):** **NOT VERIFIED** at baseline (no live production RUM or Lighthouse runner attached in this offline environment). Static bottlenecks directly explaining high LCP/TBT on mobile: `1.15 MB` single JS bundle + `735 kB` unprioritized hero JPEG + zero route-level lazy loading.
