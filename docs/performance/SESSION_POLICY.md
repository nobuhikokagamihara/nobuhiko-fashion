# Session Expiration & Security Policy — Koharu Atelier

| Parameter | Customer Session | Owner Admin Session | Rationale |
|---|---|---|---|
| **Session ID Entropy** | 192 bits (`crypto.randomBytes(24)`) | 192 bits (`crypto.randomBytes(24)`) | Prevents brute-force or predictable session enumeration |
| **Idle Timeout** | 30 minutes (`1,800s`) | 15 minutes (`900s`) | Stricter idle window for privileged store management |
| **Absolute Timeout** | 8 hours (`28,800s`) | 4 hours (`14,400s`) | Enforces periodic re-authentication regardless of activity |
| **Activity Touch Throttle** | 60 seconds | 60 seconds | Avoids per-request session writes while maintaining accurate idle tracking |
| **Max Concurrent Sessions** | 10 per user | 5 per admin | Supports mobile + desktop without unbounded session growth |
| **Rotation Triggers** | Login (`POST /api/auth/session`), explicit `POST /api/auth/rotate`, MFA elevation | Login, explicit rotate, MFA step-up | Mitigates session fixation and post-privilege-change replay |
| **Revocation Triggers** | `POST /api/auth/logout`, `DELETE /api/auth/sessions/:id`, `POST /api/auth/logout-all` | Same + security incident trigger | Server-side revocation independent of browser cookie deletion |
| **IP Binding** | Risk signal only (hashed IP in audit logs) | Risk signal only | Avoids breaking legitimate mobile carrier handoffs |
