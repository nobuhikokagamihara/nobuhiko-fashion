# Cache Invalidation & Data Consistency Strategy — Koharu Atelier

## 1. Event-Driven Invalidation Triggers

| Domain Event | Trigger Location | Cache Namespace Invalidated | Consistency Guarantee |
|---|---|---|---|
| Product created / updated | `StoreEngine.saveProduct` | `catalog:` (list + `product:${id}`) | Immediate synchronous invalidation inside `withLock`; new ETag generated on next read |
| Product deleted | `StoreEngine.deleteProduct` | `catalog:` | Immediate removal; `GET /api/products/:id` returns `404` immediately |
| Order placed (stock decremented) | `StoreEngine.createOrder` | `catalog:` | Stock display refreshes within 0ms on origin; checkout always reads uncached `StoreEngine` stock inside `withLock` |
| Order cancelled or refunded (stock restored) | `StoreEngine.updateOrderStatus`, `StoreEngine.refundOrder` | `catalog:` | Immediate origin cache purge |
| Shipping rule update | Deployment / config reload | `shipping:` | TTL 300s bounds staleness; `POST /api/orders` always recomputes tariff authoritatively |

## 2. Consistency Rules
1. **Checkout Never Uses Cache:** `createOrder` runs inside an exclusive async lock (`withLock`) reading live `this.products`, `this.orders`, and `this.voucherGlobalUsage` maps — never `CacheManager`.
2. **Payment State Never Cached:** `POST /api/payments/webhook`, `POST /api/payments/sandbox-confirm`, and `GET /api/orders` bypass all shared caches and send `Cache-Control: private, no-store`.
3. **Fallback on Cache Error:** Cache read/write exceptions are non-fatal; origin `StoreEngine` fulfills the request directly.
