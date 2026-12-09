# Database Optimization — Koharu Atelier (`nobuhiko-fashion`)

**Database Layer:** Cloud Firestore (`firestoreDatabaseId: ai-studio-b09d352f-013f-48d6-a614-bcb185e4c31d`) + Authoritative Server `StoreEngine` (`server/services/storeEngine.ts`).

---

## 1. Composite Indexes Added (`firestore.indexes.json`)
To eliminate unindexed scan risk and support server-sorted queries without excessive client-side sorting:
- `orders`: `(userId ASC, createdAt DESC)` — supports customer order history ordered newest-first.
- `chatThreads`: `(userId ASC, updatedAt DESC)` — supports customer/admin chat inbox sorting.
- `paymentLedger`: `(userId ASC, createdAt DESC)` — supports customer/admin payment ledger history.
- `products`: `(seasonalCollection ASC, price ASC)` — supports seasonal catalog price sorting.

---

## 2. Query & Access Pattern Optimizations
1. **Bounded Pagination:** Client queries in `StoreContext.tsx` apply explicit `limit(40)` on `/products` and `limit(50)` on `/orders`, preventing unbounded collection reads.
2. **PII Split Collection (`/users/{uid}` vs `/users/{uid}/private/pii`):** Public profile metadata (`displayName`, `photoUrl`, `memberTier`) is separated from encrypted PII (`encryptedPayload`, `encryptionIv`, `cityId`), avoiding unnecessary reads/writes of encrypted blobs during lightweight profile displays.
3. **Cart Re-Sanitization Guard (`StoreContext.tsx`):** Added shallow equality check before `setCart` inside `useEffect([products])` so product updates do not trigger redundant `localStorage` serialization and state re-renders when cart contents are unchanged.
4. **Auth Session Exchange Deduplication (`src/lib/apiClient.ts`):** `exchangeFirebaseSession()` tracks `lastExchangedUid` so repeated `onAuthStateChanged` emissions do not issue duplicate `POST /api/auth/session` writes.
5. **Transaction Isolation (`StoreEngine`):** Checkout stock validation, decrement, and voucher redemption run inside `withLock` using direct authoritative state rather than cached views.

---

## 3. Operational Recommendations (Production Database Cutover)
- Deploy indexes via `firebase deploy --only firestore:indexes`.
- When migrating `StoreEngine` from in-memory state to managed PostgreSQL or Firestore Admin SDK in multi-instance production, configure connection pool limits (`max: 10–20` per instance, idle timeout `30s`) and run `EXPLAIN ANALYZE` against real order/catalog query workloads.
