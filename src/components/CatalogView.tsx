import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Heart,
  PanelRightClose,
  PanelRightOpen,
  Plus,
  Search,
  ShoppingBag,
  X,
} from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { getProductModelImageUrl } from '../data/seedCatalog';
import type { Product, ProductCategory } from '../types/store';
import { formatRupiah } from '../utils/cartAndOrder';
import {
  filterCatalogProducts,
  normalizeSeasonalCollection,
  type SeasonalFilterValue,
} from '../utils/catalogFilter';
import {
  formatLookNumber,
  getSeasonEditorialCopy,
  getVisibleRunwayQueue,
  stepRunwayIndex,
} from '../utils/runwayDeck';
import { SakuraBlossomIcon } from './SakuraOrnaments';

const FAVORITES_STORAGE_KEY = 'koharu_favorites_v1';

const SEASON_TABS: {
  id: SeasonalFilterValue;
  label: string;
  kanji: string;
  dotColor: string;
}[] = [
  { id: 'Semua', label: 'RUNWAY SEMUA', kanji: '四季', dotColor: '#F3B4C4' },
  { id: 'Sakura Spring', label: 'SAKURA SPRING', kanji: '春', dotColor: '#F7A9BE' },
  { id: 'Autumn Kimono', label: 'AUTUMN KIMONO', kanji: '秋', dotColor: '#E1A08D' },
  { id: 'Summer Linen Look', label: 'SUMMER LINEN', kanji: '夏', dotColor: '#A9C8A6' },
];

const CATEGORY_LINKS: ('Semua' | ProductCategory)[] = [
  'Semua',
  'Outerwear',
  'Atasan',
  'Bawahan',
  'Dress',
  'Setelan',
];

const DEPTH_LAYERS = [
  { xPct: 22, yPct: 0, scale: 1, opacity: 1, blurPx: 0, zIndex: 4 },
  { xPct: -18, yPct: -5, scale: 0.78, opacity: 0.9, blurPx: 0.9, zIndex: 3 },
  { xPct: -50, yPct: -9, scale: 0.62, opacity: 0.6, blurPx: 2.4, zIndex: 2 },
  { xPct: -76, yPct: -12, scale: 0.5, opacity: 0.28, blurPx: 4.5, zIndex: 1 },
];

const MOBILE_DEPTH_LAYERS = [
  { xPct: 14, yPct: 0, scale: 1, opacity: 1, blurPx: 0, zIndex: 4 },
  { xPct: -22, yPct: -5, scale: 0.78, opacity: 0.82, blurPx: 1.2, zIndex: 3 },
  { xPct: -50, yPct: -9, scale: 0.62, opacity: 0.45, blurPx: 2.8, zIndex: 2 },
  { xPct: -72, yPct: -12, scale: 0.5, opacity: 0.2, blurPx: 4.5, zIndex: 1 },
];

