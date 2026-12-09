import React, { useMemo, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { HERO_EDITORIAL_IMAGE } from '../data/seedCatalog';
import { countProductsBySeason, type SeasonalFilterValue } from '../utils/catalogFilter';
import { FloatingSakuraAccents, SakuraBlossomIcon, SakuraBranchDivider } from './SakuraOrnaments';
import { SakuraPromoBanner } from './SakuraPromoBanner';
import { SeasonalCollectionShowcase } from './SeasonalCollectionShowcase';

function HeroLookbookImage({
  src,
  alt,
  className,
}: {
  src: string;
  alt: string;
  className?: string;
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
      decoding="async"
      fetchPriority="high"
      onError={() => setFailed(true)}
      className={className}
    />
  );
}

export function StorefrontView() {
  const { products, setActiveView, openCatalog } = useStore();
  const [selectedSeason, setSelectedSeason] = useState<SeasonalFilterValue>('Semua');

  const seasonCounts = useMemo(() => countProductsBySeason(products), [products]);

  const activeSeasonLabel =
    selectedSeason === 'Semua' ? 'Semua Koleksi' : `Koleksi ${selectedSeason}`;

  return (
    <div className="pb-20">
      {/* Top Interactive Sakura Promotional Banner & Voucher Claim */}
      <SakuraPromoBanner />

      <div className="space-y-20">
        {/* Section 1: Minimalist Japanese Pastel Editorial Hero */}
        <section className="relative overflow-hidden bg-gradient-to-b from-[#FDF2F4]/80 to-[#FFFBF9] border-b border-[#EFE0E4]">
          <FloatingSakuraAccents />
          <div className="max-w-[1200px] mx-auto px-4 sm:px-6 py-12 lg:py-16">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-stretch">
              <div className="lg:col-span-6 flex flex-col justify-center space-y-6">
                <div className="flex items-center gap-2 text-xs font-medium text-[#A63F5B] tracking-wide">
                  <span>Atelier Lokal Bandung</span>
                  <span aria-hidden="true">·</span>
                  <span>Edisi Musim Semi こはる</span>
                </div>

                <h1
                  className="font-display text-[clamp(2.25rem,4vw,3.5rem)] leading-[1.12] font-semibold text-[#2D2226] tracking-tight"
                  style={{ textWrap: 'balance' }}
                >
                  Busana Lokal Minimalis Bernuansa Pastel Sakura
                </h1>

                <p className="text-base text-[#6E5D63] leading-relaxed max-w-[54ch]">
                  Dijahit lembut menggunakan katun organik dan linen pilihan dengan potongan rileks
                  ala butik Kyoto. Dilengkapi cek ongkir otomatis berbagai ekspedisi, pembayaran
                  online aman, serta kabar resi langsung ke WhatsApp.
                </p>

                <div className="flex flex-wrap items-center gap-4 pt-2">
                  <button
                    type="button"
                    onClick={() => openCatalog('Semua')}
                    className="inline-flex items-center gap-2 px-6 py-3 text-sm font-medium text-white bg-[#A63F5B] hover:bg-[#8E334C] rounded-xl transition-colors duration-150 whitespace-nowrap cursor-pointer"
                  >
                    <span>Jelajahi Koleksi</span>
                    <ArrowRight className="w-4 h-4" aria-hidden="true" />
                  </button>

                  <button
                    type="button"
                    onClick={() => setActiveView('shipping')}
                    className="inline-flex items-center gap-1.5 px-4 py-3 text-sm font-medium text-[#2D2226] hover:text-[#A63F5B] transition-colors whitespace-nowrap cursor-pointer"
                  >
                    <span>Cek Ongkir Otomatis</span>
                    <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>

                <div className="pt-4 border-t border-[#EFE0E4] flex flex-wrap items-center gap-x-3.5 gap-y-1.5 text-xs text-[#6E5D63]">
                  <span className="whitespace-nowrap">Gratis ongkir Jawa min. Rp 650rb</span>
                  <span aria-hidden="true">·</span>
                  <span className="whitespace-nowrap">Promo SAKURA10</span>
                  <span aria-hidden="true">·</span>
                  <span className="whitespace-nowrap">Pembayaran Aman &amp; Terlindungi</span>
                </div>
              </div>

              <div className="lg:col-span-6">
                <div className="relative h-full min-h-[320px] lg:min-h-[430px] rounded-2xl overflow-hidden bg-[#F8E5EA] border border-[#EFE0E4]">
                  <HeroLookbookImage
                    src={HERO_EDITORIAL_IMAGE}
                    alt="Lookbook musim semi Koharu Atelier dengan cardigan rajut sakura dan gaun linen krem"
                    className="w-full h-full object-cover object-center"
                  />
                  <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-[#2D2226]/75 via-[#2D2226]/30 to-transparent p-6">
                    <p className="text-xs text-white/85">Lookbook 01 · Hanami Morning</p>
                    <p className="font-display text-lg text-white font-medium mt-0.5">
                      Sakura Rib Knit Cardigan &amp; Linen Midi Dress
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Section 2: Expanding Seasonal Collection Showcase (Links to Standalone Catalog Page) */}
        <section id="katalog-koleksi" className="max-w-[1200px] mx-auto px-4 sm:px-6 space-y-8">
          <SeasonalCollectionShowcase
            selectedSeason={selectedSeason}
            onSelectSeason={setSelectedSeason}
            onOpenCollection={openCatalog}
            seasonCounts={seasonCounts}
          />

          <div className="flex justify-center pt-1">
            <button
              type="button"
              onClick={() => openCatalog(selectedSeason)}
              className="inline-flex items-center gap-2 px-6 py-3 text-sm font-medium text-[#A63F5B] bg-[#FDF2F4] hover:bg-[#A63F5B] hover:text-white border border-[#E9C9D2] hover:border-[#A63F5B] rounded-xl transition-colors duration-150 whitespace-nowrap cursor-pointer"
            >
              <span>Buka Katalog {activeSeasonLabel}</span>
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </section>

        {/* Section 3: Brand Craftsmanship & Trust Story */}
        <section className="max-w-[1200px] mx-auto px-4 sm:px-6 space-y-10">
          <SakuraBranchDivider />
          <div className="grid grid-cols-1 md:grid-cols-3 gap-10 md:gap-12 pt-2">
            <div className="space-y-2.5">
              <p className="font-mono text-xs text-[#A63F5B]">01</p>
              <h3 className="font-display text-xl font-semibold text-[#2D2226]">
                Karya Penjahit Lokal Bandung
              </h3>
              <p className="text-sm text-[#6E5D63] leading-relaxed">
                Setiap potongan diproduksi dalam jumlah terbatas dengan kontrol jahitan teliti,
                memadukan kenyamanan iklim Indonesia dan kelembutan siluet minimalis Jepang.
              </p>
            </div>

            <div className="space-y-2.5">
              <p className="font-mono text-xs text-[#A63F5B]">02</p>
              <h3 className="font-display text-xl font-semibold text-[#2D2226]">
                Ongkir Otomatis &amp; Kabar WhatsApp
              </h3>
              <p className="text-sm text-[#6E5D63] leading-relaxed">
                Bandingkan tarif JNE, J&amp;T, SiCepat, AnterAja, Pos, dan Paxel secara praktis. Setiap
                perubahan status paket otomatis mengirimkan pesan WhatsApp beserta nomor resi.
              </p>
            </div>

            <div className="space-y-2.5">
              <p className="font-mono text-xs text-[#A63F5B]">03</p>
              <h3 className="font-display text-xl font-semibold text-[#2D2226]">
                Belanja Aman &amp; Privasi Terjaga
              </h3>
              <p className="text-sm text-[#6E5D63] leading-relaxed">
                Alamat rumah, nomor WhatsApp, serta rincian transaksi Anda selalu dilindungi dengan
                standar keamanan tinggi agar belanja tetap tenang setiap saat.
              </p>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
