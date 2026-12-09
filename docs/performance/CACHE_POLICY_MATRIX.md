# Cache Policy Matrix — Koharu Atelier

| Resource / Route | Sensitivity | Browser Cache | CDN / Shared Cache | App Cache (`CacheManager`) | `Vary` Header | Authoritative Source for Checkout? |
|---|---|---|---|---|---|---|
| `/assets/*.[hash].js`, `*.css` | Public | `public, max-age=31536000, immutable` | Yes (1y) | N/A (Static disk + br/gzip) | `Accept-Encoding` | N/A |
| `/src/assets/images/*` | Public | `public, max-age=86400, stale-while-revalidate=604800` | Yes (1d + SWR) | N/A | `Accept-Encoding` | N/A |
| `/index.html`, SPA routes | Public | `public, max-age=0, must-revalidate` | Revalidate | N/A | `Accept-Encoding` | N/A |
| `GET /api/products`, `GET /api/products/:id` | Public | `public, max-age=30, s-maxage=60, stale-while-revalidate=120` + `ETag` | Yes (`s-maxage=60`) | Yes (`catalog:*`, TTL 60s) | `Accept-Encoding` | **NO** (Display only; `POST /api/orders` reads `StoreEngine` directly) |
| `GET /api/shipping/rates` | Semi-dynamic (Public) | `public, max-age=300, s-maxage=600, stale-while-revalidate=1800` + `ETag` | Yes (`s-maxage=600`) | Yes (`shipping:*`, TTL 300s) | `Accept-Encoding` | **NO** (`POST /api/orders` recomputes tariff from server weight) |
| `GET /api/health` | Public | `no-store` | No | No | — | N/A |
| `GET /api/csrf` | Session-bound | `private, no-store, no-cache, must-revalidate` | **NEVER** | No | `Origin, Cookie` | N/A |
| `GET /api/orders`, `GET /api/orders/:id` | **Private** | `private, no-store, no-cache, must-revalidate` | **NEVER** | **NEVER** | `Authorization, Cookie, Origin` | Yes (Owner-scoped) |
| `GET /api/auth/sessions` | **Private** | `private, no-store, no-cache, must-revalidate` | **NEVER** | **NEVER** | `Authorization, Cookie, Origin` | Yes |
| `GET /api/privacy/export` | **Private PII** | `private, no-store, no-cache, must-revalidate` | **NEVER** | **NEVER** | `Authorization, Cookie, Origin` | Yes |
| `POST /api/orders`, `POST /api/vouchers/validate` | **Highly Sensitive** | `private, no-store, no-cache, must-revalidate` | **NEVER** | **NEVER** | `Authorization, Cookie, Origin` | Yes |
| `POST /api/payments/*`, `/api/admin/*` | **Highly Sensitive** | `private, no-store, no-cache, must-revalidate` | **NEVER** | **NEVER** | `Authorization, Cookie, Origin` | Yes |