function EditorialImage({
  src,
  alt,
  className,
  priority = false,
}: {
  src: string;
  alt: string;
  className?: string;
  priority?: boolean;
}) {
  const [failed, setFailed] = useState(false);

  if (failed || !src) {
    return (
      <div className="w-full h-full flex flex-col items-center justify-center bg-gradient-to-br from-[#FDF2F4] to-[#F6E4E9] p-6 text-center">
        <SakuraBlossomIcon className="w-8 h-8 text-[#D86B86] mb-2" />
        <span className="font-display text-sm text-[#6E5D63]">{alt}</span>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      loading={priority ? 'eager' : 'lazy'}
      decoding="async"
      fetchPriority={priority ? 'high' : undefined}
      onError={() => setFailed(true)}
      className={className}
    />
  );
}

export function CatalogView() {
  const {
    products,
    cart,
    setIsCartOpen,
    setSelectedProduct,
    addToCart,
    setActiveView,
    selectedCatalogSeason,
    setSelectedCatalogSeason,
  } = useStore();

  const totalCartItems = cart.reduce((sum, item) => sum + item.quantity, 0);

  const [selectedCategory, setSelectedCategory] = useState<'Semua' | ProductCategory>('Semua');
  const [searchQuery, setSearchQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [onlyFavorites, setOnlyFavorites] = useState(false);
  const [mobileRailOpen, setMobileRailOpen] = useState(false);
  const [islandPinned, setIslandPinned] = useState(false);
  const [islandHovered, setIslandHovered] = useState(false);
  const islandExpanded = islandPinned || islandHovered;
  const [activeLookIndex, setActiveLookIndex] = useState(0);
  const [favoriteIds, setFavoriteIds] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem(FAVORITES_STORAGE_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed.map(String) : [];
    } catch {
      return [];
    }
  });

  const railContainerRef = useRef<HTMLElement | null>(null);
  const railItemRefs = useRef<Record<string, HTMLElement | null>>({});

  useEffect(() => {
    try {
      localStorage.setItem(FAVORITES_STORAGE_KEY, JSON.stringify(favoriteIds));
    } catch {
      // ignore storage errors
    }
  }, [favoriteIds]);

  const filteredProducts = useMemo(() => {
    const base = filterCatalogProducts(products, {
      season: selectedCatalogSeason,
      category: selectedCategory,
      query: searchQuery,
    });
    return onlyFavorites ? base.filter((p) => favoriteIds.includes(p.id)) : base;
  }, [products, selectedCatalogSeason, selectedCategory, searchQuery, onlyFavorites, favoriteIds]);

  // Keep activeLookIndex valid whenever filters change
  useEffect(() => {
    setActiveLookIndex(0);
  }, [selectedCatalogSeason, selectedCategory, searchQuery, onlyFavorites]);

  const safeLookIndex =
    filteredProducts.length > 0 ? Math.min(activeLookIndex, filteredProducts.length - 1) : 0;
  const activeProduct = filteredProducts[safeLookIndex] ?? null;

  const visibleRunwayQueue = useMemo(
    () => getVisibleRunwayQueue(filteredProducts, safeLookIndex, 4),
    [filteredProducts, safeLookIndex]
  );

  const editorialCopy = useMemo(
    () => getSeasonEditorialCopy(selectedCatalogSeason),
    [selectedCatalogSeason]
  );

  const goStep = useCallback(
    (delta: number) => {
      setActiveLookIndex((prev) => stepRunwayIndex(prev, delta, filteredProducts.length));
    },
    [filteredProducts.length]
  );

  // Keyboard ArrowLeft / ArrowRight navigation + Escape to close overlays
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (mobileRailOpen) {
          setMobileRailOpen(false);
          return;
        }
        if (islandExpanded) {
          setIslandPinned(false);
          setIslandHovered(false);
          return;
        }
      }
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (e.key === 'ArrowRight') {
        e.preventDefault();
        goStep(1);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        goStep(-1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [goStep, mobileRailOpen, islandExpanded]);

  // Smoothly scroll ONLY the right-rail container when visible so the page viewport stays rock-steady
  useEffect(() => {
    if (!activeProduct || (window.innerWidth < 1024 && !mobileRailOpen)) return;
    const container = railContainerRef.current;
    const node = railItemRefs.current[activeProduct.id];
    if (!container || !node) return;

    const itemTop = node.offsetTop;
    const itemBottom = itemTop + node.offsetHeight;
    const viewTop = container.scrollTop;
    const viewBottom = viewTop + container.clientHeight;

    if (itemTop < viewTop) {
      container.scrollTo({ top: itemTop, behavior: 'smooth' });
    } else if (itemBottom > viewBottom) {
      container.scrollTo({ top: itemBottom - container.clientHeight, behavior: 'smooth' });
    }
  }, [activeProduct, mobileRailOpen]);

  const toggleFavorite = (e: React.MouseEvent, productId: string) => {
    e.stopPropagation();
    setFavoriteIds((prev) =>
      prev.includes(productId) ? prev.filter((id) => id !== productId) : [...prev, productId]
    );
  };

  const handleQuickAdd = (e: React.MouseEvent, product: Product) => {
    e.stopPropagation();
    if (product.stock === 0) return;
    addToCart(product, product.sizes[0] || 'M', 1);
  };

  const resetAllFilters = () => {
    setSelectedCatalogSeason('Semua');
    setSelectedCategory('Semua');
    setSearchQuery('');
    setOnlyFavorites(false);
    setSearchOpen(false);
  };

  return (
    <div
      id="katalog-koleksi"
      className="h-dvh w-full bg-white text-[#2D2226] flex flex-col overflow-hidden"
    >
      {/* Single-Row Editorial Catalog Header: Back | Clothing Categories | Search, Wishlist & Cart */}
      <div className="sticky top-0 z-30 shrink-0 w-full bg-white/95 backdrop-blur-sm border-b border-[#EFE0E4]">
        <div className="w-full px-4 sm:px-6 lg:px-10 py-3.5 flex items-center justify-between gap-3 sm:gap-5">
          <button
            type="button"
            onClick={() => {
              setActiveView('store');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            className="inline-flex items-center gap-1.5 text-[11px] font-medium tracking-[0.14em] uppercase text-[#6E5D63] hover:text-[#2D2226] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">Beranda</span>
          </button>

          {/* Clothing Category Options moved up into the primary header row */}
          <div
            role="tablist"
            aria-label="Filter kategori pakaian"
            className="flex items-center gap-3.5 sm:gap-4 md:gap-5 lg:gap-7 overflow-x-auto scrollbar-thin-subtle py-0.5 min-w-0"
          >
            {CATEGORY_LINKS.map((category) => {
              const active = selectedCategory === category;
              return (
                <button
                  key={category}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setSelectedCategory(category)}
                  className={`relative py-0.5 text-[10.5px] sm:text-[11px] tracking-[0.18em] uppercase transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? 'font-bold text-[#2D2226]'
                      : 'font-medium text-[#8E7F84] hover:text-[#2D2226]'
                  }`}
                >
                  {category}
                  {active && (
                    <span
                      aria-hidden="true"
                      className="absolute inset-x-0 -bottom-[2px] h-[1.5px] bg-[#2D2226]"
                    />
                  )}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {searchOpen ? (
              <div className="relative flex items-center">
                <Search
                  className="w-3.5 h-3.5 text-[#8E7F84] absolute left-2.5 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Cari busana..."
                  aria-label="Cari produk di katalog"
                  autoFocus
                  className="w-36 sm:w-48 pl-8 pr-7 py-1 text-xs bg-[#FFFBF9] border border-[#E6D5DA] rounded-lg text-[#2D2226] placeholder:text-[#A89A9F] focus:outline-none focus:border-[#2D2226]"
                />
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setSearchOpen(false);
                  }}
                  aria-label="Tutup pencarian katalog"
                  className="absolute right-1.5 p-0.5 text-[#8E7F84] hover:text-[#2D2226] cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setSearchOpen(true)}
                aria-label="Cari produk di katalog"
                className="p-1.5 text-[#2D2226] hover:text-[#A63F5B] transition-colors cursor-pointer"
              >
                <Search className="w-4 h-4" aria-hidden="true" />
              </button>
            )}

            <button
              type="button"
              onClick={() => setOnlyFavorites((prev) => !prev)}
              aria-pressed={onlyFavorites}
              aria-label={`Filter favorit (${favoriteIds.length})`}
              className={`inline-flex items-center gap-1 p-1.5 text-xs transition-colors cursor-pointer ${
                onlyFavorites ? 'text-[#A63F5B]' : 'text-[#2D2226] hover:text-[#A63F5B]'
              }`}
            >
              <Heart
                className={`w-4 h-4 ${onlyFavorites ? 'fill-[#A63F5B]' : ''}`}
                aria-hidden="true"
              />
              {favoriteIds.length > 0 && (
                <span className="font-mono text-[11px] tabular-nums">{favoriteIds.length}</span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setIsCartOpen(true)}
              aria-label={`Buka keranjang belanja, ${totalCartItems} item`}
              className="inline-flex items-center gap-1.5 pl-1.5 pr-1 py-1 text-[11px] font-medium tracking-[0.14em] uppercase text-[#2D2226] hover:text-[#A63F5B] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <ShoppingBag className="w-4 h-4 stroke-[1.7]" aria-hidden="true" />
              <span className="hidden sm:inline">Keranjang</span>
              <span className="font-mono text-[11px] tabular-nums">({totalCartItems})</span>
            </button>
          </div>
        </div>
      </div>

      {/* Middle-Left Dynamic Island: Morphing Seasonal Collection Selector */}
      <motion.div
        layout
        data-testid="season-dynamic-island"
        onMouseEnter={() => {
          if (window.matchMedia('(hover: hover)').matches) {
            setIslandHovered(true);
          }
        }}
        onMouseLeave={() => setIslandHovered(false)}
        transition={{ type: 'spring', stiffness: 420, damping: 32 }}
        className={`fixed left-3 sm:left-5 top-1/2 -translate-y-1/2 z-30 bg-[#1D1619]/92 backdrop-blur-xl text-white border border-white/12 shadow-[0_16px_42px_rgba(29,22,25,0.28)] overflow-hidden ${
          islandExpanded ? 'rounded-[24px] p-2 w-[198px]' : 'rounded-full p-1.5 w-[46px]'
        }`}
      >
        {/* Dynamic Island Header / Toggle Handle */}
        <button
          type="button"
          data-testid="toggle-season-island"
          onClick={() => {
            if (islandExpanded) {
              setIslandPinned(false);
              setIslandHovered(false);
            } else {
              setIslandPinned(true);
            }
          }}
          aria-expanded={islandExpanded}
          aria-label={islandExpanded ? 'Ringkas pemilih musim' : 'Perluas pemilih musim'}
          className={`w-full flex items-center cursor-pointer transition-colors hover:text-[#F6C5D2] ${
            islandExpanded ? 'justify-between px-2 pt-0.5 pb-2 mb-1 border-b border-white/10' : 'justify-center py-1 mb-1'
          }`}
        >
          <span className="inline-flex items-center gap-1.5 min-w-0">
            <SakuraBlossomIcon className="w-3.5 h-3.5 text-[#F4A7BB] shrink-0" />
            {islandExpanded && (
              <span className="text-[9.5px] font-semibold tracking-[0.2em] uppercase text-white/75 truncate">
                Koleksi Musim
              </span>
            )}
          </span>
          {islandExpanded && (
            <X className="w-3 h-3 text-white/55 hover:text-white shrink-0" aria-hidden="true" />
          )}
        </button>

        {/* Seasonal Tabs inside Dynamic Island */}
        <div
          role="tablist"
          aria-label="Filter koleksi musiman"
          aria-orientation="vertical"
          className="flex flex-col gap-1"
        >
          {SEASON_TABS.map((tab) => {
            const active = selectedCatalogSeason === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                aria-label={tab.label}
                title={tab.label}
                onClick={() => {
                  setSelectedCatalogSeason(tab.id);
                  if (window.innerWidth < 1024) {
                    setIslandPinned(false);
                    setIslandHovered(false);
                  }
                }}
                className={`relative flex items-center transition-all cursor-pointer ${
                  islandExpanded
                    ? 'w-full justify-between px-2.5 py-2 rounded-2xl text-left gap-2'
                    : 'w-8 h-8 mx-auto justify-center rounded-full'
                } ${
                  active
                    ? 'bg-white text-[#1D1619] shadow-sm'
                    : 'text-white/75 hover:bg-white/10 hover:text-white'
                }`}
              >
                <span className="inline-flex items-center gap-2 min-w-0">
                  <span
                    className={`font-display text-[11px] leading-none shrink-0 ${
                      active ? 'font-bold text-[#A63F5B]' : 'font-medium text-white/85'
                    }`}
                  >
                    {tab.kanji}
                  </span>
                  {islandExpanded && (
                    <span className="text-[10px] font-semibold tracking-[0.14em] uppercase truncate">
                      {tab.label}
                    </span>
                  )}
                </span>

                {islandExpanded && (
                  <span
                    aria-hidden="true"
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{ backgroundColor: active ? '#A63F5B' : tab.dotColor }}
                  />
                )}
              </button>
            );
          })}
        </div>
      </motion.div>

      {/* Empty State */}
      {filteredProducts.length === 0 || !activeProduct ? (
        <div className="flex-1 max-w-[1200px] mx-auto px-4 sm:px-6 py-24 flex flex-col items-center justify-center text-center space-y-4">
          <SakuraBlossomIcon className="w-8 h-8 text-[#D86B86] mx-auto" />
          <h1 className="font-display text-2xl font-semibold text-[#2D2226]">
            Belum ada busana yang cocok
          </h1>
          <p className="text-sm text-[#6E5D63] max-w-md mx-auto">
            {onlyFavorites
              ? 'Anda belum menandai busana favorit pada pilihan filter ini.'
              : 'Coba ubah musim, kategori, atau kata kunci pencarian untuk melihat koleksi kami.'}
          </p>
          <button
            type="button"
            onClick={resetAllFilters}
            className="px-5 py-2.5 text-xs font-semibold tracking-[0.14em] uppercase text-white bg-[#2D2226] hover:bg-[#A63F5B] rounded-lg transition-colors cursor-pointer"
          >
            Tampilkan Semua Koleksi
          </button>
        </div>
      ) : (
        /* Signature Full-Bleed Runway Lookbook + Compact Right Product Rail (collapsible sidebar on tablet & mobile) */
        <div className="relative flex w-full flex-1 min-h-0 overflow-hidden">
          {/* LEFT STAGE: Luminous Studio Runway Depth Lookbook */}
          <section
            aria-label="Tampilan Runway Lookbook Koharu Atelier"
            className="flex-1 min-w-0 h-full isolate relative z-0 overflow-hidden bg-gradient-to-br from-[#FBF7F9] via-[#F7EFF2] to-[#F3E9EE] flex flex-col justify-between px-5 sm:px-8 lg:px-12 py-5 sm:py-8 lg:py-9"
          >
            {/* Subtle left studio mist fade for receding depth looks */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-0 left-0 w-24 sm:w-44 bg-gradient-to-r from-[#FAF4F6] via-[#FAF4F6]/65 to-transparent z-[5]"
            />

            {/* Top Row: Editorial Season Heading & Story + Tablet/Mobile Sidebar Show/Hide Toggle */}
            <div className="relative lg:absolute lg:top-10 lg:left-12 z-10 flex items-start justify-between gap-3">
              <div className="max-w-[260px] sm:max-w-[380px] space-y-1.5 sm:space-y-2 pointer-events-none">
                <h1 className="font-sans text-sm sm:text-lg lg:text-xl font-medium tracking-[0.2em] sm:tracking-[0.22em] uppercase text-[#2D2226] leading-snug">
                  {editorialCopy.heading}
                </h1>
                <p className="text-[11px] sm:text-xs text-[#6E5D63] leading-relaxed max-w-[310px]">
                  {editorialCopy.description}
                </p>
              </div>

              {/* Tablet & Mobile (< lg) Toggle Button to Show/Hide Right Product Sidebar */}
              <button
                type="button"
                data-testid="toggle-catalog-sidebar"
                onClick={() => setMobileRailOpen((prev) => !prev)}
                aria-expanded={mobileRailOpen}
                aria-controls="catalog-product-sidebar"
                aria-label={
                  mobileRailOpen ? 'Sembunyikan sidebar daftar busana' : 'Tampilkan sidebar daftar busana'
                }
                className="lg:hidden inline-flex items-center gap-1.5 px-3 py-2 rounded-full bg-white/92 hover:bg-white border border-[#E7D8DD] shadow-[0_6px_18px_rgba(45,34,38,0.06)] text-[10px] sm:text-[11px] font-semibold tracking-[0.14em] uppercase text-[#2D2226] hover:text-[#A63F5B] transition-colors shrink-0 cursor-pointer"
              >
                {mobileRailOpen ? (
                  <PanelRightClose className="w-3.5 h-3.5" aria-hidden="true" />
                ) : (
                  <PanelRightOpen className="w-3.5 h-3.5" aria-hidden="true" />
                )}
                <span>Busana</span>
                <span className="font-mono text-[10px] text-[#8E7F84] tabular-nums">
                  ({filteredProducts.length})
                </span>
              </button>
            </div>

            {/* Full-Stage Frameless Runway Model Deck (spans entire stage height for large commanding editorial presence) */}
            <div className="pointer-events-none absolute inset-0 flex items-end justify-center pb-[96px] sm:pb-5 lg:pb-6">
              {/* Render farthest -> nearest so stacking order is deterministic */}
              {[...visibleRunwayQueue].reverse().map(({ item, index, depth }) => {
                const isFocal = depth === 0;
                const desktopLayer = DEPTH_LAYERS[depth] ?? DEPTH_LAYERS[3];

                return (
                  <motion.button
                    key={item.id}
                    type="button"
                    data-testid={isFocal ? 'runway-focal-look' : `runway-bg-look-${depth}`}
                    onClick={() => {
                      if (isFocal) {
                        setSelectedProduct(item);
                      } else {
                        setActiveLookIndex(index);
                      }
                    }}
                    aria-label={
                      isFocal
                        ? `Lihat detail ${item.name} — Look ${formatLookNumber(index)}`
                        : `Tampilkan Look ${formatLookNumber(index)}: ${item.name}`
                    }
                    initial={false}
                    animate={{
                      x: `${desktopLayer.xPct}%`,
                      y: `${desktopLayer.yPct}%`,
                      scale: desktopLayer.scale,
                      opacity: desktopLayer.opacity,
                    }}
                    transition={{ duration: 0.48, ease: [0.16, 1, 0.3, 1] }}
                    style={{
                      zIndex: desktopLayer.zIndex,
                      filter: desktopLayer.blurPx > 0 ? `blur(${desktopLayer.blurPx}px)` : 'none',
                    }}
                    className="pointer-events-auto hidden sm:flex flex-col items-center justify-end absolute bottom-3 sm:bottom-4 lg:bottom-5 h-[93%] lg:h-[96%] max-h-[900px] aspect-[3/4] bg-transparent border-0 p-0 origin-bottom focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#A63F5B] cursor-pointer group"
                  >
                    {/* Soft studio floor contact shadow directly beneath model feet */}
                    <span
                      aria-hidden="true"
                      className={`pointer-events-none absolute bottom-[3.2%] left-1/2 -translate-x-1/2 rounded-full blur-md transition-opacity ${
                        isFocal
                          ? 'w-[34%] h-3.5 bg-[#2D2226]/20'
                          : 'w-[30%] h-2.5 bg-[#2D2226]/12'
                      }`}
                    />
                    <EditorialImage
                      src={getProductModelImageUrl(item)}
                      alt={`Model mengenakan ${item.name}`}
                      priority={isFocal}
                      className={`relative w-full h-full object-contain object-bottom select-none transition-transform duration-300 ${
                        isFocal
                          ? 'drop-shadow-[0_14px_24px_rgba(45,34,38,0.10)] group-hover:scale-[1.015]'
                          : 'group-hover:scale-[1.02]'
                      }`}
                    />
                  </motion.button>
                );
              })}

              {/* Mobile-tuned Large Frameless Runway Model Deck (< sm) */}
              {[...visibleRunwayQueue].reverse().map(({ item, index, depth }) => {
                const isFocal = depth === 0;
                const mobileLayer = MOBILE_DEPTH_LAYERS[depth] ?? MOBILE_DEPTH_LAYERS[3];

                return (
                  <motion.button
                    key={`m-${item.id}`}
                    type="button"
                    onClick={() => {
                      if (isFocal) {
                        setSelectedProduct(item);
                      } else {
                        setActiveLookIndex(index);
                      }
                    }}
                    aria-label={
                      isFocal
                        ? `Lihat detail ${item.name} — Look ${formatLookNumber(index)}`
                        : `Tampilkan Look ${formatLookNumber(index)}: ${item.name}`
                    }
                    initial={false}
                    animate={{
                      x: `${mobileLayer.xPct}%`,
                      y: `${mobileLayer.yPct}%`,
                      scale: mobileLayer.scale,
                      opacity: mobileLayer.opacity,
                    }}
                    transition={{ duration: 0.42, ease: [0.16, 1, 0.3, 1] }}
                    style={{
                      zIndex: mobileLayer.zIndex,
                      filter: mobileLayer.blurPx > 0 ? `blur(${mobileLayer.blurPx}px)` : 'none',
                    }}
                    className="pointer-events-auto sm:hidden flex flex-col items-center justify-end absolute bottom-[92px] h-[74%] max-h-[590px] aspect-[3/4] bg-transparent border-0 p-0 origin-bottom cursor-pointer"
                  >
                    <span
                      aria-hidden="true"
                      className={`pointer-events-none absolute bottom-[3.2%] left-1/2 -translate-x-1/2 rounded-full blur-md ${
                        isFocal
                          ? 'w-[34%] h-3 bg-[#2D2226]/20'
                          : 'w-[28%] h-2 bg-[#2D2226]/12'
                      }`}
                    />
                    <EditorialImage
                      src={getProductModelImageUrl(item)}
                      alt={`Model mengenakan ${item.name}`}
                      priority={isFocal}
                      className={`relative w-full h-full object-contain object-bottom select-none ${
                        isFocal ? 'drop-shadow-[0_12px_20px_rgba(45,34,38,0.10)]' : ''
                      }`}
                    />
                  </motion.button>
                );
              })}
            </div>

            {/* Bottom Row: LOOK XX + Product Name + BELANJA TAMPILAN INI (left) & Prev/Next controls (right) */}
            <div className="relative z-10 shrink-0 mt-auto flex items-end justify-between gap-4 pt-2">
              <div className="space-y-1">
                <div className="flex items-baseline gap-2.5">
                  <p
                    data-testid="runway-look-number"
                    className="font-sans text-xl sm:text-2xl lg:text-[26px] font-semibold tracking-[0.2em] uppercase text-[#2D2226] tabular-nums"
                  >
                    LOOK {formatLookNumber(safeLookIndex)}
                  </p>
                  <span className="font-mono text-xs text-[#8E7F84] tabular-nums">
                    / {formatLookNumber(filteredProducts.length - 1)}
                  </span>
                </div>

                <p className="text-xs sm:text-[13px] font-medium text-[#4A3B40] truncate max-w-[240px] sm:max-w-[340px]">
                  {activeProduct.name}
                  <span className="hidden sm:inline text-[#8E7F84] font-normal">
                    {' '}
                    · {normalizeSeasonalCollection(activeProduct.seasonalCollection, activeProduct.category)}
                  </span>
                </p>

                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-0.5">
                  <button
                    type="button"
                    onClick={() => setSelectedProduct(activeProduct)}
                    className="text-[11px] font-semibold tracking-[0.16em] uppercase text-[#2D2226] underline underline-offset-4 decoration-[#2D2226]/70 hover:text-[#A63F5B] hover:decoration-[#A63F5B] transition-colors cursor-pointer"
                  >
                    BELANJA TAMPILAN INI
                  </button>
                  <span className="hidden sm:inline text-xs font-mono text-[#6E5D63] tabular-nums">
                    {formatRupiah(activeProduct.price)}
                  </span>
                </div>
              </div>

              {filteredProducts.length > 1 && (
                <div className="flex items-center gap-1.5 mb-14 lg:mb-0">
                  <button
                    type="button"
                    onClick={() => goStep(-1)}
                    aria-label="Look sebelumnya"
                    className="w-10 h-10 rounded-full bg-white/85 hover:bg-white border border-[#E7D8DD] text-[#2D2226] hover:text-[#A63F5B] inline-flex items-center justify-center transition-colors cursor-pointer"
                  >
                    <ChevronLeft className="w-4 h-4" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => goStep(1)}
                    aria-label="Look berikutnya"
                    className="w-10 h-10 rounded-full bg-white/85 hover:bg-white border border-[#E7D8DD] text-[#2D2226] hover:text-[#A63F5B] inline-flex items-center justify-center transition-colors cursor-pointer"
                  >
                    <ChevronRight className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>
              )}
            </div>
          </section>

          {/* Tablet & Mobile Backdrop for Slide-Over Product Sidebar */}
          {mobileRailOpen && (
            <button
              type="button"
              aria-label="Tutup latar belakang sidebar daftar busana"
              onClick={() => setMobileRailOpen(false)}
              className="lg:hidden fixed inset-0 z-[44] bg-[#2D2226]/22 backdrop-blur-[1px] cursor-pointer"
            />
          )}

          {/* RIGHT RAIL: Slim Editorial Product Rail on Desktop (244–262px) & Collapsible Slide-Over Sidebar on Tablet/Mobile */}
          <aside
            id="catalog-product-sidebar"
            ref={railContainerRef}
            aria-label="Daftar produk katalog"
            className={`fixed lg:static inset-y-0 right-0 z-[45] lg:z-auto w-[256px] sm:w-[272px] lg:w-[244px] xl:w-[262px] shrink-0 h-full bg-white border-l border-[#EFE0E4] overflow-y-auto scrollbar-thin-subtle divide-y divide-[#EFE0E4] shadow-[-16px_0_40px_rgba(45,34,38,0.12)] lg:shadow-none transition-transform duration-300 ease-out ${
              mobileRailOpen
                ? 'translate-x-0 pointer-events-auto'
                : 'translate-x-full lg:translate-x-0 pointer-events-none lg:pointer-events-auto'
            }`}
          >
            {/* Tablet & Mobile Sticky Sidebar Header with Hide Control */}
            <div className="lg:hidden sticky top-0 z-10 bg-white/95 backdrop-blur-sm px-4 py-3 flex items-center justify-between gap-2">
              <span className="font-sans text-[10px] font-semibold tracking-[0.18em] uppercase text-[#2D2226]">
                Daftar Busana ({filteredProducts.length})
              </span>
              <button
                type="button"
                data-testid="close-catalog-sidebar"
                onClick={() => setMobileRailOpen(false)}
                aria-label="Sembunyikan sidebar daftar busana"
                className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[10px] font-semibold tracking-[0.12em] uppercase text-[#6E5D63] hover:text-[#A63F5B] hover:bg-[#FDF2F4] transition-colors cursor-pointer"
              >
                <PanelRightClose className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Tutup</span>
              </button>
            </div>

            {filteredProducts.map((product, index) => {
              const isSelected = index === safeLookIndex;
              const isFav = favoriteIds.includes(product.id);

              return (
                <article
                  key={product.id}
                  ref={(el) => {
                    railItemRefs.current[product.id] = el;
                  }}
                  onClick={() => setActiveLookIndex(index)}
                  className={`group relative px-4 py-4 flex flex-col justify-between gap-3 transition-colors cursor-pointer ${
                    isSelected ? 'bg-[#FFF9FA]' : 'bg-white hover:bg-[#FFFDFD]'
                  }`}
                >
                  {/* Subtle active vertical accent marker on the left edge */}
                  {isSelected && (
                    <span
                      aria-hidden="true"
                      className="absolute inset-y-0 left-0 w-[2.5px] bg-[#A63F5B]"
                    />
                  )}

                  {/* Top Row: Heart Wishlist Icon + Look Badge */}
                  <div className="flex items-center justify-between">
                    <button
                      type="button"
                      onClick={(e) => toggleFavorite(e, product.id)}
                      aria-pressed={isFav}
                      aria-label={
                        isFav
                          ? `Hapus ${product.name} dari favorit`
                          : `Simpan ${product.name} ke favorit`
                      }
                      className="w-7 h-7 -ml-1 inline-flex items-center justify-center text-[#2D2226] hover:text-[#A63F5B] transition-colors cursor-pointer"
                    >
                      <Heart
                        className={`w-3.5 h-3.5 transition-transform active:scale-90 ${
                          isFav ? 'fill-[#A63F5B] text-[#A63F5B]' : 'stroke-[1.6]'
                        }`}
                        aria-hidden="true"
                      />
                    </button>

                    <span className="font-mono text-[9.5px] tracking-[0.14em] uppercase text-[#A89A9F] tabular-nums">
                      LOOK {formatLookNumber(index)}
                    </span>
                  </div>

                  {/* Centered Clean Studio Product Visual */}
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      if (isSelected) {
                        setSelectedProduct(product);
                      } else {
                        setActiveLookIndex(index);
                      }
                    }}
                    aria-label={`Lihat detail ${product.name}`}
                    className="w-full aspect-[4/3] rounded-lg overflow-hidden bg-[#FAF4F6] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#A63F5B] cursor-pointer"
                  >
                    <EditorialImage
                      src={product.imageUrl}
                      alt={product.name}
                      className="w-full h-full object-cover object-center group-hover:scale-[1.03] transition-transform duration-300"
                    />
                  </button>

                  {/* Bottom Row: Uppercase Name + Price (left) | Minimal '+' Quick Add (right) */}
                  <div className="flex items-end justify-between gap-2 pt-0.5">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedProduct(product);
                      }}
                      className="text-left min-w-0 flex-1 cursor-pointer group/title"
                    >
                      <h2 className="font-sans text-[10.5px] font-semibold tracking-[0.09em] uppercase text-[#2D2226] group-hover/title:text-[#A63F5B] transition-colors leading-snug line-clamp-2">
                        {product.name}
                      </h2>
                      <p className="font-mono text-[11px] text-[#6E5D63] mt-0.5 tabular-nums">
                        {formatRupiah(product.price)}
                      </p>
                    </button>

                    <button
                      type="button"
                      disabled={product.stock === 0}
                      onClick={(e) => handleQuickAdd(e, product)}
                      aria-label={`Tambah ${product.name} ke keranjang`}
                      title={product.stock === 0 ? 'Stok habis' : 'Tambah ke keranjang'}
                      className="w-8 h-8 -mr-1 inline-flex items-center justify-center text-[#2D2226] hover:text-[#A63F5B] hover:bg-[#FDF2F4] disabled:opacity-35 rounded-full transition-colors shrink-0 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5 stroke-[1.8]" aria-hidden="true" />
                    </button>
                  </div>
                </article>
              );
            })}
          </aside>
        </div>
      )}
    </div>
  );
}
