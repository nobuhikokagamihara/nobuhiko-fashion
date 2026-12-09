# Load Test & Benchmark Results — Koharu Atelier

**Test Date:** 2026-12-10  
**Environment:** Local loopback `127.0.0.1` (`NODE_ENV=production`), Node.js `v24.21.0`, synthetic RS256 JWKS keypair & synthetic customer accounts.  
**Methodology:** Measured using Node `fetch` concurrency worker pools against `http.createServer(bundle.app)` (representing synthetic concurrent virtual workers over loopback; real WAN RTT/TLS/reverse-proxy latencies will differ).

---

## 1. Before vs. After Benchmark Comparison

| Scenario | Concurrency / Total | Baseline RPS | Optimized RPS | Baseline p50 / p95 / p99 (ms) | Optimized p50 / p95 / p99 (ms) | Wire Size Change | Errors |
|---|---|---:|---:|---|---|---|---:|
| `GET /api/products` (Brotli) | c=10 / 100 | 1,345.2 | 770.0 (cold+warm) | 5.70 / 18.64 / 19.99 | 7.64 / 49.41 / 54.11 | **6,374 B → 1,924 B (-69.8%)** | 0 |
| `GET /api/products` (Warm Burst) | c=50 / 500 | *Blocked (429 @ 120/min)* | **1,591.3** | — | **30.02 / 46.28 / 49.47** | **1,924 B (br)** | **0** |
| `GET /api/products` (`304 ETag`) | c=50 / 500 | N/A (no ETag cache) | **2,693.9** | — | **16.00 / 30.51 / 35.30** | **0 B body (`304`)** | **0** |
| `GET /api/shipping/rates` (Warm Burst) | c=50 / 500 | *Blocked (429 @ 120/min)* | **1,462.3** | — | **30.24 / 67.52 / 69.30** | **1,619 B → 565 B (-65.1%)** | **0** |
| `GET /api/orders` (Auth Session) | c=10 / 100 | N/A | **1,948.1** | — | **5.09 / 6.08 / 6.19** | `private, no-store` | **0** |

---

## 2. Resource & Cache Telemetry Observed
- **Cache Hit Ratio (`products` + `304` + `shipping` load run):** `99.83%` (`1,198` hits, `2` cold misses, `0` evictions, `12,980` bytes total cache memory).
- **Shipping Burst Run (`shipping_c50`):** `99.60%` hit ratio (`503` hits, `2` misses, `0` errors, `329 ms` total CPU time).
- **Memory Footprint:** RSS stabilized at `84.15 MB` (`c=10`) → `152.54 MB` (peak after 1,700+ pooled requests under GC).
- **Rate-Limit Stress Observation:** Sending >1,200 requests/min from a single IP triggers `429` + `Retry-After: 60` + `RATE_LIMIT_EXCEEDED` audit event as designed (`1,200 req/min` threshold per IP on `publicReadLimiter`).
