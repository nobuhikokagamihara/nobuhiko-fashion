# Security Audit Report — Koharu Atelier (`nobuhiko-fashion`)

**Audit Date:** 2026-12-10  
**Standards Applied:** OWASP ASVS 5.0.0 (Level 2 baseline; Level 3 for admin & payment flows), OWASP Top 10:2025, OWASP API Security Top 10, PCI DSS 4.0.1 (where applicable), Indonesian UU No. 27 Tahun 2022 (UU PDP).  
**Baseline Test & Build Verification (Pre-Remediation):**
- `npm run lint` (`tsc --noEmit`): Passed (0 errors).
- `npx eslint firestore.rules`: Passed (0 errors).
- `node --import tsx --test firestore.rules.test.ts src/utils/*.test.ts`: 34/34 passed.
- `npm run build` (`vite build`): Passed (`dist/` built).
- `npm audit`: **FAIL — 4 high severity vulnerabilities** (`@grpc/grpc-js <=1.13.5` via `@firebase/firestore` / `firebase@13.4.0`: `GHSA-m9gg-hp2v-232j`, `GHSA-f596-whhp-79r4`).

---

## Summary of Findings

| Severity | Count | Finding IDs |
|---|---:|---|
| **P0 — Critical** | 3 | FIND-01, FIND-02, FIND-03 |
| **P1 — High** | 5 | FIND-04, FIND-05, FIND-06, FIND-07, FIND-08 |
| **P2 — Medium** | 5 | FIND-09, FIND-10, FIND-11, FIND-12, FIND-13 |
| **P3 — Low** | 2 | FIND-14, FIND-15 |
| **Informational** | 1 | FIND-16 |
| **Total** | **16** | |

---

## Detailed Findings

### [FIND-01] P0 — Critical: Client-Controlled Order Pricing, Totals & Self-Approved Payment Status
- **Category:** E-Commerce Business Logic / Broken Function & Object Integrity (ASVS V2/V4, API1/API6)
- **Location:** `src/context/StoreContext.tsx` (`placeOrder`, lines 691–810), `firestore.rules` (`isValidOrder` & `/orders/{orderId}` create, lines 100–137, 236–242)
- **Root Cause:** Order subtotal, discount, shipping cost, item unit prices, `paymentStatus: 'terverifikasi'`, and `orderStatus: 'paid'` are computed on the client and written directly to Firestore. Firestore rules allow clients to create orders with `orderStatus == 'paid'` and `paymentStatus == 'terverifikasi'` and accept any `subtotal >= 1000` and `totalAmount >= 1000`.
- **Impact:** Any authenticated customer can purchase high-value garments for Rp 1.000 and mark the order as `paid` without sending money.

### [FIND-02] P0 — Critical: Weak Predictable PII Encryption Key Derived from Public `userId` and Static Salt
- **Category:** Cryptographic Failures (OWASP A02/A04, ASVS V6)
- **Location:** `src/utils/encryption.ts` (lines 13–98), `src/context/StoreContext.tsx` (lines 459–466, 565, 701, 1015)
- **Root Cause:** `deriveAesKey` uses PBKDF2 with a hardcoded static salt (`KoharuAtelier202`) and passphrase `koharu-vault:${userKeySeed}` where `userKeySeed` is the public Firebase `uid`.
- **Impact:** Anyone with access to Firestore documents, backups, or logs containing `userId` and `encryptedPayload`/`encryptedContact` can deterministically recompute the AES-256-GCM key and decrypt every customer's WhatsApp number, home address, and postal code.

### [FIND-03] P0 — Critical: Missing Server-Side Payment Gateway, Webhook Signature Verification & Replay Protection
- **Category:** E-Commerce Payment Security / PCI DSS 4.0.1 / API Security
- **Location:** `src/context/StoreContext.tsx` (lines 743–784), `src/components/CheckoutModal.tsx` (lines 174–190), `package.json` (`express` unused)
- **Root Cause:** Checkout immediately marks orders paid client-side without creating a server-side payment intent, verifying payment provider webhook signatures (HMAC), checking timestamp freshness, enforcing idempotency, or maintaining a payment ledger.
- **Impact:** Complete payment bypass; inability to safely integrate QRIS/VA/card gateways or prevent replay/out-of-order webhook manipulation.

