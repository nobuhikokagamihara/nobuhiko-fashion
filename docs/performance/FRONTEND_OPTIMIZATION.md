# Frontend Performance Optimization — Koharu Atelier

**Measurement Date:** 2026-12-10  
**Target:** Reduce initial JavaScript download, improve LCP prioritization, eliminate layout shifts, and preserve 100% of existing visual design.

---

## 1. Before vs. After Production Build Bundle Sizes (Observed via `vite build`)

| Bundle / Chunk | Baseline (Before) | Optimized (After) | Change |
|---|---:|---:|---|
| **Entry Application JS (`index-*.js`)** | 1,145.74 kB (335.82 kB gzip) | **83.46 kB (25.15 kB gzip)** | **-92.7% raw (-92.5% gzip)** |
| **Main CSS (`index-*.css`)** | 78.16 kB (13.07 kB gzip) | 78.33 kB (13.14 kB gzip) | Unchanged |
| **Vendor React Chunk** | Included in entry | 210.00 kB (65.57 kB gzip) | Immutable 1y cacheable |
| **Vendor Motion Chunk** | Included in entry | 125.21 kB (40.88 kB gzip) | Immutable 1y cacheable |
| **Vendor Icons Chunk** | Included in entry | 16.88 kB (6.49 kB gzip) | Immutable 1y cacheable |
| **Vendor Firebase Chunk** | Included in entry | 566.37 kB (170.04 kB gzip) | Isolated from app chunk |
| **Lazy Route Chunks** | 0 (all eager) | 9 route/overlay chunks (5.71–26.12 kB raw each) | Loaded strictly on navigation/open |

---

## 2. Optimizations Implemented

1. **Route-Level & Overlay Code Splitting ([src/App.tsx](file:///C:/Users/nauval%20jaiz/Downloads/nobuhiko-fashion/src/App.tsx)):**
   - Kept `StorefrontView`, `Navbar`, `Footer`, and `ToastStack` eager for instant first paint.
   - Lazy-loaded (`React.lazy` + `Suspense`) `CatalogView` (22.18 kB), `ProductDetailView` (18.76 kB), `ShippingCalculatorView` (6.41 kB), `OrderHistoryView` (21.28 kB), `ProfileView` (23.65 kB), `AdminPortalView` (26.12 kB), `CartDrawer` (7.22 kB), `CheckoutModal` (17.72 kB), and `LiveChatWidget` (5.71 kB).
2. **Vendor Chunk Splitting ([vite.config.ts](file:///C:/Users/nauval%20jaiz/Downloads/nobuhiko-fashion/vite.config.ts)):**
   - Separated `vendor-react`, `vendor-motion`, `vendor-icons`, and `vendor-firebase` via `build.rollupOptions.output.manualChunks` so app updates do not invalidate cached vendor bundles.
3. **Critical Rendering Path & Image Prioritization:**
   - [index.html](file:///C:/Users/nauval%20jaiz/Downloads/nobuhiko-fashion/index.html): Added `<link rel="preload" as="image" href="/src/assets/images/hero_sakura_editorial_1796814673966.jpg" fetchpriority="high" />` and trimmed unused italic Google Font variants (`Fraunces:opsz,wght@9..144,400..700`).
   - [StorefrontView.tsx](file:///C:/Users/nauval%20jaiz/Downloads/nobuhiko-fashion/src/components/StorefrontView.tsx): Hero image uses `decoding="async"` + `fetchPriority="high"` (never lazy-loaded).
   - [SeasonalCollectionShowcase.tsx](file:///C:/Users/nauval%20jaiz/Downloads/nobuhiko-fashion/src/components/SeasonalCollectionShowcase.tsx), [CatalogView.tsx](file:///C:/Users/nauval%20jaiz/Downloads/nobuhiko-fashion/src/components/CatalogView.tsx), [ProductDetailView.tsx](file:///C:/Users/nauval%20jaiz/Downloads/nobuhiko-fashion/src/components/ProductDetailView.tsx), [CartDrawer.tsx](file:///C:/Users/nauval%20jaiz/Downloads/nobuhiko-fashion/src/components/CartDrawer.tsx): Below-the-fold images, thumbnails, and background runway stack layers use `loading="lazy"` and `decoding="async"`, while active focal lookbook images use `loading="eager"` + `fetchPriority="high"`.
4. **CI Bundle Budget Gate:**
   - Added automated check in `.github/workflows/security.yml` failing if `dist/assets/index-*.js` exceeds `153,600` bytes (`150 kB` raw).

---

## 3. Remaining Frontend Optimization Opportunities (Requires External Image Pipeline)
- **AVIF/WebP Transcoding of Source Images:** `src/assets/images/` contains 27 PNG/JPG files totaling `15.09 MB` (up to `936.7 kB` for `product_natsu_linen_set_1796818292454.jpg`). Converting these to responsive AVIF/WebP `<picture>` sets (`400w`, `800w`, `1200w`) or serving through an image CDN (Cloudflare Images / Cloud Storage CDN) is recommended to reduce image transfer by ~65–80% on mobile connections.
- **Unused Public Assets:** `public/assets/aistudio/` (`485.7 kB` across 5 files) is unreferenced in `src/` or `index.html`; review with store owner before removing.
- **Mobile & Desktop Field CWV (p75):** Real browser LCP (`<= 2.5s`), INP (`<= 200ms`), and CLS (`<= 0.1`) require production RUM or headless Lighthouse verification (**NOT VERIFIED** in this CLI-only workspace).
