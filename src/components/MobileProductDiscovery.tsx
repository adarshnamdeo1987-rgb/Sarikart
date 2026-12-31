import React, { useEffect, useMemo, useState } from 'react';
import {
  BadgeIndianRupee,
  ChevronRight,
  Crown,
  Heart,
  Maximize2,
  PackageCheck,
  Sparkles,
  Zap,
} from 'lucide-react';
import type { Product } from '../types';

export type QuickMoodId = 'for-you' | 'best-deals' | 'under-10k' | 'bridal' | 'in-stock';

interface MobileProductDiscoveryProps {
  products: Product[];
  activeMood: QuickMoodId;
  onSelectMood: (mood: QuickMoodId) => void;
  onSelectCategory: (category: string) => void;
  onSelectWeave: (weave: string) => void;
  onOpenProduct: (product: Product) => void;
  onOpenFullscreen: (product: Product) => void;
  onScrollToCatalog: () => void;
}

function calcDiscountPct(product: Product): number {
  if (!product.mrpInr || product.mrpInr <= product.priceInr) return 0;
  return Math.round(((product.mrpInr - product.priceInr) / product.mrpInr) * 100);
}

function getTimeLeftTodayIst(): string {
  const now = new Date();
  const istOffsetMs = 5.5 * 60 * 60 * 1000;
  const istNow = new Date(now.getTime() + istOffsetMs);
  const endIst = new Date(istNow);
  endIst.setUTCHours(23, 59, 59, 999);
  const diffSec = Math.max(0, Math.floor((endIst.getTime() - istNow.getTime()) / 1000));
  const h = String(Math.floor(diffSec / 3600)).padStart(2, '0');
  const m = String(Math.floor((diffSec % 3600) / 60)).padStart(2, '0');
  const s = String(diffSec % 60).padStart(2, '0');
  return `${h}:${m}:${s}`;
}

