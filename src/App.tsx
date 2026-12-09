import React, { lazy, Suspense } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { StoreProvider, useStore } from './context/StoreContext';
import { ErrorBoundary } from './components/ErrorBoundary';
import { Navbar } from './components/Navbar';
import { StorefrontView } from './components/StorefrontView';
import { ToastStack } from './components/ToastStack';
import { Footer } from './components/Footer';
import { SakuraBlossomIcon } from './components/SakuraOrnaments';

// Route-level & overlay code splitting so initial storefront visitors only load critical JS
const CatalogView = lazy(() =>
  import('./components/CatalogView').then((m) => ({ default: m.CatalogView }))
);
const ProductDetailView = lazy(() =>
  import('./components/ProductDetailView').then((m) => ({ default: m.ProductDetailView }))
);
const ShippingCalculatorView = lazy(() =>
  import('./components/ShippingCalculatorView').then((m) => ({ default: m.ShippingCalculatorView }))
);
const OrderHistoryView = lazy(() =>
  import('./components/OrderHistoryView').then((m) => ({ default: m.OrderHistoryView }))
);
const ProfileView = lazy(() =>
  import('./components/ProfileView').then((m) => ({ default: m.ProfileView }))
);
const AdminPortalView = lazy(() =>
  import('./components/AdminPortalView').then((m) => ({ default: m.AdminPortalView }))
);
const CartDrawer = lazy(() =>
  import('./components/CartDrawer').then((m) => ({ default: m.CartDrawer }))
);
const CheckoutModal = lazy(() =>
  import('./components/CheckoutModal').then((m) => ({ default: m.CheckoutModal }))
);
const LiveChatWidget = lazy(() =>
  import('./components/LiveChatWidget').then((m) => ({ default: m.LiveChatWidget }))
);

function ViewLoadingFallback() {
  return (
    <div className="min-h-[45vh] flex flex-col items-center justify-center gap-2.5 p-8 text-[#6E5D63]">
      <SakuraBlossomIcon className="w-6 h-6 text-[#D86B86] animate-pulse" />
      <p className="text-xs tracking-wide">Memuat halaman Koharu Atelier...</p>
    </div>
  );
}

function AppShell() {
  const { activeView, isAdminPortalRoute, isCartOpen, isCheckoutOpen } = useStore();

  if (isAdminPortalRoute) {
    return (
      <>
        <Suspense fallback={<ViewLoadingFallback />}>
          <AdminPortalView />
        </Suspense>
        <ToastStack />
      </>
    );
  }

  const isCatalogView = activeView === 'catalog';

  return (
    <div className="min-h-screen w-full overflow-x-clip flex flex-col bg-[#FFFBF9] text-[#2D2226]">
      {!isCatalogView && <Navbar />}

      <main className="flex-1 w-full">
        <Suspense fallback={<ViewLoadingFallback />}>
          <AnimatePresence mode="wait">
            <motion.div
              key={activeView}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
            >
              {activeView === 'store' && <StorefrontView />}
              {activeView === 'catalog' && <CatalogView />}
              {activeView === 'product' && <ProductDetailView />}
              {activeView === 'shipping' && <ShippingCalculatorView />}
              {activeView === 'orders' && <OrderHistoryView />}
              {activeView === 'profile' && <ProfileView />}
            </motion.div>
          </AnimatePresence>
        </Suspense>
      </main>

      {!isCatalogView && <Footer />}

      {/* Overlays & Interactive Drawers (lazy loaded on demand) */}
      <Suspense fallback={null}>
        {isCartOpen && <CartDrawer />}
        {isCheckoutOpen && <CheckoutModal />}
        <LiveChatWidget />
      </Suspense>
      <ToastStack />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <StoreProvider>
        <AppShell />
      </StoreProvider>
    </ErrorBoundary>
  );
}