### [FIND-04] P1 — High: Client-Only Inventory Decrement & Cart Quantity/Price Tampering
- **Category:** E-Commerce Inventory & Cart Integrity
- **Location:** `src/context/StoreContext.tsx` (`addToCart` L645–671, `updateCartQuantity` L673–683, `placeOrder` L791–798)
- **Root Cause:** Stock is only decremented in local React state (`setProducts`) and never persisted atomically in Firestore or a server transaction. `cart` loaded from `localStorage` (`koharu_cart_v2`) trusts stored `price` and `weightGrams`, and `addToCart` allows arbitrary/negative/excessive quantities or invalid sizes.
- **Impact:** Overselling under concurrency, negative stock, and local cart price/weight tampering.

### [FIND-05] P1 — High: Firestore Rules Gaps (`items[]`, `whatsappLogs[]`, `imageUrl`, State Transitions)
- **Category:** Authorization & Schema Validation (ASVS V4/V5)
- **Location:** `firestore.rules` (lines 66, 131–134, 243–268)
- **Root Cause:**
  1. `data.items[0] is map` and `data.whatsappLogs[0] is map` only validate element `0`.
  2. Customer `update` allowlists `'whatsappLogs'` in `affectedKeys().hasOnly(...)`, letting customers overwrite notification audit logs.
  3. Admin `update` does not enforce valid order state transitions.
  4. `imageUrl` lacks URI scheme allowlist validation (`https://` or relative `/src/assets/`).
- **Impact:** Malformed order payloads, audit log tampering by customers, and potential malicious URI storage.

### [FIND-06] P1 — High: Missing HTTP Security Headers, CSP, Clickjacking Defense & CORS/CSRF Controls
- **Category:** Security Misconfiguration / Browser Security (ASVS V14)
- **Location:** `index.html`, `vite.config.ts`, missing server layer
- **Root Cause:** Neither Vite nor an Express server sets `Content-Security-Policy`, `Strict-Transport-Security`, `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`, `Cross-Origin-Opener-Policy`, CORS origin allowlist, or CSRF protection.
- **Impact:** Exposure to clickjacking, MIME-type confusion, unrestricted framing, and lack of XSS blast-radius containment.

### [FIND-07] P1 — High: Admin Access Relies on Single Email Check Without MFA Verification or Step-Up Controls
- **Category:** Authentication & Privileged Access Control (ASVS V2/V4)
- **Location:** `src/utils/accessControl.ts`, `firestore.rules` (lines 31–34), `src/components/AdminPortalView.tsx`
- **Root Cause:** Admin access checks `email === 'nobuhikokagamihara@gmail.com'` and `emailVerified === true` without MFA verification (`sign_in_second_factor`), step-up verification, or server-side privileged action logging/rate limiting.
- **Impact:** Single-factor compromise of the Gmail account grants unrestricted access to product pricing, all customer orders, and customer PII.

### [FIND-08] P1 — High: Client-Side Voucher Rules Lack Expiration, Single-Use, and Quota Enforcement
- **Category:** E-Commerce Promotion Security
- **Location:** `src/utils/vouchers.ts`, `src/utils/cartAndOrder.ts`
- **Root Cause:** `KOHARU15` ("Hadiah Pelanggan Baru") and `HANAMI20` ("Kuota Terbatas") have no server-side per-user or global redemption tracking, and `validUntilLabel` (`31 Des 2026`) is never enforced programmatically.
- **Impact:** Unlimited reuse of new-customer/limited vouchers and expired promotion redemption.

