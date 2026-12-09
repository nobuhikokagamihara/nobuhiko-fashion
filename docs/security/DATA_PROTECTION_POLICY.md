# Personal Data Protection Policy — Koharu Atelier (`nobuhiko-fashion`)

**Regulatory Framework:** Undang-Undang Republik Indonesia No. 27 Tahun 2022 tentang Pelindungan Data Pribadi (UU PDP)  
**Scope:** All personal data processed by Koharu Atelier storefront, API server, and Cloud Firestore.

---

## 1. Personal Data Inventory & Classification

| Data Element | Classification | Purpose (Lawful Basis) | Storage & Encryption |
|---|---|---|---|
| Display Name, Google Photo URL | General Personal Data | Account identity & order addressing (Contract performance) | Firestore `/users/{uid}` (Owner/Admin read) |
| Email Address (`@gmail.com` / OAuth) | General Personal Data | Authentication & verification (Contract performance) | Firebase Auth; never exposed publicly |
| WhatsApp Phone Number | Specific / Sensitive Contact PII | Order & tracking status updates (Contract + Consent) | Server `piiVault` (`AES-256-GCM` + HKDF + `PII_ENCRYPTION_MASTER_KEY`) & `/users/{uid}/private/pii`; masked (`0812••••7890`) in logs |
| Shipping Address, Postal Code, City | General Personal Data | Courier delivery fulfillment (Contract performance) | Encrypted in `piiVault` / `/users/{uid}/private/pii` |
| Order History & Payment Method Label | Transactional Data | Fulfillment, refunds, tax/accounting records (Legal obligation) | Firestore `/orders/{orderId}` & `/paymentLedger/{txId}` (No CVV/PAN stored) |

---

## 2. UU No. 27 Tahun 2022 Technical & Organizational Controls

1. **Data Minimization & Purpose Limitation:** Checkout collects only recipient name, WhatsApp number, delivery city/address/postal code, and selected payment method. Credit card CVV/CVC and full card numbers (PAN) are **never** collected or stored (`CheckoutModal.tsx` accepts tokenized/last-4 display confirmation only).
2. **Consent & Transparency:** `ProfileView.tsx` presents clear privacy disclosure prior to account creation/update; server `upsertUserPii` records `consentAcceptedAt` timestamp.
3. **Data Subject Rights (Pasal 5–13 UU PDP):**
   - **Right of Access & Portability (`GET /api/privacy/export` & "Unduh Data (JSON)" button):** Authenticated customers can export their decrypted profile PII and order history in structured JSON.
   - **Right to Erasure (`DELETE /api/privacy/erase` & "Hapus Data Alamat" button):** Authenticated customers can delete `/users/{uid}/private/pii` in Firestore and scrub personal contact snapshots from server records while preserving anonymized accounting ledger invariants.
   - **Right to Rectification:** Editable via `ProfileView.tsx` (`PUT /api/profile/pii` + Firestore `private/pii`).
4. **Data Retention Policy:**
   - Active user PII: Retained while account is active or until user exercises erasure.
   - Completed/cancelled order financial records: Retained per Indonesian commercial/tax recordkeeping requirements with personal contact fields scrubbed upon erasure request.
   - Security audit logs: Retained with PII/secrets redacted (`redactSensitiveFields`).
5. **Breach Notification:** Mandatory 3 × 24 hour notification procedure per Pasal 46 UU PDP documented in `INCIDENT_RESPONSE_PLAN.md`.
