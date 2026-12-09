# Security Architecture — Koharu Atelier (`nobuhiko-fashion`)

**Assessment Date:** 2026-12-10  
**Scope:** Full-stack audit of the `nobuhiko-fashion` e-commerce repository (Koharu Atelier — Busana Lokal Minimalis Jepang).  
**Baseline Standards:** OWASP ASVS 5.0.0 (Level 2 baseline, Level 3 for admin & payment flows), OWASP Top 10:2025, OWASP API Security Top 10, PCI DSS 4.0.1 (where applicable), Indonesian UU No. 27 Tahun 2022 (UU PDP).

---

## 1. Current Baseline Architecture (Pre-Remediation)

### 1.1 Technology Stack Discovered
- **Frontend SPA:** React `^19.0.1`, React DOM `^19.0.1`, Motion `^12.23.24`, Lucide React `^0.546.0`, Tailwind CSS `^4.3.3` (`@tailwindcss/vite`), Vite `^8.3.0`, TypeScript `^7.0.2`.
- **Client State & Persistence:** `src/context/StoreContext.tsx` using React Context + `localStorage` (`koharu_cart_v2`, `koharu_products_v3`, `koharu_orders_v2`, `koharu_chats_v2`, `koharu_vouchers_v1`, `koharu_wishlist_v1`, `koharu_favorites_v1`).
- **Backend-as-a-Service (BaaS):** Firebase (`^13.4.0`) via `src/lib/firebase.ts` and `firebase-applet-config.json`:
  - Firebase Authentication (`GoogleAuthProvider`, `signInWithPopup`, `signOut`, `onAuthStateChanged`).
  - Cloud Firestore (`firestoreDatabaseId: "ai-studio-b09d352f-013f-48d6-a614-bcb185e4c31d"`).
  - Security rules in `firestore.rules` with schema reference in `firebase-blueprint.json` and spec in `security_spec.md`.
- **Server Dependencies Declared (Unused at Baseline):** `express` (`^4.21.2`), `@google/genai` (`^2.4.0`), `dotenv` (`^17.2.3`) are declared in `package.json`, and `metadata.json` lists `MAJOR_CAPABILITY_SERVER_SIDE_GEMINI_API`, but **no backend server entry point (`server.ts` / `server.js`) exists in the repository at baseline**.
- **Client-Side Cryptography:** Web Crypto API (`PBKDF2` + `AES-256-GCM`) in `src/utils/encryption.ts`.
- **Linting & Testing:** ESLint `^10.16.0` with `@firebase/eslint-plugin-security-rules`, Node test runner (`node:test`) with `tsx`.

### 1.2 Application Entry Points & Routing
- `index.html` → `src/main.tsx` → `src/App.tsx`.
- **Client-side view switching** (`ActiveView` state in `StoreContext.tsx`):
  - `'store'` (`StorefrontView.tsx`): Editorial hero, promotional voucher banner, seasonal collection showcase.
  - `'catalog'` (`CatalogView.tsx`): Full-bleed runway lookbook, category/season/search filtering, wishlist/favorites.
  - `'product'` (`ProductDetailView.tsx`): Product details, variant selection, add to cart, share links.
  - `'shipping'` (`ShippingCalculatorView.tsx`): Multi-courier shipping rate calculator (JNE, J&T, SiCepat, AnterAja, Pos, Paxel).
  - `'orders'` (`OrderHistoryView.tsx`): Order tracking timeline, courier tracking number copy, WhatsApp log display, customer delivery confirmation (`shipped` → `delivered`).
  - `'profile'` (`ProfileView.tsx`): Google OAuth login/sign-up showcase, legal modals, editable customer profile & encrypted PII address form.
  - **Hidden Admin Route** (`isHiddenAdminLocation` in `src/utils/accessControl.ts`): Triggered via path `/atelier-admin`, hash `#atelier-admin`, or footer triple-click → `AdminPortalView.tsx` → `AdminDashboardView.tsx` (order management, product CRUD, live chat seller inbox).

