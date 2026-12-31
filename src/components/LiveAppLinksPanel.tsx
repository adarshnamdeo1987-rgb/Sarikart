import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  Laptop,
  MessageCircle,
  Printer,
  QrCode,
  Smartphone,
  X,
} from 'lucide-react';
import QRCode from 'qrcode';
import { QRCodeSVG } from 'qrcode.react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import type { StoreSettings } from '../types';

export const SHARED_LIVE_ORIGIN = 'https://sari-ka.ai.studio';

export function isRetiredOrigin(url: string): boolean {
  const lower = url.toLowerCase();
  return (
    lower.includes('operations-platf.ai.studio') ||
    lower.includes('ais-pre-jsh35phexefhtzhyttirwz')
  );
}

function readValidSavedOrigin(): string {
  if (typeof window === 'undefined') return '';
  try {
    const saved = (window.localStorage.getItem('sarika_deployed_origin') || '').trim();
    if (saved && isRetiredOrigin(saved)) {
      window.localStorage.removeItem('sarika_deployed_origin');
      return '';
    }
    return saved;
  } catch {
    return '';
  }
}

type ErpDeepLinkModule =
  | 'dashboard'
  | 'billing'
  | 'inventory'
  | 'catalogs'
  | 'orders'
  | 'courier'
  | 'notifications'
  | 'rights'
  | 'prosuite';

const ERP_MODULE_OPTIONS: Array<{
  id: ErpDeepLinkModule;
  label: string;
  query: string;
}> = [
  { id: 'dashboard', label: 'Full ERP Dashboard', query: '/?app=erp' },
  { id: 'billing', label: 'POS Counter Billing', query: '/?app=erp&module=billing' },
  { id: 'inventory', label: 'Inventory & Barcodes', query: '/?app=erp&module=inventory' },
  { id: 'catalogs', label: 'Catalogs & Live Sales', query: '/?app=erp&module=catalogs' },
  { id: 'orders', label: 'Orders & GST Invoices', query: '/?app=erp&module=orders' },
  { id: 'courier', label: 'Courier Live Dispatch', query: '/?app=erp&module=courier' },
  { id: 'notifications', label: 'Push & WhatsApp Alerts', query: '/?app=erp&module=notifications' },
  { id: 'rights', label: 'Admin Rights & RBAC', query: '/?app=erp&module=rights' },
  { id: 'prosuite', label: 'Pro Suite, Blogs & Add-ons', query: '/?app=erp&module=prosuite' },
];

function dataUrlToBlob(dataUrl: string): Blob {
  const [header, base64] = dataUrl.split(',');
  const mimeMatch = /data:([^;]+);/.exec(header || '');
  const mime = mimeMatch?.[1] || 'image/png';
  const binary = atob(base64 || '');
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mime });
}

interface LiveAppLinksPanelProps {
  storeSettings?: StoreSettings;
  onLaunchErp?: () => void;
  onLaunchErpModule?: (module: Exclude<ErpDeepLinkModule, 'dashboard'>) => void;
  onLaunchMobileCustomer?: () => void;
  onOpenCustomerDownloadPreview?: () => void;
  onNotify?: (msg: string) => void;
}

