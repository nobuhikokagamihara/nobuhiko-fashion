# Security Verification Report — Koharu Atelier (`nobuhiko-fashion`)

**Verification Date:** 2026-12-10  
**Scope:** Post-remediation verification of codebase, Express API server, Firestore rules, cryptography, e-commerce integrity, dependencies, and production build.

---

## 1. Automated Verification Results (Observed After Final Code Edits)

| Check | Command | Result | Evidence |
|---|---|---|---|
| TypeScript Static Check (SAST) | `npm run lint` (`tsc --noEmit`) | **PASS** | Exited with code 0; 0 errors across `src/` and `server/`. |
| Firebase Rules ESLint | `npx eslint firestore.rules` | **PASS** | Exited with code 0; 0 warnings/errors. |
| Full Unit & Security Suite | `npm test` (`node --import tsx --test firestore.rules.test.ts src/utils/*.test.ts server/**/*.test.ts`) | **PASS** | 43/43 tests passed, 0 failed, 0 skipped (1127.16 ms). |
| Dependency Audit (SCA) | `npm audit --audit-level=high` | **PASS** | `found 0 vulnerabilities` (down from 4 high-severity vulnerabilities). |
| Frontend Production Build | `npm run build` (`vite build`) | **PASS** | Built `dist/index.html`, CSS, JS chunks in 930 ms. |
| Backend Production Build | `npm run build:server` | **PASS** | Bundled `dist-server/index.js` (92.0 kb) in 15 ms. |
| Production Fail-Closed Boot | `NODE_ENV=production` without secrets | **PASS** | Server exited non-zero and refused to boot without secrets (`PASS: production fail-closed when secrets missing`). |

---

## 2. Finding-by-Finding Before & After Verification

