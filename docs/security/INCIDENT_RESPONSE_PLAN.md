# Incident Response Plan — Koharu Atelier (`nobuhiko-fashion`)

**Applicable Standards:** NIST SP 800-61r2, Indonesian UU No. 27 Tahun 2022 (Article 46 — 3×24 hour personal data breach notification rule).

---

## 1. Severity Classification & Escalation SLAs

| Severity | Definition | Initial Triage SLA | Containment Target |
|---|---|---|---|
| **SEV-1 (Critical)** | Active customer PII breach, payment webhook key compromise, unauthorized admin takeover, or RCE | 15 minutes | < 1 hour |
| **SEV-2 (High)** | Repeated credential-stuffing/MFA bypass attempts, business-logic fraud exploit, availability DoS | 30 minutes | < 4 hours |
| **SEV-3 (Medium)** | Single-user suspicious activity, minor misconfiguration, non-exploited CVE | 4 hours | < 24 hours |

---

## 2. Scenario Playbooks

### Playbook A: Administrative Account Compromise (`nobuhikokagamihara@gmail.com`)
1. **Contain:** Revoke all Google OAuth refresh tokens & Firebase refresh tokens (`auth.revokeRefreshTokens(adminUid)`), rotate `SESSION_SIGNING_SECRET` (immediately invalidating all active session cookies), and rotate `ADMIN_TOTP_SECRET`.
2. **Assess:** Inspect `/api/admin/audit-logs` (`PRODUCT_MODIFIED`, `ORDER_REFUNDED`, `ORDER_STATUS_CHANGED`) and verify `chainValid === true`.
3. **Eradicate & Recover:** Revert unauthorized product price/stock edits from last clean snapshot; verify Firebase Console IAM roles and MFA enrollment.

### Playbook B: Payment Fraud or Webhook Secret Compromise
1. **Contain:** Temporarily disable automated webhook acceptance or switch `PAYMENT_MODE` safely, and rotate `PAYMENT_WEBHOOK_SECRET` with the payment provider.
2. **Assess:** Reconcile `/api/admin/payment-ledger` against PSP settlement dashboard for mismatched `amount`, `currency`, or `providerEventId`.
3. **Recover:** Cancel fraudulent unfulfilled orders, restock inventory, and reissue valid signed webhook secret.

### Playbook C: Personal Data Breach (UU No. 27 Tahun 2022 Compliance)
1. **Contain:** Isolate compromised store/service, rotate `PII_ENCRYPTION_MASTER_KEY` (only after preserving forensic snapshot if needed) and revoke compromised API credentials.
2. **Assess Scope:** Determine whether exposed data was strongly encrypted (`AES-256-GCM` v2 with server master key) or plaintext; identify affected data subjects and categories (name, WhatsApp, address).
3. **Notify (Mandatory Statutory Obligation):** Under **Pasal 46 UU No. 27 Tahun 2022**, notify affected customers and the Indonesian Personal Data Protection Authority in writing within **3 × 24 hours** (72 hours) detailing: (a) personal data disclosed, (b) when and how the failure occurred, and (c) remediation measures taken.

### Playbook D: Infrastructure / Supply Chain Compromise
1. **Contain:** Roll back container/deployment to last signed clean release; freeze CI/CD deployments.
2. **Assess:** Run `npm ci` against verified lockfile, compare SBOM (`npm sbom`), and audit runtime outbound connections.
3. **Recover:** Patch compromised dependency, rotate all runtime environment secrets, and re-verify `.github/workflows/security.yml`.