### 1.3 Data Stores & Firestore Schema (`firebase-blueprint.json` & `firestore.rules`)
| Collection / Path | Purpose | Baseline Access Rules |
|---|---|---|
| `/products/{productId}` | Public product catalog | Read: public (`price >= 0`); Write: `isAdmin()` |
| `/users/{userId}` | Member display profile (`displayName`, `photoUrl`, `memberTier`) | Get: owner or admin; List: admin; Create/Update: owner or admin |
| `/users/{userId}/private/pii` | Encrypted PII (`encryptedPayload`, `encryptionIv`, `encryptionAlgo`, `cityId`) | Get/Create/Update/Delete: owner; Get: admin |
| `/orders/{orderId}` | Orders, items, pricing, status, tracking, WhatsApp logs | Get/List: owner (`userId == uid`) or admin; Create: verified user (`pending_payment` or `paid`); Update: admin or restricted customer transitions |
| `/chatThreads/{threadId}` | Buyer-seller chat metadata | Get/List/Create/Update: thread owner or admin |
| `/chatThreads/{threadId}/messages/{messageId}` | Chat messages | Get/List/Create: parent thread owner or admin (Master Gate) |
| `/admins/{adminId}` | Admin registry (declared in rules, unused by `isAdmin()`) | Get: owner or admin; List/Write: denied |

### 1.4 Security Boundaries & Trust Zones
1. **Browser / Untrusted Client Zone:** Runs the React SPA, Firebase Web SDK, cart/voucher state, shipping calculation, and Web Crypto PII encryption. Anything executing here can be inspected, modified, or replayed by an attacker using DevTools or direct HTTP requests to Firestore REST APIs.
2. **Firebase Auth & Cloud Firestore Zone:** Enforces identity tokens (`request.auth.uid`, `request.auth.token.email`, `email_verified`) and `firestore.rules`. Currently acts as the **only** server-side enforcement layer because no custom API server is running.
3. **External / Third-Party Services:**
   - Google Fonts (`fonts.googleapis.com`, `fonts.gstatic.com`) loaded in `index.html`.
   - Firebase Auth & Firestore endpoints (`brave-harbor-pwpgt.firebaseapp.com`, `googleapis.com`).
   - Outbound `https://wa.me/...` links for WhatsApp message handoff (`buildSafeWhatsAppUrl`).
   - Payment gateways (QRIS, VA BCA, VA Mandiri, Credit Card) and WhatsApp Cloud Auto are currently **simulated on the client** with no server-side payment gateway integration or webhook handler.

---

## 2. Attack-Surface Inventory