| Finding ID | Sev | Before State | After State | Status | Verification Evidence |
|---|---|---|---|---|---|
| **FIND-01** | P0 | Client created `paid`/`terverifikasi` orders with client-computed totals | `POST /api/orders` recalculates prices, weights, discounts, and shipping from authoritative catalog; `firestore.rules` locks client create to `pending_payment`/`menunggu` | **PASS** | `server/security.test.ts` (price tampering test), `firestore.rules.test.ts` |
| **FIND-02** | P0 | Client encrypted PII with deterministic `uid` + static salt | Server `piiVault.ts` uses `PII_ENCRYPTION_MASTER_KEY` + HKDF + 16-byte random salt + AAD; client `encryption.ts` upgraded to v2 random salt + AAD | **PASS** | `server/security.test.ts` (PII vault AAD/salt test), `src/utils/encryption.test.ts` |
| **FIND-03** | P0 | No payment webhook or replay check; instant client payment approval | HMAC-SHA256 webhook verification (`<=300s` timestamp freshness, `eventId` replay protection, amount/currency validation, idempotency) | **PASS** | `server/security.test.ts` (webhook HMAC, stale ts, mismatch, replay tests) |
| **FIND-04** | P1 | Client-only stock decrement; untrusted `localStorage` cart | Serialized `withLock` transaction checks & decrements stock atomically; `sanitizeCartItems` rebinds `localStorage` cart to catalog | **PASS** | `server/security.test.ts` (concurrent oversell `201` + `409`), `src/utils/cartAndOrder.test.ts` |
| **FIND-05** | P1 | `whatsappLogs` mutable by buyer; weak `items`/`imageUrl` checks | `whatsappLogs` removed from customer update allowlist; `isValidOrderItem` & `isSafeImageUrl` enforced in rules & server | **PASS** (Rules syntax/AST); **PARTIAL** (Live Firestore Emulator not executed) | `firestore.rules.test.ts`, `npx eslint firestore.rules` |
| **FIND-06** | P1 | No CSP, HSTS, X-Frame-Options, CORS allowlist, or CSRF checks | Express middleware enforces CSP, HSTS, `X-Frame-Options: DENY`, `nosniff`, COOP, CORP, strict CORS, and CSRF double-submit token | **PASS** | `server/security.test.ts` (headers, CORS `403`, CSRF `403` tests) |
| **FIND-07** | P1 | Single email check without MFA step-up | RS256-only JWT verification + HttpOnly cookie session + optional TOTP step-up MFA (`X-Admin-Totp`) on admin actions | **PASS** (Server); **PARTIAL** (Firebase Console 2FA enforcement requires cloud project config) | `server/security.test.ts` (`alg:none`, `HS256`, TOTP step-up `403` -> `200`) |
| **FIND-08** | P1 | No voucher expiration, first-order, or quota enforcement | Server validates `expiresAt`, `firstOrderOnly`, `maxPerUser`, `maxGlobalRedemptions`, and `minSubtotal`; client enforces `expiresAt` | **PASS** | `server/security.test.ts` (`KOHARU15` reuse `400`), `src/utils/cartAndOrder.test.ts` |
| **FIND-09** | P2 | `recipientRaw` & `decryptedPreview` stored in `SEED_ORDERS`/`localStorage` | Removed `recipientRaw` & `decryptedPreview` from seed data and `whatsappLogs`; `signOutUser` clears sensitive storage keys | **PASS** | `src/utils/cartAndOrder.test.ts`, code inspection |
| **FIND-10** | P2 | `handleFirestoreError` logged UID/email/providerData; startup probe | Error sanitizer redacts PII/auth metadata; startup `/test/connection` probe removed | **PASS** | `src/lib/firebase.ts`, `npm run lint` |
| **FIND-11** | P2 | `updateUserProfile` overwrote `createdAt` on existing docs | Uses `updateDoc` with allowed keys when user document exists | **PASS** (Static & typecheck); **NOT VERIFIED** against live Firestore | `npm run lint`, `StoreContext.tsx` |
| **FIND-12** | P2 | 4 high vulnerabilities in `@grpc/grpc-js`; no CI gate | `@grpc/grpc-js` overridden to `^1.14.7`, `esbuild` aligned to `^0.28.2`, CI workflow `.github/workflows/security.yml` added | **PASS** | `npm audit --audit-level=high` (`0 vulnerabilities`) |
| **FIND-13** | P2 | Inconsistent postal/phone/URL validation | Server `validation.ts` + client form/cart validation across postal code (`^\d{5}$`), phone, and image URLs | **PASS** | `server/security.test.ts`, `npm run lint` |
| **FIND-14** | P3 | No UU PDP export or PII deletion UI/API | Added `/api/privacy/export`, `/api/privacy/erase`, and UI buttons in `ProfileView.tsx` | **PASS** (API tested); **PARTIAL** (Browser E2E click not run) | `server/security.test.ts`, `npm run build` |
| **FIND-15** | P3 | Broad `src/assets` copy in `vite.config.ts` | Narrowed copy strictly to `src/assets/images` | **PASS** | `npm run build` |
| **FIND-16** | Info | No tamper-evident security audit log | Added hash-chained `SecurityAuditLogger` + `/api/admin/audit-logs` & `/api/admin/payment-ledger` | **PASS** | `server/security.test.ts` (`chainValid: true`) |

---

## 3. Explicit Limitations & Unverified Infrastructure Items
- **Firebase Emulator / Live Cloud Firestore Rules Execution:** `firebase-tools` / Firestore Emulator was not executed in this local Windows session; `firestore.rules` verification rests on ESLint security rules analysis + static rule structure assertions (`firestore.rules.test.ts`).
- **In-Memory Server Store Persistence:** `server/services/storeEngine.ts` stores server state in memory unless wired to Firestore Admin SDK / PostgreSQL in deployment (requires service-account credentials not present in the repo).
- **Real Payment Service Provider (PSP) & WhatsApp Cloud API:** Sandbox payment confirmation is gated behind `SANDBOX_PAYMENT_ENABLED` (disabled in production unless explicitly enabled). Live QRIS/VA/Credit Card gateway credentials (e.g., Midtrans/Xendit) and WhatsApp Cloud API tokens are external services not provisioned in this repository.
- **DNS / TLS / WAF / Cloud Hosting:** No Dockerfile, Terraform, or cloud reverse-proxy configuration exists in the repository; TLS termination, HSTS preloading, SPF/DKIM/DMARC, and database backups must be configured at deployment time (see `PRODUCTION_SECURITY_CHECKLIST.md`).