### [FIND-09] P2 — Medium: Sensitive PII (`recipientRaw`, `decryptedPreview`) in Seed Data & `localStorage`
- **Category:** Privacy & Data Protection (UU No. 27 Tahun 2022)
- **Location:** `src/data/seedCatalog.ts` (lines 251–360), `src/context/StoreContext.tsx` (lines 368–378, 639–643)
- **Root Cause:** `SEED_ORDERS` embeds unmasked `recipientRaw` phone numbers and `decryptedPreview` addresses; `StoreContext` writes `orders` and `chatThreads` to `localStorage` when unauthenticated and does not clear cart/wishlist/vouchers on `signOutUser`.
- **Impact:** Residual PII exposure on shared browsers and unintentional storage of unmasked phone numbers in `whatsappLogs`.

### [FIND-10] P2 — Medium: Verbose Auth Metadata Logging & Startup Failing Firestore Probe
- **Category:** Error Handling & Information Exposure (ASVS V7)
- **Location:** `src/lib/firebase.ts` (lines 39–75)
- **Root Cause:** `handleFirestoreError` logs and throws `authInfo` (UID, email, providerData) in JSON; `testConnection()` probes `/test/connection` on every page load, triggering guaranteed `PERMISSION_DENIED` noise.
- **Impact:** Internal metadata leakage in browser console/error states.

### [FIND-11] P2 — Medium: Firestore `updateUserProfile` Fails Rules Check on Existing Profiles
- **Category:** Backend Data Access Bug / Integrity
- **Location:** `src/context/StoreContext.tsx` (lines 1022–1033) vs `firestore.rules` (lines 197–210)
- **Root Cause:** `updateUserProfile` calls `setDoc(..., { createdAt: serverTimestamp(), updatedAt: serverTimestamp() }, { merge: true })`, which violates `incoming().createdAt == existing().createdAt` and `affectedKeys().hasOnly(['displayName', 'photoUrl', 'updatedAt'])`.
- **Impact:** Profile updates for returning verified users silently fail or throw Firestore permission errors.

### [FIND-12] P2 — Medium: Vulnerable Transitive Dependency (`@grpc/grpc-js <=1.13.5`) & Missing DevSecOps Pipeline
- **Category:** Supply Chain & Vulnerable Components (OWASP A06)
- **Location:** `package.json`, `bun.lock`
- **Root Cause:** `npm audit` reports 4 high-severity vulnerabilities via `@grpc/grpc-js <=1.13.5`; `esbuild` devDependency version conflicts with `vite@8.4.2`; no automated SAST/SCA/secret-scanning CI pipeline exists.
- **Impact:** Known CVE exposure in `@grpc/grpc-js` and lack of automated release gates.

### [FIND-13] P2 — Medium: Inconsistent Input Validation on Postal Code, Phone, Image URLs & API Boundaries
- **Category:** Input Validation (ASVS V5)
- **Location:** `CheckoutModal.tsx`, `ProfileView.tsx`, `AdminDashboardView.tsx`
- **Root Cause:** Missing strict server-side schema validation (e.g., `zod`) and client constraints for Indonesian 5-digit postal codes, phone ranges, control characters, and product numeric bounds.

### [FIND-14] P3 — Low: Missing Customer Privacy Rights UI/Endpoints (UU No. 27 Tahun 2022)
- **Category:** Privacy Compliance (UU PDP)
- **Location:** `ProfileView.tsx`
- **Root Cause:** Customers cannot export their stored personal data or delete their encrypted PII record from the UI despite `firestore.rules` permitting `/users/{uid}/private/pii` deletion.

### [FIND-15] P3 — Low: Broad Asset Copy in `vite.config.ts` & External Font Policy
- **Category:** Build & Browser Hardening
- **Location:** `vite.config.ts` (lines 15–29), `index.html`
- **Root Cause:** `fs.cpSync(srcAssets, distAssets)` copies all of `src/assets` instead of only `src/assets/images`; external Google Fonts lack explicit CSP allowlisting.

### [FIND-16] Informational: Unused `/admins/{adminId}` Rule & Missing Security Event Audit Logging
- **Category:** Security Operations & Observability
- **Location:** `firestore.rules` (lines 163–166)
- **Root Cause:** `/admins/{adminId}` exists in rules without being referenced by `isAdmin()`; no structured security audit log captures failed admin logins, payment state changes, refunds, or rate-limit triggers.
