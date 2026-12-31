import React, { useMemo, useState } from 'react';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import {
  BookOpen,
  Check,
  Crown,
  Diamond,
  ExternalLink,
  Gift,
  Globe,
  Headphones,
  MessageCircle,
  Package,
  Plus,
  Save,
  Smartphone,
  Sparkles,
  Trash2,
  Truck,
  UserCheck,
  Users,
  Wrench,
} from 'lucide-react';
import {
  db,
  handleFirestoreError,
  isFirestoreOfflineError,
  OperationType,
} from '../lib/firebase';
import { DEFAULT_PRO_SUITE_CONFIG } from '../data/storeDefaults';
import type {
  AddonStatus,
  LogisticsProvider,
  Order,
  ProSuiteConfig,
  Product,
  StorePage,
  StoreSettings,
} from '../types';

interface ProSuitePanelProps {
  storeSettings: StoreSettings;
  products: Product[];
  orders: Order[];
  pages: StorePage[];
  staffCount: number;
  isFullAdmin: boolean;
  onOpenRightsTab: () => void;
  onOpenWhatsappTab: () => void;
  onNotify: (msg: string) => void;
}

const ADDON_ITEMS: Array<{
  key: keyof ProSuiteConfig['addons'];
  label: string;
  desc: string;
  icon: React.FC<{ className?: string }>;
}> = [
  { key: 'logoDesign', label: 'Logo Design', desc: 'Custom boutique monogram, brand kit & invoice stamp', icon: Diamond },
  { key: 'onlineStoreSetup', label: 'Online Store Setup', desc: 'Banners, categories, UPI QR & GST configuration', icon: Wrench },
  { key: 'appPublishing', label: 'App Publishing', desc: 'Publish store URL, Play Store / PWA listing support', icon: Globe },
  { key: 'nativeApps', label: 'Native Apps', desc: 'Dedicated Android & iOS customer app build option', icon: Smartphone },
];

function slugifyTitle(title: string): string {
  return title
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 72);
}

function isSafeExternalUrl(url: string): boolean {
  const clean = url.trim();
  if (!clean) return true;
  return /^https?:\/\//i.test(clean);
}

