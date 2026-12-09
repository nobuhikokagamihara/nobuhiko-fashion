import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  auth,
  db,
  googleProvider,
  handleFirestoreError,
  OperationType,
} from '../lib/firebase';
import { apiRequest, exchangeFirebaseSession, resetExchangedSessionState } from '../lib/apiClient';
import { SEED_CHAT_THREADS, SEED_ORDERS, SEED_PRODUCTS } from '../data/seedCatalog';
import type {
  ActiveView,
  CartItem,
  ChatMessage,
  ChatThread,
  DecryptedPii,
  Order,
  OrderStatus,
  PaymentMethod,
  Product,
  ShippingRate,
  UserProfile,
  WhatsAppNotification,
} from '../types/store';
import {
  HIDDEN_ADMIN_HASH,
  isHiddenAdminLocation,
  isOwnerAdminUser,
} from '../utils/accessControl';
import {
  buildWhatsAppNotification,
  calculateCartSummary,
  generateOrderNumber,
  sanitizeCartItems,
} from '../utils/cartAndOrder';
import { normalizeSeasonalCollection, type SeasonalFilterValue } from '../utils/catalogFilter';
import { decryptSensitivePayload, encryptSensitivePayload } from '../utils/encryption';
import { generateTrackingNumber, getCityById } from '../utils/shipping';
import { claimSakuraVoucher, getSakuraVoucherByCode, normalizeVoucherCode } from '../utils/vouchers';

const STORAGE_KEYS = {
  CART: 'koharu_cart_v2',
  PRODUCTS: 'koharu_products_v3',
  ORDERS: 'koharu_orders_v2',
  CHATS: 'koharu_chats_v2',
  VOUCHERS: 'koharu_vouchers_v1',
  WISHLIST: 'koharu_wishlist_v1',
};

const EMPTY_PII: DecryptedPii = {
  whatsapp: '',
  address: '',
  postalCode: '',
  cityId: 'jakarta-selatan',
  notes: '',
};

const GUEST_PROFILE: UserProfile = {
  uid: 'guest-visitor',
  displayName: 'Tamu',
  email: '',
  photoUrl: '',
  memberTier: 'Sakura Member',
  isAdmin: false,
  isGuestDemo: true,
  pii: EMPTY_PII,
};

export interface ToastBanner {
  id: string;
  title: string;
  detail: string;
  kind: 'info' | 'whatsapp' | 'success';
}

export interface CustomerSignUpInput {
  displayName: string;
  whatsapp: string;
  cityId: string;
}

interface PlaceOrderInput {
  customerName: string;
  phone: string;
  address: string;
  postalCode: string;
  cityId: string;
  shippingRate: ShippingRate;
  paymentMethod: PaymentMethod;
  voucherCode?: string;
}

interface StoreContextValue {
  activeView: ActiveView;
  setActiveView: (view: ActiveView) => void;
  selectedCatalogSeason: SeasonalFilterValue;
  setSelectedCatalogSeason: (season: SeasonalFilterValue) => void;
  openCatalog: (season?: SeasonalFilterValue) => void;
  isAdminPortalRoute: boolean;
  openHiddenAdminPortal: () => void;
  exitAdminPortal: () => void;
  authReady: boolean;
  firebaseUser: User | null;
  isOwnerAdmin: boolean;
  profile: UserProfile;
  products: Product[];
  cart: CartItem[];
  orders: Order[];
  chatThreads: ChatThread[];
  selectedCourierFromCalc: { cityId: string; rateId: string } | null;
  setSelectedCourierFromCalc: (val: { cityId: string; rateId: string } | null) => void;
  isCartOpen: boolean;
  setIsCartOpen: (open: boolean) => void;
  isCheckoutOpen: boolean;
  setIsCheckoutOpen: (open: boolean) => void;
  isChatOpen: boolean;
  setIsChatOpen: (open: boolean) => void;
  selectedProduct: Product | null;
  setSelectedProduct: (product: Product | null) => void;
  wishlist: string[];
  toggleWishlist: (productId: string, productName?: string) => void;
  claimedVouchers: string[];
  activeVoucherCode: string;
  claimVoucher: (code: string) => void;
  setActiveVoucherCode: (code: string) => void;
  toasts: ToastBanner[];
  dismissToast: (id: string) => void;
  signInCustomerWithGoogle: () => Promise<boolean>;
  registerCustomerWithGoogle: (input: CustomerSignUpInput) => Promise<boolean>;
  signInAdminWithGoogle: () => Promise<'owner' | 'denied' | 'cancelled'>;
  signOutUser: () => Promise<void>;
  addToCart: (product: Product, size: string, quantity?: number) => void;
  updateCartQuantity: (productId: string, size: string, delta: number) => void;
  removeFromCart: (productId: string, size: string) => void;
  clearCart: () => void;
  placeOrder: (input: PlaceOrderInput) => Promise<Order>;
  updateOrderStatus: (orderId: string, newStatus: OrderStatus, trackingNumber?: string) => Promise<void>;
  refundOrder: (orderId: string, reason: string, totpCode?: string) => Promise<void>;
  saveProduct: (productInput: Omit<Product, 'id' | 'createdAt' | 'updatedAt'>, existingId?: string) => Promise<void>;
  deleteProduct: (productId: string) => Promise<void>;
  updateUserProfile: (displayName: string, pii: DecryptedPii) => Promise<void>;
  exportPersonalData: () => Promise<Record<string, unknown>>;
  erasePersonalData: () => Promise<void>;
  sendChatMessage: (text: string, asSeller?: boolean, targetThreadId?: string) => Promise<void>;
}

const StoreContext = createContext<StoreContextValue | null>(null);

