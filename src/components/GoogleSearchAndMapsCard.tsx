import React, { useState } from 'react';
import { Check, Copy, ExternalLink, Globe, MapPin, Search } from 'lucide-react';
import type { StoreSettings } from '../types';
import { isRetiredOrigin, SHARED_LIVE_ORIGIN } from './LiveAppLinksPanel';

interface GoogleSearchAndMapsCardProps {
  storeSettings?: StoreSettings;
  onNotify?: (msg: string) => void;
}

export const GoogleSearchAndMapsCard: React.FC<GoogleSearchAndMapsCardProps> = ({
  storeSettings,
  onNotify,
}) => {
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [customUrl, setCustomUrl] = useState<string>(() => {
    if (typeof window !== 'undefined') {
      const saved = (window.localStorage.getItem('sarika_deployed_origin') || '').trim();
      if (saved && isRetiredOrigin(saved)) {
        try {
          window.localStorage.removeItem('sarika_deployed_origin');
        } catch {
          // ignore storage errors
        }
        return SHARED_LIVE_ORIGIN;
      }
      if (/^https:\/\//i.test(saved)) return saved.replace(/\/+$/, '');
      if (window.location.origin.includes('ais-dev-')) return SHARED_LIVE_ORIGIN;
      return window.location.origin;
    }
    return SHARED_LIVE_ORIGIN;
  });

  const cleanBase = (customUrl.trim() || SHARED_LIVE_ORIGIN).replace(/\/+$/, '');
  const mapsSearchUrl = 'https://www.google.com/maps/search/?api=1&query=24.5764,80.8322';

  const resources = [
    { key: 'sitemap', label: 'XML Sitemap (Submit to Search Console)', value: `${cleanBase}/sitemap.xml` },
    { key: 'robots', label: 'Robots Policy (Blocks Admin Portal from Google)', value: `${cleanBase}/robots.txt` },
    { key: 'llms', label: 'AI Discovery File (llms.txt)', value: `${cleanBase}/llms.txt` },
    { key: 'maps', label: 'Google Maps Pin URL', value: mapsSearchUrl },
  ];

  const handleCopy = async (key: string, value: string, label: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      onNotify?.(`Copied ${label}.`);
      window.setTimeout(() => setCopiedKey(null), 2000);
    } catch {
      onNotify?.(`Copy manually: ${value}`);
    }
  };

  return (
    <div className="bg-white border border-[#E5E0D8] p-6 space-y-5">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-[#8B1E24]">
            Free Search Discovery · Google Maps · Search Console
          </p>
          <h2 className="font-display text-2xl font-semibold text-[#1C1917] mt-0.5">
            Make SARI-KA Easy to Find on Google (Free)
          </h2>
          <p className="text-xs text-[#57534E] mt-1 max-w-2xl">
            Structured store data, local Satna geo tags, FAQ rich snippets, sitemap, and robots rules are already built in so your published link ranks cleanly on Google Search and AI search.
          </p>
        </div>

        <div className="flex flex-wrap gap-2 shrink-0">
          <a
            href="https://search.google.com/search-console/about"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-3 py-2 border border-[#1C1917] bg-white text-xs font-medium text-[#1C1917] hover:bg-[#FAF8F5] whitespace-nowrap"
          >
            <Search className="w-3.5 h-3.5" />
            Search Console
            <ExternalLink className="w-3 h-3" />
          </a>
          <a
            href="https://business.google.com/"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-3 py-2 bg-[#8B1E24] text-white text-xs font-medium hover:bg-[#6E161B] whitespace-nowrap"
          >
            <MapPin className="w-3.5 h-3.5" />
            Google Business Profile
            <ExternalLink className="w-3 h-3" />
          </a>
        </div>
      </div>

      <div className="p-3.5 bg-[#FAF8F5] border border-[#E5E0D8] space-y-1.5">
        <label
          htmlFor="seo-public-origin"
          className="flex items-center gap-1.5 text-xs font-medium text-[#1C1917]"
        >
          <Globe className="w-3.5 h-3.5 text-[#8B1E24]" />
          Your Published Public URL (e.g. sari-ka.ai.studio or your live domain)
        </label>
        <input
          id="seo-public-origin"
          type="url"
          value={customUrl}
          onChange={(e) => {
            const val = e.target.value;
            setCustomUrl(val);
            try {
              const cleaned = val.trim().replace(/\/+$/, '');
              if (isRetiredOrigin(cleaned)) {
                window.localStorage.removeItem('sarika_deployed_origin');
              } else {
                window.localStorage.setItem('sarika_deployed_origin', cleaned);
              }
            } catch {
              // ignore storage errors
            }
          }}
          placeholder="https://sari-ka.ai.studio"
          className="w-full sm:max-w-md px-3 py-1.5 bg-white border border-[#E5E0D8] font-mono text-xs text-[#1C1917]"
        />
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {resources.map((item) => (
          <div
            key={item.key}
            className="p-3 border border-[#E5E0D8] bg-[#FAF8F5] flex items-center justify-between gap-2"
          >
            <div className="min-w-0">
              <p className="text-[11px] font-medium text-[#57534E]">{item.label}</p>
              <p className="font-mono text-[11px] text-[#1C1917] truncate mt-0.5">{item.value}</p>
            </div>
            <button
              type="button"
              onClick={() => void handleCopy(item.key, item.value, item.label)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-white border border-[#E5E0D8] text-[11px] font-medium text-[#1C1917] hover:border-[#8B1E24] shrink-0"
            >
              {copiedKey === item.key ? (
                <Check className="w-3 h-3 text-[#166534]" />
              ) : (
                <Copy className="w-3 h-3" />
              )}
              Copy
            </button>
          </div>
        ))}
      </div>

      <ol className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs text-[#44403C]">
        <li className="p-3 border border-[#E5E0D8] bg-white">
          <strong className="text-[#1C1917]">1. Publish Your Live Free URL:</strong> Click Publish in AI Studio and claim a short slug like <span className="font-mono">sari-ka.ai.studio</span> (if available) or deploy free on Firebase Hosting (<span className="font-mono">web.app</span>).
        </li>
        <li className="p-3 border border-[#E5E0D8] bg-white">
          <strong className="text-[#1C1917]">2. List on Google Maps (Free):</strong> Open Google Business Profile using the exact name <em>SARI-KA</em>, Satna address, phone <span className="font-mono">+91 {storeSettings?.phone || '7028984796'}</span>, and your live website URL.
        </li>
        <li className="p-3 border border-[#E5E0D8] bg-white">
          <strong className="text-[#1C1917]">3. Verify in Search Console:</strong> Add your live URL using the HTML meta tag option, put the verification code in <span className="font-mono">GOOGLE_SITE_VERIFICATION</span>, republish, and submit <span className="font-mono">sitemap.xml</span>.
        </li>
        <li className="p-3 border border-[#E5E0D8] bg-white">
          <strong className="text-[#1C1917]">4. Build Free Local Signals:</strong> Put your live link in your Instagram bio, WhatsApp Business profile, and Satna shop QR standee — and ask happy customers for Google Maps reviews with photos.
        </li>
      </ol>
    </div>
  );
};
