# Security Operations (SecOps) Guide — Koharu Atelier

**Scope:** Logging, monitoring, alerting, secret rotation, key management, and CI/CD security operations.

---

## 1. Security Logging & Tamper-Evidence (`server/utils/auditLog.ts`)

- Every security-relevant event produces a structured JSON record with:
  - `id`, ISO-8601 `timestamp`, `severity` (`INFO` | `WARN` | `HIGH` | `CRITICAL`), `eventType`, `actorUid`, `actorRole`, SHA-256 truncated `ipHash`, `resource`, `outcome`, sanitized `metadata`, `prevHash`, and SHA-256 `entryHash`.
- **Tamper-Evidence:** Each entry's `entryHash` chains from `prevHash`. `GET /api/admin/audit-logs` (MFA-protected admin endpoint) returns `chainValid: boolean` verified via `audit.verifyChainIntegrity()`.
- **Log Redaction:** `redactSensitiveFields` automatically masks keys matching `password`, `secret`, `token`, `authorization`, `cookie`, `cvv`, `cvc`, `cardNumber`, `pan`, `whatsapp`, `phone`, `address`, `email`, `privateKey`, `encryptedPayload`, `decryptedPreview`.

### Monitored Event Types
- Authentication & Access: `AUTH_LOGIN_SUCCESS`, `AUTH_LOGIN_FAILED`, `AUTH_ADMIN_DENIED`, `AUTH_MFA_FAILED`, `SESSION_REVOKED`, `ACCESS_DENIED`, `CSRF_REJECTED`.
- E-Commerce & Payments: `ORDER_CREATED`, `ORDER_STATUS_CHANGED`, `ORDER_REFUNDED`, `PAYMENT_WEBHOOK_VERIFIED`, `PAYMENT_WEBHOOK_REJECTED`, `PAYMENT_WEBHOOK_REPLAY`.
- Catalog & Privacy: `PRODUCT_MODIFIED`, `PRODUCT_DELETED`, `PRIVACY_EXPORT`, `PRIVACY_ERASE`, `RATE_LIMIT_EXCEEDED`.

---

## 2. Recommended Production Alert Rules

| Alert Name | Trigger Condition | Severity | Action |
|---|---|---|---|
| **Admin Unauthorized Probe** | Any `AUTH_ADMIN_DENIED` or `AUTH_MFA_FAILED` | High | Page on-call; inspect source IP hash and verify owner Google 2FA status |
| **Webhook Signature Tampering** | `>= 3` `PAYMENT_WEBHOOK_REJECTED` within 5 min | Critical | Inspect PSP webhook logs; rotate `PAYMENT_WEBHOOK_SECRET` if compromise suspected |
| **Brute-Force / Rate Flood** | `>= 10` `RATE_LIMIT_EXCEEDED` from same IP hash in 5 min | Medium | Block/challenge at upstream WAF / Cloudflare |
| **Audit Chain Mismatch** | `chainValid === false` | Critical | Halt instance, investigate runtime integrity breach |

---

## 3. Secret Management & Rotation Schedule

| Secret | Storage Location | Rotation Cadence | Impact on Rotation |
|---|---|---|---|
| `PII_ENCRYPTION_MASTER_KEY` | Cloud Secret Manager / KMS | Annually or immediately on breach | Re-encrypt stored PII envelopes with new key before retiring old key |
| `PAYMENT_WEBHOOK_SECRET` | Cloud Secret Manager | Every 90 days or on PSP rotation | Coordinate cutover window with payment gateway |
| `SESSION_SIGNING_SECRET` | Cloud Secret Manager | Every 90 days or on compromise | Invalidates active `koharu_session` cookies (users re-authenticate cleanly) |
| `ADMIN_TOTP_SECRET` | Cloud Secret Manager + Owner Authenticator | On device loss or admin change | Re-provision QR/seed to authorized owner device |

---

## 4. CI/CD Release Gate (`.github/workflows/security.yml`)
Every commit/PR runs:
1. `npm run lint` (`tsc --noEmit`)
2. `npx eslint firestore.rules`
3. `npm test` (43 unit, Firestore rules, crypto, and HTTP API security regression tests)
4. `npm audit --audit-level=high`
5. Secret pattern scan across `src/`, `server/`, `index.html`
6. Frontend (`vite build`) + Backend (`build:server`) production builds