| Surface ID | Component / Endpoint | Exposure | Sensitivity | Key Security Concerns |
|---|---|---|---|---|
| **AS-01** | Firebase Auth & Admin Gate (`accessControl.ts`, `firestore.rules`) | Public | Critical | Single hardcoded Gmail (`nobuhikokagamihara@gmail.com`) without custom claims, MFA verification check (`firebase.sign_in_second_factor`), or server-side audit logging. |
| **AS-02** | Firestore `/orders/{orderId}` Write Surface | Verified Users | Critical | Clients directly write `orders` documents with client-supplied `subtotal`, `shippingCost`, `totalAmount`, `items[].unitPrice`, `paymentStatus: 'terverifikasi'`, and `orderStatus: 'paid'`! Zero server-side price, voucher, stock, or payment verification. |
| **AS-03** | Client-Side AES-256-GCM PII Encryption (`encryption.ts`) | Public / Browser | Critical | Deterministic key derivation from hardcoded static salt + `koharu-vault:${userId}` (`uid`). Anyone who knows a `uid` (or any admin/attacker reading Firestore `userId`) can derive the exact same AES key and decrypt `encryptedPayload` and `encryptedContact`! |
| **AS-04** | Firestore `/orders/{orderId}` Update & State Machine | Verified Users | High | `isValidOrder` does not validate `items` element structure/prices/quantities or `whatsappLogs` contents. Customer update rules allow mutating `whatsappLogs` (arbitrary objects up to 15) and cancelling orders without refund/stock-restoration logic; admin update fails to restrict valid state transitions. |
| **AS-05** | Cart, Vouchers & Stock Integrity (`StoreContext.tsx`, `cartAndOrder.ts`, `vouchers.ts`) | Public / Browser | High | Cart items in `localStorage` and checkout payloads trust client prices, quantities (negative/zero/fractional/excessive not blocked in `addToCart`/`updateCartQuantity`), and stock decrement only happens in client React state (`setProducts`) — never persisted atomically to Firestore! |
| **AS-06** | `localStorage` Persistence & Demo Seed Data Leakage | Public / Browser | High | `SEED_ORDERS` with PII (`recipientRaw`, phone, address) and `orders`/`chatThreads` cached in `localStorage` when signed out; `handleFirestoreError` logs full `authInfo` (email, uid) to `console.error` and throws JSON into React ErrorBoundary/UI. |
| **AS-07** | HTTP Security Headers, CSP & Deployment Config | Public / Browser | High | No Express/reverse-proxy server headers (`CSP`, `HSTS`, `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`) configured in Vite or a production server. `vite.config.ts` copies all `src/assets` to `dist/src/assets`. |
| **AS-08** | Firebase Config & Client Secrets (`firebase-applet-config.json`, `.env.example`) | Public / Repo | Medium | `firebase-applet-config.json` committed to Git (Firebase Web API keys are public client identifiers, but `apiKey` restrictions and App Check are not configured). `GEMINI_API_KEY` / server secrets must remain strictly server-side. |
| **AS-09** | Live Chat (`chatThreads`, `messages`) | Verified Users | Medium | `chatThreads` update allows buyer to set `unreadByUser` and overwrite `lastMessage` with arbitrary content; no server-side rate limiting on thread/message creation (resource exhaustion). |
| **AS-10** | Product Image URLs & External Links | Admin / Buyer | Medium | `firestore.rules` validates `imageUrl` length only (`5..300`), allowing arbitrary `http://` or `javascript:`/`data:` URLs if admin account is compromised or XSS occurs; `whatsappLogs` `recipientRaw` stored in order logs. |

---

## 3. Hardened Architecture (Post-Remediation)

1. **Authoritative Express API Layer (`server/`):**
   - `server/app.ts` & `server/index.ts` provide a hardened backend enforcing security headers (`CSP`, `HSTS`, `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy`, `COOP`, `CORP`), strict CORS allowlist, double-submit CSRF tokens, sliding-window rate limiters, RS256-only Firebase ID token verification, HttpOnly signed session cookies, optional RFC 6238 TOTP MFA step-up for admin actions, and tamper-evident hash-chained audit logging.
   - `server/services/storeEngine.ts` enforces server-side catalog pricing, voucher expiration/per-user/first-order/global-quota rules, shipping rate calculation, serialized atomic inventory locking, HMAC-SHA256 webhook verification with `<=300s` timestamp freshness and replay deduplication, admin-gated refunds, and UU PDP data export/erasure.
2. **Server-Side PII Vault (`server/crypto/piiVault.ts`) & Upgraded Browser Vault (`src/utils/encryption.ts`):**
   - Server encrypts customer PII using `PII_ENCRYPTION_MASTER_KEY` + HKDF-SHA256 + per-record random 16-byte salt + AES-256-GCM + AAD (`userId:context`).
   - Browser `encryption.ts` upgraded to v2 envelopes with random 16-byte salt + AAD binding; `recipientRaw` and `decryptedPreview` are never persisted in `localStorage` or `whatsappLogs`.
3. **Hardened `firestore.rules`:**
   - Client order creation locked to `pending_payment` / `menunggu` with empty `trackingNumber`; `whatsappLogs` removed from customer update allowlist; admin order transitions constrained to `isValidAdminOrderTransition`; product `imageUrl` restricted to `https://`, `/src/assets/images/`, or `/assets/`; `/auditLogs` and `/paymentLedger` write-locked against clients.
