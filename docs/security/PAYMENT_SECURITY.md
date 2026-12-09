# Payment Security Architecture & Controls — Koharu Atelier

**Standards:** PCI DSS 4.0.1 (Applicable Controls), OWASP ASVS 5.0.0 V4/V9, OWASP API Security Top 10

> **Compliance Boundary Notice:** Technical controls documented here implement defense-in-depth for payment workflows. Formal PCI DSS compliance requires a qualified QSA/SAQ assessment against the live hosted merchant & payment gateway environment.

---

## 1. Cardholder Data Minimization (PCI Scope Reduction)
- Koharu Atelier **does not collect, transmit, process, or store** full Primary Account Numbers (PAN), CVV/CVC codes, PIN blocks, or magnetic stripe data.
- `CheckoutModal.tsx` only offers QRIS, Virtual Account (BCA / Mandiri), and tokenized/last-4 confirmation (`cardLastFour`, strictly 4 digits) — no raw card entry form exists in the application.

---

## 2. Authoritative Server-Side Pricing & Payment Flow

1. **Order & Payment Intent Creation (`POST /api/orders`):**
   - Client sends `productId`, `size`, integer `quantity`, `cityId`, `courierRateId`, `paymentMethod`, optional `voucherCode`, and `Idempotency-Key`.
   - Server ignores any client-submitted `price`, `subtotal`, `discountAmount`, `shippingCost`, `totalAmount`, or `orderStatus`.
   - Server recalculates all totals from authoritative catalog (`SEED_PRODUCTS` / server catalog), validates voucher rules/quotas, validates shipping tariff, atomically decrements stock, and creates the order strictly in `orderStatus: 'pending_payment'` and `paymentStatus: 'menunggu'`.
   - Firestore rules (`firestore.rules`) independently enforce `incoming().orderStatus == 'pending_payment' && incoming().paymentStatus == 'menunggu'` on client-initiated creates, blocking client payment self-approval.

2. **Signed Webhook Verification (`POST /api/payments/webhook`):**
   - **HMAC-SHA256 Signature (`X-Webhook-Signature`):** Verified over `${timestamp}.${rawBody}` using `crypto.timingSafeEqual` against `PAYMENT_WEBHOOK_SECRET`.
   - **Timestamp Freshness (`X-Webhook-Timestamp`):** Rejects requests older than `300` seconds (`401 WEBHOOK_TIMESTAMP_INVALID`).
   - **Replay & Duplicate Protection:** `eventId` is tracked in `processedWebhookEvents`; duplicate deliveries return `{ status: 'duplicate_ignored' }` without re-applying state changes.
   - **Amount & Currency Integrity:** Verifies `payload.currency === 'IDR'` and `Math.round(payload.amount) === order.totalAmount`.
   - **Out-of-Order Safety:** Cancelled orders reject late `paid` webhooks into `paymentLedger` (`status: 'rejected'`) rather than reopening cancelled orders.

3. **Sandbox vs. Production Gateway Mode:**
   - Production must set `PAYMENT_MODE=gateway` and `SANDBOX_PAYMENT_ENABLED=false`.
   - `POST /api/payments/sandbox-confirm` returns `403 SANDBOX_DISABLED` when `sandboxPaymentEnabled` is false.

4. **Refund Authorization (`POST /api/orders/:orderId/refund`):**
   - Restricted strictly to verified Owner Admin (`requireAdmin` + TOTP MFA step-up when `ADMIN_TOTP_SECRET` is configured).
   - Prevents duplicate refunds (`409 ALREADY_REFUNDED`), restores inventory atomically for unshipped orders, writes an immutable `paymentLedger` refund record, and emits a `HIGH` severity audit event.

---

## 3. Payment Page Script Integrity (PCI DSS 6.4.3 / 11.6.1 Alignment)
- Checkout runs inside the React SPA protected by `Content-Security-Policy`:
  - `script-src 'self'` in production (zero `unsafe-inline`, zero `unsafe-eval`, zero third-party ad/tracker scripts on checkout).
  - `object-src 'none'`, `frame-ancestors 'none'`.
- **Remaining Operational Requirement:** When integrating an external PSP hosted checkout / JS SDK (e.g., Midtrans Snap), add its exact script origin + SRI hash (or nonce) to `CSP`, maintain a documented script inventory, and enable automated CSP violation reporting (`report-to` / `report-uri`) and DOM integrity monitoring per PCI DSS 6.4.3 & 11.6.1.