const SafeCardImg: React.FC<{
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
        className={`flex items-center justify-center bg-gradient-to-br from-[#F4F0FA] to-[#F7ECEF] text-[#8B1E24] text-[10px] font-semibold text-center p-2 ${className}`}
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

export const MobileProductDiscovery: React.FC<MobileProductDiscoveryProps> = ({
  products,
  activeMood,
  onSelectMood,
  onSelectCategory,
  onSelectWeave,
  onOpenProduct,
  onOpenFullscreen,
  onScrollToCatalog,
}) => {
  const [timeLeft, setTimeLeft] = useState(getTimeLeftTodayIst);

  useEffect(() => {
    const id = window.setInterval(() => {
      setTimeLeft(getTimeLeftTodayIst());
    }, 1000);
    return () => window.clearInterval(id);
  }, []);

  // Tall editorial "Weaves & Collections to Browse" cards (matches reference "BRANDS TO BROWSE")
  const browseCollections = useMemo(() => {
    const defs = [
      {
        id: 'Banarasi',
        brand: 'Banarasi',
        subtitle: 'Pure Katan Zari',
        match: (p: Product) => p.weave.toLowerCase().includes('banarasi'),
        action: () => onSelectWeave('Banarasi'),
      },
      {
        id: 'Kanjeevaram',
        brand: 'Kanjeevaram',
        subtitle: 'Korvai Temple Silk',
        match: (p: Product) => p.weave.toLowerCase().includes('kanjeevaram'),
        action: () => onSelectWeave('Kanjeevaram'),
      },
      {
        id: 'Bridal Lehenga',
        brand: 'Rajwadi Bridal',
        subtitle: 'Zardozi & Velvet',
        match: (p: Product) =>
          p.category === 'Bridal Lehenga' || p.category === 'Bridal Saree',
        action: () => onSelectCategory('Bridal Lehenga'),
      },
      {
        id: 'Chanderi',
        brand: 'Chanderi M.P.',
        subtitle: 'Lightweight Tissue',
        match: (p: Product) => p.weave.toLowerCase().includes('chanderi'),
        action: () => onSelectWeave('Chanderi'),
      },
      {
        id: 'Maheshwari',
        brand: 'Maheshwari',
        subtitle: 'Reversible Border',
        match: (p: Product) => p.weave.toLowerCase().includes('maheshwari'),
        action: () => onSelectWeave('Maheshwari'),
      },
    ];

    return defs
      .map((def) => {
        const items = products.filter(def.match);
        const sample = items[0];
        if (!sample) return null;
        const maxDiscount = items.reduce((max, p) => Math.max(max, calcDiscountPct(p)), 0);
        return {
          ...def,
          imageUrl: sample.galleryImages?.[0] || sample.imageUrl,
          headline:
            maxDiscount > 0
              ? `UP TO ${maxDiscount}% OFF`
              : `FROM ₹${sample.priceInr.toLocaleString('en-IN')}`,
          product: sample,
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);
  }, [products, onSelectWeave, onSelectCategory]);

  // 2x2 grouped deal panels (matches Amazon-style "Deals for you" screenshot!)
  const dealGroups = useMemo(() => {
    const byDiscount = [...products].sort(
      (a, b) => calcDiscountPct(b) - calcDiscountPct(a)
    );
    const bridalAndSilk = products.filter(
      (p) =>
        p.category === 'Bridal Saree' ||
        p.category === 'Bridal Lehenga' ||
        p.weave.toLowerCase().includes('banarasi') ||
        p.weave.toLowerCase().includes('kanjeevaram')
    );
    const festiveUnder12k = [...products].sort((a, b) => a.priceInr - b.priceInr);

    const padToFour = (list: Product[]): Product[] => {
      if (list.length >= 4) return list.slice(0, 4);
      const merged = [...list];
      for (const p of products) {
        if (merged.length >= 4) break;
        if (!merged.some((m) => m.id === p.id)) merged.push(p);
      }
      return merged.slice(0, 4);
    };

    return [
      {
        id: 'deals-for-you',
        title: 'Deals for you',
        subtitle: 'Highest savings right now',
        timed: true,
        items: padToFour(byDiscount),
        onViewAll: () => {
          onSelectMood('best-deals');
          onScrollToCatalog();
        },
      },
      {
        id: 'bridal-edit',
        title: 'Bridal & Pure Silk',
        subtitle: 'Heirloom wedding drapes',
        timed: false,
        items: padToFour(bridalAndSilk),
        onViewAll: () => {
          onSelectCategory('Bridal Saree');
          onScrollToCatalog();
        },
      },
      {
        id: 'budget-picks',
        title: 'Value Picks',
        subtitle: 'Starting under ₹10,000',
        timed: true,
        items: padToFour(festiveUnder12k),
        onViewAll: () => {
          onSelectMood('under-10k');
          onScrollToCatalog();
        },
      },
    ].filter((g) => g.items.length > 0);
  }, [products, onSelectMood, onSelectCategory, onScrollToCatalog]);

  // Everyday handloom & ethnic picks for emerald accent banner (matches bottom of screenshot 2)
  const dailyHandloomPicks = useMemo(() => {
    const picks = products.filter(
      (p) =>
        p.category === 'Salwar Suit' ||
        p.category === 'Kids Wear' ||
        p.weave.toLowerCase().includes('chanderi') ||
        p.weave.toLowerCase().includes('maheshwari') ||
        p.weave.toLowerCase().includes('tussar')
    );
    return (picks.length >= 2 ? picks : products).slice(0, 4);
  }, [products]);

  const moodTiles: Array<{
    id: QuickMoodId;
    topLabel: string;
    bottomLabel: string;
    icon: React.ReactNode;
    activeClass: string;
    idleClass: string;
    iconWrapClass: string;
  }> = [
    {
      id: 'for-you',
      topLabel: 'FOR',
      bottomLabel: 'YOU',
      icon: <Heart className="w-6 h-6 fill-[#FB923C] text-[#FDE047] drop-shadow" />,
      activeClass: 'bg-gradient-to-br from-[#7E22CE] via-[#9333EA] to-[#C026D3] text-white',
      idleClass: 'bg-gradient-to-br from-[#F3E8FF] to-[#FCE7F3] text-[#6B21A8]',
      iconWrapClass: 'text-[#9333EA]',
    },
    {
      id: 'best-deals',
      topLabel: 'PRICE',
      bottomLabel: 'OFFERS',
      icon: <Zap className="w-6 h-6 fill-[#F97316] text-[#FEF08A] drop-shadow" />,
      activeClass: 'bg-gradient-to-br from-[#BE123C] via-[#E11D48] to-[#F97316] text-white',
      idleClass: 'bg-gradient-to-br from-[#FFE4E6] to-[#FFEDD5] text-[#9F1239]',
      iconWrapClass: 'text-[#E11D48]',
    },
    {
      id: 'under-10k',
      topLabel: 'UNDER',
      bottomLabel: '₹10K',
      icon: <BadgeIndianRupee className="w-6 h-6 text-[#F59E0B] drop-shadow" />,
      activeClass: 'bg-gradient-to-br from-[#B45309] via-[#EA580C] to-[#F59E0B] text-white',
      idleClass: 'bg-gradient-to-br from-[#FEF3C7] to-[#FCE7F3] text-[#92400E]',
      iconWrapClass: 'text-[#D97706]',
    },
    {
      id: 'bridal',
      topLabel: 'WEDDING',
      bottomLabel: 'READY',
      icon: <Crown className="w-6 h-6 text-[#FDE047] drop-shadow" />,
      activeClass: 'bg-gradient-to-br from-[#8B1E24] via-[#B91C1C] to-[#DB2777] text-white',
      idleClass: 'bg-gradient-to-br from-[#FEE2E2] to-[#FCE7F3] text-[#8B1E24]',
      iconWrapClass: 'text-[#8B1E24]',
    },
    {
      id: 'in-stock',
      topLabel: 'READY',
      bottomLabel: 'DISPATCH',
      icon: <PackageCheck className="w-6 h-6 text-[#4ADE80] drop-shadow" />,
      activeClass: 'bg-gradient-to-br from-[#0F766E] via-[#15803D] to-[#16A34A] text-white',
      idleClass: 'bg-gradient-to-br from-[#DCFCE7] to-[#CCFBF1] text-[#166534]',
      iconWrapClass: 'text-[#15803D]',
    },
  ];

  if (products.length === 0) return null;

  return (
    <div className="space-y-5">
      {/* Section A: "WEAVES TO BROWSE" — Tall Rounded Editorial Carousel Cards (Myntra style) */}
      <section className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 pt-1">
        <div className="flex items-center justify-center relative mb-3">
          <h2 className="text-sm sm:text-lg font-extrabold tracking-[0.12em] text-[#581C4F] text-center">
            WEAVES TO BROWSE
          </h2>
          <span className="absolute right-0 text-[10px] font-semibold text-[#78716C] hidden sm:inline">
            Swipe →
          </span>
        </div>

        <div className="flex items-stretch gap-3 overflow-x-auto no-scrollbar pb-1 snap-x">
          {browseCollections.map((col) => (
            <div
              key={col.id}
              className="shrink-0 w-[232px] sm:w-[258px] lg:flex-1 lg:min-w-[220px] snap-start rounded-2xl p-[2px] bg-gradient-to-br from-[#D946EF] via-[#F472B6] to-[#F59E0B] shadow-sm"
            >
              <div className="w-full h-full rounded-[14px] overflow-hidden bg-white flex flex-col">
                <div className="relative h-[240px] sm:h-[260px] bg-[#FAF8F5] overflow-hidden">
                  <button
                    type="button"
                    onClick={() => {
                      col.action();
                      onScrollToCatalog();
                    }}
                    className="w-full h-full block focus:outline-none group"
                    aria-label={`Browse ${col.brand} collection`}
                  >
                    <SafeCardImg
                      src={col.imageUrl}
                      alt={`${col.brand} — ${col.subtitle}`}
                      className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
                    />
                    <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 via-black/40 to-transparent pt-12 pb-3 px-3.5 text-center text-white">
                      <p className="text-lg sm:text-xl font-black tracking-tight leading-none">
                        {col.headline}
                      </p>
                      <p className="text-xs font-medium text-white/90 mt-1">
                        {col.subtitle}
                      </p>
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenFullscreen(col.product)}
                    aria-label={`View ${col.product.name} in full screen`}
                    className="absolute top-2.5 right-2.5 w-9 h-9 rounded-full bg-white/90 border border-white/60 flex items-center justify-center text-[#1C1917] hover:text-[#8B1E24] shadow-xs"
                  >
                    <Maximize2 className="w-3.5 h-3.5" />
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    col.action();
                    onScrollToCatalog();
                  }}
                  className="bg-white px-3 py-2.5 flex items-center justify-center gap-1.5 border-t border-[#F3E7F7] hover:bg-[#FAF5FC] transition-colors"
                >
                  <span className="font-display text-lg font-bold text-[#1C1917] tracking-tight">
                    {col.brand}
                  </span>
                </button>
              </div>
            </div>
          ))}
        </div>

        {/* Section B: Vibrant Square Quick-Pick Mood Tiles (For You · Offers · Under ₹10k · Bridal · Ready) */}
        <div className="mt-4 flex items-start gap-2.5 sm:gap-3 overflow-x-auto no-scrollbar pb-1.5">
          {moodTiles.map((tile) => {
            const isActive = activeMood === tile.id;
            return (
              <button
                key={tile.id}
                type="button"
                onClick={() => {
                  onSelectMood(tile.id);
                  onScrollToCatalog();
                }}
                className="shrink-0 flex flex-col items-center gap-1.5 group focus:outline-none"
              >
                <div
                  className={`w-[74px] h-[74px] sm:w-[88px] sm:h-[88px] rounded-2xl flex flex-col items-center justify-center p-1.5 transition-all duration-150 group-active:scale-95 shadow-xs ${
                    isActive
                      ? `${tile.activeClass} ring-2 ring-[#1C1917]/15 shadow-sm`
                      : `${tile.idleClass} border border-[#E9D5FF]/80 hover:border-[#8B1E24]/50`
                  }`}
                >
                  <span className="text-[9px] sm:text-[10px] font-black leading-none tracking-wider">
                    {tile.topLabel}
                  </span>
                  <span className="text-[9px] sm:text-[10px] font-black leading-tight tracking-wider mb-0.5">
                    {tile.bottomLabel}
                  </span>
                  <div className="mt-0.5">{tile.icon}</div>
                </div>
                <span
                  className={`h-[3px] w-10 rounded-full transition-opacity ${
                    isActive ? 'bg-[#1C1917] opacity-100' : 'opacity-0'
                  }`}
                  aria-hidden="true"
                />
              </button>
            );
          })}
        </div>
      </section>

      {/* Section C: Amazon-style Grouped 2×2 "Deals for you" Cards */}
      <section className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8">
        <div className="flex items-stretch gap-3 overflow-x-auto no-scrollbar pb-1 snap-x lg:grid lg:grid-cols-3 lg:overflow-visible">
          {dealGroups.map((group) => (
            <div
              key={group.id}
              className="shrink-0 w-[308px] sm:w-[348px] lg:w-auto snap-start bg-white border border-[#E5E0D8] rounded-2xl p-3.5 shadow-xs flex flex-col"
            >
              <button
                type="button"
                onClick={group.onViewAll}
                className="flex items-center justify-between gap-2 mb-3 text-left group focus:outline-none"
              >
                <div>
                  <h3 className="text-base sm:text-lg font-bold text-[#1C1917] leading-tight group-hover:text-[#8B1E24] transition-colors">
                    {group.title}
                  </h3>
                  <p className="text-[11px] text-[#78716C]">{group.subtitle}</p>
                </div>
                <span className="w-7 h-7 rounded-full bg-[#F5F2EE] flex items-center justify-center text-[#1C1917] group-hover:bg-[#8B1E24] group-hover:text-white transition-colors shrink-0">
                  <ChevronRight className="w-4 h-4" />
                </span>
              </button>

              <div className="grid grid-cols-2 gap-2.5 flex-1">
                {group.items.map((item, idx) => {
                  const off = calcDiscountPct(item);
                  const showCountdown = group.timed && idx % 2 === 1;
                  return (
                    <div
                      key={`${group.id}_${item.id}_${idx}`}
                      className="flex flex-col rounded-xl bg-[#F7F6F4] p-2 border border-[#ECE8E2] hover:border-[#8B1E24]/50 transition-colors"
                    >
                      <button
                        type="button"
                        onClick={() => onOpenProduct(item)}
                        className="w-full aspect-square rounded-lg overflow-hidden bg-white flex items-center justify-center p-1 focus:outline-none group"
                      >
                        <SafeCardImg
                          src={item.galleryImages?.[0] || item.imageUrl}
                          alt={item.name}
                          className="w-full h-full object-contain transition-transform duration-200 group-hover:scale-105"
                        />
                      </button>

                      <div className="mt-2 space-y-1">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="inline-flex items-center px-2 py-0.5 rounded bg-[#B91C1C] text-white text-[10px] font-bold leading-tight tabular-nums">
                            {off > 0
                              ? `${off}% off`
                              : `₹${item.priceInr.toLocaleString('en-IN')}`}
                          </span>
                          {off > 0 && (
                            <span className="font-mono text-[10px] font-semibold text-[#1C1917] tabular-nums">
                              ₹{item.priceInr.toLocaleString('en-IN')}
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] font-semibold text-[#B91C1C] leading-tight tabular-nums truncate">
                          {showCountdown ? `Ends in ${timeLeft}` : 'Limited time deal'}
                        </p>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Section D: Emerald "Everyday Handloom Picks" Banner (matches green banner strip in screenshot 2) */}
      {dailyHandloomPicks.length >= 2 && (
        <section className="max-w-7xl mx-auto px-0 sm:px-6 lg:px-8">
          <div className="bg-[#0F766E] sm:rounded-2xl overflow-hidden shadow-xs">
            <button
              type="button"
              onClick={() => {
                onSelectCategory('Salwar Suit');
                onScrollToCatalog();
              }}
              className="w-full px-4 sm:px-6 py-3 flex items-center justify-between text-left text-white hover:bg-[#115E59] transition-colors"
            >
              <span className="inline-flex items-center gap-2 text-base sm:text-lg font-bold tracking-tight">
                <Sparkles className="w-4 h-4 text-[#FDE68A]" />
                Handloom &amp; everyday picks for you
              </span>
              <ChevronRight className="w-5 h-5 text-white shrink-0" />
            </button>

            <div className="bg-white p-3 sm:p-4 grid grid-cols-2 lg:grid-cols-4 gap-3 border-t border-[#0F766E]/20">
              {dailyHandloomPicks.map((item) => {
                const off = calcDiscountPct(item);
                return (
                  <button
                    key={`daily_${item.id}`}
                    type="button"
                    onClick={() => onOpenProduct(item)}
                    className="text-left rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] p-2.5 hover:border-[#0F766E] transition-colors flex flex-col justify-between group"
                  >
                    <div className="aspect-[4/3] w-full rounded-lg bg-white overflow-hidden flex items-center justify-center p-1">
                      <SafeCardImg
                        src={item.galleryImages?.[0] || item.imageUrl}
                        alt={item.name}
                        className="w-full h-full object-contain transition-transform duration-200 group-hover:scale-105"
                      />
                    </div>
                    <div className="mt-2">
                      <p className="text-xs font-semibold text-[#1C1917] truncate">
                        {item.name}
                      </p>
                      <div className="mt-0.5 flex items-center gap-1.5 tabular-nums">
                        <span className="font-mono text-xs font-bold text-[#0F766E]">
                          ₹{item.priceInr.toLocaleString('en-IN')}
                        </span>
                        {off > 0 && (
                          <span className="text-[10px] font-bold text-[#B91C1C]">
                            {off}% off
                          </span>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </section>
      )}
    </div>
  );
};
