# Session Architecture — Koharu Atelier

**Authentication Architecture:** Hybrid Firebase OAuth (RS256 ID Tokens) + Server-Managed Signed `HttpOnly` Session Store (`server/services/sessionManager.ts`).

---

## 1. Session Lifecycle

1. **Anonymous State:** Guests browse public catalog (`GET /api/products`) and shipping calculator (`GET /api/shipping/rates`) without creating server session records or cookies.
2. **Authentication (`POST /api/auth/session`):**
   - Client verifies via Google OAuth (Firebase Auth) and submits RS256 Firebase ID token.
   - Server verifies RS256 signature against Google JWKS, checks `email_verified === true`, generates a 192-bit cryptographically random `sid` (`crypto.randomBytes(24).toString('base64url')`), stores a lightweight server session record (`uid`, `role`, `mfaVerified`, `createdAt`, `lastActivityAt`, `idleExpiresAt`, `absoluteExpiresAt`, `deviceLabel`, `userAgentHash`), and issues an HMAC-SHA256 signed `HttpOnly` cookie (`__Host-koharu_session` in prod / `koharu_session` in HTTP dev) + CSRF token.
3. **Session Rotation (`POST /api/auth/rotate` & Login/Privilege Elevation):**
   - Logging in while holding an old session cookie revokes the previous `sid` and mints a fresh `sid` (session fixation defense).
   - Elevating admin MFA via `X-Admin-Totp` can rotate/promote session `mfaVerified: true`.
4. **Sliding Idle & Absolute Expiration:**
   - Verified on every request in `sessionManager.validateSession(sid)`:
     - Rejects if `now > absoluteExpiresAt` OR `now > idleExpiresAt`.
     - Extends `idleExpiresAt` with **60-second write throttling** (`lastActivityAt` updated at most once per minute per session to avoid unnecessary write overhead).
5. **Logout & Revocation:**
   - `POST /api/auth/logout`: Immediately removes/marks `sid` revoked server-side AND clears session cookie.
   - `DELETE /api/auth/sessions/:sessionId`: Revokes a specific device session owned by `actor.uid`.
   - `POST /api/auth/logout-all`: Revokes **all** server sessions for `actor.uid`.

---

## 2. Multi-Device & Network Resilience
- Up to `10` concurrent sessions per user (`maxSessionsPerUser: 10`), evicting the oldest session on overflow.
- Sessions are **not** rigidly bound to client IP addresses (preventing mobile network IP switches from breaking legitimate shoppers); `userAgentHash` is recorded as a lightweight risk/device label.
- Session records store **only** minimal identity metadata (`~220 bytes/session`) — never shopping carts, product catalogs, or user PII addresses.

---

## 3. Horizontal Scaling Consideration
- Current `SessionManager` uses a clean `SessionStore` interface in memory (sufficient for single-node deployments). For multi-instance horizontal scaling, swap the backing store with Redis/Firestore Admin SDK using the same `SessionRecord` contract.
