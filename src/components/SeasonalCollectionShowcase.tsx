import React, { useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { HERO_EDITORIAL_IMAGE } from '../data/seedCatalog';
import type { SeasonalFilterValue } from '../utils/catalogFilter';
import { SakuraBlossomIcon } from './SakuraOrnaments';

interface CollectionShowcaseItem {
  id: SeasonalFilterValue;
  kanji: string;
  title: string;
  shortTitle: string;
  headline: string;
  imageUrl: string;
  imagePosition: string;
  fallbackGradient: string;
}

const SHOWCASE_ITEMS: CollectionShowcaseItem[] = [
  {
    id: 'Semua',
    kanji: '四季',
    title: 'Semua Koleksi',
    shortTitle: 'Semua Musim',
    headline: 'Seluruh Karya Lokal Koharu Atelier Lintas Musim',
    imageUrl: HERO_EDITORIAL_IMAGE,
    imagePosition: 'object-[50%_20%]',
    fallbackGradient: 'from-[#F5DDE3] to-[#E6C2CC]',
  },
  {
    id: 'Sakura Spring',
    kanji: '春',
    title: 'Sakura Spring',
    shortTitle: 'Sakura Spring',
    headline: 'Rajutan Lembut & Siluet Manis Bernuansa Kelopak Sakura',
    imageUrl: '/src/assets/images/product_hanami_dress_1796814676085.jpg',
    imagePosition: 'object-center',
    fallbackGradient: 'from-[#F7D9DF] to-[#EAC0C9]',
  },
  {
    id: 'Autumn Kimono',
    kanji: '秋',
    title: 'Autumn Kimono',
    shortTitle: 'Autumn Kimono',
    headline: 'Potongan Haori & Kimono Modern dalam Rona Hangat',
    imageUrl: '/src/assets/images/product_momiji_kimono_1796818290580.jpg',
    imagePosition: 'object-center',
    fallbackGradient: 'from-[#ECD6CE] to-[#D9B6AA]',
  },
  {
    id: 'Summer Linen Look',
    kanji: '夏',
    title: 'Summer Linen Look',
    shortTitle: 'Summer Linen',
    headline: 'Linen Ringan Bernapas yang Sejuk untuk Hari Cerah',
    imageUrl: '/src/assets/images/product_matcha_skirt_1796814675847.jpg',
    imagePosition: 'object-center',
    fallbackGradient: 'from-[#DCE7DA] to-[#C2D5BE]',
  },
];

interface SeasonalCollectionShowcaseProps {
  selectedSeason: SeasonalFilterValue;
  onSelectSeason: (season: SeasonalFilterValue) => void;
  onOpenCollection?: (season: SeasonalFilterValue) => void;
  seasonCounts: Record<SeasonalFilterValue, number>;
}

function ShowcaseBackdrop({
  src,
  alt,
  imagePosition,
  fallbackGradient,
  active,
}: {
  src: string;
  alt: string;
  imagePosition: string;
  fallbackGradient: string;
  active: boolean;
}) {
  const [failed, setFailed] = useState(false);

  if (failed || !src) {
    return (
      <div
        className={`absolute inset-0 bg-gradient-to-br ${fallbackGradient} flex items-center justify-center`}
      >
        <SakuraBlossomIcon className="w-10 h-10 text-[#A63F5B]/45" />
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      loading="lazy"
      decoding="async"
      onError={() => setFailed(true)}
      className={`absolute inset-0 w-full h-full object-cover ${imagePosition} transition-transform duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] ${
        active ? 'scale-[1.01]' : 'group-hover:scale-[1.06]'
      }`}
    />
  );
}

export function SeasonalCollectionShowcase({
  selectedSeason,
  onSelectSeason,
  onOpenCollection,
  seasonCounts,
}: SeasonalCollectionShowcaseProps) {
  return (
    <div className="space-y-8 sm:space-y-10">
      {/* Centered Editorial Heading matching reference showcase */}
      <div className="text-center max-w-2xl mx-auto space-y-3">
        <h2
          className="font-display text-[clamp(1.85rem,3.4vw,2.75rem)] leading-[1.12] font-semibold text-[#2D2226] tracking-tight"
          style={{ textWrap: 'balance' }}
        >
          Koleksi Musiman Spesial Koharu Atelier
        </h2>
        <p
          className="text-sm sm:text-[15px] text-[#6E5D63] leading-relaxed max-w-lg mx-auto"
          style={{ textWrap: 'balance' }}
        >
          Pilih nuansa musim favorit Anda untuk menyaring siluet pastel sakura, potongan kimono
          hangat, hingga linen ringan harian.
        </p>
      </div>

      {/* 4-Card Expanding Horizontal Accordion (Desktop/Tablet) & Vertical Accordion (Mobile) */}
      <div
        role="tablist"
        aria-label="Filter koleksi musiman spesial"
        className="flex flex-col md:flex-row gap-3 sm:gap-3.5 lg:gap-4 md:h-[360px] lg:h-[410px]"
      >
        {SHOWCASE_ITEMS.map((item) => {
          const isActive = selectedSeason === item.id;
          const count = seasonCounts[item.id] ?? 0;

          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              aria-label={`${item.title} (${count} busana)`}
              onClick={() => {
                if (isActive && onOpenCollection) {
                  onOpenCollection(item.id);
                } else {
                  onSelectSeason(item.id);
                }
              }}
              className={`group relative overflow-hidden rounded-[22px] lg:rounded-[26px] text-left cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#A63F5B] transition-[flex-grow,box-shadow] duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] ${
                isActive
                  ? 'h-[250px] sm:h-[280px] md:h-full md:flex-[3.5] lg:flex-[3.6] shadow-lg'
                  : 'h-[78px] sm:h-[84px] md:h-full md:flex-[1] md:min-w-[108px] lg:min-w-[140px] shadow-xs hover:shadow-md'
              }`}
            >
              <ShowcaseBackdrop
                src={item.imageUrl}
                alt={`Lookbook ${item.title}`}
                imagePosition={item.imagePosition}
                fallbackGradient={item.fallbackGradient}
                active={isActive}
              />

              {isActive ? (
                <>
                  {/* Measured Top & Bottom Contrast Scrims for Active Expanded Card */}
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-x-0 top-0 h-28 bg-gradient-to-b from-[#1E1417]/55 via-[#1E1417]/20 to-transparent"
                  />
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-x-0 bottom-0 h-52 bg-gradient-to-t from-[#1E1417]/88 via-[#1E1417]/48 to-transparent"
                  />

                  <div className="relative z-10 h-full w-full p-5 sm:p-6 lg:p-7 flex flex-col justify-between">
                    {/* Top-Right Action Cue ("Lihat X busana ->") */}
                    <div className="flex items-center justify-end">
                      <span className="inline-flex items-center gap-2 text-xs font-medium text-white/95">
                        <span className="tabular-nums whitespace-nowrap">
                          {onOpenCollection ? `Lihat ${count} busana` : `${count} busana`}
                        </span>
                        <span className="w-7 h-7 rounded-full bg-white/20 backdrop-blur-xs border border-white/25 inline-flex items-center justify-center group-hover:bg-white/30 transition-colors">
                          <ArrowRight className="w-3.5 h-3.5 text-white" aria-hidden="true" />
                        </span>
                      </span>
                    </div>

                    {/* Bottom Row: Left Editorial Headline + Right Signature Wordmark */}
                    <div className="flex items-end justify-between gap-3 sm:gap-4 lg:gap-6">
                      <p
                        className="font-display text-lg sm:text-xl md:text-[17px] lg:text-[22px] leading-[1.24] font-semibold text-white max-w-[330px]"
                        style={{ textWrap: 'balance' }}
                      >
                        {item.headline}
                      </p>

                      <div className="text-right shrink-0">
                        <span className="block text-[11px] font-medium tracking-widest text-white/75">
                          {item.kanji}
                        </span>
                        <span className="block font-display text-sm md:text-[13px] lg:text-lg font-semibold text-white tracking-tight whitespace-nowrap">
                          {item.shortTitle}
                        </span>
                      </div>
                    </div>
                  </div>
                </>
              ) : (
                <>
                  {/* Collapsed Card Scrims: Horizontal on Mobile, Vertical Bottom on Tablet/Desktop */}
                  <div
                    aria-hidden="true"
                    className="md:hidden pointer-events-none absolute inset-0 bg-gradient-to-r from-[#1E1417]/82 via-[#1E1417]/50 to-[#1E1417]/35"
                  />
                  <div
                    aria-hidden="true"
                    className="hidden md:block pointer-events-none absolute inset-x-0 bottom-0 h-36 bg-gradient-to-t from-[#1E1417]/85 via-[#1E1417]/40 to-transparent"
                  />

                  {/* Mobile Collapsed Strip Layout */}
                  <div className="md:hidden relative z-10 h-full w-full px-5 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <span className="block text-[10px] font-medium tracking-widest text-white/75">
                        {item.kanji} · {count} busana
                      </span>
                      <span className="block font-display text-base font-semibold text-white truncate">
                        {item.title}
                      </span>
                    </div>
                    <span className="w-8 h-8 rounded-full bg-white/15 backdrop-blur-xs border border-white/25 inline-flex items-center justify-center shrink-0">
                      <ArrowRight className="w-4 h-4 text-white" aria-hidden="true" />
                    </span>
                  </div>

                  {/* Tablet/Desktop Collapsed Vertical Strip Bottom Signature */}
                  <div className="hidden md:flex relative z-10 h-full w-full flex-col justify-end items-center text-center px-2 pb-5 lg:pb-6">
                    <span className="text-[11px] font-medium tracking-widest text-white/80">
                      {item.kanji}
                    </span>
                    <span className="font-display text-[11px] lg:text-[13px] font-semibold text-white tracking-tight whitespace-nowrap truncate max-w-full mt-0.5">
                      {item.shortTitle}
                    </span>
                  </div>
                </>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}
