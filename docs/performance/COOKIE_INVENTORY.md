# Cookie Inventory — Koharu Atelier (`nobuhiko-fashion`)

**Audit Scope:** All cookies emitted by Express API, Vite frontend, Firebase Auth SDK, and third-party scripts (`Google Fonts`).

| Cookie Name | Origin / Party | Category | Purpose | Max-Age / Expiry | Domain Scope | Path | Security Attributes | Data Stored | Necessary? |
|---|---|---|---|---|---|---|---|---|---|
| `__Host-koharu_session` (prod) / `koharu_session` (dev) | First-party (Express API) | Strictly Necessary | Carries HMAC-SHA256 signed session ID (`sid`) referencing server session record | Customer: 8h; Admin: 4h (cleared on logout) | Host-only (no `Domain` attribute) | `/` | `HttpOnly`, `SameSite=Lax`, `Secure` (prod) | `sid`, `uid`, `role`, `exp`, signature (no PII/secrets) | **Yes** |
| `koharu_csrf` | First-party (Express API) | Strictly Necessary (Security) | Double-submit CSRF token echoed in `X-CSRF-Token` for state-changing API requests | 4 hours (`14,400s`) | Host-only | `/` | `HttpOnly: false` (intentional for JS header echo), `SameSite=Lax`, `Secure` (prod) | Random 48-hex-char CSRF token | **Yes** |

### Third-Party & Browser Storage Notes
- **Third-Party Cookies:** **0** — Google Fonts (`fonts.googleapis.com` / `fonts.gstatic.com`) are loaded via `crossorigin` stylesheet without setting cookies. No analytics, ad-tech, or marketing tracking cookies exist.
- **Firebase Auth Persistence:** Firebase Web SDK stores its OAuth client state in browser IndexedDB (`firebaseLocalStorageDb`) for Google Sign-In popup/token refresh; our BFF session exchanges the verified token into the `HttpOnly` server session cookie above.
- **Non-Sensitive Functional `localStorage`:** Stores only guest cart product IDs/quantities (`koharu_cart_v2`), wishlist IDs (`koharu_wishlist_v1`, `koharu_favorites_v1`), and claimed promo codes (`koharu_vouchers_v1`), all purged on `signOutUser`. No passwords, session IDs, or payment credentials are stored in `localStorage` or cookies.