function safeReadLocal<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function StoreProvider({ children }: { children: React.ReactNode }) {
  const [activeView, setActiveViewState] = useState<ActiveView>('store');
  const [selectedCatalogSeason, setSelectedCatalogSeason] = useState<SeasonalFilterValue>('Semua');
  const [isAdminPortalRoute, setIsAdminPortalRoute] = useState<boolean>(() =>
    typeof window !== 'undefined'
      ? isHiddenAdminLocation(window.location.pathname, window.location.hash)
      : false
  );
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);

  const [products, setProducts] = useState<Product[]>(() =>
    safeReadLocal(STORAGE_KEYS.PRODUCTS, SEED_PRODUCTS)
  );
  const [cart, setCart] = useState<CartItem[]>(() =>
    sanitizeCartItems(safeReadLocal(STORAGE_KEYS.CART, []), safeReadLocal(STORAGE_KEYS.PRODUCTS, SEED_PRODUCTS))
  );
  const [orders, setOrders] = useState<Order[]>(() =>
    safeReadLocal(STORAGE_KEYS.ORDERS, SEED_ORDERS)
  );
  const [chatThreads, setChatThreads] = useState<ChatThread[]>(() =>
    safeReadLocal(STORAGE_KEYS.CHATS, SEED_CHAT_THREADS)
  );
  const [profile, setProfile] = useState<UserProfile>(GUEST_PROFILE);

  const [selectedCourierFromCalc, setSelectedCourierFromCalc] = useState<{
    cityId: string;
    rateId: string;
  } | null>(null);
  const [isCartOpen, setIsCartOpen] = useState(false);
  const [isCheckoutOpen, setIsCheckoutOpen] = useState(false);
  const [isChatOpen, setIsChatOpen] = useState(false);
  const [selectedProduct, setSelectedProductState] = useState<Product | null>(null);
  const [previousViewBeforeProduct, setPreviousViewBeforeProduct] = useState<ActiveView>('catalog');
  const [wishlist, setWishlist] = useState<string[]>(() => {
    const saved = safeReadLocal<string[]>(STORAGE_KEYS.WISHLIST, []);
    return Array.isArray(saved) ? saved.map(String) : [];
  });
  const [claimedVouchers, setClaimedVouchers] = useState<string[]>(() => {
    const saved = safeReadLocal<{ claimed?: string[]; active?: string }>(STORAGE_KEYS.VOUCHERS, {});
    return Array.isArray(saved.claimed) ? saved.claimed.map(String) : [];
  });
  const [activeVoucherCode, setActiveVoucherCodeState] = useState<string>(() => {
    const saved = safeReadLocal<{ claimed?: string[]; active?: string }>(STORAGE_KEYS.VOUCHERS, {});
    return typeof saved.active === 'string' ? saved.active : '';
  });
  const [toasts, setToasts] = useState<ToastBanner[]>([]);

  const isOwnerAdmin = useMemo(() => isOwnerAdminUser(firebaseUser), [firebaseUser]);

  const setActiveView = useCallback((view: ActiveView) => {
    // Public navigation never enters admin directly; admin is exclusively via hidden portal
    if (view === 'admin') {
      return;
    }
    setActiveViewState(view);
  }, []);

  const setSelectedProduct = useCallback(
    (product: Product | null) => {
      if (product) {
        setSelectedProductState(product);
        setActiveViewState((current) => {
          if (current !== 'product') {
            setPreviousViewBeforeProduct(current);
          }
          return 'product';
        });
        window.scrollTo({ top: 0, behavior: 'smooth' });
      } else {
        setSelectedProductState(null);
        setActiveViewState((current) =>
          current === 'product' ? previousViewBeforeProduct : current
        );
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    },
    [previousViewBeforeProduct]
  );

  const openCatalog = useCallback((season?: SeasonalFilterValue) => {
    if (season) {
      setSelectedCatalogSeason(season);
    }
    setActiveViewState('catalog');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const openHiddenAdminPortal = useCallback(() => {
    if (window.location.hash !== HIDDEN_ADMIN_HASH) {
      window.history.pushState(null, '', `/${HIDDEN_ADMIN_HASH}`);
    }
    setIsAdminPortalRoute(true);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const exitAdminPortal = useCallback(() => {
    window.history.pushState(null, '', '/');
    setIsAdminPortalRoute(false);
    setActiveViewState('store');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  // Listen to browser hash/path changes for hidden admin route
  useEffect(() => {
    const syncRoute = () => {
      setIsAdminPortalRoute(
        isHiddenAdminLocation(window.location.pathname, window.location.hash)
      );
    };
    window.addEventListener('hashchange', syncRoute);
    window.addEventListener('popstate', syncRoute);
    return () => {
      window.removeEventListener('hashchange', syncRoute);
      window.removeEventListener('popstate', syncRoute);
    };
  }, []);

  const pushToast = useCallback((title: string, detail: string, kind: ToastBanner['kind'] = 'info') => {
    const id = `toast-${Date.now()}-${Math.floor(Math.random() * 999)}`;
    setToasts((prev) => [{ id, title, detail, kind }, ...prev].slice(0, 3));
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 5200);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  useEffect(() => {
    setCart((prev) => {
      const next = sanitizeCartItems(prev, products);
      if (
        next.length === prev.length &&
        next.every(
          (item, i) =>
            item.productId === prev[i]?.productId &&
            item.size === prev[i]?.size &&
            item.quantity === prev[i]?.quantity &&
            item.price === prev[i]?.price
        )
      ) {
        return prev;
      }
      return next;
    });
  }, [products]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.CART, JSON.stringify(cart));
    } catch {
      // ignore
    }
  }, [cart]);

  useEffect(() => {
    try {
      localStorage.setItem(
        STORAGE_KEYS.VOUCHERS,
        JSON.stringify({ claimed: claimedVouchers, active: activeVoucherCode })
      );
    } catch {
      // ignore
    }
  }, [claimedVouchers, activeVoucherCode]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.WISHLIST, JSON.stringify(wishlist));
    } catch {
      // ignore
    }
  }, [wishlist]);

  const toggleWishlist = useCallback(
    (productId: string, productName?: string) => {
      setWishlist((prev) => {
        const exists = prev.includes(productId);
        const next = exists ? prev.filter((id) => id !== productId) : [...prev, productId];
        pushToast(
          exists ? 'Dihapus dari Favorit' : 'Disimpan ke Favorit',
          productName
            ? exists
              ? `${productName} dihapus dari daftar favorit Anda.`
              : `${productName} disimpan ke daftar favorit Anda.`
            : exists
              ? 'Busana dihapus dari daftar favorit Anda.'
              : 'Busana disimpan ke daftar favorit Anda.',
          exists ? 'info' : 'success'
        );
        return next;
      });
    },
    [pushToast]
  );

  const setActiveVoucherCode = useCallback((code: string) => {
    setActiveVoucherCodeState(normalizeVoucherCode(code));
  }, []);

  const claimVoucher = useCallback(
    (code: string) => {
      const offer = getSakuraVoucherByCode(code);
      if (!offer) return;
      const result = claimSakuraVoucher(claimedVouchers, offer.code);
      if (result.added) {
        setClaimedVouchers(result.nextClaimed);
      }
      setActiveVoucherCodeState(offer.code);
      pushToast(
        result.added ? `Voucher ${offer.code} Diklaim` : `Voucher ${offer.code} Diaktifkan`,
        `${offer.title} (${offer.percent}%) otomatis siap dipakai di keranjang & pembayaran.`,
        'success'
      );
    },
    [claimedVouchers, pushToast]
  );

  useEffect(() => {
    if (!firebaseUser) {
      try {
        localStorage.setItem(STORAGE_KEYS.PRODUCTS, JSON.stringify(products));
      } catch {
        // ignore
      }
    }
  }, [firebaseUser, products]);

  // Load public catalog from Firestore once on startup
  useEffect(() => {
    let cancelled = false;
    async function fetchCatalog() {
      const path = 'products';
      try {
        const q = query(collection(db, path), where('price', '>=', 0), limit(40));
        const snap = await getDocs(q);
        if (cancelled || snap.empty) return;
        const remoteProducts: Product[] = snap.docs.map((d) => {
          const data = d.data();
          const category = data.category || 'Atasan';
          return {
            id: d.id,
            name: String(data.name || ''),
            slug: String(data.slug || d.id),
            category,
            seasonalCollection: normalizeSeasonalCollection(data.seasonalCollection, category),
            price: Number(data.price || 0),
            stock: Number(data.stock || 0),
            weightGrams: Number(data.weightGrams || 300),
            fabric: String(data.fabric || ''),
            description: String(data.description || ''),
            imageUrl: String(data.imageUrl || ''),
            sizes: Array.isArray(data.sizes) ? data.sizes.map(String) : ['M'],
            colorName: String(data.colorName || 'Pastel'),
            colorHex: String(data.colorHex || '#F2C6D0'),
            featured: Boolean(data.featured),
            createdAt: data.createdAt?.toDate?.()?.toISOString?.() || new Date().toISOString(),
            updatedAt: data.updatedAt?.toDate?.()?.toISOString?.() || new Date().toISOString(),
          };
        });
        setProducts(remoteProducts);
      } catch {
        // Silently keep curated catalog if store collection has not been seeded yet
      }
    }
    void fetchCatalog();
    return () => {
      cancelled = true;
    };
  }, []);

  // Auth Readiness Gate
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      if (user) {
        const ownerStatus = isOwnerAdminUser(user);
        let decryptedPii = EMPTY_PII;
        let encryptedSnapshot: UserProfile['encryptedSnapshot'];
        let displayName = user.displayName || 'Pelanggan Koharu';

        try {
          const pubRef = doc(db, 'users', user.uid);
          const pubSnap = await getDoc(pubRef);
          if (pubSnap.exists()) {
            displayName = String(pubSnap.data().displayName || displayName);
          } else if (user.emailVerified) {
            await setDoc(pubRef, {
              uid: user.uid,
              displayName: displayName.slice(0, 80),
              photoUrl: (user.photoURL || '').slice(0, 400),
              memberTier: 'Sakura Member',
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }

          const piiRef = doc(db, 'users', user.uid, 'private', 'pii');
          const piiSnap = await getDoc(piiRef);
          if (piiSnap.exists()) {
            const d = piiSnap.data();
            const rawIv = String(d.encryptionIv || '');
            const [ivPart, saltPart] = rawIv.includes('.') ? rawIv.split('.') : [rawIv, undefined];
            encryptedSnapshot = {
              ciphertext: String(d.encryptedPayload || ''),
              iv: ivPart,
              algorithm: 'AES-256-GCM',
              updatedAt: d.updatedAt?.toDate?.()?.toISOString?.() || new Date().toISOString(),
            };
            decryptedPii = await decryptSensitivePayload<DecryptedPii>(
              {
                version: saltPart ? 2 : 1,
                ciphertext: encryptedSnapshot.ciphertext,
                iv: ivPart,
                salt: saltPart,
                algorithm: 'AES-256-GCM',
              },
              user.uid
            );
          }
        } catch (err) {
          console.warn('Profil akun dimuat dalam mode terbatas:', err);
        }

        setProfile({
          uid: user.uid,
          displayName,
          email: user.email || '',
          photoUrl: user.photoURL || '',
          memberTier: ownerStatus ? 'Hanami VIP' : 'Sakura Member',
          isAdmin: ownerStatus,
          isGuestDemo: false,
          pii: decryptedPii,
          encryptedSnapshot,
        });
        void exchangeFirebaseSession();
      } else {
        setProfile(GUEST_PROFILE);
      }
      setAuthReady(true);
    });
    return unsub;
  }, []);

  // Real-time Firestore Orders subscription for signed-in users
  const uid = firebaseUser?.uid;

  useEffect(() => {
    if (!authReady || !uid || !firebaseUser?.emailVerified) return;
    const path = 'orders';
    const q = isOwnerAdmin
      ? query(collection(db, path), limit(50))
      : query(collection(db, path), where('userId', '==', uid), limit(50));

    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const loaded: Order[] = snapshot.docs.map((docSnap) => {
          const d = docSnap.data();
          return {
            id: docSnap.id,
            orderNumber: String(d.orderNumber || docSnap.id),
            userId: String(d.userId || uid),
            customerName: String(d.customerName || ''),
            encryptedContact: String(d.encryptedContact || ''),
            encryptionIv: String(d.encryptionIv || ''),
            destinationCity: String(d.destinationCity || ''),
            courierName: String(d.courierName || ''),
            courierService: String(d.courierService || ''),
            shippingCost: Number(d.shippingCost || 0),
            subtotal: Number(d.subtotal || 0),
            totalAmount: Number(d.totalAmount || 0),
            totalWeightGrams: Number(d.totalWeightGrams || 300),
            paymentMethod: d.paymentMethod || 'QRIS',
            paymentStatus: d.paymentStatus || 'terverifikasi',
            orderStatus: d.orderStatus || 'paid',
            trackingNumber: String(d.trackingNumber || ''),
            items: Array.isArray(d.items) ? d.items : [],
            whatsappLogs: Array.isArray(d.whatsappLogs) ? d.whatsappLogs : [],
            createdAt: d.createdAt?.toDate?.()?.toISOString?.() || new Date().toISOString(),
            updatedAt: d.updatedAt?.toDate?.()?.toISOString?.() || new Date().toISOString(),
          };
        });
        loaded.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
        setOrders(loaded);
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, path);
      }
    );

    return unsubscribe;
  }, [authReady, uid, firebaseUser?.emailVerified, isOwnerAdmin]);

  const signInCustomerWithGoogle = useCallback(async (): Promise<boolean> => {
    try {
      await signInWithPopup(auth, googleProvider);
      pushToast('Selamat Datang Kembali', 'Anda berhasil masuk ke akun pelanggan Koharu Atelier.', 'success');
      return true;
    } catch {
      pushToast('Masuk Dibatalkan', 'Silakan coba masuk kembali kapan saja.', 'info');
      return false;
    }
  }, [pushToast]);

  const registerCustomerWithGoogle = useCallback(
    async (input: CustomerSignUpInput): Promise<boolean> => {
      try {
        const result = await signInWithPopup(auth, googleProvider);
        const signedInUser = result.user;
        const cleanName = input.displayName.trim().slice(0, 80) || signedInUser.displayName || 'Pelanggan Koharu';
        const initialPii: DecryptedPii = {
          whatsapp: input.whatsapp.trim(),
          cityId: input.cityId || 'jakarta-selatan',
          address: '',
          postalCode: '',
          notes: '',
        };
        const encrypted = await encryptSensitivePayload(initialPii, signedInUser.uid);

        if (signedInUser.emailVerified) {
          const userRef = doc(db, 'users', signedInUser.uid);
          const userSnap = await getDoc(userRef);
          if (userSnap.exists()) {
            await updateDoc(userRef, {
              displayName: cleanName,
              photoUrl: (signedInUser.photoURL || '').slice(0, 400),
              updatedAt: serverTimestamp(),
            });
          } else {
            await setDoc(userRef, {
              uid: signedInUser.uid,
              displayName: cleanName,
              photoUrl: (signedInUser.photoURL || '').slice(0, 400),
              memberTier: 'Sakura Member',
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }
          await setDoc(doc(db, 'users', signedInUser.uid, 'private', 'pii'), {
            uid: signedInUser.uid,
            encryptedPayload: encrypted.ciphertext,
            encryptionIv: encrypted.salt ? `${encrypted.iv}.${encrypted.salt}` : encrypted.iv,
            encryptionAlgo: 'AES-256-GCM-V2',
            cityId: initialPii.cityId,
            updatedAt: serverTimestamp(),
          });
        }

        setProfile({
          uid: signedInUser.uid,
          displayName: cleanName,
          email: signedInUser.email || '',
          photoUrl: signedInUser.photoURL || '',
          memberTier: isOwnerAdminUser(signedInUser) ? 'Hanami VIP' : 'Sakura Member',
          isAdmin: isOwnerAdminUser(signedInUser),
          isGuestDemo: false,
          pii: initialPii,
          encryptedSnapshot: {
            ciphertext: encrypted.ciphertext,
            iv: encrypted.iv,
            algorithm: 'AES-256-GCM',
            updatedAt: new Date().toISOString(),
          },
        });

        pushToast(
          'Pendaftaran Berhasil',
          `Halo ${cleanName}, akun pelanggan Anda sudah aktif dan siap digunakan.`,
          'success'
        );
        return true;
      } catch {
        pushToast('Pendaftaran Dibatalkan', 'Silakan coba daftar kembali untuk membuat akun.', 'info');
        return false;
      }
    },
    [pushToast]
  );

  const signInAdminWithGoogle = useCallback(async (): Promise<'owner' | 'denied' | 'cancelled'> => {
    try {
      const result = await signInWithPopup(auth, googleProvider);
      if (isOwnerAdminUser(result.user)) {
        pushToast('Berhasil Masuk', 'Selamat datang di halaman pengelola Koharu Atelier.', 'success');
        return 'owner';
      }
      pushToast(
        'Akses Ditolak',
        'Akun ini terdaftar sebagai akun pelanggan dan tidak memiliki akses pengelola.',
        'info'
      );
      return 'denied';
    } catch {
      return 'cancelled';
    }
  }, [pushToast]);

  const signOutUser = useCallback(async () => {
    await apiRequest('/api/auth/logout', { method: 'POST' });
    resetExchangedSessionState();
    await signOut(auth);
    setCart([]);
    setWishlist([]);
    setClaimedVouchers([]);
    setActiveVoucherCodeState('');
    setOrders(SEED_ORDERS);
    setChatThreads(SEED_CHAT_THREADS);
    try {
      localStorage.removeItem(STORAGE_KEYS.CART);
      localStorage.removeItem(STORAGE_KEYS.ORDERS);
      localStorage.removeItem(STORAGE_KEYS.CHATS);
      localStorage.removeItem(STORAGE_KEYS.VOUCHERS);
      localStorage.removeItem(STORAGE_KEYS.WISHLIST);
      localStorage.removeItem('koharu_favorites_v1');
    } catch {
      // ignore
    }
    pushToast('Berhasil Keluar', 'Anda telah keluar dari akun dan data sesi dibersihkan.', 'info');
  }, [pushToast]);

  const addToCart = useCallback(
    (product: Product, size: string, quantity = 1) => {
      const authProduct = products.find((p) => p.id === product.id) || product;
      if (authProduct.stock <= 0 || !authProduct.sizes.includes(size)) {
        pushToast('Stok Tidak Tersedia', 'Ukuran atau stok busana ini sedang tidak tersedia.', 'info');
        return;
      }
      const safeAddQty = Math.min(20, authProduct.stock, Math.max(1, Math.floor(quantity)));
      setCart((prev) => {
        const idx = prev.findIndex((i) => i.productId === authProduct.id && i.size === size);
        if (idx >= 0) {
          const next = [...prev];
          const updatedQty = Math.min(20, authProduct.stock, next[idx].quantity + safeAddQty);
          next[idx] = {
            ...next[idx],
            price: authProduct.price,
            weightGrams: authProduct.weightGrams,
            quantity: updatedQty,
          };
          return next;
        }
        return [
          ...prev,
          {
            productId: authProduct.id,
            name: authProduct.name,
            price: authProduct.price,
            weightGrams: authProduct.weightGrams,
            size,
            colorName: authProduct.colorName,
            imageUrl: authProduct.imageUrl,
            quantity: safeAddQty,
          },
        ];
      });
      pushToast('Ditambahkan ke Keranjang', `${authProduct.name} (Ukuran ${size}) siap di keranjang.`, 'success');
    },
    [products, pushToast]
  );

  const updateCartQuantity = useCallback(
    (productId: string, size: string, delta: number) => {
      const safeDelta = Math.trunc(delta);
      if (!safeDelta) return;
      const authProduct = products.find((p) => p.id === productId);
      const maxAllowed = authProduct ? Math.min(20, Math.max(1, authProduct.stock)) : 20;

      setCart((prev) =>
        prev
          .map((item) =>
            item.productId === productId && item.size === size
              ? { ...item, quantity: Math.min(maxAllowed, item.quantity + safeDelta) }
              : item
          )
          .filter((item) => item.quantity > 0)
      );
    },
    [products]
  );

  const removeFromCart = useCallback((productId: string, size: string) => {
    setCart((prev) => prev.filter((item) => !(item.productId === productId && item.size === size)));
  }, []);

  const clearCart = useCallback(() => setCart([]), []);

  const placeOrder = useCallback(
    async (input: PlaceOrderInput): Promise<Order> => {
      const sanitizedCart = sanitizeCartItems(cart, products);
      if (sanitizedCart.length === 0) {
        throw new Error('Keranjang kosong atau stok item tidak tersedia.');
      }

      // Attempt authoritative server-side checkout when authenticated & backend is online
      if (firebaseUser && firebaseUser.emailVerified) {
        const idempotencyKey = `idem_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
        const apiRes = await apiRequest<{ order: Order; paymentIntent: { intentId: string } }>(
          '/api/orders',
          {
            method: 'POST',
            extraHeaders: { 'Idempotency-Key': idempotencyKey },
            body: {
              customerName: input.customerName.trim().slice(0, 100),
              phone: input.phone.trim(),
              address: input.address.trim(),
              postalCode: input.postalCode.trim() || '40135',
              cityId: input.cityId,
              courierRateId: input.shippingRate.id,
              paymentMethod: input.paymentMethod,
              voucherCode: input.voucherCode || undefined,
              items: sanitizedCart.map((c) => ({
                productId: c.productId,
                size: c.size,
                quantity: c.quantity,
              })),
            },
          }
        );

        if (apiRes.ok) {
          let finalizedOrder = apiRes.data.order;
          // In sandbox mode, route confirmation through signed webhook verification pipeline
          const sandboxRes = await apiRequest<{ order: Order }>('/api/payments/sandbox-confirm', {
            method: 'POST',
            body: { intentId: apiRes.data.paymentIntent.intentId },
          });
          if (sandboxRes.ok) {
            finalizedOrder = sandboxRes.data.order;
          }

          setOrders((prev) => [finalizedOrder, ...prev.filter((o) => o.id !== finalizedOrder.id)]);
          setProducts((prev) =>
            prev.map((p) => {
              const orderedQty = sanitizedCart
                .filter((c) => c.productId === p.id)
                .reduce((acc, c) => acc + c.quantity, 0);
              return orderedQty > 0 ? { ...p, stock: Math.max(0, p.stock - orderedQty) } : p;
            })
          );
          setCart([]);

          const firstLog = finalizedOrder.whatsappLogs[0];
          pushToast(
            'Pesanan Tercatat Aman',
            `Pesanan ${finalizedOrder.orderNumber} telah diproses (${firstLog?.recipientMasked || 'WhatsApp'}).`,
            'whatsapp'
          );
          return finalizedOrder;
        }

        if ('error' in apiRes && !apiRes.unavailable) {
          throw new Error(apiRes.error);
        }
      }

      // Fallback when running in standalone static/demo mode without backend server:
      // Authoritative Firestore rules restrict client creation strictly to pending_payment / menunggu.
      const summary = calculateCartSummary(sanitizedCart, input.voucherCode);
      const city = getCityById(input.cityId);
      const destinationCity = city ? `${city.name}, ${city.province}` : 'Kota Bandung, Jawa Barat';
      const orderNumber = generateOrderNumber();
      const orderId = `ord-${Date.now()}`;
      const ownerId = firebaseUser?.uid || profile.uid;
      const totalAmount = summary.netSubtotal + input.shippingRate.cost;

      const encrypted = await encryptSensitivePayload(
        {
          phone: input.phone,
          address: input.address,
          postalCode: input.postalCode,
        },
        ownerId
      );

      const initialStatus: OrderStatus =
        firebaseUser && firebaseUser.emailVerified ? 'pending_payment' : 'pending_payment';

      const initialWaLog = buildWhatsAppNotification({
        orderNumber,
        customerName: input.customerName,
        phone: input.phone,
        status: initialStatus,
        totalAmount,
        courierName: input.shippingRate.courierName,
        courierService: input.shippingRate.service,
        trackingNumber: '',
        paymentMethod: input.paymentMethod,
      });

      const nowIso = new Date().toISOString();
      const newOrder: Order = {
        id: orderId,
        orderNumber,
        userId: ownerId,
        customerName: input.customerName.trim().slice(0, 100),
        encryptedContact: encrypted.ciphertext,
        encryptionIv: encrypted.iv,
        destinationCity,
        courierName: input.shippingRate.courierName,
        courierService: input.shippingRate.service,
        shippingCost: input.shippingRate.cost,
        subtotal: summary.subtotal,
        discountAmount: summary.discountAmount,
        totalAmount,
        totalWeightGrams: Math.max(50, summary.totalWeightGrams),
        paymentMethod: input.paymentMethod,
        paymentStatus: 'menunggu',
        orderStatus: initialStatus,
        trackingNumber: '',
        items: sanitizedCart.slice(0, 20).map((item) => ({
          productId: item.productId,
          name: item.name,
          size: item.size,
          quantity: item.quantity,
          unitPrice: item.price,
          imageUrl: item.imageUrl,
        })),
        whatsappLogs: [initialWaLog],
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      if (firebaseUser && firebaseUser.emailVerified) {
        const path = `orders/${orderId}`;
        try {
          await setDoc(doc(db, 'orders', orderId), {
            orderNumber: newOrder.orderNumber,
            userId: firebaseUser.uid,
            customerName: newOrder.customerName,
            encryptedContact: newOrder.encryptedContact,
            encryptionIv: newOrder.encryptionIv,
            destinationCity: newOrder.destinationCity,
            courierName: newOrder.courierName,
            courierService: newOrder.courierService,
            shippingCost: newOrder.shippingCost,
            subtotal: newOrder.subtotal,
            totalAmount: newOrder.totalAmount,
            totalWeightGrams: newOrder.totalWeightGrams,
            paymentMethod: newOrder.paymentMethod,
            paymentStatus: newOrder.paymentStatus,
            orderStatus: newOrder.orderStatus,
            trackingNumber: newOrder.trackingNumber,
            items: newOrder.items,
            whatsappLogs: newOrder.whatsappLogs,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.CREATE, path);
        }
      }

      setOrders((prev) => [newOrder, ...prev]);
      setProducts((prev) =>
        prev.map((p) => {
          const orderedQty = sanitizedCart
            .filter((c) => c.productId === p.id)
            .reduce((acc, c) => acc + c.quantity, 0);
          return orderedQty > 0 ? { ...p, stock: Math.max(0, p.stock - orderedQty) } : p;
        })
      );
      setCart([]);

      pushToast(
        'Pesanan Menunggu Pembayaran',
        `Pesanan ${orderNumber} tercatat. Konfirmasi ke ${initialWaLog.recipientMasked} menunggu verifikasi pembayaran server.`,
        'whatsapp'
      );

      return newOrder;
    },
    [cart, firebaseUser, products, profile.uid, pushToast]
  );

  const updateOrderStatus = useCallback(
    async (orderId: string, newStatus: OrderStatus, explicitTracking?: string) => {
      const target = orders.find((o) => o.id === orderId);
      if (!target) return;

      // Enforce owner-only for admin status transitions (customer can only confirm delivery on their own shipped order)
      const isCustomerConfirmingDelivery =
        !isOwnerAdmin && target.orderStatus === 'shipped' && newStatus === 'delivered';
      if (!isOwnerAdmin && !isCustomerConfirmingDelivery) {
        pushToast('Akses Dibatalkan', 'Hanya pemilik toko yang dapat mengubah status pesanan ini.', 'info');
        return;
      }

      if (firebaseUser && firebaseUser.emailVerified) {
        const apiRes = await apiRequest<{ order: Order }>(`/api/orders/${orderId}/status`, {
          method: 'PATCH',
          body: { orderStatus: newStatus, trackingNumber: explicitTracking },
        });
        if (apiRes.ok) {
          setOrders((prev) => prev.map((o) => (o.id === orderId ? apiRes.data.order : o)));
          pushToast(
            'Status Pesanan Diperbarui',
            `Status pesanan ${target.orderNumber} diperbarui secara aman di server.`,
            'whatsapp'
          );
          return;
        }
        if ('error' in apiRes && !apiRes.unavailable) {
          pushToast('Gagal Memperbarui Status', apiRes.error, 'info');
          return;
        }
      }

      const courierCodeMap: Record<string, ShippingRate['courierCode']> = {
        JNE: 'JNE',
        'J&T Express': 'JNT',
        SiCepat: 'SICEPAT',
        AnterAja: 'ANTERAJA',
        'Pos Indonesia': 'POS',
        Paxel: 'PAXEL',
      };
      const resolvedTracking =
        isOwnerAdmin
          ? explicitTracking?.trim() ||
            target.trackingNumber ||
            (newStatus === 'shipped'
              ? generateTrackingNumber(courierCodeMap[target.courierName] || 'JNE')
              : '')
          : target.trackingNumber;

      const phoneForWa = target.decryptedPreview?.phone || profile.pii.whatsapp || '081234567890';
      const waEntry: WhatsAppNotification = buildWhatsAppNotification({
        orderNumber: target.orderNumber,
        customerName: target.customerName,
        phone: phoneForWa,
        status: newStatus,
        totalAmount: target.totalAmount,
        courierName: target.courierName,
        courierService: target.courierService,
        trackingNumber: resolvedTracking,
        paymentMethod: target.paymentMethod,
      });

      const updatedLogs = [...target.whatsappLogs, waEntry].slice(-15);
      const nextPaymentStatus = newStatus === 'cancelled' ? 'gagal' : 'terverifikasi';

      if (firebaseUser && firebaseUser.emailVerified) {
        const path = `orders/${orderId}`;
        try {
          if (isOwnerAdmin) {
            await updateDoc(doc(db, 'orders', orderId), {
              orderStatus: newStatus,
              paymentStatus: nextPaymentStatus,
              trackingNumber: resolvedTracking,
              whatsappLogs: updatedLogs,
              updatedAt: serverTimestamp(),
            });
          } else {
            // Hardened Firestore rules prohibit customers from mutating whatsappLogs/paymentStatus
            await updateDoc(doc(db, 'orders', orderId), {
              orderStatus: newStatus,
              updatedAt: serverTimestamp(),
            });
          }
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, path);
        }
      }

      setOrders((prev) =>
        prev.map((o) =>
          o.id === orderId
            ? {
                ...o,
                orderStatus: newStatus,
                paymentStatus: isOwnerAdmin ? nextPaymentStatus : o.paymentStatus,
                trackingNumber: resolvedTracking,
                whatsappLogs: isOwnerAdmin ? updatedLogs : o.whatsappLogs,
                updatedAt: new Date().toISOString(),
              }
            : o
        )
      );

      pushToast(
        'Status Pesanan Diperbarui',
        `Status pesanan ${target.orderNumber} diperbarui (${waEntry.recipientMasked}).`,
        'whatsapp'
      );
    },
    [firebaseUser, isOwnerAdmin, orders, profile.pii.whatsapp, pushToast]
  );

  const refundOrder = useCallback(
    async (orderId: string, reason: string, totpCode?: string) => {
      if (!isOwnerAdmin) {
        pushToast('Akses Ditolak', 'Hanya pemilik toko yang dapat memproses refund.', 'info');
        return;
      }
      const headers: Record<string, string> = {};
      if (totpCode?.trim()) {
        headers['X-Admin-Totp'] = totpCode.trim();
      }
      const apiRes = await apiRequest<{ order: Order }>(`/api/orders/${orderId}/refund`, {
        method: 'POST',
        extraHeaders: headers,
        body: { reason: reason.trim() || 'Permintaan refund pemilik toko' },
      });
      if (apiRes.ok) {
        setOrders((prev) => prev.map((o) => (o.id === orderId ? apiRes.data.order : o)));
        pushToast('Refund Diproses', `Pesanan ${apiRes.data.order.orderNumber} telah di-refund.`, 'info');
        return;
      }
      if ('error' in apiRes && !apiRes.unavailable) {
        pushToast('Refund Ditolak', apiRes.error, 'info');
        return;
      }
      await updateOrderStatus(orderId, 'cancelled');
    },
    [isOwnerAdmin, pushToast, updateOrderStatus]
  );

  const saveProduct = useCallback(
    async (
      productInput: Omit<Product, 'id' | 'createdAt' | 'updatedAt'>,
      existingId?: string
    ) => {
      if (!isOwnerAdmin) {
        pushToast('Akses Ditolak', 'Hanya pemilik toko yang dapat mengelola produk.', 'info');
        return;
      }

      const slug =
        productInput.slug
          .toLowerCase()
          .replace(/[^a-z0-9-]+/g, '-')
          .replace(/(^-|-$)/g, '') || `item-${Date.now()}`;
      const id = existingId || `${slug}-${Math.floor(100 + Math.random() * 900)}`;
      const nowIso = new Date().toISOString();
      const existing = products.find((p) => p.id === id);

      const cleanProduct: Product = {
        ...productInput,
        id,
        slug,
        seasonalCollection: normalizeSeasonalCollection(
          productInput.seasonalCollection,
          productInput.category
        ),
        name: productInput.name.trim().slice(0, 120),
        fabric: productInput.fabric.trim().slice(0, 120),
        description: productInput.description.trim().slice(0, 800),
        price: Math.max(1000, Math.round(productInput.price)),
        stock: Math.max(0, Math.round(productInput.stock)),
        weightGrams: Math.max(50, Math.round(productInput.weightGrams)),
        sizes: productInput.sizes.length ? productInput.sizes.slice(0, 8) : ['S', 'M', 'L'],
        createdAt: existing?.createdAt || nowIso,
        updatedAt: nowIso,
      };

      if (firebaseUser && firebaseUser.emailVerified) {
        const apiRes = await apiRequest<{ product: Product }>(
          existing ? `/api/products/${id}` : '/api/products',
          {
            method: existing ? 'PUT' : 'POST',
            body: cleanProduct,
          }
        );
        if ('error' in apiRes && !apiRes.unavailable) {
          pushToast('Gagal Menyimpan Produk', apiRes.error, 'info');
          return;
        }
        const path = `products/${id}`;
        try {
          if (existing) {
            await updateDoc(doc(db, 'products', id), {
              name: cleanProduct.name,
              slug: cleanProduct.slug,
              category: cleanProduct.category,
              seasonalCollection: cleanProduct.seasonalCollection,
              price: cleanProduct.price,
              stock: cleanProduct.stock,
              weightGrams: cleanProduct.weightGrams,
              fabric: cleanProduct.fabric,
              description: cleanProduct.description,
              imageUrl: cleanProduct.imageUrl,
              sizes: cleanProduct.sizes,
              colorName: cleanProduct.colorName,
              colorHex: cleanProduct.colorHex,
              featured: cleanProduct.featured,
              updatedAt: serverTimestamp(),
            });
          } else {
            await setDoc(doc(db, 'products', id), {
              name: cleanProduct.name,
              slug: cleanProduct.slug,
              category: cleanProduct.category,
              seasonalCollection: cleanProduct.seasonalCollection,
              price: cleanProduct.price,
              stock: cleanProduct.stock,
              weightGrams: cleanProduct.weightGrams,
              fabric: cleanProduct.fabric,
              description: cleanProduct.description,
              imageUrl: cleanProduct.imageUrl,
              sizes: cleanProduct.sizes,
              colorName: cleanProduct.colorName,
              colorHex: cleanProduct.colorHex,
              featured: cleanProduct.featured,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }
        } catch (err) {
          handleFirestoreError(err, existing ? OperationType.UPDATE : OperationType.CREATE, path);
        }
      }

      setProducts((prev) =>
        existing ? prev.map((p) => (p.id === id ? cleanProduct : p)) : [cleanProduct, ...prev]
      );
      pushToast(
        existing ? 'Produk Diperbarui' : 'Produk Baru Ditambahkan',
        `${cleanProduct.name} kini tampil di etalase toko.`,
        'success'
      );
    },
    [firebaseUser, isOwnerAdmin, products, pushToast]
  );

  const deleteProduct = useCallback(
    async (productId: string) => {
      if (!isOwnerAdmin) {
        pushToast('Akses Ditolak', 'Hanya pemilik toko yang dapat menghapus produk.', 'info');
        return;
      }
      if (firebaseUser && firebaseUser.emailVerified) {
        const apiRes = await apiRequest<{ deleted: boolean }>(`/api/products/${productId}`, {
          method: 'DELETE',
        });
        if ('error' in apiRes && !apiRes.unavailable) {
          pushToast('Gagal Menghapus Produk', apiRes.error, 'info');
          return;
        }
        const path = `products/${productId}`;
        try {
          await deleteDoc(doc(db, 'products', productId));
        } catch (err) {
          handleFirestoreError(err, OperationType.DELETE, path);
        }
      }
      setProducts((prev) => prev.filter((p) => p.id !== productId));
      pushToast('Produk Dihapus', 'Produk berhasil dihapus dari etalase.', 'info');
    },
    [firebaseUser, isOwnerAdmin, pushToast]
  );

  const updateUserProfile = useCallback(
    async (displayName: string, pii: DecryptedPii) => {
      if (!firebaseUser) return;
      const cleanName = displayName.trim().slice(0, 80);
      const encrypted = await encryptSensitivePayload(pii, firebaseUser.uid);
      const updatedAt = new Date().toISOString();

      if (firebaseUser.emailVerified) {
        await apiRequest('/api/profile/pii', {
          method: 'PUT',
          body: {
            displayName: cleanName,
            whatsapp: pii.whatsapp,
            address: pii.address,
            postalCode: pii.postalCode,
            cityId: pii.cityId,
            notes: pii.notes,
          },
        });

        const pubPath = `users/${firebaseUser.uid}`;
        const piiPath = `users/${firebaseUser.uid}/private/pii`;
        try {
          const pubRef = doc(db, 'users', firebaseUser.uid);
          const pubSnap = await getDoc(pubRef);
          if (pubSnap.exists()) {
            await updateDoc(pubRef, {
              displayName: cleanName,
              photoUrl: (firebaseUser.photoURL || '').slice(0, 400),
              updatedAt: serverTimestamp(),
            });
          } else {
            await setDoc(pubRef, {
              uid: firebaseUser.uid,
              displayName: cleanName,
              photoUrl: (firebaseUser.photoURL || '').slice(0, 400),
              memberTier: 'Sakura Member',
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }
          await setDoc(doc(db, 'users', firebaseUser.uid, 'private', 'pii'), {
            uid: firebaseUser.uid,
            encryptedPayload: encrypted.ciphertext,
            encryptionIv: encrypted.salt ? `${encrypted.iv}.${encrypted.salt}` : encrypted.iv,
            encryptionAlgo: 'AES-256-GCM-V2',
            cityId: pii.cityId,
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.WRITE, `${pubPath} / ${piiPath}`);
        }
      }

      setProfile((prev) => ({
        ...prev,
        displayName: cleanName,
        pii,
        encryptedSnapshot: {
          ciphertext: encrypted.ciphertext,
          iv: encrypted.iv,
          algorithm: 'AES-256-GCM',
          updatedAt,
        },
      }));

      pushToast(
        'Profil Tersimpan',
        'Informasi pribadi dan alamat pengiriman Anda telah diperbarui dengan aman.',
        'success'
      );
    },
    [firebaseUser, pushToast]
  );

  const exportPersonalData = useCallback(async (): Promise<Record<string, unknown>> => {
    if (!firebaseUser) {
      throw new Error('Silakan masuk terlebih dahulu untuk mengekspor data pribadi.');
    }
    const apiRes = await apiRequest<Record<string, unknown>>('/api/privacy/export');
    if (apiRes.ok) {
      return apiRes.data;
    }
    return {
      exportedAt: new Date().toISOString(),
      regulation: 'UU No. 27 Tahun 2022 (Pelindungan Data Pribadi)',
      profile: {
        uid: profile.uid,
        displayName: profile.displayName,
        email: profile.email,
        memberTier: profile.memberTier,
        pii: profile.pii,
      },
      orders: orders.filter((o) => o.userId === firebaseUser.uid),
    };
  }, [firebaseUser, orders, profile]);

  const erasePersonalData = useCallback(async () => {
    if (!firebaseUser) return;
    await apiRequest('/api/privacy/erase', { method: 'DELETE' });
    if (firebaseUser.emailVerified) {
      try {
        await deleteDoc(doc(db, 'users', firebaseUser.uid, 'private', 'pii'));
      } catch {
        // Ignore if document does not exist
      }
    }
    setProfile((prev) => ({
      ...prev,
      pii: EMPTY_PII,
      encryptedSnapshot: undefined,
    }));
    pushToast(
      'Data Pribadi Dihapus',
      'Alamat dan nomor WhatsApp terenkripsi Anda telah dihapus sesuai hak subjek data UU PDP.',
      'info'
    );
  }, [firebaseUser, pushToast]);

  const sendChatMessage = useCallback(
    async (text: string, asSeller = false, targetThreadId?: string) => {
      const cleanText = text.trim().slice(0, 1000);
      if (!cleanText) return;
      if (asSeller && !isOwnerAdmin) return;

      const threadId = targetThreadId || `thread-${profile.uid}`;
      const nowIso = new Date().toISOString();
      const newMsg: ChatMessage = {
        id: `msg-${Date.now()}-${Math.floor(Math.random() * 999)}`,
        senderId: asSeller ? 'owner-koharu' : profile.uid,
        senderRole: asSeller ? 'seller' : 'buyer',
        senderName: asSeller ? 'Hana · Koharu Atelier' : profile.displayName || 'Pelanggan',
        text: cleanText,
        createdAt: nowIso,
      };

      if (firebaseUser && firebaseUser.emailVerified) {
        const threadRef = doc(db, 'chatThreads', threadId);
        try {
          const snap = await getDoc(threadRef);
          if (!snap.exists() && !asSeller) {
            await setDoc(threadRef, {
              userId: firebaseUser.uid,
              customerName: profile.displayName,
              lastMessage: cleanText.slice(0, 500),
              unreadByAdmin: true,
              unreadByUser: false,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          } else if (snap.exists()) {
            await updateDoc(threadRef, {
              lastMessage: cleanText.slice(0, 500),
              unreadByAdmin: !asSeller,
              unreadByUser: asSeller,
              updatedAt: serverTimestamp(),
            });
          }
          await setDoc(doc(db, 'chatThreads', threadId, 'messages', newMsg.id), {
            senderId: firebaseUser.uid,
            senderRole: asSeller ? 'seller' : 'buyer',
            senderName: newMsg.senderName,
            text: cleanText,
            createdAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.WRITE, `chatThreads/${threadId}/messages`);
        }
      }

      setChatThreads((prev) => {
        const exists = prev.some((t) => t.id === threadId);
        if (exists) {
          return prev.map((t) =>
            t.id === threadId
              ? {
                  ...t,
                  lastMessage: cleanText,
                  unreadByAdmin: !asSeller,
                  unreadByUser: asSeller,
                  updatedAt: nowIso,
                  messages: [...t.messages, newMsg],
                }
              : t
          );
        }
        return [
          {
            id: threadId,
            userId: profile.uid,
            customerName: profile.displayName,
            lastMessage: cleanText,
            unreadByAdmin: !asSeller,
            unreadByUser: asSeller,
            updatedAt: nowIso,
            messages: [newMsg],
          },
          ...prev,
        ];
      });
    },
    [firebaseUser, isOwnerAdmin, profile.displayName, profile.uid]
  );

  const value = useMemo<StoreContextValue>(
    () => ({
      activeView,
      setActiveView,
      selectedCatalogSeason,
      setSelectedCatalogSeason,
      openCatalog,
      isAdminPortalRoute,
      openHiddenAdminPortal,
      exitAdminPortal,
      authReady,
      firebaseUser,
      isOwnerAdmin,
      profile,
      products,
      cart,
      orders,
      chatThreads,
      selectedCourierFromCalc,
      setSelectedCourierFromCalc,
      isCartOpen,
      setIsCartOpen,
      isCheckoutOpen,
      setIsCheckoutOpen,
      isChatOpen,
      setIsChatOpen,
      selectedProduct,
      setSelectedProduct,
      wishlist,
      toggleWishlist,
      claimedVouchers,
      activeVoucherCode,
      claimVoucher,
      setActiveVoucherCode,
      toasts,
      dismissToast,
      signInCustomerWithGoogle,
      registerCustomerWithGoogle,
      signInAdminWithGoogle,
      signOutUser,
      addToCart,
      updateCartQuantity,
      removeFromCart,
      clearCart,
      placeOrder,
      updateOrderStatus,
      refundOrder,
      saveProduct,
      deleteProduct,
      updateUserProfile,
      exportPersonalData,
      erasePersonalData,
      sendChatMessage,
    }),
    [
      activeView,
      setActiveView,
      selectedCatalogSeason,
      setSelectedCatalogSeason,
      openCatalog,
      isAdminPortalRoute,
      openHiddenAdminPortal,
      exitAdminPortal,
      authReady,
      firebaseUser,
      isOwnerAdmin,
      profile,
      products,
      cart,
      orders,
      chatThreads,
      selectedCourierFromCalc,
      isCartOpen,
      isCheckoutOpen,
      isChatOpen,
      selectedProduct,
      setSelectedProduct,
      wishlist,
      toggleWishlist,
      claimedVouchers,
      activeVoucherCode,
      claimVoucher,
      setActiveVoucherCode,
      toasts,
      dismissToast,
      signInCustomerWithGoogle,
      registerCustomerWithGoogle,
      signInAdminWithGoogle,
      signOutUser,
      addToCart,
      updateCartQuantity,
      removeFromCart,
      clearCart,
      placeOrder,
      updateOrderStatus,
      refundOrder,
      saveProduct,
      deleteProduct,
      updateUserProfile,
      exportPersonalData,
      erasePersonalData,
      sendChatMessage,
    ]
  );

  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>;
}

export function useStore(): StoreContextValue {
  const ctx = useContext(StoreContext);
  if (!ctx) {
    throw new Error('useStore must be used inside StoreProvider');
  }
  return ctx;
}