export const LiveAppLinksPanel: React.FC<LiveAppLinksPanelProps> = ({
  storeSettings,
  onLaunchErp,
  onLaunchErpModule,
  onLaunchMobileCustomer,
  onOpenCustomerDownloadPreview,
  onNotify,
}) => {
  const { isInstallable, isInstalled, install } = usePWAInstall();
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const currentOrigin =
    typeof window !== 'undefined' ? window.location.origin : SHARED_LIVE_ORIGIN;
  const isDevOrigin = currentOrigin.includes('ais-dev-');
  const hasSeparatePreviewOrigin = currentOrigin !== SHARED_LIVE_ORIGIN;

  // Default to live public URL on private dev previews, otherwise the active origin
  const [envTarget, setEnvTarget] = useState<'active' | 'shared' | 'custom'>(() => {
    const saved = readValidSavedOrigin();
    if (saved && /^https?:\/\//i.test(saved) && isDevOrigin) return 'custom';
    if (isDevOrigin) return 'shared';
    return 'active';
  });
  const [customOriginInput, setCustomOriginInput] = useState<string>(() => readValidSavedOrigin());
  const [selectedErpModule, setSelectedErpModule] =
    useState<ErpDeepLinkModule>('dashboard');
  const [standeeTarget, setStandeeTarget] = useState<
    'both' | 'desktop' | 'customer' | null
  >(null);

  const normalizedCustomOrigin = customOriginInput.trim().replace(/\/+$/, '');
  const isRetiredCustomOrigin =
    normalizedCustomOrigin.length > 0 && isRetiredOrigin(normalizedCustomOrigin);
  const hasValidCustomOrigin =
    /^https:\/\/[a-z0-9.-]+(:\d+)?$/i.test(normalizedCustomOrigin) &&
    !isRetiredCustomOrigin;

  const activeOrigin =
    envTarget === 'custom' && hasValidCustomOrigin
      ? normalizedCustomOrigin
      : envTarget === 'shared'
        ? SHARED_LIVE_ORIGIN
        : currentOrigin;

  const activeErpModuleOption =
    ERP_MODULE_OPTIONS.find((m) => m.id === selectedErpModule) ||
    ERP_MODULE_OPTIONS[0];

  const desktopAdminUrl = `${activeOrigin}${activeErpModuleOption.query}`;
  const customerDownloadUrl = `${activeOrigin}/?app=mobile&install=1`;
  const customerStoreUrl = `${activeOrigin}/?app=mobile`;

  useEffect(() => {
    const handleAfterPrint = () => {
      document.body.classList.remove('printing-barcodes');
    };
    window.addEventListener('afterprint', handleAfterPrint);
    return () => {
      window.removeEventListener('afterprint', handleAfterPrint);
      document.body.classList.remove('printing-barcodes');
    };
  }, []);

  const copyLink = async (key: string, url: string, label: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setCopiedKey(key);
      onNotify?.(`Copied ${label} link to clipboard.`);
      window.setTimeout(() => setCopiedKey(null), 2200);
    } catch {
      onNotify?.(`Copy manually: ${url}`);
    }
  };

  const downloadQrPng = async (url: string, fileName: string, label: string) => {
    try {
      const dataUrl = await QRCode.toDataURL(url, {
        width: 720,
        margin: 2,
        color: {
          dark: '#1C1917',
          light: '#FFFFFF',
        },
      });
      const blob = dataUrlToBlob(dataUrl);
      const blobUrl = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = blobUrl;
      link.download = fileName;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(blobUrl), 5000);
      onNotify?.(`Downloaded high-resolution ${label} QR PNG.`);
    } catch {
      onNotify?.(`Unable to export ${label} QR image.`);
    }
  };

  const handlePrintStandee = () => {
    document.body.classList.add('printing-barcodes');
    window.setTimeout(() => {
      window.print();
    }, 60);
  };

  const customerWhatsAppShareText = encodeURIComponent(
    `Namaste from ${storeSettings?.storeName || 'SARI-KA'}!\n\nTap to open & install our mobile shopping app (Sarees, Bridal Lehengas, Salwar Suits, Kids Wear & Live Order Tracking):\n${customerDownloadUrl}\n\nVisit us: ${storeSettings?.address || 'Jaystambh Chowk, Satna (M.P.) 485001'}`
  );

  return (
    <div className="bg-white border border-[#E5E0D8] p-6 space-y-5">
      {/* Header & Environment Switcher */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <p className="text-xs text-[#8B1E24] font-medium">
            Desktop Access &amp; Customer App QR Distribution
          </p>
          <h2 className="font-display text-2xl font-semibold text-[#1C1917] mt-0.5">
            Admin Desktop Dashboard Link &amp; Customer Download QR
          </h2>
          <p className="text-xs text-[#57534E] mt-1 max-w-2xl">
            Scan the Admin Desktop QR on counter PCs or tablets to open the live ERP dashboard directly. Print or share the Customer App QR so shoppers can scan and install the mobile app onto their phones.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {hasSeparatePreviewOrigin && (
            <div
              role="group"
              aria-label="QR Link Environment"
              className="inline-flex border border-[#E5E0D8] bg-[#FAF8F5] p-0.5"
            >
              <button
                type="button"
                onClick={() => setEnvTarget('active')}
                className={`px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                  envTarget === 'active'
                    ? 'bg-[#8B1E24] text-white'
                    : 'text-[#57534E] hover:text-[#1C1917]'
                }`}
              >
                Active App URL
              </button>
              <button
                type="button"
                onClick={() => setEnvTarget('custom')}
                className={`px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                  envTarget === 'custom'
                    ? 'bg-[#1C1917] text-white'
                    : 'text-[#57534E] hover:text-[#1C1917]'
                }`}
              >
                Deployed Public URL
              </button>
              <button
                type="button"
                onClick={() => setEnvTarget('shared')}
                className={`px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                  envTarget === 'shared'
                    ? 'bg-[#1C1917] text-white'
                    : 'text-[#57534E] hover:text-[#1C1917]'
                }`}
              >
                Live Public URL (sari-ka.ai.studio)
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={() => setStandeeTarget('both')}
            className="inline-flex items-center gap-1.5 px-3 py-2 border border-[#1C1917] bg-white text-xs font-medium text-[#1C1917] hover:bg-[#1C1917] hover:text-white transition-colors whitespace-nowrap"
          >
            <Printer className="w-3.5 h-3.5" />
            Print Counter QR Standee
          </button>
        </div>
      </div>

      {isDevOrigin && envTarget === 'active' && (
        <div className="p-3.5 bg-[#FFFBEB] border border-[#FDE68A] text-xs text-[#92400E] space-y-1">
          <p className="font-semibold">
            Private Owner Preview Active (<span className="font-mono">ais-dev-...</span>)
          </p>
          <p>
            This link only opens on devices signed into your owner Google account and shows <strong>403 Access Denied</strong> to customers. To publish a public link for customers, click <strong>Deploy app</strong> (rocket icon) in Google AI Studio&apos;s top toolbar to deploy to Cloud Run, then open your deployed <span className="font-mono">https://....run.app</span> link (or paste it under <strong>Deployed Public URL</strong>).
          </p>
        </div>
      )}

      {envTarget === 'custom' && (
        <div className="p-3.5 bg-[#FAF8F5] border border-[#E5E0D8] flex flex-col sm:flex-row sm:items-center gap-2.5">
          <div className="flex-1">
            <label
              htmlFor="deployed-public-origin"
              className="block text-[11px] font-medium text-[#1C1917] mb-1"
            >
              Paste Your Deployed Cloud Run / Public Domain URL (updates all links &amp; QRs below)
            </label>
            <input
              id="deployed-public-origin"
              type="url"
              placeholder="https://sari-ka-xxxx.asia-northeast1.run.app"
              value={customOriginInput}
              onChange={(e) => {
                const next = e.target.value;
                setCustomOriginInput(next);
                try {
                  if (isRetiredOrigin(next)) {
                    window.localStorage.removeItem('sarika_deployed_origin');
                  } else {
                    window.localStorage.setItem('sarika_deployed_origin', next.trim());
                  }
                } catch {
                  // ignore storage limits
                }
              }}
              className="w-full px-3 py-1.5 bg-white border border-[#E5E0D8] font-mono text-xs text-[#1C1917]"
            />
          </div>
          {isRetiredCustomOrigin ? (
            <p className="text-[11px] text-[#8B1E24] shrink-0">
              This old link is retired (404). Use <span className="font-mono">{SHARED_LIVE_ORIGIN}</span> instead.
            </p>
          ) : (
            !hasValidCustomOrigin &&
            customOriginInput.trim().length > 0 && (
              <p className="text-[11px] text-[#8B1E24] shrink-0">
                Enter a full <span className="font-mono">https://...</span> URL.
              </p>
            )
          )}
        </div>
      )}

      {envTarget === 'shared' && hasSeparatePreviewOrigin && (
        <div className="p-3 bg-[#F0FDF4] border border-[#BBF7D0] text-xs text-[#166534]">
          Live public link active: <span className="font-mono font-semibold">{SHARED_LIVE_ORIGIN}/?app=erp</span> — use this URL on desktop counters and share <span className="font-mono">{SHARED_LIVE_ORIGIN}/</span> with customers. (Older <span className="font-mono">sari-ka-handmade-sarees-boutique-operations-platf.ai.studio</span> and <span className="font-mono">ais-pre-...</span> links are retired and return 404.)
        </div>
      )}

      {/* 2-Column QR Cards */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Card 1: Admin Desktop Dashboard Link & QR */}
        <div className="border border-[#E5E0D8] bg-[#FAF8F5] p-5 flex flex-col justify-between gap-4">
          <div className="space-y-4">
            <div className="flex items-start justify-between gap-4">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <Laptop className="w-4 h-4 text-[#8B1E24] shrink-0" />
                  <h3 className="text-base font-semibold text-[#1C1917]">
                    Admin Desktop Dashboard Access
                  </h3>
                </div>
                <p className="text-xs text-[#57534E]">
                  Scan QR or open link on any counter desktop, laptop, or billing terminal to jump straight into the ERP dashboard.
                </p>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row items-center sm:items-start gap-4 bg-white border border-[#E5E0D8] p-4">
              <div className="p-2 bg-white border border-[#E5E0D8] shrink-0">
                <QRCodeSVG
                  value={desktopAdminUrl}
                  size={136}
                  level="M"
                  includeMargin
                  bgColor="#FFFFFF"
                  fgColor="#1C1917"
                />
              </div>

              <div className="flex-1 w-full space-y-2.5">
                <div>
                  <label
                    htmlFor="erp-qr-module-select"
                    className="block text-[11px] font-medium text-[#57534E] mb-1"
                  >
                    Desktop QR Target View
                  </label>
                  <select
                    id="erp-qr-module-select"
                    value={selectedErpModule}
                    onChange={(e) =>
                      setSelectedErpModule(e.target.value as ErpDeepLinkModule)
                    }
                    className="w-full px-2.5 py-2 border border-[#E5E0D8] bg-[#FAF8F5] text-xs font-medium text-[#1C1917]"
                  >
                    {ERP_MODULE_OPTIONS.map((opt) => (
                      <option key={opt.id} value={opt.id}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <p className="text-[11px] font-medium text-[#57534E] mb-1">
                    Direct Admin Desktop Link
                  </p>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="text"
                      readOnly
                      value={desktopAdminUrl}
                      aria-label="Direct Admin Desktop Link"
                      className="flex-1 min-w-0 px-2.5 py-1.5 bg-[#FAF8F5] border border-[#E5E0D8] font-mono text-[11px] text-[#1C1917]"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        void copyLink('erp-desktop', desktopAdminUrl, 'Admin Desktop')
                      }
                      className="inline-flex items-center gap-1 px-3 py-1.5 bg-[#1C1917] text-white text-xs font-medium shrink-0 hover:bg-[#332E2A]"
                    >
                      {copiedKey === 'erp-desktop' ? (
                        <Check className="w-3.5 h-3.5" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      Copy
                    </button>
                  </div>
                </div>

                <p className="text-[11px] text-[#78716C]">
                  Authorized staff/admin sign in with Google on desktop to unlock POS billing, inventory, barcodes &amp; courier dispatch.
                </p>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="button"
              onClick={() => {
                if (selectedErpModule !== 'dashboard' && onLaunchErpModule) {
                  onLaunchErpModule(selectedErpModule);
                } else if (onLaunchErp) {
                  onLaunchErp();
                } else {
                  window.location.assign(desktopAdminUrl);
                }
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 bg-[#1C1917] text-white text-xs font-medium hover:bg-[#332E2A] whitespace-nowrap"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              Open Here
            </button>

            <a
              href={desktopAdminUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-2 border border-[#1C1917] bg-white text-xs font-medium text-[#1C1917] hover:bg-[#FAF8F5] whitespace-nowrap"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              Open New Tab
            </a>

            <button
              type="button"
              onClick={() =>
                void downloadQrPng(
                  desktopAdminUrl,
                  `SARIKA-Admin-Desktop-QR-${selectedErpModule}.png`,
                  'Admin Desktop'
                )
              }
              className="inline-flex items-center gap-1.5 px-3 py-2 border border-[#E5E0D8] bg-white text-xs font-medium text-[#1C1917] hover:border-[#1C1917] whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              Save QR PNG
            </button>

            <button
              type="button"
              onClick={() => setStandeeTarget('desktop')}
              className="inline-flex items-center gap-1.5 px-3 py-2 border border-[#E5E0D8] bg-white text-xs font-medium text-[#1C1917] hover:border-[#1C1917] whitespace-nowrap"
            >
              <Printer className="w-3.5 h-3.5" />
              Print Desktop QR
            </button>

            {isInstallable && !isInstalled && (
              <button
                type="button"
                onClick={() => void install()}
                className="inline-flex items-center gap-1.5 px-3 py-2 border border-[#8B1E24] bg-white text-xs font-medium text-[#8B1E24] hover:bg-[#8B1E24] hover:text-white whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                Install Desktop App
              </button>
            )}
          </div>
        </div>

        {/* Card 2: Customer Mobile App Direct Download Link & QR */}
        <div className="border border-[#E5E0D8] bg-[#FAF8F5] p-5 flex flex-col justify-between gap-4">
          <div className="space-y-4">
            <div className="flex items-start justify-between gap-4">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <Smartphone className="w-4 h-4 text-[#8B1E24] shrink-0" />
                  <h3 className="text-base font-semibold text-[#1C1917]">
                    Customer App Download QR (Scan &amp; Install)
                  </h3>
                </div>
                <p className="text-xs text-[#57534E]">
                  Place this QR at the billing counter or share online. Customers scan to open and install the SARI-KA shopping app directly on Android or iPhone.
                </p>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row items-center sm:items-start gap-4 bg-white border border-[#E5E0D8] p-4">
              <div className="p-2 bg-white border border-[#8B1E24]/30 shrink-0">
                <QRCodeSVG
                  value={customerDownloadUrl}
                  size={136}
                  level="M"
                  includeMargin
                  bgColor="#FFFFFF"
                  fgColor="#8B1E24"
                />
              </div>

              <div className="flex-1 w-full space-y-2.5">
                <div>
                  <p className="text-[11px] font-medium text-[#57534E] mb-1">
                    Direct Customer App Download Link (Auto-opens Install Prompt)
                  </p>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="text"
                      readOnly
                      value={customerDownloadUrl}
                      aria-label="Direct Customer App Download Link"
                      className="flex-1 min-w-0 px-2.5 py-1.5 bg-[#FAF8F5] border border-[#E5E0D8] font-mono text-[11px] text-[#1C1917]"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        void copyLink(
                          'cust-download',
                          customerDownloadUrl,
                          'Customer App Download'
                        )
                      }
                      className="inline-flex items-center gap-1 px-3 py-1.5 bg-[#8B1E24] text-white text-xs font-medium shrink-0 hover:bg-[#6E161B]"
                    >
                      {copiedKey === 'cust-download' ? (
                        <Check className="w-3.5 h-3.5" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      Copy
                    </button>
                  </div>
                </div>

                <div>
                  <p className="text-[11px] font-medium text-[#57534E] mb-1">
                    Customer Storefront Link (Shop &amp; Track Orders)
                  </p>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="text"
                      readOnly
                      value={customerStoreUrl}
                      aria-label="Customer Storefront Link"
                      className="flex-1 min-w-0 px-2.5 py-1 bg-[#FAF8F5] border border-[#E5E0D8] font-mono text-[10px] text-[#57534E]"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        void copyLink('cust-store', customerStoreUrl, 'Customer Store')
                      }
                      className="px-2.5 py-1 border border-[#E5E0D8] bg-white text-[11px] font-medium text-[#1C1917] shrink-0"
                    >
                      {copiedKey === 'cust-store' ? 'Copied' : 'Copy'}
                    </button>
                  </div>
                </div>

                <p className="text-[11px] text-[#78716C]">
                  Supports 1-tap Android Chrome install, iOS Safari Home Screen app icon &amp; offline saree browsing.
                </p>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            {onOpenCustomerDownloadPreview ? (
              <button
                type="button"
                onClick={onOpenCustomerDownloadPreview}
                className="inline-flex items-center gap-1.5 px-3 py-2 bg-[#8B1E24] text-white text-xs font-medium hover:bg-[#6E161B] whitespace-nowrap"
              >
                <QrCode className="w-3.5 h-3.5" />
                Open Download Prompt
              </button>
            ) : (
              onLaunchMobileCustomer && (
                <button
                  type="button"
                  onClick={onLaunchMobileCustomer}
                  className="inline-flex items-center gap-1.5 px-3 py-2 bg-[#8B1E24] text-white text-xs font-medium hover:bg-[#6E161B] whitespace-nowrap"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  Open Customer App
                </button>
              )
            )}

            <button
              type="button"
              onClick={() =>
                void downloadQrPng(
                  customerDownloadUrl,
                  'SARIKA-Customer-App-Download-QR.png',
                  'Customer App Download'
                )
              }
              className="inline-flex items-center gap-1.5 px-3 py-2 border border-[#E5E0D8] bg-white text-xs font-medium text-[#1C1917] hover:border-[#8B1E24] whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              Save QR PNG
            </button>

            <button
              type="button"
              onClick={() => setStandeeTarget('customer')}
              className="inline-flex items-center gap-1.5 px-3 py-2 border border-[#E5E0D8] bg-white text-xs font-medium text-[#1C1917] hover:border-[#8B1E24] whitespace-nowrap"
            >
              <Printer className="w-3.5 h-3.5" />
              Print Customer QR
            </button>

            <a
              href={`https://wa.me/?text=${customerWhatsAppShareText}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-2 border border-[#166534] bg-[#F0FDF4] text-xs font-medium text-[#166534] hover:bg-[#DCFCE7] whitespace-nowrap"
            >
              <MessageCircle className="w-3.5 h-3.5" />
              Share on WhatsApp
            </a>
          </div>
        </div>
      </div>

      {/* Printable Counter QR Standee Modal */}
      {standeeTarget &&
        createPortal(
          <div className="barcode-print-portal fixed inset-0 z-50 bg-black/65 flex items-center justify-center p-3 sm:p-6 overflow-y-auto">
            <div className="barcode-print-shell w-full max-w-4xl bg-[#FAF8F5] border border-[#E5E0D8] max-h-[92vh] flex flex-col">
              <div className="no-print bg-white border-b border-[#E5E0D8] p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3 shrink-0">
                <div>
                  <h3 className="font-display text-2xl font-semibold text-[#1C1917]">
                    Printable Shop Counter QR Standee
                  </h3>
                  <p className="text-xs text-[#57534E] mt-0.5">
                    Print on A4 paper for your Satna showroom desk, counter terminals, or packaging inserts.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <div className="inline-flex border border-[#E5E0D8] bg-[#FAF8F5] p-0.5">
                    {(
                      [
                        { id: 'both', label: 'Both QRs' },
                        { id: 'customer', label: 'Customer App Only' },
                        { id: 'desktop', label: 'Admin Desktop Only' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setStandeeTarget(opt.id)}
                        className={`px-2.5 py-1.5 text-xs font-medium whitespace-nowrap ${
                          standeeTarget === opt.id
                            ? 'bg-[#8B1E24] text-white'
                            : 'text-[#57534E]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>

                  <button
                    type="button"
                    onClick={handlePrintStandee}
                    className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#8B1E24] text-white text-xs font-medium hover:bg-[#6E161B]"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    Print Standee
                  </button>

                  <button
                    type="button"
                    onClick={() => setStandeeTarget(null)}
                    aria-label="Close printable standee"
                    className="p-2 border border-[#E5E0D8] bg-white text-[#57534E] hover:text-[#1C1917]"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <div className="barcode-print-sheet flex-1 overflow-y-auto p-6 bg-white">
                <div className="border-b-2 border-[#8B1E24] pb-4 mb-6 flex items-center justify-between gap-4">
                  <div className="flex items-center gap-3">
                    <img
                      src={storeSettings?.logoUrl || '/app-logo.png'}
                      alt={storeSettings?.storeName || 'SARI-KA'}
                      referrerPolicy="no-referrer"
                      className="h-12 w-12 object-cover border border-[#E5E0D8] bg-white"
                    />
                    <div>
                      <h4 className="font-display text-3xl font-bold text-[#8B1E24] tracking-wide">
                        {storeSettings?.storeName || 'SARI-KA'}
                      </h4>
                      <p className="text-xs text-[#57534E]">
                        {storeSettings?.address ||
                          'Tattoo Shop Satna, Near Shiv Temple, Jaystambh Chowk, Satna (M.P.) 485001'}
                      </p>
                    </div>
                  </div>
                  <div className="text-right text-xs font-mono text-[#1C1917]">
                    <p>Ph: +91 {storeSettings?.phone || '7028984796'}</p>
                    <p className="text-[#57534E]">
                      {storeSettings?.instagramHandle || '@sarika.satna'}
                    </p>
                  </div>
                </div>

                <div
                  className={`grid gap-6 ${
                    standeeTarget === 'both'
                      ? 'grid-cols-1 md:grid-cols-2'
                      : 'grid-cols-1 max-w-md mx-auto'
                  }`}
                >
                  {(standeeTarget === 'both' || standeeTarget === 'customer') && (
                    <div className="border-2 border-[#8B1E24] p-6 text-center space-y-4 bg-[#FAF8F5]">
                      <div>
                        <p className="text-xs font-medium text-[#8B1E24]">
                          FOR CUSTOMERS · ANDROID &amp; IPHONE
                        </p>
                        <h5 className="font-display text-2xl font-semibold text-[#1C1917] mt-1">
                          Scan to Download Our Shopping App
                        </h5>
                        <p className="text-xs text-[#57534E] mt-1">
                          Browse Sarees, Bridal Lehengas, Salwar Suits &amp; Kids Wear · Order via UPI &amp; Track Live Delivery
                        </p>
                      </div>

                      <div className="inline-block p-3 bg-white border border-[#E5E0D8]">
                        <QRCodeSVG
                          value={customerDownloadUrl}
                          size={220}
                          level="H"
                          includeMargin
                          bgColor="#FFFFFF"
                          fgColor="#8B1E24"
                        />
                      </div>

                      <div className="space-y-1 text-xs text-[#1C1917]">
                        <p className="font-medium">
                          1. Point Phone Camera at QR · 2. Tap &ldquo;Install App&rdquo;
                        </p>
                        <p className="font-mono text-[10px] text-[#57534E] break-all">
                          {customerDownloadUrl}
                        </p>
                      </div>
                    </div>
                  )}

                  {(standeeTarget === 'both' || standeeTarget === 'desktop') && (
                    <div className="border-2 border-[#1C1917] p-6 text-center space-y-4 bg-[#FAF8F5]">
                      <div>
                        <p className="text-xs font-medium text-[#1C1917]">
                          FOR ADMIN &amp; BILLING COUNTERS
                        </p>
                        <h5 className="font-display text-2xl font-semibold text-[#1C1917] mt-1">
                          Scan to Open Desktop ERP Dashboard
                        </h5>
                        <p className="text-xs text-[#57534E] mt-1">
                          Target: {activeErpModuleOption.label} · POS Billing, Barcodes, Inventory &amp; Courier Dispatch
                        </p>
                      </div>

                      <div className="inline-block p-3 bg-white border border-[#E5E0D8]">
                        <QRCodeSVG
                          value={desktopAdminUrl}
                          size={220}
                          level="H"
                          includeMargin
                          bgColor="#FFFFFF"
                          fgColor="#1C1917"
                        />
                      </div>

                      <div className="space-y-1 text-xs text-[#1C1917]">
                        <p className="font-medium">
                          Open URL on Counter PC &amp; Sign In with Authorized Staff Google Account
                        </p>
                        <p className="font-mono text-[10px] text-[#57534E] break-all">
                          {desktopAdminUrl}
                        </p>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};
