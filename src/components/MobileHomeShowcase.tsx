import React, { useEffect, useMemo, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Flame,
  LayoutGrid,
  Maximize2,
  MessageSquare,
  QrCode,
  ShieldCheck,
  Tag,
  Truck,
  X,
} from 'lucide-react';
import { STORE_CATALOG_CATEGORIES } from '../data/storeDefaults';
import type { Product, StoreSettings } from '../types';
import type { SafetyRightsTab } from './SafetyRightsModal';

interface MobileHomeShowcaseProps {
  products: Product[];
  storeSettings: StoreSettings;
  catalogs?: string[];
  activeCategory: string;
  appliedCouponCode?: string;
  onSelectCategory: (category: string) => void;
  onSelectWeave: (weave: string) => void;
  onFilterUnder10k: () => void;
  onApplyCoupon?: (code: string) => void;
  onOpenProduct: (product: Product) => void;
  onOpenFullscreen: (product: Product) => void;
  onOpenTracking: () => void;
  onOpenSupport: () => void;
  onOpenSafetyRights: (tab?: SafetyRightsTab) => void;
  onScrollToCatalog: () => void;
}

function formatTabLabel(cat: string): string {
  switch (cat) {
    case 'All':
      return 'ALL';
    case 'Saree':
      return 'SAREES';
    case 'Bridal Saree':
      return 'BRIDAL';
    case 'Bridal Lehenga':
      return 'LEHENGA';
    case 'Salwar Suit':
      return 'SUITS';
    case 'Kids Wear':
      return 'KIDS';
    default:
      return cat.toUpperCase();
  }
}

function formatThumbLabel(cat: string): string {
  switch (cat) {
    case 'Saree':
      return 'Sarees';
    case 'Bridal Saree':
      return 'Bridal';
    case 'Bridal Lehenga':
      return 'Lehengas';
    case 'Salwar Suit':
      return 'Suits';
    case 'Kids Wear':
      return 'Kids';
    default:
      return cat;
  }
}

function getTimeLeft(endsAtIso?: string): { hrs: string; min: string; sec: string } {
  const now = Date.now();
  if (endsAtIso) {
    const endMs = new Date(endsAtIso).getTime();
    if (!Number.isNaN(endMs) && endMs > now) {
      const diffSec = Math.max(0, Math.floor((endMs - now) / 1000));
      const hrs = String(Math.floor(diffSec / 3600)).padStart(2, '0');
      const min = String(Math.floor((diffSec % 3600) / 60)).padStart(2, '0');
      const sec = String(diffSec % 60).padStart(2, '0');
      return { hrs, min, sec };
    }
  }
  // Fallback: real time remaining until 23:59:59 IST today
  const istOffsetMs = 5.5 * 60 * 60 * 1000;
  const istNow = new Date(now + istOffsetMs);
  const endIst = new Date(istNow);
  endIst.setUTCHours(23, 59, 59, 999);
  const diffSec = Math.max(0, Math.floor((endIst.getTime() - istNow.getTime()) / 1000));
  const hrs = String(Math.floor(diffSec / 3600)).padStart(2, '0');
  const min = String(Math.floor((diffSec % 3600) / 60)).padStart(2, '0');
  const sec = String(diffSec % 60).padStart(2, '0');
  return { hrs, min, sec };
}

