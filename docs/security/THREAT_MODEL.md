# Threat Model — Koharu Atelier (`nobuhiko-fashion`)

**Methodology:** STRIDE + OWASP API/E-Commerce Business Logic Threat Modeling  
**Scope:** Storefront SPA, Authentication & Admin Portal, Firestore Rules, Checkout/Order/Payment Flow, PII Vault, Live Chat, and Production Server Layer.

---

## 1. Threat Actors

| Actor | Capability | Motivation |
|---|---|---|
| **T1: Unauthenticated External Attacker** | Network access, browser DevTools, automated scanners | Scrape customer PII, enumerate orders, abuse DoS/rate limits, exploit XSS/CSRF/clickjacking |
| **T2: Malicious Authenticated Customer** | Valid verified Google account + Firebase ID token; direct Firestore REST/SDK calls | Buy items for Rp 1 or Rp 1.000, mark orders `paid` without paying, apply stacked/fake discounts, buy negative/out-of-stock quantities, access other users' orders/PII |
| **T3: Compromised Admin Session / Insider** | Stolen Google OAuth session or XSS on admin portal | Exfiltrate all customer PII (`users/*/private/pii`), alter product prices, issue fraudulent refunds/cancellations |
| **T4: Supply Chain / Third-Party Script Attacker** | Malicious npm package, compromised CDN/font, or injected script | Skim payment selections, hijack Firebase auth tokens, exfiltrate decrypted PII from browser memory |

---

## 2. STRIDE Threat Analysis & Attack Scenarios

### S — Spoofing Identity
- **TH-S1 (Client-Side Payment Spoofing):** Customer modifies client state or calls Firestore `orders/{id}` create directly with `paymentStatus: 'terverifikasi'` and `orderStatus: 'paid'`, bypassing actual payment verification.
- **TH-S2 (Admin Account Takeover without MFA Enforcement):** Admin privilege relies solely on Google email match (`nobuhikokagamihara@gmail.com`). Firestore rules and client checks do not verify MFA (`firebase.sign_in_second_factor`) or short session age.
- **TH-S3 (Order/Chat Identity Spoofing):** Mitigated in part by `firestore.rules` checking `userId == request.auth.uid`, except `updateUserProfile` and `registerCustomerWithGoogle` rely on client-side state if `emailVerified == false`.

### T — Tampering with Data
- **TH-T1 (Price & Total Manipulation at Checkout — P0):** Because orders are created directly by the client in Firestore (`setDoc(doc(db, 'orders', orderId), ...)`), an attacker can send `totalAmount: 1000`, `subtotal: 1000`, `shippingCost: 0`, and `items[0].unitPrice: 100` for a Rp 625.000 item. `firestore.rules` only checks `subtotal >= 1000 && totalAmount >= 1000`!
- **TH-T2 (Cart & Quantity Tampering — P1):** `addToCart` and `updateCartQuantity` do not validate positive integers or cap against stock; `localStorage` cart can be edited to negative price or negative weight/quantity to offset positive items.
- **TH-T3 (Voucher Bypass & Reuse — P1):** Voucher validation runs only in the browser (`calculateCartSummary`). An attacker can claim arbitrary discounts server-bypassed in Firestore or reuse single-use/limited promotions without atomic server tracking.
- **TH-T4 (Inventory Overselling / Race Condition — P1):** Stock is never decremented in Firestore during `placeOrder` — only locally in React state (`setProducts`). Concurrent buyers can oversell limited stock indefinitely.
- **TH-T5 (Order Item & Log Tampering — P1):** `firestore.rules` checks `data.items[0] is map` and `data.whatsappLogs[0] is map` only — items `1..19` can be arbitrary strings/numbers/nested objects, and buyers can overwrite `whatsappLogs` during delivery/cancel updates.

### R — Repudiation
- **TH-R1 (Missing Security Audit Trail):** Failed admin logins, order status overrides, product price edits, and PII access have no immutable server-side audit log (`auditLogs` collection or structured server logs).
- **TH-R2 (Client-Forgeable Timestamps in Local Mode & Missing Payment Reference):** No payment transaction ledger or idempotency key links an order to a verified payment gateway event.