export const ProSuitePanel: React.FC<ProSuitePanelProps> = ({
  storeSettings,
  products,
  orders,
  pages,
  staffCount,
  isFullAdmin,
  onOpenRightsTab,
  onOpenWhatsappTab,
  onNotify,
}) => {
  const initialConfig: ProSuiteConfig = useMemo(
    () => ({
      ...DEFAULT_PRO_SUITE_CONFIG,
      ...(storeSettings.proSuite || {}),
      referAndEarn: {
        ...DEFAULT_PRO_SUITE_CONFIG.referAndEarn,
        ...(storeSettings.proSuite?.referAndEarn || {}),
      },
      freeDomain: {
        ...DEFAULT_PRO_SUITE_CONFIG.freeDomain,
        ...(storeSettings.proSuite?.freeDomain || {}),
      },
      onboardingManager: {
        ...DEFAULT_PRO_SUITE_CONFIG.onboardingManager,
        ...(storeSettings.proSuite?.onboardingManager || {}),
      },
      baatAi: {
        ...DEFAULT_PRO_SUITE_CONFIG.baatAi,
        ...(storeSettings.proSuite?.baatAi || {}),
      },
      storeSetup: {
        ...DEFAULT_PRO_SUITE_CONFIG.storeSetup,
        ...(storeSettings.proSuite?.storeSetup || {}),
      },
      premiumSupport: {
        ...DEFAULT_PRO_SUITE_CONFIG.premiumSupport,
        ...(storeSettings.proSuite?.premiumSupport || {}),
      },
      logisticsProviders:
        storeSettings.proSuite?.logisticsProviders?.length
          ? storeSettings.proSuite.logisticsProviders
          : DEFAULT_PRO_SUITE_CONFIG.logisticsProviders,
      addons: {
        ...DEFAULT_PRO_SUITE_CONFIG.addons,
        ...(storeSettings.proSuite?.addons || {}),
      },
    }),
    [storeSettings.proSuite]
  );

  const [config, setConfig] = useState<ProSuiteConfig>(initialConfig);
  const [saving, setSaving] = useState(false);

  // Logistics quick-add state
  const [newCourierName, setNewCourierName] = useState('');
  const [newCourierTrackUrl, setNewCourierTrackUrl] = useState('');

  // Pages & Blogs state
  const [editingPageId, setEditingPageId] = useState<string | null>(null);
  const [pageTitle, setPageTitle] = useState('');
  const [pageSlug, setPageSlug] = useState('');
  const [pageType, setPageType] = useState<'PAGE' | 'BLOG'>('BLOG');
  const [pageExcerpt, setPageExcerpt] = useState('');
  const [pageContent, setPageContent] = useState('');
  const [pageCoverImage, setPageCoverImage] = useState('');
  const [pagePublished, setPagePublished] = useState(true);
  const [pageFeatured, setPageFeatured] = useState(true);
  const [savingPage, setSavingPage] = useState(false);
  const [confirmDeletePageId, setConfirmDeletePageId] = useState<string | null>(null);

  // Live Order Processing Charges calculation
  const feeMetrics = useMemo(() => {
    const currentYear = new Date().getFullYear();
    const annualOrders = orders.filter((ord) => {
      const ts = ord.createdAt as { toDate?: () => Date; seconds?: number } | string | undefined;
      let d: Date | null = null;
      if (ts && typeof ts === 'object' && typeof ts.toDate === 'function') d = ts.toDate();
      else if (ts && typeof ts === 'object' && typeof ts.seconds === 'number') d = new Date(ts.seconds * 1000);
      else if (typeof ts === 'string') {
        const parsed = new Date(ts);
        if (!Number.isNaN(parsed.getTime())) d = parsed;
      }
      return d ? d.getFullYear() === currentYear : true;
    });
    const sorted = [...annualOrders];
    const overThreshold = sorted.slice(config.orderFeeThreshold);
    const chargeableOrders = overThreshold.filter((o) => (o.totalInr || 0) >= config.orderFeeMinOrderInr);
    const chargeableGross = chargeableOrders.reduce((acc, o) => acc + (o.totalInr || 0), 0);
    const estimatedFeeInr = Math.round(((chargeableGross * config.orderFeePercent) / 100) * 100) / 100;
    const exemptSmallCount = annualOrders.filter((o) => (o.totalInr || 0) < config.orderFeeMinOrderInr).length;
    return {
      annualCount: annualOrders.length,
      remainingFree: Math.max(0, config.orderFeeThreshold - annualOrders.length),
      chargeableCount: chargeableOrders.length,
      estimatedFeeInr,
      exemptSmallCount,
    };
  }, [orders, config.orderFeeThreshold, config.orderFeeMinOrderInr, config.orderFeePercent]);

  const handleSaveProSuite = async (nextConfig: ProSuiteConfig = config) => {
    if (!isFullAdmin) {
      onNotify('Only store owners/admins can update Pro Business Suite settings.');
      return;
    }
    if (!isSafeExternalUrl(nextConfig.baatAi.workspaceUrl || '')) {
      onNotify('Baat.ai workspace URL must start with https:// or http://');
      return;
    }
    if (!isSafeExternalUrl(nextConfig.premiumSupport.whatsappGroupUrl || '')) {
      onNotify('WhatsApp Group URL must start with https:// or http://');
      return;
    }

    setSaving(true);
    try {
      const payload = {
        storeName: storeSettings.storeName,
        tagline: storeSettings.tagline,
        address: storeSettings.address,
        phone: storeSettings.phone,
        upiId: storeSettings.upiId,
        logoUrl: storeSettings.logoUrl,
        returnPolicy: storeSettings.returnPolicy,
        instagramHandle: storeSettings.instagramHandle,
        whatsappNumber: storeSettings.whatsappNumber,
        ...(storeSettings.catalogs?.length ? { catalogs: storeSettings.catalogs } : {}),
        ...(storeSettings.catalogImages ? { catalogImages: storeSettings.catalogImages } : {}),
        ...(storeSettings.liveSale ? { liveSale: storeSettings.liveSale } : {}),
        ...(storeSettings.whatsappAutomation
          ? { whatsappAutomation: storeSettings.whatsappAutomation }
          : {}),
        proSuite: {
          ...nextConfig,
          planLabel: nextConfig.planLabel.trim().slice(0, 60) || 'Pro Business Suite',
          maxStaffLimit: Math.max(1, Math.min(50, Math.round(Number(nextConfig.maxStaffLimit) || 25))),
          orderFeeThreshold: Math.max(0, Number(nextConfig.orderFeeThreshold) || 1000),
          orderFeePercent: Math.max(0, Math.min(10, Number(nextConfig.orderFeePercent) || 0.5)),
          orderFeeMinOrderInr: Math.max(0, Number(nextConfig.orderFeeMinOrderInr) || 100),
          logisticsProviders: nextConfig.logisticsProviders.slice(0, 15),
        },
        updatedAt: serverTimestamp(),
      };
      await setDoc(doc(db, 'storeSettings', 'main'), payload);
      setConfig(nextConfig);
      onNotify('Pro Business Suite saved & flashed live to customer mobile app!');
    } catch (err) {
      if (isFirestoreOfflineError(err)) {
        onNotify('Saved locally — will sync once Firestore reconnects.');
      } else {
        handleFirestoreError(err, OperationType.WRITE, 'storeSettings/main');
      }
    } finally {
      setSaving(false);
    }
  };

  const handleAddCourier = () => {
    const cleanName = newCourierName.trim();
    if (cleanName.length < 2) {
      onNotify('Enter a courier provider name.');
      return;
    }
    if (config.logisticsProviders.length >= 15) {
      onNotify('Maximum 15 logistics providers allowed.');
      return;
    }
    const cleanUrl = newCourierTrackUrl.trim();
    if (cleanUrl && !isSafeExternalUrl(cleanUrl)) {
      onNotify('Tracking URL template must start with https:// or http://');
      return;
    }
    const provider: LogisticsProvider = {
      id: `log_${Date.now()}`,
      name: cleanName.slice(0, 50),
      trackingUrlTemplate: cleanUrl.slice(0, 160),
      enabled: true,
    };
    const nextConfig: ProSuiteConfig = {
      ...config,
      logisticsProviders: [...config.logisticsProviders, provider],
    };
    setConfig(nextConfig);
    setNewCourierName('');
    setNewCourierTrackUrl('');
    onNotify(`Added "${provider.name}" — click Save Settings to publish.`);
  };

  const handleToggleCourier = (id: string) => {
    setConfig((prev) => ({
      ...prev,
      logisticsProviders: prev.logisticsProviders.map((p) =>
        p.id === id ? { ...p, enabled: !p.enabled } : p
      ),
    }));
  };

  const handleRemoveCourier = (id: string) => {
    setConfig((prev) => ({
      ...prev,
      logisticsProviders: prev.logisticsProviders.filter((p) => p.id !== id),
    }));
  };

  const resetPageForm = () => {
    setEditingPageId(null);
    setPageTitle('');
    setPageSlug('');
    setPageType('BLOG');
    setPageExcerpt('');
    setPageContent('');
    setPageCoverImage('');
    setPagePublished(true);
    setPageFeatured(true);
  };

  const startEditPage = (p: StorePage) => {
    setEditingPageId(p.id);
    setPageTitle(p.title);
    setPageSlug(p.slug);
    setPageType(p.type);
    setPageExcerpt(p.excerpt);
    setPageContent(p.content);
    setPageCoverImage(p.coverImage || '');
    setPagePublished(p.published);
    setPageFeatured(p.featured);
  };

  const handleSavePage = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanTitle = pageTitle.trim();
    const cleanSlug = slugifyTitle(pageSlug.trim() || cleanTitle);
    const cleanExcerpt = pageExcerpt.trim();
    const cleanContent = pageContent.trim();
    const cleanCover = pageCoverImage.trim();

    if (cleanTitle.length < 2 || cleanSlug.length < 2) {
      onNotify('Enter a valid page/blog title.');
      return;
    }
    if (cleanExcerpt.length < 2 || cleanContent.length < 10) {
      onNotify('Excerpt and content (min 10 chars) are required.');
      return;
    }
    if (cleanCover && !/^https?:\/\//i.test(cleanCover) && !cleanCover.startsWith('/')) {
      onNotify('Cover image must be a valid https:// URL or local /asset path.');
      return;
    }

    setSavingPage(true);
    try {
      const payload = {
        slug: cleanSlug,
        title: cleanTitle.slice(0, 120),
        type: pageType,
        excerpt: cleanExcerpt.slice(0, 240),
        content: cleanContent.slice(0, 5000),
        ...(cleanCover ? { coverImage: cleanCover } : {}),
        author: 'SARI-KA Atelier',
        published: pagePublished,
        featured: pageFeatured,
        updatedAt: serverTimestamp(),
      };
      if (editingPageId) {
        await updateDoc(doc(db, 'storePages', editingPageId), payload);
        onNotify(`Updated "${cleanTitle}" — live in customer app!`);
      } else {
        await addDoc(collection(db, 'storePages'), {
          ...payload,
          createdAt: serverTimestamp(),
        });
        onNotify(`Published "${cleanTitle}" — flashed in customer mobile app!`);
      }
      resetPageForm();
    } catch (err) {
      if (isFirestoreOfflineError(err)) {
        onNotify('Offline — please reconnect to save Pages & Blogs.');
      } else {
        handleFirestoreError(err, OperationType.WRITE, 'storePages');
      }
    } finally {
      setSavingPage(false);
    }
  };

  const handleDeletePage = async (id: string) => {
    try {
      await deleteDoc(doc(db, 'storePages', id));
      setConfirmDeletePageId(null);
      if (editingPageId === id) resetPageForm();
      onNotify('Page / blog removed.');
    } catch (err) {
      if (isFirestoreOfflineError(err)) {
        onNotify('Offline — unable to delete right now.');
      } else {
        handleFirestoreError(err, OperationType.DELETE, `storePages/${id}`);
      }
    }
  };

  const cycleAddonStatus = (key: keyof ProSuiteConfig['addons']) => {
    const order: AddonStatus[] = ['AVAILABLE', 'REQUESTED', 'ACTIVE'];
    setConfig((prev) => {
      const nextIdx = (order.indexOf(prev.addons[key]) + 1) % order.length;
      return {
        ...prev,
        addons: {
          ...prev.addons,
          [key]: order[nextIdx],
        },
      };
    });
  };

  return (
    <div className="space-y-6">
      {/* Header & Save Bar */}
      <div className="bg-white border border-[#E5E0D8] p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#8B1E24]">
            <Crown className="w-4 h-4" />
            {config.planLabel} · All Pro Plan Features Active
          </div>
          <h2 className="font-display text-2xl sm:text-3xl font-semibold text-[#1C1917] mt-0.5">
            Growth Suite, Blogs, Refer &amp; Earn, Logistics &amp; Add-ons
          </h2>
          <p className="text-xs text-[#57534E] mt-1">
            Control every business feature from one dashboard. Enabled offers, pages, blogs, courier partners, and priority WhatsApp support flash live inside the customer mobile app.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void handleSaveProSuite()}
          disabled={saving || !isFullAdmin}
          className="inline-flex items-center justify-center gap-2 px-5 py-2.5 bg-[#8B1E24] text-white text-xs font-semibold hover:bg-[#6E161B] disabled:opacity-50 shrink-0"
        >
          <Save className="w-4 h-4" />
          {saving ? 'Saving...' : 'Save & Flash to Mobile App'}
        </button>
      </div>

      {/* KPI Strip: Unlimited Products, 25 Staff, Order Processing Charges, Active Pages */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-[#E5E0D8] p-4 space-y-1">
          <div className="flex items-center gap-1.5 text-[11px] font-medium text-[#78716C]">
            <Package className="w-3.5 h-3.5 text-[#8B1E24]" />
            Unlimited Products
          </div>
          <p className="font-mono text-2xl font-bold text-[#1C1917]">
            {products.length} <span className="text-xs font-normal text-[#166534]">/ ∞ Unlimited</span>
          </p>
          <p className="text-[11px] text-[#57534E]">No catalog size limit in store</p>
        </div>

        <div className="bg-white border border-[#E5E0D8] p-4 space-y-1">
          <div className="flex items-center justify-between text-[11px] font-medium text-[#78716C]">
            <span className="inline-flex items-center gap-1.5">
              <Users className="w-3.5 h-3.5 text-[#8B1E24]" />
              Staff Accounts
            </span>
            <button
              type="button"
              onClick={onOpenRightsTab}
              className="text-[#8B1E24] underline text-[10px]"
            >
              Manage
            </button>
          </div>
          <p className="font-mono text-2xl font-bold text-[#1C1917]">
            {staffCount} <span className="text-xs font-normal text-[#57534E]">/ {config.maxStaffLimit} max</span>
          </p>
          <p className="text-[11px] text-[#57534E]">Delivery boy, catalog &amp; order roles</p>
        </div>

        <div className="bg-white border border-[#E5E0D8] p-4 space-y-1">
          <div className="flex items-center gap-1.5 text-[11px] font-medium text-[#78716C]">
            <Sparkles className="w-3.5 h-3.5 text-[#8B1E24]" />
            Order Processing Charges
          </div>
          <p className="font-mono text-2xl font-bold text-[#1C1917]">
            ₹{feeMetrics.estimatedFeeInr.toLocaleString('en-IN')}
          </p>
          <p className="text-[11px] text-[#57534E]">
            {feeMetrics.remainingFree > 0
              ? `${feeMetrics.remainingFree} free orders left (0.5% after ${config.orderFeeThreshold}/yr; <₹${config.orderFeeMinOrderInr} exempt)`
              : `${feeMetrics.chargeableCount} orders billed @ ${config.orderFeePercent}%`}
          </p>
        </div>

        <div className="bg-white border border-[#E5E0D8] p-4 space-y-1">
          <div className="flex items-center gap-1.5 text-[11px] font-medium text-[#78716C]">
            <BookOpen className="w-3.5 h-3.5 text-[#8B1E24]" />
            Pages &amp; Blogs Live
          </div>
          <p className="font-mono text-2xl font-bold text-[#1C1917]">
            {pages.filter((p) => p.published).length}{' '}
            <span className="text-xs font-normal text-[#57534E]">published</span>
          </p>
          <p className="text-[11px] text-[#57534E]">Visible inside customer mobile app</p>
        </div>
      </div>

      {/* Row 1: Refer & Earn + Baat.ai WhatsApp Integration */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white border border-[#E5E0D8] p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Gift className="w-4 h-4 text-[#8B1E24]" />
              <h3 className="font-display text-xl font-semibold text-[#1C1917]">
                Refer and Earn
              </h3>
            </div>
            <label className="inline-flex items-center gap-2 text-xs font-medium cursor-pointer">
              <input
                type="checkbox"
                checked={config.referAndEarn.enabled}
                onChange={(e) =>
                  setConfig((prev) => ({
                    ...prev,
                    referAndEarn: { ...prev.referAndEarn, enabled: e.target.checked },
                  }))
                }
                className="accent-[#8B1E24]"
              />
              Flash on Mobile App
            </label>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="block text-[11px] text-[#57534E] mb-1">Referrer Reward (₹)</label>
              <input
                type="number"
                min={0}
                value={config.referAndEarn.rewardInr}
                onChange={(e) =>
                  setConfig((prev) => ({
                    ...prev,
                    referAndEarn: { ...prev.referAndEarn, rewardInr: Number(e.target.value) || 0 },
                  }))
                }
                className="w-full px-2.5 py-1.5 border border-[#E5E0D8] font-mono text-xs"
              />
            </div>
            <div>
              <label className="block text-[11px] text-[#57534E] mb-1">Friend Discount (₹)</label>
              <input
                type="number"
                min={0}
                value={config.referAndEarn.friendDiscountInr}
                onChange={(e) =>
                  setConfig((prev) => ({
                    ...prev,
                    referAndEarn: { ...prev.referAndEarn, friendDiscountInr: Number(e.target.value) || 0 },
                  }))
                }
                className="w-full px-2.5 py-1.5 border border-[#E5E0D8] font-mono text-xs"
              />
            </div>
            <div>
              <label className="block text-[11px] text-[#57534E] mb-1">Min Order (₹)</label>
              <input
                type="number"
                min={0}
                value={config.referAndEarn.minOrderInr}
                onChange={(e) =>
                  setConfig((prev) => ({
                    ...prev,
                    referAndEarn: { ...prev.referAndEarn, minOrderInr: Number(e.target.value) || 0 },
                  }))
                }
                className="w-full px-2.5 py-1.5 border border-[#E5E0D8] font-mono text-xs"
              />
            </div>
          </div>

          <input
            type="text"
            value={config.referAndEarn.headline}
            onChange={(e) =>
              setConfig((prev) => ({
                ...prev,
                referAndEarn: { ...prev.referAndEarn, headline: e.target.value },
              }))
            }
            placeholder="Refer a Friend & Earn ₹250"
            className="w-full px-3 py-2 border border-[#E5E0D8] text-xs"
          />

          <textarea
            rows={2}
            value={config.referAndEarn.shareNote}
            onChange={(e) =>
              setConfig((prev) => ({
                ...prev,
                referAndEarn: { ...prev.referAndEarn, shareNote: e.target.value },
              }))
            }
            className="w-full px-3 py-2 border border-[#E5E0D8] text-xs"
          />
        </div>

        <div className="bg-white border border-[#E5E0D8] p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <MessageCircle className="w-4 h-4 text-[#166534]" />
              <h3 className="font-display text-xl font-semibold text-[#1C1917]">
                WhatsApp Integration (Baat.ai)
              </h3>
            </div>
            <label className="inline-flex items-center gap-2 text-xs font-medium cursor-pointer">
              <input
                type="checkbox"
                checked={config.baatAi.enabled}
                onChange={(e) =>
                  setConfig((prev) => ({
                    ...prev,
                    baatAi: { ...prev.baatAi, enabled: e.target.checked },
                  }))
                }
                className="accent-[#166534]"
              />
              Active
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] text-[#57534E] mb-1">WhatsApp Business Number</label>
              <input
                type="text"
                value={config.baatAi.phoneNumber || ''}
                onChange={(e) =>
                  setConfig((prev) => ({
                    ...prev,
                    baatAi: { ...prev.baatAi, phoneNumber: e.target.value },
                  }))
                }
                placeholder="917028984796"
                className="w-full px-2.5 py-1.5 border border-[#E5E0D8] font-mono text-xs"
              />
            </div>
            <div>
              <label className="block text-[11px] text-[#57534E] mb-1">Baat.ai Workspace URL</label>
              <input
                type="url"
                value={config.baatAi.workspaceUrl || ''}
                onChange={(e) =>
                  setConfig((prev) => ({
                    ...prev,
                    baatAi: { ...prev.baatAi, workspaceUrl: e.target.value },
                  }))
                }
                placeholder="https://app.baat.ai/..."
                className="w-full px-2.5 py-1.5 border border-[#E5E0D8] text-xs"
              />
            </div>
          </div>

          <textarea
            rows={2}
            value={config.baatAi.autoReplyNote || ''}
            onChange={(e) =>
              setConfig((prev) => ({
                ...prev,
                baatAi: { ...prev.baatAi, autoReplyNote: e.target.value },
              }))
            }
            placeholder="Default WhatsApp greeting message"
            className="w-full px-3 py-2 border border-[#E5E0D8] text-xs"
          />

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <p className="text-[11px] text-[#78716C]">
              API tokens stay server-side only (never stored here).
            </p>
            <button
              type="button"
              onClick={onOpenWhatsappTab}
              className="px-3 py-1.5 border border-[#166534] bg-[#F0FDF4] text-[#166534] text-xs font-medium hover:bg-[#DCFCE7]"
            >
              Open Twice-Weekly Broadcasts
            </button>
          </div>
        </div>
      </div>

      {/* Row 2: Free .in Domain, Onboarding Manager, Store Setup, Premium Support */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white border border-[#E5E0D8] p-4 space-y-2.5">
          <div className="flex items-center gap-2 text-xs font-semibold text-[#1C1917]">
            <Globe className="w-4 h-4 text-[#8B1E24]" />
            Free .in Domain (1st Year)
          </div>
          <input
            type="text"
            value={config.freeDomain.domainName}
            onChange={(e) =>
              setConfig((prev) => ({
                ...prev,
                freeDomain: { ...prev.freeDomain, domainName: e.target.value },
              }))
            }
            placeholder="sari-ka.in"
            className="w-full px-2.5 py-1.5 border border-[#E5E0D8] font-mono text-xs"
          />
          <select
            value={config.freeDomain.status}
            onChange={(e) =>
              setConfig((prev) => ({
                ...prev,
                freeDomain: {
                  ...prev.freeDomain,
                  status: e.target.value as ProSuiteConfig['freeDomain']['status'],
                },
              }))
            }
            className="w-full px-2.5 py-1.5 border border-[#E5E0D8] text-xs bg-[#FAF8F5]"
          >
            <option value="NOT_CLAIMED">Not Claimed Yet</option>
            <option value="CLAIMED">Claimed</option>
            <option value="CONNECTED">Connected Live</option>
          </select>
        </div>

        <div className="bg-white border border-[#E5E0D8] p-4 space-y-2.5">
          <div className="flex items-center gap-2 text-xs font-semibold text-[#1C1917]">
            <UserCheck className="w-4 h-4 text-[#8B1E24]" />
            Onboarding Manager
          </div>
          <input
            type="text"
            value={config.onboardingManager.name}
            onChange={(e) =>
              setConfig((prev) => ({
                ...prev,
                onboardingManager: { ...prev.onboardingManager, name: e.target.value },
              }))
            }
            placeholder="Manager Name"
            className="w-full px-2.5 py-1.5 border border-[#E5E0D8] text-xs"
          />
          <input
            type="text"
            value={config.onboardingManager.phone}
            onChange={(e) =>
              setConfig((prev) => ({
                ...prev,
                onboardingManager: { ...prev.onboardingManager, phone: e.target.value },
              }))
            }
            placeholder="Phone / WhatsApp"
            className="w-full px-2.5 py-1.5 border border-[#E5E0D8] font-mono text-xs"
          />
        </div>

        <div className="bg-white border border-[#E5E0D8] p-4 space-y-2.5">
          <div className="flex items-center gap-2 text-xs font-semibold text-[#1C1917]">
            <Wrench className="w-4 h-4 text-[#8B1E24]" />
            Store Setup by Professionals
          </div>
          <select
            value={config.storeSetup.status}
            onChange={(e) =>
              setConfig((prev) => ({
                ...prev,
                storeSetup: {
                  ...prev.storeSetup,
                  status: e.target.value as ProSuiteConfig['storeSetup']['status'],
                },
              }))
            }
            className="w-full px-2.5 py-1.5 border border-[#E5E0D8] text-xs bg-[#FAF8F5]"
          >
            <option value="NOT_STARTED">Not Started</option>
            <option value="IN_PROGRESS">In Progress</option>
            <option value="COMPLETED">Completed</option>
          </select>
          <p className="text-[11px] text-[#57534E]">
            {config.storeSetup.completedSteps} / {config.storeSetup.totalSteps} launch tasks done
          </p>
        </div>

        <div className="bg-white border border-[#E5E0D8] p-4 space-y-2.5">
          <div className="flex items-center gap-2 text-xs font-semibold text-[#1C1917]">
            <Headphones className="w-4 h-4 text-[#8B1E24]" />
            Premium Support (Group &amp; Call)
          </div>
          <input
            type="url"
            value={config.premiumSupport.whatsappGroupUrl || ''}
            onChange={(e) =>
              setConfig((prev) => ({
                ...prev,
                premiumSupport: { ...prev.premiumSupport, whatsappGroupUrl: e.target.value },
              }))
            }
            placeholder="https://chat.whatsapp.com/..."
            className="w-full px-2.5 py-1.5 border border-[#E5E0D8] text-xs"
          />
          <input
            type="text"
            value={config.premiumSupport.supportPhone}
            onChange={(e) =>
              setConfig((prev) => ({
                ...prev,
                premiumSupport: { ...prev.premiumSupport, supportPhone: e.target.value },
              }))
            }
            placeholder="Support Phone"
            className="w-full px-2.5 py-1.5 border border-[#E5E0D8] font-mono text-xs"
          />
        </div>
      </div>

      {/* Row 3: Additional Logistic Providers */}
      <div className="bg-white border border-[#E5E0D8] p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Truck className="w-4 h-4 text-[#8B1E24]" />
            <h3 className="font-display text-xl font-semibold text-[#1C1917]">
              Additional Logistic Providers ({config.logisticsProviders.filter((p) => p.enabled).length} active)
            </h3>
          </div>
          <span className="text-[11px] text-[#78716C]">Flashed as trusted shipping partners on mobile storefront</span>
        </div>

        <div className="flex flex-wrap gap-2">
          {config.logisticsProviders.map((provider) => (
            <div
              key={provider.id}
              className={`inline-flex items-center gap-2 px-3 py-1.5 border text-xs ${
                provider.enabled
                  ? 'border-[#8B1E24] bg-[#FAF8F5] text-[#1C1917]'
                  : 'border-[#E5E0D8] bg-white text-[#78716C]'
              }`}
            >
              <button
                type="button"
                onClick={() => handleToggleCourier(provider.id)}
                className="inline-flex items-center gap-1.5 font-medium"
              >
                {provider.enabled && <Check className="w-3.5 h-3.5 text-[#166534]" />}
                {provider.name}
              </button>
              <button
                type="button"
                onClick={() => handleRemoveCourier(provider.id)}
                aria-label={`Remove ${provider.name}`}
                className="text-[#78716C] hover:text-[#8B1E24]"
              >
                <Trash2 className="w-3 h-3" />
              </button>
            </div>
          ))}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          <input
            type="text"
            value={newCourierName}
            onChange={(e) => setNewCourierName(e.target.value)}
            placeholder="Add courier (e.g. Shiprocket, Xpressbees)"
            className="px-3 py-2 border border-[#E5E0D8] text-xs"
          />
          <input
            type="url"
            value={newCourierTrackUrl}
            onChange={(e) => setNewCourierTrackUrl(e.target.value)}
            placeholder="Optional tracking URL template"
            className="px-3 py-2 border border-[#E5E0D8] text-xs"
          />
          <button
            type="button"
            onClick={handleAddCourier}
            className="inline-flex items-center justify-center gap-1.5 px-3 py-2 bg-[#1C1917] text-white text-xs font-medium hover:bg-[#332E2A]"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Logistic Provider
          </button>
        </div>
      </div>

      {/* Row 4: Pages and Blogs CMS */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <form
          onSubmit={(e) => void handleSavePage(e)}
          className="lg:col-span-5 bg-white border border-[#E5E0D8] p-5 space-y-3"
        >
          <div className="flex items-center justify-between">
            <h3 className="font-display text-xl font-semibold text-[#1C1917]">
              {editingPageId ? 'Edit Page / Blog' : 'Create Page or Blog Post'}
            </h3>
            {editingPageId && (
              <button type="button" onClick={resetPageForm} className="text-xs text-[#8B1E24] underline">
                Cancel
              </button>
            )}
          </div>

          <div className="grid grid-cols-3 gap-2">
            <select
              value={pageType}
              onChange={(e) => setPageType(e.target.value as 'PAGE' | 'BLOG')}
              className="px-2.5 py-2 border border-[#E5E0D8] text-xs bg-[#FAF8F5]"
            >
              <option value="BLOG">Blog Post</option>
              <option value="PAGE">Store Page</option>
            </select>
            <input
              type="text"
              value={pageSlug}
              onChange={(e) => setPageSlug(e.target.value)}
              placeholder="url-slug (auto)"
              className="col-span-2 px-2.5 py-2 border border-[#E5E0D8] font-mono text-xs"
            />
          </div>

          <input
            type="text"
            required
            value={pageTitle}
            onChange={(e) => setPageTitle(e.target.value)}
            placeholder="Title (e.g. Banarasi Saree Care Guide)"
            className="w-full px-3 py-2 border border-[#E5E0D8] text-xs"
          />

          <input
            type="text"
            required
            value={pageExcerpt}
            onChange={(e) => setPageExcerpt(e.target.value)}
            placeholder="Short summary flashed in customer mobile app"
            className="w-full px-3 py-2 border border-[#E5E0D8] text-xs"
          />

          <input
            type="text"
            value={pageCoverImage}
            onChange={(e) => setPageCoverImage(e.target.value)}
            placeholder="Optional cover image URL (https://... or /assets/...)"
            className="w-full px-3 py-2 border border-[#E5E0D8] text-xs"
          />

          <textarea
            rows={4}
            required
            value={pageContent}
            onChange={(e) => setPageContent(e.target.value)}
            placeholder="Write full article or store info page content..."
            className="w-full px-3 py-2 border border-[#E5E0D8] text-xs"
          />

          <div className="flex flex-wrap items-center gap-4 text-xs">
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={pagePublished}
                onChange={(e) => setPagePublished(e.target.checked)}
                className="accent-[#8B1E24]"
              />
              Published
            </label>
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={pageFeatured}
                onChange={(e) => setPageFeatured(e.target.checked)}
                className="accent-[#8B1E24]"
              />
              Flash on Mobile Home
            </label>
          </div>

          <button
            type="submit"
            disabled={savingPage}
            className="w-full py-2.5 bg-[#8B1E24] text-white text-xs font-semibold hover:bg-[#6E161B] disabled:opacity-50"
          >
            {savingPage ? 'Saving...' : editingPageId ? 'Update Page / Blog' : 'Publish to Customer App'}
          </button>
        </form>

        <div className="lg:col-span-7 bg-white border border-[#E5E0D8] p-5 space-y-3">
          <h3 className="font-display text-xl font-semibold text-[#1C1917]">
            Published &amp; Draft Pages / Blogs ({pages.length})
          </h3>
          {pages.length === 0 ? (
            <p className="text-xs text-[#78716C] py-6 text-center">
              No custom pages or blogs yet. Create your first guide on the left to flash it inside the customer mobile app.
            </p>
          ) : (
            <div className="space-y-2.5">
              {pages.map((p) => (
                <div
                  key={p.id}
                  className="p-3.5 border border-[#E5E0D8] bg-[#FAF8F5] flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 text-[10px] font-semibold uppercase tracking-wide text-[#8B1E24]">
                      <span>{p.type}</span>
                      <span>·</span>
                      <span className={p.published ? 'text-[#166534]' : 'text-[#78716C]'}>
                        {p.published ? 'Live' : 'Draft'}
                      </span>
                      {p.featured && (
                        <>
                          <span>·</span>
                          <span>Flashed</span>
                        </>
                      )}
                    </div>
                    <p className="text-sm font-semibold text-[#1C1917] truncate mt-0.5">{p.title}</p>
                    <p className="text-xs text-[#57534E] line-clamp-1">{p.excerpt}</p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => startEditPage(p)}
                      className="px-2.5 py-1 border border-[#E5E0D8] bg-white text-[11px] font-medium hover:border-[#8B1E24]"
                    >
                      Edit
                    </button>
                    {isFullAdmin &&
                      (confirmDeletePageId === p.id ? (
                        <button
                          type="button"
                          onClick={() => void handleDeletePage(p.id)}
                          className="px-2.5 py-1 bg-[#8B1E24] text-white text-[11px] font-medium"
                        >
                          Confirm
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeletePageId(p.id)}
                          className="px-2.5 py-1 border border-[#E5E0D8] bg-white text-[11px] text-[#78716C] hover:text-[#8B1E24]"
                        >
                          Delete
                        </button>
                      ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Row 5: Optional Add-ons (At Extra Cost) */}
      <div className="bg-white border border-[#E5E0D8] p-5 space-y-4">
        <div>
          <h3 className="font-display text-xl font-semibold text-[#1C1917]">
            Optional Add-ons (At Extra Cost)
          </h3>
          <p className="text-xs text-[#57534E]">
            Click any card to toggle status (Available → Requested → Active), then save above.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {ADDON_ITEMS.map(({ key, label, desc, icon: Icon }) => {
            const status = config.addons[key];
            const waText = encodeURIComponent(
              `Namaste! I want to activate the "${label}" optional add-on for ${storeSettings.storeName} Satna.`
            );
            return (
              <div key={key} className="p-4 border border-[#E5E0D8] bg-[#FAF8F5] flex flex-col justify-between gap-3">
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <Icon className="w-4 h-4 text-[#8B1E24]" />
                    <button
                      type="button"
                      onClick={() => cycleAddonStatus(key)}
                      className={`text-[10px] font-semibold px-2 py-0.5 border ${
                        status === 'ACTIVE'
                          ? 'border-[#166534] bg-[#F0FDF4] text-[#166534]'
                          : status === 'REQUESTED'
                            ? 'border-[#B45309] bg-[#FFFBEB] text-[#B45309]'
                            : 'border-[#E5E0D8] bg-white text-[#57534E]'
                      }`}
                    >
                      {status}
                    </button>
                  </div>
                  <p className="text-sm font-semibold text-[#1C1917]">{label}</p>
                  <p className="text-[11px] text-[#57534E]">{desc}</p>
                </div>
                <a
                  href={`https://wa.me/${storeSettings.whatsappNumber || '917028984796'}?text=${waText}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-[#166534] hover:underline"
                >
                  Request on WhatsApp
                  <ExternalLink className="w-3 h-3" />
                </a>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