const SafeShowcaseImg: React.FC<{
  src?: string;
  alt: string;
  className?: string;
}> = ({ src, alt, className = '' }) => {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  if (!src || failed) {
    return (
      <div
        className={`flex items-center justify-center bg-gradient-to-br from-[#F3E7F7] to-[#FAF1F5] text-[#7B1FA2] text-[10px] font-semibold text-center p-2 ${className}`}
      >
        <span>{alt}</span>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={className}
    />
  );
};

export const MobileHomeShowcase: React.FC<MobileHomeShowcaseProps> = ({
  products,
  storeSettings,
  catalogs,
  activeCategory,
  appliedCouponCode = '',
  onSelectCategory,
  onSelectWeave,
  onFilterUnder10k,
  onApplyCoupon,
  onOpenProduct,
  onOpenFullscreen,
  onOpenTracking,
  onOpenSupport,
  onOpenSafetyRights,
  onScrollToCatalog,
}) => {
  const activeCatalogList = useMemo<string[]>(() => {
    const source =
      catalogs && catalogs.length > 0
        ? catalogs
        : storeSettings.catalogs && storeSettings.catalogs.length > 0
          ? storeSettings.catalogs
          : [...STORE_CATALOG_CATEGORIES];
    return Array.from(new Set(source.filter((c) => c && c.trim().length >= 2)));
  }, [catalogs, storeSettings.catalogs]);

  const topTabs = useMemo(
    () => [
      { id: 'All', label: 'ALL' },
      ...activeCatalogList.map((cat) => ({ id: cat, label: formatTabLabel(cat) })),
    ],
    [activeCatalogList]
  );

  const liveSale = storeSettings.liveSale;
  const [nowMs, setNowMs] = useState(() => Date.now());
  const isLiveSaleActive = Boolean(
    liveSale?.active &&
      (!liveSale.endsAtIso ||
        Number.isNaN(new Date(liveSale.endsAtIso).getTime()) ||
        new Date(liveSale.endsAtIso).getTime() > nowMs)
  );
  const saleEndsIso = isLiveSaleActive ? liveSale?.endsAtIso : undefined;

  const [countdown, setCountdown] = useState(() => getTimeLeft(saleEndsIso));
  const [activeSlide, setActiveSlide] = useState(0);
  const [touchStartX, setTouchStartX] = useState<number | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [carouselPaused, setCarouselPaused] = useState(false);
  const [showAlternateCoupon, setShowAlternateCoupon] = useState(false);

  useEffect(() => {
    setCountdown(getTimeLeft(saleEndsIso));
    const id = window.setInterval(() => {
      setNowMs(Date.now());
      setCountdown(getTimeLeft(saleEndsIso));
    }, 1000);
    return () => window.clearInterval(id);
  }, [saleEndsIso]);

  const heroProducts = useMemo(() => {
    const pool =
      activeCategory === 'All'
        ? products
        : products.filter((p) => (p.category || 'Saree') === activeCategory);
    const featured = pool.filter((p) => p.featured);
    return (featured.length > 0 ? featured : pool).slice(0, 6);
  }, [products, activeCategory]);

  useEffect(() => {
    setActiveSlide(0);
  }, [activeCategory, heroProducts.length]);

  useEffect(() => {
    if (carouselPaused || heroProducts.length <= 1) return;
    if (
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      return;
    }
    const id = window.setInterval(() => {
      setActiveSlide((prev) => (prev + 1) % heroProducts.length);
    }, 5200);
    return () => window.clearInterval(id);
  }, [carouselPaused, heroProducts.length]);

  const categoryThumbs = useMemo(() => {
    const customImgs = storeSettings.catalogImages || {};
    const firstImg = (cat: string) =>
      customImgs[cat] ||
      products.find((p) => (p.category || 'Saree') === cat)?.imageUrl ||
      '';
    return [
      ...activeCatalogList.map((cat) => ({
        id: cat,
        label: formatThumbLabel(cat),
        imageUrl: firstImg(cat),
        isDeals: false,
      })),
      {
        id: '__DEALS__',
        label: 'Best Finds',
        imageUrl: '',
        isDeals: true,
      },
    ];
  }, [products, activeCatalogList, storeSettings.catalogImages]);

  const trendingProducts = useMemo(() => {
    const pool =
      activeCategory === 'All'
        ? products
        : products.filter((p) => (p.category || 'Saree') === activeCategory);
    return (pool.length > 0 ? pool : products).slice(0, 8);
  }, [products, activeCategory]);

  const categoryCounts = useMemo(() => {
    const map: Record<string, number> = { All: products.length };
    products.forEach((p) => {
      const cat = p.category || 'Saree';
      map[cat] = (map[cat] || 0) + 1;
    });
    return map;
  }, [products]);

  const currentHero = heroProducts[activeSlide] || heroProducts[0];
  const heroDiscountPct =
    currentHero?.mrpInr && currentHero.mrpInr > currentHero.priceInr
      ? Math.round(((currentHero.mrpInr - currentHero.priceInr) / currentHero.mrpInr) * 100)
      : 0;

  const activeBannerCoupon = showAlternateCoupon
    ? {
        code: 'SARIKA200',
        headline: 'FLAT ₹200 OFF',
        subline: 'Orders ₹1,500+',
      }
    : {
        code: 'SARIKA500',
        headline: 'FLAT ₹500 OFF',
        subline: 'Orders ₹3,000+',
      };
  const isBannerApplied = appliedCouponCode === activeBannerCoupon.code;

  return (
    <div className="bg-white border-b border-[#EFE3F3]">
      {/* 1. Curved Folder-Tab Category Switcher Bar (matching reference layout) */}
      <div className="bg-gradient-to-b from-[#DFC1F2] via-[#EBD6F7] to-[#F5EBF9] pt-2 border-b border-[#9B2FA6]/30">
        <div className="max-w-7xl mx-auto px-2 sm:px-6 lg:px-8 flex items-end gap-1">
          <div
            role="tablist"
            aria-label="Shop categories"
            className="flex-1 flex items-end overflow-x-auto no-scrollbar gap-0.5 sm:gap-1"
          >
            {topTabs.map((tab) => {
              const isSelected = tab.id === activeCategory;
              return (
                <button
                  key={tab.id}
                  role="tab"
                  aria-selected={isSelected}
                  type="button"
                  onClick={() => onSelectCategory(tab.id)}
                  className={`shrink-0 px-3.5 sm:px-6 min-h-[42px] text-[12px] sm:text-xs font-bold tracking-[0.06em] whitespace-nowrap transition-all duration-150 ${
                    isSelected
                      ? 'bg-[#F8F1FA] text-[#8B1E24] rounded-t-2xl border-t-2 border-x-2 border-[#8F1D93] -mb-[1px] pb-1 shadow-sm'
                      : 'text-[#3A1C42] hover:text-[#8B1E24] pb-1.5 border-b border-transparent'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            aria-label="Open all categories and quick links"
            className="shrink-0 w-10 h-10 mb-0.5 rounded-full bg-[#1C1917] text-white flex items-center justify-center hover:bg-[#8B1E24] transition-colors shadow-sm"
          >
            <LayoutGrid className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* 2. Horizontal Quick-Category Thumbnail Strip */}
      <div className="bg-gradient-to-b from-[#F8F1FA] via-[#FDF9FE] to-white pt-3 pb-2.5">
        <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8">
          <div className="flex items-start justify-between gap-2.5 sm:gap-4 overflow-x-auto no-scrollbar">
            {categoryThumbs.map((tile) => {
              const isSelected =
                tile.id !== '__DEALS__' && activeCategory === tile.id;
              return (
                <button
                  key={tile.id}
                  type="button"
                  onClick={() => {
                    if (tile.isDeals) {
                      onFilterUnder10k();
                      onScrollToCatalog();
                    } else {
                      onSelectCategory(tile.id);
                    }
                  }}
                  className="shrink-0 w-[68px] sm:flex-1 sm:max-w-[140px] flex flex-col items-center gap-1.5 group focus:outline-none"
                >
                  <div
                    className={`w-[60px] h-[60px] sm:w-[76px] sm:h-[76px] rounded-2xl overflow-hidden flex items-center justify-center transition-transform duration-150 group-active:scale-95 ${
                      tile.isDeals
                        ? 'bg-gradient-to-br from-[#FACC15] via-[#FB923C] to-[#9333EA] border-2 border-[#7E22CE]/30 shadow-sm'
                        : isSelected
                          ? 'bg-white border-2 border-[#8B1E24] ring-2 ring-[#8B1E24]/20 shadow-sm'
                          : 'bg-[#F3EBF6] border border-[#E5D4EC] group-hover:border-[#8B1E24]'
                    }`}
                  >
                    {tile.isDeals ? (
                      <div className="text-center px-1 leading-tight">
                        <p className="text-[10px] sm:text-xs font-extrabold italic tracking-tight text-white drop-shadow">
                          UNDER
                        </p>
                        <p className="text-[11px] sm:text-sm font-black italic text-[#FFFBEB] drop-shadow">
                          ₹10K
                        </p>
                      </div>
                    ) : (
                      <SafeShowcaseImg
                        src={tile.imageUrl}
                        alt={tile.label}
                        className="w-full h-full object-cover"
                      />
                    )}
                  </div>
                  <span
                    className={`text-[11px] sm:text-xs leading-none whitespace-nowrap truncate max-w-full ${
                      isSelected
                        ? 'font-bold text-[#8B1E24]'
                        : 'font-medium text-[#1C1917]'
                    }`}
                  >
                    {tile.label}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Main Content Container */}
      <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 pb-5 space-y-3">
        {/* 3. Live Sale Broadcast Banner OR Default Festive Countdown Strip */}
        {isLiveSaleActive && liveSale ? (
          <div className="rounded-2xl bg-gradient-to-r from-[#6B138F] via-[#9B1C4A] to-[#8B1E24] p-0.5 shadow-md">
            <div className="rounded-[14px] border border-white/25 px-3.5 sm:px-5 py-3 text-white space-y-2.5">
              <div className="flex items-start justify-between gap-2.5">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5 mb-1">
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white text-[#991B1B] text-[9px] font-black tracking-wider">
                      <Flame className="w-2.5 h-2.5 animate-pulse" />
                      LIVE SALE
                    </span>
                    <span className="text-[10px] font-bold text-[#FDE68A] tracking-wide">
                      {liveSale.targetCatalog && liveSale.targetCatalog !== 'All'
                        ? liveSale.targetCatalog
                        : 'All Catalogs'}
                    </span>
                  </div>
                  <p className="text-base sm:text-xl font-black leading-tight truncate">
                    {liveSale.title}
                  </p>
                  <p className="text-xs font-semibold text-white/90 mt-0.5">
                    {liveSale.discountLabel}
                    {liveSale.bannerNote ? ` · ${liveSale.bannerNote}` : ''}
                  </p>
                </div>

                {/* Live Sale Countdown */}
                <div className="shrink-0 flex items-center gap-1 tabular-nums">
                  {[
                    { val: countdown.hrs, label: 'h' },
                    { val: countdown.min, label: 'm' },
                    { val: countdown.sec, label: 's' },
                  ].map((unit) => (
                    <div
                      key={unit.label}
                      className="min-w-[30px] py-1 px-1 rounded-lg bg-black/25 border border-white/20 text-center leading-none"
                    >
                      <p className="text-xs sm:text-sm font-black">{unit.val}</p>
                      <p className="text-[8px] font-semibold text-white/80">{unit.label}</p>
                    </div>
                  ))}
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-white/20">
                {liveSale.couponCode ? (
                  <button
                    type="button"
                    onClick={() =>
                      onApplyCoupon?.(
                        appliedCouponCode === liveSale.couponCode ? '' : liveSale.couponCode || ''
                      )
                    }
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-black tracking-wider ${
                      appliedCouponCode === liveSale.couponCode
                        ? 'bg-[#ECFDF5] text-[#166534] border border-[#4ADE80]'
                        : 'bg-white text-[#1C1917]'
                    }`}
                  >
                    <Tag className="w-3 h-3 text-[#8B1E24]" />
                    <span>
                      {appliedCouponCode === liveSale.couponCode
                        ? `${liveSale.couponCode} APPLIED ✓`
                        : `USE ${liveSale.couponCode}`}
                    </span>
                  </button>
                ) : (
                  <span className="text-[11px] font-semibold text-white/85">
                    Tap Shop Now for live offers
                  </span>
                )}

                <button
                  type="button"
                  onClick={() => {
                    onSelectCategory(liveSale.targetCatalog || 'All');
                    onScrollToCatalog();
                  }}
                  className="inline-flex items-center gap-1 pl-3.5 pr-1.5 py-1.5 rounded-full bg-white text-[#8B1E24] text-xs font-black shadow-sm hover:bg-[#FAF8F5] whitespace-nowrap"
                >
                  <span>Shop Live Sale</span>
                  <span className="w-4 h-4 rounded-full bg-[#8B1E24] text-white flex items-center justify-center">
                    <ChevronRight className="w-3 h-3 stroke-[3]" />
                  </span>
                </button>
              </div>
            </div>
          </div>
        ) : (
          <>
            <div className="flex items-center justify-between gap-2 py-1.5">
              {/* Brand Crest */}
              <div className="shrink-0 flex items-center gap-1.5">
                <div className="w-11 h-11 rounded-xl border-2 border-[#9B2FA6] bg-gradient-to-b from-white to-[#F8EDFC] flex flex-col items-center justify-center leading-none shadow-xs">
                  <span className="text-[7px] font-bold tracking-wider text-[#7E22CE]">
                    SATNA
                  </span>
                  <span className="text-[9px] font-extrabold text-[#8B1E24] tracking-tight">
                    FESTIVE
                  </span>
                  <span className="text-[7px] font-bold text-[#6B21A8]">EDIT</span>
                </div>
              </div>

              {/* Ends In Clock */}
              <div className="flex flex-col items-center">
                <span className="text-[10px] font-bold tracking-[0.1em] text-[#57534E] mb-0.5">
                  ENDS IN
                </span>
                <div className="flex items-center gap-1 tabular-nums">
                  {[
                    { val: countdown.hrs, label: 'hrs' },
                    { val: countdown.min, label: 'min' },
                    { val: countdown.sec, label: 'sec' },
                  ].map((unit) => (
                    <div
                      key={unit.label}
                      className="min-w-[38px] sm:min-w-[44px] py-1 px-1.5 rounded-lg bg-[#FAF5FC] border border-[#E5D4EC] text-center leading-tight"
                    >
                      <p className="text-sm sm:text-base font-extrabold text-[#1C1917] leading-none">
                        {unit.val}
                      </p>
                      <p className="text-[9px] font-semibold text-[#57534E] mt-0.5">
                        {unit.label}
                      </p>
                    </div>
                  ))}
                </div>
              </div>

              {/* Hurry CTA */}
              <div className="shrink-0 flex flex-col items-end">
                <span className="text-[11px] font-bold text-[#3A1C42] mb-0.5">
                  Hurry!
                </span>
                <button
                  type="button"
                  onClick={onScrollToCatalog}
                  className="inline-flex items-center gap-1 pl-2.5 pr-1.5 py-1.5 min-h-[30px] rounded-full bg-gradient-to-r from-[#7E22CE] to-[#A21CAF] text-white text-[11px] font-bold shadow-sm hover:opacity-95 whitespace-nowrap"
                >
                  <span>Shop Now</span>
                  <span className="w-4 h-4 rounded-full bg-white text-[#7E22CE] flex items-center justify-center">
                    <ChevronRight className="w-3 h-3 stroke-[3]" />
                  </span>
                </button>
              </div>
            </div>

            {/* 4. Bold Rounded Gradient Coupon Banner (Real SARIKA500 / SARIKA200 Coupons!) */}
            <div className="rounded-2xl bg-gradient-to-r from-[#6B138F] via-[#931B9E] to-[#8B1E24] p-0.5 shadow-sm">
              <div className="rounded-[14px] border border-white/30 px-3.5 sm:px-6 py-2.5 flex items-center justify-between gap-2.5 sm:gap-5">
                <button
                  type="button"
                  onClick={() => setShowAlternateCoupon((v) => !v)}
                  className="text-left min-w-0 focus:outline-none"
                  aria-label="Toggle between ₹500 and ₹200 coupon offer"
                >
                  <p className="text-[19px] sm:text-2xl font-black tracking-tight text-white leading-none whitespace-nowrap">
                    {activeBannerCoupon.headline}
                  </p>
                  <p className="text-[10px] sm:text-xs font-medium text-white/85 mt-0.5 whitespace-nowrap">
                    {activeBannerCoupon.subline} · Tap to view{' '}
                    {showAlternateCoupon ? '₹500 off' : '₹200 off'}
                  </p>
                </button>

                <div className="w-px h-9 bg-white/40 shrink-0" aria-hidden="true" />

                <button
                  type="button"
                  onClick={() =>
                    onApplyCoupon?.(isBannerApplied ? '' : activeBannerCoupon.code)
                  }
                  className="shrink-0 flex flex-col items-center focus:outline-none group"
                >
                  <span className="text-[9px] font-bold tracking-[0.12em] text-white/95 mb-0.5">
                    {isBannerApplied ? 'APPLIED TO BAG' : 'USE CODE'}
                  </span>
                  <span
                    className={`px-3.5 sm:px-5 py-1.5 min-h-[30px] rounded-lg text-xs sm:text-sm font-black tracking-wider inline-flex items-center justify-center transition-transform group-active:scale-95 ${
                      isBannerApplied
                        ? 'bg-[#ECFDF5] text-[#166534] border-2 border-[#4ADE80]'
                        : 'bg-white text-[#1C1917] border-2 border-[#F9A8D4] shadow-inner'
                    }`}
                  >
                    {isBannerApplied ? `${activeBannerCoupon.code} ✓` : activeBannerCoupon.code}
                  </span>
                </button>
              </div>
            </div>
          </>
        )}

        {/* 5. Swipeable Hero Spotlight Carousel Card */}
        {currentHero && (
          <div
            onMouseEnter={() => setCarouselPaused(true)}
            onMouseLeave={() => setCarouselPaused(false)}
          >
            <div
              className="relative rounded-2xl border-2 border-[#A21CAF] bg-white overflow-hidden shadow-sm"
              onTouchStart={(e) => {
                if (e.touches[0]) setTouchStartX(e.touches[0].clientX);
              }}
              onTouchEnd={(e) => {
                if (touchStartX === null || heroProducts.length <= 1) {
                  setTouchStartX(null);
                  return;
                }
                const endX = e.changedTouches[0]?.clientX ?? touchStartX;
                const delta = endX - touchStartX;
                if (delta > 40) {
                  setActiveSlide(
                    (prev) => (prev - 1 + heroProducts.length) % heroProducts.length
                  );
                } else if (delta < -40) {
                  setActiveSlide((prev) => (prev + 1) % heroProducts.length);
                }
                setTouchStartX(null);
              }}
            >
              <div className="relative h-[265px] sm:h-[340px] lg:h-[390px] bg-gradient-to-br from-[#F7F3FA] via-white to-[#F6EDF0] flex items-center justify-center">
                <button
                  type="button"
                  onClick={() => onOpenProduct(currentHero)}
                  className="w-full h-full flex items-center justify-center p-2 sm:p-4 focus:outline-none"
                  aria-label={`View ${currentHero.name} details`}
                >
                  <SafeShowcaseImg
                    src={currentHero.galleryImages?.[0] || currentHero.imageUrl}
                    alt={currentHero.name}
                    className="w-full h-full object-contain"
                  />
                </button>

                {/* Top-Left Boutique Crest */}
                <div className="absolute top-3 left-3 px-2.5 py-1 rounded-xl bg-white/95 border border-[#C084FC] shadow-xs pointer-events-none">
                  <p className="text-[9px] font-black tracking-wider text-[#7E22CE] leading-none">
                    {currentHero.category || 'Saree'}
                  </p>
                  <p className="text-[8px] font-bold text-[#8B1E24] leading-tight">
                    {currentHero.weave}
                  </p>
                </div>

                {/* Top-Right Full Screen Quick Trigger */}
                <button
                  type="button"
                  onClick={() => onOpenFullscreen(currentHero)}
                  aria-label={`View ${currentHero.name} in full screen`}
                  className="absolute top-3 right-3 min-h-[36px] px-2.5 rounded-full bg-white/95 border border-[#E5D4EC] inline-flex items-center gap-1 text-[11px] font-semibold text-[#1C1917] hover:border-[#8B1E24] hover:text-[#8B1E24] shadow-xs"
                >
                  <Maximize2 className="w-3.5 h-3.5 text-[#8B1E24]" />
                  <span>Full View</span>
                </button>

                {/* Bottom Contrast Scrim with Headline & Shop Now CTA */}
                <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/75 via-black/45 to-transparent pt-10 pb-3 px-3.5 sm:px-6 flex items-end justify-between gap-3">
                  <div className="min-w-0 text-white">
                    <p className="text-xs sm:text-sm font-medium text-white/95 truncate">
                      {currentHero.name}
                    </p>
                    <p className="text-xl sm:text-3xl font-extrabold tracking-tight leading-tight tabular-nums">
                      {heroDiscountPct > 0
                        ? `UP TO ${heroDiscountPct}% OFF`
                        : `₹${currentHero.priceInr.toLocaleString('en-IN')}`}
                    </p>
                    <div className="mt-1 flex items-center gap-2">
                      <span className="inline-flex items-center px-2 py-0.5 rounded bg-white text-[#8B1E24] text-[9px] font-black tracking-wider border border-[#E2B96F]">
                        {storeSettings.storeName || 'SARI-KA'}
                      </span>
                      <span className="font-mono text-[11px] font-semibold text-[#FDE68A] tabular-nums">
                        ₹{currentHero.priceInr.toLocaleString('en-IN')}
                      </span>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => onOpenProduct(currentHero)}
                    className="shrink-0 inline-flex items-center gap-1.5 pl-3.5 pr-2 py-2 min-h-[38px] rounded-full bg-gradient-to-r from-[#7E22CE] to-[#A21CAF] text-white text-xs font-bold shadow-md hover:opacity-95 whitespace-nowrap"
                  >
                    <span>Shop Now</span>
                    <span className="w-4.5 h-4.5 rounded-full bg-white text-[#7E22CE] flex items-center justify-center">
                      <ChevronRight className="w-3 h-3 stroke-[3]" />
                    </span>
                  </button>
                </div>

                {/* Desktop Prev/Next Arrows */}
                {heroProducts.length > 1 && (
                  <>
                    <button
                      type="button"
                      onClick={() =>
                        setActiveSlide(
                          (prev) => (prev - 1 + heroProducts.length) % heroProducts.length
                        )
                      }
                      aria-label="Previous featured piece"
                      className="hidden sm:flex absolute left-3 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-white/90 border border-[#E5D4EC] items-center justify-center text-[#1C1917] hover:bg-white shadow-sm"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setActiveSlide((prev) => (prev + 1) % heroProducts.length)
                      }
                      aria-label="Next featured piece"
                      className="hidden sm:flex absolute right-3 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-white/90 border border-[#E5D4EC] items-center justify-center text-[#1C1917] hover:bg-white shadow-sm"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </>
                )}
              </div>
            </div>

            {/* Carousel Pagination Dots */}
            {heroProducts.length > 1 && (
              <div className="flex items-center justify-center gap-1.5 pt-2.5">
                {heroProducts.map((item, idx) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setActiveSlide(idx)}
                    aria-label={`Show slide ${idx + 1}: ${item.name}`}
                    className={`h-1.5 rounded-full transition-all duration-150 ${
                      idx === activeSlide
                        ? 'w-5 bg-[#4A1D5E]'
                        : 'w-1.5 bg-[#D1C4D6] hover:bg-[#9B7AA6]'
                    }`}
                  />
                ))}
              </div>
            )}
          </div>
        )}

        {/* 6. 3-Column Handloom Heritage Strip (analogous to Co-Powered/Powered By row) */}
        <div className="pt-2 pb-2 border-y border-[#F0E8F2] grid grid-cols-3 divide-x divide-[#E5E0D8]">
          {[
            { kicker: 'PURE WEAVE', name: 'Banarasi', weave: 'Banarasi' },
            { kicker: 'M.P. HERITAGE', name: 'Chanderi', weave: 'Chanderi' },
            { kicker: 'SOUTH SILK', name: 'Kanjeevaram', weave: 'Kanjeevaram' },
          ].map((origin) => (
            <button
              key={origin.weave}
              type="button"
              onClick={() => {
                onSelectWeave(origin.weave);
                onScrollToCatalog();
              }}
              className="px-2 py-1.5 text-center hover:bg-[#FAF5FC] transition-colors focus:outline-none"
            >
              <p className="text-[9px] font-semibold tracking-[0.08em] text-[#78716C]">
                {origin.kicker}
              </p>
              <p className="font-display text-base sm:text-lg font-bold text-[#8B1E24] leading-tight mt-0.5 truncate">
                {origin.name}
              </p>
            </button>
          ))}
        </div>

        {/* 7. Instant Payment & Offer Benefits Strip (real SARI-KA benefits!) */}
        <div className="flex items-center justify-between gap-2 overflow-x-auto no-scrollbar py-1">
          <div className="shrink-0 inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#FFF7ED] border border-[#FDBA74] text-[11px] font-bold text-[#9A3412]">
            <QrCode className="w-3.5 h-3.5" />
            <span>UPI QR</span>
          </div>
          <button
            type="button"
            onClick={() =>
              onApplyCoupon?.(appliedCouponCode === 'SARIKA200' ? '' : 'SARIKA200')
            }
            className={`shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-[11px] font-bold whitespace-nowrap ${
              appliedCouponCode === 'SARIKA200'
                ? 'bg-[#F0FDF4] border-[#4ADE80] text-[#166534]'
                : 'bg-[#FDF2F8] border-[#F472B6] text-[#9D174D]'
            }`}
          >
            <Tag className="w-3 h-3" />
            <span>SARIKA200 · ₹200 Off</span>
          </button>
          <button
            type="button"
            onClick={() =>
              onApplyCoupon?.(appliedCouponCode === 'SARIKA500' ? '' : 'SARIKA500')
            }
            className={`shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-[11px] font-bold whitespace-nowrap ${
              appliedCouponCode === 'SARIKA500'
                ? 'bg-[#F0FDF4] border-[#4ADE80] text-[#166534]'
                : 'bg-[#F5F3FF] border-[#A78BFA] text-[#5B21B6]'
            }`}
          >
            <Tag className="w-3 h-3" />
            <span>SARIKA500 · ₹500 Off</span>
          </button>
          <button
            type="button"
            onClick={() => onOpenSafetyRights('rights')}
            className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#F0FDF4] border border-[#86EFAC] text-[11px] font-bold text-[#166534] whitespace-nowrap"
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>7-Day Exchange</span>
          </button>
        </div>

        {/* 8. Horizontal Vibrant-Framed Product Peek Row (matching bottom of reference screenshot!) */}
        {trendingProducts.length > 0 && (
          <div className="pt-1">
            <div className="flex items-center justify-between mb-2">
              <h2 className="text-sm sm:text-base font-bold text-[#1C1917]">
                Trending at {storeSettings.storeName || 'SARI-KA'}
              </h2>
              <button
                type="button"
                onClick={onScrollToCatalog}
                className="text-xs font-semibold text-[#7E22CE] hover:text-[#8B1E24] inline-flex items-center gap-0.5"
              >
                View all
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="flex items-stretch gap-2.5 overflow-x-auto no-scrollbar pb-1 snap-x">
              {trendingProducts.map((product) => (
                <div
                  key={`trend_${product.id}`}
                  className="shrink-0 w-[124px] sm:w-[152px] snap-start flex flex-col"
                >
                  <button
                    type="button"
                    onClick={() => onOpenProduct(product)}
                    className="w-full h-[140px] sm:h-[168px] rounded-2xl p-1.5 bg-gradient-to-b from-[#A855F7]/25 via-[#E9D5FF]/60 to-[#FCE7F3] border border-[#C084FC]/60 overflow-hidden flex items-center justify-center group focus:outline-none hover:border-[#8B1E24] transition-colors"
                  >
                    <SafeShowcaseImg
                      src={product.galleryImages?.[0] || product.imageUrl}
                      alt={product.name}
                      className="w-full h-full object-contain rounded-xl transition-transform duration-200 group-hover:scale-105"
                    />
                  </button>
                  <p className="text-[11px] font-semibold text-[#1C1917] truncate mt-1.5 px-0.5">
                    {product.name}
                  </p>
                  <p className="font-mono text-[11px] font-bold text-[#8B1E24] tabular-nums px-0.5">
                    ₹{product.priceInr.toLocaleString('en-IN')}
                  </p>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* All Categories & Quick Actions Bottom Sheet Drawer */}
      {drawerOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="All categories and quick links"
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[2px] flex items-end sm:items-center justify-center"
          onClick={() => setDrawerOpen(false)}
        >
          <div
            className="w-full sm:max-w-md bg-white rounded-t-3xl sm:rounded-2xl p-5 pb-7 max-h-[82vh] overflow-y-auto shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-10 h-1.5 bg-[#D6D3CD] rounded-full mx-auto mb-3 sm:hidden" />
            <div className="flex items-center justify-between pb-3 border-b border-[#E5E0D8]">
              <div>
                <h3 className="text-base font-bold text-[#1C1917]">
                  Shop All Categories
                </h3>
                <p className="text-xs text-[#78716C]">
                  {storeSettings.storeName} · Jaystambh Chowk, Satna
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                aria-label="Close categories menu"
                className="w-10 h-10 rounded-full flex items-center justify-center text-[#57534E] hover:bg-[#F5EBF9] hover:text-[#1C1917]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2.5 mt-4">
              {[
                { id: 'All', label: 'All Collections' },
                ...activeCatalogList.map((cat) => ({ id: cat, label: cat })),
              ].map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => {
                    onSelectCategory(cat.id);
                    setDrawerOpen(false);
                    onScrollToCatalog();
                  }}
                  className={`min-h-[48px] px-3.5 py-2.5 rounded-xl border text-left transition-colors flex items-center justify-between gap-2 ${
                    activeCategory === cat.id
                      ? 'border-[#8B1E24] bg-[#FDF2F2] text-[#8B1E24]'
                      : 'border-[#E5E0D8] bg-[#FAF8F5] text-[#1C1917] hover:border-[#8B1E24]'
                  }`}
                >
                  <span className="text-xs font-semibold truncate">{cat.label}</span>
                  <span className="font-mono text-[10px] text-[#78716C] tabular-nums">
                    {categoryCounts[cat.id] || 0}
                  </span>
                </button>
              ))}
            </div>

            <div className="mt-4 pt-4 border-t border-[#E5E0D8] grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  setDrawerOpen(false);
                  onOpenTracking();
                }}
                className="min-h-[44px] px-3 rounded-xl border border-[#E5E0D8] flex items-center gap-2 text-xs font-medium text-[#1C1917] hover:border-[#8B1E24]"
              >
                <Truck className="w-4 h-4 text-[#8B1E24]" />
                Track Order
              </button>
              <button
                type="button"
                onClick={() => {
                  setDrawerOpen(false);
                  onOpenSupport();
                }}
                className="min-h-[44px] px-3 rounded-xl border border-[#E5E0D8] flex items-center gap-2 text-xs font-medium text-[#1C1917] hover:border-[#8B1E24]"
              >
                <MessageSquare className="w-4 h-4 text-[#8B1E24]" />
                Support Chat
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
