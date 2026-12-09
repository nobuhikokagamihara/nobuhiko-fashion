# Production Performance & Session Checklist — Koharu Atelier

| ID | Category | Requirement | Status | Action Required / Notes |
|---|---|---|---|---|
| **PERF-01** | Browser Cache | Hashed `/assets/*` served with `public, max-age=31536000, immutable`; `index.html` with `max-age=0, must-revalidate` | **PASS** | Enforced in `server/app.ts` static middleware; verified in production mode test. |
| **PERF-02** | CDN / Edge | CDN configured to respect origin `Cache-Control` and NEVER cache `Authorization`/`Cookie` or `private, no-store` responses | **NOT VERIFIED** | Configure CDN (Cloudflare/Cloud CDN) caching rules to bypass on `Cookie: koharu_session` / `Authorization` and honor `s-maxage`. |
| **PERF-03** | App Cache | `CacheManager` bounded LRU + TTL + stampede protection active for public catalog/shipping | **PASS** | Verified in `server/cacheAndSession.test.ts` (`99.83%` hit ratio in load run). |
| **PERF-04** | Multi-Instance | Distributed Redis cache & session store for >1 backend replicas | **NOT VERIFIED** | Current `CacheManager` and `SessionManager` are single-node in-memory; attach Redis adapter before scaling horizontally. |
| **PERF-05** | Compression | Brotli (`br`) & Gzip (`gzip`) active for JSON, JS, CSS, HTML | **PASS** | Pre-compressed cached payloads + `compressionMiddleware` verified (`-69.8%` wire reduction). |
| **PERF-06** | Frontend Bundles | Route-level code splitting & vendor chunks enabled; CI budget gate `<= 150 kB` raw entry JS | **PASS** | Entry JS `83.46 kB` (`25.15 kB` gzip); CI budget enforced in `.github/workflows/security.yml`. |
| **PERF-07** | Images | Hero LCP preloaded (`fetchpriority="high"`); secondary images lazy-loaded (`loading="lazy"`) | **PASS (Markup)** / **PARTIAL (Media)** | Transcode `15.09 MB` of `src/assets/images/*` to responsive AVIF/WebP `<picture>` sets before mobile launch. |
| **PERF-08** | Database | `firestore.indexes.json` deployed to Firebase project | **PARTIAL** | File created; run `firebase deploy --only firestore:indexes` on target project. |
| **PERF-09** | Sessions | `HttpOnly`, `SameSite=Lax`, `__Host-koharu_session` (prod), idle & absolute timeouts, rotation & server revocation | **PASS** | Verified in `server/cacheAndSession.test.ts`. |
| **PERF-10** | Telemetry | Alerting & RUM CWV (LCP/INP/CLS p75) connected to `/api/admin/performance` & field monitoring | **NOT VERIFIED** | Wire hosting APM + Web Vitals RUM beacon before launch. |
