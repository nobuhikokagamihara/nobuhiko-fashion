# Production Security Checklist — Koharu Atelier (`nobuhiko-fashion`)

**Target Baseline:** OWASP ASVS 5.0.0 Level 2 (Level 3 for Admin & Payment Controls)  
**Rule:** Do not approve production cutover while any **REQUIRED** item is `FAIL` or `NOT VERIFIED`.

| ID | Category | Control Requirement | Current Status | Notes / Action Required Before Go-Live |
|---|---|---|---|---|
| **PROD-01** | Secrets | `PII_ENCRYPTION_MASTER_KEY`, `SESSION_SIGNING_SECRET`, `PAYMENT_WEBHOOK_SECRET` set to 32+ random bytes in secret manager (never `.env` in Git) | **PASS (Code)** / **NOT VERIFIED (Host)** | Server fails closed if missing in `NODE_ENV=production`; operator must provision secrets in Cloud Run / host secret manager. |
| **PROD-02** | Secrets | `GEMINI_API_KEY` and Firebase Admin/PSP keys excluded from `dist/` frontend bundle | **PASS** | Verified via Vite config; `GEMINI_API_KEY` not referenced in `src/`. |
| **PROD-03** | Payment | `PAYMENT_MODE="gateway"` and `SANDBOX_PAYMENT_ENABLED="false"` in production | **NOT VERIFIED (Host)** | Operator must configure production env and integrate real PSP webhook URL. |
| **PROD-04** | Payment | Webhook HMAC-SHA256 signature, timestamp freshness, amount verification, and idempotency active | **PASS** | Verified in `server/security.test.ts`. |
| **PROD-05** | Auth & Admin | Owner Google account has Hardware/App 2FA enabled + `ADMIN_TOTP_SECRET` provisioned for step-up MFA | **PARTIAL** | Server TOTP enforcement verified; Google Workspace/Firebase Console 2FA must be confirmed on `nobuhikokagamihara@gmail.com`. |
| **PROD-06** | Database | `firestore.rules` deployed to Firebase project `brave-harbor-pwpgt` and verified with Firebase Emulator | **PARTIAL** | Rules hardened & ESLint-checked; deploy with `firebase deploy --only firestore:rules` and run emulator tests. |
| **PROD-07** | Database | Persistent server backing store (Firestore Admin SDK / managed Postgres) connected to `storeEngine` | **NOT VERIFIED** | Current `storeEngine.ts` uses in-memory storage; wire durable transactional DB before multi-instance prod deployment. |
| **PROD-08** | Database | Automated encrypted daily backups & tested restore drill | **NOT VERIFIED** | Enable scheduled Firestore exports / DB snapshots with restricted IAM and run restore test. |
| **PROD-09** | Transport | HTTPS enforced, HTTP→HTTPS redirect at load balancer/CDN, HSTS enabled | **PARTIAL** | Express emits HSTS when `NODE_ENV=production` or `X-Forwarded-Proto: https`; configure TLS 1.2+/1.3 at reverse proxy/CDN. |
| **PROD-10** | Browser | CSP, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `COOP` active | **PASS** | Enforced by `securityHeaders.ts` and verified in integration tests. |
| **PROD-11** | Email | SPF, DKIM, and DMARC (`p=quarantine`/`reject`) configured on store domain | **NOT APPLICABLE / NOT VERIFIED** | Store currently has no custom SMTP sender; configure before enabling transactional email. |
| **PROD-12** | Supply Chain | `npm audit --audit-level=high` reports 0 high/critical vulnerabilities; CI gate enabled | **PASS** | `found 0 vulnerabilities`; `.github/workflows/security.yml` added. |
| **PROD-13** | Observability | Centralized log sink & alerts for `AUTH_ADMIN_DENIED`, `PAYMENT_WEBHOOK_REJECTED`, `RATE_LIMIT_EXCEEDED` | **PARTIAL** | Structured hash-chained JSON logs emitted to stdout; attach Cloud Logging / SIEM alerting in hosting environment. |
| **PROD-14** | Privacy | UU No. 27 Tahun 2022 data export & erasure controls available and DPO contact published | **PASS (App)** / **PARTIAL (Legal)** | UI & API export/erase implemented; appoint/publish official PDP contact in Privacy Policy modal before public launch. |