### I — Information Disclosure
- **TH-I1 (Weak Predictable Encryption Key for PII — P0):** `src/utils/encryption.ts` derives the AES-256-GCM key solely from `koharu-vault:${userId}` with a hardcoded static salt (`KoharuAtelier202`). Since `userId` (Firebase UID) is stored in plaintext on every `users/{uid}`, `orders/{id}`, and `chatThreads/{id}` document, anyone with read access to `encryptedPayload` / `encryptedContact` (or any leaked Firestore backup) can trivially recompute the key and decrypt every customer's WhatsApp number and home address.
- **TH-I2 (Verbose Error Logging & Auth Metadata Leakage — P2):** `handleFirestoreError` serializes `auth.currentUser` (UID, email, emailVerified, providerData) to `console.error` and throws it as an Error message.
- **TH-I3 (Demo Seed PII & LocalStorage Residual Data — P2):** `SEED_ORDERS` (containing phone/address previews and `recipientRaw`) is loaded into `localStorage` for unauthenticated browsers, and signed-out state does not purge sensitive user state (`cart`, `wishlist`, `orders`) properly on shared devices.
- **TH-I4 (Missing Browser Security Headers — P1):** Without CSP, HSTS, `X-Frame-Options` / `frame-ancestors`, and `X-Content-Type-Options`, the app is exposed to clickjacking, MIME sniffing, and lacks script injection containment.

### D — Denial of Service & Resource Exhaustion
- **TH-D1 (Unthrottled Order / Chat Creation):** Verified users can spam Firestore `orders` or `chatThreads`/`messages` writes without server-side rate limiting.
- **TH-D2 (Oversized Requests / Payload Flooding):** No Express API payload limits or rate limiters exist because no backend API gateway sits in front of privileged/e-commerce operations.

### E — Elevation of Privilege
- **TH-E1 (Direct Client Order Approval):** Customer creates order directly as `orderStatus: 'paid'`, `paymentStatus: 'terverifikasi'`, effectively obtaining paid goods without payment.
- **TH-E2 (`admins/{adminId}` Dead Registry / Rule Drift):** `firestore.rules` includes `/admins/{adminId}` while `isAdmin()` hardcodes email. Also `firestore.rules` allows `updateUserProfile` to pass `createdAt: serverTimestamp()` with `{ merge: true }` on existing users (which violates `incoming().createdAt == existing().createdAt` rule on update!).

---

## 3. Trust Boundaries & Required Architectural Remediation

To satisfy ASVS Level 2/3 and E-Commerce Business Logic Security requirements:
1. **Move authoritative order creation, pricing, voucher validation, shipping rate calculation, inventory reservation/decrement, and payment verification to a trusted server backend** (`server/` Express API using Firebase Admin SDK or verifiable server-signed transactions + strict Firestore rules blocking direct client `paid` orders and price tampering).
2. **Harden PII encryption:** Never derive encryption keys solely from public `userId` + static salt. Use a server-held KMS/envelope master key (`PII_ENCRYPTION_MASTER_KEY`) for server-side at-rest encryption, or per-record random salts + secret key wrapping where client-only mode is required, and never store plaintext `recipientRaw` or `decryptedPreview` in persisted Firestore documents.
3. **Lock down Firestore Rules:** Disallow client creation of `paid` / `terverifikasi` orders, validate every element of `items` and `whatsappLogs` (or restrict `whatsappLogs` mutations strictly to server/admin), enforce valid order state transitions, enforce `https://` or `/src/assets/` allowlist on `imageUrl`, and enforce MFA/strict ownership checks.
4. **Enforce Browser & API Security Controls:** Strict CSP, HSTS, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, CORS allowlist, CSRF/Origin protection, Zod/schema validation, rate limiting, and structured security logging without leaking secrets or PII.
