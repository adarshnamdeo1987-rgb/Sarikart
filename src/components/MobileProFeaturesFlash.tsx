import React, { useState } from 'react';
import {
  BookOpen,
  Gift,
  Headphones,
  MessageCircle,
  Phone,
  Share2,
  Truck,
  X,
} from 'lucide-react';
import { DEFAULT_PRO_SUITE_CONFIG } from '../data/storeDefaults';
import type { StorePage, StoreSettings } from '../types';

interface MobileProFeaturesFlashProps {
  storeSettings: StoreSettings;
  pages: StorePage[];
}

export const MobileProFeaturesFlash: React.FC<MobileProFeaturesFlashProps> = ({
  storeSettings,
  pages,
}) => {
  const [activePage, setActivePage] = useState<StorePage | null>(null);
  const proSuite = storeSettings.proSuite || DEFAULT_PRO_SUITE_CONFIG;
  const refer = proSuite.referAndEarn || DEFAULT_PRO_SUITE_CONFIG.referAndEarn;
  const support = proSuite.premiumSupport || DEFAULT_PRO_SUITE_CONFIG.premiumSupport;
  const activeCouriers = (
    proSuite.logisticsProviders || DEFAULT_PRO_SUITE_CONFIG.logisticsProviders
  ).filter((p) => p.enabled);
  const livePages = pages.filter((p) => p.published);

  const shareUrl =
    typeof window !== 'undefined' ? window.location.origin : 'https://sari-ka.ai.studio';
  const referShareText = encodeURIComponent(
    `${refer.headline}\n${refer.shareNote}\nShop now: ${shareUrl}`
  );
  const safeGroupUrl =
    support.whatsappGroupUrl && /^https?:\/\//i.test(support.whatsappGroupUrl)
      ? support.whatsappGroupUrl
      : `https://wa.me/${storeSettings.whatsappNumber || '917028984796'}`;

  if (!refer.enabled && livePages.length === 0 && activeCouriers.length === 0 && !support.enabled) {
    return null;
  }

  return (
    <section className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 space-y-3 py-3">
      {/* Refer & Earn + Priority Support Flash Row */}
      {(refer.enabled || support.enabled) && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {refer.enabled && (
            <div className="bg-white border border-[#E5E0D8] p-4 flex items-center justify-between gap-3">
              <div className="flex items-start gap-3 min-w-0">
                <div className="p-2 bg-[#FAF8F5] border border-[#E5E0D8] text-[#8B1E24] shrink-0">
                  <Gift className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-[#8B1E24]">REFER &amp; EARN</p>
                  <p className="text-sm font-semibold text-[#1C1917] truncate">
                    {refer.headline}
                  </p>
                  <p className="text-[11px] text-[#57534E] line-clamp-2 mt-0.5">
                    Friend gets ₹{refer.friendDiscountInr} off orders ₹{refer.minOrderInr}+ · You earn ₹{refer.rewardInr}
                  </p>
                </div>
              </div>
              <a
                href={`https://wa.me/?text=${referShareText}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-2 bg-[#8B1E24] text-white text-[11px] font-semibold hover:bg-[#6E161B] shrink-0 whitespace-nowrap"
              >
                <Share2 className="w-3.5 h-3.5" />
                Share
              </a>
            </div>
          )}

          {support.enabled && (
            <div className="bg-white border border-[#E5E0D8] p-4 flex items-center justify-between gap-3">
              <div className="flex items-start gap-3 min-w-0">
                <div className="p-2 bg-[#F0FDF4] border border-[#BBF7D0] text-[#166534] shrink-0">
                  <Headphones className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-[#166534]">PRIORITY SUPPORT</p>
                  <p className="text-sm font-semibold text-[#1C1917] truncate">
                    {support.badgeText || 'WhatsApp Group & Call Help'}
                  </p>
                  <p className="text-[11px] text-[#57534E] mt-0.5">
                    {support.callHours || 'Daily · 10:30 AM – 8:30 PM IST'}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <a
                  href={`tel:+91${support.supportPhone || storeSettings.phone}`}
                  aria-label="Call Support"
                  className="p-2 border border-[#E5E0D8] bg-[#FAF8F5] text-[#1C1917] hover:border-[#8B1E24]"
                >
                  <Phone className="w-3.5 h-3.5" />
                </a>
                <a
                  href={safeGroupUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 px-2.5 py-2 bg-[#166534] text-white text-[11px] font-semibold hover:bg-[#14532D] whitespace-nowrap"
                >
                  <MessageCircle className="w-3.5 h-3.5" />
                  WhatsApp
                </a>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Logistics Partners Trust Strip */}
      {activeCouriers.length > 0 && (
        <div className="bg-white border border-[#E5E0D8] px-4 py-2.5 flex items-center gap-2 overflow-x-auto no-scrollbar">
          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#8B1E24] shrink-0 pr-2 border-r border-[#E5E0D8]">
            <Truck className="w-3.5 h-3.5" />
            Delivery Partners
          </span>
          {activeCouriers.map((partner) => (
            <span
              key={partner.id}
              className="text-[11px] text-[#44403C] bg-[#FAF8F5] border border-[#E5E0D8] px-2 py-0.5 whitespace-nowrap shrink-0"
            >
              {partner.name}
            </span>
          ))}
        </div>
      )}

      {/* Pages & Blogs Flash Strip */}
      {livePages.length > 0 && (
        <div className="space-y-2">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-[#1C1917]">
            <BookOpen className="w-3.5 h-3.5 text-[#8B1E24]" />
            Boutique Guides, Pages &amp; Blogs
          </div>
          <div className="flex gap-3 overflow-x-auto pb-1 no-scrollbar">
            {livePages.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setActivePage(p)}
                className="min-w-[230px] max-w-[260px] text-left bg-white border border-[#E5E0D8] hover:border-[#8B1E24] p-3 shrink-0 transition-colors"
              >
                <p className="text-[10px] font-semibold text-[#8B1E24] uppercase tracking-wide">
                  {p.type}
                </p>
                <p className="text-sm font-semibold text-[#1C1917] line-clamp-1 mt-0.5">
                  {p.title}
                </p>
                <p className="text-[11px] text-[#57534E] line-clamp-2 mt-1">{p.excerpt}</p>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Blog / Page Reader Modal */}
      {activePage && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="bg-white border border-[#E5E0D8] max-w-lg w-full max-h-[85vh] overflow-y-auto">
            <div className="sticky top-0 bg-white border-b border-[#E5E0D8] px-5 py-3 flex items-center justify-between">
              <span className="text-[11px] font-semibold text-[#8B1E24] uppercase tracking-wide">
                {activePage.type} · {activePage.author || 'SARI-KA Atelier'}
              </span>
              <button
                type="button"
                onClick={() => setActivePage(null)}
                aria-label="Close article"
                className="p-1 text-[#57534E] hover:text-[#1C1917]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3">
              {activePage.coverImage &&
                (/^https?:\/\//i.test(activePage.coverImage) ||
                  activePage.coverImage.startsWith('/')) && (
                  <img
                    src={activePage.coverImage}
                    alt={activePage.title}
                    referrerPolicy="no-referrer"
                    className="w-full h-44 object-cover border border-[#E5E0D8]"
                  />
                )}
              <h3 className="font-display text-2xl font-semibold text-[#1C1917]">
                {activePage.title}
              </h3>
              <p className="text-xs font-medium text-[#57534E]">{activePage.excerpt}</p>
              <div className="text-sm leading-relaxed text-[#292524] whitespace-pre-line pt-2 border-t border-[#E5E0D8]">
                {activePage.content}
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
