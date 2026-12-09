# Security Test Plan — Koharu Atelier (`nobuhiko-fashion`)

**Objective:** Define repeatable, non-destructive security verification tests for authentication, authorization, business logic, payment webhooks, browser headers, and supply chain controls.  
**Environment:** Isolated local test server (`http://127.0.0.1:0`) with synthetic RSA-2048 JWKS keypair, synthetic user/admin accounts, and sandbox payment secrets. Never target production systems or real customer accounts.

---

## 1. Automated Security Test Suites

| Suite File | Scope | Execution Command |
|---|---|---|
| `firestore.rules.test.ts` | Firestore rules structural invariants (default-deny, `email_verified`, PII split, client `pending_payment` lock, immutable fields, `whatsappLogs` lock, Master Gate) | `npm test` |
| `src/utils/accessControl.test.ts` | Strict owner email + `emailVerified` gate and hidden admin route matching | `npm test` |
| `src/utils/encryption.test.ts` | Web Crypto AES-256-GCM v2 random salt/IV, AAD binding, tamper rejection | `npm test` |
| `src/utils/cartAndOrder.test.ts` | Cart revalidation (`sanitizeCartItems`), voucher expiry, phone masking, `wa.me` URL XSS blocking | `npm test` |
| `server/security.test.ts` | End-to-end HTTP API security regression suite | `npm test` |

---

## 2. Test Scenarios & Acceptance Criteria

### A. Authentication & JWT Security
1. **Unauthenticated Access:** `GET /api/orders` without token/cookie → `401`.
2. **Algorithm Confusion (`alg: none`, `HS256`):** JWT with `alg: none` or `HS256` → `401`.
3. **Expired Token:** JWT with `exp < now` → `401`.
4. **Unverified Email:** Admin email with `email_verified: false` → `403`.
5. **Session Cookie Attributes:** `POST /api/auth/session` sets `HttpOnly`, `SameSite=Lax`, and CSRF cookie.

### B. Authorization, RBAC & MFA Step-Up
1. **IDOR on Orders:** Customer B requests `GET /api/orders/:custAOrderId` → `404`.
2. **Customer Payment Self-Approval:** Customer sends `PATCH /api/orders/:id/status` with `orderStatus: "paid"` → `403`.
3. **Non-Owner Admin Endpoint Access:** Customer calls `/api/products` POST, `/api/orders/:id/refund`, `/api/admin/audit-logs` → `403`.
4. **Admin MFA Step-Up:** Owner admin without `X-Admin-Totp` (when `ADMIN_TOTP_SECRET` set) → `403 MFA_STEP_UP_REQUIRED`; with valid RFC 6238 code → `200`.

### C. Browser Security, CORS & CSRF
1. **Headers Check:** Response includes `Content-Security-Policy` (`object-src 'none'`, `frame-ancestors 'none'`), `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Cross-Origin-Opener-Policy: same-origin-allow-popups`, no `X-Powered-By`.
2. **Disallowed CORS Origin:** Request with `Origin: https://evil-attacker.example` → `403`.
3. **Missing CSRF Token:** Cookie-authenticated `POST /api/orders` without `X-CSRF-Token` → `403`.

### D. E-Commerce Business Logic & Concurrency
1. **Price & Total Tampering:** Client submits `unitPrice: 1, subtotal: 1, totalAmount: 1, orderStatus: "paid"` → server ignores client amounts, computes authoritative total (`625000 - 93750 + 14000`), sets `pending_payment` / `menunggu`.
2. **Negative Quantity:** Client submits `quantity: -2` → `400`.
3. **Concurrent Oversell Race:** Two parallel `POST /api/orders` requesting 4 units each when stock = 6 → strictly one `201` and one `409 INSUFFICIENT_STOCK`; stock = `2`.
4. **Voucher Reuse & Expiry:** `KOHARU15` rejected on second order (`400`); expired vouchers rejected.
5. **Idempotency Key:** Replaying `POST /api/orders` with same `Idempotency-Key` returns existing order without decrementing stock twice.

### E. Payment Webhooks & Refunds
1. **Forged HMAC Signature:** Invalid `X-Webhook-Signature` → `401`.
2. **Stale Timestamp Replay:** `X-Webhook-Timestamp` older than 300s → `401`.
3. **Amount Mismatch:** Webhook `amount != order.totalAmount` → `400`.
4. **Duplicate Webhook Delivery:** Same `eventId` delivered twice → second returns `{ status: "duplicate_ignored" }` with no duplicate ledger entry.
5. **Admin Refund:** MFA-verified admin refunds paid order → status `cancelled`, payment `gagal`, stock restored, ledger entry added; duplicate refund → `409`.
