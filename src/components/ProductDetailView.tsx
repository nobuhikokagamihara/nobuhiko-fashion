import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Award,
  Check,
  ChevronDown,
  ChevronUp,
  CreditCard,
  Heart,
  Link2,
  MessageCircle,
  Minus,
  Plus,
  RefreshCw,
  Share2,
  Truck,
} from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { getProductModelImageUrl } from '../data/seedCatalog';
import { formatRupiah } from '../utils/cartAndOrder';
import { normalizeSeasonalCollection } from '../utils/catalogFilter';
import { SakuraBlossomIcon } from './SakuraOrnaments';

type GallerySlideKey = 'model' | 'garment' | 'detail';
type AccordionKey = 'description' | 'brand' | 'shipping';

function buildProductSku(id: string, slug: string): string {
  const source = `${slug || id}`.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
  let hash = 1004;
  for (let i = 0; i < source.length; i += 1) {
    hash = (hash * 31 + source.charCodeAt(i)) % 900000;
  }
  const numeric = String(100000 + hash).slice(0, 6);
  return `KA-${numeric}`;
}

export function ProductDetailView() {
  const {
    products,
    selectedProduct,
    setSelectedProduct,
    wishlist,
    toggleWishlist,
    addToCart,
    setIsCartOpen,
    setIsChatOpen,
    setActiveView,
    openCatalog,
  } = useStore();

  const product = useMemo(() => {
    if (!selectedProduct) return products[0] ?? null;
    return products.find((p) => p.id === selectedProduct.id) ?? selectedProduct;
  }, [products, selectedProduct]);

  const modelImageUrl = product ? getProductModelImageUrl(product) : '';
  const hasDistinctModelView = Boolean(product && modelImageUrl && modelImageUrl !== product.imageUrl);

  const [selectedSize, setSelectedSize] = useState<string>(() => product?.sizes[0] || 'M');
  const [qty, setQty] = useState(1);
  const [activeSlide, setActiveSlide] = useState<GallerySlideKey>(() =>
    hasDistinctModelView ? 'model' : 'garment'
  );
  const [openAccordions, setOpenAccordions] = useState<Record<AccordionKey, boolean>>({
    description: true,
    brand: false,
    shipping: false,
  });
  const [copiedLink, setCopiedLink] = useState(false);

  useEffect(() => {
    if (product) {
      setSelectedSize(product.sizes[0] || 'M');
      setQty(1);
      const nextModel = getProductModelImageUrl(product);
      setActiveSlide(nextModel && nextModel !== product.imageUrl ? 'model' : 'garment');
      setOpenAccordions({
        description: true,
        brand: false,
        shipping: false,
      });
      setCopiedLink(false);
    }
  }, [product?.id]);

  const relatedProducts = useMemo(() => {
    if (!product) return [];
    const currentSeason = normalizeSeasonalCollection(
      product.seasonalCollection,
      product.category
    );
    const others = products.filter((item) => item.id !== product.id);
    const sameSeason = others.filter(
      (item) => normalizeSeasonalCollection(item.seasonalCollection, item.category) === currentSeason
    );
    const rest = others.filter((item) => !sameSeason.includes(item));
    return [...sameSeason, ...rest].slice(0, 4);
  }, [products, product]);

  if (!product) {
    return (
      <div className="max-w-[1060px] mx-auto px-5 sm:px-8 py-24 text-center space-y-4 bg-white">
        <SakuraBlossomIcon className="w-7 h-7 text-[#9E5367] mx-auto" />
        <h1 className="font-display text-2xl font-medium text-[#2D2226]">
          Busana tidak ditemukan
        </h1>
        <p className="text-sm text-[#7A6B70]">
          Silakan kembali ke katalog untuk melihat koleksi Koharu Atelier lainnya.
        </p>
        <button
          type="button"
          onClick={() => openCatalog('Semua')}
          className="px-6 py-3 text-xs font-medium tracking-[0.08em] text-white bg-[#9E5367] hover:bg-[#864053] rounded-[2px] transition-colors cursor-pointer"
        >
          Kembali ke Katalog
        </button>
      </div>
    );
  }

  const seasonLabel = normalizeSeasonalCollection(product.seasonalCollection, product.category);
  const skuCode = buildProductSku(product.id, product.slug);
  const isWishlisted = wishlist.includes(product.id);

  const slides: { key: GallerySlideKey; label: string }[] = hasDistinctModelView
    ? [
        { key: 'model', label: 'Dipakai Model' },
        { key: 'garment', label: 'Foto Busana' },
        { key: 'detail', label: 'Detail Tekstur' },
      ]
    : [
        { key: 'garment', label: 'Foto Busana' },
        { key: 'detail', label: 'Detail Tekstur' },
      ];

  const toggleAccordion = (key: AccordionKey) => {
    setOpenAccordions((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const handleAddToCart = () => {
    if (product.stock === 0) return;
    addToCart(product, selectedSize, qty);
    setIsCartOpen(true);
  };

  const handleCopyLink = async () => {
    try {
      const shareUrl = `${window.location.origin}/#produk-${product.slug}`;
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(shareUrl);
      }
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 2400);
    } catch {
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 2400);
    }
  };

  const handleShareNative = async () => {
    const shareData = {
      title: `${product.name} — Koharu Atelier`,
      text: `Lihat ${product.name} (${formatRupiah(product.price)}) dari Koharu Atelier`,
      url: `${window.location.origin}/#produk-${product.slug}`,
    };
    if (navigator.share) {
      try {
        await navigator.share(shareData);
        return;
      } catch {
        // user cancelled share dialog
      }
    }
    void handleCopyLink();
  };

  return (
    <div id="halaman-detail-produk" className="w-full bg-white text-[#2D2226]">
      <div className="max-w-[1060px] mx-auto px-5 sm:px-8 lg:px-10 pt-6 sm:pt-9 pb-14 sm:pb-16">
        {/* Quiet Editorial Breadcrumb (matches minimalist dot-separated top trail) */}
        <nav
          aria-label="Navigasi halaman produk"
          className="flex flex-wrap items-center gap-2 text-xs text-[#9C8D92] mb-8 sm:mb-10"
        >
          <button
            type="button"
            data-testid="pdp-back-button"
            onClick={() => setSelectedProduct(null)}
            className="inline-flex items-center gap-1.5 text-[#8A7B80] hover:text-[#2D2226] transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Katalog</span>
          </button>
          <span aria-hidden="true" className="text-[#D4C7CB]">
            ·
          </span>
          <button
            type="button"
            onClick={() => openCatalog(seasonLabel)}
            className="hover:text-[#2D2226] transition-colors cursor-pointer"
          >
            {seasonLabel}
          </button>
          <span aria-hidden="true" className="text-[#D4C7CB]">
            ·
          </span>
          <span className="text-[#7A6B70]">{product.category}</span>
        </nav>

        {/* Main Split Layout: Frameless Gallery Left + Quiet Editorial Purchase Module Right */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-16 items-start">
          {/* LEFT: Frameless Minimalist Gallery + Carousel Dots + 3 Frameless Thumbnails */}
          <div className="lg:col-span-7 flex flex-col items-center">
            {/* Primary Showcase Stage */}
            <div className="w-full h-[360px] sm:h-[450px] lg:h-[490px] flex items-center justify-center relative select-none">
              {activeSlide === 'model' && hasDistinctModelView ? (
                <div className="w-full h-full flex items-end justify-center pt-2 pb-5 relative">
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute bottom-5 left-1/2 -translate-x-1/2 w-[30%] max-w-[170px] h-3 rounded-full bg-[#2D2226]/10 blur-md"
                  />
                  <img
                    src={modelImageUrl}
                    alt={`Model mengenakan ${product.name}`}
                    referrerPolicy="no-referrer"
                    className="relative h-full w-auto max-w-full object-contain object-bottom drop-shadow-[0_12px_20px_rgba(45,34,38,0.08)]"
                  />
                </div>
              ) : activeSlide === 'detail' ? (
                <div className="w-full max-w-[420px] aspect-[4/4.1] overflow-hidden rounded-[2px] bg-[#FAF6F7]">
                  <img
                    src={product.imageUrl}
                    alt={`Detail tekstur ${product.name}`}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover object-center scale-[1.28] transition-transform duration-300"
                  />
                </div>
              ) : (
                <div className="w-full max-w-[420px] aspect-[4/4.1] overflow-hidden rounded-[2px] bg-[#FAF6F7]">
                  <img
                    src={product.imageUrl}
                    alt={product.name}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover object-center"
                  />
                </div>
              )}
            </div>

            {/* Subtle Centered Pagination Dots (ring on active dot) */}
            <div
              role="tablist"
              aria-label="Pilih tampilan foto produk"
              className="flex items-center justify-center gap-3 mt-4"
            >
              {slides.map((slide) => {
                const isActive = activeSlide === slide.key;
                return (
                  <button
                    key={slide.key}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    aria-label={slide.label}
                    onClick={() => setActiveSlide(slide.key)}
                    className="w-5 h-5 flex items-center justify-center cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#9E5367] rounded-full"
                  >
                    {isActive ? (
                      <span className="w-3.5 h-3.5 rounded-full border border-[#C6B3B8] flex items-center justify-center">
                        <span className="w-1 h-1 rounded-full bg-[#9E5367]" />
                      </span>
                    ) : (
                      <span className="w-1 h-1 rounded-full bg-[#D2C7CA] hover:bg-[#9E5367] transition-colors" />
                    )}
                  </button>
                );
              })}
            </div>

            {/* 3 Centered Frameless Thumbnails Underneath */}
            <div className="flex items-end justify-center gap-7 sm:gap-10 mt-6">
              {hasDistinctModelView && (
                <button
                  type="button"
                  data-testid="pdp-tab-model"
                  aria-pressed={activeSlide === 'model'}
                  aria-label="Lihat siluet dipakai model"
                  onClick={() => setActiveSlide('model')}
                  className={`group flex flex-col items-center pb-2 border-b-[1.5px] transition-all cursor-pointer ${
                    activeSlide === 'model'
                      ? 'border-[#9E5367] opacity-100'
                      : 'border-transparent opacity-60 hover:opacity-95'
                  }`}
                >
                  <div className="h-16 sm:h-20 w-14 sm:w-16 flex items-end justify-center">
                    <img
                      src={modelImageUrl}
                      alt={`Thumbnail model ${product.name}`}
                      referrerPolicy="no-referrer"
                      loading="lazy"
                      decoding="async"
                      className="h-full w-auto object-contain object-bottom"
                    />
                  </div>
                </button>
              )}

              <button
                type="button"
                data-testid="pdp-tab-garment"
                aria-pressed={activeSlide === 'garment'}
                aria-label="Lihat foto busana penuh"
                onClick={() => setActiveSlide('garment')}
                className={`group flex flex-col items-center pb-2 border-b-[1.5px] transition-all cursor-pointer ${
                  activeSlide === 'garment'
                    ? 'border-[#9E5367] opacity-100'
                    : 'border-transparent opacity-60 hover:opacity-95'
                }`}
              >
                <div className="h-16 sm:h-20 w-16 sm:w-20 overflow-hidden rounded-[2px] bg-[#FAF6F7]">
                  <img
                    src={product.imageUrl}
                    alt={`Thumbnail busana ${product.name}`}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover object-center"
                  />
                </div>
              </button>

              <button
                type="button"
                data-testid="pdp-tab-detail"
                aria-pressed={activeSlide === 'detail'}
                aria-label="Lihat detail tekstur bahan"
                onClick={() => setActiveSlide('detail')}
                className={`group flex flex-col items-center pb-2 border-b-[1.5px] transition-all cursor-pointer ${
                  activeSlide === 'detail'
                    ? 'border-[#9E5367] opacity-100'
                    : 'border-transparent opacity-60 hover:opacity-95'
                }`}
              >
                <div className="h-16 sm:h-20 w-16 sm:w-20 overflow-hidden rounded-[2px] bg-[#FAF6F7]">
                  <img
                    src={product.imageUrl}
                    alt={`Thumbnail detail ${product.name}`}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover object-center scale-[1.35]"
                  />
                </div>
              </button>
            </div>
          </div>

          {/* RIGHT: Quiet Editorial Purchase Column */}
          <div className="lg:col-span-5 space-y-6">
            {/* Title & SKU */}
            <div className="space-y-1.5">
              <h1
                id="pdp-title"
                className="font-display text-2xl sm:text-[28px] font-medium text-[#2D2226] leading-[1.28] text-balance"
              >
                {product.name}
              </h1>
              <p className="text-[11px] text-[#ABA0A4] tracking-wide">Kode {skuCode}</p>
            </div>

            {/* Price & Quiet Stock Availability */}
            <div className="space-y-1">
              <p className="text-[22px] sm:text-[24px] font-medium text-[#2D2226] tabular-nums tracking-tight">
                {formatRupiah(product.price)}
              </p>
              <p className="text-xs text-[#AE9CA1]">
                {product.stock > 0
                  ? `Tersedia ${product.stock} pcs · Warna ${product.colorName}`
                  : 'Stok sementara habis'}
              </p>
            </div>

            {/* Inline Minimalist Size & Quantity Rows */}
            <div className="space-y-3.5 pt-1">
              <div className="flex items-center gap-5">
                <span className="text-xs font-medium text-[#2D2226] w-16 shrink-0">Ukuran</span>
                <div className="flex flex-wrap items-center gap-2">
                  {product.sizes.map((size) => {
                    const active = selectedSize === size;
                    return (
                      <button
                        key={size}
                        type="button"
                        onClick={() => setSelectedSize(size)}
                        aria-pressed={active}
                        className={`min-w-[36px] h-8 px-2.5 text-xs font-medium transition-colors cursor-pointer rounded-[2px] ${
                          active
                            ? 'bg-[#F4EAEF] text-[#2D2226] border-b-[1.5px] border-[#9E5367]'
                            : 'text-[#7C6D72] hover:text-[#2D2226] hover:bg-[#FAF6F7]'
                        }`}
                      >
                        {size}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex items-center gap-5">
                <span className="text-xs font-medium text-[#2D2226] w-16 shrink-0">Jumlah</span>
                <div className="inline-flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => setQty((q) => Math.max(1, q - 1))}
                    aria-label="Kurangi jumlah"
                    className="w-7 h-7 flex items-center justify-center text-[#9E9094] hover:text-[#2D2226] transition-colors cursor-pointer"
                  >
                    <Minus className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                  <span className="min-w-[20px] text-center text-xs font-medium text-[#2D2226] tabular-nums">
                    {qty}
                  </span>
                  <button
                    type="button"
                    onClick={() => setQty((q) => Math.min(Math.max(1, product.stock), q + 1))}
                    aria-label="Tambah jumlah"
                    className="w-7 h-7 flex items-center justify-center text-[#9E9094] hover:text-[#2D2226] transition-colors cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>
            </div>

            {/* Dual Side-by-Side Flat Rectangular Buttons (Reference Signature) */}
            <div className="grid grid-cols-2 gap-3.5 pt-1">
              <button
                type="button"
                data-testid="pdp-add-to-cart"
                disabled={product.stock === 0}
                onClick={handleAddToCart}
                className="w-full py-3.5 px-2.5 sm:px-4 text-xs font-medium text-white bg-[#9E5367] hover:bg-[#864053] disabled:opacity-40 rounded-[2px] transition-colors cursor-pointer whitespace-nowrap"
              >
                {product.stock === 0 ? 'Stok Habis' : 'Tambah ke Keranjang'}
              </button>

              <button
                type="button"
                data-testid="pdp-wishlist-button"
                aria-pressed={isWishlisted}
                onClick={() => toggleWishlist(product.id, product.name)}
                className={`w-full py-3.5 px-2.5 sm:px-4 text-xs font-medium rounded-[2px] transition-colors cursor-pointer whitespace-nowrap inline-flex items-center justify-center gap-1.5 ${
                  isWishlisted
                    ? 'bg-[#F3E5EA] text-[#864053] hover:bg-[#EAD7DF]'
                    : 'bg-[#E9E4E6] text-[#3E3236] hover:bg-[#DDD5D8]'
                }`}
              >
                <Heart
                  className={`w-3.5 h-3.5 ${isWishlisted ? 'fill-[#9E5367] text-[#9E5367]' : 'text-[#6E5F64]'}`}
                  aria-hidden="true"
                />
                <span>{isWishlisted ? 'Di Favorit' : 'Simpan Favorit'}</span>
              </button>
            </div>

            {/* Minimal Inline Share & Utility Row */}
            <div className="flex items-center gap-5 pt-1">
              <span className="text-xs font-medium text-[#2D2226] w-16 shrink-0">Bagikan</span>
              <div className="flex items-center gap-4 text-[#AFA2A6]">
                <button
                  type="button"
                  onClick={handleCopyLink}
                  aria-label="Salin tautan produk"
                  title={copiedLink ? 'Tautan tersalin' : 'Salin tautan produk'}
                  className="hover:text-[#2D2226] transition-colors cursor-pointer inline-flex items-center gap-1"
                >
                  {copiedLink ? (
                    <Check className="w-4 h-4 text-[#3E6B53]" aria-hidden="true" />
                  ) : (
                    <Link2 className="w-4 h-4" aria-hidden="true" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={handleShareNative}
                  aria-label="Bagikan busana ini"
                  title="Bagikan busana ini"
                  className="hover:text-[#2D2226] transition-colors cursor-pointer"
                >
                  <Share2 className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setActiveView('shipping');
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                  aria-label="Cek ongkos kirim"
                  title="Cek ongkos kirim"
                  className="hover:text-[#2D2226] transition-colors cursor-pointer"
                >
                  <Truck className="w-4 h-4" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => setIsChatOpen(true)}
                  aria-label="Tanya penjual tentang busana ini"
                  title="Tanya penjual"
                  className="hover:text-[#2D2226] transition-colors cursor-pointer"
                >
                  <MessageCircle className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
              {copiedLink && (
                <span className="text-[11px] text-[#3E6B53] font-medium">Tautan tersalin</span>
              )}
            </div>

            {/* Minimalist Hairline Accordions */}
            <div className="pt-2 divide-y divide-[#EFE9EB] border-b border-[#EFE9EB]">
              {/* Accordion 1: Deskripsi Produk (Open by default) */}
              <div className="py-4">
                <button
                  type="button"
                  data-testid="pdp-accordion-description"
                  aria-expanded={openAccordions.description}
                  onClick={() => toggleAccordion('description')}
                  className="w-full flex items-center justify-between text-left cursor-pointer"
                >
                  <span className="text-xs font-semibold text-[#2D2226]">Deskripsi produk</span>
                  {openAccordions.description ? (
                    <ChevronUp className="w-4 h-4 text-[#B7A9AD]" aria-hidden="true" />
                  ) : (
                    <ChevronDown className="w-4 h-4 text-[#B7A9AD]" aria-hidden="true" />
                  )}
                </button>

                {openAccordions.description && (
                  <div className="mt-3.5 space-y-3 text-[13px] leading-[1.72] text-[#7A6B70]">
                    <p>{product.description}</p>
                    <p>
                      Bahan: {product.fabric}. Warna: {product.colorName}. Berat busana{' '}
                      {product.weightGrams}g dengan potongan rileks khas butik Kyoto yang tetap sejuk
                      untuk iklim tropis Indonesia.
                    </p>
                  </div>
                )}
              </div>

              {/* Accordion 2: Tentang Atelier (Collapsed by default, mirrors Brand) */}
              <div className="py-4">
                <button
                  type="button"
                  data-testid="pdp-accordion-brand"
                  aria-expanded={openAccordions.brand}
                  onClick={() => toggleAccordion('brand')}
                  className="w-full flex items-center justify-between text-left cursor-pointer"
                >
                  <span className="text-xs font-semibold text-[#2D2226]">Tentang Atelier</span>
                  {openAccordions.brand ? (
                    <ChevronUp className="w-4 h-4 text-[#B7A9AD]" aria-hidden="true" />
                  ) : (
                    <ChevronDown className="w-4 h-4 text-[#B7A9AD]" aria-hidden="true" />
                  )}
                </button>

                {openAccordions.brand && (
                  <div className="mt-3.5 space-y-2.5 text-[13px] leading-[1.72] text-[#7A6B70]">
                    <p>
                      Koharu Atelier adalah rumah jahit busana lokal di Dago, Bandung. Setiap koleksi
                      diproduksi dalam jumlah terbatas untuk menjaga kerapian jahitan, kelembutan
                      kain alami, dan siluet minimalis yang tak lekang waktu.
                    </p>
                  </div>
                )}
              </div>

              {/* Accordion 3: Pengiriman & Penukaran */}
              <div className="py-4">
                <button
                  type="button"
                  data-testid="pdp-accordion-shipping"
                  aria-expanded={openAccordions.shipping}
                  onClick={() => toggleAccordion('shipping')}
                  className="w-full flex items-center justify-between text-left cursor-pointer"
                >
                  <span className="text-xs font-semibold text-[#2D2226]">Pengiriman & penukaran</span>
                  {openAccordions.shipping ? (
                    <ChevronUp className="w-4 h-4 text-[#B7A9AD]" aria-hidden="true" />
                  ) : (
                    <ChevronDown className="w-4 h-4 text-[#B7A9AD]" aria-hidden="true" />
                  )}
                </button>

                {openAccordions.shipping && (
                  <div className="mt-3.5 space-y-2.5 text-[13px] leading-[1.72] text-[#7A6B70]">
                    <p>
                      Dikirim langsung dari Atelier Dago, Bandung dengan gratis ongkir area Jawa
                      untuk belanja minimal Rp 650.000. Nomor resi otomatis dikirim ke WhatsApp Anda
                      begitu paket berangkat.
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        setActiveView('shipping');
                        window.scrollTo({ top: 0, behavior: 'smooth' });
                      }}
                      className="text-xs font-medium text-[#9E5367] hover:text-[#2D2226] underline underline-offset-4 transition-colors cursor-pointer"
                    >
                      Hitung estimasi ongkir sekarang
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Related Products Section: Frameless 4-Column Grid on Crisp White */}
      {relatedProducts.length > 0 && (
        <section
          aria-label="Mungkin Anda Suka"
          className="border-t border-[#F0EAEB] bg-white"
        >
          <div className="max-w-[1060px] mx-auto px-5 sm:px-8 lg:px-10 py-14 sm:py-16">
            <h2 className="font-sans text-sm font-semibold text-[#2D2226] mb-10">
              Mungkin Anda suka
            </h2>

            <div className="grid grid-cols-2 md:grid-cols-4 gap-x-6 gap-y-10 sm:gap-x-10">
              {relatedProducts.map((item) => {
                const itemCutout = getProductModelImageUrl(item);
                return (
                  <button
                    key={item.id}
                    type="button"
                    data-testid={`pdp-related-${item.id}`}
                    onClick={() => setSelectedProduct(item)}
                    className="group text-left flex flex-col cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#9E5367] rounded-[2px]"
                  >
                    <div className="w-full h-52 sm:h-64 flex items-end justify-center relative pb-3">
                      <span
                        aria-hidden="true"
                        className="pointer-events-none absolute bottom-2.5 left-1/2 -translate-x-1/2 w-[38%] h-2.5 rounded-full bg-[#2D2226]/8 blur-sm"
                      />
                      <img
                        src={itemCutout || item.imageUrl}
                        alt={item.name}
                        referrerPolicy="no-referrer"
                        loading="lazy"
                        decoding="async"
                        className="relative h-full w-auto max-w-full object-contain object-bottom group-hover:-translate-y-1 transition-transform duration-200"
                      />
                    </div>
                    <h3 className="font-sans text-xs text-[#7A6B70] group-hover:text-[#2D2226] leading-relaxed mt-4 min-h-[2.25rem] transition-colors">
                      {item.name}
                    </h3>
                    <p className="text-xs font-semibold text-[#2D2226] tabular-nums mt-1.5">
                      {formatRupiah(item.price)}
                    </p>
                  </button>
                );
              })}
            </div>

            {/* 4-Column Minimalist Trust / Value Proposition Strip */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-6 sm:gap-8 mt-16 sm:mt-20 pt-2">
              <div className="flex items-center gap-3.5">
                <Award className="w-6 h-6 text-[#BEB1B5] shrink-0" strokeWidth={1.3} aria-hidden="true" />
                <div className="text-xs leading-snug text-[#84757A]">
                  <p>Jaminan</p>
                  <p>kualitas atelier</p>
                </div>
              </div>

              <div className="flex items-center gap-3.5">
                <Truck className="w-6 h-6 text-[#BEB1B5] shrink-0" strokeWidth={1.3} aria-hidden="true" />
                <div className="text-xs leading-snug text-[#84757A]">
                  <p>Pengiriman ke</p>
                  <p>seluruh Indonesia</p>
                </div>
              </div>

              <div className="flex items-center gap-3.5">
                <CreditCard className="w-6 h-6 text-[#BEB1B5] shrink-0" strokeWidth={1.3} aria-hidden="true" />
                <div className="text-xs leading-snug text-[#84757A]">
                  <p>Metode pembayaran</p>
                  <p>praktis & aman</p>
                </div>
              </div>

              <div className="flex items-center gap-3.5">
                <RefreshCw className="w-6 h-6 text-[#BEB1B5] shrink-0" strokeWidth={1.3} aria-hidden="true" />
                <div className="text-xs leading-snug text-[#84757A]">
                  <p>Tukar ukuran</p>
                  <p>mudah & cepat</p>
                </div>
              </div>
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
