import React, { useMemo, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  MessageCircle,
  Share,
  ShieldCheck,
  Smartphone,
  X,
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import type { StoreSettings } from '../types';
import { SHARED_LIVE_ORIGIN } from './LiveAppLinksPanel';

interface CustomerAppDownloadModalProps {
  open: boolean;
  storeSettings: StoreSettings;
  onClose: () => void;
  onOpenPrivacyPolicy?: () => void;
  onNotify?: (msg: string) => void;
}

export const CustomerAppDownloadModal: React.FC<CustomerAppDownloadModalProps> = ({
  open,
  storeSettings,
  onClose,
  onOpenPrivacyPolicy,
  onNotify,
}) => {
  const { isInstallable, isInstalled, isIOS, isAndroid, install } = usePWAInstall();
  const [copied, setCopied] = useState(false);
  const [installing, setInstalling] = useState(false);

  const rawOrigin =
    typeof window !== 'undefined' && window.location.origin
      ? window.location.origin
      : SHARED_LIVE_ORIGIN;
  const isDevPreviewOrigin = rawOrigin.includes('ais-dev-');
  const origin = isDevPreviewOrigin ? SHARED_LIVE_ORIGIN : rawOrigin;
  const host = new URL(origin).host;

  const activeDownloadUrl = `${origin}/?app=mobile&install=1`;
  const androidChromeIntentUrl = `intent://${host}/?app=mobile&install=1#Intent;scheme=https;package=com.android.chrome;end`;

  const isInsideIframe = useMemo(() => {
    try {
      return typeof window !== 'undefined' && window.self !== window.top;
    } catch {
      return true;
    }
  }, []);

  const isInAppWebView = useMemo(() => {
    if (typeof navigator === 'undefined') return false;
    return /wv|fban|fbav|instagram|whatsapp|line|snapchat|micromessenger|gsa/i.test(
      navigator.userAgent
    );
  }, []);

  if (!open) return null;

  const handleInstallNow = async () => {
    setInstalling(true);
    try {
      const accepted = await install();
      if (accepted) {
        onNotify?.(`${storeSettings.storeName || 'SARI-KA'} App installed to your device!`);
        onClose();
      }
    } finally {
      setInstalling(false);
    }
  };

  const handleCopyDownloadUrl = async () => {
    try {
      await navigator.clipboard.writeText(activeDownloadUrl);
      setCopied(true);
      onNotify?.('Copied customer app link to clipboard.');
      window.setTimeout(() => setCopied(false), 2200);
    } catch {
      onNotify?.(`Copy link: ${activeDownloadUrl}`);
    }
  };

  const waShareHref = `https://wa.me/?text=${encodeURIComponent(
    `Download the ${storeSettings.storeName || 'SARI-KA'} Shopping App for Sarees, Bridal Lehengas, Salwar Suits & Live Order Tracking:\n${activeDownloadUrl}`
  )}`;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4 overflow-y-auto no-print"
      role="dialog"
      aria-modal="true"
      aria-labelledby="customer-app-download-title"
    >
      <div className="w-full max-w-lg bg-white border border-[#E5E0D8] p-6 space-y-5">
        <div className="flex items-start justify-between gap-4 border-b border-[#E5E0D8] pb-4">
          <div className="flex items-center gap-3">
            <img
              src={storeSettings.logoUrl || '/app-logo.png'}
              alt={storeSettings.storeName || 'SARI-KA'}
              referrerPolicy="no-referrer"
              className="h-12 w-12 object-cover border border-[#E5E0D8] bg-[#FAF8F5] shrink-0"
            />
            <div>
              <p className="text-[11px] font-medium text-[#8B1E24]">
                Official Customer Application · Satna (M.P.)
              </p>
              <h2
                id="customer-app-download-title"
                className="font-display text-2xl font-semibold text-[#1C1917]"
              >
                Download {storeSettings.storeName || 'SARI-KA'} App
              </h2>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close download modal"
            className="p-1.5 text-[#57534E] hover:text-[#1C1917]"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Status & Primary Action */}
        {isInstalled ? (
          <div className="p-4 bg-[#F0FDF4] border border-[#BBF7D0] flex items-start gap-3">
            <CheckCircle2 className="w-5 h-5 text-[#166534] shrink-0 mt-0.5" />
            <div>
              <p className="text-sm font-semibold text-[#166534]">
                App Ready &amp; Installed on This Device
              </p>
              <p className="text-xs text-[#15803D] mt-1">
                You are already using the installed {storeSettings.storeName || 'SARI-KA'} application with offline catalog support.
              </p>
            </div>
          </div>
        ) : isInstallable ? (
          <div className="p-4 bg-[#FAF8F5] border border-[#8B1E24]/30 space-y-3">
            <div className="flex items-start gap-3">
              <Smartphone className="w-5 h-5 text-[#8B1E24] shrink-0 mt-0.5" />
              <div>
                <p className="text-sm font-semibold text-[#1C1917]">
                  1-Tap {isAndroid ? 'Android' : 'App'} Download Available
                </p>
                <p className="text-xs text-[#57534E] mt-0.5">
                  Install directly onto your home screen for instant opening, UPI checkout, saved wishlist, and live courier tracking.
                </p>
              </div>
            </div>
            <button
              type="button"
              disabled={installing}
              onClick={() => void handleInstallNow()}
              className="w-full inline-flex items-center justify-center gap-2 py-3 px-4 bg-[#8B1E24] text-white text-sm font-medium hover:bg-[#6E161B] disabled:opacity-60 transition-colors"
            >
              <Download className="w-4 h-4" />
              {installing ? 'Installing App...' : 'Download & Install App Now'}
            </button>
          </div>
        ) : isInsideIframe ? (
          <div className="p-4 bg-[#FAF8F5] border border-[#8B1E24]/30 space-y-3">
            <div className="flex items-start gap-3">
              <Smartphone className="w-5 h-5 text-[#8B1E24] shrink-0 mt-0.5" />
              <div>
                <p className="text-sm font-semibold text-[#1C1917]">
                  Open in Full Browser Tab to Install App
                </p>
                <p className="text-xs text-[#57534E] mt-0.5">
                  Android &amp; Desktop app installation requires opening outside the preview frame. Open in a full browser tab to trigger the 1-tap Chrome/Edge install prompt.
                </p>
              </div>
            </div>
            <a
              href={activeDownloadUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="w-full inline-flex items-center justify-center gap-2 py-3 px-4 bg-[#8B1E24] text-white text-sm font-medium hover:bg-[#6E161B] transition-colors"
            >
              <ExternalLink className="w-4 h-4" />
              Open in New Tab to Download &amp; Install
            </a>
          </div>
        ) : isIOS ? (
          <div className="p-4 bg-[#FAF8F5] border border-[#E5E0D8] space-y-2.5">
            <div className="flex items-center gap-2 text-sm font-semibold text-[#1C1917]">
              <Share className="w-4 h-4 text-[#8B1E24]" />
              <span>Install on iPhone / iPad (Safari)</span>
            </div>
            <ol className="text-xs text-[#57534E] space-y-1.5 list-decimal list-inside">
              <li>
                Tap the <strong>Share</strong> icon in the bottom or top Safari bar.
              </li>
              <li>
                Scroll down and tap <strong>Add to Home Screen</strong>.
              </li>
              <li>
                Tap <strong>Add</strong> — the {storeSettings.storeName || 'SARI-KA'} icon appears on your home screen.
              </li>
            </ol>
          </div>
        ) : (
          <div className="p-4 bg-[#FAF8F5] border border-[#E5E0D8] space-y-3">
            <div className="flex items-center gap-2 text-sm font-semibold text-[#1C1917]">
              <Smartphone className="w-4 h-4 text-[#8B1E24]" />
              <span>
                {isAndroid
                  ? isInAppWebView
                    ? 'Open in Android Chrome to Install App'
                    : 'Install SARI-KA Android App via Chrome'
                  : 'Install on Android Phone or Desktop Browser'}
              </span>
            </div>
            <ol className="text-xs text-[#57534E] space-y-1.5 list-decimal list-inside">
              {isAndroid ? (
                <>
                  <li>
                    Tap <strong>Open in Google Chrome</strong> below (QR scanners like WhatsApp or Camera Mini-Browsers block app installs).
                  </li>
                  <li>
                    In Chrome, tap the top-right menu (<strong>⋮</strong>) and choose <strong>Add to Home screen</strong> &rarr; <strong>Install</strong>.
                  </li>
                </>
              ) : (
                <>
                  <li>
                    On Android Chrome: tap browser menu (<strong>⋮</strong>) and choose <strong>Install app</strong> or <strong>Add to Home screen</strong>.
                  </li>
                  <li>
                    On Desktop Chrome / Edge: click the <strong>Install</strong> icon on the right side of the address bar.
                  </li>
                </>
              )}
            </ol>

            {isAndroid && (
              <a
                href={androidChromeIntentUrl}
                className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 bg-[#8B1E24] text-white text-xs font-medium hover:bg-[#6E161B] transition-colors"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                Open in Google Chrome (Android)
              </a>
            )}
          </div>
        )}

        {isDevPreviewOrigin && (
          <div className="p-3 bg-[#F0FDF4] border border-[#BBF7D0] text-[11px] text-[#166534] leading-relaxed">
            <strong>Public customer link active:</strong> The QR code and share link above automatically point to <span className="font-mono font-semibold">{SHARED_LIVE_ORIGIN}/?app=mobile&amp;install=1</span> so customers can scan and install directly without signing into AI Studio.
          </div>
        )}

        {/* Scannable Customer QR (helpful on Desktop to scan onto Phone) */}
        <div className="border border-[#E5E0D8] bg-[#FAF8F5] p-4 flex flex-col sm:flex-row items-center gap-4">
          <div className="p-2 bg-white border border-[#E5E0D8] shrink-0">
            <QRCodeSVG
              value={activeDownloadUrl}
              size={112}
              level="M"
              includeMargin
              bgColor="#FFFFFF"
              fgColor="#8B1E24"
            />
          </div>
          <div className="flex-1 w-full space-y-2 text-center sm:text-left">
            <p className="text-xs font-semibold text-[#1C1917]">
              Scan with Phone Camera to Download
            </p>
            <p className="text-[11px] text-[#57534E]">
              Opening on a computer? Point your phone camera at this QR code to launch the app install page directly.
            </p>
            <div className="flex items-center gap-1.5">
              <input
                type="text"
                readOnly
                value={activeDownloadUrl}
                aria-label="Customer App Download URL"
                className="flex-1 min-w-0 px-2 py-1.5 bg-white border border-[#E5E0D8] font-mono text-[10px] text-[#1C1917]"
              />
              <button
                type="button"
                onClick={() => void handleCopyDownloadUrl()}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-[#1C1917] text-white text-[11px] font-medium shrink-0"
              >
                {copied ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                {copied ? 'Copied' : 'Copy'}
              </button>
            </div>
          </div>
        </div>

        {/* Privacy & Data Assurance Strip */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#57534E] border-t border-[#E5E0D8] pt-3">
          <span className="inline-flex items-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5 text-[#166534]" />
            Isolated PII storage · Encrypted HTTPS · Zero third-party ad tracking
          </span>
          {onOpenPrivacyPolicy && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenPrivacyPolicy();
              }}
              className="text-[#8B1E24] font-medium underline underline-offset-4 hover:text-[#6E161B]"
            >
              Read Privacy Policy
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <a
            href={waShareHref}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-3 py-2 border border-[#166534] bg-[#F0FDF4] text-xs font-medium text-[#166534] hover:bg-[#DCFCE7]"
          >
            <MessageCircle className="w-3.5 h-3.5" />
            Share App via WhatsApp
          </a>

          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#1C1917] text-white text-xs font-medium hover:bg-[#332E2A]"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            Continue to Store
          </button>
        </div>
      </div>
    </div>
  );
};
