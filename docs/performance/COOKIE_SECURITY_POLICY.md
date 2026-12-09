# Cookie Security & Minimization Policy — Koharu Atelier

## 1. Mandatory Cookie Attributes
1. **Authentication Session Cookie:**
   - Production (HTTPS): Named `__Host-koharu_session` (enforces `Secure`, `Path=/`, and **no `Domain` attribute** per RFC 6265bis host-only cookie prefix rules).
   - Development (HTTP `localhost`): Named `koharu_session` (`HttpOnly`, `SameSite=Lax`, `Path=/`).
   - Always `HttpOnly: true` (inaccessible to `document.cookie` / XSS).
   - Always `SameSite=Lax` (protects against cross-site POST/subresource cookie transmission while permitting top-level OAuth navigation).
   - Never contains plaintext email, phone number, address, cart contents, or access tokens — only an opaque `sid` + HMAC signature.
2. **CSRF Token Cookie (`koharu_csrf`):**
   - Random 192-bit (`24` bytes) hex token issued by `GET /api/csrf` and `POST /api/auth/session`.
   - `SameSite=Lax`, `Secure` in production, `Path=/`, `Max-Age=14400`.
   - Cleared alongside session cookie on `POST /api/auth/logout` and `POST /api/auth/logout-all`.

## 2. Cookie Minimization & Consent Compliance
- **Zero Non-Essential Cookies:** No analytics, advertising, or third-party tracking cookies are set.
- **No Cookie Bloat:** Total cookie header overhead for authenticated requests is `< 300 bytes` across 2 cookies (`koharu_session` + `koharu_csrf`).
- **URL Hygiene:** Session IDs and tokens are never transmitted via query parameters or URL fragments.
- **Logout Cleanup:** `POST /api/auth/logout` clears both `__Host-koharu_session` / `koharu_session` and `koharu_csrf` while revoking the server-side session immediately.
